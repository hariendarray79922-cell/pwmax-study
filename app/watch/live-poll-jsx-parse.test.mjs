import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Next's SWC build rejects malformed JSX before type checking. Keep this
// parser-level regression independent from Cloudflare deployment.
for (const name of ["LivePollPanel.tsx", "LecturePollPanel.tsx", "page.tsx"]) {
  test(name + " parses as valid TSX", () => {
    const source = readFileSync(new URL("./" + name, import.meta.url), "utf8");
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const issues = file.parseDiagnostics.map(d =>
      (d.file?.getLineAndCharacterOfPosition(d.start ?? 0).line ?? 0) + 1 + ": " +
      ts.flattenDiagnosticMessageText(d.messageText, " "));
    assert.deepEqual(issues, []);
  });
}

test("live answer Submit callback closes JSX expression before its label", () => {
  const source = readFileSync(new URL("./LivePollPanel.tsx", import.meta.url), "utf8");
  assert.match(source, /onClick=\{\(\)=>\{[\s\S]*?\}\}>Submit/);
  assert.match(source, /poll\.type==="INTEGER"/);
  assert.match(source, /poll\.type === "MULTIPLE" \? \(selected\.length \|\| 1\)/);
});
