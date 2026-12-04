import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { promisify } from "node:util";
import type { Scene } from "../lib/factory/types.ts";
import { ffmpegArgs, pickAssets, wrapLines, type Asset, type Segment } from "./plan.ts";
import { qualityReport, type QualityReport } from "./quality.ts";

const run = promisify(execFile);

export type RenderJob = {
  id: string;
  user_id: string;
  product_id: string;
  code: string;
  duration_seconds: number;
  scenes: Scene[];
};

export type JobDeps = {
  listAssets(productId: string, userId: string): Promise<Asset[]>;
  download(path: string, destination: string): Promise<void>;
  upload(path: string, file: string): Promise<void>;
  finish(id: string, fields: Record<string, unknown>): Promise<void>;
  fontFile: string;
  ffmpeg?: string;
  ffprobe?: string;
  log?: (message: string) => void;
};

export type JobOutcome =
  | { status: "rendered"; path: string; report: QualityReport }
  | { status: "render_failed"; error: string; report?: QualityReport };

export function renderPath(job: Pick<RenderJob, "id" | "user_id">) {
  return `${job.user_id}/${job.id}.mp4`;
}

/** Renderiza uma variação, passa pelo portão e grava o resultado. */
export async function processJob(job: RenderJob, deps: JobDeps): Promise<JobOutcome> {
  const work = await mkdtemp(join(tmpdir(), "acla-render-"));
  try {
    const outcome = await render(job, deps, work);
    await deps.finish(
      job.id,
      outcome.status === "rendered"
        ? { status: "rendered", render_path: outcome.path, render_report: outcome.report, rendered_at: new Date().toISOString() }
        : { status: "render_failed", render_error: outcome.error.slice(0, 1000), render_report: outcome.report ?? null },
    );
    return outcome;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.log?.(`falha ao renderizar ${job.code}: ${message}`);
    const outcome: JobOutcome = { status: "render_failed", error: "Erro interno na renderização. Tente de novo." };
    await deps.finish(job.id, { status: "render_failed", render_error: outcome.error });
    return outcome;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function render(job: RenderJob, deps: JobDeps, work: string): Promise<JobOutcome> {
  const assets = await deps.listAssets(job.product_id, job.user_id);
  const plan = pickAssets(job.scenes, assets);
  if (!plan.ok) {
    const needs = plan.missing.map((m) => `${m.start}–${m.end}s (${m.tags.join(" ou ")})`).join("; ");
    return { status: "render_failed", error: `Faltam clipes para: ${needs}. Grave e envie para a biblioteca.` };
  }

  const files = new Map<string, string>();
  const segments: Segment[] = [];
  for (const [i, { scene, asset }] of plan.picks.entries()) {
    let file = files.get(asset.id);
    if (!file) {
      file = join(work, `asset-${files.size}${extname(asset.path).toLowerCase()}`);
      await deps.download(asset.path, file);
      files.set(asset.id, file);
    }
    const textFiles: string[] = [];
    for (const [line, words] of wrapLines(scene.text).entries()) {
      const textFile = join(work, `text-${i}-${line}.txt`);
      await writeFile(textFile, words);
      textFiles.push(textFile);
    }
    segments.push({ scene, asset, file, duration: scene.end - scene.start, textFiles });
  }

  const output = join(work, "out.mp4");
  await run(deps.ffmpeg ?? "ffmpeg", ffmpegArgs(segments, { output, fontFile: deps.fontFile, totalSeconds: job.duration_seconds }), {
    maxBuffer: 16 * 1024 * 1024,
    timeout: 10 * 60 * 1000,
  });
  const report = await qualityReport(
    output,
    { duration: job.duration_seconds, hookIsVideo: segments[0]?.asset.kind === "video" },
    { ffmpeg: deps.ffmpeg, ffprobe: deps.ffprobe },
  );
  if (!report.passed) {
    const failed = report.checks.filter((check) => !check.passed).map((check) => `${check.label}: ${check.detail}`);
    return { status: "render_failed", error: `Reprovado no portão de qualidade. ${failed.join(" · ")}`, report };
  }
  const path = renderPath(job);
  await deps.upload(path, output);
  return { status: "rendered", path, report };
}
