import { NextRequest, NextResponse } from "next/server";

// Feature OFF by default until the VPS JWT secret and HTTPS verifier are live.
// This flag is controlled privately in the deployed Study Worker environment.
const ENABLED = process.env.PWMAX_STUDY_GATE_ENABLED === "1";
const VERIFY = "https://stage-data.pwmax.live/v1/study-access/verify";
const EXEMPT = /^\/(?:key|access-unavailable)(?:\/|$)/;
const ASSETS = /^\/(?:_next\/|api\/|favicon\.ico$|robots\.txt$|sitemap\.xml$|manifest\.json$|icons?\/|images?\/|fonts?\/)/;
const FILES = /\.(?:avif|bmp|css|gif|ico|jpeg|jpg|js|json|map|mp3|mp4|png|svg|txt|webm|webp|woff2?|xml)$/i;

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (!ENABLED || EXEMPT.test(path) || ASSETS.test(path) || FILES.test(path)) {
    return NextResponse.next();
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  let status = 503;
  try {
    const response = await fetch(VERIFY, {
      method: "POST",
      headers: {
        "cookie": request.headers.get("cookie") || "",
        "content-type": "application/json",
        "accept": "application/json"
      },
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal
    });
    if (response.ok) {
      const result = await response.json().catch(() => null);
      if (result?.valid === true && Number(result.expiresAt) > Date.now()) {
        return NextResponse.next();
      }
    }
    status = response.status;
    // Existing StudyElite keys issued before the VPS edge rollout had only the
    // original signed pwmax_access cookie. Honor them until natural expiry.
    // Missing/expired sessions never hit the main Worker, and a present but
    // invalid new edge token cannot downgrade to legacy validation.
    if (status === 401 && request.cookies.has("pwmax_access") &&
        !request.cookies.has("pwmax_edge_access")) {
      const legacy = await fetch("https://pwmax.live/api/access/verify", {
        method: "POST",
        headers: {cookie: request.headers.get("cookie") || "",accept:"application/json"},
        cache:"no-store",redirect:"manual",signal:controller.signal
      });
      if (legacy.ok) {
        const payload = await legacy.json().catch(() => null);
        if (payload?.valid === true && Number(payload.expiresAt) > Date.now()) {
          return NextResponse.next();
        }
      }
    }
  } catch {
    status = 503;
  } finally {
    clearTimeout(timeout);
  }

  const target = request.nextUrl.clone();
  const needsKey = status === 401;
  target.pathname = needsKey ? "/key" : "/access-unavailable";
  target.search = "";
  if (needsKey) target.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  const redirected = NextResponse.redirect(target, 307);
  redirected.headers.set("Cache-Control", "private, no-store");
  return redirected;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/|favicon.ico).*)"]
};
