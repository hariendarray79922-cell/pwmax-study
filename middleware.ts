import { NextRequest, NextResponse } from "next/server";

const ACCESS_ENDPOINT = "https://pwmax.live/api/access/verify";
const PUBLIC_PATHS = /^\/(?:key|access-unavailable)(?:\/|$)/;
const PUBLIC_ASSETS = /^\/(?:api\/|_next\/|favicon\.ico$|robots\.txt$|sitemap\.xml$|manifest\.json$|icons?\/|images?\/|fonts?\/)/;
const STATIC_EXTENSION = /\.(?:avif|bmp|css|gif|ico|jpeg|jpg|js|json|map|mp3|mp4|png|svg|txt|webm|webp|woff2?|xml)$/i;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function b64UrlBytes(encoded: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw Error("Malformed base64url");
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(decoded, value => value.charCodeAt(0));
}
async function verifyAccessLocally(request: NextRequest): Promise<boolean> {
  // The same secret as the main PW MAX HS256 signer must be configured as a
  // private Study Worker secret. Without it, NEVER trust decoded JWT claims.
  const signingSecret = process.env.PWMAX_JWT_SECRET;
  if (!signingSecret || signingSecret.length < 32) return false;

  const token = request.cookies.get("pwmax_access")?.value || "";
  const login = request.cookies.get("auth_token")?.value || "";
  if (!token || !login || token.length > 4096 || login.length > 4096) return false;
  const pieces = token.split(".");
  if (pieces.length !== 3) return false;
  try {
    const [header, payload, signature] = pieces;
    const h = JSON.parse(new TextDecoder().decode(b64UrlBytes(header)));
    const body = JSON.parse(new TextDecoder().decode(b64UrlBytes(payload)));
    if (h?.alg !== "HS256" || h?.typ !== "JWT" || body?.purpose !== "pwmax-access-v2") return false;
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(body.exp) || body.exp <= now || body.exp > now + 86400) return false;
    if (!Number.isSafeInteger(body.iat) || body.iat > now + 300 || body.iat > body.exp) return false;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login));
    if (body.sub !== hex(new Uint8Array(digest))) return false;
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(signingSecret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const bytes = b64UrlBytes(signature);
    const signatureBuffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(signatureBuffer).set(bytes);
    return await crypto.subtle.verify(
      "HMAC", key, signatureBuffer, new TextEncoder().encode(header + "." + payload)
    );
  } catch {
    return false;
  }
}

async function confirmWithExistingBackend(request: NextRequest): Promise<"allow" | "deny" | "unavailable"> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(ACCESS_ENDPOINT, {
      method: "POST",
      headers: {
        cookie: request.headers.get("cookie") || "",
        accept: "application/json",
        origin: "https://pwmax.live",
      },
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 401) return "deny";
    if (!response.ok) return "unavailable";
    const data = await response.json().catch(() => null);
    return data?.valid === true ? "allow" : "deny";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timeout);
  }
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (
    PUBLIC_PATHS.test(pathname) || PUBLIC_ASSETS.test(pathname) ||
    STATIC_EXTENSION.test(pathname)
  ) return NextResponse.next();

  if (await verifyAccessLocally(request)) return NextResponse.next();

  // Safe compatibility fallback, also supports the admin Ads OFF state.
  // With PWMAX_JWT_SECRET provisioned, a valid 24h grant requires ZERO
  // extra pwmax.live API calls for page navigation.
  const status = await confirmWithExistingBackend(request);
  if (status === "allow") return NextResponse.next();

  const destination = request.nextUrl.clone();
  destination.pathname = status === "unavailable" ? "/access-unavailable" : "/key";
  destination.search = "";
  if (status === "deny") {
    const next = pathname + request.nextUrl.search;
    destination.searchParams.set("next", next);
  }
  const response = NextResponse.redirect(destination, 307);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/|favicon.ico).*)"],
};
