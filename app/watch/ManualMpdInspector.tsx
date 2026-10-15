"use client";

import { useEffect, useMemo, useState } from "react";
import { compareManualDrmIdentifiers, inspectManualMpd, MAX_MANUAL_MPD_CHARS } from "../../lib/manual-mpd-inspector.mjs";

const field = { width: "100%", background: "#101826", color: "#f5f6fb", border: "1px solid #435069", borderRadius: 8, padding: 9, fontSize: 12 } as const;
const button = { background: "#39445f", border: 0, color: "#fff", borderRadius: 8, padding: "9px 12px", fontSize: 12, cursor: "pointer" } as const;

// Consistent success/error shape prevents strict TypeScript errors when
// a pasted file contains invalid XML or no DASH metadata.
type ManualMpdReport = {
  ok: boolean;
  message: string;
  presentation: string;
  periods: number;
  adaptationSets: number;
  representations: number;
  contentProtections: number;
  segmentTemplates: number;
  segmentLists: number;
  segmentBases: number;
  baseUrlCount: number;
  absoluteBaseUrlCount: number;
  kidCount: number;
  psshCount: number;
  kids: string[];
  pssh: string[];
  warnings: string[];
};

const EMPTY_MANUAL_REPORT: ManualMpdReport = {
  ok: false,
  message: "",
  presentation: "not declared",
  periods: 0,
  adaptationSets: 0,
  representations: 0,
  contentProtections: 0,
  segmentTemplates: 0,
  segmentLists: 0,
  segmentBases: 0,
  baseUrlCount: 0,
  absoluteBaseUrlCount: 0,
  kidCount: 0,
  psshCount: 0,
  kids: [],
  pssh: [],
  warnings: []
};

type ManualReviewResult = {
  httpStatus: number;
  mpdPreflight: string;
  deliveryMode: string;
  detail: {
    mode?: string;
    kidFormat?: string;
    psshFormat?: string;
    received?: boolean;
    sentToProvider?: boolean;
    usedForPlayback?: boolean;
    otpTriggered?: boolean;
    manualSignedUrlStatus?: string;
    note?: string;
  } | null;
  error?: string;
};

export default function ManualMpdInspector({
  parentId, childId, onReviewComplete
}: {
  parentId: string;
  childId: string;
  onReviewComplete: (signedMpdUrl: string) => void;
}) {
  const [sendPending, setSendPending] = useState(false);
  const [serverReview, setServerReview] = useState<ManualReviewResult | null>(null);
  const [xml, setXml] = useState("");
  const [kid, setKid] = useState("");
  const [pssh, setPssh] = useState("");
  // Held only in this tab's React memory; never in the Watch URL or storage.
  const [signedMpdUrl, setSignedMpdUrl] = useState("");
  const [error, setError] = useState("");
  const report = useMemo<ManualMpdReport>(() => {
    const metadata = inspectManualMpd(xml);
    if (!metadata.ok) {
      return { ...EMPTY_MANUAL_REPORT, message: String(metadata.message || "Invalid MPD XML.") };
    }
    if (typeof DOMParser !== "undefined") {
      try {
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        if (doc.getElementsByTagName("parsererror").length || doc.documentElement?.localName !== "MPD") {
          return { ...EMPTY_MANUAL_REPORT, message: "The uploaded file is not well-formed DASH MPD XML." };
        }
      } catch {
        return { ...EMPTY_MANUAL_REPORT, message: "Could not parse the MPD XML locally." };
      }
    }
    // The parser produces these fields on valid MPDs; keep defaults even
    // when older inspector modules return only a subset.
    return { ...EMPTY_MANUAL_REPORT, ...metadata, ok: true, message: "" } as ManualMpdReport;
  }, [xml]);
  const comparison = useMemo(() => compareManualDrmIdentifiers(report, kid, pssh), [report, kid, pssh]);

  // A previously downloaded MPD already includes public initialization metadata.
  // Prefill empty fields to avoid retyping while always allowing explicit edits.
  useEffect(() => {
    if (!report.ok) return;
    const detectedKid = report.kids[0];
    const detectedPssh = report.pssh[0];
    if (detectedKid) setKid(previous => previous || detectedKid);
    if (detectedPssh) setPssh(previous => previous || detectedPssh);
  }, [report]);

  const useDetectedIdentifiers = () => {
    if (!report.ok) return;
    if (Array.isArray(report.kids) && report.kids[0]) setKid(report.kids[0]);
    if (Array.isArray(report.pssh) && report.pssh[0]) setPssh(report.pssh[0]);
    setError("");
  };

  const exitManualMode = () => {
    clearLocal();
    const next = new URL(window.location.href);
    next.searchParams.delete("manualMpd");
    window.location.replace(next.toString());
  };

  const clearLocal = () => {
    setXml("");
    setKid("");
    setPssh("");
    setSignedMpdUrl("");
    setError("");
    setServerReview(null);
  };

  const sendManualForResolverReview = async () => {
    if (sendPending) return;
    const normalizedKid = kid.trim().replace(/^urn:uuid:/i, "").replace(/[{}-]/g, "").toLowerCase();
    const normalizedPssh = pssh.replace(/\s+/g, "");
    const enteredSignedMpd = signedMpdUrl.trim();
    if (enteredSignedMpd) {
      try {
        const candidate = new URL(enteredSignedMpd);
        if (enteredSignedMpd.length > 6000 || candidate.protocol !== "https:" ||
            !candidate.hostname.endsWith(".cloudfront.net") || !/\.mpd$/i.test(candidate.pathname) ||
            !candidate.searchParams.get("Signature") ||
            !candidate.searchParams.get("Key-Pair-Id") ||
            !(candidate.searchParams.get("Policy") || candidate.searchParams.get("Expires"))) {
          setError("Enter a complete HTTPS CloudFront signed master.mpd URL.");
          return;
        }
      } catch {
        setError("Signed master.mpd URL is not valid.");
        return;
      }
    }
    if (!parentId || !childId) {
      setError("Open an authorized batch DASH lecture before running resolver review.");
      return;
    }
    if (!/^[a-f0-9]{32}$/.test(normalizedKid) || !normalizedPssh ||
      normalizedPssh.length > 2048 || normalizedPssh.length % 4 !== 0 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(normalizedPssh)) {
      setError("Enter a valid 32-hex KID and base64 PSSH (max 2048 characters).");
      return;
    }
    setSendPending(true);
    setError("");
    setServerReview(null);
    try {
      const qs = new URLSearchParams({
        type: "BATCHES", parentId, childId, videoContainerType: "DASH",
        reqTime: String(Date.now()), dashProbe: "1", manualMetadata: "1"
      });
      const response = await fetch("/api/get-video-url?" + qs.toString(), {
        method: "GET", credentials: "include", cache: "no-store",
        headers: {
          "x-pwmax-manual-kid": normalizedKid,
          "x-pwmax-manual-pssh": normalizedPssh,
          ...(enteredSignedMpd ? { "x-pwmax-manual-signed-url": enteredSignedMpd } : {})
        }
      });
      const body = await response.json().catch(() => ({}));
      const diagnostic = body?.data?.manualMetadataReview || null;
      setServerReview({
        httpStatus: response.status,
        mpdPreflight: typeof body?.data?.mpdPreflight === "string" ? body.data.mpdPreflight : "not-reached",
        deliveryMode: typeof body?.data?.deliveryMode === "string" ? body.data.deliveryMode : "not-reached",
        detail: diagnostic,
        error: !response.ok
          ? (typeof body?.manualSignedUrlStatus === "string"
              ? "Signed MPD rejected: " + body.manualSignedUrlStatus + ". Use the authorized URL for this same lecture."
              : "Resolver request failed. Check authorization and Network status; do not share full response.")
          : !diagnostic ? "No diagnostic fields received. Confirm both code versions are deployed." : undefined
      });
      if (response.ok && diagnostic?.mode === "manual-input-diagnostic-only" &&
          diagnostic?.kidFormat === "valid" && diagnostic?.psshFormat === "valid-base64-shape" &&
          (!enteredSignedMpd || diagnostic?.manualSignedUrlStatus === "valid-for-lecture") &&
          body?.data?.mpdPreflight === "skipped-worker-only") {
        // Only the authorized resolver's successful diagnostic response unlocks
        // device selection. Metadata itself never authorizes or decrypts video.
        // Parent removes this fullscreen panel and opens the device selector.
        onReviewComplete(enteredSignedMpd);
      }
    } catch {
      setError("Unable to reach the resolver; inspect Network error/CORS.");
    } finally {
      setSendPending(false);
    }
  };

  const loadLocalFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_MANUAL_MPD_CHARS) {
      setError("File is over 2 MiB. Please use a smaller MPD.");
      return;
    }
    if (!/\.(?:mpd|xml)$/i.test(file.name)) {
      setError("Select a .mpd or .xml file.");
      return;
    }
    try {
      const text = await file.text();
      if (text.length > MAX_MANUAL_MPD_CHARS) throw new Error("MPD is over 2 MiB.");
      setXml(text);
      setError("");
    } catch {
      setError("Could not read this file locally.");
    }
  };

  return (
    <section role="dialog" aria-label="Manual DASH MPD first-step form" aria-modal="true"
      onPointerDown={e => e.stopPropagation()}
      onPointerUp={e => e.stopPropagation()}
      onMouseMove={e => e.stopPropagation()}
      style={{
        position: "fixed", inset: 0, zIndex: 2147483000,
        display: "flex", alignItems: "center", justifyContent: "center",
        background: "rgba(0,0,0,0.94)", padding: 12,
        color: "#f6f7fb", fontSize: 12
      }}
    >
      <div style={{
        width: "min(460px, 100%)", maxHeight: "min(94dvh, 850px)",
        overflowY: "auto", overscrollBehavior: "contain",
        background: "#1b2437", border: "1px solid #54617c",
        borderRadius: 14, padding: 16, boxShadow: "0 18px 60px rgba(0,0,0,.6)"
      }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <strong style={{ fontSize: 16 }}>Manual MPD — Step 1 of 2</strong>
        <button type="button" style={button} onClick={exitManualMode} aria-label="Exit manual playback mode">Exit</button>
      </header>
      <p style={{ color: "#cbd5e1", lineHeight: 1.45, marginBottom: 10 }}>
        Enter KID/PSSH and optionally your provider-issued signed master.mpd URL.
        Press <strong>Send to Resolver</strong> first. After validation you can
        choose the playback device. A signed URL does not replace DRM licensing.
      </p>
      <p style={{ color: "#a9c5ff", fontWeight: 600, marginBottom: 8 }}>Manual KID/PSSH → Send → Device selection</p>
      <label style={{ display: "block", marginBottom: 9 }}>
        <strong>1. KID (UUID or 32 hex digits)</strong>
        <input value={kid} maxLength={80} onChange={e => setKid(e.target.value)}
          spellCheck={false} placeholder="e.g. 00000000-0000-0000-0000-000000000000"
          style={{ ...field, marginTop: 6 }} />
      </label>
      <label style={{ display: "block", marginBottom: 9 }}>
        <strong>2. PSSH (base64)</strong>
        <textarea spellCheck={false} rows={2} maxLength={10000}
          placeholder="Paste PSSH for comparison"
          value={pssh} onChange={e => setPssh(e.target.value)}
          style={{ ...field, marginTop: 6, fontFamily: "monospace", resize: "vertical" }} />
      </label>
      <label style={{ display: "block", marginBottom: 10 }}>
        <strong>3. Signed master.mpd URL (optional)</strong>
        <textarea spellCheck={false} rows={3} maxLength={6000}
          autoComplete="off"
          placeholder="https://...cloudfront.net/.../master.mpd?Policy=...&Signature=...&Key-Pair-Id=..."
          value={signedMpdUrl} onChange={e => setSignedMpdUrl(e.target.value)}
          style={{ ...field, marginTop: 6, fontFamily: "monospace", resize: "vertical" }} />
        <span style={{ color: "#cbd5e1", display: "block", marginTop: 5, lineHeight: 1.4 }}>
          Use only a provider-issued authorized URL for this exact lecture.
          Never paste it into chat. It stays in this tab and is sent privately only on Send.
        </span>
      </label>
      <button type="button" style={{ ...button, width: "100%", background: "#31518b", marginBottom: 10 }}
        disabled={sendPending} onClick={() => { void sendManualForResolverReview(); }}>
        {sendPending ? "Checking resolver..." : "Send KID/PSSH to resolver (diagnostic only)"}
      </button>
      {serverReview && (
        <div role="status" style={{ border: "1px solid #586985", borderRadius: 9, padding: 10, marginBottom: 10 }}>
          <strong>Resolver review (redacted)</strong>
          <p>API status: {serverReview.httpStatus}</p>
          <p>Worker MPD preflight: {serverReview.mpdPreflight}</p>
          <p>Media transport: {serverReview.deliveryMode}</p>
          <p>KID format: {serverReview.detail?.kidFormat || "not-available"}</p>
          <p>PSSH format: {serverReview.detail?.psshFormat || "not-available"}</p>
          <p>Signed URL match: {serverReview.detail?.manualSignedUrlStatus || "not-available"}</p>
          <p>Used for playback: {serverReview.detail?.usedForPlayback === false ? "No" : "Not reported"}</p>
          <p>OTP triggered: {serverReview.detail?.otpTriggered === false ? "No" : "Not reported"}</p>
          {serverReview.error && <p style={{ color: "#ffbd91" }}>{serverReview.error}</p>}
        </div>
      )}
      {error && <p role="alert" style={{ color: "#ff9f9f" }}>{error}</p>}
      <details style={{ border: "1px solid #435069", borderRadius: 8, padding: 10, marginTop: 10 }}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Have an MPD file? Upload/paste to fill KID + PSSH</summary>
        <p style={{ color: "#cbd5e1", lineHeight: 1.4 }}>
          XML is inspected locally in this browser tab. This upload does not replace the
          actual authorized MPD required by Shaka.
        </p>
      <label style={{ display: "block", marginBottom: 9 }}>
        <strong>Optional. Upload MPD file</strong>
        <input type="file" accept=".mpd,.xml,application/dash+xml,text/xml"
          aria-label="Choose MPD XML file" style={{ ...field, marginTop: 6 }}
          onChange={e => { void loadLocalFile(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
      </label>
      <label style={{ display: "block", marginBottom: 9 }}>
        <strong>Or paste MPD XML</strong>
        <textarea spellCheck={false} rows={4} maxLength={MAX_MANUAL_MPD_CHARS}
          placeholder="<MPD ...> ... </MPD>"
          value={xml} onChange={e => { setXml(e.target.value); setError(""); }}
          style={{ ...field, resize: "vertical", fontFamily: "monospace", marginTop: 6 }}
        />
      </label>

      </details>
      {report.ok && report.kidCount > 0 && report.psshCount > 0 && (
        <button type="button" onClick={useDetectedIdentifiers} style={{ ...button, marginTop: 10, width: "100%" }}>
          Use KID + PSSH from uploaded MPD
        </button>
      )}
      {!report.ok && xml && <p role="status" style={{ color: "#ffbd91" }}>{report.message}</p>}
      {report.ok && (
        <div role="status" style={{ border: "1px solid #586985", borderRadius: 9, padding: 11, background: "#101827" }}>
          <strong>Local MPD analysis</strong>
          <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 12px" }}>
            {[
              ["Presentation", report.presentation], ["Periods", report.periods],
              ["Adaptation sets", report.adaptationSets], ["Representations", report.representations],
              ["ContentProtection", report.contentProtections], ["SegmentTemplate", report.segmentTemplates],
              ["SegmentList/Base", report.segmentLists + report.segmentBases],
              ["BaseURL (absolute)", report.absoluteBaseUrlCount + " / " + report.baseUrlCount],
              ["PSSH count", report.psshCount], ["KID count", report.kidCount],
              ["Manual KID", comparison.kid], ["Manual PSSH", comparison.pssh]
            ].map(([name, value]) => (
              <div key={String(name)} style={{ display: "contents" }}>
                <dt style={{ color: "#c2cee0" }}>{name}</dt>
                <dd style={{ margin: 0, textAlign: "right", overflowWrap: "anywhere" }}>{value}</dd>
              </div>
            ))}
          </dl>
          {Array.isArray(report.warnings) && report.warnings.map((note: string, index: number) => (
            <p key={index} style={{ color: "#ffd59a", lineHeight: 1.5 }}>{note}</p>
          ))}
        </div>
      )}
      <p style={{ lineHeight: 1.5, color: "#cbd5e1" }}>
        <strong>Important:</strong> Local MPD parsing does not prove playback. The browser still needs
        authorized access to the real MPD, segments and official DRM license. A 403 from CDN
        remains a separate problem. Live HLS uses .m3u8, not this DASH inspector.
      </p>
      <button type="button" style={button} onClick={clearLocal}>Clear local inputs</button>
      </div>
    </section>
  );
}