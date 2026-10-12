# PW Max Study — no-Worker VPS hosting path (isolated stage)

This prepares **Next.js pages** for an already-owned VPS. It is **not** the same thing as migrating the existing D1-backed private API, and does not prove 100,000 daily users.

## Why

- The current `study.pwmax.live` uses OpenNext on a Cloudflare Worker. SSR/page requests can invoke that Worker.
- `/api/[...path]` in Study forwards private calls to `pwmax.live/api/*`, which currently runs another Cloudflare Worker.
- R2-first public assets bypass Workers; the old backend fallback is retained when approved safe data is missing.
- XP was changed to localStorage-only. **Never use browser XP for trusted ranks or prizes.**

## Build and test

Run in the `pwmax-study` repository:

```sh
npm install
PWMAX_DEPLOY_TARGET=vps npm run build
bash scripts/package-vps-standalone.sh /tmp/pwmax-study-stage.tgz
```

GitHub Actions `Verify and package VPS-hosted Study` runs its own Node standalone smoke test, and can create an artifact when invoked manually. It **does not deploy** on PRs or main.

## Stage on the existing VPS

Copy the tarball and `deploy/vps` folder to the VPS, then:

```sh
sudo bash deploy/vps/install-study-stage.sh /root/pwmax-study-stage.tgz
curl -f http://127.0.0.1:8812/study
curl -f http://127.0.0.1:8812/profile
```

This installer creates only these isolated services:

- Node standalone server, `127.0.0.1:8811`
- Nginx loopback proxy, `127.0.0.1:8812`
- `pwmax-study-stage.service`

It does **not** touch the existing `8787` stage Tunnel/Nginx setup, public routes, Worker deployment or video system.

To remove this stage service manually after stopping it, disable `pwmax-study-stage.service`, remove only `/etc/nginx/conf.d/pwmax-study-stage.conf`, validate `nginx -t` and reload, and then remove its systemd unit and `/opt/pwmax-study-stage` files.

## Production cutover gates (DO NOT SKIP)

1. Verify HTML/CSS/JS/Next dynamic routes at stage and run actual peak load tests. A single VPS is not guaranteed to handle 100k DAU.
2. Set up a stable Cloudflare Tunnel hostname **without overlapping the production Worker custom domain/route**, then do real TLS/cookie/CORS/auth checks. Do not expose loopback ports publicly.
3. Before replacing the Study Worker hostname, explicitly migrate routing from its Worker custom domain to a proxied origin/Tunnel. Routing an incoming request into another Worker is **not** a zero-Worker setup.
4. For real zero-Worker private requests, independently migrate `pwmax.live/api/*` functionality and D1-backed authentication, enrollment, test submission, tracker and admin APIs onto a compatible secure VPS backend/database. **That backend does not exist in this change.**
5. Only after security parity, database migration, traffic checks and rollback testing, set `PWMAX_PRIVATE_API_ORIGIN` for the server-side Study proxy to the actual private VPS backend. Allowed values: HTTPS hosts under `pwmax.live` or local loopback addresses. The default still points to the existing Worker.
6. Remove Worker routes/custom domains **only after** origin health, login flows, private test integrity, CORS, and rollback are verified. Record actual Worker requests/day in the Cloudflare dashboard; no code-level test can prove billing zero.
7. If any step fails, keep existing Cloudflare production routes. Do not trade students' data or login safety for a target dollar amount.

## Cost reality

CDN-to-student HTTP requests do not become zero. Target **zero *Worker invocations***, not zero network traffic. R2 cache misses, VPS bandwidth, CPU, databases, storage, and video may still cost money. Do not assert $0/month before checking those measurements.

The installer waits for the local Nginx listener after reload, because systemd/nginx reloads may be asynchronous. Do not treat a single immediate connection-refused response as a permanent stage failure.
