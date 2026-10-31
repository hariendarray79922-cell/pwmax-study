// Live-only network pacing. Recorded Comments keep their cursor flow.
// Live Poll and Live Chat share the SAME authenticated Worker WebSocket.
// Chat gets a five-second check even when the chat sidebar is closed.
// Timeline is read at most every 30 seconds when its panel is selected.
export function liveChatSyncInterval(panel, newMessages = 0) {
  if (panel === "timeline") return 30_000;
  return 5_000;
}

// When the WebSocket is unavailable, HTTP checks the chat at the same
// five-second interval. There is still only one in-flight fallback request.
export function liveChatFallbackInterval(panel) {
  return 5_000;
}

export function liveChatReconnectDelay(failures) {
  const safe = Math.max(0, Math.min(6, Number.isSafeInteger(failures) ? failures : 0));
  if (safe <= 2) return 4_000 * (safe + 1);
  return Math.min(120_000, 30_000 * Math.pow(2, safe - 3));
}

// Last provider HTTP snapshot is a 50-row window (per attached PW HAR).
// Count only new stable IDs, never text (which could contain private data).
export function liveChatSnapshotBurst(rows, recentIds) {
  if (!(recentIds instanceof Set) || !Array.isArray(rows)) return 0;
  const hadBaseline = recentIds.size > 0;
  let fresh = 0;
  for (const item of rows) {
    const id = typeof item?.id === "string" ? item.id : "";
    if (!id) continue;
    if (!recentIds.has(id)) fresh++;
    recentIds.add(id);
  }
  // Keep recent IDs bounded even through a multi-hour live class.
  while (recentIds.size > 750) {
    const oldest = recentIds.values().next().value;
    if (!oldest) break;
    recentIds.delete(oldest);
  }
  return hadBaseline ? fresh : 0;
}
