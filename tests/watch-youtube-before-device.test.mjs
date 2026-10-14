import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyWatchMedia } from "../lib/watch-media-routing.mjs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const ID = "dQw4w9WgXcQ";

test("YouTube opens official iframe before device choice for recorded AND live", () => {
  for (const kind of ["recorded", "live"]) {
    for (const link of [
      "https://youtube.com/watch?v=" + ID,
      "https://youtu.be/" + ID,
    ]) {
      const result = classifyWatchMedia({ data: { url: link } }, kind);
      assert.equal(result.kind, "youtube");
      assert.equal(new URL(result.url).hostname, "www.youtube-nocookie.com");
      assert.equal(new URL(result.url).pathname, "/embed/" + ID);
    }
  }
});

test("valid live HLS plays automatically; DASH isn't falsely treated as HLS", () => {
  assert.deepEqual(
    classifyWatchMedia({ data: { url: "https://signed.example.test/abc/master.m3u8?sig=ok" } }, "live"),
    { kind: "live-hls", url: "https://signed.example.test/abc/master.m3u8?sig=ok" }
  );
  assert.equal(
    classifyWatchMedia({ data: { url: "https://cdn.test/manifest", format: "HLS" } }, "live").kind,
    "live-hls"
  );
  assert.equal(
    classifyWatchMedia({ data: { url: "https://cdn.test/manifest.mpd", format: "HLS" } }, "live").kind,
    "other"
  );
  assert.equal(
    classifyWatchMedia({ data: { url: "https://cdn.test/manifest.m3u8" } }, "recorded").kind,
    "other"
  );
  assert.equal(
    classifyWatchMedia({ data: { url: "javascript:alert(1)", format: "HLS" } }, "live").kind,
    "other"
  );
});

test("recorded non-YouTube media keeps the manual DASH/HLS choice", () => {
  for (const ext of ["mpd", "m3u8"]) {
    const response = { success: true, data: { url: "https://cdn.test/stream." + ext } };
    assert.equal(classifyWatchMedia(response, "recorded").kind, "other");
  }
  assert.match(watch, /playbackKind === 'recorded' && playbackDeviceMode === 'pending' && \(mediaProbeReady/);
  assert.match(watch, /<h2>Select Playback Device<\/h2>/);
});

test("one authorized URL lookup runs before selecting route; no duplicate live request", () => {
  assert.match(watch, /const requestedContainer = playbackKind === 'live' \? 'HLS' : 'DASH'/);
  assert.match(watch, /credentials: 'include', cache: 'no-store', signal: controller.signal/);
  assert.match(watch, /const media = classifyWatchMedia\(payload, playbackKind === 'live' \? 'live' : 'recorded'\)/);
  assert.match(watch, /media.kind === 'youtube'/);
  assert.match(watch, /playbackKind === 'live' && media.kind === 'live-hls'/);
  assert.match(watch, /setPlaybackDeviceMode\('HLS'\); \/\/ Live starts immediately/);
  assert.match(watch, /resolvedDirectStreamRef.current === mediaKey/);
  assert.match(watch, /signedDashProbeRef.current = \{ key: mediaKey, at: Date.now\(\), payload \}/);
  assert.match(watch, /playbackDeviceMode === 'pending' && !mediaProbeReady/);
  assert.match(watch, /if \(!cancelled && !redirecting\) setMediaProbe/);
  assert.match(watch, /pwmax.live\/key\?next=/);
  assert.match(watch, /await player.load\(proxyUrl\)/);
  assert.match(watch, /<iframe[\s\S]*?src=\{youtubeAutoplayEmbedUrl\(videoPayload\?\.data\?\.url\)\}/);
});

test("TypeScript-safe media classification passes only live/recorded to the helper", () => {
  const typed = /classifyWatchMedia\(payload, playbackKind === 'live' \? 'live' : 'recorded'\)/g;
  assert.equal([...watch.matchAll(typed)].length, 2);
  assert.doesNotMatch(watch, /classifyWatchMedia\(payload, playbackKind\)/);
  assert.match(watch, /playbackKind === 'checking' \|\| playbackDeviceMode !== 'pending'/);
});
