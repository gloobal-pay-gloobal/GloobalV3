// lib/creatorShare.js — Creator Share for each side (Update 84, 10 Dec 2026).
//
// Every account has two sides: the HOOMAN side (the person — paid by GLOOBAL
// ID, mobile number or personal QR) and the CREATOR side (their shop — paid
// at the creator name or creator QR). Each side now sets its own Creator
// Share, from the same 0%–7% range.
//
//   cashbackRate     the CREATOR side. Unchanged: Bazaar search, filters,
//                    badges and discovery all keep reading this one.
//   hoomanShareRate  the HOOMAN side. null means "not set yet" and reads as
//                    the account's cashbackRate — so every account that
//                    existed before this change keeps exactly the share it
//                    had on both sides, with no bulk write. New accounts are
//                    created with 0 here.
//
// A further shop that is its own account (shopOwnerId set) is a creator
// account through and through: it is only ever paid as a shop, so it always
// uses its own cashbackRate.

const MAX_SHARE_RATE = 0.07;

const clampRate = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_SHARE_RATE);
};

// The Creator side's rate.
function creatorRateOf(user) {
  return clampRate(user && user.cashbackRate);
}

// The Hooman side's rate. null/undefined = never set = same as creator side.
function hoomanRateOf(user) {
  if (!user) return 0;
  const own = user.hoomanShareRate;
  if (own === null || own === undefined || own === '') return creatorRateOf(user);
  return clampRate(own);
}

// Is this account only ever a shop? (A further shop has its own account.)
function isShopAccount(user) {
  return Boolean(user && user.shopOwnerId);
}

// Which side of the payee a payment lands on.
//   toCreator     the payer asked for the shop (creator name / creator QR)
//   hasCreatorName whether the payee has a saved creator name
function shareSideFor(receiver, { toCreator = false, hasCreatorName = false } = {}) {
  if (isShopAccount(receiver)) return 'creator';
  return toCreator === true && hasCreatorName ? 'creator' : 'hooman';
}

// The rate the payee shares back on this payment, and the side it came from.
function payeeShareFor(receiver, opts = {}) {
  const side = shareSideFor(receiver, opts);
  return { side, rate: side === 'creator' ? creatorRateOf(receiver) : hoomanRateOf(receiver) };
}

// What a payer is shown when they look someone up: the rate of the side
// they would be paying. A shop account shows its creator rate; a person
// lookup shows the hooman side (their shop is paid through the creator
// name, which carries its own rate).
function lookupRateOf(user, { side } = {}) {
  if (side === 'creator' || isShopAccount(user)) return creatorRateOf(user);
  return hoomanRateOf(user);
}

module.exports = {
  MAX_SHARE_RATE,
  creatorRateOf,
  hoomanRateOf,
  isShopAccount,
  shareSideFor,
  payeeShareFor,
  lookupRateOf,
};
