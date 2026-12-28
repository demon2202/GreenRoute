import React, { useMemo } from 'react';
import { fmtDist } from './geo';
import { TerraIcon } from './Icons';
import { computeEquivalences } from '../../utils/co2Equivalences';

/* ────────────────────────────────────────────────────────────
   TerraGoals + TerraRecap - Strava-style motivation cards
   that transform TerraHome from a static gallery into a "your
   fitness journey" dashboard. Both are pure-client-side from
   the existing /api/terra/activities list - no backend changes.
   ──────────────────────────────────────────────────────────── */

const WEEKLY_GOAL_KM = 60; // default; matches User.preferences.monthlyGoal
const WEEKLY_GOAL_ELEV_M = 500;

/* Get ISO week start (Monday) for a date */
function weekStart(d) {
  const date = new Date(d);
  const day = date.getDay() || 7; // 0=Sun → 7
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - day + 1);
  return date;
}

/* Aggregate all activities that started in the current week */
function aggregateThisWeek(activities) {
  const ws = weekStart(new Date()).getTime();
  const weekActivities = activities.filter(a => new Date(a.startTime || a.createdAt).getTime() >= ws);
  let km = 0, elevM = 0, durationSec = 0, co2 = 0;
  for (const a of weekActivities) {
    km += Number(a.distanceKm) || 0;
    elevM += Number(a.elevationGainM) || 0;
    durationSec += Number(a.durationSec) || 0;
    co2 += Number(a.co2SavedKg) || 0;
  }
  return { km, elevM, durationSec, co2, count: weekActivities.length };
}

/* Monthly recap - km + delta vs previous month + longest ride */
function monthlyRecap(activities) {
  const now = new Date();
  const thisMonth = activities.filter(a => {
    const d = new Date(a.startTime || a.createdAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonth = activities.filter(a => {
    const d = new Date(a.startTime || a.createdAt);
    return d.getMonth() === lastMonthDate.getMonth() && d.getFullYear() === lastMonthDate.getFullYear();
  });

  const thisKm = thisMonth.reduce((s, a) => s + (Number(a.distanceKm) || 0), 0);
  const lastKm = lastMonth.reduce((s, a) => s + (Number(a.distanceKm) || 0), 0);
  const deltaPct = lastKm > 0 ? Math.round(((thisKm - lastKm) / lastKm) * 100) : null;

  const longestRide = thisMonth.reduce((max, a) =>
    (Number(a.distanceKm) || 0) > (Number(max?.distanceKm) || 0) ? a : max, null);

  return {
    km: thisKm,
    count: thisMonth.length,
    deltaPct,
    longestKm: longestRide ? Number(longestRide.distanceKm) : 0,
    longestTitle: longestRide?.title || 'Untitled ride',
    elevM: thisMonth.reduce((s, a) => s + (Number(a.elevationGainM) || 0), 0),
  };
}

export function TerraGoals({ activities }) {
  const week = useMemo(() => aggregateThisWeek(activities), [activities]);
  const pctKm = Math.min(100, Math.round((week.km / WEEKLY_GOAL_KM) * 100));
  const pctElev = Math.min(100, Math.round((week.elevM / WEEKLY_GOAL_ELEV_M) * 100));
  const smashed = week.km >= WEEKLY_GOAL_KM;

  // SVG circular progress ring geometry
  const R = 52, C = 2 * Math.PI * R;
  const dashOffset = C * (1 - pctKm / 100);

  return (
    <div className="terra-goals-card">
      <div className="tg-header">
        <span className="tg-title">This Week</span>
        <span className="tg-streak">{week.count} {week.count === 1 ? 'activity' : 'activities'}</span>
      </div>

      <div className="tg-body">
        {/* Circular progress ring */}
        <div className="tg-ring-wrap">
          <svg width="120" height="120" viewBox="0 0 120 120">
            <circle cx="60" cy="60" r={R} fill="none" stroke="rgba(74,124,89,0.15)" strokeWidth="10"/>
            <circle
              cx="60" cy="60" r={R} fill="none"
              stroke={smashed ? '#16a34a' : 'var(--green-600, #4A7C59)'}
              strokeWidth="10" strokeLinecap="round"
              strokeDasharray={C} strokeDashoffset={dashOffset}
              transform="rotate(-90 60 60)"
              style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.16,1,0.3,1)' }}
            />
          </svg>
          <div className="tg-ring-label">
            <div className="tg-ring-pct">{pctKm}%</div>
            <div className="tg-ring-sub">of {WEEKLY_GOAL_KM} km</div>
          </div>
        </div>

        {/* Stats breakdown */}
        <div className="tg-stats">
          <div className="tg-stat">
            <span className="tg-stat-val">{fmtDist(week.km)}</span>
            <span className="tg-stat-unit">km</span>
            <span className="tg-stat-label">Distance</span>
          </div>
          <div className="tg-stat">
            <span className="tg-stat-val">{Math.round(week.elevM)}</span>
            <span className="tg-stat-unit">m</span>
            <span className="tg-stat-label">Climbed</span>
          </div>
          <div className="tg-stat">
            <span className="tg-stat-val">{Math.floor(week.durationSec / 60)}</span>
            <span className="tg-stat-unit">min</span>
            <span className="tg-stat-label">Moving</span>
          </div>
        </div>
      </div>

      {smashed && (
        <div className="tg-goal-smashed">
          <TerraIcon name="flag" size={15} /> Goal reached - you rode {fmtDist(week.km)} km this week.
        </div>
      )}

      {/* Elevation sub-progress */}
      <div className="tg-sub-progress">
        <span>Climbing goal · {Math.round(week.elevM)}/{WEEKLY_GOAL_ELEV_M} m</span>
        <div className="tg-sub-bar">
          <div className="tg-sub-fill" style={{ width: `${pctElev}%` }} />
        </div>
      </div>
    </div>
  );
}

export function TerraRecap({ activities }) {
  const recap = useMemo(() => monthlyRecap(activities), [activities]);
  if (recap.count === 0) return null;

  const monthName = new Date().toLocaleDateString('en-US', { month: 'long' });
  const equiv = computeEquivalences(recap.km * 0.21); // approx CO₂ from km (cycling ~0.21 kg/km saved vs car)

  return (
    <div className="terra-recap-card">
      <div className="tr-header">
        <div>
          <div className="tr-eyebrow">{monthName} so far</div>
          <div className="tr-big">{fmtDist(recap.km)} <span>km</span></div>
        </div>
        {recap.deltaPct !== null && (
          <div className={`tr-delta ${recap.deltaPct >= 0 ? 'up' : 'down'}`}>
            {recap.deltaPct >= 0 ? '↑' : '↓'} {Math.abs(recap.deltaPct)}% vs last month
          </div>
        )}
      </div>

      <div className="tr-stats">
        <div className="tr-stat">
          <span className="tr-stat-val">{recap.count}</span>
          <span className="tr-stat-label">rides</span>
        </div>
        <div className="tr-stat">
          <span className="tr-stat-val">{Math.round(recap.elevM)}</span>
          <span className="tr-stat-label">m climbed</span>
        </div>
        {recap.longestKm > 0 && (
          <div className="tr-stat">
            <span className="tr-stat-val">{fmtDist(recap.longestKm)}</span>
            <span className="tr-stat-label">longest km</span>
          </div>
        )}
      </div>

      {recap.km > 0 && (
        <div className="tr-equiv">
          <TerraIcon name="leaf" size={14} /> That's like planting <b>{equiv.trees}</b> trees or avoiding <b>{equiv.carKm}</b> km of driving.
        </div>
      )}
    </div>
  );
}
