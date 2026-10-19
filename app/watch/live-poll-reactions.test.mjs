import test from "node:test";
import assert from "node:assert/strict";
import {PW_LIVE_REACTION_FALLBACK,safeLiveReactionItems,livePollMissDecision} from "./live-poll-reactions.mjs";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const poll=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");

test("HAR contains exactly these 10 provider reaction choices in the same order",()=>{
  assert.deepEqual(PW_LIVE_REACTION_FALLBACK.map(x=>x.label),
    ["💯","🤣","🧡","Yes","No","Clear","🔥","👍","🙏","🙌"]);
});
test("invalid/doubled emoji catalog falls back or deduplicates without markup",()=>{
  const rows=[{key:"TEXT:YES",label:"Yes"},{key:"TEXT:YES",label:"Yes"},
    {key:"malice",label:"<script>"},{key:"UNICODE:U+1F525",label:"🔥"}];
  assert.deepEqual(safeLiveReactionItems(rows),[
    {key:"TEXT:YES",label:"Yes"},{key:"UNICODE:U+1F525",label:"🔥"}
  ]);
  assert.equal(safeLiveReactionItems([]).length,10);
  assert.equal(safeLiveReactionItems(null).length,10);
});
test("fallback is a mutable copy for React state, frozen original stays untouched",()=>{
  const fromNull=safeLiveReactionItems(null);
  const fromEmpty=safeLiveReactionItems([]);
  assert.notStrictEqual(fromNull,PW_LIVE_REACTION_FALLBACK);
  assert.notStrictEqual(fromEmpty,PW_LIVE_REACTION_FALLBACK);
  assert.notStrictEqual(fromNull,fromEmpty);
  fromNull.push({key:"TEXT:TEST",label:"Test"});
  assert.equal(fromNull.length,11);
  assert.equal(fromEmpty.length,10);
  assert.equal(PW_LIVE_REACTION_FALLBACK.length,10);
  assert.ok(Object.isFrozen(PW_LIVE_REACTION_FALLBACK));
});
test("no active poll requires two confirmed empty upstream responses",()=>{
  assert.deepEqual(livePollMissDecision(0,true,false),{misses:1,clear:false});
  assert.deepEqual(livePollMissDecision(1,true,false),{misses:2,clear:true});
  assert.deepEqual(livePollMissDecision(1,false,false),{misses:1,clear:false});
  assert.deepEqual(livePollMissDecision(1,true,true),{misses:0,clear:false});
});
test("live Poll GET and WS propagate checked availability and clear stale UI only after confirmation",()=>{
  assert.match(watch,/applyLivePoll = useCallback\(\(source: any, checked = false\)/);
  assert.match(watch,/livePollMissDecision\(livePollEmptyCountRef\.current, checked, false\)/);
  assert.match(watch,/if \(next\.clear\) \{[\s\S]*?setLecturePolls\(prev => prev\.length \? \[\] : prev\)/);
  assert.match(watch,/applyLivePoll\(data\.poll,data\.checked===true\)/);
  assert.match(watch,/applyLivePoll\(message\.poll,message\.checked===true\)/);
  assert.match(watch,/autoOpenedPollsRef\.current\.add\(poll\.id\)/);
});
test("reaction catalog comes from authenticated schedule scoped proxy, no browser PW tokens",()=>{
  assert.match(watch,/fetch\("\/api\/live-reactions\?" \+ q\.toString\(\)/);
  assert.match(watch,/batchId:params\.parentId,scheduleId:params\.childId/);
  assert.match(watch,/credentials:"include",cache:"no-store",signal:controller\.signal/);
  assert.match(watch,/setLiveEmojiOptions\(safeLiveReactionItems\(data\.emojis\)\)/);
  assert.doesNotMatch(watch,/fetch\("https:\/\/api\.penpencil\.co\/client-emoji/);
});
test("real schedule choices render in Live Chat and Live Poll, with floating emoji over video",()=>{
  assert.match(watch,/liveEmojiOptions\.map\(emoji => \(/);
  assert.match(watch,/onClick=\{\(\) => sendLocalReaction\(emoji\.key,emoji\.label\)\}/);
  assert.match(watch,/liveReactions=\{chatLiveMode \? liveEmojiOptions : \[\]\}/);
  assert.match(watch,/onLiveReaction=\{sendLocalReaction\}/);
  assert.match(poll,/liveReactions\?\.map\(emoji => <button/);
  assert.match(poll,/onClick=\{\(\) => onLiveReaction\?\.\(emoji\.key,emoji\.label\)\}/);
  assert.match(watch,/\{chatLiveMode && reactionPops\.length > 0 && \(/);
  assert.match(watch,/className="live-reaction-float-layer"/);
  assert.match(watch,/if \(label === "Clear"\) \{/);
});
test("reactions are explicitly local, poll votes still saved only as local practice",()=>{
  assert.match(watch,/React locally \(not sent to PW\)/);
  assert.match(poll,/Reaction preview \(not sent to PW\)/);
  assert.match(watch,/setLiveReactionCounts\(prev =>/);
  assert.match(watch,/writePollAnswer\(window\.localStorage/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
});
