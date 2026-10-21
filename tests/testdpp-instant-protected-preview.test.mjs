import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app/study/tests/[testId]/page.tsx", import.meta.url), "utf8");
const begin = source.indexOf('const submitWithPreview = useCallback(');
const end = source.indexOf('  useEffect(() => {\n    if (!isDpp || !ready || submitted)',begin);
const submit = source.slice(begin,end);
const reviewBegin = source.indexOf('async function enterReview()');
const reviewEnd = source.indexOf('  useEffect(() => {\n    const saved = reviewReturnRef.current;',reviewBegin);
const review = source.slice(reviewBegin,reviewEnd);
const open = source.slice(source.indexOf('async function bootstrap()'),begin);

test("CDN-full-preview OPEN supports local practice; authenticated SUBMIT remains fallback",()=>{
 assert.match(open,/action: "OPEN"/);
 assert.match(open,/getTestJson\(qs, openBody, returnReviewGrant \|\| undefined\)/);
 assert.match(open,/payload\?\.source === "r2-cdn-preview"/);
 assert.match(open,/submittedPreviewRef\.current = \{/);
 assert.match(submit,/isConfirmedAssessmentSubmit\(preview\.data\)/);
 assert.match(submit,/const isPreviewReady = isProtectedPreviewReady\(previewData\)/);
 assert.match(submit,/if \(hasAnswerKey\) \{\s*submittedPreviewRef\.current = \{/);
});
test("Review consumes verified React-memory Preview with no additional HTTP call",()=>{
 assert.match(review,/const submittedPreview = submittedPreviewRef\.current/);
 assert.match(review,/if \(loaded\) \{\s*if \(submittedPreview\) \{/);
 assert.match(review,/setResultOpen\(false\)/);
 assert.match(review,/setReviewMode\(true\)/);
 assert.match(review,/getTestJson\(reviewParams, undefined, grant\)/);
 assert.match(source,/submittedPreviewRef\.current = null/);
});
test("XP must never block the result modal after authorized Submit returns",()=>{
 assert.doesNotMatch(submit,/await awardAssessmentXp\(/);
 assert.match(submit,/void awardAssessmentXp\(/);
 assert.match(submit,/setResultOpen\(true\)/);
});
test("normal Submit endpoint is the only one that grants Review authority",()=>{
 assert.match(submit,/submitBody\.action = "submit"/);
 assert.match(submit,/const grantedProof = s\(previewData\?\.reviewProof\)/);
 assert.match(review,/if \(!grant\) throw new Error/);
});
