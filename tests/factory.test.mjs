import assert from "node:assert/strict";
import test from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import {
  availableAngles,
  briefCompleteness,
  planBatch,
  skeletons,
  templateVariant,
  variantCode,
} from "../lib/factory/generator.ts";
import { findBannedClaims, reviewVariant } from "../lib/factory/review.ts";
import { generateBatch } from "../lib/factory/pipeline.ts";
import { emptyBrief, variantFormats } from "../lib/factory/types.ts";

const product = { id: "p1", name: "Organizador de gaveta", description: "Divisórias ajustáveis" };
const brief = {
  ...emptyBrief,
  audience: "quem tem gaveta de cozinha lotada",
  pain: "gaveta de talheres sempre bagunçada",
  main_benefit: "acha qualquer talher em 2 segundos",
  proof: "coube 32 talheres na minha gaveta",
  main_objection: "será que serve na minha gaveta",
  objection_answer: "as divisórias se ajustam de 30 a 50 cm",
  offer: "kit com 6 divisórias",
};

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};
const reply = (json) => ({
  content: [{ type: "text", text: JSON.stringify(json) }],
  finishReason: { unified: "stop", raw: undefined },
  usage,
  warnings: [],
});
const goodCopy = (count) => ({
  hook: "Gaveta de talheres bagunçada? Resolvi assim",
  scenes: Array.from({ length: count }, (_, i) =>
    i === count - 1
      ? { shot: "Organizador na gaveta, mão apontando", text: "Toque no carrinho laranja", voice: "Toca no carrinho laranja e garante o seu." }
      : i === 0
        ? { shot: "Gaveta bagunçada com o organizador na mão", text: "Gaveta bagunçada?", voice: "Minha gaveta vivia assim." }
        : { shot: "Encaixando os talheres", text: "Acha tudo em 2 segundos", voice: "Agora eu acho qualquer talher em 2 segundos." },
  ),
  caption: "Minha gaveta de talheres mudou. Acho tudo em 2 segundos.",
});

test("the brief decides which angles a batch can use", () => {
  assert.deepEqual(availableAngles({ ...emptyBrief }), ["curiosidade"]);
  assert.deepEqual(availableAngles(brief), ["dor", "resultado", "curiosidade", "prova", "oferta", "objecao"]);
  const partial = briefCompleteness({ ...emptyBrief, pain: "gaveta bagunçada", main_benefit: "acha tudo" });
  assert.equal(partial.ready, false);
  assert.ok(partial.missing.includes("proof"));
  assert.equal(briefCompleteness(brief).ready, true);
});

test("a batch spreads across angles and formats without repeating a combination", () => {
  const combos = planBatch(brief, 12, [15]);
  assert.equal(combos.length, 12);
  assert.equal(new Set(combos.map((c) => c.angle)).size, 6);
  assert.equal(new Set(combos.map((c) => `${c.angle}/${c.format}/${c.duration}`)).size, 12);
  const mixed = planBatch(brief, 40, [15, 30]);
  assert.equal(mixed.length, 40);
  assert.deepEqual(new Set(mixed.map((c) => c.duration)), new Set([15, 30]));
});

test("variant codes are readable, unique and accepted by the database check", () => {
  const codes = planBatch(brief, 12).map((c, i) => variantCode(product.name, c.angle, c.format, c.duration, "7f3a9c01-0000", i));
  assert.equal(new Set(codes).size, 12);
  for (const code of codes) assert.match(code, /^[A-Z0-9-]{6,40}$/);
  assert.match(codes[0], /^ORG-DR[A-Z]{2}15-7F3A-01$/);
});

test("every skeleton covers the full duration with short scenes, product first and a CTA last", () => {
  for (const format of Object.keys(variantFormats)) {
    for (const duration of [15, 30]) {
      const slots = skeletons[format][duration];
      assert.equal(slots[0].start, 0);
      assert.equal(slots.at(-1).end, duration);
      assert.equal(slots.at(-1).role, "cta");
      assert.ok(slots[0].tags.includes("produto") || slots[0].tags.includes("unboxing"));
      slots.forEach((s, i) => i && assert.equal(s.start, slots[i - 1].end));
    }
  }
});

test("template variants pass the reviewer for every format and duration", () => {
  for (const combo of planBatch(brief, 40, [15, 30])) {
    const variant = templateVariant(product, brief, combo, "ORG-TEST-01");
    const review = reviewVariant(variant, product, brief);
    const failed = review.checks.filter((c) => !c.passed).map((c) => c.id);
    assert.ok(review.score >= 8, `${combo.angle}/${combo.format}/${combo.duration}: ${review.score} ${failed}`);
    assert.equal(review.blocked, false);
  }
});

test("the reviewer rejects generic hooks, late products, missing CTA and forbidden promises", () => {
  const base = templateVariant(product, brief, { angle: "dor", format: "unboxing", duration: 15 }, "ORG-TEST-02");
  const generic = reviewVariant({ ...base, hook: "Olha isso!" }, product, brief);
  assert.equal(generic.checks.find((c) => c.id === "gancho_especifico").passed, false);
  assert.ok(generic.score < 10);

  const late = { ...base, scenes: base.scenes.map((s, i) => (i === 0 ? { ...s, tags: ["abertura"] } : s)) };
  assert.equal(reviewVariant(late, product, brief).checks.find((c) => c.id === "produto_cedo").passed, false);

  const noCta = { ...base, scenes: base.scenes.map((s, i, all) => (i === all.length - 1 ? { ...s, text: "Fim", voice: "Valeu" } : s)) };
  assert.equal(reviewVariant(noCta, product, brief).checks.find((c) => c.id === "cta").passed, false);

  const promise = reviewVariant({ ...base, caption: "Resultado garantido, 100% eficaz" }, product, brief);
  assert.equal(promise.blocked, true);
  assert.ok(promise.score <= 4);
  assert.deepEqual(findBannedClaims("Cura a dor e emagrece 5 kg"), ["promessa de cura", "promessa de emagrecimento"]);
  assert.deepEqual(findBannedClaims("Acha qualquer talher em 2 segundos"), []);
});

test("AI copy is used when it passes, keeping the fixed structure", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const count = JSON.stringify(prompt).match(/\d+–\d+s/g).length;
      return reply(goodCopy(count));
    },
  });
  const { variants, aiFailures } = await generateBatch({ product, brief, batchId: "abcd1234", count: 4, model });
  assert.equal(aiFailures, 0);
  assert.equal(variants.length, 4);
  for (const variant of variants) {
    assert.equal(variant.source, "ai");
    assert.ok(variant.score >= 8, String(variant.score));
    const slots = skeletons[variant.format][variant.duration_seconds];
    assert.deepEqual(variant.scenes.map((s) => [s.start, s.end, s.role]), slots.map((s) => [s.start, s.end, s.role]));
  }
});

test("a reproved AI draft is rewritten with the reviewer's fixes", async () => {
  const prompts = [];
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      const count = JSON.stringify(prompt).match(/\d+–\d+s/g).length;
      const copy = goodCopy(count);
      return reply(prompts.length === 1 ? { ...copy, caption: "Resultado garantido em 100% dos casos" } : copy);
    },
  });
  const { variants } = await generateBatch({ product, brief, batchId: "abcd1234", count: 1, model, concurrency: 1 });
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /reprovada/);
  assert.equal(variants[0].review.blocked, false);
  assert.ok(variants[0].score >= 8);
});

test("when the model fails the batch falls back to reviewed templates", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new Error("gateway down");
    },
  });
  const { variants, aiFailures } = await generateBatch({ product, brief, batchId: "abcd1234", count: 3, model });
  assert.equal(aiFailures, 3);
  assert.ok(variants.every((v) => v.source === "template" && v.score >= 8));
});

test("screen text cut mid-sentence is reproved", () => {
  const base = templateVariant(product, brief, { angle: "curiosidade", format: "pov", duration: 15 }, "ORG-TEST-03");
  const cut = { ...base, scenes: base.scenes.map((s, i) => (i === 0 ? { ...s, text: "O detalhe do organizador que" } : s)) };
  assert.equal(reviewVariant(cut, product, brief).checks.find((c) => c.id === "legendas").passed, false);
  assert.equal(reviewVariant(base, product, brief).checks.find((c) => c.id === "legendas").passed, true);
});
