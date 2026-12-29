const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  fullName: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    default: ''
  },
  mobileNumber: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
    default: null
  },
  // ISO 3166-1 alpha-2 of the country picked on the registration dial-code
  // screen (Country.iso). Nothing before the multi-currency pool work read
  // this off a user, so it never had anywhere to live — every account's
  // "local currency" was implicitly INR because the backend only ever spoke
  // one currency. It now decides which CountryCurrencyPool a payment debits
  // or credits from. `default: 'IN'` matches every account created before
  // this field existed, which really were all India-registered.
  countryIso: {
    type: String,
    uppercase: true,
    trim: true,
    default: 'IN'
  },
  symbolId: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  // Every Gloobal ID this account has ever had, with the moment it came in
  // or was replaced. The ID is the identity every other route keys off, so
  // a rename has to leave a dated record rather than silently overwriting
  // the old one — and the *first* ID has to be in that record too, or the
  // trail starts mid-story.
  //
  // `createdAt` is the timestamp field; `changedAt` is its predecessor,
  // written alongside it so documents saved by this version stay readable
  // to a client built before it. Full datetime, not a date — two renames a
  // minute apart are otherwise indistinguishable.
  // ── A SHOP OF ANOTHER ACCOUNT (0210) ─────────────────────────────────
  // A creator may run up to five shops on one GLOOBAL account. The first is
  // the account itself (its creatorProfile). Each further shop is an
  // account of its own — its own GLOOBAL ID, name, page, items and code —
  // that nobody signs in to: this field names the account that runs it.
  // Money paid to a shop is moved to that account at once (one Creator
  // balance), and the payment stays recorded against the shop, which is
  // what the per-shop totals are read from. See lib/shops.js.
  shopOwnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  // ── LOOKED AFTER BY A HELPER (lib/care.js) ───────────────────────────
  // A person who cannot use GLOOBAL themselves — a child, someone older,
  // someone with a disability — has their own GLOOBAL ID and their own
  // Essentials, and a helper uses the account for them. Nobody signs in to
  // it with a phone or a PIN of its own until it is handed over.
  care: {
    managed: { type: Boolean, default: false, index: true },
    birthDate: { type: Date, default: null },
    addedAt: { type: Date, default: null },
  },
  // Helloo Social: each social profile (yourself, your shop side, each
  // shop) is off until its owner turns it on. Unset = never chosen: on
  // only if it already has posts from before this switch existed.
  socialOn: {
    self: { type: Boolean, default: undefined },
    shop: { type: Boolean, default: undefined },
  },
  // What each social profile says about itself: a short bio, and a cover
  // picture (a SocialMedia row marked cover). Its photo is the one GLOOBAL
  // already keeps (ProfilePhoto, or the shop's CreatorLogo).
  socialProfile: {
    // picture: a person's own picture for Social only (from their gallery).
    // Their GLOOBAL face — the live, verified one — is untouched and is what
    // payments and chats still show.
    self: { bio: { type: String, default: '', maxlength: 150 }, cover: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialMedia', default: null }, picture: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialMedia', default: null } },
    shop: { bio: { type: String, default: '', maxlength: 150 }, cover: { type: mongoose.Schema.Types.ObjectId, ref: 'SocialMedia', default: null } },
  },
  symbolIdHistory: [{
    symbolId: {
      type: String,
      required: true
    },
    action: {
      type: String,
      enum: ['created', 'changed'],
      default: 'changed'
    },
    createdAt: {
      type: Date,
      default: Date.now
    },
    changedAt: {
      type: Date,
      default: Date.now
    },
    replacedBy: {
      type: String,
      default: null
    }
  }],
  // Gloobal Creators choose for themselves what share of an incoming payment
  // they give back to whoever paid them — 0% to 7%, stored as a decimal
  // (1% = 0.01). This is the rate applied to the asset seed planted for the
  // payer; Gloobal does not set it centrally. A plain (non-Creator) account
  // simply leaves it at 0, which plants no seed.
  cashbackRate: {
    type: Number,
    default: 0,
    min: 0,
    max: 0.07
  },
  // Update 84: the HOOMAN (personal) side's own Creator Share, 0%–7%.
  // cashbackRate above is now the CREATOR side. null = never set, which reads
  // as cashbackRate (lib/creatorShare.js) so older accounts keep the share
  // they had on both sides. New registrations store 0 here.
  hoomanShareRate: {
    type: Number,
    default: null,
    min: 0,
    max: 0.07
  },
  // When the one-time note "Your personal side now has its own share" was
  // answered or dismissed. null = not yet shown/answered.
  hoomanShareNoticeAt: {
    type: Date,
    default: null
  },
  // The account's Gloobal bank balance. Prototype money: every account opens
  // with the same test float so payment flows can actually be driven end to
  // end, instead of the dashboard showing one hardcoded string that no
  // transaction ever changed. No real money is represented here.
  balance: {
    type: Number,
    default: 10000,
    min: 0
  },
  // ── coinBalance IS GONE ──────────────────────────────────────────────
  //
  // Gloobal Coin was a second balance on this document, backed 1:1 by a
  // CoinReserve. It is closed: scripts/redeem-all-coin.mjs converted every
  // holding back into `balance` and drained the reserve before the routes
  // that could write another one were deleted.
  //
  // GEU is a display lens now — 1 GEU = 1 unit of this account's own
  // tender, a label on `balance` rather than a pot beside it — so there is
  // no second balance for this field to hold.
  //
  // Dropped from the schema, NOT unset on the documents. A zero left in
  // Mongo costs nothing and is a truthful record that the field was there;
  // a mass $unset across every account is a write over real documents to
  // tidy a field nothing reads.
  // GLOOBAL Coverage → Liquidity shows who holds the most, by name. A
  // member can take themselves off that board: they are then listed to
  // nobody, though their balance still counts in the total
  // (lib/liquidityBoard.js). Shown unless they say otherwise.
  liquidityHidden: {
    type: Boolean,
    default: false
  },
  // PayLater limit = this account's own seeds × this factor
  // (lib/paylaterMath.js). 1 for everybody today; raised with milestones
  // (repaying on time, Hooman Score) once extra capacity opens.
  paylaterFactor: {
    type: Number,
    default: 1,
    min: 1,
    max: 1.2
  },
  // The direct person who invited them
  referredBy: {
    type: String,
    default: null
  },
  // NEW: The complete history of who invited who [Parent, Grandparent, Great-Grandparent]
  referralChain: {
    type: Array,
    default: []
  },
  referralCount: {
    type: Number,
    default: 0
  },
  // The short, ASCII-safe code that stands in for this account's Gloobal ID
  // in a shared invite link, and NOWHERE else.
  //
  // The Gloobal ID is twelve characters from the dial-pad symbol alphabet
  // (− + × = ○ □ ● ■). Every one of those is multi-byte UTF-8, so a URL
  // carrying one percent-encodes to nine characters per symbol:
  //
  //   .../r/%E2%96%A0%E2%96%A0%E2%96%A0%E2%96%A1%E2%9C%95…   (108 chars of path)
  //
  // That is what people were pasting into WhatsApp. This field is the fix:
  // a short opaque handle that resolves back to exactly one account.
  //
  // Deliberately NOT a second identity. It is not a payment address, it
  // never appears on a receipt, it is not accepted anywhere a Gloobal ID is
  // accepted, and it is not what the referral itself is recorded against —
  // `referredBy` still stores the referrer's real symbolId, so the account
  // graph is unchanged. It is a URL-shortening detail with a uniqueness
  // guarantee, and it must never grow into more than that.
  //
  // Sparse, because it is minted lazily (see ensureReferralCode in
  // server.js): accounts that predate this field hold no value until their
  // next signed-in response, and a plain unique index would treat every one
  // of those nulls as a collision with every other.
  // Unique among the codes that EXIST (index declared below). This was
  // `{ unique: true, sparse: true }`, and a sparse index skips only a
  // missing field — null is indexed. A new account is written with null and
  // minted a code a moment later; one that never got its code made every
  // registration after it collide on { referralCode: null }, which the
  // register route reported as "This Secure ID is already registered" (0213).
  referralCode: {
    type: String,
    default: null,
    trim: true
  },
  // The end of the five minutes after the phone's fingerprint / face check
  // that lets this account open people's pictures and videos (lib/viewCheck.js).
  viewCheckedUntil: { type: Date, default: null },
  // The same check, asked for Ads & Earn: watching past the first 30 ads of
  // the day until then (lib/viewCheck.js, lib/ads.js).
  adsCheckedUntil: { type: Date, default: null },
  // The verified badge's colour (lib/badges.js): 1 Verified, 2 Rising,
  // 3 Star, 4 Icon, with the numbers it was worked out from.
  badge: { tier: { type: Number, default: 1 }, followers: { type: Number, default: 0 }, reach: { type: Number, default: 0 }, at: { type: Date, default: null } },
  // GLOOBAL's own badges, as the rules in lib/badgeRules.js last measured
  // them: payments (0 = no payment yet, 1 Local … 4 World) and, for a shop,
  // give back (1 Fair … 4 Community). Shown beside the name everywhere.
  gloobalBadge: { pay: { type: Number, default: 0 }, share: { type: Number, default: 0 }, at: { type: Date, default: null } },
  passkeys: [{
    id: {
      type: String,
      required: true
    },
    publicKey: {
      type: Buffer,
      required: true
    },
    counter: {
      type: Number,
      default: 0
    },
    transports: {
      type: [String],
      default: []
    },
    deviceType: {
      type: String,
      default: null
    },
    backedUp: {
      type: Boolean,
      default: false
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  currentChallenge: {
    type: String,
    default: null
  },
  // When the challenge above stops being acceptable.
  //
  // Audit fix (GLB-25): currentChallenge was a single slot with no expiry,
  // cleared only by a successful verification. A challenge minted weeks ago
  // was still accepted, which is exactly the replay window WebAuthn's
  // challenge exists to close. Both /api/passkey/*/options routes now stamp
  // this, and both /verify routes refuse a challenge past it.
  //
  // Null on every document written before this field existed. A stored
  // challenge with no expiry is treated as expired rather than as valid
  // forever — failing closed on legacy data costs one extra tap through the
  // options route, and failing open costs the property this field exists for.
  currentChallengeExpiresAt: {
    type: Date,
    default: null
  },
  // The moment every token issued BEFORE it stopped being trusted.
  //
  // Auth here is a stateless HMAC with a seven-day TTL and there is no token
  // store, so until now nothing could end a session early — a PIN change
  // left every other signed-in device exactly as signed in as it was, which
  // is the one thing a person changing their PIN is usually trying to stop.
  //
  // This is the revocation, and it is deliberately the smallest possible
  // version of one: authenticatedUser compares the token's own `iat` against
  // this stamp and refuses anything older. It needs no new storage and no
  // lookup that was not already happening — that function already loads the
  // User document — and it is scoped to one account rather than a global
  // key rotation that would sign the whole platform out.
  //
  // null on every account that has never changed a credential, which is what
  // makes this inert for existing sessions: no stamp, nothing to compare,
  // no behaviour change. Only /api/pin/change and /api/pin/reset set it, and
  // both mint a fresh token in the same response so the device that made the
  // change stays signed in.
  credentialsInvalidatedAt: {
    type: Date,
    default: null
  },
  // Which of the three set the stamp above (25 Dec 2026): 'pin_change',
  // 'pin_reset' or 'sign_out_others'. Only so a signed-out phone can say the
  // true reason; it was always told "Your PIN was changed".
  credentialsInvalidatedWhy: {
    type: String,
    default: null
  },

  // One device per app (23 Dec 2026, the founder: "open one ID at only one
  // device"). The newest sign-in's session number for each app — 'gloobal'
  // and 'helloo' count separately, and a laptop browser is a device like a
  // phone. A token whose session number is not the one here was replaced by
  // a sign-in somewhere else and is refused (server.js authenticatedUser).
  // { gloobal: { sid, at, ua }, helloo: { sid, at, ua } }
  activeSessions: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({})
  },
  // Phones (app installs) this account has signed in on, hashed with the
  // account id, newest first, at most 10 (26 Dec 2026, lib/trustedDevice.js).
  // A sign-in from a phone not on this list needs a code to the registered
  // mobile once NEW_DEVICE_CODE is switched on.
  trustedDevices: {
    type: [{ h: String, app: String, at: Date, ua: String, _id: false }],
    default: () => []
  },

  // When this account's PIN was last reset, newest first, at most three.
  // /api/pin/reset allows three resets in any 24 hours (the fourth is
  // refused until the oldest of the three is a day old).
  pinResetTimes: {
    type: [Date],
    default: []
  },

  // The Security screen's two switches, stored.
  //
  // They were component-local React state read at exactly one place — the
  // line that drew the switch — so they reset on every remount and gated
  // nothing at all. Stored on the account rather than in browser storage so
  // the setting is the same wherever the person signs in, and so it cannot
  // be flipped by anything that can write to localStorage.
  securitySettings: {
    // Whether this account WANTS the passkey path. It does not create or
    // destroy a passkey — registration and removal are their own routes —
    // it decides whether the app offers biometrics or goes straight to the
    // PIN. Default true, matching the switch's previous default.
    biometricLogin: { type: Boolean, default: true },
    // Whether the app should demand a credential when it is opened, rather
    // than restoring straight to the dashboard.
    appLock: { type: Boolean, default: false },
    // (16 Dec) Shuffle the PIN pad's digits every time. Off unless the person
    // turns it on; kept on the account so a new phone follows the choice.
    pinShuffle: { type: Boolean, default: false },
    // Creator payments: a chime and the amount spoken aloud when a payment
    // to the creator side is confirmed, like a shop counter's soundbox.
    paymentSound: { type: Boolean, default: true },
    // How this account confirms an ordinary payment (0253), chosen on the
    // Security screen: 'pin', 'device' (the phone's own fingerprint / Face
    // ID through its passkey) or 'face' (the GLOOBAL live face check, for
    // payments up to ₹10,000 each and ₹25,000 a day). Payments of ₹1 lakh
    // and above always need the PIN and the face check, whatever this says.
    paymentCheck: { type: String, enum: ['pin', 'device', 'face'], default: 'pin' }
  },

  // ── THE CREATOR SIDE OF THE SAME ACCOUNT ─────────────────────────────
  //
  // One account, two sides. The Personal side is paid at its Gloobal ID;
  // the Creator side is paid at a handle a person can say out loud —
  // `rasoi.ghar`, `chacha.tea` — which is the whole reason this exists.
  // A twelve-symbol Gloobal ID cannot be shouted across a counter.
  //
  // It is NOT a second account and must never become one. There is no
  // separate balance, no separate ledger and no separate login here: the
  // handle resolves to this same `symbolId`, and every payment to it is a
  // payment to this user. What the fields below hold is how the Creator
  // side PRESENTS itself.
  //
  // Absent on an account that has never flipped to the Creator side, and
  // on one that flipped and skipped the setup — which is a real state, by
  // the founder's choice, so every reader has to handle a creator with no
  // name rather than assuming one.
  creatorProfile: {
    // The two halves as typed, in whatever script they were typed in.
    // Kept separately from `handle` because the display form preserves
    // case and composition and the handle does not, and recovering one
    // from the other is not possible.
    handleFirst: { type: String, trim: true, default: '' },
    handleLast: { type: String, trim: true, default: '' },

    // ── THE PAYABLE FORM ───────────────────────────────────────────────
    //
    // `first.last`, case-folded and NFC-normalised (see normaliseHandle in
    // server.js). This is what somebody types to pay, so it is unique
    // across every account, and it is the field an index is built on.
    //
    // Sparse, for the same reason referralCode is: accounts that have
    // never set one hold no value, and a plain unique index would read
    // every one of those nulls as a collision with every other.
    //
    // NOT re-registerable once released would be the right rule here too —
    // the same argument as GLB-12 for Gloobal IDs, since a handle people
    // have saved would start paying whoever claimed it next. Handles
    // cannot be changed yet, so there is nothing to release; the day an
    // edit route exists it needs a history array like symbolIdHistory and
    // this comment is the reason.
    // Unique among the handles that EXIST. This was `{ unique: true,
    // sparse: true }`, and a sparse index only skips documents where the
    // field is missing — every account stores `null` here by default, so
    // the second account ever registered on a database where the index had
    // been built was refused with E11000 on `{ handle: null }`. A partial
    // index on strings is the rule actually meant: two shops can never share
    // a name, and any number of people can have none. (Index declared below.)
    handle: {
      type: String,
      trim: true,
      default: null
    },

    // Free text, in any script. Not parsed, not geocoded, not validated —
    // an address format that is true everywhere does not exist.
    address: { type: String, trim: true, default: '', maxlength: 400 },

    // Whether anybody paying this creator sees the address.
    //
    // FALSE BY DEFAULT, and that default is the point: the app cannot tell
    // a shop's address from the kitchen somebody cooks in, and the cost of
    // guessing wrong falls entirely on the person who typed it. Turning it
    // on is a decision the creator makes on a switch that says plainly who
    // will see it.
    addressPublic: { type: Boolean, default: false },

    // What kind of shop this is, from a fixed list (server/lib/bazaar.js).
    // A list rather than free text so "most famous categories" groups
    // shops that are the same thing — "Chai", "Tea" and "चाय" are one
    // category, not three.
    category: {
      type: String,
      enum: ['', 'food', 'grocery', 'sweets', 'fashion', 'beauty', 'health', 'electronics',
        'repair', 'home', 'education', 'travel', 'art', 'events', 'building', 'farm', 'work', 'creator', 'community', 'other'],
      default: ''
    },

    // Whether this shop appears in Gloobal बाज़ार search, its categories
    // and Near me. ON by default — a creator name exists to be found — with
    // a switch to leave. Paying by exact name or by scanning works either
    // way; this only decides being LISTED.
    listed: { type: Boolean, default: true },
    // Hidden by the GLOOBAL team (0220, an AccountHold of kind 'shop'):
    // out of search, not found by name or ID, except by its owner.
    hiddenByGloobal: { type: Boolean, default: false },

    // When this shop takes Helloo calls: always, never, or between two
    // times of its own day (`tz`: its offset from UTC in minutes).
    calls: {
      mode: { type: String, enum: ['always', 'off', 'hours'], default: 'always' },
      from: { type: String, default: '10:00' },
      to: { type: String, default: '18:00' },
      tz: { type: Number, default: 330 },
    },
    // Whether this shop is shown on its owner's personal Helloo profile.
    // Off unless the owner turns it on: a shop does not reveal who runs it.
    showOnProfile: { type: Boolean, default: false },

    // A second category (optional) and a sub-category of the first, from
    // the fixed lists in server/lib/bazaar.js (0141). A sweet shop that
    // bakes is in Sweets AND Bakery; "Food & Chai" narrows to "Chai".
    category2: {
      type: String,
      enum: ['', 'food', 'grocery', 'sweets', 'fashion', 'beauty', 'health', 'electronics',
        'repair', 'home', 'education', 'travel', 'art', 'events', 'building', 'farm', 'work', 'creator', 'community', 'other'],
      default: ''
    },
    subcategory: { type: String, trim: true, maxlength: 24, default: '' },
    // ── OTHER, IN THEIR OWN WORDS (0185) ─────────────────────────────────
    // A creator who picks Other says what they make in one or two words,
    // in any language: "Handmade candles", "घर का अचार". Shown as the one
    // line under their name on Pay & Services and matched by search; when
    // three or more creators share a word it becomes a filter (0186).
    // otherWordsKey is the loose Latin key of the words (lib/searchKey.js),
    // written by the server only.
    otherWords: { type: String, trim: true, maxlength: 40, default: '' },
    otherWordsKey: { type: String, default: '' },
    // When the shop first set itself up — set once, never moved — for
    // "New on GLOOBAL". completedAt moves on every save and cannot say this.
    joinedAt: { type: Date, default: null },

    // The name as a loose Latin key (lib/searchKey.js), so "rasoi" finds
    // रसोई Ghar and "रसोई" finds Rasoi Ghar. Written by the server on every
    // name save, never by a client.
    searchKey: { type: String, default: '' },

    // A few lines about the shop, and how to reach it. All optional, all
    // public — they are on the page for the people coming to the shop,
    // and the setup screen says so where they are typed.
    about: { type: String, trim: true, maxlength: 280, default: '' },
    contacts: {
      whatsapp: { type: String, default: '' },
      phone: { type: String, default: '' },
      instagram: { type: String, default: '' }
    },

    // Opening hours: seven days, Monday first, in the shop's own time zone
    // (lib/openHours.js). Null until the creator sets them — and then the
    // page shows no Open/Closed line at all rather than a guess.
    hours: {
      type: new mongoose.Schema({
        tz: { type: String, default: 'UTC' },
        days: [{ _id: false, closed: Boolean, open: String, close: String }]
      }, { _id: false }),
      default: null
    },

    // ── THE SAME ADDRESS, IN ITS PARTS ────────────────────────────────
    //
    // Shop / house number, street and area, a landmark ("Near Hanuman
    // Mandir"), PIN, city, state, and the point on the map the creator
    // detected or confirmed. `address` above is still written — composed
    // from these by the server — so every reader that only knows the one
    // string keeps working, and an address saved before the parts existed
    // stays exactly as it was typed.
    //
    // The point follows `addressPublic` like the text does: nobody but the
    // owner receives lat/lng unless the address is public.
    addressParts: {
      line1: { type: String, trim: true, maxlength: 120, default: '' },
      area: { type: String, trim: true, maxlength: 120, default: '' },
      landmark: { type: String, trim: true, maxlength: 100, default: '' },
      pin: { type: String, trim: true, maxlength: 10, default: '' },
      city: { type: String, trim: true, maxlength: 60, default: '' },
      state: { type: String, trim: true, maxlength: 60, default: '' },
      lat: { type: Number, min: -90, max: 90, default: null },
      lng: { type: Number, min: -180, max: 180, default: null }
    },

    // ── A LINE FOR WHOEVER SCANS YOUR CODE ────────────────────────────
    //
    // Shown under the Pay button on the card a payer gets from scanning,
    // and NOWHERE ELSE. Deliberately not the shop's `announceText`: that
    // one is a band across a page somebody is browsing, and this one is
    // read in the two seconds before money moves. "Cash only after 9pm",
    // "Order number on the slip please" — the things a counter says out
    // loud, said by the code instead.
    //
    // Kept short on purpose. A payer is not reading a notice board with
    // their thumb over Pay, and a long message would push that button
    // off a small screen.
    scanNote: { type: String, trim: true, default: '', maxlength: 120 },
    // Which of the eight strip shapes that message hangs in. The creator
    // picks it beside the message. The list is fixed here and in
    // scanNoteStrip.jsx, and a test holds the two in step.
    scanNoteStyle: {
      type: String,
      enum: ['ribbon', 'tag', 'ticker', 'bubble', 'slip', 'note', 'pill', 'bunting'],
      default: 'ribbon'
    },

    // When the setup screen was last dismissed without being completed.
    // Held so the Creator dashboard can keep offering it without putting
    // the whole screen back in the way on every flip.
    setupSkippedAt: { type: Date, default: null },

    // When a handle was first successfully set. `completedAt` being null
    // with a handle present should be impossible; it is read as "has this
    // creator finished setting up" and the handle is what finishes it.
    completedAt: { type: Date, default: null },

    // ── HOW THE SHOP LOOKS ────────────────────────────────────────────
    //
    // A handful of choices, each a short enumerated string, that
    // frontend/features/creator/shopTheme.js turns into the values the page
    // draws with. Stored on the profile rather than in their own collection
    // because the whole block is under 200 bytes and is read by exactly the
    // request that already loads this document.
    //
    // NONE OF THIS REACHES MONEY. A theme changes the cover, mark, name,
    // chips, cards, badges and add buttons. The price, the GEU pair, the
    // cart total and the Pay button render from the app's own tokens in
    // every shop under every theme — a customer has to read a figure the
    // same way in every shop, and a shop that could restyle its own total
    // could make 550 read as 55. shopTheme.js holds the list; the tests
    // assert against it.
    //
    // Every field is optional and every reader falls back, so a profile
    // written before this existed renders as the app's own look.
    shop: {
      // The app's twenty looks ("<theme>.<side>"), the same set as the
      // Personal and Creator sides, after the twelve retired shop-only
      // themes, which stay valid because shops saved under them exist.
      theme: {
        type: String,
        enum: ['gloobal', 'street', 'studio', 'market', 'night', 'chai', 'mithai', 'boutique', 'pharmacy', 'dhaba', 'kirana', 'minimal',
          'day.personal', 'day.creator', 'lotus.personal', 'lotus.creator', 'tiranga.personal', 'tiranga.creator',
          'ocean.personal', 'ocean.creator', 'mehendi.personal', 'mehendi.creator', 'rajasthan.personal', 'rajasthan.creator',
          'peacock.personal', 'peacock.creator', 'chai.personal', 'chai.creator', 'jamun.personal', 'jamun.creator',
          'monsoon.personal', 'monsoon.creator'],
        default: 'gloobal'
      },
      // Validated against the fixed palette on the way in AND on the way
      // out, because this string ends up inside a style attribute.
      color: { type: String, default: '' },
      font: { type: String, enum: ['grotesk', 'fraunces', 'inter', 'mono', 'mukta', 'tiro', 'baloo', 'poppins', 'hind', 'rozha', 'yatra', 'kalam', 'teko'], default: 'grotesk' },
      corners: { type: String, enum: ['sharp', 'soft', 'round', 'leaf'], default: 'round' },
      cards: { type: String, enum: ['raised', 'flat', 'outline', 'plain'], default: 'raised' },
      density: { type: String, enum: ['compact', 'cosy', 'roomy'], default: 'cosy' },
      photoShape: { type: String, enum: ['rounded', 'circle', 'wide', 'tall'], default: 'rounded' },
      // Rows like a price board, or a two-column grid like a shop window.
      layout: { type: String, enum: ['list', 'grid'], default: 'list' },
      // The Add button and badge; the name card; the cover when there is no
      // photo, and its pattern. The first of each is how a shop looked
      // before these existed.
      buttons: { type: String, enum: ['filled', 'outline', 'soft'], default: 'filled' },
      heroStyle: { type: String, enum: ['gradient', 'solid', 'glass', 'minimal'], default: 'gradient' },
      coverStyle: { type: String, enum: ['photo', 'gradient', 'pattern'], default: 'photo' },
      pattern: { type: String, enum: ['dots', 'stripes', 'rangoli', 'grid'], default: 'dots' },
      dark: { type: Boolean, default: false },

      // The kind of page ("What do people come to you for?"), the word on
      // each item's button, what the list is called, and the parts the
      // owner switched off. Words and layout only — never how money reads.
      pageType: { type: String, enum: ['', 'menu', 'store', 'services', 'classes', 'portfolio', 'bookings', 'giving', 'pay'], default: '' },
      itemButton: { type: String, enum: ['add', 'order', 'book', 'join', 'enquire', 'support', 'donate'], default: 'add' },
      listName: { type: String, enum: ['', 'menu', 'products', 'services', 'classes', 'work', 'packages', 'causes'], default: '' },
      hideList: { type: Boolean, default: false },
      hideWhere: { type: Boolean, default: false },
      hideContacts: { type: Boolean, default: false },
      hideReviews: { type: Boolean, default: false },

      // One line under the name: "Chai since 2015".
      tagline: { type: String, trim: true, maxlength: 60, default: '' },

      // The band across the very top. Blank text is the same as off, and
      // the page refuses to draw a coloured strip with nothing in it.
      announceText: { type: String, trim: true, maxlength: 70, default: '' },
      announceColor: { type: String, default: '' },
      announceOn: { type: Boolean, default: true }
    }
  },

  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Audit fix (GLB-12): a Gloobal ID released by a rename must not be
// re-registerable, because saved payees, printed QR codes and referral links
// still carry it and would silently start paying whoever claimed it next.
// Registration and rename both ask "has any account ever held this ID?", and
// that question is answered by scanning symbolIdHistory — so it needs an
// index, or every registration becomes a collection scan.
userSchema.index({ 'symbolIdHistory.symbolId': 1 });
// Gloobal बाज़ार: Near me filters on the pinned point before computing exact
// distances, and categories group on the category. Sparse-ish by nature —
// most accounts are not creators — so both stay small.
userSchema.index({ 'creatorProfile.addressParts.lat': 1, 'creatorProfile.addressParts.lng': 1 });
userSchema.index({ 'creatorProfile.category': 1 });
userSchema.index(
  { 'creatorProfile.handle': 1 },
  { name: 'creatorProfile.handle_unique_named', unique: true, partialFilterExpression: { 'creatorProfile.handle': { $type: 'string' } } }
);

userSchema.index(
  { referralCode: 1 },
  { name: 'referralCode_unique_named', unique: true, partialFilterExpression: { referralCode: { $type: 'string' } } }
);

module.exports = mongoose.model('User', userSchema);