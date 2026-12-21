// src/features/needs/needs.jsx
//
// GLOOBAL बाज़ार · NEEDED NEARBY: the demand side of the market.
//
// Shops and Used show what is on offer. This shows what people near you
// are asking for and cannot find — one line each, with how many people
// want it — so somebody deciding what to sell, cook, repair or teach can
// see it and build for it. One tap adds you to somebody else's ask
// ("I need this too"); "I can supply" tells everybody who asked.
//
// Words only: nothing here moves or holds money, and GLOOBAL keeps 0%.
// The server is server/lib/needs.js. Opened from the Used / List / Map row
// of BazaarSection, so it is the same in GLOOBAL and in Helloo; the small
// pieces (top bar, chips, buttons, sheet) are Used's own, so the two sides
// of the market look like one place.
import { useState as useStateNd, useEffect as useEffectNd, useRef as useRefNd, useCallback as useCallbackNd } from "react";
import {
  MapPin as NdPin, Users as NdPeople, Plus as NdPlus, Search as NdSearch, X as NdX, HandHeart as NdHand, PackageCheck as NdFound,
  Store as NdShop, MessageCircle as NdChat, Trash2 as NdTrash, Flag as NdFlag, Repeat as NdOften, Megaphone as NdAsk, RefreshCw as NdAgain
} from "lucide-react";

var NEED_CATEGORIES = [["food", "🥘", "Food"], ["daily", "🛒", "Daily needs"], ["repair", "🔧", "Repair"], ["home", "🏠", "Home help"], ["health", "💊", "Health"], ["learning", "📚", "Learning"], ["transport", "🚚", "Transport"], ["other", "✨", "Other"]];
var NEED_OFTEN = [["once", "Once"], ["weekly", "Every week"], ["daily", "Every day"]];
// Nearby means nearby (30 Nov): never further than 5 km from where you
// are standing, and always from your own place — there is no "anywhere".
var NEED_RADII = [1, 2, 5];
var NEED_MAX_KM = 5;
var needEmoji = (k) => (NEED_CATEGORIES.find((c) => c[0] === k) || NEED_CATEGORIES[NEED_CATEGORIES.length - 1])[1];
var needOftenText = (k) => (NEED_OFTEN.find((c) => c[0] === k) || NEED_OFTEN[0])[1];
var needPeopleText = (n) => (n === 1 ? "1 person needs this" : `${n} people need this`);
var needsApi = {
  list: (o) => gloobalApiClient.get(`/api/needs?cat=${encodeURIComponent(o.cat || "")}&q=${encodeURIComponent(o.q || "")}${o.here ? `&km=${o.km || NEED_MAX_KM}` : ""}${o.here ? `&lat=${o.here.lat}&lng=${o.here.lng}` : ""}`),
  mine: () => gloobalApiClient.get("/api/needs/mine"),
  ask: (body) => gloobalApiClient.post("/api/needs", body),
  too: (id) => gloobalApiClient.post(`/api/needs/${id}/too`, {}),
  supply: (id, note) => gloobalApiClient.post(`/api/needs/${id}/supply`, { note }),
  close: (id, how) => gloobalApiClient.post(`/api/needs/${id}/close`, { how }),
  again: (id) => gloobalApiClient.post(`/api/needs/${id}/again`, {}),
  report: (id) => gloobalApiClient.post(`/api/needs/${id}/report`, {})
};

// How many want it: the figure this whole screen is for, so it is the
// biggest thing on the row.
function NeedCount({ n, mine }) {
  return <span data-testid="need-count" aria-label={needPeopleText(n)} style={{ width: 58, flexShrink: 0, alignSelf: "stretch", borderRadius: 16, background: mine ? T.accentSoft : T.positiveSoft, color: mine ? T.accent : T.positive, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1 }}><span style={{ fontSize: 22, fontWeight: 900, fontFamily: T.fontDisplay, lineHeight: 1 }}>{n}</span><span style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10.5, fontWeight: 800 }}><NdPeople size={11} />need</span></span>;
}
function NeedFacts({ need }) {
  const bits = [need.area, need.km !== null && need.km !== undefined ? `${need.km} km` : "", usedAgo(need.at)].filter(Boolean).join(" · ");
  return <>
    <span style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 5 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 999, background: T.surfaceAlt, color: T.inkSoft, fontSize: 11.5, fontWeight: 800 }}><NdOften size={11} />{needOftenText(need.often)}</span>
      {need.price ? <span style={{ fontSize: 12, fontWeight: 800, color: T.ink }}>would pay <UsedMoney amount={need.price} currency={need.currency} /></span> : null}
    </span>
    <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, color: T.inkSoft, marginTop: 5, minWidth: 0 }}><NdPin size={12} color={T.inkSoft} style={{ flexShrink: 0 }} /><span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bits}</span></span>
  </>;
}
var needSmallButton = (on, color) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, flex: 1, minWidth: 0, height: 38, padding: "0 10px", borderRadius: 12, border: "none", background: on ? (color || T.accent) : T.surfaceAlt, color: on ? "#fff" : (color || T.ink), fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody, whiteSpace: "nowrap" });

// One ask in the list, with the two things a reader can do about it.
function NeedRow({ need, onToo, onSupply, busy }) {
  return <div data-testid="need-card" style={{ ...usedCard(), padding: 10 }}>
    <div style={{ display: "flex", alignItems: "stretch", gap: 10 }}>
      <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, background: T.surfaceAlt, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>{needEmoji(need.category)}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 15, fontWeight: 800, color: T.ink, lineHeight: 1.3, overflowWrap: "anywhere" }}>{need.title}</span>
        <NeedFacts need={need} />
      </span>
      <NeedCount n={need.people} mine={need.mine || need.too} />
    </div>
    <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
      {need.mine
        ? <span style={{ flex: 1, fontSize: 12.5, fontWeight: 700, color: T.inkSoft, alignSelf: "center" }}>Your ask · {need.suppliers ? `${need.suppliers} can supply` : "nobody has answered yet"}</span>
        : <>
          <button onClick={() => onToo(need)} disabled={busy} aria-pressed={Boolean(need.too)} data-testid="need-too" className="v2-tap" style={needSmallButton(need.too, T.positive)}><NdHand size={15} />{need.too ? "You need this too" : "I need this too"}</button>
          {need.too ? null : <button onClick={() => onSupply(need)} disabled={busy} data-testid="need-supply" className="v2-tap" style={needSmallButton(need.supplying, T.accent)}><NdShop size={15} />{need.supplying ? "You can supply" : "I can supply"}</button>}
        </>}
    </div>
  </div>;
}

// Asking: what, which kind, how often — and roughly where, so it reaches
// the people and shops near enough to do something about it.
function NeedAsk({ here, onHere, onBack, onDone, say, initialTitle = "" }) {
  const [title, setTitle] = useStateNd(String(initialTitle || "").slice(0, 80));
  const [cat, setCat] = useStateNd("daily");
  const [often, setOften] = useStateNd("once");
  const [price, setPrice] = useStateNd("");
  const [area, setArea] = useStateNd("");
  const [busy, setBusy] = useStateNd(false);
  const ready = title.trim().length >= 3;
  const send = async () => {
    if (!ready || busy) return;
    setBusy(true);
    let place = here;
    if (!place && typeof captureBrowserGeo === "function") {
      const seen = await captureBrowserGeoSure({ timeoutMs: 12000, preferHighAccuracy: true }).catch(() => null);
      if (seen && seen.status === LOCATION_STATUS.AVAILABLE) { place = { lat: seen.latitude, lng: seen.longitude }; onHere(place); }
    }
    // No place, no ask: it could not be shown to anybody near.
    if (!place) { setBusy(false); say("Turn on location first, so people within 5 km can see your ask."); return; }
    needsApi.ask({ title: title.trim(), category: cat, often, price: Number(price) || 0, area: area.trim(), lat: place.lat, lng: place.lng })
      .then(() => onDone(true))
      .catch((e) => say((e && e.message) || "Couldn't post that. Try again."))
      .finally(() => setBusy(false));
  };
  return <>
    <UsedTop onBack={onBack} title="Ask for something" subtitle="People and shops near you will see it" />
    <div data-testid="need-ask" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 16px 16px" }}>
      {usedLabel("What do you need?")}
      <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 80))} placeholder="Fresh paneer every morning" aria-label="What do you need?" data-testid="need-title" style={usedInput()} />
      {usedLabel("What kind?")}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{NEED_CATEGORIES.map(([k, e, l]) => <UsedChip key={k} on={cat === k} testid={`need-ask-cat-${k}`} onClick={() => setCat(k)}>{e} {l}</UsedChip>)}</div>
      {usedLabel("How often?")}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{NEED_OFTEN.map(([k, l]) => <UsedChip key={k} on={often === k} testid={`need-often-${k}`} onClick={() => setOften(k)}>{l}</UsedChip>)}</div>
      {usedLabel("What would you pay? (you can leave this)")}
      <input value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, "").slice(0, 9))} inputMode="decimal" placeholder="0" aria-label="What would you pay?" data-testid="need-price" style={usedInput()} />
      {usedLabel("Your area")}
      <input value={area} onChange={(e) => setArea(e.target.value.slice(0, 60))} placeholder="Scheme 2, Alwar" aria-label="Your area" data-testid="need-area" style={usedInput()} />
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 14px", borderRadius: 16, background: T.surfaceAlt, marginTop: 16 }}><NdPin size={18} color={T.inkSoft} style={{ flexShrink: 0, marginTop: 1 }} /><span style={{ fontSize: 12.5, color: T.ink, lineHeight: 1.45 }}><b>People within 5 km see it.</b> Only your area and a distance are shown, never your exact place or your name. It stays up for 30 days.</span></div>
    </div>
    <div style={{ display: "flex", padding: "12px 16px calc(14px + env(safe-area-inset-bottom, 0px))", background: T.bg, flexShrink: 0 }}><UsedButton Icon={NdAsk} disabled={!ready || busy} testid="need-post" onClick={send}>{busy ? "Posting…" : "Ask nearby"}</UsedButton></div>
  </>;
}

// startAsk: opened from a Bazaar search that found nobody selling it — the
// ask screen comes first, with the searched words already in it.
function NeedsMarket({ here, onHere, onClose, onChat, startAsk = "" }) {
  const [at, setAt] = useStateNd(startAsk ? "ask" : "home");
  const [askWords, setAskWords] = useStateNd(startAsk);
  const [cat, setCat] = useStateNd("");
  const [km, setKm] = useStateNd(NEED_MAX_KM);
  // "" while it is being found, "blocked" or "lost" when it could not be.
  const [placeState, setPlaceState] = useStateNd("");
  const [q, setQ] = useStateNd("");
  const [got, setGot] = useStateNd(null);          // { needs, people }
  const [mine, setMine] = useStateNd(null);
  const [locating, setLocating] = useStateNd(false);
  const [supplyFor, setSupplyFor] = useStateNd(null); // { need, note }
  const [confirm, setConfirm] = useStateNd(null);
  const [busy, setBusy] = useStateNd("");
  const [note, setNote] = useStateNd("");
  const noteTimer = useRefNd(0);
  const say = useCallbackNd((text) => { setNote(text); clearTimeout(noteTimer.current); noteTimer.current = setTimeout(() => setNote(""), 2600); }, []);
  const oops = (e, fallback) => say((e && e.message) || fallback);

  const load = useCallbackNd(() => {
    if (!here) { setGot(null); return; }
    needsApi.list({ cat, q: q.trim(), km, here }).then((r) => setGot({ needs: r.needs || [], people: r.people || 0 })).catch(() => setGot({ needs: [], people: 0 }));
  }, [cat, q, km, here]);
  useEffectNd(() => { if (at !== "home") return undefined; const t = setTimeout(load, q ? 350 : 0); return () => clearTimeout(t); }, [at, load]);
  const loadMine = () => needsApi.mine().then((r) => setMine(r.needs || [])).catch(() => setMine([]));

  const findPlace = async () => {
    if (here || locating) return;
    setLocating(true); setPlaceState("");
    const seen = typeof captureBrowserGeoSure === "function" ? await captureBrowserGeoSure({ timeoutMs: 12000, preferHighAccuracy: true }).catch(() => null) : null;
    setLocating(false);
    if (seen && seen.status === LOCATION_STATUS.AVAILABLE) { onHere({ lat: seen.latitude, lng: seen.longitude }); return; }
    setPlaceState(seen && seen.status === LOCATION_STATUS.DENIED ? "blocked" : "lost");
  };
  // Opening it looks for where you are straight away: without that there
  // is nothing near to show.
  useEffectNd(() => { findPlace(); }, []);
  const swap = (need) => setGot((g) => (g ? { people: g.people, needs: g.needs.map((n) => (n.id === need.id ? Object.assign({}, n, need, { km: n.km }) : n)) } : g));
  const too = (need) => {
    setBusy(need.id);
    needsApi.too(need.id).then((r) => { swap(r.need); setGot((g) => (g ? Object.assign({}, g, { people: g.people + (r.need.too ? 1 : -1) }) : g)); say(r.need.too ? "Added · you will be told when somebody can supply it" : "Taken off"); }).catch((e) => oops(e, "Couldn't do that.")).finally(() => setBusy(""));
  };
  const supply = () => {
    const f = supplyFor; if (!f) return;
    setBusy("supply");
    needsApi.supply(f.need.id, f.note.trim()).then((r) => { swap(r.need); setSupplyFor(null); say(r.told ? `Told ${r.told === 1 ? "1 person" : `${r.told} people`} who asked` : "Updated"); }).catch((e) => oops(e, "Couldn't send that.")).finally(() => setBusy(""));
  };
  const close = (id, how) => needsApi.close(id, how).then(() => { setConfirm(null); say(how === "found" ? "Marked as found" : "Removed"); loadMine(); }).catch((e) => oops(e, "Couldn't do that."));
  const again = (id) => needsApi.again(id).then(() => { say("Still needed · 30 more days"); loadMine(); }).catch((e) => oops(e, "Couldn't do that."));
  const leave = (need) => needsApi.too(need.id).then(() => { say("Taken off"); loadMine(); }).catch((e) => oops(e, "Couldn't do that."));

  let body = null;
  if (at === "ask") {
    body = <NeedAsk here={here} onHere={onHere} initialTitle={askWords} onBack={() => { setAskWords(""); setAt("home"); }} say={say} onDone={() => { say("Asked · people and shops within 5 km can see it"); setAt("mine"); loadMine(); }} />;
  } else if (at === "mine") {
    body = <>
      <UsedTop onBack={() => setAt("home")} title="My asks" subtitle="What you asked for, and who can supply it" />
      <div data-testid="needs-mine" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 16px 24px", display: "flex", flexDirection: "column", gap: 12 }}>
        {mine === null ? <div style={{ textAlign: "center", color: T.inkSoft, fontSize: 13, padding: 30 }}>Loading…</div> : null}
        {mine && !mine.length ? <div style={{ ...usedCard(), padding: 22, textAlign: "center" }}><div style={{ fontSize: 34 }}>🙋</div><div style={{ fontSize: 15, fontWeight: 800, color: T.ink, marginTop: 6 }}>You haven't asked for anything yet</div><div style={{ fontSize: 13, color: T.inkSoft, marginTop: 4, lineHeight: 1.45 }}>Say what you can't find nearby. Shops and people who can supply it will see it.</div></div> : null}
        {(mine || []).map((need) => <div key={need.id} data-testid="need-mine-card" style={{ ...usedCard(), padding: 12, opacity: need.status === "open" ? 1 : 0.75 }}>
          <div style={{ display: "flex", alignItems: "stretch", gap: 10 }}>
            <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, background: T.surfaceAlt, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>{needEmoji(need.category)}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 800, color: T.ink, lineHeight: 1.3, overflowWrap: "anywhere" }}>{need.title}</span>
              <span style={{ display: "block", fontSize: 12, color: T.inkSoft, marginTop: 4 }}>{need.status === "found" ? "Found" : need.status === "expired" ? "30 days are over" : need.mine ? `Your ask · ${need.daysLeft} days left` : "You need this too"} · {needOftenText(need.often)}</span>
            </span>
            <NeedCount n={need.people} mine />
          </div>
          <div style={{ fontSize: 12, fontWeight: 800, color: T.inkSoft, letterSpacing: 0.3, textTransform: "uppercase", margin: "14px 0 8px" }}>{(need.offers || []).length ? "Who can supply it" : "Nobody has answered yet"}</div>
          {(need.offers || []).map((o, i) => <div key={i} data-testid="need-offer" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: i ? `1px solid ${T.line}` : "none" }}>
            <UsedFace person={o.person} size={38} />
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 14, fontWeight: 800, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.person.name || "A GLOOBAL member"}</span><span style={{ display: "block", fontSize: 12.5, color: T.inkSoft, lineHeight: 1.35, overflowWrap: "anywhere" }}>{o.note || "Can supply this"} · {usedAgo(o.at)}</span></span>
            {onChat ? <button onClick={() => onChat(o.person, need)} aria-label={`Chat with ${o.person.name || "them"}`} data-testid="need-offer-chat" className="v2-tap" style={{ height: 36, padding: "0 12px", borderRadius: 999, border: "none", background: T.accentSoft, color: T.accent, display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody, flexShrink: 0 }}><NdChat size={14} />Chat</button> : null}
          </div>)}
          {need.mine && need.status !== "found" ? <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            {need.status === "expired" || need.daysLeft <= 5 ? <button onClick={() => again(need.id)} data-testid="need-again" className="v2-tap" style={needSmallButton(false, T.accent)}><NdAgain size={14} />Still needed</button> : null}
            <button onClick={() => setConfirm({ title: "Found it?", text: "It leaves the list. Thank you — this tells shops the need is met.", yes: "Yes, found", go: () => close(need.id, "found") })} data-testid="need-found" className="v2-tap" style={needSmallButton(true, T.positive)}><NdFound size={14} />Found it</button>
            <button onClick={() => setConfirm({ title: "Remove this ask?", text: "It leaves the list for everyone, with the people who joined it.", yes: "Remove", go: () => close(need.id, "remove") })} data-testid="need-remove" aria-label="Remove this ask" className="v2-tap" style={{ ...needSmallButton(false, T.negative), flex: "0 0 auto", width: 44 }}><NdTrash size={15} /></button>
          </div> : null}
          {!need.mine && need.status === "open" ? <div style={{ display: "flex", marginTop: 12 }}><button onClick={() => leave(need)} data-testid="need-leave" className="v2-tap" style={needSmallButton(false)}>I don't need this any more</button></div> : null}
        </div>)}
      </div>
    </>;
  } else {
    const needs = got ? got.needs : null;
    body = <>
      <UsedTop onBack={onClose} title="Needed nearby" subtitle="What people are asking for" right={<button onClick={() => { setAt("mine"); loadMine(); }} data-testid="needs-open-mine" className="v2-tap" style={{ height: 38, padding: "0 12px", borderRadius: 999, border: "none", background: T.surface, boxShadow: T.shadowCard, color: T.ink, display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody, flexShrink: 0 }}><NdAsk size={15} color={T.accent} />My asks</button>} />
      <div style={{ padding: "0 16px 8px", flexShrink: 0 }}><div style={{ display: "flex", alignItems: "center", gap: 8, height: 46, padding: "0 14px", borderRadius: 16, background: T.surface, boxShadow: T.shadowCard }}><NdSearch size={17} color={T.inkSoft} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what people need" aria-label="Search what people need" data-testid="needs-search" style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "none", fontSize: 14.5, fontWeight: 600, color: T.ink, fontFamily: T.fontBody }} />{q ? <button onClick={() => setQ("")} aria-label="Clear" className="v2-tap" style={{ border: "none", background: "none", padding: 4, cursor: "pointer", display: "flex" }}><NdX size={16} color={T.inkSoft} /></button> : null}</div></div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, overflowX: "auto", padding: "4px 16px 6px", scrollbarWidth: "none", flexShrink: 0 }}><NdPin size={16} color={T.accent} style={{ flexShrink: 0 }} />{NEED_RADII.map((k) => <UsedChip key={k} on={km === k} disabled={!here} testid={`needs-km-${k}`} onClick={() => setKm(k)}>{k} km</UsedChip>)}<span style={{ fontSize: 12, fontWeight: 700, color: T.inkSoft, whiteSpace: "nowrap", flexShrink: 0 }}>from where you are</span></div>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "4px 16px 10px", scrollbarWidth: "none", flexShrink: 0 }}><UsedChip on={!cat} onClick={() => setCat("")}>✨ All</UsedChip>{NEED_CATEGORIES.slice(0, -1).map(([k, e, l]) => <UsedChip key={k} on={cat === k} testid={`needs-cat-${k}`} onClick={() => setCat(cat === k ? "" : k)}>{e} {l}</UsedChip>)}</div>
      <div data-testid="needs-list" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "2px 16px 96px", display: "flex", flexDirection: "column", gap: 12 }}>
        {needs && needs.length ? <div data-testid="needs-summary" style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 18, background: T.gradButton, color: "#fff" }}><span style={{ fontSize: 28, fontWeight: 900, fontFamily: T.fontDisplay, lineHeight: 1 }}>{got.people}</span><span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>{got.people === 1 ? "ask" : "asks"} within {km} km of you<span style={{ display: "block", fontSize: 12, fontWeight: 600, opacity: 0.85 }}>Most wanted first · can you supply one?</span></span></div> : null}
        {!here && placeState ? <div data-testid="needs-no-place" style={{ ...usedCard(), padding: 22, textAlign: "center" }}><div style={{ fontSize: 34 }}>📍</div><div style={{ fontSize: 15, fontWeight: 800, color: T.ink, marginTop: 6 }}>{placeState === "blocked" ? "Location is turned off for GLOOBAL" : "Couldn't find where you are"}</div><div style={{ fontSize: 13, color: T.inkSoft, margin: "4px 0 14px", lineHeight: 1.45 }}>{placeState === "blocked" ? "Needed nearby shows asks within 5 km of you. Allow location in your browser or phone settings, then try again." : "Needed nearby shows asks within 5 km of you. Try again near a window or outside."}</div><div style={{ display: "flex" }}><UsedButton Icon={NdPin} testid="needs-find-place" onClick={findPlace}>Use my location</UsedButton></div></div> : null}
        {needs === null && !(!here && placeState) ? <div style={{ textAlign: "center", color: T.inkSoft, fontSize: 13, padding: 30 }}>{here ? "Loading…" : "Finding where you are…"}</div> : null}
        {needs && !needs.length ? <div data-testid="needs-empty" style={{ ...usedCard(), padding: 22, textAlign: "center" }}><div style={{ fontSize: 34 }}>🙋</div><div style={{ fontSize: 15, fontWeight: 800, color: T.ink, marginTop: 6 }}>{q || cat ? `Nobody within ${km} km has asked for that yet` : `Nobody within ${km} km has asked for anything yet`}</div><div style={{ fontSize: 13, color: T.inkSoft, marginTop: 4, lineHeight: 1.45 }}>Be the first: say what you can't find nearby.</div></div> : null}
        {(needs || []).map((need) => <NeedRow key={need.id} need={need} busy={busy === need.id} onToo={too} onSupply={(n) => setSupplyFor({ need: n, note: "" })} />)}
        {needs && needs.length ? <div style={{ marginTop: 2 }}><UsedZero><b>GLOOBAL takes 0%.</b> It only shows who needs what and connects you. Nothing here moves money.</UsedZero></div> : null}
      </div>
      <div style={{ position: "absolute", left: 16, right: 16, bottom: "calc(16px + env(safe-area-inset-bottom, 0px))", display: "flex" }}><UsedButton Icon={NdPlus} testid="needs-ask" onClick={() => { setAskWords(""); setAt("ask"); }}>Ask for something</UsedButton></div>
    </>;
  }

  return gloobalMapPortal(<div data-testid="needs-market" style={{ position: "fixed", inset: 0, zIndex: 340, background: T.bg, display: "flex", flexDirection: "column", fontFamily: T.fontBody, overflow: "hidden" }}>
    {body}
    {supplyFor ? <UsedSheet title="I can supply this" onClose={() => setSupplyFor(null)}><div data-testid="need-supply-sheet">
      <div style={{ ...usedCard(), display: "flex", alignItems: "center", gap: 10, padding: 10 }}><span aria-hidden="true" style={{ fontSize: 24 }}>{needEmoji(supplyFor.need.category)}</span><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: T.ink, overflowWrap: "anywhere" }}>{supplyFor.need.title}</span><span style={{ display: "block", fontSize: 12, color: T.inkSoft, marginTop: 2 }}>{needPeopleText(supplyFor.need.people)}</span></span></div>
      {usedLabel("One line for them (you can leave this)")}
      <input value={supplyFor.note} onChange={(e) => setSupplyFor(Object.assign({}, supplyFor, { note: e.target.value.slice(0, 140) }))} placeholder="Fresh every morning, 7 am, Scheme 2" aria-label="One line for them" data-testid="need-supply-note" style={usedInput()} />
      <div style={{ fontSize: 12.5, color: T.inkSoft, lineHeight: 1.45, margin: "12px 2px 14px" }}>Everybody who asked is told, and sees your name and this line. They can chat with you.</div>
      <div style={{ display: "flex" }}><UsedButton Icon={NdShop} disabled={busy === "supply"} testid="need-supply-send" onClick={supply}>{busy === "supply" ? "Sending…" : `Tell ${supplyFor.need.people === 1 ? "1 person" : `${supplyFor.need.people} people`}`}</UsedButton></div>
    </div></UsedSheet> : null}
    {confirm ? <UsedSheet title={confirm.title} onClose={() => setConfirm(null)}><div style={{ fontSize: 13.5, color: T.inkSoft, lineHeight: 1.5, marginBottom: 16 }}>{confirm.text}</div><div style={{ display: "flex", gap: 10 }}><UsedButton kind="secondary" onClick={() => setConfirm(null)}>Cancel</UsedButton><UsedButton testid="need-confirm" onClick={confirm.go}>{confirm.yes}</UsedButton></div></UsedSheet> : null}
    {note ? <div role="status" data-testid="needs-note" style={{ position: "absolute", left: 16, right: 16, bottom: "calc(84px + env(safe-area-inset-bottom, 0px))", zIndex: 6, padding: "12px 14px", borderRadius: 14, background: T.ink, color: "#fff", fontSize: 13, fontWeight: 700, textAlign: "center", boxShadow: "0 10px 30px rgba(0,0,0,0.25)" }}>{note}</div> : null}
  </div>, document.body);
}

// Under a Bazaar search that found nobody selling it: the moment a need is
// felt. If somebody nearby already asked for the same thing, that ask is
// shown, so one tap adds to its count instead of starting a second one;
// otherwise one button asks for it, with the searched words already written.
var needWordsFromSearch = (query) => String(query || "").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
function NeedFromSearch({ query, here, onAsk, onToast }) {
  const words = needWordsFromSearch(query);
  const [match, setMatch] = useStateNd(undefined);
  const [busy, setBusy] = useStateNd(false);
  useEffectNd(() => {
    setMatch(undefined);
    if (words.length < 3) return undefined;
    let alive = true;
    const t = setTimeout(() => {
      needsApi.list({ q: words.slice(0, 40), here }).then((r) => { if (alive) setMatch((r.needs || [])[0] || null); }).catch(() => { if (alive) setMatch(null); });
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [words, here]);
  if (words.length < 3 || match === undefined) return null;
  const too = () => {
    setBusy(true);
    needsApi.too(match.id).then((r) => { setMatch(Object.assign({}, match, r.need, { km: match.km })); if (onToast) onToast(r.need.too ? "Added · you will be told when somebody can supply it" : "Taken off"); }).catch((e) => { if (onToast) onToast((e && e.message) || "Couldn't do that."); }).finally(() => setBusy(false));
  };
  return <div data-testid="need-from-search" style={{ margin: "0 -4px", padding: 12, borderRadius: 18, background: T.positiveSoft, textAlign: "left" }}>
    {match ? <>
      <div style={{ fontSize: 12, fontWeight: 800, color: T.positive, letterSpacing: 0.3, textTransform: "uppercase", marginBottom: 8 }}>People near you are asking for this</div>
      <div style={{ display: "flex", alignItems: "stretch", gap: 10 }}>
        <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, background: T.surface, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>{needEmoji(match.category)}</span>
        <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 15, fontWeight: 800, color: T.ink, lineHeight: 1.3, overflowWrap: "anywhere" }}>{match.title}</span><NeedFacts need={match} /></span>
        <NeedCount n={match.people} mine={match.mine || match.too} />
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        {match.mine ? <span style={{ flex: 1, fontSize: 12.5, fontWeight: 700, color: T.inkSoft, alignSelf: "center" }}>Your ask · shops near you can see it</span>
          : <button onClick={too} disabled={busy} aria-pressed={Boolean(match.too)} data-testid="need-search-too" className="v2-tap" style={needSmallButton(true, T.positive)}><NdHand size={15} />{match.too ? "You need this too" : "I need this too"}</button>}
        <button onClick={() => onAsk("")} data-testid="need-search-open" className="v2-tap" style={{ ...needSmallButton(false), background: T.surface }}>See all asks</button>
      </div>
    </> : <>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: T.ink, lineHeight: 1.35, overflowWrap: "anywhere" }}>Nobody sells "{words}" near you yet</div>
      <div style={{ fontSize: 12.5, color: T.inkSoft, lineHeight: 1.45, margin: "4px 0 10px" }}>Ask for it. Shops and people nearby see what is needed, and you are told when somebody can supply it.</div>
      <div style={{ display: "flex" }}><UsedButton Icon={NdAsk} color={T.positive} testid="need-search-ask" onClick={() => onAsk(words)}>Ask for it nearby</UsedButton></div>
    </>}
  </div>;
}
