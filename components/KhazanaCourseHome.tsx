"use client";

import { useMemo, useRef, useState } from "react";
import KhazanaTeacherCourses from "./KhazanaTeacherCourses";

export type KhazanaCourseItem = {
  id: string;
  title: string;
  subtitle?: string;
  teacherName?: string;
  teacherId?: string;
  subjectId?: string;
  imageUrl?: string;
  fallbackImageUrl?: string;
  year?: string;
  courseType?: string;
  batchLabel?: string;
};
export type KhazanaSubjectItem = { id: string; title: string };
export type KhazanaCourseGroup = {
  items: KhazanaCourseItem[];
  source?: string;
  page?: number;
  hasMore?: boolean;
  error?: string;
};
type Props = {
  subjects: KhazanaSubjectItem[];
  programId: string;
  groups: Record<string, KhazanaCourseGroup>;
  loading: boolean;
  onViewSubject: (subject: KhazanaSubjectItem) => void;
  onOpenCourse: (subject: KhazanaSubjectItem, course: KhazanaCourseItem) => void;
  onRetry: () => void;
  onLoadMoreTeachers: () => void;
  teachersLoading: boolean;
  teachersLoadError: string;
};

function teacherName(course: KhazanaCourseItem) {
  return (course.teacherName || course.subtitle?.split(";")[0] || "").trim();
}
function yearOf(course: KhazanaCourseItem) {
  return course.year || course.title.match(/20\d{2}/)?.[0] || "";
}
function typeOf(course: KhazanaCourseItem) {
  return course.courseType || (/fastrack/i.test(course.title) ? "Fastrack" : "Complete");
}
function batchOf(course: KhazanaCourseItem) {
  return (course.batchLabel || course.subtitle?.split(";")[1] || "").trim();
}
function initials(name: string) {
  const parts = name.split(/\s+/).filter(Boolean);
  return (parts.length ? parts.slice(0, 2).map(x => x[0]).join("") : "∞").toUpperCase();
}
function courseMatches(course: KhazanaCourseItem, query: string, teacher: string, year: string, type: string, batch: string) {
  const searchText = [course.title, course.subtitle, teacherName(course), course.batchLabel].join(" ").toLowerCase();
  return (!query || searchText.includes(query.toLowerCase())) &&
    (!teacher || teacherName(course) === teacher) &&
    (!year || yearOf(course) === year) &&
    (!type || typeOf(course) === type) &&
    (!batch || batchOf(course) === batch);
}

function TeacherPortrait({course, name, index}: {
  course: KhazanaCourseItem; name: string; index: number
}) {
  const [photoStep, setPhotoStep] = useState(0);
  const primary = course.imageUrl || course.fallbackImageUrl || "";
  const alternate = course.imageUrl && course.fallbackImageUrl &&
    course.imageUrl !== course.fallbackImageUrl ? course.fallbackImageUrl : "";
  const src = photoStep === 0 ? primary : photoStep === 1 ? alternate : "";
  return (
    <span className={"ilm-teacher-portrait ilm-course-poster-" + (index % 4)}>
      {src ?
        <img src={src} alt="" loading="lazy"
          referrerPolicy="no-referrer" onError={() => setPhotoStep((v) => v + 1)} /> :
        <span aria-hidden="true">{initials(name)}</span>}
    </span>
  );
}

export function KhazanaCourseTile({course, subject, subjectIndex, onOpen}: {
  course: KhazanaCourseItem;
  subject: KhazanaSubjectItem;
  subjectIndex: number;
  onOpen: () => void;
}) {
  const [photoStep, setPhotoStep] = useState(0);
  const teacher = teacherName(course);
  const primary = course.imageUrl || course.fallbackImageUrl || "";
  const alternate = course.imageUrl && course.fallbackImageUrl &&
    course.imageUrl !== course.fallbackImageUrl ? course.fallbackImageUrl : "";
  const src = photoStep === 0 ? primary : photoStep === 1 ? alternate : "";
  return (
    <button className="ilm-course-card" type="button" onClick={onOpen}
      aria-label={course.title + (teacher ? " by " + teacher : "")}>
      <span className={"ilm-course-poster ilm-course-poster-" + (subjectIndex % 4)}>
        <span className="ilm-course-status">{typeOf(course)}</span>
        {src ? (
          <img className="ilm-course-photo" src={src} alt=""
            loading="lazy" referrerPolicy="no-referrer"
            onError={() => setPhotoStep((v) => v + 1)} />
        ) : (
          <span className="ilm-course-avatar" aria-hidden="true">{initials(teacher || course.title)}</span>
        )}
      </span>
      <span className="ilm-course-meta">
        <strong>{course.title}</strong>
        <small>{teacher ? "By " + teacher : course.subtitle || subject.title}</small>
        {yearOf(course) && <span className="ilm-course-year">{yearOf(course)}</span>}
      </span>
    </button>
  );
}

function TeacherCourseRow({courses, subject, subjectIndex, onOpenCourse}: {
  courses: KhazanaCourseItem[];
  subject: KhazanaSubjectItem;
  subjectIndex: number;
  onOpenCourse: (subject: KhazanaSubjectItem, course: KhazanaCourseItem) => void;
}) {
  const row = useRef<HTMLDivElement | null>(null);
  function slide(direction: -1 | 1) {
    const track = row.current;
    if (!track) return;
    track.scrollBy({left: direction * Math.max(220, track.clientWidth * 0.75), behavior: "smooth"});
  }
  return (
    <div className="ilm-course-carousel">
      <div className="ilm-khazana-card-row" ref={row} role="list"
        aria-label={subject.title + " teacher courses"}>
        {courses.map((course) => (
          <div role="listitem" className="ilm-course-row-item" key={course.id}>
            <KhazanaCourseTile course={course} subject={subject}
              subjectIndex={subjectIndex} onOpen={() => onOpenCourse(subject, course)} />
          </div>
        ))}
      </div>
      {courses.length > 4 && (
        <div className="ilm-carousel-controls" aria-label={subject.title + " course navigation"}>
          <button type="button" aria-label={"Scroll " + subject.title + " courses left"}
            onClick={() => slide(-1)}>‹</button>
          <button type="button" aria-label={"Scroll " + subject.title + " courses right"}
            onClick={() => slide(1)}>›</button>
        </div>
      )}
    </div>
  );
}

export default function KhazanaCourseHome({
  subjects, programId, groups, loading, onViewSubject, onOpenCourse, onRetry,
  onLoadMoreTeachers, teachersLoading, teachersLoadError
}: Props) {
  const [query, setQuery] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [teacher, setTeacher] = useState("");
  const [year, setYear] = useState("");
  const [courseType, setCourseType] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [visibleTeacherCount, setVisibleTeacherCount] = useState(12);
  const [selectedTeacher, setSelectedTeacher] = useState<{id: string; name: string} | null>(null);
  const [sortCourses, setSortCourses] = useState("newest");
  const allCourses = useMemo(() => subjects.flatMap(subject =>
    (groups[subject.id]?.items || []).map(course => ({subject, course}))
  ), [groups, subjects]);
  const teachers = useMemo(() => {
    const unique = new Map<string, KhazanaCourseItem>();
    for (const {course} of allCourses) {
      const name = teacherName(course);
      if (name && !unique.has(name)) unique.set(name, course);
      if (name && course.imageUrl && !unique.get(name)?.imageUrl) unique.set(name, course);
    }
    return [...unique.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [allCourses]);
  const years = useMemo(() =>
    [...new Set(allCourses.map(({course}) => yearOf(course)).filter(Boolean))]
      .sort((a, b) => b.localeCompare(a)), [allCourses]);
  const courseTypes = useMemo(() =>
    [...new Set(allCourses.map(({course}) => typeOf(course)))].sort(), [allCourses]);
  const batches = useMemo(() =>
    [...new Set(allCourses.map(({course}) => batchOf(course)).filter(Boolean))].sort(),
    [allCourses]);
  const visibleGroups = subjects.filter(subject => !subjectId || subject.id === subjectId)
    .map(subject => ({
      subject, group: groups[subject.id],
      filtered: (groups[subject.id]?.items || []).filter(course =>
        courseMatches(course, query.trim(), teacher, year, courseType, batchFilter))
        .slice().sort((a,b) =>
          sortCourses === "title" ? a.title.localeCompare(b.title) :
          sortCourses === "oldest" ? yearOf(a).localeCompare(yearOf(b)) :
          yearOf(b).localeCompare(yearOf(a)))
    }))
    .filter(row =>
      !query && !teacher && !year && !courseType && !batchFilter || row.filtered.length > 0);
  const filteredCount = visibleGroups.reduce((n, row) => n + row.filtered.length, 0);
  const moreLocalTeachers = teachers.length > visibleTeacherCount;
  const moreRemoteTeachers = subjects.some((subject) => Boolean(groups[subject.id]?.hasMore));
  const canLoadMoreTeachers = moreLocalTeachers || moreRemoteTeachers;

  if (selectedTeacher) {
    return (
      <KhazanaTeacherCourses key={selectedTeacher.id}
        teacherId={selectedTeacher.id} teacherName={selectedTeacher.name}
        programId={programId} subjects={subjects}
        fallbackCourses={allCourses.map(({course}) => course)
          .filter((course) => course.teacherId === selectedTeacher.id)}
        onBack={() => setSelectedTeacher(null)} onOpenCourse={onOpenCourse} />
    );
  }

  return (
    <div className="ilm-khazana-home">
      <div className="ilm-khazana-banner ilm-khazana-banner-v2" aria-label="Infinity learning catalogue">
        <div className="ilm-hero-copy">
          <span className="ilm-hero-eyebrow"><span aria-hidden="true">✦</span> PW MAX · INFINITY LIBRARY</span>
          <strong className="ilm-hero-title">All your learning, one place.</strong>
          <p>Find the right teacher, explore courses, and continue studying — subject by subject.</p>
          <div className="ilm-hero-stats" aria-label="Catalogue overview">
            <span><b>{subjects.length}</b> Subjects</span>
            <span><b>{allCourses.length}</b> Courses loaded</span>
            <span><b>{teachers.length}</b> Teachers loaded</span>
          </div>
        </div>
        <div className="ilm-hero-art" aria-hidden="true">
          <span className="ilm-hero-infinity">∞</span>
          <span className="ilm-hero-orbit ilm-hero-orbit-a" />
          <span className="ilm-hero-orbit ilm-hero-orbit-b" />
        </div>
      </div>
      <div className="ilm-subject-quick-head">
        <strong>Explore by subject</strong>
        {subjectId && <button type="button" onClick={() => setSubjectId("")}>Show all subjects ↗</button>}
      </div>
      <div className="ilm-subject-quick-row" role="group" aria-label="Quick subject filters">
        <button type="button" className={"ilm-subject-chip" + (!subjectId ? " active" : "")}
          aria-pressed={!subjectId} onClick={() => setSubjectId("")}>
          <span aria-hidden="true">✦</span> All subjects
        </button>
        {subjects.map((subject) => (
          <button type="button" key={subject.id}
            className={"ilm-subject-chip" + (subjectId === subject.id ? " active" : "")}
            aria-pressed={subjectId === subject.id}
            onClick={() => setSubjectId(subjectId === subject.id ? "" : subject.id)}>
            <span aria-hidden="true">◈</span> {subject.title}
          </button>
        ))}
      </div>
      <div className="ilm-khazana-search">
        <span aria-hidden="true">⌕</span>
        <input aria-label="Search Khazana courses and teachers"
          placeholder="Search courses or teachers" value={query}
          onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" onClick={() => setQuery("")}>Clear</button>}
      </div>
      <div className="ilm-khazana-heading">
        <div><h3>All Courses</h3><p>Find lectures and guided courses from your favourite teachers</p></div>
        <span className="ilm-catalog-count" aria-live="polite">{filteredCount} courses</span>
      </div>
      <div className="ilm-khazana-filters" aria-label="Khazana catalogue filters">
        <label>Subjects
          <select aria-label="Filter subjects" value={subjectId} onChange={e => setSubjectId(e.target.value)}>
            <option value="">All subjects</option>
            {subjects.map(s => <option value={s.id} key={s.id}>{s.title}</option>)}
          </select>
        </label>
        <label>Teachers
          <select aria-label="Filter teachers" value={teacher} onChange={e => setTeacher(e.target.value)}>
            <option value="">All teachers</option>
            {teachers.map(([name]) => <option value={name} key={name}>{name}</option>)}
          </select>
        </label>
        <label>Course Type
          <select aria-label="Filter course type" value={courseType} onChange={e => setCourseType(e.target.value)}>
            <option value="">All course types</option>
            {courseTypes.map(t => <option value={t} key={t}>{t}</option>)}
          </select>
        </label>
        <label>Year
          <select aria-label="Filter year" value={year} onChange={e => setYear(e.target.value)}>
            <option value="">All years</option>
            {years.map(y => <option value={y} key={y}>{y}</option>)}
          </select>
        </label>
        <label>Batch
          <select aria-label="Filter batch" value={batchFilter} onChange={e => setBatchFilter(e.target.value)}>
            <option value="">All batches</option>
            {batches.map(value => <option value={value} key={value}>{value}</option>)}
          </select>
        </label>
        <label>Sort
          <select aria-label="Sort Khazana courses" value={sortCourses} onChange={e => setSortCourses(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title A–Z</option>
          </select>
        </label>
        {(query || subjectId || teacher || year || courseType || batchFilter || sortCourses !== "newest") && (
          <button className="ilm-filter-reset" type="button" onClick={() => {
            setQuery(""); setSubjectId(""); setTeacher(""); setYear(""); setCourseType(""); setBatchFilter(""); setSortCourses("newest");
          }}>Reset filters</button>
        )}
      </div>
      <div id="khazana-courses" className="ilm-khazana-sections">
        {visibleGroups.map(({subject, group, filtered}, index) => (
          <section className="ilm-khazana-group" key={subject.id} aria-label={subject.title}>
            <div className="ilm-khazana-group-head">
              <div className="ilm-subject-title"><span className="ilm-subject-dot" aria-hidden="true" /><h4>{subject.title}</h4></div>
              <button type="button" onClick={() => onViewSubject(subject)}>View All <span aria-hidden="true">›</span></button>
            </div>
            {group?.source === "user-har-metadata-snapshot" && (
              <p className="ilm-khazana-captured">Partial course list saved on 16 Oct 2026</p>
            )}
            {filtered.length > 0 ? (
              <TeacherCourseRow courses={filtered} subject={subject}
                subjectIndex={index} onOpenCourse={onOpenCourse} />
            ) : (
              <div className="ilm-khazana-placeholder">
                {loading && !group ? (
                  <div className="ilm-course-loading" role="status" aria-label={"Loading " + subject.title + " courses"}>
                    <span /><span /><span />
                  </div>
                ) : group?.error ? "Courses unavailable. Try View All or retry." :
                  "No courses available for this subject."}
                {group?.error && <button type="button" onClick={onRetry}>Retry</button>}
              </div>
            )}
          </section>
        ))}
        {!loading && visibleGroups.length === 0 && (
          <div className="ilm-empty">No matching courses.</div>
        )}
      </div>
      {teachers.length > 0 && (
        <section className="ilm-khazana-teachers" aria-label="Browse by teachers">
          <div className="ilm-khazana-group-head">
            <h4>Browse By Teachers</h4>
            {teacher && <button type="button" onClick={() => setTeacher("")}>All teachers <span aria-hidden="true">›</span></button>}
          </div>
          <div className="ilm-teacher-row">
            {teachers.slice(0, visibleTeacherCount).map(([name, course], index) => (
              <button type="button" key={name}
                className={"ilm-teacher-card" + (teacher === name ? " selected" : "")}
                onClick={() => {
                  if (course.teacherId && /^[0-9a-f]{24}$/i.test(course.teacherId)) {
                    setSelectedTeacher({ id: course.teacherId, name });
                  } else {
                    // Saved/historical metadata sometimes has names but no
                    // provider teacher ID. Filter its real local course rows.
                    setTeacher(name === teacher ? "" : name);
                    setSubjectId("");
                    document.getElementById("khazana-courses")?.scrollIntoView({
                      behavior: "smooth", block: "start"
                    });
                  }
                }}>
                <TeacherPortrait course={course} name={name} index={index} />
                <small>{name}</small>
              </button>
            ))}
          </div>
          {teachersLoadError && (
            <div className="ilm-load-more-error" role="alert">
              Couldn’t load more teacher courses: {teachersLoadError}
              <button type="button" onClick={onLoadMoreTeachers}>Retry</button>
            </div>
          )}
          <div className="ilm-teacher-load-actions">
            <span aria-live="polite">Showing {Math.min(visibleTeacherCount, teachers.length)} of {teachers.length}</span>
            {canLoadMoreTeachers && (
              <button type="button" className="ilm-load-more-button"
                disabled={teachersLoading}
                onClick={() => {
                  if (moreLocalTeachers) {
                    setVisibleTeacherCount((count) => count + 12);
                  } else {
                    setVisibleTeacherCount((count) => count + 12);
                    onLoadMoreTeachers();
                  }
                }}>
                {teachersLoading ? "Loading teachers…" : "Load More Teachers"} {!teachersLoading && <span aria-hidden="true">↓</span>}
              </button>
            )}
            {visibleTeacherCount > 12 && (
              <button type="button" className="ilm-show-less" onClick={() => setVisibleTeacherCount(12)}>
                Show Less
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
