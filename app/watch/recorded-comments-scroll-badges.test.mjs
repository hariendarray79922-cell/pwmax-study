import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");

test("recorded comments never inherit stale live auto-scroll",()=>{
  assert.match(watch,/const chatLiveMode = playbackKind !== "recorded" &&/);
  assert.match(watch,/if \(activePanel !== 'chat' \|\| !chatLiveMode\) return/);
  assert.match(watch,/container\.scrollTop = 0/);
  assert.match(watch,/!chatLoading && recordedChatLoadedRef\.current && chatMessages\.length > 0/);
  assert.match(watch,/overflow-anchor: none/);
});

test("both screenshot medals show their numeric value INSIDE icons, with provider fallbacks",()=>{
  assert.match(watch,/className="pw-badge-emblem pw-badge-emblem-level"\>\s*\{chatProfiles\[msg\.userId \|\| ""\]\?\.level \?\? msg\.badge1\}/);
  assert.match(watch,/className="pw-badge-emblem pw-badge-emblem-top"\>\s*\{chatProfiles\[msg\.userId \|\| ""\]\?\.top3 \?\? msg\.badge2\}/);
  assert.doesNotMatch(watch,/aria-hidden="true">★<\/span>/);
  assert.match(watch,/\.pw-badge-emblem-level::before \{ background:linear-gradient/);
  assert.match(watch,/\.pw-badge-emblem-top::before \{ background:linear-gradient/);
});

test("Load More cursor, post-render reveal and 7-day-fresh comments remain intact",()=>{
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.match(watch,/recordedRevealIdRef\.current = fresh\[0\]\.id/);
  assert.match(watch,/useLayoutEffect\(\(\) => \{/);
  assert.match(watch,/className="load-more-comments"/);
  assert.match(watch,/fetch\("\/api\/lecture-aux\?" \+ qs\.toString\(\), \{/);
});
