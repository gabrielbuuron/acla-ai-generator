"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { aiConfigured, resolveModel } from "@/lib/factory/ai";
import { briefCompleteness } from "@/lib/factory/generator";
import { generateBatch } from "@/lib/factory/pipeline";
import { emptyBrief, shotTags, type Brief, type Duration, type ShotTag } from "@/lib/factory/types";
import { loginHref } from "@/lib/auth-navigation";
import { database } from "@/lib/supabase";

const page = "/criativos";
const uuid = (value: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const back = (product: string, query: string, anchor = ""): never =>
  redirect(`${page}?produto=${product}&${query}${anchor ? "#" + anchor : ""}`);

async function session() {
  const db = await database();
  if (!db) redirect("/entrar?erro=configuracao");
  const { data } = await db.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) redirect(loginHref(page));
  return { db, userId };
}

const briefFields = ["audience", "pain", "main_benefit", "proof", "main_objection", "objection_answer", "offer"] as const;

export async function saveBrief(form: FormData) {
  const { db, userId } = await session();
  const productId = field(form, "product_id");
  if (!uuid(productId)) redirect(page + "?erro=dados");
  const values: Record<string, string | number | null> = {};
  for (const name of briefFields) {
    const value = field(form, name);
    if (value.length > 280) back(productId, "erro=dados", "ficha");
    values[name] = value;
  }
  const priceInput = field(form, "price_brl").replace(/\s|R\$/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (priceInput && !/^\d{1,7}(\.\d{1,2})?$/.test(priceInput)) back(productId, "erro=preco", "ficha");
  values.price_brl = priceInput ? Number(priceInput) : null;
  const { error } = await db
    .from("product_briefs")
    .upsert({ product_id: productId, user_id: userId, ...values, updated_at: new Date().toISOString() });
  if (error) back(productId, "erro=gravacao", "ficha");
  revalidatePath(page);
  back(productId, "sucesso=ficha", "ficha");
}

export async function generateVariants(form: FormData) {
  const { db, userId } = await session();
  const productId = field(form, "product_id");
  if (!uuid(productId)) redirect(page + "?erro=dados");
  const count = Number(field(form, "count"));
  const durations = form
    .getAll("duration")
    .map(Number)
    .filter((d): d is Duration => d === 15 || d === 30);
  if (![6, 12, 20].includes(count) || !durations.length) back(productId, "erro=dados", "lote");

  const [{ data: product }, { data: briefRow }] = await Promise.all([
    db.from("products").select("id,name,description").eq("id", productId).is("archived_at", null).maybeSingle(),
    db.from("product_briefs").select("*").eq("product_id", productId).maybeSingle(),
  ]);
  if (!product) back(productId, "erro=dados", "lote");
  const brief: Brief = { ...emptyBrief, ...(briefRow ?? {}) };
  for (const name of briefFields) brief[name] = brief[name] ?? "";
  brief.price_brl = briefRow?.price_brl != null ? Number(briefRow.price_brl) : null;
  if (!briefCompleteness(brief).ready) back(productId, "erro=ficha-incompleta", "ficha");

  const batchId = randomUUID();
  const { variants, aiFailures } = await generateBatch({
    product: product!,
    brief,
    batchId,
    count,
    durations,
    model: aiConfigured() ? resolveModel() : null,
  });
  const { error } = await db.from("creative_variants").insert(
    variants.map((variant) => ({
      user_id: userId,
      product_id: productId,
      batch_id: batchId,
      code: variant.code,
      angle: variant.angle,
      format: variant.format,
      duration_seconds: variant.duration_seconds,
      hook: variant.hook,
      scenes: variant.scenes,
      caption: variant.caption,
      source: variant.source,
      review: variant.review,
      score: variant.score,
    })),
  );
  if (error) back(productId, "erro=gravacao", "lote");
  revalidatePath(page);
  const source = variants.some((v) => v.source === "ai") ? "ia" : "modelo";
  back(productId, `sucesso=lote&fonte=${source}${aiFailures ? "&falhas=" + aiFailures : ""}`, "variacoes");
}

type Status = "draft" | "approved" | "rejected" | "render_queued" | "rendering" | "rendered" | "render_failed";

/** Caminho de cada operação a partir do status atual (o banco confere de novo). */
const routes: Record<string, Partial<Record<Status, Status[]>>> = {
  render: {
    draft: ["approved", "render_queued"],
    approved: ["render_queued"],
    rendered: ["render_queued"],
    render_failed: ["render_queued"],
  },
  reject: { draft: ["rejected"], approved: ["rejected"] },
  restore: { rejected: ["draft"] },
  cancel: { render_queued: ["approved"] },
};

export async function variantAction(form: FormData) {
  const { db } = await session();
  const id = field(form, "id");
  const productId = field(form, "product_id");
  const op = field(form, "op");
  if (!uuid(id) || !uuid(productId)) redirect(page + "?erro=dados");
  const { data: variant } = await db.from("creative_variants").select("id,status,score").eq("id", id).maybeSingle();
  if (!variant) back(productId, "erro=variacao", "variacoes");

  if (op === "delete") {
    const { error } = await db.from("creative_variants").delete().eq("id", id).in("status", ["draft", "rejected", "render_failed"]);
    if (error) back(productId, "erro=variacao", "variacao-" + id);
    revalidatePath(page);
    back(productId, "sucesso=removido", "variacoes");
  }
  const steps = routes[op]?.[variant!.status as Status];
  if (!steps) back(productId, "erro=variacao", "variacao-" + id);
  if (op === "render" && Number(variant!.score) < 8) back(productId, "erro=nota", "variacao-" + id);
  for (const status of steps!) {
    const { data, error } = await db.from("creative_variants").update({ status }).eq("id", id).select("id").maybeSingle();
    if (error || !data) back(productId, "erro=variacao", "variacao-" + id);
  }
  revalidatePath(page);
  back(productId, op === "render" ? "sucesso=fila" : "sucesso=salvo", "variacao-" + id);
}

const tagNames = Object.keys(shotTags) as ShotTag[];

export async function updateAssetTags(form: FormData) {
  const { db } = await session();
  const id = field(form, "id");
  const productId = field(form, "product_id");
  if (!uuid(id) || !uuid(productId)) redirect(page + "?erro=dados");
  const tags = form.getAll("tags").map(String).filter((tag): tag is ShotTag => tagNames.includes(tag as ShotTag));
  if (!tags.length) back(productId, "erro=etiqueta", "biblioteca");
  const { error } = await db.from("media_assets").update({ tags }).eq("id", id);
  if (error) back(productId, "erro=gravacao", "biblioteca");
  revalidatePath(page);
  back(productId, "sucesso=salvo", "biblioteca");
}

export async function deleteAsset(form: FormData) {
  const { db } = await session();
  const id = field(form, "id");
  const productId = field(form, "product_id");
  if (!uuid(id) || !uuid(productId)) redirect(page + "?erro=dados");
  const { data: asset } = await db.from("media_assets").select("path").eq("id", id).maybeSingle();
  if (!asset) back(productId, "erro=gravacao", "biblioteca");
  const { error } = await db.from("media_assets").delete().eq("id", id);
  if (error) back(productId, "erro=gravacao", "biblioteca");
  await db.storage.from("acla-media").remove([asset!.path]);
  revalidatePath(page);
  back(productId, "sucesso=removido", "biblioteca");
}
