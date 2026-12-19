// models/SchoolKid.js — a child's profile in GLOOBAL School's Question
// Centre (lib/questionCentre.js). A child has no account of their own: a
// parent adds them under the parent's GLOOBAL ID, with the parent's consent,
// and they play on the parent's Helloo. Only a first name, class and place
// are kept — no phone, no photo, no chats, no ads, no payments. They appear
// on leaderboards only if the parent turned that on.
const mongoose = require('mongoose');

const SchoolKidSchema = new mongoose.Schema(
  {
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, maxlength: 20 },
    classLevel: { type: Number, required: true, min: 1, max: 12 },
    school: { type: String, default: '', maxlength: 60 },
    city: { type: String, default: '', maxlength: 40 },
    state: { type: String, default: '', maxlength: 40 },
    leaderboard: { type: Boolean, default: false },
    consentAt: { type: Date, required: true },
    badges: { type: [{ key: String, at: Date, _id: false }], default: [] },
    streak: { count: { type: Number, default: 0 }, lastDay: { type: String, default: '' } },
  },
  { timestamps: true }
);

module.exports = mongoose.models.SchoolKid || mongoose.model('SchoolKid', SchoolKidSchema);
