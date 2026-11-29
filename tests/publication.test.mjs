import assert from "node:assert/strict";
import test from "node:test";
import { tiktokVideoUrl } from "../lib/publication.ts";

test("normalizes a direct TikTok video link without sharing parameters", () => {
  assert.equal(
    tiktokVideoUrl("https://tiktok.com/@acla.br/video/123/?share=abc#video"),
    "https://www.tiktok.com/@acla.br/video/123",
  );
});

test("rejects unrelated, shortened, insecure and non-video links", () => {
  for (const url of [
    "https://www.tiktok.com.example.com/@a/video/123",
    "https://vm.tiktok.com/example/",
    "https://www.tiktok.com/@a",
    "https://www.tiktok.com/@a/photo/123",
    "http://www.tiktok.com/@a/video/123",
    "https://user@www.tiktok.com/@a/video/123",
  ])
    assert.equal(tiktokVideoUrl(url), null);
});
