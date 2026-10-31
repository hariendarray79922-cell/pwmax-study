import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import ts from "typescript";

const source=readFileSync(new URL("../lib/batch-metadata-cdn.ts",import.meta.url),"utf8");
const page=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");
const ID="69590f1112d968f9c34ba5ad";
const SID="aaaaaaaaaaaaaaaaaaaaaaaa";
const TID="bbbbbbbbbbbbbbbbbbbbbbbb";
const NAME="Gaurav Bihar Board 2027 English Medium Class 12th";
const run=(code,kind)=>ts.transpileModule(code,{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const doc=({state="LIVE",complete=false,syllabus=true}={})=>({
  success:true,source:"pwmax-batchmetadata-public-v1",schemaVersion:1,
  batchId:ID,name:NAME,state,complete,
  description:{success:true,data:{
    id:ID,name:NAME,description:"Course Duration: 23 Feb 2026 - 31 Oct 2026",
    token:"NEVER_COPY_ME"
  }},
  subjects:{success:true,batchId:ID,items:[{
    id:SID,name:"Physics",cookie:"NEVER_COPY_ME"
  }]},
  tests:{success:true,batchId:ID,items:[{
    id:TID,name:"Weekly test",answerKey:"NEVER_COPY_ME"
  }]},
  testSyllabi:syllabus?{[TID]:"Biology syllabus"}:{}
});
function helper({onFetch=async()=>{},base="https://batch-all.pwmax.live"}={}){
  const exports={};
  vm.runInNewContext(run(source),{
    exports,process:{env:{NEXT_PUBLIC_BATCH_ALL_CDN_BASE:base}},
    fetch:onFetch,Date,Map,Set,URL,TextEncoder
  },{timeout:2000});
  return exports;
}
test("CDN helper and batch page both parse TS/TSX",()=>{
  for(const [filename,code,kind] of [
    ["lib/batch-metadata-cdn.ts",source,ts.ScriptKind.TS],
    ["app/study/batches/page.tsx",page,ts.ScriptKind.TSX]
  ]){
    const tree=ts.createSourceFile(filename,code,ts.ScriptTarget.Latest,true,kind);
    assert.deepEqual(tree.parseDiagnostics.map(x=>
      ts.flattenDiagnosticMessageText(x.messageText,"\n")),[]);
  }
});
test("single fixed CDN request gets LIVE batch metadata without API Worker",async()=>{
  let calls=0,requested="";
  const lib=helper({onFetch:async(url,opts)=>{
    calls++;requested=url;
    assert.equal(opts.credentials,"omit");
    return new Response(JSON.stringify(doc()),{
      headers:{"content-type":"application/json"}
    });
  }});
  const [a,b]=await Promise.all([
    lib.tryBatchMetadataR2(ID),lib.tryBatchMetadataR2(ID)
  ]);
  assert.equal(calls,1);
  assert.equal(a.state,"LIVE");
  assert.equal(b.description.data.name,NAME);
  assert.equal(requested,
    "https://batch-all.pwmax.live/BATCH(ALL)/by-id/"+ID+".json");
  assert.equal(requested.includes("/api/"),false);
  assert.equal(JSON.stringify(a).includes("NEVER_COPY_ME"),false);
});
test("END is complete only if all stored test syllabi present",()=>{
  const lib=helper();
  assert.equal(lib.validateBatchMetadata(doc({state:"END",complete:true}),ID).complete,true);
  assert.equal(lib.validateBatchMetadata(doc({state:"END",complete:true,syllabus:false}),ID),null);
  const partial=lib.validateBatchMetadata(doc({state:"END",complete:false,syllabus:false}),ID);
  assert.equal(partial.state,"END");
  assert.equal(partial.complete,false);
  assert.equal(lib.validateBatchMetadata(doc({state:"LIVE",complete:true}),ID),null);
  const wrong=doc();wrong.batchId="dddddddddddddddddddddddd";
  assert.equal(lib.validateBatchMetadata(wrong,ID),null);
});
test("missing/corrupt CDN falls back to original authorized metadata APIs",async()=>{
  let hits=0;
  const lib=helper({onFetch:async()=>{
    hits++;
    return new Response("Missing",{status:404});
  }});
  assert.equal(await lib.tryBatchMetadataR2(ID),null);
  assert.equal(await lib.tryBatchMetadataR2(ID),null);
  assert.equal(hits,1);
  assert.equal(await helper({base:""}).tryBatchMetadataR2(ID),null);
  assert.match(page,/\/api\/db-batch\?batchId=/);
  assert.match(page,/fetch\("\/api\/batch-open\?" \+ query/);
});
test("Study routes through public CDN before Worker; dynamic APIs remain isolated",()=>{
  assert.equal((page.match(/await tryBatchMetadataR2\(/g)||[]).length,2);
  assert.match(page,/const syllabus = archived\.testSyllabi\[id\]/);
  assert.match(page,/if \(archived\.tests\)/);
  assert.match(page,/\/api\/weekly-schedules\?/);
  assert.match(page,/\/api\/get-video-url|\/study\/batches\//);
  assert.match(page,/\/api\/test-instructions\?testId=/);
});
