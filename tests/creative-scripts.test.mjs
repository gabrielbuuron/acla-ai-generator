import assert from "node:assert/strict";
import test from "node:test";
import { creativeTemplate } from "../lib/creative-scripts.ts";

test("builds two distinct product-specific hooks and a complete outline for each duration", () => {
  const short = creativeTemplate("unboxing", "Organizador", 15);
  const long = creativeTemplate("unboxing", "Organizador", 30);

  assert.notEqual(short.hook_a, short.hook_b);
  assert.match(short.hook_a, /Organizador/);
  assert.match(short.hook_b, /Organizador/);
  assert.match(short.script, /12–15s · CTA/);
  assert.match(long.script, /25–30s · CTA/);
  assert.match(long.script, /Conteúdo da caixa/);
  assert.match(long.script, /consegue observar/);
});

test("builds format-specific scenes and hooks for both supported durations", () => {
  for (const duration of [15, 30]) {
    const problem = creativeTemplate(
      "problem_solution",
      "Organizador",
      duration,
    );
    const pov = creativeTemplate("pov", "Organizador", duration);
    assert.match(problem.script, /Solução/);
    assert.match(problem.script, /resultado observado/);
    assert.match(pov.script, /primeira pessoa/);
    assert.match(pov.hook_a, /POV.*Organizador/);
    assert.notEqual(problem.hook_a, problem.hook_b);
    assert.notEqual(pov.hook_a, pov.hook_b);
  }
});

test("all templates start with a filmable first frame, screen text and narration in the first three seconds", () => {
  for (const format of ["unboxing", "problem_solution", "pov"]) {
    for (const duration of [15, 30]) {
      const draft = creativeTemplate(format, "Organizador", duration);
      const opening = draft.script.split("\n\n")[0];
      assert.match(opening, /^0–3s · Gancho/);
      assert.match(opening, /Primeiro quadro/);
      assert.match(opening, /Texto na tela/);
      assert.match(opening, /narração.*A ou B/);
    }
  }
});

test("the observed reference pattern changes the opening shot and text", () => {
  const curiosity = creativeTemplate(
    "unboxing",
    "Organizador",
    15,
    "curiosity",
  );
  const result = creativeTemplate("unboxing", "Organizador", 15, "result");
  assert.match(curiosity.script, /detalhe em movimento.*/);
  assert.match(result.script, /resultado real/);
  assert.equal(
    curiosity.script.split("\n\n")[1],
    result.script.split("\n\n")[1],
  );
});
