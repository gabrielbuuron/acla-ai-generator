import type { Scene, ShotTag } from "../lib/factory/types.ts";

// Escolha de clipes e montagem dos argumentos do ffmpeg. Funções puras para
// poderem ser testadas sem banco nem storage.

export type Asset = {
  id: string;
  path: string;
  kind: "video" | "image" | "voice";
  tags: ShotTag[];
  duration_seconds: number | null;
};

export type Segment = {
  scene: Scene;
  asset: Asset;
  file: string;
  duration: number;
  /** Um arquivo de texto por linha da legenda. */
  textFiles: string[];
};

export type AssetPlan =
  | { ok: true; picks: { scene: Scene; asset: Asset }[] }
  | { ok: false; missing: { start: number; end: number; tags: ShotTag[] }[] };

function fit(scene: Scene, asset: Asset) {
  return scene.tags.reduce((score, tag, i) => score + (asset.tags.includes(tag) ? (i === 0 ? 3 : 1) : 0), 0);
}

/**
 * Escolhe um clipe por cena: o que mais combina com as etiquetas da cena,
 * vídeo antes de foto, evitando repetir o mesmo clipe em cenas seguidas e
 * preferindo clipes ainda não usados no vídeo.
 */
export function pickAssets(scenes: Scene[], assets: Asset[]): AssetPlan {
  const visual = assets.filter((asset) => asset.kind !== "voice");
  const used = new Map<string, number>();
  const picks: { scene: Scene; asset: Asset }[] = [];
  const missing: { start: number; end: number; tags: ShotTag[] }[] = [];
  let previous: string | undefined;
  for (const scene of scenes) {
    const ranked = visual
      .map((asset) => ({
        asset,
        score:
          fit(scene, asset) * 10 +
          (asset.kind === "video" ? 5 : 0) -
          (used.get(asset.id) ?? 0) * 4 -
          (asset.id === previous ? 100 : 0),
      }))
      .filter(({ asset }) => fit(scene, asset) > 0)
      .sort((a, b) => b.score - a.score || a.asset.id.localeCompare(b.asset.id));
    const choice = ranked[0]?.asset;
    if (!choice) {
      missing.push({ start: scene.start, end: scene.end, tags: scene.tags });
      continue;
    }
    picks.push({ scene, asset: choice });
    used.set(choice.id, (used.get(choice.id) ?? 0) + 1);
    previous = choice.id;
  }
  return missing.length ? { ok: false, missing } : { ok: true, picks };
}

/** Quebra o texto da tela em linhas de até `width` caracteres. */
export function wrapLines(text: string, width = 20) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const joined = line ? line + " " + word : word;
    if (line && joined.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = joined;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function wrapText(text: string, width = 20) {
  return wrapLines(text, width).join("\n");
}

export type RenderOptions = {
  output: string;
  fontFile: string;
  totalSeconds: number;
  width?: number;
  height?: number;
};

/** Escapa um caminho para uso dentro de um filtergraph do ffmpeg. */
function filterPath(path: string) {
  return path.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/:/g, "\\:");
}

export function ffmpegArgs(segments: Segment[], options: RenderOptions) {
  const width = options.width ?? 720;
  const height = options.height ?? 1280;
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y"];
  for (const segment of segments) {
    if (segment.asset.kind === "image") {
      args.push("-loop", "1", "-framerate", "30", "-t", segment.duration.toFixed(3), "-i", segment.file);
    } else {
      args.push("-stream_loop", "-1", "-t", segment.duration.toFixed(3), "-i", segment.file);
    }
  }
  args.push("-f", "lavfi", "-t", options.totalSeconds.toFixed(3), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");

  const filters = segments.map((segment, i) => {
    const frames = Math.max(1, Math.round(segment.duration * 30));
    const cover = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
    // Foto ganha um zoom lento para não ficar parada; vídeo entra como está.
    const motion =
      segment.asset.kind === "image"
        ? `scale=${Math.round(width * 1.2)}:${Math.round(height * 1.2)}:force_original_aspect_ratio=increase,crop=${Math.round(width * 1.2)}:${Math.round(height * 1.2)},zoompan=z='min(1+0.10*on/${frames},1.10)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=30`
        : `${cover},fps=30`;
    const isCta = segment.scene.role === "cta";
    const size = isCta ? 58 : 54;
    const border = 16;
    const step = size + border * 2 + 4;
    const base = isCta ? 0.5 : 0.6;
    const firstLine = `h*${base}-${((segment.textFiles.length - 1) * step) / 2}`;
    // Uma caixa por linha, centralizada (funciona no ffmpeg 5.1 do Debian).
    const text = segment.textFiles
      .map(
        (file, line) =>
          `drawtext=fontfile='${filterPath(options.fontFile)}':textfile='${filterPath(file)}'` +
          `:fontsize=${size}:fontcolor=white:box=1:boxcolor=${isCta ? "0xFE2C55@0.95" : "black@0.6"}:boxborderw=${border}` +
          `:x=(w-text_w)/2:y=${firstLine}+${line * step}`,
      )
      .join(",");
    return `[${i}:v]${motion},setsar=1,format=yuv420p${text ? "," + text : ""},trim=duration=${segment.duration.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`;
  });
  const concat = segments.map((_, i) => `[v${i}]`).join("") + `concat=n=${segments.length}:v=1:a=0[vout]`;
  args.push(
    "-filter_complex",
    [...filters, concat].join(";"),
    "-map",
    "[vout]",
    "-map",
    `${segments.length}:a`,
    "-t",
    options.totalSeconds.toFixed(3),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-profile:v",
    "high",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "30",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    options.output,
  );
  return args;
}
