from pathlib import Path
import re

# Batch detail: announcements = 30m public cache/poll, no cache-key busting.
p=Path('app/study/batches/[batchId]/page.tsx'); s=p.read_text()
s=s.replace('const ANNOUNCEMENT_POLL_MS = 10 * 60 * 1000;', 'const ANNOUNCEMENT_POLL_MS = 30 * 60 * 1000;', 1)
s=s.replace('  "/api/weekly-schedules",\n]);', '  "/api/weekly-schedules",\n  "/api/batch-announcements",\n]);', 1)
s=s.replace('  if (lower.includes("/api/batch-announcements")) {\n    return 0;\n  }', '  if (lower.includes("/api/batch-announcements")) {\n    return CACHE_30_MIN_MS;\n  }', 1)
s=s.replace('`&page=1&limit=10&_fresh=${Date.now()}`,\n          controller.signal,\n          true', '`&page=1&limit=10`,\n          controller.signal,\n          false', 1)
p.write_text(s)

# Main Study: public auxiliary APIs + attachment 2h fallback + teacher avatar 1d fallback.
p=Path('app/study/page.tsx'); s=p.read_text()
old='''function isPublicSchedulePath(path: string) {
  const cleanPath = (path.startsWith("/") ? path : `/${path}`).split("?", 1)[0];
  return (
    cleanPath === "/api/weekly-schedules" ||
    cleanPath === "/api/schedule" ||
    cleanPath === "/api/study/fast-schedule"
  );
}

function fastApiUrl(path: string) {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (isPublicSchedulePath(cleanPath)) {
    return `${PUBLIC_SCHEDULE_API_BASE}${cleanPath}`;
  }
  return apiUrl(cleanPath);
}'''
new='''function isPublicSchedulePath(path: string) {
  const cleanPath = (path.startsWith("/") ? path : `/${path}`).split("?", 1)[0];
  return (
    cleanPath === "/api/weekly-schedules" ||
    cleanPath === "/api/schedule" ||
    cleanPath === "/api/study/fast-schedule"
  );
}

function isPublicAuxApiPath(path: string) {
  const cleanPath = (path.startsWith("/") ? path : `/${path}`).split("?", 1)[0];
  return cleanPath === "/api/schedule-details";
}

function fastApiUrl(path: string) {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (isPublicSchedulePath(cleanPath) || isPublicAuxApiPath(cleanPath)) {
    return `${PUBLIC_SCHEDULE_API_BASE}${cleanPath}`;
  }
  return apiUrl(cleanPath);
}'''
if old not in s: raise SystemExit('public API helper block not found')
s=s.replace(old,new,1)
s=s.replace('const PRESENT_CACHE_TTL_MS = 30 * 60 * 1000;\nconst PAST_ENDED_CACHE_TTL_MS', 'const PRESENT_CACHE_TTL_MS = 30 * 60 * 1000;\nconst ATTACHMENT_CACHE_TTL_MS = 2 * 60 * 60 * 1000;\nconst PAST_ENDED_CACHE_TTL_MS', 1)
old='''    if (
      path.endsWith("/api/weekly-schedules") ||
      path.endsWith("/api/schedule-details")
    ) {
      const requestDate =
        absolute.searchParams.get("date") ||
        absolute.searchParams.get("endDate") ||
        absolute.searchParams.get("startDate") ||
        "";

      return cacheTtlForDate(requestDate);
    }'''
new='''    if (path.endsWith("/api/schedule-details")) {
      return ATTACHMENT_CACHE_TTL_MS;
    }

    if (path.endsWith("/api/weekly-schedules")) {
      const requestDate =
        absolute.searchParams.get("date") ||
        absolute.searchParams.get("endDate") ||
        absolute.searchParams.get("startDate") ||
        "";

      return cacheTtlForDate(requestDate);
    }'''
if old not in s: raise SystemExit('cache ttl block not found')
s=s.replace(old,new,1)
old='''async function fastJson(path: string, signal?: AbortSignal) {
  const publicScheduleRequest = isPublicSchedulePath(path);
  const url = fastApiUrl(path);'''
new='''async function fastJson(path: string, signal?: AbortSignal) {
  const publicScheduleRequest = isPublicSchedulePath(path);
  const publicApiRequest = publicScheduleRequest || isPublicAuxApiPath(path);
  const url = fastApiUrl(path);'''
if old not in s: raise SystemExit('fastJson header not found')
s=s.replace(old,new,1)
old='''  const request = new Request(url, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    signal,
    headers: {
      accept: "application/json, text/plain, */*",
      "x-pwmax-client": "study-one-file-cache-smart-30m-90d",
    },
  });'''
new='''  const request = new Request(url, {
    method: "GET",
    credentials: publicApiRequest ? "omit" : "include",
    cache: publicApiRequest ? "default" : "no-store",
    signal,
    headers: publicApiRequest
      ? { accept: "application/json, text/plain, */*" }
      : {
          accept: "application/json, text/plain, */*",
          "x-pwmax-client": "study-one-file-cache-smart-30m-90d",
        },
  });'''
if old not in s: raise SystemExit('fastJson request block not found')
s=s.replace(old,new,1)
old='''function teacherImageSrc(lecture: Lecture) {
  const rawSrc = String((lecture as any)?.teacherImageUrl || "").trim();
  const normalized = rawSrc ? getImageUrl(rawSrc) : "";

  if (normalized) return normalized;

  // No /api/teacher-avatar fallback: that would create one Worker request per
  // image. Schedule image is still direct; otherwise render an inline SVG.
  const schedule = scheduleImageSrc(lecture);
  if (schedule) return schedule;

  return teacherPlaceholderDataUrl(
    String((lecture as any)?.teacherName || "PW Faculty")
  );
}'''
new='''function teacherImageSrc(lecture: Lecture) {
  // Best path: weekly-schedules?all=1 already carries the real teacher image.
  const rawSrc = String((lecture as any)?.teacherImageUrl || "").trim();
  const normalized = rawSrc ? getImageUrl(rawSrc) : "";
  if (normalized) return normalized;

  // Separate request only when the combined schedule has no image.
  const teacherId = safeString(
    (lecture as any)?.teacherId ||
      (lecture as any)?.teacherIds?.[0] ||
      (lecture as any)?.raw?.teacherId ||
      (lecture as any)?.raw?.facultyId
  );
  if (teacherId) {
    const params = new URLSearchParams({
      id: teacherId,
      name: safeString((lecture as any)?.teacherName || "PW Faculty"),
      batchId: safeString((lecture as any)?.batchId),
    });
    return `${PUBLIC_SCHEDULE_API_BASE}/api/teacher-avatar?${params.toString()}`;
  }

  const schedule = scheduleImageSrc(lecture);
  if (schedule) return schedule;
  return teacherPlaceholderDataUrl(String((lecture as any)?.teacherName || "PW Faculty"));
}'''
if old not in s: raise SystemExit('teacherImageSrc block not found')
s=s.replace(old,new,1)
old='''    // ONE-API mode:
    // /api/weekly-schedules?all=1 already returns schedule video rows plus
    // Notes/DPP/PDF/Test rows. Derive lecture attachments from that same payload
    // instead of calling /api/schedule-details as a second Worker request.
    const items = scheduleAttachmentsForLecture(lecture, lectures);

    setAttachmentPanel({
      key,
      lectureTitle: lecture.title,
      batchId,
      scheduleId: scheduleRowId,
      subjectId: safeString(lecture.subjectId),
      loading: false,
      items,
      error: items.length ? "" : "No attachment is available for this class yet.",
    });'''
new='''    // Fast path: derive Notes/DPP/PDF/Test from weekly-schedules?all=1.
    const combinedItems = scheduleAttachmentsForLecture(lecture, lectures);

    if (combinedItems.length) {
      setAttachmentPanel({
        key,
        lectureTitle: lecture.title,
        batchId,
        scheduleId: scheduleRowId,
        subjectId: safeString(lecture.subjectId),
        loading: false,
        items: combinedItems,
        error: "",
      });
      return;
    }

    // Fallback only when combined schedule has none; cached for 2 hours.
    setAttachmentPanel({
      key,
      lectureTitle: lecture.title,
      batchId,
      scheduleId: scheduleRowId,
      subjectId: safeString(lecture.subjectId),
      loading: true,
      items: [],
      error: "",
    });

    try {
      const params = new URLSearchParams({
        batchId,
        scheduleId: scheduleRowId,
        id: scheduleRowId,
        title: safeString(lecture.title),
      });
      if (lecture.subjectId) params.set("subjectId", safeString(lecture.subjectId));
      const { res, data } = await fastJson(`/api/schedule-details?${params.toString()}`);
      const fallbackItems = res.ok ? normalizeAttachmentRows(data) : [];
      const items = mergeAttachmentItems(combinedItems, fallbackItems);
      setAttachmentPanel((current) => current?.key === key ? {
        ...current,
        loading: false,
        items,
        error: items.length ? "" : safeString(data?.message || data?.detail) || "No attachment is available for this class yet.",
      } : current);
    } catch {
      setAttachmentPanel((current) => current?.key === key ? {
        ...current,
        loading: false,
        error: "No attachment is available for this class yet.",
      } : current);
    }'''
if old not in s: raise SystemExit('attachment block not found')
s=s.replace(old,new,1)
anchor='''type AttachmentPanelState = {
  key: string;
  lectureTitle: string;
  batchId: string;
  scheduleId: string;
  subjectId: string;
  loading: boolean;
  items: LectureAttachment[];
  error: string;
};'''
extra=anchor+'''\n\ntype StudyAnnouncement = { id: string; title: string; message: string; createdAt: string };\ntype StudyAnnouncementPanel = { open: boolean; loading: boolean; items: StudyAnnouncement[]; error: string };'''
if anchor not in s: raise SystemExit('attachment state type anchor not found')
s=s.replace(anchor,extra,1)
helper_anchor='''function safeString(value: any) {
  return String(value ?? "").trim();
}
'''
helper=helper_anchor+'''\nfunction normalizeStudyAnnouncements(payload: any): StudyAnnouncement[] {
  const rows = Array.isArray(payload?.items) ? payload.items
    : Array.isArray(payload?.data?.items) ? payload.data.items
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.announcements) ? payload.announcements : [];
  return rows.slice(0, 30).map((row: any, index: number) => ({
    id: safeString(row?._id || row?.id || row?.announcementId || index),
    title: safeString(row?.title || row?.name || row?.heading || "Announcement"),
    message: safeString(row?.message || row?.description || row?.content || row?.body || ""),
    createdAt: safeString(row?.createdAt || row?.created_at || row?.date || row?.updatedAt || ""),
  }));
}
'''
if helper_anchor not in s: raise SystemExit('safeString anchor not found')
s=s.replace(helper_anchor,helper,1)
state_anchor='''  const [attachmentPanel, setAttachmentPanel] =
    useState<AttachmentPanelState | null>(null);'''
state_new=state_anchor+'''\n  const [announcementPanel, setAnnouncementPanel] = useState<StudyAnnouncementPanel>({ open: false, loading: false, items: [], error: "" });'''
if state_anchor not in s: raise SystemExit('StudyPage state anchor not found')
s=s.replace(state_anchor,state_new,1)
func_anchor='''  function openDatePicker() {'''
announce_func='''  async function openStudyAnnouncements() {
    const batch = selectedBatch || batches[0];
    const batchId = scheduleId(batch);
    if (!batchId) { showToast("Select a batch first."); return; }
    setAnnouncementPanel({ open: true, loading: true, items: [], error: "" });
    try {
      const url = `${PUBLIC_SCHEDULE_API_BASE}/api/batch-announcements?batchId=${encodeURIComponent(batchId)}&page=1&limit=30`;
      const response = await fetch(url, { method: "GET", credentials: "omit", cache: "default", headers: { accept: "application/json" } });
      const payload = await response.json().catch(() => null);
      const items = response.ok ? normalizeStudyAnnouncements(payload) : [];
      setAnnouncementPanel({ open: true, loading: false, items, error: items.length ? "" : safeString(payload?.message || payload?.error) || "No announcements yet." });
    } catch {
      setAnnouncementPanel({ open: true, loading: false, items: [], error: "Announcements could not be loaded." });
    }
  }

'''+func_anchor
if func_anchor not in s: raise SystemExit('openDatePicker anchor not found')
s=s.replace(func_anchor,announce_func,1)
date_end='''                </div>
              </div>

              <h3 className="section-title">Weekly Schedule</h3>'''
date_new='''                </div>

                <button type="button" className="study-announcement-button" onClick={() => void openStudyAnnouncements()} aria-label="Open batch announcements" title="Announcements">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
                  <span>Announcements</span>
                </button>
              </div>

              <h3 className="section-title">Weekly Schedule</h3>'''
if date_end not in s: raise SystemExit('study-top close anchor not found')
s=s.replace(date_end,date_new,1)
main_anchor='''      <main className="pw-wrap">'''
drawer='''      {announcementPanel.open ? (
        <div className="study-announcement-overlay" onClick={() => setAnnouncementPanel((current) => ({ ...current, open: false }))}>
          <aside className="study-announcement-drawer" role="dialog" aria-modal="true" aria-label="Batch announcements" onClick={(event) => event.stopPropagation()}>
            <div className="study-announcement-head"><div><b>Announcements</b><small>{selectedBatch ? batchName(selectedBatch) : "Selected batch"}</small></div><button type="button" onClick={() => setAnnouncementPanel((current) => ({ ...current, open: false }))} aria-label="Close announcements">×</button></div>
            <div className="study-announcement-body">
              {announcementPanel.loading ? <div className="study-announcement-empty">Loading announcements…</div> : announcementPanel.items.length ? announcementPanel.items.map((item) => (
                <article className="study-announcement-card" key={item.id}><b>{item.title}</b>{item.createdAt ? <small>{new Date(item.createdAt).toLocaleString()}</small> : null}{item.message ? <div className="study-announcement-message" dangerouslySetInnerHTML={{ __html: sanitizeDescription(item.message) }} /> : null}</article>
              )) : <div className="study-announcement-empty">{announcementPanel.error || "No announcements yet."}</div>}
            </div>
          </aside>
        </div>
      ) : null}

'''+main_anchor
if main_anchor not in s: raise SystemExit('main anchor not found')
s=s.replace(main_anchor,drawer,1)
css='''
/* Study announcement quick drawer */
.study-announcement-button{height:44px;display:inline-flex;align-items:center;gap:7px;padding:0 12px;border:1px solid #dbe3ee;border-radius:10px;background:#fff;color:#111827;font-size:11px;font-weight:850;cursor:pointer}.study-announcement-button svg{width:17px;height:17px}.study-announcement-button:hover{background:#f8fafc}
.study-announcement-overlay{position:fixed;inset:0;z-index:3500;background:rgba(15,23,42,.28);display:flex;justify-content:flex-end;backdrop-filter:blur(2px)}.study-announcement-drawer{width:min(420px,92vw);height:100%;display:flex;flex-direction:column;background:var(--panel);color:var(--text);box-shadow:-18px 0 55px rgba(15,23,42,.22)}
.study-announcement-head{min-height:72px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-bottom:1px solid var(--border)}.study-announcement-head>div{display:grid;gap:3px;min-width:0}.study-announcement-head b{font-size:17px}.study-announcement-head small{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.study-announcement-head button{width:34px;height:34px;border:1px solid var(--border);border-radius:9px;background:var(--soft);color:var(--text);font-size:22px;cursor:pointer}
.study-announcement-body{padding:12px;overflow:auto;display:grid;align-content:start;gap:10px}.study-announcement-card{padding:13px;border:1px solid var(--border);border-radius:12px;background:var(--panel2);display:grid;gap:6px}.study-announcement-card>b{font-size:13px}.study-announcement-card>small{font-size:10px;color:var(--muted)}.study-announcement-message{font-size:12px;line-height:1.55;overflow-wrap:anywhere}.study-announcement-message p{margin:0 0 7px}.study-announcement-message>:last-child{margin-bottom:0}.study-announcement-empty{min-height:110px;display:grid;place-items:center;text-align:center;color:var(--muted);font-size:12px}
html[data-pw-theme="dark"] .study-announcement-button{background:#111827;border-color:#334155;color:#f8fafc}@media(max-width:900px){.study-announcement-button{width:100%;justify-content:center}}
'''
marker='''

`;

function Logo()'''
if marker not in s: raise SystemExit('CSS final marker not found')
s=s.replace(marker,css+marker,1)
p.write_text(s)

# Batch catalog: one 14-day catalog request, local live search/pagination.
p=Path('app/study/batches/page.tsx'); s=p.read_text()
s=s.replace('const BATCH_CACHE_REVALIDATE_MS = 24 * 60 * 60 * 1000;', 'const BATCH_CACHE_REVALIDATE_MS = 14 * 24 * 60 * 60 * 1000;', 1)
s=s.replace('const BATCH_CLIENT_CACHE_PREFIX = "pwmax:batches-cache:v3-90d:";', 'const BATCH_CLIENT_CACHE_PREFIX = "pwmax:batches-cache:v4-catalog-14d:";', 1)
s=s.replace('const PAGE_SIZE = 20;', 'const PAGE_SIZE = 20;\nconst PUBLIC_API_BASE = "https://api.pwmax.live";', 1)
s=s.replace('const [batches, setBatches] = useState<Batch[]>(() => initialCache?.items || []);', 'const [batches, setBatches] = useState<Batch[]>(() => (initialCache?.items || []).slice(0, PAGE_SIZE));', 1)
s=s.replace('const [nextPage, setNextPage] = useState<number | null>(() => initialCache?.nextPage ?? null);', 'const [nextPage, setNextPage] = useState<number | null>(() => ((initialCache?.items?.length || 0) > PAGE_SIZE ? 2 : null));', 1)
s=s.replace('const [total, setTotal] = useState(() => initialCache?.total || 0);', 'const [total, setTotal] = useState(() => initialCache?.items?.length || initialCache?.total || 0);', 1)
pattern=re.compile(r'''  const loadBatches = useCallback\(async \(\{\n    targetPage,\n    query,\n    append,\n  \}: \{\n    targetPage: number;\n    query: string;\n    append: boolean;\n  \}\) => \{.*?\n  \}, \[\]\);\n\n  useEffect\(\(\) => \{\n    void loadBatches''', re.S)
replacement='''  const loadBatches = useCallback(async ({
    targetPage,
    query,
    append: _append,
  }: {
    targetPage: number;
    query: string;
    append: boolean;
  }) => {
    batchControllerRef.current?.abort();
    const normalizedQuery = query.trim().replace(/\\s+/g, " ");
    const catalogCached = readBatchClientCache(1, "");

    const renderCatalog = (catalog: Batch[]) => {
      const ranked = rankBatchesForSearch(uniqueBatches(catalog), normalizedQuery);
      const visibleEnd = Math.max(PAGE_SIZE, targetPage * PAGE_SIZE);
      const visible = ranked.slice(0, visibleEnd);
      setBatches(visible);
      setPage(targetPage);
      setTotal(ranked.length);
      setNextPage(visibleEnd < ranked.length ? targetPage + 1 : null);
      preloadBatchImages(visible.slice(0, PAGE_SIZE * 2));
      setError("");
    };

    if (catalogCached?.items?.length) {
      renderCatalog(catalogCached.items);
      if (normalizedQuery || targetPage > 1 || !cacheNeedsRevalidation(catalogCached.at)) {
        setLoading(false); setLoadingMore(false); return;
      }
    } else if (normalizedQuery || targetPage > 1) {
      setBatches([]); setTotal(0); setNextPage(null); setLoading(false); setLoadingMore(false); return;
    }

    const controller = new AbortController();
    batchControllerRef.current = controller;
    const requestId = ++batchRequestIdRef.current;
    if (!catalogCached?.items?.length) setLoading(true);
    setLoadingMore(false); setError("");

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (!catalogCached?.items?.length) setError("You are offline. Connect once to save the batch catalog.");
      setLoading(false); return;
    }

    try {
      const response = await fetch(`${PUBLIC_API_BASE}/api/batches?all=1&limit=1000`, {
        method: "GET", credentials: "omit", cache: "default", signal: controller.signal,
        headers: { accept: "application/json" },
      });
      const payload = (await response.json().catch(() => ({}))) as BatchResponse;
      if (!response.ok || payload.success === false) throw new Error(payload.message || payload.error || `Unable to load batches (${response.status})`);
      if (requestId !== batchRequestIdRef.current) return;
      const incoming = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.data) ? payload.data : [];
      const catalog = uniqueBatches(incoming);
      const cacheEntry: BatchCacheEntry = { at: Date.now(), items: catalog, page: 1, total: catalog.length, nextPage: catalog.length > PAGE_SIZE ? 2 : null };
      writeBatchClientCache(1, "", cacheEntry);
      renderCatalog(catalog);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      if (requestId !== batchRequestIdRef.current) return;
      if (!catalogCached?.items?.length) setError(caught instanceof Error ? caught.message : "Unable to load batches.");
    } finally {
      if (requestId === batchRequestIdRef.current) { setLoading(false); setLoadingMore(false); }
    }
  }, []);

  useEffect(() => {
    void loadBatches'''
s2,n=pattern.subn(lambda _m: replacement,s,count=1)
if n != 1: raise SystemExit(f'loadBatches replacement count={n}')
p.write_text(s2)
print('frontend patch applied')
