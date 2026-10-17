import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const component = readFileSync(new URL("./LecturePollPanel.tsx", import.meta.url),"utf8");
const styles = readFileSync(new URL("./lecture-polls.css", import.meta.url),"utf8");

test("PW reference poll keeps a right-side panel with options, video timer, skip and submit", () => {
  for (const name of [
    "pw-poll-question-card","pw-poll-option-letter","pw-poll-timer-ring",
    "pw-poll-timer-urgent","Skip poll","Submit answer","All polls",
    "Leaderboard","Practice only"
  ]) assert.ok(component.includes(name) || styles.includes(name),"Missing "+name);
  assert.match(component, /recordedPollOutcome\(active, saved, currentTime\)/);
  assert.match(component, /recordedPollRevealReady\(active, currentTime\)/);
  assert.match(component, /recordedPollClock\(active, currentTime\)/);
  assert.match(component, /className="pw-poll-options"/);
  assert.match(component, /type="button" disabled=\{!voting\}/);
});

test("correct/wrong and vote bars are gated on recorded video result timestamp", () => {
  assert.match(component, /const right = resultReady && active\.correctOptionIds\.includes\(option\.id\)/);
  assert.match(component, /const wrong = Boolean\(resultReady && submitted/);
  assert.match(component, /const revealedVotes = resultReady && active\.votes\.length > 0/);
  assert.match(component, /\{revealedVotes && vote &&/);
});

test("poll TSX parses and mobile reduced-motion styles exist", () => {
  const parsed=ts.createSourceFile("LecturePollPanel.tsx",component,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  assert.deepEqual(parsed.parseDiagnostics.map(e=>ts.flattenDiagnosticMessageText(e.messageText,"\n")),[]);
  assert.match(styles, /@media\(max-width:470px\)/);
  assert.match(styles, /@media\(prefers-reduced-motion:reduce\)/);
});
