import test from "node:test";
import assert from "node:assert/strict";
import {
  mediaExpiryMs, msUntilRenewal, canAdoptRenewedMedia,
  rewriteMediaRequestForRenewal
} from "./playback-authorization-renewal.mjs";

const oldToken = "oldtoken_test";
const newToken = "freshToken_test";
const oldProxy = `https://proxy.pwmax.live/stream/${oldToken}/master.mpd`;
const newProxy = `https://proxy.pwmax.live/stream/${newToken}/master.mpd`;
const directory = "https://media.example.cloudfront.net/lecture-id/";
const oldDirect = directory + "master.m3u8?Signature=old&Key-Pair-Id=K&Policy=old-p";
const newDirect = directory + "master.m3u8?Signature=fresh&Key-Pair-Id=K&Policy=fresh-p";

test("starts renewal 45 seconds before valid ms or seconds expiry", () => {
  const now = 1795552082123;
  const expiry = now + 120_000;
  assert.equal(mediaExpiryMs({data:{signatureExpireAt: expiry}}), expiry);
  assert.equal(mediaExpiryMs({data:{signatureExpireAt: Math.floor(expiry / 1000)}}),
    Math.floor(expiry / 1000) * 1000);
  assert.equal(msUntilRenewal(expiry, now), 75_000);
  assert.equal(msUntilRenewal(expiry, now + 75_000), 0);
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
