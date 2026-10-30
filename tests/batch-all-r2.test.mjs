import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import ts from "typescript";

const helper=readFileSync(new URL("../lib/batch-all-r2.ts",import.meta.url),"utf8");
const page=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");
const id="6779345c20fa0756e4a7fd08";
const sid="aaaaaaaaaaaaaaaaaaaaaaaa",tid="bbbbbbbbbbbbbbbbbbbbbbbb";
const inf="cccccccccccccccccccccccc";
function fixture(state="LIVE") {
  const value={
    success:true,source:"pwmax-batch-all-public-v1",schemaVersion:1,batchId:id,state,
    name:"Lakshya JEE 2027",publishedOn:"2026-10-30",
    endsOn:"2026-11-30",folder:"BATCH(ALL)/Lakshya JEE 2027("+id+")["+state+"]",
    description:{success:true,data:{id,batchId:id,name:"Lakshya JEE 2027",
      description:"Syllabus Class End : 30th Nov 2026",videoUrl:"SECRET"}},
    subjects:{success:true,batchId:id,items:[
      {id:sid,name:"Physics",lectureCount:12,accessToken:"SECRET"}
    ]}
  };
  if(state==="END"){
    value.tests={success:true,batchId:id,items:[
      {id:tid,name:"Sample Test",totalQuestions:90,answerKey:"SECRET",studentAttempt:1}
    ]};
    value.infinity={success:true,batchId:id,level:"overview",items:[
      {id:inf,title:"Public catalogue",videoUrl:"SECRET",authToken:"SECRET"}
    ]};
  }
  return value;
}
function imported(configured=true,onFetch=async()=>{}) {
  const output=ts.transpileModule(helper,{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  });
  const exports={};
  const context={exports,URL,fetch:onFetch,
    process:{env:{NEXT_PUBLIC_BATCH_ALL_CDN_BASE:
      configured?"https://batch-all.pwmax.live":""}}
  };
  vm.runInNewContext(output.outputText,context,{timeout:1000});
  return exports;
}
test("TypeScript CDN helper and landing TSX parse successfully",()=>{
  for(const [filename,source,kind] of [
    ["batch-all-r2.ts",helper,ts.ScriptKind.TS],
    ["batch-page.tsx",page,ts.ScriptKind.TSX]
  ]){
    const parsed=ts.createSourceFile(filename,source,ts.ScriptTarget.Latest,true,kind);
    assert.deepEqual(parsed.parseDiagnostics.map(d=>
      ts.flattenDiagnosticMessageText(d.messageText,"\n")),[]);
  }
});
test("LIVE archive accepts only description and subjects",()=>{
  const {validatePublicSnapshot}=imported();
  const live=validatePublicSnapshot(fixture("LIVE"),id);
  assert.equal(live?.state,"LIVE");
  assert.equal(live?.tests,undefined);
  assert.equal(live?.infinity,undefined);
  assert.equal(JSON.stringify(live).includes("SECRET"),false);
  const invalid=fixture("LIVE");
  invalid.tests={success:true,items:[]};
  assert.equal(validatePublicSnapshot(invalid,id),null);
});
test("END archive includes safe test list and Infinity overview",()=>{
  const {validatePublicSnapshot}=imported();
  const result=validatePublicSnapshot(fixture("END"),id);
  assert.equal(result?.state,"END");
  assert.equal(result.tests.tests.length,1);
  assert.equal(result.infinity.items.length,1);
  assert.equal(JSON.stringify(result).includes("SECRET"),false);
  const wrong=fixture("END");
  wrong.batchId="aaaaaaaaaaaaaaaaaaaaaaaa";
  assert.equal(validatePublicSnapshot(wrong,id),null);
});
test("partial END retains description and public Tests while Infinity retries on demand",()=>{
  const {validatePublicSnapshot}=imported();
  const partial=fixture("END");
  partial.complete=false;
  partial.infinity={success:false,batchId:id,level:"overview",items:[]};
  const validated=validatePublicSnapshot(partial,id);
  assert.equal(validated?.state,"END");
  assert.equal(validated?.tests?.tests.length,1);
  assert.equal(validated?.infinity,undefined);
});

test("R2 first fetch hits a stable per-id CDN key with no cookie or Worker",async()=>{
  const called=[];
  const {tryBatchAllR2}=imported(true,async(url,init)=>{
    called.push({url,init});
    return new Response(JSON.stringify(fixture("END")),{status:200,
      headers:{"content-type":"application/json"}});
  });
  const result=await tryBatchAllR2(id);
  assert.equal(result.state,"END");
  assert.equal(called.length,1);
  assert.equal(called[0].url,
    "https://batch-all.pwmax.live/BATCH(ALL)/by-id/"+id+".json");
  assert.equal(called[0].init.credentials,"omit");
  assert.equal(called[0].init.cache,"default");
});
test("missing CDN URL, 404, corrupt JSON fail closed to existing API",async()=>{
  let calls=0;
  const off=imported(false,async()=>{calls++;});
  assert.equal(await off.tryBatchAllR2(id),null);
  assert.equal(calls,0);
  const missing=imported(true,async()=>{
    calls++;
    return new Response("missing",{status:404});
  });
  assert.equal(await missing.tryBatchAllR2(id),null);
  const corrupt=imported(true,async()=>{
    calls++;
    return new Response("{invalid",{status:200,
      headers:{"content-type":"application/json"}});
  });
  assert.equal(await corrupt.tryBatchAllR2(id),null);
});
test("page keeps All Classes live schedules and per-tab API fallback",()=>{
  assert.match(page,/await tryLifetimeR2\(apiBatchId,controller.signal\)/);
  assert.match(page,/archiveSubjectsRef\.current\?\.batchId === apiBatchId/);
  assert.match(page,/One direct R2 custom-domain request/);
  assert.match(page,/fetch\("\/api\/batch-open\?" \+ query/);
  assert.match(page,/void loadTab\(focusedTab, true, true\);/);
  assert.match(page,/void loadTab\(tab\);/);
  assert.match(page,/initialOverview=\{infinityOverview\}/);
});
