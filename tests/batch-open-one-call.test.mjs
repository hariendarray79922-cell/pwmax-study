import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";

const page = readFileSync(new URL("../app/study/batches/[batchId]/page.tsx", import.meta.url), "utf8");
const route = readFileSync(new URL("../app/api/batch-open/route.ts", import.meta.url), "utf8");
const infinity = readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url), "utf8");

test("the four landing tabs share a single browser batch-open request", () => {
  assert.match(page, /fetch\("\/api\/batch-open\?" \+ query/);
  assert.match(page, /new URLSearchParams\(\{batchId:apiBatchId, date:localToday\(\)\}\)/);
  assert.doesNotMatch(page, /void loadTab\(focusedTab, true, true\);\s*\/\/ loadTab intentionally excluded/);
  for(const name of ["description","classes","tests","infinity"]){
    assert.match(page, new RegExp('setTabState\\("'+name+'", \\{loading:false, loaded:true'));
  }
  assert.match(page, /void loadTab\(focusedTab, true, true\);/);
});

test("the server fans out independent reads without weakening existing access boundaries", () => {
  assert.match(route, /Promise\.allSettled\(keys\.map\(key => tasks\[key\]\(\)\)\)/);
  for(const endpoint of [
    "/api/batch-details", "/api/batch-subjects", "/api/batch-tests",
    "/api/weekly-schedules", "/api/infinity-tree"
  ]) assert.ok(route.includes(endpoint), endpoint);
  for(const forbidden of [
    "/api/get-video-url", "/api/gettestjson", "/api/test-start",
    "/api/upvote-poll", "/api/dpp-submit"
  ]) assert.ok(!route.includes(forbidden), forbidden);
  assert.match(route, /private, no-store/);
  assert.match(route, /!ID\.test\(batchId\) \|\| !dayIsValid\(date\)/);
  assert.match(route, /url\.pathname === "\/api\/batch-tests"/);
  assert.match(route, /if \(!batchMatches\(value, batchId\)\)/);
});

test("tab switching uses preloaded results; explicit Retry still works", () => {
  const tab = page.slice(page.indexOf("  function openTab(tab: TabKey)"), page.indexOf("  function toggleEnrollment()"));
  assert.match(tab, /void loadTab\(tab\);/);
  assert.doesNotMatch(tab, /void loadTab\(tab, true, false\);/);
  assert.match(tab, /void loadTab\(activeTab, true\);/);
  assert.match(page, /data\.subjects\.batchId === apiBatchId/);
  assert.match(page, /overview\?\.batchId !== apiBatchId/);
});

test("Infinity root is reused only for the matching batch, not for deeper navigation", () => {
  assert.match(page, /initialOverview=\{infinityOverview\}/);
  assert.match(infinity, /initialOverview\.batchId === batchId/);
  assert.match(infinity, /level === "overview" && path\.length === 0 && page === 1 && refresh === 0/);
  assert.match(infinity, /getInfinityCatalog\(batchId, level, path, page,/);
});

test("new route and existing TSX still parse without syntax errors", () => {
  for(const [name, source, kind] of [
    ["batch-open/route.ts", route, ts.ScriptKind.TS],
    ["batches/page.tsx", page, ts.ScriptKind.TSX],
    ["InfinityLearningPanel.tsx", infinity, ts.ScriptKind.TSX],
  ]) {
    const parsed = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, kind);
    const messages = parsed.parseDiagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,"\n"));
    assert.deepEqual(messages, [], name+": "+messages.join("; "));
  }
});
