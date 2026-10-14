import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firstYoutubeSource, youtubeSourceFromPayload, isYoutubePayload } from "../lib/watch-youtube-source.mjs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const topic = readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/[topicId]/page.tsx", import.meta.url), "utf8");
const ID = "dQw4w9WgXcQ";

test("safe YouTube candidate selection excludes DASH/HLS and forged YouTube hosts", () => {
  assert.equal(firstYoutubeSource("https://cdn.example.com/a.mpd", "https://youtu.be/" + ID), "https://youtu.be/" + ID);
  assert.equal(firstYoutubeSource("https://youtube.com.evil.test/watch?v=" + ID), "");
  assert.equal(firstYoutubeSource("https://cdn.example.com/master.m3u8"), "");
});

test("resolver-detected unlabelled YouTube skips selector via official video URL", () => {
  const response = { success: true, data: { url: "https://www.youtube.com/watch?v=" + ID } };
  assert.equal(isYoutubePayload(response), true);
  assert.equal(youtubeSourceFromPayload(response), response.data.url);
  const declared = { success: true, data: { urlType: "youtube", videoId: ID } };
  assert.equal(isYoutubePayload(declared), true);
  assert.equal(youtubeSourceFromPayload(declared), ID);
  assert.equal(isYoutubePayload({ success: true, data: { url: "https://cdn.example.com/lecture.mpd" } }), false);
  assert.equal(isYoutubePayload({ success: true, data: { url: "https://cdn.example.com/master.m3u8" } }), false);
});

test("Watch probes unidentified recorded media before selecting DASH/HLS, without a duplicate DASH lookup", () => {
  assert.match(watch, /async function identify\(\)/);
  assert.match(watch, /res\.ok && payload\?\.success && isYoutubePayload\(payload\)/);
  assert.match(watch, /setVideoPayload\(payload\); \/\/ Official iframe/);
  assert.match(watch, /pendingDashProbeRef\.current = \{/);
  assert.match(watch, /setVideoPayload\(null\);\n    pendingDashProbeRef\.current = null;\n    setYoutubeProbeDone\(false\)/);
  assert.match(watch, /cached\.key === params\.parentId/);
  assert.match(watch, /type: "BATCHES"/);
  assert.match(watch, /youtubeProbeDone && !isYoutubeVideo && !isYoutubeRoute/);
  assert.match(watch, /if \(routeYoutubeSource \|\| isSolutionPlayback\) return;/);
  assert.match(watch, /window\.location\.replace\('https:\/\/pwmax\.live\/key\?next='/);
  assert.match(watch, /src=\{youtubeSrc\}/);
  assert.match(watch, /await player\.load\(streamUrl\)/);
});

test("Topic page forwards only a genuine YouTube URL or declared YouTube type", () => {
  assert.match(topic, /firstYoutubeSource\(/);
  assert.match(topic, /if \(youtubeUrl\) query\.set\("youtubeUrl", youtubeUrl\)/);
  assert.match(topic, /if \(youtubeUrl \|\| youtubeDeclared\) query\.set\("lectureType", "youtube"\)/);
  assert.match(topic, /vType: "BATCHES"/);
  assert.match(topic, /if \(!scheduleId && !youtubeUrl\)/);
});
