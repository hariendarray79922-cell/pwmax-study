import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const middleware=readFileSync(new URL("../middleware.ts",import.meta.url),"utf8");
const verify=readFileSync(new URL("../app/api/study-access/verify/route.ts",import.meta.url),"utf8");
test("VPS gate stays off until full smoke and explicit opt-in",()=>{
 assert.match(middleware,/PWMAX_STUDY_GATE_ENABLED === "1"/);
 assert.match(middleware,/stage-data\.pwmax\.live\/v1\/study-access\/verify/);
 assert.match(middleware,/status === 401/);
 assert.match(middleware,/\/key/);
});
test("legitimate legacy grants retained only while no edge cookie exists",()=>{
 for(const src of [middleware,verify]){
  assert.match(src,/cookies\.has\("pwmax_access"\)/);
  assert.match(src,/!\w+\.cookies\.has\("pwmax_edge_access"\)/);
  assert.match(src,/https:\/\/pwmax\.live\/api\/access\/verify/);
  assert.match(src,/cache:"no-store"/);
  assert.match(src,/expiresAt\) > Date\.now\(\)/);
 }
});
test("No legacy roundtrip on normal valid VPS path",()=>{
 const start=middleware.indexOf('if (response.ok)');
 const fallback=middleware.indexOf('if (status === 401');
 assert(start>0&&fallback>start);
 assert.match(middleware,/result\?\.valid === true && Number\(result\.expiresAt\) > Date\.now\(\)/);
});
