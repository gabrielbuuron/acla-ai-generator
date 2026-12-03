import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import { angles, variantFormats, type Brief, type ProductInfo, type VariantDraft } from "./types.ts";
import { captionFor, skeletons, type Combo } from "./generator.ts";
import { reviewVariant } from "./review.ts";

// Escrita com modelo de linguagem: a estrutura (tempos, função e clipes de
// cada cena) vem do esqueleto; o modelo só escreve gancho, tomada, texto,
// fala e legenda. Tudo passa pelo mesmo revisor do modelo de roteiro.

export const defaultModel = "anthropic/claude-sonnet-5.5";

export function aiConfigured(env: Record<string, string | undefined> = process.env) {
  return Boolean(env.AI_GATEWAY_API_KEY || env.VERCEL_OIDC_TOKEN);
}

export function resolveModel(env: Record<string, string | undefined> = process.env): LanguageModel {
  return env.ACLA_AI_MODEL || defaultModel;
}

const sceneSchema = z.object({
  shot: z.string().min(5).max(200).describe("O que filmar nesta cena, em uma frase, com o produto real."),
  text: z.string().min(2).max(42).describe("Texto na tela: até 42 caracteres e 8 palavras."),
  voice: z.string().min(2).max(220).describe("Fala natural em português do Brasil, como quem indica para uma amiga."),
});

export function copySchema(sceneCount: number) {
  return z.object({
    hook: z.string().min(8).max(90).describe("Frase do gancho, 3 a 14 palavras."),
    scenes: z.array(sceneSchema).length(sceneCount),
    caption: z.string().min(10).max(600).describe("Legenda do post, sem hashtags."),
  });
}

const rules = `Você escreve roteiros de vídeos curtos que vendem no TikTok Shop Brasil.
Regras obrigatórias:
- O gancho cita a dor, o resultado, um número ou o produto. Nada de "Olha isso", "Gente" ou "Para tudo".
- O gancho tem de 3 a 14 palavras e o texto da primeira cena cabe em 42 caracteres.
- O produto real aparece na primeira cena.
- Mostre e diga o benefício principal da ficha, de preferência com número ou comparação.
- Use só fatos da ficha. Não invente números, testes, avaliações ou preços.
- Proibido: cura, garantido, 100%, milagre, promessas de emagrecimento, "o melhor do Brasil", "resultado imediato", "nunca mais".
- Cada texto na tela tem até 42 caracteres e 8 palavras.
- A última cena manda tocar no carrinho laranja.
- Tom de conversa, português do Brasil, frases curtas, sem cara de anúncio.`;

function briefLines(product: ProductInfo, brief: Brief) {
  return [
    `Produto: ${product.name}`,
    product.description ? `Descrição: ${product.description}` : "",
    brief.audience ? `Público: ${brief.audience}` : "",
    brief.pain ? `Dor: ${brief.pain}` : "",
    brief.main_benefit ? `Benefício principal: ${brief.main_benefit}` : "",
    brief.proof ? `Prova real: ${brief.proof}` : "",
    brief.main_objection ? `Objeção: ${brief.main_objection}` : "",
    brief.objection_answer ? `Resposta à objeção: ${brief.objection_answer}` : "",
    brief.offer ? `Oferta: ${brief.offer}` : "",
    brief.price_brl != null ? `Preço: R$ ${brief.price_brl.toFixed(2).replace(".", ",")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function promptFor(product: ProductInfo, brief: Brief, combo: Combo, feedback: string[] = []) {
  const slots = skeletons[combo.format][combo.duration];
  return [
    briefLines(product, brief),
    "",
    `Ângulo: ${angles[combo.angle].label}. Formato: ${variantFormats[combo.format].label}. Duração: ${combo.duration} s.`,
    "Escreva exatamente estas cenas, nesta ordem:",
    ...slots.map((s, i) => `${i + 1}. ${s.start}–${s.end}s · ${s.role} · clipe: ${s.tags.join(", ")}`),
    feedback.length ? `\nA versão anterior foi reprovada. Corrija:\n- ${feedback.join("\n- ")}` : "",
  ].join("\n");
}

export async function aiVariant(
  model: LanguageModel,
  product: ProductInfo,
  brief: Brief,
  combo: Combo,
  code: string,
  feedback: string[] = [],
): Promise<VariantDraft> {
  const slots = skeletons[combo.format][combo.duration];
  const { output } = await generateText({
    model,
    system: rules,
    prompt: promptFor(product, brief, combo, feedback),
    output: Output.object({ schema: copySchema(slots.length) }),
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(45_000),
  });
  const hook = output.hook.trim();
  return {
    code,
    angle: combo.angle,
    format: combo.format,
    duration_seconds: combo.duration,
    hook,
    scenes: slots.map((s, i) => ({
      ...s,
      tags: [...s.tags],
      shot: output.scenes[i].shot.trim(),
      text: output.scenes[i].text.trim(),
      voice: output.scenes[i].voice.trim(),
    })),
    caption: `${output.caption.trim()}\n\n#tiktokshop #achadinhos #testei`.slice(0, 2200) || captionFor(hook, product.name, brief),
    source: "ai",
  };
}

/** Escreve, revisa e reescreve uma vez com as correções do revisor. */
export async function aiReviewedVariant(model: LanguageModel, product: ProductInfo, brief: Brief, combo: Combo, code: string) {
  const first = await aiVariant(model, product, brief, combo, code);
  const firstReview = reviewVariant(first, product, brief);
  if (firstReview.score >= 8 && !firstReview.blocked) return { variant: first, review: firstReview };
  const fixes = firstReview.checks.filter((check) => !check.passed).map((check) => check.fix);
  const second = await aiVariant(model, product, brief, combo, code, fixes);
  const secondReview = reviewVariant(second, product, brief);
  return secondReview.score >= firstReview.score
    ? { variant: second, review: secondReview }
    : { variant: first, review: firstReview };
}
