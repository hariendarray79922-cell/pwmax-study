"use client";

export type XpSnapshot = {
  total: number; name: string; at: number; streakDays: number;
  todayMinutes: number; dailyGoal: number; level: number; levelMax: number;
  levelProgress: number; levelTarget: number;
};
type PendingWatch = {
  contentId: string; minutes: number; maxMinutes: number; batchId?: string; day?: string;
  positionSeconds?: number; durationSeconds?: number; title?: string;
};
type WatchBatch = { id: string; watch: Record<string, PendingWatch> };

const SNAPSHOT_KEY = "pwmax:xp:snapshot:v2";
const LEGACY_SNAPSHOT_KEY = "pwmax:xp:snapshot:v1";
const WATCH_QUEUE_KEY = "pwmax:xp:watch-queue:v2";
const LEGACY_WATCH_QUEUE_KEY = "pwmax:xp:watch-queue:v1";
const SELECTED_BATCH_KEY = "pwmax_selected_batch_id_v1";
const XP_EVENT = "pwmax_xp_update";
let flushingWatchId = "";
let flushPromise: Promise<number> | null = null;

function uid() {
  try { return crypto.randomUUID(); }
  catch { return String(Date.now()) + "-" + Math.random().toString(36).slice(2); }
}
function safeNumber(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}
function safeText(value: unknown, max = 180) { return String(value || "").trim().slice(0, max); }
function istDay() { return new Date(Date.now() + 19800000).toISOString().slice(0, 10); }
function emptySnapshot(): XpSnapshot {
  return { total: 0, name: "PW MAX User", at: 0, streakDays: 0, todayMinutes: 0, dailyGoal: 10, level: 1, levelMax: 10, levelProgress: 0, levelTarget: 500 };
}
function emit(snapshot: XpSnapshot) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(XP_EVENT, { detail: snapshot }));
}
function currentBatchId(explicit?: string) {
  if (explicit) return safeText(explicit, 120);
  if (typeof window === "undefined") return "";
  try {
    const search = new URLSearchParams(window.location.search);
    return safeText(search.get("batchId") || search.get("parentId") || localStorage.getItem(SELECTED_BATCH_KEY), 120);
  } catch { return ""; }
}

export function readXpSnapshot(): XpSnapshot {
  if (typeof window === "undefined") return emptySnapshot();
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY) || localStorage.getItem(LEGACY_SNAPSHOT_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return {
      total: safeNumber(p?.total), name: safeText(p?.name || "PW MAX User", 100), at: safeNumber(p?.at),
      streakDays: safeNumber(p?.streakDays), todayMinutes: safeNumber(p?.todayMinutes), dailyGoal: safeNumber(p?.dailyGoal) || 10,
      level: Math.max(1, safeNumber(p?.level) || 1), levelMax: safeNumber(p?.levelMax) || 10,
      levelProgress: safeNumber(p?.levelProgress), levelTarget: safeNumber(p?.levelTarget) || 500,
    };
  } catch { return emptySnapshot(); }
}

export function syncXpSnapshot(total: unknown, name?: unknown, stats: Record<string, unknown> = {}): XpSnapshot {
  const old = readXpSnapshot();
  const snapshot: XpSnapshot = {
    total: safeNumber(total), name: safeText(name || old.name || "PW MAX User", 100), at: Date.now(),
    streakDays: safeNumber(stats.streakDays ?? old.streakDays),
    todayMinutes: safeNumber(stats.todayMinutes ?? old.todayMinutes),
    dailyGoal: safeNumber(stats.dailyGoal ?? old.dailyGoal) || 10,
    level: Math.max(1, safeNumber(stats.level ?? old.level) || 1),
    levelMax: safeNumber(stats.levelMax ?? old.levelMax) || 10,
    levelProgress: safeNumber(stats.levelProgress ?? old.levelProgress),
    levelTarget: safeNumber(stats.levelTarget ?? old.levelTarget) || 500,
  };
  if (typeof window !== "undefined") {
    try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot)); localStorage.removeItem(LEGACY_SNAPSHOT_KEY); } catch {}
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
    const raw = localStorage.getItem(WATCH_QUEUE_KEY) || localStorage.getItem(LEGACY_WATCH_QUEUE_KEY) || "[]";
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x === "object" && x.id && x.watch) : [];
  } catch { return []; }
}
function writeWatchQueue(queue: WatchBatch[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(WATCH_QUEUE_KEY, JSON.stringify(queue.slice(-8)));
    localStorage.removeItem(LEGACY_WATCH_QUEUE_KEY);
  } catch {}
}
function editableBatch() {
  const queue = readWatchQueue();
  let batch = queue[queue.length - 1];
  if (!batch || batch.id === flushingWatchId) { batch = { id: uid(), watch: {} }; queue.push(batch); }
  return { queue, batch };
}

export function queueWatchMinute(contentIdRaw: string, maxMinutesRaw: number, batchIdRaw?: string) {
  if (typeof window === "undefined") return;
  const contentId = safeText(contentIdRaw);
  if (!contentId) return;
  const maxMinutes = Math.max(1, Math.min(1440, safeNumber(maxMinutesRaw) || 240));
  const { queue, batch } = editableBatch();
  const old = batch.watch[contentId] || { contentId, minutes: 0, maxMinutes };
  old.minutes = Math.min(240, safeNumber(old.minutes) + 1);
  old.maxMinutes = Math.max(safeNumber(old.maxMinutes), maxMinutes);
  old.batchId = currentBatchId(batchIdRaw) || old.batchId;
  old.day = istDay();
  batch.watch[contentId] = old;
  writeWatchQueue(queue);
}

export function queueWatchProgress(input: { contentId: string; positionSeconds: number; durationSeconds?: number; title?: string; batchId?: string }) {
  if (typeof window === "undefined") return;
  const contentId = safeText(input.contentId);
  if (!contentId) return;
  const { queue, batch } = editableBatch();
  const old = batch.watch[contentId] || { contentId, minutes: 0, maxMinutes: Math.max(1, Math.ceil(safeNumber(input.durationSeconds) / 60) || 240) };
  old.positionSeconds = Math.max(0, Number(input.positionSeconds) || 0);
  old.durationSeconds = Math.max(0, Number(input.durationSeconds) || 0);
  old.maxMinutes = Math.max(safeNumber(old.maxMinutes), Math.max(1, Math.ceil(old.durationSeconds / 60) || 240));
  old.title = safeText(input.title, 160);
  old.batchId = currentBatchId(input.batchId) || old.batchId;
  old.day = istDay();
  batch.watch[contentId] = old;
  writeWatchQueue(queue);
}

export function pendingWatchXp(contentId?: string) {
  return readWatchQueue().reduce((sum, batch) => {
    for (const row of Object.values(batch.watch || {})) if (!contentId || row.contentId === contentId) sum += safeNumber(row.minutes) * 2;
    return sum;
  }, 0);
}

async function postXp(body: unknown, keepalive = false) {
  const response = await fetch("/api/xp/award", { method: "POST", credentials: "include", cache: "no-store", keepalive, headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success === false) throw new Error(String(data?.message || "XP request failed (" + response.status + ")"));
  if (Number.isFinite(Number(data?.totalXp))) syncXpSnapshot(data.totalXp, undefined, data);
  return data;
}
export async function flushXpQueue(options: { keepalive?: boolean } = {}): Promise<number> {
  if (flushPromise) return flushPromise;
  flushPromise = (async () => {
    let awarded = 0;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const batch = readWatchQueue()[0];
      if (!batch) break;
      flushingWatchId = batch.id;
      try {
        const data = await postXp({ requestId: batch.id, watch: Object.values(batch.watch || {}) }, Boolean(options.keepalive));
        writeWatchQueue(readWatchQueue().filter((item) => item.id !== batch.id));
        awarded += safeNumber(data?.awarded);
      } catch { break; }
      finally { flushingWatchId = ""; }
    }
    return awarded;
  })();
  try { return await flushPromise; }
  finally { flushPromise = null; }
}

export async function awardAssessmentXp(input: { contentType: "test" | "dpp"; contentId: string; batchId?: string; results: Array<{ questionId: string; correct: boolean }> }) {
  try {
    const data = await postXp({ requestId: uid(), assessments: [{ contentType: input.contentType, contentId: input.contentId, batchId: currentBatchId(input.batchId), results: input.results.map((row) => ({ questionId: String(row.questionId || ""), correct: row.correct === true })) }] });
    return { awarded: safeNumber(data?.awarded), totalXp: safeNumber(data?.totalXp) };
  } catch { return { awarded: 0, totalXp: readXpSnapshot().total }; }
}
export async function fetchXpProfile() {
  try {
    const response = await fetch("/api/xp/profile", { method: "GET", credentials: "include", cache: "no-store", headers: { accept: "application/json" } });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success === false) return null;
    const snapshot = syncXpSnapshot(data?.profile?.xp, data?.profile?.name, data?.profile || {});
    return { ...data.profile, snapshot };
  } catch { return null; }
}
export async function fetchWatchResume(contentIdRaw: string) {
  const contentId = safeText(contentIdRaw);
  if (!contentId) return null;
  try {
    const response = await fetch("/api/xp/resume?contentId=" + encodeURIComponent(contentId), { credentials: "include", cache: "no-store", headers: { accept: "application/json" } });
    const data = await response.json().catch(() => null);
    return response.ok && data?.success !== false ? data?.resume || null : null;
  } catch { return null; }
}
export async function fetchBatchLeaderboard(batchIdRaw?: string) {
  const batchId = currentBatchId(batchIdRaw);
  if (!batchId) return null;
  try {
    const response = await fetch("/api/xp/leaderboard?batchId=" + encodeURIComponent(batchId), { credentials: "include", cache: "no-store", headers: { accept: "application/json" } });
    const data = await response.json().catch(() => null);
    return response.ok && data?.success !== false ? data : null;
  } catch { return null; }
}
export async function logoutAndClearPwmax() {
  try { await flushXpQueue(); } catch {}
  try { await fetch("/api/auth/logout?next=/", { method: "POST", credentials: "include", cache: "no-store", redirect: "manual", keepalive: true }); } catch {}
  if (typeof window !== "undefined") {
    try { localStorage.clear(); } catch {}
    try { sessionStorage.clear(); } catch {}
    try { if ("caches" in window) await Promise.all((await caches.keys()).map((key) => caches.delete(key))); } catch {}
    try { document.cookie.split(";").forEach((cookie) => { const name = cookie.split("=")[0]?.trim(); if (name) document.cookie = name + "=; Path=/; Max-Age=0; SameSite=Lax"; }); } catch {}
    window.location.replace("https://pwmax.live/api/auth/logout?next=/");
  }
}
