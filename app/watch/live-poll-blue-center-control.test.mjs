import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("live active poll blue is independent of sidebar and answered state",()=>{
  const start=watch.indexOf("  const livePollVotingNow =");
  const end=watch.indexOf("  // Recorded polls use sanitized",start);
  assert.ok(start>0&&end>start);
  const expr=watch.slice(start,end);
  assert.match(expr,/playbackKind === "live" && lecturePolls\.some/);
  assert.match(expr,/Date\.now\(\) < started \+ duration\*1000/);
  assert.doesNotMatch(expr,/activePanel|selectedPollId|recordedPollHasAnswer/);
  assert.match(expr,/const pollButtonActive = recordedPollVotingNow \|\| livePollVotingNow/);
  assert.match(watch,/background:pollButtonActive \? '#4f62ef' : '#fff'/);
  assert.match(watch,/color:pollButtonActive \? '#fff' : '#252535'/);
  assert.match(watch,/className=\{"watch-poll-button" \+ \(pollButtonActive \? " is-active" : ""\)\}/);
  assert.match(watch,/\.watch-poll-button\.is-active \.pw-original-watch-icon/);
});
test("paused mobile player has one centered Play icon and a single toggle",()=>{
  assert.match(watch,/!isYoutubeVideo && !playing && playbackDeviceMode !== "pending" && !loading && !error && \(/);
  assert.equal((watch.match(/className="video-center-play"/g)||[]).length,1);
  assert.match(watch,/className="video-center-play" aria-label="Play video"/);
  assert.match(watch,/onClick=\{event => \{event\.stopPropagation\(\);togglePlay\(\);\}\}/);
  assert.match(watch,/onPointerDown=\{event => event\.stopPropagation\(\)\}/);
  assert.match(watch,/onPointerUp=\{event => event\.stopPropagation\(\)\}/);
  assert.match(watch,/\.video-center-play \{[\s\S]*?left:50%;top:50%;transform:translate\(-50%,-50%\)/);
  assert.match(watch,/M8 5v14l11-7z/);
});
test("recorded cursor Load More, single zoom button and PW icons intact",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/recordedCommentCursor\(rawComments\)/);
  assert.match(watch,/onClick=\{zoomOrLandscape\}/);
  assert.match(watch,/<PwWatchControlIcon name="polls"/);
  assert.match(watch,/<PwWatchControlIcon name="settings"/);
});
