const assert = require("node:assert/strict");

const fetchLocal = globalThis.fetch;
const requestId = "b60e9a2b-17f2-4e79-9483-04f386e2b08a";
const modelPath = "/fal-ai/kling-video/v2.6/pro/image-to-video";
const requestPath = "/fal-ai/kling-video/requests/" + requestId;

// Loaded only in the E2E test process. The real provider is never called.
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "127.0.0.1") return fetchLocal(input, options);
  assert.equal(url.origin, "https://queue.fal.run");
  assert.equal(
    new Headers(options.headers).get("authorization"),
    "Key test-fal",
  );
  if (url.pathname === modelPath && options.method === "POST") {
    const payload = JSON.parse(options.body);
    assert.match(payload.start_image_url, /^data:image\/png;base64,/);
    assert.match(payload.prompt, /Câmera lenta/);
    assert.equal(payload.generate_audio, false);
    return Response.json({ request_id: requestId });
  }
  assert.equal(options.method, "GET");
  if (url.pathname === requestPath + "/status") {
    return Response.json({ status: "COMPLETED" });
  }
  assert.equal(url.pathname, requestPath);
  return Response.json({
    video: { url: "https://v3.fal.media/files/test.mp4" },
  });
};
