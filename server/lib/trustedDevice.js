// server/lib/trustedDevice.js
//
// A NEW PHONE PROVES ITSELF WITH A CODE (26 Dec 2026, the founder: "anyone
// can type any registered ID and after that it's PIN").
//
// Until now a GLOOBAL ID (or a mobile number) plus the PIN opened the
// account from any phone in the world. The PIN lockout slows guessing (5
// wrong, then 10 minutes), but a stranger on their own phone could keep
// trying, and one right guess signed the owner's phone out.
//
// Each install of the app now carries its own random device id (made on the
// phone, sent with sign-ins). Every successful sign-in remembers that phone
// for the account. When NEW_DEVICE_CODE is on, a sign-in from a phone the
// account has never used also needs a code sent to the account's registered
// mobile, checked BEFORE the PIN, so a stranger never gets to guess the PIN
// at all and never learns whether a guess was right.
//
// SWITCHED OFF until real codes are sent. The live server still uses the
// fixed prototype code (lib/otpGuard.js), and a check everyone can pass is
// worse than none: it only adds a step. So the gate needs BOTH the switch
// (NEW_DEVICE_CODE=on) and real codes. Phones are remembered from today
// either way, so the day it is switched on, people's own phones are already
// known and only genuinely new phones are asked.
//
// The device id is stored hashed with the account id: the list says "this
// account has signed in on these installs", never which install is which
// across accounts.

const crypto = require('crypto');

const MAX_TRUSTED = 10;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

const cleanDeviceId = (raw) => {
  const id = String(raw || '').trim();
  return DEVICE_ID_RE.test(id) ? id : '';
};

const deviceHash = (userId, deviceId) =>
  crypto.createHash('sha256').update(`${String(userId)}:${deviceId}`).digest('base64url').slice(0, 32);

const deviceIdFrom = (req) => cleanDeviceId(req && req.body && req.body.deviceId);

const isTrusted = (user, deviceId) => {
  if (!user || !deviceId) return false;
  const h = deviceHash(user._id, deviceId);
  return Array.isArray(user.trustedDevices) && user.trustedDevices.some((d) => d && d.h === h);
};

// The switch, and the rule that a fixed code cannot be the thing that lets a
// new phone in.
const codeRequired = ({ env = process.env, realCodes }) =>
  String(env.NEW_DEVICE_CODE || '').trim().toLowerCase() === 'on' && Boolean(realCodes);

// "+91 ••••••364": enough for the owner to recognise, not enough to learn.
const maskMobile = (mobile) => {
  const s = String(mobile || '');
  const digits = s.replace(/\D/g, '');
  if (digits.length < 4) return '';
  const plus = s.trim().startsWith('+');
  const tail = digits.slice(-3);
  return `${plus ? '+' : ''}${'\u2022'.repeat(Math.max(4, digits.length - 3))}${tail}`;
};

function createTrustedDevices({ User }) {
  // Remember this phone for the account: newest first, at most MAX_TRUSTED.
  const trust = async (user, deviceId, { app = 'gloobal', ua = '' } = {}) => {
    if (!user || !user._id || !deviceId) return false;
    const h = deviceHash(user._id, deviceId);
    const entry = { h, app: String(app || 'gloobal').slice(0, 16), at: new Date(), ua: String(ua || '').slice(0, 160) };
    await User.updateOne({ _id: user._id }, { $pull: { trustedDevices: { h } } });
    await User.updateOne({ _id: user._id }, { $push: { trustedDevices: { $each: [entry], $position: 0, $slice: MAX_TRUSTED } } });
    const list = Array.isArray(user.trustedDevices) ? user.trustedDevices.filter((d) => d && d.h !== h) : [];
    user.trustedDevices = [entry, ...list].slice(0, MAX_TRUSTED);
    return true;
  };
  return { trust };
}

module.exports = { createTrustedDevices, cleanDeviceId, deviceHash, deviceIdFrom, isTrusted, codeRequired, maskMobile, MAX_TRUSTED };
