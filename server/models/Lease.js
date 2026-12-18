// models/Lease.js — which copy of the server runs the background jobs
// (lib/leader.js): one holder at a time, renewed every few seconds; when the
// holder stops renewing, another copy takes over.
const mongoose = require('mongoose');

const LeaseSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    holder: { type: String, required: true },
    until: { type: Date, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Lease || mongoose.model('Lease', LeaseSchema);
