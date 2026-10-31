import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {classifyWatchMedia} from "../lib/watch-media-routing.mjs";

const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
const fakeMpd="https://cdn.example.invalid/media/master.mpd?Policy=public-test&Signature=placeholder";
const fakeHls="https://cdn.example.invalid/media/master.m3u8?Policy=public-test&Signature=placeholder";
const payload=(url,declared="HLS")=>({success:true,data:{url,requestedContainerType:declared}});

test("backend signed HLS request can contain DASH URL; actual .mpd wins",()=>{
  assert.deepEqual(classifyWatchMedia(payload(fakeMpd),"live"),
    {kind:"live-dash",url:fakeMpd});
  assert.equal(classifyWatchMedia(payload(fakeMpd,"DASH"),"live").kind,"live-dash");
  assert.equal(classifyWatchMedia(payload(fakeHls,"DASH"),"live").kind,"live-hls");
  assert.equal(classifyWatchMedia(payload(fakeHls),"recorded").kind,"other");
  assert.equal(classifyWatchMedia(payload(fakeMpd),"recorded").kind,"other");
});

test("never infer DASH from non-media URLs or untrusted schemes",()=>{
  const invalid=[
    "https://cdn.example.invalid/media/master.mpd.evil",
    "javascript:alert('mpd')",
    "https://user:password@cdn.example.invalid/media/master.mpd",
    "https://cdn.example.invalid/media/master.mp4"
  ];
  for(const url of invalid){
    assert.equal(classifyWatchMedia(payload(url,"DASH"),"live").kind,"other",url);
  }
});

test("live preflight accepts signed MPD as DASH without re-requesting HLS",()=>{
  const start=watch.indexOf("async function identifyVideoSource()");
  const end=watch.indexOf("void identifyVideoSource()",start);
  assert.ok(start>=0&&end>start);
  const probe=watch.slice(start,end);
  assert.match(probe,/media\.kind === 'live-dash'/);
  assert.match(probe,/requestedContainerType: 'DASH'/);
  assert.match(probe,/setPlaybackDeviceMode\('DASH'\)/);
  assert.match(probe,/resolvedDirectStreamRef\.current = mediaKey/);
  assert.match(probe,/media\.kind === 'live-hls'/);
  assert.match(probe,/https:\/\/pwmax\.live\/key\?next=/);
});

test("live retry accepts a valid MPD returned to HLS request, no proxy or signature rewrites",()=>{
  const a=watch.indexOf("async function requestContainer(");
  const b=watch.indexOf("setVideoPayload(last || {})",a);
  assert.ok(a>=0&&b>a);
  const retry=watch.slice(a,b);
  assert.match(retry,/manualDeviceChoice === null/);
  assert.match(retry,/media\.kind === 'live-dash'/);
  assert.match(retry,/requestedContainerType: 'DASH'/);
  assert.match(retry,/setPlaybackDeviceMode\('DASH'\)/);
  assert.match(watch,/let proxyUrl = String\(videoPayload\.data\.url \|\| ""\)/);
  assert.match(watch,/await player\.load\(proxyUrl\)/);
  assert.doesNotMatch(watch,/videoUrl\.replace\(["']https:\/\//);
});

test("recorded media remains on its pre-existing DASH/proxy authorization path",()=>{
  assert.match(watch,/playbackKind === 'recorded' && payload\?\.data\?\.url/);
  assert.match(watch,/playbackKind === 'recorded' && playbackDeviceMode === 'pending'/);
  assert.match(watch,/if \(playbackKind === 'live'\) qs\.set\('liveMode', '1'\)/);
  assert.match(watch,/manualDeviceChoice === 'DASH' && !genuineDash/);
});
