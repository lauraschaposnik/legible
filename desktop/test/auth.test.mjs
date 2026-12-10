import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createConnection } from "../src/auth/client.mjs";
import {
  createProtocol,
  browserAuthorization,
  ISSUER,
  RESOURCE,
  PERMISSION,
} from "../src/auth/protocol.mjs";
import { createVault } from "../src/auth/vault.mjs";
import { infer } from "../src/auth/inference.mjs";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "RS256" };
const encryption = {
  isAvailable: () => true,
  encrypt: (s) => Buffer.from(s).map((b) => b ^ 123),
  decrypt: (b) =>
    Buffer.from(b)
      .map((n) => n ^ 123)
      .toString(),
};
const json = (d) =>
  new Response(JSON.stringify(d), {
    headers: { "content-type": "application/json" },
  });
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "legible-auth-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let count = 0;
  const f = {
    dir,
    authorizations: [],
    calls: [],
    scope: "openid " + PERMISSION,
    expiry: 3600,
    subject: "reader-1",
    refreshCount: 0,
  };
  f.fetcher = async (url, opts = {}) => {
    url = String(url);
    f.calls.push({ url, opts });
    if (url.endsWith("openid-configuration"))
      return json({
        issuer: ISSUER,
        authorization_endpoint: ISSUER + "/authorize",
        token_endpoint: ISSUER + "/token",
        jwks_uri: ISSUER + "/keys",
        revocation_endpoint: ISSUER + "/revoke",
      });
    if (url.endsWith("/keys")) return json({ keys: [jwk] });
    if (url.endsWith("/token")) {
      const fields = new URLSearchParams(opts.body);
      const refresh = fields.get("grant_type") === "refresh_token";
      if (refresh) {
        f.refreshCount++;
        if (f.refreshError)
          return new Response(JSON.stringify({ error: f.refreshError }), {
            status: 400,
          });
      }
      const auth = f.authorizations.at(-1);
      let jwt = new SignJWT({
        ...(refresh
          ? {}
          : { nonce: f.badNonce ? "wrong" : auth.searchParams.get("nonce") }),
      })
        .setProtectedHeader({ alg: "RS256", kid: "test" })
        .setIssuer(ISSUER)
        .setAudience(f.badAudience ? "other" : fields.get("client_id"))
        .setSubject(f.subject)
        .setIssuedAt()
        .setExpirationTime("10m");
      return json({
        access_token: "secret-access-" + ++count,
        refresh_token: "secret-refresh-" + count,
        token_type: "Bearer",
        expires_in: refresh ? 3600 : f.expiry,
        scope: f.scope,
        id_token: await jwt.sign(privateKey),
      });
    }
    if (url.endsWith("/revoke")) return new Response(null, { status: 200 });
    if (url === RESOURCE + "/models")
      return json({
        models: [
          {
            slug: "test-model",
            display_name: "Test model",
            visibility: "list",
          },
        ],
      });
    throw Error("Unexpected URL");
  };
  f.openBrowser = async (url) => {
    const u = new URL(url);
    f.authorizations.push(u);
    const cb = new URL(u.searchParams.get("redirect_uri"));
    cb.search = new URLSearchParams({
      state: u.searchParams.get("state"),
      code: "test-code",
      client_id:
        u.searchParams.get("client_id") === "dynamic_agent_client"
          ? "issued-" + f.authorizations.length
          : u.searchParams.get("client_id"),
    }).toString();
    await fetch(cb);
  };
  f.options = {
    storageDir: dir,
    credentialEncryption: encryption,
    fetcher: f.fetcher,
    openBrowser: f.openBrowser,
  };
  f.client = createConnection(f.options);
  return f;
}
test("registration, encrypted persistence, model access and logout/reconnect reuse", async (t) => {
  const f = await fixture(t);
  const s = await f.client.signIn();
  assert.equal(s.sharing, true);
  assert.equal(JSON.stringify(s).includes("secret-"), false);
  const bytes = await readFile(join(f.dir, "accounts.enc"));
  assert.equal(bytes.includes(Buffer.from("secret-access")), false);
  assert.equal((await f.client.listModels())[0].slug, "test-model");
  await f.client.disconnect();
  assert.equal((await f.client.getSession()).sharing, false);
  await f.client.signIn();
  assert.equal(f.authorizations[1].searchParams.get("client_id"), "issued-1");
  assert.equal(f.authorizations[1].searchParams.has("agent_name_hint"), false);
  assert.equal(
    f.authorizations[0].searchParams.get("ext_agent_host_id"),
    f.authorizations[1].searchParams.get("ext_agent_host_id"),
  );
  assert.equal((await createConnection(f.options).getSession()).sharing, true);
});
test("missing plan scope prevents model requests", async (t) => {
  const f = await fixture(t);
  f.scope = "openid";
  assert.equal((await f.client.signIn()).sharing, false);
  await assert.rejects(() => f.client.listModels(), /Enable ChatGPT/);
  assert.equal(
    f.calls.some((x) => x.url.endsWith("/models")),
    false,
  );
});
test("reject wrong audience, nonce and changed subject; retain issued registration", async (t) => {
  const f = await fixture(t);
  f.badAudience = true;
  await assert.rejects(() => f.client.signIn(), /Identity verification/);
  f.badAudience = false;
  f.badNonce = true;
  await assert.rejects(() => f.client.signIn(), /identity does not match/);
  f.badNonce = false;
  await f.client.signIn();
  assert.equal(f.authorizations[1].searchParams.get("client_id"), "issued-1");
  f.subject = "someone-else";
  await assert.rejects(() => f.client.signIn(), /identity does not match/);
  assert.equal((await f.client.getSession()).sharing, true);
});
test("refresh is serialized and invalid_grant removes unusable tokens only", async (t) => {
  const f = await fixture(t);
  f.expiry = 1;
  await f.client.signIn();
  await Promise.all([f.client.listModels(), f.client.listModels()]);
  assert.equal(f.refreshCount, 1);
  await f.client.signIn();
  f.refreshError = "invalid_grant";
  await assert.rejects(() => f.client.listModels());
  assert.equal((await f.client.getSession()).sharing, false);
  await f.client.signIn();
  assert.equal(
    f.authorizations.at(-1).searchParams.get("client_id"),
    "issued-1",
  );
});
test("separate accounts and fresh sign-in activate only validated identity", async (t) => {
  const f = await fixture(t);
  const first = await f.client.signIn();
  f.subject = "second-reader";
  const second = await f.client.signIn({ newProfile: true });
  assert.notEqual(first.profileId, second.profileId);
  await f.client.selectProfile(first.profileId);
  assert.equal((await f.client.getSession()).profileId, first.profileId);
  assert.equal((await f.client.listProfiles()).length, 2);
});
test("refresh rotation checkpoint survives identity verification failure", async (t) => {
  const f = await fixture(t);
  f.expiry = 1;
  await f.client.signIn();
  f.badAudience = true;
  await assert.rejects(() => f.client.listModels());
  const vault = createVault(f.dir, encryption);
  const s = await vault.read();
  assert.ok(s.accounts[0].pending.response.refresh_token);
  await assert.rejects(() => f.client.listModels());
  assert.equal(f.refreshCount, 1);
});
test("loopback rejects forged state and mismatched client; closes on cancel", async () => {
  let redirect;
  const controller = new AbortController();
  await assert.rejects(
    () =>
      browserAuthorization({
        endpoint: ISSUER + "/authorize",
        hostId: "urn:uuid:test",
        profile: { clientId: "one" },
        signal: controller.signal,
        openBrowser: async (url) => {
          const a = new URL(url);
          redirect = a.searchParams.get("redirect_uri");
          const bad = new URL(redirect);
          bad.search = "state=wrong&code=bad&client_id=one";
          assert.equal((await fetch(bad)).status, 400);
          bad.search = new URLSearchParams({
            state: a.searchParams.get("state"),
            code: "code",
            client_id: "two",
          });
          await fetch(bad);
        },
      }),
    /mismatched registration/,
  );
  await assert.rejects(() => fetch(redirect));
  const c = new AbortController();
  await assert.rejects(
    () =>
      browserAuthorization({
        endpoint: ISSUER + "/authorize",
        hostId: "x",
        signal: c.signal,
        openBrowser: async () => c.abort(),
      }),
    /cancelled/,
  );
});
test("vault refuses insecure storage and preserves unreadable state", async (t) => {
  const f = await fixture(t);
  await f.client.signIn();
  const before = await readFile(join(f.dir, "accounts.enc"));
  await assert.rejects(
    () =>
      createVault(f.dir, { ...encryption, isAvailable: () => false }).read(),
    /unavailable/,
  );
  await assert.rejects(
    () =>
      createVault(f.dir, { ...encryption, decrypt: () => "{broken" }).read(),
    /preserved/,
  );
  assert.deepEqual(await readFile(join(f.dir, "accounts.enc")), before);
});
function stream(events) {
  return new Response(
    events.map((e) => "data: " + JSON.stringify(e) + "\r\n\r\n").join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}
test("inference requires completion, handles quota errors, uses documented request", async () => {
  let body;
  const fetcher = async (_u, o) => {
    body = JSON.parse(o.body);
    return stream([
      { type: "response.output_text.delta", delta: "hello" },
      { type: "response.completed" },
    ]);
  };
  assert.deepEqual(
    await infer(
      "token",
      { model: "m", input: "paper", instructions: "read" },
      fetcher,
    ),
    { text: "hello" },
  );
  assert.equal(body.store, false);
  assert.equal(body.stream, true);
  assert.deepEqual(body.input, [{ role: "user", content: "paper" }]);
  await assert.rejects(
    () =>
      infer("token", { model: "m", input: "p" }, async () =>
        stream([{ type: "response.output_text.delta", delta: "partial" }]),
      ),
    /before the assessment completed/,
  );
  await assert.rejects(
    () =>
      infer("token", { model: "m", input: "p" }, async () =>
        stream([
          {
            type: "response.failed",
            response: {
              error: { code: "subscription_sharing_usage_limit_exceeded" },
            },
          },
        ]),
      ),
    /usage limit/,
  );
});

test("identity verifier rejects expired, forged and wrong-issuer JWTs", async (t) => {
  const f = await fixture(t),
    protocol = createProtocol(f.fetcher);
  const signer = (issuer = ISSUER, expiry = "10m") =>
    new SignJWT({ nonce: "n" })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setIssuer(issuer)
      .setAudience("client")
      .setSubject("s")
      .setIssuedAt()
      .setExpirationTime(expiry);
  await assert.rejects(
    () =>
      signer(ISSUER, "-1s")
        .sign(privateKey)
        .then((j) => protocol.verify(j, "client", { nonce: "n" })),
    /verification failed/,
  );
  await assert.rejects(
    () =>
      signer("https://other.invalid")
        .sign(privateKey)
        .then((j) => protocol.verify(j, "client", { nonce: "n" })),
    /verification failed/,
  );
  const other = await generateKeyPair("RS256");
  await assert.rejects(
    () =>
      signer()
        .sign(other.privateKey)
        .then((j) => protocol.verify(j, "client", { nonce: "n" })),
    /verification failed/,
  );
});
test("discovery refuses a token endpoint outside the issuer", async () => {
  const protocol = createProtocol(async () =>
    json({
      issuer: ISSUER,
      authorization_endpoint: ISSUER + "/authorize",
      token_endpoint: "https://other.invalid/token",
      jwks_uri: ISSUER + "/keys",
      revocation_endpoint: ISSUER + "/revoke",
    }),
  );
  await assert.rejects(
    () => protocol.metadata(),
    /Unexpected identity endpoint/,
  );
});
test("declined callback cannot exchange a code", async () => {
  await assert.rejects(
    () =>
      browserAuthorization({
        endpoint: ISSUER + "/authorize",
        hostId: "test",
        openBrowser: async (url) => {
          const u = new URL(url),
            c = new URL(u.searchParams.get("redirect_uri"));
          c.search = new URLSearchParams({
            state: u.searchParams.get("state"),
            error: "access_denied",
          });
          await fetch(c);
        },
      }),
    /declined/,
  );
});
test("temporary refresh failure preserves credentials and request identity", async (t) => {
  const f = await fixture(t);
  f.expiry = 1;
  await f.client.signIn();
  f.refreshError = "temporarily_unavailable";
  await assert.rejects(() => f.client.listModels());
  assert.equal((await f.client.getSession()).sharing, true);
  f.refreshError = undefined;
  assert.equal((await f.client.listModels())[0].slug, "test-model");
});
test("malformed callbacks and browser errors do not expose authorization URLs", async () => {
  await assert.rejects(
    () =>
      browserAuthorization({
        endpoint: ISSUER + "/authorize",
        hostId: "x",
        profile: { clientId: "c", idToken: "SECRET" },
        openBrowser: async (url) => {
          throw Error(url);
        },
      }),
    (e) =>
      !e.message.includes("SECRET") &&
      e.message === "Could not open the sign-in browser.",
  );
});
test("SSE parser accepts split UTF8/chunks and rejects incomplete events", async () => {
  const bytes = new TextEncoder().encode(
    "data: " +
      JSON.stringify({ type: "response.output_text.delta", delta: "αβ" }) +
      "\n\ndata: " +
      JSON.stringify({ type: "response.completed" }) +
      "\n\n",
  );
  const transport = async () =>
    new Response(
      new ReadableStream({
        start(c) {
          for (const b of bytes) c.enqueue(Uint8Array.of(b));
          c.close();
        },
      }),
    );
  assert.equal(
    (await infer("t", { model: "m", input: "p" }, transport)).text,
    "αβ",
  );
  await assert.rejects(
    () =>
      infer("t", { model: "m", input: "p" }, async () =>
        stream([{ type: "response.incomplete" }]),
      ),
    /stopped/,
  );
});

test("session-only sign-in supports plan use and refresh without disk or Keychain, and is forgotten on restart", async (t) => {
  const f = await fixture(t);
  const options = {
    ...f.options,
    sessionOnly: true,
    credentialEncryption: {
      isAvailable() {
        throw new Error("Keychain must not be accessed");
      },
      encrypt() {
        throw new Error("Must not encrypt to disk");
      },
      decrypt() {
        throw new Error("Must not read stored credentials");
      },
    },
  };
  const client = createConnection(options);
  f.expiry = 1;
  assert.equal((await client.signIn()).sharing, true);
  assert.equal((await client.listModels())[0].slug, "test-model");
  assert.equal(f.refreshCount, 1);
  assert.deepEqual(await readdir(f.dir), []);
  assert.equal(
    (await createConnection(options).getSession()).status,
    "disconnected",
  );
  assert.equal((await client.getSession()).sharing, true);
  await client.disconnect();
  assert.equal((await client.getSession()).sharing, false);
  assert.deepEqual(await readdir(f.dir), []);
});
