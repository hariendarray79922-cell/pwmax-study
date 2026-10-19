import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("recorded Comments auto-scroll to bottom on open and async first page", () => {
  assert.match(watch, /recordedInitialScrollPendingRef = useRef\(true\)/);
  assert.match(watch, /if \(!recordedPanelWasOpenRef\.current\) \{/);
  assert.match(watch, /container\.scrollTop = container\.scrollHeight/);
  assert.match(watch, /!chatLoading && recordedChatLoadedRef\.current && chatMessages\.length > 0/);
  assert.doesNotMatch(watch, /container\.scrollTop = 0/);
});

test("downward arrow scrolls to bottom in both recorded and live without rotation", () => {
  assert.match(watch, /aria-label=\{chatLiveMode \? "Jump to newest live messages" : "Jump to bottom of loaded comments"\}/);
  assert.match(watch, /<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">/);
  assert.doesNotMatch(watch, /transform:"rotate\(180deg\)"/);
  assert.match(watch, /const scrollToBottom = \(\) => \{[\s\S]*?scrollChatToEdge\("bottom",true\)/);
  assert.match(watch, /setShowScrollDown\(distance > 110\)/);
});

test("separate Latest header still reaches newest PW recorded comment at TOP", () => {
  assert.match(watch, /const scrollToLatestRecorded = \(\) => \{/);
  assert.match(watch, /scrollChatToEdge\("top",true\)/);
  assert.match(watch, /if \(chatLiveMode\) \{[\s\S]*?scrollToBottom\(\);\s*\} else \{\s*scrollToLatestRecorded\(\)/);
  assert.match(watch, /\{chatLiveMode \? "LIVE" : "Latest"\}/);
});

test("Load More stores and restores identical scrollTop after append, never jumps", () => {
  assert.match(watch, /recordedInitialScrollPendingRef\.current = false/);
  assert.match(watch, /recordedPaginationScrollRef\.current = chatBodyRef\.current\?\.scrollTop \?\? null/);
  assert.match(watch, /if \(recordedPaginationScrollRef\.current === null\) return/);
  assert.match(watch, /body\.scrollTop = offset/);
  assert.match(watch, /\}, \[chatMessages,activePanel,chatLiveMode\]\)/);
  assert.match(watch, /mergeRecordedCommentPages\(prev,result\.messages,900\)/);
  const start=watch.indexOf("  const loadMoreRecordedComments = async () => {");
  const end=watch.indexOf("  // Load More appends older rows",start);
  const handler=watch.slice(start,end);
  assert.doesNotMatch(handler, /scrollIntoView\(|scrollTo\(|scrollTop\s*=/);
});

test("Poll icon available before recorded VPD finishes, opens and closes reliably", () => {
  assert.match(watch, /!isYoutubeVideo && playbackDeviceMode !== 'pending' && \(\s*<button type="button" className="watch-poll-button"/);
  assert.doesNotMatch(watch, /\(playbackKind === 'recorded' && lecturePolls\.length > 0\)\) && \(/);
  assert.match(watch, /aria-expanded=\{activePanel === 'polls'\}/);
  assert.match(watch, /aria-controls="pw-watch-side-panel"/);
  assert.match(watch, /id="pw-watch-side-panel"/);
  assert.match(watch, /setActivePanel\(prev => prev === 'polls' \? 'none' : 'polls'\)/);
  assert.match(watch, /background:activePanel === 'polls' && selectedPollId !== null \? '#4f62ef' : '#fff'/);
  assert.match(watch, /<PwWatchControlIcon name="polls"\s*\/>/);
});
