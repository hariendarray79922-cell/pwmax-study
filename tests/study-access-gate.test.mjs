import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const gate = readFileSync(new URL("middleware.ts", root), "utf8");
const key = readFileSync(new URL("app/key/page.tsx", root), "utf8");
const runtime = readFileSync(new URL("components/PwmaxRuntime.tsx", root), "utf8");

test("every normal Study page passes server-side signed-cookie gate", () => {
  assert.match(gate, /export async function middleware/);
  assert.match(gate, /export const config/);
  assert.match(gate, /pwmax_access/);
  assert.match(gate, /auth_token/);
  assert.match(gate, /crypto.subtle.verify/);
  assert.match(gate, /crypto.subtle.digest/);
  assert.match(gate, /pwmax-access-v2/);
  assert.match(gate, /body.sub !== hex/);
  assert.match(gate, /body.exp <= now/);
  assert.match(gate, /destination.pathname = status === "unavailable" \? "\/access-unavailable" : "\/key"/);
  assert.match(gate, /destination.searchParams.set\("next", next\)/);
});
test("secretless runtime never trusts a bare client key; fallback uses existing server verification", () => {
  assert.match(gate, /if \(!signingSecret \|\| signingSecret.length < 32\) return false/);
  assert.match(gate, /\/api\/access\/verify/);
  assert.match(gate, /cache: "no-store"/);
  assert.match(gate, /if \(response.status === 401\) return "deny"/);
  assert.match(gate, /return "unavailable"/);
  assert.doesNotMatch(gate, /localStorage|sessionStorage|Drive|AIza/);
});
test("key route uses 24h StudyElite server journey in a new tab", () => {
  assert.match(key, /window.open\("about:blank", "_blank"\)/);
  assert.match(key, /\/api\/access\/start/);
  assert.match(key, /\/api\/auth\/ensure/);
  assert.match(key, /\/api\/access-config/);
  assert.match(key, /\/api\/access\/verify/);
  assert.match(key, /target.origin !== "https:\/\/studyelite.shop"/);
  assert.match(key, /target.pathname !== "\/access\/start"/);
  assert.match(key, /window.location.replace\(safeNext\(\)\)/);
  assert.match(key, /No ad clicks, purchases or Google searches are required/);
  assert.match(runtime, /Ads and verification are invoked only from explicit download actions/);
});
