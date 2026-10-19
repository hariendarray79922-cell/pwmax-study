import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {recordedPollHasAnswer,recordedPollRankingEligible} from "./lecture-poll-visibility.mjs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const panel=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");
const livePanel=readFileSync(new URL("./LivePollPanel.tsx",import.meta.url),"utf8");
const css=readFileSync(new URL("./lecture-polls.css",import.meta.url),"utf8");

test("video sample mobile portrait opens Comments below the compact video only once",()=>{
  assert.match(watch,/didInitMobileDockRef = useRef\(false\)/);
  assert.match(watch,/didInitMobileDockRef\.current = true/);
  assert.match(watch,/window\.matchMedia\("\(max-width: 900px\) and \(orientation: portrait\)"\)\.matches/);
  assert.match(watch,/setActivePanel\(current => current === "none" \? "chat" : current\)/);
  assert.match(watch,/\.player-wrapper\.panel-open:not\(\.mobile-landscape-wide\) \.video-area:not\(\.youtube-video-area\) \{[\s\S]*?aspect-ratio:16\/9/);
  assert.match(watch,/\.player-wrapper\.panel-open:not\(\.mobile-landscape-wide\) \.side-panel \{[\s\S]*?min-height:0/);
  assert.match(watch,/flex:0 0 50dvh/);
});

test("recorded Poll List and Leaderboard tabs always visible before answering",()=>{
  assert.match(panel,/const visibleTab = tab/);
  assert.match(panel,/className="pw-poll-tabs" role="tablist"/);
  assert.match(panel,/<button type="button" role="tab" aria-selected=\{visibleTab === "leaderboard"\}/);
  assert.doesNotMatch(panel,/\{canShowLeaderboard && <button type="button" role="tab"/);
  assert.match(panel,/!canShowLeaderboard \? \(\s*<p className="pw-poll-locked-note" role="status">/);
  assert.match(panel,/Answer a poll to view the leaderboard/);
  assert.match(css,/\.pw-poll-locked-note \{/);
});

test("no recorded provider leaderboard names leak on skip or unanswered poll",()=>{
  const p={type:"SINGLE",leaderboard:[{rank:1,name:"Hidden Student",points:1,timeTakenMs:1000}]};
  assert.equal(recordedPollHasAnswer(p,undefined),false);
  assert.equal(recordedPollRankingEligible(p,undefined),false);
  assert.equal(recordedPollRankingEligible(p,{choices:[]}),false);
  assert.equal(recordedPollHasAnswer(p,{choices:[2]}),true);
  assert.equal(recordedPollRankingEligible(p,{choices:[2]}),true);
  assert.match(panel,/canShowLeaderboard = attemptedPolls\.length > 0/);
  assert.match(panel,/displayedRankedPoll = visibleLeaderboardPollId/);
});

test("live Poll Leaderboard option is available to all viewers",()=>{
  assert.match(livePanel,/title="View class leaderboard even without answering"/);
  assert.doesNotMatch(livePanel,/aria-disabled=\{!submitted\}/);
  assert.match(livePanel,/See Leaderboard/);
  assert.match(livePanel,/\{\(liveRankings\?\.length\|\|0\)>0 &&/);
});

test("Audio Mode available in YouTube and recorded/live native video Settings",()=>{
  assert.match(watch,/const \[audioMode, setAudioMode\] = useState\(false\)/);
  assert.equal((watch.match(/aria-label="Audio Mode"/g)||[]).length,2);
  assert.equal((watch.match(/role="switch" aria-checked=\{audioMode\}/g)||[]).length,2);
  assert.equal((watch.match(/onClick=\{\(\) => setAudioMode\(v => !v\)\}/g)||[]).length,2);
  assert.match(watch,/\$\{audioMode \? "audio-mode" : ""\}/);
  assert.match(watch,/\{audioMode && \(\s*<div className="audio-mode-cover"/);
  assert.match(watch,/\.video-area\.audio-mode \.video-element \{\s*opacity:0;pointer-events:none;/);
  assert.match(watch,/Audio continues playing/);
  assert.doesNotMatch(watch,/setAudioMode\([^\n]*pause\(/);
});

test("no change to live edge, mobile landscape expand, recorded Load More",()=>{
  assert.match(watch,/transform:rotate\(90deg\) translateY\(-100%\)/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/jumpToLive\(\)/);
});
