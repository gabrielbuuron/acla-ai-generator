import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { chromium } from "playwright";
import { account, fakeSupabase } from "./fake-supabase.mjs";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

const appKey = "testappkey0001";
const appSecret = "test-app-secret";

test("connect a TikTok Shop creator account: authorize, store sealed tokens, read the profile, refresh, disconnect", { timeout: 90000 }, async (t) => {
  const { server, tables } = fakeSupabase();
  const mockPort = await listen(server);
  t.after(() => server.close());
  const probe = createServer();
  const appPort = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const origin = "http://127.0.0.1:" + appPort;

  // Fake TikTok Shop: authorization page, token server and Open API.
  const tiktok = { tokens: [], api: [], issued: 0 };
  const grant = () => {
    tiktok.issued += 1;
    return {
      code: 0,
      message: "success",
      data: {
        access_token: "TTP_access_" + tiktok.issued,
        access_token_expire_in: Math.floor(Date.now() / 1000) + 7 * 86400,
        refresh_token: "TTP_refresh_" + tiktok.issued,
        refresh_token_expire_in: Math.floor(Date.now() / 1000) + 365 * 86400,
        open_id: "creator-open-id-1",
        seller_name: "",
        user_type: 1,
        granted_scopes: ["creator.affiliate.info"],
      },
    };
  };
  const fake = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const json = (body, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/alliance/creator/auth") {
      assert.equal(url.searchParams.get("app_key"), appKey);
      // The creator approves; TikTok sends the browser back with code + state.
      res.writeHead(302, { location: `${origin}/api/tiktok/callback?code=TTP_code_ok&state=${encodeURIComponent(url.searchParams.get("state"))}` });
      return res.end();
    }
    if (url.pathname === "/api/v2/token/get" || url.pathname === "/api/v2/token/refresh") {
      tiktok.tokens.push({ path: url.pathname, ...Object.fromEntries(url.searchParams) });
      if (url.searchParams.get("app_secret") !== appSecret) return json({ code: 36004001, message: "bad secret" });
      return json(grant());
    }
    if (url.pathname === "/affiliate_creator/202508/profiles") {
      const query = Object.fromEntries(url.searchParams);
      const base = Object.keys(query).filter((k) => k !== "sign" && k !== "access_token").sort().map((k) => k + query[k]).join("");
      const sign = createHmac("sha256", appSecret).update(appSecret + url.pathname + base + appSecret).digest("hex");
      tiktok.api.push({ token: req.headers["x-tts-access-token"], signed: sign === query.sign });
      if (sign !== query.sign) return json({ code: 106001, message: "invalid sign" });
      return json({ code: 0, message: "success", data: { username: "criadora_teste", nickname: "Criadora Teste" } });
    }
    json({ code: 404, message: "not found" }, 404);
  });
  const fakePort = await listen(fake);
  t.after(() => fake.close());
  const fakeBase = "http://127.0.0.1:" + fakePort;

  const tokenKey = randomBytes(32).toString("hex");
  const env = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + mockPort,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-public",
    SUPABASE_SECRET_KEY: "test-db-secret",
    TIKTOK_SHOP_APP_KEY: appKey,
    TIKTOK_SHOP_APP_SECRET: appSecret,
    ACLA_TOKEN_KEY: tokenKey,
    TIKTOK_SHOP_AUTHORIZE_BASE: fakeBase,
    TIKTOK_SHOP_AUTH_BASE: fakeBase,
    TIKTOK_SHOP_API_BASE: fakeBase,
  };
  delete env.AI_GATEWAY_API_KEY;
  delete env.VERCEL_OIDC_TOKEN;
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(appPort)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  app.stdout.on("data", (c) => (output += c));
  app.stderr.on("data", (c) => (output += c));
  t.after(() => app.kill());
  let ready = false;
  for (let i = 0; i < 60 && !ready && app.exitCode === null; i++) {
    try {
      ready = (await fetch(origin)).ok;
    } catch {}
    if (!ready) await delay(250);
  }
  assert.ok(ready, output || "Next.js did not start");

  // Not signed in: connecting sends the user to the login page.
  const anonymous = await fetch(origin + "/api/tiktok/connect", { redirect: "manual" });
  assert.equal(anonymous.status, 303);
  assert.match(anonymous.headers.get("location"), /\/entrar\?voltar=%2Fcriativos/);

  const browser = await chromium.launch({ executablePath: process.env.ACLA_E2E_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  page.setDefaultTimeout(15000);
  await page.goto(origin + "/entrar?voltar=%2Fcriativos", { waitUntil: "networkidle" });
  await page.getByLabel("E-mail").fill(account.email);
  await page.getByLabel("Senha").fill("test-only-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(origin + "/criativos");

  // A callback without the state cookie from this browser is refused.
  await page.goto(origin + "/api/tiktok/callback?code=TTP_code_ok&state=forjado");
  await page.getByText("A autorização expirou ou não começou neste navegador.").waitFor();
  assert.equal(tables.tiktok_connections.length, 0);
  assert.equal(tiktok.tokens.length, 0);

  await page.getByRole("link", { name: "Conectar conta de criador" }).click();
  await page.getByText("Conta de criador conectada.").waitFor();
  await page.getByText("@criadora_teste").waitFor();
  if (process.env.ACLA_E2E_SCREENSHOTS) await page.locator("#tiktok").screenshot({ path: process.env.ACLA_E2E_SCREENSHOTS + "/tiktok-conectado.png" });
  assert.equal(tiktok.tokens[0].path, "/api/v2/token/get");
  assert.equal(tiktok.tokens[0].auth_code, "TTP_code_ok");
  assert.equal(tiktok.tokens[0].grant_type, "authorized_code");
  assert.deepEqual(tiktok.api[0], { token: "TTP_access_1", signed: true });

  const row = tables.tiktok_connections[0];
  assert.equal(row.user_id, account.id);
  assert.equal(row.account_type, "creator");
  assert.equal(row.open_id, "creator-open-id-1");
  assert.equal(row.username, "criadora_teste");
  assert.ok(row.access_token_enc.startsWith("v1.") && !row.access_token_enc.includes("TTP_access"));
  assert.ok(!row.refresh_token_enc.includes("TTP_refresh"));
  assert.ok(!(await page.content()).includes("TTP_"), "tokens must not reach the browser");

  // Close to expiry: the test refreshes the token first, then reads the profile with the new one.
  row.access_expires_at = new Date(Date.now() + 3600_000).toISOString();
  await page.getByRole("button", { name: "Testar conexão" }).click();
  await page.getByText("Conexão testada: perfil lido pela API oficial.").waitFor();
  assert.equal(tiktok.tokens[1].path, "/api/v2/token/refresh");
  assert.equal(tiktok.tokens[1].refresh_token, "TTP_refresh_1");
  assert.equal(tiktok.api.at(-1).token, "TTP_access_2");
  assert.ok(new Date(tables.tiktok_connections[0].access_expires_at).getTime() > Date.now() + 6 * 86400_000);

  await page.getByRole("button", { name: "Desconectar" }).click();
  await page.getByText("Conta desconectada.").waitFor();
  assert.equal(tables.tiktok_connections.length, 0);
  await page.getByRole("link", { name: "Conectar conta de criador" }).waitFor();
});
