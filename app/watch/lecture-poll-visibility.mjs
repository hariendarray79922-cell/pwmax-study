// Pure presentation gates for video-synced recorded practice polls.
// Never reveal a provider-supplied answer before its recorded result event.
export function recordedPollRevealReady(poll, currentTime) {
  return poll?.resultSeconds != null &&
    Number.isFinite(currentTime) && currentTime >= poll.resultSeconds;
}

export function recordedPollHasAnswer(poll, saved) {
  // Even when the Watch Page stays open, expired local practice answers
  // must not keep the Poll Leaderboard unlocked. Older in-memory test
  // fixtures lacking this optional field retain their existing semantics.
  if (saved?.expiresAt != null) {
    const expiresAt = Number(saved.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  }
  if (poll?.type === "INTEGER") return typeof saved?.numericAnswer === "string" &&
    /^[+-]?\d{1,13}$/.test(saved.numericAnswer);
  if (poll?.type === "NUMERICAL") return typeof saved?.numericAnswer === "string" &&
    /^[+-]?\d{1,13}(?:\.\d{1,6})?$/.test(saved.numericAnswer);
  return Boolean(saved?.choices?.length);
}

// Recorded poll list: answered entries replay video only; skipped/unanswered
// entries open their form at the original timestamp, without resetting time.
export function recordedPollOpenIntent(poll, saved) {
  return recordedPollHasAnswer(poll, saved) ? "seek-only" : "reopen";
}

export function recordedPollOutcome(poll, saved, currentTime) {
  if (!recordedPollHasAnswer(poll, saved)) return "unanswered";
  if (!recordedPollRevealReady(poll, currentTime)) return "pending";
  // Thumb feedback is a preference vote, never a scored exam question.
  if (poll?.type === "THUMBS") return "voted";
  if (poll?.type === "INTEGER" || poll?.type === "NUMERICAL") {
    if (typeof poll.correctNumericAnswer !== "string") return "pending";
    return Number(saved.numericAnswer) === Number(poll.correctNumericAnswer) ? "correct" : "wrong";
  }
  if (!poll?.correctOptionIds?.length) return "pending";
  const actual = [...new Set(saved.choices)].sort((a, b) => a - b);
  const expected = [...new Set(poll.correctOptionIds)].sort((a, b) => a - b);
  return actual.length === expected.length &&
    actual.every((id, index) => id === expected[index]) ? "correct" : "wrong";
}

export function recordedPollClock(poll, currentTime) {
  const start = Number.isFinite(Number(poll?.startSeconds)) ? Number(poll.startSeconds) : 0;
  const duration = Math.max(0, Number(poll?.votingDurationSeconds) || 0);
  const stop = poll?.stopSeconds == null ? Infinity : Number(poll.stopSeconds);
  const end = Math.min(start + duration, Number.isFinite(stop) && stop >= start ? stop : Infinity);
  const started = Number.isFinite(currentTime) && currentTime >= start;
  const elapsed = Math.max(0, Number(currentTime) - start || 0);
  const remaining = duration > 0 && started ? Math.max(0, Math.ceil(end - currentTime)) : 0;
  const progress = duration > 0 && started
    ? Math.max(0, Math.min(100, 100 * (Math.min(currentTime, end) - start) / duration))
    : 0;
  return { start, duration, elapsed, remaining, progress, started,
    open: duration > 0 && started && remaining > 0 };
}

// A result is eligible for a learner's leaderboard only if the learner
// actually submitted THIS poll and playback reached its recorded result.
// Skipping, timing out or seeking past the reveal cannot unlock it.
export function recordedPollLeaderboardEligible(poll, answer, currentTime) {
  return recordedPollHasAnswer(poll, answer) &&
    recordedPollRevealReady(poll, currentTime);
}

// Provider VPD already contains the HISTORICAL top-ten leaderboard. Once the
// learner submits this poll locally, these recorded ranks may be viewed
// immediately (as in PW). No answer means no ranks; no provider rows means no
// fabricated leaderboard. Correct-answer/vote-result UI still follows the
// original playback result timestamp via recordedPollLeaderboardEligible.
export function recordedPollRankingEligible(poll, answer) {
  return recordedPollHasAnswer(poll, answer) &&
    Array.isArray(poll?.leaderboard) && poll.leaderboard.length > 0;
}


// A PW recorded poll starts when playback first reaches its timeline event.
// Once started, the countdown uses wall time; seeking, pausing, or rewinding
// must never restart or extend the student's original voting window.
export function recordedPollWallClock(poll, startedAtMs, nowMs) {
  const duration = Math.max(0, Number(poll?.votingDurationSeconds) || 0);
  const start = Number(startedAtMs);
  const now = Number(nowMs);
  const started = Number.isFinite(start) && start > 0;
  const elapsed = started && Number.isFinite(now) ? Math.max(0, (now-start)/1000) : 0;
  const remaining = started ? Math.max(0, Math.ceil(duration-elapsed)) : 0;
  return { started, duration, elapsed, remaining,
    open: started && duration > 0 && elapsed < duration,
    ended: started && duration > 0 && elapsed >= duration };
}
