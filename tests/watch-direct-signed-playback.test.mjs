import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const watch = readFileSync(new URL('../app/watch/page.tsx', import.meta.url), 'utf8');

test('2 Oct direct signed Watch playback is restored without a second media proxy', () => {
  assert.match(watch, /let streamUrl = String\(videoPayload\.data\.url \|\| ""\)/);
  assert.match(watch, /await player\.load\(streamUrl\)/);
  assert.match(watch, /ensureLiveEventStart\(streamUrl, effectiveLiveStartMs\)/);
  assert.doesNotMatch(watch, /PROXY_BASE_URL|web\.val\.run|proxyUrl|encPayload/);
});

test('restored transport retains official streaming, access and recent review safety', () => {
  assert.match(watch, /fetch\(`\/api\/get-video-url\?/);
  assert.match(watch, /\['DASH', 'HLS'\]/);
  assert.match(watch, /loadShakaFromCdn\(\)/);
  assert.match(watch, /new shaka\.Player\(\)/);
  assert.match(watch, /com\.widevine\.alpha/);
  assert.match(watch, /https:\/\/pwmax\.live\/key\?next=/);
  assert.match(watch, /youtubeEmbedUrl/);
  assert.match(watch, /isSolutionPlayback/);
  assert.match(watch, /xp/i);
});
