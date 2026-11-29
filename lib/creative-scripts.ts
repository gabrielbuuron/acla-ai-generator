export type CreativeDuration = 15 | 30;

export const creativeFormats = {
  unboxing: {
    label: "Unboxing",
    hint: "Use fotos ou clipes reais para conferir embalagem, cor e conteúdo da caixa.",
  },
  problem_solution: {
    label: "Problema → solução",
    hint: "Demonstre um problema real e mostre o resultado que você consegue comprovar.",
  },
  pov: {
    label: "POV",
    hint: "Filme do ponto de vista de quem usa o produto em uma situação cotidiana.",
  },
} as const;

export const openingPatterns = {
  action: "Ação imediata",
  curiosity: "Revelação parcial",
  result: "Resultado primeiro",
} as const;

export type OpeningPattern = keyof typeof openingPatterns;

export type CreativeFormat = keyof typeof creativeFormats;

export function isCreativeFormat(value: string): value is CreativeFormat {
  return Object.hasOwn(creativeFormats, value);
}

export type CreativeDraft = {
  id: string;
  product_id: string;
  campaign_id: string | null;
  duration_seconds: CreativeDuration;
  format: CreativeFormat;
  hook_a: string;
  hook_b: string;
  script: string;
  reference_url: string | null;
  status: "draft" | "in_review" | "approved";
  approved_hook: "A" | "B" | null;
  updated_at: string;
};

export function creativeTemplate(
  format: CreativeFormat,
  name: string,
  duration: CreativeDuration,
  pattern: OpeningPattern = "action",
) {
  const product = name.length <= 28 ? name : "este produto";
  const firstFrame =
    pattern === "curiosity"
      ? "Mostre um detalhe em movimento sem revelar tudo. Corte para um plano que explique o que aparece."
      : pattern === "result"
        ? "Mostre um resultado real que você consegue demonstrar. Corte para a cena que explica como chegou ali."
        : {
            problem_solution:
              "Mostre a dificuldade em ação. Corte para o produto entrando em cena.",
            pov: "Em primeira pessoa, a mão já pega o produto durante a tarefa.",
            unboxing:
              "A mão já rompe o lacre ou levanta a tampa. Mostre um vislumbre do produto.",
          }[format];
  const screenText = {
    action: {
      problem_solution: "Dá trabalho?",
      pov: "POV: você vai testar",
      unboxing: "O que veio?",
    }[format],
    curiosity: "Olha esse detalhe",
    result: "Olha o resultado",
  }[pattern];
  const opening = `0–3s · Gancho — Primeiro quadro: ${firstFrame} Texto na tela: “${screenText}”. Comece a narração com a abertura A ou B.`;
  if (format === "problem_solution") {
    return {
      hook_a: `Olha como eu uso ${product}.`,
      hook_b: `Isso dá trabalho? Olha este teste.`,
      script: (duration === 15
        ? [
            opening,
            "3–9s · Solução — Filme o produto em uso e mostre como ele ajuda nessa tarefa.",
            "9–12s · Resultado — Mostre o resultado observado e descreva o que mudou.",
            "12–15s · CTA — Texto na tela e voz: Veja o produto no TikTok Shop.",
          ]
        : [
            opening,
            "3–9s · Contexto — Mostre como a tarefa acontece no dia a dia.",
            "9–19s · Solução — Filme o uso do produto passo a passo e destaque um detalhe útil.",
            "19–25s · Resultado — Mostre o resultado observado. Mantenha as condições comparáveis.",
            "25–30s · CTA — Texto na tela e voz: Veja os detalhes no TikTok Shop.",
          ]
      ).join("\n\n"),
    };
  }

  if (format === "pov") {
    return {
      hook_a: `POV: você acabou de pegar ${product}.`,
      hook_b: `Olha isso do meu ponto de vista.`,
      script: (duration === 15
        ? [
            opening,
            "3–8s · Ação — Mostre suas mãos usando o produto em uma tarefa comum.",
            "8–12s · Detalhe — Aproxime a câmera do que aparece naturalmente no uso.",
            "12–15s · CTA — Texto na tela e voz: Veja o produto no TikTok Shop.",
          ]
        : [
            opening,
            "3–9s · Rotina — Mostre o ambiente e a tarefa com uma frase curta na tela.",
            "9–18s · Ação — Demonstre o uso pela perspectiva de quem está fazendo a tarefa.",
            "18–25s · Resultado — Filme o que aconteceu e comente um detalhe que você observou.",
            "25–30s · CTA — Texto na tela e voz: Confira os detalhes no TikTok Shop.",
          ]
      ).join("\n\n"),
    };
  }

  return {
    hook_a: `Abri ${product}. Olha o que veio.`,
    hook_b: `O que vem na caixa de ${product}?`,
    script:
      duration === 15
        ? [
            opening,
            "3–8s · Revelação — Revele o produto inteiro e mostre os itens que vieram.",
            "8–12s · Demonstração — Mostre um detalhe ou um uso que você consiga filmar.",
            "12–15s · CTA — Texto na tela e voz: Confira o produto no TikTok Shop.",
          ].join("\n\n")
        : [
            opening,
            "3–10s · Revelação — Revele o produto inteiro em plano próximo.",
            "10–17s · Conteúdo da caixa — Mostre cada item incluído. Adicione os nomes na tela.",
            "17–25s · Demonstração — Mostre o primeiro uso. Narre o que você consegue observar.",
            "25–30s · CTA — Texto na tela e voz: Confira os detalhes do produto no TikTok Shop.",
          ].join("\n\n"),
  };
}
