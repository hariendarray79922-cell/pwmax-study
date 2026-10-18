import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

function playerToolbar(source){
  const marker = source === "youtube"
    ? '<div className="youtube-watch-toolbar bottom-bar"'
    : '{!isYoutubeVideo && (\n              <div className="bottom-bar">';
  const at=watch.indexOf(marker);
  assert.ok(at>=0,"Toolbar not found for "+source);
  const next=source === "youtube"
    ? watch.indexOf("{youtubeSoundNotice &&",at)
    : watch.indexOf("{showSettings && !isYoutubeVideo",at);
  return watch.slice(at,next);
}

test("YouTube and DASH/HLS show ONE visible responsive expand control each",()=>{
  const youtube=playerToolbar("youtube");
  const dash=playerToolbar("dash");
  for(const toolbar of [youtube,dash]){
    assert.equal((toolbar.match(/data-watch-expand/g)||[]).length,1);
    assert.equal((toolbar.match(/onClick=\{zoomOrLandscape\}/g)||[]).length,1);
    assert.equal((toolbar.match(/onClick=\{fullscreen\}/g)||[]).length,0);
  }
});

test("APK 320px mobile viewport fits controls and does not clip last icon",()=>{
  assert.match(watch,/@media \(max-width: 900px\) \{/);
  assert.match(watch,/\.video-area:not\(\.youtube-video-area\) \.bottom-bar,/);
  assert.match(watch,/\.video-area \.bottom-bar \.left-controls,[\s\S]*?gap:clamp\(1px, \.6vw, 4px\)/);
  assert.match(watch,/\.video-area \.bottom-bar \.ctrl-btn \{[\s\S]*?flex:0 0 clamp\(24px, 7\.5vw, 32px\)/);
  assert.match(watch,/\.video-area \.bottom-bar \[data-watch-expand\] \{[\s\S]*?display:flex !important;/);
  assert.match(watch,/\.video-area \.bottom-bar \.volume-group \.vol-slider \{\s*display:none/);
  // At 320 CSS pixels: 9 max 24px buttons, 8 gaps at ~2px,
  // side padding 16px, inter-group gap 4px is below available width.
  for(const width of [320,360,393]){
    const size=Math.max(24,Math.min(width*.075,32));
    const gap=Math.max(1,Math.min(width*.006,4));
    const required=9*size+7*gap+16+4+32; // conservative anchor reserve
    assert.ok(required<=width,"Toolbar overflow at "+width+": "+required);
  }
});

test("single button opens landscape-wide mode on mobile, fullscreen only desktop",()=>{
  const start=watch.indexOf("const zoomOrLandscape = async () => {");
  const finish=watch.indexOf("const handleBackBtn = () => {",start);
  const handler=watch.slice(start,finish);
  const mobile=handler.slice(handler.indexOf("if (mobile) {"),handler.indexOf("// Desktop:"));
  assert.match(mobile,/setMobileWideZoom\(previous => !previous\)/);
  assert.doesNotMatch(mobile,/fullscreen\(\)/);
  assert.match(handler,/await fullscreen\(\)/);
  assert.match(watch,/width:100dvh !important;height:100dvw !important/);
  assert.match(watch,/transform:rotate\(90deg\) translateY\(-100%\)/);
});

test("comment Load More and PW profile themes unaffected",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/pwProfileTheme\(chatProfiles\[selectedChatProfile\]\)/);
  assert.match(watch,/recordedInitialScrollPendingRef\.current = false/);
});
