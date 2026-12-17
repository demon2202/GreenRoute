// ─────────────────────────────────────────────────────────────
// ROAM card renderer - "Strava-style share card".
// The SAME functions draw the on-screen preview and the exported
// 1080x1920 PNG, so the download always matches the preview.
//
// Composition:
//   kicker  Cycling · Wed, Sep 3          } white text only
//   big activity title                    } straight & centered
//   optional caption                      }
//   hero stats (user-togglable) Distance · Speed · Time
//   ── REAL map of the user's route ── start (A) & finish (B)
//      marked, optional pins for max-speed / highest point
//      (extra stat chips ride the map's top edge)
//   ROAM (brand bottom centre)
//
// Backgrounds: map (real map tiles - black OR standard colours) or
//              photo (user image). Solid-colour backgrounds were
//              removed from ROAM entirely - a colour is never painted
//              on or behind the card. The route is always the user's
//              own recorded GPS track - nothing is ever faked.
// ─────────────────────────────────────────────────────────────

import axios from 'axios';
import { MODE_META } from './geo';

export const CARD_W = 1080;
export const CARD_H = 1920;

/* Where the story card shows its route map (photo mode - direct overlay, no box). */
export const BAND = { x: 60, y: 1180, w: 960, h: 500, y1: 1680 };
const BAND_FIT = { x: 88, y: 1208, w: 904, h: 444 };
/* Full "map" background: tiles cover the ENTIRE card (0,0 → CARD_W,CARD_H).
   The route is fitted into the LOWER band - identical to photo mode - so the
   big hero stats above it never collide with the orange line. Previously the
   route was fitted to the whole card and ran straight through the stats. */
const MAP_FRAME = { x: 60, y: 1180, w: CARD_W - 120, h: 500, y1: 1680 };

const FF = '"Outfit", system-ui, sans-serif';
const FS = '"Newsreader", Georgia, serif';

/* ── origin / api ───────────────────────────────────────────
   Map tiles + uploaded photos must hit the SAME host the app talks to for
   every other API call (axios.defaults.baseURL). In local dev that is
   http://localhost:5000; behind a same-origin gateway/proxy it is ''.
   Resolved lazily at call time - App.js sets axios.defaults.baseURL only
   after these modules finish loading. */
function mediaOrigin() {
  const raw = (process.env.REACT_APP_API_URL || '').trim();
  if (raw && raw !== '/') return raw.replace(/\/+$/, '');
  let b = '';
  try { b = (axios.defaults && axios.defaults.baseURL) || ''; } catch { /* noop */ }
  b = String(b).trim();
  if (!b || b === '/') return ''; // same-origin (gateway / dev proxy)
  if (!/^https?:/i.test(b)) return ''; // only absolute http(s) bases
  return b.replace(/\/+$/, '');
}

export function absoluteUrl(u) {
  if (!u) return '';
  // Data URIs (base64 photos) work as-is in the browser - no URL resolution needed
  if (u.startsWith('data:')) return u;
  if (/^(https?:)?\/\//.test(u)) return u;
  const o = mediaOrigin();
  if (!o) return new URL(u, window.location.origin + '/').href;
  return `${o}${u.startsWith('/') ? '' : '/'}${u}`;
}

// Persistence helper - always store the RELATIVE server path (the API only
// accepts /uploads/terra/... on its own host). Display uses absoluteUrl().
// Base64 data URIs are stored as-is (they ARE the image data).
export function serverPath(u) {
  if (!u) return '';
  const s = String(u).trim();
  // Data URI - store as-is (this IS the image data, no file to reference)
  if (s.startsWith('data:image/')) return s;
  if (/^https?:\/\//i.test(s)) {
    try { return new URL(s).pathname; } catch { return ''; }
  }
  return s.startsWith('/') ? s : '';
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image_load_failed'));
    img.src = src;
  });
}

function authHeaders() {
  try {
    const t = localStorage.getItem('gr_token');
    return t ? { Authorization: `Bearer ${t}` } : {};
  } catch { return {}; }
}

/* ── tile fetching ──────────────────────────────────────────
   Small worker pool + progressive paint: each tile is drawn the
   moment it arrives, so a map appears quickly instead of only
   after the slowest tile of the batch. */
const POOL = 7;
let inFlight = 0;
const waiters = [];
function acquire() {
  if (inFlight < POOL) { inFlight += 1; return Promise.resolve(); }
  return new Promise((res) => waiters.push(res));
}
function release() {
  inFlight -= 1;
  const w = waiters.shift();
  if (w) w();
}

async function fetchTileOnce(z, x, y, style) {
  const url = `${mediaOrigin()}/api/terra/tile/${z}/${x}/${y}?style=${style || 'dark'}`;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const to = setTimeout(() => { try { ctrl && ctrl.abort(); } catch { /* noop */ } }, 15000);
  try {
    const resp = await fetch(url, { headers: authHeaders(), signal: ctrl ? ctrl.signal : undefined });
    if (!resp.ok) throw new Error('tile_fetch_failed');
    const blob = await resp.blob();
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    return loadImage(URL.createObjectURL(blob));
  } finally {
    clearTimeout(to);
  }
}

export async function fetchTile(z, x, y, style) {
  await acquire();
  try {
    try {
      return await fetchTileOnce(z, x, y, style);
    } catch {
      await new Promise((r) => setTimeout(r, 250));
      return await fetchTileOnce(z, x, y, style);
    }
  } finally {
    release();
  }
}

/* ── mercator helpers ─────────────────────────────────────── */
const MAXLAT = 85.05112878;
function lng2x(lng, z) { return ((lng + 180) / 360) * 256 * Math.pow(2, z); }
function lat2y(lat, z) {
  const c = Math.max(-MAXLAT, Math.min(MAXLAT, lat));
  const s = Math.sin((c * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * Math.pow(2, z);
}
function validRoute(r) { return (r || []).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)); }
function routeBounds(pts) {
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const p of pts) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  return { minLat, maxLat, minLng, maxLng };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/* Per-point speed + elevation profile of the REAL track. Used only to place
   pins; every label still uses the server's authoritative metric values. */
function buildProfile(pts) {
  const speeds = new Array(pts.length).fill(0);
  let maxIdx = 0, maxV = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dt = (Number(b.ts) - Number(a.ts)) / 1000;
    if (dt <= 0) continue;
    const d = haversineKm(a.lat, a.lng, b.lat, b.lng);
    if (d <= 0.5) speeds[i] = (d / dt) * 3600;
  }
  for (let i = 1; i < speeds.length; i++) if (speeds[i] > maxV) { maxV = speeds[i]; maxIdx = i; }

  let eleMaxIdx = -1, eleMax = -Infinity, hasEle = false;
  for (let i = 0; i < pts.length; i++) {
    const e = Number(pts[i] && pts[i].ele);
    if (pts[i] && pts[i].ele !== null && pts[i].ele !== undefined && Number.isFinite(e) && !Number.isNaN(e)) {
      hasEle = true;
      if (e > eleMax) { eleMax = e; eleMaxIdx = i; }
    }
  }
  return { speeds, maxIdx: maxV > 0 ? maxIdx : -1, eleMaxIdx, hasEle };
}

/* Continuous-zoom fitter: pick a (possibly fractional) zoom so the route's
   bounds fit its frame, then render by down-scaling the next integer zoom's
   tiles (standard slippy-map continuous-zoom). */
function fitZoomInfo(pts, box, padFrac = 0.14) {
  const b = routeBounds(pts);
  const cy = (b.minLat + b.maxLat) / 2;
  const mlng = 111320 * Math.cos((cy * Math.PI) / 180);
  const spanMx = Math.max((b.maxLng - b.minLng) * mlng, 0.001);
  const spanMy = Math.max((b.maxLat - b.minLat) * 111320, 0.001);
  const availW = Math.max(box.w * (1 - padFrac), 10);
  const availH = Math.max(box.h * (1 - padFrac), 10);
  const c = 156543.03392 * Math.cos((cy * Math.PI) / 180);
  const need = Math.max(spanMx / availW, spanMy / availH);
  const Z = Math.max(3, Math.min(19, Math.log2(c / need)));
  return { Z, center: { lng: (b.minLng + b.maxLng) / 2, lat: (b.minLat + b.maxLat) / 2 } };
}

const SURF = {
  // Route-track casing colours - warm dark tones that complement the orange route.
  dark: { trackCase: 'rgba(14,8,2,0.82)' },
  normal: { trackCase: 'rgba(30,14,4,0.6)' },
};

/* Does this browser support canvas filters? (Chrome/FF yes.) When supported the
   'black' card map is OSM tiles inverted to grayscale-black, so the card keeps
   visible street structure instead of collapsing to a flat void. Older browsers
   fall back to a CARTO dark-matter source. */
function canvasFilterSupport() {
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    return typeof ctx.filter === 'string';
  } catch { return false; }
}

/**
 * Build a real-map tile canvas for the story card.
 *   kind 'full' → CARD-size canvas, map fills the whole card (bg "map")
 *   kind 'band' → canvas sized to the photo rounded band area
 * The route is zoomed to its frame; start/finish (A/B) and optional stat
 * pins are painted over real roads. Missing tiles leave that spot clear and
 * the route is still drawn on top - no colour is ever filled as a base.
 */
export async function buildMapLayer(route, { style = 'dark', kind = 'full', pins = {} } = {}) {
  const pts = validRoute(route);
  const key0 = style === 'light' ? 'normal' : style;
  const styleKey = SURF[key0] ? key0 : 'dark';
  const isDark = styleKey === 'dark';
  const invert = isDark && canvasFilterSupport();
  // 'dark' with canvas filters → OSM tiles inverted to a rich black map.
  // 'dark' without filters → server CARTO dark-matter ('carto_dark') fallback.
  const reqStyle = isDark && !invert ? 'carto_dark' : styleKey;
  let W, H, box;
  if (kind === 'band') {
    W = BAND.w + 40;
    H = BAND.h + 40; // +20 px overscan each side for the glow
    box = { x: BAND_FIT.x - (BAND.x - 20), y: BAND_FIT.y - (BAND.y - 20), w: BAND_FIT.w, h: BAND_FIT.h };
  } else {
    W = CARD_W;
    H = CARD_H;
    box = { ...MAP_FRAME };
  }

  const cnv = document.createElement('canvas');
  cnv.width = W;
  cnv.height = H;
  const ctx = cnv.getContext('2d');

  // Base fill behind the tiles. Dark cards get near-black; standard cards get
  // a light paper tone (this used to be dark green - light-map exports showed
  // a dark rectangle wherever a tile was missing).
  ctx.fillStyle = isDark ? '#0a0e0b' : '#dfe8d9';
  ctx.fillRect(0, 0, W, H);

  // Base fill only shows behind any tiles that fail to load; real map tiles
  // are drawn on top of it and the route is drawn last.
  if (invert) ctx.filter = 'grayscale(1) invert(1)'; // OSM tiles below become the black map
  if (pts.length < 2) { ctx.filter = 'none'; return cnv; }

  const { Z, center } = fitZoomInfo(pts, box);
  const zc = Math.min(19, Math.ceil(Z));
  const zs = Math.pow(2, Z - zc); // <=1 - how much of a zc-tile fits one zoom-Z pixel
  // Centre the route in the lower 60% of the card so text overlays cleanly above
  const Px = box.x + box.w / 2;
  const Py = box.y + box.h * 0.60;

  const toPx = (p) => [
    lng2x(p.lng, Z) - lng2x(center.lng, Z) + Px,
    lat2y(p.lat, Z) - lat2y(center.lat, Z) + Py,
  ];

  // Fetch every zc-tile the canvas touches, drawing each as it arrives.
  // IMPORTANT: the route centre is pinned at (Px, Py) - i.e. BELOW the canvas
  // middle - so the tile range must be computed from that anchor, not from
  // W/2,H/2. Using W/2,H/2 left a black band across the top of the card.
  const tw = 256 * zs; // drawn tile size (px)
  const colZc = lng2x(center.lng, zc) / 256;
  const rowZc = lat2y(center.lat, zc) / 256;
  const col0 = Math.max(0, Math.floor(colZc - Px / tw) - 1);
  const col1 = Math.min((1 << zc) - 1, Math.ceil(colZc + (W - Px) / tw) + 1);
  const row0 = Math.max(0, Math.floor(rowZc - Py / tw) - 1);
  const row1 = Math.min((1 << zc) - 1, Math.ceil(rowZc + (H - Py) / tw) + 1);

  const paint = [];
  let painted = 0; // how many tiles actually painted (0 ⇒ tiles unreachable)
  let sealed = false; // set once we move on to the route - late tiles skip
  const drawTile = (col, row) => fetchTile(zc, col, row, reqStyle)
    .then((img) => {
      if (sealed) return;
      const tx = col * tw - lng2x(center.lng, Z) + Px;
      const ty = row * tw - lat2y(center.lat, Z) + Py;
      ctx.drawImage(img, tx, ty, tw, tw);
      painted += 1;
    })
    .catch(() => { /* tile optional - never throw a whole map for one tile */ });
  for (let row = row0; row <= row1; row++) {
    for (let col = col0; col <= col1; col++) {
      paint.push(drawTile(col, row));
    }
  }
  // Wait for all tiles, but never more than ~7s: paint the card (with whatever
  // tiles arrived + the route) so the story preview always appears promptly.
  await Promise.race([Promise.all(paint), new Promise((r) => setTimeout(r, 7000))]);
  sealed = true;
  cnv.tileCount = painted; // exposed so the editor can warn when tiles failed
  // stop inverting before we draw the route & markers (they must keep their colours)
  if (invert) ctx.filter = 'none';

  // The user's real route over the real roads.
  paintTrack(ctx, pts.map(toPx), 1);
  paintMarkers(ctx, pts, toPx, pins);
  return cnv;
}

function paintTrack(ctx, mapPts, scale = 1) {
  if (!mapPts || mapPts.length < 2) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const trace = () => {
    ctx.beginPath();
    mapPts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  };
  // ── Strava-premium route line: 3 passes, no casing clutter ──
  // All widths are multiplied by `scale` so the small on-screen preview and
  // the 1080×1920 export draw an identical line (the preview used to show a
  // much fatter route than the exported PNG).
  // 1) Wide soft glow - the orange "neon" halo that lifts the line off the map.
  //    Drawn first so the next passes sit on top of it.
  ctx.shadowColor = 'rgba(252,76,2,0.85)';
  ctx.shadowBlur = 28 * scale;
  trace();
  ctx.strokeStyle = 'rgba(252,76,2,0.35)';
  ctx.lineWidth = 18 * scale;
  ctx.stroke();
  // 2) Main solid orange - Strava signature #FC4C02, thick and confident
  ctx.shadowBlur = 0;
  trace();
  ctx.strokeStyle = '#fc4c02';
  ctx.lineWidth = 11 * scale;
  ctx.stroke();
  // 3) Inner highlight - a thin lighter core that gives the line a glossy 3D feel
  trace();
  ctx.strokeStyle = 'rgba(255,210,180,0.9)';
  ctx.lineWidth = 2.5 * scale;
  ctx.stroke();
  ctx.restore();
}

/* Start (A) and finish (B) discs - only used if explicitly requested;
   the default card now draws a clean route without letter markers. */
function paintMarkers(ctx, routePts, toPx, pins) {
  const n = routePts.length;
  if (n < 2) return;
  const profile = buildProfile(routePts);
  const dot = (i, color) => {
    if (i < 0 || i >= n) return;
    const [x, y] = toPx(routePts[i]);
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8,10,8,0.75)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  };
  // Start / finish dots - subtle, no letters (orange reserved for route line only)
  const [sx, sy] = toPx(routePts[0]);
  ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#16a34a'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.stroke();

  const [ex, ey] = toPx(routePts[n - 1]);
  ctx.beginPath(); ctx.arc(ex, ey, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#fb923c'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.stroke();

  if (pins.enableMax && Number(pins.maxSpeedKmh) > 0 && profile.maxIdx >= 0) dot(profile.maxIdx, '#e11d48');
  if (pins.enableElev && pins.hasElevation && profile.hasEle && profile.eleMaxIdx >= 0) dot(profile.eleMaxIdx, '#0ea5e9');
}

/* ── text helpers ─────────────────────────────────────────── */
function drawSpaced(ctx, text, cx, y, letterPx) {
  ctx.textAlign = 'center';
  let total = 0;
  for (const ch of text) total += ctx.measureText(ch).width + letterPx;
  total -= letterPx;
  let x = cx - total / 2;
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + letterPx;
  }
}
function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else line = test;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}
function drawCover(ctx, img, W, H) {
  const ir = img.width / img.height;
  const cr = W / H;
  let sw, sh;
  if (ir > cr) { sh = H; sw = H * ir; } else { sw = W; sh = W / ir; }
  ctx.drawImage(img, (W - sw) / 2, (H - sh) / 2, sw, sh);
}
/* value formatting */
function distValue(km) {
  if (!Number.isFinite(km)) return '0.00';
  return km >= 10 ? km.toFixed(1) : km.toFixed(2);
}
function durationWord(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

/* Which stats are switched on for a card, in fixed order. Older activities
   without a stored choice default to everything on. */
const STAT_ORDER = ['distance', 'time', 'avgSpeed', 'maxSpeed', 'elevation', 'eco'];
export function enabledStats(activity) {
  const stored = Array.isArray(activity && activity.cardStats) ? activity.cardStats : null;
  const set = stored ? new Set(stored) : new Set(STAT_ORDER);
  return STAT_ORDER.filter((k) => set.has(k));
}

/**
 * MAIN renderer. view: { bg, mapStyle, title, caption, mapLayer, bandLayer,
 * img, stats } - draws the card at `canvas` resolution.
 */
export async function renderStory(canvas, activity, view) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const S = W / CARD_W;

  // Solid-colour cards were removed from ROAM entirely: any legacy 'black' or
  // 'color' background reads as the plain map card, so a solid colour can never
  // be painted on (or behind) the card again. Only 'map' and 'photo' remain.
  const rawBg = view.bg || activity.bg || 'map';
  const bg = rawBg === 'photo' ? 'photo' : 'map';
  const title = (view.title ?? activity.title ?? '').trim() || 'My Journey';
  const caption = (view.caption ?? activity.caption ?? '').trim();
  const mode = MODE_META[activity.mode] || MODE_META.cycling;
  const stats = (view.stats && view.stats.length ? view.stats : enabledStats(activity));
  const hasMax = Number(activity.maxSpeedKmh) > 0;
  const hasEle = !!activity.hasElevation;
  // Card map colour: 'dark' (black) or 'normal' (standard colours). Legacy
  // 'light' values (a near-white experiment) read as 'normal' - never white.
  const rawStyle = (view.mapStyle || activity.mapStyle) || 'dark';
  const cardMapStyle = rawStyle === 'light' ? 'normal' : (rawStyle === 'dark' ? 'dark' : 'normal');
  // Always white text - premium Strava style, works on dark map, light map, and photos
  const ink = { main: '#ffffff', soft: 'rgba(255,255,255,0.92)', softer: 'rgba(255,255,255,0.65)', shadow: 'rgba(0,0,0,0.85)' };

  /* ── background ──
     Start with an opaque wash so a missing map layer or a failed photo can
     never produce a transparent (ghosted) export. The map/photo is drawn on
     top of it. */
  ctx.clearRect(0, 0, W, H);
  const baseG = ctx.createLinearGradient(0, 0, 0, H);
  baseG.addColorStop(0, '#141d17');
  baseG.addColorStop(1, '#070b09');
  ctx.fillStyle = baseG;
  ctx.fillRect(0, 0, W, H);

  if (bg === 'map' && view.mapLayer) {
    ctx.drawImage(view.mapLayer, 0, 0, W, H);
    // The standard (light) map is bright; a soft neutral veil keeps the fixed
    // white type readable everywhere without turning the card into a dark map.
    if (cardMapStyle === 'normal') {
      ctx.fillStyle = 'rgba(12,18,14,0.22)';
      ctx.fillRect(0, 0, W, H);
    }
    // Cinematic vignette - darker edges only, no boxes
    ctx.save();
    const vig = ctx.createRadialGradient(W / 2, H * 0.5, W * 0.35, W / 2, H * 0.5, W * 0.9);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.7, 'rgba(0,0,0,0.15)');
    vig.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
    // Top scrim - only for text legibility, fades smoothly
    const topG = ctx.createLinearGradient(0, 0, 0, H * 0.45);
    topG.addColorStop(0, 'rgba(0,0,0,0.65)');
    topG.addColorStop(0.6, 'rgba(0,0,0,0.18)');
    topG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topG;
    ctx.fillRect(0, 0, W, H * 0.45);
    // Bottom scrim - fades up for the ROAM wordmark
    const btmG = ctx.createLinearGradient(0, H * 0.82, 0, H);
    btmG.addColorStop(0, 'rgba(0,0,0,0)');
    btmG.addColorStop(0.6, 'rgba(0,0,0,0.25)');
    btmG.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.fillStyle = btmG;
    ctx.fillRect(0, H * 0.82, W, H * 0.18);
    ctx.restore();
  } else if (bg === 'photo' && view.img) {
    drawCover(ctx, view.img, W, H);
    // Photo scrim - top for text, bottom for brand, transparent in middle so the
    // photo and route remain the visual hero (no overall darkening).
    ctx.save();
    const topG = ctx.createLinearGradient(0, 0, 0, H * 0.45);
    topG.addColorStop(0, 'rgba(0,0,0,0.70)');
    topG.addColorStop(0.6, 'rgba(0,0,0,0.22)');
    topG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topG;
    ctx.fillRect(0, 0, W, H * 0.45);
    const btmG = ctx.createLinearGradient(0, H * 0.78, 0, H);
    btmG.addColorStop(0, 'rgba(0,0,0,0)');
    btmG.addColorStop(0.5, 'rgba(0,0,0,0.30)');
    btmG.addColorStop(1, 'rgba(0,0,0,0.75)');
    ctx.fillStyle = btmG;
    ctx.fillRect(0, H * 0.78, W, H * 0.22);
    // Soft scrim across the route band so the orange pops over any photo
    const bandG = ctx.createLinearGradient(0, (BAND.y - 80) * S, 0, (BAND.y + BAND.h + 80) * S);
    bandG.addColorStop(0, 'rgba(0,0,0,0)');
    bandG.addColorStop(0.5, 'rgba(0,0,0,0.35)');
    bandG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bandG;
    ctx.fillRect(0, (BAND.y - 80) * S, W, (BAND.h + 160) * S);
    ctx.restore();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  // Soft drop shadow used on all floating text - keeps it readable over any background
  // without ever drawing a box, pill, or panel behind it.
  const txt = (sizePx, weight, family, color, blur = 10) => {
    ctx.font = `${weight} ${Math.round(sizePx)}px ${family}`;
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = blur * S;
    ctx.shadowOffsetY = 1.5 * S;
  };

  /* ── kicker - sentence-case label, no pill, no box ── */
  const kicker = `${mode.label || 'Activity'} · ${dayLabel(activity.startTime)}`;
  txt(22 * S, 700, FF, 'rgba(255,255,255,0.78)');
  drawSpaced(ctx, kicker, W / 2, 170 * S, 1.5 * S);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  /* ── title - big elegant serif, just text with a shadow ── */
  ctx.font = `800 ${Math.round(76 * S)}px ${FS}`;
  const tLines = wrapLines(ctx, title, W - 220 * S, 2);
  let headerEnd = 290 * S + (tLines.length - 1) * 94 * S;
  ctx.fillStyle = ink.main;
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 14 * S;
  ctx.shadowOffsetY = 2 * S;
  tLines.forEach((ln, i) => ctx.fillText(ln, W / 2, 290 * S + i * 94 * S));
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  /* ── caption - soft white serif, just text ── */
  if (caption) {
    ctx.font = `500 ${Math.round(40 * S)}px ${FS}`;
    ctx.fillStyle = ink.soft;
    const cLines = wrapLines(ctx, caption, W - 260 * S, 2);
    const c0 = headerEnd + 90 * S;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 10 * S;
    ctx.shadowOffsetY = 1.5 * S;
    cLines.forEach((ln, i) => ctx.fillText(ln, W / 2, c0 + i * 58 * S));
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    headerEnd = c0 + (cLines.length - 1) * 58 * S;
  }

  /* Where hero stats may go before the map content.
     Hero rows must END (value baseline + descender) by ~1140 so the secondary
     stats line at y=1185 has clean breathing room below them. */
  const heroBottomCard = bg === 'map' ? 1130 : BAND.y - 160;

  /* ── hero stat rows - Distance · Speed · Time, floating text only ──
     Label, then a HUGE bold value below it.
     Layout math (in CARD units, scaled by S):
       label baseline at y0            (font 20px → ascender ~15px)
       value baseline at y0 + lvGap   (font vSize → ascender ~0.72·vSize)
     For NO overlap, lvGap must be > value ascender, i.e. lvGap > 0.72·vSize.
     With vSize=92, lvGap must be ≥ 66. We use 90 for generous breathing room.
     Pitch (row-to-row) must be > lvGap + value descender (~0.25·vSize=23) +
     label ascender (15) + visual gap. With vSize=92: pitch ≥ 90+23+15+20 = 148.
     We use 180 so consecutive rows never touch. */
  const HERO = {
    distance: { label: 'Distance', value: `${distValue(Number(activity.distanceKm) || 0)}`, unit: 'km' },
    time: { label: 'Time', value: durationWord(Number(activity.durationSec) || 0), unit: '' },
    avgSpeed: { label: 'Speed', value: Number(activity.avgSpeedKmh) > 0 ? `${Number(activity.avgSpeedKmh).toFixed(1)}` : '-', unit: Number(activity.avgSpeedKmh) > 0 ? 'km/h' : '' },
  };
  const heroRows = stats.filter((k) => HERO[k]).map((k) => ({ key: k, ...HERO[k] }));

  if (heroRows.length) {
    const availTop = headerEnd + 110 * S;
    const maxBottom = heroBottomCard * S - 20 * S;
    const basePitch = 180 * S;      // row-to-row baseline distance
    const labelToValue = 90 * S;    // gap between label baseline and value baseline
    const total0 = (heroRows.length - 1) * basePitch + labelToValue;
    const free = maxBottom - availTop;
    let scale = 1;
    if (free < total0 + 60 * S && free > 180 * S) scale = Math.max(0.72, (free - 30 * S) / (total0 + 30 * S));
    const pitch = basePitch * scale;
    let startY;
    if (free >= total0 * scale + 80 * S) {
      startY = availTop + (free - total0 * scale) / 2;
    } else {
      startY = Math.max(availTop, maxBottom - total0 * scale);
    }

    heroRows.forEach((r, i) => {
      const y0 = startY + i * pitch;
      // Small label - soft white, light tracking
      ctx.font = `600 ${Math.round(22 * S * scale)}px ${FF}`;
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 8 * S;
      ctx.shadowOffsetY = 1.5 * S;
      drawSpaced(ctx, r.label, W / 2, y0, 1.5 * S * scale);

      // Huge bold value - the hero of each row (92px is big but doesn't crash into the label)
      let vSize = 92 * S * scale;
      ctx.font = `800 ${Math.round(vSize)}px ${FS}`;
      const cap = W - 220 * S;
      const vw = ctx.measureText(r.value).width;
      if (vw > cap) { vSize = (vSize * cap) / vw; ctx.font = `800 ${Math.round(vSize)}px ${FS}`; }
      ctx.fillStyle = ink.main;
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 14 * S;
      ctx.shadowOffsetY = 2 * S;

      // If there's a unit, render value + unit inline (value big, unit small)
      if (r.unit) {
        const unitSize = vSize * 0.38;
        const valueW = ctx.measureText(r.value).width;
        ctx.font = `700 ${Math.round(unitSize)}px ${FF}`;
        const unitW = ctx.measureText(' ' + r.unit).width;
        const totalW = valueW + unitW;
        const startX = W / 2 - totalW / 2;
        ctx.textAlign = 'left';
        // Value (big)
        ctx.font = `800 ${Math.round(vSize)}px ${FS}`;
        ctx.fillStyle = ink.main;
        ctx.fillText(r.value, startX, y0 + labelToValue * scale);
        // Unit (small, baseline-aligned to value)
        ctx.font = `700 ${Math.round(unitSize)}px ${FF}`;
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.fillText(' ' + r.unit, startX + valueW, y0 + labelToValue * scale - (vSize - unitSize) * 0.18);
        ctx.textAlign = 'center';
      } else {
        ctx.fillText(r.value, W / 2, y0 + labelToValue * scale);
      }
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    });
  }

  /* ── secondary stat row (Max speed / Elevation / Eco) - floating text, separated by dots
     e.g.  42.8 km/h Max speed · 612 m Elevation · 87 Eco score
     Fixed just above the route band, so nothing ever overlaps it. */
  const secondaryStats = [];
  if (stats.includes('maxSpeed') && hasMax) secondaryStats.push({ label: 'Max speed', value: `${Number(activity.maxSpeedKmh).toFixed(1)} km/h` });
  if (stats.includes('elevation') && hasEle) secondaryStats.push({ label: 'Elevation', value: `${Math.round(Number(activity.elevationGainM) || 0)} m` });
  if (stats.includes('eco')) secondaryStats.push({ label: 'Eco score', value: `${Math.round(Number(activity.ecoScore) || 0)}` });

  if (secondaryStats.length) {
    const secY = (BAND.y - 24) * S;
    ctx.font = `600 ${Math.round(22 * S)}px ${FF}`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 10 * S;
    ctx.shadowOffsetY = 1.5 * S;
    // Build "value LABEL · value LABEL · value LABEL" string, render centered
    const parts = secondaryStats.map((s) => `${s.value} ${s.label}`);
    const joined = parts.join('   ·   ');
    ctx.fillText(joined, W / 2, secY);
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  }

  /* ── photo mode: orange route drawn directly on the photo (no map tiles) ── */
  if (bg === 'photo') {
    const pts = validRoute(activity.route);
    if (pts.length >= 2) {
      // Soft gradient scrim behind the route for readability
      ctx.save();
      const scrim = ctx.createLinearGradient(0, (BAND.y - 50) * S, 0, (BAND.y + BAND.h + 50) * S);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(0.15, 'rgba(0,0,0,0.28)');
      scrim.addColorStop(0.5, 'rgba(0,0,0,0.45)');
      scrim.addColorStop(0.85, 'rgba(0,0,0,0.38)');
      scrim.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, (BAND.y - 70) * S, W, (BAND.h + 140) * S);
      ctx.restore();

      // Map route coords directly into the band area - no map tiles at all
      const b = routeBounds(pts);
      const padFrac = 0.06; // minimal padding so route fills the area
      const bw = BAND.w * (1 - padFrac);
      const bh = BAND.h * (1 - padFrac);
      const cx = BAND.x + BAND.w / 2;
      const cy = BAND.y + BAND.h / 2;
      const spanLng = Math.max(b.maxLng - b.minLng, 0.0001);
      const spanLat = Math.max(b.maxLat - b.minLat, 0.0001);
      const midLng = (b.minLng + b.maxLng) / 2;
      const midLat = (b.minLat + b.maxLat) / 2;
      const cosLat = Math.cos((midLat * Math.PI) / 180);
      const scaleX = bw / (spanLng * cosLat);
      const scaleY = bh / spanLat;
      const scale = Math.min(scaleX, scaleY) * S;
      const toPx = (p) => [
        (cx * S) + (p.lng - midLng) * cosLat * scale,
        (cy * S) - (p.lat - midLat) * scale,
      ];
      paintTrack(ctx, pts.map(toPx), S);
    }
  }

  /* bottom - ROAM wordmark only, no gold lines, no leaf dot.
     Just clean typography with a soft shadow, sitting on the bottom scrim. */
  ctx.font = `700 ${Math.round(13 * S)}px ${FF}`;
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 10 * S;
  drawSpaced(ctx, 'GREENROUTE', W / 2, 1836 * S, 6 * S);

  ctx.font = `800 ${Math.round(48 * S)}px ${FF}`;
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 12 * S;
  ctx.shadowOffsetY = 2 * S;
  drawSpaced(ctx, 'ROAM', W / 2, 1890 * S, 18 * S);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
}

function dayLabel(iso) {
  try {
    return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  } catch { return ''; }
}

export function createCardCanvas(w = CARD_W, h = CARD_H) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export async function ensureFonts() {
  try {
    if (!document.fonts || typeof document.fonts.load !== 'function') return;
    const probe = 'ROAM 0123456789 Morning Ride km/h';
    await Promise.all([
      document.fonts.load('800 60px "Outfit"', probe),
      document.fonts.load('800 60px "Newsreader"', probe),
      document.fonts.load('700 30px "Outfit"', probe),
    ]);
    await document.fonts.ready;
  } catch { /* fonts are optional */ }
}
