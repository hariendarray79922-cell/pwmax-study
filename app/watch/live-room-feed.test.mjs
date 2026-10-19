import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("WebSocket, ticket, HTTP live fallback all use explicit live room feed",()=>{
  const index=watch.indexOf("const liveAuxVisible = chatLiveMode");
  const effect=watch.slice(index,watch.indexOf("  const liveAuxPanelRef",index)>index?
    watch.indexOf("  const liveAuxPanelRef",index):watch.length);
  assert.ok(index>=0);
  assert.match(watch,/const qs = new URLSearchParams\(\{batchId:params\.parentId,scheduleId:params\.childId,page:"1",feed:"live"\}\)/);
  assert.match(watch,/new URLSearchParams\(qs\)/);
  assert.match(watch,/fetch\("\/api\/lecture-aux-ticket\?" \+ qs\.toString\(\)/);
  assert.match(watch,/url\.searchParams\.set\(key,value\)/);
  assert.match(watch,/fetch\("\/api\/lecture-aux\?" \+ scopedQs\.toString\(\)/);
});

test("recorded comments still use cursor-paginated comments feed, not live conversation",()=>{
  assert.match(watch,/feed:"comments"/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/const chatLiveMode = playbackKind === "live"/);
});

test("live snapshots append unseen messages; badge/profile and queue logic remain",()=>{
  assert.match(watch,/liveChatRecentBurstRef\.current = liveChatSnapshotBurst\(messages,liveChatSeenIdsRef\.current\)/);
  assert.match(watch,/const incoming = messages\.filter\(msg => !existing\.has\(msg\.id\)\)/);
  assert.match(watch,/chatQueueRef\.current =/);
  assert.match(watch,/mergeChatProfiles\(payload\.profiles\)/);
});
