import test from "node:test";
import assert from "node:assert/strict";
import { readStudyVpsScheduleAttachments } from "../lib/study-vps-metadata.ts";

const batchId = "a".repeat(24), batchSubjectId = "b".repeat(24), sourceId = "c".repeat(24);
const scheduleId = "d".repeat(24), chapterId = "e".repeat(24), testId = "f".repeat(24);
const dppId = "1".repeat(24);
function homework(name = "Revision 03.pdf") {
  return {
    batchSubjectId, status:"Active", actions:["Open", "Download", "Print"],
    attachmentIds:[{status:"Active", type:"document", name, baseUrl:"https://static.pw.live/", key:"files/" + name}]
  };
}
async function read(t, detail, {marker=true, metadataOnly=false, subject=batchSubjectId} = {}) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).pathname, `/v1/batches/${batchId}/subject/${subject}/schedule/${scheduleId}/schedule-details`);
    assert.equal(options.credentials, "omit");
    return Response.json({success:true, metadataOnly, batchId, data:{
      _id:scheduleId, batchId, batchSubjectId, subject:{_id:sourceId}, chapterId, ...detail
    }}, {headers: marker ? {"X-PWMAX-Public-Metadata":"1"} : {}});
  });
  return (await readStudyVpsScheduleAttachments(batchId, subject, scheduleId)).items;
}

test("active document with homework actions but no available flag yields exactly one PDF", async t => {
  const items = await read(t, {hasAttachment:true, homeworkIds:[homework()], exerciseIds:[], dpp:{}});
  assert.equal(items.length,1);
  assert.equal(items[0].title,"Revision 03.pdf");
  assert.equal(items[0].url,"https://static.pw.live/files/Revision%2003.pdf");
  assert.equal(items[0].kind,"note");
});

test("nested DPP resources keep the distinct exercise, subject and test identifiers", async t => {
  const items = await read(t, {dpp:{homeworkIds:[homework("practice.pdf")], exerciseIds:[
    {available:true, content:[{contentId:dppId, exerciseId:{_id:testId, name:"Practice"}}]}
  ]}}, {subject:sourceId});
  assert.deepEqual(items.map(r=>r.kind),["dpp_pdf","dpp_test"]);
  const quiz = items[1];
  assert.deepEqual([quiz.testId,quiz.dppId,quiz.batchSubjectId,quiz.sourceSubjectId,quiz.chapterId],
    [testId,dppId,batchSubjectId,sourceId,chapterId]);
});

test("an empty schedule has no placeholder files",async t=>{
  assert.deepEqual(await read(t,{homeworkIds:[], exerciseIds:[], dpp:{}}),[]);
});

for (const scenario of ["unmarked","metadata only","denied","wrong host","no download","unavailable"]) {
  test("does not expose file links for " + scenario, async t=>{
    const hw = homework();
    if (scenario === "denied") hw.authorized = false;
    if (scenario === "wrong host") hw.attachmentIds[0].baseUrl = "https://example.org/";
    if (scenario === "no download") hw.actions = ["Open"];
    if (scenario === "unavailable") hw.attachmentIds[0].available = false;
    const items = await read(t,{homeworkIds:[hw]}, {marker:scenario !== "unmarked",metadataOnly:scenario === "metadata only"});
    assert.ok(items.every(item=>!item.url));
  });
}
test("rejects schedule from a different subject",async t=>{
  await assert.rejects(read(t,{homeworkIds:[homework()]},{subject:"2".repeat(24)}));
});
