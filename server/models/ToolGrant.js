// models/ToolGrant.js — a person said yes to an app (lib/signInWithGloobal.js):
// what it may know about them. Taking it back ends every token it holds.
const mongoose = require('mongoose');

const ToolGrantSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    clientId: { type: String, required: true },
    scopes: { type: [String], default: [] },
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: true }
);
ToolGrantSchema.index({ userId: 1, clientId: 1 }, { unique: true });

module.exports = mongoose.models.ToolGrant || mongoose.model('ToolGrant', ToolGrantSchema);
