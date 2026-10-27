import test from "node:test";
import assert from "node:assert/strict";
import { normalizeDvrWindow, clampDvrTarget, seekTargetFromRatio } from "./live-seek-logic.mjs";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("DVR slider maps left/middle/right within a captured window", () => {
  const captured = normalizeDvrWindow(900, 1200);
  assert.deepEqual(captured, {start:900,end:1200});
  assert.equal(seekTargetFromRatio(captured,0,true),900);
  assert.equal(seekTargetFromRatio(captured,0.5,true),1050);
  assert.equal(seekTargetFromRatio(captured,1,true),1199.25);
  assert.equal(seekTargetFromRatio(captured,1,false),1200);
});

test("DVR targets are safely clamped after the edge slides forward",()=>{
  const current=normalizeDvrWindow(930,1230);
  assert.equal(clampDvrTarget(current,900,true),930);
  assert.equal(clampDvrTarget(current,1100,true),1100);
  assert.equal(clampDvrTarget(current,2000,true),1229.25);
  assert.equal(seekTargetFromRatio(current,-10,true),930);
  assert.equal(seekTargetFromRatio(current,100,true),1229.25);
});

test("invalid or unavailable seek windows cannot create fake rewind",()=>{
  assert.equal(normalizeDvrWindow(0,0),null);
  assert.equal(normalizeDvrWindow(Infinity,100),null);
  assert.equal(normalizeDvrWindow(100,50),null);
  assert.equal(clampDvrTarget({start:0,end:0},10,true),null);
  assert.equal(seekTargetFromRatio({start:0,end:0},0.5,true),null);
  assert.equal(clampDvrTarget({start:1,end:10},NaN,true),null);
});

test("live scrub freezes range and does not pause 6 seconds or seek on cancel",()=>{
  assert.match(watch,/progressDragWindowRef = useRef/);
  assert.match(watch,/progressDragWindowRef\.current = window/);
  assert.match(watch,/if \(!progressDraggingRef\.current\) \{/);
  assert.match(watch,/progressDragWindowRef\.current = null/);
  assert.match(watch,/onPointerCancel=\{handleProgressPointerCancel\}/);
  assert.match(watch,/seekedCleanupRef\.current\?\.\(\)/);
  assert.match(watch,/setTimeout\(\(\) => finish\(\), 2800\)/);
  assert.doesNotMatch(watch,/if \(behindLive && shouldPlay\) \{\s*try \{ video\.pause/);
});

test("live HLS uses the authenticated PW-style EVENT timeline on web", () => {
  assert.match(watch, /ensureLiveEventStart, inheritCloudFrontAuthParams/);
  assert.match(watch, /playbackKind === 'live'[\s\S]*playbackDeviceMode === 'HLS'[\s\S]*deliveryMode === 'direct'[\s\S]*!nativePlayback/);
  assert.match(watch, /const isLive = shakaReportsLive \|\| authenticatedScheduledHlsLive/);
  assert.match(watch, /const shouldUseEventTimeline =[\s\S]*observedSpan < eventElapsed - 30/);
  assert.match(watch, /const useClassStartTimeline =[\s\S]*!shakaReportsLive/);
  assert.match(watch, /if \(shakaReportsLive && typeof \(player as any\)\.goToLive === "function"\)/);
  assert.match(watch, /const isScheduledLiveHlsWeb =[\s\S]*source: 'hls-event'/);
  assert.match(watch, /const authenticatedScheduledHlsLive =[\s\S]*deliveryMode === 'direct' &&\s*!nativePlayback/);
  assert.match(watch, /ignoreManifestProgramDateTime:\s*false/);
  assert.match(watch, /sequenceMode:\s*false/);
  assert.match(watch, /jumpLargeGaps:\s*!\(playbackDeviceMode === 'HLS'\)/);
  assert.doesNotMatch(watch, /live-program-clock/);
});

test("live range rejects HLS/MSE 32-bit overflow duration", () => {
  const maxReasonableLiveWindow = 12 * 60 * 60;
  const normal = normalizeDvrWindow(0, 900);
  const overflow = normalizeDvrWindow(0, 4294967296, maxReasonableLiveWindow);
  assert.deepEqual(normal, { start: 0, end: 900 });
  assert.ok(normal.end - normal.start <= maxReasonableLiveWindow);
  assert.equal(overflow, null);
  assert.match(watch, /b - a > MAX_REASONABLE_LIVE_WINDOW/);
  assert.match(watch, /seekableSpan <= MAX_REASONABLE_LIVE_WINDOW/);
  assert.match(watch, /setSeekRangeStart\(0\);\s*setSeekRangeEnd\(0\)/);
});

test("Go Live uses a valid DVR target even when Shaka reports EVENT HLS as VOD", () => {
  assert.match(watch, /const safe = normalizeDvrWindow\(range\.start, range\.end, 12 \* 60 \* 60\)/);
  assert.match(watch, /const target = Math\.max\(safe\.start, safe\.end - 0\.75\)/);
  assert.match(watch, /commitSeek\(target, true\)/);
  assert.match(watch, /actual seek-window end works for both true-live/);
});

test("live chat has an immediate refresh through its authenticated socket", () => {
  assert.match(watch, /const refreshLiveChat = \(\) =>/);
  assert.match(watch, /socket\.send\(JSON\.stringify\(\{ type: "sync", scope: "chat" \}\)\)/);
  assert.match(watch, /liveAuxSocketRef\.current = ws/);
  assert.match(watch, /Refresh live chat now/);
});

test("Live poll distinguishes an empty poll list from a failed poll check", () => {
  const livePoll = readFileSync(new URL("./LivePollPanel.tsx", import.meta.url), "utf8");
  assert.match(watch, /message\.type === "live-poll-error"/);
  assert.match(watch, /const refreshLivePoll = useCallback/);
  assert.match(watch, /data\?\.checked !== true && !data\?\.poll/);
  assert.match(livePoll, /livePollLoading \? "Checking for active poll/);
  assert.match(livePoll, /livePollError \? "Poll status unavailable/);
  assert.match(livePoll, /livePollChecked \? "No active poll right now/);
  assert.match(livePoll, /onRefreshLivePoll/);
});

test("opening Poll panel does not erase the selected recorded poll", () => {
  assert.match(watch, /if \(activePanel === "polls"\) \{\s*setSelectedPollId\(null\);\s*setActivePanel\("none"\);\s*\} else \{\s*setActivePanel\("polls"\)/);
});

test("Poll control is an inline icon and leaderboard exposes loading/retry", () => {
  const icon = readFileSync(new URL("./PwWatchControlIcon.tsx", import.meta.url), "utf8");
  const livePoll = readFileSync(new URL("./LivePollPanel.tsx", import.meta.url), "utf8");
  assert.match(icon, /if \(name === "polls"\)/);
  assert.match(icon, /<svg/);
  assert.match(livePoll, /liveLeaderboardLoading/);
  assert.match(livePoll, /Refresh Leaderboard/);
  assert.match(livePoll, /liveLeaderboardError/);
  assert.match(watch, /Couldn’t load the official leaderboard/);
  assert.doesNotMatch(livePoll, /liveReactions|onLiveReaction/);
});

test("live reaction controls stay available in chat and never pretend to send upstream", () => {
  assert.match(watch, /Quick reaction preview — local to this player/);
  assert.match(watch, /live-chat-actions/);
  assert.match(watch, /Local reaction preview/);
  assert.match(watch, /const sendLocalReaction = \(key: string, label: string\) =>/);
});

test("no fake 1-second live seek if provider gives no DVR window",()=>{
  assert.match(watch,/source: 'no-dvr'/);
  assert.match(watch,/window\.end - window\.start < 2/);
  assert.match(watch,/const seek = clampSeekTarget\(rawTarget\)/);
  assert.match(watch,/if \(!seek\) return/);
});
