"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  type TrackerBatch,
  type TrackerPlan,
  type TrackerSnapshot,
  firstTrackerText,
  readTrackerEnrolledBatches,
  readTrackerPlan,
  readTrackerSnapshot,
  syncTrackerSnapshot,
  trackerAddDays,
  trackerBacklogItems,
  trackerBatchId,
  trackerBatchImage,
  trackerBatchName,
  trackerBatchSubtitle,
  trackerDayItems,
  trackerSelectedSummary,
  trackerToday,
  writeTrackerPlan,
} from "../../lib/pwmax-tracker";

const TELEGRAM = "https://t.me/pw_max";

type SetupStep = "batch" | "content" | "chapters" | "plan" | "dashboard";

function prettyMinutes(minutes: number) {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe}m`;
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function prettyDate(day: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(`${day}T06:30:00.000Z`));
}

function dominantTeacher(snapshot: TrackerSnapshot, subjectId: string) {
  const subject = snapshot.subjects.find((row) => row.id === subjectId);
  if (!subject) return "";
  const counts = new Map<string, number>();
  for (const chapter of subject.chapters) {
    for (const lecture of chapter.lectures) {
      if (!lecture.teacher) continue;
      counts.set(lecture.teacher, (counts.get(lecture.teacher) || 0) + 1);
    }
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return ranked[0]?.[0] || subject.teachers[0] || "";
}

function Shell({
  children,
  title = "Tracker",
}: {
  children: React.ReactNode;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tracker-app">
      <style>{CSS}</style>
      <button className={open ? "nav-mask show" : "nav-mask"} onClick={() => setOpen(false)} aria-label="Close menu" />
      <aside className={open ? "sidebar open" : "sidebar"}>
        <div className="brand">
          <span className="brand-mark">PW</span>
          <div><b>PW MAX</b><small>Study</small></div>
        </div>
        <nav onClick={() => setOpen(false)}>
          <Nav href="/study" icon="⌂" label="Study" />
          <Nav href="/tracker" icon="◫" label="Tracker" active />
          <Nav href="/study/batches" icon="▦" label="Batches" />
          <Nav href="/study/mybatches" icon="◈" label="My Batches" />
          <Nav href={TELEGRAM} icon="➤" label="Join Telegram" external />
          <Nav href="/study/donate-batch" icon="♡" label="Donate Batch" />
          <Nav href="/study/test-series" icon="✓" label="Test Series" />
          <Nav href="/study/books" icon="▤" label="Digital Books" />
          <Nav href="/contact" icon="@" label="Contact Us" />
        </nav>
        <div className="side-note"><span>TRACKER 360</span><b>Batch-aware planner</b><small>Local-first · daily profile backup</small></div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="top-left">
            <button className="hamb" onClick={() => setOpen(true)} aria-label="Open menu">☰</button>
            <Link href="/study" className="back">‹ Back</Link>
            <span className="crumb">{title}</span>
          </div>
          <Link href="/profile" className="profile-pill">PW</Link>
        </header>
        {children}
      </div>
    </div>
  );
}

function Nav({
  href,
  icon,
  label,
  active,
  external,
}: {
  href: string;
  icon: string;
  label: string;
  active?: boolean;
  external?: boolean;
}) {
  const body = <><span className="nav-icon">{icon}</span><span>{label}</span></>;
  if (external) return <a href={href} target="_blank" rel="noopener noreferrer" className={active ? "active" : ""}>{body}</a>;
  return <Link href={href} className={active ? "active" : ""}>{body}</Link>;
}

function BatchCard({
  batch,
  onClick,
}: {
  batch: TrackerBatch;
  onClick: () => void;
}) {
  const image = trackerBatchImage(batch);
  return (
    <button className="batch-card" onClick={onClick}>
      <div className="batch-image">
        {image ? <img src={image} alt="" loading="lazy" /> : <span>PW</span>}
        <i>✓ Enrolled</i>
      </div>
      <div className="batch-copy">
        <small>TRACK THIS BATCH</small>
        <h3>{trackerBatchName(batch)}</h3>
        <p>{trackerBatchSubtitle(batch)}</p>
        <b>Set up tracker <span>→</span></b>
      </div>
    </button>
  );
}

export default function TrackerPage() {
  const [ready, setReady] = useState(false);
  const [batches, setBatches] = useState<TrackerBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [snapshot, setSnapshot] = useState<TrackerSnapshot | null>(null);
  const [plan, setPlan] = useState<TrackerPlan | null>(null);
  const [step, setStep] = useState<SetupStep>("batch");
  const [syncing, setSyncing] = useState(false);
  const [syncLabel, setSyncLabel] = useState("");
  const [syncDone, setSyncDone] = useState(0);
  const [syncTotal, setSyncTotal] = useState(1);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [teacherBySubject, setTeacherBySubject] = useState<Record<string, string>>({});
  const [chaptersBySubject, setChaptersBySubject] = useState<Record<string, string[]>>({});
  const [planDays, setPlanDays] = useState<90 | 120>(90);
  const [style, setStyle] = useState<"rotation" | "focus">("rotation");
  const [speed, setSpeed] = useState(1.25);
  const [dailyCeiling, setDailyCeiling] = useState(360);
  const [day, setDay] = useState(() => trackerToday());
  const [error, setError] = useState("");

  const selectedBatch = useMemo(
    () => batches.find((batch) => trackerBatchId(batch) === selectedBatchId) || null,
    [batches, selectedBatchId],
  );

  useEffect(() => {
    const enrolled = readTrackerEnrolledBatches();
    setBatches(enrolled);
    const remembered = localStorage.getItem("pwmax:tracker360:selected-batch:v3") || "";
    const batch = enrolled.find((item) => trackerBatchId(item) === remembered);
    if (batch) {
      const id = trackerBatchId(batch);
      const savedSnapshot = readTrackerSnapshot(id);
      const savedPlan = readTrackerPlan(id);
      setSelectedBatchId(id);
      setSnapshot(savedSnapshot);
      setPlan(savedPlan);
      if (savedPlan && savedSnapshot) {
        applyPlanDefaults(savedPlan);
        setStep("dashboard");
      } else if (savedSnapshot) {
        applySnapshotDefaults(savedSnapshot);
        setStep("content");
      }
    }
    setReady(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyPlanDefaults(value: TrackerPlan) {
    setSelectedSubjects(value.selectedSubjects);
    setTeacherBySubject(value.teacherBySubject || {});
    setChaptersBySubject(value.chaptersBySubject || {});
    setPlanDays(value.planDays);
    setStyle(value.style);
    setSpeed(value.playbackSpeed);
    setDailyCeiling(value.dailyCeilingMinutes);
  }

  function applySnapshotDefaults(value: TrackerSnapshot) {
    const subjectIds = value.subjects.map((subject) => subject.id);
    const teachers: Record<string, string> = {};
    const chapters: Record<string, string[]> = {};
    for (const subject of value.subjects) {
      teachers[subject.id] = dominantTeacher(value, subject.id);
      chapters[subject.id] = subject.chapters.map((chapter) => chapter.id);
    }
    setSelectedSubjects(subjectIds);
    setTeacherBySubject(teachers);
    setChaptersBySubject(chapters);
    setPlanDays(90);
    setStyle("rotation");
    setSpeed(1.25);
  }

  async function chooseBatch(batch: TrackerBatch, force = false) {
    const id = trackerBatchId(batch);
    if (!id) return;
    setSelectedBatchId(id);
    localStorage.setItem("pwmax:tracker360:selected-batch:v3", id);
    const existingPlan = readTrackerPlan(id);
    const cached = !force ? readTrackerSnapshot(id) : null;
    if (cached) {
      setSnapshot(cached);
      setPlan(existingPlan);
      if (existingPlan) {
        applyPlanDefaults(existingPlan);
        setStep("dashboard");
      } else {
        applySnapshotDefaults(cached);
        const initial: TrackerPlan = {
          v: 3,
          batchId: id,
          batchName: trackerBatchName(batch),
          startedAt: trackerToday(),
          planDays: 90,
          style: "rotation",
          playbackSpeed: 1.25,
          dailyCeilingMinutes: 360,
          selectedSubjects: cached.subjects.map((subject) => subject.id),
          teacherBySubject: Object.fromEntries(cached.subjects.map((subject) => [subject.id, dominantTeacher(cached, subject.id)])),
          chaptersBySubject: Object.fromEntries(cached.subjects.map((subject) => [subject.id, subject.chapters.map((chapter) => chapter.id)])),
          completedIds: [],
          completedAt: {},
        };
        const summary = trackerSelectedSummary(cached, initial);
        setDailyCeiling(Math.max(120, summary.recommendedPerDay));
        setStep("content");
      }
      return;
    }

    setStep("content");
    setSyncing(true);
    setError("");
    setSyncLabel("Preparing batch tracker…");
    try {
      const value = await syncTrackerSnapshot(batch, (progress) => {
        setSyncDone(progress.done);
        setSyncTotal(Math.max(1, progress.total));
        setSyncLabel(progress.label);
      });
      setSnapshot(value);
      setPlan(existingPlan);
      applySnapshotDefaults(value);
      const initial: TrackerPlan = {
        v: 3,
        batchId: id,
        batchName: trackerBatchName(batch),
        startedAt: trackerToday(),
        planDays: 90,
        style: "rotation",
        playbackSpeed: 1.25,
        dailyCeilingMinutes: 360,
        selectedSubjects: value.subjects.map((subject) => subject.id),
        teacherBySubject: Object.fromEntries(value.subjects.map((subject) => [subject.id, dominantTeacher(value, subject.id)])),
        chaptersBySubject: Object.fromEntries(value.subjects.map((subject) => [subject.id, subject.chapters.map((chapter) => chapter.id)])),
        completedIds: [],
        completedAt: {},
      };
      const summary = trackerSelectedSummary(value, initial);
      setDailyCeiling(Math.max(120, summary.recommendedPerDay));
    } catch (reason: any) {
      setError(firstTrackerText(reason?.message, "Tracker content could not be loaded."));
    } finally {
      setSyncing(false);
    }
  }

  function changeBatch() {
    setSelectedBatchId("");
    setSnapshot(null);
    setPlan(null);
    setStep("batch");
    setError("");
    localStorage.removeItem("pwmax:tracker360:selected-batch:v3");
  }

  function toggleSubject(id: string) {
    setSelectedSubjects((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      const next = [...current, id];
      if (snapshot && !(chaptersBySubject[id]?.length)) {
        const subject = snapshot.subjects.find((row) => row.id === id);
        if (subject) setChaptersBySubject((old) => ({ ...old, [id]: subject.chapters.map((chapter) => chapter.id) }));
      }
      return next;
    });
  }

  const draftPlan = useMemo<TrackerPlan | null>(() => {
    if (!snapshot || !selectedBatchId) return null;
    return {
      v: 3,
      batchId: selectedBatchId,
      batchName: snapshot.batchName,
      startedAt: trackerToday(),
      planDays,
      style,
      playbackSpeed: speed,
      dailyCeilingMinutes: dailyCeiling,
      selectedSubjects,
      teacherBySubject,
      chaptersBySubject,
      completedIds: plan?.completedIds || [],
      completedAt: plan?.completedAt || {},
    };
  }, [snapshot, selectedBatchId, planDays, style, speed, dailyCeiling, selectedSubjects, teacherBySubject, chaptersBySubject, plan]);

  const summary = useMemo(
    () => snapshot && draftPlan ? trackerSelectedSummary(snapshot, draftPlan) : null,
    [snapshot, draftPlan],
  );

  function createPlan() {
    if (!draftPlan || !summary || !selectedSubjects.length) return;
    const next = {
      ...draftPlan,
      dailyCeilingMinutes: Math.max(30, dailyCeiling || summary.recommendedPerDay),
      startedAt: plan?.startedAt || trackerToday(),
    };
    writeTrackerPlan(next);
    setPlan(next);
    setDay(trackerToday());
    setStep("dashboard");
  }

  function updatePlan(next: TrackerPlan) {
    writeTrackerPlan(next);
    setPlan(next);
  }

  if (!ready) return <Shell><div className="center-state">Loading tracker…</div></Shell>;

  if (step === "batch" || !selectedBatch) {
    return (
      <Shell title="Tracker 360">
        <main className="content">
          <section className="intro">
            <span className="kicker">PERSONALISED STUDY TRACKER</span>
            <h1>Select an enrolled batch.</h1>
            <p>PWMAX scans that batch’s real subjects, chapters, faculty, lecture durations, DPP counts and tests before creating your plan.</p>
            <WizardRail active={1} />
          </section>
          {batches.length ? (
            <div className="batch-grid">{batches.map((batch) => <BatchCard key={trackerBatchId(batch)} batch={batch} onClick={() => void chooseBatch(batch)} />)}</div>
          ) : (
            <div className="empty-card"><b>No enrolled batch yet</b><p>Enroll from Batches first, then return here.</p><Link href="/study/batches">Browse batches →</Link></div>
          )}
        </main>
      </Shell>
    );
  }

  if (step === "content") {
    return (
      <Shell title="Personalise Tracker">
        <main className="content">
          <BatchHeader batch={selectedBatch} onChange={changeBatch} />
          <WizardRail active={2} />
          {syncing ? (
            <div className="scan-card">
              <span className="scan-spin" />
              <h2>Reading your batch…</h2>
              <p>{syncLabel}</p>
              <div className="scan-bar"><i style={{ width: `${Math.min(100, Math.round(syncDone / syncTotal * 100))}%` }} /></div>
              <small>One-time content scan; snapshot is cached on this device.</small>
            </div>
          ) : error ? (
            <div className="error-card"><b>Could not prepare tracker</b><p>{error}</p><button onClick={() => void chooseBatch(selectedBatch, true)}>Retry scan</button></div>
          ) : snapshot ? (
            <>
              <Stats snapshot={snapshot} summary={summary} />
              <section className="panel">
                <div className="panel-head"><div><span>STEP 1</span><h2>Choose subjects & faculty</h2><p>Select subjects that belong in your plan, then choose a teacher for each.</p></div><b>{selectedSubjects.length}/{snapshot.subjects.length}</b></div>
                <div className="subject-list">
                  {snapshot.subjects.map((subject) => {
                    const selected = selectedSubjects.includes(subject.id);
                    const teacher = teacherBySubject[subject.id] || "";
                    const lectureCount = subject.chapters.reduce((sum, chapter) => sum + chapter.lectureTotal, 0);
                    const dppCount = subject.chapters.reduce((sum, chapter) => sum + chapter.dppTotal, 0);
                    return (
                      <article className={selected ? "subject-card selected" : "subject-card"} key={subject.id}>
                        <button className="subject-toggle" onClick={() => toggleSubject(subject.id)}><span>{selected ? "✓" : ""}</span><div><b>{subject.name}</b><small>{subject.chapters.length} chapters · {lectureCount} lectures · {dppCount} DPP</small></div></button>
                        {selected ? (
                          <label className="teacher-select"><span>Preferred teacher</span><select value={teacher} onChange={(e) => setTeacherBySubject((old) => ({ ...old, [subject.id]: e.target.value }))}>
                            {!subject.teachers.length ? <option value="">All available faculty</option> : null}
                            {subject.teachers.map((name) => <option value={name} key={name}>{name}</option>)}
                          </select></label>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
                <div className="panel-actions"><button className="ghost" onClick={() => void chooseBatch(selectedBatch, true)}>Refresh batch data</button><button className="primary" disabled={!selectedSubjects.length} onClick={() => setStep("chapters")}>Choose chapters <span>→</span></button></div>
              </section>
            </>
          ) : null}
        </main>
      </Shell>
    );
  }

  if (step === "chapters" && snapshot) {
    return (
      <Shell title="Choose Chapters">
        <main className="content">
          <BatchHeader batch={selectedBatch} onChange={changeBatch} />
          <WizardRail active={3} />
          <section className="panel">
            <div className="panel-head"><div><span>STEP 2</span><h2>Choose chapters</h2><p>All chapters are selected by default. Remove anything you don’t want in this plan.</p></div></div>
            <div className="chapter-subjects">
              {snapshot.subjects.filter((subject) => selectedSubjects.includes(subject.id)).map((subject) => {
                const chosen = new Set(chaptersBySubject[subject.id] || []);
                const all = subject.chapters.length > 0 && chosen.size === subject.chapters.length;
                return (
                  <section className="chapter-group" key={subject.id}>
                    <div className="chapter-group-head"><div><b>{subject.name}</b><small>{chosen.size}/{subject.chapters.length} selected</small></div><button onClick={() => setChaptersBySubject((old) => ({ ...old, [subject.id]: all ? [] : subject.chapters.map((chapter) => chapter.id) }))}>{all ? "Clear all" : "Select all"}</button></div>
                    <div className="chapter-grid">
                      {subject.chapters.map((chapter) => {
                        const checked = chosen.has(chapter.id);
                        return (
                          <button key={chapter.id} className={checked ? "chapter selected" : "chapter"} onClick={() => setChaptersBySubject((old) => {
                            const list = new Set(old[subject.id] || []);
                            if (list.has(chapter.id)) list.delete(chapter.id); else list.add(chapter.id);
                            return { ...old, [subject.id]: [...list] };
                          })}>
                            <span>{checked ? "✓" : ""}</span>
                            <div><b>{chapter.title}</b><small>{chapter.lectureTotal} lectures · {chapter.dppTotal} DPP · {prettyMinutes(chapter.lectureMinutes)}</small></div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
            <div className="panel-actions"><button className="ghost" onClick={() => setStep("content")}>← Subjects & faculty</button><button className="primary" disabled={!summary?.chapters} onClick={() => {
              if (summary?.recommendedPerDay) setDailyCeiling(Math.max(60, summary.recommendedPerDay));
              setStep("plan");
            }}>Plan duration <span>→</span></button></div>
          </section>
        </main>
      </Shell>
    );
  }

  if (step === "plan" && snapshot && draftPlan && summary) {
    const recommended = summary.recommendedPerDay;
    const perDayLectures = summary.lecturesPerDay;
    const perDayDpp = summary.dppPerDay;
    return (
      <Shell title="Build Daily Plan">
        <main className="content">
          <BatchHeader batch={selectedBatch} onChange={changeBatch} />
          <WizardRail active={4} />
          <Stats snapshot={snapshot} summary={summary} />
          <div className="plan-grid">
            <section className="panel compact-panel">
              <div className="panel-head"><div><span>STEP 3</span><h2>How many days?</h2><p>Choose your completion window.</p></div></div>
              <div className="choice-pair">
                {[90, 120].map((value) => <button key={value} className={planDays === value ? "choice active" : "choice"} onClick={() => setPlanDays(value as 90 | 120)}><strong>{value}</strong><b>{value === 90 ? "Focus plan" : "Balanced plan"}</b><small>{value === 90 ? "Faster daily pace" : "More breathing room"}</small></button>)}
              </div>
            </section>
            <section className="panel compact-panel">
              <div className="panel-head"><div><span>STEP 4</span><h2>Study style</h2><p>How PWMAX should order your daily goals.</p></div></div>
              <div className="choice-pair">
                <button className={style === "rotation" ? "choice active" : "choice"} onClick={() => setStyle("rotation")}><strong>↻</strong><b>Rotation</b><small>Mix selected subjects each day</small></button>
                <button className={style === "focus" ? "choice active" : "choice"} onClick={() => setStyle("focus")}><strong>→</strong><b>Focus</b><small>Finish chapters subject by subject</small></button>
              </div>
            </section>
            <section className="panel compact-panel">
              <div className="panel-head"><div><span>STEP 5</span><h2>Playback speed</h2><p>Used to calculate lecture watch hours.</p></div></div>
              <div className="speed-row">{[1, 1.25, 1.5, 2].map((value) => <button key={value} className={speed === value ? "speed active" : "speed"} onClick={() => setSpeed(value)}>{value}×</button>)}</div>
            </section>
            <section className="panel compact-panel">
              <div className="panel-head"><div><span>STEP 6</span><h2>Daily ceiling</h2><p>Recommended from selected workload.</p></div></div>
              <div className="daily-recommend"><strong>{prettyMinutes(recommended)}</strong><span>recommended / day</span></div>
              <input className="range" type="range" min={60} max={720} step={30} value={dailyCeiling} onChange={(e) => setDailyCeiling(Number(e.target.value))} />
              <div className="range-copy"><span>1h</span><b>{prettyMinutes(dailyCeiling)} selected</b><span>12h</span></div>
            </section>
          </div>

          <section className="goal-preview">
            <div><span>YOUR DAILY PACE</span><h2>About {prettyMinutes(dailyCeiling)} per day</h2><p>PWMAX will assign real batch items within this ceiling. A day counts complete only when every assigned goal is checked off.</p></div>
            <div className="goal-numbers"><div><b>{perDayLectures}</b><span>lectures/day avg</span></div><div><b>{perDayDpp}</b><span>DPP/day avg</span></div><div><b>{summary.chapters}</b><span>chapters selected</span></div></div>
          </section>
          {dailyCeiling < recommended ? <div className="warning">Selected ceiling is below the calculated pace. Some work may overflow into later days/backlog.</div> : null}
          <div className="panel-actions sticky-actions"><button className="ghost" onClick={() => setStep("chapters")}>← Chapters</button><button className="primary big" onClick={createPlan}>Create my tracker <span>→</span></button></div>
        </main>
      </Shell>
    );
  }

  if (step === "dashboard" && snapshot && plan) {
    const today = trackerToday();
    const todayItems = trackerDayItems(snapshot, plan, day);
    const completed = new Set(plan.completedIds);
    const done = todayItems.filter((item) => completed.has(item.id)).length;
    const doneMinutes = todayItems.filter((item) => completed.has(item.id)).reduce((sum, item) => sum + item.minutes, 0);
    const totalMinutes = todayItems.reduce((sum, item) => sum + item.minutes, 0);
    const backlog = trackerBacklogItems(snapshot, plan, today);
    const dayComplete = todayItems.length > 0 && done === todayItems.length;
    const planSummary = trackerSelectedSummary(snapshot, plan);
    const dayIndex = Math.max(0, Math.floor((new Date(`${today}T12:00:00`).getTime() - new Date(`${plan.startedAt}T12:00:00`).getTime()) / 86400000)) + 1;

    const toggle = (id: string) => {
      const isDone = completed.has(id);
      const completedIds = isDone ? plan.completedIds.filter((value) => value !== id) : [...plan.completedIds, id];
      const completedAt = { ...plan.completedAt };
      if (isDone) delete completedAt[id]; else completedAt[id] = Date.now();
      updatePlan({ ...plan, completedIds, completedAt, lastOpenedDay: today });
    };

    return (
      <Shell title="Tracker Dashboard">
        <main className="content dashboard-content">
          <section className="dash-hero">
            <div className="dash-batch-img">{trackerBatchImage(selectedBatch) ? <img src={trackerBatchImage(selectedBatch)} alt="" /> : <span>PW</span>}</div>
            <div className="dash-copy"><span>PWMAX TRACKER 360</span><h1>{trackerBatchName(selectedBatch)}</h1><p>{plan.planDays}-day {plan.style} plan · {plan.playbackSpeed}× speed · {prettyMinutes(plan.dailyCeilingMinutes)}/day</p><div><button onClick={() => setStep("content")}>Edit plan</button><button onClick={changeBatch}>Change batch</button></div></div>
            <div className={dayComplete ? "day-score complete" : "day-score"}><strong>{todayItems.length ? Math.round(done / todayItems.length * 100) : 0}%</strong><span>{dayComplete ? "DAY DONE ✓" : "TODAY"}</span></div>
          </section>

          <section className="dashboard-stats">
            <div><small>PLAN DAY</small><b>{Math.min(plan.planDays, dayIndex)} / {plan.planDays}</b></div>
            <div><small>TODAY GOALS</small><b>{done} / {todayItems.length}</b></div>
            <div><small>DONE TIME</small><b>{prettyMinutes(doneMinutes)}</b></div>
            <div><small>BACKLOG</small><b>{backlog.length}</b></div>
          </section>

          <section className="week-strip">
            {Array.from({ length: 7 }, (_, index) => trackerAddDays(today, index - 3)).map((value) => {
              const rows = trackerDayItems(snapshot, plan, value);
              const completedRows = rows.filter((item) => completed.has(item.id)).length;
              return <button key={value} className={day === value ? "day active" : "day"} onClick={() => setDay(value)}><span>{prettyDate(value).split(" ")[0]}</span><b>{new Date(`${value}T12:00:00`).getDate()}</b><small>{rows.length ? `${completedRows}/${rows.length}` : "—"}</small></button>;
            })}
          </section>

          <div className="dash-grid">
            <section className="panel">
              <div className="daily-head"><div><span className="eyebrow">DAILY GOALS</span><h2>{day === today ? "Today’s targets" : prettyDate(day)}</h2><p>{prettyMinutes(totalMinutes)} planned · every item must be done to close the day.</p></div><div className={dayComplete ? "goal-badge done" : "goal-badge"}>{dayComplete ? "✓ Completed" : `${done}/${todayItems.length} done`}</div></div>
              <div className="goal-list">
                {todayItems.length ? todayItems.map((item, index) => {
                  const checked = completed.has(item.id);
                  return (
                    <button className={checked ? "goal-row done" : "goal-row"} key={item.id} onClick={() => toggle(item.id)}>
                      <span className="goal-check">{checked ? "✓" : index + 1}</span>
                      <span className={item.kind === "lecture" ? "goal-type lecture" : "goal-type dpp"}>{item.kind === "lecture" ? "▶" : "DPP"}</span>
                      <span className="goal-copy"><b>{item.title}</b><small>{item.subjectName} · {item.chapterName}{item.teacher ? ` · ${item.teacher}` : ""}</small></span>
                      <span className="goal-time">{prettyMinutes(item.minutes)}</span>
                    </button>
                  );
                }) : <div className="empty-goals">No items assigned for this day.</div>}
              </div>
            </section>

            <aside className="dash-side">
              <section className="panel backlog-panel">
                <div className="side-title"><span>BACKLOG</span><b>{backlog.length ? `${backlog.length} pending` : "All clear"}</b></div>
                {backlog.length ? backlog.slice(0, 10).map((item) => <div className="backlog-row" key={`${item.day}:${item.id}`}><span className={item.kind}>{item.kind === "lecture" ? "▶" : "D"}</span><div><b>{item.title}</b><small>{prettyDate(item.day)} · {item.subjectName}</small></div><button onClick={() => toggle(item.id)}>Done</button></div>) : <p className="clear">No missed goals from earlier days.</p>}
              </section>
              <section className="panel batch-totals">
                <div className="side-title"><span>SELECTED LOAD</span><b>Plan snapshot</b></div>
                <div className="mini-grid"><div><b>{planSummary.lectures}</b><small>lectures</small></div><div><b>{prettyMinutes(planSummary.adjustedDetectedMinutes)}</b><small>detected watch time</small></div><div><b>{planSummary.dpp}</b><small>DPP</small></div><div><b>{planSummary.testsLoaded ? planSummary.tests : "—"}</b><small>tests</small></div></div>
                {planSummary.unknownDurationLectures ? <p className="micro-note">{planSummary.unknownDurationLectures} lectures have no detectable duration; scheduling uses 90m fallback only for those items.</p> : null}
              </section>
            </aside>
          </div>
          <p className="save-note">✓ Progress saves instantly in localStorage. Once per day after 6:00 PM IST, a compact tracker backup syncs to your PWMAX profile.</p>
        </main>
      </Shell>
    );
  }

  return <Shell><div className="center-state">Tracker is loading…</div></Shell>;
}

function BatchHeader({ batch, onChange }: { batch: TrackerBatch; onChange: () => void }) {
  return <section className="batch-header"><div className="batch-header-image">{trackerBatchImage(batch) ? <img src={trackerBatchImage(batch)} alt="" /> : <span>PW</span>}</div><div><small>SELECTED BATCH</small><b>{trackerBatchName(batch)}</b><span>{trackerBatchSubtitle(batch)}</span></div><button onClick={onChange}>Change</button></section>;
}

function WizardRail({ active }: { active: number }) {
  const steps = ["Batch", "Subject & teacher", "Chapters", "Plan"];
  return <div className="wizard">{steps.map((label, index) => <div className={index + 1 <= active ? "wizard-step active" : "wizard-step"} key={label}><span>{index + 1 < active ? "✓" : index + 1}</span><b>{label}</b></div>)}</div>;
}

function Stats({ snapshot, summary }: { snapshot: TrackerSnapshot; summary: ReturnType<typeof trackerSelectedSummary> | null }) {
  const value = summary || {
    lectures: snapshot.totalLectures,
    detectedLectureMinutes: snapshot.totalLectureMinutes,
    adjustedDetectedMinutes: snapshot.totalLectureMinutes,
    dpp: snapshot.totalDpp,
    tests: snapshot.testsTotal,
    testsLoaded: snapshot.testsLoaded,
    chapters: snapshot.totalChapters,
    unknownDurationLectures: 0,
  } as any;
  return <section className="scan-stats"><div><span>▶</span><b>{value.lectures}</b><small>Lectures</small></div><div><span>◷</span><b>{prettyMinutes(value.detectedLectureMinutes)}</b><small>Raw lecture time</small></div><div><span>▣</span><b>{value.dpp}</b><small>DPP / practice</small></div><div><span>✓</span><b>{value.testsLoaded ? value.tests : "—"}</b><small>Batch tests</small></div><div><span>▤</span><b>{value.chapters}</b><small>Chapters</small></div></section>;
}

const CSS = String.raw`
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#f5f7fb}.tracker-app{min-height:100dvh;background:#f5f7fb;color:#101828;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex}.sidebar{width:248px;min-width:248px;height:100dvh;position:sticky;top:0;background:#fff;border-right:1px solid #e4e7ec;display:flex;flex-direction:column;z-index:100}.brand{height:72px;display:flex;align-items:center;gap:11px;padding:0 21px;border-bottom:1px solid #f0f1f4}.brand-mark{width:38px;height:38px;border-radius:12px;background:#6941c6;color:#fff;display:grid;place-items:center;font-size:12px;font-weight:950;box-shadow:0 8px 22px #6941c635}.brand div{display:grid}.brand b{font-size:14px}.brand small{font-size:9px;color:#98a2b3}.sidebar nav{padding:13px 8px;display:grid;gap:3px}.sidebar nav a{height:43px;border-radius:9px;display:flex;align-items:center;gap:11px;padding:0 13px;text-decoration:none;color:#344054;font-size:11px;font-weight:720}.sidebar nav a:hover{background:#f9fafb}.sidebar nav a.active{background:#101828;color:#fff}.nav-icon{width:24px;text-align:center;font-size:15px}.side-note{margin:auto 12px 14px;padding:13px;border-radius:13px;background:linear-gradient(135deg,#f4f3ff,#eff8ff);display:grid;gap:3px}.side-note span{font-size:7px;letter-spacing:1px;font-weight:900;color:#6941c6}.side-note b{font-size:10px}.side-note small{font-size:8px;color:#667085}.main{min-width:0;flex:1}.topbar{height:58px;position:sticky;top:0;z-index:80;display:flex;align-items:center;justify-content:space-between;padding:0 18px;background:#ffffffed;border-bottom:1px solid #e4e7ec;backdrop-filter:blur(12px)}.top-left{display:flex;align-items:center;gap:10px}.hamb{display:none;border:0;background:transparent;font-size:18px}.back{color:#344054;text-decoration:none;font-size:11px;font-weight:800}.crumb{padding-left:10px;border-left:1px solid #e4e7ec;color:#98a2b3;font-size:10px}.profile-pill{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:#f2f4f7;color:#475467;text-decoration:none;font-size:9px;font-weight:950}.content{width:min(1150px,calc(100% - 28px));margin:auto;padding:20px 0 34px}.intro{text-align:center;padding:32px 10px 12px}.kicker,.eyebrow{font-size:8px;letter-spacing:1.5px;font-weight:950;color:#6941c6}.intro h1{margin:9px 0 8px;font-size:clamp(30px,4vw,44px);letter-spacing:-1.7px}.intro p{max-width:710px;margin:auto;color:#667085;font-size:11px;line-height:1.65}.wizard{width:min(680px,100%);margin:25px auto 20px;display:grid;grid-template-columns:repeat(4,1fr);position:relative}.wizard:before{content:"";position:absolute;top:14px;left:12.5%;right:12.5%;height:2px;background:#e4e7ec}.wizard-step{position:relative;z-index:1;display:grid;justify-items:center;gap:6px;color:#98a2b3}.wizard-step span{width:29px;height:29px;border-radius:50%;border:2px solid #e4e7ec;background:#fff;display:grid;place-items:center;font-size:8px;font-weight:900}.wizard-step b{font-size:8px}.wizard-step.active{color:#6941c6}.wizard-step.active span{background:#6941c6;border-color:#6941c6;color:#fff}.batch-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:15px}.batch-card{border:1px solid #e4e7ec;border-radius:17px;background:#fff;padding:0;overflow:hidden;text-align:left;cursor:pointer;transition:.18s;box-shadow:0 6px 20px #10182808}.batch-card:hover{transform:translateY(-3px);border-color:#c7b9ff;box-shadow:0 16px 38px #10182812}.batch-image{height:150px;position:relative;background:#f4f3ff;overflow:hidden;display:grid;place-items:center;color:#6941c6;font-size:28px;font-weight:950}.batch-image img{width:100%;height:100%;object-fit:cover}.batch-image i{position:absolute;left:10px;top:10px;padding:5px 8px;border-radius:999px;background:#ffffffed;color:#027a48;font-style:normal;font-size:7px;font-weight:950}.batch-copy{padding:14px}.batch-copy small{font-size:7px;letter-spacing:1px;font-weight:900;color:#6941c6}.batch-copy h3{margin:6px 0 4px;font-size:14px;line-height:1.35}.batch-copy p{height:30px;margin:0;color:#667085;font-size:9px;line-height:1.5;overflow:hidden}.batch-copy>b{margin-top:12px;padding-top:10px;border-top:1px solid #f0f1f4;display:flex;justify-content:space-between;color:#344054;font-size:9px}.batch-copy>b span{color:#6941c6;font-size:16px}.empty-card{max-width:520px;margin:50px auto;padding:38px;text-align:center;border:1px dashed #d0d5dd;border-radius:16px;background:#fff}.empty-card b{font-size:16px}.empty-card p{font-size:10px;color:#667085}.empty-card a{display:inline-block;margin-top:6px;padding:10px 13px;border-radius:9px;background:#6941c6;color:#fff;text-decoration:none;font-size:9px;font-weight:850}.batch-header{display:grid;grid-template-columns:92px 1fr auto;align-items:center;gap:13px;padding:10px;border:1px solid #e4e7ec;border-radius:14px;background:#fff}.batch-header-image{width:92px;height:58px;border-radius:9px;overflow:hidden;background:#f4f3ff;display:grid;place-items:center;color:#6941c6;font-weight:950}.batch-header-image img{width:100%;height:100%;object-fit:cover}.batch-header>div:nth-child(2){display:grid;min-width:0}.batch-header small{font-size:7px;color:#6941c6;font-weight:950;letter-spacing:1px}.batch-header b{font-size:11px;margin:3px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.batch-header span{font-size:8px;color:#98a2b3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.batch-header button{height:34px;border:1px solid #e4e7ec;border-radius:8px;background:#fff;color:#475467;font-size:8px;font-weight:850;padding:0 10px}.scan-card,.error-card{max-width:580px;margin:40px auto;padding:35px;text-align:center;border:1px solid #e4e7ec;border-radius:18px;background:#fff;box-shadow:0 12px 35px #10182809}.scan-spin{width:34px;height:34px;margin:auto;display:block;border:3px solid #ede9fe;border-top-color:#6941c6;border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.scan-card h2,.error-card h2{font-size:17px}.scan-card p,.error-card p{font-size:10px;color:#667085}.scan-bar{height:6px;background:#f2f4f7;border-radius:99px;overflow:hidden;margin:15px 0}.scan-bar i{display:block;height:100%;background:#6941c6}.scan-card small{font-size:8px;color:#98a2b3}.error-card button{border:0;border-radius:9px;background:#101828;color:#fff;padding:9px 13px;font-size:9px;font-weight:850}.scan-stats{display:grid;grid-template-columns:repeat(5,1fr);gap:9px;margin:12px 0}.scan-stats>div{min-height:75px;padding:11px;border:1px solid #e4e7ec;border-radius:12px;background:#fff;display:grid;grid-template-columns:auto 1fr;column-gap:8px;align-items:center}.scan-stats span{grid-row:1/3;width:28px;height:28px;border-radius:9px;background:#f4f3ff;color:#6941c6;display:grid;place-items:center;font-size:10px}.scan-stats b{font-size:15px}.scan-stats small{font-size:7px;color:#98a2b3}.panel{padding:18px;border:1px solid #e4e7ec;border-radius:17px;background:#fff;box-shadow:0 9px 30px #10182806}.panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:14px}.panel-head>div{display:grid}.panel-head span{font-size:7px;color:#6941c6;font-weight:950;letter-spacing:1px}.panel-head h2{margin:4px 0;font-size:18px;letter-spacing:-.4px}.panel-head p{margin:0;color:#667085;font-size:9px}.panel-head>b{padding:6px 8px;border-radius:999px;background:#f4f3ff;color:#6941c6;font-size:8px}.subject-list{display:grid;grid-template-columns:1fr 1fr;gap:9px}.subject-card{padding:10px;border:1px solid #e4e7ec;border-radius:12px;background:#fff}.subject-card.selected{border-color:#d6bbfb;background:#fcfaff}.subject-toggle{width:100%;display:flex;align-items:center;gap:10px;text-align:left;border:0;background:transparent;padding:0;cursor:pointer}.subject-toggle>span{width:27px;height:27px;border:1px solid #d0d5dd;border-radius:8px;display:grid;place-items:center;color:#fff;font-size:10px}.subject-card.selected .subject-toggle>span{background:#6941c6;border-color:#6941c6}.subject-toggle div{display:grid;gap:3px}.subject-toggle b{font-size:10px}.subject-toggle small{font-size:8px;color:#98a2b3}.teacher-select{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:8px;margin-top:9px;padding-top:9px;border-top:1px solid #f0f1f4}.teacher-select>span{font-size:7px;color:#667085}.teacher-select select{height:32px;min-width:0;border:1px solid #e4e7ec;border-radius:8px;background:#fff;padding:0 7px;font-size:8px}.panel-actions{display:flex;justify-content:space-between;gap:10px;margin-top:15px;padding-top:14px;border-top:1px solid #f0f1f4}.panel-actions button{height:39px;border-radius:9px;padding:0 13px;font-size:9px;font-weight:850;cursor:pointer}.ghost{border:1px solid #e4e7ec;background:#fff;color:#475467}.primary{border:0;background:#6941c6;color:#fff;box-shadow:0 7px 20px #6941c629}.primary:disabled{opacity:.4}.primary span{margin-left:10px;font-size:14px}.chapter-subjects{display:grid;gap:12px}.chapter-group{border:1px solid #f0f1f4;border-radius:13px;padding:11px}.chapter-group-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:9px}.chapter-group-head div{display:grid}.chapter-group-head b{font-size:11px}.chapter-group-head small{font-size:7px;color:#98a2b3}.chapter-group-head button{border:0;background:#f4f3ff;color:#6941c6;border-radius:7px;padding:6px 8px;font-size:7px;font-weight:850}.chapter-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.chapter{display:flex;align-items:center;gap:8px;padding:8px;border:1px solid #e4e7ec;border-radius:9px;background:#fff;text-align:left;cursor:pointer}.chapter>span{width:22px;height:22px;flex:0 0 auto;border:1px solid #d0d5dd;border-radius:6px;display:grid;place-items:center;color:#fff;font-size:8px}.chapter.selected{border-color:#d6bbfb;background:#fcfaff}.chapter.selected>span{background:#6941c6;border-color:#6941c6}.chapter div{min-width:0;display:grid;gap:3px}.chapter b{font-size:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.chapter small{font-size:7px;color:#98a2b3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.plan-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.compact-panel{min-height:185px}.choice-pair{display:grid;grid-template-columns:1fr 1fr;gap:7px}.choice{min-height:92px;border:1px solid #e4e7ec;border-radius:11px;background:#fff;display:grid;place-items:center;padding:8px;cursor:pointer}.choice strong{font-size:20px;color:#98a2b3}.choice b{font-size:9px}.choice small{font-size:7px;color:#98a2b3}.choice.active{border-color:#6941c6;background:#f4f3ff;box-shadow:0 0 0 2px #ede9fe inset}.choice.active strong{color:#6941c6}.speed-row{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}.speed{height:46px;border:1px solid #e4e7ec;border-radius:10px;background:#fff;font-size:11px;font-weight:900}.speed.active{border-color:#6941c6;background:#6941c6;color:#fff}.daily-recommend{display:flex;align-items:baseline;gap:7px}.daily-recommend strong{font-size:22px;color:#6941c6}.daily-recommend span{font-size:8px;color:#667085}.range{width:100%;accent-color:#6941c6;margin:15px 0 5px}.range-copy{display:flex;justify-content:space-between;font-size:7px;color:#98a2b3}.range-copy b{color:#475467}.goal-preview{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:11px;padding:18px 20px;border-radius:16px;background:linear-gradient(135deg,#101828,#29204f);color:#fff}.goal-preview>div:first-child{max-width:560px}.goal-preview span{font-size:7px;letter-spacing:1.2px;color:#c4b5fd;font-weight:950}.goal-preview h2{margin:5px 0;font-size:20px}.goal-preview p{margin:0;color:#aab3c2;font-size:8px;line-height:1.55}.goal-numbers{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.goal-numbers div{min-width:84px;padding:9px;border-radius:10px;background:#ffffff0d;text-align:center}.goal-numbers b{display:block;font-size:15px}.goal-numbers span{font-size:6px;color:#98a2b3;letter-spacing:0}.warning{margin-top:8px;padding:10px 12px;border:1px solid #fedf89;border-radius:10px;background:#fffaeb;color:#b54708;font-size:8px}.sticky-actions{position:sticky;bottom:8px;z-index:20;padding:9px 10px;border:1px solid #e4e7ec;border-radius:13px;background:#ffffffed;box-shadow:0 12px 35px #10182815;backdrop-filter:blur(12px)}.big{min-width:170px}.dash-hero{display:grid;grid-template-columns:130px minmax(0,1fr) 100px;align-items:center;gap:16px;padding:15px;border-radius:18px;background:linear-gradient(135deg,#101828,#251c4a);color:#fff;box-shadow:0 14px 38px #1018281c}.dash-batch-img{height:80px;border-radius:11px;overflow:hidden;background:#30285a;display:grid;place-items:center;font-weight:950}.dash-batch-img img{width:100%;height:100%;object-fit:cover}.dash-copy>span{font-size:7px;letter-spacing:1px;color:#c4b5fd;font-weight:900}.dash-copy h1{margin:4px 0;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dash-copy p{margin:0;color:#aab3c2;font-size:8px}.dash-copy>div{display:flex;gap:6px;margin-top:8px}.dash-copy button{height:27px;border:1px solid #ffffff20;border-radius:7px;background:#ffffff0b;color:#fff;font-size:7px;font-weight:800;padding:0 8px}.day-score{width:82px;height:82px;border-radius:50%;border:7px solid #51476f;display:grid;place-content:center;text-align:center}.day-score.complete{border-color:#12b76a}.day-score strong{font-size:17px}.day-score span{font-size:6px;color:#98a2b3}.dashboard-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0}.dashboard-stats>div{padding:11px;border:1px solid #e4e7ec;border-radius:11px;background:#fff;display:grid;gap:3px}.dashboard-stats small{font-size:6px;color:#98a2b3;letter-spacing:.8px}.dashboard-stats b{font-size:13px}.week-strip{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:10px}.day{min-height:57px;border:1px solid #e4e7ec;border-radius:10px;background:#fff;display:grid;place-items:center;padding:6px;color:#667085}.day span{font-size:7px;font-weight:850;text-transform:uppercase}.day b{font-size:14px;color:#101828}.day small{font-size:7px;color:#98a2b3}.day.active{background:#6941c6;border-color:#6941c6;color:#fff}.day.active b,.day.active small{color:#fff}.dash-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(280px,.7fr);gap:10px}.daily-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.daily-head h2{margin:4px 0;font-size:17px}.daily-head p{margin:0;color:#667085;font-size:8px}.goal-badge{padding:6px 8px;border-radius:999px;background:#f2f4f7;color:#667085;font-size:7px;font-weight:850}.goal-badge.done{background:#ecfdf3;color:#027a48}.goal-list{display:grid;gap:7px;margin-top:12px}.goal-row{min-height:59px;border:1px solid #e4e7ec;border-radius:11px;background:#fff;display:grid;grid-template-columns:29px 30px minmax(0,1fr) auto;align-items:center;gap:8px;padding:8px;text-align:left;cursor:pointer}.goal-row.done{background:#f9fafb;opacity:.7}.goal-check{width:27px;height:27px;border-radius:8px;border:1px solid #d0d5dd;display:grid;place-items:center;font-size:8px;font-weight:900}.goal-row.done .goal-check{background:#12b76a;border-color:#12b76a;color:#fff}.goal-type{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;font-size:7px;font-weight:900}.goal-type.lecture{background:#f4f3ff;color:#6941c6}.goal-type.dpp{background:#eff8ff;color:#1570ef}.goal-copy{min-width:0;display:grid;gap:3px}.goal-copy b{font-size:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.goal-copy small{font-size:7px;color:#98a2b3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.goal-time{font-size:8px;font-weight:850;color:#475467}.empty-goals{padding:25px;text-align:center;border:1px dashed #d0d5dd;border-radius:10px;color:#667085;font-size:9px}.dash-side{display:grid;gap:10px;align-content:start}.side-title{display:flex;align-items:center;justify-content:space-between}.side-title span{font-size:7px;color:#6941c6;font-weight:950;letter-spacing:1px}.side-title b{font-size:9px}.backlog-row{display:grid;grid-template-columns:25px 1fr auto;gap:7px;align-items:center;padding:9px 0;border-top:1px solid #f0f1f4}.backlog-row>span{width:24px;height:24px;border-radius:7px;display:grid;place-items:center;font-size:7px;font-weight:900}.backlog-row>span.lecture{background:#f4f3ff;color:#6941c6}.backlog-row>span.dpp{background:#eff8ff;color:#1570ef}.backlog-row div{min-width:0;display:grid;gap:2px}.backlog-row b{font-size:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.backlog-row small{font-size:6px;color:#98a2b3}.backlog-row button{border:0;border-radius:7px;background:#ecfdf3;color:#027a48;padding:5px 6px;font-size:6px;font-weight:850}.clear{font-size:8px;color:#667085}.mini-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px}.mini-grid div{padding:9px;border-radius:9px;background:#f9fafb;display:grid}.mini-grid b{font-size:13px}.mini-grid small{font-size:6px;color:#98a2b3}.micro-note{font-size:7px;color:#98a2b3;line-height:1.45}.save-note{text-align:center;color:#667085;font-size:7px;margin:13px}.center-state{min-height:70dvh;display:grid;place-items:center;color:#667085;font-size:10px}.nav-mask{display:none}
@media(max-width:1000px){.batch-grid{grid-template-columns:repeat(2,1fr)}.chapter-grid{grid-template-columns:repeat(2,1fr)}.scan-stats{grid-template-columns:repeat(3,1fr)}}
@media(max-width:840px){.sidebar{position:fixed;left:0;transform:translateX(-105%);transition:.2s;box-shadow:20px 0 50px #10182822}.sidebar.open{transform:translateX(0)}.nav-mask.show{display:block;position:fixed;inset:0;z-index:90;border:0;background:#10182866}.hamb{display:block}.content{width:min(100% - 18px,1150px)}.subject-list{grid-template-columns:1fr}.plan-grid{grid-template-columns:1fr}.dash-grid{grid-template-columns:1fr}.goal-preview{display:block}.goal-numbers{margin-top:12px}.dash-side{grid-template-columns:1fr 1fr}}
@media(max-width:620px){.batch-grid{grid-template-columns:1fr}.batch-image{height:145px}.wizard b{display:none}.wizard{margin:18px auto}.batch-header{grid-template-columns:72px 1fr auto}.batch-header-image{width:72px;height:48px}.scan-stats{grid-template-columns:1fr 1fr}.chapter-grid{grid-template-columns:1fr}.dash-hero{grid-template-columns:85px 1fr}.day-score{display:none}.dashboard-stats{grid-template-columns:1fr 1fr}.week-strip{overflow-x:auto;grid-template-columns:repeat(7,minmax(54px,1fr))}.dash-side{grid-template-columns:1fr}.goal-preview h2{font-size:17px}.goal-numbers{grid-template-columns:1fr 1fr 1fr}.goal-numbers div{min-width:0}.panel-actions{position:static}.compact-panel{min-height:auto}.choice-pair{grid-template-columns:1fr 1fr}.goal-row{grid-template-columns:26px 26px minmax(0,1fr) auto}.teacher-select{grid-template-columns:1fr}.crumb{display:none}}
@media(max-width:410px){.scan-stats{grid-template-columns:1fr 1fr}.choice-pair{grid-template-columns:1fr}.speed-row{grid-template-columns:1fr 1fr}.goal-numbers{grid-template-columns:1fr}.dashboard-stats{grid-template-columns:1fr 1fr}.batch-header span{display:none}.content{width:calc(100% - 12px)}}
`;
