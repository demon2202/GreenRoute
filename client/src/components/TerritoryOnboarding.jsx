import React, { useState, useEffect } from 'react';

/* ────────────────────────────────────────────────────────────
   Territory onboarding overlay — first-run tutorial.
   Shows 4 sequential coachmarks spotlighting the key UI elements:
     1. Start GPS button
     2. Walk a loop to capture
     3. Loop-close within 20m
     4. Tap territory to inspect / attack by walking perimeter

   Dismissible with "Got it". Replayable via the "?" icon.
   Persists completion in localStorage so it only shows once per device.
   ──────────────────────────────────────────────────────────── */

const ONBOARDING_KEY = 'gr_territory_onboarding_v1';

const STEPS = [
  {
    title: 'Welcome to Territory Empire',
    body: 'Capture real-world blocks by walking loops around them. Your territory stays yours until someone else walks more laps than you.',
    icon: '🗺️',
  },
  {
    title: 'Step 1 — Start tracking',
    body: 'Tap the "Start GPS" button to begin recording your walk. We use your real GPS location — no simulation.',
    icon: '📍',
  },
  {
    title: 'Step 2 — Walk a loop',
    body: 'Walk a loop around any block, park, or path. Your walked route appears as a green line. The loop auto-closes when you return within 20m of your start.',
    icon: '🚶',
  },
  {
    title: 'Step 3 — Defend & attack',
    body: 'Tap any colored territory to inspect it. To capture a rival\'s territory, walk laps around its perimeter — more laps than the current owner.',
    icon: '⚔️',
  },
];

export default function TerritoryOnboarding({ user, forceOpen = false }) {
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Show onboarding only for users with no territory activity yet AND who haven't dismissed it
    let shouldShow = forceOpen;
    try {
      const dismissed = localStorage.getItem(ONBOARDING_KEY);
      const hasTerritories = user?.territoryStats?.areaOwned > 0;
      if (!dismissed && !hasTerritories) shouldShow = true;
    } catch { /* ignore */ }
    setVisible(shouldShow);
  }, [user, forceOpen]);

  const dismiss = () => {
    try { localStorage.setItem(ONBOARDING_KEY, '1'); } catch { /* ignore */ }
    setVisible(false);
  };

  const next = () => {
    if (step < STEPS.length - 1) setStep(step + 1);
    else dismiss();
  };

  const prev = () => {
    if (step > 0) setStep(step - 1);
  };

  if (!visible) return null;

  const s = STEPS[step];

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 10000,
      background: 'rgba(10, 14, 12, 0.75)',
      backdropFilter: 'blur(6px)',
      WebkitBackdropFilter: 'blur(6px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '1.5rem',
      animation: 'gr-onb-fade 0.25s ease',
    }}>
      <div style={{
        background: 'var(--bg-card, #fff)',
        borderRadius: 24,
        padding: '2rem 1.75rem 1.5rem',
        maxWidth: 420, width: '100%',
        boxShadow: '0 24px 60px -16px rgba(0,0,0,0.4)',
        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
        animation: 'gr-onb-pop 0.3s cubic-bezier(0.16,1,0.3,1)',
      }}>
        {/* Progress dots */}
        <div style={{ display: 'flex', gap: 6, justifyContent: 'center', marginBottom: 18 }}>
          {STEPS.map((_, i) => (
            <div key={i} style={{
              width: 8, height: 8, borderRadius: '50%',
              background: i === step ? 'var(--green-600, #4A7C59)' : 'rgba(74,124,89,0.2)',
              transition: 'background 0.2s ease',
            }} />
          ))}
        </div>

        {/* Big icon */}
        <div style={{
          fontSize: '3rem', textAlign: 'center', marginBottom: 14,
          lineHeight: 1,
        }}>{s.icon}</div>

        <h2 style={{
          fontFamily: "'Newsreader', Georgia, serif",
          fontSize: '1.4rem', fontWeight: 800,
          color: 'var(--text-primary, #1C281F)',
          margin: '0 0 12px', textAlign: 'center',
          letterSpacing: '-0.01em',
        }}>{s.title}</h2>

        <p style={{
          fontSize: '0.92rem', lineHeight: 1.6,
          color: 'var(--text-secondary, #5F7163)',
          margin: '0 0 24px', textAlign: 'center',
        }}>{s.body}</p>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between' }}>
          <button
            onClick={dismiss}
            style={{
              padding: '10px 16px', borderRadius: 12,
              border: '1.5px solid var(--border-color, #EAE4DA)',
              background: 'transparent',
              color: 'var(--text-secondary, #5F7163)',
              fontFamily: 'inherit', fontWeight: 700, fontSize: '0.88rem',
              cursor: 'pointer',
            }}
          >Skip</button>

          <div style={{ display: 'flex', gap: 8 }}>
            {step > 0 && (
              <button
                onClick={prev}
                style={{
                  padding: '10px 16px', borderRadius: 12,
                  border: '1.5px solid var(--border-color, #EAE4DA)',
                  background: 'transparent',
                  color: 'var(--text-primary, #1C281F)',
                  fontFamily: 'inherit', fontWeight: 700, fontSize: '0.88rem',
                  cursor: 'pointer',
                }}
              >Back</button>
            )}
            <button
              onClick={next}
              style={{
                padding: '10px 22px', borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg, var(--green-600, #4A7C59) 0%, var(--green-500, #3B6647) 100%)',
                color: '#fff',
                fontFamily: 'inherit', fontWeight: 700, fontSize: '0.88rem',
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(74,124,89,0.3)',
              }}
            >
              {step === STEPS.length - 1 ? 'Start playing' : 'Next'}
            </button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes gr-onb-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes gr-onb-pop { from { opacity: 0; transform: translateY(12px) scale(0.96); } to { opacity: 1; transform: none; } }
      `}</style>
    </div>
  );
}

/* Helper to check if onboarding has been dismissed (used by the replay "?" button) */
export function isOnboardingDismissed() {
  try { return !!localStorage.getItem(ONBOARDING_KEY); } catch { return true; }
}

/* Helper to reset onboarding (used by the replay "?" button) */
export function resetOnboarding() {
  try { localStorage.removeItem(ONBOARDING_KEY); } catch { /* ignore */ }
}
