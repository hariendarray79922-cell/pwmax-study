/**
 * Stable catalogue pagination: keep already seen course/resource rows when a
 * later page loads. Duplicate provider IDs must not produce duplicate cards.
 */
export function mergeKhazanaItems<T extends { id: string }>(
  previous: readonly T[], incoming: readonly T[]
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of [...previous, ...incoming]) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

/**
 * Do not keep offering Load More when the provider repeats an identical page
 * forever, even if its hasMore flag says true.
 */
export function hasMoreKhazanaItems<T extends { id: string }>(
  previous: readonly T[], incoming: readonly T[], providerHasMore: boolean
): boolean {
  if (!providerHasMore || incoming.length === 0) return false;
  return mergeKhazanaItems(previous, incoming).length > previous.length;
}
