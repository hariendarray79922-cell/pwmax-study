import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../app/api/[...path]/route.ts", import.meta.url), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { GET, POST } = await import("data:text/javascript;base64," + Buffer.from(output).toString("base64"));

test("recorded VPS switch preserves live and playback routing and private cache policy", async () => {
  const old = globalThis.fetch;
  const oldPrivate = process.env.PWMAX_PRIVATE_API_ORIGIN;
  const oldRecorded = process.env.PWMAX_RECORDED_AUX_API_ORIGIN;
  const calls = [];
  try {
    process.env.PWMAX_PRIVATE_API_ORIGIN = "https://pwmax.live";
    process.env.PWMAX_RECORDED_AUX_API_ORIGIN = "https://private-vps.pwmax.live";
    globalThis.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response("{}", { headers: { "cache-control": "public, max-age=3600", "cdn-cache-control": "public, max-age=3600" } });
    };
    async function request(path, query = "", method = "GET") {
      const req = new Request("https://study.pwmax.live/api/" + path + query, { method });
      Object.defineProperty(req, "nextUrl", { value: new URL(req.url) });
      return (method === "GET" ? GET : POST)(req, { params: Promise.resolve({ path: [path] }) });
    }
    for (const [path, query] of [["lecture-aux", "?feed=comments&page=1"], ["lecture-aux", "?feed=comments&page=2&lastSeenId=123"], ["lecture-polls", "?batchId=123"]]) {
      const response = await request(path, query);
      assert.equal(calls.at(-1).url, "https://private-vps.pwmax.live/api/" + path + query);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("cdn-cache-control"), "no-store");
      assert.equal(calls.at(-1).options.redirect, "manual");
    }
    for (const [path, query] of [["lecture-aux", "?feed=live"], ["lecture-aux", "?scope=timeline"], ["live-poll", ""], ["lecture-aux-ticket", ""], ["get-video-url", ""]]) {
      await request(path, query);
      assert.equal(calls.at(-1).url, "https://pwmax.live/api/" + path + query);
    }
    delete process.env.PWMAX_RECORDED_AUX_API_ORIGIN;
    await request("lecture-polls");
    assert.equal(calls.at(-1).url, "https://pwmax.live/api/lecture-polls");
    process.env.PWMAX_RECORDED_AUX_API_ORIGIN = "https://external.example";
    await assert.rejects(() => request("lecture-polls"), /Unsafe/);
  } finally {
    globalThis.fetch = old;
    if (oldPrivate === undefined) delete process.env.PWMAX_PRIVATE_API_ORIGIN;
    else process.env.PWMAX_PRIVATE_API_ORIGIN = oldPrivate;
    if (oldRecorded === undefined) delete process.env.PWMAX_RECORDED_AUX_API_ORIGIN;
    else process.env.PWMAX_RECORDED_AUX_API_ORIGIN = oldRecorded;
  }
});
