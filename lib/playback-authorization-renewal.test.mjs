import test from "node:test";
import assert from "node:assert/strict";
import {
  resolverMediaUrl, mediaExpiryMs, msUntilRenewal, canAdoptRenewedMedia,
  rewriteMediaRequestForRenewal
} from "./playback-authorization-renewal.mjs";

const oldToken = "oldtoken_test";
const newToken = "freshToken_test";
const oldProxy = `https://proxy.pwmax.live/stream/${oldToken}/master.mpd`;
const newProxy = `https://proxy.pwmax.live/stream/${newToken}/master.mpd`;
const directory = "https://media.example.cloudfront.net/lecture-id/";
const oldDirect = directory + "master.m3u8?Signature=old&Key-Pair-Id=K&Policy=old-p";
const newDirect = directory + "master.m3u8?Signature=fresh&Key-Pair-Id=K&Policy=fresh-p";

test("starts renewal 10 seconds before valid ms or seconds expiry", () => {
  const now = 1795552082123;
  const expiry = now + 120_000;
  assert.equal(mediaExpiryMs({data:{signatureExpireAt: expiry}}), expiry);
  assert.equal(mediaExpiryMs({data:{signatureExpireAt: Math.floor(expiry / 1000)}}),
    Math.floor(expiry / 1000) * 1000);
  assert.equal(msUntilRenewal(expiry, now), 110_000);
  assert.equal(msUntilRenewal(expiry, now + 110_000), 0);
  assert.equal(msUntilRenewal(0, now), null);
});

test("fresh authorized proxy credential applies to next segments without changing media filename", () => {
  const now = 1795552082123;
  assert.equal(canAdoptRenewedMedia(oldProxy,newProxy,now+70_000,now+400_000,now),true);
  assert.equal(
    rewriteMediaRequestForRenewal(
      `https://proxy.pwmax.live/stream/${oldToken}/video/1080p/32.mp4?range=1-2`,
      oldProxy,newProxy
    ),`https://proxy.pwmax.live/stream/${newToken}/video/1080p/32.mp4?range=1-2`
  );
  assert.equal(rewriteMediaRequestForRenewal(oldProxy,oldProxy,newProxy),newProxy);
  assert.equal(
    rewriteMediaRequestForRenewal("https://another.example/segment.mp4",oldProxy,newProxy),
    "https://another.example/segment.mp4"
  );
});

test("fresh direct HLS credentials replace expired old params for media in same folder", () => {
  assert.equal(
    rewriteMediaRequestForRenewal(directory+"480p/10.mp4?Signature=old&Key-Pair-Id=K&Policy=old-p&start=4",
      oldDirect,newDirect),
    directory+"480p/10.mp4?start=4&Policy=fresh-p&Signature=fresh&Key-Pair-Id=K"
  );
  assert.equal(
    rewriteMediaRequestForRenewal(directory+"480p/chunk.mp4", oldDirect, newDirect),
    directory+"480p/chunk.mp4?Policy=fresh-p&Signature=fresh&Key-Pair-Id=K"
  );
  assert.equal(
    rewriteMediaRequestForRenewal("https://other.example.com/get-hls-key",oldDirect,newDirect),
    "https://other.example.com/get-hls-key"
  );
  assert.equal(
    rewriteMediaRequestForRenewal("https://media.example.cloudfront.net/other/secret.m3u8",oldDirect,newDirect),
    "https://media.example.cloudfront.net/other/secret.m3u8"
  );
});

test("no renewal for changed resource, host, stale expiry or invalid signature", () => {
  const now = 1795552082123;
  assert.equal(canAdoptRenewedMedia(oldProxy,newProxy,now+70_000,now+70_000,now),false);
  assert.equal(canAdoptRenewedMedia(oldProxy,newProxy,now+70_000,now+400_000,now),true);
  assert.equal(canAdoptRenewedMedia(oldProxy,
    "https://proxy.pwmax.live/stream/newtoken/other.mpd",now+70_000,now+400_000,now),false);
  assert.equal(canAdoptRenewedMedia(oldDirect,directory+"master.m3u8",
    now+70_000,now+400_000,now),false);
  assert.equal(canAdoptRenewedMedia(oldDirect,newDirect,now+70_000,now+400_000,now),true);
});

test("does not copy credentials onto DRM license or different CDN", () => {
  const initial = directory+"master.mpd?Signature=old&Key-Pair-Id=K&Policy=a";
  const renewed = directory+"master.mpd?Signature=new&Key-Pair-Id=K&Policy=b";
  const license = "https://license.vendor.example/issue";
  assert.equal(rewriteMediaRequestForRenewal(license, initial, renewed),license);
});

test("VPS nested grant takes precedence, with ISO expiry or CloudFront deadline", () => {
  const expiry = 1795552200000;
  const payload = { getVideoURL: { signed: { url: newDirect, expiresAt: new Date(expiry).toISOString() } },
    data: { url: oldDirect, expiresAt: expiry + 60000 } };
  assert.equal(resolverMediaUrl(payload), newDirect);
  assert.equal(mediaExpiryMs(payload), expiry);
  assert.equal(msUntilRenewal(expiry, expiry - 10001), 1);
  assert.equal(msUntilRenewal(expiry, expiry - 10000), 0);
  assert.equal(mediaExpiryMs({data:{url:directory + "master.mpd?Expires=1795552200"}}), expiry);
  const statement = { Condition: { DateLessThan: { "AWS:EpochTime": expiry / 1000 } } };
  const policy = btoa(JSON.stringify({ Statement:[statement] })).replaceAll("=","_");
  assert.equal(mediaExpiryMs({getVideoURL:{signed:{url:oldDirect.replace("old-p",policy)}}}), expiry);
  assert.equal(mediaExpiryMs({getVideoURL:{signed:{url:oldDirect}}}), 0);
});

test("successive renewals use the newest grant and preserve a DASH segment's path and range", () => {
  const now = 1795552082000;
  const root = n => directory + "master.mpd?Signature=s" + n + "&Key-Pair-Id=K&Expires=" + (now/1000+n*60);
  const payload = n => ({getVideoURL:{signed:{url:root(n)}}});
  let segment = directory + "video/13.mp4?range=1-2";
  for (let n=1; n<=3; n++) {
    const expiry = mediaExpiryMs(payload(n));
    const next = resolverMediaUrl(payload(n+1));
    assert.equal(msUntilRenewal(expiry, now+(n-1)*60000),50000);
    assert.ok(canAdoptRenewedMedia(root(n),next,expiry,mediaExpiryMs(payload(n+1)),expiry-10000));
    segment = rewriteMediaRequestForRenewal(segment,root(n),next);
    const url = new URL(segment);
    assert.equal(url.pathname,"/lecture-id/video/13.mp4");
    assert.equal(url.searchParams.get("range"),"1-2");
    assert.equal(url.searchParams.get("Signature"),"s"+(n+1));
  }
});
