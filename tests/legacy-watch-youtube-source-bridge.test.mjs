import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { youtubeEmbedUrl } from "../lib/youtube-embed.mjs";
import { firstYoutubeSource } from "../lib/watch-youtube-source.mjs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const topic = readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/[topicId]/page.tsx", import.meta.url), "utf8");

test("the restored October 2 Watch uses direct sourceUrl and embeds YouTube", () => {
  assert.match(watch, /sourceUrl: s\(search\.get\("sourceUrl"\)\)/);
  assert.match(watch, /if \(params\.sourceUrl\)/);
  assert.match(watch, /directWatchUrl\(params\.sourceUrl\)/);
  assert.match(watch, /setPlaybackDeviceMode\(container\)/);
  assert.match(watch, /isYoutube: direct\.youtube/);
  assert.match(watch, /!isYoutubeVideo && \(/);
  assert.match(watch, /<iframe[\s\S]*?src=\{youtubeAutoplayEmbedUrl\(videoPayload\?\.data\?\.url\)\}/);
});

test("the topic route passes a validated YouTube URL through legacy sourceUrl", () => {
  assert.match(topic, /const safeEmbed = youtubeEmbedUrl\(youtubeUrl\)/);
  assert.match(topic, /query\.set\("sourceUrl", "https:\/\/www\.youtube\.com\/watch\?v=" \+ encodeURIComponent\(id\)\)/);
  assert.match(topic, /query\.set\("source", "youtube"\)/);
  assert.match(topic, /if \(youtubeUrl \|\| youtubeDeclared\) query\.set\("lectureType", "youtube"\)/);
  const id = "dQw4w9WgXcQ";
  const url = firstYoutubeSource("https://youtu.be/" + id);
  const safeEmbed = youtubeEmbedUrl(url);
  assert.equal(new URL(safeEmbed).pathname, "/embed/" + id);
  assert.equal("https://www.youtube.com/watch?v=" + encodeURIComponent(id), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
});
