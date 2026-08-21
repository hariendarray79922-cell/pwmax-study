"use client";

// ============================================================
// STUDYELITE WATCH PLAYER FINAL V11.0 — PRO MAX EDITION
// Features: Thor Security, Live Seeking, Go Live, Network Status,
// Buffering Spinner, & FAKE CHAT/REACTION TRAP! 🚀
// ============================================================

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type Quality = { id: number; height: number; bandwidth: number; label: string; active: boolean; };
type ChatMessage = { id: number; user: string; text: string; isMe: boolean };
type Reaction = { id: number; icon: string; left: number };

function s(v: unknown) { return String(v ?? "").trim(); }

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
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

// Random fake users to simulate live chat
const FAKE_USERS = ["Rohan", "Priya", "Amit_99", "Neha", "Rahul Kumar", "Anjali"];
const FAKE_MSGS = ["Yes sir clear!", "Samajh aa gaya", "Repeat please?", "Done sir", "🔥🔥", "Next question", "Mera answer A hai"];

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
  const [isDrm, setIsDrm] = useState(false);
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [rate, setRate] = useState(1);

  // Pro Features State
  const [isBuffering, setIsBuffering] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [networkMsg, setNetworkMsg] = useState("");
  const [isLiveStream, setIsLiveStream] = useState(false);
  const [showGoLive, setShowGoLive] = useState(false);

  // Chat & Reaction Trap State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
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

  // Fake Chat Auto-Generator (To make it look alive)
  useEffect(() => {
    const interval = setInterval(() => {
      if (Math.random() > 0.6) { // 40% chance to generate a message every 3 secs
        const user = FAKE_USERS[Math.floor(Math.random() * FAKE_USERS.length)];
        const text = FAKE_MSGS[Math.floor(Math.random() * FAKE_MSGS.length)];
        setChatMessages(prev => [...prev.slice(-49), { id: Date.now(), user, text, isMe: false }]);
      }
    }, 3000);
    return () => clearInterval(interval);
  }, []);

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
        setIsDrm(payload.data.hasClearKey);

        const shaka: any = await loadShakaFromCdn();
        shaka.polyfill.installAll();
        const player = new shaka.Player();
        await player.attach(video);
        playerRef.current = player;

        // Buffering Event for "Gol Gol Spinner"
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

        // Check if stream is LIVE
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

  // Video Time Update & Go Live Logic
  useEffect(() => {
    const video = videoRef.current; if (!video) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onVolume = () => setVolume(video.volume);
    const onRate = () => setRate(video.playbackRate || 1);
    
    const onTime = () => {
      setCurrentTime(video.currentTime || 0);
      const player = playerRef.current;
      if (player && player.isLive()) {
        const seekRange = player.seekRange();
        // If user is more than 10 seconds behind the live edge, show "Go Live"
        setShowGoLive(video.currentTime < seekRange.end - 10);
        setDuration(seekRange.end); // Max seekable time
      } else {
        setDuration(video.duration || 0);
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

  // Controls
  const togglePlay = () => videoRef.current && (videoRef.current.paused ? videoRef.current.play() : videoRef.current.pause());
  const seek = (val: number) => videoRef.current && (videoRef.current.currentTime = val);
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

  // Fake Trap Handlers
  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setChatMessages(prev => [...prev.slice(-49), { id: Date.now(), user: "You", text: chatInput, isMe: true }]);
    setChatInput("");
  };

  const handleReaction = () => {
    const id = Date.now();
    const icons = ["❤️", "🔥", "👍", "😂"];
    const randomIcon = icons[Math.floor(Math.random() * icons.length)];
    const randomLeft = Math.floor(Math.random() * 40) + 10; // 10% to 50% from left
    setReactions(prev => [...prev, { id, icon: randomIcon, left: randomLeft }]);
    setTimeout(() => setReactions(prev => prev.filter(r => r.id !== id)), 2000); // Remove after animation
  };

  return (
    <main className="watch-page">
      {/* Network Alert Banner */}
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
            
            {/* Loading / Buffering Spinner (Gol Gol) */}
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
              <input className="seek" type="range" min={0} max={duration || 0} step="0.1" value={currentTime} onChange={(e) => seek(Number(e.target.value))} />
              <div className="controls">
                <button onClick={togglePlay} className="icon-btn">{playing ? "❚❚" : "▶"}</button>
                
                {/* Live / Go Live Button (As requested in screenshots) */}
                {isLiveStream ? (
                  showGoLive ? (
                     <button className="go-live-btn" onClick={jumpToLive}>Go Live</button>
                  ) : (
                     <span className="live-indicator"><span className="red-dot"/> LIVE</span>
                  )
                ) : null}

                <span className="time">{formatTime(currentTime)} {duration > 0 ? `/ ${formatTime(duration)}` : ''}</span>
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
            
            {/* Floating Reactions Trap */}
            <div className="reaction-container">
              {reactions.map(r => (
                <div key={r.id} className="floating-reaction" style={{ left: `${r.left}%` }}>{r.icon}</div>
              ))}
            </div>
          </div>
        </section>

        {/* FAKE CHAT TRAP UI */}
        <aside className="chat-panel">
          <div className="chat-header">Live Chat 🔴</div>
          <div className="chat-body">
            {chatMessages.map(msg => (
              <div key={msg.id} className={`chat-msg ${msg.isMe ? "me" : ""}`}>
                <span className="user">{msg.user}:</span> <span className="text">{msg.text}</span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          <form className="chat-footer" onSubmit={handleSendChat}>
            <button type="button" className="react-btn" onClick={handleReaction}>❤️</button>
            <input type="text" placeholder="Chat as Student..." value={chatInput} onChange={e => setChatInput(e.target.value)} maxLength={100} />
            <button type="submit" className="send-btn">➤</button>
          </form>
        </aside>
      </div>

      <style jsx>{`
        :global(*) { box-sizing: border-box; }
        :global(html), :global(body) { margin: 0; background: #080a0f; }
        .watch-page { min-height: 100vh; color: #fff; font-family: system-ui, sans-serif; display: flex; flex-direction: column;}
        
        .network-banner { position: fixed; top: 0; left: 0; right: 0; text-align: center; padding: 6px; font-size: 13px; font-weight: bold; z-index: 100; animation: slideDown 0.3s; }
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
        .time { font-size: 13px; color: #ccc;} .grow { flex: 1; }
        .volume { width: 80px; accent-color: white;}
        select { background: #1f222e; color: white; border: 1px solid #333; padding: 5px; border-radius: 5px; cursor: pointer;}

        .go-live-btn { background: #fff; color: #000; font-weight: bold; padding: 4px 10px; border-radius: 4px; border: none; cursor: pointer; font-size: 12px;}
        .live-indicator { color: white; font-weight: bold; font-size: 12px; display: flex; align-items: center; gap: 5px; }
        .red-dot { width: 8px; height: 8px; background: red; border-radius: 50%; display: inline-block; animation: blink 1s infinite; }
        @keyframes blink { 50% { opacity: 0.3; } }

        /* Fake Reactions CSS */
        .reaction-container { position: absolute; bottom: 80px; left: 0; width: 300px; height: 200px; pointer-events: none; z-index: 15; overflow: hidden; }
        .floating-reaction { position: absolute; bottom: 0; font-size: 24px; animation: floatUp 2s ease-out forwards; opacity: 1; }
        @keyframes floatUp { to { transform: translateY(-150px) scale(1.5); opacity: 0; } }

        /* Fake Chat Panel CSS */
        .chat-panel { width: 340px; background: #12141d; border-left: 1px solid #1f222e; display: flex; flex-direction: column; }
        .chat-header { padding: 15px; font-weight: bold; border-bottom: 1px solid #1f222e; background: #161822;}
        .chat-body { flex: 1; padding: 15px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; font-size: 13px;}
        .chat-msg { background: #1a1d27; padding: 8px 12px; border-radius: 8px; width: fit-content; max-width: 90%; word-wrap: break-word;}
        .chat-msg.me { background: #2b3b75; align-self: flex-end; }
        .chat-msg .user { font-weight: bold; color: #8ea4ff; margin-right: 5px;}
        .chat-msg.me .user { color: #fff;}
        .chat-footer { padding: 15px; background: #161822; display: flex; gap: 10px; border-top: 1px solid #1f222e;}
        .chat-footer input { flex: 1; padding: 10px; border-radius: 20px; border: 1px solid #333; background: #0b0d12; color: white; outline: none;}
        .send-btn, .react-btn { background: #3b5bdb; border: none; color: white; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; font-size: 16px;}
        .react-btn { background: #2d3242; }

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
