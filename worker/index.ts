import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { processJob, type RenderJob } from "./job.ts";
import type { Asset } from "./plan.ts";

// Worker de renderização do ACLA. Consome a fila `creative_variants` com a
// chave secreta do Supabase (fora do navegador) e roda até receber SIGTERM.

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Configure SUPABASE_URL e SUPABASE_SECRET_KEY.");
  process.exit(1);
}
const fontFile = process.env.ACLA_FONT_FILE || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const idleMs = Number(process.env.ACLA_WORKER_IDLE_MS || 10_000);

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    stopping = true;
    console.log(`${signal} recebido; termino o vídeo atual e saio.`);
  });
}

const deps = {
  fontFile,
  log: (message: string) => console.error(message),
  async listAssets(productId: string, userId: string) {
    const { data, error } = await db
      .from("media_assets")
      .select("id,path,kind,tags,duration_seconds")
      .eq("product_id", productId)
      .eq("user_id", userId);
    if (error) throw new Error("Falha ao ler a biblioteca: " + error.message);
    return (data ?? []) as Asset[];
  },
  async download(path: string, destination: string) {
    const { data, error } = await db.storage.from("acla-media").download(path);
    if (error || !data) throw new Error("Falha ao baixar " + path);
    await writeFile(destination, Buffer.from(await data.arrayBuffer()));
  },
  async upload(path: string, file: string) {
    const { error } = await db.storage
      .from("acla-renders")
      .upload(path, await readFile(file), { contentType: "video/mp4", upsert: true });
    if (error) throw new Error("Falha ao enviar o vídeo: " + error.message);
  },
  async finish(id: string, fields: Record<string, unknown>) {
    const { error } = await db.from("creative_variants").update(fields).eq("id", id).eq("status", "rendering");
    if (error) throw new Error("Falha ao gravar o resultado: " + error.message);
  },
};

console.log("Worker do ACLA iniciado.");
while (!stopping) {
  const { data, error } = await db.rpc("acla_claim_render");
  const job = (data as RenderJob[] | null)?.[0];
  if (error) {
    console.error("Falha ao consultar a fila:", error.message);
    await delay(idleMs);
    continue;
  }
  if (!job) {
    await delay(idleMs);
    continue;
  }
  const started = Date.now();
  const outcome = await processJob(job, deps);
  console.log(`${job.code}: ${outcome.status} em ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
process.exit(0);
