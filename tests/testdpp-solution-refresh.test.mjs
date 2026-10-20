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

test("Watch restores old solution URLs through short-lived Review proof, not another Start or Submit", () => {
  const watch = readFileSync(new URL("../app/watch/page.tsx",import.meta.url),"utf8");
  const testPage = readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");
  const resolver = watch.slice(watch.indexOf("async function resolveReviewSolutionVideo()"), watch.indexOf("  if (isYoutubeVideo || (manualDeviceChoice === null"));
  assert.match(resolver,/mode: "review", refresh: "1"/);
  assert.match(resolver,/x-pwmax-review-proof/);
  assert.match(resolver,/freshSolutionVideoFromReview/);
  assert.match(resolver,/credentials: "include"/);
  assert.doesNotMatch(resolver,/action:\s*["'](?:start|submit|resume)/i);
  assert.match(testPage,/assessmentKind: isDpp \? "dpp" : "test"/);
  assert.match(testPage,/batchScheduleId/);
  assert.match(watch,/\/api\/get-video-url/);
});
