import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");

test("bootstrap GET must not send START RESUME or REATTEMPT",()=>{
 const bootstrap=source.slice(source.indexOf("async function bootstrap()"),source.indexOf("// Preview is not warmed in the browser"));
 assert.ok(bootstrap.length>0);
 assert.ok(!bootstrap.includes('qs.set("action", requestedAction)'));
 assert.match(bootstrap,/mode: "attempt"/);
});
test("submit never skips API based solely on locally visible correct answers",()=>{
 const body=source.slice(source.indexOf("const submitWithPreview = useCallback("),source.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
 assert.ok(body.length>0);
 assert.ok(!body.includes('if (hasUsableAnswerKey(state.questions)) {'));
 assert.match(body,/getTestJson\([\s\S]*submitParams/);
 assert.match(body,/submitBody.action = "submit"/);
});
test("explicit user submit may repair missing mapping or cohort on backend",()=>{
 assert.ok(!source.includes('throw new Error("mappingId missing. Start/Resume the assessment first.")'));
 assert.ok(!source.includes('throw new Error("cohortId missing.")'));
});

test("Protected review grant is forwarded only to Review GET",()=>{
 const signature=source.slice(source.indexOf("async function getTestJson("),source.indexOf("// No localStorage payload cache."));
 assert.match(signature,/reviewProof\?: string/);
 assert.match(signature,/x-pwmax-review-proof/);
 const submitting=source.slice(source.indexOf("const submitWithPreview = useCallback("),source.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
 assert.match(submitting,/const grantedProof = s\(previewData\?\.reviewProof\)/);
 const review=source.slice(source.indexOf("async function enterReview("),source.indexOf("  if \(loading\)",source.indexOf("async function enterReview(")));
 assert.match(review,/getTestJson\(reviewParams, undefined, grant\)/);
 assert.match(review,/if \(!grant\) throw new Error/);
});

test("Cold GET is read-only; clicked card sends one OPEN POST, manual buttons remain explicit",()=>{
 const bootstrap=source.slice(source.indexOf("async function bootstrap()"),source.indexOf("const submitWithPreview = useCallback("));
 assert.ok(!bootstrap.includes('getTestJson(qs, { action: suggestedAction }'));
 assert.match(source,/async function prepareAttempt\(confirmedAction\?: "START" \| "RESUME"\)/);
 assert.match(source,/onClick=\{\(\) => void prepareAttempt\(\)\}/);
 assert.match(source,/action: requestedAction/);
 assert.match(source,/consumeAssessmentClick\(sessionStorage, batchId, testId\)/);
 assert.match(source,/autoStartFromClickRef\.current = false;/);
 assert.match(source,/clickedOpen = consumeAssessmentClick\(sessionStorage, batchId, testId\)/);
 assert.match(source,/const openBody = clickedOpen \? \{/);
 assert.match(source,/action: "OPEN"/);
 assert.doesNotMatch(source,/await prepareAttempt\(neededAction\)/);
 assert.match(source,/setSuggestedAction\(neededAction\)/);
});
