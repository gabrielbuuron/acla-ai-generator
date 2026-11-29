import { copyFile, mkdir } from "node:fs/promises";

const core = new URL("../node_modules/@ffmpeg/core/dist/esm/", import.meta.url);
const client = new URL(
  "../node_modules/@ffmpeg/ffmpeg/dist/esm/",
  import.meta.url,
);
const output = new URL("../public/acla-video-engine/", import.meta.url);
await mkdir(output, { recursive: true });
await Promise.all([
  ...["ffmpeg-core.js", "ffmpeg-core.wasm"].map((name) =>
    copyFile(new URL(name, core), new URL(name, output)),
  ),
  ...["worker.js", "const.js", "errors.js"].map((name) =>
    copyFile(new URL(name, client), new URL(name, output)),
  ),
]);
