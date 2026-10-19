import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {recordedCommentCursor,recordedCommentsHasMore,mergeRecordedCommentPages} from "./recorded-comment-pages.mjs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const recordedPoll=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");

test("recorded Poll implementation stays byte-exact with successful PR 136",()=>{
  const hash=createHash("sha1").update("blob "+Buffer.byteLength(recordedPoll)+"\x00").update(recordedPoll).digest("hex");
  assert.equal(hash,"8eca18dc00019cc53143c909aad7e0b241173bb4");
  assert.match(watch,/playbackKind === "live" \? LivePollPanel : LecturePollPanel/);
  assert.match(watch,/playbackKind !== 'recorded'/);
});

test("recorded Comments use pre-live PW name, streak, level and image fields",()=>{
  assert.match(watch,/const normalizeChatRows = useCallback\(\(rows: any\[\], source: "recorded" \| "live" = "recorded"\)/);
  assert.match(watch,/source === "live" \? \(c\?\.senderName \|\| c\?\.senderInfo\?\.username\) : ""/);
  assert.match(watch,/source === "live"[\s\S]*?: \(c\?\.badge1 \?\? c\?\.badge\)/);
  assert.match(watch,/source === "live"[\s\S]*?: c\?\.badge2/);
  assert.match(watch,/source === "live" \? c\?\.senderInfo\?\.imageId : undefined/);
  assert.match(watch,/normalizeChatRows\(extractChatRows\(chat\), "live"\)/);
  assert.match(watch,/normalizeChatRows\(rawComments\)\.reverse\(\)/);
});

test("recorded PW Load More appends without a live scroll or replacing messages",()=>{
  assert.match(watch,/page:"1",feed:"comments"/);
  assert.match(watch,/page:String\(nextPage\),feed:"comments"/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/mergeRecordedCommentPages\(prev,result\.messages,900\)/);
  const earlier=[{id:"new",sortTs:2000},{id:"old",sortTs:1000}];
  const incoming=[{id:"earlier",sortTs:500},{id:"old",sortTs:1000}];
  const merged=mergeRecordedCommentPages(earlier,incoming,900);
  assert.deepEqual(merged.map(v=>v.id),["new","old","earlier"]);
  assert.equal(recordedCommentCursor([{_id:"a".repeat(24),createdAt:"2026-10-18T15:00:00Z"},{_id:"b".repeat(24),createdAt:"2026-10-18T14:00:00Z"}]),"b".repeat(24));
  assert.equal(recordedCommentsHasMore({paginate:{totalCount:0,limit:20}},Array.from({length:20},(_,i)=>({_id:String(i)})),20),true);
});

test("recorded poll skip/replay, answers and leaderboard gating remain original",()=>{
  assert.match(recordedPoll,/recordedPollOpenIntent\(p, answers\[p\.id\]\)/);
  assert.match(recordedPoll,/recordedPollRevealReady\(active, currentTime\)/);
  assert.match(recordedPoll,/!canShowLeaderboard \? \(/);
  assert.match(watch,/recordedPollVotingNow/);
  assert.match(watch,/onSkip=\{\(\) => \{[\s\S]*?setSelectedPollId\(null\);[\s\S]*?setActivePanel\('none'\)/);
});
