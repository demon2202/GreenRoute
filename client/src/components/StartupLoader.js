import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';

/**
 * StartupLoader — handles the initial auth/bootstrap flow.
 * Adds proper error state + retry button when the backend is unreachable
 * (previously: silent 10s timeout → blank fallthrough to Login).
 */
export default function StartupLoader({ onComplete }) {
  const finishedRef = useRef(false);
  const [error, setError] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let maxTimer = null;

    const runInit = async () => {
      setError(null);
      setElapsed(0);
      finishedRef.current = false;

      // After 6s with no resolution, show a "taking longer than usual" hint
      // but keep trying until the hard 10s timeout.
      const slowTimer = setTimeout(() => {
        if (!cancelled && !finishedRef.current) {
          setElapsed(6);
        }
      }, 6000);

      // Hard timeout at 10s — surface as a retryable error instead of
      // silently dropping through to the login screen.
      maxTimer = setTimeout(() => {
        if (!cancelled && !finishedRef.current) {
          finishedRef.current = true;
          clearTimeout(slowTimer);
          setError('timeout');
        }
      }, 10000);

      try {
        // Step 1: Health check ping (fast timeout)
        try {
          await axios.get('/health', { timeout: 3500, withCredentials: false });
        } catch {
          // If health check fails or in local dev, proceed to try auth check
        }

        // Step 2: Auth session & token check
        if (!cancelled && !finishedRef.current) {
          try {
            const urlParams = new URLSearchParams(window.location.search);
            const urlCode = urlParams.get('code');

            if (urlCode) {
              window.history.replaceState({}, document.title, window.location.pathname);
              try {
                const { data } = await axios.post('/api/auth/exchange', { code: urlCode }, { timeout: 4000 });
                if (data && data.token) {
                  localStorage.setItem('gr_token', data.token);
                  if (!cancelled && !finishedRef.current) {
                    finishedRef.current = true;
                    clearTimeout(slowTimer);
                    clearTimeout(maxTimer);
                    onComplete(data);
                    return;
                  }
                }
              } catch (err) {
                console.warn('OAuth code exchange error:', err);
              }
            }

            let token = null;
            try { token = localStorage.getItem('gr_token'); } catch {}

            const headers = token ? { Authorization: `Bearer ${token}` } : {};
            const { data } = await axios.get('/api/auth/current_user', { timeout: 3500, headers });
            if (!cancelled && !finishedRef.current) {
              finishedRef.current = true;
              clearTimeout(slowTimer);
              clearTimeout(maxTimer);
              onComplete(data);
              return;
            }
          } catch {
            // Not authenticated — fall through to onComplete(null) below
          }
        }
      } finally {
        clearTimeout(slowTimer);
        if (!cancelled && !finishedRef.current) {
          finishedRef.current = true;
          clearTimeout(maxTimer);
          onComplete(null);
        }
      }
    };

    runInit();

    return () => {
      cancelled = true;
      clearTimeout(maxTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onComplete, retryKey]); // retryKey changes when user clicks retry

  const handleRetry = () => {
    setRetryKey((k) => k + 1); // forces the effect to re-run
  };

  // ── Error UI ──
  if (error === 'timeout') {
    return (
      <div style={S.container}>
        <div style={S.card}>
          <div style={S.errorIcon}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="6" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <div style={S.textCol}>
            <div style={S.errorTitle}>Connection problem</div>
            <div style={S.errorSub}>
              We couldn't reach the GreenRoute server. Check your internet
              connection and try again.
            </div>
          </div>
          <button style={S.retryBtn} onClick={handleRetry}>
            Try again
          </button>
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

        {elapsed >= 6 && (
          <div style={S.slowHint}>
            Taking longer than usual — still trying…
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
    fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif",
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
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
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
    fontSize: '1.5rem',
    fontWeight: 800,
    letterSpacing: '-0.01em',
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
    fontFamily: "'Plus Jakarta Sans', sans-serif",
    fontWeight: 700,
    fontSize: '0.95rem',
    cursor: 'pointer',
    boxShadow: '0 4px 12px rgba(74,124,89,0.3)',
  },
};
