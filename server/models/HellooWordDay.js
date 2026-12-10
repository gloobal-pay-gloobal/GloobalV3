// models/HellooWordDay.js — one person's Word of the day, for one date
// (lib/hellooWord.js): the guesses, how each scored, done, won.
const mongoose = require('mongoose');

const HellooWordDaySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    guesses: { type: [String], default: [] },
    rows: { type: [String], default: [] },
    done: { type: Boolean, default: false },
    won: { type: Boolean, default: false },
  },
  { timestamps: true }
);
HellooWordDaySchema.index({ userId: 1, day: 1 }, { unique: true });

module.exports = mongoose.models.HellooWordDay || mongoose.model('HellooWordDay', HellooWordDaySchema);
