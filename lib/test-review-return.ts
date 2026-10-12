/**
 * A one-time, short-lived UI-navigation bookmark for returning from a
 * reviewed Test/DPP question's solution video. Never store solution keys,
 * question bodies, tokens or test submissions here.
 */
export type ReviewReturnSnapshot = {
  savedAt: number;
  index: number;
  questionId: string;
  language: string;
  selectedAnswers: Record<string, string>;
};
type ReturnStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const TTL_MS = 10 * 60 * 1000;
const MAX_ANSWERS = 300;
const TOKEN = /^[A-Za-z0-9_-]{1,130}$/;

export function reviewReturnKey(batchId: string, testId: string) {
  return `pwmax:review-video-return:v1:${encodeURIComponent(batchId)}:${encodeURIComponent(testId)}`;
}

export function saveReviewReturn(
  store: ReturnStorage,
  key: string,
  value: Omit<ReviewReturnSnapshot, "savedAt">,
  now = Date.now()
) {
  const answers: Record<string, string> = {};
  // Store only the student's selected option IDs, never any answer key.
  for (const [id, option] of Object.entries(value.selectedAnswers || {}).slice(0, MAX_ANSWERS)) {
    if (TOKEN.test(id) && TOKEN.test(option)) answers[id] = option;
  }
  store.setItem(key, JSON.stringify({
    savedAt: now,
    index: Math.max(0, Math.min(2999, Math.trunc(value.index) || 0)),
    questionId: String(value.questionId || "").slice(0, 130),
    language: String(value.language || "en").slice(0, 24),
    selectedAnswers: answers,
  } satisfies ReviewReturnSnapshot));
}

export function takeReviewReturn(
  store: ReturnStorage,
  key: string,
  now = Date.now()
): ReviewReturnSnapshot | null {
  const raw = store.getItem(key);
  if (!raw) return null;
  store.removeItem(key); // one-time; ordinary later visits must start normally
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const value = data as Partial<ReviewReturnSnapshot>;
    if (!Number.isFinite(value.savedAt) || (value.savedAt as number) > now + 5000 ||
        now - (value.savedAt as number) > TTL_MS ||
        !Number.isInteger(value.index) || (value.index as number) < 0 || (value.index as number) > 2999 ||
        typeof value.questionId !== "string" || value.questionId.length > 130 ||
        typeof value.language !== "string" || value.language.length > 24) return null;
    const answers = value.selectedAnswers;
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;
    const selectedAnswers: Record<string,string> = {};
    for (const [id, option] of Object.entries(answers).slice(0, MAX_ANSWERS)) {
      if (TOKEN.test(id) && typeof option === "string" && TOKEN.test(option)) selectedAnswers[id] = option;
    }
    return { savedAt: value.savedAt as number, index: value.index as number,
      questionId: value.questionId, language: value.language, selectedAnswers };
  } catch {
    return null;
  }
}

/** Only return to this app's test review; never trust an arbitrary returnTo URL. */
export function safeTestReturnPath(raw: string, origin: string) {
  if (!raw.startsWith("/study/tests/") || raw.length > 4096 || raw.startsWith("//")) return "";
  try {
    const parsed = new URL(raw, origin);
    if (parsed.origin !== origin ||
        !/^\/study\/tests\/[A-Za-z0-9_-]{1,150}\/?$/.test(parsed.pathname)) return "";
    return parsed.pathname + parsed.search;
  } catch {
    return "";
  }
}
