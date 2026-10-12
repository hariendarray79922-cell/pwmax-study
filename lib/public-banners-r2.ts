// Public banner image index is static and safe to share. No private content,
// student access state or media streams are permitted at this R2 pathname.
const FILE = "https://stage-r2.pwmax.live/public/metadata/banners.json";
const IMAGE_BASE = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/";
const KEY = /^banners\/[a-zA-Z0-9 ._()-]{1,160}\.(?:jpg|jpeg|png|webp)$/i;
export function parsePublicBannerIndex(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const document = payload as Record<string, unknown>;
  if (document.success !== true || document.source !== "pwmax-public-banners-r2-v1" ||
      !Array.isArray(document.items) || document.items.length < 1 || document.items.length > 200 ||
      document.count !== document.items.length || !document.meta ||
      typeof document.meta !== "object") return null;
  const meta = document.meta as Record<string, unknown>;
  if (meta.version !== 1 || typeof meta.hash !== "string" ||
      !/^[a-f0-9]{64}$/.test(meta.hash)) return null;
  const seen = new Set<string>();
  const items = [];
  for (const raw of document.items) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const row = raw as Record<string, unknown>;
    if (Object.keys(row).some(k => k !== "key" && k !== "url")) return null;
    const key = row.key;
    if (typeof key !== "string" || !KEY.test(key) || key.includes("..") || seen.has(key)) return null;
    const expected = IMAGE_BASE + key.split("/").map(encodeURIComponent).join("/");
    if (row.url !== expected) return null;
    seen.add(key);
    items.push({ key, url: expected });
  }
  return { success: true, items };
}

export async function tryStaticBannerIndex(signal?: AbortSignal) {
  if (signal?.aborted) return null;
  try {
    const response = await fetch(FILE, {
      method: "GET", credentials: "omit", cache: "default",
      signal, headers: { accept: "application/json" }
    });
    if (!response.ok) return null;
    return parsePublicBannerIndex(await response.json().catch(() => null));
  } catch { return null; }
}
