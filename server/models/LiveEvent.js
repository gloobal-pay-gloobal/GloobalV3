// models/LiveEvent.js — one live event (a message, a call's handshake, "typing")
// passed between copies of the server (lib/liveBus.js), so a person connected
// to one copy hears what happened on another. Gone after a minute.
const mongoose = require('mongoose');

const LiveEventSchema = new mongoose.Schema(
  {
    to: { type: String, required: true },
    event: { type: mongoose.Schema.Types.Mixed, required: true },
    from: { type: String, required: true },
    at: { type: Date, default: Date.now },
  },
  { versionKey: false }
);
LiveEventSchema.index({ at: 1 }, { expireAfterSeconds: 60 });

module.exports = mongoose.models.LiveEvent || mongoose.model('LiveEvent', LiveEventSchema);
