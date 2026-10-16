"use client";

import { useEffect, useMemo, useState } from "react";
import "./lecture-polls.css";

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
function matchingAnswers(choices: number[], expected: number[]) {
  if (choices.length !== expected.length) return false;
  const a = [...choices].sort((x,y) => x-y);
  const b = [...expected].sort((x,y) => x-y);
  return a.every((id,i) => id === b[i]);
}
function pollOutcome(p: LecturePoll, answer?: SavedPollAnswer) {
  if (!answer?.choices?.length) return "unanswered";
  if (!p.correctOptionIds?.length) return "pending";
  return matchingAnswers(answer.choices, p.correctOptionIds) ? "correct" : "wrong";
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
    const correct = submitted.filter(p => pollOutcome(p, answers[p.id]) === "correct").length;
    const pending = submitted.filter(p => pollOutcome(p, answers[p.id]) === "pending").length;
    const average = submitted.length ? Math.round(submitted.reduce((n,p) =>
      n + (answers[p.id]?.responseSeconds || 0), 0) / submitted.length) : 0;
    return { attempted:submitted.length, correct, pending, average,
      accuracy:percent(correct, submitted.length - pending) };
  }, [polls, answers]);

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
        <span className="pw-poll-summary-eyebrow">YOUR RESULT · THIS DEVICE</span>
        <div className="pw-poll-stats">
          <span><small>Attempted</small><b>{metrics.attempted}<em>/{polls.length}</em></b></span>
          <span><small>Correct</small><b className="pw-poll-green">{metrics.correct}</b></span>
          <span><small>Accuracy</small><b>{metrics.accuracy}%</b></span>
        </div>
        <div className="pw-poll-progress"><span style={{width: String(percent(metrics.attempted, polls.length)) + "%"}} /></div>
        <small className="pw-poll-summary-caption">{metrics.average}s avg response · Answers saved locally for 2 hours
          {metrics.pending ? " · " + metrics.pending + " awaiting answer data" : ""}
        </small>
      </div>
      {tab === "list" ? <div className="pw-poll-list">
        <div className="pw-poll-section-title"><strong>Recorded polls</strong><span>{polls.length} total</span></div>
        {loading ? <p className="pw-poll-muted">Loading recorded polls…</p> :
          polls.length === 0 ? <p className="pw-poll-muted">No recorded polls available.</p> :
          polls.map(p => {
            const outcome = pollOutcome(p, answers[p.id]);
            return <button key={p.id} type="button" className="pw-poll-list-row" onClick={() => openPoll(p)}
              aria-label={"Poll " + p.sequence + ", jump to " + timeLabel(p.startSeconds)}>
              <span className="pw-poll-chart" aria-hidden="true">▥</span>
              <span className="pw-poll-list-label">
                <b>Poll {p.sequence}</b>
                <small>{timeLabel(p.startSeconds)} · {Math.max(0,p.votingDurationSeconds || 0)}s window</small>
              </span>
              <span className={"pw-poll-chip pw-poll-chip-" + outcome}>
                {outcome === "correct" ? "✓ Correct" : outcome === "wrong" ? "✕ Wrong" :
                  outcome === "pending" ? "Saved" : "Not tried"}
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
  const started = currentTime >= active.startSeconds;
  const duration = Math.max(0, Number(active.votingDurationSeconds) || 0);
  const elapsed = Math.max(0, currentTime - active.startSeconds);
  const remaining = duration > 0 ? Math.max(0, Math.ceil(duration - elapsed)) : 0;
  const voting = duration > 0 && started && remaining > 0 && !submitted;
  const resultReady = active.resultSeconds !== null && currentTime >= active.resultSeconds;
  const outcome = pollOutcome(active, saved);
  const completed = duration > 0 ? Math.max(0, Math.min(100, 100 * elapsed / duration)) : 0;

  return <div className="pw-poll-root">
    <div className="pw-poll-detail-heading">
      <button type="button" onClick={() => onSelect(null)}>← Poll List</button>
      <span>Poll {active.sequence} of {polls.length}</span>
    </div>
    <div className="pw-poll-details pw-poll-scroll">
      <div className="pw-poll-prompt-top">
        <span className="pw-poll-type-label">{active.type === "MULTIPLE" ? "Multiple-choice" : "Single-choice"} poll</span>
        <span className={"pw-poll-chip pw-poll-chip-" + outcome}>
          {submitted ? outcome === "correct" ? "✓ Correct" : outcome === "wrong" ? "✕ Wrong" : "Saved" :
            voting ? "● Voting open" : remaining === 0 && started ? "Time ended" : "Upcoming"}
        </span>
      </div>
      <h3>Select the answer shown in the lecture</h3>
      <p className="pw-poll-intro">At {timeLabel(active.startSeconds)} · {duration > 0 ? String(duration) + 's voting window' : 'Voting duration unavailable'}</p>
      {submitted && <div className={"pw-poll-feedback pw-poll-feedback-" + outcome} role="status">
        <strong>{outcome === "correct" ? "✓ Correct answer!" : outcome === "wrong" ? "✕ Incorrect answer" : "Answer saved"}</strong>
        <span>You chose {saved.choices.map(id => active.options.find(o => o.id === id)?.label || String(id)).join(", ")} · {saved.responseSeconds}s response</span>
        <small>Saved locally for 2 hours · Answer cannot change before expiry.</small>
      </div>}
      <div className="pw-poll-options">
        {active.options.map(option => {
          const picked = submitted ? saved.choices.includes(option.id) : selected.includes(option.id);
          const right = Boolean(resultReady && active.correctOptionIds.includes(option.id)) ||
            Boolean(submitted && picked && outcome === "correct");
          const wrong = Boolean(submitted && picked && outcome === "wrong");
          const vote = active.votes.find(v => v.id === option.id);
          return <button key={option.id} type="button" disabled={!voting}
            aria-pressed={picked}
            className={"pw-poll-option" + (picked ? " pw-poll-option-picked" : "") +
              (right ? " pw-poll-option-right" : "") + (wrong ? " pw-poll-option-wrong" : "")}
            onClick={() => setSelected(last => active.type === "MULTIPLE" ?
              (last.includes(option.id) ? last.filter(x => x !== option.id) : [...last, option.id]) : [option.id])}>
            <span className="pw-poll-choice-indicator">{picked ? "●" : "○"}</span><span>{option.label}</span>
            {resultReady && vote && <small>{Math.round(vote.percentage)}%</small>}
          </button>;
        })}
      </div>
      {resultReady && active.correctOptionIds.length > 0 &&
        <div className="pw-poll-reveal">
          Correct: {active.correctOptionIds.map(id => active.options.find(o => o.id === id)?.label || String(id)).join(", ")}
        </div>}
      {!submitted && <div className="pw-poll-timer" aria-live="off">
        {!started ? <><strong>Opens at {timeLabel(active.startSeconds)}</strong><small>Replay this poll to start the video-synced countdown.</small></> :
          duration === 0 ? <><strong>Voting duration unavailable</strong><small>The provider did not include a valid timer for this poll.</small></> :
          remaining > 0 ? <><strong>⌛ {timeLabel(remaining)} remaining</strong><small>Timer follows video time and pauses when playback pauses.</small></> :
          <><strong>Voting closed</strong><small>Time ended without an answer.</small></>}
        <div className="pw-poll-timer-track"><span style={{width: String(completed)+"%"}} /></div>
      </div>}
    </div>
    <div className="pw-poll-actions">
      <button type="button" className="pw-poll-seek" onClick={() => onSeek(active.startSeconds)}>↶ Replay poll</button>
      <button type="button" className="pw-poll-save" disabled={!voting || selected.length === 0}
        onClick={() => { if(voting && selected.length) onAnswer(active.id,selected,Math.round(elapsed)); }}>
        {submitted ? "Answer saved" : "Submit answer"}
      </button>
    </div>
    <small className="pw-poll-disclaimer">PW MAX practice only · Not submitted to PW · Local answers expire after 2 hours</small>
  </div>;
}
