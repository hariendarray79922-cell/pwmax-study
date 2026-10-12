import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { subjectsPilotEnabled, tryPublicBatchSubjectsPilot } from "../lib/public-subjects-pilot.ts";

const BATCH="a".repeat(24),SUBJECT="b".repeat(24);
const savedFetch=globalThis.fetch;
const savedWindow=globalThis.window;

function fakeWindow(search) {
  const state=new Map();
  globalThis.window={
    location:{search},
    sessionStorage:{
      setItem:(key,value)=>state.set(key,value),
      getItem:key=>state.get(key)??null,
      removeItem:key=>state.delete(key)
    }
  };
  return state;
}
function mockResponse(status,payload) {
  return {ok:status>=200&&status<300,status,json:async()=>payload};
}
test.after(()=>{globalThis.fetch=savedFetch;globalThis.window=savedWindow});

test("SSR without window does not fetch public snapshots",async()=>{
  delete globalThis.window;
  let count=0;
  globalThis.fetch=async()=>{count++;throw Error("should not fetch")};
  assert.equal(subjectsPilotEnabled(),false);
  assert.equal(await tryPublicBatchSubjectsPilot(BATCH),null);
  assert.equal(count,0);
});

test("R2 first, strips all private upstream metadata",async()=>{
  const state=fakeWindow("?publicSubjectsPilot=1");
  const calls=[];
  globalThis.fetch=async(uri)=>{
    calls.push(uri);
    return mockResponse(200,{
      success:true,batchId:BATCH,
      items:[{id:SUBJECT,name:"Physics",slug:"physics",tokenSource:"secret",email:"hidden@example.com",
        teacherIds:[{email:"someone@example.com"}]}]
    });
  };
  const out=await tryPublicBatchSubjectsPilot(BATCH);
  assert.equal(out.items.length,1);
  assert.equal(out.items[0].name,"Physics");
  assert.equal(out.items[0].tokenSource,undefined);
  assert.equal(out.items[0].teacherIds,undefined);
  assert.equal(calls.length,1);
  assert.match(calls[0],/^https:\/\/stage-r2\.pwmax\.live\//);
  assert.equal(state.size,1);
});

test("R2 404 falls back to VPS public bridge",async()=>{
  fakeWindow("?publicSubjectsPilot=1");
  let calls=[];
  globalThis.fetch=async(uri)=>{
    calls.push(uri);
    return calls.length===1
      ?mockResponse(404,{success:false})
      :mockResponse(200,{success:true,batchId:BATCH,items:[{id:SUBJECT,name:"Zoology"}]});
  };
  const out=await tryPublicBatchSubjectsPilot(BATCH);
  assert.equal(out.items[0].name,"Zoology");
  assert.equal(calls.length,2);
  assert.match(calls[1],/^https:\/\/stage-data\.pwmax\.live\//);
});

test("Both data stores fail => return null, preserve legacy fallback",async()=>{
  fakeWindow("?publicSubjectsPilot=1");
  globalThis.fetch=async()=>mockResponse(503,{success:false});
  assert.equal(await tryPublicBatchSubjectsPilot(BATCH),null);
});

test("Invalid batch IDs and disabled preview never reach staging origins",async()=>{
  const state=fakeWindow("?publicSubjectsPilot=1");
  let requests=0;
  globalThis.fetch=async()=>{requests++;return mockResponse(200,{})};
  assert.equal(await tryPublicBatchSubjectsPilot("invalid"),null);
  assert.equal(requests,0);
  globalThis.window.location.search="?publicSubjectsPilot=0";
  assert.equal(subjectsPilotEnabled(),false);
  assert.equal(state.get("pwmax:public-subjects-pilot:v1"),"0");
  assert.equal(await tryPublicBatchSubjectsPilot(BATCH),null);
  assert.equal(requests,0);
});

test("Browser public-subjects CDN is enabled by default",async()=>{
  fakeWindow("");
  let called=0;
  globalThis.fetch=async()=>{called++;return mockResponse(200,{success:true,batchId:BATCH,items:[{id:SUBJECT,name:"Physics"}]});};
  assert.equal(subjectsPilotEnabled(),true);
  assert.equal((await tryPublicBatchSubjectsPilot(BATCH)).items.length,1);
  assert.equal(called,1);
});


test("Live batch switch uses batch-scoped requests even for the same subject ID",async()=>{
  fakeWindow("");
  const batchTwo="c".repeat(24);
  const calls=[];
  globalThis.fetch=async(uri)=>{
    calls.push(String(uri));
    const requested=String(uri).match(/batch-subjects\/([a-f0-9]{24})\.json/);
    assert.ok(requested,"Expected public R2 URL with a batch identifier");
    const batch=requested[1];
    return mockResponse(200,{
      success:true,batchId:batch,
      items:[{id:SUBJECT,name:batch===BATCH?"Batch A Physics":"Batch B Biology"}]
    });
  };
  const first=await tryPublicBatchSubjectsPilot(BATCH);
  const second=await tryPublicBatchSubjectsPilot(batchTwo);
  assert.equal(first.batchId,BATCH);
  assert.equal(second.batchId,batchTwo);
  assert.equal(first.items[0].name,"Batch A Physics");
  assert.equal(second.items[0].name,"Batch B Biology");
  assert.equal(calls.length,2);
  assert.ok(calls[0].includes("/"+BATCH+".json"));
  assert.ok(calls[1].includes("/"+batchTwo+".json"));
});

test("Wrong-batch cached R2 response is rejected; VPS fallback must match new batch",async()=>{
  fakeWindow("");
  const batchTwo="c".repeat(24);
  const calls=[];
  globalThis.fetch=async(uri)=>{
    calls.push(String(uri));
    const expected=String(uri).includes("stage-r2")?BATCH:batchTwo;
    return mockResponse(200,{success:true,batchId:expected,
      items:[{id:SUBJECT,name:expected===BATCH?"Wrong stale subject":"Correct fresh subject"}]});
  };
  const fresh=await tryPublicBatchSubjectsPilot(batchTwo);
  assert.equal(fresh.batchId,batchTwo);
  assert.equal(fresh.items[0].name,"Correct fresh subject");
  assert.equal(calls.length,2);
  assert.ok(calls.every(u=>u.includes(batchTwo)));
});

test("Subject page cache keys, fallback IDs and state reset are batch-scoped",()=>{
  const source=readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/page.tsx",import.meta.url),"utf8");
  assert.match(source,/const batchScope=`\$\{routeBatchId\}\|\$\{apiBatchId\}`/);
  assert.match(source,/return `\$\{batchScope\}\|\$\{identity\}\|books-v2`/);
  assert.match(source,/const key=`notices:\$\{apiBatchId\}`/);
  assert.match(source,/previousScope\.split\("\|"\)\[0\] !== routeBatchId/);
  assert.match(source,/setTopics\(\[\]\)/);
  assert.match(source,/setMaterials\(\[\]\)/);
  assert.match(source,/setBooks\(\[\]\)/);
  assert.match(source,/setNotices\(\[\]\)/);
  assert.match(source,/return routeBatchId;/);
  assert.match(source,/function readPersistentCache<[\s\S]*?return null;/);
});
