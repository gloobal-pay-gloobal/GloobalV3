// models/SystemAccount.js — accounts GLOOBAL itself keeps money in on people's
// behalf, by name. 'offline-pockets' (lib/offlinePay.js) holds the money people
// set aside to pay with no internet; it is theirs, paid out only to the shops
// they paid offline, or back to them.
const mongoose = require('mongoose');

const SystemAccountSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.models.SystemAccount || mongoose.model('SystemAccount', SystemAccountSchema);
