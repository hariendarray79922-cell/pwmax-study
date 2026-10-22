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
test("an old publicly cached full Preview MUST be rejected, even without user details",()=>{
  const unsafe=makeSafe();
  unsafe.source="r2-cdn-preview";
  unsafe.flow="cdn-preview";
  unsafe.answerKeyReady=true;
  unsafe.previewCached=true;
  unsafe.data.r=1;
  unsafe.data.q[0].a=["opt-1"];
  unsafe.data.q[0].s={en:"Answer is 4"};
  assert.equal(isApprovedPublicAssessment(unsafe,batch,id,"dpp"),false);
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
test("OPEN asks qcdn first; PW Submit remains authenticated and never a local-only bypass",()=>{
  const src=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const open=src.slice(src.indexOf("async function getTestJson("),src.indexOf("// No localStorage payload cache."));
  const submit=src.slice(src.indexOf("const submitWithPreview = useCallback("),src.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
  assert.match(open,/body\?\.action === "OPEN"/);
  assert.ok(open.indexOf("tryApprovedAssessmentCdn(params)")<open.indexOf("const path = `/api/gettestjson?"));
  assert.doesNotMatch(src,/payload\?\.source === "r2-cdn-preview"/);
  assert.doesNotMatch(submit,/if \(previewReady && submittedPreviewRef\.current\)/);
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

test("opening CDN Questions must still submit selected student responses to Worker", () => {
  const src=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const submit=src.slice(src.indexOf("const submitWithPreview = useCallback("),src.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
  assert.match(submit,/submitBody\.action = "submit"/);
  assert.match(submit,/const preview = await getTestJson\(submitParams, submitBody\)/);
  assert.doesNotMatch(submit,/previewReady && submittedPreviewRef\.current/);
});
