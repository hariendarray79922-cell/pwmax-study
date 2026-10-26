const CLOUDFRONT_AUTH_PARAMS = ["Policy", "Signature", "Key-Pair-Id", "Expires"];

function findParamKey(url, name) {
  const wanted = name.toLowerCase();
  for (const key of url.searchParams.keys()) {
    if (key.toLowerCase() === wanted) return key;
  }
  return "";
}

/**
 * Carry the original CloudFront signed-URL credentials onto same-origin HLS
 * child playlists, keys, and segments. This does not proxy requests or create
 * new credentials; the source policy must already authorize the child paths.
 *
 * @param {string} resourceUrl URL Shaka is about to request
 * @param {string} signedRootUrl Original signed HLS manifest URL
 * @returns {string} URL with any missing CloudFront auth params inherited
 */
export function inheritCloudFrontAuthParams(resourceUrl, signedRootUrl) {
  if (typeof resourceUrl !== "string" || !resourceUrl || typeof signedRootUrl !== "string" || !signedRootUrl) {
    return resourceUrl;
  }

  try {
    const root = new URL(signedRootUrl);
    const target = new URL(resourceUrl, root);
    if (target.origin !== root.origin || !["https:", "http:"].includes(root.protocol)) {
      return resourceUrl;
    }

    const signatureKey = findParamKey(root, "Signature");
    const keyPairKey = findParamKey(root, "Key-Pair-Id");
    const policyKey = findParamKey(root, "Policy");
    const expiresKey = findParamKey(root, "Expires");
    if (!signatureKey || !keyPairKey || (!policyKey && !expiresKey) ||
        !root.searchParams.get(signatureKey) || !root.searchParams.get(keyPairKey)) {
      return resourceUrl;
    }

    
    let changed = false;
    for (const name of CLOUDFRONT_AUTH_PARAMS) {
      const sourceKey = findParamKey(root, name);
      if (!sourceKey || findParamKey(target, name)) continue;
      const value = root.searchParams.get(sourceKey);
      if (value == null || value === "") continue;
      target.searchParams.set(sourceKey, value);
      changed = true;
    }

    return changed ? target.href : resourceUrl;
  } catch {
    return resourceUrl;
  }
}
