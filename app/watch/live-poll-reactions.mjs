// PW live emoji options are fetched from our authenticated server-side
// /api/live-reactions proxy (upstream /client-emoji/{scheduleId}).
// Fallback labels are from the user's PW DevTools HAR on Oct 19 2026.
// Reacts locally only: the HAR did not include an authorized reaction-send API.
export const PW_LIVE_REACTION_FALLBACK = Object.freeze([
  ["UNICODE:U+1F4AF","💯"],["UNICODE:U+1F923","🤣"],
  ["UNICODE:U+1F9E1","🧡"],["TEXT:YES","Yes"],["TEXT:NO","No"],
  ["TEXT:CLEAR","Clear"],["UNICODE:U+1F525","🔥"],
  ["UNICODE:U+1F44D","👍"],["UNICODE:U+1F64F","🙏"],
  ["UNICODE:U+1F64C","🙌"]
].map(([key,label])=>({key,label})));

export function safeLiveReactionItems(source){
  if(!Array.isArray(source))return PW_LIVE_REACTION_FALLBACK.map(item => ({...item}));
  const seen=new Set(),out=[];
  for(const row of source.slice(0,18)){
    if(!row || typeof row.key!=="string" || typeof row.label!=="string")continue;
    const key=row.key.trim().slice(0,42),label=row.label.trim().slice(0,20);
    if(!key || !label || /[<>\u0000-\u001f]/.test(label) || seen.has(key))continue;
    seen.add(key);
    out.push({key,label});
  }
  return out.length ? out : PW_LIVE_REACTION_FALLBACK.map(item => ({...item}));
}

// Two consecutive *confirmed* empty PW responses are needed to clear the
// current poll; a failed/uncertain network request must not close it.
export function livePollMissDecision(previousMisses,checked,hasPoll){
  if(hasPoll)return {misses:0,clear:false};
  if(!checked)return {misses:previousMisses,clear:false};
  const misses=Math.min(2,Math.max(0,previousMisses)+1);
  return {misses,clear:misses>=2};
}
