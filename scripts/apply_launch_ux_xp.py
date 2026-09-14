from pathlib import Path
import re

# ---------- Study dashboard ----------
p=Path('app/study/page.tsx')
s=p.read_text()
imp='import { readXpSnapshot, syncXpSnapshot, subscribeXp } from "../../lib/pwmax-xp";\n'
anchor='import { useRouter } from "next/navigation";\n'
if imp not in s:
    assert anchor in s
    s=s.replace(anchor, anchor+imp, 1)

launch_ui=r'''
const LAUNCH_UI_CSS = `
.pw-xp-pill{height:34px;display:inline-flex;align-items:center;gap:6px;padding:0 10px;border-radius:11px;border:1px solid #fde68a;background:linear-gradient(135deg,#fff9df,#fff1b8);color:#92400e;text-decoration:none;font-size:11px;font-weight:900;white-space:nowrap;box-shadow:0 3px 10px rgba(146,64,14,.08)}
.pw-xp-pill svg{width:16px;height:16px;color:#d97706}.pw-xp-pill b{font-size:13px;color:#78350f}.pw-profile-static{text-decoration:none!important;color:inherit}
.study-offerings{margin:18px 0 22px}.study-offerings-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:11px}.study-offerings-head h3{margin:0;font-size:16px;font-weight:900}.study-offerings-head span{font-size:11px;color:var(--muted)}
.study-offerings-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px}.study-offer{min-height:76px;border:1px solid var(--border);border-radius:13px;background:var(--panel);color:var(--text);display:flex;align-items:center;gap:12px;padding:12px;text-decoration:none;text-align:left;cursor:pointer;box-shadow:0 4px 16px rgba(15,23,42,.04);transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease}.study-offer:hover{transform:translateY(-1px);box-shadow:0 8px 22px rgba(15,23,42,.08);border-color:#c7d2fe}.study-offer-icon{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;flex:0 0 auto}.study-offer-icon svg{width:23px;height:23px}.study-offer-copy{min-width:0;display:grid;gap:3px}.study-offer-copy b{font-size:12.5px;font-weight:900}.study-offer-copy small{font-size:9.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.offer-purple{background:#ede9fe;color:#6d28d9}.offer-blue{background:#dbeafe;color:#2563eb}.offer-cyan{background:#cffafe;color:#0891b2}.offer-green{background:#dcfce7;color:#15803d}.offer-amber{background:#fef3c7;color:#d97706}.offer-rose{background:#ffe4e6;color:#e11d48}
.study-announcement-overlay{justify-content:flex-end!important;padding:0!important}.study-announcement-drawer{height:100dvh!important;max-height:none!important;width:min(430px,94vw)!important;border-radius:20px 0 0 20px!important;box-shadow:-24px 0 60px rgba(15,23,42,.22)!important}.study-announcement-head{padding:18px 18px 15px!important;background:linear-gradient(135deg,#f8fafc,#eef2ff)!important}.study-announcement-card{border-radius:13px!important;box-shadow:0 4px 14px rgba(15,23,42,.05)!important}.study-announcement-button{border-radius:11px!important}
html[data-pw-theme="dark"] .pw-xp-pill{background:#2b2412;border-color:#5b4611;color:#fde68a}html[data-pw-theme="dark"] .pw-xp-pill b{color:#fef3c7}
@media(max-width:760px){.study-offerings-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.pw-xp-pill span{display:none}.pw-xp-pill{padding:0 8px}}
@media(max-width:430px){.study-offer{min-height:70px;padding:10px;gap:9px}.study-offer-icon{width:38px;height:38px}.study-offer-copy b{font-size:11.5px}.study-offer-copy small{font-size:9px}}
`;

function StudyOfferingIcon({ type }: { type: "classes" | "tests" | "batches" | "my" | "bell" | "series" }) {
  const common = { viewBox:"0 0 24 24", fill:"none", stroke:"currentColor", strokeWidth:1.9, strokeLinecap:"round" as const, strokeLinejoin:"round" as const, "aria-hidden":true };
  if(type==="classes") return <svg {...common}><rect x="3" y="4" width="18" height="13" rx="2"/><path d="m10 9 5 3-5 3z"/><path d="M8 21h8M12 17v4"/></svg>;
  if(type==="tests") return <svg {...common}><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5h6M8 9l1.5 1.5L12 8M14 9h2M8 15l1.5 1.5L12 14M14 15h2"/></svg>;
  if(type==="batches") return <svg {...common}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/></svg>;
  if(type==="my") return <svg {...common}><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="m8 15 2 2 5-5"/></svg>;
  if(type==="bell") return <svg {...common}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>;
  return <svg {...common}><path d="M4 19V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14"/><path d="M8 8h8M8 12h8M8 16h5"/><path d="M2 19h20"/></svg>;
}
'''
if 'const LAUNCH_UI_CSS' not in s:
    assert 'function Shell({ children }' in s
    s=s.replace('function Shell({ children }', launch_ui+'\nfunction Shell({ children }', 1)

# XP state and subscription in shell.
state_anchor='  const [profileName, setProfileName] = useState("PW MAX User");\n'
state_new=state_anchor+'  const [xpTotal, setXpTotal] = useState(0);\n'
assert state_anchor in s
s=s.replace(state_anchor,state_new,1)
sub_effect=r'''
  useEffect(() => {
    const cached = readXpSnapshot();
    setXpTotal(cached.total);
    return subscribeXp((snapshot) => setXpTotal(snapshot.total));
  }, []);
'''
s=s.replace(state_new, state_new+sub_effect, 1)

# Sync XP returned by /api/profile without another profile request.
needle='''        if (!nextName) return;
        setProfileName(nextName);
        try {
          localStorage.setItem(PROFILE_NAME_CACHE_KEY, nextName);
          localStorage.setItem(PROFILE_NAME_CACHE_AT_KEY, String(Date.now()));
        } catch {}'''
replacement='''        const nextXp = Number(data?.profile?.xp ?? data?.data?.profile?.xp ?? 0);
        if (Number.isFinite(nextXp) && nextXp >= 0) {
          const snap = syncXpSnapshot(nextXp, nextName || cachedName || "PW MAX User");
          setXpTotal(snap.total);
        }
        if (!nextName) return;
        setProfileName(nextName);
        try {
          localStorage.setItem(PROFILE_NAME_CACHE_KEY, nextName);
          localStorage.setItem(PROFILE_NAME_CACHE_AT_KEY, String(Date.now()));
        } catch {}'''
assert needle in s
s=s.replace(needle,replacement,1)

# Add launch CSS after existing CSS.
assert '<style>{CSS}</style>' in s
s=s.replace('<style>{CSS}</style>', '<style>{CSS}</style>\n      <style>{LAUNCH_UI_CSS}</style>', 1)

# Make XP/profile header interactive.
old_profile='''            <div className="pw-profile-static" aria-label="PW MAX profile">
              <span className="pw-greeting">
                <span className="pw-greeting-prefix">Welcome back, </span>
                {profileName}
              </span>
              <span className="pw-avatar-static" aria-hidden="true">
                {profileName
                  .split(/\\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase())
                  .join("") || "PW"}
              </span>
            </div>'''
new_profile='''            <Link href="/profile" className="pw-xp-pill" aria-label={`${xpTotal} XP`} title="Your XP">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4.5 13H11l-1 9L19.5 11H13V2Z"/></svg>
              <b>{xpTotal.toLocaleString()}</b><span>XP</span>
            </Link>
            <Link href="/profile" className="pw-profile-static" aria-label="Open PW MAX profile">
              <span className="pw-greeting">
                <span className="pw-greeting-prefix">Welcome back, </span>
                {profileName}
              </span>
              <span className="pw-avatar-static" aria-hidden="true">
                {profileName
                  .split(/\\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase())
                  .join("") || "PW"}
              </span>
            </Link>'''
assert old_profile in s
s=s.replace(old_profile,new_profile,1)

# 30-minute browser announcement cache to avoid repeat API requests.
cache_helpers=r'''
const STUDY_ANNOUNCEMENT_CACHE_TTL_MS = 30 * 60 * 1000;
function studyAnnouncementCacheKey(batchId: string) { return `pwmax:study:announcements:v1:${batchId}`; }
function readStudyAnnouncementCache(batchId: string): any[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(studyAnnouncementCacheKey(batchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items) || Date.now() - Number(parsed.at || 0) >= STUDY_ANNOUNCEMENT_CACHE_TTL_MS) {
      localStorage.removeItem(studyAnnouncementCacheKey(batchId)); return null;
    }
    return parsed.items;
  } catch { return null; }
}
function writeStudyAnnouncementCache(batchId: string, items: any[]) {
  try { localStorage.setItem(studyAnnouncementCacheKey(batchId), JSON.stringify({ at: Date.now(), items })); } catch {}
}
'''
const_anchor='const PROFILE_NAME_CACHE_AT_KEY = "pwmax:study:profile-name-saved-at:v1";\n'
assert const_anchor in s
s=s.replace(const_anchor,const_anchor+cache_helpers,1)

announce_new=r'''  async function openStudyAnnouncements() {
    const batch = selectedBatch || batches[0];
    const batchId = scheduleId(batch);
    if (!batchId) { showToast("Select a batch first."); return; }
    const cached = readStudyAnnouncementCache(batchId);
    if (cached) {
      setAnnouncementPanel({ open: true, loading: false, items: cached, error: cached.length ? "" : "No announcements yet." });
      return;
    }
    setAnnouncementPanel({ open: true, loading: true, items: [], error: "" });
    try {
      const url = `${PUBLIC_SCHEDULE_API_BASE}/api/batch-announcements?batchId=${encodeURIComponent(batchId)}&page=1&limit=30`;
      const response = await fetch(url, { method: "GET", credentials: "omit", cache: "default", headers: { accept: "application/json" } });
      const payload = await response.json().catch(() => null);
      const items = response.ok ? normalizeStudyAnnouncements(payload) : [];
      if (response.ok) writeStudyAnnouncementCache(batchId, items);
      setAnnouncementPanel({ open: true, loading: false, items, error: items.length ? "" : safeString(payload?.message || payload?.error) || "No announcements yet." });
    } catch {
      setAnnouncementPanel({ open: true, loading: false, items: [], error: "Announcements could not be loaded." });
    }
  }
'''
s,n=re.subn(r'  async function openStudyAnnouncements\(\) \{.*?\n  \}\n\n  function openDatePicker', announce_new+'\n  function openDatePicker', s, count=1, flags=re.S)
assert n==1,n

# Batch offerings inspired by the compact PW-style card layout, with original SVGs.
offers='''              </div>

              <section className="study-offerings" aria-label="Batch offerings">
                <div className="study-offerings-head"><h3>Batch Offerings</h3><span>Quick access</span></div>
                <div className="study-offerings-grid">
                  <button type="button" className="study-offer" onClick={openAllBatchClasses}><span className="study-offer-icon offer-purple"><StudyOfferingIcon type="classes" /></span><span className="study-offer-copy"><b>All Classes</b><small>Lectures & schedule</small></span></button>
                  <button type="button" className="study-offer" onClick={() => { const batch=selectedBatch||batches[0]; const id=scheduleId(batch); if(id) router.push(`/study/batches/${encodeURIComponent(id)}?tab=tests`,{scroll:false}); else showToast("Select a batch first."); }}><span className="study-offer-icon offer-blue"><StudyOfferingIcon type="tests" /></span><span className="study-offer-copy"><b>All Tests</b><small>Tests & DPP practice</small></span></button>
                  <Link className="study-offer" href="/study/batches"><span className="study-offer-icon offer-cyan"><StudyOfferingIcon type="batches" /></span><span className="study-offer-copy"><b>Batches</b><small>Find your batch</small></span></Link>
                  <Link className="study-offer" href="/study/mybatches"><span className="study-offer-icon offer-green"><StudyOfferingIcon type="my" /></span><span className="study-offer-copy"><b>My Batches</b><small>Saved enrollments</small></span></Link>
                  <button type="button" className="study-offer" onClick={() => void openStudyAnnouncements()}><span className="study-offer-icon offer-amber"><StudyOfferingIcon type="bell" /></span><span className="study-offer-copy"><b>Announcements</b><small>30 min smart cache</small></span></button>
                  <Link className="study-offer" href="/study/test-series"><span className="study-offer-icon offer-rose"><StudyOfferingIcon type="series" /></span><span className="study-offer-copy"><b>Test Series</b><small>Practice & earn XP</small></span></Link>
                </div>
              </section>

              <h3 className="section-title">Weekly Schedule</h3>'''
needle='''              </div>

              <h3 className="section-title">Weekly Schedule</h3>'''
assert needle in s
s=s.replace(needle,offers,1)
p.write_text(s)

# ---------- Batch search: live search must never cancel/refetch catalog ----------
p=Path('app/study/batches/page.tsx')
s=p.read_text()
needle='''  }) => {
    batchControllerRef.current?.abort();
    const normalizedQuery = query.trim().replace(/\\s+/g, " ");'''
replacement='''  }) => {
    const normalizedQuery = query.trim().replace(/\\s+/g, " ");'''
assert needle in s
s=s.replace(needle,replacement,1)
needle='''    const controller = new AbortController();
    batchControllerRef.current = controller;'''
replacement='''    // Only the catalog refresh uses network. Live search below filters the saved catalog locally.
    batchControllerRef.current?.abort();
    const controller = new AbortController();
    batchControllerRef.current = controller;'''
assert needle in s
s=s.replace(needle,replacement,1)
s=s.replace('    }, 180);','    }, 320);',1)
p.write_text(s)

# ---------- Announcement polling on batch detail ----------
p=Path('app/study/batches/[batchId]/page.tsx')
s=p.read_text()
s,n=re.subn(r'const ANNOUNCEMENT_POLL_MS = 10 \* 60 \* 1000;', 'const ANNOUNCEMENT_POLL_MS = 30 * 60 * 1000;', s, count=1)
if n==0:
    # Already upgraded is fine.
    assert 'const ANNOUNCEMENT_POLL_MS = 30 * 60 * 1000;' in s
p.write_text(s)

# Subject announcement/feed cache follows the same 30-minute policy.
p=Path('app/study/batches/[batchId]/subjects/[subjectSlug]/page.tsx')
s=p.read_text()
s=s.replace('const NOTICE_CACHE_TTL = 10 * 60 * 1000;', 'const NOTICE_CACHE_TTL = 30 * 60 * 1000;', 1)
p.write_text(s)

# ---------- Watch XP ----------
p=Path('app/watch/page.tsx')
s=p.read_text()
imp='import { flushXpQueue, pendingWatchXp, queueWatchMinute, readXpSnapshot, subscribeXp } from "../../lib/pwmax-xp";\n'
anchor='import { useRouter, useSearchParams } from "next/navigation";\n'
if imp not in s:
    assert anchor in s
    s=s.replace(anchor,anchor+imp,1)
state_anchor='''  const [playing, setPlaying] = useState(false);
  const [showControls, setShowControls] = useState(true);'''
state_new='''  const [playing, setPlaying] = useState(false);
  const [xpTotal, setXpTotal] = useState(0);
  const [xpPending, setXpPending] = useState(0);
  const xpActiveSecondsRef = useRef(0);
  const xpQueuedSinceFlushRef = useRef(0);
  const [showControls, setShowControls] = useState(true);'''
assert state_anchor in s
s=s.replace(state_anchor,state_new,1)

xp_effect=r'''
  useEffect(() => {
    const contentId = params.videoId || params.childId;
    if (!contentId || isYoutubeVideo) return;
    const cached = readXpSnapshot();
    setXpTotal(cached.total);
    setXpPending(pendingWatchXp(contentId));
    const unsubscribe = subscribeXp((snapshot) => setXpTotal(snapshot.total));
    void flushXpQueue().then(() => setXpPending(pendingWatchXp(contentId)));

    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = Math.min(2.5, Math.max(0, (now - last) / 1000));
      last = now;
      if (!playing || isBuffering || document.visibilityState !== "visible") return;
      xpActiveSecondsRef.current += delta;
      while (xpActiveSecondsRef.current >= 60) {
        xpActiveSecondsRef.current -= 60;
        const maxMinutes = displayDuration > 0 ? Math.max(1, Math.ceil(displayDuration / 60)) : 480;
        queueWatchMinute(contentId, maxMinutes);
        xpQueuedSinceFlushRef.current += 1;
        setXpPending(pendingWatchXp(contentId));
        if (xpQueuedSinceFlushRef.current >= 30) {
          xpQueuedSinceFlushRef.current = 0;
          void flushXpQueue().then(() => setXpPending(pendingWatchXp(contentId)));
        }
      }
    }, 1000);

    const flushOnLeave = () => {
      if (xpActiveSecondsRef.current >= 45) {
        xpActiveSecondsRef.current = 0;
        const maxMinutes = displayDuration > 0 ? Math.max(1, Math.ceil(displayDuration / 60)) : 480;
        queueWatchMinute(contentId, maxMinutes);
      }
      void flushXpQueue({ keepalive: true });
    };
    window.addEventListener("pagehide", flushOnLeave);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", flushOnLeave);
      unsubscribe();
      flushOnLeave();
    };
  }, [params.videoId, params.childId, isYoutubeVideo, playing, isBuffering, displayDuration]);
'''
anchor='''  const chatLiveMode =
    isLiveStream ||
    (playbackKind === 'live' && (loading || !playerRef.current));'''
assert anchor in s
s=s.replace(anchor, anchor+'\n'+xp_effect,1)

top='''              <div style={{display:'flex', gap:'10px'}}>
                {!isLiveStream && !loading && !isYoutubeVideo && ('''
top_new='''              <div style={{display:'flex', gap:'10px', alignItems:'center'}}>
                <div title="PW MAX XP" style={{height:'34px',padding:'0 10px',borderRadius:'10px',display:'inline-flex',alignItems:'center',gap:'5px',background:'rgba(255,248,220,.96)',border:'1px solid rgba(245,190,70,.75)',color:'#92400e',fontSize:'11px',fontWeight:900,whiteSpace:'nowrap'}}>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 4.5 13H11l-1 9L19.5 11H13V2Z"/></svg>
                  {(xpTotal + xpPending).toLocaleString()} XP
                </div>
                {!isLiveStream && !loading && !isYoutubeVideo && ('''
assert top in s
s=s.replace(top,top_new,1)
p.write_text(s)

# ---------- Test/DPP XP ----------
p=Path('app/study/tests/[testId]/page.tsx')
s=p.read_text()
imp='import { awardAssessmentXp } from "../../../../lib/pwmax-xp";\n'
anchor='import { useParams, useRouter, useSearchParams } from "next/navigation";\n'
if imp not in s:
    assert anchor in s
    s=s.replace(anchor,anchor+imp,1)
needle='''    const exactResult = resultSummary(mergedQuestions, answers);

    setState((old) => ({'''
replacement='''    const exactResult = resultSummary(mergedQuestions, answers);

    if (verified) {
      const xpResults = mergedQuestions
        .filter((question) => Boolean(answers[question.id]) && question.correctOptionIds.length > 0)
        .map((question) => ({
          questionId: question.id,
          correct: question.correctOptionIds.includes(answers[question.id]),
        }));
      const xpAward = await awardAssessmentXp({
        contentType: isDpp ? "dpp" : "test",
        contentId: testId,
        results: xpResults,
      });
      if (xpAward.awarded > 0) message = `${message} +${xpAward.awarded} XP earned.`;
    }

    setState((old) => ({'''
assert needle in s
s=s.replace(needle,replacement,1)
p.write_text(s)

print('frontend launch UX/XP patch applied')
