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
  const timelineBodyRef = useRef<HTMLDivElement>(null);
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);
  const chatQueueRef = useRef<ChatMessage[]>([]); 
  
  const isHoldingRef = useRef(false);
  const isVODRef = useRef(false); 
  const prevRateRef = useRef(1); 
  const [isDragging, setIsDragging] = useState(false);

  // 🔥 DEVICE SELECTION & PAYLOAD STATE 🔥
  const [videoPayload, setVideoPayload] = useState<any>(null);
  const [playbackDeviceMode, setPlaybackDeviceMode] = useState<'pending' | 'DASH' | 'HLS'>('pending');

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
  
  const [isLiveStream, setIsLiveStream] = useState(false);
  const [streamKind, setStreamKind] = useState<'unknown' | 'live' | 'vod'>('unknown');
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
  const [mobileVideoLarge, setMobileVideoLarge] = useState(false);
  const [panelExpanded, setPanelExpanded] = useState(false);
  const [liveSeekStart, setLiveSeekStart] = useState(0);
  const [liveSeekEnd, setLiveSeekEnd] = useState(0);
  const activePanelRef = useRef<'none' | 'chat' | 'timeline' | 'attachments'>('none');
  const panelHistoryPushedRef = useRef(false);
  const fullscreenHistoryPushedRef = useRef(false);
  const ignoreNextPopRef = useRef(false);
  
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

  const timelineStart = isLiveStream ? liveSeekStart : 0;
  const timelineEnd = isLiveStream ? liveSeekEnd : displayDuration;
  const timelineSpan = Math.max(0.001, timelineEnd - timelineStart);
  const progressPercent = Math.max(0, Math.min(100, ((displayCurrent - timelineStart) / timelineSpan) * 100));
  const bufferPercent = Math.max(0, Math.min(100, ((displayBuffered - timelineStart) / timelineSpan) * 100));
  const liveBehind = isLiveStream ? Math.max(0, liveSeekEnd - displayCurrent) : 0;
  const liveWindow = isLiveStream ? Math.max(0, liveSeekEnd - liveSeekStart) : 0;

  const activeSlideId = useMemo(() => {
    let id = null;
    slides.forEach(s => {
      if (displayCurrent >= s.time) id = s.id;
    });
    return id;
  }, [displayCurrent, slides]);

  // Auto-scroll the Timeline popup to the slide matching the current video time.
  useEffect(() => {
    if (activePanel !== 'timeline' || !activeSlideId) return;
    const body = timelineBodyRef.current;
    const card = document.getElementById(`slide-${activeSlideId}`);
    if (!body || !card) return;
    const top = card.offsetTop - body.clientHeight / 2 + card.clientHeight / 2;
    body.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [activePanel, activeSlideId]);

  // ================= 🚀 BACK / HISTORY FIX =================
  useEffect(() => { activePanelRef.current = activePanel; }, [activePanel]);

  const pushUiHistory = useCallback((layer: 'panel' | 'fullscreen') => {
    if (typeof window === 'undefined') return;
    const current = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
    window.history.pushState({ ...current, __pwmaxLayer: layer }, '', window.location.href);
    if (layer === 'panel') panelHistoryPushedRef.current = true;
    else fullscreenHistoryPushedRef.current = true;
  }, []);

  const consumeUiHistory = useCallback((layer: 'panel' | 'fullscreen') => {
    if (typeof window === 'undefined') return;
    const currentLayer = window.history.state?.__pwmaxLayer;
    if (currentLayer === layer) {
      ignoreNextPopRef.current = true;
      window.history.back();
    }
    if (layer === 'panel') panelHistoryPushedRef.current = false;
    else fullscreenHistoryPushedRef.current = false;
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }

      if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
        fullscreenHistoryPushedRef.current = false;
        if (document.exitFullscreen) document.exitFullscreen().catch(()=>{});
        else if ((document as any).webkitExitFullscreen) (document as any).webkitExitFullscreen().catch(()=>{});
        try { // @ts-ignore
          if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
        } catch {}
        return;
      }

      if (activePanelRef.current !== 'none') {
        panelHistoryPushedRef.current = false;
        setActivePanel('none');
        setPanelExpanded(false);
      }
    };

    const handleFullscreenChange = () => {
      const isFull = Boolean(document.fullscreenElement || (document as any).webkitFullscreenElement);
      if (!isFull && fullscreenHistoryPushedRef.current) consumeUiHistory('fullscreen');
    };

    window.addEventListener('popstate', handlePopState);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange as EventListener);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange as EventListener);
    };
  }, [consumeUiHistory]);

  // ================= 🚀 PRE-FETCH API 🚀 =================
  useEffect(() => {
    if (!params.parentId || !params.childId) return;
    async function preFetchUrl() {
      try {
        const qs = new URLSearchParams({ type: "BATCHES", videoContainerType: "DASH", childId: params.childId, parentId: params.parentId, reqTime: Date.now().toString() });
        const apiRes = await fetch(`/api/get-video-url?${qs.toString()}`, { credentials: 'include' });
        const payload = await apiRes.json().catch(() => ({}));
        setVideoPayload(payload);
      } catch (e) {
        console.error("Pre-fetch failed", e);
      }
    }
    preFetchUrl();
  }, [params.parentId, params.childId]);

  // ================= 🕒 TIMELINE / SLIDES FETCHER =================
  // Recorded: 3 quick calls, then stop. Live: refresh every 10 seconds.
  useEffect(() => {
    if (streamKind === 'unknown') return;
    let cancelled = false;
    const timers: number[] = [];
    let interval: number | null = null;

    const fetchTimelineAndSlug = async () => {
      if (cancelled || !params.parentId || !params.childId) return;
      try {
        const fetchUrl = `/api/get-timeline?batchId=${params.parentId}&scheduleId=${params.childId}&subjectId=${params.subjectId}&_t=${Date.now()}`;
        const res = await fetch(fetchUrl, { credentials: 'include', cache: 'no-store' });
        const json = await res.json();
        if (cancelled) return;
        if (json?.data?.slug) setScheduleSlug(json.data.slug);

        let fetchedSlides: any[] = [];
        if (json && json.data && Array.isArray(json.data.slides)) fetchedSlides = json.data.slides;
        else if (json && Array.isArray(json.slides)) fetchedSlides = json.slides;
        else if (json && json.data && Array.isArray(json.data)) fetchedSlides = json.data;
        else if (Array.isArray(json)) fetchedSlides = json;

        if (fetchedSlides.length > 0) {
          const validSlides: Slide[] = [];
          for (let i = 0; i < fetchedSlides.length; i++) {
            const slideRow = fetchedSlides[i];
            let rawUrl = "";
            if (slideRow.img && slideRow.img.baseUrl && slideRow.img.key) {
              rawUrl = `${String(slideRow.img.baseUrl).trim().replace(/\/+$/, '')}/${String(slideRow.img.key).trim().replace(/^\/+/, '')}`;
            } else if (slideRow.img?.key) {
              rawUrl = `https://d2bps9p1kiy4ka.cloudfront.net/${String(slideRow.img.key).trim().replace(/^\/+/, '')}`;
            } else if (slideRow.url || slideRow.imageUrl || slideRow.image) {
              rawUrl = String(slideRow.url || slideRow.imageUrl || slideRow.image).trim();
            }

            if (rawUrl) {
              const connector = rawUrl.includes("?") ? "&" : "?";
              rawUrl = rawUrl + connector + "pwfix=12";
              let time = parseInt(slideRow.timeStamp || slideRow.time || slideRow.timestamp || "0", 10);
              if (time > 10000000) time = Math.floor(time / 1000);
              validSlides.push({
                id: String(slideRow._id || slideRow.id || `slide-${i}`),
                url: rawUrl,
                time,
                label: `Slide ${slideRow.serialNumber || i + 1}`,
              });
            }
          }
          validSlides.sort((a, b) => a.time - b.time);
          setSlides(validSlides);
        }
      } catch (e) {}
    };

    if (streamKind === 'vod') {
      void fetchTimelineAndSlug();
      timers.push(window.setTimeout(() => void fetchTimelineAndSlug(), 1800));
      timers.push(window.setTimeout(() => void fetchTimelineAndSlug(), 4500));
    } else {
      void fetchTimelineAndSlug();
      interval = window.setInterval(() => void fetchTimelineAndSlug(), 10000);
    }

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
      if (interval !== null) window.clearInterval(interval);
    };
  }, [params.parentId, params.childId, params.subjectId, streamKind]);

  // ================= 🔥 LIVE REACTIONS =================
  const spawnReaction = useCallback((emoji?: string) => {
    const emojis = ['❤️', '🔥', '😂', '👍', '👏', '🎉', '💯'];
    const newReact: Reaction = {
      id: Date.now() + Math.random(),
      emoji: emoji || emojis[Math.floor(Math.random() * emojis.length)],
      x: Math.floor(Math.random() * 40 - 20),
    };
    setReactions(prev => [...prev, newReact].slice(-25));
    window.setTimeout(() => {
      setReactions(prev => prev.filter(r => r.id !== newReact.id));
    }, 2200);
  }, []);

  // ================= 💬 CHAT SPEED & QUEUE PROCESSOR 💬 =================
  useEffect(() => {
    const speed = isLiveStream ? 150 : 500; 
    const chatInterval = setInterval(() => {
      if (chatQueueRef.current.length > 0) {
        const nextMsg = chatQueueRef.current.shift(); 
        if (nextMsg) setChatMessages(prev => [...prev, nextMsg].slice(-300)); 
      }
    }, speed);
    return () => clearInterval(chatInterval);
  }, [isLiveStream]);

  // ================= 💬 REAL CHAT / COMMENTS POLLING =================
  // Live: refresh every 2.5 seconds. Recorded: load comments once.
  // No synthetic Auto Live / Auto Student comments are injected.
  useEffect(() => {
    if (activePanel !== 'chat' || streamKind === 'unknown') return;
    let cancelled = false;
    let interval: number | null = null;

    const extractComments = (json: any): any[] => {
      const candidates = [
        json, json?.data, json?.data?.comments, json?.data?.data,
        json?.comments, json?.result?.comments, json?.result?.data,
      ];
      for (const candidate of candidates) if (Array.isArray(candidate)) return candidate;
      return [];
    };

    const fetchChat = async () => {
      if (cancelled || !params.parentId || !params.childId) return;
      try {
        const res = await fetch(
          `/api/get-chat?parentId=${params.parentId}&childId=${params.childId}&videoId=${params.videoId}&page=1&_t=${Date.now()}`,
          { credentials: 'include', cache: 'no-store' }
        );
        const json = await res.json();
        if (cancelled) return;

        const commentsArray = extractComments(json);
        setIsChatOff(Boolean(json?.chatOff || json?.data?.chatOff || json?.isChatOff));

        const realMsgs: ChatMessage[] = [...commentsArray]
          .reverse()
          .map((c: any, index: number) => {
            const userName =
              c?.createdBy?.name || c?.user?.name || c?.sender?.name ||
              (c?.firstName ? `${c.firstName} ${c.lastName || ''}`.trim() : "") ||
              c?.name || "Student";
            const messageText = s(c?.message || c?.text || c?.comment || c?.body);
            const created = c?.createdAt || c?.time || c?.timestamp;
            let time = "now";
            if (created) {
              const d = new Date(created);
              if (!Number.isNaN(d.getTime())) {
                time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              }
            }
            return {
              id: String(c?._id || c?.id || c?.commentId || `${created || 'msg'}-${index}-${messageText}`),
              user: userName, text: messageText, time, isLocal: false,
            };
          })
          .filter((m) => Boolean(m.text));

        setChatMessages((prev) => {
          const local = prev.filter((m) => m.isLocal);
          const merged = new Map<string, ChatMessage>();
          for (const m of realMsgs) merged.set(m.id, m);
          for (const m of local) merged.set(m.id, m);
          return [...merged.values()].slice(-500);
        });
      } catch (e) {}
    };

    void fetchChat();
    if (streamKind === 'live') interval = window.setInterval(() => void fetchChat(), 2500);

    return () => {
      cancelled = true;
      if (interval !== null) window.clearInterval(interval);
    };
  }, [params.parentId, params.childId, params.videoId, activePanel, streamKind]);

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
    if (activePanel === 'attachments') { closePanel(); return; }
    if (activePanelRef.current === 'none' && !panelHistoryPushedRef.current) pushUiHistory('panel');
    setPanelExpanded(false);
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

        let proxyUrl = videoPayload.data.url;
        
        if (playbackDeviceMode === 'HLS') {
            proxyUrl = proxyUrl.replace(/\.mpd/g, '.m3u8');
        }

        const shaka: any = await loadShakaFromCdn();
        shaka.polyfill.installAll();
        const player = new shaka.Player();
        await player.attach(video);
        playerRef.current = player;

        // 🔥 HLS KEY INTERCEPTOR 🔥
        player.getNetworkingEngine().registerRequestFilter((type: any, request: any) => {
            if (playbackDeviceMode === 'HLS') {
                const uri = request.uris[0] || "";
                const isKeyRequest = type === shaka.net.NetworkingEngine.RequestType.KEY || 
                                     uri.includes("get-hls-key") || 
                                     uri.includes("get-otp") || 
                                     uri.includes("enc.key");
                
                if (isKeyRequest && videoPayload?.data?.hasClearKey && videoPayload.data.clearKeys?.length > 0) {
                    try {
                        const hexKey = videoPayload.data.clearKeys[0].split(":")[1]?.trim();
                        if (hexKey) {
                            const bytes = new Uint8Array(hexKey.match(/.{1,2}/g)!.map((byte: string) => parseInt(byte, 16)));
                            let binaryString = '';
                            for (let i = 0; i < bytes.byteLength; i++) {
                                binaryString += String.fromCharCode(bytes[i]);
                            }
                            request.uris = [`data:application/octet-stream;base64,${window.btoa(binaryString)}`];
                        }
                    } catch (err) {
                        console.error("HLS Key Override Error:", err);
                    }
                }
            }
        });

        player.addEventListener('buffering', (e: any) => setIsBuffering(e.buffering));

        const clearKeysConfig: Record<string, string> = {};
        if (videoPayload.data.hasClearKey && playbackDeviceMode === 'DASH') {
            for (const keyPair of videoPayload.data.clearKeys || []) {
                const [kid, key] = keyPair.split(":");
                if (kid && key) clearKeysConfig[kid.trim()] = key.trim();
            }
        }
        
        player.configure({ 
          abr: { enabled: true, defaultBandwidthEstimate: 1000000 }, 
          streaming: { 
              jumpLargeGaps: true, 
              bufferingGoal: 30,     
              rebufferingGoal: 2,    
              bufferBehind: 30 
          },
          manifest: { dash: { ignoreMinBufferTime: true }, hls: { ignoreTextStreamFailures: true } },
          drm: { clearKeys: clearKeysConfig } 
        });

        player.addEventListener("trackschanged", () => syncQualities(player));
        player.addEventListener("adaptation", () => syncQualities(player));

        if (cancelled) return;
        await player.load(proxyUrl);
        if (cancelled) return;

        const isLive = player.isLive();
        setIsLiveStream(isLive);
        setStreamKind(isLive ? 'live' : 'vod');
        isVODRef.current = !isLive;

        // DVR-friendly live buffering. The actual rewind limit still comes from Shaka seekRange().
        if (isLive) {
          player.configure({
            streaming: { bufferingGoal: 30, rebufferingGoal: 1, bufferBehind: 120, lowLatencyMode: true },
          });
        }

        syncQualities(player);
        setLoading(false);
        try { await video.play(); } catch {}
      } catch (e: any) {
        if (cancelled) return;
        setError(e?.message || "Unable to start video.");
        setLoading(false);
      }
    }
    void boot();
    return () => { cancelled = true; void destroyPlayer(); };
  }, [params.parentId, params.childId, destroyPlayer, syncQualities, playbackDeviceMode, videoPayload]);


  // Recorded classes: ask Shaka to keep a healthier forward buffer (YouTube-like feel).
  // This is UI/playback buffering only; DRM/key handling above is untouched.
  useEffect(() => {
    if (isLiveStream || playbackDeviceMode === 'pending') return;
    const player = playerRef.current;
    if (!player) return;
    try {
      player.configure({ streaming: { bufferingGoal: 60, rebufferingGoal: 2, bufferBehind: 30 } });
    } catch {}
  }, [isLiveStream, playbackDeviceMode]);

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
        let d = isLiveStream ? Math.max(0, end - start) : (video.duration || end);
        let c = video.currentTime;

        if (isLiveStream) {
          setLiveSeekStart(start);
          setLiveSeekEnd(end);
        }

        if (isNaN(d) || d < 0) d = 0;
        if (isNaN(c) || c < 0) c = 0;

        setDisplayDuration(d);
        if (!isDragging) setDisplayCurrent(c);

        const b = video.buffered;
        let maxBuf = 0;
        for (let i = 0; i < b.length; i++) {
          if (b.start(i) <= c && c <= b.end(i)) { maxBuf = b.end(i); break; }
        }
        if (maxBuf === 0 && b.length > 0) maxBuf = b.end(b.length - 1);
        setDisplayBuffered(maxBuf);

        if (isLiveStream) setShowGoLive(c < end - 5);
        else setShowGoLive(false);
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
  
  const seekWithinAvailableWindow = (target: number, autoPlay = false) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(target)) return;

    let start = 0;
    let end = Number.isFinite(video.duration) ? video.duration : target;
    try {
      const player = playerRef.current;
      if (player?.seekRange) {
        const range = player.seekRange();
        if (Number.isFinite(range?.start)) start = Number(range.start);
        if (Number.isFinite(range?.end)) end = Number(range.end);
      }
    } catch {}

    if (!Number.isFinite(end) || end <= start) end = target;
    const safeTarget = Math.max(start, Math.min(end, target));
    try {
      video.currentTime = safeTarget;
      setDisplayCurrent(safeTarget);
      if (isLiveStream) setShowGoLive(safeTarget < end - 3);
      if (autoPlay) video.play().catch(() => {});
    } catch {}
  };

  const seekSliderChange = (e: any) => {
    seekWithinAvailableWindow(Number(e.target.value));
  };

  const seekToSlide = (timeInSec: number) => {
    seekWithinAvailableWindow(timeInSec, true);
  };

  const skip = (sec: number) => {
    const video = videoRef.current;
    if (!video) return;
    seekWithinAvailableWindow(video.currentTime + sec);
  };
  
  const jumpToLive = () => {
    const video = videoRef.current;
    const player = playerRef.current;
    if (!video || !player) return;
    try {
      const end = Number(player.seekRange()?.end || video.currentTime);
      seekWithinAvailableWindow(end, true);
      setRate(1);
      video.playbackRate = 1;
      setShowGoLive(false);
    } catch {}
  };
  
  const fullscreen = async () => {
    const el = document.getElementById("player-wrapper") as any;
    const video = videoRef.current as any;

    if (!document.fullscreenElement && !(document as any).webkitFullscreenElement) {
      if (!fullscreenHistoryPushedRef.current) pushUiHistory('fullscreen');
      if (el?.requestFullscreen) await el.requestFullscreen().catch(()=>{});
      else if (el?.webkitRequestFullscreen) await el.webkitRequestFullscreen().catch(()=>{});
      else if (video?.webkitEnterFullscreen) video.webkitEnterFullscreen();
      try { // @ts-ignore
        if (screen.orientation && screen.orientation.lock) await screen.orientation.lock("landscape");
      } catch {}
    } else {
      if (document.exitFullscreen) await document.exitFullscreen().catch(()=>{});
      else if ((document as any).webkitExitFullscreen) await (document as any).webkitExitFullscreen().catch(()=>{});
      try { // @ts-ignore
        if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
      } catch {}
    }
  };

  const closePanel = () => {
    setPanelExpanded(false);
    setActivePanel('none');
    if (panelHistoryPushedRef.current) consumeUiHistory('panel');
  };

  const togglePanel = (next: 'chat' | 'timeline' | 'attachments') => {
    setPanelExpanded(false);
    const current = activePanelRef.current;
    if (current === next) {
      closePanel();
      return;
    }
    if (current === 'none' && !panelHistoryPushedRef.current) pushUiHistory('panel');
    setActivePanel(next);
  };

  const handleBackBtn = () => {
    if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen().catch(()=>{});
      else if ((document as any).webkitExitFullscreen) (document as any).webkitExitFullscreen().catch(()=>{});
      try { // @ts-ignore
        if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
      } catch {}
      return;
    }

    if (activePanelRef.current !== 'none') {
      closePanel();
      return;
    }

    if (window.history.length > 1) router.back();
    else router.push('/study');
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
    setChatMessages(prev => [...prev, { id: "l_"+Date.now(), user: "PW Max", text: chatInput, time: "now", badge1: 10, isLocal: true }]);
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
          className={`video-area ${mobileVideoLarge ? 'mobile-large' : ''}`} 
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
                <button className="device-btn" onClick={() => setPlaybackDeviceMode("DASH")}>
                  <div className="device-icon"><svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg></div>
                  <div className="device-info"><span className="device-title">Android / Windows</span><span className="device-desc">High Quality Dash Stream</span></div>
                </button>
                <button className="device-btn" onClick={() => setPlaybackDeviceMode("HLS")}>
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
                  <span className="time-display live-time-display">
                    <i className="live-dot" />
                    {liveBehind <= 3 ? 'LIVE' : `-${formatTime(liveBehind)} behind`}
                    {liveWindow > 0 ? <small>• DVR {formatTime(liveWindow)}</small> : null}
                  </span>
                ) : (
                  <span className="time-display">{formatTime(displayCurrent)} / {formatTime(displayDuration)}</span>
                )}
                <button className="speed-pill" onClick={cycleSpeed}>{rate}x</button>
              </div>

              <div className="progress-container" onMouseDown={()=>setIsDragging(true)} onMouseUp={()=>setIsDragging(false)} onTouchStart={()=>setIsDragging(true)} onTouchEnd={()=>setIsDragging(false)}>
                 <div className="progress-bg"></div>
                 <div className="progress-buffer" style={{ width: `${bufferPercent}%` }}></div>
                 <div className="progress-fill" style={{ width: `${progressPercent}%` }}></div>
                 <input
                   className="progress-slider"
                   type="range"
                   min={timelineStart}
                   max={timelineEnd || 0}
                   step="0.1"
                   value={displayCurrent}
                   onChange={seekSliderChange}
                   title={isLiveStream ? "Drag left to rewind live" : "Seek video"}
                 />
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
                  <button className="ctrl-btn" onClick={() => togglePanel('chat')} style={{color: activePanel === 'chat' ? '#7a63ff' : 'white'}}>
                    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M21 6h-2v9H6v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zm-4 6V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z"/></svg>
                  </button>

                  <button className="ctrl-btn" onClick={() => togglePanel('timeline')} style={{color: activePanel === 'timeline' ? '#7a63ff' : 'white'}}>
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

                  <button
                    className="ctrl-btn mobile-size-btn"
                    onClick={() => setMobileVideoLarge(v => !v)}
                    title={mobileVideoLarge ? "Smaller video" : "Bigger video"}
                  >
                    {mobileVideoLarge ? (
                      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 10h3V7h2v5H7v-2zm10 4h-3v3h-2v-5h5v2z"/></svg>
                    ) : (
                      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 12H5V5h7v2H7v5zm12 7h-7v-2h5v-5h2v7z"/></svg>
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
          <div className={`side-panel ${panelExpanded ? 'expanded' : ''}`}>
            <div className="panel-head">
               {/* 🔥 RECORDED VS LIVE LABEL 🔥 */}
               <span>
                 {activePanel === 'chat' ? (isLiveStream ? 'Live Chat' : 'Comments') : activePanel === 'timeline' ? 'Timeline' : 'Attachments'}
               </span>
               <div className="panel-actions">
                  <button
                    type="button"
                    className="panel-expand-btn"
                    onClick={() => setPanelExpanded(v => !v)}
                    title={panelExpanded ? "Restore panel" : "Expand panel"}
                  >
                    {panelExpanded ? '↙' : '↗'}
                  </button>
                  <button type="button" className="panel-close-btn" onClick={closePanel} title="Close panel">
                    <svg className="cut-icon-desktop" viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                    <svg className="cut-icon-mobile" viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
                  </button>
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
                          <div className="avatar">{(msg.user || "S").slice(0, 1).toUpperCase()}</div>
                          <span className="user">{msg.user}</span>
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
                    <input type="text" placeholder="Add a comment" value={chatInput} onChange={e => setChatInput(e.target.value)} />
                    <button type="submit">➤</button>
                    {/* 🔥 SHOW REACTION BUTTON ONLY ON LIVE 🔥 */}
                    {isLiveStream && <button type="button" className="reaction-btn" onClick={() => spawnReaction('❤️')}>❤️</button>}
                  </form>
                </div>
              </>
            )}

            {activePanel === 'timeline' && (
              <div className="panel-body timeline-body" ref={timelineBodyRef}>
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
        .live-time-display { display:flex; align-items:center; gap:6px; color:#ff4b4b; }
        .live-time-display small { color:rgba(255,255,255,.78); font-size:10px; font-family:inherit; }
        .live-dot { width:8px; height:8px; background:#ff4b4b; border-radius:50%; box-shadow:0 0 5px #ff4b4b; flex:0 0 auto; }
        .speed-pill { background: rgba(255,255,255,0.2); border: none; color: white; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: bold; cursor: pointer; transition: background 0.2s; }
        .speed-pill:hover { background: rgba(255,255,255,0.3); }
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
        .mobile-size-btn { display:none; }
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
        .panel-actions { display: flex; gap: 8px; color: #555; align-items:center; }
        .panel-actions button { width:34px; height:34px; padding:0; border:0; border-radius:8px; background:transparent; color:#555; cursor:pointer; display:grid; place-items:center; font-size:20px; }
        .panel-actions button:hover { background:#f1f3f6; }
        .panel-expand-btn { font-weight:700; line-height:1; }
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
        .chat-empty-msg { margin:auto; padding:24px 12px; color:#8b8b8b; text-align:center; font-size:13px; }
        .chat-msg { display: flex; flex-direction: column; padding: 12px 10px; border-bottom: 1px solid #f1f1f1; background:#fff;}
        .chat-meta { display: flex; align-items: center; gap: 8px; font-size: 13px; }
        .chat-meta .avatar { width: 28px; height: 28px; background: #ece9ff; color:#6552d9; border-radius: 50%; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:800; flex:0 0 auto;}
        .chat-meta .user { font-weight: 600; color: #333; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .chat-meta .time { color: #999; }
        .chat-meta .badge { padding: 2px 6px; border-radius: 12px; color: white; font-size: 10px; font-weight: bold;}
        .badge-purple { background: #7a63ff; }
        .badge-auto { background:#334155; letter-spacing:.04em; }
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
          .mobile-size-btn { display:flex; }
          .video-area {
            width:100vw !important;
            height:clamp(190px,56.25vw,280px) !important;
            min-height:0 !important;
            aspect-ratio:auto;
            flex:none;
            position:relative;
            z-index:40;
            margin:0;
            padding:0;
            background:#000;
            display:flex;
          }
          .player-wrapper.panel-open .video-area:not(.mobile-large) { height:clamp(170px,48vw,225px) !important; }
          .video-area.mobile-large { height:min(48dvh,420px) !important; }
          .video-element { width:100%; height:100%; }
          .side-panel { width:100vw !important; min-height:0; flex:1; border-left:none; border-top:1px solid #333; }
          .side-panel.expanded { position:fixed; inset:0; width:100vw !important; height:100dvh !important; z-index:100; border:0; }
          .panel-head { min-height:52px; padding:9px 12px; }
          .pinned-chat { padding:8px 10px; font-size:12px; }
          .chat-foot { padding:9px 10px; }
          .chat-input-box { padding:3px 10px; }
          .chat-msg { padding:9px 7px; }
          .chat-msg .text { font-size:13px; }
          .bottom-bar { padding:0 10px 10px; gap:6px; }
          .top-bar { padding:10px; }
          .left-controls, .right-controls { gap:7px; }
          .ctrl-btn { width:30px; height:30px; }
          .ctrl-btn svg { width:21px; height:21px; }
          .vol-slider { display:none; }
        }

        /* 🔥 FULLSCREEN OVERLAY PANEL (Youtube Style side menu) 🔥 */
        @media (max-width: 900px) and (orientation: landscape) {
          .mobile-size-btn { display:flex; }
          .side-panel {
              position:absolute;
              right:0; top:0; bottom:0;
              width:320px;
              max-width:45vw;
              z-index:50;
              background:rgba(255,255,255,0.95);
              box-shadow:-5px 0 20px rgba(0,0,0,0.5);
          }
          .side-panel.expanded { width:min(88vw,560px); max-width:none; }
          .vol-slider { display:none; }
        }
      `}</style>
    </main>
  );
}

export default function WatchPage() {
  return <Suspense fallback={<div style={{background:'#000', height:'100vh'}} />}><WatchVideoInner /></Suspense>;
}
