"use client";

// PW MAX unified watch page
// LIVE: signed HLS -> direct Shaka load (never calls /api/proxy-mpd)
// RECORDED: signed DASH -> optional MPD inspection -> authorized DRM/license flow

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type SignedPayload = {
  success?: boolean;
  message?: string;
  error?: string;
  videoUrl?: string;
  signedUrl?: string;
  masterUrl?: string;
  mpdUrl?: string;
  dashUrl?: string;
  hlsUrl?: string;
  licenseUrl?: string;
  streamType?: string;
  data?: any;
};

type Quality = {
  id: number;
  height: number;
  bandwidth: number;
  label: string;
  active: boolean;
};

type StreamMode = "LIVE" | "RECORDED" | "UNKNOWN";

function s(v: unknown) {
  return String(v ?? "").trim();
}

function isHttpUrl(v: unknown) {
  return /^https?:\/\//i.test(s(v));
}

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

function deepString(value: any, wantedKeys: string[]) {
  const wanted = new Set(wantedKeys.map((x) => x.toLowerCase()));
  const seen = new Set<any>();
  function walk(v: any): string {
    if (!v || typeof v !== "object" || seen.has(v)) return "";
    seen.add(v);
    for (const [key, child] of Object.entries(v)) {
      if (wanted.has(key.toLowerCase()) && typeof child === "string" && child.trim()) {
        return child.trim();
      }
    }
    for (const child of Object.values(v)) {
      if (child && typeof child === "object") {
        const found = walk(child);
        if (found) return found;
      }
    }
    return "";
  }
  return walk(value);
}

function combineBaseAndSignature(baseValue: unknown, signedValue: unknown) {
  const base = s(baseValue);
  const signed = s(signedValue);
  if (isHttpUrl(signed)) return signed;
  if (!base) return "";
  if (!signed.startsWith("?")) return base;
  try {
    const u = new URL(base);
    const q = new URLSearchParams(signed.slice(1));
    q.forEach((value, key) => u.searchParams.set(key, value));
    return u.toString();
  } catch {
    return `${base}${base.includes("?") ? "&" : "?"}${signed.slice(1)}`;
  }
}

function playableUrl(payload: SignedPayload) {
  const d = payload?.data?.data || payload?.data || {};
  const baseCandidates = [
    payload?.masterUrl,
    payload?.hlsUrl,
    payload?.dashUrl,
    payload?.mpdUrl,
    payload?.videoUrl,
    d?.masterUrl,
    d?.hlsUrl,
    d?.dashUrl,
    d?.mpdUrl,
    d?.videoUrl,
    d?.url,
  ];
  const base = baseCandidates.map(s).find(isHttpUrl) || "";
  const signature = s(payload?.signedUrl || d?.signedUrl || d?.signed_url);
  return combineBaseAndSignature(base, signature);
}

function strictLicenseUrl(payload: SignedPayload, masterUrl: string, queryLicenseUrl: string) {
  const d = payload?.data?.data || payload?.data || {};
  const candidates = [
    queryLicenseUrl,
    d?.licenseUrl,
    d?.drmLicenseUrl,
    d?.widevineLicenseUrl,
    payload?.licenseUrl,
  ];
  for (const raw of candidates) {
    const value = s(raw);
    if (!isHttpUrl(value)) continue;
    if (value === masterUrl) continue;
    if (/\.mpd(?:[?#]|$)/i.test(value)) continue;
    return value;
  }
  return "";
}

function modeFromPayload(payload: SignedPayload, url: string, hints: string[]) : StreamMode {
  const joinedHints = hints.join(" ").toLowerCase();
  if (/recorded|penpencilvdo|vod/.test(joinedHints)) return "RECORDED";
  if (/\blive\b|awsvideo|aws_video/.test(joinedHints)) return "LIVE";

  const lectureType = deepString(payload, ["lectureType", "classType", "contentType"]).toLowerCase();
  if (lectureType.includes("recorded")) return "RECORDED";
  if (lectureType.includes("live")) return "LIVE";

  const sourceType = deepString(payload, ["urlType", "scheduleType", "sourceType", "streamType", "videoType"]).toLowerCase();
  if (/awsvideo|live/.test(sourceType)) return "LIVE";
  if (/penpencilvdo|recorded|vod/.test(sourceType)) return "RECORDED";

  const base = url.split("?")[0].toLowerCase();
  if (base.includes(".m3u8")) return "LIVE";
  if (base.includes(".mpd")) return "RECORDED";
  return "UNKNOWN";
}

const SHAKA_CDN = "https://cdn.jsdelivr.net/npm/shaka-player@5.1.6/dist/shaka-player.compiled.min.js";
let shakaLoadPromise: Promise<any> | null = null;

function loadShakaFromCdn(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("Player is browser-only."));
  const current = (window as any).shaka;
  if (current?.Player) return Promise.resolve(current);
  if (shakaLoadPromise) return shakaLoadPromise;

  shakaLoadPromise = new Promise((resolve, reject) => {
    const done = () => {
      const shaka = (window as any).shaka;
      if (shaka?.Player) resolve(shaka);
      else {
        shakaLoadPromise = null;
        reject(new Error("Video player library loaded incorrectly."));
      }
    };
    const failed = () => {
      shakaLoadPromise = null;
      reject(new Error("Unable to load video player library."));
    };

    const old = document.querySelector('script[data-pwmax-shaka="1"]') as HTMLScriptElement | null;
    if (old) {
      if ((window as any).shaka?.Player) return done();
      old.addEventListener("load", done, { once: true });
      old.addEventListener("error", failed, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = SHAKA_CDN;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.dataset.pwmaxShaka = "1";
    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", failed, { once: true });
    document.head.appendChild(script);
  });

  return shakaLoadPromise;
}

function WatchVideoInner() {
  const router = useRouter();
  const search = useSearchParams();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<any>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Preparing class…");
  const [error, setError] = useState("");
  const [mode, setMode] = useState<StreamMode>("UNKNOWN");
  const [isDrm, setIsDrm] = useState(false);
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekStart, setSeekStart] = useState(0);
  const [seekEnd, setSeekEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);

  const params = useMemo(() => {
    const batchId = s(search.get("batchId") || search.get("BatchId") || search.get("batch_id"));
    const parentId = s(search.get("parentId") || search.get("ParentId")) || batchId;
    const childId = s(search.get("childId") || search.get("ChildId") || search.get("scheduleId") || search.get("ContentId"));
    const subjectId = s(search.get("subjectId") || search.get("SubjectId") || search.get("batchSubjectId"));
    const title = s(search.get("title")) || "PW MAX Class";
    const queryLicenseUrl = s(search.get("licenseUrl"));
    const hints = [
      s(search.get("mode")),
      s(search.get("stream")),
      s(search.get("sourceType")),
      s(search.get("urlType")),
      s(search.get("scheduleType")),
      s(search.get("lectureType")),
      s(search.get("type")),
      typeof window !== "undefined" ? window.location.pathname : "",
    ];
    return { batchId, parentId, childId, subjectId, title, queryLicenseUrl, hints };
  }, [search]);

  const destroyPlayer = useCallback(async () => {
    const old = playerRef.current;
    playerRef.current = null;
    if (old) {
      try { await old.destroy(); } catch {}
    }
  }, []);

  const updateTimeline = useCallback(() => {
    const video = videoRef.current;
    const player = playerRef.current;
    if (!video) return;
    setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0);
    if (Number.isFinite(video.duration) && video.duration > 0 && video.duration !== Infinity) {
      setDuration(video.duration);
    }
    try {
      const range = player?.seekRange?.();
      if (range && Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start) {
        setSeekStart(range.start);
        setSeekEnd(range.end);
        return;
      }
    } catch {}
    try {
      if (video.seekable?.length) {
        const i = video.seekable.length - 1;
        setSeekStart(video.seekable.start(i));
        setSeekEnd(video.seekable.end(i));
      }
    } catch {}
  }, []);

  const syncQualities = useCallback((player: any) => {
    try {
      const tracks = (player.getVariantTracks?.() || [])
        .filter((t: any) => Number(t?.height || 0) > 0)
        .sort((a: any, b: any) => Number(b.height || 0) - Number(a.height || 0));
      const seen = new Set<number>();
      const rows: Quality[] = [];
      for (const t of tracks) {
        const height = Number(t.height || 0);
        if (!height || seen.has(height)) continue;
        seen.add(height);
        rows.push({
          id: Number(t.id),
          height,
          bandwidth: Number(t.bandwidth || 0),
          label: `${height}p`,
          active: Boolean(t.active),
        });
      }
      setQualities(rows);
    } catch {
      setQualities([]);
    }
  }, []);

  const resolveSigned = useCallback(async (container: "HLS" | "DASH") => {
    const qs = new URLSearchParams({
      type: "BATCHES",
      videoContainerType: container,
      reqType: "query",
      childId: params.childId,
      parentId: params.parentId,
      batchId: params.parentId,
      clientVersion: "201",
      _: String(Date.now()),
    });
    const res = await fetch(`/api/pw-signed-video-url?${qs.toString()}`, {
      cache: "no-store",
      credentials: "same-origin",
    });
    const payload = (await res.json().catch(() => ({}))) as SignedPayload;
    if (!res.ok || payload?.success === false) {
      throw new Error(s(payload?.message || payload?.error) || `Signed video request failed (${res.status}).`);
    }
    const url = playableUrl(payload);
    if (!url) throw new Error(`${container} stream URL missing.`);
    return { payload, url };
  }, [params.childId, params.parentId]);

  const startShaka = useCallback(async (streamUrl: string, payload: SignedPayload, streamMode: StreamMode, licenseUrl: string) => {
    const video = videoRef.current;
    if (!video) throw new Error("Video element unavailable.");

    const shaka: any = await loadShakaFromCdn();
    shaka.polyfill.installAll();
    if (!shaka.Player.isBrowserSupported()) throw new Error("This browser does not support the required playback APIs.");

    const player = new shaka.Player();
    await player.attach(video);
    playerRef.current = player;

    player.configure({
      abr: { enabled: true },
      streaming: {
        bufferingGoal: streamMode === "LIVE" ? 15 : 30,
        rebufferingGoal: 2,
        lowLatencyMode: streamMode === "LIVE",
      },
    });

    if (licenseUrl) {
      player.configure({ drm: { servers: { "com.widevine.alpha": licenseUrl } } });
    }

    // Forward only the already-issued CloudFront access parameters to same-CDN
    // playlists/segments. No DRM key is derived here.
    try {
      const master = new URL(streamUrl);
      const signedKeys = ["Policy", "Signature", "Key-Pair-Id", "Expires"];
      const net = player.getNetworkingEngine?.();
      net?.registerRequestFilter((requestType: any, req: any) => {
        try {
          if (requestType === shaka.net.NetworkingEngine.RequestType.LICENSE || !Array.isArray(req?.uris)) return;
          req.uris = req.uris.map((raw: string) => {
            const u = new URL(raw, streamUrl);
            if (u.hostname !== master.hostname) return u.toString();
            for (const key of signedKeys) {
              const value = master.searchParams.get(key);
              if (value && !u.searchParams.has(key)) u.searchParams.set(key, value);
            }
            return u.toString();
          });
        } catch {}
      });
    } catch {}

    player.addEventListener("error", (event: any) => {
      const code = event?.detail?.code ? ` (${event.detail.code})` : "";
      setError(`Player error${code}.`);
      setStatus("Unable to play");
    });
    const refresh = () => {
      syncQualities(player);
      updateTimeline();
    };
    player.addEventListener("trackschanged", refresh);
    player.addEventListener("adaptation", refresh);
    player.addEventListener("streaming", refresh);

    await player.load(streamUrl);
    syncQualities(player);
    updateTimeline();
    setStatus("Ready");
    setLoading(false);
    try { await video.play(); } catch {}
  }, [syncQualities, updateTimeline]);

  const boot = useCallback(async () => {
    setLoading(true);
    setStatus("Getting signed video URL…");
    setError("");
    setIsDrm(false);
    setQualities([]);
    setQuality("auto");
    setMode("UNKNOWN");
    setMoreOpen(false);
    setSettingsOpen(false);
    setChatOpen(false);
    setAttachmentsOpen(false);

    if (!params.parentId || !params.childId) {
      setError("Missing parentId/batchId or childId/scheduleId in the watch URL.");
      setStatus("Video unavailable");
      setLoading(false);
      return;
    }

    try {
      await destroyPlayer();
      const video = videoRef.current;
      if (video) {
        try {
          video.pause();
          video.removeAttribute("src");
          video.load();
        } catch {}
      }

      const hintText = params.hints.join(" ").toLowerCase();
      const explicitLive = /\blive\b|awsvideo|aws_video/.test(hintText) && !/recorded|penpencilvdo|vod/.test(hintText);
      const preferred: "HLS" | "DASH" = explicitLive ? "HLS" : "DASH";

      let resolved = await resolveSigned(preferred);
      let streamMode = modeFromPayload(resolved.payload, resolved.url, params.hints);

      // If metadata says this is LIVE but the first resolver did not give HLS,
      // resolve HLS once. Crucially, we still do NOT inspect any MPD for LIVE.
      if (streamMode === "LIVE" && !/\.m3u8(?:[?#]|$)/i.test(resolved.url) && preferred !== "HLS") {
        resolved = await resolveSigned("HLS");
        streamMode = "LIVE";
      }

      const streamUrl = resolved.url;
      const isHls = /\.m3u8(?:[?#]|$)/i.test(streamUrl);
      const isDash = /\.mpd(?:[?#]|$)/i.test(streamUrl);

      if (isHls) streamMode = "LIVE";
      else if (isDash && streamMode === "UNKNOWN") streamMode = "RECORDED";
      setMode(streamMode);

      let drmDetected = false;
      let licenseUrl = strictLicenseUrl(resolved.payload, streamUrl, params.queryLicenseUrl);

      if (streamMode === "LIVE" || isHls) {
        // LIVE path: signed HLS goes directly to Shaka. /api/proxy-mpd is never called.
        setIsDrm(false);
        setStatus("Starting live stream…");
        await startShaka(streamUrl, resolved.payload, "LIVE", "");
        return;
      }

      if (isDash) {
        setStatus("Checking recorded stream…");
        try {
          const mpdRes = await fetch(`/api/proxy-mpd?url=${encodeURIComponent(streamUrl)}&_=${Date.now()}`, {
            cache: "no-store",
            credentials: "same-origin",
          });
          const mpdText = await mpdRes.text();
          if (mpdRes.ok && /<MPD[\s>]/i.test(mpdText)) {
            drmDetected =
              /<ContentProtection[\s>]/i.test(mpdText) ||
              /cenc:default_KID\s*=/i.test(mpdText) ||
              /<cenc:pssh[\s>]/i.test(mpdText);
            setIsDrm(drmDetected);
          }
        } catch {
          // Diagnostic only; authorized player can still try the signed DASH URL.
        }
      }

      if (drmDetected && !licenseUrl) {
        setStatus("Protected recorded stream");
        setError("Recorded DASH is protected. Connect its authorized license endpoint to enable playback.");
        setLoading(false);
        return;
      }

      setStatus("Starting recorded stream…");
      await startShaka(streamUrl, resolved.payload, "RECORDED", licenseUrl);
    } catch (e: any) {
      setError(s(e?.message || e) || "Unable to start video.");
      setStatus("Video unavailable");
      setLoading(false);
    }
  }, [destroyPlayer, params.childId, params.hints, params.parentId, params.queryLicenseUrl, resolveSigned, startShaka]);

  useEffect(() => {
    void boot();
    return () => { void destroyPlayer(); };
  }, [boot, destroyPlayer]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => updateTimeline();
    const onVolume = () => { setVolume(video.volume); setMuted(video.muted); };
    const onRate = () => setRate(video.playbackRate || 1);
    for (const event of ["timeupdate", "durationchange", "loadedmetadata", "progress"] as const) video.addEventListener(event, onTime);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("ratechange", onRate);
    return () => {
      for (const event of ["timeupdate", "durationchange", "loadedmetadata", "progress"] as const) video.removeEventListener(event, onTime);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("ratechange", onRate);
    };
  }, [updateTimeline]);

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video || error) return;
    try { if (video.paused) await video.play(); else video.pause(); } catch {}
  };

  const jump = (delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    const min = mode === "LIVE" && seekEnd > seekStart ? seekStart : 0;
    const max = mode === "LIVE" && seekEnd > seekStart ? seekEnd : (duration || Number.MAX_SAFE_INTEGER);
    video.currentTime = Math.max(min, Math.min(max, video.currentTime + delta));
  };

  const seek = (value: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(value)) return;
    video.currentTime = value;
  };

  const goLive = () => {
    const video = videoRef.current;
    if (video && seekEnd > seekStart) video.currentTime = Math.max(seekStart, seekEnd - 0.25);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
  };

  const changeVolume = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, value));
    if (value > 0) video.muted = false;
  };

  const changeRate = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = value;
    setRate(value);
  };

  const chooseQuality = (value: string) => {
    const player = playerRef.current;
    if (!player) return;
    setQuality(value);
    if (value === "auto") {
      player.configure({ abr: { enabled: true } });
      return;
    }
    const height = Number(value);
    const tracks = (player.getVariantTracks?.() || []).filter((t: any) => Number(t?.height || 0) === height);
    if (!tracks.length) return;
    tracks.sort((a: any, b: any) => Number(b.bandwidth || 0) - Number(a.bandwidth || 0));
    player.configure({ abr: { enabled: false } });
    player.selectVariantTrack(tracks[0], true);
    syncQualities(player);
  };

  const fullscreen = async () => {
    const box = shellRef.current;
    if (!box) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await box.requestFullscreen();
    } catch {}
  };

  const rangeMin = mode === "LIVE" && seekEnd > seekStart ? seekStart : 0;
  const rangeMax = mode === "LIVE" && seekEnd > seekStart ? seekEnd : Math.max(duration || 0, 0.1);
  const rangeValue = Math.max(rangeMin, Math.min(rangeMax, currentTime || rangeMin));
  const behindLive = mode === "LIVE" && seekEnd > currentTime ? Math.max(0, seekEnd - currentTime) : 0;
  const nearLive = mode === "LIVE" && behindLive < 8;
  const chatTitle = mode === "LIVE" ? "Live Chat" : "Recorded Chat";

  return (
    <main className="page">
      <div ref={shellRef} className="playerShell" onDoubleClick={fullscreen}>
        <video ref={videoRef} className="video" playsInline preload="metadata" />

        <div className="topOverlay">
          <button className="roundBtn backBtn" onClick={() => router.back()} aria-label="Back">‹</button>
          <div className="titleBlock">
            <span>PW MAX</span>
            <strong>{params.title}</strong>
          </div>
          <div className="topSpacer" />
          <div className="moreWrap">
            <button className="roundBtn moreBtn" onClick={() => { setMoreOpen((v) => !v); setSettingsOpen(false); }} aria-label="More">⋮</button>
            {moreOpen && (
              <div className="popup moreMenu">
                <button onClick={() => window.location.reload()}><span>↻</span><b>Reload</b></button>
                <button onClick={() => { setChatOpen(true); setMoreOpen(false); }}><span>◌</span><b>{chatTitle}</b></button>
                {mode === "RECORDED" && (
                  <button onClick={() => { setAttachmentsOpen(true); setMoreOpen(false); }}><span>⌕</span><b>Attachments</b></button>
                )}
              </div>
            )}
          </div>
        </div>

        {loading && (
          <div className="centerLayer">
            <div className="spinner" />
            <strong>{status}</strong>
          </div>
        )}

        {!loading && error && (
          <div className="centerLayer errorLayer">
            <div className="errorIcon">!</div>
            <strong>{status}</strong>
            <span>{error}</span>
            <button className="retry" onClick={() => void boot()}>Retry</button>
          </div>
        )}

        <div className="bottomOverlay">
          <div className="timeLineRow">
            <span>{mode === "LIVE" ? (nearLive ? "LIVE" : `-${formatTime(behindLive)}`) : formatTime(currentTime)}</span>
            {mode === "RECORDED" && <span>{formatTime(duration)}</span>}
          </div>
          <input
            className="seek"
            type="range"
            min={rangeMin}
            max={rangeMax}
            step="0.1"
            value={rangeValue}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Seek"
          />

          <div className="controls">
            <button className="controlBtn playBtn" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>{playing ? "Ⅱ" : "▶"}</button>
            <button className="controlBtn jumpBtn" onClick={() => jump(-10)} aria-label="Back 10 seconds">↶<small>10</small></button>
            <button className="controlBtn jumpBtn" onClick={() => jump(10)} aria-label="Forward 10 seconds">↷<small>10</small></button>
            <button className="controlBtn" onClick={toggleMute} aria-label="Mute">{muted || volume === 0 ? "🔇" : "🔊"}</button>
            <input className="volume" type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => changeVolume(Number(e.target.value))} />

            <div className="grow" />

            {mode === "LIVE" && <button className={`liveBadge ${nearLive ? "atLive" : ""}`} onClick={goLive}>◉ LIVE</button>}
            <button className="controlBtn" onClick={() => { setChatOpen((v) => !v); setSettingsOpen(false); }} aria-label={chatTitle}>▢</button>
            <div className="settingsWrap">
              <button className="controlBtn gear" onClick={() => { setSettingsOpen((v) => !v); setMoreOpen(false); }} aria-label="Settings">⚙</button>
              {settingsOpen && (
                <div className="popup settingsMenu">
                  <label>
                    <span>Speed</span>
                    <select value={rate} onChange={(e) => changeRate(Number(e.target.value))}>
                      {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((x) => <option key={x} value={x}>{x}x</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Quality</span>
                    <select value={quality} onChange={(e) => chooseQuality(e.target.value)} disabled={!qualities.length}>
                      <option value="auto">Auto</option>
                      {qualities.map((q) => <option key={q.height} value={q.height}>{q.label}</option>)}
                    </select>
                  </label>
                </div>
              )}
            </div>
            <button className="controlBtn fullscreenBtn" onClick={fullscreen} aria-label="Fullscreen">⛶</button>
          </div>
        </div>

        {chatOpen && (
          <aside className="sidePanel">
            <div className="panelHead"><strong>{chatTitle}</strong><button onClick={() => setChatOpen(false)}>×</button></div>
            <div className="panelEmpty">
              <div>💬</div>
              <strong>{chatTitle}</strong>
              <span>Chat endpoint will be connected here later.</span>
            </div>
          </aside>
        )}

        {attachmentsOpen && mode === "RECORDED" && (
          <aside className="sidePanel">
            <div className="panelHead"><strong>Attachments</strong><button onClick={() => setAttachmentsOpen(false)}>×</button></div>
            <div className="panelEmpty">
              <div>📎</div>
              <strong>Recorded attachments</strong>
              <span>Attachment endpoint will be connected here later.</span>
            </div>
          </aside>
        )}
      </div>

      <style jsx>{`
        :global(*) { box-sizing: border-box; }
        :global(html), :global(body) { margin: 0; background: #000; overflow: hidden; }
        .page { width: 100vw; height: 100vh; background: #000; color: #fff; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .playerShell { position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; user-select: none; }
        .playerShell:fullscreen { width: 100vw; height: 100vh; }
        .video { width: 100%; height: 100%; display: block; object-fit: contain; background: #000; }
        .topOverlay { position: absolute; z-index: 20; top: 0; left: 0; right: 0; height: 100px; display: flex; align-items: flex-start; gap: 12px; padding: 18px 20px; background: linear-gradient(rgba(0,0,0,.72), transparent); pointer-events: none; }
        .roundBtn, .topOverlay button { pointer-events: auto; }
        .roundBtn { border: 0; background: rgba(0,0,0,.22); color: #fff; cursor: pointer; width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; }
        .backBtn { font-size: 42px; line-height: 1; font-weight: 300; padding-bottom: 7px; }
        .moreBtn { font-size: 34px; line-height: 1; }
        .titleBlock { min-width: 0; margin-top: 4px; text-shadow: 0 2px 10px rgba(0,0,0,.85); }
        .titleBlock span { display: block; color: #aab8ff; font-size: 9px; letter-spacing: .28em; font-weight: 900; }
        .titleBlock strong { display: block; margin-top: 3px; max-width: min(650px, 55vw); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 14px; }
        .topSpacer { flex: 1; }
        .moreWrap, .settingsWrap { position: relative; }
        .popup { position: absolute; z-index: 60; background: rgba(28,31,36,.98); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 16px 48px rgba(0,0,0,.42); border-radius: 8px; overflow: hidden; }
        .moreMenu { top: 58px; right: 0; width: 200px; }
        .moreMenu button { width: 100%; height: 56px; display: flex; align-items: center; gap: 14px; padding: 0 18px; border: 0; background: transparent; color: #f5f5f5; cursor: pointer; text-align: left; }
        .moreMenu button:hover { background: rgba(255,255,255,.07); }
        .moreMenu button span { font-size: 24px; font-weight: 400; }
        .moreMenu button b { font-size: 14px; font-weight: 650; }
        .centerLayer { position: absolute; z-index: 15; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; background: rgba(0,0,0,.68); text-align: center; padding: 28px; }
        .spinner { width: 38px; height: 38px; border: 3px solid rgba(255,255,255,.2); border-top-color: #fff; border-radius: 50%; animation: spin .8s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .errorLayer span { max-width: 680px; color: #d2d4da; line-height: 1.5; }
        .errorIcon { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 50%; background: rgba(255,60,83,.16); border: 1px solid rgba(255,93,113,.5); color: #ff6378; font-size: 25px; font-weight: 900; }
        .retry { margin-top: 6px; border: 0; border-radius: 8px; padding: 10px 18px; background: #fff; color: #111; font-weight: 750; cursor: pointer; }
        .bottomOverlay { position: absolute; z-index: 25; left: 0; right: 0; bottom: 0; padding: 90px 24px 16px; background: linear-gradient(transparent, rgba(0,0,0,.92)); }
        .timeLineRow { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; margin-bottom: 8px; text-shadow: 0 1px 4px #000; }
        .seek { width: 100%; height: 4px; display: block; accent-color: #694cff; cursor: pointer; }
        .controls { height: 52px; display: flex; align-items: center; gap: 10px; }
        .controlBtn { min-width: 42px; height: 42px; border: 0; background: transparent; color: #fff; cursor: pointer; font-size: 23px; display: grid; place-items: center; position: relative; }
        .playBtn { font-size: 28px; }
        .jumpBtn { font-size: 25px; }
        .jumpBtn small { position: absolute; font-size: 9px; font-weight: 900; top: 17px; left: 17px; }
        .volume { width: 95px; accent-color: #fff; }
        .grow { flex: 1; }
        .liveBadge { border: 1px solid #ff4257; background: rgba(0,0,0,.42); color: #fff; border-radius: 6px; height: 32px; padding: 0 10px; font-size: 11px; font-weight: 800; cursor: pointer; }
        .liveBadge.atLive { color: #fff; border-color: #f04455; }
        .gear { font-size: 27px; }
        .fullscreenBtn { font-size: 27px; }
        .settingsMenu { bottom: 54px; right: -50px; width: 325px; padding: 14px; }
        .settingsMenu label { display: grid; grid-template-columns: 1fr 128px; gap: 16px; align-items: center; min-height: 58px; padding: 0 4px; }
        .settingsMenu label + label { border-top: 1px solid rgba(255,255,255,.07); }
        .settingsMenu span { font-size: 14px; }
        .settingsMenu select { height: 40px; border: 0; border-radius: 7px; background: #24272d; color: #fff; padding: 0 12px; outline: none; }
        .sidePanel { position: absolute; z-index: 50; right: 0; top: 0; bottom: 0; width: min(390px, 88vw); background: rgba(16,18,22,.98); border-left: 1px solid rgba(255,255,255,.08); box-shadow: -14px 0 40px rgba(0,0,0,.36); }
        .panelHead { height: 64px; display: flex; align-items: center; padding: 0 18px; border-bottom: 1px solid rgba(255,255,255,.08); }
        .panelHead strong { font-size: 15px; }
        .panelHead button { margin-left: auto; width: 38px; height: 38px; border: 0; background: transparent; color: #fff; font-size: 28px; cursor: pointer; }
        .panelEmpty { height: calc(100% - 64px); display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 10px; padding: 26px; color: #aeb2bb; }
        .panelEmpty div { font-size: 34px; }
        .panelEmpty strong { color: #fff; }
        .panelEmpty span { font-size: 13px; line-height: 1.5; }
        @media (max-width: 760px) {
          .topOverlay { height: 78px; padding: 10px 8px; }
          .titleBlock { display: none; }
          .roundBtn { width: 42px; height: 42px; }
          .bottomOverlay { padding: 60px 8px 8px; }
          .controls { gap: 2px; }
          .controlBtn { min-width: 38px; width: 38px; font-size: 20px; }
          .volume { display: none; }
          .jumpBtn { display: none; }
          .settingsMenu { right: -46px; width: min(325px, 88vw); }
          .liveBadge { padding: 0 7px; }
        }
      `}</style>
    </main>
  );
}

function WatchFallback() {
  return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#000", color: "#fff", fontFamily: "system-ui" }}>Loading player…</main>;
}

export default function WatchPage() {
  return (
    <Suspense fallback={<WatchFallback />}>
      <WatchVideoInner />
    </Suspense>
  );
}
