import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { account, fakeSupabase, productId } from "./fake-supabase.mjs";

const secret = "test-automation-secret-0123456789abcdef";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

test("n8n routes: daily batch once per day, queue the best variants, list and acknowledge ready videos", { timeout: 60000 }, async (t) => {
  const { server, tables } = fakeSupabase();
  tables.product_briefs.push({
    product_id: productId,
    user_id: account.id,
    audience: "",
    pain: "gaveta de talheres sempre bagunçada",
    main_benefit: "acha qualquer talher em 2 segundos",
    proof: "coube 32 talheres na minha gaveta",
    main_objection: "",
    objection_answer: "",
    offer: "kit com 6 divisórias",
    price_brl: 49.9,
  });
  const mockPort = await listen(server);
  t.after(() => server.close());
  const probe = createServer();
  const appPort = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const origin = "http://127.0.0.1:" + appPort;
  const env = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + mockPort,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-public",
    SUPABASE_SECRET_KEY: "test-db-secret",
    ACLA_AUTOMATION_SECRET: secret,
    ACLA_OWNER_USER_ID: account.id,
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

  const call = (path, init = {}, key = secret) =>
    fetch(origin + path, { ...init, headers: { authorization: "Bearer " + key, "content-type": "application/json", ...init.headers } });

  assert.equal((await call("/api/automation/daily-batch", { method: "POST" }, "wrong-secret-wrong-secret-wrong-secret")).status, 401);
  assert.equal((await fetch(origin + "/api/automation/ready")).status, 401);

  // A failed write releases the day's reservation, so the next call can retry.
  tables.failNextInsert = "creative_variants";
  assert.equal((await call("/api/automation/daily-batch", { method: "POST" })).status, 500);
  assert.equal(tables.daily_batch_runs.length, 0);
  assert.equal(tables.creative_variants.length, 0);

  // Two calls at the same time: only one generates the batch.
  const [a, b] = await Promise.all([1, 2].map(async () => (await call("/api/automation/daily-batch", { method: "POST" })).json()));
  const first = a.generated ? a : b;
  const loser = a.generated ? b : a;
  assert.equal(first.generated, 6, JSON.stringify([a, b]));
  assert.equal(loser.generated, 0, JSON.stringify([a, b]));
  assert.equal(loser.products[0].skipped, "lote de hoje já existe");
  assert.equal(tables.creative_variants.length, 6);
  assert.equal(tables.daily_batch_runs.length, 1);
  assert.equal(first.queued, 3);
  assert.equal(tables.creative_variants.filter((v) => v.status === "render_queued").length, 3);
  assert.ok(tables.creative_variants.filter((v) => v.status === "render_queued").every((v) => v.score >= 8));

  const again = await (await call("/api/automation/daily-batch", { method: "POST" })).json();
  assert.equal(again.generated, 0);
  assert.equal(again.products[0].skipped, "lote de hoje já existe");
  assert.equal(tables.creative_variants.length, 6);

  // The worker renders two of them.
  const queued = tables.creative_variants.filter((v) => v.status === "render_queued").slice(0, 2);
  queued.forEach((v) => Object.assign(v, { status: "rendered", render_path: `${account.id}/${v.id}.mp4`, rendered_at: new Date().toISOString(), notified_at: null }));

  // A video whose link can't be signed is not listed, so it is never marked as notified without a link.
  tables.unsignable = [queued[1].render_path];
  const partial = await (await call("/api/automation/ready")).json();
  assert.deepEqual(partial.items.map((i) => i.id), [queued[0].id]);
  tables.unsignable = [];

  const list = await (await call("/api/automation/ready")).json();
  assert.equal(list.items.length, 2);
  assert.equal(list.items[0].product, "Organizador de gaveta");
  assert.match(list.items[0].url, /\/storage\/v1\/object\/sign\/acla-renders\//);
  assert.ok(list.items[0].caption.includes("carrinho laranja"));

  const ack = await (await call("/api/automation/ready", { method: "POST", body: JSON.stringify({ ids: list.items.map((i) => i.id) }) })).json();
  assert.equal(ack.marked, 2);
  assert.equal((await (await call("/api/automation/ready")).json()).items.length, 0);
});
