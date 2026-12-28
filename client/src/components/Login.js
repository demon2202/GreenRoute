import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';

/* ─────────────────────────────────────────────────────────────
   GreenRoute sign-in
   An editorial split: a real cycling route drawn on a dark
   Mapbox plate, and a quiet paper form column. No card, no
   ornament - type, cartography and one forest accent.
   ───────────────────────────────────────────────────────────── */

const MAPBOX_TOKEN = process.env.REACT_APP_MAPBOX_API_KEY || '';

/* Real Bhopal places (coordinates resolved via the Mapbox geocoder): DB
   City Mall in Arera Hills and Bhopal Junction. The sign-in plate draws the
   actual cycling route between them, fetched live from the Directions API,
   so the distance and carbon figures are measured rather than invented. */
const LOGIN_ORIGIN = [77.4312, 23.2337];
const LOGIN_DESTINATION = [77.4123, 23.2672];

const MAP_STYLE = 'mapbox/dark-v11';
const MAP_IMAGE_BASE = MAPBOX_TOKEN
  ? `https://api.mapbox.com/styles/v1/${MAP_STYLE}/static/77.4126,23.2599,12.2/720x800@2x?access_token=${MAPBOX_TOKEN}&logo=false&attribution=false`
  : '';

// Mapbox Static Images path overlays take a polyline5 geometry.
function encodePolyline(coords) {
  let out = '';
  let prevLat = 0;
  let prevLng = 0;
  for (const [lng, lat] of coords) {
    const values = [Math.round(lat * 1e5), Math.round(lng * 1e5)];
    for (let i = 0; i < 2; i++) {
      const delta = values[i] - (i === 0 ? prevLat : prevLng);
      let shifted = delta < 0 ? ~(delta << 1) : delta << 1;
      while (shifted >= 0x20) {
        out += String.fromCharCode((0x20 | (shifted & 0x1f)) + 63);
        shifted >>= 5;
      }
      out += String.fromCharCode(shifted + 63);
    }
    prevLat = values[0];
    prevLng = values[1];
  }
  return out;
}

function loginMapImage(path) {
  if (!MAPBOX_TOKEN) return '';
  if (!path) return MAP_IMAGE_BASE;
  return `https://api.mapbox.com/styles/v1/${MAP_STYLE}/static/path-4+9fd5b2-0.95(${encodeURIComponent(
    path
  )})/auto/720x800@2x?access_token=${MAPBOX_TOKEN}&logo=false&attribution=false`;
}

const ArrowRight = ({ size = 17 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="4" y1="12" x2="20" y2="12" />
    <polyline points="13 5 20 12 13 19" />
  </svg>
);

const EyeIcon = ({ size = 17, off = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {off ? (
      <>
        <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
        <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
        <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
        <line x1="2" y1="2" x2="22" y2="22" />
      </>
    ) : (
      <>
        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )}
  </svg>
);

const AlertIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="8" x2="12" y2="12" />
    <line x1="12" y1="16" x2="12.01" y2="16" />
  </svg>
);

const LeafMark = ({ size = 23 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
    <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
  </svg>
);

const GoogleMark = ({ size = 17 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
  </svg>
);

const OAUTH_ERROR_MESSAGES = {
  google_password_account: 'An account with this email already exists. Please sign in with your password instead.',
  google_account_mismatch: 'This email is already linked to a different Google account. Please sign in with your password instead.',
  google_email_unverified: 'Google did not share a verified email address. Verify your email with Google and try again, or sign in with your password.',
  google_profile_invalid: 'Google sign-in could not read your account details. Please try again or sign in with your password.',
  auth_failed: 'Google sign-in could not be completed. Please try again or sign in with your password.',
};

const Login = ({ onLogin }) => {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ displayName: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [liveRoute, setLiveRoute] = useState(null);
  const [oauthError, setOauthError] = useState(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('error');
      return code ? (OAUTH_ERROR_MESSAGES[code] || OAUTH_ERROR_MESSAGES.auth_failed) : '';
    } catch {
      return '';
    }
  });
  const [sessionExpired, setSessionExpired] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('expired') === '1';
    } catch {
      return false;
    }
  });

  const isSignup = mode === 'signup';
  const mapStyle = useMemo(() => {
    const image = loginMapImage(liveRoute?.path);
    return image ? { backgroundImage: `url("${image}")` } : undefined;
  }, [liveRoute]);

  useEffect(() => {
    if (!MAPBOX_TOKEN) return undefined;
    let alive = true;
    const url = 'https://api.mapbox.com/directions/v5/mapbox/cycling/'
      + `${LOGIN_ORIGIN.join(',')};${LOGIN_DESTINATION.join(',')}`
      + `?geometries=geojson&overview=full&access_token=${MAPBOX_TOKEN}`;
    fetch(url)
      .then((res) => res.json())
      .then((data) => {
        const route = data?.routes?.[0];
        const coords = route?.geometry?.coordinates;
        if (!alive || !route || !Array.isArray(coords) || coords.length < 2) return;
        const km = route.distance / 1000;
        setLiveRoute({
          km,
          co2g: Math.round(km * 210),
          path: encodePolyline(coords),
        });
      })
      .catch(() => { /* plain map plate remains if directions are unavailable */ });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      if (!code) return;
      window.history.replaceState({}, document.title, window.location.pathname);
      setOauthBusy(true);
      axios.post('/api/auth/exchange', { code })
        .then((res) => {
          if (!res.data) return;
          if (res.data.token) {
            try { localStorage.setItem('gr_token', res.data.token); } catch { /* noop */ }
          }
          onLogin(res.data);
        })
        .catch((err) => {
          console.error('Error exchanging OAuth code:', err);
          setErrors({ general: 'Google sign-in could not be verified. Please try again.' });
        })
        .finally(() => setOauthBusy(false));
    } catch (err) {
      console.warn('OAuth param error:', err);
    }
  }, [onLogin]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => {
      if (!prev[name] && !prev.general) return prev;
      const next = { ...prev };
      if (next[name]) delete next[name];
      if (next.general) delete next.general;
      return next;
    });
  };

  const validate = () => {
    const next = {};
    if (isSignup && !form.displayName.trim()) next.displayName = 'Enter your name.';
    if (!form.email.trim()) next.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) next.email = 'That email address does not look right.';
    if (!form.password) next.password = 'Enter your password.';
    else if (isSignup && form.password.length < 8) next.password = 'Use at least 8 characters.';
    return next;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSessionExpired(false);
    setOauthError('');
    const found = validate();
    if (Object.keys(found).length) { setErrors(found); return; }
    setLoading(true);
    setErrors({});
    try {
      const endpoint = isSignup ? '/api/auth/register' : '/api/auth/login';
      const payload = isSignup
        ? { displayName: form.displayName.trim(), email: form.email.trim(), password: form.password }
        : { email: form.email.trim(), password: form.password };
      const { data } = await axios.post(endpoint, payload);
      if (!data) return;
      if (data.token) {
        try { localStorage.setItem('gr_token', data.token); } catch { /* noop */ }
      }
      onLogin(data);
    } catch (err) {
      const message = err.response?.data?.message || err.response?.data?.error
        || `${isSignup ? 'Account creation' : 'Sign in'} failed. Please try again.`;
      setErrors({ general: message });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = () => {
    setSessionExpired(false);
    setOauthError('');
    const base = axios.defaults.baseURL || 'https://greenroute-backend-syxi.onrender.com';
    window.location.href = `${base}/api/auth/google`;
  };

  const switchMode = (target) => {
    if (target === mode) return;
    setSessionExpired(false);
    setOauthError('');
    setMode(target);
    setForm({ displayName: '', email: '', password: '' });
    setErrors({});
    setShowPassword(false);
  };

  const busy = loading || oauthBusy;

  return (
    <div className="auth-shell">
      <aside className="auth-visual" aria-label="A live GreenRoute cycle route through Bhopal">
        <div className="auth-visual-map" style={mapStyle} aria-hidden="true" />
        <div className="auth-visual-scrim" aria-hidden="true" />

        <div className="auth-visual-inner">
          <div className="auth-brand">
            <span className="auth-brand-mark"><LeafMark /></span>
            <span className="auth-brand-name">GreenRoute</span>
          </div>

          <p className="auth-kicker">
            Bhopal · {liveRoute ? 'live cycle route' : 'cycle network'}
          </p>

          <div className="auth-visual-copy">
            <h1>The greener<br />way there.</h1>
            <p className="auth-lede">
              Plan the route that emits less, then keep the receipt: distance,
              carbon and ground covered.
            </p>
            <div className="auth-route-meta" aria-label="Live route details">
              {liveRoute ? (
                <>
                  <span><b>{liveRoute.km.toFixed(1)}</b> km</span>
                  <span><b>{liveRoute.co2g}</b> g CO₂ avoided</span>
                  <span>cycling</span>
                </>
              ) : (
                <span>Real routes, measured carbon</span>
              )}
            </div>
          </div>

          <p className="auth-credit">Cartography © Mapbox · © OpenStreetMap</p>
        </div>
      </aside>

      <main className="auth-panel">
        <div className="auth-form-wrap">
          <div className="auth-mobile-brand">
            <span className="auth-brand-mark"><LeafMark size={19} /></span>
            <span className="auth-brand-name">GreenRoute</span>
          </div>

          <header className="auth-head">
            <h2>{isSignup ? 'Create yours.' : 'Sign in.'}</h2>
            <p className="auth-sub">
              {isSignup
                ? 'Start a record of lower-emission travel.'
                : 'Your routes, trips and saved places are waiting.'}
            </p>
          </header>

          <div className="auth-modes" role="tablist" aria-label="Account access">
            <button
              type="button"
              role="tab"
              aria-selected={!isSignup}
              className={!isSignup ? 'active' : ''}
              onClick={() => switchMode('login')}
              disabled={busy}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isSignup}
              className={isSignup ? 'active' : ''}
              onClick={() => switchMode('signup')}
              disabled={busy}
            >
              Create account
            </button>
          </div>

          {sessionExpired && !errors.general && (
            <div className="auth-alert" role="status">
              <AlertIcon />
              <span>Your session has expired. Please sign in again.</span>
            </div>
          )}

          {oauthError && !errors.general && (
            <div className="auth-alert" role="alert">
              <AlertIcon />
              <span>{oauthError}</span>
            </div>
          )}

          {errors.general && (
            <div className="auth-alert" role="alert">
              <AlertIcon />
              <span>{errors.general}</span>
            </div>
          )}

          <button type="button" className="auth-google" onClick={handleGoogleLogin} disabled={busy}>
            <GoogleMark />
            <span>{oauthBusy ? 'Verifying Google account…' : 'Continue with Google'}</span>
          </button>

          <div className="auth-or"><span>or</span></div>

          <form onSubmit={handleSubmit} noValidate>
            {isSignup && (
              <div className="auth-field">
                <label htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  name="displayName"
                  type="text"
                  placeholder="Aarav Mehta"
                  value={form.displayName}
                  onChange={handleChange}
                  autoComplete="name"
                  disabled={busy}
                  aria-invalid={!!errors.displayName}
                  aria-describedby={errors.displayName ? 'auth-name-error' : undefined}
                />
                {errors.displayName && <p className="auth-error" id="auth-name-error">{errors.displayName}</p>}
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email">Email address</label>
              <input
                id="auth-email"
                name="email"
                type="email"
                placeholder="you@example.com"
                value={form.email}
                onChange={handleChange}
                autoComplete="email"
                disabled={busy}
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? 'auth-email-error' : undefined}
              />
              {errors.email && <p className="auth-error" id="auth-email-error">{errors.email}</p>}
            </div>

            <div className="auth-field">
              <label htmlFor="auth-password">Password</label>
              <div className="auth-password">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
                  value={form.password}
                  onChange={handleChange}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  disabled={busy}
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'auth-password-error' : undefined}
                />
                <button
                  type="button"
                  className="auth-eye"
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={busy}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  <EyeIcon off={!showPassword} />
                </button>
              </div>
              {errors.password && <p className="auth-error" id="auth-password-error">{errors.password}</p>}
            </div>

            <button type="submit" className="auth-submit" disabled={busy}>
              <span>{loading ? 'Signing in…' : isSignup ? 'Create account' : 'Sign in'}</span>
              {loading ? <span className="auth-spinner" aria-hidden="true" /> : <ArrowRight />}
            </button>
          </form>

          <p className="auth-legal">
            By continuing you agree to GreenRoute’s terms of use and privacy policy.
          </p>
        </div>
      </main>

      <style>{`
        .auth-shell {
          --auth-ink: #17231b;
          --auth-muted: #5f7163;
          --auth-line: #ddd5c7;
          --auth-paper: #f7f3ea;
          --auth-field: #fcfaf5;
          --auth-green: #2f5c41;
          --auth-green-deep: #244a33;
          display: grid;
          grid-template-columns: minmax(0, 1.16fr) minmax(360px, 0.84fr);
          min-height: 100dvh;
          width: 100%;
          background: var(--auth-paper);
          color: var(--auth-ink);
          font-family: 'Outfit', system-ui, -apple-system, sans-serif;
        }

        /* ── map plate ─────────────────────────────────────── */
        .auth-visual {
          position: relative;
          min-height: 100dvh;
          overflow: hidden;
          padding: clamp(28px, 3.4vw, 56px);
          display: flex;
          background: #101a13;
          color: #f3f0e7;
          isolation: isolate;
        }

        .auth-visual-map {
          position: absolute;
          inset: 0;
          z-index: -2;
          background-color: #101a13;
          background-size: cover;
          background-position: 52% center;
          filter: saturate(0.82) brightness(0.9) contrast(1.02);
          transform: scale(1.01);
        }

        .auth-visual-scrim {
          position: absolute;
          inset: 0;
          z-index: -1;
          background:
            linear-gradient(180deg, rgba(8, 14, 10, 0.58) 0%, rgba(8, 14, 10, 0.06) 34%, rgba(8, 14, 10, 0.18) 58%, rgba(8, 14, 10, 0.88) 100%);
        }

        .auth-visual-inner {
          position: relative;
          display: flex;
          flex-direction: column;
          width: 100%;
          gap: 40px;
        }

        .auth-brand {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          color: #f1eee3;
        }

        .auth-brand-mark {
          display: inline-flex;
          color: #a9d8b6;
        }

        .auth-brand-name {
          font-size: 0.95rem;
          font-weight: 600;
          letter-spacing: 0.01em;
        }

        .auth-visual-copy {
          margin-top: auto;
          max-width: 39rem;
        }

        .auth-kicker {
          margin: -1.6rem 0 0;
          font-size: 0.8rem;
          font-weight: 500;
          letter-spacing: 0.01em;
          color: rgba(214, 235, 218, 0.74);
        }

        .auth-visual-copy h1 {
          margin: 0;
          font-family: 'Newsreader', Georgia, serif;
          font-size: clamp(3.2rem, 5.9vw, 5.7rem);
          font-weight: 500;
          line-height: 0.98;
          letter-spacing: -0.035em;
          color: #f6f3e9;
          text-wrap: balance;
        }

        .auth-lede {
          max-width: 27rem;
          margin: 1.5rem 0 0;
          font-size: 0.98rem;
          line-height: 1.62;
          color: rgba(238, 243, 236, 0.72);
        }

        .auth-route-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 26px;
          margin-top: 2rem;
          padding-top: 1.1rem;
          border-top: 1px solid rgba(238, 243, 236, 0.2);
          max-width: 30rem;
          font-size: 0.72rem;
          font-weight: 500;
          letter-spacing: 0.01em;
          color: rgba(238, 243, 236, 0.56);
          font-variant-numeric: tabular-nums;
        }

        .auth-route-meta b {
          margin-right: 4px;
          font-size: 1.12rem;
          font-weight: 600;
          letter-spacing: -0.01em;
          color: #f3f0e7;
        }

        .auth-credit {
          margin: 0;
          font-size: 0.62rem;
          letter-spacing: 0.04em;
          color: rgba(238, 243, 236, 0.55);
        }

        /* ── form column ───────────────────────────────────── */
        .auth-panel {
          display: flex;
          justify-content: center;
          align-items: flex-start;
          padding: clamp(48px, 10vh, 104px) clamp(28px, 4.4vw, 72px) 48px;
          background: var(--auth-paper);
        }

        .auth-form-wrap {
          width: 100%;
          max-width: 23.5rem;
        }

        .auth-mobile-brand { display: none; }

        .auth-head h2 {
          margin: 0;
          font-family: 'Newsreader', Georgia, serif;
          font-size: clamp(2.5rem, 3.4vw, 3.15rem);
          font-weight: 500;
          line-height: 0.98;
          letter-spacing: -0.032em;
          color: var(--auth-ink);
        }

        .auth-sub {
          margin: 0.75rem 0 0;
          max-width: 21rem;
          font-size: 0.93rem;
          line-height: 1.5;
          color: var(--auth-muted);
        }

        .auth-modes {
          display: flex;
          gap: 1.6rem;
          margin: 2rem 0 1.6rem;
          border-bottom: 1px solid var(--auth-line);
        }

        .auth-modes button {
          position: relative;
          padding: 0 0 0.72rem;
          border: 0;
          background: transparent;
          color: #4f5f53;
          font: inherit;
          font-size: 0.83rem;
          font-weight: 500;
          cursor: pointer;
          transition: color 160ms ease;
        }

        .auth-modes button:hover:not(:disabled) { color: var(--auth-ink); }

        .auth-modes button.active {
          color: var(--auth-ink);
          font-weight: 600;
        }

        .auth-modes button.active::after {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          bottom: -1px;
          height: 2px;
          background: var(--auth-green);
        }

        .auth-modes button:disabled { opacity: 0.55; cursor: not-allowed; }

        .auth-alert {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          margin: 0 0 1rem;
          padding: 10px 12px;
          border-left: 2px solid #b34a3c;
          background: #f7e9e4;
          color: #8f3428;
          font-size: 0.81rem;
          font-weight: 500;
          line-height: 1.42;
        }

        .auth-alert svg { flex-shrink: 0; margin-top: 1px; }

        .auth-google {
          width: 100%;
          height: 46px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          border: 1px solid var(--auth-line);
          border-radius: 9px;
          background: transparent;
          color: var(--auth-ink);
          font: inherit;
          font-size: 0.84rem;
          font-weight: 500;
          cursor: pointer;
          transition: background 160ms ease, border-color 160ms ease, transform 120ms ease;
        }

        .auth-google:hover:not(:disabled) {
          background: #f0ebe0;
          border-color: #c9c0b0;
        }

        .auth-google:active:not(:disabled) { transform: scale(0.994); }
        .auth-google:disabled { opacity: 0.6; cursor: not-allowed; }

        .auth-or {
          display: flex;
          align-items: center;
          gap: 12px;
          margin: 1.1rem 0 1.25rem;
          color: #57645a;
          font-size: 0.7rem;
          font-weight: 500;
          letter-spacing: 0.01em;
        }

        .auth-or::before,
        .auth-or::after {
          content: '';
          flex: 1;
          height: 1px;
          background: var(--auth-line);
        }

        .auth-field { margin-bottom: 1rem; }

        .auth-field label {
          display: block;
          margin-bottom: 6px;
          font-size: 0.73rem;
          font-weight: 600;
          letter-spacing: 0.015em;
          color: #445347;
        }

        .auth-field input {
          width: 100%;
          height: 46px;
          padding: 0 13px;
          border: 1px solid var(--auth-line);
          border-radius: 9px;
          background: var(--auth-field);
          color: var(--auth-ink);
          font: inherit;
          font-size: 0.9rem;
          font-weight: 400;
          outline: none;
          transition: border-color 150ms ease, box-shadow 150ms ease, background 150ms ease;
        }

        .auth-field input::placeholder { color: #a7b0a7; }

        .auth-field input:focus {
          background: #ffffff;
          border-color: var(--auth-green);
          box-shadow: 0 0 0 3px rgba(47, 92, 65, 0.11);
        }

        .auth-field input[aria-invalid="true"] {
          border-color: #b34a3c;
          background: #fdf7f4;
        }

        .auth-field input:disabled { opacity: 0.65; cursor: not-allowed; }

        .auth-password { position: relative; }
        .auth-password input { padding-right: 44px; }

        .auth-eye {
          position: absolute;
          top: 4px;
          right: 4px;
          width: 38px;
          height: 38px;
          display: grid;
          place-items: center;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: #7d8c80;
          cursor: pointer;
          transition: color 140ms ease, background 140ms ease;
        }

        .auth-eye:hover:not(:disabled) { color: var(--auth-ink); background: #efe9dd; }
        .auth-eye:disabled { opacity: 0.5; cursor: not-allowed; }

        .auth-error {
          margin: 5px 0 0;
          font-size: 0.73rem;
          font-weight: 500;
          color: #a13a2e;
        }

        .auth-submit {
          width: 100%;
          height: 48px;
          margin-top: 0.55rem;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 8px 0 18px;
          border: 0;
          border-radius: 9px;
          background: var(--auth-green);
          color: #f7f4ea;
          font: inherit;
          font-size: 0.86rem;
          font-weight: 500;
          cursor: pointer;
          transition: background 160ms ease, transform 120ms ease;
        }

        .auth-submit:hover:not(:disabled) { background: var(--auth-green-deep); }
        .auth-submit:active:not(:disabled) { transform: scale(0.994); }
        .auth-submit:disabled { opacity: 0.72; cursor: not-allowed; }

        .auth-submit > svg {
          width: 34px;
          height: 34px;
          padding: 8px;
          border-radius: 7px;
          background: rgba(255, 255, 255, 0.12);
          box-sizing: border-box;
          transition: transform 180ms ease;
        }

        .auth-submit:hover:not(:disabled) > svg { transform: translateX(2px); }

        .auth-spinner {
          width: 14px;
          height: 14px;
          margin-right: 10px;
          border: 2px solid rgba(247, 244, 234, 0.35);
          border-top-color: #f7f4ea;
          border-radius: 50%;
          animation: authSpin 0.7s linear infinite;
        }

        @keyframes authSpin { to { transform: rotate(360deg); } }

        .auth-legal {
          max-width: 21rem;
          margin: 1.5rem 0 0;
          font-size: 0.68rem;
          line-height: 1.55;
          color: #566358;
        }

        .auth-shell :focus-visible {
          outline: 2px solid var(--auth-green);
          outline-offset: 2px;
        }

        /* ── responsive ────────────────────────────────────── */
        @media (max-width: 980px) {
          .auth-shell { grid-template-columns: 1fr; }

          .auth-visual {
            min-height: 0;
            height: clamp(190px, 25vh, 235px);
            padding: 1.15rem 1.4rem;
          }

          .auth-visual-inner { gap: 6px; }
          .auth-visual-copy { margin-top: auto; }
          .auth-kicker { margin: 0; font-size: 0.75rem; letter-spacing: 0.01em; }

          .auth-visual-copy h1 {
            font-size: clamp(1.9rem, 6vw, 2.6rem);
            line-height: 0.98;
          }

          .auth-lede,
          .auth-route-meta,
          .auth-credit { display: none; }

          .auth-panel {
            min-height: 0;
            padding: 2rem 1.4rem 2.75rem;
          }

          .auth-form-wrap { max-width: 26rem; }
          .auth-modes { margin-top: 1.6rem; }
        }

        @media (max-width: 420px) {
          .auth-visual { height: 176px; padding: 1rem 1.15rem; }
          .auth-visual-copy h1 { font-size: 1.7rem; }
          .auth-brand-name { font-size: 0.88rem; }
          .auth-head h2 { font-size: 2.35rem; }
          .auth-panel { padding-left: 1.15rem; padding-right: 1.15rem; }
        }

        @media (prefers-reduced-motion: reduce) {
          .auth-submit,
          .auth-google,
          .auth-modes button,
          .auth-submit > svg { transition: none; }
          .auth-spinner { animation-duration: 1.4s; }
          .auth-visual-map { transform: none; }
        }
      `}</style>
    </div>
  );
};

export default Login;
