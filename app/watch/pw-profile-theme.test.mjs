import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pwProfileTheme} from "./pw-profile-theme.mjs";

test("PW screenshot: level 8 uses olive green", () => {
  assert.equal(pwProfileTheme({level:8,xp:81093,top3:5,streak:4}),"green");
});
test("PW screenshot: ordinary level 9 uses blue, even with different streaks", () => {
  assert.equal(pwProfileTheme({level:9,xp:100321,top3:4,streak:65}),"blue");
  assert.equal(pwProfileTheme({level:9,xp:90062,top3:3,streak:107}),"blue");
});
test("PW screenshot: high-XP level 9 uses gold, level 10 remains gold", () => {
  assert.equal(pwProfileTheme({level:9,xp:192974,top3:5,streak:504}),"gold");
  assert.equal(pwProfileTheme({level:10,xp:1000}),"gold");
});
test("missing, invalid or lower-level profiles use safe fallback themes", () => {
  assert.equal(pwProfileTheme(null),"neutral");
  assert.equal(pwProfileTheme({level:null}),"neutral");
  assert.equal(pwProfileTheme({level:3}),"neutral");
  assert.equal(pwProfileTheme({level:5}),"bronze");
  assert.equal(pwProfileTheme({level:7}),"green");
  assert.equal(pwProfileTheme({level:"invalid"}),"neutral");
});
test("profile card theme is based on clicked student's profile, not global state",()=>{
  const page=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
  assert.match(page,/className=\{"pw-chat-profile-card theme-" \+ pwProfileTheme\(chatProfiles\[selectedChatProfile\]\)\}/);
  assert.match(page,/\.pw-chat-profile-card\.theme-blue\s*\{/);
  assert.match(page,/\.pw-chat-profile-card\.theme-green\s*\{/);
  assert.match(page,/\.pw-chat-profile-card\.theme-gold\s*\{/);
  assert.match(page,/--pw-profile-cover:#285392/);
  assert.match(page,/--pw-profile-cover:#384800/);
  assert.match(page,/--pw-profile-cover:#63450f/);
  assert.match(page,/min-height:86px;padding:43px 10px 15px/);
  assert.match(page,/background-image:[\s\S]*repeating-linear-gradient/);
  assert.doesNotMatch(page,/className=\{"pw-chat-profile-card" \+ \(\(chatProfiles\[selectedChatProfile\]/);
});
test("recorded comments, original level badge and poll rank icons unchanged",()=>{
  const page=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
  assert.match(page,/recordedRevealIdRef\.current = fresh\[0\]\.id/);
  assert.match(page,/pwLevelBadgeUrl\(chatProfiles\[selectedChatProfile\]\.level\)/);
  assert.match(page,/chatProfiles\[selectedChatProfile\]\.top3/);
  assert.match(page,/chatProfiles\[selectedChatProfile\]\.streak/);
});
