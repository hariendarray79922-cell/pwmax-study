"use client";

import { useEffect, useState } from "react";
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

type Props = {
  polls: LecturePoll[];
  currentTime: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onSeek: (seconds: number) => void;
  live: boolean;
  loading: boolean;
  answers: Record<string, number[]>;
  onAnswer: (pollId: string, selected: number[]) => void;
};

function timeLabel(sec: number) {
  const v = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = v % 60;
  return (h ? String(h).padStart(2, "0") + ":" : "") +
    String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

export default function LecturePollPanel(props: Props) {
  const {polls, currentTime, selectedId, onSelect, onSeek, live, loading, answers, onAnswer} = props;
  const active = polls.find(p => p.id === selectedId) || null;
  const [selected, setSelected] = useState<number[]>([]);
  useEffect(() => {
    setSelected(active ? (answers[active.id] || []) : []);
  }, [active?.id, answers]);

  const attempted = polls.filter(p => (answers[p.id] || []).length > 0).length;
  const correct = polls.filter(p =>
    (answers[p.id] || []).length > 0 && p.resultSeconds !== null && currentTime >= p.resultSeconds && p.correctOptionIds.length > 0 &&
    [...answers[p.id]].sort().join(",") === [...p.correctOptionIds].sort().join(",")
  ).length;

  if (live) return <div className="pw-poll-root">
    <div className="pw-poll-empty"><strong>▥ Live Polls</strong>
      <p>Live poll icon is ready. Realtime polls will be connected when the live event flow is provided.</p>
    </div>
  </div>;

  if (!active) return <div className="pw-poll-root">
    <div className="pw-poll-tabs"><span className="pw-poll-tab-active">Poll List</span><span>Leaderboard</span></div>
    <div className="pw-poll-summary"><em>Your Result</em>
      <div className="pw-poll-stats">
        <span><small>Attempted</small><b>{attempted}/{polls.length}</b></span>
        <span><small>Correct</small><b>{correct}</b></span>
        <span><small>Mode</small><b>Practice</b></span>
      </div>
    </div>
    <div className="pw-poll-list">
      {loading ? <p>Loading recorded polls…</p> :
        polls.length === 0 ? <p>No recorded polls available.</p> :
        polls.map(p => <button key={p.id} type="button" className="pw-poll-list-row" onClick={() => onSelect(p.id)}>
          <span className="pw-poll-chart">▥</span>
          <span className="pw-poll-list-label"><b>Poll {p.sequence}</b>
            <small>At {timeLabel(p.startSeconds)} · {(answers[p.id] || []).length ? "Answered" : "Not attempted"}</small>
          </span><span className="pw-poll-arrow">→</span>
        </button>)}
    </div>
  </div>;

  const submitted = (answers[active.id] || []).length > 0;
  const started = currentTime >= active.startSeconds;
  const remaining = Math.max(0, Math.ceil(active.startSeconds + active.votingDurationSeconds - currentTime));
  const voting = started && remaining > 0 && !submitted;
  const resultReady = active.resultSeconds !== null && currentTime >= active.resultSeconds;
  const selectedCorrect = submitted && active.correctOptionIds.length > 0 &&
    [...(answers[active.id] || [])].sort().join(",") === [...active.correctOptionIds].sort().join(",");

  return <div className="pw-poll-root">
    <div className="pw-poll-detail-heading">
      <button type="button" onClick={() => onSelect(null)}>← Poll List</button>
      <span>Poll {active.sequence} / {polls.length}</span>
    </div>
    <div className="pw-poll-details">
      <strong>{active.type === "MULTIPLE" ? "Multiple Choice Poll" : "Single Type Choice Poll"}</strong>
      <p>At {timeLabel(active.startSeconds)} · Answer the question shown in the lecture.</p>
      {active.options.map(option => {
        const picked = selected.includes(option.id);
        const right = resultReady && active.correctOptionIds.includes(option.id);
        const vote = active.votes.find(x => x.id === option.id);
        return <button key={option.id} type="button" disabled={!voting}
          className={"pw-poll-option" + (picked ? " pw-poll-option-picked" : "") + (right ? " pw-poll-option-right" : "")}
          onClick={() => setSelected(last => active.type === "MULTIPLE" ?
            (last.includes(option.id) ? last.filter(x => x !== option.id) : [...last, option.id]) : [option.id])}>
          <span>{picked ? "●" : "○"}</span><span>{option.label}</span>
          {resultReady && vote && <small>{Math.round(vote.percentage)}%</small>}
        </button>;
      })}
      {!started ? <p className="pw-poll-state">Poll starts at {timeLabel(active.startSeconds)}</p> :
        resultReady && submitted ? <p className="pw-poll-state">{selectedCorrect ? "✓ Correct answer" : "Your saved answer is shown above. Correct options are highlighted."}</p> :
        resultReady ? <p className="pw-poll-state">Recorded poll result is available above.</p> :
        submitted ? <p className="pw-poll-state">Answer saved locally. Waiting for the recorded result.</p> :
        remaining === 0 ? <p className="pw-poll-state">Voting ended. Results at {timeLabel(active.resultSeconds ?? active.startSeconds)}</p> :
        <div className="pw-poll-countdown">⌛ {timeLabel(remaining)}<small>Polling is about to end</small></div>}
    </div>
    <div className="pw-poll-actions">
      <button type="button" onClick={() => {onSeek(active.startSeconds);onSelect(null);}}>Go to poll time</button>
      <button type="button" className="pw-poll-save" disabled={!voting || selected.length === 0}
        onClick={() => onAnswer(active.id, selected)}>Save answer</button>
    </div>
    <small className="pw-poll-disclaimer">Practice answers are local to PW MAX, not submitted to PW.</small>
  </div>;
}
