// models/ClipShare.js — a share of a film's sale paid to the person whose
// clip led to it (lib/filmClips.js). One row per payment the viewer made;
// `key` makes sure each is shared once, however often it is tried.
const mongoose = require('mongoose');

const ClipShareSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    watch: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialWatch', required: true },
    film: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', required: true, index: true },
    clip: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', required: true, index: true },
    maker: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fan: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    viewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sale: { type: Number, required: true },
    percent: { type: Number, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: '' },
    status: { type: String, enum: ['paid', 'skipped', 'failed'], required: true },
    why: { type: String, default: '' },
    moveSeq: { type: Number, default: null },
    referenceId: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.models.ClipShare || mongoose.model('ClipShare', ClipShareSchema);
