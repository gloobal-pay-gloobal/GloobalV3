// lib/pushLinks.js — signed, short-lived links for what a phone notification
// needs without a sign-in (11 Dec 2026).
//
// A notification is drawn by the phone, which fetches its pictures with no
// sign-in and runs its buttons from the service worker, which has none
// either. So the push carries tokens, each good for one thing only:
//   'face'  — one account's picture, for ten minutes (the phone fetches it
//             the moment it shows the notification);
//   'media' — one photo of a post, for ten minutes, sent only to its author;
//   'act'   — one button: mark one chat read, decline one call, answer one
//             request, follow one person back. Two days.
// Nothing here opens a chat, a profile or anything else.
const crypto = require('crypto');

function createPushLinks(secret) {
  const sig = (scope, body) => crypto.createHmac('sha256', secret).update(`push-${scope}:${body}`).digest('base64url');
  function sign(scope, data, ttlMs) {
    const body = Buffer.from(JSON.stringify(Object.assign({}, data, { e: Date.now() + ttlMs }))).toString('base64url');
    return `${body}.${sig(scope, body)}`;
  }
  function read(scope, token) {
    const [body, given] = String(token || '').split('.');
    if (!body || !given) return null;
    const want = Buffer.from(sig(scope, body));
    const got = Buffer.from(given);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    let t = null;
    try { t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (e) { return null; }
    if (!t || !(Number(t.e) > Date.now())) return null;
    return t;
  }
  return { sign, read };
}

const PICTURE_TTL_MS = 10 * 60 * 1000;
const ACTION_TTL_MS = 2 * 24 * 60 * 60 * 1000;

// A data: URL (as pictures are stored) as bytes and a type; null if not one.
function dataUrlBytes(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  return m ? { mime: m[1], buf: Buffer.from(m[2], 'base64') } : null;
}

module.exports = { createPushLinks, PICTURE_TTL_MS, ACTION_TTL_MS, dataUrlBytes };
