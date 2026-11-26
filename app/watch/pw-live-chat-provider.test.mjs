import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("PW LIVE_CLASS feed honors explicit live route when Shaka live flag is late",()=>{
  assert.match(watch,/const chatLiveMode = playbackKind === "live" \|\|/);
  assert.match(watch,/\(playbackKind !== "recorded" && isLiveStream\)/);
  assert.match(watch,/const liveAuxVisible = chatLiveMode && Boolean\(params\.parentId && params\.childId\)/);
  assert.match(watch,/connectLiveChatSocket\(qs,ticket\)/);
  assert.match(watch,/ws\.send\(JSON\.stringify\(\{type:"sync",scope:"all"\}\)\)/);
  assert.match(watch,/liveChatSyncInterval\(liveAuxPanelRef\.current,/);
  assert.match(watch,/startFallback\(\)/);
});

test("PW actual live conversation fields show senderName, user ID, streak and level",()=>{
  assert.match(watch,/c\?\.senderName \|\| c\?\.senderInfo\?\.username/);
  assert.match(watch,/c\?\.senderInfo\?\.strk \?\? c\?\.badge1/);
  assert.match(watch,/c\?\.senderInfo\?\.clvl \?\? c\?\.badge2/);
  assert.match(watch,/c\?\.senderInfo\?\._id \|\| c\?\.sender \|\| ""/);
  assert.match(watch,/c\?\.senderInfo\?\.imageId \?\? c\?\.avatar/);
  assert.match(watch,/c\?\.message \|\| c\?\.text \|\| c\?\.comment/);
  assert.match(watch,/id: explicitId \|\| stableChatFallbackId/);
});
test("live Poll is fetched from backend, auto-opens and never fabricates voting answers",()=>{
  assert.match(watch,/const applyLivePoll = useCallback/);
  assert.match(watch,/ws\.send\(JSON\.stringify\(\{type:"poll"\}\)\)/);
  assert.match(watch,/fetch\("\/api\/live-poll\?" \+ qs\.toString\(\)/);
  assert.match(watch,/if \(!alreadyAnswered && stillVoting\)/);
  assert.match(watch,/setSelectedPollId\(poll\.id\)/);
  assert.match(watch,/setActivePanel\("polls"\)/);
});
test("recorded comments pagination and badge presentation remain intact",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/chatProfiles\[msg\.userId \|\| ""\]\?\.streak \?\? msg\.badge1/);
  assert.match(watch,/chatProfiles\[msg\.userId \|\| ""\]\?\.level \?\? msg\.badge2/);
  assert.match(watch,/setHasMoreRecordedComments/);
});
