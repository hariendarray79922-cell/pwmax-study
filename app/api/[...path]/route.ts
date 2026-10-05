import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const API_ORIGIN = "https://pwmax.live";

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const target = new URL(`/api/${(path || []).map(encodeURIComponent).join("/")}`, API_ORIGIN);
  for (const [key, value] of request.nextUrl.searchParams) target.searchParams.append(key, value);

  const headers = new Headers(request.headers);
  headers.set("host", target.host);
  headers.set("origin", "https://study.pwmax.live");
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
  out.set("cache-control", "no-store");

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
