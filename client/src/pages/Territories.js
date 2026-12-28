import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import mapboxgl from 'mapbox-gl';
import { io } from 'socket.io-client';
import 'mapbox-gl/dist/mapbox-gl.css';
import TerritoryOnboarding from '../components/TerritoryOnboarding';
import './Territories.css';

mapboxgl.accessToken = process.env.REACT_APP_MAPBOX_API_KEY;

/**
 * Escape user-controlled strings before inserting into HTML contexts.
 * Prevents Stored XSS via displayName in Mapbox popups.
 */
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Dynamic HSL color matching user schema (generates unique color for every user).
// `isMe` differentiates the current user's territories (solid green) from rivals'
// (hash-hue) so the player can tell at a glance what's theirs.
const getOwnerColor = (ownerId, isMe = false) => {
  if (!ownerId) return '#64748b'; // Slate gray fallback
  if (isMe) return '#10b981'; // Always green for the current user - critical readability fix

  const idStr = ownerId.toString();
  let hash = 0;
  for (let i = 0; i < idStr.length; i++) {
    hash = idStr.charCodeAt(i) + ((hash << 5) - hash);
  }

  let hue = Math.abs(hash) % 360;
  // Avoid greens (120° ± 30°) for rivals so they never look like "me"
  if (hue > 90 && hue < 150) hue = (hue + 60) % 360;
  return `hsl(${hue}, 78%, 56%)`;
};

/* Territory owner colours are bright hues; pick the ink (white or dark
   evergreen) that actually reads on the marker badge. */
const readableInkOn = (color) => {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = color;
  document.body.appendChild(probe);
  const rgb = (getComputedStyle(probe).color.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  probe.remove();
  if (rgb.length < 3) return '#FFFFFF';
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const inkLum = 0.2126 * lin(0x0E) + 0.7152 * lin(0x20) + 0.0722 * lin(0x12);
  return contrast(lum, 1) >= contrast(lum, inkLum) ? '#FFFFFF' : '#0E2012';
};

// Calculate distance between two coordinates in meters (Haversine)
const getDistance = (coord1, coord2) => {
  const [lon1, lat1] = coord1;
  const [lon2, lat2] = coord2;
  const R = 6371e3; // meters
  const phi1 = lat1 * Math.PI / 180;
  const phi2 = lat2 * Math.PI / 180;
  const dPhi = (lat2 - lat1) * Math.PI / 180;
  const dLambda = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

// Shoelace area for a [lng, lat] ring, in square metres. Used to reject
// degenerate loops before a network round-trip.
const ringAreaM2 = (ring) => {
  if (!ring || ring.length < 4) return 0;
  let sum = 0;
  const lat0 = ring[0][1];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110574;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = [ring[i][0] * kx, ring[i][1] * ky];
    const [x2, y2] = [ring[i + 1][0] * kx, ring[i + 1][1] * ky];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
};

const segmentsCross = (a, b, c, d) => {
  const ccw = (p, q, r) => (r[1] - p[1]) * (q[0] - p[0]) > (q[1] - p[1]) * (r[0] - p[0]);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
};

// A loop is valid for capture when it is a simple (non self-intersecting)
// ring with real area. Any closed shape is allowed, not just rectangles.
const ringSelfIntersects = (ring) => {
  const n = ring.length;
  if (n < 5) return false;
  for (let i = 0; i < n - 1; i++) {
    for (let j = i + 2; j < n - 1; j++) {
      if (i === 0 && j === n - 2) continue; // closing segment touches start
      if (segmentsCross(ring[i], ring[i + 1], ring[j], ring[j + 1])) return true;
    }
  }
  return false;
};

// Detect closed loops within a walked path. Returns the CLOSEST return point
// (not the first one that happens to be within range), so the captured ring
// is the smallest honest loop the user actually walked.
const checkLoop = (path) => {
  if (path.length < 6) return null;
  const lastPoint = path[path.length - 1];
  let best = null;

  // Skip the most recent points: they are physically next to the user and
  // would always look like a "closure" at 20 m.
  for (let i = 0; i < path.length - 4; i++) {
    const dist = getDistance(lastPoint, path[i]);
    if (dist > 25) continue;
    let pathDist = 0;
    for (let j = i; j < path.length - 1; j++) pathDist += getDistance(path[j], path[j + 1]);
    if (pathDist < 100) continue; // too small to be a territory
    if (!best || dist < best.closeM) {
      best = { loopStartIndex: i, loopCoords: path.slice(i), closeM: dist, pathDist };
    }
  }
  if (!best) return null;

  // Close the ring exactly on its first vertex.
  const ring = best.loopCoords.map((c) => [c[0], c[1]]);
  const [fLng, fLat] = ring[0];
  const [lLng, lLat] = ring[ring.length - 1];
  if (fLng !== lLng || fLat !== lLat) ring.push([fLng, fLat]);

  if (ringSelfIntersects(ring)) return { invalid: 'Your path crossed itself. Walk a simple outline with no crossings.' };
  if (ringAreaM2(ring) < 200) return { invalid: 'That loop is too small to hold. Make it at least a few hundred square metres.' };

  return { loopStartIndex: best.loopStartIndex, loopCoords: ring, closeM: best.closeM };
};

// Ray-casting Point-in-Polygon check
const isPointInPolygon = (point, polygon) => {
  const x = point[0], y = point[1];
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0], yi = polygon[i][1];
    const xj = polygon[j][0], yj = polygon[j][1];
    const intersect = ((yi > y) !== (yj > y))
      && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
};

// Web Audio synthesizer for conquest celebration chime
const playConquestChime = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6 triumphant ascending arpeggio
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
      gain.gain.setValueAtTime(0, ctx.currentTime + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.28, ctx.currentTime + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.08);
      osc.stop(ctx.currentTime + idx * 0.08 + 0.28);
    });
  } catch (err) {
    console.warn('Audio chime failed:', err);
  }
};

const triggerHapticFeedback = () => {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate([150, 80, 150, 80, 350]);
    } catch {}
  }
};

/* Auth responses expose the Mongo id as `id` (see /api/auth/current_user),
   while populated territory owners use `_id`. Compare both forms so the app
   always recognises the player's own land instead of showing "0 territories"
   or letting the owner attack their own boundary. */
const userIdOf = (account) => account?.id || account?._id || null;

const isOwnerMe = (owner, account) => {
  const ownerId = owner?._id || owner;
  const me = userIdOf(account);
  return Boolean(ownerId && me && String(ownerId) === String(me));
};

// Helpful per-reason messages for C-01 server claim rejections.
const GPS_SIGNAL_UNAVAILABLE_MSG = 'GPS signal unavailable. Make sure your device GPS is enabled and try again.';

const formatClaimRejection = (data) => {
  if (!data) return 'Failed to claim territory.';
  switch (data.reason) {
    case 'TOO_FEW_POINTS':
      return `Not enough GPS track points yet (${data.points ?? 0}/${data.required ?? 8}). Keep GPS on, walk the full outline, and try again.`;
    case 'STALE_TRACK':
      return `Your last GPS update is too old (${data.ageSec ?? '?'}s old; max ${data.maxAgeSec ?? 30}s). Keep GPS tracking on and try again.`;
    case 'COVERAGE_LOW': {
      const coveredPct = Math.round(Number(data.coverage ?? 0) * 100);
      const requiredPct = Math.round(Number(data.required ?? 0.7) * 100);
      return `Your walk covered ${coveredPct}% of the outline (${requiredPct}% needed). Walk the full boundary and try again — your path is kept.`;
    }
    case 'TOO_FAST':
      return `That loop was too fast to verify (${data.elapsedSec ?? '?'}s; at least ${data.requiredSec ?? '?'}s needed). Walk at a normal pace and try again — your path is kept.`;
    case 'DAILY_CAP':
      return `Daily claim limit reached${data.limit ? ` (${data.limit} per rolling 24 hours)` : ''}. Try again once an earlier claim is more than 24 hours old.`;
    default:
      return data.error || 'Failed to claim territory.';
  }
};

const Territories = ({ user, theme }) => {
  const mapContainer = useRef(null);
  const map = useRef(null);
  const socket = useRef(null);
  const watchIdRef = useRef(null);
  const trackRequestRef = useRef(null);
  const userMarkerRef = useRef(null);
  const territoryMarkersRef = useRef({});

  // Background execution & screen wake lock refs
  const wakeLockRef = useRef(null);
  const audioKeepAliveRef = useRef(null);
  const lastGpsTimeRef = useRef(Date.now());
  const watchdogIntervalRef = useRef(null);

  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  // Grid and capture states
  const [cells, setCells] = useState([]);
  const [activities, setActivities] = useState([]);
  const [isTracking, setIsTracking] = useState(false);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [inspectedCell, setInspectedCell] = useState(null);

  // Path capturing states
  const [activePath, setActivePath] = useState([]);

  // Attack conquest state machine
  const [currentAttackCell, setCurrentAttackCell] = useState(null);
  const [attackLapsCompleted, setAttackLapsCompleted] = useState(0);
  const [attackCheckpoints, setAttackCheckpoints] = useState([]);
  const [attackVisitedCheckpoints, setAttackVisitedCheckpoints] = useState([]);
  // Client-side countdown derived from server-issued retryAfterSec; the server
  // remains authoritative on whether a lap is accepted.
  const [attackCooldownUntil, setAttackCooldownUntil] = useState(0);
  const [attackCooldownSec, setAttackCooldownSec] = useState(0);

  const [errorMsg, setErrorMsg] = useState('');
  const [mapErrorMsg, setMapErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [noMapToken, setNoMapToken] = useState(false);

  // Rejection banners (claim denials, attack 429s) are pinned for at least 10s
  // and are never cleared by trailing GPS fixes. One shared timer prevents an
  // older error timeout from clearing a newer message early.
  const errorMsgRef = useRef('');
  const errorTimerRef = useRef(null);
  const pinnedErrorRef = useRef(false);
  const clearErrorTimer = useCallback(() => {
    if (errorTimerRef.current) {
      clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
  }, []);
  const clearErrorMsg = useCallback(() => {
    clearErrorTimer();
    pinnedErrorRef.current = false;
    errorMsgRef.current = '';
    setErrorMsg('');
  }, [clearErrorTimer]);
  const showErrorMsg = useCallback((message, durationMs, pinned = false) => {
    clearErrorTimer();
    pinnedErrorRef.current = pinned;
    errorMsgRef.current = message;
    setErrorMsg(message);
    if (durationMs > 0) {
      errorTimerRef.current = setTimeout(() => {
        errorTimerRef.current = null;
        if (errorMsgRef.current === message) {
          pinnedErrorRef.current = false;
          errorMsgRef.current = '';
          setErrorMsg('');
        }
      }, durationMs);
    }
  }, [clearErrorTimer]);
  // Transient GPS errors must never overwrite a pinned claim/attack rejection.
  const showGpsErrorMsg = useCallback((message, durationMs) => {
    if (pinnedErrorRef.current) return;
    showErrorMsg(message, durationMs);
  }, [showErrorMsg]);
  const clearGpsErrorMsg = useCallback(() => {
    if (errorMsgRef.current === GPS_SIGNAL_UNAVAILABLE_MSG) {
      clearErrorMsg();
    }
  }, [clearErrorMsg]);

  // Dynamic user territoryStats tracking
  const [userStats, setUserStats] = useState(user?.territoryStats || { areaOwned: 0, empireScore: 0 });

  // Tick the lap countdown once per second-ish while it is active.
  useEffect(() => {
    if (!attackCooldownUntil) {
      setAttackCooldownSec(0);
      return undefined;
    }
    const tick = () => {
      const remainingMs = attackCooldownUntil - Date.now();
      if (remainingMs <= 0) {
        setAttackCooldownSec(0);
        setAttackCooldownUntil(0);
        return;
      }
      setAttackCooldownSec(Math.ceil(remainingMs / 1000));
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [attackCooldownUntil]);

  // Screen Wake Lock API handler
  const requestWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
        setWakeLockActive(true);
        wakeLockRef.current.addEventListener('release', () => {
          setWakeLockActive(false);
        });
      }
    } catch (err) {
      console.warn('Wake Lock request failed:', err);
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {}
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
  }, []);

  // Silent Audio Loop for keeping background execution active on locked phones
  const startSilentAudio = useCallback(() => {
    try {
      if (!audioKeepAliveRef.current) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          gain.gain.value = 0.0001; // Virtually inaudible, keeps media pipeline alive
          osc.frequency.value = 30; // 30Hz sub-bass
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          audioKeepAliveRef.current = { ctx, osc };
        }
      }
    } catch (err) {
      console.warn('Silent audio keep-alive setup error:', err);
    }
  }, []);

  const stopSilentAudio = useCallback(() => {
    if (audioKeepAliveRef.current) {
      try {
        audioKeepAliveRef.current.osc.stop();
        audioKeepAliveRef.current.ctx.close();
      } catch {}
      audioKeepAliveRef.current = null;
    }
  }, []);

  const fetchUserStats = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/auth/current_user');
      if (data && data.territoryStats) {
        setUserStats(data.territoryStats);
      }
    } catch (err) {
      console.error('Error fetching user stats:', err);
    }
  }, []);

  useEffect(() => {
    fetchUserStats();
  }, [fetchUserStats]);

  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);

  const themeRef = useRef(theme);
  useEffect(() => { themeRef.current = theme; }, [theme]);

  const cellsRef = useRef([]);
  useEffect(() => { cellsRef.current = cells; }, [cells]);

  // Real-time attack registry: cellId → { attackerName, laps, requiredLaps, ts }.
  // Declared before redrawCells so the render callback always reads a live ref.
  const attackedCellsRef = useRef(new Map());

  // View state: the map can zoom all the way out to a world view so a player
  // can see territories claimed anywhere. `viewZoom` drives the capture hint.
  const [viewZoom, setViewZoom] = useState(4.2);
  const viewZoomRef = useRef(4.2);
  const followRef = useRef(true);
  const [followUser, setFollowUser] = useState(true);
  const fetchSeqRef = useRef(0);

  // Read the current viewport as a query string. Returns null when the view
  // spans the whole world (or crosses the antimeridian): the server then
  // returns territories globally instead of a broken bounding box.
  const viewportQuery = useCallback(() => {
    if (!map.current) return null;
    const b = map.current.getBounds();
    let west = b.getWest();
    let east = b.getEast();
    const south = Math.max(-85, b.getSouth());
    const north = Math.min(85, b.getNorth());
    if (!Number.isFinite(west) || !Number.isFinite(east)) return null;
    if (east - west >= 340) return null;
    west = ((west + 540) % 360) - 180;
    east = ((east + 540) % 360) - 180;
    if (east <= west) return null;
    return `bounds=${south},${west},${north},${east}`;
  }, []);

  // Fetch territories inside the active viewport (or the whole world when
  // zoomed out). Responses are sequenced so a slow request can never overwrite
  // a newer viewport.
  const fetchVisibleCells = useCallback(async () => {
    if (!map.current) return;
    const seq = ++fetchSeqRef.current;
    const query = viewportQuery();
    try {
      const { data } = await axios.get(`/api/territory/territories${query ? `?${query}` : ''}`);
      if (seq !== fetchSeqRef.current) return;
      setCells(data.cells || []);
    } catch (err) {
      if (seq === fetchSeqRef.current) console.error('Error loading territories:', err);
    }
  }, [viewportQuery]);

  const fetchActivities = useCallback(async () => {
    if (!map.current) return;
    const query = viewportQuery();
    try {
      const { data } = await axios.get(`/api/territory/activity${query ? `?${query}` : ''}`);
      setActivities(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error loading activity feed:', err);
    }
  }, [viewportQuery]);

  const debounceTimerRef = useRef(null);
  const handleBoundsChange = useCallback(() => {
    if (map.current) {
      const z = map.current.getZoom();
      viewZoomRef.current = z;
      setViewZoom(z);
    }
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      fetchVisibleCells();
      fetchActivities();
    }, 300);
  }, [fetchVisibleCells, fetchActivities]);

  // Recenter map camera on user's current live location and re-enable follow.
  const recenterMap = useCallback(() => {
    followRef.current = true;
    setFollowUser(true);
    if (!map.current || !currentCoords) return;
    map.current.easeTo({
      center: [currentCoords.lng, currentCoords.lat],
      zoom: 17.8,
      duration: 1000
    });
  }, [currentCoords]);

  // Zoom out to the whole planet. Territories claimed anywhere stay visible;
  // the capture hint explains that capturing still needs street-level zoom.
  const flyWorld = useCallback(() => {
    followRef.current = false;
    setFollowUser(false);
    if (!map.current) return;
    map.current.easeTo({ center: [10, 18], zoom: 1.6, pitch: 0, bearing: 0, duration: 1200 });
  }, []);

  // Update active walked path drawing on the map
  useEffect(() => {
    if (!map.current || !map.current.isStyleLoaded()) return;
    const source = map.current.getSource('active-path');
    if (!source) return;

    if (activePath.length < 2) {
      source.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    source.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: activePath
        }
      }]
    });
  }, [activePath]);

  // Update checkpoint visualization on the map during attacks
  useEffect(() => {
    if (!map.current || !map.current.isStyleLoaded()) return;
    const source = map.current.getSource('attack-checkpoints');
    if (!source) return;

    if (!currentAttackCell || attackCheckpoints.length === 0) {
      source.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const features = attackCheckpoints.map((pt, index) => ({
      type: 'Feature',
      properties: {
        visited: !!attackVisitedCheckpoints[index]
      },
      geometry: {
        type: 'Point',
        coordinates: pt
      }
    }));

    source.setData({
      type: 'FeatureCollection',
      features
    });
  }, [currentAttackCell, attackCheckpoints, attackVisitedCheckpoints]);

  // Draw active territories
  const redrawCells = useCallback(() => {
    if (!map.current || !map.current.isStyleLoaded()) return;

    const cellSource = map.current.getSource('grid-cells');
    const borderSource = map.current.getSource('empire-borders');
    if (!cellSource || !borderSource) return;

    const cellFeatures = cellsRef.current.map(cell => {
      const coords = cell.boundary;
      const isMe = isOwnerMe(cell.owner, userRef.current);
      const color = getOwnerColor(cell.owner?._id || cell.owner, isMe);
      const cellId = cell._id || cell.cellId;
      // Check if this cell is currently under attack (real-time). Entries
      // older than 30 minutes are stale and no longer mark the cell.
      let attack = attackedCellsRef.current?.get(cellId);
      if (attack && Date.now() - (attack.ts || 0) > 30 * 60 * 1000) {
        attackedCellsRef.current.delete(cellId);
        attack = null;
      }
      const underAttack = !!attack;

      return {
        type: 'Feature',
        properties: {
          cellId: cellId,
          color: color,
          underAttack: underAttack ? 1 : 0,
          attackProgress: attack ? `${attack.laps}/${attack.requiredLaps}` : ''
        },
        geometry: {
          type: 'Polygon',
          coordinates: [coords]
        }
      };
    });

    cellSource.setData({
      type: 'FeatureCollection',
      features: cellFeatures
    });

    // Map individual borders
    const borderFeatures = cellsRef.current.map(cell => {
      const coords = cell.boundary;
      const isMe = isOwnerMe(cell.owner, userRef.current);
      const color = getOwnerColor(cell.owner?._id || cell.owner, isMe);

      return {
        type: 'Feature',
        properties: {
          ownerId: cell.owner?._id || cell.owner,
          ownerName: cell.ownerName || 'Territory owner',
          color: color
        },
        geometry: {
          type: 'Polygon',
          coordinates: [coords]
        }
      };
    });

    borderSource.setData({
      type: 'FeatureCollection',
      features: borderFeatures
    });
  }, []);

  useEffect(() => {
    cellsRef.current = cells;
    redrawCells();
  }, [cells, redrawCells]);

  // Handle drawing and updating owner avatar markers at centroid coordinates
  useEffect(() => {
    if (!map.current) return;

    const currentCellIds = new Set(cells.map(cell => cell._id || cell.cellId));

    // Clean up markers for cells that are no longer in the list
    Object.keys(territoryMarkersRef.current).forEach(cellId => {
      if (!currentCellIds.has(cellId)) {
        territoryMarkersRef.current[cellId].remove();
        delete territoryMarkersRef.current[cellId];
      }
    });

    // Add or update markers for current cells
    cells.forEach(cell => {
      const cellId = cell._id || cell.cellId;
      const centroid = cell.location?.coordinates;
      if (!centroid || centroid.length < 2) return;

      const ownerId = cell.owner?._id || cell.owner;
      const ownerName = cell.ownerName || cell.owner?.displayName || 'Unknown';
      const ownerImage = cell.ownerImage || cell.owner?.image;
      const isMe = isOwnerMe(ownerId, userRef.current);
      const color = getOwnerColor(ownerId, isMe);

      if (territoryMarkersRef.current[cellId]) {
        territoryMarkersRef.current[cellId].setLngLat(centroid);
      } else {
        const el = document.createElement('div');
        el.className = 'territory-avatar-marker';
        el.style.borderColor = color;
        el.style.boxShadow = `0 4px 12px ${color}50`;

        if (ownerImage) {
          const img = document.createElement('img');
          img.src = ownerImage;
          img.alt = ownerName;
          img.className = 'territory-marker-img';
          el.appendChild(img);
        } else {
          const fallback = document.createElement('div');
          fallback.className = 'territory-marker-fallback';
          fallback.style.backgroundColor = color;
          fallback.style.color = readableInkOn(color);
          fallback.innerText = ownerName.charAt(0).toUpperCase();
          el.appendChild(fallback);
        }

        // escapeHtml() is required here: ownerName is user-controlled and setHTML
        // writes raw HTML - an unescaped name would allow Stored XSS (CVE-class).
        const popup = new mapboxgl.Popup({ offset: 22, closeButton: false })
          .setHTML(`
                        <div style="font-family: 'Outfit', sans-serif; padding: 4px; text-align: center;">
                            <strong style="color: ${escapeHtml(color)}; font-size: 0.88rem; display: block; margin-bottom: 2px;">
                                ${escapeHtml(ownerName)}
                            </strong>
                            <span style="font-size: 0.76rem; color: #64748b;">
                                Area: ${(cell.area || 0).toFixed(4)} km²
                            </span>
                        </div>
                    `);

        // Prevent marker click propagation and load territory stats directly
        el.addEventListener('click', async (evt) => {
          evt.stopPropagation();
          try {
            const { data } = await axios.get(`/api/territory/territories/${cellId}/stats`);
            if (data) {
              setInspectedCell(data);
            }
          } catch (err) {
            console.error(err);
          }
        });

        const marker = new mapboxgl.Marker({ element: el })
          .setLngLat(centroid)
          .setPopup(popup)
          .addTo(map.current);

        territoryMarkersRef.current[cellId] = marker;
      }
    });
  }, [cells]);

  // ── capture + attack state machines ─────────────────────────
  // The walked path lives in a ref so GPS callbacks never depend on a React
  // state updater (side effects inside updaters double-fire under StrictMode).
  const activePathRef = useRef([]);
  const claimInFlightRef = useRef(false);
  const claimRejectedGateRef = useRef(null);

  const setPath = useCallback((next) => {
    activePathRef.current = next;
    setActivePath(next);
  }, []);

  // Submit territory capture request. Returns true when the server accepted it.
  const submitClaim = useCallback(async (lat, lng, boundary, isSim = false) => {
    try {
      clearErrorMsg();
      const { data } = await axios.post('/api/territory/claim', {
        lat,
        lng,
        boundary,
        isSimulated: isSim
      });

      if (data.wasCaptured) {
        playConquestChime();
        triggerHapticFeedback();
        setSuccessMsg(data.message || 'Territory captured.');
        fetchUserStats();
      } else {
        setSuccessMsg(data.message || 'Loop recorded.');
      }
      setTimeout(() => setSuccessMsg(''), 3500);
      fetchVisibleCells();
      fetchActivities();
      return true;
    } catch (err) {
      console.error('Error claiming territory:', err);
      // Keep claim rejections on screen for at least 10s; trailing GPS fixes
      // must not clear them. Clearing the path or a fresh claim attempt can.
      showErrorMsg(formatClaimRejection(err.response?.data), 12000, true);
      return false;
    }
  }, [fetchVisibleCells, fetchActivities, fetchUserStats, clearErrorMsg, showErrorMsg]);

  // Perimeter attack state. One ref is the source of truth so a lap is never
  // submitted from a stale React closure.
  const attackRef = useRef({
    cell: null,
    checkpoints: [],
    visited: [],
    firstVisited: -1,
    laps: 0,
    submitting: false,
    starting: false,
    lastStartAttemptAt: 0,
    nextLapAt: 0,
    lapBlocked: false,
  });

  // Arm the client-side lap countdown from server-provided retryAfterSec.
  // Countdown display is UX only; /attack/lap still enforces server time.
  const armLapCooldown = useCallback((retryAfterSec) => {
    const sec = Number(retryAfterSec);
    if (Number.isFinite(sec) && sec > 0) {
      const until = Date.now() + Math.ceil(sec) * 1000;
      attackRef.current.nextLapAt = until;
      setAttackCooldownUntil(until);
      setAttackCooldownSec(Math.ceil(sec));
    } else {
      attackRef.current.nextLapAt = 0;
      setAttackCooldownUntil(0);
      setAttackCooldownSec(0);
    }
  }, []);

  const resetAttack = useCallback((message) => {
    attackRef.current = {
      cell: null,
      checkpoints: [],
      visited: [],
      firstVisited: -1,
      laps: 0,
      submitting: false,
      starting: false,
      lastStartAttemptAt: 0,
      nextLapAt: 0,
      lapBlocked: false,
    };
    setCurrentAttackCell(null);
    setAttackCheckpoints([]);
    setAttackVisitedCheckpoints([]);
    setAttackLapsCompleted(0);
    setAttackCooldownUntil(0);
    setAttackCooldownSec(0);
    if (message) {
      showErrorMsg(message, 4000);
    }
  }, [showErrorMsg]);

  // Enter attack mode only after the server confirms a tracked start. Repeated
  // starts resume the existing server session without resetting its timer.
  const startAttack = useCallback(async (territory, isSim = false) => {
    const st = attackRef.current;
    if (st.cell || st.starting) return;
    st.starting = true;
    st.lastStartAttemptAt = Date.now();
    clearErrorMsg();
    try {
      // Make sure this fix's /track request has landed so the server sees a
      // fresh GPS evidence point before evaluating /attack/start.
      if (trackRequestRef.current) {
        try { await trackRequestRef.current; } catch (_) { /* handled by /track caller */ }
      }
      const { data } = await axios.post('/api/territory/attack/start', {
        territoryId: territory._id,
        isSimulated: isSim
      });

      const latest = attackRef.current;
      // Attack was cancelled/reset while the start request was in flight.
      if (latest.starting !== true) return;

      const pts = Array.isArray(territory.boundary) ? territory.boundary.slice(0, -1) : [];
      if (pts.length < 3) {
        latest.starting = false;
        return;
      }
      latest.cell = territory;
      latest.checkpoints = pts;
      latest.visited = Array(pts.length).fill(false);
      latest.firstVisited = -1;
      latest.laps = Number(data.lapsCompleted) || 0;
      latest.submitting = false;
      latest.starting = false;
      latest.nextLapAt = 0;
      latest.lapBlocked = false;
      setCurrentAttackCell(territory);
      setAttackCheckpoints(pts);
      setAttackVisitedCheckpoints(Array(pts.length).fill(false));
      setAttackLapsCompleted(latest.laps);
      armLapCooldown(data.retryAfterSec);
      triggerHapticFeedback();
      setSuccessMsg(data.message || 'Perimeter locked. Walk the full outline to log a lap.');
      setTimeout(() => setSuccessMsg(''), 3500);
    } catch (err) {
      attackRef.current.starting = false;
      console.error('Error starting attack:', err);
      const msg = err.response?.data?.error || 'Unable to start attack. Stay near the perimeter with GPS on.';
      showErrorMsg(msg, 4000);
    }
  }, [armLapCooldown, clearErrorMsg, showErrorMsg]);

  // Handle Attack Laps updates
  const submitLapCompletion = useCallback(async (territory, visited, isSim = false, coord = null) => {
    const st = attackRef.current;
    if (st.submitting) return;
    st.submitting = true;
    clearErrorMsg();
    try {
      const attackerLat = coord ? coord[1] : currentCoords?.lat;
      const attackerLng = coord ? coord[0] : currentCoords?.lng;

      const { data } = await axios.post('/api/territory/attack/lap', {
        territoryId: territory._id,
        checkpointsVisited: visited,
        isSimulated: isSim,
        lat: attackerLat,
        lng: attackerLng
      });

      if (data.wasCaptured) {
        playConquestChime();
        triggerHapticFeedback();
        setSuccessMsg('Territory conquered. It is yours now.');
        resetAttack();
        setPath([]);
        fetchUserStats();
      } else {
        triggerHapticFeedback();
        const serverLaps = data.lapsCompleted !== undefined ? data.lapsCompleted : st.laps + 1;
        st.laps = serverLaps;
        // Reset checkpoint coverage for the next lap, from the ref (never stale).
        st.visited = Array(st.checkpoints.length).fill(false);
        st.firstVisited = -1;
        setAttackLapsCompleted(serverLaps);
        setAttackVisitedCheckpoints([...st.visited]);
        st.lapBlocked = false;
        armLapCooldown(data.retryAfterSec);
        setSuccessMsg(`Lap ${serverLaps} of ${territory.defenseLevel} logged. Keep walking.`);
      }
      setTimeout(() => setSuccessMsg(''), 4000);
      fetchVisibleCells();
      fetchActivities();
    } catch (err) {
      console.error('Error recording lap:', err);
      const status = err.response?.status;
      const responseData = err.response?.data || {};
      if (status === 429) {
        // Keep attack state and walked checkpoints intact; show server countdown
        // and suppress re-submission until it expires. The 429 message stays up
        // for at least 10s regardless of trailing GPS fixes.
        const retrySec = Number(responseData.retryAfterSec);
        const waitSec = Number.isFinite(retrySec) && retrySec > 0 ? Math.ceil(retrySec) : 2;
        armLapCooldown(waitSec);
        st.lapBlocked = true;
        showErrorMsg(responseData.error || `Lap too soon. Next lap available in ${waitSec}s.`, 12000, true);
      } else {
        showErrorMsg(responseData.error || 'Failed to record lap progress.', 4500);
      }
    } finally {
      attackRef.current.submitting = false;
    }
  }, [currentCoords, fetchVisibleCells, fetchActivities, fetchUserStats, resetAttack, setPath, armLapCooldown, clearErrorMsg, showErrorMsg]);

  // Attack tracker: starts on a rival boundary, logs perimeter coverage, and
  // submits a lap only when the full outline has been walked.
  const handleAttackMovement = useCallback((coord, isSim = false) => {
    const st = attackRef.current;

    if (!st.cell) {
      // Find the nearest rival boundary vertex across every loaded territory.
      let best = null;
      let bestD = Infinity;
      for (const t of cellsRef.current) {
        if (!Array.isArray(t.boundary)) continue;
        if (isOwnerMe(t.owner, userRef.current)) continue;
        for (const vertex of t.boundary) {
          const d = getDistance(coord, vertex);
          if (d < bestD) { bestD = d; best = t; }
        }
      }
      if (best && bestD < 25 && !st.starting && Date.now() - (st.lastStartAttemptAt || 0) >= 2000) {
        startAttack(best, isSim);
      }
      return;
    }

    // Cancelled when the player leaves the perimeter corridor.
    const near = st.cell.boundary.some((vertex) => getDistance(coord, vertex) < 45);
    if (!near) {
      resetAttack('Attack cancelled: you left the perimeter.');
      return;
    }

    let changed = false;
    st.checkpoints.forEach((pt, idx) => {
      if (!st.visited[idx] && getDistance(coord, pt) < 22) {
        st.visited[idx] = true;
        if (st.firstVisited < 0) st.firstVisited = idx;
        changed = true;
      }
    });
    if (changed) setAttackVisitedCheckpoints([...st.visited]);

    const visitedCount = st.visited.filter(Boolean).length;
    const coverage = visitedCount / (st.checkpoints.length || 1);

    /* Lap = 95% of the outline covered AND a return to the vertex where this
       lap began. This must be evaluated on every fix, not only when a new
       checkpoint is marked: the return trip usually does not visit a new
       vertex, so keying it off `changed` meant a completed lap never fired. */
    if (coverage >= 0.95) {
      const firstVisitedIdx = st.firstVisited >= 0
        ? st.firstVisited
        : st.visited.findIndex(Boolean);
      if (firstVisitedIdx !== -1 && getDistance(coord, st.checkpoints[firstVisitedIdx]) < 22) {
        // After a 429, keep attack state/checkpoints intact and wait for the
        // server-issued countdown before allowing another attempt.
        if (st.lapBlocked) {
          if (Date.now() < st.nextLapAt) return;
          st.lapBlocked = false;
        }
        if (st.submitting) return;
        // Server validates each claimed checkpoint against the territory
        // boundary, so send coordinates rather than the local boolean mask.
        const visitedCoords = st.visited
          .map((seen, idx) => (seen
            ? { lat: st.checkpoints[idx][1], lng: st.checkpoints[idx][0] }
            : null))
          .filter(Boolean);
        submitLapCompletion(st.cell, visitedCoords, isSim, coord);
      }
    }
  }, [startAttack, resetAttack, submitLapCompletion]);

  // Unified client track updater. Runs from the GPS watch callback, so it must
  // never depend on a state updater for side effects.
  const handleLocationUpdate = useCallback((lat, lng, isSim = false) => {
    lastGpsTimeRef.current = Date.now();
    const coord = [lng, lat];

    // Report location update to backend track log (fire and forget). Keep the
    // promise so attack start can wait for the server-stamped point to land.
    const trackReq = axios.post('/api/territory/track', { lat, lng });
    trackReq.catch((err) => console.error('Error logging position tracker:', err));
    trackRequestRef.current = trackReq.catch(() => null);

    const prev = activePathRef.current;
    if (prev.length > 0) {
      const lastPoint = prev[prev.length - 1];
      if (getDistance(lastPoint, coord) < 2) return; // ignore GPS jitter
    }
    // Hard safety cap so a forgotten session cannot grow without bound.
    const nextPath = prev.length >= 4000 ? [coord] : [...prev, coord];
    setPath(nextPath);

    // Attack tracking takes priority over claiming a new loop.
    handleAttackMovement(coord, isSim);
    if (attackRef.current.cell || claimInFlightRef.current) return;

    // After a server rejection the walked path stays on screen. Do not
    // auto-resubmit while the player is still near the rejected loop closure;
    // walking away lets a fresh loop attempt submit again.
    if (claimRejectedGateRef.current) {
      const gate = claimRejectedGateRef.current;
      if (getDistance([gate.lng, gate.lat], coord) < 30) return;
      claimRejectedGateRef.current = null;
    }

    const loopResult = checkLoop(nextPath);
    if (!loopResult) return;

    if (loopResult.invalid) {
      showErrorMsg(loopResult.invalid, 5000);
      setPath([coord]);
      return;
    }

    const ring = loopResult.loopCoords;
    // Boundary geometry is still the walked loop, but the server evaluates
    // claim proof only from its own /track points. Wait for this fix's /track
    // request so the closing fix is part of the server evidence before asking
    // the server to verify the loop.
    claimInFlightRef.current = true;
    const trackWait = trackRequestRef.current || Promise.resolve();
    trackWait
      .then(() => submitClaim(lat, lng, ring, isSim))
      .then((accepted) => {
        if (accepted) {
          claimRejectedGateRef.current = null;
          setPath([]);
        } else {
          // Keep the walked path until a claim succeeds; gate duplicate
          // auto-submits near this rejected closure point.
          claimRejectedGateRef.current = { lat, lng };
        }
      })
      .finally(() => { claimInFlightRef.current = false; });
  }, [handleAttackMovement, setPath, submitClaim, showErrorMsg]);

  // Targeted WebSocket listeners for private updates (user:<id> rooms).
  // Capture/changed territories are refetched via REST on map move/events.
  const handleStolenAlert = useCallback((data) => {
    if (data?.message) {
      triggerHapticFeedback();
      showErrorMsg(data.message, 5000);
    }
    fetchVisibleCells();
    fetchActivities();
  }, [fetchVisibleCells, fetchActivities, showErrorMsg]);

  // ── Real-time attack progress ──
  // The server emits `attackProgress` only to the attacker's and owner's
  // user rooms; payloads carry `isOwner` instead of raw user IDs.
  const handleAttackProgress = useCallback((data) => {
    if (!data) return;
    const { territoryId, attackerName, lapsCompleted, requiredLaps, isOwner } = data;
    if (!territoryId) return;
    attackedCellsRef.current.set(territoryId, {
      attackerName: attackerName || 'Someone',
      laps: lapsCompleted || 0,
      requiredLaps: requiredLaps || 3,
      ts: Date.now(),
    });
    // Refetch visible territories so map state/progress reflects the event.
    fetchVisibleCells();
    // If it's MY territory being attacked, surface a prominent toast
    if (isOwner && lapsCompleted === 1) {
      // Only toast on the FIRST lap to avoid spamming
      triggerHapticFeedback();
      showErrorMsg(`${attackerName || 'Someone'} is attacking your territory. ${lapsCompleted}/${requiredLaps} laps.`, 6000);
    }
  }, [fetchVisibleCells, showErrorMsg]);

  useEffect(() => {
    // Same-origin Socket.IO when no absolute baseURL is configured; Vercel
    // proxies /socket.io to the Render backend so ad-blockers never see
    // onrender.com.
    const socketUrl = (axios.defaults && axios.defaults.baseURL) || '';
    socket.current = io(socketUrl, {
      withCredentials: true,
      // Read the current token on every (re)connect attempt. Email changes
      // rotate tokenVersion and store a fresh token in localStorage; a token
      // captured once at mount would make automatic reconnects fail auth.
      auth: (cb) => {
        let token = null;
        try {
          token = typeof localStorage !== 'undefined' ? localStorage.getItem('gr_token') : null;
        } catch { /* ignore storage errors */ }
        cb({ token });
      },
    });

    socket.current.on('territoryStolen', handleStolenAlert);
    socket.current.on('attackProgress', handleAttackProgress);

    return () => {
      if (socket.current) socket.current.disconnect();
    };
  }, [handleStolenAlert, handleAttackProgress]);

  // GPS Marker avatar update
  const updateOrCreateUserMarker = useCallback((lat, lng) => {
    if (!map.current) return;

    if (userMarkerRef.current) {
      userMarkerRef.current.setLngLat([lng, lat]);
    } else {
      const el = document.createElement('div');
      el.className = 'gps-marker-element user-avatar-marker';

      if (userRef.current?.image) {
        const img = document.createElement('img');
        img.src = userRef.current.image;
        img.alt = userRef.current.displayName || 'User';
        img.className = 'marker-avatar-img';
        el.appendChild(img);
      } else {
        const inner = document.createElement('div');
        inner.className = 'marker-blue-inner';
        el.appendChild(inner);
      }

      userMarkerRef.current = new mapboxgl.Marker(el)
        .setLngLat([lng, lat])
        .addTo(map.current);
    }
  }, []);

  // Handles cell inspection clicking
  const onMapClick = async (e) => {
    const { lng, lat } = e.lngLat;

    // Perform point-in-polygon inspections on map click
    const clickedCell = cells.find(cell => {
      if (cell.boundary) {
        return isPointInPolygon([lng, lat], cell.boundary);
      }
      return false;
    });

    if (clickedCell) {
      try {
        const { data } = await axios.get(`/api/territory/territories/${clickedCell._id || clickedCell.cellId}/stats`);
        if (data) {
          setInspectedCell(data);
          return;
        }
      } catch (err) {
        console.error(err);
      }
    }
    setInspectedCell(null);
  };

  // Toggle Map Geolocation tracking with WakeLock & Audio Keep-Alive
  const toggleTracking = () => {
    if (isTracking) {
      // 1. Stop geolocation watch
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      // 2. Clear watchdog interval
      if (watchdogIntervalRef.current) {
        clearInterval(watchdogIntervalRef.current);
        watchdogIntervalRef.current = null;
      }
      // 3. Release wake lock & stop audio keep-alive
      releaseWakeLock();
      stopSilentAudio();

      setIsTracking(false);
      claimRejectedGateRef.current = null;
      clearErrorMsg();
      setPath([]);
      resetAttack();
    } else {
      if (!navigator.geolocation) {
        showErrorMsg('Geolocation is not supported by your browser. Try Chrome or Safari.', 6000);
        return;
      }

      clearErrorMsg();
      setIsTracking(true);
      claimRejectedGateRef.current = null;
      setPath([]);
      resetAttack();

      // Start screen wake lock & silent audio keep-alive for background running
      requestWakeLock();
      startSilentAudio();
      lastGpsTimeRef.current = Date.now();

      const handleGpsError = (err) => {
        console.warn('GPS position error:', err);
        // err.code: 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT
        if (err.code === 1) {
          showGpsErrorMsg('Location access denied. Please allow location permission in your browser settings.', 8000);
          if (watchIdRef.current !== null) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
          }
          if (watchdogIntervalRef.current) {
            clearInterval(watchdogIntervalRef.current);
            watchdogIntervalRef.current = null;
          }
          setIsTracking(false);
          releaseWakeLock();
          stopSilentAudio();
          return;
        }
        if (err.code === 2) {
          // A transient "signal unavailable" (tunnel, cold start, next fix
          // pending) should not end the session: the watch is still live and
          // the next successful fix clears this message.
          showGpsErrorMsg(GPS_SIGNAL_UNAVAILABLE_MSG, 8000);
          return;
        }
        if (err.code === 3) {
          // Timeout - don't stop tracking, retry with lower accuracy
          console.warn('GPS timeout, retrying with lower accuracy...');
          if (watchIdRef.current !== null) {
            navigator.geolocation.clearWatch(watchIdRef.current);
          }
          watchIdRef.current = navigator.geolocation.watchPosition(
            (pos) => {
              clearGpsErrorMsg();
              lastGpsTimeRef.current = Date.now();
              const { latitude, longitude } = pos.coords;
              setCurrentCoords({ lat: latitude, lng: longitude });
              updateOrCreateUserMarker(latitude, longitude);
              handleLocationUpdate(latitude, longitude, false);
              if (map.current && followRef.current) {
                map.current.easeTo({ center: [longitude, latitude], zoom: 17.5 });
              }
            },
            (retryErr) => {
              console.warn('GPS retry failed:', retryErr);
              showGpsErrorMsg('Could not get GPS signal. Check your device settings and try again.', 6000);
              setIsTracking(false);
              releaseWakeLock();
              stopSilentAudio();
            },
            { enableHighAccuracy: false, timeout: 30000, maximumAge: 30000 }
          );
          return;
        }
        setIsTracking(false);
        releaseWakeLock();
        stopSilentAudio();
      };

      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          clearGpsErrorMsg();
          lastGpsTimeRef.current = Date.now();
          const { latitude, longitude } = pos.coords;
          setCurrentCoords({ lat: latitude, lng: longitude });
          updateOrCreateUserMarker(latitude, longitude);
          handleLocationUpdate(latitude, longitude, false);

          if (map.current && followRef.current) {
            map.current.easeTo({ center: [longitude, latitude], zoom: 17.5 });
          }
        },
        handleGpsError,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
      );

      // Setup watchdog heartbeat: if position hasn't been received in 12s, trigger getCurrentPosition
      if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
      watchdogIntervalRef.current = setInterval(() => {
        if (Date.now() - lastGpsTimeRef.current > 12000) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              lastGpsTimeRef.current = Date.now();
              const { latitude, longitude } = pos.coords;
              setCurrentCoords({ lat: latitude, lng: longitude });
              updateOrCreateUserMarker(latitude, longitude);
              handleLocationUpdate(latitude, longitude, false);
            },
            (err) => console.warn('Watchdog GPS poll fallback:', err),
            { enableHighAccuracy: true, timeout: 6000 }
          );
        }
      }, 10000);
    }
  };

  // Visibility change listener: re-acquire wake lock & catch up on location when phone is unlocked
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (isTracking) {
          requestWakeLock();
          if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                lastGpsTimeRef.current = Date.now();
                const { latitude, longitude } = pos.coords;
                setCurrentCoords({ lat: latitude, lng: longitude });
                updateOrCreateUserMarker(latitude, longitude);
                handleLocationUpdate(latitude, longitude, false);
              },
              (err) => console.warn('Visibility resume GPS error:', err),
              { enableHighAccuracy: true, timeout: 6000 }
            );
          }
        }
        fetchVisibleCells();
        fetchUserStats();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isTracking, requestWakeLock, handleLocationUpdate, updateOrCreateUserMarker, fetchVisibleCells, fetchUserStats]);

  // Clean up timers, wake locks, and audio on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (watchdogIntervalRef.current) {
        clearInterval(watchdogIntervalRef.current);
      }
      clearErrorTimer();
      releaseWakeLock();
      stopSilentAudio();
    };
  }, [releaseWakeLock, stopSilentAudio, clearErrorTimer]);



  const onMapClickRef = useRef(onMapClick);
  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  const handleBoundsChangeRef = useRef(handleBoundsChange);
  useEffect(() => {
    handleBoundsChangeRef.current = handleBoundsChange;
  }, [handleBoundsChange]);

  // Style toggles
  useEffect(() => {
    if (!map.current) return;
    const mapStyle = theme === 'dark'
      ? 'mapbox://styles/mapbox/dark-v11'
      : 'mapbox://styles/mapbox/streets-v12';
    map.current.setStyle(mapStyle);
  }, [theme]);

  // Mount load
  useEffect(() => {
    // Without a Mapbox token the SDK throws and spams page errors. Show a
    // friendly notice instead of crashing (keyless/dev environments).
    if (!mapboxgl.accessToken) { setNoMapToken(true); return; }
    setNoMapToken(false);

    const themeVal = themeRef.current || 'light';
    const mapStyle = themeVal === 'dark'
      ? 'mapbox://styles/mapbox/dark-v11'
      : 'mapbox://styles/mapbox/streets-v12';

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: mapStyle,
      // Start at the user's last-known location (saved on the User model), not a
      // hardcoded India-center. Falls back to a one-shot GPS fix, then to India
      // only as a last resort so the first paint isn't a confusing flyover.
      center: userRef.current?.lastCoords
        ? [userRef.current.lastCoords.lng, userRef.current.lastCoords.lat]
        : (user?.lastCoords ? [user.lastCoords.lng, user.lastCoords.lat] : [78.9629, 20.5937]),
      zoom: userRef.current?.lastCoords || user?.lastCoords ? 13 : 4.2,
      minZoom: 1,
      maxZoom: 19,
      pitch: 0,
      bearing: 0,
      renderWorldCopies: true,
      worldCopyJump: true,
      attributionControl: false
    });

    map.current.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
    map.current.on('error', () => {
      // A failed style request otherwise leaves a blank map with working zoom
      // buttons and no explanation. Ignore isolated tile errors after load.
      if (!map.current?.isStyleLoaded()) {
        setMapErrorMsg('The map could not load. Check your connection and map configuration, then reload.');
      }
    });

    map.current.addControl(new mapboxgl.NavigationControl(), 'top-right');

    // Any direct manipulation releases the camera from the GPS follow lock, so
    // zooming out to the world view is never yanked back by the next fix.
    const releaseFollow = () => {
      if (!followRef.current) return;
      followRef.current = false;
      setFollowUser(false);
    };
    map.current.on('dragstart', releaseFollow);
    map.current.on('zoomstart', (e) => { if (e && e.originalEvent) releaseFollow(); });

    // Map initialization and user location
    const requestInitialLocation = () => {
      const fallbackToIPLocation = async () => {
        try {
          // Using ipinfo.io as it often provides better accuracy for ISPs than ipapi
          const response = await fetch('https://ipinfo.io/json');
          const data = await response.json();
          if (data && data.loc) {
            const [latitude, longitude] = data.loc.split(',').map(Number);
            if (map.current && followRef.current) {
              map.current.flyTo({ center: [longitude, latitude], zoom: 17.5, speed: 1.2 });
            }
            setCurrentCoords({ lat: latitude, lng: longitude });
            updateOrCreateUserMarker(latitude, longitude);
          }
        } catch (err) {
          console.warn('Geolocation fallback issue:', err);
        }
      };

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const { latitude, longitude } = position.coords;
            if (map.current && followRef.current) {
              map.current.flyTo({ center: [longitude, latitude], zoom: 17.5, speed: 1.2 });
            }
            setCurrentCoords({ lat: latitude, lng: longitude });
            updateOrCreateUserMarker(latitude, longitude);
          },
          (error) => {
            console.warn('GPS Error or Denied, falling back to IP:', error);
            fallbackToIPLocation();
          },
          { enableHighAccuracy: true, timeout: 5000 }
        );
      } else {
        fallbackToIPLocation();
      }
    };

    map.current.on('load', () => {
      setMapErrorMsg('');
      requestInitialLocation();
      if (handleBoundsChangeRef.current) {
        handleBoundsChangeRef.current();
      }
    });

    map.current.on('moveend', () => {
      if (handleBoundsChangeRef.current) {
        handleBoundsChangeRef.current();
      }
    });

    map.current.on('click', (e) => {
      if (onMapClickRef.current) {
        onMapClickRef.current(e);
      }
    });

    map.current.on('style.load', () => {
      if (!map.current) return;

      // 1. Grid polygon fills
      if (!map.current.getSource('grid-cells')) {
        map.current.addSource('grid-cells', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] }
        });
        map.current.addLayer({
          id: 'grid-cells-fill',
          type: 'fill',
          source: 'grid-cells',
          paint: {
            'fill-color': ['get', 'color'],
            // Cells under attack pulse with higher opacity (red-ish overlay
            // comes from the dedicated grid-cells-attack layer below).
            'fill-opacity': ['case', ['==', ['get', 'underAttack'], 1], 0.45, 0.18]
          }
        });
      }

      // 2b. Attack overlay - bright red pulsing fill for cells currently under attack.
      // Sits on top of grid-cells-fill so the warning reads clearly even on dark themes.
      if (!map.current.getLayer('grid-cells-attack')) {
        map.current.addLayer({
          id: 'grid-cells-attack',
          type: 'fill',
          source: 'grid-cells',
          filter: ['==', ['get', 'underAttack'], 1],
          paint: {
            'fill-color': '#ef4444',
            'fill-opacity': 0.35
          }
        });
      }

      // 2. Empire outlines
      if (!map.current.getSource('empire-borders')) {
        map.current.addSource('empire-borders', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] }
        });
        map.current.addLayer({
          id: 'empire-fills',
          type: 'fill',
          source: 'empire-borders',
          paint: {
            'fill-color': ['get', 'color'],
            'fill-opacity': 0.32
          }
        });
        map.current.addLayer({
          id: 'empire-borders-outline',
          type: 'line',
          source: 'empire-borders',
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 4.5,
            'line-opacity': 0.85
          }
        });
      }

      // 3. Active path line
      if (!map.current.getSource('active-path')) {
        map.current.addSource('active-path', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] }
        });
        map.current.addLayer({
          id: 'active-path-line',
          type: 'line',
          source: 'active-path',
          paint: {
            'line-color': '#3b82f6',
            'line-width': 4.5,
            'line-opacity': 0.9,
            'line-dasharray': [2, 1.5]
          }
        });
      }

      // 4. Attack Checkpoints circles
      if (!map.current.getSource('attack-checkpoints')) {
        map.current.addSource('attack-checkpoints', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] }
        });
        map.current.addLayer({
          id: 'attack-checkpoints-circles',
          type: 'circle',
          source: 'attack-checkpoints',
          paint: {
            'circle-radius': 6.5,
            'circle-color': ['case', ['get', 'visited'], '#10b981', '#ef4444'], // green if visited, red if not
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff'
          }
        });
      }

      redrawCells();
    });

    return () => {
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
      territoryMarkersRef.current = {};
    };
  }, []);

  return (
    <div className="territory-page">
      {/* ── First-run onboarding tutorial ──
          Shows 4 coachmarks for new users (0 areaOwned). Dismissible,
          persists in localStorage, only shows once per device. */}
      <TerritoryOnboarding user={user} />

      <div className={`territory-sidebar ${mobileExpanded ? 'mobile-expanded' : ''}`}>
        {/* Drag Handle */}
        <button
          type="button"
          className="territory-sidebar-handle"
          onClick={() => setMobileExpanded(!mobileExpanded)}
          aria-label={mobileExpanded ? 'Collapse territory stats' : 'Expand territory stats'}
          aria-expanded={mobileExpanded}
        />

        {/* ── MOBILE QUICK-BAR (always visible when collapsed) ── */}
        <div className="territory-mobile-quickbar" onClick={() => setMobileExpanded(!mobileExpanded)}>
          {/* GPS badge or status */}
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            {isTracking ? (
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--primary, #059669)', background: 'var(--primary-soft, #E8EFE9)', padding: '3px 8px', borderRadius: 8, letterSpacing: '0.04em' }}>
                LIVE GPS
              </div>
            ) : (
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                  <line x1="9" y1="3" x2="9" y2="18" />
                  <line x1="15" y1="6" x2="15" y2="21" />
                </svg>
                <span>Capture Territory</span>
              </div>
            )}
            {wakeLockActive && isTracking && (
              <div style={{ fontSize: '0.66rem', fontWeight: 800, color: 'var(--primary, #10b981)', background: 'var(--primary-soft, rgba(16,185,129,0.12))', padding: '2px 8px', borderRadius: 8 }}>
                AWAKE
              </div>
            )}
            {currentAttackCell && (
              <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#ef4444', background: 'rgba(239,68,68,0.1)', padding: '2px 8px', borderRadius: 8, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/></svg>
                {attackLapsCompleted}/{currentAttackCell.defenseLevel} Laps
              </div>
            )}
          </div>

          {/* Quick stats pill */}
          <div className="qm-stat" style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(16,185,129,0.08)', borderRadius: 12, padding: '4px 8px', border: '1px solid rgba(16,185,129,0.15)', flexShrink: 0 }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--primary, #10b981)' }}>
              {(userStats.areaOwned || 0).toFixed(2)}
            </span>
            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', letterSpacing: '0.01em' }}>km²</span>
          </div>

          {/* Tracking toggle button */}
          <button
            className="qm-toggle"
            onClick={(e) => { e.stopPropagation(); toggleTracking(); }}
            style={{
              height: 36,
              padding: '0 12px',
              borderRadius: 12,
              border: 'none',
              background: isTracking
                ? 'linear-gradient(135deg, #dc2626, #b91c1c)'
                : 'linear-gradient(135deg, #3B6647, #2D5334)',
              color: 'white',
              fontSize: '0.8rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              boxShadow: isTracking
                ? '0 4px 14px rgba(239,68,68,0.3)'
                : '0 4px 14px rgba(16,185,129,0.3)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {isTracking
              ? <><svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="1.5"/></svg> Stop</>
              : <><svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Start GPS</>}
          </button>
        </div>

        {/* ── CONTENT (shown when expanded) ── */}
        <div className="territory-mobile-content">

          {/* Header */}
          <div className="territory-header-row">
            <div className="territory-header">
              <h2>Claim territory</h2>
              <p className="subtitle">
                Walk, run or ride a closed loop. GPS traces the outline and the map keeps it.
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="alert-box error" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={clearErrorMsg}
                aria-label="Dismiss alert"
                style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontWeight: 900, fontSize: '1.1rem', lineHeight: 1, padding: '2px 4px', flexShrink: 0 }}
              >
                {'\u00d7'}
              </button>
            </div>
          )}
          {successMsg && <div className="alert-box success">{successMsg}</div>}

          {isTracking && (
            <div className="territory-live">
              <span className="territory-live-dot" aria-hidden="true" />
              <div className="territory-live-copy">
                <strong>GPS tracking</strong>
                <span>
                  {wakeLockActive ? 'Screen kept awake' : 'Recording your route'}
                  {` · ${activePath.length} point${activePath.length === 1 ? '' : 's'}`}
                </span>
              </div>
            </div>
          )}

          <div className="territory-ledger" aria-label="Territory summary">
            <div className="territory-ledger-cell">
              <span className="territory-ledger-label">Area</span>
              <span className="territory-ledger-value">
                {(userStats.areaOwned || 0).toFixed(3)}<em>km²</em>
              </span>
            </div>
            <div className="territory-ledger-cell score">
              <span className="territory-ledger-label">Score</span>
              <span className="territory-ledger-value">{userStats.empireScore || 0}</span>
            </div>
            <div className="territory-ledger-cell">
              <span className="territory-ledger-label">Held</span>
              <span className="territory-ledger-value">
                {cells.filter(c => isOwnerMe(c.owner, user)).length}
              </span>
            </div>
          </div>

          {/* Inspect Card */}
          {inspectedCell && (
            <div className="inspect-cell-card" style={{
              background: 'linear-gradient(135deg, var(--bg-secondary, #ffffff) 0%, rgba(16,185,129,0.05) 100%)',
              border: '1.5px solid var(--border-color, rgba(16, 185, 129, 0.3))',
              borderRadius: 24, padding: '20px 22px', marginBottom: 20,
              boxShadow: '0 12px 32px rgba(15,23,42,0.06)'
            }}>
              <div className="card-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 12, background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10b981' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                  </div>
                  <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, fontFamily: "'Outfit', sans-serif" }}>Territory Profile</h4>
                </div>
                <button onClick={() => setInspectedCell(null)} className="close-inspect-btn" aria-label="Close" style={{ border: 'none', background: 'rgba(0,0,0,0.05)', borderRadius: '50%', width: 28, height: 28, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary, #64748b)' }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
                </button>
              </div>

              <div className="owner-profile-summary" style={{ marginBottom: 14 }}>
                <div className="owner-avatar-block" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  {inspectedCell.owner.image ? (
                    <img src={inspectedCell.owner.image} alt={inspectedCell.owner.displayName} className="profile-large-avatar" style={{ width: 44, height: 44, borderRadius: '50%', border: '2px solid #10b981' }} />
                  ) : (
                    <div className="profile-large-avatar-fallback" style={{ width: 44, height: 44, borderRadius: '50%', background: 'linear-gradient(135deg, #3B6647, #2D5334)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '1.1rem' }}>
                      {inspectedCell.owner.displayName?.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="profile-name" style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)' }}>{inspectedCell.owner.displayName}</div>
                    <div className="profile-rank" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                      GLOBAL RANK: <strong style={{ color: '#10b981' }}>#{inspectedCell.owner.rank || '1'}</strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className="inspect-details">
                <div className="stat-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
                  <div className="mini-stat" style={{ background: 'var(--bg-primary)', padding: '8px 12px', borderRadius: 12, border: '1px solid var(--border-color)' }}>
                    <div className="num" style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)' }}>{(inspectedCell.cell?.area || 0).toFixed(4)}</div>
                    <div className="lbl" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Area (km²)</div>
                  </div>
                  <div className="mini-stat" style={{ background: 'var(--bg-primary)', padding: '8px 12px', borderRadius: 12, border: '1px solid var(--border-color)' }}>
                    <div className="num" style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)' }}>{(inspectedCell.cell?.perimeter || 0).toFixed(2)}</div>
                    <div className="lbl" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Perimeter (km)</div>
                  </div>
                </div>

                <div className="cell-details-divider" style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.01em', margin: '12px 0 6px' }}>Defense telemetry</div>

                <div className="row" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 700, marginBottom: 4 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Defense Strength:</span>
                  <strong style={{ color: '#10b981' }}>{(inspectedCell.cell?.strength !== undefined ? inspectedCell.cell.strength : 0)}/100</strong>
                </div>
                <div className="progress-bar-small" style={{ height: 6, background: 'var(--bg-primary)', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border-color)', marginBottom: 10 }}>
                  <div className="progress-bar-fill" style={{ height: '100%', width: '100%', background: 'linear-gradient(90deg, #10b981, #34d399)', transformOrigin: 'left', transform: `scaleX(${(inspectedCell.cell?.strength || 0) / 100})`, transition: 'transform 0.4s ease' }} />
                </div>

                <div className="row" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 600, margin: '4px 0', color: 'var(--text-secondary)' }}>
                  <span>Fortification Level:</span>
                  <strong style={{ color: 'var(--text-primary)' }}>Level {inspectedCell.cell?.defenseLevel || 1}</strong>
                </div>
                <div className="row" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 600, margin: '4px 0', color: 'var(--text-secondary)' }}>
                  <span>Attack Laps Required:</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{inspectedCell.cell?.defenseLevel || 1} {((inspectedCell.cell?.defenseLevel || 1) === 1) ? 'lap' : 'laps'}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Active Attack Widget */}
          {currentAttackCell && (
            <div className="capture-progress-widget" style={{ borderRadius: 20, padding: '16px 18px', marginBottom: 16, borderColor: '#ef4444', background: 'rgba(239, 68, 68, 0.05)', boxShadow: '0 8px 24px rgba(239,68,68,0.15)', border: '1.5px solid #ef4444' }}>
              <div className="loader-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ color: '#ef4444', fontWeight: 900, display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.92rem' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5" /><path d="M13 19l6-6" /><path d="M16 16l4 4" /><path d="M19 21l2-2" /></svg>
                  Attacking Territory
                </span>
                <strong style={{ color: '#ef4444', fontSize: '0.92rem' }}>
                  {attackLapsCompleted} / {currentAttackCell.defenseLevel} Laps
                </strong>
              </div>

              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span>Perimeter Checkpoints:</span>
                <strong>
                  {Math.round((attackVisitedCheckpoints.filter(v => v).length / (attackCheckpoints.length || 1)) * 100)}%
                </strong>
              </div>

              <div className="loader-bar-track" style={{ height: 8, background: 'rgba(239, 68, 68, 0.1)', borderRadius: 999, overflow: 'hidden', border: '1px solid rgba(239, 68, 68, 0.25)' }}>
                <div
                  className="loader-bar-fill"
                  style={{
                    height: '100%', width: '100%',
                    transformOrigin: 'left',
                    transform: `scaleX(${(attackVisitedCheckpoints.filter(v => v).length / (attackCheckpoints.length || 1))})`,
                    background: 'linear-gradient(90deg, #ef4444, #f87171)',
                    transition: 'transform 0.3s ease'
                  }}
                />
              </div>

              {attackCooldownSec > 0 && (
                <div style={{ marginTop: 10, fontSize: '0.8rem', fontWeight: 800, color: '#f59e0b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Next lap available in</span>
                  <span data-testid="attack-cooldown">{attackCooldownSec}s</span>
                </div>
              )}
            </div>
          )}

          {/* Active Walk Path Tracker */}
          {activePath.length > 0 && !currentAttackCell && (
            <div className="territory-path">
              <div className="territory-path-head">
                <span>Tracing loop</span>
                <span className="territory-path-count">{activePath.length} point{activePath.length === 1 ? '' : 's'}</span>
              </div>
              <p>Return to where you started to close the shape.</p>
            </div>
          )}

          {(!userStats || userStats.areaOwned === 0) && activePath.length === 0 && (
            <p className="territory-empty">
              No territory yet — start GPS and walk a closed loop to claim your first one.
            </p>
          )}

          {/* Action Controls */}
          <div className="controls-section" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                onClick={flyWorld}
                className={`capture-mode-btn ${viewZoom < 3 ? 'active' : ''}`}
                title="World view: see every captured territory"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3 12h18" />
                  <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z" />
                </svg>
                World view
              </button>
              <button
                type="button"
                onClick={recenterMap}
                className={`capture-mode-btn ${followUser && viewZoom > 14 ? 'active' : ''}`}
                title="Follow my GPS position"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="7" />
                  <line x1="12" y1="1" x2="12" y2="5" />
                  <line x1="12" y1="19" x2="12" y2="23" />
                  <line x1="1" y1="12" x2="5" y2="12" />
                  <line x1="19" y1="12" x2="23" y2="12" />
                </svg>
                Follow GPS
              </button>
            </div>

            {viewZoom < 13 && (
              <div className="capture-zoom-hint">
                World view is for exploring. Zoom to street level to capture a loop with GPS.
              </div>
            )}

            <button
              onClick={toggleTracking}
              className={`territory-cta ${isTracking ? 'is-live' : ''}`}
            >
              {isTracking ? (
                <>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
                  Stop GPS
                </>
              ) : (
                <>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3" /></svg>
                  Start GPS
                </>
              )}
            </button>

            {activePath.length > 0 && (
              <button
                onClick={() => { claimRejectedGateRef.current = null; clearErrorMsg(); setPath([]); }}
                className="territory-clear"
              >
                Clear current path
              </button>
            )}
          </div>

          {/* Viewport Activity Feed */}
          <div className="activity-feed-section">
            <div className="activity-feed-head">
              <h3>Nearby activity</h3>
            </div>
            <div className="activity-feed-list">
              {activities.map(act => (
                <div key={act._id} className="activity-feed-item">
                  {act.userImage ? (
                    <img src={act.userImage} alt={act.userName} className="act-avatar" />
                  ) : (
                    <div className="act-avatar-fallback">
                      {act.userName?.charAt(0).toUpperCase() || 'U'}
                    </div>
                  )}
                  <div className="act-content">
                    <div className="act-row">
                      <span className="act-name">{act.userName}</span>
                      <span className="act-time">
                        {new Date(act.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="act-message">{act.message}</p>
                  </div>
                </div>
              ))}
              {activities.length === 0 && <p className="activity-feed-empty">No captures nearby yet.</p>}
            </div>
          </div>

        </div>{/* end .territory-mobile-content */}
      </div>

      <div className="map-view-container" style={{ position: 'relative' }} ref={mapContainer}>
        {mapErrorMsg && !noMapToken && (
          <div role="status" style={{
            position: 'absolute', inset: 0, zIndex: 4, display: 'grid', placeItems: 'center',
            padding: 24, textAlign: 'center', color: '#52645a', background: 'rgba(248,246,240,.92)',
            fontWeight: 600,
          }}>
            {mapErrorMsg}
          </div>
        )}
        {noMapToken && (
          <div style={{
            position: 'absolute', inset: 0, zIndex: 5, display: 'flex', alignItems: 'center',
            justifyContent: 'center', textAlign: 'center', background: 'radial-gradient(600px 400px at 50% 30%, #16201a, #0b100c)',
            color: '#cfe4d4', padding: 30, fontFamily: 'inherit'
          }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>Map not configured</div>
              <div style={{ fontSize: 14, opacity: .85 }}>Set <b>REACT_APP_MAPBOX_API_KEY</b> to enable live maps.<br />You can still try the <b>ROAM</b> recorder, which includes its own free map fallback.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Territories;
