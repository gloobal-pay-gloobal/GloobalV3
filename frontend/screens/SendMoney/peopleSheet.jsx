// src/screens/SendMoney/peopleSheet.jsx
import { useState as useStatePpl, useEffect as useEffectPpl, useMemo as useMemoPpl, useRef as useRefPpl } from "react";
import { Search as PplSearchIcon, Send as PplPayIcon, Share2 as PplShareIcon, BookUser as PplContactsIcon, X as PplClearIcon } from "lucide-react";

// ── WHO TO PAY: OUR OWN LIST, THE SAME ON EVERY PHONE (27 Dec 2026) ──────
//
// The founder, looking at Android's own "Select a contact" sheet: every
// phone draws that one differently; make our own, a list of names and
// numbers, with a Pay button for people already on GLOOBAL and a Share
// button for everyone else.
//
// What a web app is allowed: a website can never read the address book.
// The phone's picker hands over only the contacts the person ticks, and
// only on Android (iPhones give websites no picker at all). So the phone's
// picker becomes one way of ADDING to this list — tick twenty at once — and
// the list itself is ours:
//
//   - people you've paid, straight from your history (no permission at all,
//     and most payments go to the same people again);
//   - contacts on GLOOBAL, each with Pay;
//   - contacts not on GLOOBAL yet, each with Share (an invite with your link).
//
// The contacts stay on this phone (localStorage, per account). The server
// is only asked which of these numbers are on GLOOBAL (POST
// /api/contacts/check), answers for those alone, and keeps none of them.

var PEOPLE_STORE_PREFIX = "gloobal.people.v1:";
var PEOPLE_RECHECK_MS = 24 * 60 * 60 * 1000;
var PEOPLE_AVATAR_INKS = ["#2563EB", "#DB2777", "#059669", "#7C3AED", "#D97706", "#0891B2", "#DC2626", "#4F46E5"];

function peopleStoreLoad(owner) {
  try {
    const v = JSON.parse(window.localStorage.getItem(PEOPLE_STORE_PREFIX + owner) || "null");
    if (v && Array.isArray(v.people)) return { people: v.people, checkedAt: Number(v.checkedAt) || 0 };
  } catch (e) { /* storage off: start empty */ }
  return { people: [], checkedAt: 0 };
}
function peopleStoreSave(owner, store) {
  try { window.localStorage.setItem(PEOPLE_STORE_PREFIX + owner, JSON.stringify(store)); } catch (e) { /* storage off */ }
}

// A contact's number as +<country><number>, or null for what cannot be a
// person's mobile: 102, 100, a short code. A number saved without a country
// code is in the person's own country; "0" in front is the trunk prefix.
function peopleE164(raw, ownDial) {
  const s = String(raw || "").replace(/[^\d+]/g, "");
  if (!s) return null;
  const dial = String(ownDial || "").replace(/\D/g, "");
  let e;
  if (s.startsWith("+")) e = "+" + s.slice(1).replace(/\D/g, "");
  else if (s.startsWith("00")) e = "+" + s.slice(2);
  else if (dial && s.startsWith(dial) && s.length >= dial.length + 9) e = "+" + s;
  else e = "+" + dial + s.replace(/^0+/, "");
  return /^\+\d{8,15}$/.test(e) ? e : null;
}
// "+91 96499 48508": the country code, then the number in fives (ten
// digits) or threes.
function peopleNumberShown(e164) {
  const m = typeof matchCountryFromContactNumber === "function" ? matchCountryFromContactNumber(e164) : { country: null, digits: e164 };
  const dial = m.country ? m.country.dialCode : "";
  const rest = m.country ? m.digits : String(e164 || "").replace(/^\+/, "");
  const grouped = rest.length === 10 ? `${rest.slice(0, 5)} ${rest.slice(5)}` : rest.replace(/(\d{3})(?=\d)/g, "$1 ");
  return dial ? `${dial} ${grouped}` : `+${grouped}`;
}
function peopleInk(name) {
  let h = 0;
  for (const ch of String(name || "?")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PEOPLE_AVATAR_INKS[h % PEOPLE_AVATAR_INKS.length];
}
function peopleFlag(iso) {
  const c = typeof COUNTRY_BY_ISO === "object" && COUNTRY_BY_ISO ? COUNTRY_BY_ISO[String(iso || "").toUpperCase()] : null;
  return c ? c.flag : "";
}

// Ticked contacts in, merged by number with the ones already kept.
function peopleMerge(existing, picked, ownDial) {
  const out = existing.map((p) => ({ ...p, numbers: [...p.numbers] }));
  let added = 0;
  for (const c of Array.isArray(picked) ? picked : []) {
    const numbers = [...new Set((c && Array.isArray(c.tel) ? c.tel : []).map((t) => peopleE164(t, ownDial)).filter(Boolean))];
    if (!numbers.length) continue;
    const name = String((c.name && c.name[0]) || "").trim() || peopleNumberShown(numbers[0]);
    const same = out.find((p) => p.numbers.some((n) => numbers.includes(n)));
    if (same) {
      same.name = name;
      for (const n of numbers) if (!same.numbers.includes(n)) same.numbers.push(n);
    } else {
      out.push({ name, numbers, member: null, invitedAt: null });
      added += 1;
    }
  }
  return { people: out, added };
}

function PeopleAvatar({ name, flag, member, size = 44 }) {
  const initial = (String(name || "?").trim()[0] || "?").toUpperCase();
  return <span style={{ position: "relative", flexShrink: 0, width: size, height: size }}><span
    aria-hidden="true"
    style={{ width: size, height: size, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: member ? peopleInk(name) : `rgba(${T.inkRgb},0.08)`, color: member ? "#fff" : T.inkSoft, fontSize: size * 0.4, fontWeight: 800, fontFamily: T.fontDisplay }}
  >{initial}</span>{flag ? <span style={{ position: "absolute", right: -3, bottom: -2, borderRadius: 4, overflow: "hidden", boxShadow: "0 0 0 2px " + T.surface, lineHeight: 0 }}><FlagEmoji flag={flag} width={17} height={12} radius={2} /></span> : null}</span>;
}

function PeopleSection({ title, count, children }) {
  return <div style={{ marginTop: 18 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 4px 8px", fontSize: 10.5, fontWeight: 800, letterSpacing: 1, textTransform: "uppercase", color: T.inkFaint }}><span>{title}</span>{count != null ? <span style={{ fontFamily: "ui-monospace, monospace" }}>{count}</span> : null}</div><div style={{ background: T.surface, borderRadius: 20, boxShadow: T.shadowCard, padding: "4px 14px" }}>{children}</div></div>;
}

function PeopleRow({ person, last, onPay, onInvite, note }) {
  const member = person.member;
  const shown = member ? (member.number || person.numbers[0]) : person.numbers[0];
  const extra = person.numbers.length - 1;
  return <div
    data-testid="people-row"
    data-member={member ? "1" : "0"}
    style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 0", borderBottom: last ? "none" : `1px solid ${T.line}` }}
  ><PeopleAvatar name={person.name} member={Boolean(member)} flag={member ? peopleFlag(member.countryIso) : ""} /><span style={{ flex: 1, minWidth: 0 }}><span data-people-name style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{person.name}</span><span data-people-number style={{ display: "block", marginTop: 2, fontSize: 12.5, color: T.inkSoft, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{note || peopleNumberShown(shown)}{!note && extra > 0 ? <span style={{ color: T.inkFaint }}>{` · +${extra}`}</span> : null}</span></span>{member
    ? <button
      type="button"
      data-testid="people-pay"
      aria-label={`Pay ${person.name}`}
      onClick={() => onPay(member.symbolId)}
      className="v2-tap"
      style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 6, border: "none", borderRadius: 999, padding: "9px 14px", background: T.gradButton, color: "#fff", fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody }}
    ><PplPayIcon size={15} strokeWidth={2.4} />Pay</button>
    : <button
      type="button"
      data-testid="people-invite"
      aria-label={`Invite ${person.name} to GLOOBAL`}
      onClick={() => onInvite(person)}
      className="v2-tap"
      style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 6, borderRadius: 999, padding: "8px 13px", background: "transparent", border: `1.5px solid ${person.invitedAt ? T.line : T.accent}`, color: person.invitedAt ? T.inkFaint : T.accent, fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: T.fontBody }}
    ><PplShareIcon size={14} strokeWidth={2.4} />{person.invitedAt ? "Invited" : "Invite"}</button>}</div>;
}

function GloobalPeopleSheet({ owner, ownDial, history = [], inviteUrl, onPayId, onClose, onToast }) {
  const toast = typeof onToast === "function" ? onToast : () => {};
  const [store, setStore] = useStatePpl(() => peopleStoreLoad(owner));
  const [query, setQuery] = useStatePpl("");
  const [typed, setTyped] = useStatePpl(null); // { e164, member|null, busy }
  const pickerOk = typeof navigator !== "undefined" && "contacts" in navigator && typeof window !== "undefined" && "ContactsManager" in window;
  const storeRef = useRefPpl(store);
  storeRef.current = store;
  const save = (next) => { setStore(next); peopleStoreSave(owner, next); };

  // Which of these numbers are on GLOOBAL — asked again once a day, and for
  // new ones the moment they are added.
  const check = async (people, force) => {
    if (!GloobalApi.checkContacts) return;
    const numbers = [...new Set(people.flatMap((p) => p.numbers))];
    if (!numbers.length) return;
    const matches = await GloobalApi.checkContacts(numbers).catch(() => null);
    if (!matches) return;
    const byNumber = new Map(matches.map((m) => [m.number, m]));
    const next = storeRef.current.people.map((p) => {
      const hit = p.numbers.map((n) => byNumber.get(n)).find(Boolean);
      if (hit) return { ...p, member: { symbolId: hit.symbolId, name: hit.name || null, countryIso: hit.countryIso || null, number: hit.number } };
      return force || p.numbers.some((n) => numbers.includes(n)) ? { ...p, member: null } : p;
    });
    save({ people: next, checkedAt: Date.now() });
  };
  useEffectPpl(() => {
    if (store.people.length && Date.now() - store.checkedAt > PEOPLE_RECHECK_MS) check(store.people, true);
  }, []);

  const addFromPhone = async () => {
    if (!pickerOk) return;
    let picked;
    try {
      picked = await navigator.contacts.select(["name", "tel"], { multiple: true });
    } catch (e) {
      toast("Couldn't open your contacts");
      return;
    }
    if (!picked || !picked.length) return;
    const { people, added } = peopleMerge(storeRef.current.people, picked, ownDial);
    save({ people, checkedAt: storeRef.current.checkedAt });
    toast(added ? `Added ${added} ${added === 1 ? "person" : "people"}` : "Already on your list");
    check(people, false);
  };

  const invite = async (person) => {
    const first = String(person.name || "").split(/\s+/)[0];
    const message = `${first ? first + ", " : ""}I pay on GLOOBAL — when you pay someone, a share of it comes back to you. Join with my link:`;
    const how = typeof gloobalShareLink === "function" ? await gloobalShareLink({ title: "Join me on GLOOBAL", message, url: inviteUrl, onToast: toast }) : "failed";
    // Backed out of the share sheet, or nothing could share: not invited.
    if (how === "cancelled" || how === "failed") return;
    save({ people: storeRef.current.people.map((p) => (p === person || p.numbers[0] === person.numbers[0] ? { ...p, invitedAt: Date.now() } : p)), checkedAt: storeRef.current.checkedAt });
  };

  // A number typed into the search box: checked as it is typed.
  useEffectPpl(() => {
    const digits = query.replace(/\D/g, "");
    if (digits.length < 8 || /[a-z]/i.test(query)) { setTyped(null); return undefined; }
    const e164 = peopleE164(query, ownDial);
    // Already on the list: its own row shows it, Pay or Invite.
    if (!e164 || storeRef.current.people.some((p) => p.numbers.includes(e164))) { setTyped(null); return undefined; }
    setTyped({ e164, member: null, busy: true });
    let live = true;
    const t = setTimeout(async () => {
      const matches = GloobalApi.checkContacts ? await GloobalApi.checkContacts([e164]).catch(() => null) : null;
      if (!live) return;
      const hit = matches && matches.find((m) => m.number === e164);
      setTyped({ e164, member: hit ? { symbolId: hit.symbolId, name: hit.name || null, countryIso: hit.countryIso || null, number: e164 } : null, busy: false, failed: !matches });
    }, 450);
    return () => { live = false; clearTimeout(t); };
  }, [query, ownDial]);

  const q = query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const matchesQuery = (name, numbers) => !q || String(name || "").toLowerCase().includes(q) || (qDigits.length >= 3 && numbers.some((n) => n.replace(/\D/g, "").includes(qDigits)));

  // People you've paid, newest first, once each.
  const recent = useMemoPpl(() => {
    const seen = new Set();
    const out = [];
    for (const t of Array.isArray(history) ? history : []) {
      const id = t && t.id;
      if (!id || seen.has(id) || t.kind === "share") continue;
      seen.add(id);
      out.push({ id, name: t.personName || t.name || "GLOOBAL user", flag: t.flag || peopleFlag(t.counterpartyIso) });
      if (out.length >= 10) break;
    }
    return out;
  }, [history]);
  const recentShown = recent.filter((r) => matchesQuery(r.name, []));
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" });
  const onGloobal = store.people.filter((p) => p.member && matchesQuery(p.name, p.numbers)).sort(byName);
  const notYet = store.people.filter((p) => !p.member && matchesQuery(p.name, p.numbers)).sort(byName);

  return <div data-testid="people-sheet" style={{ position: "fixed", inset: 0, zIndex: 320, background: T.bg, display: "flex", flexDirection: "column", fontFamily: T.fontBody }}><div
    style={{ display: "flex", alignItems: "center", gap: 12, padding: "calc(14px + env(safe-area-inset-top, 0px)) 16px 10px", flexShrink: 0 }}
  ><NavBackButton onClick={onClose} /><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 18, fontWeight: 800, color: T.ink, fontFamily: T.fontDisplay }}>Who are you paying?</span><span style={{ display: "block", fontSize: 12, color: T.inkFaint, marginTop: 1 }}>{store.people.length ? `${store.people.filter((p) => p.member).length} on GLOOBAL · ${store.people.length} contacts` : "Your people, on every phone"}</span></span></div><div style={{ padding: "0 16px 6px", flexShrink: 0 }}><label
    style={{ display: "flex", alignItems: "center", gap: 10, background: T.surface, borderRadius: 16, boxShadow: T.shadowCard, padding: "0 14px", height: 48 }}
  ><PplSearchIcon size={18} color={T.inkFaint} /><input
    data-testid="people-search"
    value={query}
    onChange={(e) => setQuery(e.target.value)}
    placeholder="Name or mobile number"
    inputMode="search"
    style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: 15, color: T.ink, fontFamily: T.fontBody }}
  />{query ? <button type="button" aria-label="Clear" onClick={() => setQuery("")} style={{ border: "none", background: "none", padding: 4, cursor: "pointer", display: "flex" }}><PplClearIcon size={16} color={T.inkFaint} /></button> : null}</label></div><div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 16px calc(28px + env(safe-area-inset-bottom, 0px))" }}>{typed ? <PeopleSection title="This number">{typed.busy
    ? <div style={{ padding: "14px 0", fontSize: 13, color: T.inkFaint }}>Checking {peopleNumberShown(typed.e164)}…</div>
    : <PeopleRow person={{ name: typed.member ? (typed.member.name || "GLOOBAL user") : peopleNumberShown(typed.e164), numbers: [typed.e164], member: typed.member }} note={typed.member ? `On GLOOBAL · ${peopleNumberShown(typed.e164)}` : typed.failed ? "Couldn't check just now" : "Not on GLOOBAL yet"} last onPay={onPayId} onInvite={(p) => invite(p)} />}</PeopleSection> : null}{!q && <button
    type="button"
    data-testid="people-add-from-phone"
    onClick={pickerOk ? addFromPhone : undefined}
    disabled={!pickerOk}
    className="v2-tap"
    style={{ marginTop: 10, width: "100%", display: "flex", alignItems: "center", gap: 12, border: "none", borderRadius: 18, background: T.surface, boxShadow: T.shadowCard, padding: "13px 14px", textAlign: "left", cursor: pickerOk ? "pointer" : "default", fontFamily: T.fontBody }}
  ><span style={{ width: 40, height: 40, borderRadius: 12, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: `rgba(${T.accentDeepRgb},0.1)` }}><PplContactsIcon size={20} color={T.accent} /></span><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: pickerOk ? T.accent : T.inkSoft }}>Add from phone contacts</span><span style={{ display: "block", marginTop: 2, fontSize: 12, color: T.inkFaint }}>{pickerOk ? "Tick as many as you like — they stay on this phone" : "This browser can't open contacts — type a number above"}</span></span></button>}{recentShown.length > 0 && <div style={{ marginTop: 18 }}><div style={{ margin: "0 4px 8px", fontSize: 10.5, fontWeight: 800, letterSpacing: 1, textTransform: "uppercase", color: T.inkFaint }}>Paid recently</div><div data-testid="people-recent" style={{ display: "flex", gap: 14, overflowX: "auto", padding: "2px 4px 6px", scrollbarWidth: "none" }}>{recentShown.map((r) => <button
    key={r.id}
    type="button"
    aria-label={`Pay ${r.name}`}
    onClick={() => onPayId(r.id)}
    className="v2-tap"
    style={{ flexShrink: 0, width: 62, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, border: "none", background: "none", padding: 0, cursor: "pointer", fontFamily: T.fontBody }}
  ><PeopleAvatar name={r.name} flag={r.flag} member size={50} /><span style={{ maxWidth: 62, fontSize: 11.5, fontWeight: 700, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{String(r.name).split(/\s+/)[0]}</span></button>)}</div></div>}{onGloobal.length > 0 && <PeopleSection title="On GLOOBAL" count={onGloobal.length}>{onGloobal.map((p, i) => <PeopleRow key={p.numbers[0]} person={p} last={i === onGloobal.length - 1} onPay={onPayId} onInvite={invite} />)}</PeopleSection>}{notYet.length > 0 && <PeopleSection title="Invite to GLOOBAL" count={notYet.length}>{notYet.map((p, i) => <PeopleRow key={p.numbers[0]} person={p} last={i === notYet.length - 1} onPay={onPayId} onInvite={invite} />)}</PeopleSection>}{store.people.length === 0 && recent.length === 0 && !q && <div style={{ marginTop: 40, padding: "0 30px", textAlign: "center", fontSize: 13, lineHeight: 1.6, color: T.inkFaint }}>Add the people you pay. Those already on GLOOBAL get a Pay button; everyone else, an invite.</div>}{q && !typed && !recentShown.length && !onGloobal.length && !notYet.length && <div style={{ marginTop: 30, textAlign: "center", fontSize: 13, color: T.inkFaint }}>Nobody called “{query.trim()}” on your list</div>}</div></div>;
}
