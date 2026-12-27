// src/constants/theme.js
//
// ── ONE APP, TEN THEMES, TWO SIDES ─────────────────────────────────────
//
// Every colour the app draws comes through `T`. `T` used to be a plain
// object of fixed values; it is now a set of GETTERS over whichever
// palette is active, so a screen written as `color: T.accent` recolours
// itself the moment the palette changes, with no screen knowing about
// themes at all.
//
// A theme is a PAIR of palettes: one for the Personal side of the account
// and a different one for the Creator side. "Both at different themes, so
// the user will not get confused and during switch they understand." The
// two share paper and type; they differ in ink (accent, gradients, tints),
// in a slightly warmer paper on the Creator side, and in a woven texture
// on the Creator balance card. Green in / red out stays the rule on both.
//
// applyGloobalTheme(themeKey, side) swaps the active palette. App.jsx calls
// it at the top of its render from the saved theme and the active side,
// and again in an effect for the parts React cannot reach (the page
// background behind the app, the browser's theme-color).
var GLOOBAL_THEME_STATIC = {
  radiusXl: 28,
  radiusLg: 22,
  radiusMd: 16,
  radiusSm: 12,
  fontDisplay: "'Space Grotesk', ui-sans-serif, system-ui, sans-serif",
  fontBody: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif",
  // The GLOOBAL wordmark only. Kept separate from fontDisplay because the
  // wordmark is the one place that needs a genuine 800: Space Grotesk
  // (fontDisplay) tops out at 700, so an 800 asked for there quietly
  // renders as 700. Inter carries a real 800 face and is loaded alongside
  // Space Grotesk in index.html.
  fontWordmark: "Inter, 'Space Grotesk', ui-sans-serif, system-ui, sans-serif"
};

// Shared by every light palette: the two money colours and the soft tints
// behind them. Dark palettes brighten them so they still read on black.
var GLOOBAL_MONEY_LIGHT = { positive: "#0FA372", positiveSoft: "#E3F8EE", negative: "#E23F45", negativeSoft: "#FCEAEA" };
var GLOOBAL_MONEY_DARK = { positive: "#34D399", positiveSoft: "#113A2E", negative: "#FB7185", negativeSoft: "#3F1A24" };

// A palette. `accentRgb` and the other *Rgb fields are the same colours
// as "r,g,b" so a shadow or wash can be written rgba(${T.accentRgb},0.3)
// and follow the theme; the literal rgba(124,58,237,…) that used to sit in
// sixty places was the violet shadow under every button in every theme.
var GLOOBAL_CARD_TEXTURE = {
  creator: "repeating-linear-gradient(135deg, rgba(255,255,255,0.07) 0 2px, transparent 2px 9px)",
  personal: "radial-gradient(circle at 85% 20%, rgba(255,255,255,0.18), transparent 32%)"
};
function gloobalPalette(p) {
  const hexRgb = (hex) => {
    const h = String(hex).replace("#", "");
    return `${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)}`;
  };
  return Object.assign({
    lineSoft: p.dark ? "rgba(255,255,255,0.08)" : "rgba(21,19,42,0.06)",
    accentRgb: hexRgb(p.accent),
    accentDeepRgb: hexRgb(p.accentDeep || p.accent),
    inkRgb: hexRgb(p.ink),
    shadowCard: p.dark ? "0 6px 20px rgba(0,0,0,0.35)" : `0 6px 20px rgba(${hexRgb(p.accentDeep || p.accent)},0.07)`,
    shadowRaised: p.dark ? "0 14px 34px rgba(0,0,0,0.5)" : `0 14px 34px rgba(${hexRgb(p.accentDeep || p.accent)},0.16)`,
    shadowFloat: p.dark ? "0 20px 48px rgba(0,0,0,0.6)" : `0 20px 48px rgba(${hexRgb(p.ink)},0.24)`,
    gradButtonDisabled: p.dark ? "linear-gradient(135deg,#2A2748,#34304F)" : "linear-gradient(135deg,#D9D3F3,#E6DFF8)",
    navBg: p.surface,
    // The Creator side's balance card wears a fine diagonal weave; the
    // Personal side's is plain with a soft light in one corner. Drawn as
    // an overlay by the balance card (see Dashboard).
    cardTexture: GLOOBAL_CARD_TEXTURE[p.side === "creator" ? "creator" : "personal"],
    dark: false,
    side: "personal"
  }, p.dark ? GLOOBAL_MONEY_DARK : GLOOBAL_MONEY_LIGHT, p, p.dark ? {} : {
    // (21 Dec 2026) The founder: "White background is better than the one
    // we are following with themes, so keep all background white." Every
    // light theme keeps its colours (accent, cards, tints) on pure white
    // paper; dark themes stay dark.
    bg: "#FFFFFF"
  });
}

// The themes. Each is { key, name, tagline, personal, creator }.
//
// `family` is the theme's own small set of colours (four or five, all
// hex). The tiles, the flip faces and the profile rows used to pick from
// one shared rainbow whatever the theme, so Ocean showed pink and violet
// tiles, Ink showed pastels and Day's shop side mixed mint with gold. They
// pick from the active palette's family now (randomLogoFlipColor and gloobalFamilyColor in backend/utils/color.js), so every
// colour on a screen belongs to the theme it is in. Ink's family is greys:
// on Ink, money (green in, red out) is the only colour left.
var GLOOBAL_THEMES = {
  day: {
    key: "day", looks: { personal: "Violet", creator: "Amber gold" }, name: "Day", tagline: "White paper. Violet for your own money, amber-gold for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#F5F4FB", surface: "#FFFFFF", surfaceAlt: "#F3F1FA", surfaceSunk: "#EEEBF9",
      ink: "#15132A", inkSoft: "#6B6580", inkFaint: "#9C96AF", line: "#EAE6F7",
      accent: "#6D3AE8", accentDeep: "#3B1F9E", accent2: "#3B6EF5", accentSoft: "#F0EBFE",
      gradPrimary: "linear-gradient(135deg,#3B2BB8 0%,#6D3AE8 60%,#8F6BFF 100%)",
      gradWallet: "linear-gradient(150deg,#1E1760 0%,#3B2BB8 42%,#6D3AE8 78%,#9C7BFF 100%)",
      gradButton: "linear-gradient(135deg,#5B34E0 0%,#7A4DF2 100%)",
      family: ["#6D3AE8", "#3B6EF5", "#0891B2", "#A855F7", "#DB2777"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#FCF8F1", surface: "#FFFFFF", surfaceAlt: "#F7F1E4", surfaceSunk: "#F1E9D8",
      ink: "#22180C", inkSoft: "#746A58", inkFaint: "#A69C88", line: "#F0E8D6",
      accent: "#D98A00", accentDeep: "#7A4300", accent2: "#D7541A", accentSoft: "#FDF1DA",
      gradPrimary: "linear-gradient(135deg,#9A5200 0%,#D98A00 55%,#F4B53A 100%)",
      gradWallet: "linear-gradient(150deg,#4A1F00 0%,#8F4A00 40%,#D98A00 78%,#F6BE3B 100%)",
      gradButton: "linear-gradient(135deg,#C97800 0%,#EFA820 100%)",
      family: ["#D98A00", "#E4572E", "#0F9D8A", "#C2410C", "#B7791F"]})
  },
  // 0233: Lotus replaces Night. The founder: "Remove black theme, try
  // something better." Blush paper; the lotus's pink for your own money
  // and its leaf's green for the shop — one flower, two colours, so the
  // side you are on is plain and it still reads as one app. Anyone whose
  // saved theme was Night opens on Lotus (readGloobalThemePref).
  lotus: {
    key: "lotus", looks: { personal: "Lotus pink", creator: "Leaf green" }, name: "Lotus", tagline: "Blush paper. Lotus pink for your own money, leaf green for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#FBF2F6", surface: "#FFFFFF", surfaceAlt: "#F7E8EF", surfaceSunk: "#F2DFE8",
      ink: "#2A1220", inkSoft: "#7E5F6E", inkFaint: "#AE94A1", line: "#F1DCE6",
      accent: "#C2185B", accentDeep: "#7A0E3A", accent2: "#8E24AA", accentSoft: "#FCE4EE",
      gradPrimary: "linear-gradient(135deg,#7A0E3A 0%,#C2185B 58%,#EC6A9C 100%)",
      gradWallet: "linear-gradient(150deg,#4A0A27 0%,#8E1450 42%,#C2185B 78%,#EC6A9C 100%)",
      gradButton: "linear-gradient(135deg,#B0154F 0%,#E04A85 100%)",
      family: ["#C2185B", "#8E24AA", "#E8590C", "#D6336C", "#7B1FA2"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#F2F8F1", surface: "#FFFFFF", surfaceAlt: "#E6F1E4", surfaceSunk: "#DCEBD9",
      ink: "#12230F", inkSoft: "#5C7558", inkFaint: "#8FA58B", line: "#DCEAD8",
      accent: "#2E7D32", accentDeep: "#1B4D1F", accent2: "#C2185B", accentSoft: "#E3F2E1",
      gradPrimary: "linear-gradient(135deg,#1B4D1F 0%,#2E7D32 55%,#6CBF5E 100%)",
      gradWallet: "linear-gradient(150deg,#0E2A11 0%,#1B4D1F 42%,#2E7D32 78%,#6CBF5E 100%)",
      gradButton: "linear-gradient(135deg,#276B2B 0%,#43A047 100%)",
      family: ["#2E7D32", "#558B2F", "#00897B", "#827717", "#33691E"]})
  },
  // ── 0234: six more, all light, each a pair ─────────────────────────
  // The founder picked every one of them from the drawing. They join the
  // list after the original five; nothing about how a theme works changed.
  mehendi: {
    key: "mehendi", looks: { personal: "Henna", creator: "Mehendi olive" }, name: "Mehendi", tagline: "Henna paper. Henna red-brown for your own money, mehendi-leaf olive for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#FAF3EC", surface: "#FFFFFF", surfaceAlt: "#F4E7DA", surfaceSunk: "#EEDCCB",
      ink: "#2B160C", inkSoft: "#7D6252", inkFaint: "#AE9585", line: "#F0E2D4",
      accent: "#A2401C", accentDeep: "#5E200B", accent2: "#5F7A1E", accentSoft: "#FBE6DA",
      gradPrimary: "linear-gradient(135deg,#5E200B 0%,#A2401C 58%,#D9774A 100%)",
      gradWallet: "linear-gradient(150deg,#3A1306 0%,#6E2710 42%,#A2401C 78%,#D9774A 100%)",
      gradButton: "linear-gradient(135deg,#8E3517 0%,#C45A2C 100%)",
      family: ["#A2401C", "#C2410C", "#7C2D12", "#B45309", "#9F1239"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#F4F6EA", surface: "#FFFFFF", surfaceAlt: "#E9EDD8", surfaceSunk: "#E0E6CB",
      ink: "#1C2210", inkSoft: "#677055", inkFaint: "#99A186", line: "#E1E7CF",
      accent: "#5F7A1E", accentDeep: "#3A4C10", accent2: "#A2401C", accentSoft: "#ECF1D9",
      gradPrimary: "linear-gradient(135deg,#3A4C10 0%,#5F7A1E 55%,#9DB74A 100%)",
      gradWallet: "linear-gradient(150deg,#1F2A08 0%,#3A4C10 42%,#5F7A1E 78%,#9DB74A 100%)",
      gradButton: "linear-gradient(135deg,#526C18 0%,#7A9A2A 100%)",
      family: ["#5F7A1E", "#4D7C0F", "#A16207", "#65A30D", "#3F6212"]})
  },
  rajasthan: {
    key: "rajasthan", looks: { personal: "Indigo", creator: "Terracotta" }, name: "Rajasthan", tagline: "Sand paper. Indigo for your own money, terracotta for the shop: blue doors, clay walls.",
    personal: gloobalPalette({ side: "personal",
      bg: "#F7F3EA", surface: "#FFFFFF", surfaceAlt: "#EFE8D9", surfaceSunk: "#E8DFCC",
      ink: "#161A33", inkSoft: "#666A80", inkFaint: "#9A9DAE", line: "#EAE2D2",
      accent: "#2F3E9E", accentDeep: "#1A2363", accent2: "#C0582B", accentSoft: "#E6E9F8",
      gradPrimary: "linear-gradient(135deg,#1A2363 0%,#2F3E9E 58%,#6A7BE0 100%)",
      gradWallet: "linear-gradient(150deg,#0F1540 0%,#1A2363 42%,#2F3E9E 78%,#6A7BE0 100%)",
      gradButton: "linear-gradient(135deg,#283590 0%,#4757C2 100%)",
      family: ["#2F3E9E", "#1D4ED8", "#0E7490", "#4338CA", "#C0582B"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#FBF1EA", surface: "#FFFFFF", surfaceAlt: "#F5E4D7", surfaceSunk: "#EFD8C8",
      ink: "#2A170D", inkSoft: "#7C6152", inkFaint: "#AD9586", line: "#F1DFD2",
      accent: "#C0582B", accentDeep: "#7A3112", accent2: "#2F3E9E", accentSoft: "#FBE5D9",
      gradPrimary: "linear-gradient(135deg,#7A3112 0%,#C0582B 55%,#EE9563 100%)",
      gradWallet: "linear-gradient(150deg,#3D1606 0%,#7A3112 42%,#C0582B 78%,#EE9563 100%)",
      gradButton: "linear-gradient(135deg,#AD4C22 0%,#DC7040 100%)",
      family: ["#C0582B", "#B45309", "#9A3412", "#D97706", "#2F3E9E"]})
  },
  peacock: {
    key: "peacock", looks: { personal: "Peacock blue", creator: "Emerald & gold" }, name: "Peacock", tagline: "Pearl paper. Peacock blue for your own money, emerald with gold for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#EFF4FA", surface: "#FFFFFF", surfaceAlt: "#E2EBF5", surfaceSunk: "#D7E2EF",
      ink: "#0D1B2E", inkSoft: "#566679", inkFaint: "#8D9AAB", line: "#DCE5F0",
      accent: "#1546A6", accentDeep: "#0B2A66", accent2: "#0B7A55", accentSoft: "#E1EAF8",
      gradPrimary: "linear-gradient(135deg,#0B2A66 0%,#1546A6 55%,#3FA7C9 100%)",
      gradWallet: "linear-gradient(150deg,#061638 0%,#0B2A66 40%,#1546A6 75%,#3FA7C9 100%)",
      gradButton: "linear-gradient(135deg,#123E95 0%,#2D6BD0 100%)",
      family: ["#1546A6", "#0891B2", "#0B7A55", "#4F46E5", "#0369A1"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#F0F7F3", surface: "#FFFFFF", surfaceAlt: "#E1F0E8", surfaceSunk: "#D5E9DE",
      ink: "#0E241A", inkSoft: "#557063", inkFaint: "#8AA399", line: "#D9EBE1",
      accent: "#0B7A55", accentDeep: "#064A33", accent2: "#C9A227", accentSoft: "#DDF2E8",
      gradPrimary: "linear-gradient(135deg,#064A33 0%,#0B7A55 60%,#C9A227 100%)",
      gradWallet: "linear-gradient(150deg,#042A1D 0%,#064A33 40%,#0B7A55 75%,#C9A227 100%)",
      gradButton: "linear-gradient(135deg,#096A4A 0%,#13996C 100%)",
      family: ["#0B7A55", "#C9A227", "#0F766E", "#1546A6", "#15803D"]})
  },
  chai: {
    key: "chai", looks: { personal: "Masala chai", creator: "Cardamom" }, name: "Chai", tagline: "Milky paper. Masala-chai brown for your own money, cardamom green for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#F7F2EC", surface: "#FFFFFF", surfaceAlt: "#EFE6DC", surfaceSunk: "#E8DDD0",
      ink: "#24180F", inkSoft: "#776656", inkFaint: "#A89888", line: "#ECE2D6",
      accent: "#7B4A2A", accentDeep: "#4A2A14", accent2: "#4F7A3A", accentSoft: "#F2E6DA",
      gradPrimary: "linear-gradient(135deg,#4A2A14 0%,#7B4A2A 58%,#B9875E 100%)",
      gradWallet: "linear-gradient(150deg,#2A170A 0%,#4A2A14 42%,#7B4A2A 78%,#B9875E 100%)",
      gradButton: "linear-gradient(135deg,#6B3F22 0%,#96613B 100%)",
      family: ["#7B4A2A", "#A16207", "#92400E", "#4F7A3A", "#9A6B4F"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#F2F6EE", surface: "#FFFFFF", surfaceAlt: "#E5EDDE", surfaceSunk: "#DBE5D2",
      ink: "#15200F", inkSoft: "#617058", inkFaint: "#93A08A", line: "#DDE7D5",
      accent: "#4F7A3A", accentDeep: "#2E4B21", accent2: "#7B4A2A", accentSoft: "#E4EFDC",
      gradPrimary: "linear-gradient(135deg,#2E4B21 0%,#4F7A3A 55%,#8AB66F 100%)",
      gradWallet: "linear-gradient(150deg,#16260F 0%,#2E4B21 42%,#4F7A3A 78%,#8AB66F 100%)",
      gradButton: "linear-gradient(135deg,#446B32 0%,#62944A 100%)",
      family: ["#4F7A3A", "#3F6212", "#7B4A2A", "#65A30D", "#0F766E"]})
  },
  jamun: {
    key: "jamun", looks: { personal: "Jamun", creator: "Mint" }, name: "Jamun", tagline: "Lilac paper. Jamun-berry purple for your own money, fresh mint for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#F6F1F9", surface: "#FFFFFF", surfaceAlt: "#ECE2F2", surfaceSunk: "#E3D6EC",
      ink: "#221330", inkSoft: "#715F80", inkFaint: "#A393B0", line: "#EADFF0",
      accent: "#5E2A84", accentDeep: "#3A1555", accent2: "#12897A", accentSoft: "#EFE3F7",
      gradPrimary: "linear-gradient(135deg,#3A1555 0%,#5E2A84 58%,#9C6BC4 100%)",
      gradWallet: "linear-gradient(150deg,#1F0A30 0%,#3A1555 42%,#5E2A84 78%,#9C6BC4 100%)",
      gradButton: "linear-gradient(135deg,#522474 0%,#7A3FA8 100%)",
      family: ["#5E2A84", "#86198F", "#4C1D95", "#BE185D", "#12897A"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#EEF8F6", surface: "#FFFFFF", surfaceAlt: "#DFF1EC", surfaceSunk: "#D2EAE3",
      ink: "#0E2622", inkSoft: "#557169", inkFaint: "#88A39C", line: "#D6EBE5",
      accent: "#12897A", accentDeep: "#0A554C", accent2: "#5E2A84", accentSoft: "#DBF2EC",
      gradPrimary: "linear-gradient(135deg,#0A554C 0%,#12897A 55%,#4CC2B0 100%)",
      gradWallet: "linear-gradient(150deg,#05302A 0%,#0A554C 42%,#12897A 78%,#4CC2B0 100%)",
      gradButton: "linear-gradient(135deg,#0F776A 0%,#1BA38F 100%)",
      family: ["#12897A", "#0D9488", "#0E7490", "#5E2A84", "#059669"]})
  },
  monsoon: {
    key: "monsoon", looks: { personal: "Monsoon blue", creator: "Mango" }, name: "Monsoon", tagline: "Rain-grey paper. Monsoon blue for your own money, mango yellow for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#EEF2F6", surface: "#FFFFFF", surfaceAlt: "#E1E8EF", surfaceSunk: "#D6DFE8",
      ink: "#13202E", inkSoft: "#5B6978", inkFaint: "#8E9AA8", line: "#DCE3EA",
      accent: "#2F5D8C", accentDeep: "#1B3A5C", accent2: "#D4A000", accentSoft: "#E1EAF4",
      gradPrimary: "linear-gradient(135deg,#1B3A5C 0%,#2F5D8C 58%,#6F9CC8 100%)",
      gradWallet: "linear-gradient(150deg,#0E1F33 0%,#1B3A5C 42%,#2F5D8C 78%,#6F9CC8 100%)",
      gradButton: "linear-gradient(135deg,#29527C 0%,#4577A8 100%)",
      family: ["#2F5D8C", "#0369A1", "#475569", "#0E7490", "#4F46E5"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#FCF7E8", surface: "#FFFFFF", surfaceAlt: "#F7EDCF", surfaceSunk: "#F1E3BC",
      ink: "#2A2008", inkSoft: "#7A6C47", inkFaint: "#AA9D78", line: "#F2E7C8",
      accent: "#D4A000", accentDeep: "#8A6400", accent2: "#2F5D8C", accentSoft: "#FCF0C8",
      gradPrimary: "linear-gradient(135deg,#8A6400 0%,#D4A000 58%,#FFD34D 100%)",
      gradWallet: "linear-gradient(150deg,#3D2C00 0%,#8A6400 42%,#D4A000 78%,#FFD34D 100%)",
      gradButton: "linear-gradient(135deg,#C29200 0%,#EBB817 100%)",
      family: ["#D4A000", "#CA8A04", "#EA580C", "#2F5D8C", "#B45309"]})
  },
  tiranga: {
    key: "tiranga", looks: { personal: "Saffron", creator: "Chakra blue" }, name: "Tiranga", tagline: "Cream paper. Saffron for you, chakra blue for the shop — the flag's two inks.",
    personal: gloobalPalette({ side: "personal",
      bg: "#FBF6EE", surface: "#FFFFFF", surfaceAlt: "#F6EEE0", surfaceSunk: "#F0E6D4",
      ink: "#241B12", inkSoft: "#7A6A58", inkFaint: "#A89883", line: "#EFE4D2",
      accent: "#E8701E", accentDeep: "#9A3E12", accent2: "#0E8A5F", accentSoft: "#FDEBDD",
      gradPrimary: "linear-gradient(135deg,#B8480F 0%,#E8701E 60%,#F6A54A 100%)",
      gradWallet: "linear-gradient(150deg,#6B2A0A 0%,#B8480F 45%,#E8701E 80%,#F6A54A 100%)",
      gradButton: "linear-gradient(135deg,#D7541A 0%,#F08A2E 100%)",
      family: ["#E8701E", "#138A5E", "#1F4FA3", "#F59E0B", "#0E7490"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#F1F5FA", surface: "#FFFFFF", surfaceAlt: "#E8EEF6", surfaceSunk: "#DFE7F1",
      ink: "#121C2E", inkSoft: "#5A6680", inkFaint: "#8C97AE", line: "#DEE5F0",
      accent: "#1F4FA3", accentDeep: "#15336F", accent2: "#E2661E", accentSoft: "#E3EBF9",
      gradPrimary: "linear-gradient(135deg,#15336F 0%,#1F4FA3 55%,#3C7BE0 100%)",
      gradWallet: "linear-gradient(150deg,#0B1A3A 0%,#15336F 45%,#1F4FA3 82%,#3C7BE0 100%)",
      gradButton: "linear-gradient(135deg,#1B3F85 0%,#2E63C4 100%)",
      family: ["#1F4FA3", "#138A5E", "#E8701E", "#3C7BE0", "#0E7490"]})
  },
  ocean: {
    key: "ocean", looks: { personal: "Deep teal", creator: "Coral" }, name: "Ocean", tagline: "Sea-glass paper. Deep teal for your own money, coral for the shop.",
    personal: gloobalPalette({ side: "personal",
      bg: "#EFF7F8", surface: "#FFFFFF", surfaceAlt: "#E6F1F3", surfaceSunk: "#DCEAED",
      ink: "#0F2A30", inkSoft: "#5A747A", inkFaint: "#8FA6AB", line: "#DDEAEC",
      accent: "#0E7C86", accentDeep: "#0B4F5C", accent2: "#2563EB", accentSoft: "#DDF1F3",
      gradPrimary: "linear-gradient(135deg,#0B4F5C 0%,#0E7C86 55%,#2BB5B8 100%)",
      gradWallet: "linear-gradient(150deg,#062A33 0%,#0B4F5C 42%,#0E7C86 80%,#2BB5B8 100%)",
      gradButton: "linear-gradient(135deg,#0B6670 0%,#15A0A8 100%)",
      family: ["#0E7C86", "#2563EB", "#0EA5E9", "#14B8A6", "#6366F1"]}),
    creator: gloobalPalette({ side: "creator",
      bg: "#FCF4EE", surface: "#FFFFFF", surfaceAlt: "#F8EBE1", surfaceSunk: "#F3E2D5",
      ink: "#2A1A12", inkSoft: "#7C6558", inkFaint: "#AD988C", line: "#F0E0D4",
      accent: "#E8553F", accentDeep: "#9A2E1C", accent2: "#0E7C86", accentSoft: "#FDE6E0",
      gradPrimary: "linear-gradient(135deg,#9A2E1C 0%,#E8553F 55%,#F7925E 100%)",
      gradWallet: "linear-gradient(150deg,#3D140C 0%,#9A2E1C 42%,#E8553F 80%,#F7925E 100%)",
      gradButton: "linear-gradient(135deg,#D1432F 0%,#F07A4A 100%)",
      family: ["#E8553F", "#F59E0B", "#0E7C86", "#EC4899", "#F97316"]})
  }
};
var GLOOBAL_THEME_ORDER = ["day", "lotus", "tiranga", "ocean", "mehendi", "rajasthan", "peacock", "chai", "jamun", "monsoon"];
var GLOOBAL_THEME_DEFAULT = "day";
var GLOOBAL_THEME_PREF_KEY = "gloobal.theme.v1";

// The palette in force. Starts on Day · Personal so the first paint, before
// App has read the saved choice, is the look the app has always had.
var GLOOBAL_THEME_ACTIVE = { key: GLOOBAL_THEME_DEFAULT, side: "personal", look: `${GLOOBAL_THEME_DEFAULT}.personal` };
var GLOOBAL_PALETTE_ACTIVE = Object.assign({}, GLOOBAL_THEME_STATIC, GLOOBAL_THEMES.day.personal);

// `T`: every key of a palette, as a getter over the active one.
var T = {};
(function buildT() {
  const keys = new Set(Object.keys(GLOOBAL_THEME_STATIC));
  for (const theme of Object.values(GLOOBAL_THEMES)) {
    for (const k of Object.keys(theme.personal)) keys.add(k);
    for (const k of Object.keys(theme.creator)) keys.add(k);
  }
  for (const k of keys) {
    Object.defineProperty(T, k, { enumerable: true, get() { return GLOOBAL_PALETTE_ACTIVE[k]; } });
  }
  // Money direction, one rule for the whole app: green in, red out — see
  // TXN_IN_COLOR below. Exposed here too so a palette change reaches them.
  Object.defineProperty(T, "txnIn", { enumerable: true, get() { return GLOOBAL_PALETTE_ACTIVE.positive; } });
  Object.defineProperty(T, "txnOut", { enumerable: true, get() { return GLOOBAL_PALETTE_ACTIVE.negative; } });
  Object.defineProperty(T, "txnInSoft", { enumerable: true, get() { return GLOOBAL_PALETTE_ACTIVE.positiveSoft; } });
  Object.defineProperty(T, "txnOutSoft", { enumerable: true, get() { return GLOOBAL_PALETTE_ACTIVE.negativeSoft; } });
  Object.defineProperty(T, "themeKey", { enumerable: true, get() { return GLOOBAL_THEME_ACTIVE.key; } });
})();

// ── A THEME, OR A MIX (0235) ──────────────────────────────────────────
//
// The founder asked for "common themes of creators and personal": one
// shared list of looks, with each side free to wear any of them. So the
// saved choice is either a theme's key ("peacock" — its own pair, as
// before) or a mix, "mix:<look>|<look>", where a look is one palette of a
// theme, "peacock.personal" or "mehendi.creator". The Personal side wears
// the first, the Creator side the second, whatever side each was drawn
// for; the card's texture always follows the side it is on, so the shop
// keeps its weave.
//
// Retired: Night (0233) and Ink (0235). A saved choice naming either is
// carried to Lotus and Day.
var GLOOBAL_THEME_RETIRED = { night: "lotus", ink: "day" };
function gloobalLookValid(id) {
  const [k, side] = String(id || "").split(".");
  return Boolean(GLOOBAL_THEMES[k] && (side === "personal" || side === "creator"));
}
function gloobalRetireLook(id) {
  const [k, side] = String(id || "").split(".");
  return GLOOBAL_THEME_RETIRED[k] ? `${GLOOBAL_THEME_RETIRED[k]}.${side}` : id;
}
// Every look, in theme order: [{ id, theme, side, name }].
function gloobalLooks() {
  const out = [];
  for (const k of GLOOBAL_THEME_ORDER) for (const side of ["personal", "creator"]) out.push({ id: `${k}.${side}`, theme: k, side, name: GLOOBAL_THEMES[k].looks[side] });
  return out;
}
function gloobalMixChoice(personalLook, creatorLook) {
  const [a, sa] = String(personalLook).split(".");
  const [b, sb] = String(creatorLook).split(".");
  // A theme's own pair is just that theme.
  if (a === b && sa === "personal" && sb === "creator") return a;
  return `mix:${personalLook}|${creatorLook}`;
}
// The two looks a saved choice stands for; anything unreadable is Day.
function gloobalChoiceLooks(choice) {
  let c = String(choice || "");
  if (c.startsWith("mix:")) {
    const [a, b] = c.slice(4).split("|").map(gloobalRetireLook);
    if (gloobalLookValid(a) && gloobalLookValid(b)) return { personal: a, creator: b, mixed: true };
    c = "";
  }
  c = GLOOBAL_THEME_RETIRED[c] || c;
  const key = GLOOBAL_THEMES[c] ? c : GLOOBAL_THEME_DEFAULT;
  return { personal: `${key}.personal`, creator: `${key}.creator`, mixed: false, key };
}
function gloobalChoiceValid(choice) {
  const c = String(choice || "");
  if (c.startsWith("mix:")) { const [a, b] = c.slice(4).split("|"); return gloobalLookValid(a) && gloobalLookValid(b); }
  return Boolean(GLOOBAL_THEMES[c]);
}
// The cleaned form of a saved choice, so what is stored and what is shown
// agree.
function gloobalNormalChoice(choice) {
  const l = gloobalChoiceLooks(choice);
  return l.mixed ? gloobalMixChoice(l.personal, l.creator) : l.key;
}
// One look's palette, worn on `asSide`.
function gloobalLookPalette(id, asSide) {
  const [k, side] = String(id).split(".");
  const base = GLOOBAL_THEMES[k][side];
  if (base.side === asSide) return base;
  return Object.assign({}, base, { side: asSide, cardTexture: GLOOBAL_CARD_TEXTURE[asSide] });
}
// What the Profile row and the picker call the current choice.
function gloobalChoiceName(choice) {
  const l = gloobalChoiceLooks(choice);
  if (!l.mixed) return GLOOBAL_THEMES[l.key].name;
  const name = (id) => { const [k, side] = id.split("."); return GLOOBAL_THEMES[k].looks[side]; };
  return `${name(l.personal)} + ${name(l.creator)}`;
}

function readGloobalThemePref() {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(GLOOBAL_THEME_PREF_KEY) : null;
    return gloobalNormalChoice(raw || GLOOBAL_THEME_DEFAULT);
  } catch (e) {
    return GLOOBAL_THEME_DEFAULT;
  }
}
function saveGloobalThemePref(key) {
  try { if (typeof window !== "undefined") window.localStorage.setItem(GLOOBAL_THEME_PREF_KEY, key); } catch (e) { /* private mode */ }
}

// Swap the active palette. Idempotent and cheap, so App may call it on
// every render. Returns true when something actually changed.
function applyGloobalTheme(themeKey, side) {
  const which = side === "creator" ? "creator" : "personal";
  const looks = gloobalChoiceLooks(themeKey);
  const look = looks[which];
  const key = gloobalNormalChoice(themeKey);
  if (GLOOBAL_THEME_ACTIVE.key === key && GLOOBAL_THEME_ACTIVE.side === which && GLOOBAL_THEME_ACTIVE.look === look) return false;
  GLOOBAL_THEME_ACTIVE = { key, side: which, look };
  GLOOBAL_PALETTE_ACTIVE = Object.assign({}, GLOOBAL_THEME_STATIC, gloobalLookPalette(look, which));
  return true;
}
// The parts of the page React does not own: the ground behind the app
// (what shows past the edges and during overscroll), the browser's own
// bar colour, and the colour-scheme hint for native controls.
function paintGloobalThemeChrome() {
  if (typeof document === "undefined") return;
  const p = GLOOBAL_PALETTE_ACTIVE;
  document.documentElement.style.background = p.bg;
  document.body.style.background = p.bg;
  document.body.style.color = p.ink;
  document.documentElement.style.colorScheme = p.dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", p.dark ? p.bg : p.accent);
}

// Money direction, one rule for the whole app: green in, red out.
//
// These existed as an ad-hoc ternary at every list that shows an amount,
// and the ternaries had drifted apart — History coloured a payment out in
// the app's violet accent, the Recent Activity card and Gloobal Bank used
// plain ink, PayLater used ink too, Send Money's recents used a hardcoded
// #14122B. So "money left your account" looked like four different things
// depending on which screen you were on, and on three of them looked like
// ordinary text rather than a debit. Read from here, never re-derived.
//
// TXN_OUT_COLOR is deliberately T.negative rather than the brand accent:
// the accent is used for interactive, positive-intent things all over the
// app (buttons, links, the active tab), so spending it on debits made
// debits read as taps.
// These were plain `var`s copied from T at load, which a theme change
// could never reach. Every use now reads T.txnIn / T.txnOut (getters);
// the names are kept as a one-line reminder of where the rule lives.
var TXN_RULE = "green in, red out — read T.txnIn / T.txnOut";

var C = {
  dot: "#D8D2EE",
  // Premium dark map surface: navy/charcoal with a subtle blue gradient,
  // instead of the flat violet block used before. The map is one place
  // that stays its own colour in every theme — a map is a map.
  mapBg: "linear-gradient(160deg, #0A0E1C 0%, #0E1A2E 45%, #101826 100%)",
  mapLand: "rgba(148,163,184,0.28)",
  mapLandFaint: "rgba(148,163,184,0.12)"
};
// Coverage's own palette used to be a second copy of the app's with its
// own slightly different greys. It reads the theme now.
(function bindC() {
  const map = { bgSoft: "surfaceAlt", surface: "surface", ink: "ink", inkSoft: "inkSoft", inkFaint: "inkFaint", accent: "accent", accentDeep: "accentDeep", accentSoft: "accentSoft", positive: "positive", positiveSoft: "positiveSoft", negative: "negative", negativeSoft: "negativeSoft", line: "line" };
  for (const [k, tk] of Object.entries(map)) Object.defineProperty(C, k, { enumerable: true, get() { return T[tk]; } });
})();
var POSITION_COLORS = [
  "#7C3AED",
  // violet (app accent)
  "#EC4899",
  // pink
  "#3B82F6",
  // blue
  "#10B981",
  // green
  "#F59E0B",
  // amber
  "#EF4444",
  // red
  "#06B6D4",
  // cyan
  "#F97316",
  // orange
  "#8B5CF6",
  // purple
  "#14B8A6",
  // teal
  "#D946EF",
  // fuchsia
  "#84CC16"
  // lime
];
// How much slower every flip in the app turns and waits than it was
// built at. The founder asked for slower flips everywhere; one number so
// the marks keep turning in step with each other.
// 1.6 -> 2.2 (21 Dec 2026): the founder found the flips still too quick.
var FLIP_SLOW = 2.2;
// How much longer every random flip RESTS between turns (27 Dec 2026, the
// founder: "flip less often", everywhere). The turn itself keeps FLIP_SLOW;
// only the waiting between flips is multiplied, so the screen moves half as
// often. FLIP_WAIT is what every repeating flip timer uses.
var FLIP_REST = 2;
var FLIP_WAIT = FLIP_SLOW * FLIP_REST;
var LOGO_FLIP_COLORS = ["#7C3AED", "#DB2777", "#2563EB", "#059669", "#EA580C", "#0891B2", "#DC2626", "#9333EA"];
var DIAL_SYMBOLS = ["\u2212", "+", "\xD7", "=", "\u25CB", "\u25A1", "\u25CF", "\u25A0"];
var DIAL_PAD_SYMBOLS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "\u2212", "+", "\xD7", "=", "\u25CB", "\u25A1", "\u25CF", "\u25A0"];
var DIAL_PAD_COLORS = ["#7C3AED", "#3B6EF5", "#C026D3", "#F59E0B", "#10B981", "#EF4444", "#EC4899", "#0EA5E9"];
var BAR_THICKNESS = 34;
var LO = 50 - BAR_THICKNESS / 2;
var HI = 50 + BAR_THICKNESS / 2;
var PLUS_CLIP = `polygon(${LO}% 0%, ${HI}% 0%, ${HI}% ${LO}%, 100% ${LO}%, 100% ${HI}%, ${HI}% ${HI}%, ${HI}% 100%, ${LO}% 100%, ${LO}% ${HI}%, 0% ${HI}%, 0% ${LO}%, ${LO}% ${LO}%)`;
var EQUALS_CLIP = `polygon(0% 15%, 100% 15%, 100% 35%, 0% 35%, 0% 65%, 100% 65%, 100% 85%, 0% 85%)`;
var DIAL_SEGMENTS = ["\u25CB", "\u25CF", "\u25A1", "\u25A0", "*", "\u2212", "\xD7", "=", "DEL"];
var DIAL_SEGMENT_ANGLE = 360 / DIAL_SEGMENTS.length;
var SIGN_TYPES = ["+", "-", "\xD7", "=", "circle", "square"];
var MAX_PARTICLES = 20;
var BOX_SIZES = [14, 18, 24, 32, 40, 52];
var GROWTH_START_SCALE = 1 / 10;
var FIN_SYMBOLS = ["+", "\u2212", "\xD7", "\xF7", "=", "\u20B9", "$", "\u20AC", "\xA3", "\xA5", "%", "#"];
var FIN_NEUTRAL_COLORS = ["#2A2A38", "#1F2333", "#14131F", "#3A3A48", "#20263D"];
var FIN_BRAND_COLORS = [T.accent, T.accent2, "#C026D3"];
var FIN_GEO_SHAPES = [
  { id: 0, type: "circle", x: 10, y: 16, size: 130, duration: 46, color: "#20263D" },
  { id: 1, type: "square", x: 86, y: 24, size: 80, duration: 58, color: "#2A2A38" },
  { id: 2, type: "circle", x: 78, y: 78, size: 100, duration: 40, color: "#1F2333" },
  { id: 3, type: "square", x: 16, y: 82, size: 70, duration: 64, color: "#3A3A48" }
];

