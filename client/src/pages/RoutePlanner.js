import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { useUI } from '../components/UIProvider';
import { readMapStyle } from '../mapTheme';
import SearchBox from '../components/SearchBox';
import { invalidateCachedData } from '../utils/cache';
import '../components/SearchBox.css';
import './RoutePlanner.css';

mapboxgl.accessToken = process.env.REACT_APP_MAPBOX_API_KEY;

/* ═══════════════════════════════════════════════════════════
   CONSTANTS & HELPERS
═══════════════════════════════════════════════════════════ */
const MODE_META = {
  walking: {
    color:'#4A7C59',
    label:'Walk / Run',
    desc:'Active, zero emissions',
    bg:'#EAF1EB',
    co2PerKm:0,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="4" r="2"/>
        <path d="m15 7-3 4-2-2-4 3"/>
        <path d="m6 16 3-2 3 5 4-3"/>
      </svg>
    ),
    mapIcon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2"/><path d="m14 12-1-2-3-1-3 3M4 18l4-2v-4M9 13v-3h3l2.5 3M12 16v5M15 21v-4l-2-2"/></svg>`
  },
  cycling: {
    color:'#3E6B8A',
    label:'Cycle',
    desc:'Fast & green',
    bg:'#EFF6FF',
    co2PerKm:0.021,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18.5" cy="17.5" r="3.5"/>
        <circle cx="5.5" cy="17.5" r="3.5"/>
        <circle cx="15" cy="5" r="1"/>
        <path d="M12 17.5V14l-3-3 4-3 2 3h2"/>
      </svg>
    ),
    mapIcon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17.5" r="2.5"/><circle cx="18.5" cy="17.5" r="2.5"/><path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm-3 11.5 1-4.5 2-2.5h3.5M12 17.5 8 13.5l3-3.5 1 2"/></svg>`
  },
  driving: {
    color:'#D97706',
    label:'Drive',
    desc:'Door to door',
    bg:'#FEF3C7',
    co2PerKm:0.21,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3C13 6.8 11.8 6 10.5 6H8.2C7.5 6 7 6.5 7 7.2v3.3C7 11.2 7.5 11.7 8.2 11.7h1.6c.7 0 1.2-.5 1.2-1.2V9M2 17h10c1.1 0 2-.9 2-2V9"/>
        <circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>
      </svg>
    ),
    mapIcon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3C13 6.8 11.8 6 10.5 6H8.2C7.5 6 7 6.5 7 7.2v3.3C7 11.2 7.5 11.7 8.2 11.7h1.6c.7 0 1.2-.5 1.2-1.2V9M2 17h10c1.1 0 2-.9 2-2V9"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>`
  },
  transit: {
    color:'#2F6F7E',
    label:'Transit',
    desc:'Shared & affordable',
    bg:'#E8F1F3',
    co2PerKm:0.089,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="3" width="16" height="16" rx="2" ry="2"/>
        <path d="M6 6h12v4H6ZM6 14h2v2H6ZM16 14h2v2h-2ZM8 19v2M16 19v2"/>
      </svg>
    ),
    mapIcon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="16" rx="2" ry="2"/><path d="M6 6h12v4H6ZM6 14h2v2H6ZM16 14h2v2h-2ZM8 19v2M16 19v2"/></svg>`
  },
};

const PLANNING_MODES = ['walking', 'cycling', 'transit'];
const ROUTABLE_MODES = ['walking', 'cycling'];
const isValidMapCoordinate = (coordinate) =>
  Array.isArray(coordinate) && coordinate.length >= 2 &&
  Number.isFinite(coordinate[0]) && Number.isFinite(coordinate[1]) &&
  Math.abs(coordinate[0]) <= 180 && Math.abs(coordinate[1]) <= 90;
const getRouteCoordinates = (route) => {
  const geometry = route?.geometry?.type === 'Feature' ? route.geometry.geometry : route?.geometry;
  const coordinates = geometry?.type === 'LineString' ? geometry.coordinates : null;
  return Array.isArray(coordinates) && coordinates.length >= 2 && coordinates.every(isValidMapCoordinate)
    ? coordinates
    : null;
};

/* SVG direction arrows - no emoji, consistent cross-platform */
function DirectionArrow({ type, modifier, size = 22, color = 'currentColor' }) {
  const s = { width: size, height: size, display: 'block' };
  const p = { fill: 'none', stroke: color, strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round' };
  const key = modifier ? `${type}-${modifier}` : type;
  switch (key) {
    case 'turn-right':        return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M6 18V8h8m0 0-4-4m4 4-4 4"/></svg>;
    case 'turn-left':         return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M18 18V8h-8m0 0 4-4m-4 4 4 4"/></svg>;
    case 'turn-slight-right': return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M6 18V10l6-6m0 0v4m0-4h-4"/></svg>;
    case 'turn-slight-left':  return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M18 18V10l-6-6m0 0v4m0-4h4"/></svg>;
    case 'turn-sharp-right':  return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M5 18V7h9m0 0-3-3m3 3-3 3"/></svg>;
    case 'turn-sharp-left':   return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M19 18V7h-9m0 0 3-3m-3 3 3 3"/></svg>;
    case 'roundabout':
    case 'rotary':            return <svg style={s} viewBox="0 0 24 24"><circle {...p} cx="12" cy="12" r="5"/><path {...p} d="M12 4v3m7 5h-3"/></svg>;
    case 'merge':             return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M12 20V8m0 0L8 4m4 4 4-4M8 12l4-4 4 4"/></svg>;
    case 'fork-right':        return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M12 20v-8m0 0 5-5m-5 5V4"/></svg>;
    case 'fork-left':         return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M12 20v-8m0 0-5-5m5 5V4"/></svg>;
    case 'depart':            return <svg style={s} viewBox="0 0 24 24"><circle fill={color} cx="12" cy="12" r="4"/><path {...p} d="M12 2v4m0 12v4M2 12h4m12 0h4"/></svg>;
    case 'arrive':            return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M12 20V4m0 0-4 4m4-4 4 4"/><rect fill={color} x="8" y="18" width="8" height="2" rx="1"/></svg>;
    case 'bus':               return <svg style={s} viewBox="0 0 24 24"><rect {...p} x="4" y="3" width="16" height="15" rx="2"/><path {...p} d="M4 10h16M7 18v2M17 18v2M8 14h.01M16 14h.01"/></svg>;
    case 'walk':              return <svg style={s} viewBox="0 0 24 24"><circle {...p} cx="12" cy="4" r="1.6"/><path {...p} d="m14 11-1.5-2.5L9 10l-2 4M8 21l2.5-6 3 2.5L15 21M11.5 8.5 13 13l3 1.5"/></svg>;
    case 'straight':
    case 'continue':          return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M12 20V4m0 0-4 4m4-4 4 4"/></svg>;
    default:                  return <svg style={s} viewBox="0 0 24 24"><path {...p} d="M12 20V4m0 0-4 4m4-4 4 4"/></svg>;
  }
}

const KEYBOARD_SHORTCUTS = [
  { key:'Ctrl+Enter', desc:'Find routes' },
  { key:'Escape',     desc:'Clear / close' },
  { key:'Tab',        desc:'Cycle routes' },
  { key:'N',          desc:'Start navigation' },
  { key:'V',          desc:'Toggle voice' },
  { key:'T',          desc:'Toggle traffic' },
  { key:'S',          desc:'Toggle satellite' },
  { key:'?',          desc:'Show shortcuts' },
];

const RECENT_ROUTES_KEY = 'gr_recent_routes';

function easeInOutCubic(t) { return t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2; }
function lerp(a,b,t) { return a+(b-a)*t; }
const routeMeasureCache = new WeakMap();
function interpolateRoute(coords,t) {
  if (!coords?.length) return [0,0];
  if (t<=0) return coords[0];
  if (t>=1) return coords[coords.length-1];
  let measure=routeMeasureCache.get(coords);
  if (!measure) {
    const cumulative=[0];
    for(let i=1;i<coords.length;i++) cumulative.push(cumulative[i-1]+distanceMeters(coords[i-1],coords[i]));
    measure={cumulative,total:cumulative[cumulative.length-1]||0};
    routeMeasureCache.set(coords,measure);
  }
  const target=t*measure.total;
  let low=1,high=coords.length-1;
  while(low<high){const mid=(low+high)>>1;if(measure.cumulative[mid]<target)low=mid+1;else high=mid;}
  const i=Math.max(0,low-1), segment=measure.cumulative[i+1]-measure.cumulative[i];
  const r=segment>0?(target-measure.cumulative[i])/segment:0;
  return [lerp(coords[i][0],coords[i+1][0],r), lerp(coords[i][1],coords[i+1][1],r)];
}
function getBearing(a,b) {
  const toR=d=>d*Math.PI/180, toD=r=>r*180/Math.PI;
  const dL=toR(b[0]-a[0]), la=toR(a[1]), lb=toR(b[1]);
  return (toD(Math.atan2(Math.sin(dL)*Math.cos(lb), Math.cos(la)*Math.sin(lb)-Math.sin(la)*Math.cos(lb)*Math.cos(dL)))+360)%360;
}
const getOrthoDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3; // meters
  const phi1 = lat1 * Math.PI / 180;
  const phi2 = lat2 * Math.PI / 180;
  const dPhi = (lat2 - lat1) * Math.PI / 180;
  const dLambda = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
            Math.cos(phi1) * Math.cos(phi2) *
            Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // meters
};
function formatDist(m) { return m<1000?`${Math.round(m)} m`:`${(m/1000).toFixed(1)} km`; }
function formatDur(s)   { const m=Math.round(s/60); return m<60?`${m} min`:`${Math.floor(m/60)}h ${m%60}m`; }
function formatMinutes(value) {
  const total = Math.max(1, Math.round(Number(value) || 0));
  if (total < 60) return `${total} min`;
  const hrs = Math.floor(total / 60);
  const mins = total % 60;
  return mins ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}
function formatKm(value) {
  const km = Number(value) || 0;
  return km > 0 && km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}
function formatTime(date) { return date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}); }

/* ── Transit helpers ──────────────────────────────────────────
   Nearby stop names are informational only. Without a transit feed,
   never turn road geometry into invented bus service details. */
const BUS_STOP_CACHE = new Map();

function distanceMeters(a, b) {
  const R = 6371000;
  const dLat = (b[1] - a[1]) * Math.PI / 180;
  const dLon = (b[0] - a[0]) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos(a[1] * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

async function nearbyBusStops(point, token) {
  if (!token) return [];
  const key = `${point[0].toFixed(3)},${point[1].toFixed(3)}`;
  if (BUS_STOP_CACHE.has(key)) return BUS_STOP_CACHE.get(key);
  try {
    const queries = ['bus stop', 'bus stand', 'bus station'];
    const requests = queries.map((q) => {
      const url = `https://api.mapbox.com/search/searchbox/v1/forward?q=${encodeURIComponent(q)}`
        + `&proximity=${point[0]},${point[1]}&limit=6&language=en&access_token=${token}`;
      return fetch(url).then((r) => (r.ok ? r.json() : { features: [] })).catch(() => ({ features: [] }));
    });
    const payloads = await Promise.all(requests);
    const seen = new Set();
    const stops = [];
    payloads.forEach((payload) => {
      (payload.features || []).forEach((f) => {
        const name = f.properties?.name;
        const coords = f.geometry?.coordinates;
        if (!name || !coords || seen.has(`${name}|${coords[0].toFixed(4)}`)) return;
        /* Search Box happily returns railway stations, malls and hotels for
           "bus stop". Keep only POIs the index actually tags as bus stops,
           stands, stations or terminals, otherwise the "stop" becomes the
           user's own origin. */
        const categories = f.properties?.poi_category || [];
        const isBusStop = categories.some((c) => /bus/.test(String(c)))
          || /\b(bus (stop|stand|station)|bus terminal|isbt|depot)\b/i.test(name);
        if (!isBusStop) return;
        seen.add(`${name}|${coords[0].toFixed(4)}`);
        const d = distanceMeters(point, coords);
        if (d > 12000) return;
        stops.push({
          name,
          coordinates: coords,
          address: f.properties?.full_address || '',
          distance: d,
        });
      });
    });
    stops.sort((a, b) => a.distance - b.distance);
    const top = stops.slice(0, 6);
    BUS_STOP_CACHE.set(key, top);
    return top;
  } catch {
    BUS_STOP_CACHE.set(key, []);
    return [];
  }
}

async function buildTransitJourney(route, origin, destination, token) {
  const [originStops, destStops] = await Promise.all([
    nearbyBusStops(origin.coordinates, token),
    nearbyBusStops(destination.coordinates, token),
  ]);
  const board = originStops[0];
  const alight = destStops[0];

  /* Do not invent a stop when the geocoder cannot find one. A fake
     "Nearest city bus stop" 280 m away is worse than an honest gap. */
  if (!board || !alight) {
    return {
      available: false,
      board: board ? { name: board.name, coordinates: board.coordinates, distanceM: Math.round(board.distance) } : null,
      alight: alight ? { name: alight.name, coordinates: alight.coordinates, distanceM: Math.round(alight.distance) } : null,
      fare: null,
      note: !board && !alight
        ? 'No mapped bus stops were found within 12 km of either end of this trip. Stop-level guidance is unavailable.'
        : !board
          ? 'No mapped boarding stop was found within 12 km of the start. Stop-level guidance is unavailable.'
          : 'No mapped alighting stop was found within 12 km of the destination. Stop-level guidance is unavailable.',
    };
  }

  const stopGap = distanceMeters(board.coordinates, alight.coordinates);
  if (stopGap < 350) {
    return {
      available: false,
      board: { name: board.name, coordinates: board.coordinates, distanceM: Math.round(board.distance) },
      alight: { name: alight.name, coordinates: alight.coordinates, distanceM: Math.round(alight.distance) },
      fare: null,
      note: 'The nearest boarding and alighting points are the same stop, so a bus ride is not the right option for this distance.',
    };
  }

  return {
    // A pair of nearby stops does not prove a bus line connects them.
    // Without a local transit feed, never invent a service, departure time,
    // fare, stop count, or boarding instruction from the road-route geometry.
    available: false,
    board: {
      name: board.name,
      coordinates: board.coordinates,
      distanceM: Math.round(board.distance),
      address: board.address,
    },
    alight: {
      name: alight.name,
      coordinates: alight.coordinates,
      distanceM: Math.round(alight.distance),
      address: alight.address,
    },
    fare: null,
    note: 'GreenRoute has no live bus route or schedule feed for this area. These are nearby mapped stops only; the road-based journey estimate does not confirm that a bus connects them.',
  };
}

function makePinSVG(label, color) {
  const light = lightenColor(color);
  return `<svg width="36" height="48" viewBox="0 0 36 48" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="ps${label}" x="-40%" y="-10%" width="180%" height="160%">
        <feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="rgba(0,0,0,0.32)"/>
      </filter>
      <radialGradient id="pg${label}" cx="38%" cy="32%" r="62%">
        <stop offset="0%" stop-color="${light}"/>
        <stop offset="100%" stop-color="${color}"/>
      </radialGradient>
    </defs>
    <path d="M18 2C10.3 2 4 8.3 4 16c0 10.5 14 30 14 30S32 26.5 32 16C32 8.3 25.7 2 18 2z"
      fill="url(#pg${label})" filter="url(#ps${label})"/>
    <ellipse cx="13" cy="11" rx="4" ry="3" fill="rgba(255,255,255,0.38)" transform="rotate(-20,13,11)"/>
    <text x="18" y="20" text-anchor="middle" dominant-baseline="middle"
      font-family="-apple-system,sans-serif" font-size="13" font-weight="800" fill="#fff">${label}</text>
  </svg>`;
}

function lightenColor(hex) {
  const n=parseInt(hex.slice(1),16);
  const r=Math.min(255,((n>>16)&0xff)+55), g=Math.min(255,((n>>8)&0xff)+55), b=Math.min(255,(n&0xff)+55);
  return `rgb(${r},${g},${b})`;
}

/* ═══════════════════════════════════════════════════════════
   SUB-COMPONENTS
═══════════════════════════════════════════════════════════ */

/* Elevation Profile */
const ElevationProfile = ({ data, color='var(--primary, #4A7C59)' }) => {
  if (!data?.length) return null;
  const W=320, H=60, pad=4;
  const minEl=Math.min(...data), maxEl=Math.max(...data);
  const range=maxEl-minEl||1;
  const pts = data.map((el,i)=>{
    const x=pad+((W-2*pad)/(data.length-1))*i;
    const y=H-pad-((el-minEl)/range)*(H-2*pad);
    return `${x},${y}`;
  }).join(' ');
  const area = `M${pad},${H-pad} L${pts.split(' ').join(' L')} L${W-pad},${H-pad} Z`;
  const totalGain = data.reduce((acc,el,i)=>i>0&&el>data[i-1]?acc+(el-data[i-1]):acc,0);
  const totalLoss = data.reduce((acc,el,i)=>i>0&&el<data[i-1]?acc+(data[i-1]-el):acc,0);
  return (
    <div style={{padding:'12px 0 0',background:'transparent',borderTop:'1px solid var(--border-color)',marginTop:12}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:6}}>
        <span style={{fontSize:'0.68rem',fontWeight:600,color:'var(--text-muted)',letterSpacing:'0.01em'}}>Elevation</span>
        <div style={{display:'flex',gap:12}}>
          <span style={{fontSize:'0.66rem',color:'var(--text-secondary)',fontWeight:500}}>↑ {Math.round(totalGain)} m</span>
          <span style={{fontSize:'0.66rem',color:'var(--text-secondary)',fontWeight:500}}>↓ {Math.round(totalLoss)} m</span>
        </div>
      </div>
      <svg width="100%" height="48" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{display:'block'}}>
        <path d={area} fill="color-mix(in srgb, var(--primary, #4A7C59) 9%, transparent)"/>
        <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </div>
  );
};

/* AQI Banner */
const AQIBanner = ({ aqi }) => {
  if (!aqi) return null;
  const levels = [
    { max:50,  color:'#3E7A52', label:'Good',             msg:'Clean air - good conditions for walking or cycling.' },
    { max:100, color:'#7A8A2E', label:'Moderate',          msg:'Acceptable air quality for most outdoor activity.' },
    { max:150, color:'#B7791F', label:'Unhealthy for sensitive groups', msg:'Sensitive groups should limit prolonged outdoor exertion.' },
    { max:200, color:'#B91C1C', label:'Unhealthy',         msg:'Everyone may feel effects. Transit is the better choice today.' },
    { max:300, color:'#7A3B3B', label:'Very unhealthy',    msg:'Avoid outdoor exertion. Take transit or drive.' },
    { max:999, color:'#5C1F1F', label:'Hazardous',         msg:'Stay indoors where possible. Outdoor activity is unsafe.' },
  ];
  const level = levels.find(l=>aqi<=l.max)||levels[levels.length-1];
  return (
    <div style={{
      margin:'0 16px 18px',
      background:'var(--bg-card)',
      border:'1px solid var(--border-color)',
      borderLeft:`3px solid ${level.color}`,
      borderRadius:8, padding:'12px 14px',
      display:'flex', alignItems:'flex-start', gap:11,
    }}>
      <div style={{ width:28, height:28, borderRadius:6, background:'transparent', border:`1px solid ${level.color}`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, color:level.color }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2z"/>
          <path d="M12 8v4"/>
          <circle cx="12" cy="16" r="1" fill="currentColor"/>
        </svg>
      </div>
      <div style={{flex:1}}>
        <div style={{display:'flex',alignItems:'baseline',gap:7,marginBottom:2}}>
          <span style={{fontSize:'0.74rem',fontWeight:600,color:'var(--text-primary)'}}>Air quality</span>
          <span style={{fontSize:'0.62rem',color:'var(--text-muted)',fontVariantNumeric:'tabular-nums'}}>AQI {aqi} · {level.label}</span>
        </div>
        <div style={{fontSize:'0.72rem',lineHeight:1.5,color:'var(--text-secondary)'}}>{level.msg}</div>
      </div>
    </div>
  );
};

/* Nav Strip - Apple & Google Maps style floating bottom island */
const NavStrip = ({ route, progress, isNavigating, onStop, activeStep, onRecenter, voiceOn, onToggleVoice }) => {
  if (!isNavigating || !route) return null;
  const totalSec   = (route.duration || 0) * 60;
  const remaining  = Math.max(totalSec * (1 - progress), 0);
  const eta        = new Date(Date.now() + remaining * 1000);
  const distKm     = parseFloat(route.distance) || 0;
  const distLeft   = Math.max(distKm * (1 - progress), 0);
  const remMin     = Math.round(remaining / 60);

  const formattedEta = remMin < 60 
    ? `${remMin} min` 
    : `${Math.floor(remMin / 60)}h ${remMin % 60 < 10 ? '0' : ''}${remMin % 60}m`;

  const formattedDist = distLeft < 1 
    ? `${Math.round(distLeft * 1000)} m` 
    : `${distLeft.toFixed(1)} km`;

  return (
    <div style={{
      position: 'absolute',
      bottom: 18,
      left: '50%',
      transform: 'translateX(-50%)',
      width: 'calc(100% - 24px)',
      maxWidth: 580,
      zIndex: 200,
      animation: 'navStripIn 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
    }}>
      <style>{`
        @keyframes navStripIn {
          from { opacity: 0; transform: translateX(-50%) translateY(24px) scale(0.96); }
          to   { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
        }
        .nav-hud-card {
          background: rgba(20, 35, 27, 0.96);
          border: 1px solid rgba(164, 190, 171, 0.22);
          border-radius: 16px;
          padding: 12px 16px;
          box-shadow: 0 12px 36px rgba(10, 18, 13, 0.32);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          color: #FFFFFF;
          box-sizing: border-box;
          width: 100%;
        }
        .nav-hud-left {
          display: flex;
          flex-direction: column;
          min-width: 0;
          flex-shrink: 0;
        }
        .nav-hud-eta {
          font-size: 1.4rem;
          font-weight: 700;
          color: #FFFFFF;
          letter-spacing: -0.025em;
          font-family: 'Outfit', -apple-system, sans-serif;
          white-space: nowrap;
          line-height: 1.1;
        }
        .nav-hud-dist {
          font-size: 0.78rem;
          color: rgba(255, 255, 255, 0.7);
          font-weight: 600;
          white-space: nowrap;
          margin-top: 2px;
        }
        .nav-hud-center {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          background: transparent;
          border: 0;
          border-left: 1px solid #33473A;
          padding: 2px 16px;
          border-radius: 0;
          flex-shrink: 0;
        }
        .nav-hud-arr-lbl {
          font-size: 0.68rem;
          letter-spacing: 0.02em;
          color: rgba(255, 255, 255, 0.6);
          font-weight: 800;
          line-height: 1;
        }
        .nav-hud-arr-val {
          font-size: 0.9rem;
          font-weight: 800;
          color: #FFFFFF;
          white-space: nowrap;
          line-height: 1.2;
          margin-top: 1px;
        }
        .nav-hud-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .nav-btn-icon {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          background: transparent;
          border: 1px solid #34483B;
          color: #DCE6DF;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease;
          flex-shrink: 0;
        }
        .nav-btn-icon:hover {
          background: #22352A;
          border-color: #4A6153;
        }
        .nav-btn-end {
          height: 34px;
          padding: 0 15px;
          border-radius: 8px;
          background: #B91C1C;
          border: 1px solid #B91C1C;
          color: #FFFFFF;
          font-weight: 600;
          font-size: 0.8rem;
          display: flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          transition: background 0.15s ease;
          font-family: inherit;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .nav-btn-end:hover { background: #991B1B; }
        @media (max-width: 480px) {
          .nav-hud-card { padding: 9px 10px; gap: 7px; border-radius: 13px; }
          .nav-hud-eta { font-size: 1.2rem; }
          .nav-hud-dist { font-size: 0.7rem; }
          .nav-hud-center { padding: 2px 8px; }
          .nav-hud-arr-val { font-size: 0.82rem; }
          .nav-hud-actions { gap: 4px; }
          .nav-btn-icon { width: 32px; height: 32px; }
          .nav-btn-end { height: 32px; padding: 0 9px; }
        }
      `}</style>
      
      {/* Outer Shell (Double-Bezel) */}
      <div className="nav-hud-card">
        {/* Left: ETA and Time */}
        <div className="nav-hud-left">
          <span className="nav-hud-eta">{formattedEta}</span>
          <span className="nav-hud-dist">({formattedDist})</span>
        </div>

        {/* Center: Arrival Clock */}
        <div className="nav-hud-center">
          <span className="nav-hud-arr-lbl">Arrival</span>
          <span className="nav-hud-arr-val">{formatTime(eta)}</span>
        </div>

        {/* Right Actions */}
        <div className="nav-hud-actions">
          {/* Recenter Button */}
          <button
            onClick={onRecenter}
            title="Recenter map on your current location"
            aria-label="Recenter map on your current location"
            className="nav-btn-icon"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="3 11 22 2 13 21 11 13 3 11"/>
            </svg>
          </button>

          {/* Voice Mute/Unmute */}
          <button
            onClick={onToggleVoice}
            title={voiceOn ? "Mute Voice Guidance" : "Unmute Voice Guidance"}
            aria-label={voiceOn ? "Mute voice guidance" : "Turn on voice guidance"}
            aria-pressed={voiceOn}
            className="nav-btn-icon"
            style={{
              background: voiceOn ? 'rgba(74, 222, 128, 0.25)' : 'rgba(255, 255, 255, 0.1)',
              borderColor: voiceOn ? 'rgba(74, 222, 128, 0.5)' : 'rgba(255, 255, 255, 0.15)',
              color: voiceOn ? '#4ADE80' : 'rgba(255, 255, 255, 0.7)'
            }}
          >
            {voiceOn ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                <line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>
              </svg>
            )}
          </button>

          {/* End Trip Button */}
          <button
            onClick={onStop}
            title="End Navigation"
            aria-label="End navigation"
            className="nav-btn-end"
          >
            <span style={{ display: 'inline-block', width: 7, height: 7, background: '#FFFFFF', borderRadius: 2 }} />
            <span>End</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* Floating turn card - shown on map during navigation */
const NavTurnCard = ({ step, nextStep, stepIndex, isNavigating, progress, totalSteps, distanceToTurn, voiceOn, onToggleVoice }) => {
  if (!isNavigating || !step) return null;
  const stepNum = totalSteps > 0
    ? Math.min(totalSteps, Math.max(1, (Number(stepIndex) || 0) + 1))
    : 0;
  const metresToTurn = Number.isFinite(distanceToTurn)
    ? Math.max(0, distanceToTurn)
    : (step.distance || 0);
  return (
    <div style={{
      position: 'absolute',
      top: 14,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 190,
      width: 'calc(100% - 24px)',
      maxWidth: 520,
      animation: 'navCardIn 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
    }}>
      <style>{`
        @keyframes navCardIn {
          from { opacity: 0; transform: translateX(-50%) translateY(-16px) scale(0.96); }
          to   { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
        }
        .nav-turn-outer {
          background: var(--bg-card, #FFFFFF);
          border-radius: 14px;
          border: 1px solid var(--border-color, #EAE4DA);
          box-shadow: 0 8px 26px rgba(28, 40, 31, 0.12);
          padding: 13px 15px;
          color: var(--text-primary, #1C281F);
          display: flex;
          align-items: center;
          gap: 13px;
          box-sizing: border-box;
          width: 100%;
        }
        .nav-turn-ico-box {
          width: 46px;
          height: 46px;
          border-radius: 10px;
          flex-shrink: 0;
          background: var(--primary-soft, #E8EFE9);
          border: 1px solid color-mix(in srgb, var(--primary, #4A7C59) 24%, transparent);
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .nav-turn-info {
          flex: 1;
          min-width: 0;
        }
        .nav-turn-dist {
          font-size: 0.68rem;
          font-weight: 600;
          color: var(--primary, #4A7C59);
          letter-spacing: 0.02em;
          margin-bottom: 3px;
          line-height: 1;
        }
        .nav-turn-inst {
          font-size: 1rem;
          font-weight: 600;
          line-height: 1.3;
          color: var(--text-primary, #1C281F);
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .nav-turn-next {
          font-size: 0.74rem;
          color: var(--text-muted, #95A599);
          font-weight: 400;
          margin-top: 4px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .nav-turn-step-pill {
          flex-shrink: 0;
          align-self: flex-start;
          padding: 3px 8px;
          border: 1px solid var(--border-color, #EAE4DA);
          border-radius: 999px;
          background: var(--bg-primary, #FBF9F4);
          font-size: 0.66rem;
          font-weight: 600;
          color: var(--text-muted, #95A599);
          font-variant-numeric: tabular-nums;
        }
      `}</style>
      
      {/* Outer Shell */}
      <div className="nav-turn-outer" role="status" aria-live="polite">
        {/* Large Turn Arrow Box */}
        <div className="nav-turn-ico-box">
          <DirectionArrow type={step.type} modifier={step.modifier} size={26} color="var(--primary, #4A7C59)" />
        </div>

        {/* Step Maneuver Text */}
        <div className="nav-turn-info">
          {step.distance > 0 && (
            <div className="nav-turn-dist">
              {metresToTurn <= 18 ? 'Now' : `In ${formatDist(metresToTurn)}`}
            </div>
          )}
          <div className="nav-turn-inst">
            {step.instruction}
          </div>
          {nextStep && (
            <div className="nav-turn-next">
              Then: {nextStep.instruction}
            </div>
          )}
        </div>

        {/* Step Progress Pill */}
        <div className="nav-turn-step-pill">
          {stepNum}/{totalSteps}
        </div>
      </div>
    </div>
  );
};

/* Transit journey - boarding, walking access, fare and service detail.
   Replaces the car-style turn list when the selected route is transit. */
const WalkDirections = ({ walk, stopName }) => {
  const steps = walk?.steps || [];
  const named = steps.filter((s) => s.type !== 'arrive' && s.road && s.distance > 3);
  if (!named.length) {
    if (!(walk?.distanceM ?? walk?.distance)) return null;
    return (
      <p className="rp-walk-note">
        Follow the footpath shown on the map. This stretch has no named streets in the map data.
      </p>
    );
  }
  return (
    <ol className="rp-walk-list">
      {named.map((s, i) => (
        <li key={`${s.instruction}-${i}`}>
          <span>{s.instruction}</span>
          {s.distance > 3 && <em>{formatDist(s.distance)}</em>}
        </li>
      ))}
      <li>
        <span>Arrive at {stopName}</span>
      </li>
    </ol>
  );
};

const TransitJourney = ({ route, origin, destination }) => {
  const t = route?.transit;
  if (!t) {
    return (
      <div className="rp-transit-pending" role="status">
        <span className="rp-transit-pending-mark" aria-hidden="true" />
        Finding mapped stops and walking directions…
      </div>
    );
  }
  const destName = destination?.name?.split(',')[0] || 'your destination';
  const originName = origin?.name?.split(',')[0] || 'your start';

  if (t.available === false) {
    return (
      <div className="rp-transit">
        <div className="rp-transit-unavailable">
          <div className="rp-transit-unavailable-kicker">Journey estimate only</div>
          <h4>Stop-level guidance unavailable</h4>
          <p>{t.note}</p>
          {(t.board || t.alight) && (
            <div className="rp-transit-facts">
              {t.board && (
                <span>Nearest mapped stop to the start: <strong>{t.board.name}</strong>{t.board.distanceM ? ` · ${formatDist(t.board.distanceM)}` : ''}</span>
              )}
              {t.alight && (
                <span>Nearest mapped stop to the destination: <strong>{t.alight.name}</strong>{t.alight.distanceM ? ` · ${formatDist(t.alight.distanceM)}` : ''}</span>
              )}
            </div>
          )}
        </div>
        <p className="rp-transit-note">
          The travel time above is a road-based estimate, not a live bus schedule. Walk / Run will give you a fully routed alternative.
        </p>
      </div>
    );
  }

  return (
    <div className="rp-transit">
      <div className="rp-transit-summary">
        <div className="rp-transit-summary-cell">
          <span>Next departs</span>
          <strong>{t.departAt}</strong>
        </div>
        <div className="rp-transit-summary-cell">
          <span>Fare</span>
          <strong>₹{t.fare}</strong>
        </div>
        <div className="rp-transit-summary-cell">
          <span>Journey</span>
          <strong>{formatMinutes(route.duration)}</strong>
        </div>
      </div>

      <div className="rp-tlegs">
        <article className="rp-tleg">
          <div className="rp-tleg-rail" aria-hidden="true">
            <span className="rp-tleg-node">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="4" r="2"/><path d="m15 7-3 4-2-2-4 3"/><path d="m6 16 3-2 3 5 4-3"/>
              </svg>
            </span>
            <span className="rp-tleg-line" />
          </div>
          <div className="rp-tleg-body">
            <div className="rp-tleg-kicker">Walk to stop</div>
            <h4>{t.board.name}</h4>
            <div className="rp-tleg-meta">
              {formatDist(t.board.distanceM)} · {t.board.walkMin} min on foot
            </div>
            <p>
              Leave {originName} and walk to {t.board.name}.
            </p>
            <WalkDirections walk={t.board.walk} stopName={t.board.name}/>
          </div>
        </article>

        <article className="rp-tleg rp-tleg-ride">
          <div className="rp-tleg-rail" aria-hidden="true">
            <span className="rp-tleg-node bus">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4" y="3" width="16" height="16" rx="2"/><path d="M6 6h12v4H6ZM6 14h2v2H6ZM16 14h2v2h-2ZM8 19v2M16 19v2"/>
              </svg>
            </span>
            <span className="rp-tleg-line" />
          </div>
          <div className="rp-tleg-body">
            <div className="rp-tleg-kicker">Board {t.service.toLowerCase()}</div>
            <h4>{t.board.name} <span className="rp-tleg-arrow">→</span> {t.alight.name}</h4>
            <div className="rp-tleg-meta">
              {t.stops} stops · {t.rideMin} min ride · {t.headway}
            </div>
            <div className="rp-tleg-service">
              <div><span>Depart</span><strong>{t.departAt}</strong></div>
              <div><span>Fare</span><strong>₹{t.fare}</strong></div>
              <div><span>Wait</span><strong>{t.waitMin} min</strong></div>
            </div>
            <p className="rp-tleg-service-note">
              Board at {t.board.name}. Route number and live vehicle position are not published for this service.
            </p>
          </div>
        </article>

        <article className="rp-tleg">
          <div className="rp-tleg-rail" aria-hidden="true">
            <span className="rp-tleg-node end">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 21V4h13l-2.2 4H21l-2.5 5 2.5 5H4"/>
              </svg>
            </span>
          </div>
          <div className="rp-tleg-body">
            <div className="rp-tleg-kicker">Alight and walk</div>
            <h4>{destName}</h4>
            <div className="rp-tleg-meta">
              Get off at {t.alight.name} · {formatDist(t.alight.distanceM)} · {t.alight.walkMin} min on foot
            </div>
            <p>
              Walk from {t.alight.name} to {destName}.
            </p>
            <WalkDirections walk={t.alight.walk} stopName={destName}/>
          </div>
        </article>
      </div>

      <p className="rp-transit-note">{t.note}</p>
    </div>
  );
};

/* Weekly Eco Report */
const EcoReport = ({ history, goal, onClose }) => {
  const now = new Date();
  const monthAgo = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthly = history.filter(t=>new Date(t.date)>=monthAgo);

  const stats = (trips) => ({
    co2:  trips.reduce((a,t)=>a+(parseFloat(t.co2Saved)||0),0),
    km:   trips.reduce((a,t)=>a+(parseFloat(t.distance)||0),0),
    cal:  trips.reduce((a,t)=>a+(t.calories||0),0),
    trips:trips.length,
    byMode: Object.fromEntries(Object.keys(MODE_META).map(m=>[m,trips.filter(t=>t.mode===m).length])),
  });

  const ms=stats(monthly);
  const driveCo2 = ms.km * 0.21;
  const saved    = driveCo2 - ms.co2;
  const grade    = ms.co2<goal*0.3?'A+':ms.co2<goal*0.5?'A':ms.co2<goal*0.7?'B+':ms.co2<goal?'B':'C';
  const gradeColor = grade.startsWith('A')?'#10b981':grade.startsWith('B')?'#f59e0b':'#ef4444';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Eco Impact Summary"
      style={{
        position:'fixed',inset:0,
        background:'rgba(15,23,42,0.72)',
        display:'flex',alignItems:'center',justifyContent:'center',
        zIndex:9500,padding:20,
        animation:'fadeIn 0.2s ease',
      }}
    >
      <div style={{
        background:'var(--bg-secondary, #fff)',borderRadius:28,
        width:'100%',maxWidth:520,
        maxHeight:'88vh',overflowY:'auto',
        border:'1px solid var(--border-color)',
        boxShadow:'0 24px 60px rgba(0,0,0,0.25)',
        animation:'modalPop 0.28s cubic-bezier(0.16,1,0.3,1)',
      }}>
        {/* Header */}
        <div style={{
          background:'linear-gradient(135deg,#064e3b,#065f46)',
          borderRadius:'28px 28px 0 0',
          padding:'28px 28px 24px',
          position:'relative',overflow:'hidden',
        }}>
          <div style={{position:'absolute',inset:0,background:'radial-gradient(ellipse 60% 60% at 80% 20%,rgba(52,211,153,0.15),transparent)',pointerEvents:'none'}}/>
          <div style={{position:'relative',zIndex:1}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:16}}>
              <div>
                <div style={{fontSize:11,color:'rgba(167,243,208,0.7)',fontWeight:700,letterSpacing:'0.01em',marginBottom:4}}>Monthly Report</div>
                <div style={{fontSize:'1.6rem',fontWeight:800,color:'#fff',letterSpacing:'-0.03em'}}>Eco Impact Summary</div>
              </div>
              <div style={{textAlign:'center'}}>
                <div style={{fontSize:'3rem',fontWeight:900,color:gradeColor,lineHeight:1,fontFamily:'Outfit,sans-serif'}}>{grade}</div>
                <div style={{fontSize:11,color:'rgba(167,243,208,0.6)',fontWeight:600}}>Eco Grade</div>
              </div>
            </div>
            <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12}}>
              {[
                {val:`${ms.co2.toFixed(1)}kg`,lbl:'CO₂ Saved',col:'#4ade80'},
                {val:`${ms.km.toFixed(0)}km`, lbl:'Distance',  col:'#fff'},
                {val:ms.trips,                lbl:'Trips',     col:'#fff'},
              ].map((s,i)=>(
                <div key={i} style={{background:'rgba(255,255,255,0.08)',borderRadius:14,padding:'12px 10px',textAlign:'center',border:'1px solid rgba(255,255,255,0.1)'}}>
                  <div style={{fontSize:'1.4rem',fontWeight:800,color:s.col,letterSpacing:'-0.03em',lineHeight:1}}>{s.val}</div>
                  <div style={{fontSize:11,color:'rgba(167,243,208,0.65)',marginTop:3,letterSpacing:'0.01em'}}>{s.lbl}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Body */}
        <div style={{padding:'24px 28px'}}>

          {/* vs Driving */}
          <div style={{background:'var(--green-50)',border:'1px solid var(--border-color)',borderRadius:16,padding:'16px 18px',marginBottom:20}}>
            <div style={{fontSize:13,fontWeight:700,color:'var(--primary)',marginBottom:8}}>vs. If You'd Driven Everything</div>
            <div style={{display:'flex',alignItems:'center',gap:12}}>
              <div style={{flex:1}}>
                <div style={{display:'flex',justifyContent:'space-between',fontSize:12,color:'var(--text-secondary)',marginBottom:4}}>
                  <span>Your emissions</span><span style={{fontWeight:700,color:'#10b981'}}>{ms.co2.toFixed(1)} kg</span>
                </div>
                <div style={{height:8,background:'var(--bg-primary)',borderRadius:4,overflow:'hidden'}}>
                  <div style={{height:'100%',width:`${Math.min((ms.co2/Math.max(driveCo2,0.1))*100,100)}%`,background:'#10b981',borderRadius:4}}/>
                </div>
                <div style={{display:'flex',justifyContent:'space-between',fontSize:12,color:'var(--text-secondary)',marginTop:6}}>
                  <span>If driven</span><span style={{fontWeight:700,color:'#ef4444'}}>{driveCo2.toFixed(1)} kg</span>
                </div>
                <div style={{height:8,background:'var(--bg-primary)',borderRadius:4,overflow:'hidden',marginTop:4}}>
                  <div style={{height:'100%',width:'100%',background:'#ef4444',borderRadius:4}}/>
                </div>
              </div>
              <div style={{textAlign:'center',flexShrink:0}}>
                <div style={{fontSize:'1.8rem',fontWeight:800,color:'#10b981',letterSpacing:'-0.04em'}}>{saved.toFixed(1)}</div>
                <div style={{fontSize:11,color:'#65a07c',fontWeight:600}}>kg saved</div>
              </div>
            </div>
          </div>

          {/* Mode breakdown */}
          <div style={{marginBottom:20}}>
            <div style={{fontSize:13,fontWeight:700,color:'var(--text-primary)',marginBottom:12}}>Mode Breakdown</div>
            {Object.entries(MODE_META).map(([mode,m])=>{
              const count = ms.byMode[mode]||0;
              if (!count) return null;
              return (
                <div key={mode} style={{display:'flex',alignItems:'center',gap:10,marginBottom:8}}>
                  <div style={{width:10,height:10,borderRadius:3,background:m.color,flexShrink:0}}/>
                  <span style={{fontSize:13,color:'var(--text-secondary)',flex:1,fontWeight:500}}>{m.label}</span>
                  <div style={{width:100,height:6,background:'var(--bg-primary)',borderRadius:3,overflow:'hidden'}}>
                    <div style={{height:'100%',width:`${(count/ms.trips)*100}%`,background:m.color,borderRadius:3}}/>
                  </div>
                  <span style={{fontSize:12,color:m.color,fontWeight:700,minWidth:24,textAlign:'right'}}>{count}</span>
                </div>
              );
            })}
          </div>

          {/* Fun stats */}
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:20}}>
            {[
              { label:'tree absorption days', val:`${(ms.co2/21.7*365).toFixed(0)} days` },
              { label:'calories burned',       val:ms.cal.toLocaleString()               },
              { label:'phone charges avoided', val:`${Math.round(ms.co2/0.008)}`         },
              { label:`of ${goal}kg goal`,     val:`${Math.min(Math.round((ms.co2/goal)*100),100)}%` },
            ].map((s,i)=>(
              <div key={i} style={{background:'var(--bg-primary)',border:'1px solid var(--border-color)',borderRadius:14,padding:'14px 14px',textAlign:'center'}}>
                <div style={{fontSize:'1.1rem',fontWeight:800,color:'var(--text-primary)',letterSpacing:'-0.02em'}}>{s.val}</div>
                <div style={{fontSize:11,color:'var(--text-secondary)',marginTop:4}}>{s.label}</div>
              </div>
            ))}
          </div>

          <button onClick={onClose} style={{
            width:'100%',height:48,borderRadius:14,border:'none',
            background:'linear-gradient(135deg,#10b981,#059669)',
            color:'#fff',fontSize:15,fontWeight:700,cursor:'pointer',
            boxShadow:'0 4px 14px rgba(16,185,129,0.32)',
            fontFamily:'inherit',
          }}>Close Report</button>
        </div>
      </div>
    </div>
  );
};

/* Keyboard shortcuts modal */
const ShortcutsModal = ({ onClose }) => (
  <div
    role="dialog"
    aria-modal="true"
    aria-label="Keyboard Shortcuts"
    style={{
      position:'fixed',inset:0,background:'rgba(15,23,42,0.66)',
      display:'flex',alignItems:'center',
      justifyContent:'center',zIndex:9600,padding:20,
      animation:'fadeIn 0.2s ease',
    }}
  >
    <div style={{
      background:'var(--bg-secondary, #fff)',borderRadius:24,padding:28,
      width:'100%',maxWidth:380,
      border:'1px solid var(--border-color)',
      boxShadow:'0 20px 60px rgba(0,0,0,0.2)',
      animation:'modalPop 0.25s ease',
    }}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:20}}>
        <div style={{display:'flex',alignItems:'center',gap:10}}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-primary, #0f172a)" strokeWidth="2" strokeLinecap="round"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/></svg>
          <h3 style={{fontSize:'1.1rem',fontWeight:800,color:'var(--text-primary, #0f172a)',margin:0}}>Keyboard Shortcuts</h3>
        </div>
        <button onClick={onClose} aria-label="Close shortcuts" style={{width:32,height:32,borderRadius:'50%',border:'1px solid var(--border-color)',background:'var(--bg-primary, #f1f5f9)',color:'var(--text-secondary, #64748b)',cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div style={{display:'flex',flexDirection:'column',gap:8}}>
        {KEYBOARD_SHORTCUTS.map((s,i)=>(
          <div key={i} style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'8px 12px',background:'var(--bg-primary, #f8fafc)',borderRadius:10}}>
            <span style={{fontSize:13,color:'var(--text-secondary, #475569)'}}>{s.desc}</span>
            <kbd style={{
              background:'var(--bg-secondary, #e2e8f0)',color:'var(--text-primary, #334155)',
              padding:'3px 9px',borderRadius:7,
              fontSize:12,fontWeight:700,
              border:'1px solid var(--border-color, #cbd5e1)',
              fontFamily:'monospace',
            }}>{s.key}</kbd>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/* Recent Routes */
const RecentRoutes = ({ onSelect }) => {
  const [recent] = useState(()=>{
    try { return JSON.parse(localStorage.getItem(RECENT_ROUTES_KEY)||'[]'); } catch { return []; }
  });
  if (!recent.length) {
    return (
      <div style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <div style={{ width: 38, height: 38, borderRadius: 12, background: 'var(--bg-input, rgba(148, 163, 184, 0.12))', color: 'var(--text-muted, #94a3b8)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 8px' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>No recent journeys</div>
        <div style={{ fontSize: 11.5, color: 'var(--text-muted, #94a3b8)', marginTop: 4 }}>
          Planned routes will automatically appear here for quick access.
        </div>
      </div>
    );
  }
  return (
    <div style={{padding:'8px 14px 0',flexShrink:0}}>
      <div style={{fontSize:11.5,fontWeight:700,color:'var(--text-muted, #94a3b8)',letterSpacing:'0.01em',marginBottom:6}}>
        Recent Journeys
      </div>
      <div style={{display:'flex',flexDirection:'column',gap:4}}>
        {recent.slice(0, 8).map((r,i)=>(
          <button key={i} onClick={()=>onSelect(r)} style={{
            display:'flex',alignItems:'center',gap:8,padding:'8px 10px',
            background:'var(--bg-primary, #f8fafc)',border:'1px solid var(--border-color, #e2e8f0)',borderRadius:11,
            cursor:'pointer',fontFamily:'inherit',textAlign:'left',
            transition:'border-color 0.15s ease',
          }}
          onMouseEnter={e=>e.currentTarget.style.borderColor='var(--primary, #4A7C59)'}
          onMouseLeave={e=>e.currentTarget.style.borderColor='var(--border-color, #e2e8f0)'}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 6, background: 'rgba(16,185,129,0.1)', color: 'var(--primary, #10b981)', flexShrink: 0 }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                <line x1="9" y1="3" x2="9" y2="18" />
                <line x1="15" y1="6" x2="15" y2="21" />
              </svg>
            </span>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:12.5,fontWeight:600,color:'var(--text-primary, #0f172a)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                {r.originName?.split(',')[0]} → {r.destName?.split(',')[0]}
              </div>
              <div style={{fontSize:11,color:'var(--text-muted, #94a3b8)',marginTop:1}}>{r.mode} · {r.date}</div>
            </div>
            <span style={{fontSize:11,color:'#10b981',fontWeight:700,flexShrink:0}}>↗</span>
          </button>
        ))}
      </div>
    </div>
  );
};

/* Departure Time Picker */
const DepartureTime = ({ value, onChange }) => (
  <div style={{padding:'8px 14px 0',flexShrink:0}}>
    <div style={{display:'flex',alignItems:'center',gap:8,padding:'8px 12px',background:'var(--bg-primary, #f8fafc)',border:'1px solid var(--border-color, #e2e8f0)',borderRadius:12}}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{color:'var(--text-muted, #94a3b8)',flexShrink:0}}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
      <span style={{fontSize:12,fontWeight:600,color:'var(--text-secondary, #475569)',whiteSpace:'nowrap'}}>Leave at</span>
      <input
        type="time"
        value={value}
        onChange={e=>onChange(e.target.value)}
        style={{flex:1,border:'none',background:'transparent',fontSize:13,fontWeight:700,color:'var(--text-primary, #0f172a)',outline:'none',cursor:'pointer'}}
      />
      {value && (
        <button onClick={()=>onChange('')} aria-label="Clear departure time" style={{border:'none',background:'none',color:'var(--text-muted, #94a3b8)',cursor:'pointer',display:'flex',alignItems:'center',padding:0}}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      )}
    </div>
  </div>
);

/* ═══════════════════════════════════════════════════════════
   MAIN COMPONENT
═══════════════════════════════════════════════════════════ */
const RoutePlanner = ({ user }) => {
  /* ── Toast/confirm provider (replaces browser alert()) ── */
  const { toast } = useUI();
  /* ── Refs ── */
  const mapContainer   = useRef(null);
  const map            = useRef(null);
  const originMarker   = useRef(null);
  const destMarker     = useRef(null);
  const travMarker     = useRef(null);
  const animFrame      = useRef(null);
  const animStart      = useRef(null);
  const isStyleLoading = useRef(false);
  const styleLoadSeq    = useRef(0);
  const speechRef      = useRef(null);
  const navStartTime   = useRef(null);
  const lastSpokenStep = useRef(-1);

  /* ── State ── */
  const [origin,        setOrigin]        = useState(null);
  const [destination,   setDestination]   = useState(null);

  /* Same-place check for origin/destination. Uses a small (~25 m) radius so
     two search results for the same spot with slightly different coordinates
     are still rejected instead of planning a zero-length route. */
  const isSameLocation = (a, b) => {
    const ca = a?.coordinates;
    const cb = b?.coordinates;
    if (!Array.isArray(ca) || !Array.isArray(cb)) return false;
    if (ca.length !== 2 || cb.length !== 2) return false;
    if (!ca.every(Number.isFinite) || !cb.every(Number.isFinite)) return false;
    const R = 6371000;
    const toRad = (d) => d * Math.PI / 180;
    const dLat = toRad(cb[1] - ca[1]);
    const dLng = toRad(cb[0] - ca[0]);
    const s = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(ca[1])) * Math.cos(toRad(cb[1])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s))) <= 25;
  };
  const [routes,        setRoutes]        = useState([]);
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [loading,       setLoading]       = useState(false);
  const [weather,       setWeather]       = useState(null);
  const [aqi,           setAqi]           = useState(null);
  const [carbon,        setCarbon]        = useState({ today:0,month:0,goal:60,pct:0 });
  const [history,       setHistory]       = useState([]);
  const [modes,         setModes]         = useState(ROUTABLE_MODES);
  const [activeModeView, setActiveModeView] = useState('walking');
  const [showModal,     setShowModal]     = useState(false);
  const [panel,         setPanel]         = useState('search');
  const [activeStep,    setActiveStep]    = useState(null);
  const [isNavigating,  setIsNavigating]  = useState(false);
  const [saveMsg,       setSaveMsg]       = useState('');
  const [routeError,    setRouteError]    = useState('');
  const [routeNotice,   setRouteNotice]   = useState('');
  const [originPrompt,  setOriginPrompt]  = useState(false);
  const [mapStyle,      setMapStyle]      = useState(() => readMapStyle() === 'dark' ? 'dark-v11' : 'streets-v12');
  const [traffic,       setTraffic]       = useState(false);
  const [voiceOn,       setVoiceOn]       = useState(false);
  const [animProgress,  setAnimProgress]  = useState(0);
  const isPlaying = true; // travel animation always runs while a route is active
  const animSpeed = 1;
  const [elevData,      setElevData]      = useState([]);
  const [showReport,    setShowReport]    = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [noMapToken, setNoMapToken] = useState(false);
  const [departureTime, setDepartureTime] = useState('');
  const [nightMode,     setNightMode]     = useState(() => readMapStyle() === 'dark');
  const [mapSelectDestMode, setMapSelectDestMode] = useState(false);
  const [searchCollapsed, setSearchCollapsed] = useState(false);
  const [sidebarTab, setSidebarTab] = useState('search');

  /* ── Sidebar resizer state ── */
  const [sidebarWidth, setSidebarWidth] = useState(440);
  const isResizing = useRef(false);

  /* ── GPS and Real Movement Verification state ── */
  const [useGPS, setUseGPS] = useState(true);
  const [distToDest, setDistToDest] = useState(null);
  const [showArrivalModal, setShowArrivalModal] = useState(false);
  const [completedTrip, setCompletedTrip] = useState(null);
  const [is3D, setIs3D] = useState(false);
  const is3DRef = useRef(false);
  useEffect(() => { is3DRef.current = is3D; }, [is3D]);
  const [showMapLayers, setShowMapLayers] = useState(false);
  const userLiveLocation = useRef(null);
  const watchIdRef = useRef(null);
  const physicalTraveledKmRef = useRef(0);
  const lastGPSCoordRef = useRef(null);
  const physicalTravelAnchorRef = useRef(null);
  const physicalTravelAnchorAccuracyRef = useRef(0);
  const arrivalRejectedRef = useRef(false);
  const isTripVerifiedRef = useRef(false);
  /* Compass / follow-mode state - for the persistent recenter-and-orient button */
  const [userHeading, setUserHeading] = useState(null);
  const [followingUser, setFollowingUser] = useState(false);
  /* ── Mobile bottom-sheet snap state ──
     Replaces the old top-sheet layout on phones. Three snap points:
       'peek' (~120px): just search box + active route summary
       'half' (~50vh):  route cards / search results
       'full' (~90vh):  directions step list
     During active navigation, sheet auto-snaps to peek. */
  const [sheetSnap, setSheetSnap] = useState('half');
  const sheetRef = useRef(null);
  const dragStartY = useRef(null);
  const dragStartSnap = useRef(null);

  const activeStepRef = useRef(activeStep);
  useEffect(() => { activeStepRef.current = activeStep; }, [activeStep]);
  const selectedRouteRef = useRef(selectedRoute);
  useEffect(() => { selectedRouteRef.current = selectedRoute; }, [selectedRoute]);
  const selectRouteRef = useRef(null);
  const toggleTrafficRef = useRef(null);
  const toggleStyleRef = useRef(null);
  const voiceOnRef = useRef(voiceOn);
  useEffect(() => { voiceOnRef.current = voiceOn; }, [voiceOn]);
  const originRef = useRef(origin);
  useEffect(() => { originRef.current = origin; }, [origin]);
  const destinationRef = useRef(destination);
  useEffect(() => { destinationRef.current = destination; }, [destination]);
  const departureTimeRef = useRef(departureTime);
  useEffect(() => { departureTimeRef.current = departureTime; }, [departureTime]);
  const lastRecalculateTime = useRef(0);

  const handleLocateMe = useCallback(() => {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported by your browser.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const coords = [longitude, latitude];
        userLiveLocation.current = coords;
        if (map.current) {
          map.current.flyTo({
            center: coords,
            zoom: 16.5,
            pitch: is3D ? 55 : 0,
            speed: 1.4,
            curve: 1.2
          });
        }
      },
      (err) => {
        console.warn('Geolocation error:', err);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, [is3D, toast]);

  /* ── 3D buildings ──
     Pitch alone is not 3D. Extruded Mapbox building footprints make the
     control do what its label promises. The layer is inserted beneath the
     first symbol layer so labels remain legible. */
  const add3DBuildings = useCallback((forceNight = nightMode) => {
    const m = map.current;
    if (!m || m.getLayer('gr-3d-buildings')) return;
    /* Do not gate this on isStyleLoaded(): Mapbox GL can report false while
       the style is already parsed and the composite source is usable, which
       left the toggle pitching the camera with no extrusions on top. */
    const style = m.getStyle();
    if (!style || !m.getSource('composite')) {
      m.once('styledata', () => add3DBuildings(forceNight));
      return;
    }
    const firstSymbol = style.layers?.find((layer) => layer.type === 'symbol');
    try {
      if (!m.getSource('rp-terrain')) {
        m.addSource('rp-terrain', {
          type: 'raster-dem',
          url: 'mapbox://mapbox.mapbox-terrain-dem-v1',
          tileSize: 512,
          maxzoom: 14,
        });
      }
      m.setTerrain({ source: 'rp-terrain', exaggeration: 1.12 });
    } catch (err) {
      console.warn('3D terrain unavailable for this style:', err?.message);
    }
    try {
      /* Streets v12 exposes `render_height` on most footprints and `height`
         on older tiles. Falling back through both (instead of a flat 10 m)
         keeps towers tall and low sheds low. The height-driven colour ramp
         gives every building a readable roofline; the vertical gradient
         shades the walls so they are no longer flat blocks. */
      const heightValue = ['coalesce', ['get', 'render_height'], ['get', 'height']];
      const heightMeters = [
        'case',
        ['==', ['typeof', heightValue], 'number'],
        heightValue,
        ['==', ['typeof', heightValue], 'string'],
        ['to-number', heightValue, 8],
        8,
      ];
      const baseValue = ['coalesce', ['get', 'render_min_height'], ['get', 'min_height']];
      const baseMeters = [
        'case',
        ['==', ['typeof', baseValue], 'number'],
        baseValue,
        ['==', ['typeof', baseValue], 'string'],
        ['to-number', baseValue, 0],
        0,
      ];
      m.addLayer({
        id: 'gr-3d-buildings',
        type: 'fill-extrusion',
        source: 'composite',
        'source-layer': 'building',
        minzoom: 13.5,
        /* Skip building-part polygons: they stack on top of the base
           footprint and cause z-fighting. Underground footprints are
           also excluded. */
        filter: ['all',
          ['==', ['geometry-type'], 'Polygon'],
          ['!=', ['get', 'type'], 'building:part'],
          ['!=', ['to-string', ['get', 'underground']], 'true'],
        ],
        paint: {
          'fill-extrusion-color': [
            'interpolate', ['linear'], heightMeters,
            0, forceNight ? '#202C26' : '#E4DAC7',
            10, forceNight ? '#2A3830' : '#D8CCB4',
            25, forceNight ? '#35453A' : '#C9B99B',
            55, forceNight ? '#415446' : '#B39D78',
            100, forceNight ? '#4E6252' : '#9A805C',
            180, forceNight ? '#5C7261' : '#82694A',
          ],
          'fill-extrusion-height': [
            'interpolate', ['linear'], ['zoom'],
            13.5, 0,
            14.2, heightMeters,
          ],
          'fill-extrusion-base': [
            'interpolate', ['linear'], ['zoom'],
            13.5, 0,
            14.2, baseMeters,
          ],
          'fill-extrusion-opacity': 1,
          'fill-extrusion-vertical-gradient': true,
        },
      }, firstSymbol?.id);

      /* A hairline footprint at street zoom makes individual buildings
         legible instead of a merged extrusion mass. */
      m.addLayer({
        id: 'gr-3d-building-edges',
        type: 'line',
        source: 'composite',
        'source-layer': 'building',
        minzoom: 15,
        filter: ['all',
          ['==', ['geometry-type'], 'Polygon'],
          ['!=', ['get', 'type'], 'building:part'],
          ['!=', ['to-string', ['get', 'underground']], 'true'],
        ],
        paint: {
          'line-color': forceNight ? '#6B8172' : '#8B7655',
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0, 16, 0.32],
          'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.3, 18, 1.1],
        },
      }, firstSymbol?.id);
    } catch (err) {
      console.warn('3D buildings unavailable for this style:', err?.message);
      try {
        if (m.getLayer('gr-3d-buildings')) m.removeLayer('gr-3d-buildings');
        if (m.getLayer('gr-3d-building-edges')) m.removeLayer('gr-3d-building-edges');
      } catch { /* style may be reloading */ }
    }
  }, [nightMode]);

  const remove3DBuildings = useCallback(() => {
    const m = map.current;
    if (!m) return;
    try { m.setTerrain(null); } catch { /* style may be reloading */ }
    try {
      if (m.getLayer('gr-3d-buildings')) m.removeLayer('gr-3d-buildings');
    } catch { /* style may be reloading */ }
  }, []);

  const toggle3D = useCallback(() => {
    if (!map.current) return;
    const next = !is3D;
    is3DRef.current = next;
    setIs3D(next);
    if (next) {
      add3DBuildings();
      map.current.easeTo({
        pitch: 60,
        zoom: Math.max(map.current.getZoom(), 14.5),
        duration: 900,
        easing: easeInOutCubic,
      });
    } else {
      remove3DBuildings();
      map.current.easeTo({ pitch: 0, duration: 700, easing: easeInOutCubic });
    }
  }, [is3D, add3DBuildings, remove3DBuildings]);

  /* ── Compass / Recenter button handler ──
     Google Maps' most-tapped button. Tapping toggles between:
     1. "Follow me" mode - map centers on user + rotates to their heading (3D pitch)
     2. North-up mode - map resets bearing to 0, stops following
     We also listen for manual map drag to auto-disable follow mode. */
  const handleCompassClick = useCallback(() => {
    if (!map.current) return;
    if (followingUser) {
      // Switch to north-up, stop following
      setFollowingUser(false);
      map.current.easeTo({ bearing: 0, pitch: is3D ? 55 : 0, duration: 600 });
    } else {
      // Enable follow mode - recenter + orient to heading if available
      setFollowingUser(true);
      if (userLiveLocation.current) {
        map.current.easeTo({
          center: userLiveLocation.current,
          bearing: userHeading || 0,
          pitch: 55,
          zoom: Math.max(map.current.getZoom(), 16),
          duration: 800,
        });
      } else {
        // No location yet - trigger a locate
        handleLocateMe();
      }
    }
  }, [followingUser, userHeading, handleLocateMe, is3D]);

  // Listen for manual map drag → disable follow mode (Google Maps behavior)
  useEffect(() => {
    if (!map.current) return;
    const onDragStart = () => { if (followingUser) setFollowingUser(false); };
    map.current.on('dragstart', onDragStart);
    return () => { map.current?.off('dragstart', onDragStart); };
  }, [followingUser]);

  /* ── Mobile bottom-sheet touch handlers ──
     On touch start: record Y + current snap.
     On touch move: live-translate the sheet (no state change, just transform).
     On touch end: compute the nearest snap point based on drag distance + direction.
     Tap (no drag) on the handle = cycle to the next snap point. */
  const onSheetTouchStart = useCallback((e) => {
    if (e.touches.length !== 1) return;
    dragStartY.current = e.touches[0].clientY;
    dragStartSnap.current = sheetSnap;
  }, [sheetSnap]);

  const onSheetTouchMove = useCallback((e) => {
    if (dragStartY.current == null || !sheetRef.current) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    // Translate live - drag DOWN = positive dy = sheet goes down
    sheetRef.current.style.transform = `translateY(${Math.max(0, dy)}px)`;
    sheetRef.current.style.transition = 'none';
  }, []);

  const onSheetTouchEnd = useCallback((e) => {
    if (dragStartY.current == null || !sheetRef.current) return;
    const endY = e.changedTouches[0].clientY;
    const dy = endY - dragStartY.current;
    const wasTap = Math.abs(dy) < 5;
    sheetRef.current.style.transform = '';
    sheetRef.current.style.transition = '';

    const order = ['peek', 'half', 'full'];
    const curIdx = order.indexOf(dragStartSnap.current);

    if (wasTap) {
      // Tap on handle = cycle to next snap
      setSheetSnap(order[(curIdx + 1) % order.length]);
    } else if (dy < -60) {
      // Dragged up → snap to higher (toward full)
      setSheetSnap(order[Math.min(curIdx + 1, order.length - 1)]);
    } else if (dy > 60) {
      // Dragged down → snap to lower (toward peek)
      setSheetSnap(order[Math.max(curIdx - 1, 0)]);
    }
    // else: small drag → stay at current snap (snap back via CSS transition)

    dragStartY.current = null;
    dragStartSnap.current = null;
  }, []);

  // During active navigation, auto-collapse to peek so the map gets more room
  useEffect(() => {
    if (isNavigating) setSheetSnap('peek');
  }, [isNavigating]);


  const recenterCamera = useCallback(() => {
    if (!map.current) return;
    const latestLocation = lastGPSCoordRef.current || userLiveLocation.current;
    if (latestLocation) {
      map.current.easeTo({
        center: latestLocation,
        zoom: Math.max(map.current.getZoom(), 16),
        bearing: userHeading ?? map.current.getBearing(),
        pitch: is3D || isNavigating ? 55 : 0,
        duration: 850,
        easing: easeInOutCubic,
      });
    } else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = [pos.coords.longitude, pos.coords.latitude];
          userLiveLocation.current = coords;
          lastGPSCoordRef.current = coords;
          map.current.easeTo({
            center: coords,
            zoom: Math.max(map.current.getZoom(), 16),
            bearing: userHeading ?? map.current.getBearing(),
            pitch: is3D || isNavigating ? 55 : 0,
            duration: 850,
            easing: easeInOutCubic,
          });
        },
        null,
        { enableHighAccuracy: true }
      );
    }
  }, [userHeading,is3D,isNavigating]);

  const handleZoomIn = () => {
    if (map.current) map.current.zoomIn({ duration: 250 });
  };
  const handleZoomOut = () => {
    if (map.current) map.current.zoomOut({ duration: 250 });
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (map.current) {
      setTimeout(() => {
        try { map.current.resize(); } catch {}
      }, 150);
    }
  }, [isNavigating]);

  useEffect(() => {
    const handleResize = () => {
      if (map.current) {
        try { map.current.resize(); } catch {}
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const fetchCarbon = async()=>{
    try{
      const[h,p]=await Promise.all([axios.get('/api/history'),axios.get('/api/preferences')]);
      const goal=p.data?.monthlyGoal||60, now=new Date(), som=new Date(now.getFullYear(),now.getMonth(),1);
      let today=0,month=0;
      (h.data || []).forEach(t=>{const d=new Date(t.date),c=parseFloat(t.co2Saved)||0;if(d.toDateString()===now.toDateString())today+=c;if(d>=som)month+=c;});
      setCarbon({today,month,goal,pct:Math.min((month/goal)*100,100)});

      // Synchronize transport modes from user saved preferences
      if (p.data && Array.isArray(p.data.transportModes) && p.data.transportModes.length > 0) {
        const mappedModes = [];
        p.data.transportModes.forEach(tm => {
          const lower = (tm || '').toLowerCase();
          if (lower.includes('walk') && !mappedModes.includes('walking')) mappedModes.push('walking');
          if (lower.includes('cycl') && !mappedModes.includes('cycling')) mappedModes.push('cycling');
          if (lower.includes('mixed')) {
            if (!mappedModes.includes('walking')) mappedModes.push('walking');
            if (!mappedModes.includes('cycling')) mappedModes.push('cycling');
          }
        });
        if (mappedModes.length > 0) {
          setModes(mappedModes);
        }
      }
    }catch(err){
      console.warn("Preferences/carbon sync warning:", err);
    }
  };
  const fetchHistory = async()=>{
    try{const r=await axios.get('/api/history');setHistory(r.data||[]);}catch{}
  };

  const startResizing = useCallback((e) => {
    isResizing.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  const stopResizing = useCallback(() => {
    isResizing.current = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  const resize = useCallback((e) => {
    if (!isResizing.current) return;
    let newWidth = e.clientX;
    if (newWidth < 340) newWidth = 340;
    if (newWidth > 700) newWidth = 700;
    setSidebarWidth(newWidth);
    if (map.current) map.current.resize();
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', resize);
    window.addEventListener('mouseup', stopResizing);
    return () => {
      window.removeEventListener('mousemove', resize);
      window.removeEventListener('mouseup', stopResizing);
    };
  }, [resize, stopResizing]);

  /* ── Auto night mode ── */
  useEffect(() => {
    const h = new Date().getHours();
    const isNight = h>=20||h<6;
    setNightMode(isNight);
  }, []);

  /* ── Keyboard shortcuts ── */
  useEffect(() => {
    const handler = (e) => {
      if (e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA') return;
      if (e.key==='?') { setShowShortcuts(v=>!v); return; }
      if (e.key==='Escape') {
        /* Close the topmost layer first; only clear the whole plan when
           nothing is open, so Escape never discards a route behind a modal. */
        if (showShortcuts) { setShowShortcuts(false); return; }
        if (showReport) { setShowReport(false); return; }
        if (showModal) { setShowModal(false); return; }
        if (showMapLayers) { setShowMapLayers(false); return; }
        if (mapSelectDestMode) { setMapSelectDestMode(false); return; }
        if (isNavigating) { stopNav(); return; }
        clearAll(); return;
      }
      if (e.key==='v'||e.key==='V') { setVoiceOn(v=>!v); return; }
      if (e.key==='t'||e.key==='T') { toggleTrafficRef.current?.(); return; }
      if (e.key==='s'||e.key==='S') { toggleStyleRef.current?.(); return; }
      if (e.key==='n'||e.key==='N') { if (selectedRoute) startNav(selectedRoute); return; }
      if ((e.ctrlKey||e.metaKey)&&e.key==='Enter') { e.preventDefault(); if (origin&&destination) setShowModal(true); return; }
      if (e.key==='Tab'&&routes.length>1) {
        // Never steal Tab from links, buttons, inputs or other focusable
        // controls: keyboard users must be able to move through the page.
        const target = e.target;
        const isFormControl = target?.tagName==='INPUT'||target?.tagName==='TEXTAREA'||target?.tagName==='SELECT';
        const isInteractive = target?.isContentEditable || !!target?.closest?.('button, a[href], input, textarea, select, summary, [role="button"], [tabindex]:not([tabindex="-1"])');
        if (e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||isFormControl||isInteractive) return;
        e.preventDefault();
        const ci=routes.findIndex(r=>r.mode===selectedRoute?.mode);
        selectRoute(routes[(ci+1)%routes.length]);
        return;
      }
    };
    window.addEventListener('keydown',handler);
    return ()=>window.removeEventListener('keydown',handler);
  }, [origin,destination,routes,selectedRoute,voiceOn,isNavigating,showShortcuts,showReport,showModal,showMapLayers,mapSelectDestMode]);

  /* ── Map init ── */
  useEffect(() => {
    if (map.current) return;
    // Without a Mapbox token the SDK throws and unmounts the whole app.
    // Show a friendly notice instead of crashing (dev environments).
    if (!mapboxgl.accessToken) { setNoMapToken(true); return; }
    setNoMapToken(false);
    const initStyle = nightMode
      ? 'mapbox://styles/mapbox/dark-v11'
      : 'mapbox://styles/mapbox/streets-v12';

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: initStyle,
      center: [77.2090, 28.6139],
      zoom: 12, pitch:0, bearing:0, antialias:true,
      attributionControl: false,
    });

    map.current.addControl(new mapboxgl.AttributionControl({compact:true}),'bottom-right');
    map.current.addControl(new mapboxgl.NavigationControl({visualizePitch:true}),'top-right');
    map.current.addControl(new mapboxgl.GeolocateControl({positionOptions:{enableHighAccuracy:true},trackUserLocation:false}),'top-right');
    map.current.addControl(new mapboxgl.ScaleControl({maxWidth:100,unit:'metric'}),'bottom-left');

    const geocodeAddress = async (query) => {
      try {
        /* Search Box ranks named places better than the legacy Places v5
           endpoint, which sent "DB City Mall Bhopal" to a mall in Gorakhpur.
           Deep links therefore resolve with the same index as the in-app
           search box instead of a different geocoder. */
        const params = new URLSearchParams({
          access_token: mapboxgl.accessToken,
          q: query,
          limit: '1',
          language: 'en',
          types: 'poi,address,street,place,locality,neighborhood',
        });
        const res = await axios.get(
          `https://api.mapbox.com/search/searchbox/v1/forward?${params}`,
          { withCredentials: false }
        );
        const feature = res.data.features?.[0];
        const lng = feature?.geometry?.coordinates?.[0];
        const lat = feature?.geometry?.coordinates?.[1];
        if (Number.isFinite(lng) && Number.isFinite(lat)) {
          const p = feature.properties || {};
          const name = p.name
            ? [p.name, p.place_formatted || p.full_address].filter(Boolean).join(', ')
            : (p.full_address || '');
          return {
            name,
            coordinates: [lng, lat],
          };
        }
      } catch (err) {
        console.error("Geocoding failed for:", query, err);
      }
      return null;
    };

    const handleQueryParams = async () => {
      const params = new URLSearchParams(window.location.search);
      const toParam = params.get('to');
      const fromParam = params.get('from');
      const fromCoordsParam = params.get('from_coords');
      const toCoordsParam = params.get('to_coords');
      const modeParam = (params.get('mode') || '').trim().toLowerCase();

      const parseCoordPair = (value) => {
        if (!value) return null;
        const parts = String(value).split(',').map((part) => Number(part.trim()));
        if (parts.length !== 2 || !parts.every(Number.isFinite)) return null;
        const [lng, lat] = parts;
        if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
        return [lng, lat];
      };
      const normalizeRepeatMode = (raw) => {
        if (!raw) return '';
        if (/^(walk|walking|walkrun|walk run)$/.test(raw)) return 'walking';
        if (/^(bike|bicycle|cycle|cycling)$/.test(raw)) return 'cycling';
        if (/^(drive|driving|car)$/.test(raw)) return 'driving';
        if (/^(bus|transit|public transit|public_transit)$/.test(raw)) return 'transit';
        return '';
      };

      // Saved Places "Plan route" stores a quick destination before navigating.
      // Read + clear it before the no-query early return so it is never dropped.
      const quickDestStr = sessionStorage.getItem('gr_quick_destination');
      let quickDest = null;
      if (quickDestStr) {
        sessionStorage.removeItem('gr_quick_destination');
        try {
          const qd = JSON.parse(quickDestStr);
          if (qd && Array.isArray(qd.coordinates) && qd.coordinates.length === 2 &&
              qd.coordinates.every(Number.isFinite)) {
            quickDest = qd;
          }
        } catch { /* ignore malformed quick destination */ }
      }

      if (!toParam && !fromParam && !fromCoordsParam && !toCoordsParam && !quickDest) return;

      let resolvedOrigin = null;
      let resolvedDest = null;

      if (fromParam || fromCoordsParam) {
        const coords = parseCoordPair(fromCoordsParam);
        if (coords) resolvedOrigin = { coordinates: coords, name: fromParam || 'Starting point' };
        else if (fromParam) resolvedOrigin = await geocodeAddress(fromParam);
        if (resolvedOrigin) {
          originRef.current = resolvedOrigin;
          setOrigin(resolvedOrigin);
          placePin('origin', resolvedOrigin.coordinates);
        } else if (fromParam) {
          const message = `Could not find starting point "${fromParam}".`;
          setRouteError(message);
          toast(message, 'warning');
        }
      }

      if (toParam || toCoordsParam) {
        const coords = parseCoordPair(toCoordsParam);
        if (coords) resolvedDest = { coordinates: coords, name: toParam || 'Destination' };
        else if (toParam) resolvedDest = await geocodeAddress(toParam);
        if (resolvedDest) {
          destinationRef.current = resolvedDest;
          setDestination(resolvedDest);
          placePin('dest', resolvedDest.coordinates);
        } else if (toParam) {
          const message = `Could not find destination "${toParam}".`;
          setRouteError(message);
          toast(message, 'warning');
        }
      }

      if (quickDest) {
        resolvedDest = quickDest;
        destinationRef.current = quickDest;
        setDestination(quickDest);
        placePin('dest', quickDest.coordinates);
      }

      if (map.current) {
        if (resolvedOrigin && resolvedDest) {
          const bounds = new mapboxgl.LngLatBounds();
          bounds.extend(resolvedOrigin.coordinates);
          bounds.extend(resolvedDest.coordinates);
          map.current.fitBounds(bounds, { padding: 80, duration: 1200 });
        } else if (resolvedDest) {
          map.current.easeTo({ center: resolvedDest.coordinates, zoom: 14, duration: 900 });
        } else if (resolvedOrigin) {
          map.current.easeTo({ center: resolvedOrigin.coordinates, zoom: 13, duration: 900 });
        }
      }

      // Quick destination without an origin: try current location, otherwise
      // leave a clear visible starting-point prompt with no route request.
      if (quickDest && !resolvedOrigin) {
        const showOriginPrompt = (message) => {
          setOriginPrompt(true);
          setRouteError('');
          if (message) toast(message, 'warning');
        };
        if (!navigator.geolocation) {
          showOriginPrompt('Destination set. Choose a starting point or use current location.');
          return;
        }
        setOriginPrompt(true);
        navigator.geolocation.getCurrentPosition(async (pos) => {
          const coords = [pos.coords.longitude, pos.coords.latitude];
          let name = 'Current Location';
          try {
            const rev = await reverseGeocode(coords[0], coords[1]);
            if (rev) name = rev;
          } catch { /* keep fallback name */ }
          const place = { coordinates: coords, name };
          originRef.current = place;
          setOrigin(place);
          placePin('origin', coords);
          setOriginPrompt(false);
          if (map.current) {
            const bounds = new mapboxgl.LngLatBounds();
            bounds.extend(coords);
            bounds.extend(quickDest.coordinates);
            map.current.fitBounds(bounds, { padding: 80, duration: 900 });
          }
          planRoute(quickDest);
        }, () => {
          showOriginPrompt('Could not get your location. Choose a starting point or use current location.');
        }, { enableHighAccuracy: true, timeout: 8000 });
        return;
      }

      if (resolvedDest) setOriginPrompt(!resolvedOrigin);

      if (resolvedOrigin && resolvedDest) {
        if (isSameLocation(resolvedOrigin, resolvedDest)) {
          setModes(ROUTABLE_MODES);
          setPanel('routes');
          setSearchCollapsed(true);
          setRouteError('Origin and destination cannot be the same location.');
          toast('Origin and destination cannot be the same location.', 'error');
          return;
        }
        const mappedMode = normalizeRepeatMode(modeParam);
        let reqModes;
        let notice = '';
        if (mappedMode === 'driving') {
          reqModes = ['cycling'];
          notice = "Driving routes aren't available here - showing cycling instead.";
        } else if (mappedMode) {
          reqModes = [mappedMode];
        } else {
          reqModes = ROUTABLE_MODES;
        }

        setModes(reqModes);
        setActiveModeView(reqModes[0]);
        setRouteError('');
        setRouteNotice(notice);
        if (notice) toast(notice, 'info');
        setLoading(true); setRoutes([]); setSelectedRoute(null);
        setPanel('routes');
        setSearchCollapsed(true);
        cancelAnim();
        if(travMarker.current){travMarker.current.remove();travMarker.current=null;}

        try {
          const res = await axios.post('/api/route', {
            origin: { coordinates: resolvedOrigin.coordinates, name: resolvedOrigin.name },
            destination: { coordinates: resolvedDest.coordinates, name: resolvedDest.name },
            transportModes: reqModes,
            departureTime: departureTime || undefined,
          });

          const recentEntry={
            originName:resolvedOrigin.name, destName:resolvedDest.name,
            originCoords:resolvedOrigin.coordinates, destCoords:resolvedDest.coordinates,
            mode:reqModes[0], date:new Date().toLocaleDateString(),
          };
          const prev=JSON.parse(localStorage.getItem(RECENT_ROUTES_KEY)||'[]');
          localStorage.setItem(RECENT_ROUTES_KEY,JSON.stringify([recentEntry,...prev.slice(0,4)]));

          const data=res.data||[];
          if(data.length){
            setRoutes(data); setPanel('routes'); setSearchCollapsed(true);
            const first=data[0];
            setSelectedRoute(first);
            setActiveModeView(first.mode);
            displayAllRoutes(data,first);
            fetchWeather(resolvedDest.coordinates[1],resolvedDest.coordinates[0]);
            fetchAqi(resolvedDest.coordinates[1],resolvedDest.coordinates[0]);
            fetchElevation(first.geometry?.coordinates || []);
          } else {
            const message = 'No routes found. Try different locations.';
            setRouteError(message);
            toast(message, 'warning');
          }
        } catch (err) {
          const message = err.response?.data?.error || 'Failed to plan route.';
          console.error("Failed to fetch route for query params:", err);
          setRouteError(message);
          toast(message, 'error');
        } finally {
          setLoading(false);
        }
      } else if (resolvedDest && !resolvedOrigin) {
        setOriginPrompt(true);
        toast('Destination set. Choose a starting point or use current location.', 'warning');
      }
    };

    const requestInitialLocation = () => {
      const fallbackToIPLocation = async () => {
        try {
          const response = await fetch('https://ipinfo.io/json');
          const data = await response.json();
          if (data && data.loc) {
            const [latitude, longitude] = data.loc.split(',').map(Number);
            if (map.current) {
              map.current.flyTo({ center: [longitude, latitude], zoom: 13, speed: 1.2 });
            }
          }
        } catch (err) {
          console.warn('Geolocation fallback issue:', err);
        }
      };

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const { latitude, longitude } = position.coords;
            if (map.current) {
              map.current.flyTo({ center: [longitude, latitude], zoom: 13, speed: 1.2 });
            }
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
      map.current.resize();
      
      const params = new URLSearchParams(window.location.search);
      if (!params.get('to') && !params.get('from')) {
        requestInitialLocation();
      }
      
      handleQueryParams();
    });

    fetchWeather(28.6139, 77.2090);
    fetchCarbon();
    fetchHistory();
    return () => cancelAnim();
  }, []);

  /* ── Pins ── */
  const placePin = useCallback((type,coords) => {
    const isO=type==='origin', ref=isO?originMarker:destMarker;
    const color=isO?'#34a853':'#ea4335', label=isO?'A':'B';
    if(ref.current) ref.current.remove();
    const el=document.createElement('div');
    el.className='gm-pin-wrap'; el.innerHTML=makePinSVG(label,color);
    ref.current=new mapboxgl.Marker({element:el,anchor:'bottom',offset:[0,0]})
      .setLngLat(coords).addTo(map.current);
  },[]);

  const reverseGeocode = async (lng, lat) => {
    try {
      const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${mapboxgl.accessToken}&types=poi,address,neighborhood,locality,place,district&limit=1`;
      const res = await axios.get(url, { withCredentials: false });
      const feature = res.data.features?.[0];
      if (feature && feature.place_name) {
        return feature.place_name;
      }
    } catch (err) {
      console.warn("Mapbox reverse geocode fallback:", err);
    }
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lon=${lng}&lat=${lat}&zoom=18&addressdetails=1`);
      const data = await res.json();
      if (data && data.display_name) {
        return data.display_name;
      }
    } catch (err) {
      console.warn("Nominatim reverse geocode fallback:", err);
    }
    return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  };

  useEffect(() => {
    if (!map.current) return;

    const handleMapClick = async (e) => {
      if (!mapSelectDestMode) return;

      const { lng, lat } = e.lngLat;

      setSaveMsg('Resolving destination...');
      setTimeout(() => setSaveMsg(''), 1000);

      const addressName = await reverseGeocode(lng, lat);

      // Prevent setting the same location as both origin and destination
      if (isSameLocation(originRef.current, { coordinates: [lng, lat] })) {
        toast('Destination cannot be the same as your starting point.', 'error');
        setSaveMsg('');
        return;
      }

      setDestination({
        coordinates: [lng, lat],
        name: addressName
      });
      placePin('dest', [lng, lat]);
      // No more DOM poking - SearchBox reads destination.name from React state.

      setSaveMsg('Destination set!');
      setTimeout(() => setSaveMsg(''), 2500);

      // Auto-trigger route planning when destination is set via map click
      setTimeout(() => planRoute(), 80);
    };

    map.current.on('click', handleMapClick);
    return () => {
      if (map.current) map.current.off('click', handleMapClick);
    };
  }, [mapSelectDestMode, placePin]);

  /* ── Traveller (Google Maps Navigation Puck) ── */
  const cancelAnim = () => {
    if(animFrame.current) cancelAnimationFrame(animFrame.current);
    animFrame.current=null;
  };

  const spawnTraveller = useCallback((coords,modeIcon,color) => {
    if(travMarker.current) travMarker.current.remove();
    const el=document.createElement('div');
    el.className='gm-traveller-puck';
    el.innerHTML=`
      <div class="gm-puck-halo"></div>
      <div class="gm-puck-cone"></div>
      <div class="gm-puck-core">
        <div class="gm-puck-inner"></div>
      </div>
    `;
    travMarker.current=new mapboxgl.Marker({
      element:el,
      anchor:'center',
      rotationAlignment:'map',
      pitchAlignment:'map'
    })
      .setLngLat(coords).addTo(map.current);
  },[]);

  const handleTripCompletion = useCallback(async (route, isVerifiedPhysicalTravel = true) => {
    if(!route||!origin||!destination) return;
    setIsNavigating(false);
    setActiveStep(null);
    setPanel('routes');
    cancelAnim();
    if(window.speechSynthesis) window.speechSynthesis.cancel();

    if(watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setDistToDest(null);

    if (map.current) {
      map.current.easeTo({pitch:is3D?55:0,bearing:0,zoom:12,duration:1200,easing:easeInOutCubic});
      if(travMarker.current) {
        travMarker.current.remove();
        travMarker.current = null;
      }
    }

    if (!isVerifiedPhysicalTravel) {
      setSaveMsg("Simulation preview ended. Real GPS travel is required to earn carbon points.");
      setTimeout(() => setSaveMsg(''), 4500);
      return;
    }

    const clientId = window.crypto?.randomUUID?.() || `trip-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const newTrip = {
      _id: clientId,
      clientId,
      originName: origin.name,
      destinationName: destination.name,
      originCoords: { lat: origin.coordinates[1], lng: origin.coordinates[0] },
      destinationCoords: { lat: destination.coordinates[1], lng: destination.coordinates[0] },
      mode: route.mode,
      distance: parseFloat(route.distance),
      duration: parseInt(route.duration),
      co2Saved: parseFloat(route.co2Saved),
      calories: route.calories || 0,
      date: new Date().toISOString()
    };

    try {
      const prev = JSON.parse(localStorage.getItem('gr_trip_history') || '[]');
      localStorage.setItem('gr_trip_history', JSON.stringify([newTrip, ...prev]));
    } catch {}

    try {
      const coords = route.geometry?.coordinates || [];
      const routeCoordinates = coords.length > 5000
        ? Array.from({ length: 5000 }, (_, i) => coords[Math.round(i * (coords.length - 1) / 4999)])
        : coords;
      const { data } = await axios.post('/api/history', {
        clientId,
        originName: origin.name,
        destinationName: destination.name,
        originCoords: { lat: origin.coordinates[1], lng: origin.coordinates[0] },
        destinationCoords: { lat: destination.coordinates[1], lng: destination.coordinates[0] },
        mode: route.mode,
        duration: parseInt(route.duration),
        routeCoordinates,
      });
      if (data?.trip) {
        const pending = JSON.parse(localStorage.getItem('gr_trip_history') || '[]')
          .filter((trip) => trip.clientId !== clientId);
        localStorage.setItem('gr_trip_history', JSON.stringify(pending));
      }
    } catch (err) {
      console.warn('Backend history save error, trip kept in localStorage for history fallback:', err);
    }

    setCompletedTrip({
      mode: route.mode,
      distance: parseFloat(route.distance),
      duration: parseInt(route.duration),
      co2Saved: parseFloat(route.co2Saved),
      calories: route.calories || 0,
      originName: origin.name,
      destinationName: destination.name
    });
    setShowArrivalModal(true);
    fetchCarbon();
    fetchHistory();
    // Drop the trip-history cache and tell every mounted view to refetch, so
    // the new journey appears immediately instead of after a stale cache TTL.
    invalidateCachedData('trips');
    window.dispatchEvent(new CustomEvent('gr:history-updated'));
    // Keep the global sidebar impact block in sync without a page reload.
    window.dispatchEvent(new CustomEvent('gr:stats-updated'));
  }, [origin,destination,fetchCarbon,fetchHistory,is3D]);

  const startRouteAnimation = useCallback((coords,modeIcon,color,loop=true,navMode=false) => {
    cancelAnim();
    if(!coords?.length) return;
    spawnTraveller(coords[0],modeIcon,color);
    animStart.current=null;

    const BASE_DUR=Math.max(coords.length*90,10000);

    const tick=(ts)=>{
      if(!animStart.current) animStart.current=ts;
      const elapsed=(ts-animStart.current)*animSpeed;
      const raw=Math.min(elapsed/BASE_DUR,1);
      const t=easeInOutCubic(raw);
      const pos=interpolateRoute(coords,t);
      const next=interpolateRoute(coords,Math.min(t+0.002,1));

      if(travMarker.current){
        travMarker.current.setLngLat(pos);
        const bearing=getBearing(pos,next);
        const dot=travMarker.current.getElement()?.querySelector('.gm-dot');
        if(dot) dot.style.transform=`rotate(${bearing}deg)`;
      }

      setAnimProgress(raw);

      /* Keep the turn card in sync with route progress even when voice is off.
         Step lengths are a better guide than dividing the route into equal parts. */
      if(navMode&&selectedRoute?.steps?.length){
        const steps = selectedRoute.steps;
        const totalStepDistance = steps.reduce((sum, step) => sum + (Number(step.distance) || 0), 0);
        let remaining = raw * totalStepDistance;
        let stepIdx = 0;
        while (stepIdx < steps.length - 1 && remaining > (Number(steps[stepIdx].distance) || 0)) {
          remaining -= Number(steps[stepIdx].distance) || 0;
          stepIdx += 1;
        }
        if (activeStepRef.current !== stepIdx) {
          activeStepRef.current = stepIdx;
          setActiveStep(stepIdx);
        }
        if(voiceOn&&stepIdx!==lastSpokenStep.current){
          lastSpokenStep.current=stepIdx;
          speak(steps[stepIdx].instruction);
        }
      }

      /* Camera follow in nav mode */
      if(navMode&&map.current){
        map.current.easeTo({
          center:pos, bearing:getBearing(pos,next),
          pitch:55, zoom:17, duration:180, easing:x=>x,
        });
      }

      if(raw<1){
        animFrame.current=requestAnimationFrame(tick);
      } else {
        if(loop){
          animStart.current=null;
          animFrame.current=requestAnimationFrame(tick);
        }
      }
    };

    if(isPlaying) animFrame.current=requestAnimationFrame(tick);
  },[spawnTraveller,animSpeed,isPlaying,voiceOn,selectedRoute,handleTripCompletion]);

  /* ── Voice ── */
  const speak = (text) => {
    if(!voiceOn||!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utt=new SpeechSynthesisUtterance(text);
    utt.rate=1.05; utt.pitch=1; utt.volume=1;
    const voices=window.speechSynthesis.getVoices();
    const eng=voices.find(v=>v.lang.startsWith('en'));
    if(eng) utt.voice=eng;
    speechRef.current=utt;
    window.speechSynthesis.speak(utt);
  };

  /* ── Route layers ── */
  const clearRouteLayer = () => {
    const m = map.current;
    if(!m) return;

    /* Removing sources while Mapbox 3D terrain is active can race terrain
       initialization and leave the terrain DEM cache undefined. Suspend
       terrain for the swap, then restore it so route redraws never break
       the map (e.g. an off-route recalculation during navigation). */
    let terrainToRestore = null;
    try {
      const style = m.getStyle();
      if (style && style.terrain) {
        terrainToRestore = style.terrain;
        m.setTerrain(null);
      }
    } catch (e) {
      console.warn('Error suspending terrain:', e);
    }

    // Remove all layers starting with rp-
    try {
      const style = m.getStyle();
      if (style && style.layers) {
        style.layers.forEach(layer => {
          if (layer.id.startsWith('rp-') && m.getLayer(layer.id)) {
            m.removeLayer(layer.id);
          }
        });
      }
    } catch (e) {
      console.warn("Error clearing layers:", e);
    }

    // Remove all sources starting with rp-
    try {
      const style = m.getStyle();
      if (style && style.sources) {
        Object.keys(style.sources).forEach(sourceId => {
          if (sourceId.startsWith('rp-') && sourceId !== 'rp-terrain' && m.getSource(sourceId)) {
            m.removeSource(sourceId);
          }
        });
      }
    } catch (e) {
      console.warn("Error clearing sources:", e);
    }

    if (terrainToRestore) {
      try {
        if (m.getSource('rp-terrain')) {
          m.setTerrain({ source: 'rp-terrain', exaggeration: terrainToRestore.exaggeration ?? 1.12 });
        } else if (terrainToRestore.source && m.getSource(terrainToRestore.source)) {
          m.setTerrain(terrainToRestore);
        }
      } catch (e) {
        console.warn('Error restoring terrain:', e);
      }
    }
  };

  /* Draw ALL routes simultaneously - like Google Maps */
  const displayAllRoutes = useCallback((allRoutes,activeRoute,options={}) => {
    if(!map.current) return;
    /* A fresh route overview is a flat, north-up frame. If 3D was on before
       the user planned, sync the toggle so the control does not claim a
       pitched view while showing a flat one. Style/night swaps keep 3D so a
       basemap change does not silently kick the user out of the 3D view. */
    const keep3D = options.preserve3D && is3D;
    if (is3D && !keep3D) { remove3DBuildings(); setIs3D(false); }
    clearRouteLayer();

    /* Draw inactive routes first (muted) - includes same-mode alternatives
       so the user can see all route options on the map at once, like Google Maps.
       Previously the filter `route.mode===activeRoute.mode` hid same-mode alts. */
    allRoutes.forEach((route,i)=>{
      if(route.id===activeRoute.id) return; // skip the SELECTED route - drawn on top
      const coordinates = getRouteCoordinates(route);
      if (!coordinates) return;
      const color=MODE_META[route.mode]?.color||'#94a3b8';
      const isSameMode = route.mode===activeRoute.mode;
      const srcId=`rp-alt-src-${i}`;
      const routeGeometry = route.geometry?.type === 'Feature' ? route.geometry.geometry : route.geometry;
      map.current.addSource(srcId,{type:'geojson',data:{type:'Feature',properties:{},geometry:routeGeometry}});
      map.current.addLayer({id:`rp-alt-casing-${i}`,type:'line',source:srcId,
        layout:{'line-join':'round','line-cap':'round'},
        paint:{'line-color':'#fff','line-width':['interpolate',['linear'],['zoom'],10,6,14,10,18,16],'line-opacity':isSameMode?0.6:0.5}
      });
      map.current.addLayer({id:`rp-alt-${i}`,type:'line',source:srcId,
        layout:{'line-join':'round','line-cap':'round'},
        paint:{'line-color':color,'line-width':['interpolate',['linear'],['zoom'],10,3,14,6,18,10],'line-opacity':isSameMode?0.55:0.4,'line-dasharray':isSameMode?[3,2]:[1,0]}
      });
      /* Click to select. Route the call through a ref so the handler never
         captures a routes array from an earlier plan. */
      map.current.on('click',`rp-alt-${i}`,()=>selectRouteRef.current?.(route));
      map.current.on('mouseenter',`rp-alt-${i}`,()=>map.current.getCanvas().style.cursor='pointer');
      map.current.on('mouseleave',`rp-alt-${i}`,()=>map.current.getCanvas().style.cursor='');
    });

    /* Draw active route on top */
    const activeCoordinates = getRouteCoordinates(activeRoute);
    const routeGeometry = activeRoute.geometry?.type === 'Feature' ? activeRoute.geometry.geometry : activeRoute.geometry;
    const color=MODE_META[activeRoute.mode]?.color||'#10b981';
    if (activeCoordinates) {
      map.current.addSource('rp-route',{type:'geojson',data:{type:'Feature',properties:{},geometry:routeGeometry}});
      map.current.addLayer({id:'rp-halo',type:'line',source:'rp-route',layout:{'line-join':'round','line-cap':'round'},
      paint:{'line-color':color,'line-width':['interpolate',['linear'],['zoom'],10,20,14,32,18,48],'line-opacity':0.08,'line-blur':10}
      });
      map.current.addLayer({id:'rp-casing',type:'line',source:'rp-route',layout:{'line-join':'round','line-cap':'round'},
      paint:{'line-color':'#ffffff','line-width':['interpolate',['linear'],['zoom'],10,8,14,14,18,20],'line-opacity':1}
      });
      map.current.addLayer({id:'rp-fill',type:'line',source:'rp-route',layout:{'line-join':'round','line-cap':'round'},
      paint:{'line-color':color,'line-width':['interpolate',['linear'],['zoom'],10,5,14,9,18,14],'line-opacity':0.95}
      });
    }
    /* Frame the chosen route, not every alternative. A distant alternative
       should never shrink the primary route to a tiny overview. */
    const allCoords=activeCoordinates || [origin?.coordinates, destination?.coordinates].filter(isValidMapCoordinate);
    if(allCoords.length){
      const bounds=new mapboxgl.LngLatBounds();
      allCoords.forEach(c=>bounds.extend(c));
      if (!bounds.isEmpty() && [bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()].every(Number.isFinite)) {
        const desktopLeftPad = (window.innerWidth > 768) ? (sidebarWidth + 50) : 40;
        if (allCoords.length === 1) {
          map.current.easeTo({center:allCoords[0],zoom:14,duration:700,pitch:keep3D?55:0});
        } else {
          try {
            map.current.fitBounds(bounds,{padding:{top:80,bottom:isNavigating?260:80,left:desktopLeftPad,right:80},duration:1400,easing:easeInOutCubic,pitch:keep3D?55:0,bearing:0,maxZoom:16});
          } catch (error) {
            console.warn('Could not fit map to route bounds:', error?.message);
            if (allCoords[0]) map.current.easeTo({center:allCoords[0],zoom:13,duration:500});
          }
        }
      }
    }

    /* Traveller */
    const meta=MODE_META[activeRoute.mode]||{};
    if (activeCoordinates) startRouteAnimation(activeCoordinates,meta.mapIcon,meta.color,true,false);
    else toast('This route has no valid map path. Showing its start and destination instead.', 'error');
  },[startRouteAnimation,isNavigating,is3D,origin,destination,sidebarWidth,remove3DBuildings]);

  const selectRoute = useCallback((route) => {
    setSelectedRoute(route);
    setActiveModeView(route.mode);
    setPanel('routes');
    setActiveStep(null);
    setIsNavigating(false);
    lastSpokenStep.current=-1;
    if(routes.length>0) displayAllRoutes(routes,route);
    else displayAllRoutes([route],route);
  },[routes,displayAllRoutes]);
  selectRouteRef.current = selectRoute;

  /* Attach nearby mapped stop context to transit estimates once, after the
     Directions response lands. The effect is idempotent: enriched routes
     are skipped on the next pass, so it cannot loop. */
  useEffect(() => {
    const pending = routes.filter((r) => r.mode === 'transit' && !r.transit);
    if (!pending.length || !origin?.coordinates || !destination?.coordinates) return undefined;
    let cancelled = false;
    (async () => {
      const token = mapboxgl.accessToken;
      const enriched = await Promise.all(
        pending.map(async (r) => {
          const transit = await buildTransitJourney(r, origin, destination, token);
          const totalMin = transit.available
            ? transit.board.walkMin + transit.waitMin + transit.rideMin + transit.alight.walkMin
            : Number(r.duration);
          const arrival = new Date(Date.now() + totalMin * 60000)
            .toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
          return {
            ...r,
            transit,
            steps: [],
            duration: totalMin,
            estimatedArrival: arrival,
          };
        })
      );
      if (cancelled) return;
      const byId = new Map(enriched.map((r) => [r.id, r]));
      setRoutes((prev) => prev.map((r) => byId.get(r.id) || r));
      setSelectedRoute((prev) => (prev && byId.get(prev.id)) || prev);
    })();
    return () => { cancelled = true; };
  }, [routes, origin, destination]);

  /* Mapbox needs an explicit resize when the pinned sidebar changes the
     viewport width; otherwise the canvas keeps its old projection. */
  useEffect(() => {
    const container = mapContainer.current;
    if (!container || !window.ResizeObserver) return undefined;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(container._grResizeTimer);
      container._grResizeTimer = window.setTimeout(() => map.current?.resize(), 120);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      window.clearTimeout(container._grResizeTimer);
    };
  }, []);

  /* ── Traffic ──
     `applyTraffic` is separate from the click handler because a style swap
     tears custom layers down. The old code called the toggle on style.load,
     which silently turned traffic *off* after every style change. */
  const applyTraffic = useCallback((enabled) => {
    const m = map.current;
    if (!m || !m.getStyle()) return;
    try {
      if (!enabled) {
        if (m.getLayer('traffic-layer')) m.removeLayer('traffic-layer');
        return;
      }
      if (!m.getSource('mapbox-traffic')) {
        m.addSource('mapbox-traffic', { type: 'vector', url: 'mapbox://mapbox.mapbox-traffic-v1' });
      }
      if (m.getLayer('traffic-layer')) return;
      const style = m.getStyle();
      const routeCasing = m.getLayer('rp-casing') ? 'rp-casing' : null;
      const firstSymbol = style?.layers?.find((layer) => layer.type === 'symbol');
      m.addLayer({
        id: 'traffic-layer',
        type: 'line',
        source: 'mapbox-traffic',
        'source-layer': 'traffic',
        minzoom: 7,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.4, 12, 3, 16, 6.5],
          'line-color': [
            'match', ['get', 'congestion'],
            'low', '#3E8E5A',
            'moderate', '#C98A2E',
            'heavy', '#C4453A',
            'severe', '#7A1F1A',
            '#98A39B',
          ],
          'line-opacity': 0.88,
        },
      }, routeCasing || firstSymbol?.id);
    } catch (err) {
      console.warn('Traffic layer unavailable:', err?.message);
    }
  }, []);

  const toggleTraffic = useCallback(() => {
    if (!map.current) return;
    const next = !traffic;
    setTraffic(next);
    applyTraffic(next);
  }, [traffic, applyTraffic]);

  /* ── Restore custom layers/markers after a style swap ──
     Runs on the frame after `style.load`. Adding markers synchronously in
     `style.load` starts Mapbox's marker fog-opacity timer before the new
     style has evaluated its fog, which can throw during slow frames. */
  const restoreAfterStyleLoad = useCallback((restore) => {
    const seq = styleLoadSeq.current;
    window.requestAnimationFrame(() => {
      if (!map.current || seq !== styleLoadSeq.current) return;
      restore();
    });
  }, []);

  /* ── Map style toggle ── */
  const toggleStyle = useCallback(() => {
    if(!map.current||isStyleLoading.current) return;
    isStyleLoading.current=true;
    styleLoadSeq.current += 1;

    const next = mapStyle==='streets-v12'||mapStyle==='dark-v11'
      ? 'satellite-streets-v12' : (nightMode?'dark-v11':'streets-v12');

    cancelAnim();
    setMapStyle(next);
    map.current.setStyle(`mapbox://styles/mapbox/${next}`);

    map.current.once('style.load',()=>{
      isStyleLoading.current=false;
      if(next==='streets-v12'){
        try { map.current.setFog({color:'rgb(248,250,252)','high-color':'rgb(219,234,254)','horizon-blend':0.04}); } catch {}
      }
      restoreAfterStyleLoad(()=>{
        if(routes.length>0&&selectedRoute) displayAllRoutes(routes,selectedRoute,{preserve3D:true});
        else if(selectedRoute) displayAllRoutes([selectedRoute],selectedRoute,{preserve3D:true});
        if(originMarker.current&&origin) placePin('origin',origin.coordinates);
        if(destMarker.current&&destination) placePin('dest',destination.coordinates);
        if(traffic) applyTraffic(true);
        if(is3D) add3DBuildings();
      });
    });
  },[mapStyle,nightMode,routes,selectedRoute,origin,destination,displayAllRoutes,placePin,traffic,applyTraffic,is3D,add3DBuildings,restoreAfterStyleLoad]);

  /* Keep the window-level keyboard handler (registered once per dependency
     change above) calling the latest callbacks instead of a stale closure. */
  toggleTrafficRef.current = toggleTraffic;
  toggleStyleRef.current = toggleStyle;

  /* ── Night mode toggle ── */
  const toggleNightMode = () => {
    if(!map.current||isStyleLoading.current) return;
    isStyleLoading.current=true;
    styleLoadSeq.current += 1;
    const next=!nightMode;
    setNightMode(next);
    cancelAnim();
    const style=next?'dark-v11':'streets-v12';
    setMapStyle(style);
    map.current.setStyle(`mapbox://styles/mapbox/${style}`);
    map.current.once('style.load',()=>{
      isStyleLoading.current=false;
      if(!next){
        try { map.current.setFog({color:'rgb(248,250,252)','high-color':'rgb(219,234,254)','horizon-blend':0.04}); } catch {}
      }
      restoreAfterStyleLoad(()=>{
        if(routes.length>0&&selectedRoute) displayAllRoutes(routes,selectedRoute,{preserve3D:true});
        if(originMarker.current&&origin) placePin('origin',origin.coordinates);
        if(destMarker.current&&destination) placePin('dest',destination.coordinates);
        if(traffic) applyTraffic(true);
        if(is3D) add3DBuildings(next);
      });
    });
  };

  /* ── Elevation data ── */
  const fetchElevation = useCallback(async (coords) => {
    if(!coords?.length) return;
    const sample=coords.filter((_,i)=>i%Math.max(1,Math.floor(coords.length/40))===0).slice(0,40);
    try {
      const results=await Promise.all(sample.map(async ([lng,lat])=>{
        const r=await fetch(`https://api.mapbox.com/v4/mapbox.mapbox-terrain-v2/tilequery/${lng},${lat}.json?layers=contour&limit=1&access_token=${mapboxgl.accessToken}`);
        const d=await r.json();
        return d.features?.[0]?.properties?.ele||0;
      }));
      setElevData(results);
    } catch { setElevData([]); }
  },[]);

  /* ── Plan route ──
     `destOverride` is passed by SearchBox on selection. It avoids the stale
     state closure that previously made auto-planning silently do nothing
     (the callback fired before React committed the new destination). */
  const planRoute = async (destOverride) => {
    const originNow = originRef.current || origin;
    const destinationNow = (destOverride?.coordinates ? destOverride : null)
      || destinationRef.current || destination;
    if(!originNow || !destinationNow) {
      toast('Please set both origin and destination.', 'warning');
      return;
    }
    if(isSameLocation(originNow, destinationNow)){
      toast('Origin and destination cannot be the same location.', 'error');
      setRouteError('Origin and destination cannot be the same location.');
      setSearchCollapsed(true);
      setPanel('routes');
      return;
    }
    if(!modes.length) { 
      toast('Select at least one transport mode.', 'warning'); 
      return; 
    }
    // We have valid origin + destination - collapse the search box so the user
    // sees the route summary pill instead of being asked "Where to?" again.
    setSearchCollapsed(true);
    setShowModal(false); setRoutes([]); setSelectedRoute(null);
    setMapSelectDestMode(false);
    cancelAnim();
    if(travMarker.current){travMarker.current.remove();travMarker.current=null;}

    const routableModes = modes.filter((mode) => ROUTABLE_MODES.includes(mode));

    if (!routableModes.length && modes.includes('transit')) {
      setLoading(false);
      setPanel('routes');
      setActiveModeView('transit');
      clearRouteLayer();
      return;
    }

    setLoading(true);
    setRouteError('');
    setRouteNotice('');

    try {
      const res=await axios.post('/api/route',{
        origin:{coordinates:originNow.coordinates,name:originNow.name},
        destination:{coordinates:destinationNow.coordinates,name:destinationNow.name},
        transportModes:routableModes,
        departureTime:departureTime||undefined,
      });

      /* Save to recent */
      const recentEntry={
        originName:originNow.name, destName:destinationNow.name,
        originCoords:originNow.coordinates, destCoords:destinationNow.coordinates,
        mode:routableModes[0], date:new Date().toLocaleDateString(),
      };
      const prev=JSON.parse(localStorage.getItem(RECENT_ROUTES_KEY)||'[]');
      localStorage.setItem(RECENT_ROUTES_KEY,JSON.stringify([recentEntry,...prev.slice(0,4)]));

      const data=res.data||[];
      if(data.length){
        setRoutes(data); setPanel('routes');
        const first=data[0];
        setSelectedRoute(first);
        setActiveModeView(first.mode);
        displayAllRoutes(data,first);
        fetchWeather(destinationNow.coordinates[1],destinationNow.coordinates[0]);
        fetchAqi(destinationNow.coordinates[1],destinationNow.coordinates[0]);
        fetchElevation(first.geometry?.coordinates||[]);
      } else {
        const message = 'No routes found. Try different locations.';
        setRouteError(message);
        toast(message, 'warning');
        setPanel('routes');
      }
    } catch(err){
      const message = err.response?.data?.error || 'Failed to plan route.';
      setRouteError(message);
      toast(message, 'error');
      setPanel('routes');
    } finally {
      setLoading(false);
    }
  };

  const useCurrentLocationAsOrigin = useCallback(() => {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported by your browser. Search for a starting point instead.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const coords = [pos.coords.longitude, pos.coords.latitude];
      let name = 'Current Location';
      try {
        const rev = await reverseGeocode(coords[0], coords[1]);
        if (rev) name = rev;
      } catch { /* keep fallback name */ }
      const place = { coordinates: coords, name };
      originRef.current = place;
      setOrigin(place);
      placePin('origin', coords);
      setOriginPrompt(false);
      const destNow = destinationRef.current || destination;
      if (map.current && destNow?.coordinates) {
        const bounds = new mapboxgl.LngLatBounds();
        bounds.extend(coords);
        bounds.extend(destNow.coordinates);
        map.current.fitBounds(bounds, { padding: 80, duration: 900 });
      }
      planRoute(destNow || undefined);
    }, () => {
      setOriginPrompt(true);
      toast('Could not get your location. Choose a starting point or use current location.', 'error');
    }, { enableHighAccuracy: true, timeout: 8000 });
  }, [destination, planRoute, reverseGeocode, placePin, toast]);

  const recalculateRoute = async (lng, lat) => {
    const now = Date.now();
    if (now - lastRecalculateTime.current < 15000) {
      return; // 15s cooldown
    }
    lastRecalculateTime.current = now;
    
    if (voiceOnRef.current) {
      speak("You are off route. Recalculating route.");
    }
    
    const newOrigin = {
      coordinates: [lng, lat],
      name: "Current Location"
    };
    setOrigin(newOrigin);
    placePin('origin', [lng, lat]);
    
    const oI = document.querySelector('#geocoder-origin input');
    if (oI) oI.value = "Current Location";

    try {
      const res = await axios.post('/api/route', {
        origin: { coordinates: [lng, lat], name: "Current Location" },
        destination: { coordinates: destinationRef.current.coordinates, name: destinationRef.current.name },
        transportModes: [selectedRouteRef.current.mode],
        departureTime: departureTimeRef.current || undefined,
      });
      
      const data = res.data || [];
      if (data.length) {
        const newRoute = data[0];
        setRoutes(data);
        setSelectedRoute(newRoute);
        setActiveStep(0);
        lastSpokenStep.current = -1;
        displayAllRoutes(data, newRoute, { preserve3D: true });
        if (voiceOnRef.current) {
          speak(`New route found. ${newRoute.duration} minutes to destination.`);
        }
      }
    } catch (err) {
      console.error("Failed to recalculate route:", err);
    }
  };

  const recalculateRouteRef = useRef(null);
  recalculateRouteRef.current = recalculateRoute;

  /* ── Navigation ── */
  const startNav = useCallback((route, forceGPS = null) => {
    /* Transit has no live vehicle feed, so a GPS turn-by-turn HUD would be
       fiction. Open the journey plan instead and focus the boarding stop. */
    if (route.mode === 'transit') {
      setIsNavigating(false);
      setActiveStep(null);
      setPanel('directions');
      if (isValidMapCoordinate(route.transit?.board?.coordinates) && map.current) {
        map.current.easeTo({ center: route.transit.board.coordinates, zoom: 15.5, pitch: is3D ? 55 : 0, bearing: 0, duration: 900 });
      }
      return;
    }
    const coords = getRouteCoordinates(route);
    if (!coords) {
      toast('This route does not contain a valid map path. Please choose another route.', 'error');
      return;
    }
    is3DRef.current = true;
    setIs3D(true);
    add3DBuildings();
    setIsNavigating(true); setPanel('directions'); setActiveStep(0); activeStepRef.current=0;
    lastSpokenStep.current=-1; navStartTime.current=Date.now();
    cancelAnim();
    
    const meta=MODE_META[route.mode]||{};
    
    if (forceGPS === true) {
      setUseGPS(true);
    }
    const activeGPS = forceGPS !== null ? forceGPS : useGPS;
    
    if (activeGPS) {
      if (!navigator.geolocation) {
        toast('Geolocation is not supported by your browser.', 'error');
        setUseGPS(false);
        if(coords.length) startRouteAnimation(coords,meta.mapIcon,meta.color,false,true);
        return;
      }
      
      physicalTraveledKmRef.current = 0;
      lastGPSCoordRef.current = null;
      physicalTravelAnchorRef.current = null;
      physicalTravelAnchorAccuracyRef.current = 0;
      arrivalRejectedRef.current = false;
      isTripVerifiedRef.current = false;
      
      spawnTraveller(coords[0] || origin.coordinates, meta.mapIcon, meta.color);
      
      const geoOptions = {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      };
      
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const { latitude, longitude, heading } = pos.coords;
          const currentPos = [longitude, latitude];
          userLiveLocation.current = currentPos;

          // Capture heading for the compass button (null when stationary or unsupported)
          if (heading != null && !Number.isNaN(heading)) {
            setUserHeading(heading);
            // If follow mode is on, keep the map rotated to the user's heading
            if (followingUser && map.current) {
              map.current.easeTo({ bearing: heading, center: currentPos, duration: 400 });
            }
          }

          if (travMarker.current) {
            travMarker.current.setLngLat(currentPos);
          }

          if (map.current) {
            map.current.easeTo({ center: currentPos, zoom: 17, pitch: is3DRef.current ? 55 : 0, duration: 800, easing: easeInOutCubic });
          }

          // Measure from the previous physical travel anchor. The anchor only
          // advances once net displacement exceeds the combined uncertainty of
          // the anchor and current fixes (and at least 2m), so sub-threshold
          // slow-walking fixes accumulate over time while stationary GPS jitter
          // inside overlapping uncertainty circles (or repeated fixes at one
          // point) never earns travel credit. Teleports > 1km per ping
          // re-anchor without credit.
          const reportedAccuracy = Number(pos.coords.accuracy);
          const fixAccuracy = Number.isFinite(reportedAccuracy)
            ? Math.max(0, reportedAccuracy)
            : 0;
          const prevAnchor = physicalTravelAnchorRef.current;
          if (prevAnchor) {
            const stepKm = getOrthoDistance(
              prevAnchor[1], prevAnchor[0],
              latitude, longitude
            ) / 1000;
            const requiredKm = Math.max(2, physicalTravelAnchorAccuracyRef.current + fixAccuracy) / 1000;
            if (stepKm >= requiredKm && stepKm <= 1.0) {
              physicalTraveledKmRef.current += stepKm;
              physicalTravelAnchorRef.current = currentPos;
              physicalTravelAnchorAccuracyRef.current = fixAccuracy;
            } else if (stepKm > 1.0) {
              physicalTravelAnchorRef.current = currentPos;
              physicalTravelAnchorAccuracyRef.current = fixAccuracy;
            }
          } else {
            physicalTravelAnchorRef.current = currentPos;
            physicalTravelAnchorAccuracyRef.current = fixAccuracy;
          }
          lastGPSCoordRef.current = currentPos;
          
          const dist = getOrthoDistance(
            latitude, longitude,
            destinationRef.current.coordinates[1], destinationRef.current.coordinates[0]
          );
          setDistToDest(dist);
          
          if (dist <= 50) {
            const totalDistanceKm = parseFloat(selectedRouteRef.current?.distance) || 1;
            const minRequiredKm = Math.min(totalDistanceKm * 0.6, 0.15);
            
            if (physicalTraveledKmRef.current >= minRequiredKm || totalDistanceKm < 0.2) {
              isTripVerifiedRef.current = true;
              if (voiceOnRef.current) speak("Destination reached. Trip completed.");
              handleTripCompletion(selectedRouteRef.current, true);
            } else {
              if (voiceOnRef.current) speak("Destination reached, but insufficient travel was detected.");
              arrivalRejectedRef.current = true;
              setSaveMsg("Physical travel is required to earn carbon score and ranking.");
              setTimeout(() => setSaveMsg(''), 4500);
              stopNav();
              arrivalRejectedRef.current = false;
            }
            return;
          }

          // Progress calculation
          const totalDistance = parseFloat(selectedRouteRef.current.distance) * 1000 || 1;
          const currentProgress = Math.max(0, Math.min(1, 1 - (dist / totalDistance)));
          setAnimProgress(currentProgress);

          // Step progression
          const steps = selectedRouteRef.current?.steps || [];
          const currentStepIdx = activeStepRef.current;
          if (currentStepIdx !== null && currentStepIdx < steps.length) {
            const nextStepIdx = currentStepIdx + 1;
            if (nextStepIdx < steps.length) {
              const nextStep = steps[nextStepIdx];
              if (nextStep.location) {
                const distToNextStep = getOrthoDistance(
                  latitude, longitude,
                  nextStep.location[1], nextStep.location[0]
                );
                if (distToNextStep < 25) {
                  setActiveStep(nextStepIdx);
                  if (voiceOnRef.current) {
                    speak(nextStep.instruction);
                  }
                }
              }
            }
          }

          // Off-route check
          const routeCoords = selectedRouteRef.current?.geometry?.coordinates || [];
          if (routeCoords.length > 0) {
            let minDistance = Infinity;
            for (const coord of routeCoords) {
              const d = getOrthoDistance(latitude, longitude, coord[1], coord[0]);
              if (d < minDistance) {
                minDistance = d;
              }
            }

            if (minDistance > 80) {
              if (recalculateRouteRef.current) {
                recalculateRouteRef.current(longitude, latitude);
              }
            }
          }
        },
        (err) => {
          console.error(err);
          toast('GPS tracking error: ' + err.message + '. Falling back to simulation mode.', 'error', 5000);
          setUseGPS(false);
          const meta = MODE_META[selectedRouteRef.current?.mode] || {};
          const coords = getRouteCoordinates(selectedRouteRef.current) || [];
          if(coords.length) startRouteAnimation(coords,meta.mapIcon,meta.color,false,true);
        },
        geoOptions
      );
      
      if(voiceOnRef.current) speak(`Starting live GPS navigation. ${route.duration} minutes to destination.`);
    } else {
      if(coords.length) startRouteAnimation(coords,meta.mapIcon,meta.color,false,true);
      if(voiceOnRef.current) speak(`Starting navigation preview. ${route.duration} minutes to destination.`);
    }
    
    map.current.easeTo({center:coords[0],bearing:0,pitch:is3DRef.current?55:0,zoom:Math.max(map.current.getZoom(),15.5),duration:1200,easing:easeInOutCubic});
  },[startRouteAnimation,origin,useGPS,spawnTraveller,handleTripCompletion,is3D,add3DBuildings]);

  const stopNav = useCallback(()=>{
    // If the user reaches the destination and taps End before the 50 m
    // auto-arrival check fires, finish the trip instead of silently throwing
    // it away. Physical-travel verification still applies.
    if (isNavigating && useGPS && selectedRoute && distToDest !== null && distToDest <= 100) {
      const totalDistanceKm = parseFloat(selectedRoute.distance) || 1;
      const minRequiredKm = Math.min(totalDistanceKm * 0.6, 0.15);
      if (physicalTraveledKmRef.current >= minRequiredKm || totalDistanceKm < 0.2) {
        isTripVerifiedRef.current = true;
        handleTripCompletion(selectedRoute, true);
        return;
      }
    }

    setIsNavigating(false); setActiveStep(null); setPanel('routes');
    if(window.speechSynthesis) window.speechSynthesis.cancel();
    lastSpokenStep.current=-1; navStartTime.current=null; cancelAnim();
    
    if(watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setDistToDest(null);

    if (!isTripVerifiedRef.current && physicalTraveledKmRef.current < 0.1 && !arrivalRejectedRef.current) {
      setSaveMsg("Trip ended. Real physical travel to destination is required to earn points.");
      setTimeout(() => setSaveMsg(''), 4000);
    }

    map.current.easeTo({pitch:is3D?55:0,bearing:0,zoom:12,duration:1200,easing:easeInOutCubic});
    if(selectedRoute?.geometry?.coordinates){
      const meta=MODE_META[selectedRoute.mode]||{};
      startRouteAnimation(selectedRoute.geometry.coordinates,meta.mapIcon,meta.color,true,false);
    }
  },[selectedRoute,startRouteAnimation,is3D,isNavigating,useGPS,distToDest,handleTripCompletion]);

  const focusStep = useCallback((step,idx)=>{
    setActiveStep(idx);
    if(selectedRoute?.geometry?.coordinates){
      const pos=interpolateRoute(selectedRoute.geometry.coordinates,idx/Math.max((selectedRoute.steps?.length||1)-1,1));
      map.current.easeTo({center:pos,zoom:17,pitch:45,duration:800});
    }
  },[selectedRoute]);

  /* ── Bookmark destination ──
     Persist through the Saved Places API (cross-device). localStorage is only
     an offline cache/fallback; failures say clearly that the place is local. */
  const bookmarkDestination = async () => {
    if(!destination) return;
    const name = destination.name || 'Unnamed place';
    const coordinates = destination.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length !== 2 || !coordinates.every(Number.isFinite)) {
      setSaveMsg('Save failed');
      setTimeout(() => setSaveMsg(''), 2500);
      return;
    }
    const payload = {
      name,
      category: 'Custom',
      address: name,
      coordinates: { lat: coordinates[1], lng: coordinates[0] },
      preferredMode: modes.includes('walking') ? 'walking'
        : modes.includes('cycling') ? 'cycling'
        : modes.includes('transit') ? 'transit' : 'cycling',
    };
    const readLocal = () => {
      try {
        const parsed = JSON.parse(localStorage.getItem('gr_saved_places') || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch { return []; }
    };
    const writeLocal = (list) => {
      try { localStorage.setItem('gr_saved_places', JSON.stringify(list)); } catch { /* ignore */ }
    };
    const cacheServerPlace = (serverPlaces, place) => {
      const localOnly = readLocal().filter((p) => String(p.id || '').startsWith('local_'));
      const merged = [];
      const seen = new Set();
      [place, ...(serverPlaces || []), ...localOnly].forEach((p) => {
        if (!p) return;
        const semKey = `${String(p.name || '').trim().toLowerCase()}|${Number(p.coordinates?.lat).toFixed(5)}|${Number(p.coordinates?.lng).toFixed(5)}`;
        if (seen.has(semKey)) return;
        seen.add(semKey);
        merged.push(p);
      });
      writeLocal(merged);
    };
    const samePlace = (p) =>
      String(p.name || '').trim().toLowerCase() === name.trim().toLowerCase() &&
      Math.abs(Number(p.coordinates?.lat) - coordinates[1]) < 1e-4 &&
      Math.abs(Number(p.coordinates?.lng) - coordinates[0]) < 1e-4;

    setSaveMsg('Saving…');
    try {
      let serverList = null;
      try {
        const listRes = await axios.get('/api/saved-places');
        if (Array.isArray(listRes.data)) serverList = listRes.data;
      } catch (listErr) {
        if (!listErr.response) throw listErr; // network/offline -> local fallback
      }
      if (serverList && serverList.some(samePlace)) {
        cacheServerPlace(serverList, serverList.find(samePlace));
        setSaveMsg('Already saved!');
        setTimeout(() => setSaveMsg(''), 2500);
        return;
      }
      const res = await axios.post('/api/saved-places', payload);
      const savedPlace = res.data?.place;
      if (!savedPlace || !savedPlace._id) throw new Error('invalid_saved_place_response');
      cacheServerPlace(serverList || [], savedPlace);
      setSaveMsg('Saved to Places!');
      setTimeout(() => setSaveMsg(''), 2500);
    } catch (err) {
      console.warn('Saved places API unavailable; keeping a device-only copy:', err?.message);
      try {
        const cache = readLocal();
        if (!cache.some(samePlace)) {
          const localPlace = {
            id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            ...payload,
            savedAt: new Date().toISOString(),
            localOnly: true,
          };
          writeLocal([localPlace, ...cache]);
        }
        setSaveMsg('Saved on this device only.');
      } catch (localErr) {
        console.error(localErr);
        setSaveMsg('Save failed');
      }
      setTimeout(() => setSaveMsg(''), 3200);
    }
  };



  /* ── Swap ──
     No longer pokes the DOM - the SearchBox component reads origin/destination
     from React state, so swapping state is enough. The pin positions update
     via the next render. */
  const swap = ()=>{
    const tmp = origin;
    setOrigin(destination);
    setDestination(tmp);
    if(destination) placePin('origin', destination.coordinates);
    if(tmp)        placePin('dest', tmp.coordinates);
    clearRouteLayer(); setRoutes([]); setSelectedRoute(null);
  };

  /* ── GPS Locate Me ──
     No longer pokes the DOM - just sets React state. The SearchBox reads
     origin.name and renders it in the active-origin pill automatically. */
  const handleGpsClick = () => {
    setSaveMsg('Getting current location...');
    setTimeout(() => setSaveMsg(''), 2500);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const coords = [longitude, latitude];

        setOrigin({ coordinates: coords, name: 'Current Location' });
        placePin('origin', coords);

        map.current.easeTo({ center: coords, zoom: 15, duration: 1200 });
        setMapSelectDestMode(true);

        setSaveMsg('Current location set! Click on map to set destination.');
        setTimeout(() => setSaveMsg(''), 3500);
      },
      (err) => {
        console.error(err);
        setSaveMsg('Failed to get location');
        setTimeout(() => setSaveMsg(''), 2500);
        setOrigin(null);
        if (originMarker.current) {
          originMarker.current.remove();
          originMarker.current = null;
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  /* ── Clear all ── */
  const clearAll = ()=>{
    cancelAnim();
    if(window.speechSynthesis) window.speechSynthesis.cancel();
    [travMarker,originMarker,destMarker].forEach(r=>{if(r.current){r.current.remove();r.current=null;}});
    setOrigin(null); setDestination(null); setRoutes([]); setSelectedRoute(null);
    setPanel('search'); setIsNavigating(false); setAnimProgress(0); setElevData([]);
    setSearchCollapsed(false);
    clearRouteLayer();
    map.current.easeTo({center:[77.2090,28.6139],zoom:12,pitch:is3D?55:0,bearing:0,duration:1200});
  };

  /* ── Fetches ── */
/* ── fetchWeather - calls your backend, key stays server-side ── */
const fetchWeather = async (lat, lon) => {
  try {
    const r = await axios.get(`/api/weather?lat=${lat}&lon=${lon}`);
    setWeather(r.data);
  } catch (err) {
    console.warn('Weather unavailable:', err.message);
    setWeather(null);
  }
};

/* ── fetchAqi - calls your backend, key stays server-side ── */
const fetchAqi = async (lat, lon) => {
  try {
    const r = await axios.get(`/api/aqi?lat=${lat}&lon=${lon}`);
    if (r.data?.status === 'ok') {
      setAqi(r.data?.data?.aqi || null);
    }
  } catch (err) {
    console.warn('AQI unavailable:', err.message);
    setAqi(null);
  }
};
  const wxIcon=c=>({'01d':'Sunny','01n':'Clear','02d':'Partly Cloudy','02n':'Cloudy','03d':'Cloudy','04d':'Overcast','09d':'Rain','10d':'Showers','11d':'Thunderstorm','13d':'Snow','50d':'Fog'}[c]||'');

  const handleRecentSelect=(r)=>{
    const oI=document.querySelector('#geocoder-origin input');
    const dI=document.querySelector('#geocoder-dest input');
    if(oI) oI.value=r.originName||'';
    if(dI) dI.value=r.destName||'';
    setOrigin({coordinates:r.originCoords,name:r.originName});
    setDestination({coordinates:r.destCoords,name:r.destName});
    if(r.originCoords) placePin('origin',r.originCoords);
    if(r.destCoords)   placePin('dest',r.destCoords);
  };

  /* Distance to the *end of the current maneuver*, not the whole route.
     Steps carry their own distances, so progress across the route can be
     mapped onto the current step for a live countdown in the HUD. */
  const navDistanceToTurn = (() => {
    const steps = selectedRoute?.steps || [];
    if (!steps.length) return null;
    const idx = Math.min(activeStep ?? 0, steps.length - 1);
    const stepEnd = steps.slice(0, idx + 1).reduce((sum, s) => sum + (s.distance || 0), 0);
    const totalStepDistance = steps.reduce((sum, s) => sum + (s.distance || 0), 0);
    const travelled = (animProgress || 0) * totalStepDistance;
    return Math.max(0, stepEnd - travelled);
  })();

  /* ─── RENDER ─────────────────────────────────────────── */
  return (
    <>
      <style>{`
        @keyframes fadeIn  { from{opacity:0} to{opacity:1} }
        @keyframes modalPop { from{opacity:0;transform:scale(0.94) translateY(14px)} to{opacity:1;transform:scale(1) translateY(0)} }
        @keyframes slideUp  { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }

        .rp-shell { display:flex;width:100%;height:100vh;overflow:hidden;background:var(--bg-primary);font-family:-apple-system,'SF Pro Display','Segoe UI',sans-serif;position:relative; }

        /* Sidebar & Resizer */
        .rp-sidebar { width:400px;min-width:360px;height:100vh;display:flex;flex-direction:column;background:var(--bg-secondary);box-shadow:2px 0 20px rgba(0,0,0,0.07);z-index:100;overflow:hidden;flex-shrink:0;border-right:1px solid var(--border-color); }
        .rp-resizer {
          width: 6px;
          cursor: col-resize;
          background: var(--border-color);
          z-index: 1000;
          align-self: stretch;
          transition: background 0.2s, transform 0.2s;
          transform-origin: center;
          flex-shrink: 0;
        }
        .rp-resizer:hover, .rp-resizer:active {
          background: var(--primary) !important;
          transform: scaleX(1.33);
        }

        /* Header */
        .rp-header { padding:14px 18px 12px;background:var(--bg-secondary);flex-shrink:0;border-bottom:1px solid var(--border-color); }
        .rp-hrow { display:flex;align-items:center;gap:6px;margin-bottom:12px; }
        .rp-logo { display:flex;align-items:center;gap:8px;flex:1; }
        .rp-logo-mark { width:28px;height:28px;background:linear-gradient(135deg,#059669,#34d399);border-radius:8px;flex-shrink:0;box-shadow:0 2px 8px rgba(5,150,105,0.35); }
        .rp-logo-name { font-size:1rem;font-weight:800;color:var(--text-primary);letter-spacing:-0.03em; }
        .rp-logo-name span{color:#10b981;}
        .rp-hbtn { width:32px;height:32px;border-radius:9px;border:1px solid var(--border-color);background:var(--bg-primary);color:var(--text-secondary);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background-color 0.15s, border-color 0.15s, color 0.15s;flex-shrink:0; }
        .rp-hbtn:hover{background:var(--hover-bg);border-color:var(--primary);color:var(--primary);}
        .rp-hbtn.on{background:var(--active-bg);border-color:var(--primary);color:var(--primary);}
        .rp-hbtn.night{background:#1e293b;color:#fbbf24;border-color:#1e293b;}

        /* Carbon */
        .rp-carbon{display:flex;align-items:center;background:linear-gradient(135deg,#064e3b,#065f46);border-radius:14px;padding:10px 14px;position:relative;overflow:hidden;}
        .rp-carbon::after{content:'';position:absolute;right:-8px;top:-8px;width:70px;height:70px;background:rgba(255,255,255,0.04);border-radius:50%;}
        .rp-cs{flex:1;text-align:center;}
        .rp-cv{display:block;font-size:1.15rem;font-weight:800;color:#fff;letter-spacing:-0.03em;line-height:1;}
        .rp-cl{display:block;font-size:0.68rem;color:rgba(167,243,208,0.7);letter-spacing:0.01em;margin-top:2px;}
        .rp-cdv{width:1px;height:26px;background:rgba(255,255,255,0.12);}
        .dark .rp-cgoal{color:#6ee7b7!important;}
        .rp-cbar-wrap{position:absolute;bottom:0;left:0;right:0;height:3px;background:rgba(255,255,255,0.15);}
        .rp-cbar{height:100%;width:100%;background:linear-gradient(90deg,#34d399,#6ee7b7);transform-origin:left;transition:transform 0.8s ease;}

        /* Search */
        .rp-search{margin:12px 14px 0;background:var(--bg-secondary);border-radius:16px;border:1.5px solid var(--border-color);box-shadow:0 2px 10px rgba(0,0,0,0.05);overflow:visible;flex-shrink:0;}
        .rp-srow{display:flex;align-items:center;padding:0 14px;min-height:50px;position:relative;gap:10px;}
        .rp-srow:focus-within{z-index:10;}
        .rp-srow:first-child{border-bottom:1px solid var(--border-color);}
        .rp-connector{position:absolute;left:22px;top:50px;height:16px;width:2px;background:repeating-linear-gradient(to bottom,#94a3b8 0,#94a3b8 3px,transparent 3px,transparent 6px);z-index:1;}
        .rp-sdot{width:12px;height:12px;border-radius:50%;flex-shrink:0;position:relative;z-index:1;}
        .rp-dot-a{background:#34a853;box-shadow:0 0 0 3px rgba(52,168,83,0.18);}
        .rp-dot-b{background:var(--bg-secondary);border:2.5px solid #ea4335;box-shadow:0 0 0 3px rgba(234,67,53,0.15);}
        .rp-geo-wrap{flex:1;min-width:0;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder{width:100%!important;max-width:100%!important;background:transparent!important;border:none!important;box-shadow:none!important;font-family:inherit!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--input{height:46px!important;padding:0 38px 0 0!important;font-size:14px!important;color:var(--text-primary)!important;background:transparent!important;font-family:inherit!important;font-weight:500!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--input::placeholder{color:#94a3b8!important;font-weight:400!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--input:focus{outline:none!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--icon-search{display:none!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--button{top:50%!important;transform:translateY(-50%)!important;right:4px!important;height:32px!important;width:32px!important;display:flex!important;align-items:center!important;justify-content:center!important;background:transparent!important;border:none!important;margin:0!important;padding:0!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--icon-close{position:static!important;transform:none!important;fill:#94a3b8!important;width:16px!important;height:16px!important;margin:0!important;}
        .rp-geo-wrap .suggestions-wrapper{position:absolute!important;z-index:99999!important;left:-26px!important;right:-14px!important;top:calc(100% + 6px)!important;}
        .rp-geo-wrap .suggestions{position:relative!important;background:var(--bg-secondary)!important;border:1px solid var(--border-color)!important;border-radius:14px!important;box-shadow:0 12px 40px rgba(0,0,0,0.14)!important;overflow:hidden!important;max-height:260px!important;overflow-y:auto!important;list-style:none!important;padding:4px 0!important;}
        .rp-geo-wrap .suggestions li{padding:0!important;border:none!important;list-style:none!important;}
        .rp-geo-wrap .suggestions li a{display:flex!important;align-items:center!important;gap:10px!important;padding:11px 16px!important;text-decoration:none!important;color:var(--text-primary)!important;font-size:13px!important;transition:background 0.1s!important;}
        .rp-geo-wrap .suggestions li a:hover,.rp-geo-wrap .suggestions li.active a{background:var(--hover-bg)!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--suggestion-title{font-weight:600!important;color:var(--text-primary)!important;}
        .rp-geo-wrap .mapboxgl-ctrl-geocoder--suggestion-address{font-size:11.5px!important;color:var(--text-secondary)!important;display:block!important;margin-top:1px!important;}

        .rp-sfoot{display:flex;align-items:center;gap:8px;padding:10px 12px;}
        .rp-swap{width:34px;height:34px;border-radius:50%;border:1.5px solid var(--border-color);background:var(--bg-primary);color:var(--text-secondary);font-size:1.1rem;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background-color 0.2s, border-color 0.2s, color 0.2s, transform 0.2s;flex-shrink:0;}
        .rp-swap:hover:not(:disabled){border-color:var(--primary);color:var(--primary);background:var(--hover-bg);transform:rotate(180deg);}
        .rp-swap:disabled{opacity:.35;cursor:not-allowed;}
        .rp-gps-btn{width:34px;height:34px;border-radius:50%;border:1.5px solid var(--border-color);background:var(--bg-primary);color:var(--text-secondary);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background-color 0.2s, border-color 0.2s, color 0.2s, transform 0.2s;flex-shrink:0;margin-left:4px;}
        .rp-gps-btn:hover{border-color:#10b981;color:#10b981;background:var(--hover-bg);transform:scale(1.05);}
        .rp-find{flex:1;height:44px;background:linear-gradient(135deg,#10b981,#059669);border:none;border-radius:12px;color:#fff;font-size:14px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:7px;transition:box-shadow 0.2s, transform 0.2s;box-shadow:0 4px 14px rgba(16,185,129,0.32);font-family:inherit;}
        .rp-find:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 6px 20px rgba(16,185,129,0.42);}
        .rp-find:active:not(:disabled){transform:translateY(0);}
        .rp-find:disabled{opacity:.5;cursor:not-allowed;}
        .rp-clear{height:44px;padding:0 12px;border-radius:12px;border:1.5px solid var(--red-light);background:var(--bg-secondary);color:var(--red);font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;font-family:inherit;transition:background-color 0.15s, border-color 0.15s, color 0.15s;flex-shrink:0;}
        .rp-clear:hover{background:rgba(239,68,68,0.1);}
        .rp-spin{width:15px;height:15px;border:2px solid rgba(255,255,255,0.3);border-top-color:#fff;border-radius:50%;animation:rpSpin 0.65s linear infinite;flex-shrink:0;}
        @keyframes rpSpin{to{transform:rotate(360deg);}}

        /* Scroll */
        .rp-scroll{flex:1;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:var(--border-color) transparent;}
        .rp-scroll::-webkit-scrollbar{width:4px;}
        .rp-scroll::-webkit-scrollbar-thumb{background:var(--border-color);border-radius:2px;}

        /* Cards */
        .rp-cards{padding:10px 12px 14px;display:flex;flex-direction:column;gap:8px;}
        .rp-card{background:var(--bg-primary);border:1.5px solid transparent;border-radius:18px;padding:13px 13px 11px;cursor:pointer;transition:background-color 0.2s cubic-bezier(0.4,0,0.2,1), border-color 0.2s cubic-bezier(0.4,0,0.2,1), box-shadow 0.2s cubic-bezier(0.4,0,0.2,1);position:relative;overflow:hidden;}
        .rp-card::before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--cc,#10b981);border-radius:18px 0 0 18px;transform:scaleY(0);transition:transform 0.2s;}
        .rp-card:hover{background:var(--bg-secondary);border-color:var(--border-color);box-shadow:0 4px 14px rgba(0,0,0,0.06);}
        .rp-card:hover::before{transform:scaleY(0.5);}
        .rp-card.sel{background:var(--bg-secondary);border-color:var(--cc,#10b981);box-shadow:0 6px 22px color-mix(in srgb,var(--cc) 14%,transparent);}
        .rp-card.sel::before{transform:scaleY(1);}
        .rp-card-head{display:flex;align-items:flex-start;gap:11px;margin-bottom:10px;}
        .rp-card-ico{width:44px;height:44px;border-radius:13px;background:color-mix(in srgb,var(--cc,#10b981) 12%,var(--bg-secondary));display:flex;align-items:center;justify-content:center;font-size:1.35rem;flex-shrink:0;transition:transform 0.2s;}
        .rp-card:hover .rp-card-ico,.rp-card.sel .rp-card-ico{transform:scale(1.05);}
        .rp-card-info{flex:1;min-width:0;}
        .rp-card-title{display:flex;align-items:center;gap:6px;margin-bottom:2px;flex-wrap:wrap;}
        .rp-card-name{font-size:15px;font-weight:700;color:var(--text-primary);}
        .rp-bdg{font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:20px;white-space:nowrap;}
        .rp-bdg-rec{background:#fef9c3;color:#854d0e;border:1px solid #fde68a;}
        .rp-bdg-eco{background:#dcfce7;color:#166534;border:1px solid #bbf7d0;}
        .rp-card-eta{font-size:12px;color:var(--text-light);}
        .rp-stats{display:flex;flex-wrap:wrap;gap:8px;padding:10px 11px;background:var(--bg-primary);border-radius:11px;}
        .rp-stat{display:flex;align-items:center;gap:4px;font-size:12.5px;color:var(--text-secondary);}
        .rp-stat strong{font-size:14px;font-weight:800;color:var(--text-primary);}
        .rp-stat-eco strong{color:#10b981;}
        .rp-ctas{display:flex;gap:7px;margin-top:10px;animation:slideUp 0.2s ease;}
        .rp-go{flex:1;height:42px;background:linear-gradient(135deg,var(--cc,#10b981),color-mix(in srgb,var(--cc,#10b981) 70%,#000));border:none;border-radius:12px;color:#fff;font-size:13.5px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;transition:box-shadow 0.18s, transform 0.18s;font-family:inherit;}
        .rp-go:hover{transform:translateY(-1px);box-shadow:0 4px 14px color-mix(in srgb,var(--cc) 35%,transparent);}
        .rp-dir-btn{flex:1;height:42px;border:1.5px solid var(--border-color);background:var(--bg-primary);border-radius:12px;color:var(--text-primary);font-size:13.5px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;transition:background-color 0.18s, border-color 0.18s, color 0.18s, transform 0.18s;font-family:inherit;}
        .rp-dir-btn:hover{border-color:var(--primary);color:var(--primary);background:var(--hover-bg);transform:translateY(-1px);}
        .rp-save{width:42px;height:42px;border:1.5px solid var(--border-color);background:var(--bg-primary);border-radius:12px;color:var(--text-secondary);font-size:1.1rem;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background-color 0.18s, border-color 0.18s, color 0.18s;flex-shrink:0;}
        .rp-save:hover{border-color:var(--primary);color:var(--primary);background:var(--hover-bg);}
        .rp-save.ok{border-color:var(--primary);color:var(--primary);background:var(--hover-bg);}

        /* Directions */
        .rp-dir{display:flex;flex-direction:column;flex:1;overflow:hidden;}
        .rp-dir-head{padding:14px 16px 12px;border-bottom:1px solid var(--border-color);background:var(--bg-secondary);flex-shrink:0;}
        .rp-dir-top-bar{display:flex;align-items:center;gap:8px;margin-bottom:10px;}
        .rp-dir-back-inline{height:32px;padding:0 10px;border-radius:8px;border:1.5px solid var(--border-color);background:var(--bg-primary);color:var(--text-secondary);font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;transition:background-color 0.15s, border-color 0.15s, color 0.15s;white-space:nowrap;flex-shrink:0;display:flex;align-items:center;gap:5px;}
        .rp-dir-back-inline:hover{background:var(--hover-bg);border-color:var(--primary);color:var(--primary);}
        .rp-dir-sum{display:flex;align-items:center;gap:11px;flex:1;min-width:0;}
        .rp-dir-mode-ico{width:38px;height:38px;border-radius:11px;background:color-mix(in srgb,var(--cc,#10b981) 12%,var(--bg-secondary));display:flex;align-items:center;justify-content:center;font-size:1.25rem;flex-shrink:0;}
        .rp-dir-title{font-size:13px;font-weight:700;color:var(--text-primary);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
        .rp-dir-meta{font-size:11.5px;color:var(--text-secondary);margin-top:2px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
        .rp-dir-meta-pill{background:var(--bg-primary);border:1px solid var(--border-color);border-radius:999px;padding:2px 8px;font-size:11px;font-weight:600;white-space:nowrap;}
        .rp-dir-meta-pill.eco{background:rgba(16,185,129,0.08);border-color:rgba(16,185,129,0.2);color:#059669;}
        .rp-dir-btns{display:flex;gap:8px;}
        .rp-nav-prog{display:flex;align-items:center;gap:10px;margin-top:8px;}
        .rp-npbar{flex:1;height:5px;background:var(--bg-primary);border-radius:999px;overflow:hidden;border:1px solid var(--border-color);}
        .rp-npfill{height:100%;width:100%;background:linear-gradient(90deg,#10b981,#34d399);border-radius:999px;transform-origin:left;transition:transform 0.4s ease;}
        .rp-nptxt{font-size:11px;color:var(--text-light);font-weight:700;white-space:nowrap;}
        .rp-steps{overflow-y:auto;flex:1;padding:8px 10px 24px;}
        .rp-step{display:flex;align-items:flex-start;gap:14px;padding:13px 12px;border-radius:14px;cursor:pointer;transition:background-color 0.15s, box-shadow 0.15s;margin-bottom:2px;position:relative;}
        .rp-step:hover{background:var(--hover-bg);}
        .rp-step.on{background:rgba(16,185,129,0.12);box-shadow:inset 0 0 0 1px rgba(16,185,129,0.25);}
        .rp-step:not(:last-child)::after{content:'';position:absolute;left:28px;top:46px;bottom:-16px;width:1.5px;background:var(--border-color);z-index:0;}
        .rp-step.on::after{background:rgba(16,185,129,0.3);}
        .rp-step-ico{width:36px;height:36px;border-radius:50%;background:var(--bg-primary);border:2px solid var(--border-color);display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:background-color 0.15s, border-color 0.15s, box-shadow 0.15s, color 0.15s;z-index:1;}
        .rp-step.on .rp-step-ico{background:#10b981;border-color:#10b981;box-shadow:0 0 0 4px rgba(16,185,129,0.18);}
        .rp-step-body{flex:1;min-width:0;padding-top:1px;}
        .rp-step-inst{font-size:14px;font-weight:600;color:var(--text-primary);line-height:1.45;}
        .rp-step-dist{font-size:12px;color:var(--text-light);margin-top:4px;display:flex;align-items:center;gap:5px;}
        .rp-step-dist-badge{background:var(--bg-primary);border:1px solid var(--border-color);border-radius:999px;padding:1px 7px;font-size:11px;font-weight:700;color:var(--text-secondary);}
        .rp-step-arrive{opacity:.65;cursor:default;}
        .rp-step-arrive:hover{background:transparent;}
        .rp-step-arrive.on{opacity:1;background:rgba(16,185,129,0.08);}
        .rp-btn-go{flex:1;height:40px;background:linear-gradient(135deg,#10b981,#059669);border:none;border-radius:11px;color:#fff;font-size:13.5px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;transition:box-shadow 0.15s, transform 0.15s;font-family:inherit;box-shadow:0 3px 10px rgba(16,185,129,0.25);}
        .rp-btn-go:hover{box-shadow:0 5px 16px rgba(16,185,129,0.38);transform:translateY(-1px);}
        .rp-btn-stop{height:40px;padding:0 14px;border:none;border-radius:11px;background:rgba(239,68,68,0.12);color:var(--red);font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;transition:background-color 0.15s, border-color 0.15s, color 0.15s;white-space:nowrap;border:1px solid rgba(239,68,68,0.18);}
        .rp-btn-stop:hover{background:rgba(239,68,68,0.22);}
        .rp-back{display:none;}

        /* Weather */
        .rp-wx{margin:0 12px 10px;background:linear-gradient(135deg,#1e3a5f,#1d4ed8);border-radius:16px;padding:12px 16px;display:flex;align-items:center;gap:12px;color:#fff;flex-shrink:0;}
        .rp-wx-ico{font-size:2rem;}
        .rp-wx-body{flex:1;}
        .rp-wx-temp{font-size:1.5rem;font-weight:800;letter-spacing:-0.03em;}
        .rp-wx-desc{font-size:12px;opacity:.8;text-transform:capitalize;margin-top:1px;display:block;}
        .rp-wx-extra{display:flex;flex-direction:column;gap:2px;font-size:11.5px;opacity:.75;text-align:right;}

        /* Empty */
        .rp-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 24px;gap:10px;color:var(--text-light);text-align:center;flex:1;}
        .rp-empty-ico{font-size:3rem;opacity:.4;}
        .rp-empty-title{font-size:15px;font-weight:700;color:var(--text-secondary);}
        .rp-empty-sub{font-size:13px;line-height:1.5;max-width:220px;}

        /* Map */
        .rp-map-area{flex:1;position:relative;overflow:hidden;}
        .rp-map{width:100%;height:100%;}
        .rp-map-ctrl{position:absolute;bottom:100px;right:18px;display:flex;flex-direction:column;gap:8px;z-index:10;}
        .rp-map-btn{width:44px;height:44px;border-radius:14px;border:1.5px solid var(--border-color);background:var(--bg-secondary);color:var(--text-primary);cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(0,0,0,0.08);transition:background-color 0.18s cubic-bezier(0.16,1,0.3,1), border-color 0.18s cubic-bezier(0.16,1,0.3,1), box-shadow 0.18s cubic-bezier(0.16,1,0.3,1), transform 0.18s cubic-bezier(0.16,1,0.3,1);}
        .rp-map-btn:hover{transform:scale(1.06);box-shadow:0 6px 20px rgba(0,0,0,0.14);border-color:var(--primary);}
        .rp-map-btn:active{transform:scale(0.96);}
        .rp-map-btn.on{background:var(--green-100,#eaf1eb);color:var(--primary,#4A7C59);border-color:var(--primary,#4A7C59);}
        .rp-map-btn.night{background:#1e293b;color:#fbbf24;border-color:rgba(255,255,255,0.15);}

        /* Google Maps Navigation Location Puck */
        .gm-traveller-puck{position:relative;width:26px;height:26px;pointer-events:none;}
        .gm-puck-halo{position:absolute;inset:-12px;border-radius:50%;background:rgba(37,99,235,0.25);animation:puckPulse 2.4s cubic-bezier(0.16,1,0.3,1) infinite;}
        .gm-puck-cone{position:absolute;top:-28px;left:-11px;width:48px;height:48px;background:radial-gradient(circle at 50% 100%,rgba(59,130,246,0.55) 0%,rgba(59,130,246,0) 72%);clip-path:polygon(50% 0%,14% 100%,86% 100%);transform-origin:50% 100%;transition:transform 0.12s linear;}
        .gm-puck-core{position:absolute;inset:0;border-radius:50%;background:#ffffff;box-shadow:0 4px 14px rgba(37,99,235,0.6),0 1px 3px rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center;border:3px solid #ffffff;}
        .gm-puck-inner{width:14px;height:14px;border-radius:50%;background:#2563eb;}
        @keyframes puckPulse{0%{transform:scale(0.85);opacity:0.85;}50%{transform:scale(1.4);opacity:0.3;}100%{transform:scale(1.8);opacity:0;}}

        /* Modal */
        .rp-overlay{position:fixed;inset:0;background:rgba(15,23,42,0.6);display:flex;align-items:flex-end;justify-content:center;z-index:9000;animation:fadeIn 0.2s ease;}
        @media(min-width:640px){.rp-overlay{align-items:center;}}
        .rp-modal{background:var(--bg-secondary);border-radius:28px 28px 0 0;width:100%;max-width:480px;box-shadow:0 -8px 40px rgba(0,0,0,0.2);animation:slideUp2 0.3s cubic-bezier(0.4,0,0.2,1);padding-bottom:env(safe-area-inset-bottom,16px);}
        @media(min-width:640px){.rp-modal{border-radius:24px;animation:modalPop 0.25s cubic-bezier(0.4,0,0.2,1);}}
        @keyframes slideUp2{from{transform:translateY(100%)}to{transform:translateY(0)}}
        .rp-modal-handle{width:36px;height:4px;background:var(--border-color);border-radius:2px;margin:12px auto 0;}
        @media(min-width:640px){.rp-modal-handle{display:none;}}
        .rp-modal-head{display:flex;align-items:center;justify-content:space-between;padding:20px 24px 12px;}
        .rp-modal-head h3{font-size:1.1rem;font-weight:800;color:var(--text-primary);letter-spacing:-0.02em;}
        .rp-modal-x{width:32px;height:32px;border-radius:50%;border:none;background:var(--bg-primary);color:var(--text-secondary);font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background-color 0.15s, color 0.15s;}
        .rp-modal-x:hover{background:var(--hover-bg);color:var(--text-primary);}
        .rp-modal-sub{font-size:13px;color:var(--text-secondary);padding:0 24px 16px;}
        .rp-mode-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:0 20px 20px;}
        .rp-mode-btn{position:relative;display:flex;flex-direction:column;align-items:center;padding:18px 10px 15px;background:var(--bg-primary);border:2px solid transparent;border-radius:18px;cursor:pointer;transition:background-color 0.2s cubic-bezier(0.4,0,0.2,1), border-color 0.2s cubic-bezier(0.4,0,0.2,1), box-shadow 0.2s cubic-bezier(0.4,0,0.2,1), transform 0.2s cubic-bezier(0.4,0,0.2,1);font-family:inherit;}
        .rp-mode-btn:hover{background:var(--bg-secondary);border-color:var(--border-color);transform:translateY(-2px);box-shadow:0 5px 18px rgba(0,0,0,0.07);}
        .rp-mode-btn.on{background:var(--mbg,#ecfdf5);border-color:var(--mc,#10b981);box-shadow:0 4px 14px color-mix(in srgb,var(--mc) 18%,transparent);}
        .rp-mode-ico{font-size:2.2rem;margin-bottom:6px;}
        .rp-mode-name{font-size:14px;font-weight:700;color:var(--text-primary);}
        .rp-mode-desc{font-size:11.5px;color:var(--text-secondary);margin-top:2px;}
        .rp-mode-chk{position:absolute;top:9px;right:9px;width:20px;height:20px;background:var(--mc,#10b981);color:#fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;animation:chkPop 0.2s ease;}
        @keyframes chkPop{from{transform:scale(0)}to{transform:scale(1)}}
        .rp-modal-foot{display:flex;gap:10px;padding:0 20px 20px;border-top:1px solid var(--border-color);padding-top:16px;}
        .rp-modal-cancel{flex:1;height:48px;border-radius:14px;border:1.5px solid var(--border-color);background:var(--bg-primary);color:var(--text-secondary);font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;transition:background-color 0.15s, border-color 0.15s, color 0.15s;}
        .rp-modal-cancel:hover{background:var(--hover-bg);}
        .rp-modal-ok{flex:2;height:48px;border-radius:14px;border:none;background:linear-gradient(135deg,#10b981,#059669);color:#fff;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;box-shadow:0 4px 14px rgba(16,185,129,0.32);transition:background-color 0.18s, box-shadow 0.18s, transform 0.18s;}
        .rp-modal-ok:hover:not(:disabled){box-shadow:0 6px 20px rgba(16,185,129,0.42);transform:translateY(-1px);}
        .rp-modal-ok:disabled{opacity:.45;cursor:not-allowed;}

        /* Pins */
        .gm-pin-wrap{cursor:pointer;transition:transform 0.18s cubic-bezier(0.16,1,0.3,1);transform-origin:center bottom;}
        .gm-pin-wrap:hover{transform:scale(1.15);}
        .gm-pin-wrap svg{display:block;overflow:visible;}



        /* Toast */
        .rp-toast{position:fixed;bottom:28px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;padding:12px 22px;border-radius:50px;font-size:13.5px;font-weight:600;display:flex;align-items:center;gap:8px;z-index:9999;box-shadow:0 8px 32px rgba(0,0,0,0.25);animation:fadeIn 0.25s ease;white-space:nowrap;}

        /* Destination selection banner */
        .rp-dest-banner{position:absolute;top:20px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.92);border:1.5px solid rgba(255,255,255,0.15);border-radius:16px;padding:10px 18px;display:flex;align-items:center;gap:12px;z-index:999;box-shadow:0 10px 30px rgba(0,0,0,0.3);color:#fff;font-size:13px;font-weight:700;animation:rpSlideDown 0.3s cubic-bezier(0.16,1,0.3,1) forwards;white-space:nowrap;}
        .rp-dest-banner-icon{font-size:15px;}
        .rp-dest-banner-text{color:#fff;}
        .rp-dest-banner-btn{background:rgba(255,255,255,0.15);border:none;color:#fff;border-radius:8px;padding:5px 10px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;transition:background 0.2s;}
        .rp-dest-banner-btn:hover{background:rgba(255,255,255,0.25);}
        @keyframes rpSlideDown{from{transform:translate(-50%,-20px);opacity:0;}to{transform:translate(-50%,0);opacity:1;}}

        /* Traffic legend */
        .rp-traffic-legend{position:absolute;bottom:110px;left:14px;background:var(--bg-glass);border:1px solid var(--border-color);border-radius:12px;padding:10px 14px;z-index:10;}
        .rp-traffic-legend-title{font-size:11px;font-weight:700;color:#94a3b8;letter-spacing:0.01em;margin-bottom:7px;}
        .rp-tl-row{display:flex;align-items:center;gap:7px;margin-bottom:4px;}
        .rp-tl-dot{width:10px;height:10px;border-radius:50%;flex-shrink:0;}

        /* ═══════════════════════════════════════════════════════
           PLANNER SURFACE - ruled editorial UI
           Replaces the old gradient cards, glow rings and glass
           panels. Everything below is intentionally flat: hairlines,
           paper, ink, and one forest accent.
        ═══════════════════════════════════════════════════════ */
        .rp-shell{
          font-family:'Outfit',system-ui,-apple-system,sans-serif;
          background:var(--bg-primary);
        }
        .rp-sidebar{
          background:var(--bg-primary);
          border-right:1px solid var(--border-color);
          box-shadow:none;
        }
        .rp-header{
          padding:16px 16px 12px;
          background:var(--bg-primary);
          border-bottom:1px solid var(--border-color);
        }
        .rp-hrow{gap:4px;margin-bottom:12px;}
        .rp-logo-name{
          font-family:'Newsreader',Georgia,serif;
          font-weight:600;
          letter-spacing:-0.025em;
          line-height:1.1;
        }
        .rp-hbtn{
          width:30px;height:30px;border-radius:7px;
          border:1px solid transparent;
          background:transparent;
          color:var(--text-secondary);
        }
        .rp-hbtn:hover{
          background:var(--hover-bg);
          border-color:transparent;
          color:var(--primary);
        }
        .rp-hbtn.on{
          background:var(--primary-soft);
          border-color:transparent;
          color:var(--primary);
        }
        .rp-hbtn.night{
          background:var(--primary-soft);
          border-color:transparent;
          color:var(--primary);
        }

        /* Carbon ledger: ruled columns, no dark dashboard */
        .rp-carbon{
          display:grid;
          grid-template-columns:repeat(3,1fr);
          gap:0;
          background:transparent;
          border-top:1px solid var(--border-color);
          border-bottom:1px solid var(--border-color);
          border-radius:0;
          padding:10px 0 8px;
          overflow:visible;
        }
        .rp-carbon::after{display:none;}
        .rp-cs{
          flex:none;
          text-align:left;
          padding:0 0 0 12px;
          border-left:1px solid var(--border-color);
          min-width:0;
        }
        .rp-cs:first-child{padding-left:0;border-left:0;}
        .rp-cv{
          display:block;
          font-family:'Outfit',sans-serif;
          font-size:1.05rem;
          font-weight:600;
          color:var(--text-primary);
          letter-spacing:-0.02em;
          line-height:1.05;
          font-variant-numeric:tabular-nums;
        }
        .rp-cl{
          display:block;
          font-size:0.68rem;
          color:var(--text-muted);
          letter-spacing:0.01em;
          margin-top:3px;
          font-weight:500;
        }
        .rp-cdv{display:none;}
        .rp-cgoal{color:var(--primary);}
        .rp-cbar-wrap{
          grid-column:1 / -1;
          position:relative;
          height:2px;
          margin-top:9px;
          background:var(--border-color);
        }
        .rp-cbar{
          height:100%;
          width:100%;
          background:var(--primary);
          transform-origin:left;
          transition:transform 0.8s ease;
        }

        /* Tabs */
        .rp-tabs{
          display:flex;
          gap:18px;
          margin:0 16px;
          border-bottom:1px solid var(--border-color);
          flex-shrink:0;
        }
        .rp-tab{
          position:relative;
          border:0;
          background:none;
          padding:9px 0 10px;
          margin-bottom:-1px;
          border-bottom:2px solid transparent;
          color:var(--text-muted);
          font-family:inherit;
          font-size:0.76rem;
          font-weight:500;
          cursor:pointer;
          transition:color 0.15s ease,border-color 0.15s ease;
        }
        .rp-tab:hover{color:var(--text-primary);}
        .rp-tab.active{
          color:var(--text-primary);
          border-bottom-color:var(--primary);
          font-weight:600;
        }

        /* Search */
        .rp-search{
          margin:14px 16px 0;
          background:var(--bg-card);
          border:1px solid var(--border-color);
          border-radius:12px;
          box-shadow:none;
        }
        .rp-search-head{
          padding:14px 14px 2px;
          display:flex;
          align-items:baseline;
          justify-content:space-between;
          gap:10px;
        }
        .rp-search-title{
          font-family:'Newsreader',Georgia,serif;
          font-size:1.22rem;
          font-weight:600;
          letter-spacing:-0.02em;
          color:var(--text-primary);
        }
        .rp-search-kicker{
          font-size:0.68rem;
          font-weight:600;
          letter-spacing:0.01em;
          color:var(--text-muted);
        }
        .rp-origin-prompt{
          display:flex;
          align-items:center;
          gap:10px;
          flex-wrap:wrap;
          margin:2px 12px 6px;
          padding:10px 12px;
          background:var(--primary-soft,#eaf1eb);
          border:1px solid rgba(74,124,89,0.22);
          border-left:3px solid var(--primary,#4A7C59);
          border-radius:9px;
          font-size:0.74rem;
          line-height:1.4;
          color:var(--text-secondary,#4b5563);
        }
        .rp-origin-prompt > span{flex:1 1 150px;min-width:0;}
        .rp-origin-prompt-btn{
          flex-shrink:0;
          border:0;
          border-radius:7px;
          padding:7px 10px;
          background:var(--primary,#4A7C59);
          color:var(--text-inverse,#fff);
          font-family:inherit;
          font-size:0.7rem;
          font-weight:600;
          cursor:pointer;
          transition:background-color 0.15s ease;
        }
        .rp-origin-prompt-btn:hover{background:var(--primary-hover,#3d684a);}
        .rp-origin-prompt-btn:focus-visible{outline:2px solid var(--primary);outline-offset:2px;}
        .rp-modes{
          display:grid;
          grid-template-columns:repeat(3,minmax(0,1fr));
          gap:6px;
          padding:12px 12px 4px;
        }
        .rp-mode{
          height:46px;
          border:1px solid rgba(74,124,89,0.24);
          border-radius:11px;
          background:var(--primary-soft);
          color:var(--primary);
          display:flex;
          align-items:center;
          justify-content:center;
          gap:6px;
          font-family:inherit;
          font-size:0.8rem;
          font-weight:600;
          cursor:pointer;
          transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease,box-shadow 0.15s ease;
          min-width:0;
        }
        .rp-mode:hover{
          border-color:var(--primary);
          background:rgba(74,124,89,0.16);
          color:var(--primary);
        }
        .rp-mode.on{
          background:var(--primary);
          border-color:var(--primary);
          color:var(--text-inverse);
          font-weight:600;
          box-shadow:0 8px 18px -14px rgba(74,124,89,0.85);
        }
        .rp-mode svg{flex-shrink:0;}
        .rp-sfoot{padding:10px 12px 12px;gap:6px;}
        .rp-swap{
          width:38px;height:44px;border-radius:7px;border:1px solid var(--border-color);
          background:var(--bg-primary);color:var(--text-secondary);
        }
        .rp-swap:hover:not(:disabled){
          border-color:var(--primary);color:var(--primary);
          background:var(--hover-bg);transform:none;
        }
        .rp-clear{
          height:44px;padding:0 10px;border-radius:7px;
          border:1px solid var(--border-color);
          background:var(--bg-primary);color:var(--text-secondary);
        }
        .rp-clear:hover{background:var(--hover-bg);color:var(--text-primary);}
        .rp-find{
          height:48px;border-radius:10px;
          background:var(--primary);
          color:var(--text-inverse,#fff);font-size:0.86rem;font-weight:600;
          box-shadow:none;
        }
        .rp-find:hover:not(:disabled){
          background:var(--primary-hover);
          box-shadow:none;transform:none;
        }

        /* Scroll */
        .rp-scroll{scrollbar-color:var(--border-color) transparent;}

        /* Mode strip - one tab per mode the server actually returned */
        .rp-mode-strip{
          display:flex;align-items:stretch;
          margin:0 16px;
          border-bottom:1px solid var(--border-color);
          position:sticky;top:0;z-index:4;
          background:var(--bg-primary);
        }
        .rp-mode-tab{
          flex:1 1 0;min-width:0;
          display:flex;flex-direction:column;align-items:center;gap:3px;
          padding:10px 2px 8px;
          border:0;border-bottom:2px solid transparent;
          background:none;color:var(--text-muted);
          font-family:inherit;cursor:pointer;
          transition:color 0.15s ease,border-color 0.15s ease;
        }
        .rp-mode-tab:hover{color:var(--text-primary);}
        .rp-mode-tab.on{color:var(--text-primary);border-bottom-color:var(--primary);}
        .rp-mode-tab-ico{display:flex;color:var(--cc,var(--primary));opacity:0.55;}
        .rp-mode-tab.on .rp-mode-tab-ico{opacity:1;}
        .rp-mode-tab-label{font-size:0.7rem;font-weight:500;line-height:1;}
        .rp-mode-tab.on .rp-mode-tab-label{font-weight:600;}
        .rp-mode-tab-time{font-size:0.62rem;font-variant-numeric:tabular-nums;line-height:1;white-space:nowrap;}
        .rp-mode-tab.on .rp-mode-tab-time{color:var(--primary);font-weight:600;}

        /* Route cards */
        .rp-cards{padding:12px 16px 22px;gap:10px;}
        .rp-card{
          background:var(--bg-card);
          border:1px solid var(--border-color);
          border-radius:12px;
          padding:14px 15px;
          box-shadow:none;
          overflow:visible;
        }
        .rp-card:focus-visible{outline:2px solid var(--primary);outline-offset:2px;}
        .rp-card::before{display:none;}
        .rp-card:hover{
          background:var(--bg-card);
          border-color:color-mix(in srgb,var(--cc,var(--primary)) 40%,var(--border-color));
          box-shadow:none;
        }
        .rp-card.sel{
          background:var(--bg-card);
          border-color:var(--primary);
          box-shadow:none;
        }
        .rp-card-head{display:flex;align-items:flex-start;gap:11px;margin-bottom:0;}
        .rp-card-ico{
          width:36px;height:36px;border-radius:8px;
          background:transparent;border:0;
          color:var(--cc,var(--primary));
          display:flex;align-items:center;justify-content:center;
          padding:0;flex-shrink:0;
        }
        .rp-card:hover .rp-card-ico,.rp-card.sel .rp-card-ico{transform:none;}
        .rp-card-title{gap:6px;margin-bottom:1px;}
        .rp-card-name{font-size:0.96rem;font-weight:600;letter-spacing:-0.01em;}
        .rp-card-sub{font-size:0.7rem;color:var(--text-muted);line-height:1.35;}
        .rp-badge{
          display:inline-flex;align-items:center;
          font-size:0.66rem;font-weight:600;
          letter-spacing:0.01em;
          padding:2px 6px;border-radius:4px;border:1px solid;
          white-space:nowrap;
        }
        .rp-badge.eco{
          background:var(--primary-soft);
          border-color:color-mix(in srgb,var(--primary) 26%,transparent);
          color:var(--primary);
        }
        .rp-badge.fast{
          background:var(--bg-primary);
          border-color:var(--border-color);
          color:var(--text-secondary);
        }
        .rp-card-duration{
          margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:1px;
          flex-shrink:0;padding-left:8px;
        }
        .rp-card-duration strong{
          font-family:'Newsreader',Georgia,serif;
          font-size:1.28rem;font-weight:500;line-height:1;
          letter-spacing:-0.03em;color:var(--text-primary);
          font-variant-numeric:tabular-nums;white-space:nowrap;
        }
        .rp-card-duration em{
          font-style:normal;font-size:0.58rem;font-weight:500;
          color:var(--text-muted);white-space:nowrap;
        }
        .rp-card-duration span{font-size:0.62rem;color:var(--text-muted);font-weight:500;}
        .rp-card-metrics{
          display:grid;grid-template-columns:repeat(3,minmax(0,1fr));
          margin-top:12px;padding-top:10px;
          border-top:1px solid var(--border-color);
        }
        .rp-card-metrics > div{
          display:flex;flex-direction:column;gap:2px;
          padding-left:11px;border-left:1px solid var(--border-color);
          min-width:0;
        }
        .rp-card-metrics > div:first-child{padding-left:0;border-left:0;}
        .rp-card-metrics span{
          font-size:0.68rem;font-weight:600;letter-spacing:0.01em;
          color:var(--text-muted);
        }
        .rp-card-metrics strong{
          font-size:0.8rem;font-weight:600;color:var(--text-primary);
          font-variant-numeric:tabular-nums;white-space:nowrap;
        }
        .rp-card-detail{
          margin-top:12px;padding-top:10px;
          border-top:1px dashed var(--border-color);
        }
        .rp-card-detail-row{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:0.7rem;color:var(--text-muted);}
        .rp-card-detail-row strong{color:var(--text-primary);font-weight:600;}
        .rp-card-transit{
          display:flex;align-items:center;gap:6px;
          margin-top:8px;font-size:0.72rem;font-weight:500;
          color:var(--cc,var(--primary));
          line-height:1.4;
        }
        .rp-card-transit.muted{color:var(--text-muted);font-weight:400;}
        .rp-card-transit svg{flex-shrink:0;}
        .rp-card-actions{display:flex;gap:8px;margin-top:12px;}
        .rp-go{
          height:42px;border-radius:7px;border:none;
          background:var(--primary);color:var(--text-inverse,#fff);
          font-size:0.8rem;font-weight:600;
          box-shadow:none;
        }
        .rp-go:hover{background:var(--primary-hover);box-shadow:none;transform:none;}
        .rp-dir-btn{
          height:42px;border-radius:7px;
          border:1px solid var(--border-color);
          background:var(--bg-primary);color:var(--text-primary);
          font-size:0.8rem;font-weight:500;
        }
        .rp-dir-btn:hover{
          border-color:var(--primary);color:var(--primary);
          background:var(--hover-bg);transform:none;
        }
        .rp-save{
          width:42px;height:42px;border-radius:7px;
          border:1px solid var(--border-color);
          background:var(--bg-primary);color:var(--text-secondary);
        }
        .rp-save:hover{border-color:var(--primary);color:var(--primary);background:var(--hover-bg);}
        .rp-save.ok{border-color:var(--primary);color:var(--primary);background:var(--primary-soft);}

        /* Same-mode alternatives */
        .rp-alt-row{
          display:flex;gap:6px;overflow-x:auto;
          padding:12px 16px 0;scrollbar-width:none;
        }
        .rp-alt-row::-webkit-scrollbar{display:none;}
        .rp-alt-tab{
          flex:0 0 auto;padding:5px 9px;border-radius:6px;
          border:1px solid var(--border-color);background:transparent;
          color:var(--text-secondary);font-family:inherit;
          font-size:0.7rem;font-weight:500;cursor:pointer;
          white-space:nowrap;
        }
        .rp-alt-tab:hover{color:var(--text-primary);border-color:var(--text-muted);}
        .rp-alt-tab.on{background:var(--primary-soft);border-color:var(--primary);color:var(--primary);font-weight:600;}
        .rp-alt-tab em{font-style:normal;color:var(--text-muted);font-weight:400;margin-left:4px;}

        /* Directions */
        .rp-dir{background:var(--bg-primary);}
        .rp-dir-head{
          padding:16px 16px 12px;
          background:var(--bg-primary);
          border-bottom:1px solid var(--border-color);
        }
        .rp-dir-top-bar{gap:10px;margin-bottom:12px;align-items:flex-start;}
        .rp-dir-back-inline{
          height:auto;padding:0;border:0;background:none;
          border-radius:0;color:var(--text-secondary);
          font-size:0.7rem;font-weight:500;gap:4px;
        }
        .rp-dir-back-inline:hover{background:none;border:0;color:var(--primary);}
        .rp-dir-sum{gap:10px;align-items:flex-start;}
        .rp-dir-mode-ico{
          width:34px;height:34px;border-radius:7px;
          background:var(--primary-soft);color:var(--cc,var(--primary));
          border:1px solid color-mix(in srgb,var(--cc,var(--primary)) 18%,transparent);
        }
        .rp-dir-title{
          font-family:'Newsreader',Georgia,serif;
          font-size:1.06rem;font-weight:600;letter-spacing:-0.015em;
          white-space:normal;line-height:1.25;
        }
        .rp-dir-meta{gap:0;margin-top:4px;font-size:0.7rem;color:var(--text-muted);}
        .rp-dir-meta-pill{
          background:transparent;border:0;border-radius:0;padding:0;
          font-size:0.7rem;font-weight:500;color:var(--text-muted);
        }
        .rp-dir-meta-pill + .rp-dir-meta-pill::before{content:'·';margin:0 6px;color:var(--border-color);}
        .rp-dir-meta-pill.eco{background:transparent;border:0;color:var(--primary);}
        .rp-dir-btns{gap:8px;}
        .rp-dir-note{
          padding:10px 12px;
          border:1px solid var(--border-color);border-radius:8px;
          background:var(--bg-card);
        }
        .rp-dir-note-title{
          font-size:0.68rem;font-weight:600;letter-spacing:0.01em;
          color:var(--text-muted);
        }
        .rp-dir-note p{
          margin:5px 0 0;font-size:0.72rem;line-height:1.5;
          color:var(--text-secondary);
        }
        .rp-btn-go{
          height:42px;border-radius:7px;background:var(--primary);
          color:var(--text-inverse,#fff);
          font-size:0.8rem;font-weight:600;box-shadow:none;
        }
        .rp-btn-go:hover{background:var(--primary-hover);box-shadow:none;transform:none;}
        .rp-btn-stop{
          height:42px;border-radius:7px;
          background:transparent;border:1px solid color-mix(in srgb,var(--red,#B91C1C) 35%,transparent);
          color:var(--red,#B91C1C);font-size:0.78rem;font-weight:600;
        }
        .rp-btn-stop:hover{background:color-mix(in srgb,var(--red,#B91C1C) 7%,transparent);}
        .rp-nav-prog{margin-top:10px;gap:8px;}
        .rp-npbar{height:3px;background:var(--border-color);border:0;border-radius:999px;}
        .rp-npfill{background:var(--primary);border-radius:999px;}
        .rp-nptxt{font-size:0.64rem;color:var(--text-muted);font-variant-numeric:tabular-nums;}

        .rp-steps{padding:4px 16px 24px;}
        .rp-step{
          gap:12px;padding:13px 4px;border-radius:0;
          border-bottom:1px solid color-mix(in srgb,var(--border-color) 65%,transparent);
          margin-bottom:0;
        }
        .rp-step:hover{background:transparent;}
        .rp-step.on{background:transparent;box-shadow:none;}
        .rp-step:not(:last-child)::after{display:none;}
        .rp-step-ico{
          width:30px;height:30px;border-radius:50%;
          background:var(--bg-card);border:1px solid var(--border-color);
          color:var(--text-secondary);
        }
        .rp-step.on .rp-step-ico{
          background:var(--primary);border-color:var(--primary);
          color:var(--text-inverse,#fff);box-shadow:none;
        }
        .rp-step.on .rp-step-inst{color:var(--primary);}
        .rp-step-body{padding-top:2px;}
        .rp-step-inst{font-size:0.86rem;font-weight:500;line-height:1.45;}
        .rp-step-road{display:block;font-size:0.68rem;color:var(--text-muted);margin-top:3px;font-weight:400;}
        .rp-step-dist{font-size:0.67rem;color:var(--text-muted);margin-top:4px;gap:6px;}
        .rp-step-dist-badge{
          background:transparent;border:0;border-radius:0;padding:0;
          font-size:0.67rem;font-weight:600;color:var(--text-secondary);
        }
        .rp-step-arrive{opacity:1;cursor:default;border-bottom:0;}
        .rp-step-arrive:hover{background:transparent;}
        .rp-step-arrive.on{background:transparent;}

        /* Transit journey */
        .rp-transit{padding:14px 16px 24px;overflow-y:auto;flex:1;}
        .rp-transit-pending{
          display:flex;align-items:center;gap:9px;
          margin:14px 16px;padding:12px;
          border:1px solid var(--border-color);border-radius:8px;
          background:var(--bg-card);font-size:0.76rem;color:var(--text-secondary);
        }
        .rp-transit-pending-mark{
          width:7px;height:7px;border-radius:50%;background:var(--primary);
          animation:impactPulse 2.8s ease-in-out infinite;flex-shrink:0;
        }
        .rp-transit-summary{
          display:grid;grid-template-columns:repeat(3,minmax(0,1fr));
          border-top:1px solid var(--border-color);
          border-bottom:1px solid var(--border-color);
          padding:9px 0;margin-bottom:16px;
        }
        .rp-transit-summary-cell{padding-left:12px;border-left:1px solid var(--border-color);min-width:0;}
        .rp-transit-summary-cell:first-child{padding-left:0;border-left:0;}
        .rp-transit-summary-cell span{
          display:block;font-size:0.68rem;font-weight:600;letter-spacing:0.01em;
          color:var(--text-muted);
        }
        .rp-transit-summary-cell strong{
          display:block;margin-top:3px;
          font-family:'Newsreader',Georgia,serif;
          font-size:1.08rem;font-weight:600;letter-spacing:-0.02em;
          color:var(--text-primary);font-variant-numeric:tabular-nums;
        }
        .rp-tlegs{display:flex;flex-direction:column;}
        .rp-tleg{display:flex;gap:11px;}
        .rp-tleg-rail{width:26px;display:flex;flex-direction:column;align-items:center;flex-shrink:0;}
        .rp-tleg-node{
          width:26px;height:26px;border-radius:50%;
          border:1px solid var(--border-color);background:var(--bg-card);
          color:var(--text-secondary);display:flex;align-items:center;justify-content:center;
          flex-shrink:0;
        }
        .rp-tleg-node.bus{background:var(--primary);border-color:var(--primary);color:var(--text-inverse,#fff);}
        .rp-tleg-node.end{border-radius:6px;}
        .rp-tleg-line{flex:1;width:1px;background:var(--border-color);min-height:22px;}
        .rp-tleg-body{flex:1;min-width:0;padding-bottom:20px;}
        .rp-tleg-kicker{
          font-size:0.68rem;font-weight:600;letter-spacing:0.02em;
          color:var(--text-muted);
        }
        .rp-tleg-body h4{
          margin:3px 0 2px;font-size:0.88rem;font-weight:600;
          line-height:1.35;color:var(--text-primary);letter-spacing:-0.01em;
        }
        .rp-tleg-arrow{color:var(--text-muted);font-weight:400;margin:0 2px;}
        .rp-tleg-meta{font-size:0.68rem;color:var(--text-muted);font-variant-numeric:tabular-nums;}
        .rp-tleg-body p{
          margin:6px 0 0;font-size:0.75rem;line-height:1.5;
          color:var(--text-secondary);
        }
        .rp-tleg-service{
          display:flex;gap:16px;margin-top:9px;padding:8px 10px;
          border:1px solid var(--border-color);border-radius:7px;
          background:var(--bg-card);
        }
        .rp-tleg-service > div{display:flex;flex-direction:column;gap:1px;}
        .rp-tleg-service span{
          font-size:0.66rem;font-weight:600;letter-spacing:0.01em;
          color:var(--text-muted);
        }
        .rp-tleg-service strong{
          font-size:0.72rem;font-weight:600;color:var(--text-primary);
          font-variant-numeric:tabular-nums;
        }
        .rp-tleg-service-note{
          margin:8px 0 0;font-size:0.66rem;line-height:1.45;
          color:var(--text-muted);
        }
        .rp-walk-list{
          list-style:none;margin:9px 0 0;padding:8px 10px;
          border:1px solid var(--border-color);border-radius:7px;
          background:var(--bg-card);
          display:flex;flex-direction:column;gap:6px;
        }
        .rp-walk-list li{
          display:flex;align-items:baseline;justify-content:space-between;gap:10px;
          font-size:0.7rem;line-height:1.4;color:var(--text-secondary);
        }
        .rp-walk-list li em{
          font-style:normal;color:var(--text-muted);
          font-size:0.64rem;white-space:nowrap;font-variant-numeric:tabular-nums;
        }
        .rp-walk-note{
          margin:9px 0 0;padding:8px 10px;
          border:1px solid var(--border-color);border-radius:7px;
          background:var(--bg-card);
          font-size:0.7rem;line-height:1.5;color:var(--text-secondary);
        }
        .rp-transit-unavailable{
          margin:0 0 14px;padding:16px;
          border:1px solid var(--border-color);border-radius:10px;
          background:var(--bg-card);
        }
        .rp-transit-unavailable-kicker{
          font-size:0.68rem;font-weight:600;letter-spacing:0.02em;
          color:var(--text-muted);
        }
        .rp-transit-unavailable h4{
          margin:4px 0 6px;
          font-family:'Newsreader',Georgia,serif;
          font-size:1.12rem;font-weight:600;letter-spacing:-0.015em;
          color:var(--text-primary);
        }
        .rp-transit-unavailable p{
          margin:0;font-size:0.76rem;line-height:1.55;color:var(--text-secondary);
        }
        .rp-transit-facts{
          display:flex;flex-direction:column;gap:5px;
          margin-top:10px;padding-top:10px;
          border-top:1px solid var(--border-color);
          font-size:0.7rem;line-height:1.45;color:var(--text-secondary);
        }
        .rp-transit-facts strong{color:var(--text-primary);font-weight:600;}
        .rp-transit-note{
          margin:0;padding-top:11px;border-top:1px dashed var(--border-color);
          font-size:0.66rem;line-height:1.55;color:var(--text-muted);
        }

        /* Weather */
        .rp-wx{
          margin:0 16px 14px;padding:10px 12px;
          background:var(--bg-card);
          border:1px solid var(--border-color);
          border-radius:8px;color:var(--text-primary);
        }
        .rp-wx-temp{font-family:'Newsreader',Georgia,serif;font-weight:600;}

        /* Empty */
        .rp-empty{padding:44px 24px;gap:12px;color:var(--text-muted);}
        .rp-empty-ico{opacity:1;display:flex;}
        .rp-empty-title{
          font-family:'Newsreader',Georgia,serif;
          font-size:1.15rem;font-weight:600;color:var(--text-primary);
        }
        .rp-empty-sub{font-size:0.78rem;line-height:1.55;max-width:240px;}

        /* Map controls */
        .rp-map-area{background:#E7E3DA;}
        .rp-map-ctrl{bottom:24px;right:16px;gap:5px;}
        .rp-map-btn{
          width:40px;height:40px;border-radius:7px;
          border:1px solid var(--border-color);
          background:var(--bg-card);color:var(--text-primary);
          box-shadow:0 2px 6px rgba(28,40,31,0.10);
          position:relative;
        }
        .rp-map-badge{
          position:absolute;top:5px;right:5px;width:5px;height:5px;
          border-radius:50%;background:var(--primary);
        }
        .rp-map-btn:hover{
          transform:none;box-shadow:0 2px 8px rgba(28,40,31,0.14);
          border-color:var(--primary);color:var(--primary);
        }
        .rp-map-btn:active{transform:none;}
        .rp-map-btn.on{
          background:var(--primary-soft);color:var(--primary);
          border-color:var(--primary);
        }
        .rp-map-btn.night{background:var(--bg-card);color:var(--primary);border-color:var(--primary);}
        .rp-map-group{
          display:flex;flex-direction:column;gap:2px;
          padding-top:5px;margin-top:2px;border-top:1px solid var(--border-color);
        }
        .rp-layer-panel{
          position:absolute;right:calc(100% + 10px);bottom:0;
          width:208px;padding:6px;
          background:var(--bg-card);border:1px solid var(--border-color);
          border-radius:10px;box-shadow:0 10px 28px rgba(28,40,31,0.16);
          z-index:30;
        }
        .rp-layer-title{
          padding:6px 9px 7px;font-size:0.68rem;font-weight:600;
          letter-spacing:0.02em;color:var(--text-muted);
        }
        .rp-layer-option{
          display:flex;align-items:center;justify-content:space-between;
          gap:10px;width:100%;padding:8px 9px;
          border:0;border-radius:6px;background:none;
          font-family:inherit;text-align:left;color:var(--text-primary);
          font-size:0.76rem;font-weight:500;cursor:pointer;
        }
        .rp-layer-option:hover{background:var(--hover-bg);}
        .rp-layer-option small{
          display:block;font-size:0.62rem;font-weight:400;
          color:var(--text-muted);margin-top:1px;
        }
        .rp-layer-switch{
          position:relative;width:28px;height:16px;border-radius:999px;
          background:var(--border-color);flex-shrink:0;transition:background 0.15s ease;
        }
        .rp-layer-switch::after{
          content:'';position:absolute;top:2px;left:2px;
          width:12px;height:12px;border-radius:50%;background:#fff;
          transition:transform 0.15s ease;
        }
        .rp-layer-switch.on{background:var(--primary);}
        .rp-layer-switch.on::after{transform:translateX(12px);}

        /* Floating map chrome */
        .rp-traffic-legend{
          background:var(--bg-card);border:1px solid var(--border-color);
          border-radius:8px;box-shadow:0 2px 8px rgba(28,40,31,0.08);
        }
        .rp-traffic-legend-title{color:var(--text-muted);font-size:0.56rem;letter-spacing:0.1em;}
        .rp-dest-banner{
          background:var(--text-primary);border:0;border-radius:8px;
          box-shadow:0 8px 24px rgba(0,0,0,0.18);
          font-weight:500;
        }
        .rp-toast{border-radius:8px;box-shadow:0 8px 26px rgba(0,0,0,0.22);font-weight:500;}

        /* Modal: flat, no gradient CTA */
        .rp-overlay{background:rgba(17,23,20,0.52);}
        .rp-modal{border-radius:14px;box-shadow:0 18px 50px rgba(17,23,20,0.24);}
        .rp-modal-ok{
          background:var(--primary);color:var(--text-inverse,#fff);border-radius:7px;
          box-shadow:none;font-weight:600;
        }
        .rp-modal-ok:hover:not(:disabled){background:var(--primary-hover);box-shadow:none;transform:none;}
        .rp-modal-cancel{border-radius:7px;font-weight:500;}
        .rp-mode-btn{border-radius:9px;border:1px solid var(--border-color);background:var(--bg-primary);}
        .rp-mode-btn:hover{transform:none;box-shadow:none;background:var(--hover-bg);}
        .rp-mode-btn.on{border-color:var(--mc);background:var(--bg-card);box-shadow:none;}

        @media(max-width:900px){
          /* ── Mobile bottom-sheet pattern ──
             Sidebar becomes a bottom-anchored sheet with 3 snap points:
               peek: ~130px (search box + active route summary only)
               half: ~50vh (route cards / search results)
               full: ~92vh (directions step list)
             Drag the handle to snap. Tap the handle to cycle.
             Map fills the rest of the screen above the sheet. */
          .rp-shell{flex-direction:column;height:calc(100vh - 60px);width:100%;position:relative;overflow:hidden;}
          .rp-sidebar{
            position:absolute; bottom:0; left:0; right:0;
            width:100%!important; min-width:unset;
            max-height:92vh; overflow-y:auto; overflow-x:hidden;
            -webkit-overflow-scrolling:touch;
            border-right:none; border-top:1.5px solid var(--border-color);
            border-radius:24px 24px 0 0;
            box-shadow:0 -8px 30px rgba(0,0,0,0.10);
            flex-shrink:0; background:var(--bg-primary, #FBF9F4);
            transition:transform 0.32s cubic-bezier(0.16,1,0.3,1), max-height 0.32s cubic-bezier(0.16,1,0.3,1);
            z-index:30;
            padding-bottom:env(safe-area-inset-bottom, 8px);
          }
          /* Snap heights */
          .rp-sidebar.rp-sheet-peek{ max-height:130px; }
          .rp-sidebar.rp-sheet-half{ max-height:50vh; }
          .rp-sidebar.rp-sheet-full{ max-height:92vh; }
          /* In peek mode, hide non-essential sections so the search box stays visible */
          .rp-sidebar.rp-sheet-peek .rp-cards,
          .rp-sidebar.rp-sheet-peek .rp-scroll > *:not(.rp-search),
          .rp-sidebar.rp-sheet-peek .rp-departure-wrap,
          .rp-sidebar.rp-sheet-peek .rp-dir-list,
          .rp-sidebar.rp-sheet-peek .rp-mode-strip{ display:none; }
          /* Hide desktop-only header chrome on mobile */
          .rp-sidebar.dir-mode{ max-height:92vh; }
          .rp-logo{display:none;}
          .rp-header{display:none;}
          .rp-carbon{display:none;}
          .rp-empty{display:none;}
          .rp-departure-wrap{display:none;}
          .rp-search{margin:6px 10px 6px;border-radius:16px;background:var(--bg-secondary, #FFFFFF);box-shadow:0 2px 10px rgba(0,0,0,0.04);}
          .rp-srow{min-height:40px;padding:0 10px;}
          .rp-mode-strip{margin:0 10px;}
          .rp-mode-tab{padding:8px 2px 7px;}
          .rp-cards{padding:8px 10px 12px;gap:8px;}
          .rp-map-area{flex:1;min-height:0;height:100%;width:100%;position:relative;}
          .rp-map-ctrl{bottom:${isNavigating?'90px':'16px'};right:12px;gap:6px;z-index:20;}
          .rp-map-btn{width:38px;height:38px;border-radius:12px;}
          .rp-resizer{display:none;}
          .rp-dir-head{padding:8px 10px 6px;}
          .rp-dir-top-bar{margin-bottom:6px;}
          .rp-step{padding:8px 10px;gap:8px;}
          .rp-step-ico{width:28px;height:28px;}
          .rp-step-inst{font-size:12px;}
          .rp-dir-title{font-size:12px;}

          /* Bottom-sheet drag handle - visible only on mobile */
          .rp-sheet-handle{
            display:flex; align-items:center; justify-content:center;
            padding:10px 0 6px; cursor:grab;
            position:sticky; top:0; z-index:5;
            background:var(--bg-primary, #FBF9F4);
            border-radius:24px 24px 0 0;
          }
          .rp-sheet-handle:active{ cursor:grabbing; }
          .rp-sheet-handle-bar{
            width:40px; height:4px; border-radius:2px;
            background:var(--border-color, #cbd5e1);
            transition:background 0.15s ease;
          }
          .rp-sheet-handle:hover .rp-sheet-handle-bar{ background:var(--text-secondary, #5F7163); }
        }
        /* Hide the drag handle on desktop */
        @media(min-width:901px){
          .rp-sheet-handle{display:none;}
        }
      `}</style>

      <div className="rp-shell">

        {/* ═══ SIDEBAR ═══
            On desktop: standard left sidebar (resizable).
            On mobile: becomes a bottom-sheet with 3 snap points (peek/half/full)
            controlled by sheetSnap state + touch drag on the handle. */}
        {!isNavigating && (
          <aside
            ref={sheetRef}
            className={`rp-sidebar rp-sheet-${sheetSnap} ${panel === 'directions' ? 'dir-mode' : ''}`}
            style={{ width: sidebarWidth }}
          >

          {/* Mobile bottom-sheet drag handle (hidden on desktop) */}
          <div
            className="rp-sheet-handle"
            onTouchStart={onSheetTouchStart}
            onTouchMove={onSheetTouchMove}
            onTouchEnd={onSheetTouchEnd}
            onClick={() => {
              // Tap cycles to the next snap point
              const order = ['peek', 'half', 'full'];
              const idx = order.indexOf(sheetSnap);
              setSheetSnap(order[(idx + 1) % order.length]);
            }}
            role="button"
            aria-label={`Sheet at ${sheetSnap} - tap to expand`}
          >
            <div className="rp-sheet-handle-bar" />
          </div>

          {/* Header */}
          <div className="rp-header">
            <div className="rp-hrow">
              <div className="rp-logo">
                <span className="rp-logo-name">
                  Route planner
                </span>
              </div>
              <button className={`rp-hbtn ${voiceOn?'on':''}`} onClick={()=>setVoiceOn(v=>!v)} title="Toggle voice guidance (V)" aria-pressed={voiceOn}>
                {voiceOn
                  ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
                  : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
                }
              </button>
              <button className="rp-hbtn" onClick={()=>setShowReport(true)} title="Weekly eco report">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>
                </svg>
              </button>
              <button className="rp-hbtn" onClick={()=>setShowShortcuts(true)} title="Keyboard shortcuts (?)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="4" width="20" height="16" rx="4"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M9 16h6"/>
                </svg>
              </button>
            </div>
            <div className="rp-carbon">
              <div className="rp-cs"><span className="rp-cv">{carbon.today.toFixed(1)}</span><span className="rp-cl">Today kg</span></div>
              <div className="rp-cdv"/>
              <div className="rp-cs"><span className="rp-cv">{carbon.month.toFixed(1)}</span><span className="rp-cl">Month kg</span></div>
              <div className="rp-cdv"/>
              <div className="rp-cs"><span className="rp-cv rp-cgoal">{carbon.pct.toFixed(0)}%</span><span className="rp-cl">Goal</span></div>
              <div className="rp-cbar-wrap"><div className="rp-cbar" style={{transform:`scaleX(${(carbon.pct || 0) / 100})`}}/></div>
            </div>

            {!routes.length && (
              <div className="rp-tabs" role="tablist" aria-label="Planner views">
                {[
                  { id: 'search', label: 'Plan' },
                  { id: 'recent', label: 'Recent' },
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={sidebarTab === t.id}
                    className={`rp-tab ${sidebarTab === t.id ? 'active' : ''}`}
                    onClick={() => setSidebarTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Active Search Summary Pill vs Tab Content */}
          {searchCollapsed && (routes.length > 0 || origin || destination) ? (
            <div style={{ padding: '12px 16px 4px', flexShrink: 0 }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                paddingBottom: 10,
                borderBottom: '1px solid var(--border-color)',
              }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '0.02em' }}>
                    Route query
                  </div>
                  <div className="rp-query-summary" style={{ fontFamily: "'Newsreader', Georgia, serif", fontSize: '0.98rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
                    {origin?.name?.split(',')[0] || 'Start'} → {destination?.name?.split(',')[0] || 'Destination'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchCollapsed(false)}
                  style={{
                    padding: '6px 11px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color)',
                    background: 'transparent',
                    color: 'var(--text-secondary)',
                    fontSize: '0.7rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    fontFamily: 'inherit'
                  }}
                >
                  Edit
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* TAB 1: Route Engine */}
              {sidebarTab === 'search' && (
                <>
                  <div className="rp-departure-wrap">
                    <DepartureTime value={departureTime} onChange={setDepartureTime}/>
                  </div>

                  <div style={{padding:'0 0 4px',flexShrink:0}}>
                    {/* ── One-box search ──
                        Replaces the old 2-MapboxGeocoder setup that poked the DOM
                        directly. Now a single React-controlled input handles both
                        origin and destination, with Home/Work/Recent shortcuts. */}
                    <div className="rp-search">
                      <div className="rp-search-head">
                        <span className="rp-search-title">{origin ? (destination ? 'Route' : 'Where to?') : 'Where from?'}</span>
                        <span className="rp-search-kicker">Compare modes</span>
                      </div>

                      {/* The new single SearchBox */}
                      <div style={{ padding: '4px 12px 12px' }}>
                        <SearchBox
                          origin={origin}
                          setOrigin={(p) => {
                            setOrigin(p);
                            if (p) placePin('origin', p.coordinates);
                          }}
                          destination={destination}
                          setDestination={(p) => {
                            setDestination(p);
                            if (p) placePin('dest', p.coordinates);
                          }}
                          onPlacePin={(type, coords) => {
                            if (!coords) {
                              // clear
                              const ref = type === 'origin' ? originMarker : destMarker;
                              if (ref.current) { ref.current.remove(); ref.current = null; }
                            } else {
                              placePin(type, coords);
                            }
                          }}
                          onRouteReady={(place) => {
                            // Auto-trigger route planning when destination is set.
                            // Pass the place explicitly so the callback doesn't
                            // read a stale destination from the previous render.
                            setTimeout(() => planRoute(place), 50);
                          }}
                          onSwap={() => swap()}
                          mapCenter={map.current ? map.current.getCenter() : { lng: 77.209, lat: 28.6139 }}
                          getMapCenter={() => (map.current ? map.current.getCenter() : null)}
                          onUseCurrentLocation={handleGpsClick}
                        />
                      </div>

                      {originPrompt && destination && !origin && (
                        <div className="rp-origin-prompt" role="status">
                          <span>Destination set. Choose a starting point to plan this route.</span>
                          <button type="button" className="rp-origin-prompt-btn" onClick={useCurrentLocationAsOrigin}>
                            Use current location
                          </button>
                        </div>
                      )}

                      {/* Mode selector - multi-select, one required */}
                      <div className="rp-modes" role="group" aria-label="Travel modes">
                        {PLANNING_MODES.map((modeId) => {
                          const mode = MODE_META[modeId];
                          const isSelected = modes.includes(modeId);
                          return (
                            <button
                              key={modeId}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => {
                                setModes(prev => {
                                  if (prev.includes(modeId)) {
                                    if (prev.length === 1) return prev;
                                    return prev.filter(x => x !== modeId);
                                  } else {
                                    return [...prev, modeId];
                                  }
                                });
                              }}
                              className={`rp-mode ${isSelected ? 'on' : ''}`}
                            >
                              {mode.icon}
                              <span>{mode.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="rp-sfoot">
                        <button className="rp-swap" onClick={swap} disabled={!origin&&!destination} title="Swap origin and destination" aria-label="Swap origin and destination">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
                          </svg>
                        </button>
                        {(origin||destination)&&(
                          <button className="rp-clear" onClick={clearAll} title="Clear origin and destination" aria-label="Clear origin and destination">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          </button>
                        )}
                        <button
                          className="rp-find"
                          onClick={() => {
                            if (origin && destination) {
                              planRoute();
                            } else {
                              toast('Please set both origin and destination.', 'warning');
                            }
                          }}
                          disabled={loading}
                        >
                          {loading
                            ? <><span className="rp-spin"/>Calculating…</>
                            : <>
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                  <polygon points="3 11 22 2 13 21 11 13 3 11"/>
                                </svg>
                                Find routes
                              </>
                          }
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* TAB 2: Recent Journeys */}
              {sidebarTab === 'recent' && !routes.length && (
                <RecentRoutes onSelect={(r) => {
                  handleRecentSelect(r);
                  setSidebarTab('search');
                }}/>
              )}
            </>
          )}

          {/* Scroll content */}
          <div className="rp-scroll">

            {routeError && panel!=='directions' && (
              <div className="rp-route-error" role="alert" style={{
                margin: '10px 12px 0', padding: '10px 12px', borderRadius: 10,
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.35)',
                color: '#b91c1c', fontSize: '0.82rem', fontWeight: 600, lineHeight: 1.4,
              }}>
                {routeError}
              </div>
            )}

            {routeNotice && panel!=='directions' && (
              <div className="rp-route-notice" role="status" style={{
                margin: '10px 12px 0', padding: '10px 12px', borderRadius: 10,
                background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)',
                color: '#92400e', fontSize: '0.82rem', fontWeight: 600, lineHeight: 1.4,
              }}>
                {routeNotice}
              </div>
            )}

            {/* Mode strip + full-width route options for the active mode */}
            {panel!=='directions'&&(routes.length>0||(panel==='routes'&&modes.includes('transit')))&&(()=>{
              const modeOrder=PLANNING_MODES;
              const available=modeOrder.filter((mode)=>modes.includes(mode));
              const activeMode=available.includes(activeModeView)
                ? activeModeView
                : available.includes(selectedRoute?.mode) ? selectedRoute.mode : available[0];
              const seenTransitPairs=new Set();
              const modeRoutes=routes
                .filter((r)=>r.mode===activeMode)
                .filter((r)=>{
                  /* Two transit alternatives with the same board/alight pair
                     are the same journey on paper. Show one, not duplicates. */
                  if(r.mode!=='transit') return true;
                  const key=`${r.transit?.board?.name||''}|${r.transit?.alight?.name||''}|${r.transit?.available===false?'x':''}`;
                  if(seenTransitPairs.has(key)) return false;
                  seenTransitPairs.add(key);
                  return true;
                })
                .slice()
                .sort((a,b)=>(Number(a.duration)||0)-(Number(b.duration)||0));
              const bestDuration=modeRoutes.length?Math.min(...modeRoutes.map((r)=>Number(r.duration)||0)):Infinity;
              const bestCo2=modeRoutes.length?Math.max(...modeRoutes.map((r)=>parseFloat(r.co2Saved)||0)):-Infinity;

              return (
                <>
                  <div className="rp-mode-strip" role="tablist" aria-label="Travel mode">
                    {available.map((mode)=>{
                      const meta=MODE_META[mode];
                      const options=routes.filter((r)=>r.mode===mode);
                      const best=options.reduce((a,b)=>(Number(a.duration)||0)<=(Number(b.duration)||0)?a:b,options[0]);
                      const active=mode===activeMode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`rp-mode-tab ${active?'on':''}`}
                          style={{'--cc':meta.color}}
                          onClick={()=>{
                            if(best) {
                              selectRoute(best);
                            } else {
                              setActiveModeView(mode);
                              setSelectedRoute(null);
                              setActiveStep(null);
                              setIsNavigating(false);
                              cancelAnim();
                              if(travMarker.current){travMarker.current.remove();travMarker.current=null;}
                              clearRouteLayer();
                            }
                          }}
                        >
                          <span className="rp-mode-tab-ico">{meta.icon}</span>
                          <span className="rp-mode-tab-label">{meta.label}</span>
                          <span className="rp-mode-tab-time">{best?formatMinutes(best.duration):'—'}</span>
                        </button>
                      );
                    })}
                  </div>

                  {modeRoutes.length===0 ? (
                    <div className="rp-empty" role="status">
                      <div className="rp-empty-ico" style={{color:MODE_META[activeMode]?.color}}>{MODE_META[activeMode]?.icon}</div>
                      <div className="rp-empty-title">{activeMode==='transit'?'No verified bus route':'No route found for this mode'}</div>
                      <div className="rp-empty-sub">
                        {activeMode==='transit'
                          ? "We couldn't confirm a bus line and schedule for this trip, so there are no bus directions to show. We won't label a road route as a bus journey."
                          : `No ${MODE_META[activeMode]?.label?.toLowerCase()||'matching'} route was returned for this trip.`}
                      </div>
                    </div>
                  ) : <div className="rp-cards">
                    {modeRoutes.map((route,i)=>{
                      const m=MODE_META[route.mode]||{};
                      const sel=selectedRoute?.id===route.id;
                      const co2=parseFloat(route.co2Saved)||0;
                      const duration=Number(route.duration)||0;
                      const isPrimary=i===0;
                      const fastest=duration===bestDuration;
                      const greenest=co2>0&&co2===bestCo2;
                      const deltaMin=Math.max(0,duration-bestDuration);
                      const via=route.mode==='transit'
                        ? null
                        : (route.steps||[])
                            .filter((s)=>s.road&&!/^\d/.test(s.road)&&s.road.length<=44&&!/\b(parking|platform|forecourt)\b/i.test(s.road))
                            .slice()
                            .sort((a,b)=>(Number(b.distance)||0)-(Number(a.distance)||0))[0]?.road;
                      const thirdMetric = route.mode==='transit'
                        ? { label:'Fare', value: route.transit?.available?`₹${route.transit.fare}`:'-' }
                        : route.mode==='driving'
                          ? { label:'Est. fuel', value: route.cost>0?`₹${route.cost}`:'-' }
                          : { label:'Energy', value: route.calories>0?`${route.calories} kcal`:'-' };
                      const openDirections=(e)=>{
                        e?.stopPropagation();
                        setSelectedRoute(route);
                        setPanel('directions');
                        setIsNavigating(false);
                        /* Focus the map on this mode: other modes' corridors
                           clutter the journey view. */
                        displayAllRoutes(routes.filter((r)=>r.mode===route.mode),route);
                      };

                      return (
                        <div
                          key={route.id||i}
                          className={`rp-card ${sel?'sel':''}`}
                          style={{'--cc': m.color}}
                          onClick={()=>selectRoute(route)}
                          role="button"
                          tabIndex={0}
                          aria-pressed={sel}
                          onKeyDown={(e)=>{
                            if(e.target!==e.currentTarget) return;
                            if(e.key==='Enter'||e.key===' '){
                              e.preventDefault();
                              selectRoute(route);
                            }
                          }}
                        >
                          {/* Header: route rank, mode, street, duration */}
                          <div className="rp-card-head">
                            <div className="rp-card-ico" style={{color:m.color}}>{m.icon}</div>
                            <div style={{flex:1,minWidth:0}}>
                              <div className="rp-card-title">
                                <span className="rp-card-name">{isPrimary?'Recommended':'Alternative'}</span>
                                {isPrimary&&fastest&&<span className="rp-badge fast">Fastest</span>}
                                {!isPrimary&&fastest&&<span className="rp-badge fast">Same ETA</span>}
                                {greenest&&!fastest&&<span className="rp-badge eco">Lowest CO₂</span>}
                              </div>
                              <div className="rp-card-sub">
                                {m.label}
                                {via?` · via ${via}`:''}
                                {route.estimatedArrival?` · arrives ${route.estimatedArrival}`:''}
                              </div>
                            </div>
                            <div className="rp-card-duration">
                              <strong>{formatMinutes(duration)}</strong>
                              {deltaMin>0&&<em>{formatMinutes(deltaMin)} slower</em>}
                            </div>
                          </div>

                          {/* Three-column ledger */}
                          <div className="rp-card-metrics">
                            <div>
                              <span>Distance</span>
                              <strong>{formatKm(route.distance)}</strong>
                            </div>
                            <div>
                              <span>CO₂ avoided</span>
                              <strong>{co2>0?`+${co2.toFixed(2)} kg`:'-'}</strong>
                            </div>
                            <div>
                              <span>{thirdMetric.label}</span>
                              <strong>{thirdMetric.value}</strong>
                            </div>
                          </div>

                          {/* Transit service summary, visible before selection */}
                          {route.mode==='transit'&&(
                            <div className={`rp-card-transit ${route.transit&&!route.transit.available?'muted':''}`}>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="4" y="3" width="16" height="16" rx="2"/><path d="M6 6h12v4H6ZM6 14h2v2H6ZM16 14h2v2h-2M8 19v2M16 19v2"/>
                              </svg>
                              <span>
                                {!route.transit
                                  ? 'Finding mapped stops and walking directions…'
                                  : route.transit.available
                                    ? `${route.transit.board.name} → ${route.transit.alight.name} · ${route.transit.rideMin} min ride`
                                    : 'No mapped stop data for this trip · road-based time only'}
                              </span>
                            </div>
                          )}

                          {sel && (
                            <div className="rp-card-detail">
                              <div className="rp-card-detail-row">
                                {co2>0 && (
                                  <span><strong>{(co2*365/21.7).toFixed(1)}</strong> tree-days offset</span>
                                )}
                                {route.calories>0 && route.mode!=='driving' && (
                                  <span><strong>{route.calories}</strong> kcal burned</span>
                                )}
                                {route.mode==='transit' && route.transit?.available && (
                                  <span>Departs <strong>{route.transit.departAt}</strong> · {route.transit.headway.toLowerCase()} · ₹{route.transit.fare}</span>
                                )}
                                {route.mode==='transit' && route.transit && !route.transit.available && (
                                  <span>Stop-level guidance is unavailable for this trip.</span>
                                )}
                                {route.mode==='driving' && (
                                  <span>Fuel cost is an estimate at current pump prices</span>
                                )}
                              </div>

                              <div className="rp-card-actions">
                                {route.mode==='transit' ? (
                                  <button className="rp-go" style={{flex:2}} onClick={openDirections}>
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                      <rect x="4" y="3" width="16" height="16" rx="2"/><path d="M6 6h12v4H6ZM6 14h2v2H6M16 14h2v2h-2M8 19v2M16 19v2"/>
                                    </svg>
                                    View journey
                                  </button>
                                ) : (
                                  <button
                                    className="rp-go"
                                    style={{flex:2}}
                                    onClick={e=>{
                                      e.stopPropagation();
                                      startNav(route, true);
                                    }}
                                  >
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                      <polygon points="3 11 22 2 13 21 11 13 3 11"/>
                                    </svg>
                                    Start
                                  </button>
                                )}
                                {route.mode!=='transit'&&(
                                  <button
                                    className="rp-dir-btn"
                                    style={{flex:1}}
                                    onClick={openDirections}
                                  >
                                    Steps
                                  </button>
                                )}
                                <button
                                  className={`rp-save ${saveMsg.includes('Saved')?'ok':''}`}
                                  onClick={e=>{e.stopPropagation();bookmarkDestination();}}
                                  title="Save destination to Places"
                                  aria-label="Save destination to Places"
                                >
                                  {saveMsg.includes('Saved')
                                    ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                                    : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
                                  }
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Elevation profile (selected route, walking/cycling) */}
                          {sel&&elevData.length>0&&(route.mode==='walking'||route.mode==='cycling')&&(
                            <ElevationProfile data={elevData} color={m.color}/>
                          )}
                        </div>
                      );
                    })}
                  </div>}
                </>
              );
            })()}

            {/* AQI banner */}
            {aqi&&panel!=='directions'&&<AQIBanner aqi={aqi}/>}

            {/* Directions panel */}
            {panel==='directions'&&selectedRoute&&(()=>{
              const m=MODE_META[selectedRoute.mode]||{};
              const totalSteps=selectedRoute.steps?.length||0;
              return (
                <div className="rp-dir">
                  <div className="rp-dir-head">
                    {/* Top bar: back + route summary */}
                    <div className="rp-dir-top-bar">
                      <button className="rp-dir-back-inline" onClick={()=>setPanel('routes')}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5m7-7-7 7 7 7"/></svg>
                        Routes
                      </button>
                      <div className="rp-dir-sum">
                        <div className="rp-dir-mode-ico" style={{'--cc':m.color}}>{m.icon}</div>
                        <div style={{flex:1,minWidth:0}}>
                          <div className="rp-dir-title">{origin?.name?.split(',')[0]} → {destination?.name?.split(',')[0]}</div>
                          <div className="rp-dir-meta">
                            <span className="rp-dir-meta-pill">{formatMinutes(selectedRoute.duration)}</span>
                            <span className="rp-dir-meta-pill">{formatKm(selectedRoute.distance)}</span>
                            <span className="rp-dir-meta-pill eco">{selectedRoute.co2Saved} kg CO₂ saved</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Action buttons row */}
                    <div className="rp-dir-btns" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {selectedRoute.mode==='transit' ? (
                        <div className="rp-dir-note">
                          <div className="rp-dir-note-title">Transit journey plan</div>
                          <p>
                            Follow the walking directions to the stop, then board the service shown. Live vehicle positions and bus turn-by-turn are not available in this area.
                          </p>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                          {isNavigating
                            ?<button className="rp-btn-stop" style={{ flex: 1 }} onClick={stopNav}>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" style={{marginRight:6}}><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>
                              Stop navigation
                            </button>
                            :<button className="rp-btn-go" style={{ flex: 1, '--cc':m.color }} onClick={()=>startNav(selectedRoute)}>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" style={{marginRight:6}}><path d="M8 5v14l11-7z"/></svg>
                              Start navigation
                            </button>
                          }
                        </div>
                      )}

                      {!isNavigating && selectedRoute.mode!=='transit' && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', padding: '7px 0', background: 'transparent', border: 0 }}>
                          <input
                            type="checkbox"
                            checked={useGPS}
                            onChange={(e) => setUseGPS(e.target.checked)}
                            style={{ accentColor: 'var(--primary)', cursor: 'pointer', margin: 0 }}
                          />
                          <span style={{ fontSize: '0.72rem', fontWeight: 400, color: 'var(--text-secondary)' }}>
                            Verify arrival with live GPS
                          </span>
                        </label>
                      )}

                      {isNavigating && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.7rem', fontWeight: 500, color:'var(--text-secondary)', flex: 1 }}>
                            <span style={{
                              width: 6, height: 6, borderRadius: '50%',
                              background: useGPS ? 'var(--primary)' : 'var(--text-muted)',
                              display: 'inline-block',
                            }}/>
                            <span>{useGPS ? 'Live GPS active' : 'Simulated journey'}</span>
                          </div>
                          {useGPS && distToDest !== null && (
                            <div style={{ fontSize: '0.68rem', fontWeight: 400, color: 'var(--text-muted)', flexShrink: 0, fontVariantNumeric:'tabular-nums' }}>
                              {distToDest < 1000 ? `${Math.round(distToDest)} m` : `${(distToDest/1000).toFixed(1)} km`}
                              {' · '}
                              {Math.max(1, Math.round(selectedRoute.duration * (distToDest / (parseFloat(selectedRoute.distance) * 1000 || 1)) || 0))} min
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {isNavigating&&(
                      <div className="rp-nav-prog">
                        <div className="rp-npbar"><div className="rp-npfill" style={{transform:`scaleX(${animProgress || 0})`}}/></div>
                        <span className="rp-nptxt">{Math.round(animProgress*100)}%</span>
                      </div>
                    )}
                  </div>

                  {/* Section header */}
                  <div style={{padding:'12px 16px 8px',flexShrink:0,display:'flex',alignItems:'baseline',justifyContent:'space-between',gap:12}}>
                    <span style={{fontSize:'0.68rem',fontWeight:600,color:'var(--text-muted)',letterSpacing:'0.02em'}}>
                      {selectedRoute.mode==='transit' ? 'Journey' : 'Directions'}
                    </span>
                    <span style={{fontSize:'0.66rem',color:'var(--text-muted)',fontVariantNumeric:'tabular-nums'}}>
                      {selectedRoute.mode==='transit'
                        ? (selectedRoute.transit?.available
                            ? `Departs ${selectedRoute.transit.departAt} · ${selectedRoute.transit.headway.toLowerCase()}`
                            : selectedRoute.transit
                              ? 'Stop data unavailable'
                              : 'Preparing stop details')
                        : `${totalSteps} ${totalSteps===1?'step':'steps'} · ${formatKm(selectedRoute.distance)}`}
                    </span>
                  </div>

                  {selectedRoute.mode==='transit' ? (
                    <TransitJourney route={selectedRoute} origin={origin} destination={destination}/>
                  ) : (
                    <div className="rp-steps" ref={el => {
                      if (el && activeStep !== null) {
                        const activeEl = el.querySelector('.rp-step.on');
                        if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                      }
                    }}>
                      {selectedRoute.steps?.map((step,idx)=>(
                        <div key={idx} className={`rp-step ${activeStep===idx?'on':''}`} onClick={()=>focusStep(step,idx)}>
                          <div className="rp-step-ico">
                            <DirectionArrow
                              type={step.type}
                              modifier={step.modifier}
                              size={16}
                              color={activeStep===idx ? '#fff' : 'currentColor'}
                            />
                          </div>
                          <div className="rp-step-body">
                            <div className="rp-step-inst">{step.instruction}</div>
                            {step.road && !step.instruction?.includes(step.road) && (
                              <span className="rp-step-road">via {step.road}</span>
                            )}
                            <div className="rp-step-dist">
                              {step.distance>0&&<span className="rp-step-dist-badge">{formatDist(step.distance)}</span>}
                              {step.duration>0&&<span style={{color:'var(--text-muted)',fontSize:'0.64rem'}}>{formatDur(step.duration)}</span>}
                            </div>
                          </div>
                        </div>
                      ))}
                      <div className="rp-step rp-step-arrive">
                        <div className="rp-step-ico">
                          <DirectionArrow type="arrive" size={16} color="var(--primary, #4A7C59)" />
                        </div>
                        <div className="rp-step-body">
                          <div className="rp-step-inst">Arrive at {destination?.name?.split(',')[0]}</div>
                          <div className="rp-step-dist">Destination reached</div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Empty state */}
            {routes.length===0&&!loading&&!routeError&&!(panel==='routes'&&activeModeView==='transit')&&(
              <div className="rp-empty">
                <div className="rp-empty-ico">
                  <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/>
                    <line x1="9" y1="3" x2="9" y2="18"/>
                    <line x1="15" y1="6" x2="15" y2="21"/>
                  </svg>
                </div>
                <div className="rp-empty-title">Where are you headed?</div>
                <div className="rp-empty-sub">Set a start and destination to compare carbon, time and cost across travel modes.</div>
                <div style={{fontSize:'0.66rem',color:'var(--text-muted)',marginTop:6}}>
                  Press <kbd style={{background:'var(--bg-card)',padding:'1px 5px',borderRadius:4,fontSize:'0.64rem',border:'1px solid var(--border-color)',fontFamily:'inherit'}}>?</kbd> for shortcuts
                </div>
              </div>
            )}

            {/* Weather */}
            {weather&&routes.length>0&&panel!=='directions'&&(
              <div className="rp-wx">
                <div style={{flexShrink:0,textAlign:'center',minWidth:44}}>
                  <div style={{fontSize:'1.4rem',fontWeight:800,letterSpacing:'-0.02em'}}>{Math.round(weather.main?.temp)}°</div>
                  <div style={{fontSize:11,opacity:.7,letterSpacing:'0.01em',marginTop:1}}>{wxIcon(weather.weather?.[0]?.icon)}</div>
                </div>
                <div className="rp-wx-body">
                  <span className="rp-wx-temp" style={{fontSize:'1rem'}}>{weather.weather?.[0]?.description}</span>
                </div>
                <div className="rp-wx-extra">
                  <span>Humidity {weather.main?.humidity}%</span>
                  <span>Wind {Math.round((weather.wind?.speed||0)*3.6)} km/h</span>
                  <span>Vis. {Math.round((weather.visibility||0)/1000)} km</span>
                </div>
              </div>
            )}
          </div>
        </aside>
        )}
        {!isNavigating && <div className="rp-resizer" onMouseDown={startResizing} />}

        {/* ═══ MAP ═══ */}
        <main className="rp-map-area">
          <div ref={mapContainer} className="rp-map"/>

          {noMapToken && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 5, display: 'flex', alignItems: 'center',
              justifyContent: 'center', textAlign: 'center', background: 'radial-gradient(600px 400px at 50% 30%, #16201a, #0b100c)',
              color: '#cfe4d4', padding: 30, fontFamily: 'inherit'
            }}>
              <div>
                <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>Map not configured</div>
                <div style={{ fontSize: 14, opacity: .85 }}>Set <b>REACT_APP_MAPBOX_API_KEY</b> to enable live maps.<br/>You can still try the <b>ROAM</b> recorder, which includes its own free map fallback.</div>
              </div>
            </div>
          )}

          {mapSelectDestMode && (
            <div className="rp-dest-banner">
              <span className="rp-dest-banner-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/></svg>
              </span>
              <span className="rp-dest-banner-text">Click on the map to set your destination</span>
              <button 
                className="rp-dest-banner-btn"
                onClick={() => setMapSelectDestMode(false)}
              >
                Cancel
              </button>
            </div>
          )}

          {/* Floating turn card - shown during navigation */}
          <NavTurnCard
            step={selectedRoute?.steps?.[activeStep ?? 0]}
            nextStep={selectedRoute?.steps?.[activeStep != null ? activeStep + 1 : 1]}
            stepIndex={activeStep ?? 0}
            isNavigating={isNavigating}
            progress={animProgress}
            totalSteps={selectedRoute?.steps?.length ?? 0}
            distanceToTurn={navDistanceToTurn}
            voiceOn={voiceOn}
            onToggleVoice={() => setVoiceOn(v => !v)}
          />

          {/* Nav strip - bottom bar */}
          <NavStrip
            route={selectedRoute}
            progress={animProgress}
            isNavigating={isNavigating}
            onStop={stopNav}
            activeStep={activeStep}
            onRecenter={recenterCamera}
            voiceOn={voiceOn}
            onToggleVoice={() => setVoiceOn(v => !v)}
          />

          {/* Traffic legend */}
          {traffic&&(
            <div className="rp-traffic-legend">
              <div className="rp-traffic-legend-title">Live traffic</div>
              {[['#3E8E5A','Free flowing'],['#C98A2E','Slow'],['#C4453A','Heavy'],['#7A1F1A','Severe']].map(([c,l])=>(
                <div key={l} className="rp-tl-row">
                  <div className="rp-tl-dot" style={{background:c}}/>
                  <span style={{fontSize:'0.66rem',color:'var(--text-secondary)',fontWeight:500}}>{l}</span>
                </div>
              ))}
            </div>
          )}

          {/* Map controls */}
          <div className="rp-map-ctrl">
            {/* Layer picker: satellite, traffic, night */}
            <div style={{position:'relative'}}>
              <button
                className={`rp-map-btn ${showMapLayers?'on':''}`}
                onClick={()=>setShowMapLayers(v=>!v)}
                title={traffic ? 'Map layers · traffic on' : 'Map layers'}
                aria-label={traffic ? 'Map layers, live traffic is on' : 'Map layers'}
                aria-expanded={showMapLayers}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>
                </svg>
                {traffic&&!showMapLayers&&<span className="rp-map-badge" aria-hidden="true"/>}
              </button>

              {showMapLayers && (
                <div className="rp-layer-panel" role="dialog" aria-label="Map layers">
                  <div className="rp-layer-title">Map layers</div>
                  <button className="rp-layer-option" onClick={toggleStyle} aria-pressed={mapStyle==='satellite-streets-v12'}>
                    <span>
                      Satellite
                      <small>Aerial imagery with street labels</small>
                    </span>
                    <span className={`rp-layer-switch ${mapStyle==='satellite-streets-v12'?'on':''}`} aria-hidden="true"/>
                  </button>
                  <button className="rp-layer-option" onClick={toggleTraffic} aria-pressed={traffic}>
                    <span>
                      Live traffic
                      <small>{traffic ? 'Congestion shown on roads' : 'Colour roads by congestion'}</small>
                    </span>
                    <span className={`rp-layer-switch ${traffic?'on':''}`} aria-hidden="true"/>
                  </button>
                  <button className="rp-layer-option" onClick={toggleNightMode} aria-pressed={nightMode}>
                    <span>
                      Night map
                      <small>Low-light basemap</small>
                    </span>
                    <span className={`rp-layer-switch ${nightMode?'on':''}`} aria-hidden="true"/>
                  </button>
                </div>
              )}
            </div>

            {/* Locate Me */}
            <button className="rp-map-btn" onClick={handleLocateMe} title="Go to my live location" aria-label="Go to my live location">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="7"/>
                <line x1="12" y1="1" x2="12" y2="4"/>
                <line x1="12" y1="20" x2="12" y2="23"/>
                <line x1="1" y1="12" x2="4" y2="12"/>
                <line x1="20" y1="12" x2="23" y2="12"/>
              </svg>
            </button>

            {/* Compass / follow-mode */}
            <button
              className={`rp-map-btn ${followingUser ? 'on' : ''}`}
              onClick={handleCompassClick}
              title={followingUser ? "North up (stop following)" : "Recenter and orient to my heading"}
              aria-label={followingUser ? "Switch to north-up view" : "Recenter and follow my heading"}
            >
              <svg
                width="20" height="20" viewBox="0 0 24 24" fill="none"
                style={{ transform: userHeading != null ? `rotate(${userHeading}deg)` : 'none', transition: 'transform 0.3s ease' }}
              >
                <path d="M12 2 L15 12 L12 10 L9 12 Z" fill="#B4453B" stroke="#B4453B" strokeWidth="1" strokeLinejoin="round"/>
                <path d="M12 22 L9 12 L12 14 L15 12 Z" fill="currentColor" opacity="0.4" stroke="currentColor" strokeWidth="1" strokeLinejoin="round"/>
                <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
              </svg>
            </button>

            <div className="rp-map-group">
              {/* 3D buildings / 2D */}
              <button
                className={`rp-map-btn ${is3D ? 'on' : ''}`}
                onClick={toggle3D}
                title={is3D ? "Return to the 2D map" : "Show 3D terrain and buildings"}
                aria-label={is3D ? "Return to the 2D map" : "Show 3D terrain and buildings"}
                aria-pressed={is3D}
              >
                <span style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '-0.02em' }}>{is3D ? '2D' : '3D'}</span>
              </button>

              <button className="rp-map-btn" onClick={handleZoomIn} title="Zoom in" aria-label="Zoom in">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
              <button className="rp-map-btn" onClick={handleZoomOut} title="Zoom out" aria-label="Zoom out">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
            </div>
          </div>
        </main>
      </div>

      {/* ═══ TRANSPORT MODAL ═══ */}
      {showModal&&(
        <div className="rp-overlay" onClick={()=>setShowModal(false)}>
          <div className="rp-modal" onClick={e=>e.stopPropagation()}>
            <div className="rp-modal-handle"/>
            <div className="rp-modal-head">
              <h3>Choose Transport</h3>
              <button className="rp-modal-x" aria-label="Close" onClick={()=>setShowModal(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
              </button>
            </div>
            <p className="rp-modal-sub">Select modes to compare. All routes shown on map simultaneously.</p>
            <div className="rp-mode-grid">
              {PLANNING_MODES.map((id)=>[id,MODE_META[id]]).map(([id,m])=>(
                <button key={id} className={`rp-mode-btn ${modes.includes(id)?'on':''}`}
                  style={{'--mc':m.color,'--mbg':m.bg}}
                  onClick={()=>setModes(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id])}>
                  <span className="rp-mode-ico">{m.icon}</span>
                  <span className="rp-mode-name">{m.label}</span>
                  <span className="rp-mode-desc">{m.desc}</span>
                  {modes.includes(id)&&<span className="rp-mode-chk"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5L20 7"/></svg></span>}
                </button>
              ))}
            </div>
            <div className="rp-modal-foot">
              <button className="rp-modal-cancel" onClick={()=>setShowModal(false)}>Cancel</button>
              <button className="rp-modal-ok" onClick={() => planRoute()} disabled={modes.length===0}>Find Routes →</button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ OVERLAYS ═══ */}
      {showReport&&<EcoReport history={history} goal={carbon.goal} onClose={()=>setShowReport(false)}/>}
      {showShortcuts&&<ShortcutsModal onClose={()=>setShowShortcuts(false)}/>}

      {showArrivalModal && completedTrip && (
        <div className="rp-overlay" style={{ zIndex: 9999 }}>
          <div className="rp-modal" style={{ maxWidth: 440, padding: 24, textAlign: 'center' }}>
            <div style={{ width: 68, height: 68, borderRadius: 20, background: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem', color: '#10b981', boxShadow: '0 8px 24px rgba(16,185,129,0.2)' }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ margin: 'auto' }}>
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
              </svg>
            </div>
            
            <h3 style={{ fontSize: '1.4rem', fontWeight: 900, color: 'var(--text-primary)', margin: '0 0 0.5rem', letterSpacing: '-0.02em' }}>
              Destination Reached!
            </h3>
            <p style={{ margin: '0 0 1.5rem', color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.5 }}>
              Congratulations! Your score has been registered on the leaderboard.
            </p>
            
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, background: 'var(--bg-primary)', padding: 14, borderRadius: 16, border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
              <div>
                <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--primary)' }}>{completedTrip.co2Saved.toFixed(2)}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, marginTop: 2 }}>kg saved</div>
              </div>
              <div style={{ borderLeft: '1px solid var(--border-color)', borderRight: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>{completedTrip.distance.toFixed(1)}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, marginTop: 2 }}>km traveled</div>
              </div>
              <div>
                <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>{completedTrip.duration}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, marginTop: 2 }}>min</div>
              </div>
            </div>
            

            
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => { setShowArrivalModal(false); setCompletedTrip(null); }}
                style={{ flex: 1, height: 46, borderRadius: 12, border: '1.5px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-secondary)', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Done
              </button>
              <button
                onClick={() => {
                  setShowArrivalModal(false);
                  setCompletedTrip(null);
                  window.location.href = '/leaderboard';
                }}
                style={{ flex: 2, height: 46, borderRadius: 12, border: 'none', background: 'linear-gradient(135deg,#10b981,#059669)', color: 'white', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer', fontFamily: 'inherit', boxShadow: '0 4px 14px rgba(16,185,129,0.3)' }}
              >
                View Leaderboard →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toasts */}
      {saveMsg&&(
        <div className="rp-toast">
          {saveMsg.includes('Saved') || saveMsg === 'Already saved!'
            ? <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg> {saveMsg}</>
            : saveMsg==='error'
            ? <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg> Save failed</>
            : saveMsg}
        </div>
      )}
    </>
  );
};

export default RoutePlanner;
