import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source=readFileSync(new URL("../lib/lifetime-cdn.ts",import.meta.url),"utf8");
const base=readFileSync(new URL("../lib/batch-all-r2.ts",import.meta.url),"utf8");
const page=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");
const ID="6779345c20fa0756e4a7fd08";
const TID="bbbbbbbbbbbbbbbbbbbbbbbb";
const SID="aaaaaaaaaaaaaaaaaaaaaaaa";
const INF="cccccccccccccccccccccccc";
const tsToJs=(code)=>ts.transpileModule(code,{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function loaded({baseUrl="https://batch-all.pwmax.live",onFetch=async()=>{}}={}){
  const old={exports:{}};
  vm.runInNewContext(tsToJs(base),{
    exports:old.exports,process:{env:{NEXT_PUBLIC_BATCH_ALL_CDN_BASE:baseUrl}},
    URL,Map,Set,Date
  },{timeout:1000});
  const result={exports:{}};
  vm.runInNewContext(tsToJs(source),{
    exports:result.exports,process:{env:{NEXT_PUBLIC_BATCH_ALL_CDN_BASE:baseUrl}},
    require:()=>old.exports,URL,Map,Set,Date,fetch:onFetch
  },{timeout:1000});
  return result.exports;
}
function document(state="END"){
  const metadata={
    success:true,source:"pwmax-batch-all-public-v1",schemaVersion:1,
    batchId:ID,state,complete:state==="END",
    description:{success:true,data:{id:ID,batchId:ID,name:"Lakshya JEE 2027",
      description:"Syllabus Class End : 30th Nov 2026",paidMediaUrl:"SECRET"}},
    subjects:{success:true,batchId:ID,items:[{id:SID,name:"Physics",token:"SECRET"}]},
    tests:{success:true,batchId:ID,items:[{id:TID,name:"Test",answerKey:"SECRET"}]},
    infinity:{success:true,batchId:ID,level:"overview",
      items:[{id:INF,title:"Course overview",videoUrl:"SECRET"}]}
  };
  if(state==="LIVE"){
    delete metadata.tests;
    delete metadata.infinity;
  }
  return {
    source:"pwmax-lifetime-end-public-v1",schemaVersion:1,batchId:ID,
    public:true,state:"END",complete:true,metadata,
    extraSecret:"SECRET"
  };
}
test("TypeScript helper and updated batch TSX syntax parse",()=>{
  for(const [filename,code,kind]of [
    ["lib/lifetime-cdn.ts",source,ts.ScriptKind.TS],
    ["app/study/batches/page.tsx",page,ts.ScriptKind.TSX]
  ]){
    const f=ts.createSourceFile(filename,code,ts.ScriptTarget.Latest,true,kind);
    assert.deepEqual(f.parseDiagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n")),[]);
  }
});
test("only finalized END metadata qualifies for lifetime fast path",()=>{
  const v=loaded().validateLifetimeManifest;
  const result=v(document(),ID);
  assert.equal(result.state,"END");
  assert.equal(result.subjects.items.length,1);
  assert.equal(result.tests.tests.length,1);
  assert.equal(result.infinity.items.length,1);
  assert.equal(JSON.stringify(result).includes("SECRET"),false);
  assert.equal(v(document("LIVE"),ID),null);
  const pending=document();
  pending.complete=false;
  assert.equal(v(pending,ID),null);
  const wrong=document();
  wrong.batchId="dddddddddddddddddddddddd";
  assert.equal(v(wrong,ID),null);
});
test("lifetime CDN uses direct R2 custom domain with zero API Worker hops",async()=>{
  let calls=0, observed;
  const helper=loaded({onFetch:async(url,init)=>{
    calls++;observed={url,init};
    return new Response(JSON.stringify(document()),{
      headers:{"content-type":"application/json"}
    });
  }});
  const [a,b]=await Promise.all([
    helper.tryLifetimeR2(ID),
    helper.tryLifetimeR2(ID)
  ]);
  assert.equal(a.state,"END");
  assert.equal(b.state,"END");
  assert.equal(calls,1);
  assert.equal(observed.url,
    "https://batch-all.pwmax.live/BATCH(ALL)/lifetime/by-id/"+ID+".json");
  assert.equal(observed.init.credentials,"omit");
  assert.equal(observed.init.cache,"default");
  assert(!observed.url.includes("/api/"));
});
test("404 and unavailable CDN fall back, without caching MISS for 72h",async()=>{
  let calls=0;
  const off=loaded({baseUrl:""});
  assert.equal(await off.tryLifetimeR2(ID),null);
  const helper=loaded({onFetch:async()=>{
    calls++;
    return new Response("Not Found",{status:404,headers:{"content-type":"text/html"}});
  }});
  assert.equal(await helper.tryLifetimeR2(ID),null);
  assert.equal(await helper.tryLifetimeR2(ID),null);
  assert.equal(calls,1);
  assert.match(source,/prior\.value\?5\*60_000:30_000/);
});
test("LIVE uses normal db-batch + batch-open; R2 partial job never overrides tabs",()=>{
  assert.match(page,/await tryBatchMetadataR2\(routeId,controller.signal\)/);
  assert.match(page,/await tryBatchMetadataR2\(apiBatchId,controller.signal\)/);
  assert.match(page,/fetch\("\/api\/batch-open\?" \+ query/);
  assert.match(page,/\/api\/db-batch\?batchId=/);
  assert.match(page,/void loadTab\(focusedTab, true, true\);/);
  assert.doesNotMatch(page,/await tryBatchAllR2\(/);
});
