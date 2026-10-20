import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshSolutionVideoFromReview } from "../lib/testdpp-solution-video.ts";

const QID = "6a325b6983d7b877d8f39c40";
const OLD = "https://media.example.test/video/master.mpd?Signature=OLD";
const NEW = "https://media.example.test/video/master.mpd?Signature=NEW";
const ready = video => ({
  success: true,
  answerKeyReady: true,
  previewCached: true,
  data: { r: 1, q: [{ i: QID, v: video, a: ["correct"] }] }
});

test("refresh picks matching question's new signed MPD without another Submit", () => {
  assert.equal(freshSolutionVideoFromReview(ready({u: NEW}),QID,OLD),NEW);
  assert.equal(freshSolutionVideoFromReview(ready([{u:NEW}]),QID,OLD),NEW);
  assert.equal(freshSolutionVideoFromReview(ready({b:"https://media.example.test/video",k:"master.mpd?Signature=NEW"}),QID,OLD),NEW);
  assert.equal(freshSolutionVideoFromReview(ready({u:OLD}),QID,OLD),"");
});

test("rejects unknown question, unfinished Preview, unsafe URL, and non-MPD assets", () => {
  assert.equal(freshSolutionVideoFromReview(ready({u:NEW}),"not-this-question",OLD),"");
  assert.equal(freshSolutionVideoFromReview({...ready({u:NEW}), answerKeyReady:false},QID,OLD),"");
  assert.equal(freshSolutionVideoFromReview({...ready({u:NEW}),data:{r:0,q:[]}},QID,OLD),"");
  assert.equal(freshSolutionVideoFromReview(ready({u:"javascript:alert(1)"}),QID,OLD),"");
  assert.equal(freshSolutionVideoFromReview(ready({u:"http://media.example.test/master.mpd"}),QID,OLD),"");
  assert.equal(freshSolutionVideoFromReview(ready({u:"https://media.example.test/video.mp4"}),QID,OLD),"");
});

test("Watch fetches proof-gated solution playback proxy without any resubmit", () => {
  const watch=readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
  const testPage=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const begin=watch.indexOf("async function resolveReviewSolutionVideo()");
  const end=watch.indexOf("  // Always declare the normal lecture resolver hook",begin);
  const block=watch.slice(begin,end);
  assert.ok(begin > 0 && end > begin);
  assert.match(block,/\/api\/testdpp-solution-video-url\?/);
  assert.match(block,/x-pwmax-review-proof/);
  assert.match(block,/credentials: "include"/);
  assert.match(block,/proxy\.pwmax\.live\/stream\//);
  assert.doesNotMatch(block,/action:\s*["'](?:start|submit|resume)/i);
  assert.match(testPage,/assessmentKind: isDpp \? "dpp" : "test"/);
});
