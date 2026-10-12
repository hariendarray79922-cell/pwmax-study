import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function file(path) {return readFileSync(new URL("../"+path,import.meta.url),"utf8");}
const study=file("app/study/page.tsx");
const sidebar=file("components/StudySidebar.tsx");
const tracker=file("app/tracker/page.tsx");
const tests=file("app/study/test-series/page.tsx");
const css=file("app/study/study.css");
const offerings=study.slice(study.indexOf('<section className="study-offerings"'),study.indexOf('<h3 className="section-title">Weekly Schedule'));

test("Study homepage keeps only the two unmarked offering cards",()=>{
  assert.match(offerings,/\bSubjects<\/b>/);
  assert.match(offerings,/\bDigital Books<\/b>/);
  for(const removed of ["All Tests","Batches","My Batches","PWMAX Tracker","Announcements","Test Series"]){
    assert.doesNotMatch(offerings,new RegExp(">"+removed.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"<"));
  }
  assert.match(study,/View All Subjects/);
  assert.match(study,/onClick=\{openAllBatchClasses\}/);
});
test("Sidebar removes Tracker, Test Series and Digital Books while keeping essential Study links",()=>{
  const items=sidebar.slice(sidebar.indexOf("const items:"),sidebar.indexOf("function activeNavKey("));
  for(const route of ['/tracker','/study/test-series','/study/books']){
    assert.ok(!items.includes(`href:"${route}"`),"Still shown: "+route);
  }
  for(const route of ['/study','/study/batches','/study/mybatches','/contact']){
    assert.ok(items.includes(`href:"${route}"`),"Missing important route: "+route);
  }
});
test("Tracker and Test Series are coming soon without calling Infinity or private API",()=>{
  assert.match(tracker,/FeatureComingSoon/);
  assert.match(tests,/FeatureComingSoon/);
  assert.match(tracker,/title="PWMAX Tracker"/);
  assert.match(tests,/title="Test Series"/);
  assert.doesNotMatch(tracker,/fetch\(|syncTrackerSnapshot|pwthor/);
  assert.doesNotMatch(tests,/fetch\(|<iframe|pwthor/);
});
test("Schedule date and announcement bell keep their working actions but move right, mobile stacks",()=>{
  assert.match(study,/className="date-notification-row"/);
  assert.match(study,/onClick=\{openDatePicker\}/);
  assert.match(study,/onClick=\{\(\) => void openStudyAnnouncements\(\)\}/);
  assert.match(study,/announcementBadgeCount/);
  assert.match(css,/STUDY_LAUNCH_MINIMAL_20261013/);
  assert.match(css,/\.study-card > \.study-top \.date-notification-row \{/);
  assert.match(css,/margin-left:auto!important/);
  assert.match(css,/@media\(max-width:700px\)/);
  assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/);
});
