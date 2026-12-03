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

  // She posts it: the link ties the TikTok video to the variant.
  await page.getByLabel("Postou? Cole o link do vídeo no TikTok").fill("https://www.tiktok.com/@loja/video/7441234567890123456?is_from_webapp=1");
  await page.getByRole("button", { name: "Registrar publicação" }).click();
  await page.getByText("Publicação registrada.").waitFor();
  assert.equal(queued[0].published_url, "https://www.tiktok.com/@loja/video/7441234567890123456");

  // The Seller Center CSV brings the numbers; the panel and the next batch learn from them.
  const csv = [
    "ID do vídeo;Data;Visualizações do vídeo;Cliques no produto;Pedidos de SKU;GMV (R$)",
    "7441234567890123456;01/12/2026;12.500;340;18;898,20",
    "7441234567890123456;02/12/2026;8.000;120;6;299,40",
    "7449999999999999999;02/12/2026;100;1;0;0",
  ].join("\n");
  await page.getByLabel("Planilha de desempenho dos vídeos (CSV)").setInputFiles({ name: "videos.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Importar métricas" }).click();
  await page.getByText("Métricas importadas: 2 linha(s)").waitFor();
  await page.getByText("1 vídeo(s) da planilha não têm variação registrada").waitFor();
  assert.equal(tables.variant_metrics.length, 2);
  assert.ok(tables.variant_metrics.every((m) => m.cumulative === false && m.user_id === account.id));
  await page.getByText("20.500 views · 24 pedidos").waitFor();
  const angleTable = page.locator("table.results-table").first();
  const angleLabel = { dor: "Dor", resultado: "Resultado", curiosidade: "Curiosidade", prova: "Prova", oferta: "Oferta", objecao: "Objeção" }[queued[0].angle];
  assert.match(await angleTable.innerText(), new RegExp(`${angleLabel}\\s+1\\s+20\\.500\\s+24\\s+1,17`));

  // Three imports for the same video and day: absent column ≠ explicit zero.
  const importCsv = async (text) => {
    // Remove a mensagem anterior para esperar a desta importação.
    await page.locator('[role="status"]').evaluateAll((els) => els.forEach((el) => el.remove()));
    await page.getByLabel("Planilha de desempenho dos vídeos (CSV)").setInputFiles({ name: "parcial.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
    await page.getByRole("button", { name: "Importar métricas" }).click();
    await page.getByText("Métricas importadas: 1 linha(s)").waitFor();
  };
  const day5 = () => tables.variant_metrics.find((m) => m.metric_day === "2026-12-05");
  await importCsv("Relatório parcial\nVideo ID,Date,Video views\n7441234567890123456,2026-12-05,400\n");
  assert.deepEqual([day5().views, day5().orders], [400, 0]);
  await importCsv("Video ID\tDate\tOrders\n7441234567890123456\t2026-12-05\t3\n");
  assert.deepEqual([day5().views, day5().orders], [400, 3], "the orders import keeps the 400 views");
  await importCsv("Video ID;Date;Video views\n7441234567890123456;2026-12-05;0\n");
  assert.deepEqual([day5().views, day5().orders], [0, 3], "an explicit zero replaces the views and keeps the orders");
  // Leave the day out of the learning check below.
  tables.variant_metrics = tables.variant_metrics.filter((m) => m.metric_day !== "2026-12-05");

  const before = tables.creative_variants.length;
  await page.getByLabel("Quantas variações").selectOption("6");
  await page.getByRole("button", { name: "Gerar e revisar" }).click();
  await page.getByText("Cerca de 70% repete o que mais vende").waitFor();
  const next = tables.creative_variants.slice(before);
  assert.equal(next.length, 6);
  const winner = next.filter((v) => v.angle === queued[0].angle && v.format === queued[0].format).length;
  assert.ok(winner >= 2, "the selling combination is repeated in the next batch: " + winner);

  if (shots) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: shots + "/desktop.png", fullPage: true });
  }
});
