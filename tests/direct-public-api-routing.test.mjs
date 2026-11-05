import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/page.tsx",import.meta.url),"utf8");
const route=source.slice(source.indexOf("function apiRequestUrl("),source.indexOf("function cacheTtlForKey("));
const request=source.slice(source.indexOf("async function fetchJson("),source.indexOf("function clearLegacySubjectPayloadCaches("));

test("Only shared public metadata bypasses study Worker proxy",()=>{
  for(const path of ["/api/batch-subjects","/api/subject-topics","/api/digital-books","/api/batch-announcements"])
    assert.match(route,new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
  for(const path of ["/api/gettestjson","/api/test-start","/api/dpp-submit","/api/tracker/sync","/api/profile"])
    assert.doesNotMatch(route,new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
});

test("Direct API is first and private routes keep cookies and no-store",()=>{
 assert.doesNotMatch(request,/tryPublicBatchSubjectsPilot/);
 assert.doesNotMatch(request,/tryPublicTopicsPilot/);
 assert.match(request,/credentials:target\.startsWith\(/);
 assert.match(request,/"omit":"include"/);
 assert.match(request,/"default":"no-store"/);
});
