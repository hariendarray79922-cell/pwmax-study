"use client";

// ============================================================
// STUDYELITE WATCH PLAYER FINAL V12.0 — THE ULTIMATE TRAP
// Features: Thor Security, Live DVR (Seekback), Real API Chat Poll,
// FAKE Send/React Trap, UI Matching exact screenshot! 🚀
// ============================================================

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type Quality = { id: number; height: number; bandwidth: number; label: string; active: boolean; };
type ChatMessage = { id: string; user: string; text: string; time: string; badge1?: number; badge2?: number; isLocal?: boolean };
type Reaction = { id: number; icon: string; left: number };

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

  // Core Video State
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Preparing StudyElite class…");
  const [error, setError] = useState("");
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [rate, setRate] = useState(1);

  // Live / Pro Features State
  const [isBuffering, setIsBuffering] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [networkMsg, setNetworkMsg] = useState("");
  const [isLiveStream, setIsLiveStream] = useState(false);
  const [showGoLive, setShowGoLive] = useState(false);
  const [seekStart, setSeekStart] = useState(0); // For Live DVR

  // Chat & Reaction Trap State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isTypingMode, setIsTypingMode] = useState(false);
  const [reactions, setReactions] = useState<Reaction[]>([]);

  const params = useMemo(() => {
    const batchId = s(search.get("batchId"));
    return {
      batchId,
      parentId: s(search.get("parentId")) || batchId,
      childId: s(search.get("childId")) || s(search.get("scheduleId")),
      title: s(search.get("title")) || "StudyElite Live Class",
    };
  }, [search]);

  // Network Offline/Online Detector
  useEffect(() => {
    const handleOnline = () => { setIsOnline(true); setNetworkMsg("Back Online! Connection restored."); setTimeout(() => setNetworkMsg(""), 3000); };
    const handleOffline = () => { setIsOnline(false); setNetworkMsg("You are Offline. Please check your internet."); };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); };
  }, []);

  // ========================================================
  // 💬 REAL CHAT POLLING & FAKE BLENDING
  // ========================================================
  useEffect(() => {
    let interval: any;
    const fetchChat = async () => {
      if (!params.parentId || !params.childId) return;
      try {
        // Aapka naya backend API hit ho raha hai!
        const res = await fetch(`/api/get-chat?parentId=${params.parentId}&childId=${params.childId}&page=1`);
        const json = await res.json();
        
        // API kabhi direct array, kabhi { data: [] } / { chats: [] } return kar sakti hai.
        // Sirf server se aaye messages ko "real" chat maana jayega.
        const rawChats = Array.isArray(json)
          ? json
          : Array.isArray(json?.data)
            ? json.data
            : Array.isArray(json?.chats)
              ? json.chats
              : Array.isArray(json?.messages)
                ? json.messages
                : [];

        if (rawChats.length) {
          const realMsgs: ChatMessage[] = [...rawChats].reverse().map((c: any, index: number) => ({
            id: String(c?._id || c?.id || `remote_${c?.createdAt || c?.timestamp || "x"}_${index}`),
            user: s(`${c?.firstName || c?.user?.firstName || c?.name || "Student"} ${c?.lastName || c?.user?.lastName || ""}`),
            text: s(c?.message || c?.text || c?.content),
            time: s(c?.timeAgo || c?.createdAtText) || "less than a minute ago",
            badge1: typeof c?.badge1 === "number" ? c.badge1 : undefined,
            badge2: typeof c?.badge2 === "number" ? c.badge2 : undefined,
            isLocal: false
          })).filter((m: ChatMessage) => m.text);

          setChatMessages(prev => {
            // Local fake-send messages ko rakho; remote chat ko duplicate-free merge karo.
            const localMsgs = prev.filter(m => m.isLocal);
            const remoteById = new Map<string, ChatMessage>();
            for (const m of prev) if (!m.isLocal) remoteById.set(m.id, m);
            for (const m of realMsgs) remoteById.set(m.id, m);
            return [...remoteById.values(), ...localMsgs].slice(-100);
          });
        }
      } catch (e) {}
    };

    fetchChat(); // Initial load
    interval = setInterval(fetchChat, 3000); // Fetch real chat every 3 seconds

    return () => clearInterval(interval);
  }, [params.parentId, params.childId]);

  // Scroll to bottom when new chat arrives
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

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setLoading(true); setError("");
      if (!params.parentId || !params.childId) { setError("Missing URL parameters."); setLoading(false); return; }
      const video = videoRef.current; if (!video) return;

      try {
        await destroyPlayer();
        const qs = new URLSearchParams({ type: "BATCHES", videoContainerType: "DASH", childId: params.childId, parentId: params.parentId, reqTime: Date.now().toString() });
        const apiRes = await fetch(`https://studyelite.shop/api/get-video-url?${qs.toString()}`);
        const payload = await apiRes.json().catch(() => ({}));
        if (!apiRes.ok || !payload?.success || !payload?.data?.url) throw new Error(payload?.message || "Failed to fetch secure stream.");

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
        player.configure({ abr: { enabled: true }, streaming: { bufferingGoal: 30, rebufferingGoal: 2 }, drm: { clearKeys: clearKeysConfig } });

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

  // Video Time Update & Go Live DVR Logic
  useEffect(() => {
    const video = videoRef.current; if (!video) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onVolume = () => setVolume(video.volume);
    const onRate = () => setRate(video.playbackRate || 1);
    
    const onTime = () => {
      const now = Number(video.currentTime || 0);
      const player = playerRef.current;

      if (player && player.isLive()) {
        const seekRange = player.seekRange();
        const start = Number(seekRange?.start || 0);
        const end = Number(seekRange?.end || 0);

        setSeekStart(start);
        setDuration(end);
        // Keep UI value inside the moving DVR window.
        setCurrentTime(Math.min(Math.max(now, start), end));
        // User is considered behind live edge after ~8 seconds.
        setShowGoLive(now < end - 8);
      } else {
        setCurrentTime(now);
        setDuration(Number.isFinite(video.duration) ? video.duration : 0);
        setSeekStart(0);
        setShowGoLive(false);
      }
    };

    video.addEventListener("play", onPlay); video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTime); video.addEventListener("durationchange", onTime);
    video.addEventListener("volumechange", onVolume); video.addEventListener("ratechange", onRate);

    return () => {
      video.removeEventListener("play", onPlay); video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime); video.removeEventListener("durationchange", onTime);
      video.removeEventListener("volumechange", onVolume); video.removeEventListener("ratechange", onRate);
    };
  }, []);

  const togglePlay = () => videoRef.current && (videoRef.current.paused ? videoRef.current.play() : videoRef.current.pause());

  const seek = (val: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(val)) return;

    let min = 0;
    let max = Number.isFinite(video.duration) ? video.duration : val;
    const player = playerRef.current;

    if (player?.isLive?.()) {
      const range = player.seekRange();
      min = Number(range?.start || 0);
      max = Number(range?.end || val);
    }

    video.currentTime = Math.min(Math.max(val, min), max);
  };

  const skipBy = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    seek(Number(video.currentTime || 0) + seconds);
  };

  const changeVolume = (val: number) => videoRef.current && (videoRef.current.volume = val);
  const changeRate = (val: number) => videoRef.current && (videoRef.current.playbackRate = val);
  const fullscreen = () => document.getElementById("pwmax-player-shell")?.requestFullscreen().catch(()=>{});

  const jumpToLive = () => {
    if (playerRef.current && videoRef.current) {
      videoRef.current.currentTime = playerRef.current.seekRange().end;
    }
  };

  const chooseQuality = (val: string) => {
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

  // ========================================================
  // 💣 THE FAKE TRAPS (Send Message & Reaction)
  // ========================================================
  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    // FAKE SEND: Append locally so student thinks it sent!
    const localMsg = { 
        id: "local_" + Date.now(), 
        user: "PW Max", // Fake Gula-Mila Name
        text: chatInput, 
        time: "just now",
        badge1: 15, badge2: 2, 
        isLocal: true 
    };
    setChatMessages(prev => [...prev, localMsg]);
    setChatInput("");
    setIsTypingMode(false);
  };

  const triggerReactionTrap = (icon: string) => {
    const id = Date.now();
    const randomLeft = Math.floor(Math.random() * 40) + 10;
    setReactions(prev => [...prev, { id, icon, left: randomLeft }]);
    setTimeout(() => setReactions(prev => prev.filter(r => r.id !== id)), 2000);
  };

  // Time Formatter for UI
  // Live stream me current media position / live-edge position dikhayenge.
  // DVR window alag se batata hai ki kitna seek-back available hai.
  const liveWindow = Math.max(0, duration - seekStart);
  const behindLive = Math.max(0, duration - currentTime);
  const displayTime = formatTime(currentTime);
  const displayDur = formatTime(duration);

  return (
    <main className="watch-page">
      {networkMsg && (
        <div className={`network-banner ${!isOnline ? "offline" : "online"}`}>
          {networkMsg}
        </div>
      )}

      <header className="topbar">
        <button className="back" onClick={() => router.back()}>‹</button>
        <div className="heading"><div className="brand">STUDYELITE</div><h1>{params.title}</h1></div>
      </header>

      <div className="layout">
        <section className="stage">
          <div id="pwmax-player-shell" className="player-shell">
            <video ref={videoRef} className="video" playsInline onDoubleClick={fullscreen} onClick={togglePlay} />
            
            {(loading || isBuffering) && (
              <div className="center-layer">
                <div className="spinner" />
                {loading && <strong>{status}</strong>}
              </div>
            )}

            {!loading && error && (
              <div className="center-layer error-layer">
                <div className="error-icon">!</div><strong>Error</strong><span>{error}</span>
                <button onClick={() => window.location.reload()}>Retry</button>
              </div>
            )}

            <div className="control-wrap">
              {/* DVR Seekbar */}
              <input
                className="seek"
                type="range"
                min={seekStart || 0}
                max={Math.max(duration || 0, seekStart || 0)}
                step="0.1"
                value={Math.min(Math.max(currentTime, seekStart || 0), Math.max(duration || 0, seekStart || 0))}
                onChange={(e) => seek(Number(e.target.value))}
              />
              <div className="controls">
                <button onClick={togglePlay} className="icon-btn">{playing ? "❚❚" : "▶"}</button>
                <button onClick={() => skipBy(-10)} className="skip-btn" title="10 seconds back">↶ 10</button>
                <button onClick={() => skipBy(10)} className="skip-btn" title="10 seconds forward">10 ↷</button>

                {isLiveStream ? (
                  showGoLive ? (
                    <>
                      <button className="go-live-btn" onClick={jumpToLive}>Go Live</button>
                      <span className="behind-live">-{formatTime(behindLive)}</span>
                    </>
                  ) : (
                    <span className="live-indicator"><span className="red-dot"/> LIVE</span>
                  )
                ) : null}

                <span className="time">{displayTime} / {displayDur}</span>
                {isLiveStream && <span className="dvr-window">DVR {formatTime(liveWindow)}</span>}
                <div className="grow" />
                
                <span className="volume-icon">🔊</span><input className="volume" type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => changeVolume(Number(e.target.value))} />
                <select value={rate} onChange={(e) => changeRate(Number(e.target.value))}>{[0.5, 1, 1.25, 1.5, 2].map(x => <option key={x} value={x}>{x}x</option>)}</select>
                <select value={quality} onChange={(e) => chooseQuality(e.target.value)} disabled={!qualities.length}>
                  <option value="auto">Auto</option>
                  {qualities.map(q => <option key={q.height} value={q.height}>{q.label}</option>)}
                </select>
                <button onClick={fullscreen} className="icon-btn">⛶</button>
              </div>
            </div>
            
            {/* Reaction Floaters */}
            <div className="reaction-container">
              {reactions.map(r => (
                <div key={r.id} className="floating-reaction" style={{ left: `${r.left}%` }}>{r.icon}</div>
              ))}
            </div>
          </div>
        </section>

        {/* ======================================================== */}
        {/* EXACT LIGHT-THEME CHAT UI MATCHING IMAGE_4EEE3E.PNG */}
        {/* ======================================================== */}
        <aside className="chat-panel">
          <div className="chat-header">
            <span>Live Chat</span>
            <div className="chat-icons">
               <span className="icon">ⓘ</span>
               <span className="icon" style={{fontSize:'18px'}}>×</span>
            </div>
          </div>
          
          <div className="chat-body">
            {chatMessages.map(msg => (
              <div key={msg.id} className="chat-msg">
                <div className="msg-header">
                  <div className="avatar">👤</div>
                  <span className="user">{msg.user}</span>
                  {msg.badge1 && <span className="badge badge-orange">{msg.badge1}</span>}
                  {msg.badge2 && <span className="badge badge-blue">{msg.badge2}</span>}
                  <span className="time">• {msg.time}</span>
                </div>
                <div className="text">{msg.text}</div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <div className="chat-footer">
            {/* Fake Pill Counters */}
            <div className="reaction-summary">
               <div className="pill"><span className="emoji">🔥</span> 11</div>
               <div className="pill pill-text"><span className="emoji-text">Yes</span> 3</div>
               <div className="pill"><span className="emoji">🧡</span> 2</div>
            </div>
            
            {/* Action Bar */}
            <div className="action-bar">
               {!isTypingMode ? (
                 <button className="type-btn" onClick={() => setIsTypingMode(true)}>Type</button>
               ) : (
                 <form onSubmit={handleSendChat} style={{display:'flex', flex: 1, gap:'5px'}}>
                    <input type="text" autoFocus className="chat-input" placeholder="Type..." value={chatInput} onChange={e=>setChatInput(e.target.value)} />
                    <button type="submit" className="type-btn" style={{padding:'0 10px'}}>➤</button>
                 </form>
               )}
               
               {!isTypingMode && (
                 <div className="emoji-actions">
                    <button onClick={() => triggerReactionTrap("💯")}>💯</button>
                    <button onClick={() => triggerReactionTrap("🤣")}>🤣</button>
                    <button onClick={() => triggerReactionTrap("🧡")}>🧡</button>
                    <button onClick={() => triggerReactionTrap("Yes")} className="text-react">Yes</button>
                    <button onClick={() => triggerReactionTrap("No")} className="text-react">No</button>
                 </div>
               )}
            </div>
          </div>
        </aside>
      </div>

      <style jsx>{`
        :global(*) { box-sizing: border-box; }
        :global(html), :global(body) { margin: 0; background: #080a0f; }
        .watch-page { height: 100vh; overflow: hidden; color: #fff; font-family: system-ui, sans-serif; display: flex; flex-direction: column;}
        
        .network-banner { position: absolute; top: 0; left: 0; right: 0; text-align: center; padding: 6px; font-size: 13px; font-weight: bold; z-index: 100; animation: slideDown 0.3s; }
        .network-banner.offline { background: #ff4757; color: white; }
        .network-banner.online { background: #2ed573; color: white; }
        @keyframes slideDown { from { transform: translateY(-100%); } to { transform: translateY(0); } }

        .topbar { height: 60px; display: flex; align-items: center; gap: 14px; padding: 0 22px; background: #0b0d12; border-bottom: 1px solid #1f222e;}
        .back { width: 36px; height: 36px; border-radius: 8px; border: 1px solid #1f222e; background: #161822; color: #fff; font-size: 24px; cursor: pointer;}
        .brand { font-size: 10px; color: #8ea4ff; letter-spacing: 2px; font-weight: bold;}
        h1 { margin: 0; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 500px;}
        
        .layout { display: flex; flex: 1; overflow: hidden; max-width: 1600px; margin: 0 auto; width: 100%; }
        .stage { flex: 1; padding: 20px; display: flex; flex-direction: column; justify-content: center;}
        
        .player-shell { position: relative; width: 100%; aspect-ratio: 16/9; background: #000; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.5);}
        .player-shell:fullscreen { border-radius: 0; }
        .video { width: 100%; height: 100%; display: block;}
        
        .center-layer { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; background: rgba(0,0,0,0.5); z-index: 10; pointer-events: none;}
        .spinner { width: 50px; height: 50px; border: 4px solid rgba(255,255,255,0.2); border-top-color: #8ea4ff; border-radius: 50%; animation: spin 1s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        
        .error-layer button { pointer-events: auto; margin-top: 15px; padding: 10px 20px; border: none; border-radius: 8px; cursor: pointer; }
        
        .control-wrap { position: absolute; bottom: 0; left: 0; right: 0; padding: 40px 15px 15px; background: linear-gradient(transparent, rgba(0,0,0,0.9)); z-index: 5;}
        .seek { width: 100%; accent-color: #8ea4ff; cursor: pointer; margin-bottom: 5px;}
        .controls { display: flex; align-items: center; gap: 15px;}
        .icon-btn { background: transparent; border: none; color: white; font-size: 20px; cursor: pointer;}
        .skip-btn { background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.16); color: white; padding: 4px 8px; border-radius: 6px; cursor: pointer; font-size: 12px; }
        .behind-live { color: #ffb3b3; font-size: 12px; font-variant-numeric: tabular-nums; }
        .dvr-window { color: #9aa3b8; font-size: 11px; white-space: nowrap; }
        .time { font-size: 13px; color: #ccc; font-variant-numeric: tabular-nums;} .grow { flex: 1; }
        .volume { width: 80px; accent-color: white;}
        select { background: #1f222e; color: white; border: 1px solid #333; padding: 5px; border-radius: 5px; cursor: pointer;}

        .go-live-btn { background: #fff; color: #000; font-weight: bold; padding: 4px 10px; border-radius: 4px; border: none; cursor: pointer; font-size: 12px;}
        .live-indicator { color: white; font-weight: bold; font-size: 12px; display: flex; align-items: center; gap: 5px; }
        .red-dot { width: 8px; height: 8px; background: red; border-radius: 50%; display: inline-block; animation: blink 1s infinite; }
        @keyframes blink { 50% { opacity: 0.3; } }

        .reaction-container { position: absolute; bottom: 80px; left: 0; width: 300px; height: 200px; pointer-events: none; z-index: 15; overflow: hidden; }
        .floating-reaction { position: absolute; bottom: 0; font-size: 24px; animation: floatUp 2s ease-out forwards; font-weight:bold;}
        @keyframes floatUp { to { transform: translateY(-150px) scale(1.5); opacity: 0; } }

        /* ==================================== */
        /* LIGHT THEME CHAT (MATCHING SCREENSHOT) */
        /* ==================================== */
        .chat-panel { width: 380px; background: #ffffff; color: #000; border-left: 1px solid #e0e0e0; display: flex; flex-direction: column; font-family: sans-serif;}
        
        .chat-header { padding: 15px; font-weight: 600; font-size: 18px; border-bottom: 1px solid #e0e0e0; display: flex; justify-content: space-between; align-items: center;}
        .chat-icons { display: flex; gap: 15px; color: #555; }
        .icon { cursor: pointer; font-weight: bold;}
        
        .chat-body { flex: 1; padding: 15px; overflow-y: auto; background: #fdfdfd; display: flex; flex-direction: column; gap: 10px; }
        .chat-msg { background: #f4f5f7; padding: 12px; border-radius: 6px; display: flex; flex-direction: column; gap: 8px;}
        
        .msg-header { display: flex; align-items: center; gap: 6px; font-size: 12px; }
        .avatar { width: 20px; height: 20px; background: #ccc; border-radius: 50%; display:flex; align-items:center; justify-content:center; font-size:12px;}
        .user { font-weight: 600; color: #111;}
        .badge { color: white; padding: 1px 4px; border-radius: 4px; font-size: 10px; font-weight: bold;}
        .badge-orange { background: #f77f00; border-radius: 50%; padding: 2px 4px;}
        .badge-blue { background: #4361ee; clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%); padding: 3px 6px;}
        .time { color: #888; font-size: 11px;}
        
        .text { font-size: 14px; color: #333; line-height: 1.4; padding-left: 2px;}

        .chat-footer { padding: 10px 15px; border-top: 1px solid #e0e0e0; background: #fff;}
        .reaction-summary { display: flex; gap: 10px; margin-bottom: 15px; }
        .pill { border: 1px solid #ddd; border-radius: 20px; padding: 4px 12px; font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 5px; color: #000; box-shadow: 0 1px 3px rgba(0,0,0,0.05);}
        .emoji { font-size: 16px;}
        .emoji-text { color: #007bff;}

        .action-bar { display: flex; align-items: center; gap: 15px;}
        .type-btn { background: #5c4cdb; color: white; border: none; padding: 10px 24px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 14px;}
        .chat-input { flex: 1; padding: 10px; border: 1px solid #ccc; border-radius: 4px; outline: none; font-size:14px;}
        
        .emoji-actions { display: flex; flex: 1; justify-content: space-between; align-items: center; }
        .emoji-actions button { background: transparent; border: none; font-size: 22px; cursor: pointer; transition: transform 0.1s;}
        .emoji-actions button:active { transform: scale(1.2); }
        .emoji-actions .text-react { font-size: 16px; font-weight: bold; color: #007bff;}

        @media (max-width: 900px) {
          .layout { flex-direction: column; }
          .chat-panel { width: 100%; height: 40vh; border-left: none; border-top: 1px solid #1f222e; }
          .stage { padding: 0; }
          .player-shell { border-radius: 0; }
        }
      `}</style>
    </main>
  );
}

export default function WatchPage() {
  return <Suspense fallback={<div>Loading...</div>}><WatchVideoInner /></Suspense>;
}
