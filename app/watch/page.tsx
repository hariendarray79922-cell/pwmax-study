"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { flushXpQueue, queueWatchMinute } from "../../lib/pwmax-xp";
import { classifyWatchMedia } from "../../lib/watch-media-routing.mjs";
import { ensureLiveEventStart, inheritCloudFrontAuthParams } from "../../lib/hls-signed-url.mjs";
import { mediaExpiryMs, msUntilRenewal, canAdoptRenewedMedia, rewriteMediaRequestForRenewal } from "../../lib/playback-authorization-renewal.mjs";
import { youtubeAutoplayEmbedUrl } from "../../lib/youtube-embed.mjs";
import ManualMpdInspector from "./ManualMpdInspector";
import LecturePollPanel, { type LecturePoll, type SavedPollAnswer } from "./LecturePollPanel";
import LivePollPanel from "./LivePollPanel";
import PwWatchControlIcon from "./PwWatchControlIcon";
import { recordedPollHasAnswer, recordedPollClock } from "./lecture-poll-visibility.mjs";
import { pollViewerScope, pollStorageKey, readPollAnswers, writePollAnswer, writePollIntegerAnswer, writePollNumericalAnswer } from "./lecture-poll-storage.mjs";
import { liveChatStorageKey, loadLiveChatCache, saveLiveChatCache } from "./live-chat-cache.mjs";
import { liveChatSyncInterval, liveChatFallbackInterval, liveChatReconnectDelay, liveChatSnapshotBurst } from "./live-chat-refresh.mjs";
import { PW_LIVE_REACTION_FALLBACK, safeLiveReactionItems, livePollMissDecision } from "./live-poll-reactions.mjs";
import { recordedCommentCursor, recordedCommentsHasMore, mergeRecordedCommentPages } from "./recorded-comment-pages.mjs";
import { pwLevelBadgeUrl } from "./pw-badge-assets.mjs";
import { pwProfileTheme } from "./pw-profile-theme.mjs";
import { clampDvrTarget, normalizeDvrWindow, seekTargetFromRatio } from "./live-seek-logic.mjs";

type Quality = { id: number; height: number; bandwidth: number; label: string; active: boolean; };
type ChatMessage = {
  id: string;
  user: string;
  userId?: string;
  avatar?: string;
  text: string;
  time: string;
  sortTs?: number;
  badge1?: number;
  badge2?: number;
  likes?: number;
  isLocal?: boolean;
};
type PwAuthorProfile = { level:number|null; top3:number|null; streak:number|null; xp:number|null; avatar:string };
type Slide = { id: string; url: string; time: number; label: string };
type Attachment = { id: string; title: string; url: string; kind: string };
type LiveReactionPop = { id: number; label: string; x: number };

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

function chatTimeMs(value: unknown) {
  const raw = s(value);
  if (!raw) return 0;
  if (/^\d{10,13}$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n)) return raw.length <= 10 ? n * 1000 : n;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatChatTime(value: unknown, liveMode: boolean) {
  const raw = s(value);
  if (!raw || raw === "now") return "now";
  const ms = chatTimeMs(raw);
  if (!ms) return raw.length > 18 ? "" : raw;

  const d = new Date(ms);
  if (liveMode) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  const today = new Date();
  const sameDay =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();

  return sameDay
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "2-digit", month: "short" });
}

function formatChatRelativeTime(value: unknown) {
  const ms = chatTimeMs(value);
  if (!ms) return s(value) === "now" ? "now" : "";
  const elapsed = Math.max(0,Date.now()-ms);
  if (elapsed < 60_000) return "now";
  if (elapsed < 3_600_000) return Math.floor(elapsed/60_000) + "m";
  if (elapsed < 86_400_000) return Math.floor(elapsed/3_600_000) + "h";
  if (elapsed < 7*86_400_000) return Math.floor(elapsed/86_400_000) + "d";
  return new Date(ms).toLocaleDateString([], {day:"numeric",month:"short"});
}

// Match PW's readable recorded-comment timestamps, while live stays compact.
function formatRecordedCommentTime(value: unknown) {
  const ms = chatTimeMs(value);
  if (!ms) return s(value) === "now" ? "just now" : "";
  const elapsed = Math.max(0,Date.now() - ms);
  if (elapsed < 60_000) return "just now";
  const mins = Math.floor(elapsed/60_000);
  if (mins < 60) return mins === 1 ? "a minute ago" : mins + " minutes ago";
  const hours = Math.floor(elapsed/3_600_000);
  if (hours < 24) return hours === 1 ? "an hour ago" : hours + " hours ago";
  const days = Math.floor(elapsed/86_400_000);
  if (days < 7) return days === 1 ? "a day ago" : days + " days ago";
  return new Date(ms).toLocaleDateString([], {day:"numeric",month:"short"});
}

function chatInitials(name: string) {
  const parts = s(name).split(/\s+/).filter(Boolean);
  if (!parts.length) return "S";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase().slice(0, 2);
}

function stableChatFallbackId(user: string, message: string, time: unknown) {
  const raw = `${user}|${s(message)}|${s(time)}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `chat_${(h >>> 0).toString(36)}`;
}

const SHAKA_CDN = "https://cdn.jsdelivr.net/npm/shaka-player@4.7.1/dist/shaka-player.compiled.min.js";
const LIVE_AUX_POLL_MS = 30_000; // Timeline (slides) refresh
let shakaLoadPromise: Promise<any> | null = null;

function loadShakaFromCdn(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only."));
  const current = (window as any).shaka;
  if (current?.Player) return Promise.resolve(current);
  if (shakaLoadPromise) return shakaLoadPromise;

  shakaLoadPromise = new Promise((resolve, reject) => {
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
    document.head.appendChild(script);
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

function WatchVideoInner() {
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
  const liveAuxSocketRef = useRef<WebSocket | null>(null);
  
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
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
  const videoTapPointerIdRef = useRef<number | null>(null);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatQueueRef = useRef<ChatMessage[]>([]);
  const chatStickToBottomRef = useRef(true);
  const liveChatInitialLoadedRef = useRef(false);
  const liveChatCacheScopeRef = useRef("");
  const liveChatFetchInFlightRef = useRef(false);
  const recordedAuxLoadedRef = useRef(false);
  const recordedSlidesLoadedRef = useRef(false);
  const recordedChatLoadedRef = useRef(false);
  const recordedChatCursorRef = useRef("");
  const recordedChatPagingModeRef = useRef<"cursor" | "page">("cursor");
  const recordedMorePendingRef = useRef(false);
  const recordedPanelWasOpenRef = useRef(false);
  const recordedInitialScrollPendingRef = useRef(true);
  const recordedPaginationScrollRef = useRef<number | null>(null);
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
  // Temporary manual-review flow. Only the user can choose the media device
  // after a successful redacted resolver diagnostic; it grants no media access.
  const [manualDeviceChoice, setManualDeviceChoice] = useState<null | 'pending' | 'DASH' | 'HLS'>(null);
  const [playbackKind, setPlaybackKind] = useState<'checking' | 'live' | 'recorded'>('checking');
  const [detectedLiveStartMs, setDetectedLiveStartMs] = useState<number>(NaN);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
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

  const [activePanel, setActivePanel] = useState<'none' | 'chat' | 'timeline' | 'attachments' | 'polls'>('none');
  const didInitMobileDockRef = useRef(false);
  useEffect(() => {
    // The PW portrait reference starts with video on top and Comments below.
    // Set this ONCE on narrow portrait devices; closing a panel afterward
    // must not repeatedly reopen it. Desktop and landscape are untouched.
    if (didInitMobileDockRef.current) return;
    didInitMobileDockRef.current = true;
    if (typeof window !== "undefined" &&
        window.matchMedia("(max-width: 900px) and (orientation: portrait)").matches) {
      setActivePanel(current => current === "none" ? "chat" : current);
    }
  }, []);
  const [lecturePolls, setLecturePolls] = useState<LecturePoll[]>([]);
  const [lecturePollsLoading, setLecturePollsLoading] = useState(false);
  const [liveRankings, setLiveRankings] = useState<Array<{rank:number;name:string;timeTakenMs:number|null}>>([]);
  const [livePollLoading, setLivePollLoading] = useState(false);
  const [livePollChecked, setLivePollChecked] = useState(false);
  const [livePollError, setLivePollError] = useState("");
  const [liveLeaderboardLoading, setLiveLeaderboardLoading] = useState(false);
  const [liveLeaderboardLoaded, setLiveLeaderboardLoaded] = useState(false);
  const [liveLeaderboardError, setLiveLeaderboardError] = useState("");
  const [lecturePollsError, setLecturePollsError] = useState("");
  const [lecturePollsDiagnostic, setLecturePollsDiagnostic] = useState<{
    vpdStartEvents?:number; parsedPolls?:number; ignoredStarts?:number;
    unmatchedResults?:number; vpdResultEvents?:number; rankedPolls?:number;
  } | null>(null);
  const [selectedPollId, setSelectedPollId] = useState<string | null>(null);
  const [pollAnswers, setPollAnswers] = useState<Record<string, SavedPollAnswer>>({});
  const [pollStartedAt, setPollStartedAt] = useState<Record<string, number>>({});
  const startPollClock = useCallback((id: string) => {
    setPollStartedAt(prev => prev[id] ? prev : {...prev, [id]:Date.now()});
  }, []);
  const autoOpenedPollsRef = useRef<Set<string>>(new Set());
  const closedLivePollsRef = useRef<Set<string>>(new Set());
  const lastLivePollIdRef = useRef("");
  const livePollEmptyCountRef = useRef(0);
  const livePollCheckedRef = useRef(false);
  const livePollRequestPendingRef = useRef(false);
  const liveLeaderboardPendingRef = useRef(false);
  const localReactionIdRef = useRef(0);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [livePinnedChats, setLivePinnedChats] = useState<Array<{id:string;text:string;user:string}>>([]);
  const [chatProfiles, setChatProfiles] = useState<Record<string, PwAuthorProfile>>({});
  const [selectedChatProfile, setSelectedChatProfile] = useState<string | null>(null);
  const mergeChatProfiles = useCallback((rows: unknown) => {
    if (!rows || typeof rows !== "object" || Array.isArray(rows)) return;
    const valid: Record<string, PwAuthorProfile> = {};
    for (const [id, value] of Object.entries(rows)) {
      if (!/^[a-f0-9]{24}$/i.test(id) || !value || typeof value !== "object") continue;
      const p = value as Record<string, unknown>;
      const safe = (v:unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
      const avatar = typeof p.avatar === "string" && p.avatar.startsWith("https://") ? p.avatar : "";
      valid[id.toLowerCase()] = {
        level:safe(p.level),top3:safe(p.top3),streak:safe(p.streak),
        xp:safe(p.xp),avatar
      };
    }
    if (Object.keys(valid).length) setChatProfiles(previous => ({...previous,...valid}));
  }, []);
  const [chatInput, setChatInput] = useState("");
  const [isChatOff, setIsChatOff] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState("");
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [showScrollDown, setShowScrollDown] = useState(false); 
  const [slides, setSlides] = useState<Slide[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [scheduleSlug, setScheduleSlug] = useState(""); 
  const [liveReactionCounts, setLiveReactionCounts] = useState<Record<string, number>>({});
  const [slidePopup, setSlidePopup] = useState<Slide | null>(null);
  const [recordedChatPage, setRecordedChatPage] = useState(1);
  const [hasMoreRecordedComments, setHasMoreRecordedComments] = useState(true);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [reactionPops, setReactionPops] = useState<LiveReactionPop[]>([]);
  const [liveEmojiOptions, setLiveEmojiOptions] = useState<Array<{key:string;label:string}>>(PW_LIVE_REACTION_FALLBACK.map(item => ({...item})));
  
const params = useMemo(() => {
    const batchId = s(search.get("batchId"));
    const childId = s(search.get("childId")) || s(search.get("scheduleId")) || s(search.get("ChildId"));
    return {
      batchId,
      parentId: s(search.get("parentId")) || batchId,
      childId,
      videoId: s(search.get("videoId")) || childId,
      subjectId: s(search.get("subjectId")) || s(search.get("SubjectId")) || "",
      title: s(search.get("title")) || "Class",
      startTime: s(search.get("startTime")),
      routeStatus: s(search.get("status") || search.get("tag")),
      routeLectureType: s(search.get("lectureType")),
      // Test/DPP Solution media is resolved using the exact protected
      // question ID, NOT by guessing that videoId is a lecture scheduleId.
      // Recorded lectures without sourceUrl keep /api/get-video-url.
      sourceUrl: s(search.get("sourceUrl")),
      sourceKind: s(search.get("source")),
    };
  }, [search]);

  // STEP 1 only: on lecture entry, fetch PW schedule metadata.
  // Step 2 is not implemented: do not save, replay, or hand off the response.
  // Existing video playback remains independent.
  useEffect(() => {
    const { parentId, subjectId, childId, sourceUrl, routeLectureType } = params;
    const validId = (value: string) => /^[a-f0-9]{24}$/i.test(value);
    if (sourceUrl || /youtube/i.test(routeLectureType) ||
        !validId(parentId) || !validId(subjectId) || !validId(childId)) return;

    const controller = new AbortController();
    const query = new URLSearchParams({
      batchId: parentId, subjectId, scheduleId: childId,
    });
    void fetch(`https://api-v2.pwmax.live/v1/batches/${parentId}/subject/${subjectId}/schedule/${childId}/schedule-details`, {
  method: "GET", credentials: "include", cache: "no-store",
  signal: controller.signal,
}).catch(() => {
  // Step 1 is independently observable in DevTools Network.
  // Never block the existing player while Step 2 is absent.
});
    return () => controller.abort();
  }, [params.parentId, params.subjectId, params.childId, params.sourceUrl, params.routeLectureType]);

  const liveLeaderboardScopeRef = useRef("");
  liveLeaderboardScopeRef.current = params.parentId + ":" + params.childId;

  const isYoutubeVideo = videoPayload?.data?.urlType === "youtube" || videoPayload?.data?.isYoutube;
  // manualMpd=1 is a separate explicit workflow: first enter/send metadata,
  // then select DASH/HLS. Neither the normal modal nor autoplay may race it.
  const manualMpdFlow = search.get("manualMpd") === "1" && !params.sourceUrl;
  const manualWaitingForReview = manualMpdFlow &&
    (manualDeviceChoice === null || manualDeviceChoice === 'pending');
  const mediaKey = params.parentId + ":" + params.childId + ":" + playbackKind;
  const mediaProbeReady = mediaProbe.key === mediaKey && mediaProbe.finished;

  function onManualReviewComplete() {
    // Stop the existing player and wait for an explicit user device selection.
    signedDashProbeRef.current = null;
    resolvedDirectStreamRef.current = "";
    setVideoPayload(null);
    setError("");
    setPlaybackDeviceMode('pending');
    setManualDeviceChoice('pending');
  }

  function selectManualDevice(mode: 'DASH' | 'HLS') {
    // Start a fresh authorized playback request in the user-selected format.
    signedDashProbeRef.current = null;
    resolvedDirectStreamRef.current = "";
    setVideoPayload(null);
    setError("");
    setManualDeviceChoice(mode);
    setPlaybackDeviceMode(mode);
  }

  function selectRecordedDevice(mode: 'DASH' | 'HLS') {
    // An initial DASH type probe can precede this device modal. Choosing HLS
    // must make a NEW get-video-url?videoContainerType=HLS request, not reuse
    // the DASH payload or merely rename master.mpd in the browser.
    if (mode === 'HLS') signedDashProbeRef.current = null;
    resolvedDirectStreamRef.current = "";
    setVideoPayload(null);
    setError("");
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

  // When switching from a live lecture to a recording, a stale player live
  // flag must never trigger the live-chat scrollIntoView on Recorded Comments.
  // The lecture's explicit LIVE classification is authoritative even when
  // an HLS/DASH player reports its live seek window late or not at all.
  // Otherwise the real PW conversation feed falls into recorded pagination.
  const chatLiveMode = playbackKind === "live" ||
    (playbackKind !== "recorded" && isLiveStream);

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
    setManualDeviceChoice(null);
    setYoutubeNativeControls(false);
    setYoutubeResumeSeconds(null);
    signedDashProbeRef.current = null;
    resolvedDirectStreamRef.current = "";
    setMediaProbe({ key: "", finished: false });
    recordedAuxLoadedRef.current = false;
    recordedSlidesLoadedRef.current = false;
    recordedChatLoadedRef.current = false;
    recordedChatCursorRef.current = "";
    recordedChatPagingModeRef.current = "cursor";
    recordedMorePendingRef.current = false;
    recordedPanelWasOpenRef.current = false;
    recordedInitialScrollPendingRef.current = true;
    liveChatInitialLoadedRef.current = false;
    liveChatFetchInFlightRef.current = false;
    chatStickToBottomRef.current = true;
    lastSlidePopupIdRef.current = "";
    chatQueueRef.current = [];
    setSlides([]);
    setSlidePopup(null);
    setLecturePolls([]);
    setLiveRankings([]);
    setLiveLeaderboardLoading(false);
    setLiveLeaderboardLoaded(false);
    setLiveLeaderboardError("");
    liveLeaderboardPendingRef.current = false;
    setLivePinnedChats([]);
    setLecturePollsLoading(false);
    setLivePollLoading(false);
    setLivePollChecked(false);
    setLivePollError("");
    livePollCheckedRef.current = false;
    livePollRequestPendingRef.current = false;
    setLecturePollsError("");
    setLecturePollsDiagnostic(null);
    setSelectedPollId(null);
    setPollAnswers({});
    setPollStartedAt({});
    autoOpenedPollsRef.current.clear();
    closedLivePollsRef.current.clear();
    lastLivePollIdRef.current = "";
    livePollEmptyCountRef.current = 0;
    setLiveReactionCounts({});
    setReactionPops([]);
    setChatMessages([]);
    setChatProfiles({});
    setSelectedChatProfile(null);
    setRecordedChatPage(1);
    setHasMoreRecordedComments(true);
    setIsChatOff(false);
    setChatLoading(false);
    setChatError("");
    setUnreadChatCount(0);
    setShowScrollDown(false);
    setLiveReactionCounts({});
    setReactionPops([]);
    setIsLiveStream(false);
    setDetectedLiveStartMs(NaN);
    isVODRef.current = false;
    liveEdgeMediaTimeRef.current = 0;
    liveEdgeWallClockRef.current = 0;
    liveUserRewoundRef.current = false;
    liveStartupSyncUntilRef.current = 0;
    liveStartupSyncAttemptsRef.current = 0;
  }, [params.childId]);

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
  // Active LIVE poll must light up the blue PW Poll control even if the
  // learner skips/closes its panel. Its color is based on real active time,
  // not whether the Poll sidebar happens to be selected.
  const livePollVotingNow = playbackKind === "live" && lecturePolls.some(p => {
    const started = Number(pollStartedAt[p.id] || 0);
    const duration = Math.min(3600,Math.max(1,Number(p.votingDurationSeconds)||30));
    return started > 0 && Date.now() < started + duration*1000;
  });
  const pollButtonActive = recordedPollVotingNow || livePollVotingNow;

  // Recorded polls use sanitized provider VPD timeline events.
  useEffect(() => {
    if (playbackKind !== 'recorded' || !params.parentId || !params.childId ||
        isYoutubeVideo) return;
    const controller = new AbortController();
    setLecturePollsLoading(true);
    setLecturePollsError("");
    setLecturePollsDiagnostic(null);
    const q = new URLSearchParams({ batchId: params.parentId, scheduleId: params.childId });
fetch('https://api-v2.pwmax.live/api/recorded-polls?' + q.toString(), {
      cache: 'default', signal: controller.signal
    }).then(async response => {
      let parsedData = await response.json().catch(() => null);
      if (!response.ok || parsedData?.success === false) {
        if (response.status === 404 || response.status === 403 || response.status === 502) {
          parsedData = { success: true, polls: [], diagnostics: null };
        } else {
          const stage = String(parsedData?.errorCode || ("HTTP_" + response.status))
            .replace(/[^A-Z0-9_]/gi, "").slice(0, 60);
          throw Error("Poll timeline could not load (" + stage + ")");
        }
      }
      const rawPolls = Array.isArray(parsedData?.polls)
        ? parsedData.polls
        : Array.isArray(parsedData?.data?.polls)
          ? parsedData.data.polls
          : [];
      const normalizedPolls = rawPolls.map((p: any, idx: number) => ({
        id: String(p?.id || p?.pollId || `poll-${idx + 1}`),
        sequence: Number(p?.sequence ?? p?.pollSeqNumber ?? idx + 1) || (idx + 1),
        type: p?.type || p?.start?.type || "SINGLE",
        options: Array.isArray(p?.options)
          ? p.options
          : Array.isArray(p?.start?.pollOptions)
            ? p.start.pollOptions.map((o: any, i: number) => ({
                id: Number(o?.optionId ?? o?.id ?? i + 1),
                label: String(o?.optionLabel ?? o?.label ?? o?.optionDescription ?? String.fromCharCode(65 + i)),
              }))
            : [],
        startSeconds: Number(p?.startSeconds ?? 0) || 0,
        stopSeconds: p?.stopSeconds ?? null,
        resultSeconds: p?.resultSeconds ?? null,
        correctOptionIds: Array.isArray(p?.correctOptionIds)
          ? p.correctOptionIds
          : Array.isArray(p?.result?.correctOption)
            ? p.result.correctOption
            : [],
        correctNumericAnswer: p?.correctNumericAnswer ?? null,
        votingDurationSeconds: Number(p?.votingDurationSeconds ?? p?.start?.expiryDuration ?? 30) || 30,
        votes: Array.isArray(p?.votes) ? p.votes : [],
        isResultGenerated: Boolean(p?.isResultGenerated ?? p?.result),
      }));
      if (!controller.signal.aborted) {
        setLecturePolls(normalizedPolls);
        const d = parsedData?.diagnostics;
        if (d && typeof d === "object") setLecturePollsDiagnostic({
          vpdStartEvents:Number(d.vpdStartEvents) || 0,
          parsedPolls:Number(d.parsedPolls) || 0,
          ignoredStarts:Number(d.ignoredStarts) || 0,
          unmatchedResults:Number(d.unmatchedResults) || 0,
          vpdResultEvents:Number(d.vpdResultEvents) || 0,
          rankedPolls:Number(d.rankedPolls) || 0
        });
        if (!normalizedPolls.length && d?.vpdStartEvents > 0) {
          setLecturePollsError("VPD has poll events but none were recognized. Check poll diagnostics.");
        }
      }
    }).catch(error => {
      if (!controller.signal.aborted) {
        setLecturePolls([]);
        setLecturePollsError(error instanceof Error ? error.message : "Poll timeline unavailable");
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLecturePollsLoading(false);
    });
    return () => controller.abort();
  }, [params.parentId, params.childId, playbackKind, isYoutubeVideo]);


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

  useEffect(() => {
    let cancelled = false;
    const lower = (v: unknown) => s(v).toLowerCase();

    const idOf = (row: any) =>
      s(
        row?.childId || row?.scheduleId || row?.id || row?._id ||
        row?.raw?.childId || row?.raw?.scheduleId || row?.raw?._id ||
        row?.raw?.videoDetails?._id
      );

    const isLiveRow = (row: any) => {
      const raw = row?.raw || row || {};
      const details =
        raw?.bulkScheduleDetails || raw?.scheduleDetails || raw?.videoDetails ||
        raw?.lectureDetails || raw?.liveDetails || raw;

      const statusText = [
        row?.status, row?.tag, raw?.status, raw?.tag,
        details?.status, details?.tag, details?.scheduleCode,
      ].map(lower).join(" ");

      if (/(^|\s)(live|ongoing|started|in-progress|in_progress)(\s|$)/.test(statusText)) return true;
      if (/(ended|completed|recorded|expired)/.test(statusText)) return false;

      const activeAt = Date.parse(s(details?.classActiveTime || raw?.classActiveTime || row?.startTime || params.startTime));
      const endedAt = Date.parse(s(details?.classEndTime || raw?.classEndTime || row?.endTime));
      const now = Date.now();

      if (Number.isFinite(activeAt) && Number.isFinite(endedAt)) return now >= activeAt - 5 * 60_000 && now <= endedAt + 2 * 60_000;
      if (Number.isFinite(activeAt)) return now >= activeAt - 5 * 60_000 && now <= activeAt + 4 * 60 * 60_000;
      return false;
    };

    const fallbackLikelyLive = () => {
      const explicitStatus = lower(params.routeStatus);
      if (/(^|\s)(live|ongoing|started|in-progress|in_progress)(\s|$)/.test(explicitStatus)) return true;
      if (/(ended|completed|recorded|expired)/.test(explicitStatus)) return false;

      const type = lower(params.routeLectureType);
      if (type.includes("recorded")) return false;

      const startMs = Date.parse(params.startTime);
      if (!Number.isFinite(startMs)) return false;
      const now = Date.now();
      return now >= startMs - 5 * 60_000 && now <= startMs + 4 * 60 * 60_000;
    };

    async function detectPlaybackKind() {
      if (!params.parentId || !params.childId) {
        if (!cancelled) setPlaybackKind('recorded');
        return;
      }

      const explicitStatus = lower(params.routeStatus);
      if (/(^|\s)(live|ongoing|started|in-progress|in_progress)(\s|$)/.test(explicitStatus)) {
        const routeStart = firstFiniteTimeMs(params.startTime);
        if (!cancelled && Number.isFinite(routeStart) && routeStart > 0) {
          setDetectedLiveStartMs(routeStart);
        }
        if (!cancelled) setPlaybackKind('live');
        return;
      }
      if (/(ended|completed|recorded|expired)/.test(explicitStatus)) {
        if (!cancelled) setPlaybackKind('recorded');
        return;
      }

      try {
        const date = (params.startTime && params.startTime.slice(0, 10)) || new Date().toISOString().slice(0, 10);
        const qs = new URLSearchParams({
          batchId: params.parentId,
          batchSubjectId: "",
          startDate: date,
          endDate: date,
          date,
          page: "1",
          _t: String(Date.now()),
        });

        const res = await fetch(`/api/weekly-schedules?${qs.toString()}`, { credentials: 'include', cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        const rows = Array.isArray(json?.items) ? json.items
          : Array.isArray(json?.data) ? json.data
          : Array.isArray(json?.results) ? json.results
          : Array.isArray(json?.data?.items) ? json.data.items
          : Array.isArray(json?.data?.data) ? json.data.data
          : [];
        const match = rows.find((row: any) => idOf(row) === params.childId);

        if (!cancelled && match) {
          const raw = match?.raw || match || {};
          const details =
            raw?.bulkScheduleDetails || raw?.scheduleDetails || raw?.videoDetails ||
            raw?.lectureDetails || raw?.liveDetails || raw;

          const exactStartMs = firstFiniteTimeMs(
            // Match PW's start=<epoch> convention: use the scheduled class
            // start first, with classActiveTime only as a fallback.
            details?.startTime,
            raw?.startTime,
            match?.startTime,
            details?.scheduleStartTime,
            raw?.scheduleStartTime,
            match?.scheduleStartTime,
            details?.scheduledStartTime,
            raw?.scheduledStartTime,
            match?.scheduledStartTime,
            details?.classActiveTime,
            raw?.classActiveTime,
            match?.classActiveTime
          );

          if (Number.isFinite(exactStartMs) && exactStartMs > 0) {
            setDetectedLiveStartMs(exactStartMs);
          }
        }

        if (!cancelled) setPlaybackKind(match ? (isLiveRow(match) ? 'live' : 'recorded') : (fallbackLikelyLive() ? 'live' : 'recorded'));
      } catch {
        if (!cancelled) setPlaybackKind(fallbackLikelyLive() ? 'live' : 'recorded');
      }
    }

    setPlaybackKind('checking');
    setPlaybackDeviceMode('pending');
    void detectPlaybackKind();
    return () => { cancelled = true; };
  }, [params.parentId, params.childId, params.startTime, params.routeStatus, params.routeLectureType, params.title]);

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
    if (playbackKind !== 'live' || manualMpdFlow || manualDeviceChoice !== null || !videoPayload?.data?.url) return;
    const url = lowerUrl(videoPayload.data.url);
    const declared = lowerUrl(videoPayload?.data?.requestedContainerType || videoPayload?.data?.format || videoPayload?.data?.videoContainerType || videoPayload?.data?.containerType);
    setPlaybackDeviceMode(url.includes('.m3u8') || declared.includes('hls') ? 'HLS' : 'DASH');
  }, [playbackKind, videoPayload, manualDeviceChoice, manualMpdFlow]);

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
    if (manualMpdFlow || manualDeviceChoice !== null || params.sourceUrl || playbackKind === 'checking' || playbackDeviceMode !== 'pending' ||
        mediaProbeReady || !params.parentId || !params.childId) return;
    let cancelled = false;
    let redirecting = false;
    const controller = new AbortController();
    async function identifyVideoSource() {
      try {
const requestedContainer = playbackKind === 'live' ? 'HLS' : 'DASH';
        const qs = new URLSearchParams({
          batchId: params.parentId,
          subjectId: params.subjectId,
          scheduleId: params.childId,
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
                comments: Array.isArray(g?.comments) ? g.comments : [],
              },
            }
          : rawJson;
        if (cancelled) return;
        if (response.status === 401 && payload?.adsRequired) {
          redirecting = true;
          window.location.replace('https://pwmax.live/key?next=' + encodeURIComponent(window.location.href));
          return;
        }
if (response.ok && payload?.success) {
          if (Array.isArray(payload?.data?.timeline)) {
            applyTimelineData({ slides: payload.data.timeline });
            recordedSlidesLoadedRef.current = true;
          }
          if (Array.isArray(payload?.data?.comments)) {
            const msgs = normalizeChatRows(payload.data.comments).reverse();
            setChatMessages(msgs.slice(0, 900));
            recordedChatLoadedRef.current = true;
          }
          setLecturePolls(Array.isArray(payload?.data?.recordedPolls) ? payload.data.recordedPolls : []);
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
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') console.warn('Video type lookup unavailable', err);
      } finally {
        if (!cancelled && !redirecting) setMediaProbe({ key: mediaKey, finished: true });
      }
    }
    void identifyVideoSource();
    return () => { cancelled = true; controller.abort(); };
  }, [params.sourceUrl, params.parentId, params.childId, playbackKind,
      playbackDeviceMode, mediaKey, mediaProbeReady, manualDeviceChoice, manualMpdFlow]);

  useEffect(() => {
    if (!params.sourceUrl) return;
    let cancelled = false;

    async function resolveReviewSolutionVideo() {
      const direct = directWatchUrl(params.sourceUrl);
      let playbackUrl = direct.url;

      // The MPD saved by an earlier Preview may be an expired CloudFront URL.
      // Normal lectures refresh by stable IDs through /api/get-video-url.
      // Older solution-video objects may have no IDs, so recover a NEW URL
      // through the submitted student's proof-gated, read-only Preview GET.
      if (params.sourceKind === "test-solution" &&
          !direct.youtube && /\.mpd(?:$|\?)/i.test(playbackUrl)) {
        const batch = s(search.get("batchId"));
        const assessment = s(search.get("testId"));
        const questionId = s(search.get("questionId"));
        let reviewProof = "";
        try {
          reviewProof = sessionStorage.getItem(
            "pwmax:review-grant:v1:" + batch + ":" + assessment
          ) || "";
        } catch {}

        if (!reviewProof || !/^[a-f0-9]{24}$/i.test(batch) ||
            !/^[a-f0-9]{24}$/i.test(assessment) ||
            !/^[a-f0-9]{24}$/i.test(questionId)) {
          if (!cancelled) setVideoPayload({
            success: false,
            message: "Open the solution video from a submitted Test/DPP Review."
          });
          return;
        }
        try {
          const qs = new URLSearchParams({
            batchid: batch, testid: assessment, questionId,
            source: search.get("assessmentKind") === "dpp" ? "dpp" : "batch",
            refresh: "1",
          });
          // The backend verifies this student's Review grant and selects
          // only the matching stored question's private R2 media asset.
          // It returns the same signed proxy format as normal lectures.
          const response = await fetch("/api/testdpp-solution-video-url?" + qs.toString(), {
            method: "GET", credentials: "include", cache: "no-store",
            headers: { accept: "application/json", "x-pwmax-review-proof": reviewProof }
          });
          const body = await response.json().catch(() => null);
          if (cancelled) return;
          const proxied = s(body?.data?.url);
          if (response.ok && body?.success &&
              proxied.startsWith("https://proxy.pwmax.live/stream/")) {
            playbackUrl = proxied;
          } else {
            setVideoPayload({
              success: false,
              message: response.status === 403
                ? "Solution Review authorization expired. Reopen your submitted Test/DPP."
                : s(body?.message) || "A fresh signed solution MPD is not available yet."
            });
            return;
          }
        } catch {
          if (cancelled) return;
          setVideoPayload({
            success: false,
            message: "Could not resolve the authorized solution video. Retry from submitted Review.",
          });
          return;
        }
      }

      if (cancelled) return;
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
    }

    setVideoPayload(null);
    void resolveReviewSolutionVideo();
    return () => { cancelled = true; };
  }, [params.sourceUrl, params.sourceKind, search]);

  // Always declare the normal lecture resolver hook unconditionally. Its
  // body opts out for direct/solution URLs so the hooks order never changes.
  useEffect(() => {
    if (params.sourceUrl) return;
    if (isYoutubeVideo || (manualDeviceChoice === null && resolvedDirectStreamRef.current === mediaKey)) return;
    if (manualWaitingForReview || !params.parentId || !params.childId ||
        playbackKind === 'checking' || manualDeviceChoice === 'pending') return;
    // The shared preflight owns the first live HLS request and first recorded
    // type lookup. Do not race it with a second resolver call.
    if (playbackDeviceMode === 'pending' && !mediaProbeReady) return;
    if (playbackKind === 'recorded' && playbackDeviceMode === 'pending') return;
    let cancelled = false;

    async function requestContainer(container: 'DASH' | 'HLS') {
      const cached = signedDashProbeRef.current;
      if (container === 'DASH' && cached && cached.key === mediaKey && Date.now() - cached.at < 30_000) {
        signedDashProbeRef.current = null;
        return cached.payload;
      }
const qs = new URLSearchParams({
        batchId: params.parentId,
        subjectId: params.subjectId,
        scheduleId: params.childId,
        videoContainerType: container,
        reqTime: Date.now().toString(),
      });
      if (playbackKind === 'live') qs.set('liveMode', '1');
      if (container === 'DASH' && (search.get('dashProbe') === '1' || manualDeviceChoice === 'DASH')) {
        qs.set('dashProbe', '1');
      }
      const apiRes = await fetch(`https://api-v2.pwmax.live/api/resolver?${qs.toString()}`, { credentials: 'include', cache: 'no-store' });
      const rawJson = await apiRes.json().catch(() => ({}));
      const g = rawJson?.getVideoURL || null;
      if (!g) return rawJson;
      const clearKeyPair = g?.clearkey?.kid && g?.clearkey?.key
        ? `${g.clearkey.kid}:${g.clearkey.key}`
        : g?.enc?.pair || null;
      if (Array.isArray(g?.timeline) && g.timeline.length > 0) {
        applyTimelineData({ slides: g.timeline });
        recordedSlidesLoadedRef.current = true;
      }
      if (Array.isArray(g?.comments) && g.comments.length > 0) {
        const msgs = normalizeChatRows(g.comments).reverse();
        setChatMessages(msgs.slice(0, 900));
        recordedChatLoadedRef.current = true;
      }
      if (Array.isArray(g?.recordedPolls) && g.recordedPolls.length > 0) {
        setLecturePolls(g.recordedPolls);
      }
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
          manualDeviceChoice === 'DASH' || manualDeviceChoice === 'HLS'
            ? [manualDeviceChoice]
            : playbackKind === 'live' ? ['HLS', 'DASH']
              : [playbackDeviceMode === 'HLS' ? 'HLS' : 'DASH'];
        let last: any = null;
        for (const container of order) {
          const payload = await requestContainer(container);
          last = payload;
          const rawUrl = s(payload?.data?.url);
          const declared = lowerUrl(payload?.data?.format || payload?.data?.videoContainerType || payload?.data?.containerType);
          // Recorded HLS must really point to an m3u8 playlist. A server
          // label alone cannot turn master.mpd into HLS media.
          const genuineHls = /\.m3u8(?:$|\?)/i.test(rawUrl) ||
            (playbackKind === 'live' && declared.includes('hls'));
          const genuineDash = /\.mpd(?:$|\?)/i.test(rawUrl) || declared.includes('dash');
          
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

          if (manualDeviceChoice === 'DASH' && !genuineDash && payload?.success) {
            last = { success: false, message: 'DASH is not available for this lecture. Select HLS instead.' };
            continue;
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
        if (!cancelled) setVideoPayload(last || {});
      } catch (e) {
        console.error("Pre-fetch failed", e);
      }
    }

    setVideoPayload(null);
    void preFetchUrl();
    return () => { cancelled = true; };
  }, [params.parentId, params.childId, params.sourceUrl, params.sourceKind, playbackKind, playbackDeviceMode, params.routeStatus, isYoutubeVideo, mediaKey, mediaProbeReady, manualDeviceChoice, manualWaitingForReview]);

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

  useEffect(() => {
    const speed = chatLiveMode ? 90 : 350;
    const chatInterval = setInterval(() => {
      if (!chatQueueRef.current.length) return;
      // Live snapshots may contain dozens of new messages. Render the whole
      // burst in ONE React state update, not one bubble every 75ms.
      const incoming = chatQueueRef.current.splice(0, chatLiveMode ? 16 : 1);
      setChatMessages(prev => {
        const ids = new Set(prev.map(row => row.id));
        const fresh = incoming.filter(row => !ids.has(row.id) && (ids.add(row.id), true));
        return fresh.length ? [...prev, ...fresh].slice(chatLiveMode ? -1000 : -500) : prev;
      });

      if (chatLiveMode && activePanel === 'chat') {
        if (chatStickToBottomRef.current) {
          requestAnimationFrame(() => {
            const body = chatBodyRef.current;
            if (body) body.scrollTop = body.scrollHeight;
          });
        } else {
          setUnreadChatCount(n => Math.min(99, n + incoming.length));
          setShowScrollDown(true);
        }
      }
    }, speed);

    return () => clearInterval(chatInterval);
  }, [chatLiveMode, activePanel]);

  const extractChatRows = useCallback((json: any) => {
    if (Array.isArray(json)) return json;
    if (Array.isArray(json?.data)) return json.data;
    if (Array.isArray(json?.data?.comments)) return json.data.comments;
    if (Array.isArray(json?.data?.data)) return json.data.data;
    if (Array.isArray(json?.comments)) return json.comments;
    return [];
  }, []);

  // PW comment author photos are image objects (baseUrl + key), not the
  // gamification profile fields. Only render verified provider/CDN hosts.
  const safePwCommentImage = useCallback((input: unknown): string => {
    if (!input) return "";
    const item = input as any;
    const base = typeof item === "string" ? item :
      typeof item?.baseUrl === "string" ? item.baseUrl : "";
    const key = typeof item?.key === "string" ? item.key.trim() : "";
    const combined = key ? (base || "https://d2bps9p1kiy4ka.cloudfront.net")
      .replace(/\/+$/, "") + "/" + key.replace(/^\/+/, "") : base;
    if (!combined || combined.length > 2048) return "";
    try {
      const url = new URL(combined);
      if (url.protocol !== "https:" || url.username || url.password) return "";
      if (!/(?:^|\.)(?:pw\.live|physicswallah\.com|cloudfront\.net)$/.test(url.hostname)) return "";
      return url.toString();
    } catch { return ""; }
  }, []);

  const normalizeChatRows = useCallback((rows: any[], source: "recorded" | "live" = "recorded"): ChatMessage[] => {
    const mapped = rows.map((c: any, index: number) => {
      const userName =
        c?.createdBy?.name ||
        c?.user?.name ||
        (c?.firstName ? `${c.firstName} ${c.lastName || ''}`.trim() : "") ||
        c?.name ||
        (source === "live" ? (c?.senderName || c?.senderInfo?.username) : "") ||
        "Student";

      const message = s(c?.message || c?.text || c?.comment);
      const rawTime = c?.createdAt || c?.updatedAt || c?.time || c?.timestamp || "";
      // Preserve the original PW recorded-comment mapping verbatim.
      // Live conversation senderInfo is a DIFFERENT schema and must never
      // override recorded streak / level / avatar fields.
      const badge = Number(source === "live"
        ? (c?.senderInfo?.strk ?? c?.badge1 ?? c?.badge)
        : (c?.badge1 ?? c?.badge));
      const badge2 = Number(source === "live"
        ? (c?.senderInfo?.clvl ?? c?.badge2)
        : c?.badge2);
      // Captured PW comment feed calls this field upvoteCount.
      const rawLikes = c?.upvoteCount ?? c?.likeCount ?? c?.likes ??
        c?.totalLikes ?? c?.reactions?.likes;
      const likes = rawLikes == null ? null : Number(rawLikes);
      const explicitId = s(c?._id || c?.id || c?.commentId || c?.messageId);

      return {
        id: explicitId || stableChatFallbackId(userName, message, rawTime || index),
        user: userName,
        userId: s(c?.userId?._id || c?.userId || c?.user_id?._id || c?.user_id ||
          c?.createdBy?._id || c?.user?._id || c?.user?.id ||
          (source === "live" ? (c?.senderInfo?._id || c?.sender) : "") || "").toLowerCase(),
        avatar: safePwCommentImage(c?.createdBy?.image ?? c?.user?.image ??
          (source === "live" ? c?.senderInfo?.imageId : undefined) ?? c?.avatar),
        text: message,
        time: s(rawTime) || "now",
        sortTs: chatTimeMs(rawTime),
        badge1: Number.isSafeInteger(badge) && badge > 0 ? badge : undefined,
        badge2: Number.isSafeInteger(badge2) && badge2 > 0 ? badge2 : undefined,
        likes: likes !== null && Number.isSafeInteger(likes) && likes >= 0 ? likes : undefined,
        isLocal: false,
      } as ChatMessage;
    }).filter((m: ChatMessage) => Boolean(m.text));

    return mapped.sort((a, b) => {
      if (a.sortTs && b.sortTs) return a.sortTs - b.sortTs;
      return 0;
    });
  }, [safePwCommentImage]);

  // Convert the old two HTTP auxiliary feeds into a single watch-page
  // snapshot. Recorded pagination follows the provider's lastSeenId cursor.
  const applyTimelineData = useCallback((json: any) => {
    if (!json) return;
    if (json?.data?.slug) setScheduleSlug(json.data.slug);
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
  // Recorded timeline (slides) loads immediately after applyTimelineData is declared.
  useEffect(() => {
    if (playbackKind !== "recorded" || !params.parentId || !params.childId ||
        isYoutubeVideo || recordedSlidesLoadedRef.current) return;
    const controller = new AbortController();
    const timelineQs = new URLSearchParams({
      batchId: params.parentId,
      scheduleId: params.childId,
      page: "1",
      limit: "100",
    });
    if (params.subjectId) timelineQs.set("subjectId", params.subjectId);

    void fetch(
      "https://api-v2.pwmax.live/api/recorded-timeline?" + timelineQs.toString(),
      { cache: "default", signal: controller.signal }
    )
      .then(async r => (r.ok ? r.json().catch(() => null) : null))
      .then(timelineBody => {
        if (controller.signal.aborted || !timelineBody?.success) return;
        applyTimelineData(timelineBody);
        recordedSlidesLoadedRef.current = true;
      })
      .catch(() => {});

    return () => controller.abort();
  }, [params.parentId, params.childId, params.subjectId, playbackKind, isYoutubeVideo, applyTimelineData]);

  // Preload Attachments for BOTH Recorded and Live lectures so the 3-dots menu opens instantly.
  const attachmentsLoadedKeyRef = useRef("");
  useEffect(() => {
    if (playbackKind === "checking" || !params.parentId || !params.childId) return;
    const scopeKey = `${params.parentId}:${params.childId}:${params.subjectId}:${scheduleSlug}`;
    if (attachmentsLoadedKeyRef.current === scopeKey) return;
    attachmentsLoadedKeyRef.current = scopeKey;
    const controller = new AbortController();
    const qs = new URLSearchParams({
      batchId: params.parentId,
      scheduleId: params.childId,
      subjectId: params.subjectId,
      title: params.title,
      scheduleSlug: scheduleSlug,
    });
    void fetch(`/api/schedule-details?${qs.toString()}`, {
      credentials: "include",
      signal: controller.signal,
    })
      .then(r => (r.ok ? r.json().catch(() => null) : null))
      .then(json => {
        if (!controller.signal.aborted && json?.success && Array.isArray(json.items)) {
          setAttachments(json.items);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) attachmentsLoadedKeyRef.current = "";
      });
    return () => controller.abort();
  }, [playbackKind, params.parentId, params.childId, params.subjectId, params.title, scheduleSlug]);

  const recordedAuxVisible = activePanel === "chat" || activePanel === "timeline";
  // RECORDED: first opening Comments OR Timeline loads both in ONE GET.
  // Switching between the two tabs must NOT abort or repeat the shared GET.
  useEffect(() => {
    if (playbackKind !== "recorded" || chatLiveMode ||
        !recordedAuxVisible ||
        !params.parentId || !params.childId || recordedAuxLoadedRef.current) return;
    const abort = new AbortController();
    let cancelled = false;
    recordedAuxLoadedRef.current = true;
    setChatLoading(true);
    const qs = new URLSearchParams({
      batchId:params.parentId, scheduleId:params.childId,
      page:"1",feed:"comments"
    });
    if (params.subjectId) qs.set("subjectId",params.subjectId);
    if (/^[a-f0-9]{24}$/i.test(params.videoId)) qs.set("videoId",params.videoId);
   const commentsQs = new URLSearchParams({
      targetId: params.childId,
      batchId: params.parentId,
      isPinned: "true",
      page: "1",
      limit: "100",
    });
    const timelineQs = new URLSearchParams({
      batchId: params.parentId,
      subjectId: params.subjectId,
      scheduleId: params.childId,
      page: "1",
      limit: "100",
    });

void fetch(
      "https://api-v2.pwmax.live/api/recorded-comments?" + commentsQs.toString(),
      { cache: "default", signal: abort.signal }
    )
      .then(async r => (r.ok ? r.json().catch(() => null) : null))
      .catch(() => null)
      .then(async commentsBody => {
        if (cancelled) return;
        if (!commentsBody?.success) {
          throw Error("Lecture comments not available");
        }
        if (commentsBody?.success) {
        const mergedProfiles: Record<string, any> = {};
        const rawList = Array.isArray(commentsBody.comments) ? commentsBody.comments : [];
        for (const row of rawList) {
          const uid = s(row?.createdBy?._id || row?.userId || row?.profile?.userId).toLowerCase();
          if (uid && row?.profile && typeof row.profile === "object") {
            mergedProfiles[uid] = {
              level: row.profile.CurrentLevel ?? row.profile.currentLevel ?? null,
              top3: row.profile.inTopThree ?? row.profile.top3 ?? null,
              streak: row.profile.streak ?? null,
              xp: row.profile.totalXp ?? row.profile.xp ?? null,
              avatar: safePwCommentImage(row.createdBy?.image),
            };
          }
        }
        mergeChatProfiles(mergedProfiles);
        const chat = commentsBody;
        const explicitOff = chat.chatEnabled === false || chat?.data?.chatEnabled === false ||
          chat.isChatEnabled === false || chat?.data?.isChatEnabled === false;
        setIsChatOff(Boolean(explicitOff));
        const rawComments = extractChatRows(chat);
        // Match PW's recorded comment feed (latest first, older on Load More).
        const messages = normalizeChatRows(rawComments).reverse();
        recordedChatCursorRef.current = recordedCommentCursor(rawComments);
        recordedChatPagingModeRef.current = recordedChatCursorRef.current ? "cursor" : "page";
        recordedChatLoadedRef.current = true;
        setRecordedChatPage(1);
        // Some valid PW pages have no Mongo cursor, but support page=2.
        setHasMoreRecordedComments(recordedCommentsHasMore(chat,rawComments,messages.length));
        setChatMessages(previous => {
          const locals = previous.filter(row => row.isLocal);
          const localIds = new Set(locals.map(row => row.id));
          return [...locals, ...messages.filter(row => !localIds.has(row.id))].slice(0,900);
        });
        setChatError("");
      } else {
        setChatError("Recorded comments are temporarily unavailable");
      }
    }).catch(error => {
      if (!cancelled) {
        recordedAuxLoadedRef.current = false;
        setChatError(error instanceof Error ? error.message : "Lecture auxiliary data unavailable");
      }
    }).finally(() => {
      if (!cancelled) setChatLoading(false);
    });
    return () => {
      cancelled = true;
      abort.abort();
      // If a tab switch cancels the initial shared GET, allow the next tab
      // to retry instead of leaving the lecture permanently marked as loaded.
      if (!recordedChatLoadedRef.current && !recordedSlidesLoadedRef.current)
        recordedAuxLoadedRef.current = false;
    };
  }, [
    recordedAuxVisible,playbackKind, chatLiveMode,params.parentId,params.childId,params.subjectId,
    params.videoId,applyTimelineData,extractChatRows,normalizeChatRows,mergeChatProfiles
  ]);

  // Keep the authenticated live chat socket running even when Chat/Timeline
  // are closed. This ensures comments arriving while watching video are kept.
  const liveAuxVisible = chatLiveMode && Boolean(params.parentId && params.childId);
  useEffect(() => {
    setLiveEmojiOptions(PW_LIVE_REACTION_FALLBACK.map(item => ({...item})));
    if (!liveAuxVisible) return;
    const controller = new AbortController();
    const q = new URLSearchParams({
      batchId:params.parentId,scheduleId:params.childId
    });
    void fetch("/api/live-reactions?" + q.toString(),{
      credentials:"include",cache:"no-store",signal:controller.signal
    }).then(r => r.ok ? r.json() : null).then(data => {
      if (!controller.signal.aborted && data?.success && Array.isArray(data.emojis))
        setLiveEmojiOptions(safeLiveReactionItems(data.emojis));
    }).catch(() => {});
    return () => controller.abort();
  }, [liveAuxVisible,params.parentId,params.childId]);
  // The socket stays connected when switching between Comments and Timeline.
  // A ref selects what channel to refresh next without reconnecting it.
  const liveChatCacheKey = chatLiveMode
    ? liveChatStorageKey(params.parentId, params.childId) : "";
  // Restore recent messages from this lecture if Chat was closed/reopened.
  // Bounded, device-local cache; no bearer tokens or raw provider responses.
  useEffect(() => {
    if (!liveChatCacheKey) return;
    liveChatCacheScopeRef.current = liveChatCacheKey;
    const cached = loadLiveChatCache(window.localStorage, liveChatCacheKey);
    if (cached.length) {
      liveChatInitialLoadedRef.current = true;
      setChatMessages(existing => {
        const ids = new Set(cached.map(row => row.id));
        return [...cached, ...existing.filter(row => !ids.has(row.id))].slice(-500);
      });
    }
  }, [liveChatCacheKey]);
  useEffect(() => {
    if (!liveChatCacheKey || liveChatCacheScopeRef.current !== liveChatCacheKey ||
        !chatMessages.length) return;
    // Debounce localStorage writes when many comments arrive together.
    const timer = window.setTimeout(() => {
      saveLiveChatCache(window.localStorage, liveChatCacheKey, chatMessages);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [liveChatCacheKey, chatMessages]);
  // Ensure a fresh burst received just before route change/browser close is
  // persisted, even when the 350 ms debounce has not fired yet.
  const liveChatLatestRef = useRef<ChatMessage[]>([]);
  liveChatLatestRef.current = chatMessages;
  useEffect(() => {
    if (!liveChatCacheKey) return;
    const flush = () => {
      if (liveChatCacheScopeRef.current === liveChatCacheKey &&
          liveChatLatestRef.current.length)
        saveLiveChatCache(window.localStorage, liveChatCacheKey, liveChatLatestRef.current);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
    };
  }, [liveChatCacheKey]);

  // Live poll source is fetched by the authorized Worker using the CURRENT
  // lecture schedule ID. No hardcoded poll ID or exposed PW bearer token.
  const applyLivePoll = useCallback((source: any, checked = false) => {
    if (checked || source) {
      livePollCheckedRef.current = true;
      setLivePollChecked(true);
      setLivePollError("");
    }
    if (!source) {
      const next = livePollMissDecision(livePollEmptyCountRef.current, checked, false);
      livePollEmptyCountRef.current = next.misses;
      if (next.clear) {
        // A completed live poll never reappears from a stale cached snapshot.
        if (lastLivePollIdRef.current) closedLivePollsRef.current.add(lastLivePollIdRef.current);
        setLecturePolls(prev => prev.length ? [] : prev);
        setSelectedPollId(null);
        setLiveRankings([]);
        setLiveLeaderboardLoading(false);
        setLiveLeaderboardLoaded(false);
        setLiveLeaderboardError("");
      }
      return;
    }
    if (typeof source.id !== "string" ||
        !/^[a-zA-Z0-9_-]{12,80}$/.test(source.id) ||
        !Array.isArray(source.options) ||
        closedLivePollsRef.current.has(source.id)) return;
    if (lastLivePollIdRef.current && lastLivePollIdRef.current !== source.id) {
      setLiveRankings([]);
      setLiveLeaderboardLoading(false);
      setLiveLeaderboardLoaded(false);
      setLiveLeaderboardError("");
    }
    lastLivePollIdRef.current = source.id;
    livePollEmptyCountRef.current = 0;
    const options = source.options.slice(0,12).filter((o:any)=>
      Number.isSafeInteger(o.id) && typeof o.label === "string");
    const poll: LecturePoll = {
      id:source.id, sequence:Number(source.sequence)||1,
      type:source.type, options, startSeconds:0, stopSeconds:null,
      resultSeconds:null,
      correctOptionIds:source.isResultGenerated===true && Array.isArray(source.correctOptionIds)
        ? source.correctOptionIds.filter((id:any)=>Number.isSafeInteger(id)) : [],
      correctNumericAnswer:source.isResultGenerated===true &&
        typeof source.correctNumericAnswer === "string" ? source.correctNumericAnswer : null,
      votingDurationSeconds:Number(source.votingDurationSeconds)||30,
      votes:[],isResultGenerated:source.isResultGenerated===true
    };
    // Provider may update voting duration/options/result status for the
    // same poll ID. Do not freeze the first snapshot for the whole class.
    setLecturePolls(prev => {
      const last = prev[0];
      return last?.id === poll.id &&
        last.votingDurationSeconds === poll.votingDurationSeconds &&
        last.isResultGenerated === poll.isResultGenerated &&
        JSON.stringify(last.correctOptionIds) === JSON.stringify(poll.correctOptionIds) &&
        last.correctNumericAnswer === poll.correctNumericAnswer &&
        JSON.stringify(last.options) === JSON.stringify(poll.options)
        ? prev : [poll];
    });
    setPollStartedAt(prev => prev[poll.id] ? prev : {
      ...prev,[poll.id]:Number.isFinite(source.startedAtMs) && source.startedAtMs > 0
        ? source.startedAtMs : Date.now()
    });
    if (autoOpenedPollsRef.current.has(poll.id)) return;
    autoOpenedPollsRef.current.add(poll.id);
    setLiveRankings([]);
    // A poll may already have been answered earlier on this device.
    let alreadyAnswered = false;
    try {
      const key=pollStorageKey(params.parentId,params.childId,pollViewerScope(document.cookie));
      const saved=readPollAnswers(window.localStorage,key) as Record<string,SavedPollAnswer>;
      alreadyAnswered=recordedPollHasAnswer(poll,saved[poll.id]);
    } catch {}
    const startedAt = Number.isFinite(source.startedAtMs) && source.startedAtMs > 0
      ? source.startedAtMs : Date.now();
    const stillVoting = Date.now() < startedAt + poll.votingDurationSeconds * 1000;
    // Only interrupt the video for a currently-answerable poll. Historical
    // active-poll API responses must not reopen a finished poll unexpectedly.
    if (!alreadyAnswered && stillVoting) {
      setSelectedPollId(poll.id);
      setActivePanel("polls");
    }
  }, [params.parentId,params.childId]);

  const refreshLivePoll = useCallback(async (showLoading = true): Promise<boolean> => {
    if (playbackKind !== "live" || !params.parentId || !params.childId ||
        livePollRequestPendingRef.current) return false;
    livePollRequestPendingRef.current = true;
    const shouldShowLoading = showLoading || !livePollCheckedRef.current;
    if (shouldShowLoading) setLivePollLoading(true);
    setLivePollError("");
    const scope = params.parentId + ":" + params.childId;
    try {
      const q = new URLSearchParams({
        batchId: params.parentId,
        scheduleId: params.childId
      });
      const response = await fetch("/api/live-poll?" + q.toString(), {
        credentials: "include",
        cache: "no-store"
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true ||
          (data?.checked !== true && !data?.poll)) {
        throw new Error("Live poll status unavailable");
      }
      if (scope !== liveLeaderboardScopeRef.current) return false;
      livePollCheckedRef.current = true;
      setLivePollChecked(true);
      setLivePollError("");
      applyLivePoll(data.poll, data.checked === true);
      return true;
    } catch {
      if (scope === liveLeaderboardScopeRef.current) {
        setLivePollError("Couldn’t check the live poll. Tap Retry.");
      }
      return false;
    } finally {
      if (scope === liveLeaderboardScopeRef.current) {
        livePollRequestPendingRef.current = false;
        if (shouldShowLoading) setLivePollLoading(false);
      }
    }
  }, [playbackKind, params.parentId, params.childId, applyLivePoll]);

  const liveCurrentPoll = playbackKind === "live" ? lecturePolls[0] : null;
  const liveCurrentPollId = liveCurrentPoll?.id || "";
  const liveCurrentPollStarted = liveCurrentPollId ?
    Number(pollStartedAt[liveCurrentPollId] || 0) : 0;
  const liveCurrentPollDuration = liveCurrentPoll?.votingDurationSeconds || 30;

  const fetchLiveLeaderboard = useCallback(async (): Promise<boolean> => {
    if (playbackKind !== "live" || !params.parentId || !params.childId) return false;
    if (liveLeaderboardPendingRef.current) return false;
    liveLeaderboardPendingRef.current = true;
    setLiveLeaderboardLoading(true);
    setLiveLeaderboardError("");
    const scope = params.parentId + ":" + params.childId;
    try {
      const q = new URLSearchParams({
        batchId: params.parentId,
        scheduleId: params.childId,
        leaderboard: "1"
      });
      const response = await fetch("/api/live-poll?" + q.toString(), {
        credentials: "include",
        cache: "no-store"
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true || !Array.isArray(data?.leaderboard) ||
          (data.leaderboardChecked !== true && data.leaderboard.length === 0)) {
        throw new Error("Leaderboard unavailable");
      }
      // Don't let a slow response for an old lecture overwrite the new panel.
      if (scope !== liveLeaderboardScopeRef.current) return false;
      const rows = data.leaderboard.filter((row: any) =>
        row && Number.isSafeInteger(Number(row.rank)) &&
        Number(row.rank) > 0 && typeof row.name === "string" && row.name.trim()
      ).slice(0, 10);
      setLiveRankings(rows);
      setLiveLeaderboardLoaded(true);
      return rows.length > 0;
    } catch {
      if (scope === liveLeaderboardScopeRef.current) {
        setLiveLeaderboardLoaded(true);
        setLiveLeaderboardError("Couldn’t load the official leaderboard. Tap to retry.");
      }
      return false;
    } finally {
      if (scope === liveLeaderboardScopeRef.current) {
        liveLeaderboardPendingRef.current = false;
        setLiveLeaderboardLoading(false);
      }
    }
  }, [playbackKind, params.parentId, params.childId]);

  // Poll rankings are requested after voting closes and are retryable from the
  // Poll panel. Provider ranks remain provider-backed; local practice votes
  // never enter this list.
  useEffect(() => {
    if (!liveCurrentPollId || !liveCurrentPollStarted ||
        liveRankings.length || !params.parentId || !params.childId) return;
    let disposed = false;
    let attempts = 0;
    let timer: ReturnType<typeof setInterval> | null = null;
    const update = async () => {
      if (disposed || attempts >= 6 || document.visibilityState !== "visible" ||
          liveLeaderboardPendingRef.current) return;
      if (Date.now() < liveCurrentPollStarted + liveCurrentPollDuration * 1000) return;
      attempts++;
      const found = await fetchLiveLeaderboard();
      if (found && timer) clearInterval(timer);
      if (attempts >= 6 && timer) clearInterval(timer);
    };
    void update();
    timer = setInterval(() => { void update(); }, 12_000);
    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
    };
  }, [
    liveCurrentPollId, liveCurrentPollStarted, liveCurrentPollDuration,
    liveRankings.length, params.parentId, params.childId, fetchLiveLeaderboard
  ]);

  const liveAuxPanelRef = useRef(activePanel);
  liveAuxPanelRef.current = activePanel;
  const liveChatSeenIdsRef = useRef<Set<string>>(new Set());
  const liveChatRecentBurstRef = useRef(0);
  useEffect(() => {
    liveChatSeenIdsRef.current.clear();
    liveChatRecentBurstRef.current = 0;
  }, [liveChatCacheKey]);
  // LIVE: one authorized browser WebSocket multiplexes both channels.
  // A short-lived ticket is requested through the authenticated same-origin
  // proxy; ticket is carried in a WS subprotocol, not a URL/query string.
  useEffect(() => {
    if (!liveAuxVisible || !params.parentId || !params.childId) return;
    let cancelled = false;
    let socket: WebSocket | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let liveFallbackPending = false;
    let lastFallbackAt = 0;
    const qs = new URLSearchParams({batchId:params.parentId,scheduleId:params.childId,page:"1",feed:"live"});
    if (params.subjectId) qs.set("subjectId",params.subjectId);
    if (/^[a-f0-9]{24}$/i.test(params.videoId)) qs.set("videoId",params.videoId);
    setChatLoading(true);

    const applyLiveSnapshot = (payload: any) => {
      if (cancelled || !payload) return;
      mergeChatProfiles(payload.profiles);
      if (payload.timeline) applyTimelineData(payload.timeline);
      if (payload.chat) {
        const chat = payload.chat;
        if (Array.isArray(chat.pinned)) {
          // Only verified, room-scoped PW pinned messages; never display
          // a hardcoded promotional banner as though it came from class.
          setLivePinnedChats(chat.pinned.slice(0,3).filter((row:any)=>
            row && /^[a-f0-9]{24}$/i.test(row.id) &&
            typeof row.text === "string" && row.text.length > 0 &&
            typeof row.user === "string"));
        }
        setIsChatOff(chat.chatEnabled === false || chat?.data?.chatEnabled === false ||
          chat.isChatEnabled === false || chat?.data?.isChatEnabled === false);
        const messages = normalizeChatRows(extractChatRows(chat), "live");
        // Live-only adaptive pacing; recorded comments retain their own flow.
        liveChatRecentBurstRef.current = liveChatSnapshotBurst(messages,liveChatSeenIdsRef.current);
        if (!liveChatInitialLoadedRef.current) {
          liveChatInitialLoadedRef.current = true;
          setChatMessages(prev => {
            const local = prev.filter(msg => msg.isLocal);
            const existing = new Set(local.map(msg => msg.id));
            const incoming = messages.filter(msg => !existing.has(msg.id)).slice(-1000);
            // Show up to 100 live comments on the first render, matching the
            // provider request limit; keep excess rows queued for smooth render.
            chatQueueRef.current = incoming.slice(100);
            return [...incoming.slice(0,100),...local].slice(-1000);
          });
        } else {
          setChatMessages(prev => {
            const existing = new Set([...prev,...chatQueueRef.current].map(msg => msg.id));
            const incoming = messages.filter(msg => !existing.has(msg.id));
            if (incoming.length) chatQueueRef.current =
              [...chatQueueRef.current,...incoming].slice(-1100);
            return prev;
          });
        }
        setChatError("");
      } else if (payload.errors?.chat) {
        setChatError("Live comments temporarily unavailable");
      }
      setChatLoading(false);
    };

    const runFallback = async () => {
      if (cancelled || liveFallbackPending || document.visibilityState !== "visible") return;
      liveFallbackPending = true;
      try {
        // After WebSocket failure retain one browser request per refresh,
        // but don't fetch slides every time only chat is visible.
        const scopedQs = new URLSearchParams(qs);
        scopedQs.set("scope",liveAuxPanelRef.current === "timeline" ? "timeline" : "chat");
        const response = await fetch("/api/lecture-aux?" + scopedQs.toString(),{
          credentials:"include",cache:"no-store"
        });
        if (!response.ok) throw Error("Snapshot unavailable");
        const body = await response.json();
        if (body.success) applyLiveSnapshot(body);
      } catch {
        if (!cancelled) setChatError("Live connection unavailable; retrying…");
      } finally {
        liveFallbackPending = false;
      }
    };

    const runPollFallback = async () => {
      if(cancelled || document.visibilityState !== "visible")return;
      await refreshLivePoll(false);
    };
    const startFallback = () => {
      if (cancelled || fallbackInterval) return;
      lastFallbackAt = Date.now();
      void runFallback();
      void runPollFallback();
      let lastPollFallback=Date.now();
      fallbackInterval = setInterval(() => {
        if(Date.now()-lastPollFallback >= 5_000){
          lastPollFallback=Date.now();
          void runPollFallback();
        }
        const delay = liveChatFallbackInterval(liveAuxPanelRef.current);
        if (Date.now()-lastFallbackAt >= delay) {
          lastFallbackAt = Date.now();
          void runFallback();
        }
      },1_000);
    };

    // Multi-hour live class: recover a failed WS periodically instead of
    // permanently polling HTTP. One socket carries Chat and Timeline.
    const queueReconnect = () => {
      if (cancelled || retryTimer) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (cancelled) return;
        if (document.visibilityState === "hidden") {
          queueReconnect();
          return;
        }
        void startSocket();
      }, liveChatReconnectDelay(attempts));
    };

    const startSocket = async () => {
      if (cancelled) return;
      attempts++;
      try {
        const ticketResponse = await fetch("/api/lecture-aux-ticket?" + qs.toString(),{
          credentials:"include",cache:"no-store"
        });
        const ticketData = await ticketResponse.json().catch(() => null);
        if (!ticketResponse.ok || !ticketData?.success ||
            typeof ticketData.ticket !== "string") throw Error("No live ticket");
        if (cancelled) return;
        const url = new URL("https://pwmax.live/api/lecture-aux-live");
        for (const [key,value] of qs) url.searchParams.set(key,value);
        url.protocol = "wss:";
        const ws = new WebSocket(url.toString(),[
          "pwmax-live-aux-v1","ticket." + ticketData.ticket
        ]);
        socket = ws;
        liveAuxSocketRef.current = ws;
        // Both onopen watchdog and onmessage update the same liveness clock.
        let lastSnapshotAt = Date.now();
        ws.onopen = () => {
          if (cancelled) return;
          if (fallbackInterval) {clearInterval(fallbackInterval);fallbackInterval=null;}
          setChatError("");
          if (!livePollCheckedRef.current) setLivePollLoading(true);
          let lastSyncAt = Date.now();
          lastSnapshotAt = Date.now();
          // Initial snapshot restores chat and slides, then live chat-only
          // snapshots use an adaptive interval to reduce upstream requests.
          ws.send(JSON.stringify({type:"sync",scope:"all"}));
          ws.send(JSON.stringify({type:"poll"}));
          let lastPollAt=Date.now();
          let lastPanel = liveAuxPanelRef.current;
          interval = setInterval(() => {
            if (cancelled || document.visibilityState !== "visible" ||
                ws.readyState !== WebSocket.OPEN) return;
            const wait = liveChatSyncInterval(liveAuxPanelRef.current,
              liveChatRecentBurstRef.current);
            const now = Date.now();
            // Instant catch-up when the user returns to Chat; same socket.
            if (lastPanel !== liveAuxPanelRef.current) {
              lastPanel = liveAuxPanelRef.current;
              lastSyncAt = 0;
            }
            if(now-lastPollAt >= 5_000){
              lastPollAt=now;
              ws.send(JSON.stringify({type:"poll"}));
            }
            // A connected-but-stalled WS should not leave chat frozen forever.
            // Retry with a fresh ticket, then switch to bounded HTTP fallback.
            if (now-lastSnapshotAt > Math.max(90_000,wait*3)) {
              ws.close(4001, "Live feed timeout");
              return;
            }
            if (now-lastSyncAt < wait) return;
            lastSyncAt = now;
            ws.send(JSON.stringify({type:"sync",scope:liveAuxPanelRef.current === "timeline" ? "timeline" : "chat"}));
          }, 1_000);
        };
        ws.onmessage = (event) => {
          if (cancelled || typeof event.data !== "string") return;
          try {
            const message = JSON.parse(event.data);
            if (message.type === "live-poll") {
              setLivePollLoading(false);
              if (message.checked === true || message.poll) {
                livePollCheckedRef.current = true;
                setLivePollChecked(true);
                setLivePollError("");
              } else {
                setLivePollError("Couldn’t check the live poll. Tap Retry.");
              }
              applyLivePoll(message.poll,message.checked===true);
            } else if (message.type === "live-poll-error") {
              setLivePollLoading(false);
              setLivePollError("Couldn’t check the live poll. Tap Retry.");
            } else if (message.type === "live-profiles") {
              mergeChatProfiles(message.profiles);
            } else if (message.type === "snapshot") {
              if (message.success) {
                attempts = 0;
                // Healthy provider response confirms socket liveness even
                // when no student wrote a new message this interval.
                lastSnapshotAt = Date.now();
              }
              applyLiveSnapshot(message);
            } else if (message.type === "error") {
              setChatLoading(false);
              setChatError("Live chat temporarily unavailable; retrying automatically…");
            }
          } catch {}
        };
        ws.onerror = () => { /* close controls retry/fallback */ };
        ws.onclose = () => {
          if (interval) {clearInterval(interval);interval=null;}
          if (liveAuxSocketRef.current === ws) liveAuxSocketRef.current = null;
          if (cancelled) return;
          setChatLoading(false);
          setLivePollLoading(false);
          if (attempts >= 3) startFallback();
          queueReconnect();
        };
      } catch {
        if (cancelled) return;
        if (attempts >= 3) startFallback();
        queueReconnect();
      }
    };
    const resumeLiveConnection = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      // Reuse the established socket. A resumed lecture needs one quick
      // catch-up snapshot, not another persistent connection.
      if (socket?.readyState === WebSocket.OPEN) {
        try { socket.send(JSON.stringify({type:"sync",scope:"chat"})); } catch {}
        return;
      }
      if (socket?.readyState === WebSocket.CONNECTING) return;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      void startSocket();
    };
    document.addEventListener("visibilitychange",resumeLiveConnection);
    window.addEventListener("online",resumeLiveConnection);
    void startSocket();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange",resumeLiveConnection);
      window.removeEventListener("online",resumeLiveConnection);
      if (socket) socket.close();
      if (liveAuxSocketRef.current === socket) liveAuxSocketRef.current = null;
      if (interval) clearInterval(interval);
      if (fallbackInterval) clearInterval(fallbackInterval);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [
    liveAuxVisible,params.parentId,params.childId,params.subjectId,
    params.videoId,applyTimelineData,normalizeChatRows,extractChatRows,mergeChatProfiles,
    applyLivePoll,refreshLivePoll
  ]);

  const loadMoreRecordedComments = async () => {
    if (chatLiveMode || recordedMorePendingRef.current ||
        !hasMoreRecordedComments || !params.parentId || !params.childId) return;

    recordedMorePendingRef.current = true;
    // If Load More happens while the initial page is settling, stop
    // the open-only reset so pagination cannot jump the viewport.
    recordedInitialScrollPendingRef.current = false;
    setLoadingMoreComments(true);
    const nextPage = recordedChatPage + 1;
    const originalCursor = recordedChatCursorRef.current;
    const wasUsingCursor = recordedChatPagingModeRef.current === "cursor" &&
      Boolean(originalCursor);

    // A cursor is preferred, but PW also has recorded feeds with page numbers
    // and no per-comment Mongo IDs. Never request the unpaged conversation API.
const readPage = async (withCursor: boolean) => {
      const qs = new URLSearchParams({
        targetId: params.childId,
        batchId: params.parentId,
        isPinned: "true",
        page: String(nextPage),
        limit: "100",
      });
      if (withCursor && originalCursor) qs.set("lastSeenId", originalCursor);
      const res = await fetch(
        "https://api-v2.pwmax.live/api/recorded-comments?" + qs.toString(),
        { cache: "default" }
      );
      if (!res.ok) throw new Error("Comments HTTP " + res.status);
      const json = await res.json().catch(() => null);
      if (!json?.success) throw new Error("Comments are temporarily unavailable");
      const rows = extractChatRows(json);
      const profilesMap: Record<string, any> = {};
      for (const row of rows) {
        const uid = s(row?.createdBy?._id || row?.userId || row?.profile?.userId).toLowerCase();
        if (uid && row?.profile && typeof row.profile === "object") {
          profilesMap[uid] = {
            level: row.profile.CurrentLevel ?? row.profile.currentLevel ?? null,
            top3: row.profile.inTopThree ?? row.profile.top3 ?? null,
            streak: row.profile.streak ?? null,
            xp: row.profile.totalXp ?? row.profile.xp ?? null,
            avatar: safePwCommentImage(row.createdBy?.image),
          };
        }
      }
      return {
        json: { ...json, chat: json, profiles: profilesMap },
        rows,
        messages: normalizeChatRows(rows),
      };
    };

    try {
      let result = await readPage(wasUsingCursor);
      const currentIds = new Set(chatMessages.map(row=>row.id));
      let fresh = result.messages.filter(row=>!currentIds.has(row.id));
      // If a cursor is ignored by the upstream, try page-number pagination
      // once before declaring the provider exhausted.
      if (wasUsingCursor && result.rows.length > 0 && fresh.length === 0) {
        result = await readPage(false);
        fresh = result.messages.filter(row=>!currentIds.has(row.id));
        recordedChatPagingModeRef.current = "page";
      }
      if (!result.rows.length) {
        setHasMoreRecordedComments(false);
        setChatError("");
        return;
      }
      if (!fresh.length) {
        // A duplicate upstream page is not proof that older comments ended.
        // Keep Load More available for a retry rather than hiding it forever.
        setChatError("Comments page repeated. Tap Load More to retry.");
        return;
      }

      mergeChatProfiles(result.json.profiles);
      const nextCursor = recordedCommentCursor(result.rows);
      if (!nextCursor || nextCursor === originalCursor)
        recordedChatPagingModeRef.current = "page";
      else if (recordedChatPagingModeRef.current === "cursor")
        recordedChatCursorRef.current = nextCursor;

      // Preserve the viewport before the older page is appended. A layout
      // effect restores this pixel offset AFTER React commits new rows.
      // Load More must NEVER force a jump to the last/newest comment.
      recordedPaginationScrollRef.current = chatBodyRef.current?.scrollTop ?? null;
      chatStickToBottomRef.current = false;
      setChatMessages(prev => mergeRecordedCommentPages(prev,result.messages,900));
      setRecordedChatPage(nextPage);
      setHasMoreRecordedComments(recordedCommentsHasMore(
        result.json.chat,result.rows,
        chatMessages.filter(row=>!row.isLocal).length+fresh.length
      ));
      setChatError("");
    } catch (err: any) {
      setChatError(err?.message || "Could not load more comments");
    } finally {
      recordedMorePendingRef.current = false;
      setLoadingMoreComments(false);
    }
  };

  // Load More appends older rows below the currently visible comments.
  // Restore the exact scroll offset after React commits, independent of
  // CSS scroll anchoring / async badge images. No automatic pagination jump.
  useLayoutEffect(() => {
    if (recordedPaginationScrollRef.current === null) return;
    const body = chatBodyRef.current;
    if (!body || activePanel !== "chat" || chatLiveMode) {
      recordedPaginationScrollRef.current = null;
      return;
    }
    const offset = recordedPaginationScrollRef.current;
    recordedPaginationScrollRef.current = null;
    const oldBehavior = body.style.scrollBehavior;
    body.style.scrollBehavior = "auto";
    body.scrollTop = offset;
    body.style.scrollBehavior = oldBehavior;
  }, [chatMessages,activePanel,chatLiveMode]);

  // PW requested behavior: whenever Recorded Comments OPEN (including after
  // the async first page arrives), jump to the bottom of loaded comments.
  // Never do this after Load More, and don't alter live chat's own follow mode.
  useLayoutEffect(() => {
    if (activePanel !== "chat" || chatLiveMode) {
      recordedPanelWasOpenRef.current = false;
      recordedInitialScrollPendingRef.current = true;
      return;
    }
    if (!recordedPanelWasOpenRef.current) {
      recordedPanelWasOpenRef.current = true;
      recordedInitialScrollPendingRef.current = true;
    }
    if (!recordedInitialScrollPendingRef.current ||
        recordedMorePendingRef.current || recordedPaginationScrollRef.current !== null) return;
    const container = chatBodyRef.current;
    if (!container) return;
    const oldBehavior = container.style.scrollBehavior;
    container.style.scrollBehavior = "auto";
    container.scrollTop = container.scrollHeight;
    container.style.scrollBehavior = oldBehavior;
    chatStickToBottomRef.current = false;
    setShowScrollDown(false);
    setUnreadChatCount(0);
    // Keep the reset armed through async loading. The first page may mount
    // one frame after the loading skeleton, before its real height exists.
    if ((!chatLoading && recordedChatLoadedRef.current && chatMessages.length > 0) ||
        (chatError && !chatLoading))
      recordedInitialScrollPendingRef.current = false;
  }, [activePanel,chatLiveMode,chatMessages,chatLoading,chatError]);

  useEffect(() => {
    if (activePanel !== 'chat' || !chatLiveMode) return;
    requestAnimationFrame(() => {
      chatStickToBottomRef.current = true;
      setUnreadChatCount(0);
      setShowScrollDown(false);
      const body = chatBodyRef.current;
      if (body) body.scrollTop = body.scrollHeight;
    });
  }, [activePanel,chatLiveMode]);

  const handleChatScroll = () => {
    const el = chatBodyRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (!chatLiveMode) {
      // The downward floating arrow always goes to the loaded list's BOTTOM.
      // The separate Latest header action still reaches newest (top) rows.
      chatStickToBottomRef.current = false;
      setShowScrollDown(distance > 110);
      setUnreadChatCount(0);
      return;
    }
    const nearBottom = distance < 110;
    chatStickToBottomRef.current = nearBottom;
    setShowScrollDown(!nearBottom);

    if (nearBottom) {
      setUnreadChatCount(0);
    }
  };

  const scrollChatToEdge = (edge: "top" | "bottom", smooth = false) => {
    const body = chatBodyRef.current;
    if (!body) return;
    const top = edge === "bottom" ? body.scrollHeight : 0;
    // Only the chat container moves, not the entire Watch mobile page.
    if (smooth && typeof body.scrollTo === "function")
      body.scrollTo({top,behavior:"smooth"});
    else body.scrollTop = top;
  };

  const scrollToBottom = () => {
    chatStickToBottomRef.current = chatLiveMode;
    setUnreadChatCount(0);
    setShowScrollDown(false);
    scrollChatToEdge("bottom",true);
  };

  const scrollToLatestRecorded = () => {
    chatStickToBottomRef.current = false;
    setUnreadChatCount(0);
    scrollChatToEdge("top",true);
  };

  useEffect(() => {
    if (
      chatLiveMode &&
      activePanel === 'chat' &&
      chatStickToBottomRef.current &&
      chatEndRef.current
    ) {
      const body = chatBodyRef.current;
      if (body) body.scrollTop = body.scrollHeight;
    }
  }, [chatMessages, activePanel]);

  const fetchAttachments = async () => {
    if (activePanel === 'attachments') { setActivePanel('none'); return; }
    setActivePanel('attachments');
    if (attachments.length > 0) return;
    setLoadingAttachments(true);
    try {
      const qs = new URLSearchParams({
        batchId: params.parentId,
        scheduleId: params.childId,
        subjectId: params.subjectId,
        title: params.title,
        scheduleSlug: scheduleSlug,
      });
      const res = await fetch(`/api/schedule-details?${qs.toString()}`, { credentials: 'include' });
      const json = await res.json();
      if (json.success && Array.isArray(json.items)) setAttachments(json.items);
      else setAttachments([]);
    } catch {
      setAttachments([]);
    }
    setLoadingAttachments(false);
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
    if (manualWaitingForReview || playbackDeviceMode === 'pending' || !videoPayload) return;

    let cancelled = false;
    let mediaRenewalTimer: ReturnType<typeof setTimeout> | null = null;
    let mediaRenewalAbort: AbortController | null = null;
    async function boot() {
      setLoading(true); setError("");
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

        // Re-authorize the SAME verified lecture 45s before CDN expiry.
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
          (videoPayload?.data?.deliveryMode === 'proxy' ||
            videoPayload?.data?.deliveryMode === 'direct') &&
          videoPayload?.data?.ownedMedia !== true &&
          currentExpiryMs > 0;

        const scheduleMediaRenewal = (backoffMs = 0) => {
          if (cancelled || renewalStopped || !mayRenewMedia) return;
          if (mediaRenewalTimer) clearTimeout(mediaRenewalTimer);
          if (Date.now() >= currentExpiryMs) {
            // Never keep sending requests after authorization has expired.
            renewalStopped = true;
            return;
          }
          const due = msUntilRenewal(currentExpiryMs);
          if (due === null) return;
          mediaRenewalTimer = setTimeout(() => {
            mediaRenewalTimer = null;
            void renewMediaAuthorization();
          }, Math.max(due, backoffMs));
        };

        const renewMediaAuthorization = async () => {
          if (!mayRenewMedia || cancelled || renewalStopped || renewalInFlight) return;
          if (Date.now() >= currentExpiryMs) {
            renewalStopped = true;
            return;
          }
          renewalInFlight = true;
          mediaRenewalAbort = new AbortController();
          try {
            const qs = new URLSearchParams({
              type: 'BATCHES',
              videoContainerType: playbackDeviceMode,
              parentId: params.parentId,
              childId: params.childId,
              reqTime: String(Date.now()),
            });
            if (playbackKind === 'live') qs.set('liveMode', '1');
            const response = await fetch('/api/get-video-url?' + qs.toString(), {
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
            const nextRoot = typeof nextPayload?.data?.url === 'string'
              ? nextPayload.data.url : '';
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
          } catch (err) {
            if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
              renewalFailures += 1;
              console.warn('[PWMAX] Authorized media renewal not yet available');
            }
          } finally {
            mediaRenewalAbort = null;
            renewalInFlight = false;
            if (!cancelled && !renewalStopped) {
              // Transient failure: bounded backoff; no tight loops near expiry.
              scheduleMediaRenewal(renewalFailures
                ? Math.min(30_000, 5_000 * 2 ** Math.min(renewalFailures, 3))
                : 0);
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

        const shaka: any = await loadShakaFromCdn();
        shaka.polyfill.installAll();
        const player = new shaka.Player();
        await player.attach(video);
        playerRef.current = player;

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

                // 👇👇👇 YAHAN SE NAYA CODE ADD KARNA HAI 👇👇👇
                if (uri.includes("api.penpencil.co/v1/videos/get-hls-key")) {
                    try {
                        const originalUrl = new URL(uri);
                        const videoKey = originalUrl.searchParams.get('videoKey');
                        const keyName = originalUrl.searchParams.get('key');
                        
                        // 🔥 अपने Cloudflare Worker पर भेजो (Absolute URL)
                        request.uris[0] = `https://pwmax.live/api/proxy-hls-key?videoKey=${encodeURIComponent(videoKey || '')}&key=${encodeURIComponent(keyName || '')}`;
                        
                        // Authorization header हटा दो ताकि टोकन लीक न हो
                        if (request.headers['Authorization']) delete request.headers['Authorization'];
                        if (request.headers['authorization']) delete request.headers['authorization'];
                        
                        console.log("✅ HLS Key Intercepted & Proxied:", request.uris[0]);
                    } catch (e) {
                        console.error("HLS Proxy Error:", e);
                    }
                }
                // 👆👆👆 NAYA CODE YAHAN KHATAM 👆👆👆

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
            if (renewedMediaRoot !== proxyUrl && Array.isArray(request.uris)) {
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
                jumpLargeGaps: true,
                bufferingGoal: 15,
                rebufferingGoal: 0.1,
                bufferBehind: 30,
                lowLatencyMode: true,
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
          const detail = evt?.detail || evt;
          const code = Number(detail?.code || 0);
          const httpStatus = Number(detail?.data?.[1] || 0);
          console.warn('Shaka live/player error', code || detail);
          if (code === 1001 && httpStatus) {
            setError(`Stream request failed (HTTP ${httpStatus}).`);
          }
        });

        if (cancelled) return;
        await player.load(proxyUrl);
        if (cancelled) return;
        scheduleMediaRenewal();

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
        try { await video.play(); } catch {}
      } catch (e: any) {
        if (cancelled) return;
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
      if (mediaRenewalTimer) clearTimeout(mediaRenewalTimer);
      mediaRenewalAbort?.abort();
      void destroyPlayer();
    };
  }, [params.parentId, params.childId, destroyPlayer, syncQualities, playbackDeviceMode, videoPayload, playbackKind, detectedLiveStartMs, isYoutubeVideo, manualWaitingForReview]);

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
    commitSeek(video.currentTime + sec, !video.paused);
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
  
  const refreshLiveChat = () => {
    if (!chatLiveMode) return;
    setChatError("");
    const socket = liveAuxSocketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      setChatLoading(true);
      try {
        socket.send(JSON.stringify({ type: "sync", scope: "chat" }));
      } catch {
        setChatLoading(false);
        setChatError("Live chat connection interrupted; retrying automatically…");
      }
    } else {
      setChatError("Live chat is reconnecting; retrying automatically…");
      // The existing connection lifecycle listens for online and remints the
      // short-lived ticket rather than opening an unauthenticated socket.
      window.dispatchEvent(new Event("online"));
    }
  };

  const goToCurrentChatOrLive = () => {
    // Live Chat: go to both the playback live edge and the latest message.
    // Recorded Comments: just show the newest recorded comment; never
    // attempt a live DVR seek on a recording.
    if (chatLiveMode) {
      if (isLiveStream && !isYoutubeVideo) jumpToLive();
      scrollToBottom();
    } else {
      scrollToLatestRecorded();
    }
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
        router.back();
    }
  };

  const changeVolume = (val: number) => {
    setVolume(val);
    if (videoRef.current) { videoRef.current.volume = val; videoRef.current.muted = val === 0; }
  };

  const resetVideoPointer = () => {
    videoTapPointerIdRef.current = null;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
    if (isHoldingRef.current) {
      if (videoRef.current) {
        videoRef.current.playbackRate = prevRateRef.current;
        setRate(prevRateRef.current);
      }
      isHoldingRef.current = false;
      setShowHoldIndicator(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isYoutubeVideo || (e.pointerType === "mouse" && e.button !== 0)) return;
    // ONLY a direct tap on the picture/background is eligible. Buttons,
    // polls, seek bars, menus and overlays must never toggle playback.
    if (e.target !== e.currentTarget && e.target !== videoRef.current) return;
    resetVideoPointer();
    videoTapPointerIdRef.current = e.pointerId;
    holdTimerRef.current = setTimeout(() => {
      if (videoTapPointerIdRef.current !== e.pointerId) return;
      isHoldingRef.current = true;
      if (videoRef.current) {
        prevRateRef.current = videoRef.current.playbackRate;
        videoRef.current.playbackRate = 2;
        setRate(2);
      }
      setShowHoldIndicator(true);
    }, 300);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isYoutubeVideo || videoTapPointerIdRef.current !== e.pointerId) return;
    const eligible = e.target === e.currentTarget || e.target === videoRef.current;
    const wasHolding = isHoldingRef.current;
    resetVideoPointer();
    if (eligible && !wasHolding) togglePlay();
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

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatInput.replace(/\s+/g, " ").trim().slice(0, 300);
    if (!clean) return;

    const now = new Date();
    const local: ChatMessage = {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      user: "You",
      text: clean,
      time: now.toISOString(),
      sortTs: now.getTime(),
      isLocal: true,
    };

    // The supplied PW HAR contains read endpoints, not an authorized
    // chat-send request. Keep this as an explicitly LOCAL preview until
    // the real provider submit flow can be verified; never fake success.
    setChatMessages(prev => chatLiveMode ? [...prev, local].slice(-900) :
      mergeRecordedCommentPages(prev,[local],900));
    setChatInput("");
    chatStickToBottomRef.current = chatLiveMode;
    setUnreadChatCount(0);
    setShowScrollDown(false);
    requestAnimationFrame(() => {
      if (chatLiveMode) scrollToBottom();
      else scrollToLatestRecorded();
    });
  };

  const sendLocalReaction = (key: string, label: string) => {
    // The captured PW traffic exposes the emoji catalogue but not an authorized
    // reaction publish endpoint. Keep feedback honest and local until that
    // provider contract is available; never simulate a provider send success.
    if (label === "Clear") {
      setLiveReactionCounts({});
      setReactionPops([]);
      return;
    }
    setLiveReactionCounts(prev => ({
      ...prev, [key]: Number(prev[key] || 0) + 1
    }));
    const pop: LiveReactionPop = {
      id: ++localReactionIdRef.current,
      label,
      x: Math.floor(Math.random() * 18)
    };
    setReactionPops(prev => [...prev, pop].slice(-8));
    window.setTimeout(() => {
      setReactionPops(prev => prev.filter(item => item.id !== pop.id));
    }, 1900);
  };

  const handleDownload = () => {
    if (isLiveStream) { alert("Live stream cannot be downloaded."); return; }
    const manifestUri = playerRef.current?.getAssetUri() || "";
    // @ts-ignore
    if (window.AndroidBridge && window.AndroidBridge.downloadVideo) { window.AndroidBridge.downloadVideo(manifestUri, params.title); } 
    else { alert("Downloading will start inside the App!"); }
  };

  const handleOpenPdf = (e: React.MouseEvent, att: Attachment) => {
    e.preventDefault();
    // @ts-ignore
    if (window.AndroidBridge && window.AndroidBridge.openPdf) { window.AndroidBridge.openPdf(att.url, att.title); } 
    else { window.open(att.url, "_blank", "noopener,noreferrer"); }
  };

  return (
    <main className="watch-page" onMouseMove={handleMouseMove} onMouseLeave={() => setShowControls(false)} onTouchStart={handleMouseMove}>
      {manualMpdFlow && manualDeviceChoice === null && <ManualMpdInspector
        parentId={params.parentId} childId={params.childId}
        onReviewComplete={onManualReviewComplete}
      />}
      
      <div id="player-wrapper" className={`player-wrapper ${activePanel !== 'none' ? 'panel-open' : ''} ${mobileWideZoom ? 'mobile-landscape-wide' : ''}`}>
        
        {/* ================= VIDEO AREA ================= */}
        <div 
          className={`video-area ${isYoutubeVideo ? "youtube-video-area" : ""} ${audioMode ? "audio-mode" : ""}`} 
          onPointerDown={handlePointerDown} 
          onPointerUp={handlePointerUp} 
          onPointerLeave={resetVideoPointer}
          onPointerCancel={resetVideoPointer}
        >
          {((manualDeviceChoice === 'pending') ||
            (manualDeviceChoice === null && !manualMpdFlow && playbackKind === 'recorded' &&
              playbackDeviceMode === 'pending' && (mediaProbeReady || !params.parentId || !params.childId))) && !isYoutubeVideo && (
            <div className="device-modal-overlay">
              <div className="device-modal" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
                <h2>{manualDeviceChoice === 'pending' ? 'Manual review complete — Select Playback Device' : 'Select Playback Device'}</h2>
                {manualDeviceChoice === 'pending' && <p style={{ color: '#aaa', fontSize: 12, textAlign: 'center', margin: 0 }}>
                  A fresh authorized video request will run. Manual KID/PSSH are not used as playback keys.
                </p>}
                <button className="device-btn" onClick={() => manualDeviceChoice === 'pending' ? selectManualDevice("DASH") : selectRecordedDevice("DASH")}>
                  <div className="device-icon"><svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg></div>
                  <div className="device-info"><span className="device-title">Android / Windows</span><span className="device-desc">High Quality Dash Stream</span></div>
                </button>
                <button className="device-btn" onClick={() => manualDeviceChoice === 'pending' ? selectManualDevice("HLS") : selectRecordedDevice("HLS")}>
                  <div className="device-icon"><svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg></div>
                  <div className="device-info"><span className="device-title">iPhone / Mac</span><span className="device-desc">Optimized HLS Stream</span></div>
                </button>
                <button className="device-cancel" onClick={() => {
                  if (manualDeviceChoice === 'pending') {
                    setManualDeviceChoice(null);
                    setPlaybackDeviceMode('pending');
                  } else router.back();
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

{!isYoutubeVideo &&
            playbackDeviceMode !== 'pending' &&
            Boolean(videoPayload?.data?.url) &&
            !loading &&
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
                  if (playbackKind === "live" && !livePollCheckedRef.current) {
                    void refreshLivePoll(true);
                  }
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
                  <button className="ctrl-btn" type="button" onClick={fetchAttachments}
                    aria-pressed={activePanel === 'attachments'} aria-label="Attachments" title="Attachments">
                    <PwWatchControlIcon name="threeDots" />
                  </button>
                  <button className="ctrl-btn" type="button"
                    onClick={() => setActivePanel(activePanel === 'chat' ? 'none' : 'chat')}
                    aria-pressed={activePanel === 'chat'} aria-label="Chat" title="Chat">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 6h-2v9H6v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zm-4 6V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z"/></svg>
                  </button>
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
          {!manualWaitingForReview && !isYoutubeVideo &&
            (playbackKind === 'checking' ||
              (playbackKind === 'recorded' && playbackDeviceMode === 'pending' &&
                !mediaProbeReady && !params.sourceUrl && Boolean(params.parentId && params.childId)) ||
              (playbackKind === 'live' && playbackDeviceMode === 'pending' &&
                manualDeviceChoice !== 'pending')) && (
            <div className="spinner-overlay"><div className="goal-goal-spinner" /></div>
          )}

          {(loading || isBuffering) && playbackDeviceMode !== 'pending' && !isYoutubeVideo && (
            <div className="spinner-overlay"><div className="goal-goal-spinner" /></div>
          )}

          {error && playbackDeviceMode !== 'pending' && !isYoutubeVideo && (
            <div className="spinner-overlay error">
              <p>⚠️ {error}</p>
              <button onClick={(e) => { e.stopPropagation(); window.location.reload(); }}>Retry</button>
            </div>
          )}

          {showHoldIndicator && !isYoutubeVideo && (<div className="hold-indicator">Speeding up 2x ⏩</div>)}

          {!isYoutubeVideo && slidePopup && playbackKind === 'recorded' && activePanel !== 'timeline' && (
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

          {/* Overlay Controls */}
          <div 
            className={`controls-overlay ${isYoutubeVideo ? 'youtube-overlay' : ''} ${(showControls || !playing || isYoutubeVideo) && playbackDeviceMode !== 'pending' ? 'visible' : 'hidden'}`}
            onPointerDown={e => e.stopPropagation()}
            onPointerUp={e => e.stopPropagation()}
            onClick={e => {
              e.stopPropagation();
              if (e.target === e.currentTarget && !isYoutubeVideo) togglePlay();
            }}
          >

            <div className="top-bar">
              <button className="back-btn" onClick={handleBackBtn}>
                 <svg viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor" fill="none" style={{width:'28px', height:'28px'}}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                 </svg>
              </button>
              
              <div style={{display:'flex', gap:'10px', alignItems:'center'}}>
                {!isLiveStream && !loading && !isYoutubeVideo && (
                   <button className="ctrl-btn dot-menu" onClick={handleDownload} title="Download Video">
                      <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                   </button>
                )}
                <button className="ctrl-btn dot-menu" onClick={fetchAttachments} style={{color: activePanel === 'attachments' ? '#7a63ff' : 'white'}}>
                   <PwWatchControlIcon name="threeDots" />
                </button>
                {isYoutubeVideo && (
                  <button className="ctrl-btn dot-menu" onClick={() => setActivePanel(activePanel === 'chat' ? 'none' : 'chat')} style={{color: activePanel === 'chat' ? '#7a63ff' : 'white'}}>
                    <svg viewBox="0 0 24 24" width="28" height="28"><path fill="currentColor" d="M21 6h-2v9H6v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zm-4 6V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z"/></svg>
                  </button>
                )}
              </div>
            </div>

            {/* One centered Play control when paused. Pointer events from this
                button never reach the background video tap/play handler. */}
            {!isYoutubeVideo && !playing && playbackDeviceMode !== "pending" && !loading && !error && (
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
                    <span className="time-display">{formatTime(displayCurrent)} / {formatTime(displayDuration)}</span>
                  )}
                  <button className="speed-pill" onClick={cycleSpeed}>{rate}x</button>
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
                    <button className="ctrl-btn skip" onClick={() => skip(-10)}>
                      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 5V1L7 6l5 5V7a6 6 0 0 1 6 6 6 6 0 0 1-6 6 6 6 0 0 1-6-6H4a8 8 0 0 0 8 8 8 8 0 0 0 8-8 8 8 0 0 0-8-8zm-1.1 11h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82a1.36 1.36 0 0 1-.34.53c-.15.14-.34.25-.56.31a2.15 2.15 0 0 1-.78.11c-.32 0-.6-.04-.84-.11a1.5 1.5 0 0 1-.61-.34 1.34 1.34 0 0 1-.36-.57c-.08-.25-.12-.55-.12-.9V13.8c0-.33.04-.61.12-.85a1.41 1.41 0 0 1 .36-.56c.15-.14.34-.24.57-.31a2.16 2.16 0 0 1 .82-.1c.32 0 .6.03.82.1.23.07.41.17.56.31.15.14.26.33.34.55.08.23.11.51.11.83v1.46zm-1.01-.13v-1.19c0-.32-.05-.55-.13-.7-.09-.15-.24-.22-.44-.22-.21 0-.35.07-.44.22-.09.15-.13.38-.13.7v1.19c0 .31.04.54.13.7.09.15.24.23.44.23.2 0 .35-.08.44-.23.08-.15.13-.39.13-.7z"/></svg>
                    </button>
                    <button className="ctrl-btn skip" onClick={() => skip(10)}>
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
                    <button className="ctrl-btn" onClick={() => setActivePanel(activePanel === 'chat' ? 'none' : 'chat')} style={{color: activePanel === 'chat' ? '#7a63ff' : 'white'}}>
                      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M21 6h-2v9H6v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zm-4 6V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z"/></svg>
                    </button>

                    <button className="ctrl-btn" onClick={() => setActivePanel(activePanel === 'timeline' ? 'none' : 'timeline')} style={{color: activePanel === 'timeline' ? '#7a63ff' : 'white'}}>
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
          <div id="pw-watch-side-panel" className={activePanel === 'polls' ? 'side-panel side-panel-polls' : activePanel === 'chat' ? 'side-panel side-panel-chat' : 'side-panel'}>
            <div className="panel-head">
               <span>
                 {activePanel === 'polls' ? 'Poll' : activePanel === 'chat' ? (chatLiveMode ? 'Live Chat' : 'Comments') : activePanel === 'timeline' ? 'Timeline' : 'Attachments'}
               </span>
               {activePanel === 'chat' && (
                 <button type="button" className={"pw-chat-live-action" + (chatLiveMode ? " is-live" : " is-recorded")}
                   onClick={goToCurrentChatOrLive}
                   aria-label={chatLiveMode ? "Go live: latest video and chat" : "Show latest recorded comments"}
                   title={chatLiveMode ? "Go to live video and newest messages" : "Jump to latest comments"}>
                   {chatLiveMode && <span className="pw-chat-live-dot" aria-hidden="true" />}
                   {chatLiveMode ? "LIVE" : "Latest"}
                 </button>
               )}
               <button type="button" className="panel-actions panel-close-button"
                 onClick={() => { setSelectedPollId(null); setActivePanel('none'); }}
                 aria-label="Close panel" title="Close panel">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
                    <path d="M18.3 5.7 16.9 4.3 11.3 9.9 5.7 4.3 4.3 5.7 9.9 11.3 4.3 16.9 5.7 18.3 11.3 12.7 16.9 18.3 18.3 16.9 12.7 11.3z"/>
                  </svg>
               </button>
            </div>

            {activePanel === 'polls' && (() => {
              // Recorded classes must ALWAYS render the original recorded
              // Poll UI, independent of live player hints or socket state.
              // Only an explicitly live lecture may render LivePollPanel.
              const PollView: typeof LivePollPanel =
                playbackKind === "live" ? LivePollPanel : LecturePollPanel;
              return <PollView
                polls={lecturePolls}
                loading={lecturePollsLoading}
                error={lecturePollsError}
                diagnostics={lecturePollsDiagnostic}
                live={playbackKind === 'live'}
                livePollLoading={livePollLoading}
                livePollChecked={livePollChecked}
                livePollError={livePollError}
                onRefreshLivePoll={() => refreshLivePoll(true)}
                liveRankings={liveRankings}
                liveLeaderboardLoading={liveLeaderboardLoading}
                liveLeaderboardLoaded={liveLeaderboardLoaded}
                liveLeaderboardError={liveLeaderboardError}
                onLiveLeaderboard={fetchLiveLeaderboard}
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
              />;
            })()}

            {activePanel === 'chat' && !chatLiveMode && (
              <div className="pinned-chat">
                 <span className="pin-icon">📌</span>
                 <span className="pin-text"><b>PW MAX:</b> Join TG Channel for updates <br/><a href="https://t.me/pw_max" target="_blank" rel="noreferrer">https://t.me/pw_max</a></span>
              </div>
            )}
            {activePanel === 'chat' && chatLiveMode && livePinnedChats.map(pin => (
              <div key={pin.id} className="pinned-chat pw-live-pinned" role="note">
                <span className="pin-icon" aria-hidden="true">📌</span>
                <span className="pin-text"><b>{pin.user}:</b> {pin.text}</span>
              </div>
            ))}

            {activePanel === 'chat' && (
              <>
                <div className="panel-body chat-body" ref={chatBodyRef} onScroll={handleChatScroll}>
                  {chatLoading && chatMessages.length === 0 ? (
                    <div className="chat-loading-wrap">
                      <div className="chat-skeleton" />
                      <div className="chat-skeleton short" />
                      <div className="chat-skeleton" />
                    </div>
                  ) : isChatOff && chatMessages.length === 0 ? (
                    <div className="chat-empty-state">
                      <div className="chat-empty-icon">🔕</div>
                      <b>Chat is off</b>
                      <span>Messages are not available for this class.</span>
                    </div>
                  ) : chatMessages.length === 0 ? (
                    <div className="chat-empty-state">
                      <div className="chat-empty-icon">{chatLiveMode ? '💬' : '📝'}</div>
                      <b>{chatLiveMode ? 'No live messages yet' : 'No comments yet'}</b>
                      <span>{chatLiveMode ? 'New messages will appear here automatically.' : 'Be the first to add a comment.'}</span>
                    </div>
                  ) : (
                    chatMessages.map(msg => (
                      <article key={msg.id} data-comment-id={msg.id} className={`chat-msg pw-original-comment ${msg.isLocal ? 'chat-msg-local' : ''}`}>
                        <div className="pw-comment-row">
                          <button type="button" className="chat-avatar pw-chat-author-button"
                            aria-label={"View " + msg.user + " profile"}
                            disabled={!/^[a-f0-9]{24}$/i.test(msg.userId || "")}
                            onClick={() => setSelectedChatProfile(msg.userId || null)}>
                            {(msg.userId && chatProfiles[msg.userId]?.avatar) || msg.avatar
                              ? <img src={(msg.userId && chatProfiles[msg.userId]?.avatar) || msg.avatar} alt="" loading="lazy" />
                              : chatInitials(msg.user)}
                          </button>
                          <div className="chat-message-main">
                            <div className="chat-meta">
                              <button type="button" className="user pw-chat-author-button"
                                disabled={!/^[a-f0-9]{24}$/i.test(msg.userId || "")}
                                onClick={() => setSelectedChatProfile(msg.userId || null)}>{msg.user}</button>
                              {/* PW comment screenshot: orange/red = current streak days;
                                  blue/gold = student level/rank. Top 3 finishes are
                                  profile-only and must NOT replace the rank badge. */}
                              {(chatProfiles[msg.userId || ""]?.streak ?? msg.badge1) != null &&
                                <span className="pw-chat-author-streak"
                                  title={`Current Streak: ${chatProfiles[msg.userId || ""]?.streak ?? msg.badge1} days`}
                                  aria-label={`Current streak ${chatProfiles[msg.userId || ""]?.streak ?? msg.badge1} days`}>
                                  <span className="pw-badge-emblem pw-badge-emblem-streak">
                                    {chatProfiles[msg.userId || ""]?.streak ?? msg.badge1}
                                  </span>
                                </span>}
                              {(chatProfiles[msg.userId || ""]?.level ?? msg.badge2) != null &&
                                <span className="pw-chat-author-rank"
                                  title={`PW Level / Rank: ${chatProfiles[msg.userId || ""]?.level ?? msg.badge2}`}
                                  aria-label={`PW level/rank ${chatProfiles[msg.userId || ""]?.level ?? msg.badge2}`}>
                                  <span className="pw-badge-emblem pw-badge-emblem-level">
                                    {chatProfiles[msg.userId || ""]?.level ?? msg.badge2}
                                    {pwLevelBadgeUrl(chatProfiles[msg.userId || ""]?.level ?? msg.badge2) && (
                                      <img className="pw-level-badge-image"
                                        src={pwLevelBadgeUrl(chatProfiles[msg.userId || ""]?.level ?? msg.badge2)}
                                        alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                                        onError={event => { event.currentTarget.style.display = "none"; }} />
                                    )}
                                  </span>
                                </span>}
                              <span className="time" title={msg.time}>{chatLiveMode ? formatChatRelativeTime(msg.time) : formatRecordedCommentTime(msg.time)}</span>
                              {msg.isLocal && <span className="local-preview">on this device</span>}
                            </div>
                            <div className="text">{msg.text}</div>
                          </div>
                        </div>
                        <div className="pw-comment-footer">
                          <span className="pw-comment-likes" aria-label={(msg.likes ?? 0) + " provider likes"} title="PW comment likes (read only)">
                            <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"
                              fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                              <path d="M7 10v11H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3Zm0 0 5-8a2 2 0 0 1 2 2v5h5a3 3 0 0 1 3 3l-1.5 7a3 3 0 0 1-3 2H7" />
                            </svg>
                            {msg.likes ?? 0}
                          </span>
                        </div>
                      </article>
                    ))
                  )}

                  {!chatLiveMode && hasMoreRecordedComments && recordedChatLoadedRef.current && (
                    <button
                      className="load-more-comments"
                      onClick={loadMoreRecordedComments}
                      disabled={loadingMoreComments}
                    >
                      {loadingMoreComments ? 'Loading…' : 'Load More'}
                    </button>
                  )}

                  {chatError && (
                    <div className="chat-refresh-note">
                      Couldn’t refresh right now. {chatLiveMode ? 'Retrying automatically…' : 'Try again in a moment.'}
                    </div>
                  )}

                  <div ref={chatEndRef} style={{ height: "1px", width: "100%" }} />

                  {showScrollDown && (
                    <button className="scroll-bottom-btn" onClick={scrollToBottom}
                      aria-label={chatLiveMode ? "Jump to newest live messages" : "Jump to bottom of loaded comments"}
                      title={chatLiveMode ? "Latest live messages" : "Scroll down to the last loaded comment"}>
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                        <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
                      </svg>
                      {unreadChatCount > 0 && <span>{unreadChatCount}</span>}
                    </button>
                  )}
                </div>

                {selectedChatProfile && (
                  <div className="pw-chat-profile-backdrop" role="presentation"
                    onClick={() => setSelectedChatProfile(null)}>
                    <div role="dialog" aria-modal="true" aria-label="PW student profile"
                      className={"pw-chat-profile-card theme-" + pwProfileTheme(chatProfiles[selectedChatProfile])}
                      onClick={event => event.stopPropagation()}>
                      <div className="pw-chat-profile-portrait">
                        {chatProfiles[selectedChatProfile]?.avatar || chatMessages.find(m => m.userId === selectedChatProfile)?.avatar
                          ? <img src={chatProfiles[selectedChatProfile]?.avatar || chatMessages.find(m => m.userId === selectedChatProfile)?.avatar} alt="" loading="lazy" />
                          : <span>{chatInitials(chatMessages.find(m => m.userId === selectedChatProfile)?.user || "Student")}</span>}
                      </div>
                      <div className="pw-chat-profile-cover">
                        <strong>{chatMessages.find(m => m.userId === selectedChatProfile)?.user || "Student"}</strong>
                      </div>
                      {chatProfiles[selectedChatProfile] ? (
                        <div className="pw-chat-profile-stats" aria-label="Published PW student gamification">
                          <div><span className="pw-profile-stat-icon pw-profile-stat-level" aria-hidden="true">
                            🏅
                            {pwLevelBadgeUrl(chatProfiles[selectedChatProfile].level) && (
                              <img src={pwLevelBadgeUrl(chatProfiles[selectedChatProfile].level)}
                                className="pw-profile-level-badge-image"
                                alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                                onError={event => { event.currentTarget.style.display = "none"; }} />
                            )}
                          </span><b>{chatProfiles[selectedChatProfile].level ?? "—"}</b><small>Current Level</small></div>
                          <div><span className="pw-profile-stat-icon pw-profile-stat-wins" aria-hidden="true">🌟</span><b>{chatProfiles[selectedChatProfile].top3 ?? "—"}</b><small>Top 3 Finishes</small></div>
                          <div><span className="pw-profile-stat-icon pw-profile-stat-xp" aria-hidden="true">XP</span><b>{chatProfiles[selectedChatProfile].xp?.toLocaleString() ?? "—"}</b><small>PW Total XP</small></div>
                          <div><span className="pw-profile-stat-icon pw-profile-stat-streak" aria-hidden="true">🔥</span><b>{chatProfiles[selectedChatProfile].streak ?? "—"}</b><small>Current Streak</small></div>
                        </div>
                      ) : <p className="pw-profile-unavailable">PW profile details are unavailable for this student.</p>}
                      <button type="button" className="pw-chat-profile-close"
                        onClick={() => setSelectedChatProfile(null)} aria-label="Close profile">×</button>
                    </div>
                  </div>
                )}


                <div className={`panel-foot chat-foot ${chatLiveMode ? 'live-chat-foot' : ''}`}>
                  <form onSubmit={handleSendChat} className="chat-input-box">
                    <input
                      ref={chatInputRef}
                      type="text"
                      maxLength={300}
                      autoComplete="off"
                      placeholder={chatLiveMode ? 'Local preview (not sent to PW)…' : 'Add a comment…'}
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                    />
                    <span className="chat-char-count">{chatInput.length > 240 ? `${chatInput.length}/300` : ''}</span>
                    <button type="submit" disabled={!chatInput.trim()} title="Show locally (not sent to PW)">➤</button>
                  </form>

                  {chatLiveMode && (
                    <div className="live-chat-actions" aria-label="Live chat actions and local reaction preview">
                      <button type="button" className="live-now-action"
                        onClick={goToCurrentChatOrLive} title="Jump to live edge and newest chat"
                        aria-label="Go live and jump to newest live chat">
                        <span className="pw-chat-live-dot" aria-hidden="true" /> LIVE
                      </button>
                      <button type="button" className="type-action" onClick={() => chatInputRef.current?.focus()}>Type</button>
                      <button type="button" className="live-chat-refresh-action"
                        onClick={refreshLiveChat} disabled={chatLoading}
                        title="Refresh live chat now" aria-label="Refresh live chat now">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
                          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M20 7v5h-5" /><path d="M4.7 9A7.5 7.5 0 0 1 18 6.5L20 12" />
                          <path d="M4 17v-5h5" /><path d="M19.3 15A7.5 7.5 0 0 1 6 17.5L4 12" />
                        </svg>
                        {chatLoading ? "Refreshing…" : "Refresh"}
                      </button>
                      {liveEmojiOptions.filter(emoji => emoji.label !== "Clear").slice(0,10).map(emoji => (
                        <button type="button" key={emoji.key}
                          onClick={() => sendLocalReaction(emoji.key,emoji.label)}
                          title="Quick reaction preview — local to this player"
                          aria-label={"Local reaction preview " + emoji.label}>
                          {emoji.label}
                          {Number(liveReactionCounts[emoji.key] || 0) > 0 && (
                            <small style={{marginLeft:4,fontSize:9,opacity:.8}}>
                              {liveReactionCounts[emoji.key]}
                            </small>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {activePanel === 'timeline' && (
              <div className="panel-body timeline-body">
                {slides.length === 0 ? (
                  <p style={{padding: '20px', color: '#666', textAlign: 'center'}}>No slides available yet.</p>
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
                {loadingAttachments ? (
                  <div className="spinner-center"><div className="goal-goal-spinner" style={{width:'30px', height:'30px', borderWidth:'3px'}}/></div>
                ) : attachments.length === 0 ? (
                  <p style={{padding: '20px', color: '#666', textAlign: 'center'}}>No attachments found.</p>
                ) : (
                  attachments.map(att => (
                    <a key={att.id} href={att.url} onClick={(e) => handleOpenPdf(e, att)} className="attachment-card">
                      <div className="att-icon">📄</div>
                      <div className="att-info">
                        <div className="att-title">{att.title}</div>
                        <div className="att-kind">{att.kind.replace('_', ' ').toUpperCase()}</div>
                      </div>
                    </a>
                  ))
                )}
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
        .spinner-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(0,0,0,0.4); z-index: 10; pointer-events: none; }
        .spinner-center { display: flex; justify-content: center; padding: 30px; }
        .goal-goal-spinner { width: 45px; height: 45px; border-radius: 50%; border: 4px solid rgba(255, 255, 255, 0.2); border-top-color: #7a63ff; animation: spin 1s infinite linear; }
        @keyframes spin { 100% { transform: rotate(360deg); } }
        .error { pointer-events: auto; background: rgba(0,0,0,0.8); }
        .error button { margin-top: 15px; padding: 8px 24px; border-radius: 4px; border: none; background: white; color: black; font-weight: bold; cursor: pointer; }
        .hold-indicator { position: absolute; top: 20px; left: 50%; transform: translateX(-50%); background: rgba(0,0,0,0.6); padding: 6px 16px; border-radius: 20px; font-size: 14px; font-weight: bold; z-index: 15; pointer-events: none; }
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
        .pw-chat-live-action {
          display:inline-flex;align-items:center;justify-content:center;
          min-width:56px;min-height:30px;gap:5px;flex:none;
          padding:4px 9px;border:1px solid #e2dcff;border-radius:5px;
          color:#6245ce;background:#f7f5ff;
          cursor:pointer;font-size:11px;font-weight:750;
          touch-action:manipulation;
        }
        .pw-chat-live-action.is-live {
          color:#b92e39;background:#fff5f5;border-color:#f6d0d4;
        }
        .pw-chat-live-action:hover {filter:brightness(.96);}
        .pw-chat-live-action:focus-visible,
        .live-now-action:focus-visible {outline:2px solid #7358fc;outline-offset:2px;}
        .pw-chat-live-dot {
          flex:0 0 7px;display:inline-block;width:7px;height:7px;
          border-radius:50%;background:#ef3042;
        }
        .live-chat-actions .live-now-action {
          display:inline-flex;align-items:center;justify-content:center;gap:5px;
          min-width:60px;color:#bb2739;background:#fff4f5;
          border-color:#ffced4;font-weight:800;
        }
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
        
        .pinned-chat { background: #eef0f3; color: #333; padding: 12px 15px; font-size: 13px; display: flex; gap: 10px; align-items: center; border-bottom: 1px solid #ddd; z-index: 5; flex-shrink: 0; box-shadow: 0 2px 4px rgba(0,0,0,0.05); }
        .pinned-chat a { color: #7a63ff; text-decoration: none; font-weight: bold; }
        .pin-icon { font-size: 18px; }

        .chat-body {
          padding: 8px 8px 12px;
          display: flex;
          flex-direction: column;
          scroll-behavior: auto;
          overscroll-behavior: contain;
        }

        .chat-loading-wrap { padding: 18px 10px; display:flex; flex-direction:column; gap:14px; }
        .chat-skeleton {
          height: 58px;
          border-radius: 10px;
          background: linear-gradient(90deg,#f2f2f4 25%,#fafafa 37%,#f2f2f4 63%);
          background-size: 400% 100%;
          animation: chatShimmer 1.2s ease infinite;
        }
        .chat-skeleton.short { width: 78%; }
        @keyframes chatShimmer { 0%{background-position:100% 0} 100%{background-position:0 0} }

        .chat-empty-state {
          margin: auto;
          min-height: 230px;
          padding: 28px 22px;
          display:flex;
          flex-direction:column;
          align-items:center;
          justify-content:center;
          text-align:center;
          color:#777;
          gap:7px;
        }
        .chat-empty-state b { color:#333; font-size:14px; }
        .chat-empty-state span { font-size:12px; line-height:1.45; max-width:240px; }
        .chat-empty-icon { font-size:30px; margin-bottom:4px; }

        .chat-msg {
          display:flex;
          align-items:flex-start;
          gap:10px;
          padding:10px 9px;
          border-bottom:1px solid #f2f2f4;
          transition:background .15s ease;
        }
        .chat-msg:hover { background:#fafafe; }
        .chat-msg-local { background:#faf8ff; }

        .chat-avatar {
          width:30px;
          height:30px;
          flex:0 0 30px;
          border-radius:50%;
          display:flex;
          align-items:center;
          justify-content:center;
          background:#eeeafd;
          color:#654bd8;
          font-size:10px;
          font-weight:800;
          letter-spacing:.2px;
        }
        .chat-message-main { min-width:0; flex:1; }
        .chat-meta {
          min-width:0;
          display:flex;
          align-items:center;
          gap:5px;
          flex-wrap:wrap;
          font-size:12px;
          line-height:1.2;
        }
        .chat-meta .user { max-width:160px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:700; color:#2e2e33; }
        .chat-meta .time { color:#aaa; font-size:10px; }
        .chat-meta .badge { padding:2px 6px; border-radius:10px; color:#fff; font-size:9px; font-weight:800; }
        .pw-chat-author-button{border:0;background:none;color:inherit;cursor:pointer;font:inherit;padding:0;text-align:left}
        .pw-chat-author-button:disabled{cursor:default}
        .pw-chat-author-button:not(:disabled):hover{text-decoration:underline}
        .chat-avatar.pw-chat-author-button{display:grid;place-items:center;overflow:hidden;border-radius:50%}
        .chat-avatar.pw-chat-author-button img{width:100%;height:100%;object-fit:cover;border-radius:50%}
        .pw-chat-author-level{background:#eef5ea;color:#54813c;border-radius:10px;font-size:9px;font-weight:750;padding:2px 5px}
        .pw-chat-profile-backdrop{position:absolute;inset:0;z-index:70;background:rgba(0,0,0,.70);display:grid;place-items:center;padding:12px}
        .pw-chat-profile-card{position:relative;width:100%;max-width:355px;margin-top:25px;background:#fff;border-radius:14px;border:1px solid #eadb9d;box-shadow:0 12px 40px rgba(0,0,0,.2);text-align:center}
        .pw-chat-profile-portrait{position:absolute;top:-35px;left:50%;transform:translateX(-50%);width:72px;height:72px;border-radius:50%;background:#f1f1f3;border:3px solid #fff;display:grid;place-items:center;color:#676777;font-size:21px;font-weight:750;overflow:hidden}
        .pw-chat-profile-portrait img{width:100%;height:100%;object-fit:cover}
        .pw-chat-profile-cover{border-radius:14px 14px 0 0;padding:44px 12px 17px;display:flex;flex-direction:column;gap:5px;color:#fff;background:linear-gradient(135deg,#394f17,#687931)}
        .pw-chat-profile-cover strong{font-size:16px}
        .pw-chat-profile-cover span{font-size:11px;opacity:.85}
        .pw-chat-profile-stats{padding:17px 12px 21px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
        .pw-chat-profile-stats>div{background:#f3f3f6;border:1px solid #e3e3eb;border-radius:8px;min-width:91px;padding:12px 8px;display:flex;flex-direction:column;gap:4px}
        .pw-chat-profile-stats b{font-size:18px;color:#30303a}
        .pw-chat-profile-stats small{font-size:10px;color:#7e7e88}
        .pw-chat-profile-stats p{font-size:12px;color:#81818b;padding:0 10px}
        .pw-chat-profile-close{position:absolute;right:6px;top:6px;border:0;background:rgba(0,0,0,.3);color:#fff;font-size:21px;width:30px;height:30px;border-radius:50%;cursor:pointer}

        .badge-purple { background:#7a63ff; }
        .local-preview {
          font-size:9px;
          font-weight:700;
          color:#745ce1;
          background:#f0ebff;
          padding:2px 6px;
          border-radius:9px;
        }
        .chat-msg .text {
          margin-top:4px;
          padding:0;
          color:#25252a;
          font-size:13.5px;
          line-height:1.42;
          white-space:pre-wrap;
          word-break:break-word;
        }


        /* PW-inspired comment proportions: natural height, not a shrunken
           chat ticker. Only the Comments panel is widened on desktop. */
        @media (min-width: 901px) {
          .side-panel.side-panel-chat { width: 390px; max-width: 42vw; }
        }
        .side-panel-chat .pinned-chat {
          padding: 9px 14px; gap: 9px; font-size: 12px;
          line-height: 1.35; background:#f8f9fc;
          box-shadow:none; border-color:#e9ebf1;
        }
        .side-panel-chat .pin-icon { font-size: 16px; }
        .side-panel-chat .chat-body {
          padding: 0 0 12px;
          background: #fff;
          scroll-behavior: auto;
          /* Prevent restored/async rows anchoring the view on Load More. */
          overflow-anchor: none;
        }
        .side-panel-chat .chat-skeleton { min-height: 76px; }
        .chat-msg.pw-original-comment {
          display:block;
          margin:0;
          padding:11px 14px 10px;
          min-width:0;
          background:#fff;
          border-bottom:1px solid #eceef3;
          transition:background .15s ease;
        }
        .chat-msg.pw-original-comment:hover { background:#fafbfe; }
        .chat-msg.pw-original-comment.chat-msg-local { background:#f8f7ff; }
        .pw-original-comment .pw-comment-row {
          display:flex; align-items:flex-start; gap:8px; min-width:0;
        }
        .pw-original-comment .chat-avatar.pw-chat-author-button {
          flex:0 0 23px;
          width:23px; height:23px; min-width:23px;
          margin-top:1px;
          border-radius:50%;
          font-size:10px; font-weight:700;
          color:#7b6ab3; background:#eeebf8;
        }
        .pw-original-comment .chat-message-main { flex:1; min-width:0; }
        .pw-original-comment .chat-meta {
          display:flex; flex-wrap:wrap; align-items:center;
          gap:4px 6px; min-height:20px; line-height:1.4;
        }
        .pw-original-comment .chat-meta .user {
          max-width:min(190px, 100%);
          color:#30313d;
          font-size:12px;
          font-weight:650;
          letter-spacing:0;
        }
        .pw-original-comment .chat-meta .time {
          color:#8b8f9b;
          font-size:10px; font-weight:400;
          white-space:nowrap;
        }
        .pw-original-comment .text {
          margin:7px 0 0;
          padding:0;
          color:#282933;
          font-size:13px;
          line-height:1.48;
          font-weight:400;
          white-space:pre-wrap;
          overflow-wrap:anywhere;
          word-break:normal;
        }
        /* PW comment badges: current streak first, current level/rank second.
           Student Top 3 finishes remain a separate profile statistic. */
        .pw-original-comment .pw-chat-author-streak,
        .pw-original-comment .pw-chat-author-rank {
          display:inline-flex; align-items:center; justify-content:center;
          border:0; border-radius:0; background:transparent;
          padding:0; line-height:1; white-space:nowrap;
        }
        /* PW screenshot: red/orange streak and blue level/rank; numbers inside. */
        .pw-badge-emblem {
          display:inline-grid; place-items:center;
          position:relative;
          flex:0 0 21px; width:21px; height:21px;
          color:#fff; font-size:9px; font-weight:800; line-height:1;
          font-variant-numeric:tabular-nums;
          text-shadow:0 1px 1px rgba(54,24,6,.40);
          background:transparent;
          isolation:isolate;
        }
        .pw-badge-emblem::before {
          content:""; position:absolute; inset:1px; z-index:-1;
          clip-path:polygon(50% 0%, 83% 14%, 100% 44%, 84% 82%, 50% 100%, 16% 82%, 0 44%, 17% 14%);
        }
        .pw-badge-emblem-streak::before {
          background:linear-gradient(140deg,#ffcd70 0%,#ff791d 42%,#ed3c24 100%);
        }
        .pw-badge-emblem-level::before {
          background:linear-gradient(140deg,#9bdbfb 0%,#57aef7 47%,#3275ca 100%);
        }
        .pw-level-badge-image {
          display:block;position:absolute;inset:0;
          width:100%;height:100%;object-fit:contain;
          z-index:1;
        }
        .pw-original-comment .pw-chat-real-badge {
          display:inline-flex;align-items:center;gap:2px;
          border:0;border-radius:4px;font-size:9px;font-weight:700;
          padding:2px 4px;line-height:1.2;background:#edf6e9;color:#5b9137;
        }
        .pw-original-comment .pw-chat-real-badge.is-second { background:#edf1fb;color:#617db5; }
        .pw-comment-footer {
          display:flex; align-items:center;
          margin:8px 0 0 31px;
          padding:0;
          min-height:18px;
        }
        .pw-comment-likes {
          display:inline-flex; align-items:center; gap:6px;
          min-width:37px; padding:3px 7px; border:0; border-radius:12px;
          background:#f4f5f7;
          color:#737782; font-size:10px;
          font-weight:500; line-height:1.3;
          font-variant-numeric:tabular-nums;
        }
        .pw-comment-likes svg { width:15px; height:15px; flex-shrink:0; }
        .side-panel-chat .load-more-comments {
          margin:14px auto 12px;
          padding:6px 12px;
          min-height:27px;
          border:1px solid #7358fc;
          border-radius:5px;
          background:#7358fc;
          color:#fff;
          font-size:12px;
          font-weight:600;
          box-shadow:none;
        }
        .side-panel-chat .load-more-comments:hover:not(:disabled) { background:#6546f4; }
        /* The jump-to-latest affordance must not cover the Load More CTA. */
        .side-panel-chat .scroll-bottom-btn {
          align-self:flex-end;
          margin-right:14px;
          min-width:33px;
          height:33px;
          margin-top:-38px;
        }
        .side-panel-chat .chat-foot { padding:11px 13px 14px; border-top:0; }
        .side-panel-chat .chat-input-box {
          min-height:44px;
          padding:3px 9px 3px 12px;
          background:#f2f3f5;
          border-radius:5px;
        }
        .side-panel-chat .chat-input-box button {
          width:31px;height:31px;border-radius:4px;
          background:transparent;color:#a596f3;
          font-size:22px;
        }
        .side-panel-chat .chat-input-box button:disabled {
          background:transparent;color:#c4bae9;opacity:.82;
        }
        @media(max-width:470px) {
          .chat-msg.pw-original-comment { padding:11px 12px 10px; }
          .pw-original-comment .pw-comment-row { gap:8px; }
          .pw-original-comment .chat-avatar.pw-chat-author-button {
            width:23px; height:23px; min-width:23px; flex-basis:23px;
          }
          .pw-original-comment .chat-meta .user { font-size:12px; }
          .pw-original-comment .text { font-size:13px; line-height:1.48; }
          .pw-comment-footer { margin-left:31px; }
        }
        @media(prefers-reduced-motion:reduce) {
          .chat-msg.pw-original-comment { transition:none; }
        }
        .pw-chat-profile-backdrop{
          position:absolute;inset:0;z-index:80;display:grid;
          place-items:center;padding:30px 12px;background:rgba(0,0,0,.76)
        }
        /* PW Watch screenshot-matched 370 x ~240px profile card. A Level 9
           user can be blue OR gold; the theme comes from profile values,
           rather than a single hard-coded "Level 9 means blue" assumption. */
        .pw-chat-profile-card{
          --pw-profile-cover:#647184;
          --pw-profile-edge:#c8d0dc;
          --pw-profile-avatar-edge:#fff;
          position:relative;width:100%;max-width:370px;margin:24px 0 18px;
          border:1px solid var(--pw-profile-edge);
          border-radius:12px;background:#fff;
          box-shadow:0 17px 43px rgba(0,0,0,.19);
          text-align:center;overflow:visible;box-sizing:border-box;
        }
        .pw-chat-profile-card.theme-blue{
          --pw-profile-cover:#285392;
          --pw-profile-edge:#98b4dd;
        }
        .pw-chat-profile-card.theme-green{
          --pw-profile-cover:#384800;
          --pw-profile-edge:#a8b37d;
        }
        .pw-chat-profile-card.theme-gold{
          --pw-profile-cover:#63450f;
          --pw-profile-edge:#c4a43c;
        }
        .pw-chat-profile-card.theme-bronze{
          --pw-profile-cover:#82502c;
          --pw-profile-edge:#d4b499;
        }
        .pw-chat-profile-portrait{
          position:absolute;z-index:3;top:-37px;left:50%;transform:translateX(-50%);
          width:74px;height:74px;border:2px solid var(--pw-profile-avatar-edge);
          border-radius:50%;box-sizing:border-box;
          display:grid;place-items:center;overflow:hidden;background:#d5d8dd;
          color:#fff;font-size:21px;font-weight:800
        }
        .pw-chat-profile-portrait img{width:100%;height:100%;object-fit:cover}
        .pw-chat-profile-cover{
          box-sizing:border-box;
          position:relative;display:flex;align-items:center;justify-content:flex-end;
          min-height:86px;padding:43px 10px 15px;border-radius:10px 10px 0 0;
          background-color:var(--pw-profile-cover);
          background-image:
            repeating-linear-gradient(45deg,transparent 0 30px,rgba(0,0,0,.35) 30px 32px,transparent 32px 61px),
            repeating-linear-gradient(-45deg,transparent 0 30px,rgba(0,0,0,.35) 30px 32px,transparent 32px 61px);
          color:#fff;
        }
        .pw-chat-profile-cover strong{
          color:#fff;font-size:17px;font-weight:650;line-height:1.25;
          text-shadow:0 1px 1px rgba(0,0,0,.13);
        }
        .pw-chat-profile-stats{
          display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
          gap:9px;padding:14px 13px 12px;justify-content:stretch
        }
        .pw-chat-profile-stats>div{
          display:grid;grid-template-columns:41px minmax(0,1fr);
          grid-template-rows:auto auto;align-items:center;
          min-width:0;min-height:60px;column-gap:7px;row-gap:2px;
          padding:8px 8px;border:1px solid #d3d5df;border-radius:5px;
          background:linear-gradient(#fff,#f1f2f6);text-align:left
        }
        .pw-profile-stat-icon{
          grid-row:1 / 3;align-self:center;justify-self:center;
          width:37px;min-height:37px;display:grid;place-items:center;
          font-size:29px;text-align:center;line-height:1;
        }
        .pw-profile-stat-level { position:relative; }
        .pw-profile-level-badge-image {
          display:block;position:absolute;inset:0;
          width:100%;height:100%;object-fit:contain;
        }
        .pw-profile-stat-xp{
          width:37px;height:40px;min-height:40px;
          color:#293e5a;font-size:14px;font-weight:850;
          background:linear-gradient(135deg,#e3eaf5,#92a6c5);
          border:2px solid #6c87af;
          clip-path:polygon(50% 0,92% 20%,92% 74%,50% 100%,8% 74%,8% 20%);
        }
        .pw-chat-profile-stats b{min-width:0;font-size:13px;color:#292a33;
          font-weight:750;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        .pw-chat-profile-stats small{min-width:0;font-size:10px;color:#777984}
        .pw-profile-unavailable{padding:18px 12px 22px;font-size:12px;color:#777984}
        .pw-chat-profile-close{
          position:absolute;top:calc(100% + 15px);right:calc(50% - 15px);
          width:30px;height:30px;border-radius:50%;border:none;background:#e8e8ed;
          color:#35353c;display:grid;place-items:center;cursor:pointer;font-size:21px
        }
        @media(max-width:470px){
          .pw-chat-profile-card{max-width:345px}
          .pw-chat-profile-stats{padding:12px 10px 11px;gap:7px}
        }

        .chat-refresh-note {
          margin:8px 10px;
          padding:7px 10px;
          border-radius:8px;
          color:#81752e;
          background:#fffbea;
          font-size:11px;
          text-align:center;
        }

        .load-more-comments {
          align-self:center;
          margin:10px auto 4px;
          border:1px solid #ded9f7;
          background:#fff;
          color:#6750d9;
          border-radius:18px;
          padding:8px 14px;
          font-size:12px;
          font-weight:700;
          cursor:pointer;
        }
        .load-more-comments:disabled { opacity:.55; cursor:default; }

        .scroll-bottom-btn {
          position:sticky;
          bottom:8px;
          align-self:center;
          margin-top:-42px;
          z-index:50;
          min-width:38px;
          height:38px;
          padding:0 10px;
          border:0;
          border-radius:19px;
          background:#6e54e8;
          color:#fff;
          display:flex;
          align-items:center;
          justify-content:center;
          gap:4px;
          box-shadow:0 4px 12px rgba(64,45,148,.28);
          cursor:pointer;
        }
        .scroll-bottom-btn span { font-size:10px; font-weight:800; }

        .chat-foot {
          padding:10px 12px;
          background:#fff;
          border-top:1px solid #eee;
          flex-shrink:0;
        }
        .chat-input-box {
          display:flex;
          align-items:center;
          min-height:42px;
          background:#f4f5f8;
          border:1px solid transparent;
          border-radius:23px;
          padding:3px 8px 3px 14px;
          gap:6px;
          transition:border-color .15s, background .15s;
        }
        .chat-input-box:focus-within { border-color:#cfc5ff; background:#fff; }
        .chat-input-box input {
          min-width:0;
          flex:1;
          border:0;
          outline:0;
          background:transparent;
          padding:8px 0;
          color:#27272c;
          font-size:13px;
        }
        .chat-char-count { min-width:0; color:#aaa; font-size:9px; white-space:nowrap; }
        .chat-input-box button {
          width:34px;
          height:34px;
          border:0;
          border-radius:50%;
          background:#6e54e8;
          color:#fff;
          display:flex;
          align-items:center;
          justify-content:center;
          font-size:15px;
          cursor:pointer;
        }
        .chat-input-box button:disabled { background:#d8d6df; cursor:default; }

        .live-chat-foot { padding:8px 10px 9px; }
        .live-chat-actions {
          display:flex;
          align-items:center;
          gap:4px;
          padding:7px 2px 0;
          overflow-x:auto;
          scrollbar-width:none;
        }
        .live-chat-actions::-webkit-scrollbar { display:none; }
        .live-chat-actions button {
          flex:0 0 auto;
          min-width:39px;
          height:34px;
          padding:0 8px;
          border:1px solid #eceaf4;
          border-radius:17px;
          background:#fff;
          color:#555;
          font-size:13px;
          font-weight:700;
          cursor:pointer;
        }
        .live-chat-actions button:hover { background:#f5f2ff; color:#664cd7; border-color:#ddd6ff; }
        .live-chat-actions .type-action {
          min-width:62px;
          border-color:#6e54e8;
          background:#6e54e8;
          color:#fff;
        }
        .live-chat-actions .live-chat-refresh-action {
          display:inline-flex;align-items:center;justify-content:center;gap:4px;
          min-width:63px;background:#f7f7fb;color:#55586b;border-color:#e6e5ef;
          font-size:11px;
        }
        .live-chat-actions .live-chat-refresh-action:disabled {
          opacity:.65;cursor:progress;
        }

        .live-reaction-float-layer {
          position:absolute;
          right:6px;
          top:78px;
          bottom:82px;
          width:76px;
          z-index:55;
          pointer-events:none;
          overflow:hidden;
        }
        .live-reaction-float {
          position:absolute;
          right:0;
          bottom:4px;
          display:flex;
          flex-direction:column;
          align-items:center;
          gap:2px;
          animation:pwReactionFloat 1.9s ease-out forwards;
        }
        .reaction-float-emoji { font-size:30px; line-height:1; filter:drop-shadow(0 2px 2px rgba(0,0,0,.16)); }
        .reaction-float-you { background:#efe9ff; color:#6b52df; border-radius:10px; padding:2px 7px; font-size:10px; font-weight:700; box-shadow:0 1px 4px rgba(0,0,0,.08); }
        @keyframes pwReactionFloat { 0%{opacity:0;transform:translateY(18px) scale(.75)} 12%{opacity:1;transform:translateY(0) scale(1)} 75%{opacity:1} 100%{opacity:0;transform:translateY(-185px) scale(1.08)} }

        .timeline-body { padding: 15px; display: flex; flex-direction: column; gap: 15px; background: #f4f5f8;}
        .slide-card { position: relative; background: #000; border-radius: 8px; overflow: hidden; border: 1px solid #ddd; cursor: pointer; transition: all 0.2s; box-shadow: 0 2px 4px rgba(0,0,0,0.05); width: 100%; aspect-ratio: 16/9; flex-shrink: 0; display: flex; align-items: center; justify-content: center;}
        .slide-card:hover { transform: scale(1.02); border-color: #7a63ff; }
        .active-slide { border: 2px solid #7a63ff; box-shadow: 0 0 15px rgba(122,99,255,0.6); transform: scale(1.02); }
        .active-badge { background: #5c4cdb !important; box-shadow: 0 -2px 10px rgba(0,0,0,0.2); }
        .slide-img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .slide-badge { position: absolute; bottom: 0; left: 0; background: #7a63ff; color: white; padding: 4px 10px; font-size: 11px; font-weight: bold; border-top-right-radius: 8px; z-index: 2; transition: background 0.3s;}
        .attachments-body { padding: 10px; display: flex; flex-direction: column; gap: 10px; }
        .attachment-card { display: flex; align-items: center; gap: 15px; padding: 15px; background: #fff; border: 1px solid #eee; border-radius: 8px; text-decoration: none; color: #333; transition: background 0.2s;}
        .attachment-card:hover { background: #f9f9f9; }
        .att-icon { font-size: 24px; }
        .att-info { display: flex; flex-direction: column; gap: 4px; }
        .att-title { font-weight: 600; font-size: 14px; line-height: 1.3;}
        .att-kind { font-size: 11px; color: #888; font-weight: bold;}

        .device-modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.85); z-index: 999999; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(5px); }
        .device-modal { background: #1c1c1e; padding: 25px; border-radius: 16px; width: 90%; max-width: 420px; display: flex; flex-direction: column; gap: 15px; border: 1px solid #333; box-shadow: 0 10px 30px rgba(0,0,0,0.8); }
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
          /* In wide mode the video and selected Comments/Timeline/Polls/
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
             - panel open: compact 16:9 video at the top and Chat/Timeline/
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
      `}</style>
    </main>
  );
}

export default function WatchPage() {
  return <Suspense fallback={<div style={{background:'#000', height:'100vh'}} />}><WatchVideoInner /></Suspense>;
}
