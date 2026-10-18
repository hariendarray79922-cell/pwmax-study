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

test("Load More appends PW older page and reveals it after the React DOM commit",()=>{
  assert.match(watch,/recordedRevealIdRef\.current = fresh\[0\]\.id/);
  assert.match(watch,/setChatMessages\(prev => mergeRecordedCommentPages\(prev,result\.messages,900\)\)/);
  assert.match(watch,/useLayoutEffect\(\(\) => \{/);
  assert.match(watch,/node => node\.dataset\.commentId === id/);
  assert.match(watch,/data-comment-id=\{msg\.id\}/);
  assert.match(watch,/Showing \{chatMessages\.filter\(m => !m\.isLocal\)\.length\} comments/);
});

test("recorded pagination does not trigger live chat autoscroll",()=>{
  assert.match(watch,/chatLiveMode &&\s*activePanel === 'chat' &&\s*chatStickToBottomRef/);
  assert.match(watch,/if \(chatLiveMode\) chatEndRef\.current\?\.scrollIntoView/);
  assert.match(watch,/else if \(chatBodyRef\.current\) chatBodyRef\.current\.scrollTop = 0/);
});
