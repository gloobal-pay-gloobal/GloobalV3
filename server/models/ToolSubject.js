// models/ToolSubject.js — the ID a person has in one app that signs in with
// GLOOBAL (lib/signInWithGloobal.js): twenty GLOOBAL symbols, like a
// transaction ID. One per person per app, never shared by two people in the
// same app, and kept even when the person removes the app, so signing in
// again later is still the same person to it.
const mongoose = require('mongoose');

const ToolSubjectSchema = new mongoose.Schema(
  {
    clientId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    symbols: { type: String, required: true, match: /^[−+×=○□●■]{20}$/ },
  },
  { timestamps: true }
);
ToolSubjectSchema.index({ clientId: 1, userId: 1 }, { unique: true });
ToolSubjectSchema.index({ clientId: 1, symbols: 1 }, { unique: true });

module.exports = mongoose.models.ToolSubject || mongoose.model('ToolSubject', ToolSubjectSchema);
