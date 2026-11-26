"use client";

import LiveReactions, {type LiveReactionOption} from "./LiveReactions";

/** Live Chat action row: separate from Recorded Comments and Poll controls. */
export default function LiveChatControls({
  onGoLive, onType, onRefresh, refreshing, emojis, counts, onReact
}:{
  onGoLive:()=>void;
  onType:()=>void;
  onRefresh:()=>void;
  refreshing:boolean;
  emojis:LiveReactionOption[];
  counts:Record<string,number>;
  onReact:(key:string,label:string)=>void;
}) {
  return <div className="live-chat-actions"
    aria-label="Live chat actions and local reaction preview">
    <button type="button" className="live-now-action"
      onClick={onGoLive} title="Jump to live edge and newest chat"
      aria-label="Go live and jump to newest live chat">
      <span className="pw-chat-live-dot" aria-hidden="true" /> LIVE
    </button>
    <button type="button" className="type-action" onClick={onType}>Type</button>
    <button type="button" className="live-chat-refresh-action"
      onClick={onRefresh} disabled={refreshing}
      title="Refresh live chat now" aria-label="Refresh live chat now">
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true">
        <path d="M20 7v5h-5" />
        <path d="M4.7 9A7.5 7.5 0 0 1 18 6.5L20 12" />
        <path d="M4 17v-5h5" />
        <path d="M19.3 15A7.5 7.5 0 0 1 6 17.5L4 12" />
      </svg>
      {refreshing ? "Refreshing…" : "Refresh"}
    </button>
    <LiveReactions emojis={emojis} counts={counts} onReact={onReact} />
  </div>;
}
