import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const component = readFileSync(new URL("./LecturePollPanel.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./lecture-polls.css", import.meta.url), "utf8");
const watch = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("active poll matches PW reference: headline, square boxes, large timer and footer", () => {
  for (const title of ["Multiple Type Choice Poll", "Single Type Choice Poll",
      "Polling started", "Skip Poll", "Submit Answer"]) {
    assert.ok(component.includes(title), "Missing PW reference element: " + title);
  }
  for (const cls of ["pw-poll-reference-layout", "pw-poll-active-heading",
      "pw-poll-active-options", "pw-poll-reference-option",
      "pw-poll-reference-checkbox", "pw-poll-reference-clock",
      "pw-poll-reference-time", "pw-poll-reference-footer"]) {
    assert.ok(component.includes(cls), "Missing active poll element " + cls);
    assert.ok(styles.includes("." + cls), "Missing style for " + cls);
  }
  assert.doesNotMatch(component, /pw-poll-question-card|pw-poll-timer-ring|pw-poll-option-letter/,
    "Do not reintroduce the redundant question card or circular/pill options");
  assert.match(component, /aria-pressed=\{picked\}/);
  assert.match(component, /data-poll-type=\{active.type === "MULTIPLE"/);
  assert.match(styles, /pw-poll-reference-checkbox\{width:20px;height:20px/);
  assert.match(styles, /data-poll-type="single"/);
});

test("PW MAX poll sidebar is wider on desktop only, not chat/timeline", () => {
  assert.match(watch, /side-panel side-panel-polls/);
  assert.match(watch, /\.side-panel\.side-panel-polls \{ width: 396px; max-width: 42vw; \}/);
  assert.match(watch, /onSkip=\{\(\) => \{ setSelectedPollId\(null\); setActivePanel\('none'\); \}\}/);
  assert.match(component, /onClick=\{onSkip\}>Skip Poll/);
});

test("results and official vote percentages stay locked to the video result time", () => {
  assert.match(component, /recordedPollOutcome\(active, saved, currentTime\)/);
  assert.match(component, /recordedPollRevealReady\(active, currentTime\)/);
  assert.match(component, /recordedPollClock\(active, currentTime\)/);
  assert.match(component, /const right = resultReady && active.correctOptionIds.includes\(option.id\)/);
  assert.match(component, /const wrong = Boolean\(resultReady && submitted/);
  assert.match(component, /\{resultReady && vote && <span className="pw-poll-reference-votes"/);
  assert.match(component, /disabled=\{!voting\}/);
  assert.match(component, /PW MAX practice/);
});

test("poll TSX parses, layout supports mobile and reduced motion", () => {
  const parsed = ts.createSourceFile("LecturePollPanel.tsx", component,
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.deepEqual(parsed.parseDiagnostics.map(e =>
    ts.flattenDiagnosticMessageText(e.messageText, "\n")), []);
  for (const media of ["@media(max-width:470px)", "@media(prefers-reduced-motion:reduce)"]) {
    assert.ok(styles.includes(media), "Missing responsive feature " + media);
  }
});
