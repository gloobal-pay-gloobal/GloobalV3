'use strict';
// One GLOOBAL ID, one device per app (23 Dec 2026, the founder: "make a
// rule: open one ID at only one device"). Answers chosen by him:
//   - the newest sign-in wins: the device signed in before is signed out
//     and told why, and the person gets a security alert;
//   - GLOOBAL and Helloo count separately: both apps on one phone work;
//   - a laptop browser is a device like a phone.
// The decisions live here, without the database, so they can be tested
// alone; server.js stores the session number and applies them.

// The app a token belongs to: 'helloo' for a Helloo sign-in, else 'gloobal'.
const sessionAppKey = (app) => (app === 'helloo' ? 'helloo' : 'gloobal');

// Not devices: the server's own calls to itself (svc) and a helper's
// session for someone they look after (act).
const isDeviceToken = (claims) => Boolean(claims) && !claims.act && !claims.svc;

// The session this account holds for the token's app, or null.
const heldSession = (user, app) => {
  const all = user && user.activeSessions;
  const s = all && typeof all === 'object' ? all[sessionAppKey(app)] : null;
  return s && s.sid ? s : null;
};

// Was this token replaced by a sign-in somewhere else? Only once a session
// has been written for its app — tokens from before the rule keep working
// until the next sign-in.
const isReplaced = (claims, user) => {
  if (!isDeviceToken(claims)) return false;
  const held = heldSession(user, claims.app);
  return Boolean(held) && claims.sid !== held.sid;
};

// The session number to keep when a sign-in comes from the device that
// already holds the session (a PIN change, "sign out other devices", a PIN
// check while signed in); null means a new device: start a new session.
const sidToKeep = (claims, user, app) => {
  if (!isDeviceToken(claims) || !user) return null;
  if (String(claims.sub) !== String(user._id)) return null;
  if (sessionAppKey(claims.app) !== sessionAppKey(app)) return null;
  const held = heldSession(user, app);
  return held && claims.sid && held.sid === claims.sid ? claims.sid : null;
};

module.exports = { sessionAppKey, isDeviceToken, heldSession, isReplaced, sidToKeep };
