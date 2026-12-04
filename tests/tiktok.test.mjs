import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { exchangeCode, needsRefresh, openToken, refreshGrant, sealToken, signRequest } from "../lib/tiktok-shop.ts";

test("request signature: sorted params without sign/access_token, path first, body last, wrapped in the secret", () => {
  const secret = "segredo-de-teste";
  const path = "/affiliate_creator/202508/profiles";
  const query = { timestamp: "1700000000", app_key: "abc", sign: "x", access_token: "y", page_size: "10" };
  const body = '{"a":1}';
  const expected = createHmac("sha256", secret)
    .update(secret + path + "app_keyabc" + "page_size10" + "timestamp1700000000" + body + secret)
    .digest("hex");
  assert.equal(signRequest(secret, path, query, body), expected);
  assert.equal(signRequest(secret, path, { ...query, sign: "outro" }, body), expected);
  assert.notEqual(signRequest(secret, path, query, ""), expected);
  assert.match(expected, /^[0-9a-f]{64}$/);
});

test("tokens are sealed with AES-256-GCM and tampering is detected", () => {
  const key = randomBytes(32);
  const sealed = sealToken(key, "TTP_token_de_teste");
  assert.ok(!sealed.includes("TTP_token_de_teste"));
  assert.notEqual(sealToken(key, "TTP_token_de_teste"), sealed);
  assert.equal(openToken(key, sealed), "TTP_token_de_teste");
  const parts = sealed.split(".");
  parts[3] = Buffer.from("outro").toString("base64url");
  assert.throws(() => openToken(key, parts.join(".")));
  assert.throws(() => openToken(randomBytes(32), sealed));
});

test("token exchange and refresh read Unix timestamps and reject error envelopes", async (t) => {
  const calls = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    calls.push(Object.fromEntries(url.searchParams));
    res.writeHead(200, { "content-type": "application/json" });
    if (url.searchParams.get("auth_code") === "ruim") return res.end(JSON.stringify({ code: 36004004, message: "invalid auth code" }));
    res.end(JSON.stringify({
      code: 0,
      message: "success",
      data: { access_token: "A1", access_token_expire_in: 1800000000, refresh_token: "R1", refresh_token_expire_in: 1900000000, open_id: "o1", user_type: 1, granted_scopes: ["creator.affiliate.info"] },
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  process.env.TIKTOK_SHOP_AUTH_BASE = "http://127.0.0.1:" + server.address().port;
  const config = { appKey: "abc", appSecret: "s", tokenKey: randomBytes(32) };

  const grant = await exchangeCode(config, "bom");
  assert.equal(grant.accessExpiresAt.toISOString(), new Date(1800000000 * 1000).toISOString());
  assert.equal(grant.userType, 1);
  assert.deepEqual(grant.scopes, ["creator.affiliate.info"]);
  assert.deepEqual(calls[0], { app_key: "abc", app_secret: "s", auth_code: "bom", grant_type: "authorized_code" });

  await refreshGrant(config, "R1");
  assert.deepEqual(calls[1], { app_key: "abc", app_secret: "s", refresh_token: "R1", grant_type: "refresh_token" });

  await assert.rejects(exchangeCode(config, "ruim"), /36004004/);
  delete process.env.TIKTOK_SHOP_AUTH_BASE;
});

test("access token is refreshed when less than a day is left", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  assert.equal(needsRefresh(new Date("2026-12-04T13:00:00Z"), now), false);
  assert.equal(needsRefresh(new Date("2026-12-04T11:00:00Z"), now), true);
});
