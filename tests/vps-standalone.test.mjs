import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");

test("VPS standalone output is opt-in so existing Cloudflare deployment stays unchanged", () => {
  const config = read("next.config.mjs");
  assert.match(config, /process\.env\.PWMAX_DEPLOY_TARGET === "vps"/);
  assert.match(config, /output: "standalone"/);
});
test("private API cannot proxy to arbitrary external origin", () => {
  const route = read("app/api/[...path]/route.ts");
  assert.match(route, /PWMAX_PRIVATE_API_ORIGIN/);
  assert.match(route, /allowedDomain/);
  assert.match(route, /host\.endsWith\("\.pwmax\.live"\)/);
  assert.match(route, /!loopback && \(!allowedDomain/);
  assert.match(route, /url\.username \|\| url\.password/);
  assert.match(route, /const method = request\.method\.toUpperCase/);
  assert.match(route, /cache: "no-store"/);
  assert.doesNotMatch(route, /cache: "force-cache"/);
});
test("VPS stage stays on loopback and does not shadow real production ingress", () => {
  const service = read("deploy/vps/pwmax-study-stage.service");
  const nginx = read("deploy/vps/nginx-study-stage.conf");
  assert.match(service, /HOSTNAME=127\.0\.0\.1/);
  assert.match(service, /PORT=8811/);
  assert.match(nginx, /listen 127\.0\.0\.1:8812/);
  assert.match(nginx, /proxy_pass http:\/\/127\.0\.0\.1:8811/);
  assert.doesNotMatch(nginx, /listen 80|listen 443/);
});
test("bundle includes server and immutable static assets", () => {
  const script = read("scripts/package-vps-standalone.sh");
  assert.match(script, /\.next\/standalone\/server\.js/);
  assert.match(script, /cp -a \.next\/static/);
  assert.match(script, /tar -C \.next\/standalone -czf/);
});

test("VPS stages the Node runtime in a private path, never system-wide", () => {
  const service = read("deploy/vps/pwmax-study-stage.service");
  const installer = read("deploy/vps/install-study-stage.sh");
  assert.match(service, /ExecStart=\/opt\/pwmax-study-stage\/node\/bin\/node/);
  assert.match(installer, /pwmax-node-runtime/);
  assert.doesNotMatch(installer, /apt-get install nodejs/);
});

test("VPS stage retries Nginx readiness after reload rather than racing it", () => {
  const installer=read("deploy/vps/install-study-stage.sh");
  assert.match(installer, /stage_ready=0/);
  assert.match(installer, /curl -fsS --max-time 2 http:\/\/127\.0\.0\.1:8812\/study/);
  assert.match(installer, /test "\$stage_ready" = 1/);
});
