// server/lib/hellooPrivate.js
//
// Where a private Helloo chat is kept (9 Dec 2026, the founder).
//
// A one-to-one chat is found by its pairKey: the two people and the side of
// each. A chat either of them keeps private is moved off that key to its
// own, so the key always means the everyday chat — the one dialling them,
// tapping them in contacts, a call or a yes to their request opens. The
// private chat keeps its messages and is still found only by typing its
// whole name.
'use strict';

const MARK = '~private~';

function hellooPrivateKey(pairKey, conversationId) {
  const key = String(pairKey || '');
  return key.includes(MARK) ? key : `${key}${MARK}${String(conversationId)}`;
}

function hellooIsPrivateKey(pairKey) {
  return String(pairKey || '').includes(MARK);
}

module.exports = { hellooPrivateKey, hellooIsPrivateKey };
