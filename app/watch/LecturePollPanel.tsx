"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import "./lecture-polls.css";
import { recordedPollClock, recordedPollOutcome, recordedPollRevealReady } from "./lecture-poll-visibility.mjs";

export type LecturePoll = {
  id: string;
  sequence: number;
  type: "SINGLE" | "MULTIPLE";
  startSeconds: number;
  votingDurationSeconds: number;
  resultSeconds: number | null;
  stopSeconds: number | null;
  options: Array<{id:number; label:string}>;
  correctOptionIds: number[];
  votes: Array<{id:number; percentage:number}>;
};

export type SavedPollAnswer = {
  choices: number[];
  responseSeconds: number;
  expiresAt: number;
};

type Props = {
  polls: LecturePoll[];
  currentTime: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onSeek: (seconds: number) => void;
  live: boolean;
  loading: boolean;
  answers: Record<string, SavedPollAnswer>;
  onAnswer: (pollId: string, selected: number[], responseSeconds: number) => void;
};

function timeLabel(sec: number) {
  const v = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = v % 60;
  return (h ? String(h).padStart(2, "0") + ":" : "") +
    String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}
function percent(num: number, total: number) {
  return total ? Math.round(100 * num / total) : 0;
}

export default function LecturePollPanel(props: Props) {
  const { polls, currentTime, selectedId, onSelect, onSeek, live, loading, answers, onAnswer } = props;
  const [tab, setTab] = useState<"list" | "leaderboard">("list");
  const active = polls.find(p => p.id === selectedId) || null;
  const [selected, setSelected] = useState<number[]>([]);
  useEffect(() => {
    setSelected(active ? (answers[active.id]?.choices || []) : []);
  }, [active?.id, answers]);

  const metrics = useMemo(() => {
    const submitted = polls.filter(p => Boolean(answers[p.id]?.choices?.length));
    const correct = submitted.filter(p => recordedPollOutcome(p, answers[p.id], currentTime) === "correct").length;
    const pending = submitted.filter(p => recordedPollOutcome(p, answers[p.id], currentTime) === "pending").length;
    const average = submitted.length ? Math.round(submitted.reduce((n,p) =>
      n + (answers[p.id]?.responseSeconds || 0), 0) / submitted.length) : 0;
    return { attempted:submitted.length, correct, pending, average,
      graded: submitted.length - pending,
      accuracy:percent(correct, submitted.length - pending) };
  }, [polls, answers, currentTime]);

  const openPoll = (p: LecturePoll) => {
    onSeek(p.startSeconds);
    onSelect(p.id);
    setTab("list");
  };

  if (live) return <div className="pw-poll-root">
    <div className="pw-poll-empty">
      <span className="pw-poll-empty-icon">▥</span><strong>Live Polls</strong>
      <p>Realtime polls need a provider-approved live event source. Recorded practice polls remain available for replay.</p>
    </div>
  </div>;

  if (!active) return <div className="pw-poll-root">
    <div className="pw-poll-tabs" role="tablist" aria-label="Poll sections">
      <button type="button" role="tab" aria-selected={tab === "list"} className={tab === "list" ? "pw-poll-tab-active" : ""} onClick={() => setTab("list")}>Poll List</button>
      <button type="button" role="tab" aria-selected={tab === "leaderboard"} className={tab === "leaderboard" ? "pw-poll-tab-active" : ""} onClick={() => setTab("leaderboard")}>Leaderboard</button>
    </div>
    <div className="pw-poll-scroll" role="tabpanel">
      <div className="pw-poll-summary">
        <div className="pw-poll-summary-heading">
          <span className="pw-poll-summary-eyebrow">✦ MY PRACTICE REPORT</span>
          <span className="pw-poll-summary-local">This device</span>
        </div>
        <strong className="pw-poll-summary-title">Keep your streak going</strong>
        <p className="pw-poll-summary-subtitle">Your recorded-class poll activity</p>
        <div className="pw-poll-stats">
          <span><small>Attempted</small><b>{metrics.attempted}<em>/{polls.length}</em></b></span>
          <span><small>Correct</small><b className="pw-poll-green">{metrics.correct}</b></span>
          <span><small>Accuracy</small><b>{metrics.graded ? String(metrics.accuracy) + "%" : "—"}</b></span>
        </div>
        <div className="pw-poll-progress-label"><span>Polls completed</span><b>{percent(metrics.attempted, polls.length)}%</b></div>
        <div className="pw-poll-progress" role="progressbar" aria-label="Poll completion" aria-valuenow={percent(metrics.attempted, polls.length)} aria-valuemin={0} aria-valuemax={100}><span style={{width: String(percent(metrics.attempted, polls.length)) + "%"}} /></div>
        <small className="pw-poll-summary-caption">{metrics.average}s avg response · Answers saved locally for 2 hours
          {metrics.pending ? " · " + metrics.pending + " awaiting answer data" : ""}
        </small>
      </div>
      {tab === "list" ? <div className="pw-poll-list">
        <div className="pw-poll-section-title"><strong>Recorded polls</strong><span>{polls.length} total</span></div>
        {loading ? <p className="pw-poll-muted">Loading recorded polls…</p> :
          polls.length === 0 ? <p className="pw-poll-muted">No recorded polls available.</p> :
          polls.map(p => {
            const outcome = recordedPollOutcome(p, answers[p.id], currentTime);
            return <button key={p.id} type="button" className="pw-poll-list-row" onClick={() => openPoll(p)}
              aria-label={"Poll " + p.sequence + ", jump to " + timeLabel(p.startSeconds)}>
              <span className="pw-poll-chart" aria-hidden="true"><span>▮</span><span>▮</span><span>▮</span></span>
              <span className="pw-poll-list-label">
                <b>Poll {p.sequence}</b>
                <small><span aria-hidden="true">◷ </span>{timeLabel(p.startSeconds)} · {Math.max(0,p.votingDurationSeconds || 0)}s answer window</small>
              </span>
              <span className={"pw-poll-chip pw-poll-chip-" + outcome}>
                {outcome === "correct" ? "✓ Correct" : outcome === "wrong" ? "✕ Wrong" :
                  outcome === "pending" ? "● Saved" : "Try poll"}
              </span>
              <span className="pw-poll-arrow" aria-hidden="true">›</span>
            </button>;
          })}
      </div> : <div className="pw-poll-leaderboard">
        <div className="pw-poll-section-title"><strong>Your practice stats</strong><span>Local</span></div>
        <div className="pw-poll-leader-card">
          <span className="pw-poll-leader-symbol">★</span>
          <div><b>Your Result</b><small>{metrics.attempted} answered · {metrics.correct} correct</small></div>
          <strong>{metrics.accuracy}%</strong>
        </div>
        <p className="pw-poll-muted">
          This timeline does not provide student names or rankings. Below are authentic,
          anonymous community vote percentages when released.
        </p>
        <div className="pw-poll-section-title"><strong>Community results</strong><span>Recorded</span></div>
        {polls.filter(p => p.resultSeconds !== null && currentTime >= p.resultSeconds && p.votes.length).length === 0 ?
          <p className="pw-poll-muted">Vote breakdowns appear at their recorded reveal times.</p> :
          polls.filter(p => p.resultSeconds !== null && currentTime >= p.resultSeconds && p.votes.length).map(p =>
            <div key={p.id} className="pw-poll-vote-card">
              <div className="pw-poll-vote-head"><strong>Poll {p.sequence}</strong><button type="button" onClick={() => openPoll(p)}>View poll →</button></div>
              {p.options.map(option => {
                const pct = Math.max(0,Math.min(100,Number(p.votes.find(v => v.id === option.id)?.percentage)||0));
                return <div className="pw-poll-vote-item" key={option.id}>
                  <div><span>Option {option.label}</span><b>{Math.round(pct)}%</b></div>
                  <div className="pw-poll-vote-track"><span style={{width: String(pct)+"%"}} /></div>
                </div>;
              })}
            </div>
          )}
      </div>}
    </div>
  </div>;

  const saved = answers[active.id];
  const submitted = Boolean(saved?.choices?.length);
  const clock = recordedPollClock(active, currentTime);
  const { started, duration, remaining, elapsed } = clock;
  const voting = clock.open && !submitted;
  const resultReady = recordedPollRevealReady(active, currentTime);
  const outcome = recordedPollOutcome(active, saved, currentTime);
  const warning = remaining > 0 && remaining <= 10;
  const revealedVotes = resultReady && active.votes.length > 0;

  return <div className="pw-poll-root pw-poll-root-detail">
    <div className="pw-poll-detail-heading">
      <button type="button" onClick={() => onSelect(null)} aria-label="Back to all polls">← All polls</button>
      <span className="pw-poll-detail-index">Question {active.sequence} / {polls.length}</span>
    </div>
    <div className="pw-poll-details pw-poll-scroll">
      <div className="pw-poll-question-card">
        <div className="pw-poll-prompt-top">
          <span className="pw-poll-type-label">{active.type === "MULTIPLE" ? "☑ Multiple choice" : "◉ Single choice"}</span>
          <span className={"pw-poll-chip pw-poll-chip-" + outcome}>
            {submitted ? outcome === "correct" ? "✓ Correct" : outcome === "wrong" ? "✕ Incorrect" : "✓ Answer saved" :
              voting ? "● Answer now" : !started ? "Upcoming" : "Time ended"}
          </span>
        </div>
        <span className="pw-poll-question-eyebrow">WATCH THE QUESTION ON VIDEO</span>
        <h3>Choose the answer shown in the lecture</h3>
        <p className="pw-poll-intro">{active.type === "MULTIPLE"
          ? "Select all the matching options."
          : "Pick one option to answer this poll."}</p>
        <span className="pw-poll-question-time">◷ Starts at {timeLabel(active.startSeconds)}</span>
      </div>

      {submitted && <div className={"pw-poll-feedback pw-poll-feedback-" + outcome} role="status">
        <strong>{outcome === "correct" ? "✓ Great work — correct!" :
          outcome === "wrong" ? "✕ Review this answer" : "✓ Your answer is saved"}</strong>
        <span>You selected {saved.choices.map(id => active.options.find(o => o.id === id)?.label || String(id)).join(", ")} · {saved.responseSeconds}s response</span>
        <small>{outcome === "pending" ? "Correct answer and vote results unlock when the lecture reaches its reveal." :
          "Recorded practice result · Answer locked for 2 hours."}</small>
      </div>}

      <div className="pw-poll-option-heading">
        <strong>Answer options</strong>
        <span>{active.type === "MULTIPLE" ? "Select multiple" : "Select one"}</span>
      </div>
      <div className="pw-poll-options" role="group" aria-label="Poll answer options">
        {active.options.map((option, i) => {
          const picked = submitted ? saved.choices.includes(option.id) : selected.includes(option.id);
          const right = resultReady && active.correctOptionIds.includes(option.id);
          const wrong = Boolean(resultReady && submitted && picked && outcome === "wrong" && !right);
          const vote = active.votes.find(v => v.id === option.id);
          const votePercent = Math.max(0, Math.min(100, Number(vote?.percentage) || 0));
          const letter = String.fromCharCode(65 + i);
          const label = option.label.trim();
          return <button key={option.id} type="button" disabled={!voting}
            aria-pressed={picked}
            aria-label={"Option " + letter + ": " + label}
            className={"pw-poll-option" + (picked ? " pw-poll-option-picked" : "") +
              (right ? " pw-poll-option-right" : "") + (wrong ? " pw-poll-option-wrong" : "")}
            onClick={() => setSelected(last => active.type === "MULTIPLE" ?
              (last.includes(option.id) ? last.filter(id => id !== option.id) : [...last, option.id]) : [option.id])}>
            <span className="pw-poll-option-letter" aria-hidden="true">{letter}</span>
            <span className="pw-poll-option-text">{label.toUpperCase() === letter ? "Option " + letter : label}</span>
            {revealedVotes && vote && <span className="pw-poll-vote-percent">{Math.round(votePercent)}%</span>}
            <span className="pw-poll-choice-indicator" aria-hidden="true">{picked ? "✓" : ""}</span>
            {revealedVotes && vote && <span className="pw-poll-option-vote-fill" style={{width: votePercent + "%"}} aria-hidden="true" />}
          </button>;
        })}
      </div>

      {resultReady && active.correctOptionIds.length > 0 &&
        <div className="pw-poll-reveal" role="status">
          <strong>✓ Correct option{active.correctOptionIds.length > 1 ? "s" : ""}</strong>
          <span>{active.correctOptionIds.map(id => active.options.find(o => o.id === id)?.label || String(id)).join(", ")}</span>
        </div>}

      <div className={"pw-poll-timer" + (warning && !submitted ? " pw-poll-timer-urgent" : "")}>
        <div className="pw-poll-timer-ring" style={{"--pw-poll-progress": clock.progress + "%"} as CSSProperties} aria-hidden="true">
          <span>◷</span>
        </div>
        <div className="pw-poll-timer-copy">
          <span className="pw-poll-timer-label">{!started ? "Poll opens at" :
            submitted ? "Answer submitted" :
            duration === 0 ? "Voting unavailable" :
            remaining > 0 ? "Time left to answer" : "Voting closed"}</span>
          <strong className="pw-poll-timer-value">{!started ? timeLabel(active.startSeconds) :
            duration === 0 ? "—" : timeLabel(remaining)}</strong>
          <small>{submitted ? "Your choice is saved on this device." :
            !started ? "Seek to the poll timestamp to attempt." :
            duration === 0 ? "No valid voting duration was provided." :
            remaining > 0 ? "Countdown follows lecture playback, including pauses." :
            "This voting window has ended."}</small>
        </div>
        <div className="pw-poll-timer-track" aria-hidden="true"><span style={{width: clock.progress + "%"}} /></div>
      </div>
    </div>
    <div className="pw-poll-actions">
      <button type="button" className="pw-poll-seek" onClick={() => onSelect(null)}>
        {submitted ? "← Poll list" : "Skip poll"}
      </button>
      <button type="button" className="pw-poll-save"
        disabled={!voting || selected.length === 0}
        onClick={() => { if (voting && selected.length) onAnswer(active.id, selected, Math.round(elapsed)); }}>
        {submitted ? "✓ Submitted" : "Submit answer →"}
      </button>
    </div>
    <div className="pw-poll-bottom-note">
      <button type="button" onClick={() => onSeek(active.startSeconds)}>↶ Replay poll</button>
      <small>Practice only · No official PW submission · Local answers expire after 2 hours</small>
    </div>
  </div>;
}
