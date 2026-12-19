// server/lib/filmClips.js
//
// Clips of paid films (19 Dec 2026). The founder: "suppose a big platform
// wants to release a movie in Helloo — when people upload clips to their
// pages, a 30-second part of a 2-hour video is allowed, and on that same
// reel an automatic link to the full video. The director gets free
// promotion on different profiles."
//
// Every video posted gets a fingerprint (lib/videoPrint.js). A new video is
// compared with every paid film's fingerprint (not the poster's own):
//
//   • the film's maker has not turned clips on → refused: no copies of a
//     paid film at all;
//   • clips are on → allowed if it keeps the maker's rules: up to
//     `maxSeconds` long, nothing from the last `blockLastMinutes` (no
//     spoilers of the ending), at most `perPage` clips of the film on one
//     page, and all clips together covering at most `maxCoverage`% of the
//     film (no piecing the film together from clips);
//   • an allowed clip carries a "Watch the full film" link to the paid film.
//
// When someone buys the film through a clip, `share`% of each payment goes
// from the maker to the clip's poster — paid automatically through the money
// core (lib/moneyCore.js), because the maker agreed to it with their PIN when
// turning clips on. GLOOBAL keeps nothing. Defaults (the founder's choice):
// 30 s, ending protected (10 min), 25% coverage, 3 per page, 10% share; off
// until the maker turns them on.

const mongoose = require('mongoose');
const videoPrint = require('./videoPrint');

const LIMITS = { maxSeconds: [5, 120], blockLastMinutes: [0, 60], maxCoverage: [5, 50], perPage: [1, 20], share: [0, 30] };
const DEFAULTS = { allowed: false, maxSeconds: 30, blockLastMinutes: 10, maxCoverage: 25, perPage: 3, share: 10 };
const isPriced = (p) => Boolean(p && p.pay && (p.pay.mode === 'second' || p.pay.mode === 'once'));
const cents = (v) => Math.round(Number(v) * 100) / 100;
const bytesOf = (d) => (Buffer.isBuffer(d) ? d : d && Buffer.isBuffer(d.buffer) ? d.buffer : Buffer.from(d.buffer || d));
const titleOf = (p) => String((p && p.caption) || '').split('\n')[0].slice(0, 60) || 'a film';

class ClipError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }

function rulesOf(post) {
  const c = (post && post.clips) || {};
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = c[k] === undefined || c[k] === null ? DEFAULTS[k] : c[k];
  out.allowed = Boolean(c.allowed);
  out.agreed = Boolean(c.agreedAt);
  return out;
}

function cleanRules(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = { allowed: r.allowed === true };
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    const v = r[k] === undefined ? DEFAULTS[k] : Number(r[k]);
    if (!Number.isFinite(v) || v < lo || v > hi || Math.round(v) !== v) throw new ClipError(400, 'bad_rules', `${k} must be a whole number from ${lo} to ${hi}.`);
    out[k] = v;
  }
  return out;
}

// Seconds of a film covered by a set of [start, end] parts.
function covered(parts) {
  const s = parts.filter((p) => p.end > p.start).sort((a, b) => a.start - b.start);
  let total = 0, curS = null, curE = null;
  for (const p of s) {
    if (curE === null || p.start > curE) { if (curE !== null) total += curE - curS; curS = p.start; curE = p.end; } else curE = Math.max(curE, p.end);
  }
  if (curE !== null) total += curE - curS;
  return total;
}

function createFilmClips({ SocialPost, SocialMedia, VideoPrint, ClipShare, Transaction, User, moneyCore, withAtomicSession, newReference, currencyOf, checkPin, fingerprint = videoPrint.fingerprint, now = () => new Date(), log = console } = {}) {
  const sameId = (a, b) => String(a) === String(b);

  // Paid films' fingerprints, with each film.
  async function paidFilms(exceptAuthor) {
    const films = await SocialPost.find({ format: 'video', removedAt: null, 'pay.mode': { $in: ['second', 'once'] } }).lean();
    const others = films.filter((f) => !sameId(f.author, exceptAuthor));
    if (!others.length) return [];
    const prints = await VideoPrint.find({ post: { $in: others.map((f) => f._id) } }).lean();
    const byPost = new Map(prints.map((p) => [String(p.post), p]));
    return others.filter((f) => byPost.has(String(f._id))).map((film) => ({ film, print: byPost.get(String(film._id)) }));
  }

  // A new video, before it is posted. { ok, print, clipOf? } or
  // { ok: false, code, message, film }.
  async function check({ mediaId, author, format }) {
    const media = await SocialMedia.findOne({ _id: mediaId }).lean();
    if (!media || media.kind !== 'video') return { ok: true, print: null };
    let print;
    try { print = await fingerprint(bytesOf(media.data)); } catch (e) {
      log.error('Video fingerprint failed (posting anyway):', e && e.message);
      return { ok: true, print: null };
    }
    let best = null;
    for (const { film, print: fp } of await paidFilms(author)) {
      const hit = videoPrint.findIn(print, fp);
      if (hit && (!best || hit.matched > best.hit.matched)) best = { film, hit, filmSeconds: fp.seconds };
    }
    if (!best) return { ok: true, print };
    const { film, hit } = best;
    const rules = rulesOf(film);
    const name = titleOf(film);
    const refuse = (code, message) => ({ ok: false, code, message, film: { id: String(film._id), title: name } });
    if (!rules.allowed) return refuse('film_copy', `This is from “${name}”, a paid film. Its maker doesn't allow clips, so it can't be posted. You can watch it on GLOOBAL.`);
    if (format === 'video') return refuse('film_copy', `This is from “${name}”, a paid film. Post it as a reel of up to ${rules.maxSeconds} seconds instead.`);
    const length = Math.max(hit.end - hit.start, print.seconds);
    if (length > rules.maxSeconds + 1) return refuse('clip_too_long', `This is from “${name}”. Clips of it can be up to ${rules.maxSeconds} seconds; this one is ${Math.round(length)}.`);
    const duration = Math.max(best.filmSeconds, Number(film.duration) || 0);
    if (rules.blockLastMinutes > 0 && hit.end > duration - rules.blockLastMinutes * 60) return refuse('clip_ending', `This is from the last ${rules.blockLastMinutes} minutes of “${name}”. Its maker keeps the ending for people who watch it.`);
    const theirs = await SocialPost.find({ 'clipOf.film': film._id, removedAt: null }).select('author clipOf').lean();
    if (theirs.filter((c) => sameId(c.author, author)).length >= rules.perPage) return refuse('clip_per_page', `You already have ${rules.perPage} clips of “${name}”, the most its maker allows on one page.`);
    const parts = [...theirs.map((c) => ({ start: c.clipOf.start, end: c.clipOf.end })), { start: hit.start, end: hit.end }];
    if (duration > 0 && covered(parts) > (duration * rules.maxCoverage) / 100) return refuse('clip_coverage', `Enough of “${name}” is already in clips. Try a part that others haven't posted, or link to the film.`);
    return { ok: true, print, clipOf: { film: film._id, start: hit.start, end: hit.end } };
  }

  // After the post is made: keep its fingerprint, and mark it as a clip.
  async function attach(post, verdict) {
    if (!verdict) return;
    if (verdict.print) {
      await VideoPrint.findOneAndUpdate({ post: post._id }, { $set: { author: post.author, codes: verdict.print.codes, flat: verdict.print.flat, seconds: verdict.print.seconds } }, { upsert: true, returnDocument: 'after' });
    }
    if (verdict.clipOf) await SocialPost.updateOne({ _id: post._id }, { $set: { clipOf: verdict.clipOf } });
  }

  // What a feed shows for clips: the film each links to, while it is up.
  async function linksFor(posts) {
    const ids = posts.map((p) => p.clipOf && p.clipOf.film).filter(Boolean);
    if (!ids.length) return () => null;
    const films = await SocialPost.find({ _id: { $in: ids }, removedAt: null, format: 'video' }).select('caption pay duration author').lean();
    const by = new Map(films.filter((f) => rulesOf(f) && isPriced(f)).map((f) => [String(f._id), f]));
    return (p) => {
      const f = p.clipOf && p.clipOf.film && by.get(String(p.clipOf.film));
      if (!f) return null;
      const pay = f.pay || {};
      return { film: String(f._id), title: titleOf(f), start: p.clipOf.start, end: p.clipOf.end, pay: pay.mode === 'once' ? { mode: 'once', price: pay.price, currency: pay.currency } : { mode: 'second', perMinute: pay.perMinute, cap: pay.cap, currency: pay.currency } };
    };
  }

  // A purchase says it came through a clip: only if that clip really is of this film.
  async function validVia(film, viaClip) {
    if (!viaClip || !mongoose.isValidObjectId(String(viaClip))) return null;
    const clip = await SocialPost.findOne({ _id: viaClip, removedAt: null }).select('clipOf author').lean();
    return clip && clip.clipOf && sameId(clip.clipOf.film, film._id) ? clip._id : null;
  }

  // The film's maker sets the rules. Turning clips on with a share needs
  // their PIN: it is their yes to paying that share automatically.
  async function setRules(user, filmId, body = {}) {
    if (!mongoose.isValidObjectId(String(filmId))) throw new ClipError(404, 'not_yours', 'That video is not yours.');
    const film = await SocialPost.findOne({ _id: filmId, author: user._id, format: 'video', removedAt: null });
    if (!film) throw new ClipError(404, 'not_yours', 'That video is not yours.');
    if (!isPriced(film)) throw new ClipError(400, 'not_paid', 'Clips rules are for paid videos. Put a price on it first.');
    const rules = cleanRules(body);
    const set = { ...rules };
    const needsYes = rules.allowed && rules.share > 0;
    const had = rulesOf(film);
    if (needsYes && !(had.agreed && had.share === rules.share)) {
      const ok = await checkPin(user, String(body.pin || '')).catch(() => null);
      if (!ok || ok.ok === false) throw new ClipError(401, 'pin_wrong', (ok && ok.message) || 'Enter your PIN to agree to pay the clip share.');
      set.agreedAt = now();
    } else if (!needsYes) set.agreedAt = null;
    else set.agreedAt = film.clips && film.clips.agreedAt;
    await SocialPost.updateOne({ _id: film._id }, { $set: { clips: set } });
    // An old film posted before fingerprints: take its fingerprint now.
    if (rules.allowed) printFilm(film).catch(() => {});
    return rulesOf({ clips: set });
  }

  async function filmView(user, filmId) {
    if (!mongoose.isValidObjectId(String(filmId))) throw new ClipError(404, 'not_yours', 'That video is not yours.');
    const film = await SocialPost.findOne({ _id: filmId, author: user._id, format: 'video', removedAt: null }).lean();
    if (!film) throw new ClipError(404, 'not_yours', 'That video is not yours.');
    const clips = await SocialPost.find({ 'clipOf.film': film._id, removedAt: null }).select('author clipOf createdAt').lean();
    const shares = await ClipShare.find({ film: film._id, status: 'paid' }).lean();
    const duration = Number(film.duration) || 0;
    return {
      rules: rulesOf(film), priced: isPriced(film),
      clips: clips.length, posters: new Set(clips.map((c) => String(c.author))).size,
      covered: duration ? Math.round((covered(clips.map((c) => c.clipOf)) / duration) * 100) : 0,
      salesThroughClips: shares.length, sharedOut: cents(shares.reduce((t, s) => t + s.amount, 0)), currency: (film.pay && film.pay.currency) || '',
    };
  }

  async function printFilm(film) {
    if (await VideoPrint.findOne({ post: film._id }).lean()) return;
    const m = film.media && film.media[0];
    if (!m) return;
    const media = await SocialMedia.findOne({ _id: m.id }).lean();
    if (!media) return;
    const print = await fingerprint(bytesOf(media.data));
    await attach(film, { print });
  }

  // A payment for the film went through, bought through a clip: pay the
  // clip's poster their share. Never fails the viewer's payment.
  async function payShare(watch, sale) {
    if (!watch || !watch.viaClip || !(sale >= 0.01)) return { status: 'none' };
    const key = `clipshare:${String(watch._id)}:${Math.round((Number(watch.charged) || 0) * 100)}`;
    if (await ClipShare.findOne({ key }).lean()) return { status: 'done' };
    const [film, clip] = await Promise.all([SocialPost.findOne({ _id: watch.post }).lean(), SocialPost.findOne({ _id: watch.viaClip }).lean()]);
    const base = { key, watch: watch._id, film: watch.post, clip: watch.viaClip, maker: watch.payee, viewer: watch.viewer, sale: cents(sale), currency: watch.currency || '' };
    const skip = async (why, extra = {}) => { await ClipShare.create({ ...base, fan: (clip && clip.author) || watch.payee, percent: 0, amount: 0, status: 'skipped', why, ...extra }).catch(() => {}); return { status: 'skipped', why }; };
    if (!film || !clip || clip.removedAt || !clip.clipOf || !sameId(clip.clipOf.film, film._id)) return skip('not a clip of this film');
    const rules = rulesOf(film);
    if (!rules.allowed || !rules.agreed || !(rules.share > 0)) return skip('the maker has no clip share on');
    if (sameId(clip.author, watch.payee)) return skip('the clip is the maker\'s own');
    if (sameId(clip.author, watch.viewer)) return skip('the viewer posted the clip');
    const amount = Math.floor(Number(sale) * rules.share) / 100;
    if (!(amount >= 0.01)) return skip('the share is less than one paisa', { percent: rules.share });
    const fan = await User.findById(clip.author).lean();
    if (!fan) return skip('the clip\'s poster is gone');
    if ((await currencyOf(fan)) !== watch.currency) return skip('the clip\'s poster uses other money', { percent: rules.share });
    const referenceId = await newReference();
    try {
      const out = await withAtomicSession(async (session) => {
        const [row] = await ClipShare.create([{ ...base, fan: fan._id, percent: rules.share, amount, status: 'paid', referenceId }], { session });
        const moved = await moneyCore.move(session, {
          reason: 'clip_share', currency: watch.currency || null, moveKey: key,
          legs: [{ kind: 'user', id: String(watch.payee), amount: -amount }, { kind: 'user', id: String(fan._id), amount }],
        });
        await Transaction.create([{
          fromUserId: watch.payee, toUserId: fan._id, amount, currency: watch.currency || undefined, type: 'send', status: 'success', authMethod: 'mandate',
          note: `Clip share · ${titleOf(film)}`.slice(0, 200), referenceId,
          metadata: { kind: 'clip_share', idempotencyKey: key, film: String(film._id), clip: String(clip._id), watch: String(watch._id), percent: rules.share, sale: cents(sale) },
        }], { session });
        await ClipShare.updateOne({ _id: row._id }, { $set: { moveSeq: moved.seq } }, { session });
        return { status: 'paid', amount, referenceId, seq: moved.seq };
      });
      return out;
    } catch (e) {
      if (e && e.code === 11000) return { status: 'done' };
      await ClipShare.create({ ...base, key: `${key}:failed:${Date.now()}`, fan: fan._id, percent: rules.share, amount, status: 'failed', why: (e && e.message) || 'failed' }).catch(() => {});
      log.error('Clip share failed:', key, e && e.message);
      return { status: 'failed', why: e && e.message };
    }
  }

  // Paid films posted before fingerprints: a few a minute, on the leading copy.
  async function backfill(limit = 2) {
    const films = await SocialPost.find({ format: 'video', removedAt: null, 'pay.mode': { $in: ['second', 'once'] } }).select('_id author media').limit(200).lean();
    const have = new Set((await VideoPrint.find({ post: { $in: films.map((f) => f._id) } }).select('post').lean()).map((p) => String(p.post)));
    let n = 0;
    for (const f of films) { if (n >= limit) break; if (have.has(String(f._id))) continue; n++; await printFilm(f).catch((e) => log.error('Film fingerprint failed:', String(f._id), e && e.message)); }
    return n;
  }
  function start({ isLeader = () => require('./leader').isLeader(), everyMs = 60 * 1000 } = {}) {
    const t = setInterval(() => { if (isLeader()) backfill().catch(() => {}); }, everyMs);
    if (t.unref) t.unref();
    return () => clearInterval(t);
  }

  function mount(app, { requireAuth, writeLimit = (q, r, n) => n(), lookupLimit = (q, r, n) => n() }) {
    const send = (res, e) => {
      if (e instanceof ClipError) return res.status(e.status).json({ success: false, code: e.code, message: e.message });
      log.error('Film clips error:', e);
      return res.status(500).json({ success: false, message: 'Could not do that just now.' });
    };
    app.get('/api/social/posts/:id/clips', lookupLimit, requireAuth, async (req, res) => { try { return res.json({ success: true, ...(await filmView(req.authUser, req.params.id)) }); } catch (e) { return send(res, e); } });
    app.put('/api/social/posts/:id/clips', writeLimit, requireAuth, async (req, res) => { try { return res.json({ success: true, rules: await setRules(req.authUser, req.params.id, req.body || {}) }); } catch (e) { return send(res, e); } });
  }

  return { check, attach, linksFor, validVia, setRules, filmView, payShare, printFilm, backfill, start, mount };
}

module.exports = { createFilmClips, rulesOf, cleanRules, covered, ClipError, DEFAULTS, LIMITS };
