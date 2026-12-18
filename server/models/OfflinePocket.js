// models/OfflinePocket.js — money a person set aside on one phone to pay with
// no internet (lib/offlinePay.js). Moved, by an ordinary PIN payment, into
// GLOOBAL's Offline Pockets account, so spending online can never touch it;
// each offline payment is paid out of it to the shop once either phone is
// back online. `spent` only counts settled notes.
const mongoose = require('mongoose');

const OfflinePocketSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    currency: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    spent: { type: Number, default: 0, min: 0 },
    // The phone's public key (JWK, P-256). Its private half never leaves the phone.
    deviceKey: { type: mongoose.Schema.Types.Mixed, required: true },
    deviceKid: { type: String, required: true },
    // GLOOBAL's signed certificate the phone shows with every note.
    cert: { type: String, required: true },
    status: { type: String, enum: ['active', 'closed', 'blocked'], default: 'active' },
    fundRef: { type: String, default: '' },
    returnRef: { type: String, default: '' },
    returned: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
OfflinePocketSchema.index({ userId: 1, status: 1 });

module.exports = mongoose.models.OfflinePocket || mongoose.model('OfflinePocket', OfflinePocketSchema);
