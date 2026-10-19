import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const watch=readFileSync(new URL("./page.tsx",import.meta.url),"utf8");
const icons=readFileSync(new URL("./PwWatchControlIcon.tsx",import.meta.url),"utf8");

test("the three PW original icon URLs are exact and include a local SVG fallback",()=>{
  for(const name of ["polls","settings","threeDots"])
    assert.match(icons,new RegExp(name+': "https:\\/\\/www\\.pw\\.live\\/watch\\/'+name+'\\.svg"'));
  assert.match(icons,/onError=\{e => \{ e\.currentTarget\.style\.display = "none"; \}\}/);
  assert.match(icons,/name === "polls"/);
  assert.match(icons,/name === "settings"/);
  assert.match(icons,/<img src=\{PW_WATCH_ICON_URLS\[name\]\}/);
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
  assert.match(watch,/const top = chatLiveMode \? body\.scrollHeight : 0/);
  assert.match(watch,/chatStickToBottomRef\.current = chatLiveMode/);
  assert.match(watch,/if \(chatLiveMode && isLiveStream && !isYoutubeVideo\)/);
  assert.match(watch,/qs\.set\("lastSeenId",originalCursor\)/);
  assert.doesNotMatch(watch,/recordedRevealIdRef/);
});
test("live message jump scrolls only chat panel and does not move mobile page",()=>{
  const start=watch.indexOf("  const scrollChatToNewest = (smooth = false) => {");
  const end=watch.indexOf("  const fetchAttachments = async () => {",start);
  assert.ok(start>-1&&end>start);
  const part=watch.slice(start,end);
  assert.match(part,/body\.scrollTo\(\{top,behavior:"smooth"\}\)/);
  assert.match(part,/body\.scrollTop = top/);
  assert.doesNotMatch(part,/scrollIntoView\(/);
  assert.match(watch,/if \(body\) body\.scrollTop = body\.scrollHeight/);
  assert.match(watch,/\.pw-chat-live-action\.is-live/);
});
