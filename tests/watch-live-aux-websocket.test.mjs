import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");

test("live watch uses a single authenticated WebSocket", () => {
  assert.match(source, /new WebSocket\(target\.toString\(\)\)/);
  assert.match(source, /\/api\/watch-events-ticket\?/);
  assert.match(source, /window\.dispatchEvent\(new CustomEvent\('pwmax:live-aux'/);
});

test("chat and timeline consume pushed events without browser refresh timers", () => {
  assert.match(source, /message\?\.type === 'timeline'\) applyTimeline\(message\.payload\)/);
  assert.match(source, /message\?\.type === 'chat'\) applyChat\(message\.payload, true\)/);
  assert.doesNotMatch(source, /LIVE_AUX_POLL_MS|fetchChatPage\(1, true\)/);
  const timeline = source.slice(source.indexOf("const applyTimeline"), source.indexOf("const onLiveAux", source.indexOf("const applyTimeline")));
  assert.doesNotMatch(timeline, /setInterval/);
});

test("recorded comment history still fetches on demand", () => {
  assert.match(source, /const fetchRecordedChat = async/);
  assert.match(source, /const loadMoreRecordedComments = async/);
});
