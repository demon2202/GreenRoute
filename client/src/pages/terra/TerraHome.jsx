import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { TerraIcon, ModeGlyph, ModePill } from './Icons';
import { fmtDist, fmtDuration, weekdayShort, co2SavedKg, MODE_META } from './geo';
import { MODES } from './constants';
import { TerraGoals, TerraRecap } from './TerraStats';
import { absoluteUrl } from './terraCanvas';

/* ────────────────────────────────────────────────────────────
   ROAM home - hero + "Recent journeys" gallery.
   Each journey is a big story card: the artwork is drawn on a
   canvas using the SAME background language as the story card
   (map style dark/normal or photo - solid colour was removed
   from ROAM entirely), so what you set in the story editor is
   what you see here.
   ──────────────────────────────────────────────────────────── */
export default function TerraHome({ goRecord, goDetail, goEdit }) {
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('cycling');

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await axios.get('/api/terra/activities');
      if (Array.isArray(data)) setList(data);
    } catch (e) {
      console.warn('terra list error', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const totals = useMemo(() => {
    let km = 0, co2 = 0;
    for (const a of list) {
      km += Number(a.distanceKm) || 0;
      co2 += Number(a.co2SavedKg) || 0;
    }
    return { km, co2, n: list.length };
  }, [list]);

  return (
    <div className="terra-page">
      <section className="terra-hero">
        <div className="terra-hero-copy">
          <h1>Your roads, remembered.</h1>
          <p>Record a ride or a walk/run. ROAM traces the real route, then sets it on a map or your own photograph as a 9:16 story card.</p>
          <div className="terra-hero-actions">
            <button className="terra-btn primary big" onClick={() => goRecord(mode)}>
              <TerraIcon name="crosshair" size={19} /> Start journey
            </button>
            <div className="mode-select">
              <span className="mode-select-label">Activity</span>
              <div className="mode-picker" role="group" aria-label="Choose activity type">
                {MODES.map((m) => <ModePill key={m.id} mode={m.id} active={mode === m.id} onClick={setMode} />)}
              </div>
            </div>
          </div>
        </div>
        <HeroPreview activity={list[0]} />
        <div className="terra-hero-stats">
          <div><b>{list.length}</b><span>Journeys</span></div>
          <div><b>{fmtDist(totals.km)}</b><span>Distance</span></div>
          <div><b>{totals.co2.toFixed(2)} kg</b><span>CO₂ avoided</span></div>
        </div>
      </section>

      {/* ── Strava-style motivation dashboard ──
          Weekly goals ring + monthly recap card. Pure-client from the
          activities list - no backend changes. Transforms the home
          from a static gallery into a "your fitness journey" view. */}
      {list.length > 0 && (
        <div className="terra-stats-row">
          <TerraGoals activities={list} />
          <TerraRecap activities={list} />
        </div>
      )}

      <div className="terra-section-title">
        <h2>Recent journeys</h2>
        {list.length > 0 && <span className="terra-section-note">Tap a card to open it full-screen</span>}
      </div>

      {loading && (
        <div className="terra-gallery-skeleton" aria-busy="true" aria-label="Loading journeys">
          {[1, 2, 3].map(i => (
            <span key={i} className="terra-gallery-sk">
              <span className="terra-sk-art" />
              <span className="terra-sk-line" />
              <span className="terra-sk-line short" />
            </span>
          ))}
        </div>
      )}
      {!loading && list.length === 0 && (
        <div className="terra-empty">
          <span className="terra-empty-icon"><TerraIcon name="map" size={22} /></span>
          <b className="terra-empty-title">No journeys yet</b>
          <p className="terra-empty-sub">Record a ride and ROAM turns it into a story card you can share.</p>
          <div className="terra-empty-steps">
            <span className="tes"><TerraIcon name="crosshair" size={15} /> <b>Record</b> real GPS</span>
            <span className="tes"><TerraIcon name="camera" size={15} /> <b>Style</b> map or photo</span>
            <span className="tes"><TerraIcon name="share" size={15} /> <b>Share</b> a 9:16 card</span>
          </div>
          <button className="terra-btn primary big" onClick={() => goRecord(mode)}>
            <TerraIcon name="crosshair" size={19} /> Start your first journey
          </button>
        </div>
      )}

      <div className="terra-journeys">
        {list.map((a) => (
          <JourneyCard
            key={a._id}
            activity={a}
            onOpen={() => goDetail(a._id)}
            onEdit={() => goEdit(a._id)}
          />
        ))}
      </div>
    </div>
  );
}

const THUMB_W = 264;
const THUMB_H = 330;

/* Mini story-card preview in the hero's right column. It mirrors the user's
   latest real journey when one exists. With no journeys it renders the card
   background only - no invented route, title, or statistics. */
function HeroPreview({ activity }) {
  const ref = useRef(null);
  const meta = activity
    ? `${fmtDist(activity.distanceKm)} km · ${fmtDuration(activity.durationSec)}${activity.hasElevation ? ` · ${Math.round(activity.elevationGainM || 0)} m climb` : ''}`
    : 'Your recorded route appears here';
  useEffect(() => {
    if (ref.current) {
      drawRideArt(
        ref.current,
        activity
          ? { ...activity, bg: 'map' }
          : { bg: 'map', mapStyle: 'dark', previewRoute: [] },
        null
      );
    }
  }, [activity]);
  return (
    <div className="terra-hero-visual">
      <div className="thv-card">
        <canvas ref={ref} width={THUMB_W} height={THUMB_H} />
        <span className="thv-scrim" />
        <span className="thv-top">
          <span className="thv-badge">{activity ? 'Latest journey' : 'Story card'}</span>
          <span className="thv-badge ghost">9:16</span>
        </span>
        <span className="thv-bottom">
          <b>{activity?.title || 'No journey yet'}</b>
          <span>{meta}</span>
        </span>
      </div>
    </div>
  );
}

function JourneyCard({ activity: a, onOpen, onEdit }) {
  const artRef = useRef(null);

  // Only Map (dark/standard) and Photo exist now - legacy 'color'/'black' cards
  // are read as Map so no solid colour can ever appear on the gallery.
  const isPhoto = a.bg === 'photo';
  const mapStyle = a.mapStyle === 'dark' ? 'dark' : 'normal'; // legacy 'light' → normal
  const badge = isPhoto ? 'Photo' : (mapStyle === 'dark' ? 'Black map' : 'Standard map');
  const meta = MODE_META[a.mode] || MODE_META.cycling;

  useEffect(() => {
    const c = artRef.current;
    if (!c) return;
    let alive = true;
    let objUrl = null;

    const paint = (img) => {
      if (alive) drawRideArt(c, a, img);
    };

    if (isPhoto) {
      if (a.photo) {
        // Backward compatibility: older API responses embedded the photo.
        const src = a.photo.startsWith('data:') ? a.photo : absoluteUrl(a.photo);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => paint(img);
        img.onerror = () => paint(null);
        img.src = src;
      } else if (a.hasPhoto && a._id) {
        // New list responses omit the base64 photo - fetch it as an
        // authenticated blob, then draw it into the card canvas.
        axios.get(`/api/terra/activities/${a._id}/photo`, { responseType: 'blob' })
          .then((res) => {
            if (!alive) return;
            objUrl = URL.createObjectURL(res.data);
            const img = new Image();
            img.onload = () => paint(img);
            img.onerror = () => paint(null);
            img.src = objUrl;
          })
          .catch(() => paint(null));
      } else {
        paint(null);
      }
    } else {
      paint(null);
    }

    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a._id, a.bg, a.mapStyle, a.photo, a.hasPhoto]);

  return (
    <article className="terra-journey">
      <button type="button" className="tj-open" onClick={onOpen} aria-label={`Open ${a.title || 'journey'}`}>
        <canvas ref={artRef} width={THUMB_W} height={THUMB_H} />
        <span className="tj-scrim" aria-hidden="true" />
        <span className="tj-topline" aria-hidden="true">
          <span className="tj-chip mode" style={{ color: meta.color }}><ModeGlyph mode={a.mode} /> {meta.label}</span>
          <span className="tj-chip bg">{badge}</span>
        </span>
        <span className="tj-headline">
          <span className="tj-title">{a.title || 'My Journey'}</span>
          <span className="tj-date">{weekdayShort(a.startTime || a.createdAt)}</span>
        </span>
      </button>

      <div className="tj-body">
        <div className="tj-stats">
          <span className="tj-stat"><em>Distance</em><span className="tj-line"><b>{fmtDist(a.distanceKm)}</b><i>km</i></span></span>
          <span className="tj-stat"><em>Time</em><span className="tj-line"><b>{fmtDuration(a.durationSec)}</b></span></span>
          <span className="tj-stat"><em>Eco</em><span className="tj-line"><b>{Math.round(a.ecoScore || 0)}</b><i>/100</i></span></span>
        </div>
        <div className="tj-actions">
          <button type="button" className="tj-btn" onClick={onOpen}><TerraIcon name="eye" size={16} /> Open journey</button>
          <button type="button" className="tj-btn solid" onClick={onEdit}><TerraIcon name="pen" size={15} /> Edit story</button>
        </div>
        <div className="tj-co2"><TerraIcon name="leaf" size={14} /> {Number(a.co2SavedKg || co2SavedKg(a.mode, a.distanceKm)).toFixed(2)} kg CO₂ avoided</div>
      </div>
    </article>
  );
}

/* ── Canvas artwork: same look-family as the story card ─── */
export function drawRideArt(canvas, a, img) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  const mapStyle = a.mapStyle === 'dark' ? 'dark' : 'normal'; // legacy 'light' → normal
  const PAL = {
    dark: { c0: '#0c1210', c1: '#17231b', grid: 'rgba(255,255,255,0.05)', road: 'rgba(255,255,255,0.10)', water: 'rgba(90,140,255,0.10)', park: 'rgba(60,180,120,0.10)', route: '#fc4c02', routeGlow: 'rgba(252,76,2,0.36)', ink: '#ffffff' },
    normal: { c0: '#e9efe6', c1: '#dbe6d5', grid: 'rgba(20,50,30,0.08)', road: 'rgba(120,100,70,0.20)', water: 'rgba(96,165,250,0.35)', park: 'rgba(134,200,130,0.55)', route: '#fc4c02', routeGlow: 'rgba(252,76,2,0.4)', ink: '#0c2a18' },
  };

  // A photo draws when the actual file is available. Everything else - map
  // cards AND any legacy colour/black card - draws as the map card, so a solid
  // colour can never appear on the gallery.
  if (a.bg === 'photo' && img) {
    cover(ctx, img, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0.05)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0.66)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    drawRoute(ctx, activityRoute(a.previewRoute || a.route), w, h, 'rgba(252,76,2,0.36)', '#fc4c02', '#ffffff');
    return;
  }

  const p = PAL[mapStyle];
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, p.c0); g.addColorStop(1, p.c1);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // stylised neighbourhood
  ctx.fillStyle = p.water;
  ctx.beginPath(); ctx.ellipse(w * 0.72, h * 0.2, w * 0.34, h * 0.16, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.park;
  ctx.beginPath(); ctx.ellipse(w * 0.22, h * 0.78, w * 0.3, h * 0.2, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = p.grid; ctx.lineWidth = 1;
  for (let i = 0; i <= 6; i++) {
    const x = (w / 6) * i, y = (h / 6) * i;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.strokeStyle = p.road; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-10, h * 0.52); ctx.bezierCurveTo(w * 0.3, h * 0.2, w * 0.55, h * 0.85, w + 10, h * 0.44); ctx.stroke();
  drawRoute(ctx, activityRoute(a.previewRoute || a.route), w, h, p.routeGlow, p.route, p.ink);
}

function drawRoute(ctx, route, w, h, glowCol, mainCol, dotCol) {
  if (route.length < 2) return;
  const pts = project(route, w * 0.1, w * 0.9, h * 0.16, h * 0.72);
  ctx.lineJoin = ctx.lineCap = 'round';
  const path = () => { ctx.beginPath(); pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); };
  path(); ctx.strokeStyle = glowCol; ctx.lineWidth = 11; ctx.stroke();
  path(); ctx.strokeStyle = mainCol; ctx.lineWidth = 4.5; ctx.stroke();
  // start A, finish B
  const [ax, ay] = pts[0];
  const [bx, by] = pts[pts.length - 1];
  for (const [x, y, col] of [[ax, ay, '#22c55e'], [bx, by, '#fb923c']]) {
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
}

function cover(ctx, img, w, h) {
  const ir = img.width / img.height;
  const cr = w / h;
  let dw, dh;
  if (ir > cr) { dh = h; dw = h * ir; } else { dw = w; dh = w / ir; }
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function activityRoute(route) {
  return (route || []).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng));
}

function project(route, x0, x1, y0, y1) {
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const p of route) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const cy = (minLat + maxLat) / 2;
  const k = Math.cos((cy * Math.PI) / 180) || 1;
  const bw = Math.max((maxLng - minLng) * k, 1e-9);
  const bh = Math.max(maxLat - minLat, 1e-9);
  const s = Math.min((x1 - x0) / bw, (y1 - y0) / bh);
  const cx = (minLng + maxLng) / 2;
  return route.map((p) => [x0 + (x1 - x0) / 2 + (p.lng - cx) * k * s, y0 + (y1 - y0) / 2 + (cy - p.lat) * s]);
}
