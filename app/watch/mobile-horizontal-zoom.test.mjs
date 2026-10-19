import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch = readFileSync(new URL("./page.tsx",import.meta.url), "utf8");

test("mobile Zoom toggles horizontal wide view without invoking portrait fullscreen",()=>{
  const start=watch.indexOf("  const zoomOrLandscape = async () => {");
  const end=watch.indexOf("  const handleBackBtn = () => {",start);
  assert.ok(start>=0 && end>start);
  const handler=watch.slice(start,end);
  assert.match(handler,/window\.matchMedia\("\(max-width: 900px\)"\)\.matches/);
  assert.match(handler,/setActivePanel\("none"\)/);
  assert.match(handler,/setMobileWideZoom\(previous => !previous\)/);
  const mobileBranch = handler.slice(handler.indexOf("if (mobile) {"),handler.indexOf("    // Desktop:"));
  assert.doesNotMatch(mobileBranch,/await fullscreen\(|requestFullscreen\(|screen\.orientation\.lock/);
  assert.match(handler,/await fullscreen\(\)/);
});

test("portrait phone uses its LONG dimension for WIDTH, never grows video vertically",()=>{
  assert.match(watch,/@media \(max-width: 900px\) and \(orientation: portrait\) \{/);
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \{\s*width:100dvh !important;height:100dvw !important;/);
  assert.match(watch,/transform:rotate\(90deg\) translateY\(-100%\)/);
  assert.match(watch,/transform-origin:top left/);
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \.video-area \{\s*width:100% !important;height:100% !important;/);
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \.video-element \{\s*width:100%;height:100%;object-fit:contain;transform:none;/);
});

test("landscape phone fills both dimensions and the zoom button has a way out",()=>{
  assert.match(watch,/@media \(max-width: 900px\) and \(orientation: landscape\) \{/);
  assert.match(watch,/\.player-wrapper\.mobile-landscape-wide \{\s*width:100vw !important;height:100dvh !important;\s*transform:none/);
  assert.match(watch,/aria-label=\{mobileWideZoom \? "Exit horizontal wide view" : "Expand video"\}/);
  assert.match(watch,/setMobileWideZoom\(false\);\s*return;\s*}\s*if \(document\.fullscreenElement/);
  assert.match(watch,/if \(event\.key === "Escape"\) setMobileWideZoom\(false\)/);
});

test("one non-YouTube expand button handles mobile landscape and desktop fullscreen",()=>{
  assert.match(watch,/const fullscreen = async \(\) => \{/);
  assert.match(watch,/screen\.orientation\.lock\("landscape"\)/);
  const right = watch.indexOf('                  <div className="right-controls">');
  const dashToolbar = watch.slice(right,watch.indexOf('{showSettings && !isYoutubeVideo',right));
  assert.ok(right > 0);
  assert.equal((dashToolbar.match(/onClick=\{zoomOrLandscape\}/g)||[]).length,1);
  assert.equal((dashToolbar.match(/onClick=\{fullscreen\}/g)||[]).length,0);
  // Both lecture players have one responsive expand control; no second native button.
  assert.equal((watch.match(/onClick=\{zoomOrLandscape\}/g)||[]).length,2);
  assert.equal((watch.match(/onClick=\{fullscreen\}/g)||[]).length,0);
  assert.equal((watch.match(/data-watch-expand/g)||[]).length >= 2,true);
  assert.doesNotMatch(watch,/setIsZoomed|const \[isZoomed/);
  assert.match(watch,/className=\{`player-wrapper \$\{activePanel !== 'none'/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/container\.scrollTop = container\.scrollHeight/);
});
