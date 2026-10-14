import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { youtubeEmbedUrl } from "../lib/youtube-embed.mjs";
import { youtubeSourceFromPayload, isYoutubePayload } from "../lib/watch-youtube-source.mjs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const ID = "dQw4w9WgXcQ";

test("a recorded lecture must inspect authorized media before offering a device choice", () => {
  assert.match(watch, /async function identifyVideoSource\(\)/);
  assert.match(watch, /type: 'BATCHES', videoContainerType: 'DASH'/);
  assert.match(watch, /credentials: 'include', cache: 'no-store'/);
  assert.match(watch, /const youtubeSource = youtubeSourceFromPayload\(payload\)/);
  assert.match(watch, /const embedUrl = youtubeEmbedUrl\(youtubeSource\)/);
  assert.match(watch, /setVideoPayload\(\{ \.\.\.payload, data: \{ \.\.\.payload\.data, url: embedUrl, isYoutube: true, urlType: 'youtube' \} \}\)/);
  assert.match(watch, /playbackDeviceMode === 'pending' && \(mediaProbeReady \|\| !params\.parentId \|\| !params\.childId\) && !isYoutubeVideo/);
  assert.match(watch, /playbackDeviceMode === 'pending' && !mediaProbeReady && !params\.sourceUrl/);
  assert.match(watch, /!redirecting\) setMediaProbe/);
});

test("YouTube resolver response embeds directly, DASH/HLS stay regular streaming", () => {
  const yt = {success:true,data:{url:"https://www.youtube.com/watch?v=" + ID, isYoutube:true, urlType:"youtube"}};
  assert.equal(isYoutubePayload(yt),true);
  assert.equal(new URL(youtubeEmbedUrl(youtubeSourceFromPayload(yt))).pathname, "/embed/" + ID);
  for (const extension of ["mpd", "m3u8"]) {
    const media = {success:true,data:{url:"https://signed.example.test/stream." + extension, urlType:"awsVideo"}};
    assert.equal(isYoutubePayload(media),false);
    assert.equal(youtubeEmbedUrl(youtubeSourceFromPayload(media)),"");
  }
});

test("authorized initial DASH response reuses cached media on user choice", () => {
  assert.match(watch, /signedDashProbeRef\.current = \{ key: mediaKey, at: Date\.now\(\), payload \}/);
  assert.match(watch, /cached\.key === mediaKey && Date\.now\(\) - cached\.at < 30_000/);
  assert.match(watch, /if \(isYoutubeVideo\) return;/);
  assert.match(watch, /await player\.load\(proxyUrl\)/);
  assert.match(watch, /window\.location\.replace\('https:\/\/pwmax\.live\/key\?next='/);
});

test("restored Watch preserves its existing official YouTube iframe and controls", () => {
  assert.match(watch, /<iframe\s+[\s\S]*?src=\{videoPayload\?\.data\?\.url\}/);
  assert.match(watch, /\{!isYoutubeVideo && \(\s*<div className="bottom-bar"/);
  assert.match(watch, /<h2>Select Playback Device<\/h2>/);
  assert.doesNotMatch(watch, /PROXY_BASE_URL/);
});
