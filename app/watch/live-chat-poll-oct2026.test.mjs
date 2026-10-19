import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compactLiveChatRows,saveLiveChatCache,loadLiveChatCache,liveChatStorageKey } from "./live-chat-cache.mjs";
import { livePollMissDecision } from "./live-poll-reactions.mjs";

const page=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const panel=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");

test("live chat keeps 1000 unique rows locally and respects lecture scope",()=>{
  const rows=Array.from({length:1100},(_,i)=>({id:"chat-"+i,user:"User",text:"hello-"+i,sortTs:i}));
  const compact=compactLiveChatRows(rows);
  assert.equal(compact.length,1000);
  assert.equal(compact[0].id,"chat-100");
  const store=new Map();
  const storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
  const key=liveChatStorageKey("6779345c20fa0756e4a7fd08","6ad0c0609878a4a6170d1a86");
  assert.ok(saveLiveChatCache(storage,key,rows,50000));
  assert.equal(loadLiveChatCache(storage,key,51000).length,1000);
});

test("one socket continues for live chat, while UI reveals bursts gradually",()=>{
  assert.match(page,/new WebSocket\(url.toString\(\),\[/);
  assert.match(page,/chatLiveMode \? 16 : 1/);
  assert.match(page,/chatLiveMode \? 90 : 350/);
  assert.match(page,/incoming\.slice\(60\)/);
  assert.match(page,/slice\(-1000\)/);
});

test("live poll auto-opens, turns icon blue, and never reopens closed ID",()=>{
  assert.match(page,/setActivePanel\("polls"\)/);
  assert.match(page,/closedLivePollsRef\.current\.has\(source\.id\)/);
  assert.match(page,/closedLivePollsRef\.current\.add\(lastLivePollIdRef\.current\)/);
  assert.match(page,/playbackKind === 'live' && lecturePolls\.length > 0/);
  assert.deepEqual(livePollMissDecision(1,true,false),{misses:2,clear:true});
});

test("live official leaderboard accessible before answering",()=>{
  assert.match(panel,/title="View class leaderboard even without answering"/);
  assert.match(panel,/\{\(liveRankings\?\.length\|\|0\)>0 &&/);
  assert.doesNotMatch(panel,/disabled=\{!submitted\}/);
  assert.match(page,/if\(playbackKind!=="live" \|\| !params.parentId \|\| !params.childId\)return/);
});

test("official correct or wrong feedback is gated on result publication",()=>{
  assert.match(panel,/const isPublished = poll\?\.isResultGenerated === true/);
  assert.match(panel,/hasOfficialAnswer && submitted/);
  assert.match(panel,/Correct answer/);
  assert.match(panel,/Incorrect answer/);
  assert.match(panel,/Answer saved on this device \(not sent to PW\)/);
  assert.match(panel,/poll\.type === "THUMBS"/);
  assert.match(panel,/String.fromCharCode\(65\+index\)/);
});
