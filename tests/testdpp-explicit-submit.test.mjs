import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../app/study/tests/[testId]/page.tsx",import.meta.url),"utf8");

test("bootstrap GET must not send START RESUME or REATTEMPT",()=>{
 const bootstrap=source.slice(source.indexOf("async function bootstrap()"),source.indexOf("// Preview is not warmed in the browser"));
 assert.ok(bootstrap.length>0);
 assert.ok(!bootstrap.includes('qs.set("action", requestedAction)'));
 assert.match(bootstrap,/mode: "attempt"/);
});
test("submit never skips API based solely on locally visible correct answers",()=>{
 const body=source.slice(source.indexOf("const submitWithPreview = useCallback("),source.indexOf("  useEffect(() => {\n    if (!isDpp || !ready || submitted)"));
 assert.ok(body.length>0);
 assert.ok(!body.includes('if (hasUsableAnswerKey(state.questions)) {'));
 assert.match(body,/getTestJson\([\s\S]*submitParams/);
 assert.match(body,/submitBody.action = "submit"/);
});
test("explicit user submit may repair missing mapping or cohort on backend",()=>{
 assert.ok(!source.includes('throw new Error("mappingId missing. Start/Resume the assessment first.")'));
 assert.ok(!source.includes('throw new Error("cohortId missing.")'));
});
