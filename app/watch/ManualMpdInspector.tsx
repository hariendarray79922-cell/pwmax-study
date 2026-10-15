"use client";

import { useMemo, useState } from "react";
import { compareManualDrmIdentifiers, inspectManualMpd, MAX_MANUAL_MPD_CHARS } from "../../lib/manual-mpd-inspector.mjs";

const field = { width: "100%", background: "#101826", color: "#f5f6fb", border: "1px solid #435069", borderRadius: 8, padding: 9, fontSize: 12 } as const;
const button = { background: "#39445f", border: 0, color: "#fff", borderRadius: 8, padding: "9px 12px", fontSize: 12, cursor: "pointer" } as const;

export default function ManualMpdInspector() {
  const [xml, setXml] = useState("");
  const [kid, setKid] = useState("");
  const [pssh, setPssh] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(true);
  const report = useMemo(() => {
    const metadata = inspectManualMpd(xml);
    if (!metadata.ok || typeof DOMParser === "undefined") return metadata;
    try {
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      if (doc.getElementsByTagName("parsererror").length || doc.documentElement?.localName !== "MPD") {
        return { ok: false, message: "The uploaded file is not well-formed DASH MPD XML." };
      }
      return metadata;
    } catch {
      return { ok: false, message: "Could not parse the MPD XML locally." };
    }
  }, [xml]);
  const comparison = useMemo(() => compareManualDrmIdentifiers(report, kid, pssh), [report, kid, pssh]);

  const clearLocal = () => {
    setXml("");
    setKid("");
    setPssh("");
    setError("");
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

  if (!open) {
    return <button type="button" onClick={() => setOpen(true)}
      style={{ ...button, position: "fixed", top: 62, right: 12, zIndex: 2000, background: "#273a62" }}>
      MPD Inspector
    </button>;
  }

  return (
    <section role="dialog" aria-label="Manual DASH MPD inspector" aria-modal="false"
      onPointerDown={e => e.stopPropagation()}
      onPointerUp={e => e.stopPropagation()}
      onMouseMove={e => e.stopPropagation()}
      style={{
        position: "fixed", top: 56, right: 12, zIndex: 2000,
        width: "min(410px, calc(100vw - 24px))",
        maxHeight: "calc(100dvh - 70px)", overflowY: "auto",
        background: "#1b2437", border: "1px solid #54617c",
        borderRadius: 12, padding: 14, color: "#f6f7fb",
        boxShadow: "0 18px 60px rgba(0,0,0,.6)", fontSize: 12
      }}
    >
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <strong style={{ fontSize: 15 }}>Manual MPD Inspector · Temporary</strong>
        <button type="button" style={button} onClick={() => { clearLocal(); setOpen(false); }} aria-label="Close and clear manual MPD">Close</button>
      </header>
      <p style={{ color: "#cbd5e1", lineHeight: 1.5 }}>
        Upload or paste a downloaded DASH MPD. Metadata is inspected <strong>only in this browser tab</strong>.
        Nothing is sent to an API or injected into Shaka/DRM.
      </p>
      <p style={{ color: "#a9c5ff", lineHeight: 1.5 }}>
        For the separate Worker preflight trial, add <code>&amp;dashProbe=1</code> to the
        Watch URL and choose DASH. That skips only the server MPD check—not the
        browser manifest, segments, or official license requests.
      </p>
      <label style={{ display: "block", marginBottom: 9 }}>
        <strong>1. Upload MPD file</strong>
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
      <p style={{ color: "#aebbd0" }}>Manual comparison fields (optional; not used for playback):</p>
      <label style={{ display: "block", marginBottom: 9 }}>
        <strong>2. KID (UUID or 32 hex digits)</strong>
        <input value={kid} maxLength={80} onChange={e => setKid(e.target.value)}
          spellCheck={false} placeholder="e.g. 00000000-0000-0000-0000-000000000000"
          style={{ ...field, marginTop: 6 }} />
      </label>
      <label style={{ display: "block", marginBottom: 9 }}>
        <strong>3. PSSH (base64)</strong>
        <textarea spellCheck={false} rows={2} maxLength={10000}
          placeholder="Paste PSSH for comparison"
          value={pssh} onChange={e => setPssh(e.target.value)}
          style={{ ...field, marginTop: 6, fontFamily: "monospace", resize: "vertical" }} />
      </label>
      {error && <p role="alert" style={{ color: "#ff9f9f" }}>{error}</p>}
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
    </section>
  );
}