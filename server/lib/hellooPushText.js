// lib/hellooPushText.js — what Helloo's phone notifications say (11 Dec 2026).
//
// The words, the buttons and which picture, for every kind of notification.
// Pure: lib/helloo.js and lib/social.js gather the facts and send. What a
// web app may show on Android: a title, a few lines, the person's picture
// (icon), one big picture (image), a small one-colour badge, and up to two
// buttons; a button cannot have its own colour.
//
// Rules kept from before:
//   - a private chat never notifies (the callers check);
//   - a call from a private chat rings as "Helloo", with no name or picture;
//   - a business's paid message says it paid, never how much (the amount is
//     shown inside the chat, once opened);
//   - money is written number first, then the unit: "+500 ₹".

const MAX_LINES = 4;
const SYMBOL = { INR: '₹', USD: '$', GBP: '£', EUR: '€', JPY: '¥', CEL: 'CEL' };

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const amountText = (amount, currency) => {
  const n = Number(amount) || 0;
  const num = Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${num} ${SYMBOL[String(currency || '').toUpperCase()] || String(currency || '').toUpperCase()}`.trim();
};

// One line for one message, as the person reading it would want it.
// toMe: the payment's receiver is the one being told.
function lineOf(message, preview) {
  const k = message && message.kind;
  if (k === 'voice') return `🎤 Voice note · ${Math.max(1, Math.round((message.voice && message.voice.seconds) || 0))}s`;
  if (k === 'photo') return message.text ? `📷 ${clip(message.text, 120)}` : '📷 Photo';
  if (k === 'video') return message.text ? `🎬 ${clip(message.text, 120)}` : '🎬 Video';
  if (k === 'sticker') return '🙂 Sticker';
  if (k === 'payment' && message.payment) return `Paid you ${amountText(message.payment.destAmount || message.payment.amount, message.payment.destCurrency || message.payment.currency)}${message.payment.note ? ` · ${clip(message.payment.note, 60)}` : ''}`;
  return clip(preview, 160);
}

// A chat's notification: the newest few unread lines, stacked.
//   name     — what the reader calls them ("Papa"), else their name
//   lines    — [{ who, text }] oldest first (who: a group's sender, else '')
//   count    — unread messages from this chat
//   showText — the reader's "Show message text" setting
//   paidBy   — a business that paid to reach them (its name), else ''
function messageText({ name, lines = [], count = 1, showText = true, group = false, paidBy = '' }) {
  const n = Math.max(1, Number(count) || lines.length || 1);
  if (paidBy) {
    return { title: `${paidBy} paid to reach you`, body: showText && lines.length ? lines[lines.length - 1].text : 'Open to see their message' };
  }
  const title = n > 1 ? `${name} · ${n} new` : name;
  if (!showText) return { title, body: n > 1 ? `${n} new messages` : 'New message' };
  const shown = lines.slice(-MAX_LINES).map((l) => (group && l.who ? `${l.who}: ${l.text}` : l.text));
  return { title, body: shown.join('\n') || 'New message' };
}

// A payment arriving in a chat: amount first.
function paymentText({ name, amount, currency, note = '' }) {
  return { title: `+${amountText(amount, currency)} from ${name}`, body: note ? `${clip(note, 80)} · in your Gloobal Bank` : 'In your Gloobal Bank' };
}

function callText({ name, video = false, hush = false, paid = false }) {
  return {
    title: hush ? 'Helloo' : name,
    body: `${video ? '📹 Video call' : '📞 Voice call'}${hush ? '' : paid ? ' · paid call' : ' · free on Helloo'}`,
  };
}

function missedText({ name, video = false, times = 1 }) {
  const n = Math.max(1, Number(times) || 1);
  return { title: name, body: `${video ? '📹 Missed video call' : '📞 Missed voice call'}${n > 1 ? ` · ${n} times` : ''}` };
}

function askText({ name, kind = 'message', text = '' }) {
  return { title: `${name} wants to ${kind === 'call' ? 'call' : 'message'} you`, body: text ? `“${clip(text, 140)}”` : 'Free to ask · yours to decide' };
}

function allowedText({ name }) {
  return { title: `${name} said yes`, body: 'You can message them free now.' };
}

// Social: likes come together per post.
function likeText({ first, others = 0, caption = '' }) {
  const who = others > 0 ? `${first} and ${others} ${others === 1 ? 'other' : 'others'}` : first;
  return { title: `${who} liked your post`, body: caption ? clip(caption, 90) : 'Your post' };
}
function commentText({ who, text }) { return { title: `${who} commented`, body: `“${clip(text, 140)}”` }; }
function mentionText({ who, text }) { return { title: `${who} mentioned you`, body: `“${clip(text, 140)}”` }; }
function followText({ who, mutual = '' }) { return { title: `${who} started following you`, body: mutual ? `You both know ${mutual}` : 'Tap to see their profile' }; }

// Games: your turn, and a cup's new round.
const GAME_LABEL = { chess: '♟ Chess', ttt: '❌ Tic-tac-toe', c4: '🔴 Connect Four', battle: '🚢 Battleship', dots: '🔵 Dots and Boxes' };
function turnText({ game, name, san = '', rated = false, cup = '' }) {
  const label = GAME_LABEL[game] || 'Game';
  const what = game === 'chess' && san ? `${name} played ${san}.` : `${name} moved.`;
  return { title: `Your move · ${label.replace(/^\S+ /, '')} with ${name}`, body: `${what}${cup ? ` ${cup}.` : rated ? ' Rated game.' : ''}` };
}
function cupRoundText({ cup, round, opponent, white }) {
  return { title: `🏆 Round ${round}: you vs ${opponent}`, body: `${clip(cup, 40)} · you are ${white ? 'White' : 'Black'}` };
}
function cupByeText({ cup, round }) {
  return { title: `🏆 Round ${round}: you sit this one out`, body: `${clip(cup, 40)} · +1 point` };
}

module.exports = {
  MAX_LINES, amountText, lineOf, messageText, paymentText, callText, missedText, askText, allowedText,
  likeText, commentText, mentionText, followText, turnText, cupRoundText, cupByeText,
};
