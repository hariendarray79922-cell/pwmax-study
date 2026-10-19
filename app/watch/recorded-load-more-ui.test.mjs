import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("recorded initial page and all subsequent pages use the correct PW comments feed",()=>{
  assert.match(watch,/page:"1",feed:"comments"/);
  assert.match(watch,/page:String\(nextPage\),feed:"comments"/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/recordedCommentCursor\(rawComments\)/);
  assert.match(watch,/recordedCommentsHasMore\(chat,rawComments,messages\.length\)/);
});

test("Load More appends PW older page without moving the user's scroll position",()=>{
  assert.doesNotMatch(watch,/recordedRevealIdRef/);
  assert.match(watch,/setChatMessages\(prev => mergeRecordedCommentPages\(prev,result\.messages,900\)\)/);
  assert.match(watch,/useLayoutEffect\(\(\) => \{/);
  const more = watch.slice(watch.indexOf("  const loadMoreRecordedComments = async () => {"),watch.indexOf("  // Load More appends older rows"));
  assert.match(more,/recordedInitialScrollPendingRef\.current = false/);
  assert.doesNotMatch(more,/scrollTo\(|scrollIntoView\(|scrollTop\s*[+]?=|getBoundingClientRect\(|recordedRevealIdRef/);
  assert.match(watch,/data-comment-id=\{msg\.id\}/);
  assert.doesNotMatch(watch,/Showing \{chatMessages\.filter/);
  assert.match(watch,/\{loadingMoreComments \? 'Loading…' : 'Load More'\}/);
});

test("recorded pagination does not trigger live chat autoscroll",()=>{
  assert.match(watch,/chatLiveMode &&\s*activePanel === 'chat' &&\s*chatStickToBottomRef/);
  assert.match(watch,/if \(activePanel !== 'chat' \|\| !chatLiveMode\) return/);
  assert.match(watch,/container\.scrollTop = container\.scrollHeight/);
  assert.match(watch,/recordedPanelWasOpenRef\.current = true/);
  assert.match(watch,/recordedInitialScrollPendingRef\.current = false/);
  assert.match(watch,/recordedPanelWasOpenRef\.current = false/);
  assert.match(watch,/if \(chatLiveMode && activePanel === 'chat'\)/);
});
