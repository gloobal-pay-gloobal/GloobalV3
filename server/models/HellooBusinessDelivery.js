const mongoose = require('mongoose');

// One delivery to a shop's webhook (lib/hellooBusiness.js): what happened,
// how its system answered, and when it is tried again. A failed delivery is
// tried again for a day; every row is gone after a week.
const hellooBusinessDeliverySchema = new mongoose.Schema(
  {
    shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    eventId: { type: String, required: true, unique: true },
    event: { type: String, required: true, maxlength: 40 },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    // 'pending' (to send or send again), 'ok', 'failed' (gave up).
    status: { type: String, enum: ['pending', 'ok', 'failed'], default: 'pending' },
    tries: { type: Number, default: 0 },
    nextAt: { type: Date, default: Date.now },
    code: { type: Number, default: 0 },
    ms: { type: Number, default: 0 },
    error: { type: String, default: '', maxlength: 120 },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 7 * 864e5) },
  },
  { timestamps: true }
);
hellooBusinessDeliverySchema.index({ status: 1, nextAt: 1 });
hellooBusinessDeliverySchema.index({ shopId: 1, createdAt: -1 });
hellooBusinessDeliverySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('HellooBusinessDelivery', hellooBusinessDeliverySchema);
