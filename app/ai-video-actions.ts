"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  aiVideoAvailable,
  createVideoAdmin,
  FalRequestError,
  falVideoResult,
  falVideoStatus,
  photoMime,
  safeVideoOutput,
  submitFalVideo,
} from "@/lib/ai-video";
import { database } from "@/lib/supabase";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const studio = "/videos";

async function pilotSession() {
  const sessionDb = await database();
  const { data } = (await sessionDb?.auth.getUser()) ?? {};
  const user = data?.user;
  if (!sessionDb || !user?.email_confirmed_at || !aiVideoAvailable(user.email))
    redirect(studio + "?erro=ia-indisponivel");
  return { sessionDb, userId: user.id };
}

export async function submitAiVideo(form: FormData) {
  const { sessionDb, userId } = await pilotSession();
  const id = String(form.get("job_id") ?? "");
  const productId = String(form.get("product_id") ?? "");
  const prompt = String(form.get("prompt") ?? "").trim();
  const photo = form.get("photo");
  if (
    !uuid.test(id) ||
    !uuid.test(productId) ||
    !prompt ||
    prompt.length > 1000 ||
    !(photo instanceof File) ||
    photo.size < 12 ||
    photo.size > 2 * 1024 * 1024
  ) {
    redirect(studio + "?erro=ia-entrada");
  }
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const mime = photoMime(bytes);
  if (!mime) redirect(studio + "?erro=ia-entrada");

  const { data: product } = await sessionDb
    .from("products")
    .select("id,name")
    .eq("id", productId)
    .eq("user_id", userId)
    .is("archived_at", null)
    .maybeSingle();
  if (!product) redirect(studio + "?erro=ia-entrada");

  const db = createVideoAdmin();
  const { error: insertError } = await db.from("video_jobs").insert({
    id,
    user_id: userId,
    product_id: product.id,
    provider: "fal",
    status: "queued",
    hook: "Cena IA · " + product.name,
    script: prompt,
    attempts: 1,
  });
  if (insertError) {
    if (insertError.code === "23505") redirect(studio + "?sucesso=ia-fila");
    redirect(studio + "?erro=gravacao");
  }

  let requestId: string | undefined;
  let rejected = false;
  try {
    const reply = await submitFalVideo({
      prompt:
        "Vertical 9:16 product shot. Preserve the exact packaging, logo, color and shape from the supplied photo. Do not invent accessories or text. " +
        prompt,
      start_image_url:
        "data:" + mime + ";base64," + Buffer.from(bytes).toString("base64"),
      duration: "5",
      generate_audio: false,
    });
    if (uuid.test(reply.request_id)) requestId = reply.request_id;
  } catch (error) {
    rejected =
      error instanceof FalRequestError &&
      [400, 401, 403, 404, 422, 429].includes(error.status);
  }

  const { error } = await db
    .from("video_jobs")
    .update(
      requestId
        ? {
            provider_request_id: requestId,
            updated_at: new Date().toISOString(),
          }
        : {
            status: rejected ? "failed" : "processing",
            error_message: rejected
              ? "A fal recusou o pedido. Confira a configuração do provedor e a foto."
              : "Envio sem confirmação do provedor. Confira a fila na fal antes de tentar novamente.",
            updated_at: new Date().toISOString(),
          },
    )
    .eq("id", id)
    .eq("user_id", userId);
  revalidatePath("/", "layout");
  if (!requestId || error) redirect(studio + "?erro=ia-envio");
  redirect(studio + "?sucesso=ia-fila");
}

export async function refreshAiVideo(form: FormData) {
  const { userId } = await pilotSession();
  const id = String(form.get("job_id") ?? "");
  if (!uuid.test(id)) redirect(studio + "?erro=ia-status");

  const db = createVideoAdmin();
  const { data: job } = await db
    .from("video_jobs")
    .select("provider_request_id,status")
    .eq("id", id)
    .eq("user_id", userId)
    .eq("provider", "fal")
    .maybeSingle();
  const requestId = job?.provider_request_id;
  if (!requestId || !uuid.test(requestId)) redirect(studio + "?erro=ia-status");
  if (job.status === "completed" || job.status === "failed") redirect(studio);

  let status: "queued" | "processing" | "failed" | "completed";
  let output_path: string | null = null;
  try {
    const providerStatus = await falVideoStatus(requestId);
    if (providerStatus.status === "COMPLETED") {
      if (!providerStatus.error) {
        const result = await falVideoResult(requestId);
        output_path = safeVideoOutput(result.video?.url);
      }
      status = output_path ? "completed" : "failed";
    } else {
      status =
        providerStatus.status === "IN_PROGRESS" ? "processing" : "queued";
    }
  } catch (error) {
    const code =
      error && typeof error === "object" && "status" in error
        ? error.status
        : null;
    if (code !== 422) redirect(studio + "?erro=ia-status");
    status = "failed";
  }

  const { error } = await db
    .from("video_jobs")
    .update({
      status,
      output_path,
      updated_at: new Date().toISOString(),
      error_message:
        status === "failed"
          ? "O provedor não entregou um vídeo. Confira a foto e a instrução."
          : null,
    })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("provider", "fal")
    .eq("status", job.status);
  revalidatePath("/", "layout");
  if (error) redirect(studio + "?erro=ia-status");
  redirect(studio);
}
