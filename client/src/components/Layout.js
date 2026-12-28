import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import './Layout.css';

/* ── Minimalist SVG icons matching the reference designs ── */
const Icon = ({ name, size = 20 }) => {
  const icons = {
    // Route icon (winding road / path)
    route: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="6" cy="19" r="3" />
        <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
        <circle cx="18" cy="5" r="3" />
      </svg>
    ),
    // Leaderboard icon (podium / bar chart)
    leaderboard: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 20V10" />
        <path d="M12 20V4" />
        <path d="M6 20v-6" />
        <path d="M3 20h18" />
      </svg>
    ),
    // Capture Territory icon (folded map)
    territory: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
        <line x1="9" y1="3" x2="9" y2="18" />
        <line x1="15" y1="6" x2="15" y2="21" />
      </svg>
    ),
    // History icon (counter-clockwise clock / journey trail)
    history: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    ),
    // Saved Places icon
    saved: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
      </svg>
    ),
    // Preferences icon (tuning sliders)
    preferences: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
        <line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
        <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
        <line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" />
      </svg>
    ),
    // Plus icon
    plus: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    ),
    // Logout icon
    logout: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <polyline points="16 17 21 12 16 7" />
        <line x1="21" y1="12" x2="9" y2="12" />
      </svg>
    ),
    // Sun icon
    sun: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="5" />
        <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
        <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
      </svg>
    ),
    // Moon icon
    moon: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    ),
    // Leaf Monogram
    leaf: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
        <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
      </svg>
    ),
    // Roam (journey route over mountain)
    terra: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 19 9 8.5l3.5 6 2.5-4 5.5 8.5" />
        <circle cx="9" cy="8.5" r="1.4" />
        <circle cx="20" cy="14.5" r="1.4" />
        <path d="M2.5 19.5h19" opacity=".5" />
      </svg>
    ),
    // Panel collapse / expand
    chevronLeft: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="15 18 9 12 15 6" />
      </svg>
    ),
    chevronRight: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    ),
    arrowUpRight: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <line x1="7" y1="17" x2="17" y2="7" />
        <polyline points="7 7 17 7 17 17" />
      </svg>
    ),
  };
  return icons[name] || null;
};

const NAV_ITEMS = [
  { path: '/', icon: 'route', label: 'Routes' },
  { path: '/territory', icon: 'territory', label: 'Territory' },
  { path: '/roam', icon: 'terra', label: 'Roam' },
  { path: '/leaderboard', icon: 'leaderboard', label: 'Leaderboard' },
  { path: '/history', icon: 'history', label: 'Trip history' },
  { path: '/saved', icon: 'saved', label: 'Saved places' },
  { path: '/preferences', icon: 'preferences', label: 'Preferences' },
];

const EMPTY_STATS = {
  week: { co2Saved: 0, trips: 0, distance: 0 },
  allTime: { co2Saved: 0, trips: 0, distance: 0 },
};

function carbonTier(kg) {
  if (kg >= 100) return 'Forest steward';
  if (kg >= 40) return 'Grove keeper';
  if (kg >= 12) return 'Sapling';
  return 'Seedling';
}

const Layout = ({ children, user, onLogout, theme, onThemeChange }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [stats, setStats] = useState(EMPTY_STATS);
  const location = useLocation();
  const navigate = useNavigate();

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const isActive = useCallback((path) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  }, [location.pathname]);

  // Initials for the avatar fallback - robust against empty/whitespace strings.
  const initials = (user?.displayName || 'User')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'U';

  // Close the mobile drawer on Escape key (a11y - backdrop alone isn't enough).
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  /* ── Live impact data ──
     The sidebar is part of the chrome on every page, so it should never show
     stale numbers after a trip, profile edit, or theme change. We refresh on
     route changes, window focus, a 45s heartbeat, and the app's explicit
     `gr:stats-updated` event fired after a completed journey. */
  const refreshStats = useCallback(async () => {
    try {
      const [statsRes, profileRes] = await Promise.allSettled([
        axios.get('/api/stats'),
        axios.get('/api/profile'),
      ]);
      if (statsRes.status === 'fulfilled' && statsRes.value?.data) {
        const data = statsRes.value.data;
        setStats({
          week: { ...EMPTY_STATS.week, ...(data.week || {}) },
          allTime: { ...EMPTY_STATS.allTime, ...(data.allTime || {}) },
        });
      }
      if (profileRes.status === 'fulfilled' && profileRes.value?.data?.displayName) {
        // App owns the user object; no-op here beyond keeping the request warm.
      }
    } catch { /* keep the last good snapshot */ }
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    refreshStats();
    const timer = window.setInterval(refreshStats, 45000);
    const onFocus = () => refreshStats();
    const onStats = () => refreshStats();
    window.addEventListener('focus', onFocus);
    window.addEventListener('gr:stats-updated', onStats);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('gr:stats-updated', onStats);
    };
  }, [user, location.pathname, refreshStats]);

  const tier = useMemo(() => carbonTier(Number(stats.allTime.co2Saved) || 0), [stats.allTime.co2Saved]);
  const weeklyCo2 = Number(stats.week.co2Saved) || 0;
  const weeklyTrips = Number(stats.week.trips) || 0;
  const weeklyKm = Number(stats.week.distance) || 0;

  return (
    <div className={`app-layout ${theme}`}>
      {/* Skip-to-content link - first focusable element for keyboard users */}
      <a href="#main-content" className="gr-skip-link">Skip to content</a>

      {/* ── Sidebar (slim rail, expands on hover/focus) ── */}
      <aside
        id="app-sidebar"
        className={`sidebar ${mobileOpen ? 'sidebar-mobile-open' : ''}`}
      >
        <div className="sidebar-inner">
          {/* Top Brand Header */}
          <div className="sidebar-top">
            <Link to="/" className="brand-link" title="GreenRoute">
              <div className="brand-emblem">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" fill="currentColor" fillOpacity="0.14" />
                  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" strokeWidth="2.2" />
                </svg>
              </div>
              <div className="brand-text sidebar-expand-only">
                <div className="brand-name">GreenRoute</div>
                <div className="brand-tag">Carbon-smart routing</div>
              </div>
            </Link>
          </div>

          {/* Quick Action Button (+ New Trip) */}
          <div className="sidebar-action-wrap">
            <button
              className="new-trip-btn"
              onClick={() => navigate('/')}
              title="Plan a new trip"
            >
              <span className="new-trip-icon"><Icon name="plus" size={17} /></span>
              <span className="new-trip-text sidebar-expand-only">Plan a trip</span>
            </button>
          </div>

          {/* Primary Navigation Menu */}
          <nav className="sidebar-nav" aria-label="Primary">
            <div className="sidebar-section-label sidebar-expand-only">Workspace</div>
            <div className="nav-list">
              {NAV_ITEMS.map((item) => {
                const active = isActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`nav-link ${active ? 'active' : ''}`}
                    title={item.label}
                    aria-current={active ? 'page' : undefined}
                  >
                    <div className="nav-icon-wrap">
                      <Icon name={item.icon} size={20} />
                    </div>
                    <span className="nav-label sidebar-expand-only">{item.label}</span>
                    {active && <span className="nav-active-mark" aria-hidden="true" />}
                  </Link>
                );
              })}
            </div>
          </nav>

          {/* Weekly impact - the reason the product exists. Hidden in the rail. */}
          <section className="sidebar-impact sidebar-expand-only" aria-label="Your impact this week">
            <div className="impact-head">
              <span className="impact-eyebrow">This week</span>
              <span className="impact-live"><span className="impact-live-dot" />Live</span>
            </div>
            <div className="impact-figure">
              <span className="impact-value">{weeklyCo2.toFixed(1)}</span>
              <span className="impact-unit">kg CO₂ avoided</span>
            </div>
            <div className="impact-meta">
              <span>{weeklyTrips} {weeklyTrips === 1 ? 'journey' : 'journeys'}</span>
              <span className="impact-sep" aria-hidden="true">·</span>
              <span>{weeklyKm.toFixed(1)} km</span>
            </div>
            <div className="impact-foot">
              <span className="impact-tier">{tier}</span>
              <Link to="/leaderboard" className="impact-link">
                Standings <Icon name="arrowUpRight" size={13} />
              </Link>
            </div>
          </section>

          {/* Bottom Controls / Footer */}
          <div className="sidebar-bottom">
            <div className="sidebar-section-label sidebar-expand-only">Account</div>

            {/* Theme Toggle */}
            <button
              className="bottom-link theme-toggle-btn"
              onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={theme === 'dark'}
            >
              <div className="bottom-icon-wrap">
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={19} />
              </div>
              <span className="bottom-label sidebar-expand-only">
                {theme === 'dark' ? 'Light mode' : 'Dark mode'}
              </span>
              <span className={`theme-state sidebar-expand-only ${theme === 'dark' ? 'on' : ''}`} aria-hidden="true">
                {theme === 'dark' ? 'On' : 'Off'}
              </span>
            </button>

            {/* Logout */}
            <button
              className="bottom-link logout-btn"
              onClick={onLogout}
              title="Sign out"
            >
              <div className="bottom-icon-wrap">
                <Icon name="logout" size={19} />
              </div>
              <span className="bottom-label sidebar-expand-only">Sign out</span>
            </button>

            {/* User Profile Pill at Bottom */}
            <div className="sidebar-user-pill">
              <Link to="/settings" className="user-pill-link" title={user?.displayName || 'Profile'}>
                <div className="user-avatar-wrap">
                  {user?.image ? (
                    <img src={user.image} alt={user.displayName || 'User'} className="user-img" />
                  ) : (
                    <div className="avatar-fallback">{initials}</div>
                  )}
                </div>
                <div className="user-info-text sidebar-expand-only">
                  <div className="user-display-name">{user?.displayName || 'Explorer'}</div>
                  <div className="user-role-label">{user?.email || 'GreenRoute member'}</div>
                </div>
                <span className="user-chevron sidebar-expand-only" aria-hidden="true">
                  <Icon name="chevronRight" size={15} />
                </span>
              </Link>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Backdrop Overlay - keyboard-accessible via role + tabIndex + Enter/Space */}
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMobileOpen(false); } }}
          role="button"
          aria-label="Close navigation menu"
          tabIndex={0}
        />
      )}

      {/* Main Content Area */}
      <main className="main-content-viewport" id="main-content">
        {/* ── Mobile Top Header ── */}
        <header className="mobile-header">
          <button
            className="mobile-menu-toggle"
            onClick={() => setMobileOpen(v => !v)}
            aria-label="Toggle navigation menu"
          >
            <span className="ham-bar" />
            <span className="ham-bar" />
            <span className="ham-bar" />
          </button>

          <div className="mobile-brand">
            <div className="mobile-brand-emblem">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" fill="currentColor" fillOpacity="0.14" />
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" strokeWidth="2.2" />
              </svg>
            </div>
            <span className="mobile-brand-title">GreenRoute</span>
          </div>

          <Link to="/settings" className="mobile-user-avatar">
            {user?.image ? (
              <img src={user.image} alt={user.displayName} />
            ) : (
              <div className="avatar-fallback-mini">{initials}</div>
            )}
          </Link>
        </header>

        {children}
      </main>
    </div>
  );
};

export default Layout;
