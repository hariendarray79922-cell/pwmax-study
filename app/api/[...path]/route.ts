import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * This switch is used only after a compatible *private* API backend is
 * deployed to the VPS. Until then, the existing live API stays untouched.
 * Never send authenticated requests to an arbitrary host.
 */
function privateApiOrigin(configured = process.env.PWMAX_PRIVATE_API_ORIGIN || "https://pwmax.live"): string {
  const url = new URL(configured);
  const host = url.hostname.toLowerCase();
  const loopback = host === "127.0.0.1" || host === "localhost";
  const allowedDomain = host === "pwmax.live" || host.endsWith(".pwmax.live");
  if ((loopback && !["http:", "https:"].includes(url.protocol)) ||
      (!loopback && (!allowedDomain || url.protocol !== "https:")) ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Unsafe PWMAX_PRIVATE_API_ORIGIN; private APIs require loopback or HTTPS under pwmax.live");
  }
  return url.origin;
}

// Cut over recorded auxiliary requests independently of playback, live
// WebSocket/chat and other private APIs. Only enable after the destination
// implements the same authentication and lecture entitlement checks.
function isRecordedAuxRequest(method: string, pathname: string, query: URLSearchParams): boolean {
  return method === "GET" && (
    pathname === "/api/lecture-polls" ||
    (pathname === "/api/lecture-aux" && query.get("feed") === "comments")
  );
}

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const pathname = `/api/${(path || []).map(encodeURIComponent).join("/")}`;
  const recordedAux = isRecordedAuxRequest(request.method, pathname, request.nextUrl.searchParams);
  const recordedOrigin = recordedAux ? process.env.PWMAX_RECORDED_AUX_API_ORIGIN || undefined : undefined;
  const target = new URL(pathname, privateApiOrigin(recordedOrigin));
  for (const [key, value] of request.nextUrl.searchParams) target.searchParams.append(key, value);

  const headers = new Headers(request.headers);
  headers.set("host", target.host);
  // StudyElite's session launch is protected by the PW MAX same-origin guard.
  // Permit only an actual same-origin Study user gesture through our own
  // server-side proxy, then identify the trusted backend origin to that guard.
  // Never forward arbitrary browser Origin headers as a trusted origin.
  if (target.pathname === "/api/access/start" && request.method === "POST") {
    const browserOrigin = request.headers.get("origin");
    if (browserOrigin !== "https://study.pwmax.live") {
      return new Response(JSON.stringify({ message: "Study access origin not allowed" }), {
        status: 403, headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }
    headers.set("origin", "https://pwmax.live");
  } else {
    headers.set("origin", "https://study.pwmax.live");
  }
  headers.set("referer", request.nextUrl.origin + request.nextUrl.pathname);
  headers.delete("content-length");
  headers.delete("connection");

  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer();

  const response = await fetch(target, {
    method,
    headers,
    body,
    redirect: "manual",
    cache: "no-store",
  });

  const out = new Headers(response.headers);
  out.delete("content-encoding");
  out.delete("content-length");
  out.set("cache-control", recordedAux ? "private, no-store" : "no-store");
  if (recordedAux) {
    out.set("cdn-cache-control", "no-store");
    out.set("cloudflare-cdn-cache-control", "no-store");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: out,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
