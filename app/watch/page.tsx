"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

const RESOLVER_HEALTH = "https://api-v2.pwmax.live/api/resolver/health";

function MinimalWatch() {
  const search = useSearchParams();
  const batch = search.get("b") || search.get("batchId") || search.get("parentId") || "";
  const subject = search.get("s") || search.get("subjectId") || search.get("SubjectId") || "";
  const lecture = search.get("v") || search.get("childId") || search.get("scheduleId") || search.get("ChildId") || "";
  const start = search.get("t") || search.get("startTime") || "";
  const valid = [batch, subject, lecture].every(id => /^[0-9a-f]{24}$/i.test(id));
  const [health, setHealth] = useState("Checking resolver connectivity…");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");

  // Canonicalize old Study/Batch links in the address bar without a reload.
  // Keep special-route parameters and access-related flags when present.
  useEffect(() => {
    const url = new URL(window.location.href);
    const old = url.searchParams;
    const groups = [
      ["b", "batchId", "parentId"],
      ["s", "subjectId", "SubjectId"],
      ["v", "childId", "ChildId", "scheduleId"],
      ["t", "startTime"],
    ];
    const compact = new URLSearchParams();
    for (const [key, ...aliases] of groups) {
      const values = [key, ...aliases].flatMap(name => old.getAll(name)).filter(Boolean);
      // Never silently choose between conflicting identifiers.
      if (new Set(values).size > 1) return;
      if (values.length) compact.set(key, values[0]);
    }
    if (!["b", "s", "v"].every(key => /^[0-9a-f]{24}$/i.test(compact.get(key) || ""))) return;
    const aliases = new Set(groups.flat());
    const types = [...old.getAll("type"), ...old.getAll("Type")].filter(Boolean);
    const normalLecture = !old.has("sourceUrl") && !old.has("source") && !old.has("videoId") &&
      types.every(value => value === "penpencilvdo") &&
      old.getAll("vType").every(value => value === "BATCHES");
    old.forEach((value, key) => {
      if (aliases.has(key)) return;
      if (normalLecture && ["type", "Type", "vType"].includes(key)) return;
      if (normalLecture && key === "isLocked" && old.getAll(key).every(v => v === "false")) return;
      compact.append(key, value);
    });
    const target = url.pathname + "?" + compact.toString() + url.hash;
    if (target !== url.pathname + url.search + url.hash) {
      window.history.replaceState(window.history.state, "", target);
    }
  }, [search]);

  useEffect(() => {
    if (!valid) {
      setHealth("Missing or invalid lecture identifiers.");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    // Only a public readiness check, with no lecture IDs, cookies or media data.
    fetch(RESOLVER_HEALTH, {
      method: "GET", credentials: "omit", cache: "no-store",
      redirect: "error", signal: controller.signal,
    }).then(response => {
      setHealth(response.ok ? "CDN health route responded; playback is not connected." : "Resolver health HTTP " + response.status);
    }).catch(() => {
      if (!controller.signal.aborted) setHealth("Resolver health route unavailable.");
      else setHealth("Resolver health check cancelled or timed out.");
    }).finally(() => window.clearTimeout(timer));
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [valid, batch, subject, lecture]);

  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <main style={{ minHeight: "100vh", background: "#080b11", color: "#f1f5f9", padding: 16 }}>
      <section style={{ maxWidth: 1100, margin: "0 auto" }}>
        <header style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16 }}>
          <a href="/study" style={{ color: "inherit" }}>← Study</a>
          <h1 style={{ fontSize: 20, margin: 0 }}>Watch · V2 Preview</h1>
        </header>
        <video key={preview} src={preview || undefined} controls playsInline preload="metadata" style={{ width: "100%", maxHeight: "75vh", aspectRatio: "16 / 9", background: "#000", borderRadius: 12 }} />
        <p role="status">{health}</p>
        <p>Authorized playback is not connected in this preview. Select a local video you own to test the player controls.</p>
        <label>Local test video <input type="file" accept="video/*" onChange={e => setFile(e.target.files?.[0] || null)} /></label>
        {start && <p style={{ opacity: 0.7, fontSize: 13 }}>Scheduled: {start}</p>}
      </section>
    </main>
  );
}

export default function WatchPage() {
  return <Suspense fallback={<main>Loading player…</main>}><MinimalWatch /></Suspense>;
}
