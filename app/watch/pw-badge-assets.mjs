// Official PW-hosted level/leaderboard artwork supplied for PW Max.
// No student identity is inferred: each row selects an image strictly by
// the verified level/rank already present in the original provider payload.
const levelBadgeImages = Object.freeze([
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/4185e7fe-a684-4d06-baa6-d39035c09de7.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/d8a6c7e9-16df-46b9-a5a3-e11d04fa6a88.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/9fd00bbc-1d8c-4a18-84c0-c259e5f07d84.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/0c83e118-e958-4cde-ae44-07fabd9cfc29.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/263b555d-9a2b-44e1-9ce6-9286c87467e4.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/a250be38-2304-4f15-a541-44955fd0d91c.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/d60bf09d-1bdd-40f3-9901-f1f3ae03f1c2.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/09162fe4-8823-4410-9b5c-e4299c9b38cf.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/aedf6815-1764-49c0-9369-23b978da4be5.png",
  "https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/691e3eb4-5519-4d1a-ade3-eaf6a4196421.png"
]);
const rankBadgeImages = Object.freeze([
  "https://pw-learn-to-earn-mfe.pw.live/static/image/Rank1.503fb370.png",
  "https://pw-learn-to-earn-mfe.pw.live/static/image/Rank2.71ae8f3a.png",
  "https://pw-learn-to-earn-mfe.pw.live/static/image/Rank3.284eb362.png"
]);

function safeWholeNumber(value) {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value.trim())) {
    const num = Number(value.trim());
    return Number.isSafeInteger(num) ? num : null;
  }
  return null;
}

export function pwLevelBadgeUrl(level) {
  const n = safeWholeNumber(level);
  return n !== null && n >= 1 && n <= levelBadgeImages.length
    ? levelBadgeImages[n - 1] : "";
}

export function pwLeaderboardRankBadgeUrl(rank) {
  const n = safeWholeNumber(rank);
  return n !== null && n >= 1 && n <= rankBadgeImages.length
    ? rankBadgeImages[n - 1] : "";
}
