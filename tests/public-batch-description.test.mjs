import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { staticBatchDescription } from "../lib/public-batch-description.ts";
const id="a".repeat(24),other="b".repeat(24);
test("Static catalogue description accepts unique batch and strips private fields",()=>{
 const r=staticBatchDescription([{id,batchId:id,name:"Physics 2027",description:"<p>General public info</p>",
  language:"English",password:"SECRET",tokenSource:"secret",teacherIds:["s"]}],id);
 assert.equal(r.batchId,id);
 assert.equal(r.data.description,"<p>General public info</p>");
 assert.equal(r.data.tokenSource,undefined);
 assert.equal(r.data.teacherIds,undefined);
});
test("Reject cross-batch, ambiguous and incomplete public descriptions",()=>{
 const row={id,batchId:id,name:"Example",description:"Plain public"};
 assert.equal(staticBatchDescription([row],other),null);
 assert.equal(staticBatchDescription([row,row],id),null);
 assert.equal(staticBatchDescription([{id,name:"Example"}],id),null);
});
test("Batch tab uses public static catalogue and retains original API fallback",()=>{
 const src=readFileSync(new URL("../app/study/batches/[batchId]/page.tsx",import.meta.url),"utf8");
 const start=src.indexOf("async function fetchJson(");
 const end=src.indexOf("const targetUrl = apiUrl(path);",start);
 const scope=src.slice(start,end);
 assert.match(scope,/staticBatchDescription\(catalogue.items, batchId\)/);
 assert.match(scope,/if \(description\) return description/);
 assert.match(src,/\/api\/batch-details\?batchId=/);
});
