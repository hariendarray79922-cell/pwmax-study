import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reviewReturnKey, saveReviewReturn, takeReviewReturn, safeTestReturnPath } from "../lib/test-review-return.ts";

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (key) => data.get(key) || null,
    setItem: (key,value) => data.set(key,String(value)),
    removeItem: (key) => data.delete(key),
  };
}
const key=reviewReturnKey("batch-123","test-456");
test("solution return bookmark restores same question once, then consumes marker", () => {
  const db=memoryStorage();
  saveReviewReturn(db,key,{ index:17,questionId:"q17",language:"hi",selectedAnswers:{"q17":"option3"}},1000);
  const value=takeReviewReturn(db,key,1200);
  assert.equal(value?.index,17);
  assert.equal(value?.questionId,"q17");
  assert.equal(value?.language,"hi");
  assert.deepEqual(value?.selectedAnswers,{"q17":"option3"});
  assert.equal(takeReviewReturn(db,key,1250),null);
});
test("expired or malformed review return markers are ignored",()=>{
  const db=memoryStorage();
  saveReviewReturn(db,key,{index:4,questionId:"q4",language:"en",selectedAnswers:{}},1000);
  assert.equal(takeReviewReturn(db,key,1000+11*60*1000),null);
  db.setItem(key,'{"savedAt":10,"index":-50,"questionId":"x","language":"en","selectedAnswers":{}}');
  assert.equal(takeReviewReturn(db,key,20),null);
  db.setItem(key,"not-json");
  assert.equal(takeReviewReturn(db,key,20),null);
});
test("bookmark never persists solutions or answer keys, only selected option IDs",()=>{
  const db=memoryStorage();
  saveReviewReturn(db,key,{index:0,questionId:"q0",language:"en",selectedAnswers:{"q0":"o2","malicious key!":"<p>answer</p>"}},123);
  const raw=db.getItem(key);
  assert.ok(raw.includes('"q0":"o2"'));
  assert.ok(!raw.includes("<p>") && !raw.includes("malicious key!"));
  assert.doesNotMatch(readFileSync(new URL("../lib/test-review-return.ts",import.meta.url),"utf8"),/solutionByLanguage|correctOptionIds/);
});
test("player refuses external redirects and non-test routes",()=>{
  const origin="https://study.pwmax.live";
  assert.equal(safeTestReturnPath("/study/tests/abc123?batchId=b1&source=dpp",origin),"/study/tests/abc123?batchId=b1&source=dpp");
  for(const input of ["https://evil.example/study/tests/abc123","//evil.example/study/tests/abc123","/watch?x=y","/study/tests/../watch","/study/tests/a%2fb","/study/tests/abc#x"]) {
    const actual=safeTestReturnPath(input,origin);
    // URL hash fragments are never forwarded; rest must be refused.
    if(input.includes("#")) assert.equal(actual,"/study/tests/abc");
    else assert.equal(actual,"",input);
  }
});
test("DPP CTA is START for all states, real action and badge unaffected",()=>{
  const source=readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/[topicId]/page.tsx",import.meta.url),"utf8");
  assert.match(source,/const buttonLabel = "START";/);
  assert.match(source,/onClick=\{\(\) => openDpp\(item\)\}/);
  assert.match(source,/attempted \? "ATTEMPTED"/);
  assert.doesNotMatch(source,/\? "RESUME"\s*:\s*\/REATTEMPT/);
});
test("returning from solution restores review without a Start/Submit POST",()=>{
  const source=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
  assert.match(source,/saveReviewReturn\(sessionStorage, reviewReturnKey\(batchId, testId\)/);
  assert.match(source,/returnTo,/);
  assert.match(source,/reviewReturnRestoredRef\.current = true/);
  assert.match(source,/if \(reviewReturnRef\.current\) \{/);
  assert.match(source,/if \(returnReviewGrant\) \{/);
  assert.match(source,/qs\.set\("mode", "review"\)/);
  assert.match(source,/getTestJson\(qs, openBody, returnReviewGrant \|\| undefined\)/);
  assert.match(source,/if \(!returnReviewGrant && !reviewReturnRef\.current/);
  assert.doesNotMatch(source,/getTestJson\(qs, \{ action: "START"/);

  assert.match(source,/setSubmitted\(true\); \/\/ review-only/);
  assert.match(source,/setReviewMode\(true\)/);
  assert.match(source,/void enterReview\(\)/);
  assert.match(watch,/safeTestReturnPath\(returnTo, window\.location\.origin\)/);
  assert.match(watch,/router\.replace\(safePath, \{ scroll: false \}\)/);
  assert.match(watch,/onClick=\{returnFromWatch\}>Cancel/);
  // Use the current solution playback's URL and proof checks rather than
  // symbols retired from the pre-October player implementation.
  assert.match(watch,/search\.get\("source"\) !== "test-solution"/);
  assert.match(watch,/search\.get\("sourceUrl"\)/);
  assert.match(watch,/parsed\.protocol !== "https:"/);
  assert.match(watch,/if \(params\.sourceUrl\) return/);
  assert.match(watch,/params\.sourceKind === "test-solution"/);
  assert.match(watch,/if \(!reviewProof \|\|/);
  assert.match(watch,/"x-pwmax-review-proof": reviewProof/);
  assert.match(watch,/url: playbackUrl,/);
});
