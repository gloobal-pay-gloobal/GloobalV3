// lib/social.js — GLOOBAL Social: posts, follows, likes and comments.
//
// Everyone here is a GLOOBAL account, so every post, like, follow and
// comment comes from a real, verified person (or a shop speaking as
// itself). There are no anonymous comments and no bought likes to filter
// out: an account that does not exist cannot like anything.
//
// Routes (all JSON; all but the media GET need a signed-in account):
//   POST   /api/social/media                { kind, mime, data } → { id }   a picture (≤700 KB) or a short video (≤8 MB)
//   GET    /api/social/media/:id?v=PASS     the bytes, for a signed-in viewer's pass, with Range
//   GET    /api/social/pass                 a 15-minute view pass for the signed-in account
//   GET    /api/social/activity             likes, comments and new followers for you, newest first (?count=1: just how many are new)
//   POST   /api/social/activity/seen        you opened it: what came before is no longer new
//   GET    /api/social/accounts             your social profiles (yourself, your shop side, each shop): on, posts, followers
//   POST   /api/social/on?as=               { on } turn the profile you act as on or off (each starts off)
//   POST   /api/social/posts                { media:[id], caption, topic, tags:[itemId] }
//   DELETE /api/social/posts/:id            your own post
//   GET    /api/social/feed?before=         people you follow, then more from everyone
//   GET    /api/social/explore?topic=&before=
//   GET    /api/social/hashtags?q=          the hashtags most used lately
//   GET    /api/social/stories              day-long statuses of your circle
//   GET    /api/social/search?q=
//   GET    /api/social/profile/:gloobalId?side=&before=
//   POST   /api/social/follow               { to, on }
//   POST   /api/social/posts/:id/like       { on }
//   GET    /api/social/posts/:id/comments
//   POST   /api/social/posts/:id/comments   { text }
//   DELETE /api/social/comments/:id         yours, or any on your post
//   POST   /api/social/posts/:id/report     { reason }
//   GET    /api/social/my-items             what your shops sell, to tag in a post
//   GET    /api/social/collections?post=    your collections of saved posts (has: this post is in it)
//   POST   /api/social/collections          { name, emoji }
//   PUT    /api/social/collections/:id      { name, emoji, shared }
//   DELETE /api/social/collections/:id      the collection (the posts stay saved)
//   POST   /api/social/collections/:id/posts { post, on } put a post in or take it out (in = saved)
//   GET    /api/social/collections/:id      yours, or one shared with a link
//   POST   /api/social/collections/:id/copy a shared one, saved as your own
//   POST   /api/social/shared/can           { to:[accountId] } who of these you may share with
//   POST   /api/social/posts/:id/share      { to:[accountId] } onto their Shared with me shelf (not a chat)
//   GET    /api/social/shared               what people shared with you, newest first (?count=1: how many are new)
//   POST   /api/social/shared/seen          you opened the shelf
//   DELETE /api/social/shared/:postId       take one off your shelf
//
// `?as=` acts as a shop you run, the same way Helloo does.
const mongoose = require('mongoose');
const ContentView = require('../models/ContentView');
const { recordShopVisit, shopVisitors } = require('./shopVisits');
const SocialSeen = require('../models/SocialSeen');
const SocialPost = require('../models/SocialPost');
const SocialMedia = require('../models/SocialMedia');
const SocialHighlight = require('../models/SocialHighlight');
const SocialCollection = require('../models/SocialCollection');
const SocialShare = require('../models/SocialShare');
const HellooSavedContact = require('../models/HellooSavedContact');
const HellooBlock = require('../models/HellooBlock');
const SocialLink = require('../models/SocialLink');
const SocialComment = require('../models/SocialComment');
const SocialCheer = require('../models/SocialCheer');
const SocialStoryView = require('../models/SocialStoryView');
const AdCampaign = require('../models/AdCampaign');
const AdView = require('../models/AdView');
const AdPrefs = require('../models/AdPrefs');
const Transaction = require('../models/Transaction');
const Notification = require('../models/Notification');
const boostPlaces = require('./boostPlaces');
const { accountCountryIso } = require('./accountCountry');
const CreatorItem = require('../models/CreatorItem');

const MEDIA_PATH = /^\/api\/social\/media\/?$/i;
const PHOTO_MAX = 700 * 1024;
const VIDEO_MAX = 8 * 1024 * 1024;
const TOPICS = ['food', 'learn', 'shops', 'sports', 'music', 'travel', 'fun', 'work'];
const HIDE_AFTER_REPORTS = 3;
const PAGE = 15;
const STORY_MS = 24 * 3600 * 1000;
// Boosting a post (15 Dec 2026, the founder): one fixed price per person who
// watches it to the end, by currency, set by GLOOBAL and shown openly. The
// money goes to the people who watch it, straight from the poster's
// balance, as Ads & Earn does (lib/ads.js); GLOOBAL keeps none of it.
const BOOST_PRICE = { INR: 0.5 };
const BOOST_MIN_PEOPLE = 100;
const BOOST_MAX = 100000;
const BOOST_DAYS = [1, 3, 7, 14];
const BOOST_KM = [2, 5, 10, 25, 50];
const BOOST_PACKS = [100, 250, 500, 1000];
const BOOST_AUDIENCE_DAYS = 30;
// The #words of a caption: letters and digits of any script, 2 to 30 long,
// lower-cased, the first ten.
function hashtagsOf(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/#([\p{L}\p{M}\p{N}_]{2,30})/gu)) { const t = m[1].toLowerCase(); if (!out.includes(t)) out.push(t); if (out.length >= 10) break; }
  return out;
}
const cleanTag = (v) => (hashtagsOf(`#${String(v || '').replace(/^#/, '')}`)[0] || '');

const oid = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const sameId = (a, b) => String(a) === String(b);
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What the bytes really are, from their first bytes — never the name or
// the type the phone claimed. SVG and anything else is refused.
function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'photo', mime: 'image/jpeg' };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { kind: 'photo', mime: 'image/png' };
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { kind: 'photo', mime: 'image/webp' };
  if (buf.toString('ascii', 4, 8) === 'ftyp') return { kind: 'video', mime: 'video/mp4' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { kind: 'video', mime: 'video/webm' };
  return null;
}

function createSocial({ User, rateLimit, windowMs, publicBase = '', people = null, viewPass = null, personCheckedUntil = null, verifiedHost = (req, res, next) => next(), setPhoto = null, currencyOf = async () => 'INR', checkPin = null, balanceOf = undefined, notify = null, clips = null }) {
  // ── ON THE PHONE (11 Dec 2026) ─────────────────────────────────────────
  // Likes (together, per post, with the post's photo), comments, mentions
  // and new followers become Helloo notifications (lib/hellooPushText.js).
  // notify: { send, faceFor, buttons, links, publicApi } from Helloo.
  const PushText = require('./hellooPushText');
  const { PICTURE_TTL_MS, ACTION_TTL_MS } = require('./pushLinks');
  const tellPhone = (to, payload) => { if (notify && notify.send) Promise.resolve(notify.send(to, Object.assign({ type: 'helloo_social' }, payload))).catch(() => {}); };
  const pushButtons = (list) => (notify && notify.buttons ? notify.buttons(list) : {});
  // A post's first photo, for ten minutes, for its own author's phone.
  const postPicture = (post) => {
    const first = post && (post.media || [])[0];
    if (!notify || !notify.links || !notify.publicApi || !first || first.kind !== 'photo') return '';
    return `${notify.publicApi}/api/social/push-media/${notify.links.sign('media', { m: String(first.id) }, PICTURE_TTL_MS)}`;
  };
  const faceFor = async (id, side) => (notify && notify.faceFor ? notify.faceFor(id, side === 'shop' ? 'shop' : 'self') : '');
  // Paying to watch a long video (lib/socialPay.js).
  const socialPayLib = require('./socialPay');
  const socialPay = socialPayLib.createSocialPay({ User, SocialPost, currencyOf, checkPin: checkPin || (async () => ({ ok: false, message: 'Paying is not set up here.' })), balanceOf, clips });
  // No open links (lib/viewPass.js): post and ad media opens only with a
  // signed-in account's pass.
  const sealed = viewPass ? require('./viewPass').requireViewPass(viewPass, User) : (req, res, next) => next();
  // people: Helloo's card maker ({ cardsFor, faced }), so a face here is the
  // same as in a chat — photo or emoji as the person chose, a shop's logo.
  const socialRead = rateLimit({ name: 'social-read', max: 600, windowMs });
  const socialWrite = rateLimit({ name: 'social-write', max: 120, windowMs });
  const socialUpload = rateLimit({ name: 'social-upload', max: 40, windowMs });
  const CARD = '_id symbolId fullName countryIso shopOwnerId socialOn socialProfile badge.tier creatorProfile.handle creatorProfile.handleFirst creatorProfile.handleLast';

  // Is this social profile on? Chosen → as chosen. Never chosen → on only
  // when it already has posts (from before profiles had to be turned on).
  const sideOf = (u, side) => (u && u.shopOwnerId ? 'shop' : side === 'shop' ? 'shop' : 'self');
  // A profile's bio and cover, for its page.
  const aboutOf = (u, side) => {
    const sp = (u && u.socialProfile && u.socialProfile[side === 'shop' || (u && u.shopOwnerId) ? 'shop' : 'self']) || {};
    return { bio: sp.bio || '', cover: sp.cover ? { id: String(sp.cover), url: `${publicBase}/api/social/media/${sp.cover}` } : null };
  };
  async function isOn(u, side) {
    const k = sideOf(u, side);
    const v = u && u.socialOn && u.socialOn[k];
    if (typeof v === 'boolean') return v;
    if (!u) return false;
    return Boolean(await SocialPost.exists(Object.assign({ author: u._id, removedAt: null }, u.shopOwnerId ? {} : { side: k })));
  }

  const shopNameOf = (u) => { const cp = (u && u.creatorProfile) || {}; return [cp.handleFirst, cp.handleLast].filter(Boolean).join(' ') || cp.handle || ''; };
  // A person is their own name; a shop is its shop name and handle, never
  // the owner's name.
  function cardOf(u, side) {
    if (!u) return null;
    // A person's own Social picture, when they chose one.
    const pic = (asShop) => { const id = !asShop && !u.shopOwnerId && u.socialProfile && u.socialProfile.self && u.socialProfile.self.picture; return id ? { picture: { id: String(id), url: `${publicBase}/api/social/media/${id}` } } : {}; };
    if (u.hellooCard) { const asShop = side === 'shop' && Boolean(u.hellooCard.handle); return Object.assign(people.faced(u.hellooCard, side === 'shop' ? 'shop' : 'self'), { side: asShop ? 'shop' : 'self' }, pic(asShop)); }
    const handle = (u.creatorProfile && u.creatorProfile.handle) || '';
    const shop = side === 'shop' && handle;
    return Object.assign({ accountId: String(u._id), gloobalId: u.symbolId || '', name: shop ? shopNameOf(u) : (u.fullName || ''), handle: shop ? handle : '', side: shop ? 'shop' : 'self', countryIso: u.countryIso || '' }, pic(Boolean(shop)));
  }
  const mediaUrl = (id) => `${publicBase}/api/social/media/${id}`;
  // The name a notification says: a shop's handle, else the person's name.
  async function whoName(id, side) {
    const c = cardOf((await cards([id])).get(String(id)), side || 'self');
    return (c && (c.handle || String(c.name || '').trim())) || 'Someone';
  }

  async function cards(ids) {
    const uniq = [...new Set(ids.map(String))].map(oid).filter(Boolean);
    if (people && uniq.length) {
      const m = await people.cardsFor(uniq);
      // What Social itself keeps about each one (on/off, its picture, whose
      // shop it is) rides along with the Helloo card.
      const own = new Map((await User.find({ _id: { $in: uniq } }).select('socialOn socialProfile shopOwnerId creatorProfile.handle').lean()).map((u) => [String(u._id), u]));
      return new Map([...(m.raw || m)].map(([k, c]) => { const o = own.get(String(k)) || {}; return [k, { _id: k, hellooCard: c, symbolId: c.gloobalId, socialOn: o.socialOn, socialProfile: o.socialProfile, shopOwnerId: o.shopOwnerId, creatorProfile: o.creatorProfile }]; }));
    }
    const users = uniq.length ? await User.find({ _id: { $in: uniq } }).select(CARD).lean() : [];
    return new Map(users.map((u) => [String(u._id), u]));
  }
  // Who I follow and who follows me, among these accounts — so every name
  // can carry the right button: Follow, Follow back or Following.
  // Faces, not accounts: { id, side }. A person and the shop on the same
  // account are two faces, followed apart.
  const faceKey = (id, side) => `${String(id)}:${side === 'shop' ? 'shop' : 'self'}`;
  const asFace = (me) => (me && me.side ? me : { id: me, side: 'self' });
  async function tiesOf(meIn, ids) {
    const me = asFace(meIn);
    const list = [...new Set((ids || []).map(String))].map(oid).filter(Boolean);
    if (!me.id || !list.length) return { following: new Set(), followsMe: new Set() };
    const [out, back] = await Promise.all([
      SocialLink.find({ kind: 'follow', from: me.id, fromSide: me.side, to: { $in: list } }).select('to toSide').lean(),
      SocialLink.find({ kind: 'follow', to: me.id, toSide: me.side, from: { $in: list } }).select('from fromSide').lean(),
    ]);
    return { following: new Set(out.map((l) => faceKey(l.to, l.toSide))), followsMe: new Set(back.map((l) => faceKey(l.from, l.fromSide))) };
  }
  const tied = (card, ties) => (card ? Object.assign(card, { following: ties.following.has(faceKey(card.accountId, card.side)), followsMe: ties.followsMe.has(faceKey(card.accountId, card.side)) }) : card);
  // Posts by the faces in a list of follows: a person's own posts for their
  // person side, the shop's for the shop side (a shop account is all shop).
  const postsOfFaces = (faces) => faces.map((f) => (f.side === 'shop' ? { author: f.id, side: { $ne: 'self' } } : { author: f.id, side: { $ne: 'shop' } }));
  // Mentions sent with a post or comment: at most ten, each a real profile
  // that is on Social, and each "@label" really in the text.
  async function mentionsIn(raw, text) {
    const list = (Array.isArray(raw) ? raw : []).slice(0, 10);
    const out = []; const seen = new Set();
    for (const m of list) {
      const id = oid(m && m.accountId);
      const label = String((m && m.label) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const side = m && m.side === 'shop' ? 'shop' : 'self';
      if (!id || !label || seen.has(String(id) + side) || !String(text || '').includes('@' + label)) continue;
      const u = await User.findById(id).select('_id shopOwnerId socialOn creatorProfile.handle').lean();
      if (!u || !(await isOn(u, side))) continue;
      seen.add(String(id) + side);
      out.push({ account: id, side: sideOf(u, side), label });
    }
    return out;
  }
  async function mentionsOut(rows) {
    const all = rows.flatMap((r) => r.mentions || []);
    if (!all.length) return () => [];
    const byId = await cards(all.map((m) => m.account));
    return (r) => (r.mentions || []).map((m) => { const c = cardOf(byId.get(String(m.account)), m.side); return c ? { label: m.label, accountId: c.accountId, gloobalId: c.gloobalId, side: c.side, name: c.name, handle: c.handle } : null; }).filter(Boolean);
  }
  async function postsOut(postsIn, meIn) {
    const meFace = asFace(meIn);
    const meId = meFace.id;
    let posts = postsIn;
    if (!posts.length) return [];
    const byId = await cards(posts.map((p) => p.author));
    const offRows = await User.find({ _id: { $in: [...new Set(posts.map((p) => String(p.author)))] }, $or: [{ 'socialOn.self': false }, { 'socialOn.shop': false }] }).select('_id shopOwnerId socialOn').lean();
    const off = new Map(offRows.map((u) => [String(u._id), u]));
    posts = posts.filter((p) => { const u = off.get(String(p.author)); return !u || u.socialOn[sideOf(u, p.side)] !== false || sameId(p.author, meId); });
    const [liked, reposted, saved] = await Promise.all([
      SocialLink.find({ kind: 'like', from: meId, to: { $in: posts.map((p) => p._id) } }).select('to').lean(),
      SocialLink.find({ kind: 'repost', from: meId, fromSide: meFace.side, to: { $in: posts.map((p) => p._id) } }).select('to').lean(),
      SocialLink.find({ kind: 'save', from: meId, to: { $in: posts.map((p) => p._id) } }).select('to').lean(),
    ]);
    const likedSet = new Set(liked.map((l) => String(l.to)));
    const repostedSet = new Set(reposted.map((l) => String(l.to)));
    const savedSet = new Set(saved.map((l) => String(l.to)));
    // Views: the different verified people who opened it (its first picture
    // or its video), never counting its author.
    const firsts = posts.map((p) => (p.media || [])[0] && p.media[0].id).filter(Boolean);
    const seenRows = firsts.length ? await ContentView.aggregate([
      { $match: { media: { $in: firsts } } },
      { $match: { $expr: { $ne: ['$viewer', '$owner'] } } },
      { $group: { _id: '$media', n: { $sum: 1 } } },
    ]).catch(() => []) : [];
    const views = new Map(seenRows.map((r) => [String(r._id), r.n]));
    const ties = await tiesOf(meFace, posts.map((p) => p.author));
    const mentioned = await mentionsOut(posts);
    // A reel's full video, while it is still up.
    const fullIds = posts.map((p) => p.fullVideo).filter(Boolean);
    const fullLive = new Set(fullIds.length ? (await SocialPost.find(visible({ _id: { $in: fullIds }, format: 'video' })).select('_id').lean()).map((x) => String(x._id)) : []);
    // What a post is selling right now: its tagged items that are still on
    // the shop's list and not marked sold out.
    const tagIds = posts.flatMap((p) => (p.tags || []).map((t) => t.itemId)).filter(Boolean);
    const onSale = new Set(tagIds.length ? (await CreatorItem.find({ _id: { $in: tagIds }, soldOut: { $ne: true } }).select('_id').lean()).map((x) => String(x._id)) : []);
    // A shop's question shows its most recent answer under it.
    const askIds = posts.filter((p) => p.format === 'ask' && p.commentCount).map((p) => p._id);
    const firstAnswers = new Map();
    if (askIds.length) {
      const ans = await SocialComment.aggregate([{ $match: { post: { $in: askIds }, removedAt: null } }, { $sort: { createdAt: -1 } }, { $group: { _id: '$post', c: { $first: '$$ROOT' } } }]);
      const who = await cards(ans.map((x) => x.c.author));
      for (const x of ans) firstAnswers.set(String(x._id), { text: x.c.text, by: cardOf(who.get(String(x.c.author)), x.c.side) });
    }
    // A status's numbers are its owner's alone (15 Dec 2026, the founder:
    // "only I should see the details of like, reply"). Anyone else gets
    // nothing but whether they liked it themselves.
    const hush = (p) => Boolean(p.story) && !sameId(p.author, meId);
    // A clip of someone's paid film: the film it links to.
    const filmLink = clips && clips.linksFor ? await clips.linksFor(posts) : () => null;
    return posts.map((p) => ({
      id: String(p._id),
      author: tied(cardOf(byId.get(String(p.author)), p.side), ties),
      media: (p.media || []).map((m) => ({ id: String(m.id), kind: m.kind, url: mediaUrl(m.id) })),
      caption: p.caption || '',
      topic: p.topic || '',
      hashtags: p.hashtags || [],
      mentions: mentioned(p),
      story: Boolean(p.story),
      format: p.format || ((p.media || [])[0] && p.media[0].kind === 'video' ? 'video' : 'post'),
      answer: p.format === 'ask' ? (firstAnswers.get(String(p._id)) || null) : undefined,
      fullVideo: p.fullVideo && fullLive.has(String(p.fullVideo)) ? String(p.fullVideo) : null,
      clipOf: filmLink(p),
      // Its price (free, per second, or once) and how long it runs.
      pay: socialPayLib.payOut(p),
      duration: Math.round(p.duration || 0),
      expiresAt: p.expiresAt || null,
      tags: (p.tags || []).map((t) => ({ itemId: String(t.itemId || ''), shop: t.shopSymbolId, title: t.title, price: t.price, currency: t.currency, live: onSale.has(String(t.itemId || '')) })),
      // Selling through this post now: the pay button shows only then.
      selling: (p.tags || []).some((t) => onSale.has(String(t.itemId || ''))),
      likes: hush(p) ? 0 : p.likeCount || 0,
      comments: hush(p) ? 0 : p.commentCount || 0,
      views: hush(p) ? 0 : views.get(String((p.media || [])[0] && p.media[0].id)) || 0,
      reposts: hush(p) ? 0 : p.repostCount || 0,
      saves: hush(p) ? 0 : p.saveCount || 0,
      liked: likedSet.has(String(p._id)),
      reposted: repostedSet.has(String(p._id)),
      saved: savedSet.has(String(p._id)),
      mine: sameId(p.author, meId),
      at: p.createdAt,
    })).filter((p) => p.author);
  }
  // What feeds, Explore and search may show: live posts, never a status.
  const visible = (extra = {}) => Object.assign({ removedAt: null, hiddenAt: null, takenBackAt: null, story: { $ne: true } }, extra);
  const beforeOf = (req) => { const d = req.query.before ? new Date(String(req.query.before)) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

  // ── THE SHOP SIDE IS SHOPS ONLY (14 Dec 2026, the founder) ──────────
  // On a shop's Soocial no person's own posts or profile appear anywhere:
  // For you, Explore, search, reels, hashtags. A shop post is one posted on
  // a shop side, or by a shop account (a shop account is all shop). The
  // other way, a shop's question to other shops ("ask") never shows on a
  // person's side.
  let shopAccountsCache = { at: 0, ids: [] };
  async function shopAccountIds() {
    if (Date.now() - shopAccountsCache.at < 5 * 60 * 1000) return shopAccountsCache.ids;
    const ids = await User.find({ shopOwnerId: { $ne: null } }).distinct('_id');
    shopAccountsCache = { at: Date.now(), ids };
    return ids;
  }
  const onShopSide = (req) => Boolean(req && req.socialFace && req.socialFace.side === 'shop');
  async function sideScope(req, q) {
    if (!onShopSide(req)) return { $and: [q, { format: { $ne: 'ask' } }] };
    return { $and: [q, { $or: [{ side: 'shop' }, { author: { $in: await shopAccountIds() } }] }] };
  }

  // How a shop is doing, from what is public or counted only in total:
  // here since when, followers gained and posts made in the last 30 days.
  // Never what it sold or to whom.
  const DAY = 864e5;
  async function shopGrowth(id, side = 'shop') {
    const monthAgo = new Date(Date.now() - 30 * DAY);
    const u = await User.findById(id).select('createdAt creatorProfile.category shopOwnerId').lean();
    const postSide = u && u.shopOwnerId ? {} : { side: 'shop' };
    const [followersMonth, postsMonth] = await Promise.all([
      SocialLink.countDocuments({ kind: 'follow', to: id, toSide: side, createdAt: { $gte: monthAgo } }),
      SocialPost.countDocuments(Object.assign({ author: id, removedAt: null, story: { $ne: true }, createdAt: { $gte: monthAgo } }, postSide)),
    ]);
    return { since: u && u.createdAt ? new Date(u.createdAt).getFullYear() : null, category: (u && u.creatorProfile && u.creatorProfile.category) || '', followersMonth, postsMonth };
  }

  // Hashtags shops are using more than usual: this week against the three
  // weeks before (a week's worth), used by at least two different shops.
  async function risingShopTags(req) {
    const since = new Date(Date.now() - 28 * DAY);
    const weekAgo = new Date(Date.now() - 7 * DAY);
    const rows = await SocialPost.find(visible(await sideScope(req, { 'hashtags.0': { $exists: true }, createdAt: { $gte: since } }))).select('hashtags author createdAt').sort({ createdAt: -1 }).limit(1500).lean();
    const t = new Map();
    for (const p of rows) for (const tag of p.hashtags || []) {
      const x = t.get(tag) || { week: 0, before: 0, who: new Set() };
      if (new Date(p.createdAt) >= weekAgo) { x.week += 1; x.who.add(String(p.author)); } else x.before += 1;
      t.set(tag, x);
    }
    return [...t.entries()].filter(([, x]) => x.week >= 2 && x.who.size >= 2).map(([tag, x]) => {
      const usual = x.before / 3;
      return { tag, posts: x.week, rise: usual > 0 ? Math.round((x.week / usual) * 10) / 10 : null };
    }).sort((a, b) => ((b.rise || 4) * b.posts) - ((a.rise || 4) * a.posts)).slice(0, 8);
  }

  // The shop side's Explore extras: rising hashtags, the makers behind
  // shops you do not follow yet (their own words, since when, how they are
  // growing), and what happens behind their counters (reels and videos).
  async function shopExploreFor(req) {
    const monthAgo = new Date(Date.now() - 30 * DAY);
    const follows = await SocialLink.find({ kind: 'follow', from: req.authUser._id, fromSide: req.socialFace.side }).select('to toSide').lean();
    const followed = new Set([faceKey(req.authUser._id, req.socialFace.side), ...follows.map((f) => faceKey(f.to, f.toSide))]);
    const recent = await SocialPost.find(visible(await sideScope(req, { createdAt: { $gte: monthAgo }, format: { $ne: 'ask' } }))).select('author side').sort({ createdAt: -1 }).limit(400).lean();
    const ids = [];
    for (const p of recent) { const k = faceKey(p.author, 'shop'); if (!followed.has(k) && !ids.includes(String(p.author))) ids.push(String(p.author)); if (ids.length >= 8) break; }
    const byId = await cards(ids);
    const ties = await tiesOf(req.socialFace, ids);
    const makers = [];
    for (const id of ids) {
      const u = byId.get(id); const card = cardOf(u, 'shop');
      if (!card) continue;
      makers.push(Object.assign(tied(card, ties), { story: aboutOf(u, 'shop').bio, shopNow: await shopGrowth(id, 'shop') }));
    }
    const behind = await SocialPost.find(visible(await sideScope(req, { format: { $in: ['reel', 'video'] }, createdAt: { $gte: new Date(Date.now() - 60 * DAY) } }))).sort({ likeCount: -1, createdAt: -1 }).limit(6).lean();
    return { talked: await risingShopTags(req), makers, behind: await postsOut(behind, req.socialFace) };
  }

  // Milestones of the shops a shop follows, from the last week: years on
  // GLOOBAL ("turned 2") and followers passing 100, 500, 1K, 5K, 10K.
  const FOLLOWER_MARKS = [100, 500, 1000, 5000, 10000, 50000, 100000];
  async function milestonesFor(req, follows) {
    const weekAgo = new Date(Date.now() - 7 * DAY);
    const shops = follows.filter((f) => f.toSide === 'shop').slice(0, 30);
    if (!shops.length) return [];
    const users = new Map((await User.find({ _id: { $in: shops.map((f) => f.to) } }).select('createdAt').lean()).map((u) => [String(u._id), u]));
    const found = [];
    for (const f of shops) {
      const u = users.get(String(f.to));
      if (u && u.createdAt) {
        const made = new Date(u.createdAt); const now = new Date();
        const years = now.getFullYear() - made.getFullYear();
        const day = new Date(now.getFullYear(), made.getMonth(), made.getDate());
        if (years >= 1 && day <= now && day >= weekAgo) found.push({ to: f.to, key: `years:${years}`, kind: 'years', n: years });
      }
      const [now, then] = await Promise.all([
        SocialLink.countDocuments({ kind: 'follow', to: f.to, toSide: 'shop' }),
        SocialLink.countDocuments({ kind: 'follow', to: f.to, toSide: 'shop', createdAt: { $lt: weekAgo } }),
      ]);
      const mark = FOLLOWER_MARKS.filter((m) => then < m && now >= m).pop();
      if (mark) found.push({ to: f.to, key: `followers:${mark}`, kind: 'followers', n: mark });
    }
    const shown = found.slice(0, 3);
    if (!shown.length) return [];
    const byId = await cards(shown.map((m) => m.to));
    const out = [];
    for (const m of shown) {
      const cheers = await SocialCheer.find({ shop: m.to, shopSide: 'shop', key: m.key }).sort({ createdAt: -1 }).limit(200).select('from fromSide').lean();
      const faces = await cards(cheers.slice(0, 3).map((c) => c.from));
      out.push({ key: m.key, kind: m.kind, n: m.n, shop: cardOf(byId.get(String(m.to)), 'shop'), story: aboutOf(byId.get(String(m.to)), 'shop').bio, cheers: cheers.length, cheered: cheers.some((c) => sameId(c.from, req.authUser._id) && c.fromSide === req.socialFace.side), cheerFaces: cheers.slice(0, 3).map((c) => cardOf(faces.get(String(c.from)), c.fromSide)).filter(Boolean) });
    }
    return out;
  }

  // A shop's question to other shops: words only (10 to 300 letters), on
  // the shop side, answered in its comments.
  async function postAsk(req, res) {
    if (req.socialSide !== 'shop' && !(req.authUser && req.authUser.shopOwnerId)) return res.status(403).json({ success: false, code: 'shops_only', message: 'Only a shop can ask other shops.' });
    const text = String((req.body || {}).caption || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim();
    if ([...text].length < 10) return res.status(400).json({ success: false, code: 'ask_short', message: 'Ask in a few more words.' });
    if ([...text].length > 300) return res.status(400).json({ success: false, code: 'ask_long', message: 'Keep the question to 300 letters.' });
    const topic = TOPICS.includes(String((req.body || {}).topic || '')) ? String(req.body.topic) : '';
    const post = await SocialPost.create({ author: req.authUser._id, side: 'shop', media: [], caption: text, hashtags: hashtagsOf(text), mentions: await mentionsIn((req.body || {}).mentions, text), format: 'ask', topic });
    const [out] = await postsOut([post.toObject()], req.socialFace);
    return res.json({ success: true, post: out });
  }

  // Follows from before faces: put each end on the side it was then (a shop
  // account is a shop; a person is themselves), and drop the old one-per-
  // account index so a person and their shop can be followed apart.
  let facesReady = null;
  function readyFaces() {
    if (facesReady) return facesReady;
    facesReady = (async () => {
      try {
        const idx = await SocialLink.collection.indexes().catch(() => []);
        if (idx.some((i) => i.name === 'kind_1_from_1_to_1')) await SocialLink.collection.dropIndex('kind_1_from_1_to_1').catch(() => {});
        const loose = { kind: 'follow', $or: [{ fromSide: { $exists: false } }, { toSide: { $exists: false } }] };
        if (!(await SocialLink.exists(loose))) return;
        const shopIds = (await User.find({ shopOwnerId: { $ne: null } }).select('_id').lean()).map((u) => u._id);
        await SocialLink.updateMany({ kind: 'follow', fromSide: { $exists: false }, from: { $in: shopIds } }, { $set: { fromSide: 'shop' } });
        await SocialLink.updateMany({ kind: 'follow', fromSide: { $exists: false } }, { $set: { fromSide: 'self' } });
        await SocialLink.updateMany({ kind: 'follow', toSide: { $exists: false }, to: { $in: shopIds } }, { $set: { toSide: 'shop' } });
        await SocialLink.updateMany({ kind: 'follow', toSide: { $exists: false } }, { $set: { toSide: 'self' } });
        await SocialLink.updateMany({ kind: { $ne: 'follow' }, fromSide: { $exists: false } }, { $set: { fromSide: 'self', toSide: 'self' } });
      } catch (e) { console.error('Social faces upgrade:', e.message); facesReady = null; }
    })();
    return facesReady;
  }

  function mount(app, baseAuth) {
    if (process.env.NODE_ENV !== 'test') setTimeout(() => { readyFaces(); }, 3000).unref?.();
    // Acting as a shop, as Helloo does: ?as=self, ?as=<own id>, or a shop
    // account this person runs.
    const requireAuth = (req, res, next) => baseAuth(req, res, async (err) => {
      if (err) return next(err);
      try {
        const owner = req.authUser;
        req.socialSide = 'self';
        const as = String(req.query.as || '');
        if (as && sameId(as, owner._id)) req.socialSide = owner.creatorProfile && owner.creatorProfile.handle ? 'shop' : 'self';
        else if (as && as !== 'self') {
          const shop = oid(as) ? await User.findOne({ _id: as, shopOwnerId: owner._id }) : null;
          if (!shop) return res.status(403).json({ success: false, code: 'not_your_shop', message: 'That shop is not yours.' });
          req.authUser = shop;
          req.socialSide = 'shop';
        }
        req.socialOwner = owner;
        // The face you are acting as, for follows.
        req.socialFace = { id: req.authUser._id, side: sideOf(req.authUser, req.socialSide) };
        return next();
      } catch (error) {
        return next(error);
      }
    });
    const fail = (res, where, error) => { console.error(`Social ${where} error:`, error); return res.status(500).json({ success: false, message: 'Something went wrong. Try again.' }); };
    // Posting, following, liking and commenting need this social profile on.
    const requireOn = async (req, res, next) => {
      try {
        if (await isOn(req.authUser, req.socialSide)) return next();
        return res.status(403).json({ success: false, code: 'social_off', message: 'Turn on this social profile first.' });
      } catch (error) { return next(error); }
    };

    // ── YOUR SOCIAL PROFILES ─────────────────────────────────────────
    // Each one (yourself, your shop side, each shop you run) with on/off,
    // posts and followers. Turned on one at a time, by choice.
    app.get('/api/social/accounts', socialRead, requireAuth, async (req, res) => {
      try {
        const owner = await User.findById(req.socialOwner._id).select(CARD).lean();
        const shops = await User.find({ shopOwnerId: owner._id }).select(CARD).lean();
        const rows = [['self', owner, 'self']];
        if (owner.creatorProfile && owner.creatorProfile.handle) rows.push([String(owner._id), owner, 'shop']);
        for (const sh of shops) rows.push([String(sh._id), sh, 'shop']);
        const accounts = {};
        await Promise.all(rows.map(async ([as, u, side]) => {
          const match = Object.assign({ author: u._id, removedAt: null, story: { $ne: true } }, u.shopOwnerId ? {} : { side });
          const [on, posts, followers] = await Promise.all([isOn(u, side), SocialPost.countDocuments(match), SocialLink.countDocuments({ kind: 'follow', to: u._id, toSide: side })]);
          accounts[as] = { on, posts, followers, badge: (u.badge && u.badge.tier) || 1 };
        }));
        return res.json({ success: true, accounts });
      } catch (error) { return fail(res, 'accounts', error); }
    });
    // ── EDIT YOUR SOCIAL PROFILE ─────────────────────────────────────
    // PUT /api/social/profile?as=  { bio?, cover? (media id | null), photo? (data URL | null) }
    // Bio: up to 150 letters, no links. Cover: a picture you just uploaded
    // through /api/social/media. Photo: kept once, as GLOOBAL's own photo
    // (yourself) or the shop's logo — the same picture everywhere.
    app.put('/api/social/profile', socialWrite, requireAuth, async (req, res) => {
      try {
        const body = req.body || {};
        const u = req.authUser;
        const k = sideOf(u, req.socialSide);
        const set = {};
        if (body.bio !== undefined) {
          const bio = String(body.bio || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
          if ([...bio].length > 150) return res.status(400).json({ success: false, code: 'bio_long', message: 'Keep it to 150 letters.' });
          if (/https?:|www\.|\.(com|in|net|org|io|app|link|ly)\b/i.test(bio)) return res.status(400).json({ success: false, code: 'bio_link', message: 'No links in your bio. People can message you on Helloo.' });
          set[`socialProfile.${k}.bio`] = bio;
        }
        let oldCover = null;
        if (body.cover !== undefined) {
          const current = u.socialProfile && u.socialProfile[k] && u.socialProfile[k].cover;
          if (body.cover === null) { set[`socialProfile.${k}.cover`] = null; oldCover = current; }
          else {
            const id = oid(body.cover);
            const m = id ? await SocialMedia.findOne({ _id: id, owner: u._id, post: null, ad: null }).select('_id kind').lean() : null;
            if (!m || m.kind !== 'photo') return res.status(400).json({ success: false, code: 'bad_cover', message: 'Pick a photo for your cover.' });
            await SocialMedia.updateOne({ _id: m._id }, { $set: { cover: true } });
            set[`socialProfile.${k}.cover`] = m._id;
            if (current && String(current) !== String(m._id)) oldCover = current;
          }
        }
        // Your own picture for Social (a person's side only): a photo from
        // your gallery, or null to go back to your GLOOBAL face.
        let oldPicture = null;
        if (body.picture !== undefined) {
          if (k !== 'self') return res.status(400).json({ success: false, code: 'shop_logo', message: 'A shop shows its logo.' });
          const current = u.socialProfile && u.socialProfile.self && u.socialProfile.self.picture;
          if (body.picture === null) { set['socialProfile.self.picture'] = null; oldPicture = current; }
          else {
            const id = oid(body.picture);
            const m = id ? await SocialMedia.findOne({ _id: id, owner: u._id, post: null, ad: null }).select('_id kind').lean() : null;
            if (!m || m.kind !== 'photo') return res.status(400).json({ success: false, code: 'bad_picture', message: 'Pick a photo for your picture.' });
            await SocialMedia.updateOne({ _id: m._id }, { $set: { cover: true } });
            set['socialProfile.self.picture'] = m._id;
            if (current && String(current) !== String(m._id)) oldPicture = current;
          }
        }
        if (body.photo !== undefined) {
          if (!setPhoto) return res.status(503).json({ success: false, message: 'Photos cannot be changed right now.' });
          const r = await setPhoto(u, k === 'shop' ? 'logo' : 'photo', body.photo);
          if (r && r.ok === false) return res.status(r.status || 400).json({ success: false, code: r.code, message: r.message });
        }
        if (Object.keys(set).length) await User.updateOne({ _id: u._id }, { $set: set });
        if (oldCover) SocialMedia.deleteOne({ _id: oldCover, owner: u._id, cover: true }).catch(() => {});
        if (oldPicture) SocialMedia.deleteOne({ _id: oldPicture, owner: u._id, cover: true }).catch(() => {});
        const fresh = await User.findById(u._id).select('socialProfile').lean();
        const pid = k === 'self' && fresh && fresh.socialProfile && fresh.socialProfile.self && fresh.socialProfile.self.picture;
        return res.json(Object.assign({ success: true, picture: pid ? { id: String(pid), url: `${publicBase}/api/social/media/${pid}` } : null }, aboutOf(fresh, k)));
      } catch (error) { return fail(res, 'profile edit', error); }
    });
    // ── HIGHLIGHTS ───────────────────────────────────────────────────
    // A few of your own past statuses, kept on your profile under a title.
    //   GET    /api/social/stories/archive?as=          your statuses, newest first (expired too)
    //   GET    /api/social/highlights/:gloobalId?side=  a profile's highlights
    //   GET    /api/social/highlights/item/:id          one highlight's statuses
    //   POST   /api/social/highlights?as=               { title, stories:[id] }
    //   PUT    /api/social/highlights/:id               { title?, stories? }
    //   DELETE /api/social/highlights/:id
    const liveStory = { story: true, removedAt: null, takenBackAt: null };
    const ownStories = async (u, side, ids) => {
      const want = (Array.isArray(ids) ? ids : []).slice(0, 100).map(oid).filter(Boolean);
      if (!want.length) return [];
      const rows = await SocialPost.find(Object.assign({ _id: { $in: want }, author: u._id }, liveStory, u.shopOwnerId ? {} : { side })).select('_id').lean();
      const ok = new Set(rows.map((r) => String(r._id)));
      return want.filter((x) => ok.has(String(x)));
    };
    const highlightOut = async (rows) => {
      const firsts = await SocialPost.find(Object.assign({ _id: { $in: rows.map((h) => h.stories[0]).filter(Boolean) } }, liveStory)).select('_id media').lean();
      const byId = new Map(firsts.map((p) => [String(p._id), p]));
      return rows.map((h) => {
        const f = byId.get(String(h.stories[0]));
        const m = f && f.media && f.media[0];
        return { id: String(h._id), title: h.title || '', count: (h.stories || []).length, cover: m ? { id: String(m.id), kind: m.kind, url: mediaUrl(m.id) } : null };
      });
    };
    app.get('/api/social/stories/archive', socialRead, requireAuth, async (req, res) => {
      try {
        const u = req.authUser; const side = sideOf(u, req.socialSide);
        const posts = await SocialPost.find(Object.assign({ author: u._id }, liveStory, u.shopOwnerId ? {} : { side })).sort({ createdAt: -1 }).limit(100).lean();
        return res.json({ success: true, stories: await postsOut(posts, req.socialFace) });
      } catch (error) { return fail(res, 'archive', error); }
    });
    app.get('/api/social/highlights/item/:id', socialRead, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const h = id ? await SocialHighlight.findById(id).lean() : null;
        if (!h) return res.status(404).json({ success: false, message: 'Not here any more.' });
        const owner = await User.findById(h.owner).select(CARD).lean();
        if (!sameId(h.owner, req.authUser._id) && !(await isOn(owner, h.side))) return res.status(404).json({ success: false, code: 'social_off', message: 'This profile is not on Soocial.' });
        const posts = await SocialPost.find(Object.assign({ _id: { $in: h.stories } }, liveStory, { hiddenAt: null })).lean();
        const order = new Map(h.stories.map((s, i) => [String(s), i]));
        posts.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));
        return res.json({ success: true, highlight: { id: String(h._id), title: h.title, mine: sameId(h.owner, req.authUser._id) }, stories: await postsOut(posts, req.socialFace) });
      } catch (error) { return fail(res, 'highlight', error); }
    });
    app.get('/api/social/highlights/:gloobalId', socialRead, requireAuth, async (req, res) => {
      try {
        const u = await User.findOne({ symbolId: String(req.params.gloobalId || '') }).select(CARD).lean();
        if (!u) return res.status(404).json({ success: false, message: 'No such account.' });
        const side = sideOf(u, req.query.side === 'shop' ? 'shop' : 'self');
        const own = sameId(u._id, req.authUser._id) || sameId(u.shopOwnerId, req.socialOwner && req.socialOwner._id);
        if (!own && !(await isOn(u, side))) return res.json({ success: true, highlights: [] });
        const rows = await SocialHighlight.find({ owner: u._id, side }).sort({ createdAt: 1 }).limit(50).lean();
        return res.json({ success: true, highlights: await highlightOut(rows.filter((h) => h.stories && h.stories.length)) });
      } catch (error) { return fail(res, 'highlights', error); }
    });
    app.post('/api/social/highlights', socialWrite, requireAuth, requireOn, async (req, res) => {
      try {
        const u = req.authUser; const side = sideOf(u, req.socialSide);
        const title = String((req.body || {}).title || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) || 'Highlights';
        const stories = await ownStories(u, side, (req.body || {}).stories);
        if (!stories.length) return res.status(400).json({ success: false, code: 'no_stories', message: 'Pick at least one of your statuses.' });
        if ((await SocialHighlight.countDocuments({ owner: u._id, side })) >= 50) return res.status(400).json({ success: false, code: 'too_many', message: 'You can keep up to 50 highlights.' });
        const h = await SocialHighlight.create({ owner: u._id, side, title, stories });
        const [out] = await highlightOut([h.toObject()]);
        return res.json({ success: true, highlight: out });
      } catch (error) { return fail(res, 'highlight create', error); }
    });
    app.put('/api/social/highlights/:id', socialWrite, requireAuth, async (req, res) => {
      try {
        const u = req.authUser; const id = oid(req.params.id);
        const h = id ? await SocialHighlight.findOne({ _id: id, owner: u._id }).lean() : null;
        if (!h) return res.status(404).json({ success: false, message: 'Not here any more.' });
        const set = {};
        if ((req.body || {}).title !== undefined) set.title = String(req.body.title || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) || 'Highlights';
        // One more status, from the status itself ("Highlight" while watching it).
        if ((req.body || {}).add !== undefined) { const [one] = await ownStories(u, h.side, [req.body.add]); if (!one) return res.status(400).json({ success: false, code: 'no_stories', message: 'That status is not yours.' }); if (!(h.stories || []).some((x) => sameId(x, one))) { if ((h.stories || []).length >= 100) return res.status(400).json({ success: false, code: 'too_many', message: 'A highlight keeps up to 100 statuses.' }); set.stories = [...(h.stories || []), one]; } }
        if ((req.body || {}).stories !== undefined) { const st = await ownStories(u, h.side, req.body.stories); if (!st.length) return res.status(400).json({ success: false, code: 'no_stories', message: 'Keep at least one status, or delete the highlight.' }); set.stories = st; }
        await SocialHighlight.updateOne({ _id: h._id }, { $set: set });
        const [out] = await highlightOut([Object.assign({}, h, set)]);
        return res.json({ success: true, highlight: out });
      } catch (error) { return fail(res, 'highlight edit', error); }
    });
    app.delete('/api/social/highlights/:id', socialWrite, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        await SocialHighlight.deleteOne({ _id: id, owner: req.authUser._id });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'highlight delete', error); }
    });
    // Turn the profile you are acting as (?as=) on or off.
    app.post('/api/social/on', socialWrite, requireAuth, async (req, res) => {
      try {
        const on = (req.body || {}).on === true;
        const k = sideOf(req.authUser, req.socialSide);
        await User.updateOne({ _id: req.authUser._id }, { $set: { [`socialOn.${k}`]: on } });
        return res.json({ success: true, on });
      } catch (error) { return fail(res, 'on', error); }
    });

    // ── MEDIA ─────────────────────────────────────────────────────────
    const mediaParser = require('express').json({ limit: '12mb' });
    // Hosted only under a verified GLOOBAL ID (lib/verifiedId.js).
    app.post('/api/social/media', socialUpload, requireAuth, requireOn, verifiedHost, mediaParser, async (req, res) => {
      try {
        const raw = String((req.body && req.body.data) || '').replace(/^data:[^;]+;base64,/, '');
        const buf = raw ? Buffer.from(raw, 'base64') : null;
        const what = sniff(buf);
        if (!what) return res.status(400).json({ success: false, code: 'bad_media', message: 'That file is not a picture or a video we can show.' });
        if (what.kind === 'photo' && buf.length > PHOTO_MAX) return res.status(413).json({ success: false, code: 'too_big', message: 'That picture is too big.' });
        if (what.kind === 'video' && buf.length > VIDEO_MAX) return res.status(413).json({ success: false, code: 'too_big', message: 'Videos can be up to 8 MB for now.' });
        // Uploads nobody used within a day are cleared as new ones arrive.
        SocialMedia.deleteMany({ owner: req.authUser._id, post: null, ad: null, cover: { $ne: true }, createdAt: { $lt: new Date(Date.now() - 864e5) } }).catch(() => {});
        const m = await SocialMedia.create({ owner: req.authUser._id, kind: what.kind, mime: what.mime, size: buf.length, data: buf });
        return res.json({ success: true, id: String(m._id), kind: what.kind, url: mediaUrl(m._id) });
      } catch (error) { return fail(res, 'media upload', error); }
    });
    // Public, like any post: a picture in a feed is an <img>, which sends no
    // sign-in. Only media that belongs to a live post is served.
    // ── ACTIVITY (the heart) ────────────────────────────────────────────
    // What happened to you on Social: who liked or commented on your posts
    // and who started following you. Never your own doings.
    async function activityOf(me, since, limit, meSide = 'self') {
      const posts = await SocialPost.find({ author: me, removedAt: null }).sort({ createdAt: -1 }).limit(300).select('media caption story').lean();
      const postIds = posts.map((p) => p._id);
      const after = since ? { createdAt: { $gt: since } } : {};
      // Posts and comments by others that mention me.
      const [inPosts, inComments] = await Promise.all([
        SocialPost.find(Object.assign({ 'mentions.account': me, author: { $ne: me }, removedAt: null, hiddenAt: null, takenBackAt: null }, after)).sort({ createdAt: -1 }).limit(limit).select('author media caption createdAt').lean(),
        SocialComment.find(Object.assign({ 'mentions.account': me, author: { $ne: me }, removedAt: null }, after)).sort({ createdAt: -1 }).limit(limit).lean(),
      ]);
      const [likes, comments, follows] = await Promise.all([
        postIds.length ? SocialLink.find(Object.assign({ kind: 'like', to: { $in: postIds }, from: { $ne: me } }, after)).sort({ createdAt: -1 }).limit(limit).lean() : [],
        postIds.length ? SocialComment.find(Object.assign({ post: { $in: postIds }, author: { $ne: me }, removedAt: null }, after)).sort({ createdAt: -1 }).limit(limit).lean() : [],
        SocialLink.find(Object.assign({ kind: 'follow', to: me, toSide: meSide }, after)).sort({ createdAt: -1 }).limit(limit).lean(),
      ]);
      // The posts those mentions sit on, for their thumbnails.
      const extraIds = [...inPosts.map((p) => p._id), ...inComments.map((c) => c.post)].filter((id) => !postIds.some((x) => sameId(x, id)));
      if (extraIds.length) posts.push(...await SocialPost.find({ _id: { $in: extraIds }, removedAt: null }).select('media caption story').lean());
      return { posts, rows: [
        ...likes.map((l) => ({ type: 'like', who: l.from, post: l.to, at: l.createdAt })),
        ...comments.map((c) => ({ type: 'comment', who: c.author, post: c.post, at: c.createdAt, text: c.text })),
        ...follows.map((f) => ({ type: 'follow', who: f.from, side: f.fromSide, at: f.createdAt })),
        ...inPosts.map((p) => ({ type: 'mention', who: p.author, post: p._id, at: p.createdAt, text: (p.caption || '').slice(0, 120) })),
        // A comment on my own post that mentions me already shows as a comment.
        ...inComments.filter((c) => !postIds.some((id) => sameId(id, c.post))).map((c) => ({ type: 'mention', who: c.author, post: c.post, at: c.createdAt, text: c.text, inComment: true })),
      ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, limit) };
    }
    app.get('/api/social/activity', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser._id;
        const seen = await SocialSeen.findOne({ user: me }).lean();
        const seenAt = seen && seen.activityAt ? seen.activityAt : null;
        if (req.query.count) {
          const { rows } = await activityOf(me, seenAt, 99, req.socialFace.side);
          return res.json({ success: true, unread: rows.length });
        }
        const { posts, rows } = await activityOf(me, null, 60, req.socialFace.side);
        const byId = await cards(rows.map((r) => r.who));
        const postOf = new Map(posts.map((p) => [String(p._id), p]));
        const actTies = await tiesOf(req.socialFace, rows.map((r) => r.who));
        const items = rows.map((r) => {
          const p = r.post ? postOf.get(String(r.post)) : null;
          const first = p && (p.media || [])[0];
          return {
            type: r.type, at: r.at, text: r.text || '',
            who: tied(cardOf(byId.get(String(r.who)), r.side || 'self'), actTies),
            post: p ? { id: String(p._id), story: Boolean(p.story), caption: (p.caption || '').slice(0, 80), media: first ? { id: String(first.id), kind: first.kind, url: mediaUrl(first.id) } : null } : null,
            followingBack: r.type === 'follow' ? actTies.following.has(faceKey(r.who, r.side)) : undefined,
            fresh: !seenAt || new Date(r.at) > new Date(seenAt),
          };
        }).filter((i) => i.who);
        return res.json({ success: true, items, unread: items.filter((i) => i.fresh).length });
      } catch (error) { return fail(res, 'activity', error); }
    });
    app.post('/api/social/activity/seen', socialWrite, requireAuth, async (req, res) => {
      try {
        await SocialSeen.updateOne({ user: req.authUser._id }, { $set: { activityAt: new Date() } }, { upsert: true });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'activity seen', error); }
    });

    // A view pass for the signed-in account (lib/viewPass.js).
    app.get('/api/social/pass', socialRead, requireAuth, async (req, res) => {
      if (!viewPass) return res.status(503).json({ success: false, message: 'Not available.' });
      res.set('Cache-Control', 'no-store');
      // Only within five minutes of the phone's fingerprint / face check
      // (lib/viewCheck.js): every view belongs to a real, checked person.
      const until = personCheckedUntil ? await personCheckedUntil(req.authUser._id) : null;
      if (personCheckedUntil && !until) return res.status(403).json({ success: false, code: 'person_check', message: "Confirm it's you with fingerprint / Face ID to see photos and videos." });
      return res.json({ success: true, ...viewPass.issue(req.authUser._id, until) });
    });
    // A profile's picture or cover, for a signed-in account, with no
    // "Confirm it's you" first: it is a face beside a name, like the GLOOBAL
    // photo in a chat, not a post. Sent as data inside the signed-in
    // request, so it is still no open link. Nothing else is served here.
    // A post's photo for its author's phone notification: a signed link good
    // for ten minutes and this one photo (lib/pushLinks.js).
    app.get('/api/social/push-media/:token', socialRead, async (req, res) => {
      try {
        const t = notify && notify.links ? notify.links.read('media', req.params.token) : null;
        const id = t ? oid(t.m) : null;
        const m = id ? await SocialMedia.findById(id).select('kind mime data post').lean() : null;
        const post = m && m.post ? await SocialPost.findById(m.post).select('removedAt takenBackAt').lean() : null;
        if (!m || m.kind !== 'photo' || !post || post.removedAt || post.takenBackAt) return res.status(404).end();
        res.set('Cache-Control', 'private, max-age=600');
        res.set('Cross-Origin-Resource-Policy', 'cross-origin');
        return res.type(m.mime || 'image/jpeg').send(Buffer.from(m.data.buffer || m.data));
      } catch (error) { return res.status(500).end(); }
    });
    app.get('/api/social/media/:id/face', socialRead, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const m = id ? await SocialMedia.findById(id).select('kind mime data cover post ad').lean() : null;
        if (!m || !m.cover || m.post || m.ad || m.kind !== 'photo') return res.status(404).json({ success: false, message: 'Not found.' });
        const buf = Buffer.from(m.data.buffer || m.data);
        res.set('Cache-Control', 'private, max-age=300');
        return res.json({ success: true, data: `data:${m.mime};base64,${buf.toString('base64')}` });
      } catch (error) { return fail(res, 'profile picture', error); }
    });
    app.get('/api/social/media/:id', socialRead, sealed, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const m = id ? await SocialMedia.findById(id).lean() : null;
        const m0id = m ? m._id : null;
        const post = m && m.post ? await SocialPost.findById(m.post).select('removedAt takenBackAt story expiresAt').lean() : null;
        if (post && post.story && post.expiresAt && new Date(post.expiresAt).getTime() < Date.now() && !(await SocialHighlight.exists({ stories: post._id }))) return res.status(404).json({ success: false, message: 'Not here any more.' });
        // Served while it belongs to a live post, or to an ad.
        if (!m || !((post && !post.removedAt && !post.takenBackAt) || m.ad || m.cover)) return res.status(post && post.takenBackAt ? 410 : 404).json({ success: false, code: post && post.takenBackAt ? 'taken_back' : 'gone', message: post && post.takenBackAt ? 'Taken back by its owner.' : 'Not here any more.' });
        // A priced video plays only for someone who may watch it now: its
        // maker, a buyer within their time, or a per-second session still
        // running (lib/socialPay.js). Its link alone is not enough.
        if (post && m.kind === 'video') {
          const full = await SocialPost.findById(post._id).select('author pay').lean();
          if (socialPayLib.isPriced(full)) {
            const access = await socialPay.accessFor(full, req.viewerId || null);
            if (!access.ok) return res.status(402).json({ success: false, code: 'video_needs_payment', message: 'This video has a price. Open it in GLOOBAL to watch.' });
          }
        }
        const buf = Buffer.from(m.data.buffer || m.data);
        // Written down: this verified person opened it (My data counts them).
        if (req.viewerId && m0id) ContentView.updateOne({ media: m0id, viewer: req.viewerId }, { $inc: { count: 1 }, $set: { lastAt: new Date(), owner: m && m.owner }, $setOnInsert: { kind: 'social' } }, { upsert: true }).catch(() => {});
        res.set('Content-Type', m.mime);
        // Kept only by the viewer's own phone, for minutes, not a year: no
        // shared cache holds it (no open links), and taking a post back
        // reaches the people who already opened it (My data).
        res.set('Cache-Control', 'private, max-age=300');
        res.set('Accept-Ranges', 'bytes');
        // Shown, not saved as a file: never served as a download.
        res.set('Content-Disposition', 'inline');
        res.set('Cross-Origin-Resource-Policy', 'cross-origin');
        const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
        if (range) {
          let start = range[1] ? parseInt(range[1], 10) : 0;
          let end = range[2] ? parseInt(range[2], 10) : buf.length - 1;
          if (!range[1] && range[2]) { start = Math.max(0, buf.length - parseInt(range[2], 10)); end = buf.length - 1; }
          if (start >= buf.length || end < start) { res.set('Content-Range', `bytes */${buf.length}`); return res.status(416).end(); }
          end = Math.min(end, buf.length - 1);
          res.set('Content-Range', `bytes ${start}-${end}/${buf.length}`);
          res.set('Content-Length', String(end - start + 1));
          return res.status(206).end(buf.subarray(start, end + 1));
        }
        res.set('Content-Length', String(buf.length));
        return res.end(buf);
      } catch (error) { return fail(res, 'media', error); }
    });

    // ── POSTS ─────────────────────────────────────────────────────────
    // A full video of yours (this profile, still up) to connect a reel to.
    async function ownVideo(meId, side, raw) {
      const id = oid(raw);
      if (!id) return null;
      const v = await SocialPost.findOne(visible({ _id: id, author: meId, side, format: 'video' })).select('_id').lean();
      return v ? v._id : null;
    }
    // Your videos, newest first: to pick the one a reel came from.
    app.get('/api/social/my-videos', socialRead, requireAuth, async (req, res) => {
      try {
        const rows = await SocialPost.find(visible({ author: req.authUser._id, side: req.socialFace.side, format: 'video' })).sort({ createdAt: -1 }).limit(40).lean();
        return res.json({ success: true, videos: await postsOut(rows, req.socialFace) });
      } catch (error) { return fail(res, 'my videos', error); }
    });
    // Connect one of your reels to its full video (or take it off: null).
    app.put('/api/social/posts/:id/full-video', socialWrite, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const reel = id ? await SocialPost.findOne({ _id: id, author: req.authUser._id, format: 'reel', removedAt: null }) : null;
        if (!reel) return res.status(404).json({ success: false, message: 'That reel is not yours.' });
        const raw = (req.body || {}).video;
        const video = raw ? await ownVideo(req.authUser._id, reel.side || 'self', raw) : null;
        if (raw && !video) return res.status(400).json({ success: false, code: 'bad_video', message: 'Pick one of your own videos on this profile.' });
        await SocialPost.updateOne({ _id: reel._id }, { $set: { fullVideo: video } });
        return res.json({ success: true, fullVideo: video ? String(video) : null });
      } catch (error) { return fail(res, 'full video', error); }
    });

    app.post('/api/social/posts', socialWrite, requireAuth, requireOn, async (req, res) => {
      try {
        const me = req.authUser;
        const body = req.body || {};
        const ids = (Array.isArray(body.media) ? body.media : []).slice(0, 10).map(oid).filter(Boolean);
        // A shop's question to other shops: words only, on the shop side.
        if (body.format === 'ask') return postAsk(req, res);
        if (!ids.length) return res.status(400).json({ success: false, code: 'no_media', message: 'Add a picture or a video.' });
        const media = await SocialMedia.find({ _id: { $in: ids }, owner: me._id, post: null }).select('_id kind').lean();
        if (media.length !== ids.length) return res.status(400).json({ success: false, code: 'bad_media', message: 'Some of those uploads are not yours or are already used.' });
        const story = body.story === true;
        if (story && media.length > 1) return res.status(400).json({ success: false, code: 'one_status', message: 'A status is one picture or one video.' });
        const videos = media.filter((m) => m.kind === 'video').length;
        // Reel or video: exactly one video. A post: pictures (or, from older
        // apps, one video).
        const format = story ? 'post' : ['reel', 'video'].includes(body.format) ? body.format : 'post';
        if (format !== 'post' && (media.length !== 1 || videos !== 1)) return res.status(400).json({ success: false, code: 'one_video', message: format === 'reel' ? 'A reel is one short video.' : 'A video post is one video.' });
        if (videos > 1 || (videos && media.length > 1)) return res.status(400).json({ success: false, code: 'one_video', message: 'A post is up to 10 pictures, or one video.' });
        const order = new Map(ids.map((id, i) => [String(id), i]));
        media.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));
        const topic = TOPICS.includes(String(body.topic || '')) ? String(body.topic) : '';
        // Tags: things from the poster's own shops only.
        const mine = [me.symbolId];
        if (!me.shopOwnerId) (await User.find({ shopOwnerId: me._id }).select('symbolId').lean()).forEach((s) => mine.push(s.symbolId));
        const tagIds = (Array.isArray(body.tags) ? body.tags : []).slice(0, 5).map(oid).filter(Boolean);
        const items = tagIds.length ? await CreatorItem.find({ _id: { $in: tagIds }, ownerSymbolId: { $in: mine } }).select('_id ownerSymbolId title price currency').lean() : [];
        const side = req.socialSide === 'shop' ? 'shop' : 'self';
        const fullVideo = format === 'reel' ? await ownVideo(me._id, side, body.fullVideo) : null;
        // A long video may carry a price (lib/socialPay.js); everything else
        // is free.
        let pay = { mode: 'free' };
        if (format === 'video' && body.pay && body.pay.mode && body.pay.mode !== 'free') {
          const cleaned = socialPayLib.cleanPay(body.pay, { currency: await currencyOf(me) });
          if (cleaned.error) return res.status(400).json({ success: false, code: 'bad_price', message: cleaned.error });
          pay = cleaned.pay;
        }
        const duration = videos ? Math.max(0, Math.min(socialPayLib.WATCH_MAX_SECONDS, Math.round(Number(body.duration) || 0))) : 0;
        // A video is checked against paid films' fingerprints first
        // (lib/filmClips.js): a copy of one is refused; an allowed clip
        // gets its "Watch the full film" link.
        let clipVerdict = null;
        if (videos && clips && clips.check) {
          clipVerdict = await clips.check({ mediaId: media.find((m) => m.kind === 'video')._id, author: me._id, format });
          if (!clipVerdict.ok) return res.status(409).json({ success: false, code: clipVerdict.code, message: clipVerdict.message, film: clipVerdict.film || null });
        }
        const post = await SocialPost.create({
          fullVideo,
          pay,
          duration,
          author: me._id,
          side,
          media: media.map((m) => ({ id: m._id, kind: m.kind })),
          caption: String(body.caption || '').slice(0, 2200),
          hashtags: hashtagsOf(body.caption),
          mentions: await mentionsIn(body.mentions, String(body.caption || '').slice(0, 2200)),
          story,
          format,
          expiresAt: story ? new Date(Date.now() + STORY_MS) : null,
          topic: story ? '' : topic,
          tags: items.map((it) => ({ itemId: it._id, shopSymbolId: it.ownerSymbolId, title: it.title, price: it.price, currency: it.currency })),
        });
        await SocialMedia.updateMany({ _id: { $in: ids }, owner: me._id }, { $set: { post: post._id } });
        if (clipVerdict && clips.attach) await clips.attach(post, clipVerdict).catch((e) => console.error('Keeping a video fingerprint failed:', e && e.message));
        const [out] = await postsOut([clipVerdict && clipVerdict.clipOf ? Object.assign(post.toObject(), { clipOf: clipVerdict.clipOf }) : post.toObject()], req.socialFace);
        return res.json({ success: true, post: out });
      } catch (error) { return fail(res, 'post', error); }
    });
    // One post by its id — opened from a chat it was sent in, or from Activity.
    app.get('/api/social/posts/:id', socialRead, requireAuth, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        const [out] = await postsOut([post.toObject ? post.toObject() : post], req.socialFace);
        if (!out || (out.story && !out.mine)) return res.status(404).json({ success: false, message: 'That post is gone.' });
        return res.json({ success: true, post: out });
      } catch (error) { return fail(res, 'post', error); }
    });
    app.delete('/api/social/posts/:id', socialWrite, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const post = id ? await SocialPost.findOne({ _id: id, author: req.authUser._id, removedAt: null }) : null;
        if (!post) return res.status(404).json({ success: false, message: 'That post is not yours or is gone.' });
        post.removedAt = new Date();
        await post.save();
        await SocialMedia.deleteMany({ post: post._id });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'delete', error); }
    });

    // ── FEED ──────────────────────────────────────────────────────────
    // People you follow (and you) first, newest first; when that runs out,
    // more from everyone, marked as suggested.
    app.get('/api/social/feed', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const before = beforeOf(req);
        const follows = await SocialLink.find({ kind: 'follow', from: me._id, fromSide: req.socialFace.side }).select('to toSide').lean();
        const circleOr = postsOfFaces([req.socialFace, ...follows.map((f) => ({ id: f.to, side: f.toSide }))]);
        const when = before ? { createdAt: { $lt: before } } : {};
        const own = await SocialPost.find(visible(await sideScope(req, Object.assign({ $or: circleOr }, when)))).sort({ createdAt: -1 }).limit(PAGE).lean();
        let more = [];
        if (own.length < PAGE && !req.query.circleOnly) {
          more = await SocialPost.find(visible(await sideScope(req, Object.assign({ $nor: circleOr }, req.query.moreBefore ? { createdAt: { $lt: new Date(String(req.query.moreBefore)) } } : {})))).sort({ createdAt: -1 }).limit(PAGE - own.length).lean();
        }
        // What the people you follow shared again: in among their own posts,
        // marked with who shared it.
        const followFaces = follows.map((f) => ({ from: f.to, fromSide: f.toSide }));
        const repostLinks = followFaces.length ? await SocialLink.find(Object.assign({ kind: 'repost', $or: followFaces }, when)).sort({ createdAt: -1 }).limit(PAGE).lean() : [];
        const repostPosts = repostLinks.length ? await SocialPost.find(visible(await sideScope(req, { _id: { $in: repostLinks.map((l) => l.to) } }))).lean() : [];
        const repostOut = await postsOut(repostPosts, req.socialFace);
        const sharerCards = await cards(repostLinks.map((l) => l.from));
        const shown = new Set(own.map((p) => String(p._id)));
        const shared = [];
        for (const l of repostLinks) {
          const po = repostOut.find((x) => x.id === String(l.to));
          if (!po || shown.has(po.id) || po.mine) continue;
          shown.add(po.id);
          shared.push(Object.assign({}, po, { repostedBy: cardOf(sharerCards.get(String(l.from)), l.fromSide), repostedAt: l.createdAt }));
        }
        const mine = await postsOut(own, req.socialFace);
        const merged = [...mine, ...shared].sort((a, b) => new Date(b.repostedAt || b.at) - new Date(a.repostedAt || a.at));
        const posts = [...merged, ...(await postsOut(more, req.socialFace)).map((p) => Object.assign(p, { suggested: true }))];
        // At most one boosted post a page, after the third post.
        // (Already on the page: it is marked there instead.)
        const boosted = await boostFor(req, new Set()).catch(() => null);
        const at = boosted ? posts.findIndex((p) => p.id === boosted.id) : -1;
        if (boosted && at >= 0) posts[at] = Object.assign(posts[at], { boost: boosted.boost });
        else if (boosted) posts.splice(Math.min(3, posts.length), 0, boosted);
        // The shop side's first page also carries the milestones of the
        // shops it follows ("turned 2", "1,000 followers").
        const extra = onShopSide(req) && !before ? { milestones: await milestonesFor(req, follows) } : {};
        return res.json(Object.assign({ success: true, posts, before: own.length ? own[own.length - 1].createdAt : null, moreBefore: more.length ? more[more.length - 1].createdAt : null, end: own.length < PAGE && more.length < PAGE - own.length }, extra));
      } catch (error) { return fail(res, 'feed', error); }
    });

    // ── HASHTAGS ──────────────────────────────────────────────────────
    // The hashtags most used lately (the last 600 posts), optionally those
    // starting with what is typed: to pick from when posting, and to find by.
    async function popularTags(prefix, limit, req) {
      const rows = await SocialPost.find(visible(req ? await sideScope(req, { 'hashtags.0': { $exists: true } }) : { 'hashtags.0': { $exists: true } })).select('hashtags').sort({ createdAt: -1 }).limit(600).lean();
      const n = new Map();
      for (const p of rows) for (const t of p.hashtags || []) if (!prefix || t.startsWith(prefix)) n.set(t, (n.get(t) || 0) + 1);
      return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([tag, posts]) => ({ tag, posts }));
    }
    app.get('/api/social/hashtags', socialRead, requireAuth, async (req, res) => {
      try {
        return res.json({ success: true, tags: await popularTags(cleanTag(req.query.q), 20, req) });
      } catch (error) { return fail(res, 'hashtags', error); }
    });

    // ── STATUS ────────────────────────────────────────────────────────
    // The day-long statuses you may see: your own, those of the people you
    // follow, and those of the people who follow you. Newest people first,
    // each person's in the order they were posted.
    app.get('/api/social/stories', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const [out, inn] = await Promise.all([SocialLink.find({ kind: 'follow', from: me._id, fromSide: req.socialFace.side }).select('to toSide').lean(), SocialLink.find({ kind: 'follow', to: me._id, toSide: req.socialFace.side }).select('from fromSide').lean()]);
        const circleOr = postsOfFaces([req.socialFace, ...out.map((l) => ({ id: l.to, side: l.toSide })), ...inn.map((l) => ({ id: l.from, side: l.fromSide }))]);
        const posts = await SocialPost.find({ $or: circleOr, story: true, removedAt: null, hiddenAt: null, takenBackAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: 1 }).limit(300).lean();
        const shown = await postsOut(posts, req.socialFace);
        const groups = new Map();
        for (const p of shown) { const k = `${p.author.accountId}:${p.author.side}`; if (!groups.has(k)) groups.set(k, { author: p.author, mine: p.mine, items: [], last: p.at }); const g = groups.get(k); g.items.push(p); g.last = p.at; }
        const people = [...groups.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || new Date(b.last) - new Date(a.last));
        return res.json({ success: true, people });
      } catch (error) { return fail(res, 'stories', error); }
    });

    // ── WHO WATCHED, LIKED AND REPLIED (15 Dec 2026, the founder) ──────
    // A status records each person (or shop) who watches it, once. Its
    // owner sees them, newest first, with a heart for a like and the words
    // of any reply. Replies are private: only the owner reads them (a
    // reply is a comment on the status, and GET comments on a status
    // shows the owner everything and anyone else only their own).
    const liveStoryOf = async (req, res) => {
      const id = oid(req.params.id);
      const st = id ? await SocialPost.findOne({ _id: id, story: true, removedAt: null, hiddenAt: null, takenBackAt: null }).lean() : null;
      if (!st) { res.status(404).json({ success: false, message: 'That status is gone.' }); return null; }
      return st;
    };
    app.post('/api/social/stories/:id/seen', socialWrite, requireAuth, async (req, res) => {
      try {
        const st = await liveStoryOf(req, res);
        if (!st) return undefined;
        const me = req.authUser;
        if (sameId(st.author, me._id) || sameId(st.author, req.socialOwner && req.socialOwner._id)) return res.json({ success: true, own: true });
        if (st.expiresAt && new Date(st.expiresAt) < new Date()) return res.json({ success: true, gone: true });
        await SocialStoryView.updateOne({ story: st._id, viewer: me._id, viewerSide: req.socialFace.side }, { $setOnInsert: { story: st._id, owner: st.author, viewer: me._id, viewerSide: req.socialFace.side } }, { upsert: true });
        return res.json({ success: true });
      } catch (error) {
        if (error && error.code === 11000) return res.json({ success: true });
        return fail(res, 'story seen', error);
      }
    });
    app.get('/api/social/stories/:id/viewers', socialRead, requireAuth, async (req, res) => {
      try {
        const st = await liveStoryOf(req, res);
        if (!st) return undefined;
        if (!sameId(st.author, req.authUser._id)) return res.status(403).json({ success: false, code: 'not_yours', message: 'Only you can see who watched your status.' });
        const [views, likes, replies] = await Promise.all([
          SocialStoryView.find({ story: st._id }).sort({ createdAt: -1 }).limit(500).lean(),
          SocialLink.find({ kind: 'like', to: st._id }).select('from createdAt').lean(),
          SocialComment.find({ post: st._id, removedAt: null, author: { $ne: st.author } }).sort({ createdAt: 1 }).limit(300).lean(),
        ]);
        const liked = new Set(likes.map((l) => String(l.from)));
        const likedAt = new Map(likes.map((l) => [String(l.from), l.createdAt]));
        const said = new Map();
        for (const c of replies) { const k = faceKey(c.author, c.side || 'self'); if (!said.has(k)) said.set(k, []); said.get(k).push({ text: c.text, at: c.createdAt }); }
        // Someone who replied or liked without a recorded view (an older
        // copy of the app) still shows.
        const rows = views.map((v) => ({ who: v.viewer, side: v.viewerSide || 'self', at: v.createdAt }));
        const have = new Set(rows.map((r) => faceKey(r.who, r.side)));
        for (const c of replies) { const k = faceKey(c.author, c.side || 'self'); if (!have.has(k)) { have.add(k); rows.push({ who: c.author, side: c.side || 'self', at: c.createdAt }); } }
        for (const l of likes) if (![...have].some((k) => k.startsWith(String(l.from)))) { have.add(faceKey(l.from, 'self')); rows.push({ who: l.from, side: 'self', at: l.createdAt }); }
        const byId = await cards(rows.map((r) => r.who));
        const viewers = rows.map((r) => ({ who: cardOf(byId.get(String(r.who)), r.side), at: r.at, liked: liked.has(String(r.who)), likedAt: likedAt.get(String(r.who)) || null, replies: said.get(faceKey(r.who, r.side)) || [] })).filter((v) => v.who)
          .sort((a, b) => (b.replies.length ? 1 : 0) - (a.replies.length ? 1 : 0) || Number(b.liked) - Number(a.liked) || new Date(b.at) - new Date(a.at));
        return res.json({ success: true, count: viewers.length, likes: viewers.filter((v) => v.liked).length, replies: viewers.filter((v) => v.replies.length).length, viewers });
      } catch (error) { return fail(res, 'story viewers', error); }
    });

    // ── BOOSTING A POST (15 Dec 2026) ───────────────────────────────────
    // A boost is an Ads & Earn standing instruction (AdCampaign) that points
    // at a post: approved once with the PIN, each person who watches it to
    // the end is paid the fixed price by an ordinary payment from the poster
    // to them (POST /api/ads/:id/start and /claim). It shows in For you, at
    // most one in a page, to people in the place it is for: near a point, in
    // towns or cities, in states, or the whole country. A viewer's place is
    // used to answer and kept only as Ads & Earn keeps it (rounded, for the
    // crowd counts a poster sees).
    const boostTerms = async (u) => {
      const currency = await currencyOf(u);
      const price = BOOST_PRICE[currency] || 0;
      const iso = accountCountryIso(u);
      return { available: price > 0, currency, price, min: Math.round(price * BOOST_MIN_PEOPLE * 100) / 100, max: BOOST_MAX, packs: BOOST_PACKS.filter((n) => n >= price * BOOST_MIN_PEOPLE), days: BOOST_DAYS, km: BOOST_KM, country: iso, places: boostPlaces.hasPlaces(iso) };
    };
    const cleanList = (v, re, n) => [...new Set(String(v || '').split(',').map((x) => x.trim()).filter((x) => re.test(x)))].slice(0, n);
    // What a boost is for, read from a request: { kind, near, cities, states, country, label } or an error.
    const boostPlaceOf = (src, iso) => {
      const kind = String(src.kind || '');
      if (kind === 'near') {
        const lat = Number(src.lat); const lng = Number(src.lng); const km = Number(src.km);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !BOOST_KM.includes(km)) return { error: 'Pick a distance, and let the app see where you are.' };
        return { kind, near: { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000, km }, cities: [], states: [], country: iso, label: `within ${km} km` };
      }
      if (kind === 'city') {
        const cities = (Array.isArray(src.cities) ? src.cities : cleanList(src.cities, /^[A-Z]{2}-\d{1,6}$/, 10)).map(String).filter((id) => id.startsWith(`${iso}-`) && boostPlaces.cityOf(id)).slice(0, 10);
        if (!cities.length) return { error: 'Pick a town or city.' };
        const names = cities.map((id) => boostPlaces.cityOf(id).name);
        return { kind, near: { lat: null, lng: null, km: 0 }, cities, states: [], country: iso, label: `in ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}` };
      }
      if (kind === 'state') {
        const states = (Array.isArray(src.states) ? src.states : cleanList(src.states, /^[A-Z]{2}\.\d{1,3}$/, 10)).map(String).filter((id) => id.startsWith(`${iso}.`) && boostPlaces.stateName(id)).slice(0, 10);
        if (!states.length) return { error: 'Pick a state.' };
        const names = states.map(boostPlaces.stateName);
        return { kind, near: { lat: null, lng: null, km: 0 }, cities: [], states, country: iso, label: `in ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}` };
      }
      if (kind === 'country') return { kind, near: { lat: null, lng: null, km: 0 }, cities: [], states: [], country: iso, label: 'in your country' };
      return { error: 'Pick who should see it.' };
    };
    // How many people a boost would reach: people seen on GLOOBAL lately
    // with a place (rounded), or everyone in the country. A count, never a person.
    async function boostAudience(u, currency, pl) {
      if (pl.kind === 'country') {
        const iso = pl.country;
        const q = iso === 'IN' ? { $or: [{ countryIso: 'IN' }, { countryIso: { $in: [null, ''] } }] } : { countryIso: iso };
        return Math.max(0, (await User.countDocuments(Object.assign({ _id: { $ne: u._id }, shopOwnerId: null }, q))));
      }
      const since = new Date(Date.now() - BOOST_AUDIENCE_DAYS * 864e5);
      const rows = await AdPrefs.find({ currency, userId: { $ne: u._id }, seenAt: { $gte: since }, 'place.lat': { $ne: null } }).select('place').limit(20000).lean();
      const ads = require('./ads');
      const probe = { near: pl.near, place: pl };
      return rows.filter((r) => ads.inReach(probe, { lat: r.place.lat, lng: r.place.lng }, pl.country)).length;
    }
    app.get('/api/social/boost/terms', socialRead, requireAuth, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await boostTerms(req.authUser))); } catch (error) { return fail(res, 'boost terms', error); }
    });
    app.get('/api/social/boost/places', socialRead, requireAuth, async (req, res) => {
      try {
        const iso = accountCountryIso(req.authUser);
        const kind = req.query.kind === 'state' ? 'state' : 'city';
        return res.json({ success: true, kind, places: boostPlaces.search(iso, kind, String(req.query.q || '').slice(0, 40)) });
      } catch (error) { return fail(res, 'boost places', error); }
    });
    app.get('/api/social/boost/audience', socialRead, requireAuth, async (req, res) => {
      try {
        const u = req.authUser;
        const t = await boostTerms(u);
        const pl = boostPlaceOf(req.query, t.country);
        if (pl.error) return res.status(400).json({ success: false, code: 'bad_place', message: pl.error });
        return res.json({ success: true, people: await boostAudience(u, t.currency, pl), label: pl.label });
      } catch (error) { return fail(res, 'boost audience', error); }
    });
    const boostOut = async (c) => {
      const views = await AdView.aggregate([{ $match: { campaign: c._id, status: 'paid' } }, { $group: { _id: '$town', n: { $sum: 1 } } }]);
      const towns = views.filter((v) => v._id).sort((a, b) => b.n - a.n).slice(0, 5).map((v) => ({ town: v._id, people: v.n }));
      const follows = await SocialLink.countDocuments({ kind: 'follow', to: c.owner, createdAt: { $gte: c.createdAt, ...(c.endedAt ? { $lte: c.endedAt } : {}) } });
      // Bought after watching (15 Dec, the founder's loop): a payment from
      // someone the boost paid to the poster, within 7 days of watching.
      const watched = await AdView.find({ campaign: c._id, status: 'paid' }).select('viewer paidAt startedAt').limit(5000).lean();
      let buyers = 0; let bought = 0;
      if (watched.length) {
        const pays = await Transaction.find({ fromUserId: { $in: watched.map((v) => v.viewer) }, toUserId: c.owner, status: 'success', type: { $in: ['send', 'qr_payment'] }, createdAt: { $gte: c.createdAt } }).select('fromUserId amount currency createdAt').limit(5000).lean();
        const when = new Map(watched.map((v) => [String(v.viewer), new Date(v.paidAt || v.startedAt).getTime()]));
        const who = new Set();
        for (const t of pays) {
          const at = when.get(String(t.fromUserId));
          const tt = new Date(t.createdAt).getTime();
          if (at && tt >= at && tt <= at + 7 * 864e5 && t.currency === c.currency) { bought += Number(t.amount) || 0; who.add(String(t.fromUserId)); }
        }
        buyers = who.size;
      }
      const ended = c.status === 'ended' || (c.endsAt && new Date(c.endsAt) <= new Date());
      return { id: String(c._id), post: String(c.post), status: ended ? 'ended' : c.status, stopReason: c.stopReason || (ended && c.status !== 'ended' ? 'time' : ''), currency: c.currency, price: c.maxPerView, budget: c.budget, spent: Math.round(c.spent * 100) / 100, left: Math.max(0, Math.round((c.budget - c.spent) * 100) / 100), people: c.views, follows, days: c.days, endsAt: c.endsAt, label: (c.place && c.place.label) || '', kind: (c.place && c.place.kind) || '', towns, buyers, bought: Math.round(bought * 100) / 100, at: c.createdAt };
    };
    app.post('/api/social/boost', socialWrite, requireAuth, requireOn, async (req, res) => {
      try {
        const u = req.authUser;
        const body = req.body || {};
        const t = await boostTerms(u);
        if (!t.available) return res.status(400).json({ success: false, code: 'not_here', message: 'Boosting is not open in your country yet.' });
        const pid = oid(body.post);
        const post = pid ? await SocialPost.findOne(visible({ _id: pid, author: u._id })).lean() : null;
        if (!post) return res.status(404).json({ success: false, code: 'not_yours', message: 'You can boost only your own posts.' });
        if (!(post.media || []).length) return res.status(400).json({ success: false, code: 'no_media', message: 'Only a post with a photo or video can be boosted.' });
        if (await AdCampaign.exists({ post: post._id, status: { $in: ['active', 'paused'] }, $or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }] })) return res.status(409).json({ success: false, code: 'running', message: 'This post already has a boost. End it to start another.' });
        const pl = boostPlaceOf(body, t.country);
        if (pl.error) return res.status(400).json({ success: false, code: 'bad_place', message: pl.error });
        const budget = Math.round(Number(body.budget) * 100) / 100;
        if (!(budget >= t.min && budget <= t.max)) return res.status(400).json({ success: false, code: 'bad_budget', message: `Spend from ${t.currency} ${t.min} to ${t.max}.` });
        const days = Number(body.days);
        if (!BOOST_DAYS.includes(days)) return res.status(400).json({ success: false, code: 'bad_days', message: 'Pick 1, 3, 7 or 14 days.' });
        if (budget / days + 1e-9 < t.price) return res.status(400).json({ success: false, code: 'bad_days', message: 'That is less than one person a day. Spend more or pick fewer days.' });
        const holds = require('./holds');
        const held = await holds.onHold(u._id, ['sending']);
        if (held) return holds.holdRefusal(res, held.kind);
        // The standing instruction is given with the PIN of the person (a
        // shop's boost: its owner's), once.
        if (typeof checkPin !== 'function') return res.status(503).json({ success: false, message: 'Not available right now.' });
        const pin = await checkPin(req.socialOwner || u, String(body.pin || ''));
        if (!pin.ok) return res.status(pin.status || 401).json({ success: false, code: 'bad_pin', message: pin.message || 'That PIN is not right.', retryAfterSeconds: pin.retryAfterSeconds });
        const m = post.media[0];
        const seconds = m.kind === 'video' ? Math.max(5, Math.min(15, Math.round(post.duration || 15))) : 5;
        const tz = Number.isFinite(Number(req.query.tz)) ? Math.max(-840, Math.min(840, Math.round(Number(req.query.tz)))) : 0;
        const c = await AdCampaign.create({
          owner: u._id, title: (`Boost · ${String(post.caption || '').replace(/\s+/g, ' ').trim()}`).slice(0, 80) || 'Boost', media: { id: m.id, kind: m.kind }, seconds, topics: [],
          near: pl.near, post: post._id, place: { kind: pl.kind, cities: pl.cities, states: pl.states, country: pl.country, label: pl.label },
          currency: t.currency, maxPerView: t.price, budget, mandateAt: new Date(), hashtags: [], days, endsAt: new Date(Date.now() + days * 864e5), tz, dayKey: '', daySpent: 0,
        });
        return res.json({ success: true, boost: await boostOut(c.toObject()) });
      } catch (error) { return fail(res, 'boost', error); }
    });
    app.get('/api/social/boost/post/:id', socialRead, requireAuth, async (req, res) => {
      try {
        const pid = oid(req.params.id);
        const c = pid ? await AdCampaign.findOne({ post: pid, owner: req.authUser._id }).sort({ createdAt: -1 }).lean() : null;
        return res.json({ success: true, boost: c ? await boostOut(c) : null, terms: await boostTerms(req.authUser) });
      } catch (error) { return fail(res, 'boost of', error); }
    });
    app.post('/api/social/boost/:id', socialWrite, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const c = id ? await AdCampaign.findOne({ _id: id, owner: req.authUser._id, post: { $ne: null } }) : null;
        if (!c) return res.status(404).json({ success: false, message: 'That boost is not yours.' });
        const action = String((req.body || {}).action || '');
        const done = c.status === 'ended' || (c.endsAt && c.endsAt <= new Date());
        if (done && action !== 'end') return res.status(409).json({ success: false, code: 'ended', message: 'That boost has ended.' });
        if (action === 'pause' && c.status === 'active') { c.status = 'paused'; c.stopReason = ''; }
        else if (action === 'resume' && c.status === 'paused') {
          if (c.budget - c.spent + 1e-9 < c.maxPerView) return res.status(409).json({ success: false, message: 'Its money is used up.' });
          c.status = 'active'; c.stopReason = '';
        } else if (action === 'end') { if (c.status !== 'ended') { c.status = 'ended'; c.stopReason = ''; c.endedAt = new Date(); } }
        else return res.status(400).json({ success: false, message: 'Pick pause, resume or end.' });
        await c.save();
        return res.json({ success: true, boost: await boostOut(c.toObject()) });
      } catch (error) { return fail(res, 'boost change', error); }
    });
    // A boost that finished (its money used, or its days over) is told to
    // its poster once, with what it did. Swept every few minutes.
    async function boostsFinished() {
      const now = new Date();
      await AdCampaign.updateMany({ post: { $ne: null }, status: { $in: ['active', 'paused'] }, endsAt: { $ne: null, $lte: now } }, { $set: { status: 'ended', stopReason: 'time', endedAt: now } });
      const done = await AdCampaign.find({ post: { $ne: null }, status: 'ended', doneToldAt: null, stopReason: { $in: ['done', 'time'] } }).limit(50).lean();
      for (const c of done) {
        const claimed = await AdCampaign.updateOne({ _id: c._id, doneToldAt: null }, { $set: { doneToldAt: now } });
        if (!claimed.modifiedCount) continue;
        const b = await boostOut(c);
        const bits = [`${b.people} ${b.people === 1 ? 'person' : 'people'} watched`, `${b.follows} new ${b.follows === 1 ? 'follower' : 'followers'}`];
        if (b.buyers) bits.push(`${b.buyers} paid you after`);
        const title = c.stopReason === 'done' ? 'Your boost has finished: its money is used' : 'Your boost has finished';
        const message = `${bits.join(' · ')}. ${b.currency} ${b.spent} paid to the people who watched.`;
        await Notification.create({ userId: c.owner, type: 'system', title, message, metadata: { adCampaignId: String(c._id), socialPostId: String(c.post) } }).catch(() => {});
        tellPhone(c.owner, { title, body: message, url: `/?social=boost&post=${String(c.post)}`, tag: `social-boost-${String(c._id)}` });
      }
    }
    app.locals = app.locals || {}; app.locals.boostsFinished = boostsFinished; app.locals.boostOut = boostOut;
    if (process.env.NODE_ENV !== 'test') { const sweep = setInterval(() => { if (!require('./leader').isLeader()) return; boostsFinished().catch((e) => console.error('boost sweep:', e.message)); }, Number(process.env.BOOST_SWEEP_MS) || 5 * 60 * 1000); if (sweep.unref) sweep.unref(); }

    // One boosted post for this person's feed page, or null.
    async function boostFor(req, skipIds) {
      const me = req.authUser;
      const ads = require('./ads');
      const currency = await currencyOf(me);
      if (!BOOST_PRICE[currency]) return null;
      const where = ads.placeOf(req.query.lat, req.query.lng);
      if (where) AdPrefs.updateOne({ userId: req.socialOwner ? req.socialOwner._id : me._id }, { $set: { currency, seenAt: new Date(), place: { lat: Math.round(where.lat * 100) / 100, lng: Math.round(where.lng * 100) / 100 } }, $setOnInsert: { userId: req.socialOwner ? req.socialOwner._id : me._id } }, { upsert: true }).catch(() => {});
      const person = req.socialOwner || me;
      const mine = [person._id, me._id];
      (await User.find({ shopOwnerId: person._id }).select('_id').lean()).forEach((x) => mine.push(x._id));
      const seen = await AdView.find({ viewer: person._id, status: { $in: ['paying', 'paid', 'skipped', 'failed'] } }).select('campaign').lean();
      const list = await AdCampaign.find({ status: 'active', currency, post: { $ne: null }, owner: { $nin: mine }, _id: { $nin: seen.map((v) => v.campaign) }, $expr: { $gte: [{ $subtract: ['$budget', '$spent'] }, '$maxPerView'] } }).sort({ createdAt: 1 }).limit(100).lean();
      const iso = accountCountryIso(person);
      const fit = list.filter((c) => ads.openFor(c, c.maxPerView) && ads.inReach(c, where, iso) && !skipIds.has(String(c.post)));
      if (!fit.length) return null;
      // Fair turns: a random one of those that fit.
      for (let i = fit.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [fit[i], fit[j]] = [fit[j], fit[i]]; }
      for (const c of fit.slice(0, 10)) {
        const p = await SocialPost.findOne(visible(await sideScope(req, { _id: c.post }))).lean();
        if (!p) continue;
        const [out] = await postsOut([p], req.socialFace);
        if (!out || out.mine) continue;
        const kind = (c.place && c.place.kind) || '';
        return Object.assign(out, { boost: { id: String(c._id), price: c.maxPerView, currency: c.currency, seconds: c.seconds, label: kind === 'near' ? 'near you' : kind === 'country' ? '' : (c.place && c.place.label) || '' } });
      }
      return null;
    }

    // ── EXPLORE ───────────────────────────────────────────────────────
    app.get('/api/social/explore', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const topic = TOPICS.includes(String(req.query.topic || '')) ? String(req.query.topic) : '';
        const before = beforeOf(req);
        // The plain Explore: a grid, narrowed to the categories the person
        // chose (any of them) and, if asked, one hashtag.
        const topics = String(req.query.topics || '').split(',').filter((t) => TOPICS.includes(t));
        const tag = cleanTag(req.query.tag);
        const narrow = Object.assign(topic ? { topic } : topics.length ? { topic: { $in: topics } } : {}, tag ? { hashtags: tag } : {});
        const grid = await SocialPost.find(visible(await sideScope(req, Object.assign({ format: { $ne: 'ask' } }, narrow, before ? { createdAt: { $lt: before } } : {})))).sort({ createdAt: -1 }).limit(30).lean();
        if (before || req.query.plain) {
          // The shop side's Explore, first page: what shops talk about, the
          // makers behind shops, and what happens behind their counters.
          const shopExtra = onShopSide(req) && !before ? await shopExploreFor(req) : {};
          return res.json(Object.assign({ success: true, grid: await postsOut(grid, req.socialFace), before: grid.length ? grid[grid.length - 1].createdAt : null, tags: before ? undefined : await popularTags('', 14, req) }, shopExtra));
        }
        const weekAgo = new Date(Date.now() - 7 * 864e5);
        const trending = await SocialPost.find(visible(Object.assign({ createdAt: { $gte: weekAgo } }, topic ? { topic } : {}))).sort({ likeCount: -1, commentCount: -1, createdAt: -1 }).limit(6).lean();
        const learn = await SocialPost.find(visible({ $or: [{ topic: 'learn' }, { 'media.kind': 'video' }] })).sort({ createdAt: -1 }).limit(8).lean();
        // Creators worth following: people and shops posting lately whom
        // you do not follow yet, most followed first.
        const follows = await SocialLink.find({ kind: 'follow', from: me._id, fromSide: req.socialFace.side }).select('to toSide').lean();
        const followed = new Set([faceKey(me._id, req.socialFace.side), ...follows.map((f) => faceKey(f.to, f.toSide))]);
        const recent = await SocialPost.find(visible({ createdAt: { $gte: new Date(Date.now() - 30 * 864e5) } })).select('author side').sort({ createdAt: -1 }).limit(300).lean();
        const seen = new Map();
        for (const p of recent) if (!followed.has(faceKey(p.author, p.side)) && !seen.has(String(p.author))) seen.set(String(p.author), p.side);
        const candidates = [...seen.keys()].slice(0, 30);
        const counts = candidates.length ? await SocialLink.aggregate([{ $match: { kind: 'follow', to: { $in: candidates.map(oid) } } }, { $group: { _id: { to: '$to', side: '$toSide' }, n: { $sum: 1 } } }]) : [];
        const countOf = new Map(counts.map((c) => [faceKey(c._id.to, c._id.side), c.n]));
        const byId = await cards(candidates);
        const creators = candidates.map((id) => Object.assign(cardOf(byId.get(id), seen.get(id)) || {}, { followers: countOf.get(faceKey(id, seen.get(id))) || 0 })).filter((c) => c.accountId).sort((a, b) => b.followers - a.followers).slice(0, 10);
        // Shops in your country, with a few things they sell.
        const shopsRaw = await User.find({ countryIso: me.countryIso || undefined, 'creatorProfile.handle': { $exists: true, $nin: [null, ''] }, _id: { $ne: me._id } }).select(CARD).limit(40).lean();
        const items = shopsRaw.length ? await CreatorItem.find({ ownerSymbolId: { $in: shopsRaw.map((s) => s.symbolId) } }).select('ownerSymbolId title price currency').sort({ position: 1 }).limit(200).lean() : [];
        const itemsOf = new Map();
        for (const it of items) { const k = it.ownerSymbolId; if (!itemsOf.has(k)) itemsOf.set(k, []); if (itemsOf.get(k).length < 2) itemsOf.get(k).push({ title: it.title, price: it.price, currency: it.currency }); }
        const shopRows = shopsRaw.filter((s) => itemsOf.has(s.symbolId)).slice(0, 8);
        const shopCards = await cards(shopRows.map((s) => s._id));
        const shops = shopRows.map((s) => Object.assign(cardOf(shopCards.get(String(s._id)), 'shop'), { items: itemsOf.get(s.symbolId) }));
        return res.json({ success: true, trending: await postsOut(trending, req.socialFace), creators, shops, learn: await postsOut(learn, req.socialFace), grid: await postsOut(grid, req.socialFace), before: grid.length ? grid[grid.length - 1].createdAt : null });
      } catch (error) { return fail(res, 'explore', error); }
    });

    // ── SEARCH ────────────────────────────────────────────────────────
    // Shops by handle or name, and people who post — never everyone with an
    // account: a GLOOBAL account is not a public profile until it posts.
    app.get('/api/social/search', socialRead, requireAuth, async (req, res) => {
      try {
        const q = String(req.query.q || '').trim().slice(0, 40);
        if (q.length < 2) return res.json({ success: true, people: [], posts: [] });
        const re = new RegExp(escapeRe(q), 'i');
        const shops = await User.find({ $or: [{ 'creatorProfile.handle': re }, { 'creatorProfile.handleFirst': re }] }).select(CARD).limit(12).lean();
        const posters = await SocialPost.distinct('author', { removedAt: null, side: 'self' });
        // A person is findable once they have turned Social on or posted.
        const persons = await User.find({ fullName: re, shopOwnerId: null, $or: [{ 'socialOn.self': true }, { _id: { $in: posters.slice(0, 2000) } }] }).select(CARD).limit(12).lean();
        // "#chai" finds by the hashtag itself; plain words look in captions.
        const asTag = q[0] === '#' ? cleanTag(q) : '';
        const posts = await SocialPost.find(visible(await sideScope(req, asTag ? { hashtags: asTag } : { caption: re }))).sort({ likeCount: -1, createdAt: -1 }).limit(18).lean();
        // The shop side finds shops only.
        if (onShopSide(req)) persons.length = 0;
        const shopsOn = []; for (const u of shops) if (await isOn(u, 'shop')) shopsOn.push(u);
        const personsOn = persons.filter((u) => !(u.socialOn && u.socialOn.self === false));
        shops.length = 0; shops.push(...shopsOn); persons.length = 0; persons.push(...personsOn);
        const found = await cards([...shops, ...persons].map((u) => u._id));
        const ties = await tiesOf(req.socialFace, [...shops, ...persons].map((u) => u._id));
        const people = [...shops.map((u) => cardOf(found.get(String(u._id)), 'shop')), ...persons.map((u) => cardOf(found.get(String(u._id)), 'self'))].filter((c) => c && !sameId(c.accountId, req.authUser._id)).map((c) => tied(c, ties));
        return res.json({ success: true, people, posts: await postsOut(posts, req.socialFace) });
      } catch (error) { return fail(res, 'search', error); }
    });

    // ── PROFILE ───────────────────────────────────────────────────────
    // Just a profile's cover, for Helloo's profile pages: the same picture
    // the person or shop set on Social. Nothing while that profile is off.
    app.get('/api/social/cover/:gloobalId', socialRead, requireAuth, async (req, res) => {
      try {
        const u = await User.findOne({ symbolId: String(req.params.gloobalId) }).select(CARD).lean();
        if (!u) return res.json({ success: true, cover: null });
        const hasShop = Boolean(u.creatorProfile && u.creatorProfile.handle);
        const side = sideOf(u, req.query.side === 'shop' && hasShop ? 'shop' : 'self');
        const own = sameId(u._id, req.authUser._id) || sameId(u.shopOwnerId, req.socialOwner && req.socialOwner._id) || sameId(u._id, req.socialOwner && req.socialOwner._id);
        if (!own && !(await isOn(u, side))) return res.json({ success: true, cover: null });
        return res.json({ success: true, cover: aboutOf(u, side).cover });
      } catch (error) { return fail(res, 'cover', error); }
    });
    app.get('/api/social/profile/:gloobalId', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const u = await User.findOne({ symbolId: String(req.params.gloobalId) }).select(CARD).lean();
        if (!u) return res.status(404).json({ success: false, message: 'No one with that GLOOBAL ID.' });
        const hasShop = Boolean(u.creatorProfile && u.creatorProfile.handle);
        const side = req.query.side === 'self' || !hasShop ? 'self' : 'shop';
        const sideMatch = u.shopOwnerId ? {} : (hasShop ? (side === 'shop' ? { side: 'shop' } : { side: 'self' }) : {});
        const before = beforeOf(req);
        const own = sameId(u._id, me._id);
        const on = await isOn(u, side);
        if (!on && !own) return res.status(404).json({ success: false, code: 'social_off', message: 'This profile is not on Soocial.' });
        const base = Object.assign({ author: u._id, removedAt: null, story: { $ne: true } }, own ? {} : { hiddenAt: null, takenBackAt: null }, sideMatch);
        const posts = await SocialPost.find(Object.assign({}, base, before ? { createdAt: { $lt: before } } : {})).sort({ createdAt: -1 }).limit(30).lean();
        const [postCount, followers, following, isFollowing] = await Promise.all([
          SocialPost.countDocuments(base), SocialLink.countDocuments({ kind: 'follow', to: u._id, toSide: side }), SocialLink.countDocuments({ kind: 'follow', from: u._id, fromSide: side }),
          SocialLink.exists({ kind: 'follow', from: me._id, fromSide: req.socialFace.side, to: u._id, toSide: side }),
        ]);
        const followsMe = own ? false : Boolean(await SocialLink.exists({ kind: 'follow', from: u._id, fromSide: side, to: me._id, toSide: req.socialFace.side }));
        // A shop counts the different people who came to it.
        let visitors;
        if (side === 'shop') { if (!own) await recordShopVisit(u, me._id); visitors = await shopVisitors(u._id); }
        // A shop's page says how long it has been here and how it is growing.
        const shopNow = side === 'shop' ? await shopGrowth(u._id, side) : null;
        return res.json({ success: true, profile: Object.assign(cardOf((await cards([u._id])).get(String(u._id)), side), { posts: postCount, followers, following, isFollowing: Boolean(isFollowing), followsMe, isMe: own, on }, visitors === undefined ? {} : { visitors }, shopNow ? { shopNow } : {}, aboutOf(u, side)), grid: await postsOut(posts, req.socialFace), before: posts.length ? posts[posts.length - 1].createdAt : null });
      } catch (error) { return fail(res, 'profile', error); }
    });

    // ── CHEER A SHOP'S MILESTONE ──────────────────────────────────────
    // POST /api/social/cheer { to: gloobalId, key: "years:2" | "followers:1000", on }
    app.post('/api/social/cheer', socialWrite, requireAuth, async (req, res) => {
      try {
        const b = req.body || {};
        const key = String(b.key || '');
        if (!/^(years:\d{1,3}|followers:\d{1,7})$/.test(key)) return res.status(400).json({ success: false, code: 'bad_key', message: 'That is not a milestone.' });
        const shop = await User.findOne({ symbolId: String(b.to || '') }).select('_id').lean();
        if (!shop) return res.status(404).json({ success: false, message: 'No shop with that GLOOBAL ID.' });
        if (sameId(shop._id, req.authUser._id)) return res.status(400).json({ success: false, code: 'own', message: 'That is your own milestone.' });
        const mine = { shop: shop._id, shopSide: 'shop', key, from: req.authUser._id, fromSide: req.socialFace.side };
        if (b.on === false) await SocialCheer.deleteOne(mine);
        else await SocialCheer.updateOne(mine, { $setOnInsert: mine }, { upsert: true });
        return res.json({ success: true, cheers: await SocialCheer.countDocuments({ shop: shop._id, shopSide: 'shop', key }), cheered: b.on !== false });
      } catch (error) { return fail(res, 'cheer', error); }
    });

    // ── FOLLOW, LIKE ──────────────────────────────────────────────────
    app.post('/api/social/follow', socialWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        // Unfollowing is always allowed; following needs your own profile on.
        if ((req.body || {}).on !== false && !(await isOn(me, req.socialSide))) return res.status(403).json({ success: false, code: 'social_off', message: 'Turn on your social profile first, then follow.' });
        const to = oid((req.body || {}).to);
        if (!to) return res.status(400).json({ success: false, message: 'Pick someone else to follow.' });
        const target = await User.findById(to).select('_id shopOwnerId socialOn creatorProfile.handle').lean();
        if (!target) return res.status(404).json({ success: false, message: 'No such account.' });
        const on = (req.body || {}).on !== false;
        if (on && !(await isOn(target, 'self')) && !(await isOn(target, 'shop'))) return res.status(404).json({ success: false, code: 'social_off', message: 'This profile is not on Soocial.' });
        // Which face of them: the side asked for (their person, or the shop
        // on the same account); a shop account is always its shop.
        const toSide = sideOf(target, (req.body || {}).side === 'shop' && target.creatorProfile && target.creatorProfile.handle ? 'shop' : 'self');
        if (on && !(await isOn(target, toSide))) return res.status(404).json({ success: false, code: 'social_off', message: 'This profile is not on Soocial.' });
        await readyFaces();
        const link = { kind: 'follow', from: me._id, fromSide: req.socialFace.side, to, toSide };
        const made = on ? await SocialLink.updateOne(link, { $setOnInsert: link }, { upsert: true }) : null;
        if (!on) await SocialLink.deleteOne(link);
        // A new follower: their phone, with Follow back when it is not mutual.
        if (made && made.upsertedCount && !sameId(to, me._id)) {
          (async () => {
            const back = await SocialLink.exists({ kind: 'follow', from: to, fromSide: toSide, to: me._id, toSide: req.socialFace.side });
            const t = PushText.followText({ who: await whoName(me._id, req.socialFace.side) });
            const token = !back && notify && notify.links && req.socialFace.side === 'self' && toSide === 'self' ? notify.links.sign('act', { u: String(to), a: 'self', k: 'follow', x: String(me._id) }, ACTION_TTL_MS) : '';
            tellPhone(to, Object.assign({ title: t.title, body: t.body, icon: await faceFor(me._id, req.socialFace.side), url: '/?social=activity', tag: `social-follow-${String(me._id)}` }, pushButtons([token ? { id: 'follow', title: 'Follow back', token } : { id: 'see', title: 'See profile', url: '/?social=activity' }])));
          })().catch(() => {});
        }
        return res.json({ success: true, following: on, side: toSide, followsMe: Boolean(await SocialLink.exists({ kind: 'follow', from: to, fromSide: toSide, to: me._id, toSide: req.socialFace.side })), followers: await SocialLink.countDocuments({ kind: 'follow', to, toSide }) });
      } catch (error) { return fail(res, 'follow', error); }
    });
    // Followers and Following, as lists: newest first, each with the right
    // button for you (Follow, Follow back, Following). Profiles turned off
    // stay out of sight.
    app.get('/api/social/people/:gloobalId/:which', socialRead, requireAuth, async (req, res) => {
      try {
        const which = req.params.which === 'following' ? 'following' : req.params.which === 'followers' ? 'followers' : '';
        if (!which) return res.status(404).json({ success: false, message: 'Not found.' });
        const me = req.authUser;
        const u = await User.findOne({ symbolId: String(req.params.gloobalId) }).select('_id shopOwnerId creatorProfile.handle').lean();
        if (!u) return res.status(404).json({ success: false, message: 'No one with that GLOOBAL ID.' });
        // Whose list: the person, or the shop on the same account.
        const uSide = sideOf(u, req.query.side === 'shop' && u.creatorProfile && u.creatorProfile.handle ? 'shop' : 'self');
        const before = beforeOf(req);
        const q = Object.assign({ kind: 'follow' }, which === 'followers' ? { to: u._id, toSide: uSide } : { from: u._id, fromSide: uSide }, before ? { createdAt: { $lt: before } } : {});
        const links = await SocialLink.find(q).sort({ createdAt: -1 }).limit(60).lean();
        const faces = links.map((l) => (which === 'followers' ? { id: l.from, side: l.fromSide } : { id: l.to, side: l.toSide }));
        const byId = await cards(faces.map((f) => f.id));
        const ties = await tiesOf(req.socialFace, faces.map((f) => f.id));
        const people = [];
        for (const f of faces) {
          const raw = byId.get(String(f.id));
          if (!raw) continue;
          const side = sideOf(raw, f.side);
          const mine = sameId(f.id, me._id) && side === req.socialFace.side;
          if (!mine && !(await isOn(raw, side))) continue;
          const card = cardOf(raw, side);
          if (card) people.push(Object.assign(tied(card, ties), { isMe: mine }));
        }
        return res.json({ success: true, people, before: links.length === 60 ? links[links.length - 1].createdAt : null });
      } catch (error) { return fail(res, 'follow', error); }
    });
    const livePost = async (req, res) => {
      const id = oid(req.params.id);
      const post = id ? await SocialPost.findOne({ _id: id, removedAt: null }) : null;
      if (!post || ((post.hiddenAt || post.takenBackAt) && !sameId(post.author, req.authUser._id))) { res.status(404).json({ success: false, message: 'That post is gone.' }); return null; }
      return post;
    };
    socialPay.mount(app, { requireAuth, read: socialRead, write: socialWrite, oid, fail, livePost });
    app.post('/api/social/posts/:id/like', socialWrite, requireAuth, requireOn, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        const me = req.authUser;
        const on = (req.body || {}).on !== false;
        if (on) {
          const r = await SocialLink.updateOne({ kind: 'like', from: me._id, to: post._id }, { $setOnInsert: { kind: 'like', from: me._id, to: post._id } }, { upsert: true });
          if (r.upsertedCount) await SocialPost.updateOne({ _id: post._id }, { $inc: { likeCount: 1 } });
          // Their phone: one notification per post, the newest liker named.
          if (r.upsertedCount && !sameId(post.author, me._id)) {
            (async () => {
              const fresh = await SocialPost.findById(post._id).select('likeCount').lean();
              const t = PushText.likeText({ first: await whoName(me._id, req.socialFace.side), others: Math.max(0, ((fresh && fresh.likeCount) || 1) - 1), caption: post.caption });
              if (post.story) { const n = Math.max(0, ((fresh && fresh.likeCount) || 1) - 1); t.title = `${await whoName(me._id, req.socialFace.side)}${n ? ` and ${n} more` : ''} liked your status`; }
              const url = `/?post=${String(post._id)}`;
              tellPhone(post.author, Object.assign({ title: t.title, body: t.body, icon: await faceFor(me._id, req.socialFace.side), image: postPicture(post), url, tag: `social-like-${String(post._id)}`, renotify: false }, pushButtons([{ id: 'see', title: 'See post', url }])));
            })().catch(() => {});
          }
        } else {
          const r = await SocialLink.deleteOne({ kind: 'like', from: me._id, to: post._id });
          if (r.deletedCount) await SocialPost.updateOne({ _id: post._id, likeCount: { $gt: 0 } }, { $inc: { likeCount: -1 } });
        }
        const fresh = await SocialPost.findById(post._id).select('likeCount').lean();
        const hushed = post.story && !sameId(post.author, me._id);
        return res.json({ success: true, liked: on, likes: hushed ? 0 : fresh ? fresh.likeCount : 0 });
      } catch (error) { return fail(res, 'like', error); }
    });

    // Share again to your followers (as the face you are on), or keep for
    // later (only you see what you saved).
    app.post('/api/social/posts/:id/repost', socialWrite, requireAuth, requireOn, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        if (post.story) return res.status(400).json({ success: false, message: 'A status is not shared again.' });
        if (sameId(post.author, req.authUser._id) && (post.side || 'self') === req.socialFace.side) return res.status(400).json({ success: false, message: 'It is already on your profile.' });
        const on = (req.body || {}).on !== false;
        const link = { kind: 'repost', from: req.authUser._id, fromSide: req.socialFace.side, to: post._id, toSide: 'self' };
        await readyFaces();
        if (on) { const r = await SocialLink.updateOne(link, { $setOnInsert: link }, { upsert: true }); if (r.upsertedCount) await SocialPost.updateOne({ _id: post._id }, { $inc: { repostCount: 1 } }); }
        else { const r = await SocialLink.deleteOne(link); if (r.deletedCount) await SocialPost.updateOne({ _id: post._id, repostCount: { $gt: 0 } }, { $inc: { repostCount: -1 } }); }
        const fresh = await SocialPost.findById(post._id).select('repostCount').lean();
        return res.json({ success: true, reposted: on, reposts: fresh ? fresh.repostCount : 0 });
      } catch (error) { return fail(res, 'repost', error); }
    });
    app.post('/api/social/posts/:id/save', socialWrite, requireAuth, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        const on = (req.body || {}).on !== false;
        const link = { kind: 'save', from: req.authUser._id, fromSide: 'self', to: post._id, toSide: 'self' };
        await readyFaces();
        if (on) { const r = await SocialLink.updateOne(link, { $setOnInsert: link }, { upsert: true }); if (r.upsertedCount) await SocialPost.updateOne({ _id: post._id }, { $inc: { saveCount: 1 } }); }
        else { const r = await SocialLink.deleteOne(link); if (r.deletedCount) await SocialPost.updateOne({ _id: post._id, saveCount: { $gt: 0 } }, { $inc: { saveCount: -1 } }); await SocialCollection.updateMany({ owner: req.authUser._id, posts: post._id }, { $pull: { posts: post._id } }); }
        const fresh = await SocialPost.findById(post._id).select('saveCount').lean();
        return res.json({ success: true, saved: on, saves: fresh ? fresh.saveCount : 0 });
      } catch (error) { return fail(res, 'save', error); }
    });

    // ── COLLECTIONS ─────────────────────────────────────────────────────
    // Saved posts under names the person chose. Putting a post in a
    // collection saves it; unsaving a post takes it out of every one.
    const COLLECTIONS_MAX = 40;
    const COLLECTION_POSTS_MAX = 500;
    const cleanName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    const cleanEmoji = (v) => String(v || '').trim().slice(0, 8);
    const savePost = async (meId, postId) => {
      const link = { kind: 'save', from: meId, fromSide: 'self', to: postId, toSide: 'self' };
      await readyFaces();
      const r = await SocialLink.updateOne(link, { $setOnInsert: link }, { upsert: true });
      if (r.upsertedCount) await SocialPost.updateOne({ _id: postId }, { $inc: { saveCount: 1 } });
    };
    const livePostsOf = async (ids, face) => {
      if (!ids.length) return [];
      const rows = await SocialPost.find({ _id: { $in: ids }, removedAt: null, hiddenAt: null, takenBackAt: null, story: { $ne: true } }).lean();
      const out = await postsOut(rows, face);
      const byId = new Map(out.map((p) => [p.id, p]));
      return ids.map((id) => byId.get(String(id))).filter(Boolean);
    };
    const collectionOut = (c, cover, extra) => Object.assign({ id: String(c._id), name: c.name, emoji: c.emoji || '', count: (c.posts || []).length, shared: Boolean(c.shared), cover: cover || null, at: c.updatedAt || c.createdAt }, extra || {});
    const mineCollection = async (req, res) => {
      const id = oid(req.params.id);
      const c = id ? await SocialCollection.findOne({ _id: id, owner: req.authUser._id }) : null;
      if (!c) { res.status(404).json({ success: false, message: 'That collection is not here.' }); return null; }
      return c;
    };
    app.get('/api/social/collections', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const list = await SocialCollection.find({ owner: me._id }).sort({ updatedAt: -1 }).limit(COLLECTIONS_MAX).lean();
        const covers = await livePostsOf([...new Set(list.map((c) => (c.posts || [])[0]).filter(Boolean).map(String))].map(oid), req.socialFace);
        const coverOf = new Map(covers.map((p) => [p.id, p]));
        const inPost = oid(req.query.post);
        const saved = await SocialLink.countDocuments({ kind: 'save', from: me._id });
        const lastSaved = await SocialLink.findOne({ kind: 'save', from: me._id }).sort({ createdAt: -1 }).lean();
        const allCover = lastSaved ? (await livePostsOf([lastSaved.to], req.socialFace))[0] || null : null;
        return res.json({
          success: true,
          saved, cover: allCover,
          collections: list.map((c) => collectionOut(c, coverOf.get(String((c.posts || [])[0])) || null, inPost ? { has: (c.posts || []).some((x) => sameId(x, inPost)) } : null)),
        });
      } catch (error) { return fail(res, 'collections', error); }
    });
    app.post('/api/social/collections', socialWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const name = cleanName((req.body || {}).name);
        if (!name) return res.status(400).json({ success: false, message: 'Give it a name.' });
        const mine = await SocialCollection.find({ owner: me._id }).select('name').lean();
        if (mine.length >= COLLECTIONS_MAX) return res.status(400).json({ success: false, message: `Up to ${COLLECTIONS_MAX} collections.` });
        if (mine.some((c) => c.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ success: false, code: 'name_taken', message: 'You already have one with that name.' });
        const c = await SocialCollection.create({ owner: me._id, name, emoji: cleanEmoji((req.body || {}).emoji), posts: [] });
        const first = oid((req.body || {}).post);
        if (first) {
          const post = await SocialPost.findOne({ _id: first, removedAt: null, hiddenAt: null }).select('_id').lean();
          if (post) { await savePost(me._id, post._id); c.posts = [post._id]; await c.save(); }
        }
        return res.json({ success: true, collection: collectionOut(c.toObject ? c.toObject() : c, null, first ? { has: (c.posts || []).length > 0 } : null) });
      } catch (error) { return fail(res, 'new collection', error); }
    });
    app.put('/api/social/collections/:id', socialWrite, requireAuth, async (req, res) => {
      try {
        const c = await mineCollection(req, res);
        if (!c) return undefined;
        const b = req.body || {};
        if (b.name !== undefined) {
          const name = cleanName(b.name);
          if (!name) return res.status(400).json({ success: false, message: 'Give it a name.' });
          const others = await SocialCollection.find({ owner: req.authUser._id }).select('name').lean();
          if (others.some((x) => !sameId(x._id, c._id) && x.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ success: false, code: 'name_taken', message: 'You already have one with that name.' });
          c.name = name;
        }
        if (b.emoji !== undefined) c.emoji = cleanEmoji(b.emoji);
        if (b.shared !== undefined) c.shared = b.shared === true;
        await c.save();
        return res.json({ success: true, collection: collectionOut(c.toObject ? c.toObject() : c) });
      } catch (error) { return fail(res, 'collection', error); }
    });
    app.delete('/api/social/collections/:id', socialWrite, requireAuth, async (req, res) => {
      try {
        const c = await mineCollection(req, res);
        if (!c) return undefined;
        await SocialCollection.deleteOne({ _id: c._id, owner: req.authUser._id });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'collection', error); }
    });
    app.post('/api/social/collections/:id/posts', socialWrite, requireAuth, async (req, res) => {
      try {
        const c = await mineCollection(req, res);
        if (!c) return undefined;
        const postId = oid((req.body || {}).post);
        const post = postId ? await SocialPost.findOne({ _id: postId, removedAt: null, hiddenAt: null }).select('_id story').lean() : null;
        if (!post || post.story) return res.status(404).json({ success: false, message: 'That post is not here.' });
        const on = (req.body || {}).on !== false;
        const rest = (c.posts || []).filter((x) => !sameId(x, post._id));
        if (on) {
          if (rest.length >= COLLECTION_POSTS_MAX) return res.status(400).json({ success: false, message: `Up to ${COLLECTION_POSTS_MAX} in one collection.` });
          await savePost(req.authUser._id, post._id);
          c.posts = [post._id, ...rest];
        } else c.posts = rest;
        await c.save();
        return res.json({ success: true, in: on, count: c.posts.length, saved: true });
      } catch (error) { return fail(res, 'collection post', error); }
    });
    app.get('/api/social/collections/:id', socialRead, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const c = id ? await SocialCollection.findById(id).lean() : null;
        const mine = Boolean(c && sameId(c.owner, req.authUser._id));
        if (!c || (!mine && !c.shared)) return res.status(404).json({ success: false, code: 'collection_not_shared', message: 'That collection is private or gone.' });
        const posts = await livePostsOf(c.posts || [], req.socialFace);
        const owner = mine ? null : cardOf((await cards([c.owner])).get(String(c.owner)), 'self');
        return res.json({ success: true, collection: collectionOut(c, posts[0] || null, { mine, owner }), posts });
      } catch (error) { return fail(res, 'collection', error); }
    });
    app.post('/api/social/collections/:id/copy', socialWrite, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const src = id ? await SocialCollection.findById(id).lean() : null;
        if (!src || sameId(src.owner, req.authUser._id) || !src.shared) return res.status(404).json({ success: false, code: 'collection_not_shared', message: 'That collection is private or gone.' });
        const me = req.authUser;
        const mine = await SocialCollection.find({ owner: me._id }).select('name').lean();
        if (mine.length >= COLLECTIONS_MAX) return res.status(400).json({ success: false, message: `Up to ${COLLECTIONS_MAX} collections.` });
        let name = src.name; let n = 2;
        while (mine.some((c) => c.name.toLowerCase() === name.toLowerCase())) name = `${src.name.slice(0, 20)} ${n++}`;
        const live = await SocialPost.find({ _id: { $in: src.posts || [] }, removedAt: null, hiddenAt: null, takenBackAt: null }).select('_id').lean();
        const keep = (src.posts || []).filter((x) => live.some((p) => sameId(p._id, x))).slice(0, COLLECTION_POSTS_MAX);
        for (const p of keep) await savePost(me._id, p);
        const c = await SocialCollection.create({ owner: me._id, name, emoji: src.emoji || '', posts: keep, copiedFrom: src._id });
        return res.json({ success: true, collection: collectionOut(c.toObject ? c.toObject() : c) });
      } catch (error) { return fail(res, 'copy collection', error); }
    });

    // ── SHARED WITH ME ──────────────────────────────────────────────────
    // A post shared with a person lands on their shelf in Saved, not in a
    // chat. Only a person shares (a shop never reaches people this way),
    // and only with someone who saved them as a contact or follows them —
    // so the shelf holds what the receiver's own people sent. The sender
    // is never told whether it was watched.
    const SHARE_DAYS = 30;
    const SHARE_TO_MAX = 10;
    const shareSince = () => new Date(Date.now() - SHARE_DAYS * 24 * 3600 * 1000);
    // Of these accounts, the ones the sender may share with.
    const mayShareWith = async (senderId, ids) => {
      const list = ids.filter((x) => x && !sameId(x, senderId));
      if (!list.length) return new Set();
      const [savedMe, followMe, blocks] = await Promise.all([
        HellooSavedContact.find({ owner: { $in: list }, contact: senderId }).select('owner').lean(),
        SocialLink.find({ kind: 'follow', from: { $in: list }, to: senderId }).select('from fromSide toSide').lean(),
        HellooBlock.find({ $or: [{ userId: senderId, blockedId: { $in: list } }, { userId: { $in: list }, blockedId: senderId }] }).select('userId blockedId').lean(),
      ]);
      const blocked = new Set(blocks.flatMap((b) => [String(b.userId), String(b.blockedId)]));
      const ok = new Set([...savedMe.map((x) => String(x.owner)), ...followMe.filter((l) => (l.fromSide || 'self') === 'self' && (l.toSide || 'self') === 'self').map((l) => String(l.from))]);
      return new Set([...ok].filter((x) => !blocked.has(x)));
    };
    const personOnly = (req, res) => {
      if (req.socialFace.side === 'shop') { res.status(403).json({ success: false, code: 'person_only', message: 'Switch to your personal profile to share with people.' }); return false; }
      return true;
    };
    app.post('/api/social/shared/can', socialRead, requireAuth, async (req, res) => {
      try {
        if (req.socialFace.side === 'shop') return res.json({ success: true, ok: [] });
        const ids = (Array.isArray((req.body || {}).to) ? req.body.to : []).slice(0, 200).map(oid).filter(Boolean);
        return res.json({ success: true, ok: [...(await mayShareWith(req.authUser._id, ids))] });
      } catch (error) { return fail(res, 'share check', error); }
    });
    app.post('/api/social/posts/:id/share', socialWrite, requireAuth, async (req, res) => {
      try {
        if (!personOnly(req, res)) return undefined;
        const post = await livePost(req, res);
        if (!post) return undefined;
        if (post.story) return res.status(400).json({ success: false, message: 'A status is not shared on.' });
        const ids = [...new Set((Array.isArray((req.body || {}).to) ? req.body.to : []).map(String))].slice(0, SHARE_TO_MAX).map(oid).filter(Boolean);
        if (!ids.length) return res.status(400).json({ success: false, message: 'Pick someone to share with.' });
        const ok = await mayShareWith(req.authUser._id, ids);
        const sent = []; const refused = [];
        for (const to of ids) {
          if (!ok.has(String(to))) { refused.push(String(to)); continue; }
          const key = { from: req.authUser._id, to, post: post._id };
          // Shared again: back on their shelf, and new again.
          const had = await SocialShare.findOne(key);
          if (had) { await SocialShare.deleteOne(key); }
          await SocialShare.create(key);
          sent.push(String(to));
        }
        return res.json({ success: true, sent, refused });
      } catch (error) { return fail(res, 'share', error); }
    });
    app.get('/api/social/shared', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.socialOwner._id;
        const seen = await SocialSeen.findOne({ user: me }).lean();
        const since = shareSince();
        const rows = await SocialShare.find({ to: me, hiddenAt: null, createdAt: { $gt: since } }).sort({ createdAt: -1 }).limit(200).lean();
        const fresh = rows.filter((r) => !(seen && seen.sharedAt) || r.createdAt > seen.sharedAt);
        if (req.query.count) return res.json({ success: true, new: new Set(fresh.map((r) => String(r.post))).size, count: new Set(rows.map((r) => String(r.post))).size });
        // One entry per post: everyone who sent it, the newest sender first.
        const byPost = new Map();
        for (const r of rows) { const k = String(r.post); if (!byPost.has(k)) byPost.set(k, { post: r.post, at: r.createdAt, from: [], fresh: false }); const e = byPost.get(k); if (!e.from.some((x) => sameId(x, r.from))) e.from.push(r.from); if (fresh.includes(r)) e.fresh = true; }
        const entries = [...byPost.values()];
        const live = await SocialPost.find({ _id: { $in: entries.map((e) => e.post) }, removedAt: null, hiddenAt: null, takenBackAt: null }).lean();
        const out = await postsOut(live, { id: me, side: 'self' });
        const postOf = new Map(out.map((p) => [p.id, p]));
        const who = await cards(entries.flatMap((e) => e.from));
        const items = entries.map((e) => ({ post: postOf.get(String(e.post)), at: e.at, new: e.fresh, by: e.from.map((id) => cardOf(who.get(String(id)), 'self')).filter(Boolean) })).filter((x) => x.post && x.by.length);
        return res.json({ success: true, items, new: items.filter((x) => x.new).length, days: SHARE_DAYS });
      } catch (error) { return fail(res, 'shared', error); }
    });
    app.post('/api/social/shared/seen', socialWrite, requireAuth, async (req, res) => {
      try {
        await SocialSeen.updateOne({ user: req.socialOwner._id }, { $set: { sharedAt: new Date() } }, { upsert: true });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'shared seen', error); }
    });
    app.delete('/api/social/shared/:postId', socialWrite, requireAuth, async (req, res) => {
      try {
        const post = oid(req.params.postId);
        if (!post) return res.status(404).json({ success: false, message: 'Not here.' });
        await SocialShare.updateMany({ to: req.socialOwner._id, post }, { $set: { hiddenAt: new Date() } });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'shared', error); }
    });

    // Reels, or videos, one after another: the newest first, from everyone
    // (the people you follow are not left out of it either).
    app.get('/api/social/reels', socialRead, requireAuth, async (req, res) => {
      try {
        const format = req.query.format === 'video' ? 'video' : 'reel';
        const before = beforeOf(req);
        const rows = await SocialPost.find(visible(await sideScope(req, Object.assign({ format }, before ? { createdAt: { $lt: before } } : {})))).sort({ createdAt: -1 }).limit(PAGE).lean();
        return res.json({ success: true, format, posts: await postsOut(rows, req.socialFace), before: rows.length ? rows[rows.length - 1].createdAt : null, end: rows.length < PAGE });
      } catch (error) { return fail(res, 'reels', error); }
    });

    // My activity: what you liked, commented on, shared again, saved, and
    // where you were mentioned — each a list, newest first.
    app.get('/api/social/my-activity', socialRead, requireAuth, async (req, res) => {
      try {
        const type = String(req.query.type || 'likes');
        const me = req.authUser; const face = req.socialFace;
        let items = [];
        const postsBy = async (ids) => { const rows = await SocialPost.find({ _id: { $in: ids }, removedAt: null, hiddenAt: null, takenBackAt: null }).lean(); const out = await postsOut(rows, face); return new Map(out.map((p) => [p.id, p])); };
        if (type === 'likes' || type === 'reposts' || type === 'saved') {
          const kind = type === 'likes' ? 'like' : type === 'reposts' ? 'repost' : 'save';
          const q = Object.assign({ kind, from: me._id }, kind === 'repost' ? { fromSide: face.side } : {});
          const links = await SocialLink.find(q).sort({ createdAt: -1 }).limit(60).lean();
          const byId = await postsBy(links.map((l) => l.to));
          items = links.map((l) => ({ at: l.createdAt, post: byId.get(String(l.to)) })).filter((x) => x.post);
        } else if (type === 'comments') {
          const list = await SocialComment.find({ author: me._id, side: face.side, removedAt: null }).sort({ createdAt: -1 }).limit(60).lean();
          const byId = await postsBy(list.map((c) => c.post));
          items = list.map((c) => ({ at: c.createdAt, text: c.text, post: byId.get(String(c.post)) })).filter((x) => x.post);
        } else if (type === 'mentions') {
          const mine = { 'mentions.account': me._id, 'mentions.side': face.side };
          const [inPosts, inComments] = await Promise.all([
            SocialPost.find(visible(mine)).sort({ createdAt: -1 }).limit(40).lean(),
            SocialComment.find(Object.assign({ removedAt: null }, mine)).sort({ createdAt: -1 }).limit(40).lean(),
          ]);
          const out = await postsOut(inPosts, face);
          const byId = await postsBy(inComments.map((c) => c.post));
          const who = await cards(inComments.map((c) => c.author));
          items = [
            ...out.map((p) => ({ at: p.at, post: p, by: p.author, where: 'post' })),
            ...inComments.map((c) => ({ at: c.createdAt, text: c.text, post: byId.get(String(c.post)), by: cardOf(who.get(String(c.author)), c.side), where: 'comment' })).filter((x) => x.post && x.by),
          ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 60);
        } else return res.status(400).json({ success: false, message: 'Pick likes, comments, reposts, saved or mentions.' });
        return res.json({ success: true, type, items });
      } catch (error) { return fail(res, 'my activity', error); }
    });

    // ── COMMENTS ──────────────────────────────────────────────────────
    const commentOut = (c, u, meId, postAuthor, mentioned) => ({ id: String(c._id), author: cardOf(u, c.side), text: c.text, mentions: mentioned ? mentioned(c) : [], at: c.createdAt, mine: sameId(c.author, meId), canDelete: sameId(c.author, meId) || sameId(postAuthor, meId) });
    app.get('/api/social/posts/:id/comments', socialRead, requireAuth, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        const ownStatus = post.story && !sameId(post.author, req.authUser._id);
        const list = await SocialComment.find(Object.assign({ post: post._id, removedAt: null }, ownStatus ? { author: req.authUser._id } : {})).sort({ createdAt: -1 }).limit(100).lean();
        const byId = await cards(list.map((c) => c.author));
        const mentioned = await mentionsOut(list);
        return res.json({ success: true, comments: list.map((c) => commentOut(c, byId.get(String(c.author)), req.authUser._id, post.author, mentioned)).filter((c) => c.author) });
      } catch (error) { return fail(res, 'comments', error); }
    });
    app.post('/api/social/posts/:id/comments', socialWrite, requireAuth, requireOn, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        const text = String((req.body || {}).text || '').trim().slice(0, 500);
        if (!text) return res.status(400).json({ success: false, message: 'Write something first.' });
        const c = await SocialComment.create({ post: post._id, author: req.authUser._id, side: req.socialSide === 'shop' ? 'shop' : 'self', text, mentions: await mentionsIn((req.body || {}).mentions, text) });
        await SocialPost.updateOne({ _id: post._id }, { $inc: { commentCount: 1 } });
        const made = c.toObject();
        // The post's author hears the comment; anyone named in it, the mention.
        (async () => {
          const who = await whoName(req.authUser._id, req.socialSide);
          const icon = await faceFor(req.authUser._id, req.socialSide);
          const url = `/?post=${String(post._id)}`;
          if (!sameId(post.author, req.authUser._id)) {
            const t = post.story ? { title: `${who} replied to your status`, body: text.slice(0, 140) } : PushText.commentText({ who, text });
            tellPhone(post.author, Object.assign({ title: t.title, body: t.body, icon, url, tag: `social-comment-${String(post._id)}` }, pushButtons([{ id: 'see', title: 'See post', url }])));
          }
          for (const m of made.mentions || []) {
            if (sameId(m.account, req.authUser._id) || sameId(m.account, post.author)) continue;
            const t = PushText.mentionText({ who, text });
            tellPhone(m.account, Object.assign({ title: t.title, body: t.body, icon, url, tag: `social-mention-${String(c._id)}` }, pushButtons([{ id: 'see', title: 'See post', url }])));
          }
        })().catch(() => {});
        return res.json({ success: true, comment: commentOut(made, (await cards([req.authUser._id])).get(String(req.authUser._id)), req.authUser._id, post.author, await mentionsOut([made])) });
      } catch (error) { return fail(res, 'comment', error); }
    });
    app.delete('/api/social/comments/:id', socialWrite, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const c = id ? await SocialComment.findOne({ _id: id, removedAt: null }) : null;
        const post = c ? await SocialPost.findById(c.post).select('author').lean() : null;
        if (!c || !post || !(sameId(c.author, req.authUser._id) || sameId(post.author, req.authUser._id))) return res.status(404).json({ success: false, message: 'That comment is not yours to remove.' });
        c.removedAt = new Date();
        await c.save();
        await SocialPost.updateOne({ _id: c.post, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'comment delete', error); }
    });

    // ── REPORT ────────────────────────────────────────────────────────
    // One report per person per post. A post reported by enough different
    // people is hidden from everyone but its author until someone looks.
    app.post('/api/social/posts/:id/report', socialWrite, requireAuth, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        if (sameId(post.author, req.authUser._id)) return res.status(400).json({ success: false, message: 'That is your own post.' });
        const reason = String((req.body || {}).reason || '').trim().slice(0, 200);
        await SocialLink.updateOne({ kind: 'report', from: req.authUser._id, to: post._id }, { $setOnInsert: { kind: 'report', from: req.authUser._id, to: post._id, reason } }, { upsert: true });
        const n = await SocialLink.countDocuments({ kind: 'report', to: post._id });
        if (n >= HIDE_AFTER_REPORTS && !post.hiddenAt) await SocialPost.updateOne({ _id: post._id }, { $set: { hiddenAt: new Date() } });
        return res.json({ success: true });
      } catch (error) { return fail(res, 'report', error); }
    });

    // ── TAGGING ───────────────────────────────────────────────────────
    app.get('/api/social/my-items', socialRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const mine = [me.symbolId];
        if (!me.shopOwnerId) (await User.find({ shopOwnerId: me._id }).select('symbolId').lean()).forEach((s) => mine.push(s.symbolId));
        const items = await CreatorItem.find({ ownerSymbolId: { $in: mine } }).select('_id ownerSymbolId title price currency').sort({ position: 1 }).limit(100).lean();
        return res.json({ success: true, items: items.map((it) => ({ id: String(it._id), shop: it.ownerSymbolId, title: it.title, price: it.price, currency: it.currency })) });
      } catch (error) { return fail(res, 'items', error); }
    });
  }

  return { mount };
}

module.exports = { hashtagsOf, createSocial, SOCIAL_MEDIA_PATH: MEDIA_PATH, sniff };
