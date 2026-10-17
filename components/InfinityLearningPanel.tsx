"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import "./infinityLearning.css";
import { fetchPublicKhazanaCatalog } from "../lib/public-khazana-catalog";
import { mergeKhazanaItems, hasMoreKhazanaItems } from "../lib/khazana-pagination";
import KhazanaCourseHome, { KhazanaCourseTile, type KhazanaCourseGroup } from "./KhazanaCourseHome";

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
type ContentTab = "Lectures" | "Lecture Notes" | "DPP PDF" | "DPP Solution" | "Resources";

const LEVELS: Level[] = ["overview", "subjects", "chapters", "topics", "subtopics", "contents"];
const CONTENT_TABS: ContentTab[] = ["Lectures", "Lecture Notes", "DPP PDF", "DPP Solution", "Resources"];
const ID_PATTERN = /^[a-f0-9]{24}$/i;

async function getInfinityCatalog(
  batchId: string, level: Level, path: Selection[], page: number, signal: AbortSignal,
  preferPublic = false
): Promise<ApiResult> {
  // Public teacher/course thumbnails are only read from the provider's
  // permitted catalogue API. Backend remains the fallback for snapshots.
  if (preferPublic && level === "chapters") {
    try {
      const direct = await fetchPublicKhazanaCatalog(level, path, page, signal);
      if (direct.items.length) return direct;
    } catch (e) {
      if (signal.aborted) throw e;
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
  if (level !== "overview" && [401, 403, 502, 503].includes(response.status)) {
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

function categoryFor(title: string): ContentTab {
  const label = String(title || "").toLowerCase();
  if (/dpp.*(sol|answer)|(?:solution|answer).*dpp/i.test(label)) return "DPP Solution";
  if (/dpp|practice[\s-]*sheet/i.test(label)) return "DPP PDF";
  if (/note|pdf.*lecture/i.test(label)) return "Lecture Notes";
  if (/lecture|video/i.test(label)) return "Lectures";
  return "Resources";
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
    void Promise.all(subjects.map(async subject => {
      const selections = [path[0], { id: subject.id, title: subject.title }];
      try {
        const result = await getInfinityCatalog(batchId, "chapters", selections, 1, controller.signal, true);
        return { id: subject.id, value: {
          items: result.items || [], source: result.source,
          page: 1, hasMore: Boolean(result.hasMore)
        } };
      } catch (reason) {
        return { id: subject.id, value: {
          items: [], page: 1, hasMore: false,
          error: reason instanceof Error ? reason.message : "Courses unavailable"
        } };
      }
    })).then((entries) => {
      if (controller.signal.aborted) return;
      const next: Record<string, KhazanaCourseGroup> = {};
      for (const entry of entries) next[entry.id] = entry.value;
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
      const results = await Promise.allSettled(available.map(async (subject) => {
        const group = courseGroups[subject.id];
        const result = await getInfinityCatalog(
          batchId, "chapters", [path[0], subject], (group.page || 1) + 1,
          controller.signal, true
        );
        return { subjectId: subject.id, payload: result };
      }));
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
  const activeCategory = categoryFor(path[4]?.title || "");
  const categories = level === "subtopics" ? items : subtopicItems;
  const tabItems = useMemo(() =>
    CONTENT_TABS.map((name) => ({ name, item: categories.find((v) => categoryFor(v.title) === name) }))
      .filter((row): row is { name: ContentTab; item: Item } => Boolean(row.item)),
    [categories]);
  function selectCategory(item: Item) {
    if (!ID_PATTERN.test(item.id)) return;
    setPath((previous) => [...previous.slice(0, 4), { id: item.id, title: item.title }]);
    setPage(1);
  }
  const isCourseHome = level === "subjects" && path.length === 1;
  const shownItems = isCourseHome || level === "subtopics" ? [] : items;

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
            {data.source === "browser-public-metadata" && (
              <p className="ilm-catalog-source">Public Khazana catalogue loaded from your browser. Videos and PDF files require authorized access.</p>
            )}
            {data.source === "user-har-metadata-snapshot" && (
              <p className="ilm-catalog-source" role="status">
                Partial Khazana catalogue from the 16 Oct 2026 capture. These are saved names and IDs, not the complete live list.
                Videos, PDFs and any uncaptured chapters still require authorized access.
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
            {(level === "subtopics" || level === "contents") && tabItems.length > 0 && (
              <div className="ilm-tabs" role="tablist" aria-label="Content types">
                {tabItems.map(({ name, item }) => (
                  <button key={item.id} type="button" role="tab"
                    aria-selected={level === "contents" && path[4]?.id === item.id}
                    className={level === "contents" && path[4]?.id === item.id ? "ilm-tab active" : "ilm-tab"}
                    onClick={() => selectCategory(item)}
                  >{name}</button>
                ))}
              </div>
            )}

            {level === "subtopics" && items.length > 0 && (
              <div className="ilm-empty">Choose Lectures, Lecture Notes, DPP PDF or DPP Solution above.</div>
            )}
            {shownItems.length === 0 && !isCourseHome && level !== "subtopics" && (
              <div className="ilm-empty">
                No {level === "contents" ? activeCategory.toLowerCase() : level} found on this page.
                {level === "contents" && " Try another resource tab."}
              </div>
            )}
            {level === "subtopics" && items.length === 0 && (
              <div className="ilm-empty">No content categories found on this page.</div>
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
              <div className={
                level === "subjects" ? "ilm-subject-grid" :
                level === "topics" || level === "subtopics" ? "ilm-tile-grid" :
                "ilm-content-grid"
              }>
                {shownItems.map((item, index) => (
                  level === "subjects" ? (
                    <button className="ilm-subject" key={item.id + index} type="button" onClick={() => openItem(item)}>
                      <span className="ilm-subject-art" aria-hidden="true">
                        <span>∞</span><small>PW MAX</small>
                      </span>
                      <strong>{item.title}</strong>
                      <span>Explore →</span>
                    </button>
                  ) : level === "contents" ? (
                    <article className="ilm-file" key={item.id + index}>
                      <span className="ilm-file-icon" aria-hidden="true">▤</span>
                      <div><strong>{item.title}</strong><small>{item.duration || item.type || activeCategory}</small></div>
                      {item.url ? (
                        <a className="ilm-open" href={item.url} target="_blank" rel="noopener noreferrer">Open ↗</a>
                      ) : <span className="ilm-muted">Preview unavailable</span>}
                    </article>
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
