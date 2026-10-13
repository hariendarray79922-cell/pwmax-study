import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { youtubeEmbedUrl } from "../lib/youtube-embed.mjs";

const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
const ID="dQw4w9WgXcQ";

test("real YouTube URL types become playable embeds",()=>{
 const samples=[
  "https://www.youtube.com/watch?v="+ID,
  "https://youtube.com/watch?v="+ID+"&feature=youtu.be",
  "https://youtu.be/"+ID,
  "https://www.youtube.com/live/"+ID+"?feature=share",
  "https://m.youtube.com/shorts/"+ID,
  "https://www.youtube-nocookie.com/embed/"+ID,
  "https://music.youtube.com/watch?v="+ID,
  ID
 ];
 for(const value of samples){
  assert.equal(new URL(youtubeEmbedUrl(value)).pathname,"/embed/"+ID,value);
  assert.equal(new URL(youtubeEmbedUrl(value)).hostname,"www.youtube-nocookie.com",value);
 }
});
test("preserves valid start time without forwarding tracking parameters",()=>{
 const result=new URL(youtubeEmbedUrl("https://youtu.be/"+ID+"?t=1m30s&si=tracking"));
 assert.equal(result.searchParams.get("start"),"90");
 assert.equal(result.searchParams.get("playsinline"),"1");
 assert.equal(result.searchParams.get("si"),null);
 assert.equal(new URL(youtubeEmbedUrl("https://www.youtube.com/watch?v="+ID+"&start=45")).searchParams.get("start"),"45");
});
test("rejects malicious hosts and leaves all HLS/DASH links untouched",()=>{
 const bad=[
  "", "javascript:alert(1)", "https://youtube.com.evil.test/watch?v="+ID,
  "https://evil.test/watch?v="+ID,"https://youtu.be.evil.test/"+ID,
  "https://www.youtube.com/playlist?list="+ID,
  "https://cdn.example.com/media/stream.mpd",
  "https://cdn.example.com/media/index.m3u8",
  "https://youtube.com/watch?v=not-a-real-video-id",
  "https://user:pw@youtube.com/watch?v="+ID
 ];
 for(const value of bad)assert.equal(youtubeEmbedUrl(value),"",value);
});
test("Watch uses YouTube iframe and preserves Shaka DASH/HLS fast streaming",()=>{
 assert.match(watch,/import \{ youtubeEmbedUrl \} from/);
 assert.match(watch,/const youtubeSrc = youtubeEmbedUrl/);
 assert.match(watch,/src=\{youtubeSrc\}/);
 assert.match(watch,/className=\{`video-element youtube-video/);
 assert.match(watch,/isYoutubeRoute && playbackKind === "recorded"/);
 assert.match(watch,/youtube-overlay\.visible \{background:none;pointer-events:none/);
 assert.match(watch,/youtube-overlay \.top-bar button \{pointer-events:auto/);
 assert.match(watch,/if \(isYoutubeVideo\) \{ setLoading\(false\); return; \}/);
 assert.match(watch,/loadShakaFromCdn\(\)/);
 assert.match(watch,/new shaka\.Player\(\)/);
 assert.match(watch,/get-video-url/);
 assert.match(watch,/\['DASH', 'HLS'\]/);
 assert.match(watch,/\.m3u8/);
 assert.doesNotMatch(watch,/src=\{videoPayload\?\.data\?\.url\}/);
});
