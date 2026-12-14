const mongoose = require('mongoose');

// A cheer for a shop's milestone on GLOOBAL Soocial (14 Dec 2026): "Meena's
// Kitchen turned 2", "Kaka Bakery reached 1,000 followers". One cheer per
// face, per shop, per milestone; the unique index holds that.
const socialCheerSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fromSide: { type: String, enum: ['self', 'shop'], default: 'shop' },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    shopSide: { type: String, enum: ['self', 'shop'], default: 'shop' },
    // Which milestone: "years:2", "followers:1000".
    key: { type: String, required: true, maxlength: 40 },
  },
  { timestamps: true }
);
socialCheerSchema.index({ shop: 1, shopSide: 1, key: 1, from: 1, fromSide: 1 }, { unique: true, name: 'one_cheer_per_face' });

module.exports = mongoose.model('SocialCheer', socialCheerSchema);
