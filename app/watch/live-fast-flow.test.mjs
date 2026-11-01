import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const cache=readFileSync(new URL("./live-chat-cache.mjs",import.meta.url),"utf8");

test("one live WebSocket continues collecting while both side tabs are closed",()=>{
  assert.match(watch,/liveAuxVisible = chatLiveMode && Boolean\(params.parentId && params.childId\)/);
  assert.match(watch,/new WebSocket\(url.toString\(\),\[/);
  assert.match(watch,/liveChatLatestRef\.current = chatMessages/);
  assert.match(watch,/window\.addEventListener\("pagehide", flush\)/);
  assert.match(watch,/saveLiveChatCache\(window.localStorage, liveChatCacheKey, liveChatLatestRef.current\)/);
  assert.match(watch,/loadLiveChatCache\(window.localStorage, liveChatCacheKey\)/);
  assert.match(cache,/MAX_MESSAGES = 1000/);
});

test("adaptive low-request Live Chat while leaving the live Poll flow unchanged",()=>{
  assert.match(watch,/liveChatSyncInterval\(liveAuxPanelRef\.current,/);
  assert.match(watch,/liveChatFallbackInterval\(liveAuxPanelRef\.current\)/);
  assert.match(watch,/liveChatReconnectDelay\(attempts\)/);
  assert.match(watch,/liveChatSnapshotBurst\(messages,liveChatSeenIdsRef\.current\)/);
  assert.doesNotMatch(watch,/LIVE_CHAT_SYNC_MS = 3_500/);
  assert.match(watch,/now-lastPollAt >= 5_000/);
  assert.match(watch,/lastPollFallback >= 5_000/);
  assert.match(watch,/ws\.send\(JSON\.stringify\(\{type:"poll"\}\)\)/);
  assert.match(watch,/if \(message.type === "live-poll"\)/);
  assert.match(watch,/applyLivePoll\(message.poll,message.checked===true\)/);
  assert.match(watch,/if \(!alreadyAnswered && stillVoting\)/);
  assert.ok(watch.includes("chatLiveMode ? 'Live Chat' : 'Comments'"));
  assert.ok(watch.includes("onClick={goToCurrentChatOrLive}"));
  assert.ok(watch.includes('chatLiveMode ? "LIVE" : "Latest"'));
});

test("public live rankings load on request",()=>{
  assert.match(watch,/if \(playbackKind !== "live" \|\| !params\.parentId \|\| !params\.childId\) return false/);
  assert.match(watch,/leaderboard:\s*"1"/);
  assert.match(watch,/onLiveLeaderboard=\{\(\) =>/);
});

test("latest provider comments are deduplicated before append",()=>{
  assert.match(watch,/new Set\(\[\.\.\.prev,\.\.\.chatQueueRef\.current\]\.map\(msg => msg.id\)\)/);
  assert.match(watch,/messages.filter\(msg => !existing.has\(msg.id\)\)/);
});

test("live leaderboard uses the existing socket with a scoped HTTP fallback",()=>{
  assert.match(watch,/const socket = liveAuxSocketRef\.current/);
  assert.match(watch,/socket\.send\(JSON\.stringify\(\{type:"leaderboard"\}\)\)/);
  assert.match(watch,/message\.type === "live-leaderboard"/);
  assert.match(watch,/liveLeaderboardSocketReplyRef\.current\?\.\(/);
  assert.match(watch,/leaderboard:\s*"1"/);
  assert.match(watch,/6_000/);
  assert.match(watch,/scope !== liveLeaderboardScopeRef\.current/);
});

test("official leaderboard refreshes after poll expiry and while viewing ranks",()=>{
  assert.match(watch,/const liveCurrentPoll = playbackKind === "live" \? lecturePolls\[0\] : null/);
  assert.match(watch,/Date\.now\(\) < liveCurrentPollStarted \+ liveCurrentPollDuration \* 1000/);
  assert.match(watch,/const watchingBoard = activePanel === "polls" && liveLeaderboardLoaded/);
  assert.match(watch,/attempts >= 6/);
  assert.match(watch,/12_000/);
});
