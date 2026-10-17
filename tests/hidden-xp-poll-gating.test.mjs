import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
const profile = readFileSync(new URL("../app/profile/page.tsx", import.meta.url), "utf8");
const study = readFileSync(new URL("../app/study/page.tsx", import.meta.url), "utf8");
const poll = readFileSync(new URL("../app/watch/LecturePollPanel.tsx", import.meta.url), "utf8");
const assessments = readFileSync(new URL("../app/study/tests/[testId]/page.tsx", import.meta.url), "utf8");

test("poll leaderboard requires own locally saved answer and recorded reveal", () => {
  assert.match(poll, /const eligiblePolls = attemptedPolls.filter\(p =>/);
  assert.match(poll, /recordedPollLeaderboardEligible\(p, answers\[p.id\], currentTime\)/);
  assert.match(poll, /const canShowLeaderboard = eligiblePolls.length > 0/);
  assert.match(poll, /\{canShowLeaderboard && <button type="button" role="tab"/);
  assert.match(poll, /const visibleTab = canShowLeaderboard \? tab : "list"/);
  assert.match(poll, /const showPollLeaderboard = recordedPollLeaderboardEligible\(active, saved, currentTime\)/);
});

test("watch player hides XP badges while still accruing XP every active minute", () => {
  assert.doesNotMatch(watch, /title="PW MAX XP"|\(xpTotal \+ xpPending\)|>\s*XP\s*</);
  assert.doesNotMatch(watch, /setXpTotal|setXpPending|subscribeXp\(/);
  assert.match(watch, /queueWatchMinute\(contentId, maxMinutes\)/);
  assert.match(watch, /xpActiveSecondsRef\.current >= 60/);
  assert.match(watch, /document.visibilityState !== "visible"/);
  assert.match(watch, /flushXpQueue\(\{ keepalive: true \}\)/);
});

test("profile shows no XP balance/reward card but leaves local background data alone", () => {
  assert.doesNotMatch(profile, /className="xp-card"|TOTAL XP|xp\.toLocaleString\(\)|Loading local XP/);
  assert.doesNotMatch(profile, /<p className="xp-note"/);
  assert.match(profile, /readXpSnapshot\(\)/);
  assert.match(profile, /logoutAndClearPwmax\(\)/);
});

test("Test and DPP result dialogs award local XP silently", () => {
  assert.match(assessments, /await awardAssessmentXp\(\{/);
  assert.doesNotMatch(assessments, /XP earned\.|xpAward\.awarded/);
});

test("study home hides XP balance but keeps profile loading and saved progress", () => {
  assert.doesNotMatch(study, /className="pw-xp-pill"|\$\{xpTotal\} XP|xpTotal\.toLocaleString\(\)/);
  assert.doesNotMatch(study, /setXpTotal|subscribeXp\(/);
  assert.match(study, /fetchXpProfile\(\)/);
  assert.match(study, /className="pw-profile-static"/);
});
