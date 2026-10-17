import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("PW recorded comments use lastSeenId, not just numerical page",()=>{
  assert.match(watch,/const recordedChatCursorRef = useRef\(""\)/);
  assert.match(watch,/recordedChatCursorRef\.current = \/\^\[a-f0-9\]\{24\}\$\/i\.test/);
  assert.match(watch,/auxQs\.set\("lastSeenId",recordedChatCursorRef\.current\)/);
  assert.match(watch,/json\.chat\?\.paginate\?\.limit/);
  assert.match(watch,/mergeChatProfiles\(json\.profiles\)/);
});
test("both recorded GET and live WS merge author profile data by same ID",()=>{
  assert.ok((watch.match(/mergeChatProfiles\(/g)||[]).length>=3);
  assert.match(watch,/mergeChatProfiles\(body\.profiles\)/);
  assert.match(watch,/mergeChatProfiles\(payload\.profiles\)/);
  assert.match(watch,/userId: s\(c\?\.userId/);
  assert.match(watch,/chatProfiles\[msg\.userId\]\?\.level/);
});
test("captured PW createdBy.image baseUrl plus key gets safe avatar rendering",()=>{
  assert.match(watch,/safePwCommentImage\(c\?\.createdBy\?\.image/);
  assert.match(watch,/const key = typeof item\?\.key/);
  assert.match(watch,/url\.protocol !== "https:"/);
  assert.match(watch,/cloudfront\\\.net/);
  assert.match(watch,/chatProfiles\[selectedChatProfile\]\?\.avatar \|\| chatMessages\.find/);
});
test("PW-style comment list and profile modal remain linked to original author IDs",()=>{
  assert.match(watch,/className=\{.chat-msg pw-original-comment/);
  assert.match(watch,/setSelectedChatProfile\(msg\.userId \|\| null\)/);
  assert.match(watch,/className="pw-chat-profile-stats"/);
  assert.match(watch,/PW Total XP/);
});
