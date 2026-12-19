// server/lib/videoPrint.js
//
// A video's fingerprint: what it looks like, two moments every second, as a
// chain of tiny codes. Each code is a "difference hash" of one frame shrunk
// to 9 × 8 grey dots: for each of the 64 neighbouring pairs, is the left dot
// brighter than the right? The code barely changes when a copy is resized,
// compressed, made blurrier or slightly recoloured, so a clip cut from a film
// carries a run of the same codes as the film, wherever it is uploaded.
//
// Used by lib/filmClips.js: a paid film's chain is kept; every new video's
// chain is compared against them. The pictures themselves are never kept.

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const FPS = 2;           // codes per second of video
const W = 9, H = 8;      // the grey dots each frame is shrunk to
const FRAME_BYTES = W * H;
const MATCH_BITS = 10;   // codes this close (of 64 bits) count as the same moment
const FLAT = 40;         // frames with less than this much variety (black, white,
                         // one colour) match everything, so they never count

function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try { return require('ffmpeg-static'); } catch (e) { return 'ffmpeg'; }
}

// One frame's 72 grey dots → its code (16 hex characters) and how varied it is.
function hashFrame(px, flip = false) {
  let bits = 0n;
  let min = 255, max = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W - 1; x++) {
      const a = flip ? px[y * W + (W - 1 - x)] : px[y * W + x];
      const b = flip ? px[y * W + (W - 2 - x)] : px[y * W + x + 1];
      bits = (bits << 1n) | (a > b ? 1n : 0n);
    }
    for (let x = 0; x < W; x++) { const v = px[y * W + x]; if (v < min) min = v; if (v > max) max = v; }
  }
  return { code: bits.toString(16).padStart(16, '0'), flat: max - min < FLAT };
}

// The fingerprint of a video's bytes: { codes, flipped, flat, seconds }.
// `flipped` is the same chain for a mirror image, so a flipped copy is
// still found. Throws if the bytes are not a video ffmpeg can read.
async function fingerprint(buffer, { timeoutMs = 120000 } = {}) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gprint-'));
  const file = path.join(dir, `${crypto.randomBytes(6).toString('hex')}.vid`);
  await fs.promises.writeFile(file, buffer);
  try {
    const raw = await new Promise((resolve, reject) => {
      const args = ['-v', 'error', '-i', file, '-an', '-vf', `fps=${FPS},scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', 'pipe:1'];
      const p = spawn(ffmpegPath(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const out = []; let err = '';
      const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('video fingerprint took too long')); }, timeoutMs);
      p.stdout.on('data', (d) => out.push(d));
      p.stderr.on('data', (d) => { err += d; });
      p.on('error', (e) => { clearTimeout(timer); reject(e); });
      p.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(Buffer.concat(out)); else reject(new Error(`not a readable video (${err.trim().split('\n')[0] || code})`)); });
    });
    const codes = [], flipped = [], flat = [];
    for (let i = 0; i + FRAME_BYTES <= raw.length; i += FRAME_BYTES) {
      const px = raw.subarray(i, i + FRAME_BYTES);
      const a = hashFrame(px), b = hashFrame(px, true);
      codes.push(a.code); flipped.push(b.code); flat.push(a.flat);
    }
    if (!codes.length) throw new Error('not a readable video (no frames)');
    return { codes, flipped, flat, seconds: codes.length / FPS };
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const POP = new Uint8Array(256).map((_, i) => { let n = 0, v = i; while (v) { n += v & 1; v >>= 1; } return n; });
function distance(a, b) {
  let d = 0;
  for (let i = 0; i < 16; i += 2) d += POP[parseInt(a.substr(i, 2), 16) ^ parseInt(b.substr(i, 2), 16)];
  return d;
}

// Where in `film` (a chain of codes) the clip appears, if it does:
// { start, end } in seconds of the film, and how many moments matched.
// A run counts when at least 70% of the clip's varied moments match in
// order, and at least 4 do.
function findIn(clip, film, { minMatches = 4, share = 0.7 } = {}) {
  const tryChain = (codes) => {
    const useful = [];
    for (let i = 0; i < codes.length; i++) if (!clip.flat || !clip.flat[i]) useful.push(i);
    if (useful.length < minMatches) return null;
    const need = Math.max(minMatches, Math.ceil(useful.length * share));
    let best = null;
    const filmFlat = film.flat || [];
    for (let off = -codes.length + 1; off < film.codes.length; off++) {
      let hits = 0, misses = 0, dist = 0;
      for (const i of useful) {
        const j = off + i;
        if (j < 0 || j >= film.codes.length || filmFlat[j]) { misses++; continue; }
        const d = distance(codes[i], film.codes[j]);
        if (d <= MATCH_BITS) { hits++; dist += d; } else misses++;
        if (useful.length - misses < need) break;
      }
      // The most matching moments wins; when level, the closest.
      if (hits >= need && (!best || hits > best.hits || (hits === best.hits && dist < best.dist))) best = { off, hits, dist };
    }
    if (!best) return null;
    const start = Math.max(0, best.off) / FPS;
    const end = Math.min(film.codes.length, best.off + codes.length) / FPS;
    return { start, end, matched: best.hits, of: useful.length };
  };
  return tryChain(clip.codes) || (clip.flipped ? tryChain(clip.flipped) : null);
}

module.exports = { fingerprint, findIn, distance, hashFrame, FPS, MATCH_BITS, ffmpegPath };
