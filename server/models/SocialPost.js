const mongoose = require('mongoose');

// GLOOBAL Social: one post. Its pictures or its video live in SocialMedia
// (the bytes kept apart, so a feed lists posts without dragging them along).
// `author` is the account that posted — a person, or a shop they run — and
// `side` which face of it: 'self' (the person) or 'shop'. Every author is a
// GLOOBAL account, so every post, like and comment is from a real person.
const socialPostSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    side: { type: String, enum: ['self', 'shop'], default: 'self' },
    media: [{
      _id: false,
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialMedia', required: true },
      kind: { type: String, enum: ['photo', 'video'], required: true },
    }],
    caption: { type: String, trim: true, maxlength: 2200, default: '' },
    topic: { type: String, enum: ['', 'food', 'learn', 'shops', 'sports', 'music', 'travel', 'fun', 'work'], default: '' },
    // Things from the author's own shops, as they were when posted: what
    // the post sells. The item may change later; the tag says what it was.
    tags: [{
      _id: false,
      itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'CreatorItem' },
      shopSymbolId: { type: String, default: '' },
      title: { type: String, maxlength: 80, default: '' },
      price: { type: Number, default: 0 },
      currency: { type: String, maxlength: 3, default: '' },
    }],
    // The #words in the caption, lower-cased: found by, like a category
    // anybody can make.
    hashtags: { type: [String], default: [], index: true },
    // A status: shown for a day to the people who follow you and the people
    // you follow, in the row above the feed — never in the feed or Explore.
    story: { type: Boolean, default: false },
    // How it was made: a post (pictures), a reel (a short video), or a video.
    // 'ask' (14 Dec 2026): a shop's question to other shops, words only;
    // its answers are its comments. Only ever shown on the shop side.
    format: { type: String, enum: ['post', 'reel', 'video', 'ask'], default: 'post' },
    // A reel cut from a longer video of the same profile: swipe across to it.
    fullVideo: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', default: null },
    // (10 Dec 2026) A long video's price, set by its maker (lib/socialPay.js):
    //   free    anyone may watch
    //   second  billed by the second played, `perMinute` shown, never more
    //           than `cap` in all for one viewer
    //   once    `price` once; watchable for `accessHours` (0 = for good)
    // In the maker's own money. Reels and posts are always free.
    pay: {
      _id: false,
      mode: { type: String, enum: ['free', 'second', 'once'], default: 'free' },
      perMinute: { type: Number, default: 0 },
      cap: { type: Number, default: 0 },
      price: { type: Number, default: 0 },
      accessHours: { type: Number, default: 0 },
      currency: { type: String, maxlength: 3, default: '' },
    },
    // (19 Dec 2026) A paid film's rules for clips other people post of it
    // (lib/filmClips.js). Off until the maker turns them on; a clip
    // carries a "Watch the full film" link, and `share` percent of each
    // sale through a clip goes to the clip's poster, which the maker agreed
    // to with their PIN (`agreedAt`).
    clips: {
      _id: false,
      allowed: { type: Boolean, default: false },
      maxSeconds: { type: Number, default: 30 },
      blockLastMinutes: { type: Number, default: 10 },
      maxCoverage: { type: Number, default: 25 },
      perPage: { type: Number, default: 3 },
      share: { type: Number, default: 10 },
      agreedAt: { type: Date, default: null },
    },
    // A clip of someone else's paid film, found by its fingerprint: which
    // film, and which part of it (seconds).
    clipOf: {
      _id: false,
      film: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialPost', default: null },
      start: { type: Number, default: 0 },
      end: { type: Number, default: 0 },
    },
    // How long the video runs, as the maker's phone read it (seconds).
    duration: { type: Number, default: 0 },
    // People mentioned as "@Name" in the text: who each one is, so the name
    // opens their profile and they are told.
    mentions: { type: [{ _id: false, account: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, side: { type: String, enum: ['self', 'shop'], default: 'self' }, label: { type: String, maxlength: 40 } }], default: [] },
    expiresAt: { type: Date, default: null },
    likeCount: { type: Number, default: 0 },
    commentCount: { type: Number, default: 0 },
    // Shared again by others to their followers, and kept by people for later.
    repostCount: { type: Number, default: 0 },
    saveCount: { type: Number, default: 0 },
    // Taken down by its author, or hidden after reports until someone looks.
    removedAt: { type: Date, default: null },
    hiddenAt: { type: Date, default: null },
    // Taken back by its author from My data (lib/mydata.js): shown to nobody
    // but them, its pictures served to nobody; brought back the same way.
    takenBackAt: { type: Date, default: null },
  },
  { timestamps: true }
);
socialPostSchema.index({ 'mentions.account': 1, createdAt: -1 });
socialPostSchema.index({ createdAt: -1 });
socialPostSchema.index({ author: 1, createdAt: -1 });
socialPostSchema.index({ topic: 1, createdAt: -1 });

socialPostSchema.index({ 'clipOf.film': 1 }, { partialFilterExpression: { 'clipOf.film': { $type: 'objectId' } } });

module.exports = mongoose.model('SocialPost', socialPostSchema);
