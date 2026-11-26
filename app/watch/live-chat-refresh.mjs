// Live-only network pacing. Recorded Comments use their independent cursor flow.
// The current PW upstream socket protocol is not exposed: our browser uses a
// single long-lived Worker WS, with bounded authenticated snapshots upstream.
export function liveChatSyncInterval(panel, newMessages = 0) {
  if (panel === "timeline") return 30_000;
  if (panel !== "chat") return 45_000;
  if (newMessages >= 20) return 6_000;
  if (newMessages >= 4) return 10_000;
  return 18_000;
}

export function liveChatFallbackInterval(panel) {
  if (panel === "timeline") return 30_000;
  return panel === "chat" ? 25_000 : 60_000;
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

export function liveChatErrorMessage(code) {
  switch (code) {
    case "LIVE_ROOM_UNAVAILABLE":
      return "Live chat room not found for this lecture. Retry or check schedule metadata.";
    case "LIVE_CREDENTIAL_UNAVAILABLE":
      return "Live chat needs an active authorized PW session.";
    case "LIVE_PROVIDER_DENIED":
      return "PW denied live chat access for this session.";
    default:
      return "Live comments temporarily unavailable. Retrying automatically…";
  }
}
