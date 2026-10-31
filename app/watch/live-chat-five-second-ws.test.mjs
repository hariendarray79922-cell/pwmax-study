import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveChatSyncInterval, liveChatFallbackInterval } from "./live-chat-refresh.mjs";

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("live chat and poll both check every 5 seconds over the same socket", () => {
  for(const n of [0,4,20,100]) {
    assert.equal(liveChatSyncInterval("chat", n), 5000);
    assert.equal(liveChatSyncInterval("none", n), 5000);
  }
  assert.equal(liveChatSyncInterval("timeline", 0), 30000);
  assert.equal(liveChatFallbackInterval("chat"), 5000);
  assert.equal(liveChatFallbackInterval("timeline"), 5000);
  assert.ok(page.includes('new WebSocket(url.toString(),['));
  assert.ok(page.includes('ws.send(JSON.stringify({type:"poll"}))'));
  assert.ok(page.includes('liveChatSyncInterval("chat",liveChatRecentBurstRef.current)'));
  assert.ok(page.includes('scope:includeTimeline ? "all" : "chat"'));
  assert.ok(page.includes('now-lastChatAt < wait'));
});

test("recorded Comments still use cursor pagination", () => {
  assert.ok(page.includes('qs.set("lastSeenId",originalCursor)'));
  assert.ok(page.includes('feed:"comments"'));
});
