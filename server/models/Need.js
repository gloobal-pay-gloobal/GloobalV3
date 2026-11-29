const mongoose = require('mongoose');

// One thing a person says they need and cannot find nearby (lib/needs.js) —
// the demand side of GLOOBAL बाज़ार. Others near them add themselves
// ("I need this too"), and anybody who can supply it says so. Nothing here
// moves or holds money; GLOOBAL only shows the need and connects people.
const needSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, maxlength: 80 },
    category: { type: String, enum: ['food', 'daily', 'repair', 'home', 'health', 'learning', 'transport', 'other'], default: 'other', index: true },
    // How often it is wanted: a shop builds for "daily" differently.
    often: { type: String, enum: ['once', 'weekly', 'daily'], default: 'once' },
    // What they would pay, when they said. 0 = not said.
    price: { type: Number, default: 0, min: 0 },
    currency: { type: String, required: true, index: true },
    // The asker's words for where and the place rounded to about 100 m.
    // Readers get the words and a distance, never the place.
    area: { type: String, default: '', maxlength: 60 },
    place: { lat: { type: Number, default: null }, lng: { type: Number, default: null } },
    // Everybody who needs it, the owner first.
    wants: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    // Everybody who said "I can supply this", with their line.
    offers: {
      type: [{ _id: false, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, note: { type: String, default: '', maxlength: 140 }, at: { type: Date, default: Date.now } }],
      default: [],
    },
    status: { type: String, enum: ['open', 'found', 'removed', 'hidden'], default: 'open', index: true },
    expiresAt: { type: Date, required: true },
    reports: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Need', needSchema);
