import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
const source=readFileSync(new URL("../lib/weekly-resource-kind.ts",import.meta.url),"utf8");
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={}; new Function("exports",js)(exports);
const classify=exports.weeklyResourceKind;
test("identical schedule rows classify identically on Study and Batch",()=>{
  const fixtures=[
    [{contentType:"NOTES",subjectName:"Notices",topic:"Test Papers and Hint and Solution",homeworkIds:[{attachmentIds:[{},{}]}]},"note"],
    [{contentType:"LECTURES",subjectName:"Notices",topic:"KADWA SACH OF NEET 2027"},"video"],
    [{contentType:"BULK_SCHEDULE",topic:"Revision 01 : Nuclear || Extra DPP",homeworkIds:[{attachmentIds:[{}]}]},"video"],
    [{topic:"Revision 01 : Nuclear || Extra DPP",videoDetails:{_id:"video-id"},homeworkIds:[{attachmentIds:[{}]}]},"video"],
    [{contentType:"DPP_PDF",topic:"Practice"},"dpp_pdf"],
    [{contentType:"DPP_QUIZ"},"dpp_test"],
    [{contentType:"PDF"},"file"],
  ];
  for(const [raw,expected] of fixtures){
    assert.equal(classify({raw,contentType:raw.contentType,title:raw.topic}),expected);
    assert.equal(classify({raw,title:raw.topic}),expected);
  }
});
test("both pages use the shared classifier",()=>{
 for(const path of ["app/study/page.tsx","app/study/batches/[batchId]/page.tsx"]){
  const src=readFileSync(new URL("../"+path,import.meta.url),"utf8");
  assert.match(src,/import \{ weeklyResourceKind \} from/);
  assert.match(src,/weeklyResourceKind\((lecture|item)\)/);
 }
});
