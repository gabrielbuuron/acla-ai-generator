import {
  angles,
  variantFormats,
  type Angle,
  type Brief,
  type BriefText,
  type Duration,
  type ProductInfo,
  type Scene,
  type SceneRole,
  type ShotTag,
  type VariantDraft,
  type VariantFormat,
} from "./types.ts";

// Estrutura fixa por formato e duração: tempos, função e clipes de cada cena.
// O conteúdo (texto, fala, tomada) vem do modelo de linguagem ou dos modelos
// de roteiro abaixo; a estrutura nunca muda, para o revisor e o worker.
type Slot = { start: number; end: number; role: SceneRole; tags: ShotTag[] };

const slot = (start: number, end: number, role: SceneRole, ...tags: ShotTag[]): Slot => ({ start, end, role, tags });

export const skeletons: Record<VariantFormat, Record<Duration, Slot[]>> = {
  unboxing: {
    15: [
      slot(0, 3, "gancho", "unboxing", "produto", "abertura"),
      slot(3, 7, "demonstracao", "produto", "detalhe"),
      slot(7, 11, "resultado", "uso", "resultado"),
      slot(11, 15, "cta", "produto", "resultado"),
    ],
    30: [
      slot(0, 3, "gancho", "unboxing", "produto", "abertura"),
      slot(3, 9, "demonstracao", "produto", "detalhe"),
      slot(9, 15, "demonstracao", "uso", "detalhe"),
      slot(15, 21, "prova", "prova", "uso"),
      slot(21, 26, "resultado", "resultado", "uso"),
      slot(26, 30, "cta", "produto", "resultado"),
    ],
  },
  problem_solution: {
    15: [
      slot(0, 3, "gancho", "problema", "produto", "abertura"),
      slot(3, 7, "demonstracao", "uso", "produto"),
      slot(7, 11, "resultado", "resultado", "prova"),
      slot(11, 15, "cta", "produto", "resultado"),
    ],
    30: [
      slot(0, 3, "gancho", "problema", "produto", "abertura"),
      slot(3, 8, "problema", "problema"),
      slot(8, 15, "demonstracao", "uso", "produto"),
      slot(15, 21, "prova", "prova", "detalhe"),
      slot(21, 26, "resultado", "resultado"),
      slot(26, 30, "cta", "produto", "resultado"),
    ],
  },
  pov: {
    15: [
      slot(0, 3, "gancho", "uso", "produto", "abertura"),
      slot(3, 8, "demonstracao", "uso", "detalhe"),
      slot(8, 11, "resultado", "resultado", "detalhe"),
      slot(11, 15, "cta", "produto", "resultado"),
    ],
    30: [
      slot(0, 3, "gancho", "uso", "produto", "abertura"),
      slot(3, 9, "demonstracao", "uso"),
      slot(9, 15, "demonstracao", "detalhe", "uso"),
      slot(15, 21, "prova", "prova", "resultado"),
      slot(21, 26, "resultado", "resultado"),
      slot(26, 30, "cta", "produto", "resultado"),
    ],
  },
  tutorial: {
    15: [
      slot(0, 3, "gancho", "resultado", "produto", "abertura"),
      slot(3, 6, "passo", "passo", "uso"),
      slot(6, 9, "passo", "passo", "uso"),
      slot(9, 12, "resultado", "resultado"),
      slot(12, 15, "cta", "produto", "resultado"),
    ],
    30: [
      slot(0, 3, "gancho", "resultado", "produto", "abertura"),
      slot(3, 9, "passo", "passo", "uso"),
      slot(9, 15, "passo", "passo", "uso"),
      slot(15, 21, "passo", "passo", "detalhe"),
      slot(21, 26, "resultado", "resultado", "prova"),
      slot(26, 30, "cta", "produto", "resultado"),
    ],
  },
};

const clean = (value: string) => value.trim().replace(/\s+/g, " ").replace(/[.!?…]+$/, "");
const cap = (value: string) => (value ? value[0].toLocaleUpperCase("pt-BR") + value.slice(1) : value);
const low = (value: string) => (value ? value[0].toLocaleLowerCase("pt-BR") + value.slice(1) : value);

function short(value: string, max: number) {
  if (value.length <= max) return value;
  const cut = value.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 12 ? cut.slice(0, space) : value.slice(0, max)).replace(/[,;:\s]+$/, "");
}

export function briefCompleteness(brief: Brief) {
  const fields: (keyof BriefText)[] = ["audience", "pain", "main_benefit", "proof", "main_objection", "objection_answer", "offer"];
  const filled = fields.filter((field) => brief[field].trim().length >= 3);
  return {
    filled: filled.length,
    total: fields.length,
    missing: fields.filter((field) => !filled.includes(field)),
    ready: ["pain", "main_benefit", "proof"].every((field) => filled.includes(field as keyof BriefText)),
  };
}

export function availableAngles(brief: Brief): Angle[] {
  return (Object.keys(angles) as Angle[]).filter((angle) =>
    angles[angle].needs.every((field) => brief[field].trim().length >= 3),
  );
}

export function productPrefix(name: string) {
  const letters = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return (letters + "XXX").slice(0, 3);
}

export function variantCode(product: string, angle: Angle, format: VariantFormat, duration: Duration, batch: string, index: number) {
  const tag = batch.replace(/[^0-9a-f]/gi, "").slice(0, 4).toUpperCase().padEnd(4, "0");
  return `${productPrefix(product)}-${angles[angle].code}${variantFormats[format].code}${duration}-${tag}-${String(index + 1).padStart(2, "0")}`;
}

export type Combo = { angle: Angle; format: VariantFormat; duration: Duration };

/** Distribui o lote entre ângulos primeiro, depois formatos e durações. */
export function planBatch(brief: Brief, count: number, durations: Duration[] = [15], formats?: VariantFormat[]): Combo[] {
  const usable = availableAngles(brief);
  const formatList = formats?.length ? formats : (Object.keys(variantFormats) as VariantFormat[]);
  const combos: Combo[] = [];
  const total = Math.max(1, Math.min(count, 40));
  for (let round = 0; combos.length < total && round < formatList.length * durations.length; round++) {
    for (let a = 0; a < usable.length && combos.length < total; a++) {
      const format = formatList.at((a + round) % formatList.length)!;
      const duration = durations.at(Math.floor(round / formatList.length) % durations.length)!;
      combos.push({ angle: usable.at(a)!, format, duration });
    }
  }
  return combos;
}

const fits = (value: string, max = 42) => value.length > 0 && value.length <= max;

function hookFor(angle: Angle, product: string, brief: Brief, variant: number) {
  const pain = clean(brief.pain);
  const benefit = clean(brief.main_benefit);
  const proof = clean(brief.proof);
  const offer = clean(brief.offer);
  const objection = clean(brief.main_objection);
  const options: Record<Angle, { hook: string; screen: string }[]> = {
    dor: [
      { hook: `${cap(pain)}? Resolvi com isso`, screen: fits(cap(pain) + "?") ? cap(pain) + "?" : "Isso acontece com você?" },
      { hook: `Se ${low(pain)} te irrita, assiste até o fim`, screen: "Isso te irrita também?" },
    ],
    resultado: [
      { hook: `${cap(benefit)}. Olha a diferença`, screen: fits(cap(benefit)) ? cap(benefit) : "Olha a diferença" },
      { hook: `Testei o ${product} e o resultado foi esse`, screen: "Olha o resultado" },
    ],
    curiosidade: [
      { hook: `O detalhe do ${product} que ninguém mostra`, screen: "O detalhe que ninguém mostra" },
      { hook: `Achei que o ${product} era exagero. Testei`, screen: "Achei que era exagero" },
    ],
    prova: [
      { hook: `${cap(proof)}. Eu testei`, screen: fits(cap(proof)) ? cap(proof) : "Eu testei na prática" },
      { hook: `Fiz o teste com o ${product} pra você ver`, screen: "Fiz o teste pra você ver" },
    ],
    oferta: [
      { hook: `${cap(offer)}. Olha o que vem`, screen: fits(cap(offer)) ? cap(offer) : "Olha o que vem" },
      { hook: `Vale a pena o ${product}? Olha o que vem`, screen: "Vale a pena? Olha o que vem" },
    ],
    objecao: [
      { hook: `"${cap(objection)}?" Eu também achei`, screen: fits(cap(objection) + "?") ? cap(objection) + "?" : "Eu também duvidei" },
      { hook: `${cap(objection)}? Vê isso antes de comprar`, screen: "Vê isso antes de comprar" },
    ],
  };
  const choice = options[angle][variant % 2];
  return { hook: short(choice.hook, 90), screen: choice.screen };
}

function middleCopy(angle: Angle, product: string, brief: Brief) {
  const answer = clean(brief.objection_answer);
  const offer = clean(brief.offer);
  const proof = clean(brief.proof);
  switch (angle) {
    case "objecao":
      return { text: fits(cap(answer)) ? cap(answer) : "Olha como encaixa", voice: answer ? `Pode ficar tranquila: ${low(answer)}.` : `Olha como o ${product} encaixa.` };
    case "oferta":
      return { text: "Olha tudo que vem", voice: offer ? `Vem assim: ${low(offer)}.` : `Olha tudo que vem com o ${product}.` };
    case "prova":
      return { text: "Fiz o teste de verdade", voice: proof ? `Testei: ${low(proof)}.` : "Fiz o teste de verdade." };
    case "dor":
      return { text: "Coloquei isso aqui", voice: `Coloquei o ${product} e mudou tudo.` };
    case "curiosidade":
      return { text: "Repara nesse detalhe", voice: `Repara nesse detalhe do ${product}.` };
    case "resultado":
      return { text: "É só usar assim", voice: `Olha como funciona o ${product}.` };
  }
}

function sceneCopy(angle: Angle, role: SceneRole, format: VariantFormat, step: number, product: string, brief: Brief, hook: { hook: string; screen: string }) {
  const benefit = clean(brief.main_benefit) || `o resultado do ${product}`;
  const proof = clean(brief.proof);
  const offer = clean(brief.offer);
  switch (role) {
    case "gancho":
      return {
        shot:
          format === "unboxing"
            ? `Mão abrindo a embalagem do ${product}, já mostrando o produto.`
            : format === "problem_solution"
              ? `O problema acontecendo, com o ${product} já no quadro.`
              : format === "tutorial"
                ? `O resultado final pronto, com o ${product} ao lado.`
                : `Sua mão pegando o ${product} no meio da tarefa.`,
        text: hook.screen,
        voice: hook.hook + ".",
      };
    case "problema":
      return {
        shot: "Close do problema acontecendo de verdade.",
        text: fits(cap(clean(brief.pain))) ? cap(clean(brief.pain)) : "Todo dia era assim",
        voice: `Todo dia era assim: ${low(clean(brief.pain) || "o mesmo problema")}.`,
      };
    case "demonstracao": {
      const middle = step === 0 ? middleCopy(angle, product, brief) : { text: "Repara nesse detalhe", voice: `Repara nesse detalhe do ${product}.` };
      return {
        shot: step === 0 ? `O ${product} sendo usado de perto.` : `Detalhe do ${product} em close, mostrando a textura ou o encaixe.`,
        ...middle,
      };
    }
    case "passo":
      return {
        shot: `Passo ${step + 1}: mostre a mão fazendo a etapa com o ${product}.`,
        text: `Passo ${step + 1}`,
        voice: step === 0 ? `Primeiro, prepara o ${product}.` : step === 1 ? "Depois, encaixa assim." : "E finaliza desse jeito.",
      };
    case "prova":
      return {
        shot: "Mostre a prova filmada: teste, medida ou comparação real.",
        text: fits(cap(proof)) ? cap(proof) : "Testei na prática",
        voice: proof ? `${cap(proof)}.` : "Fiz o teste na prática.",
      };
    case "resultado":
      return {
        shot: "O resultado final em plano aberto, sem filtro.",
        text: fits(cap(benefit)) ? cap(benefit) : "Olha o resultado",
        voice: `Resultado: ${low(benefit)}.`,
      };
    case "oferta":
      return {
        shot: `O ${product} completo na mesa.`,
        text: fits(cap(offer)) ? cap(offer) : "Condição especial",
        voice: offer ? `${cap(offer)}.` : "Tem condição especial hoje.",
      };
    case "cta":
      return {
        shot: `O ${product} em destaque, apontando para o carrinho.`,
        text: "Toque no carrinho laranja",
        voice: offer ? `Toca no carrinho laranja e garante o seu: ${low(offer)}.` : "Toca no carrinho laranja e garante o seu.",
      };
  }
}

export function captionFor(hook: string, product: string, brief: Brief) {
  const benefit = clean(brief.main_benefit);
  const parts = [hook.replace(/[.!?…]*$/, "") + ".", benefit ? cap(benefit) + "." : "", `Toque no carrinho laranja para ver o ${product}.`];
  return [parts.filter(Boolean).join(" "), "#tiktokshop #achadinhos #testei"].join("\n\n");
}

export function fillSkeleton(
  angle: Angle,
  format: VariantFormat,
  duration: Duration,
  product: string,
  brief: Brief,
  hook: { hook: string; screen: string },
): Scene[] {
  const counters: Partial<Record<SceneRole, number>> = {};
  return skeletons[format][duration].map((s) => {
    const step = counters[s.role] ?? 0;
    counters[s.role] = step + 1;
    return { ...s, tags: [...s.tags], ...sceneCopy(angle, s.role, format, step, product, brief, hook) };
  });
}

export function templateVariant(product: ProductInfo, brief: Brief, combo: Combo, code: string, variant = 0): VariantDraft {
  const name = short(product.name.trim(), 28);
  const hook = hookFor(combo.angle, name, brief, variant);
  return {
    code,
    angle: combo.angle,
    format: combo.format,
    duration_seconds: combo.duration,
    hook: hook.hook,
    scenes: fillSkeleton(combo.angle, combo.format, combo.duration, name, brief, hook),
    caption: captionFor(hook.hook, name, brief),
    source: "template",
  };
}
