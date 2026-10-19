import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {recordedCommentsHasMore} from "./recorded-comment-pages.mjs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const originalPoll=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");
const livePoll=readFileSync(new URL("./LivePollPanel.tsx",import.meta.url),"utf8");

test("recorded Poll is exactly the working PR #136 baseline",()=>{
  const blob=createHash("sha1").update("blob "+Buffer.byteLength(originalPoll)+String.fromCharCode(0)).update(originalPoll).digest("hex");
  assert.equal(blob,"8eca18dc00019cc53143c909aad7e0b241173bb4");
});

test("recorded Watch routes to original Poll; only Live gets new Poll component",()=>{
  assert.match(watch,/playbackKind === "live" \? LivePollPanel : LecturePollPanel/);
  assert.doesNotMatch(watch,/const PollView[^;]*chatLiveMode \? LivePollPanel/);
  assert.match(originalPoll,/recordedPollOpenIntent\(p, answers\[p.id\]\)/);
  assert.match(originalPoll,/recordedPollOutcome\(active, saved, currentTime\)/);
  assert.match(originalPoll,/recordedPollWallClock\(active, pollStartedAt\[active.id\], wallNow\)/);
  assert.match(livePoll,/View class leaderboard even without answering/);
});

test("recorded Load More remains clickable even for cursor-less partial results",()=>{
  assert.match(watch,/const loadMoreRecordedComments = async \(\) => \{/);
  assert.match(watch,/onClick=\{loadMoreRecordedComments\}/);
  assert.match(watch,/feed:"comments"/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/mergeRecordedCommentPages\(prev,result.messages,900\)/);
  assert.equal(recordedCommentsHasMore({paginate:{totalCount:0,limit:20}},
    Array.from({length:20},(_,i)=>({message:"comment-"+i})),20),true);
  assert.equal(recordedCommentsHasMore({paginate:{totalCount:0,limit:20}},
    [{message:"partial final page"}],21),false);
  assert.equal(recordedCommentsHasMore({paginate:{hasMore:false}},
    [{message:"last comment"}],1),false);
});
