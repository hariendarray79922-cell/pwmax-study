import test from "node:test";
import assert from "node:assert/strict";
import {tryPublicTopicsPilot} from "../lib/public-topics-pilot.ts";

const B="a".repeat(24), S="b".repeat(24), T="c".repeat(24);
const base="/api/subject-topics?batchId="+B+"&batchSubjectId="+S+"&batchTagType=UNITS&page=1&limit=100";
const oldFetch=globalThis.fetch,oldWindow=globalThis.window;
function windowMock(enabled=true) {
  const session=new Map();
  globalThis.window={location:{search:enabled?"?publicSubjectsPilot=1":"?publicSubjectsPilot=0"},
    sessionStorage:{getItem:k=>session.get(k)||null,setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)}};
}
function payload(){
 return {success:true,batchId:B,subjectId:S,batchTagType:"UNITS",hasMore:false,
  items:[{_id:T,name:"Electric Charges",notes:33,exercises:11,videos:22,lectureVideos:22}]};
}
test.after(()=>{globalThis.fetch=oldFetch;globalThis.window=oldWindow});
test("explicit opt-out: use existing API without staging call",async()=>{
  windowMock(false);
  let calls=0;globalThis.fetch=async()=>{calls++;throw Error("unexpected")};
  assert.equal(await tryPublicTopicsPilot(base),null);
  assert.equal(calls,0);
});
test("R2 first public topics, sensitive keys discarded",async()=>{
  windowMock();
  const calls=[];
  globalThis.fetch=async url=>{calls.push(url);return {ok:true,json:async()=>payload()}};
  const r=await tryPublicTopicsPilot(base);
  assert.equal(r.items[0].name,"Electric Charges");
  assert.equal(r.items[0].notes,33);
  assert.equal(r.items[0].answerKey,undefined);
  assert.equal(r.items[0].fileUrl,undefined);
  assert.equal(calls.length,1);
  assert.match(calls[0],/stage-r2\.pwmax\.live/);
});
test("Reject unsafe source rows containing hidden answer or media links",async()=>{
  windowMock();let calls=0;
  globalThis.fetch=async()=>{
    calls++;
    return {ok:true,json:async()=>({...payload(),items:[{...payload().items[0],answerKey:"PRIVATE"}]})};
  };
  assert.equal(await tryPublicTopicsPilot(base),null);
  assert.equal(calls,2);
});
test("R2 404 or unsafe -> VPS, then existing API fallback",async()=>{
  windowMock();
  let i=0;
  globalThis.fetch=async()=>++i===1?{ok:false,status:404}:{ok:true,json:async()=>payload()};
  assert.equal((await tryPublicTopicsPilot(base)).items.length,1);
  assert.equal(i,2);
  i=0;
  globalThis.fetch=async()=>({ok:false,status:503});
  assert.equal(await tryPublicTopicsPilot(base),null);
});
test("Reject truncation, wrong batch, wrong topic tag and pagination",async()=>{
  windowMock();let count=0;
  globalThis.fetch=async()=>{count++;return {ok:true,json:async()=>({...payload(),hasMore:true})}};
  assert.equal(await tryPublicTopicsPilot(base),null);
  assert.equal(count,2);
  assert.equal(await tryPublicTopicsPilot(base.replace("page=1","page=2")),null);
  assert.equal(await tryPublicTopicsPilot(base.replace("limit=100","limit=30")),null);
  assert.equal(await tryPublicTopicsPilot(base.replace(B,"not-a-batch")),null);
  assert.equal(count,2);
});

test("Public topics CDN on by default, while retaining explicit opt-out",async()=>{
  windowMock();
  globalThis.window.location.search="";
  let called=0;
  globalThis.fetch=async()=>{called++;return {ok:true,json:async()=>payload()};};
  assert.equal((await tryPublicTopicsPilot(base)).items.length,1);
  assert.equal(called,1);
});


test("Changing batches never serves first batch chapters, even if R2 returns stale data",async()=>{
  windowMock();
  const otherBatch="d".repeat(24), otherSubject="e".repeat(24), otherTopic="f".repeat(24);
  const otherPath=base.replace(B,otherBatch).replace(S,otherSubject);
  const calls=[];
  globalThis.fetch=async(uri)=>{
    const url=String(uri); calls.push(url);
    const isR2=url.includes("stage-r2");
    const p=isR2?payload():{
      success:true,batchId:otherBatch,subjectId:otherSubject,
      batchTagType:"UNITS",hasMore:false,
      items:[{_id:otherTopic,name:"New batch chapter"}]
    };
    return {ok:true,json:async()=>p};
  };
  const fresh=await tryPublicTopicsPilot(otherPath);
  assert.equal(fresh.batchId,otherBatch);
  assert.equal(fresh.subjectId,otherSubject);
  assert.equal(fresh.items[0].id,otherTopic);
  assert.equal(fresh.items[0].name,"New batch chapter");
  assert.equal(calls.length,2);
  assert.ok(calls.every(uri=>uri.includes("/"+otherBatch+"/"+otherSubject+"/UNITS.json")));
});

test("No valid content for a new batch returns null, not the previous batch's chapters",async()=>{
  windowMock();
  const otherPath=base.replace(B,"d".repeat(24)).replace(S,"e".repeat(24));
  let count=0;
  globalThis.fetch=async()=>{count++;return {ok:true,json:async()=>payload()};};
  assert.equal(await tryPublicTopicsPilot(otherPath),null);
  assert.equal(count,2);
});
