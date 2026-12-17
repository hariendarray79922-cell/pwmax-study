import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const runtime = readFileSync(new URL("../../components/PwmaxRuntime.tsx", import.meta.url), "utf8");

test("Watch keeps playback calls on the resolver and uses the shared schedule reader", () => {
  const calls = [...watch.matchAll(/\bfetch\s*\(\s*([^,]+)/g)];
  assert.ok(calls.length > 0);
  for (const [, target] of calls) {
    assert.match(target, /^['"`]https:\/\/api-v2\.pwmax\.live\/api\/resolver\?/);
  }
  assert.doesNotMatch(watch, /WebSocket|EventSource|lecture-aux|live-reactions|live-poll|proxy-hls-key|resolver\/comments|testdpp-solution-video-url|ManualMpdInspector/);
  assert.match(runtime, /if \(isWatch\) return;[\s\S]*fetch\(/);
});

test("recorded resources are bundled with playback and live polling stays off", () => {
  assert.match(watch, /applyResources\(rawJson\)/);
  assert.match(watch, /applyResources\(payload\)/);
  assert.match(watch, /if \(playbackKind !== "recorded"\) return;[\s\S]+setLecturePolls\(polls\)/);
  assert.match(watch, /<LecturePollPanel[\s\S]*live=\{false\}/);
});

test("Watch opens schedule attachments on demand without legacy fallback", () => {
  assert.match(watch, /activePanel !== "attachments"[\s\S]+readStudyVpsScheduleAttachments\(batchId, subjectId, scheduleId, signal\)/);
  assert.match(watch, /return \(\) => controller\.abort\(\)/);
  assert.doesNotMatch(watch, /readStudyBatchMetadata|readStudyScheduleAttachmentMetadata|data\?\.attachments/);
  assert.match(watch, /source:"dpp", testSource:"BATCH_QUIZ", batchScheduleId:scheduleId/);
});

test("Ask AI is a placeholder in both toolbars", () => {
  assert.equal(watch.match(/\{askButton\}/g)?.length, 2);
  assert.match(watch, /className="ask-ai"[^>]+disabled>/);
  assert.doesNotMatch(watch, /chatgpt|navigator\.clipboard|aiPrompt|ai-body/i);
});

test("loading and failure keep Back and Retry accessible before device selection", () => {
  assert.match(watch, /showControls \|\| !playing \|\| showStatus/);
  const controls = watch.slice(watch.indexOf("{/* Overlay Controls */"));
  assert.match(controls, /aria-label="Back"[\s\S]+role="alert"[\s\S]+onClick=\{onRetry\}>Retry[\s\S]+className="bottom-bar"/);
  assert.match(watch, /setTimeout\(\(\) => setTimedOut\(true\), 25000\)/);
  assert.match(watch, /onRetry=\{\(\) => setAttempt/);
  assert.doesNotMatch(watch, /window\.location\.reload\(/);
});

test("Watch separates PDF view, download and DPP start", () => {
  assert.match(watch, /<StudyEyeIcon/);
  assert.match(watch, /<StudyDownloadIcon/);
  assert.match(watch, /viewStudyFile\(item.url\)/);
  assert.match(watch, /downloadUrl = "\/watch\/download\?" \+ new URLSearchParams/);
  assert.match(watch, /downloadStudyFile\(downloadUrl, name, !nativeDownload\)/);
  assert.match(watch, /markAssessmentClick\(sessionStorage, batchId, item.testId\)/);
  assert.match(watch, /onClick=\{\(\) => startDpp\(att\)\}>Start/);
});

test("resource tabs only display Timeline and Attachments", () => {
  const start = watch.indexOf('className="resource-switch"');
  const tabs = watch.slice(start, watch.indexOf('</div>', start));
  assert.equal(tabs.match(/<button/g)?.length,2);
  assert.match(tabs,/Timeline/);
  assert.match(tabs,/Attachments/);
  assert.doesNotMatch(watch,/setComments|comments-body|setActivePanel\(["']comments/);
});

test("Watch DPP launch includes the topic player mode and context", () => {
  const launch = watch.slice(watch.indexOf("function startDpp("),watch.indexOf("const toggleAttachments"));
  assert.match(launch,/mode:"dpp", cohortId:batchId, title:item.title/);
  assert.match(launch,/topicId:item.chapterId, chapterId:item.chapterId/);
  assert.match(launch,/exerciseId:item.dppId, dppId:item.dppId/);
  assert.match(launch,/router.push\("\/study\/tests\/" \+ encodeURIComponent\(item.testId\)/);
});

test("Watch picture gestures and keyboard use the same bounded seek as the toolbar", () => {
  assert.match(watch, /if \(press.double\) \{\s*skip\(press.direction\)/);
  assert.match(watch, /"ArrowLeft" \? -10 : event.key === "ArrowRight" \? 10/);
  assert.match(watch, /onLostPointerCapture=\{cancelPointer\}/);
  assert.match(watch, /prevRateRef.current = video.playbackRate;\s*video.playbackRate = 2;/);
  assert.match(watch, /videoRef.current.playbackRate = prevRateRef.current/);
  assert.doesNotMatch(watch, /e.target === e.currentTarget && !isYoutubeVideo && !showStatus\) togglePlay/);
});

test("Watch downloads only serve schedule-approved PDFs from the fixed static origin", () => {
  const route = readFileSync(new URL("./download/route.ts", import.meta.url), "utf8");
  assert.match(route, /readStudyVpsScheduleAttachments\(batchId, subjectId, scheduleId, request.signal\)/);
  assert.match(route, /row.url === "https:\/\/static\.pw\.live" \+ path/);
  assert.match(route, /fetch\(file.url,[\s\S]*credentials: "omit", redirect: "error"/);
  assert.match(route, /"Content-Disposition": "attachment;/);
});
