"use client";

// Device-local XP ledger. Server is contacted at most once per 72h while this
// browser is active (plus optional final sign-out sync). The server remains
// authoritative; locally displayed XP is provisional until acknowledged.
export type XpSnapshot = { total: number; name: string; at: number };
type PendingWatch = { contentId: string; minutes: number; maxMinutes: number };
type WatchBatch = { id: string; watch: Record<string, PendingWatch> };
type Assessment = { id: string; contentType: "test" | "dpp"; contentId: string;
  results: Array<{ questionId: string; correct: boolean }>; localAward: number };
type AssessmentHistory = { attempts: number; first: string[]; repeat: string[] };
type Ledger = { v: 2; syncedAt: number; requestId: string;
  assessments: Assessment[]; history: Record<string, AssessmentHistory> };

const SNAPSHOT_KEY = "pwmax:xp:snapshot:v1";
const WATCH_QUEUE_KEY = "pwmax:xp:watch-queue:v1";
const LEDGER_KEY = "pwmax:xp:local-ledger:v2";
const WATCH_SECONDS_PREFIX = "pwmax:xp:active-seconds:v1:";
const XP_EVENT = "pwmax_xp_update";
export const XP_SYNC_INTERVAL_MS = 3 * 24 * 60 * 60 * 1000;
const inFlightWatch = new Set<string>();
let flushPromise: Promise<number> | null = null;
const uid = () => {
  try { return crypto.randomUUID(); }
  catch { return String(Date.now()) + "-" + Math.random().toString(36).slice(2); }
};
const safeNumber = (v: unknown) => {
  const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
};
const storage = () => typeof window === "undefined" ? null : window.localStorage;
const emit = (snapshot: XpSnapshot) => {
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(XP_EVENT, { detail: snapshot }));
};

function readLedger(): Ledger {
  let parsed: Partial<Ledger> | null = null;
  try { parsed = JSON.parse(storage()?.getItem(LEDGER_KEY) || "null"); } catch {}
  if (parsed?.v === 2 && parsed.requestId && Number.isFinite(parsed.syncedAt)) {
    return { v: 2, syncedAt: safeNumber(parsed.syncedAt),
      requestId: String(parsed.requestId),
      assessments: Array.isArray(parsed.assessments) ? parsed.assessments : [],
      history: parsed.history && typeof parsed.history === "object" ? parsed.history : {} };
  }
  const fresh: Ledger = { v: 2, syncedAt: Date.now(), requestId: uid(),
    assessments: [], history: {} };
  try { storage()?.setItem(LEDGER_KEY, JSON.stringify(fresh)); } catch {}
  return fresh;
}
const writeLedger = (v: Ledger) => {
  try { storage()?.setItem(LEDGER_KEY, JSON.stringify(v)); } catch {}
};
function readWatchQueue(): WatchBatch[] {
  try {
    const parsed = JSON.parse(storage()?.getItem(WATCH_QUEUE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x.id === "string" && x.watch) : [];
  } catch { return []; }
}
function writeWatchQueue(queue: WatchBatch[]) {
  try { storage()?.setItem(WATCH_QUEUE_KEY, JSON.stringify(queue)); } catch {}
}
export function pendingWatchXp(contentId?: string) {
  return readWatchQueue().reduce((sum, batch) =>
    sum + Object.values(batch.watch || {}).reduce((sub, row) =>
      sub + (!contentId || row.contentId === contentId ? safeNumber(row.minutes) * 2 : 0), 0), 0);
}
export function pendingAssessmentXp() {
  return readLedger().assessments.reduce((sum, row) => sum + safeNumber(row.localAward), 0);
}
export function readXpSnapshot(): XpSnapshot {
  if (typeof window === "undefined") return { total: 0, name: "PW MAX User", at: 0 };
  let parsed: any = null;
  try { parsed = JSON.parse(storage()?.getItem(SNAPSHOT_KEY) || "null"); } catch {}
  return { total: safeNumber(parsed?.total) + pendingWatchXp() + pendingAssessmentXp(),
    name: String(parsed?.name || "PW MAX User"), at: safeNumber(parsed?.at) };
}
export function syncXpSnapshot(total: unknown, name?: unknown): XpSnapshot {
  const before = readXpSnapshot();
  const row = { total: safeNumber(total), name: String(name || before.name), at: Date.now() };
  try { storage()?.setItem(SNAPSHOT_KEY, JSON.stringify(row)); } catch {}
  const display = readXpSnapshot();
  emit(display);
  return display;
}
export function subscribeXp(listener: (snapshot: XpSnapshot) => void) {
  if (typeof window === "undefined") return () => {};
  const callback = (event: Event) => listener((event as CustomEvent<XpSnapshot>).detail || readXpSnapshot());
  window.addEventListener(XP_EVENT, callback);
  return () => window.removeEventListener(XP_EVENT, callback);
}
export function queueWatchMinute(contentIdRaw: string, maxMinutesRaw: number) {
  if (!storage()) return;
  const contentId = String(contentIdRaw || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0,180);
  if (!contentId) return;
  readLedger(); // Establish the first 72-hour sync window.
  const cap = Math.max(1, Math.min(1440, safeNumber(maxMinutesRaw) || 240));
  const queue = readWatchQueue();
  let batch = queue[queue.length - 1];
  if (!batch || inFlightWatch.has(batch.id)) {
    batch = { id: uid(), watch: {} }; queue.push(batch);
  }
  const row = batch.watch[contentId] || { contentId, minutes: 0, maxMinutes: cap };
  // Local lifetime cap is also enforced in the persisted active-seconds ledger.
  row.minutes = Math.min(cap, safeNumber(row.minutes) + 1);
  row.maxMinutes = cap;
  batch.watch[contentId] = row;
  writeWatchQueue(queue);
  emit(readXpSnapshot());
  // Purely local until 72-hour checkpoint; never POST per watched minute.
  void flushXpQueue().catch(() => 0);
}

/** Count actual active playback WALL time. Seeking, stalls, hidden tab or pause
 * never produces credit. 60 accumulated real seconds => 2 provisional XP.
 * This is not cryptographic proof of watching; the server controls final XP.
 */
export function recordActivePlayback(contentId: string, seconds: number, maxMinutes: number) {
  const cleanId = String(contentId || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0,180);
  const elapsed = Math.max(0, Math.min(6, Number(seconds) || 0));
  if (!storage() || !cleanId || elapsed <= 0) return 0;
  const key = WATCH_SECONDS_PREFIX + cleanId;
  let entry: { seconds: number; credited: number } = { seconds: 0, credited: 0 };
  try {
    const prev = JSON.parse(storage()?.getItem(key) || "{}");
    entry = { seconds: Math.max(0, Number(prev.seconds) || 0),
      credited: safeNumber(prev.credited) };
  } catch {}
  const cap = Math.max(1, Math.min(1440, safeNumber(maxMinutes) || 240));
  const cumulative = Math.min(cap * 60, entry.seconds + elapsed);
  const earnedMinutes = Math.max(0, Math.floor(cumulative / 60) - entry.credited);
  entry.seconds = cumulative;
  entry.credited += earnedMinutes;
  try { storage()?.setItem(key, JSON.stringify(entry)); } catch {}
  for (let i=0;i<earnedMinutes;i++) queueWatchMinute(cleanId,cap);
  return earnedMinutes * 2;
}

export async function awardAssessmentXp(input: {
  contentType: "test" | "dpp";
  contentId: string;
  results: Array<{ questionId: string; correct: boolean }>;
}) {
  if (!storage()) return { awarded: 0, totalXp: 0 };
  const contentId = String(input.contentId || "").replace(/[^a-zA-Z0-9._:-]/g,"").slice(0,180);
  if (!contentId) return { awarded: 0, totalXp: readXpSnapshot().total };
  const ledger = readLedger();
  const kind = input.contentType === "dpp" ? "dpp" : "test";
  const key = kind + ":" + contentId;
  const previous = ledger.history[key] || { attempts: 0, first: [], repeat: [] };
  const correct = new Set(input.results.filter(r=>r.correct === true)
    .map(r=>String(r.questionId||"").replace(/[^a-zA-Z0-9._:-]/g,"").slice(0,160)).filter(Boolean));
  const fresh = previous.attempts === 0;
  const awardedIds = new Set(fresh ? previous.first : previous.repeat);
  let gained = 0;
  for (const questionId of correct) if (!awardedIds.has(questionId)) {
    awardedIds.add(questionId);
    gained += fresh ? 3 : 1; // Matches existing server first/re-attempt policy.
  }
  ledger.history[key] = { attempts: previous.attempts + 1,
    first: fresh ? [...awardedIds].slice(-300) : previous.first,
    repeat: fresh ? previous.repeat : [...awardedIds].slice(-300) };
  ledger.assessments.push({ id: uid(), contentType: kind, contentId,
    results: input.results.slice(0,300).map(r=>({questionId:String(r.questionId||""),correct:r.correct===true})),
    localAward: gained });
  writeLedger(ledger);
  const display = readXpSnapshot();
  emit(display);
  // One batched POST only when the three-day window has elapsed.
  void flushXpQueue().catch(() => 0);
  return { awarded: gained, totalXp: display.total };
}

async function postXp(body: unknown) {
  const response = await fetch("/api/xp/award", {
    method: "POST", credentials: "include", cache: "no-store",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success === false ||
      !Number.isFinite(Number(data?.totalXp)))
    throw Error(String(data?.message || "XP sync failed"));
  return data;
}

/** One scheduled sync at >=72h since last successful sync.
 * Excessively large offline queues are chunked only at this checkpoint.
 */
export async function flushXpQueue(options: { force?: boolean; keepalive?: boolean } = {}): Promise<number> {
  if (!storage()) return 0;
  if (flushPromise) return flushPromise;
  const ledger = readLedger();
  if (!options.force && Date.now() - ledger.syncedAt < XP_SYNC_INTERVAL_MS) return 0;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
  flushPromise = (async () => {
    let awarded = 0;
    for (let round=0;round<20;round++) {
      const snapshot = readLedger();
      // Server processes at most 100 watch rows. Split a large local batch
      // without ever silently dropping entries beyond the server's limit.
      const watch: WatchBatch[] = [];
      let watchRows = 0;
      for (const b of readWatchQueue()) {
        if (inFlightWatch.has(b.id) || watchRows >= 100) break;
        const portion = Object.entries(b.watch || {}).slice(0,100-watchRows);
        if (portion.length) {
          watch.push({ id:b.id, watch:Object.fromEntries(portion) });
          watchRows += portion.length;
        }
      }
      const assessments = snapshot.assessments.slice(0,100);
      if (!watch.length && !assessments.length) break;
      const id = snapshot.requestId;
      watch.forEach(b=>inFlightWatch.add(b.id));
      try {
        const data = await postXp({
          requestId: id,
          watch: watch.flatMap(b=>Object.values(b.watch || {})),
          assessments: assessments.map(a=>({
            contentType: a.contentType, contentId: a.contentId, results: a.results
          }))
        });
        const watchedRows = new Map(watch.map(b=>[b.id,new Set(Object.keys(b.watch))]));
        const assessmentIds = new Set(assessments.map(a=>a.id));
        writeWatchQueue(readWatchQueue().map(b=>{
          const consumed = watchedRows.get(b.id);
          return consumed ? { ...b, watch:Object.fromEntries(
            Object.entries(b.watch).filter(([key])=>!consumed.has(key))) } : b;
        }).filter(b=>Object.keys(b.watch).length > 0));
        const current = readLedger();
        current.assessments = current.assessments.filter(a=>!assessmentIds.has(a.id));
        current.requestId = uid();
        current.syncedAt = Date.now();
        writeLedger(current);
        // Server is authoritative, local ledger only adds still-pending XP.
        syncXpSnapshot(data.totalXp);
        awarded += safeNumber(data.awarded);
      } catch {
        break; // Preserve exactly the same requestId for safe retry.
      } finally {
        watch.forEach(b=>inFlightWatch.delete(b.id));
      }
    }
    return awarded;
  })();
  try { return await flushPromise; }
  finally { flushPromise = null; }
}
export async function fetchXpProfile() {
  if (typeof window === "undefined") return null;
  await flushXpQueue();
  const snapshot = readXpSnapshot();
  // No profile Worker GET during the 3-day window after previous sync/read.
  if (snapshot.at > 0 && Date.now() - snapshot.at < XP_SYNC_INTERVAL_MS)
    return { name: snapshot.name, snapshot };
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return { name: snapshot.name, snapshot };
  try {
    const res = await fetch("/api/xp/profile", {
      method: "GET", credentials: "include", cache: "no-store",
      headers: { accept: "application/json" }
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success !== true) return null;
    const next = syncXpSnapshot(data.profile?.xp, data.profile?.name);
    return { ...data.profile, snapshot: next };
  } catch { return null; }
}
export async function logoutAndClearPwmax() {
  // Explicit logout is the exception to the 72-hour schedule, to avoid
  // silently losing unsent XP when device storage is wiped.
  await flushXpQueue({ force: true });
  if (readWatchQueue().length || readLedger().assessments.length) {
    throw new Error("XP offline data not synchronized. Reconnect before logging out.");
  }
  try { await fetch("/api/auth/logout?next=/", {
    method: "POST", credentials: "include", cache: "no-store",
    redirect: "manual", keepalive: true }); } catch {}
  if (typeof window !== "undefined") {
    try { localStorage.clear(); } catch {}
    try { sessionStorage.clear(); } catch {}
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(key=>caches.delete(key)));
      }
    } catch {}
    try {
      document.cookie.split(";").forEach(cookie=>{
        const name=cookie.split("=")[0]?.trim();
        if(name)document.cookie=`${name}=; Path=/; Max-Age=0; SameSite=Lax`;
      });
    } catch {}
    window.location.replace("https://pwmax.live/api/auth/logout?next=/");
  }
}
