import type { Brief, ProductInfo, Review, ReviewCheck, VariantDraft } from "./types.ts";

// Revisor automático: nota de 0 a 10 com critérios fixos e uma correção
// sugerida para cada falha. Uma promessa proibida bloqueia a variação.

const genericHooks = [
  /^(olha|olhem|veja|vem ver|para tudo|gente|meu deus|socorro|uau)( isso| só| aqui)?[!.…?\s]*$/i,
  /^(você|vc) precisa (ver|conhecer) isso[!.…?\s]*$/i,
  /^(achadinho|achado) do dia[!.…?\s]*$/i,
];

const bannedClaims: { pattern: RegExp; reason: string }[] = [
  { pattern: /\bcura(r|m)?\b/i, reason: "promessa de cura" },
  { pattern: /\bgarantid[oa]s?\b/i, reason: "resultado garantido" },
  { pattern: /\b100\s?%/i, reason: "promessa de 100%" },
  { pattern: /\bmilagr/i, reason: "promessa milagrosa" },
  { pattern: /emagre\w*\s+\d+/i, reason: "promessa de emagrecimento" },
  { pattern: /sem (nenhum )?efeitos? colatera/i, reason: "alegação de saúde" },
  { pattern: /aprovad[oa] pela anvisa/i, reason: "alegação regulatória" },
  { pattern: /\bo melhor (do|da) (brasil|mundo|mercado)\b/i, reason: "superlativo sem prova" },
  { pattern: /resultado imediato|nunca mais (vai|terá|tera)/i, reason: "promessa absoluta" },
];

// Texto na tela que termina em conector foi cortado no meio da frase.
const danglingEnd = /(\s(que|de|do|da|dos|das|e|o|a|os|as|com|para|pra|em|no|na|um|uma|seu|sua)|[:,;])\s*$/i;

const ctaWords = /(carrinho|tiktok shop|link|toca|toque|clica|clique|garant)/i;

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

const stopWords = new Set([
  "para", "pra", "com", "sem", "uma", "esse", "essa", "este", "esta", "isso", "mais", "muito",
  "voce", "como", "que", "por", "dos", "das", "nos", "nas", "seu", "sua", "meu", "minha", "olha",
  "ainda", "ficou", "fica", "todo", "toda", "vem", "vai", "tem", "nao",
]);

export function keywords(...values: (string | null | undefined)[]) {
  const words = new Set<string>();
  for (const value of values) {
    for (const word of normalize(value ?? "").split(/[^a-z0-9]+/)) {
      if (word.length >= 4 && !stopWords.has(word)) words.add(word);
    }
  }
  return words;
}

function mentions(text: string, words: Set<string>) {
  const normalized = normalize(text);
  for (const word of words) if (normalized.includes(word)) return true;
  return false;
}

export function findBannedClaims(text: string) {
  return bannedClaims.filter(({ pattern }) => pattern.test(text)).map(({ reason }) => reason);
}

function wordCount(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function reviewVariant(variant: VariantDraft, product: ProductInfo, brief: Brief): Review {
  const scenes = variant.scenes;
  const first = scenes[0];
  const last = scenes.at(-1);
  const specific = keywords(product.name, brief.pain, brief.main_benefit, brief.proof, brief.offer, brief.main_objection);
  const benefitWords = keywords(brief.main_benefit, brief.proof);
  const allText = [variant.hook, variant.caption, ...scenes.flatMap((s) => [s.text, s.voice])].join(" \n ");
  const banned = findBannedClaims(allText);
  const maxScene = variant.duration_seconds === 15 ? 5 : 7;
  const timingOk =
    scenes.length >= 3 &&
    first?.start === 0 &&
    last?.end === variant.duration_seconds &&
    scenes.every((scene, i) => scene.end > scene.start && (i === 0 || scene.start === scenes[i - 1].end)) &&
    scenes.every((scene) => scene.end - scene.start <= maxScene);
  const hookWords = wordCount(variant.hook);

  const checks: ReviewCheck[] = [
    {
      id: "gancho_especifico",
      label: "Gancho específico",
      weight: 2,
      passed:
        !genericHooks.some((pattern) => pattern.test(variant.hook.trim())) &&
        (mentions(variant.hook, specific) || /\d/.test(variant.hook)),
      fix: "Cite no gancho a dor, o resultado, um número ou o nome do produto. Evite frases genéricas como \"Olha isso\".",
    },
    {
      id: "gancho_curto",
      label: "Gancho lido em 2 segundos",
      weight: 1,
      passed: hookWords >= 3 && hookWords <= 14 && (first?.text.length ?? 99) <= 42,
      fix: "Use de 3 a 14 palavras no gancho e até 42 caracteres no texto da primeira cena.",
    },
    {
      id: "produto_cedo",
      label: "Produto visível no início",
      weight: 1.5,
      passed:
        Boolean(first) &&
        first.start === 0 &&
        first.end <= 3 &&
        first.tags.some((tag) => tag === "produto" || tag === "unboxing"),
      fix: "A primeira cena deve durar até 3 s e mostrar o produto (clipe com etiqueta Produto ou Unboxing).",
    },
    {
      id: "beneficio_concreto",
      label: "Benefício concreto",
      weight: 1.5,
      passed: scenes.some(
        (scene) => /\d/.test(scene.text + scene.voice) || (benefitWords.size > 0 && mentions(scene.text + " " + scene.voice, benefitWords)),
      ),
      fix: "Mostre e diga o benefício principal da ficha, de preferência com um número ou uma comparação.",
    },
    {
      id: "prova",
      label: "Prova ou resultado na tela",
      weight: 1,
      passed: scenes.some((scene) => scene.role === "prova" || scene.role === "resultado"),
      fix: "Inclua uma cena de resultado ou de prova filmada com o produto real.",
    },
    {
      id: "cta",
      label: "Chamada para o carrinho",
      weight: 1.5,
      passed: last?.role === "cta" && ctaWords.test(last.text + " " + last.voice),
      fix: "Termine com uma cena de chamada que mande tocar no carrinho laranja.",
    },
    {
      id: "legendas",
      label: "Textos curtos na tela",
      weight: 0.5,
      passed: scenes.every((scene) => scene.text.length <= 42 && wordCount(scene.text) <= 8 && !danglingEnd.test(scene.text)),
      fix: "Cada texto na tela deve ter até 42 caracteres, 8 palavras e uma frase completa (sem cortar no meio).",
    },
    {
      id: "ritmo",
      label: "Ritmo de cortes",
      weight: 0.5,
      passed: timingOk,
      fix: `As cenas devem cobrir de 0 a ${variant.duration_seconds} s, sem buracos, com no máximo ${maxScene} s cada.`,
    },
    {
      id: "sem_promessa",
      label: "Sem promessas proibidas",
      weight: 0.5,
      passed: banned.length === 0,
      fix: banned.length
        ? `Remova: ${banned.join(", ")}. Mostre o resultado real em vez de prometer.`
        : "Mostre o resultado real em vez de prometer.",
    },
  ];

  const raw = checks.reduce((total, check) => total + (check.passed ? check.weight : 0), 0);
  const blocked = banned.length > 0;
  const score = Math.round(Math.min(raw, blocked ? 4 : 10) * 10) / 10;
  return { score, blocked, checks };
}
