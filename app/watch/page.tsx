"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { readStudyVpsScheduleAttachments, studySubjectId, vpsBatchMetadata } from "../../lib/study-vps-metadata";
import { StudyEyeIcon, StudyDownloadIcon, viewStudyFile, downloadStudyFile } from "../../components/StudyFileActions";
import { markAssessmentClick } from "../../lib/assessment-launch-intent";
import { flushXpQueue, queueWatchMinute } from "../../lib/pwmax-xp";
import { classifyWatchMedia } from "../../lib/watch-media-routing.mjs";
import { ensureLiveEventStart, inheritCloudFrontAuthParams } from "../../lib/hls-signed-url.mjs";
import { resolverMediaUrl, mediaExpiryMs, msUntilRenewal, canAdoptRenewedMedia, rewriteMediaRequestForRenewal } from "../../lib/playback-authorization-renewal.mjs";
import { youtubeAutoplayEmbedUrl } from "../../lib/youtube-embed.mjs";
import LecturePollPanel, { type LecturePoll, type SavedPollAnswer } from "./LecturePollPanel";
import PwWatchControlIcon from "./PwWatchControlIcon";
import { recordedPollHasAnswer, recordedPollClock } from "./lecture-poll-visibility.mjs";
import { pollViewerScope, pollStorageKey, readPollAnswers, writePollAnswer, writePollIntegerAnswer, writePollNumericalAnswer } from "./lecture-poll-storage.mjs";
import { clampDvrTarget, normalizeDvrWindow, seekTargetFromRatio } from "./live-seek-logic.mjs";

type Quality = { id: number; height: number; bandwidth: number; label: string; active: boolean; };
type Slide = { id: string; url: string; time: number; label: string };
type Attachment = {
  id: string; title: string; kind: "note" | "dpp_pdf" | "dpp_test";
  url?: string; testId?: string; dppId?: string; chapterId?: string;
  batchSubjectId?: string; sourceSubjectId?: string;
  totalQuestions?: number; totalMarks?: number; durationMinutes?: number;
};

function attachmentLabel(item: Attachment) {
  const title = item.title.replace(/\.pdf$/i, "").replace(/\s+/g, " ").trim();
  return title.replace(/\bClass Notes\b|\bDPP PDF\b|\bDPP Quiz\b|\(MCQ Quiz\)/gi, "")
    .replace(/\s*(?:\|\||:)\s*/g, " · ").replace(/\s{2,}/g, " · ").replace(/^[ ·-]+|[ ·-]+$/g, "");
}

function s(v: unknown) { return String(v ?? "").trim(); }
function lowerUrl(v: unknown) { return s(v).toLowerCase(); }

function parseFlexibleTimeMs(value: unknown) {
  const raw = s(value);
  if (!raw) return NaN;
  if (/^\d{10,13}$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n)) return raw.length <= 10 ? n * 1000 : n;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function firstFiniteTimeMs(...values: unknown[]) {
  for (const value of values) {
    const ms = parseFlexibleTimeMs(value);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return NaN;
}

function getRawQueryValue(url: string, key: string) {
  try {
    return new URL(url).searchParams.get(key) || "";
  } catch {
    return "";
  }
}

function directWatchUrl(value: string) {
  const raw = s(value);
  if (!raw) return { url: "", youtube: false };

  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();

    if (host === "youtu.be") {
      const id = parsed.pathname.split("/").filter(Boolean)[0] || "";
      return {
        url: id ? `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0` : raw,
        youtube: Boolean(id),
      };
    }

    if (host === "youtube.com" || host.endsWith(".youtube.com")) {
      const watchId = parsed.searchParams.get("v");
      const parts = parsed.pathname.split("/").filter(Boolean);
      const marker = parts.findIndex((part) => ["embed", "shorts", "live"].includes(part));
      const id = watchId || (marker >= 0 ? parts[marker + 1] || "" : "");
      return {
        url: id ? `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0` : raw,
        youtube: Boolean(id),
      };
    }
  } catch {}

  return { url: raw, youtube: false };
}

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0 || isNaN(sec)) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  if (h > 0) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

const SHAKA_CDN = "https://cdn.jsdelivr.net/npm/shaka-player@4.7.1/dist/shaka-player.compiled.min.js";
let shakaLoadPromise: Promise<any> | null = null;

function loadShakaFromCdn(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only."));
  const current = (window as any).shaka;
  if (current?.Player) return Promise.resolve(current);
  if (shakaLoadPromise) return shakaLoadPromise;

  shakaLoadPromise = new Promise<any>((resolve, reject) => {
    const done = () => {
      const shaka = (window as any).shaka;
      if (shaka?.Player) resolve(shaka);
      else reject(new Error("Shaka Player unavailable."));
    };
    const script = document.createElement("script");
    script.src = SHAKA_CDN;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", () => reject(new Error("Network Error.")), { once: true });
    const timeout = window.setTimeout(() => reject(new Error("Player download timed out.")), 15000);
    script.addEventListener("load", () => window.clearTimeout(timeout), { once:true });
    script.addEventListener("error", () => window.clearTimeout(timeout), { once:true });
    document.head.appendChild(script);
  }).catch(error => {
    shakaLoadPromise = null;
    throw error;
  });
  return shakaLoadPromise;
}


let youtubeIframeApiPromise: Promise<any> | null = null;
function loadYouTubeIframeApi(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only."));
  const host = window as any;
  if (host.YT?.Player) return Promise.resolve(host.YT);
  if (youtubeIframeApiPromise) return youtubeIframeApiPromise;

  youtubeIframeApiPromise = new Promise((resolve, reject) => {
    const previousReady = host.onYouTubeIframeAPIReady;
    let finished = false;
    const timer = window.setTimeout(() => finish(new Error("YouTube player API timed out.")), 15000);
    // If another script loaded the API before this callback was attached,
    // polling recovers the ready YT.Player constructor without a false timeout.
    const poll = window.setInterval(() => {
      if (host.YT?.Player) finish();
    }, 150);
    function finish(error?: Error) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
      if (error || !host.YT?.Player) reject(error || new Error("YouTube player API unavailable."));
      else resolve(host.YT);
    }
    host.onYouTubeIframeAPIReady = () => {
      try { if (typeof previousReady === "function") previousReady(); } catch {}
      finish();
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (existing) return;
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.addEventListener("error", () => finish(new Error("YouTube player API blocked.")), { once: true });
    document.head.appendChild(script);
  }).catch(error => {
    youtubeIframeApiPromise = null;
    throw error;
  });
  return youtubeIframeApiPromise;
}

function WatchVideoInner({ onRetry }: { onRetry: () => void }) {
  const router = useRouter();
  const search = useSearchParams();
  const nativePlaybackDevice =
    typeof navigator !== 'undefined' &&
    (/Android/i.test(navigator.userAgent) || /\bwv\b/i.test(navigator.userAgent));
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const youtubePlayerRef = useRef<any>(null);
  const [youtubeOrigin, setYoutubeOrigin] = useState("");
  const [youtubeSoundReady, setYoutubeSoundReady] = useState(false);
  const [youtubeSoundEnabled, setYoutubeSoundEnabled] = useState(false);
  const [youtubeAutoplayBlocked, setYoutubeAutoplayBlocked] = useState(false);
  const [youtubeSoundNotice, setYoutubeSoundNotice] = useState("");
  const [youtubeSettingsOpen, setYoutubeSettingsOpen] = useState(false);
  const youtubeSettingsAnchorRef = useRef<HTMLDivElement | null>(null);
  const [youtubeSettingsTab, setYoutubeSettingsTab] = useState<"root" | "speed" | "quality">("root");
  const [youtubeNativeControls, setYoutubeNativeControls] = useState(false);
  const [youtubeResumeSeconds, setYoutubeResumeSeconds] = useState<number | null>(null);
  const [youtubeVolume, setYoutubeVolume] = useState(0);
  const youtubeLastVolumeRef = useRef(1);
  const [youtubeRate, setYoutubeRate] = useState(1);
  const [youtubeAvailableRates, setYoutubeAvailableRates] = useState<number[]>([1]);
  const [youtubeIsPlaying, setYoutubeIsPlaying] = useState(false);
  const [youtubeCurrent, setYoutubeCurrent] = useState(0);
  const [youtubeDuration, setYoutubeDuration] = useState(0);
  const [youtubeBuffered, setYoutubeBuffered] = useState(0);
  const playerRef = useRef<any>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const progressDraggingRef = useRef(false);
  const progressDragWindowRef = useRef<{ start: number; end: number } | null>(null);
  const seekedCleanupRef = useRef<(() => void) | null>(null);
  const pendingSeekTargetRef = useRef<number | null>(null);
  const wasPlayingBeforeSeekRef = useRef(false);
  
  const liveEdgeMediaTimeRef = useRef(0);
  const liveEdgeWallClockRef = useRef(0);
  const liveUserRewoundRef = useRef(false);
  const liveStartupSyncUntilRef = useRef(0);
  const liveStartupSyncAttemptsRef = useRef(0);
  const seekCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pressRef = useRef<{
    id: number; x: number; y: number; direction: number; double: boolean;
  } | null>(null);
  const tapRef = useRef<{ direction: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const skipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [skipFeedback, setSkipFeedback] = useState(0);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSlidePopupIdRef = useRef("");
  const slidePopupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const isHoldingRef = useRef(false);
  const isVODRef = useRef(false); 
  const prevRateRef = useRef(1); 
  const [isDragging, setIsDragging] = useState(false);

  const [videoPayload, setVideoPayload] = useState<any>(null);
  // Identify YouTube before asking a recorded-lecture user to choose DASH/HLS.
  const [mediaProbe, setMediaProbe] = useState<{ key: string; finished: boolean }>({ key: "", finished: false });
  const signedDashProbeRef = useRef<{ key: string; at: number; payload: any } | null>(null);
  const resolvedDirectStreamRef = useRef<string>("");
  const [playbackDeviceMode, setPlaybackDeviceMode] = useState<'pending' | 'DASH' | 'HLS'>('pending');
  const [playbackKind, setPlaybackKind] = useState<'checking' | 'live' | 'recorded'>('checking');
  const [detectedLiveStartMs, setDetectedLiveStartMs] = useState<number>(NaN);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [timedOut, setTimedOut] = useState(false);
  const [playing, setPlaying] = useState(false);
  const xpActiveSecondsRef = useRef(0);
  const xpQueuedSinceFlushRef = useRef(0);
  const xpPlayingRef = useRef(false);
  const xpBufferingRef = useRef(false);
  const xpDurationRef = useRef(0);
  const [showControls, setShowControls] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  // Mobile Zoom is a separate landscape-width layout, not portrait fullscreen.
  const [mobileWideZoom, setMobileWideZoom] = useState(false);

  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [audioMode, setAudioMode] = useState(false);

  const [displayCurrent, setDisplayCurrent] = useState(0);
  const [displayDuration, setDisplayDuration] = useState(0);
  const [displayBuffered, setDisplayBuffered] = useState(0);
  
  const [seekRangeStart, setSeekRangeStart] = useState(0);
  const [seekRangeEnd, setSeekRangeEnd] = useState(0);
  
  const [isLiveStream, setIsLiveStream] = useState(false);
  const [showGoLive, setShowGoLive] = useState(false);
  const [showHoldIndicator, setShowHoldIndicator] = useState(false);

  const [activePanel, setActivePanel] = useState<'none' | 'timeline' | 'attachments' | 'polls'>('none');
  const [fileStatus, setFileStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [fileMessage, setFileMessage] = useState("");
  const [downloading, setDownloading] = useState("");
  const [unavailableFiles, setUnavailableFiles] = useState(false);
  const [fileAttempt, setFileAttempt] = useState(0);
  const [lecturePolls, setLecturePolls] = useState<LecturePoll[]>([]);
  const [selectedPollId, setSelectedPollId] = useState<string | null>(null);
  const [pollAnswers, setPollAnswers] = useState<Record<string, SavedPollAnswer>>({});
  const [pollStartedAt, setPollStartedAt] = useState<Record<string, number>>({});
  const startPollClock = useCallback((id: string) => {
    setPollStartedAt(prev => prev[id] ? prev : {...prev, [id]:Date.now()});
  }, []);
  const autoOpenedPollsRef = useRef<Set<string>>(new Set());
  const [slides, setSlides] = useState<Slide[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [slidePopup, setSlidePopup] = useState<Slide | null>(null);
  
  const params = useMemo(() => {
    const batchId = s(search.get("batchId")) || s(search.get("parentId")) || s(search.get("b"));
    const childId = s(search.get("childId")) || s(search.get("scheduleId")) || s(search.get("ChildId")) || s(search.get("v"));
    const sourceKind = s(search.get("source"));
    const sourceUrl = s(search.get("sourceUrl"));
    // Review supplies stable IDs only for solutions with a matching lecture.
    // Require the same authorized playback resolver as any other lecture.
    const resolveSolution = sourceKind === "test-solution" && /\.mpd(?:$|[?#])/i.test(sourceUrl) &&
      /^[a-f0-9]{24}$/i.test(s(search.get("parentId"))) &&
      /^[a-f0-9]{24}$/i.test(s(search.get("childId")));
    return {
      batchId,
      parentId: s(search.get("parentId")) || batchId,
      childId,
      videoId: s(search.get("videoId")) || childId,
      subjectId: s(search.get("subjectId")) || s(search.get("SubjectId")) || s(search.get("s")) || "",
      title: s(search.get("title")) || "Class",
      startTime: s(search.get("startTime")),
      routeStatus: s(search.get("status") || search.get("tag")),
      routeLectureType: s(search.get("lectureType")),
      sourceUrl: resolveSolution ? "" : sourceUrl,
      sourceKind,
    };
  }, [search]);

  // Study/Batch links already carry the exact schedule ID. Do not guess a
  // replacement from another schedule or retry denied access with a new ID.
  const effectiveScheduleId = params.childId;

  const isYoutubeVideo = videoPayload?.data?.urlType === "youtube" || videoPayload?.data?.isYoutube;
  const mediaKey = params.parentId + ":" + effectiveScheduleId + ":" + playbackKind;
  const mediaProbeReady = mediaProbe.key === mediaKey && mediaProbe.finished;

 function selectRecordedDevice(mode: 'DASH' | 'HLS') {
    resolvedDirectStreamRef.current = "";
    setError("");

    if (mode === 'HLS') {
      const baseData = videoPayload?.data || signedDashProbeRef.current?.payload?.data || null;
      const baseUrl = s(baseData?.url);
      if (baseUrl) {
        let hlsUrl = baseUrl;
        try {
          const u = new URL(baseUrl);
          if (/\.mpd$/i.test(u.pathname)) {
            u.pathname = u.pathname.replace(/\.mpd$/i, ".m3u8");
          } else if (u.pathname.includes(".mpd")) {
            u.pathname = u.pathname.replace(/\.mpd(?=\/|$)/i, ".m3u8");
          }
          hlsUrl = u.toString();
        } catch {
          hlsUrl = baseUrl.replace(/\.mpd(\?|$)/i, ".m3u8$1");
        }

        const clearKeyPair =
          (baseData?.clearkey?.kid && baseData?.clearkey?.key
            ? `${baseData.clearkey.kid}:${baseData.clearkey.key}`
            : "") ||
          s(baseData?.enc?.pair) ||
          (Array.isArray(baseData?.clearKeys) ? s(baseData.clearKeys[0]) : "");

        setPlaybackDeviceMode('HLS');
        setVideoPayload({
          ...(videoPayload || signedDashProbeRef.current?.payload || { success: true }),
          success: true,
          data: {
            ...baseData,
            url: hlsUrl,
            videoContainer: 'HLS',
            requestedContainerType: 'HLS',
            format: 'HLS',
            hasClearKey: Boolean(clearKeyPair),
            clearKeys: clearKeyPair ? [clearKeyPair] : [],
          },
        });
        return;
      }
    }

    setVideoPayload(null);
    setPlaybackDeviceMode(mode);
  }

  useEffect(() => {
    setYoutubeOrigin(window.location.origin);
  }, []);

  // A popover must close with Escape or an outside click, not stretch Watch.
  useEffect(() => {
    if (!youtubeSettingsOpen) return;
    const handleOutside = (event: PointerEvent) => {
      if (!youtubeSettingsAnchorRef.current?.contains(event.target as Node)) {
        setYoutubeSettingsOpen(false);
        setYoutubeSettingsTab("root");
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setYoutubeSettingsOpen(false);
        setYoutubeSettingsTab("root");
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [youtubeSettingsOpen]);

  const youtubeIframeSrc = isYoutubeVideo && youtubeOrigin
    ? youtubeAutoplayEmbedUrl(videoPayload?.data?.url, youtubeOrigin, youtubeNativeControls, youtubeResumeSeconds)
    : "";

  useEffect(() => {
    const frame = youtubeIframeRef.current;
    if (!isYoutubeVideo || !youtubeIframeSrc || !frame) return;
    let cancelled = false;
    let instance: any = null;
    let playerReady = false;
    // Don't leave fake 00:00 controls enabled if YouTube never completes
    // its API handshake. Return to the provider's usable native controls.
    const readyWatchdog = window.setTimeout(() => {
      if (cancelled || playerReady || youtubeNativeControls) return;
      setYoutubeSoundNotice("Player controls unavailable. Use the video controls.");
      setYoutubeNativeControls(true);
    }, 12000);
    setYoutubeSoundReady(false);
    setYoutubeSoundEnabled(false);
    setYoutubeAutoplayBlocked(false);
    setYoutubeSoundNotice("");
    setYoutubeSettingsOpen(false);
    setYoutubeSettingsTab("root");
    setYoutubeVolume(0);
    setYoutubeRate(1);
    setYoutubeAvailableRates([1]);
    setYoutubeIsPlaying(false);
    setYoutubeCurrent(0);
    setYoutubeDuration(0);
    setYoutubeBuffered(0);

    // Keep the PW MAX progress readout in sync with the official YouTube API.
    const progressTimer = window.setInterval(() => {
      const player = youtubePlayerRef.current;
      if (!player) return;
      try {
        const duration = Number(player.getDuration?.() || 0);
        const current = Number(player.getCurrentTime?.() || 0);
        const buffered = Number(player.getVideoLoadedFraction?.() || 0);
        if (Number.isFinite(duration) && duration >= 0) setYoutubeDuration(duration);
        if (Number.isFinite(current) && current >= 0) setYoutubeCurrent(current);
        if (Number.isFinite(buffered)) setYoutubeBuffered(Math.max(0, Math.min(1, buffered)));
        setYoutubeIsPlaying(Number(player.getPlayerState?.()) === 1);
      } catch {}
    }, 750);

    void loadYouTubeIframeApi().then(YT => {
      if (cancelled || !frame.isConnected || youtubeIframeRef.current !== frame) return;
      instance = new YT.Player(frame.id, {
        events: {
          onReady: (event: any) => {
            if (cancelled) return;
            playerReady = true;
            window.clearTimeout(readyWatchdog);
            youtubePlayerRef.current = event.target;
            setYoutubeSoundReady(true);
            setYoutubeSoundNotice("");
            try {
              const duration = Number(event.target.getDuration?.() || 0);
              if (Number.isFinite(duration) && duration > 0) setYoutubeDuration(duration);
              setYoutubeIsPlaying(Number(event.target.getPlayerState?.()) === 1);
            } catch {}
            try {
              const available = event.target.getAvailablePlaybackRates?.();
              if (Array.isArray(available) && available.length) {
                setYoutubeAvailableRates(available.filter((r: number) => Number.isFinite(r) && r >= 0.25 && r <= 2));
              }
              setYoutubeRate(Number(event.target.getPlaybackRate?.() || 1));
            } catch {}
            // The official API's mute() is reliable; mute=1 URL alone is not.
            try { event.target.mute(); setYoutubeVolume(0); setYoutubeSoundEnabled(false); } catch {}
            const rect = frame.getBoundingClientRect();
            const visibleWidth = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
            const visibleHeight = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
            if (document.visibilityState === "visible" && rect.width >= 200 && rect.height >= 200 &&
                visibleWidth * visibleHeight >= rect.width * rect.height * 0.5) {
              try { event.target.playVideo(); } catch {}
            }
          },
          onError: (event: any) => {
            if (!cancelled) setError("YouTube playback unavailable (error " + Number(event?.data || 0) + ").");
          },
          onPlaybackRateChange: (event: any) => {
            if (!cancelled) setYoutubeRate(Number(event?.data || 1));
          },
          onAutoplayBlocked: () => {
            if (!cancelled) setYoutubeAutoplayBlocked(true);
          },
          onStateChange: (event: any) => {
            if (cancelled) return;
            setYoutubeIsPlaying(event.data === 1);
            try {
              const muted = Boolean(event.target.isMuted());
              setYoutubeSoundEnabled(!muted);
              const v = Number(event.target.getVolume?.() || 0) / 100;
              if (!muted && Number.isFinite(v)) {
                setYoutubeVolume(Math.max(0, Math.min(1, v)));
                if (v > 0) youtubeLastVolumeRef.current = v;
              }
            } catch {}
          }
        }
      });
      youtubePlayerRef.current = instance;
    }).catch(() => {
      // Native YouTube controls remain the supported fallback if the API
      // script is filtered by a browser extension or connectivity fails.
      if (!cancelled) {
        window.clearTimeout(readyWatchdog);
        setYoutubeSoundNotice("Player controls unavailable. Use the video controls.");
        if (!youtubeNativeControls) setYoutubeNativeControls(true);
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(readyWatchdog);
      window.clearInterval(progressTimer);
      const player = youtubePlayerRef.current;
      youtubePlayerRef.current = null;
      // React owns the iframe element; destroying YT.Player would remove it.
      try { player?.pauseVideo?.(); } catch {}
    };
  }, [isYoutubeVideo, youtubeIframeSrc, youtubeNativeControls]);

  const enableYoutubeSound = () => {
    const player = youtubePlayerRef.current;
    if (!player || typeof player.unMute !== "function") {
      setYoutubeSoundNotice("Use the video's sound control.");
      return;
    }
    try {
      const desired = Math.max(0.05, youtubeLastVolumeRef.current);
      player.unMute();
      player.setVolume(Math.round(desired * 100));
      player.playVideo(); // Runs only after the student's explicit click.
      setYoutubeVolume(desired);
      setYoutubeSoundEnabled(true);
      setYoutubeAutoplayBlocked(false);
      setYoutubeSoundNotice("");
    } catch {
      setYoutubeSoundNotice("Use the video's sound control.");
    }
  };

  const setYoutubePlaybackSpeed = (value: number) => {
    const player = youtubePlayerRef.current;
    try {
      const available: number[] = player?.getAvailablePlaybackRates?.() || [];
      if (!player || typeof player.setPlaybackRate !== "function" || !available.includes(value)) {
        setYoutubeSoundNotice("Use the player's settings for this speed.");
        return;
      }
      player.setPlaybackRate(value);
      setYoutubeRate(Number(player.getPlaybackRate?.() || value));
      setYoutubeSoundNotice("");
    } catch {
      setYoutubeSoundNotice("Use the player's settings for this speed.");
    }
  };


  const toggleYoutubePlay = () => {
    const player = youtubePlayerRef.current;
    if (!player) return;
    try {
      if (player.getPlayerState?.() === 1) {
        player.pauseVideo();
        setYoutubeIsPlaying(false);
      } else {
        player.playVideo();
        setYoutubeIsPlaying(true);
      }
    } catch {}
  };

  const youtubeSkip = (seconds: number) => {
    const player = youtubePlayerRef.current;
    if (!player || typeof player.seekTo !== "function") return;
    try {
      const duration = Number(player.getDuration?.() || 0);
      const current = Number(player.getCurrentTime?.() || 0);
      const target = Math.max(0, duration > 0 ? Math.min(duration, current + seconds) : current + seconds);
      player.seekTo(target, true);
      setYoutubeCurrent(target);
    } catch {}
  };

  const youtubeSeek = (time: number) => {
    const player = youtubePlayerRef.current;
    if (!player || typeof player.seekTo !== "function" || !Number.isFinite(time)) return;
    const target = Math.max(0, Math.min(youtubeDuration || time, time));
    try {
      player.seekTo(target, true);
      setYoutubeCurrent(target);
    } catch {}
  };

  const toggleYoutubeSound = () => {
    const player = youtubePlayerRef.current;
    if (!player) return;
    try {
      if (!player.isMuted?.()) {
        const beforeMute = Number(player.getVolume?.() || 0) / 100;
        if (beforeMute > 0) youtubeLastVolumeRef.current = beforeMute;
        player.mute();
        setYoutubeVolume(0);
        setYoutubeSoundEnabled(false);
      } else {
        enableYoutubeSound();
      }
    } catch {}
  };

  const changeYoutubeVolume = (next: number) => {
    // This callback runs only on explicit interaction with the PW MAX slider.
    const player = youtubePlayerRef.current;
    if (!player) {
      setYoutubeSoundNotice("Use the video's volume control until ready.");
      return;
    }
    const level = Math.max(0, Math.min(1, Number.isFinite(next) ? next : 0));
    try {
      player.setVolume(Math.round(level * 100));
      if (level === 0) {
        player.mute();
        setYoutubeSoundEnabled(false);
      } else {
        youtubeLastVolumeRef.current = level;
        player.unMute();
        setYoutubeSoundEnabled(true);
      }
      setYoutubeVolume(level);
      setYoutubeSoundNotice("");
    } catch {
      setYoutubeSoundNotice("Use the video's volume control.");
    }
  };

  const cycleYoutubeSpeed = () => {
    const rates = youtubeAvailableRates.filter(value => value > 0);
    if (!rates.length) return;
    const index = rates.indexOf(youtubeRate);
    setYoutubePlaybackSpeed(rates[(index + 1) % rates.length]);
  };

  const toggleYoutubeNativeControls = () => {
    const player = youtubePlayerRef.current;
    // Switching the documented iframe control mode reloads the embedded player.
    // Resume close to the prior timestamp and keep native player attribution.
    try {
      const time = Number(player?.getCurrentTime?.() ?? youtubeCurrent);
      if (Number.isFinite(time) && time >= 0) setYoutubeResumeSeconds(Math.floor(time));
    } catch {}
    setYoutubeNativeControls(value => !value);
    setYoutubeSettingsOpen(false);
    setYoutubeSettingsTab("root");
  };

  useEffect(() => {
    xpPlayingRef.current = playing;
    xpBufferingRef.current = isBuffering;
    xpDurationRef.current = displayDuration;
  }, [playing, isBuffering, displayDuration]);

  useEffect(() => {
    const contentId = params.videoId || params.childId;
    if (!contentId || isYoutubeVideo) return;
    // XP continues accumulating locally; it should not appear in watch UI.
    void flushXpQueue();

    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = Math.min(2.5, Math.max(0, (now - last) / 1000));
      last = now;
      if (!xpPlayingRef.current || xpBufferingRef.current || document.visibilityState !== "visible") return;
      xpActiveSecondsRef.current += delta;
      while (xpActiveSecondsRef.current >= 60) {
        xpActiveSecondsRef.current -= 60;
        const duration = xpDurationRef.current;
        const maxMinutes = duration > 0 ? Math.max(1, Math.ceil(duration / 60)) : 480;
        queueWatchMinute(contentId, maxMinutes);
        xpQueuedSinceFlushRef.current += 1;
        if (xpQueuedSinceFlushRef.current >= 30) {
          xpQueuedSinceFlushRef.current = 0;
          void flushXpQueue();
        }
      }
    }, 1000);

    const flushOnLeave = () => {
      // Only completed active minutes earn XP. Partial seconds are never rounded up.
      void flushXpQueue({ keepalive: true });
    };
    window.addEventListener("pagehide", flushOnLeave);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", flushOnLeave);
      flushOnLeave();
    };
  }, [params.videoId, params.childId, isYoutubeVideo]);


  useEffect(() => {
    setVideoPayload(null);
    setYoutubeNativeControls(false);
    setYoutubeResumeSeconds(null);
    signedDashProbeRef.current = null;
    resolvedDirectStreamRef.current = "";
    setMediaProbe({ key: "", finished: false });
    lastSlidePopupIdRef.current = "";
    setSlides([]);
    setSlidePopup(null);
    setLecturePolls([]);
    setSelectedPollId(null);
    setPollAnswers({});
    setPollStartedAt({});
    autoOpenedPollsRef.current.clear();
    setAttachments([]);
    setActivePanel('none');
    setFileStatus("idle");
    setIsLiveStream(false);
    setDetectedLiveStartMs(NaN);
    isVODRef.current = false;
    liveEdgeMediaTimeRef.current = 0;
    liveEdgeWallClockRef.current = 0;
    liveUserRewoundRef.current = false;
    liveStartupSyncUntilRef.current = 0;
    liveStartupSyncAttemptsRef.current = 0;
  }, [params.parentId, params.childId, params.sourceUrl]);

  // Restore only locally saved practice answers for this viewer and lecture.
  // Expiry is enforced on read, including in an already-open watch tab.
  useEffect(() => {
    if (!params.parentId || !params.childId || typeof window === 'undefined') return;
    const key = pollStorageKey(params.parentId, params.childId, pollViewerScope(document.cookie));
    const refresh = () => {
      try {
        setPollAnswers(readPollAnswers(window.localStorage, key) as Record<string, SavedPollAnswer>);
      } catch {
        setPollAnswers({});
      }
    };
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(interval);
  }, [params.parentId, params.childId]);

  const recordedPollVotingNow = playbackKind === 'recorded' && (playing || displayCurrent > 0) &&
    lecturePolls.some(p =>
      !recordedPollHasAnswer(p, pollAnswers[p.id]) &&
      recordedPollClock(p, displayCurrent).open
    );
  const pollButtonActive = recordedPollVotingNow;

  // Open once at the timestamp; never repeatedly reopen during the same viewing.
  useEffect(() => {
    if (playbackKind !== 'recorded' || (!playing && displayCurrent <= 0) || isDragging || isYoutubeVideo ||
        (activePanel === 'polls' && selectedPollId !== null) ||
        !Number.isFinite(displayCurrent)) return;
    // Seeking past the recorded timestamp starts one not-yet-opened poll.
    // Open latest eligible event only; never stack every earlier poll.
    const event = [...lecturePolls].reverse().find(p =>
      !autoOpenedPollsRef.current.has(p.id) &&
      !recordedPollHasAnswer(p, pollAnswers[p.id]) &&
      displayCurrent >= p.startSeconds
    );
    if (!event) return;
    autoOpenedPollsRef.current.add(event.id);
    startPollClock(event.id);
    setSelectedPollId(event.id);
    setActivePanel('polls');
  }, [displayCurrent, playing, isDragging, lecturePolls, playbackKind, isYoutubeVideo, activePanel, selectedPollId, pollAnswers, startPollClock]);

  // Route status and start time provide the initial live/recorded UI hint.
  // Playback authorization remains the resolver's responsibility.
  useEffect(() => {
    const status = s(params.routeStatus).toLowerCase();
    const type = s(params.routeLectureType).toLowerCase();
    const routeStart = firstFiniteTimeMs(params.startTime);
    const explicitLive = /(^|\s)(live|ongoing|started|in-progress|in_progress)(\s|$)/.test(status);
    const explicitRecorded = /(ended|completed|recorded|expired)/.test(status) || type.includes("recorded");
    const now = Date.now();
    const live = Boolean(params.parentId && effectiveScheduleId && (
      explicitLive || (!explicitRecorded && Number.isFinite(routeStart) &&
        now >= routeStart - 5 * 60_000 && now <= routeStart + 4 * 60 * 60_000)
    ));
    setDetectedLiveStartMs(live && Number.isFinite(routeStart) ? routeStart : 0);
    setPlaybackDeviceMode('pending');
    setPlaybackKind(live ? 'live' : 'recorded');
  }, [params.parentId, effectiveScheduleId, params.startTime, params.routeStatus, params.routeLectureType, params.title]);

  function getAvailableSeekWindow() {
    const video = videoRef.current;
    const player = playerRef.current;
    const current = Number(video?.currentTime || 0);
    const MAX_REASONABLE_LIVE_WINDOW = 12 * 60 * 60;

    let seekableStart = NaN;
    let seekableEnd = NaN;
    try {
      if (video?.seekable?.length) {
        for (let i = 0; i < video.seekable.length; i++) {
          const a = Number(video.seekable.start(i));
          const b = Number(video.seekable.end(i));
          // HLS/MSE can briefly expose a corrupt/overflowed range (e.g. 2^32
          // seconds) around discontinuities. Never treat that as DVR history.
          if (!Number.isFinite(a) || !Number.isFinite(b) || !(b > a) ||
              b - a > MAX_REASONABLE_LIVE_WINDOW) continue;
          if (!Number.isFinite(seekableStart) || a < seekableStart) seekableStart = a;
          if (!Number.isFinite(seekableEnd) || b > seekableEnd) seekableEnd = b;
        }
      }
    } catch {}

    let bufferedEnd = NaN;
    try {
      if (video?.buffered?.length) {
        for (let i = 0; i < video.buffered.length; i++) {
          const b = Number(video.buffered.end(i));
          if (Number.isFinite(b) && (!Number.isFinite(bufferedEnd) || b > bufferedEnd)) bufferedEnd = b;
        }
      }
    } catch {}

    let shakaStart = NaN;
    let shakaEnd = NaN;
    let shakaSpan = NaN;
    try {
      const range = player?.seekRange?.();
      shakaStart = Number(range?.start);
      shakaEnd = Number(range?.end);
      shakaSpan = shakaEnd - shakaStart;
    } catch {}

    const saneShaka = Number.isFinite(shakaStart) && Number.isFinite(shakaEnd) && shakaEnd > shakaStart &&
      Number.isFinite(shakaSpan) && shakaSpan >= 1 && shakaSpan <= MAX_REASONABLE_LIVE_WINDOW;

    const seekableSpan = seekableEnd - seekableStart;
    const saneMediaRange = Number.isFinite(seekableStart) && Number.isFinite(seekableEnd) &&
      seekableEnd > seekableStart && Number.isFinite(seekableSpan) &&
      seekableSpan <= MAX_REASONABLE_LIVE_WINDOW;

    // PW's own EVENT HLS timeline starts at start=<class-start epoch>. If
    // Shaka/MSE only reports a short rolling window (or no useful range),
    // use that same presentation-time axis: zero is class start, end is the
    // elapsed event time. This is only for authenticated live HLS on web.
    const isScheduledLiveHlsWeb =
      isLiveStream &&
      playbackKind === 'live' &&
      playbackDeviceMode === 'HLS' &&
      !params.sourceUrl &&
      Boolean(params.parentId && params.childId) &&
      videoPayload?.data?.deliveryMode === 'direct' &&
      !nativePlaybackDevice &&
      Number.isFinite(effectiveLiveStartMs) &&
      effectiveLiveStartMs > 0;
    const eventElapsed = isScheduledLiveHlsWeb
      ? (Date.now() - effectiveLiveStartMs) / 1000
      : NaN;
    const observedSpan = saneShaka ? shakaSpan : (saneMediaRange ? seekableSpan : NaN);
    const shouldUseEventTimeline =
      isScheduledLiveHlsWeb &&
      Number.isFinite(eventElapsed) &&
      eventElapsed >= 1 &&
      eventElapsed <= MAX_REASONABLE_LIVE_WINDOW &&
      (!Number.isFinite(observedSpan) || observedSpan < eventElapsed - 30);

    if (shouldUseEventTimeline) {
      return { start: 0, end: eventElapsed, source: 'hls-event' as const };
    }

    if (saneShaka) {
      if (isLiveStream) {
        liveEdgeMediaTimeRef.current = Math.max(liveEdgeMediaTimeRef.current || 0, shakaEnd);
        liveEdgeWallClockRef.current = Date.now();
      }
      return { start: shakaStart, end: shakaEnd, source: 'shaka' as const };
    }

    if (isLiveStream && saneMediaRange) {
      liveEdgeMediaTimeRef.current = Math.max(liveEdgeMediaTimeRef.current || 0, seekableEnd);
      liveEdgeWallClockRef.current = Date.now();
      return { start: seekableStart, end: seekableEnd, source: 'media-live' as const };
    }

    if (saneMediaRange) {
      return { start: seekableStart, end: seekableEnd, source: 'media' as const };
    }

    // If even the authenticated EVENT-HLS timeline cannot be derived, do not
    // invent DVR history from media.duration or an overflowed timestamp.
    if (isLiveStream) return { start: current, end: current, source: 'no-dvr' as const };
    const duration = Number(video?.duration);
    if (Number.isFinite(duration) && duration > 0 && duration <= MAX_REASONABLE_LIVE_WINDOW) {
      return { start: 0, end: duration, source: 'duration' as const };
    }
    return { start: Math.max(0, current - 1), end: Math.max(0, current), source: 'fallback' as const };
  }

  useEffect(() => {
    if (playbackKind !== 'live' || !videoPayload?.data?.url) return;
    const url = lowerUrl(videoPayload.data.url);
    const declared = lowerUrl(videoPayload?.data?.requestedContainerType || videoPayload?.data?.format || videoPayload?.data?.videoContainerType || videoPayload?.data?.containerType);
    setPlaybackDeviceMode(url.includes('.m3u8') || declared.includes('hls') ? 'HLS' : 'DASH');
  }, [playbackKind, videoPayload]);

  const eventStartFromUrl = Number(getRawQueryValue(s(videoPayload?.data?.url), "start"));
  const effectiveLiveStartMs = Number.isFinite(eventStartFromUrl) && eventStartFromUrl > 0
    ? eventStartFromUrl * 1000
    : (
        Number.isFinite(detectedLiveStartMs) && detectedLiveStartMs > 0
          ? detectedLiveStartMs
          : firstFiniteTimeMs(
              params.startTime,
              videoPayload?.data?.startTime,
              videoPayload?.data?.scheduleStartTime,
              videoPayload?.data?.scheduledStartTime,
              detectedLiveStartMs,
              videoPayload?.data?.classActiveTime,
              videoPayload?.data?.liveStartTime
            )
      );

  const liveDuration = Math.max(0, seekRangeEnd - seekRangeStart);
  const livePosition = Math.max(
    0,
    Math.min(liveDuration, displayCurrent - seekRangeStart)
  );
  const liveBufferedPosition = Math.max(
    0,
    Math.min(liveDuration, displayBuffered - seekRangeStart)
  );

  const timelineStart = isLiveStream ? 0 : 0;
  const timelineEnd = isLiveStream ? liveDuration : displayDuration;
  const timelineSpan = Math.max(0.001, timelineEnd - timelineStart);

  const progressPosition = isLiveStream ? livePosition : displayCurrent;
  const bufferPosition = isLiveStream ? liveBufferedPosition : displayBuffered;

  const progressPercent = Math.max(
    0,
    Math.min(100, ((progressPosition - timelineStart) / timelineSpan) * 100)
  );
  const bufferPercent = Math.max(
    0,
    Math.min(100, ((bufferPosition - timelineStart) / timelineSpan) * 100)
  );
  const sliderValue = Math.max(
    timelineStart,
    Math.min(timelineEnd || progressPosition, progressPosition)
  );

  const liveTotalElapsed = Math.max(0, liveDuration);
  const livePlaybackElapsed = livePosition;

  const activeSlideId = useMemo(() => {
    let id = null;
    const classTime = isLiveStream ? livePlaybackElapsed : displayCurrent;
    slides.forEach(s => {
      if (classTime >= s.time) id = s.id;
    });
    return id;
  }, [displayCurrent, isLiveStream, livePlaybackElapsed, slides]);

  useEffect(() => {
    const handlePopState = (e: any) => {
      if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
        if (document.exitFullscreen) {
            document.exitFullscreen().catch(()=>{});
        } else if ((document as any).webkitExitFullscreen) {
            (document as any).webkitExitFullscreen().catch(()=>{});
        }
        try { // @ts-ignore
            if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch(err){}
        window.history.pushState(null, "", window.location.href);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (params.sourceUrl || playbackKind === 'checking' ||
        playbackDeviceMode !== 'pending' ||
        mediaProbeReady || !params.parentId || !effectiveScheduleId) return;
    let cancelled = false;
    const controller = new AbortController();
    async function identifyVideoSource() {
      try {
        const requestedContainer = playbackKind === 'live' ? 'HLS' : 'DASH';
        const qs = new URLSearchParams({
          batchId: params.parentId,
          subjectId: params.subjectId,
          scheduleId: effectiveScheduleId,
          videoContainerType: requestedContainer,
          reqTime: String(Date.now()),
        });
        if (playbackKind === 'live') qs.set('liveMode', '1');
        if (requestedContainer === 'DASH' && search.get('dashProbe') === '1') qs.set('dashProbe', '1');
        const response = await fetch('https://api-v2.pwmax.live/api/resolver?' + qs.toString(), {
          credentials: 'include', cache: 'no-store', signal: controller.signal
        });
        const rawJson = await response.json().catch(() => ({}));
        const g = rawJson?.getVideoURL || null;
        const clearKeyPair = g?.clearkey?.kid && g?.clearkey?.key
          ? `${g.clearkey.kid}:${g.clearkey.key}`
          : g?.enc?.pair || null;
        const payload = g
          ? {
              ...rawJson,
              success: Boolean(rawJson?.success && g?.signed?.url),
              data: {
                ...(rawJson?.data || {}),
                url: g?.signed?.url || "",
                videoContainer: g?.container || requestedContainer,
                requestedContainerType: g?.container || requestedContainer,
                hasClearKey: Boolean(clearKeyPair),
                clearKeys: clearKeyPair ? [clearKeyPair] : [],
                enc: g?.enc || null,
                clearkey: g?.clearkey || null,
                timeline: Array.isArray(g?.timeline) ? g.timeline : [],
                recordedPolls: Array.isArray(g?.recordedPolls) ? g.recordedPolls : [],
              },
            }
          : rawJson;
        if (cancelled) return;
        if (response.status === 401 || response.status === 403 || payload?.code === 'PW_PLAYBACK_ACCESS_DENIED') {
          setError(response.status === 403 || payload?.code === "PW_PLAYBACK_ACCESS_DENIED"
            ? "Access denied for this lecture. Check your batch access."
            : "Your session has expired. Sign in again from Study.");
          return;
        }
        if (!response.ok || !payload?.success || !payload?.data?.url) {
          // A live lecture may still be available through the alternate container.
          if (playbackKind !== "live" || response.status === 429) {
            setError(s(payload?.message) || (response.ok ? "No video URL available." : `Playback request failed (HTTP ${response.status}).`));
          }
          return;
        }
        applyResources(rawJson);
        const media = classifyWatchMedia(payload, playbackKind === 'live' ? 'live' : 'recorded');
        if (media.kind === 'youtube') {
          setVideoPayload({ ...payload, data: { ...payload.data, url: media.url, isYoutube: true, urlType: 'youtube' } });
          setPlaybackDeviceMode('DASH'); // Original iframe controls work; Shaka is skipped.
          return;
        }
        if (media.kind === 'owned-hls') {
          // Only the authorized backend marks owned/licensed Cloudflare Stream assets.
          resolvedDirectStreamRef.current = mediaKey;
          setVideoPayload({
            ...payload,
            data: { ...payload.data, url: media.url, requestedContainerType: 'HLS' }
          });
          setPlaybackDeviceMode('HLS'); // PW MAX custom Shaka controls, no YouTube iframe.
          return;
        }
        if (playbackKind === 'live' && media.kind === 'live-hls') {
          resolvedDirectStreamRef.current = mediaKey;
          setVideoPayload({
            ...payload,
            data: { ...payload.data, url: media.url, requestedContainerType: 'HLS' }
          });
          setPlaybackDeviceMode('HLS'); // Live starts immediately without device selection.
          return;
        }
        if (playbackKind === 'recorded' && payload?.data?.url) {
          signedDashProbeRef.current = { key: mediaKey, at: Date.now(), payload };
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== "AbortError") setError("Could not reach the video server. Check your connection.");
      } finally {
        if (!cancelled) setMediaProbe({ key: mediaKey, finished: true });
      }
    }
    void identifyVideoSource();
    return () => { cancelled = true; controller.abort(); };
  }, [params.sourceUrl, params.parentId, effectiveScheduleId, playbackKind,
      playbackDeviceMode, mediaKey, mediaProbeReady]);

  useEffect(() => {
    if (!params.sourceUrl) return;
    const direct = directWatchUrl(params.sourceUrl);
    const playbackUrl = direct.url;
    // Protected solution MPDs previously required a separate review-grant exchange.
    // Do not use the unverified source URL in place of that exchange.
    if (params.sourceKind === "test-solution" && !direct.youtube && /\.mpd(?:$|[?#])/i.test(playbackUrl)) {
      setPlaybackKind("recorded");
      setPlaybackDeviceMode("DASH");
      setVideoPayload({ success:false, message:"This solution needs a valid lecture ID. Return to Test/DPP Review." });
      return;
    }
    const lower = playbackUrl.toLowerCase();
    const container = /\.m3u8(?:$|\?)/i.test(lower) ? "HLS" : "DASH";
    setPlaybackKind("recorded");
    setPlaybackDeviceMode(container);
    setVideoPayload({
      success: true,
      source: params.sourceKind || "direct",
      data: {
        url: playbackUrl,
        isYoutube: direct.youtube,
        urlType: direct.youtube ? "youtube" : "direct",
        requestedContainerType: container,
        format: container,
      },
    });
  }, [params.sourceUrl, params.sourceKind]);

  // Always declare the normal lecture resolver hook unconditionally. Its
  // body opts out for direct/solution URLs so the hooks order never changes.
  useEffect(() => {
    if (params.sourceUrl || (error && playbackDeviceMode === 'pending')) return;
    if (isYoutubeVideo || resolvedDirectStreamRef.current === mediaKey) return;
    if (!params.parentId || !params.childId ||
        playbackKind === 'checking') return;
    // The shared preflight owns the first live HLS request and first recorded
    // type lookup. Do not race it with a second resolver call.
    if (playbackDeviceMode === 'pending' && !mediaProbeReady) return;
    if (playbackKind === 'recorded' && playbackDeviceMode === 'pending') return;
    let cancelled = false;

    const controller = new AbortController();
    async function requestContainer(container: 'DASH' | 'HLS') {
      const cached = signedDashProbeRef.current;
      const cachedExpiry = mediaExpiryMs(cached?.payload);
      if (container === 'DASH' && cached && cached.key === mediaKey && Date.now() - cached.at < 30_000 &&
          (!cachedExpiry || msUntilRenewal(cachedExpiry) !== 0)) {
        signedDashProbeRef.current = null;
        return cached.payload;
      }
      const qs = new URLSearchParams({
        batchId: params.parentId,
        subjectId: params.subjectId,
        scheduleId: effectiveScheduleId,
        videoContainerType: container,
        reqTime: Date.now().toString(),
      });
      if (playbackKind === 'live') qs.set('liveMode', '1');
      if (container === 'DASH' && search.get('dashProbe') === '1') {
        qs.set('dashProbe', '1');
      }
      const apiRes = await fetch(`https://api-v2.pwmax.live/api/resolver?${qs.toString()}`, { credentials: 'include', cache: 'no-store', signal: controller.signal });
      const rawJson = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) return {
        success:false, status:apiRes.status,
        message:s(rawJson?.message) || `Playback request failed (HTTP ${apiRes.status}).`
      };
      const g = rawJson?.getVideoURL || null;
      if (!g) return rawJson;
      const clearKeyPair = g?.clearkey?.kid && g?.clearkey?.key
        ? `${g.clearkey.kid}:${g.clearkey.key}`
        : g?.enc?.pair || null;
      return {
        ...rawJson,
        success: Boolean(rawJson?.success && g?.signed?.url),
        data: {
          ...(rawJson?.data || {}),
          url: g?.signed?.url || "",
          videoContainer: g?.container || container,
          requestedContainerType: g?.container || container,
          hasClearKey: Boolean(clearKeyPair),
          clearKeys: clearKeyPair ? [clearKeyPair] : [],
          enc: g?.enc || null,
          clearkey: g?.clearkey || null,
        },
      };
    }

    async function preFetchUrl() {
      try {
        const order: Array<'DASH' | 'HLS'> =
          playbackKind === 'live' ? ['HLS', 'DASH']
              : [playbackDeviceMode === 'HLS' ? 'HLS' : 'DASH'];
        let last: any = null;
        for (const container of order) {
          const payload = await requestContainer(container);
          if (cancelled) return;
          if (payload?.success) applyResources(payload);
          last = payload;
          if ([401, 403, 429].includes(payload?.status) || payload?.code === "PW_PLAYBACK_ACCESS_DENIED") break;
          const rawUrl = s(payload?.data?.url);
          const declared = lowerUrl(payload?.data?.format || payload?.data?.videoContainerType || payload?.data?.containerType);
          // Recorded HLS must really point to an m3u8 playlist. A server
          // label alone cannot turn master.mpd into HLS media.
          const genuineHls = /\.m3u8(?:$|\?)/i.test(rawUrl) ||
            (playbackKind === 'live' && declared.includes('hls'));
          const media = payload?.success ? classifyWatchMedia(payload, playbackKind === 'live' ? 'live' : 'recorded') : { kind: 'other', url: '' };
          if (media.kind === 'youtube') {
            if (!cancelled) setVideoPayload({
              ...payload,
              data: {
                ...payload.data,
                url: media.url,
                isYoutube: true,
                urlType: 'youtube',
                requestedContainerType: container
              },
            });
            return;
          }

          if (payload?.success && rawUrl && (container !== 'HLS' || genuineHls)) {
            if (!cancelled) {
              if (playbackKind === 'live') resolvedDirectStreamRef.current = mediaKey;
              setVideoPayload({
                ...payload,
                data: { ...payload.data, requestedContainerType: container },
              });
            }
            return;
          }
        }
        if (!cancelled) setError(s(last?.message) || (playbackKind === "live"
          ? "Live stream is unavailable. The class may not have started yet."
          : "No playable video was returned."));
      } catch {
        if (!cancelled) setError("Could not reach the video server. Check your connection.");
      }
    }

    setVideoPayload(null);
    void preFetchUrl();
    return () => { cancelled = true; controller.abort(); };
  }, [params.parentId, effectiveScheduleId, params.sourceUrl, params.sourceKind, playbackKind, playbackDeviceMode, params.routeStatus, isYoutubeVideo, mediaKey, mediaProbeReady, search]);
  useEffect(() => {
    if (activePanel !== 'timeline' || !activeSlideId) return;
    const el = document.getElementById(`slide-${activeSlideId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeSlideId, activePanel]);

  useEffect(() => {
    if (isLiveStream || playbackKind !== 'recorded' || activePanel === 'timeline' || !activeSlideId || displayCurrent < 1) return;
    if (lastSlidePopupIdRef.current === activeSlideId) return;
    const slide = slides.find((x) => x.id === activeSlideId);
    if (!slide) return;

    lastSlidePopupIdRef.current = activeSlideId;
    setSlidePopup(slide);
    if (slidePopupTimerRef.current) clearTimeout(slidePopupTimerRef.current);
    slidePopupTimerRef.current = setTimeout(() => setSlidePopup(null), 3500);
  }, [activeSlideId, activePanel, displayCurrent, isLiveStream, playbackKind, slides]);

  const applyTimelineData = useCallback((json: any) => {
    if (!json) return;
    const fetchedSlides: any[] = Array.isArray(json?.data?.slides) ? json.data.slides :
      Array.isArray(json?.slides) ? json.slides :
      Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
    const validSlides: Slide[] = [];
    for (let i = 0; i < fetchedSlides.length; i++) {
      const row = fetchedSlides[i];
      let rawUrl = "";
      if (row.img?.baseUrl && row.img?.key) rawUrl = String(row.img.baseUrl).trim().replace(/\/+$/, "") + "/" +
        String(row.img.key).trim().replace(/^\/+/, "");
      else if (row.img?.key) rawUrl = "https://d2bps9p1kiy4ka.cloudfront.net/" +
        String(row.img.key).trim().replace(/^\/+/, "");
      else if (row.url || row.imageUrl || row.image) rawUrl = String(row.url || row.imageUrl || row.image).trim();
      if (!rawUrl) continue;
      rawUrl += (rawUrl.includes("?") ? "&" : "?") + "pwfix=12";
      let time = parseInt(row.timeStamp || row.time || row.timestamp || "0", 10);
      if (time > 10000000) time = Math.floor(time/1000);
      validSlides.push({
        id:String(row._id || row.id || "slide-" + i), url:rawUrl,
        time, label:"Slide " + (row.serialNumber || i+1)
      });
    }
    validSlides.sort((x,y) => x.time-y.time);
    setSlides(validSlides);
  }, []);


  // Timeline and recorded polls come from playback. Files use schedule-details.
  function applyResources(payload: any) {
    const data = payload?.getVideoURL ?? payload?.data;
    const slides = data?.timeline ?? payload?.data?.timeline;
    if (Array.isArray(slides) && slides.length) applyTimelineData({ slides: slides.filter(Boolean) });
    if (playbackKind !== "recorded") return;
    const polls = data?.recordedPolls ?? payload?.data?.recordedPolls;
    if (Array.isArray(polls) && polls.length) setLecturePolls(polls);
  }

  // Reuse Study's subject mapping without a second metadata fetch on Watch.
  const batchId = params.batchId;
  const subjectId = studySubjectId({
    batchSubjectId: search.get("batchSubjectId") || videoPayload?.getVideoURL?.batchSubjectId || videoPayload?.data?.batchSubjectId,
    subjectId: params.subjectId,
  }, vpsBatchMetadata.get(batchId)?.payload?.data?.subjects ?? []) || params.subjectId;
  const scheduleId = effectiveScheduleId;
  useEffect(() => {
    if (activePanel !== "attachments") {
      setFileStatus("idle");
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setFileMessage("");
    setFileStatus("loading");
    setUnavailableFiles(false);
    setAttachments([]);
    void readStudyVpsScheduleAttachments(batchId, subjectId, scheduleId, signal).then(data => {
      if (signal.aborted) return;
      let unavailable = false;
      const seen = new Set<string>();
      const items: Attachment[] = data.items.flatMap((row: any, index: number) => {
        const kind = row.kind;
        if (kind === "dpp_test") {
          const required = [batchId, row.testId, row.dppId, scheduleId, row.batchSubjectId || subjectId,
            row.sourceSubjectId || params.subjectId, row.chapterId || search.get("chapterId")];
          if (!required.every(value => /^[a-f0-9]{24}$/i.test(s(value)))) {
            unavailable = true;
            return [];
          }
        } else if (!row.url) {
          unavailable = true;
          return [];
        }
        const title = s(row.title) || (kind === "note" ? "Class Notes" : kind === "dpp_pdf" ? "DPP PDF" : "DPP Quiz");
        const id = kind + "|" + (row.url || row.testId || row.dppId || index);
        if (seen.has(id)) return [];
        seen.add(id);
        return [{ ...row, id, title, chapterId:row.chapterId || search.get("chapterId") || undefined }];
      });
      setUnavailableFiles(unavailable);
      setAttachments(items);
      setFileStatus("ready");
    }).catch(() => {
      if (!signal.aborted) setFileStatus("error");
    });
    return () => controller.abort();
  }, [activePanel, batchId, subjectId, params.subjectId, scheduleId, fileAttempt, search]);

  function startDpp(item: Attachment) {
    if (!item.testId || !item.dppId || !item.chapterId) return;
    const query = new URLSearchParams({
      batchId, testId:item.testId, exerciseId:item.dppId, dppId:item.dppId,
      source:"dpp", testSource:"BATCH_QUIZ", batchScheduleId:scheduleId,
      mode:"dpp", cohortId:batchId, title:item.title,
      topicId:item.chapterId, chapterId:item.chapterId,
      batchSubjectId:item.batchSubjectId || subjectId,
      subjectId:item.sourceSubjectId || params.subjectId || subjectId,
    });
    try { markAssessmentClick(sessionStorage, batchId, item.testId); } catch {}
    videoRef.current?.pause();
    try { youtubePlayerRef.current?.pauseVideo?.(); } catch {}
    router.push("/study/tests/" + encodeURIComponent(item.testId) + "?" + query.toString(), {scroll:false});
  }

  const toggleAttachments = () => {
    setActivePanel(current => current === "attachments" ? "none" : "attachments");
  };

  const destroyPlayer = useCallback(async () => {
    const old = playerRef.current;
    playerRef.current = null;
    if (old) { try { await old.destroy(); } catch {} }
  }, []);

  const syncQualities = useCallback((player: any) => {
    try {
      const tracks = (player.getVariantTracks?.() || []).filter((t: any) => Number(t?.height || 0) > 0).sort((a: any, b: any) => Number(b.height || 0) - Number(a.height || 0));
      const seen = new Set<number>(); const rows: Quality[] = [];
      for (const t of tracks) {
        const height = Number(t.height || 0);
        if (!height || seen.has(height)) continue;
        seen.add(height);
        rows.push({ id: Number(t.id), height, bandwidth: Number(t.bandwidth || 0), label: `${height}p`, active: Boolean(t.active) });
      }
      setQualities(rows);
    } catch { setQualities([]); }
  }, []);

  useEffect(() => {
    if (playbackDeviceMode === 'pending' || !videoPayload) return;

    let cancelled = false;
    let mediaRenewalTimer: ReturnType<typeof setTimeout> | null = null;
    let mediaRenewalAbort: AbortController | null = null;
    let removeResumeListeners: (() => void) | undefined;
    function stopRenewal() {
      if (mediaRenewalTimer) clearTimeout(mediaRenewalTimer);
      mediaRenewalAbort?.abort();
      removeResumeListeners?.();
    }
    async function boot() {
      setLoading(true); setIsBuffering(false); setError("");
      if (!params.sourceUrl && (!params.parentId || !params.childId)) { setError("Missing URL parameters."); setLoading(false); return; }
      
      if (isYoutubeVideo) {
        setLoading(false);
        return; 
      }

      const video = videoRef.current; if (!video) return;

      try {
        await destroyPlayer();
        
        if (!videoPayload?.success || !videoPayload?.data?.url) throw new Error(videoPayload?.message || "Failed to fetch stream URL.");

        // Use the exact fresh signed URL returned by the backend.
        // The old external web.val.run transport proxy now returns HTTP errors
        // and causes Shaka NETWORK.BAD_HTTP_STATUS (1001).
        let proxyUrl = String(videoPayload.data.url || "");

        // Re-authorize the same lecture 10 seconds before CDN expiry.
        // Do not setVideoPayload, seek, reload or destroy the current Shaka player:
        // next manifest/segment requests use the latest provider-issued grant.
        let renewedMediaRoot = proxyUrl;
        // Shaka may retain an older manifest/base URL across multiple renewals.
        // Keep the original and recent grant roots for request matching.
        const previousMediaRoots: string[] = [proxyUrl];
        let currentExpiryMs = mediaExpiryMs(videoPayload);
        let renewalFailures = 0;
        let renewalInFlight = false;
        let renewalStopped = false;
        const mayRenewMedia = !params.sourceUrl &&
          Boolean(params.parentId && params.childId) &&
          (playbackDeviceMode === 'DASH' || playbackDeviceMode === 'HLS') &&
          (videoPayload?.getVideoURL?.signed?.url === proxyUrl ||
            videoPayload?.data?.deliveryMode === 'proxy' || videoPayload?.data?.deliveryMode === 'direct') &&
          videoPayload?.data?.ownedMedia !== true &&
          currentExpiryMs > 0;

        const scheduleMediaRenewal = (backoffMs = 0) => {
          if (cancelled || renewalStopped || !mayRenewMedia || renewalInFlight) return;
          if (mediaRenewalTimer) clearTimeout(mediaRenewalTimer);
          const due = msUntilRenewal(currentExpiryMs);
          if (due === null) return;
          mediaRenewalTimer = setTimeout(() => {
            mediaRenewalTimer = null;
            void renewMediaAuthorization();
          }, Math.min(2_147_483_647, Math.max(due, backoffMs)));
        };

        const renewMediaAuthorization = async () => {
          if (!mayRenewMedia || cancelled || renewalStopped || renewalInFlight) return;
          // A suspended tab may wake after the deadline. Request fresh
          // authorization from the resolver, never extend the old grant.
          if (msUntilRenewal(currentExpiryMs) !== 0) return scheduleMediaRenewal();
          renewalInFlight = true;
          mediaRenewalAbort = new AbortController();
          const abort = mediaRenewalAbort;
          const timeout = setTimeout(() => abort.abort(), 6000);
          try {
            const qs = new URLSearchParams({
              batchId: params.parentId,
              subjectId: params.subjectId,
              scheduleId: effectiveScheduleId,
              videoContainerType: playbackDeviceMode,
              reqTime: String(Date.now()),
            });
            if (playbackKind === 'live') qs.set('liveMode', '1');
            if (playbackDeviceMode === 'DASH' && search.get('dashProbe') === '1') qs.set('dashProbe', '1');
            const response = await fetch('https://api-v2.pwmax.live/api/resolver?' + qs.toString(), {
              credentials: 'include',
              cache: 'no-store',
              signal: mediaRenewalAbort.signal,
            });

            // 401/403/429 can mean entitlement/session/device refusal.
            // Do not bypass or spam a denied playback grant.
            if ([401, 403, 429].includes(response.status)) {
              renewalStopped = true;
              console.warn('[PWMAX] Media renewal denied by authorization/session policy', response.status);
              return;
            }
            if (!response.ok) throw new Error('Renewal endpoint unavailable');
            const nextPayload = await response.json().catch(() => null);
            if (cancelled) return;
            if (nextPayload?.code === "PW_PLAYBACK_ACCESS_DENIED" ||
                nextPayload?.authorized === false || nextPayload?.entitled === false) {
              renewalStopped = true;
              return;
            }
            const nextRoot = resolverMediaUrl(nextPayload);
            const nextExpiry = mediaExpiryMs(nextPayload);
            if (!nextPayload?.success || !canAdoptRenewedMedia(
              renewedMediaRoot, nextRoot, currentExpiryMs, nextExpiry
            )) {
              throw new Error('No newer signed authorization for this media');
            }
            previousMediaRoots.push(nextRoot);
            if (previousMediaRoots.length > 16) previousMediaRoots.splice(1, 1);
            renewedMediaRoot = nextRoot;
            currentExpiryMs = nextExpiry;
            renewalFailures = 0;
            console.info('[PWMAX] Signed media authorization renewed without player reload');
          } catch {
            if (!cancelled) {
              renewalFailures += 1;
              console.warn('[PWMAX] Authorized media renewal not yet available');
            }
          } finally {
            clearTimeout(timeout);
            mediaRenewalAbort = null;
            renewalInFlight = false;
            if (!cancelled && !renewalStopped) {
              // A cached resolver response can still carry the old deadline.
              // Retry within the remaining ten seconds, then stop on failure.
              if (renewalFailures >= 4) renewalStopped = true;
              else scheduleMediaRenewal(renewalFailures ? 1000 * 2 ** (renewalFailures - 1) : 0);
            }
          }
        };

        // Preserve the exact media URL returned by the authorized resolver.
        // Live timestamp adjustment is disabled for third-party/VPS streams.
        const mayAppendOwnedHlsStart =
          videoPayload?.data?.ownedMedia === true &&
          videoPayload?.data?.allowLiveManifestStart === true;
        const nativePlayback = nativePlaybackDevice;
        const mayAppendAuthenticatedLiveWebStart =
          playbackKind === 'live' &&
          playbackDeviceMode === 'HLS' &&
          !params.sourceUrl &&
          Boolean(params.parentId && params.childId) &&
          videoPayload?.data?.deliveryMode === 'direct' &&
          !nativePlayback;
        if (playbackKind === 'live' && playbackDeviceMode === 'HLS') {
          proxyUrl = ensureLiveEventStart(
            proxyUrl,
            effectiveLiveStartMs,
            mayAppendOwnedHlsStart,
            mayAppendAuthenticatedLiveWebStart
          );
        }
        renewedMediaRoot = proxyUrl;
        previousMediaRoots[0] = proxyUrl;

        if (cancelled) return;
        // Start the countdown even when the player script or manifest loads slowly.
        scheduleMediaRenewal();
        const shaka: any = await loadShakaFromCdn();
        if (cancelled) return;
        shaka.polyfill.installAll();
        const player = new shaka.Player();
        playerRef.current = player;
        await player.attach(video);
        if (cancelled) return;

        const signedDirectHlsRootUrl =
          playbackDeviceMode === 'HLS' &&
          videoPayload?.data?.deliveryMode === 'direct'
            ? proxyUrl
            : '';

        player.getNetworkingEngine().registerRequestFilter((type: any, request: any) => {
            if (playbackDeviceMode === 'HLS') {
                // For direct signed HLS (live or recorded in APK WebView),
                // carry only the provider-issued CloudFront signature to
                // child playlists and segments. Recorded assets are scoped to
                // their own media folder; proxied browser media is unchanged.
                if (signedDirectHlsRootUrl && Array.isArray(request.uris)) {
                  request.uris = request.uris.map((uri: string) =>
                    inheritCloudFrontAuthParams(
                      uri, signedDirectHlsRootUrl, playbackKind === 'recorded'
                    )
                  );
                }

                if (
                  playbackKind === 'live' &&
                  type === shaka.net.NetworkingEngine.RequestType.MANIFEST &&
                  Array.isArray(request.uris)
                ) {
                  request.uris = request.uris.map((u: string) => {
                    if (/^https?:\/\//i.test(u)) {
                      return ensureLiveEventStart(
                        u,
                        effectiveLiveStartMs,
                        mayAppendOwnedHlsStart,
                        mayAppendAuthenticatedLiveWebStart
                      );
                    }
                    return u;
                  });
                }

                const uri = request.uris[0] || "";

                if (uri.includes("api.penpencil.co/v1/videos/get-hls-key") && request.headers) {
                  delete request.headers.Authorization;
                  delete request.headers.authorization;
                }

                const isKeyRequest = type === shaka.net.NetworkingEngine.RequestType.KEY ||
                                     uri.includes("get-hls-key") ||
                                     uri.includes("get-otp") ||
                                     uri.includes("enc.key");

if (isKeyRequest) {
                    try {
                        const hexKey = (
                          videoPayload?.data?.enc?.keyHex ||
                          videoPayload?.data?.enc?.pair?.split(":")[1] ||
                          videoPayload?.data?.clearKeys?.[0]?.split(":")[1] ||
                          ""
                        ).trim();
                        if (hexKey) {
                            const bytes = new Uint8Array(hexKey.match(/.{1,2}/g)!.map((byte: string) => parseInt(byte, 16)));
                            let binaryString = '';
                            for (let i = 0; i < bytes.byteLength; i++) {
                                binaryString += String.fromCharCode(bytes[i]);
                            }
                            request.uris = [`data:application/octet-stream;base64,${window.btoa(binaryString)}`];
                        }
                    } catch (err) {}
                }
            }
            // DASH through VPS: replace the encoded /stream/<grant>/ prefix.
            // HLS direct: replace only stale CloudFront query credentials.
            // Neither path changes Shaka's loaded presentation or playhead.
            const requestType = shaka.net.NetworkingEngine.RequestType;
            if ((type === requestType.MANIFEST || type === requestType.SEGMENT) &&
                renewedMediaRoot !== proxyUrl && Array.isArray(request.uris)) {
              request.uris = request.uris.map((uri: string) => {
                for (const earlierRoot of previousMediaRoots) {
                  if (earlierRoot === renewedMediaRoot) continue;
                  const candidate = rewriteMediaRequestForRenewal(
                    uri, earlierRoot, renewedMediaRoot
                  );
                  if (candidate !== uri) return candidate;
                }
                return uri;
              });
            }
        });

        player.addEventListener('buffering', (e: any) => {
          if (cancelled) return;
          if (bufferingTimerRef.current) clearTimeout(bufferingTimerRef.current);
          if (e.buffering) {
            bufferingTimerRef.current = setTimeout(() => setIsBuffering(true), 500);
          } else {
            setIsBuffering(false);
          }
        });

        const dashProbeActive = playbackDeviceMode === 'DASH' &&
          search.get('dashProbe') === '1' &&
          videoPayload?.data?.mpdPreflight === 'skipped-worker-only';
        // Only a provider-declared HTTPS license endpoint may be used in the probe.
        // KID/PSSH and decryption keys are never injected manually.
        let officialLicenseUrl = '';
        if (dashProbeActive) {
          try {
            const candidate = s(videoPayload?.data?.licenseUrl);
            if (candidate && new URL(candidate).protocol === 'https:') officialLicenseUrl = candidate;
          } catch {}
        }
        const clearKeysConfig: Record<string, string> = {};
        if (!dashProbeActive && videoPayload.data.hasClearKey && playbackDeviceMode === 'DASH') {
            for (const keyPair of videoPayload.data.clearKeys || []) {
                const [kid, key] = keyPair.split(":");
                if (kid && key) clearKeysConfig[kid.trim()] = key.trim();
            }
        }
        
        player.configure({ 
          abr: { enabled: true, defaultBandwidthEstimate: playbackKind === 'live' ? 650000 : 400000 },
          streaming: playbackKind === 'live'
            ? {
                jumpLargeGaps: true,
                bufferingGoal: playbackDeviceMode === 'HLS' ? 6 : 8,
                rebufferingGoal: playbackDeviceMode === 'HLS' ? 1.25 : 1,
                bufferBehind: 1800,
                lowLatencyMode: playbackDeviceMode === 'DASH',
                autoLowLatencyMode: false,
                liveSync: false,
              }
            : {
                // Give slow recorded segments room to finish (Shaka 1003).
                retryParameters: { timeout: 30000, stallTimeout: 20000, connectionTimeout: 15000, maxAttempts: 3 },
                bufferingGoal: 20,
                rebufferingGoal: 0.5,
                bufferBehind: 30,
                lowLatencyMode: false,
              },
          manifest: {
            ...(playbackKind === 'live' && playbackDeviceMode === 'DASH'
              ? { availabilityWindowOverride: 12 * 60 * 60 }
              : {}),
            dash: {
              ignoreMinBufferTime: true,
            },
            hls: {
              ignoreTextStreamFailures: true,
              ignoreManifestProgramDateTime: false,
              liveSegmentsDelay: 3,
              sequenceMode: false,
            },
          },
          drm: {
            clearKeys: clearKeysConfig,
            ...(dashProbeActive && officialLicenseUrl
              ? { servers: { 'com.widevine.alpha': officialLicenseUrl } }
              : {})
          }
        });

        player.addEventListener("trackschanged", () => syncQualities(player));
        player.addEventListener("adaptation", () => syncQualities(player));
        player.addEventListener("error", (evt: any) => {
          if (cancelled) return;
          const detail = evt?.detail || evt;
          const code = Number(detail?.code || 0);
          const httpStatus = Number(detail?.data?.[1] || 0);
          if (detail?.severity === 1) return; // Shaka retries recoverable faults.
          setLoading(false);
          if (code === 1001 && httpStatus) {
            setError(`Stream request failed (HTTP ${httpStatus}).`);
          } else {
            setError(code ? `Video playback failed (player error ${code}).` : "Video playback failed.");
          }
        });

        if (cancelled) return;
        await player.load(proxyUrl);
        if (cancelled) return;
        if (!renewalFailures) scheduleMediaRenewal();
        if (mayRenewMedia) {
          const resume = () => {
            if (!document.hidden && !renewalInFlight && !renewalFailures) scheduleMediaRenewal();
          };
          document.addEventListener("visibilitychange", resume);
          window.addEventListener("pageshow", resume);
          removeResumeListeners = () => {
            document.removeEventListener("visibilitychange", resume);
            window.removeEventListener("pageshow", resume);
          };
        }

        const shakaReportsLive = Boolean(player.isLive());
        const authenticatedScheduledHlsLive =
          playbackKind === 'live' &&
          playbackDeviceMode === 'HLS' &&
          !params.sourceUrl &&
          Boolean(params.parentId && params.childId) &&
          videoPayload?.data?.deliveryMode === 'direct' &&
          !nativePlayback;
        const isLive = shakaReportsLive || authenticatedScheduledHlsLive;
        setIsLiveStream(isLive);
        isVODRef.current = !isLive;

        if (isLive) {
          player.configure({
            streaming: {
              jumpLargeGaps: true,
              bufferingGoal: playbackDeviceMode === 'HLS' ? 6 : 8,
              rebufferingGoal: playbackDeviceMode === 'HLS' ? 1.25 : 1,
              bufferBehind: 1800,
              lowLatencyMode: playbackDeviceMode === 'DASH',
              autoLowLatencyMode: false,
              liveSync: false,
            },
          });
          try {
            const r = player.seekRange?.();
            const start = Number(r?.start || 0);
            const end = Number(r?.end || 0);
            const validPlayerRange =
              Number.isFinite(start) && Number.isFinite(end) &&
              end > start && end - start <= 12 * 60 * 60;
            const expectedEventEnd = authenticatedScheduledHlsLive &&
              Number.isFinite(effectiveLiveStartMs) && effectiveLiveStartMs > 0
                ? (Date.now() - effectiveLiveStartMs) / 1000
                : NaN;
            const useClassStartTimeline =
              authenticatedScheduledHlsLive &&
              Number.isFinite(expectedEventEnd) &&
              expectedEventEnd >= 1 &&
              expectedEventEnd <= 12 * 60 * 60 &&
              (!shakaReportsLive || !validPlayerRange || end - start < expectedEventEnd - 30);

            const timelineStart = useClassStartTimeline ? 0 : start;
            const timelineEnd = useClassStartTimeline ? expectedEventEnd : end;
            if (
              (useClassStartTimeline || validPlayerRange) &&
              Number.isFinite(timelineEnd) &&
              timelineEnd > timelineStart &&
              timelineEnd - timelineStart <= 12 * 60 * 60
            ) {
              const liveTarget = Math.max(timelineStart, timelineEnd - 1.25);
              pendingSeekTargetRef.current = liveTarget;
              liveUserRewoundRef.current = false;
              liveStartupSyncUntilRef.current = Date.now() + 4500;
              liveStartupSyncAttemptsRef.current = 0;

              try {
                // Shaka's goToLive relies on its internal isLive() result. For
                // an authenticated EVENT HLS playlist that Shaka reports as
                // VOD, seek the mapped presentation time directly instead.
                if (shakaReportsLive && typeof (player as any).goToLive === "function") {
                  (player as any).goToLive();
                } else {
                  video.currentTime = liveTarget;
                }
              } catch {
                video.currentTime = liveTarget;
              }

              setDisplayCurrent(liveTarget);
              setSeekRangeStart(timelineStart);
              setSeekRangeEnd(timelineEnd);
              setDisplayDuration(timelineEnd - timelineStart);
              setShowGoLive(false);
              liveEdgeMediaTimeRef.current = timelineEnd;
              liveEdgeWallClockRef.current = Date.now();
            }
          } catch {}
        }
        
        syncQualities(player);
        setLoading(false);
        try { await video.play(); } catch (reason: any) {
          if (!cancelled && reason?.name === "NotSupportedError") setError("This video format is not supported on your device.");
        }
      } catch (e: any) {
        if (cancelled) return;
        cancelled = true;
        stopRenewal();
        const code = Number(e?.code || e?.detail?.code || 0);
        const httpStatus = Number(e?.data?.[1] || e?.detail?.data?.[1] || 0);
        if (code === 1001 && httpStatus) {
          setError(`Stream request failed (HTTP ${httpStatus}).`);
        } else {
          setError(e?.message || "Unable to start video.");
        }
        setLoading(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
      stopRenewal();
      if (bufferingTimerRef.current) clearTimeout(bufferingTimerRef.current);
      void destroyPlayer();
    };
  }, [params.parentId, effectiveScheduleId, destroyPlayer, syncQualities, playbackDeviceMode, videoPayload, playbackKind, detectedLiveStartMs, isYoutubeVideo, search]);

  useEffect(() => {
    if (isYoutubeVideo) return;
    const timer = setInterval(() => {
      const player = playerRef.current;
      const video = videoRef.current;
      if (!player || !video) return;

      try {
        const range = getAvailableSeekWindow();
        const start = Number(range.start || 0);
        const end = Number(range.end || 0);
        if (!(end > start) || (isLiveStream && end - start > 12 * 60 * 60)) {
          // Do not preserve an old, impossible seek range after HLS reports an
          // invalid/overflowed window; zero-duration is safer than fake rewind.
          if (isLiveStream) {
            setSeekRangeStart(0);
            setSeekRangeEnd(0);
            setDisplayDuration(0);
            setDisplayBuffered(0);
            setShowGoLive(false);
          }
          return;
        }
        let c = video.currentTime;

        if (isNaN(c) || c < 0) c = 0;

        // Keep the slider geometry fixed throughout a drag. Shaka's live
        // DVR window slides every segment and otherwise shifts the thumb.
        if (!progressDraggingRef.current) {
          setSeekRangeStart(start);
          setSeekRangeEnd(end);
        }
        
        if (!isDragging) {
          const pending = pendingSeekTargetRef.current;
          if (isLiveStream && pending != null && Math.abs(c - pending) > 2.5) setDisplayCurrent(pending);
          else setDisplayCurrent(c);
        }

        if (isLiveStream) {
           setDisplayDuration(end - start);
        } else {
           setDisplayDuration(video.duration || end);
        }

        const b = video.buffered;
        let maxBuf = 0;
        for (let i = 0; i < b.length; i++) {
          if (b.start(i) <= c && c <= b.end(i)) { maxBuf = b.end(i); break; }
        }
        if (maxBuf === 0 && b.length > 0) maxBuf = b.end(b.length - 1);
        setDisplayBuffered(maxBuf);

        if (isLiveStream) {
          let behind = c < end - 3;

          if (
            behind &&
            !liveUserRewoundRef.current &&
            Date.now() < liveStartupSyncUntilRef.current &&
            liveStartupSyncAttemptsRef.current < 3
          ) {
            liveStartupSyncAttemptsRef.current += 1;
            const liveTarget = Math.max(start, end - 1.0);
            try {
              if (typeof (player as any).isLive === "function" &&
                  (player as any).isLive() &&
                  typeof (player as any).goToLive === "function") {
                (player as any).goToLive();
              } else {
                video.currentTime = liveTarget;
              }
              c = liveTarget;
              setDisplayCurrent(liveTarget);
              behind = false;
            } catch {}
          }

          setShowGoLive(behind);
          if (!behind && end > 0) {
            liveEdgeMediaTimeRef.current = end;
            liveEdgeWallClockRef.current = Date.now();
          }
        } else setShowGoLive(false);
      } catch (e) {}
    }, 500);
    return () => clearInterval(timer);
  }, [isDragging, isLiveStream, isYoutubeVideo, playbackDeviceMode]);

  useEffect(() => {
    const video = videoRef.current; if (!video) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    video.addEventListener("play", onPlay); 
    video.addEventListener("pause", onPause);
    return () => { video.removeEventListener("play", onPlay); video.removeEventListener("pause", onPause); };
  }, []);

  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = setTimeout(() => setShowControls(false), 3000);
  };

  useEffect(() => () => {
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    if (bufferingTimerRef.current) clearTimeout(bufferingTimerRef.current);
    if (slidePopupTimerRef.current) clearTimeout(slidePopupTimerRef.current);
    if (seekCommitTimerRef.current) clearTimeout(seekCommitTimerRef.current);
    seekedCleanupRef.current?.();
  }, []);

  const togglePlay = () => {
      if (videoRef.current) {
          if (videoRef.current.paused) videoRef.current.play().catch(()=>{});
          else videoRef.current.pause();
      }
  };

  const liveDvrConfig = (behindLive: boolean) => {
    const player = playerRef.current;
    if (!player || !isLiveStream) return;
    try {
      player.configure({
        streaming: behindLive
          ? {
              // HLS may use discontinuities; while the user is rewound, do not
              // auto-jump over a gap straight back toward the live edge.
              jumpLargeGaps: !(playbackDeviceMode === 'HLS'),
              bufferingGoal: 8,
              rebufferingGoal: 1.5,
              bufferBehind: 1800,
              lowLatencyMode: false,
              autoLowLatencyMode: false,
              liveSync: false,
            }
          : {
              jumpLargeGaps: true,
              bufferingGoal: playbackDeviceMode === 'HLS' ? 6 : 8,
              rebufferingGoal: playbackDeviceMode === 'HLS' ? 1.25 : 1,
              bufferBehind: 1800,
              lowLatencyMode: playbackDeviceMode === 'DASH',
              autoLowLatencyMode: false,
              liveSync: false,
            },
      });
    } catch {}
  };

  const clampSeekTarget = (target: number) => {
    const range = getAvailableSeekWindow();
    const safe = normalizeDvrWindow(range.start, range.end, isLiveStream ? 12 * 60 * 60 : Infinity);
    if (!safe) return null;
    const clamped = clampDvrTarget(safe, target, isLiveStream);
    return clamped === null ? null : { ...safe, target: clamped };
  };

  const commitSeek = (rawTarget: number, autoPlay = false) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(rawTarget)) return;

    const seek = clampSeekTarget(rawTarget);
    if (!seek) return; // no real Shaka/media DVR window available
    const { end, target } = seek;
    const behindLive = isLiveStream && target < end - 3;
    pendingSeekTargetRef.current = target;

    if (isLiveStream) {
      liveUserRewoundRef.current = behindLive;
      liveStartupSyncUntilRef.current = 0;
    }

    if (isLiveStream && end > 0) {
      liveEdgeMediaTimeRef.current = Math.max(liveEdgeMediaTimeRef.current || 0, end);
      liveEdgeWallClockRef.current = Date.now();
    }

    liveDvrConfig(behindLive);
    setDisplayCurrent(target);
    if (isLiveStream) setShowGoLive(behindLive);

    const shouldPlay = autoPlay || !video.paused;
    // Pausing the stream before seeking caused 6s stalls, especially on HLS.
    // Let the media element seek while playing; Shaka handles rebuffering.
    if (seekCommitTimerRef.current) clearTimeout(seekCommitTimerRef.current);
    seekedCleanupRef.current?.();
    seekedCleanupRef.current = null;

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (seekCommitTimerRef.current) clearTimeout(seekCommitTimerRef.current);
      seekCommitTimerRef.current = null;
      seekedCleanupRef.current?.();
      seekedCleanupRef.current = null;
      const v = videoRef.current;
      if (!v) return;
      pendingSeekTargetRef.current = null;
      const actual = Number(v.currentTime || 0);
      if (Number.isFinite(actual)) setDisplayCurrent(actual);
      const r = getAvailableSeekWindow();
      const realEnd = Number(r.end || actual);
      if (isLiveStream) setShowGoLive(Number.isFinite(actual) && actual < realEnd - 3);
      setIsBuffering(false);
      if (shouldPlay) v.play().catch(() => {});
    };

    const onSeeked = () => finish();
    video.addEventListener("seeked", onSeeked, { once: true });
    seekedCleanupRef.current = () => video.removeEventListener("seeked", onSeeked);

    try {
      video.currentTime = target;
    } catch {
      finish();
      return;
    }

    // Release UI immediately if the browser never dispatches seeked.
    seekCommitTimerRef.current = setTimeout(() => finish(), 2800);
  };

  const previewSeekFromPointer = (clientX: number) => {
    const el = progressRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const available = progressDragWindowRef.current || (
      isLiveStream ? normalizeDvrWindow(getAvailableSeekWindow().start, getAvailableSeekWindow().end, 12 * 60 * 60)
        : normalizeDvrWindow(0, Number(displayDuration || 0))
    );
    if (!available) return null;
    const target = seekTargetFromRatio(available, ratio, isLiveStream);
    if (target === null) return null;
    pendingSeekTargetRef.current = target;
    setDisplayCurrent(target);
    if (isLiveStream) setShowGoLive(target < available.end - 3);
    return target;
  };

  const handleProgressPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const range = getAvailableSeekWindow();
    const window = isLiveStream ? normalizeDvrWindow(range.start, range.end, 12 * 60 * 60)
      : normalizeDvrWindow(0, Number(displayDuration || range.end));
    // Do not capture pointer when the live origin has no seekable DVR history.
    if (!window || (isLiveStream && window.end - window.start < 2)) return;
    e.preventDefault();
    e.stopPropagation();
    const video = videoRef.current;
    wasPlayingBeforeSeekRef.current = Boolean(video && !video.paused);
    progressDragWindowRef.current = window;
    progressDraggingRef.current = true;
    setIsDragging(true);
    setSeekRangeStart(window.start);
    setSeekRangeEnd(window.end);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    previewSeekFromPointer(e.clientX);
  };

  const handleProgressPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!progressDraggingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    previewSeekFromPointer(e.clientX);
  };

  const handleProgressPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!progressDraggingRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const target = previewSeekFromPointer(e.clientX) ?? pendingSeekTargetRef.current;
    progressDraggingRef.current = false;
    progressDragWindowRef.current = null;
    setIsDragging(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    if (target != null) commitSeek(target, wasPlayingBeforeSeekRef.current);
  };

  const handleProgressPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!progressDraggingRef.current) return;
    progressDraggingRef.current = false;
    progressDragWindowRef.current = null;
    pendingSeekTargetRef.current = null;
    setIsDragging(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    const video = videoRef.current;
    if (video) setDisplayCurrent(video.currentTime);
  };

  const seekSliderChange = (e: any) => {
    const uiValue = Number(e.target.value);
    const target = isLiveStream ? seekRangeStart + uiValue : uiValue;
    setDisplayCurrent(target);
    pendingSeekTargetRef.current = target;
  };
  const seekToSlide = (timeInSec: number) => {
    if (isYoutubeVideo) {
      const player = youtubePlayerRef.current;
      try {
        if (player && typeof player.seekTo === "function") {
          player.seekTo(timeInSec, true);
          player.playVideo?.();
        } else {
          setYoutubeSoundNotice("Use the video's timeline controls to seek.");
        }
      } catch { setYoutubeSoundNotice("Use the video's timeline controls to seek."); }
      return;
    }
    commitSeek(timeInSec, true);
  };
  const skip = (sec: number) => {
    const video = videoRef.current;
    if (!video) return;
    const from = pendingSeekTargetRef.current ?? video.currentTime;
    commitSeek(from + sec, !video.paused);
    if (pendingSeekTargetRef.current == null) return;
    const moved = Math.round(pendingSeekTargetRef.current - from);
    if (!moved) return;
    setSkipFeedback(moved);
    if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
    skipTimerRef.current = setTimeout(() => setSkipFeedback(0), 550);
  };
  
  const jumpToLive = () => {
    const video = videoRef.current;
    const player = playerRef.current;
    if (!video) return;

    try {
      const range = getAvailableSeekWindow();
      const safe = normalizeDvrWindow(range.start, range.end, 12 * 60 * 60);
      pendingSeekTargetRef.current = null;
      liveUserRewoundRef.current = false;
      liveStartupSyncUntilRef.current = 0;
      liveStartupSyncAttemptsRef.current = 0;
      setRate(1);
      video.playbackRate = 1;

      if (safe && safe.end - safe.start >= 1) {
        // Seeking to the actual seek-window end works for both true-live
        // streams and EVENT HLS streams that Shaka mislabels as VOD.
        const target = Math.max(safe.start, safe.end - 0.75);
        commitSeek(target, true);
        setShowGoLive(false);
        return;
      }

      // Fallback only when the media element has no valid timeline to target.
      if (player && typeof (player as any).isLive === "function" &&
          (player as any).isLive() &&
          typeof (player as any).goToLive === "function") {
        (player as any).goToLive();
        video.play().catch(() => {});
        setShowGoLive(false);
        return;
      }
      video.play().catch(() => {});
    } catch {}
  };
  
  const fullscreen = async () => {
    // Fullscreen and mobile horizontal-wide zoom share the same expand control.
    if (mobileWideZoom) setMobileWideZoom(false);
    const el = document.getElementById("player-wrapper") as any;
    const video = videoRef.current as any;
    
    window.history.pushState(null, "", window.location.href);

    if (!document.fullscreenElement && !(document as any).webkitFullscreenElement) {
      if (el?.requestFullscreen) {
        await el.requestFullscreen().catch(()=>{});
      } else if (el?.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen().catch(()=>{});
      } else if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen(); 
      }
      try { // @ts-ignore
        if (screen.orientation && screen.orientation.lock) await screen.orientation.lock("landscape"); } catch(e) {}
    } else {
      if (document.exitFullscreen) {
        await document.exitFullscreen().catch(()=>{});
      } else if ((document as any).webkitExitFullscreen) {
        await (document as any).webkitExitFullscreen().catch(()=>{});
      }
      try { // @ts-ignore
        if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch(e) {}
    }
  };

  const zoomOrLandscape = async () => {
    const mobile = typeof window !== "undefined" &&
      window.matchMedia("(max-width: 900px)").matches;
    if (mobile) {
      // A single expand button toggles CSS landscape even when
      // browser orientation locking is unavailable.
      setActivePanel("none");
      setMobileWideZoom(previous => !previous);
      return;
    }
    // Desktop: the same button toggles native fullscreen.
    await fullscreen();
  };

  useEffect(() => {
    if (!mobileWideZoom) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileWideZoom(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileWideZoom]);

  const handleBackBtn = () => {
    if (mobileWideZoom) {
      setMobileWideZoom(false);
      return;
    }
    if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
        if (document.exitFullscreen) {
            document.exitFullscreen().catch(()=>{});
        } else if ((document as any).webkitExitFullscreen) {
            (document as any).webkitExitFullscreen().catch(()=>{});
        }
        try { // @ts-ignore
            if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch(e){}
    } else {
        if (window.history.length > 1) router.back();
        else router.replace("/study");
    }
  };

  const changeVolume = (val: number) => {
    setVolume(val);
    if (videoRef.current) { videoRef.current.volume = val; videoRef.current.muted = val === 0; }
  };

  const clearTap = useCallback(() => {
    if (tapRef.current) clearTimeout(tapRef.current.timer);
    tapRef.current = null;
  }, []);

  const resetVideoPointer = useCallback(() => {
    pressRef.current = null;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
    if (isHoldingRef.current) {
      if (videoRef.current) videoRef.current.playbackRate = prevRateRef.current;
      isHoldingRef.current = false;
      setShowHoldIndicator(false);
    }
  }, []);

  useEffect(() => {
    const cancel = () => {
      resetVideoPointer();
      clearTap();
      if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
      setSkipFeedback(0);
    };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
      cancel();
    };
  }, [clearTap, resetVideoPointer]);

  useEffect(() => {
    const onArrow = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          event.isComposing || progressDraggingRef.current || error || (!isYoutubeVideo && loading) || pressRef.current) return;
      if (event.target instanceof Element &&
          event.target.closest("input, textarea, select, [contenteditable], [role=slider], [role=textbox]")) return;
      const seconds = event.key === "ArrowLeft" ? -10 : event.key === "ArrowRight" ? 10 : 0;
      if (!seconds || (isYoutubeVideo ? !youtubeSoundReady : playbackDeviceMode === "pending")) return;
      event.preventDefault();
      clearTap();
      handleMouseMove();
      if (isYoutubeVideo) youtubeSkip(seconds);
      else skip(seconds);
    };
    document.addEventListener("keydown", onArrow);
    return () => document.removeEventListener("keydown", onArrow);
  });

  // A visible controls overlay is also the picture's hit area. Its children
  // (buttons, scrubber, settings and polls) keep their own interactions.
  const isPicture = (e: React.SyntheticEvent) => e.target === videoRef.current ||
    (e.target instanceof Element && e.target.matches(".video-area, .controls-overlay"));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0 || pressRef.current) return;
    const firstTap = tapRef.current;
    clearTap();
    if (!isPicture(e) || isYoutubeVideo || loading || error || playbackDeviceMode === "pending") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rotated = mobileWideZoom && window.matchMedia("(max-width:900px) and (orientation:portrait)").matches;
    const left = rotated ? e.clientY < rect.top + rect.height / 2 : e.clientX < rect.left + rect.width / 2;
    const direction = left ? -10 : 10;
    const press = { id:e.pointerId, x:e.clientX, y:e.clientY, direction, double:firstTap?.direction === direction };
    pressRef.current = press;
    e.currentTarget.setPointerCapture(e.pointerId);
    holdTimerRef.current = setTimeout(() => {
      const video = videoRef.current;
      if (pressRef.current !== press || !video || video.paused || video.ended) return;
      prevRateRef.current = video.playbackRate;
      video.playbackRate = 2;
      isHoldingRef.current = true;
      setShowHoldIndicator(true);
    }, 300);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const press = pressRef.current;
    if (press?.id === e.pointerId && !isHoldingRef.current &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) > 14) resetVideoPointer();
  };

  const cancelPointer = (e: React.PointerEvent) => {
    if (pressRef.current?.id === e.pointerId) resetVideoPointer();
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const press = pressRef.current;
    if (!press || press.id !== e.pointerId) return;
    const held = isHoldingRef.current;
    resetVideoPointer();
    if (held) return;
    if (press.double) {
      skip(press.direction);
      return;
    }
    // Wait for a second tap before changing play state.
    tapRef.current = { direction:press.direction, timer:setTimeout(() => {
      tapRef.current = null;
      togglePlay();
    }, 290) };
  };

  const applyQuality = (val: string) => {
    const player = playerRef.current; if (!player) return;
    setQuality(val);
    if (val === "auto") { player.configure({ abr: { enabled: true } }); return; }
    const tracks = (player.getVariantTracks?.() || []).filter((t: any) => Number(t?.height) === Number(val));
    if (tracks.length) {
      tracks.sort((a: any, b: any) => Number(b.bandwidth) - Number(a.bandwidth));
      player.configure({ abr: { enabled: false } });
      player.selectVariantTrack(tracks[0], true);
      syncQualities(player);
    }
  };

  const applySpeed = (val: number) => {
    setRate(val);
    if (videoRef.current) videoRef.current.playbackRate = val;
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const speeds = [1, 1.25, 1.5, 2];
    const nextIdx = (speeds.indexOf(rate) + 1) % speeds.length;
    applySpeed(speeds[nextIdx]);
  };

  const handleDownload = () => {
    if (isLiveStream) { alert("Live stream cannot be downloaded."); return; }
    const manifestUri = playerRef.current?.getAssetUri() || "";
    // @ts-ignore
    if (window.AndroidBridge && window.AndroidBridge.downloadVideo) { window.AndroidBridge.downloadVideo(manifestUri, params.title); } 
    else { alert("Downloading will start inside the App!"); }
  };

  function viewPdf(item: Attachment) {
    if (!item.url) return;
    setFileMessage("");
    const bridge = (window as Window & { AndroidBridge?: { openPdf?: (url:string, title:string) => void } }).AndroidBridge;
    try {
      if (bridge?.openPdf) return bridge.openPdf(item.url, item.title);
      if (viewStudyFile(item.url)) return;
    } catch {}
    setFileMessage("Could not open this PDF.");
  }

  async function savePdf(item: Attachment) {
    if (!item.url || downloading) return;
    setDownloading(item.id);
    setFileMessage("");
    const name = /\.pdf$/i.test(item.title) ? item.title : item.title + ".pdf";
    try {
      // Android WebView delegates actual HTTPS file downloads to the APK.
      const nativeDownload = /Android/i.test(navigator.userAgent) && /\bwv\b/i.test(navigator.userAgent);
      const downloadUrl = "/watch/download?" + new URLSearchParams({
        batchId, subjectId, scheduleId, file:new URL(item.url).pathname,
      });
      if (!await downloadStudyFile(downloadUrl, name, !nativeDownload)) {
        setFileMessage("Download failed. Try again or use View to save the PDF.");
      }
    } catch {
      setFileMessage("Could not download this PDF. Try again.");
    } finally {
      setDownloading("");
    }
  }

  const missingIds = !params.sourceUrl && (!params.parentId || !effectiveScheduleId);
  const choosingDevice = !isYoutubeVideo && !error && !missingIds && !params.sourceUrl &&
    playbackKind === "recorded" && playbackDeviceMode === "pending" && mediaProbeReady;
  const waiting = !isYoutubeVideo && !error && !missingIds && !choosingDevice &&
    (playbackKind === "checking" || playbackDeviceMode === "pending" || !videoPayload || loading || isBuffering);

  // Permit a slow connection to recover while offering an explicit restart.
  useEffect(() => {
    setTimedOut(false);
    if (!waiting) return;
    const timer = window.setTimeout(() => setTimedOut(true), 25000);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  const problem = missingIds ? "Lecture link incomplete. Reopen the lecture from Study."
    : error || (waiting && timedOut ? "Video is taking too long to load. Check your connection." : "");
  const showStatus = Boolean(waiting || problem);
  const askButton = (
    <button type="button" className="ask-ai" aria-label="Ask AI" title="Ask AI" disabled>
      <span aria-hidden="true">✦</span> Ask AI
    </button>
  );

  return (
    <main className="watch-page" onPointerDownCapture={e => { if (!isPicture(e)) clearTap(); }}
      onMouseMove={handleMouseMove} onMouseLeave={() => setShowControls(false)} onTouchStart={handleMouseMove}>
      <div id="player-wrapper" className={`player-wrapper ${activePanel !== 'none' ? 'panel-open' : ''} ${mobileWideZoom ? 'mobile-landscape-wide' : ''}`}>
        
        {/* ================= VIDEO AREA ================= */}
        <div 
          className={`video-area ${isYoutubeVideo ? "youtube-video-area" : ""} ${audioMode ? "audio-mode" : ""}`} 
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerMove={handlePointerMove}
          onPointerCancel={cancelPointer}
          onLostPointerCapture={cancelPointer}
          onContextMenu={e => { if (!isYoutubeVideo && isPicture(e)) e.preventDefault(); }}
        >
          {choosingDevice && (
            <div className="device-modal-overlay">
              <div className="device-modal" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
                <h2>Select Playback Device</h2>
                <button className="device-btn" onClick={() => selectRecordedDevice("DASH")}>
                  <div className="device-icon"><svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg></div>
                  <div className="device-info"><span className="device-title">Android / Windows</span><span className="device-desc">High Quality Dash Stream</span></div>
                </button>
                <button className="device-btn" onClick={() => selectRecordedDevice("HLS")}>
                  <div className="device-icon"><svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg></div>
                  <div className="device-info"><span className="device-title">iPhone / Mac</span><span className="device-desc">Optimized HLS Stream</span></div>
                </button>
                <button className="device-cancel" onClick={() => {
                  handleBackBtn();
                }}>Cancel</button>
              </div>
            </div>
          )}

          {isYoutubeVideo && (
            <div className="youtube-nav-row" aria-label="Watch navigation">
              <button type="button" className="back-btn" onClick={handleBackBtn}
                title="Back to lectures" aria-label="Back to lectures">
                <svg viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor" fill="none" width="28" height="28">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                </svg>
              </button>
              {error && <div className="youtube-error" role="alert"><span>{error}</span>
                <button type="button" onClick={onRetry}>Retry</button>
              </div>}
            </div>
          )}
          {isYoutubeVideo ? (
            youtubeIframeSrc ? <iframe
              id="pwmax-youtube-watch-player"
              ref={youtubeIframeRef}
              src={youtubeIframeSrc}
              referrerPolicy="strict-origin-when-cross-origin"
              title={params.title}
              className="video-element"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              style={{ border: "none", backgroundColor: "#000" }}
            /> : <div className="video-element" aria-label="Preparing video player" />
          ) : (
            <video ref={videoRef} className="video-element" playsInline preload="auto" />
          )}
          {audioMode && (
            <div className="audio-mode-cover" role="status" aria-live="polite">
              <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor"
                strokeWidth="1.7" aria-hidden="true">
                <path d="M4 15v-4a8 8 0 0 1 16 0v4" />
                <rect x="2.5" y="12.5" width="4.5" height="7" rx="2"/>
                <rect x="17" y="12.5" width="4.5" height="7" rx="2"/>
              </svg>
              <strong>Audio Mode</strong>
              <span>Audio continues playing</span>
            </div>
          )}

          {playbackKind === 'recorded' && !isYoutubeVideo &&
            playbackDeviceMode !== 'pending' &&
            Boolean(videoPayload?.data?.url) &&
            !showStatus &&
            Array.isArray(lecturePolls) &&
            lecturePolls.length > 0 && (
            <button type="button" className={"watch-poll-button" + (pollButtonActive ? " is-active" : "")}
              aria-label={activePanel === 'polls' ? 'Close polls' : 'Open polls'}
              aria-expanded={activePanel === 'polls'}
              aria-controls="pw-watch-side-panel"
              title={activePanel === 'polls' ? 'Close Poll' : 'Open Polls'}
              style={{position:'absolute',right:65,top:18,zIndex:40,width:38,height:36,
                display:'grid',placeItems:'center',border:0,borderRadius:5,cursor:'pointer',
                color:pollButtonActive ? '#fff' : '#252535',
                background:pollButtonActive ? '#4f62ef' : '#fff',
                boxShadow:'0 2px 10px rgba(0,0,0,.3)'}}
              onPointerDown={e => e.stopPropagation()}
              onPointerUp={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                if (activePanel === "polls") {
                  setSelectedPollId(null);
                  setActivePanel("none");
                } else {
                  setActivePanel("polls");
                }
              }}>
              <PwWatchControlIcon name="polls" />
            </button>
          )}
          {isYoutubeVideo && (
            <div className="youtube-watch-toolbar bottom-bar" role="toolbar" aria-label="PW MAX lecture controls">
              <div className="time-row-above youtube-time-row">
                <span className="time-display">{youtubeSoundReady ? `${formatTime(youtubeCurrent)} / ${formatTime(youtubeDuration)}` : "Connecting player..."}</span>
                <button type="button" className="speed-pill" onClick={cycleYoutubeSpeed} title="Playback speed" disabled={!youtubeSoundReady}>{youtubeRate}x</button>
              </div>
              <div className={`progress-container youtube-progress ${!youtubeSoundReady ? "youtube-progress-pending" : ""}`}>
                <div className="progress-bg" />
                <div className="progress-buffer" style={{ width: (youtubeBuffered * 100) + "%" }} />
                <div className="progress-fill" style={{ width: (youtubeDuration > 0 ? Math.min(100, (youtubeCurrent / youtubeDuration) * 100) : 0) + "%" }} />
                <div className="progress-thumb" style={{ left: (youtubeDuration > 0 ? Math.min(100, (youtubeCurrent / youtubeDuration) * 100) : 0) + "%" }} />
                <input className="progress-slider" aria-label="YouTube lecture seek" type="range"
                  min={0} max={Math.max(1, youtubeDuration)} step={0.1}
                  disabled={!youtubeSoundReady || youtubeDuration <= 0}
                  value={Math.min(youtubeCurrent, Math.max(1, youtubeDuration))}
                  onChange={e => youtubeSeek(Number(e.target.value))}
                  style={{ pointerEvents: "auto", cursor: "pointer" }}
                />
              </div>
              <div className="control-row">
                <div className="left-controls">
                  <button className="ctrl-btn" type="button" onClick={toggleYoutubePlay}
                    disabled={!youtubeSoundReady}
                    title={youtubeIsPlaying ? "Pause" : "Play"} aria-label={youtubeIsPlaying ? "Pause" : "Play"}>
                    {youtubeIsPlaying ? (
                      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                    )}
                  </button>
                  <button className="ctrl-btn" type="button" onClick={() => youtubeSkip(-10)} disabled={!youtubeSoundReady} title="Back 10 seconds" aria-label="Back 10 seconds">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 8H2V5"/><path d="M2 8a10 10 0 1 1-1 8"/><text x="7" y="17" fontSize="8" fill="currentColor" stroke="none">10</text></svg>
                  </button>
                  <button className="ctrl-btn" type="button" onClick={() => youtubeSkip(10)} disabled={!youtubeSoundReady} title="Forward 10 seconds" aria-label="Forward 10 seconds">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M19 8h3V5"/><path d="M22 8a10 10 0 1 0 1 8"/><text x="7" y="17" fontSize="8" fill="currentColor" stroke="none">10</text></svg>
                  </button>
                  <div className="volume-group youtube-volume-group">
                    <button className="ctrl-btn" type="button" onClick={toggleYoutubeSound}
                      disabled={!youtubeSoundReady}
                      title={youtubeSoundEnabled ? "Mute" : "Enable sound"} aria-label={youtubeSoundEnabled ? "Mute" : "Enable sound"}>
                      {youtubeVolume > 0 && youtubeSoundEnabled ? (
                        <svg viewBox="0 0 24 24"><path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>
                      ) : (
                        <svg viewBox="0 0 24 24"><path fill="currentColor" d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-2.3 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3z"/></svg>
                      )}
                    </button>
                    <input className="vol-slider" type="range" min={0} max={1} step={0.05}
                      aria-label="YouTube lecture volume" value={youtubeVolume} disabled={!youtubeSoundReady}
                      onChange={e => changeYoutubeVolume(Number(e.target.value))} />
                  </div>
                </div>
                <div className="right-controls">
                  <button className="ctrl-btn" type="button" onClick={toggleAttachments}
                    aria-pressed={activePanel === 'attachments'} aria-label="Attachments" title="Attachments">
                    <PwWatchControlIcon name="threeDots" />
                  </button>
                  {askButton}
                  <button className="ctrl-btn" type="button"
                    onClick={() => setActivePanel(activePanel === 'timeline' ? 'none' : 'timeline')}
                    aria-pressed={activePanel === 'timeline'} aria-label="Timeline" title="Timeline">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>
                  </button>
                  <div className="youtube-settings-anchor" ref={youtubeSettingsAnchorRef}>
                  <button className="ctrl-btn" type="button"
                    onClick={() => { setYoutubeSettingsOpen(!youtubeSettingsOpen); setYoutubeSettingsTab("root"); }}
                    aria-expanded={youtubeSettingsOpen} aria-haspopup="true" aria-controls="youtube-settings-popup" aria-label="Settings" title="Settings">
                    <PwWatchControlIcon name="settings" />
                  </button>
              {youtubeSettingsOpen && (
                <div id="youtube-settings-popup" className="settings-menu youtube-settings-menu" aria-label="PW MAX playback settings">
                  {youtubeSettingsTab === "root" ? (
                    <>
                      <button type="button" onClick={() => setYoutubeSettingsTab("quality")}>Quality <span>Auto ❯</span></button>
                      <button type="button" onClick={toggleYoutubeNativeControls}>
                        YouTube controls <span>{youtubeNativeControls ? "On" : "Off"} ❯</span>
                      </button>
                      <button type="button" onClick={() => setYoutubeSettingsTab("speed")}>Speed <span>{youtubeRate}x ❯</span></button>
                      <button type="button" role="switch" aria-checked={audioMode}
                        aria-label="Audio Mode" onClick={() => setAudioMode(v => !v)}>
                        Audio Mode <span>{audioMode ? "On ✓" : "Off"}</span>
                      </button>
                    </>
                  ) : youtubeSettingsTab === "speed" ? (
                    <>
                      <button type="button" className="back-item" onClick={() => setYoutubeSettingsTab("root")}>❮ Back</button>
                      {youtubeAvailableRates.map(speed => (
                        <button key={speed} type="button" className={youtubeRate === speed ? "active" : ""} disabled={!youtubeSoundReady}
                          onClick={() => { setYoutubePlaybackSpeed(speed); setYoutubeSettingsOpen(false); setYoutubeSettingsTab("root"); }}>{speed}x</button>
                      ))}
                    </>
                  ) : (
                    <>
                      <button type="button" className="back-item" onClick={() => setYoutubeSettingsTab("root")}>❮ Back</button>
                      <div className="youtube-quality-note">
                        Quality and captions are available through YouTube's native settings.
                        {!youtubeNativeControls && (
                          <button type="button" onClick={toggleYoutubeNativeControls}>
                            Show native YouTube controls
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
                  </div>
                  <button className="ctrl-btn watch-expand-button" data-watch-expand type="button"
                    onClick={zoomOrLandscape}
                    aria-label={mobileWideZoom ? "Exit horizontal wide view" : "Expand video"}
                    title={mobileWideZoom ? "Exit horizontal view" : "Horizontal on mobile / Fullscreen on desktop"}>
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
                  </button>
                </div>
              </div>
              {youtubeSoundNotice && <span className="youtube-toolbar-notice" role="status">{youtubeSoundNotice}</span>}
            </div>
          )}
          {showHoldIndicator && !isYoutubeVideo && (<div className="hold-indicator">2× ▶▶</div>)}

          {!isYoutubeVideo && !showStatus && slidePopup && playbackKind === 'recorded' && activePanel !== 'timeline' && (
            <button
              className="slide-popup"
              onClick={(e) => { e.stopPropagation(); setActivePanel('timeline'); }}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
            >
              <img src={slidePopup.url} alt={slidePopup.label} />
              <span>{slidePopup.label} · {formatTime(slidePopup.time)}</span>
            </button>
          )}

          {skipFeedback !== 0 && (
            <div className="skip-feedback" style={{left:skipFeedback < 0 ? "25%" : "75%"}}>
              {skipFeedback > 0 ? "+" : ""}{skipFeedback}s
            </div>
          )}

          {/* Overlay Controls */}
          <div 
            className={`controls-overlay ${isYoutubeVideo ? 'youtube-overlay' : ''} ${(showControls || !playing || showStatus || isYoutubeVideo) ? 'visible' : 'hidden'}`}
          >

            <div className="top-bar">
              <button aria-label="Back" className="back-btn" onClick={handleBackBtn}>
                 <svg viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor" fill="none" style={{width:'28px', height:'28px'}}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                 </svg>
              </button>
              <span className="lecture-title" title={params.title}>{params.title}</span>
              
              <div style={{display:'flex', gap:'10px', alignItems:'center'}}>
                {!isLiveStream && !showStatus && !isYoutubeVideo && (
                   <button className="ctrl-btn dot-menu" onClick={handleDownload} title="Download Video">
                      <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                   </button>
                )}
                <button className="ctrl-btn dot-menu" aria-label="Attachments" title="Attachments" onClick={toggleAttachments} style={{color: activePanel === 'attachments' ? '#7a63ff' : 'white'}}>
                   <PwWatchControlIcon name="threeDots" />
                </button>
              </div>
            </div>

            {!isYoutubeVideo && (problem ? (
              <div className="playback-feedback playback-error" role="alert">
                <p>{problem}</p>
                <button type="button" onClick={onRetry}>Retry</button>
              </div>
            ) : waiting ? (
              <div className="playback-feedback" role="status">
                <div className="goal-goal-spinner" aria-hidden="true" />
                <span>{isBuffering && !loading ? "Buffering…" : "Loading…"}</span>
              </div>
            ) : null)}

            {/* One centered Play control when paused. Pointer events from this
                button never reach the background video tap/play handler. */}
            {!isYoutubeVideo && !playing && playbackDeviceMode !== "pending" && !showStatus && (
              <button type="button" className="video-center-play" aria-label="Play video"
                title="Play" onClick={event => {event.stopPropagation();togglePlay();}}
                onPointerDown={event => event.stopPropagation()}
                onPointerUp={event => event.stopPropagation()}>
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M8 5v14l11-7z"/>
                </svg>
              </button>
            )}
            {/* Custom controls hidden for YouTube videos */}
            {!isYoutubeVideo && (
              <div className="bottom-bar">
                <div className="time-row-above">
                  {isLiveStream ? (
                    showGoLive ? (
                      <div className="live-time-state behind-live">
                        <button className="go-live-inline" onClick={jumpToLive}>Go Live</button>
                        <span className="time-display">{formatTime(livePlaybackElapsed)}</span>
                      </div>
                    ) : (
                      <div className="live-time-state at-live-edge">
                        <span className="live-red-dot" />
                        <span className="time-display">{formatTime(liveTotalElapsed)}</span>
                      </div>
                    )
                  ) : (
                    <span className="time-display">{formatTime(displayCurrent)}</span>
                  )}
                  <button className="speed-pill" onClick={cycleSpeed} title="Change speed">{showHoldIndicator ? 2 : rate}x</button>
                  {!isLiveStream && <span className="time-display duration">{formatTime(displayDuration)}</span>}
                </div>

                <div
                  ref={progressRef}
                  className="progress-container"
                  onPointerDown={handleProgressPointerDown}
                  onPointerMove={handleProgressPointerMove}
                  onPointerUp={handleProgressPointerUp}
                  onPointerCancel={handleProgressPointerCancel}
                >
                  <div className="progress-bg"></div>
                  <div className="progress-buffer" style={{ width: `${bufferPercent}%` }}></div>
                  <div className="progress-fill" style={{ width: `${progressPercent}%` }}></div>
                  <div className="progress-thumb" style={{ left: `${progressPercent}%` }} />
                  <input
                      aria-label={isLiveStream ? 'Live DVR seek' : 'Video seek'}
                      className="progress-slider"
                      type="range"
                      min={0}
                      max={isLiveStream ? liveDuration : (displayDuration || 0)}
                      step="0.1"
                      value={sliderValue}
                      onChange={seekSliderChange}
                      tabIndex={-1}
                      style={{ pointerEvents: 'none' }}
                  />
                </div>
                
                <div className="control-row">
                  <div className="left-controls">
                    <button className="ctrl-btn" type="button" onClick={togglePlay}
                      aria-label={playing ? "Pause video" : "Play video"}
                      title={playing ? "Pause" : "Play"}
                      onPointerDown={e => e.stopPropagation()}
                      onPointerUp={e => e.stopPropagation()}>
                      {playing ? <svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg> 
                              : <svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>}
                    </button>
                    <button className="ctrl-btn skip" title="Back 10 seconds" aria-label="Back 10 seconds" onClick={() => skip(-10)}>
                      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 5V1L7 6l5 5V7a6 6 0 0 1 6 6 6 6 0 0 1-6 6 6 6 0 0 1-6-6H4a8 8 0 0 0 8 8 8 8 0 0 0 8-8 8 8 0 0 0-8-8zm-1.1 11h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82a1.36 1.36 0 0 1-.34.53c-.15.14-.34.25-.56.31a2.15 2.15 0 0 1-.78.11c-.32 0-.6-.04-.84-.11a1.5 1.5 0 0 1-.61-.34 1.34 1.34 0 0 1-.36-.57c-.08-.25-.12-.55-.12-.9V13.8c0-.33.04-.61.12-.85a1.41 1.41 0 0 1 .36-.56c.15-.14.34-.24.57-.31a2.16 2.16 0 0 1 .82-.1c.32 0 .6.03.82.1.23.07.41.17.56.31.15.14.26.33.34.55.08.23.11.51.11.83v1.46zm-1.01-.13v-1.19c0-.32-.05-.55-.13-.7-.09-.15-.24-.22-.44-.22-.21 0-.35.07-.44.22-.09.15-.13.38-.13.7v1.19c0 .31.04.54.13.7.09.15.24.23.44.23.2 0 .35-.08.44-.23.08-.15.13-.39.13-.7z"/></svg>
                    </button>
                    <button className="ctrl-btn skip" title="Forward 10 seconds" aria-label="Forward 10 seconds" onClick={() => skip(10)}>
                      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 13c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8v1.5c3.58 0 6.5 2.92 6.5 6.5S15.58 18 12 18s-6.5-2.92-6.5-6.5S8.42 5 12 5v3l5-5-5-5v3C6.48 1 2 5.48 2 11h2zm6.9 3h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82a1.36 1.36 0 0 1-.34.53c-.15.14-.34.25-.56.31a2.15 2.15 0 0 1-.78.11c-.32 0-.6-.04-.84-.11a1.5 1.5 0 0 1-.61-.34 1.34 1.34 0 0 1-.36-.57c-.08-.25-.12-.55-.12-.9V13.8c0-.33.04-.61.12-.85a1.41 1.41 0 0 1 .36-.56c.15-.14.34-.24.57-.31a2.16 2.16 0 0 1 .82-.1c.32 0 .6.03.82.1.23.07.41.17.56.31.15.14.26.33.34.55.08.23.11.51.11.83v1.46zm-1.01-.13v-1.19c0-.32-.05-.55-.13-.7-.09-.15-.24-.22-.44-.22-.21 0-.35.07-.44.22-.09.15-.13.38-.13.7v1.19c0 .31.04.54.13.7.09.15.24.23.44.23.2 0 .35-.08.44-.23.08-.15.13-.39.13-.7z"/></svg>
                    </button>
                    
                    <div className="volume-group">
                      <button className="ctrl-btn" onClick={() => changeVolume(volume > 0 ? 0 : 1)}>
                        {volume > 0 ? <svg viewBox="0 0 24 24"><path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>
                                    : <svg viewBox="0 0 24 24"><path fill="currentColor" d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>}
                      </button>
                      <input type="range" className="vol-slider" min={0} max={1} step={0.05} value={volume} onChange={(e) => changeVolume(Number(e.target.value))} />
                    </div>
                    
                  </div>

                  <div className="right-controls">
                    {askButton}

                    <button className="ctrl-btn" aria-label="Timeline" title="Timeline" onClick={() => setActivePanel(activePanel === 'timeline' ? 'none' : 'timeline')} style={{color: activePanel === 'timeline' ? '#7a63ff' : 'white'}}>
                      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>
                    </button>

                    <button className="ctrl-btn" onClick={() => setShowSettings(!showSettings)}>
                      <PwWatchControlIcon name="settings" />
                    </button>

                    <button className="ctrl-btn watch-expand-button" data-watch-expand type="button" onClick={zoomOrLandscape}
                      aria-label={mobileWideZoom ? "Exit horizontal wide view" : "Expand video"}
                      title={mobileWideZoom ? "Exit horizontal view" : "Horizontal on mobile / Fullscreen on desktop"}>
                      {mobileWideZoom ? (
                          <svg viewBox="0 0 24 24"><path fill="currentColor" d="M5 5h5v2H7v3H5V5zm12 0h2v5h-2V7h-3V5h3zM5 14h2v3h3v2H5v-5zm12 0h2v5h-5v-2h3v-3z"/></svg>
                      ) : (
                          <svg viewBox="0 0 24 24"><path fill="currentColor" d="M15 3l2.3 2.3-2.89 2.87 1.42 1.42L18.7 6.7 21 9V3zM3 9l2.3-2.3 2.87 2.89 1.42-1.42L6.7 5.3 9 3H3zm6 12l-2.3-2.3 2.89-2.87-1.42-1.42L5.3 17.3 3 15v6zm12-6l-2.3 2.3-2.87-2.89-1.42 1.42 2.89 2.87L15 21h6z"/></svg>
                      )}
                    </button>

                  </div>
                </div>
              </div>
            )}

            {showSettings && !isYoutubeVideo && (
              <div className="settings-menu" onPointerDown={e => e.stopPropagation()}>
                {!showSpeedMenu && !showQualityMenu ? (
                  <>
                    <button onClick={() => setShowQualityMenu(true)}>Quality <span>{quality === "auto" ? "Auto" : `${quality}p`} ❯</span></button>
                    <button onClick={() => setShowSpeedMenu(true)}>Speed <span>{rate}x ❯</span></button>
                    <button type="button" role="switch" aria-checked={audioMode}
                      aria-label="Audio Mode" onClick={() => setAudioMode(v => !v)}>
                      Audio Mode <span>{audioMode ? "On ✓" : "Off"}</span>
                    </button>
                  </>
                ) : showSpeedMenu ? (
                  <>
                    <button className="back-item" onClick={() => setShowSpeedMenu(false)}>❮ Back</button>
                    {[0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3].map(s => (
                      <button key={s} className={rate === s ? 'active' : ''} onClick={() => { applySpeed(s); setShowSettings(false); setShowSpeedMenu(false); }}>{s}x</button>
                    ))}
                  </>
                ) : (
                  <>
                    <button className="back-item" onClick={() => setShowQualityMenu(false)}>❮ Back</button>
                    <button className={quality === "auto" ? 'active' : ''} onClick={() => { applyQuality("auto"); setShowSettings(false); setShowQualityMenu(false); }}>Auto</button>
                    {qualities.map(q => (
                      <button key={q.height} className={quality === String(q.height) ? 'active' : ''} onClick={() => { applyQuality(String(q.height)); setShowSettings(false); setShowQualityMenu(false); }}>{q.label}</button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {activePanel !== 'none' && (
          <div id="pw-watch-side-panel" className={activePanel === 'polls' ? 'side-panel side-panel-polls' : 'side-panel resource-panel'}>
            <div className="panel-head">
              {activePanel === "polls" ? <span>Poll</span> : (
                <div className="resource-switch" role="group" aria-label="Lecture resources">
                  <button type="button" aria-pressed={activePanel === 'timeline'} onClick={() => setActivePanel('timeline')}>
                    <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 10h4m10 0h4M3 14h4m10 0h4"/></svg>
                    Timeline
                  </button>
                  <button type="button" aria-pressed={activePanel === 'attachments'} onClick={() => setActivePanel('attachments')}>
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 11 11 20a6 6 0 0 1-8-9l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 0 1-3-3l9-9"/></svg>
                    Attachments
                  </button>
                </div>
              )}
               <button type="button" className="panel-actions panel-close-button"
                 onClick={() => { setSelectedPollId(null); setActivePanel('none'); }}
                 aria-label="Close panel" title="Close panel">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
                    <path d="M18.3 5.7 16.9 4.3 11.3 9.9 5.7 4.3 4.3 5.7 9.9 11.3 4.3 16.9 5.7 18.3 11.3 12.7 16.9 18.3 18.3 16.9 12.7 11.3z"/>
                  </svg>
               </button>
            </div>

            {activePanel === 'polls' && playbackKind === 'recorded' && (
              <LecturePollPanel
                polls={lecturePolls}
                live={false} loading={false}
                currentTime={displayCurrent}
                selectedId={selectedPollId}
                onSelect={id => {
                  if (id) {
                    autoOpenedPollsRef.current.add(id);
                    startPollClock(id);
                  }
                  setSelectedPollId(id);
                }}
                pollStartedAt={pollStartedAt}
                onSkip={() => {
                  // Skip/Close returns to normal video. It does not create
                  // an answer or restart the original poll's wall clock.
                  setSelectedPollId(null);
                  setActivePanel('none');
                }}
                onSeek={seconds => {
                  if (videoRef.current) {
                    const target = Math.max(0, seconds);
                    videoRef.current.currentTime = target;
                    setDisplayCurrent(target);
                    void videoRef.current.play().catch(() => {});
                  }
                }}
                answers={pollAnswers}
                onAnswer={(pollId, selected, responseSeconds) => {
                  const key = pollStorageKey(params.parentId, params.childId, pollViewerScope(document.cookie));
                  try {
                    const next = writePollAnswer(window.localStorage, key, pollId, selected, responseSeconds);
                    setPollAnswers(next as Record<string, SavedPollAnswer>);
                  } catch {
                    setPollAnswers(previous => previous[pollId] ? previous : {
                      ...previous,
                      [pollId]: { choices:selected, responseSeconds, expiresAt:Date.now() + 7_200_000 }
                    });
                  }
                }}

                onAnswerInteger={(pollId, answer, responseSeconds) => {
                  const key = pollStorageKey(params.parentId, params.childId, pollViewerScope(document.cookie));
                  try {
                    const next = writePollIntegerAnswer(window.localStorage, key, pollId, answer, responseSeconds);
                    setPollAnswers(next as Record<string, SavedPollAnswer>);
                  } catch {
                    setPollAnswers({});
                  }
                }}
                onAnswerNumerical={(pollId, answer, responseSeconds) => {
                  const key = pollStorageKey(params.parentId, params.childId, pollViewerScope(document.cookie));
                  const next = writePollNumericalAnswer(window.localStorage, key, pollId, answer, responseSeconds);
                  setPollAnswers(next as Record<string, SavedPollAnswer>);
                }}
              />
            )}

            {activePanel === 'timeline' && (
              <div className="panel-body timeline-body">
                {slides.length === 0 ? (
                  <p style={{padding: '20px', color: '#aaaab6', textAlign: 'center'}}>No slides available yet.</p>
                ) : (
                  slides.map((slide) => (
                    <div 
                       id={`slide-${slide.id}`} 
                       key={slide.id} 
                       className={`slide-card ${activeSlideId === slide.id ? 'active-slide' : ''}`} 
                       onClick={() => seekToSlide(slide.time)}
                    >
                      <img src={slide.url} alt={slide.label} className="slide-img" loading="lazy" referrerPolicy="no-referrer" />
                      <div className={`slide-badge ${activeSlideId === slide.id ? 'active-badge' : ''}`}>{slide.label}</div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activePanel === 'attachments' && (
              <div className="panel-body attachments-body">
                {fileStatus === "error" ? (
                  <div className="file-message" role="alert">
                    <p>Could not load lecture attachments. Check your connection or reopen this lecture from Study.</p>
                    <button type="button" onClick={() => setFileAttempt(n => n + 1)}>Retry</button>
                  </div>
                ) : fileStatus !== "ready" ? (
                  <div className="file-message file-loading" role="status">
                    <div className="goal-goal-spinner" aria-hidden="true" />Loading attachments…
                  </div>
                ) : attachments.length === 0 ? (
                  <p className="file-message">{unavailableFiles
                    ? "This schedule lists resources without usable links or quiz details. Check access in your account."
                    : "No attachments available."}</p>
                ) : attachments.map(att => (
                  <article key={att.id} className="attachment-card" data-kind={att.kind}>
                    <div className="att-info">
                      <div className="att-kind">{att.kind === "dpp_test" ? "DPP Quiz" : att.kind === "dpp_pdf" ? "DPP PDF" : "Class Notes"}</div>
                      <div className="att-title" title={att.title}>{attachmentLabel(att)}</div>
                      {att.kind === "dpp_test" && (
                        <div className="quiz-stats">{[
                          att.totalQuestions && Number(att.totalQuestions) > 0 ? att.totalQuestions + " questions" : "",
                          att.totalMarks && Number(att.totalMarks) > 0 ? att.totalMarks + " marks" : "",
                          att.durationMinutes && Number(att.durationMinutes) > 0 ? att.durationMinutes + " min" : "",
                        ].filter(Boolean).join(" · ")}</div>
                      )}
                    </div>
                    {att.kind === "dpp_test" ? (
                      <button className="start-dpp" type="button" aria-label={"Start " + att.title}
                        onClick={() => startDpp(att)}>Start</button>
                    ) : (
                      <div className="pdf-buttons">
                        <button type="button" title="View PDF" aria-label={"View " + att.title} onClick={() => viewPdf(att)}>
                          <StudyEyeIcon />
                        </button>
                        <button type="button" title="Download PDF" aria-label={"Download " + att.title}
                          disabled={Boolean(downloading)} aria-busy={downloading === att.id}
                          onClick={() => void savePdf(att)}>
                          {downloading === att.id ? <span role="status">…</span> : <StudyDownloadIcon />}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
                {fileMessage && <p className="file-message" role="alert">{fileMessage}</p>}
              </div>
            )}

          </div>
        )}
      </div>

      <style jsx>{`
        :global(body) { margin: 0; background: #000; overflow: hidden; overscroll-behavior-y: none; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
        .watch-page { width: 100vw; height: 100dvh; display: flex; flex-direction: column; background: #000; color: white; overflow: hidden;}
        .player-wrapper { display: flex; flex-direction: row; width: 100%; height: 100%; overflow: hidden; transition: all 0.3s ease; background: #000; }
        .video-area { flex: 1; position: relative; background: #000; display:flex; align-items:center; justify-content:center; cursor: default; overflow: hidden; }
        
        .video-element { width: 100%; height: 100%; object-fit: contain; transition: transform 0.3s ease-in-out; }
        /* Audio Mode hides the picture WITHOUT detaching or pausing the media
           element. This is audio-only display, not an audio-only data stream. */
        .video-area.audio-mode .video-element {
          opacity:0;pointer-events:none;
        }
        .audio-mode-cover {
          position:absolute;inset:0;z-index:2;
          display:flex;flex-direction:column;align-items:center;justify-content:center;
          gap:7px;color:#d7ccff;background:#0b0a11;
          pointer-events:none;text-align:center;
        }
        .audio-mode-cover strong {color:#fff;font-size:16px;font-weight:750}
        .audio-mode-cover span {font-size:11px;color:#b1abc4}
        .audio-mode-cover svg {color:#9b87fa;flex-shrink:0}
        /* PW MAX chrome occupies its own space, never obscuring the native YouTube player. */
        .video-area.youtube-video-area { display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch; }
        .youtube-video-area .video-element { flex: 1 1 auto; height: 0; min-height: 0; width: 100%; }
        /* Native YouTube iframe stays unobstructed; outside controls match DASH/HLS. */
        .youtube-nav-row { flex:0 0 42px; width:100%; display:flex; align-items:center; justify-content:flex-start; padding:0 17px; background:#000; color:#fff; }
        .youtube-nav-row .back-btn { width:38px; height:38px; }
        .youtube-watch-toolbar.bottom-bar { flex:0 0 auto; width:100%; min-width:0; display:flex; flex-direction:column; gap:7px; padding:8px 20px 13px; background:#050505; color:#fff; border-top:1px solid #262626; }
        .youtube-watch-toolbar .youtube-time-row { margin-bottom:0; padding-left:5px; display:flex; align-items:center; gap:10px; }
        .youtube-watch-toolbar .youtube-progress { flex:0 0 22px; width:100%; cursor:pointer; }
        .youtube-watch-toolbar .youtube-progress .progress-bg { background:rgba(122,99,255,.23); }
        .youtube-watch-toolbar .youtube-progress .progress-buffer { background:rgba(122,99,255,.46); }
        .youtube-watch-toolbar .youtube-progress-pending .progress-thumb { display:none; }
        .youtube-watch-toolbar .ctrl-btn:disabled,
        .youtube-watch-toolbar .speed-pill:disabled { opacity:.38; cursor:not-allowed; transform:none; }
        .youtube-watch-toolbar .youtube-progress input:disabled { cursor:not-allowed !important; }
        .youtube-watch-toolbar .progress-slider { pointer-events:auto; cursor:pointer; }
        .youtube-watch-toolbar .control-row { width:100%; }
        .youtube-watch-toolbar .ctrl-btn[aria-pressed="true"],
        .youtube-watch-toolbar .ctrl-btn[aria-expanded="true"] { color:#a88cff; }
        .youtube-watch-toolbar .ctrl-btn:hover { color:#d8caff; }
        .youtube-watch-toolbar.bottom-bar { position:relative; z-index:40; overflow:visible; }
        .youtube-settings-anchor { position:relative; display:inline-flex; align-items:center; flex:0 0 auto; z-index:41; }
        .youtube-settings-anchor .youtube-settings-menu.settings-menu {
          position:absolute; bottom:calc(100% + 10px); top:auto; right:0; left:auto;
          margin:0; min-width:200px; width:max-content; max-width:min(290px, calc(100vw - 24px));
          max-height:min(280px, calc(100dvh - 130px)); overflow-y:auto; z-index:50;
          background:rgba(28,28,28,.97); border:1px solid rgba(255,255,255,.13);
          border-radius:8px; box-shadow:0 10px 28px rgba(0,0,0,.55);
        }
        .youtube-settings-menu .youtube-quality-note { padding:11px 15px; font-size:12px; line-height:1.5; color:#c8c8d0; max-width:270px; }
        .youtube-watch-toolbar .youtube-volume-group { flex:0 0 auto; }
        .youtube-watch-toolbar .youtube-volume-group .vol-slider { width:64px; }
        .youtube-watch-toolbar .youtube-volume-group .vol-slider:disabled { opacity:.3; cursor:not-allowed; }
        .youtube-toolbar-notice { display:block; padding:2px 4px 7px; color:#e9c585; font-size:11px; }

        .side-panel { width: 350px; flex-shrink: 0; display: flex; flex-direction: column; background: #ffffff; color: #000; height: 100%; z-index: 30; border-left: 1px solid #eee; position: relative; overflow: hidden; }
        /* Poll gets wider desktop sidebar; other auxiliary panels stay unchanged. */
        @media (min-width: 901px) {
          .side-panel.side-panel-polls { width: 438px; max-width: 47vw; }
        }
        .playback-feedback {
          flex:1; min-height:0; display:flex; flex-direction:column; justify-content:center;
          align-items:center; gap:12px; color:#eeeef8; text-align:center; font-size:14px;
          padding:0 12px; text-shadow:0 1px 4px black;
        }
        .playback-error p { margin:0; max-width:38em; overflow:auto; min-height:0; overflow-wrap:anywhere; }
        .playback-error button, .youtube-error button {
          flex:none; border:0; border-radius:8px; padding:9px 22px; font-weight:600;
          background:#554be5; color:white; cursor:pointer;
        }
        .youtube-error { min-width:0; display:flex; align-items:center; gap:8px; font-size:12px; }
        .youtube-error span { overflow:auto; max-height:38px; }
        .goal-goal-spinner { width: 45px; height: 45px; border-radius: 50%; border: 4px solid rgba(255, 255, 255, 0.2); border-top-color: #7a63ff; animation: spin 1s infinite linear; }
        @keyframes spin { 100% { transform: rotate(360deg); } }
        .video-area:not(.youtube-video-area) { touch-action:manipulation; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
        .hold-indicator, .skip-feedback {
          position:absolute; left:50%; top:18%; transform:translate(-50%,-50%);
          background:rgba(10,10,18,.82); color:white; padding:7px 15px; border-radius:24px;
          font-size:14px; font-weight:600; z-index:25; pointer-events:none;
        }
        .skip-feedback { top:50%; }
        .slide-popup { position:absolute; right:18px; bottom:105px; z-index:19; width:180px; padding:0; overflow:hidden; border-radius:10px; border:1px solid rgba(255,255,255,.2); background:rgba(10,10,10,.92); color:#fff; box-shadow:0 8px 24px rgba(0,0,0,.45); cursor:pointer; text-align:left; }
        .slide-popup img { width:100%; aspect-ratio:16/9; object-fit:cover; display:block; }
        .slide-popup span { display:block; padding:7px 9px; font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .controls-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; transition: opacity 0.3s; background: linear-gradient(rgba(0,0,0,0.6) 0%, transparent 20%, transparent 75%, rgba(0,0,0,0.8) 100%); z-index: 20; }
        .controls-overlay.hidden { opacity: 0; pointer-events: none; }
        .controls-overlay.visible { opacity: 1; pointer-events: auto; }
        .watch-poll-button.is-active .pw-original-watch-icon {
          filter:brightness(0) invert(1);
        }
        .video-center-play {
          position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
          z-index:25;display:grid;place-items:center;
          width:56px;height:56px;border:1px solid rgba(255,255,255,.4);
          border-radius:50%;color:#fff;background:rgba(0,0,0,.52);
          cursor:pointer;touch-action:manipulation;
          backdrop-filter:blur(2px);
        }
        .video-center-play svg {width:34px;height:34px;margin-left:3px}
        .video-center-play:focus-visible {outline:2px solid #a18cff;outline-offset:3px}
        @media (max-width:900px) {
          .video-center-play {width:50px;height:50px;}
          .video-center-play svg {width:29px;height:29px;}
        }
        /* The YouTube iframe owns playback controls. Our old full-screen overlay
           intercepted its red Play button even though the player had loaded. */
        .controls-overlay.youtube-overlay,
        .controls-overlay.youtube-overlay.visible { display: none; pointer-events: none; background: transparent; }
        .lecture-title {
          flex:1; min-width:0; margin:0 12px 0 4px; overflow:hidden;
          white-space:nowrap; text-overflow:ellipsis; font-size:14px;
          font-weight:600; color:white; text-shadow:0 1px 4px #000;
        }
        .top-bar > button, .top-bar > div { flex-shrink:0; }
        .playback-feedback .goal-goal-spinner { flex:none; border-color:#5254ff; border-bottom-color:transparent; }
        .time-row-above .duration { margin-left:auto; padding-right:5px; }
        .time-row-above .speed-pill { background:#5147db; border-radius:5px; font-weight:600; }
        .time-row-above .speed-pill:hover { background:#665ef0; }
        .top-bar { padding: 20px; display: flex; justify-content: space-between; align-items: center; }
        .back-btn { background: transparent; border: none; color: white; width: 40px; height: 40px; cursor: pointer; display:flex; align-items:center; justify-content:center; z-index: 50;}
        .back-btn:hover { background: rgba(255,255,255,0.2); border-radius: 50%;}
        .dot-menu { cursor: pointer; background: transparent; border: none; padding: 5px; display:flex; align-items:center; justify-content:center; transition: transform 0.1s;}
        .dot-menu:hover { transform: scale(1.1); }
        .bottom-bar { padding: 0 20px 20px 20px; display: flex; flex-direction: column; gap: 10px; }
        .time-row-above { display: flex; align-items: center; gap: 10px; margin-bottom: -5px; padding-left: 5px; }
        .time-display { font-size: 13px; font-weight: 500; font-family: monospace; }
        .speed-pill { background: rgba(255,255,255,0.2); border: none; color: white; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: bold; cursor: pointer; transition: background 0.2s; }
        .speed-pill:hover { background: rgba(255,255,255,0.3); }
        .progress-container { position: relative; width: 100%; height: 22px; display: flex; align-items: center; cursor: pointer; touch-action: none; user-select: none; }
        .progress-bg { position: absolute; left: 0; right: 0; height: 4px; background: rgba(255,255,255,0.3); border-radius: 2px; pointer-events: none; }
        .progress-buffer { position: absolute; left: 0; height: 4px; background: rgba(255,255,255,0.6); border-radius: 2px; pointer-events: none; transition: width 0.1s linear; }
        .progress-fill { position: absolute; left: 0; height: 4px; background: #7a63ff; border-radius: 2px; pointer-events: none; transition: width 0.1s linear; }
        .progress-thumb { position:absolute; top:50%; width:14px; height:14px; border-radius:50%; background:#7a63ff; transform:translate(-50%,-50%); box-shadow:0 0 0 3px rgba(122,99,255,.18); pointer-events:none; z-index:3; }
        .progress-slider { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; pointer-events: none; -webkit-appearance: none; }
        .progress-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: #7a63ff; cursor: pointer; }
        .control-row { display: flex; justify-content: space-between; align-items: center; }
        .left-controls, .right-controls { display: flex; align-items: center; gap: 15px; }
        .ctrl-btn { background: transparent; border: none; color: white; width: 32px; height: 32px; cursor: pointer; display:flex; align-items:center; justify-content:center; transition: color 0.2s;}
        .ctrl-btn:hover { transform: scale(1.1); }
        .ctrl-btn svg { width: 24px; height: 24px; }
        /* One original PW SVG per control, no stacked inline fallback.
           Fixed icon box prevents duplicate-looking or shifted images. */
        .pw-original-watch-icon {
          display:block;width:24px;height:24px;
          min-width:24px;max-width:24px;flex:0 0 24px;
          object-fit:contain;pointer-events:none;user-select:none;
        }
        .volume-group { display: flex; align-items: center; gap: 5px; }
        .vol-slider { width: 60px; height: 4px; accent-color: #7a63ff; cursor: pointer; opacity: 0; transition: opacity 0.2s; }
        .volume-group:hover .vol-slider { opacity: 1; }
        .live-time-state { display:flex; align-items:center; gap:8px; min-height:26px; }
        .live-time-state.at-live-edge { color:#fff; }
        .live-red-dot { width:8px; height:8px; border-radius:50%; background:#ff2737; box-shadow:0 0 7px rgba(255,39,55,.7); flex:none; }
        .go-live-inline { background:rgba(24,24,24,.92); color:#fff; border:1px solid rgba(255,255,255,.42); border-radius:4px; padding:5px 10px; font-size:12px; font-weight:600; cursor:pointer; }
        .go-live-inline:hover { background:#252525; }
        .panel-head > span:first-child { min-width:0;flex:1; }
        .settings-menu { position: absolute; bottom: 70px; right: 20px; background: rgba(28,28,28,0.95); border-radius: 8px; padding: 8px 0; min-width: 180px; display: flex; flex-direction: column; overflow: hidden; backdrop-filter: blur(10px); }
        .settings-menu button { background: transparent; border: none; color: white; padding: 10px 16px; text-align: left; cursor: pointer; font-size: 14px; display: flex; justify-content: space-between; }
        .settings-menu button:hover { background: rgba(255,255,255,0.1); }
        .settings-menu button.active { color: #7a63ff; font-weight: bold; }
        .settings-menu button span { color: #aaa; }
        .settings-menu .back-item { border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 5px; color: #ccc; }
        
        .panel-head { padding: 15px 20px; border-bottom: 1px solid #eef0f3; display: flex; justify-content: space-between; align-items: center; font-weight: 700; font-size: 16px; background: #fff; flex-shrink: 0;}
        .panel-actions { display: flex; align-items:center; justify-content:center; gap: 15px; color: #555; cursor: pointer; transition: transform 0.2s; }
        .panel-actions:hover { transform: scale(1.1); }
        .panel-close-button { border:0;background:transparent; padding:5px; min-width:34px;min-height:34px;border-radius:6px; }
        .panel-close-button:hover { background:#f2f1f7; }
        .panel-close-button:focus-visible { outline:2px solid #7358fc;outline-offset:2px; }
        .panel-body { flex: 1; overflow-y: auto; background: #fdfdfd; position: relative;}
        
        .ask-ai {
          flex:none; padding:0 11px; height:32px; white-space:nowrap; cursor:pointer;
          border:1px solid transparent; border-radius:20px; color:white; font:600 13px system-ui;
          background:linear-gradient(#101019,#101019) padding-box,linear-gradient(110deg,#6fdfff,#a887ff,#ff92b9) border-box;
        }
        .ask-ai span { color:#c0aeff; }
        .ask-ai:enabled:hover { background:#5647d9; }
        .ask-ai:disabled { cursor:default; opacity:1; -webkit-text-fill-color:currentColor; }
        .file-message { padding:18px; color:#c5c4d0; text-align:center; }
        .file-message button { padding:8px 16px; border:none; border-radius:8px; cursor:pointer; }
        .file-loading { display:grid; justify-items:center; gap:14px; font-size:14px; }
        .file-loading .goal-goal-spinner { height:26px; width:26px; border-width:3px; }
        .pdf-buttons { display:flex; flex:none; gap:6px; }
        .attachment-card button {
          display:inline-flex; justify-content:center; align-items:center; border-radius:10px;
          background:#272735; border:1px solid #414154; color:#eeeefe; cursor:pointer;
          width:38px; height:38px; padding:0;
        }
        .attachment-card button:hover { background:#42398e; }
        .attachment-card button:disabled { opacity:.65; cursor:wait; }
        .attachment-card button:focus-visible { outline:2px solid #b9afff; outline-offset:2px; }
        .quiz-stats { color:#c2c1d0; font-size:12px; line-height:1.6; }
        .quiz-stats:empty { display:none; }
        .attachment-card .start-dpp { flex:none; width:auto; padding:0 16px; font-weight:600; background:#5548e5; }
        @media (orientation:landscape) and (max-width:640px) {
          .attachments-body .attachment-card { flex-direction:column; align-items:flex-start; }
        }
        @media (max-width:900px) {
          .ask-ai { font-size:11px; height:28px; padding:0 6px; }
          .ask-ai span { display:none; }
          .video-area .youtube-watch-toolbar .youtube-volume-group input.vol-slider { display:none; }
        }
        @media (min-width:901px) and (max-width:1100px) {
          .panel-open .control-row .left-controls, .panel-open .control-row .right-controls { gap:5px; }
        }

        .side-panel.resource-panel { background:#050506; color:#fafafa; border-color:#262632; }
        .resource-panel .panel-head {
          background:#101017; border-color:#282833; padding:10px; gap:6px;
          flex:none; text-transform:none; letter-spacing:normal;
        }
        .resource-panel .panel-close-button { color:#cccbd7; flex:none; width:34px; height:36px; }
        .resource-panel .panel-close-button:hover { background:#30303d; }
        .resource-switch {
          display:flex; flex:1; min-width:0; gap:3px; padding:3px;
          border-radius:12px; background:#13131b; border:1px solid #292936;
        }
        .resource-switch button {
          flex:1; display:flex; align-items:center; justify-content:center; gap:6px;
          padding:0 3px; min-height:36px; background:transparent; color:#cccbd7;
          border:none; border-radius:8px; cursor:pointer; font-size:12px; font-weight:600;
        }
        .resource-switch svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.7; }
        .resource-switch button:hover { background:#282834; }
        .resource-switch button[aria-pressed="true"] { background:#5046df; color:white; }
        .resource-switch button:focus-visible { outline:2px solid white; }
        .resource-panel .panel-body { min-height:0; background:#050506; }
        .resource-panel .attachment-card { color:#f5f5fa; background:#16161f; border-color:#292936; }
        .resource-panel .att-info { min-width:0; overflow-wrap:anywhere; }
        .resource-panel .att-kind { color:#94d6ff; }
        .attachment-card[data-kind="dpp_pdf"] .att-kind { color:#74dfc4; }
        .attachment-card[data-kind="dpp_test"] .att-kind { color:#bcacff; }
        .att-title:empty { display:none; }
        @media (max-width: 900px) {
          .resource-switch svg { display:none; }
          .resource-switch button { font-size:11px; }
          .resource-panel .panel-head { padding:7px 5px; gap:3px; }
          .attachments-body .attachment-card { padding:12px 10px; gap:8px; }
        }
        .timeline-body { padding: 15px; display: flex; flex-direction: column; gap: 15px; background: #f4f5f8;}
        .slide-card { position: relative; background: #000; border-radius: 8px; overflow: hidden; border: 1px solid #ddd; cursor: pointer; transition: all 0.2s; box-shadow: 0 2px 4px rgba(0,0,0,0.05); width: 100%; aspect-ratio: 16/9; flex-shrink: 0; display: flex; align-items: center; justify-content: center;}
        .slide-card:hover { transform: scale(1.02); border-color: #7a63ff; }
        .active-slide { border: 2px solid #7a63ff; box-shadow: 0 0 15px rgba(122,99,255,0.6); transform: scale(1.02); }
        .active-badge { background: #5c4cdb !important; box-shadow: 0 -2px 10px rgba(0,0,0,0.2); }
        .slide-img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .slide-badge { position: absolute; bottom: 0; left: 0; background: #7a63ff; color: white; padding: 4px 10px; font-size: 11px; font-weight: bold; border-top-right-radius: 8px; z-index: 2; transition: background 0.3s;}
        .attachments-body { padding: 10px; display: flex; flex-direction: column; gap: 10px; }
        .attachment-card { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:14px 12px; border:1px solid; border-radius:12px; }
        .att-info { display: flex; flex-direction: column; gap: 4px; }
        .att-title { font-weight: 600; font-size: 14px; line-height: 1.45; }
        .att-kind { font-size:11px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; }

        .device-modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 999999; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(5px); }
        .device-modal { max-height:90dvh; overflow:auto; box-sizing:border-box; background: #1c1c1e; padding: 25px; border-radius: 16px; width: 90%; max-width: 420px; display: flex; flex-direction: column; gap: 15px; border: 1px solid #333; box-shadow: 0 10px 30px rgba(0,0,0,0.8); }
        .device-modal h2 { color: white; text-align: center; font-size: 18px; margin: 0 0 10px 0; font-weight: 600; }
        .device-btn { background: #2c2c2e; border: 1px solid #3a3a3c; border-radius: 12px; padding: 15px; display: flex; align-items: center; gap: 15px; cursor: pointer; transition: all 0.2s; text-align: left; }
        .device-btn:hover { background: #3a3a3c; border-color: #555; }
        .device-icon { width: 44px; height: 44px; background: rgba(122,99,255,0.15); color: #7a63ff; border-radius: 8px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .device-info { display: flex; flex-direction: column; gap: 4px; }
        .device-title { color: white; font-size: 15px; font-weight: 600; }
        .device-desc { color: #8e8e93; font-size: 12px; }
        .device-cancel { background: transparent; border: none; color: #8e8e93; font-size: 14px; cursor: pointer; padding: 10px; margin-top: 5px; transition: color 0.2s; }
        .device-cancel:hover { color: white; }

        :global(#player-wrapper:fullscreen) { width:100vw; height:100vh; background:#000; }
        :global(#player-wrapper:fullscreen) .video-area { width:100vw; height:100vh; }
        :global(#player-wrapper:-webkit-full-screen) { width:100vw; height:100vh; background:#000; }
        @media (max-width: 900px) {
          .slide-popup { width:145px; right:10px; bottom:82px; }
          /* APK/WebView phones have a narrower CSS viewport than desktop.
             The original 20px side padding + 15px gaps could push the final
             expand button outside the video, clipping it completely.
             Fit all four DASH/HLS and five YouTube right-side controls without
             removing any button. Keep the expand icon at the trailing edge. */
          .video-area:not(.youtube-video-area) .bottom-bar,
          .youtube-watch-toolbar.bottom-bar {
            box-sizing:border-box;
            width:100%;
            min-width:0;
            padding-left:8px;
            padding-right:8px;
          }
          .video-area .bottom-bar .control-row {
            display:flex;
            width:100%;
            min-width:0;
            gap:4px;
            justify-content:space-between;
            align-items:center;
          }
          .video-area .bottom-bar .left-controls,
          .video-area .bottom-bar .right-controls {
            display:flex;
            min-width:0;
            flex:0 1 auto;
            align-items:center;
            gap:clamp(1px, .6vw, 4px);
          }
          .video-area .bottom-bar .ctrl-btn {
            flex:0 0 clamp(24px, 7.5vw, 32px);
            width:clamp(24px, 7.5vw, 32px);
            min-width:0;
            height:32px;
            padding:0;
            touch-action:manipulation;
          }
          /* Give the actual Play/Pause button a larger 36px touch target
             without returning to the old toolbar overflow. */
          .video-area .bottom-bar .left-controls > .ctrl-btn:first-child {
            flex:0 0 36px;
            width:36px;
            height:36px;
          }
          .video-area .bottom-bar .ctrl-btn svg {
            width:clamp(19px, 6vw, 24px);
            height:clamp(19px, 6vw, 24px);
            flex:none;
          }
          .video-area .bottom-bar .volume-group {
            flex:0 0 auto;
            min-width:0;
            gap:0;
          }
          .video-area .bottom-bar .volume-group .vol-slider {
            display:none;
          }
          .video-area .bottom-bar .youtube-settings-anchor {
            flex:0 0 clamp(24px, 7.5vw, 32px);
            min-width:0;
          }
          .video-area .bottom-bar [data-watch-expand] {
            flex-shrink:0;
            display:flex !important;
            visibility:visible !important;
            opacity:1 !important;
            color:#fff;
          }
          .video-area .bottom-bar [data-watch-expand] svg {
            width:23px;height:23px;
          }
          /* Horizontal Zoom occupies the landscape viewport, not extra
             portrait height. Playback remains 16:9 (object-fit:contain). */
          .player-wrapper.mobile-landscape-wide {
            position:fixed !important;
            top:0;left:0;right:auto;bottom:auto;
            display:flex !important;flex-direction:row !important;
            margin:0;padding:0;overflow:hidden;
            z-index:9999;background:#000;
            transition:none;
          }
          .player-wrapper.mobile-landscape-wide .video-area {
            width:100% !important;height:100% !important;
            aspect-ratio:auto !important;flex:1 1 auto;
            min-width:0;min-height:0;display:flex;
            position:relative;overflow:hidden;
          }
          .player-wrapper.mobile-landscape-wide .video-element {
            width:100%;height:100%;object-fit:contain;transform:none;
          }
          /* In wide mode the video and selected Timeline/Polls/
             Attachments panel sit side by side, like desktop Watch.
             Do NOT hide the panel: it previously made every panel button
             appear broken while zoomed. */
          .player-wrapper.mobile-landscape-wide .side-panel {
            display:flex !important;
            flex:0 0 clamp(220px, 39%, 320px) !important;
            width:clamp(220px, 39%, 320px) !important;
            max-width:42% !important;
            min-width:0;
            height:100% !important;
            max-height:100% !important;
            position:relative !important;
            inset:auto !important;
            align-self:stretch;
            border-left:1px solid #e9e9ee;
            border-top:0;
            background:#fff;
            z-index:60;
            overflow:hidden;
          }
          .player-wrapper.mobile-landscape-wide .resource-panel { background:#050506; border-color:#262632; }
          .player-wrapper.mobile-landscape-wide.panel-open .video-area {
            flex:1 1 0 !important;
            width:auto !important;
            min-width:0;
            z-index:1;
          }
          .player-wrapper.mobile-landscape-wide .panel-head {
            flex:0 0 auto;
            padding:9px 12px;
            min-height:39px;
            font-size:13px;
          }
          .player-wrapper.mobile-landscape-wide .panel-body {
            min-height:0;
            overflow-y:auto;
          }
          /* Wide player is immersive: don't put the clock/time label
             across the top of the enlarged video. The seek bar and
             playback speed / live controls remain available. */
          .player-wrapper.mobile-landscape-wide .time-row-above .time-display {
            display:none !important;
          }
          .player-wrapper.mobile-landscape-wide .time-row-above {
            margin-bottom:0;
          }
          .player-wrapper.mobile-landscape-wide .top-bar {
            padding:8px 12px;
          }
        }

        @media (max-width: 900px) and (orientation: portrait) {
          /* Rotate the PLAYER container, not the video itself. This turns
             the phone's long dimension into the horizontal viewing width. */
          .player-wrapper.mobile-landscape-wide {
            width:100dvh !important;height:100dvw !important;
            transform-origin:top left;
            transform:rotate(90deg) translateY(-100%);
          }
          .player-wrapper { flex-direction: column; }
          /* Mobile portrait uses a HALF-HEIGHT video stage, as requested:
             - panel closed: keep playback within the upper 50dvh, with
               proportional video and bottom-positioned transport controls;
             - panel open: compact 16:9 video at the top and Timeline/
               Poll/Attachments below. Mobile landscape zoom is unchanged. */
          .video-area { width: 100vw !important; height: auto !important; aspect-ratio: 16/9; min-height: 0; flex: none; position: relative; z-index: 40; margin: 0; padding: 0; background: #000; display: block; }
          .video-element { width: 100%; height: 100%; object-fit:contain; }
          .player-wrapper:not(.panel-open):not(.mobile-landscape-wide) .video-area:not(.youtube-video-area) {
            flex:0 0 50dvh;
            width:100% !important;
            height:50dvh !important;
            max-height:50dvh;
            aspect-ratio:auto;
            display:flex;
            align-items:center;
            justify-content:center;
          }
          .player-wrapper.panel-open:not(.mobile-landscape-wide) .video-area:not(.youtube-video-area) {
            flex:0 0 auto;
            width:100% !important;
            height:auto !important;
            aspect-ratio:16/9;
            display:block;
          }
          .player-wrapper.panel-open:not(.mobile-landscape-wide) .side-panel {
            flex:1 1 auto;
            min-height:0;
            max-height:100%;
            overflow:hidden;
          }
          /* Long speed / quality lists must be scrollable INSIDE the video,
             not clipped above its top edge on 320–442px phones. */
          .player-wrapper:not(.mobile-landscape-wide) .settings-menu {
            z-index:85;
            box-sizing:border-box;
            right:8px;
            bottom:64px;
            min-width:168px;
            max-width:calc(100vw - 16px);
            overflow-x:hidden;
            overflow-y:auto;
            overscroll-behavior:contain;
            -webkit-overflow-scrolling:touch;
          }
          .player-wrapper:not(.panel-open):not(.mobile-landscape-wide) .settings-menu {
            max-height:min(260px, calc(50dvh - 84px));
          }
          .player-wrapper.panel-open:not(.mobile-landscape-wide) .settings-menu {
            max-height:max(76px, calc(100vw * 9 / 16 - 86px));
          }
          .video-area.youtube-video-area { display:flex; height:max(390px, calc(100vw * 9 / 16 + 190px)) !important; aspect-ratio:auto; }
          .player-wrapper.mobile-landscape-wide .video-area { height:100% !important; }
          .youtube-video-area .video-element { flex:1 1 auto; height:0; min-height:200px; }
          .youtube-watch-toolbar.bottom-bar { padding:6px 6px 10px; gap:4px; }
          .youtube-watch-toolbar .left-controls, .youtube-watch-toolbar .right-controls { gap:2px; }
          .youtube-watch-toolbar .ctrl-btn { width:30px; height:30px; flex-shrink:1; }
          .youtube-watch-toolbar .ctrl-btn svg { width:20px; height:20px; }
          .youtube-watch-toolbar .control-row { gap:3px; }
          .youtube-nav-row { padding:0 7px; flex-basis:40px; }
          .youtube-watch-toolbar .youtube-volume-group { gap:2px; }
          .youtube-watch-toolbar .youtube-volume-group .vol-slider { display:block; opacity:1; width:52px; height:12px; }
          .youtube-settings-anchor .youtube-settings-menu.settings-menu { max-height:min(200px, 36dvh); min-width:185px; max-width:calc(100vw - 20px); right:-34px; }
          .side-panel { width: 100vw !important; flex: 1; border-left: none; border-top: 1px solid #333; }
          .vol-slider { display: none; }
          .youtube-watch-toolbar .vol-slider { display:block; }
        }

        @media (max-width: 900px) and (orientation: landscape) {
          .player-wrapper.mobile-landscape-wide {
            width:100vw !important;height:100dvh !important;
            transform:none;
          }
          .player-wrapper.panel-open:not(.mobile-landscape-wide) .resource-panel {
            position:relative; width:clamp(210px, 40vw, 320px); flex:none;
          }
          .player-wrapper.panel-open .video-area { min-width:0; }
          .panel-open .video-area .bottom-bar .control-row { flex-wrap:wrap; }
          .panel-open .video-area .bottom-bar .control-row > div { flex-shrink:0; }
          .side-panel {
              position: absolute;
              right: 0; top: 0; bottom: 0;
              width: 320px;
              max-width: 45vw;
              z-index: 50;
              background: rgba(255,255,255,0.95);
              box-shadow: -5px 0 20px rgba(0,0,0,0.5);
          }
          .vol-slider { display: none; }
          .youtube-watch-toolbar .vol-slider { display:block; opacity:1; width:60px; }
        }
        @media (max-height:420px), (max-width:900px) and (orientation:portrait) {
          .controls-overlay .top-bar { padding:2px 8px; }
          .controls-overlay .bottom-bar { padding-bottom:4px; gap:2px; }
          .playback-feedback { flex-direction:row; gap:8px; font-size:12px; }
          .playback-feedback .goal-goal-spinner { width:20px; height:20px; border-width:3px; }
          .playback-error p { max-height:100%; }
          .playback-error button { padding:7px 14px; }
        }
      `}</style>
    </main>
  );
}

function WatchSession() {
  const [attempt, setAttempt] = useState(0);
  const query = useSearchParams();
  return <WatchVideoInner key={query.toString() + ":" + attempt} onRetry={() => setAttempt(n => n + 1)} />;
}

export default function WatchPage() {
  return (
    <Suspense fallback={
      <main style={{background:"#000", color:"white", height:"100dvh", display:"grid", placeItems:"center"}}>
        <a href="/study" style={{position:"absolute", left:20, top:20, color:"white"}}>← Back</a>
        <span role="status">Loading…</span>
      </main>
    }>
      <WatchSession />
    </Suspense>
  );
}
