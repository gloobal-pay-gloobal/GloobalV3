// server/models/MoneyMove.js
//
// The money core's journal (lib/moneyCore.js): one row per movement of
// money, numbered 1, 2, 3… with no gaps, each row sealed with a hash of
// itself and of the row before it. Editing or deleting any row breaks the
// chain from that point on, and the tripwire (moneyCore.verify) sees it.
//
// Rows are only ever added. Nothing in GLOOBAL updates or deletes them; a
// mistake is put right by a new movement the other way (rule 8 of the money
// constitution).
const mongoose = require('mongoose');

const LegSchema = new mongoose.Schema({
  kind: { type: String, required: true },   // 'user' | 'platform'
  id: { type: String, required: true },
  amount: { type: Number, required: true },  // + received, − paid
  after: { type: Number, required: true },   // the balance right after
}, { _id: false });

const MoneyMoveSchema = new mongoose.Schema({
  seq: { type: Number, required: true, unique: true },
  // Optional caller key: the same key can never move money twice (rule 6).
  moveKey: { type: String, default: undefined },
  reason: { type: String, required: true },
  currency: { type: String, default: null },
  legs: { type: [LegSchema], required: true },
  at: { type: Date, required: true },
  prevHash: { type: String, required: true },
  hash: { type: String, required: true },
});

MoneyMoveSchema.index({ moveKey: 1 }, { unique: true, partialFilterExpression: { moveKey: { $type: 'string' } } });

module.exports = mongoose.model('MoneyMove', MoneyMoveSchema);
