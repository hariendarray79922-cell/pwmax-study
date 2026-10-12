"use client";

// XP is deliberately device-local. No XP endpoint, D1 write, or timed sync.
// It is for personal study feedback only: browser storage is editable and
// clearing site data or changing devices permanently loses this XP.
export type XpSnapshot = { total: number; name: string; at: number };
type AssessmentHistory = { attempts: number; first: string[]; repeat: string[] };
type LegacyLedger = { v: 2; syncedAt?: number; requestId?: string;
  assessments?: Array<{ localAward?: number }>;
  history: Record<string, AssessmentHistory> };

const LOCAL_KEY = "pwmax:xp:device-only:v1";
const LEGACY_SNAPSHOT_KEY = "pwmax:xp:snapshot:v1";
const LEGACY_WATCH_QUEUE_KEY = "pwmax:xp:watch-queue:v1";
const LEDGER_KEY = "pwmax:xp:local-ledger:v2";
const WATCH_SECONDS_PREFIX = "pwmax:xp:active-seconds:v1:";
const WATCH_MINUTES_PREFIX = "pwmax:xp:device-minutes:v1:";
const XP_EVENT = "pwmax_xp_update";

const safeNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
};
const storage = () => typeof window === "undefined" ? null : window.localStorage;
const parse = (value: string | null): any => {
  try { return JSON.parse(value || "null"); } catch { return null; }
};
const emit = (snapshot: XpSnapshot) => {
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(XP_EVENT, { detail: snapshot }));
};

function readLedger(): LegacyLedger {
  const existing = parse(storage()?.getItem(LEDGER_KEY) || null);
  return { v: 2, history: existing?.history && typeof existing.history === "object"
    ? existing.history : {}, assessments: Array.isArray(existing?.assessments)
      ? existing.assessments : [] };
}
function writeLedger(ledger: LegacyLedger) {
  try { storage()?.setItem(LEDGER_KEY, JSON.stringify(ledger)); } catch {}
}

function readLocal(): XpSnapshot {
  const store = storage();
  if (!store) return { total: 0, name: "PW MAX User", at: 0 };
  const previous = parse(store.getItem(LOCAL_KEY));
  if (previous && Number.isFinite(Number(previous.total)) && Number(previous.total) >= 0) {
    return { total: safeNumber(previous.total),
      name: String(previous.name || "PW MAX User"), at: safeNumber(previous.at) };
  }

  // One-time upgrade: preserve the old saved total PLUS 72h XP not yet synced.
  const old = parse(store.getItem(LEGACY_SNAPSHOT_KEY));
  const oldQueue = parse(store.getItem(LEGACY_WATCH_QUEUE_KEY));
  const ledger = readLedger();
  const pendingWatch = Array.isArray(oldQueue) ? oldQueue.reduce((sum: number, b: any) =>
    sum + Object.values(b?.watch || {}).reduce((s: number, row: any) =>
      s + safeNumber(row?.minutes) * 2, 0), 0) : 0;
  const pendingAssessment = (ledger.assessments || []).reduce((sum, row) =>
    sum + safeNumber(row?.localAward), 0);
  const snapshot: XpSnapshot = {
    total: safeNumber(old?.total) + pendingWatch + pendingAssessment,
    name: String(old?.name || "PW MAX User"),
    at: Date.now()
  };
  try {
    // Only delete the old pending queues after the migrated total is durable.
    store.setItem(LOCAL_KEY, JSON.stringify(snapshot));
    store.removeItem(LEGACY_WATCH_QUEUE_KEY);
    ledger.assessments = [];
    writeLedger(ledger);
  } catch {}
  return snapshot;
}

export function readXpSnapshot(): XpSnapshot { return readLocal(); }
// Kept for older consumers; only updates device storage (never the server).
export function syncXpSnapshot(total: unknown, name?: unknown): XpSnapshot {
  const before = readLocal();
  const next = { total: safeNumber(total), name: String(name || before.name), at: Date.now() };
  try { storage()?.setItem(LOCAL_KEY, JSON.stringify(next)); } catch {}
  emit(next);
  return next;
}
function addXp(amount: number) {
  const old = readLocal();
  if (amount <= 0) return old;
  return syncXpSnapshot(old.total + safeNumber(amount), old.name);
}
export function subscribeXp(listener: (snapshot: XpSnapshot) => void) {
  if (typeof window === "undefined") return () => {};
  const onXp = (event: Event) =>
    listener((event as CustomEvent<XpSnapshot>).detail || readXpSnapshot());
  const onStorage = (event: StorageEvent) => {
    if (event.key === LOCAL_KEY) listener(readXpSnapshot());
  };
  window.addEventListener(XP_EVENT, onXp);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(XP_EVENT, onXp);
    window.removeEventListener("storage", onStorage);
  };
}
// Compatibility exports: nothing remains queued for the database.
export function pendingWatchXp(_contentId?: string) { return 0; }
export function pendingAssessmentXp() { return 0; }
export async function flushXpQueue(_options: { force?: boolean; keepalive?: boolean } = {}) {
  return 0; // No 72h sync, no POST, not even on logout.
}
export function queueWatchMinute(contentIdRaw: string, maxMinutesRaw: number) {
  const store = storage();
  if (!store) return;
  const contentId = String(contentIdRaw || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 180);
  if (!contentId) return;
  const cap = Math.max(1, Math.min(1440, safeNumber(maxMinutesRaw) || 240));
  const key = WATCH_MINUTES_PREFIX + contentId;
  const credited = safeNumber(store.getItem(key));
  if (credited >= cap) return;
  try { store.setItem(key, String(credited + 1)); } catch { return; }
  addXp(2);
}

/** Full minute of active, visible video = 2 local XP. Seeking/stalling checks
 * are in watch/page.tsx. Local XP is NOT proof of watch-time for prizes/ranks. */
export function recordActivePlayback(contentId: string, seconds: number, maxMinutes: number) {
  const store = storage();
  const cleanId = String(contentId || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 180);
  const elapsed = Math.max(0, Math.min(6, Number(seconds) || 0));
  if (!store || !cleanId || elapsed <= 0) return 0;
  const key = WATCH_SECONDS_PREFIX + cleanId;
  const old = parse(store.getItem(key));
  const cap = Math.max(1, Math.min(1440, safeNumber(maxMinutes) || 240));
  const previousSeconds = Math.max(0, Number(old?.seconds) || 0);
  const credited = safeNumber(old?.credited);
  const secondsNow = Math.min(cap * 60, previousSeconds + elapsed);
  const gainedMinutes = Math.max(0, Math.floor(secondsNow / 60) - credited);
  try { store.setItem(key, JSON.stringify({
    seconds: secondsNow, credited: credited + gainedMinutes
  })); } catch { return 0; }
  const before = readXpSnapshot().total;
  for (let i = 0; i < gainedMinutes; i++) queueWatchMinute(cleanId, cap);
  return readXpSnapshot().total - before;
}

export async function awardAssessmentXp(input: {
  contentType: "test" | "dpp";
  contentId: string;
  results: Array<{ questionId: string; correct: boolean }>;
}) {
  if (!storage()) return { awarded: 0, totalXp: 0 };
  readLocal(); // migrate legacy pending XP before updating attempt history
  const contentId = String(input.contentId || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 180);
  if (!contentId) return { awarded: 0, totalXp: readXpSnapshot().total };
  const kind = input.contentType === "dpp" ? "dpp" : "test";
  const ledger = readLedger();
  const key = kind + ":" + contentId;
  const previous = ledger.history[key] || { attempts: 0, first: [], repeat: [] };
  const correct = new Set(input.results.filter(r => r.correct === true)
    .map(r => String(r.questionId || "").replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 160))
    .filter(Boolean));
  const fresh = previous.attempts === 0;
  const awardedIds = new Set(fresh ? previous.first : previous.repeat);
  let gained = 0;
  for (const questionId of correct) if (!awardedIds.has(questionId)) {
    awardedIds.add(questionId);
    gained += fresh ? 3 : 1;
  }
  ledger.history[key] = { attempts: previous.attempts + 1,
    first: fresh ? [...awardedIds].slice(-300) : previous.first,
    repeat: fresh ? previous.repeat : [...awardedIds].slice(-300) };
  writeLedger(ledger);
  return { awarded: gained, totalXp: addXp(gained).total };
}

export async function fetchXpProfile() {
  if (typeof window === "undefined") return null;
  const snapshot = readXpSnapshot();
  return { name: snapshot.name, snapshot }; // No /api/xp/profile GET.
}

export async function logoutAndClearPwmax() {
  // Keep only device XP, attempt history and watch caps across logout.
  // This XP belongs to this browser, not to a securely identified account.
  readXpSnapshot();
  try { await fetch("/api/auth/logout?next=/", {
    method: "POST", credentials: "include", cache: "no-store",
    redirect: "manual", keepalive: true
  }); } catch {}
  if (typeof window !== "undefined") {
    try {
      const store = window.localStorage;
      const retained: Array<[string, string]> = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key || !(key === LOCAL_KEY || key === LEDGER_KEY ||
            key.startsWith(WATCH_SECONDS_PREFIX) || key.startsWith(WATCH_MINUTES_PREFIX))) continue;
        const value = store.getItem(key);
        if (value === null) continue;
        if (key === LOCAL_KEY) {
          const row = readXpSnapshot();
          retained.push([key, JSON.stringify({ ...row, name: "PW MAX User" })]);
        } else retained.push([key, value]);
      }
      store.clear();
      for (const [key, value] of retained) store.setItem(key, value);
    } catch {}
    try { window.sessionStorage.clear(); } catch {}
    try {
      if ("caches" in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map(key => window.caches.delete(key)));
      }
    } catch {}
    try {
      document.cookie.split(";").forEach(cookie => {
        const name = cookie.split("=")[0]?.trim();
        if (name) document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
      });
    } catch {}
    window.location.replace("https://pwmax.live/api/auth/logout?next=/");
  }
}
