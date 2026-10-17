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
  for (const value of ["Lectures", "Notes", "Dpp's", "Dpp's Sol"]) {
    assert.ok(panel.includes(value));
  }
  assert.match(panel, /<KhazanaMaterials/);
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
  const release = "khazana-materials-d1-proxy-20261017-v9";
  assert.ok(route.includes(release));
  assert.ok(workflow.includes(release));
  assert.match(workflow, /https:\/\/study\.pwmax\.live\/api\/infinity-ui-version/);
});

test("Khazana home mirrors PW's grouped course catalogue, not four subject-cover placeholders", () => {
  const home = readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url), "utf8");
  assert.match(panel, /<KhazanaCourseHome/);
  assert.match(panel, /onViewSubject=\{openSubject\}/);
  assert.match(panel, /onOpenCourse=\{openCourse\}/);
  assert.match(panel, /<KhazanaCourseTile/);
  for (const label of [
    "All Courses", "Browse By Teachers", "View All",
    "Search courses or teachers", "Filter subjects",
    "Filter teachers", "Filter course type", "Filter year", "Filter batch"
  ]) assert.ok(home.includes(label), "Expected functional home control: " + label);
  assert.match(home, /setTeacher\(/);
  assert.match(home, /setSubjectId\(/);
  assert.match(home, /setYear\(/);
  assert.match(home, /onClick=\{onOpen\}/);
  assert.doesNotMatch(home, /localStorage|sessionStorage|Bearer\s/);
  const parsed = ts.createSourceFile("KhazanaCourseHome.tsx",
    home, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const errors = parsed.parseDiagnostics.map(e =>
    ts.flattenDiagnosticMessageText(e.messageText, "\\n"));
  assert.deepEqual(errors, [], "Teacher/course home must parse as valid TSX");
});

test("real course metadata requests prioritize public chapters, retain backend/snapshot fallback", () => {
  assert.match(panel, /preferPublic \|\| level === "subtopics" \|\| level === "contents"/);
  assert.match(panel, /fetchPublicKhazanaCatalog\(level, path, page, signal\)/);
  assert.match(panel, /level !== "overview" && \(preferPublic \|\| level === "subtopics" \|\| level === "contents"\)/,
    "Only supported KhazanaLevel values can be passed to the public catalogue helper");
  assert.match(panel, /getInfinityCatalog\(batchId, "chapters"/);
  assert.match(panel, /setCourseGroups\(/);
  assert.match(panel, /setPath\(\[path\[0\], \{ id: subject.id, title: subject.title \}, \{ id: course.id/);
});

test("Khazana subjects render stacked teacher rows, not single subject cover boxes or just five courses", () => {
  const home = readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/infinityLearning.css", import.meta.url), "utf8");
  for (const needle of ["ilm-khazana-banner", "ilm-khazana-sections", "ilm-khazana-group", "TeacherCourseRow", "KhazanaCourseTile"]) {
    assert.ok(home.includes(needle), "Missing Khazana course row: " + needle);
  }
  assert.match(home, /filtered\.length/);
  assert.match(home, /<TeacherCourseRow courses=\{filtered\}/);
  assert.doesNotMatch(home, /filtered\.slice\(0,\s*5\)/, "All first-page teacher cards should be browsable");
  assert.match(home, /scrollBy\(/, "Teacher row arrows must scroll the cards");
  assert.match(home, /onOpenCourse\(subject, course\)/);
  assert.match(css, /\.ilm-khazana-card-row\{display:flex;overflow-x:auto/);
  assert.match(css, /\.ilm-course-row-item\{flex:0 0/);
  assert.ok(css.includes("@media(max-width:540px)"), "Mobile teacher cards must be responsive");
});

test("Khazana course tiles avoid unreachable chapters branch after a separate chapters render", () => {
  assert.match(panel, /level === "chapters" && shownItems\.length > 0/);
  assert.match(panel, /shownItems\.length > 0 && level !== "chapters"/);
  assert.doesNotMatch(panel,
    /level === "chapters" \|\| level === "topics" \|\| level === "subtopics"/,
    "TypeScript TS2367: chapters is impossible after level !== chapters");
  assert.match(panel, /level === "subjects" \? "ilm-subject-grid" : "ilm-tile-grid"/);
});

test("Khazana course cards fit the Study panel and remain readable like the screenshot", () => {
  const css = readFileSync(new URL("../components/infinityLearning.css", import.meta.url), "utf8");
  const home = readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url), "utf8");
  assert.match(css, /\.ilm-khazana-home\{width:100%;overflow-x:clip\}/);
  assert.match(css, /\.ilm-course-carousel\{position:relative;width:100%;overflow:hidden\}/);
  assert.match(css, /\.ilm-khazana-card-row\{[\s\S]*?overflow-x:auto/);
  assert.match(css, /\.ilm-course-row-item\{[\s\S]*?max-width:245px/);
  assert.match(css, /\.ilm-carousel-controls\{[\s\S]*?pointer-events:none/);
  assert.match(css, /\.ilm-carousel-controls button\{[\s\S]*?pointer-events:auto/);
  assert.match(css, /@media\(max-width:560px\)/);
  assert.match(home, /<TeacherCourseRow courses=\{filtered\}/);
  assert.match(home, /<div className="ilm-teacher-row">/);
});
