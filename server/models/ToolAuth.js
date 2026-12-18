// models/ToolAuth.js — one "Sign in with GLOOBAL" attempt
// (lib/signInWithGloobal.js): asked by the app, answered by the person, then
// a one-time code the app swaps for tokens. Gone after ten minutes.
const mongoose = require('mongoose');

const ToolAuthSchema = new mongoose.Schema(
  {
    reqId: { type: String, required: true, unique: true },
    clientId: { type: String, required: true },
    redirectUri: { type: String, required: true },
    scopes: { type: [String], default: [] },
    state: { type: String, default: '' },
    nonce: { type: String, default: '' },
    codeChallenge: { type: String, default: '' },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    granted: { type: [String], default: [] },
    authTime: { type: Date, default: null },
    codeHash: { type: String, default: '' },
    codeExpiresAt: { type: Date, default: null },
    usedAt: { type: Date, default: null },
    answer: { type: String, enum: ['', 'allowed', 'denied'], default: '' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);
ToolAuthSchema.index({ codeHash: 1 }, { sparse: true });
ToolAuthSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.ToolAuth || mongoose.model('ToolAuth', ToolAuthSchema);
