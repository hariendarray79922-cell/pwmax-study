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
test("Study sidebar is restored while Tracker, Test Series and Digital Books remain hidden",()=>{
  assert.match(layout,/<GlobalStudySidebar\s*\/>/);
  assert.match(study,/<StudySidebar open=\{sideOpen\}/);
  assert.match(sidebar,/className=\{open\?"pws-side open":"pws-side"\}/);
  assert.match(globalSide,/className=\{open \? "gss-side open" : "gss-side"\}/);
  assert.match(globalSide,/body\.pwmax-shared-sidebar\{margin-left:256px/);
  assert.doesNotMatch(css,/PWMAX_NO_SITE_SIDEBARS_20261013/);
  // Profile and Donate Batch are covered by the global sidebar.
  assert.match(shared,/return null/);
  for(const source of [sidebar,globalSide]){
    const slice=source.slice(source.indexOf("const items: "),source.indexOf("  return (",source.indexOf("const items: ")));
    for(const label of ["Study","Batches","My Batches","Join Telegram","Donate Batch","Contact Us"])
      assert.ok(slice.includes(`label:"${label}"`)||slice.includes(`label: "${label}"`),`Missing ${label}`);
    for(const hidden of ["Tracker","Test Series","Digital Books"])
      assert.ok(!slice.includes(`label:"${hidden}"`)&&!slice.includes(`label: "${hidden}"`),`Hidden sidebar link returned: ${hidden}`);
  }
});
test("View All Subjects opens the normal batch route, not embedded classes-only page",()=>{
  const scope=study.slice(study.indexOf("function openAllBatchClasses()"),study.indexOf("function openAllBatchTests()"));
  assert.match(scope,/router\.push\(\`\/study\/batches\/\$\{encodeURIComponent\(batchId\)\}\`/);
  assert.match(scope,/writeSelected\(batch\)/);
  assert.doesNotMatch(scope,/openBatchFocus\("subjects"\)|setShowBatchDetail\(true\)/);
});
test("Full batch detail starts on Description, retains Classes and Tests, and shows disabled Infinity",()=>{
  assert.match(batch,/const focusedTab: TabKey = embeddedFocus === "tests" \? "tests" : embeddedFocus === "subjects" \? "classes" : "description"/);
  assert.match(batch,/type TabKey = "description" \| "classes" \| "tests" \| "infinity"/);
  assert.match(batch,/openTab\("description"\)|description/);
  assert.match(batch,/<button\s+type="button"\s+className="batch-tab batch-tab-disabled"\s+disabled\s+aria-disabled="true"\s+title="Infinity Learning is temporarily unavailable"\s*>\s*♾️ Infinity Learning\s*<\/button>/);
  assert.doesNotMatch(batch,/openTab\("infinity"\)/);
});
test("Tracker and Test Series remain Coming Soon with no third party embed",()=>{
 assert.match(tracker,/title="PWMAX Tracker"/);
 assert.match(tests,/title="Test Series"/);
 assert.doesNotMatch(tests,/<iframe/);
});

test("Study and Batch attachments use the VPS-only handler without private API fallback",()=>{
  for(const source of [study,batch]){
    assert.match(source,/import\s*\{[^}]*\breadStudyVpsScheduleAttachments\b[^}]*\}\s*from\s*["'][^"']*study-vps-metadata["']/);
    assert.match(source,/await readStudyVpsScheduleAttachments\(batchId, subjectId, scheduleRowId(?:, controller\.signal)?\)/);
    assert.doesNotMatch(source,/\breadStudyScheduleAttachmentMetadata\b/);
  }
  const metadata=file("lib/study-vps-metadata.ts");
  assert.match(metadata,/export function readStudyVpsScheduleAttachments\([^\n]*\)\s*\{\s*return readAttachmentMetadata\(batchId, subjectId, scheduleId, signal, true, true\);\s*\}/);
});
