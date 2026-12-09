// server/lib/payVia.js
//
// What a payment is recorded as having been paid with, and where it was
// made from when that was not GLOOBAL itself (9 Dec 2026, the founder).
//
// Helloo used to send payMethod "helloo", so the receipt said the payment
// was paid with "helloo" — not with what actually paid it. Helloo now sends
// the method (GLOOBAL Bank, PayLater, My Essentials) and via: "helloo"; the
// label is the method with " · via Helloo" after it. An older Helloo build
// still sending "helloo" alone was always paying from the GLOOBAL Bank
// balance, so that is what its payments say.
//
// The method stays first in the label, so every check that reads it
// (/paylater/i, /essentials/i) still finds it.
'use strict';

const VIA_LABEL = { helloo: 'Helloo' };

function payMethodFor({ payMethod, via } = {}) {
  const raw = String(payMethod || '').trim();
  const fromOldHelloo = raw.toLowerCase() === 'helloo';
  const viaKey = String(via || '').trim().toLowerCase();
  const viaClean = VIA_LABEL[viaKey] ? viaKey : fromOldHelloo ? 'helloo' : '';
  const method = fromOldHelloo ? 'GLOOBAL Bank' : raw.slice(0, 40);
  const withVia = (label) => (viaClean && label ? `${label} · via ${VIA_LABEL[viaClean]}` : label);
  return { method, via: viaClean, withVia };
}

module.exports = { payMethodFor };
