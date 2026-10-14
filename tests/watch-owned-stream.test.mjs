import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyWatchMedia } from "../lib/watch-media-routing.mjs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const ownedUrl = "https://customer-abc.cloudflarestream.com/signed-token/manifest/video.m3u8?expires=123&sig=test";
const trusted = (url = ownedUrl) => ({
  success: true,
  data: { url, ownedMedia: true, mediaProvider: "cloudflare-stream" }
});

test("only authorized owned Cloudflare Stream manifests open in PW MAX controls", () => {
  for (const kind of ["live", "recorded"]) {
    assert.deepEqual(classifyWatchMedia(trusted(), kind), { kind: "owned-hls", url: ownedUrl });
    const delivery = "https://videodelivery.net/valid-id/manifest/video.m3u8";
    assert.equal(classifyWatchMedia(trusted(delivery), kind).kind, "owned-hls");
  }
});

test("CDN origin, media type, and backend ownership flags cannot be spoofed", () => {
  const denied = [
    "https://youtube.com/watch?v=dQw4w9WgXcQ",
    "https://evil.example/customer-abc.cloudflarestream.com/video/manifest/video.m3u8",
    "https://cloudflarestream.com.evil.example/abc/manifest/video.m3u8",
    "http://videodelivery.net/id/manifest/video.m3u8",
    "https://user:pass@videodelivery.net/id/manifest/video.m3u8",
    "https://videodelivery.net/id/manifest/video.mpd",
    "https://videodelivery.net/id/manifest/video.m3u8.evil",
    "javascript:alert(1)"
  ];
  for (const url of denied) {
    assert.notEqual(classifyWatchMedia(trusted(url), "recorded").kind, "owned-hls", url);
  }
  assert.equal(classifyWatchMedia({ data: { url: ownedUrl } }, "recorded").kind, "other");
  assert.equal(classifyWatchMedia({ data: { url: ownedUrl, ownedMedia: true } }, "recorded").kind, "other");
  assert.equal(classifyWatchMedia({ data: { url: ownedUrl, mediaProvider: "cloudflare-stream" } }, "recorded").kind, "other");
  assert.equal(classifyWatchMedia({ data: { url: ownedUrl, ownedMedia: "true", mediaProvider: "cloudflare-stream" } }, "recorded").kind, "other");
});

test("YouTube always retains official native player even when mislabeled as owned", () => {
  const payload = trusted("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(classifyWatchMedia(payload, "recorded").kind, "youtube");
  assert.equal(new URL(classifyWatchMedia(payload, "recorded").url).hostname, "www.youtube-nocookie.com");
});

test("owned media opt-in uses existing Shaka controls without altering live/recorded rules", () => {
  assert.match(watch, /media\.kind === 'owned-hls'/);
  assert.match(watch, /resolvedDirectStreamRef\.current = mediaKey/);
  assert.match(watch, /setPlaybackDeviceMode\('HLS'\); \/\/ PW MAX custom Shaka controls/);
  assert.match(watch, /if \(isYoutubeVideo \|\| resolvedDirectStreamRef\.current === mediaKey\) return;/);
  assert.match(watch, /await player\.load\(proxyUrl\)/);
  assert.match(watch, /src=\{youtubeAutoplayEmbedUrl\(videoPayload\?\.data\?\.url\)\}/);
  assert.match(watch, /<h2>Select Playback Device<\/h2>/);
});
