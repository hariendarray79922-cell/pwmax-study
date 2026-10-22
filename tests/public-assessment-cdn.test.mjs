import test from "node:test";
import assert from "node:assert/strict";
import { isApprovedPublicAssessment, tryApprovedAssessmentCdn, mergePublishedQuestionsWithWorkerContext } from "../lib/public-assessment-cdn.ts";
import { readFileSync } from "node:fs";
const BATCH = "bbbbbbbbbbbbbbbbbbbbbbbb";
const ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const fixture = (kind = "test") => ({
  success: true, source: "r2-approved-public", flow: "storage-hit-attempt-public",
  batchId: BATCH, testId: ID, kind, mappingId: "",
  questionCount: 1, answerKeyReady: false, previewCached: true,
  data: { v: 1, k: kind === "dpp" ? "d" : "t", i: ID, b: BATCH,
    n: "Synthetic only", lg: "English", r: 0,
    q: [{ i: "cccccccccccccccccccccccc", q: "Synthetic?", o: [
      { i: "dddddddddddddddddddddddd", t: "A" },
      { i: "eeeeeeeeeeeeeeeeeeeeeeee", t: "B" }
    ] }]
  }
});

test("approve static no-answer Test and DPP only for exact batch / type / ID", () => {
  assert.equal(isApprovedPublicAssessment(fixture("test"), BATCH, ID, "test"), true);
  assert.equal(isApprovedPublicAssessment(fixture("dpp"), BATCH, ID, "dpp"), true);
  assert.equal(isApprovedPublicAssessment(fixture("test"), BATCH, ID, "dpp"), false);
  assert.equal(isApprovedPublicAssessment(fixture("test"), "ffffffffffffffffffffffff", ID, "test"), false);
  assert.equal(isApprovedPublicAssessment({ ...fixture(), answerKeyReady: true }, BATCH, ID, "test"), false);
  assert.equal(isApprovedPublicAssessment({ ...fixture(), mappingId: "student" }, BATCH, ID, "test"), false);
  assert.equal(isApprovedPublicAssessment({ ...fixture(), reviewProof: "leak" }, BATCH, ID, "test"), false);
  const x=fixture();x.data.q[0].o[0].correctAnswer="secret";
  assert.equal(isApprovedPublicAssessment(x,BATCH,ID,"test"),false);
});

test("CDN helper permits explicit opt-out for emergency rollback", async () => {
  const prev=process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN;
  const original=globalThis.fetch;
  try {
    process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN="0";
    globalThis.fetch=async()=>{throw Error("Opted-out read reached CDN")};
    assert.equal(await tryApprovedAssessmentCdn(new URLSearchParams({batchid:BATCH,testid:ID,source:"batch",mode:"attempt"})),null);
  } finally {
    globalThis.fetch=original;
    if(prev===undefined) delete process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN;
    else process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN=prev;
  }
});

test("opted-in static GET has no auth token/cookie and falls back for unsafe response", async () => {
  const prev=process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN;
  const original=globalThis.fetch;
  process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN="1";
  let calls=0;
  try {
    globalThis.fetch=async (url,init)=>{
      calls++;
      assert.equal(url,"https://qcdn.pwmax.live/public/assessments/"+BATCH+"/test/"+ID+".json");
      assert.equal(init?.credentials,"omit");
      assert.equal(init?.method,"GET");
      assert.equal(init?.headers?.Authorization,undefined);
      return new Response(JSON.stringify(calls===1?fixture():{...fixture(),answerKeyReady:true}),{status:200});
    };
    const params=new URLSearchParams({batchid:BATCH,testid:ID,source:"batch",mode:"attempt"});
    const a=await tryApprovedAssessmentCdn(params);
    assert.equal(a?.res.status,200);
    assert.equal(await tryApprovedAssessmentCdn(params),null);
    assert.equal(calls,2);
    assert.equal(await tryApprovedAssessmentCdn(new URLSearchParams({batchid:BATCH,testid:ID,source:"batch",mode:"review"})),null);
    assert.equal(calls,2);
  } finally {
    globalThis.fetch=original;
    if(prev===undefined) delete process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN;
    else process.env.NEXT_PUBLIC_PWMAX_APPROVED_TESTDPP_CDN=prev;
  }
});

test("actual Test/DPP UI keeps private submit/review actions on original API", () => {
  const src=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  assert.match(src,/tryApprovedAssessmentCdn\(params\)/);
  assert.match(src,/const path = `\/api\/gettestjson\?/);
  assert.match(src,/submitBody\.action = "submit"/);
});


test("after Worker fills a CDN 404, reuse CDN questions but keep student mapping private", () => {
  const worker = {
    ...fixture(), mappingId: "private-student-mapping",
    cohortId: "private-cohort", batchScheduleId: "private-schedule",
    subjectId: "private-subject", data: { ...fixture().data, du: 180 }
  };
  const publicCopy = fixture();
  assert.equal(isApprovedPublicAssessment(publicCopy,BATCH,ID,"test"),true);
  const rehydrated = mergePublishedQuestionsWithWorkerContext(worker,publicCopy);
  assert.ok(rehydrated);
  assert.deepEqual(rehydrated.data.q,publicCopy.data.q);
  assert.equal(rehydrated.mappingId,worker.mappingId);
  assert.equal(rehydrated.cohortId,worker.cohortId);
  assert.equal(rehydrated.batchScheduleId,worker.batchScheduleId);
  assert.equal(rehydrated.subjectId,worker.subjectId);
  assert.equal(rehydrated.data.du,180);
  assert.equal(rehydrated.answerKeyReady,false);
  assert.equal(publicCopy.mappingId,"", "shared CDN object must never get private mapping");
  assert.equal(publicCopy.data.du,undefined);
});

test("do not replace Worker questions if published CDN has stale or different IDs", () => {
  const worker = fixture();
  const stale = fixture();
  stale.data.q[0].i = "different-question";
  assert.equal(mergePublishedQuestionsWithWorkerContext(worker,stale),null);
  assert.equal(mergePublishedQuestionsWithWorkerContext(
    { ...worker, submitted:true },fixture()
  ),null);
  assert.equal(mergePublishedQuestionsWithWorkerContext(
    { ...worker, answerKeyReady:true },fixture()
  ),null);
  assert.equal(mergePublishedQuestionsWithWorkerContext(
    worker,{ ...fixture(), testId:"f".repeat(24) }
  ),null);
});

test("CDN after Worker is retried once; submit and Review stay private", () => {
  const src=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const start=src.indexOf("async function getTestJson(");
  const stop=src.indexOf("// No localStorage payload cache.",start);
  const fn=src.slice(start,stop);
  assert.equal((fn.match(/await tryApprovedAssessmentCdn\(params\)/g)||[]).length,2);
  assert.match(fn,/if \(isQuestionsOpen && res\.ok && data\?\.success === true/);
  assert.match(fn,/mergePublishedQuestionsWithWorkerContext\(/);
  assert.match(fn,/if \(withAttempt\) return \{ res: published\.res, data: withAttempt \}/);
  assert.match(fn,/return \{ res, data \}/);
  assert.match(fn,/body\?\.action === "OPEN"/);
});
