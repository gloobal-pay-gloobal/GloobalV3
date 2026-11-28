// frontend/features/creator/nameClaims.jsx
import { useState as useState115, useEffect as useEffect115 } from "react";
import { ShieldCheck as ClaimShield, Check as ClaimTick } from "lucide-react";

// ── "THIS NAME IS OURS" (28 Nov) ─────────────────────────────────────────
// A brand whose name somebody else holds asks GLOOBAL for it. The holder is
// told and answers once; a person at GLOOBAL decides, with a reason; the
// name moves and the other shop keeps everything else under the new name it
// picks. The rules are the server's (server/lib/nameClaims.js). Three views
// of one screen: "claim" (the form), "claims" (mine, either side), "desk"
// (GLOOBAL's reviewers).

var NAME_CLAIM_STATUS = {
  open: ["GLOOBAL is looking", "wait"],
  accepted: ["Going to the brand", "yes"],
  moved: ["Moved", "yes"],
  refused: ["Not moved", "no"],
  withdrawn: ["Withdrawn", "no"],
};
function nameClaimDate(at) {
  return at ? new Date(at).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "";
}

// Under a taken name: the way in for a brand.
function NameClaimLink({ handle, onOpen }) {
  return <button type="button" data-testid="name-claim-open" onClick={() => onOpen({ mode: "claim", handle })} className="v2-tap" style={{ marginTop: 10, width: "100%", display: "flex", alignItems: "center", gap: 10, border: `1px solid ${T.line}`, borderRadius: 14, padding: "11px 12px", background: T.surface, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}><ClaimShield size={18} color={T.accent} style={{ flexShrink: 0 }} /><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13, color: T.ink }}>Is this your brand's name?</b><span style={{ fontSize: 11.5, fontWeight: 600, color: T.inkSoft }}>Tell GLOOBAL, and it can come back to you.</span></span></button>;
}

function NameClaimChip({ status }) {
  const [label, tone] = NAME_CLAIM_STATUS[status] || [status, "wait"];
  const c = tone === "yes" ? [T.positiveSoft, T.positive] : tone === "no" ? [T.surfaceAlt, T.inkSoft] : [T.accentSoft, T.accent];
  return <span data-testid="name-claim-status" data-status={status} style={{ fontSize: 10.5, fontWeight: 900, borderRadius: 999, padding: "3px 9px", background: c[0], color: c[1], whiteSpace: "nowrap" }}>{label}</span>;
}

function NameClaimScreen({ start, onClose, onToast }) {
  const [view, setView] = useState115(start.mode === "desk" ? "desk" : start.mode === "claims" ? "claims" : "claim");
  const [list, setList] = useState115(null);
  const [noticeDays, setNoticeDays] = useState115(7);
  const [form, setForm] = useState115({ brand: "", proof: "", registration: "" });
  const [drafts, setDrafts] = useState115({});
  const [busy, setBusy] = useState115(false);
  const [error, setError] = useState115("");
  const [sent, setSent] = useState115(false);
  const handle = start.handle || "";
  const requestClose = useBackClose(true, onClose);

  const load = async () => {
    try {
      if (view === "desk") { const r = await GloobalApi.reviewNameClaims(); setList((r && r.claims) || []); }
      if (view === "claims") { const r = await GloobalApi.nameClaims(); setList((r && r.claims) || []); if (r && r.noticeDays) setNoticeDays(r.noticeDays); }
    } catch (e) { setError((e && e.message) || "Couldn't load that."); setList([]); }
  };
  useEffect115(() => { setList(null); setError(""); if (view !== "claim") load(); }, [view]);
  const run = async (fn, saidWhenDone) => { setBusy(true); setError(""); try { await fn(); if (saidWhenDone && onToast) onToast(saidWhenDone); } catch (e) { const why = (e && e.message) || "Couldn't do that just now."; setError(why); if (onToast) onToast(why); } finally { setBusy(false); } };
  const draft = (id, key) => (drafts[id] && drafts[id][key]) || "";
  const setDraft = (id, key, v) => setDrafts((d) => ({ ...d, [id]: { ...(d[id] || {}), [key]: v } }));

  const card = { borderRadius: 18, background: T.surface, boxShadow: T.shadowCard, padding: 14 };
  const label = { display: "block", fontSize: 12, fontWeight: 800, color: T.inkSoft, margin: "12px 2px 6px" };
  const field = { width: "100%", boxSizing: "border-box", border: `1px solid ${T.line}`, borderRadius: 14, padding: "12px 13px", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: T.ink, background: T.surface, outline: "none" };
  const primary = (off) => ({ border: "none", borderRadius: 14, padding: "13px 16px", fontFamily: "inherit", fontWeight: 900, fontSize: 14, cursor: off ? "default" : "pointer", background: T.gradButton, color: "#fff", opacity: off ? 0.5 : 1 });
  const quiet = { border: `1px solid ${T.line}`, borderRadius: 14, padding: "12px 16px", fontFamily: "inherit", fontWeight: 800, fontSize: 13.5, cursor: "pointer", background: T.surface, color: T.ink };
  const said = (who, text) => <div style={{ borderLeft: `3px solid ${T.line}`, paddingLeft: 10, marginTop: 8 }}><div style={{ fontSize: 10.5, fontWeight: 900, letterSpacing: 0.4, textTransform: "uppercase", color: T.inkFaint }}>{who}</div><div style={{ fontSize: 13, fontWeight: 600, color: T.ink, lineHeight: 1.45, marginTop: 2 }}>{text}</div></div>;
  const point = (text) => <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><ClaimTick size={15} color={T.positive} style={{ flexShrink: 0, marginTop: 2 }} /><span style={{ fontSize: 12.5, fontWeight: 600, color: T.inkSoft, lineHeight: 1.45 }}>{text}</span></div>;

  const canSend = form.brand.trim().length >= 2 && form.proof.trim().length >= 20;
  const send = () => run(async () => { await GloobalApi.claimName(handle, form); setSent(true); });

  let body = null;
  if (view === "claim") {
    body = sent ? <div data-testid="name-claim-sent" style={{ ...card, textAlign: "center", padding: "26px 18px" }}>
      <span style={{ width: 56, height: 56, borderRadius: "50%", background: T.positiveSoft, display: "inline-flex", alignItems: "center", justifyContent: "center" }}><ClaimTick size={26} color={T.positive} /></span>
      <div style={{ fontFamily: T.fontDisplay, fontSize: 19, fontWeight: 800, color: T.ink, marginTop: 12 }}>GLOOBAL has it</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: T.inkSoft, lineHeight: 1.5, marginTop: 6 }}>The shop holding <b style={{ color: T.ink }}>{handle}</b> has been told and can answer once. Then a person at GLOOBAL decides, and tells you why.</div>
      <button type="button" data-testid="name-claim-see-mine" onClick={() => setView("claims")} className="v2-tap" style={{ ...quiet, marginTop: 16 }}>See my claims</button>
    </div> : <>
      <div style={card}>
        <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: 0.5, textTransform: "uppercase", color: T.inkFaint }}>The name</div>
        <div data-testid="name-claim-handle" style={{ fontFamily: T.fontDisplay, fontSize: 22, fontWeight: 800, color: T.ink, marginTop: 2 }}>{handle}</div>
        <span style={label}>Whose name is it?</span>
        <input data-testid="name-claim-brand" aria-label="Brand or business" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value.slice(0, 80) })} placeholder="Your brand or business" style={field} />
        <span style={label}>How is it yours?</span>
        <textarea data-testid="name-claim-proof" aria-label="How the name is yours" value={form.proof} onChange={(e) => setForm({ ...form, proof: e.target.value.slice(0, 600) })} rows={4} placeholder="Since when you have used it, where it is registered, where people know it from." style={{ ...field, resize: "none", lineHeight: 1.45 }} />
        <span style={label}>Registration or trademark number <span style={{ fontWeight: 600, color: T.inkFaint }}>· if you have one</span></span>
        <input data-testid="name-claim-registration" aria-label="Registration or trademark number" value={form.registration} onChange={(e) => setForm({ ...form, registration: e.target.value.slice(0, 80) })} placeholder="Optional" style={field} />
      </div>
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 8 }}>
        {point("The shop holding the name is told, and can answer once.")}
        {point("A person at GLOOBAL decides, and writes the reason for both of you.")}
        {point("If it is yours, the name moves to your shop. The other shop picks a new name and keeps its items, reviews and money.")}
      </div>
      <button type="button" data-testid="name-claim-send" disabled={!canSend || busy} onClick={send} className="v2-tap" style={primary(!canSend || busy)}>{busy ? "Sending…" : "Send to GLOOBAL"}</button>
    </>;
  } else if (list === null) {
    body = <div style={{ ...card, fontSize: 13, color: T.inkSoft }}>Loading…</div>;
  } else if (!list.length) {
    body = <div data-testid="name-claims-empty" style={{ ...card, fontSize: 13, fontWeight: 600, color: T.inkSoft, lineHeight: 1.5 }}>{view === "desk" ? "No name claims are waiting." : "No claims. If a brand ever says a name of yours is theirs, it shows here, and you can answer."}</div>;
  } else if (view === "claims") {
    body = list.map((c) => <div key={c.id} data-testid="name-claim-row" data-role={c.role} style={card}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}><b style={{ flex: 1, minWidth: 0, fontSize: 16, color: T.ink, fontFamily: T.fontDisplay }}>{c.handle}</b><NameClaimChip status={c.status} /></div>
      <div style={{ fontSize: 12, fontWeight: 600, color: T.inkSoft, marginTop: 3 }}>{c.role === "holder" ? `${c.brand} says this name is theirs` : `You asked for it for ${c.brand}`} · {nameClaimDate(c.createdAt)}</div>
      {c.role === "holder" ? said(`${c.brand} says`, `${c.proof}${c.registration ? ` (Registration ${c.registration})` : ""}`) : null}
      {c.holderReply ? said(c.role === "holder" ? "You said" : `${c.holderName || "The holder"} said`, c.holderReply) : null}
      {c.reason ? said("GLOOBAL's reason", c.reason) : null}
      {c.canReply ? <>
        <span style={label}>Your side, once</span>
        <textarea data-testid="name-claim-reply" aria-label="Your side" value={draft(c.id, "reply")} onChange={(e) => setDraft(c.id, "reply", e.target.value.slice(0, 600))} rows={3} placeholder="Why the name is yours: how long you have traded under it, what your shop is." style={{ ...field, resize: "none", lineHeight: 1.45 }} />
        <button type="button" data-testid="name-claim-reply-send" disabled={busy || draft(c.id, "reply").trim().length < 5} onClick={() => run(async () => { await GloobalApi.replyNameClaim(c.id, draft(c.id, "reply")); await load(); }, "GLOOBAL has your side")} className="v2-tap" style={{ ...primary(busy || draft(c.id, "reply").trim().length < 5), marginTop: 10, width: "100%" }}>Tell GLOOBAL</button>
      </> : null}
      {c.mustPick ? <div data-testid="name-claim-pick" style={{ marginTop: 12, borderRadius: 14, padding: 12, background: T.accentSoft }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: T.ink }}>Pick your shop's new name</div>
        <div style={{ fontSize: 12, fontWeight: 600, color: T.inkSoft, lineHeight: 1.45, marginTop: 3 }}>{c.handle} moves when you pick, or on {nameClaimDate(c.moveAt)}. Your items, reviews and money stay with your shop.</div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <input data-testid="name-claim-next-first" aria-label="New name, first part" value={draft(c.id, "first")} onChange={(e) => setDraft(c.id, "first", e.target.value.slice(0, 30))} placeholder="name" style={{ ...field, flex: 1, minWidth: 0 }} />
          <input data-testid="name-claim-next-last" aria-label="New name, second part" value={draft(c.id, "last")} onChange={(e) => setDraft(c.id, "last", e.target.value.slice(0, 30))} placeholder="optional" style={{ ...field, flex: 1, minWidth: 0 }} />
        </div>
        <button type="button" data-testid="name-claim-next-send" disabled={busy || draft(c.id, "first").trim().length < 2} onClick={() => run(async () => { await GloobalApi.nextNameAfterClaim(c.id, { first: draft(c.id, "first").trim(), last: draft(c.id, "last").trim() }); await load(); }, "Your shop has its new name")} className="v2-tap" style={{ ...primary(busy || draft(c.id, "first").trim().length < 2), marginTop: 10, width: "100%" }}>Take this name</button>
      </div> : null}
      {c.status === "accepted" && c.role === "claimant" ? <div style={{ fontSize: 12, fontWeight: 700, color: T.positive, marginTop: 10 }}>The name moves when its holder picks a new one, or on {nameClaimDate(c.moveAt)}.</div> : null}
      {c.status === "moved" ? <div data-testid="name-claim-moved" style={{ fontSize: 12, fontWeight: 700, color: T.inkSoft, marginTop: 10 }}>{c.role === "holder" ? (c.holderNewHandle ? `Your shop is now ${c.holderNewHandle}.` : "Your shop has no name until you pick one.") : `${c.handle} is yours since ${nameClaimDate(c.movedAt)}.`}</div> : null}
      {c.status === "open" && c.role === "claimant" ? <button type="button" data-testid="name-claim-withdraw" disabled={busy} onClick={() => run(async () => { await GloobalApi.withdrawNameClaim(c.id); await load(); }, "Withdrawn")} className="v2-tap" style={{ ...quiet, marginTop: 12 }}>Withdraw</button> : null}
    </div>);
  } else {
    body = list.map((c) => <div key={c.id} data-testid="name-claim-desk-row" style={card}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}><b style={{ flex: 1, minWidth: 0, fontSize: 17, color: T.ink, fontFamily: T.fontDisplay }}>{c.handle}</b><NameClaimChip status={c.status} /></div>
      {said(`${c.brand} says`, `${c.proof}${c.registration ? ` (Registration ${c.registration})` : ""}`)}
      {said(`${c.holderName || "The holder"} says`, c.holderReply || "No answer yet.")}
      <div data-testid="name-claim-facts" style={{ marginTop: 10, borderRadius: 12, padding: "9px 11px", background: T.surfaceAlt || T.accentSoft, fontSize: 12, fontWeight: 700, color: T.inkSoft, lineHeight: 1.6 }}>
        <div>Held since {nameClaimDate(c.heldSince) || "unknown"}{c.holderShopSince ? ` · shop opened ${nameClaimDate(c.holderShopSince)}` : ""}</div>
        <div>{c.holderPaid > 0 ? `The holder paid ${Number(c.holderPaid).toLocaleString()} ${c.holderPaidCurrency} for it` : "The holder picked it; nothing was paid"}</div>
        <div>{c.history && c.history.length ? `Changed hands ${c.history.length}× · last ${nameClaimDate(c.history[0].at)}${c.history[0].kind === "returned" ? " (returned to a brand)" : ""}` : "Never changed hands"}</div>
        <div>Asked on {nameClaimDate(c.createdAt)}</div>
      </div>
      {c.status === "open" ? <>
        <span style={label}>The reason · both sides read it, and it goes into the name's history</span>
        <textarea data-testid="name-claim-reason" aria-label="The reason" value={draft(c.id, "reason")} onChange={(e) => setDraft(c.id, "reason", e.target.value.slice(0, 300))} rows={2} placeholder="Why the name moves, or why it stays." style={{ ...field, resize: "none", lineHeight: 1.45 }} />
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button type="button" data-testid="name-claim-refuse" disabled={busy || draft(c.id, "reason").trim().length < 10} onClick={() => run(async () => { await GloobalApi.decideNameClaim(c.id, { accept: false, reason: draft(c.id, "reason") }); await load(); }, "The name stays")} className="v2-tap" style={{ ...quiet, flex: 1, opacity: busy || draft(c.id, "reason").trim().length < 10 ? 0.5 : 1 }}>Leave it</button>
          <button type="button" data-testid="name-claim-accept" disabled={busy || draft(c.id, "reason").trim().length < 10} onClick={() => run(async () => { await GloobalApi.decideNameClaim(c.id, { accept: true, reason: draft(c.id, "reason") }); await load(); }, "The holder has been given notice")} className="v2-tap" style={{ ...primary(busy || draft(c.id, "reason").trim().length < 10), flex: 1.4 }}>Give it to {c.brand}</button>
        </div>
      </> : <>{said("GLOOBAL's reason", c.reason)}<div style={{ fontSize: 12, fontWeight: 700, color: T.positive, marginTop: 10 }}>Moves when the holder picks a new name, or on {nameClaimDate(c.moveAt)}.</div></>}
    </div>);
  }

  return <div data-testid="name-claims" data-view={view} style={{ position: "fixed", inset: 0, zIndex: 445, background: T.bg, display: "flex", flexDirection: "column" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0, padding: "calc(16px + env(safe-area-inset-top, 0px)) 18px 10px" }}><NavBackButton onClick={requestClose} /><span style={{ flex: 1, minWidth: 0, fontSize: 17, fontWeight: 800, color: T.ink, fontFamily: T.fontDisplay }}>{view === "claim" ? "This name is ours" : "Name claims"}</span></div>
    {error ? <div role="alert" data-testid="name-claim-error" style={{ flexShrink: 0, margin: "0 18px 8px", borderRadius: 12, padding: "10px 12px", background: "rgba(220,38,38,0.08)", color: T.negative, fontSize: 12.5, fontWeight: 700 }}>{error}</div> : null}
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "4px 18px calc(28px + env(safe-area-inset-bottom, 0px))" }}><div style={{ maxWidth: 480, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
      {view !== "claim" && view !== "desk" ? <div style={{ fontSize: 12.5, fontWeight: 600, color: T.inkSoft, lineHeight: 1.5 }}>A name that belongs to a known brand can go back to it. A person at GLOOBAL decides, and always says why. An accepted claim gives {noticeDays} days to pick a new name.</div> : null}
      {body}
    </div></div>
  </div>;
}
