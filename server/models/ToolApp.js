// models/ToolApp.js — an app registered to "Sign in with GLOOBAL"
// (lib/signInWithGloobal.js). Made by a verified GLOOBAL ID (its owner);
// the secret is kept only as a hash and shown once when made.
const mongoose = require('mongoose');

const ToolAppSchema = new mongoose.Schema(
  {
    clientId: { type: String, required: true, unique: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, maxlength: 40 },
    about: { type: String, default: '', maxlength: 200 },
    homeUrl: { type: String, default: '' },
    redirectUris: { type: [String], default: [] },
    // A page-only app (no server of its own) proves itself with PKCE alone.
    publicClient: { type: Boolean, default: false },
    secretHash: { type: String, default: '' },
    status: { type: String, enum: ['active', 'off'], default: 'active' },
    // People who reported its Helloo messages; at REPORTS_STOP its
    // messaging is stopped (lib/toolMessages.js).
    reports: { type: Number, default: 0, min: 0 },
    messagingStopped: { type: Boolean, default: false },
  },
  { timestamps: true }
);
ToolAppSchema.index({ ownerId: 1 });

module.exports = mongoose.models.ToolApp || mongoose.model('ToolApp', ToolAppSchema);
