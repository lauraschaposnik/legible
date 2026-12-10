import { randomUUID } from "node:crypto";
import { createVault, createMemoryVault } from "./vault.mjs";
import {
  createProtocol,
  browserAuthorization,
  RESOURCE,
  PERMISSION,
  problem,
} from "./protocol.mjs";
import { availableModels, infer } from "./inference.mjs";
export const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";
const invalidRefresh = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
]);
function clearTokens(p) {
  delete p.tokens;
  delete p.idToken;
  delete p.pending;
  p.scopes = [];
}
function view(p) {
  return {
    status: p?.tokens ? "connected" : "disconnected",
    sharing: Boolean(p?.tokens && p.scopes?.includes(PERMISSION)),
    ...(p
      ? { profileId: p.id, profileLabel: p.label, identity: p.identity }
      : {}),
  };
}
function tokens(data, receivedAt = Date.now()) {
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    typeof data.token_type !== "string" ||
    data.token_type.toLowerCase() !== "bearer" ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in <= 0 ||
    typeof data.scope !== "string"
  )
    throw problem("Invalid token response. Please reconnect.", "invalid_token");
  const earliest =
    typeof data.earliest_refresh_at === "number"
      ? data.earliest_refresh_at * 1000
      : Date.parse(data.earliest_refresh_at ?? "");
  return {
    access: data.access_token,
    refresh:
      typeof data.refresh_token === "string" ? data.refresh_token : undefined,
    expiry: receivedAt + data.expires_in * 1000,
    earliest: Number.isFinite(earliest) ? earliest : 0,
  };
}
// The injected transport is used by deterministic tests, never supplied by the renderer.
export function createConnection({
  storageDir,
  sessionOnly = false,
  credentialEncryption,
  openBrowser,
  fetcher = fetch,
}) {
  const vault = sessionOnly
    ? createMemoryVault()
    : createVault(storageDir, credentialEncryption);
  const protocol = createProtocol(fetcher);
  let tail = Promise.resolve(),
    login,
    changing = false;
  const requests = new Set();
  function serial(fn) {
    const p = tail.then(fn);
    tail = p.catch(() => {});
    return p;
  }
  const active = (s) => s.accounts.find((a) => a.id === s.selected);
  function cancel() {
    for (const c of requests) c.abort();
  }
  async function state() {
    return serial(async () => view(active(await vault.read())));
  }
  async function completeRotation(s, p) {
    const { response: data, receivedAt } = p.pending;
    const value = tokens(data, receivedAt);
    const identity = data.id_token
      ? await protocol.verify(data.id_token, p.clientId, { subject: p.subject })
      : null;
    if (!value.refresh)
      throw problem(
        "Refresh response lacked a replacement token. Please reconnect.",
        "invalid_token",
      );
    p.tokens = value;
    p.scopes = data.scope.split(/\s+/);
    if (identity) {
      p.identity = identity.identity;
      p.idToken = data.id_token;
    }
    delete p.pending;
    await vault.write(s);
  }
  async function credential() {
    return serial(async () => {
      const s = await vault.read(),
        p = active(s);
      if (!p?.tokens) throw problem("Sign in with ChatGPT first.");
      if (p.pending) await completeRotation(s, p);
      if (p.tokens.expiry < Date.now() + 60000) {
        if (!p.tokens.refresh)
          throw problem("This connection needs a new sign-in.");
        if (p.tokens.earliest > Date.now()) {
          if (p.tokens.expiry <= Date.now())
            throw problem(
              "Token renewal is not available yet. Please try later.",
            );
        } else {
          try {
            const data = await protocol.exchange(
              {
                grant_type: "refresh_token",
                client_id: p.clientId,
                refresh_token: p.tokens.refresh,
                resource: RESOURCE,
              },
              AbortSignal.timeout(30000),
            );
            // Preserve a rotated response encrypted before validation/network JWKS lookup.
            p.pending = { response: data, receivedAt: Date.now() };
            await vault.write(s);
            await completeRotation(s, p);
          } catch (e) {
            if (invalidRefresh.has(e.code)) {
              clearTokens(p);
              await vault.write(s);
            }
            throw e;
          }
        }
      }
      if (!p.scopes.includes(PERMISSION))
        throw problem(
          "Enable ChatGPT plan usage before running an assessment.",
        );
      return p.tokens.access;
    });
  }
  async function request(fn, signal) {
    if (login || changing)
      throw problem("Finish changing the connection first.");
    const c = new AbortController();
    requests.add(c);
    const combined = AbortSignal.any([
      c.signal,
      ...(signal ? [signal] : []),
      AbortSignal.timeout(180000),
    ]);
    try {
      const token = await credential();
      combined.throwIfAborted();
      return await fn(token, combined);
    } finally {
      requests.delete(c);
    }
  }
  return {
    getSession: state,
    async listProfiles() {
      return serial(async () =>
        (await vault.read()).accounts.map((p) => ({
          ...view(p),
          id: p.id,
          label: p.label,
        })),
      );
    },
    async selectProfile(id) {
      if (login || changing)
        throw problem("A connection change is already in progress.");
      changing = true;
      cancel();
      try {
        return await serial(async () => {
          const s = await vault.read();
          if (!s.accounts.some((p) => p.id === id))
            throw problem("Unknown saved account.");
          s.selected = id;
          await vault.write(s);
          return view(active(s));
        });
      } finally {
        changing = false;
      }
    },
    async signIn({ newProfile = false, reconsent = false } = {}) {
      if (login || changing) throw problem("Sign-in is already in progress.");
      const c = new AbortController();
      login = c;
      cancel();
      try {
        return await serial(async () => {
          const s = await vault.read();
          await vault.write(s);
          let p = newProfile
            ? undefined
            : (active(s) ?? s.accounts.find((a) => a.id === s.pendingId));
          const d = await protocol.metadata();
          const signal = AbortSignal.any([
            c.signal,
            AbortSignal.timeout(600000),
          ]);
          const callback = await browserAuthorization({
            endpoint: d.authorization_endpoint,
            hostId: s.hostId,
            profile: p,
            openBrowser,
            signal,
            reconsent,
          });
          if (!p) {
            p = {
              id: randomUUID(),
              clientId: callback.clientId,
              label: `Connection ${s.accounts.length + 1}`,
              scopes: [],
            };
            s.accounts.push(p);
          }
          // Retain registration even when code exchange fails, without replacing the active account.
          s.pendingId = p.id;
          await vault.write(s);
          const data = await protocol.exchange(
            {
              grant_type: "authorization_code",
              client_id: p.clientId,
              code: callback.code,
              code_verifier: callback.verifier,
              redirect_uri: callback.redirectUri,
              resource: RESOURCE,
            },
            signal,
          );
          const verified = await protocol.verify(data.id_token, p.clientId, {
            nonce: callback.nonce,
            subject: p.subject,
          });
          const t = tokens(data);
          signal.throwIfAborted();
          p.subject = verified.subject;
          p.identity = verified.identity;
          p.idToken = data.id_token;
          p.tokens = t;
          p.scopes = data.scope.split(/\s+/);
          delete p.pending;
          s.selected = p.id;
          delete s.pendingId;
          await vault.write(s);
          return view(p);
        });
      } finally {
        login = undefined;
      }
    },
    cancelSignIn() {
      login?.abort();
    },
    async disconnect() {
      if (changing)
        throw problem("A connection change is already in progress.");
      changing = true;
      login?.abort();
      cancel();
      try {
        return await serial(async () => {
          const s = await vault.read(),
            p = active(s);
          if (!p) return;
          let failure;
          try {
            const refreshToken =
              p.pending?.response?.refresh_token ?? p.tokens?.refresh;
            if (refreshToken) await protocol.revoke(refreshToken, p.clientId);
          } catch (e) {
            failure = e;
          }
          clearTokens(p);
          await vault.write(s);
          if (failure) throw failure;
        });
      } finally {
        changing = false;
      }
    },
    listModels({ signal } = {}) {
      return request((t, s) => availableModels(t, s, fetcher), signal);
    },
    streamResponse(options) {
      return request(
        (t, s) => infer(t, { ...options, signal: s }, fetcher),
        options.signal,
      );
    },
  };
}
