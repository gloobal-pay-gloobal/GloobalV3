// models/HellooRating.js — a player's rating in one Helloo game (chess for
// now), with their record, the last 20 ratings for the little chart, and
// the trophies they have won (lib/hellooCompete.js). For pride only:
// nothing here is money or ever turns into money.
const mongoose = require('mongoose');

const HellooRatingSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    game: { type: String, enum: ['chess'], required: true },
    rating: { type: Number, default: 1200 },
    games: { type: Number, default: 0 },
    wins: { type: Number, default: 0 },
    losses: { type: Number, default: 0 },
    draws: { type: Number, default: 0 },
    peak: { type: Number, default: 1200 },
    recent: { type: [Number], default: [] },
    // { name, place (1-3), players, at, cup (message id) }
    trophies: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, minimize: false }
);
HellooRatingSchema.index({ userId: 1, game: 1 }, { unique: true });
HellooRatingSchema.index({ game: 1, rating: -1 });

module.exports = mongoose.models.HellooRating || mongoose.model('HellooRating', HellooRatingSchema);
