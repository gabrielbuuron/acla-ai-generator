import { availableAngles, type Combo } from "./generator.ts";
import { angles, variantFormats, type Angle, type Brief, type Duration, type VariantFormat } from "./types.ts";

// Aprendizado por variação: soma as métricas de cada vídeo publicado,
// agrupa por ângulo × formato e decide o próximo lote. ~70% das vagas
// repetem combinações que já venderam (amostragem de Thompson sobre a taxa de
// pedidos por mil visualizações, no máximo 3 por lote) e o restante testa as
// combinações com menos dados.

export type MetricRecord = {
  variant_id: string;
  metric_day: string;
  cumulative: boolean;
  views: number;
  product_clicks: number;
  orders: number;
  gmv_brl: number;
};

export type PublishedVariant = {
  id: string;
  code: string;
  hook: string;
  angle: Angle;
  format: VariantFormat;
  duration_seconds: Duration;
};

export type Totals = { views: number; clicks: number; orders: number; gmv: number };
export type VariantResult = PublishedVariant & Totals;
export type ArmStats = Totals & { key: string; angle: Angle; format: VariantFormat; videos: number };

const zero = (): Totals => ({ views: 0, clicks: 0, orders: 0, gmv: 0 });

/** Linhas diárias somam; sem elas, vale o último total acumulado importado. */
export function variantTotals(records: MetricRecord[]): Totals {
  const daily = records.filter((r) => !r.cumulative);
  const pick = daily.length
    ? daily
    : records.filter((r) => r.cumulative).sort((a, b) => b.metric_day.localeCompare(a.metric_day)).slice(0, 1);
  return pick.reduce(
    (t, r) => ({
      views: t.views + Number(r.views),
      clicks: t.clicks + Number(r.product_clicks),
      orders: t.orders + Number(r.orders),
      gmv: t.gmv + Number(r.gmv_brl),
    }),
    zero(),
  );
}

export function variantResults(variants: PublishedVariant[], metrics: MetricRecord[]): VariantResult[] {
  const byVariant = new Map<string, MetricRecord[]>();
  for (const m of metrics) byVariant.set(m.variant_id, [...(byVariant.get(m.variant_id) ?? []), m]);
  return variants.map((v) => ({ ...v, ...variantTotals(byVariant.get(v.id) ?? []) }));
}

export function armStats(results: VariantResult[]): ArmStats[] {
  const arms = new Map<string, ArmStats>();
  for (const r of results) {
    const key = `${r.angle}/${r.format}`;
    const arm = arms.get(key) ?? { key, angle: r.angle, format: r.format, videos: 0, ...zero() };
    arm.videos++;
    arm.views += r.views;
    arm.clicks += r.clicks;
    arm.orders += r.orders;
    arm.gmv += r.gmv;
    arms.set(key, arm);
  }
  return [...arms.values()];
}

export const perThousand = (orders: number, views: number) => (views > 0 ? (orders / views) * 1000 : 0);

/** Totais por ângulo ou por formato, ordenados por pedidos a cada mil views. */
export function breakdown(results: VariantResult[], by: "angle" | "format") {
  const groups = new Map<string, Totals & { label: string; videos: number }>();
  for (const r of results) {
    const id = r[by];
    const label = by === "angle" ? angles[r.angle].label : variantFormats[r.format].label;
    const g = groups.get(id) ?? { label, videos: 0, ...zero() };
    g.videos++;
    g.views += r.views;
    g.clicks += r.clicks;
    g.orders += r.orders;
    g.gmv += r.gmv;
    groups.set(id, g);
  }
  return [...groups.values()].sort((a, b) => perThousand(b.orders, b.views) - perThousand(a.orders, a.views) || b.orders - a.orders);
}

/** Gerador pseudoaleatório com semente, para o plano ser reproduzível em teste. */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(random: () => number) {
  const u = Math.max(random(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

/** Amostra Gamma(shape, 1) pelo método de Marsaglia e Tsang. */
export function sampleGamma(shape: number, random: () => number): number {
  if (shape < 1) return sampleGamma(shape + 1, random) * Math.pow(Math.max(random(), 1e-12), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(random);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = random();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

export type LearnedPlan = { combos: Combo[]; exploit: number; explore: number; learning: boolean };

/**
 * Monta o próximo lote. Sem visualizações registradas, distribui por igual
 * (como o planBatch). Com dados, ~70% Thompson e ~30% exploração.
 */
export function learnedPlan(
  brief: Brief,
  count: number,
  durations: Duration[],
  stats: ArmStats[],
  random: () => number = Math.random,
  formats: VariantFormat[] = Object.keys(variantFormats) as VariantFormat[],
): LearnedPlan {
  const usable = availableAngles(brief);
  const arms = usable.flatMap((angle) => formats.map((format) => ({ angle, format, key: `${angle}/${format}` })));
  const byKey = new Map(stats.map((s) => [s.key, s]));
  const total = Math.max(1, Math.min(count, 40));
  // Só repete o que já vendeu: combinação medida e sem pedidos não volta.
  const sellers = arms.filter((arm) => (byKey.get(arm.key)?.orders ?? 0) > 0);
  if (!sellers.length) return { combos: [], exploit: 0, explore: total, learning: false };

  const exploitSlots = Math.round(total * 0.7);
  const combos: Combo[] = [];
  const used = new Map<string, number>();
  const duration = (i: number) => durations.at(i % durations.length)!;
  // Prior fraco: 1 pedido a cada mil views, equivalente a mil views de evidência.
  for (let i = 0; i < exploitSlots; i++) {
    let best: (typeof arms)[number] | undefined;
    let bestDraw = -1;
    for (const arm of sellers) {
      if ((used.get(arm.key) ?? 0) >= 3) continue;
      const s = byKey.get(arm.key);
      const draw = sampleGamma(1 + (s?.orders ?? 0), random) / (1 + (s?.views ?? 0) / 1000);
      if (draw > bestDraw) {
        bestDraw = draw;
        best = arm;
      }
    }
    if (!best) break;
    used.set(best.key, (used.get(best.key) ?? 0) + 1);
    combos.push({ angle: best.angle, format: best.format, duration: duration(i) });
  }
  // Exploração: combinações com menos vídeos publicados, depois as não usadas neste lote.
  const explore = arms
    .filter((arm) => !sellers.includes(arm))
    .map((arm) => ({ arm, videos: byKey.get(arm.key)?.videos ?? 0, tie: random() }))
    .sort((a, b) => a.videos - b.videos || (used.get(a.arm.key) ?? 0) - (used.get(b.arm.key) ?? 0) || a.tie - b.tie);
  for (let i = 0; combos.length < total && explore.length; i++) {
    const { arm } = explore[i % explore.length];
    used.set(arm.key, (used.get(arm.key) ?? 0) + 1);
    combos.push({ angle: arm.angle, format: arm.format, duration: duration(combos.length) });
  }
  const exploited = Math.min(exploitSlots, sellers.length * 3, combos.length);
  return { combos, exploit: exploited, explore: combos.length - exploited, learning: true };
}
