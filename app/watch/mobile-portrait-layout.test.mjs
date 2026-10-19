import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("closed portrait Watch keeps video stage at HALF the mobile screen height",()=>{
  const start=watch.indexOf(".player-wrapper:not(.panel-open):not(.mobile-landscape-wide) .video-area:not(.youtube-video-area)");
  assert.ok(start>=0);
  const block=watch.slice(start,watch.indexOf("}",start));
  assert.match(block,/flex:0 0 50dvh/);
  assert.match(block,/height:50dvh !important/);
  assert.match(block,/max-height:50dvh/);
  assert.doesNotMatch(block,/height:100% !important/);
  assert.match(block,/aspect-ratio:auto/);
  assert.match(block,/display:flex/);
  assert.match(block,/align-items:center/);
  assert.match(block,/justify-content:center/);
  assert.match(watch,/\.video-element \{ width: 100%; height: 100%; object-fit:contain; \}/);
});

test("opening Chat Timeline Poll Attachments stacks 16:9 video and scrolling panel",()=>{
  const start=watch.indexOf(".player-wrapper.panel-open:not(.mobile-landscape-wide) .video-area:not(.youtube-video-area)");
  assert.ok(start>=0);
  const block=watch.slice(start,watch.indexOf("}",start));
  assert.match(block,/flex:0 0 auto/);
  assert.match(block,/height:auto !important/);
  assert.match(block,/aspect-ratio:16\/9/);
  assert.match(block,/display:block/);
  assert.match(watch,/\.player-wrapper\.panel-open:not\(\.mobile-landscape-wide\) \.side-panel \{[\s\S]*?min-height:0/);
  assert.match(watch,/activePanel !== 'none' \? 'panel-open'/);
});

test("speed settings fit 320–442 px compact portrait video without clipping",()=>{
  const sel=".player-wrapper.panel-open:not(.mobile-landscape-wide) .settings-menu";
  const start=watch.indexOf(sel);
  assert.ok(start>=0);
  const block=watch.slice(start,watch.indexOf("}",start));
  assert.match(block,/max-height:max\(76px, calc\(100vw \* 9 \/ 16 - 86px\)\)/);
  assert.match(watch,/\.player-wrapper:not\(\.mobile-landscape-wide\) \.settings-menu \{[\s\S]*?bottom:64px/);
  assert.match(watch,/overflow-y:auto/);
  assert.match(watch,/overscroll-behavior:contain/);
  assert.match(watch,/max-height:min\(260px, calc\(50dvh - 84px\)\)/);
  for(const height of [568,640,796,900]){
    const stage=height/2;
    const menu=Math.min(260,stage-84);
    assert.ok(menu+64<=stage,"Closed portrait menu clipped at "+height+"px height");
  }
  for(const width of [320,360,393,442]){
    const stage=width*9/16;
    const menu=Math.max(76,stage-86);
    assert.ok(menu+64<=stage,"Settings menu clipped at "+width+"px");
  }
});

test("mobile-wide rotated landscape and YouTube video keep their dedicated rules",()=>{
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \{\s*width:100dvh !important;height:100dvw !important/);
  assert.match(watch,/transform:rotate\(90deg\) translateY\(-100%\)/);
  assert.match(watch,/\.video-area\.youtube-video-area \{ display:flex; height:max\(390px/);
  assert.match(watch,/\.youtube-watch-toolbar\.bottom-bar \{ padding:6px 6px 10px/);
  assert.match(watch,/data-watch-expand/);
});

test("comments load more & actual PW SVG buttons stay unchanged",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/recordedInitialScrollPendingRef\.current = false/);
  assert.match(watch,/<PwWatchControlIcon name="settings"/);
  assert.match(watch,/<PwWatchControlIcon name="threeDots"/);
});
