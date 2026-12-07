// Infinity Learning is temporarily disabled. Restore the previous route
// from Git history when the feature is intentionally re-enabled.
export const dynamic = "force-dynamic";

export async function GET() {
  return new Response(JSON.stringify({
    success: false,
    code: "FEATURE_DISABLED",
    message: "Infinity Learning is temporarily unavailable."
  }), {
    status: 503,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store, max-age=0",
      "cdn-cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}
