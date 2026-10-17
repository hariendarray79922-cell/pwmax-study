import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("recorded aux fetches comments + timeline on first tab open in one HTTP call",()=>{
  assert.match(watch,/recordedAuxLoadedRef/);
  assert.match(watch,/playbackKind !== "recorded"/);
  assert.match(watch,/const recordedAuxVisible = activePanel === "chat" \|\| activePanel === "timeline"/);
  assert.match(watch,/fetch\("\/api\/lecture-aux\?" \+ qs\.toString\(\)/);
  assert.match(watch,/body\.chat/);
  assert.match(watch,/body\.timeline/);
  assert.doesNotMatch(watch,/fetch\(`\/api\/get-timeline\?/);
  assert.doesNotMatch(watch,/fetch\(`\/api\/get-chat\?.*true/);
});

test("live has one ticket-backed WebSocket connection for both feeds",()=>{
  assert.match(watch,/liveAuxVisible = chatLiveMode &&/);
  assert.match(watch,/fetch\("\/api\/lecture-aux-ticket\?" \+ qs\.toString\(\)/);
  assert.match(watch,/new WebSocket\(url\.toString\(\),\[/);
  assert.match(watch,/"pwmax-live-aux-v1","ticket\." \+ ticketData\.ticket/);
  assert.match(watch,/message\.type === "snapshot"/);
  assert.match(watch,/applyLiveSnapshot\(message\)/);
  assert.match(watch,/setChatMessages\(prev =>/);
  assert.match(watch,/applyTimelineData\(payload\.timeline\)/);
  assert.match(watch,/url\.protocol = "wss:"/);
  assert.doesNotMatch(watch,/url\.searchParams\.set\("ticket"/);
});

test("recorded user-initiated older comments still paginate",()=>{
  assert.match(watch,/const loadMoreRecordedComments = async/);
  assert.match(watch,/fetch\(`\/api\/lecture-aux\?/);
  assert.match(watch,/setRecordedChatPage\(nextPage\)/);
});

test("WebSocket failures fall back to one combined HTTP refresh, not two",()=>{
  assert.match(watch,/const startFallback = \(\) =>/);
  assert.match(watch,/fetch\("\/api\/lecture-aux\?" \+ qs\.toString\(\)/);
  assert.match(watch,/const liveAuxVisible/);
});

test("recorded comments pagination and live WS merge author profiles", () => {
  assert.match(watch, /mergeChatProfiles\(body.profiles\)/);
  assert.match(watch, /mergeChatProfiles\(payload.profiles\)/);
  assert.match(watch, /mergeChatProfiles\(json.profiles\)/);
  assert.match(watch, /extractChatRows\(json.chat\)/);
  assert.match(watch, /const auxQs = new URLSearchParams/);
  assert.match(watch, /selectedChatProfile && \(/);
});
