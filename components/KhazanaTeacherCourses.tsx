"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchPublicKhazanaTeacherCourses, fetchPublicKhazanaTeacherFilters,
  type KhazanaEntry } from "../lib/public-khazana-catalog";
import { hasMoreKhazanaItems, mergeKhazanaItems } from "../lib/khazana-pagination";
import type { KhazanaCourseItem, KhazanaSubjectItem } from "./KhazanaCourseHome";

type Props = {
  teacherId: string;
  teacherName: string;
  programId: string;
  subjects: KhazanaSubjectItem[];
  fallbackCourses: KhazanaCourseItem[];
  onBack: () => void;
  onOpenCourse: (subject: KhazanaSubjectItem, course: KhazanaCourseItem) => void;
};
type Paged = { items: KhazanaEntry[]; page: number; hasMore: boolean };
const norm = (value?: string) => String(value || "").toLowerCase();

function TeacherCoursePhoto({course, teacherName}: {course: KhazanaEntry; teacherName: string}) {
  const [photoStep, setPhotoStep] = useState(0);
  const primary = course.imageUrl || course.fallbackImageUrl || "";
  const alternate = course.imageUrl && course.fallbackImageUrl &&
    course.imageUrl !== course.fallbackImageUrl ? course.fallbackImageUrl : "";
  const src = photoStep === 0 ? primary : photoStep === 1 ? alternate : "";
  const initials = teacherName.split(/\s+/).filter(Boolean).slice(0,2)
    .map((part) => part[0]).join("").toUpperCase() || "∞";
  return (
    <span className="ilm-course-poster ilm-course-poster-0">
      <span className="ilm-course-status">{course.courseType || "Complete"}</span>
      {src ?
        <img className="ilm-course-photo" src={src} alt=""
          loading="lazy" referrerPolicy="no-referrer"
          onError={() => setPhotoStep((v) => v + 1)} /> :
        <span className="ilm-course-avatar" aria-hidden="true">{initials}</span>}
    </span>
  );
}

export default function KhazanaTeacherCourses({
  teacherId, teacherName, programId, subjects, fallbackCourses, onBack, onOpenCourse
}: Props) {
  const [data, setData] = useState<Paged>({ items: [], page: 0, hasMore: false });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [facets, setFacets] = useState<Record<string, string[]>>({});
  const [facetNote, setFacetNote] = useState("");
  const [snapshotNote, setSnapshotNote] = useState("");
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("");
  const [year, setYear] = useState("");
  const [courseType, setCourseType] = useState("");
  const [batch, setBatch] = useState("");
  const [sort, setSort] = useState("newest");
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setError("");
    setSnapshotNote("");
    void Promise.allSettled([
      fetchPublicKhazanaTeacherCourses(programId, teacherId, 1, abort.signal),
      fetchPublicKhazanaTeacherFilters(programId, teacherId, abort.signal)
    ]).then(([courses, filters]) => {
      if (abort.signal.aborted) return;
      if (courses.status === "fulfilled") {
        setData({ items: courses.value.items, page: 1, hasMore: courses.value.hasMore });
      } else if (fallbackCourses.length) {
        setData({ items: fallbackCourses, page: 1, hasMore: false });
        setSnapshotNote("Live teacher catalogue unavailable. Showing courses already loaded from public subject lists.");
      } else {
        setError(courses.reason instanceof Error ? courses.reason.message : "Teacher courses unavailable.");
      }
      if (filters.status === "fulfilled") {
        setFacets(filters.value);
        setFacetNote("");
      } else {
        // The filters endpoint often requires an authorized PW account.
        // Filters remain usable from the safe course metadata already loaded.
        setFacetNote("Filters based on loaded courses. PW's full teacher filters are not publicly available.");
      }
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [programId, teacherId]);

  async function loadMore() {
    if (loading || loadingMore || !data.hasMore || data.page < 1) return;
    const abort = new AbortController();
    controller.current?.abort();
    controller.current = abort;
    setLoadingMore(true);
    setError("");
    try {
      const result = await fetchPublicKhazanaTeacherCourses(
        programId, teacherId, data.page + 1, abort.signal
      );
      if (abort.signal.aborted) return;
      setData((previous) => ({
        page: result.page,
        items: mergeKhazanaItems(previous.items, result.items),
        hasMore: hasMoreKhazanaItems(previous.items, result.items, result.hasMore)
      }));
    } catch (reason) {
      if (!abort.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "More teacher courses unavailable.");
      }
    } finally {
      if (!abort.signal.aborted) setLoadingMore(false);
    }
  }

  const options = (getter: (x: KhazanaEntry) => string) =>
    [...new Set(data.items.map(getter).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const years = useMemo(() => [...new Set([
    ...options((x) => x.year || x.title.match(/20\d{2}/)?.[0] || ""),
    ...(facets.year || [])
  ])].sort((a,b) => b.localeCompare(a)), [data.items, facets.year]);
  const types = useMemo(() => [...new Set([
    ...options((x) => x.courseType || ""), ...(facets.courseType || [])
  ])].sort(), [data.items, facets.courseType]);
  const batches = useMemo(() => [...new Set([
    ...options((x) => x.batchLabel || ""), ...(facets.batchType || [])
  ])].sort(), [data.items, facets.batchType]);
  const subjectOptions = useMemo(() => subjects.filter((s) =>
    data.items.some((x) => x.subjectId === s.id)), [data.items, subjects]);
  const filtered = useMemo(() => data.items.filter((course) => {
    const text = [course.title, course.teacherName, course.batchLabel, course.subtitle].join(" ");
    return (!query || norm(text).includes(norm(query))) &&
      (!subject || course.subjectId === subject) &&
      (!year || (course.year || course.title.match(/20\d{2}/)?.[0]) === year) &&
      (!courseType || course.courseType === courseType) &&
      (!batch || course.batchLabel === batch);
  }).sort((a, b) =>
    sort === "title" ? a.title.localeCompare(b.title) :
    sort === "oldest" ? (a.year || "").localeCompare(b.year || "") :
    (b.year || "").localeCompare(a.year || "")), [data.items, query, subject, year, courseType, batch, sort]);

  return (
    <section className="ilm-teacher-detail" aria-label={teacherName + " Khazana courses"}>
      <div className="ilm-teacher-detail-head">
        <button type="button" className="ilm-teacher-back" onClick={onBack}>← All Teachers</button>
        <div>
          <span className="ilm-teacher-eyebrow">KHAZANA · TEACHER COURSES</span>
          <h3>{teacherName}</h3>
          <p>{data.items.length} loaded courses · Select a course to explore topics and materials</p>
        </div>
      </div>
      <div className="ilm-teacher-filter-panel">
        <div className="ilm-khazana-search">
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search selected teacher courses" placeholder="Search this teacher's courses"
            value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="ilm-khazana-filters">
          <label>Subject
            <select aria-label="Teacher filter subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">All subjects</option>
              {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
          <label>Year
            <select aria-label="Teacher filter year" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">Any year</option>
              {years.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label>Course type
            <select aria-label="Teacher filter course type" value={courseType} onChange={(e) => setCourseType(e.target.value)}>
              <option value="">All types</option>
              {types.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label>Batch
            <select aria-label="Teacher filter batch" value={batch} onChange={(e) => setBatch(e.target.value)}>
              <option value="">All batches</option>
              {batches.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label>Sort
            <select aria-label="Sort teacher courses" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="title">Title A–Z</option>
            </select>
          </label>
          {(query || subject || year || courseType || batch || sort !== "newest") && (
            <button type="button" className="ilm-filter-reset" onClick={() => {
              setQuery(""); setSubject(""); setYear(""); setCourseType(""); setBatch(""); setSort("newest");
            }}>Clear all filters</button>
          )}
        </div>
        {facetNote && <p className="ilm-teacher-filter-note">{facetNote}</p>}
        {snapshotNote && <p className="ilm-teacher-filter-note" role="status">{snapshotNote}</p>}
        {Object.keys(facets).length > 0 && (
          <p className="ilm-teacher-filter-note">PW provided {Object.keys(facets).length} teacher filter categories.</p>
        )}
      </div>
      {loading && <div className="ilm-loading" role="status">Loading teacher courses…</div>}
      {error && <div className="ilm-load-more-error" role="alert">
        {error}
        {data.page === 0 ?
          <button type="button" onClick={onBack}>Back to teachers</button> :
          <button type="button" onClick={() => void loadMore()}>Retry</button>}
      </div>}
      {!loading && !error && filtered.length === 0 &&
        <div className="ilm-empty">No courses match these filters. Try a different subject, year or batch.</div>}
      <div className="ilm-teacher-courses-grid" role="list">
        {filtered.map((course) => {
          const s = subjects.find((item) => item.id === course.subjectId);
          return (
            <div className="ilm-teacher-course-entry" role="listitem" key={course.id}>
              <button type="button" className="ilm-course-card" disabled={!s}
                onClick={() => { if (s) onOpenCourse(s, course); }}>
                <TeacherCoursePhoto course={course} teacherName={course.teacherName || teacherName} />
                <span className="ilm-course-meta">
                  <strong>{course.title}</strong>
                  <small>By {course.teacherName || teacherName}</small>
                  <span className="ilm-course-year">{s?.title || "Subject unavailable"} · {course.year || ""}</span>
                </span>
              </button>
            </div>
          );
        })}
      </div>
      {data.hasMore && (
        <div className="ilm-load-more-area">
          <span>{data.items.length} courses loaded</span>
          <button type="button" className="ilm-load-more-button" disabled={loadingMore}
            onClick={() => void loadMore()}>
            {loadingMore ? "Loading more…" : "Load More Courses ↓"}
          </button>
        </div>
      )}
      <p className="ilm-khazana-footnote">Only course names and public teacher images are displayed. Private lectures and PDFs require authorized access.</p>
    </section>
  );
}
