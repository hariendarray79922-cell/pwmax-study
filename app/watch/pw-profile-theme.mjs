// Screenshot-matched PW student-card palette.
// Provider gamification profiles contain level/top3/streak/xp but no theme ID.
// Keep the visual theme deterministic from verified numbers, with sensible
// lower-tier defaults. The higher-XP Level 9 gold variant is a screenshot-based
// approximation, not a claimed private PW color-selection algorithm.
export function pwProfileTheme(profile) {
  if (!profile || typeof profile !== "object") return "neutral";
  const level = Number(profile.level);
  const xp = Number(profile.xp);
  if (!Number.isSafeInteger(level) || level < 1) return "neutral";
  if (level >= 10 || (level >= 9 && Number.isFinite(xp) && xp >= 150000))
    return "gold";
  if (level >= 9) return "blue";
  if (level >= 7) return "green";
  if (level >= 5) return "bronze";
  return "neutral";
}
