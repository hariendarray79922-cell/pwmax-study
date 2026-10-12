import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

function file(path){return readFileSync(new URL("../"+path,import.meta.url),"utf8")}
const study=file("app/study/page.tsx");
const sidebar=file("components/StudySidebar.tsx");
const shared=file("components/StudySidebarShared.tsx");
const globalSide=file("components/GlobalStudySidebar.tsx");
const layout=file("app/layout.tsx");
const css=file("app/globals.css");
const batch=file("app/study/batches/[batchId]/page.tsx");
const tracker=file("app/tracker/page.tsx");
const tests=file("app/study/test-series/page.tsx");

test("Study home removes all shortcut cards, but preserves schedule and View All Subjects",()=>{
  assert.doesNotMatch(study,/<section className="study-offerings"/);
  assert.doesNotMatch(study,/<span className="study-offer-copy">/);
  assert.match(study,/View All Subjects/);
  assert.match(study,/onClick=\{openAllBatchClasses\}/);
  assert.match(study,/Weekly Schedule/);
  assert.match(study,/className="date-notification-row"/);
  assert.match(study,/onClick=\{openDatePicker\}/);
  assert.match(study,/openStudyAnnouncements\(\)/);
});
test("No shared site sidebar is mounted; page helpers do not render sidebar",()=>{
  assert.doesNotMatch(layout,/<GlobalStudySidebar\s*\/>/);
  assert.match(sidebar,/return null/);
  assert.match(shared,/return null/);
  assert.match(globalSide,/return null/);
  assert.match(css,/PWMAX_NO_SITE_SIDEBARS_20261013/);
  assert.match(css,/\.app > \.main/);
  assert.match(css,/\.pw-page \.pw-mobile-menu/);
});
test("View All Subjects opens the normal batch route, not embedded classes-only page",()=>{
  const scope=study.slice(study.indexOf("function openAllBatchClasses()"),study.indexOf("function openAllBatchTests()"));
  assert.match(scope,/router\.push\(\`\/study\/batches\/\$\{encodeURIComponent\(batchId\)\}\`/);
  assert.match(scope,/writeSelected\(batch\)/);
  assert.doesNotMatch(scope,/openBatchFocus\("subjects"\)|setShowBatchDetail\(true\)/);
});
test("Full batch detail starts on Description and retains Classes, Tests and Infinity",()=>{
  assert.match(batch,/const focusedTab: TabKey = embeddedFocus === "tests" \? "tests" : embeddedFocus === "subjects" \? "classes" : "description"/);
  assert.match(batch,/type TabKey = "description" \| "classes" \| "tests" \| "infinity"/);
  assert.match(batch,/openTab\("description"\)|description/);
  assert.match(batch,/openTab\("infinity"\)|infinityUnavailable/);
});
test("Tracker and Test Series remain Coming Soon with no third party embed",()=>{
 assert.match(tracker,/title="PWMAX Tracker"/);
 assert.match(tests,/title="Test Series"/);
 assert.doesNotMatch(tests,/<iframe/);
});
