// Tipos e catálogos da Fábrica de criativos. Sem dependências de framework:
// este módulo roda no Next.js, no worker e nos testes do Node.

export const angles = {
  dor: { label: "Dor", code: "DR", needs: ["pain"] },
  resultado: { label: "Resultado", code: "RS", needs: ["main_benefit"] },
  curiosidade: { label: "Curiosidade", code: "CU", needs: [] },
  prova: { label: "Prova", code: "PV", needs: ["proof"] },
  oferta: { label: "Oferta", code: "OF", needs: ["offer"] },
  objecao: { label: "Objeção", code: "OB", needs: ["main_objection", "objection_answer"] },
} as const satisfies Record<string, { label: string; code: string; needs: readonly (keyof BriefText)[] }>;

export type Angle = keyof typeof angles;

export const variantFormats = {
  unboxing: { label: "Unboxing", code: "UN" },
  problem_solution: { label: "Problema → solução", code: "PS" },
  pov: { label: "Review pessoal (POV)", code: "PO" },
  tutorial: { label: "Tutorial passo a passo", code: "TU" },
} as const;

export type VariantFormat = keyof typeof variantFormats;

export const shotTags = {
  produto: "Produto em destaque",
  abertura: "Abertura chamativa",
  unboxing: "Abrindo a embalagem",
  problema: "O problema acontecendo",
  uso: "Produto em uso",
  detalhe: "Close de detalhe ou textura",
  passo: "Passo de uso",
  resultado: "Resultado final",
  prova: "Prova (teste, medida, avaliação)",
} as const;

export type ShotTag = keyof typeof shotTags;

export const sceneRoles = [
  "gancho",
  "problema",
  "demonstracao",
  "passo",
  "prova",
  "resultado",
  "oferta",
  "cta",
] as const;

export type SceneRole = (typeof sceneRoles)[number];

export type Scene = {
  start: number;
  end: number;
  role: SceneRole;
  /** Clipes da biblioteca que servem para esta cena, em ordem de preferência. */
  tags: ShotTag[];
  /** O que gravar, em uma frase. */
  shot: string;
  /** Texto na tela (curto). */
  text: string;
  /** Fala ou narração sugerida. */
  voice: string;
};

export type BriefText = {
  audience: string;
  pain: string;
  main_benefit: string;
  proof: string;
  main_objection: string;
  objection_answer: string;
  offer: string;
};

export type Brief = BriefText & { price_brl: number | null };

export type ProductInfo = { id: string; name: string; description: string | null };

export type Duration = 15 | 30;

export type VariantDraft = {
  code: string;
  angle: Angle;
  format: VariantFormat;
  duration_seconds: Duration;
  hook: string;
  scenes: Scene[];
  caption: string;
  source: "template" | "ai";
};

export type ReviewCheck = {
  id: string;
  label: string;
  weight: number;
  passed: boolean;
  fix: string;
};

export type Review = {
  score: number;
  blocked: boolean;
  checks: ReviewCheck[];
};

export type ReviewedVariant = VariantDraft & { review: Review; score: number };

export const passingScore = 8;

export const emptyBrief: Brief = {
  audience: "",
  pain: "",
  main_benefit: "",
  proof: "",
  main_objection: "",
  objection_answer: "",
  offer: "",
  price_brl: null,
};
