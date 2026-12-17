import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { getCachedData, setCachedData, invalidateCachedData } from '../utils/cache';
import { useUI } from '../components/UIProvider';

/* ── Minimalist SVG icons matching the reference designs ── */
const Icon = ({ name, size = 18 }) => {
  const icons = {
    tree: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22v-6" />
        <path d="M12 16a6 6 0 0 1-6-6c0-2 1-4 3-5 0-3 3-4 6-4s6 1 6 4c2 1 3 3 3 5a6 6 0 0 1-6 6z" />
      </svg>
    ),
    compass: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
      </svg>
    ),
    cycling: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18.5" cy="17.5" r="3.5" />
        <circle cx="5.5" cy="17.5" r="3.5" />
        <circle cx="15" cy="5" r="1" />
        <path d="M12 17.5V14l-3-3 4-3 2 3h2" />
      </svg>
    ),
    walking: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m13 4 1 2-2 4 3 4-2 6" />
        <path d="m9 10-3 4 2 6" />
        <circle cx="12" cy="3" r="1.5" />
      </svg>
    ),
    driving: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3C13 6.8 11.8 6 10.5 6H8.2C7.5 6 7 6.5 7 7.2v3.3C7 11.2 7.5 11.7 8.2 11.7h1.6c.7 0 1.2-.5 1.2-1.2V9M2 17h10c1.1 0 2-.9 2-2V9" />
        <circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" />
      </svg>
    ),
    transit: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="3" width="16" height="16" rx="2" ry="2" /><path d="M6 6h12v4H6ZM6 14h2v2H6ZM16 14h2v2h-2ZM8 19v2M16 19v2" />
      </svg>
    ),
    clock: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    ),
    leaf: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
        <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
      </svg>
    ),
    filter: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
      </svg>
    ),
    trash: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6l-1 14H6L5 6" />
        <path d="M10 11v6M14 11v6" />
        <path d="M9 6V4h6v2" />
      </svg>
    ),
    download: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
    ),
    mapPin: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
    ),
  };
  return icons[name] || null;
};

const MODE_META = {
  walking: { label: 'Walking', icon: 'walking' },
  cycling: { label: 'Cycling', icon: 'cycling' },
  driving: { label: 'Driving', icon: 'driving' },
  transit: { label: 'Transit', icon: 'transit' },
};

const MAPBOX_TOKEN = process.env.REACT_APP_MAPBOX_API_KEY || '';

/* A real Mapbox plate for each trip, centred on its two endpoints.
   The straight connector is deliberately omitted - the pins carry the
   place, the cartography carries the context. */
const tripMapUrl = (trip) => {
  const o = trip.originCoords;
  const d = trip.destinationCoords;
  if (!MAPBOX_TOKEN || !o || !d) return '';
  const lng1 = parseFloat(o.lng);
  const lat1 = parseFloat(o.lat);
  const lng2 = parseFloat(d.lng);
  const lat2 = parseFloat(d.lat);
  if (![lng1, lat1, lng2, lat2].every(Number.isFinite)) return '';
  const sameSpot = Math.abs(lng1 - lng2) < 1e-5 && Math.abs(lat1 - lat2) < 1e-5;
  const view = sameSpot ? `${lng1},${lat1},14,0` : 'auto';
  return `https://api.mapbox.com/styles/v1/mapbox/outdoors-v12/static/pin-s+2f5c41(${lng1},${lat1}),pin-s+1c281f(${lng2},${lat2})/${view}/220x180@2x?access_token=${MAPBOX_TOKEN}`;
};

const ArrowRight = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="4" y1="12" x2="20" y2="12" />
    <polyline points="13 5 20 12 13 19" />
  </svg>
);

const TripHistory = ({ user }) => {
  const cachedTrips = getCachedData('trips', []);
  const [trips, setTrips] = useState(cachedTrips);
  const [loading, setLoading] = useState(cachedTrips.length === 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const navigate = useNavigate();
  const { confirm, toast } = useUI();
  const loadSeq = useRef(0);

  const loadTrips = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const { data } = await axios.get('/api/history');
      if (seq !== loadSeq.current) return;
      if (Array.isArray(data)) {
        const sorted = [...data].sort((a, b) => new Date(b.date) - new Date(a.date));
        setTrips(sorted);
        setCachedData('trips', sorted);
      }
    } catch (e) {
      if (seq === loadSeq.current) console.warn('History fetch error:', e);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrips();
    const refresh = () => loadTrips();
    window.addEventListener('focus', refresh);
    window.addEventListener('gr:history-updated', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('gr:history-updated', refresh);
    };
  }, [loadTrips]);

  const handleClearHistory = async () => {
    const ok = await confirm(
      'Are you sure you want to clear your entire trip history? This cannot be undone.',
      {
        title: 'Clear trip history',
        confirmLabel: 'Clear all',
        danger: true,
      }
    );
    if (!ok) return;
    try {
      await axios.delete('/api/history');
      invalidateCachedData('trips');
      try { localStorage.removeItem('gr_trip_history'); } catch {}
      setTrips([]);
      toast('Trip history cleared', 'success');
      window.dispatchEvent(new CustomEvent('gr:stats-updated'));
    } catch (e) {
      console.error('Clear history error:', e);
      toast('Could not clear history. Please try again.', 'error');
    }
  };

  const exportCSV = () => {
    if (!trips.length) return;
    // Escape CSV-special characters per RFC 4180: wrap in quotes and
    // double any embedded quotes (so `He said "hi"` → `"He said ""hi"""`).
    // Also prefix cells starting with = + - @ so spreadsheet apps don't
    // treat them as formulas (CSV injection protection).
    const escapeCell = (val) => {
      const s = String(val == null ? '' : val);
      let escaped = s.replace(/"/g, '""');
      // Guard against formula injection: =cmd|' /root/path'!A1 type attacks
      if (/^[=+\-@\t\r]/.test(escaped)) escaped = "'" + escaped;
      return `"${escaped}"`;
    };
    const rows = [
      ['Date', 'Origin', 'Destination', 'Mode', 'Distance (km)', 'Duration (min)', 'CO2 Saved (kg)', 'Calories'],
      ...trips.map(t => [
        new Date(t.date).toLocaleDateString(),
        t.originName,
        t.destinationName,
        t.mode,
        t.distance,
        t.duration,
        t.co2Saved,
        t.calories || 0,
      ]),
    ];
    const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(r => r.map(escapeCell).join(',')).join('\n');
    const encoded = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encoded);
    link.setAttribute('download', `greenroute-impact-history-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Aggregated Stats
  const stats = useMemo(() => {
    const totalCount = trips.length;
    const totalCO2 = trips.reduce((sum, t) => sum + (parseFloat(t.co2Saved) || 0), 0);

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const startOfCurrentMonth = new Date(currentYear, currentMonth, 1);
    const startOfLastMonth = new Date(currentYear, currentMonth - 1, 1);
    const endOfLastMonth = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999);

    let thisMonthCO2 = 0;
    let lastMonthCO2 = 0;
    let thisMonthTrips = 0;

    const modeCounts = {};

    trips.forEach(t => {
      const co2 = parseFloat(t.co2Saved) || 0;
      const d = t.date ? new Date(t.date) : (t.createdAt ? new Date(t.createdAt) : null);

      if (d && !isNaN(d.getTime())) {
        if (d >= startOfCurrentMonth && d <= now) {
          thisMonthCO2 += co2;
          thisMonthTrips += 1;
        } else if (d >= startOfLastMonth && d <= endOfLastMonth) {
          lastMonthCO2 += co2;
        }
      }

      const m = (t.mode || 'cycling').toLowerCase();
      modeCounts[m] = (modeCounts[m] || 0) + 1;
    });

    // Calculate month-over-month trend
    let co2BadgeText = '0 kg this month';
    let co2BadgeType = 'neutral';

    if (lastMonthCO2 > 0) {
      const diffPct = Math.round(((thisMonthCO2 - lastMonthCO2) / lastMonthCO2) * 100);
      if (diffPct > 0) {
        co2BadgeText = `+${diffPct}% this month`;
        co2BadgeType = 'green';
      } else if (diffPct < 0) {
        co2BadgeText = `${diffPct}% this month`;
        co2BadgeType = 'neutral';
      } else {
        co2BadgeText = '0% change this month';
        co2BadgeType = 'neutral';
      }
    } else if (thisMonthCO2 > 0) {
      co2BadgeText = `+${thisMonthCO2.toFixed(1)} kg this month`;
      co2BadgeType = 'green';
    }

    // Determine primary mode
    let primaryMode = 'None';
    let primaryPct = 0;

    if (totalCount > 0) {
      const sortedModes = Object.keys(modeCounts).sort((a, b) => modeCounts[b] - modeCounts[a]);
      const topMode = sortedModes[0];
      if (topMode) {
        primaryMode = topMode.charAt(0).toUpperCase() + topMode.slice(1);
        primaryPct = Math.round((modeCounts[topMode] / totalCount) * 100);
      }
    }

    return {
      totalCO2: totalCO2.toFixed(1),
      totalCount,
      thisMonthTrips,
      co2BadgeText,
      co2BadgeType,
      primaryMode,
      primaryPct,
    };
  }, [trips]);

  // Filtered trips
  const filteredTrips = useMemo(() => {
    return trips.filter(t => {
      const mode = (t.mode || '').toLowerCase();
      if (activeFilter !== 'all' && mode !== activeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const origin = (t.originName || '').toLowerCase();
        const dest = (t.destinationName || '').toLowerCase();
        return origin.includes(q) || dest.includes(q);
      }
      return true;
    });
  }, [trips, activeFilter, searchQuery]);

  const formatDate = (dateStr) => {
    const d = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.floor((now - d) / 86400000);
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (diffDays === 0) return `Today, ${timeStr}`;
    if (diffDays === 1) return `Yesterday, ${timeStr}`;
    return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
  };

  const handleRepeatTrip = (trip) => {
    const params = new URLSearchParams();
    if (trip.originName) params.set('from', trip.originName);
    if (trip.destinationName) params.set('to', trip.destinationName);
    if (trip.originCoords?.lat && trip.originCoords?.lng) {
      params.set('from_coords', `${trip.originCoords.lng},${trip.originCoords.lat}`);
    }
    if (trip.destinationCoords?.lat && trip.destinationCoords?.lng) {
      params.set('to_coords', `${trip.destinationCoords.lng},${trip.destinationCoords.lat}`);
    }
    if (trip.mode) params.set('mode', trip.mode);
    navigate(`/?${params.toString()}`);
  };

  return (
    <div className="history-page">
      <div className="history-shell">
        <header className="history-header">
          <div className="history-heading">
            <p className="history-eyebrow">Your archive</p>
            <h1>Trip history</h1>
            <p className="history-sub">
              Every route you have logged, and the carbon it kept out of the air.
            </p>
          </div>

          <div className="history-tools">
            <div className="history-search">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.5 }}>
                <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                placeholder="Search trips"
                aria-label="Search trips"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="history-search-input"
              />
            </div>
            {trips.length > 0 && (
              <>
                <button onClick={exportCSV} className="history-icon-btn" title="Export CSV" aria-label="Export trip history as CSV">
                  <Icon name="download" size={16} />
                </button>
                <button onClick={handleClearHistory} className="history-icon-btn danger" title="Clear history" aria-label="Clear trip history">
                  <Icon name="trash" size={16} />
                </button>
              </>
            )}
          </div>
        </header>

        <section className="history-summary" aria-label="Trip totals">
          <div className="summary-item">
            <span className="summary-label">CO₂ saved</span>
            <span className="summary-value">
              {stats.totalCO2}<span className="summary-unit">kg</span>
            </span>
            <span className="summary-note">{stats.co2BadgeText}</span>
          </div>
          <div className="summary-item">
            <span className="summary-label">Journeys</span>
            <span className="summary-value">{stats.totalCount}</span>
            <span className="summary-note">
              {stats.totalCount > 0 ? `${stats.thisMonthTrips} this month` : 'None logged yet'}
            </span>
          </div>
          <div className="summary-item">
            <span className="summary-label">Primary mode</span>
            <span className="summary-value summary-value-text">{stats.primaryMode}</span>
            <span className="summary-note">
              {stats.totalCount > 0 ? `${stats.primaryPct}% of trips` : 'No mode yet'}
            </span>
          </div>
        </section>

        {/* ── Recent Journeys Section ── */}
        <section className="history-recent">
          <div className="history-recent-head">
            <div>
              <h2>Recent journeys</h2>
              <p>
                {filteredTrips.length} {filteredTrips.length === 1 ? 'trip' : 'trips'}
                {activeFilter !== 'all' || searchQuery.trim() ? ' in this view' : ' logged'}
              </p>
            </div>

            <div className="history-filters" role="group" aria-label="Filter trips by mode">
              {['all', 'walking', 'cycling', 'driving', 'transit'].map((mode) => (
                <button
                  key={mode}
                  className={activeFilter === mode ? 'active' : ''}
                  onClick={() => setActiveFilter(mode)}
                  aria-pressed={activeFilter === mode}
                >
                  {mode === 'all' ? 'All' : MODE_META[mode]?.label || mode}
                </button>
              ))}
            </div>
          </div>

          {/* Trip Cards List */}
          {loading ? (
            <div className="history-skeleton" aria-label="Loading trips" aria-busy="true">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="skeleton-row">
                  <div className="skeleton-thumb" />
                  <div className="skeleton-copy">
                    <span className="skeleton-line short" />
                    <span className="skeleton-line" />
                    <span className="skeleton-line medium" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredTrips.length === 0 ? (
            <div className={`history-empty ${trips.length === 0 ? 'has-guide' : ''}`}>
              <div className="history-empty-copy">
                <h3>{trips.length === 0 ? 'No journeys yet' : 'No trips in this view'}</h3>
                <p>
                  {trips.length === 0
                    ? 'Plan a route to start a record of the distance you cover and the carbon you avoid.'
                    : 'Try another mode, or clear the search to see the full archive.'}
                </p>
              </div>

              {trips.length === 0 && (
                <div className="history-empty-guide" aria-label="What a logged trip records">
                  <div>
                    <p><strong>Mode and route</strong>How you travelled, and the ground you took.</p>
                  </div>
                  <div>
                    <p><strong>Distance</strong>Every kilometre, added to your running total.</p>
                  </div>
                  <div>
                    <p><strong>Carbon</strong>CO₂ avoided against the same trip by car.</p>
                  </div>
                </div>
              )}

              <button
                onClick={() => {
                  if (trips.length === 0) navigate('/');
                  else { setSearchQuery(''); setActiveFilter('all'); }
                }}
                className="history-empty-cta"
              >
                {trips.length === 0 ? 'Plan a route' : 'Clear filters'}
              </button>
            </div>
          ) : (
            <div className="trip-list">
              {filteredTrips.map((trip, idx) => {
                const modeMeta = MODE_META[trip.mode?.toLowerCase()] || MODE_META.cycling;
                const origin = trip.originName?.split(',')[0] || 'Unknown origin';
                const destination = trip.destinationName?.split(',')[0] || 'Unknown destination';
                const thumb = tripMapUrl(trip);
                const co2 = parseFloat(trip.co2Saved) || 0;
                const minutes = trip.duration
                  ? Math.round(parseFloat(trip.duration))
                  : Math.max(1, Math.round((trip.durationSeconds || 60) / 60));
                const distance = parseFloat(trip.distance);

                return (
                  <article key={trip._id || idx} className="trip-card">
                    <div className="trip-thumb">
                      {thumb ? (
                        <img src={thumb} alt={`Map of ${origin} to ${destination}`} loading="lazy" />
                      ) : (
                        <div className="trip-thumb-fallback" aria-hidden="true" />
                      )}
                      <span className="trip-mode-badge" title={modeMeta.label}>
                        <Icon name={modeMeta.icon} size={13} />
                      </span>
                    </div>

                    <div className="trip-body">
                      <div className="trip-meta">
                        <time>{formatDate(trip.date)}</time>
                        <span className="trip-mode-label">{modeMeta.label}</span>
                      </div>

                      <h3 className="trip-title">
                        {origin}
                        <span className="trip-arrow"><ArrowRight /></span>
                        {destination}
                      </h3>

                      <div className="trip-stats">
                        <span className="trip-stat">
                          <Icon name="clock" size={14} />
                          {minutes} min
                        </span>
                        {Number.isFinite(distance) && distance > 0 && (
                          <span className="trip-stat">{distance.toFixed(1)} km</span>
                        )}
                        <span className="trip-co2">
                          {co2 > 0 ? `${co2.toFixed(2)} kg CO₂ saved` : '0.00 kg CO₂'}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleRepeatTrip(trip)}
                      className="trip-repeat"
                      aria-label={`Plan this route again: ${origin} to ${destination}`}
                    >
                      Repeat route
                      <ArrowRight />
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <style>{`
        .history-page {
          min-height: 100%;
          padding: clamp(1.5rem, 3.2vw, 2.75rem) clamp(1rem, 3.2vw, 2.75rem) 5rem;
          background: var(--bg-primary, #FBF9F4);
          color: var(--text-primary, #1C281F);
          font-family: 'Outfit', system-ui, sans-serif;
        }

        .history-shell {
          width: 100%;
          max-width: none;
          margin: 0;
        }

        /* ── Header ── */
        .history-header {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 2rem;
          flex-wrap: wrap;
          padding-bottom: 1.4rem;
          border-bottom: 1px solid var(--border-color);
        }

        .history-eyebrow {
          margin: 0 0 0.4rem;
          font-size: 0.75rem;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--text-muted, #95A599);
        }

        .history-heading h1 {
          margin: 0;
          font-family: 'Newsreader', Georgia, serif;
          font-size: clamp(2.35rem, 4vw, 3.4rem);
          font-weight: 500;
          line-height: 0.98;
          letter-spacing: -0.03em;
          color: var(--text-primary);
        }

        .history-sub {
          max-width: 52ch;
          margin: 0.6rem 0 0;
          font-size: 0.96rem;
          line-height: 1.5;
          color: var(--text-secondary);
        }

        .history-tools {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding-bottom: 2px;
        }

        .history-search {
          width: 260px;
          height: 40px;
          display: flex;
          align-items: center;
          gap: 0.45rem;
          padding: 0 0.7rem;
          border: 1px solid var(--border-color);
          border-radius: 8px;
          background: var(--bg-card);
          color: var(--text-secondary);
          transition: border-color 150ms ease, box-shadow 150ms ease;
        }

        .history-search:focus-within {
          border-color: var(--primary);
          box-shadow: 0 0 0 3px var(--primary-glow);
        }

        .history-page .history-search input.history-search-input {
          width: 100%;
          height: 100%;
          padding: 0;
          border: 0;
          border-radius: 0;
          outline: 0;
          background: transparent;
          color: var(--text-primary);
          font: inherit;
          font-size: 0.9rem;
          box-shadow: none;
        }

        .history-page .history-search input.history-search-input:focus {
          border: 0;
          background: transparent;
          box-shadow: none;
        }

        .history-page .history-search input.history-search-input::placeholder {
          color: var(--text-placeholder, #B2BFB5);
        }

        .history-icon-btn {
          width: 38px;
          height: 38px;
          border: 1px solid var(--border-color);
          border-radius: 8px;
          background: transparent;
          color: var(--text-secondary);
          display: grid;
          place-items: center;
          cursor: pointer;
          transition: background 150ms ease, border-color 150ms ease, color 150ms ease;
        }

        .history-icon-btn:hover {
          background: var(--hover-bg);
          border-color: var(--primary);
          color: var(--primary);
        }

        .history-icon-btn.danger:hover {
          border-color: var(--red);
          color: var(--red);
          background: rgba(220, 38, 38, 0.06);
        }

        /* ── Summary strip ── */
        .history-summary {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          border-bottom: 1px solid var(--border-color);
        }

        .summary-item {
          display: flex;
          flex-direction: column;
          gap: 0.28rem;
          padding: 1.35rem 2rem 1.45rem;
          border-left: 1px solid var(--border-color);
          min-width: 0;
        }

        .summary-item:first-child {
          padding-left: 0;
          border-left: 0;
        }

        .summary-label {
          display: block;
          margin-bottom: 0.45rem;
          font-size: 0.72rem;
          font-weight: 600;
          letter-spacing: 0.01em;
          color: var(--text-muted, #95A599);
        }

        .summary-value {
          font-family: 'Newsreader', Georgia, serif;
          font-size: clamp(2rem, 3.4vw, 2.7rem);
          font-weight: 500;
          line-height: 1;
          letter-spacing: -0.02em;
          color: var(--text-primary);
          font-variant-numeric: tabular-nums;
        }

        .summary-value-text {
          font-size: clamp(1.55rem, 2.7vw, 2.15rem);
        }

        .summary-unit {
          margin-left: 0.35rem;
          font-family: 'Outfit', sans-serif;
          font-size: 0.86rem;
          font-weight: 500;
          letter-spacing: 0;
          color: var(--text-secondary);
        }

        .summary-note {
          font-size: 0.84rem;
          color: var(--text-secondary);
        }

        /* ── Recent journeys ── */
        .history-recent {
          margin-top: 1.85rem;
        }

        .history-recent-head {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 1rem;
          flex-wrap: wrap;
          margin-bottom: 0.6rem;
        }

        .history-recent-head h2 {
          margin: 0;
          font-family: 'Newsreader', Georgia, serif;
          font-size: 1.8rem;
          font-weight: 500;
          letter-spacing: -0.02em;
          color: var(--text-primary);
        }

        .history-recent-head p {
          margin: 0.2rem 0 0;
          font-size: 0.84rem;
          color: var(--text-secondary);
        }

        .history-filters {
          display: flex;
          gap: 0.5rem;
          flex-wrap: wrap;
          overflow-x: auto;
          scrollbar-width: none;
        }

        .history-filters::-webkit-scrollbar { display: none; }

        .history-filters button {
          position: relative;
          padding: 0.58rem 0.95rem;
          border: 1px solid var(--border-color);
          border-radius: 999px;
          background: var(--primary-soft);
          color: var(--primary);
          font: inherit;
          font-size: 0.86rem;
          font-weight: 600;
          line-height: 1;
          cursor: pointer;
          white-space: nowrap;
          transition: color 150ms ease, background 150ms ease, border-color 150ms ease;
        }

        .history-filters button:hover {
          color: var(--primary-hover);
          border-color: var(--primary);
        }

        .history-filters button.active {
          color: var(--text-inverse);
          background: var(--primary);
          border-color: var(--primary);
          font-weight: 600;
        }

        .history-filters button.active::after { content: none; }

        /* ── Trip rows ── */
        .trip-list {
          border-top: 1px solid var(--border-color);
        }

        .trip-card {
          display: grid;
          grid-template-columns: 104px minmax(0, 1fr) auto;
          align-items: center;
          gap: 1.35rem;
          padding: 1rem 0;
          border-bottom: 1px solid var(--border-color);
        }

        .trip-thumb {
          position: relative;
          width: 104px;
          height: 80px;
          border-radius: 8px;
          overflow: hidden;
          background: var(--bg-input);
          border: 1px solid var(--border-color);
        }

        .trip-thumb img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: cover;
          filter: saturate(0.9);
          transition: transform 320ms ease;
        }

        .trip-card:hover .trip-thumb img { transform: scale(1.035); }

        .trip-thumb-fallback {
          position: absolute;
          inset: 0;
          background:
            radial-gradient(120% 90% at 18% 8%, transparent 57%, var(--border-color) 58%, transparent 59%),
            radial-gradient(90% 80% at 84% 92%, transparent 51%, var(--border-color) 52%, transparent 53%),
            var(--bg-input);
        }

        .trip-mode-badge {
          position: absolute;
          left: 6px;
          bottom: 6px;
          width: 22px;
          height: 22px;
          display: grid;
          place-items: center;
          border: 1px solid var(--border-color);
          border-radius: 5px;
          background: var(--bg-card);
          color: var(--primary);
        }

        .trip-body {
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 0.18rem;
        }

        .trip-meta {
          display: flex;
          align-items: center;
          gap: 0.7rem;
          min-width: 0;
        }

        .trip-meta time {
          font-size: 0.8rem;
          color: var(--text-muted, #95A599);
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        .trip-mode-label {
          font-size: 0.72rem;
          font-weight: 600;
          letter-spacing: 0.01em;
          color: var(--primary);
        }

        .trip-title {
          margin: 0;
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          font-family: 'Outfit', sans-serif;
          font-size: 1.08rem;
          font-weight: 500;
          letter-spacing: -0.01em;
          line-height: 1.3;
          color: var(--text-primary);
          transition: color 150ms ease;
        }

        .trip-card:hover .trip-title { color: var(--primary); }

        .trip-arrow {
          display: inline-flex;
          margin: 0 0.45rem;
          color: var(--text-muted, #95A599);
        }

        .trip-stats {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 1rem;
          margin-top: 0.16rem;
          font-size: 0.84rem;
          color: var(--text-secondary);
          font-variant-numeric: tabular-nums;
        }

        .trip-stat {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
        }

        .trip-co2 {
          color: var(--primary);
          font-weight: 600;
        }

        .trip-repeat {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.45rem 0;
          border: 0;
          background: none;
          color: var(--primary);
          font: inherit;
          font-size: 0.84rem;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
        }

        .trip-repeat svg { transition: transform 180ms ease; }
        .trip-repeat:hover { color: var(--primary-hover); }
        .trip-repeat:hover svg { transform: translateX(3px); }

        /* ── Empty ── */
        .history-empty {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          gap: 2rem;
          padding: 2.4rem 0;
          border-top: 1px solid var(--border-color);
          border-bottom: 1px solid var(--border-color);
        }

        .history-empty.has-guide {
          grid-template-columns: minmax(0, 1fr) minmax(320px, 0.9fr) auto;
        }

        .history-empty h3 {
          margin: 0;
          font-family: 'Newsreader', Georgia, serif;
          font-size: 1.6rem;
          font-weight: 500;
          color: var(--text-primary);
        }

        .history-empty p {
          max-width: 52ch;
          margin: 0.35rem 0 0;
          font-size: 0.92rem;
          line-height: 1.55;
          color: var(--text-secondary);
        }

        .history-empty-guide {
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
          padding-left: 1.25rem;
          border-left: 1px solid var(--border-color);
        }

        .history-empty-guide > div {
          min-width: 0;
        }

        .history-empty-guide p {
          margin: 0;
          max-width: none;
          font-size: 0.84rem;
          line-height: 1.45;
        }

        .history-empty-guide strong {
          display: block;
          font-size: 0.86rem;
          font-weight: 600;
          color: var(--text-primary);
        }

        .history-empty-cta {
          height: 40px;
          padding: 0 1.1rem;
          border: 0;
          border-radius: 8px;
          background: var(--primary);
          color: var(--text-inverse);
          font: inherit;
          font-size: 0.88rem;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
          transition: background 150ms ease;
        }

        .history-empty-cta:hover { background: var(--primary-hover); }

        /* ── Skeleton ── */
        .history-skeleton {
          border-top: 1px solid var(--border-color);
        }

        .skeleton-row {
          display: grid;
          grid-template-columns: 104px minmax(0, 1fr);
          align-items: center;
          gap: 1.35rem;
          padding: 1rem 0;
          border-bottom: 1px solid var(--border-color);
        }

        .skeleton-thumb {
          width: 104px;
          height: 80px;
          border-radius: 8px;
          background: var(--bg-input);
          animation: historyPulse 1.4s ease-in-out infinite;
        }

        .skeleton-copy {
          display: flex;
          flex-direction: column;
          gap: 0.45rem;
        }

        .skeleton-line {
          width: 34%;
          height: 9px;
          border-radius: 4px;
          background: var(--bg-input);
          animation: historyPulse 1.4s ease-in-out infinite;
        }

        .skeleton-line.short { width: 20%; }
        .skeleton-line.medium { width: 46%; }

        @keyframes historyPulse {
          0%, 100% { opacity: 0.55; }
          50% { opacity: 1; }
        }

        .history-page button:focus-visible,
        .history-page a:focus-visible {
          outline: 2px solid var(--primary);
          outline-offset: 2px;
        }

        @media (max-width: 1180px) {
          .history-empty.has-guide { grid-template-columns: minmax(0, 1fr) auto; }

          .history-empty-guide {
            grid-column: 1 / -1;
            grid-row: 2;
            flex-direction: row;
            flex-wrap: wrap;
            gap: 0.85rem 2rem;
            padding: 1rem 0 0;
            border-left: 0;
            border-top: 1px solid var(--border-color);
          }

          .history-empty-guide > div { flex: 1 1 220px; }

          .history-empty-cta {
            grid-column: 2;
            grid-row: 1;
            justify-self: end;
          }
        }

        @media (max-width: 820px) {
          .history-page { padding: 1.35rem 1.1rem 3.5rem; }

          .history-header {
            align-items: flex-start;
            gap: 1.15rem;
            padding-bottom: 1.1rem;
          }

          .history-heading h1 { font-size: clamp(2.1rem, 8vw, 2.7rem); }

          .history-tools { width: 100%; }
          .history-search { flex: 1; width: auto; }

          .history-empty,
          .history-empty.has-guide { grid-template-columns: 1fr; gap: 1.2rem; }

          .history-empty-guide { grid-column: 1; grid-row: auto; padding-top: 0.9rem; }

          .history-empty-cta {
            grid-column: 1;
            grid-row: auto;
            justify-self: start;
          }

          .summary-item { padding: 1.1rem 1rem 1.2rem; }
          .summary-value { font-size: 2rem; }

          .trip-card {
            grid-template-columns: 84px minmax(0, 1fr);
            gap: 1rem;
            padding: 0.9rem 0;
          }

          .trip-thumb { width: 84px; height: 72px; }

          .trip-repeat {
            grid-column: 2;
            justify-self: start;
            padding: 0.1rem 0 0.15rem;
          }

          .history-empty {
            flex-direction: column;
            align-items: flex-start;
            gap: 1rem;
            padding: 1.6rem 0;
          }

          .skeleton-row { grid-template-columns: 84px 1fr; gap: 1rem; }
          .skeleton-thumb { width: 84px; height: 72px; }
        }

        @media (max-width: 560px) {
          .history-heading h1 { font-size: 2.15rem; }

          .summary-item { padding: 0.9rem 0.7rem 1rem; }
          .summary-item:first-child { padding-left: 0; }
          .summary-label { font-size: 0.68rem; letter-spacing: 0.01em; }
          .summary-value { font-size: 1.65rem; }
          .summary-value-text { font-size: 1.25rem; }
          .summary-note { font-size: 0.7rem; }

          .history-recent-head { align-items: flex-start; }
          .history-filters { gap: 0.45rem; width: 100%; }

          .trip-title { font-size: 0.95rem; }
          .trip-meta { flex-wrap: wrap; gap: 0.4rem; }
          .trip-stats { gap: 0.7rem; font-size: 0.72rem; }
        }

        @media (prefers-reduced-motion: reduce) {
          .trip-thumb img,
          .trip-repeat svg,
          .trip-title { transition: none; }
          .skeleton-thumb,
          .skeleton-line { animation: none; }
        }
      `}</style>
    </div>
  );
};

export default TripHistory;
