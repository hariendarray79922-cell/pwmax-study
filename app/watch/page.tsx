"use client";

// PW MAX WATCH FINAL — live HLS skips MPD; recorded DASH keeps authorized DRM flow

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

function strictLicenseUrl(payload: SignedPayload, masterUrl: string, queryLicenseUrl: string) {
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
    if (value === masterUrl) continue;
    if (/\.mpd(?:[?#]|$)/i.test(value)) continue;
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


const SHAKA_CDN =
  "https://cdn.jsdelivr.net/npm/shaka-player@5.1.6/dist/shaka-player.compiled.min.js";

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

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Preparing class…");
  const [error, setError] = useState("");
  const [isDrm, setIsDrm] = useState(false);
  const [masterReady, setMasterReady] = useState(false);
  const [streamKind, setStreamKind] = useState<"HLS" | "DASH" | "Checking">("Checking");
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
    const childId =
      s(search.get("childId")) ||
      s(search.get("ChildId")) ||
      s(search.get("scheduleId"));

    const subjectId = s(search.get("subjectId")) || s(search.get("SubjectId"));
    const title = s(search.get("title")) || "PW MAX Class";
    const queryLicenseUrl = s(search.get("licenseUrl"));
    const sourceType =
      s(search.get("type")) ||
      s(search.get("sourceType")) ||
      s(search.get("urlType")) ||
      s(search.get("scheduleType"));
    const liveHint = /awsvideo|live/i.test(sourceType);

    return { batchId, parentId, childId, subjectId, title, queryLicenseUrl, sourceType, liveHint };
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

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      setLoading(true);
      setError("");
      setMasterReady(false);
      setIsDrm(false);
      setStreamKind("Checking");
      setStatus("Getting signed video URL…");

      if (!params.parentId || !params.childId) {
        setError("Missing parentId/batchId or childId/scheduleId in the watch URL.");
        setLoading(false);
        return;
      }

      const video = videoRef.current;
      if (!video) return;

      try {
        await destroyPlayer();

        const qs = new URLSearchParams({
          type: "BATCHES",
          videoContainerType: params.liveHint ? "HLS" : "DASH",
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
              `Signed video request failed (${signedRes.status}).`
          );
        }

        const masterUrl = firstUrl([
          payload?.masterUrl,
          payload?.videoUrl,
          payload?.signedUrl,
          payload?.hlsUrl,
          payload?.mpdUrl,
          payload?.dashUrl,
          payload?.data?.data?.url,
          payload?.data?.url,
        ]);

        if (!masterUrl) {
          throw new Error("Signed response did not contain a playable master URL.");
        }

        const cleanUrl = masterUrl.split("?")[0].toLowerCase();
        const isHls = cleanUrl.includes(".m3u8");
        const isDash = cleanUrl.includes(".mpd");
        const resolvedKind: "HLS" | "DASH" = isHls
          ? "HLS"
          : isDash
          ? "DASH"
          : params.liveHint
          ? "HLS"
          : "DASH";

        setStreamKind(resolvedKind);

        let drmDetected = false;
        let licenseUrl = "";

        if (resolvedKind === "HLS") {
          // Live awsVideo/HLS does not use the DASH MPD inspection path.
          // The signed .m3u8 is handed straight to the player.
          setMasterReady(true);
          setIsDrm(false);
          setStatus("Starting live HLS…");
        } else {
          setStatus("Checking master MPD…");

          try {
            const mpdRes = await fetch(
              `/api/proxy-mpd?url=${encodeURIComponent(masterUrl)}&_=${Date.now()}`,
              { cache: "no-store", credentials: "same-origin" }
            );

            const mpdText = await mpdRes.text();
            if (mpdRes.ok && /<MPD[\s>]/i.test(mpdText)) {
              setMasterReady(true);
              drmDetected =
                /<ContentProtection[\s>]/i.test(mpdText) ||
                /cenc:default_KID\s*=/i.test(mpdText) ||
                /<cenc:pssh[\s>]/i.test(mpdText);
              setIsDrm(drmDetected);
            }
          } catch {
            // DASH MPD inspection is diagnostic only. Playback can still try the signed URL.
          }

          licenseUrl = strictLicenseUrl(
            payload,
            masterUrl,
            params.queryLicenseUrl
          );

          if (drmDetected && !licenseUrl) {
            setStatus("Protected stream detected");
            setError(
              "Signed URL and master MPD are working, but this DASH stream is protected. " +
                "The page needs the authorized DRM license-server URL before playback can start."
            );
            setLoading(false);
            return;
          }

          setStatus("Starting recorded DASH…");
        }

        // Package-free runtime load so Cloudflare build does not need
        // shaka-player in package.json/node_modules.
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
            bufferingGoal: 30,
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

        // Preserve the CloudFront signed query on same-CDN manifest/segment requests.
        // This only forwards the already-issued signed access parameters; it does not
        // derive or create DRM keys.
        try {
          const master = new URL(masterUrl);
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
                const u = new URL(raw, masterUrl);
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
          setError(`Player error${code}.`);
        });

        const refreshTracks = () => syncQualities(player);
        player.addEventListener("trackschanged", refreshTracks);
        player.addEventListener("adaptation", refreshTracks);

        if (cancelled) {
          await player.destroy();
          return;
        }

        await player.load(masterUrl);

        if (cancelled) {
          await player.destroy();
          return;
        }

        syncQualities(player);
        setStatus("Ready");
        setLoading(false);

        try {
          await video.play();
        } catch {
          // Autoplay can be blocked; the play control remains available.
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
    destroyPlayer,
    syncQualities,
  ]);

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

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("durationchange", onDuration);
      video.removeEventListener("loadedmetadata", onDuration);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("ratechange", onRate);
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
            preload="metadata"
            onDoubleClick={fullscreen}
          />

          {loading ? (
            <div className="center-layer">
              <div className="spinner" />
              <strong>{status}</strong>
              <span>Secure stream is being prepared.</span>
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
            <strong>Stream</strong>
            <span>{streamKind}</span>
          </div>
          <div>
            <strong>{streamKind === "HLS" ? "HLS Playlist" : "Master MPD"}</strong>
            <span className={masterReady ? "ok" : ""}>{masterReady ? "Ready" : "Checking"}</span>
          </div>
          <div>
            <strong>Protection</strong>
            <span>{isDrm ? "DRM" : "Clear / not detected"}</span>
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
        .video { width: 100%; height: 100%; display: block; object-fit: contain; background: #000; }
        .center-layer { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; padding: 28px; gap: 10px; background: radial-gradient(circle at center, rgba(25,31,48,.72), rgba(0,0,0,.92)); z-index: 4; }
        .center-layer strong { font-size: 17px; }
        .center-layer span { color: #aab1c3; font-size: 13px; max-width: 680px; line-height: 1.5; }
        .spinner { width: 34px; height: 34px; border: 3px solid rgba(255,255,255,.16); border-top-color: #8ea4ff; border-radius: 50%; animation: spin .8s linear infinite; margin-bottom: 5px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .error-icon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,84,108,.14); border: 1px solid rgba(255,99,120,.45); color: #ff7084; font-size: 24px; font-weight: 800; }
        .error-layer button { margin-top: 10px; border: 0; border-radius: 10px; background: #fff; color: #0b0d12; padding: 10px 18px; font-weight: 750; cursor: pointer; }
        .control-wrap { position: absolute; z-index: 5; left: 0; right: 0; bottom: 0; padding: 46px 14px 12px; background: linear-gradient(transparent, rgba(0,0,0,.88)); }
        .seek { width: 100%; height: 4px; accent-color: #fff; cursor: pointer; display: block; }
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
