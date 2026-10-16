import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../app/study/batches/[batchId]/page.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url), "utf8");

test("Infinity is integrated in the existing batch tab, not a second top-level page", () => {
  assert.match(page, /import InfinityLearningPanel from/);
  assert.match(page, /<InfinityLearningPanel batchId=\{routeId \|\| apiBatchId\}/);
  assert.match(page, /onClick=\{\(\) => openTab\("infinity"\)\}/);
  assert.doesNotMatch(page, /disabled=\{infinityUnavailable\}/);
  assert.doesNotMatch(page, /fetchJson\(\`\/api\/infinity-learning/);
});

test("hierarchy and resource tabs match captured Khazana navigation", () => {
  assert.match(panel, /\/api\/infinity-tree\?/);
  for (const value of ["overview", "subjects", "chapters", "topics", "subtopics", "contents"]) {
    assert.ok(panel.includes(value));
  }
  for (const value of ["Lectures", "Lecture Notes", "DPP PDF", "DPP Solution"]) {
    assert.ok(panel.includes(value));
  }
  assert.doesNotMatch(panel, /Authorization: Bearer|localStorage|sessionStorage/);
});
