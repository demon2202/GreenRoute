import React from 'react';

/**
 * Top-level error boundary — prevents a single render error from
 * blanking the entire app. Catches errors from any descendant.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    // In production, ship this to your logging service (Sentry, etc.)
    // For now, log to console so we at least know it happened.
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  handleReload = () => {
    // Hard reload is the most reliable recovery from a broken render tree
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      // If a custom fallback was provided, use it
      if (this.props.fallback) {
        return this.props.fallback(this.state.error, this.handleReset);
      }
      return (
        <div style={{
          position: 'fixed', inset: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'var(--bg-primary, #FBF9F4)',
          fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          padding: '2rem',
        }}>
          <div style={{
            maxWidth: 420, textAlign: 'center',
            background: 'var(--bg-card, #fff)',
            border: '1px solid var(--border-color, #EAE4DA)',
            borderRadius: 24, padding: '2.5rem 2rem',
            boxShadow: '0 8px 36px -12px rgba(0,0,0,0.15)',
          }}>
            <div style={{
              width: 56, height: 56, borderRadius: '50%',
              background: 'rgba(220, 38, 38, 0.10)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 1rem',
            }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#DC2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <h1 style={{
              fontFamily: "'Newsreader', Georgia, serif",
              fontSize: '1.5rem', fontWeight: 800,
              color: 'var(--text-primary, #1C281F)',
              margin: '0 0 0.5rem', letterSpacing: '-0.01em',
            }}>
              Something went wrong
            </h1>
            <p style={{
              color: 'var(--text-secondary, #5F7163)',
              fontSize: '0.95rem', lineHeight: 1.55,
              margin: '0 0 1.5rem',
            }}>
              An unexpected error occurred while rendering this page.
              Your data is safe — try reloading.
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
              <button onClick={this.handleReset} style={{
                padding: '0.6rem 1.2rem', borderRadius: 12,
                border: '1.5px solid var(--border-color, #EAE4DA)',
                background: 'var(--bg-card, #fff)',
                color: 'var(--text-primary, #1C281F)',
                fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer',
              }}>
                Try again
              </button>
              <button onClick={this.handleReload} style={{
                padding: '0.6rem 1.2rem', borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg, #4A7C59 0%, #3B6647 100%)',
                color: '#fff', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(74,124,89,0.3)',
              }}>
                Reload app
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
