// Local-only diagnostics for a user-supplied DASH MPD.
// No network calls, DRM key handling, credential storage or player mutations.
export const MAX_MANUAL_MPD_CHARS = 2 * 1024 * 1024;

const countTags = (xml, name) =>
  (xml.match(new RegExp("<\\s*(?:[a-zA-Z_][\\w.-]*:)?"+name+"(?=[\\s/>])", "gi")) || []).length;

const normalizeKid = (value) => String(value ?? "")
  .trim().replace(/^urn:uuid:/i, "").replace(/[{}-]/g, "").toLowerCase();
const normalizePssh = (value) => String(value ?? "").replace(/\s+/g, "");

export function inspectManualMpd(input) {
  const xml = String(input ?? "").trim();
  if (!xml) return { ok: false, message: "Paste or upload an MPD to inspect it." };
  if (xml.length > MAX_MANUAL_MPD_CHARS) return { ok: false, message: "MPD exceeds the 2 MiB local inspection limit." };
  if (/<\s*!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    return { ok: false, message: "DOCTYPE/ENTITY declarations are not accepted in the local inspector." };
  }
  const root = xml.match(/<\s*(?:[a-zA-Z_][\w.-]*:)?MPD\b([^>]*)>/i);
  if (!root) return { ok: false, message: "No DASH <MPD> root tag found. For Live HLS, use .m3u8 diagnostics instead." };

  const attrs = root[1] || "";
  const presentation = /\btype\s*=\s*["']dynamic["']/i.test(attrs) ? "dynamic/live" :
    /\btype\s*=\s*["']static["']/i.test(attrs) ? "static/recorded" : "not declared";
  const kids = [...new Set([...xml.matchAll(/\b(?:[a-zA-Z_][\w.-]*:)?default_KID\s*=\s*(["'])([^"']+)\1/gi)]
    .flatMap(match => match[2].split(/\s+/))
    .map(normalizeKid)
    .filter(value => /^[a-f0-9]{32}$/.test(value)))];
  const psshMatches = [...xml.matchAll(/<\s*(?:[a-zA-Z_][\w.-]*:)?pssh\b[^>]*>([\s\S]*?)<\s*\/\s*(?:[a-zA-Z_][\w.-]*:)?pssh\s*>/gi)];
  const pssh = [...new Set(psshMatches.map(match => normalizePssh(match[1]))
    .filter(value => value && /^[a-zA-Z0-9+/]+={0,2}$/.test(value)))];
  const baseUrls = [...xml.matchAll(/<\s*(?:[a-zA-Z_][\w.-]*:)?BaseURL\b[^>]*>([^<]*)<\s*\/\s*(?:[a-zA-Z_][\w.-]*:)?BaseURL\s*>/gi)]
    .map(match => match[1].trim());
  const segmentTemplates = countTags(xml, "SegmentTemplate");
  const segmentLists = countTags(xml, "SegmentList");
  const segmentBases = countTags(xml, "SegmentBase");
  const contentProtections = countTags(xml, "ContentProtection");
  const warnings = [];
  if (!segmentTemplates && !segmentLists && !segmentBases) warnings.push("No SegmentTemplate/List/Base identified; the MPD may use another addressing pattern or be incomplete.");
  if (contentProtections && !pssh.length && !kids.length) warnings.push("ContentProtection exists but this MPD exposes no readable PSSH/default_KID.");
  if (!baseUrls.length) warnings.push("No explicit BaseURL; relative segment paths may depend on the remote MPD URL.");
  return {
    ok: true,
    presentation,
    periods: countTags(xml, "Period"),
    adaptationSets: countTags(xml, "AdaptationSet"),
    representations: countTags(xml, "Representation"),
    contentProtections,
    segmentTemplates, segmentLists, segmentBases,
    baseUrlCount: baseUrls.length,
    absoluteBaseUrlCount: baseUrls.filter(url => /^https?:\/\//i.test(url)).length,
    kidCount: kids.length,
    psshCount: pssh.length,
    kids,
    pssh,
    warnings
  };
}

export function compareManualDrmIdentifiers(report, kidInput, psshInput) {
  if (!report?.ok) return { kid: "mpd-not-loaded", pssh: "mpd-not-loaded" };
  const userKid = normalizeKid(kidInput);
  const userPssh = normalizePssh(psshInput);
  return {
    kid: !userKid ? "not-entered"
      : !/^[a-f0-9]{32}$/.test(userKid) ? "invalid-format"
      : !report.kidCount ? "no-kid-in-mpd"
      : report.kids.includes(userKid) ? "matches" : "does-not-match",
    pssh: !userPssh ? "not-entered"
      : !/^[a-zA-Z0-9+/]+={0,2}$/.test(userPssh) ? "invalid-format"
      : !report.psshCount ? "no-pssh-in-mpd"
      : report.pssh.includes(userPssh) ? "matches" : "does-not-match"
  };
}