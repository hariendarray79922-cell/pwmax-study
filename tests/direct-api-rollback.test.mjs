import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function source(file) {
  return readFileSync(new URL("../" + file, import.meta.url), "utf8");
}

const batch = source("app/study/batches/[batchId]/page.tsx");
const subject = source("app/study/batches/[batchId]/subjects/[subjectSlug]/page.tsx");
const topic = source("app/study/batches/[batchId]/subjects/[subjectSlug]/[topicId]/page.tsx");
const books = source("app/study/books/page.tsx");
const study = source("app/study/page.tsx");
const tracker = source("lib/pwmax-tracker.ts");
const assessment = source("app/study/tests/[testId]/page.tsx");

test("batch, subject and topic navigation never archives into R2", () => {
  assert.doesNotMatch(batch, /\/api\/batchtree|\/api\/batchmetadata/);
  assert.doesNotMatch(topic, /\/api\/batchtree|\/api\/batchmetadata/);
  assert.doesNotMatch(subject, /tryPublicBatchSubjectsPilot|tryPublicTopicsPilot/);
});
test("subjects, chapters, books and tests read the direct API", () => {
  assert.match(subject, /const target=apiRequestUrl\(url\)/);
  assert.match(books, /\/api\/batch-subjects\?batchId=/);
  assert.match(batch, /const targetUrl = apiUrl\(path\)/);
  for (const name of ["tryPublicBatchTestsR2","tryPublicBatchSubjectsPilot"]) assert.doesNotMatch(batch, new RegExp(name));
  assert.doesNotMatch(books, /tryPublicBatchSubjectsPilot/);
});
test("tracker and notification badge no longer read public R2 metadata", () => {
  assert.doesNotMatch(tracker, /trackerPublicSnapshot|tryPublicBatchTestsR2|tryPublicTopicsPilot/);
  assert.match(tracker, /fetch\(`\$\{TRACKER_API\}\$\{path\}`/);
  assert.doesNotMatch(study, /tryPublicNoticeHeadR2/);
  assert.match(study, /\/api\/batch-announcements\?batchId=/);
});
test("Test\/DPP opens directly through authenticated API", () => {
  assert.doesNotMatch(assessment, /tryApprovedAssessmentCdn/);
  assert.match(assessment, /\/api\/gettestjson\?\$\{params.toString\(\)\}/);
  assert.match(assessment, /credentials: "include"/);
});
