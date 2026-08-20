"use client";

// PW MAX WATCH FINAL V4
// HLS is resolved first. A real live HLS stream never calls /api/proxy-mpd.
// DASH/MPD is entered only after HLS is unavailable (or forceDash=1).
// Recorded attachments use the existing /api/schedule-details endpoint.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

declare global {
  interface Window {
    Hls?: any;
    shaka?: any;
  }
}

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

type QualityOption = {
  key: string;
  label: string;
  height: number;
  hlsLevel?: number;
  shakaTrackId?: number;
  bandwidth?: number;
};

type AttachmentItem = {
  id?: string;
  kind?: string;
  title?: string;
  url?: string;
  testId?: string;
  dppId?: string;
  exerciseId?: string;
  wrapperId?: string;
  idSource?: string;
};

const HLS_JS = "https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js";
const SHAKA_JS = "https://cdn.jsdelivr.net/npm/shaka-player@5.1.6/dist/shaka-player.compiled.min.js";

function text(v: unknown) {
  return String(v ?? "").trim();
}

function isHttp(v: unknown) {
  return /^https?:\/\//i.test(text(v));
}

function firstUrl(values: unknown[]) {
  for (const value of values) if (isHttp(value)) return text(value);
  return "";
}

function isM3u8(v: string) {
  return /\.m3u8(?:[?#]|$)/i.test(v) || v.toLowerCase().includes(".m3u8");
}

function isMpd(v: string) {
  return /\.mpd(?:[?#]|$)/i.test(v) || v.toLowerCase().includes(".mpd");
}

function pad2(n: number) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function loadScript(src: string, ready: () => boolean) {
  return new Promise<void>((resolve, reject) => {
    if (ready()) return resolve();
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Unable to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Unable to load ${src}`));
    document.head.appendChild(script);
  });
}

function strictLicenseUrl(payload: SignedPayload, masterUrl: string, queryLicenseUrl: string) {
  const candidates = [
    queryLicenseUrl,
    payload?.data?.data?.licenseUrl,
    payload?.data?.data?.drmLicenseUrl,
    payload?.data?.data?.widevineLicenseUrl,
    payload?.data?.licenseUrl,
    payload?.licenseUrl,
  ];
  for (const raw of candidates) {
    const value = text(raw);
    if (!isHttp(value) || value === masterUrl || isMpd(value)) continue;
    return value;
  }
  return "";
}

function WatchInner() {
  const router = useRouter();
  const search = useSearchParams();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<any>(null);
  const shakaRef = useRef<any>(null);
  const mountedRef = useRef(true);

  const params = useMemo(() => {
    const batchId = text(search.get("batchId")) || text(search.get("BatchId"));
    const parentId = text(search.get("parentId")) || text(search.get("ParentId")) || batchId;
    const childId =
      text(search.get("childId")) ||
      text(search.get("ChildId")) ||
      text(search.get("scheduleId")) ||
      text(search.get("ScheduleId"));
    const subjectId = text(search.get("subjectId")) || text(search.get("SubjectId"));
    const sourceType =
      text(search.get("sourceType")) ||
      text(search.get("urlType")) ||
      text(search.get("Type")) ||
      text(search.get("type")) ||
      text(search.get("videoType")) ||
      text(search.get("lectureType"));
    const liveFlag = text(search.get("isLive") || search.get("live"));
    const title = text(search.get("title")) || "PW MAX Class";
    const startTime = text(search.get("startTime"));
    const date = text(search.get("date")) || (startTime ? startTime.slice(0, 10) : "");
    const subjectSlug = text(search.get("subjectSlug"));
    const scheduleSlug = text(search.get("scheduleSlug") || search.get("slug"));
    const subjectPath = text(search.get("subjectPath"));
    const queryLicenseUrl = text(search.get("licenseUrl"));
    const forceDash = /^(1|true|yes)$/i.test(text(search.get("forceDash")));
    return { batchId, parentId, childId, subjectId, sourceType, liveFlag, title, startTime, date, subjectSlug, scheduleSlug, subjectPath, queryLicenseUrl, forceDash };
  }, [search]);

  const sourceHint = useMemo(
    () => `${params.sourceType} ${params.liveFlag}`.toLowerCase(),
    [params.sourceType, params.liveFlag]
  );
  const explicitlyLive = /awsvideo|\blive\b|hls|true|^1$/.test(sourceHint);
  // Do not trust Type=penpencilvdo as a recorded-only signal: some study-page
  // watch links use that value for both currently-live and recorded classes.
  const forceDash = params.forceDash;

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Preparing class…");
  const [error, setError] = useState("");
  const [streamType, setStreamType] = useState<"HLS" | "DASH" | "">("");
  const [isLive, setIsLive] = useState(explicitlyLive);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [rate, setRate] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekStart, setSeekStart] = useState(0);
  const [seekEnd, setSeekEnd] = useState(0);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [qualityKey, setQualityKey] = useState("auto");
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [drmDetected, setDrmDetected] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [attachmentsError, setAttachmentsError] = useState("");

  const destroyPlayers = useCallback(async () => {
    try { hlsRef.current?.destroy?.(); } catch {}
    hlsRef.current = null;
    const shaka = shakaRef.current;
    shakaRef.current = null;
    if (shaka) {
      try { await shaka.destroy?.(); } catch {}
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void destroyPlayers();
    };
  }, [destroyPlayers]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const updateTimeline = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0);
    if (Number.isFinite(video.duration) && video.duration > 0) setDuration(video.duration);
    try {
      if (video.seekable?.length) {
        const i = video.seekable.length - 1;
        setSeekStart(video.seekable.start(i));
        setSeekEnd(video.seekable.end(i));
      }
    } catch {}
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onVolume = () => { setVolume(video.volume); setMuted(video.muted); };
    const onTime = () => updateTimeline();
    const onRate = () => setRate(video.playbackRate || 1);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("progress", onTime);
    video.addEventListener("loadedmetadata", onTime);
    video.addEventListener("durationchange", onTime);
    video.addEventListener("ratechange", onRate);
    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("progress", onTime);
      video.removeEventListener("loadedmetadata", onTime);
      video.removeEventListener("durationchange", onTime);
      video.removeEventListener("ratechange", onRate);
    };
  }, [updateTimeline]);

  const resolveSigned = useCallback(async (container: "HLS" | "DASH") => {
    const qs = new URLSearchParams({
      type: "BATCHES",
      videoContainerType: container,
      reqType: "query",
      childId: params.childId,
      parentId: params.parentId,
      clientVersion: "201",
      _: String(Date.now()),
    });
    const res = await fetch(`/api/pw-signed-video-url?${qs.toString()}`, {
      cache: "no-store",
      credentials: "same-origin",
    });
    const payload = (await res.json().catch(() => ({}))) as SignedPayload;
    if (!res.ok || payload?.success === false) {
      throw new Error(text(payload?.message || payload?.error) || `${container} stream unavailable`);
    }

    const url = container === "HLS"
      ? firstUrl([
          payload?.hlsUrl,
          payload?.masterUrl,
          payload?.videoUrl,
          payload?.signedUrl,
          payload?.data?.data?.hlsUrl,
          payload?.data?.data?.url,
          payload?.data?.url,
        ])
      : firstUrl([
          payload?.mpdUrl,
          payload?.dashUrl,
          payload?.masterUrl,
          payload?.videoUrl,
          payload?.signedUrl,
          payload?.data?.data?.url,
          payload?.data?.url,
        ]);

    if (!url) throw new Error(`${container} URL missing`);
    return { url, payload };
  }, [params.childId, params.parentId]);

  const syncHlsQualities = useCallback((hls: any) => {
    const raw = Array.isArray(hls?.levels) ? hls.levels : [];
    const seen = new Set<number>();
    const rows: QualityOption[] = [];
    raw.forEach((level: any, index: number) => {
      const height = Number(level?.height || 0);
      if (!height || seen.has(height)) return;
      seen.add(height);
      rows.push({ key: `hls-${index}`, label: `${height}p`, height, hlsLevel: index, bandwidth: Number(level?.bitrate || 0) });
    });
    rows.sort((a, b) => b.height - a.height);
    setQualities(rows);
    setQualityKey("auto");
  }, []);

  const attachHls = useCallback(async (url: string) => {
    const video = videoRef.current;
    if (!video) throw new Error("Video element not ready");

    // IMPORTANT: this branch never calls /api/proxy-mpd.
    setStreamType("HLS");
    setDrmDetected(false);
    setError("");
    setStatus("Starting live stream…");

    await loadScript(HLS_JS, () => Boolean(window.Hls));
    const Hls = window.Hls;

    if (Hls?.isSupported?.()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 7200,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 10,
      });
      hlsRef.current = hls;
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(url));
      hls.on(Hls.Events.MANIFEST_PARSED, async () => {
        syncHlsQualities(hls);
        if (!mountedRef.current) return;
        setStatus("Ready");
        setLoading(false);
        try { await video.play(); } catch {}
      });
      hls.on(Hls.Events.LEVEL_LOADED, (_event: any, data: any) => {
        const manifestSaysLive = Boolean(data?.details?.live);
        setIsLive(manifestSaysLive || explicitlyLive);
        window.setTimeout(updateTimeline, 0);
      });
      hls.on(Hls.Events.ERROR, (_event: any, data: any) => {
        if (!data?.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          try { hls.startLoad(); return; } catch {}
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          try { hls.recoverMediaError(); return; } catch {}
        }
        setStatus("Unable to play");
        setError(`HLS playback failed: ${text(data?.details) || "network/media error"}`);
        setLoading(false);
      });
      return;
    }

    const nativeHls = Boolean(
      video.canPlayType("application/vnd.apple.mpegurl") ||
      video.canPlayType("application/x-mpegURL")
    );
    if (!nativeHls) throw new Error("HLS is not supported in this browser");
    video.src = url;
    video.addEventListener("loadedmetadata", async () => {
      setIsLive(explicitlyLive || !Number.isFinite(video.duration) || video.duration === Infinity);
      setStatus("Ready");
      setLoading(false);
      try { await video.play(); } catch {}
    }, { once: true });
  }, [explicitlyLive, syncHlsQualities, updateTimeline]);

  const syncShakaQualities = useCallback((player: any) => {
    try {
      const tracks = (player.getVariantTracks?.() || [])
        .filter((t: any) => Number(t?.height || 0) > 0)
        .sort((a: any, b: any) => Number(b.height || 0) - Number(a.height || 0));
      const seen = new Set<number>();
      const rows: QualityOption[] = [];
      for (const track of tracks) {
        const height = Number(track.height || 0);
        if (!height || seen.has(height)) continue;
        seen.add(height);
        rows.push({
          key: `dash-${track.id}`,
          label: `${height}p`,
          height,
          shakaTrackId: Number(track.id),
          bandwidth: Number(track.bandwidth || 0),
        });
      }
      setQualities(rows);
      setQualityKey("auto");
    } catch { setQualities([]); }
  }, []);

  const attachDash = useCallback(async (url: string, payload: SignedPayload) => {
    const video = videoRef.current;
    if (!video) throw new Error("Video element not ready");

    setStreamType("DASH");
    setIsLive(false);
    setStatus("Checking recorded stream…");

    // MPD inspection is recorded-only. Live/HLS never enters this block.
    let protectedDash = false;
    try {
      const mpdRes = await fetch(`/api/proxy-mpd?url=${encodeURIComponent(url)}&_=${Date.now()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (mpdRes.ok) {
        const mpdText = await mpdRes.text();
        if (/<MPD[\s>]/i.test(mpdText)) {
          protectedDash =
            /<ContentProtection[\s>]/i.test(mpdText) ||
            /cenc:default_KID\s*=/i.test(mpdText) ||
            /<cenc:pssh[\s>]/i.test(mpdText);
        }
      }
    } catch {}
    setDrmDetected(protectedDash);

    const licenseUrl = strictLicenseUrl(payload, url, params.queryLicenseUrl);
    if (protectedDash && !licenseUrl) {
      throw new Error("Recorded DASH stream is protected and needs its authorized DRM license URL.");
    }

    await loadScript(SHAKA_JS, () => Boolean(window.shaka?.Player));
    const shaka = window.shaka;
    shaka.polyfill.installAll();
    if (!shaka.Player.isBrowserSupported()) throw new Error("This browser does not support recorded playback");

    const player = new shaka.Player();
    await player.attach(video);
    shakaRef.current = player;
    player.configure({ abr: { enabled: true }, streaming: { bufferingGoal: 30, rebufferingGoal: 2 } });

    if (licenseUrl) {
      player.configure({ drm: { servers: { "com.widevine.alpha": licenseUrl } } });
    }

    // Preserve already-issued CDN signature parameters on same-host media requests.
    try {
      const master = new URL(url);
      const signedKeys = ["Policy", "Signature", "Key-Pair-Id"];
      player.getNetworkingEngine?.()?.registerRequestFilter((type: any, request: any) => {
        try {
          if (type === shaka.net.NetworkingEngine.RequestType.LICENSE || !Array.isArray(request?.uris)) return;
          request.uris = request.uris.map((raw: string) => {
            const u = new URL(raw, url);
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

    player.addEventListener("trackschanged", () => syncShakaQualities(player));
    player.addEventListener("adaptation", () => syncShakaQualities(player));
    player.addEventListener("error", (event: any) => {
      const code = event?.detail?.code ? ` (${event.detail.code})` : "";
      setError(`Recorded player error${code}`);
    });

    await player.load(url);
    syncShakaQualities(player);
    setStatus("Ready");
    setLoading(false);
    try { await video.play(); } catch {}
  }, [params.queryLicenseUrl, syncShakaQualities]);

  const loadVideo = useCallback(async () => {
    if (!params.parentId || !params.childId) {
      setError("Missing batch/parent ID or class/child ID.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setStatus("Resolving stream…");
    setError("");
    setDrmDetected(false);
    setQualities([]);
    setQualityKey("auto");
    setMenuOpen(false);
    setSettingsOpen(false);
    await destroyPlayers();

    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {}
    }

    // HLS-FIRST rule:
    // - Live classes resolve to m3u8 and therefore NEVER enter the MPD branch.
    // - HLS VOD is also valid recorded playback; Hls.js tells us live=false.
    // - DASH is attempted only when HLS resolution does not yield a real m3u8.
    // - forceDash=1 is an explicit diagnostic/recorded override.
    if (!forceDash) {
      try {
        const hls = await resolveSigned("HLS");
        if (isM3u8(hls.url)) {
          await attachHls(hls.url);
          return;
        }
      } catch (hlsError: any) {
        // A URL explicitly marked live must never fall through to MPD.
        if (explicitlyLive) {
          setStatus("Unable to play");
          setError(text(hlsError?.message || hlsError) || "Live HLS video unavailable");
          setLoading(false);
          return;
        }
      }
    }

    // Recorded fallback: DASH/MPD. This is the ONLY path that calls /api/proxy-mpd.
    try {
      const dash = await resolveSigned("DASH");
      if (!isMpd(dash.url)) throw new Error("Recorded DASH URL was not returned");
      await attachDash(dash.url, dash.payload);
    } catch (e: any) {
      setStatus("Unable to play");
      setError(text(e?.message || e) || "Video unavailable");
      setLoading(false);
    }
  }, [params.parentId, params.childId, explicitlyLive, forceDash, destroyPlayers, resolveSigned, attachHls, attachDash]);

  useEffect(() => {
    void loadVideo();
  }, [loadVideo]);

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    try { video.paused ? await video.play() : video.pause(); } catch {}
  };

  const jump = (delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    try {
      let min = 0;
      let max = Number.isFinite(video.duration) ? video.duration : video.currentTime + Math.max(0, delta);
      if (video.seekable?.length) {
        const i = video.seekable.length - 1;
        min = video.seekable.start(i);
        max = video.seekable.end(i);
      }
      video.currentTime = clamp(video.currentTime + delta, min, max);
    } catch {}
  };

  const goLive = () => {
    const video = videoRef.current;
    if (!video?.seekable?.length) return;
    try { video.currentTime = video.seekable.end(video.seekable.length - 1); void video.play(); } catch {}
  };

  const setVolumeValue = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    video.volume = clamp(value, 0, 1);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
  };

  const setPlaybackRate = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.defaultPlaybackRate = value;
    video.playbackRate = value;
    setRate(value);
  };

  const selectQuality = (key: string) => {
    setQualityKey(key);
    if (streamType === "HLS") {
      const hls = hlsRef.current;
      if (!hls) return;
      if (key === "auto") hls.currentLevel = -1;
      else {
        const q = qualities.find((x) => x.key === key);
        if (q?.hlsLevel !== undefined) hls.currentLevel = q.hlsLevel;
      }
      return;
    }
    const player = shakaRef.current;
    if (!player) return;
    if (key === "auto") {
      player.configure({ abr: { enabled: true } });
      return;
    }
    const q = qualities.find((x) => x.key === key);
    const tracks = player.getVariantTracks?.() || [];
    const track = tracks.find((t: any) => Number(t.id) === Number(q?.shakaTrackId));
    if (track) {
      player.configure({ abr: { enabled: false } });
      player.selectVariantTrack(track, true);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await shellRef.current?.requestFullscreen?.();
    } catch {}
  };

  const seekMin = isLive && seekEnd > seekStart ? seekStart : 0;
  const seekMax = isLive && seekEnd > seekStart ? seekEnd : Math.max(duration || currentTime || 1, 1);
  const seekValue = clamp(currentTime, seekMin, seekMax);
  const behindLive = isLive && seekEnd > 0 ? Math.max(0, seekEnd - currentTime) : 0;
  const nearLive = isLive && behindLive <= 4;
  const selectedQuality = qualityKey === "auto"
    ? "Auto"
    : qualities.find((q) => q.key === qualityKey)?.label || "Auto";

  const openChat = () => {
    setMenuOpen(false);
    setToast(`${isLive ? "Live" : "Recorded"} chat endpoint will be connected later.`);
  };

  const openAttachmentItem = (item: AttachmentItem) => {
    const url = text(item?.url);
    if (url && /^https?:\/\//i.test(url)) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }

    const testId = text(item?.testId || item?.exerciseId || item?.dppId);
    const exerciseId = text(item?.exerciseId || item?.testId || item?.dppId || testId);
    if (testId && exerciseId) {
      const qs = new URLSearchParams({
        batchId: params.parentId,
        testId,
        exerciseId,
        batchScheduleId: params.childId,
      });
      if (params.subjectId) qs.set("subjectId", params.subjectId);
      router.push(`/study/tests/${encodeURIComponent(testId)}?${qs.toString()}`, { scroll: false });
      return;
    }

    setToast("Attachment link not available.");
  };

  const openAttachments = async () => {
    setMenuOpen(false);
    setAttachmentsOpen(true);
    setAttachmentsLoading(true);
    setAttachmentsError("");
    setAttachments([]);

    try {
      const qs = new URLSearchParams({
        batchId: params.parentId,
        scheduleId: params.childId,
        childId: params.childId,
        subjectId: params.subjectId || "",
        title: params.title || "",
        date: params.date || new Date().toISOString().slice(0, 10),
        scheduleSlug: params.scheduleSlug || "",
        refresh: "1",
        _ts: String(Date.now()),
      });

      const pathCandidates = [
        params.subjectPath,
        params.subjectSlug,
        params.scheduleSlug,
        params.subjectId,
      ].map(text).filter(Boolean);
      for (const value of Array.from(new Set(pathCandidates))) qs.append("subjectPath", value);

      const res = await fetch(`/api/schedule-details?${qs.toString()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => null);
      const items = Array.isArray(data?.items) ? data.items : [];

      if ((!res.ok || data?.success === false) && !items.length) {
        setAttachmentsError(text(data?.message || data?.detail) || "Attachments could not be loaded.");
      } else if (!items.length) {
        setAttachmentsError(text(data?.message) || "No attachments found for this class.");
      } else {
        setAttachments(items);
      }
    } catch (e: any) {
      setAttachmentsError(text(e?.message || e) || "Attachments could not be loaded.");
    } finally {
      setAttachmentsLoading(false);
    }
  };

  return (
    <main className="page">
      <div ref={shellRef} className="playerShell" id="pwmax-player-shell">
        <video ref={videoRef} className="video" playsInline preload="auto" onDoubleClick={toggleFullscreen} />

        <button className="back" onClick={() => router.back()} aria-label="Back">‹</button>

        <div className="topMenuWrap">
          <button className="dots" onClick={() => { setMenuOpen((v) => !v); setSettingsOpen(false); }} aria-label="More">⋮</button>
          {menuOpen && (
            <div className="topMenu">
              <button onClick={() => window.location.reload()}><span>↻</span> Reload</button>
              <button onClick={openChat}><span>◉</span> {isLive ? "Live Chat" : "Recorded Chat"}</button>
              {!isLive && <button onClick={openAttachments}><span>▤</span> Attachments</button>}
            </div>
          )}
        </div>

        {loading && !error && (
          <div className="overlay"><div className="spinner"/><strong>{status}</strong></div>
        )}
        {error && (
          <div className="overlay errorOverlay">
            <div className="warn">!</div>
            <strong>Video unavailable</strong>
            <span>{error}</span>
            <button onClick={loadVideo}>Retry</button>
          </div>
        )}

        {toast && <div className="toast">{toast}</div>}

        {attachmentsOpen && (
          <div className="attachmentBackdrop" onClick={() => setAttachmentsOpen(false)}>
            <section className="attachmentPanel" onClick={(e) => e.stopPropagation()}>
              <div className="attachmentHead">
                <div>
                  <strong>Attachments</strong>
                  <span>{params.title}</span>
                </div>
                <button onClick={() => setAttachmentsOpen(false)} aria-label="Close attachments">×</button>
              </div>

              <div className="attachmentBody">
                {attachmentsLoading ? (
                  <div className="attachmentEmpty"><div className="miniSpinner"/> Loading resources…</div>
                ) : attachmentsError ? (
                  <div className="attachmentEmpty">{attachmentsError}</div>
                ) : (
                  attachments.map((item, index) => {
                    const kind = text(item.kind || "file");
                    const title = text(item.title) || `Attachment ${index + 1}`;
                    const action = item.url ? "Open PDF" : (item.testId || item.exerciseId || item.dppId) ? "Open Test" : "Open";
                    return (
                      <button className="attachmentItem" key={item.id || `${kind}-${index}`} onClick={() => openAttachmentItem(item)}>
                        <span className="attachmentIcon">{kind.includes("test") ? "✓" : "▤"}</span>
                        <span className="attachmentCopy"><b>{title}</b><small>{kind.replace(/_/g, " ")}</small></span>
                        <em>{action} ›</em>
                      </button>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        )}

        <div className="shade" />
        <div className="controls">
          <div className="timeLineRow">
            <span className="clock">{formatTime(currentTime)}</span>
            <span className="speedPill">{rate}x</span>
            {isLive && <span className={`liveBadge ${nearLive ? "on" : ""}`}>◉ LIVE</span>}
          </div>

          <input
            className="seek"
            type="range"
            min={seekMin}
            max={seekMax}
            step="0.1"
            value={seekValue}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (videoRef.current && Number.isFinite(v)) videoRef.current.currentTime = v;
            }}
            aria-label="Seek"
          />

          <div className="row">
            <button className="icon play" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
            <button className="jump" onClick={() => jump(-10)} aria-label="Back 10 seconds">↶<b>10</b></button>
            <button className="jump" onClick={() => jump(10)} aria-label="Forward 10 seconds">↷<b>10</b></button>
            <button className="icon" onClick={toggleMute} aria-label="Mute">{muted || volume <= 0 ? "🔇" : "🔊"}</button>
            <input className="volume" type="range" min="0" max="1" step="0.01" value={muted ? 0 : volume} onChange={(e) => setVolumeValue(Number(e.target.value))} />

            {isLive && !nearLive && <button className="goLive" onClick={goLive}>Go Live -{formatTime(behindLive)}</button>}

            <div className="grow" />
            <button className="icon chatIcon" onClick={openChat} aria-label={isLive ? "Live chat" : "Recorded chat"}>▢</button>

            <div className="settingsWrap">
              <button className="icon gear" onClick={() => { setSettingsOpen((v) => !v); setMenuOpen(false); }} aria-label="Settings">⚙</button>
              {settingsOpen && (
                <div className="settings">
                  <div className="settingRow">
                    <span>Speed</span>
                    <select value={rate} onChange={(e) => setPlaybackRate(Number(e.target.value))}>
                      {[0.5,0.75,1,1.25,1.5,1.75,2].map((v) => <option key={v} value={v}>{v}x</option>)}
                    </select>
                  </div>
                  <div className="settingRow">
                    <span>Quality</span>
                    <select value={qualityKey} disabled={!qualities.length} onChange={(e) => selectQuality(e.target.value)}>
                      <option value="auto">Auto</option>
                      {qualities.map((q) => <option key={q.key} value={q.key}>{q.label}</option>)}
                    </select>
                  </div>
                </div>
              )}
            </div>

            <button className="icon full" onClick={toggleFullscreen} aria-label="Fullscreen">⛶</button>
          </div>
        </div>

        {!loading && !error && (
          <div className="streamHint">
            {streamType || "VIDEO"}{drmDetected ? " • DRM" : ""}{selectedQuality !== "Auto" ? ` • ${selectedQuality}` : ""}
          </div>
        )}
      </div>

      <style jsx>{`
        :global(*){box-sizing:border-box} :global(html),:global(body){margin:0;background:#000}
        .page{min-height:100vh;background:#000;color:#fff;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:grid;place-items:center}
        .playerShell{position:relative;width:100vw;height:100vh;max-width:1800px;max-height:100vh;background:#000;overflow:hidden;user-select:none}
        .playerShell:fullscreen{width:100vw;height:100vh;max-width:none;max-height:none}
        .video{width:100%;height:100%;display:block;object-fit:contain;background:#000}
        .back{position:absolute;z-index:30;left:18px;top:15px;width:44px;height:44px;border:0;background:transparent;color:white;font-size:46px;font-weight:200;line-height:36px;cursor:pointer;text-shadow:0 2px 8px #000}
        .topMenuWrap{position:absolute;z-index:35;right:18px;top:14px}.dots{width:34px;height:45px;border:0;background:transparent;color:#fff;font-size:34px;line-height:30px;cursor:pointer;text-shadow:0 2px 8px #000}
        .topMenu{position:absolute;right:0;top:48px;min-width:200px;padding:8px;border-radius:8px;background:#20262c;box-shadow:0 12px 42px rgba(0,0,0,.65)}
        .topMenu button{width:100%;display:flex;align-items:center;gap:12px;border:0;background:transparent;color:white;padding:14px 16px;border-radius:7px;text-align:left;font-size:15px;cursor:pointer}.topMenu button:hover{background:#303840}.topMenu button span{font-size:20px}
        .overlay{position:absolute;z-index:25;inset:0;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:12px;background:rgba(0,0,0,.7);text-align:center;padding:28px}.overlay strong{font-size:17px}.overlay span{max-width:650px;color:#d0d4dc;font-size:13px;line-height:1.5}.spinner{width:38px;height:38px;border:3px solid rgba(255,255,255,.18);border-top-color:#7357ff;border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
        .warn{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;border:1px solid #f75c6e;color:#ff6c7d;font-size:26px;font-weight:800}.errorOverlay button{border:0;border-radius:8px;padding:10px 18px;font-weight:700;cursor:pointer}
        .toast{position:absolute;z-index:45;left:50%;top:28px;transform:translateX(-50%);background:rgba(28,32,38,.96);border:1px solid rgba(255,255,255,.13);padding:10px 16px;border-radius:9px;font-size:13px;box-shadow:0 10px 35px rgba(0,0,0,.45)}
        .shade{position:absolute;z-index:10;left:0;right:0;bottom:0;height:180px;background:linear-gradient(transparent,rgba(0,0,0,.94))}
        .controls{position:absolute;z-index:20;left:24px;right:24px;bottom:13px}.timeLineRow{display:flex;align-items:center;gap:10px;margin-bottom:7px;min-height:24px}.clock{font-size:13px;font-variant-numeric:tabular-nums}.speedPill{font-size:11px;background:#fff;color:#111;padding:2px 5px;border-radius:4px;font-weight:700}.liveBadge{margin-left:auto;border:1px solid #ff4b4b;border-radius:5px;padding:5px 8px;font-size:11px;color:#fff}.liveBadge.on{color:#fff;background:rgba(140,0,0,.24)}
        .seek{display:block;width:100%;height:4px;margin:0 0 7px;accent-color:#674cff;cursor:pointer}.row{display:flex;align-items:center;gap:10px;min-height:50px}.icon,.jump{border:0;background:transparent;color:#fff;cursor:pointer;text-shadow:0 2px 8px #000}.icon{width:39px;height:39px;font-size:25px}.play{font-size:29px}.full{font-size:30px}.gear{font-size:29px}.chatIcon{font-size:27px}.jump{position:relative;width:43px;height:42px;font-size:28px}.jump b{position:absolute;left:14px;top:13px;font-size:10px}.volume{width:94px;accent-color:#fff}.grow{flex:1}.goLive{border:1px solid #ff4c4c;background:rgba(70,0,0,.4);color:#fff;border-radius:6px;padding:7px 10px;cursor:pointer}
        .settingsWrap{position:relative}.settings{position:absolute;right:-10px;bottom:52px;width:325px;padding:16px;border-radius:8px;background:#202025;box-shadow:0 15px 45px rgba(0,0,0,.65)}.settingRow{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:8px 0;font-size:16px}.settingRow select{width:130px;border:0;border-radius:8px;background:#303036;color:#fff;padding:11px 12px;outline:none}.settingRow select:disabled{opacity:.55}
        .attachmentBackdrop{position:absolute;z-index:50;inset:0;background:rgba(0,0,0,.5);display:flex;justify-content:flex-end;align-items:stretch}.attachmentPanel{width:min(430px,92vw);height:100%;background:#171b20;border-left:1px solid rgba(255,255,255,.1);box-shadow:-20px 0 55px rgba(0,0,0,.45);display:flex;flex-direction:column}.attachmentHead{min-height:76px;padding:16px 16px 14px;display:flex;align-items:center;gap:12px;border-bottom:1px solid rgba(255,255,255,.09)}.attachmentHead>div{min-width:0;display:grid;gap:4px}.attachmentHead strong{font-size:17px}.attachmentHead span{max-width:330px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#9ca6b3;font-size:12px}.attachmentHead button{margin-left:auto;width:38px;height:38px;border:0;border-radius:9px;background:#262c33;color:#fff;font-size:26px;cursor:pointer}.attachmentBody{padding:12px;overflow:auto;display:grid;align-content:start;gap:9px}.attachmentItem{width:100%;min-height:66px;padding:10px;border:1px solid rgba(255,255,255,.09);border-radius:12px;background:#20262d;color:#fff;display:grid;grid-template-columns:42px minmax(0,1fr) auto;align-items:center;gap:10px;text-align:left;cursor:pointer}.attachmentItem:hover{background:#29313a}.attachmentIcon{width:40px;height:40px;border-radius:10px;background:#303943;display:grid;place-items:center;font-size:20px}.attachmentCopy{min-width:0;display:grid;gap:4px}.attachmentCopy b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.attachmentCopy small{color:#99a4b1;text-transform:capitalize}.attachmentItem em{font-style:normal;color:#cbd2db;font-size:11px}.attachmentEmpty{min-height:150px;display:flex;align-items:center;justify-content:center;gap:10px;text-align:center;color:#aab3be;padding:22px}.miniSpinner{width:20px;height:20px;border:2px solid rgba(255,255,255,.18);border-top-color:#7c67ff;border-radius:50%;animation:spin .8s linear infinite}
        .streamHint{position:absolute;z-index:11;left:24px;top:18px;opacity:0;font-size:10px;pointer-events:none}
        @media(max-width:760px){.controls{left:12px;right:12px;bottom:8px}.volume{display:none}.row{gap:4px}.icon{width:35px}.jump{width:38px}.settings{right:-48px;width:260px}.back{left:8px}.topMenuWrap{right:7px}.liveBadge{padding:4px 6px}.playerShell{height:100dvh}.toast{top:65px;width:max-content;max-width:88vw}}
      `}</style>
    </main>
  );
}

function Fallback() {
  return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",background:"#000",color:"#fff",fontFamily:"system-ui"}}>Loading player…</main>;
}

export default function WatchPage() {
  return <Suspense fallback={<Fallback/>}><WatchInner/></Suspense>;
}
