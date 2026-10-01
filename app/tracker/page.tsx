"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  TRACKER_WORKSPACE_KEY,
  type DerivedTrackerItem,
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

type Step = "batch" | "scan" | "configure" | "plan" | "dashboard";
type ExtraKind = "notes" | "revision" | "module";
type ExtraMinutes = Record<ExtraKind, number>;
type BatchConfig = {
  selectedSubjects: string[];
  teacherBySubject: Record<string, string>;
  chaptersBySubject: Record<string, string[]>;
};
type Workspace = {
  v: 4;
  selectedBatchIds: string[];
  planDays: 90 | 120;
  style: "rotation" | "focus";
  playbackSpeed: number;
  dailyCeilingMinutes: number;
  extraMinutes: ExtraMinutes;
  customCompletedIds: string[];
};

type CombinedItem =
  | (DerivedTrackerItem & { batchName: string })
  | {
      id: string;
      kind: ExtraKind;
      batchId: "";
      childId: "";
      subjectId: "";
      subjectName: string;
      chapterId: "";
      chapterName: string;
      title: string;
      teacher: "";
      minutes: number;
      batchName: "Personal";
    };

const DEFAULT_WORKSPACE: Workspace = {
  v: 4,
  selectedBatchIds: [],
  planDays: 90,
  style: "rotation",
  playbackSpeed: 1.25,
  dailyCeilingMinutes: 360,
  extraMinutes: { notes: 30, revision: 30, module: 30 },
  customCompletedIds: [],
};

const TELEGRAM = "https://t.me/pw_max";

function minutesLabel(minutes: number) {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe}m`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function prettyDay(day: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(`${day}T06:30:00.000Z`));
}

function readWorkspace(): Workspace {
  try {
    const raw = JSON.parse(localStorage.getItem(TRACKER_WORKSPACE_KEY) || "null");
    if (!raw || typeof raw !== "object") return DEFAULT_WORKSPACE;
    return {
      v: 4,
      selectedBatchIds: Array.isArray(raw.selectedBatchIds) ? raw.selectedBatchIds.map(String).filter(Boolean).slice(0, 6) : [],
      planDays: Number(raw.planDays) === 120 ? 120 : 90,
      style: raw.style === "focus" ? "focus" : "rotation",
      playbackSpeed: Math.max(0.5, Math.min(3, Number(raw.playbackSpeed) || 1.25)),
      dailyCeilingMinutes: Math.max(60, Math.min(900, Number(raw.dailyCeilingMinutes) || 360)),
      extraMinutes: {
        notes: Math.max(0, Math.min(300, Number(raw.extraMinutes?.notes) || 0)),
        revision: Math.max(0, Math.min(300, Number(raw.extraMinutes?.revision) || 0)),
        module: Math.max(0, Math.min(300, Number(raw.extraMinutes?.module) || 0)),
      },
      customCompletedIds: Array.isArray(raw.customCompletedIds) ? raw.customCompletedIds.map(String).filter(Boolean).slice(-700) : [],
    };
  } catch {
    return DEFAULT_WORKSPACE;
  }
}

function saveWorkspace(workspace: Workspace) {
  try { localStorage.setItem(TRACKER_WORKSPACE_KEY, JSON.stringify(workspace)); } catch {}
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
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || subject.teachers[0] || "";
}

function defaultConfig(snapshot: TrackerSnapshot, saved?: TrackerPlan | null): BatchConfig {
  if (saved) {
    return {
      selectedSubjects: saved.selectedSubjects,
      teacherBySubject: saved.teacherBySubject || {},
      chaptersBySubject: saved.chaptersBySubject || {},
    };
  }
  return {
    selectedSubjects: snapshot.subjects.map((subject) => subject.id),
    teacherBySubject: Object.fromEntries(snapshot.subjects.map((subject) => [subject.id, dominantTeacher(snapshot, subject.id)])),
    chaptersBySubject: Object.fromEntries(snapshot.subjects.map((subject) => [subject.id, subject.chapters.map((chapter) => chapter.id)])),
  };
}

function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="app">
      <style>{CSS}</style>
      <button className={open ? "mask show" : "mask"} onClick={() => setOpen(false)} aria-label="Close menu" />
      <aside className={open ? "side open" : "side"}>
        <div className="brand"><img src="/logo.png" alt="PW MAX" /><b>PW MAX</b><span className="brand-cap">🎓</span></div>
        <nav onClick={() => setOpen(false)}>
          <Nav href="/study" icon="⌂">Study</Nav>
          <Nav href="/tracker" icon="◫" active>Tracker</Nav>
          <Nav href="/study/batches" icon="▦">Batches</Nav>
          <Nav href="/study/mybatches" icon="◈">My Batches</Nav>
          <Nav href={TELEGRAM} icon="➤" external>Join Telegram</Nav>
          <Nav href="/study/donate-batch" icon="♡">Donate Batch</Nav>
          <Nav href="/study/test-series" icon="✓">Test Series</Nav>
          <Nav href="/study/books" icon="▤">Digital Books</Nav>
          <Nav href="/contact" icon="@">Contact Us</Nav>
        </nav>
        <div className="side-foot"><small>TRACKER 360 V4</small><b>Multi-batch planner</b><span>Local-first · 6 PM profile backup</span></div>
      </aside>
      <div className="main">
        <header className="top"><div><button className="hamb" onClick={() => setOpen(true)}>☰</button><Link href="/study">‹ Back</Link><span>Tracker 360</span></div><Link href="/profile" className="avatar">PW</Link></header>
        {children}
      </div>
    </div>
  );
}

function Nav({ href, icon, active, external, children }: { href: string; icon: string; active?: boolean; external?: boolean; children: ReactNode }) {
  const body = <><span>{icon}</span><b>{children}</b></>;
  return external
    ? <a href={href} target="_blank" rel="noopener noreferrer" className={active ? "active" : ""}>{body}</a>
    : <Link href={href} className={active ? "active" : ""}>{body}</Link>;
}

export default function TrackerPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<Step>("batch");
  const [batches, setBatches] = useState<TrackerBatch[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [snapshots, setSnapshots] = useState<Record<string, TrackerSnapshot>>({});
  const [configs, setConfigs] = useState<Record<string, BatchConfig>>({});
  const [plans, setPlans] = useState<Record<string, TrackerPlan>>({});
  const [workspace, setWorkspace] = useState<Workspace>(DEFAULT_WORKSPACE);
  const [scanLabel, setScanLabel] = useState("");
  const [scanIndex, setScanIndex] = useState(0);
  const [scanTotal, setScanTotal] = useState(1);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [day, setDay] = useState(() => trackerToday());

  useEffect(() => {
    const enrolled = readTrackerEnrolledBatches();
    const savedWorkspace = readWorkspace();
    const validIds = savedWorkspace.selectedBatchIds.filter((id) => enrolled.some((batch) => trackerBatchId(batch) === id));
    const loadedSnapshots: Record<string, TrackerSnapshot> = {};
    const loadedPlans: Record<string, TrackerPlan> = {};
    const loadedConfigs: Record<string, BatchConfig> = {};

    for (const id of validIds) {
      const snapshot = readTrackerSnapshot(id);
      const plan = readTrackerPlan(id);
      if (snapshot) {
        loadedSnapshots[id] = snapshot;
        loadedConfigs[id] = defaultConfig(snapshot, plan);
      }
      if (plan) loadedPlans[id] = plan;
    }

    setBatches(enrolled);
    setWorkspace({ ...savedWorkspace, selectedBatchIds: validIds });
    setSelectedIds(validIds);
    setSnapshots(loadedSnapshots);
    setPlans(loadedPlans);
    setConfigs(loadedConfigs);

    // Always start on enrolled-batch selection. Previously a remembered
    // workspace skipped this screen and jumped straight to the dashboard.
    setStep("batch");
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const next = { ...workspace, selectedBatchIds: selectedIds };
    saveWorkspace(next);
  }, [ready, selectedIds, workspace]);

  const selectedBatches = useMemo(
    () => selectedIds.map((id) => batches.find((batch) => trackerBatchId(batch) === id)).filter(Boolean) as TrackerBatch[],
    [batches, selectedIds],
  );

  function toggleBatch(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id].slice(0, 6));
  }

  async function prepareSelected(force = false) {
    if (!selectedIds.length) return;
    setStep("scan");
    setError("");
    const nextSnapshots = { ...snapshots };
    const nextPlans = { ...plans };
    const nextConfigs = { ...configs };
    setScanTotal(selectedIds.length);

    try {
      for (let index = 0; index < selectedIds.length; index += 1) {
        const id = selectedIds[index];
        const batch = batches.find((row) => trackerBatchId(row) === id);
        if (!batch) continue;
        setScanIndex(index + 1);
        setScanLabel(`${trackerBatchName(batch)} · loading batch structure…`);

        let snapshot = !force ? readTrackerSnapshot(id) : null;
        if (!snapshot) {
          snapshot = await syncTrackerSnapshot(batch, (progress) => {
            setScanLabel(`${trackerBatchName(batch)} · ${progress.label}`);
          });
        }
        const savedPlan = readTrackerPlan(id);
        nextSnapshots[id] = snapshot;
        if (savedPlan) nextPlans[id] = savedPlan;
        nextConfigs[id] = defaultConfig(snapshot, savedPlan);
      }

      setSnapshots(nextSnapshots);
      setPlans(nextPlans);
      setConfigs(nextConfigs);
      setStep("configure");
    } catch (reason: any) {
      setError(firstTrackerText(reason?.message, "Could not prepare selected batches."));
    }
  }

  function patchConfig(batchId: string, patch: Partial<BatchConfig>) {
    setConfigs((current) => ({
      ...current,
      [batchId]: { ...(current[batchId] || { selectedSubjects: [], teacherBySubject: {}, chaptersBySubject: {} }), ...patch },
    }));
  }

  function toggleSubject(batchId: string, subjectId: string) {
    const config = configs[batchId];
    const snapshot = snapshots[batchId];
    if (!config || !snapshot) return;
    const selected = config.selectedSubjects.includes(subjectId)
      ? config.selectedSubjects.filter((id) => id !== subjectId)
      : [...config.selectedSubjects, subjectId];

    const chaptersBySubject = { ...config.chaptersBySubject };
    if (selected.includes(subjectId) && !(chaptersBySubject[subjectId]?.length)) {
      const subject = snapshot.subjects.find((row) => row.id === subjectId);
      chaptersBySubject[subjectId] = subject?.chapters.map((chapter) => chapter.id) || [];
    }
    patchConfig(batchId, { selectedSubjects: selected, chaptersBySubject });
  }

  function toggleChapter(batchId: string, subjectId: string, chapterId: string) {
    const config = configs[batchId];
    if (!config) return;
    const set = new Set(config.chaptersBySubject[subjectId] || []);
    if (set.has(chapterId)) set.delete(chapterId); else set.add(chapterId);
    patchConfig(batchId, { chaptersBySubject: { ...config.chaptersBySubject, [subjectId]: [...set] } });
  }

  const planning = useMemo(() => {
    const extras = workspace.extraMinutes.notes + workspace.extraMinutes.revision + workspace.extraMinutes.module;
    const contentBudget = Math.max(30, workspace.dailyCeilingMinutes - extras);
    const preliminary: Array<{ id: string; plan: TrackerPlan; summary: ReturnType<typeof trackerSelectedSummary> }> = [];

    for (const id of selectedIds) {
      const snapshot = snapshots[id];
      const config = configs[id];
      if (!snapshot || !config) continue;
      const existing = plans[id];
      const plan: TrackerPlan = {
        v: 3,
        batchId: id,
        batchName: snapshot.batchName,
        startedAt: existing?.startedAt || trackerToday(),
        planDays: workspace.planDays,
        style: workspace.style,
        playbackSpeed: workspace.playbackSpeed,
        dailyCeilingMinutes: contentBudget,
        selectedSubjects: config.selectedSubjects,
        teacherBySubject: config.teacherBySubject,
        chaptersBySubject: config.chaptersBySubject,
        completedIds: existing?.completedIds || [],
        completedAt: existing?.completedAt || {},
      };
      preliminary.push({ id, plan, summary: trackerSelectedSummary(snapshot, plan) });
    }

    const totalWork = preliminary.reduce((sum, row) => sum + row.summary.totalPlanningMinutes, 0);
    const allocated: Record<string, TrackerPlan> = {};
    for (const row of preliminary) {
      const share = totalWork > 0 ? row.summary.totalPlanningMinutes / totalWork : 1 / Math.max(1, preliminary.length);
      const budget = Math.max(30, Math.round(contentBudget * share / 30) * 30);
      allocated[row.id] = { ...row.plan, dailyCeilingMinutes: budget };
    }

    const summaries = Object.fromEntries(
      preliminary.map((row) => [row.id, trackerSelectedSummary(snapshots[row.id], allocated[row.id] || row.plan)])
    ) as Record<string, ReturnType<typeof trackerSelectedSummary>>;

    const totals = Object.values(summaries).reduce((acc, summary) => ({
      lectures: acc.lectures + summary.lectures,
      rawMinutes: acc.rawMinutes + summary.detectedLectureMinutes,
      adjustedMinutes: acc.adjustedMinutes + summary.adjustedDetectedMinutes,
      dpp: acc.dpp + summary.dpp,
      tests: acc.tests + (summary.testsLoaded ? summary.tests : 0),
      testsLoaded: acc.testsLoaded && summary.testsLoaded,
      chapters: acc.chapters + summary.chapters,
      planningMinutes: acc.planningMinutes + summary.totalPlanningMinutes,
    }), { lectures: 0, rawMinutes: 0, adjustedMinutes: 0, dpp: 0, tests: 0, testsLoaded: true, chapters: 0, planningMinutes: 0 });

    const recommended = Math.max(
      30,
      Math.ceil((totals.planningMinutes / Math.max(1, workspace.planDays) + extras) / 30) * 30
    );

    return { plans: allocated, summaries, totals, recommended, extras };
  }, [configs, plans, selectedIds, snapshots, workspace]);

  function createTracker() {
    if (!selectedIds.length) return;
    const nextPlans: Record<string, TrackerPlan> = { ...plans };
    for (const id of selectedIds) {
      const plan = planning.plans[id];
      if (!plan) continue;
      writeTrackerPlan(plan);
      nextPlans[id] = plan;
    }
    const nextWorkspace = { ...workspace, selectedBatchIds: selectedIds };
    saveWorkspace(nextWorkspace);
    setWorkspace(nextWorkspace);
    setPlans(nextPlans);
    setDay(trackerToday());
    setStep("dashboard");
  }

  function updatePlan(batchId: string, next: TrackerPlan) {
    writeTrackerPlan(next);
    setPlans((current) => ({ ...current, [batchId]: next }));
  }

  function updateWorkspace(next: Workspace) {
    saveWorkspace(next);
    setWorkspace(next);
  }

  function customItemsFor(dayValue: string): CombinedItem[] {
    const labels: Record<ExtraKind, string> = {
      notes: "Notes / short notes",
      revision: "Revision block",
      module: "Module / extra practice",
    };
    return (Object.keys(workspace.extraMinutes) as ExtraKind[])
      .filter((kind) => workspace.extraMinutes[kind] > 0)
      .map((kind) => ({
        id: `custom:${dayValue}:${kind}`,
        kind,
        batchId: "",
        childId: "",
        subjectId: "",
        subjectName: "Personal study",
        chapterId: "",
        chapterName: "",
        title: labels[kind],
        teacher: "",
        minutes: workspace.extraMinutes[kind],
        batchName: "Personal",
      }));
  }

  function combinedItems(dayValue: string) {
    const groups = selectedIds.map((id) => {
      const snapshot = snapshots[id];
      const plan = plans[id];
      if (!snapshot || !plan) return [] as CombinedItem[];
      return trackerDayItems(snapshot, plan, dayValue).map((item) => ({
        ...item,
        batchName: snapshot.batchName,
      })) as CombinedItem[];
    });

    const mixed: CombinedItem[] = [];
    let cursor = 0;
    while (groups.some((group) => cursor < group.length)) {
      for (const group of groups) if (group[cursor]) mixed.push(group[cursor]);
      cursor += 1;
    }
    return [...mixed, ...customItemsFor(dayValue)];
  }

  function isDone(item: CombinedItem) {
    if (item.kind === "notes" || item.kind === "revision" || item.kind === "module") {
      return workspace.customCompletedIds.includes(item.id);
    }
    return Boolean(plans[item.batchId]?.completedIds.includes(item.id));
  }

  function toggleDone(item: CombinedItem) {
    if (item.kind === "notes" || item.kind === "revision" || item.kind === "module") {
      const current = new Set(workspace.customCompletedIds);
      if (current.has(item.id)) current.delete(item.id); else current.add(item.id);
      updateWorkspace({ ...workspace, customCompletedIds: [...current].slice(-700) });
      return;
    }
    const plan = plans[item.batchId];
    if (!plan) return;
    const ids = new Set(plan.completedIds);
    const completedAt = { ...plan.completedAt };
    if (ids.has(item.id)) {
      ids.delete(item.id);
      delete completedAt[item.id];
    } else {
      ids.add(item.id);
      completedAt[item.id] = Date.now();
    }
    updatePlan(item.batchId, { ...plan, completedIds: [...ids], completedAt });
  }

  function openTask(item: CombinedItem) {
    if (item.kind !== "lecture" || !item.childId || !item.batchId) {
      toggleDone(item);
      return;
    }
    const query = new URLSearchParams({
      type: "BATCHES",
      batchId: item.batchId,
      parentId: item.batchId,
      SubjectId: item.subjectId,
      subjectId: item.subjectId,
      ChildId: item.childId,
      childId: item.childId,
      scheduleId: item.childId,
      title: item.title,
    });
    router.push(`/watch?${query.toString()}`, { scroll: false });
  }

  const totalSelectedSubjects = Object.values(configs).reduce((sum, config) => sum + config.selectedSubjects.length, 0);

  if (!ready) return <Shell><div className="center">Loading Tracker 360…</div></Shell>;

  if (step === "batch") {
    return (
      <Shell>
        <main className="content">
          <section className="hero">
            <span>MULTI-BATCH TRACKER</span>
            <h1>Choose the batches you actually want to track.</h1>
            <p>If 5 batches are enrolled, select any 1, 2, 3 or more. PWMAX combines the selected workload into one daily plan.</p>
            <Wizard active={1} />
          </section>
          <section className="batch-grid">
            {batches.map((batch) => {
              const id = trackerBatchId(batch);
              const selected = selectedIds.includes(id);
              return (
                <button key={id} className={selected ? "batch-card selected" : "batch-card"} onClick={() => toggleBatch(id)}>
                  <div className="batch-art">{trackerBatchImage(batch) ? <img src={trackerBatchImage(batch)} alt="" /> : <b>PW</b>}<i>{selected ? "✓ Selected" : "Enrolled"}</i></div>
                  <div><small>BATCH</small><h3>{trackerBatchName(batch)}</h3><p>{trackerBatchSubtitle(batch)}</p><span>{selected ? "Included in tracker" : "Tap to include"} →</span></div>
                </button>
              );
            })}
          </section>
          {!batches.length ? <div className="empty"><b>No enrolled batches found.</b><Link href="/study/batches">Browse batches →</Link></div> : null}
          <div className="sticky-action"><span><b>{selectedIds.length}</b> batch{selectedIds.length === 1 ? "" : "es"} selected</span><button disabled={!selectedIds.length} onClick={() => void prepareSelected(false)}>Continue <b>→</b></button></div>
        </main>
      </Shell>
    );
  }

  if (step === "scan") {
    return (
      <Shell><main className="content"><Wizard active={2} /><div className="scan"><i /><h2>Reading selected batches…</h2><p>{scanLabel}</p><b>{scanIndex}/{scanTotal} batches</b>{error ? <><strong>{error}</strong><button onClick={() => void prepareSelected(true)}>Retry</button></> : null}</div></main></Shell>
    );
  }

  if (step === "configure") {
    return (
      <Shell>
        <main className="content">
          <section className="page-head"><div><button onClick={() => setStep("batch")}>← Change batches</button><span>CONTENT SETUP</span><h1>Subjects, teachers & chapters</h1><p>Every chapter starts selected. Remove only what you do not want in the plan.</p></div><b>{selectedIds.length} batches</b></section>
          <Wizard active={3} />
          {selectedIds.map((batchId) => {
            const snapshot = snapshots[batchId];
            const config = configs[batchId];
            if (!snapshot || !config) return null;
            return (
              <section className="panel batch-config" key={batchId}>
                <div className="panel-head"><div><small>BATCH</small><h2>{snapshot.batchName}</h2><p>{config.selectedSubjects.length}/{snapshot.subjects.length} subjects selected</p></div><button onClick={() => void prepareSelected(true)}>Refresh</button></div>
                <div className="subjects">
                  {snapshot.subjects.map((subject) => {
                    const selected = config.selectedSubjects.includes(subject.id);
                    const chosenChapters = new Set(config.chaptersBySubject[subject.id] || []);
                    const key = `${batchId}:${subject.id}`;
                    return (
                      <article className={selected ? "subject selected" : "subject"} key={subject.id}>
                        <div className="subject-top">
                          <button className="check" onClick={() => toggleSubject(batchId, subject.id)}>{selected ? "✓" : ""}</button>
                          <div><b>{subject.name}</b><small>{subject.chapters.reduce((n,c)=>n+c.lectureTotal,0)} lectures · {subject.chapters.length} chapters</small></div>
                          {selected ? <select value={config.teacherBySubject[subject.id] || ""} onChange={(e) => patchConfig(batchId, { teacherBySubject: { ...config.teacherBySubject, [subject.id]: e.target.value } })}>{!subject.teachers.length ? <option value="">All faculty</option> : null}{subject.teachers.map((teacher) => <option key={teacher}>{teacher}</option>)}</select> : null}
                        </div>
                        {selected ? <button className="chapter-toggle" onClick={() => setExpanded((old) => ({ ...old, [key]: !old[key] }))}>{chosenChapters.size}/{subject.chapters.length} chapters · {expanded[key] ? "Hide" : "Edit"} ▾</button> : null}
                        {selected && expanded[key] ? <div className="chapters">
                          <div className="select-actions"><button onClick={() => patchConfig(batchId, { chaptersBySubject: { ...config.chaptersBySubject, [subject.id]: subject.chapters.map((c) => c.id) } })}>Select all</button><button onClick={() => patchConfig(batchId, { chaptersBySubject: { ...config.chaptersBySubject, [subject.id]: [] } })}>Clear</button></div>
                          {subject.chapters.map((chapter) => <button key={chapter.id} className={chosenChapters.has(chapter.id) ? "chapter on" : "chapter"} onClick={() => toggleChapter(batchId, subject.id, chapter.id)}><span>{chosenChapters.has(chapter.id) ? "✓" : ""}</span><div><b>{chapter.title}</b><small>{chapter.lectureTotal} lectures · {chapter.dppTotal} DPP · {minutesLabel(chapter.lectureMinutes)}</small></div></button>)}
                        </div> : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
          <div className="sticky-action"><span><b>{totalSelectedSubjects}</b> subjects selected</span><button disabled={!totalSelectedSubjects} onClick={() => setStep("plan")}>Build plan <b>→</b></button></div>
        </main>
      </Shell>
    );
  }

  if (step === "plan") {
    const t = planning.totals;
    return (
      <Shell>
        <main className="content">
          <section className="page-head"><div><button onClick={() => setStep("configure")}>← Content setup</button><span>DAILY PLAN</span><h1>Set your real study time.</h1><p>Lecture/DPP workload is calculated from selected batches. Add your own Notes, Revision and Module time too.</p></div></section>
          <Wizard active={4} />
          <section className="stats">
            <div><b>{t.lectures}</b><small>Lectures</small></div><div><b>{minutesLabel(t.rawMinutes)}</b><small>Raw lecture time</small></div><div><b>{t.dpp}</b><small>DPP / practice</small></div><div><b>{t.testsLoaded ? t.tests : "—"}</b><small>Tests</small></div><div><b>{t.chapters}</b><small>Chapters</small></div>
          </section>
          <div className="plan-grid">
            <section className="panel"><h2>Plan length</h2><div className="choices"><button className={workspace.planDays===90?"on":""} onClick={()=>updateWorkspace({...workspace,planDays:90})}><b>90 days</b><small>Faster pace</small></button><button className={workspace.planDays===120?"on":""} onClick={()=>updateWorkspace({...workspace,planDays:120})}><b>120 days</b><small>Balanced pace</small></button></div></section>
            <section className="panel"><h2>Study style</h2><div className="choices"><button className={workspace.style==="rotation"?"on":""} onClick={()=>updateWorkspace({...workspace,style:"rotation"})}><b>Rotation</b><small>Mix batches & subjects</small></button><button className={workspace.style==="focus"?"on":""} onClick={()=>updateWorkspace({...workspace,style:"focus"})}><b>Focus</b><small>Finish blocks in order</small></button></div></section>
            <section className="panel"><h2>Playback speed</h2><div className="speed">{[1,1.25,1.5,2].map((value)=><button key={value} className={workspace.playbackSpeed===value?"on":""} onClick={()=>updateWorkspace({...workspace,playbackSpeed:value})}>{value}×</button>)}</div></section>
            <section className="panel"><h2>Total daily ceiling</h2><div className="ceiling"><b>{minutesLabel(workspace.dailyCeilingMinutes)}</b><small>Recommended: {minutesLabel(planning.recommended)}</small></div><input type="range" min={120} max={900} step={30} value={workspace.dailyCeilingMinutes} onChange={(e)=>updateWorkspace({...workspace,dailyCeilingMinutes:Number(e.target.value)})}/></section>
          </div>
          <section className="panel extra">
            <div><span>YOUR EXTRA STUDY BLOCKS</span><h2>Notes, revision & module time</h2><p>These become daily goals alongside batch lectures and DPPs.</p></div>
            <div className="extra-grid">{(["notes","revision","module"] as ExtraKind[]).map((kind)=><label key={kind}><span>{kind==="notes"?"Notes":kind==="revision"?"Revision":"Module / practice"}</span><div><input type="number" min={0} max={300} step={10} value={workspace.extraMinutes[kind]} onChange={(e)=>updateWorkspace({...workspace,extraMinutes:{...workspace.extraMinutes,[kind]:Math.max(0,Math.min(300,Number(e.target.value)||0))}})}/><b>min/day</b></div></label>)}</div>
          </section>
          <section className="pace"><div><span>CALCULATED DAILY TARGET</span><h2>{minutesLabel(Math.max(workspace.dailyCeilingMinutes, planning.recommended))} / day</h2><p>Includes selected batch content + your personal study blocks.</p></div><div><b>{selectedIds.length}</b><span>batches</span><b>{planning.extras}</b><span>extra min/day</span></div></section>
          <div className="sticky-action"><span>{workspace.dailyCeilingMinutes < planning.recommended ? "⚠ Ceiling is below recommended pace" : "✓ Daily pace looks workable"}</span><button onClick={createTracker}>Create combined tracker <b>→</b></button></div>
        </main>
      </Shell>
    );
  }

  if (step === "dashboard") {
    const today = trackerToday();
    const rows = combinedItems(day);
    const done = rows.filter(isDone).length;
    const totalMinutes = rows.reduce((sum, item) => sum + item.minutes, 0);
    const doneMinutes = rows.filter(isDone).reduce((sum,item)=>sum+item.minutes,0);
    const dayComplete = rows.length > 0 && done === rows.length;
    const backlog = selectedIds.flatMap((id) => {
      const snapshot = snapshots[id];
      const plan = plans[id];
      if (!snapshot || !plan) return [];
      return trackerBacklogItems(snapshot, plan, today).map((item) => ({ ...item, batchName: snapshot.batchName }));
    });
    const customBacklog: CombinedItem[] = [];
    for (let offset = 1; offset <= 7; offset += 1) {
      const oldDay = trackerAddDays(today, -offset);
      for (const item of customItemsFor(oldDay)) if (!workspace.customCompletedIds.includes(item.id)) customBacklog.push(item);
    }

    return (
      <Shell>
        <main className="content">
          <section className="dash-hero"><div><span>COMBINED TRACKER</span><h1>{selectedBatches.map(trackerBatchName).join(" + ")}</h1><p>{selectedIds.length} batches · {workspace.planDays}-day plan · {minutesLabel(workspace.dailyCeilingMinutes)}/day</p><div><button onClick={()=>setStep("configure")}>Edit content</button><button onClick={()=>setStep("batch")}>Change batches</button></div></div><aside className={dayComplete?"done":""}><b>{rows.length?Math.round(done/rows.length*100):0}%</b><span>{dayComplete?"DAY DONE ✓":"TODAY"}</span></aside></section>
          <section className="dash-stats"><div><small>TODAY TASKS</small><b>{done}/{rows.length}</b></div><div><small>DONE TIME</small><b>{minutesLabel(doneMinutes)}</b></div><div><small>PLANNED TIME</small><b>{minutesLabel(totalMinutes)}</b></div><div><small>BACKLOG</small><b>{backlog.length+customBacklog.length}</b></div></section>
          <section className="week">{Array.from({length:7},(_,i)=>trackerAddDays(today,i-3)).map((value)=>{const list=combinedItems(value);const complete=list.filter(isDone).length;return <button className={value===day?"active":""} key={value} onClick={()=>setDay(value)}><span>{prettyDay(value).split(" ")[0]}</span><b>{new Date(`${value}T12:00:00`).getDate()}</b><small>{list.length?`${complete}/${list.length}`:"—"}</small></button>})}</section>
          <div className="dash-grid">
            <section className="panel">
              <div className="daily-title"><div><span>DAILY GOALS</span><h2>{day===today?"Today":prettyDay(day)}</h2><p>Tap a lecture task to open that exact video. Use the checkbox to mark completion.</p></div><b>{dayComplete?"✓ Completed":`${done}/${rows.length} done`}</b></div>
              <div className="tasks">{rows.map((item,index)=><div className={isDone(item)?"task done":"task"} key={item.id}><button className="task-check" onClick={()=>toggleDone(item)}>{isDone(item)?"✓":index+1}</button><button className="task-main" onClick={()=>openTask(item)}><span className={`kind ${item.kind}`}>{item.kind==="lecture"?"▶":item.kind==="dpp"?"DPP":item.kind.toUpperCase()}</span><div><b>{item.title}</b><small>{item.batchName}{item.subjectName&&item.subjectName!=="Personal study"?` · ${item.subjectName}`:""}{item.teacher?` · ${item.teacher}`:""}</small></div><strong>{minutesLabel(item.minutes)}</strong></button></div>)}</div>
            </section>
            <aside className="stack">
              <section className="panel"><div className="side-title"><span>BACKLOG</span><b>{backlog.length+customBacklog.length} pending</b></div>{[...backlog.slice(0,7),...customBacklog.slice(0,4)].length?[...backlog.slice(0,7),...customBacklog.slice(0,4)].map((item:any)=><div className="backlog" key={`${item.day||""}:${item.id}`}><div><b>{item.title}</b><small>{item.batchName||"Personal"}{item.day?` · ${prettyDay(item.day)}`:""}</small></div><button onClick={()=>toggleDone(item as CombinedItem)}>Done</button></div>):<p className="clear">No pending goals.</p>}</section>
              <section className="panel"><div className="side-title"><span>WORKSPACE</span><b>{selectedIds.length} batches</b></div><div className="workspace-batches">{selectedBatches.map((batch)=><div key={trackerBatchId(batch)}>{trackerBatchImage(batch)?<img src={trackerBatchImage(batch)} alt=""/>:<span>PW</span>}<b>{trackerBatchName(batch)}</b></div>)}</div><div className="extra-summary"><span>Notes {workspace.extraMinutes.notes}m</span><span>Revision {workspace.extraMinutes.revision}m</span><span>Module {workspace.extraMinutes.module}m</span></div></section>
            </aside>
          </div>
          <p className="save-note">Progress saves instantly on this device. Compact multi-batch tracker state is included in the once-daily profile backup after 6 PM IST.</p>
        </main>
      </Shell>
    );
  }

  return <Shell><div className="center">Tracker loading…</div></Shell>;
}

function Wizard({ active }: { active: number }) {
  return <div className="wizard">{["Batches","Scan","Content","Plan"].map((label,index)=><div className={index+1<=active?"on":""} key={label}><span>{index+1<active?"✓":index+1}</span><b>{label}</b></div>)}</div>;
}

const CSS=String.raw`
*{box-sizing:border-box}html,body{margin:0;background:#f6f8fc}.app{min-height:100dvh;display:flex;background:#f6f8fc;color:#101828;font-family:Inter,system-ui,sans-serif}.side{width:248px;min-width:248px;height:100dvh;position:sticky;top:0;background:#fff;border-right:1px solid #e4e7ec;display:flex;flex-direction:column;z-index:100}.brand{height:72px;display:flex;align-items:center;gap:10px;padding:0 20px;border-bottom:1px solid #f0f1f4}.brand>span{width:38px;height:38px;border-radius:12px;background:#6941c6;color:#fff;display:grid;place-items:center;font-size:11px;font-weight:950}.brand div{display:grid}.brand b{font-size:13px}.brand small{font-size:8px;color:#98a2b3}.side nav{padding:13px 8px;display:grid;gap:3px}.side nav a{height:43px;padding:0 13px;border-radius:9px;display:flex;align-items:center;gap:11px;text-decoration:none;color:#344054}.side nav a>span{width:23px;text-align:center}.side nav a>b{font-size:10px}.side nav a:hover{background:#f9fafb}.side nav a.active{background:#101828;color:#fff}.side-foot{margin:auto 11px 13px;padding:12px;border-radius:12px;background:linear-gradient(135deg,#f4f3ff,#eff8ff);display:grid;gap:3px}.side-foot small{font-size:6px;color:#6941c6;font-weight:950;letter-spacing:1px}.side-foot b{font-size:9px}.side-foot span{font-size:7px;color:#667085}.main{min-width:0;flex:1}.top{height:58px;position:sticky;top:0;z-index:80;display:flex;align-items:center;justify-content:space-between;padding:0 17px;background:#ffffffee;border-bottom:1px solid #e4e7ec;backdrop-filter:blur(12px)}.top>div{display:flex;align-items:center;gap:10px}.top a{text-decoration:none;color:#344054;font-size:9px;font-weight:850}.top>div>span{padding-left:10px;border-left:1px solid #e4e7ec;color:#98a2b3;font-size:9px}.hamb{display:none;border:0;background:transparent}.avatar{width:32px;height:32px;border-radius:50%;background:#f2f4f7;display:grid;place-items:center}.content{width:min(1160px,calc(100% - 26px));margin:auto;padding:20px 0 34px}.hero{text-align:center;padding:32px 10px 12px}.hero>span,.page-head span{font-size:8px;color:#6941c6;font-weight:950;letter-spacing:1.4px}.hero h1,.page-head h1{margin:7px 0 7px;font-size:clamp(30px,4.5vw,46px);letter-spacing:-1.7px;line-height:1.04}.hero p,.page-head p{max-width:720px;margin:0 auto;color:#667085;font-size:10px;line-height:1.65}.wizard{width:min(680px,100%);margin:24px auto 20px;display:grid;grid-template-columns:repeat(4,1fr);position:relative}.wizard:before{content:"";position:absolute;top:14px;left:12.5%;right:12.5%;height:2px;background:#e4e7ec}.wizard>div{position:relative;z-index:1;display:grid;justify-items:center;gap:6px;color:#98a2b3}.wizard span{width:29px;height:29px;border:2px solid #e4e7ec;border-radius:50%;background:#fff;display:grid;place-items:center;font-size:8px;font-weight:900}.wizard b{font-size:8px}.wizard .on{color:#6941c6}.wizard .on span{background:#6941c6;border-color:#6941c6;color:#fff}.batch-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:13px}.batch-card{border:1px solid #e4e7ec;border-radius:16px;background:#fff;overflow:hidden;padding:0;text-align:left;cursor:pointer;transition:.18s;box-shadow:0 5px 18px #10182808}.batch-card:hover{transform:translateY(-2px)}.batch-card.selected{border-color:#7f56d9;box-shadow:0 0 0 2px #ede9fe}.batch-art{height:145px;position:relative;background:#f4f3ff;display:grid;place-items:center;color:#6941c6;font-size:28px}.batch-art img{width:100%;height:100%;object-fit:cover}.batch-art i{position:absolute;top:9px;left:9px;padding:5px 8px;border-radius:999px;background:#ffffffef;color:#027a48;font-size:7px;font-style:normal;font-weight:900}.batch-card>div:last-child{padding:13px}.batch-card small{font-size:7px;color:#6941c6;font-weight:950;letter-spacing:1px}.batch-card h3{margin:5px 0 4px;font-size:13px}.batch-card p{height:28px;margin:0;color:#667085;font-size:8px;line-height:1.5;overflow:hidden}.batch-card>div:last-child>span{display:flex;justify-content:space-between;margin-top:11px;padding-top:9px;border-top:1px solid #f0f1f4;font-size:8px;font-weight:850}.sticky-action{position:sticky;bottom:8px;z-index:30;margin-top:16px;padding:9px 10px 9px 14px;border:1px solid #e4e7ec;border-radius:13px;background:#ffffffee;display:flex;align-items:center;justify-content:space-between;gap:12px;box-shadow:0 14px 36px #10182814;backdrop-filter:blur(12px);font-size:9px;color:#667085}.sticky-action button{height:40px;border:0;border-radius:9px;background:#6941c6;color:#fff;padding:0 15px;font-size:9px;font-weight:900}.sticky-action button:disabled{opacity:.4}.empty,.center{min-height:55dvh;display:grid;place-items:center;text-align:center}.empty a{color:#6941c6}.scan{max-width:560px;margin:70px auto;padding:35px;border:1px solid #e4e7ec;border-radius:17px;background:#fff;text-align:center;display:grid;justify-items:center;gap:8px}.scan>i{width:34px;height:34px;border:3px solid #ede9fe;border-top-color:#6941c6;border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.scan h2{font-size:17px}.scan p{font-size:9px;color:#667085}.scan>b{font-size:8px;color:#6941c6}.scan strong{color:#b42318;font-size:9px}.scan button{border:0;border-radius:8px;background:#101828;color:#fff;padding:8px 12px}.page-head{display:flex;align-items:flex-end;justify-content:space-between;gap:15px;padding:15px 2px}.page-head>div>button{border:0;background:transparent;color:#667085;padding:0 0 12px;font-size:9px;font-weight:800}.page-head p{margin:0}.page-head>b{padding:7px 9px;border-radius:999px;background:#f4f3ff;color:#6941c6;font-size:8px}.panel{padding:17px;border:1px solid #e4e7ec;border-radius:16px;background:#fff;box-shadow:0 8px 28px #10182806}.batch-config{margin-bottom:11px}.panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.panel-head small{font-size:7px;color:#6941c6;font-weight:950}.panel-head h2{margin:3px 0;font-size:16px}.panel-head p{margin:0;color:#98a2b3;font-size:8px}.panel-head>button{border:1px solid #e4e7ec;border-radius:8px;background:#fff;padding:7px 9px;font-size:7px}.subjects{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:13px}.subject{border:1px solid #e4e7ec;border-radius:11px;padding:10px}.subject.selected{border-color:#d6bbfb;background:#fcfaff}.subject-top{display:grid;grid-template-columns:28px 1fr minmax(110px,170px);align-items:center;gap:8px}.check{width:27px;height:27px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;color:#fff}.subject.selected .check{background:#6941c6;border-color:#6941c6}.subject-top>div{min-width:0;display:grid;gap:3px}.subject-top b{font-size:9px}.subject-top small{font-size:7px;color:#98a2b3}.subject-top select{height:31px;border:1px solid #e4e7ec;border-radius:8px;background:#fff;font-size:7px;padding:0 6px}.chapter-toggle{margin:8px 0 0 36px;border:0;background:transparent;color:#6941c6;font-size:7px;font-weight:850}.chapters{margin:8px 0 0 36px;display:grid;gap:5px}.select-actions{display:flex;gap:5px}.select-actions button{border:0;border-radius:6px;background:#f2f4f7;padding:5px 7px;font-size:6px}.chapter{display:flex;align-items:center;gap:7px;border:1px solid #e4e7ec;border-radius:8px;background:#fff;padding:7px;text-align:left}.chapter>span{width:20px;height:20px;flex:0 0 auto;border:1px solid #d0d5dd;border-radius:6px;display:grid;place-items:center;color:#fff;font-size:7px}.chapter.on{border-color:#d6bbfb}.chapter.on>span{background:#6941c6;border-color:#6941c6}.chapter div{min-width:0;display:grid;gap:2px}.chapter b{font-size:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.chapter small{font-size:6px;color:#98a2b3}.stats{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:10px}.stats>div{padding:12px;border:1px solid #e4e7ec;border-radius:11px;background:#fff;display:grid;gap:3px}.stats b{font-size:15px}.stats small{font-size:7px;color:#98a2b3}.plan-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.panel h2{margin:0 0 10px;font-size:15px}.choices{display:grid;grid-template-columns:1fr 1fr;gap:7px}.choices button{min-height:72px;border:1px solid #e4e7ec;border-radius:10px;background:#fff;display:grid;gap:3px;place-items:center}.choices button.on,.speed button.on{border-color:#6941c6;background:#f4f3ff;color:#5925dc}.choices b{font-size:9px}.choices small{font-size:7px;color:#98a2b3}.speed{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.speed button{height:42px;border:1px solid #e4e7ec;border-radius:9px;background:#fff;font-weight:900}.ceiling{display:flex;align-items:baseline;justify-content:space-between}.ceiling b{font-size:20px;color:#6941c6}.ceiling small{font-size:7px;color:#98a2b3}.panel input[type=range]{width:100%;accent-color:#6941c6}.extra{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:10px}.extra>div:first-child{max-width:380px}.extra>div:first-child span{font-size:7px;color:#6941c6;font-weight:950}.extra>div:first-child h2{margin:4px 0}.extra>div:first-child p{margin:0;color:#667085;font-size:8px}.extra-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;flex:1}.extra-grid label{padding:9px;border-radius:9px;background:#f9fafb;display:grid;gap:6px}.extra-grid label>span{font-size:7px;font-weight:850}.extra-grid label>div{display:flex;align-items:center;gap:5px}.extra-grid input{width:68px;height:32px;border:1px solid #d0d5dd;border-radius:7px;padding:0 6px}.extra-grid b{font-size:6px;color:#98a2b3}.pace{display:flex;align-items:center;justify-content:space-between;gap:15px;margin-top:10px;padding:18px;border-radius:15px;background:linear-gradient(135deg,#101828,#2e2359);color:#fff}.pace>div:first-child span{font-size:7px;color:#c4b5fd;font-weight:900}.pace h2{margin:4px 0;font-size:20px}.pace p{margin:0;color:#aab3c2;font-size:8px}.pace>div:last-child{display:grid;grid-template-columns:auto auto;gap:2px 8px}.pace>div:last-child b{font-size:14px}.pace>div:last-child span{font-size:7px;color:#98a2b3}.dash-hero{display:grid;grid-template-columns:1fr 88px;align-items:center;gap:15px;padding:17px;border-radius:17px;background:linear-gradient(135deg,#101828,#2d2254);color:#fff}.dash-hero>div>span{font-size:7px;color:#c4b5fd;font-weight:950}.dash-hero h1{margin:4px 0;font-size:18px}.dash-hero p{margin:0;color:#aab3c2;font-size:8px}.dash-hero>div>div{display:flex;gap:6px;margin-top:9px}.dash-hero button{border:1px solid #ffffff20;border-radius:7px;background:#ffffff0d;color:#fff;padding:6px 8px;font-size:7px}.dash-hero aside{width:82px;height:82px;border-radius:50%;border:7px solid #51476f;display:grid;place-content:center;text-align:center}.dash-hero aside.done{border-color:#12b76a}.dash-hero aside b{font-size:16px}.dash-hero aside span{font-size:6px;color:#98a2b3}.dash-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:9px 0}.dash-stats>div{padding:10px;border:1px solid #e4e7ec;border-radius:10px;background:#fff;display:grid;gap:3px}.dash-stats small{font-size:6px;color:#98a2b3}.dash-stats b{font-size:13px}.week{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:9px}.week button{min-height:55px;border:1px solid #e4e7ec;border-radius:9px;background:#fff;display:grid;place-items:center;padding:5px}.week span,.week small{font-size:6px;color:#98a2b3}.week b{font-size:13px}.week button.active{background:#6941c6;color:#fff;border-color:#6941c6}.week button.active span,.week button.active small{color:#fff}.dash-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(280px,.72fr);gap:9px}.daily-title{display:flex;justify-content:space-between;gap:10px}.daily-title span,.side-title span{font-size:7px;color:#6941c6;font-weight:950}.daily-title h2{margin:3px 0;font-size:16px}.daily-title p{margin:0;color:#667085;font-size:7px}.daily-title>b{height:max-content;padding:6px 8px;border-radius:999px;background:#f2f4f7;color:#667085;font-size:7px}.tasks{display:grid;gap:6px;margin-top:11px}.task{display:grid;grid-template-columns:28px 1fr;gap:7px;align-items:stretch}.task-check{border:1px solid #d0d5dd;border-radius:8px;background:#fff;font-size:7px;font-weight:900}.task.done .task-check{background:#12b76a;border-color:#12b76a;color:#fff}.task-main{min-width:0;min-height:55px;border:1px solid #e4e7ec;border-radius:9px;background:#fff;display:grid;grid-template-columns:34px minmax(0,1fr) auto;align-items:center;gap:8px;padding:7px;text-align:left}.task.done .task-main{background:#f9fafb;opacity:.68}.kind{width:32px;height:32px;border-radius:8px;display:grid;place-items:center;font-size:6px;font-weight:900}.kind.lecture{background:#f4f3ff;color:#6941c6}.kind.dpp{background:#eff8ff;color:#1570ef}.kind.notes{background:#fff6ed;color:#c4320a}.kind.revision{background:#ecfdf3;color:#027a48}.kind.module{background:#fef3f2;color:#b42318}.task-main>div{min-width:0;display:grid;gap:3px}.task-main b{font-size:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.task-main small{font-size:6px;color:#98a2b3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.task-main strong{font-size:7px;color:#475467}.stack{display:grid;gap:9px;align-content:start}.side-title{display:flex;justify-content:space-between;gap:8px}.side-title b{font-size:8px}.backlog{display:grid;grid-template-columns:1fr auto;gap:7px;align-items:center;padding:8px 0;border-top:1px solid #f0f1f4}.backlog>div{min-width:0;display:grid;gap:2px}.backlog b{font-size:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.backlog small{font-size:6px;color:#98a2b3}.backlog button{border:0;border-radius:6px;background:#ecfdf3;color:#027a48;padding:5px 6px;font-size:6px;font-weight:850}.clear{font-size:8px;color:#667085}.workspace-batches{display:grid;gap:6px;margin-top:9px}.workspace-batches>div{display:flex;align-items:center;gap:7px}.workspace-batches img,.workspace-batches>div>span{width:34px;height:24px;border-radius:6px;object-fit:cover;background:#f4f3ff;display:grid;place-items:center;font-size:6px}.workspace-batches b{font-size:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.extra-summary{display:flex;flex-wrap:wrap;gap:5px;margin-top:9px}.extra-summary span{padding:5px 6px;border-radius:999px;background:#f2f4f7;font-size:6px;color:#667085}.save-note{text-align:center;color:#98a2b3;font-size:7px;margin:13px}.mask{display:none}
@media(max-width:960px){.batch-grid{grid-template-columns:repeat(2,1fr)}.subjects{grid-template-columns:1fr}.dash-grid{grid-template-columns:1fr}.stack{grid-template-columns:1fr 1fr}}
@media(max-width:820px){.side{position:fixed;left:0;transform:translateX(-105%);transition:.2s;box-shadow:20px 0 50px #10182822}.side.open{transform:translateX(0)}.mask.show{display:block;position:fixed;inset:0;z-index:90;border:0;background:#10182866}.hamb{display:block}.content{width:calc(100% - 16px)}.plan-grid{grid-template-columns:1fr}.extra{display:block}.extra-grid{margin-top:12px}.stack{grid-template-columns:1fr 1fr}}
@media(max-width:620px){.batch-grid{grid-template-columns:1fr}.stats{grid-template-columns:1fr 1fr}.extra-grid{grid-template-columns:1fr}.pace{display:block}.pace>div:last-child{margin-top:12px}.dash-stats{grid-template-columns:1fr 1fr}.week{overflow-x:auto;grid-template-columns:repeat(7,minmax(54px,1fr))}.stack{grid-template-columns:1fr}.subject-top{grid-template-columns:28px 1fr}.subject-top select{grid-column:2}.chapters{margin-left:0}.chapter-toggle{margin-left:0}.page-head{display:block}.page-head>b{display:inline-block;margin-top:10px}.sticky-action{font-size:7px}.task-main{grid-template-columns:30px minmax(0,1fr) auto}.dash-hero{grid-template-columns:1fr}.dash-hero aside{display:none}}
`;
