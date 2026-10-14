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
 assert.equal(url.hostname,"www.youtube.com");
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
 assert.match(watch,/className="youtube-watch-toolbar bottom-bar"/);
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

test("PW MAX tools appear below the native YouTube iframe without obscuring controls",()=>{
 const player=watch.indexOf('src={youtubeIframeSrc}');
 const toolbar=watch.indexOf('className="youtube-watch-toolbar bottom-bar"');
 const overlay=watch.indexOf('className={\`controls-overlay');
 assert.ok(player>0 && toolbar>player && overlay>toolbar);
 assert.match(watch,/\.controls-overlay\.youtube-overlay,[\s\S]*?\.controls-overlay\.youtube-overlay\.visible \{ display: none;/);
 assert.match(watch,/\.youtube-watch-toolbar\.bottom-bar \{ flex:0 0 auto;/);
 assert.match(watch,/\.youtube-video-area \.video-element \{ flex: 1 1 auto;/);
 assert.match(watch,/\.video-area\.youtube-video-area \{ display:flex; height:max\(390px,/);
 assert.doesNotMatch(watch,/className="youtube-app-header"/);
 assert.match(watch,/allowFullScreen/);
});

test("YouTube PW MAX toolbar provides the same lecture tools as recorded player",()=>{
 assert.match(watch,/className="youtube-watch-toolbar bottom-bar" role="toolbar"/);
 assert.match(watch,/onClick=\{handleBackBtn\}/);
 assert.match(watch,/onClick=\{fetchAttachments\}/);
 assert.match(watch,/aria-pressed=\{activePanel === 'attachments'\}/);
 assert.match(watch,/aria-pressed=\{activePanel === 'chat'\}/);
 assert.match(watch,/aria-pressed=\{activePanel === 'timeline'\}/);
 assert.match(watch,/aria-expanded=\{youtubeSettingsOpen\}/);
 assert.match(watch,/onClick=\{fullscreen\}/);
 assert.match(watch,/player\.seekTo\(timeInSec, true\)/);
 assert.match(watch,/commitSeek\(timeInSec, true\)/);
 assert.match(watch,/onClick=\{toggleYoutubeSound\}/);
 assert.match(watch,/getAvailablePlaybackRates\?\.\(\)/);
 assert.match(watch,/player\.setPlaybackRate\(value\)/);
 assert.match(watch,/onClick=\{\(\) => \{ setYoutubePlaybackSpeed\(speed\); setYoutubeSettingsOpen\(false\);/);
 assert.match(watch,/Quality and captions are available through YouTube's native settings\./);
 assert.match(watch,/activePanel !== 'none' && \(/);
});

test("Official YouTube iframe API handles muted autoplay, browser block and explicit sound",()=>{
 assert.match(watch,/src=\{youtubeIframeSrc\}/);
 assert.match(watch,/new YT\.Player\(frame\.id, \{/);
 assert.match(watch,/onReady: \(event: any\) =>/);
 assert.match(watch,/event\.target\.mute\(\)/);
 assert.match(watch,/event\.target\.playVideo\(\)/);
 assert.match(watch,/onAutoplayBlocked: \(\) =>/);
 assert.match(watch,/visibleWidth \* visibleHeight >= rect\.width \* rect\.height \* 0\.5/);
 assert.match(watch,/player\.unMute\(\)/);
 assert.match(watch,/player\.setVolume\(Math\.round\(desired \* 100\)\)/);
 assert.match(watch,/onClick=\{toggleYoutubeSound\}/);
 assert.match(watch,/Use the video's sound control\./);
});

test("YouTube playback controls match DASH/HLS structure without covering native player",()=>{
 assert.match(watch,/className="youtube-watch-toolbar bottom-bar"/);
 assert.match(watch,/className="time-row-above youtube-time-row"/);
 assert.match(watch,/formatTime\(youtubeCurrent\).*formatTime\(youtubeDuration\)/);
 assert.match(watch,/className="speed-pill" onClick=\{cycleYoutubeSpeed\}/);
 assert.match(watch,/className="progress-container youtube-progress"/);
 assert.match(watch,/className="progress-fill"/);
 assert.match(watch,/className="progress-thumb"/);
 assert.match(watch,/aria-label="YouTube lecture seek"/);
 assert.match(watch,/onChange=\{e => youtubeSeek\(Number\(e.target.value\)\)\}/);
 assert.match(watch,/className="control-row"/);
 assert.match(watch,/className="left-controls"/);
 assert.match(watch,/className="right-controls"/);
 assert.match(watch,/onClick=\{toggleYoutubePlay\}/);
 assert.match(watch,/onClick=\{\(\) => youtubeSkip\(-10\)\}/);
 assert.match(watch,/onClick=\{\(\) => youtubeSkip\(10\)\}/);
 assert.match(watch,/onClick=\{toggleYoutubeSound\}/);
 assert.match(watch,/onClick=\{fetchAttachments\}/);
 assert.match(watch,/onClick=\{fullscreen\}/);
 assert.match(watch,/player\.getCurrentTime\?\.\(\)/);
 assert.match(watch,/player\.getVideoLoadedFraction\?\.\(\)/);
 assert.match(watch,/setYoutubeIsPlaying\(event\.data === 1\)/);
 assert.match(watch,/window\.clearInterval\(progressTimer\)/);
 assert.match(watch,/\.youtube-watch-toolbar \.youtube-progress/);
 assert.match(watch,/\.youtube-watch-toolbar \.ctrl-btn/);
 assert.doesNotMatch(watch,/className="youtube-app-header"/);
});

test("DASH/HLS parity: YouTube uses same Back top left, no duplicate XP, and volume control",()=>{
 const nav=watch.indexOf('className="youtube-nav-row"');
 const player=watch.indexOf('src={youtubeIframeSrc}');
 const toolbar=watch.indexOf('className="youtube-watch-toolbar bottom-bar"');
 assert.ok(nav>0 && nav<player && player<toolbar);
 assert.match(watch,/className="youtube-nav-row"[\s\S]*?className="back-btn" onClick=\{handleBackBtn\}/);
 assert.doesNotMatch(watch,/className="youtube-toolbar-xp"/);
 assert.match(watch,/className="volume-group youtube-volume-group"/);
 assert.match(watch,/aria-label="YouTube lecture volume"/);
 assert.match(watch,/value=\{youtubeVolume\} disabled=\{!youtubeSoundReady\}/);
 assert.match(watch,/onChange=\{e => changeYoutubeVolume\(Number\(e.target.value\)\)\}/);
 assert.match(watch,/const changeYoutubeVolume = \(next: number\) =>/);
 assert.match(watch,/player\.setVolume\(Math\.round\(level \* 100\)\)/);
 assert.match(watch,/youtubeLastVolumeRef\.current = level/);
 assert.match(watch,/player\.mute\(\)/);
 assert.match(watch,/player\.unMute\(\)/);
 assert.match(watch,/youtubeLastVolumeRef\.current = beforeMute/);
 assert.match(watch,/\.youtube-watch-toolbar \.vol-slider \{ display:block; \}/);
 assert.match(watch,/\.youtube-watch-toolbar \.vol-slider \{ display:block; opacity:1; width:60px; \}/);
 assert.match(watch,/src=\{youtubeIframeSrc\}/);
 assert.match(watch,/\.controls-overlay\.youtube-overlay\.visible \{ display: none; pointer-events: none; background: transparent; \}/);
});

test("YouTube Settings uses same nested DASH/HLS menu, without pretending to set native quality",()=>{
 assert.match(watch,/className="settings-menu youtube-settings-menu"/);
 assert.match(watch,/youtubeSettingsTab === "root"/);
 assert.match(watch,/setYoutubeSettingsTab\("quality"\)/);
 assert.match(watch,/setYoutubeSettingsTab\("speed"\)/);
 assert.match(watch,/setYoutubeSettingsTab\("root"\)/);
 assert.match(watch,/youtubeAvailableRates\.map\(speed =>/);
 assert.match(watch,/setYoutubePlaybackSpeed\(speed\)/);
 assert.match(watch,/Quality and captions are available through YouTube's native settings/);
 assert.match(watch,/\.youtube-settings-anchor \.youtube-settings-menu\.settings-menu \{\s*position:absolute; bottom:calc\(100% \+ 10px\)/);
 assert.match(watch,/setYoutubeSettingsOpen\(false\)/);
 assert.match(watch,/await player\.load\(proxyUrl\)/);
});

test("YouTube documented controls=0 reduces duplicate native controls without removing attribution",()=>{
 const url = new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID, "https://study.pwmax.live", false));
 assert.equal(url.searchParams.get("controls"),"0");
 assert.equal(url.searchParams.get("enablejsapi"),"1");
 assert.equal(url.searchParams.get("autoplay"),"1");
 assert.equal(url.searchParams.get("mute"),"1");
 assert.equal(url.searchParams.get("origin"),"https://study.pwmax.live");
 assert.equal(url.searchParams.get("showinfo"),null);
 assert.equal(url.searchParams.get("modestbranding"),null);
 assert.equal(url.hostname,"www.youtube.com");
 assert.equal(new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID)).searchParams.get("controls"),"1");
 assert.equal(new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID,"",true)).searchParams.get("controls"),"1");
});

test("Turning native YouTube controls on can resume near playback timestamp",()=>{
 const u = new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID+"?t=23s","https://study.pwmax.live",true,91.7));
 assert.equal(u.searchParams.get("controls"),"1");
 assert.equal(u.searchParams.get("start"),"91");
 assert.equal(new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID+"?t=23s","",false,null)).searchParams.get("start"),"23");
 assert.equal(new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID,"",false,-10)).searchParams.get("start"),null);
 assert.equal(new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID,"",false,Infinity)).searchParams.get("start"),null);
});

test("PW MAX exposes official YouTube controls toggle and safe API fallback",()=>{
 assert.match(watch,/youtubeAutoplayEmbedUrl\(videoPayload\?\.data\?\.url, youtubeOrigin, youtubeNativeControls, youtubeResumeSeconds\)/);
 assert.match(watch,/const \[youtubeNativeControls, setYoutubeNativeControls\] = useState\(false\)/);
 assert.match(watch,/setYoutubeResumeSeconds\(Math\.floor\(time\)\)/);
 assert.match(watch,/setYoutubeNativeControls\(value => !value\)/);
 assert.match(watch,/YouTube controls <span>\{youtubeNativeControls \? "On" : "Off"\}/);
 assert.match(watch,/Show native YouTube controls/);
 assert.match(watch,/setYoutubeNativeControls\(true\);/);
 assert.match(watch,/src=\{youtubeIframeSrc\}/);
 assert.match(watch,/\.controls-overlay\.youtube-overlay\.visible \{ display: none; pointer-events: none; background: transparent; \}/);
});

test("YouTube Settings is an anchored popup above the gear, not an expanding row",()=>{
 const gear=watch.indexOf('className="youtube-settings-anchor" ref={youtubeSettingsAnchorRef}');
 const menu=watch.indexOf('id="youtube-settings-popup"');
 const fullscreen=watch.indexOf('onClick={fullscreen}',gear);
 assert.ok(gear>0 && menu>gear && fullscreen>menu);
 assert.match(watch,/aria-expanded=\{youtubeSettingsOpen\} aria-haspopup="true" aria-controls="youtube-settings-popup"/);
 assert.match(watch,/\.youtube-watch-toolbar\.bottom-bar \{ position:relative; z-index:40; overflow:visible; \}/);
 assert.match(watch,/\.youtube-settings-anchor \{ position:relative; display:inline-flex;/);
 assert.match(watch,/position:absolute; bottom:calc\(100% \+ 10px\); top:auto; right:0; left:auto;/);
 assert.match(watch,/max-height:min\(280px, calc\(100dvh - 130px\)\); overflow-y:auto/);
 assert.doesNotMatch(watch,/youtube-settings-expanded/);
 assert.match(watch,/\.youtube-settings-anchor \.youtube-settings-menu\.settings-menu \{ max-height:min\(200px, 36dvh\)/);
});

test("YouTube Settings dismisses with Escape or outside tap and preserves nested quality/speed",()=>{
 assert.match(watch,/youtubeSettingsAnchorRef = useRef<HTMLDivElement \| null>\(null\)/);
 assert.match(watch,/youtubeSettingsAnchorRef\.current\?\.contains\(event\.target as Node\)/);
 assert.match(watch,/event\.key === "Escape"/);
 assert.match(watch,/document\.addEventListener\("pointerdown", handleOutside\)/);
 assert.match(watch,/document\.removeEventListener\("pointerdown", handleOutside\)/);
 assert.match(watch,/document\.addEventListener\("keydown", handleEscape\)/);
 assert.match(watch,/document\.removeEventListener\("keydown", handleEscape\)/);
 assert.match(watch,/setYoutubeSettingsTab\("quality"\)/);
 assert.match(watch,/setYoutubeSettingsTab\("speed"\)/);
 assert.match(watch,/Show native YouTube controls/);
 assert.match(watch,/src=\{youtubeIframeSrc\}/);
 assert.match(watch,/await player\.load\(proxyUrl\)/);
});

test("YT API uses documented embed host and stable existing iframe ID",()=>{
 const src = new URL(youtubeAutoplayEmbedUrl("https://youtu.be/"+ID,"https://study.pwmax.live",false));
 assert.equal(src.hostname,"www.youtube.com");
 assert.equal(src.searchParams.get("enablejsapi"),"1");
 assert.equal(src.searchParams.get("origin"),"https://study.pwmax.live");
 assert.equal(src.searchParams.get("controls"),"0");
 assert.equal(new URL(youtubeEmbedUrl("https://youtu.be/"+ID)).hostname,"www.youtube-nocookie.com");
 assert.match(watch,/id="pwmax-youtube-watch-player"/);
 assert.match(watch,/referrerPolicy="strict-origin-when-cross-origin"/);
 assert.match(watch,/new YT\.Player\(frame\.id, \{/);
 assert.match(watch,/window\.setInterval\(\(\) => \{\s*if \(host\.YT\?\.Player\) finish\(\);/);
 assert.match(watch,/window\.clearInterval\(poll\)/);
});

test("Ready-handshake syncs actual state and falls back safely",()=>{
 assert.match(watch,/const readyWatchdog = window\.setTimeout/);
 assert.match(watch,/playerReady = true;/);
 assert.match(watch,/window\.clearTimeout\(readyWatchdog\)/);
 assert.match(watch,/setYoutubeSoundReady\(true\)/);
 assert.match(watch,/setYoutubeDuration\(duration\)/);
 assert.match(watch,/setYoutubeIsPlaying\(Number\(player\.getPlayerState\?\.\(\)\) === 1\)/);
 assert.match(watch,/setYoutubeNativeControls\(true\)/);
 assert.match(watch,/window\.clearInterval\(progressTimer\)/);
 assert.match(watch,/document\.visibilityState === "visible"/);
});

test("PW MAX buttons require API ready and duplicate bright white track is gone",()=>{
 assert.match(watch,/Connecting player\.\.\./);
 assert.match(watch,/onClick=\{toggleYoutubePlay\}\s*disabled=\{!youtubeSoundReady\}/);
 assert.match(watch,/youtubeSkip\(-10\)\} disabled=\{!youtubeSoundReady\}/);
 assert.match(watch,/youtubeSkip\(10\)\} disabled=\{!youtubeSoundReady\}/);
 assert.match(watch,/onClick=\{toggleYoutubeSound\}\s*disabled=\{!youtubeSoundReady\}/);
 assert.match(watch,/disabled=\{!youtubeSoundReady \|\| youtubeDuration <= 0\}/);
 assert.match(watch,/\.youtube-progress \.progress-bg \{ background:rgba\(122,99,255,\.23\); \}/);
 assert.match(watch,/\.youtube-progress \.progress-buffer \{ background:rgba\(122,99,255,\.46\); \}/);
 assert.match(watch,/\.youtube-progress-pending \.progress-thumb \{ display:none; \}/);
 assert.match(watch,/src=\{youtubeIframeSrc\}/);
 assert.match(watch,/\.controls-overlay\.youtube-overlay\.visible \{ display: none; pointer-events: none; background: transparent; \}/);
});
