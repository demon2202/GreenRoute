import React, { useState, useRef, useEffect, useCallback } from 'react';
import axios from 'axios';
import mapboxgl from 'mapbox-gl';
import { useUI } from '../components/UIProvider';
import './SearchBox.css';

/* ═══════════════════════════════════════════════════════════
   SearchBox - one-box search replacing the 2-MapboxGeocoder setup.
   
   Architecture:
   - Single React-controlled <input> with a debounced hybrid search:
     Mapbox Search Box (POIs/buildings) + Photon/OSM, merged and ranked
     by distance from the route origin.
   - Dropdown shows (in order):
       1. Home / Work shortcut chips (if set)
       2. "Use current location" row
       3. "Recent destinations" (last 5 from localStorage)
       4. Place results (when typing), with category and distance labels
       5. "Use at map centre" fallback for places missing from both indexes
   - Selecting a result:
       • If origin is empty → set as origin
       • If origin is set → set as destination, trigger route plan
   - "Directions from: [Origin ▾]" pill below shows the active origin
     with a swap button to flip origin/destination.
   
   This replaces the brittle `document.querySelector('#geocoder-X input').value = ...`
   pattern that fought React's data flow.
   ═══════════════════════════════════════════════════════════ */

const RECENTS_KEY = 'gr_recents';
const HOME_WORK_KEY = 'gr_home_work';
const MAX_RECENTS = 5;

/* ── localStorage helpers (all guarded against SSR/private mode) ── */
function loadRecents() {
  try { return JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]'); } catch { return []; }
}
function saveRecent(place) {
  if (!place || !place.coordinates) return;
  try {
    const cur = loadRecents().filter(r => r.name !== place.name); // dedupe by name
    cur.unshift(place);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(cur.slice(0, MAX_RECENTS)));
  } catch { /* ignore */ }
}
/* Same-place check with a ~25 m tolerance, mirroring the planner's check.
   Coordinates are [lng, lat]. */
function isSamePoint(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== 2 || b.length !== 2) return false;
  if (!a.every(Number.isFinite) || !b.every(Number.isFinite)) return false;
  const R = 6371000;
  const toRad = (d) => d * Math.PI / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s))) <= 25;
}
/* A saved home/work shortcut is only real if it has a usable name and two
   finite coordinates. Empty placeholder objects from older server defaults
   ({ coordinates: [], name: '' }) are treated as unset. */
function normalizePlace(place) {
  if (!place || typeof place !== 'object') return null;
  const coords = place.coordinates;
  if (!Array.isArray(coords) || coords.length !== 2) return null;
  if (typeof coords[0] !== 'number' || typeof coords[1] !== 'number') return null;
  if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null;
  if (typeof place.name !== 'string' || !place.name.trim()) return null;
  return { ...place, coordinates: [coords[0], coords[1]], name: place.name };
}
function normalizeHomeWork(raw) {
  return {
    home: normalizePlace(raw?.home),
    work: normalizePlace(raw?.work),
  };
}
function loadHomeWork() {
  try { return normalizeHomeWork(JSON.parse(localStorage.getItem(HOME_WORK_KEY) || '{}')); }
  catch { return { home: null, work: null }; }
}
function saveHomeWork(hw) {
  try { localStorage.setItem(HOME_WORK_KEY, JSON.stringify(normalizeHomeWork(hw))); } catch { /* ignore */ }
}

/* ── Forward search ──
   Mapbox Search Box understands POIs and buildings (cafes, colleges,
   hospitals, shops), unlike Geocoding v5 which mostly matched street
   names worldwide. Photon (OpenStreetMap) is queried in parallel for
   extra local coverage; the two result sets are merged and ranked. */

function normalizeSearchBox(f) {
  const p = f?.properties || {};
  const coords = f?.geometry?.coordinates ||
    (p.coordinates ? [p.coordinates.longitude, p.coordinates.latitude] : null);
  if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null;
  const name = p.name || p.address || 'Unnamed place';
  const address = p.address && p.address !== name ? p.address : '';
  const subtitle = [address, p.place_formatted].filter(Boolean).join(', ');
  return {
    id: p.mapbox_id || `${coords[0]},${coords[1]}`,
    text: name,
    subtitle,
    place_name: [name, subtitle].filter(Boolean).join(', '),
    center: coords,
    category: Array.isArray(p.poi_category) ? p.poi_category[0] : '',
    poiCategories: Array.isArray(p.poi_category) ? p.poi_category : [],
    featureType: p.feature_type || 'poi',
  };
}

function normalizePhoton(f) {
  const p = f?.properties || {};
  const coords = f?.geometry?.coordinates;
  if (!coords) return null;
  const streetAddress = [p.housenumber, p.street].filter(Boolean).join(' ');
  const name = p.name || streetAddress || p.city || p.district || 'Unnamed place';
  const subtitle = [
    streetAddress !== name ? streetAddress : '',
    p.district, p.city, p.state, p.postcode, p.country,
  ].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  return {
    id: `${coords[0]},${coords[1]}:${name}`,
    text: name,
    subtitle,
    place_name: [name, subtitle].filter(Boolean).join(', '),
    center: coords,
    category: p.osm_value || '',
    poiCategories: [p.osm_key, p.osm_value].filter(Boolean),
    featureType: p.osm_key === 'place' ? 'place' : 'poi',
  };
}

/* Generic category words get an OSM tag so Photon only returns that kind of
   place (cafes near you, not a cafe in another country). */
const CATEGORY_TAGS = {
  cafe: 'amenity:cafe',
  coffee: 'amenity:cafe',
  restaurant: 'amenity:restaurant',
  food: 'amenity:restaurant',
  hospital: 'amenity:hospital',
  clinic: 'amenity:clinic',
  college: 'amenity:college',
  university: 'amenity:university',
  school: 'amenity:school',
  pharmacy: 'amenity:pharmacy',
  bank: 'amenity:bank',
  atm: 'amenity:atm',
  hotel: 'tourism:hotel',
  hostel: 'tourism:hostel',
  park: 'leisure:park',
  garden: 'leisure:park',
  gym: 'leisure:fitness_centre',
  temple: 'amenity:place_of_worship',
  church: 'amenity:place_of_worship',
  mosque: 'amenity:place_of_worship',
  market: 'amenity:marketplace',
  mall: 'shop:mall',
  supermarket: 'shop:supermarket',
};

function categoryTagFor(query) {
  const word = query.trim().toLowerCase().replace(/s$/, '');
  return CATEGORY_TAGS[word] || '';
}

function haversineKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}

async function mapboxForwardSearch(query, proximity, isCategory) {
  const token = mapboxgl.accessToken;
  if (!token) return [];
  const params = new URLSearchParams({
    access_token: token,
    q: query,
    limit: '10',
    language: 'en',
    types: 'poi,address,street,place,locality,neighborhood',
  });
  if (proximity) {
    params.set('proximity', `${proximity.lng},${proximity.lat}`);
    // Keep category searches local. Named-place searches stay open so an
    // important place outside the viewport is still discoverable.
    if (isCategory) {
      const d = 0.45; // ~50 km
      params.set('bbox', [
        proximity.lng - d, proximity.lat - d,
        proximity.lng + d, proximity.lat + d,
      ].join(','));
    }
  }
  const { data } = await axios.get(
    `https://api.mapbox.com/search/searchbox/v1/forward?${params}`,
    { timeout: 5000, withCredentials: false }
  );
  return (data.features || []).map(normalizeSearchBox).filter(Boolean);
}

async function photonSearch(query, proximity, categoryTag) {
  const params = new URLSearchParams({ q: query, limit: '12', lang: 'en' });
  if (categoryTag) params.set('osm_tag', categoryTag);
  if (proximity) {
    params.set('lat', String(proximity.lat));
    params.set('lon', String(proximity.lng));
    const d = 0.45; // ~50 km - prefer local OSM results
    params.set('bbox', [
      (proximity.lng - d).toFixed(4), (proximity.lat - d).toFixed(4),
      (proximity.lng + d).toFixed(4), (proximity.lat + d).toFixed(4),
    ].join(','));
  }
  const { data } = await axios.get(`https://photon.komoot.io/api/?${params}`, { timeout: 5000, withCredentials: false });
  return (data.features || []).map(normalizePhoton).filter(Boolean);
}

/* Merge both indexes, drop duplicates, and sort. Nearby results always beat
   distant ones: a cafe two streets away is more useful than a same-named
   place 200 km away. Within the nearby band, each provider's own relevance
   order is preserved. */
function mergeAndRank(lists, proximity, isCategory) {
  const seen = new Set();
  const out = [];
  lists.forEach(({ hits, source }) => {
    hits.forEach((r, rank) => {
      const [lng, lat] = r.center || [];
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
      const key = `${r.text.toLowerCase()}|${lng.toFixed(4)}|${lat.toFixed(4)}`;
      if (seen.has(key)) return;
      seen.add(key);
      const dist = proximity ? haversineKm(proximity, { lng, lat }) : null;
      out.push({ ...r, source, sourceRank: rank, distanceKm: dist });
    });
  });

  out.sort((a, b) => {
    if (isCategory) {
      const da = a.distanceKm ?? Number.POSITIVE_INFINITY;
      const db = b.distanceKm ?? Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
      return a.sourceRank - b.sourceRank;
    }
    // Named search: strong penalty once a result is no longer local, then
    // provider rank. This keeps exact-name matches on top while promoting
    // the branch/venue nearest the map.
    const penalty = (d) => (d == null ? 3 : d <= 25 ? 0 : d <= 50 ? 1 : 6);
    const sa = a.sourceRank + penalty(a.distanceKm);
    const sb = b.sourceRank + penalty(b.distanceKm);
    if (sa !== sb) return sa - sb;
    return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
  });

  return out.slice(0, 10);
}

async function searchPlaces(query, proximity) {
  const q = query.trim();
  if (q.length < 2) return [];
  const categoryTag = categoryTagFor(q);
  const isCategory = Boolean(categoryTag);
  const [mapbox, photon] = await Promise.allSettled([
    mapboxForwardSearch(q, proximity, isCategory),
    photonSearch(q, proximity, categoryTag),
  ]);
  const lists = [];
  if (mapbox.status === 'fulfilled' && mapbox.value.length) lists.push({ hits: mapbox.value, source: 'mapbox' });
  if (photon.status === 'fulfilled' && photon.value.length) lists.push({ hits: photon.value, source: 'photon' });
  return mergeAndRank(lists, proximity, isCategory);
}

/* ── Reverse geocode (for "current location" naming) ── */
async function reverseGeocode(lng, lat) {
  const token = mapboxgl.accessToken;
  if (!token) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  try {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${token}&types=poi,address,neighborhood,locality,place&limit=1`;
    const { data } = await axios.get(url, { timeout: 4000, withCredentials: false });
    return data.features?.[0]?.place_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch { return `${lat.toFixed(5)}, ${lng.toFixed(5)}`; }
}

/* ── Small consistent line-icon set (no emoji in the UI) ── */
const ICON_PATHS = {
  search: (
    <>
      <circle cx="11" cy="11" r="7.5" />
      <path d="m20 20-3.6-3.6" />
    </>
  ),
  home: (
    <>
      <path d="m3 10.5 9-7 9 7" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M9.5 20v-5.5h5V20" />
    </>
  ),
  work: (
    <>
      <rect x="3" y="7.5" width="18" height="12" rx="2" />
      <path d="M9 7.5V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2.5" />
      <path d="M3 13h18" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s6.5-5.6 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10.5" r="2.3" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
      <path d="m13.5 6.5 4 4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  cafe: (
    <>
      <path d="M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z" />
      <path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16" />
      <path d="M7 3v2M11 3v2M15 3v2" />
    </>
  ),
  hospital: (
    <>
      <rect x="3.5" y="4" width="17" height="17" rx="3" />
      <path d="M12 8v9M7.5 12.5h9" />
    </>
  ),
  college: (
    <>
      <path d="m2 9 10-5 10 5-10 5L2 9Z" />
      <path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" />
      <path d="M22 9v5" />
    </>
  ),
  food: (
    <>
      <path d="M7 3v7M4.5 3v4a2.5 2.5 0 0 0 5 0V3" />
      <path d="M7 10v11" />
      <path d="M16.5 3c-1.7 1.5-2.5 3.5-2.5 6h3v12" />
      <path d="M16.5 3v6" />
    </>
  ),
  shop: (
    <>
      <path d="M5 8h14l-1 13H6L5 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </>
  ),
  park: (
    <>
      <circle cx="12" cy="9" r="5" />
      <path d="M12 14v8M12 18l-3-2M12 18l3-2" />
    </>
  ),
  transit: (
    <>
      <rect x="5" y="3" width="14" height="13" rx="3" />
      <path d="M5 9h14M8 16l-2 5M16 16l2 5" />
      <circle cx="9" cy="12.5" r="0.9" />
      <circle cx="15" cy="12.5" r="0.9" />
    </>
  ),
  building: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M10 21v-3h4v3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
};

function SbIcon({ name, size = 17, className = '' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/* Friendly label + icon for the kind of place a result is. This is what
   makes "cafe", "college", "hospital" etc. visibly recognised. */
function formatDistance(km) {
  if (km == null || !Number.isFinite(km)) return '';
  if (km < 1) return `${Math.max(10, Math.round(km * 1000 / 10) * 10)} m`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

function categoryMeta(r) {
  // The first two categories are the primary ones; later entries often list
  // amenities that happen to be at the same venue and would mislabel it.
  const cats = (r.poiCategories || []).slice(0, 2);
  const hay = (cats.length ? cats : [r.category || '']).join(' ').toLowerCase();
  if (/caf|coffee/.test(hay)) return { label: 'Cafe', icon: 'cafe' };
  if (/hospital|clinic|medical|health|doctor|pharmacy|dentist/.test(hay)) return { label: 'Hospital', icon: 'hospital' };
  if (/college|university/.test(hay)) return { label: 'College', icon: 'college' };
  if (/school|academy|education/.test(hay)) return { label: 'School', icon: 'college' };
  if (/restaurant|food|dining|bar|pub|bakery/.test(hay)) return { label: 'Food', icon: 'food' };
  if (/shop|store|mall|market|retail|supermarket|grocery/.test(hay)) return { label: 'Shop', icon: 'shop' };
  if (/\bpark\b|garden|outdoors|playground/.test(hay)) return { label: 'Park', icon: 'park' };
  if (/station|transit|metro|train|bus|airport|transportation/.test(hay)) return { label: 'Transit', icon: 'transit' };
  if (/hotel|hostel|lodging/.test(hay)) return { label: 'Hotel', icon: 'building' };
  if (r.featureType === 'address') return { label: 'Address', icon: 'building' };
  if (r.featureType === 'street') return { label: 'Street', icon: 'pin' };
  if (['place', 'locality', 'neighborhood'].includes(r.featureType)) return { label: 'Area', icon: 'pin' };
  return { label: 'Place', icon: 'pin' };
}


/* ── Main component ── */
export default function SearchBox({
  origin, setOrigin,
  destination, setDestination,
  onPlacePin,         // (type, coords) => void  - pins A/B on the map
  onRouteReady,       // (place) => void  - fired when a destination is set
  onSwap,             // () => void  - flip origin/destination
  mapCenter,          // {lng, lat} for proximity bias
  getMapCenter,       // () => {lng, lat} - live map centre (handles panning)
  onUseCurrentLocation, // () => void - GPS locate handler from parent
}) {
  const { toast } = useUI();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [focused, setFocused] = useState(false);
  // Set after a place is picked so the dropdown closes while the input keeps
  // focus; typing or clicking the input reopens it for the next leg.
  const [dismissed, setDismissed] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [homeWork, setHomeWork] = useState(() => loadHomeWork());
  const [recents, setRecents] = useState(() => loadRecents());
  const [settingHome, setSettingHome] = useState(false); // when true, next selection becomes Home
  const [settingWork, setSettingWork] = useState(false);
  const [loadingGeo, setLoadingGeo] = useState(false);
  const debounceRef = useRef(null);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);
  const searchSeqRef = useRef(0);
  const mapCenterRef = useRef(mapCenter);
  mapCenterRef.current = mapCenter; // latest map bias without re-running every pan
  const getMapCenterRef = useRef(getMapCenter);
  getMapCenterRef.current = getMapCenter;
  const originRef = useRef(origin);
  originRef.current = origin;

  /* Read the map centre at call time. The prop only refreshes when the page
     re-renders, so panning alone would otherwise leave the bias stale. */
  const resolveMapCenter = useCallback(() => {
    try {
      const live = getMapCenterRef.current?.();
      if (live && Number.isFinite(live.lng) && Number.isFinite(live.lat)) {
        return { lng: live.lng, lat: live.lat };
      }
    } catch { /* map not ready */ }
    return mapCenterRef.current || null;
  }, []);

  /* Destination searches are biased to the route start. A hospital two
     streets from the origin should outrank a same-named one across town,
     even if the user has panned the map somewhere else. */
  const resolveSearchBias = useCallback(() => {
    const coords = originRef.current?.coordinates;
    if (Array.isArray(coords) && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
      return { lng: coords[0], lat: coords[1] };
    }
    return resolveMapCenter();
  }, [resolveMapCenter]);

  /* ── Hydrate Home/Work from the server on mount ──
     LocalStorage gives instant paint; the server is the source of truth
     (so Home/Work syncs across devices). If the server has a newer value
     we overwrite the local cache. */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await axios.get('/api/places/home-work', { timeout: 4000 });
        if (cancelled || !data || typeof data !== 'object') return;
        if (!('home' in data) && !('work' in data)) return;
        // The server is the source of truth (including clearing a shortcut
        // on another device). Normalize invalid legacy placeholders to null
        // so blank pills / hidden "Set Home"/"Set Work" never render.
        const serverHW = normalizeHomeWork(data);
        setHomeWork(serverHW);
        saveHomeWork(serverHW);
      } catch { /* endpoint may not exist yet on older servers - fail silently */ }
    })();
    return () => { cancelled = true; };
  }, []);

  /* Debounced forward search - 300ms after the last keystroke. The map
     centre is read from a ref so panning does not refire the request. */
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const seq = ++searchSeqRef.current;
    if (!query || query.trim().length < 2) {
      setResults([]);
      setLoadingGeo(false);
      return undefined;
    }
    debounceRef.current = setTimeout(async () => {
      setLoadingGeo(true);
      const feats = await searchPlaces(query, resolveSearchBias());
      if (searchSeqRef.current !== seq) return; // a newer query won
      setResults(feats);
      setLoadingGeo(false);
    }, 300);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [query, resolveSearchBias]);

  /* ── Selection logic ──
     - If settingHome is true → save as Home shortcut (local + server)
     - If settingWork is true → save as Work shortcut (local + server)
     - If origin is empty → set as origin
     - If origin is set → set as destination + trigger route */
  const selectPlace = useCallback((place) => {
    setActiveIdx(-1);
    if (settingHome) {
      const next = { ...homeWork, home: place };
      setHomeWork(next); saveHomeWork(next); setSettingHome(false);
      // Best-effort server sync - failures are silent (localStorage is the fallback)
      axios.post('/api/places/home-work', next).catch(() => {});
      setQuery(''); setDismissed(true);
      return;
    }
    if (settingWork) {
      const next = { ...homeWork, work: place };
      setHomeWork(next); saveHomeWork(next); setSettingWork(false);
      axios.post('/api/places/home-work', next).catch(() => {});
      setQuery(''); setDismissed(true);
      return;
    }

    saveRecent(place); // persist to recents
    setRecents(loadRecents()); // reflect it immediately in the dropdown

    if (!origin) {
      setOrigin(place);
      onPlacePin('origin', place.coordinates);
      setQuery(''); setDismissed(true);
    } else {
      // Prevent setting the same location as both origin and destination
      if (isSamePoint(place.coordinates, origin.coordinates)) {
        setQuery(''); setDismissed(true);
        toast('Destination cannot be the same as your starting point.', 'error');
        return;
      }
      setDestination(place);
      onPlacePin('dest', place.coordinates);
      setQuery(''); setDismissed(true);
      if (onRouteReady) onRouteReady(place);
    }
  }, [origin, homeWork, settingHome, settingWork, setOrigin, setDestination, onPlacePin, onRouteReady]);

  /* ── Use current location (origin only) ── */
  const useCurrentLocation = useCallback(async () => {
    if (!navigator.geolocation) return;
    setLoadingGeo(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude: lat, longitude: lng } = pos.coords;
      const coords = [lng, lat];
      const name = await reverseGeocode(lng, lat);
      setLoadingGeo(false);
      selectPlace({ coordinates: coords, name: name || 'Current Location' });
    }, () => {
      setLoadingGeo(false);
    }, { enableHighAccuracy: true, timeout: 8000 });
  }, [selectPlace]);

  /* ── Keyboard nav: ↑/↓ to move, Enter to select, Esc to close ── */
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx(i => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIdx >= 0 && results[activeIdx]) {
        const r = results[activeIdx];
        selectPlace({ coordinates: r.center, name: r.place_name });
      }
    } else if (e.key === 'Escape') {
      setFocused(false); setDismissed(false); setQuery(''); inputRef.current?.blur();
    }
  };

  /* ── Build the dropdown rows ── */
  const typedQuery = query.trim();
  const hasNearbyResult = results.some(r => r.distanceKm != null && r.distanceKm <= 50);
  const showMapFallback = typedQuery.length >= 2 && !loadingGeo && !hasNearbyResult;
  const showDropdown = focused && !dismissed && (
    homeWork.home || homeWork.work ||
    recents.length > 0 ||
    query.length >= 2 ||
    !origin
  );

  /* A named place can be missing from both indexes (small local cafes are a
     common case). Let the user pan the map to the spot and use the centre as
     the destination, keeping the name they typed. */
  const useMapCenterAsPlace = () => {
    const center = resolveMapCenter();
    if (!center) return;
    selectPlace({ coordinates: [center.lng, center.lat], name: typedQuery });
  };

  // Click outside to close
  useEffect(() => {
    if (!focused) return;
    const onDoc = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target) &&
          inputRef.current && !inputRef.current.contains(e.target)) {
        setFocused(false);
        setDismissed(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [focused]);

  /* ── Render ── */
  return (
    <div
      className="sb-wrap"
      onBlur={(e) => {
        // Tabbing out of the whole search widget closes the dropdown; tabbing
        // into a dropdown row keeps it open.
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setFocused(false);
          setDismissed(false);
        }
      }}
    >
      {/* ── Active origin pill (when origin is set) ── */}
      {origin && (
        <div className="sb-origin-pill">
          <span className="sb-origin-dot" />
          <span className="sb-origin-label" title={origin.name}>
            From: {origin.name}
          </span>
          <button
            className="sb-origin-clear"
            onClick={() => { setOrigin(null); onPlacePin('origin', null); }}
            title="Clear origin"
            aria-label="Clear origin"
          ><SbIcon name="close" size={12} /></button>
          <button
            className="sb-swap-btn"
            onClick={onSwap}
            title="Swap origin and destination"
            aria-label="Swap origin and destination"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 16V4M7 4L3 8M7 4l4 4"/>
              <path d="M17 8v12M17 20l4-4M17 20l-4-4"/>
            </svg>
          </button>
        </div>
      )}

      {/* ── Destination pill (when destination is set) ── */}
      {destination && (
        <div className="sb-dest-pill">
          <span className="sb-dest-dot" />
          <span className="sb-dest-label" title={destination.name}>
            To: {String(destination.name || 'Destination').split(',')[0].trim() || 'Destination'}
          </span>
          <button
            className="sb-dest-clear"
            onClick={() => { setDestination(null); onPlacePin('dest', null); }}
            title="Clear destination"
            aria-label="Clear destination"
          ><SbIcon name="close" size={12} /></button>
        </div>
      )}

      {/* ── Main search input ── */}
      <div className="sb-input-wrap">
        <SbIcon name="search" size={18} className="sb-search-icon" />
        <input
          ref={inputRef}
          type="text"
          className="sb-input"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActiveIdx(-1); setDismissed(false); }}
          onFocus={() => { setFocused(true); setDismissed(false); }}
          onClick={() => setDismissed(false)}
          onKeyDown={onKeyDown}
          inputMode="search"
          enterKeyHint="search"
          placeholder={
            settingHome ? 'Pick a place for Home' :
            settingWork ? 'Pick a place for Work' :
            !origin ? 'Where from?' :
            destination ? 'Change destination' : 'Where to?'
          }
          aria-label={origin ? 'Search destination' : 'Search origin'}
        />
        {loadingGeo && <span className="sb-spinner" />}
        {query && !loadingGeo && (
          <button
            className="sb-clear-btn"
            onClick={() => { setQuery(''); setResults([]); inputRef.current?.focus(); }}
            aria-label="Clear search"
          ><SbIcon name="close" size={12} /></button>
        )}
      </div>

      {/* ── Home / Work quick-set chips ── */}
      {(settingHome || settingWork) && (
        <div className="sb-setting-banner">
          {settingHome ? 'Tap a search result or your location to set as Home' : 'Tap a search result or your location to set as Work'}
          <button onClick={() => { setSettingHome(false); setSettingWork(false); }}>Cancel</button>
        </div>
      )}

      {/* ── Dropdown ── */}
      {showDropdown && (
        <div
          className="sb-dropdown"
          ref={dropdownRef}
          onMouseDown={(e) => { if (e.target.closest('button')) e.preventDefault(); }}
        >
          {!typedQuery && (
            <div className="sb-tip">
              <SbIcon name="search" size={13} />
              <span>Search cafes, colleges, hospitals or any address</span>
            </div>
          )}

          {/* Home / Work shortcut row - hidden while searching so results
              start at the top of the dropdown, especially on mobile. */}
          {!typedQuery && (homeWork.home || homeWork.work || !origin) && (
            <div className="sb-shortcuts">
              {homeWork.home && (
                <button className="sb-shortcut" onClick={() => selectPlace(homeWork.home)}>
                  <span className="sb-sc-icon"><SbIcon name="home" size={17} /></span>
                  <div className="sb-sc-text">
                    <div className="sb-sc-name">Home</div>
                    <div className="sb-sc-addr">{homeWork.home.name}</div>
                  </div>
                </button>
              )}
              {!homeWork.home && (
                <button className="sb-shortcut set" onClick={() => { setSettingHome(true); inputRef.current?.focus(); }}>
                  <span className="sb-sc-icon"><SbIcon name="plus" size={16} /></span>
                  <div className="sb-sc-text"><div className="sb-sc-name">Set Home</div></div>
                </button>
              )}
              {homeWork.work && (
                <button className="sb-shortcut" onClick={() => selectPlace(homeWork.work)}>
                  <span className="sb-sc-icon"><SbIcon name="work" size={17} /></span>
                  <div className="sb-sc-text">
                    <div className="sb-sc-name">Work</div>
                    <div className="sb-sc-addr">{homeWork.work.name}</div>
                  </div>
                </button>
              )}
              {!homeWork.work && (
                <button className="sb-shortcut set" onClick={() => { setSettingWork(true); inputRef.current?.focus(); }}>
                  <span className="sb-sc-icon"><SbIcon name="plus" size={16} /></span>
                  <div className="sb-sc-text"><div className="sb-sc-name">Set Work</div></div>
                </button>
              )}
            </div>
          )}

          {/* Use current location */}
          {!typedQuery && !origin && (
            <button className="sb-row" onClick={useCurrentLocation}>
              <span className="sb-row-icon"><SbIcon name="pin" size={17} /></span>
              <span className="sb-row-text">Use current location</span>
            </button>
          )}

          {/* Recents */}
          {!typedQuery && recents.length > 0 && (
            <>
              <div className="sb-section-label">Recent destinations</div>
              {recents.map((r, i) => (
                <button
                  key={i}
                  className={`sb-row ${activeIdx === i ? 'active' : ''}`}
                  onClick={() => selectPlace(r)}
                >
                  <span className="sb-row-icon"><SbIcon name="clock" size={17} /></span>
                  <div className="sb-row-content">
                    <div className="sb-row-name">{r.name.split(',')[0]}</div>
                    <div className="sb-row-addr">{r.name.split(',').slice(1).join(',').trim() || r.name}</div>
                  </div>
                </button>
              ))}
            </>
          )}

          {/* Forward results */}
          {typedQuery.length >= 2 && (
            <>
              <div className="sb-section-label">{loadingGeo ? 'Searching…' : 'Places & addresses'}</div>
              {results.length === 0 && !loadingGeo && (
                <div className="sb-empty">No matches in the map index.</div>
              )}

              {showMapFallback && (
                <button className="sb-row sb-row-mapfallback" onClick={useMapCenterAsPlace}>
                  <span className="sb-row-icon"><SbIcon name="pin" size={17} /></span>
                  <div className="sb-row-content">
                    <div className="sb-row-head">
                      <div className="sb-row-name">Use “{typedQuery}” at map centre</div>
                      <span className="sb-row-tag">Map pin</span>
                    </div>
                    <div className="sb-row-addr">Pan the map to the exact spot, then tap here</div>
                  </div>
                </button>
              )}

              {results.map((r, i) => {
                const meta = categoryMeta(r);
                return (
                  <button
                    key={r.id || i}
                    className={`sb-row ${activeIdx === i ? 'active' : ''}`}
                    onClick={() => selectPlace({ coordinates: r.center, name: r.place_name })}
                  >
                    <span className="sb-row-icon"><SbIcon name={meta.icon} size={17} /></span>
                    <div className="sb-row-content">
                      <div className="sb-row-head">
                        <div className="sb-row-name">{r.text}</div>
                        <span className="sb-row-tag">{meta.label}</span>
                        {r.distanceKm != null && (
                          <span className="sb-row-dist">{formatDistance(r.distanceKm)}</span>
                        )}
                      </div>
                      <div className="sb-row-addr">{r.subtitle || r.place_name}</div>
                    </div>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
