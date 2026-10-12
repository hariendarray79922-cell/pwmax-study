import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { publicCatalogueEnrolledBatch } from "../lib/public-enrolled-batch.ts";

const batchId="a".repeat(24),otherId="b".repeat(24);
test("Exact public batch match avoids Worker without private values",()=>{
 const got=publicCatalogueEnrolledBatch([{
  id:batchId,batchId,scheduleBatchId:batchId,
  name:"Lakshya 2027",image_url:"https://pub-assets.r2.dev/hero.png",
  language:"Hindi",token:"SECRET",teacherIds:["private"],
  studentId:"STUDENT",accessToken:"SECRET",tokenFound:true
 }],batchId);
 assert.equal(got.name,"Lakshya 2027");
 assert.equal(got.language,"Hindi");
 assert.equal(got.image_url,"https://pub-assets.r2.dev/hero.png");
 for(const key of ["id","batchId","studentId","teacherIds","accessToken","token","tokenFound"])
  assert.equal(got[key],undefined);
});
test("Reject duplicate identities, nonmatching batch and unsafe image URI",()=>{
 assert.equal(publicCatalogueEnrolledBatch([{id:batchId,name:"One"},{id:batchId,name:"Two"}],batchId),null);
 assert.equal(publicCatalogueEnrolledBatch([{id:batchId,name:"One"}],otherId),null);
 assert.equal(publicCatalogueEnrolledBatch([{id:batchId,name:""}],batchId),null);
 assert.equal(publicCatalogueEnrolledBatch([{id:batchId,name:"Valid",image_url:"javascript:alert(1)"}],batchId).image_url,undefined);
});
test("UI uses one static catalogue and only misses trigger legacy Worker fallback",()=>{
 const src=readFileSync(new URL("../app/study/mybatches/page.tsx",import.meta.url),"utf8");
 const start=src.indexOf("const hydrateEnrolledDetails = useCallback(");
 const end=src.indexOf("const clean = writeEnrolledBatches",start);
 assert.ok(start>=0&&end>start);
 const chunk=src.slice(start,end);
 assert.match(chunk,/loadBatchCatalogue\(\)/);
 assert.match(chunk,/publicCatalogueEnrolledBatch\(catalogue\?\.items, id\)/);
 assert.ok(chunk.indexOf("if (staticDetails) return") < chunk.indexOf("fetch(\u0060/api/db-batch"));
 assert.match(chunk,/\/api\/db-batch/);
});
