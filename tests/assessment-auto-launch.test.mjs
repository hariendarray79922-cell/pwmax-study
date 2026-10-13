import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {assessmentLaunchKey, markAssessmentClick, consumeAssessmentClick} from "../lib/assessment-launch-intent.ts";

const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const dpp=read("app/study/batches/[batchId]/subjects/[subjectSlug]/[topicId]/page.tsx");
const batch=read("app/study/batches/[batchId]/page.tsx");
const testPage=read("app/study/tests/[testId]/page.tsx");
const css=read("app/globals.css");
function storage(){const m=new Map();return{getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}}

test("a real card click is a scoped, one-time start intent; refresh/deep link is not",()=>{
 const db=storage(),batchId="batch1",testId="test1",key=assessmentLaunchKey(batchId,testId);
 assert.equal(consumeAssessmentClick(db,batchId,testId,1000),false);
 markAssessmentClick(db,batchId,testId,1000);
 assert.equal(consumeAssessmentClick(db,batchId,"other",1005),false);
 assert.equal(consumeAssessmentClick(db,batchId,testId,1005),true);
 assert.equal(db.getItem(key),null);
 assert.equal(consumeAssessmentClick(db,batchId,testId,1006),false);
});

test("launch intent expires quickly and cannot be replayed",()=>{
 const db=storage();
 markAssessmentClick(db,"b","t",1000);
 assert.equal(consumeAssessmentClick(db,"b","t",1000+121000),false);
 assert.equal(consumeAssessmentClick(db,"b","t",1000+122000),false);
});

test("all DPP green CTA labels stay START; card click marks launch",()=>{
 assert.match(dpp,/const buttonLabel = "START"/);
 assert.match(dpp,/markAssessmentClick\(sessionStorage, apiBatchId, testId\)/);
 assert.match(dpp,/onClick=\{\(\) => openDpp\(item\)\}/);
 assert.match(dpp,/\.load-more\{[^}]*background:#2563eb/);
});

test("batch Test card click also marks intent, then navigates",()=>{
 assert.match(batch,/pwmax:clicked-assessment:v1:/);
 assert.match(batch,/router\.push\(\s*\`\/study\/tests\//);
});

test("202 after a real click automatically submits exactly one Start or Resume POST",()=>{
 const body=testPage.slice(testPage.indexOf("async function bootstrap()"),testPage.indexOf("const submitWithPreview = useCallback("));
 assert.match(body,/if \(result\.res\.status === 202\)/);
 assert.match(body,/consumeAssessmentClick\(sessionStorage, batchId, testId\)/);
 assert.match(body,/autoStartFromClickRef\.current = true/);
 assert.match(body,/await prepareAttempt\(neededAction\)/);
 assert.match(body,/if \(!returnReviewGrant && !reviewReturnRef\.current\)/);
 assert.match(testPage,/async function prepareAttempt\(confirmedAction\?: "START" \| "RESUME"\)/);
 assert.match(testPage,/action: requestedAction/);
 assert.match(testPage,/getTestJson\(params, \{/);
 assert.doesNotMatch(body,/action: "START"/);
});

test("blue Load More buttons preserve disabled, hover and mobile layout",()=>{
 for(const c of [".load-more",".pwb-load-more",".announcement-load-more",".study-announcement-loadmore"])
   assert.ok(css.includes(c),c);
 assert.match(css,/background: #2563eb !important/);
 assert.match(css,/background: #1d4ed8 !important/);
 assert.match(dpp,/disabled=\{state\.loadingMore\}/);
 assert.match(dpp,/loadTab\(activeTab, state\.page \+ 1, true, true\)/);
});
