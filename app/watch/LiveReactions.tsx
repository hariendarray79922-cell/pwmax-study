"use client";

/** Live-only emoji controls. These are local previews, NOT provider writes. */
export type LiveReactionOption = {key:string;label:string};

export default function LiveReactions({
  emojis, counts, onReact
}:{
  emojis: LiveReactionOption[];
  counts:Record<string,number>;
  onReact:(key:string,label:string)=>void;
}) {
  return <>
    {emojis.filter(emoji=>emoji.label!=="Clear").slice(0,10).map(emoji=>(
      <button type="button" key={emoji.key}
        onClick={()=>onReact(emoji.key,emoji.label)}
        title="Quick reaction preview — local to this player"
        aria-label={"Local reaction preview "+emoji.label}>
        {emoji.label}
        {Number(counts[emoji.key] || 0)>0 && (
          <small style={{marginLeft:4,fontSize:9,opacity:.8}}>
            {counts[emoji.key]}
          </small>
        )}
      </button>
    ))}
    <button type="button" onClick={()=>onReact("TEXT:CLEAR","Clear")}
      title="Clear your local reactions" aria-label="Clear your local reactions">
      Clear
    </button>
  </>;
}
