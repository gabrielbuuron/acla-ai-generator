"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { renderCreative, renderPhotoPreview } from "@/lib/photo-preview";

const visualTypes = "image/jpeg,image/png,image/webp,video/mp4,video/webm";

function optionalFile(form: FormData, name: string) {
  const file = form.get(name);
  return file instanceof File && file.size ? file : null;
}

function requiredFile(form: FormData, name: string) {
  const file = optionalFile(form, name);
  if (!file) throw new Error("Selecione os arquivos de todas as cenas.");
  return file;
}

export function PhotoPreview({ montage = false }: { montage?: boolean }) {
  const recording = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [compatible, setCompatible] = useState(true);
  const [result, setResult] = useState<{
    url: string;
    extension: string;
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => () => recording.current?.abort(), []);
  useEffect(
    () => () => {
      if (result) URL.revokeObjectURL(result.url);
    },
    [result],
  );

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (recording.current) return;
    const form = new FormData(event.currentTarget);
    const photo = form.get("photo");
    const hook = String(form.get("hook") ?? "").trim();
    const closing = String(form.get("closing") ?? "").trim();
    if (!montage && (!(photo instanceof File) || !photo.size || !hook)) {
      setError("Escolha uma foto e escreva a abertura.");
      return;
    }

    const controller = new AbortController();
    recording.current = controller;
    setError("");
    setCompatible(true);
    setResult(null);
    setProgress(0);
    try {
      let video = montage
        ? await renderCreative(
            [
              {
                file: requiredFile(form, "opening"),
                seconds: 3,
                caption: hook,
              },
              {
                file: requiredFile(form, "demo"),
                seconds: 7,
                caption: String(form.get("demo_text") ?? "").trim(),
              },
              { file: requiredFile(form, "end"), seconds: 5, caption: closing },
            ],
            optionalFile(form, "voice"),
            controller.signal,
            setProgress,
          )
        : await renderPhotoPreview(
            requiredFile(form, "photo"),
            hook,
            closing,
            controller.signal,
            setProgress,
          );
      if (
        montage &&
        (video.type.startsWith("video/webm") || video.type.includes("opus"))
      ) {
        setExporting(true);
        setProgress(0);
        try {
          const { exportMp4 } = await import("@/lib/mp4-export");
          video = await exportMp4(video, controller.signal, setProgress);
        } catch {
          if (!controller.signal.aborted) {
            setCompatible(false);
            setError(
              "Não foi possível concluir a conversão neste dispositivo. Você pode baixar a gravação original.",
            );
          }
        }
      }
      if (!controller.signal.aborted) {
        setResult({
          url: URL.createObjectURL(video),
          extension: video.type.startsWith("video/mp4") ? "mp4" : "webm",
        });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(
          error instanceof Error
            ? error.message
            : "Não foi possível gerar a prévia.",
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setProgress(null);
        setExporting(false);
      }
      recording.current = null;
    }
  }

  return (
    <>
      <form className="form-grid" onSubmit={generate}>
        {montage ? (
          <>
            <label>
              Gancho · 0 a 3s
              <input name="opening" type="file" accept={visualTypes} required />
            </label>
            <label>
              Demonstração · 3 a 10s
              <input name="demo" type="file" accept={visualTypes} required />
            </label>
            <label>
              Fechamento · 10 a 15s
              <input name="end" type="file" accept={visualTypes} required />
            </label>
            <label>
              Narração gravada (opcional)
              <input
                name="voice"
                type="file"
                accept="audio/mpeg,audio/wav,audio/mp4,audio/webm"
              />
            </label>
          </>
        ) : (
          <label>
            Foto do produto
            <input
              name="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
            />
          </label>
        )}
        <label>
          Texto dos primeiros 3 segundos
          <input
            name="hook"
            required
            maxLength={64}
            placeholder="O que veio na caixa?"
          />
        </label>
        {montage && (
          <label>
            Texto da demonstração (opcional)
            <input
              name="demo_text"
              maxLength={64}
              placeholder="Aplicador e textura"
            />
          </label>
        )}
        <label>
          Texto final (opcional)
          <input
            name="closing"
            maxLength={64}
            placeholder="Confira no TikTok Shop"
          />
        </label>
        <button type="submit" className="primary" disabled={progress !== null}>
          {progress === null
            ? montage
              ? "Montar MP4 de 15 segundos"
              : "Gerar prévia de 8 segundos"
            : exporting
              ? "Convertendo para MP4…"
              : "Montando vídeo…"}
        </button>
        {progress !== null && (
          <progress
            className="photo-preview-progress"
            value={progress}
            max={100}
            aria-label={
              exporting
                ? "Progresso da conversão para MP4"
                : "Progresso da montagem"
            }
          />
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
      </form>
      {result && (
        <div className="photo-preview-result">
          <video
            src={result.url}
            controls
            playsInline
            preload="metadata"
            aria-label={
              montage
                ? "Criativo vertical de 15 segundos"
                : "Prévia vertical da foto"
            }
          />
          {result.extension === "webm" && (
            <p className="creative-help">
              Este navegador exportou em WebM. Para publicar em MP4, converta o
              arquivo para H.264 com áudio AAC.
            </p>
          )}
          <a
            className="secondary"
            href={result.url}
            download={
              (montage ? "acla-criativo." : "acla-previa.") + result.extension
            }
          >
            {montage && compatible && result.extension === "mp4"
              ? "Baixar MP4"
              : "Baixar vídeo"}
          </a>
        </div>
      )}
    </>
  );
}
