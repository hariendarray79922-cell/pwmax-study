import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compactLiveChatRows, saveLiveChatCache, loadLiveChatCache, liveChatStorageKey } from "./live-chat-cache.mjs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const b="6779345c20fa0756e4a7fd08",s="6ad2188aaf0425687900e36d";

test("live runs one WS with fast chat, background capture, and active poll checks",()=>{
 assert.match(watch,/liveChatSyncInterval\(liveAuxPanelRef\.current/);
 assert.match(watch,/liveChatFallbackInterval\(liveAuxPanelRef\.current/);
 assert.match(watch,/liveChatReconnectDelay\(attempts\)/);
 assert.match(watch,/new WebSocket\(url.toString\(\),\[/);
 assert.match(watch,/ws.send\(JSON.stringify\(\{type:"poll"\}\)\)/);
 assert.match(watch,/now-lastPollAt >= 5_000/);
 assert.match(watch,/saveLiveChatCache\(window.localStorage, liveChatCacheKey, liveChatLatestRef.current\)/);
 assert.match(watch,/if \(!alreadyAnswered && stillVoting\)/);
 assert.match(watch,/Date.now\(\) < startedAt \+ poll.votingDurationSeconds \* 1000/);
 assert.match(watch,/leaderboard:"1"/);
});

test("cache is bounded, lecture-scoped, and retains up to 1000 unique messages",()=>{
 const key=liveChatStorageKey(b,s);
 assert.ok(key.includes(s));
 const rows=Array.from({length:1100},(_,i)=>({id:"id"+i,text:"hello"+i,user:"Student",sortTs:i}));
 assert.equal(compactLiveChatRows(rows).length,1000);
 const values=new Map();
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 assert.equal(saveLiveChatCache(storage,key,rows),true);
 const loaded=loadLiveChatCache(storage,key);
 assert.equal(loaded.length,1000);
 assert.equal(loaded[0].id,"id100");
 assert.equal(loadLiveChatCache(storage,key,Date.now()+3*60*60*1000).length,0);
});
