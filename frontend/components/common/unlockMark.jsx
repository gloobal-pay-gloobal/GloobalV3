// The face-and-fingerprint mark, shared by GLOOBAL and Helloo (14 Dec 2026).
//
// The founder chose it for Helloo's lock ("4 is better") and then asked for
// "something common or shared": one mark wherever either app asks for the
// phone's fingerprint or face. A fingerprint in a filled circle, inside
// Face ID's four corners, so both are on the screen at once and neither
// app has to guess which one this phone uses.
//
// Each app paints it in its own colours: GLOOBAL in the side's own gradient
// (violet for personal money, amber for the shop), Helloo in purple to pink.
// Helloo is built on top of GLOOBAL's bundle, so this one function is what
// both of them draw.
//
//   state  "ready" | "checking" (an arc turns round the circle) |
//          "failed" (red, one shake)
//   pin    no fingerprint or face on this phone: a lock, no corners — the
//          PIN is what opens it.
//   onClick  given: the circle is a button (try again). Not given: it is
//          only a picture, and the screen's own button does the asking.
import { Fingerprint as FingerprintUm, Lock as LockUm } from "lucide-react";

function GloobalUnlockMark({ state = "ready", pin = false, fill, edge, glow, size = 150, onClick, label = "Verify", testid }) {
  const checking = state === "checking";
  const failed = state === "failed";
  const red = (T && T.negative) || "#DC2626";
  const paint = failed ? `linear-gradient(145deg, ${red}, #9F1239)` : (fill || (T && T.gradPrimary) || "linear-gradient(145deg,#7C3AED,#DB2777)");
  const line = failed ? red : (edge || (T && T.accent) || "#7C3AED");
  const shine = failed ? red : (glow || line);
  const R = size + 28;
  const corner = (pos) => <span aria-hidden="true" style={{ position: "absolute", width: Math.round(size * 0.23), height: Math.round(size * 0.23), borderColor: line, borderStyle: "solid", borderWidth: 0, transition: "border-color .3s ease", ...pos }} />;
  const k = Math.max(3, Math.round(size / 38));
  const r = Math.round(size * 0.12);
  const icon = pin ? <LockUm size={Math.round(size * 0.41)} color="#fff" strokeWidth={1.6} /> : <FingerprintUm size={Math.round(size * 0.47)} color="#fff" strokeWidth={1.4} />;
  const face = { position: "relative", width: size, height: size, borderRadius: "50%", border: "none", padding: 0, background: paint, boxShadow: `0 18px 40px ${hexToRgba(shine, 0.35)}`, display: "flex", alignItems: "center", justifyContent: "center", transition: "background .3s ease" };
  return <div data-testid={testid} data-state={state} data-pin={pin ? "1" : "0"} className={failed ? "gloobal-unlock-anim" : undefined} style={{ position: "relative", padding: pin ? 0 : 10, animation: failed ? "gloobalUnlockShake .45s ease-in-out 1" : "none" }}>
    <style>{"@keyframes gloobalUnlockSpin{to{transform:rotate(360deg)}}@keyframes gloobalUnlockShake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-7px)}40%,80%{transform:translateX(7px)}}@media (prefers-reduced-motion: reduce){.gloobal-unlock-anim{animation:none!important}}"}</style>
    {pin ? null : <span data-testid={testid ? `${testid}-frame` : undefined}>{corner({ left: 0, top: 0, borderLeftWidth: k, borderTopWidth: k, borderTopLeftRadius: r })}{corner({ right: 0, top: 0, borderRightWidth: k, borderTopWidth: k, borderTopRightRadius: r })}{corner({ left: 0, bottom: 0, borderLeftWidth: k, borderBottomWidth: k, borderBottomLeftRadius: r })}{corner({ right: 0, bottom: 0, borderRightWidth: k, borderBottomWidth: k, borderBottomRightRadius: r })}</span>}
    <div style={{ position: "relative", width: R, height: R, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <svg aria-hidden="true" width={R} height={R} viewBox={`0 0 ${R} ${R}`} style={{ position: "absolute", inset: 0 }}>
        <circle cx={R / 2} cy={R / 2} r={(size + 20) / 2} fill="none" stroke={hexToRgba(shine, checking ? 0.14 : 0.09)} strokeWidth={checking ? 3 : 14} />
        {checking ? <circle data-testid={testid ? `${testid}-arc` : undefined} className="gloobal-unlock-anim" cx={R / 2} cy={R / 2} r={(size + 20) / 2} fill="none" stroke={line} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${Math.round(size * 0.87)} ${size * 3}`} style={{ transformOrigin: `${R / 2}px ${R / 2}px`, animation: "gloobalUnlockSpin 1.1s linear infinite" }} /> : null}
      </svg>
      {onClick
        ? <button type="button" data-testid={testid ? `${testid}-button` : undefined} onClick={onClick} disabled={checking} aria-label={checking ? "Checking it's you" : label} className="v2-tap" style={{ ...face, cursor: checking ? "default" : "pointer" }}>{icon}</button>
        : <div aria-hidden="true" style={face}>{icon}</div>}
    </div>
  </div>;
}
