import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/page.tsx", import.meta.url), "utf8");

test("subject detail uses public API URL without accidental /https:// prefix", () => {
  const start = source.indexOf("function apiRequestUrl(");
  const end = source.indexOf("function cacheTtlForKey(", start);
  assert.ok(start >= 0 && end > start);
  const fragment = source.slice(start,end).replace("path:string", "path");
  const route = vm.runInNewContext('const PUBLIC_API_BASE="https://api.pwmax.live";\n' + fragment + "\napiRequestUrl");
  assert.equal(route("/api/batch-subjects?batchId=abc"), "https://api.pwmax.live/api/batch-subjects?batchId=abc");
  assert.equal(route("/api/subject-topics?batchId=abc"), "https://api.pwmax.live/api/subject-topics?batchId=abc");
  assert.equal(route("/api/topic-contents?batchId=abc"), "/api/topic-contents?batchId=abc");
  const resolver = source.slice(source.indexOf("const resolveFreshSubjectId="),source.indexOf("const academicCacheKey="));
  assert.match(resolver,/fetchJson\(\s*`\/api\/batch-subjects\?batchId=/);
  assert.doesNotMatch(resolver,/\$\{PUBLIC_API_BASE\}\/api\/batch-subjects/);
});
test("subject visit no longer calls removed R2 batchtree endpoint", () => {
  assert.doesNotMatch(source,/\/api\/batchtree/);
  assert.match(source,/\/api\/subject-topics\?/);
});
