import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

test("Manual MPD inspector and Watch page contain valid TSX syntax", () => {
  for (const file of ["app/watch/ManualMpdInspector.tsx", "app/watch/page.tsx"]) {
    const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const diagnostics = ast.parseDiagnostics || [];
    const messages = diagnostics.map(d => {
      const pos = ast.getLineAndCharacterOfPosition(d.start || 0);
      return `${file}:${pos.line + 1}:${pos.character + 1} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
    });
    assert.deepEqual(messages, [], "TSX syntax errors:\n" + messages.join("\n"));
  }
});

test("Manual MPD normalizes success/error metadata for strict TypeScript", () => {
  const source = readFileSync(new URL("../app/watch/ManualMpdInspector.tsx", import.meta.url), "utf8");
  assert.match(source, /type ManualMpdReport = \{/);
  assert.match(source, /const report = useMemo<ManualMpdReport>/);
  assert.match(source, /const EMPTY_MANUAL_REPORT: ManualMpdReport/);
  assert.match(source, /setKid\(previous => previous \|\| detectedKid\)/);
  assert.match(source, /setPssh\(previous => previous \|\| detectedPssh\)/);
});

test("Manual Send error alert closes before optional MPD XML section", () => {
  const source = readFileSync(new URL("../app/watch/ManualMpdInspector.tsx", import.meta.url), "utf8");
  assert.match(source, /\{error && <p role="alert"[^>]*>\{error\}<\/p>\}/);
  assert.match(source, /\{error && <p role="alert"[^>]*>\{error\}<\/p>\}\s*<details/);
});
