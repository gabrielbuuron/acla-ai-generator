import type { SupabaseClient } from "@supabase/supabase-js";
import { armStats, learnedPlan, variantResults, type MetricRecord, type PublishedVariant } from "./learning.ts";
import type { Brief, Duration } from "./types.ts";

/** Plano do próximo lote a partir das vendas registradas do produto (ou null sem dados). */
export async function learnedCombos(db: SupabaseClient, productId: string, brief: Brief, count: number, durations: Duration[]) {
  const { data: published } = await db
    .from("creative_variants")
    .select("id,code,hook,angle,format,duration_seconds")
    .eq("product_id", productId)
    .not("published_url", "is", null);
  if (!published?.length) return null;
  const { data: metrics } = await db
    .from("variant_metrics")
    .select("variant_id,metric_day,cumulative,views,product_clicks,orders,gmv_brl")
    .in("variant_id", (published as PublishedVariant[]).map((v) => v.id));
  const plan = learnedPlan(brief, count, durations, armStats(variantResults(published as PublishedVariant[], (metrics ?? []) as MetricRecord[])));
  return plan.learning ? plan : null;
}
