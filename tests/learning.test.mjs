import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv, parseMetrics, parseNumber, parseDay, parseVideoId } from "../lib/factory/metrics.ts";
import { armStats, breakdown, learnedPlan, sampleGamma, seededRandom, variantResults, variantTotals } from "../lib/factory/learning.ts";
import { emptyBrief } from "../lib/factory/types.ts";

const brief = {
  ...emptyBrief,
  pain: "gaveta de talheres sempre bagunçada",
  main_benefit: "acha qualquer talher em 2 segundos",
  proof: "coube 32 talheres na minha gaveta",
  offer: "kit com 6 divisórias",
};

test("numbers in Brazilian and US formats, suffixes and empty cells", () => {
  assert.equal(parseNumber("1.234"), 1234);
  assert.equal(parseNumber("1.234,56"), 1234.56);
  assert.equal(parseNumber("1,234.56"), 1234.56);
  assert.equal(parseNumber("R$ 49,90"), 49.9);
  assert.equal(parseNumber("12,5 mil"), 12500);
  assert.equal(parseNumber("3.4K"), 3400);
  assert.equal(parseNumber("2,1M"), 2100000);
  assert.equal(parseNumber("--"), 0);
  assert.equal(parseNumber(""), 0);
  assert.ok(Number.isNaN(parseNumber("abc")));
});

test("video ids from ids or links, and dates in ISO or Brazilian format", () => {
  assert.equal(parseVideoId("7441234567890123456"), "7441234567890123456");
  assert.equal(parseVideoId("https://www.tiktok.com/@loja/video/7441234567890123456?lang=pt"), "7441234567890123456");
  assert.equal(parseVideoId("abc"), null);
  assert.equal(parseDay("2026-12-01"), "2026-12-01");
  assert.equal(parseDay("01/12/2026"), "2026-12-01");
  assert.equal(parseDay("31/02/2026"), null);
});

test("CSV with semicolons, quotes, BOM and blank lines", () => {
  const rows = parseCsv('\uFEFFtitulo;;\n"a;b";"x ""y""";3\r\n\n1;2;3\n', ";");
  assert.deepEqual(rows, [["titulo", "", ""], ["a;b", 'x "y"', "3"], ["1", "2", "3"]]);
});

test("a title line before the header works with comma, semicolon and tab", () => {
  for (const d of [",", ";", "\t"]) {
    for (const title of ["Relatório de vídeos - 01/12/2026", "Relatório, dezembro de 2026", "\uFEFFExportado em 03/12/2026\n"]) {
      const csv = `${title}\nVideo ID${d}Date${d}Video views${d}Orders\n7441234567890123456${d}2026-12-01${d}"1,200"${d}3\n`;
      const parsed = parseMetrics(csv);
      const label = JSON.stringify({ d, title });
      assert.deepEqual(parsed.errors, [], label);
      assert.equal(parsed.rows.length, 1, label);
      assert.deepEqual(parsed.rows[0].values, { views: 1200, orders: 3 }, label);
    }
  }
});

test("absent columns and blank cells are left out; an explicit zero is kept", () => {
  const ordersOnly = parseMetrics("Video ID,Date,Orders\n7441234567890123456,2026-12-01,3");
  assert.deepEqual(ordersOnly.rows[0].values, { orders: 3 });
  assert.ok(!("views" in ordersOnly.rows[0].values));
  const explicitZero = parseMetrics("Video ID,Date,Video views\n7441234567890123456,2026-12-01,0");
  assert.deepEqual(explicitZero.rows[0].values, { views: 0 });
  const blankCell = parseMetrics("Video ID,Date,Video views,Orders\n7441234567890123456,2026-12-01,,3\n7441234567890123456,2026-12-02,--,2");
  assert.deepEqual(blankCell.rows.map((r) => r.values), [{ orders: 3 }, { orders: 2 }]);
  const nothing = parseMetrics("Video ID,Date,Orders\n7441234567890123456,2026-12-01,");
  assert.equal(nothing.rows.length, 0);
  assert.equal(nothing.skipped, 1);
});

test("a Portuguese Seller Center export maps columns and keeps daily rows", () => {
  const csv = [
    "Relatório de vídeos;;;;;",
    "ID do vídeo;Data;Visualizações do vídeo;Cliques no produto;Pedidos de SKU;GMV (R$)",
    "7441234567890123456;01/12/2026;12.500;340;18;\"R$ 898,20\"",
    "7441234567890123456;02/12/2026;8.000;120;6;299,40",
    "Total;;20.500;460;24;1.197,60",
  ].join("\n");
  const parsed = parseMetrics(csv);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.columns.views, "Visualizações do vídeo");
  assert.equal(parsed.columns.orders, "Pedidos de SKU");
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.skipped, 1);
  assert.deepEqual(parsed.rows[0], {
    videoId: "7441234567890123456", day: "2026-12-01", values: { views: 12500, product_clicks: 340, orders: 18, gmv_brl: 898.2 },
  });
});

test("an English export with video links and no date is read as totals", () => {
  const csv = "Video link,Video views,Product clicks,Orders,GMV\nhttps://www.tiktok.com/@loja/video/7441234567890123457,\"1,200\",30,2,99.80\n";
  const parsed = parseMetrics(csv);
  assert.equal(parsed.rows[0].day, null);
  assert.equal(parsed.rows[0].values.views, 1200);
  assert.equal(parsed.rows[0].values.gmv_brl, 99.8);
  assert.match(parseMetrics("foo,bar\n1,2").errors[0], /coluna do vídeo/);
});

test("daily rows add up; without them the latest cumulative total wins", () => {
  const daily = [
    { variant_id: "v", metric_day: "2026-12-01", cumulative: false, views: 100, product_clicks: 5, orders: 1, gmv_brl: 49.9 },
    { variant_id: "v", metric_day: "2026-12-02", cumulative: false, views: 300, product_clicks: 10, orders: 2, gmv_brl: 99.8 },
    { variant_id: "v", metric_day: "2026-12-03", cumulative: true, views: 9999, product_clicks: 0, orders: 0, gmv_brl: 0 },
  ];
  assert.deepEqual(variantTotals(daily), { views: 400, clicks: 15, orders: 3, gmv: 149.7 });
  const totals = [
    { variant_id: "v", metric_day: "2026-12-01", cumulative: true, views: 100, product_clicks: 0, orders: 1, gmv_brl: 10 },
    { variant_id: "v", metric_day: "2026-12-03", cumulative: true, views: 500, product_clicks: 0, orders: 4, gmv_brl: 40 },
  ];
  assert.deepEqual(variantTotals(totals), { views: 500, clicks: 0, orders: 4, gmv: 40 });
});

test("gamma sampling has the right mean", () => {
  const random = seededRandom(7);
  for (const shape of [0.5, 1, 5, 40]) {
    let sum = 0;
    for (let i = 0; i < 20000; i++) sum += sampleGamma(shape, random);
    assert.ok(Math.abs(sum / 20000 - shape) / shape < 0.05, `shape ${shape}: ${sum / 20000}`);
  }
});

test("the next batch puts ~70% on what sells and ~30% on the least tested combinations", () => {
  const published = [
    { id: "a", code: "A", hook: "h", angle: "dor", format: "unboxing", duration_seconds: 15 },
    { id: "b", code: "B", hook: "h", angle: "resultado", format: "pov", duration_seconds: 15 },
    { id: "c", code: "C", hook: "h", angle: "curiosidade", format: "tutorial", duration_seconds: 15 },
  ];
  const metrics = [
    { variant_id: "a", metric_day: "2026-12-01", cumulative: false, views: 20000, product_clicks: 900, orders: 60, gmv_brl: 2994 },
    { variant_id: "b", metric_day: "2026-12-01", cumulative: false, views: 20000, product_clicks: 200, orders: 4, gmv_brl: 199.6 },
    { variant_id: "c", metric_day: "2026-12-01", cumulative: false, views: 20000, product_clicks: 50, orders: 0, gmv_brl: 0 },
  ];
  const results = variantResults(published, metrics);
  const stats = armStats(results);
  const plan = learnedPlan(brief, 10, [15], stats, seededRandom(42));
  assert.equal(plan.learning, true);
  assert.equal(plan.combos.length, 10);
  // 7 repeat slots, capped at 3 per selling combination: 2 sellers → 6.
  assert.equal(plan.exploit, 6);
  const repeated = plan.combos.slice(0, plan.exploit);
  assert.equal(repeated.filter((c) => c.angle === "dor" && c.format === "unboxing").length, 3, "the best combination gets the per-batch maximum");
  assert.equal(repeated[0].angle, "dor", "the clear winner is drawn first");
  assert.ok(!plan.combos.some((c) => c.angle === "curiosidade" && c.format === "tutorial"), "zero sales out of 20k views is not repeated");
  const explored = plan.combos.slice(plan.exploit).map((c) => `${c.angle}/${c.format}`);
  assert.ok(explored.every((key) => !["dor/unboxing", "resultado/pov", "curiosidade/tutorial"].includes(key)), String(explored));

  const byAngle = breakdown(results, "angle");
  assert.equal(byAngle[0].label, "Dor");
  assert.equal(byAngle.at(-1).label, "Curiosidade");

  const noSales = learnedPlan(brief, 10, [15], armStats(variantResults(published.slice(2), metrics.slice(2))), seededRandom(1));
  assert.equal(noSales.learning, false, "views without any order do not trigger repetition");
  const cold = learnedPlan(brief, 10, [15], [], seededRandom(1));
  assert.equal(cold.learning, false);
  assert.equal(cold.combos.length, 0);
});
