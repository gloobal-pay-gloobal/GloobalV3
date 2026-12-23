// src/features/history/historyUtils.js
// The periods the History screen filters by, a day out to five years.
// `days` counts back INCLUSIVE of today, so "Today" is a
// single day rather than a day and a bit, and "This Week" is the last
// seven calendar days rather than the calendar week — someone looking at
// their history on a Monday wants the week behind them, not the two days
// since Sunday.
// `weekPages` is how many pages of the DAILY chart a period offers, and it
// deliberately stops climbing long before `days` does. Five years is 261
// weeks; paging a day-by-day bar chart through 261 screens is not a chart
// anyone reads, and building them all costs real time on every render. Past
// about three months the chart's job changes from "the whole period" to "the
// recent weeks within it" — the totals and the list below still cover the
// full span, and they are what the long periods are actually for.
var HISTORY_CHART_MAX_PAGES = 8;
var HISTORY_PERIODS = [
  { key: "today", label: "Today", emptyLabel: "today", days: 1, weekPages: 1 },
  { key: "week", label: "This Week", emptyLabel: "this week", days: 7, weekPages: 1, calendar: "week" },
  { key: "month", label: "This Month", emptyLabel: "this month", days: 30, weekPages: 6, calendar: "month" },
  { key: "months3", label: "3 Months", emptyLabel: "in 3 months", days: 90, weekPages: HISTORY_CHART_MAX_PAGES },
  { key: "months6", label: "6 Months", emptyLabel: "in 6 months", days: 182, weekPages: HISTORY_CHART_MAX_PAGES },
  { key: "year", label: "1 Year", emptyLabel: "this year", days: 365, weekPages: HISTORY_CHART_MAX_PAGES },
  { key: "years2", label: "2 Years", emptyLabel: "in 2 years", days: 730, weekPages: HISTORY_CHART_MAX_PAGES },
  { key: "years5", label: "5 Years", emptyLabel: "in 5 years", days: 1825, weekPages: HISTORY_CHART_MAX_PAGES }
];
function historyPeriodMeta(period) {
  return HISTORY_PERIODS.find((p) => p.key === period) || HISTORY_PERIODS[1];
}
// (23 Dec 2026, the founder: "transaction history and the home dashboard
// card week history are misaligned".) "This Week" here was the last SEVEN
// DAYS — last Thursday to today — while the card on Home draws the
// CALENDAR week, Sunday to Saturday, with its S M T W T F S columns: two
// different sets of payments under the same words, so their totals
// disagreed. "This Week" is now the card's week: from this Sunday to now;
// "This Month" from the 1st (it was the last 30 days). The longer periods
// keep counting back days from today, which is what "3 Months" says.
function historyPeriodStart(period, now) {
  const ref = now || /* @__PURE__ */ new Date();
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const meta = historyPeriodMeta(period);
  if (meta.calendar === "week") start.setDate(start.getDate() - start.getDay());
  else if (meta.calendar === "month") start.setDate(1);
  else start.setDate(start.getDate() - (meta.days - 1));
  return start;
}
// History rows carry a display date ("Aug 13"), not a timestamp, so the
// comparison goes through parseDemoDate — the same reader the daily
// spending chart already uses, which resolves a month/day into the most
// recent year it can have been. A row whose date won't parse is dropped
// from the filtered view rather than silently counted in every period.
function filterHistoryByPeriod(rows, period, now) {
  if (!Array.isArray(rows)) return [];
  const start = historyPeriodStart(period, now);
  return rows.filter((t) => {
    const parsed = parseDemoDate(t.date);
    return !isNaN(parsed.getTime()) && parsed >= start;
  });
}
// The "when" line that sits under a name in a history row: date and time
// together, e.g. "Aug 30 · 14:07:32".
//
// Seconds are KEPT. This used to trim them to "14:07" on the reasoning that a
// list wants a glanceable time and the third pair of digits is noise under a
// name. The cost of that was one transaction reading two different ways —
// 14:07 in the list, 14:07:32 on its own receipt — so a person checking a
// payment against a record had to satisfy themselves the two were the same
// event. One clock, one shape, everywhere; see formatClockTime.
//
// A 24-hour clock on purpose. This half of the line has to survive being read
// by someone who reads no English, and 14:07:32 does that where "2:07:32 PM"
// does not. (`t.date` is still "Aug 30", which does not — that comes from the
// row data rather than from here, and is its own thing to fix.)
//
// The separator is a middle dot rather than a comma or the word "at": it
// belongs to no language, and it keeps the two halves legible as two facts.
//
// A row whose stored time predates this (trimmed to HH:MM, or written by an
// older build in some other shape) is passed through as-is rather than
// guessed at. Padding "14:07" out to "14:07:00" would invent a second that
// was never recorded, and on a money record an invented digit is worse than
// a short one.
function historyRowStamp(t) {
  if (!t) return "";
  const date = t.date || "";
  if (!t.time) return date;
  const clock = String(t.time);
  return date ? `${date} · ${clock}` : clock;
}
// The period total, in ONE currency.
//
// Rows now carry their own currency, and a few legitimately differ from the
// viewer's: a restored cross-border payment whose sender-side figure was
// never recorded keeps the counterparty's amount and says so. Adding those
// straight in is how ₹478,000 got added to a dollar total — the same
// mistake as the mislabelled row, one line further down the screen, and it
// was there before rows carried a currency at all. It was simply invisible
// then, because every row silently claimed to be local.
//
// `targetCurrency` is optional so existing callers that just want a raw sum
// of same-currency rows behave exactly as before.
// ── A PAST PAYMENT IS WORTH WHAT IT WAS WORTH ───────────────────────────
//
// This converted every foreign row with convert(), which reads the static
// RATES table in backend/data/currencies.js — TODAY's approximate rate. That
// is the defect buildHistoryReceipt names three screens away and refuses to
// commit ("The defect: convert() reads TODAY's rate"), and the total kept
// doing it: a payment made in March was re-priced at October's rate every
// time somebody opened the screen, so the same month's spending changed
// figure week to week with nothing having happened.
//
// The row already carries what it is worth. Every payment records both of
// its sides and the rate between them, and mapServerTransaction carries them
// through as senderAmount / senderSideCurrency and receiverAmount /
// receiverSideCurrency. When one of those pairs IS the currency being
// totalled, it is the recorded answer — no conversion, no rate, nothing to
// drift.
//
// Only when the row has no side in the target currency is a rate needed at
// all, and then the row's OWN recorded fxRate is used before the table is.
// The table is the last resort and is now counted separately, so a caller
// can tell a total that is entirely recorded from one that is partly
// estimated — see `estimated` on the result.
function historyAmountIn(t, targetCurrency) {
  const value = Number(t.amount) || 0;
  if (!targetCurrency || !t.currency || t.currency === targetCurrency) {
    return { amount: value, recorded: true };
  }

  // Either side of this payment, as the server recorded it.
  const figure = (amount, currency) =>
    currency === targetCurrency && Number.isFinite(Number(amount)) ? Number(amount) : null;
  const recordedSide = figure(t.senderAmount, t.senderSideCurrency)
    ?? figure(t.receiverAmount, t.receiverSideCurrency)
    ?? figure(t.counterpartyAmount, t.counterpartyCurrency);
  if (recordedSide !== null) return { amount: recordedSide, recorded: true };

  // The rate this payment settled at, in the direction it was stored: one
  // unit of the RECEIVER's currency in the SENDER's. Used only to cross
  // between the two currencies this payment actually had.
  const rate = Number(t.fxRate);
  if (Number.isFinite(rate) && rate > 0 && t.senderSideCurrency && t.receiverSideCurrency) {
    if (t.currency === t.receiverSideCurrency && t.senderSideCurrency === targetCurrency) {
      return { amount: value * rate, recorded: true };
    }
    if (t.currency === t.senderSideCurrency && t.receiverSideCurrency === targetCurrency) {
      return { amount: value / rate, recorded: true };
    }
  }

  // Nothing recorded connects this row to the target currency. convert()
  // returns 0 — not null, whatever the old comment here claimed — when it
  // has no rate for the pair, and 0 is finite, so an unconvertible row used
  // to be counted as nothing rather than skipped. Checked properly now.
  const converted = convert(value, t.currency, targetCurrency);
  if (!Number.isFinite(converted) || converted === 0) return { amount: 0, recorded: false, missing: true };
  return { amount: converted, recorded: false };
}

function sumHistoryAmount(rows, targetCurrency) {
  let total = 0;
  for (const t of rows) total += historyAmountIn(t, targetCurrency).amount;
  return Math.round(total * 100) / 100;
}

// The same total, with an honest account of how it was arrived at: how many
// rows were taken from the record, how many had to be estimated at today's
// rate, and how many could not be priced at all. A screen that wants to say
// so can; one that does not is unaffected.
function sumHistoryAmountDetailed(rows, targetCurrency) {
  let total = 0;
  let estimated = 0;
  let missing = 0;
  for (const t of rows) {
    const part = historyAmountIn(t, targetCurrency);
    total += part.amount;
    if (part.missing) missing += 1;
    else if (!part.recorded) estimated += 1;
  }
  return { amount: Math.round(total * 100) / 100, estimated, missing };
}
// The payment a Creator Share came from.
//
// A share leg carries its own amount (Jio's 10 back to me) and, since the
// projection started surfacing it, the REFERENCE of the payment that
// produced it — but not that payment's figure. The receipt's Payment tab
// needs the figure, so it finds the row. It is always findable from the
// viewer's own history, because whichever side a share sits on, the payment
// that produced it sits on the other one: I pay Jio 500, the 500 is on my
// paid side and the 10 lands on my received side. Jio sees the mirror.
//
// Found by REFERENCE, never by arithmetic. shareAmount / shareRate happens
// to give 500 for that example and gives a number that never existed for
// most others — the share is rounded to the minor unit when it is credited,
// so 9.99 at 2% reads back as 499.50, and a 0% share divides by zero. A
// receipt may not print a figure it reconstructed. That is the same class of
// fabrication as the 49.00 second release mapServerTransaction now stops at
// the boundary, arrived at from the other direction.
//
// Returns null when the source row is not in the lists — an older payment, a
// device that has not synced it. The receipt then says the payment is not
// available rather than showing the wrong one.
function findSharePaymentSource(row, sendHistory, receiveHistory) {
  const reference = row && row.shareSourceTxnId
    ? String(row.shareSourceTxnId).replace(/\s/g, "")
    : "";
  if (!reference) return null;

  const search = (list, direction) => {
    for (const candidate of Array.isArray(list) ? list : []) {
      if (candidate === row) continue;
      const id = candidate.txnId ? String(candidate.txnId).replace(/\s/g, "") : "";
      if (id && id === reference) return { row: candidate, direction };
    }
    return null;
  };

  return search(sendHistory, "sent") || search(receiveHistory, "received");
}

// ── Which figure on a row is the viewer's own money, and in what ─────────
//
// A payment has two sides and they are not the same number, so every screen
// that headlines one has to pick, and they all have to pick the SAME one or
// the app tells two stories about one payment.
//
// buildHistoryReceipt below already picks correctly, in four lines buried in
// its middle. This lifts that choice out so the tray banner can make it too
// — and it is here because the banner was the surface that got it wrong.
//
//   `senderAmount`/`senderSideCurrency`, when present, are what the SERVER
//   recorded leaving the account. A row written by this device the instant
//   a payment succeeded also carries `amount`, which is this device's own
//   pre-settlement ESTIMATE of that debit. The two are not equal: paying
//   £20 from India was recorded at ₹2,105.20 and estimated at ₹2,396.05,
//   because the estimate is quoted before the rate is struck. The receipt,
//   the notification card and the server's push all show ₹2,105.20; the
//   tray banner showed ₹2,396.05, because it read `amount` — a figure
//   about money, wrong by 14%, in a notification.
//
//   `currency` is the row's own, from mapServerTransaction. Falling back to
//   the DEVICE's currency is the older bug this one rhymes with ("the rupee
//   number wearing a dollar sign"): it makes the figure wrong whenever the
//   dial country is not the payment's, which is every cross-border payment
//   the moment somebody opens the country picker.
//
// `fallbackCurrency` is used only when the row carries none at all.
function gloobalOwnMoneyOf(t, fallbackCurrency) {
  const row = t || {};
  const figure = (value) =>
    value != null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  const recordedSender = figure(row.senderAmount);
  if (recordedSender != null && row.senderSideCurrency) {
    return { amount: recordedSender, currency: String(row.senderSideCurrency) };
  }
  return {
    amount: figure(row.amount) || 0,
    currency: row.currency || fallbackCurrency || "USD"
  };
}

function buildHistoryReceipt(t, direction, dialCountry, ccy, sourcePayment = null) {
  // The currency THIS ROW's amount is in, which is not always the viewer's.
  //
  // A restored cross-border row carries its own currency (see
  // mapServerTransaction), and the receipt has to honour it for the same
  // reason the list does: `convert()` below is given `rowCurrency` as the
  // FROM currency, so converting a rupee figure as though it were dollars —
  // which is what assuming the local currency did — produced a second wrong
  // number underneath the first one.
  const localCurrency = COUNTRY_CURRENCY[dialCountry.iso] || "USD";
  // The recorded conversion figures, null-safe: Number(null) is 0, and a
  // missing figure must stay missing rather than become a zero.
  const recordedFigure = (value) =>
    value != null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  const recordedSenderAmount = recordedFigure(t.senderAmount);
  const recordedReceiverAmount = recordedFigure(t.receiverAmount);
  // A payment I SENT is headlined with what the server recorded leaving my
  // account, when the row carries it. For a restored row that is the same
  // figure as t.amount; for a row this session wrote straight after paying it
  // is the server's debit rather than this device's own estimate of it, so
  // the receipt reopened from History matches the one shown at payment time.
  const recordedHeadline = t.kind !== "share" && direction === "sent" &&
    recordedSenderAmount != null && t.senderSideCurrency
    ? { amount: recordedSenderAmount, currency: t.senderSideCurrency }
    : null;
  const rowCurrency = (recordedHeadline && recordedHeadline.currency) || t.currency || localCurrency;
  // The counterparty's own country, and from it their currency.
  //
  // Resolved from the ISO code the row now carries (see mapServerTransaction)
  // and only falls back to the emoji reverse-lookup for rows that predate it —
  // locally-built ones, and server rows written before the parties snapshot.
  // Matching on the emoji was never reliable: two countries can be given the
  // same flag string by a data slip, and a row with no flag at all (which was
  // every restored row) matched nothing and silently produced a null currency.
  const counterpartyCountry =
    (t.counterpartyIso && COUNTRY_BY_ISO[t.counterpartyIso]) ||
    ALL_COUNTRIES.find((c) => c.flag === t.flag) ||
    null;
  // The live conversion that used to be computed here is gone.
  //
  // `convert(t.amount, rowCurrency, counterpartyCurrency)` read TODAY's rate
  // and attached it to a payment that settled at whatever the rate was on the
  // day. Nothing ever rendered it — ReceiptModal referenced the fields zero
  // times — so the defect stayed invisible for as long as the feature did.
  // The receipt now carries the transaction's OWN recorded rate and both
  // sides' recorded figures instead; see the fields at the bottom of this
  // object.
  return {
    direction,
    // 'sent' | 'received'
    name: t.name,
    flag: t.flag,
    // Real captured value when present (every row saved since the
    // receipt-determinism fix); falls back to a fresh one only for
    // "sent" rows that predate it, so old demo data doesn't crash —
    // but a transaction that already has its own shareRate/time/txnId
    // must never have it regenerated, or the same transaction would
    // show different numbers on every reopen. A "received" row (the
    // Creator Share side of some earlier payment) always carries its
    // own real shareRate now — never a random fallback, and never a
    // fabricated 0%, since it isn't a new transaction of its own to
    // guess a rate for; it's the same original payment's Creator
    // Share tab, read from the receiving side.
    // NULL WHEN IT IS NOT RECORDED, never a number made up here.
    //
    // This used to fall back to randomShareRate() — Math.random() scaled to
    // 0.00–7.00% — for a sent row with no recorded rate. Every row builder in
    // the tree sets a numeric shareRate today, so it had no live caller; it
    // was a random number sitting on a receipt field, one missing mapping
    // away from being printed as "3.47% of what you paid" and multiplied into
    // a money amount beside it.
    //
    // Absent is a fact about this payment and null says it. The receipt
    // already draws nothing when the rate is null, which is the honest
    // rendering of a share nobody recorded.
    shareRate: t.shareRate ?? null,
    amount: recordedHeadline ? recordedHeadline.amount : t.amount,
    // The row's own, not the account's — same rule as the list.
    //
    // DEPRECATED as a rendering input. Amounts are now built by fmtMoney from
    // `currencyCode` below, which puts the unit AFTER the number; a bare
    // symbol cannot express that and cannot answer how many decimals the
    // currency has. Kept because it is part of receipt payloads already
    // stored on the server and on restored rows, so removing it would change
    // the shape of data this app did not write.
    currencySymbol: CURRENCY_SYMBOL[rowCurrency] || rowCurrency,
    currencyCode: rowCurrency,
    // ── What this transaction was exchanged at ───────────────────────────
    //
    // Replaces `convertedAmount`/`convertedCurrency`, which were computed
    // here by calling convert() and then rendered by nothing at all — dead
    // since the day they were written, which is the only reason the defect in
    // them never surfaced.
    //
    // The defect: convert() reads TODAY's rate. Reopening a cross-border
    // receipt in six months would have shown next year's rate against last
    // year's payment, presented as a record of what happened. What the
    // receipt needs is the rate this transaction actually settled at, and the
    // server records it — along with both sides' real figures, so nothing is
    // multiplied out here either.
    //
    // All four are null on a row that predates the fields or never crossed a
    // border; ReceiptModal draws the section only when both currencies are
    // known AND differ.
    senderAmount: recordedSenderAmount,
    senderSideCurrency: t.senderSideCurrency || null,
    receiverAmount: recordedReceiverAmount,
    receiverSideCurrency: t.receiverSideCurrency || null,
    // Converts 1 unit of the RECEIVER's currency into the SENDER's — the
    // direction the settlement engine and the cashback split are built
    // around. Carried in that direction and displayed in it; see the note in
    // ReceiptModal on why it is not inverted for readability.
    fxRate: recordedFigure(t.fxRate),
    // ── Both sides of the Creator Share, as recorded ─────────────────────
    //
    // The payee's side (what they gave, in their currency) and the payer's
    // (what they got, in theirs) — see mapServerTransaction. The rate is the
    // PAYMENT's recorded one, attached only when the payment's currencies are
    // exactly the share's, reversed (receiptShareRateFromPayment). On a share
    // receipt the payment is the source row the lookup found; not found, no
    // rate line, never one worked out from the two amounts.
    shareSenderAmount: recordedFigure(t.shareSenderAmount),
    shareSenderCurrency: t.shareSenderCurrency || null,
    shareReceiverAmount: recordedFigure(t.shareReceiverAmount),
    shareReceiverCurrency: t.shareReceiverCurrency || null,
    shareFxRate: t.kind === "share"
      ? (sourcePayment
        ? receiptShareRateFromPayment(
          t.shareSenderCurrency, t.shareReceiverCurrency,
          sourcePayment.row.senderSideCurrency, sourcePayment.row.receiverSideCurrency, sourcePayment.row.fxRate
        )
        : null)
      : receiptShareRateFromPayment(
        t.shareSenderCurrency, t.shareReceiverCurrency,
        t.senderSideCurrency, t.receiverSideCurrency, t.fxRate
      ),
    // 0242: the payer sees the method as the server recorded it — "My
    // Essentials", "My Essentials + GLOOBAL Bank", "GLOOBAL Bank", PayLater —
    // and the two parts when Essentials carried any. The person paid sees
    // only how it reached them, never how the payer funded it.
    //
    // On a Creator Share receipt the Payment tab describes the payment the
    // share came from, so its method is THAT payment's — it read "Creator
    // Share", the name of the share, under "Proof · Method" of a payment.
    method: t.kind === "share"
      ? (sourcePayment
        ? (sourcePayment.direction === "sent" && sourcePayment.row.payMethodLabel) || HISTORY_METHOD_META[sourcePayment.row.method]?.label || HISTORY_METHOD_META[t.method]?.label
        : HISTORY_METHOD_META[t.method]?.label)
      : (direction === "sent" && t.payMethodLabel) || HISTORY_METHOD_META[t.method]?.label,
    paySplit: t.kind === "share"
      ? (sourcePayment && sourcePayment.direction === "sent"
        ? gloobalPaySplit(sourcePayment.row.essentialsPart, sourcePayment.row.bankPart, sourcePayment.row.senderSideCurrency || sourcePayment.row.currency || rowCurrency)
        : null)
      : direction === "sent"
        ? gloobalPaySplit(t.essentialsPart, t.bankPart, rowCurrency)
        : null,
    // 0242: whether the person moved their Creator Share to the balance.
    shareMovedToBalance: Boolean(t.shareMovedToBalance),
    shareMovedAt: t.shareMovedAt || null,
    date: t.date,
    time: t.time || formatClockTime(/* @__PURE__ */ new Date()),
    status: t.status === "completed" || t.status === "received" ? "completed" : t.status,
    // The row's own reference, never a fresh one.
    //
    // This used to be `t.txnId || genTxnId()`, which minted a NEW 20-symbol
    // id every time a row without one was reopened — so the same transaction
    // showed a different id on every visit, and the id on screen matched no
    // persisted record anywhere. A receipt is a record of something that
    // happened; it cannot manufacture the reference for it. A row with no
    // reference now shows no reference, and ReceiptModal draws the id box
    // only `&&` there is one.
    txnId: t.txnId || "",
    // Present on rows saved from a real payment (see onSendComplete in
    // Send Money) and on every row restored from the server (see
    // mapServerTransaction, which now carries the counterparty's own Gloobal
    // ID and flag rather than dropping them).
    id: t.id,
    phone: t.phone,
    // The country the flag above belongs to, carried so nothing downstream
    // has to reverse-engineer a country from an emoji.
    counterpartyIso: t.counterpartyIso || (counterpartyCountry ? counterpartyCountry.iso : null),
    // What this row IS: a payment, or the Creator Share leg of one.
    //
    // Carried so the receipt can tell the two apart. A share leg must not be
    // offered a Creator Share tab of its own — see hasShareEvent in
    // ReceiptModal, and the note on shareRate in mapServerTransaction. It
    // was dropped here, so a reopened share receipt reached the modal with
    // no way to know what it was looking at.
    kind: t.kind === "share" ? "share" : "payment",
    // The Creator Share leg, so a reopened receipt still has its share tab.
    // Absent on rows that carried no share, which is the honest answer —
    // ReceiptModal shows the tab only when there is one.
    shareTxnId: t.shareTxnId || "",
    shareSourceTxnId: t.shareSourceTxnId || "",
    shareAmount: Number(t.shareAmount) || 0,
    // Carried through for the same reason the ids are: a receipt reopened
    // from history has to say the same thing about where the share went as
    // the one that was shown at payment time. Empty means the payment
    // predates shares being held, and the receipt names the balance.
    shareDestination: t.shareDestination || "",
    // The short handles the payment's and the share's receipt links are
    // addressed by, carried through so a receipt reopened from history shares
    // the same short URL the fresh one did. A row without them (a local-only
    // payment, or one restored from a server that had not minted them yet)
    // shares the long link, which still resolves.
    receiptCode: t.receiptCode || "",
    shareReceiptCode: t.shareReceiptCode || "",
    // ── The payment a Creator Share receipt describes on its Payment tab ──
    //
    // Real figures off the real row, all of them, and null when the row was
    // not found. Nothing here is derived from the share and its rate.
    //
    // The RATE is read from the payment too, not from the share row, and
    // that is not a style choice: mapServerTransaction deliberately zeroes
    // `shareRate` on a share leg — the leg IS the share and must not be able
    // to claim one — so the share row's own rate is 0 by design. The rate
    // that produced it lives on the payment, which is where this reads it.
    sourceAmount: sourcePayment ? Number(sourcePayment.row.amount) || 0 : null,
    sourceCurrencyCode: sourcePayment
      ? sourcePayment.row.currency || rowCurrency
      : null,
    sourceDirection: sourcePayment ? sourcePayment.direction : null,
    sourceShareRate: sourcePayment ? Number(sourcePayment.row.shareRate) || 0 : null,
    // The source payment's own recorded conversion, for the share receipt's
    // Payment tab. The share row's senderAmount/receiverAmount above are null
    // by design (a share leg is not a conversion of its payment), and the
    // Payment tab used to read them anyway — so the payment a share came from
    // always looked domestic on the share's receipt.
    sourceSenderAmount: sourcePayment ? recordedFigure(sourcePayment.row.senderAmount) : null,
    sourceSenderSideCurrency: sourcePayment ? sourcePayment.row.senderSideCurrency || null : null,
    sourceReceiverAmount: sourcePayment ? recordedFigure(sourcePayment.row.receiverAmount) : null,
    sourceReceiverSideCurrency: sourcePayment ? sourcePayment.row.receiverSideCurrency || null : null,
    sourceFxRate: sourcePayment ? recordedFigure(sourcePayment.row.fxRate) : null,
    sourceTxnId: sourcePayment && sourcePayment.row.txnId
      ? String(sourcePayment.row.txnId).replace(/\s/g, "")
      : "",
    sourceReceiptCode: sourcePayment ? sourcePayment.row.receiptCode || "" : ""
  };
}

