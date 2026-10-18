import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("zoom no longer hides side panel in mobile landscape",()=>{
  assert.doesNotMatch(watch,/\.player-wrapper\.mobile-landscape-wide \.side-panel \{\s*display:none/);
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \.side-panel \{\s*display:flex !important/);
  assert.match(watch,/flex:0 0 clamp\(220px, 39%, 320px\) !important/);
  assert.match(watch,/max-width:42% !important/);
  assert.match(watch,/position:relative !important/);
  assert.match(watch,/border-left:1px solid #e9e9ee/);
});

test("selected sidebar is on right, video remains on left without overlap",()=>{
  assert.match(watch,/className=\{`player-wrapper \$\{activePanel !== 'none' \? 'panel-open'/);
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide\.panel-open \.video-area \{[\s\S]*?flex:1 1 0 !important/);
  assert.match(watch,/width:auto !important/);
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \.side-panel \{[\s\S]*?z-index:60/);
  const mobile=watch.slice(watch.indexOf('/* In wide mode the video'),watch.indexOf('@media (max-width: 900px) and (orientation: portrait)'));
  assert.doesNotMatch(mobile,/display:none !important;\s*\/\* panel/);
});

test("time label disappears in zoom, but seekbar and live controls remain",()=>{
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \.time-row-above \.time-display \{\s*display:none !important/);
  assert.match(watch,/className="time-row-above"/);
  assert.match(watch,/className="time-display"/);
  assert.match(watch,/className="progress-container"/);
  assert.match(watch,/go-live-inline/);
  assert.doesNotMatch(watch,/\.player-wrapper\.mobile-landscape-wide \.progress-container \{[^}]*display:none/);
});

test("Chat, Timeline, Poll and Attachments share the panel in wide mode",()=>{
  assert.match(watch,/activePanel === 'chat' \? \(chatLiveMode/);
  assert.match(watch,/activePanel === 'timeline' \? 'Timeline' : 'Attachments'/);
  assert.match(watch,/activePanel === 'polls' \? 'side-panel side-panel-polls'/);
  assert.match(watch,/onClick=\{fetchAttachments\}/);
  assert.match(watch,/setActivePanel\('polls'\)/);
  assert.match(watch,/activePanel !== 'none' && \(/);
});

test("portrait CSS-rotation and single responsive expand button are unchanged",()=>{
  assert.match(watch,/width:100dvh !important;height:100dvw !important/);
  assert.match(watch,/transform:rotate\(90deg\) translateY\(-100%\)/);
  assert.equal((watch.match(/data-watch-expand(?=[\s>])/g)||[]).length,2);
  assert.match(watch,/onClick=\{zoomOrLandscape\}/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
});
