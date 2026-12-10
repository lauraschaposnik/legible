import { createServer } from "node:http";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, customFetch } from "jose";
export const ISSUER = "https://auth.openai.com";
export const RESOURCE = "https://api.openai.com/v1";
export const PERMISSION = "chatgpt.tokens.use.direct";
export const SCOPES =
  "openid profile email offline_access resource.invoke " + PERMISSION;
export function problem(message, code = "connection_error") {
  return Object.assign(new Error(message), { code });
}
export function serviceError(status, body) {
  const raw = typeof body?.error === "string" ? body.error : body?.error?.code;
  const code =
    typeof raw === "string" && /^[a-z0-9_]{1,100}$/.test(raw)
      ? raw
      : "service_error";
  const help =
    code === "subscription_sharing_usage_limit_exceeded"
      ? "Your app or plan usage limit was reached. Open Manage usage."
      : code === "subscription_sharing_user_not_eligible"
        ? "This account or workspace is not eligible for ChatGPT plan usage."
        : status === 403
          ? "OpenAI denied this request. Check account eligibility and permissions."
          : status === 401
            ? "OpenAI did not accept this connection. Try reconnecting."
            : "OpenAI could not complete the request. Please try again later.";
  return Object.assign(problem(help, code), { status });
}
export async function jsonRequest(fetcher, url, options = {}) {
  let response;
  try {
    response = await fetcher(url, {
      ...options,
      redirect: "error",
      signal: options.signal ?? AbortSignal.timeout(30000),
    });
  } catch {
    throw problem("The connection was interrupted or unavailable.");
  }
  let body;
  try {
    const text = await response.text();
    if (text.length > 1000000) throw Error();
    body = JSON.parse(text);
  } catch {
    throw problem("OpenAI returned an invalid response.");
  }
  if (!response.ok) throw serviceError(response.status, body);
  return body;
}
export function createProtocol(fetcher = fetch) {
  let metadataPromise, keys;
  async function metadata() {
    if (!metadataPromise)
      metadataPromise = jsonRequest(
        fetcher,
        ISSUER + "/.well-known/openid-configuration",
      )
        .then((d) => {
          if (d.issuer !== ISSUER) throw problem("Unexpected identity issuer.");
          for (const field of [
            "authorization_endpoint",
            "token_endpoint",
            "jwks_uri",
            "revocation_endpoint",
          ]) {
            const u = new URL(d[field]);
            if (u.origin !== ISSUER || u.username || u.password || u.hash)
              throw problem("Unexpected identity endpoint.");
          }
          return d;
        })
        .catch((e) => {
          metadataPromise = undefined;
          throw e;
        });
    return metadataPromise;
  }
  return {
    metadata,
    async exchange(fields, signal) {
      const d = await metadata();
      return jsonRequest(fetcher, d.token_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(fields),
        signal,
      });
    },
    async verify(idToken, clientId, { nonce, subject } = {}) {
      if (typeof idToken !== "string")
        throw problem("Missing verified identity.", "invalid_identity");
      const d = await metadata();
      keys ??= createRemoteJWKSet(new URL(d.jwks_uri), {
        [customFetch]: fetcher,
        timeoutDuration: 10000,
      });
      let p;
      try {
        ({ payload: p } = await jwtVerify(idToken, keys, {
          issuer: ISSUER,
          audience: clientId,
          algorithms: ["RS256", "ES256", "PS256"],
          requiredClaims: ["exp", "iat", "sub"],
        }));
      } catch {
        throw problem(
          "Identity verification failed. Please sign in again.",
          "invalid_identity",
        );
      }
      if (
        typeof p.sub !== "string" ||
        !p.sub ||
        (nonce !== undefined && p.nonce !== nonce) ||
        (subject !== undefined && p.sub !== subject) ||
        (p.azp !== undefined && p.azp !== clientId) ||
        (Array.isArray(p.aud) && p.aud.length > 1 && p.azp !== clientId)
      )
        throw problem(
          "The returned identity does not match this sign-in.",
          "invalid_identity",
        );
      return {
        subject: p.sub,
        identity: {
          ...(typeof p.email === "string" ? { email: p.email } : {}),
          ...(typeof p.name === "string" ? { name: p.name } : {}),
        },
      };
    },
    async revoke(refreshToken, clientId) {
      const d = await metadata();
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await fetcher(d.revocation_endpoint, {
            method: "POST",
            redirect: "error",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              token: refreshToken,
              token_type_hint: "refresh_token",
              client_id: clientId,
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (r.status === 200) return;
          if (r.status < 500) break;
        } catch {}
        if (!attempt) await new Promise((r) => setTimeout(r, 300));
      }
      throw problem(
        "Signed out locally, but remote revocation was not confirmed. Disconnect Legible in ChatGPT settings.",
        "revocation_unconfirmed",
      );
    },
  };
}
export async function browserAuthorization({
  endpoint,
  hostId,
  profile,
  openBrowser,
  signal,
  reconsent = false,
}) {
  const state = randomBytes(32).toString("base64url"),
    nonce = randomBytes(32).toString("base64url"),
    verifier = randomBytes(48).toString("base64url");
  let resolve, reject;
  const completion = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  completion.catch(() => {});
  let used = false,
    redirectUri;
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    const invalid = () => {
      res.writeHead(400);
      res.end("Invalid sign-in callback.");
    };
    if (
      !redirectUri ||
      req.method !== "GET" ||
      req.headers.host !== new URL(redirectUri).host ||
      req.url.length > 32768
    )
      return invalid();
    if (!req.url.startsWith("/")) return invalid();
    let parsed;
    try {
      parsed = new URL(req.url, redirectUri);
    } catch {
      return invalid();
    }
    const u = parsed,
      q = u.searchParams;
    if (
      u.pathname !== "/auth/callback" ||
      ["state", "code", "client_id", "error"].some(
        (k) => q.getAll(k).length > 1,
      )
    )
      return invalid();
    const got = Buffer.from(q.get("state") ?? ""),
      want = Buffer.from(state);
    if (used || got.length !== want.length || !timingSafeEqual(got, want))
      return invalid();
    used = true;
    if (q.has("error")) {
      res.end("Sign-in was not authorized. Return to Legible.");
      reject(
        problem(
          "Sign-in was declined or could not be completed.",
          "access_denied",
        ),
      );
      return;
    }
    const clientId = q.get("client_id") ?? profile?.clientId;
    if (
      !clientId ||
      clientId === "dynamic_agent_client" ||
      clientId.length > 500 ||
      (profile?.clientId && clientId !== profile.clientId) ||
      !q.get("code")
    ) {
      invalid();
      reject(
        problem("Incomplete or mismatched registration.", "invalid_callback"),
      );
      return;
    }
    res.end("Return to Legible to finish connecting.");
    resolve({ clientId, code: q.get("code"), verifier, nonce, redirectUri });
  });
  const abort = () => reject(problem("Sign-in cancelled.", "cancelled"));
  try {
    await new Promise((a, b) => {
      server.once("error", b);
      server.listen(0, "127.0.0.1", a);
    });
    redirectUri = `http://127.0.0.1:${server.address().port}/auth/callback`;
    signal?.throwIfAborted();
    signal?.addEventListener("abort", abort, { once: true });
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      client_id: profile?.clientId ?? "dynamic_agent_client",
      ext_agent_host_id: hostId,
      response_type: "code",
      redirect_uri: redirectUri,
      scope: SCOPES,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      ...(!profile?.clientId ? { agent_name_hint: "Legible" } : {}),
      ...(profile?.idToken ? { id_token_hint: profile.idToken } : {}),
      ...(reconsent ? { prompt: "consent" } : {}),
    }).toString();
    try {
      await openBrowser(url.href);
    } catch {
      throw problem("Could not open the sign-in browser.");
    }
    return await completion;
  } finally {
    signal?.removeEventListener("abort", abort);
    server.close();
    server.closeAllConnections();
  }
}
