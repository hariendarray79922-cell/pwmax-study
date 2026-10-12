import test from "node:test";
import assert from "node:assert/strict";
import { validatedPublicTestList, tryPublicBatchTestsR2 } from "../lib/public-test-list-r2.ts";
import { readFileSync } from "node:fs";

const BATCH="a".repeat(24), TEST="b".repeat(24);
const list=()=>({success:true,source:"pwmax-public-test-list-r2-v1",batchId:BATCH,
  kind:"tests",count:1,hasMore:false,items:[{
    id:TEST,_id:TEST,name:"Cell Cycle Revision",totalQuestions:45,
    totalMarks:180,maxDuration:60,slug:"cell-cycle",currentType:"MOCK",startTime:"2026-10-13T12:00:00"
  }]});

test("R2 public Test list preserves display fields, no student state",()=>{
 const result=validatedPublicTestList(list(),BATCH);
 assert.equal(result.tests.length,1);
 assert.equal(result.tests[0].title,"Cell Cycle Revision");
 assert.equal(result.tests[0].totalQuestions,45);
 assert.equal(result.tests[0].status,undefined);
 assert.equal(result.tests[0].mappingId,undefined);
});

test("Wrong batch, unknown keys, duplicates, incomplete 30-item page rejected",()=>{
 assert.equal(validatedPublicTestList(list(),"c".repeat(24)),null);
 assert.equal(validatedPublicTestList({...list(),items:[{...list().items[0],token:"SECRET"}]},BATCH),null);
 assert.equal(validatedPublicTestList({...list(),items:[list().items[0],list().items[0]],count:2},BATCH),null);
 const rows=Array.from({length:30},(_,i)=>({id:i.toString(16).padStart(24,"0"),name:"Test "+i}));
 assert.equal(validatedPublicTestList({...list(),items:rows,count:30},BATCH),null);
 assert.equal(validatedPublicTestList({...list(),hasMore:true},BATCH),null);
});

test("R2 GET only; no cookies/VPS; failures leave old API as fallback",async()=>{
 const old=globalThis.fetch;
 try{
  const urls=[];
  globalThis.fetch=async (url,opts)=>{
   urls.push(String(url));
   assert.equal(opts.credentials,"omit");
   assert.equal(opts.cache,"default");
   return {ok:true,json:async()=>list()};
  };
  assert.equal((await tryPublicBatchTestsR2(BATCH)).tests[0].id,TEST);
  assert.deepEqual(urls,["https://stage-r2.pwmax.live/public/metadata/"+BATCH+"/tests.json"]);
  globalThis.fetch=async()=>({ok:false,status:404});
  assert.equal(await tryPublicBatchTestsR2(BATCH),null);
  assert.equal(await tryPublicBatchTestsR2("invalid"),null);
 }finally{globalThis.fetch=old;}
});

test("Batch Test list uses R2-first; user-specific assessment stays on existing API",()=>{
 const batch=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");
 const start=batch.indexOf("async function fetchJson(");
 const end=batch.indexOf("const targetUrl = apiUrl(path);",start);
 assert.ok(start>=0&&end>start);
 const opening=batch.slice(start,end);
 assert.match(opening,/tryPublicBatchTestsR2/);
 assert.match(opening,/\/api\/batch-tests/);
 assert.doesNotMatch(opening,/\/api\/gettestjson/);
 assert.match(batch,/\/api\/test-instructions/);
});
