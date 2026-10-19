// Shared, provider-shape-tolerant logic for recorded lecture comments.
// No access credentials or raw provider responses are persisted.
const asRows = value => Array.isArray(value) ? value : [];

function timestamp(row) {
  const raw = row?.createdAt ?? row?.updatedAt ?? row?.timestamp ?? row?.time;
  if (raw == null || raw === "") return 0;
  const text = String(raw);
  if (/^\d{10,13}$/.test(text)) {
    const n = Number(text);
    return text.length <= 10 ? n * 1000 : n;
  }
  return Date.parse(text) || 0;
}

export function recordedCommentCursor(rows) {
  const candidates = asRows(rows)
    .map((row,index) => ({id:String(row?._id ?? row?.id ?? ""),time:timestamp(row),index}))
    .filter(row => /^[a-f0-9]{24}$/i.test(row.id));
  if (!candidates.length) return "";
  // PW responses may arrive newest-first or oldest-first. Use the actual
  // earliest timestamp when present; otherwise retain provider order.
  if (candidates.every(row=>row.time>0)) {
    return candidates.reduce((a,b)=>b.time<a.time ? b : a).id;
  }
  return candidates[candidates.length-1].id;
}

export function recordedCommentsHasMore(chat, rows, loadedCount = 0) {
  const pager = chat?.paginate ?? chat?.pagination ??
    chat?.data?.paginate ?? chat?.data?.pagination ?? {};
  const flags = [pager.hasMore, pager.hasNextPage,
    chat?.hasMore, chat?.hasNextPage, chat?.data?.hasMore];
  const flag = flags.find(value => typeof value === "boolean");
  if (flag !== undefined) return flag;
  const next = pager.nextPage ?? chat?.nextPage;
  if (next !== undefined && next !== null) return Number(next)>0;
  const total = Number(pager.totalCount ?? pager.total ?? chat?.totalCount);
  // Some recorded feeds report totalCount:0 despite multiple real pages.
  // A positive authoritative total can end pagination; zero is "unknown".
  if (Number.isFinite(total) && total>0) return loadedCount<total;
  // PW has recorded feeds that return partial pages and no usable pagination
  // metadata. Do not silently remove Load More from these lectures. Allow
  // one next-page probe; the caller disables Load More on empty/duplicate rows.
  return asRows(rows).length>0;
}

export function mergeRecordedCommentPages(previous, incoming, maximum = 900) {
  const previousRows = asRows(previous), nextRows = asRows(incoming);
  const existing = new Set(previousRows.map(row=>row.id));
  const added = nextRows.filter(row => row?.id && !existing.has(row.id) &&
    (existing.add(row.id),true));
  // PW recorded comments arrive newest-first. Add older pages below the
  // current list; newly arrived replies are sorted back to the top.
  const combined = [...previousRows,...added];
  combined.sort((a,b)=>a.sortTs>0 && b.sortTs>0 ? b.sortTs-a.sortTs : 0);
  const cap = Math.max(1,maximum);
  if (combined.length<=cap) return combined;
  // Preserve the just-requested page even when the bounded UI window is full.
  const addedTimes = added.map(row=>Number(row.sortTs)||0).filter(Boolean);
  const priorTimes = previousRows.map(row=>Number(row.sortTs)||0).filter(Boolean);
  const isOlderPage = addedTimes.length && priorTimes.length ?
    Math.max(...addedTimes)<Math.min(...priorTimes) : true;
  return isOlderPage ? combined.slice(-cap) : combined.slice(0,cap);
}
