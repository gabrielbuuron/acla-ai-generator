import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// Portão de qualidade técnico: confere o arquivo final antes de liberar o
// download. Cada item reprovado diz o que corrigir.

export type QualityCheck = { id: string; label: string; passed: boolean; detail: string };
export type QualityReport = { passed: boolean; checks: QualityCheck[] };

type Probe = {
  streams: { codec_type: string; codec_name: string; width?: number; height?: number; pix_fmt?: string; avg_frame_rate?: string }[];
  format: { duration: string };
};

export async function probe(file: string, ffprobe = "ffprobe"): Promise<Probe> {
  const { stdout } = await run(ffprobe, ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]);
  return JSON.parse(stdout) as Probe;
}

/** Trechos parados (sem movimento) nos primeiros segundos. */
export async function frozenRanges(file: string, seconds = 3, ffmpeg = "ffmpeg") {
  const { stderr } = await run(ffmpeg, [
    "-hide_banner", "-t", String(seconds), "-i", file,
    "-vf", "freezedetect=n=0.003:d=1", "-map", "0:v:0", "-f", "null", "-",
  ]);
  const starts = [...stderr.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  return starts;
}

function rate(value?: string) {
  const [n, d] = (value ?? "0/1").split("/").map(Number);
  return d ? n / d : 0;
}

export async function qualityReport(
  file: string,
  expected: { duration: number; hookIsVideo: boolean },
  tools: { ffmpeg?: string; ffprobe?: string } = {},
): Promise<QualityReport> {
  const info = await probe(file, tools.ffprobe);
  const video = info.streams.find((s) => s.codec_type === "video");
  const audio = info.streams.find((s) => s.codec_type === "audio");
  const duration = Number(info.format.duration);
  const frozen = await frozenRanges(file, 3, tools.ffmpeg);
  const checks: QualityCheck[] = [
    {
      id: "h264",
      label: "Vídeo H.264",
      passed: video?.codec_name === "h264" && video.pix_fmt === "yuv420p",
      detail: `${video?.codec_name ?? "sem vídeo"} ${video?.pix_fmt ?? ""}`.trim(),
    },
    { id: "aac", label: "Áudio AAC", passed: audio?.codec_name === "aac", detail: audio?.codec_name ?? "sem áudio" },
    {
      id: "vertical",
      label: "Vertical 720×1280",
      passed: video?.width === 720 && video?.height === 1280,
      detail: `${video?.width ?? 0}×${video?.height ?? 0}`,
    },
    {
      id: "duracao",
      label: "Duração do roteiro",
      passed: Math.abs(duration - expected.duration) <= 0.35,
      detail: `${duration.toFixed(2)} s de ${expected.duration} s`,
    },
    { id: "fps", label: "30 quadros por segundo", passed: Math.abs(rate(video?.avg_frame_rate) - 30) < 0.5, detail: `${rate(video?.avg_frame_rate).toFixed(2)} fps` },
    {
      id: "movimento_inicio",
      label: "Movimento nos 3 primeiros segundos",
      passed: frozen.length === 0,
      detail: frozen.length ? `Imagem parada a partir de ${frozen[0].toFixed(1)} s. Use um clipe com movimento no gancho.` : "ok",
    },
    {
      id: "gancho_em_video",
      label: "Gancho filmado em vídeo",
      passed: expected.hookIsVideo,
      detail: expected.hookIsVideo ? "ok" : "O gancho usa foto. Grave um clipe de abertura com o produto em movimento.",
    },
  ];
  return { passed: checks.every((check) => check.passed), checks };
}
