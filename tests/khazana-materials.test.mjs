import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const panel = readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url), "utf8");
const materials = readFileSync(new URL("../components/KhazanaMaterials.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/infinityLearning.css", import.meta.url), "utf8");
const catalog = readFileSync(new URL("../lib/public-khazana-catalog.ts", import.meta.url), "utf8");

test("HAR identifies four PW sub-topic categories: Lectures Notes Dpp's and Dpp's Sol", () => {
  assert.match(panel, /"Lectures", "Notes", "Dpp's", "Dpp's Sol"/);
  assert.match(materials, /"Lectures", "Notes", "Dpp's", "Dpp's Sol"/);
  assert.match(panel, /dpp.*(?:sol|answer)/);
  assert.match(panel, /<KhazanaMaterials/);
  assert.match(panel, /onSelect=\{selectCategory\}/);
  assert.match(panel, /selectedId=\{level === "contents" \? path\[4\]\?\.id/);
  assert.doesNotMatch(panel, /activeCategory|DPP PDF|DPP Solution|Lecture Notes/);
});

test("captured API hierarchy uses real program/subject/chapter/topic/category IDs, not a generic invented route", () => {
  for (const piece of [
    '/subjects/" + ids[1]',
    '/chapters/" + ids[2]',
    '/topics/" + ids[3]',
    '/sub-topic/" + ids[4] + "/contents"',
    '/contents/sub-topic'
  ]) assert.ok(catalog.includes(piece), piece);
  assert.match(panel, /level === "subtopics" \|\| level === "contents"/);
  assert.match(catalog, /level === "topics" \|\| level === "contents" \? 20/);
});

test("normal-batch-style materials use attachment icon/title/type/action without pretending video URLs exist", () => {
  assert.match(materials, /attachment-item/);
  assert.match(materials, /attachment-item-icon/);
  assert.match(materials, /attachment-item-copy/);
  assert.match(materials, /ResourceIcon/);
  assert.match(materials, /role="tablist"/);
  assert.match(materials, /aria-selected=/);
  assert.match(materials, /Access status for/);
  assert.match(materials, /Available after authorized access/);
  assert.match(materials, /isAuthorizedDocumentLink/);
  assert.match(materials, /rel="noopener noreferrer"/);
  assert.doesNotMatch(materials, /Bearer|fileId|videoUrl|localStorage|sessionStorage/);
});

test("empty DPP solutions are honestly represented and resource pages append via Load More", () => {
  assert.match(materials, /No \{selected.tab\} available in this section/);
  assert.match(materials, /items\.map\(\(item\)/);
  assert.match(panel, /mergeKhazanaItems\(previousItems, nextItems\)/);
  assert.match(panel, /hasMoreKhazanaItems\(previousItems, nextItems/);
  assert.match(panel, /className="ilm-load-more-button"/);
  assert.match(css, /\.ilm-material-list\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("material tabs and SVG icons parse as TSX, mobile styles remain responsive", () => {
  const parsed = ts.createSourceFile("KhazanaMaterials.tsx", materials,
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.deepEqual(parsed.parseDiagnostics.map(x =>
    ts.flattenDiagnosticMessageText(x.messageText, "\n")), []);
  assert.match(css, /@media\(max-width:540px\)/);
  assert.match(css, /\.ilm-material-tab:focus-visible/);
});
