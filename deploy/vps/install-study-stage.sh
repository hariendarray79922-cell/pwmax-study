#!/usr/bin/env bash
# Explicit/manual isolated stage installer. NEVER changes public DNS, Tunnel,
# Cloudflare Worker routes, the old stage gateway, or video infrastructure.
# Run: sudo bash deploy/vps/install-study-stage.sh /root/pwmax-study-stage.tgz
set -Eeuo pipefail
trap 'echo "VPS Study stage install failed; live production routes not touched." >&2' ERR
ARCHIVE="$1"
SOURCE="$(cd "$(dirname "$0")" && pwd)"
test "$(id -u)" -eq 0
test -s "$ARCHIVE"
test -s "$SOURCE/pwmax-study-stage.service"
test -s "$SOURCE/nginx-study-stage.conf"
test -s "$SOURCE/pwmax-node-runtime"
for command in nginx curl systemctl python3 tar ss; do
  command -v "$command" >/dev/null || { echo "Missing $command" >&2; exit 1; }
done
test ! -e /etc/systemd/system/pwmax-study-stage.service
test ! -e /etc/nginx/conf.d/pwmax-study-stage.conf
test ! -e /opt/pwmax-study-stage/current
! ss -ltnH '( sport = :8811 or sport = :8812 )' | grep -q .
# Fail closed if the archive contains absolute paths or parent traversal.
python3 - "$ARCHIVE" <<'PY'
import tarfile, sys
with tarfile.open(sys.argv[1], "r:gz") as f:
  members=f.getmembers()
  if not 0 < len(members) < 200_000: raise SystemExit("Invalid tar member count")
  for m in members:
    parts=m.name.split("/")
    if m.name.startswith("/") or ".." in parts or m.issym() or m.islnk() or m.isdev():
      raise SystemExit("Unsafe tar entry")
  if not any(m.name.removeprefix("./")=="server.js" for m in members):
    raise SystemExit("Missing Next server.js")
PY
if ! id -u pwmaxstudy >/dev/null 2>&1; then
  useradd --system --home-dir /var/lib/pwmaxstudy --shell /usr/sbin/nologin pwmaxstudy
fi
install -d -o root -g root -m 0755 /opt/pwmax-study-stage/releases
install -d -o root -g root -m 0755 /opt/pwmax-study-stage/node/bin
install -o root -g root -m 0755 "$SOURCE/pwmax-node-runtime" /opt/pwmax-study-stage/node/bin/node
test "$(/opt/pwmax-study-stage/node/bin/node -p 'Number(process.versions.node.split(".")[0])')" -ge 22
RELEASE="$(mktemp -d /opt/pwmax-study-stage/releases/release-XXXXXX)"
CREATED_SERVICE=0
CREATED_NGINX=0
rollback() {
  status=$?
  trap - EXIT
  if [ "$status" -ne 0 ]; then
    if [ "$CREATED_SERVICE" = 1 ]; then systemctl disable --now pwmax-study-stage.service || true; fi
    if [ "$CREATED_NGINX" = 1 ]; then rm -f /etc/nginx/conf.d/pwmax-study-stage.conf; nginx -t && systemctl reload nginx || true; fi
    if [ "$CREATED_SERVICE" = 1 ]; then rm -f /etc/systemd/system/pwmax-study-stage.service; systemctl daemon-reload || true; fi
    rm -f /opt/pwmax-study-stage/current
    rm -rf "$RELEASE"
  fi
  exit "$status"
}
trap rollback EXIT
tar -xzf "$ARCHIVE" -C "$RELEASE" --no-same-owner --no-same-permissions
test -s "$RELEASE/server.js"
test -d "$RELEASE/.next/static"
chown -R root:pwmaxstudy "$RELEASE"
chmod -R o-rwx "$RELEASE"
find "$RELEASE" -type d -exec chmod g+rx {} +
find "$RELEASE" -type f -exec chmod g+r {} +
install -d -o pwmaxstudy -g pwmaxstudy -m 0750 "$RELEASE/.next/cache"
ln -s "$RELEASE" /opt/pwmax-study-stage/current
install -m 0644 "$SOURCE/pwmax-study-stage.service" /etc/systemd/system/pwmax-study-stage.service
CREATED_SERVICE=1
systemctl daemon-reload
systemctl enable --now pwmax-study-stage.service
for i in $(seq 1 30); do
  if curl -fsS --max-time 2 http://127.0.0.1:8811/study >/dev/null; then break; fi
  sleep 1
done
curl -fsS --max-time 5 http://127.0.0.1:8811/study >/dev/null
install -m 0644 "$SOURCE/nginx-study-stage.conf" /etc/nginx/conf.d/pwmax-study-stage.conf
CREATED_NGINX=1
nginx -t
systemctl reload nginx
# Nginx reload is asynchronous; verify listener readiness before succeeding.
stage_ready=0
for i in $(seq 1 20); do
  if curl -fsS --max-time 2 http://127.0.0.1:8812/study >/dev/null 2>&1; then
    stage_ready=1
    break
  fi
  sleep 1
done
test "$stage_ready" = 1
curl -fsS --max-time 5 http://127.0.0.1:8812/profile >/dev/null
trap - EXIT
echo "STAGE OK: VPS Study SSR available at 127.0.0.1:8812; no Cloudflare Worker used for local HTML."
echo "Public Cloudflare/DNS, private API origin and video routes are UNCHANGED."
