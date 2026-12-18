// models/ToolToken.js — an access token an app holds for one person
// (lib/signInWithGloobal.js). Only its hash is kept; it lasts an hour.
const mongoose = require('mongoose');

const ToolTokenSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    clientId: { type: String, required: true },
    scopes: { type: [String], default: [] },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);
ToolTokenSchema.index({ userId: 1, clientId: 1 });
ToolTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.ToolToken || mongoose.model('ToolToken', ToolTokenSchema);
