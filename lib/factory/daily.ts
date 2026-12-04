import { randomUUID } from "node:crypto";
import type { LanguageModel } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { briefCompleteness } from "./generator.ts";
import { learnedCombos } from "./learned.ts";
import { generateBatch } from "./pipeline.ts";
import { emptyBrief, passingScore, type Brief, type ProductInfo, type ShotTag } from "./types.ts";

// Piloto automático: um lote por produto por dia. As melhores variações
// (nota mínima e clipe de gancho disponível) entram direto na fila do worker;
// o resto fica para revisão no Estúdio.

export type DailyOptions = {
  perProduct: number;
  maxRenders: number;
  model: LanguageModel | null;
  now?: Date;
  force?: boolean;
};

export type DailySummary = {
  product: string;
  generated: number;
  queued: number;
  source?: "ai" | "template";
  learning?: boolean;
  skipped?: string;
};

/** Dia de hoje em São Paulo, no formato AAAA-MM-DD. */
export function saoPauloDay(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);
}

/** Meia-noite de hoje em São Paulo (sem horário de verão desde 2019). */
export function saoPauloDayStart(now = new Date()) {
  return `${saoPauloDay(now)}T00:00:00-03:00`;
}

export async function runDailyBatch(db: SupabaseClient, ownerId: string, options: DailyOptions): Promise<DailySummary[]> {
  const day = saoPauloDay(options.now);
  const since = saoPauloDayStart(options.now);
  const [products, briefs, assets, recent] = await Promise.all([
    db.from("products").select("id,name,description").eq("user_id", ownerId).is("archived_at", null),
    db.from("product_briefs").select("*").eq("user_id", ownerId),
    db.from("media_assets").select("product_id,kind,tags").eq("user_id", ownerId),
    db.from("creative_variants").select("product_id").eq("user_id", ownerId).gte("created_at", since),
  ]);
  const failed = [products, briefs, assets, recent].find((result) => result.error);
  if (failed?.error) throw new Error("Falha ao ler o workspace: " + failed.error.message);

  const done = new Set((recent.data ?? []).map((row: { product_id: string }) => row.product_id));
  const summaries: DailySummary[] = [];
  for (const product of (products.data ?? []) as ProductInfo[]) {
    const row = (briefs.data ?? []).find((b: { product_id: string }) => b.product_id === product.id);
    const brief: Brief = { ...emptyBrief };
    for (const key of Object.keys(emptyBrief) as (keyof Brief)[]) {
      if (key !== "price_brl") brief[key] = row?.[key] ?? "";
    }
    brief.price_brl = row?.price_brl != null ? Number(row.price_brl) : null;
    if (!briefCompleteness(brief).ready) {
      summaries.push({ product: product.name, generated: 0, queued: 0, skipped: "ficha incompleta" });
      continue;
    }
    if (done.has(product.id) && !options.force) {
      summaries.push({ product: product.name, generated: 0, queued: 0, skipped: "lote de hoje já existe" });
      continue;
    }
    const hookReady = (assets.data ?? []).some(
      (a: { product_id: string; kind: string; tags: ShotTag[] }) =>
        a.product_id === product.id && a.kind === "video" && (a.tags.includes("produto") || a.tags.includes("unboxing")),
    );
    const batchId = randomUUID();
    // Reserva no banco: com duas chamadas simultâneas, só uma gera o lote.
    const claim = await db.rpc("acla_claim_daily_batch", {
      owner: ownerId,
      product: product.id,
      day,
      batch: batchId,
      force: Boolean(options.force),
    });
    if (claim.error) throw new Error("Falha ao reservar o lote: " + claim.error.message);
    if (claim.data !== true) {
      summaries.push({ product: product.name, generated: 0, queued: 0, skipped: "lote de hoje já existe" });
      continue;
    }
    try {
      summaries.push(await buildBatch(db, ownerId, product, brief, batchId, hookReady, options));
    } catch (error) {
      // Libera a reserva para a próxima chamada tentar de novo.
      await db.from("daily_batch_runs").delete().eq("batch_id", batchId);
      throw error;
    }
  }
  return summaries;
}

async function buildBatch(
  db: SupabaseClient,
  ownerId: string,
  product: ProductInfo,
  brief: Brief,
  batchId: string,
  hookReady: boolean,
  options: DailyOptions,
): Promise<DailySummary> {
  const learned = await learnedCombos(db, product.id, brief, options.perProduct, [15]);
  const { variants } = await generateBatch({
    product,
    brief,
    batchId,
    count: options.perProduct,
    combos: learned?.combos,
    model: options.model,
  });
  const queue = new Set(
    hookReady
      ? variants
          .filter((v) => v.score >= passingScore && !v.review.blocked)
          .slice(0, options.maxRenders)
          .map((v) => v.code)
      : [],
  );
  const { error } = await db.from("creative_variants").insert(
    variants.map((v) => ({
      user_id: ownerId,
      product_id: product.id,
      batch_id: batchId,
      code: v.code,
      angle: v.angle,
      format: v.format,
      duration_seconds: v.duration_seconds,
      hook: v.hook,
      scenes: v.scenes,
      caption: v.caption,
      source: v.source,
      review: v.review,
      score: v.score,
      status: queue.has(v.code) ? "render_queued" : "draft",
    })),
  );
  if (error) throw new Error("Falha ao gravar o lote: " + error.message);
  return {
    product: product.name,
    generated: variants.length,
    queued: queue.size,
    source: variants.some((v) => v.source === "ai") ? "ai" : "template",
    learning: Boolean(learned),
    ...(hookReady ? {} : { skipped: "sem vídeo de gancho na biblioteca; variações ficaram para revisão" }),
  };
}
