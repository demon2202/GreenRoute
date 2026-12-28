import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import './SavedPlaces.css';

/* ── Minimalist SVG icons matching the design system ── */
const Icon = ({ name, size = 18, color = 'currentColor' }) => {
  const icons = {
    tree: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22v-6" />
        <path d="M12 16a6 6 0 0 1-6-6c0-2 1-4 3-5 0-3 3-4 6-4s6 1 6 4c2 1 3 3 3 5a6 6 0 0 1-6 6z" />
      </svg>
    ),
    compass: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
      </svg>
    ),
    cycling: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18.5" cy="17.5" r="3.5" />
        <circle cx="5.5" cy="17.5" r="3.5" />
        <circle cx="15" cy="5" r="1" />
        <path d="M12 17.5V14l-3-3 4-3 2 3h2" />
      </svg>
    ),
    walking: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m13 4 1 2-2 4 3 4-2 6" />
        <path d="m9 10-3 4 2 6" />
        <circle cx="12" cy="3" r="1.5" />
      </svg>
    ),
    transit: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="3" width="16" height="16" rx="2" ry="2" />
        <path d="M6 6h12v4H6ZM6 14h2v2H6ZM16 14h2v2h-2ZM8 19v2M16 19v2" />
      </svg>
    ),
    driving: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3C13 6.8 11.8 6 10.5 6H8.2C7.5 6 7 6.5 7 7.2v3.3C7 11.2 7.5 11.7 8.2 11.7h1.6c.7 0 1.2-.5 1.2-1.2V9M2 17h10c1.1 0 2-.9 2-2V9" />
        <circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" />
      </svg>
    ),
    mapPin: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
    ),
    search: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
    ),
    bell: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    ),
    plus: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    ),
    trash: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      </svg>
    ),
    arrowRight: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="5" y1="12" x2="19" y2="12" />
        <polyline points="12 5 19 12 12 19" />
      </svg>
    ),
    close: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    ),
    leaf: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 3.5 1 8.5C18 15 15 20 11 20Z" />
        <path d="M19 2c-2.26 4.33-5.27 7.14-8 10" />
      </svg>
    ),
    clock: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    )
  };
  return icons[name] || null;
};

const CATEGORY_META = {
  Home: { color: '#10b981', label: 'Home Base', icon: 'tree' },
  Work: { color: '#3b82f6', label: 'Workplace', icon: 'compass' },
  Studio: { color: '#8b5cf6', label: 'Studio & Office', icon: 'compass' },
  Park: { color: '#059669', label: 'Park & Nature', icon: 'tree' },
  Gym: { color: '#f59e0b', label: 'Fitness & Health', icon: 'cycling' },
  Custom: { color: '#64748b', label: 'Saved Place', icon: 'mapPin' },
};

const MAPBOX_TOKEN = process.env.REACT_APP_MAPBOX_API_KEY || process.env.REACT_APP_MAPBOX_TOKEN || '';
const DEFAULT_COORDS = { lat: 23.2599, lng: 77.4126 };

const SavedPlaces = ({ user }) => {
  const [places, setPlaces] = useState([]);
  const [userTrips, setUserTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('All');
  const [showAddModal, setShowAddModal] = useState(false);
  const [newPlace, setNewPlace] = useState({ name: '', category: 'Home', address: '', mode: 'cycling' });
  const [toastMsg, setToastMsg] = useState('');
  const navigate = useNavigate();
  const addButtonRef = useRef(null);
  const modalRef = useRef(null);

  useEffect(() => {
    if (!showAddModal) return undefined;
    const modal = modalRef.current;
    const getFocusable = () => (modal
      ? Array.from(modal.querySelectorAll('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])'))
          .filter(el => !el.disabled && el.offsetParent !== null)
      : []);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowAddModal(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const items = getFocusable();
      if (!items.length) return;
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.setTimeout(() => addButtonRef.current?.focus(), 0);
    };
  }, [showAddModal]);

  // Load places and trip history from backend. The server list is the shared
  // source of truth; device-only fallback entries (local_*) stay visible until
  // they can be deleted or synced, while server entries are cached for offline.
  const fetchPlaces = useCallback(async () => {
    const readLocal = () => {
      try {
        const parsed = JSON.parse(localStorage.getItem('gr_saved_places') || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch { return []; }
    };
    const mergePlaces = (serverPlaces, localPlaces) => {
      const merged = [];
      const seen = new Set();
      [...(serverPlaces || []), ...(localPlaces || [])].forEach((p) => {
        if (!p) return;
        const key = String(p._id || p.id || '') ||
          `${String(p.name || '').trim().toLowerCase()}|${Number(p.coordinates?.lat ?? p.lat).toFixed(5)}|${Number(p.coordinates?.lng ?? p.lng).toFixed(5)}`;
        if (seen.has(key)) return;
        seen.add(key);
        merged.push(p);
      });
      return merged;
    };
    try {
      const [placesRes, historyRes] = await Promise.allSettled([
        axios.get('/api/saved-places'),
        axios.get('/api/history')
      ]);
      if (placesRes.status === 'fulfilled' && Array.isArray(placesRes.value.data)) {
        const localOnly = readLocal().filter((p) => String(p.id || p._id || '').startsWith('local_'));
        const merged = mergePlaces(placesRes.value.data, localOnly);
        setPlaces(merged);
        try { localStorage.setItem('gr_saved_places', JSON.stringify(merged)); } catch { /* ignore */ }
      } else {
        setPlaces(readLocal());
      }
      if (historyRes.status === 'fulfilled' && Array.isArray(historyRes.value.data)) {
        setUserTrips(historyRes.value.data);
      }
    } catch {
      setPlaces(readLocal());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPlaces();
  }, [fetchPlaces]);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3000);
  };

  // Launch route navigation to saved place
  const handleNavigateToPlace = (place) => {
    const dest = {
      coordinates: [
        place.coordinates?.lng ?? place.lng,
        place.coordinates?.lat ?? place.lat
      ],
      name: place.name || place.address || 'Saved Destination'
    };
    try {
      sessionStorage.setItem('gr_quick_destination', JSON.stringify(dest));
    } catch {}
    navigate('/');
  };

  // Delete saved place. Server-backed places only disappear from the list and
  // cache after the API confirms deletion (or reports it is already gone).
  const handleDeletePlace = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const localOnly = !id || String(id).startsWith('local_');
    if (!localOnly) {
      try {
        await axios.delete(`/api/saved-places/${id}`);
      } catch (err) {
        if (err?.response?.status !== 404) {
          showToast('Could not remove the saved place. Please try again.');
          return;
        }
      }
    }

    const updated = places.filter(p => (p._id || p.id) !== id);
    setPlaces(updated);
    try { localStorage.setItem('gr_saved_places', JSON.stringify(updated)); } catch { /* ignore */ }
    showToast('Place removed from saved destinations');
  };

  // Create new place
  const handleCreatePlace = async (e) => {
    e.preventDefault();
    if (!newPlace.name.trim()) return;

    let coords = { ...DEFAULT_COORDS };
    if (newPlace.address.trim()) {
      try {
        const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(newPlace.address)}.json?access_token=${MAPBOX_TOKEN}&limit=1`;
        const geoRes = await axios.get(url, { withCredentials: false });
        if (geoRes.data.features?.[0]?.center) {
          const [lng, lat] = geoRes.data.features[0].center;
          coords = { lat, lng };
        }
      } catch {}
    }

    const payload = {
      name: newPlace.name.trim(),
      category: newPlace.category,
      address: newPlace.address.trim() || `${coords.lat.toFixed(4)}°, ${coords.lng.toFixed(4)}°`,
      coordinates: coords,
      preferredMode: ['cycling', 'walking'].includes(newPlace.mode) ? newPlace.mode : 'cycling'
    };

    let savedLocallyOnly = false;
    try {
      const res = await axios.post('/api/saved-places', payload);
      if (res.data?.place) {
        setPlaces(prev => [res.data.place, ...prev]);
      } else {
        const localObj = { ...payload, id: 'local_' + Date.now(), savedAt: new Date().toISOString() };
        setPlaces(prev => [localObj, ...prev]);
        savedLocallyOnly = true;
      }
    } catch {
      const localObj = { ...payload, id: 'local_' + Date.now(), savedAt: new Date().toISOString() };
      const updated = [localObj, ...places];
      setPlaces(updated);
      try { localStorage.setItem('gr_saved_places', JSON.stringify(updated)); } catch { /* ignore */ }
      savedLocallyOnly = true;
    }

    setShowAddModal(false);
    setNewPlace({ name: '', category: 'Home', address: '', mode: 'cycling' });
    showToast(savedLocallyOnly ? 'Saved on this device only.' : 'Destination added to Saved Places!');
  };

  // Filter and search
  const filteredPlaces = useMemo(() => {
    return places.filter(p => {
      const matchesSearch =
        (p.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p.address || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p.category || '').toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchesCategory = selectedFilter === 'All' || (p.category || 'Custom') === selectedFilter;
      return matchesSearch && matchesCategory;
    });
  }, [places, searchQuery, selectedFilter]);

  // Impact Calculations from actual places and trips data
  const stats = useMemo(() => {
    const totalPlaces = places.length;
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    // Places added this month
    const placesThisMonth = places.filter(p => {
      const d = p.savedAt ? new Date(p.savedAt) : (p.createdAt ? new Date(p.createdAt) : null);
      return d && d >= startOfMonth;
    }).length;

    // Real CO2 saved from user journeys
    const totalCO2 = userTrips.reduce((sum, t) => sum + (parseFloat(t.co2Saved) || 0), 0);
    let thisMonthCO2 = 0;
    let lastMonthCO2 = 0;

    userTrips.forEach(t => {
      const d = t.date ? new Date(t.date) : (t.createdAt ? new Date(t.createdAt) : null);
      const co2 = parseFloat(t.co2Saved) || 0;
      if (d && !isNaN(d.getTime())) {
        if (d >= startOfMonth && d <= now) {
          thisMonthCO2 += co2;
        } else if (d >= startOfLastMonth && d <= endOfLastMonth) {
          lastMonthCO2 += co2;
        }
      }
    });

    let co2Badge = '0 kg this month';
    let co2BadgeClass = 'muted';

    if (lastMonthCO2 > 0) {
      const diff = Math.round(((thisMonthCO2 - lastMonthCO2) / lastMonthCO2) * 100);
      if (diff > 0) {
        co2Badge = `+${diff}% this month`;
        co2BadgeClass = 'green';
      } else if (diff < 0) {
        co2Badge = `${diff}% this month`;
        co2BadgeClass = 'muted';
      } else {
        co2Badge = '0% change this month';
        co2BadgeClass = 'muted';
      }
    } else if (thisMonthCO2 > 0) {
      co2Badge = `+${thisMonthCO2.toFixed(1)} kg this month`;
      co2BadgeClass = 'green';
    }

    // Determine primary mode across saved places
    const modeCounts = {};
    places.forEach(p => {
      const m = (p.preferredMode || p.mode || 'cycling').toLowerCase();
      modeCounts[m] = (modeCounts[m] || 0) + 1;
    });

    let primaryMode = 'None';
    let primaryPct = 0;

    if (totalPlaces > 0) {
      const topMode = Object.keys(modeCounts).sort((a, b) => modeCounts[b] - modeCounts[a])[0];
      if (topMode) {
        primaryMode = topMode.charAt(0).toUpperCase() + topMode.slice(1);
        primaryPct = Math.round((modeCounts[topMode] / totalPlaces) * 100);
      }
    }

    return {
      totalPlaces,
      placesThisMonth,
      totalCO2: totalCO2.toFixed(1),
      co2Badge,
      co2BadgeClass,
      primaryMode,
      primaryPct,
    };
  }, [places, userTrips]);

  return (
    <div className="saved-places-page">
      <div className="sp-shell">
        <header className="sp-head">
          <div className="sp-head-copy">
            <h1>Places worth returning to</h1>
            <p className="sp-sub">
              The addresses you use often, kept ready for the next route home,
              to work, or somewhere in between.
            </p>
          </div>

          <div className="sp-tools">
            <div className="sp-search-wrap">
              <span className="sp-search-icon"><Icon name="search" size={15} /></span>
              <input
                type="text"
                placeholder="Search saved places"
                aria-label="Search saved places"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="sp-search-input"
              />
            </div>
            <button type="button" className="sp-add-btn" ref={addButtonRef} onClick={() => setShowAddModal(true)}>
              <Icon name="plus" size={15} />
              <span>Add place</span>
            </button>
          </div>
        </header>

        <section className="sp-summary" aria-label="Saved places totals">
          <div className="sp-summary-item">
            <span className="sp-summary-label">Saved places</span>
            <span className="sp-summary-value">{stats.totalPlaces}</span>
            <span className="sp-summary-note">
              {stats.placesThisMonth > 0
                ? `${stats.placesThisMonth} added this month`
                : 'Your shortlist of regulars'}
            </span>
          </div>
          <div className="sp-summary-item">
            <span className="sp-summary-label">CO₂ saved</span>
            <span className="sp-summary-value">
              {stats.totalCO2}<span className="sp-summary-unit">kg</span>
            </span>
            <span className="sp-summary-note">{stats.co2Badge}</span>
          </div>
          <div className="sp-summary-item">
            <span className="sp-summary-label">Usual mode</span>
            <span className="sp-summary-value sp-summary-value-text">
              {stats.primaryMode}
            </span>
            <span className="sp-summary-note">
              {stats.totalPlaces > 0 ? `${stats.primaryPct}% of saved places` : 'Nothing saved yet'}
            </span>
          </div>
        </section>

        <section className="sp-list-section">
          <div className="sp-list-header">
            <h2 className="sp-section-title">
              {filteredPlaces.length} {filteredPlaces.length === 1 ? 'place' : 'places'}
              {selectedFilter !== 'All' || searchQuery.trim() ? ' in this view' : ''}
            </h2>

            <div className="sp-filter-chips" role="group" aria-label="Filter saved places by category">
              {['All', 'Home', 'Work', 'Studio', 'Park'].map(cat => (
                <button
                  key={cat}
                  className={`sp-filter-chip ${selectedFilter === cat ? 'active' : ''}`}
                  onClick={() => setSelectedFilter(cat)}
                  aria-pressed={selectedFilter === cat}
                >
                  {cat === 'All' ? 'All' : CATEGORY_META[cat]?.label || cat}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="sp-skeleton" aria-busy="true" aria-label="Loading saved places">
              {[1, 2, 3].map(i => (
                <div key={i} className="sp-skeleton-row">
                  <span className="sp-skeleton-thumb" />
                  <span className="sp-skeleton-copy">
                    <span className="sp-skeleton-line short" />
                    <span className="sp-skeleton-line" />
                    <span className="sp-skeleton-line medium" />
                  </span>
                </div>
              ))}
            </div>
          ) : filteredPlaces.length === 0 ? (
            <div className="sp-empty-state">
              <div>
                <h3>{places.length === 0 ? 'No saved places yet' : 'Nothing in this view'}</h3>
                <p>
                  {places.length === 0
                    ? 'Save a home, a workplace, or a favourite café and plan a route to it in one click.'
                    : 'Try another category, or clear the search to see everything you have saved.'}
                </p>
              </div>
              <div className="sp-empty-actions">
                {places.length > 0 && (
                  <button
                    className="sp-empty-secondary"
                    onClick={() => { setSearchQuery(''); setSelectedFilter('All'); }}
                  >
                    Clear filters
                  </button>
                )}
                <button type="button" className="sp-empty-btn" onClick={() => setShowAddModal(true)}>
                  Save a place
                </button>
              </div>
            </div>
          ) : (
            <div className="sp-place-list">
              {filteredPlaces.map((place, idx) => {
                const lat = place.coordinates?.lat ?? place.lat ?? DEFAULT_COORDS.lat;
                const lng = place.coordinates?.lng ?? place.lng ?? DEFAULT_COORDS.lng;
                const cat = place.category || 'Custom';
                const catMeta = CATEGORY_META[cat] || CATEGORY_META.Custom;
                const mode = place.preferredMode || 'cycling';
                const placeId = place._id || place.id || `p_${idx}`;
                const modeIcon = mode === 'walking' ? 'walking'
                  : mode === 'transit' ? 'transit'
                  : mode === 'driving' ? 'driving'
                  : 'cycling';

                const mapThumbUrl = `https://api.mapbox.com/styles/v1/mapbox/outdoors-v12/static/pin-s+2f5c41(${lng},${lat})/${lng},${lat},13,0/220x180@2x?access_token=${MAPBOX_TOKEN}`;

                return (
                  <article
                    key={placeId}
                    className="sp-place"
                  >
                    <div className="sp-thumb">
                      <img
                        src={mapThumbUrl}
                        alt={`Map of ${place.name}`}
                        loading="lazy"
                        onError={e => { e.target.style.display = 'none'; }}
                      />
                      <span className="sp-thumb-mode" title={`${mode} preferred`}>
                        <Icon name={modeIcon} size={12} />
                      </span>
                    </div>

                    <div className="sp-place-copy">
                      <div className="sp-place-kicker">
                        <span>{catMeta.label}</span>
                        <span className="sp-place-date">
                          {place.savedAt
                            ? new Date(place.savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                            : 'Saved'}
                        </span>
                      </div>

                      <h3 className="sp-place-title">{place.name}</h3>

                      <p className="sp-place-address">
                        {place.address || `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`}
                      </p>

                      <p className="sp-place-mode">
                        <Icon name={modeIcon} size={13} />
                        {mode.charAt(0).toUpperCase() + mode.slice(1)} preferred
                      </p>
                    </div>

                    <div className="sp-place-actions">
                      <button
                        type="button"
                        className="sp-navigate-btn"
                        onClick={() => handleNavigateToPlace(place)}
                        aria-label={`Plan a route to ${place.name}`}
                      >
                        Plan route
                        <Icon name="arrowRight" size={13} />
                      </button>
                      <button
                        type="button"
                        className="sp-delete-btn"
                        onClick={(e) => handleDeletePlace(placeId, e)}
                        title="Remove saved place"
                        aria-label={`Remove ${place.name}`}
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ── Add Place Modal ── */}
      {showAddModal && (
        <div className="sp-modal-backdrop" onClick={() => setShowAddModal(false)}>
          <div
            className="sp-modal-window"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sp-modal-title"
            ref={modalRef}
            onClick={e => e.stopPropagation()}
          >
            <div className="sp-modal-header">
              <h3 id="sp-modal-title">Save a destination</h3>
              <button type="button" className="sp-modal-close" onClick={() => setShowAddModal(false)} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>
            <form onSubmit={handleCreatePlace} className="sp-modal-form">
              <div className="sp-form-group">
                <label htmlFor="sp-place-name">Place name</label>
                <input
                  id="sp-place-name"
                  name="placeName"
                  type="text"
                  placeholder="e.g. DB City, Upper Lake, Bhopal Junction"
                  value={newPlace.name}
                  onChange={e => setNewPlace(p => ({ ...p, name: e.target.value }))}
                  required
                  autoFocus
                />
              </div>

              <div className="sp-form-row">
                <div className="sp-form-group">
                  <label htmlFor="sp-place-category">Category</label>
                  <select
                    id="sp-place-category"
                    name="category"
                    value={newPlace.category}
                    onChange={e => setNewPlace(p => ({ ...p, category: e.target.value }))}
                  >
                    <option value="Home">Home Base</option>
                    <option value="Work">Workplace</option>
                    <option value="Studio">Studio & Office</option>
                    <option value="Park">Park & Nature</option>
                    <option value="Gym">Gym & Fitness</option>
                    <option value="Custom">Custom Destination</option>
                  </select>
                </div>
                <div className="sp-form-group">
                  <label htmlFor="sp-place-mode">Preferred mode</label>
                  <select
                    id="sp-place-mode"
                    name="mode"
                    value={newPlace.mode}
                    onChange={e => setNewPlace(p => ({ ...p, mode: e.target.value }))}
                  >
                    <option value="cycling">Cycling (Eco)</option>
                    <option value="walking">Walking (Zero Footprint)</option>
                  </select>
                </div>
              </div>

              <div className="sp-form-group">
                <label htmlFor="sp-place-address">Address or landmark search</label>
                <input
                  id="sp-place-address"
                  name="address"
                  type="text"
                  placeholder="e.g. Arera Hills, Bhopal or 10 MP Nagar"
                  value={newPlace.address}
                  onChange={e => setNewPlace(p => ({ ...p, address: e.target.value }))}
                />
              </div>

              <div className="sp-modal-actions">
                <button type="button" className="sp-modal-cancel" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="sp-modal-submit" disabled={!newPlace.name.trim()}>
                  Save destination
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast */}
      {toastMsg && <div className="sp-toast">{toastMsg}</div>}
    </div>
  );
};

export default SavedPlaces;
