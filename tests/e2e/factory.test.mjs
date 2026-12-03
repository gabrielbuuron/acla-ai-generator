import assert from "node:assert/strict";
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

test("brief, batch, approval and a rendered video in the creative factory", { timeout: 90000 }, async (t) => {
  const { server, tables } = fakeSupabase();
  const mockPort = await listen(server);
  t.after(() => server.close());
  const probe = createServer();
  const appPort = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const origin = "http://127.0.0.1:" + appPort;
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + mockPort, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-public" };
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

  const browser = await chromium.launch({ executablePath: process.env.ACLA_E2E_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  page.setDefaultTimeout(15000);
  await page.goto(origin + "/entrar?voltar=%2Fcriativos", { waitUntil: "networkidle" });
  await page.getByLabel("E-mail").fill(account.email);
  await page.getByLabel("Senha").fill("test-only-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(origin + "/criativos");

  // The batch stays locked until the brief has pain, benefit and proof.
  await page.getByText("Preencha dor, benefício e prova").waitFor();
  await page.getByLabel("Dor do cliente *").fill("gaveta de talheres sempre bagunçada");
  await page.getByLabel("Benefício principal *").fill("acha qualquer talher em 2 segundos");
  await page.getByLabel("Prova real *").fill("coube 32 talheres na minha gaveta");
  await page.getByLabel("Oferta").fill("kit com 6 divisórias");
  await page.getByLabel("Preço (R$)").fill("49,90");
  await page.getByRole("button", { name: "Salvar ficha" }).click();
  await page.getByText("Ficha de venda salva.").waitFor();
  assert.equal(tables.product_briefs[0].price_brl, 49.9);
  assert.equal(tables.product_briefs[0].user_id, account.id);

  await page.getByLabel("Quantas variações").selectOption("6");
  await page.getByRole("button", { name: "Gerar e revisar" }).click();
  await page.getByText("Lote gerado com os modelos de roteiro e revisado.").waitFor();
  assert.equal(tables.creative_variants.length, 6);
  assert.equal(new Set(tables.creative_variants.map((v) => v.angle)).size, 5);
  assert.ok(tables.creative_variants.every((v) => v.score >= 8 && v.source === "template"));
  assert.equal(await page.locator("#variacoes .score.ok").count(), 6);
  const shots = process.env.ACLA_E2E_SCREENSHOTS;
  if (shots) {
    await page.locator("#variacoes details.edit").first().evaluate((el) => (el.open = true));
    await page.screenshot({ path: shots + "/mobile-lote.png", fullPage: true });
  }

  // Approving a variant queues it for the worker (draft → approved → render_queued).
  await page.getByRole("button", { name: "Aprovar e renderizar" }).first().click();
  await page.getByText("Variação na fila de renderização.").waitFor();
  const queued = tables.creative_variants.filter((v) => v.status === "render_queued");
  assert.equal(queued.length, 1);

  // The worker finishes: the page shows the video, the download and the caption.
  Object.assign(queued[0], { status: "rendered", render_path: `${account.id}/${queued[0].id}.mp4`, render_report: { passed: true, checks: [] } });
  await page.goto(origin + "/criativos", { waitUntil: "networkidle" });
  const download = page.getByRole("link", { name: "Baixar MP4" });
  await download.waitFor();
  assert.match(await download.getAttribute("href"), new RegExp(`/storage/v1/object/sign/acla-renders/${account.id}/${queued[0].id}\\.mp4\\?token=test`));
  assert.equal(await download.getAttribute("download"), `acla-${queued[0].code}.mp4`);
  assert.equal(await page.locator("video").count(), 1);
  if (shots) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: shots + "/desktop.png", fullPage: true });
  }
});
