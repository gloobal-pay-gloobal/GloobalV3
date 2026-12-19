// models/VideoPrint.js — a video's fingerprint (lib/videoPrint.js): two tiny
// codes a second of what it looks like, never the pictures. Kept for every
// video posted, so a paid film's clips and copies can be recognised
// (lib/filmClips.js).
const mongoose = require('mongoose');

const VideoPrintSchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', required: true, unique: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    codes: { type: [String], required: true },
    flat: { type: [Boolean], default: [] },
    seconds: { type: Number, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.models.VideoPrint || mongoose.model('VideoPrint', VideoPrintSchema);
