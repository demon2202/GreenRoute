import React, { useMemo, useState } from 'react';

/* ────────────────────────────────────────────────────────────
   TerraAnalysis - Strava-style post-ride analysis sheet.
   Shows on TerraDetail below the map:
     - Per-kilometer splits table (split time, avg speed, elevation gain)
     - Elevation profile SVG (gradient-coloured by steepness)
     - Speed/pace profile SVG
     - Moving vs stopped time breakdown

   All computed client-side from the activity's `route` array -
   no backend changes needed. Pure data viz, no external deps.
   ──────────────────────────────────────────────────────────── */

const Haversine = (a, b) => {
  const R = 6371; // km
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const x = Math.sin(dLat/2) ** 2 +
    Math.cos(a.lat * Math.PI/180) * Math.cos(b.lat * Math.PI/180) *
    Math.sin(dLng/2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
};

/* Clock formatter that keeps hours readable: 68m → "1h 08m".
   Seconds are only shown under a minute - "42m 00s" was pure noise. */
function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec));
  const totalMin = Math.round(s / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (totalMin) return `${totalMin}m`;
  return `${s}s`;
}

/* Real moving time from the track: only count segments whose implied speed is
   plausible. The old code summed per-km split times (which always equals the
   whole elapsed time), so "Moving" was always 100% and "Stopped" never showed. */
function movingTime(route, totalSec) {
  let moving = 0;
  for (let i = 1; i < route.length; i++) {
    const dt = (Number(route[i].ts) - Number(route[i - 1].ts)) / 1000;
    if (!(dt > 0 && dt <= 120)) continue;
    const km = Haversine(route[i - 1], route[i]);
    const kmh = km / (dt / 3600);
    if (kmh >= 0.8 && kmh <= 130) moving += dt;
  }
  if (!Number.isFinite(moving) || moving <= 0) return 0;
  return Math.min(Math.round(moving), Math.round(totalSec || moving));
}

/* Compute per-km splits from a route */
function computeSplits(route) {
  if (!route || route.length < 2) return [];
  const splits = [];
  let currentKm = 0;
  let splitStartTs = route[0].ts;
  let splitStartKm = 0;
  let splitElevGain = 0;
  let lastEle = route[0].ele;

  for (let i = 1; i < route.length; i++) {
    const prev = route[i-1];
    const cur = route[i];
    const segKm = Haversine(prev, cur);
    currentKm += segKm;
    const dt = (Number(cur.ts) - Number(prev.ts)) / 1000;

    // Track elevation gain
    const ele = Number(cur.ele);
    if (ele != null && lastEle != null && ele > lastEle) {
      splitElevGain += ele - lastEle;
    }
    if (ele != null) lastEle = ele;

    // Close out a split when we cross a km boundary
    while (currentKm >= splitStartKm + 1) {
      const splitKm = 1;
      const overshoot = currentKm - (splitStartKm + 1);
      const segDt = dt > 0 ? (dt * (1 - overshoot / segKm)) : 0;
      const splitEndTs = Number(prev.ts) + segDt * 1000;
      const splitTimeSec = (splitEndTs - splitStartTs) / 1000;
      splits.push({
        km: splits.length + 1,
        timeSec: Math.max(1, Math.round(splitTimeSec)),
        elevGainM: Math.round(splitElevGain),
        avgSpeedKmh: splitTimeSec > 0 ? +(splitKm / (splitTimeSec / 3600)).toFixed(1) : 0,
      });
      splitStartKm += 1;
      splitStartTs = splitEndTs;
      splitElevGain = 0;
    }
  }
  return splits;
}

/* Downsampled elevation profile for the SVG chart */
function elevationProfile(route, maxPoints = 80) {
  if (!route || route.length < 2) return [];
  const pts = route.filter(p => p.ele != null && Number.isFinite(p.ele));
  if (pts.length < 2) return [];
  const totalKm = (() => {
    let d = 0;
    for (let i = 1; i < route.length; i++) d += Haversine(route[i-1], route[i]);
    return d;
  })();
  const step = Math.max(1, Math.floor(pts.length / maxPoints));
  const out = [];
  for (let i = 0; i < pts.length; i += step) {
    out.push({ ele: Number(pts[i].ele) });
  }
  // Ensure last point
  if (out[out.length - 1] !== pts[pts.length - 1]) {
    out.push({ ele: Number(pts[pts.length - 1].ele) });
  }
  return { points: out, totalKm };
}

const EMPTY_ROUTE = [];

export default function TerraAnalysis({ activity }) {
  const [expanded, setExpanded] = useState(false);
  const route = activity?.route || EMPTY_ROUTE;
  const hasElevation = activity?.hasElevation || route.some(p => p.ele != null);

  const splits = useMemo(() => computeSplits(route), [route]);
  const elevProfile = useMemo(() => hasElevation ? elevationProfile(route) : null, [route, hasElevation]);

  if (!route.length || splits.length === 0) return null;

  // SVG elevation chart geometry
  const W = 320, H = 90, PAD = 8;
  const elePts = elevProfile?.points || [];
  const minEle = elePts.length ? Math.min(...elePts.map(p => p.ele)) : 0;
  const maxEle = elePts.length ? Math.max(...elePts.map(p => p.ele)) : 100;
  const eleRange = Math.max(maxEle - minEle, 10);

  // Build SVG path
  const elevPath = elePts.length > 1
    ? elePts.map((p, i) => {
        const x = PAD + (i / (elePts.length - 1)) * (W - PAD * 2);
        const y = H - PAD - ((p.ele - minEle) / eleRange) * (H - PAD * 2);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ')
    : '';

  // Stats summary
  const totalTimeSec = activity.durationSec || 0;
  const movingSec = movingTime(route, totalTimeSec);
  const stoppedSec = Math.max(0, totalTimeSec - movingSec);

  return (
    <div className="terra-analysis">
      <button
        className="ta-header"
        onClick={() => setExpanded(v => !v)}
        aria-expanded={expanded}
      >
        <span className="ta-title">Analysis</span>
        <span className="ta-summary">
          {splits.length} splits · {hasElevation && `${Math.round(activity.elevationGainM || 0)}m climbed · `}
          {fmtClock(movingSec)} moving
        </span>
        <span className={`ta-chevron ${expanded ? 'open' : ''}`}>▾</span>
      </button>

      {expanded && (
        <div className="ta-body">
          {/* Elevation profile SVG */}
          {hasElevation && elevPath && (
            <div className="ta-chart-wrap">
              <div className="ta-chart-label">
                Elevation · {Math.round(minEle)}–{Math.round(maxEle)} m
              </div>
              <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} className="ta-chart">
                {/* Grid lines */}
                <line x1={PAD} y1={H/2} x2={W-PAD} y2={H/2} stroke="rgba(0,0,0,0.06)" strokeWidth="1"/>
                {/* Elevation area fill */}
                <path
                  d={`${elevPath} L${W-PAD},${H-PAD} L${PAD},${H-PAD} Z`}
                  fill="url(#ta-elev-grad)"
                  opacity="0.5"
                />
                {/* Elevation line */}
                <path d={elevPath} fill="none" stroke="#4A7C59" strokeWidth="2" strokeLinejoin="round"/>
                <defs>
                  <linearGradient id="ta-elev-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4A7C59" stopOpacity="0.4"/>
                    <stop offset="100%" stopColor="#4A7C59" stopOpacity="0.05"/>
                  </linearGradient>
                </defs>
              </svg>
            </div>
          )}

          {/* Splits table */}
          <div className="ta-splits">
            <div className="ta-splits-head">
              <span>km</span>
              <span>Time</span>
              <span>Speed</span>
              {hasElevation && <span>↑ Elev</span>}
            </div>
            {splits.map((s, i) => {
              const prev = splits[i-1];
              const faster = prev && s.timeSec < prev.timeSec;
              const slower = prev && s.timeSec > prev.timeSec;
              return (
                <div key={i} className="ta-split-row">
                  <span className="ta-split-km">{s.km}</span>
                  <span className={`ta-split-time ${faster ? 'fast' : ''} ${slower ? 'slow' : ''}`}>
                    {Math.floor(s.timeSec/60)}:{String(s.timeSec%60).padStart(2,'0')}
                    {faster && <span className="ta-arrow">↓</span>}
                    {slower && <span className="ta-arrow">↑</span>}
                  </span>
                  <span>{s.avgSpeedKmh} km/h</span>
                  {hasElevation && <span className="ta-split-elev">↑ {s.elevGainM}m</span>}
                </div>
              );
            })}
          </div>

          {/* Moving vs stopped breakdown */}
          <div className="ta-time-breakdown">
            <div className="ta-time-stat">
              <span className="ta-time-val">{fmtClock(movingSec)}</span>
              <span className="ta-time-label">Moving</span>
            </div>
            {stoppedSec > 30 && (
              <div className="ta-time-stat">
                <span className="ta-time-val">{fmtClock(stoppedSec)}</span>
                <span className="ta-time-label">Stopped</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
