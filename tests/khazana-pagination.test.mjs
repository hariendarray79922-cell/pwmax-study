import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../lib/khazana-pagination.ts", import.meta.url), "utf8");
const result = ts.transpileModule(source, {
  fileName: "khazana-pagination.ts",
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true
});
assert.deepEqual(
  (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error),
  [], "Khazana pagination helper must compile"
);
const { mergeKhazanaItems, hasMoreKhazanaItems } = await import(
  "data:text/javascript;base64," + Buffer.from(result.outputText).toString("base64")
);
const entries = (ids) => ids.map(id => ({ id, title: "Resource " + id }));

test("Load More appends Notes/DPP/Lectures while retaining previously loaded items", () => {
  const first = entries(["lecture-1", "lecture-2"]);
  const second = entries(["lecture-3", "lecture-4"]);
  assert.deepEqual(mergeKhazanaItems(first, second).map(x => x.id),
    ["lecture-1", "lecture-2", "lecture-3", "lecture-4"]);
  assert.deepEqual(first.map(x => x.id), ["lecture-1", "lecture-2"], "must not mutate existing state");
});
test("Overlapping paged teacher courses and notes are deduplicated by stable IDs", () => {
  const merged = mergeKhazanaItems(
    entries(["teacher-1", "teacher-2"]),
    entries(["teacher-2", "teacher-3"])
  );
  assert.deepEqual(merged.map(x => x.id), ["teacher-1", "teacher-2", "teacher-3"]);
});
test("An empty or repeated page stops additional Load More even if provider incorrectly says hasMore", () => {
  const first = entries(["notes-1", "notes-2"]);
  assert.equal(hasMoreKhazanaItems(first, entries(["notes-2"]), true), false);
  assert.equal(hasMoreKhazanaItems(first, [], true), false);
  assert.equal(hasMoreKhazanaItems(first, entries(["notes-3"]), false), false);
  assert.equal(hasMoreKhazanaItems(first, entries(["notes-3"]), true), true);
});
test("The panel preserves previous results while loading more and supports retry without losing them", () => {
  const panel = readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /if \(page === 1\)[\s\S]*?setData\(null\)/);
  assert.match(panel, /setLoadingMore\(true\)/);
  assert.match(panel, /mergeKhazanaItems\(previousItems, nextItems\)/);
  assert.match(panel, /hasMoreKhazanaItems\(previousItems, nextItems/);
  assert.match(panel, /setLoadMoreError\(message\)/);
  assert.match(panel, /className="ilm-load-more-button"/);
  assert.match(panel, /"Load More"/);
  assert.doesNotMatch(panel, /Next →|← Previous/);
});
test("Teacher catalogue Load More can fetch real next pages once local teacher list is exhausted", () => {
  const panel = readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url), "utf8");
  const home = readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url), "utf8");
  assert.match(panel, /async function loadMoreTeachers\(\)/);
  assert.match(panel, /onLoadMoreTeachers=\{loadMoreTeachers\}/);
  assert.match(panel, /mergeKhazanaItems\(group.items, nextItems\)/);
  assert.match(home, /setVisibleTeacherCount\(\(count\) => count \+ 12\)/);
  assert.match(home, /onLoadMoreTeachers\(\)/);
  assert.match(home, /Load More Teachers/);
  assert.match(home, /Show Less/);
  assert.match(home, /teachersLoading/);
});

test("Browse By Teachers Load More expands vertically, unlike horizontally scrolling course rows", () => {
  const home = readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/infinityLearning.css", import.meta.url), "utf8");
  assert.match(home, /teachers\.slice\(0, visibleTeacherCount\)/);
  assert.match(home, /setVisibleTeacherCount\(\(count\) => count \+ 12\)/);
  assert.match(home, /aria-live="polite"/);
  assert.match(css, /\.ilm-teacher-row\{display:grid;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(css, /\.ilm-teacher-row\{[^}]*overflow-x:auto/);
  assert.doesNotMatch(css, /\.ilm-teacher-row\{[^}]*scroll-snap-type:x/);
  assert.match(css, /@media\(max-width:570px\)\{\.ilm-teacher-row\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\(max-width:370px\)\{\.ilm-teacher-row\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  // Only subject-wise teacher course previews retain their independent horizontal carousel.
  assert.match(css, /\.ilm-khazana-card-row\{display:flex;overflow-x:auto/);
});
