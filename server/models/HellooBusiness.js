const mongoose = require('mongoose');

// A shop's Business chat on Helloo (lib/hellooBusiness.js, 29 Dec 2026): who
// answers its chats (the shop's own system, its team, or both), the key its
// system uses, where Helloo sends new messages, and its team.
//
// One document per shop account. `shopId` is the account a request acts as
// (?as=): the owner's own account for a first shop, or a shop account.
// The key is kept as a hash; the secret is shown once. The signing secret is
// kept as it is, because every delivery is signed with it.
const teamSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, default: '', maxlength: 60 },
    // 'answer': chats only. `payments`: may ask to be paid in a chat.
    role: { type: String, enum: ['answer'], default: 'answer' },
    payments: { type: Boolean, default: false },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const hellooBusinessSchema = new mongoose.Schema(
  {
    shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // 'people': the team answers in Helloo. 'first': the shop's system
    // answers, a person takes over when needed. 'only': the system only.
    mode: { type: String, enum: ['people', 'first', 'only'], default: 'people' },
    handover: {
      ask: { type: Boolean, default: true },
      stuck: { type: Boolean, default: true },
      money: { type: Boolean, default: true },
    },
    keyId: { type: String, default: '', index: true },
    keyHash: { type: String, default: '' },
    keyMadeAt: { type: Date, default: null },
    signingSecret: { type: String, default: '' },
    webhookUrl: { type: String, default: '', maxlength: 300 },
    events: {
      message: { type: Boolean, default: true },
      payment: { type: Boolean, default: true },
      handover: { type: Boolean, default: true },
    },
    away: { type: String, default: '', maxlength: 300 },
    team: { type: [teamSchema], default: [] },
    lastDeliveryAt: { type: Date, default: null },
    lastDeliveryOk: { type: Boolean, default: null },
  },
  { timestamps: true }
);
hellooBusinessSchema.index({ 'team.userId': 1 }, { sparse: true });

module.exports = mongoose.model('HellooBusiness', hellooBusinessSchema);
