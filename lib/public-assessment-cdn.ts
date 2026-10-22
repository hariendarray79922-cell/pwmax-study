// CDN-first read from the existing R2 bucket.
// The public object is a STRICT allowlisted, answer-free question snapshot.
// Answer keys and solutions must never be exposed over this public hostname.
const R2_BASE = "https://qcdn.pwmax.live/public/assessments";
const ID = /^[a-f0-9]{24}$/;
const ALLOWED_ROOT = new Set(["success","source","flow","batchId","testId","kind",
  "mappingId","questionCount","renderableQuestionCount","answerKeyReady","previewCached","language","data"]);
const ALLOWED_DATA = new Set(["v","k","i","b","n","lg","du","q","r"]);
const ALLOWED_Q = new Set(["i","q","t","m","o","p","n"]);
const ALLOWED_OPTION = new Set(["i","t","m"]);
const PRIVATE_KEY = /(answer|correct|solution|mapping|attempt|submitted|token|password|authoriz|private|student|score|result|secret|email)/i;

function onlyKeys(record: any, allowed: Set<string>): boolean {
  return !!record && typeof record === "object" && !Array.isArray(record) &&
    Object.keys(record).every(key => allowed.has(key));
}
function safeDisplay(value: any, depth = 0): boolean {
  if (depth > 7) return false;
  if (value == null || typeof value === "number" || typeof value === "boolean") return true;
  if (typeof value === "string") return value.length <= 30_000;
  if (Array.isArray(value)) return value.length <= 100 && value.every(item => safeDisplay(item,depth+1));
  if (typeof value !== "object") return false;
  const entries = Object.entries(value);
  return entries.length <= 20 &&
    entries.every(([key, v]) => !PRIVATE_KEY.test(key) && safeDisplay(v,depth+1));
}

export function isApprovedPublicAssessment(value: any, batch: string, test: string, kind: "test" | "dpp"): boolean {
  // Fail closed: never accept a publicly served Preview, even if the frontend
  // promises to hide answers until Submit. DevTools exposes the entire body.
  if (!ID.test(batch) || !ID.test(test) || !onlyKeys(value, ALLOWED_ROOT) ||
      value.success !== true || value.answerKeyReady !== false ||
      value.mappingId !== "" || typeof value.flow !== "string" ||
      !value.flow.endsWith("-attempt-public") ||
      value.batchId !== batch || value.testId !== test || value.kind !== kind ||
      !onlyKeys(value.data, ALLOWED_DATA) || value.data.v !== 1 ||
      value.data.r !== 0 || value.data.i !== test || value.data.b !== batch ||
      value.data.k !== (kind === "dpp" ? "d" : "t") ||
      (value.data.du !== undefined && (!Number.isSafeInteger(value.data.du) ||
        value.data.du < 1 || value.data.du > 1440)) ||
      !Array.isArray(value.data.q) || value.data.q.length < 1 ||
      value.data.q.length > 1000) return false;
  return value.data.q.every((q: any) =>
    onlyKeys(q, ALLOWED_Q) && (q.i === undefined || typeof q.i === "string") &&
    ["q","t","m"].every(k => q[k] === undefined || safeDisplay(q[k])) &&
    (q.o === undefined || (Array.isArray(q.o) && q.o.length <= 100 &&
      q.o.every((option: any) => onlyKeys(option, ALLOWED_OPTION) &&
        ["t","m"].every(k => option[k] === undefined || safeDisplay(option[k]))))));
}

export async function tryApprovedAssessmentCdn(params: URLSearchParams):
  Promise<{res: Response; data: unknown} | null> {
  // Default to CDN-first for public questions; emergency opt-out.
  if (process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN === "0" ||
      params.get("mode") !== "attempt") return null;
  const batch = params.get("batchid") || params.get("batchId") || "";
  const test = params.get("testid") || params.get("testId") || "";
  const kind: "test" | "dpp" = params.get("source") === "dpp" ? "dpp" : "test";
  if (!ID.test(batch) || !ID.test(test)) return null;
  const url = R2_BASE + "/" + batch + "/" + kind + "/" + test + ".json";
  try {
    const res = await fetch(url, {
      method: "GET", mode: "cors", credentials: "omit",
      headers: { Accept: "application/json" },
      cache: "default", signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    return isApprovedPublicAssessment(data,batch,test,kind) ? {res,data} : null;
  } catch {
    // Keep legacy authenticated API fully functional on network/CDN failures.
    return null;
  }
}


/**
 * On the first CDN/R2 404 the authenticated Worker supplies and publishes Q.
 * Re-read the public CDN URL once after that successful fallback so this very
 * first open can consume the same Q-only object that subsequent opens use.
 *
 * Mapping/cohort/schedule IDs belong ONLY to the authenticated Worker's
 * response, never the shared R2 object. Preserve them in browser memory for
 * the student's eventual real PW Submit.
 */
export function mergePublishedQuestionsWithWorkerContext(worker: any, publicCdn: any): any | null {
  if (worker?.success !== true || worker?.submitted === true ||
      worker?.answerKeyReady === true || worker?.data?.r !== 0 ||
      publicCdn?.success !== true || publicCdn?.answerKeyReady !== false ||
      publicCdn?.data?.r !== 0 ||
      worker.batchId !== publicCdn.batchId ||
      worker.testId !== publicCdn.testId ||
      worker.kind !== publicCdn.kind) return null;

  const original = worker.data.q;
  const cached = publicCdn.data.q;
  if (!Array.isArray(original) || !Array.isArray(cached) ||
      original.length !== cached.length || !original.length ||
      !original.every((q: any, i: number) =>
        typeof q?.i === "string" && q.i === cached[i]?.i)) return null;

  const result = { ...publicCdn };
  for (const field of ["mappingId","cohortId","batchScheduleId","subjectId"] as const) {
    const value = worker[field];
    if (typeof value === "string" && value) result[field] = value;
  }
  // The backend may have recovered duration from PW during START/RESUME.
  const workerDuration = worker.data.du;
  if (!Number.isSafeInteger(result.data.du) &&
      Number.isSafeInteger(workerDuration) &&
      workerDuration > 0 && workerDuration <= 1440) {
    result.data = { ...result.data, du: workerDuration };
  }
  // This merged object exists only in React memory, NOT in R2/CDN.
  return result;
}
