// Default-on public metadata CDN with existing API fallback. Disable via ?publicSubjectsPilot=0.
// Never read, expose, or cache login data, Test/DPP answers, or user profiles.
const PILOT_KEY = "pwmax:public-subjects-pilot:v1";
const VALID_ID = /^[a-f0-9]{24}$/;

export function subjectsPilotEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const mode = new URLSearchParams(window.location.search).get("publicSubjectsPilot");
    // Public-only R2/VPS read is on by default; explicit opt-out persists for
    // this browser session. Any cache miss, CORS or schema problem falls back
    // to the existing PW Max API without moving protected content.
    if (mode === "1" || mode === "0") window.sessionStorage.setItem(PILOT_KEY, mode);
    return window.sessionStorage.getItem(PILOT_KEY) !== "0";
  } catch {
    return false;
  }
}

function cleanRow(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const row = input as Record<string, unknown>;
  const id = String(row.batchSubjectId || row.subjectId || row.id || "");
  const name = String(row.name || row.title || row.subject || "").trim().slice(0, 180);
  if (!VALID_ID.test(id) || !name) return null;
  const number = (value: unknown) => {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000 ? n : 0;
  };
  return {
    id, subjectId: id, batchSubjectId: id, name, title: name,
    subject: typeof row.subject === "string" ? row.subject.slice(0, 180) : name,
    slug: typeof row.slug === "string" ? row.slug.slice(0, 180) : "",
    displayOrder: number(row.displayOrder),
    tagCount: number(row.tagCount),
    lectureCount: number(row.lectureCount),
    isResources: row.isResources === true,
  };
}

async function safePublicResponse(uri: string, batchId: string, signal?: AbortSignal) {
  const response = await fetch(uri, {
    method: "GET", credentials: "omit", cache: "no-cache",
    headers: { Accept: "application/json" }, signal
  });
  if (!response.ok) return null;
  const raw = await response.json().catch(() => null);
  if (!raw || raw.success !== true || raw.batchId !== batchId) return null;
  const inputs = Array.isArray(raw.items) ? raw.items : raw.data;
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 250) return null;
  const items = inputs.map(cleanRow);
  if (items.some((x) => !x)) return null;
  if (new Set(items.map((x) => x!.id)).size !== items.length) return null;
  // Minimal display-safe payload; no upstream token metadata is propagated.
  return { success: true, batchId, requestedId: batchId, items, data: items, subjects: items };
}

export async function tryPublicBatchSubjectsPilot(batchId: string, signal?: AbortSignal) {
  if (!subjectsPilotEnabled() || !VALID_ID.test(batchId)) return null;

  // A missing prewarmed R2 object is a normal situation, not an error.
  const locations = [
    `https://stage-r2.pwmax.live/public/batch-subjects/${batchId}.json`,
    `https://stage-data.pwmax.live/v1/subjects/${batchId}.json`,
  ];
  for (const location of locations) {
    if (signal?.aborted) return null;
    try {
      const result = await safePublicResponse(location, batchId, signal);
      if (result) return result;
    } catch {
      if (signal?.aborted) return null;
    }
  }
  // Caller must retry its existing PW Max public API on failure.
  return null;
}
