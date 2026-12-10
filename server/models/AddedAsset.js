// models/AddedAsset.js — money a person added to My Assets themselves
// (lib/addedAssets.js). One row per person and currency: what is held now,
// and the running totals in and out. Every movement also has its own
// Transaction ('assets_add' / 'assets_takeout') and LedgerEntry.
//
// It is never lent out. It sits in the platform account 'assets_added',
// standing in for the partner bank's account until that bank is connected.
const mongoose = require('mongoose');

const AddedAssetSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    currency: { type: String, required: true, uppercase: true },
    amount: { type: Number, required: true, default: 0, min: 0 },
    addedTotal: { type: Number, default: 0, min: 0 },
    takenTotal: { type: Number, default: 0, min: 0 },
    // Interest the partner bank pays on it. Stays 0 until the bank is
    // connected and reports it; never estimated here.
    bankInterest: { type: Number, default: 0, min: 0 },
    firstAddedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
AddedAssetSchema.index({ userId: 1, currency: 1 }, { unique: true });
AddedAssetSchema.index({ currency: 1, amount: 1 });

module.exports = mongoose.models.AddedAsset || mongoose.model('AddedAsset', AddedAssetSchema);
