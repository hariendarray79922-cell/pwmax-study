import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch = readFileSync(new URL("./page.tsx",import.meta.url), "utf8");

test("mobile Zoom toggles horizontal wide view without invoking portrait fullscreen",()=>{
  const start=watch.indexOf("  const zoomOrLandscape = () => {");
  const end=watch.indexOf("  const handleBackBtn = () => {",start);
  assert.ok(start>=0 && end>start);
  const handler=watch.slice(start,end);
  assert.match(handler,/window\.matchMedia\("\(max-width: 900px\)"\)\.matches/);
  assert.match(handler,/setActivePanel\("none"\)/);
  assert.match(handler,/setMobileWideZoom\(previous => !previous\)/);
  assert.match(handler,/setIsZoomed\(previous => !previous\)/);
  assert.doesNotMatch(handler,/await fullscreen\(|requestFullscreen\(|screen\.orientation\.lock/);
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
  assert.match(watch,/aria-pressed=\{mobileWideZoom \|\| isZoomed\}/);
  assert.match(watch,/setMobileWideZoom\(false\);\s*return;\s*}\s*if \(document\.fullscreenElement/);
  assert.match(watch,/if \(event\.key === "Escape"\) setMobileWideZoom\(false\)/);
});

test("native fullscreen remains a separate button, live video/comments code untouched",()=>{
  assert.match(watch,/const fullscreen = async \(\) => \{/);
  assert.match(watch,/screen\.orientation\.lock\("landscape"\)/);
  assert.match(watch,/onClick=\{fullscreen\}/);
  assert.match(watch,/onClick=\{zoomOrLandscape\}/);
  assert.match(watch,/className=\{`player-wrapper \$\{activePanel !== 'none'/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/container\.scrollTop = 0/);
});
