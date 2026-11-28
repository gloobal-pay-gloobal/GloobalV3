const mongoose = require('mongoose');

// "This name is ours" (28 Nov): a brand asks for a creator name somebody
// else holds. See lib/nameClaims.js for the rules.
const nameClaimSchema = new mongoose.Schema(
  {
    handle: { type: String, required: true, trim: true, index: true },
    // Who asks, and which of their shops the name would go to.
    claimantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    toShopId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    brand: { type: String, required: true, trim: true, maxlength: 80 },
    proof: { type: String, required: true, trim: true, maxlength: 600 },
    registration: { type: String, default: '', trim: true, maxlength: 80 },
    // Who held it when the claim was made.
    holderShopId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    holderAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    holderName: { type: String, default: '' },
    heldSince: { type: Date, default: null },
    // What the holder paid for the name, if they bought it (0 = picked it).
    holderPaid: { type: Number, default: 0 },
    holderPaidCurrency: { type: String, default: '' },
    // The holder's side, said once.
    holderReply: { type: String, default: '', trim: true, maxlength: 600 },
    holderRepliedAt: { type: Date, default: null },
    // open → accepted → moved, or open → refused / withdrawn.
    status: { type: String, enum: ['open', 'accepted', 'moved', 'refused', 'withdrawn'], default: 'open', index: true },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    // The reason, shown to both sides and written into the name's history.
    reason: { type: String, default: '', trim: true, maxlength: 300 },
    // Accepted: the name moves at this time, or sooner if the holder has
    // picked their new name.
    moveAt: { type: Date, default: null },
    nextFirst: { type: String, default: '' },
    nextLast: { type: String, default: '' },
    movedAt: { type: Date, default: null },
    holderNewHandle: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('NameClaim', nameClaimSchema);
