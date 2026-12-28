const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { ensureAuth } = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const { generateToken } = require('../utils/token');
const rateLimit = require('express-rate-limit');

const sanitizeName = (s) =>
    String(s).replace(/[<>\x00-\x1F\x7F]/g, '').trim().slice(0, 50);

const isNonEmptyString = (value) =>
    typeof value === 'string' && value.trim().length > 0;

const toFiniteNumber = (value) => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : NaN;
    }
    return NaN;
};

const isStrictNumberInRange = (min, max) => (value) =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const isStringWithin = (max) => (value) =>
    typeof value === 'string' && value.length <= max;

const GR_TEST_MODE = process.env.GR_TEST_MODE === '1' && process.env.NODE_ENV !== 'production';

const proxyRouteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: GR_TEST_MODE ? 1000000 : 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  validate: { keyGeneratorIpFallback: false },
  message: { error: 'Too many route requests. Please wait 15 minutes before trying again.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const routeCache = new Map();
const ROUTE_CACHE_TTL_MS = 3 * 60 * 1000;

const getCachedRoute = (key) => {
  const entry = routeCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > ROUTE_CACHE_TTL_MS) {
    routeCache.delete(key);
    return null;
  }
  return entry.data;
};

const setCachedRoute = (key, data) => {
  routeCache.set(key, { data, ts: Date.now() });
  if (routeCache.size > 2000) {
    const oldestKey = routeCache.keys().next().value;
    if (oldestKey) routeCache.delete(oldestKey);
  }
};

const fetch = (...args) => import('node-fetch').then(({ default: f }) => f(...args));

// Mapbox client is created lazily (first /route request) so that the
// server can still boot when MAPBOX_API_KEY is not configured (local dev).
// Route planning returns a clear 503 when the key is missing.
let directionsClient = null;
function getDirectionsClient() {
  if (!directionsClient) {
    const mbxClient     = require('@mapbox/mapbox-sdk');
    const mbxDirections = require('@mapbox/mapbox-sdk/services/directions');
    directionsClient    = mbxDirections(mbxClient({ accessToken: process.env.MAPBOX_API_KEY }));
  }
  return directionsClient;
}

const EMISSIONS = { driving: 0.21, cycling: 0.0, walking: 0.0, transit: 0.04 };

const PROFILES = {
  walking: { profile: 'walking',         mode: 'walking' },
  cycling: { profile: 'cycling',         mode: 'cycling' },
};

function calcCalories(mode, distKm) {
  if (mode === 'walking') return Math.round(distKm * 65);
  if (mode === 'cycling') return Math.round(distKm * 40);
  return 0;
}

function calcDifficulty(mode, distKm) {
  if (mode === 'driving' || mode === 'transit') return 'Easy';
  if (mode === 'walking') {
    if (distKm < 1)  return 'Easy';
    if (distKm < 4)  return 'Moderate';
    return 'Challenging';
  }
  if (mode === 'cycling') {
    if (distKm < 4)  return 'Easy';
    if (distKm < 12) return 'Moderate';
    return 'Challenging';
  }
  return 'Moderate';
}

function calcCost(mode, distKm) {
  if (mode === 'driving') return Math.round(distKm * 8);
  if (mode === 'transit') return Math.min(Math.max(Math.round(distKm * 2.5), 10), 60);
  return 0;
}

function arrivalTime(durMin) {
  const t = new Date(Date.now() + durMin * 60000);
  return t.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function buildSteps(leg, mode) {
  if (!leg?.steps?.length) return [];
  return leg.steps.map((s) => {
    const maneuver  = s.maneuver || {};
    const type      = maneuver.type     || 'continue';
    const modifier  = maneuver.modifier || null;
    const name = s.name || '';
    const roadRef = s.ref || '';
    const destinations = s.destinations || maneuver.destinations || '';
    const exit = maneuver.exit;
    const roadName = name || roadRef;
    const road = roadName ? ` onto ${roadName}` : '';
    const toward = destinations ? ` toward ${destinations}` : '';
    let instruction = String(maneuver.instruction || '').trim();

    // Keep Mapbox's maneuver when it is detailed; fill in road and signed
    // destination context only when those fields are actually supplied.
    const generic = !instruction || /^(continue|turn left|turn right|turn slightly left|turn slightly right|turn sharp left|turn sharp right)\.?$/i.test(instruction);
    if (generic) {
      const dir = modifier || 'straight';
      switch (type) {
        case 'depart': instruction = `Start${roadName ? ` on ${roadName}` : ''}${toward}`; break;
        case 'turn': instruction = `Turn ${dir}${road}${toward}`; break;
        case 'end of road': instruction = `At the end of the road, turn ${dir}${road}${toward}`; break;
        case 'merge': instruction = `Merge ${dir}${road}${toward}`; break;
        case 'fork': instruction = `At the fork, keep ${dir}${road}${toward}`; break;
        case 'on ramp': instruction = `Take the ramp${road}${toward}`; break;
        case 'off ramp': instruction = `Take the exit${road}${toward}`; break;
        case 'roundabout':
        case 'rotary': instruction = `At the roundabout, take exit ${exit ?? 1}${road}${toward}`; break;
        case 'exit roundabout':
        case 'exit rotary': instruction = `Exit the roundabout${road}${toward}`; break;
        case 'new name': instruction = roadName ? `Continue on ${roadName}${toward}` : 'Continue straight'; break;
        case 'arrive': instruction = 'You have arrived at your destination'; break;
        default: instruction = roadName ? `Continue on ${roadName}${toward}` : `Continue ${dir}`;
      }
    } else if (roadName && !instruction.toLowerCase().includes(roadName.toLowerCase()) && /^(turn|merge|keep|take|continue|exit|at the)/i.test(instruction)) {
      instruction = `${instruction.replace(/[.!?]+$/, '')} onto ${roadName}${toward}`;
    } else if (destinations && !instruction.toLowerCase().includes(destinations.toLowerCase())) {
      instruction = `${instruction.replace(/[.!?]+$/, '')} toward ${destinations}`;
    }

    if (mode === 'walking') {
      if (type === 'depart') instruction = `Head ${modifier || 'forward'}${roadName ? ` on ${roadName}` : ''}${toward}`;
      if (type === 'arrive') instruction = 'You have arrived at your destination';
    }
    if (mode === 'cycling') {
      if (type === 'depart') instruction = `Start cycling ${modifier || 'forward'}${roadName ? ` on ${roadName}` : ''}${toward}`;
      if (type === 'arrive') instruction = 'You have arrived at your destination';
      if (type === 'turn' && (modifier === 'sharp right' || modifier === 'sharp left'))
        instruction += ' - watch for cycle lane';
    }

    return {
      instruction,
      distance: s.distance || 0,
      duration: s.duration || 0,
      type,
      modifier,
      name,
      ref: roadRef,
      destinations,
      road: roadName,
      location: maneuver.location || null,
    };
  });
}

/* ─────────────────────────────────────────────────────────────
   ROUTE PLANNING
───────────────────────────────────────────────────────────── */
router.post('/route', ensureAuth, proxyRouteLimiter, async (req, res) => {
  const { origin, destination, transportModes } = req.body;

  if (!origin?.coordinates || !destination?.coordinates)
    return res.status(400).json({ error: 'Origin and destination coordinates required.' });
  if (!Array.isArray(origin.coordinates) || origin.coordinates.length !== 2)
    return res.status(400).json({ error: 'Invalid origin coordinates.' });
  if (!Array.isArray(destination.coordinates) || destination.coordinates.length !== 2)
    return res.status(400).json({ error: 'Invalid destination coordinates.' });
  if (![...origin.coordinates, ...destination.coordinates].every(Number.isFinite))
    return res.status(400).json({ error: 'Coordinates must be numbers.' });
  if (!Array.isArray(transportModes) || transportModes.length === 0)
    return res.status(400).json({ error: 'At least one transport mode required.' });

  const [oLng, oLat] = origin.coordinates;
  const [dLng, dLat] = destination.coordinates;
  if (Math.abs(oLat) > 90 || Math.abs(oLng) > 180 || Math.abs(dLat) > 90 || Math.abs(dLng) > 180)
    return res.status(400).json({ error: 'Coordinates out of valid range.' });

  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const prefs            = Object.fromEntries(user.preferences || []);

    // Only return modes with routing that actually matches the mode. A
    // driving-road path must never be relabeled as a bus journey.
    const selectedProfiles = transportModes
      .map(m => PROFILES[m.toLowerCase()])
      .filter(Boolean);

    if (!selectedProfiles.length && transportModes.some((mode) => /^(public transit|transit|bus)$/i.test(String(mode))))
      return res.status(422).json({ error: 'Live bus routes and schedules are not configured here. No bus route can be confirmed.' });

    if (!selectedProfiles.length)
      return res.status(400).json({ error: 'No valid transport modes selected.' });

    if (!process.env.MAPBOX_API_KEY)
      return res.status(503).json({ error: 'Route planning is not configured on this server.' });

    // Cache only for this authenticated principal and preference set.
    const cacheKey = `${req.user.id}:${JSON.stringify(prefs)}:${oLng},${oLat}->${dLng},${dLat}:${selectedProfiles.map(p => p.mode).sort().join(',')}`;
    const cached = getCachedRoute(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const promises = selectedProfiles.map(async ({ profile, mode }) => {
      try {
        const resp = await getDirectionsClient().getDirections({
          profile,
          geometries:   'geojson',
          steps:        true,
          overview:     'full',
          alternatives: true,
          language:     'en',
          annotations:  ['distance', 'duration', 'speed'],
          waypoints: [
            { coordinates: origin.coordinates },
            { coordinates: destination.coordinates },
          ],
        }).send();
        return { resp, mode };
      } catch (err) {
        console.error(`[route] ${mode} direction error:`, err.message);
        return { resp: null, mode };
      }
    });

    const results = await Promise.all(promises);
    const output  = [];

    results.forEach(({ resp, mode }) => {
      if (!resp?.body?.routes?.length) return;
      resp.body.routes.slice(0, 2).forEach((route, idx) => {
        const leg = route.legs?.[0];
        if (!leg) return;

        const distKm = (route.distance || 0) / 1000;
        const durMin = Math.round((route.duration || 0) / 60);
        if (distKm < 0.05) return;

        const maxWalk = parseFloat(prefs.maxWalkingDistance) || 99;
        const maxBike = parseFloat(prefs.maxCyclingDistance) || 99;
        if (mode === 'walking' && distKm > maxWalk) return;
        if (mode === 'cycling' && distKm > maxBike) return;

        const drivingKg = distKm * EMISSIONS.driving;
        const modeKg    = distKm * (EMISSIONS[mode] || 0);
        const co2Saved  = Math.max(drivingKg - modeKg, 0);
        const modeLabels = {
          walking: 'Walking',
          cycling: 'Cycling',
          driving: 'Driving',
          transit: 'Transit',
        };
        output.push({
          id:               `${mode}-${idx}-${Date.now()}`,
          name:             idx === 0 ? `${modeLabels[mode]} Route` : `${modeLabels[mode]} Alt.`,
          mode,
          distance:         distKm.toFixed(1),
          duration:         durMin,
          co2Saved:         co2Saved.toFixed(2),
          geometry:         route.geometry,
          steps:            buildSteps(leg, mode),
          calories:         calcCalories(mode, distKm),
          difficulty:       calcDifficulty(mode, distKm),
          cost:             calcCost(mode, distKm),
          estimatedArrival: arrivalTime(durMin),
        });
      });
    });

    if (!output.length)
      return res.status(404).json({ error: 'No routes found. Try different locations or modes.' });

    const priority = prefs.sustainabilityPriority || 'Balanced';
    output.sort((a, b) => {
      if (priority === 'Eco First')   return parseFloat(b.co2Saved) - parseFloat(a.co2Saved);
      if (priority === 'Speed First') return a.duration - b.duration;
      const scoreA = parseFloat(a.co2Saved) * 0.55 - a.duration * 0.012;
      const scoreB = parseFloat(b.co2Saved) * 0.55 - b.duration * 0.012;
      return scoreB - scoreA;
    });

    const sliced = output.slice(0, 8);
    // Store in cache so duplicate requests within 3 min skip the Mapbox API call
    setCachedRoute(cacheKey, sliced);
    res.json(sliced);

  } catch (err) {
    console.error('[route] Unexpected error:', err);
    res.status(500).json({ error: 'Route planning failed. Please try again.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   WEATHER
───────────────────────────────────────────────────────────── */
router.get('/weather', ensureAuth, proxyRouteLimiter, async (req, res) => {
  const { lat, lon } = req.query;

  if (!lat || !lon)
    return res.status(400).json({ error: 'lat and lon are required.' });

  // Validate lat/lon are real numbers within geographic bounds
  const latNum = parseFloat(lat);
  const lonNum = parseFloat(lon);
  if (isNaN(latNum) || isNaN(lonNum))
    return res.status(400).json({ error: 'lat and lon must be numeric.' });
  if (Math.abs(latNum) > 90 || Math.abs(lonNum) > 180)
    return res.status(400).json({ error: 'Coordinates out of valid range.' });

  const key = process.env.OPENWEATHERMAP_API_KEY;
  if (!key) {
    console.warn('[weather] OPENWEATHERMAP_API_KEY not set');
    return res.status(503).json({ error: 'Weather service not configured.' });
  }

  try {
    const url  = `https://api.openweathermap.org/data/2.5/weather?lat=${latNum}&lon=${lonNum}&appid=${key}&units=metric`;
    const resp = await fetch(url);
    const data = await resp.json();

    if (!resp.ok) {
      console.error('[weather] OpenWeatherMap error:', data);
      return res.status(resp.status).json({ error: 'Weather data unavailable.' });
    }

    res.json(data);
  } catch (err) {
    console.error('[weather] Fetch error:', err.message);
    res.status(500).json({ error: 'Weather fetch failed.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   AQI  - proxied through backend so key stays server-side
───────────────────────────────────────────────────────────── */
router.get('/aqi', ensureAuth, proxyRouteLimiter, async (req, res) => {
  const { lat, lon } = req.query;

  if (!lat || !lon)
    return res.status(400).json({ error: 'lat and lon are required.' });

  // Validate lat/lon are real numbers within geographic bounds
  const latNum = parseFloat(lat);
  const lonNum = parseFloat(lon);
  if (isNaN(latNum) || isNaN(lonNum))
    return res.status(400).json({ error: 'lat and lon must be numeric.' });
  if (Math.abs(latNum) > 90 || Math.abs(lonNum) > 180)
    return res.status(400).json({ error: 'Coordinates out of valid range.' });

  const key = process.env.WAQI_API_KEY;
  if (!key) {
    console.warn('[aqi] WAQI_API_KEY not set');
    return res.status(503).json({ error: 'AQI service not configured.' });
  }

  try {
    const url  = `https://api.waqi.info/feed/geo:${latNum};${lonNum}/?token=${key}`;
    const resp = await fetch(url);
    const data = await resp.json();

    if (!resp.ok || data.status !== 'ok') {
      console.error('[aqi] WAQI error:', data);
      return res.status(404).json({ error: 'AQI data not available for this location.' });
    }

    res.json(data);
  } catch (err) {
    console.error('[aqi] Fetch error:', err.message);
    res.status(500).json({ error: 'AQI fetch failed.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   TRIP HISTORY
───────────────────────────────────────────────────────────── */
router.get('/history', ensureAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const sorted = [...(user.tripHistory || [])].sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(sorted);
  } catch (err) {
    console.error('[history GET]', err.message);
    res.status(500).json({ error: 'Failed to fetch trip history.' });
  }
});

router.post('/history', ensureAuth, asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const {
    originName, destinationName,
    originCoords, destinationCoords,
    mode, routeCoordinates, clientId, duration
  } = body;

  const errs = [];
  const MAX_NAME_LEN = 200;
  if (!isNonEmptyString(originName)) errs.push('Origin name required');
  else if (originName.trim().length > MAX_NAME_LEN) errs.push(`Origin name too long (max ${MAX_NAME_LEN} chars)`);
  if (!isNonEmptyString(destinationName)) errs.push('Destination name required');
  else if (destinationName.trim().length > MAX_NAME_LEN) errs.push(`Destination name too long (max ${MAX_NAME_LEN} chars)`);
  const normalizedMode = isNonEmptyString(mode) ? mode.trim().toLowerCase() : '';
  if (!isNonEmptyString(mode)) errs.push('Transport mode required');
  else if (!['walking', 'cycling', 'driving', 'transit'].includes(normalizedMode)) errs.push('Valid transport mode required');
  const durationValue = toFiniteNumber(duration);
  if (!Number.isFinite(durationValue) || durationValue < 1 || durationValue > 24 * 60) errs.push('Valid duration required');
  if (typeof clientId !== 'string' || clientId.length < 8 || clientId.length > 100 || !/^[A-Za-z0-9._:-]+$/.test(clientId)) errs.push('Valid trip request ID required');

  const checkCoords = (c, label) => {
    if (!c || typeof c !== 'object') { errs.push(`${label} coordinates invalid`); return; }
    const lat = toFiniteNumber(c.lat);
    const lng = toFiniteNumber(c.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) { errs.push(`${label} coordinates invalid`); return; }
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) errs.push(`${label} coordinates out of range`);
  };

  checkCoords(originCoords, 'Origin');
  checkCoords(destinationCoords, 'Destination');
  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2 || routeCoordinates.length > 5000) {
    errs.push('Route geometry is required and must contain 2 to 5000 points');
  } else if (routeCoordinates.some((point) => !Array.isArray(point) || point.length !== 2 ||
    !Number.isFinite(toFiniteNumber(point[0])) || !Number.isFinite(toFiniteNumber(point[1])) ||
    Math.abs(toFiniteNumber(point[0])) > 180 || Math.abs(toFiniteNumber(point[1])) > 90)) {
    errs.push('Route geometry contains invalid coordinates');
  }

  if (errs.length) return res.status(400).json({ error: 'Validation failed', details: errs });

  const tripMode = normalizedMode;
  const toRadians = (value) => value * Math.PI / 180;
  const pointDistanceKm = (a, b) => {
    const lat1 = toRadians(a[1]);
    const lat2 = toRadians(b[1]);
    const dLat = lat2 - lat1;
    const dLng = toRadians(b[0] - a[0]);
    const hav = Math.sin(dLat / 2) ** 2
      + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(hav), Math.sqrt(Math.max(0, 1 - hav)));
  };
  const routePoints = routeCoordinates.map((point) => [Number(point[0]), Number(point[1])]);
  const originPoint = [Number(originCoords.lng), Number(originCoords.lat)];
  const destinationPoint = [Number(destinationCoords.lng), Number(destinationCoords.lat)];
  const startGapKm = pointDistanceKm(routePoints[0], originPoint);
  const endGapKm = pointDistanceKm(routePoints[routePoints.length - 1], destinationPoint);
  if (startGapKm > 1.5 || endGapKm > 1.5) {
    return res.status(400).json({ error: 'Route geometry must start and finish near the selected places.' });
  }
  const distanceKm = routePoints.slice(1).reduce((sum, point, index) => sum + pointDistanceKm(routePoints[index], point), 0);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 2000) {
    return res.status(400).json({ error: 'Route geometry distance is invalid.' });
  }
  const safeDistance = distanceKm;
  const emissionsByMode = { walking: 0, cycling: 0, transit: 0.04, driving: 0.21 };
  const serverDuration = Math.max(1, Math.min(24 * 60, Math.round(durationValue)));
  const serverCo2 = Math.max(safeDistance * (0.21 - (emissionsByMode[tripMode] || 0)), 0);
  const serverCalories = tripMode === 'walking'
    ? Math.round(safeDistance * 65)
    : tripMode === 'cycling'
      ? Math.round(safeDistance * 40)
      : 0;

  const newTrip = {
    clientId,
    originName:        originName.trim(),
    destinationName:   destinationName.trim(),
    originCoords:      { lat: Number(originCoords.lat), lng: Number(originCoords.lng) },
    destinationCoords: { lat: Number(destinationCoords.lat), lng: Number(destinationCoords.lng) },
    mode: tripMode,
    distance: parseFloat(safeDistance.toFixed(3)),
    duration: serverDuration,
    co2Saved: parseFloat(serverCo2.toFixed(3)),
    calories: serverCalories,
    date: new Date(),
  };

  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    user.tripHistory = user.tripHistory || [];
    const priorTrip = user.tripHistory.find((trip) => trip.clientId === clientId);
    if (priorTrip) return res.status(200).json({ message: 'Trip already saved', trip: priorTrip });
    user.tripHistory.unshift(newTrip);
    if (user.tripHistory.length > 200) user.tripHistory = user.tripHistory.slice(0, 200);
    if (typeof user.updateAggregatedStats === 'function') user.updateAggregatedStats();
    await user.save();

    res.status(201).json({ message: 'Trip saved', trip: user.tripHistory[0] });
  } catch (err) {
    console.error('[history POST]', err);
    if (err.name === 'ValidationError')
      return res.status(400).json({ error: 'Validation failed', details: Object.values(err.errors).map(e => e.message) });
    res.status(500).json({ error: 'Failed to save trip.' });
  }
}));

router.delete('/history', ensureAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    user.tripHistory = [];
    if (typeof user.updateAggregatedStats === 'function') user.updateAggregatedStats();
    await user.save();
    res.json({ message: 'History cleared.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to clear history.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   SAVED PLACES
───────────────────────────────────────────────────────────── */
router.get('/saved-places', ensureAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id, 'savedPlaces').lean();
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json(user.savedPlaces || []);
  } catch (err) {
    console.error('[saved-places GET]', err.message);
    res.status(500).json({ error: 'Failed to fetch saved places.' });
  }
});

router.post('/saved-places', ensureAuth, asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { name, category, coordinates, address, preferredMode } = body;
  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'Place name is required.' });
  if (!coordinates || typeof coordinates !== 'object' || Array.isArray(coordinates)) {
    return res.status(400).json({ error: 'Valid lat/lng coordinates are required.' });
  }
  const lat = toFiniteNumber(coordinates.lat);
  const lng = toFiniteNumber(coordinates.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Valid lat/lng coordinates are required.' });
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Coordinates out of valid range.' });
  }
  if (category !== undefined && category !== null && typeof category !== 'string') {
    return res.status(400).json({ error: 'Category must be text.' });
  }
  if (address !== undefined && address !== null && typeof address !== 'string') {
    return res.status(400).json({ error: 'Address must be text.' });
  }
  if (preferredMode !== undefined && preferredMode !== null && typeof preferredMode !== 'string') {
    return res.status(400).json({ error: 'Preferred mode must be text.' });
  }
  if (typeof preferredMode === 'string' && preferredMode.trim().length > 30) {
    return res.status(400).json({ error: 'Preferred mode is too long.' });
  }
  const normalizedMode = typeof preferredMode === 'string' && preferredMode.trim()
    ? preferredMode.trim().toLowerCase()
    : 'cycling';
  if (!['walking', 'cycling', 'driving', 'transit'].includes(normalizedMode)) {
    return res.status(400).json({ error: 'Preferred mode must be walking, cycling, driving, or transit.' });
  }

  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const newPlace = {
      name: name.trim().slice(0, 100),
      category: ((typeof category === 'string' && category.trim()) ? category.trim() : 'Custom').slice(0, 50),
      coordinates: { lat, lng },
      address: (typeof address === 'string' ? address.trim() : '').slice(0, 250),
      preferredMode: normalizedMode,
      savedAt: new Date()
    };

    user.savedPlaces = user.savedPlaces || [];
    user.savedPlaces.unshift(newPlace);
    if (user.savedPlaces.length > 50) user.savedPlaces = user.savedPlaces.slice(0, 50);
    await user.save();

    res.status(201).json({ message: 'Place saved successfully', place: user.savedPlaces[0] });
  } catch (err) {
    console.error('[saved-places POST]', err.message);
    res.status(500).json({ error: 'Failed to save place.' });
  }
}));

router.delete('/saved-places/:id', ensureAuth, asyncHandler(async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid saved place ID.' });
    }
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const existing = user.savedPlaces || [];
    const remaining = existing.filter(p => String(p._id) !== req.params.id);
    if (remaining.length === existing.length) {
      return res.status(404).json({ error: 'Saved place not found.' });
    }
    user.savedPlaces = remaining;
    await user.save();
    res.json({ message: 'Place removed.' });
  } catch (err) {
    console.error('[saved-places DELETE]', err.message);
    res.status(500).json({ error: 'Failed to delete saved place.' });
  }
}));

/* ─────────────────────────────────────────────────────────────
   PREFERENCES
───────────────────────────────────────────────────────────── */
const PREF_DEFAULTS = {
  transportModes:         ['Walking', 'Cycling', 'Mixed Routes'],
  maxWalkingDistance:     5,
  maxCyclingDistance:     20,
  sustainabilityPriority: 'Balanced',
  monthlyGoal:            60,
  homeAddress:            '',
  workAddress:            '',
};

router.get('/preferences', ensureAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const stored = Object.fromEntries(user.preferences || []);
    res.json({ ...PREF_DEFAULTS, ...stored });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

// Explicit allowlist of preference keys that can be set by the user
const ALLOWED_PREF_KEYS = new Set([
  'transportModes', 'maxWalkingDistance', 'maxCyclingDistance',
  'sustainabilityPriority', 'weatherSensitivity', 'monthlyGoal',
  'homeAddress', 'workAddress',
]);

router.post(
  '/preferences',
  ensureAuth,
  [
    body('transportModes').optional().isArray({ min: 1, max: 5 }).withMessage('Select between one and five transport modes'),
    body('transportModes.*').optional().isIn(['Walking', 'Cycling', 'Mixed Routes']),
    body('maxWalkingDistance').optional().custom(isStrictNumberInRange(1, 20)).withMessage('Must be a number between 1 and 20'),
    body('maxCyclingDistance').optional().custom(isStrictNumberInRange(1, 50)).withMessage('Must be a number between 1 and 50'),
    body('monthlyGoal').optional().custom(isStrictNumberInRange(10, 200)).withMessage('Must be a number between 10 and 200'),
    body('sustainabilityPriority').optional().isIn(['Eco First', 'Balanced', 'Speed First']),
    body('weatherSensitivity').optional().isIn(['Low', 'Moderate', 'High']),
    body('homeAddress').optional().custom(isStringWithin(250)).withMessage('Home address must be text up to 250 characters'),
    body('workAddress').optional().custom(isStringWithin(250)).withMessage('Work address must be text up to 250 characters'),
  ],
  asyncHandler(async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    try {
      const user = await User.findById(req.user.id);
      if (!user) return res.status(404).json({ error: 'User not found.' });
      if (!user.preferences) user.preferences = new Map();
      // Only allow known preference keys - reject anything else
      const payload = req.body && typeof req.body === 'object' ? req.body : {};
      Object.entries(payload).forEach(([k, v]) => {
        if (ALLOWED_PREF_KEYS.has(k)) user.preferences.set(k, v);
      });
      await user.save();
      res.json(Object.fromEntries(user.preferences));
    } catch (err) {
      console.error('[preferences POST]', err);
      res.status(500).json({ error: 'Server error.' });
    }
  })
);

/* ─────────────────────────────────────────────────────────────
   THEME
───────────────────────────────────────────────────────────── */
router.post('/theme', ensureAuth, async (req, res) => {
  try {
    const { theme } = req.body;
    if (!['light', 'dark', 'auto'].includes(theme))
      return res.status(400).json({ error: 'Invalid theme value.' });
    await User.findByIdAndUpdate(req.user.id, { theme });
    res.json({ message: 'Theme updated.' });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   MAP STYLE (user preference - map colours, not site theme)
───────────────────────────────────────────────────────────── */
router.post('/mapstyle', ensureAuth, async (req, res) => {
  try {
    const { mapStyle } = req.body;
    if (!['normal', 'dark'].includes(mapStyle))
      return res.status(400).json({ error: 'Invalid map style value.' });
    await User.findByIdAndUpdate(req.user.id, { mapStyle });
    res.json({ message: 'Map style updated.', mapStyle });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   HOME / WORK shortcuts - saved per user for the one-box SearchBox.
   Stored as `homeWork: { home: {coordinates, name}, work: {...} }`
   on the User document. Either or both may be null.
───────────────────────────────────────────────────────────── */
/* Normalize a stored home/work place. Fresh Mongoose docs create empty
   nested objects ({ coordinates: [], name: '' }); treat anything without a
   name and two finite coordinates as unset so clients get null instead of
   blank shortcut pills. */
const normalizeSavedPlace = (place) => {
  if (!place || typeof place !== 'object') return null;
  const coordinates = place.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2 ||
      typeof coordinates[0] !== 'number' || typeof coordinates[1] !== 'number' ||
      !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1]) ||
      Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 90) {
    return null;
  }
  if (typeof place.name !== 'string' || !place.name.trim()) return null;
  return { coordinates: [coordinates[0], coordinates[1]], name: place.name.trim().slice(0, 300) };
};

router.post('/places/home-work', ensureAuth, async (req, res) => {
  try {
    const { home, work } = req.body;
    // Validate shape - each must be null or { coordinates: [lng, lat], name: string }
    const validate = (p) => {
      if (p == null) return null;
      if (!Array.isArray(p.coordinates) || p.coordinates.length !== 2 ||
          typeof p.coordinates[0] !== 'number' || typeof p.coordinates[1] !== 'number' ||
          !Number.isFinite(p.coordinates[0]) || !Number.isFinite(p.coordinates[1]) ||
          Math.abs(p.coordinates[0]) > 180 || Math.abs(p.coordinates[1]) > 90 ||
          typeof p.name !== 'string' || !p.name.trim() || p.name.length > 300) {
        return false;
      }
      return { coordinates: [p.coordinates[0], p.coordinates[1]], name: p.name.trim().slice(0, 300) };
    };
    const validHome = validate(home);
    const validWork = validate(work);
    if (validHome === false || validWork === false) {
      return res.status(400).json({ error: 'Invalid home/work shape.' });
    }
    await User.findByIdAndUpdate(req.user.id, {
      homeWork: { home: validHome, work: validWork },
    });
    res.json({ message: 'Home/Work saved.', homeWork: { home: validHome, work: validWork } });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

router.get('/places/home-work', ensureAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('homeWork');
    const stored = user?.homeWork;
    res.json({
      home: normalizeSavedPlace(stored?.home),
      work: normalizeSavedPlace(stored?.work),
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   PROFILE
───────────────────────────────────────────────────────────── */
router.get('/profile', ensureAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select(
      'displayName email image theme mapStyle preferences homeWork stats territoryStats createdAt'
    );
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Server error.' });
  }
});

router.put(
  '/profile',
  ensureAuth,
  [
    body('displayName').optional().trim().notEmpty().isLength({ max: 50 }).withMessage('Display name cannot be empty or exceed 50 chars'),
    body('email').optional().isEmail().normalizeEmail().withMessage('Invalid email'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    try {
      const { displayName, email, currentPassword } = req.body;

      // Email is an account identifier. Changing it requires the password.
      if (email) {
        const normalizedEmail = email.toLowerCase();
        const existing = await User.findOne({ email: normalizedEmail, _id: { $ne: req.user.id } });
        if (existing) {
          return res.status(400).json({ error: 'Email already in use by another account.' });
        }
        if (normalizedEmail !== req.user.email.toLowerCase()) {
          if (!req.user.password) {
            return res.status(403).json({ error: 'Password re-authentication is not available for this account.' });
          }
          if (!currentPassword || typeof currentPassword !== 'string') {
            return res.status(403).json({ error: 'Current password is required to change email.' });
          }
          const passwordMatches = await req.user.matchPassword(currentPassword);
          if (!passwordMatches) {
            return res.status(403).json({ error: 'Current password is incorrect.' });
          }
        }
      }

      // Sanitize displayName to strip HTML/control chars before storing.
      // Max 50 chars is enforced both here and in the validator above.
      const safeDisplayName = displayName ? sanitizeName(displayName) : undefined;
      if (displayName !== undefined && !safeDisplayName) {
        return res.status(400).json({ error: 'Display name must contain valid characters.' });
      }

      const emailChanged = Boolean(email && email.toLowerCase() !== req.user.email.toLowerCase());
      const user = await User.findByIdAndUpdate(
        req.user.id,
        {
          ...(safeDisplayName && { displayName: safeDisplayName }),
          ...(email && { email: email.toLowerCase() }),
          ...(emailChanged
            ? { tokenVersion: (Number(req.user.tokenVersion) || 0) + 1 }
            : {})
        },
        { new: true }
      ).select('-password');
      const payload = user.toObject ? user.toObject() : { ...user };
      // The tokenVersion bump logs out every other device. Hand the current
      // device a fresh token so a successful email change does not silently
      // invalidate the session that made the change.
      if (emailChanged) {
        payload.token = generateToken(user);
      }
      res.json(payload);
    } catch (err) {
      res.status(500).json({ error: 'Server error.' });
    }
  }
);

/* ─────────────────────────────────────────────────────────────
   STATS
───────────────────────────────────────────────────────────── */
router.get('/stats', ensureAuth, async (req, res) => {
  try {
    const user  = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const trips = user.tripHistory || [];
    const now   = new Date();
    const sod   = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sow   = new Date(sod); sow.setDate(sod.getDate() - sod.getDay());
    const som   = new Date(now.getFullYear(), now.getMonth(), 1);

    const blank = () => ({ co2Saved: 0, trips: 0, distance: 0, calories: 0 });
    const stats = { today: blank(), week: blank(), month: blank(), allTime: blank() };

    trips.forEach(t => {
      const d   = new Date(t.date);
      const co2 = parseFloat(t.co2Saved) || 0;
      const dst = parseFloat(t.distance) || 0;
      const cal = parseInt(t.calories)   || 0;
      const add = (bucket) => {
        bucket.co2Saved  += co2;
        bucket.trips     += 1;
        bucket.distance  += dst;
        bucket.calories  += cal;
      };
      add(stats.allTime);
      if (d >= sod) add(stats.today);
      if (d >= sow) add(stats.week);
      if (d >= som) add(stats.month);
    });

    Object.values(stats).forEach(b => {
      b.co2Saved = parseFloat(b.co2Saved.toFixed(2));
      b.distance = parseFloat(b.distance.toFixed(1));
    });

    res.json(stats);
  } catch (err) {
    console.error('[stats]', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ─────────────────────────────────────────────────────────────
   LEADERBOARD
   ───────────────────────────────────────────────────────────── */
router.get('/leaderboard', ensureAuth, async (req, res) => {
  try {
    const users = await User.find({}, 'displayName image stats')
      .sort({ 'stats.totalCo2Saved': -1 })
      .lean();

    const ranked = users.map((u, index) => ({
      userId: u._id,
      displayName: u.displayName,
      image: u.image || '',
      totalCo2Saved: parseFloat((u.stats?.totalCo2Saved || 0).toFixed(2)),
      totalTrips: u.stats?.totalTrips || 0,
      totalDistance: parseFloat((u.stats?.totalDistance || 0).toFixed(1)),
      rank: index + 1
    }));

    const currentUserIdStr = req.user.id.toString();
    const currentUserRankInfo = ranked.find(u => u.userId.toString() === currentUserIdStr);

    const topLimit = 50;
    const topUsers = ranked.slice(0, topLimit);

    res.json({
      leaderboard: topUsers,
      currentUser: currentUserRankInfo ? {
        rank: currentUserRankInfo.rank,
        displayName: currentUserRankInfo.displayName,
        image: currentUserRankInfo.image,
        totalCo2Saved: currentUserRankInfo.totalCo2Saved,
        totalTrips: currentUserRankInfo.totalTrips,
        totalDistance: currentUserRankInfo.totalDistance
      } : null
    });
  } catch (err) {
    console.error('[leaderboard]', err);
    res.status(500).json({ error: 'Failed to fetch leaderboard.' });
  }
});

module.exports = router;
