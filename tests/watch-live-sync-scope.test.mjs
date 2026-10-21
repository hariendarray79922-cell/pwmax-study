import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");

test("live class WebSocket sync uses existing active-panel ref, not undeclared isTimeline", () => {
  assert.doesNotMatch(watch, /\bisTimeline\b/);
  assert.match(watch, /const liveAuxPanelRef = useRef\(activePanel\)/);
  assert.match(watch, /liveAuxPanelRef\.current = activePanel/);
  assert.match(watch, /scope:liveAuxPanelRef\.current === "timeline" \? "timeline" : "chat"/);
});

test("WebSocket and fallback agree on active timeline/chat scope", () => {
  assert.match(watch, /scopedQs\.set\("scope",liveAuxPanelRef\.current === "timeline" \? "timeline" : "chat"\)/);
  assert.match(watch, /ws\.send\(JSON\.stringify\(\{type:"sync",scope:"all"\}\)\)/);
  assert.match(watch, /let lastPanel = liveAuxPanelRef\.current/);
});
