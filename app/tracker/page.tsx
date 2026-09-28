"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";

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
  dailyGoalMinutes: number;
  subjects: string[];
  tasks: TrackerTask[];
  studySeconds: Record<string, Record<string, number>>;
  activeTimer: { date: string; subject: string; startedAt: number } | null;
};

const KEY = "pwmax:tracker360:v1";
const DEFAULT_SUBJECTS = ["Physics", "Chemistry", "Mathematics", "Biology"];
const EMPTY: TrackerState = {
  dailyGoalMinutes: 360,
  subjects: DEFAULT_SUBJECTS,
  tasks: [],
  studySeconds: {},
  activeTimer: null,
};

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
function readState(): TrackerState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw);
    return {
      dailyGoalMinutes: Math.max(30, Math.min(1440, Number(parsed?.dailyGoalMinutes) || EMPTY.dailyGoalMinutes)),
      subjects: Array.isArray(parsed?.subjects) && parsed.subjects.length ? parsed.subjects.map(String).slice(0, 12) : DEFAULT_SUBJECTS,
      tasks: Array.isArray(parsed?.tasks) ? parsed.tasks : [],
      studySeconds: parsed?.studySeconds && typeof parsed.studySeconds === "object" ? parsed.studySeconds : {},
      activeTimer: parsed?.activeTimer && typeof parsed.activeTimer === "object" ? parsed.activeTimer : null,
    };
  } catch {
    return EMPTY;
  }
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

export default function TrackerPage() {
  const [state, setState] = useState<TrackerState>(EMPTY);
  const [ready, setReady] = useState(false);
  const [today, setToday] = useState(() => dayKey());
  const [selectedDate, setSelectedDate] = useState(() => dayKey());
  const [now, setNow] = useState(() => Date.now());
  const [subject, setSubject] = useState(DEFAULT_SUBJECTS[0]);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<TaskType>("lecture");
  const [minutes, setMinutes] = useState(60);
  const [newSubject, setNewSubject] = useState("");

  useEffect(() => {
    const loaded = readState();
    setState(loaded);
    setSubject(loaded.subjects[0] || DEFAULT_SUBJECTS[0]);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
  }, [state, ready]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
      setToday(dayKey());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const liveTimerSeconds = state.activeTimer
    ? Math.max(0, Math.floor((now - state.activeTimer.startedAt) / 1000))
    : 0;

  const secondsFor = (date: string, sub: string) => {
    const stored = Number(state.studySeconds?.[date]?.[sub] || 0);
    if (state.activeTimer?.date === date && state.activeTimer?.subject === sub) return stored + liveTimerSeconds;
    return stored;
  };

  const tasks = useMemo(
    () => state.tasks.filter((task) => task.date === selectedDate).sort((a, b) => a.createdAt - b.createdAt),
    [state.tasks, selectedDate]
  );
  const completed = tasks.filter((task) => task.done).length;
  const plannedMinutes = tasks.reduce((sum, task) => sum + Number(task.minutes || 0), 0);
  const studiedSeconds = state.subjects.reduce((sum, sub) => sum + secondsFor(selectedDate, sub), 0);
  const taskProgress = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  const studyProgress = Math.min(100, Math.round((studiedSeconds / 60 / state.dailyGoalMinutes) * 100));

  const backlog = useMemo(
    () => state.tasks
      .filter((task) => !task.done && task.date < today)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8),
    [state.tasks, today]
  );

  const week = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(today, index - 3)), [today]);
  const streak = useMemo(() => {
    let count = 0;
    for (let i = 0; i < 60; i++) {
      const date = addDays(today, -i);
      const hasDone = state.tasks.some((task) => task.date === date && task.done);
      const seconds = Object.values(state.studySeconds?.[date] || {}).reduce((sum, value) => sum + Number(value || 0), 0);
      if (hasDone || seconds >= 10 * 60) count++;
      else if (i > 0) break;
      else break;
    }
    return count;
  }, [state.tasks, state.studySeconds, today]);

  function addTask(event: FormEvent) {
    event.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    setState((old) => ({
      ...old,
      tasks: [...old.tasks, {
        id: uid(),
        date: selectedDate,
        subject,
        title: clean,
        type,
        minutes: Math.max(5, Math.min(600, Number(minutes) || 60)),
        done: false,
        createdAt: Date.now(),
      }],
    }));
    setTitle("");
  }

  function toggleTask(id: string) {
    setState((old) => ({ ...old, tasks: old.tasks.map((task) => task.id === id ? { ...task, done: !task.done } : task) }));
  }
  function removeTask(id: string) {
    setState((old) => ({ ...old, tasks: old.tasks.filter((task) => task.id !== id) }));
  }
  function bringToToday(id: string) {
    setState((old) => ({ ...old, tasks: old.tasks.map((task) => task.id === id ? { ...task, date: today } : task) }));
    setSelectedDate(today);
  }

  function settleActiveTimer(base: TrackerState) {
    const active = base.activeTimer;
    if (!active) return base;
    const elapsed = Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000));
    const dayMap = { ...(base.studySeconds[active.date] || {}) };
    dayMap[active.subject] = Number(dayMap[active.subject] || 0) + elapsed;
    return {
      ...base,
      studySeconds: { ...base.studySeconds, [active.date]: dayMap },
      activeTimer: null,
    };
  }

  function startTimer(sub: string) {
    setState((old) => {
      let next = settleActiveTimer(old);
      if (old.activeTimer?.date === selectedDate && old.activeTimer?.subject === sub) return next;
      next = { ...next, activeTimer: { date: selectedDate, subject: sub, startedAt: Date.now() } };
      return next;
    });
  }
  function pauseTimer() {
    setState((old) => settleActiveTimer(old));
  }
  function addQuickMinutes(sub: string, amount: number) {
    setState((old) => {
      const dayMap = { ...(old.studySeconds[selectedDate] || {}) };
      dayMap[sub] = Math.max(0, Number(dayMap[sub] || 0) + amount * 60);
      return { ...old, studySeconds: { ...old.studySeconds, [selectedDate]: dayMap } };
    });
  }
  function addSubject() {
    const clean = newSubject.trim().replace(/s+/g, " ");
    if (!clean || state.subjects.some((s) => s.toLowerCase() === clean.toLowerCase())) return;
    setState((old) => ({ ...old, subjects: [...old.subjects, clean].slice(0, 12) }));
    setSubject(clean);
    setNewSubject("");
  }
  function removeSubject(sub: string) {
    if (state.subjects.length <= 1) return;
    if (state.activeTimer?.subject === sub) pauseTimer();
    setState((old) => ({ ...old, subjects: old.subjects.filter((item) => item !== sub) }));
    if (subject === sub) setSubject(state.subjects.find((item) => item !== sub) || "");
  }

  if (!ready) return <main className="tracker-loading">Loading PWMAX Tracker…</main>;

  return (
    <main className="tracker-page">
      <style>{CSS}</style>
      <div className="tracker-shell">
        <header className="tracker-top">
          <div>
            <Link href="/study" className="back">← Study</Link>
            <span className="badge">PWMAX TRACKER</span>
            <h1>Your day, clearly tracked.</h1>
            <p>Plan lectures, DPPs, tests and revision. Track real study time and clear backlog without extra server requests.</p>
          </div>
          <div className="hero-ring" style={{ "--p": `${Math.max(taskProgress, studyProgress)}%` } as React.CSSProperties}>
            <strong>{Math.max(taskProgress, studyProgress)}%</strong>
            <span>today</span>
          </div>
        </header>

        <section className="metrics">
          <div><span>🔥</span><b>{streak}</b><small>day streak</small></div>
          <div><span>✓</span><b>{completed}/{tasks.length}</b><small>tasks done</small></div>
          <div><span>⏱</span><b>{minutesLabel(studiedSeconds)}</b><small>studied</small></div>
          <div><span>↗</span><b>{backlog.length}</b><small>backlog</small></div>
        </section>

        <section className="week-strip">
          {week.map((date) => {
            const done = state.tasks.filter((t) => t.date === date && t.done).length;
            const total = state.tasks.filter((t) => t.date === date).length;
            return (
              <button key={date} className={selectedDate === date ? "day active" : "day"} onClick={() => setSelectedDate(date)}>
                <span>{prettyDay(date).split(" ")[0]}</span>
                <b>{new Date(date + "T12:00:00").getDate()}</b>
                <small>{total ? `${done}/${total}` : "—"}</small>
              </button>
            );
          })}
        </section>

        <div className="tracker-grid">
          <section className="panel planner">
            <div className="panel-head">
              <div><span className="eyebrow">DAY PLAN</span><h2>{selectedDate === today ? "Today" : prettyDay(selectedDate)}</h2></div>
              <div className="goal"><span>Goal</span><input type="number" min={30} max={1440} step={30} value={state.dailyGoalMinutes} onChange={(e) => setState((old) => ({ ...old, dailyGoalMinutes: Math.max(30, Math.min(1440, Number(e.target.value) || 360)) }))}/><small>min</small></div>
            </div>

            <div className="progress-row">
              <div><span>Tasks</span><b>{taskProgress}%</b><i><em style={{ width: `${taskProgress}%` }} /></i></div>
              <div><span>Study time</span><b>{studyProgress}%</b><i><em style={{ width: `${studyProgress}%` }} /></i></div>
            </div>

            <form className="task-form" onSubmit={addTask}>
              <input className="task-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What will you study?" />
              <select value={subject} onChange={(e) => setSubject(e.target.value)}>{state.subjects.map((s) => <option key={s}>{s}</option>)}</select>
              <select value={type} onChange={(e) => setType(e.target.value as TaskType)}>
                <option value="lecture">Lecture</option><option value="dpp">DPP</option><option value="test">Test</option><option value="revision">Revision</option>
              </select>
              <input className="mins" type="number" min={5} max={600} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}/>
              <button>Add task</button>
            </form>

            <div className="task-list">
              {tasks.length ? tasks.map((task) => (
                <div key={task.id} className={task.done ? "task done" : "task"}>
                  <button className="check" onClick={() => toggleTask(task.id)} aria-label={task.done ? "Mark incomplete" : "Mark complete"}>{task.done ? "✓" : ""}</button>
                  <div className="task-copy"><b>{task.title}</b><span>{task.subject} · {task.type.toUpperCase()} · {task.minutes} min</span></div>
                  <button className="delete" onClick={() => removeTask(task.id)} aria-label="Delete task">×</button>
                </div>
              )) : <div className="empty">No tasks yet. Add your first lecture, DPP, test or revision block.</div>}
            </div>
            {plannedMinutes > 0 ? <div className="planned">Planned workload: <b>{plannedMinutes} min</b></div> : null}
          </section>

          <aside className="right-stack">
            <section className="panel timer-panel">
              <span className="eyebrow">SUBJECT TIMER</span>
              <h2>Study hours</h2>
              {state.subjects.map((sub) => {
                const active = state.activeTimer?.date === selectedDate && state.activeTimer?.subject === sub;
                return (
                  <div className={active ? "subject-row active" : "subject-row"} key={sub}>
                    <div className="subject-main"><b>{sub}</b><span>{minutesLabel(secondsFor(selectedDate, sub))}</span></div>
                    <div className="timer-actions">
                      {active ? <button className="pause" onClick={pauseTimer}>Pause {timerLabel(liveTimerSeconds)}</button> : <button onClick={() => startTimer(sub)}>Start</button>}
                      <button className="quick" onClick={() => addQuickMinutes(sub, 15)}>+15m</button>
                      <button className="subject-remove" onClick={() => removeSubject(sub)} aria-label={`Remove ${sub}`}>×</button>
                    </div>
                  </div>
                );
              })}
              <div className="add-subject"><input value={newSubject} onChange={(e) => setNewSubject(e.target.value)} placeholder="Add subject" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubject(); } }}/><button onClick={addSubject}>Add</button></div>
            </section>

            <section className="panel backlog-panel">
              <div className="panel-head compact"><div><span className="eyebrow">BACKLOG KILLER</span><h2>{backlog.length ? `${backlog.length} pending` : "All clear"}</h2></div></div>
              {backlog.length ? backlog.map((task) => (
                <div className="backlog-row" key={task.id}>
                  <div><b>{task.title}</b><span>{task.subject} · {prettyDay(task.date)}</span></div>
                  <button onClick={() => bringToToday(task.id)}>Today</button>
                </div>
              )) : <p className="clear-note">No old pending tasks. Keep the streak going.</p>}
            </section>
          </aside>
        </div>

        <footer className="tracker-footer">Saved only on this device · Zero extra D1 / Worker writes · <Link href="/study">Back to Study</Link></footer>
      </div>
    </main>
  );
}

const CSS = `
*{box-sizing:border-box}.tracker-loading{min-height:100dvh;display:grid;place-items:center;background:#f4f7fb;font:800 14px Inter,system-ui;color:#334155}.tracker-page{min-height:100dvh;background:radial-gradient(circle at 85% 0,#ede9fe 0,transparent 28%),radial-gradient(circle at 0 30%,#dcfce7 0,transparent 24%),#f6f8fc;color:#0f172a;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:22px}.tracker-shell{width:min(1180px,100%);margin:auto}.tracker-top{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:24px 26px;background:#101828;color:#fff;border-radius:24px;box-shadow:0 22px 70px #0f172a22}.tracker-top .back{display:inline-block;color:#cbd5e1;font-size:12px;font-weight:800;margin-bottom:18px}.badge,.eyebrow{font-size:9px;font-weight:950;letter-spacing:1.5px}.badge{display:inline-flex;padding:6px 9px;border-radius:999px;background:#ffffff12;color:#c4b5fd;margin-left:8px}.tracker-top h1{margin:7px 0 7px;font-size:clamp(30px,4vw,48px);letter-spacing:-1.8px;line-height:1.03}.tracker-top p{margin:0;color:#aab5c7;max-width:650px;font-size:13px;line-height:1.65}.hero-ring{--p:0%;width:118px;height:118px;flex:0 0 auto;border-radius:50%;display:grid;place-content:center;text-align:center;background:conic-gradient(#8b5cf6 var(--p),#273449 0);position:relative}.hero-ring:after{content:"";position:absolute;inset:9px;border-radius:50%;background:#101828}.hero-ring strong,.hero-ring span{position:relative;z-index:1}.hero-ring strong{font-size:26px}.hero-ring span{font-size:9px;color:#aab5c7;text-transform:uppercase;letter-spacing:1px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:11px;margin:14px 0}.metrics>div{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:16px;display:grid;grid-template-columns:auto 1fr;column-gap:10px;align-items:center}.metrics span{grid-row:1/3;font-size:22px}.metrics b{font-size:20px}.metrics small{font-size:10px;color:#64748b}.week-strip{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;margin-bottom:14px}.day{min-height:72px;border:1px solid #e2e8f0;background:#fff;border-radius:14px;display:grid;place-items:center;padding:8px;color:#475569;cursor:pointer}.day span{font-size:9px;text-transform:uppercase;font-weight:850}.day b{font-size:18px;color:#0f172a}.day small{font-size:9px;color:#94a3b8}.day.active{background:#111827;color:#fff;border-color:#111827;box-shadow:0 8px 24px #1118271f}.day.active b,.day.active small{color:#fff}.tracker-grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(300px,.8fr);gap:14px}.panel{background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:20px;box-shadow:0 14px 42px #0f172a09}.panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}.panel-head h2,.timer-panel h2{margin:5px 0 0;font-size:24px;letter-spacing:-.8px}.eyebrow{color:#7c3aed}.goal{display:flex;align-items:center;gap:6px;color:#64748b;font-size:10px}.goal input{width:68px;height:36px;border:1px solid #dbe3ee;border-radius:9px;padding:0 8px;font-weight:850}.progress-row{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0}.progress-row>div{padding:11px 12px;background:#f8fafc;border-radius:12px}.progress-row span,.progress-row b{font-size:10px}.progress-row b{float:right}.progress-row i{display:block;height:6px;background:#e2e8f0;border-radius:99px;margin-top:8px;overflow:hidden}.progress-row em{display:block;height:100%;background:linear-gradient(90deg,#7c3aed,#22c55e);border-radius:inherit}.task-form{display:grid;grid-template-columns:minmax(160px,1.6fr) 1fr .8fr 72px auto;gap:8px;margin-bottom:14px}.task-form input,.task-form select,.add-subject input{height:42px;border:1px solid #dbe3ee;border-radius:10px;background:#fff;padding:0 10px;color:#0f172a}.task-form button,.add-subject button{border:0;border-radius:10px;background:#111827;color:#fff;font-weight:850;padding:0 14px}.task-list{display:grid;gap:8px}.task{min-height:62px;display:flex;align-items:center;gap:11px;border:1px solid #e5e7eb;border-radius:13px;padding:9px 10px}.task.done{background:#f8fafc;opacity:.72}.task.done .task-copy b{text-decoration:line-through;color:#64748b}.check{width:30px;height:30px;border:1px solid #cbd5e1;border-radius:9px;background:#fff;color:#fff;font-weight:900;flex:0 0 auto}.task.done .check{background:#22c55e;border-color:#22c55e}.task-copy{min-width:0;display:grid;gap:3px;flex:1}.task-copy b{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.task-copy span{font-size:9px;color:#64748b}.delete,.subject-remove{border:0;background:transparent;color:#94a3b8;font-size:20px}.empty{padding:30px 16px;text-align:center;border:1px dashed #cbd5e1;border-radius:13px;color:#64748b;font-size:12px}.planned{margin-top:12px;font-size:10px;color:#64748b}.right-stack{display:grid;gap:14px;align-content:start}.timer-panel>h2{margin-bottom:14px}.subject-row{border:1px solid #e5e7eb;border-radius:13px;padding:11px;margin-top:8px}.subject-row.active{border-color:#c4b5fd;background:#faf8ff;box-shadow:0 0 0 2px #ede9fe inset}.subject-main{display:flex;justify-content:space-between;gap:10px}.subject-main b{font-size:12px}.subject-main span{font-size:11px;color:#64748b;font-weight:800}.timer-actions{display:flex;gap:6px;margin-top:9px}.timer-actions button{height:30px;border:1px solid #dbe3ee;border-radius:8px;background:#fff;padding:0 9px;font-size:9px;font-weight:850}.timer-actions button:first-child{background:#111827;color:#fff;border-color:#111827}.timer-actions .pause{background:#7c3aed;border-color:#7c3aed}.timer-actions .quick{color:#475569}.timer-actions .subject-remove{margin-left:auto;border:0;background:transparent;color:#94a3b8;font-size:16px;padding:0 4px}.add-subject{display:grid;grid-template-columns:1fr auto;gap:7px;margin-top:12px}.add-subject button{height:42px}.compact h2{font-size:20px}.backlog-row{display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:1px solid #eef2f7;padding:10px 0}.backlog-row:first-of-type{margin-top:10px}.backlog-row div{min-width:0;display:grid;gap:3px}.backlog-row b{font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.backlog-row span{font-size:9px;color:#64748b}.backlog-row button{border:1px solid #ddd6fe;background:#f5f3ff;color:#6d28d9;border-radius:8px;padding:6px 8px;font-size:9px;font-weight:850}.clear-note{font-size:11px;color:#64748b;margin:12px 0 0}.tracker-footer{text-align:center;color:#94a3b8;font-size:9px;padding:18px}.tracker-footer a{color:#475569;font-weight:850}
@media(max-width:900px){.tracker-grid{grid-template-columns:1fr}.right-stack{grid-template-columns:1fr 1fr}.task-form{grid-template-columns:1fr 1fr 1fr 70px}.task-form .task-title{grid-column:1/-1}.task-form button{grid-column:1/-1;height:42px}}
@media(max-width:640px){.tracker-page{padding:12px}.tracker-top{padding:20px;border-radius:18px}.hero-ring{width:90px;height:90px}.hero-ring strong{font-size:20px}.tracker-top p{font-size:11px}.metrics{grid-template-columns:1fr 1fr}.week-strip{gap:5px;overflow-x:auto;grid-template-columns:repeat(7,minmax(58px,1fr))}.day{min-height:64px}.right-stack{grid-template-columns:1fr}.panel{padding:16px;border-radius:16px}.progress-row{grid-template-columns:1fr}.task-form{grid-template-columns:1fr 1fr}.task-form .task-title{grid-column:1/-1}.task-form button{grid-column:1/-1}.tracker-top{align-items:flex-start}.tracker-top h1{font-size:31px}.badge{margin-left:0;margin-top:5px}.tracker-top .back{display:block;margin-bottom:10px}}
@media(max-width:430px){.hero-ring{display:none}.metrics>div{padding:13px}.metrics b{font-size:17px}.task-form{grid-template-columns:1fr}.task-form>*{grid-column:1!important}.tracker-top h1{font-size:28px}}
`;
