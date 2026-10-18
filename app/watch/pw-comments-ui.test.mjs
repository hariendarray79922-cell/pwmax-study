import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("PW proportions use readable comment sizes instead of 20px avatars and 12px body",()=>{
  assert.match(watch,/\.pw-original-comment \.chat-avatar\.pw-chat-author-button\s*\{[^}]*width:32px; height:32px; min-width:32px/s);
  assert.match(watch,/\.pw-original-comment \.chat-meta \.user\s*\{[^}]*font-size:13px/s);
  assert.match(watch,/\.pw-original-comment \.text\s*\{[^}]*font-size:14px/s);
  assert.match(watch,/\.pw-original-comment \.chat-meta \.time\s*\{[^}]*font-size:11px/s);
});

test("comment layout is responsive without resizing polls or timeline",()=>{
  assert.match(watch,/activePanel === 'chat' \? 'side-panel side-panel-chat' : 'side-panel'/);
  assert.match(watch,/@media \(min-width: 901px\)\s*\{\s*\.side-panel\.side-panel-chat \{ width: 390px; max-width: 42vw;/);
  assert.match(watch,/\.pw-original-comment \.text \{ font-size:13\.5px; line-height:1\.5; \}/);
  assert.match(watch,/\.pw-original-comment \.chat-message-main \{ flex:1; min-width:0; \}/);
});

test("provider names, likes, metadata and profile links remain connected",()=>{
  assert.match(watch,/<span className="pw-comment-likes" aria-label=\{\(msg\.likes \?\? 0\) \+ " provider likes"\}/);
  assert.match(watch,/chatProfiles\[msg\.userId\]\?\.avatar/);
  assert.match(watch,/formatRecordedCommentTime\(msg\.time\)/);
  assert.match(watch,/setSelectedChatProfile\(msg\.userId \|\| null\)/);
  assert.match(watch,/className="pw-comments-count"/);
});

test("Load More and live-chat socket remain intact",()=>{
  assert.match(watch,/const loadMoreRecordedComments = async \(\) =>/);
  assert.match(watch,/recordedRevealIdRef\.current = fresh\[0\]\.id/);
  assert.match(watch,/recordedCommentCursor\(rawComments\)/);
  assert.match(watch,/liveAuxVisible = chatLiveMode && Boolean\(params\.parentId && params\.childId\)/);
  assert.match(watch,/new WebSocket\(url\.toString\(\),\[/);
});
