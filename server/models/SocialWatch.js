// models/SocialWatch.js — one person paying to watch one priced video
// (lib/socialPay.js). Per second: a session approved with their PIN, the
// seconds actually played reported as it plays, and ONE payment when it
// stops. Once: a single payment, and how long it may be watched.
const mongoose = require('mongoose');

const socialWatchSchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', required: true },
    viewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    payee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    mode: { type: String, enum: ['second', 'once'], required: true },
    perMinute: { type: Number, default: 0 },
    // Most this session may charge: what was left of the video's cap for
    // this viewer when it started.
    cap: { type: Number, default: 0 },
    price: { type: Number, default: 0 },
    currency: { type: String, maxlength: 3, default: '' },
    // Seconds the viewer's balance (or the cap) allowed when it started.
    maxSeconds: { type: Number, default: 0 },
    approvedAt: { type: Date, default: null },
    // Seconds actually played, as reported; never more than the clock ran.
    seconds: { type: Number, default: 0 },
    lastBeatAt: { type: Date, default: null },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    // Bought through someone's clip of this film (lib/filmClips.js): they
    // get the film's clip share of each payment.
    viaClip: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', default: null },
    closedAt: { type: Date, default: null },
    // Money: paid so far, and one payment at a time.
    charged: { type: Number, default: 0 },
    paying: { type: Number, default: 0 },
    payingSeconds: { type: Number, default: 0 },
    payingAt: { type: Date, default: null },
    settledSeconds: { type: Number, default: 0 },
    short: { type: Boolean, default: false },
    refs: { type: [String], default: [] },
    // The payment's own key: for a one-time price it is the same for every
    // attempt at the same purchase, so a double tap pays once.
    key: { type: String, default: '' },
    // Payments that failed for a passing reason; retried, then given up.
    tries: { type: Number, default: 0 },
    // Once: paid at, and watchable until (null = for good).
    paidAt: { type: Date, default: null },
    until: { type: Date, default: null },
  },
  { timestamps: true }
);
socialWatchSchema.index({ post: 1, viewer: 1, createdAt: -1 });
socialWatchSchema.index({ status: 1, lastBeatAt: 1 });
socialWatchSchema.index({ payee: 1, createdAt: -1 });

module.exports = mongoose.models.SocialWatch || mongoose.model('SocialWatch', socialWatchSchema);
