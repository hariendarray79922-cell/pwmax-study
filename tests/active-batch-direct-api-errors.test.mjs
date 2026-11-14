import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../app/study/batches/[batchId]/page.tsx', import.meta.url), 'utf8');

test('active batch classes keep direct subject API and do not call batch-all archive', () => {
  assert.match(page, /fetchJson\(\s*`\/api\/batch-subjects\?batchId=/);
  assert.doesNotMatch(page, /\/api\/batchtree/);
});

test('upstream 403 and rejected subjects are not silently presented as empty', () => {
  assert.match(page, /if \(!rows\.length && upstreamStatus >= 400\)/);
  assert.match(page, /throw subjectsResult\.reason instanceof Error/);
});


test('fresh deployed pages bypass stale empty Subjects/Tests and forced reload skips HTTP cache', () => {
  assert.match(page, /rev=subjects-direct-recovery-v1/);
  assert.match(page, /rev=tests-direct-recovery-v1/);
  assert.match(page, /cache: force \? "no-store"/);
});
