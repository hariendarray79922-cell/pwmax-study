import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tryDirectPublicTestIndex, validatePublicTestIndex } from "../lib/public-test-index.ts";

const BATCH = "b".repeat(24), FIRST = "a".repeat(24), SECOND = "c".repeat(24);
const HASH = "f".repeat(64);
function sample(batchId = BATCH) {
  const rows = [
    {_id:FIRST,id:FIRST,name:"Unit Test 1",slug:"unit-test-1",type:"TEST",currentType:"",
     totalQuestions:40,totalMarks:160,maxDuration:60,startTime:"",endTime:"",maxStartTime:""},
    {_id:SECOND,id:SECOND,name:"NEET Practice",slug:"neet-practice",type:"TEST",currentType:"",
     totalQuestions:90,totalMarks:360,maxDuration:180,startTime:"",endTime:"",maxStartTime:""}
  ];
  return {success:true,source:"pwmax-public-test-list-r2-v1",batchId,kind:"tests",
    items:rows,data:rows,count:2,hasMore:false,meta:{version:1,hash:HASH}};
}
test("Public Test List is sanitized and scoped to exact batch", () => {
  const result=validatePublicTestIndex(sample(),BATCH);
  assert.equal(result?.tests.length,2);
  assert.equal(result?.tests[0]._id,FIRST);
  assert.equal(validatePublicTestIndex(sample(), "d".repeat(24)),null);
  assert.equal(validatePublicTestIndex({...sample(),hasMore:true},BATCH),null);
  assert.equal(validatePublicTestIndex({...sample(),count:3},BATCH),null);
  assert.equal(validatePublicTestIndex({...sample(),source:"unexpected"},BATCH),null);
  assert.equal(validatePublicTestIndex({...sample(),items:[]},BATCH),null);
  assert.equal(validatePublicTestIndex({...sample(),meta:{version:1,hash:"oops"}},BATCH),null);
  const potentiallyTruncated=sample();
  potentiallyTruncated.items=Array.from({length:30},(_,i)=>({...sample().items[0],id:i.toString(16).padStart(24,"0"),_id:i.toString(16).padStart(24,"0")}));
  potentiallyTruncated.count=30;
  assert.equal(validatePublicTestIndex(potentiallyTruncated,BATCH),null);
});
test("Reject all student, result, and answer metadata",()=>{
  const first=sample();
  first.items[0].answerKey="private";
  assert.equal(validatePublicTestIndex(first,BATCH),null);
  const second=sample();
  second.items[1].attemptStatus="finished";
  assert.equal(validatePublicTestIndex(second,BATCH),null);
  const third=sample();
  third.items[0].userId="u123";
  assert.equal(validatePublicTestIndex(third,BATCH),null);
  const fourth=sample();
  fourth.items[0].id="wrong";
  assert.equal(validatePublicTestIndex(fourth,BATCH),null);
});
test("Only direct R2 is requested, never VPS or a Worker", async()=>{
  const old=globalThis.fetch; const calls=[];
  globalThis.fetch=async (url, options)=>{
    calls.push({url,options});
    return {ok:true,json:async()=>sample()};
  };
  try{
    const response=await tryDirectPublicTestIndex(BATCH);
    assert.equal(response.tests.length,2);
    assert.equal(calls.length,1);
    assert.equal(calls[0].url,"https://stage-r2.pwmax.live/public/metadata/"+BATCH+"/tests.json");
    assert.equal(calls[0].options.credentials,"omit");
    assert.equal(calls[0].options.cache,"default");
  } finally {globalThis.fetch=old;}
});
test("R2 404 fails back without contacting VPS",async()=>{
  const old=globalThis.fetch;const calls=[];
  globalThis.fetch=async url=>{calls.push(url);return{ok:false,status:404}};
  try{assert.equal(await tryDirectPublicTestIndex(BATCH),null);assert.equal(calls.length,1);}
  finally{globalThis.fetch=old;}
});
test("Application uses direct R2-first on Test tab, retains safe private fallback",()=>{
  const file=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");
  assert.match(file,/tryDirectPublicTestIndex\(id, signal\)/);
  assert.match(file,/\/api\/batch-tests\?batchId=/);
  const pilot=readFileSync(new URL("../lib/public-subjects-pilot.ts",import.meta.url),"utf8");
  const topics=readFileSync(new URL("../lib/public-topics-pilot.ts",import.meta.url),"utf8");
  assert.doesNotMatch(pilot,/stage-data\.pwmax\.live/);
  assert.doesNotMatch(topics,/stage-data\.pwmax\.live/);
});
