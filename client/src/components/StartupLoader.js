import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { clearAllCache } from '../utils/cache';

/**
 * StartupLoader - handles the initial auth/bootstrap flow.
 *
 * Connectivity failures are distinct from an invalid session:
 * - Health / current_user timeouts, aborts and network errors while a bearer
 *   token is stored show a clear retry screen and KEEP the token. The screen
 *   retries automatically in the background, and "Try again" retries
 *   immediately.
 * - Only a definitive rejection from the server (200 null / 401 / 403 for a
 *   stored token) clears the token and sends the user to /login?expired=1.
 * - With no stored token there is no session to protect, so boot proceeds
 *   to the normal login flow (a Passport session cookie is still honored via
 *   current_user).
 */
const AUTO_RETRY_MS = 5000;
const SLOW_START_SECONDS = 20;

const readStoredToken = () => {
  try { return localStorage.getItem('gr_token'); } catch { return null; }
};

export default function StartupLoader({ onComplete }) {
  const [phase, setPhase] = useState('loading'); // 'loading' | 'error'
  const [slow, setSlow] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const startedAtRef = useRef(Date.now());
  const finishedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // After 6s in the loading state (no stored token / session-cookie boot),
  // show the "taking longer than usual" hint.
  useEffect(() => {
    if (phase !== 'loading') return undefined;
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, [phase, retryTick]);

  // Tick the elapsed-time label while the waking-up screen is visible. Count
  // from the start of this boot attempt, including the initial request.
  useEffect(() => {
    if (phase !== 'error') return undefined;
    const update = () => {
      setElapsedSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // While the connection-error screen is visible, keep retrying in the background.
  useEffect(() => {
    if (phase !== 'error') return undefined;
    const timer = setInterval(() => {
      if (!finishedRef.current) setRetryTick((n) => n + 1);
    }, AUTO_RETRY_MS);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (finishedRef.current) return undefined;
    let disposed = false;
    const controller = new AbortController();

    const finish = (data) => {
      if (disposed || finishedRef.current) return;
      finishedRef.current = true;
      onCompleteRef.current(data);
    };

    const showConnectionError = () => {
      if (disposed || finishedRef.current) return;
      setRetrying(false);
      setPhase('error');
      // Deliberately keep localStorage.gr_token so the next retry can recover.
    };

    const expireSession = () => {
      if (disposed || finishedRef.current) return;
      try { localStorage.removeItem('gr_token'); } catch { /* ignore */ }
      clearAllCache();
      try { window.history.replaceState({}, document.title, '/login?expired=1'); } catch { /* ignore */ }
      finish(null);
    };

    const run = async () => {
      if (phase === 'error') setRetrying(true);

      try {
        // One-time OAuth desktop handoff code in the URL.
        const urlParams = new URLSearchParams(window.location.search);
        const urlCode = urlParams.get('code');
        if (urlCode) {
          try { window.history.replaceState({}, document.title, window.location.pathname); } catch { /* ignore */ }
          try {
            const { data } = await axios.post(
              '/api/auth/exchange',
              { code: urlCode },
              { timeout: 5000, signal: controller.signal }
            );
            if (disposed) return;
            if (data && data.token && data.id) {
              try { localStorage.setItem('gr_token', data.token); } catch { /* ignore */ }
              finish(data);
              return;
            }
          } catch (err) {
            if (disposed) return;
            const status = err?.response?.status;
            // A definitive rejection of the code drops it; fall through to the
            // normal session check. A network failure/timeout matters only if
            // there is a stored session token to preserve (handled below).
            if (!status && readStoredToken()) {
              showConnectionError();
              return;
            }
          }
        }

        const tokenAtStart = readStoredToken();
        if (tokenAtStart) {
          try {
            await axios.get('/health', {
              timeout: 15000,
              withCredentials: false,
              signal: controller.signal,
            });
          } catch (err) {
            if (disposed) return;
            if (readStoredToken()) {
              showConnectionError();
              return;
            }
            // Token was removed while the health check was in flight; treat
            // this boot as a normal logged-out startup below.
          }
        }
        if (disposed) return;

        const token = readStoredToken();
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        try {
          const { data } = await axios.get('/api/auth/current_user', {
            timeout: 15000,
            headers,
            signal: controller.signal,
          });
          if (disposed) return;
          if (data) {
            finish(data);
            return;
          }
          if (token) {
            // HTTP 200 + null for a stored bearer token means the server
            // explicitly rejected it (invalid, expired, or tokenVersion bump).
            expireSession();
            return;
          }
          finish(null);
          return;
        } catch (err) {
          if (disposed) return;
          const status = err?.response?.status;
          if (status === 401 || status === 403) {
            if (token) {
              expireSession();
              return;
            }
            finish(null);
            return;
          }
          if (token) {
            // Timeout, abort, network failure, 5xx, etc. - the server did not
            // say the token is invalid, so preserve it and offer a retry.
            showConnectionError();
            return;
          }
          finish(null);
        }
      } catch (err) {
        if (disposed) return;
        if (readStoredToken()) showConnectionError();
        else finish(null);
      } finally {
        if (!disposed) setRetrying(false);
      }
    };

    run();

    return () => {
      disposed = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryTick]);

  const handleRetry = () => {
    if (finishedRef.current) return;
    setRetryTick((n) => n + 1);
  };

  // ── Connection error UI ──
  if (phase === 'error') {
    return (
      <div style={S.container}>
        <div style={S.card}>
          <div style={S.errorIcon} aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="6" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <div style={S.textCol}>
            <div style={S.alertCopy} role="alert">
              <div style={{ ...S.errorTitle, maxWidth: 320 }}>
                {"Can't reach the server, it may be waking up"}
              </div>
              <div style={S.errorSub}>
                Your session is saved. We'll keep trying in the background.
              </div>
            </div>
            <div style={S.tryingText}>Trying for {elapsedSeconds} s</div>
            {elapsedSeconds >= SLOW_START_SECONDS && (
              <div style={S.slowStartText} role="status">
                Free servers can take up to a minute to wake up.
              </div>
            )}
          </div>
          <button type="button" style={S.retryBtn} onClick={handleRetry}>
            Try again
          </button>
          {retrying && <div style={S.retryingText}>Retrying…</div>}
        </div>
      </div>
    );
  }

  // ── Loading UI ──
  return (
    <div style={S.container}>
      <div style={S.card}>
        <div style={S.logoWrap}>
          <div style={S.ring} />
          <div style={S.emblem}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#ffffff' }}>
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
            </svg>
          </div>
        </div>

        <div style={S.textCol}>
          <div style={S.brandTitle}>Green<span style={S.brandGreen}>Route</span></div>
          <div style={S.brandSub}>Sustainable Navigation</div>
        </div>

        {slow && (
          <div style={S.slowHint}>
            Taking longer than usual - still trying…
          </div>
        )}

        <style>{`
          @keyframes emblemPulse {
            0%, 100% { transform: scale(1); opacity: 0.9; }
            50% { transform: scale(1.05); opacity: 1; }
          }
          @keyframes ringPulse {
            0% { transform: scale(0.9); opacity: 0.6; }
            50% { transform: scale(1.18); opacity: 0.15; }
            100% { transform: scale(1.35); opacity: 0; }
          }
        `}</style>
      </div>
    </div>
  );
}

const S = {
  container: {
    position: 'fixed',
    inset: 0,
    background: 'var(--bg-primary, #FBF9F4)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    fontFamily: "'Outfit', -apple-system, sans-serif",
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '1.25rem',
    textAlign: 'center',
    maxWidth: 360,
    padding: '0 1.5rem',
  },
  logoWrap: {
    position: 'relative',
    width: 64,
    height: 64,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    inset: -6,
    borderRadius: '50%',
    background: 'rgba(74, 124, 89, 0.25)',
    animation: 'ringPulse 2s cubic-bezier(0.16, 1, 0.3, 1) infinite',
  },
  emblem: {
    width: 56,
    height: 56,
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #4A7C59 0%, #3B6647 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 8px 24px rgba(74, 124, 89, 0.35)',
    animation: 'emblemPulse 2.4s ease-in-out infinite',
    zIndex: 2,
  },
  textCol: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '0.25rem',
  },
  alertCopy: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '0.25rem',
  },
  tryingText: {
    marginTop: '0.2rem',
    fontSize: '0.82rem',
    fontWeight: 600,
    color: 'var(--text-secondary, #5F7163)',
    fontVariantNumeric: 'tabular-nums',
  },
  slowStartText: {
    fontSize: '0.82rem',
    color: 'var(--text-muted, #55685B)',
    lineHeight: 1.45,
    maxWidth: 320,
  },
  brandTitle: {
    fontFamily: "'Newsreader', Georgia, serif",
    fontSize: '1.5rem',
    fontWeight: 700,
    letterSpacing: '-0.01em',
    color: 'var(--text-primary, #1C281F)',
  },
  brandGreen: {
    color: 'var(--primary, #4A7C59)',
    fontStyle: 'italic',
    fontWeight: 600,
  },
  brandSub: {
    fontSize: '0.82rem',
    fontWeight: 600,
    color: 'var(--text-secondary, #5F7163)',
    letterSpacing: '0.01em',
  },
  slowHint: {
    fontSize: '0.85rem',
    color: 'var(--text-secondary, #5F7163)',
    fontWeight: 500,
    fontStyle: 'italic',
  },
  errorIcon: {
    width: 64, height: 64, borderRadius: '50%',
    background: 'rgba(220, 38, 38, 0.10)',
    color: '#DC2626',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  errorTitle: {
    fontFamily: "'Newsreader', Georgia, serif",
    fontSize: '1.35rem',
    fontWeight: 800,
    letterSpacing: '-0.01em',
    lineHeight: 1.3,
    color: 'var(--text-primary, #1C281F)',
  },
  errorSub: {
    fontSize: '0.92rem',
    color: 'var(--text-secondary, #5F7163)',
    lineHeight: 1.55,
    maxWidth: 320,
  },
  retryBtn: {
    marginTop: 8,
    padding: '0.7rem 1.5rem',
    borderRadius: 12,
    border: 'none',
    background: 'linear-gradient(135deg, #4A7C59 0%, #3B6647 100%)',
    color: '#fff',
    fontFamily: "'Outfit', sans-serif",
    fontWeight: 700,
    fontSize: '0.95rem',
    cursor: 'pointer',
    boxShadow: '0 4px 12px rgba(74,124,89,0.3)',
  },
  retryingText: {
    fontSize: '0.8rem',
    color: 'var(--text-secondary, #5F7163)',
    fontStyle: 'italic',
    marginTop: -6,
  },
};
