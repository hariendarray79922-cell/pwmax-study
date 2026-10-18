import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pwLevelBadgeUrl,pwLeaderboardRankBadgeUrl} from "./pw-badge-assets.mjs";

const expectedLevelImageIds=[
  "4185e7fe-a684-4d06-baa6-d39035c09de7.png",
  "d8a6c7e9-16df-46b9-a5a3-e11d04fa6a88.png",
  "9fd00bbc-1d8c-4a18-84c0-c259e5f07d84.png",
  "0c83e118-e958-4cde-ae44-07fabd9cfc29.png",
  "263b555d-9a2b-44e1-9ce6-9286c87467e4.png",
  "a250be38-2304-4f15-a541-44955fd0d91c.png",
  "d60bf09d-1bdd-40f3-9901-f1f3ae03f1c2.png",
  "09162fe4-8823-4410-9b5c-e4299c9b38cf.png",
  "aedf6815-1764-49c0-9369-23b978da4be5.png",
  "691e3eb4-5519-4d1a-ade3-eaf6a4196421.png"
];
const expectedRanks=["Rank1.503fb370.png","Rank2.71ae8f3a.png","Rank3.284eb362.png"];

test("every PW student level 1-10 resolves to exactly the supplied original PNG",()=>{
  for(let i=1;i<=10;i++) {
    assert.equal(pwLevelBadgeUrl(i),
      "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/"+expectedLevelImageIds[i-1]);
    assert.equal(pwLevelBadgeUrl(String(i)),pwLevelBadgeUrl(i));
  }
  assert.equal(new Set(expectedLevelImageIds).size,10);
});
test("official leaderboard images resolve by rank 1-3 only",()=>{
  for(let i=1;i<=3;i++) {
    assert.equal(pwLeaderboardRankBadgeUrl(i),
      "https://pw-learn-to-earn-mfe.pw.live/static/image/"+expectedRanks[i-1]);
  }
  assert.equal(pwLeaderboardRankBadgeUrl("2"),pwLeaderboardRankBadgeUrl(2));
});
test("missing, invalid, negative, fractional or out-of-range values never impersonate a badge",()=>{
  for(const bad of [undefined,null,"",0,11,-1,2.3,"abc","1.5",NaN,Infinity,{},true]) {
    assert.equal(pwLevelBadgeUrl(bad),"");
  }
  for(const bad of [undefined,null,"",0,4,11,-1,2.3,NaN,Infinity,{},true]) {
    assert.equal(pwLeaderboardRankBadgeUrl(bad),"");
  }
});
test("comments, student profile and both poll leaderboards use official images with fallbacks",()=>{
  const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
  const polls=readFileSync(new URL("./LecturePollPanel.tsx",import.meta.url),"utf8");
  const pollCss=readFileSync(new URL("./lecture-polls.css",import.meta.url),"utf8");
  assert.match(watch,/src=\{pwLevelBadgeUrl\(chatProfiles\[msg\.userId \|\| ""\]\?\.level \?\? msg\.badge2\)\}/);
  assert.match(watch,/src=\{pwLevelBadgeUrl\(chatProfiles\[selectedChatProfile\]\.level\)\}/);
  assert.match(watch,/className="pw-level-badge-image"/);
  assert.match(watch,/className="pw-profile-level-badge-image"/);
  assert.match(polls,/src=\{pwLeaderboardRankBadgeUrl\(row\.rank\)\}/);
  assert.equal(polls.split("pwLeaderboardRankBadgeUrl(row.rank)").length-1,4);
  assert.match(polls,/onError=\{event => \{ event\.currentTarget\.style\.display = "none"; \}\}/);
  assert.match(pollCss,/\.pw-official-rank-image\s*\{/);
  assert.match(watch,/recordedRevealIdRef\.current = fresh\[0\]\.id/);
});
