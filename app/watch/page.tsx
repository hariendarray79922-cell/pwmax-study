"use client";

// STUDYELITE WATCH PLAYER FINAL V51 — Fixed Error 1001 (403 Forbidden Chunks)
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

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

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

const SHAKA_CDN =
  "https://cdn.jsdelivr.net/npm/shaka-player@4.7.1/dist/shaka-player.compiled.min.js";

let shakaLoadPromise: Promise<any> | null = null;

function loadShakaFromCdn(): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Shaka Player can only load in the browser."));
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
        reject(new Error("Shaka Player loaded but window.shaka is unavailable."));
      }
    };

    const failed = () => {
      shakaLoadPromise = null;
      reject(new Error("Unable to load the video player library."));
    };

    const script = document.createElement("script");
    script.src = SHAKA_CDN;
    script.async = true;
    script.crossOrigin = "anonymous";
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

  const params = useMemo(() => {
    const batchId = s(search.get("batchId"));
    const parentId = s(search.get("parentId")) || batchId;
    const childId = s(search.get("childId")) || s(search.get("ChildId")) || s(search.get("scheduleId"));
    const title = s(search.get("title")) || "StudyElite Live Class";

    return { batchId, parentId, childId, title };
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

  // Main Boot Logic
  useEffect(() => {
    let cancelled = false;

    async function boot() {
      setLoading(true);
      setError("");
      setIsDrm(false);
      setStatus("Connecting to StudyElite API…");

      if (!params.parentId || !params.childId) {
        setError("Missing parentId or childId in the watch URL.");
        setLoading(false);
        return;
      }

      const video = videoRef.current;
      if (!video) return;

      try {
        await destroyPlayer();

        // 1. Fetch from StudyElite API
        const qs = new URLSearchParams({
          type: "BATCHES",
          videoContainerType: "DASH",
          childId: params.childId,
          parentId: params.parentId,
        });

        const apiRes = await fetch(`https://studyelite.shop/api/get-video-url?${qs.toString()}`);
        const payload = await apiRes.json().catch(() => ({}));

        if (!apiRes.ok || !payload?.success || !payload?.data?.url) {
          throw new Error(s(payload?.message) || "Failed to fetch secure stream from API.");
        }

        const proxyUrl = payload.data.url;
        const clearKeysArray = payload.data.clearKeys || [];
        const hasDrm = payload.data.hasClearKey;
        setIsDrm(hasDrm);

        setStatus("Initializing Shaka Player…");

        const shaka: any = await loadShakaFromCdn();
        shaka.polyfill.installAll();

        if (!shaka.Player.isBrowserSupported()) {
          throw new Error("Your browser does not support secure playback.");
        }

        const player = new shaka.Player();
        await player.attach(video);
        playerRef.current = player;

        // 2. Map ClearKeys
        const clearKeysConfig: Record<string, string> = {};
        if (hasDrm && clearKeysArray.length > 0) {
            for (const keyPair of clearKeysArray) {
                const [kid, key] = keyPair.split(":");
                if (kid && key) clearKeysConfig[kid.trim()] = key.trim();
            }
        }

        // 3. Configure Player
        player.configure({
          abr: { enabled: true },
          streaming: {
            bufferingGoal: 30,
            rebufferingGoal: 2,
          },
          drm: {
            clearKeys: clearKeysConfig
          }
        });

        // ========================================================
        // AWS CLOUDFRONT TOKEN FORWARDER (FIX FOR ERROR 1001/403)
        // ========================================================
        const netEngine = player.getNetworkingEngine();
        if (netEngine) {
          netEngine.registerRequestFilter((type: any, request: any) => {
            if (type !== shaka.net.NetworkingEngine.RequestType.LICENSE && Array.isArray(request.uris)) {
              try {
                const masterUrlObj = new URL(proxyUrl);
                const signedKeys = ["Policy", "Signature", "Key-Pair-Id"];
                
                request.uris = request.uris.map((uri: string) => {
                  const reqUrl = new URL(uri, proxyUrl);
                  signedKeys.forEach(key => {
                    const val = masterUrlObj.searchParams.get(key);
                    if (val && !reqUrl.searchParams.has(key)) {
                      reqUrl.searchParams.set(key, val);
                    }
                  });
                  return reqUrl.toString();
                });
              } catch (e) {}
            }
          });
        }
        // ========================================================

        player.addEventListener("error", (event: any) => {
          const detail = event?.detail;
          const code = detail?.code ? `(Error ${detail.code})` : "";
          console.error("Shaka Error:", detail);
          setError(`Stream disconnected ${code}. Retrying might help.`);
        });

        const refreshTracks = () => syncQualities(player);
        player.addEventListener("trackschanged", refreshTracks);
        player.addEventListener("adaptation", refreshTracks);

        if (cancelled) {
          await player.destroy();
          return;
        }

        setStatus("Loading secure stream via Proxy…");
        await player.load(proxyUrl);

        if (cancelled) {
          await player.destroy();
          return;
        }

        syncQualities(player);
        setStatus("Ready");
        setLoading(false);

        try {
          await video.play();
        } catch {}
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
  }, [params.parentId, params.childId, destroyPlayer, syncQualities]);

  // Video Events & Keyboard Shortcuts
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => setCurrentTime(video.currentTime || 0);
    const onDuration = () => setDuration(video.duration || 0);
    const onVolume = () => setVolume(video.volume);
    const onRate = () => setRate(video.playbackRate || 1);

    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("durationchange", onDuration);
    video.addEventListener("loadedmetadata", onDuration);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("ratechange", onRate);

    // KEYBOARD SHORTCUTS FOR SEEKING (AAGE PEECHE)
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input
      if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA") return;
      
      switch(e.code) {
        case "Space":
          e.preventDefault();
          if (video.paused) video.play();
          else video.pause();
          break;
        case "ArrowRight":
          e.preventDefault();
          video.currentTime = Math.min(video.duration, video.currentTime + 10);
          break;
        case "ArrowLeft":
          e.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 10);
          break;
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("durationchange", onDuration);
      video.removeEventListener("loadedmetadata", onDuration);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("ratechange", onRate);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (video.paused) await video.play();
      else video.pause();
    } catch {}
  };

  const chooseQuality = (value: string) => {
    const player = playerRef.current;
    if (!player) return;

    setQuality(value);

    if (value === "auto") {
      player.configure({ abr: { enabled: true } });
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
  };

  const seek = (value: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(value)) return;
    video.currentTime = value;
  };

  const changeVolume = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, value));
  };

  const changeRate = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = value;
  };

  const fullscreen = async () => {
    const box = document.getElementById("pwmax-player-shell");
    if (!box) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await box.requestFullscreen();
    } catch {}
  };

  return (
    <main className="watch-page">
      <header className="topbar">
        <button className="back" onClick={() => router.back()} aria-label="Go back">
          ‹
        </button>

        <div className="heading">
          <div className="brand">STUDYELITE</div>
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
            preload="metadata"
            onDoubleClick={fullscreen}
            onClick={togglePlay}
          />

          {loading ? (
            <div className="center-layer">
              <div className="spinner" />
              <strong>{status}</strong>
              <span>Fetching and decoding DRM stream...</span>
            </div>
          ) : null}

          {!loading && error ? (
            <div className="center-layer error-layer">
              <div className="error-icon">!</div>
              <strong>Stream Error</strong>
              <span>{error}</span>
              <button onClick={() => window.location.reload()}>Retry Connection</button>
            </div>
          ) : null}

          <div className="control-wrap">
            <input
              className="seek"
              type="range"
              min={0}
              max={Math.max(duration || 0, 0)}
              step="0.1"
              value={Math.min(currentTime, duration || currentTime || 0)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Seek"
            />

            <div className="controls">
              <button onClick={togglePlay} className="icon-btn">
                {playing ? "❚❚" : "▶"}
              </button>

              <span className="time">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>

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

        <div className="meta-row">
          <div>
            <strong>Stream Engine</strong>
            <span className="ok">Val Town Proxy</span>
          </div>
          <div>
            <strong>Security</strong>
            <span className={isDrm ? "ok" : ""}>{isDrm ? "ClearKey Decrypted" : "Clear"}</span>
          </div>
          <div>
            <strong>Shortcuts</strong>
            <span>Left/Right Arrow to Seek</span>
          </div>
          <div>
            <strong>Class ID</strong>
            <span className="mono">{params.childId || "—"}</span>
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
        .player-shell { position: relative; width: 100%; aspect-ratio: 16/9; max-height: calc(100vh - 155px); background: #000; border-radius: 16px; overflow: hidden; box-shadow: 0 22px 70px rgba(0,0,0,.4); border: 1px solid rgba(255,255,255,.08); }
        .player-shell:fullscreen { border-radius: 0; border: 0; max-height: none; aspect-ratio: auto; width: 100vw; height: 100vh; }
        .video { width: 100%; height: 100%; display: block; object-fit: contain; background: #000; cursor: pointer; }
        .center-layer { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; padding: 28px; gap: 10px; background: radial-gradient(circle at center, rgba(25,31,48,.72), rgba(0,0,0,.92)); z-index: 4; pointer-events: none;}
        .center-layer strong { font-size: 17px; }
        .center-layer span { color: #aab1c3; font-size: 13px; max-width: 680px; line-height: 1.5; }
        .spinner { width: 34px; height: 34px; border: 3px solid rgba(255,255,255,.16); border-top-color: #8ea4ff; border-radius: 50%; animation: spin .8s linear infinite; margin-bottom: 5px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .error-icon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,84,108,.14); border: 1px solid rgba(255,99,120,.45); color: #ff7084; font-size: 24px; font-weight: 800; }
        .error-layer button { pointer-events: auto; margin-top: 10px; border: 0; border-radius: 10px; background: #fff; color: #0b0d12; padding: 10px 18px; font-weight: 750; cursor: pointer; }
        .control-wrap { position: absolute; z-index: 5; left: 0; right: 0; bottom: 0; padding: 46px 14px 12px; background: linear-gradient(transparent, rgba(0,0,0,.88)); transition: opacity 0.3s; }
        .seek { width: 100%; height: 4px; accent-color: #8ea4ff; cursor: pointer; display: block; }
        .controls { height: 42px; display: flex; align-items: center; gap: 10px; margin-top: 3px; }
        .icon-btn { width: 38px; height: 38px; border: 0; background: transparent; color: white; font-size: 18px; cursor: pointer; }
        .time { font-size: 12px; color: #e4e7ee; font-variant-numeric: tabular-nums; }
        .grow { flex: 1; }
        .volume-icon { font-size: 13px; }
        .volume { width: 82px; accent-color: #fff; }
        select { height: 32px; color: #fff; background: rgba(22,24,31,.92); border: 1px solid rgba(255,255,255,.16); border-radius: 8px; padding: 0 8px; outline: none; cursor: pointer; }
        .meta-row { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; margin-top: 12px; }
        .meta-row > div { min-width: 0; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,.075); background: rgba(255,255,255,.035); }
        .meta-row strong { display: block; font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: #7f889e; margin-bottom: 5px; }
        .meta-row span { display: block; font-size: 12px; color: #d6d9e2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .meta-row .ok { color: #49dc94; }
        .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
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
          .meta-row { grid-template-columns: repeat(2,minmax(0,1fr)); padding: 0 12px 18px; }
        }
      `}</style>
    </main>
  );
}

function WatchFallback() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#080a0f", color: "#fff", fontFamily: "system-ui, sans-serif" }}>
      <div className="spinner" style={{ width: 40, height: 40, border: "3px solid rgba(255,255,255,.16)", borderTopColor: "#8ea4ff", borderRadius: "50%", animation: "spin .8s linear infinite" }}/>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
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
