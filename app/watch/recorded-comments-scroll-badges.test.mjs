import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("recorded comments never inherit stale live auto-scroll",()=>{
  assert.ok(watch.includes('const chatLiveMode = playbackKind === "live" ||'));
  assert.ok(watch.includes('(playbackKind !== "recorded" && isLiveStream)'));
  assert.match(watch,/if \(activePanel !== 'chat' \|\| !chatLiveMode\) return/);
  assert.match(watch,/container\.scrollTop = container\.scrollHeight/);
  assert.match(watch,/!chatLoading && recordedChatLoadedRef\.current && chatMessages\.length > 0/);
  assert.match(watch,/overflow-anchor: none/);
});

test("both screenshot medals show their numeric value INSIDE icons, with provider fallbacks",()=>{
  assert.match(watch,/className="pw-badge-emblem pw-badge-emblem-streak"\>\s*\{chatProfiles\[msg\.userId \|\| ""\]\?\.streak \?\? msg\.badge1\}/);
  assert.match(watch,/className="pw-badge-emblem pw-badge-emblem-level"\>\s*\{chatProfiles\[msg\.userId \|\| ""\]\?\.level \?\? msg\.badge2\}/);
  assert.match(watch,/Current Streak: /);
  assert.match(watch,/PW Level \/ Rank: /);
  assert.doesNotMatch(watch,/Top 3 finishes: \$\{chatProfiles\[msg\.userId/);
  assert.doesNotMatch(watch,/aria-hidden="true">★<\/span>/);
  assert.match(watch,/\.pw-badge-emblem-streak::before \{/);
  assert.match(watch,/\.pw-badge-emblem-level::before \{/);
});

test("Load More cursor, post-render reveal and 7-day-fresh comments remain intact",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.doesNotMatch(watch,/recordedRevealIdRef/);
  assert.match(watch,/useLayoutEffect\(\(\) => \{/);
  assert.match(watch,/className="load-more-comments"/);
  assert.match(watch,/fetch\("\/api\/lecture-aux\?" \+ qs\.toString\(\), \{/);
});
