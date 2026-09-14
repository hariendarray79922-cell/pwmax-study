from pathlib import Path

# Watch: keep one long-lived timer per video. Playback/buffering changes use refs,
# so pausing does not tear down the effect and accidentally flush XP repeatedly.
p=Path('app/watch/page.tsx')
s=p.read_text()
old='''  const [xpTotal, setXpTotal] = useState(0);
  const [xpPending, setXpPending] = useState(0);
  const xpActiveSecondsRef = useRef(0);
  const xpQueuedSinceFlushRef = useRef(0);
  const [showControls, setShowControls] = useState(true);'''
new='''  const [xpTotal, setXpTotal] = useState(0);
  const [xpPending, setXpPending] = useState(0);
  const xpActiveSecondsRef = useRef(0);
  const xpQueuedSinceFlushRef = useRef(0);
  const xpPlayingRef = useRef(false);
  const xpBufferingRef = useRef(false);
  const xpDurationRef = useRef(0);
  const [showControls, setShowControls] = useState(true);'''
assert old in s
s=s.replace(old,new,1)

anchor='''  const chatLiveMode =
    isLiveStream ||
    (playbackKind === 'live' && (loading || !playerRef.current));'''
ref_effect='''

  useEffect(() => {
    xpPlayingRef.current = playing;
    xpBufferingRef.current = isBuffering;
    xpDurationRef.current = displayDuration;
  }, [playing, isBuffering, displayDuration]);'''
assert anchor in s
s=s.replace(anchor,anchor+ref_effect,1)
s=s.replace('if (!playing || isBuffering || document.visibilityState !== "visible") return;', 'if (!xpPlayingRef.current || xpBufferingRef.current || document.visibilityState !== "visible") return;',1)
s=s.replace('const maxMinutes = displayDuration > 0 ? Math.max(1, Math.ceil(displayDuration / 60)) : 480;', 'const duration = xpDurationRef.current;\n        const maxMinutes = duration > 0 ? Math.max(1, Math.ceil(duration / 60)) : 480;',1)
old_leave='''    const flushOnLeave = () => {
      if (xpActiveSecondsRef.current >= 45) {
        xpActiveSecondsRef.current = 0;
        const maxMinutes = displayDuration > 0 ? Math.max(1, Math.ceil(displayDuration / 60)) : 480;
        queueWatchMinute(contentId, maxMinutes);
      }
      void flushXpQueue({ keepalive: true });
    };'''
new_leave='''    const flushOnLeave = () => {
      // Only completed active minutes earn XP. Partial seconds are never rounded up.
      void flushXpQueue({ keepalive: true });
    };'''
assert old_leave in s
s=s.replace(old_leave,new_leave,1)
s=s.replace('  }, [params.videoId, params.childId, isYoutubeVideo, playing, isBuffering, displayDuration]);', '  }, [params.videoId, params.childId, isYoutubeVideo]);',1)
p.write_text(s)

# Batch search: wait for the single cached catalog, then filter locally.
p=Path('app/study/batches/page.tsx')
s=p.read_text()
needle='''    if (!liveSearchReadyRef.current) {
      liveSearchReadyRef.current = true;
      return;
    }

    const query = queryInput.trim();'''
replacement='''    if (!liveSearchReadyRef.current) {
      liveSearchReadyRef.current = true;
      return;
    }

    // Never turn a keystroke into an API request. The first catalog fetch keeps
    // running; as soon as it is cached this effect re-runs and filters locally.
    if (!readBatchClientCache(1, "")?.items?.length) return;

    const query = queryInput.trim();'''
assert needle in s
s=s.replace(needle,replacement,1)
s=s.replace('  }, [appliedQuery, loadBatches, queryInput]);', '  }, [appliedQuery, loadBatches, queryInput, batches.length]);',1)
p.write_text(s)
print('final safety patch applied')
