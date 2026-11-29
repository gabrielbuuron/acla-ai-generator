import assert from "node:assert/strict";
import test from "node:test";
import {
  aiVideoAvailable,
  falVideoResult,
  falVideoStatus,
  photoMime,
  safeVideoOutput,
  submitFalVideo,
} from "../lib/ai-video.ts";

test("recognizes supported photos and restricts the player to fal media URLs", () => {
  assert.equal(
    photoMime(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)),
    "image/png",
  );
  assert.equal(photoMime(Uint8Array.of(255, 216, 255)), "image/jpeg");
  assert.equal(
    photoMime(new TextEncoder().encode("RIFF1234WEBP")),
    "image/webp",
  );
  assert.equal(photoMime(new TextEncoder().encode("<svg>")), null);
  assert.equal(
    safeVideoOutput("https://v3.fal.media/files/video.mp4"),
    "https://v3.fal.media/files/video.mp4",
  );
  assert.equal(safeVideoOutput("https://fal.media.example.com/file.mp4"), null);
  assert.equal(safeVideoOutput("https://user@fal.media/file.mp4"), null);
});

test("uses the documented Kling queue and does not retry a failed submission", async (t) => {
  const originalKey = process.env.FAL_KEY;
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalSecret = process.env.SUPABASE_SECRET_KEY;
  const originalEmails = process.env.AI_VIDEO_ENABLED_EMAILS;
  process.env.FAL_KEY = "test-key";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
  process.env.SUPABASE_SECRET_KEY = "test-secret";
  process.env.AI_VIDEO_ENABLED_EMAILS = "pilot@example.invalid";
  t.after(() => {
    for (const [name, value] of Object.entries({
      FAL_KEY: originalKey,
      NEXT_PUBLIC_SUPABASE_URL: originalUrl,
      SUPABASE_SECRET_KEY: originalSecret,
      AI_VIDEO_ENABLED_EMAILS: originalEmails,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  assert.equal(aiVideoAvailable("Pilot@example.invalid"), true);
  assert.equal(aiVideoAvailable("public@example.invalid"), false);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, options });
    if (requests.length === 1) return Response.json({}, { status: 503 });
    if (url.endsWith("/status")) return Response.json({ status: "COMPLETED" });
    return Response.json({
      video: { url: "https://v3.fal.media/files/video.mp4" },
    });
  });
  await assert.rejects(submitFalVideo({ prompt: "Product motion" }), {
    status: 503,
  });
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    "https://queue.fal.run/fal-ai/kling-video/v2.6/pro/image-to-video",
  );
  assert.equal(requests[0].options.method, "POST");
  await falVideoStatus("example");
  await falVideoResult("example");
  assert.deepEqual(
    requests.slice(1).map((request) => request.url),
    [
      "https://queue.fal.run/fal-ai/kling-video/requests/example/status",
      "https://queue.fal.run/fal-ai/kling-video/requests/example",
    ],
  );
});
