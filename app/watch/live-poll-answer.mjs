// Local feedback from PW-confirmed live poll result data.
// Never infer a correct option from the learner's vote or empty provider data.
export function livePollOutcome(poll, saved) {
  if (!poll || !saved || poll.isResultGenerated !== true) return "pending";
  const type = String(poll.type || "");
  if (type === "THUMBS") return "voted";
  if (type === "INTEGER" || type === "NUMERICAL") {
    const correct = poll.correctNumericAnswer;
    if (correct === null || correct === undefined || correct === "") return "pending";
    const value = saved.numericAnswer;
    if (value === null || value === undefined || value === "") return "pending";
    const a = Number(value), b = Number(correct);
    return Number.isFinite(a) && Number.isFinite(b) && a === b ? "correct" : "wrong";
  }
  const correct = Array.isArray(poll.correctOptionIds) ?
    poll.correctOptionIds.filter(Number.isSafeInteger) : [];
  if (!correct.length) return "pending";
  const picked = Array.isArray(saved.choices) ?
    saved.choices.filter(Number.isSafeInteger) : [];
  if (!picked.length) return "pending";
  const a = [...new Set(correct)].sort((x,y)=>x-y);
  const b = [...new Set(picked)].sort((x,y)=>x-y);
  return a.length === b.length && a.every((x,i)=>x===b[i]) ? "correct" : "wrong";
}


// When the active-poll endpoint temporarily returns an empty list just after
// voting closes, retain the previous poll for a bounded official-result window.
// It does not infer or publish a correct answer from a student's early vote.
export function livePollAwaitResult(endAtMs,now=Date.now(),graceMs=5*60_000) {
  return Number.isFinite(endAtMs) && endAtMs > 0 &&
    Number.isFinite(now) && now < endAtMs + graceMs;
}
