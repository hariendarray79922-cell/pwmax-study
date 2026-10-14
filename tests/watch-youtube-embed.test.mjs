import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { youtubeEmbedUrl, youtubeAutoplayEmbedUrl } from "../lib/youtube-embed.mjs";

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
test("YouTube iframe uses muted autoplay and clicks can reach the YouTube play button",()=>{
 const url = new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID+"?t=1m30s"));
 assert.equal(url.hostname,"www.youtube-nocookie.com");
 assert.equal(url.pathname,"/embed/"+ID);
 assert.equal(url.searchParams.get("autoplay"),"1");
 assert.equal(url.searchParams.get("mute"),"1");
 assert.equal(url.searchParams.get("enablejsapi"),"1");
 const withOrigin = new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID,"https://study.pwmax.live"));
 assert.equal(withOrigin.searchParams.get("origin"),"https://study.pwmax.live");
 assert.equal(new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID,"https://evil.test@study.pwmax.live")).searchParams.get("origin"),null);
 assert.equal(url.searchParams.get("playsinline"),"1");
 assert.equal(url.searchParams.get("start"),"90");
 assert.equal(youtubeAutoplayEmbedUrl("https://cdn.example.com/master.m3u8"),"");
 assert.equal(youtubeAutoplayEmbedUrl("https://youtube.com.evil.test/watch?v="+ID),"");
 assert.match(watch,/src=\{youtubeIframeSrc\}/);
 assert.match(watch,/isYoutubeVideo \? 'youtube-overlay' : ''/);
 assert.match(watch,/\.controls-overlay\.youtube-overlay\.visible \{ display: none; pointer-events: none; background: transparent; \}/);
 assert.match(watch,/className="youtube-app-header"/);
 assert.match(watch,/\.video-area\.youtube-video-area \{ display: flex; flex-direction: column;/);
 assert.match(watch,/\.youtube-video-area \.video-element \{ flex: 1 1 auto;/);
 assert.match(watch,/allow="accelerometer; autoplay;/);
});

test("Watch retains safe YouTube identification and normal recorded/live Shaka routes",()=>{
 assert.match(watch,/async function identifyVideoSource\(\)/);
 assert.match(watch,/media.kind === 'youtube'/);
 assert.match(watch,/media.kind === 'live-hls'/);
 assert.match(watch,/await player\.load\(proxyUrl\)/);
 assert.match(watch,/<h2>Select Playback Device<\/h2>/);
 assert.match(watch,/new shaka\.Player\(\)/);
 assert.match(watch,/get-video-url/);
});

test("PW MAX header is separate from and never covers the native YouTube player",()=>{
 const header=watch.indexOf('className="youtube-app-header"');
 const player=watch.indexOf('src={youtubeIframeSrc}');
 const overlay=watch.indexOf('className={\`controls-overlay');
 assert.ok(header>0 && player>header && overlay>player);
 assert.match(watch,/\.controls-overlay\.youtube-overlay,[\s\S]*?\.controls-overlay\.youtube-overlay\.visible \{ display: none;/);
 assert.match(watch,/\.youtube-app-header \{ display: flex;/);
 assert.match(watch,/\.video-area\.youtube-video-area \{ display: flex;/);
 assert.match(watch,/\.video-area\.youtube-video-area \{ display: flex; height: max\(260px,/);
 assert.match(watch,/className="youtube-app-header"[\s\S]*?onClick=\{fetchAttachments\}>Notes<\/button>/);
 assert.match(watch,/className="youtube-app-header"[\s\S]*?Chat<\/button>/);
 assert.match(watch,/allowFullScreen/);
});

test("Official YouTube iframe API handles muted autoplay, browser block and explicit sound",()=>{
 assert.match(watch,/src=\{youtubeIframeSrc\}/);
 assert.match(watch,/new YT\.Player\(frame, \{/);
 assert.match(watch,/onReady: \(event: any\) =>/);
 assert.match(watch,/event\.target\.mute\(\)/);
 assert.match(watch,/event\.target\.playVideo\(\)/);
 assert.match(watch,/onAutoplayBlocked: \(\) =>/);
 assert.match(watch,/visibleWidth \* visibleHeight >= rect\.width \* rect\.height \* 0\.5/);
 assert.match(watch,/player\.unMute\(\)/);
 assert.match(watch,/player\.setVolume\(100\)/);
 assert.match(watch,/onClick=\{enableYoutubeSound\}/);
 assert.match(watch,/Use the video's sound control\./);
});
