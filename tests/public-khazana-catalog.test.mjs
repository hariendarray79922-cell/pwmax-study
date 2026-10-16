import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../lib/public-khazana-catalog.ts", import.meta.url), "utf8");
const transpiled = ts.transpileModule(source, {
  fileName: "public-khazana-catalog.ts",
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true
});
const errors = (transpiled.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
assert.equal(errors.length, 0, "Public Khazana catalogue TypeScript must transpile");
const { fetchPublicKhazanaCatalog } = await import(
  "data:text/javascript;base64," + Buffer.from(transpiled.outputText).toString("base64")
);

const PROGRAM = "62cd3a81c521a200190acaca";
const SUBJECT = "62cd3a992a17bc0011863993";
const CHAPTER = "69c27193974b391b3b608def";
const TOPIC = "69c27223c46e33b234c60179";
const SUBTOPIC = "69c2722399717454127618d3";
const selected = [
  { id: PROGRAM, title: "Khazana" },
  { id: SUBJECT, title: "Physics" },
  { id: CHAPTER, title: "Physics (2026)" },
  { id: TOPIC, title: "Current Electricity" },
  { id: SUBTOPIC, title: "Lectures" }
];
const controller = () => new AbortController();
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json" }
  });
}
async function mockFetch(mock, task) {
  const previous = globalThis.fetch;
  globalThis.fetch = mock;
  try { return await task(); } finally { globalThis.fetch = previous; }
}

test("Subjects use live verified /subjects endpoint and normalize returned course names", async () => {
  await mockFetch(async (url, options) => {
    assert.equal(new URL(url).pathname, "/v2/programs/" + PROGRAM + "/subjects");
    assert.equal(new URL(url).search, "", "Subjects listing does not accept pagination query");
    assert.equal(options.credentials, "omit");
    assert.equal(options.mode, "cors");
    assert.equal(options.headers.Authorization, undefined);
    return json({ success: true, data: [
      { _id: SUBJECT, name: "Complete Physics - 12th" },
      { _id: "62cd3aa091598500118968bf", name: "Complete Chemistry - 12th" }
    ] });
  }, async () => {
    const data = await fetchPublicKhazanaCatalog("subjects", selected, 1, controller().signal);
    assert.equal(data.items.length, 2);
    assert.equal(data.items[0].title, "Complete Physics - 12th");
    assert.equal(data.authMode, "public-browser");
    assert.equal(data.hasMore, false);
  });
});

test("Legacy /filters may be used after /subjects HTTP 400, never after 401/403", async () => {
  const paths = [];
  await mockFetch(async (url) => {
    paths.push(new URL(url).pathname);
    if (paths.length === 1) return json({ success: false }, 400);
    return json({ success: true, data: {
      filters: [{ key: "subjectId", options: [
        { name: "All", value: "all" },
        { name: "Complete Physics - 12th", value: SUBJECT }
      ] }]
    } });
  }, async () => {
    const data = await fetchPublicKhazanaCatalog("subjects", selected, 1, controller().signal);
    assert.deepEqual(paths, [
      "/v2/programs/" + PROGRAM + "/subjects",
      "/v2/programs/" + PROGRAM + "/filters"
    ]);
    assert.equal(data.items.length, 1);
  });
});

test("Chapters use page and limit=10 matching the original HAR", async () => {
  await mockFetch(async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.pathname, "/v2/programs/" + PROGRAM + "/subjects/" + SUBJECT + "/chapters/list");
    assert.equal(parsed.searchParams.get("page"), "2");
    assert.equal(parsed.searchParams.get("limit"), "10");
    return json({ success: true, data: [{ _id: CHAPTER,
      name: "Physics (2026)", description: "Rajwant Singh Sir" }] });
  }, async () => {
    const data = await fetchPublicKhazanaCatalog("chapters", selected, 2, controller().signal);
    assert.equal(data.items[0].subtitle, "Rajwant Singh Sir");
  });
});

test("Levels map to exact HAR paths without credentials", async () => {
  const paths = [
    ["topics", "/topics/list"],
    ["subtopics", "/contents/sub-topic"],
    ["contents", "/sub-topic/" + SUBTOPIC + "/contents"]
  ];
  let position = 0;
  await mockFetch(async (url, options) => {
    const suffix = paths[position++][1];
    assert.ok(new URL(url).pathname.endsWith(suffix));
    assert.equal(options.credentials, "omit");
    return json({ success: true, data: [{ _id: SUBTOPIC, name: "Lectures" }] });
  }, async () => {
    for (const [level] of paths) await fetchPublicKhazanaCatalog(level, selected, 1, controller().signal);
  });
  assert.equal(position, 3);
});

test("LECTURE and NOTES nested data are safely listed without signed media or file IDs", async () => {
  await mockFetch(async () => json({ success: true, data: [
    { type: "LECTURE", data: {
      _id: "69c27225f59910379c4713f9", title: "Current Electricity 01",
      videoUrl: "https://example.test/secret.mpd?token=private",
      videoDetails: { duration: "00:59:19" }
    } },
    { type: "NOTES", data: {
      _id: "69c272251c469b89d17d27bf",
      title: "Current Electricity 01 Class Notes", fileId: { key: "private-secret" }
    } }
  ] }), async () => {
    const value = await fetchPublicKhazanaCatalog("contents", selected, 1, controller().signal);
    assert.equal(value.items.length, 2);
    assert.equal(value.items[0].title, "Current Electricity 01");
    assert.equal(value.items[0].duration, "00:59:19");
    assert.equal(value.items[1].title, "Current Electricity 01 Class Notes");
    assert.ok(!JSON.stringify(value).includes("private"));
    assert.equal(value.items[0].url, "");
  });
});

test("CORS/preflight network failure retries only a simple anonymous browser GET", async () => {
  let count = 0;
  await mockFetch(async (_url, opts) => {
    count++;
    assert.equal(opts.credentials, "omit");
    if (count === 1) throw new TypeError("CORS preflight blocked");
    assert.deepEqual(opts.headers, { Accept: "application/json" });
    return json({ success: true, data: [{ _id: CHAPTER, name: "Physics" }] });
  }, async () => {
    const value = await fetchPublicKhazanaCatalog("chapters", selected, 1, controller().signal);
    assert.equal(value.items.length, 1);
  });
  assert.equal(count, 2);
});

test("An HTTP 403 does not trigger a second attempt to bypass access denial", async () => {
  let count = 0;
  await mockFetch(async () => {
    count++;
    return json({ success: false }, 403);
  }, async () => {
    await assert.rejects(
      fetchPublicKhazanaCatalog("subjects", selected, 1, controller().signal),
      /denied browser access \(HTTP 403\)/
    );
  });
  assert.equal(count, 1);
});

test("Malformed IDs cannot be used to construct arbitrary cross-origin paths", async () => {
  await mockFetch(async () => { throw Error("unexpected network call"); }, async () => {
    await assert.rejects(
      fetchPublicKhazanaCatalog("chapters", [{ id: "evil" }, selected[1]], 1, controller().signal),
      /Invalid Khazana selection/
    );
  });
});

test("Neither helper nor Infinity panel handles provider cookies, JWTs or session storage", () => {
  const panel = readFileSync(new URL("../components/InfinityLearningPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /fetchPublicKhazanaCatalog\(level, path, page, controller.signal\)/);
  assert.match(panel, /browser-public-metadata/);
  assert.doesNotMatch(source + panel, /localStorage|sessionStorage|Bearer [A-Za-z0-9]/);
});
