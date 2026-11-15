import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../app/study/batches/[batchId]/page.tsx', import.meta.url), 'utf8');

test('active batch classes keep direct subject API and do not call batch-all archive', () => {
  assert.match(page, /fetchJson\(\s*`\/api\/batch-subjects\?batchId=/);
  assert.doesNotMatch(page, /\/api\/batchtree/);
});

test('upstream 403 and rejected subjects show an actionable error', () => {
  assert.match(page, /if \(!rows\.length && upstreamStatus >= 400\)/);
  assert.match(page, /setSubjectsError\(/);
  assert.match(page, /subjectsError \? \(/);
});

test('subject authorization failure never hides an already-loaded daily schedule', () => {
  const classes = page.slice(page.indexOf('if (tab === "classes") {'), page.indexOf('if (tab === "tests") {'));
  assert.match(classes, /Promise\.allSettled/);
  assert.match(classes, /setClasses\(displayClasses\)/);
  assert.match(classes, /setSubjectsError\(/);
  assert.doesNotMatch(classes, /throw subjectsResult\.reason/);
});

test('fresh deployed pages bypass stale empty Subjects/Tests and forced reload skips HTTP cache', () => {
  assert.match(page, /rev=subjects-direct-recovery-v1/);
  assert.match(page, /rev=tests-direct-recovery-v1/);
  assert.match(page, /cache: force \? "no-store"/);
});

test('schedule and subject failures do not block each others successful data', () => {
  const classes = page.slice(page.indexOf('if (tab === "classes") {'), page.indexOf('if (tab === "tests") {'));
  assert.match(classes, /setScheduleError\(/);
  assert.match(classes, /setSubjectsError\(/);
  assert.doesNotMatch(classes, /throw scheduleResult\.reason/);
  assert.doesNotMatch(classes, /throw subjectsResult\.reason/);
  assert.match(page, /state\.error \|\| scheduleError/);
  assert.match(page, /subjectsError \? \(/);
});

test('failed tests API shows retry instead of a permanent loading skeleton', () => {
  const from = page.indexOf('function renderTests()');
  const to = page.indexOf('function renderInfinity()', from);
  const section = page.slice(from, to);
  assert.match(section, /state\.error \? \(/);
  assert.match(section, /loadTab\("tests", true\)/);
  assert.ok(section.indexOf('state.error ? (') < section.indexOf('state.loading || !state.loaded ? ('));
});
