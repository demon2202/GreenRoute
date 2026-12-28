const express = require('express');
const router = express.Router();
const https = require('https');
const multer = require('multer');

const TerraActivity = require('../models/TerraActivity');
const TerraVideo = require('../models/TerraVideo');
const { ensureAuth } = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const {
  computeMetrics,
  ecoMetrics,
  cleanRoute,
  durationSeconds,
} = require('../utils/terraMath');

/* ─────────────────────────────────────────────────────────────
   Photo upload (multipart) - stored as base64 data URI in MongoDB.
   No files written to disk. The photo lives inside the activity
   document, so everything is self-contained and survives restarts.
───────────────────────────────────────────────────────────── */
const upload = multer({
  storage: multer.memoryStorage(), // keep file in memory, not on disk
  limits: { fileSize: 8 * 1024 * 1024, files: 1 }, // 8MB limit (base64 grows ~33%)
  fileFilter: (_req, file, cb) => {
    if (!file || !/^image\//.test(file.mimetype)) {
      return cb(new Error('Only image uploads are allowed'));
    }
    cb(null, true);
  },
});

const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!file || !['video/mp4', 'video/webm', 'video/quicktime'].includes(file.mimetype)) {
      return cb(new Error('Choose an MP4, WebM, or MOV video.'));
    }
    cb(null, true);
  },
});

// L-05: reject header-only/tiny files and unknown MP4 brands / non-WebM EBML.
const MIN_VIDEO_BYTES = 1024;
const VALID_FTYP_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso7', 'iso8', 'iso9',
  'mp41', 'mp42', 'avc1', 'av01', 'hvc1', 'hev1', 'dby1', 'dav1',
  'M4V ', 'M4VH', 'M4VP', 'qt  ',
  '3gp4', '3gp5', '3gp6', '3gp7', '3gp8', '3gp9', '3g2a', '3g2b', '3g2c',
  'dash', 'msnv', 'MSNV', 'NDAS', 'ndas', 'F4V ', 'f4v ', 'mmp4', 'mp71',
]);

function detectVideoMime(buffer) {
  if (!buffer || buffer.length < 12) return null;

  // WebM: EBML magic + DocType "webm" inside the EBML header (first 128 bytes).
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    const limit = Math.min(buffer.length - 7, 128);
    for (let i = 4; i <= limit; i++) {
      if (buffer[i] === 0x42 && buffer[i + 1] === 0x82 && buffer[i + 2] === 0x84) {
        return buffer.subarray(i + 3, i + 7).toString('ascii') === 'webm' ? 'video/webm' : null;
      }
    }
    return null;
  }

  // ISO BMFF (MP4/MOV/3GP): ftyp box with a recognized brand.
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (!VALID_FTYP_BRANDS.has(brand)) return null;
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  return null;
}

function detectImageMime(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a') return 'image/gif';
  return null;
}

router.post('/media', ensureAuth, (req, res) => {
  upload.single('photo')(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'Image is too large (max 8 MB).' : err.message || 'Upload failed';
      return res.status(400).json({ error: message });
    }
    if (!req.file) return res.status(400).json({ error: 'No image provided' });
    const detectedMime = detectImageMime(req.file.buffer);
    if (!detectedMime) return res.status(400).json({ error: 'Invalid or unsupported image file.' });
    // Convert to base64 data URI - stored directly in MongoDB, no file system.
    // The MIME type is set from file bytes, never from the multipart declaration.
    const base64 = req.file.buffer.toString('base64');
    const dataUri = `data:${detectedMime};base64,${base64}`;
    res.status(201).json({ url: dataUri });
  });
});

/* ─────────────────────────────────────────────────────────────
   Free map tiles proxy - multi-source so a card map ALWAYS gets a
   real basemap. Sources tried in order until one succeeds:
     normal/light → OSM standard → Carto Voyager → Carto Positron
     dark         → OSM standard (client inverts it to a black map)
                    → Carto Positron (still light, so the client
                      invert keeps visible streets)
     carto_dark   → Carto dark-matter (legacy/no-filter black)
   Fetched server-side (Node 14/16+ via the built-in https module - no global
   fetch required), returned with long cache headers + LRU.
───────────────────────────────────────────────────────────── */
const TILE_SUBDOMAINS = ['a', 'b', 'c', 'd'];
const TILE_SOURCES = {
  normal: [
    { name: 'osm' },
    { name: 'carto', map: 'rastertiles/voyager' },
    { name: 'carto', map: 'rastertiles/positron' },
  ],
  light: [
    { name: 'osm' },
    { name: 'carto', map: 'rastertiles/voyager' },
  ],
  dark: [
    { name: 'osm' },
    { name: 'carto', map: 'rastertiles/positron' },
  ],
  carto_dark: [{ name: 'carto', map: 'dark_all' }],
  carto_light: [{ name: 'carto', map: 'light_all' }],
};
const tileCache = new Map();
const TILE_CACHE_MAX = 1200;
const TILE_UA = 'GreenRoute-Terra/2.1 (eco navigation app; share-card map renderer; demo use)';

function tileUrl(src, z, x, y) {
  if (src.name === 'carto') {
    const sub = TILE_SUBDOMAINS[(x * 7 + y * 3) % TILE_SUBDOMAINS.length];
    return `https://${sub}.basemaps.cartocdn.com/${src.map}/${z}/${x}/${y}.png`;
  }
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

/* Fetch a remote binary over HTTPS with the built-in https module. Uses NO
   global fetch(), so the tile proxy works on Node 14/16/18+ alike - a Node
   version without fetch used to make every tile silently fail with a 502. */
function httpsGetBuffer(url, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: { 'User-Agent': TILE_UA, Accept: 'image/*' },
      timeout: timeoutMs,
    }, (res) => {
      const code = res.statusCode || 0;
      if (code < 200 || code >= 300) {
        res.resume();
        return reject(new Error(`HTTP ${code}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

router.get('/tile/:z/:x/:y', ensureAuth, asyncHandler(async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) {
    return res.status(400).json({ error: 'Invalid tile coordinates' });
  }
  const maxTiles = 2 ** z;
  if (z < 1 || z > 19 || x < 0 || x >= maxTiles || y < 0 || y >= maxTiles) {
    return res.status(400).json({ error: 'Tile out of range' });
  }
  const requestedStyle = typeof req.query.style === 'string' ? req.query.style : '';
  const style = Object.prototype.hasOwnProperty.call(TILE_SOURCES, requestedStyle)
    ? requestedStyle
    : 'normal';
  const sources = TILE_SOURCES[style];

  // Cache hit (keyed by style so each theme keeps its own tiles)
  const styleKey = `${style}/${z}/${x}/${y}`;
  const cached = tileCache.get(styleKey);
  if (cached) {
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(cached);
  }

  // Try each source in order; cache the first that answers.
  let lastErr = null;
  for (const src of sources) {
    const srcKey = `${src.name}:${src.map || ''}/${z}/${x}/${y}`;
    const srcCached = tileCache.get(srcKey);
    let buf = srcCached || null;
    if (!buf) {
      try {
        buf = await httpsGetBuffer(tileUrl(src, z, x, y));
        if (!buf || buf.length === 0) throw new Error(`${src.name} empty response`);
      } catch (err) {
        lastErr = new Error(`${src.name} ${err.message}`);
        buf = null;
      }
    }

    if (buf) {
      tileCache.set(srcKey, buf);
      tileCache.set(styleKey, buf);
      if (tileCache.size > TILE_CACHE_MAX) {
        const firstKey = tileCache.keys().next().value;
        tileCache.delete(firstKey);
      }
      res.set('Content-Type', 'image/png');
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(buf);
    }
  }

  console.warn('[terra tile]', styleKey, lastErr ? lastErr.message : 'no source');
  res.status(502).json({ error: 'Tile source unavailable' });
}));

/* ─────────────────────────────────────────────────────────────
   Helpers
───────────────────────────────────────────────────────────── */
// New ROAM recordings support rides and a combined walk/run activity.
// Legacy modes stay readable in stored documents, but cannot be started anew.
const MODES = new Set(['walkrun', 'cycling']);

function sanitizeText(v, max) {
  return String(v || '')
    .replace(/[<>\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, max);
}

// Photo field accepts either:
//   • a base64 data URI (data:image/...;base64,...) - stored in MongoDB
//   • a relative path /uploads/terra/<hex>.<ext>   (legacy local storage)
//   • an absolute URL to THIS app's own API host   (legacy deployed split origin)
// Anything else is rejected.
const PHOTO_PATH_RE = /^\/uploads\/terra\/[a-f0-9]{16,40}\.(png|jpe?g|webp|gif)$/;
const DATA_URI_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/;
function ownPhotoOrigin(origin) {
  const envOrigin = (process.env.SERVER_URL || '').replace(/\/$/, '');
  return Boolean(
    envOrigin && origin === envOrigin
  );
}
function safePhotoPath(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return '';
  // Base64 data URI - the new primary storage method
  if (s.startsWith('data:image/')) {
    if (!DATA_URI_RE.test(s)) {
      throw Object.assign(new Error('Invalid image data.'), { status: 400 });
    }
    const comma = s.indexOf(',');
    const bytes = Buffer.from(s.slice(comma + 1), 'base64');
    const detectedMime = detectImageMime(bytes);
    const declaredMime = s.slice(5, comma).split(';')[0];
    if (!detectedMime || detectedMime !== declaredMime) {
      throw Object.assign(new Error('Image bytes do not match a supported image format.'), { status: 400 });
    }
    return s.slice(0, 20_000_000); // ~15MB max (base64 of ~11MB original)
  }
  // Legacy: file path or URL
  let pathOnly = s;
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (!ownPhotoOrigin(u.origin)) {
        throw Object.assign(new Error('Invalid photo URL - use a photo you uploaded to TERRA.'), { status: 400 });
      }
      pathOnly = u.pathname;
    } catch (err) {
      if (err && err.status) throw err;
      throw Object.assign(new Error('Invalid photo URL - use a photo you uploaded to TERRA.'), { status: 400 });
    }
  }
  if (!PHOTO_PATH_RE.test(pathOnly)) {
    throw Object.assign(new Error('Invalid photo path - use a photo you uploaded to TERRA.'), { status: 400 });
  }
  return pathOnly.slice(0, 400);
}

const CARD_STATS_ALL = new Set(['distance', 'time', 'avgSpeed', 'maxSpeed', 'elevation', 'eco']);
function sanitizeCardStats(v) {
  if (!Array.isArray(v)) return undefined; // not provided → leave default
  const set = new Set(v.map((k) => String(k)).filter((k) => CARD_STATS_ALL.has(k)));
  return set; // caller decides final ordering
}
const STAT_ORDER = ['distance', 'time', 'avgSpeed', 'maxSpeed', 'elevation', 'eco'];

function normalizeMapStyle(v) {
  // 'light' was an early experiment (near-white map) - map it to the
  // standard colourful 'normal' so nothing ever renders white.
  return v === 'dark' ? 'dark' : 'normal';
}

/**
 * Compute final authoritative activity from a submitted track.
 * Server derives every metric itself from the GPS points - client numbers
 * are never trusted.
 */
function buildActivity(userId, body) {
  const mode = String(body.mode || 'cycling').toLowerCase();
  if (!MODES.has(mode)) throw Object.assign(new Error('Invalid activity mode'), { status: 400 });

  const startISO = body.startTime;
  const endISO = body.endTime;
  const s = new Date(startISO).getTime();
  const e = new Date(endISO).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) {
    throw Object.assign(new Error('Valid startTime / endTime are required'), { status: 400 });
  }

  const route = cleanRoute(body.route, 4000);
  if (route.length < 2) {
    throw Object.assign(new Error('At least two valid GPS points are required'), { status: 400 });
  }

  const dur = durationSeconds(startISO, endISO) || Math.max(1, Math.round((e - s) / 1000));
  if (dur < 1) throw Object.assign(new Error('Activity duration must be at least 1 second'), { status: 400 });

  const m = computeMetrics(route, mode, dur);
  const eco = ecoMetrics(mode, m.distanceKm);

  const now = new Date();
  return {
    user: userId,
    mode,
    title: sanitizeText(body.title, 80) || defaultTitle(mode, s),
    caption: sanitizeText(body.caption, 220),
    bg: ['map', 'photo'].includes(body.bg) ? body.bg : 'map', // solid colour removed from TERRA
    // Fresh recordings keep the schema default (dark = TERRA's signature
    // black map) unless the caller explicitly chose a style.
    ...(body.mapStyle !== undefined ? { mapStyle: normalizeMapStyle(body.mapStyle) } : {}),
    photo: safePhotoPath(body.photo),
    cardStats: (() => {
      const s = sanitizeCardStats(body.cardStats);
      return s === undefined ? undefined : STAT_ORDER.filter((k) => s.has(k));
    })(),
    startTime: new Date(s),
    endTime: new Date(e),
    durationSec: dur,
    distanceKm: m.distanceKm,
    avgSpeedKmh: m.avgSpeedKmh,
    maxSpeedKmh: m.maxSpeedKmh,
    elevationGainM: m.hasElevation ? m.elevationGainM : 0,
    elevationLossM: m.hasElevation ? m.elevationLossM : 0,
    hasElevation: m.hasElevation,
    co2SavedKg: eco.co2SavedKg,
    caloriesKcal: eco.caloriesKcal,
    ecoScore: eco.ecoScore,
    route,
    bounds: m.bounds,
    createdAt: now,
  };
}

function defaultTitle(mode, startMs) {
  const h = new Date(startMs).getHours();
  const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
  const modeLabel = { walkrun: 'Walk + Run', walking: 'Walk', running: 'Run', cycling: 'Ride', driving: 'Drive' }[mode] || 'Activity';
  return `${part} ${modeLabel}`;
}

/* ─────────────────────────────────────────────────────────────
   CRUD (all scoped to the authenticated user - ownership enforced)
───────────────────────────────────────────────────────────── */
// Downsample a recorded route for gallery previews. The list endpoint must not
// ship full tracks (thousands of points × 100 activities was a multi-MB payload
// that stalled the home screen). 80 points are plenty for a thumbnail.
function previewRoute(route) {
  const pts = Array.isArray(route) ? route : [];
  if (pts.length <= 80) return pts;
  const step = (pts.length - 1) / 79;
  const out = [];
  for (let i = 0; i < 80; i++) out.push(pts[Math.round(i * step)]);
  return out;
}

router.get('/activities', ensureAuth, async (req, res) => {
  try {
    const [docs, videoIds] = await Promise.all([
      TerraActivity.find({ user: req.user.id })
        .sort({ startTime: -1, createdAt: -1 })
        .limit(100)
        .lean(),
      TerraVideo.find({ user: req.user.id }).select('activity').lean(),
    ]);
    const withVideo = new Set(videoIds.map((v) => String(v.activity)));
    // Never send stored photos (base64 data URIs, up to 15 MB each) or full
    // routes in the list response. Cards fetch the photo lazily from
    // /activities/:id/photo and draw from previewRoute.
    const light = docs.map(({ photo, route, ...rest }) => ({
      ...rest,
      hasPhoto: Boolean(photo),
      hasVideo: withVideo.has(String(rest._id)),
      previewRoute: previewRoute(route),
    }));
    res.json(light);
  } catch (err) {
    console.error('[terra list]', err.message);
    res.status(500).json({ error: 'Failed to load journeys.' });
  }
});

// Stream a stored journey photo. The browser cannot attach a Bearer token to
// <img src>, so the client fetches this with axios as a blob and caches it.
router.get('/activities/:id/photo', ensureAuth, async (req, res) => {
  try {
    const doc = await TerraActivity.findOne({ _id: req.params.id, user: req.user.id })
      .select('photo')
      .lean();
    if (!doc || !doc.photo) return res.status(404).json({ error: 'No photo for this journey.' });

    const photo = doc.photo;
    if (photo.startsWith('data:image/')) {
      const comma = photo.indexOf(',');
      const meta = photo.slice(5, comma);
      const mime = meta.split(';')[0] || 'image/jpeg';
      const buf = Buffer.from(photo.slice(comma + 1), 'base64');
      res.set('Cache-Control', 'private, max-age=86400');
      res.type(mime).send(buf);
      return;
    }
    // Legacy /uploads path - served by express.static on the same host.
    if (PHOTO_PATH_RE.test(photo)) {
      res.set('Cache-Control', 'private, max-age=86400');
      return res.redirect(302, photo);
    }
    return res.status(404).json({ error: 'No photo for this journey.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Journey not found.' });
    console.error('[terra photo]', err.message);
    res.status(500).json({ error: 'Failed to load photo.' });
  }
});

router.post('/activities', ensureAuth, async (req, res) => {
  let activity;
  try {
    activity = buildActivity(req.user.id, req.body || {});
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }

  try {
    const doc = await TerraActivity.create(activity);
    res.status(201).json(doc);
  } catch (err) {
    console.error('[terra create]', err.message);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: Object.values(err.errors).map((x) => x.message).join('; ') });
    }
    res.status(500).json({ error: 'Failed to save activity.' });
  }
});

router.post('/activities/:id/video', ensureAuth, (req, res) => {
  videoUpload.single('video')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const message = uploadErr.code === 'LIMIT_FILE_SIZE'
        ? 'Video is too large (maximum 12 MB).'
        : uploadErr.message || 'Video upload failed.';
      return res.status(400).json({ error: message });
    }
    if (!req.file) return res.status(400).json({ error: 'Choose a video to upload.' });
    if (req.file.buffer.length < MIN_VIDEO_BYTES) {
      return res.status(400).json({ error: 'Video is too small (minimum 1 KB).' });
    }

    const detectedMime = detectVideoMime(req.file.buffer);
    if (!detectedMime || (req.file.mimetype !== detectedMime && !(req.file.mimetype === 'application/octet-stream' && detectedMime === 'video/mp4'))) {
      return res.status(400).json({ error: 'Video bytes do not match a supported MP4, WebM, or MOV file.' });
    }

    try {
      const activity = await TerraActivity.findOne({ _id: req.params.id, user: req.user.id }).select('_id').lean();
      if (!activity) return res.status(404).json({ error: 'Journey not found.' });
      await TerraVideo.findOneAndUpdate(
        { activity: activity._id, user: req.user.id },
        { $set: { mimeType: detectedMime, data: req.file.buffer, size: req.file.size, updatedAt: new Date() } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
      );
      return res.status(201).json({ hasVideo: true, size: req.file.size, mimeType: detectedMime });
    } catch (err) {
      if (err.name === 'CastError') return res.status(404).json({ error: 'Journey not found.' });
      console.error('[terra video upload]', err.message);
      return res.status(500).json({ error: 'Could not save this video.' });
    }
  });
});

/* With .lean(), mongoose can hand back BSON Binary instead of a Node Buffer.
   Binary.length is a *method*, which produced an invalid Content-Length
   header and broke video playback. Normalise before touching bytes. */
function binaryToBuffer(raw) {
  if (Buffer.isBuffer(raw)) return raw;
  if (raw && typeof raw.value === 'function') {
    const value = raw.value(true);
    if (Buffer.isBuffer(value)) return value;
    if (value?.buffer) return Buffer.from(value.buffer);
  }
  if (raw?.buffer) return Buffer.from(raw.buffer);
  return Buffer.from(raw || []);
}

router.get('/activities/:id/video', ensureAuth, async (req, res) => {
  try {
    const video = await TerraVideo.findOne({ activity: req.params.id, user: req.user.id }).lean();
    if (!video) return res.status(404).json({ error: 'No video for this journey.' });
    const data = binaryToBuffer(video.data);
    const range = req.headers.range;
    res.set({
      'Accept-Ranges': 'bytes',
      'Content-Type': video.mimeType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : data.length - 1;
      if (!match[1] && match[2]) {
        const suffix = Number(match[2]);
        start = Math.max(0, data.length - suffix);
        end = data.length - 1;
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= data.length) {
        return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
      }
      end = Math.min(end, data.length - 1);
      res.status(206).set({ 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${data.length}` });
      return res.end(data.subarray(start, end + 1));
    }
    res.set('Content-Length', data.length);
    return res.end(data);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Journey not found.' });
    console.error('[terra video get]', err.message);
    return res.status(500).json({ error: 'Could not load this video.' });
  }
});

router.delete('/activities/:id/video', ensureAuth, async (req, res) => {
  try {
    await TerraVideo.findOneAndDelete({ activity: req.params.id, user: req.user.id });
    return res.json({ hasVideo: false });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Journey not found.' });
    return res.status(500).json({ error: 'Could not remove this video.' });
  }
});

router.get('/activities/:id', ensureAuth, async (req, res) => {
  try {
    const doc = await TerraActivity.findOne({ _id: req.params.id, user: req.user.id }).lean();
    if (!doc) return res.status(404).json({ error: 'Journey not found.' });
    const hasVideo = await TerraVideo.exists({ activity: doc._id, user: req.user.id });
    res.json({ ...doc, hasVideo: Boolean(hasVideo) });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Journey not found.' });
    console.error('[terra get]', err.message);
    res.status(500).json({ error: 'Failed to load journey.' });
  }
});

// Partial update: only editable story fields (title, caption, bg, photo).
// Metrics are NEVER client-editable.
router.patch('/activities/:id', ensureAuth, async (req, res) => {
  try {
    const doc = await TerraActivity.findOne({ _id: req.params.id, user: req.user.id });
    if (!doc) return res.status(404).json({ error: 'Journey not found.' });

    const b = req.body || {};
    if (b.title !== undefined) doc.title = sanitizeText(b.title, 80);
    if (b.caption !== undefined) doc.caption = sanitizeText(b.caption, 220);
    if (b.videoCaption !== undefined) doc.videoCaption = sanitizeText(b.videoCaption, 120);
    // Only Map and Photo exist now - any stray colour value is coerced to Map.
    if (b.bg !== undefined) doc.bg = ['map', 'photo'].includes(b.bg) ? b.bg : 'map';
    if (b.mapStyle !== undefined) doc.mapStyle = normalizeMapStyle(b.mapStyle);
    if (b.cardStats !== undefined) {
      const s = sanitizeCardStats(b.cardStats);
      if (s) doc.cardStats = STAT_ORDER.filter((k) => s.has(k));
    }
    if (b.photo !== undefined) {
      try {
        doc.photo = safePhotoPath(b.photo);
      } catch (e) {
        if (e && e.status) return res.status(e.status).json({ error: e.message });
        throw e;
      }
    }

    await doc.save();
    res.json(doc);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Journey not found.' });
    console.error('[terra patch]', err.message);
    res.status(500).json({ error: 'Failed to update journey.' });
  }
});

router.delete('/activities/:id', ensureAuth, async (req, res) => {
  try {
    const doc = await TerraActivity.findOneAndDelete({ _id: req.params.id, user: req.user.id });
    if (!doc) return res.status(404).json({ error: 'Journey not found.' });
    try {
      await TerraVideo.deleteOne({ activity: doc._id });
    } catch (cleanupErr) {
      console.error('[terra delete video]', cleanupErr.message);
    }
    res.json({ message: 'Journey deleted.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Journey not found.' });
    console.error('[terra delete]', err.message);
    res.status(500).json({ error: 'Failed to delete journey.' });
  }
});

module.exports = router;
