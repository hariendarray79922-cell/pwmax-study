// Signed media URLs remain provider-issued. This module only validates a
// newly-authorized response and maps Shaka requests to its fresh URL.
// Never extend or manufacture an expired signature.
const AUTH_QUERY_KEYS = ["Policy", "Signature", "Key-Pair-Id", "Expires"];
const PROXY_STREAM_PATH = /^\/stream\/([A-Za-z0-9_-]+)\/([^/]+)$/;

export function mediaExpiryMs(payload) {
  const raw = Number(payload?.data?.signatureExpireAt ?? payload?.data?.expiresAt);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const ms = raw < 1e11 ? raw * 1000 : raw;
  return Number.isSafeInteger(ms) && ms >= 1e12 && ms < 1e14 ? ms : 0;
}

export function msUntilRenewal(expiryMs, now = Date.now(), leadMs = 45_000) {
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
        !Number.isFinite(freshExpiry) || freshExpiry <= Math.max(now + 15_000, currentExpiry + 1000)) {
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
