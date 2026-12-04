import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { templateVariant } from "../lib/factory/generator.ts";
import { emptyBrief } from "../lib/factory/types.ts";
import { pickAssets, wrapText, ffmpegArgs } from "../worker/plan.ts";
import { processJob } from "../worker/job.ts";
import { probe } from "../worker/quality.ts";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-hide_banner", "-filters"], { stdio: "pipe" }).toString().includes("drawtext");
    execFileSync("ffprobe", ["-version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
})();
const fontFile = ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", process.env.ACLA_FONT_FILE].find((f) => f && existsSync(f));

const product = { id: "p1", name: "Organizador de gaveta", description: null };
const brief = {
  ...emptyBrief,
  pain: "gaveta de talheres sempre bagunçada",
  main_benefit: "acha qualquer talher em 2 segundos",
  proof: "coube 32 talheres na minha gaveta",
};
const asset = (id, kind, tags) => ({ id, path: `u/p/${id}.${kind === "image" ? "png" : "mp4"}`, kind, tags, duration_seconds: 4 });

test("clips are matched by tag, videos first, without repeating the same clip back to back", () => {
  const variant = templateVariant(product, brief, { angle: "dor", format: "unboxing", duration: 15 }, "ORG-T-01");
  const assets = [
    asset("a-open", "video", ["unboxing", "produto"]),
    asset("b-photo", "image", ["produto", "detalhe", "resultado"]),
    asset("c-use", "video", ["uso", "resultado", "detalhe", "produto"]),
  ];
  const plan = pickAssets(variant.scenes, assets);
  assert.equal(plan.ok, true);
  const ids = plan.picks.map((p) => p.asset.id);
  assert.equal(ids[0], "a-open");
  ids.forEach((id, i) => i && assert.notEqual(id, ids[i - 1]));

  const missing = pickAssets(variant.scenes, [asset("x", "video", ["detalhe"])]);
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.missing[0].tags, ["unboxing", "produto", "abertura"]);
});

test("screen text is wrapped into short lines and the filtergraph maps one input per scene", () => {
  assert.equal(wrapText("Gaveta de talheres sempre bagunçada?"), "Gaveta de talheres\nsempre bagunçada?");
  const variant = templateVariant(product, brief, { angle: "dor", format: "pov", duration: 15 }, "ORG-T-02");
  const segments = variant.scenes.map((scene, i) => ({
    scene,
    asset: asset("v" + i, i === 1 ? "image" : "video", scene.tags),
    file: `/tmp/in-${i}`,
    duration: scene.end - scene.start,
    textFiles: [`/tmp/t-${i}-0.txt`, `/tmp/t-${i}-1.txt`],
  }));
  const args = ffmpegArgs(segments, { output: "/tmp/o.mp4", fontFile: "/f.ttf", totalSeconds: 15 });
  assert.equal(args.filter((a) => a === "-i").length, segments.length + 1);
  const graph = args[args.indexOf("-filter_complex") + 1];
  assert.match(graph, /zoompan/);
  assert.equal(graph.match(/drawtext=/g).length, segments.length * 2);
  assert.match(graph, new RegExp(`concat=n=${segments.length}:v=1:a=0`));
  assert.deepEqual(args.slice(args.indexOf("-c:v"), args.indexOf("-c:v") + 2), ["-c:v", "libx264"]);
  assert.deepEqual(args.slice(args.indexOf("-c:a"), args.indexOf("-c:a") + 2), ["-c:a", "aac"]);
});

test(
  "renders a 15 s H.264/AAC vertical video that passes the quality gate",
  { skip: !hasFfmpeg || !fontFile, timeout: 180000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "acla-worker-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const ff = (...args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
    ff("-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30", "-t", "5", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "open.mp4"));
    ff("-f", "lavfi", "-i", "mandelbrot=size=640x480:rate=30", "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "use.mp4"));
    ff("-f", "lavfi", "-i", "smptebars=size=900x900", "-frames:v", "1", join(dir, "result.png"));

    const variant = templateVariant(product, brief, { angle: "dor", format: "unboxing", duration: 15 }, "ORG-T-03");
    const assets = [
      { ...asset("open", "video", ["unboxing", "produto", "abertura"]), path: "open.mp4" },
      { ...asset("use", "video", ["uso", "detalhe", "produto"]), path: "use.mp4" },
      { ...asset("result", "image", ["resultado", "produto"]), path: "result.png" },
    ];
    const uploads = [];
    const finished = [];
    const deps = {
      fontFile,
      listAssets: async () => assets,
      download: (path, destination) => copyFile(join(dir, path), destination),
      upload: async (path, file) => {
        await copyFile(file, join(dir, "rendered.mp4"));
        uploads.push(path);
      },
      finish: async (id, fields) => finished.push({ id, ...fields }),
    };
    const job = { id: "v1", user_id: "u1", product_id: "p1", code: variant.code, duration_seconds: 15, scenes: variant.scenes };
    const outcome = await processJob(job, deps);
    assert.equal(outcome.status, "rendered", outcome.error);
    assert.deepEqual(uploads, ["u1/v1.mp4"]);
    assert.equal(finished[0].status, "rendered");
    assert.ok(outcome.report.checks.every((c) => c.passed));

    const info = await probe(join(dir, "rendered.mp4"));
    const video = info.streams.find((s) => s.codec_type === "video");
    const audio = info.streams.find((s) => s.codec_type === "audio");
    assert.equal(video.codec_name, "h264");
    assert.equal(audio.codec_name, "aac");
    assert.deepEqual([video.width, video.height], [720, 1280]);
    assert.ok(Math.abs(Number(info.format.duration) - 15) < 0.35);

    // A photo in the hook is rejected by the gate, and missing clips fail fast.
    const photoHook = [{ ...assets[2], tags: ["unboxing", "produto", "resultado", "uso", "detalhe"] }];
    const rejected = await processJob(job, { ...deps, listAssets: async () => photoHook });
    assert.equal(rejected.status, "render_failed");
    assert.match(rejected.error, /Gancho filmado em vídeo/);
    const missing = await processJob(job, { ...deps, listAssets: async () => [] });
    assert.equal(missing.status, "render_failed");
    assert.match(missing.error, /Faltam clipes/);
  },
);
