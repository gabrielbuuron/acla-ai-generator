import { createClient } from "@supabase/supabase-js";

const videoModel = "/fal-ai/kling-video/v2.6/pro/image-to-video";

export class FalRequestError extends Error {
  readonly status: number;

  constructor(status: number) {
    super("Fal request failed");
    this.status = status;
  }
}

async function falRequest<T>(path: string, input?: object): Promise<T> {
  const response = await fetch("https://queue.fal.run" + path, {
    method: input ? "POST" : "GET",
    headers: {
      Authorization: "Key " + process.env.FAL_KEY,
      "Content-Type": "application/json",
    },
    ...(input ? { body: JSON.stringify(input) } : {}),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new FalRequestError(response.status);
  return response.json() as Promise<T>;
}

export function submitFalVideo(input: object) {
  return falRequest<{ request_id: string }>(videoModel, input);
}

export function falVideoStatus(id: string) {
  return falRequest<{
    status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED";
    error?: string;
  }>("/fal-ai/kling-video/requests/" + encodeURIComponent(id) + "/status");
}

export function falVideoResult(id: string) {
  return falRequest<{ video?: { url?: string } }>(
    "/fal-ai/kling-video/requests/" + encodeURIComponent(id),
  );
}

export function aiVideoAvailable(email: unknown) {
  const allowed = process.env.AI_VIDEO_ENABLED_EMAILS?.split(",").map((value) =>
    value.trim().toLowerCase(),
  );
  return Boolean(
    typeof email === "string" &&
    allowed?.includes(email.toLowerCase()) &&
    process.env.FAL_KEY &&
    process.env.SUPABASE_SECRET_KEY &&
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  );
}

export function createVideoAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

export function safeVideoOutput(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (url.hostname === "fal.media" || url.hostname.endsWith(".fal.media"))
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function photoMime(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte))
    return "image/png";
  if (
    [82, 73, 70, 70].every((byte, i) => bytes[i] === byte) &&
    [87, 69, 66, 80].every((byte, i) => bytes[i + 8] === byte)
  )
    return "image/webp";
  return null;
}
