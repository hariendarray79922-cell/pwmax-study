import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const component = readFileSync(new URL("./LecturePollPanel.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./lecture-polls.css", import.meta.url), "utf8");
const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("PW reference keeps white square options, timer and skip/submit actions", () => {
  for (const label of [
    "Multiple Type Choice Poll", "Single Type Choice Poll",
    "Polling started", "Skip Poll", "Submit Answer",
    "pw-poll-reference-clock", "pw-poll-reference-checkbox",
    "pw-poll-result-screen", "See Leaderboard"
  ]) assert.ok(component.includes(label), label);
  assert.match(styles, /pw-poll-reference-checkbox\{width:20px;height:20px/);
  assert.doesNotMatch(component, /pw-poll-question-card|pw-poll-timer-ring/);
  assert.match(component, /onClick=\{onSkip\}>Skip Poll/);
  assert.match(component, /aria-pressed=\{picked\}/);
});

test("only submitted polls expose leaderboard; results require the result timestamp", () => {
  assert.match(component, /const canShowLeaderboard = attemptedPolls.length > 0/);
  assert.match(component, /\{canShowLeaderboard && <button type="button" role="tab"/);
  assert.match(component, /const visibleTab = canShowLeaderboard \? tab : "list"/);
  assert.match(component, /const showPollLeaderboard = submitted && \(clock.ended \|\|/);
  assert.match(component, /\{showPollLeaderboard \? <div className="pw-poll-result-screen"/);
  assert.match(component, /const displayedRankedPoll = visibleLeaderboardPollId/);
  assert.match(component, /setLeaderboardPollId\(active.id\); setTab\("leaderboard"\); onSelect\(null\)/);
  assert.match(component, /!showPollLeaderboard && <div className="pw-poll-actions"/);
  assert.match(component, /recordedPollOutcome\(active, saved, currentTime\)/);
  assert.match(component, /disabled=\{!voting \|\|/);
  assert.match(component, /Leaderboard is based on live class attempts/);
});

test("desktop poll width remains separate from chat/timeline", () => {
  assert.match(watch, /side-panel side-panel-polls/);
  assert.match(watch, /\.side-panel\.side-panel-polls \{ width: 438px; max-width: 47vw; \}/);
  assert.match(watch, /onSkip=\{\(\) => \{ setSelectedPollId\(null\); setActivePanel\('none'\); \}\}/);
});

test("poll TSX parses, is responsive and supports reduced motion", () => {
  const parsed = ts.createSourceFile("LecturePollPanel.tsx", component, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.deepEqual(parsed.parseDiagnostics.map(e => ts.flattenDiagnosticMessageText(e.messageText, "\n")), []);
  assert.match(styles, /@media\(max-width:470px\)/);
  assert.match(styles, /@media\(prefers-reduced-motion:reduce\)/);
});

test("PW MAX supports integer poll question without A-D options", () => {
  assert.match(component, /Integer Type Poll/);
  assert.ok(component.includes('numericType ? <div className="pw-poll-integer-entry"'));
  assert.match(component, /inputMode=\{active.type === "INTEGER" \? "numeric" : "decimal"\}/);
  assert.match(component, /onAnswerInteger\(active.id, integerInput.trim\(\), Math.round\(elapsed\)\)/);
  assert.ok(component.includes('numericType ? <div className="pw-poll-integer-result"'));
  assert.match(watch, /writePollIntegerAnswer/);
  assert.match(styles, /\.pw-poll-integer-entry/);
  assert.match(styles, /\.pw-poll-integer-result/);
});

test("Numerical Type Poll offers a decimal input and local answer callback", () => {
  assert.match(component, /Numerical Type Poll/);
  assert.match(component, /active.type === "NUMERICAL" && validNumerical/);
  assert.match(component, /onAnswerNumerical\(active.id, integerInput.trim\(\), Math.round\(elapsed\)\)/);
  assert.match(watch, /writePollNumericalAnswer/);
});

test("thumb vote UI offers both directions without inventing a score or PW submission", () => {
  assert.match(component, /Thumbs Up \/ Down Vote/);
  assert.match(component, /pw-poll-thumbs-entry/);
  assert.match(component, /pw-poll-thumb-choice/);
  assert.match(component, /How was this part of the lecture/);
  assert.match(component, /saved on this device only, not sent to PW/);
  assert.match(component, /outcome === "voted"/);
  assert.match(component, /const graded = submitted.filter/);
  assert.match(styles, /\.pw-poll-thumbs-choices/);
});

test("actual VPD ranks show after local submit while integer vote share waits for reveal", () => {
  assert.match(component, /const displayedRankedPoll = visibleLeaderboardPollId/);
  assert.match(component, /displayedRankedPoll.leaderboard \|\| \[\]/);
  assert.match(component, /Leaderboard is based on live class attempts/);
  assert.match(component, /row.name/);
  assert.match(component, /row.timeTakenMs === null/);
  assert.match(component, /row.timeTakenMs \/ 1000/);
  assert.match(component, /active.correctVoteSummary\?\.percentage/);
  assert.match(component, /active.correctVoteSummary.voteCount.toLocaleString\(\)/);
  assert.match(component, /Your practice answer is local/);
  assert.match(styles, /\.pw-poll-pw-rank-row/);
  assert.doesNotMatch(component, /row\.points|<span>Points<\/span>/);
});

test("watch page reads VPD from initial lecture-aux even with an explicit source URL", () => {
  const start=watch.indexOf("// RECORDED: preload Comments, Slides, Polls and Leaderboard");
  const end=watch.indexOf("// Keep the authenticated live chat socket",start);
  assert.ok(start >= 0 && end > start);
  const section=watch.slice(start,end);
  assert.ok(section.includes("setLecturePollsDiagnostic"));
  assert.ok(section.includes("setLecturePollsError"));
  assert.ok(section.includes("setLecturePolls(body.polls)"));
  assert.doesNotMatch(section,/Boolean\(params.sourceUrl\)/);
  assert.doesNotMatch(watch,/fetch\(['"]\/api\/lecture-polls\?/);
  assert.match(component, /error && <div className="pw-poll-load-error"/);
  assert.match(component, /diagnostics\.ignoredStarts/);
  assert.match(styles, /\.pw-poll-load-error/);
});

test("PW reference visual system uses matching summary, list and ranking structure", () => {
  for (const text of [
    "pw-poll-overview", "pw-poll-overview-pill", "Your Result",
    "Attempted", "Correct", "Avg. Time", "pw-poll-list-row",
    "pw-poll-list-meta", "Marked: ", "Correct: ",
    "pw-poll-pw-rank-icon", "pw-poll-pw-rank-row"
  ]) assert.ok(component.includes(text), text);
  assert.match(styles, /\.pw-poll-overview-pill\{/);
  assert.match(styles, /background:#050505;color:#fff/);
  assert.match(styles, /\.pw-poll-root \.pw-poll-tabs button\.pw-poll-tab-active/);
  assert.match(styles, /\.pw-poll-root \.pw-poll-chart span/);
  assert.match(styles, /\.pw-poll-pw-rank-icon\.is-medal/);
});

test("PW-style poll row never reveals provider answer before own submission plus result", () => {
  assert.match(component, /const revealReady = recordedPollLeaderboardEligible\(p, answers\[p.id\], currentTime\)/);
  assert.match(component, /\{revealReady && correct !== null && correct !== undefined && correct !== "" &&/);
  assert.match(component, /\{isAnswered && marked !== undefined && marked !== "" &&/);
  assert.match(component, /const eligiblePolls = attemptedPolls.filter/);
  assert.match(component, /recordedPollRankingEligible\(p, answers\[p.id\]\)/);
  assert.match(component, /\{canShowLeaderboard && <button type="button" role="tab"/);
});

test("Leaderboard tab requires own submitted answer; real ranks remain provider-gated", () => {
  assert.match(component, /const eligiblePolls = attemptedPolls.filter\(p =>/);
  assert.match(component, /recordedPollLeaderboardEligible\(p, answers\[p.id\], currentTime\)/);
  assert.match(component, /const canShowLeaderboard = attemptedPolls.length > 0/);
  assert.match(component, /pw-poll-tabs-single/);
  assert.match(component, /const visibleTab = canShowLeaderboard \? tab : "list"/);
  assert.doesNotMatch(component, /\{hasAnswered && <button/);
});

test("own submitted answers unlock Leaderboard navigation, never on unanswered", () => {
  assert.match(component, /const rankedPolls = attemptedPolls.filter\(p =>/);
  assert.match(component, /recordedPollRankingEligible\(p, answers\[p.id\]\)/);
  assert.match(component, /const canShowLeaderboard = attemptedPolls.length > 0/);
  assert.match(component, /const canOpenLeaderboard = submitted/);
  assert.match(component, /\{canOpenLeaderboard && <button type="button" className="pw-poll-see-leaderboard"/);
  assert.match(component, /\{canOpenLeaderboard \? <button type="button" className="pw-poll-see-leaderboard"/);
  assert.match(component, /No recorded leaderboard available for this submitted poll/);
  assert.match(component, /onSeek\(p.startSeconds\)/);
  assert.match(component, /onSelect\(recordedPollHasAnswer\(p, answers\[p.id\]\) \? null : p.id\)/);
  assert.match(component, /const showPollLeaderboard = submitted && \(clock.ended \|\|/);
});

test("submitting a poll always reveals leaderboard navigation with honest empty state", () => {
  assert.match(component, /const canShowLeaderboard = attemptedPolls.length > 0/);
  assert.match(component, /const canOpenLeaderboard = submitted/);
  assert.match(component, /const visibleLeaderboardPollId = leaderboardPollId && attemptedPolls.some/);
  assert.match(component, /p.id === leaderboardPollId\) \? leaderboardPollId : null/);
  assert.match(component, /No recorded leaderboard available for this submitted poll/);
  assert.match(component, /No recorded leaderboard available for this submitted poll/);
  assert.match(component, /rankedPolls = attemptedPolls.filter/);
  assert.match(component, /const showPollLeaderboard = submitted && \(clock.ended \|\|/);
  assert.match(component, /\{canOpenLeaderboard && <button type="button" className="pw-poll-see-leaderboard"/);
});

test("PW leaderboard reference shows medal, student name and time, no points", () => {
  assert.match(component, /Leaderboard is based on live class attempts\./);
  assert.match(component, /pw-poll-pw-ranks/);
  assert.match(component, /row.rank === 1 \? "🥇"/);
  assert.match(component, /row.rank === 2 \? "🥈"/);
  assert.match(component, /row.rank === 3 \? "🥉"/);
  assert.match(component, /pw-poll-pw-rank-name/);
  assert.match(component, /pw-poll-pw-rank-time/);
  assert.match(component, /\(row.timeTakenMs \/ 1000\).toFixed\(2\) \+ "s"/);
  assert.doesNotMatch(component, /row.points|<span>Points<\/span>|Community results|Recorded results/);
  assert.match(styles, /grid-template-columns:50px minmax\(0,1fr\) auto/);
});

test("clicking a submitted poll seeks without reopening answer editor", () => {
  assert.match(component, /const openPoll = \(p: LecturePoll\) => \{/);
  assert.match(component, /onSeek\(p.startSeconds\);/);
  assert.match(component, /onSelect\(recordedPollHasAnswer\(p, answers\[p.id\]\) \? null : p.id\)/);
});

test("recorded poll event uses video HH:MM:SS and MM:SS countdown", () => {
  assert.match(component, /return String\(h\).padStart\(2, "0"\) \+ ":"/);
  assert.match(component, /function countdownLabel\(sec: number\)/);
  assert.match(component, /duration > 0 \? countdownLabel\(remaining\) : "—"/);
  assert.match(component, /recordedPollWallClock\(active, pollStartedAt\[active.id\], wallNow\)/);
  assert.match(component, /At \{timeLabel\(p.startSeconds\)\}/);
});

test("explicitly requested Poll N leaderboard never falls back to ranks of another poll", () => {
  assert.match(component, /const displayedRankedPoll = visibleLeaderboardPollId/);
  assert.match(component, /rankedPolls\.find\(p => p.id === visibleLeaderboardPollId\) \|\| null/);
  assert.match(component, /rankedPolls\[rankedPolls.length - 1\] \|\| null/);
});

test("poll timer is wall-clock and timeout reveals answer but never ranks without submit", () => {
  assert.match(component, /recordedPollWallClock\(active, pollStartedAt\[active.id\], wallNow\)/);
  assert.match(component, /clock\.ended && !submitted && <div className="pw-poll-timeout-answer"/);
  assert.match(component, /const canOpenLeaderboard = submitted/);
  assert.match(watch, /startPollClock\(event.id\)/);
  assert.match(watch, /displayCurrent >= p.startSeconds/);
  assert.match(watch, /pollStartedAt=\{pollStartedAt\}/);
  assert.match(styles, /\.pw-poll-timeout-answer/);
});
