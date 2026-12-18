// server/models/MoneyCounter.js
//
// Two small rows for the money core (lib/moneyCore.js):
//   'moves'    — the last journal number handed out and the last row's hash,
//                so every movement takes the next number in order.
//   'tripwire' — how far the tripwire has checked, and whether it has
//                tripped (and why). While tripped, the core moves no money.
const mongoose = require('mongoose');

const MoneyCounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
  lastHash: { type: String, default: '' },
  checkedSeq: { type: Number, default: 0 },
  checkedHash: { type: String, default: '' },
  tripped: { type: Boolean, default: false },
  trippedAt: { type: Date, default: null },
  trippedWhy: { type: String, default: '' },
});

module.exports = mongoose.model('MoneyCounter', MoneyCounterSchema);
