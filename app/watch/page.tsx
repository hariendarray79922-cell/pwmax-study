"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";

type Quality = {
  id: number;
  height: number;
  bandwidth: number;
  label: string;
  active: boolean;
};

type ChatMessage = {
  id: string;
  user: string;
  text: string;
  time: string;
  badge1?: number;
  badge2?: number;
  isLocal?: boolean;
};

type Slide = {
  id: string;
  url: string;
  time: number;
  label: string;
};

type Attachment = {
  id: string;
  title: string;
  url: string;
  kind: string;
};

function s(v: unknown) {
  return String(v ?? "").trim();
}

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0 || isNaN(sec)) return "00:00";

  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const ss = total % 60;

  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(
      2,
      "0"
    )}:${String(ss).padStart(2, "0")}`;
  }

  return `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

const SHAKA_CDN =
  "https://cdn.jsdelivr.net/npm/shaka-player@4.7.1/dist/shaka-player.compiled.min.js";

let shakaLoadPromise: Promise<any> | null = null;

function loadShakaFromCdn(): Promise<any> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser only."));
  }

  const current = (window as any).shaka;

  if (current?.Player) {
    return Promise.resolve(current);
  }

  if (shakaLoadPromise) {
    return shakaLoadPromise;
  }

  shakaLoadPromise = new Promise((resolve, reject) => {
    const done = () => {
      const shaka = (window as any).shaka;

      if (shaka?.Player) {
        resolve(shaka);
      } else {
        reject(new Error("Shaka Player unavailable."));
      }
    };

    const script = document.createElement("script");

    script.src = SHAKA_CDN;
    script.async = true;
    script.crossOrigin = "anonymous";

    script.addEventListener("load", done, { once: true });

    script.addEventListener(
      "error",
      () => reject(new Error("Network Error.")),
      { once: true }
    );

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
  const chatQueueRef = useRef<ChatMessage[]>([]);

  const isHoldingRef = useRef(false);
  const prevRateRef = useRef(1);

  const [isDragging, setIsDragging] = useState(false);

  // ================= CORE STATE =================
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);

  // ================= SETTINGS STATE =================
  const [qualities, setQualities] = useState<Quality[]>([]);
  const [quality, setQuality] = useState("auto");
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);

  // ================= TIME STATE =================
  const [displayCurrent, setDisplayCurrent] = useState(0);
  const [displayDuration, setDisplayDuration] = useState(0);
  const [displayBuffered, setDisplayBuffered] = useState(0);
  const [seekStart, setSeekStart] = useState(0);

  const [isLiveStream, setIsLiveStream] = useState(false);
  const [showGoLive, setShowGoLive] = useState(false);

  // NEW:
  // How many seconds user is currently behind LIVE edge.
  const [liveBehind, setLiveBehind] = useState(0);

  const [showHoldIndicator, setShowHoldIndicator] = useState(false);

  // ================= MULTI PANEL STATE =================
  const [activePanel, setActivePanel] = useState<
    "none" | "chat" | "timeline" | "attachments"
  >("none");

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatOff, setIsChatOff] = useState(false);

  const [slides, setSlides] = useState<Slide[]>([]);

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loadingAttachments, setLoadingAttachments] = useState(false);

  const [scheduleSlug, setScheduleSlug] = useState("");

  // ================= URL PARAMS =================
  const params = useMemo(() => {
    const batchId = s(search.get("batchId"));

    const childId =
      s(search.get("childId")) ||
      s(search.get("scheduleId")) ||
      s(search.get("ChildId"));

    return {
      batchId,
      parentId: s(search.get("parentId")) || batchId,
      childId,
      videoId: s(search.get("videoId")) || childId,
      subjectId:
        s(search.get("subjectId")) ||
        s(search.get("SubjectId")) ||
        "",
      title: s(search.get("title")) || "Class",
    };
  }, [search]);

  // ================= PROGRESS =================
  const progressPercent =
    displayDuration > 0
      ? Math.min(
          100,
          Math.max(0, (displayCurrent / displayDuration) * 100)
        )
      : 0;

  const bufferPercent =
    displayDuration > 0
      ? Math.min(
          100,
          Math.max(0, (displayBuffered / displayDuration) * 100)
        )
      : 0;

  // ================= ACTIVE SLIDE =================
  const activeSlideId = useMemo(() => {
    let id: string | null = null;

    slides.forEach((slide) => {
      const slideRelativeTime =
        slide.time > 1000000
          ? Math.max(0, slide.time - seekStart)
          : slide.time;

      if (displayCurrent >= slideRelativeTime) {
        id = slide.id;
      }
    });

    return id;
  }, [displayCurrent, slides, seekStart]);

  // ================= AUTO SCROLL TIMELINE =================
  useEffect(() => {
    if (activePanel === "timeline" && activeSlideId) {
      const activeEl = document.getElementById(
        `slide-${activeSlideId}`
      );

      if (activeEl) {
        activeEl.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }
  }, [activeSlideId, activePanel]);

  // ================= TIMELINE FETCHER =================
  useEffect(() => {
    let interval: any;

    const fetchTimelineAndSlug = async () => {
      if (!params.parentId || !params.childId) return;

      try {
        const fetchUrl =
          `/api/get-timeline?batchId=${params.parentId}` +
          `&scheduleId=${params.childId}` +
          `&subjectId=${params.subjectId}` +
          `&_t=${Date.now()}`;

        const res = await fetch(fetchUrl, {
          credentials: "include",
          cache: "no-store",
        });

        const json = await res.json();

        if (json?.data?.slug) {
          setScheduleSlug(json.data.slug);
        }

        let fetchedSlides: any[] = [];

        if (
          json &&
          json.data &&
          Array.isArray(json.data.slides)
        ) {
          fetchedSlides = json.data.slides;
        } else if (json && Array.isArray(json.slides)) {
          fetchedSlides = json.slides;
        } else if (
          json &&
          json.data &&
          Array.isArray(json.data)
        ) {
          fetchedSlides = json.data;
        } else if (Array.isArray(json)) {
          fetchedSlides = json;
        }

        if (fetchedSlides.length > 0) {
          const validSlides: Slide[] = [];

          for (let i = 0; i < fetchedSlides.length; i++) {
            const slide = fetchedSlides[i];

            let rawUrl = "";

            if (
              slide.img &&
              slide.img.baseUrl &&
              slide.img.key
            ) {
              rawUrl =
                `${String(slide.img.baseUrl)
                  .trim()
                  .replace(/\/+$/, "")}/` +
                `${String(slide.img.key)
                  .trim()
                  .replace(/^\/+/, "")}`;
            } else if (slide.img?.key) {
              rawUrl =
                `https://d2bps9p1kiy4ka.cloudfront.net/` +
                `${String(slide.img.key)
                  .trim()
                  .replace(/^\/+/, "")}`;
            } else if (
              slide.url ||
              slide.imageUrl ||
              slide.image
            ) {
              rawUrl = String(
                slide.url ||
                  slide.imageUrl ||
                  slide.image
              ).trim();
            }

            if (rawUrl) {
              const connector = rawUrl.includes("?")
                ? "&"
                : "?";

              rawUrl =
                rawUrl +
                connector +
                "pwfix=11";
            }

            let time = parseInt(
              slide.timeStamp ||
                slide.time ||
                slide.timestamp ||
                "0",
              10
            );

            if (time > 10000000) {
              time = Math.floor(time / 1000);
            }

            if (rawUrl) {
              validSlides.push({
                id: String(
                  slide._id ||
                    slide.id ||
                    `slide-${i}`
                ),
                url: rawUrl,
                time,
                label: `Slide ${
                  slide.serialNumber || i + 1
                }`,
              });
            }
          }

          setSlides(validSlides);
        }
      } catch (e) {
        // Ignore timeline polling errors.
      }
    };

    fetchTimelineAndSlug();

    interval = setInterval(
      fetchTimelineAndSlug,
      15000
    );

    return () => clearInterval(interval);
  }, [
    params.parentId,
    params.childId,
    params.subjectId,
  ]);

  // ================= CHAT QUEUE PROCESSOR =================
  useEffect(() => {
    const chatInterval = setInterval(() => {
      if (chatQueueRef.current.length > 0) {
        const nextMsg =
          chatQueueRef.current.shift();

        if (nextMsg) {
          setChatMessages((prev) => [
            ...prev,
            nextMsg,
          ].slice(-200));
        }
      }
    }, 400);

    return () => clearInterval(chatInterval);
  }, []);

  // ================= CHAT POLLING =================
  useEffect(() => {
    if (activePanel !== "chat") return;

    let interval: any;
    let emptyCount = 0;

    const fetchChat = async () => {
      if (!params.parentId || !params.childId) {
        return;
      }

      try {
        const res = await fetch(
          `/api/get-chat?parentId=${params.parentId}` +
            `&childId=${params.childId}` +
            `&videoId=${params.videoId}` +
            `&page=1`,
          {
            credentials: "include",
          }
        );

        const json = await res.json();

        let commentsArray: any[] = [];

        if (Array.isArray(json)) {
          commentsArray = json;
        } else if (Array.isArray(json?.data)) {
          commentsArray = json.data;
        } else if (
          Array.isArray(json?.data?.comments)
        ) {
          commentsArray = json.data.comments;
        } else if (
          Array.isArray(json?.data?.data)
        ) {
          commentsArray = json.data.data;
        }

        if (commentsArray.length === 0) {
          emptyCount++;

          if (emptyCount >= 3) {
            setIsChatOff(true);
          }
        } else {
          emptyCount = 0;
          setIsChatOff(false);

          const realMsgs = commentsArray
            .reverse()
            .map((c: any) => {
              const userName =
                c.createdBy?.name ||
                (
                  c.firstName
                    ? `${c.firstName} ${
                        c.lastName || ""
                      }`.trim()
                    : null
                ) ||
                c.name ||
                "Student";

              return {
                id: String(
                  c._id ||
                    c.id ||
                    Math.random()
                ),
                user: userName,
                text:
                  c.message ||
                  c.text ||
                  "...",
                time: "now",
                badge1: Math.floor(
                  Math.random() * 150
                ),
                isLocal: false,
              };
            })
            .filter((c: any) => c.text);

          setChatMessages((prev) => {
            const existingIds = new Set(
              [
                ...prev,
                ...chatQueueRef.current,
              ].map((m) => m.id)
            );

            const newUnique = realMsgs.filter(
              (m: any) =>
                !existingIds.has(m.id)
            );

            if (newUnique.length > 0) {
              chatQueueRef.current = [
                ...chatQueueRef.current,
                ...newUnique,
              ];
            }

            return prev;
          });
        }
      } catch (e) {
        // Ignore chat polling errors.
      }
    };

    fetchChat();

    interval = setInterval(
      fetchChat,
      5000
    );

    return () => clearInterval(interval);
  }, [
    params.parentId,
    params.childId,
    params.videoId,
    activePanel,
  ]);

  useEffect(() => {
    if (activePanel === "chat") {
      chatEndRef.current?.scrollIntoView({
        behavior: "smooth",
      });
    }
  }, [chatMessages, activePanel]);

  // ================= ATTACHMENTS =================
  const fetchAttachments = async () => {
    if (activePanel === "attachments") {
      setActivePanel("none");
      return;
    }

    setActivePanel("attachments");
    setLoadingAttachments(true);

    try {
      const qs = new URLSearchParams({
        batchId: params.parentId,
        scheduleId: params.childId,
        subjectId: params.subjectId,
        title: params.title,
        scheduleSlug: scheduleSlug,
      });

      const res = await fetch(
        `/api/schedule-details?${qs.toString()}`,
        {
          credentials: "include",
        }
      );

      const json = await res.json();

      if (
        json.success &&
        Array.isArray(json.items)
      ) {
        setAttachments(json.items);
      } else {
        setAttachments([]);
      }
    } catch (e) {
      setAttachments([]);
    }

    setLoadingAttachments(false);
  };

  // ================= PLAYER DESTROY =================
  const destroyPlayer = useCallback(async () => {
    const old = playerRef.current;

    playerRef.current = null;

    if (old) {
      try {
        await old.destroy();
      } catch {}
    }
  }, []);

  // ================= QUALITY SYNC =================
  const syncQualities = useCallback(
    (player: any) => {
      try {
        const tracks = (
          player.getVariantTracks?.() || []
        )
          .filter(
            (t: any) =>
              Number(t?.height || 0) > 0
          )
          .sort(
            (a: any, b: any) =>
              Number(b.height || 0) -
              Number(a.height || 0)
          );

        const seen = new Set<number>();
        const rows: Quality[] = [];

        for (const t of tracks) {
          const height = Number(
            t.height || 0
          );

          if (
            !height ||
            seen.has(height)
          ) {
            continue;
          }

          seen.add(height);

          rows.push({
            id: Number(t.id),
            height,
            bandwidth: Number(
              t.bandwidth || 0
            ),
            label: `${height}p`,
            active: Boolean(t.active),
          });
        }

        setQualities(rows);
      } catch {
        setQualities([]);
      }
    },
    []
  );

  // ================= PLAYER INIT =================
  useEffect(() => {
    let cancelled = false;

    async function boot() {
      setLoading(true);
      setError("");

      if (
        !params.parentId ||
        !params.childId
      ) {
        setError(
          "Missing URL parameters."
        );
        setLoading(false);
        return;
      }

      const video = videoRef.current;

      if (!video) return;

      try {
        await destroyPlayer();

        const qs = new URLSearchParams({
          type: "BATCHES",
          videoContainerType: "DASH",
          childId: params.childId,
          parentId: params.parentId,
          reqTime: Date.now().toString(),
        });

        const apiRes = await fetch(
          `/api/get-video-url?${qs.toString()}`,
          {
            credentials: "include",
          }
        );

        const payload =
          await apiRes.json().catch(
            () => ({})
          );

        if (
          !apiRes.ok ||
          !payload?.success ||
          !payload?.data?.url
        ) {
          throw new Error(
            payload?.message ||
              "Failed to start stream."
          );
        }

        const proxyUrl =
          payload.data.url;

        const shaka =
          await loadShakaFromCdn();

        shaka.polyfill.installAll();

        const player = new shaka.Player();

        await player.attach(video);

        playerRef.current = player;

        player.addEventListener(
          "buffering",
          (e: any) =>
            setIsBuffering(
              e.buffering
            )
        );

        // ================= CLEAR KEY =================
        const clearKeysConfig: Record<
          string,
          string
        > = {};

        if (
          payload.data.hasClearKey
        ) {
          for (
            const keyPair of
              payload.data
                .clearKeys || []
          ) {
            const [kid, key] =
              keyPair.split(":");

            if (kid && key) {
              clearKeysConfig[
                kid.trim()
              ] = key.trim();
            }
          }
        }

        player.configure({
          abr: {
            enabled: true,
            defaultBandwidthEstimate: 1000000,
          },

          streaming: {
            jumpLargeGaps: true,
          },

          manifest: {
            dash: {
              ignoreMinBufferTime: true,
            },

            hls: {
              ignoreTextStreamFailures:
                true,
            },
          },

          drm: {
            clearKeys:
              clearKeysConfig,
          },
        });

        player.addEventListener(
          "trackschanged",
          () => syncQualities(player)
        );

        player.addEventListener(
          "adaptation",
          () => syncQualities(player)
        );

        if (cancelled) return;

        await player.load(proxyUrl);

        if (cancelled) return;

        const isLive =
          player.isLive();

        setIsLiveStream(isLive);

        // ================= LIVE CONFIG =================
        if (isLive) {
          player.configure({
            streaming: {
              bufferingGoal: 5,
              rebufferingGoal: 1,
              bufferBehind: 30,
              lowLatencyMode: true,
            },
          });
        } else {
          player.configure({
            streaming: {
              bufferingGoal: 60,
              rebufferingGoal: 2,
              bufferBehind: 60,
            },
          });
        }

        try {
          const range =
            player.seekRange();

          if (range) {
            setSeekStart(range.start);
          }
        } catch (e) {}

        syncQualities(player);

        setLoading(false);

        try {
          await video.play();
        } catch {}
      } catch (e: any) {
        if (cancelled) return;

        setError(
          e?.message ||
            "Unable to start video."
        );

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
    destroyPlayer,
    syncQualities,
  ]);

  // ==================================================
  // 🕒 MASTER LIVE TIME ENGINE
  // ==================================================
  useEffect(() => {
    const timer = setInterval(() => {
      const player = playerRef.current;
      const video = videoRef.current;

      if (!player || !video) return;

      try {
        const isLive =
          player.isLive();

        setIsLiveStream(isLive);

        const range =
          player.seekRange();

        if (!range) return;

        const start = Number(
          range.start
        );

        const end = Number(
          range.end
        );

        const current = Number(
          video.currentTime
        );

        if (
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          !Number.isFinite(current) ||
          end <= start
        ) {
          return;
        }

        // Current DVR window duration
        const duration =
          end - start;

        // Current position relative to DVR start
        const relativeCurrent =
          Math.max(
            0,
            Math.min(
              duration,
              current - start
            )
          );

        setSeekStart(start);
        setDisplayDuration(
          duration
        );

        // Don't overwrite slider position while dragging
        if (!isDragging) {
          setDisplayCurrent(
            relativeCurrent
          );
        }

        // ================= LIVE DELAY =================
        if (isLive) {
          const behind = Math.max(
            0,
            end - current
          );

          setLiveBehind(behind);

          // More than 15 sec behind = show Go Live
          setShowGoLive(
            behind > 15
          );

          // Stop forced 2x when close to live edge
          if (
            video.playbackRate > 1 &&
            !isHoldingRef.current &&
            behind <= 3
          ) {
            video.playbackRate = 1;
            setRate(1);
          }
        } else {
          setLiveBehind(0);
          setShowGoLive(false);
        }

        // ================= BUFFER =================
        const buffered =
          video.buffered;

        let maxBuffered = 0;

        for (
          let i = 0;
          i < buffered.length;
          i++
        ) {
          if (
            buffered.start(i) <=
              current &&
            current <=
              buffered.end(i)
          ) {
            maxBuffered =
              buffered.end(i);

            break;
          }
        }

        if (
          maxBuffered === 0 &&
          buffered.length > 0
        ) {
          maxBuffered =
            buffered.end(
              buffered.length - 1
            );
        }

        const uiBuffer = isLive
          ? Math.max(
              0,
              maxBuffered - start
            )
          : maxBuffered;

        setDisplayBuffered(
          uiBuffer
        );
      } catch (e) {}
    }, 250);

    return () =>
      clearInterval(timer);
  }, [isDragging]);

  // ================= PLAY / PAUSE EVENT =================
  useEffect(() => {
    const video =
      videoRef.current;

    if (!video) return;

    const onPlay = () =>
      setPlaying(true);

    const onPause = () =>
      setPlaying(false);

    video.addEventListener(
      "play",
      onPlay
    );

    video.addEventListener(
      "pause",
      onPause
    );

    return () => {
      video.removeEventListener(
        "play",
        onPlay
      );

      video.removeEventListener(
        "pause",
        onPause
      );
    };
  }, []);

  // ================= CONTROLS =================
  const handleMouseMove = () => {
    setShowControls(true);

    if (mouseTimerRef.current) {
      clearTimeout(
        mouseTimerRef.current
      );
    }

    mouseTimerRef.current =
      setTimeout(() => {
        setShowControls(false);
      }, 3000);
  };

  const togglePlay = () => {
    const video =
      videoRef.current;

    if (!video) return;

    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  // ==================================================
  // 🎯 PERFECT LIVE + VOD SEEK
  // ==================================================
  const seekSliderChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const video =
      videoRef.current;

    const player =
      playerRef.current;

    if (!video || !player) return;

    const val = Number(
      e.target.value
    );

    if (!Number.isFinite(val)) {
      return;
    }

    if (player.isLive()) {
      const range =
        player.seekRange();

      if (!range) return;

      const target =
        Math.max(
          range.start,
          Math.min(
            range.end,
            range.start + val
          )
        );

      setDisplayCurrent(
        target - range.start
      );

      video.currentTime =
        target;
    } else {
      const duration =
        Number(video.duration) ||
        0;

      const target =
        Math.max(
          0,
          Math.min(
            duration,
            val
          )
        );

      setDisplayCurrent(
        target
      );

      video.currentTime =
        target;
    }
  };

  // ================= TIMELINE SLIDE SEEK =================
  const seekToSlide = (
    timeInSec: number
  ) => {
    const video =
      videoRef.current;

    const player =
      playerRef.current;

    if (!video) return;

    let target =
      timeInSec;

    try {
      if (
        player?.isLive?.()
      ) {
        const range =
          player.seekRange();

        if (range) {
          if (
            timeInSec < 1000000
          ) {
            target =
              range.start +
              timeInSec;
          }

          target =
            Math.max(
              range.start,
              Math.min(
                range.end,
                target
              )
            );
        }
      } else if (
        timeInSec < 1000000 &&
        seekStart > 1000000
      ) {
        target =
          seekStart +
          timeInSec;
      }

      video.currentTime =
        target;

      video
        .play()
        .catch(() => {});
    } catch {}
  };

  // ================= SKIP =================
  const skip = (sec: number) => {
    const video =
      videoRef.current;

    const player =
      playerRef.current;

    if (!video) return;

    try {
      if (
        player?.isLive?.()
      ) {
        const range =
          player.seekRange();

        if (!range) return;

        const target =
          Math.max(
            range.start,
            Math.min(
              range.end,
              video.currentTime +
                sec
            )
          );

        video.currentTime =
          target;
      } else {
        const duration =
          Number(video.duration) ||
          0;

        video.currentTime =
          Math.max(
            0,
            Math.min(
              duration,
              video.currentTime +
                sec
            )
          );
      }
    } catch {}
  };

  // ================= JUMP TO LIVE =================
  const jumpToLive = () => {
    const player =
      playerRef.current;

    const video =
      videoRef.current;

    if (!player || !video) return;

    try {
      const range =
        player.seekRange();

      if (!range) return;

      // Exact live edge
      video.currentTime =
        range.end;

      setDisplayCurrent(
        Math.max(
          0,
          range.end -
            range.start
        )
      );

      setLiveBehind(0);
      setShowGoLive(false);

      setRate(1);
      video.playbackRate = 1;

      video
        .play()
        .catch(() => {});
    } catch {}
  };

  // ================= FULLSCREEN =================
  const fullscreen = () => {
    const el =
      document.getElementById(
        "player-wrapper"
      );

    if (!document.fullscreenElement) {
      el
        ?.requestFullscreen()
        .catch(() => {});
    } else {
      document
        .exitFullscreen()
        .catch(() => {});
    }
  };

  // ================= VOLUME =================
  const changeVolume = (
    val: number
  ) => {
    setVolume(val);

    if (videoRef.current) {
      videoRef.current.volume =
        val;

      videoRef.current.muted =
        val === 0;
    }
  };

  // ================= LONG PRESS 2X =================
  const handlePointerDown = (
    e: React.PointerEvent
  ) => {
    if (
      e.pointerType === "mouse" &&
      e.button !== 0
    ) {
      return;
    }

    holdTimerRef.current =
      setTimeout(() => {
        isHoldingRef.current = true;

        if (videoRef.current) {
          prevRateRef.current =
            rate;

          videoRef.current.playbackRate =
            2;

          setRate(2);
        }

        setShowHoldIndicator(
          true
        );
      }, 300);
  };

  const handlePointerUp = (
    e: React.PointerEvent
  ) => {
    if (
      e.pointerType === "mouse" &&
      e.button !== 0
    ) {
      return;
    }

    if (holdTimerRef.current) {
      clearTimeout(
        holdTimerRef.current
      );
    }

    if (isHoldingRef.current) {
      if (videoRef.current) {
        videoRef.current.playbackRate =
          prevRateRef.current;

        setRate(
          prevRateRef.current
        );
      }

      setShowHoldIndicator(
        false
      );

      isHoldingRef.current =
        false;
    } else {
      togglePlay();
    }
  };

  // ================= QUALITY =================
  const applyQuality = (
    val: string
  ) => {
    const player =
      playerRef.current;

    if (!player) return;

    setQuality(val);

    if (val === "auto") {
      player.configure({
        abr: {
          enabled: true,
        },
      });

      return;
    }

    const tracks = (
      player.getVariantTracks?.() ||
      []
    ).filter(
      (t: any) =>
        Number(t?.height) ===
        Number(val)
    );

    if (tracks.length) {
      tracks.sort(
        (a: any, b: any) =>
          Number(b.bandwidth) -
          Number(a.bandwidth)
      );

      player.configure({
        abr: {
          enabled: false,
        },
      });

      player.selectVariantTrack(
        tracks[0],
        true
      );

      syncQualities(player);
    }
  };

  // ================= SPEED =================
  const applySpeed = (
    val: number
  ) => {
    setRate(val);

    if (videoRef.current) {
      videoRef.current.playbackRate =
        val;
    }
  };

  const cycleSpeed = (
    e: React.MouseEvent
  ) => {
    e.stopPropagation();

    const speeds = [
      1,
      1.25,
      1.5,
      2,
    ];

    const nextIdx =
      (speeds.indexOf(rate) + 1) %
      speeds.length;

    applySpeed(
      speeds[nextIdx]
    );
  };

  // ================= CHAT SEND =================
  const handleSendChat = (
    e: React.FormEvent
  ) => {
    e.preventDefault();

    if (!chatInput.trim()) {
      return;
    }

    setChatMessages((prev) => [
      ...prev,
      {
        id:
          "l_" +
          Date.now(),
        user: "PW Max",
        text: chatInput,
        time: "now",
        badge1: 10,
        isLocal: true,
      },
    ]);

    setChatInput("");
  };

  return (
    <main
      className="watch-page"
      onMouseMove={
        handleMouseMove
      }
      onMouseLeave={() =>
        setShowControls(false)
      }
      onTouchStart={
        handleMouseMove
      }
    >
      <div
        id="player-wrapper"
        className={`player-wrapper ${
          activePanel !== "none"
            ? "panel-open"
            : ""
        }`}
      >
        {/* ================= VIDEO AREA ================= */}
        <div
          className="video-area"
          onPointerDown={
            handlePointerDown
          }
          onPointerUp={
            handlePointerUp
          }
          onPointerLeave={
            handlePointerUp
          }
          onPointerCancel={
            handlePointerUp
          }
        >
          <video
            ref={videoRef}
            className="video-element"
            playsInline
          />

          {(loading ||
            isBuffering) && (
            <div className="spinner-overlay">
              <div className="goal-goal-spinner" />
            </div>
          )}

          {error && (
            <div className="spinner-overlay error">
              <p>
                ⚠️ {error}
              </p>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  window.location.reload();
                }}
              >
                Retry
              </button>
            </div>
          )}

          {showHoldIndicator && (
            <div className="hold-indicator">
              Speeding up 2x ⏩
            </div>
          )}

          {/* ================= CONTROLS ================= */}
          <div
            className={`controls-overlay ${
              showControls || !playing
                ? "visible"
                : "hidden"
            }`}
            onPointerDown={(e) =>
              e.stopPropagation()
            }
            onPointerUp={(e) =>
              e.stopPropagation()
            }
            onClick={(e) =>
              e.stopPropagation()
            }
          >
            <div className="top-bar">
              <button
                className="back-btn"
                onClick={() =>
                  router.back()
                }
              >
                <svg viewBox="0 0 24 24">
                  <path
                    fill="currentColor"
                    d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"
                  />
                </svg>
              </button>

              <button
                className="ctrl-btn dot-menu"
                onClick={
                  fetchAttachments
                }
                style={{
                  color:
                    activePanel ===
                    "attachments"
                      ? "#7a63ff"
                      : "white",
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="28"
                  height="28"
                >
                  <path
                    fill="currentColor"
                    d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"
                  />
                </svg>
              </button>
            </div>

            <div className="bottom-bar">
              <div className="time-row-above">
                <span className="time-display">
                  {formatTime(
                    displayCurrent
                  )}{" "}
                  /{" "}
                  {formatTime(
                    displayDuration
                  )}
                </span>

                <button
                  className="speed-pill"
                  onClick={cycleSpeed}
                >
                  {rate}x
                </button>

                {/* LIVE DELAY */}
                {isLiveStream &&
                  showGoLive && (
                    <span className="live-delay">
                      -{formatTime(
                        liveBehind
                      )}
                    </span>
                  )}
              </div>

              <div
                className="progress-container"
                onMouseDown={() =>
                  setIsDragging(true)
                }
                onMouseUp={() =>
                  setIsDragging(false)
                }
                onMouseLeave={() =>
                  setIsDragging(false)
                }
                onTouchStart={() =>
                  setIsDragging(true)
                }
                onTouchEnd={() =>
                  setIsDragging(false)
                }
              >
                <div className="progress-bg"></div>

                <div
                  className="progress-buffer"
                  style={{
                    width: `${bufferPercent}%`,
                  }}
                ></div>

                <div
                  className="progress-fill"
                  style={{
                    width: `${progressPercent}%`,
                  }}
                ></div>

                <input
                  className="progress-slider"
                  type="range"
                  min={0}
                  max={
                    displayDuration ||
                    0
                  }
                  step="0.1"
                  value={Math.min(
                    displayCurrent,
                    displayDuration ||
                      0
                  )}
                  onChange={
                    seekSliderChange
                  }
                  disabled={
                    displayDuration <= 0
                  }
                  aria-label="Video progress"
                />
              </div>

              <div className="control-row">
                <div className="left-controls">
                  {/* PLAY */}
                  <button
                    className="ctrl-btn"
                    onClick={
                      togglePlay
                    }
                  >
                    {playing ? (
                      <svg viewBox="0 0 24 24">
                        <path
                          fill="currentColor"
                          d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"
                        />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24">
                        <path
                          fill="currentColor"
                          d="M8 5v14l11-7z"
                        />
                      </svg>
                    )}
                  </button>

                  {/* -10 */}
                  <button
                    className="ctrl-btn skip"
                    onClick={() =>
                      skip(-10)
                    }
                  >
                    <svg viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8zm-1.1 11h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82a1.36 1.36 0 0 1-.34.53c-.15.14-.34.24-.56.31a2.15 2.15 0 0 1-.78.11c-.32 0-.6-.04-.84-.11a1.5 1.5 0 0 1-.61-.34 1.34 1.34 0 0 1-.36-.57c-.08-.25-.12-.55-.12-.9V13.8c0-.33.04-.61.12-.85a1.41 1.41 0 0 1 .36-.56c.15-.14.34-.24.57-.31a2.16 2.16 0 0 1 .82-.1c.32 0 .6.03.82.1.23.07.41.17.56.31.15.14.26.33.34.55.08.23.11.51.11.83v1.46c0 .32-.03.6-.1.82a1.36 1.36 0 0 1-.34.53c-.15.14-.34.24-.56.31a2.15 2.15 0 0 1-.78.11c-.32 0-.6-.04-.84-.11a1.5 1.5 0 0 1-.61-.34 1.34 1.34 0 0 1-.36-.57c-.08-.25-.12-.55-.12-.9V13.8c0-.33.04-.61.12-.85a1.41 1.41 0 0 1 .36-.56c.15-.14.34-.24.57-.31a2.16 2.16 0 0 1 .82-.1c.32 0 .6.03.82.1.23.07.41.17.56.31.15.14.26.33.34.55.08.23.11.51.11.83v1.46z"
                        />
                      </svg>
                    )}
                  </button>

                  {/* +10 */}
                  <button
                    className="ctrl-btn skip"
                    onClick={() =>
                      skip(10)
                    }
                  >
                    <svg viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M4 13c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8v1.5c3.58 0 6.5 2.92 6.5 6.5S15.58 18 12 18s-6.5-2.92-6.5-6.5S8.42 5 12 5v3l5-5-5-5v3C6.48 1 2 5.48 2 11h2zm6.9 3h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82a1.36 1.36 0 0 1-.34.53c-.15.14-.34.24-.56.31a2.15 2.15 0 0 1-.78.11c-.32 0-.6-.04-.84-.11a1.5 1.5 0 0 1-.61-.34 1.34 1.34 0 0 1-.36-.57c-.08-.25-.12-.55-.12-.9V13.8c0-.33.04-.61.12-.85a1.41 1.41 0 0 1 .36-.56c.15-.14.34-.24.57-.31a2.16 2.16 0 0 1 .82-.1c.32 0 .6.03.82.1.23.07.41.17.56.31.15.14.26.33.34.55.08.23.11.51.11.83v1.46c0 .32-.03.6-.1.82a1.36 1.36 0 0 1-.34.53c-.15.14-.34.24-.56.31a2.15 2.15 0 0 1-.78.11c-.32 0-.6-.04-.84-.11a1.5 1.5 0 0 1-.61-.34 1.34 1.34 0 0 1-.36-.57c-.08-.25-.12-.55-.12-.9V13.8c0-.33.04-.61.12-.85a1.41 1.41 0 0 1 .36-.56c.15-.14.34-.24.57-.31a2.16 2.16 0 0 1 .82-.1c.32 0 .6.03.82.1.23.07.41.17.56.31.15.14.26.33.34.55.08.23.11.51.11.83v1.46z"
                      />
                    </svg>
                  </button>

                  {/* VOLUME */}
                  <div className="volume-group">
                    <button
                      className="ctrl-btn"
                      onClick={() =>
                        changeVolume(
                          volume > 0
                            ? 0
                            : 1
                        )
                      }
                    >
                      {volume > 0 ? (
                        <svg viewBox="0 0 24 24">
                          <path
                            fill="currentColor"
                            d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"
                          />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24">
                          <path
                            fill="currentColor"
                            d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.05-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73 12 10.73 4.27 3zM12 4L9.91 6.09 12 8.18V4z"
                          />
                        </svg>
                      )}
                    </button>

                    <input
                      type="range"
                      className="vol-slider"
                      min={0}
                      max={1}
                      step={0.05}
                      value={volume}
                      onChange={(e) =>
                        changeVolume(
                          Number(
                            e.target.value
                          )
                        )
                      }
                    />
                  </div>

                  {/* LIVE BUTTON */}
                  {isLiveStream && (
                    <button
                      className="go-live-badge"
                      onClick={
                        jumpToLive
                      }
                      style={{
                        background:
                          showGoLive
                            ? "#555"
                            : "#7a63ff",
                      }}
                    >
                      {showGoLive
                        ? `Go Live • -${formatTime(
                            liveBehind
                          )}`
                        : "• LIVE"}
                    </button>
                  )}
                </div>

                <div className="right-controls">
                  {/* CHAT */}
                  <button
                    className="ctrl-btn"
                    onClick={() =>
                      setActivePanel(
                        activePanel ===
                          "chat"
                          ? "none"
                          : "chat"
                      )
                    }
                    style={{
                      color:
                        activePanel ===
                        "chat"
                          ? "#7a63ff"
                          : "white",
                    }}
                  >
                    <svg viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M21 6h-2v9H6v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zm-4 6V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z"
                      />
                    </svg>
                  </button>

                  {/* TIMELINE */}
                  <button
                    className="ctrl-btn"
                    onClick={() =>
                      setActivePanel(
                        activePanel ===
                          "timeline"
                          ? "none"
                          : "timeline"
                      )
                    }
                    style={{
                      color:
                        activePanel ===
                        "timeline"
                          ? "#7a63ff"
                          : "white",
                    }}
                  >
                    <svg viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"
                      />
                    </svg>
                  </button>

                  {/* SETTINGS */}
                  <button
                    className="ctrl-btn"
                    onClick={() =>
                      setShowSettings(
                        !showSettings
                      )
                    }
                  >
                    <svg viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94c0-0.32-0.02-0.64-0.06-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l-2.39,0.96c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.73,8.87C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12s0.02,0.64,0.06,0.94l-2.03,1.58c-0.18,0.14-0.23,0.41-0.12,0.61l1.92,3.32c0.12,0.22,0.37,0.3,0.59,0.22l2.39-0.96c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54c0.05,0.24,0.24,0.41,0.48,0.41h3.84c0.24,0,0.43-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94l2.39,0.96c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32c0.12-0.22,0.07-0.49-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6S10.02,8.4,12,8.4s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z"
                      />
                    </svg>
                  </button>

                  {/* FULLSCREEN */}
                  <button
                    className="ctrl-btn"
                    onClick={
                      fullscreen
                    }
                  >
                    <svg viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            {/* ================= SETTINGS ================= */}
            {showSettings && (
              <div
                className="settings-menu"
                onPointerDown={(e) =>
                  e.stopPropagation()
                }
              >
                {!showSpeedMenu &&
                !showQualityMenu ? (
                  <>
                    <button
                      onClick={() =>
                        setShowQualityMenu(
                          true
                        )
                      }
                    >
                      Quality
                      <span>
                        {quality === "auto"
                          ? "Auto"
                          : `${quality}p`}{" "}
                        ❯
                      </span>
                    </button>

                    <button
                      onClick={() =>
                        setShowSpeedMenu(
                          true
                        )
                      }
                    >
                      Speed
                      <span>
                        {rate}x ❯
                      </span>
                    </button>
                  </>
                ) : showSpeedMenu ? (
                  <>
                    <button
                      className="back-item"
                      onClick={() =>
                        setShowSpeedMenu(
                          false
                        )
                      }
                    >
                      ❮ Back
                    </button>

                    {[
                      0.5,
                      0.75,
                      1,
                      1.25,
                      1.5,
                      2,
                      2.5,
                      3,
                    ].map((s) => (
                      <button
                        key={s}
                        className={
                          rate === s
                            ? "active"
                            : ""
                        }
                        onClick={() => {
                          applySpeed(s);
                          setShowSettings(
                            false
                          );
                          setShowSpeedMenu(
                            false
                          );
                        }}
                      >
                        {s}x
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    <button
                      className="back-item"
                      onClick={() =>
                        setShowQualityMenu(
                          false
                        )
                      }
                    >
                      ❮ Back
                    </button>

                    <button
                      className={
                        quality === "auto"
                          ? "active"
                          : ""
                      }
                      onClick={() => {
                        applyQuality(
                          "auto"
                        );
                        setShowSettings(
                          false
                        );
                        setShowQualityMenu(
                          false
                        );
                      }}
                    >
                      Auto
                    </button>

                    {qualities.map(
                      (q) => (
                        <button
                          key={q.height}
                          className={
                            quality ===
                            String(
                              q.height
                            )
                              ? "active"
                              : ""
                          }
                          onClick={() => {
                            applyQuality(
                              String(
                                q.height
                              )
                            );

                            setShowSettings(
                              false
                            );

                            setShowQualityMenu(
                              false
                            );
                          }}
                        >
                          {q.label}
                        </button>
                      )
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ================= SIDE PANEL ================= */}
        {activePanel !== "none" && (
          <div className="side-panel">
            {/* ================= CHAT ================= */}
            {activePanel === "chat" && (
              <>
                <div className="panel-head">
                  <span>
                    {isLiveStream
                      ? "Live Chat"
                      : "Comments"}
                  </span>

                  <div className="panel-actions">
                    <svg
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      onClick={() =>
                        setActivePanel(
                          "none"
                        )
                      }
                    >
                      <path
                        fill="currentColor"
                        d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
                      />
                    </svg>
                  </div>
                </div>

                <div className="panel-body chat-body">
                  {isChatOff ? (
                    <div className="chat-off-msg">
                      Chat is currently
                      off 🔕
                    </div>
                  ) : (
                    chatMessages.map(
                      (msg) => (
                        <div
                          key={msg.id}
                          className="chat-msg"
                        >
                          <div className="chat-meta">
                            <div className="avatar">
                              👤
                            </div>

                            <span className="user">
                              {
                                msg.user
                              }
                            </span>

                            {msg.badge1 !==
                              undefined && (
                              <span className="badge badge-purple">
                                {
                                  msg.badge1
                                }
                              </span>
                            )}

                            <span className="time">
                              •{" "}
                              {
                                msg.time
                              }
                            </span>
                          </div>

                          <div className="text">
                            {
                              msg.text
                            }
                          </div>
                        </div>
                      )
                    )
                  )}

                  <div
                    ref={
                      chatEndRef
                    }
                  />
                </div>

                <div className="panel-foot chat-foot">
                  <form
                    onSubmit={
                      handleSendChat
                    }
                    className="chat-input-box"
                  >
                    <input
                      type="text"
                      placeholder={
                        isChatOff
                          ? "Chat is disabled"
                          : "Add a comment"
                      }
                      value={
                        chatInput
                      }
                      onChange={(e) =>
                        setChatInput(
                          e.target
                            .value
                        )
                      }
                      disabled={
                        isChatOff
                      }
                    />

                    <button
                      type="submit"
                      disabled={
                        isChatOff
                      }
                    >
                      ➤
                    </button>

                    <button
                      type="button"
                      className="reaction-btn"
                      onClick={() => {}}
                    >
                      ❤️
                    </button>
                  </form>
                </div>
              </>
            )}

            {/* ================= TIMELINE ================= */}
            {activePanel ===
              "timeline" && (
              <>
                <div className="panel-head">
                  <span>
                    Timeline
                  </span>

                  <div className="panel-actions">
                    <svg
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      onClick={() =>
                        setActivePanel(
                          "none"
                        )
                      }
                    >
                      <path
                        fill="currentColor"
                        d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
                      />
                    </svg>
                  </div>
                </div>

                <div className="panel-body timeline-body">
                  {slides.length ===
                  0 ? (
                    <p
                      style={{
                        padding:
                          "20px",
                        color:
                          "#666",
                        textAlign:
                          "center",
                      }}
                    >
                      No slides
                      available
                      yet.
                    </p>
                  ) : (
                    slides.map(
                      (slide) => (
                        <div
                          id={`slide-${slide.id}`}
                          key={
                            slide.id
                          }
                          className={`slide-card ${
                            activeSlideId ===
                            slide.id
                              ? "active-slide"
                              : ""
                          }`}
                          onClick={() =>
                            seekToSlide(
                              slide.time
                            )
                          }
                        >
                          <img
                            src={
                              slide.url
                            }
                            alt={
                              slide.label
                            }
                            className="slide-img"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />

                          <div
                            className={`slide-badge ${
                              activeSlideId ===
                              slide.id
                                ? "active-badge"
                                : ""
                            }`}
                          >
                            {
                              slide.label
                            }
                          </div>
                        </div>
                      )
                    )
                  )}
                </div>
              </>
            )}

            {/* ================= ATTACHMENTS ================= */}
            {activePanel ===
              "attachments" && (
              <>
                <div className="panel-head">
                  <span>
                    Attachments
                  </span>

                  <div className="panel-actions">
                    <svg
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      onClick={() =>
                        setActivePanel(
                          "none"
                        )
                      }
                    >
                      <path
                        fill="currentColor"
                        d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
                      />
                    </svg>
                  </div>
                </div>

                <div className="panel-body attachments-body">
                  {loadingAttachments ? (
                    <div className="spinner-center">
                      <div
                        className="goal-goal-spinner"
                        style={{
                          width:
                            "30px",
                          height:
                            "30px",
                          borderWidth:
                            "3px",
                        }}
                      />
                    </div>
                  ) : attachments.length ===
                    0 ? (
                    <p
                      style={{
                        padding:
                          "20px",
                        color:
                          "#666",
                        textAlign:
                          "center",
                      }}
                    >
                      No attachments
                      found.
                    </p>
                  ) : (
                    attachments.map(
                      (att) => (
                        <a
                          key={
                            att.id
                          }
                          href={
                            att.url
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="attachment-card"
                        >
                          <div className="att-icon">
                            📄
                          </div>

                          <div className="att-info">
                            <div className="att-title">
                              {
                                att.title
                              }
                            </div>

                            <div className="att-kind">
                              {att.kind
                                .replace(
                                  "_",
                                  " "
                                )
                                .toUpperCase()}
                            </div>
                          </div>
                        </a>
                      )
                    )
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* ================= STYLES ================= */}
      <style jsx>{`
        :global(html),
        :global(body) {
          margin: 0;
          width: 100%;
          height: 100%;
          background: #000;
          overflow: hidden;
          font-family: -apple-system,
            BlinkMacSystemFont,
            "Segoe UI",
            Roboto,
            Helvetica,
            Arial,
            sans-serif;
        }

        :global(*) {
          box-sizing: border-box;
        }

        /* ================= PAGE ================= */
        .watch-page {
          width: 100vw;
          height: 100vh;
          height: 100dvh;
          min-height: 100dvh;
          display: flex;
          flex-direction: column;
          background: #000;
          color: white;
          overflow: hidden;
        }

        .player-wrapper {
          display: flex;
          width: 100%;
          height: 100%;
          min-height: 0;
          transition: all 0.3s ease;
          overflow: hidden;
        }

        .player-wrapper.panel-open
          .video-area {
          width: 70%;
        }

        .player-wrapper.panel-open
          .side-panel {
          width: 30%;
          display: flex;
          flex-direction: column;
        }

        /* ================= VIDEO ================= */
        .video-area {
          position: relative;
          width: 100%;
          height: 100%;
          min-height: 0;
          background: #000;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: default;
          overflow: hidden;
        }

        .video-element {
          width: 100%;
          height: 100%;
          max-width: 100%;
          max-height: 100%;
          object-fit: contain;
          display: block;
          background: #000;
        }

        /* ================= LOADING ================= */
        .spinner-overlay {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          background: rgba(
            0,
            0,
            0,
            0.4
          );
          z-index: 10;
          pointer-events: none;
        }

        .spinner-center {
          display: flex;
          justify-content: center;
          padding: 30px;
        }

        .goal-goal-spinner {
          width: 45px;
          height: 45px;
          border-radius: 50%;
          border: 4px solid
            rgba(
              255,
              255,
              255,
              0.2
            );
          border-top-color: #7a63ff;
          animation: spin 1s
            infinite linear;
        }

        @keyframes spin {
          100% {
            transform: rotate(
              360deg
            );
          }
        }

        .error {
          pointer-events: auto;
          background: rgba(
            0,
            0,
            0,
            0.8
          );
        }

        .error button {
          margin-top: 15px;
          padding: 8px 24px;
          border-radius: 4px;
          border: none;
          background: white;
          color: black;
          font-weight: bold;
          cursor: pointer;
        }

        .hold-indicator {
          position: absolute;
          top: 20px;
          left: 50%;
          transform: translateX(
            -50%
          );
          background: rgba(
            0,
            0,
            0,
            0.6
          );
          padding: 6px 16px;
          border-radius: 20px;
          font-size: 14px;
          font-weight: bold;
          z-index: 15;
          pointer-events: none;
        }

        /* ================= CONTROLS ================= */
        .controls-overlay {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          transition: opacity
            0.3s;
          background: linear-gradient(
            rgba(0, 0, 0, 0.6) 0%,
            transparent 20%,
            transparent 75%,
            rgba(0, 0, 0, 0.8) 100%
          );
          z-index: 20;
        }

        .controls-overlay.hidden {
          opacity: 0;
          pointer-events: none;
        }

        .controls-overlay.visible {
          opacity: 1;
          pointer-events: auto;
        }

        .top-bar {
          padding: 20px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .back-btn {
          background: transparent;
          border: none;
          color: white;
          width: 40px;
          height: 40px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .back-btn:hover {
          background: rgba(
            255,
            255,
            255,
            0.2
          );
          border-radius: 50%;
        }

        .dot-menu {
          cursor: pointer;
          background: transparent;
          border: none;
          padding: 5px;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: transform
            0.1s;
        }

        .dot-menu:hover {
          transform: scale(
            1.1
          );
        }

        .bottom-bar {
          padding: 0 20px 20px 20px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .time-row-above {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: -5px;
          padding-left: 5px;
          min-height: 18px;
        }

        .time-display {
          font-size: 13px;
          font-weight: 500;
          font-family: monospace;
        }

        .speed-pill {
          background: rgba(
            255,
            255,
            255,
            0.2
          );
          border: none;
          color: white;
          padding: 2px 8px;
          border-radius: 12px;
          font-size: 11px;
          font-weight: bold;
          cursor: pointer;
          transition: background
            0.2s;
        }

        .speed-pill:hover {
          background: rgba(
            255,
            255,
            255,
            0.3
          );
        }

        .live-delay {
          font-size: 11px;
          color: #ff7373;
          font-family: monospace;
          font-weight: 700;
        }

        /* ================= PROGRESS ================= */
        .progress-container {
          position: relative;
          width: 100%;
          height: 18px;
          display: flex;
          align-items: center;
          cursor: pointer;
          touch-action: none;
        }

        .progress-bg {
          position: absolute;
          left: 0;
          right: 0;
          height: 4px;
          background: rgba(
            255,
            255,
            255,
            0.3
          );
          border-radius: 2px;
          pointer-events: none;
        }

        .progress-buffer {
          position: absolute;
          left: 0;
          height: 4px;
          background: rgba(
            255,
            255,
            255,
            0.6
          );
          border-radius: 2px;
          pointer-events: none;
          transition: width
            0.1s linear;
        }

        .progress-fill {
          position: absolute;
          left: 0;
          height: 4px;
          background: #7a63ff;
          border-radius: 2px;
          pointer-events: none;
          transition: width
            0.1s linear;
        }

        .progress-slider {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          margin: 0;
          opacity: 0;
          cursor: pointer;
          -webkit-appearance: none;
          appearance: none;
        }

        .progress-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #7a63ff;
          cursor: pointer;
        }

        .progress-slider::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #7a63ff;
          border: none;
          cursor: pointer;
        }

        /* ================= CONTROL ROW ================= */
        .control-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .left-controls,
        .right-controls {
          display: flex;
          align-items: center;
          gap: 15px;
        }

        .ctrl-btn {
          background: transparent;
          border: none;
          color: white;
          width: 32px;
          height: 32px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: color 0.2s;
          flex-shrink: 0;
        }

        .ctrl-btn:hover {
          transform: scale(
            1.1
          );
        }

        .ctrl-btn svg {
          width: 24px;
          height: 24px;
        }

        /* ================= VOLUME ================= */
        .volume-group {
          display: flex;
          align-items: center;
          gap: 5px;
        }

        .vol-slider {
          width: 60px;
          height: 4px;
          accent-color: #7a63ff;
          cursor: pointer;
          opacity: 0;
          transition: opacity
            0.2s;
        }

        .volume-group:hover
          .vol-slider {
          opacity: 1;
        }

        /* ================= LIVE ================= */
        .go-live-badge {
          border: none;
          padding: 4px 8px;
          border-radius: 4px;
          font-size: 12px;
          font-weight: bold;
          cursor: pointer;
          color: white;
          transition: background
            0.2s;
          white-space: nowrap;
        }

        /* ================= SETTINGS ================= */
        .settings-menu {
          position: absolute;
          bottom: 70px;
          right: 20px;
          background: rgba(
            28,
            28,
            28,
            0.95
          );
          border-radius: 8px;
          padding: 8px 0;
          min-width: 180px;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          backdrop-filter: blur(
            10px
          );
        }

        .settings-menu button {
          background: transparent;
          border: none;
          color: white;
          padding: 10px 16px;
          text-align: left;
          cursor: pointer;
          font-size: 14px;
          display: flex;
          justify-content: space-between;
        }

        .settings-menu button:hover {
          background: rgba(
            255,
            255,
            255,
            0.1
          );
        }

        .settings-menu
          button.active {
          color: #7a63ff;
          font-weight: bold;
        }

        .settings-menu
          button
          span {
          color: #aaa;
        }

        .settings-menu
          .back-item {
          border-bottom: 1px
            solid
            rgba(
              255,
              255,
              255,
              0.1
            );
          margin-bottom: 5px;
          color: #ccc;
        }

        /* ================= SIDE PANEL ================= */
        .side-panel {
          display: flex;
          flex-direction: column;
          background: #fff;
          color: #000;
          height: 100%;
          min-height: 0;
          z-index: 30;
          border-left: 1px solid
            #eee;
        }

        .panel-head {
          padding: 15px 20px;
          border-bottom: 1px
            solid #eef0f3;
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-weight: 700;
          font-size: 16px;
          background: #fff;
          flex-shrink: 0;
        }

        .panel-actions {
          display: flex;
          gap: 15px;
          color: #555;
          cursor: pointer;
        }

        .panel-body {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          background: #fdfdfd;
          position: relative;
        }

        /* ================= CHAT ================= */
        .chat-body {
          padding: 0 20px;
        }

        .chat-off-msg {
          text-align: center;
          color: #888;
          font-weight: bold;
          padding: 20px;
          margin-top: 50%;
          font-size: 14px;
          background: #f4f5f8;
          border-radius: 8px;
        }

        .chat-msg {
          display: flex;
          flex-direction: column;
          padding: 12px 0;
          border-bottom: 1px
            solid #f5f5f5;
        }

        .chat-meta {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
        }

        .chat-meta .avatar {
          width: 24px;
          height: 24px;
          background: #eee;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 12px;
          flex-shrink: 0;
        }

        .chat-meta .user {
          font-weight: 600;
          color: #333;
        }

        .chat-meta .time {
          color: #999;
        }

        .chat-meta .badge {
          padding: 2px 6px;
          border-radius: 12px;
          color: white;
          font-size: 10px;
          font-weight: bold;
        }

        .badge-purple {
          background: #7a63ff;
        }

        .chat-msg .text {
          font-size: 14px;
          color: #222;
          margin-top: 6px;
          padding-left: 32px;
          word-break: break-word;
        }

        .chat-foot {
          padding: 15px 20px;
          background: #fff;
          border-top: 1px solid
            #eee;
          flex-shrink: 0;
        }

        .chat-input-box {
          display: flex;
          align-items: center;
          background: #f4f5f8;
          border-radius: 24px;
          padding: 4px 16px;
          gap: 8px;
        }

        .chat-input-box input {
          flex: 1;
          border: none;
          background: transparent;
          padding: 10px 0;
          outline: none;
          font-size: 14px;
          color: #333;
          min-width: 0;
        }

        .chat-input-box
          input:disabled {
          cursor: not-allowed;
        }

        .chat-input-box button {
          background: none;
          border: none;
          color: #7a63ff;
          font-weight: bold;
          cursor: pointer;
          font-size: 18px;
        }

        .chat-input-box
          button:disabled {
          color: #aaa;
          cursor: not-allowed;
        }

        .reaction-btn {
          font-size: 20px !important;
          margin-left: 5px;
          transition: transform
            0.2s;
          background: transparent;
          border: none;
          cursor: pointer;
        }

        .reaction-btn:hover {
          transform: scale(
            1.2
          );
        }

        /* ================= TIMELINE ================= */
        .timeline-body {
          padding: 15px;
          display: flex;
          flex-direction: column;
          gap: 15px;
          background: #f4f5f8;
        }

        .slide-card {
          position: relative;
          background: #000;
          border-radius: 8px;
          overflow: hidden;
          border: 1px solid #ddd;
          cursor: pointer;
          transition: all
            0.2s;
          box-shadow: 0 2px 4px
            rgba(
              0,
              0,
              0,
              0.05
            );
          width: 100%;
          aspect-ratio: 16/9;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .slide-card:hover {
          transform: scale(
            1.02
          );
          border-color: #7a63ff;
        }

        .active-slide {
          border: 2px solid #7a63ff;
          box-shadow: 0 0 15px
            rgba(
              122,
              99,
              255,
              0.6
            );
          transform: scale(
            1.02
          );
        }

        .active-badge {
          background: #5c4cdb !important;
          box-shadow: 0 -2px 10px
            rgba(
              0,
              0,
              0,
              0.2
            );
        }

        .slide-img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }

        .slide-badge {
          position: absolute;
          bottom: 0;
          left: 0;
          background: #7a63ff;
          color: white;
          padding: 4px 10px;
          font-size: 11px;
          font-weight: bold;
          border-top-right-radius: 8px;
          z-index: 2;
          transition: background
            0.3s;
        }

        /* ================= ATTACHMENTS ================= */
        .attachments-body {
          padding: 10px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .attachment-card {
          display: flex;
          align-items: center;
          gap: 15px;
          padding: 15px;
          background: #fff;
          border: 1px solid #eee;
          border-radius: 8px;
          text-decoration: none;
          color: #333;
          transition: background
            0.2s;
        }

        .attachment-card:hover {
          background: #f9f9f9;
        }

        .att-icon {
          font-size: 24px;
          flex-shrink: 0;
        }

        .att-info {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
        }

        .att-title {
          font-weight: 600;
          font-size: 14px;
          line-height: 1.3;
          word-break: break-word;
        }

        .att-kind {
          font-size: 11px;
          color: #888;
          font-weight: bold;
        }

        /* ================= MOBILE ================= */
        @media (max-width: 900px) {
          .watch-page {
            width: 100vw;
            height: 100vh;
            height: 100dvh;
            min-height: 100dvh;
            overflow: hidden;
          }

          .player-wrapper {
            width: 100%;
            height: 100%;
            min-height: 0;
            flex-direction: column;
            overflow: hidden;
          }

          /* ================= NO PANEL ================= */
          .player-wrapper:not(
              .panel-open
            )
            .video-area {
            width: 100%;
            height: 100%;
            min-height: 0;
            max-height: none;
            flex: 1 1 auto;

            display: flex;
            align-items: center;
            justify-content: center;

            overflow: hidden;
            background: #000;
          }

          .player-wrapper:not(
              .panel-open
            )
            .video-element {
            width: 100%;
            height: 100%;
            max-width: 100%;
            max-height: 100%;
            object-fit: contain;
          }

          /* ================= PANEL OPEN ================= */
          .player-wrapper.panel-open
            .video-area {
            width: 100%;
            height: auto;
            max-height: 42dvh;
            aspect-ratio: 16 / 9;
            flex: 0 0 auto;

            align-items: center;
            justify-content: center;

            background: #000;
            overflow: hidden;
          }

          .player-wrapper.panel-open
            .video-element {
            width: 100%;
            height: 100%;
            max-width: 100%;
            max-height: 100%;
            object-fit: contain;
          }

          /* ================= MOBILE PANEL ================= */
          .player-wrapper.panel-open
            .side-panel {
            width: 100%;
            height: auto;
            min-height: 0;
            flex: 1 1 auto;

            display: flex;
            flex-direction: column;

            border-left: none;
            border-top: 1px solid
              #eee;

            overflow: hidden;
          }

          .panel-body {
            min-height: 0;
            overflow-y: auto;
            -webkit-overflow-scrolling: touch;
          }

          .vol-slider {
            display: none;
          }

          .bottom-bar {
            padding-left: 12px;
            padding-right: 12px;
            padding-bottom: calc(
              12px +
                env(
                  safe-area-inset-bottom
                )
            );
          }

          .top-bar {
            padding: 12px;
          }

          .left-controls,
          .right-controls {
            gap: 8px;
          }

          .ctrl-btn {
            width: 34px;
            height: 34px;
          }

          .ctrl-btn svg {
            width: 22px;
            height: 22px;
          }

          .go-live-badge {
            font-size: 11px;
            padding: 4px 7px;
          }

          .time-display {
            font-size: 12px;
          }

          .progress-container {
            height: 20px;
          }

          .settings-menu {
            right: 12px;
            bottom: 74px;
            min-width: 165px;
          }

          .chat-body {
            padding: 0 15px;
          }

          .chat-foot {
            padding: 12px 15px;
          }

          .timeline-body {
            padding: 10px;
            gap: 10px;
          }

          .attachments-body {
            padding: 10px;
          }
        }

        /* ================= SHORT MOBILE HEIGHT ================= */
        @media (
          max-width: 900px
        ) and (max-height: 500px) {
          .top-bar {
            padding: 8px 12px;
          }

          .bottom-bar {
            padding-bottom: 8px;
            gap: 6px;
          }

          .player-wrapper.panel-open
            .video-area {
            max-height: 55dvh;
          }

          .time-row-above {
            margin-bottom: -3px;
          }
        }
      `}</style>
    </main>
  );
}

export default function WatchPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            background: "#000",
            height: "100vh",
            width: "100vw",
          }}
        />
      }
    >
      <WatchVideoInner />
    </Suspense>
  );
}
