const width = 720;
const height = 1280;
type Scene = { file: File; seconds: number; caption: string };

type LoadedScene = Scene & {
  media: HTMLImageElement | HTMLVideoElement;
  width: number;
  height: number;
};

async function loadScene(
  scene: Scene,
  urls: string[],
  signal: AbortSignal,
): Promise<LoadedScene> {
  const video = scene.file.type.startsWith("video/");
  if (
    (!video && !scene.file.type.startsWith("image/")) ||
    scene.file.size > (video ? 40 : 15) * 1024 * 1024
  ) {
    throw new Error(
      "Use imagens de até 15 MB ou clipes de até 40 MB por cena.",
    );
  }
  const source = URL.createObjectURL(scene.file);
  urls.push(source);
  if (video) {
    const media = document.createElement("video");
    media.muted = true;
    media.playsInline = true;
    media.preload = "auto";
    await new Promise<void>((resolve, reject) => {
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
      function cleanUp() {
        timeout.removeEventListener("abort", fail);
        media.onloadeddata = null;
        media.onerror = null;
      }
      function fail() {
        cleanUp();
        reject(new Error("Não foi possível abrir um clipe. Use MP4 ou WebM."));
      }
      media.onloadeddata = () => {
        cleanUp();
        resolve();
      };
      media.onerror = fail;
      if (timeout.aborted) return fail();
      timeout.addEventListener("abort", fail, { once: true });
      media.src = source;
    });
    return {
      ...scene,
      media,
      width: media.videoWidth,
      height: media.videoHeight,
    };
  }

  const media = new Image();
  media.src = source;
  await media.decode().catch(() => {
    throw new Error("Não foi possível abrir a foto. Use JPG, PNG ou WebP.");
  });
  return {
    ...scene,
    media,
    width: media.naturalWidth,
    height: media.naturalHeight,
  };
}

export async function renderPhotoPreview(
  file: File,
  hook: string,
  closing: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  return renderTimeline(
    [{ file, seconds: 8, caption: "" }],
    null,
    signal,
    onProgress,
    (time) => (time < 3000 ? hook : time >= 6000 ? closing : ""),
  );
}

export async function renderCreative(
  scenes: Scene[],
  voice: File | null,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  return renderTimeline(scenes, voice, signal, onProgress);
}

async function renderTimeline(
  scenes: Scene[],
  voice: File | null,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
  photoCaption?: (time: number) => string,
) {
  const duration = scenes.reduce(
    (total, scene) => total + scene.seconds * 1000,
    0,
  );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (
    !context ||
    typeof MediaRecorder === "undefined" ||
    !canvas.captureStream
  ) {
    throw new Error(
      "Este navegador não oferece exportação de vídeo. Tente o Chrome ou o Edge.",
    );
  }

  const urls: string[] = [];
  const loaded: LoadedScene[] = [];
  let audio: AudioContext | undefined;
  let voiceSource: AudioBufferSourceNode | undefined;
  try {
    let audioTrack: MediaStreamTrack | undefined;
    if (voice) {
      if (voice.size > 15 * 1024 * 1024)
        throw new Error("A narração deve ter até 15 MB.");
      audio = new AudioContext();
      await audio.resume();
      const destination = audio.createMediaStreamDestination();
      audioTrack = destination.stream.getAudioTracks()[0];
      voiceSource = audio.createBufferSource();
      voiceSource.buffer = await audio
        .decodeAudioData(await voice.arrayBuffer())
        .catch(() => {
          throw new Error("Não foi possível abrir a narração. Use MP3 ou WAV.");
        });
      voiceSource.connect(destination);
    }
    for (const scene of scenes)
      loaded.push(await loadScene(scene, urls, signal));
    signal.throwIfAborted();
    let current = loaded[0];
    let sceneStart = 0;
    let sceneIndex = 0;

    function draw(time: number) {
      if (!context) return;
      const nextStart = sceneStart + current.seconds * 1000;
      if (time >= nextStart && sceneIndex < loaded.length - 1) {
        if (current.media instanceof HTMLVideoElement) current.media.pause();
        sceneIndex++;
        sceneStart = nextStart;
        current = loaded[sceneIndex];
        if (current.media instanceof HTMLVideoElement)
          void current.media.play().catch(() => {});
      }
      const background = context.createLinearGradient(0, 0, width, height);
      background.addColorStop(0, "#100d1c");
      background.addColorStop(1, "#31204c");
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);

      const isVideo = current.media instanceof HTMLVideoElement;
      const zoom = isVideo
        ? 1
        : 1 + ((time - sceneStart) / (current.seconds * 1000)) * 0.1;
      const scale =
        Math.min(
          (photoCaption ? 590 : 650) / current.width,
          (photoCaption ? 820 : 1020) / current.height,
        ) * zoom;
      const w = current.width * scale;
      const h = current.height * scale;
      context.drawImage(current.media, (width - w) / 2, (height - h) / 2, w, h);

      const caption = photoCaption ? photoCaption(time) : current.caption;
      if (!caption) return;
      context.font = "bold 40px sans-serif";
      context.textAlign = "center";
      const lines: string[] = [];
      let line = "";
      for (const word of caption.split(/\s+/)) {
        const joined = line ? line + " " + word : word;
        if (line && context.measureText(joined).width > 530) {
          lines.push(line);
          line = word;
        } else {
          line = joined;
        }
      }
      if (line) lines.push(line);
      const boxHeight = 48 + lines.length * 48;
      const top = 1080 - boxHeight;
      context.fillStyle = "#140f22ed";
      context.fillRect(65, top, 590, boxHeight);
      context.fillStyle = "#ffffff";
      lines.forEach((text, index) =>
        context.fillText(text, width / 2, top + 52 + index * 48, 530),
      );
    }

    draw(0);
    const stream = canvas.captureStream(30);
    if (audioTrack) stream.addTrack(audioTrack);
    const formats = audioTrack
      ? [
          "video/mp4;codecs=avc1,mp4a.40.2",
          "video/mp4;codecs=avc1,opus",
          "video/webm;codecs=vp8,opus",
        ]
      : ["video/mp4;codecs=avc1", "video/webm;codecs=vp8"];
    const mimeType = formats.find((type) =>
      MediaRecorder.isTypeSupported(type),
    );

    try {
      if (!mimeType)
        throw new Error(
          "Este navegador não oferece um formato de exportação compatível.",
        );
      const output = await new Promise<Blob>((resolve, reject) => {
        const recorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: 3_500_000,
        });
        const chunks: Blob[] = [];
        let frame = 0;
        const start = performance.now();

        function cleanUp() {
          cancelAnimationFrame(frame);
          signal.removeEventListener("abort", abort);
          document.removeEventListener("visibilitychange", checkVisibility);
        }

        function abort() {
          cleanUp();
          if (recorder.state !== "inactive") recorder.stop();
          reject(signal.reason);
        }

        function checkVisibility() {
          if (!document.hidden) return;
          cleanUp();
          if (recorder.state !== "inactive") recorder.stop();
          reject(
            new Error(
              "Mantenha a aba do Estúdio visível durante a exportação.",
            ),
          );
        }

        recorder.ondataavailable = ({ data }) => {
          if (data.size) chunks.push(data);
        };
        recorder.onerror = () => {
          cleanUp();
          reject(new Error("Falha ao gravar o vídeo neste navegador."));
        };
        recorder.onstop = () => {
          cleanUp();
          if (chunks.length) {
            resolve(
              new Blob(chunks, { type: recorder.mimeType || chunks[0].type }),
            );
          } else {
            reject(new Error("O navegador não gerou um arquivo de vídeo."));
          }
        };

        recorder.start();
        if (current.media instanceof HTMLVideoElement)
          void current.media.play().catch(() => {});
        voiceSource?.start();
        document.addEventListener("visibilitychange", checkVisibility);
        signal.addEventListener("abort", abort, { once: true });
        function tick(now: number) {
          const elapsed = now - start;
          if (elapsed >= duration) {
            onProgress(100);
            recorder.stop();
            return;
          }
          draw(elapsed);
          onProgress(Math.floor((elapsed / duration) * 100));
          frame = requestAnimationFrame(tick);
        }
        frame = requestAnimationFrame(tick);
      });
      if (output.type.startsWith("video/webm")) {
        const { default: fixWebmDuration } = await import("fix-webm-duration");
        return await fixWebmDuration(output, duration, { logger: false });
      }
      return output;
    } finally {
      stream.getTracks().forEach((track) => track.stop());
    }
  } finally {
    loaded.forEach(({ media }) => {
      if (media instanceof HTMLVideoElement) {
        media.pause();
        media.removeAttribute("src");
        media.load();
      }
    });
    urls.forEach((url) => URL.revokeObjectURL(url));
    if (audio) await audio.close();
  }
}
