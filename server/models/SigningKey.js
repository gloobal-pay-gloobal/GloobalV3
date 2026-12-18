// models/SigningKey.js — the key GLOOBAL signs "Sign in with GLOOBAL" ID
// tokens with (lib/signInWithGloobal.js). Made once, kept encrypted with a
// key derived from the server's secret, so it survives restarts and every
// server instance signs with the same one. OIDC_SIGNING_KEY overrides it.
const mongoose = require('mongoose');

const SigningKeySchema = new mongoose.Schema(
  {
    kid: { type: String, required: true, unique: true },
    use: { type: String, default: 'oidc' },
    alg: { type: String, default: 'RS256' },
    sealed: { type: String, required: true },
  },
  { timestamps: true }
);
SigningKeySchema.index({ use: 1, createdAt: 1 });

module.exports = mongoose.models.SigningKey || mongoose.model('SigningKey', SigningKeySchema);
