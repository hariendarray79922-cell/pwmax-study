import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isApprovedPublicAssessment } from "../lib/public-assessment-cdn.ts";

const batch="a".repeat(24),id="b".repeat(24),qid="c".repeat(24);
const makePayload=()=>({
 success:true,source:"r2-cdn-preview",flow:"cdn-preview",
 batchId:batch,testId:id,kind:"dpp",mappingId:"",
 questionCount:1,answerKeyReady:true,previewCached:true,
 data:{
  v:1,k:"d",i:id,b:batch,n:"Sample DPP",lg:"English",du:20,r:1,
  q:[{i:qid,q:{en:"2+2?"},o:[{i:"opt-1",t:{en:"4"}},{i:"opt-2",t:{en:"5"}}],a:["opt-1"],s:{en:"Answer is 4"},v:"https://example.com/solution.mpd"}]
 }
});
test("same-bucket CDN Preview with Q+answers+solutions is accepted for local Test/DPP",()=>{
 const payload=makePayload();
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"dpp"),true);
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"test"),false);
});
test("public CDN file refuses user identity, mapping and submitted answers",()=>{
 let payload=makePayload();payload.mappingId="student-mapping";
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"dpp"),false);
 payload=makePayload();payload.data.mp="secret";
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"dpp"),false);
 payload=makePayload();payload.data.q[0].u=["student-selected"];
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"dpp"),false);
 payload=makePayload();payload.submitted=true;
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"dpp"),false);
});
test("empty/non-preview CDN objects never trigger local precomputed Result",()=>{
 const payload=makePayload();payload.data.r=0;
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"dpp"),false);
 payload.data.r=1;delete payload.data.q[0].a;
 assert.equal(isApprovedPublicAssessment(payload,batch,id,"dpp"),false);
});
test("one-click OPEN tries direct CDN before calling Worker; same Preview goes into memory",()=>{
 const source=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
 const request=source.slice(source.indexOf("async function getTestJson("),source.indexOf("// No localStorage payload cache."));
 assert.match(request,/body\?\.action === "OPEN"/);
 assert.ok(request.indexOf("tryApprovedAssessmentCdn(params)")<request.indexOf("const path = `/api/gettestjson?"));
 assert.match(source,/payload\?\.source === "r2-cdn-preview"/);
 assert.match(source,/Local result generated instantly from cached Preview/);
});
