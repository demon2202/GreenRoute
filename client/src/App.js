import React, { useState, useCallback, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import axios from 'axios';
import ErrorBoundary from './components/ErrorBoundary';
import { UIProvider } from './components/UIProvider';
import './components/ui.css';
import Login from './components/Login';
import Layout from './components/Layout';
import StartupLoader from './components/StartupLoader';
import { clearAllCache } from './utils/cache';
import { seedMapStyleFromUser } from './mapTheme';
import './index.css';

/* ── Route-level code splitting ──
   Each page is loaded on-demand via React.lazy. The initial bundle
   no longer includes mapbox-gl + every page component - routes load
   their chunks only when navigated to. */
const RoutePlanner = lazy(() => import('./pages/RoutePlanner'));
const Terra = lazy(() => import('./pages/Terra'));
const TripHistory = lazy(() => import('./pages/TripHistory'));
const Preferences = lazy(() => import('./pages/Preferences'));
const Settings = lazy(() => import('./pages/Settings'));
const SavedPlaces = lazy(() => import('./pages/SavedPlaces'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const Territories = lazy(() => import('./pages/Territories'));

const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
// On production (Vercel) we deliberately do NOT set an absolute baseURL pointing
// at Render. All axios calls then stay same-origin (green-route-seven.vercel.app)
// and Vercel proxies /api, /health and /socket.io to the Render backend. This
// avoids ad-blockers / privacy extensions blocking direct onrender.com requests.
const configuredBase = process.env.REACT_APP_API_URL ? String(process.env.REACT_APP_API_URL).replace(/\/+$/, '') : '';
axios.defaults.baseURL = isLocal ? 'http://localhost:5000' : (configuredBase || undefined);
axios.defaults.withCredentials = true;
axios.defaults.timeout = 25000;

/* Attach Authorization only to GreenRoute API requests, never third-party hosts. */
const isOwnApiRequest = (config) => {
  try {
    const base = new URL(config.baseURL || axios.defaults.baseURL || '/', window.location.origin);
    const target = new URL(config.url || '', base);
    return target.origin === base.origin && (target.pathname === '/api' || target.pathname.startsWith('/api/'));
  } catch { return false; }
};
axios.interceptors.request.use((config) => {
  try {
    const token = localStorage.getItem('gr_token');
    if (token && isOwnApiRequest(config)) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch { /* ignore storage errors */ }
  return config;
}, (error) => Promise.reject(error));

/* ── 401 response interceptor ──
   When the session or API token expires the backend returns 401. Without
   this interceptor, requests silently fail and the user sees empty/loading
   screens forever. Clear the token + cache and redirect to /login so they
   can re-authenticate. The flag `_sessionExpiredHandled` prevents infinite
   loops when /api/auth endpoints themselves return 401. */
let _sessionExpiredHandled = false;
axios.interceptors.response.use(
  (resp) => resp,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || '';
    if (status === 401 && !_sessionExpiredHandled && !/\/api\/auth\//.test(url)) {
      _sessionExpiredHandled = true;
      try { localStorage.removeItem('gr_token'); } catch {}
      clearAllCache();
      // Brief delay so any in-flight renders settle before we redirect
      setTimeout(() => {
        _sessionExpiredHandled = false;
        if (window.location.pathname !== '/login') {
          window.location.href = '/login?expired=1';
        }
      }, 100);
    }
    return Promise.reject(error);
  }
);

function App() {
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState(null);
  // 'auto' = follow OS preference; 'light'/'dark' = explicit override
  const [theme, setTheme] = useState(() => {
    try {
      const stored = localStorage.getItem('gr_theme');
      return stored || 'light';
    } catch { return 'light'; }
  });
  const [systemTheme, setSystemTheme] = useState(() => {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch { return 'light'; }
  });

  // Resolve 'auto' theme → 'light' or 'dark' based on OS preference
  const resolvedTheme = theme === 'auto' ? systemTheme : theme;

  // Listen for OS theme changes while in 'auto' mode
  React.useEffect(() => {
    if (theme !== 'auto') return;
    let mq;
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (event) => setSystemTheme(event.matches ? 'dark' : 'light');
      setSystemTheme(mq.matches ? 'dark' : 'light');
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    } catch { /* noop */ }
  }, [theme]);

  const handleInitComplete = useCallback((userData) => {
    if (userData) {
      setUser(userData);
      if (userData.token) {
        try { localStorage.setItem('gr_token', userData.token); } catch {}
      }
      if (userData.theme) {
        setTheme(userData.theme);
        try { localStorage.setItem('gr_theme', userData.theme); } catch {}
      }
      seedMapStyleFromUser(userData);
    }
    setInitialized(true);
  }, []);

  const handleLogin = useCallback((userData) => {
    setUser(userData);
    if (userData?.token) {
      try { localStorage.setItem('gr_token', userData.token); } catch {}
    }
    if (userData?.theme) {
      setTheme(userData.theme);
      try { localStorage.setItem('gr_theme', userData.theme); } catch {}
    }
    seedMapStyleFromUser(userData);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await axios.post('/api/auth/logout');
    } catch { /* ignore */ }
    try {
      localStorage.removeItem('gr_token');
      localStorage.removeItem('gr_theme');
    } catch {}
    clearAllCache();
    setUser(null);
    setTheme('light');
  }, []);

  const updateTheme = useCallback(async (newTheme) => {
    // Optimistic local update so the UI flips instantly
    setTheme(newTheme);
    try { localStorage.setItem('gr_theme', newTheme); } catch {}
    try {
      await axios.post('/api/theme', { theme: newTheme });
    } catch (err) {
      // Don't revert - user preference should still apply locally
      // eslint-disable-next-line no-console
      console.error('Theme sync error:', err);
    }
  }, []);

  if (!initialized) {
    return <StartupLoader onComplete={handleInitComplete} />;
  }

  return (
    <ErrorBoundary>
      <UIProvider>
        <div className={resolvedTheme}>
          <Router>
            <Suspense fallback={<RouteLoader />}>
              <Routes>
                <Route
                  path="/login"
                  element={user ? <Navigate to="/" replace /> : <Login onLogin={handleLogin} />}
                />
                <Route
                  path="/*"
                  element={
                    user ? (
                      <Layout
                        user={user}
                        onLogout={handleLogout}
                        theme={resolvedTheme}
                        onThemeChange={updateTheme}
                        themeMode={theme}
                      >
                        <Suspense fallback={<RouteLoader />}>
                          <Routes>
                            <Route path="/" element={<RoutePlanner user={user} />} />
                            <Route path="/roam" element={<Terra user={user} />} />
                            <Route path="/terra" element={<Navigate to="/roam" replace />} />
                            <Route path="/leaderboard" element={<Leaderboard user={user} />} />
                            <Route path="/territory" element={<Territories user={user} theme={resolvedTheme} />} />
                            <Route path="/history" element={<TripHistory user={user} />} />
                            <Route path="/preferences" element={<Preferences user={user} />} />
                            <Route path="/saved" element={<SavedPlaces user={user} />} />
                            <Route path="/settings" element={<Settings user={user} theme={resolvedTheme} themeMode={theme} onThemeChange={updateTheme} onUserUpdate={setUser} />} />
                            <Route path="*" element={<Navigate to="/" replace />} />
                          </Routes>
                        </Suspense>
                      </Layout>
                    ) : (
                      <Navigate to="/login" replace />
                    )
                  }
                />
              </Routes>
            </Suspense>
          </Router>
        </div>
      </UIProvider>
    </ErrorBoundary>
  );
}

/* Tiny inline loader shown while a lazy route chunk is loading.
   Matches the app's green aesthetic. */
function RouteLoader() {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      minHeight: '60vh', flexDirection: 'column', gap: 14,
      fontFamily: "'Outfit', system-ui, sans-serif",
    }}>
      <div style={{
        width: 34, height: 34, borderRadius: '50%',
        border: '3px solid var(--border-color, #EAE4DA)',
        borderTopColor: 'var(--green-500, #4A7C59)',
        animation: 'gr-route-spin 0.8s linear infinite',
      }} />
      <style>{`@keyframes gr-route-spin { to { transform: rotate(360deg); } }`}</style>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary, #5F7163)' }}>
        Loading…
      </div>
    </div>
  );
}

export default App;
