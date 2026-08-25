"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type Quality = { id: number; height: number; bandwidth: number; label: string; active: boolean; };
type ChatMessage = { id: string; user: string; text: string; time: string; badge1?: number; badge2?: number; isLocal?: boolean; isAuto?: boolean };
type Slide = { id: string; url: string; time: number; label: string };
type Attachment = { id: string; title: string; url: string; kind: string };
type Reaction = { id: number; emoji: string; x: number };

function s(v: unknown) { return String(v ?? "").trim(); }

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0 || isNaN(sec)) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  if (h > 0) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

const RECORDED_AUTO_COMMENTS = [
  ["PW MAX Community", "Class ka concept clear ho gaya 👍"],
  ["PW MAX Community", "Important point ko note kar lena."],
  ["PW MAX Community", "Revision ke time ye part dobara dekhna useful hai."],
  ["PW MAX Community", "Lecture ka pace mast hai 🔥"],
  ["PW MAX Community", "DPP ke saath revise karna mat bhoolna."],
];

const LIVE_AUTO_MESSAGES = [
  ["PW MAX Live", "Sir ek baar formula repeat kar dijiye 🙏"],
  ["PW MAX Live", "Yes sir, clear hai ✅"],
  ["PW MAX Live", "Attendance done 🔥"],
  ["PW MAX Live", "Aaj ka session mast chal raha hai"],
  ["PW MAX Live", "Notes bana rahe hain sir 👍"],
  ["PW MAX Live", "Live live ❤️"],
];

function relativeChatTime(value: unknown) {
  const raw = s(value);
  if (!raw) return "now";
  const t = new Date(raw).getTime();
  if (!Number.isFinite(t)) return "now";
  const diff = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diff < 60) return "now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86400)}d`;
}

const SHAKA_CDN = "https://cdn.jsdelivr.net/npm/shaka-player@4.7.1/dist/shaka-player.compiled.min.js";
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

function WatchVideoInner() {
  const router = useRouter();
  const search = useSearchParams();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<any>(null);
  
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);
  const chatQueueRef = useRef<ChatMessage[]>([]); 
  
  const isHoldingRef = useRef(false);
  const isVODRef = useRef(false); 
  const prevRateRef = useRef(1); 
  const [isDragging, setIsDragging] = useState(false);

  // 🔥 DEVICE SELECTION & PAYLOAD STATE 🔥
  const [videoPayload, setVideoPayload] = useState<any>(null);
  const [playbackDeviceMode, setPlaybackDeviceMode] = useState<'pending' | 'DASH' | 'HLS'>('pending');
  const playbackRequestRef = useRef(0);
  const autoFallbackRef = useRef(false);

  // Core State
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);

  // Settings State
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);

  // Time State
  const [displayCurrent, setDisplayCurrent] = useState(0);
  const [displayDuration, setDisplayDuration] = useState(0);
  const [displayBuffered, setDisplayBuffered] = useState(0);
  const [liveSeekStart, setLiveSeekStart] = useState(0);
  const [liveSeekEnd, setLiveSeekEnd] = useState(0);
  const [liveBehindSeconds, setLiveBehindSeconds] = useState(0);
  const [streamKind, setStreamKind] = useState<'unknown' | 'live' | 'recorded'>('unknown');
  
  const [isLiveStream, setIsLiveStream] = useState(false);
  const [showGoLive, setShowGoLive] = useState(false);
  const [showHoldIndicator, setShowHoldIndicator] = useState(false);

  // Multi-Panel & Chat State
  const [activePanel, setActivePanel] = useState<'none' | 'chat' | 'timeline' | 'attachments'>('none');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatOff, setIsChatOff] = useState(false); 
  const [showScrollDown, setShowScrollDown] = useState(false); 
  const [slides, setSlides] = useState<Slide[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [scheduleSlug, setScheduleSlug] = useState(""); 
  const [reactions, setReactions] = useState<Reaction[]>([]); 
  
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
    };
  }, [search]);

  const progressStart = isLiveStream ? liveSeekStart : 0;
  const progressEnd = isLiveStream ? liveSeekEnd : displayDuration;
  const progressSpan = Math.max(0.001, progressEnd - progressStart);
  const progressPercent = Math.max(0, Math.min(100, ((displayCurrent - progressStart) / progressSpan) * 100));
  const bufferPercent = Math.max(0, Math.min(100, ((displayBuffered - progressStart) / progressSpan) * 100));
  const liveWindowSeconds = Math.max(0, liveSeekEnd - liveSeekStart);

  const activeSlideId = useMemo(() => {
    let id = null;
    slides.forEach(s => {
      if (displayCurrent >= s.time) id = s.id;
    });
    return id;
  }, [displayCurrent, slides]);

  // ================= 🚀 HARDWARE BACK BUTTON (FULLSCREEN FIX) 🚀 =================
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

  // ================= 🚀 CONTAINER-AWARE VIDEO URL FETCH 🚀 =================
  useEffect(() => {
    if (playbackDeviceMode === 'pending' || !params.parentId || !params.childId) return;

    const requestId = ++playbackRequestRef.current;
    const ctl = new AbortController();

    async function fetchVideoUrlForMode() {
      setLoading(true);
      setError("");
      setVideoPayload(null);

      try {
        const qs = new URLSearchParams({
          type: "BATCHES",
          videoContainerType: playbackDeviceMode,
          childId: params.childId,
          parentId: params.parentId,
          reqTime: Date.now().toString(),
        });

        const apiRes = await fetch(`/api/get-video-url?${qs.toString()}`, {
          credentials: 'include',
          cache: 'no-store',
          signal: ctl.signal,
        });
        const payload = await apiRes.json().catch(() => ({}));

        if (!apiRes.ok || !payload?.success || !payload?.data?.url) {
          throw new Error(payload?.message || `Video URL request failed (${apiRes.status})`);
        }

        if (requestId !== playbackRequestRef.current || ctl.signal.aborted) return;
        setVideoPayload(payload);
      } catch (e: any) {
        if (e?.name === 'AbortError' || requestId !== playbackRequestRef.current) return;
        setError(e?.message || 'Failed to fetch stream URL.');
        setLoading(false);
      }
    }

    void fetchVideoUrlForMode();
    return () => ctl.abort();
  }, [playbackDeviceMode, params.parentId, params.childId]);

  // ================= 🕒 TIMELINE FETCHER (SMART LOAD: ONCE FOR VOD) 🕒 =================
  useEffect(() => {
    let interval: any;
    const fetchTimelineAndSlug = async () => {
      if (!params.parentId || !params.childId) return;
      try {
        const fetchUrl = `/api/get-timeline?batchId=${params.parentId}&scheduleId=${params.childId}&subjectId=${params.subjectId}&_t=${Date.now()}`;
        const res = await fetch(fetchUrl, { credentials: 'include', cache: 'no-store' });
        const json = await res.json();
        
        if (json?.data?.slug) setScheduleSlug(json.data.slug);
        let fetchedSlides = [];
        if (json && json.data && Array.isArray(json.data.slides)) fetchedSlides = json.data.slides;
        else if (json && Array.isArray(json.slides)) fetchedSlides = json.slides;
        else if (json && json.data && Array.isArray(json.data)) fetchedSlides = json.data;
        else if (Array.isArray(json)) fetchedSlides = json;
        
        if (fetchedSlides.length > 0) {
          const validSlides: Slide[] = [];
          for (let i = 0; i < fetchedSlides.length; i++) {
            const s = fetchedSlides[i];
            let rawUrl = "";
            if (s.img && s.img.baseUrl && s.img.key) rawUrl = `${String(s.img.baseUrl).trim().replace(/\/+$/, '')}/${String(s.img.key).trim().replace(/^\/+/, '')}`;
            else if (s.img?.key) rawUrl = `https://d2bps9p1kiy4ka.cloudfront.net/${String(s.img.key).trim().replace(/^\/+/, '')}`;
            else if (s.url || s.imageUrl || s.image) rawUrl = String(s.url || s.imageUrl || s.image).trim();

            if (rawUrl) {
                const connector = rawUrl.includes("?") ? "&" : "?";
                rawUrl = rawUrl + connector + "pwfix=12";
                let time = parseInt(s.timeStamp || s.time || s.timestamp || "0", 10);
                if (time > 10000000) time = Math.floor(time / 1000); 
                validSlides.push({ id: String(s._id || s.id || `slide-${i}`), url: rawUrl, time: time, label: `Slide ${s.serialNumber || i + 1}` });
            }
          }
          setSlides(validSlides);
        }
      } catch (e) {}
    };

    fetchTimelineAndSlug();
    
    interval = setInterval(() => {
        if (isVODRef.current) {
            clearInterval(interval);
            return;
        }
        fetchTimelineAndSlug();
    }, 15000); 

    return () => clearInterval(interval);
  }, [params.parentId, params.childId, params.subjectId]);

  // ================= ❤️ LIVE REACTIONS + AUTO CHAT =================
  const pushReaction = useCallback((emoji = '❤️') => {
    if (!isLiveStream) return;
    const newReact: Reaction = {
      id: Date.now() + Math.random(),
      emoji,
      x: Math.floor(Math.random() * 46 - 23),
    };
    setReactions(prev => [...prev, newReact].slice(-18));
    window.setTimeout(() => {
      setReactions(prev => prev.filter(r => r.id !== newReact.id));
    }, 2200);
  }, [isLiveStream]);

  useEffect(() => {
    if (!isLiveStream) return;
    const emojis = ['❤️', '🔥', '😂', '👍', '👏', '🎉', '💯'];
    const interval = window.setInterval(() => {
      if (Math.random() > 0.35) pushReaction(emojis[Math.floor(Math.random() * emojis.length)]);
    }, 950);
    return () => window.clearInterval(interval);
  }, [isLiveStream, pushReaction]);

  // Real live chat keeps polling; recorded comments load once.
  useEffect(() => {
    if (activePanel !== 'chat' || streamKind === 'unknown') return;
    let interval: any;

    const fetchChat = async () => {
      if (!params.parentId || !params.childId) return;
      try {
        const res = await fetch(`/api/get-chat?parentId=${params.parentId}&childId=${params.childId}&videoId=${params.videoId}&page=1`, { credentials: 'include', cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        let commentsArray: any[] = [];
        if (Array.isArray(json)) commentsArray = json;
        else if (Array.isArray(json?.data)) commentsArray = json.data;
        else if (Array.isArray(json?.items)) commentsArray = json.items;
        else if (Array.isArray(json?.comments)) commentsArray = json.comments;
        else if (Array.isArray(json?.data?.comments)) commentsArray = json.data.comments;
        else if (Array.isArray(json?.data?.items)) commentsArray = json.data.items;
        else if (Array.isArray(json?.data?.data)) commentsArray = json.data.data;

        const realMsgs: ChatMessage[] = [...commentsArray].reverse().map((c: any) => {
          const creatorName = c.createdBy?.name || [c.createdBy?.firstName, c.createdBy?.lastName].filter(Boolean).join(' ');
          const userName = creatorName || (c.firstName ? `${c.firstName} ${c.lastName || ''}`.trim() : null) || c.name || 'Student';
          return {
            id: String(c._id || c.id || `real-${Math.random()}`),
            user: userName,
            text: s(c.message || c.text || c.comment?.message || c.comment?.text || c.comment),
            time: relativeChatTime(c.createdAt || c.updatedAt || c.time),
            isLocal: false,
            isAuto: false,
          };
        }).filter((c: ChatMessage) => c.text);

        setIsChatOff(false);

        if (streamKind === 'live') {
          setChatMessages(prev => {
            const existingIds = new Set([...prev, ...chatQueueRef.current].map(m => m.id));
            const fresh = realMsgs.filter(m => !existingIds.has(m.id));
            if (fresh.length) chatQueueRef.current = [...chatQueueRef.current, ...fresh];
            return prev;
          });
        } else {
          const autoRows: ChatMessage[] = RECORDED_AUTO_COMMENTS.map(([user, text], i) => ({
            id: `auto-vod-${i}`, user, text, time: `${i + 2}m`, isAuto: true, isLocal: false,
          }));
          setChatMessages(prev => {
            const existing = new Set(prev.map(m => m.id));
            const merged = [...prev];
            for (const row of [...realMsgs, ...autoRows]) if (!existing.has(row.id)) { existing.add(row.id); merged.push(row); }
            return merged.slice(-500);
          });
        }
      } catch {
        if (streamKind === 'recorded') {
          setChatMessages(prev => prev.length ? prev : RECORDED_AUTO_COMMENTS.map(([user, text], i) => ({
            id: `auto-vod-${i}`, user, text, time: `${i + 2}m`, isAuto: true, isLocal: false,
          })));
        }
      }
    };

    void fetchChat();
    if (streamKind === 'live') interval = window.setInterval(fetchChat, 3000);
    return () => { if (interval) window.clearInterval(interval); };
  }, [params.parentId, params.childId, params.videoId, activePanel, streamKind]);

  useEffect(() => {
    if (activePanel !== 'chat' || streamKind !== 'live') return;
    let timeout = 0;
    const scheduleNext = () => {
      timeout = window.setTimeout(() => {
        const [user, text] = LIVE_AUTO_MESSAGES[Math.floor(Math.random() * LIVE_AUTO_MESSAGES.length)];
        chatQueueRef.current.push({
          id: `auto-live-${Date.now()}-${Math.random()}`,
          user, text, time: 'now', isAuto: true, isLocal: false,
        });
        scheduleNext();
      }, 3500 + Math.floor(Math.random() * 3500));
    };
    scheduleNext();
    return () => window.clearTimeout(timeout);
  }, [activePanel, streamKind]);

  // Keep chat animation light on mobile and desktop.
  useEffect(() => {
    const speed = streamKind === 'live' ? 240 : 500;
    const chatInterval = window.setInterval(() => {
      const nextMsg = chatQueueRef.current.shift();
      if (nextMsg) setChatMessages(prev => [...prev, nextMsg].slice(-300));
    }, speed);
    return () => window.clearInterval(chatInterval);
  }, [streamKind]);

  // 🔥 CHAT OPEN HOTE HI SCROLL TO BOTTOM (INSTANT FIX) 🔥
  useEffect(() => {
    if (activePanel === 'chat') {
        const checkScroll = setInterval(() => {
            if (chatEndRef.current) {
                chatEndRef.current.scrollIntoView({ behavior: 'auto' });
                clearInterval(checkScroll);
            }
        }, 100);
        setTimeout(() => clearInterval(checkScroll), 1000); 
    }
  }, [activePanel]);

  const handleChatScroll = () => {
    if (!chatBodyRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatBodyRef.current;
    if (scrollHeight - scrollTop - clientHeight > 150) {
      setShowScrollDown(true);
    } else {
      setShowScrollDown(false);
    }
  };

  const scrollToBottom = () => {
    if (chatEndRef.current) {
        chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
    setShowScrollDown(false);
  };

  useEffect(() => { 
    if(activePanel === 'chat' && !showScrollDown && chatEndRef.current) {
        chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, activePanel]);

  const fetchAttachments = async () => {
    if (activePanel === 'attachments') { setActivePanel('none'); return; }
    setActivePanel('attachments');
    setLoadingAttachments(true);
    try {
      const qs = new URLSearchParams({ batchId: params.parentId, scheduleId: params.childId, subjectId: params.subjectId, title: params.title, scheduleSlug: scheduleSlug });
      const res = await fetch(`/api/schedule-details?${qs.toString()}`, { credentials: 'include' });
      const json = await res.json();
      if (json.success && Array.isArray(json.items)) setAttachments(json.items);
      else setAttachments([]);
    } catch (e) { setAttachments([]); }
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

  // ================= 🚀 VIDEO ENGINE INIT 🚀 =================
  useEffect(() => {
    if (playbackDeviceMode === 'pending' || !videoPayload) return;

    let cancelled = false;
    async function boot() {
      setLoading(true); setError("");
      if (!params.parentId || !params.childId) { setError("Missing URL parameters."); setLoading(false); return; }
      const video = videoRef.current; if (!video) return;

      try {
        await destroyPlayer();
        
        if (!videoPayload?.success || !videoPayload?.data?.url) throw new Error(videoPayload?.message || "Failed to fetch stream URL.");

        // IMPORTANT: use the exact URL returned for the selected container.
        // Do not rewrite .mpd -> .m3u8 because signatures and paths can differ.
        const proxyUrl = String(videoPayload.data.url);

        const shaka: any = await loadShakaFromCdn();
        shaka.polyfill.installAll();
        const player = new shaka.Player();
        await player.attach(video);
        playerRef.current = player;

        const describeShakaError = (err: any) => {
          const code = Number(err?.code || err?.detail?.code || 0);
          if (code === 6012) return "DRM license server missing for this DASH stream (Shaka 6012).";
          if (code === 6007) return "DRM license request failed (Shaka 6007).";
          if (code === 6008) return "DRM license response was rejected (Shaka 6008).";
          if (code) return `Shaka ${code}: ${err?.message || 'Playback failed'}`;
          return err?.message || "Unable to start video.";
        };

        player.addEventListener('error', (event: any) => {
          const detail = event?.detail || event;
          const code = Number(detail?.code || 0);

          // Safe fallback: if protected DASH has no configured license server, ask
          // the backend for its real HLS variant instead of fabricating an HLS URL.
          if (code === 6012 && playbackDeviceMode === 'DASH' && !autoFallbackRef.current) {
            autoFallbackRef.current = true;
            setError("DASH needs a license server. Trying HLS…");
            setPlaybackDeviceMode('HLS');
            return;
          }

          setError(describeShakaError(detail));
        });

        // Authorized DRM integration only: use a license server/token when the backend provides one.
        const licenseUrl = s(videoPayload?.data?.licenseUrl);
        const licenseToken = s(videoPayload?.data?.licenseToken);
        if (licenseUrl) {
          const keySystem = s(videoPayload?.data?.keySystem) || 'com.widevine.alpha';
          player.configure({
            drm: { servers: { [keySystem]: licenseUrl } },
          });
          if (licenseToken) {
            player.getNetworkingEngine().registerRequestFilter((type: any, request: any) => {
              if (type === shaka.net.NetworkingEngine.RequestType.LICENSE) {
                request.headers = { ...(request.headers || {}), authorization: `Bearer ${licenseToken}` };
              }
            });
          }
        }

        player.addEventListener('buffering', (e: any) => setIsBuffering(e.buffering));

        player.configure({ 
          abr: { enabled: true, defaultBandwidthEstimate: 1500000 }, 
          streaming: { 
            jumpLargeGaps: true,
            bufferingGoal: 30,
            rebufferingGoal: 2,
            bufferBehind: 45,
          },
          manifest: { dash: { ignoreMinBufferTime: true }, hls: { ignoreTextStreamFailures: true } },
        });

        player.addEventListener("trackschanged", () => syncQualities(player));
        player.addEventListener("adaptation", () => syncQualities(player));

        if (cancelled) return;
        await player.load(proxyUrl);
        if (cancelled) return;

        const isLive = player.isLive();
        setIsLiveStream(isLive);
        setStreamKind(isLive ? 'live' : 'recorded');
        isVODRef.current = !isLive; 
        
        if (isLive) {
          player.configure({ streaming: { bufferingGoal: 12, rebufferingGoal: 1, bufferBehind: 120, lowLatencyMode: true }});
        } else {
          // YouTube-like VOD feel: keep a larger forward buffer ready when bandwidth allows.
          player.configure({ streaming: { bufferingGoal: 45, rebufferingGoal: 2, bufferBehind: 45, lowLatencyMode: false }});
        }

        syncQualities(player);
        setLoading(false);
        try { await video.play(); } catch {}
      } catch (e: any) {
        if (cancelled) return;
        const code = Number(e?.code || e?.detail?.code || 0);
        if (code === 6012 && playbackDeviceMode === 'DASH' && !autoFallbackRef.current) {
          autoFallbackRef.current = true;
          setError("DASH needs a license server. Trying HLS…");
          setLoading(false);
          setPlaybackDeviceMode('HLS');
          return;
        }
        if (code === 6012) setError("Shaka 6012: this protected stream needs an authorized DRM license server.");
        else if (code) setError(`Shaka ${code}: ${e?.message || 'Playback failed'}`);
        else setError(e?.message || "Unable to start video.");
        setLoading(false);
      }
    }
    void boot();
    return () => { cancelled = true; void destroyPlayer(); };
  }, [params.parentId, params.childId, destroyPlayer, syncQualities, playbackDeviceMode, videoPayload]);

  useEffect(() => {
    const timer = setInterval(() => {
      const player = playerRef.current;
      const video = videoRef.current;
      if (!player || !video) return;

      try {
        const range = player.seekRange();
        if (!range) return;

        const start = Number(range.start || 0);
        const end = Number(range.end || 0);
        let d = isLiveStream ? end : (video.duration || end);
        let c = video.currentTime;

        if (isNaN(d) || d < 0) d = 0;
        if (isNaN(c) || c < 0) c = 0;

        setDisplayDuration(d);
        if (!isDragging) setDisplayCurrent(c);

        const b = video.buffered;
        let maxBuf = c;
        for (let i = 0; i < b.length; i++) {
          if (b.start(i) <= c && c <= b.end(i)) { maxBuf = b.end(i); break; }
        }
        if (maxBuf === c && b.length > 0) maxBuf = b.end(b.length - 1);
        setDisplayBuffered(maxBuf);

        if (isLiveStream) {
          const behind = Math.max(0, end - c);
          setLiveSeekStart(start);
          setLiveSeekEnd(end);
          setLiveBehindSeconds(behind);
          setShowGoLive(behind > 3);
        } else {
          setLiveSeekStart(0);
          setLiveSeekEnd(0);
          setLiveBehindSeconds(0);
          setShowGoLive(false);
        }
      } catch (e) {}
    }, 500);
    return () => clearInterval(timer);
  }, [isDragging, isLiveStream]);

  useEffect(() => {
    const video = videoRef.current; if (!video) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    video.addEventListener("play", onPlay); 
    video.addEventListener("pause", onPause);
    return () => { video.removeEventListener("play", onPlay); video.removeEventListener("pause", onPause); };
  }, []);

  let mouseTimer: any = null;
  const handleMouseMove = () => {
    setShowControls(true);
    if (mouseTimer) clearTimeout(mouseTimer);
    mouseTimer = setTimeout(() => setShowControls(false), 3000);
  };

  const togglePlay = () => {
      if (videoRef.current) {
          if (videoRef.current.paused) videoRef.current.play().catch(()=>{});
          else videoRef.current.pause();
      }
  };
  
  const seekSliderChange = (e: any) => {
    if (!videoRef.current) return;
    const val = Number(e.target.value);
    setDisplayCurrent(val);
    videoRef.current.currentTime = val;
  };

  const seekToSlide = (timeInSec: number) => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = timeInSec;
    videoRef.current.play().catch(()=>{}); 
  };

  const skip = (sec: number) => {
    const video = videoRef.current;
    if (!video) return;
    const min = isLiveStream ? liveSeekStart : 0;
    const max = isLiveStream ? liveSeekEnd : (Number.isFinite(video.duration) ? video.duration : displayDuration);
    video.currentTime = Math.max(min, Math.min(max || video.currentTime + sec, video.currentTime + sec));
  };
  
  const jumpToLive = () => {
    if (playerRef.current && videoRef.current) {
      const end = Number(playerRef.current.seekRange()?.end || liveSeekEnd || 0);
      videoRef.current.currentTime = Math.max(0, end - 0.15);
      setRate(1); videoRef.current.playbackRate = 1;
      videoRef.current.play().catch(() => {});
    }
  };
  
  const fullscreen = async () => {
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

  const handleBackBtn = () => {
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

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return; 
    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true;
      if (videoRef.current) { prevRateRef.current = rate; videoRef.current.playbackRate = 2; setRate(2); }
      setShowHoldIndicator(true);
    }, 300); 
  };
  
  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (isHoldingRef.current) {
      if (videoRef.current) { videoRef.current.playbackRate = prevRateRef.current; setRate(prevRateRef.current); }
      setShowHoldIndicator(false); isHoldingRef.current = false;
    } else {
      togglePlay();
    }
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
    if (!chatInput.trim()) return;
    setChatMessages(prev => [...prev, { id: "l_"+Date.now(), user: "PW Max", text: chatInput, time: "now", isLocal: true, isAuto: false }]);
    setChatInput("");
    scrollToBottom();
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
    else { window.open(att.url, "_blank"); }
  };

  return (
    <main className="watch-page" onMouseMove={handleMouseMove} onMouseLeave={() => setShowControls(false)} onTouchStart={handleMouseMove}>
      
      <div id="player-wrapper" className={`player-wrapper ${activePanel !== 'none' ? 'panel-open' : ''}`}>
        
        {/* ================= VIDEO AREA ================= */}
        <div 
          className="video-area" 
          onPointerDown={handlePointerDown} 
          onPointerUp={handlePointerUp} 
          onPointerLeave={handlePointerUp} 
          onPointerCancel={handlePointerUp}
        >
          {/* 🔥 FIXED CENTERED MODAL 🔥 */}
          {playbackDeviceMode === 'pending' && (
            <div className="device-modal-overlay">
              <div className="device-modal" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
                <h2>Select Playback Device</h2>
                <button className="device-btn" onClick={() => { autoFallbackRef.current = false; setPlaybackDeviceMode("DASH"); }}>
                  <div className="device-icon"><svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg></div>
                  <div className="device-info"><span className="device-title">Android / Windows</span><span className="device-desc">High Quality Dash Stream</span></div>
                </button>
                <button className="device-btn" onClick={() => { autoFallbackRef.current = true; setPlaybackDeviceMode("HLS"); }}>
                  <div className="device-icon"><svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg></div>
                  <div className="device-info"><span className="device-title">iPhone / Mac</span><span className="device-desc">Optimized HLS Stream</span></div>
                </button>
                <button className="device-cancel" onClick={() => router.back()}>Cancel</button>
              </div>
            </div>
          )}

          {/* 🔥 ZOOM FIXED 🔥 */}
          <video ref={videoRef} className={`video-element ${isZoomed ? 'zoomed' : ''}`} playsInline preload="auto" />
          
          {(loading || isBuffering) && playbackDeviceMode !== 'pending' && (
            <div className="spinner-overlay"><div className="goal-goal-spinner" /></div>
          )}

          {error && playbackDeviceMode !== 'pending' && (
            <div className="spinner-overlay error">
              <p>⚠️ {error}</p>
              <button onClick={(e) => { e.stopPropagation(); window.location.reload(); }}>Retry</button>
            </div>
          )}

          {showHoldIndicator && (<div className="hold-indicator">Speeding up 2x ⏩</div>)}

          {/* 🔥 FLOATING REACTIONS RENDER 🔥 */}
          {isLiveStream && reactions.length > 0 && (
             <div className="floating-reactions">
               {reactions.map(r => (
                  <div key={r.id} className="reaction-item" style={{ left: `${r.x}px` }}>{r.emoji}</div>
               ))}
             </div>
          )}
          
          {/* Overlay Controls */}
          <div 
            className={`controls-overlay ${(showControls || !playing) && playbackDeviceMode !== 'pending' ? 'visible' : 'hidden'}`}
            onPointerDown={e => e.stopPropagation()}
            onPointerUp={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
          >
            
            <div className="top-bar">
              <button className="back-btn" onClick={handleBackBtn}>
                 <svg viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor" fill="none" style={{width:'28px', height:'28px'}}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                 </svg>
              </button>
              
              <div style={{display:'flex', gap:'10px'}}>
                {!isLiveStream && !loading && (
                   <button className="ctrl-btn dot-menu" onClick={handleDownload} title="Download Video">
                      <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                   </button>
                )}
                <button className="ctrl-btn dot-menu" onClick={fetchAttachments} style={{color: activePanel === 'attachments' ? '#7a63ff' : 'white'}}>
                   <svg viewBox="0 0 24 24" width="28" height="28"><path fill="currentColor" d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
                </button>
              </div>
            </div>

            <div className="bottom-bar">
              <div className="time-row-above">
                {isLiveStream ? (
                  <div className="live-time-wrap">
                    <span className={`live-state ${showGoLive ? 'behind' : ''}`}><i /> LIVE</span>
                    <span className="live-behind">{showGoLive ? `-${formatTime(liveBehindSeconds)} behind` : 'At live edge'}</span>
                    <span className="live-window">DVR {formatTime(liveWindowSeconds)}</span>
                  </div>
                ) : (
                  <span className="time-display">{formatTime(displayCurrent)} / {formatTime(displayDuration)}</span>
                )}
                <button className="speed-pill" onClick={cycleSpeed}>{rate}x</button>
              </div>

              <div className="progress-container" onMouseDown={()=>setIsDragging(true)} onMouseUp={()=>setIsDragging(false)} onTouchStart={()=>setIsDragging(true)} onTouchEnd={()=>setIsDragging(false)}>
                 <div className="progress-bg"></div>
                 <div className="progress-buffer" style={{ width: `${bufferPercent}%` }}></div>
                 <div className="progress-fill" style={{ width: `${progressPercent}%` }}></div>
                 <input className="progress-slider" type="range" min={progressStart} max={progressEnd || 0} step="0.1" value={Math.max(progressStart, Math.min(progressEnd || displayCurrent, displayCurrent))} onChange={seekSliderChange} />
              </div>
              
              <div className="control-row">
                <div className="left-controls">
                  <button className="ctrl-btn" onClick={togglePlay}>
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
                  
                  {isLiveStream && (
                    <button className={`go-live-badge ${!showGoLive ? 'is-live-edge' : ''}`} onClick={jumpToLive}>
                       {!showGoLive ? '• LIVE' : `Go Live`}
                    </button>
                  )}
                </div>

                <div className="right-controls">
                  <button className="ctrl-btn" onClick={() => setActivePanel(activePanel === 'chat' ? 'none' : 'chat')} style={{color: activePanel === 'chat' ? '#7a63ff' : 'white'}}>
                    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M21 6h-2v9H6v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zm-4 6V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z"/></svg>
                  </button>

                  <button className="ctrl-btn" onClick={() => setActivePanel(activePanel === 'timeline' ? 'none' : 'timeline')} style={{color: activePanel === 'timeline' ? '#7a63ff' : 'white'}}>
                     <svg viewBox="0 0 24 24"><path fill="currentColor" d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>
                  </button>

                  <button className="ctrl-btn" onClick={() => setShowSettings(!showSettings)}>
                    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94c0-0.32-0.02-0.64-0.06-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61 l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l-2.39,0.96c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41 h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.73,8.87 C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12s0.02,0.64,0.06,0.94l-2.03,1.58 c-0.18,0.14-0.23,0.41-0.12,0.61l1.92,3.32c0.12,0.22,0.37,0.29,0.59,0.22l2.39-0.96c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54 c0.05,0.24,0.24,0.41,0.48,0.41h3.84c0.24,0,0.43-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94l2.39,0.96 c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32c0.12-0.22,0.07-0.49-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6 s1.62-3.6,3.6-3.6s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z"/></svg>
                  </button>

                  <button className="ctrl-btn" onClick={() => setIsZoomed(!isZoomed)} title={isZoomed ? "Fit to Screen" : "Zoom to Fill"}>
                     {isZoomed ? (
                        <svg viewBox="0 0 24 24"><path fill="currentColor" d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>
                     ) : (
                        <svg viewBox="0 0 24 24"><path fill="currentColor" d="M15 3l2.3 2.3-2.89 2.87 1.42 1.42L18.7 6.7 21 9V3zM3 9l2.3-2.3 2.87 2.89 1.42-1.42L6.7 5.3 9 3H3zm6 12l-2.3-2.3 2.89-2.87-1.42-1.42L5.3 17.3 3 15v6zm12-6l-2.3 2.3-2.87-2.89-1.42 1.42 2.89 2.87L15 21h6z"/></svg>
                     )}
                  </button>

                  <button className="ctrl-btn" onClick={fullscreen}>
                    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
                  </button>
                </div>
              </div>
            </div>

            {showSettings && (
              <div className="settings-menu" onPointerDown={e => e.stopPropagation()}>
                {!showSpeedMenu && !showQualityMenu ? (
                  <>
                    <button onClick={() => setShowQualityMenu(true)}>Quality <span>{quality === "auto" ? "Auto" : `${quality}p`} ❯</span></button>
                    <button onClick={() => setShowSpeedMenu(true)}>Speed <span>{rate}x ❯</span></button>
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
          <div className="side-panel">
            <div className="panel-head">
               {/* 🔥 RECORDED VS LIVE LABEL 🔥 */}
               <span>
                 {activePanel === 'chat' ? (streamKind === 'live' ? 'Live Chat' : 'Comments') : activePanel === 'timeline' ? 'Timeline' : 'Attachments'}
               </span>
               <div className="panel-actions" onClick={() => setActivePanel('none')}>
                  <svg className="cut-icon-desktop" viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                  <svg className="cut-icon-mobile" viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
               </div>
            </div>

            {/* 🔥 FIXED PINNED COMMENT LOCATION 🔥 */}
            {activePanel === 'chat' && (
              <div className="pinned-chat">
                 <span className="pin-icon">📌</span>
                 <span className="pin-text"><b>PW MAX:</b> Join TG Channel for updates <br/><a href="https://t.me/pw_max" target="_blank" rel="noreferrer">https://t.me/pw_max</a></span>
              </div>
            )}

            {activePanel === 'chat' && (
              <>
                <div className="panel-body chat-body" ref={chatBodyRef} onScroll={handleChatScroll}>
                  {isChatOff ? (
                     <div className="chat-off-msg">Chat is currently off 🔕</div>
                  ) : (
                    chatMessages.map(msg => (
                      <div key={msg.id} className="chat-msg">
                        <div className="chat-meta">
                          <div className="avatar">👤</div>
                          <span className="user">{msg.user}</span>
                          {msg.isAuto && <span className="badge badge-auto">AUTO</span>}
                          {msg.isLocal && <span className="badge badge-local">YOU</span>}
                          {msg.badge1 !== undefined && <span className="badge badge-purple">{msg.badge1}</span>}
                          <span className="time">• {msg.time}</span>
                        </div>
                        <div className="text">{msg.text}</div>
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} style={{ height: "1px", width: "100%" }} />
                  
                  {/* 🔥 SCROLL DOWN BUTTON 🔥 */}
                  {showScrollDown && (
                    <button className="scroll-bottom-btn" onClick={scrollToBottom}>
                       <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
                    </button>
                  )}
                </div>
                
                <div className="panel-foot chat-foot">
                  <form onSubmit={handleSendChat} className="chat-input-box">
                    <input type="text" placeholder={isLiveStream ? "Send live chat" : "Add a comment"} value={chatInput} onChange={e => setChatInput(e.target.value)} />
                    <button type="submit">➤</button>
                    {/* 🔥 SHOW REACTION BUTTON ONLY ON LIVE 🔥 */}
                    {isLiveStream && <button type="button" className="reaction-btn" onClick={() => pushReaction('❤️')} title="Send reaction">❤️</button>}
                  </form>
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
        
        /* 🔥 ZOOM CSS 🔥 */
        .video-element { width: 100%; height: 100%; object-fit: contain; transition: transform 0.3s ease-in-out; }
        .video-element.zoomed { object-fit: cover; transform: scale(1.05); } 

        .side-panel { width: 350px; flex-shrink: 0; display: flex; flex-direction: column; background: #ffffff; color: #000; height: 100%; z-index: 30; border-left: 1px solid #eee; }
        .spinner-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(0,0,0,0.4); z-index: 10; pointer-events: none; }
        .spinner-center { display: flex; justify-content: center; padding: 30px; }
        .goal-goal-spinner { width: 45px; height: 45px; border-radius: 50%; border: 4px solid rgba(255, 255, 255, 0.2); border-top-color: #7a63ff; animation: spin 1s infinite linear; }
        @keyframes spin { 100% { transform: rotate(360deg); } }
        .error { pointer-events: auto; background: rgba(0,0,0,0.8); }
        .error button { margin-top: 15px; padding: 8px 24px; border-radius: 4px; border: none; background: white; color: black; font-weight: bold; cursor: pointer; }
        .hold-indicator { position: absolute; top: 20px; left: 50%; transform: translateX(-50%); background: rgba(0,0,0,0.6); padding: 6px 16px; border-radius: 20px; font-size: 14px; font-weight: bold; z-index: 15; pointer-events: none; }
        .controls-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; transition: opacity 0.3s; background: linear-gradient(rgba(0,0,0,0.6) 0%, transparent 20%, transparent 75%, rgba(0,0,0,0.8) 100%); z-index: 20; }
        .controls-overlay.hidden { opacity: 0; pointer-events: none; }
        .controls-overlay.visible { opacity: 1; pointer-events: auto; }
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
        .live-time-wrap { display:flex; align-items:center; gap:8px; min-width:0; font-size:12px; font-weight:600; }
        .live-state { display:inline-flex; align-items:center; gap:5px; color:#ff4b4b; }
        .live-state i { width:7px; height:7px; border-radius:50%; background:#ff4b4b; box-shadow:0 0 6px rgba(255,75,75,.8); }
        .live-state.behind { color:#fff; }
        .live-behind { color:#fff; opacity:.92; }
        .live-window { color:#c9c9cf; font-weight:500; }
        .progress-container { position: relative; width: 100%; height: 16px; display: flex; align-items: center; cursor: pointer; }
        .progress-bg { position: absolute; left: 0; right: 0; height: 4px; background: rgba(255,255,255,0.3); border-radius: 2px; pointer-events: none; }
        .progress-buffer { position: absolute; left: 0; height: 4px; background: rgba(255,255,255,0.6); border-radius: 2px; pointer-events: none; transition: width 0.1s linear; }
        .progress-fill { position: absolute; left: 0; height: 4px; background: #7a63ff; border-radius: 2px; pointer-events: none; transition: width 0.1s linear; }
        .progress-slider { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; -webkit-appearance: none; }
        .progress-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: #7a63ff; cursor: pointer; }
        .control-row { display: flex; justify-content: space-between; align-items: center; }
        .left-controls, .right-controls { display: flex; align-items: center; gap: 15px; }
        .ctrl-btn { background: transparent; border: none; color: white; width: 32px; height: 32px; cursor: pointer; display:flex; align-items:center; justify-content:center; transition: color 0.2s;}
        .ctrl-btn:hover { transform: scale(1.1); }
        .ctrl-btn svg { width: 24px; height: 24px; }
        .volume-group { display: flex; align-items: center; gap: 5px; }
        .vol-slider { width: 60px; height: 4px; accent-color: #7a63ff; cursor: pointer; opacity: 0; transition: opacity 0.2s; }
        .volume-group:hover .vol-slider { opacity: 1; }
        .go-live-badge { background: #ff4b4b; color: white; border: none; padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: bold; cursor: pointer; display: flex; align-items: center; gap: 4px;}
        .settings-menu { position: absolute; bottom: 70px; right: 20px; background: rgba(28,28,28,0.95); border-radius: 8px; padding: 8px 0; min-width: 180px; display: flex; flex-direction: column; overflow: hidden; backdrop-filter: blur(10px); }
        .settings-menu button { background: transparent; border: none; color: white; padding: 10px 16px; text-align: left; cursor: pointer; font-size: 14px; display: flex; justify-content: space-between; }
        .settings-menu button:hover { background: rgba(255,255,255,0.1); }
        .settings-menu button.active { color: #7a63ff; font-weight: bold; }
        .settings-menu button span { color: #aaa; }
        .settings-menu .back-item { border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 5px; color: #ccc; }
        
        .panel-head { padding: 15px 20px; border-bottom: 1px solid #eef0f3; display: flex; justify-content: space-between; align-items: center; font-weight: 700; font-size: 16px; background: #fff; flex-shrink: 0;}
        .panel-actions { display: flex; gap: 15px; color: #555; cursor: pointer; transition: transform 0.2s; }
        .panel-actions:hover { transform: scale(1.1); }
        .cut-icon-desktop { display: block; }
        .cut-icon-mobile { display: none; }
        .panel-body { flex: 1; overflow-y: auto; background: #fdfdfd; position: relative;}
        
        /* 🔥 PINNED CHAT FIX (OUTSIDE SCROLL) 🔥 */
        .pinned-chat { background: #eef0f3; color: #333; padding: 12px 15px; font-size: 13px; display: flex; gap: 10px; align-items: center; border-bottom: 1px solid #ddd; z-index: 5; flex-shrink: 0; box-shadow: 0 2px 4px rgba(0,0,0,0.05); }
        .pinned-chat a { color: #7a63ff; text-decoration: none; font-weight: bold; }
        .pin-icon { font-size: 18px; }

        /* 🔥 SCROLL BOTTOM BUTTON CSS 🔥 */
        .scroll-bottom-btn { position: absolute; bottom: 80px; left: 50%; transform: translateX(-50%); background: #7a63ff; color: white; border: none; border-radius: 50%; width: 40px; height: 40px; display: flex; justify-content: center; align-items: center; box-shadow: 0 4px 10px rgba(0,0,0,0.3); cursor: pointer; z-index: 50; transition: transform 0.2s; }
        .scroll-bottom-btn:hover { transform: translateX(-50%) scale(1.1); }

        .chat-body { padding: 0 10px; display: flex; flex-direction: column; }
        .chat-off-msg { text-align: center; color: #888; font-weight: bold; padding: 20px; margin-top: 50%; font-size: 14px; background: #f4f5f8; border-radius: 8px; }
        .chat-msg { display: flex; flex-direction: column; padding: 12px 10px; border-bottom: 1px solid #f5f5f5;}
        .chat-meta { display: flex; align-items: center; gap: 8px; font-size: 13px; }
        .chat-meta .avatar { width: 24px; height: 24px; background: #eee; border-radius: 50%; display:flex; align-items:center; justify-content:center; font-size:12px;}
        .chat-meta .user { font-weight: 600; color: #333; }
        .chat-meta .time { color: #999; }
        .chat-meta .badge { padding: 2px 6px; border-radius: 12px; color: white; font-size: 10px; font-weight: bold;}
        .badge-purple { background: #7a63ff; }
        .badge-auto { background:#eef0ff; color:#5b50f6 !important; border:1px solid #dcd8ff; }
        .badge-local { background:#dcfce7; color:#15803d !important; border:1px solid #bbf7d0; }
        .chat-msg .text { font-size: 14px; color: #222; margin-top: 6px; padding-left: 32px; word-break: break-word;}
        .chat-foot { padding: 15px 20px; background: #fff; border-top: 1px solid #eee; flex-shrink: 0;}
        .chat-input-box { display: flex; align-items: center; background: #f4f5f8; border-radius: 24px; padding: 4px 16px; gap: 8px;}
        .chat-input-box input { flex: 1; border: none; background: transparent; padding: 10px 0; outline: none; font-size: 14px; color: #333;}
        .chat-input-box button { background: none; border: none; color: #7a63ff; font-weight: bold; cursor: pointer; font-size: 18px;}
        .reaction-btn { font-size: 20px !important; margin-left: 5px; transition: transform 0.2s; background: transparent; border: none; cursor: pointer;}
        .reaction-btn:hover { transform: scale(1.2); }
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

        /* 🔥 FLOATING REACTIONS CSS 🔥 */
        .floating-reactions { position: absolute; bottom: 80px; right: 15px; width: 60px; height: 300px; pointer-events: none; z-index: 15; display: flex; flex-direction: column-reverse; align-items: center; overflow: visible; }
        .reaction-item { position: absolute; bottom: 0; font-size: 28px; animation: floatUp 2s ease-in forwards; opacity: 0; filter: drop-shadow(0px 2px 4px rgba(0,0,0,0.5)); }
        @keyframes floatUp { 0% { transform: translateY(0) scale(0.5); opacity: 0; } 10% { transform: translateY(-20px) scale(1.2); opacity: 1; } 100% { transform: translateY(-300px) scale(1); opacity: 0; } }

        /* 🔥 DEVICE MODAL STYLES (CENTERED FIXED) 🔥 */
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

        /* 🔥 MOBILE RESPONSIVENESS 🔥 */
        @media (max-width: 900px) and (orientation: portrait) {
          .player-wrapper { flex-direction: column; }
          .cut-icon-desktop { display: none; }
          .cut-icon-mobile { display: block; }
          .video-area { width:100vw !important; height:clamp(180px, 31dvh, 220px) !important; min-height:180px; max-height:220px; flex:none; position:relative; z-index:40; margin:0; padding:0; background:#000; display:block; }
          .player-wrapper.panel-open .video-area { height:clamp(170px, 27dvh, 195px) !important; min-height:170px; max-height:195px; }
          .video-element { width:100%; height:100%; object-fit:contain; }
          .side-panel { width:100vw !important; min-height:0; flex:1; border-left:none; border-top:1px solid #333; }
          .top-bar { padding:8px 10px; }
          .bottom-bar { padding:0 10px 8px; gap:6px; }
          .left-controls, .right-controls { gap:7px; }
          .ctrl-btn { width:28px; height:28px; }
          .ctrl-btn svg { width:21px; height:21px; }
          .skip { display:none; }
          .volume-group { display:none; }
          .settings-menu { right:8px; bottom:52px; max-height:62dvh; overflow:auto; }
          .time-row-above { gap:7px; padding-left:2px; overflow:hidden; }
          .live-time-wrap { gap:6px; font-size:10px; white-space:nowrap; }
          .live-window { display:none; }
          .panel-head { padding:11px 14px; }
          .chat-foot { padding:9px 10px; }
          .pinned-chat { padding:9px 10px; font-size:12px; }
          .vol-slider { display:none; }
        }

        /* 🔥 FULLSCREEN OVERLAY PANEL (Youtube Style side menu) 🔥 */
        @media (max-width: 900px) and (orientation: landscape) {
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
          .bottom-bar { padding:0 12px 8px; }
          .left-controls, .right-controls { gap:8px; }
        }

        @media (max-width: 430px) and (orientation: portrait) {
          .video-area { height:190px !important; min-height:170px; }
          .player-wrapper.panel-open .video-area { height:168px !important; min-height:160px; }
          .dot-menu { padding:2px; }
          .online-mobile-hide { display:none; }
        }
      `}</style>
    </main>
  );
}

export default function WatchPage() {
  return <Suspense fallback={<div style={{background:'#000', height:'100vh'}} />}><WatchVideoInner /></Suspense>;
}
