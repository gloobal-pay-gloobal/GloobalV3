const mongoose = require('mongoose');

// A Helloo chat between two GLOOBAL accounts.
//
// One document per PAIR, found by `pairKey` (the two account ids sorted and
// joined), so "open a chat with X" is an idempotent upsert and two people can
// never end up with two parallel threads. Groups are not in Release 1; when
// they come they get their own kind rather than bending this one.
//
// The newest message is copied onto the conversation (`last`) so the chat list
// is one query, not one per row. `reads` holds, per member, the time up to
// which they have read (unread counts are derived from it) and that member's
// own mute / pin / clear settings.
// A group or an announcement group (lib/hellooGroups.js). Null for a chat
// between two people, so `conversation.group` stays a plain yes/no.
const groupSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['group', 'announce'], required: true },
    name: { type: String, required: true, maxlength: 60 },
    about: { type: String, default: '', maxlength: 300 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    admins: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // People asked to join who are not in yet: they say yes or no.
    invites: [
      {
        _id: false,
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { _id: false }
);

const hellooConversationSchema = new mongoose.Schema(
  {
    // Two people: their ids (and sides). A group: "group:" and its own id.
    pairKey: { type: String, required: true, unique: true },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    lastMessageAt: { type: Date, default: null },
    last: {
      from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      kind: { type: String, default: '' },
      preview: { type: String, default: '', maxlength: 160 },
      // What the sender paid to reach the receiver with this message, when
      // it was a paid one: the chat list marks it ("Paid you 2.00").
      paidAmount: { type: Number, default: 0 },
      paidCurrency: { type: String, default: '' },
    },
    // A private chat released once for somebody who forgot its name: both
    // kept it private; `by` (who remembers) let `for` (who forgot) see it
    // once, for ten minutes, after their PIN. One release a day per chat.
    release: {
      _id: false,
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      for: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      at: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
      openedAt: { type: Date, default: null },
    },
    reads: [
      {
        _id: false,
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        at: { type: Date, default: null },
        // This member's own settings for the chat. Nobody else sees them.
        muted: { type: Boolean, default: false },
        pinned: { type: Boolean, default: false },
        // What THIS member calls the chat: "Papa", "()+", anything. Their
        // own word for it; the other person never sees it.
        savedName: { type: String, default: '', maxlength: 40 },
        // A private chat: on this member's Helloo it appears only when its
        // whole saved name is typed, and it makes no notification, count
        // or sound for them. Always has a saved name.
        private: { type: Boolean, default: false },
        // A business's paid message is shown on this member's Helloo home
        // (it is not personal). This keeps one business off it.
        offHome: { type: Boolean, default: false },
        // This member's own colours for the chat (a GLOOBAL theme key such as
        // 'g-lotus'), or empty to follow their app colours. Theirs alone.
        theme: { type: String, default: '', maxlength: 24 },
        // Which of this member's sides the chat is on, when their account
        // is both a person and a shop: 'shop' or 'self'. Empty means the
        // shop when the account has one (as before sides existed).
        side: { type: String, enum: ['', 'shop', 'self'], default: '' },
        // "Clear chat" / "Delete chat": messages up to here are gone for this
        // member only. A deleted chat comes back when a new message arrives.
        clearedAt: { type: Date, default: null },
      },
    ],
    group: { type: groupSchema, default: null },
    // A chat with a shop that uses Business chat (lib/hellooBusiness.js):
    // who is answering it for the shop — '' or 'system' (the shop's own
    // system), 'waiting' (handed over, nobody has taken it yet), 'person'
    // (a team member took it; the system is paused here) — and the team's
    // notes, which the customer never sees.
    business: {
      handler: { type: String, enum: ['', 'system', 'waiting', 'person'], default: '' },
      personId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      personName: { type: String, default: '', maxlength: 60 },
      reason: { type: String, default: '', maxlength: 40 },
      at: { type: Date, default: null },
      tries: { type: Number, default: 0 },
      notes: { type: [{ _id: false, by: mongoose.Schema.Types.ObjectId, name: String, text: String, at: Date }], default: [] },
    },
  },
  { timestamps: true }
);

hellooConversationSchema.index({ members: 1, lastMessageAt: -1 });
// "Invited to a group": found by the person invited.
hellooConversationSchema.index({ 'group.invites.userId': 1 }, { sparse: true });

module.exports = mongoose.model('HellooConversation', hellooConversationSchema);
