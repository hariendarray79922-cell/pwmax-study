import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source=readFileSync(new URL("../app/study/test-series/page.tsx",import.meta.url),"utf8");
const comingSoon=readFileSync(new URL("../components/FeatureComingSoon.tsx",import.meta.url),"utf8");

test("Test Series is temporarily Coming Soon, not a broken external portal",()=>{
  assert.match(source,/FeatureComingSoon/);
  assert.match(source,/title="Test Series"/);
  assert.doesNotMatch(source,/<iframe|test\.pwthor\.live|fetch\(/);
  assert.match(comingSoon,/Coming Soon/);
  assert.match(comingSoon,/href="\/study"/);
});
