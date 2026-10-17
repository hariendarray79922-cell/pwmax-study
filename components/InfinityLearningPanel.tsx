"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import "./infinityLearning.css";
import { fetchPublicKhazanaCatalog } from "../lib/public-khazana-catalog";
import { mergeKhazanaItems, hasMoreKhazanaItems } from "../lib/khazana-pagination";
import KhazanaCourseHome, { KhazanaCourseTile, type KhazanaCourseGroup } from "./KhazanaCourseHome";
import KhazanaMaterials, { type KhazanaMaterialTab } from "./KhazanaMaterials";

type Level = "overview" | "subjects" | "chapters" | "topics" | "subtopics" | "contents";
type Item = { id: string; title: string; subtitle?: string; type?: string; section?: string; duration?: string; url?: string; teacherName?: string; teacherId?: string; subjectId?: string; imageUrl?: string; fallbackImageUrl?: string; year?: string; courseType?: string; batchLabel?: string };
type Selection = { id: string; title: string };
type ApiResult = {
  success: boolean;
  code?: string;
  message?: string;
  level?: Level;
  page?: number;
  hasMore?: boolean;
  items?: Item[];
  program?: { id: string; title: string };
  source?: string;
  authMode?: string;
};
const LEVELS: Level[] = ["overview", "subjects", "chapters", "topics", "subtopics", "contents"];
const CONTENT_TABS: KhazanaMaterialTab[] = ["Lectures", "Notes", "Dpp's", "Dpp's Sol"];
const ID_PATTERN = /^[a-f0-9]{24}$/i;
const PUBLIC_CATALOG_TTL_MS = 120_000;
const PUBLIC_CACHE_CAP = 80;
// Only anonymous/public metadata is stored here. Authenticated catalogue
// responses are deliberately never cached or shared between students.
const publicCatalogCache = new Map<string, { until: number; result: ApiResult }>();
// Keep a brief negative hint for failed anonymous reads, rather than
// repeatedly probing the same denied/CORS-blocked public endpoint.
const publicCatalogFailures = new Map<string, number>();

// Bound concurrent upstream requests, including "Browse by teachers". This
// avoids simultaneously bursting every subject's catalogue endpoint.
async function mapSettledLimited<T, R>(
  values: T[], limit: number, visit: (value: T, index: number) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(values.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), values.length) }, async () => {
    while (cursor < values.length) {
      const i = cursor++;
      try {
        results[i] = { status: "fulfilled", value: await visit(values[i], i) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

async function getInfinityCatalog(
  batchId: string, level: Level, path: Selection[], page: number, signal: AbortSignal,
  preferPublic = false
): Promise<ApiResult> {
  // Public teacher/course thumbnails are only read from the provider's
  // permitted catalogue API. Backend remains the fallback for snapshots.
  let publicAttempted = false;
  if (level !== "overview" && (preferPublic || level === "subtopics" || level === "contents")) {
    const key = [batchId, level, page, ...path.map((item) => item.id)].join(":");
    const cached = publicCatalogCache.get(key);
    if (cached && cached.until > Date.now() && !signal.aborted) return cached.result;
    if (cached) publicCatalogCache.delete(key);
    // A recent failed public read counts as already attempted for the
    // fallback path too; do not immediately re-hit it after backend 502.
    const knownPublicFailure = (publicCatalogFailures.get(key) || 0) > Date.now();
    if (knownPublicFailure) publicAttempted = true;
    if (!knownPublicFailure) {
      try {
        publicAttempted = true;
        const direct = await fetchPublicKhazanaCatalog(level, path, page, signal);
        // A genuine empty page is valid. Do not make a second Worker request
        // or resurrect stale snapshot items to replace it.
        if (publicCatalogCache.size >= PUBLIC_CACHE_CAP) {
          publicCatalogCache.delete(publicCatalogCache.keys().next().value!);
        }
        publicCatalogCache.set(key, { until: Date.now() + PUBLIC_CATALOG_TTL_MS, result: direct });
        publicCatalogFailures.delete(key);
        return direct;
      } catch (e) {
        if (signal.aborted) throw e;
        // Rate limiting is a stop signal, not a reason to immediately hit
        // another endpoint with the same request.
        if (/HTTP 429\b/.test(e instanceof Error ? e.message : "")) throw e;
        if (publicCatalogFailures.size >= PUBLIC_CACHE_CAP) {
          publicCatalogFailures.delete(publicCatalogFailures.keys().next().value!);
        }
        publicCatalogFailures.set(key, Date.now() + 30_000);
      }
    }
  }
  const search = new URLSearchParams({
    batchId, level, page: String(page), limit: level === "chapters" ? "10" : "20"
  });
  if (path[1]) search.set("subjectId", path[1].id);
  if (path[2]) search.set("chapterId", path[2].id);
  if (path[3]) search.set("topicId", path[3].id);
  if (path[4]) search.set("subTopicId", path[4].id);
  const response = await fetch("/api/infinity-tree?" + search.toString(), {
    signal, cache: "no-store", credentials: "same-origin"
  });
  const payload: ApiResult = await response.json();
  if (response.ok && payload.success === true) return payload;
  const originalError = payload.message || "Infinity API HTTP " + response.status;
  // An access denial must remain an access denial, not trigger another
  // credential-less request. A known public catalogue can act as a fallback
  // only when the backend is temporarily unavailable and wasn't tried above.
  if (level !== "overview" && !publicAttempted && [502, 503, 504].includes(response.status)) {
    try {
      return await fetchPublicKhazanaCatalog(level, path, page, signal);
    } catch (reason) {
      if (signal.aborted) throw reason;
      throw new Error(originalError + " Browser fallback: " +
        (reason instanceof Error ? reason.message : "Catalogue unavailable."));
    }
  }
  throw new Error(originalError);
}

function categoryFor(title: string): KhazanaMaterialTab | null {
  const label = String(title || "").toLowerCase();
  if (/dpp.*(?:sol|answer)|(?:solution|answer).*dpp/i.test(label)) return "Dpp's Sol";
  if (/dpp|practice[\s-]*sheet/i.test(label)) return "Dpp's";
  if (/note|pdf.*lecture/i.test(label)) return "Notes";
  if (/lecture|video/i.test(label)) return "Lectures";
  return null;
}

export default function InfinityLearningPanel({
  batchId,
  batchName
}: {
  batchId: string;
  batchName: string;
}) {
  const [path, setPath] = useState<Selection[]>([]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ApiResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [subtopicItems, setSubtopicItems] = useState<Item[]>([]);
  const [courseGroups, setCourseGroups] = useState<Record<string, KhazanaCourseGroup>>({});
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [teachersLoading, setTeachersLoading] = useState(false);
  const [teachersLoadError, setTeachersLoadError] = useState("");
  const teacherRequest = useRef<AbortController | null>(null);

  const level = LEVELS[Math.min(path.length, LEVELS.length - 1)];
  const currentTitle = path[path.length - 1]?.title || batchName || "Infinity Learning";

  useEffect(() => {
    setPath([]);
    setPage(1);
    setData(null);
    setError("");
    setSubtopicItems([]);
    setCourseGroups({});
    setLoadMoreError("");
    setTeachersLoadError("");
    teacherRequest.current?.abort();
  }, [batchId]);

  useEffect(() => {
    if (!ID_PATTERN.test(batchId || "")) return;
    const controller = new AbortController();
    if (page === 1) {
      setLoading(true);
      setError("");
      setData(null);
      setLoadMoreError("");
    } else {
      // Preserve already loaded Lectures, Notes, DPPs, Topics and courses.
      setLoadingMore(true);
      setLoadMoreError("");
    }
    void getInfinityCatalog(batchId, level, path, page, controller.signal, level === "chapters")
      .then((payload) => {
        if (controller.signal.aborted) return;
        setData((previous) => {
          if (page === 1 || !previous) return payload;
          const previousItems = previous.items || [];
          const nextItems = payload.items || [];
          return {
            ...payload,
            items: mergeKhazanaItems(previousItems, nextItems),
            hasMore: hasMoreKhazanaItems(previousItems, nextItems, Boolean(payload.hasMore))
          };
        });
        if (level === "subtopics" && page === 1) setSubtopicItems(payload.items || []);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        const message = reason instanceof Error ? reason.message : "Unable to load Infinity Learning.";
        if (page > 1) {
          setLoadMoreError(message);
        } else {
          setError(message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      });
    return () => controller.abort();
  }, [batchId, path, level, page, refresh]);

  // The PW-style home shows each subject's teacher/course rows immediately,
  // instead of requiring the user to open four subject-cover placeholders.
  useEffect(() => {
    if (level !== "subjects" || path.length !== 1 || !data?.items) return;
    const subjects = data.items.filter((subject) => ID_PATTERN.test(subject.id)).slice(0, 8);
    const controller = new AbortController();
    teacherRequest.current?.abort();
    setTeachersLoading(false);
    setTeachersLoadError("");
    setCoursesLoading(true);
    setCourseGroups({});
    void mapSettledLimited(subjects, 3, async subject => {
      const selections = [path[0], { id: subject.id, title: subject.title }];
      const result = await getInfinityCatalog(batchId, "chapters", selections, 1, controller.signal, true);
      return { id: subject.id, value: {
        items: result.items || [], source: result.source,
        page: 1, hasMore: Boolean(result.hasMore)
      } };
    }).then((entries) => {
      if (controller.signal.aborted) return;
      const next: Record<string, KhazanaCourseGroup> = {};
      entries.forEach((entry, index) => {
        if (entry.status === "fulfilled") next[entry.value.id] = entry.value.value;
        else next[subjects[index].id] = {
          items: [], page: 1, hasMore: false,
          error: entry.reason instanceof Error ? entry.reason.message : "Courses unavailable"
        };
      });
      setCourseGroups(next);
    }).finally(() => {
      if (!controller.signal.aborted) setCoursesLoading(false);
    });
    return () => controller.abort();
  }, [batchId, data, level, path, refresh]);

  // Browse By Teachers can request additional authorized/public catalogue
  // pages only for subjects that report hasMore. Abort when navigating away.
  useEffect(() => () => teacherRequest.current?.abort(), [batchId, path]);

  async function loadMoreTeachers() {
    if (teachersLoading || level !== "subjects" || path.length !== 1) return;
    const available = (data?.items || []).filter((subject) =>
      ID_PATTERN.test(subject.id) && Boolean(courseGroups[subject.id]?.hasMore));
    if (available.length === 0) return;
    teacherRequest.current?.abort();
    const controller = new AbortController();
    teacherRequest.current = controller;
    setTeachersLoading(true);
    setTeachersLoadError("");
    try {
      const results = await mapSettledLimited(available, 3, async (subject) => {
        const group = courseGroups[subject.id];
        const result = await getInfinityCatalog(
          batchId, "chapters", [path[0], subject], (group.page || 1) + 1,
          controller.signal, true
        );
        return { subjectId: subject.id, payload: result };
      });
      if (controller.signal.aborted) return;
      const completed = results.filter((entry): entry is PromiseFulfilledResult<{
        subjectId: string; payload: ApiResult
      }> => entry.status === "fulfilled");
      setCourseGroups((previous) => {
        const updated = { ...previous };
        for (const { subjectId, payload } of completed.map((entry) => entry.value)) {
          const group = previous[subjectId];
          if (!group) continue;
          const nextItems = payload.items || [];
          updated[subjectId] = {
            ...group,
            items: mergeKhazanaItems(group.items, nextItems),
            page: (group.page || 1) + 1,
            hasMore: hasMoreKhazanaItems(group.items, nextItems, Boolean(payload.hasMore)),
            source: payload.source
          };
        }
        return updated;
      });
      const failures = results.filter((entry) => entry.status === "rejected");
      if (failures.length > 0) {
        setTeachersLoadError(failures.length + " subject course list(s) could not load. Retry to fetch remaining courses.");
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setTeachersLoadError(reason instanceof Error ? reason.message : "More teachers unavailable.");
      }
    } finally {
      if (!controller.signal.aborted) setTeachersLoading(false);
    }
  }

  function openSubject(subject: Selection) {
    if (!ID_PATTERN.test(subject.id) || path.length < 1) return;
    setPath([path[0], { id: subject.id, title: subject.title }]);
    setPage(1);
  }

  function openCourse(subject: Selection, course: Item) {
    if (!ID_PATTERN.test(subject.id) || !ID_PATTERN.test(course.id) || path.length < 1) return;
    setPath([path[0], { id: subject.id, title: subject.title }, { id: course.id, title: course.title }]);
    setPage(1);
  }

  function openItem(item: Item | Selection) {
    if (!ID_PATTERN.test(item.id)) return;
    setPath((previous) => [...previous, { id: item.id, title: item.title }]);
    setPage(1);
  }

  function goBack(targetDepth = Math.max(0, path.length - 1)) {
    setPath((previous) => previous.slice(0, targetDepth));
    setPage(1);
  }

  const items = data?.items || [];
  const categories = level === "subtopics" ? items : subtopicItems;
  const materialCategories = CONTENT_TABS.flatMap((tab) => {
    const item = categories.find((entry) => categoryFor(entry.title) === tab);
    return item ? [{ id: item.id, title: item.title, tab }] : [];
  });
  function selectCategory(id: string) {
    const item = categories.find((entry) => entry.id === id);
    if (!item || !ID_PATTERN.test(item.id)) return;
    setPath((previous) => [...previous.slice(0, 4), { id: item.id, title: item.title }]);
    setPage(1);
  }
  const isCourseHome = level === "subjects" && path.length === 1;
  const shownItems = isCourseHome || level === "subtopics" || level === "contents" ? [] : items;

  return (
    <section className="ilm-page" aria-label="Infinity Learning">
      <div className="ilm-card">
        <div className="ilm-heading">
          <div className="ilm-title-wrap">
            <span className="ilm-mark" aria-hidden="true">∞</span>
            <h2>Infinity Learning</h2>
          </div>
          {path.length > 0 && (
            <button type="button" className="ilm-back" onClick={() => goBack()}>← Back</button>
          )}
        </div>

        {path.length > 0 && (
          <nav className="ilm-breadcrumbs" aria-label="Khazana navigation">
            <button type="button" onClick={() => goBack(0)}>Khazana</button>
            {path.map((item, index) => (
              <React.Fragment key={item.id + index}>
                <span aria-hidden="true">/</span>
                {index === path.length - 1 ? (
                  <strong title={item.title}>{item.title}</strong>
                ) : (
                  <button type="button" onClick={() => goBack(index + 1)} title={item.title}>{item.title}</button>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}

        {level === "overview" && !loading && !error && data?.program && (
          <div className="ilm-program">
            <div className="ilm-program-label">Khazana Program</div>
            <div className="ilm-program-main">
              <div>
                <h3>{data.program.title || batchName || "Khazana Program"}</h3>
                <span>Explore subjects, chapters and resources</span>
              </div>
              <button type="button" className="ilm-open" onClick={() => openItem({
                id: data.program?.id || "",
                title: data.program?.title || "Khazana"
              })}>Open</button>
            </div>
          </div>
        )}

        {level !== "overview" && (
          <div className="ilm-section-head">
            <div>
              <h3>{currentTitle}</h3>
              <p>{level === "subjects" ? "Explore courses by subject and teacher" :
                level === "chapters" ? "Choose a teacher's course" :
                level === "topics" ? "Choose a topic" :
                level === "subtopics" ? "Choose a section" : "Study material"}</p>
            </div>
          </div>
        )}

        {loading && (
          <div className="ilm-loading" role="status">
            <span className="ilm-spinner" /> Loading {level === "overview" ? "program" : level}…
          </div>
        )}

        {error && (
          <div className="ilm-error" role="alert">
            <strong>{/403|401|access|auth/i.test(error) ? "Access requires attention" : "Unable to load Infinity"}</strong>
            <p>{error}</p>
            <p className="ilm-error-help">If both the server and direct browser request are denied, PW may require account entitlement or may not allow cross-origin access. No other account is used to bypass access controls.</p>
            <button type="button" className="ilm-retry" onClick={() => setRefresh((v) => v + 1)}>Retry</button>
          </div>
        )}

        {!loading && !error && level !== "overview" && data && (
          <>
            {data.source === "browser-public-metadata" && !isCourseHome && (
              <p className="ilm-catalog-source">Public catalogue · Some materials require access</p>
            )}
            {data.source === "user-har-metadata-snapshot" && (
              <p className="ilm-catalog-source" role="status">
                Saved preview (16 Oct 2026) · Some courses and materials may be missing.
              </p>
            )}
            {isCourseHome && (
              <KhazanaCourseHome
                subjects={items}
                programId={path[0]?.id || ""}
                groups={courseGroups}
                loading={coursesLoading}
                onViewSubject={openSubject}
                onOpenCourse={openCourse}
                onRetry={() => setRefresh((value) => value + 1)}
                onLoadMoreTeachers={loadMoreTeachers}
                teachersLoading={teachersLoading}
                teachersLoadError={teachersLoadError}
              />
            )}
            {(level === "subtopics" || level === "contents") && (
              <KhazanaMaterials
                categories={materialCategories}
                selectedId={level === "contents" ? path[4]?.id || null : null}
                items={level === "contents" ? items : []}
                loading={loadingMore && level === "contents"}
                onSelect={selectCategory}
              />
            )}
            {shownItems.length === 0 && !isCourseHome && level !== "subtopics" && level !== "contents" && (
              <div className="ilm-empty">
                No {level} found on this page.
              </div>
            )}

            {level === "chapters" && shownItems.length > 0 && (
              <div className="ilm-khazana-full-courses">
                {shownItems.map((course) => (
                  <KhazanaCourseTile key={course.id} subject={path[1]}
                    course={course} subjectIndex={0} onOpen={() => openItem(course)} />
                ))}
              </div>
            )}
            {shownItems.length > 0 && level !== "chapters" && (
              <div className={level === "subjects" ? "ilm-subject-grid" : "ilm-tile-grid"}>
                {shownItems.map((item, index) => (
                  level === "subjects" ? (
                    <button className="ilm-subject" key={item.id + index} type="button" onClick={() => openItem(item)}>
                      <span className="ilm-subject-art" aria-hidden="true">
                        <span>∞</span><small>PW MAX</small>
                      </span>
                      <strong>{item.title}</strong>
                      <span>Explore →</span>
                    </button>
                  ) : (
                    <button className="ilm-tile" key={item.id + index} type="button" onClick={() => openItem(item)}>
                      <span className="ilm-tile-accent" aria-hidden="true" />
                      <span className="ilm-tile-copy"><strong>{item.title}</strong>{item.subtitle && <small>{item.subtitle}</small>}</span>
                      <span aria-hidden="true">›</span>
                    </button>
                  )
                ))}
              </div>
            )}

            {loadMoreError && (
              <div className="ilm-load-more-error" role="alert">
                Couldn’t load more items: {loadMoreError}
                <button type="button" onClick={() => setRefresh((n) => n + 1)}>Retry</button>
              </div>
            )}
            {data.hasMore && (
              <div className="ilm-load-more-area">
                <span>{items.length} items loaded</span>
                <button type="button" className="ilm-load-more-button"
                  disabled={loading || loadingMore || Boolean(loadMoreError)}
                  onClick={() => setPage((previous) => previous + 1)}>
                  {loadingMore ? "Loading more…" : "Load More"}
                  {!loadingMore && <span aria-hidden="true"> ↓</span>}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
