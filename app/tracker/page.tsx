"use client";

import Link from "next/link";
import { type CSSProperties, type FormEvent, useEffect, useMemo, useState } from "react";

type AnyRecord = Record<string, unknown>;
type Batch = AnyRecord & {
  id?: string;
  _id?: string;
  batchId?: string;
  batch_id?: string;
  scheduleBatchId?: string;
  externalId?: string;
  name?: string;
  title?: string;
  batchName?: string;
  batch_name?: string;
  subtitle?: string;
  description?: string;
  exam?: string;
  category?: string;
  language?: string;
  image?: unknown;
  imageUrl?: unknown;
  image_url?: unknown;
  thumbnail?: unknown;
  thumbnailUrl?: unknown;
  banner?: unknown;
  bannerUrl?: unknown;
};

type TaskType = "lecture" | "dpp" | "test" | "revision";
type TrackerTask = {
  id: string;
  date: string;
  subject: string;
  title: string;
  type: TaskType;
  minutes: number;
  done: boolean;
  createdAt: number;
};
type TrackerState = {
  configured: boolean;
  planDays: 90 | 120;
  dailyGoalMinutes: number;
  subjects: string[];
  selectedSubjects: string[];
  tasks: TrackerTask[];
  studySeconds: Record<string, Record<string, number>>;
  activeTimer: { date: string; subject: string; startedAt: number } | null;
  startedAt: string;
};

const ENROLLED_BATCHES_KEY = "pwmax:enrolled-batches";
const ENROLLED_BATCH_IDS_KEY = "pwmax:enrolled-batch-ids";
const LEGACY_ENROLLED_BATCHES_KEY = "enrolled_batches";
const SELECTED_TRACKER_BATCH_KEY = "pwmax:tracker360:selected-batch:v2";
const LEGACY_TRACKER_KEY = "pwmax:tracker360:v1";
const TRACKER_PREFIX = "pwmax:tracker360:v2:";

function firstText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}
function objectImage(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object") return "";
  const item = value as AnyRecord;
  return firstText(item.url, item.imageUrl, item.image_url, item.secureUrl, item.fileUrl, item.src);
}
function batchIdOf(batch: Batch) {
  return firstText(batch.scheduleBatchId, batch.batchId, batch.batch_id, batch.externalId, batch.id, batch._id);
}
function batchNameOf(batch: Batch) {
  return firstText(batch.name, batch.title, batch.batchName, batch.batch_name) || "Enrolled Batch";
}
function batchSubtitleOf(batch: Batch) {
  return firstText(batch.subtitle, batch.exam, batch.category, batch.description, batch.language) || "PW MAX enrolled batch";
}
function batchImageOf(batch: Batch) {
  for (const value of [batch.image_url, batch.imageUrl, batch.image, batch.thumbnailUrl, batch.thumbnail, batch.bannerUrl, batch.banner]) {
    const image = objectImage(value);
    if (image) return image;
  }
  return "";
}
function uniqueBatches(items: Batch[]) {
  const seen = new Set<string>();
  return items.filter((batch) => {
    const id = batchIdOf(batch);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
function parseStoredBatches(raw: string | null): Batch[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => typeof item === "string" ? ({ id: item, batchId: item, name: "Enrolled Batch" } as Batch) : item)
      .filter((item): item is Batch => Boolean(item && typeof item === "object" && batchIdOf(item as Batch)));
  } catch {
    return [];
  }
}
function readEnrolledBatches() {
  if (typeof window === "undefined") return [];
  const primary = parseStoredBatches(localStorage.getItem(ENROLLED_BATCHES_KEY));
  if (primary.length) return uniqueBatches(primary);
  const legacy = parseStoredBatches(localStorage.getItem(LEGACY_ENROLLED_BATCHES_KEY));
  if (legacy.length) return uniqueBatches(legacy);
  try {
    const ids = JSON.parse(localStorage.getItem(ENROLLED_BATCH_IDS_KEY) || "[]");
    if (Array.isArray(ids)) {
      return uniqueBatches(ids.map((id) => ({ id: String(id), batchId: String(id), name: "Enrolled Batch" })));
    }
  } catch {}
  return [];
}

function defaultSubjects(batch: Batch) {
  const text = `${batchNameOf(batch)} ${batchSubtitleOf(batch)}`.toLowerCase();
  if (/neet|medical|biology|mbbs/.test(text)) return ["Physics", "Chemistry", "Biology"];
  if (/jee|iit|engineering|math/.test(text)) return ["Physics", "Chemistry", "Mathematics"];
  if (/foundation|school|class 6|class 7|class 8|class 9|class 10/.test(text)) return ["Mathematics", "Science", "English"];
  return ["Physics", "Chemistry", "Mathematics", "Biology"];
}
function dayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function addDays(key: string, amount: number) {
  const d = new Date(key + "T12:00:00");
  d.setDate(d.getDate() + amount);
  return dayKey(d);
}
function prettyDay(key: string) {
  return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" }).format(new Date(key + "T12:00:00"));
}
function uid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `t-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function minutesLabel(seconds: number) {
  const total = Math.max(0, Math.floor(seconds / 60));
  if (total < 60) return `${total}m`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
function timerLabel(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}
function defaultState(batch: Batch): TrackerState {
  const subjects = defaultSubjects(batch);
  return {
    configured: false,
    planDays: 90,
    dailyGoalMinutes: 360,
    subjects,
    selectedSubjects: subjects,
    tasks: [],
    studySeconds: {},
    activeTimer: null,
    startedAt: dayKey(),
  };
}
function trackerKey(batchId: string) {
  return TRACKER_PREFIX + batchId;
}
function readBatchState(batch: Batch): TrackerState {
  const id = batchIdOf(batch);
  const base = defaultState(batch);
  try {
    const raw = localStorage.getItem(trackerKey(id));
    if (raw) {
      const parsed = JSON.parse(raw);
      const subjects = Array.isArray(parsed?.subjects) && parsed.subjects.length ? parsed.subjects.map(String).slice(0, 12) : base.subjects;
      const selectedSubjects = Array.isArray(parsed?.selectedSubjects) && parsed.selectedSubjects.length
        ? parsed.selectedSubjects.map(String).filter((s: string) => subjects.includes(s))
        : subjects;
      return {
        configured: parsed?.configured === true,
        planDays: Number(parsed?.planDays) === 120 ? 120 : 90,
        dailyGoalMinutes: Math.max(30, Math.min(1440, Number(parsed?.dailyGoalMinutes) || base.dailyGoalMinutes)),
        subjects,
        selectedSubjects: selectedSubjects.length ? selectedSubjects : subjects,
        tasks: Array.isArray(parsed?.tasks) ? parsed.tasks : [],
        studySeconds: parsed?.studySeconds && typeof parsed.studySeconds === "object" ? parsed.studySeconds : {},
        activeTimer: parsed?.activeTimer && typeof parsed.activeTimer === "object" ? parsed.activeTimer : null,
        startedAt: typeof parsed?.startedAt === "string" ? parsed.startedAt : dayKey(),
      };
    }

    const legacy = localStorage.getItem(LEGACY_TRACKER_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      return {
        ...base,
        configured: true,
        dailyGoalMinutes: Math.max(30, Math.min(1440, Number(parsed?.dailyGoalMinutes) || base.dailyGoalMinutes)),
        subjects: Array.isArray(parsed?.subjects) && parsed.subjects.length ? parsed.subjects.map(String).slice(0, 12) : base.subjects,
        selectedSubjects: Array.isArray(parsed?.subjects) && parsed.subjects.length ? parsed.subjects.map(String).slice(0, 12) : base.subjects,
        tasks: Array.isArray(parsed?.tasks) ? parsed.tasks : [],
        studySeconds: parsed?.studySeconds && typeof parsed.studySeconds === "object" ? parsed.studySeconds : {},
        activeTimer: parsed?.activeTimer && typeof parsed.activeTimer === "object" ? parsed.activeTimer : null,
      };
    }
  } catch {}
  return base;
}

function makeSevenDayPlan(state: TrackerState) {
  if (state.tasks.length || !state.selectedSubjects.length) return state;
  const today = dayKey();
  const tasks: TrackerTask[] = [];
  const perBlock = Math.max(30, Math.round(state.dailyGoalMinutes / 2));
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    const a = state.selectedSubjects[i % state.selectedSubjects.length];
    const b = state.selectedSubjects[(i + 1) % state.selectedSubjects.length];
    tasks.push({
      id: uid(), date, subject: a, title: `${a} — Lecture / concepts`, type: "lecture",
      minutes: perBlock, done: false, createdAt: Date.now() + i * 10,
    });
    tasks.push({
      id: uid(), date, subject: b, title: `${b} — DPP & practice`, type: i % 3 === 2 ? "revision" : "dpp",
      minutes: perBlock, done: false, createdAt: Date.now() + i * 10 + 1,
    });
  }
  return { ...state, tasks };
}

export default function TrackerPage() {
  const [ready, setReady] = useState(false);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [state, setState] = useState<TrackerState | null>(null);
  const [today, setToday] = useState(() => dayKey());
  const [selectedDate, setSelectedDate] = useState(() => dayKey());
  const [now, setNow] = useState(() => Date.now());
  const [subject, setSubject] = useState("");
  const [title, setTitle] = useState("");
  const [type, setType] = useState<TaskType>("lecture");
  const [minutes, setMinutes] = useState(60);
  const [newSubject, setNewSubject] = useState("");

  const selectedBatch = useMemo(
    () => batches.find((batch) => batchIdOf(batch) === selectedBatchId) || null,
    [batches, selectedBatchId]
  );

  useEffect(() => {
    const enrolled = readEnrolledBatches();
    setBatches(enrolled);
    const remembered = localStorage.getItem(SELECTED_TRACKER_BATCH_KEY) || "";
    const batch = enrolled.find((item) => batchIdOf(item) === remembered);
    if (batch) {
      setSelectedBatchId(remembered);
      const loaded = readBatchState(batch);
      setState(loaded);
      setSubject(loaded.selectedSubjects[0] || loaded.subjects[0] || "");
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !selectedBatchId || !state) return;
    try { localStorage.setItem(trackerKey(selectedBatchId), JSON.stringify(state)); } catch {}
  }, [ready, selectedBatchId, state]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
      setToday(dayKey());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  function selectBatch(batch: Batch) {
    const id = batchIdOf(batch);
    if (!id) return;
    const loaded = readBatchState(batch);
    setSelectedBatchId(id);
    setState(loaded);
    setSubject(loaded.selectedSubjects[0] || loaded.subjects[0] || "");
    setSelectedDate(dayKey());
    try { localStorage.setItem(SELECTED_TRACKER_BATCH_KEY, id); } catch {}
  }
  function changeBatch() {
    if (state?.activeTimer) pauseTimer();
    setSelectedBatchId("");
    setState(null);
    try { localStorage.removeItem(SELECTED_TRACKER_BATCH_KEY); } catch {}
  }

  if (!ready) return <main className="loading">Loading PWMAX Tracker…</main>;

  if (!selectedBatchId || !selectedBatch || !state) {
    return (
      <main className="page chooser-page">
        <style>{CSS}</style>
        <div className="shell">
          <TopBar />
          <section className="choose-hero">
            <div className="step-kicker">PWMAX TRACKER <span>NEW</span></div>
            <h1>Which batch do you want to track?</h1>
            <p>Select one of your enrolled batches. Your plan, study hours and progress stay separate for every batch.</p>
            <StepRail active={1} />
          </section>

          {batches.length ? (
            <section className="batch-grid" aria-label="Enrolled batches">
              {batches.map((batch, index) => {
                const id = batchIdOf(batch);
                const image = batchImageOf(batch);
                return (
                  <button className="batch-card" key={id} onClick={() => selectBatch(batch)}>
                    <div className="batch-art">
                      {image ? <img src={image} alt="" loading={index < 3 ? "eager" : "lazy"} /> : <div className="batch-fallback">PW</div>}
                      <span className="enrolled-chip">✓ Enrolled</span>
                    </div>
                    <div className="batch-body">
                      <small>SELECT BATCH</small>
                      <h2>{batchNameOf(batch)}</h2>
                      <p>{batchSubtitleOf(batch)}</p>
                      <span className="select-action">Continue with this batch <b>→</b></span>
                    </div>
                  </button>
                );
              })}
            </section>
          ) : (
            <section className="empty-batches">
              <div className="empty-icon">▦</div>
              <h2>No enrolled batch found</h2>
              <p>Enroll a batch first. Tracker only shows batches saved in My Batches.</p>
              <Link href="/study/batches">Browse Batches →</Link>
            </section>
          )}
          <div className="privacy-note">Tracker saves on this device only · no extra D1 writes</div>
        </div>
      </main>
    );
  }

  if (!state.configured) {
    const selected = state.selectedSubjects;
    const toggleSubject = (name: string) => {
      setState((old) => {
        if (!old) return old;
        const exists = old.selectedSubjects.includes(name);
        const next = exists ? old.selectedSubjects.filter((s) => s !== name) : [...old.selectedSubjects, name];
        return { ...old, selectedSubjects: next.length ? next : old.selectedSubjects };
      });
    };
    const finishSetup = () => {
      setState((old) => old ? makeSevenDayPlan({ ...old, configured: true, startedAt: dayKey() }) : old);
      setSelectedDate(dayKey());
    };

    return (
      <main className="page setup-page">
        <style>{CSS}</style>
        <div className="shell">
          <TopBar />
          <section className="setup-head">
            <div>
              <button className="text-button" onClick={changeBatch}>← Change batch</button>
              <div className="step-kicker">PERSONALISE YOUR PLAN</div>
              <h1>Build a plan around your day.</h1>
              <p>Choose what you study and how much time you can give daily.</p>
            </div>
            <BatchMini batch={selectedBatch} />
          </section>
          <StepRail active={2} />

          <div className="setup-grid">
            <section className="setup-card">
              <div className="setup-number">01</div>
              <h2>Choose subjects</h2>
              <p>Select the subjects you want included in this batch tracker.</p>
              <div className="subject-picks">
                {state.subjects.map((name) => (
                  <button key={name} className={selected.includes(name) ? "subject-pick active" : "subject-pick"} onClick={() => toggleSubject(name)}>
                    <span>{selected.includes(name) ? "✓" : "+"}</span>{name}
                  </button>
                ))}
              </div>
            </section>

            <section className="setup-card">
              <div className="setup-number">02</div>
              <h2>Daily study time</h2>
              <p>We use this to size your daily targets.</p>
              <div className="hour-picks">
                {[180, 240, 360, 480].map((value) => (
                  <button key={value} className={state.dailyGoalMinutes === value ? "hour-pick active" : "hour-pick"} onClick={() => setState((old) => old ? { ...old, dailyGoalMinutes: value } : old)}>
                    <b>{value / 60}h</b><span>per day</span>
                  </button>
                ))}
              </div>
              <div className="custom-goal">
                <span>Custom minutes/day</span>
                <input type="number" min={30} max={1440} step={30} value={state.dailyGoalMinutes} onChange={(e) => setState((old) => old ? { ...old, dailyGoalMinutes: Math.max(30, Math.min(1440, Number(e.target.value) || 360)) } : old)} />
              </div>
            </section>

            <section className="setup-card wide">
              <div className="setup-number">03</div>
              <h2>Choose your plan length</h2>
              <p>A longer plan spreads the workload; a shorter plan keeps daily targets tighter.</p>
              <div className="duration-picks">
                <button className={state.planDays === 90 ? "duration active" : "duration"} onClick={() => setState((old) => old ? { ...old, planDays: 90 } : old)}>
                  <span className="duration-radio" /><div><b>90-Day Focus Plan</b><small>Faster pace · stronger daily targets</small></div><strong>90</strong>
                </button>
                <button className={state.planDays === 120 ? "duration active" : "duration"} onClick={() => setState((old) => old ? { ...old, planDays: 120 } : old)}>
                  <span className="duration-radio" /><div><b>120-Day Balanced Plan</b><small>Steady pace · more breathing room</small></div><strong>120</strong>
                </button>
              </div>
            </section>
          </div>

          <div className="setup-footer">
            <div><b>{selected.length}</b> subjects · <b>{Math.round(state.dailyGoalMinutes / 60 * 10) / 10}h</b>/day · <b>{state.planDays}</b> days</div>
            <button className="primary-cta" disabled={!selected.length} onClick={finishSetup}>Create My Plan <span>→</span></button>
          </div>
        </div>
      </main>
    );
  }

  const activeTimerSeconds = state.activeTimer ? Math.max(0, Math.floor((now - state.activeTimer.startedAt) / 1000)) : 0;
  const trackerSubjects = state.selectedSubjects.length ? state.selectedSubjects : state.subjects;
  const secondsFor = (date: string, sub: string) => {
    const stored = Number(state.studySeconds?.[date]?.[sub] || 0);
    if (state.activeTimer?.date === date && state.activeTimer.subject === sub) return stored + activeTimerSeconds;
    return stored;
  };
  const tasks = state.tasks.filter((task) => task.date === selectedDate).sort((a, b) => a.createdAt - b.createdAt);
  const completed = tasks.filter((task) => task.done).length;
  const plannedMinutes = tasks.reduce((sum, task) => sum + Number(task.minutes || 0), 0);
  const studiedSeconds = trackerSubjects.reduce((sum, sub) => sum + secondsFor(selectedDate, sub), 0);
  const taskProgress = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
  const studyProgress = Math.min(100, Math.round(studiedSeconds / 60 / state.dailyGoalMinutes * 100));
  const backlog = state.tasks.filter((task) => !task.done && task.date < today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  const week = Array.from({ length: 7 }, (_, index) => addDays(today, index - 3));
  const elapsedDays = Math.max(1, Math.floor((new Date(today + "T12:00:00").getTime() - new Date(state.startedAt + "T12:00:00").getTime()) / 86400000) + 1);
  const planDay = Math.min(state.planDays, elapsedDays);
  let streak = 0;
  for (let i = 0; i < 60; i++) {
    const date = addDays(today, -i);
    const hasDone = state.tasks.some((task) => task.date === date && task.done);
    const secs = Object.values(state.studySeconds?.[date] || {}).reduce((sum, value) => sum + Number(value || 0), 0);
    if (hasDone || secs >= 10 * 60) streak++;
    else break;
  }

  function addTask(event: FormEvent) {
    event.preventDefault();
    if (!state || !title.trim() || !subject) return;
    setState({
      ...state,
      tasks: [...state.tasks, {
        id: uid(), date: selectedDate, subject, title: title.trim(), type,
        minutes: Math.max(5, Math.min(600, Number(minutes) || 60)), done: false, createdAt: Date.now(),
      }],
    });
    setTitle("");
  }
  function toggleTask(id: string) {
    setState((old) => old ? { ...old, tasks: old.tasks.map((task) => task.id === id ? { ...task, done: !task.done } : task) } : old);
  }
  function removeTask(id: string) {
    setState((old) => old ? { ...old, tasks: old.tasks.filter((task) => task.id !== id) } : old);
  }
  function bringToToday(id: string) {
    setState((old) => old ? { ...old, tasks: old.tasks.map((task) => task.id === id ? { ...task, date: today } : task) } : old);
    setSelectedDate(today);
  }
  function settleActiveTimer(base: TrackerState) {
    if (!base.activeTimer) return base;
    const active = base.activeTimer;
    const elapsed = Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000));
    const dayMap = { ...(base.studySeconds[active.date] || {}) };
    dayMap[active.subject] = Number(dayMap[active.subject] || 0) + elapsed;
    return { ...base, studySeconds: { ...base.studySeconds, [active.date]: dayMap }, activeTimer: null };
  }
  function startTimer(sub: string) {
    setState((old) => {
      if (!old) return old;
      let next = settleActiveTimer(old);
      if (old.activeTimer?.date === selectedDate && old.activeTimer?.subject === sub) return next;
      return { ...next, activeTimer: { date: selectedDate, subject: sub, startedAt: Date.now() } };
    });
  }
  function pauseTimer() {
    setState((old) => old ? settleActiveTimer(old) : old);
  }
  function addQuickMinutes(sub: string, amount: number) {
    setState((old) => {
      if (!old) return old;
      const dayMap = { ...(old.studySeconds[selectedDate] || {}) };
      dayMap[sub] = Math.max(0, Number(dayMap[sub] || 0) + amount * 60);
      return { ...old, studySeconds: { ...old.studySeconds, [selectedDate]: dayMap } };
    });
  }
  function addSubject() {
    const clean = newSubject.trim().replace(/\s+/g, " ");
    if (!clean || state.subjects.some((s) => s.toLowerCase() === clean.toLowerCase())) return;
    setState({ ...state, subjects: [...state.subjects, clean].slice(0, 12), selectedSubjects: [...state.selectedSubjects, clean].slice(0, 12) });
    setSubject(clean);
    setNewSubject("");
  }
  function reconfigure() {
    pauseTimer();
    setState((old) => old ? { ...old, configured: false } : old);
  }

  return (
    <main className="page dashboard-page">
      <style>{CSS}</style>
      <div className="shell">
        <TopBar />
        <section className="dashboard-hero">
          <div className="selected-batch-art">
            {batchImageOf(selectedBatch) ? <img src={batchImageOf(selectedBatch)} alt="" /> : <div className="batch-fallback">PW</div>}
          </div>
          <div className="selected-batch-copy">
            <span className="eyebrow">YOUR TRACKER</span>
            <h1>{batchNameOf(selectedBatch)}</h1>
            <p>{batchSubtitleOf(selectedBatch)}</p>
            <div className="hero-tags"><span>{state.planDays}-day plan</span><span>{Math.round(state.dailyGoalMinutes / 60 * 10) / 10}h/day</span><span>{trackerSubjects.length} subjects</span></div>
          </div>
          <div className="hero-actions">
            <button onClick={reconfigure}>Edit plan</button>
            <button onClick={changeBatch}>Change batch</button>
          </div>
          <div className="plan-ring" style={{ "--p": `${Math.max(taskProgress, studyProgress)}%` } as CSSProperties}>
            <strong>{Math.max(taskProgress, studyProgress)}%</strong><span>today</span>
          </div>
        </section>

        <section className="metrics">
          <div><span className="metric-icon fire">🔥</span><div><b>{streak}</b><small>day streak</small></div></div>
          <div><span className="metric-icon done">✓</span><div><b>{completed}/{tasks.length}</b><small>tasks today</small></div></div>
          <div><span className="metric-icon clock">◷</span><div><b>{minutesLabel(studiedSeconds)}</b><small>study time</small></div></div>
          <div><span className="metric-icon plan">↗</span><div><b>{planDay}/{state.planDays}</b><small>plan day</small></div></div>
        </section>

        <section className="week-strip">
          {week.map((date) => {
            const done = state.tasks.filter((t) => t.date === date && t.done).length;
            const total = state.tasks.filter((t) => t.date === date).length;
            return (
              <button key={date} className={selectedDate === date ? "day active" : "day"} onClick={() => setSelectedDate(date)}>
                <span>{prettyDay(date).split(" ")[0]}</span><b>{new Date(date + "T12:00:00").getDate()}</b><small>{total ? `${done}/${total}` : "—"}</small>
              </button>
            );
          })}
        </section>

        <div className="tracker-grid">
          <section className="panel planner">
            <div className="panel-head">
              <div><span className="eyebrow">DAILY TARGETS</span><h2>{selectedDate === today ? "Today’s plan" : prettyDay(selectedDate)}</h2></div>
              <span className="workload">{plannedMinutes} min planned</span>
            </div>
            <div className="progress-row">
              <div><span>Tasks completed</span><b>{taskProgress}%</b><i><em style={{ width: `${taskProgress}%` }} /></i></div>
              <div><span>Study-time goal</span><b>{studyProgress}%</b><i><em style={{ width: `${studyProgress}%` }} /></i></div>
            </div>

            <form className="task-form" onSubmit={addTask}>
              <input className="task-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add lecture, chapter or target…" />
              <select value={subject} onChange={(e) => setSubject(e.target.value)}>{trackerSubjects.map((s) => <option key={s}>{s}</option>)}</select>
              <select value={type} onChange={(e) => setType(e.target.value as TaskType)}>
                <option value="lecture">Lecture</option><option value="dpp">DPP</option><option value="test">Test</option><option value="revision">Revision</option>
              </select>
              <input className="mins" type="number" min={5} max={600} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
              <button>Add</button>
            </form>

            <div className="task-list">
              {tasks.length ? tasks.map((task) => (
                <div key={task.id} className={task.done ? "task done" : "task"}>
                  <button className="check" onClick={() => toggleTask(task.id)} aria-label={task.done ? "Mark incomplete" : "Mark complete"}>{task.done ? "✓" : ""}</button>
                  <span className={`type-dot type-${task.type}`} />
                  <div className="task-copy"><b>{task.title}</b><span>{task.subject} · {task.type.toUpperCase()} · {task.minutes} min</span></div>
                  <button className="delete" onClick={() => removeTask(task.id)} aria-label="Delete task">×</button>
                </div>
              )) : <div className="empty">No targets for this day. Add a task above.</div>}
            </div>
          </section>

          <aside className="right-stack">
            <section className="panel timer-panel">
              <span className="eyebrow">STUDY HOURS</span>
              <div className="panel-title-line"><h2>Focus timer</h2><span>{minutesLabel(studiedSeconds)}</span></div>
              {trackerSubjects.map((sub) => {
                const active = state.activeTimer?.date === selectedDate && state.activeTimer?.subject === sub;
                return (
                  <div className={active ? "subject-row active" : "subject-row"} key={sub}>
                    <div className="subject-main"><b>{sub}</b><span>{minutesLabel(secondsFor(selectedDate, sub))}</span></div>
                    <div className="timer-actions">
                      {active ? <button className="pause" onClick={pauseTimer}>Pause · {timerLabel(activeTimerSeconds)}</button> : <button onClick={() => startTimer(sub)}>▶ Start</button>}
                      <button className="quick" onClick={() => addQuickMinutes(sub, 15)}>+15m</button>
                    </div>
                  </div>
                );
              })}
              <div className="add-subject"><input value={newSubject} onChange={(e) => setNewSubject(e.target.value)} placeholder="Add another subject" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubject(); } }} /><button onClick={addSubject}>Add</button></div>
            </section>

            <section className="panel backlog-panel">
              <div className="panel-head compact"><div><span className="eyebrow">BACKLOG</span><h2>{backlog.length ? `${backlog.length} pending targets` : "You’re on track"}</h2></div></div>
              {backlog.length ? backlog.map((task) => (
                <div className="backlog-row" key={task.id}><div><b>{task.title}</b><span>{task.subject} · {prettyDay(task.date)}</span></div><button onClick={() => bringToToday(task.id)}>Move to today</button></div>
              )) : <p className="clear-note">No old pending work. Keep the momentum going.</p>}
            </section>
          </aside>
        </div>
        <footer className="tracker-footer">Batch-wise progress stays on this device · no extra D1 writes</footer>
      </div>
    </main>
  );
}

function TopBar() {
  return (
    <header className="topbar">
      <Link href="/study" className="brand"><span className="brand-mark">PW</span><div><b>PW MAX</b><small>Tracker</small></div></Link>
      <Link href="/study" className="study-link">Study Dashboard <span>→</span></Link>
    </header>
  );
}
function StepRail({ active }: { active: 1 | 2 | 3 }) {
  return (
    <div className="step-rail">
      {[["1","Select batch"],["2","Personalise"],["3","Track progress"]].map(([no,label], index) => {
        const step = index + 1;
        return <div key={no} className={step <= active ? "step active" : "step"}><span>{step < active ? "✓" : no}</span><b>{label}</b></div>;
      })}
    </div>
  );
}
function BatchMini({ batch }: { batch: Batch }) {
  const image = batchImageOf(batch);
  return (
    <div className="batch-mini">
      <div className="batch-mini-art">{image ? <img src={image} alt="" /> : <span>PW</span>}</div>
      <div><small>SELECTED BATCH</small><b>{batchNameOf(batch)}</b><span>{batchSubtitleOf(batch)}</span></div>
    </div>
  );
}

const CSS = `
*{box-sizing:border-box}.loading{min-height:100dvh;display:grid;place-items:center;background:#f6f7fb;color:#334155;font:800 14px Inter,system-ui}.page{min-height:100dvh;background:#f6f7fb;color:#101828;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.shell{width:min(1180px,calc(100% - 28px));margin:auto;padding-bottom:28px}.topbar{height:70px;display:flex;align-items:center;justify-content:space-between}.brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:#101828}.brand-mark{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:#5b4bdb;color:#fff;font-size:12px;font-weight:950;box-shadow:0 8px 22px #5b4bdb38}.brand div{display:grid}.brand b{font-size:13px}.brand small{font-size:9px;color:#667085}.study-link{display:flex;align-items:center;gap:10px;text-decoration:none;color:#344054;font-size:11px;font-weight:850;padding:9px 12px;border:1px solid #e4e7ec;border-radius:10px;background:#fff}.study-link span{font-size:16px}.choose-hero{text-align:center;padding:48px 20px 28px}.step-kicker,.eyebrow{font-size:9px;font-weight:950;letter-spacing:1.6px;color:#6941c6}.step-kicker span{margin-left:6px;padding:4px 7px;border-radius:999px;background:#ecfdf3;color:#027a48;font-size:7px}.choose-hero h1,.setup-head h1{margin:10px 0 9px;font-size:clamp(32px,5vw,50px);line-height:1.04;letter-spacing:-2px}.choose-hero p,.setup-head p{max-width:660px;margin:0 auto;color:#667085;font-size:13px;line-height:1.65}.step-rail{width:min(580px,100%);margin:30px auto 0;display:grid;grid-template-columns:repeat(3,1fr);position:relative}.step-rail:before{content:"";position:absolute;top:14px;left:16.7%;right:16.7%;height:2px;background:#e4e7ec}.step{position:relative;z-index:1;display:grid;justify-items:center;gap:7px;color:#98a2b3}.step span{width:29px;height:29px;border-radius:50%;display:grid;place-items:center;background:#fff;border:2px solid #e4e7ec;font-size:9px;font-weight:900}.step b{font-size:9px}.step.active{color:#6941c6}.step.active span{background:#6941c6;border-color:#6941c6;color:#fff}.batch-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px;padding:12px 0 20px}.batch-card{text-align:left;padding:0;border:1px solid #e4e7ec;border-radius:18px;background:#fff;overflow:hidden;cursor:pointer;box-shadow:0 5px 20px #10182808;transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease}.batch-card:hover{transform:translateY(-4px);border-color:#c7b9ff;box-shadow:0 18px 45px #10182814}.batch-art{aspect-ratio:16/8.5;position:relative;background:linear-gradient(135deg,#eef2ff,#f5f3ff);overflow:hidden}.batch-art img{width:100%;height:100%;object-fit:cover}.batch-fallback{width:100%;height:100%;display:grid;place-items:center;background:linear-gradient(135deg,#ede9fe,#dbeafe);color:#6941c6;font-size:34px;font-weight:950}.enrolled-chip{position:absolute;left:12px;top:12px;padding:5px 8px;border-radius:999px;background:#ffffffed;color:#027a48;font-size:8px;font-weight:950;box-shadow:0 4px 14px #10182816}.batch-body{padding:16px}.batch-body small{font-size:8px;font-weight:950;letter-spacing:1.2px;color:#6941c6}.batch-body h2{margin:7px 0 5px;font-size:16px;line-height:1.3;letter-spacing:-.3px}.batch-body p{height:34px;margin:0;color:#667085;font-size:10px;line-height:1.55;overflow:hidden}.select-action{display:flex;align-items:center;justify-content:space-between;margin-top:15px;padding-top:12px;border-top:1px solid #f0f1f4;font-size:10px;font-weight:850;color:#344054}.select-action b{font-size:18px;color:#6941c6}.empty-batches{max-width:600px;margin:30px auto;padding:48px 24px;text-align:center;border:1px dashed #cbd5e1;border-radius:18px;background:#fff}.empty-icon{width:54px;height:54px;margin:auto;display:grid;place-items:center;border-radius:15px;background:#f4f3ff;color:#6941c6;font-size:24px}.empty-batches h2{font-size:19px}.empty-batches p{color:#667085;font-size:12px}.empty-batches a{display:inline-flex;margin-top:8px;padding:11px 15px;border-radius:10px;background:#6941c6;color:#fff;text-decoration:none;font-size:11px;font-weight:850}.privacy-note{text-align:center;color:#98a2b3;font-size:9px;padding:10px}.setup-head{display:flex;align-items:flex-end;justify-content:space-between;gap:28px;padding:34px 0 4px}.setup-head>div:first-child{max-width:650px}.setup-head p{margin:0}.text-button{padding:0;border:0;background:transparent;color:#667085;font-size:10px;font-weight:850;cursor:pointer}.batch-mini{width:310px;display:flex;align-items:center;gap:11px;padding:10px;border:1px solid #e4e7ec;border-radius:14px;background:#fff;box-shadow:0 8px 24px #1018280b}.batch-mini-art{width:76px;height:50px;flex:0 0 auto;border-radius:9px;overflow:hidden;background:#ede9fe;display:grid;place-items:center;color:#6941c6;font-weight:950}.batch-mini-art img{width:100%;height:100%;object-fit:cover}.batch-mini>div:last-child{min-width:0;display:grid}.batch-mini small{font-size:7px;color:#6941c6;font-weight:950;letter-spacing:1px}.batch-mini b{margin:3px 0;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.batch-mini span{font-size:8px;color:#98a2b3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.setup-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:28px}.setup-card{position:relative;padding:23px;border:1px solid #e4e7ec;border-radius:18px;background:#fff;box-shadow:0 10px 30px #10182808}.setup-card.wide{grid-column:1/-1}.setup-number{position:absolute;right:18px;top:16px;font-size:34px;font-weight:950;color:#f0edff}.setup-card h2{margin:2px 0 6px;font-size:18px}.setup-card>p{margin:0 0 18px;color:#667085;font-size:10px}.subject-picks{display:flex;flex-wrap:wrap;gap:8px}.subject-pick{display:flex;align-items:center;gap:7px;min-height:39px;padding:0 12px;border:1px solid #e4e7ec;border-radius:10px;background:#fff;color:#344054;font-size:10px;font-weight:800;cursor:pointer}.subject-pick span{width:18px;height:18px;display:grid;place-items:center;border-radius:6px;background:#f2f4f7;color:#98a2b3}.subject-pick.active{background:#f4f3ff;border-color:#d9d6fe;color:#5925dc}.subject-pick.active span{background:#6941c6;color:#fff}.hour-picks{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}.hour-pick{min-height:68px;border:1px solid #e4e7ec;border-radius:11px;background:#fff;display:grid;place-items:center;padding:8px;cursor:pointer}.hour-pick b{font-size:16px}.hour-pick span{font-size:8px;color:#98a2b3}.hour-pick.active{border-color:#6941c6;background:#f4f3ff;color:#5925dc;box-shadow:0 0 0 2px #ede9fe inset}.custom-goal{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding-top:12px;border-top:1px solid #f0f1f4;color:#667085;font-size:9px}.custom-goal input{width:86px;height:34px;border:1px solid #d0d5dd;border-radius:8px;padding:0 8px;font-weight:850}.duration-picks{display:grid;grid-template-columns:1fr 1fr;gap:10px}.duration{min-height:82px;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:12px;text-align:left;padding:14px;border:1px solid #e4e7ec;border-radius:13px;background:#fff;cursor:pointer}.duration-radio{width:19px;height:19px;border-radius:50%;border:2px solid #d0d5dd}.duration div{display:grid;gap:4px}.duration b{font-size:11px}.duration small{font-size:9px;color:#98a2b3}.duration>strong{font-size:25px;color:#d0d5dd}.duration.active{border-color:#6941c6;background:#faf9ff}.duration.active .duration-radio{border:5px solid #6941c6}.duration.active>strong{color:#6941c6}.setup-footer{position:sticky;bottom:12px;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:16px;padding:12px 14px 12px 18px;border:1px solid #e4e7ec;border-radius:16px;background:#ffffffed;box-shadow:0 18px 45px #10182816;backdrop-filter:blur(14px);font-size:10px;color:#667085}.setup-footer b{color:#101828}.primary-cta{height:44px;padding:0 18px;border:0;border-radius:11px;background:#6941c6;color:#fff;font-size:11px;font-weight:900;cursor:pointer;box-shadow:0 8px 22px #6941c634}.primary-cta span{margin-left:12px;font-size:17px}.primary-cta:disabled{opacity:.45}.dashboard-hero{display:grid;grid-template-columns:145px minmax(0,1fr) auto 105px;align-items:center;gap:18px;padding:18px;margin:12px 0 13px;border-radius:20px;background:linear-gradient(135deg,#161b2c,#241d4b);color:#fff;box-shadow:0 18px 50px #1018281f}.selected-batch-art{height:86px;border-radius:13px;overflow:hidden;background:#29244e}.selected-batch-art img{width:100%;height:100%;object-fit:cover}.selected-batch-copy{min-width:0}.selected-batch-copy .eyebrow{color:#c4b5fd}.selected-batch-copy h1{margin:5px 0 4px;font-size:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.selected-batch-copy p{margin:0;color:#aeb8c8;font-size:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.hero-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.hero-tags span{padding:5px 7px;border-radius:999px;background:#ffffff10;color:#d0d5dd;font-size:8px;font-weight:750}.hero-actions{display:grid;gap:6px}.hero-actions button{min-width:90px;height:32px;border:1px solid #ffffff22;border-radius:9px;background:#ffffff0d;color:#e5e7eb;font-size:8px;font-weight:850;cursor:pointer}.hero-actions button:hover{background:#ffffff18}.plan-ring{--p:0%;width:86px;height:86px;border-radius:50%;display:grid;place-content:center;text-align:center;background:conic-gradient(#8b5cf6 var(--p),#30364d 0);position:relative}.plan-ring:after{content:"";position:absolute;inset:7px;border-radius:50%;background:#1b2032}.plan-ring strong,.plan-ring span{position:relative;z-index:1}.plan-ring strong{font-size:18px}.plan-ring span{font-size:7px;color:#98a2b3;text-transform:uppercase}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}.metrics>div{display:flex;align-items:center;gap:11px;padding:13px 14px;border:1px solid #e4e7ec;border-radius:14px;background:#fff}.metric-icon{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;font-size:15px}.metric-icon.fire{background:#fff6ed}.metric-icon.done{background:#ecfdf3;color:#039855;font-weight:950}.metric-icon.clock{background:#eff8ff;color:#1570ef}.metric-icon.plan{background:#f4f3ff;color:#6941c6}.metrics div div{display:grid}.metrics b{font-size:16px}.metrics small{font-size:8px;color:#98a2b3}.week-strip{display:grid;grid-template-columns:repeat(7,1fr);gap:7px;margin-bottom:12px}.day{min-height:63px;border:1px solid #e4e7ec;background:#fff;border-radius:12px;display:grid;place-items:center;padding:7px;color:#667085;cursor:pointer}.day span{font-size:8px;text-transform:uppercase;font-weight:850}.day b{font-size:16px;color:#101828}.day small{font-size:8px;color:#98a2b3}.day.active{background:#6941c6;color:#fff;border-color:#6941c6;box-shadow:0 8px 20px #6941c629}.day.active b,.day.active small{color:#fff}.tracker-grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(300px,.78fr);gap:12px}.panel{background:#fff;border:1px solid #e4e7ec;border-radius:17px;padding:18px;box-shadow:0 10px 35px #10182807}.panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.panel-head h2,.timer-panel h2{margin:4px 0 0;font-size:19px;letter-spacing:-.5px}.workload{padding:6px 8px;border-radius:999px;background:#f2f4f7;color:#667085;font-size:8px;font-weight:800}.progress-row{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:15px 0}.progress-row>div{padding:10px 11px;background:#f9fafb;border-radius:10px}.progress-row span,.progress-row b{font-size:8px}.progress-row b{float:right}.progress-row i{display:block;height:5px;background:#e4e7ec;border-radius:99px;margin-top:7px;overflow:hidden}.progress-row em{display:block;height:100%;background:linear-gradient(90deg,#6941c6,#12b76a);border-radius:inherit}.task-form{display:grid;grid-template-columns:minmax(150px,1.5fr) .9fr .7fr 68px 48px;gap:6px;margin-bottom:12px}.task-form input,.task-form select,.add-subject input{height:38px;border:1px solid #d0d5dd;border-radius:9px;background:#fff;padding:0 9px;color:#101828;font-size:9px}.task-form button,.add-subject button{border:0;border-radius:9px;background:#101828;color:#fff;font-weight:850;font-size:9px}.task-list{display:grid;gap:7px}.task{min-height:57px;display:flex;align-items:center;gap:9px;border:1px solid #e4e7ec;border-radius:11px;padding:8px 9px}.task.done{background:#f9fafb;opacity:.72}.task.done .task-copy b{text-decoration:line-through;color:#667085}.check{width:28px;height:28px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;color:#fff;font-weight:900;flex:0 0 auto}.task.done .check{background:#12b76a;border-color:#12b76a}.type-dot{width:6px;height:6px;border-radius:50%;background:#98a2b3}.type-lecture{background:#7f56d9}.type-dpp{background:#1570ef}.type-test{background:#f79009}.type-revision{background:#12b76a}.task-copy{min-width:0;display:grid;gap:3px;flex:1}.task-copy b{font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.task-copy span{font-size:8px;color:#667085}.delete{border:0;background:transparent;color:#98a2b3;font-size:18px;cursor:pointer}.empty{padding:28px 14px;text-align:center;border:1px dashed #d0d5dd;border-radius:11px;color:#667085;font-size:10px}.right-stack{display:grid;gap:12px;align-content:start}.panel-title-line{display:flex;align-items:center;justify-content:space-between}.panel-title-line>span{font-size:10px;font-weight:850;color:#6941c6}.subject-row{border:1px solid #e4e7ec;border-radius:11px;padding:10px;margin-top:7px}.subject-row.active{border-color:#d6bbfb;background:#fcfaff;box-shadow:0 0 0 2px #f4ebff inset}.subject-main{display:flex;justify-content:space-between;gap:10px}.subject-main b{font-size:10px}.subject-main span{font-size:9px;color:#667085;font-weight:800}.timer-actions{display:flex;gap:5px;margin-top:8px}.timer-actions button{height:28px;border:1px solid #e4e7ec;border-radius:7px;background:#fff;padding:0 8px;font-size:8px;font-weight:850}.timer-actions button:first-child{background:#101828;color:#fff;border-color:#101828}.timer-actions .pause{background:#6941c6;border-color:#6941c6}.add-subject{display:grid;grid-template-columns:1fr auto;gap:6px;margin-top:10px}.add-subject button{height:38px;padding:0 10px}.compact h2{font-size:16px}.backlog-row{display:flex;align-items:center;justify-content:space-between;gap:9px;border-top:1px solid #f0f1f4;padding:9px 0}.backlog-row:first-of-type{margin-top:9px}.backlog-row div{min-width:0;display:grid;gap:3px}.backlog-row b{font-size:9px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.backlog-row span{font-size:8px;color:#667085}.backlog-row button{border:1px solid #d9d6fe;background:#f4f3ff;color:#5925dc;border-radius:7px;padding:6px 7px;font-size:7px;font-weight:850;white-space:nowrap}.clear-note{font-size:9px;color:#667085;margin:11px 0 0}.tracker-footer{text-align:center;color:#98a2b3;font-size:8px;padding:16px}
@media(max-width:900px){.batch-grid{grid-template-columns:repeat(2,1fr)}.setup-head{align-items:flex-start}.batch-mini{width:270px}.dashboard-hero{grid-template-columns:120px 1fr 90px}.plan-ring{display:none}.tracker-grid{grid-template-columns:1fr}.right-stack{grid-template-columns:1fr 1fr}.task-form{grid-template-columns:1fr 1fr 1fr 64px}.task-form .task-title{grid-column:1/-1}.task-form button{grid-column:1/-1;height:38px}}
@media(max-width:680px){.shell{width:min(100% - 20px,1180px)}.topbar{height:62px}.choose-hero{padding:30px 4px 18px}.choose-hero h1,.setup-head h1{font-size:34px;letter-spacing:-1.4px}.batch-grid{grid-template-columns:1fr}.step-rail{margin-top:22px}.step b{font-size:8px}.setup-head{display:block;padding-top:22px}.batch-mini{width:100%;margin-top:16px}.setup-grid{grid-template-columns:1fr}.setup-card.wide{grid-column:auto}.hour-picks{grid-template-columns:repeat(2,1fr)}.duration-picks{grid-template-columns:1fr}.setup-footer{bottom:8px}.dashboard-hero{grid-template-columns:88px minmax(0,1fr);gap:12px}.selected-batch-art{height:64px}.hero-actions{grid-column:1/-1;grid-template-columns:1fr 1fr}.selected-batch-copy h1{font-size:16px}.metrics{grid-template-columns:1fr 1fr}.week-strip{overflow-x:auto;grid-template-columns:repeat(7,minmax(56px,1fr))}.right-stack{grid-template-columns:1fr}.progress-row{grid-template-columns:1fr}.task-form{grid-template-columns:1fr 1fr}.task-form .task-title{grid-column:1/-1}.task-form button{grid-column:1/-1}.setup-footer{font-size:8px}.primary-cta{padding:0 12px}}
@media(max-width:430px){.study-link{font-size:0;padding:8px}.study-link span{font-size:16px}.choose-hero h1,.setup-head h1{font-size:29px}.choose-hero p,.setup-head p{font-size:11px}.batch-body h2{font-size:15px}.setup-card{padding:18px}.dashboard-hero{grid-template-columns:1fr}.selected-batch-art{display:none}.hero-actions{grid-column:auto}.metrics>div{padding:11px}.metrics b{font-size:14px}.task-form{grid-template-columns:1fr}.task-form>*{grid-column:1!important}.step-rail:before{left:18%;right:18%}}
`;
