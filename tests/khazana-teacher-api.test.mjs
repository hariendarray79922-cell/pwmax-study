import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const helper = readFileSync(new URL("../lib/public-khazana-catalog.ts", import.meta.url), "utf8");
const output = ts.transpileModule(helper, {
  fileName: "public-khazana-catalog.ts",
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true
});
const errors = (output.diagnostics || []).filter(e => e.category === ts.DiagnosticCategory.Error);
assert.equal(errors.length, 0, "Teacher public catalogue helper must transpile");
const { fetchPublicKhazanaTeacherCourses, fetchPublicKhazanaTeacherFilters,
  fetchPublicKhazanaCatalog } = await import(
    "data:text/javascript;base64," + Buffer.from(output.outputText).toString("base64")
);
const program = "62cd3a81c521a200190acaca";
const teacherId = "6049eacf7362dc0072ae3d99";
const subjectId = "62cd3aaca3f615001816577e";
const chapter = "6316d649634a7b0018bee443";
const image = {
  baseUrl: "https://static.pw.live/",
  key: "5eb393ee95fab7468a79d189/public-teacher.png"
};
const ctrl = () => new AbortController();
function json(value, status=200) {
  return new Response(JSON.stringify(value), {status, headers: {"content-type":"application/json"}});
}
async function mock(fetcher, fn) {
  const prev = globalThis.fetch;
  globalThis.fetch = fetcher;
  try { return await fn(); } finally { globalThis.fetch = prev; }
}
const row = (overrides={}) => ({
  _id: chapter, name: "Advanced Prahar Maths (2023)",
  subjectId, teacherName: "Kundan Kumar Sir", year: {name:"2023"},
  teacher: {_id:teacherId, imageId:image}, courseType:{name:"Complete"},
  batchType:{name:"Khazana 2023"}, ...overrides
});

test("teacher photo cards keep stable ID and allowed static PW image", async () => {
  await mock(async () => json({success:true,data:[row()]}), async () => {
    const result = await fetchPublicKhazanaCatalog("chapters",
      [{id:program},{id:subjectId}], 1, ctrl().signal);
    assert.equal(result.items[0].teacherId, teacherId);
    assert.equal(result.items[0].subjectId, subjectId);
    assert.equal(result.items[0].imageUrl, image.baseUrl + image.key);
  });
});
test("missing teacher.imageId falls back to public course imageId", async () => {
  await mock(async () => json({success:true,data:[row({
    teacher: {_id:teacherId}, imageId:image
  })]}), async () => {
    const result = await fetchPublicKhazanaCatalog("chapters",
      [{id:program},{id:subjectId}], 1, ctrl().signal);
    assert.equal(result.items[0].imageUrl, image.baseUrl + image.key);
  });
});
test("unsafe or signed teacher images remain suppressed", async () => {
  await mock(async () => json({success:true,data:[
    row({teacher:{_id:teacherId,imageId:{baseUrl:"https://evil.example/",key:"private.png"}},
      imageId:{baseUrl:"https://static.pw.live/",key:"../secret.png?token=a"}})
  ]}), async () => {
    const result = await fetchPublicKhazanaCatalog("chapters",
      [{id:program},{id:subjectId}], 1, ctrl().signal);
    assert.equal(result.items[0].imageUrl, "");
  });
});
test("teacher click API uses exact teacherId chapters?page=1 without user JWT or cookies", async () => {
  await mock(async (url, opts) => {
    const u = new URL(url);
    assert.equal(u.pathname, "/v2/programs/"+program+"/teacher/"+teacherId+"/chapters");
    assert.equal(u.searchParams.get("page"),"1");
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.mode,"cors");
    assert.deepEqual(opts.headers,{Accept:"application/json"});
    return json({success:true,data:[row()]});
  }, async () => {
    const d = await fetchPublicKhazanaTeacherCourses(program,teacherId,1,ctrl().signal);
    assert.equal(d.items.length,1);
    assert.equal(d.items[0].teacherId,teacherId);
    assert.equal(d.items[0].subjectId,subjectId);
    assert.equal(d.items[0].title,"Advanced Prahar Maths (2023)");
    assert.equal(d.hasMore,false);
    assert.doesNotMatch(JSON.stringify(d),/Bearer|token=|videoUrl/);
  });
});
test("teacher course API load more uses page 2 and detects ten-item page", async () => {
  await mock(async (url) => {
    assert.equal(new URL(url).searchParams.get("page"),"2");
    const ids = Array.from({length:10},(_,index) => index.toString(16).padStart(24,"0"));
    return json({success:true,data:ids.map(id=>row({_id:id}))});
  }, async () => {
    const d = await fetchPublicKhazanaTeacherCourses(program,teacherId,2,ctrl().signal);
    assert.equal(d.items.length,10);
    assert.equal(d.hasMore,true);
  });
});
test("teacher filter URL uses exact teacherId and normalizes safe filter options", async () => {
  await mock(async (url, opts) => {
    const u=new URL(url);
    assert.equal(u.pathname,"/v2/programs/"+program+"/filters");
    assert.equal(u.searchParams.get("teacherId"),teacherId);
    assert.equal(opts.credentials,"omit");
    return json({success:true,data:{filters:[
      {key:"year",options:[{name:"2026"},{name:"2025"}]},
      {key:"courseType",options:[{name:"Complete"}]},
      {key:"jwt",options:[{name:"never-propagate"}]}
    ]}});
  }, async () => {
    const facets=await fetchPublicKhazanaTeacherFilters(program,teacherId,ctrl().signal);
    assert.deepEqual(facets.year,["2026","2025"]);
    assert.deepEqual(facets.courseType,["Complete"]);
    assert.equal(facets.jwt,undefined);
  });
});
test("HTTP 400 filters or 403 teacher courses must not loop into unauthorized tokens", async () => {
  let calls=0;
  await mock(async () => {calls++;return json({success:false},400);},async () => {
    await assert.rejects(fetchPublicKhazanaTeacherFilters(program,teacherId,ctrl().signal),/HTTP 400/);
  });
  assert.equal(calls,1);
  await mock(async () => {calls++;return json({success:false},403);},async () => {
    await assert.rejects(fetchPublicKhazanaTeacherCourses(program,teacherId,1,ctrl().signal),/HTTP 403/);
  });
  assert.equal(calls,2);
});
test("malformed teacherId or programId is refused before making network requests", async () => {
  await mock(async () => {throw Error("Unexpected fetch");}, async () => {
    await assert.rejects(fetchPublicKhazanaTeacherCourses(program,"wrong-id",1,ctrl().signal),/Invalid Khazana teacher/);
    await assert.rejects(fetchPublicKhazanaTeacherFilters("bad",teacherId,ctrl().signal),/Invalid Khazana teacher/);
  });
});
test("teacher UI uses teacher-specific endpoint, advanced filters, and photo fallback", () => {
  const home=readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url),"utf8");
  const detail=readFileSync(new URL("../components/KhazanaTeacherCourses.tsx", import.meta.url),"utf8");
  assert.match(home,/setSelectedTeacher\(\{ id: course.teacherId, name \}\)/);
  assert.match(home,/programId=\{programId\}/);
  assert.match(detail,/fetchPublicKhazanaTeacherCourses\(programId, teacherId, 1, abort.signal\)/);
  assert.match(detail,/fetchPublicKhazanaTeacherFilters\(programId, teacherId, abort.signal\)/);
  for(const label of ["Teacher filter subject","Teacher filter year","Teacher filter course type",
    "Teacher filter batch","Sort teacher courses","Clear filters","Load More Courses"])
    assert.ok(detail.includes(label),label);
  assert.match(detail,/onError=\{\(\) => setPhotoStep\(\(v\) => v \+ 1\)\}/);
  assert.match(detail,/if \(s\) onOpenCourse\(s, course\)/);
  const parsed=ts.createSourceFile("KhazanaTeacherCourses.tsx",detail,
    ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  assert.deepEqual(parsed.parseDiagnostics.map(x=>ts.flattenDiagnosticMessageText(x.messageText,"\n")),[]);
});

test("teacher and course cards try a secondary public portrait if the first image breaks", () => {
  const home=readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url),"utf8");
  const detail=readFileSync(new URL("../components/KhazanaTeacherCourses.tsx", import.meta.url),"utf8");
  for(const source of [home,detail]) {
    assert.match(source, /fallbackImageUrl/);
    assert.match(source, /course.imageUrl !== course.fallbackImageUrl/);
    assert.match(source, /photoStep === 0 \? primary : photoStep === 1 \? alternate/);
  }
  assert.match(detail,/fallbackCourses=|fallbackCourses\.length/);
});

test("teacher page uses one compact functional back button and no redundant long copy", () => {
  const detail = readFileSync(new URL("../components/KhazanaTeacherCourses.tsx", import.meta.url), "utf8");
  const home = readFileSync(new URL("../components/KhazanaCourseHome.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/infinityLearning.css", import.meta.url), "utf8");
  assert.match(detail, /aria-label="Back to teachers"/);
  assert.match(detail, /onClick=\{onBack\}>← Teachers/);
  assert.doesNotMatch(detail, /Back to teachers<\/button>|KHAZANA · TEACHER COURSES/);
  assert.doesNotMatch(detail, /PW provided .* teacher filter categories|Only course names and public teacher images are displayed/);
  assert.doesNotMatch(home, /Entire Syllabus\. One Destination\.|Tap a teacher to open all their Khazana courses/);
  assert.match(css, /\.ilm-card:has\(\.ilm-teacher-detail\) > \.ilm-heading \.ilm-back\{display:none\}/);
  assert.match(css, /\.ilm-card:has\(\.ilm-khazana-home\) > \.ilm-section-head,/);
  assert.match(detail, /setRefresh\(\(n\) => n \+ 1\)/);
  const parsed = ts.createSourceFile("KhazanaTeacherCourses.tsx", detail, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.deepEqual(parsed.parseDiagnostics.map(x => ts.flattenDiagnosticMessageText(x.messageText, "\\n")), []);
});
