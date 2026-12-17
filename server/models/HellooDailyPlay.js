// models/HellooDailyPlay.js — one person's play of a daily game, for one date
// (lib/hellooDaily.js): Sudoku (one row per level) and Emoji movie. What was
// played lives in data; version guards against two taps counting twice.
const mongoose = require('mongoose');

const HellooDailyPlaySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    game: { type: String, enum: ['sudoku', 'emoji', 'puzzle'], required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    level: { type: String, default: '' },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    done: { type: Boolean, default: false },
    version: { type: Number, default: 0 },
  },
  { timestamps: true, minimize: false }
);
HellooDailyPlaySchema.index({ userId: 1, game: 1, day: 1, level: 1 }, { unique: true });

module.exports = mongoose.models.HellooDailyPlay || mongoose.model('HellooDailyPlay', HellooDailyPlaySchema);
