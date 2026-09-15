"use client";

export type XpSnapshot = { total: number; name: string; at: number };
type PendingWatch = { contentId: string; minutes: number; maxMinutes: number };
type WatchBatch = { id: string; watch: Record<string, PendingWatch> };

const SNAPSHOT_KEY = "pwmax:xp:snapshot:v1";
const WATCH_QUEUE_KEY = "pwmax:xp:watch-queue:v1";
const XP_EVENT = "pwmax_xp_update";
let flushingWatchId = "";
let flushPromise: Promise<number> | null = null;

function uid() {
  try { return crypto.randomUUID(); }
  catch { return `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}

function safeNumber(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

function emit(snapshot: XpSnapshot) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(XP_EVENT, { detail: snapshot }));
}

export function readXpSnapshot(): XpSnapshot {
  if (typeof window === "undefined") return { total: 0, name: "PW MAX User", at: 0 };
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return {
      total: safeNumber(parsed?.total),
      name: String(parsed?.name || "PW MAX User"),
      at: safeNumber(parsed?.at),
    };
  } catch { return { total: 0, name: "PW MAX User", at: 0 }; }
}

export function syncXpSnapshot(total: unknown, name?: unknown): XpSnapshot {
  const previous = readXpSnapshot();
  const snapshot: XpSnapshot = {
    total: safeNumber(total),
    name: String(name || previous.name || "PW MAX User"),
    at: Date.now(),
  };
  if (typeof window !== "undefined") {
    try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot)); } catch {}
    emit(snapshot);
  }
  return snapshot;
}

export function subscribeXp(listener: (snapshot: XpSnapshot) => void) {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<XpSnapshot>).detail || readXpSnapshot());
  window.addEventListener(XP_EVENT, handler);
  return () => window.removeEventListener(XP_EVENT, handler);
}

function readWatchQueue(): WatchBatch[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(WATCH_QUEUE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x === "object" && x.id && x.watch) : [];
  } catch { return []; }
}

function writeWatchQueue(queue: WatchBatch[]) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(WATCH_QUEUE_KEY, JSON.stringify(queue.slice(-8))); } catch {}
}

export function queueWatchMinute(contentIdRaw: string, maxMinutesRaw: number) {
  if (typeof window === "undefined") return;
  const contentId = String(contentIdRaw || "").trim();
  if (!contentId) return;
  const maxMinutes = Math.max(1, Math.min(1440, safeNumber(maxMinutesRaw) || 240));
  const queue = readWatchQueue();
  let batch = queue[queue.length - 1];
  if (!batch || batch.id === flushingWatchId) {
    batch = { id: uid(), watch: {} };
    queue.push(batch);
  }
  const current = batch.watch[contentId] || { contentId, minutes: 0, maxMinutes };
  current.minutes = Math.min(240, safeNumber(current.minutes) + 1);
  current.maxMinutes = Math.max(safeNumber(current.maxMinutes), maxMinutes);
  batch.watch[contentId] = current;
  writeWatchQueue(queue);
}

export function pendingWatchXp(contentId?: string) {
  return readWatchQueue().reduce((sum, batch) => {
    for (const row of Object.values(batch.watch || {})) {
      if (!contentId || row.contentId === contentId) sum += safeNumber(row.minutes) * 2;
    }
    return sum;
  }, 0);
}

async function postXp(body: unknown, keepalive = false) {
  const response = await fetch("/api/xp/award", {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    keepalive,
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success === false) throw new Error(String(data?.message || `XP request failed (${response.status})`));
  if (Number.isFinite(Number(data?.totalXp))) syncXpSnapshot(data.totalXp);
  return data;
}

export async function flushXpQueue(options: { keepalive?: boolean } = {}): Promise<number> {
  if (flushPromise) return flushPromise;
  flushPromise = (async () => {
    let awarded = 0;

    // A new batch is created while another batch is in flight. Drain every
    // locally retained batch so logout cannot clear valid, unsent watch XP.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const batch = readWatchQueue()[0];
      if (!batch) break;

      flushingWatchId = batch.id;
      try {
        const data = await postXp(
          { requestId: batch.id, watch: Object.values(batch.watch || {}) },
          Boolean(options.keepalive)
        );
        const latest = readWatchQueue();
        writeWatchQueue(latest.filter((item) => item.id !== batch.id));
        awarded += safeNumber(data?.awarded);
      } catch {
        // Keep the failed batch and everything after it for the next retry.
        break;
      } finally {
        flushingWatchId = "";
      }
    }

    return awarded;
  })();
  try { return await flushPromise; }
  finally { flushPromise = null; }
}

export async function awardAssessmentXp(input: {
  contentType: "test" | "dpp";
  contentId: string;
  results: Array<{ questionId: string; correct: boolean }>;
}) {
  const requestId = uid();
  try {
    const data = await postXp({
      requestId,
      assessments: [{
        contentType: input.contentType,
        contentId: input.contentId,
        results: input.results.map((row) => ({ questionId: String(row.questionId || ""), correct: row.correct === true })),
      }],
    });
    return { awarded: safeNumber(data?.awarded), totalXp: safeNumber(data?.totalXp) };
  } catch {
    return { awarded: 0, totalXp: readXpSnapshot().total };
  }
}

export async function fetchXpProfile() {
  try {
    const response = await fetch("/api/xp/profile", { method: "GET", credentials: "include", cache: "no-store", headers: { accept: "application/json" } });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success === false) return null;
    const snapshot = syncXpSnapshot(data?.profile?.xp, data?.profile?.name);
    return { ...data.profile, snapshot };
  } catch { return null; }
}

export async function logoutAndClearPwmax() {
  try { await flushXpQueue(); } catch {}
  // Sign out the session without deleting the durable D1 profile. XP, streak,
  // and resume data remain available for the same identity.
  try { await fetch("/api/auth/logout?next=/", { method: "POST", credentials: "include", cache: "no-store", redirect: "manual", keepalive: true }); } catch {}

  if (typeof window !== "undefined") {
    try { localStorage.clear(); } catch {}
    try { sessionStorage.clear(); } catch {}
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {}
    try {
      document.cookie.split(";").forEach((cookie) => {
        const name = cookie.split("=")[0]?.trim();
        if (name) document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
      });
    } catch {}
    window.location.replace("https://pwmax.live/api/auth/logout?next=/");
  }
}
