import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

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


test("Infinity TSX parses without JSX syntax errors before any deploy", () => {
  const source = ts.createSourceFile(
    "InfinityLearningPanel.tsx",
    panel,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const errors = source.parseDiagnostics.map((d) =>
    ts.flattenDiagnosticMessageText(d.messageText, "\n")
  );
  assert.deepEqual(errors, [], "Infinity panel TSX syntax must compile");
});


test("Infinity deployment smoke check uses the current release marker", () => {
  const route = readFileSync(new URL("../app/api/infinity-ui-version/route.ts", import.meta.url), "utf8");
  const workflow = readFileSync(new URL("../.github/workflows/deploy-infinity-study.yml", import.meta.url), "utf8");
  const release = "infinity-public-browser-fallback-20261017-v1";
  assert.ok(route.includes(release));
  assert.ok(workflow.includes(release));
  assert.match(workflow, /https:\/\/study\.pwmax\.live\/api\/infinity-ui-version/);
});
