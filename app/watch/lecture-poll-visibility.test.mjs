import test from "node:test";
import assert from "node:assert/strict";
import { recordedPollClock, recordedPollOutcome, recordedPollRevealReady, recordedPollLeaderboardEligible, recordedPollRankingEligible } from "./lecture-poll-visibility.mjs";

const poll = {
  startSeconds: 100, votingDurationSeconds: 15, stopSeconds: 115,
  resultSeconds: 120, correctOptionIds: [2], options: [{id:1,label:"A"},{id:2,label:"B"}]
};
const answer = {choices:[1],responseSeconds:6};

test("submitted answers do not reveal correct/wrong before the video result event", () => {
  assert.equal(recordedPollRevealReady(poll, 119), false);
  assert.equal(recordedPollOutcome(poll, answer, 106), "pending");
  assert.equal(recordedPollOutcome(poll, answer, 119.9), "pending");
  assert.equal(recordedPollOutcome(poll, answer, 120), "wrong");
  assert.equal(recordedPollOutcome(poll, {choices:[2]}, 120), "correct");
});

test("unknown result stays saved/pending rather than revealing from hidden correct IDs", () => {
  assert.equal(recordedPollOutcome({...poll,resultSeconds:null},answer,10_000), "pending");
  assert.equal(recordedPollOutcome({...poll,correctOptionIds:[]},answer,120), "pending");
  assert.equal(recordedPollOutcome(poll, undefined, 120), "unanswered");
});

test("multi-select answers compare as sets regardless of order", () => {
  const multi={...poll,correctOptionIds:[2,4]};
  assert.equal(recordedPollOutcome(multi,{choices:[4,2]},120),"correct");
  assert.equal(recordedPollOutcome(multi,{choices:[4]},120),"wrong");
});

test("voting only opens inside the provider's recorded window", () => {
  assert.equal(recordedPollClock(poll,99.5).open,false);
  assert.equal(recordedPollClock(poll,100).open,true);
  assert.equal(recordedPollClock(poll,114.5).remaining,1);
  assert.equal(recordedPollClock(poll,115).open,false);
  assert.equal(recordedPollClock(poll,117).open,false);
});

test("early provider STOP closes voting even before nominal expiry", () => {
  const early={...poll,stopSeconds:106};
  assert.equal(recordedPollClock(early,105).open,true);
  assert.equal(recordedPollClock(early,106).open,false);
  assert.equal(recordedPollClock(early,108).remaining,0);
});

test("countdown follows video playback and clamps unsafe values", () => {
  const earlier=recordedPollClock(poll,100);
  const later=recordedPollClock(poll,109);
  assert.equal(earlier.remaining,15);
  assert.equal(later.remaining,6);
  assert.equal(recordedPollClock(poll,110).remaining,5);
  assert.equal(recordedPollClock(poll,1000).progress,100);
  assert.equal(recordedPollClock({...poll,votingDurationSeconds:0},105).open,false);
});

test("skip or timeout cannot unlock leaderboard, even after provider result appears", () => {
  const ended = 999;
  assert.equal(recordedPollLeaderboardEligible(poll, undefined, ended), false);
  assert.equal(recordedPollLeaderboardEligible(poll, {choices:[]}, ended), false);
  assert.equal(recordedPollLeaderboardEligible(poll, {choices:[2]}, 119.99), false);
  assert.equal(recordedPollLeaderboardEligible(poll, {choices:[2]}, 120), true);
  assert.equal(recordedPollLeaderboardEligible({...poll,resultSeconds:null},{choices:[2]}, ended), false);
});

test("each poll requires its own submitted answer", () => {
  const differentPoll={...poll,id:"other"};
  const answers={first:{choices:[1]}};
  assert.equal(recordedPollLeaderboardEligible(differentPoll,answers[differentPoll.id],120),false);
  assert.equal(recordedPollLeaderboardEligible(poll,answers.first,120),true);
});

test("integer answers are graded only on provider result reveal", () => {
  const integer={...poll,type:"INTEGER",correctOptionIds:[],
    correctNumericAnswer:"-2",resultSeconds:120};
  const answer={choices:[],numericAnswer:"-2"};
  assert.equal(recordedPollOutcome(integer,answer,115),"pending");
  assert.equal(recordedPollLeaderboardEligible(integer,answer,115),false);
  assert.equal(recordedPollOutcome(integer,answer,120),"correct");
  assert.equal(recordedPollLeaderboardEligible(integer,answer,120),true);
  assert.equal(recordedPollOutcome(integer,{choices:[],numericAnswer:"4"},120),"wrong");
  assert.equal(recordedPollOutcome(integer,undefined,120),"unanswered");
  assert.equal(recordedPollLeaderboardEligible(integer,undefined,120),false);
});

test("numerical decimal attempts are answer-gated and reveal-synced", () => {
  const numerical={...poll,type:"NUMERICAL",correctNumericAnswer:"2.75"};
  const answer={choices:[],numericAnswer:"2.75"};
  assert.equal(recordedPollOutcome(numerical,answer,119),"pending");
  assert.equal(recordedPollLeaderboardEligible(numerical,answer,119),false);
  assert.equal(recordedPollOutcome(numerical,answer,120),"correct");
  assert.equal(recordedPollLeaderboardEligible(numerical,answer,120),true);
  assert.equal(recordedPollOutcome(numerical,{choices:[],numericAnswer:"2.7"},120),"wrong");
});

test("thumb vote is an ungraded attempt; skip and pre-result cannot show percentages", () => {
  const vote={...poll,type:"THUMBS",correctOptionIds:[1],resultSeconds:120};
  assert.equal(recordedPollOutcome(vote,undefined,130),"unanswered");
  assert.equal(recordedPollLeaderboardEligible(vote,undefined,130),false);
  assert.equal(recordedPollOutcome(vote,{choices:[1]},119),"pending");
  assert.equal(recordedPollLeaderboardEligible(vote,{choices:[1]},119),false);
  assert.equal(recordedPollOutcome(vote,{choices:[2]},130),"voted");
  assert.equal(recordedPollLeaderboardEligible(vote,{choices:[2]},130),true);
});

test("two-hour saved answers stop unlocking rankings after expiration", () => {
  const poll = {
    startSeconds:100,resultSeconds:120,type:"INTEGER",correctNumericAnswer:"3"
  };
  const saved = {numericAnswer:"3",choices:[],responseSeconds:4,expiresAt:Date.now()+10_000};
  assert.equal(recordedPollLeaderboardEligible(poll,saved,119),false);
  assert.equal(recordedPollLeaderboardEligible(poll,saved,120),true);
  assert.equal(recordedPollLeaderboardEligible(poll,{...saved,expiresAt:Date.now()-100},130),false);
  assert.equal(recordedPollLeaderboardEligible(poll,{...saved,expiresAt:"invalid"},130),false);
});

test("recorded leaderboard unlocks right after this viewer submits, not waiting two minutes for video reveal", () => {
  const realPoll = {
    id:"6ad2263183f8e2e645e21394",type:"INTEGER",
    startSeconds:2520.16,resultSeconds:2662.757,correctNumericAnswer:"3",
    leaderboard:[{rank:1,name:"Example Student",points:141.87,timeTakenMs:1627}]
  };
  const saved={choices:[],numericAnswer:"3",responseSeconds:4,expiresAt:Date.now()+10000};
  assert.equal(recordedPollRankingEligible(realPoll,undefined),false);
  assert.equal(recordedPollRankingEligible(realPoll,saved),true);
  // Correct answer stays gated by the original result timestamp.
  assert.equal(recordedPollLeaderboardEligible(realPoll,saved,2521),false);
  assert.equal(recordedPollLeaderboardEligible(realPoll,saved,2662.757),true);
  assert.equal(recordedPollRankingEligible({...realPoll,leaderboard:[]},saved),false);
  assert.equal(recordedPollRankingEligible(realPoll,{...saved,expiresAt:Date.now()-100}),false);
});
