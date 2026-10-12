import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const code=readFileSync(new URL("../app/study/test-series/page.tsx",import.meta.url),"utf8");

test("Test Series never hides third-party iframe failure under infinite spinner",()=>{
  assert.match(code,/window\.setTimeout\(\(\) => setFrameSlow\(true\), 8000\)/);
  assert.match(code,/window\.clearTimeout\(timer\)/);
  assert.match(code,/onError=\{\(\) => \{ setFrameFailed\(true\); setFrameSlow\(true\); \}\}/);
  assert.match(code,/!frameSlow && !frameFailed/);
});
test("First-party batch-based tests and external escape remain visibly actionable",()=>{
  assert.match(code,/Test portal is taking longer than expected/);
  assert.match(code,/<Link href="\/study\/batches">Browse tests by batch<\/Link>/);
  assert.match(code,/href=\{TEST_SERIES_URL\} target="_blank" rel="noopener noreferrer"/);
  assert.match(code,/onLoad=\{\(\) => setLoaded\(true\)\}/);
});
