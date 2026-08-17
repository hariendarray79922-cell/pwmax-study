"use client";

// PW MAX WATCH V2: sticky speed + exact live clock + DVR timeline mapping

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

declare global {
  interface Window {
    Hls?: any;
    dashjs?: any;
  }
}

type WatchContext = {
  childId: string;
  parentId: string;
  sourceType: string;
  startTime: string;
};

type QualityOption = {
  label: string;
  levelIndex: number;
  height: number;
};

const HLS_JS = "https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js";
const DASH_JS = "https://cdn.jsdelivr.net/npm/dashjs@4.7.4/dist/dash.all.min.js";

function pad2(n: number) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function formatClock(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function loadExternalScript(src: string, ready: () => boolean) {
  return new Promise<void>((resolve, reject) => {
    if (ready()) return resolve();

    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

function readWatchContext(): WatchContext {
  const q = new URLSearchParams(window.location.search);
  return {
    childId: q.get("childId") || q.get("ChildId") || q.get("scheduleId") || "",
    parentId: q.get("parentId") || q.get("batchId") || "",
    sourceType: q.get("Type") || q.get("type") || "",
    startTime: q.get("startTime") || "",
  };
}

export default function WatchPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerBoxRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<any>(null);
  const dashRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const speedRef = useRef(1);
  const streamStartMsRef = useRef(0);

  const [ctx, setCtx] = useState<WatchContext>({
    childId: "",
    parentId: "",
    sourceType: "",
    startTime: "",
  });

  const [status, setStatus] = useState("Loading...");
  const [error, setError] = useState("");
  const [streamType, setStreamType] = useState("Checking");
  const [manifestState, setManifestState] = useState("Checking");
  const [protection, setProtection] = useState("Checking");
  const [resolvedUrl, setResolvedUrl] = useState("");

  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekStart, setSeekStart] = useState(0);
  const [seekEnd, setSeekEnd] = useState(0);

  const [isLive, setIsLive] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [streamStartMs, setStreamStartMs] = useState(0);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [qualityIndex, setQualityIndex] = useState(-1);
  const [showQuality, setShowQuality] = useState(false);
  const [showSpeed, setShowSpeed] = useState(false);


  const applyPlaybackSpeed = useCallback((value?: number) => {
    const video = videoRef.current;
    if (!video) return;
    const next = value ?? speedRef.current;
    try {
      video.defaultPlaybackRate = next;
      video.playbackRate = next;
    } catch {}
  }, []);

  const destroyPlayers = useCallback(() => {
    try {
      hlsRef.current?.destroy?.();
    } catch {}
    try {
      dashRef.current?.reset?.();
    } catch {}
    hlsRef.current = null;
    dashRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    setCtx(readWatchContext());
    return () => {
      mountedRef.current = false;
      destroyPlayers();
    };
  }, [destroyPlayers]);

  const updateTimeline = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    const ct = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    setCurrentTime(ct);

    if (Number.isFinite(video.duration) && video.duration > 0) {
      setDuration(video.duration);
    }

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
    const onVolume = () => {
      setVolume(video.volume);
      setMuted(video.muted);
    };
    const onTime = () => updateTimeline();
    const onReady = () => {
      applyPlaybackSpeed();
      updateTimeline();
    };
    const onPlaying = () => applyPlaybackSpeed();
    const onRateChange = () => {
      if (Math.abs(video.playbackRate - speedRef.current) > 0.01) {
        applyPlaybackSpeed();
      }
    };

    video.addEventListener("play", onPlay);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("ratechange", onRateChange);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("progress", onTime);
    video.addEventListener("durationchange", onTime);
    video.addEventListener("loadedmetadata", onReady);
    video.addEventListener("canplay", onReady);

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("ratechange", onRateChange);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("progress", onTime);
      video.removeEventListener("durationchange", onTime);
      video.removeEventListener("loadedmetadata", onReady);
      video.removeEventListener("canplay", onReady);
    };
  }, [updateTimeline, applyPlaybackSpeed]);

  useEffect(() => {
    if (!isLive) return;
    const id = window.setInterval(() => {
      setNowTick(Date.now());
      updateTimeline();
    }, 1000);
    return () => window.clearInterval(id);
  }, [isLive, updateTimeline]);

  const behindLive = useMemo(() => {
    if (!isLive || seekEnd <= 0) return 0;
    return Math.max(0, seekEnd - currentTime);
  }, [isLive, seekEnd, currentTime]);

  const wallLiveElapsed = useMemo(() => {
    if (!isLive) return 0;
    const fallbackStart = ctx.startTime ? new Date(ctx.startTime).getTime() : 0;
    const start = streamStartMs || (Number.isFinite(fallbackStart) ? fallbackStart : 0);
    if (!start || start <= 0) return 0;
    const authoritativeNow = nowTick + serverOffsetMs;
    return Math.max(0, (authoritativeNow - start) / 1000);
  }, [isLive, ctx.startTime, streamStartMs, nowTick, serverOffsetMs]);

  const availableLiveWindow = Math.max(0, seekEnd - seekStart);
  const liveTotal = wallLiveElapsed > 0 ? wallLiveElapsed : availableLiveWindow;
  const liveWindowStart = Math.max(0, liveTotal - availableLiveWindow);
  const livePosition = clamp(liveTotal - behindLive, liveWindowStart, Math.max(liveTotal, liveWindowStart));

  const playerSeekMin = isLive ? liveWindowStart : 0;
  const playerSeekMax = isLive ? Math.max(liveTotal, liveWindowStart + 0.1) : Math.max(duration, 0.1);
  const playerSeekValue = isLive
    ? clamp(livePosition, playerSeekMin, playerSeekMax)
    : clamp(currentTime, playerSeekMin, playerSeekMax);

  const selectedQualityLabel =
    qualityIndex < 0
      ? "Auto"
      : qualities.find((q) => q.levelIndex === qualityIndex)?.label || "Auto";

  const inspectDashManifest = useCallback(async (url: string) => {
    const proxyUrl = `/api/proxy-mpd?url=${encodeURIComponent(url)}&_=${Date.now()}`;
    const res = await fetch(proxyUrl, { cache: "no-store" });
    if (!res.ok) throw new Error(`MPD proxy failed (${res.status})`);
    const text = await res.text();
    if (!text.includes("<MPD")) throw new Error("Invalid DASH manifest");

    setManifestState("Ready");
    const protectedDash =
      /ContentProtection/i.test(text) || /default_KID/i.test(text) || /cenc:pssh/i.test(text);
    setProtection(protectedDash ? "DRM / CENC" : "Clear / not detected");
    return protectedDash;
  }, []);

  const attachHls = useCallback(async (url: string) => {
    const video = videoRef.current;
    if (!video) throw new Error("Video element not ready");

    setStreamType("HLS");
    setManifestState("Ready");
    setProtection("Clear / not detected");
    setError("");

    await loadExternalScript(HLS_JS, () => Boolean(window.Hls));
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

      hls.on(Hls.Events.MANIFEST_PARSED, async (_evt: any, data: any) => {
        const raw = (data?.levels || hls.levels || []) as any[];
        const byHeight = new Map<number, QualityOption>();
        raw.forEach((level, levelIndex) => {
          const height = Number(level?.height || 0);
          if (!height) return;
          const old = byHeight.get(height);
          if (!old) byHeight.set(height, { height, levelIndex, label: `${height}p` });
        });
        setQualities(Array.from(byHeight.values()).sort((a, b) => b.height - a.height));
        setQualityIndex(-1);
        setStatus("Ready");
        applyPlaybackSpeed();
        try {
          await video.play();
          applyPlaybackSpeed();
        } catch {}
      });

      hls.on(Hls.Events.LEVEL_LOADED, (_evt: any, data: any) => {
        const details = data?.details;
        const live = Boolean(details?.live) || /awsvideo|live/i.test(ctx.sourceType);
        setIsLive(live);

        // If EXT-X-PROGRAM-DATE-TIME exists, use it as a fallback wall-clock anchor.
        // URL/API schedule start remains preferred when available.
        if (live && !streamStartMsRef.current) {
          const firstFrag = details?.fragments?.[0];
          const pdt = firstFrag?.programDateTime ? new Date(firstFrag.programDateTime).getTime() : 0;
          const fragStart = Number(firstFrag?.start || 0) * 1000;
          if (Number.isFinite(pdt) && pdt > 0) {
            const inferredStart = Math.max(0, pdt - fragStart);
            streamStartMsRef.current = inferredStart;
            setStreamStartMs(inferredStart);
          }
        }

        applyPlaybackSpeed();
        window.setTimeout(updateTimeline, 0);
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, () => applyPlaybackSpeed());

      hls.on(Hls.Events.ERROR, (_evt: any, data: any) => {
        if (!data?.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          try {
            hls.startLoad();
            return;
          } catch {}
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          try {
            hls.recoverMediaError();
            return;
          } catch {}
        }
        setStatus("Playback error");
        setError(`HLS playback failed: ${data?.details || "unknown error"}`);
      });
      return;
    }

    const nativeHls = Boolean(
      video.canPlayType("application/vnd.apple.mpegurl") ||
        video.canPlayType("application/x-mpegURL")
    );
    if (!nativeHls) throw new Error("HLS is not supported in this browser");

    video.src = url;
    video.addEventListener(
      "loadedmetadata",
      async () => {
        setStatus("Ready");
        setIsLive(!Number.isFinite(video.duration) || video.duration === Infinity);
        try {
          await video.play();
        } catch {}
      },
      { once: true }
    );
  }, [updateTimeline, applyPlaybackSpeed, ctx.sourceType]);

  const attachClearDash = useCallback(async (url: string) => {
    const video = videoRef.current;
    if (!video) throw new Error("Video element not ready");

    await loadExternalScript(DASH_JS, () => Boolean(window.dashjs));
    const dashjs = window.dashjs;
    if (!dashjs?.MediaPlayer) throw new Error("DASH player failed to load");

    const player = dashjs.MediaPlayer().create();
    dashRef.current = player;
    player.initialize(video, url, true);

    player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
      setStatus("Ready");
      setIsLive(false);
      applyPlaybackSpeed();
      try {
        const reps = player.getRepresentationsByType?.("video") || [];
        const q: QualityOption[] = reps
          .map((r: any, i: number) => ({
            levelIndex: i,
            height: Number(r?.height || 0),
            label: r?.height ? `${r.height}p` : `Quality ${i + 1}`,
          }))
          .filter((x: QualityOption) => x.height > 0);
        setQualities(q.sort((a, b) => b.height - a.height));
      } catch {}
    });
  }, [applyPlaybackSpeed]);

  const resolveSignedUrl = useCallback(async (container: "HLS" | "DASH") => {
    const qs = new URLSearchParams({
      type: "BATCHES",
      videoContainerType: container,
      reqType: "query",
      childId: ctx.childId,
      parentId: ctx.parentId,
      clientVersion: "201",
      _: String(Date.now()),
    });

    const res = await fetch(`/api/pw-signed-video-url?${qs.toString()}`, { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(data?.message || data?.error || `Could not resolve ${container} stream`);
    }

    const url =
      data?.masterUrl ||
      data?.videoUrl ||
      data?.signedUrl ||
      data?.data?.data?.url ||
      "";
    if (!url) throw new Error(`${container} URL missing`);

    const upstream = data?.data?.data || {};
    const serverTime = Number(upstream?.serverTime || data?.serverTime || 0);
    const scheduleStartTime =
      upstream?.scheduleInfo?.startTime ||
      data?.scheduleInfo?.startTime ||
      ctx.startTime ||
      "";

    return { url: String(url), serverTime, scheduleStartTime: String(scheduleStartTime || "") };
  }, [ctx.childId, ctx.parentId, ctx.startTime]);

  const loadVideo = useCallback(async () => {
    if (!ctx.childId || !ctx.parentId) return;

    destroyPlayers();
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {}
    }

    setStatus("Resolving stream...");
    setError("");
    setStreamType("Checking");
    setManifestState("Checking");
    setProtection("Checking");
    setQualities([]);
    setQualityIndex(-1);
    setCurrentTime(0);
    setDuration(0);
    setSeekStart(0);
    setSeekEnd(0);
    streamStartMsRef.current = 0;
    setStreamStartMs(0);
    setServerOffsetMs(0);

    const prefersHls = /awsvideo|live/i.test(ctx.sourceType);
    setIsLive(prefersHls);
    const order: Array<"HLS" | "DASH"> = prefersHls ? ["HLS", "DASH"] : ["DASH", "HLS"];

    let lastError: unknown = null;
    for (const requestedContainer of order) {
      try {
        const resolved = await resolveSignedUrl(requestedContainer);
        if (!mountedRef.current) return;
        const url = resolved.url;
        setResolvedUrl(url);

        if (Number.isFinite(resolved.serverTime) && resolved.serverTime > 0) {
          setServerOffsetMs(resolved.serverTime - Date.now());
        }
        if (resolved.scheduleStartTime) {
          const parsedStart = new Date(resolved.scheduleStartTime).getTime();
          if (Number.isFinite(parsedStart) && parsedStart > 0) {
            streamStartMsRef.current = parsedStart;
            setStreamStartMs(parsedStart);
          }
        }

        const base = url.split("?")[0].toLowerCase();
        if (base.endsWith(".m3u8") || base.includes(".m3u8")) {
          await attachHls(url);
          return;
        }

        if (base.endsWith(".mpd") || base.includes(".mpd")) {
          setStreamType("DASH");
          const protectedDash = await inspectDashManifest(url);
          if (protectedDash) {
            setStatus("Protected stream detected");
            setError(
              "Signed URL and master MPD are working. This recorded DASH stream is protected and needs its authorized DRM/license flow before playback."
            );
            return;
          }
          await attachClearDash(url);
          return;
        }

        lastError = new Error(`Unknown stream URL: ${base}`);
      } catch (e) {
        lastError = e;
      }
    }

    setStatus("Failed");
    setError(lastError instanceof Error ? lastError.message : "Could not load video");
  }, [ctx.childId, ctx.parentId, ctx.sourceType, destroyPlayers, resolveSignedUrl, attachHls, inspectDashManifest, attachClearDash]);

  useEffect(() => {
    if (!ctx.childId || !ctx.parentId) return;
    loadVideo();
  }, [ctx.childId, ctx.parentId, loadVideo]);

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video || error) return;
    if (video.paused) {
      try {
        await video.play();
      } catch {}
    } else {
      video.pause();
    }
  };

  const seekTo = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (isLive && video.seekable?.length) {
        const i = video.seekable.length - 1;
        const mediaStart = video.seekable.start(i);
        const mediaEnd = video.seekable.end(i);
        const desiredBehind = Math.max(0, liveTotal - value);
        const mediaTarget = clamp(mediaEnd - desiredBehind, mediaStart, mediaEnd);
        video.currentTime = mediaTarget;
      } else {
        video.currentTime = value;
      }
      updateTimeline();
    } catch {}
  };

  const goLive = () => {
    const video = videoRef.current;
    if (!video || !video.seekable?.length) return;
    try {
      const end = video.seekable.end(video.seekable.length - 1);
      video.currentTime = Math.max(0, end - 0.25);
      video.play().catch(() => {});
      updateTimeline();
    } catch {}
  };

  const setPlaybackSpeed = (value: number) => {
    speedRef.current = value;
    setSpeed(value);
    applyPlaybackSpeed(value);
    // Some HLS/native media pipelines reset playbackRate during a rendition switch.
    // Re-apply after the current event loop and once more shortly after.
    window.setTimeout(() => applyPlaybackSpeed(value), 0);
    window.setTimeout(() => applyPlaybackSpeed(value), 250);
    setShowSpeed(false);
  };

  const setQuality = (levelIndex: number) => {
    setQualityIndex(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    } else if (dashRef.current) {
      try {
        const auto = levelIndex < 0;
        dashRef.current.updateSettings?.({
          streaming: { abr: { autoSwitchBitrate: { video: auto } } },
        });
        if (!auto) dashRef.current.setRepresentationForTypeByIndex?.("video", levelIndex, true);
      } catch {}
    }
    setShowQuality(false);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const setVolumeValue = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = value;
    video.muted = value <= 0;
    setVolume(value);
    setMuted(video.muted);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await playerBoxRef.current?.requestFullscreen?.();
      else await document.exitFullscreen();
    } catch {}
  };

  const timeLeft = isLive ? livePosition : currentTime;
  const timeRight = isLive ? liveTotal : duration;
  const nearLive = isLive && behindLive <= 3;
  const liveStartLabel = useMemo(() => {
    const fallbackStart = ctx.startTime ? new Date(ctx.startTime).getTime() : 0;
    const start = streamStartMs || (Number.isFinite(fallbackStart) ? fallbackStart : 0);
    if (!start) return "--:--";
    try {
      return new Date(start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch {
      return "--:--";
    }
  }, [streamStartMs, ctx.startTime]);

  return (
    <main className="page">
      <header className="topbar">
        <button className="backBtn" onClick={() => history.back()} aria-label="Back">‹</button>
        <div className="headText">
          <div className="brand">P W M A X</div>
          <div className="title">PW MAX Class</div>
        </div>
        <div className="statusPill">
          <span className={status === "Ready" ? "dot green" : error ? "dot red" : "dot amber"} />
          <span>{status}</span>
        </div>
      </header>

      <section className="wrap">
        <div ref={playerBoxRef} className="playerBox">
          <video
            ref={videoRef}
            className="video"
            playsInline
            preload="auto"
            controls={false}
            onClick={togglePlay}
            onDoubleClick={toggleFullscreen}
          />

          {error && (
            <div className="overlay">
              <div className="warn">!</div>
              <div className="overlayTitle">{protection.includes("DRM") ? "Protected video" : "Video unavailable"}</div>
              <div className="overlayText">{error}</div>
              <button className="retry" onClick={loadVideo}>Retry</button>
            </div>
          )}

          {!error && status !== "Ready" && (
            <div className="overlay subtle"><div className="loader" /><div>{status}</div></div>
          )}

          <div className="controlShade" />
          <div className="controls">
            <input
              className="seek"
              type="range"
              min={playerSeekMin}
              max={playerSeekMax}
              step="0.1"
              value={playerSeekValue}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Seek"
            />

            <div className="controlRow">
              <button className="iconButton" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>
                {playing ? "❚❚" : "▶"}
              </button>

              <div className="timeReadout">
                <b>{formatClock(timeLeft)}</b>
                <span>/</span>
                {isLive ? <b>LIVE {formatClock(timeRight)}</b> : <b>{formatClock(timeRight)}</b>}
              </div>

              {isLive && nearLive && (
                <div className="liveNow"><span /> LIVE</div>
              )}

              {isLive && !nearLive && (
                <button className="goLive" onClick={goLive}>
                  <span className="liveDot" /> Go Live <small>-{formatClock(behindLive)}</small>
                </button>
              )}

              <div className="grow" />

              <button className="iconButton" onClick={toggleMute} aria-label="Mute">
                {muted || volume <= 0 ? "🔇" : "🔊"}
              </button>

              <input
                className="volume"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={muted ? 0 : volume}
                onChange={(e) => setVolumeValue(Number(e.target.value))}
                aria-label="Volume"
              />

              <div className="menuWrap">
                <button
                  className="selectButton"
                  onClick={() => {
                    setShowSpeed((v) => !v);
                    setShowQuality(false);
                  }}
                >
                  {speed}x <span>⌄</span>
                </button>
                {showSpeed && (
                  <div className="menu">
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
                      <button key={v} className={speed === v ? "active" : ""} onClick={() => setPlaybackSpeed(v)}>{v}x</button>
                    ))}
                  </div>
                )}
              </div>

              <div className="menuWrap">
                <button
                  className="selectButton qualityBtn"
                  onClick={() => {
                    setShowQuality((v) => !v);
                    setShowSpeed(false);
                  }}
                >
                  {selectedQualityLabel} <span>⌄</span>
                </button>
                {showQuality && (
                  <div className="menu qualityMenu">
                    <button className={qualityIndex < 0 ? "active" : ""} onClick={() => setQuality(-1)}>Auto</button>
                    {qualities.map((q) => (
                      <button key={`${q.height}-${q.levelIndex}`} className={qualityIndex === q.levelIndex ? "active" : ""} onClick={() => setQuality(q.levelIndex)}>{q.label}</button>
                    ))}
                  </div>
                )}
              </div>

              <button className="iconButton full" onClick={toggleFullscreen} aria-label="Fullscreen">⛶</button>
            </div>
          </div>
        </div>

        <div className="cards">
          <div className="card"><span>STREAM</span><strong>{streamType}</strong></div>
          <div className="card"><span>PLAYLIST / MANIFEST</span><strong>{manifestState}</strong></div>
          <div className="card"><span>PROTECTION</span><strong>{protection}</strong></div>
          <div className="card"><span>CLASS ID</span><strong>{ctx.childId || "-"}</strong></div>
        </div>

        {isLive && (
          <div className="liveStats">
            <div><span>LIVE START</span><strong>{liveStartLabel}</strong></div>
            <div><span>LIVE FOR</span><strong>{formatClock(liveTotal)}</strong></div>
            <div><span>REWIND AVAILABLE</span><strong>{formatClock(availableLiveWindow)}</strong></div>
            <div><span>POSITION</span><strong>{nearLive ? "LIVE" : `-${formatClock(behindLive)}`}</strong></div>
          </div>
        )}

        {resolvedUrl && (
          <details className="debug">
            <summary>Stream debug</summary>
            <code>{resolvedUrl.split("?")[0]}</code>
          </details>
        )}
      </section>

      <style jsx>{`
        * { box-sizing: border-box; }
        .page { min-height: 100vh; background: #080b11; color: #fff; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .topbar { height: 84px; padding: 0 20px; display: flex; align-items: center; gap: 14px; border-bottom: 1px solid #20242d; background: #090c12; }
        .backBtn { width: 44px; height: 44px; display: grid; place-items: center; border: 1px solid #f1f1f1; border-radius: 14px; background: #10141b; color: #fff; font-size: 30px; line-height: 1; cursor: pointer; }
        .brand { color: #92a8ff; font-size: 9px; font-weight: 900; letter-spacing: 4px; }
        .title { margin-top: 2px; font-size: 16px; font-weight: 800; }
        .statusPill { margin-left: auto; display: flex; align-items: center; gap: 8px; color: #b8bdc8; font-size: 12px; }
        .dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; }
        .green { background: #20dc83; box-shadow: 0 0 9px #20dc83; }
        .red { background: #ff526b; box-shadow: 0 0 9px #ff526b; }
        .amber { background: #f3ba4e; box-shadow: 0 0 9px #f3ba4e; }
        .wrap { padding: 20px 22px 30px; }
        .playerBox { position: relative; width: 100%; aspect-ratio: 16 / 7; min-height: 430px; overflow: hidden; border: 1px solid #1c222d; border-radius: 15px; background: #000; }
        .video { width: 100%; height: 100%; display: block; object-fit: contain; background: #000; }
        .overlay { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; background: rgba(5, 8, 14, .91); }
        .overlay.subtle { background: rgba(0,0,0,.5); color: #dfe4ee; }
        .warn { width: 40px; height: 40px; display: grid; place-items: center; border: 1px solid #ff4e68; border-radius: 999px; color: #ff4e68; font-size: 22px; font-weight: 900; }
        .overlayTitle { font-size: 16px; font-weight: 900; }
        .overlayText { max-width: 720px; color: #9dafe5; font-size: 13px; line-height: 1.55; }
        .retry { border: 0; border-radius: 8px; padding: 9px 22px; font-weight: 800; cursor: pointer; }
        .loader { width: 30px; height: 30px; border: 3px solid #465066; border-top-color: #fff; border-radius: 50%; animation: spin .8s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .controlShade { position: absolute; left: 0; right: 0; bottom: 0; height: 118px; z-index: 5; background: linear-gradient(transparent, rgba(0,0,0,.84)); pointer-events: none; }
        .controls { position: absolute; left: 16px; right: 16px; bottom: 8px; z-index: 10; }
        .seek { width: 100%; height: 18px; margin: 0; accent-color: #fff; cursor: pointer; }
        .controlRow { min-height: 46px; display: flex; align-items: center; gap: 9px; }
        .iconButton { height: 36px; min-width: 36px; border: 0; border-radius: 8px; background: transparent; color: #fff; font-size: 18px; cursor: pointer; }
        .iconButton:hover { background: rgba(255,255,255,.09); }
        .timeReadout { display: flex; align-items: center; gap: 5px; white-space: nowrap; font-size: 12px; }
        .timeReadout span { color: #7e8490; }
        .liveNow { display: flex; align-items: center; gap: 6px; margin-left: 4px; color: #fff; font-size: 11px; font-weight: 900; }
        .liveNow span, .liveDot { width: 8px; height: 8px; border-radius: 50%; background: #ff3655; box-shadow: 0 0 8px #ff3655; }
        .goLive { display: flex; align-items: center; gap: 6px; border: 1px solid #ff4964; border-radius: 8px; padding: 6px 9px; background: rgba(255,54,85,.13); color: #fff; font-size: 11px; font-weight: 900; cursor: pointer; }
        .goLive small { color: #ff9cac; }
        .grow { flex: 1; }
        .volume { width: 90px; accent-color: #fff; }
        .menuWrap { position: relative; }
        .selectButton { height: 36px; min-width: 68px; padding: 0 10px; border: 1px solid #3a4252; border-radius: 8px; background: #10151e; color: #fff; cursor: pointer; }
        .qualityBtn { min-width: 72px; }
        .menu { position: absolute; right: 0; bottom: 44px; min-width: 110px; padding: 6px; border: 1px solid #343c4b; border-radius: 10px; background: #111722; box-shadow: 0 12px 38px rgba(0,0,0,.55); }
        .menu button { width: 100%; border: 0; border-radius: 7px; padding: 9px 10px; background: transparent; color: #fff; text-align: left; cursor: pointer; }
        .menu button:hover, .menu button.active { background: #293247; }
        .cards { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 10px; margin-top: 13px; }
        .card, .liveStats > div { min-height: 58px; padding: 13px; border: 1px solid #242a35; border-radius: 12px; background: #0c1017; }
        .card span, .liveStats span { display: block; margin-bottom: 5px; color: #7486b9; font-size: 9px; font-weight: 900; letter-spacing: .8px; }
        .card strong { display: block; overflow-wrap: anywhere; font-size: 12px; font-weight: 500; }
        .liveStats { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 10px; margin-top: 10px; }
        .liveStats strong { font-size: 14px; }
        .debug { margin-top: 12px; color: #8992a4; font-size: 11px; }
        .debug code { display: block; margin-top: 8px; padding: 10px; overflow-wrap: anywhere; border-radius: 8px; background: #090d13; }
        @media (max-width: 900px) {
          .wrap { padding: 10px; }
          .playerBox { min-height: 300px; aspect-ratio: 16 / 9; }
          .cards { grid-template-columns: repeat(2, minmax(0,1fr)); }
          .liveStats { grid-template-columns: 1fr; }
        }
        @media (max-width: 620px) {
          .topbar { height: 68px; padding: 0 10px; }
          .backBtn { width: 40px; height: 40px; }
          .statusPill { font-size: 10px; }
          .playerBox { min-height: 235px; }
          .controls { left: 7px; right: 7px; bottom: 5px; }
          .controlRow { gap: 3px; }
          .timeReadout { font-size: 10px; }
          .volume { display: none; }
          .selectButton { min-width: 54px; padding: 0 6px; font-size: 11px; }
          .goLive { padding: 5px 6px; }
          .cards { grid-template-columns: 1fr 1fr; }
        }
      `}</style>
    </main>
  );
}
