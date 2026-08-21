"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type Quality = { id: number; height: number; bandwidth: number; label: string; active: boolean; };
type ChatMessage = { id: string; user: string; text: string; time: string; badge1?: number; badge2?: number; isLocal?: boolean };

function s(v: unknown) { return String(v ?? "").trim(); }

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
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
  const chatEndRef = useRef<HTMLDivElement>(null);
  const hideControlsTimer = useRef<NodeJS.Timeout | null>(null);
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isHoldingRef = useRef(false);

  // Core State
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Preparing Class…");
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);

  // Settings State
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);

  // Time & Live State
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekStart, setSeekStart] = useState(0);
  const [isLiveStream, setIsLiveStream] = useState(false);
  const [showGoLive, setShowGoLive] = useState(false);
  const [showHoldIndicator, setShowHoldIndicator] = useState(false);

  // Chat State
  const [showChat, setShowChat] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  
  const params = useMemo(() => {
    const batchId = s(search.get("batchId"));
    const childId = s(search.get("childId")) || s(search.get("scheduleId"));
    return {
      batchId,
      parentId: s(search.get("parentId")) || batchId,
      childId,
      videoId: s(search.get("videoId")) || childId,
    };
  }, [search]);

  // ================= CHAT POLLING =================
  useEffect(() => {
    if (!showChat) return;
    let interval: any;
    const fetchChat = async () => {
      if (!params.parentId || !params.childId) return;
      try {
        const res = await fetch(`/api/get-chat?parentId=${params.parentId}&childId=${params.childId}&videoId=${params.videoId}&page=1`);
        const json = await res.json();
        let commentsArray = [];
        if (Array.isArray(json)) commentsArray = json;
        else if (Array.isArray(json?.data)) commentsArray = json.data;
        else if (Array.isArray(json?.data?.comments)) commentsArray = json.data.comments;
        else if (Array.isArray(json?.data?.data)) commentsArray = json.data.data;
        
        if (commentsArray.length > 0) {
          const realMsgs = commentsArray.reverse().map((c: any) => ({
            id: String(c._id || c.id || Math.random()),
            user: c.firstName ? `${c.firstName} ${c.lastName || ''}` : (c.name || "Student"),
            text: c.message || c.text || "...",
            time: "now",
            badge1: Math.floor(Math.random() * 150),
            isLocal: false
          })).filter((c: any) => c.text); 

          setChatMessages(prev => {
            const existingIds = new Set(prev.map(m => m.id));
            const newUnique = realMsgs.filter((m: any) => !existingIds.has(m.id));
            return [...prev, ...newUnique].slice(-100); 
          });
        }
      } catch (e) {}
    };

    fetchChat(); 
    interval = setInterval(fetchChat, 5000); 
    return () => clearInterval(interval);
  }, [params.parentId, params.childId, params.videoId, showChat]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chatMessages]);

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

  // ================= VIDEO INIT =================
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setLoading(true); setError("");
      if (!params.parentId || !params.childId) { setError("Missing URL parameters."); setLoading(false); return; }
      const video = videoRef.current; if (!video) return;

      try {
        await destroyPlayer();
        const qs = new URLSearchParams({ type: "BATCHES", videoContainerType: "DASH", childId: params.childId, parentId: params.parentId, reqTime: Date.now().toString() });
        const apiRes = await fetch(`/api/get-video-url?${qs.toString()}`);
        const payload = await apiRes.json().catch(() => ({}));
        if (!apiRes.ok || !payload?.success || !payload?.data?.url) throw new Error(payload?.message || "Failed to start stream.");

        const proxyUrl = payload.data.url;
        const shaka: any = await loadShakaFromCdn();
        shaka.polyfill.installAll();
        const player = new shaka.Player();
        await player.attach(video);
        playerRef.current = player;

        player.addEventListener('buffering', (e: any) => setIsBuffering(e.buffering));

        const clearKeysConfig: Record<string, string> = {};
        if (payload.data.hasClearKey) {
            for (const keyPair of payload.data.clearKeys || []) {
                const [kid, key] = keyPair.split(":");
                if (kid && key) clearKeysConfig[kid.trim()] = key.trim();
            }
        }
        
        // 🔥 Default Auto set to ~360p (400,000 bits/sec)
        player.configure({ 
          abr: { enabled: true, defaultBandwidthEstimate: 400000 }, 
          streaming: { bufferingGoal: 30, rebufferingGoal: 2 }, 
          drm: { clearKeys: clearKeysConfig } 
        });

        player.addEventListener("trackschanged", () => syncQualities(player));
        player.addEventListener("adaptation", () => syncQualities(player));

        if (cancelled) return;
        await player.load(proxyUrl);
        if (cancelled) return;

        setIsLiveStream(player.isLive());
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
  }, [params.parentId, params.childId, destroyPlayer, syncQualities]);

  // ================= VIDEO EVENTS & LIVE SYNC =================
  useEffect(() => {
    const video = videoRef.current; if (!video) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    
    const onTime = () => {
      const player = playerRef.current;
      setCurrentTime(video.currentTime || 0);

      if (player && player.isLive()) {
        const seekRange = player.seekRange();
        setSeekStart(seekRange.start);
        setDuration(seekRange.end);
        
        // Go Live visible if > 15s behind
        setShowGoLive(video.currentTime < seekRange.end - 15);

        // 🔥 LIVE CATCHUP MAGIC: Auto reset speed to 1x when hitting live edge
        if (video.playbackRate > 1 && !isHoldingRef.current && video.currentTime >= seekRange.end - 3) {
          setRate(1);
          video.playbackRate = 1;
        }
      } else {
        setDuration(video.duration || 0);
        setSeekStart(0);
        setShowGoLive(false);
      }
    };

    video.addEventListener("play", onPlay); video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTime); video.addEventListener("durationchange", onTime);

    return () => {
      video.removeEventListener("play", onPlay); video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime); video.removeEventListener("durationchange", onTime);
    };
  }, []);

  // ================= USER CONTROLS =================
  const handleMouseMove = () => {
    setShowControls(true);
    if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = setTimeout(() => setShowControls(false), 3000);
  };

  const togglePlay = () => videoRef.current && (videoRef.current.paused ? videoRef.current.play() : videoRef.current.pause());
  const seek = (val: number) => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = isLiveStream ? (seekStart + val) : val;
  };
  const skip = (sec: number) => {
    if (!videoRef.current) return;
    videoRef.current.currentTime += sec;
  };
  
  const jumpToLive = () => {
    if (playerRef.current && videoRef.current) {
      videoRef.current.currentTime = playerRef.current.seekRange().end;
      // Reset speed to 1x when manually jumping to live
      setRate(1);
      videoRef.current.playbackRate = 1;
    }
  };
  
  const fullscreen = () => {
    const el = document.getElementById("player-wrapper");
    if (!document.fullscreenElement) el?.requestFullscreen().catch(()=>{});
    else document.exitFullscreen().catch(()=>{});
  };

  // ✅ ERROR FIX: changeVolume added here
  const changeVolume = (val: number) => {
    setVolume(val);
    if (videoRef.current) {
        videoRef.current.volume = val;
        videoRef.current.muted = val === 0;
    }
  };

  // HOLD TO 2X LOGIC
  const handlePointerDown = () => {
    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true;
      if (videoRef.current) videoRef.current.playbackRate = 2;
      setShowHoldIndicator(true);
    }, 400); 
  };
  
  const handlePointerUp = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (isHoldingRef.current) {
      if (videoRef.current) videoRef.current.playbackRate = rate; // Reset to selected speed
      setShowHoldIndicator(false);
      isHoldingRef.current = false;
    }
  };

  // Settings Appliers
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

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setChatMessages(prev => [...prev, { id: "l_"+Date.now(), user: "PW Max", text: chatInput, time: "now", badge1: 10, isLocal: true }]);
    setChatInput("");
  };

  const safeCurrent = isLiveStream ? Math.max(0, currentTime - seekStart) : currentTime;
  const safeDuration = isLiveStream ? Math.max(0, duration - seekStart) : duration;

  return (
    <main className="watch-page" onMouseMove={handleMouseMove} onMouseLeave={() => setShowControls(false)} onTouchStart={handleMouseMove}>
      
      <div id="player-wrapper" className={`player-wrapper ${showChat ? 'chat-open' : ''}`}>
        
        {/* ================= VIDEO AREA ================= */}
        <div 
          className="video-area" 
          onPointerDown={handlePointerDown} 
          onPointerUp={handlePointerUp} 
          onPointerLeave={handlePointerUp} 
          onPointerCancel={handlePointerUp}
          onDoubleClick={fullscreen}
        >
          <video ref={videoRef} className="video-element" playsInline onClick={togglePlay} />
          
          {(loading || isBuffering) && (
            <div className="spinner-overlay">
              <div className="goal-goal-spinner" />
            </div>
          )}

          {error && (
            <div className="spinner-overlay error">
              <p>⚠️ {error}</p>
              <button onClick={() => window.location.reload()}>Retry</button>
            </div>
          )}

          {showHoldIndicator && (
            <div className="hold-indicator">Speeding up 2x ⏩</div>
          )}
          
          {/* Overlay Controls */}
          <div className={`controls-overlay ${showControls || !playing ? 'visible' : 'hidden'}`}>
            
            <div className="top-bar">
              <button className="back-btn" onClick={() => router.back()}>
                 <svg viewBox="0 0 24 24"><path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
              </button>
            </div>

            <div className="bottom-bar">
              {/* Progress Slider */}
              <input className="progress-slider" type="range" min={0} max={safeDuration || 0} step="0.1" value={safeCurrent} onChange={(e) => seek(Number(e.target.value))} />
              
              <div className="control-row">
                {/* Left Side */}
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

                  <span className="time-display">
                    {formatTime(safeCurrent)} / {isLiveStream ? 'LIVE' : formatTime(safeDuration)}
                  </span>
                  
                  {isLiveStream && showGoLive && (
                    <button className="go-live-badge" onClick={jumpToLive}>• Go Live</button>
                  )}
                </div>

                {/* Right Side */}
                <div className="right-controls">
                  <button className="ctrl-btn" onClick={() => setShowChat(!showChat)} style={{color: showChat ? '#8ea4ff' : 'white'}}>
                    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z"/></svg>
                  </button>
                  <button className="ctrl-btn" onClick={() => setShowSettings(!showSettings)}>
                    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94c0-0.32-0.02-0.64-0.06-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61 l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l-2.39,0.96c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41 h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.73,8.87 C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12s0.02,0.64,0.06,0.94l-2.03,1.58 c-0.18,0.14-0.23,0.41-0.12,0.61l1.92,3.32c0.12,0.22,0.37,0.29,0.59,0.22l2.39-0.96c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54 c0.05,0.24,0.24,0.41,0.48,0.41h3.84c0.24,0,0.43-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94l2.39,0.96 c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32c0.12-0.22,0.07-0.49-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6 s1.62-3.6,3.6-3.6s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z"/></svg>
                  </button>
                  <button className="ctrl-btn" onClick={fullscreen}>
                    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
                  </button>
                </div>
              </div>
            </div>

            {/* SETTINGS MENU OVERLAY */}
            {showSettings && (
              <div className="settings-menu">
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

        {/* ================= EXACT PW MOBILE CHAT UI ================= */}
        {showChat && (
          <div className="chat-panel">
            <div className="chat-head">
              <span>Comments</span>
              <div style={{display:'flex', gap:'15px', color: '#333'}}>
                 <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>
                 <svg viewBox="0 0 24 24" width="20" height="20" onClick={() => setShowChat(false)} style={{cursor:'pointer'}}><path fill="currentColor" d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
              </div>
            </div>
            
            <div className="chat-body">
              {chatMessages.map(msg => (
                <div key={msg.id} className="chat-msg">
                  <div className="chat-meta">
                    <div className="avatar">👤</div>
                    <span className="user">{msg.user}</span>
                    {msg.badge1 !== undefined && <span className="badge badge-orange">{msg.badge1}</span>}
                    <span className="time">• {msg.time}</span>
                  </div>
                  <div className="text">{msg.text}</div>
                  <div className="chat-actions">
                     <span>👍 0</span>
                     <span>🗑️</span>
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <div className="chat-foot">
              <form onSubmit={handleSendChat} className="chat-input-box">
                <input type="text" placeholder="Add a comment" value={chatInput} onChange={e => setChatInput(e.target.value)} />
                <button type="submit">
                  <svg viewBox="0 0 24 24" width="24" height="24"><path fill="#a39bfb" d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* ================= STYLES ================= */}
      <style jsx>{`
        :global(body) { margin: 0; background: #000; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
        .watch-page { width: 100vw; height: 100vh; display: flex; background: #000; color: white;}
        
        .player-wrapper { display: flex; width: 100%; height: 100%; transition: all 0.3s ease; }
        .player-wrapper.chat-open .video-area { width: 70%; }
        .player-wrapper.chat-open .chat-panel { width: 30%; display: flex; }
        
        .video-area { position: relative; width: 100%; height: 100%; background: #000; flex-shrink: 0; display:flex; align-items:center; justify-content:center;}
        .video-element { width: 100%; max-height: 100%; object-fit: contain; }

        /* Goal-Goal Spinner */
        .spinner-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(0,0,0,0.4); z-index: 10; pointer-events: none; }
        .goal-goal-spinner { width: 45px; height: 45px; border-radius: 50%; border: 4px solid rgba(255, 255, 255, 0.2); border-top-color: #ffffff; animation: spin 1s infinite linear; }
        @keyframes spin { 100% { transform: rotate(360deg); } }
        
        .error { pointer-events: auto; background: rgba(0,0,0,0.8); }
        .error button { margin-top: 15px; padding: 8px 24px; border-radius: 4px; border: none; background: white; color: black; font-weight: bold; cursor: pointer; }

        .hold-indicator { position: absolute; top: 20px; left: 50%; transform: translateX(-50%); background: rgba(0,0,0,0.6); padding: 6px 16px; border-radius: 20px; font-size: 14px; font-weight: bold; z-index: 15; pointer-events: none; }

        /* Controls */
        .controls-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; transition: opacity 0.3s; background: linear-gradient(rgba(0,0,0,0.6) 0%, transparent 15%, transparent 80%, rgba(0,0,0,0.8) 100%); z-index: 20; }
        .controls-overlay.hidden { opacity: 0; pointer-events: none; }
        .controls-overlay.visible { opacity: 1; pointer-events: auto; }

        .top-bar { padding: 20px; display: flex; }
        .back-btn { background: transparent; border: none; color: white; width: 40px; height: 40px; cursor: pointer; display:flex; align-items:center; justify-content:center; }
        .back-btn:hover { background: rgba(255,255,255,0.2); border-radius: 50%;}
        
        .bottom-bar { padding: 0 20px 20px 20px; display: flex; flex-direction: column; gap: 10px; }
        
        .progress-slider { width: 100%; height: 4px; -webkit-appearance: none; background: rgba(255,255,255,0.3); border-radius: 2px; cursor: pointer; outline: none; }
        .progress-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #ff3b3b; cursor: pointer; }

        .control-row { display: flex; justify-content: space-between; align-items: center; }
        .left-controls, .right-controls { display: flex; align-items: center; gap: 15px; }
        
        .ctrl-btn { background: transparent; border: none; color: white; width: 32px; height: 32px; cursor: pointer; display:flex; align-items:center; justify-content:center; }
        .ctrl-btn:hover { transform: scale(1.1); }
        .ctrl-btn svg { width: 24px; height: 24px; }
        
        .volume-group { display: flex; align-items: center; gap: 5px; }
        .vol-slider { width: 60px; height: 4px; accent-color: white; cursor: pointer; opacity: 0; transition: opacity 0.2s; }
        .volume-group:hover .vol-slider { opacity: 1; }
        
        .time-display { font-size: 13px; font-weight: 500; font-family: monospace; }
        
        .go-live-badge { background: #ff3b3b; color: white; border: none; padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: bold; cursor: pointer; }

        /* Settings Menu */
        .settings-menu { position: absolute; bottom: 70px; right: 20px; background: rgba(28,28,28,0.95); border-radius: 8px; padding: 8px 0; min-width: 180px; display: flex; flex-direction: column; overflow: hidden; backdrop-filter: blur(10px); }
        .settings-menu button { background: transparent; border: none; color: white; padding: 10px 16px; text-align: left; cursor: pointer; font-size: 14px; display: flex; justify-content: space-between; }
        .settings-menu button:hover { background: rgba(255,255,255,0.1); }
        .settings-menu button.active { color: #ff3b3b; font-weight: bold; }
        .settings-menu button span { color: #aaa; }
        .settings-menu .back-item { border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 5px; color: #ccc; }

        /* ================= LIGHT MODE CHAT PANEL (Matches image_767703) ================= */
        .chat-panel { display: none; flex-direction: column; background: #ffffff; color: #000; height: 100%; z-index: 30;}
        .chat-head { padding: 15px 20px; border-bottom: 1px solid #eef0f3; display: flex; justify-content: space-between; align-items: center; font-weight: 700; font-size: 16px; background: #fff;}
        
        .chat-body { flex: 1; overflow-y: auto; padding: 0 20px; display: flex; flex-direction: column; background: #fff; }
        .chat-msg { display: flex; flex-direction: column; padding: 16px 0; border-bottom: 1px solid #f5f5f5;}
        
        .chat-meta { display: flex; align-items: center; gap: 8px; font-size: 13px; }
        .chat-meta .avatar { width: 24px; height: 24px; background: #eee; border-radius: 50%; display:flex; align-items:center; justify-content:center; font-size:12px;}
        .chat-meta .user { font-weight: 600; color: #333; }
        .chat-meta .time { color: #999; }
        .chat-meta .badge { padding: 2px 6px; border-radius: 12px; color: white; font-size: 10px; font-weight: bold;}
        .badge-orange { background: #f77f00; }
        
        .chat-msg .text { font-size: 14px; color: #222; margin-top: 6px; padding-left: 32px; word-break: break-word;}
        .chat-actions { display: flex; justify-content: space-between; padding-left: 32px; margin-top: 8px; color: #777; font-size: 12px;}

        .chat-foot { padding: 15px 20px; background: #fff;}
        .chat-input-box { display: flex; align-items: center; background: #f4f5f8; border-radius: 24px; padding: 4px 16px; }
        .chat-input-box input { flex: 1; border: none; background: transparent; padding: 10px 0; outline: none; font-size: 14px; color: #333;}
        .chat-input-box button { background: none; border: none; display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;}

        /* MOBILE SPECIFIC UI */
        @media (max-width: 900px) {
          .player-wrapper { flex-direction: column; }
          .player-wrapper.chat-open .video-area { width: 100%; height: auto; aspect-ratio: 16/9; }
          .player-wrapper.chat-open .chat-panel { width: 100%; flex: 1; display: flex; border-left: none; }
          .vol-slider { display: none; } /* Hide volume slider on mobile, keep icon */
          .controls-overlay { background: linear-gradient(rgba(0,0,0,0.8) 0%, transparent 20%, transparent 70%, rgba(0,0,0,0.8) 100%); }
        }
      `}</style>
    </main>
  );
}

export default function WatchPage() {
  return <Suspense fallback={<div style={{background:'#000', height:'100vh'}} />}><WatchVideoInner /></Suspense>;
}
