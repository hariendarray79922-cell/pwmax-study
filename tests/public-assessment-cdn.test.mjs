import test from "node:test";
import assert from "node:assert/strict";
import { isApprovedPublicAssessment, tryApprovedAssessmentCdn } from "../lib/public-assessment-cdn.ts";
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
