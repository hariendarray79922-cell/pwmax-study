// Device-local practice answers only. No credentials, provider votes or official submissions.
export const POLL_ANSWER_TTL_MS = 2 * 60 * 60 * 1000;

function safeSegment(input) {
  return String(input ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
}

export function pollViewerScope(cookieString = "") {
  const pair = String(cookieString).split(";").map(part => part.trim())
    .find(part => part.startsWith("pwmax_guest_random_id="));
  if (!pair) return "browser";
  const raw = pair.slice("pwmax_guest_random_id=".length);
  if (!raw) return "browser";
  // Non-cryptographic account partition; never store a phone number, JWT or raw randomId.
  let hash = 2166136261;
  for (const char of raw) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return "viewer-" + (hash >>> 0).toString(36);
}

export function pollStorageKey(batchId, lectureId, viewerScope = "browser") {
  const batch = safeSegment(batchId);
  const lecture = safeSegment(lectureId);
  if (!batch || !lecture) return "";
  return ["pwmax", "lecture-polls", "v2", safeSegment(viewerScope), batch, lecture].join(":");
}

export function normalizePollIntegerInput(input) {
  const raw = String(input ?? "").trim();
  if (!/^[+-]?\d{1,13}$/.test(raw)) return null;
  const numeric = Number(raw);
  return Number.isSafeInteger(numeric) ? String(numeric) : null;
}

// Decimal answers are accepted ONLY by the numerical-input UI. Integers use
// their stricter parser; storage preserves both in the existing v2 records.
export function normalizePollNumericalInput(input) {
  const raw = String(input ?? "").trim();
  if (!/^[+-]?\d{1,13}(?:\.\d{1,6})?$/.test(raw)) return null;
  const number = Number(raw);
  return Number.isFinite(number) && Math.abs(number) <= 9_999_999_999_999
    ? String(number) : null;
}

function validatedRecords(value, now) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result = {};
  for (const [pollId, answer] of Object.entries(value)) {
    if (!safeSegment(pollId) || !answer || typeof answer !== "object") continue;
    const expiresAt = Number(answer.expiresAt);
    const choices = Array.isArray(answer.choices)
      ? [...new Set(answer.choices.filter(n => Number.isInteger(n) && n >= 0 && n < 1000))]
      : [];
    const numericAnswer = typeof answer.numericAnswer === "string" ?
      normalizePollNumericalInput(answer.numericAnswer) : null;
    if ((!choices.length && numericAnswer === null) || choices.length > 30 ||
        !Number.isFinite(expiresAt) || expiresAt <= now ||
        expiresAt > now + POLL_ANSWER_TTL_MS) continue;
    const responseSeconds = Number(answer.responseSeconds);
    result[pollId] = {
      choices,
      ...(numericAnswer !== null ? {numericAnswer} : {}),
      responseSeconds: Number.isFinite(responseSeconds)
        ? Math.max(0, Math.min(3600, responseSeconds)) : 0,
      expiresAt
    };
  }
  return result;
}

export function readPollAnswers(storage, key, now = Date.now()) {
  if (!storage || !key) return {};
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const decoded = JSON.parse(raw);
    if (decoded?.version !== 2) return {};
    const records = validatedRecords(decoded.answers, now);
    // Prune expired entries on load.
    if (Object.keys(records).length !== Object.keys(decoded.answers || {}).length) {
      if (Object.keys(records).length) storage.setItem(key, JSON.stringify({version:2, answers:records}));
      else storage.removeItem(key);
    }
    return records;
  } catch {
    return {};
  }
}

export function writePollAnswer(storage, key, pollId, selected, responseSeconds, now = Date.now()) {
  const previous = readPollAnswers(storage, key, now);
  if (!key || !safeSegment(pollId) || !Array.isArray(selected) || !selected.length) return previous;
  // A submitted answer cannot be changed within its 2-hour local lock.
  if (previous[pollId]) return previous;
  const choices = [...new Set(selected.filter(n => Number.isInteger(n) && n >= 0 && n < 1000))];
  if (!choices.length || choices.length > 30) return previous;
  const next = {
    ...previous,
    [pollId]: {
      choices,
      responseSeconds: Number.isFinite(responseSeconds)
        ? Math.max(0, Math.min(3600, responseSeconds)) : 0,
      expiresAt: now + POLL_ANSWER_TTL_MS
    }
  };
  try {
    storage?.setItem(key, JSON.stringify({version:2, answers:next}));
  } catch {}
  return next;
}

export function writePollIntegerAnswer(storage, key, pollId, rawAnswer, responseSeconds, now = Date.now()) {
  const previous = readPollAnswers(storage, key, now);
  if (!key || !safeSegment(pollId) || previous[pollId]) return previous;
  const numericAnswer = normalizePollIntegerInput(rawAnswer);
  if (numericAnswer === null) return previous;
  const next = {
    ...previous,
    [pollId]: {
      choices: [],
      numericAnswer,
      responseSeconds: Number.isFinite(responseSeconds)
        ? Math.max(0, Math.min(3600, responseSeconds)) : 0,
      expiresAt: now + POLL_ANSWER_TTL_MS
    }
  };
  try { storage?.setItem(key, JSON.stringify({version:2,answers:next})); } catch {}
  return next;
}

export function writePollNumericalAnswer(storage, key, pollId, rawAnswer, responseSeconds, now = Date.now()) {
  const previous = readPollAnswers(storage, key, now);
  if (!key || !safeSegment(pollId) || previous[pollId]) return previous;
  const numericAnswer = normalizePollNumericalInput(rawAnswer);
  if (numericAnswer === null) return previous;
  const next = {
    ...previous,
    [pollId]: {
      choices: [],
      numericAnswer,
      responseSeconds: Number.isFinite(responseSeconds)
        ? Math.max(0, Math.min(3600, responseSeconds)) : 0,
      expiresAt: now + POLL_ANSWER_TTL_MS
    }
  };
  try { storage?.setItem(key, JSON.stringify({version:2,answers:next})); } catch {}
  return next;
}
