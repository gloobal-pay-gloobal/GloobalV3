# Paying with no internet (offline pockets and signed notes)

Code: `server/lib/offlinePay.js` (server), `frontend/features/offline/offlinePay.jsx`
(phone: Profile → Security → Pay with no internet).

## How it works

1. **Offline pocket.** While online, a person sets money aside on one phone
   (₹200 default, up to ₹2,000). It is an ordinary payment, with their PIN,
   into the **GLOOBAL Offline Pockets** account (a system account, made on
   first use; `systemaccounts` names it) — so nothing spent online can touch
   it. GLOOBAL signs a certificate naming the phone's public key and amount.
2. **The phone's key.** WebCrypto P-256, created unexportable and kept in
   IndexedDB. It signs; it can never be read out.
3. **Paying.** The phone writes a numbered note (amount, shop's GLOOBAL ID,
   time), signs it and shows certificate + note as one QR. It never lets
   notes add up to more than the pocket, nor one note over ₹500.
4. **Receiving.** The shop's phone checks GLOOBAL's signature on the
   certificate (it keeps GLOOBAL's offline public key from when it was last
   online) and the payer phone's signature on the note — with no internet.
5. **Settling.** Whichever phone is online first sends the note
   (`POST /api/offline/notes`). Each note number counts once. The shop is
   paid from Offline Pockets through the ordinary send route, approved by
   the note (a standing instruction, like rent and ad payments).
6. **A tampered phone** spending past its pocket: the shop is still paid,
   from the payer's own balance; that person's offline pockets are switched
   off (`status: blocked`). If their balance can't cover it, the note is
   kept as `owed` and they are told.
7. **Emptying** (only from the phone that holds the pocket, after it has
   brought its own notes in): what is left goes back to the balance.

## Switching it on

- `OFFLINE_PAY=on` on Render. Until then, setting money aside is refused
  ("coming soon"); checking notes still works.
- Real money: only through the partner bank and within RBI's framework for
  small offline payments (₹500 a payment, ₹2,000 at a time, as of RBI's
  Dec 2024 update — check before going live).

## Not yet

- Creator Share on offline payments (the payment comes from Offline
  Pockets, which must not earn it).
- Pockets in currencies other than INR.
- Tap to pay (NFC), sound, and notes hopping between nearby phones.
- The QR is still fairly dense (certificate + note); a phone camera reads
  it from a screen, but a smaller binary format is worth doing.

Tests: `tests/offline-pay.test.mjs`, `tests/offline-pay-browser.test.mjs`
(two phones, both offline), `server/tests/offline-pay-db.test.mjs` (the real
send route, on GitHub).
