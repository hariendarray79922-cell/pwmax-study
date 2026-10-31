import test from "node:test";
import assert from "node:assert/strict";
import {
  liveChatSyncInterval, liveChatFallbackInterval, liveChatReconnectDelay,
  liveChatSnapshotBurst
} from "./live-chat-refresh.mjs";
import {readFileSync} from "node:fs";
const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("live chat follows the same five-second cadence as live polls, including when closed",()=>{
  assert.equal(liveChatSyncInterval("chat",25),5000);
  assert.equal(liveChatSyncInterval("chat",6),5000);
  assert.equal(liveChatSyncInterval("chat",0),5000);
  assert.equal(liveChatSyncInterval("timeline",99),30000);
  assert.equal(liveChatSyncInterval("none",99),5000);
  assert.equal(liveChatFallbackInterval("chat"),5000);
  assert.equal(liveChatFallbackInterval("timeline"),5000);
  assert.equal(liveChatFallbackInterval("none"),5000);
});
test("socket reconnection continues throughout class rather than stopping after three failures",()=>{
  assert.equal(liveChatReconnectDelay(0),4000);
  assert.equal(liveChatReconnectDelay(1),8000);
  assert.equal(liveChatReconnectDelay(2),12000);
  assert.equal(liveChatReconnectDelay(3),30000);
  assert.equal(liveChatReconnectDelay(4),60000);
  assert.equal(liveChatReconnectDelay(5),120000);
  assert.equal(liveChatReconnectDelay(500),120000);
  assert.match(watch,/const queueReconnect = \(\) => \{/);
  assert.match(watch,/if \(attempts >= 3\) startFallback\(\)/);
  assert.equal((watch.match(/queueReconnect\(\);/g)||[]).length,3);
});
test("only stable message IDs count burst activity, and local IDs remain bounded",()=>{
  const ids=new Set();
  const rows=(start,n)=>Array.from({length:n},(_,i)=>({id:"id-"+(start+i),text:"private message"}));
  assert.equal(liveChatSnapshotBurst(rows(0,50),ids),0); // baseline
  assert.equal(liveChatSnapshotBurst(rows(0,50),ids),0);
  assert.equal(liveChatSnapshotBurst([...rows(25,25),...rows(50,15)],ids),15);
  for(let start=65;start<1000;start+=40)liveChatSnapshotBurst(rows(start,40),ids);
  assert.ok(ids.size<=750);
  assert.equal(liveChatSnapshotBurst([],ids),0);
});
test("live socket remains while closed; only active channel changes; hidden tab stops polling",()=>{
  assert.match(watch,/liveAuxVisible = chatLiveMode && Boolean\(params.parentId && params.childId\)/);
  assert.match(watch,/const liveAuxPanelRef = useRef\(activePanel\)/);
  assert.match(watch,/const wait = liveChatSyncInterval\("chat",liveChatRecentBurstRef\.current\)/);
  assert.match(watch,/if \(lastPanel !== liveAuxPanelRef\.current\) \{/);
  assert.match(watch,/if \(lastPanel === "timeline"\) lastTimelineAt = 0;/);
  assert.match(watch,/now-lastChatAt < wait/);
  assert.match(watch,/scope:includeTimeline \? "all" : "chat"/);
  assert.match(watch,/document\.visibilityState !== "visible"/);
  assert.match(watch,/now-lastSnapshotAt > Math\.max\(90_000,wait\*3\)/);
  assert.match(watch,/new WebSocket\(url\.toString\(\),\[/);
  assert.match(watch,/lastSnapshotAt = Date\.now\(\)/);
});
test("recorded comments and live-poll code remain untouched",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/feed:"comments"/);
  assert.match(watch,/ws\.send\(JSON\.stringify\(\{type:"poll"\}\)\)/);
  assert.match(watch,/runPollFallback/);
  assert.match(watch,/applyLivePoll\(message\.poll,message\.checked===true\)/);
  assert.match(watch,/chatLiveMode \? 'Live Chat' : 'Comments'/);
});
