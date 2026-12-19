// models/SchoolRound.js — one round of questions a child played in the
// Question Centre (lib/questionCentre.js): today's set, practice, a
// challenge, or the weekly contest. The options' order for each question is
// kept here, so the right answer never leaves the server before the child
// answers.
const mongoose = require('mongoose');

const SchoolRoundSchema = new mongoose.Schema(
  {
    kidId: { type: mongoose.Schema.Types.ObjectId, ref: 'SchoolKid', required: true },
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['daily', 'practice', 'challenge', 'weekly'], required: true },
    band: { type: String, required: true },
    subject: { type: String, default: null },
    dayKey: { type: String, default: null },  // India date, for today's set
    weekKey: { type: String, default: null }, // the contest's Sunday, for the weekly contest
    code: { type: String, default: undefined }, // a challenge others can take
    challengeOf: { type: mongoose.Schema.Types.ObjectId, ref: 'SchoolRound', default: null },
    items: { type: [{ id: String, perm: [Number], _id: false }], required: true },
    startedAt: { type: Date, required: true },
    limitMs: { type: Number, default: 0 },
    submittedAt: { type: Date, default: null },
    answers: { type: [Number], default: undefined },
    correct: { type: Number, default: null },
    ms: { type: Number, default: null },
    late: { type: Boolean, default: false },
  },
  { timestamps: true }
);
SchoolRoundSchema.index({ kidId: 1, dayKey: 1 }, { unique: true, partialFilterExpression: { kind: 'daily' } });
SchoolRoundSchema.index({ kidId: 1, weekKey: 1 }, { unique: true, partialFilterExpression: { kind: 'weekly' } });
SchoolRoundSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });
SchoolRoundSchema.index({ kind: 1, band: 1, weekKey: 1, correct: -1 });
SchoolRoundSchema.index({ kind: 1, band: 1, dayKey: 1 });

module.exports = mongoose.models.SchoolRound || mongoose.model('SchoolRound', SchoolRoundSchema);
