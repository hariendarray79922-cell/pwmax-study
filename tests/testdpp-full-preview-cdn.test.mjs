import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isApprovedPublicAssessment } from "../lib/public-assessment-cdn.ts";

const batch="a".repeat(24),id="b".repeat(24),qid="c".repeat(24);
const makeSafe=()=>({
  success:true,source:"r2-public-questions",flow:"cdn-questions-attempt-public",
  batchId:batch,testId:id,kind:"dpp",mappingId:"",
  questionCount:1,answerKeyReady:false,previewCached:false,
  data:{v:1,k:"d",i:id,b:batch,n:"Sample DPP",lg:"English",r:0,
    q:[{i:qid,q:{en:"2+2?"},o:[{i:"opt-1",t:{en:"4"}},{i:"opt-2",t:{en:"5"}}]}]}
});

test("same R2 bucket exposes only safe question snapshots over CDN",()=>{
  const safe=makeSafe();
  assert.equal(isApprovedPublicAssessment(safe,batch,id,"dpp"),true);
  assert.equal(isApprovedPublicAssessment(safe,batch,id,"test"),false);
});
test("full public Preview needs explicit operator practice opt-in",()=>{
  const unsafe=makeSafe();
  unsafe.source="r2-cdn-preview";
  unsafe.flow="cdn-preview";
  unsafe.answerKeyReady=true;
  unsafe.previewCached=true;
  unsafe.data.r=1;
  unsafe.data.q[0].a=["opt-1"];
  unsafe.data.q[0].s={en:"Answer is 4"};
  const previous=process.env.NEXT_PUBLIC_PWMAX_PUBLIC_PRACTICE_PREVIEW;
  try {
    process.env.NEXT_PUBLIC_PWMAX_PUBLIC_PRACTICE_PREVIEW="0";
    assert.equal(isApprovedPublicAssessment(unsafe,batch,id,"dpp"),false);
    process.env.NEXT_PUBLIC_PWMAX_PUBLIC_PRACTICE_PREVIEW="1";
    assert.equal(isApprovedPublicAssessment(unsafe,batch,id,"dpp"),true);
    unsafe.mappingId="some-other-student";
    assert.equal(isApprovedPublicAssessment(unsafe,batch,id,"dpp"),false);
  } finally {
    if(previous===undefined) delete process.env.NEXT_PUBLIC_PWMAX_PUBLIC_PRACTICE_PREVIEW;
    else process.env.NEXT_PUBLIC_PWMAX_PUBLIC_PRACTICE_PREVIEW=previous;
  }
});
test("never accept metadata, marked answers, solution videos or nested solution IDs",()=>{
  let x=makeSafe();x.mappingId="student-mapping";
  assert.equal(isApprovedPublicAssessment(x,batch,id,"dpp"),false);
  x=makeSafe();x.data.q[0].a=["opt-1"];
  assert.equal(isApprovedPublicAssessment(x,batch,id,"dpp"),false);
  x=makeSafe();x.data.q[0].v="https://example.com/solution.mpd";
  assert.equal(isApprovedPublicAssessment(x,batch,id,"dpp"),false);
  x=makeSafe();x.data.q[0].q={en:"question",correctAnswer:"opt-1"};
  assert.equal(isApprovedPublicAssessment(x,batch,id,"dpp"),false);
  x=makeSafe();x.submitted=true;
  assert.equal(isApprovedPublicAssessment(x,batch,id,"dpp"),false);
});
test("OPEN asks qcdn first; genuine PW Submit remains the fallback",()=>{
  const src=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const open=src.slice(src.indexOf("async function getTestJson("),src.indexOf("// No localStorage payload cache."));
  const submit=src.slice(src.indexOf("const submitWithPreview = useCallback("),src.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
  assert.match(open,/body\?\.action === "OPEN"/);
  assert.ok(open.indexOf("tryApprovedAssessmentCdn(params)")<open.indexOf("const path = `/api/gettestjson?"));
  assert.match(src,/payload\?\.source === "r2-cdn-preview"/);
  assert.match(submit,/publicPracticePreviewRef\.current \|\| Boolean\(reviewProofRef\.current\)/);
  assert.match(submit,/const preview = await getTestJson\(submitParams, submitBody\)/);
  assert.match(submit,/isConfirmedAssessmentSubmit\(preview\.data\)/);
});

test("CDN Questions may carry safe duration in minutes; unsafe durations are rejected", () => {
  const safe=makeSafe();
  safe.data.du=180;
  assert.equal(isApprovedPublicAssessment(safe,batch,id,"dpp"),true);
  for (const du of [-1,0,1.5,1441,"180",null]) {
    const x=makeSafe();x.data.du=du;
    assert.equal(isApprovedPublicAssessment(x,batch,id,"dpp"),false);
  }
});

test("Q-only CDN still submits to Worker; only practice/verified Review may skip", () => {
  const src=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const submit=src.slice(src.indexOf("const submitWithPreview = useCallback("),src.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
  assert.match(submit,/submitBody\.action = "submit"/);
  assert.match(submit,/const preview = await getTestJson\(submitParams, submitBody\)/);
  assert.match(submit,/const canReusePreview = previewReady/);
  assert.match(submit,/publicPracticePreviewRef\.current \|\| Boolean\(reviewProofRef\.current\)/);
});
