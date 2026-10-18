import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("PW screenshot proportions use compact 23px avatars and readable 13px comment bodies",()=>{
  assert.match(watch,/\.pw-original-comment \.chat-avatar\.pw-chat-author-button\s*\{[^}]*width:23px; height:23px; min-width:23px/s);
  assert.match(watch,/\.pw-original-comment \.chat-meta \.user\s*\{[^}]*font-size:12px/s);
  assert.match(watch,/\.pw-original-comment \.text\s*\{[^}]*font-size:13px/s);
  assert.match(watch,/\.pw-original-comment \.chat-meta \.time\s*\{[^}]*font-size:10px/s);
});

test("comment layout is responsive without resizing polls or timeline",()=>{
  assert.match(watch,/activePanel === 'chat' \? 'side-panel side-panel-chat' : 'side-panel'/);
  assert.match(watch,/@media \(min-width: 901px\)\s*\{\s*\.side-panel\.side-panel-chat \{ width: 390px; max-width: 42vw;/);
  assert.match(watch,/\.pw-original-comment \.text \{ font-size:13px; line-height:1\.48; \}/);
  assert.match(watch,/\.pw-original-comment \.chat-message-main \{ flex:1; min-width:0; \}/);
});

test("provider names, likes, metadata and profile links remain connected",()=>{
  assert.match(watch,/<span className="pw-comment-likes" aria-label=\{\(msg\.likes \?\? 0\) \+ " provider likes"\}/);
  assert.match(watch,/chatProfiles\[msg\.userId\]\?\.avatar/);
  assert.match(watch,/formatRecordedCommentTime\(msg\.time\)/);
  assert.match(watch,/setSelectedChatProfile\(msg\.userId \|\| null\)/);
  assert.match(watch,/pw-badge-emblem pw-badge-emblem-level/);
  assert.match(watch,/pw-badge-emblem pw-badge-emblem-streak/);
  assert.match(watch,/className=\{"pw-chat-profile-card theme-" \+ pwProfileTheme\(chatProfiles\[selectedChatProfile\]\)\}/);
  assert.doesNotMatch(watch,/Showing \{chatMessages\.filter/);
});

test("Load More and live-chat socket remain intact",()=>{
  assert.match(watch,/const loadMoreRecordedComments = async \(\) =>/);
  assert.match(watch,/\{loadingMoreComments \? 'Loading…' : 'Load More'\}/);
  assert.match(watch,/recordedRevealIdRef\.current = fresh\[0\]\.id/);
  assert.match(watch,/recordedCommentCursor\(rawComments\)/);
  assert.match(watch,/liveAuxVisible = chatLiveMode && Boolean\(params\.parentId && params\.childId\)/);
  assert.match(watch,/new WebSocket\(url\.toString\(\),\[/);
});
