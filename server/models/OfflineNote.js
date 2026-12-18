// models/OfflineNote.js — one payment made with no internet (lib/offlinePay.js):
// the payer's phone signed it, the shop's phone checked it. Each note number
// of a pocket counts once, whoever brings it in first.
const mongoose = require('mongoose');

const OfflineNoteSchema = new mongoose.Schema(
  {
    pocketId: { type: mongoose.Schema.Types.ObjectId, ref: 'OfflinePocket', required: true },
    n: { type: Number, required: true, min: 1 },
    payerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    toUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    toSymbolId: { type: String, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, required: true },
    madeAt: { type: Date, required: true },
    raw: { type: String, required: true },
    // queued → paying → paid. 'over': the pocket was already spent (paid from
    // the payer's own balance instead); 'owed': that wasn't possible either.
    status: { type: String, enum: ['queued', 'paying', 'paid', 'over', 'owed', 'failed'], default: 'queued' },
    paidFrom: { type: String, enum: ['', 'pocket', 'balance'], default: '' },
    referenceId: { type: String, default: '' },
    broughtBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    tries: { type: Number, default: 0 },
  },
  { timestamps: true }
);
OfflineNoteSchema.index({ pocketId: 1, n: 1 }, { unique: true });
OfflineNoteSchema.index({ toUserId: 1, createdAt: -1 });
OfflineNoteSchema.index({ payerId: 1, createdAt: -1 });

module.exports = mongoose.models.OfflineNote || mongoose.model('OfflineNote', OfflineNoteSchema);
