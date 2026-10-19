import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("live chat uses real authorized pinned feed and keeps recorded promo separate",()=>{
  assert.match(watch,/const \[livePinnedChats, setLivePinnedChats\]/);
  assert.match(watch,/Array\.isArray\(chat\.pinned\)/);
  assert.match(watch,/setLivePinnedChats\(chat\.pinned\.slice\(0,3\)/);
  assert.match(watch,/activePanel === 'chat' && !chatLiveMode && \(/);
  assert.match(watch,/activePanel === 'chat' && chatLiveMode && livePinnedChats\.map\(pin => \(/);
  assert.match(watch,/key=\{pin\.id\} className="pinned-chat pw-live-pinned"/);
  assert.match(watch,/setLivePinnedChats\(\[\]\)/);
});

test("live poll updates options and results for same upstream poll id",()=>{
  assert.match(watch,/setLecturePolls\(prev => \{/);
  assert.match(watch,/last\?\.id === poll\.id/);
  assert.match(watch,/last\.votingDurationSeconds === poll\.votingDurationSeconds/);
  assert.match(watch,/last\.isResultGenerated === poll\.isResultGenerated/);
  assert.match(watch,/JSON\.stringify\(last\.options\) === JSON\.stringify\(poll\.options\)/);
  assert.match(watch,/ws\.send\(JSON\.stringify\(\{type:"poll"\}\)\)/);
  assert.match(watch,/applyLivePoll\(message\.poll\)/);
});

test("chat messages read from PW but local reply is never claimed server-sent",()=>{
  assert.match(watch,/chatLiveMode \? 'Local preview \(not sent to PW\)\.\.\.'/);
  assert.match(watch,/Show locally \(not sent to PW\)/);
  assert.match(watch,/msg\.isLocal && <span className="local-preview">on this device<\/span>/);
  assert.doesNotMatch(watch,/fetch\(["']\/api\/send-chat/);
});

test("existing public-facing Watch behaviors unaffected",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/transform:rotate\(90deg\) translateY\(-100%\)/);
  assert.match(watch,/goToCurrentChatOrLive/);
  assert.match(watch,/recordedPollVotingNow/);
});
