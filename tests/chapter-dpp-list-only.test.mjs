import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const source=readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/[topicId]/page.tsx",import.meta.url),"utf8");
test("Chapter quiz cards read stats from the VPS DPP list without authenticated enrichment",()=>{
  assert.match(source,/const endpoint = isQuiz \? "\/api\/dpp-list" : "\/api\/topic-contents"/);
  assert.doesNotMatch(source,/\/api\/test-instructions|enrichDppStats|readDppMeta|writeDppMeta|DPP_META_CACHE/);
  assert.match(source,/const stats = extractDppStats\(item\)/);
  assert.match(source,/totalQuestions: stats.questions,\s*totalMarks: stats.marks/);
  assert.match(source,/onClick=\{\(\) => openDpp\(item\)\}/);
  assert.match(source,/Not supplied by DPP list/);
});

test("DPP quiz cards omit attempt status badges without changing the player launch",()=>{
  const render=source.slice(source.indexOf("  function renderQuiz("),source.indexOf("  function renderEmpty("));
  assert.doesNotMatch(render,/ATTEMPTED|READY|quiz-status/);
  assert.match(render,/const buttonLabel = "START"/);
  assert.match(render,/onClick=\{\(\) => openDpp\(item\)\}/);
});

test("Chapter list requests respect server cache policy",()=>{
  assert.match(source,/credentials: "omit",\s*(?:\/\/[^\n]*\n\s*)?cache: "default"/);
  assert.doesNotMatch(source,/cache: "no-cache"/);
});
