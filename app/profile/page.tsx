"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { fetchBatchLeaderboard, fetchXpProfile, logoutAndClearPwmax, readXpSnapshot, subscribeXp, type XpSnapshot } from "../../lib/pwmax-xp";

type Leader = { rank: number; name: string; xp: number; you?: boolean };

export default function ProfilePage() {
  const [stats, setStats] = useState<XpSnapshot>(() => ({ total: 0, name: "PW MAX User", at: 0, streakDays: 0, todayMinutes: 0, dailyGoal: 10, level: 1, levelMax: 10, levelProgress: 0, levelTarget: 500 }));
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const [yourRank, setYourRank] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    setStats(readXpSnapshot());
    const stop = subscribeXp((next) => active && setStats(next));
    void Promise.all([fetchXpProfile(), fetchBatchLeaderboard()]).then(([profile, board]) => {
      if (!active) return;
      if (profile?.snapshot) setStats(profile.snapshot);
      setLeaders(Array.isArray(board?.leaders) ? board.leaders : []);
      setYourRank(Number.isFinite(Number(board?.yourRank)) ? Number(board.yourRank) : null);
      setLoading(false);
    });
    return () => { active = false; stop(); };
  }, []);

  const initials = useMemo(() => stats.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "PW", [stats.name]);
  const todayPercent = Math.min(100, Math.round((stats.todayMinutes / Math.max(1, stats.dailyGoal)) * 100));
  const levelPercent = stats.level >= stats.levelMax ? 100 : Math.min(100, Math.round((stats.levelProgress / Math.max(1, stats.levelTarget)) * 100));

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logoutAndClearPwmax();
  }

  return (
    <main className="profile-page">
      <style>{`
        *{box-sizing:border-box}.profile-page{min-height:100dvh;background:#f4f7fb;color:#111827;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:22px}.shell{max-width:980px;margin:0 auto}.top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}.back{color:#374151;text-decoration:none;font-weight:850;font-size:14px}.brand{font-weight:950}.grid{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(310px,.9fr);gap:18px}.card{background:#fff;border:1px solid #e5e7eb;border-radius:22px;padding:24px;box-shadow:0 14px 44px rgba(15,23,42,.065)}.identity{display:flex;align-items:center;gap:15px}.avatar{width:68px;height:68px;border-radius:22px;display:grid;place-items:center;background:linear-gradient(135deg,#6558e8,#8b7cf6);color:#fff;font-size:23px;font-weight:950;box-shadow:0 10px 25px rgba(101,88,232,.24)}h1{font-size:23px;margin:0 0 4px}.muted{font-size:13px;color:#64748b}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:22px 0}.stat{padding:15px;border-radius:16px;background:#f8fafc;border:1px solid #e7edf5}.stat small{display:block;color:#64748b;font-size:10px;font-weight:900;letter-spacing:.6px}.stat b{display:block;margin-top:5px;font-size:21px}.stat.fire{background:#fff7ed;border-color:#fed7aa}.stat.fire b{color:#c2410c}.stat.level{background:#f5f3ff;border-color:#ddd6fe}.stat.level b{color:#5b21b6}.goal{padding:17px;border-radius:17px;background:#fffaf0;border:1px solid #fde68a}.goal-head,.level-head{display:flex;justify-content:space-between;gap:12px;font-size:13px;font-weight:850}.bar{height:9px;margin-top:11px;border-radius:999px;background:#f1f5f9;overflow:hidden}.bar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#fb923c,#f97316)}.level-bar i{background:linear-gradient(90deg,#7c3aed,#6558e8)}.level-box{margin-top:12px;padding:17px;border-radius:17px;background:#f8f7ff;border:1px solid #e9e5ff}.actions{display:flex;gap:10px;margin-top:18px}.btn{height:46px;padding:0 18px;border-radius:12px;border:1px solid #dbe3ee;font-weight:900;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;cursor:pointer}.btn.primary{background:#6558e8;color:#fff;border-color:#6558e8;flex:1}.btn.danger{background:#fff;color:#b91c1c}.board-title{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:14px}.board-title h2{font-size:18px;margin:0}.rank{font-size:12px;font-weight:850;color:#6558e8}.leaders{display:grid;gap:7px}.leader{display:grid;grid-template-columns:36px 1fr auto;align-items:center;gap:9px;min-height:44px;padding:7px 10px;border-radius:12px;background:#f8fafc;border:1px solid #edf1f7}.leader.you{background:#f3f0ff;border-color:#c4b5fd}.place{width:28px;height:28px;border-radius:9px;display:grid;place-items:center;background:#fff;font-size:12px;font-weight:950}.leader-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:780}.leader-xp{font-size:12px;font-weight:900;color:#475569}.empty{padding:42px 12px;text-align:center;color:#64748b;font-size:13px}.note{margin:15px 0 0;color:#64748b;font-size:12px;line-height:1.6}@media(max-width:760px){.profile-page{padding:14px}.grid{grid-template-columns:1fr}.card{padding:19px}.stats{grid-template-columns:repeat(3,1fr)}.stat{padding:12px}.stat b{font-size:18px}.actions{flex-wrap:wrap}.btn.danger{width:100%}}
      `}</style>
      <div className="shell">
        <header className="top"><Link href="/study" className="back">← Study</Link><span className="brand">PW MAX</span></header>
        <div className="grid">
          <section className="card">
            <div className="identity"><div className="avatar">{initials}</div><div><h1>{stats.name}</h1><div className="muted">Your learning profile is saved securely</div></div></div>
            <div className="stats">
              <div className="stat"><small>TOTAL XP</small><b>{stats.total.toLocaleString()}</b></div>
              <div className="stat fire"><small>STREAK</small><b>🔥 {stats.streakDays}</b></div>
              <div className="stat level"><small>LEVEL</small><b>{stats.level}/{stats.levelMax}</b></div>
            </div>
            <div className="goal"><div className="goal-head"><span>Today&apos;s watch goal</span><span>{stats.todayMinutes}/{stats.dailyGoal} min</span></div><div className="bar"><i style={{ width: `${todayPercent}%` }} /></div><p className="note">{stats.todayMinutes >= stats.dailyGoal ? "Great! Today's streak is secured." : `${Math.max(0, stats.dailyGoal - stats.todayMinutes)} active minutes more to extend your streak.`}</p></div>
            <div className="level-box"><div className="level-head"><span>Level {stats.level}</span><span>{stats.level >= stats.levelMax ? "MAX" : `${stats.levelProgress}/${stats.levelTarget} XP`}</span></div><div className="bar level-bar"><i style={{ width: `${levelPercent}%` }} /></div></div>
            <p className="note">Recorded classes earn 2 XP per active minute. Correct Test/DPP answers earn XP once per attempt rule. Resume, XP and streak survive logout.</p>
            <div className="actions"><Link href="/study" className="btn primary">Continue studying</Link><button className="btn danger" disabled={loggingOut} onClick={logout}>{loggingOut ? "Logging out…" : "Logout"}</button></div>
          </section>
          <aside className="card">
            <div className="board-title"><div><h2>Batch leaderboard</h2><div className="muted">Top 30 students</div></div>{yourRank ? <span className="rank">Your rank #{yourRank}</span> : null}</div>
            <div className="leaders">
              {leaders.map((row) => <div className={`leader${row.you ? " you" : ""}`} key={`${row.rank}-${row.name}`}><span className="place">{row.rank <= 3 ? ["🥇","🥈","🥉"][row.rank - 1] : row.rank}</span><span className="leader-name">{row.name}{row.you ? " (You)" : ""}</span><span className="leader-xp">{row.xp.toLocaleString()} XP</span></div>)}
              {!leaders.length ? <div className="empty">{loading ? "Loading leaderboard…" : "Start studying to enter this batch's leaderboard."}</div> : null}
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
