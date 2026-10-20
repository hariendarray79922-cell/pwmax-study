import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isConfirmedAssessmentSubmit,
  isProtectedPreviewReady
} from "../lib/testdpp-result-policy.ts";

const page = readFileSync(new URL("../app/study/tests/[testId]/page.tsx", import.meta.url), "utf8");
const policyPayload = (overrides = {}) => ({
  success: true, submitted: true, answerKeyReady: true, previewCached: true,
  data: { r: 1, q: [{ i: "a".repeat(24), a: ["option"], s: "solution" }] },
  ...overrides,
});

test("single verified response unlocks answers only after real submission", () => {
  assert.equal(isConfirmedAssessmentSubmit(policyPayload()), true);
  assert.equal(isProtectedPreviewReady(policyPayload()), true);
  assert.equal(isConfirmedAssessmentSubmit(policyPayload({ submitted: false })), false);
  assert.equal(isConfirmedAssessmentSubmit(policyPayload({ submitted: undefined })), false);
  assert.equal(isProtectedPreviewReady(policyPayload({ answerKeyReady: false })), false);
  assert.equal(isProtectedPreviewReady(policyPayload({ previewCached: false })), false);
  assert.equal(isProtectedPreviewReady(policyPayload({ data: { r: 0, q: [] } })), false);
  assert.equal(isProtectedPreviewReady(policyPayload({ data: { r: 0, q: [{ i: "a".repeat(24) }] } })), false);
  assert.equal(isProtectedPreviewReady(policyPayload({ data: { r: 1, q: [] } })), false);
});

test("GET loads only question JSON; Submit POST handles answers/preview in one normal request", () => {
  const req = page.slice(page.indexOf("async function getTestJson("), page.indexOf("// No localStorage payload cache"));
  const boot = page.slice(page.indexOf("async function bootstrap()"), page.indexOf("// Preview is not warmed in the browser"));
  const submit = page.slice(page.indexOf("const submitWithPreview = useCallback("), page.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
  assert.match(req, /const path = `\/api\/gettestjson\?/);
  assert.match(boot, /mode: "attempt"/);
  assert.doesNotMatch(boot, /submitBody\.action/);
  assert.match(submit, /submitBody\.action = "submit"/);
  assert.match(submit, /isConfirmedAssessmentSubmit\(preview\.data\)/);
  assert.match(submit, /isProtectedPreviewReady\(previewData\)/);
  assert.match(submit, /setPreviewReady\(false\)/);
  assert.match(page, /setPreviewReady\(Boolean\(returnReviewGrant && isProtectedPreviewReady\(payload\)/);
});

test("pending Preview can only retry authenticated Review GET; no second Submit", () => {
  const review = page.slice(page.indexOf("async function enterReview("), page.indexOf("  useEffect(() => {\n    const saved = reviewReturnRef.current;"));
  assert.match(review, /if \(!submittedRef\.current && !submitted\)/);
  assert.match(review, /if \(!grant\) throw new Error/);
  assert.match(review, /getTestJson\(reviewParams, undefined, grant\)/);
  assert.match(review, /if \(loaded\) \{/);
  assert.match(review, /setReviewMode\(false\)/);
  assert.match(review, /setResultOpen\(true\)/);
  assert.doesNotMatch(review, /action:\s*["'](?:submit|start|resume)/i);
  assert.match(page, /"RETRY PREVIEW"/);
});

test("solution videos retain the existing /watch playback and master.mpd resolver path", () => {
  assert.match(page, /router\.push\(`\/watch\?\$\{watch\.toString\(\)\}`\)/);
  const video = readFileSync(new URL("../app/watch/page.tsx", import.meta.url), "utf8");
  assert.match(video, /\/api\/get-video-url/);
});
