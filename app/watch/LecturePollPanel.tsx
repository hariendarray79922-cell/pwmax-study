"use client";

import { useEffect, useMemo, useState } from "react";
import "./lecture-polls.css";
import { recordedPollWallClock, recordedPollOutcome, recordedPollLeaderboardEligible, recordedPollRankingEligible, recordedPollHasAnswer, recordedPollRevealReady, recordedPollOpenIntent } from "./lecture-poll-visibility.mjs";
import { pwLeaderboardRankBadgeUrl } from "./pw-badge-assets.mjs";

export type LecturePoll = {
  id: string;
  sequence: number;
  type: "SINGLE" | "MULTIPLE" | "INTEGER" | "NUMERICAL" | "THUMBS";
  startSeconds: number;
  votingDurationSeconds: number;
  resultSeconds: number | null;
  stopSeconds: number | null;
  options: Array<{id:number; label:string}>;
  correctOptionIds: number[];
  correctNumericAnswer?: string | null;
  correctVoteSummary?: { percentage: number | null; voteCount: number | null } | null;
  leaderboard?: Array<{rank:number; name:string; points:number|null; timeTakenMs:number|null}>;
  votes: Array<{id:number; percentage:number}>;
  isResultGenerated?: boolean;
};

export type SavedPollAnswer = {
  choices: number[];
  numericAnswer?: string;
  responseSeconds: number;
  expiresAt: number;
};

type Props = {
  polls: LecturePoll[];
  currentTime: number;
  pollStartedAt: Record<string, number>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onSeek: (seconds: number) => void;
  onSkip: () => void;
  live: boolean;
  liveRankings?: Array<{rank:number; name:string; timeTakenMs:number|null}>;
  liveReactions?: Array<{key:string; label:string}>;
  onLiveReaction?: (key:string,label:string) => void;
  onLiveLeaderboard?: () => void;
  loading: boolean;
  error?: string;
  diagnostics?: {
    vpdStartEvents?:number; parsedPolls?:number; ignoredStarts?:number;
    unmatchedResults?:number; vpdResultEvents?:number; rankedPolls?:number;
  } | null;
  answers: Record<string, SavedPollAnswer>;
  onAnswer: (pollId: string, selected: number[], responseSeconds: number) => void;
  onAnswerInteger: (pollId: string, answer: string, responseSeconds: number) => void;
  onAnswerNumerical: (pollId: string, answer: string, responseSeconds: number) => void;
};

function timeLabel(sec: number) {
  const v = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = v % 60;
  return String(h).padStart(2, "0") + ":" +
    String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}
function countdownLabel(sec: number) {
  const v = Math.max(0, Math.ceil(Number(sec) || 0));
  return String(Math.floor(v / 60)).padStart(2, "0") + ":" +
    String(v % 60).padStart(2, "0");
}
function percent(num: number, total: number) {
  return total ? Math.round(100 * num / total) : 0;
}

export default function LecturePollPanel(props: Props) {
  const { polls, currentTime, pollStartedAt, selectedId, onSelect, onSeek, onSkip, live, liveRankings, liveReactions, onLiveReaction, onLiveLeaderboard, loading, error, answers, onAnswer, onAnswerInteger, onAnswerNumerical } = props;
  const [wallNow, setWallNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setWallNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const [tab, setTab] = useState<"list" | "leaderboard">("list");
  const [leaderboardPollId, setLeaderboardPollId] = useState<string | null>(null);
  const active = polls.find(p => p.id === selectedId) || null;
  const attemptedPolls = polls.filter(p => recordedPollHasAnswer(p, answers[p.id]));
  const eligiblePolls = attemptedPolls.filter(p =>
    recordedPollLeaderboardEligible(p, answers[p.id], currentTime));
  // Historical provider ranks are already in the recorded VPD.
  // Local submission unlocks ONLY ranks immediately; correct answer and vote
  // percentages still wait for the provider's playback reveal event.
  const rankedPolls = attemptedPolls.filter(p =>
    recordedPollRankingEligible(p, answers[p.id]));
  // A saved submission unlocks the tab, even if this particular VPD omits
  // official ranks. No student names/ranks are fabricated in that case.
  const canShowLeaderboard = attemptedPolls.length > 0;
  // PW always shows the Leaderboard tab, but ranks are private until the
  // learner submits at least one valid answer in this session.
  const visibleTab = tab;
  // A previous lecture's selected poll ID must not filter away rankings
  // for a new lecture or another viewer's current answered poll.
  const visibleLeaderboardPollId = leaderboardPollId && attemptedPolls.some(p =>
    p.id === leaderboardPollId) ? leaderboardPollId : null;
  const displayedRankedPoll = visibleLeaderboardPollId
    ? (rankedPolls.find(p => p.id === visibleLeaderboardPollId) || null)
    : (rankedPolls[rankedPolls.length - 1] || null);
  const [selected, setSelected] = useState<number[]>([]);
  const [integerInput, setIntegerInput] = useState("");
  useEffect(() => {
    setSelected(active ? (answers[active.id]?.choices || []) : []);
    setIntegerInput(active ? (answers[active.id]?.numericAnswer ?? "") : "");
  }, [active?.id, answers]);

  const metrics = useMemo(() => {
    const submitted = polls.filter(p => recordedPollHasAnswer(p, answers[p.id]));
    const correct = submitted.filter(p => recordedPollOutcome(p, answers[p.id], currentTime) === "correct").length;
    const pending = submitted.filter(p => recordedPollOutcome(p, answers[p.id], currentTime) === "pending").length;
    const graded = submitted.filter(p => ["correct", "wrong"].includes(recordedPollOutcome(p, answers[p.id], currentTime))).length;
    const average = submitted.length ? Math.round(submitted.reduce((n,p) =>
      n + (answers[p.id]?.responseSeconds || 0), 0) / submitted.length) : 0;
    return { attempted:submitted.length, correct, pending, average,
      graded,
      accuracy:percent(correct, graded) };
  }, [polls, answers, currentTime]);

  const openPoll = (p: LecturePoll) => {
    setLeaderboardPollId(null);
    setTab("list");
    // Previously answered: replay at the poll timestamp, but never
    // reopen the poll form or an overlay. Keep the answer immutable.
    if (recordedPollOpenIntent(p, answers[p.id]) === "seek-only") {
      onSelect(null);
      onSeek(p.startSeconds);
      onSkip();
      return;
    }
    // Skipped unanswered polls can reopen, without restarting their timer.
    onSeek(p.startSeconds);
    onSelect(p.id);
  };

  if (live) {
    const poll = polls[0] || null;
    const saved = poll ? answers[poll.id] : null;
    const submitted = poll ? recordedPollHasAnswer(poll,saved) : false;
    const clock = poll ? recordedPollWallClock(poll,pollStartedAt[poll.id],wallNow) : null;
    const voting = Boolean(poll && clock?.open && !submitted);
    // Live result feedback is only calculated when PW publishes the answer.
    // A 00:00 timer by itself does not reveal correctness or close the poll.
    const isPublished = poll?.isResultGenerated === true;
    const officialOptionIds = poll?.correctOptionIds || [];
    const hasOfficialAnswer = isPublished && (
      officialOptionIds.length > 0 || poll?.correctNumericAnswer != null);
    const isCorrect = hasOfficialAnswer && submitted ? (
      poll?.type === "INTEGER" || poll?.type === "NUMERICAL"
        ? Number(saved?.numericAnswer) === Number(poll?.correctNumericAnswer)
        : (saved?.choices?.length === officialOptionIds.length &&
          saved?.choices?.every(id => officialOptionIds.includes(id)) === true)
    ) : null;
    const numeric = poll?.type === "INTEGER" || poll?.type === "NUMERICAL";
    const validNumeric = poll?.type === "INTEGER" ? /^[+-]?\d{1,13}$/.test(integerInput.trim()) :
      /^[+-]?\d{1,13}(?:\.\d{1,6})?$/.test(integerInput.trim());
    return <div className="pw-poll-root pw-live-poll-root">
      <div className="pw-live-poll-title">Live Poll <span>● LIVE</span></div>
      {!poll ? <div className="pw-poll-empty"><strong>No active poll</strong>
        <p>When the teacher starts a poll, it will open here automatically.</p>
        <button type="button" className="pw-poll-see-leaderboard"
          onClick={onLiveLeaderboard}>See Leaderboard</button>
        {(liveRankings?.length||0)>0 && <div className="pw-live-ranks"
          aria-label="Official live class leaderboard">
          <h4>Class Leaderboard</h4>
          {liveRankings?.map(row=><div key={row.rank} className="pw-live-rank">
            <span className={"pw-live-rank-badge"+(row.rank<=3?" top":"")}>
              {row.rank === 1 ? "🥇" : row.rank === 2 ? "🥈" : row.rank === 3 ? "🥉" : row.rank}
            </span>
            <strong>{row.name}</strong>
            <span>{row.timeTakenMs===null ? "—" : (row.timeTakenMs/1000).toFixed(2)+"s"}</span>
          </div>)}
        </div>}
      </div> :
      <div className="pw-live-poll-content">
        <div className="pw-live-poll-countdown">
          <b>Poll {poll.sequence} · {poll.type}</b>
          <span>{clock?.started ? countdownLabel(clock?.remaining ?? 0) : "Waiting…"}</span>
        </div>
        {numeric ? <label className="pw-live-poll-number">
          Your answer
          <input type="text" inputMode={poll.type==="INTEGER"?"numeric":"decimal"}
            placeholder="Enter your answer" value={integerInput} maxLength={20}
            disabled={!voting} onChange={e=>setIntegerInput(e.target.value)} />
        </label> : <div className="pw-live-poll-options" role="group" aria-label="Live poll choices">
          {poll.options.map((option,index)=><button key={option.id} type="button"
            disabled={!voting} aria-pressed={selected.includes(option.id)}
            className={selected.includes(option.id)?"is-selected":""}
            onClick={()=>setSelected(last=>poll.type==="MULTIPLE"?
              (last.includes(option.id)?last.filter(x=>x!==option.id):[...last,option.id]):[option.id])}>
            <span className="pw-poll-reference-checkbox">{selected.includes(option.id)?"✓":""}</span>
            <span className="pw-live-option-letter" aria-hidden="true">{poll.type === "THUMBS" ?
              (index === 0 ? "👍" : "👎") : String.fromCharCode(65+index)}</span>
            {option.label}
          </button>)}
        </div>}
        {submitted ? <p className="pw-live-poll-saved">👍 Answer saved on this device (not sent to PW)</p> :
          !voting && clock?.ended ? <p className="pw-live-poll-saved">Time&apos;s up · No answer submitted</p> : null}
        {voting && <button type="button" className="pw-poll-save pw-live-submit"
          disabled={numeric?!validNumeric:!selected.length}
          onClick={()=>{
            if(numeric) {
              if(poll.type==="INTEGER")onAnswerInteger(poll.id,integerInput.trim(),Math.round(clock?.elapsed||0));
              else onAnswerNumerical(poll.id,integerInput.trim(),Math.round(clock?.elapsed||0));
            } else onAnswer(poll.id,selected,Math.round(clock?.elapsed||0));
          }}>Submit Answer</button>}
        {submitted && hasOfficialAnswer && <div className={"pw-live-answer-feedback " +
            (isCorrect ? "is-correct" : "is-wrong")} role="status">
          <strong>{isCorrect ? "✓ Correct answer" : "✕ Incorrect answer"}</strong>
          <span>Official answer: {numeric ? poll.correctNumericAnswer :
            officialOptionIds.map(id => poll.options.find(o=>o.id===id)?.label || String(id)).join(", ")}</span>
        </div>}
        <button type="button" className="pw-poll-see-leaderboard"
          title="View class leaderboard even without answering"
          onClick={onLiveLeaderboard}>See Leaderboard</button>
        {(liveRankings?.length||0)>0 && <div className="pw-live-ranks">
          <h4>Leaderboard</h4>
          {(liveRankings||[]).map(row=><div key={row.rank} className="pw-live-rank">
            <span className={"pw-live-rank-badge"+(row.rank<=3?" top":"")} aria-label={"Rank "+row.rank}>
              {row.rank === 1 ? "🥇" : row.rank === 2 ? "🥈" : row.rank === 3 ? "🥉" : row.rank}
              {pwLeaderboardRankBadgeUrl(row.rank) && (
                <img className="pw-official-rank-image" src={pwLeaderboardRankBadgeUrl(row.rank)}
                  alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                  onError={event => { event.currentTarget.style.display = "none"; }} />
              )}
            </span>
            <strong>{row.name}</strong>
            <span>{row.timeTakenMs===null?"—":(row.timeTakenMs/1000).toFixed(2)+"s"}</span>
          </div>)}
          <small>PW provider rankings · Local practice submissions are not included.</small>
        </div>}
        {(liveRankings?.length||0)===0 && <small className="pw-poll-muted">
          The official leaderboard may not be published yet.
        </small>}
        {(liveReactions?.length||0)>0 && (
          <div className="pw-live-poll-reactions" role="group" aria-label="Live reaction preview">
            {liveReactions?.map(emoji => <button type="button" key={emoji.key}
              aria-label={emoji.label === "Clear" ? "Clear local reactions" : "Local reaction " + emoji.label}
              title={emoji.label === "Clear" ? "Clear local reactions" : "Reaction preview (not sent to PW)"}
              onClick={() => onLiveReaction?.(emoji.key,emoji.label)}>{emoji.label}</button>)}
          </div>
        )}
        <button type="button" className="pw-live-poll-close" onClick={onSkip}>Close</button>
      </div>}
    </div>;
  }

  if (!active) return <div className="pw-poll-root">
    <div className="pw-poll-tabs" role="tablist" aria-label="Poll sections">
      <button type="button" role="tab" aria-selected={visibleTab === "list"} className={visibleTab === "list" ? "pw-poll-tab-active" : ""} onClick={() => setTab("list")}>Poll List</button>
      <button type="button" role="tab" aria-selected={visibleTab === "leaderboard"} className={visibleTab === "leaderboard" ? "pw-poll-tab-active" : ""} onClick={() => { setLeaderboardPollId(null); setTab("leaderboard"); }}>Leaderboard</button>
    </div>
    <div className="pw-poll-scroll" role="tabpanel">
      {error && <div className="pw-poll-load-error" role="alert">{error}</div>}
      <div className="pw-poll-overview" aria-label="Your Result">
        <span className="pw-poll-overview-pill">Your Result</span>
        <div className="pw-poll-overview-stats">
          <div><span>Attempted</span><strong>{metrics.attempted}<small>/{polls.length}</small></strong></div>
          <div><span>Correct</span><strong>{metrics.correct}</strong></div>
          <div><span>Avg. Time</span><strong>{metrics.attempted ? metrics.average + "s" : "—"}</strong></div>
        </div>
      </div>
      {visibleTab === "list" ? <div className="pw-poll-list">
        {loading ? <p className="pw-poll-muted" role="status">Loading recorded polls…</p> :
          polls.length === 0 ? <p className="pw-poll-muted">No recorded polls available.</p> :
          polls.map(p => {
            const outcome = recordedPollOutcome(p, answers[p.id], currentTime);
            const isAnswered = recordedPollHasAnswer(p, answers[p.id]);
            const revealReady = recordedPollLeaderboardEligible(p, answers[p.id], currentTime);
            return <button key={p.id} type="button" className="pw-poll-list-row" onClick={() => openPoll(p)}
              aria-label={"Poll " + p.sequence + ", jump to " + timeLabel(p.startSeconds)}>
              <span className="pw-poll-chart" aria-hidden="true"><span /><span /><span /></span>
              <span className="pw-poll-list-label">
                <b>Poll {p.sequence}</b>
                <span className="pw-poll-list-meta">
                  <span>{timeLabel(p.startSeconds)}</span>
                  {isAnswered && <span className={"pw-poll-list-status " + (
                    revealReady && outcome === "correct" ? "is-right" :
                    revealReady && outcome === "wrong" ? "is-wrong" : "is-saved"
                  )}>
                    {revealReady && outcome === "correct" ? "Correct" :
                     revealReady && outcome === "wrong" ? "Incorrect" : "Answered"}
                  </span>}
                </span>
              </span>
              <span className="pw-poll-arrow" aria-hidden="true">→</span>
            </button>;
          })}
      </div> : <div className="pw-poll-leaderboard pw-poll-pw-leaderboard" aria-label="Recorded poll leaderboard">
        {!canShowLeaderboard ? (
          <p className="pw-poll-locked-note" role="status">
            Answer a poll to view the leaderboard.
          </p>
        ) : displayedRankedPoll ? <>
          <p className="pw-poll-leaderboard-source">PW Leaderboard</p>
          <ol className="pw-poll-pw-ranks" aria-label={"Top rankings for poll " + displayedRankedPoll.sequence}>
            {(displayedRankedPoll.leaderboard || []).map(row =>
              <li key={row.rank} className="pw-poll-pw-rank-row">
                <span className={"pw-poll-pw-rank-icon" + (row.rank <= 3 ? " is-medal" : "")}
                  aria-label={"Rank " + row.rank}>
                  {row.rank === 1 ? "🥇" : row.rank === 2 ? "🥈" :
                    row.rank === 3 ? "🥉" : row.rank}
                  {pwLeaderboardRankBadgeUrl(row.rank) && (
                    <img className="pw-official-rank-image" src={pwLeaderboardRankBadgeUrl(row.rank)}
                      alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                      onError={event => { event.currentTarget.style.display = "none"; }} />
                  )}
                </span>
                <span className="pw-poll-pw-rank-name">{row.name}</span>
                <strong className="pw-poll-pw-rank-time">{row.timeTakenMs === null ? "—" :
                  (row.timeTakenMs / 1000).toFixed(2) + "s"}</strong>
              </li>
            )}
          </ol>
        </> : <p className="pw-poll-muted pw-poll-empty-leaderboard">
          No recorded leaderboard available for this submitted poll.
        </p>}
      </div>}
    </div>
  </div>;


  const saved = answers[active.id];
  const submitted = recordedPollHasAnswer(active, saved);
  const clock = recordedPollWallClock(active, pollStartedAt[active.id], wallNow);
  const { started, duration, remaining, elapsed } = clock;
  const voting = clock.open && !submitted;
  const outcome = recordedPollOutcome(active, saved, currentTime);
  const warning = voting && remaining <= 10;
  // Submitted historical ranks can be shown immediately; no answer -> no ranks.
  // Reveal correct options ONLY when playback reaches the upstream result
  // timestamp. Timer expiry or submission alone must not leak answers.
  const showPollLeaderboard = recordedPollLeaderboardEligible(active, saved, currentTime);
  // Let submitted users navigate to the leaderboard even when the upstream
  // VPD has no ranks; show an explicit provider-data empty state there.
  const canOpenLeaderboard = submitted;
  const numericType = active.type === "INTEGER" || active.type === "NUMERICAL";
  const typeLabel = active.type === "INTEGER" ? "Integer Type Poll" :
    active.type === "NUMERICAL" ? "Numerical Type Poll" :
    active.type === "THUMBS" ? "Thumbs Up / Down Vote" :
    active.type === "MULTIPLE" ? "Multiple Type Choice Poll" : "Single Type Choice Poll";
  const validInteger = /^[+-]?\d{1,13}$/.test(integerInput.trim()) &&
    Number.isSafeInteger(Number(integerInput.trim()));
  const validNumerical = /^[+-]?\d{1,13}(?:\.\d{1,6})?$/.test(integerInput.trim()) &&
    Number.isFinite(Number(integerInput.trim()));
  const validNumericInput = active.type === "INTEGER" ? validInteger : validNumerical;

  return <div className="pw-poll-root pw-poll-root-detail pw-poll-reference-layout">
    <div className="pw-poll-active-heading">
      <strong>{typeLabel}</strong>
      {submitted && <span className="pw-poll-submitted-note">✓ Saved</span>}
    </div>
    <div className="pw-poll-active-body pw-poll-scroll">

      {showPollLeaderboard ? <div className="pw-poll-result-screen" role="region" aria-label="Submitted poll results">
        <div className="pw-poll-result-banner">
          <span>{active.type === "THUMBS" ? "Thanks for your feedback vote!" : "Your recorded practice result"}</span>
          <span className="pw-poll-result-rate">{active.type === "THUMBS" ? "Voted" : "Result"}</span>
        </div>
        <strong className="pw-poll-result-title">{typeLabel}</strong>
        {numericType ? <div className="pw-poll-integer-result">
          <span>Your Answer</span>
          <strong>{saved.numericAnswer ?? "—"}</strong>
          <span>{active.correctNumericAnswer !== null && active.correctNumericAnswer !== undefined ?
            "Correct Answer" : "Correct answer unavailable"}</span>
          {active.correctNumericAnswer !== null && active.correctNumericAnswer !== undefined &&
            <strong className="pw-poll-integer-correct">{active.correctNumericAnswer}</strong>}
          {active.correctVoteSummary?.percentage != null && <div className="pw-poll-numeric-vote-summary">
            <b>{active.correctVoteSummary.percentage.toFixed(2)}%</b>
            <span>of recorded votes selected the correct answer</span>
          </div>}
          {active.correctVoteSummary?.voteCount != null &&
            <small>{active.correctVoteSummary.voteCount.toLocaleString()} recorded votes for the correct answer</small>}
          {!active.correctVoteSummary && <small>Vote summary not provided for this numeric poll.</small>}
        </div> : <div className="pw-poll-result-options">
          {active.options.map((option, index) => {
            const letter = String.fromCharCode(65 + index);
            const picked = saved.choices.includes(option.id);
            const right = active.type !== "THUMBS" && active.correctOptionIds.includes(option.id);
            const vote = active.votes.find(v => v.id === option.id);
            const pct = Math.max(0, Math.min(100, Number(vote?.percentage) || 0));
            return <div key={option.id}
              className={"pw-poll-result-option" + (right ? " is-correct" : "") +
                (active.type !== "THUMBS" && picked && !right ? " is-wrong" : "")}>
              <span className="pw-poll-result-fill" style={{width: pct + "%"}} aria-hidden="true" />
              <span className="pw-poll-result-option-content">
                <span className="pw-poll-reference-checkbox" aria-hidden="true">{picked ? "✓" : ""}</span>
                <span className="pw-poll-reference-label">{active.type === "THUMBS" ?
                  (index === 0 ? "👍 " : "👎 ") + (option.label || letter) : (option.label || letter)}</span>
                <b>{vote ? Math.round(pct) + "%" : "—"}</b>
              </span>
            </div>;
          })}
        </div>}
        {!numericType && active.correctOptionIds.length > 0 && <div className="pw-poll-result-answer">
          <strong>Correct Answer is {active.correctOptionIds.map(id =>
            String.fromCharCode(65 + Math.max(0, active.options.findIndex(o => o.id === id)))).join(", ")}</strong>
        </div>}
        <div className={"pw-poll-result-feedback pw-poll-result-feedback-" + outcome}>
          <strong>{outcome === "voted" ? "✓ Vote recorded for practice" :
            outcome === "correct" ? "✓ Correct answer" :
            outcome === "wrong" ? "Incorrect answer" : "Answer saved"}</strong>
        </div>
        {canOpenLeaderboard ? <button type="button" className="pw-poll-see-leaderboard"
          onClick={() => { setLeaderboardPollId(active.id); setTab("leaderboard"); onSelect(null); }}>
          See Leaderboard
        </button> : null}
      </div> : <>
        {active.type === "THUMBS" ? <div className="pw-poll-thumbs-entry" role="group" aria-label="Thumbs up or thumbs down feedback">
          <p>How was this part of the lecture?</p>
          <div className="pw-poll-thumbs-choices">
            {active.options.map((option, index) => {
              const clean = option.label.replace(/[\s_-]/g, "").toLowerCase();
              const isUp = /^(?:👍|thumbsup|upvote|up|like)/u.test(clean) ||
                (!/^(?:👎|thumbsdown|downvote|down|dislike)/u.test(clean) && index === 0);
              return <button key={option.id} type="button" disabled={!voting}
                aria-pressed={selected.includes(option.id)}
                className={"pw-poll-thumb-choice" + (selected.includes(option.id) ? " is-selected" : "")}
                onClick={() => setSelected([option.id])}>
                <span aria-hidden="true">{isUp ? "👍" : "👎"}</span>
                <strong>{option.label}</strong>
              </button>;
            })}
          </div>
        </div> : numericType ? <div className="pw-poll-integer-entry">
          <label htmlFor={"poll-integer-" + active.id}>Your Answer</label>
          <input id={"poll-integer-" + active.id} type="text"
            inputMode={active.type === "INTEGER" ? "numeric" : "decimal"}
            autoComplete="off" pattern={active.type === "INTEGER" ? "[+-]?[0-9]+" : "[+-]?[0-9]+([.][0-9]+)?"} maxLength={20}
            placeholder={active.type === "INTEGER" ? "Enter integer answer" : "Enter numerical answer"} value={integerInput}
            disabled={!voting} onChange={e => setIntegerInput(e.target.value)}
            aria-label={active.type === "INTEGER" ? "Integer answer" : "Numerical answer"} />
        </div> : <div className="pw-poll-active-options" data-poll-type={active.type === "MULTIPLE" ? "multiple" : "single"}
          role="group" aria-label={active.type === "MULTIPLE" ? "Select all correct answers" : "Select one correct answer"}>
          {active.options.map((option, index) => {
            const picked = submitted ? saved.choices.includes(option.id) : selected.includes(option.id);
            const letter = String.fromCharCode(65 + index);
            return <button key={option.id} type="button" disabled={!voting}
              aria-pressed={picked}
              aria-label={"Option " + letter + ": " + (option.label || letter)}
              className={"pw-poll-reference-option" + (picked ? " is-selected" : "")}
              onClick={() => setSelected(last => active.type === "MULTIPLE" ?
                (last.includes(option.id) ? last.filter(id => id !== option.id) : [...last, option.id]) : [option.id])}>
              <span className="pw-poll-reference-checkbox" aria-hidden="true">{picked ? "✓" : ""}</span>
              <span className="pw-poll-reference-label">{option.label || letter}</span>
            </button>;
          })}
        </div>}
        {clock.ended && !submitted && <div className="pw-poll-timeout-answer" role="status">
          <strong>Time's up</strong>
          {recordedPollRevealReady(active, currentTime) && (
            numericType && active.correctNumericAnswer !== null && active.correctNumericAnswer !== undefined
              ? <span>Correct Answer: {active.correctNumericAnswer}</span>
              : active.type !== "THUMBS" && active.correctOptionIds.length ?
                <span>Correct Answer: {active.correctOptionIds.map(id =>
                  active.options.find(option => option.id === id)?.label || String(id)).join(", ")}</span>
              : <span>Poll closed</span>
          )}
        </div>}
        {submitted && <div className="pw-poll-feedback pw-poll-feedback-pending" role="status">
          <strong>✓ Answer saved on this device</strong>
          <span>Selected: {numericType ? saved.numericAnswer :
            saved.choices.map(id => active.options.find(o => o.id === id)?.label || String(id)).join(", ")}</span>
        </div>}
        {canOpenLeaderboard && <button type="button" className="pw-poll-see-leaderboard"
          onClick={() => { setLeaderboardPollId(active.id); setTab("leaderboard"); onSelect(null); }}>
          See Leaderboard
        </button>}
        <div className={"pw-poll-reference-clock" + (warning ? " is-urgent" : "")}
          role="status" aria-live="off">
          <div className="pw-poll-reference-time">
            <span aria-hidden="true" className="pw-poll-hourglass">⌛</span>
            <strong>{!started ? timeLabel(active.startSeconds) :
              duration > 0 ? countdownLabel(remaining) : "—"}</strong>
          </div>
          <span className="pw-poll-reference-status">{!started ? "Polling not started" :
            duration === 0 ? "Polling unavailable" :
            submitted ? "Answer submitted" :
            remaining > 0 ? "Polling started" : "Polling ended"}</span>
        </div>
      </>}
    </div>
    <div className="pw-poll-reference-footer">
      {!showPollLeaderboard && <div className="pw-poll-actions">
        <button type="button" className="pw-poll-seek" onClick={onSkip}>Skip / Close</button>
        <button type="button" className="pw-poll-save"
          disabled={!voting || (numericType ? !validNumericInput : selected.length === 0)}
          onClick={() => {
            if (!voting) return;
            if (active.type === "INTEGER" && validInteger) onAnswerInteger(active.id, integerInput.trim(), Math.round(elapsed));
            else if (active.type === "NUMERICAL" && validNumerical) onAnswerNumerical(active.id, integerInput.trim(), Math.round(elapsed));
            else if (!numericType && selected.length) onAnswer(active.id, selected, Math.round(elapsed));
          }}>
          {submitted ? "Answer Submitted" : "Submit Answer"}
        </button>
      </div>}
      <div className="pw-poll-reference-small-print">
        <button type="button" onClick={() => onSelect(null)}>Poll List</button>
        <button type="button" onClick={() => { onSeek(active.startSeconds); onSkip(); }}>Resume Video</button>
      </div>
    </div>
  </div>;
}
