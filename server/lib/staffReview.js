// server/lib/staffReview.js
//
// ── GLOOBAL STAFF: WHAT THE PUBLIC REPORTED, AND WHAT PAYS BY ITSELF ──────
//
// Three places let anybody report something: Needed nearby (lib/needs.js),
// Used (lib/used.js) and Social (lib/social.js). Three different people
// reporting one thing hides it on the spot. Until now nobody at GLOOBAL
// could see what was reported, what was hidden, or put back something
// hidden wrongly. This is that desk:
//
//   GET  /api/admin/reports?kind=all|need|used|post&show=hidden|reported
//        Everything reported or hidden, the newest first.   Admin, Support, Risk
//   POST /api/admin/reports/:kind/:id/restore { reason }
//        Shown again, its reports cleared.                  Admin, Risk
//   POST /api/admin/reports/:kind/:id/hide    { reason }
//        Hidden now, without waiting for three reports.     Admin, Risk
//
// And the payments that run by themselves (lib/rent.js: rent and autopay):
//
//   GET  /api/admin/autopays
//        How many there are, what they add up to each month, and the ones
//        whose last try did not go through.                 Admin, Finance, Support
//
// Staff see who posted a thing (name and GLOOBAL ID), never who reported
// it — only how many did. Nothing here moves money. Every restore and hide
// is written to the audit log with the reason given.
const mongoose = require('mongoose');

const KINDS = ['need', 'used', 'post'];
const clean = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
const oid = (v) => (mongoose.Types.ObjectId.isValid(String(v || '')) ? new mongoose.Types.ObjectId(String(v)) : null);
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const firstName = (u) => String((u && u.fullName) || '').split(' ')[0] || 'Someone';

function createStaffReview({ staff, User, Need = require('../models/Need'), UsedItem = require('../models/UsedItem'), SocialPost = require('../models/SocialPost'), SocialLink = require('../models/SocialLink'), RentPlace = require('../models/RentPlace'), lookupLimit, writeLimit, now = () => Date.now() }) {
  // One shape for the three kinds: how each stores "hidden" and its reports,
  // who made it, and what a line of it reads as. Needed nearby and Used keep
  // who reported on the thing itself; Social keeps a link per report, with
  // the reason the person gave.
  const onDoc = (model, openStatus) => ({
    load: async () => (await model.find({ $or: [{ status: 'hidden' }, { status: openStatus, 'reports.0': { $exists: true } }] }).sort({ updatedAt: -1 }).limit(100).lean()).map((d) => ({ d, reports: (d.reports || []).length, reasons: [] })),
    count: async (d) => (d.reports || []).length,
    clear: async (d) => { d.reports = []; },
  });
  const KIND = {
    need: Object.assign({
      model: Need, owner: 'owner', label: 'Needed nearby',
      hidden: (d) => d.status === 'hidden',
      title: (d) => d.title, where: (d) => d.area || '',
      hide: (d) => { d.status = 'hidden'; },
      show: (d) => { d.status = 'open'; },
    }, onDoc(Need, 'open')),
    used: Object.assign({
      model: UsedItem, owner: 'owner', label: 'Used',
      hidden: (d) => d.status === 'hidden',
      title: (d) => d.title, where: (d) => d.area || '',
      hide: (d) => { d.status = 'hidden'; },
      show: (d) => { d.status = 'live'; },
    }, onDoc(UsedItem, 'live')),
    post: {
      model: SocialPost, owner: 'author', label: 'Social',
      hidden: (d) => Boolean(d.hiddenAt),
      title: (d) => clean(d.caption, 120) || (d.format === 'post' ? 'A post with no words' : `A ${d.format} with no words`), where: () => '',
      hide: (d) => { d.hiddenAt = new Date(now()); },
      show: (d) => { d.hiddenAt = null; },
      load: async () => {
        const links = await SocialLink.find({ kind: 'report' }).select('to reason').sort({ createdAt: -1 }).limit(2000).lean();
        const byPost = new Map();
        for (const l of links) { const e = byPost.get(String(l.to)) || { n: 0, reasons: [] }; e.n += 1; if (l.reason && e.reasons.length < 3 && !e.reasons.includes(l.reason)) e.reasons.push(clean(l.reason, 80)); byPost.set(String(l.to), e); }
        const ids = [...byPost.keys()].map(oid).filter(Boolean);
        const posts = await SocialPost.find({ removedAt: null, $or: [{ hiddenAt: { $ne: null } }, { _id: { $in: ids } }] }).sort({ updatedAt: -1 }).limit(100).lean();
        return posts.map((d) => { const e = byPost.get(String(d._id)) || { n: 0, reasons: [] }; return { d, reports: e.n, reasons: e.reasons }; });
      },
      count: async (d) => SocialLink.countDocuments({ kind: 'report', to: d._id }),
      // Cleared, or the very next report would hide it again.
      clear: async (d) => { await SocialLink.deleteMany({ kind: 'report', to: d._id }); },
    },
  };

  async function reports({ kind = 'all', show = '' } = {}) {
    const kinds = KINDS.includes(kind) ? [kind] : KINDS;
    const found = await Promise.all(kinds.map(async (k) => (await KIND[k].load()).map((r) => Object.assign({ k }, r))));
    let rows = found.flat();
    if (show === 'hidden') rows = rows.filter(({ k, d }) => KIND[k].hidden(d));
    if (show === 'reported') rows = rows.filter(({ k, d }) => !KIND[k].hidden(d));
    const ids = [...new Set(rows.map(({ k, d }) => String(d[KIND[k].owner] || '')).filter(Boolean))].map(oid).filter(Boolean);
    const who = new Map((ids.length ? await User.find({ _id: { $in: ids } }).select('_id symbolId fullName').lean() : []).map((u) => [String(u._id), u]));
    const items = rows.map(({ k, d, reports: n, reasons }) => {
      const u = who.get(String(d[KIND[k].owner] || ''));
      return {
        kind: k, kindLabel: KIND[k].label, id: String(d._id), title: KIND[k].title(d), where: KIND[k].where(d),
        hidden: KIND[k].hidden(d), reports: n, reasons,
        by: u ? { name: u.fullName || '', gloobalId: u.symbolId || '' } : null,
        at: d.createdAt, changedAt: d.updatedAt,
      };
    }).sort((a, b) => (Number(b.hidden) - Number(a.hidden)) || (b.reports - a.reports) || (new Date(b.changedAt) - new Date(a.changedAt)));
    return {
      counts: { hidden: items.filter((i) => i.hidden).length, reported: items.filter((i) => !i.hidden).length, byKind: Object.fromEntries(KINDS.map((k) => [k, items.filter((i) => i.kind === k).length])) },
      hideAt: 3, items: items.slice(0, 150),
    };
  }

  async function act(req, action) {
    const k = KIND[String(req.params.kind || '')];
    const id = oid(req.params.id);
    const reason = clean(req.body && req.body.reason, 200);
    if (!k || !id) return { status: 404, body: { success: false, message: 'That is not here.' } };
    if (reason.length < 4) return { status: 400, body: { success: false, code: 'reason', message: 'Say why, in a few words. It is kept in the audit log.' } };
    const d = await k.model.findById(id);
    if (!d) return { status: 404, body: { success: false, message: 'That is not here any more.' } };
    const was = k.hidden(d);
    const had = await k.count(d);
    if (action === 'restore' ? !was && !had : was) return { status: 409, body: { success: false, code: 'same', message: action === 'restore' ? 'It is already showing, with no reports on it.' : 'It is already hidden.' } };
    if (action === 'restore') { k.show(d); await k.clear(d); } else k.hide(d);
    await d.save();
    staff.audit(req, req.staff._id, `report.${action}`, 'success', `${k.label}: "${clean(k.title(d), 60)}" ${action === 'restore' ? 'shown again' : 'hidden'} by ${firstName(req.staff)} — ${reason}`, { kind: req.params.kind, id: String(id) });
    return { status: 200, body: { success: true, hidden: k.hidden(d), reports: await k.count(d) } };
  }

  // Rent and autopay places that pay by themselves: totals by currency, and
  // the ones whose latest try did not go through.
  async function autopays() {
    const places = await RentPlace.find({ active: true, kind: 'live' }).select('userId name counterpartySymbolId amount currency dueDay mode purpose mandateAt attempts createdAt').sort({ createdAt: -1 }).limit(2000).lean();
    const auto = places.filter((p) => p.mode === 'auto' && p.mandateAt);
    const last = (p) => (p.attempts && p.attempts.length ? p.attempts[p.attempts.length - 1] : null);
    // The job writes 'paid', 'short' (not enough balance) or 'failed'.
    const trouble = auto.filter((p) => { const a = last(p); return a && a.outcome && a.outcome !== 'paid'; });
    const totals = {};
    for (const p of auto) {
      const t = totals[p.currency] || (totals[p.currency] = { currency: p.currency, count: 0, monthly: 0, rent: 0, autopay: 0 });
      t.count += 1; t.monthly += Number(p.amount) || 0; t[p.purpose === 'autopay' ? 'autopay' : 'rent'] += 1;
    }
    const ids = [...new Set(trouble.map((p) => String(p.userId)))].map(oid).filter(Boolean);
    const who = new Map((ids.length ? await User.find({ _id: { $in: ids } }).select('_id symbolId fullName').lean() : []).map((u) => [String(u._id), u]));
    return {
      saved: places.length, byItself: auto.length, asks: places.length - auto.length,
      totals: Object.values(totals).map((t) => Object.assign(t, { monthly: round2(t.monthly) })).sort((a, b) => b.count - a.count),
      trouble: trouble.slice(0, 100).map((p) => {
        const a = last(p); const u = who.get(String(p.userId));
        return { id: String(p._id), name: p.name, purpose: p.purpose || 'rent', amount: p.amount, currency: p.currency, dueDay: p.dueDay, to: p.counterpartySymbolId, by: u ? { name: u.fullName || '', gloobalId: u.symbolId || '' } : null, month: a.month, outcome: a.outcome, at: a.at };
      }),
    };
  }

  function mount(app) {
    const fail = (res, where, error) => { console.error(`staff review ${where} error:`, error); return res.status(500).json({ success: false, message: 'Could not do that just now.' }); };
    app.get('/api/admin/reports', lookupLimit, staff.requireStaff(['admin', 'support', 'risk'], 'view.reports'), async (req, res) => {
      try { return res.json({ success: true, ...(await reports({ kind: String(req.query.kind || 'all'), show: String(req.query.show || '') })) }); } catch (e) { return fail(res, 'reports', e); }
    });
    for (const action of ['restore', 'hide']) {
      app.post(`/api/admin/reports/:kind/:id/${action}`, writeLimit, staff.requireStaff(['admin', 'risk'], `report.${action}`), async (req, res) => {
        try { const r = await act(req, action); return res.status(r.status).json(r.body); } catch (e) { return fail(res, action, e); }
      });
    }
    app.get('/api/admin/autopays', lookupLimit, staff.requireStaff(['admin', 'finance', 'support'], 'view.autopays'), async (req, res) => {
      try { return res.json({ success: true, ...(await autopays()) }); } catch (e) { return fail(res, 'autopays', e); }
    });
  }

  return { mount, reports, act, autopays };
}

module.exports = { createStaffReview, KINDS };
