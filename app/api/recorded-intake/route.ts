import { NextRequest } from "next/server";

// Server-only bridge to the isolated recorded archive Worker.
// No archive operator key or R2 write permission is ever sent to browser code.
// Disabled by default: recording intake cannot affect the working LIVE UI.
const ID = /^[0-9a-f]{24}$/i;
const json = (body: Record<string, unknown>, status: number) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

export async function POST(request: NextRequest) {
  if (process.env.RECORDED_ARCHIVE_INTAKE_ENABLED !== "1")
    return json({ success: false, disabled: true }, 503);
  const expectedOrigin = process.env.RECORDED_ARCHIVE_ALLOWED_ORIGIN || "https://study.pwmax.live";
  if (request.headers.get("origin") !== expectedOrigin)
    return json({ success: false, error: "Origin denied" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length") || 0) > 256)
    return json({ success: false, error: "Invalid content type or size" }, 400);
  const payload = await request.json().catch(() => null);
  const batchId = String(payload?.batchId || "");
  if (!ID.test(batchId)) return json({ success: false, error: "Invalid batch ID" }, 400);
  const worker = process.env.RECORDED_INTAKE_API_URL ||
    "https://pwmax.live/api/recorded-batch-intake";
  const secret = process.env.ARCHIVE_ADMIN_KEY;
  if (!worker || !secret) return json({ success: false, error: "Archive not configured" }, 503);
  try {
    const uri = new URL(worker);
    if (uri.protocol !== "https:" ||
        uri.hostname !== "pwmax.live" ||
        uri.pathname !== "/api/recorded-batch-intake" ||
        uri.search || uri.hash) throw Error("Untrusted intake target");
    const response = await fetch(uri, {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { "content-type": "application/json", "x-archive-operator-key": secret },
      body: JSON.stringify({ batchId }), signal: AbortSignal.timeout(12000)
    });
    // Never forward upstream internals, secrets, trace, or provider data.
    if (response.status === 202) return json({ success: true, queued: true }, 202);
    return json({ success: false, queued: false }, 503);
  } catch {
    return json({ success: false, queued: false }, 503);
  }
}
