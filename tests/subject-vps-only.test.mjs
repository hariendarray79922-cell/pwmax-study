import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const source=readFileSync(new URL("../app/study/batches/[batchId]/subjects/[subjectSlug]/page.tsx",import.meta.url),"utf8");
test("Subject API allows only VPS public metadata and never redirects",()=>{
  assert.match(source,/const SUBJECT_CDN = "https:\/\/api-v2\.pwmax\.live"/);
  assert.match(source,/request\.origin !== SUBJECT_CDN/);
  assert.match(source,/if\(!keys\) throw new Error\("Unsupported subject API"\)/);
  assert.match(source,/credentials:"omit",redirect:"error"/);
  assert.match(source,/X-PWMAX-Public-Metadata/);
  assert.match(source,/batchTagType:target==="study-material"\?"STUDY_MATERIAL":"UNITS"/);
  assert.match(source,/route==="\/api\/batch-subjects"\?"\/api\/batch-details":route/);
  assert.match(source,/if\(chapterItems\?\.length===0\)/);
});
test("Digital Books is visible but only shows a local message",()=>{
  assert.doesNotMatch(source,/\/api\/digital-books|\/api\/ncert-chapters|openDigitalBook|loadBooksStatus/);
  assert.match(source,/className="digital-books-unavailable"\s+aria-disabled="true"\s+title=\{DIGITAL_BOOKS_MESSAGE\}\s+onClick=\{\(\)=>setDigitalBooksNotice\(true\)\}/);
  assert.match(source,/role="status"/);
});