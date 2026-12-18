// models/ToolMessage.js — a message an app sent a person through Helloo
// (lib/toolMessages.js). Only to people who allowed it: 'needed' (receipts,
// alerts, replies) or 'offer' (a promotion the app pays them to read — the
// payment is an ordinary Ads & Earn view of `campaign`). The app never
// learns the person's number; it writes to their ID in the app.
const mongoose = require('mongoose');

const ToolMessageSchema = new mongoose.Schema(
  {
    clientId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['needed', 'offer'], required: true },
    title: { type: String, required: true, maxlength: 80 },
    body: { type: String, default: '', maxlength: 1000 },
    link: { type: String, default: '' },
    campaign: { type: mongoose.Schema.Types.ObjectId, ref: 'AdCampaign', default: null },
    readAt: { type: Date, default: null },
    reportedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
ToolMessageSchema.index({ userId: 1, clientId: 1, createdAt: -1 });
ToolMessageSchema.index({ clientId: 1, createdAt: -1 });
// Kept for six months.
ToolMessageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 183 * 24 * 60 * 60 });

module.exports = mongoose.models.ToolMessage || mongoose.model('ToolMessage', ToolMessageSchema);
