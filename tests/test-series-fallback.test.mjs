import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../app/study/test-series/page.tsx", import.meta.url), "utf8");
const publicPage = source.slice(source.indexOf("export default function TestSeriesPage()"));

test("Test Series page uses first-party tests, never embeds the blocked external portal", () => {
  assert.match(publicPage, /data-pw-version="native-batch-tests-v2"/);
  assert.match(publicPage, /<Link className="native-test-primary" href="\/study\/batches">/);
  assert.match(publicPage, /Select a batch, then open its/);
  assert.match(publicPage, /All Tests/);
  assert.doesNotMatch(publicPage, /<iframe/);
  assert.doesNotMatch(publicPage, /Opening Test Series/);
});
test("External portal remains available only as an explicit new-tab choice", () => {
  assert.match(publicPage, /href=\{TEST_SERIES_URL\} target="_blank" rel="noopener noreferrer"/);
  assert.match(publicPage, /Open external test portal in new tab/);
  assert.match(publicPage, /role="region" aria-label="PW MAX Test Series"/);
});
