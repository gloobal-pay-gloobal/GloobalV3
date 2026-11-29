// server/lib/bazaar.js
//
// GLOOBAL बाज़ार: FINDING SHOPS BY NAME, BY CATEGORY, AND NEAR YOU.
//
// The pure half of the search — the category list, distance arithmetic and
// the ranking — kept apart from the routes so it can be tested without a
// database. The routes in server.js do the querying.
//
// ── THE RULES THIS ENCODES ──────────────────────────────────────────────
//
// * Ranked by what shops were PAID in the last 24 hours, with 7 days as the
//   tiebreak — the founder's measure of "most famous". A fake account can
//   pin itself or invent a name; it cannot cheaply invent payment volume.
//   That ranking is also what answers the lookalike risk that kept search
//   exact-name-only: a copycat registered an hour ago has no payments and
//   sits below the real shop.
// * Amounts are NEVER returned. They decide the order and go no further.
// * Only listed shops (an opt-out switch, on by default), and for Near me
//   only shops whose owner made the address PUBLIC and pinned it — a
//   distance to a private address is a way to find somebody's home.

var BAZAAR_CATEGORIES = [
  'food', 'grocery', 'sweets', 'fashion', 'beauty', 'health', 'electronics',
  'repair', 'home', 'education', 'travel', 'art', 'events',
  // What building work is made of: cement, steel, sand, bricks… The shops
  // GLOOBAL buys a Hooman Project's materials from (lib/projectSuppliers.js),
  // and anyone building a house looks for.
  'building',
  // People who are not a shop: someone who makes things or works for
  // themselves, and places people give to. Before these, a YouTuber, a
  // freelancer and a temple fund could only be "Other".
  // …and people with no shop at all: someone who grows or rears what they
  // sell, and someone paid for a day's work — a mason, a maid, a porter.
  // They are the ones least likely ever to have a page of their own
  // anywhere else, so they get a place of their own here.
  'farm', 'work', 'creator', 'community', 'other'
];

// Words that mean a category, so "tailor" or "pharmacy" typed in the bar
// also brings up that category's shops. English and the commonest Hindi
// words, as loose keys are compared (lib/searchKey.js), so चाय and "chai"
// both reach Food & Chai.
var BAZAAR_CATEGORY_WORDS = {
  food: ['food', 'chai', 'tea', 'cafe', 'restaurant', 'dhaba', 'snacks', 'khana', 'खाना', 'चाय', 'nashta'],
  grocery: ['grocery', 'kirana', 'किराना', 'ration', 'general', 'store', 'sabzi', 'सब्ज़ी', 'vegetables', 'fruits'],
  sweets: ['sweets', 'mithai', 'मिठाई', 'bakery', 'cake', 'halwai'],
  fashion: ['fashion', 'clothes', 'kapda', 'कपड़ा', 'tailor', 'darzi', 'दर्ज़ी', 'boutique', 'shoes', 'saree'],
  beauty: ['beauty', 'salon', 'parlour', 'parlor', 'barber', 'nai', 'नाई', 'spa'],
  health: ['health', 'pharmacy', 'medical', 'chemist', 'dawai', 'दवाई', 'doctor', 'clinic'],
  electronics: ['electronics', 'mobile', 'phone', 'recharge', 'computer', 'laptop'],
  repair: ['repair', 'mechanic', 'mistri', 'मिस्त्री', 'garage', 'service'],
  home: ['home', 'plumber', 'electrician', 'carpenter', 'painter', 'cleaning'],
  education: ['education', 'tuition', 'ट्यूशन', 'coaching', 'classes', 'school', 'teacher'],
  travel: ['travel', 'taxi', 'cab', 'auto', 'transport', 'tour', 'bus'],
  art: ['art', 'craft', 'handmade', 'painting', 'pottery'],
  building: ['building', 'construction', 'material', 'cement', 'siment', 'सीमेंट', 'steel', 'sariya', 'saria', 'सरिया', 'tmt', 'sand', 'reti', 'रेत', 'bajri', 'gitti', 'bricks', 'eent', 'ईंट', 'tiles', 'marble', 'paint', 'pipes', 'plywood', 'glass', 'solar'],
  events: ['events', 'wedding', 'shaadi', 'शादी', 'decoration', 'photographer', 'dj', 'catering'],
  farm: ['farm', 'farmer', 'kisan', 'किसान', 'kheti', 'खेती', 'dairy', 'poultry', 'nursery', 'seeds', 'khad', 'tractor', 'mandi', 'मंडी'],
  work: ['work', 'labour', 'labor', 'mazdoor', 'मज़दूर', 'majdoor', 'helper', 'maid', 'bai', 'guard', 'chowkidar', 'coolie', 'mali', 'माली', 'kaam', 'काम'],
  creator: ['creator', 'youtuber', 'musician', 'singer', 'writer', 'artist', 'designer', 'developer', 'freelancer', 'freelance', 'influencer', 'consultant'],
  community: ['community', 'ngo', 'temple', 'mandir', 'मंदिर', 'donation', 'daan', 'दान', 'charity', 'club', 'trust', 'fundraiser'],
  other: []
};

// ── SUB-CATEGORIES ─────────────────────────────────────────────────────
// A second, narrower step under each category (0141): Food & Chai →
// Chai, Dhaba, Fast food… Keys only; the labels live in the app
// (frontend/features/bazaar/bazaar.jsx, BAZAAR_SUBCATEGORY_INFO), and a
// test keeps the two lists the same.
var BAZAAR_SUBCATEGORIES = {
  food: ['chai', 'dhaba', 'fastfood', 'restaurant', 'cafe', 'tiffin', 'juice', 'streetfood', 'homekitchen', 'paan', 'eggcart', 'biryani', 'chinese', 'southindian'],
  grocery: ['kirana', 'vegetables', 'fruits', 'dairy', 'meat', 'organic', 'general', 'water', 'flourmill', 'milkman', 'spices', 'pickles', 'coconut'],
  sweets: ['mithai', 'bakery', 'cakes', 'namkeen', 'icecream', 'dryfruits', 'homebaker'],
  fashion: ['tailor', 'clothes', 'saree', 'shoes', 'jewellery', 'kids', 'boutique', 'laundry', 'cobbler', 'embroidery', 'bangles', 'handloom', 'bags'],
  beauty: ['salon', 'parlour', 'barber', 'spa', 'mehendi', 'hair', 'makeup', 'nails', 'skincare', 'tattoo', 'homebeauty', 'massage'],
  health: ['pharmacy', 'clinic', 'dentist', 'lab', 'gym', 'yoga', 'doctor', 'physio', 'optical', 'ayurveda', 'vet', 'nurse', 'ambulance'],
  electronics: ['mobile', 'phonerepair', 'computer', 'appliances', 'recharge', 'internet', 'printing', 'cyber', 'tvrepair'],
  repair: ['mechanic', 'bike', 'car', 'plumber', 'electrician', 'carpenter', 'ac', 'puncture', 'welding', 'painter', 'cycle', 'keymaker', 'watch', 'stove', 'knife', 'mason', 'tiles', 'borewell'],
  home: ['furniture', 'decor', 'hardware', 'cleaning', 'pestcontrol', 'movers', 'gardening', 'cook', 'rent', 'scrap', 'mattress', 'utensils'],
  education: ['tuition', 'coaching', 'music', 'dance', 'books', 'stationery', 'language', 'computerclass', 'sports', 'preschool', 'driving', 'library', 'craftclass'],
  travel: ['taxi', 'auto', 'tours', 'hotel', 'tickets', 'bikerental', 'courier', 'guide', 'tempo', 'erickshaw', 'rickshaw', 'driver', 'schoolvan'],
  art: ['handmade', 'pottery', 'painting', 'gifts', 'photography', 'design', 'framing', 'idol', 'bamboo', 'toys'],
  building: ['cement', 'steel', 'sand', 'bricks', 'tiles', 'paint', 'plumbing', 'electrical', 'wood', 'glass', 'roofing', 'solar', 'machinery'],
  events: ['wedding', 'decoration', 'catering', 'dj', 'tent', 'flowers', 'photovideo', 'pandit', 'band', 'anchor', 'lights'],
  farm: ['farmer', 'dairyfarm', 'poultry', 'fishery', 'nursery', 'seeds', 'cattlefeed', 'honey', 'flowergrower', 'mandi', 'tractor'],
  work: ['labour', 'helper', 'porter', 'guard', 'sweeper', 'maid', 'babysitter', 'eldercare', 'homecook', 'gardener', 'rider', 'waiter'],
  creator: ['youtuber', 'musician', 'writer', 'artist', 'photographer', 'videomaker', 'designer', 'developer', 'influencer', 'podcaster', 'freelancer', 'consultant', 'astrology'],
  community: ['ngo', 'worship', 'club', 'fundraiser', 'society', 'sportsclub', 'shg', 'gaushala', 'school'],
  other: []
};

function bazaarSubcategoryValid(category, sub) {
  return Boolean(sub) && Array.isArray(BAZAAR_SUBCATEGORIES[category]) && BAZAAR_SUBCATEGORIES[category].indexOf(sub) >= 0;
}

// ── HOW A LIST IS ORDERED ──────────────────────────────────────────────
// paid (default): most paid in 24 hours; week: in 7 days ("Trending this
// week"); rating: best average stars, then most reviews; new: newest
// shops first; near: closest first (needs Near me).
var BAZAAR_SORTS = ['paid', 'week', 'rating', 'new', 'near', 'share'];
var BAZAAR_NEW_DAYS = 14;

// ── TYPO-PROOF ─────────────────────────────────────────────────────────
// Edit distance between two loose keys, stopping early once it is past
// the limit. "smosa" against "smosa" (samosa's loose key) is 0; "smsa" 1.
function bazaarEditDistance(a, b, limit = 3) {
  a = String(a || ''); b = String(b || '');
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length];
}

// Does a typed word (as a loose key) nearly match a stored word? The start
// of the stored word is compared too, so "samos" finds "samosa". One slip
// allowed up to four letters, two above.
function bazaarNearlyMatches(typed, stored) {
  if (!typed || !stored || typed.length < 3) return false;
  const limit = typed.length <= 4 ? 1 : 2;
  if (bazaarEditDistance(typed, stored, limit) <= limit) return true;
  return stored.length > typed.length && bazaarEditDistance(typed, stored.slice(0, typed.length), limit) <= limit - (typed.length <= 4 ? 0 : 1);
}

var BAZAAR_RADII_KM = [0.5, 1, 2, 5, 10];
var BAZAAR_RESULT_LIMIT = 10;
// A map shows every shop in its circle, not the top of a list.
var BAZAAR_MAP_RESULT_LIMIT = 60;
// How many candidates are ranked per request. Enough for a town; the cap
// keeps one request from aggregating a whole country's payments.
var BAZAAR_CANDIDATE_CAP = 400;

function bazaarEscapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// What somebody typed, as the start of a handle. "rasoi gh" and "rasoi.gh"
// are the same search; any script, because a Devanagari shop is searched in
// Devanagari.
function bazaarQuery(raw) {
  const q = String(raw || '').trim().toLowerCase().replace(/\s+/g, '.').replace(/\.+/g, '.');
  return q.slice(0, 40);
}

// Great-circle distance in metres. Accurate to well under a metre at the
// distances a radius chip offers, which is far finer than a GPS fix.
function bazaarDistanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// A box around the point that contains the circle, for the database to
// filter on before the exact distance is computed.
function bazaarBoundingBox(lat, lng, radiusKm) {
  const dLat = radiusKm / 111.32;
  const cos = Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  const dLng = radiusKm / (111.32 * cos);
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}

// A point and a radius from a query string, or null. The radius must be
// one of the chips — not because other values would break anything, but
// because an arbitrary radius is a probing tool: shrink it until one shop
// is left and you have its distance to a few metres.
function bazaarNear(query) {
  const q = query || {};
  if (q.lat === undefined || q.lng === undefined) return null;
  const lat = Number(q.lat);
  const lng = Number(q.lng);
  const radiusKm = Number(q.radiusKm);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (BAZAAR_RADII_KM.indexOf(radiusKm) < 0) return null;
  return { lat, lng, radiusKm };
}

// Where the searcher is, for ordering a typed search nearest first. Not a
// circle: nothing is filtered by it.
function bazaarFrom(query) {
  const q = query || {};
  if (q.fromLat === undefined || q.fromLng === undefined) return null;
  const lat = Number(q.fromLat);
  const lng = Number(q.fromLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

// Shown distances are rounded — 50 m steps under a kilometre, 100 m above —
// so a row says "350 m" or "1.2 km" rather than a figure precise enough to
// triangulate from.
function bazaarRoundDistance(m) {
  if (!Number.isFinite(m)) return null;
  return m < 1000 ? Math.max(50, Math.round(m / 50) * 50) : Math.round(m / 100) * 100;
}

// The order. `volume` maps userId → { d1, d7 } in one comparable unit.
// Exact handle first (somebody who typed the whole name gets that shop),
// then the chosen sort (see BAZAAR_SORTS), then the name so equal shops
// have a stable order.
function bazaarRank(rows, volume, { q = '', near = null, from = null, sort = 'paid', limit = BAZAAR_RESULT_LIMIT } = {}) {
  const scored = rows.map((r) => {
    const v = volume.get(String(r._id)) || { d1: 0, d7: 0 };
    return { row: r, d1: v.d1, d7: v.d7, exact: Boolean(q) && String(r.handle || '').toLowerCase() === q };
  });
  const rating = (s) => (s.row.rating && s.row.rating.count ? s.row.rating.avg : 0);
  const count = (s) => (s.row.rating ? s.row.rating.count : 0);
  const joined = (s) => (s.row.joinedAt ? new Date(s.row.joinedAt).getTime() : 0);
  const by = {
    paid: (a, b) => (b.d1 - a.d1) || (b.d7 - a.d7),
    week: (a, b) => (b.d7 - a.d7) || (b.d1 - a.d1),
    rating: (a, b) => (rating(b) - rating(a)) || (count(b) - count(a)) || (b.d7 - a.d7),
    new: (a, b) => (joined(b) - joined(a)) || (b.d7 - a.d7),
    near: (a, b) => ((a.row.distanceM || 0) - (b.row.distanceM || 0)) || (b.d1 - a.d1),
    // Shares most (0194): the biggest Creator Share first, then most paid.
    share: (a, b) => ((b.row.sharePct || 0) - (a.row.sharePct || 0)) || (b.d1 - a.d1) || (b.d7 - a.d7)
  }[BAZAAR_SORTS.indexOf(sort) >= 0 ? sort : 'paid'];
  // A typed search from a known place (no circle): shops whose distance is
  // known come first, nearest first; the rest follow, most paid first. An
  // exact name still leads. Only for the default order.
  const known = (s) => Number.isFinite(s.row.distanceM);
  const nearFirst = from && !near && (sort === 'paid' || !sort)
    ? (a, b) => (Number(known(b)) - Number(known(a))) || (known(a) && known(b) ? a.row.distanceM - b.row.distanceM : 0)
    : () => 0;
  scored.sort((a, b) => (Number(b.exact) - Number(a.exact)) || nearFirst(a, b) || by(a, b)
    || String(a.row.handle || '').localeCompare(String(b.row.handle || '')));
  let top = scored.slice(0, limit);
  // Near me shows the top sellers in the circle, nearest first — the chosen
  // radius already says how far is acceptable, so inside it, closer wins.
  // An exact name typed still leads. Only for the default order: a person
  // who chose Top rated or New asked for that order.
  if (near && (sort === 'paid' || !sort)) {
    top = top.slice().sort((a, b) => (Number(b.exact) - Number(a.exact)) || (a.row.distanceM - b.row.distanceM));
  }
  return top.map((s) => s.row);
}

// Categories in order of what was paid to their shops in 24 hours (7 days,
// then how many shops, as tiebreaks). Empty categories go last but stay,
// so a creator looking for where they fit still sees every option.
function bazaarCategoryOrder(rows, volume) {
  const acc = new Map(BAZAAR_CATEGORIES.map((k) => [k, { key: k, shops: 0, d1: 0, d7: 0 }]));
  for (const r of rows) {
    const c = acc.get(r.category);
    if (!c) continue;
    const v = volume.get(String(r._id)) || { d1: 0, d7: 0 };
    c.shops += 1;
    c.d1 += v.d1;
    c.d7 += v.d7;
  }
  return Array.from(acc.values())
    .sort((a, b) => (b.d1 - a.d1) || (b.d7 - a.d7) || (b.shops - a.shops)
      || (BAZAAR_CATEGORIES.indexOf(a.key) - BAZAAR_CATEGORIES.indexOf(b.key)))
    .map((c) => ({ key: c.key, shops: c.shops }));
}

// Which categories a typed query names: every word of the query must be
// the start of one of the category's words, compared as loose keys.
function bazaarCategoriesForQuery(rawQ, looseKey) {
  const words = String(rawQ || '').split(/[\s.]+/).map(looseKey).filter((w) => w.length >= 2);
  if (!words.length) return [];
  const out = [];
  for (const [cat, list] of Object.entries(BAZAAR_CATEGORY_WORDS)) {
    const keys = list.concat([cat]).map(looseKey).filter(Boolean);
    if (words.every((w) => keys.some((k) => k.startsWith(w)))) out.push(cat);
  }
  return out;
}

// ── OTHER, IN TWO WORDS (0185) ───────────────────────────────────────────
//
// "What do you make, in 2 words?" — asked when a creator picks Other. The
// box is for WHAT THEY MAKE, so it refuses what would turn it into an
// advert or a contact line: numbers, links, @names, and rude words.
// One or two words, each at least two letters, any script. Joining marks
// (- ' &) are allowed inside a word: "hand-made", "Maa's", "Arts & Crafts"
// counts & as a joiner, not a word.
var BAZAAR_OTHER_WORDS_MAX = 40;

// Kept short on purpose: a starting list in English and Hindi (Latin and
// Devanagari), compared as loose keys so spellings fold together. It only
// has to stop the obvious; anything it misses can be reported like any
// shop name.
var BAZAAR_RUDE_WORDS = [
  'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'cunt', 'slut', 'whore', 'dick',
  'chutiya', 'chutia', 'madarchod', 'behenchod', 'bhenchod', 'bhosdi', 'bhosdike', 'gandu', 'randi', 'lauda', 'lund', 'harami',
  'चूतिया', 'मादरचोद', 'बहनचोद', 'भोसड़ी', 'गांडू', 'रंडी', 'लौड़ा', 'हरामी'
];

// Roots that are rude wherever they sit inside a word.
var BAZAAR_RUDE_ROOTS = ['fuck', 'chutiy', 'bhosd', 'madarch', 'behench', 'bhench'];
var BAZAAR_JOINERS = new Set(['&', 'and', 'n', 'of', 'ka', 'ki', 'ke', 'da', 'di', 'de', 'का', 'की', 'के', 'और', 'दा', 'दी', 'दे']);

function bazaarOtherWordsCheck(raw, looseKey) {
  if (raw == null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false, code: 'invalid_other_words', message: 'Write what you make in one or two words.' };
  const text = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!text) return { ok: true, value: '' };
  if (text.length > BAZAAR_OTHER_WORDS_MAX) return { ok: false, code: 'other_words_long', message: 'Keep it to two short words.' };
  if (/\p{N}/u.test(text) || /@|:\/\/|www\.|\.(com|in|net|org|io|co)\b|\//i.test(text)) {
    return { ok: false, code: 'other_words_contact', message: 'Words about what you make, please. Numbers and links go on your page.' };
  }
  if (/[^\p{L}\p{M} '\-&]/u.test(text)) return { ok: false, code: 'invalid_other_words', message: 'Use letters only, like "Handmade candles".' };
  // Little joining words do not count toward the two: "घर का अचार" and
  // "Bread & butter" are two words about what is made.
  const words = text.split(' ').filter((w) => !BAZAAR_JOINERS.has(w.toLowerCase()));
  if (words.length > 2) return { ok: false, code: 'other_words_many', message: 'Two words at most, like "Handmade candles".' };
  if (!words.length || words.some((w) => (w.match(/[\p{L}]/gu) || []).length < 2)) return { ok: false, code: 'other_words_short', message: 'Each word needs at least two letters.' };
  if (typeof looseKey === 'function') {
    // Short rude words must be the whole word ("dick" yes, "Dickens"
    // no); long ones also catch what is built on them.
    const bad = BAZAAR_RUDE_WORDS.map(looseKey).filter((k) => k && k.length >= 3);
    const keys = text.split(/[\s\-'&]+/).map(looseKey).filter(Boolean);
    const anywhere = BAZAAR_RUDE_ROOTS.map(looseKey).filter(Boolean);
    if (keys.some((k) => bad.some((b) => (b.length >= 6 ? k.startsWith(b) : k === b)) || anywhere.some((r) => k.includes(r)))) {
      return { ok: false, code: 'other_words_rude', message: 'Please choose different words.' };
    }
  }
  return { ok: true, value: text };
}

// ── SHARED WORDS BECOME FILTERS (0186) ───────────────────────────────────
//
// From creators' own two words, the ones three or more creators share in
// the same place. Words are compared as loose keys (any spelling, any
// script the key covers) with a plural s folded, so "candle", "Candles"
// and "candles" are one word. One creator's words never make a filter on
// their own; below three they are still found by search.
var BAZAAR_WORD_MIN_CREATORS = 3;
var BAZAAR_WORDS_LIMIT = 12;

function bazaarWordGroupKey(key) {
  const k = String(key || '');
  return k.length > 3 && k.endsWith('s') ? k.slice(0, -1) : k;
}

// rows: [{ otherWords }] — one per creator. Returns the shared words,
// most creators first, each with the spelling most of them used.
function bazaarSharedWords(rows, looseKey, min = BAZAAR_WORD_MIN_CREATORS) {
  const groups = new Map();
  for (const r of rows || []) {
    const text = String((r && r.otherWords) || '');
    const seen = new Set();
    for (const token of text.split(/[\s.,/·|&()+'-]+/u).filter(Boolean)) {
      if (BAZAAR_JOINERS.has(token.toLowerCase())) continue;
      const g = bazaarWordGroupKey(looseKey(token));
      if (!g || g.length < 3 || seen.has(g)) continue;
      seen.add(g);
      const entry = groups.get(g) || { key: g, creators: 0, spellings: new Map() };
      entry.creators += 1;
      const label = token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
      entry.spellings.set(label, (entry.spellings.get(label) || 0) + 1);
      groups.set(g, entry);
    }
  }
  return Array.from(groups.values())
    .filter((e) => e.creators >= min)
    .map((e) => {
      const best = Array.from(e.spellings.entries()).sort((a, b) => (b[1] - a[1]) || (a[0].length - b[0].length))[0][0];
      return { key: e.key, word: best, creators: e.creators };
    })
    .sort((a, b) => (b.creators - a.creators) || a.word.localeCompare(b.word))
    .slice(0, BAZAAR_WORDS_LIMIT);
}

// A shared word as a filter: creators whose word KEY starts with it.
function bazaarWordQuery(raw) {
  const k = String(raw || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 30);
  return k.length >= 3 ? k : '';
}

module.exports = {
  BAZAAR_WORD_MIN_CREATORS,
  bazaarWordGroupKey,
  bazaarSharedWords,
  bazaarWordQuery,
  BAZAAR_OTHER_WORDS_MAX,
  BAZAAR_RUDE_WORDS,
  bazaarOtherWordsCheck,
  BAZAAR_SUBCATEGORIES,
  bazaarSubcategoryValid,
  BAZAAR_SORTS,
  BAZAAR_NEW_DAYS,
  bazaarEditDistance,
  bazaarNearlyMatches,
  BAZAAR_CATEGORY_WORDS,
  bazaarCategoriesForQuery,
  BAZAAR_CATEGORIES,
  BAZAAR_RADII_KM,
  BAZAAR_RESULT_LIMIT,
  BAZAAR_MAP_RESULT_LIMIT,
  BAZAAR_CANDIDATE_CAP,
  bazaarEscapeRegex,
  bazaarQuery,
  bazaarDistanceM,
  bazaarBoundingBox,
  bazaarNear,
  bazaarFrom,
  bazaarRoundDistance,
  bazaarRank,
  bazaarCategoryOrder
};
