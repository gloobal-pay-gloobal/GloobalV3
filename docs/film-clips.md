# Clips of paid films

A maker releases a paid film on GLOOBAL Soocial. People can post short clips
of it on their own pages, and every clip carries a "Watch the full film" link.
When someone buys the film through a clip, the clip's poster gets a share.
Copies of a paid film are always refused.

Code: `server/lib/videoPrint.js` (fingerprints), `server/lib/filmClips.js`
(rules, links, shares). Helloo screens: `screens/FilmClips.jsx` and
`screens/Social.jsx`.

## Fingerprints

Every video posted is decoded with ffmpeg at two frames a second. Each frame
is shrunk to 9 × 8 grey dots and turned into a 64-bit difference hash, so a
video becomes a chain of short codes (`VideoPrint`). The pictures are never
kept.

A new video's chain is compared with every paid film's chain, except the
poster's own films. The comparison also checks a mirrored copy. A match is a
run where at least 70% of the clip's varied moments line up with the film in
order (at least 4). Frames of one flat colour never count.

The fingerprint survives resizing, recompression, blur and small colour
changes. It is weaker against heavy cropping, a screen filmed at an angle,
speed changes or big overlays.

ffmpeg comes from the `ffmpeg-static` package (set `FFMPEG_PATH` to use
another). If a fingerprint cannot be made, the post still goes up and the
error is logged.

## The maker's rules

Clips are off until the maker turns them on: **Post menu → Clips by others**
on their paid video.

| Rule | Default | Range |
| --- | --- | --- |
| Longest clip | 30 s | 5–120 s |
| Keep the ending (no clips from the last…) | 10 min | 0–60 min |
| Most of the film in clips (all clips together) | 25% | 5–50% |
| Clips per page | 3 | 1–20 |
| Share to the clip's poster | 10% | 0–30% |

What happens to a video that matches a paid film:

- Clips are off: refused (`film_copy`).
- Posted as a long video, not a reel: refused (`film_copy`).
- Longer than allowed: refused (`clip_too_long`).
- From the protected ending: refused (`clip_ending`).
- The page already has its allowed number of clips of the film: refused
  (`clip_per_page`).
- All clips together would cover too much of the film: refused
  (`clip_coverage`).
- Otherwise it goes up with `clipOf` (film, start, end), and the feed shows
  "Watch the full film · price".

## The share

Turning clips on with a share above 0% needs the maker's PIN. That is their
standing yes to paying the share automatically. Changing the share asks for
the PIN again.

A purchase opened from a clip sends `viaClip`, and the watch session keeps
it. After each payment of that session goes through, `payShare` runs:

- It skips if the clip isn't of this film, the share is off, the clip is the
  maker's own, the viewer posted the clip, the share is under ₹0.01, or the
  poster uses another currency.
- Otherwise, in one database transaction, it moves the share from the maker
  to the poster through the money core (reason `clip_share`). It also writes a
  `ClipShare` row and a payment record ("Clip share · film title").
- The key `clipshare:<watch>:<paid so far>` makes each payment shared once.

A failed share never undoes the viewer's purchase. GLOOBAL keeps nothing.

## Limits today

- Videos are stored in the database, up to 8 MB each, so a full-length film
  can't be uploaded yet. Real films need proper video storage (for example
  Cloudflare R2) first. The clip system works the same at any size.
- Matching scans every paid film for each upload. That is fine at today's
  numbers; with many films it needs an index.
- Only copies inside GLOOBAL are caught. Copies on other sites need a "report
  a copy" step (planned).
