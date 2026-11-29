import { FFmpeg } from "@ffmpeg/ffmpeg";

export function mp4ExportPlan(recordingType: string) {
  const copyVideo =
    recordingType.startsWith("video/mp4") && recordingType.includes("avc1");
  const input = copyVideo ? "recording.mp4" : "recording.webm";
  const videoOptions = copyVideo
    ? ["-c:v", "copy"]
    : [
        "-c:v",
        "libx264",
        "-threads",
        "1",
        "-preset",
        "ultrafast",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        // MediaRecorder WebM declares a 1 kHz timebase; without a fixed rate
        // a silent recording is duplicated to ~15k frames and times out.
        "-r",
        "30",
      ];
  return {
    input,
    args: [
      "-i",
      input,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      ...videoOptions,
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ar",
      "48000",
      "-movflags",
      "+faststart",
      "creative.mp4",
    ],
  };
}

export async function exportMp4(
  recording: Blob,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  const engine = new FFmpeg();
  const cancel = () => engine.terminate();
  const { input, args } = mp4ExportPlan(recording.type);
  const assets = new URL("/acla-video-engine/", window.location.origin);

  signal.throwIfAborted();
  signal.addEventListener("abort", cancel, { once: true });
  engine.on("progress", ({ progress }) => {
    if (Number.isFinite(progress)) {
      onProgress(Math.round(Math.max(0, Math.min(progress, 1)) * 100));
    }
  });

  try {
    await engine.load({
      classWorkerURL: new URL("worker.js", assets).href,
      coreURL: new URL("ffmpeg-core.js", assets).href,
      wasmURL: new URL("ffmpeg-core.wasm", assets).href,
    });
    signal.throwIfAborted();
    await engine.writeFile(
      input,
      new Uint8Array(await recording.arrayBuffer()),
    );
    const result = await engine.exec(args, 120_000);
    if (result !== 0)
      throw new Error("Não foi possível converter o vídeo em MP4.");
    const video = await engine.readFile("creative.mp4");
    if (typeof video === "string" || !video.length) {
      throw new Error("A conversão não produziu um arquivo de vídeo.");
    }
    return new Blob([new Uint8Array(video)], { type: "video/mp4" });
  } finally {
    signal.removeEventListener("abort", cancel);
    engine.terminate();
  }
}
