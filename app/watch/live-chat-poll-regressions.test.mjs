import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {livePollOutcome} from "./live-poll-answer.mjs";
import {recordedCommentsHasMore} from "./recorded-comment-pages.mjs";
const page=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const poll=readFileSync(new URL("./LivePollPanel.tsx",import.meta.url),"utf8");
const recordedPoll=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");

test("real PW result grades single, multiple, numeric, thumbs and remains pending without result",()=>{
 const mk=(type,correctOptionIds=[],correctNumericAnswer=null)=>({
   type,correctOptionIds,correctNumericAnswer,isResultGenerated:true});
 assert.equal(livePollOutcome(mk("SINGLE",[2]),{choices:[2]}),"correct");
 assert.equal(livePollOutcome(mk("SINGLE",[2]),{choices:[1]}),"wrong");
 assert.equal(livePollOutcome(mk("MULTIPLE",[1,2]),{choices:[2,1]}),"correct");
 assert.equal(livePollOutcome(mk("MULTIPLE",[1,2]),{choices:[1]}),"wrong");
 assert.equal(livePollOutcome(mk("INTEGER",[],"-3"),{numericAnswer:"-3"}),"correct");
 assert.equal(livePollOutcome(mk("NUMERICAL",[],"2.50"),{numericAnswer:"2.5"}),"correct");
 assert.equal(livePollOutcome(mk("NUMERICAL",[],"2.50"),{numericAnswer:"3"}),"wrong");
 assert.equal(livePollOutcome(mk("THUMBS"),{choices:[1]}),"voted");
 assert.equal(livePollOutcome({type:"SINGLE",correctOptionIds:[2],isResultGenerated:false},{choices:[1]}),"pending");
 assert.equal(livePollOutcome(mk("SINGLE",[]),{choices:[1]}),"pending");
});
test("poll countdown reaches 0.0, one submit, live ranks open to anyone, then clears",()=>{
 assert.match(poll,/Math\.max\(0,Number\(clock\.remaining\)\|\|0\)\.toFixed\(1\)/);
 assert.match(poll,/Submit \{numeric \? "1"/);
 assert.match(poll,/livePollOutcome\(poll,saved\)/);
 assert.match(poll,/pw-live-poll-outcome-/);
 assert.match(poll,/onClick=\{onLiveLeaderboard\}>See Leaderboard/);
 assert.doesNotMatch(poll,/disabled=\{!submitted\}/);
 assert.match(page,/closedLivePollsRef\.current\.add\(lastLivePollIdRef\.current\)/);
 assert.match(page,/setLecturePolls\(prev => prev\.length \? \[\] : prev\)/);
 assert.match(page,/ws\.send\(JSON\.stringify\(\{type:"poll"\}\)\)/);
});
test("live chat uses single socket and 1000-row progressive queue",()=>{
 assert.match(page,/connectLiveChatSocket\(qs,ticket\)/);
 assert.match(page,/const incoming = messages\.filter\(msg => !existing\.has\(msg\.id\)\)\.slice\(-1000\)/);
 assert.match(page,/chatQueueRef\.current = incoming\.slice\(100\)/);
 assert.match(page,/type:"sync",scope:liveAuxPanelRef\.current === "timeline" \? "timeline" : "chat"/);
});
test("recorded repeated page permits retry, nonempty short pages don't hide Load More",()=>{
 assert.match(page,/Comments page repeated\. Tap Load More to retry/);
 assert.match(page,/if \(!result\.rows\.length\) \{/);
 assert.equal(recordedCommentsHasMore({paginate:{totalCount:0,limit:20}},[{_id:"one"}],80),true);
 assert.equal(recordedCommentsHasMore({paginate:{totalCount:0,limit:20}},[],80),false);
 assert.match(page,/qs\.set\("lastSeenId",originalCursor\)/);
});
test("recorded unanswered timeout restores correct answer when available",()=>{
 assert.match(recordedPoll,/clock\.ended && !submitted/);
 assert.match(recordedPoll,/Correct Answer: \{active\.correctNumericAnswer\}/);
 assert.match(recordedPoll,/Correct Answer: \{active\.correctOptionIds\.map/);
});
