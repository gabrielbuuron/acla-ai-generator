import type { LanguageModel } from "ai";
import { aiReviewedVariant } from "./ai.ts";
import { planBatch, templateVariant, variantCode, type Combo } from "./generator.ts";
import { reviewVariant } from "./review.ts";
import type { Brief, Duration, ProductInfo, ReviewedVariant, VariantFormat } from "./types.ts";

export type BatchOptions = {
  product: ProductInfo;
  brief: Brief;
  batchId: string;
  count: number;
  durations?: Duration[];
  formats?: VariantFormat[];
  /** Sem modelo, usa só os modelos de roteiro. */
  model?: LanguageModel | null;
  concurrency?: number;
  /** Combinações decididas pelo aprendizado; sem elas, distribui por igual. */
  combos?: Combo[];
};

export type BatchResult = { variants: ReviewedVariant[]; aiFailures: number };

/**
 * Gera um lote: planeja as combinações, escreve cada uma (modelo de linguagem
 * com reescrita, ou modelo de roteiro), revisa e ordena pela nota.
 */
export async function generateBatch(options: BatchOptions): Promise<BatchResult> {
  const { product, brief, batchId, model } = options;
  const combos = options.combos?.length ? options.combos : planBatch(brief, options.count, options.durations, options.formats);
  const results: ReviewedVariant[] = new Array(combos.length);
  let aiFailures = 0;
  let next = 0;

  async function work() {
    while (next < combos.length) {
      const index = next++;
      const combo = combos[index];
      const code = variantCode(product.name, combo.angle, combo.format, combo.duration, batchId, index);
      if (model) {
        try {
          const { variant, review } = await aiReviewedVariant(model, product, brief, combo, code);
          results[index] = { ...variant, review, score: review.score };
          continue;
        } catch {
          aiFailures++;
        }
      }
      const fallback = templateVariant(product, brief, combo, code, index);
      const review = reviewVariant(fallback, product, brief);
      results[index] = { ...fallback, review, score: review.score };
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(options.concurrency ?? 4, combos.length)) }, work));
  return { variants: results.sort((a, b) => b.score - a.score), aiFailures };
}
