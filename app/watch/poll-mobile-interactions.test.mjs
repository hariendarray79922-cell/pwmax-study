import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  recordedPollOpenIntent, recordedPollHasAnswer, recordedPollOutcome,
  recordedPollRevealReady, recordedPollLeaderboardEligible, recordedPollWallClock
} from "./lecture-poll-visibility.mjs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const panel=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");
const css=readFileSync(new URL("./lecture-polls.css",import.meta.url),"utf8");
const poll={
  id:"p1",type:"SINGLE",startSeconds:300,
  votingDurationSeconds:30,stopSeconds:330,resultSeconds:360,
  options:[{id:1,label:"A"},{id:2,label:"B"}],
  correctOptionIds:[2]
};

test("skipped unanswered polls reopen; correct and wrong answered polls seek only",()=>{
  assert.equal(recordedPollOpenIntent(poll,undefined),"reopen");
  assert.equal(recordedPollOpenIntent(poll,{choices:[]}),"reopen");
  assert.equal(recordedPollOpenIntent(poll,{choices:[1]}),"seek-only");
  assert.equal(recordedPollOpenIntent(poll,{choices:[2]}),"seek-only");
  assert.equal(recordedPollOutcome(poll,{choices:[1]},360),"wrong");
  assert.equal(recordedPollOutcome(poll,{choices:[2]},360),"correct");
});

test("answer remains hidden until the provider result event even after timer expiry",()=>{
  const wrong={choices:[1]},right={choices:[2]};
  for(const t of [300,329,330,359.99]){
    assert.equal(recordedPollRevealReady(poll,t),false);
    assert.equal(recordedPollOutcome(poll,right,t),"pending");
    assert.equal(recordedPollOutcome(poll,wrong,t),"pending");
    assert.equal(recordedPollLeaderboardEligible(poll,right,t),false);
  }
  assert.equal(recordedPollOutcome(poll,right,360),"correct");
  assert.equal(recordedPollOutcome(poll,wrong,360),"wrong");
  assert.equal(recordedPollLeaderboardEligible(poll,right,360),true);
  assert.equal(recordedPollLeaderboardEligible(poll,undefined,360),false);
});

test("skipping never restarts a started wall-clock voting window",()=>{
  const started=Date.now()-17000;
  const clock=recordedPollWallClock(poll,started,Date.now());
  assert.equal(clock.started,true);
  assert.ok(clock.remaining<=13&&clock.remaining>=12);
  assert.equal(recordedPollWallClock(poll,started,started+31000).open,false);
  assert.equal(recordedPollHasAnswer(poll,undefined),false);
});

test("poll row selection seeks; answered rows close without showing poll form",()=>{
  assert.match(panel,/if \(recordedPollOpenIntent\(p, answers\[p\.id\]\) === "seek-only"\) \{/);
  assert.match(panel,/onSelect\(null\);\s*onSeek\(p\.startSeconds\);\s*onSkip\(\);\s*return/);
  assert.match(panel,/onSeek\(p\.startSeconds\);\s*onSelect\(p\.id\)/);
  assert.match(panel,/className="pw-poll-seek" onClick=\{onSkip\}>Skip \/ Close/);
  assert.match(watch,/onSkip=\{\(\) => \{[\s\S]*?setSelectedPollId\(null\);\s*setActivePanel\('none'\)/);
});

test("correct option reveal uses playback result, not countdown ending",()=>{
  assert.match(panel,/const showPollLeaderboard = recordedPollLeaderboardEligible\(active, saved, currentTime\)/);
  assert.match(panel,/recordedPollRevealReady\(active, currentTime\)/);
  assert.doesNotMatch(panel,/showPollLeaderboard = submitted && \(clock\.ended/);
  assert.match(panel,/pw-poll-result-feedback-["']? \+ outcome/);
});

test("poll removes extra diagnostic and practice prose but keeps live and rank features",()=>{
  assert.doesNotMatch(panel,/Source detected \{diagnostics/);
  assert.doesNotMatch(panel,/PW MAX practice · Answers stay/);
  assert.doesNotMatch(panel,/Leaderboard uses real historical VPD rows when supplied/);
  assert.match(panel,/PW Leaderboard/);
  assert.match(panel,/pwLeaderboardRankBadgeUrl\(row\.rank\)/);
  assert.match(css,/\.pw-poll-list-status\.is-right/);
  assert.match(css,/\.pw-poll-list-status\.is-wrong/);
});

test("mobile video only toggles on a genuine video/background tap",()=>{
  assert.match(watch,/videoTapPointerIdRef = useRef<number \| null>\(null\)/);
  assert.match(watch,/e\.target !== e\.currentTarget && e\.target !== videoRef\.current/);
  assert.match(watch,/videoTapPointerIdRef\.current !== e\.pointerId/);
  assert.match(watch,/if \(eligible && !wasHolding\) togglePlay\(\)/);
  assert.match(watch,/onPointerLeave=\{resetVideoPointer\}/);
  assert.match(watch,/onPointerCancel=\{resetVideoPointer\}/);
  assert.match(watch,/if \(e\.target === e\.currentTarget && !isYoutubeVideo\) togglePlay\(\)/);
  assert.match(watch,/aria-label=\{playing \? "Pause video" : "Play video"\}/);
  assert.match(watch,/\.video-area \.bottom-bar \.left-controls > \.ctrl-btn:first-child \{/);
  assert.match(watch,/flex:0 0 36px/);
});

test("mobile panel closes using one accessible X, not a chevron",()=>{
  assert.match(watch,/className="panel-actions panel-close-button"/);
  assert.match(watch,/aria-label="Close panel"/);
  assert.match(watch,/onClick=\{\(\) => \{ setSelectedPollId\(null\); setActivePanel\('none'\); \}\}/);
  assert.doesNotMatch(watch,/<svg className="cut-icon-mobile"/);
  assert.match(watch,/\.panel-close-button:focus-visible/);
});

test("blue Poll button returns to neutral when poll is skipped/closed",()=>{
  assert.match(watch,/background:\(playbackKind === 'live' && lecturePolls\.length > 0\) \|\| \(recordedPollVotingNow && activePanel === 'polls' && selectedPollId !== null\) \? '#4f62ef' : '#fff'/);
  assert.match(watch,/onClick=\{e => \{e\.stopPropagation\(\);setSelectedPollId\(null\);/);
  assert.match(watch,/onPointerUp=\{e => e\.stopPropagation\(\)\}/);
});
