// Bounded, lecture-scoped local transcript while the learner keeps Watch open.
// No tokens, provider raw API objects, or account/session identifiers stored.
const MAX_MESSAGES = 1000;
// Preserve the latest lecture messages through long classes and short reloads.
// This is device-local only and never caches bearer tokens or provider raw JSON.
const MAX_AGE_MS = 8 * 60 * 60 * 1000;
const HEX = /^[a-f0-9]{24}$/i;

export function liveChatStorageKey(batchId, scheduleId) {
  if (!HEX.test(String(batchId)) || !HEX.test(String(scheduleId))) return "";
  return "pwmax:live-chat:v1:" + batchId + ":" + scheduleId;
}

export function compactLiveChatRows(rows) {
  const unique = new Map();
  for (const row of Array.isArray(rows) ? rows.slice(-2000) : []) {
    if (!row || typeof row.id !== "string" || !row.id || row.id.length > 100 ||
        typeof row.text !== "string" || !row.text.trim()) continue;
    const clean = {
      id:row.id, user:String(row.user || "Student").slice(0,90),
      userId:HEX.test(String(row.userId || "")) ? String(row.userId).toLowerCase() : "",
      text:row.text.slice(0,800), time:String(row.time || "").slice(0,64),
      sortTs:Number.isFinite(row.sortTs) ? row.sortTs : 0,
      avatar:typeof row.avatar === "string" && /^https:\/\//i.test(row.avatar) ?
        row.avatar.slice(0,1024) : "",
      badge1:Number.isSafeInteger(row.badge1) ? row.badge1 : undefined,
      badge2:Number.isSafeInteger(row.badge2) ? row.badge2 : undefined,
      likes:Number.isSafeInteger(row.likes) ? row.likes : undefined,
      isLocal:row.isLocal === true
    };
    unique.set(row.id, clean);
  }
  return [...unique.values()].slice(-MAX_MESSAGES);
}

export function loadLiveChatCache(storage,key,now=Date.now()) {
  if (!storage || !key) return [];
  try {
    const data=JSON.parse(storage.getItem(key) || "null");
    if (!data || !Number.isFinite(data.savedAt) ||
        now - data.savedAt > MAX_AGE_MS || data.savedAt > now+30_000) return [];
    return compactLiveChatRows(data.messages);
  } catch { return []; }
}

export function saveLiveChatCache(storage,key,messages,now=Date.now()) {
  if (!storage || !key) return false;
  try {
    const value=JSON.stringify({savedAt:now,messages:compactLiveChatRows(messages)});
    if (value.length > 1_350_000) return false;
    storage.setItem(key,value);
    return true;
  } catch { return false; }
}
