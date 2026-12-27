'use strict';
// One GLOOBAL ID, one device per app (23 Dec 2026, the founder: "make a
// rule: open one ID at only one device"). Answers chosen by him:
//   - the newest sign-in wins: the device signed in before is signed out
//     and told why, and the person gets a security alert;
//   - GLOOBAL and Helloo count separately: both apps on one phone work;
//   - a laptop browser is a device like a phone.
// The decisions live here, without the database, so they can be tested
// alone; server.js stores the session number and applies them.
//
// HELLOO: ONE PHONE + ONE COMPUTER (27 Dec 2026, the founder, after Helloo
// on his phone and laptop kept signing each other out). A chat app is used
// on a phone and a computer together, so Helloo holds two places: the
// phone's (the same place as before, so phones signed in now stay in) and a
// computer's ('helloo_desk', for a laptop or desktop browser). A second
// phone still replaces the first phone; a second computer the first
// computer. GLOOBAL, the money app, stays strictly one device.

// The app a token belongs to: 'helloo' for a Helloo sign-in, else 'gloobal'.
const sessionAppKey = (app) => (app === 'helloo' ? 'helloo' : 'gloobal');

// A phone or a tablet browser, from its user agent; everything else is a
// computer. (An iPad asking for the desktop site counts as a computer.)
const isPhoneUa = (ua) => /Android|iPhone|iPod|Mobile|Windows Phone|IEMobile|Opera Mini|BlackBerry/i.test(String(ua || ''));

// Which place a sign-in takes: 'desk' for Helloo on a computer, else none.
const deviceSlot = (app, ua) => (sessionAppKey(app) === 'helloo' && !isPhoneUa(ua) ? 'desk' : null);

// Where the session is kept on the account.
const sessionKey = (app, slot) => (sessionAppKey(app) === 'helloo' && slot === 'desk' ? 'helloo_desk' : sessionAppKey(app));

// Not devices: the server's own calls to itself (svc) and a helper's
// session for someone they look after (act).
const isDeviceToken = (claims) => Boolean(claims) && !claims.act && !claims.svc;

// The session this account holds for the token's app (and place), or null.
const heldSession = (user, app, slot = null) => {
  const all = user && user.activeSessions;
  const s = all && typeof all === 'object' ? all[sessionKey(app, slot)] : null;
  return s && s.sid ? s : null;
};

// Was this token replaced by a sign-in somewhere else? Only once a session
// has been written for its app — tokens from before the rule keep working
// until the next sign-in.
const isReplaced = (claims, user) => {
  if (!isDeviceToken(claims)) return false;
  const held = heldSession(user, claims.app, claims.slot);
  return Boolean(held) && claims.sid !== held.sid;
};

// The session number to keep when a sign-in comes from the device that
// already holds the session (a PIN change, "sign out other devices", a PIN
// check while signed in); null means a new device: start a new session.
const sidToKeep = (claims, user, app, slot = null) => {
  if (!isDeviceToken(claims) || !user) return null;
  if (String(claims.sub) !== String(user._id)) return null;
  if (sessionKey(claims.app, claims.slot) !== sessionKey(app, slot)) return null;
  const held = heldSession(user, app, slot);
  return held && claims.sid && held.sid === claims.sid ? claims.sid : null;
};

module.exports = { sessionAppKey, isPhoneUa, deviceSlot, sessionKey, isDeviceToken, heldSession, isReplaced, sidToKeep };
