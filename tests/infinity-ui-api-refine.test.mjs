import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const panel = readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url), "utf8");
const home = readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/infinityLearning.css", import.meta.url), "utf8");

test("Infinity home has functional subject chips and original PW MAX library hero", () => {
  assert.match(home, /PW MAX · INFINITY LIBRARY/);
  assert.match(home, /ilm-subject-quick-row/);
  assert.match(home, /aria-pressed=\{subjectId === subject.id\}/);
  assert.match(home, /onClick=\{\(\) => setSubjectId\(subjectId === subject.id \? "" : subject.id\)\}/);
  assert.match(home, /ilm-course-loading/);
  assert.match(css, /\.ilm-khazana-banner\.ilm-khazana-banner-v2/);
  assert.match(css, /@media\(max-width:540px\)/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
  assert.doesNotMatch(home, /pwthor\.live|PW THOR/);
});

test("Infinity catalogue does not burst all subject calls at once", () => {
  assert.match(panel, /mapSettledLimited\(subjects, 3,/);
  assert.match(panel, /mapSettledLimited\(available, 3,/);
  assert.match(panel, /const publicCatalogCache = new Map/);
  assert.match(panel, /PUBLIC_CATALOG_TTL_MS = 120_000/);
  assert.match(panel, /publicCatalogFailures\.set\(key, Date\.now\(\) \+ 30_000\)/);
});

test("public catalog empty pages stay empty; authorization is not retried anonymously", () => {
  assert.match(panel, /return direct;/);
  assert.doesNotMatch(panel, /if \(direct\.items\.length\) return direct/);
  assert.match(panel, /\[502, 503, 504\]\.includes\(response\.status\)/);
  assert.doesNotMatch(panel, /\[401, 403, 502, 503\]/);
  assert.match(panel, /HTTP 429/);
});

test("modified Infinity TSX files parse", () => {
  for (const [file, contents] of [
    ["components/InfinityLearningPanel.tsx", panel],
    ["components/KhazanaCourseHome.tsx", home],
  ]) {
    const ast = ts.createSourceFile(file, contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const errors = ast.parseDiagnostics.map(e => ts.flattenDiagnosticMessageText(e.messageText, "\n"));
    assert.deepEqual(errors, [], file + " must parse");
  }
});
