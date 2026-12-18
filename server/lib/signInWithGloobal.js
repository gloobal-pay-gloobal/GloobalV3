// Sign in with GLOOBAL — GLOOBAL as the identity layer for other apps.
//
// The founder's idea (GLOOBAL Tools, step 1): any web app can put a
// "Sign in with GLOOBAL" button where it would put Google's. The person
// confirms on GLOOBAL with their phone's fingerprint or face — no password
// anywhere, ever — and goes back to the app. What the app learns:
//   - that this is a real person (verified_human), and
//   - a private ID made for this app alone (sub). Two apps get two
//     different IDs for the same person, so apps can't compare notes.
// The name and the GLOOBAL ID itself go only if the person ticks them.
//
// It speaks OpenID Connect (the open standard behind "Sign in with Google"):
// authorization code with PKCE (S256), so an app with a Google button can
// add this one with the same code. Endpoints:
//   GET  /.well-known/openid-configuration   what we support
//   GET  /oauth/jwks                         the public key that signs ID tokens
//   GET  /oauth/authorize                    the app sends the person here
//   POST /oauth/token                        the app swaps the one-time code
//   GET  /oauth/userinfo                     the app asks who (with its token)
// and, for GLOOBAL's own app (signed in):
//   GET  /api/tools/signin/:reqId            the "Allow?" screen's details
//   POST /api/tools/signin/:reqId/allow      yes (after fingerprint / face)
//   POST /api/tools/signin/:reqId/deny       no
//   GET/POST /api/tools/apps, PATCH /api/tools/apps/:clientId,
//   POST /api/tools/apps/:clientId/secret    builders' own apps
//   GET  /api/tools/connected, DELETE /api/tools/connected/:clientId
//                                            the apps a person said yes to
const crypto = require('crypto');

const SCOPES = ['openid', 'profile', 'gloobal_id'];
const OPTIONAL_SCOPES = ['profile', 'gloobal_id'];
const AUTH_MS = 10 * 60 * 1000;      // the whole attempt
const CODE_MS = 2 * 60 * 1000;       // the one-time code
const ACCESS_MS = 60 * 60 * 1000;    // an access token
const ID_TOKEN_MS = 10 * 60 * 1000;  // an ID token
const MAX_APPS = 10;
const MAX_REDIRECTS = 5;
// A person's ID in an app: twenty of GLOOBAL's eight symbols, like a
// transaction ID. Apps' code gets the same ID as digits 0-7 (sub), because
// the standard asks for plain characters there; people see the symbols.
const GLOOBAL_SYMBOLS = ['−', '+', '×', '=', '○', '□', '●', '■'];
const APP_ID_LENGTH = 20;
const symbolsToDigits = (symbols) => [...symbols].map((c) => GLOOBAL_SYMBOLS.indexOf(c)).join('');
const groupSymbols = (symbols) => [...symbols].join('').replace(/(.{4})(?=.)/gu, '$1 ');

class SignInError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n = 32) => b64u(crypto.randomBytes(n));
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const sameText = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// An address an app may be sent back to: https, or http on this computer
// (for builders testing). No fragment, no user:password.
function goodRedirect(raw) {
  let u;
  try { u = new URL(String(raw)); } catch (e) { return false; }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}
function goodHome(raw) {
  if (!raw) return true;
  try { const u = new URL(String(raw)); return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)); } catch (e) { return false; }
}
const hostOf = (raw) => { try { return new URL(String(raw)).host; } catch (e) { return ''; } };

function scopesFrom(raw) {
  const asked = String(raw || '').split(/\s+/).filter(Boolean);
  return SCOPES.filter((s) => asked.includes(s));
}

// ── The signing key ──────────────────────────────────────────────────────
// RS256, as OpenID Connect asks every provider to support. Made once and
// kept (sealed) in the database, so restarts and second servers sign with
// the same key; OIDC_SIGNING_KEY (a PEM) overrides.
function createKeyRing({ SigningKey, secret, pem }) {
  const sealKey = crypto.createHmac('sha256', String(secret)).update('gloobal-oidc-key-v1').digest();
  const seal = (text) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', sealKey, iv);
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), body].map(b64u).join('.');
  };
  const unseal = (sealed) => {
    const [iv, tag, body] = String(sealed).split('.').map((p) => Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', sealKey, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString('utf8');
  };
  const fromPem = (text) => {
    const privateKey = crypto.createPrivateKey(text);
    const publicJwk = crypto.createPublicKey(privateKey).export({ format: 'jwk' });
    const kid = sha256(publicJwk.n).slice(0, 16);
    return { kid, privateKey, jwk: { kty: 'RSA', use: 'sig', alg: 'RS256', kid, n: publicJwk.n, e: publicJwk.e } };
  };
  let ready = null;
  // The oldest key this server can open (one sealed under an older secret
  // is skipped), so every server signs with the same one.
  async function readable() {
    const all = await SigningKey.find({ use: 'oidc' }).sort({ createdAt: 1 }).limit(20).lean();
    for (const k of all || []) {
      try { return fromPem(unseal(k.sealed)); } catch (e) { /* sealed under another secret */ }
    }
    return null;
  }
  async function load() {
    if (pem) return fromPem(pem);
    const found = await readable();
    if (found) return found;
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const text = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const key = fromPem(text);
    try {
      await SigningKey.create({ kid: key.kid, use: 'oidc', alg: 'RS256', sealed: seal(text) });
    } catch (e) {
      const again = await readable();
      if (again) return again;
      throw e;
    }
    // Two servers may both have written one at once: everyone uses the oldest.
    return (await readable()) || key;
  }
  const get = () => {
    if (!ready) ready = load().catch((e) => { ready = null; throw e; });
    return ready;
  };
  return {
    get,
    async sign(claims) {
      const key = await get();
      const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.kid }));
      const body = b64u(JSON.stringify(claims));
      const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key.privateKey);
      return `${head}.${body}.${b64u(sig)}`;
    },
    async jwks() { const key = await get(); return { keys: [key.jwk] }; },
  };
}

const PUBLIC_PATH = /^\/(oauth\/(jwks|token|userinfo)|\.well-known\/openid-configuration)\/?$/;
// Apps call these from anywhere (their own pages or servers): open CORS,
// no cookies. Mounted before the app's allowlist CORS.
function openCors(req, res, next) {
  if (!PUBLIC_PATH.test(req.path)) return next();
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Max-Age', '600');
  if (req.method === 'OPTIONS') return res.status(204).end();
  return next();
}

function createSignInWithGloobal({
  ToolApp, ToolGrant, ToolAuth, ToolToken, SigningKey, User, ToolSubject,
  secret, issuer, appUrl, signingKeyPem = process.env.OIDC_SIGNING_KEY || '',
  hostProblem = async () => null,           // null when the account is a verified GLOOBAL ID
  personCheckedUntil = async () => null,    // when the fingerprint / face check runs out
  rateLimit = () => (req, res, next) => next(), windowMs = 5 * 60 * 1000,
  now = () => Date.now(),
}) {
  if (!secret) throw new Error('Sign in with GLOOBAL needs a secret');
  const ISSUER = String(issuer || '').replace(/\/+$/, '');
  const APP_URL = String(appUrl || 'https://gloobalv3.netlify.app').replace(/\/+$/, '');
  const keys = createKeyRing({ SigningKey, secret, pem: signingKeyPem });
  const subKey = crypto.createHmac('sha256', String(secret)).update('gloobal-oidc-sub-v1').digest();
  // The private ID for this person in this app: the same every time, and
  // different in every other app.
  // Made from the account and the app (so it says nothing about either),
  // checked free in that app, then kept: the same every time, different in
  // every other app, and never two people's in one app.
  const candidate = (userId, clientId, n) => {
    const bytes = crypto.createHmac('sha256', subKey).update(`${clientId}:${userId}:${n}`).digest();
    let bits = 0n;
    for (const b of bytes.subarray(0, 8)) bits = (bits << 8n) | BigInt(b);
    let out = '';
    for (let i = 0; i < APP_ID_LENGTH; i++) { out += GLOOBAL_SYMBOLS[Number(bits & 7n)]; bits >>= 3n; }
    return out;
  };
  const dup = (e) => e && (e.code === 11000 || e.code === 11001);
  async function subjectFor(userId, clientId) {
    const found = await ToolSubject.findOne({ clientId, userId }).lean();
    if (found) return { symbols: found.symbols, sub: symbolsToDigits(found.symbols) };
    for (let n = 0; n < 12; n++) {
      const symbols = candidate(userId, clientId, n);
      try {
        await ToolSubject.create({ clientId, userId, symbols });
        return { symbols, sub: symbolsToDigits(symbols) };
      } catch (e) {
        if (!dup(e)) throw e;
        // Made for this person at the same moment (a second tap): use it.
        const mine = await ToolSubject.findOne({ clientId, userId }).lean();
        if (mine) return { symbols: mine.symbols, sub: symbolsToDigits(mine.symbols) };
        // Someone else in this app has these symbols: try the next.
      }
    }
    throw new SignInError(500, 'server_error', 'Could not make an ID for this app. Try again.');
  }
  const date = (ms) => new Date(ms);

  // ── For the app (the standard part) ────────────────────────────────────
  function discovery() {
    return {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      userinfo_endpoint: `${ISSUER}/oauth/userinfo`,
      jwks_uri: `${ISSUER}/oauth/jwks`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      subject_types_supported: ['pairwise'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: SCOPES,
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
      code_challenge_methods_supported: ['S256'],
      claims_supported: ['sub', 'gloobal_app_id', 'iss', 'aud', 'exp', 'iat', 'auth_time', 'nonce', 'amr', 'verified_human', 'name', 'gloobal_id'],
      service_documentation: 'https://gloobalv3.netlify.app/',
    };
  }

  // The app sends the person here. → { redirect } (a 302 to make), or throws
  // a SignInError (shown, never redirected, when the app or address is wrong).
  async function authorize(q) {
    const clientId = String(q.client_id || '');
    const redirectUri = String(q.redirect_uri || '');
    const app = clientId ? await ToolApp.findOne({ clientId }).lean() : null;
    if (!app || app.status !== 'active') throw new SignInError(400, 'unknown_app', 'This app is not registered with GLOOBAL.');
    if (!redirectUri || !(app.redirectUris || []).includes(redirectUri)) throw new SignInError(400, 'bad_redirect', 'This app asked to send you back to an address it did not register.');
    const back = (error, description) => {
      const u = new URL(redirectUri);
      u.searchParams.set('error', error);
      if (description) u.searchParams.set('error_description', description);
      if (q.state) u.searchParams.set('state', String(q.state));
      return { redirect: u.toString() };
    };
    if (String(q.response_type || '') !== 'code') return back('unsupported_response_type', 'Only response_type=code.');
    const scopes = scopesFrom(q.scope);
    if (!scopes.includes('openid')) return back('invalid_scope', 'The openid scope is needed.');
    const challenge = String(q.code_challenge || '');
    if (String(q.code_challenge_method || '') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return back('invalid_request', 'PKCE with S256 is needed.');
    // Handed back exactly as given, so never cut short: too long is refused.
    if (String(q.state || '').length > 500 || String(q.nonce || '').length > 500) return back('invalid_request', 'state and nonce must be 500 characters or fewer.');
    const reqId = random(18);
    await ToolAuth.create({
      reqId, clientId, redirectUri, scopes,
      state: String(q.state || ''), nonce: String(q.nonce || ''),
      codeChallenge: challenge, answer: '', userId: null, usedAt: null, expiresAt: date(now() + AUTH_MS),
    });
    return { redirect: `${APP_URL}/?signin=${encodeURIComponent(reqId)}` };
  }

  async function authFor(reqId) {
    const a = reqId ? await ToolAuth.findOne({ reqId: String(reqId) }).lean() : null;
    if (!a || new Date(a.expiresAt).getTime() <= now()) throw new SignInError(404, 'expired', 'This sign-in has run out. Go back to the app and tap Sign in with GLOOBAL again.');
    return a;
  }
  const sendBack = (a, params) => {
    const u = new URL(a.redirectUri);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    if (a.state) u.searchParams.set('state', a.state);
    return u.toString();
  };

  // ── For the person (GLOOBAL's own "Allow?" screen) ─────────────────────
  async function details(userId, reqId) {
    const a = await authFor(reqId);
    if (a.answer) throw new SignInError(409, 'answered', 'This sign-in was already answered.');
    const app = await ToolApp.findOne({ clientId: a.clientId }).lean();
    if (!app || app.status !== 'active') throw new SignInError(404, 'unknown_app', 'This app is no longer on GLOOBAL.');
    const owner = await User.findById(app.ownerId).select('fullName').lean();
    const grant = await ToolGrant.findOne({ userId, clientId: a.clientId }).lean();
    const until = await personCheckedUntil(userId);
    const known = await ToolSubject.findOne({ clientId: a.clientId, userId }).lean();
    return {
      appId: known ? known.symbols : null,
      app: { name: app.name, about: app.about || '', home: hostOf(app.homeUrl) || hostOf(a.redirectUri), backTo: hostOf(a.redirectUri), by: (owner && owner.fullName) || '' },
      asks: a.scopes,
      before: grant ? grant.scopes : null,
      messages: { needed: Boolean(grant && grant.messages && grant.messages.needed), offers: Boolean(grant && grant.messages && grant.messages.offers) },
      verified: !(await hostProblem(userId)),
      checked: !!until,
    };
  }

  // messages: { needed, offers } — may it message them on Helloo
  // (lib/toolMessages.js)? Off unless turned on.
  async function allow(userId, reqId, chosen, messages) {
    const a = await authFor(reqId);
    if (!(await personCheckedUntil(userId))) throw new SignInError(403, 'person_check', 'Confirm it\'s you with fingerprint / Face ID first.');
    const pick = Array.isArray(chosen) ? chosen.map(String) : [];
    const granted = ['openid', ...OPTIONAL_SCOPES.filter((s) => a.scopes.includes(s) && pick.includes(s))];
    const code = random(32);
    const done = await ToolAuth.findOneAndUpdate(
      { reqId: a.reqId, answer: '' },
      { $set: { answer: 'allowed', userId, granted, authTime: date(now()), codeHash: sha256(code), codeExpiresAt: date(now() + CODE_MS) } },
      { returnDocument: 'after' }
    );
    if (!done) throw new SignInError(409, 'answered', 'This sign-in was already answered.');
    await ToolGrant.findOneAndUpdate(
      { userId, clientId: a.clientId },
      { $set: Object.assign({ scopes: granted, lastUsedAt: date(now()) }, messages && typeof messages === 'object' ? { 'messages.needed': Boolean(messages.needed), 'messages.offers': Boolean(messages.offers) } : {}) },
      { upsert: true, returnDocument: 'after' }
    );
    await subjectFor(userId, a.clientId);
    return { redirect: sendBack(a, { code }) };
  }

  async function deny(userId, reqId) {
    const a = await authFor(reqId);
    const done = await ToolAuth.findOneAndUpdate({ reqId: a.reqId, answer: '' }, { $set: { answer: 'denied', userId } }, { returnDocument: 'after' });
    if (!done) throw new SignInError(409, 'answered', 'This sign-in was already answered.');
    return { redirect: sendBack(a, { error: 'access_denied', error_description: 'The person said no.' }) };
  }

  // ── The app swaps the code ─────────────────────────────────────────────
  async function claimsFor(userId, clientId, scopes) {
    const u = await User.findById(userId).select('fullName symbolId').lean();
    if (!u) throw new SignInError(400, 'invalid_grant', 'This account no longer exists.');
    const id = await subjectFor(userId, clientId);
    const out = { sub: id.sub, gloobal_app_id: id.symbols, verified_human: !(await hostProblem(userId)) };
    if (scopes.includes('profile') && u.fullName) out.name = u.fullName;
    if (scopes.includes('gloobal_id') && u.symbolId) out.gloobal_id = u.symbolId;
    return out;
  }

  async function token(body, basic) {
    const fail = (code, message) => new SignInError(400, code, message);
    if (String(body.grant_type || '') !== 'authorization_code') throw fail('unsupported_grant_type', 'Only authorization_code.');
    const clientId = String((basic && basic.id) || body.client_id || '');
    const app = clientId ? await ToolApp.findOne({ clientId }).lean() : null;
    if (!app || app.status !== 'active') throw new SignInError(401, 'invalid_client', 'Unknown app.');
    const given = String((basic && basic.secret) || body.client_secret || '');
    if (!app.publicClient || given) {
      if (!app.secretHash || !given || !sameText(sha256(given), app.secretHash)) throw new SignInError(401, 'invalid_client', 'Wrong app secret.');
    }
    const code = String(body.code || '');
    const codeHash = sha256(code);
    const a = code ? await ToolAuth.findOneAndUpdate({ codeHash, usedAt: null }, { $set: { usedAt: date(now()) } }, { returnDocument: 'after' }) : null;
    if (!a) {
      // A code used twice may have been stolen: end what it gave.
      const used = code ? await ToolAuth.findOne({ codeHash }).lean() : null;
      if (used && used.userId) await ToolToken.deleteMany({ userId: used.userId, clientId: used.clientId });
      throw fail('invalid_grant', 'This code is not valid (used, wrong or run out).');
    }
    if (a.clientId !== clientId) throw fail('invalid_grant', 'This code belongs to another app.');
    if (String(body.redirect_uri || '') !== a.redirectUri) throw fail('invalid_grant', 'redirect_uri does not match.');
    if (!a.codeExpiresAt || new Date(a.codeExpiresAt).getTime() <= now()) throw fail('invalid_grant', 'This code has run out.');
    const verifier = String(body.code_verifier || '');
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !sameText(b64u(crypto.createHash('sha256').update(verifier).digest()), a.codeChallenge)) throw fail('invalid_grant', 'code_verifier does not match.');
    const grant = await ToolGrant.findOne({ userId: a.userId, clientId }).lean();
    if (!grant) throw fail('invalid_grant', 'The person took this app\'s access back.');
    const scopes = a.granted && a.granted.length ? a.granted : ['openid'];
    const access = `gat_${random(32)}`;
    await ToolToken.create({ tokenHash: sha256(access), userId: a.userId, clientId, scopes, expiresAt: date(now() + ACCESS_MS) });
    const t = Math.floor(now() / 1000);
    const claims = Object.assign(
      { iss: ISSUER, aud: clientId, iat: t, exp: t + ID_TOKEN_MS / 1000, auth_time: Math.floor(new Date(a.authTime || now()).getTime() / 1000), amr: ['hwk', 'user'] },
      a.nonce ? { nonce: a.nonce } : {},
      await claimsFor(a.userId, clientId, scopes)
    );
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, scope: scopes.join(' '), id_token: await keys.sign(claims) };
  }

  async function userinfo(bearer) {
    const t = bearer ? await ToolToken.findOne({ tokenHash: sha256(bearer) }).lean() : null;
    if (!t || new Date(t.expiresAt).getTime() <= now()) throw new SignInError(401, 'invalid_token', 'This token is not valid.');
    if (!(await ToolGrant.findOne({ userId: t.userId, clientId: t.clientId }).lean())) throw new SignInError(401, 'invalid_token', 'The person took this app\'s access back.');
    // An app its maker turned off can't ask about anyone.
    const app = await ToolApp.findOne({ clientId: t.clientId }).lean();
    if (!app || app.status !== 'active') throw new SignInError(401, 'invalid_token', 'This app is turned off on GLOOBAL.');
    try {
      return await claimsFor(t.userId, t.clientId, t.scopes || ['openid']);
    } catch (e) {
      if (e instanceof SignInError) throw new SignInError(401, 'invalid_token', e.message);
      throw e;
    }
  }

  // ── Builders ───────────────────────────────────────────────────────────
  const appOut = (app) => ({
    clientId: app.clientId, name: app.name, about: app.about || '', homeUrl: app.homeUrl || '',
    redirectUris: app.redirectUris || [], publicClient: !!app.publicClient, status: app.status, createdAt: app.createdAt,
  });
  function cleanFields(body, partial) {
    const out = {};
    if (!partial || body.name !== undefined) {
      const name = String(body.name || '').trim().replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > 40) throw new SignInError(400, 'bad_name', 'Give the app a name of 2 to 40 letters.');
      out.name = name;
    }
    if (!partial || body.about !== undefined) out.about = String(body.about || '').trim().slice(0, 200);
    if (!partial || body.homeUrl !== undefined) {
      const home = String(body.homeUrl || '').trim();
      if (!goodHome(home)) throw new SignInError(400, 'bad_home', 'The app\'s address must start with https://');
      out.homeUrl = home;
    }
    if (!partial || body.redirectUris !== undefined) {
      const list = (Array.isArray(body.redirectUris) ? body.redirectUris : String(body.redirectUris || '').split(/[\s,]+/)).map((s) => String(s).trim()).filter(Boolean);
      const uniq = [...new Set(list)];
      if (!uniq.length || uniq.length > MAX_REDIRECTS) throw new SignInError(400, 'bad_redirect', `Add 1 to ${MAX_REDIRECTS} return addresses.`);
      const bad = uniq.find((u) => !goodRedirect(u));
      if (bad) throw new SignInError(400, 'bad_redirect', `${bad} can't be a return address: use https:// (or http://localhost while testing), with no # part.`);
      out.redirectUris = uniq;
    }
    return out;
  }
  async function makeApp(ownerId, body) {
    const problem = await hostProblem(ownerId);
    if (problem) throw new SignInError(403, 'verify_id', 'Only a verified GLOOBAL ID can make an app, so every app has a real, accountable person behind it.');
    const count = await ToolApp.countDocuments({ ownerId });
    if (count >= MAX_APPS) throw new SignInError(409, 'too_many', `Up to ${MAX_APPS} apps per GLOOBAL ID.`);
    const fields = cleanFields(body || {}, false);
    const publicClient = !!(body && body.publicClient);
    const clientId = `gt_${crypto.randomBytes(10).toString('hex')}`;
    const clientSecret = publicClient ? '' : `gts_${random(32)}`;
    const app = await ToolApp.create(Object.assign({ clientId, ownerId, publicClient, status: 'active', secretHash: clientSecret ? sha256(clientSecret) : '' }, fields));
    return Object.assign({ app: appOut(app.toObject ? app.toObject() : app) }, clientSecret ? { clientSecret } : {});
  }
  async function myApps(ownerId) {
    const list = await ToolApp.find({ ownerId }).sort({ createdAt: -1 }).lean();
    return (list || []).map(appOut);
  }
  async function ownApp(ownerId, clientId) {
    const app = await ToolApp.findOne({ clientId: String(clientId || '') }).lean();
    if (!app || String(app.ownerId) !== String(ownerId)) throw new SignInError(404, 'not_found', 'No such app of yours.');
    return app;
  }
  async function editApp(ownerId, clientId, body) {
    await ownApp(ownerId, clientId);
    const fields = cleanFields(body || {}, true);
    if (body && body.status !== undefined) {
      if (!['active', 'off'].includes(body.status)) throw new SignInError(400, 'bad_status', 'active or off.');
      fields.status = body.status;
    }
    await ToolApp.updateOne({ clientId, ownerId }, { $set: fields });
    return appOut(await ToolApp.findOne({ clientId }).lean());
  }
  async function newSecret(ownerId, clientId) {
    const app = await ownApp(ownerId, clientId);
    if (app.publicClient) throw new SignInError(409, 'public_app', 'A page-only app has no secret.');
    const clientSecret = `gts_${random(32)}`;
    await ToolApp.updateOne({ clientId, ownerId }, { $set: { secretHash: sha256(clientSecret) } });
    return { clientSecret };
  }

  // ── A person's connected apps ──────────────────────────────────────────
  async function connected(userId) {
    const grants = await ToolGrant.find({ userId }).sort({ lastUsedAt: -1 }).lean();
    const out = [];
    for (const g of grants || []) {
      const app = await ToolApp.findOne({ clientId: g.clientId }).lean();
      const id = await ToolSubject.findOne({ clientId: g.clientId, userId }).lean();
      out.push({ clientId: g.clientId, appId: id ? id.symbols : null, name: app ? app.name : 'Removed app', home: app ? hostOf(app.homeUrl) || hostOf((app.redirectUris || [])[0]) : '', scopes: g.scopes || [], messages: { needed: Boolean(g.messages && g.messages.needed), offers: Boolean(g.messages && g.messages.offers) }, since: g.createdAt || null, lastUsedAt: g.lastUsedAt || null });
    }
    return out;
  }
  async function disconnect(userId, clientId) {
    await ToolGrant.deleteOne({ userId, clientId: String(clientId || '') });
    await ToolToken.deleteMany({ userId, clientId: String(clientId || '') });
    return { ok: true };
  }

  // ── Express ────────────────────────────────────────────────────────────
  const fail = (res, e, oauthStyle) => {
    if (e instanceof SignInError) {
      if (oauthStyle) return res.status(e.status).json({ error: e.code, error_description: e.message });
      return res.status(e.status).json({ success: false, code: e.code, message: e.message });
    }
    console.error('Sign in with GLOOBAL error:', e);
    if (oauthStyle) return res.status(500).json({ error: 'server_error', error_description: 'Something went wrong on GLOOBAL.' });
    return res.status(500).json({ success: false, message: 'Something went wrong. Try again.' });
  };
  function basicFrom(req) {
    const h = String(req.get('authorization') || '');
    if (!/^basic /i.test(h)) return null;
    const raw = Buffer.from(h.slice(6).trim(), 'base64').toString('utf8');
    const i = raw.indexOf(':');
    if (i < 0) return null;
    const dec = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { return s; } };
    return { id: dec(raw.slice(0, i)), secret: dec(raw.slice(i + 1)) };
  }
  const bearerFrom = (req) => { const h = String(req.get('authorization') || ''); return /^bearer /i.test(h) ? h.slice(7).trim() : ''; };

  function mount(app, requireAuth, { urlencoded } = {}) {
    const oauthLimit = rateLimit({ name: 'oauth', max: 120, windowMs });
    const personLimit = rateLimit({ name: 'tools-signin', max: 60, windowMs });
    const buildLimit = rateLimit({ name: 'tools-apps', max: 30, windowMs });
    const notHelper = (req, res, next) => (req.actingHelperId
      ? res.status(403).json({ success: false, code: 'not_while_helping', message: 'Only the person themselves can sign in to apps.' })
      : next());
    const formBody = urlencoded || ((req, res, next) => next());

    app.get('/.well-known/openid-configuration', (req, res) => res.json(discovery()));
    app.get('/oauth/jwks', async (req, res) => {
      try { res.set('Cache-Control', 'public, max-age=3600'); return res.json(await keys.jwks()); } catch (e) { return fail(res, e, true); }
    });
    app.get('/oauth/authorize', oauthLimit, async (req, res) => {
      try { const r = await authorize(req.query || {}); return res.redirect(302, r.redirect); } catch (e) { return fail(res, e, true); }
    });
    app.post('/oauth/token', oauthLimit, formBody, async (req, res) => {
      res.set('Cache-Control', 'no-store'); res.set('Pragma', 'no-cache');
      try { return res.json(await token(req.body || {}, basicFrom(req))); } catch (e) { return fail(res, e, true); }
    });
    const ui = async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try { return res.json(await userinfo(bearerFrom(req))); } catch (e) {
        if (e instanceof SignInError && e.status === 401) res.set('WWW-Authenticate', `Bearer error="${e.code}"`);
        return fail(res, e, true);
      }
    };
    app.get('/oauth/userinfo', oauthLimit, ui);
    app.post('/oauth/userinfo', oauthLimit, ui);

    app.get('/api/tools/signin/:reqId', personLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await details(req.authUser._id, req.params.reqId))); } catch (e) { return fail(res, e); }
    });
    app.post('/api/tools/signin/:reqId/allow', personLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await allow(req.authUser._id, req.params.reqId, req.body && req.body.scopes, req.body && req.body.messages))); } catch (e) { return fail(res, e); }
    });
    app.post('/api/tools/signin/:reqId/deny', personLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await deny(req.authUser._id, req.params.reqId))); } catch (e) { return fail(res, e); }
    });

    app.get('/api/tools/apps', buildLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json({ success: true, apps: await myApps(req.authUser._id) }); } catch (e) { return fail(res, e); }
    });
    app.post('/api/tools/apps', buildLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await makeApp(req.authUser._id, req.body))); } catch (e) { return fail(res, e); }
    });
    app.patch('/api/tools/apps/:clientId', buildLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json({ success: true, app: await editApp(req.authUser._id, req.params.clientId, req.body) }); } catch (e) { return fail(res, e); }
    });
    app.post('/api/tools/apps/:clientId/secret', buildLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await newSecret(req.authUser._id, req.params.clientId))); } catch (e) { return fail(res, e); }
    });

    app.get('/api/tools/connected', personLimit, requireAuth, async (req, res) => {
      try { return res.json({ success: true, apps: await connected(req.authUser._id) }); } catch (e) { return fail(res, e); }
    });
    app.delete('/api/tools/connected/:clientId', personLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await disconnect(req.authUser._id, req.params.clientId))); } catch (e) { return fail(res, e); }
    });
  }

  return { discovery, authorize, details, allow, deny, token, userinfo, makeApp, myApps, editApp, newSecret, connected, disconnect, jwks: () => keys.jwks(), subjectFor, openCors, mount };
}

module.exports = { sha256, createSignInWithGloobal, openCors, SignInError, SCOPES, goodRedirect, GLOOBAL_SYMBOLS, symbolsToDigits, groupSymbols };
