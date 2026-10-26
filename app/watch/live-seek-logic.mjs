// Pure DVR seek geometry shared by pointer preview and actual media seek.
// The window at drag-start stays fixed while the live edge keeps advancing.
export function normalizeDvrWindow(start, end, maxSpan = Infinity) {
  const a = Number(start), b = Number(end), limit = Number(maxSpan);
  return Number.isFinite(a) && Number.isFinite(b) && b > a &&
    (!Number.isFinite(limit) || limit <= 0 || b - a <= limit)
    ? { start: a, end: b } : null;
}

export function seekTargetFromRatio(window, ratio, live = false) {
  const safe = normalizeDvrWindow(window?.start, window?.end);
  if (!safe) return null;
  const fraction = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return clampDvrTarget(safe, safe.start + fraction * (safe.end - safe.start), live);
}

export function clampDvrTarget(window, requested, live = false) {
  const safe = normalizeDvrWindow(window?.start, window?.end);
  if (!safe || !Number.isFinite(Number(requested))) return null;
  // Seeking *exactly* to the dynamic edge can produce an out-of-range target
  // in Shaka HLS/DASH when the manifest updates a fraction of a second later.
  const latest = live ? Math.max(safe.start, safe.end - 0.75) : safe.end;
  return Math.max(safe.start, Math.min(latest, Number(requested)));
}
