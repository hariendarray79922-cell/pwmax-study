import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {liveChatErrorMessage} from "./live-chat-refresh.mjs";
import {safeLiveReactionItems,PW_LIVE_REACTION_FALLBACK} from "./live-poll-reactions.mjs";
const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("Live Chat error messages stay safe and actionable",()=>{
  assert.match(liveChatErrorMessage("LIVE_ROOM_UNAVAILABLE"),/room not found/i);
  assert.match(liveChatErrorMessage("LIVE_CREDENTIAL_UNAVAILABLE"),/authorized PW session/i);
  assert.match(liveChatErrorMessage("LIVE_PROVIDER_DENIED"),/denied/i);
  assert.doesNotMatch(liveChatErrorMessage("Bearer PRIVATE_SECRET"),/PRIVATE_SECRET/);
});

test("Live Chat receives same socket but falls back after upstream failures",()=>{
  assert.match(watch,/connectLiveChatSocket\(qs,ticket\)/);
  assert.match(watch,/ws\.send\(JSON\.stringify\(\{type:"sync",scope:"all"\}\)\)/);
  assert.match(watch,/failedLiveSnapshots\+\+/);
  assert.match(watch,/if \(failedLiveSnapshots >= 2\)/);
  assert.match(watch,/startFallback\(\);\s*ws\.close\(4002/);
  assert.match(watch,/if \(body\?\.liveChatErrorCode\)/);
  assert.match(watch,/liveChatErrorMessage\(payload\.liveChatErrorCode\)/);
  assert.match(watch,/startFallback\(\);\s*queueReconnect\(\);/);
});

test("Live Reaction emoji catalogue has working local fallback",()=>{
  assert.ok(PW_LIVE_REACTION_FALLBACK.length>=6);
  assert.ok(safeLiveReactionItems(null).length>=6);
  assert.ok(safeLiveReactionItems([]).length>=6);
  assert.ok(safeLiveReactionItems([{key:"test",label:"🔥"}]).some(x=>x.label==="🔥"));
  assert.match(watch,/setLiveReactionCounts\(prev => \(\{/);
  assert.match(watch,/setReactionPops\(prev => \[\.\.\.prev, pop\]/);
  assert.match(watch,/<LiveChatControls/);\n  assert.match(watch,/onReact=\{sendLocalReaction\}/);
  assert.doesNotMatch(watch,/\/api\/live-reactions\/send/);
});
