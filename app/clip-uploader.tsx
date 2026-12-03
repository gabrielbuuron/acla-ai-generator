"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { browserDatabase } from "@/lib/supabase-browser";
import { shotTags, type ShotTag } from "@/lib/factory/types";

const extensions: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const maxBytes = 100 * 1024 * 1024;

function videoDuration(file: File) {
  return new Promise<number | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 100) / 100 : null);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

/** Envia clipes direto para o Storage privado e registra na biblioteca. */
export function ClipUploader({ productId, userId }: { productId: string; userId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    const tags = form.getAll("tags").map(String) as ShotTag[];
    if (!files.length || !tags.length) {
      setMessage({ text: "Escolha os arquivos e marque pelo menos uma etiqueta.", error: true });
      return;
    }
    const db = browserDatabase();
    if (!db) {
      setMessage({ text: "Configure o Supabase para enviar clipes.", error: true });
      return;
    }
    setBusy(true);
    setMessage(null);
    let sent = 0;
    const failed: string[] = [];
    for (const file of files) {
      const ext = extensions[file.type];
      if (!ext || file.size > maxBytes) {
        failed.push(`${file.name} (use MP4, MOV, WebM, JPG, PNG ou WebP até 100 MB)`);
        continue;
      }
      const kind = file.type.startsWith("video/") ? "video" : "image";
      const path = `${userId}/${productId}/${crypto.randomUUID()}.${ext}`;
      setMessage({ text: `Enviando ${file.name}…` });
      const { error: uploadError } = await db.storage.from("acla-media").upload(path, file, { contentType: file.type });
      if (uploadError) {
        failed.push(file.name);
        continue;
      }
      const { error } = await db.from("media_assets").insert({
        user_id: userId,
        product_id: productId,
        path,
        kind,
        tags,
        duration_seconds: kind === "video" ? await videoDuration(file) : null,
      });
      if (error) {
        await db.storage.from("acla-media").remove([path]);
        failed.push(file.name);
        continue;
      }
      sent++;
    }
    setBusy(false);
    setMessage(
      failed.length
        ? { text: `${sent} enviado(s). Não foi possível enviar: ${failed.join(", ")}.`, error: true }
        : { text: `${sent} clipe(s) adicionados à biblioteca.` },
    );
    if (sent) {
      element.reset();
      router.refresh();
    }
  }

  return (
    <form className="form-grid" onSubmit={upload}>
      <label>
        Clipes ou fotos do produto
        <input name="files" type="file" multiple accept={Object.keys(extensions).join(",")} required />
      </label>
      <fieldset className="tag-grid">
        <legend>O que aparece nesses arquivos?</legend>
        {(Object.keys(shotTags) as ShotTag[]).map((tag) => (
          <label key={tag} className="check">
            <input type="checkbox" name="tags" value={tag} defaultChecked={tag === "produto"} />
            {shotTags[tag]}
          </label>
        ))}
      </fieldset>
      <p className="creative-help">
        Prefira vídeos verticais de 3 a 8 segundos, com o produto real e boa luz. O gancho precisa de vídeo: foto parada é reprovada no portão de qualidade.
      </p>
      <button type="submit" className="primary" disabled={busy}>
        <Upload size={16} /> {busy ? "Enviando…" : "Enviar para a biblioteca"}
      </button>
      {message && (
        <p role={message.error ? "alert" : "status"} className={message.error ? "notice error" : "notice"}>
          {message.text}
        </p>
      )}
    </form>
  );
}
