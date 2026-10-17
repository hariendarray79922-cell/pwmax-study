// Non-sensitive release marker for confirming that the live Study Worker
// actually serves the Infinity browser public-catalogue fallback build.
export const dynamic = "force-dynamic";

export function GET() {
  return new Response(JSON.stringify({
    success: true,
    component: "InfinityLearningPanel",
    release: "khazana-teacher-api-advanced-filters-20261017-v6"
  }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff"
    }
  });
}
