// One person (or shop) having watched one status. Only the status's owner
// can read these (GET /api/social/stories/:id/viewers), and a status's
// own author is never recorded. (15 Dec 2026, the founder: "allow me to
// see who watched it, liked it, messaged on it".)
const mongoose = require('mongoose');

const socialStoryViewSchema = new mongoose.Schema(
  {
    story: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    viewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    viewerSide: { type: String, enum: ['self', 'shop'], default: 'self' },
  },
  { timestamps: true }
);
socialStoryViewSchema.index({ story: 1, viewer: 1, viewerSide: 1 }, { unique: true, name: 'one_view_per_face' });
socialStoryViewSchema.index({ story: 1, createdAt: -1 });

module.exports = mongoose.models.SocialStoryView || mongoose.model('SocialStoryView', socialStoryViewSchema);
