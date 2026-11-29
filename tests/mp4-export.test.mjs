import assert from "node:assert/strict";
import test from "node:test";
import { mp4ExportPlan } from "../lib/mp4-export.ts";

test("re-encodes WebM recordings to H.264/AAC at a fixed 30 fps", () => {
  for (const type of ["video/webm;codecs=vp8", "video/webm;codecs=vp8,opus"]) {
    const { input, args } = mp4ExportPlan(type);
    assert.equal(input, "recording.webm");
    const rate = args.indexOf("-r");
    assert.ok(rate > 0, "a silent WebM must not inherit the 1 kHz timebase");
    assert.equal(args[rate + 1], "30");
    assert.equal(args[args.indexOf("-c:v") + 1], "libx264");
    assert.equal(args[args.indexOf("-c:a") + 1], "aac");
    assert.equal(args.at(-1), "creative.mp4");
  }
});

test("keeps the H.264 stream of an MP4 recording and only converts Opus to AAC", () => {
  const { input, args } = mp4ExportPlan("video/mp4;codecs=avc1,opus");
  assert.equal(input, "recording.mp4");
  assert.equal(args[args.indexOf("-c:v") + 1], "copy");
  assert.equal(args.indexOf("-r"), -1);
  assert.equal(args[args.indexOf("-c:a") + 1], "aac");
});
