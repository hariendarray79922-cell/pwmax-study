import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveChatStorageKey,saveLiveChatCache,loadLiveChatCache } from "./live-chat-cache.mjs";
const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const pollUI=readFileSync(new URL("./LivePollPanel.tsx",import.meta.url),"utf8");

test("live chat stays connected outside the chat sidebar and refreshes promptly",()=>{
  assert.match(watch,/const liveAuxVisible = chatLiveMode && Boolean\(params.parentId && params.childId\)/);
  assert.match(watch,/liveChatSyncInterval\("chat",liveChatRecentBurstRef\.current/);
  assert.match(watch,/liveChatFallbackInterval\(liveAuxPanelRef\.current/);
  assert.match(watch,/scope:isTimeline \? "timeline" : "chat"/);
  assert.match(watch,/message.type === "live-profiles"/);
});
test("lecture-scoped local transcript deduplicates and expires without secrets",()=>{
  const key=liveChatStorageKey("6779345c20fa0756e4a7fd08","6ad0c0609878a4a6170d1a86");
  assert.ok(key);
  const map=new Map();
  const storage={getItem:(k)=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
  const rows=[{id:"1",text:"Hello",user:"Learner"},{id:"1",text:"Edited",user:"Learner"},
    {id:"2",text:"Next",user:"Learner"}];
  assert.equal(saveLiveChatCache(storage,key,rows,100_000),true);
  assert.equal(loadLiveChatCache(storage,key,100_001).length,2);
  assert.equal(loadLiveChatCache(storage,key,100_000+7_200_001).length,0);
  assert.doesNotMatch(map.get(key),/authorization|Bearer|token|secret/i);
});
test("live poll uses the same WS and opens automatically without an official vote POST",()=>{
  assert.match(watch,/ws.send\(JSON.stringify\(\{type:"poll"\}\)\)/);
  assert.match(watch,/message.type === "live-poll"/);
  assert.match(watch,/setActivePanel\("polls"\)/);
  assert.match(pollUI,/Live Poll/);
  assert.match(pollUI,/See Leaderboard/);
  assert.match(pollUI,/\{\(liveRankings\?\.length\|\|0\)>0 &&/);
  assert.doesNotMatch(watch,/\/v2\/poll\/.*\/submit/);
});
