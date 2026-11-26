import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("recorded lecture entry fetches comments, timeline, polls and ranks with one HTTP GET",()=>{
  assert.match(watch,/recordedAuxLoadedRef/);
  assert.match(watch,/const recordedAuxVisible = playbackKind === "recorded" &&/);
  assert.match(watch,/fetch\("\/api\/lecture-aux\?" \+ qs\.toString\(\)/);
  assert.match(watch,/body\.chat/);
  assert.match(watch,/body\.timeline/);
  assert.match(watch,/body\.pollsLoaded === true && Array\.isArray\(body\.polls\)/);
  assert.match(watch,/setLecturePolls\(body\.polls\)/);
  assert.match(watch,/setLecturePollsDiagnostic/);
  assert.doesNotMatch(watch,/fetch\(['"]\/api\/lecture-polls\?/);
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

test("PW original comment rows show real author avatars, relative timestamps and provider likes",()=>{
  assert.match(watch, /pw-original-comment/);
  assert.match(watch, /className="pw-comment-row"/);
  assert.match(watch, /formatChatRelativeTime\(msg\.time\)/);
  assert.match(watch, /className="pw-comment-likes"/);
  assert.match(watch, /likes: likes !== null && Number\.isSafeInteger\(likes\)/);
  assert.match(watch, /className="pw-chat-top-three"/);
  assert.match(watch, /className="pw-chat-real-badge"/);
  assert.match(watch, /userId: s\(c\?\.userId\?\._id/);
});
test("PW author profile popup uses per-comment userId and actual optional XP",()=>{
  assert.match(watch, /const \[selectedChatProfile, setSelectedChatProfile\]/);
  assert.match(watch, /onClick=\{\(\) => setSelectedChatProfile\(msg\.userId \|\| null\)\}/);
  assert.match(watch, /selectedChatProfile && \(/);
  assert.match(watch, /PW Total XP/);
  assert.match(watch, /chatProfiles\[selectedChatProfile\]\.xp\?\.toLocaleString\(\)/);
  assert.match(watch, /className="pw-chat-profile-stats"/);
  assert.match(watch, /className="pw-chat-profile-cover"/);
  assert.match(watch, /className="pw-chat-profile-close"/);
});
test("new recorded pagination and live WS chat merge profile metadata without extra browser calls",()=>{
  assert.match(watch, /mergeChatProfiles\(body\.profiles\)/);
  assert.match(watch, /mergeChatProfiles\(payload\.profiles\)/);
  assert.match(watch, /mergeChatProfiles\(json\.profiles\)/);
  assert.match(watch, /fetch\(`\/api\/lecture-aux\?\$\{auxQs\.toString\(\)\}`/);
  assert.doesNotMatch(watch, /fetch\(`\/api\/student-engagement-core/);
});

test("live comment updates use faster scoped WS sync while timelines remain 30s",()=>{
  assert.match(watch, /const LIVE_CHAT_SYNC_MS = 6_000/);
  assert.match(watch, /const LIVE_CHAT_FALLBACK_MS = 15_000/);
  assert.match(watch, /ws.send\(JSON.stringify\(\{type:"sync",scope:"all"\}\)\)/);
  assert.match(watch, /const isChat = liveAuxPanelRef.current === "chat"/);
  assert.match(watch, /const wait = isChat \? LIVE_CHAT_SYNC_MS : LIVE_AUX_POLL_MS/);
  assert.match(watch, /scope:isChat \? "chat" : "timeline"/);
  assert.match(watch, /scopedQs.set\("scope",liveAuxPanelRef.current === "chat" \? "chat" : "timeline"\)/);
  assert.match(watch, /const liveAuxPanelRef = useRef\(activePanel\)/);
});

test("live bursts display together without 75ms delay for every message",()=>{
  assert.match(watch, /chatQueueRef.current.splice\(0, chatLiveMode \? 120 : 1\)/);
  assert.match(watch, /const ids = new Set\(prev.map\(row => row.id\)\)/);
  assert.match(watch, /return fresh.length \? \[\.\.\.prev, \.\.\.fresh\].slice\(-500\) : prev/);
  assert.match(watch, /chatStickToBottomRef.current/);
  assert.match(watch, /setUnreadChatCount\(n => Math.min\(99, n \+ incoming.length\)\)/);
});

test("stalled live socket refreshes ticket then falls back without frozen chat",()=>{
  assert.match(watch, /if \(now-lastSnapshotAt > 25_000\)/);
  assert.match(watch, /ws.close\(4001, "Live feed timeout"\)/);
  assert.match(watch, /if \(attempts < 3\) retryTimer=setTimeout/);
  assert.match(watch, /else startFallback\(\)/);
  assert.match(watch, /if \(message.success\) \{/);
  assert.match(watch, /lastSnapshotAt = Date.now\(\)/);
});
