// Signed media URLs remain provider-issued. This module only validates a
// newly-authorized response and maps Shaka requests to its fresh URL.
// Never extend or manufacture an expired signature.
const AUTH_QUERY_KEYS = ["Policy", "Signature", "Key-Pair-Id", "Expires"];
const PROXY_STREAM_PATH = /^\/stream\/([A-Za-z0-9_-]+)\/([^/]+)$/;

const RENEWAL_LEAD_MS = 10_000;

function timestamp(value) {
  const num = Number(value);
  const ms = Number.isFinite(num) ? (num < 1e11 ? num * 1000 : num)
    : typeof value === "string" ? Date.parse(value) : 0;
  return Number.isSafeInteger(ms) && ms >= 1e12 && ms < 1e14 ? ms : 0;
}

export function resolverMediaUrl(payload) {
  const url = payload?.getVideoURL?.signed?.url || payload?.data?.url;
  return typeof url === "string" ? url : "";
}

// Read the provider's deadline in memory only. A CloudFront custom policy
// encodes its DateLessThan condition with a URL-safe variant of base64.
export function mediaExpiryMs(payload) {
  const video = payload?.getVideoURL;
  const deadlines = [];
  for (const part of [video?.signed, video, payload?.data?.signed, payload?.data, payload]) {
    if (!part) continue;
    for (const value of [part.signatureExpireAt, part.expiresAt, part.expireAt, part.expiry, part.expires]) {
      const expires = timestamp(value);
      if (expires) deadlines.push(expires);
    }
  }
  try {
    const query = new URL(resolverMediaUrl(payload)).searchParams;
    const expires = timestamp(query.get("Expires") || query.get("expires") || query.get("exp"));
    if (expires) deadlines.push(expires);
    const encoded = query.get("Policy");
    if (encoded && encoded.length <= 16384) {
      const policy = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "=").replace(/~/g, "/")));
      for (const statement of policy.Statement || []) {
        const expiry = timestamp(statement?.Condition?.DateLessThan?.["AWS:EpochTime"]);
        if (expiry) deadlines.push(expiry);
      }
    }
  } catch { /* Missing or malformed hints cannot authorize a refresh. */ }
  return deadlines.length ? Math.min(...deadlines) : 0;
}

export function msUntilRenewal(expiryMs, now = Date.now(), leadMs = RENEWAL_LEAD_MS) {
  if (!Number.isFinite(expiryMs) || expiryMs <= 0) return null;
  return Math.max(0, expiryMs - now - leadMs);
}

function directAuthValid(url) {
  return url.searchParams.has("Signature") &&
    url.searchParams.has("Key-Pair-Id") &&
    (url.searchParams.has("Policy") || url.searchParams.has("Expires"));
}

function proxyRoot(url) {
  if (url.protocol !== "https:" || url.hostname !== "proxy.pwmax.live") return null;
  const match = PROXY_STREAM_PATH.exec(url.pathname);
  return match ? {
    token: match[1],
    file: match[2],
    prefix: url.pathname.slice(0, url.pathname.length - match[2].length)
  } : null;
}

function matchingRoots(original, next) {
  if (original.origin !== next.origin || original.protocol !== "https:") return false;
  const firstProxy = proxyRoot(original);
  const nextProxy = proxyRoot(next);
  if (firstProxy || nextProxy) {
    return Boolean(firstProxy && nextProxy && firstProxy.file === nextProxy.file);
  }
  return original.pathname === next.pathname &&
    /\.(?:mpd|m3u8)$/i.test(original.pathname) &&
    directAuthValid(original) && directAuthValid(next);
}

/** Only rotate an existing authorized lecture to a fresh same-resource grant. */
export function canAdoptRenewedMedia(currentRoot, freshRoot, currentExpiry, freshExpiry, now = Date.now()) {
  try {
    if (typeof freshRoot !== "string" || currentRoot === freshRoot ||
        !Number.isFinite(freshExpiry) || freshExpiry <= Math.max(now + RENEWAL_LEAD_MS, currentExpiry + 1000)) {
      return false;
    }
    return matchingRoots(new URL(currentRoot), new URL(freshRoot));
  } catch { return false; }
}

/**
 * Update only media requests belonging to the original playback root.
 * Proxy: swap opaque /stream/<grant>/ prefix, retaining child segment path.
 * Direct CDN: keep resource paths and non-auth params, replace ONLY provider
 * auth query parameters with the new provider-issued ones.
 * License, external keys, analytics and unrelated hosts are never touched.
 */
export function rewriteMediaRequestForRenewal(requestUrl, originalRoot, currentRoot) {
  if (!currentRoot || currentRoot === originalRoot) return requestUrl;
  try {
    const original = new URL(originalRoot);
    const current = new URL(currentRoot);
    const target = new URL(requestUrl);
    if (!matchingRoots(original, current) || target.origin !== original.origin) return requestUrl;
    const firstProxy = proxyRoot(original);
    const nextProxy = proxyRoot(current);
    if (firstProxy && nextProxy) {
      if (!target.pathname.startsWith(firstProxy.prefix)) return requestUrl;
      target.pathname = nextProxy.prefix + target.pathname.slice(firstProxy.prefix.length);
      return target.href;
    }
    const folder = original.pathname.slice(0, original.pathname.lastIndexOf("/") + 1);
    if (!target.pathname.startsWith(folder)) return requestUrl;
    for (const key of AUTH_QUERY_KEYS) target.searchParams.delete(key);
    for (const key of AUTH_QUERY_KEYS) {
      const value = current.searchParams.get(key);
      if (value != null) target.searchParams.set(key, value);
    }
    return target.href;
  } catch { return requestUrl; }
}
