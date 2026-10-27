"use client";

// This component is strictly for active live lessons. The original recorded
// poll implementation stays byte-for-byte identical in LecturePollPanel.tsx.
import { useEffect, useState } from "react";
import type { ComponentProps } from "react";
import { recordedPollHasAnswer, recordedPollWallClock } from "./lecture-poll-visibility.mjs";
import { pwLeaderboardRankBadgeUrl } from "./pw-badge-assets.mjs";
import { livePollOutcome } from "./live-poll-answer.mjs";
import type LecturePollPanel from "./LecturePollPanel";
import "./lecture-polls.css";

type Props = ComponentProps<typeof LecturePollPanel> & {
  livePollLoading?: boolean;
  livePollChecked?: boolean;
  livePollError?: string;
  onRefreshLivePoll?: () => void;
  liveLeaderboardLoading?: boolean;
  liveLeaderboardLoaded?: boolean;
  liveLeaderboardError?: string;
};

export default function LivePollPanel(props: Props) {
  const { polls, answers, pollStartedAt, liveRankings,
    livePollLoading = false, livePollChecked = false, livePollError = "",
    onRefreshLivePoll,
    liveLeaderboardLoading = false, liveLeaderboardLoaded = false,
    liveLeaderboardError = "", onLiveLeaderboard, onSkip,
    onAnswer, onAnswerInteger, onAnswerNumerical } = props;
  const [wallNow, setWallNow] = useState(() => Date.now());
  const [selected, setSelected] = useState<number[]>([]);
  const [integerInput, setIntegerInput] = useState("");
  useEffect(() => {
    const timer = window.setInterval(() => setWallNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const active = polls[0];
    setSelected(active ? answers[active.id]?.choices || [] : []);
    setIntegerInput(active ? answers[active.id]?.numericAnswer ?? "" : "");
  }, [polls[0]?.id, answers]);
    const poll = polls[0] || null;
    const saved = poll ? answers[poll.id] : null;
    const submitted = poll ? recordedPollHasAnswer(poll,saved) : false;
    const clock = poll ? recordedPollWallClock(poll,pollStartedAt[poll.id],wallNow) : null;
    const voting = Boolean(poll && clock?.open && !submitted && !poll.isResultGenerated);
    // Grade only a PW-published result. No invented correct answers.
    const outcome = livePollOutcome(poll,saved);
    const isPublished = poll?.isResultGenerated === true;
    const officialOptionIds = poll?.correctOptionIds || [];
    const hasOfficialAnswer = isPublished && (
      officialOptionIds.length > 0 || poll?.correctNumericAnswer != null);
    const numeric = poll?.type === "INTEGER" || poll?.type === "NUMERICAL";
    const validNumeric = poll?.type === "INTEGER" ? /^[+-]?\d{1,13}$/.test(integerInput.trim()) :
      /^[+-]?\d{1,13}(?:\.\d{1,6})?$/.test(integerInput.trim());
    return <div className="pw-poll-root pw-live-poll-root">
      <div className="pw-live-poll-title">Live Poll <span>● LIVE</span></div>
      {poll && (
        <p className="pw-live-poll-local-note" role="note">
          Answer is saved on this device only; it is not submitted to PW.
          <button type="button" onClick={onRefreshLivePoll} disabled={livePollLoading}>
            {livePollLoading ? "Checking…" : "Refresh"}
          </button>
        </p>
      )}
      {!poll ? <div className="pw-poll-empty">
        <strong>{livePollLoading ? "Checking for active poll…" :
          livePollError ? "Poll status unavailable" :
          livePollChecked ? "No active poll right now" : "Waiting for poll status"}</strong>
        <p>{livePollLoading ? "Checking the current class poll." :
          livePollError || (livePollChecked
            ? "When the teacher starts a poll, it will appear here automatically."
            : "Check the poll status to look for a live question.")}</p>
        <button type="button" className="pw-poll-see-leaderboard pw-live-poll-refresh"
          disabled={livePollLoading}
          aria-busy={livePollLoading}
          onClick={onRefreshLivePoll}>
          {livePollLoading ? "Checking poll…" :
            livePollError ? "Retry Poll" :
            livePollChecked ? "Refresh Poll" : "Check for Poll"}
        </button>
        <button type="button" className="pw-poll-see-leaderboard"
          disabled={liveLeaderboardLoading}
          aria-busy={liveLeaderboardLoading}
          onClick={onLiveLeaderboard}>
          {liveLeaderboardLoading ? "Loading leaderboard…" :
            liveLeaderboardLoaded ? "Refresh Leaderboard" : "See Leaderboard"}
        </button>
        {liveLeaderboardError && (
          <p className="pw-live-leaderboard-status" role="status">{liveLeaderboardError}</p>
        )}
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
          <span>{poll.isResultGenerated ? "0.0" :
            clock?.started ? Math.max(0,Number(clock.remaining)||0).toFixed(1) : "0.0"}</span>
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
        {submitted ? <p className={"pw-live-poll-saved pw-live-poll-outcome-" + outcome}>
          {outcome === "correct" ? "✓ Correct (local practice)" :
           outcome === "wrong" ? "✕ Incorrect (local practice)" :
           "✓ Saved on this device (not sent to PW)"}
        </p> :
          !voting && (clock?.ended || poll.isResultGenerated) ?
            <p className="pw-live-poll-saved">Time&apos;s up · No answer submitted</p> : null}
        {voting && <button type="button" className="pw-poll-save pw-live-submit"
          disabled={numeric?!validNumeric:!selected.length}
          onClick={()=>{
            if(numeric) {
              if(poll.type==="INTEGER")onAnswerInteger(poll.id,integerInput.trim(),Math.round(clock?.elapsed||0));
              else onAnswerNumerical(poll.id,integerInput.trim(),Math.round(clock?.elapsed||0));
            } else onAnswer(poll.id,selected,Math.round(clock?.elapsed||0));
          }}>Save {numeric ? "1" : poll.type === "MULTIPLE" ? (selected.length || 1) : "1"} locally</button>}
        {submitted && hasOfficialAnswer && outcome !== "voted" &&
          outcome !== "pending" && <div className={"pw-live-answer-feedback " +
            (outcome === "correct" ? "is-correct" : "is-wrong")} role="status">
          <strong>{outcome === "correct" ? "✓ Correct answer" : "✕ Incorrect answer"}</strong>
          <span>Official answer: {numeric ? poll.correctNumericAnswer :
            officialOptionIds.map(id => poll.options.find(o=>o.id===id)?.label || String(id)).join(", ")}</span>
        </div>}
        <button type="button" className="pw-poll-see-leaderboard"
          title="View class leaderboard even without answering"
          disabled={liveLeaderboardLoading}
          aria-busy={liveLeaderboardLoading}
          onClick={onLiveLeaderboard}>
          {liveLeaderboardLoading ? "Loading leaderboard…" :
            liveLeaderboardLoaded ? "Refresh Leaderboard" : "See Leaderboard"}
        </button>
        {liveLeaderboardError && (
          <p className="pw-live-leaderboard-status" role="status">{liveLeaderboardError}</p>
        )}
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
        {(liveRankings?.length||0)===0 && (
          <small className="pw-poll-muted">
            {liveLeaderboardLoading ? "Checking the official leaderboard…" :
              liveLeaderboardError || (liveLeaderboardLoaded
                ? "No official leaderboard is available yet."
                : "The official leaderboard may not be published yet.")}
          </small>
        )}
        <button type="button" className="pw-live-poll-close" onClick={onSkip}>Skip / Close</button>
      </div>}
    </div>;
}
