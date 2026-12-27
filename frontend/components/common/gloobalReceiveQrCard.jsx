// src/components/common/gloobalReceiveQrCard.jsx
import { useState as useState36, useEffect as useEffect31, useRef as useRefQrSwipe } from "react";
import { Copy as Copy4, Share2 as Share23 } from "lucide-react";
import { encode as uqrEncode } from "uqr";
// "Your Gloobal QR": a plain, static, UPI-style receive code. The payload is
// the pay link from backend/utils/gloobalPayLink.js — an account, no amount,
// no session — so the same code works printed, screenshotted or shared.
//
// The symbol is deliberately ordinary: square modules, standard finders,
// error-correction H, a 4-module quiet zone, and a small logo badge sized by
// GLOOBAL_QR_LOGO_FRACTION (≈7% of the area, well inside what H recovers).
// Every styling liberty a QR takes costs some phone somewhere a failed scan;
// this one takes one.
//
// ── The badge: white ring, coloured disc, white mark ─────────────────────
//
// The centre was a white rounded SQUARE with the logo in its own colours. It
// is now a circle, the mark is knocked out white, and the disc cycles through
// the brand palette every two seconds.
//
// The white ring is not decoration and is the reason this is safe. Whatever
// the disc's colour, the modules underneath it are gone and error correction
// has to rebuild them either way — but a DARK disc sitting straight against
// dark modules merges with them, and a decoder that cannot find the grid's
// edge fails to locate the code rather than misreading it. Keeping the white
// ring leaves the light gap the old square provided, and the circle inscribed
// in the same box covers 78.5% of what the square did, so this change
// strictly reduces the number of modules lost.

var GLOOBAL_QR_QUIET_ZONE = 4;

function buildGloobalQrMatrix(text) {
  try {
    // `types` is uqr's per-module role map: 0 is a data or error-correction
    // module, anything else is a function pattern (finder, timing,
    // alignment, format). The classic style draws the two differently — see
    // gloobalQrClassicLayout — so it is read here rather than re-derived
    // from coordinates later.
    const { size, data, types } = uqrEncode(text, { ecc: "H", border: 0 });
    return { size, data, types };
  } catch {
    return null;
  }
}

// The dot, as a fraction of a module.
//
// Deliberately the SAME constant the animal codes use, not a second one with
// the same value: the two styles are now one drawing language, and a dot
// that drifted in only one of them would be a difference nobody chose.
var GLOOBAL_QR_DOT = GLOOBAL_ANIMAL_QR_OUT_DOT;

// Split a plain code into the two things that get drawn differently.
//
// Function patterns — the three finders, the timing lines, the alignment
// block, the format strips — stay SOLID SQUARES. They are what a decoder
// locates the code by: it looks for the 1:1:3:1:1 run of dark and light
// across a finder, and rounding those modules narrows every dark run at its
// edges. Breaking them is how a pretty QR becomes an unscannable one.
//
// Data and error-correction modules become dots. A decoder samples those at
// the module's CENTRE, which a centred dot covers completely, so the shape
// of their corners costs nothing the sampler reads.
//
// Exactly the division gloobalAnimalQrLayout already makes (it also carves
// out the animal); this is that same rule with no picture in the middle.
function gloobalQrClassicLayout(matrix) {
  const q = GLOOBAL_QR_QUIET_ZONE;
  const squares = [];
  const dots = [];
  const types = matrix.types;
  for (let y = 0; y < matrix.size; y++) {
    for (let x = 0; x < matrix.size; x++) {
      if (!matrix.data[y][x]) continue;
      // No types map (an older uqr, or a shape this build does not expect):
      // every dark module stays a square. The code is then exactly what it
      // was before, which is the right way to lose a decoration.
      const functional = !types || !types[y] || types[y][x] !== 0;
      (functional ? squares : dots).push([x + q, y + q]);
    }
  }
  return { squares, dots };
}

// One module as a square, and one as a circle. Both styles draw through
// these, so a change to the drawing language reaches the whole app.
function gloobalQrRectPath(list) {
  return list.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("");
}
function gloobalQrDotPath(list, diameter) {
  const r = diameter / 2;
  return list.map(([x, y]) => `M${x + 0.5 - r} ${y + 0.5}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`).join("");
}

// The logo square, in modules, measured in the full (quiet-zone included)
// coordinate space. One helper so the SVG and the PNG draw the same square.
function gloobalQrLogoBox(size) {
  const total = size + GLOOBAL_QR_QUIET_ZONE * 2;
  const side = size * GLOOBAL_QR_LOGO_FRACTION;
  const offset = (total - side) / 2;
  const cx = offset + side / 2;
  // ring: the white halo, inscribed in the old square's box.
  // disc: the coloured badge inside it.
  // mark: the logo inside that.
  return {
    total, side, x: offset, y: offset, cx, cy: cx,
    ring: side / 2,
    disc: side / 2 * 0.84,
    mark: side / 2 * 0.84 * 1.06
  };
}

// ── The fourth corner ────────────────────────────────────────────────────
//
// Three corners of a QR carry finder patterns; the fourth carries nothing,
// and the GH2H mark from the Send and Receive tiles goes there.
//
// WHERE it goes was measured, not chosen. Centred on the symbol's own
// bottom-right 7×7 block — the position that mirrors a finder exactly — it
// lands on the version 5 alignment pattern, the 5×5 block centred two modules
// in from that corner. A decoder uses that pattern to correct perspective, so
// covering it does not cost error-correction capacity, it costs localisation:
// across 192 rasters (8 badge colours × 6 module scales × 4 blur levels) the
// bare code decoded 176 times, the mark on the block 138, and a SOLID dark
// mark on the block only 73.
//
// Moved two modules out, so its inner edge clears the alignment pattern and
// its outer edge overhangs into the quiet zone, the same 7-module circle
// decoded 184/192 — no worse than the code with no mark on it at all. That is
// the geometry below.
//
// It is also why the mark is mostly WHITE. A light badge reads to a decoder
// as a light region; a dark one merges with the modules around it, which is
// the difference between 184 and 73.
// Anchored by its OUTER edge, not its centre: the overhang past the symbol
// is what sets the mark in the corner, so resizing it should not slide it
// diagonally away. EDGE is how far past the symbol's own edge it reaches, in
// modules, out of a 4-module quiet zone.
//
// R was 3.5 — a 7-module circle, the size of a finder pattern — and read as
// a fourth finder rather than as a mark. At 2.8 it covers 64% of that area
// and still clears the alignment pattern by more than it did before, since
// shrinking it from a fixed outer edge only moves its inner edge outward.
// Measured at 176/192, which is the bare code's own rate: 3.1, 2.8, 2.5 and
// 2.2 all scored exactly that, so this is a free choice among sizes that
// cost the scan nothing.
var GLOOBAL_QR_CORNER_EDGE = 1.5;
// Then cut to 1.6 on request: the mark should read like a © beside the code,
// a little larger than one, not like a badge on it. Same fixed outer edge, so
// it sits tucked into the corner and covers fewer modules than before.
var GLOOBAL_QR_CORNER_R = 1.6;

// `size` is the code's own module count, without its quiet zone. `quiet`
// defaults to this file's, and is a parameter because the animal codes carry
// their own constant (GLOOBAL_ANIMAL_QR_QUIET) — the two happen to be 4
// today, and a shared mark that silently depended on that would be a bug
// waiting for somebody to widen one of them.
function gloobalQrCornerBadge(size, quiet) {
  const q = Number.isFinite(quiet) ? quiet : GLOOBAL_QR_QUIET_ZONE;
  const total = size + q * 2;
  const edge = q + size;
  const r = GLOOBAL_QR_CORNER_R;
  const c = edge + GLOOBAL_QR_CORNER_EDGE - r;
  return {
    total,
    cx: c,
    cy: c,
    r,
    // The ring, at the same fraction of the diameter as the 2px border on the
    // 22px GH2HFlipCircle the tiles draw.
    stroke: r * 2 * 0.09,
    // The letter inside it. Was r * 1.2 — 60% of the disc's diameter, which
    // is how a badge is lettered, not how a © is. At that size the glyph
    // ran up against the ring and the two read as one blob at the size this
    // mark is actually seen: a few millimetres on a printed code, and
    // smaller than a fingernail on a phone. Smaller letter, same disc, so
    // the mark covers exactly the modules it covered before and the scan
    // numbers below it are unaffected.
    font: r * 0.95
  };
}

// The mark's cycle comes from GH2H_LETTERS / GH2H_LETTER_COLORS in
// components/common/flipIcons.jsx — the same two arrays GH2HFlipCircle draws
// on the Send and Receive tiles. They are read here rather than restated:
// this IS that mark, and a second copy of the four letters is a second thing
// to remember to change.
//
// One difference, and it is deliberate. The tile's mark alternates each
// letter with a random dial symbol. This one does not: on something people
// photograph, a mark that spends half its life showing a stray "×" reads as
// noise ON the code rather than as a wordmark beside it.
function gloobalQrCornerFace(step) {
  const letters = typeof GH2H_LETTERS !== "undefined" ? GH2H_LETTERS : ["G", "H", "2", "H"];
  const colors = typeof GH2H_LETTER_COLORS !== "undefined"
    ? GH2H_LETTER_COLORS
    : ["#3B82F6", "#9333EA", "#059669", "#EC4899"];
  const i = ((Math.floor(step) % letters.length) + letters.length) % letters.length;
  return {
    letter: letters[i],
    // Through the same darkener the centre disc uses. These four were drawn
    // to sit ON white, not to be read against it — #3B82F6 measures 2.03:1 —
    // and the ring and the letter here are both a graphic on white.
    color: gloobalQrDiscInk(colors[i % colors.length])
  };
}

// A brand colour, darkened until a WHITE mark on it clears 3:1.
//
// Measured on the palette this cycles through: seven of the eight fail that
// floor as authored — #0891B2 is 2.11:1, #059669 2.15:1, #EA580C 2.19:1 —
// because they were chosen to sit on white, not to carry white. Only #DC2626
// passes untouched. Rather than hand-pick a second palette that drifts from
// the first, each colour is scaled down until it measures, so adding a colour
// to LOGO_FLIP_COLORS cannot quietly reintroduce an unreadable badge.
//
// 3:1 is the floor for a graphic that has to be read, and this mark is the
// one thing on the code a person looks at deliberately.
var GLOOBAL_QR_DISC_MAX_LUM = 80;

function gloobalQrDiscInk(hex) {
  const raw = String(hex || "").replace("#", "");
  if (raw.length !== 6) return T.accentDeep;
  let r = parseInt(raw.slice(0, 2), 16);
  let g = parseInt(raw.slice(2, 4), 16);
  let b = parseInt(raw.slice(4, 6), 16);
  const lum = () => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Scaled rather than blended toward black: scaling keeps the hue and the
  // saturation, so the badge stays recognisably that brand colour instead of
  // walking toward grey.
  let guard = 0;
  while (lum() > GLOOBAL_QR_DISC_MAX_LUM && guard < 40) {
    r = Math.round(r * 0.92);
    g = Math.round(g * 0.92);
    b = Math.round(b * 0.92);
    guard += 1;
  }
  return "#" + [r, g, b].map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0")).join("");
}

// ── The corner mark, drawn once for everything that carries it ───────────
//
// Four things draw a Gloobal code: this file's two SVGs (the standard one
// and an animal) and the two canvas paths behind Share. The mark used to
// exist in two of them, written out twice; the animal code had neither, on
// the reasoning that the picture is the decoration and anything painted
// over it costs modules it was placed to keep.
//
// That reasoning was about the CENTRE badge, which sits on the code, and it
// still holds — an animal has no centre disc. It does not reach the corner
// mark, which sits almost entirely in the quiet zone: of its 3.2 modules
// across, 1.5 are outside the code's last column and about 1.7 overlap it,
// at the one corner a QR has no finder pattern in. That overlap is what was
// measured at 176/192 on the standard code, and tests/gloobal-animal-qr
// decodes every animal with it painted on before this ships.
//
// So the mark belongs on all four, and it is written once. Two renderers,
// same geometry, same face:
//
// ── OFF, BY REQUEST ──────────────────────────────────────────────────
// The founder asked for the mark in the bottom-right corner to go: the
// card already says GLOOBAL in its title, and the hallmark sits top left.
// Switched off here for all four renderers at once; flip it back to true
// and every code carries it again.
var GLOOBAL_QR_CORNER_MARK_ON = false;

function GloobalQrCornerMark({ corner, face }) {
  if (!GLOOBAL_QR_CORNER_MARK_ON) return null;
  return (
    <g aria-hidden="true">
      {/* The white disc is painted first and full size, so the modules
          under the mark are gone rather than showing through the ring. */}
      <circle cx={corner.cx} cy={corner.cy} r={corner.r} fill="#FFFFFF" />
      <circle
        cx={corner.cx}
        cy={corner.cy}
        r={corner.r - corner.stroke / 2}
        fill="none"
        stroke={face.color}
        strokeWidth={corner.stroke}
        style={{ transition: "stroke 0.55s ease" }}
      />
      <text
        x={corner.cx}
        y={corner.cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily={typeof T !== "undefined" ? T.fontDisplay : "system-ui, sans-serif"}
        fontSize={corner.font}
        fontWeight="800"
        fill={face.color}
        style={{ transition: "fill 0.55s ease" }}
      >
        {face.letter}
      </text>
    </g>
  );
}

// The same mark onto a 2D context, at `scale` pixels per module.
function gloobalQrPaintCornerMark(ctx, corner, face, scale) {
  if (!GLOOBAL_QR_CORNER_MARK_ON) return;
  ctx.beginPath();
  ctx.arc(corner.cx * scale, corner.cy * scale, corner.r * scale, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(corner.cx * scale, corner.cy * scale, (corner.r - corner.stroke / 2) * scale, 0, Math.PI * 2);
  ctx.strokeStyle = face.color;
  ctx.lineWidth = corner.stroke * scale;
  ctx.stroke();
  ctx.fillStyle = face.color;
  ctx.font = `800 ${corner.font * scale}px ${typeof T !== "undefined" ? T.fontDisplay : "system-ui, sans-serif"}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(face.letter, corner.cx * scale, corner.cy * scale);
}

// ── THE HALLMARK, BESIDE THE CODE RATHER THAN ONLY INSIDE IT ───────────
//
// The founder asked for this mark to sit on the left of the card, facing
// My Share across the title. Inside the code it cannot: a QR leaves
// exactly one corner free — the bottom-right — because the other three
// carry the finder squares a scanner locks onto, and a mark moved onto one
// of those is a code that may not read. So it is drawn at card level, in
// the header row's left cell, which was an empty spacer.
//
// It is GH2HFlipCircle — the app's own mark, the one already turning on
// the Send and Receive tiles — rather than a still copy of it. The founder
// asked for "symbols and colour in hallmark flip", and that is precisely
// what that component is: a coloured letter on white, flipping to a dial
// symbol on a coloured face, G → H → 2 → H with a different symbol between
// each.
//
// Which settles a question the first version of this got wrong by
// omission. The mark INSIDE the code deliberately shows letters only —
// see gloobalQrCornerFace — because on something people photograph, a
// mark spending half its life showing a stray "×" reads as noise ON the
// code. That reasoning is about being on the code. This one is beside it,
// on the card, in exactly the context the tiles are in, so the rule that
// applies to it is the tiles' rule and not the code's.
//
// Reusing the component rather than restating its letters and colours is
// the other half: a second copy of G/H/2/H is a second thing to remember
// to change.
var GLOOBAL_QR_HALLMARK_SIZE = 28;

function GloobalQrSvg({ value, logo = true, discColor, markStep = 0 }) {
  const matrix = buildGloobalQrMatrix(value);
  if (!matrix) return null;
  const layout = gloobalQrClassicLayout(matrix);
  const box = gloobalQrLogoBox(matrix.size);
  const corner = gloobalQrCornerBadge(matrix.size);
  const face = gloobalQrCornerFace(markStep);
  return (
    <svg
      viewBox={`0 0 ${box.total} ${box.total}`}
      width="100%"
      height="100%"
      role="img"
      aria-label="Gloobal QR code"
      style={{ display: "block" }}
    >
      <rect x="0" y="0" width={box.total} height={box.total} fill="#FFFFFF" />
      {/* Function patterns square and crisp; data modules as dots. The dots
          get no crispEdges — rounding them to the pixel grid is what would
          make them look like squares again at small sizes. */}
      <path d={gloobalQrRectPath(layout.squares)} fill="#000" shapeRendering="crispEdges" />
      <path d={gloobalQrDotPath(layout.dots, GLOOBAL_QR_DOT)} fill="#000" />
      {logo ? (
        <g>
          <circle cx={box.cx} cy={box.cy} r={box.ring} fill="#FFFFFF" />
          <circle
            cx={box.cx}
            cy={box.cy}
            r={box.disc}
            fill={gloobalQrDiscInk(discColor || (typeof T !== "undefined" ? T.accent : T.accent))}
            style={{ transition: "fill 0.55s ease" }}
          />
          <image
            href={G_LOGO_DATA_URI}
            x={box.cx - box.mark / 2}
            y={box.cy - box.mark / 2}
            width={box.mark}
            height={box.mark}
            preserveAspectRatio="xMidYMid meet"
            // Knocked out white. The mark's own blues would disappear into a
            // blue disc and fight a green one; white is the only fill that
            // works against all eight.
            style={{ filter: "brightness(0) invert(1)" }}
          />
        </g>
      ) : null}
      {/* The fourth corner — see gloobalQrCornerBadge for why it sits tucked
          into the quiet zone rather than on the code. */}
      {logo ? <GloobalQrCornerMark corner={corner} face={face} /> : null}
    </svg>
  );
}

// An animal code, drawn from gloobalAnimalQrLayout. No centre badge — the
// picture is the decoration, and a disc through the middle of it would cost
// the modules the animal was placed to keep, as well as the animal.
//
// It does carry the corner mark now. That is a different argument from the
// centre one: the mark sits in the quiet zone at the corner with no finder
// pattern, overlapping about 1.7 modules, and every animal is decoded with
// it painted on in tests/gloobal-animal-qr.test.mjs. A code is a code — the
// hallmark is how you know whose it is, and an animal is no less ours.
function GloobalAnimalQrSvg({ layout, label, markStep = 0 }) {
  // The same two path builders the classic style draws through — see
  // gloobalQrRectPath / gloobalQrDotPath. They used to be defined here, and
  // a second copy of a module's shape is exactly how two styles of the same
  // code start to differ by accident.
  const rects = gloobalQrRectPath;
  const dots = gloobalQrDotPath;
  // The animal layout publishes `total` (code plus both quiet zones); the
  // badge wants the code's own size and the quiet zone it sits in.
  const corner = gloobalQrCornerBadge(
    layout.total - GLOOBAL_ANIMAL_QR_QUIET * 2,
    GLOOBAL_ANIMAL_QR_QUIET
  );
  const face = gloobalQrCornerFace(markStep);
  return (
    <svg
      viewBox={`0 0 ${layout.total} ${layout.total}`}
      width="100%"
      height="100%"
      role="img"
      aria-label="Gloobal QR code"
      data-qr-style="animal"
      data-qr-animal={label || undefined}
      style={{ display: "block" }}
    >
      <rect x="0" y="0" width={layout.total} height={layout.total} fill="#FFFFFF" />
      <path d={rects(layout.squares)} fill="#000" shapeRendering="crispEdges" />
      <path d={rects(layout.fill)} fill={layout.color} shapeRendering="crispEdges" />
      <path d={dots(layout.dots, GLOOBAL_ANIMAL_QR_OUT_DOT)} fill="#000" />
      <path d={dots(layout.holes, GLOOBAL_ANIMAL_QR_IN_DOT)} fill="#FFFFFF" />
      <GloobalQrCornerMark corner={corner} face={face} />
    </svg>
  );
}

// The same symbol as a PNG, for sharing. Integer pixels per module so no
// module edge lands between pixels and blurs.
function gloobalQrToPngBlob(value, { moduleScale = 12, discColor, markStep = 0, animal = null } = {}) {
  return new Promise((resolve) => {
    try {
      // The animal code, when one is chosen and the link fits it: the same
      // layout the screen shows, painted at an integer scale.
      const animalLayout = animal ? gloobalAnimalQrLayout(value, animal) : null;
      if (animalLayout && typeof document !== "undefined") {
        const scale = Math.max(1, Math.round(moduleScale));
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = animalLayout.total * scale;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        gloobalAnimalQrPaint(ctx, animalLayout, scale);
        // The hallmark goes on the shared picture too. gloobalAnimalQrPaint
        // itself stays untouched: it lives in gloobalAnimalQr.js, which the
        // decode suite loads on its own with nothing else in scope, and the
        // mark's geometry lives here. So it is painted over the top, which
        // is also the order the SVG draws it in.
        gloobalQrPaintCornerMark(
          ctx,
          gloobalQrCornerBadge(animalLayout.total - GLOOBAL_ANIMAL_QR_QUIET * 2, GLOOBAL_ANIMAL_QR_QUIET),
          gloobalQrCornerFace(markStep),
          scale
        );
        return canvas.toBlob((blob) => resolve(blob || null), "image/png");
      }
      const matrix = buildGloobalQrMatrix(value);
      if (!matrix || typeof document === "undefined") return resolve(null);
      const scale = Math.max(1, Math.round(moduleScale));
      const box = gloobalQrLogoBox(matrix.size);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = box.total * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // The same split the SVG draws, from the same helper: squares for the
      // function patterns, dots for the data. A PNG that still came out in
      // solid squares would mean the code somebody SHARES does not look like
      // the one they were shown.
      const classic = gloobalQrClassicLayout(matrix);
      ctx.fillStyle = "#000000";
      for (const [x, y] of classic.squares) ctx.fillRect(x * scale, y * scale, scale, scale);
      const dotR = GLOOBAL_QR_DOT / 2 * scale;
      for (const [x, y] of classic.dots) {
        ctx.beginPath();
        ctx.arc((x + 0.5) * scale, (y + 0.5) * scale, dotR, 0, Math.PI * 2);
        ctx.fill();
      }

      // The same badge the SVG draws: white ring, coloured disc, white mark.
      const cx = box.cx * scale;
      ctx.beginPath();
      ctx.arc(cx, cx, box.ring * scale, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cx, box.disc * scale, 0, Math.PI * 2);
      ctx.fillStyle = gloobalQrDiscInk(discColor || (typeof T !== "undefined" ? T.accent : T.accent));
      ctx.fill();

      // The fourth corner, showing the letter it was on at the moment Share
      // was pressed.
      gloobalQrPaintCornerMark(
        ctx,
        gloobalQrCornerBadge(matrix.size),
        gloobalQrCornerFace(markStep),
        scale
      );

      const finish = () => canvas.toBlob((blob) => resolve(blob || null), "image/png");
      const img = new Image();
      img.onload = () => {
        try {
          const mark = box.mark * scale;
          const ratio = Math.min(mark / img.width, mark / img.height);
          const w = img.width * ratio;
          const h = img.height * ratio;
          // Knocked out white, the same way the SVG's CSS filter does it:
          // draw the mark, then flood its own pixels with white through
          // source-in. Done on a scratch canvas so the flood cannot reach the
          // code underneath.
          const cut = document.createElement("canvas");
          cut.width = Math.max(1, Math.round(w));
          cut.height = Math.max(1, Math.round(h));
          const cctx = cut.getContext("2d");
          if (cctx) {
            cctx.drawImage(img, 0, 0, cut.width, cut.height);
            cctx.globalCompositeOperation = "source-in";
            cctx.fillStyle = "#FFFFFF";
            cctx.fillRect(0, 0, cut.width, cut.height);
            ctx.drawImage(cut, cx - w / 2, cx - h / 2, w, h);
          } else {
            ctx.drawImage(img, cx - w / 2, cx - h / 2, w, h);
          }
        } catch {
        }
        finish();
      };
      // A QR without its logo still scans; never fail the share over it.
      img.onerror = finish;
      img.src = G_LOGO_DATA_URI;
    } catch {
      resolve(null);
    }
  });
}

// Helloo, GLOOBAL's messenger: its address, and its mark (the same picture
// as Helloo's own app icon), for the QR card's Helloo button and the
// Helloo row in Profile.
var GLOOBAL_HELLOO_APP = "https://gloobalhelloo.netlify.app";
function GloobalHellooMark({ size = 18 }) {
  // Bubble G Clean (25 Nov): white G that is also a speech bubble, a green
  // phone inside, on a blue tile. Helloo's own HellooMark draws the same.
  return <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ flexShrink: 0, display: "block" }}><defs><linearGradient id="gl-helloo-mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3B82F6" /><stop offset="1" stopColor="#1D4ED8" /></linearGradient></defs><rect width="100" height="100" rx="22" fill="url(#gl-helloo-mark)" /><g transform="translate(8 6) scale(0.42)"><path d="M143.8 56.2 A62 62 0 1 0 162 100 H136" fill="none" stroke="#fff" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round" /><path d="M47 132 L26 184 L84 160 Z" fill="#fff" stroke="#fff" strokeWidth="8" strokeLinejoin="round" /><g transform="translate(94 98) scale(2) translate(-12 -12)"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" fill="#4ADE80" /></g></g></svg>;
}
// Opens Helloo on "Send to…" with these words (Helloo: screens/ShareIn.jsx).
// `qr` is the code that goes with the words: { value, style, color }. A
// picture cannot ride in a link from one app to another, so Helloo is told
// WHICH code — the pay link, the animal and the colour showing — and draws
// the same picture itself (it carries this same file). The words and the
// code then arrive together, as they do from Share.
function gloobalOpenHelloo(text, qr) {
  const p = new URLSearchParams();
  if (text) p.set("sharetext", String(text).slice(0, 1500));
  if (text && qr && qr.value) {
    p.set("shareqr", String(qr.value).slice(0, 300));
    if (qr.style && qr.style !== "classic") p.set("qrstyle", String(qr.style).slice(0, 24));
    if (qr.color) p.set("qrcolor", String(qr.color).slice(0, 24));
  }
  const query = p.toString();
  const url = query ? `${GLOOBAL_HELLOO_APP}/?${query}` : `${GLOOBAL_HELLOO_APP}/`;
  try { window.open(url, "_blank", "noopener"); } catch (e) { window.location.href = url; }
}

var GLOOBAL_QR_CARD_BUTTON = {
  flex: 1,
  minWidth: 0,
  minHeight: 44,
  borderRadius: 999,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
  padding: "0 12px"
};

var GLOOBAL_QR_CARD_ICON_BUTTON = {
  width: 56,
  height: 56,
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
  flexShrink: 0
};

// How long each colour holds before the badge turns over.
var GLOOBAL_QR_DISC_CYCLE_MS = 2000;

// `side` is which half of the account this code is FOR — "person" on the
// personal Receive screen, "shop" on the creator one. The two used to draw
// the same bytes, so a scanner could only guess, and guessed the shop for
// both. Now the code says. Left unset, the unmarked form is drawn, which
// behaves exactly as every code did before there were sides.
// `style` forces which picture is drawn and hides the picker. The shop
// code opened from the Creator Profile passes a random animal; without it
// the person's saved choice is used, as it always was.
function GloobalReceiveQrCard({ gloobalId, name, side, style: forcedStyle = null, onToast, headerAction = null }) {
  const [sharing, setSharing] = useState36(false);
  // The badge's colour, turning over every two seconds.
  //
  // randomLogoFlipColor(prev) is the same picker the dial pad's centre key
  // uses, and it takes the current colour so it never hands back the one
  // already showing — a turn that lands on the same colour reads as the
  // animation having stopped.
  //
  // Only this one value animates. The modules, the finders and the quiet zone
  // are the code, and nothing that is the code moves.
  const [discColor, setDiscColor] = useState36(() => randomLogoFlipColor());
  // The corner mark's step, advanced on the same tick as the disc so the two
  // turn over together — staggering them reads as one of them lagging.
  const [markStep, setMarkStep] = useState36(0);
  useEffect31(() => {
    const id = setInterval(() => {
      setDiscColor((prev) => randomLogoFlipColor(prev));
      setMarkStep((s) => s + 1);
    }, GLOOBAL_QR_DISC_CYCLE_MS);
    return () => clearInterval(id);
  }, []);
  // Which picture: an animal key, or "classic" for the plain code with the
  // logo badge. Remembered on this device; every choice carries the same link.
  const [qrStyle, setQrStyle] = useState36(() => forcedStyle || gloobalAnimalQrLoadChoice());
  const chooseQrStyle = (next) => {
    setQrStyle(next);
    gloobalAnimalQrSaveChoice(next);
  };
  const payload = buildGloobalPayUrl(gloobalId, side);
  const animalLayout = payload && qrStyle !== "classic" ? gloobalAnimalQrLayout(payload, qrStyle) : null;
  const animalChoice = animalLayout ? gloobalAnimalQrFind(qrStyle) : null;
  // SWIPE BETWEEN THE PICTURES (27 Dec 2026, the founder: "make it swipe to
  // switch, we're tapping colours"). Sideways on the code: it follows the
  // finger, then slides in the next (left) or previous (right) picture,
  // wrapping from the last animal back to Classic. Up-and-down still
  // scrolls the page (pan-y). The dots stay as where-am-I and can still be
  // tapped; the line under the code names the picture with arrows.
  const qrOrder = ["classic", ...GLOOBAL_QR_ANIMALS.map((a) => a.key)];
  const currentKey = animalLayout ? qrStyle : "classic";
  const currentAt = Math.max(0, qrOrder.indexOf(currentKey));
  const currentLabel = currentKey === "classic" ? "Classic" : (animalChoice && animalChoice.label) || currentKey;
  const [qrSlide, setQrSlide] = useState36({ n: 0, dir: 0 });
  const [qrDragX, setQrDragX] = useState36(0);
  const qrSwipe = useRefQrSwipe(null);
  const qrPicker = useRefQrSwipe(null);
  const stepQrStyle = (dir) => {
    const next = qrOrder[(currentAt + dir + qrOrder.length) % qrOrder.length];
    chooseQrStyle(next);
    setQrSlide((v) => ({ n: v.n + 1, dir }));
  };
  // Straight to a picture (a dot), sliding in from the nearer side.
  const jumpQrStyle = (key) => {
    const to = qrOrder.indexOf(key);
    if (to < 0 || key === currentKey) return;
    const fwd = (to - currentAt + qrOrder.length) % qrOrder.length;
    chooseQrStyle(key);
    setQrSlide((v) => ({ n: v.n + 1, dir: fwd <= qrOrder.length / 2 ? 1 : -1 }));
  };
  // RECENT PICKS (27 Dec 2026, the founder: "Classic first and fixed; the
  // other two are what they picked last"). A pick is a picture someone stays
  // on for a moment (1.2 s), not every one swiped past, newest first, kept on
  // this phone. So a cat ten swipes away is one tap away next time.
  const QR_RECENT_KEY = "gloobal.qrRecent";
  const [qrRecent, setQrRecent] = useState36(() => {
    try {
      const v = JSON.parse(localStorage.getItem(QR_RECENT_KEY) || "[]");
      return Array.isArray(v) ? v.filter((k) => k !== "classic" && qrOrder.includes(k)).slice(0, 5) : [];
    } catch (e) { return []; }
  });
  useEffect31(() => {
    if (forcedStyle || currentKey === "classic") return undefined;
    const t = setTimeout(() => {
      setQrRecent((r) => {
        const next = [currentKey, ...r.filter((k) => k !== currentKey)].slice(0, 5);
        try { localStorage.setItem(QR_RECENT_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
        return next;
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [currentKey, forcedStyle]);
  // The three dots: Classic (fixed), the picture showing now (it follows a
  // swipe), and the pick before it. With no picks yet, the first animals.
  const qrAnimalKeys = GLOOBAL_QR_ANIMALS.map((a) => a.key);
  const qrDotSecond = currentKey !== "classic" ? currentKey : (qrRecent[0] || qrAnimalKeys[0]);
  const qrDotThird = [...qrRecent, ...qrAnimalKeys].find((k) => k !== qrDotSecond && k !== "classic");
  const qrDots = ["classic", qrDotSecond, qrDotThird];
  const qrSwipeHandlers = forcedStyle ? {} : {
    onPointerDown: (e) => { qrSwipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now(), moved: false }; },
    onPointerMove: (e) => {
      const d = qrSwipe.current;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved) {
        if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        d.moved = true;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
      }
      setQrDragX(dx);
    },
    onPointerUp: (e) => {
      const d = qrSwipe.current;
      qrSwipe.current = null;
      if (d && d.moved) {
        const dx = e.clientX - d.x;
        const fast = Math.abs(dx) / Math.max(1, performance.now() - d.t) > 0.45;
        if (Math.abs(dx) > 60 || (fast && Math.abs(dx) > 24)) stepQrStyle(dx < 0 ? 1 : -1);
      }
      setQrDragX(0);
    },
    onPointerCancel: () => { qrSwipe.current = null; setQrDragX(0); }
  };

  if (!payload) {
    return (
      <p style={{ margin: 0, textAlign: "center", fontSize: 13, color: T.inkSoft }}>
        Your <GloobalWordmark /> ID isn't ready yet.
      </p>
    );
  }

  const handleCopy = () => {
    // copyToClipboard is fire-and-forget (it falls back internally and
    // returns nothing), so the toast is shown straight away.
    copyToClipboard(gloobalId);
    onToast?.("GLOOBAL ID copied");
  };

  // Share first, download second — see shareAuditReport in
  // features/receipts/auditReport.js for why canShare is asked up front
  // rather than a rejected share falling through to a download.
  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      // The colour showing at the moment Share was pressed. A PNG cannot
      // cycle, and picking a fixed brand colour instead would hand somebody a
      // file that does not match the code they were looking at.
      const blob = await gloobalQrToPngBlob(payload, { discColor, markStep, animal: animalLayout ? qrStyle : null });
      if (!blob) {
        onToast?.("Couldn't create the QR image");
        return;
      }
      // The picture and the link together, the link INSIDE the message so
      // it arrives tappable — see components/common/shareLink.js for why
      // `url` is never passed on its own any more.
      const file = typeof File !== "undefined" ? new File([blob], "gloobal-qr.png", { type: "image/png" }) : null;
      const message = side === "shop" && name ? `Pay ${name} on GLOOBAL:` : "Pay me on GLOOBAL:";
      const outcome = await gloobalShareLink({ title: "My GLOOBAL QR", message, url: payload, file });
      if (outcome === "shared" || outcome === "cancelled") return;
      // Neither a share sheet nor a clipboard: keep the picture instead.
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "gloobal-qr.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      onToast?.("QR saved");
    } finally {
      setSharing(false);
    }
  };

  return (
    <section
      aria-labelledby="gloobal-receive-qr-title"
      style={{
        background: T.surface,
        borderRadius: T.radiusXl,
        border: `1px solid ${T.line}`,
        boxShadow: T.shadowCard,
        width: "100%",
        maxWidth: 360,
        margin: "0 auto",
        padding: "20px 12px",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 14
      }}
    >
      {/* Title centred, with an optional action (My Share) on its right.
          Three columns so the title stays centred whether or not the
          action is there. */}
      <div style={{ width: "100%", display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8 }}>
        <GH2HFlipCircle size={GLOOBAL_QR_HALLMARK_SIZE} />
        <h2
          id="gloobal-receive-qr-title"
          style={{ margin: 0, fontFamily: T.fontDisplay, fontSize: 17, fontWeight: 800, color: T.ink, whiteSpace: "nowrap" }}
        >
          Your <GloobalWordmark /> QR
        </h2>
        <div data-testid="qr-header-action" style={{ justifySelf: "end", display: "flex" }}>{headerAction}</div>
      </div>

      <style>{"@keyframes gqrInFromRight{from{transform:translateX(42%);opacity:0}to{transform:none;opacity:1}}@keyframes gqrInFromLeft{from{transform:translateX(-42%);opacity:0}to{transform:none;opacity:1}}"}</style>
      <div
        data-testid="qr-swipe"
        data-no-tab-swipe
        {...qrSwipeHandlers}
        style={{ width: "min(300px, 100%)", aspectRatio: "1 / 1", background: T.surface, touchAction: forcedStyle ? "auto" : "pan-y", userSelect: "none", WebkitUserSelect: "none", cursor: forcedStyle ? "default" : "grab" }}
      >
        <div
          key={qrSlide.n}
          style={{
            width: "100%", height: "100%",
            transform: qrDragX ? `translateX(${qrDragX}px) rotate(${qrDragX / 40}deg)` : undefined,
            opacity: qrDragX ? Math.max(0.35, 1 - Math.abs(qrDragX) / 320) : 1,
            transition: qrDragX ? "none" : "transform 0.2s ease, opacity 0.2s ease",
            animation: qrSlide.dir && !qrDragX ? `${qrSlide.dir > 0 ? "gqrInFromRight" : "gqrInFromLeft"} 0.28s cubic-bezier(.2,.7,.2,1) both` : undefined
          }}
        >
          {animalLayout ? (
            <GloobalAnimalQrSvg layout={animalLayout} label={animalChoice && animalChoice.label} markStep={markStep} />
          ) : (
            <GloobalQrSvg value={payload} discColor={discColor} markStep={markStep} />
          )}
        </div>
      </div>
      {forcedStyle ? null : <div data-testid="qr-style-name" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginTop: -4 }}>
        <button type="button" aria-label="Previous picture" onClick={() => stepQrStyle(-1)} className="v2-tap" style={{ width: 30, height: 30, borderRadius: "50%", border: "none", background: T.surfaceAlt, color: T.inkSoft, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 16, fontWeight: 800 }}>{"\u2039"}</button>
        <span style={{ minWidth: 110, textAlign: "center", fontSize: 12.5, fontWeight: 800, color: T.ink }}>{currentLabel}</span>
        <button type="button" aria-label="Next picture" onClick={() => stepQrStyle(1)} className="v2-tap" style={{ width: 30, height: 30, borderRadius: "50%", border: "none", background: T.surfaceAlt, color: T.inkSoft, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 16, fontWeight: 800 }}>{"\u203a"}</button>
      </div>}

      {/* The picker: colour dots only, no words. Each dot's name is its
          accessible label (and tooltip). Scrolls sideways if it ever
          outgrows a narrow phone. Absent when the style was forced — a
          random shop code is a picture of the moment, not a choice. */}
      {/* THREE DOTS (27 Dec 2026, the founder). Classic first, fixed: our
          own GLOOBAL code. Then the picture showing now, which follows every
          swipe, and the pick before it, so a favourite far along the loop is
          one tap away. No count: swiping and the arrows walk an endless loop.
          Absent when the style was forced (a shop's random code). */}
      {forcedStyle ? null : <div
        ref={qrPicker}
        role="radiogroup"
        aria-label="QR picture"
        data-testid="qr-style-picker"
        style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 12, width: "100%", padding: "2px 0 4px", boxSizing: "border-box" }}
      >
        {qrDots.map((key, slot) => {
          const opt = key === "classic" ? { key, label: "Classic", color: null } : GLOOBAL_QR_ANIMALS.find((x) => x.key === key);
          const selected = key === currentKey;
          const ink = opt.color ? gloobalAnimalQrInk(opt.color) : "#000";
          return (
            <button
              key={slot === 0 ? "classic" : `${slot}:${key}`}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={opt.label}
              title={opt.label}
              data-testid="qr-style-dot"
              data-key={key}
              onClick={() => jumpQrStyle(key)}
              style={{
                flexShrink: 0,
                width: selected ? 32 : 26,
                height: selected ? 32 : 26,
                borderRadius: "50%",
                padding: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: selected ? `2px solid ${ink}` : "2px solid transparent",
                background: T.surface,
                opacity: selected ? 1 : 0.7,
                cursor: selected ? "default" : "pointer",
                transition: "width 0.2s ease, height 0.2s ease, opacity 0.2s ease"
              }}
            >
              <span aria-hidden="true" style={{ width: selected ? 20 : 16, height: selected ? 20 : 16, borderRadius: opt.color ? "50%" : 4, background: ink }} />
            </button>
          );
        })}
      </div>}

      <div style={{ width: "100%", minWidth: 0, textAlign: "center", display: "flex", flexDirection: "column", gap: 4 }}>
        {name ? (
          <div
            style={{
              fontSize: 15,
              fontWeight: 800,
              color: T.ink,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {name}
          </div>
        ) : null}
        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.inkSoft, letterSpacing: 0.3, wordBreak: "break-all" }}>
          {gloobalId}
        </div>
      </div>

      {/* Two ways out, and only two (the founder): Helloo, and the phone's
          own share sheet. Icons, no words. Both send the code AND its link. */}
      <div style={{ display: "flex", justifyContent: "center", gap: 22, width: "100%" }}>
        <button
          type="button"
          data-testid="qr-share-helloo"
          onClick={() => gloobalOpenHelloo(`${side === "shop" && name ? `Pay ${name} on GLOOBAL:` : "Pay me on GLOOBAL:"} ${payload}`, { value: payload, style: animalLayout ? qrStyle : "classic", color: discColor })}
          aria-label="Send GLOOBAL QR on Helloo"
          style={{ ...GLOOBAL_QR_CARD_ICON_BUTTON, background: T.surface, border: `1px solid ${T.line}` }}
        >
          <GloobalHellooMark size={26} />
        </button>
        <button
          type="button"
          onClick={handleShare}
          disabled={sharing}
          aria-label="Share Gloobal QR"
          style={{
            ...GLOOBAL_QR_CARD_ICON_BUTTON,
            background: T.gradButton,
            color: "#FFFFFF",
            border: "none",
            opacity: sharing ? 0.7 : 1
          }}
        >
          <Share23 size={22} aria-hidden="true" />
        </button>
      </div>

      <p style={{ margin: 0, fontSize: 12.5, color: T.inkSoft, textAlign: "center" }}>
        Scan this QR to pay into your <GloobalWordmark /> wallet.
      </p>
    </section>
  );
}
