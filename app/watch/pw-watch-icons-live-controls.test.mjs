import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const icons=readFileSync(new URL("./PwWatchControlIcon.tsx",import.meta.url),"utf8");

test("each control has ONE original PW SVG image and NO hand-drawn fallback",()=>{
  for(const name of ["polls","settings","threeDots"])
    assert.ok(icons.includes('https://www.pw.live/watch/'+name+'.svg'));
  assert.match(icons,/src=\{PW_WATCH_ICON_URLS\[name\]\}/);
  assert.match(icons,/className=\{"pw-original-watch-icon pw-original-watch-icon-" \+ name\}/);
  assert.doesNotMatch(icons,/<svg\b/);
  assert.doesNotMatch(icons,/<rect\b|<path\b|<circle\b/);
  assert.doesNotMatch(icons,/<span\b/);
  assert.doesNotMatch(watch,/\.pw-original-watch-icon\s*>\s*svg/);
  assert.match(watch,/\.pw-original-watch-icon \{[\s\S]*?object-fit:contain/);
});
test("video Watch uses matching PW icons but keeps original button handlers",()=>{
  assert.equal((watch.match(/<PwWatchControlIcon name="polls"\s*\/>/g)||[]).length,1);
  assert.equal((watch.match(/<PwWatchControlIcon name="settings"\s*\/>/g)||[]).length,2);
  assert.equal((watch.match(/<PwWatchControlIcon name="threeDots"\s*\/>/g)||[]).length,2);
  assert.match(watch,/onClick=\{fetchAttachments\}/);
  assert.match(watch,/onClick=\{\(\) => \{ setYoutubeSettingsOpen\(!youtubeSettingsOpen\)/);
  assert.match(watch,/onClick=\{\(\) => setShowSettings\(!showSettings\)\}/);
  assert.match(watch,/setActivePanel\(prev => prev === 'polls' \? 'none' : 'polls'\)/);
});
test("LIVE button in live chat triggers real video goLive and chat newest scroll",()=>{
  const start=watch.indexOf("  const goToCurrentChatOrLive = () => {");
  const end=watch.indexOf("  const fullscreen = async () => {",start);
  assert.ok(start>-1&&end>start);
  const handler=watch.slice(start,end);
  assert.match(handler,/if \(chatLiveMode && isLiveStream && !isYoutubeVideo\) jumpToLive\(\)/);
  assert.match(handler,/scrollToBottom\(\)/);
  assert.match(watch,/onClick=\{goToCurrentChatOrLive\}/);
  assert.match(watch,/aria-label=\{chatLiveMode \? "Go live: latest video and chat" : "Show latest recorded comments"\}/);
  assert.match(watch,/className="live-now-action"/);
  assert.match(watch,/aria-label="Go live and jump to newest live chat"/);
  assert.match(watch,/className="go-live-inline" onClick=\{jumpToLive\}/);
});
test("recorded Comments Latest button moves to top and never seeks video live",()=>{
  assert.match(watch,/\{chatLiveMode \? "LIVE" : "Latest"\}/);
  assert.match(watch,/const top = edge === "bottom" \? body\.scrollHeight : 0/);
  assert.match(watch,/const scrollToLatestRecorded = \(\) => \{/);
  assert.match(watch,/scrollChatToEdge\("top",true\)/);
  assert.match(watch,/chatStickToBottomRef\.current = chatLiveMode/);
  assert.match(watch,/if \(chatLiveMode && isLiveStream && !isYoutubeVideo\)/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.doesNotMatch(watch,/recordedRevealIdRef/);
});
test("live message jump scrolls only chat panel and does not move mobile page",()=>{
  const start=watch.indexOf('  const scrollChatToEdge = (edge: "top" | "bottom", smooth = false) => {');
  const end=watch.indexOf("  const fetchAttachments = async () => {",start);
  assert.ok(start>-1&&end>start);
  const part=watch.slice(start,end);
  assert.match(part,/body\.scrollTo\(\{top,behavior:"smooth"\}\)/);
  assert.match(part,/body\.scrollTop = top/);
  assert.doesNotMatch(part,/scrollIntoView\(/);
  assert.match(watch,/if \(body\) body\.scrollTop = body\.scrollHeight/);
  assert.match(watch,/\.pw-chat-live-action\.is-live/);
});
