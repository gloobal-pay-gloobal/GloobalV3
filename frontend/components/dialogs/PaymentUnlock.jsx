// src/components/dialogs/PaymentUnlock.jsx
import { useState as useState39, useEffect as useEffect32, useRef as useRef23 } from "react";
import { Check as CheckUnlock, Heart as HeartUnlock, Star as StarUnlock, ThumbsUp as ThumbsUnlock, Coffee as CoffeeUnlock, Sprout as SproutUnlock } from "lucide-react";
// ── Reveal my share: the one Hooman question, then the share (24 Dec 2026) ──
//
// Opened from the RECEIPT, by the button under it, and only on a payment that
// really carried a Creator Share. The receipt lands first and is complete on
// its own; this is offered beside it.
//
// Reworked from the founder's brief: the Hooman Score screen asks nothing any
// more — "no one is going to give answers separately" — so this question IS
// how the score is built, and it is always a Hooman question (no sums, no
// quiz). Which one is the server's choice (GET /api/hooman/next): it fits what
// the payment was for when the receipt says (food → Self · Food), never more
// than three a day, a topic not again within a week, Finance monthly, and
// never "how are you feeling" in the second after paying. When none is due,
// "Reveal my share" opens straight on the share.
//
// Two faces, turned over once: the question (five faces, one tap), then the
// share. The scratch coupon that used to sit between them is gone: the share
// is settled when the payment is, so scratching for it was a game played
// over money that was already decided.
//
// What the answer does and does not do. It counts toward that one part of the
// person's own Hooman Score (when they have agreed to save it), one answer per
// payment. It NEVER changes the share — the same number whatever is tapped,
// or if "Skip" is. The screen says so, under the faces.

// The card's two heads, the receipt's own: violet while the share is still a
// question, green once it is money.
var PAYMENT_UNLOCK_HEAD_OUT = `linear-gradient(135deg,#312E81 0%,#4F46E5 55%,${T.accent} 100%)`;
var PAYMENT_UNLOCK_HEAD_IN = "linear-gradient(135deg,#064E3B 0%,#047857 55%,#0FA372 100%)";

// ── THE FIGURE, AT TWO SIZES ────────────────────────────────────────────
//
// The founder read the old pair — 32 behind the foil, 38 once the card
// turned — as shouting, and at 38 the "│ GEU" beside it was set nearly as
// large as the money.
//
// Named rather than written twice because the relationship matters more
// than either number: the coupon's figure must stay SMALLER than the one
// it becomes. Shrink only the head and the money appears to shrink as the
// card turns, which is the one thing a reward screen must never look like.
var PAYMENT_UNLOCK_FIGURE_COUPON = 26;
var PAYMENT_UNLOCK_FIGURE_HEAD = 30;

// The line over the share, which used to be the single word "Nice one" on
// every reveal a person ever saw.
//
// Every line here says the same thing the old one did — something came back
// — and NONE of them states or implies a figure. The amount and the rate are
// two lines above, from the server's own record; a headline that said "a lot"
// or "a good one" would be this screen deciding how much twelve rupees is.
// That is the whole constraint on anything added to this list.
var PAYMENT_UNLOCK_HEADLINES = [
  "Nice one",
  "That came back",
  "Some of it returned",
  "Back to you",
  "There it is",
  "Yours again",
  "A little came home",
  "Look at that",
  "Worth the tap",
  "Small, and yours",
  "That one paid you"
];
// A shuffle bag, not a random pick. Random repeats — roughly one reveal in
// twelve would show the line the person just saw, which reads as a bug in a
// screen whose whole job is to feel like a small event. The bag hands out
// every line once before any of them comes round again.
var paymentUnlockHeadlineBag = [];
var paymentUnlockLastHeadline = null;

function paymentUnlockNextHeadline(random = Math.random) {
  if (!paymentUnlockHeadlineBag.length) {
    paymentUnlockHeadlineBag = PAYMENT_UNLOCK_HEADLINES.slice();
    for (let i = paymentUnlockHeadlineBag.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const swap = paymentUnlockHeadlineBag[i];
      paymentUnlockHeadlineBag[i] = paymentUnlockHeadlineBag[j];
      paymentUnlockHeadlineBag[j] = swap;
    }
    // A refilled bag can still hand out the line the last bag ended on. Move
    // it to the far end rather than reshuffling, which could do it again.
    if (paymentUnlockHeadlineBag[paymentUnlockHeadlineBag.length - 1] === paymentUnlockLastHeadline && paymentUnlockHeadlineBag.length > 1) {
      paymentUnlockHeadlineBag.unshift(paymentUnlockHeadlineBag.pop());
    }
  }
  paymentUnlockLastHeadline = paymentUnlockHeadlineBag.pop();
  return paymentUnlockLastHeadline;
}
// The four ways to say thanks, and what the server calls them.
var PAYMENT_UNLOCK_THANKS = [["heart", HeartUnlock, "#E11D48", "Heart"], ["star", StarUnlock, "#F59E0B", "Star"], ["thumbs", ThumbsUnlock, "#0E7C86", "Thumbs up"], ["coffee", CoffeeUnlock, "#8B5E34", "Coffee"]];

// The card turns once, edge-on, from the question to the share.
var PAYMENT_UNLOCK_TURN_MS = 240;
// How long "Counted in Self" stays before the card turns: long enough to read.
var PAYMENT_UNLOCK_SAVED_MS = 900;
// The five faces, lowest first; the server stores 1..5 (same as the score).
var PAYMENT_UNLOCK_FACES = [
  { value: "1", emoji: "\u{1F61E}", label: "Not at all" },
  { value: "2", emoji: "\u{1F641}", label: "A little" },
  { value: "3", emoji: "\u{1F610}", label: "Somewhat" },
  { value: "4", emoji: "\u{1F642}", label: "Mostly" },
  { value: "5", emoji: "\u{1F604}", label: "Very much" }
];

// The server's pick ({ pillar, item, why }) as something to show: the part,
// the topic and today's wording of its question (the same rotation the old
// check-in used, so a topic doesn't read the same way every time).
function paymentUnlockQuestionFrom(picked, today) {
  if (!picked || typeof GH_CATEGORIES === "undefined") return null;
  const cat = GH_CATEGORIES.find((c) => c.key === picked.pillar);
  const item = cat && cat.items.find((it) => it.key === picked.item);
  if (!cat || !item) return null;
  const list = Array.isArray(item.faces) && item.faces.length ? item.faces : item.questions || [item.label];
  const seed = typeof ghDailySeed === "function" ? ghDailySeed(`${today}.${cat.key}.${item.key}.face`) : 0;
  return { cat, item, text: list[seed % list.length], why: picked.why };
}

function paymentUnlockPartColor(key) {
  return (typeof GH_DEFAULT_COLORS !== "undefined" && GH_DEFAULT_COLORS[key]) || T.accent;
}

function PaymentUnlock({ receipt, onClose, onViewShareReceipt, onToast }) {
  // The share figure here can be denominated in the counterparty's currency
  // on a cross-border payment, so this goes through geuLensOwnMoney rather
  // than geuLensMoney: only the reader's own money is renamed.
  const lens = useGeuLens();
  const viewerCurrency = geuLensOwnCurrency();
  const signedIn = typeof gloobalAuthToken === "function" && !!gloobalAuthToken();
  const transactionId = receipt && receipt.txnId;
  const today = typeof ghTodayKey === "function" ? ghTodayKey() : new Date().toISOString().slice(0, 10);
  // undefined while asking the server; then the question, or null (none due:
  // the card opens on the share).
  const [question, setQuestion] = useState39(undefined);
  const [consented, setConsented] = useState39(false);
  const [picked, setPicked] = useState39(null); // the face tapped ("1".."5")
  const [saved, setSaved] = useState39(false);
  const [saving, setSaving] = useState39(false);
  // "question" | "share"
  const [face, setFace] = useState39("question");
  const [headline] = useState39(() => paymentUnlockNextHeadline());
  const [turning, setTurning] = useState39(false);
  const [keep, setKeep] = useState39("grow"); // "grow" | "adding" | "added"
  const [thanked, setThanked] = useState39(null);
  const timers = useRef23([]);
  const after = (ms, fn) => {
    const id = setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  };
  useEffect32(() => () => timers.current.forEach(clearTimeout), []);

  // The share. The server settled it with the payment; this only reads it.
  const recorded = Number(receipt && receipt.shareAmount);
  const share = Number.isFinite(recorded) && recorded > 0
    ? recorded
    : (Number(receipt && receipt.amount) || 0) * ((Number(receipt && receipt.shareRate) || 0) / 100);
  const shareCurrency = receipt && receipt.currencyCode;
  const shareRate = Math.max(0, Number(receipt && receipt.shareRate) || 0);
  const payeeName = (receipt && receipt.name) || "them";

  // Full-screen, so the app map's edge tab steps aside while this is up.
  useEffect32(() => {
    if (typeof window === "undefined") return void 0;
    const fire = (active) => window.dispatchEvent(new CustomEvent("gloobal:blockingOverlay", { detail: { active } }));
    fire(true);
    return () => fire(false);
  }, []);

  // Ask the server which question (if any) goes behind this receipt. Signed
  // out, or no answer in 2.5 s, means no question: straight to the share.
  useEffect32(() => {
    let cancelled = false;
    let settled = false;
    const settle = (q) => {
      if (cancelled || settled) return;
      settled = true;
      setQuestion(q);
      if (!q) setFace("share");
    };
    if (!signedIn || !transactionId) {
      settle(null);
      return () => { cancelled = true; };
    }
    const giveUp = setTimeout(() => settle(null), 2500);
    (async () => {
      try {
        const [score, next] = await Promise.all([
          GloobalApi.getHoomanScore().catch(() => ({ consented: false })),
          GloobalApi.getHoomanNext((receipt && receipt.hoomanHint) || "", today)
        ]);
        if (cancelled) return;
        setConsented(Boolean(score && score.consented));
        clearTimeout(giveUp);
        settle(paymentUnlockQuestionFrom(next, today));
      } catch {
        clearTimeout(giveUp);
        settle(null);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(giveUp);
    };
  }, []);

  const turnTo = (next) => {
    setTurning(true);
    after(PAYMENT_UNLOCK_TURN_MS, () => {
      setFace(next);
      setTurning(false);
    });
  };

  // The coin shower, once, when the share face actually arrives.
  const soundPlayed = useRef23(false);
  useEffect32(() => {
    if (face !== "share" || soundPlayed.current) return;
    soundPlayed.current = true;
    if (typeof playCoinShower === "function") playCoinShower();
  }, [face]);

  const payload = (value) => ({ source: "payment", transactionId, day: today, pillar: question.cat.key, item: question.item.key, kind: "scale", value });
  const save = async (value) => {
    setSaving(true);
    try {
      await GloobalApi.saveHoomanAnswer(payload(value));
      setSaved(true);
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  };

  const answer = async (value) => {
    if (picked !== null || !question) return;
    setPicked(value);
    if (typeof warmRewardSound === "function") warmRewardSound();
    // Saved by the tap itself (25 Dec 2026, the founder: "make it auto
    // save"). The card says so before anyone taps, and the Hooman Score
    // screen deletes every answer in one tap. The first tap also records
    // the agreement the server keeps, so nothing is asked a second time.
    if (!consented) {
      try { await GloobalApi.setHoomanConsent(); setConsented(true); } catch { /* the save below says if it failed */ }
    }
    const ok = await save(value);
    if (!ok) onToast?.("Couldn't save that answer just now");
    after(PAYMENT_UNLOCK_SAVED_MS, () => turnTo("share"));
  };

  const shareParts = share > 0 ? geuLensBarParts(share, shareCurrency, lens, viewerCurrency) : null;
  const shareFigure = (size) => <span style={{ fontVariantNumeric: "tabular-nums" }}><GeuLead parts={shareParts} px={size} sign="+" />{shareParts.trail ? <span
    style={geuLensTrailStyle(size, { letterSpacing: 0 })}
  >{` ${shareParts.trail}`}</span> : null}</span>;

  const partColor = question ? paymentUnlockPartColor(question.cat.key) : T.accent;
  const PartIcon = question && question.item.icon;
  const hint = receipt && receipt.hoomanHint;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Your Creator Share"
      data-testid="payment-unlock"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 540,
        background: "rgba(23,16,54,0.55)",
        backdropFilter: "blur(2px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "calc(16px + env(safe-area-inset-top, 0px)) 16px calc(16px + env(safe-area-inset-bottom, 0px))",
        perspective: 1200
      }}
    >
      <style>{`
        @keyframes unlock-in { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: reduce) { [data-unlock-card] { transition: none !important; animation: none !important; } }
      `}</style>
      <GoldenRainField active={face === "share"} />
      <div style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: 10, position: "relative" }}>
        <div
          data-unlock-card
          data-testid={`unlock-face-${face}`}
          style={{
            background: T.surface,
            borderRadius: T.radiusXl,
            overflow: "hidden",
            boxShadow: T.shadowFloat,
            transformStyle: "preserve-3d",
            transform: turning ? "rotateY(90deg)" : "rotateY(0deg)",
            transition: `transform ${PAYMENT_UNLOCK_TURN_MS}ms ${turning ? "ease-in" : "ease-out"}`,
            animation: "unlock-in 0.28s cubic-bezier(.32,.72,0,1)"
          }}
        >
          {face === "question" ? (
            question === undefined ? (
              <div data-testid="unlock-loading" style={{ minHeight: 200, display: "flex", alignItems: "center", justifyContent: "center", color: T.inkFaint, fontSize: 13, fontWeight: 700 }}>Just a moment…</div>
            ) : (
            <>
              <div style={{ padding: "18px 18px 20px", color: "#fff", background: `linear-gradient(150deg, ${partColor} 0%, ${partColor}cc 100%)`, textAlign: "center", position: "relative" }}>
                <div aria-hidden="true" style={{ width: 44, height: 44, margin: "0 auto", borderRadius: "50%", background: "rgba(255,255,255,0.22)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.35)" }}>{PartIcon ? <PartIcon size={22} color="#fff" /> : null}</div>
                <div data-testid="unlock-part" style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.6, marginTop: 9, opacity: 0.92, textTransform: "uppercase" }}>{`${question.cat.label} \xB7 ${question.item.label}`}</div>
                <div data-testid="unlock-question-text" style={{ fontFamily: T.fontDisplay, fontSize: 19, fontWeight: 800, marginTop: 6, lineHeight: 1.28 }}>{question.text}</div>
                {question.why === "fits" && hint ? <div data-testid="unlock-why" style={{ fontSize: 11.5, fontWeight: 700, marginTop: 7, opacity: 0.85 }}>{`Asked because this payment was for ${hint}`}</div> : null}
              </div>
              <div data-testid="unlock-question" style={{ padding: "16px 14px 4px", display: "flex", flexDirection: "column", gap: 12 }}>
                <div role="radiogroup" aria-label="Your answer" style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
                  {PAYMENT_UNLOCK_FACES.map((f) => {
                    const chosen = picked === f.value;
                    return <button
                      key={f.value}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      aria-label={f.label}
                      data-testid={`unlock-face-${f.value}`}
                      onClick={() => answer(f.value)}
                      aria-disabled={picked !== null}
                      className="v2-tap"
                      style={{
                        display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "12px 2px 9px",
                        borderRadius: 18, border: "none",
                        background: chosen ? `${partColor}18` : T.surface,
                        boxShadow: chosen ? `0 0 0 2.5px ${partColor}` : `0 0 0 1px ${T.line}`,
                        opacity: picked !== null && !chosen ? 0.35 : 1,
                        transform: chosen ? "translateY(-3px) scale(1.06)" : "none", transition: "transform 0.18s ease, opacity 0.25s ease, box-shadow 0.18s ease",
                        cursor: picked === null ? "pointer" : "default", fontFamily: "inherit"
                      }}
                    ><span aria-hidden="true" style={{ fontSize: 32, lineHeight: 1 }}>{f.emoji}</span><span style={{ fontSize: 10, fontWeight: 800, color: chosen ? partColor : T.inkSoft, lineHeight: 1.15, textAlign: "center" }}>{f.label}</span></button>;
                  })}
                </div>
                <div role="status" data-testid="unlock-question-status" style={{ minHeight: 34, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
                  {saved ? (
                    <span data-testid="unlock-saved" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 13px", borderRadius: 999, background: T.positiveSoft, color: "#0B7A57", fontSize: 12.5, fontWeight: 800, animation: "unlock-in 0.22s ease" }}><CheckUnlock size={14} strokeWidth={3} aria-hidden="true" />{`Saved to ${question.cat.label} \xB7 ${question.item.label}`}</span>
                  ) : picked !== null ? (
                    <span style={{ fontSize: 12, fontWeight: 700, color: T.inkFaint }}>Saving…</span>
                  ) : (
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: T.inkFaint, lineHeight: 1.45 }}>Your tap saves to your Hooman Score. Your share stays the same, whatever you pick.</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                data-testid="unlock-skip"
                onClick={() => { if (picked !== null) return; if (typeof warmRewardSound === "function") warmRewardSound(); turnTo("share"); }}
                disabled={picked !== null}
                style={{ width: "100%", border: "none", borderTop: `1px solid ${T.line}`, background: "transparent", color: T.inkSoft, fontSize: 13, fontWeight: 800, padding: "14px 0", cursor: picked === null ? "pointer" : "default", opacity: picked === null ? 1 : 0.35 }}
              >
                Skip this one
              </button>
            </>
            )
          ) : (
            <>
              <div style={{ padding: "18px 16px 18px", color: "#fff", background: PAYMENT_UNLOCK_HEAD_IN, textAlign: "center" }}>
                <div data-testid="unlock-headline" style={{ fontSize: 13, fontWeight: 800, opacity: 0.95 }}>{headline}</div>
                <div data-testid="unlock-earned" style={{ fontFamily: T.fontDisplay, fontSize: PAYMENT_UNLOCK_FIGURE_HEAD, fontWeight: 800, letterSpacing: -1.4, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>
                  {shareParts ? shareFigure(PAYMENT_UNLOCK_FIGURE_HEAD) : "Nothing this time"}
                </div>
                <div style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.92, marginTop: 4 }}>
                  {`Creator Share from ${payeeName} \xB7 `}<span data-testid="unlock-rate">{`${shareRate.toFixed(2)}% of what you paid`}</span>
                </div>
              </div>
              {saved && question ? (
                <div data-testid="unlock-point" style={{ margin: "12px 16px 0", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "8px 12px", borderRadius: 12, background: `${partColor}14`, color: partColor, fontSize: 12, fontWeight: 800 }}>
                  <CheckUnlock size={13} strokeWidth={3} aria-hidden="true" />{`Counted in your Hooman Score \xB7 ${question.cat.label}`}
                </div>
              ) : null}
              <div style={{ padding: "12px 18px 0", display: "flex", alignItems: "flex-start", gap: 10, textAlign: "left" }}>
                <span aria-hidden="true" style={{ width: 34, height: 34, flexShrink: 0, borderRadius: 11, background: T.positiveSoft, display: "flex", alignItems: "center", justifyContent: "center" }}><SproutUnlock size={17} color="#0B7A57" strokeWidth={2.4} /></span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  {/* WHERE IT IS LEADS, AND IT IS NOT THE BALANCE: planted in
                      My Assets, earning there until claimed. Why it exists
                      follows, smaller. */}
                  <span style={{ display: "block", fontSize: 13.5, fontWeight: 800, color: T.ink }}>Planted in My Assets</span>
                  <span data-testid="unlock-grows" style={{ display: "block", fontSize: 12, fontWeight: 600, color: T.inkSoft, marginTop: 2, lineHeight: 1.4 }}>{"Grows each day PayLater is used, until you claim it."}</span>
                  <span style={{ display: "block", fontSize: 11.5, color: T.inkFaint, marginTop: 2 }}>{`${payeeName} shares part of every payment back.`}</span>
                </span>
              </div>
              {shareParts ? (
                <div style={{ padding: "14px 16px 0", display: "flex", flexDirection: "column", gap: 12 }}>
                  <div role="radiogroup" aria-label="What to do with it" data-testid="unlock-keep" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, padding: 4, borderRadius: 16, background: T.surfaceAlt }}>
                    {[["grow", "Keep it growing"], ["add", keep === "added" ? "Added ✓" : keep === "adding" ? "Adding…" : "Add to balance"]].map(([k, label]) => {
                      const on = k === "grow" ? keep === "grow" : keep !== "grow";
                      return <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        data-testid={`unlock-keep-${k}`}
                        disabled={keep === "adding" || keep === "added"}
                        onClick={async () => {
                          if (k === "grow" || keep !== "grow") return;
                          const me = typeof gloobalCurrentSymbolId === "function" ? gloobalCurrentSymbolId() : null;
                          if (!me || !transactionId) { onToast?.("Sign in to move it to your balance"); return; }
                          setKeep("adding");
                          try {
                            const out = await GloobalApi.claimPaymentShare(me, transactionId);
                            setKeep("added");
                            onToast?.(out.claimed > 0 ? `${geuLensBarMoney(out.claimed, out.currency || shareCurrency, lens, viewerCurrency)} added to your balance` : "Nothing to add yet");
                            if (typeof window !== "undefined") window.dispatchEvent(new Event("gloobal:balanceChanged"));
                          } catch (error) {
                            setKeep("grow");
                            onToast?.((error && error.message) || "Couldn't add it just now");
                          }
                        }}
                        style={{ minHeight: 40, borderRadius: 12, border: "none", fontSize: 13, fontWeight: 800, cursor: "pointer", background: on ? T.surface : "transparent", color: on ? "#0B7A57" : T.inkSoft, boxShadow: on ? "0 1px 4px rgba(20,20,40,0.12)" : "none", transition: "background 0.15s ease" }}
                      >{label}</button>;
                    })}
                  </div>
                  {transactionId && signedIn ? (
                    <div data-testid="unlock-thanks" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "10px 2px 0", borderTop: `1px solid ${T.line}` }}>
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: T.ink }}>{thanked ? `Thanks sent to ${payeeName}` : `Say thanks to ${payeeName}`}</span>
                      <span style={{ display: "flex", gap: 6 }}>
                        {PAYMENT_UNLOCK_THANKS.map(([kind, Icon, colour, label]) => <button
                          key={kind}
                          type="button"
                          aria-label={label}
                          aria-pressed={thanked === kind}
                          data-testid={`unlock-thanks-${kind}`}
                          onClick={async () => {
                            const before = thanked;
                            setThanked(kind);
                            try { await GloobalApi.sendPaymentThanks(transactionId, kind); } catch (error) { setThanked(before); onToast?.("Couldn't send that just now"); }
                          }}
                          style={{ width: 36, height: 36, borderRadius: "50%", border: "none", cursor: "pointer", display: "grid", placeItems: "center", background: thanked === kind ? `${colour}22` : T.surfaceAlt, boxShadow: thanked === kind ? `0 0 0 2px ${colour}` : "none" }}
                        ><Icon size={17} color={colour} strokeWidth={2.3} fill={thanked === kind ? colour : "none"} /></button>)}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div style={{ padding: "12px 16px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
                <button
                  type="button"
                  onClick={onClose}
                  data-testid="unlock-done"
                  style={{ minHeight: 50, borderRadius: 16, border: "none", background: `linear-gradient(135deg,#047857 0%,${T.positive} 100%)`, color: "#fff", fontSize: 14.5, fontWeight: 800, cursor: "pointer" }}
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={onViewShareReceipt}
                  data-testid="unlock-view-share-receipt"
                  style={{ border: "none", background: "transparent", color: T.accent, fontSize: 12.5, fontWeight: 800, padding: "8px 0", cursor: "pointer" }}
                >
                  View Creator Share receipt
                </button>
              </div>
            </>
          )}
        </div>
        {face !== "share" ? (
          <button
            type="button"
            onClick={onClose}
            style={{ border: "none", background: "none", color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontWeight: 800, cursor: "pointer", padding: 6 }}
          >
            Close
          </button>
        ) : null}
      </div>
    </div>
  );
}
