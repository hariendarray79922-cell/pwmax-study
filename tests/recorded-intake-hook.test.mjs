import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../app/study/batches/[batchId]/page.tsx", import.meta.url), "utf8");
const route = readFileSync(new URL("../app/api/recorded-intake/route.ts", import.meta.url), "utf8");

test("Intake is explicitly opt-in and never replaces the normal live tab fetch", () => {
  assert.match(page, /NEXT_PUBLIC_RECORDED_ARCHIVE_INTAKE\s*!==\s*"1"/);
  assert.match(page, /fetch\("\/api\/recorded-intake"/);
  assert.match(page, /\.catch\(\(\) => \{ \/\* archive intake must never block LIVE batch opening/);
  assert.match(page, /\/api\/batch-details\?batchId=/);
  assert.match(page, /\/api\/batch-subjects\?batchId=/);
  assert.match(page, /\/api\/batch-tests\?batchId=/);
  assert.doesNotMatch(page, /x-archive-operator-key/);
  assert.doesNotMatch(page, /ARCHIVE_ADMIN_KEY/);
});
test("Server bridge checks feature flag, origin, ID and never forwards secret to browser", () => {
  assert.match(route, /RECORDED_ARCHIVE_INTAKE_ENABLED\s*!==\s*"1"/);
  assert.match(route, /request\.headers\.get\("origin"\) !== expectedOrigin/);
  assert.match(route, /\^\[0-9a-f\]\{24\}\$/i);
  assert.match(route, /process\.env\.ARCHIVE_ADMIN_KEY/);
  assert.match(route, /"x-archive-operator-key": secret/);
  assert.match(route, /if \(response\.status === 202\)/);
  assert.match(route, /cache: "no-store"/);
});
