"use client";

// PW MAX WATCH PLAYER V49 — stable live DVR scrub + double-tap 10s + PW-style live clock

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
  data?: any;
};

type Quality = {
  id: number;
  height: number;
  bandwidth: number;
  label: string;
  active: boolean;
};

function s(v: unknown) {
  return String(v ?? "").trim();
}

function isHttpUrl(v: unknown) {
  const x = s(v);
  return /^https?:\/\//i.test(x);
}

function firstUrl(values: unknown[]) {
  for (const value of values) {
    if (isHttpUrl(value)) return s(value);
  }
  return "";
}

function strictLicenseUrl(payload: SignedPayload, streamUrl: string, queryLicenseUrl: string) {
  const candidates = [
    queryLicenseUrl,
    payload?.data?.data?.licenseUrl,
    payload?.data?.data?.drmLicenseUrl,
    payload?.data?.data?.widevineLicenseUrl,
    payload?.data?.licenseUrl,
    payload?.licenseUrl,
  ];

  for (const raw of candidates) {
    const value = s(raw);
    if (!isHttpUrl(value)) continue;
    if (value === streamUrl) continue;
    if (/\.(?:mpd|m3u8)(?:[?#]|$)/i.test(value)) continue;
    return value;
  }

  return "";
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

function epochMs(raw: unknown) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? raw * 1000 : raw;
  }

  const text = s(raw);
  if (!text) return 0;

  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const n = Number(text);
    if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
  }

  const value = Date.parse(text);
  return Number.isFinite(value) ? value : 0;
}

function deepStartEpoch(payload: any) {
  const wanted = new Set([
    "starttime",
    "videostarttime",
    "schedulestarttime",
    "schedule_start_time",
    "video_start_time",
    "livestarttime",
    "live_start_time",
  ]);

  const seen = new Set<any>();

  const walk = (node: any, depth: number): number => {
    if (!node || depth > 8) return 0;
    if (typeof node !== "object") return 0;
    if (seen.has(node)) return 0;
    seen.add(node);

    for (const [key, value] of Object.entries(node)) {
      if (wanted.has(String(key).toLowerCase())) {
        const found = epochMs(value);
        if (found > 0) return found;
      }
    }

    for (const value of Object.values(node)) {
      const found = walk(value, depth + 1);
      if (found > 0) return found;
    }

    return 0;
  };

  return walk(payload, 0);
}

function numberValue(...values: unknown[]) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

const SHAKA_CDN =
  "https://cdn.jsdelivr.net/npm/shaka-player@5.1.6/dist/shaka-player.compiled.min.js";

let shakaLoadPromise: Promise<any> | null = null;

function loadShakaFromCdn(): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Player can only load in the browser."));
  }

  const current = (window as any).shaka;
  if (current?.Player) return Promise.resolve(current);
  if (shakaLoadPromise) return shakaLoadPromise;

  shakaLoadPromise = new Promise((resolve, reject) => {
    const done = () => {
      const shaka = (window as any).shaka;
      if (shaka?.Player) resolve(shaka);
      else {
        shakaLoadPromise = null;
        reject(new Error("Video player loaded but is unavailable."));
      }
    };

    const failed = () => {
      shakaLoadPromise = null;
      reject(new Error("Unable to load the video player library."));
    };

    const old = document.querySelector(
      'script[data-pwmax-shaka="1"]'
    ) as HTMLScriptElement | null;

    if (old) {
      if ((window as any).shaka?.Player) {
        done();
        return;
      }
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

  const isLiveRef = useRef(false);
  const rateRef = useRef(1);
  const liveStartEpochRef = useRef(0);
  const serverOffsetRef = useRef(0);
  const scrubbingRef = useRef(false);
  const tapRef = useRef<{ at: number; side: "left" | "center" | "right" } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const seekFlashTimerRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Preparing class…");
  const [error, setError] = useState("");
  const [isDrm, setIsDrm] = useState(false);
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [rate, setRate] = useState(1);

  const [isLive, setIsLive] = useState(false);
  const [seekStart, setSeekStart] = useState(0);
  const [seekEnd, setSeekEnd] = useState(0);
  const [behindLive, setBehindLive] = useState(0);
  const [liveElapsed, setLiveElapsed] = useState(0);
  const [scrubValue, setScrubValue] = useState(0);
  const [seekFlash, setSeekFlash] = useState<"" | "back" | "forward">("");

  const params = useMemo(() => {
    const batchId = s(search.get("batchId"));
    const parentId = s(search.get("parentId")) || batchId;
    const childId =
      s(search.get("childId")) ||
      s(search.get("ChildId")) ||
      s(search.get("scheduleId"));

    const subjectId = s(search.get("subjectId")) || s(search.get("SubjectId"));
    const title = s(search.get("title")) || "PW MAX Class";
    const queryLicenseUrl = s(search.get("licenseUrl"));
    const sourceType = s(search.get("type")) || s(search.get("Type"));
    const startTime = s(search.get("startTime"));
    const liveHint = /awsvideo/i.test(sourceType) || /^live$/i.test(sourceType);

    return {
      batchId,
      parentId,
      childId,
      subjectId,
      title,
      queryLicenseUrl,
      sourceType,
      startTime,
      liveHint,
    };
  }, [search]);

  const destroyPlayer = useCallback(async () => {
    const old = playerRef.current;
    playerRef.current = null;
    if (old) {
      try {
        await old.destroy();
      } catch {}
    }
  }, []);

  const applyRate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    const wanted = rateRef.current;
    try {
      video.defaultPlaybackRate = wanted;
      video.playbackRate = wanted;
      if ("preservesPitch" in video) {
        (video as HTMLVideoElement & { preservesPitch?: boolean }).preservesPitch = true;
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

  const refreshLiveMetrics = useCallback(() => {
    if (!isLiveRef.current) return;

    const player = playerRef.current;
    const video = videoRef.current;
    if (!player || !video) return;

    let rangeStart = 0;
    let rangeEnd = 0;

    try {
      const range = player.seekRange?.();
      const start = Number(range?.start);
      const end = Number(range?.end);

      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        rangeStart = start;
        rangeEnd = end;
        setSeekStart(start);
        setSeekEnd(end);

        const behind = Math.max(0, end - Number(video.currentTime || 0));
        setBehindLive(behind);
      }
    } catch {}

    const startEpoch = liveStartEpochRef.current;

    if (startEpoch > 0) {
      const serverNow = Date.now() + serverOffsetRef.current;
      setLiveElapsed(Math.max(0, (serverNow - startEpoch) / 1000));
    } else if (rangeEnd > rangeStart) {
      // For HLS EVENT playlists Shaka's media timeline normally grows from
      // the event start. Use that as a fallback if schedule startTime is absent.
      setLiveElapsed(Math.max(0, rangeEnd));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      setLoading(true);
      setError("");
      setIsDrm(false);
      setQualities([]);
      setQuality("auto");
      setStatus("Getting video…");
      setCurrentTime(0);
      setDuration(0);
      setSeekStart(0);
      setSeekEnd(0);
      setBehindLive(0);
      setLiveElapsed(0);
      setScrubValue(0);
      setSeekFlash("");
      scrubbingRef.current = false;
      setIsLive(false);
      isLiveRef.current = false;
      liveStartEpochRef.current = 0;
      serverOffsetRef.current = 0;

      if (!params.parentId || !params.childId) {
        setError("Missing parentId/batchId or childId/scheduleId in the watch URL.");
        setLoading(false);
        return;
      }

      const video = videoRef.current;
      if (!video) return;

      try {
        await destroyPlayer();

        const wantedContainer = params.liveHint ? "HLS" : "DASH";
        const qs = new URLSearchParams({
          type: "BATCHES",
          videoContainerType: wantedContainer,
          reqType: "query",
          childId: params.childId,
          parentId: params.parentId,
          clientVersion: "201",
          _: String(Date.now()),
        });

        const signedRes = await fetch(`/api/pw-signed-video-url?${qs.toString()}`, {
          cache: "no-store",
          credentials: "same-origin",
        });

        const payload = (await signedRes.json().catch(() => ({}))) as SignedPayload;

        if (!signedRes.ok || payload?.success === false) {
          throw new Error(
            s(payload?.message || payload?.error) ||
              `Video request failed (${signedRes.status}).`
          );
        }

        const streamUrl = params.liveHint
          ? firstUrl([
              payload?.hlsUrl,
              payload?.videoUrl,
              payload?.signedUrl,
              payload?.masterUrl,
              payload?.data?.data?.url,
              payload?.data?.url,
            ])
          : firstUrl([
              payload?.masterUrl,
              payload?.videoUrl,
              payload?.signedUrl,
              payload?.mpdUrl,
              payload?.dashUrl,
              payload?.data?.data?.url,
              payload?.data?.url,
            ]);

        if (!streamUrl) {
          throw new Error("Video response did not contain a playable stream URL.");
        }

        const serverTimeRaw = numberValue(
          payload?.data?.data?.serverTime,
          payload?.data?.serverTime,
          payload?.data?.data?.scheduleInfo?.serverTime,
          (payload as any)?.serverTime
        );
        const serverTime = epochMs(serverTimeRaw);
        if (serverTime > 0) serverOffsetRef.current = serverTime - Date.now();

        const startEpoch =
          epochMs(params.startTime) ||
          epochMs(payload?.data?.data?.scheduleInfo?.startTime) ||
          epochMs(payload?.data?.scheduleInfo?.startTime) ||
          epochMs((payload as any)?.scheduleInfo?.startTime) ||
          deepStartEpoch(payload);
        liveStartEpochRef.current = startEpoch;

        const licenseUrl = strictLicenseUrl(
          payload,
          streamUrl,
          params.queryLicenseUrl
        );

        setStatus("Starting player…");

        const shaka: any = await loadShakaFromCdn();
        shaka.polyfill.installAll();

        if (!shaka.Player.isBrowserSupported()) {
          throw new Error("This browser does not support the required media playback APIs.");
        }

        const player = new shaka.Player();
        await player.attach(video);
        playerRef.current = player;

        player.configure({
          abr: { enabled: true },
          streaming: {
            bufferingGoal: params.liveHint ? 12 : 30,
            rebufferingGoal: 2,
          },
        });

        if (licenseUrl) {
          player.configure({
            drm: {
              servers: {
                "com.widevine.alpha": licenseUrl,
              },
            },
          });
        }

        // Keep already-issued CloudFront signed query parameters on relative
        // playlist/segment requests from the same CDN host.
        try {
          const master = new URL(streamUrl);
          const signedKeys = ["Policy", "Signature", "Key-Pair-Id"];
          const net = player.getNetworkingEngine?.();

          net?.registerRequestFilter((type: any, request: any) => {
            try {
              if (
                type === shaka.net.NetworkingEngine.RequestType.LICENSE ||
                !Array.isArray(request?.uris)
              ) {
                return;
              }

              request.uris = request.uris.map((raw: string) => {
                const u = new URL(raw, streamUrl);
                if (u.hostname !== master.hostname) return u.toString();

                for (const key of signedKeys) {
                  const value = master.searchParams.get(key);
                  if (value && !u.searchParams.has(key)) {
                    u.searchParams.set(key, value);
                  }
                }
                return u.toString();
              });
            } catch {}
          });
        } catch {}

        player.addEventListener("error", (event: any) => {
          const detail = event?.detail;
          const code = detail?.code ? ` (${detail.code})` : "";
          const drmLike = [6001, 6007, 6012, 6014].includes(Number(detail?.code));
          if (drmLike) setIsDrm(true);
          setError(`Player error${code}.`);
        });

        const refreshTracks = () => {
          syncQualities(player);
          applyRate();
        };
        player.addEventListener("trackschanged", refreshTracks);
        player.addEventListener("adaptation", refreshTracks);

        if (cancelled) {
          await player.destroy();
          return;
        }

        await player.load(streamUrl);

        if (cancelled) {
          await player.destroy();
          return;
        }

        const liveNow = Boolean(params.liveHint || player.isLive?.());
        isLiveRef.current = liveNow;
        setIsLive(liveNow);

        if (liveNow) {
          try {
            const range = player.seekRange?.();
            const start = Number(range?.start || 0);
            const end = Number(range?.end || 0);
            if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
              setSeekStart(start);
              setSeekEnd(end);
              // Open a live class at the current live edge. The user can drag
              // the same timeline backwards through all DVR history retained
              // by the HLS EVENT playlist.
              video.currentTime = Math.max(start, end - 0.5);
              setCurrentTime(video.currentTime);
            }
          } catch {}
        } else {
          // Every recorded class opens from the beginning.
          try {
            video.currentTime = 0;
          } catch {}
        }

        syncQualities(player);
        applyRate();
        refreshLiveMetrics();
        setStatus(liveNow ? "LIVE" : "Ready");
        setLoading(false);

        try {
          await video.play();
          applyRate();
        } catch {
          // Browser autoplay policy can still require a user gesture.
        }
      } catch (e: any) {
        if (cancelled) return;
        setError(s(e?.message || e) || "Unable to start video.");
        setStatus("Unable to play");
        setLoading(false);
      }
    }

    void boot();

    return () => {
      cancelled = true;
      void destroyPlayer();
    };
  }, [
    params.parentId,
    params.childId,
    params.queryLicenseUrl,
    params.liveHint,
    params.startTime,
    destroyPlayer,
    syncQualities,
    applyRate,
    refreshLiveMetrics,
  ]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onPlay = () => {
      setPlaying(true);
      applyRate();
    };
    const onPause = () => setPlaying(false);
    const onTime = () => {
      if (!scrubbingRef.current) {
        setCurrentTime(video.currentTime || 0);
      }
      if (isLiveRef.current) refreshLiveMetrics();
    };
    const onDuration = () => {
      const d = Number(video.duration);
      setDuration(Number.isFinite(d) ? Math.max(0, d) : 0);
    };
    const onVolume = () => setVolume(video.volume);
    const onRate = () => setRate(video.playbackRate || rateRef.current || 1);
    const keepRate = () => applyRate();

    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("durationchange", onDuration);
    video.addEventListener("loadedmetadata", onDuration);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("ratechange", onRate);
    video.addEventListener("canplay", keepRate);
    video.addEventListener("playing", keepRate);
    video.addEventListener("seeked", keepRate);

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("durationchange", onDuration);
      video.removeEventListener("loadedmetadata", onDuration);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("ratechange", onRate);
      video.removeEventListener("canplay", keepRate);
      video.removeEventListener("playing", keepRate);
      video.removeEventListener("seeked", keepRate);
    };
  }, [applyRate, refreshLiveMetrics]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (isLiveRef.current) refreshLiveMetrics();

      const video = videoRef.current;
      if (video && !video.paused && Math.abs(video.playbackRate - rateRef.current) > 0.02) {
        applyRate();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [applyRate, refreshLiveMetrics]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
    };
  }, []);

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (video.paused) {
        await video.play();
        applyRate();
      } else {
        video.pause();
      }
    } catch {}
  };

  const chooseQuality = (value: string) => {
    const player = playerRef.current;
    if (!player) return;

    setQuality(value);

    if (value === "auto") {
      player.configure({ abr: { enabled: true } });
      applyRate();
      return;
    }

    const height = Number(value);
    const tracks = (player.getVariantTracks?.() || []).filter(
      (t: any) => Number(t?.height || 0) === height
    );
    if (!tracks.length) return;

    tracks.sort((a: any, b: any) => Number(b.bandwidth || 0) - Number(a.bandwidth || 0));
    player.configure({ abr: { enabled: false } });
    player.selectVariantTrack(tracks[0], true);
    syncQualities(player);
    applyRate();
  };

  const liveLogicalBounds = () => {
    const elapsed = Math.max(0, liveElapsed);
    const windowSize = Math.max(0, seekEnd - seekStart);
    const min = Math.max(0, elapsed - windowSize);
    const max = Math.max(min + 0.1, elapsed || windowSize || 0.1);
    return { min, max };
  };

  const mediaToLiveLogical = (mediaTime: number) => {
    if (!isLiveRef.current) return mediaTime;
    const behind = Math.max(0, seekEnd - mediaTime);
    return Math.max(0, liveElapsed - behind);
  };

  const liveLogicalToMedia = (logicalTime: number) => {
    const { min, max } = liveLogicalBounds();
    const wanted = Math.max(min, Math.min(max, logicalTime));
    const behind = Math.max(0, liveElapsed - wanted);
    return Math.max(seekStart, Math.min(seekEnd, seekEnd - behind));
  };

  const commitSeek = (logicalOrMedia: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(logicalOrMedia)) return;

    let mediaTime = logicalOrMedia;

    if (isLiveRef.current) {
      mediaTime = liveLogicalToMedia(logicalOrMedia);
    } else {
      mediaTime = Math.max(0, Math.min(Math.max(duration, 0), logicalOrMedia));
    }

    try {
      video.currentTime = mediaTime;
    } catch {}

    setCurrentTime(mediaTime);
    scrubbingRef.current = false;
    if (isLiveRef.current) refreshLiveMetrics();
  };

  const beginScrub = () => {
    scrubbingRef.current = true;
  };

  const updateScrub = (value: number) => {
    scrubbingRef.current = true;
    setScrubValue(value);
  };

  const finishScrub = (value: number) => {
    setScrubValue(value);
    commitSeek(value);
  };

  const flashSeekBy = (seconds: number) => {
    setSeekFlash(seconds < 0 ? "back" : "forward");

    if (seekFlashTimerRef.current) {
      window.clearTimeout(seekFlashTimerRef.current);
    }

    seekFlashTimerRef.current = window.setTimeout(() => {
      setSeekFlash("");
      seekFlashTimerRef.current = null;
    }, 650);
  };

  const skipBy = (seconds: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(seconds)) return;

    if (isLiveRef.current) {
      const target = Math.max(seekStart, Math.min(seekEnd, video.currentTime + seconds));
      try {
        video.currentTime = target;
      } catch {}
      setCurrentTime(target);
      refreshLiveMetrics();
    } else {
      const target = Math.max(0, Math.min(Math.max(duration, 0), video.currentTime + seconds));
      try {
        video.currentTime = target;
      } catch {}
      setCurrentTime(target);
    }

    flashSeekBy(seconds);
  };

  const goLive = async () => {
    const video = videoRef.current;
    const player = playerRef.current;
    if (!video || !player) return;

    try {
      const range = player.seekRange?.();
      const start = Number(range?.start || 0);
      const end = Number(range?.end || 0);
      if (Number.isFinite(end) && end > start) {
        video.currentTime = Math.max(start, end - 0.35);
        setCurrentTime(video.currentTime);
        await video.play().catch(() => {});
        applyRate();
        refreshLiveMetrics();
      }
    } catch {}
  };

  const handleTapSurface = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;

    const ratio = (event.clientX - rect.left) / rect.width;
    const side: "left" | "center" | "right" =
      ratio < 0.38 ? "left" : ratio > 0.62 ? "right" : "center";

    const now = Date.now();
    const previous = tapRef.current;
    const isDouble =
      previous &&
      previous.side === side &&
      now - previous.at <= 330;

    if (isDouble) {
      tapRef.current = null;
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }

      if (side === "left") skipBy(-10);
      else if (side === "right") skipBy(10);
      else void togglePlay();

      return;
    }

    tapRef.current = { at: now, side };

    if (singleTapTimerRef.current) {
      window.clearTimeout(singleTapTimerRef.current);
    }

    singleTapTimerRef.current = window.setTimeout(() => {
      tapRef.current = null;
      singleTapTimerRef.current = null;
      void togglePlay();
    }, 335);
  };

  const changeVolume = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, value));
  };

  const changeRate = (value: number) => {
    const video = videoRef.current;
    const safe = Math.max(0.5, Math.min(2, value));
    rateRef.current = safe;
    setRate(safe);
    if (!video) return;
    applyRate();
  };

  const fullscreen = async () => {
    const box = document.getElementById("pwmax-player-shell");
    if (!box) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await box.requestFullscreen();
    } catch {}
  };

  const liveWindow = Math.max(0, seekEnd - seekStart);
  const liveSeekMin = Math.max(0, liveElapsed - liveWindow);
  const liveSeekMax = Math.max(liveSeekMin + 0.1, liveElapsed || liveWindow || 0.1);
  const livePosition = Math.max(liveSeekMin, Math.min(liveSeekMax, mediaToLiveLogical(currentTime)));
  const seekMin = isLive ? liveSeekMin : 0;
  const seekMax = isLive ? liveSeekMax : Math.max(duration, 0.1);
  const naturalSeekValue = isLive ? livePosition : Math.max(0, Math.min(seekMax, currentTime || 0));
  const seekValue = scrubbingRef.current ? Math.max(seekMin, Math.min(seekMax, scrubValue)) : naturalSeekValue;
  const displayedTime = scrubbingRef.current ? seekValue : (isLive ? livePosition : currentTime);
  const displayedBehindLive = isLive
    ? Math.max(0, liveElapsed - displayedTime)
    : 0;

  return (
    <main className="watch-page">
      <header className="topbar">
        <button className="back" onClick={() => router.back()} aria-label="Go back">
          ‹
        </button>

        <div className="heading">
          <div className="brand">PW MAX</div>
          <h1>{params.title}</h1>
        </div>

        <div className="top-status">
          <span className={`dot ${error ? "bad" : loading ? "wait" : "good"}`} />
          {status}
        </div>
      </header>

      <section className="stage">
        <div id="pwmax-player-shell" className="player-shell">
          <video
            ref={videoRef}
            className="video"
            playsInline
            autoPlay
            preload="auto"
          />

          <div
            className="tap-surface"
            onClick={handleTapSurface}
            aria-label="Video tap area"
          >
            {seekFlash === "back" ? (
              <div className="seek-flash left">↶<strong>10</strong></div>
            ) : null}
            {seekFlash === "forward" ? (
              <div className="seek-flash right"><strong>10</strong>↷</div>
            ) : null}
          </div>

          {loading ? (
            <div className="center-layer">
              <div className="spinner" />
              <strong>{status}</strong>
              <span>Video is being prepared.</span>
            </div>
          ) : null}

          {!loading && error ? (
            <div className="center-layer error-layer">
              <div className="error-icon">!</div>
              <strong>{isDrm ? "Protected video" : "Video unavailable"}</strong>
              <span>{error}</span>
              <button onClick={() => window.location.reload()}>Retry</button>
            </div>
          ) : null}

          <div className="control-wrap">
            <input
              className="seek"
              type="range"
              min={seekMin}
              max={seekMax}
              step="0.1"
              value={seekValue}
              onPointerDown={beginScrub}
              onInput={(e) => updateScrub(Number((e.currentTarget as HTMLInputElement).value))}
              onChange={(e) => updateScrub(Number(e.target.value))}
              onPointerUp={(e) => finishScrub(Number((e.currentTarget as HTMLInputElement).value))}
              onKeyUp={(e) => finishScrub(Number((e.currentTarget as HTMLInputElement).value))}
              onBlur={(e) => {
                if (scrubbingRef.current) finishScrub(Number((e.currentTarget as HTMLInputElement).value));
              }}
              aria-label={isLive ? "Live rewind" : "Seek"}
            />

            <div className="controls">
              <button onClick={togglePlay} className="icon-btn">
                {playing ? "❚❚" : "▶"}
              </button>

              <span className="time">
                {isLive ? (
                  <>
                    {formatTime(displayedTime)} / --:--
                  </>
                ) : (
                  <>
                    {formatTime(displayedTime)} / {formatTime(duration)}
                  </>
                )}
              </span>

              {isLive ? (
                displayedBehindLive > 3 ? (
                  <button className="go-live" onClick={goLive} title="Jump to current live point">
                    LIVE&nbsp; -{formatTime(displayedBehindLive)} · Go Live
                  </button>
                ) : (
                  <span className="live-badge"><i />LIVE</span>
                )
              ) : null}

              <div className="grow" />

              <span className="volume-icon">🔊</span>
              <input
                className="volume"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => changeVolume(Number(e.target.value))}
                aria-label="Volume"
              />

              <select
                value={rate}
                onChange={(e) => changeRate(Number(e.target.value))}
                aria-label="Playback speed"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((x) => (
                  <option key={x} value={x}>
                    {x}x
                  </option>
                ))}
              </select>

              <select
                value={quality}
                onChange={(e) => chooseQuality(e.target.value)}
                aria-label="Video quality"
                disabled={!qualities.length}
              >
                <option value="auto">Auto</option>
                {qualities.map((q) => (
                  <option key={q.height} value={q.height}>
                    {q.label}
                  </option>
                ))}
              </select>

              <button onClick={fullscreen} className="icon-btn" aria-label="Fullscreen">
                ⛶
              </button>
            </div>
          </div>
        </div>
      </section>

      <style jsx>{`
        :global(*) { box-sizing: border-box; }
        :global(html), :global(body) { margin: 0; background: #080a0f; }
        .watch-page { min-height: 100vh; background: radial-gradient(circle at 50% -20%, rgba(66,85,150,.22), transparent 38%), #080a0f; color: #fff; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .topbar { height: 72px; display: flex; align-items: center; gap: 14px; padding: 0 22px; border-bottom: 1px solid rgba(255,255,255,.08); background: rgba(8,10,15,.92); backdrop-filter: blur(16px); position: sticky; top: 0; z-index: 20; }
        .back { width: 42px; height: 42px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.06); color: #fff; border-radius: 12px; font-size: 31px; line-height: 30px; cursor: pointer; }
        .heading { min-width: 0; }
        .brand { font-size: 10px; letter-spacing: .18em; font-weight: 800; color: #8ea4ff; margin-bottom: 2px; }
        h1 { margin: 0; font-size: 15px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 720px; }
        .top-status { margin-left: auto; display: flex; align-items: center; gap: 8px; font-size: 12px; color: #aeb5c6; white-space: nowrap; }
        .dot { width: 8px; height: 8px; border-radius: 999px; background: #6f7a94; }
        .dot.good { background: #2ed384; box-shadow: 0 0 13px rgba(46,211,132,.55); }
        .dot.wait { background: #f4bd4f; }
        .dot.bad { background: #ff6378; }
        .stage { width: min(1500px, 100%); margin: 0 auto; padding: 22px; }
        .player-shell { position: relative; width: 100%; aspect-ratio: 16/9; max-height: calc(100vh - 118px); background: #000; border-radius: 16px; overflow: hidden; box-shadow: 0 22px 70px rgba(0,0,0,.4); border: 1px solid rgba(255,255,255,.08); }
        .player-shell:fullscreen { border-radius: 0; border: 0; max-height: none; aspect-ratio: auto; width: 100vw; height: 100vh; }
        .video { width: 100%; height: 100%; display: block; object-fit: contain; background: #000; }
        .tap-surface { position: absolute; z-index: 3; inset: 0 0 64px; cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
        .seek-flash { position: absolute; top: 50%; transform: translateY(-50%); width: 86px; height: 86px; border-radius: 999px; display: flex; align-items: center; justify-content: center; gap: 5px; background: rgba(0,0,0,.55); color: #fff; font-size: 22px; pointer-events: none; animation: seekPop .65s ease both; }
        .seek-flash strong { font-size: 17px; }
        .seek-flash.left { left: 12%; }
        .seek-flash.right { right: 12%; }
        @keyframes seekPop { 0% { opacity: 0; transform: translateY(-50%) scale(.72); } 25% { opacity: 1; transform: translateY(-50%) scale(1); } 100% { opacity: 0; transform: translateY(-50%) scale(1.08); } }
        .center-layer { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; padding: 28px; gap: 10px; background: radial-gradient(circle at center, rgba(25,31,48,.72), rgba(0,0,0,.92)); z-index: 4; }
        .center-layer strong { font-size: 17px; }
        .center-layer span { color: #aab1c3; font-size: 13px; max-width: 680px; line-height: 1.5; }
        .spinner { width: 34px; height: 34px; border: 3px solid rgba(255,255,255,.16); border-top-color: #8ea4ff; border-radius: 50%; animation: spin .8s linear infinite; margin-bottom: 5px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .error-icon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,84,108,.14); border: 1px solid rgba(255,99,120,.45); color: #ff7084; font-size: 24px; font-weight: 800; }
        .error-layer button { margin-top: 10px; border: 0; border-radius: 10px; background: #fff; color: #0b0d12; padding: 10px 18px; font-weight: 750; cursor: pointer; }
        .control-wrap { position: absolute; z-index: 5; left: 0; right: 0; bottom: 0; padding: 46px 14px 12px; background: linear-gradient(transparent, rgba(0,0,0,.88)); }
        .seek { width: 100%; height: 18px; margin: -7px 0 0; accent-color: #fff; cursor: pointer; display: block; touch-action: none; }
        .controls { min-height: 42px; display: flex; align-items: center; gap: 10px; margin-top: 3px; }
        .icon-btn { width: 38px; height: 38px; border: 0; background: transparent; color: white; font-size: 18px; cursor: pointer; }
        .time { font-size: 12px; color: #e4e7ee; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .grow { flex: 1; }
        .volume-icon { font-size: 13px; }
        .volume { width: 82px; accent-color: #fff; }
        select { height: 32px; color: #fff; background: rgba(22,24,31,.92); border: 1px solid rgba(255,255,255,.16); border-radius: 8px; padding: 0 8px; outline: none; cursor: pointer; }
        .live-badge { display: inline-flex; align-items: center; gap: 6px; color: #fff; font-size: 11px; font-weight: 800; letter-spacing: .04em; white-space: nowrap; }
        .live-badge i { width: 8px; height: 8px; border-radius: 999px; background: #ff405b; box-shadow: 0 0 9px rgba(255,64,91,.65); }
        .go-live { height: 30px; border-radius: 8px; padding: 0 10px; border: 1px solid rgba(255,64,91,.55); background: rgba(255,64,91,.15); color: #fff; font-size: 11px; font-weight: 750; cursor: pointer; white-space: nowrap; }
        .go-live:hover { background: rgba(255,64,91,.25); }
        @media (max-width: 760px) {
          .topbar { height: 62px; padding: 0 12px; }
          .back { width: 38px; height: 38px; }
          h1 { max-width: 52vw; font-size: 13px; }
          .top-status { font-size: 0; gap: 0; }
          .stage { padding: 0; }
          .player-shell { border-radius: 0; border-left: 0; border-right: 0; max-height: none; }
          .controls { gap: 4px; }
          .time { font-size: 10px; }
          .volume, .volume-icon { display: none; }
          select { max-width: 72px; padding: 0 5px; font-size: 11px; }
          .go-live { max-width: 126px; overflow: hidden; text-overflow: ellipsis; padding: 0 7px; }
        }
        @media (max-width: 480px) {
          .control-wrap { padding-left: 8px; padding-right: 8px; }
          .icon-btn { width: 32px; }
          .controls { gap: 2px; }
          .go-live { font-size: 10px; max-width: 98px; }
          .seek-flash { width: 70px; height: 70px; font-size: 18px; }
          .seek-flash.left { left: 9%; }
          .seek-flash.right { right: 9%; }
        }
      `}</style>
    </main>
  );
}

function WatchFallback() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#080a0f", color: "#fff", fontFamily: "system-ui, sans-serif" }}>
      Loading player…
    </main>
  );
}

export default function WatchPage() {
  return (
    <Suspense fallback={<WatchFallback />}>
      <WatchVideoInner />
    </Suspense>
  );
}
