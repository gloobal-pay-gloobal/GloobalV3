// server/lib/nameClaims.js
//
// ── "THIS NAME IS OURS" (28 Nov) ─────────────────────────────────────────
//
// The founder: about 600 big brands are locked (lib/reservedBrands.js), but
// there are more brands than any list can hold. So for the rest: when a
// brand complains, GLOOBAL looks at the name's history and gives the name
// back to it — "if we didn't lock haldiram and someone else picked it, later
// we shift it back to haldiram and they pick another; they already know the
// reason."
//
// How it goes:
//   1 The brand, from one of its own shops, says the name is theirs and
//     why: the brand, its proof in words, a registration number if any.
//   2 The holder is told at once and may answer, once. GLOOBAL decides
//     with both sides in front of it, and the name's history beside them.
//   3 A GLOOBAL reviewer accepts or refuses, always with a reason.
//   4 Accepted: the holder has NOTICE_DAYS to pick a new name. The name
//     moves when they pick, or when the notice runs out. Their shop keeps
//     its items, reviews, look and money — only the name moves, exactly as
//     when a name is sold (lib/names.js).
//   5 The move is written into the name's public history as "returned",
//     with the reason, and searching the old name says where the shop
//     went for 30 days, the same "new owner" note a sale leaves.
//
// No money moves here. If the holder bought the name, what they paid is
// shown to the reviewer; making that good is settled between people, not
// by this code.
//
// Limits: one open claim per name; three open claims per account; a claim
// GLOOBAL refused cannot be made again by the same account for 90 days.

const DAY = 24 * 3600 * 1000;
const NOTICE_DAYS = 7;
const OPEN_PER_ACCOUNT = 3;
const AGAIN_AFTER = 90 * DAY;

class NameClaimError extends Error {
  constructor(code, message, status = 409) { super(message); this.code = code; this.status = status; }
}
const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

function createNameClaims({
  User, NameClaim, NameHistory, NameListing, NameThread, Notification,
  withAtomicSession, buildCreatorHandle, shops, isReviewer,
  now = () => new Date(),
}) {
  const notify = (userId, title, message, meta) =>
    Promise.resolve(Notification.create({ userId, type: 'offer', title: String(title).slice(0, 100), message: String(message).slice(0, 500), metadata: meta || {} })).catch(() => {});
  const ownedShopIds = async (accountId) => [accountId, ...(await shops.idsOf(accountId))].map(String);
  const accountOf = (shop) => (shop.shopOwnerId ? shop.shopOwnerId : shop._id);
  const shopName = (u) => { const p = (u && u.creatorProfile) || {}; return [p.handleFirst, p.handleLast].filter(Boolean).join(' ') || p.handle || ''; };
  const fail = (code, message, status) => { throw new NameClaimError(code, message, status); };

  // ── 1. THE BRAND ASKS ────────────────────────────────────────────────
  async function file(me, handleRaw, body = {}) {
    const handle = clean(handleRaw, 80).toLowerCase();
    const brand = clean(body.brand, 80);
    const proof = clean(body.proof, 600);
    const registration = clean(body.registration, 80);
    if (!handle) fail('handle', 'Which name?', 400);
    if (brand.length < 2) fail('brand', 'Say which brand or business the name belongs to.', 400);
    if (proof.length < 20) fail('proof', 'Say how the name is yours, in a sentence or two: since when, where it is registered, where people know it from.', 400);

    const holder = await User.findOne({ 'creatorProfile.handle': handle }).lean();
    if (!holder) fail('free', 'Nobody holds that name. You can simply take it.', 404);
    const mine = await ownedShopIds(me._id);
    if (mine.includes(String(holder._id))) fail('own', 'That name is already yours.', 400);

    // The shop the name would go to: one of the claimant's own, set up.
    const toId = body.shopId && mine.includes(String(body.shopId)) ? body.shopId : me._id;
    const toShop = await User.findById(toId).lean();
    if (!toShop || !toShop.creatorProfile) fail('no_shop', 'Set up your shop first, then ask for the name.', 409);

    if (await NameClaim.findOne({ handle, status: { $in: ['open', 'accepted'] } }).lean()) fail('already', 'GLOOBAL is already looking at a claim on this name.');
    if ((await NameClaim.countDocuments({ claimantId: me._id, status: 'open' })) >= OPEN_PER_ACCOUNT) fail('too_many', `You have ${OPEN_PER_ACCOUNT} claims open. Wait for GLOOBAL to decide one.`, 429);
    if (await NameClaim.findOne({ handle, claimantId: me._id, status: 'refused', decidedAt: { $gt: new Date(now().getTime() - AGAIN_AFTER) } }).lean()) fail('refused_recently', 'GLOOBAL refused this claim recently. You can ask again 90 days after that.', 429);

    // How the holder came by the name: bought (and for how much), or picked.
    const last = await NameHistory.find({ handle }).sort({ at: -1 }).limit(1).lean();
    const bought = last[0] && String(last[0].toShopId) === String(holder._id) ? last[0] : null;
    const [row] = await NameClaim.create([{
      handle, claimantId: me._id, toShopId: toShop._id, brand, proof, registration,
      holderShopId: holder._id, holderAccountId: accountOf(holder), holderName: shopName(holder),
      heldSince: bought ? bought.at : holder.createdAt || null,
      holderPaid: bought && bought.kind !== 'returned' ? Number(bought.price) || 0 : 0,
      holderPaidCurrency: bought ? bought.currency || '' : '',
      status: 'open',
    }]);
    notify(accountOf(holder), `Somebody says ${handle} is their brand's name`, `${brand} has asked GLOOBAL for the name. Nothing changes yet. You can tell GLOOBAL your side once, from Names.`, { nameClaim: String(row._id) });
    return row;
  }

  // ── 2. THE HOLDER'S SIDE, ONCE ───────────────────────────────────────
  async function reply(me, id, textRaw) {
    const text = clean(textRaw, 600);
    if (text.length < 5) fail('text', 'Say your side in a sentence or two.', 400);
    const c = await NameClaim.findById(id);
    if (!c || String(c.holderAccountId) !== String(me._id)) fail('not_found', 'No such claim.', 404);
    if (c.status !== 'open') fail('decided', 'GLOOBAL has already decided this one.');
    if (c.holderReply) fail('replied', 'You have already told GLOOBAL your side.');
    c.holderReply = text; c.holderRepliedAt = now();
    await c.save();
    return c;
  }

  async function withdraw(me, id) {
    const c = await NameClaim.findById(id);
    if (!c || String(c.claimantId) !== String(me._id)) fail('not_found', 'No such claim.', 404);
    if (c.status !== 'open') fail('decided', 'GLOOBAL has already decided this one.');
    c.status = 'withdrawn'; c.decidedAt = now();
    await c.save();
    notify(c.holderAccountId, `The claim on ${c.handle} was withdrawn`, 'The name stays yours.', { nameClaim: String(c._id) });
    return c;
  }

  // ── 3. GLOOBAL DECIDES, WITH A REASON ────────────────────────────────
  async function decide(reviewer, id, { accept, reason: reasonRaw } = {}) {
    const reason = clean(reasonRaw, 300);
    if (reason.length < 10) fail('reason', 'Write the reason. Both sides read it, and it goes into the name\'s history.', 400);
    const c = await NameClaim.findById(id);
    if (!c) fail('not_found', 'No such claim.', 404);
    if (c.status !== 'open') fail('decided', 'Already decided.');
    // A reviewer does not decide on a name they are a side of.
    const sides = [String(c.claimantId), String(c.holderAccountId)];
    if (sides.includes(String(reviewer._id))) fail('own_side', 'You are a side in this claim, so somebody else has to decide it.', 403);
    c.decidedBy = reviewer._id; c.decidedAt = now(); c.reason = reason;
    if (accept) {
      c.status = 'accepted';
      c.moveAt = new Date(now().getTime() + NOTICE_DAYS * DAY);
      await c.save();
      notify(c.holderAccountId, `${c.handle} is going back to ${c.brand}`, `GLOOBAL's reason: ${reason} Pick your shop's new name within ${NOTICE_DAYS} days, from Names. Your items, reviews and money stay with your shop.`, { nameClaim: String(c._id) });
      notify(c.claimantId, `${c.handle} will be yours`, `GLOOBAL accepted your claim. The name moves when its holder picks a new one, or in ${NOTICE_DAYS} days.`, { nameClaim: String(c._id) });
    } else {
      c.status = 'refused';
      await c.save();
      notify(c.claimantId, `GLOOBAL did not move ${c.handle}`, `The reason: ${reason}`, { nameClaim: String(c._id) });
      notify(c.holderAccountId, `${c.handle} stays yours`, `GLOOBAL looked at the claim and refused it. The reason: ${reason}`, { nameClaim: String(c._id) });
    }
    return c;
  }

  // ── 4. THE HOLDER PICKS A NEW NAME, AND THE NAME MOVES ───────────────
  async function pickNext(me, id, { first, last } = {}) {
    const c = await NameClaim.findById(id);
    if (!c || String(c.holderAccountId) !== String(me._id)) fail('not_found', 'No such claim.', 404);
    if (c.status !== 'accepted') fail('not_accepted', 'There is nothing to pick a name for.');
    const built = buildCreatorHandle(first, last);
    if (!built.ok) fail(built.code || 'invalid_handle', built.message, 400);
    if (built.handle === c.handle) fail('next_name', 'Your shop needs a different name.', 400);
    if (await User.exists({ 'creatorProfile.handle': built.handle })) fail('next_taken', `${built.handle} is taken. Pick another.`);
    c.nextFirst = clean(first, 40); c.nextLast = clean(last, 40);
    await c.save();
    return move(c._id);
  }

  // The one transaction: the holder's shop takes its new name (or is left
  // without one, if it picked none in time or its pick was taken meanwhile),
  // the brand's shop takes the name, the history says "returned" and why.
  async function move(id) {
    let out = null;
    await withAtomicSession(async (session) => {
      const c = await NameClaim.findById(id).session(session);
      if (!c || c.status !== 'accepted') return;
      const holder = await User.findById(c.holderShopId).session(session);
      const to = await User.findById(c.toShopId).session(session);
      // The name was sold or dropped meanwhile, or the brand's shop is gone:
      // there is nothing left to move.
      if (!holder || !holder.creatorProfile || holder.creatorProfile.handle !== c.handle || !to || !to.creatorProfile) {
        c.status = 'refused'; c.reason = `${c.reason} (The name was no longer with the same shop when the notice ended.)`.slice(0, 300);
        await c.save({ session });
        out = c; return;
      }
      const held = holder.creatorProfile;
      const next = c.nextFirst ? buildCreatorHandle(c.nextFirst, c.nextLast) : { ok: false };
      const nextFree = next.ok && next.handle !== c.handle && !(await User.exists({ 'creatorProfile.handle': next.handle }).session(session));
      if (nextFree) {
        await User.updateOne({ _id: holder._id }, { $set: { 'creatorProfile.handle': next.handle, 'creatorProfile.handleFirst': c.nextFirst, 'creatorProfile.handleLast': c.nextLast } }, { session });
      } else {
        await User.updateOne({ _id: holder._id }, { $unset: { 'creatorProfile.handle': 1 }, $set: { 'creatorProfile.handleFirst': '', 'creatorProfile.handleLast': '' } }, { session });
      }
      await User.updateOne({ _id: to._id }, { $set: { 'creatorProfile.handle': c.handle, 'creatorProfile.handleFirst': held.handleFirst || c.handle, 'creatorProfile.handleLast': held.handleLast || '' } }, { session });
      await NameHistory.create([{
        handle: c.handle, fromShopId: holder._id, toShopId: to._id,
        fromName: [held.handleFirst, held.handleLast].filter(Boolean).join(' ') || c.handle,
        toName: c.brand, fromNewHandle: nextFree ? next.handle : '',
        price: 0, currency: c.holderPaidCurrency || 'INR', kind: 'returned', reason: c.reason, at: now(),
      }], { session });
      // Nothing about the name is for sale or being bargained over any more.
      await NameListing.deleteOne({ handle: c.handle }, { session });
      await NameThread.updateMany({ handle: c.handle, status: { $in: ['open', 'deal'] } }, { $set: { status: 'closed' }, $push: { messages: { from: 'gloobal', text: 'This name went back to the brand it belongs to.', at: now() } } }, { session });
      c.status = 'moved'; c.movedAt = now(); c.holderNewHandle = nextFree ? next.handle : '';
      await c.save({ session });
      out = c;
    });
    if (out && out.status === 'moved') {
      notify(out.claimantId, `${out.handle} is yours now`, 'People find your shop under it from now on.', { nameClaim: String(out._id) });
      notify(out.holderAccountId, out.holderNewHandle ? `Your shop is now ${out.holderNewHandle}` : `${out.handle} has gone back to ${out.brand}`, out.holderNewHandle ? `${out.handle} went back to ${out.brand}. Everything else about your shop is as it was.` : 'Your shop has no name until you pick one. Everything else about it is as it was.', { nameClaim: String(out._id) });
    }
    return out;
  }

  // Accepted claims whose notice has run out move the next time anybody
  // looks. Nothing is on a timer.
  async function moveDue() {
    const due = await NameClaim.find({ status: 'accepted', moveAt: { $lt: now() } }).limit(20).lean();
    for (const c of due) await move(c._id).catch(() => {});
    return due.length;
  }

  // ── WHAT EACH SIDE SEES ──────────────────────────────────────────────
  const out = (c, role) => ({
    id: String(c._id), handle: c.handle, role, status: c.status, brand: c.brand, proof: c.proof, registration: c.registration,
    holderName: c.holderName, heldSince: c.heldSince, holderReply: c.holderReply, canReply: role === 'holder' && c.status === 'open' && !c.holderReply,
    reason: c.reason, decidedAt: c.decidedAt, moveAt: c.moveAt, movedAt: c.movedAt, holderNewHandle: c.holderNewHandle,
    mustPick: role === 'holder' && c.status === 'accepted', createdAt: c.createdAt,
    ...(role === 'reviewer' ? { holderPaid: c.holderPaid, holderPaidCurrency: c.holderPaidCurrency } : {}),
  });
  async function mine(me) {
    await moveDue();
    const rows = await NameClaim.find({ $or: [{ claimantId: me._id }, { holderAccountId: me._id }] }).sort({ createdAt: -1 }).limit(30).lean();
    return rows.map((c) => out(c, String(c.claimantId) === String(me._id) ? 'claimant' : 'holder'));
  }
  async function queue() {
    await moveDue();
    const rows = await NameClaim.find({ status: { $in: ['open', 'accepted'] } }).sort({ createdAt: 1 }).limit(50).lean();
    const list = [];
    for (const c of rows) {
      const history = await NameHistory.find({ handle: c.handle }).sort({ at: -1 }).limit(10).lean();
      const holder = await User.findById(c.holderShopId).lean();
      list.push({
        ...out(c, 'reviewer'),
        holderShopSince: holder ? holder.createdAt || null : null,
        history: history.map((h) => ({ at: h.at, from: h.fromName, to: h.toName, price: h.price, currency: h.currency, kind: h.kind || 'sale', reason: h.reason || '' })),
      });
    }
    return list;
  }

  function mount(app, { requireAuth, writeLimit, lookupLimit }) {
    const send = (res, error) => {
      if (error instanceof NameClaimError) return res.status(error.status).json({ success: false, code: error.code, message: error.message });
      console.error('name claim:', error);
      return res.status(500).json({ success: false, message: 'Could not do that right now.' });
    };
    const reviewerOnly = async (req, res, next) => {
      try { if (!(await isReviewer(req.authUser))) return res.status(403).json({ success: false, code: 'not_reviewer', message: 'Only GLOOBAL reviewers can do that.' }); return next(); } catch (e) { return send(res, e); }
    };
    // (Registered before /api/names/:handle so "claims" is never read as a name.)
    app.get('/api/names/claims', lookupLimit, requireAuth, async (req, res) => { try { res.json({ success: true, claims: await mine(req.authUser), noticeDays: NOTICE_DAYS }); } catch (e) { send(res, e); } });
    app.post('/api/names/claims/:id/reply', writeLimit, requireAuth, async (req, res) => { try { res.json({ success: true, claim: out(await reply(req.authUser, req.params.id, (req.body || {}).text), 'holder') }); } catch (e) { send(res, e); } });
    app.post('/api/names/claims/:id/withdraw', writeLimit, requireAuth, async (req, res) => { try { res.json({ success: true, claim: out(await withdraw(req.authUser, req.params.id), 'claimant') }); } catch (e) { send(res, e); } });
    app.post('/api/names/claims/:id/next', writeLimit, requireAuth, async (req, res) => { try { const c = await pickNext(req.authUser, req.params.id, req.body || {}); res.json({ success: true, claim: out(c, 'holder') }); } catch (e) { send(res, e); } });
    app.post('/api/names/:handle/claims', writeLimit, requireAuth, async (req, res) => { try { res.json({ success: true, claim: out(await file(req.authUser, req.params.handle, req.body || {}), 'claimant') }); } catch (e) { send(res, e); } });
    app.get('/api/review/name-claims', lookupLimit, requireAuth, reviewerOnly, async (req, res) => { try { res.json({ success: true, claims: await queue() }); } catch (e) { send(res, e); } });
    app.post('/api/review/name-claims/:id/decide', writeLimit, requireAuth, reviewerOnly, async (req, res) => { try { const b = req.body || {}; res.json({ success: true, claim: out(await decide(req.authUser, req.params.id, { accept: b.accept === true, reason: b.reason }), 'reviewer') }); } catch (e) { send(res, e); } });
  }

  return { mount, file, reply, withdraw, decide, pickNext, move, moveDue, mine, queue, NOTICE_DAYS, OPEN_PER_ACCOUNT };
}

module.exports = { createNameClaims, NameClaimError, NOTICE_DAYS };
