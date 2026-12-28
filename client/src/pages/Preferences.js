import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { getCachedData, setCachedData } from '../utils/cache';
import './Preferences.css';

// ─── SVG Icon Components ───────────────────────────────────────────────────────

const SvgIcon = ({ name, size = 24, color = 'currentColor' }) => {
  const icons = {
    // Transport Modes
    walking: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="5" r="2" />
        <path d="m14 12-1-2-3-1-3 3" />
        <path d="m4 18 4-2v-4" />
        <path d="m9 13v-3h3l2.5 3" />
        <path d="M12 16v5" />
        <path d="M15 21v-4l-2-2" />
      </svg>
    ),
    cycling: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="5.5" cy="17.5" r="2.5" />
        <circle cx="18.5" cy="17.5" r="2.5" />
        <path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm-3 11.5 1-4.5 2-2.5h3.5" />
        <path d="M12 17.5 8 13.5l3-3.5 1 2" />
      </svg>
    ),
    transit: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="3" width="16" height="16" rx="2" />
        <path d="M8 7h8M8 11h8" />
        <path d="M6 19l-2 2M18 19l2 2" />
        <path d="M10 15h4" />
      </svg>
    ),
    mixed: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="6" r="3" />
        <circle cx="6" cy="18" r="3" />
        <path d="M9 18h5a3 3 0 0 0 3-3V9" />
        <path d="m14 15 3 3 3-3" />
        <path d="M6 15v-5a3 3 0 0 1 3-3h5" />
      </svg>
    ),
    // Priorities
    eco: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 3.5 1 8.5C18 15 15 20 11 20Z" />
        <path d="M19 2c-2.26 4.33-5.27 7.14-8 10" />
      </svg>
    ),
    balanced: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="3" x2="12" y2="21" />
        <line x1="2" y1="7" x2="22" y2="7" />
        <path d="M5 7l-2 6h4Z" />
        <path d="m19 7-2 6h4Z" />
        <path d="M12 21a6 6 0 0 0 6-6H6a6 6 0 0 0 6 6Z" />
      </svg>
    ),
    speed: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    ),
    // Weather
    weatherLow: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    ),
    weatherModerate: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41" />
        <path d="M15.9 16A5 5 0 0 0 18 11.5a5.5 5.5 0 0 0-11-1 4.5 4.5 0 0 0-3.5 4.5v.5A4.5 4.5 0 0 0 8 20h7.5a4.5 4.5 0 0 0 .4-4Z" />
      </svg>
    ),
    weatherHigh: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 16.58A5 5 0 0 0 18 7.5a8.5 8.5 0 0 0-16 2.5a5 5 0 0 0 4 9.6h11a3.5 3.5 0 0 0 3-3Z" />
        <path d="M8 14v4M12 16v4M16 14v4" />
      </svg>
    ),
    // Address Icons
    home: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
    work: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
        <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      </svg>
    ),
    // Categories
    transport: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="1" y="3" width="15" height="13" rx="2" />
        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
        <circle cx="5.5" cy="18.5" r="2.5" />
        <circle cx="18.5" cy="18.5" r="2.5" />
      </svg>
    ),
    priority: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
    ),
    distance: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="3" y1="6" x2="21" y2="6" />
        <line x1="3" y1="18" x2="21" y2="18" />
      </svg>
    ),
    goal: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    ),
    location: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
    ),
    actions: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    ),
    // System Actions
    reset: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <polyline points="3 3 3 8 8 8" />
      </svg>
    ),
    export: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
    ),
    import: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
      </svg>
    ),
    close: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    ),
    warning: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    ),
    check: (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    )
  };

  return icons[name] || null;
};

// ─── Forest Visualizer Components ──────────────────────────────────────────────

const SingleTree = ({ height = 50, delay = 0 }) => (
  <svg
    width={height * 0.6}
    height={height}
    viewBox="0 0 40 65"
    className="pref-single-tree"
    style={{ animationDelay: `${delay}s`, flexShrink: 0 }}
  >
    <rect x="17" y="45" width="6" height="20" rx="2" fill="var(--text-muted)" opacity="0.45" />
    <path d="M20 5 L5 25 L35 25 Z" fill="var(--primary)" opacity="0.3" />
    <path d="M20 15 L8 35 L32 35 Z" fill="var(--primary)" opacity="0.55" />
    <path d="M20 25 L10 48 L30 48 Z" fill="var(--primary)" opacity="0.8" />
  </svg>
);

const SeedlingTree = ({ height = 35 }) => (
  <svg
    width={height * 0.8}
    height={height}
    viewBox="0 0 24 24"
    className="pref-single-tree"
    style={{ animationDelay: '0s', flexShrink: 0 }}
  >
    <path d="M4 22h16" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
    <path d="M12 22V12" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
    <path d="M12 14c-1.5-1.5-3.5-.8-4 .8a3.5 3.5 0 0 0 4-.8Z" fill="var(--primary)" opacity="0.8" />
    <path d="M12 12c1.5-1.5 3.5-.8 4 .8a3.5 3.5 0 0 1-4-.8Z" fill="var(--primary)" opacity="0.55" />
  </svg>
);

// ─── Reusable Input & Control Components ───────────────────────────────────────

const RangeSlider = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  formatLabel,
}) => {
  const percentage = ((value - min) / (max - min)) * 100;

  return (
    <div className="pref-slider-group">
      <div className="pref-slider-label-row">
        <span className="pref-slider-label">{label}</span>
        <span className="pref-slider-value">
          {value} {unit}
        </span>
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="pref-slider-input"
        style={{
          '--fill': `${percentage}%`,
        }}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-label={label}
      />

      <div className="pref-slider-info-row">
        <span>{min} {unit}</span>
        {formatLabel && <span className="pref-slider-note">{formatLabel(value)}</span>}
        <span>{max} {unit}</span>
      </div>
    </div>
  );
};

const CheckMark = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const RadioGroup = ({ options, value, onChange, name }) => (
  <div className="pref-choice-list">
    {options.map((option) => {
      const isSelected = value === option.value;
      return (
        <label
          key={option.value}
          className={`pref-choice ${isSelected ? 'selected' : ''}`}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={isSelected}
            onChange={(e) => onChange(e.target.value)}
            className="pref-choice-input"
            aria-label={option.label}
          />
          <span className="pref-choice-copy">
            <span className="pref-choice-title">{option.label}</span>
            <span className="pref-choice-desc">{option.description}</span>
          </span>
          <span className="pref-choice-mark" aria-hidden="true">
            {isSelected && <CheckMark />}
          </span>
        </label>
      );
    })}
  </div>
);

const TransportModeCard = ({ mode, isSelected, onToggle, isOnlySelected }) => (
  <button
    onClick={onToggle}
    aria-pressed={isSelected}
    title={isOnlySelected ? 'At least one transport mode must be selected' : undefined}
    className={`pref-mode ${isSelected ? 'selected' : ''}`}
    disabled={isOnlySelected && isSelected}
  >
    <span className="pref-mode-icon">
      <SvgIcon name={mode.iconName} size={19} />
    </span>
    <span className="pref-mode-copy">
      <span className="pref-mode-name">{mode.label}</span>
      <span className="pref-mode-desc">{mode.description}</span>
    </span>
    <span className="pref-mode-mark" aria-hidden="true">
      {isSelected && <CheckMark size={11} />}
    </span>
  </button>
);

const Section = ({ title, subtitle, children }) => (
  <section className="pref-section">
    <div className="pref-section-intro">
      <h2>{title}</h2>
      {subtitle && <p>{subtitle}</p>}
    </div>
    <div className="pref-section-body">
      {children}
    </div>
  </section>
);

const Toast = ({ message, type, onClose }) => {
  if (!message) return null;

  return (
    <div role="alert" className={`pref-toast ${type === 'error' ? 'error' : ''}`}>
      <span className="pref-toast-text">{message}</span>
      {onClose && (
        <button onClick={onClose} className="pref-toast-close" aria-label="Dismiss message">
          <SvgIcon name="close" size={14} />
        </button>
      )}
    </div>
  );
};



// ─── Configuration ─────────────────────────────────────────────────────────────

const TRANSPORT_MODES = [
  { id: 'Walking',        label: 'Walking',        description: 'Zero emissions, keep active', color: '#10b981', iconName: 'walking' },
  { id: 'Cycling',        label: 'Cycling',        description: 'Speedy & zero footprint',     color: '#3b82f6', iconName: 'cycling' },
  { id: 'Mixed Routes',   label: 'Mixed Routes', description: 'Compare the enabled route modes', color: '#f59e0b', iconName: 'mixed' }
];

const PRIORITY_OPTIONS = [
  { value: 'Eco First',   label: 'Eco First',   description: 'Prioritize lowest emissions', iconName: 'eco' },
  { value: 'Balanced',    label: 'Balanced',    description: 'Optimal balance of time & CO₂', iconName: 'balanced' },
  { value: 'Speed First', label: 'Speed First', description: 'Prioritize the fastest available route', iconName: 'speed' }
];

const DEFAULT_PREFERENCES = {
  transportModes: ['Walking', 'Cycling', 'Mixed Routes'],
  sustainabilityPriority: 'Eco First',
  maxWalkingDistance: 3,
  maxCyclingDistance: 15,
  monthlyGoal: 60,
  homeAddress: '',
  workAddress: ''
};

const normalizePreferences = (data = {}) => {
  const merged = { ...DEFAULT_PREFERENCES, ...data };
  const allowedModes = new Set(TRANSPORT_MODES.map(({ id }) => id));
  const transportModes = Array.isArray(merged.transportModes)
    ? [...new Set(merged.transportModes.filter((mode) => allowedModes.has(mode)))]
    : [];
  return {
    ...merged,
    transportModes: transportModes.length ? transportModes : [...DEFAULT_PREFERENCES.transportModes],
  };
};

// ─── Main Component ────────────────────────────────────────────────────────────

const Preferences = ({ user }) => {
  const navigate = useNavigate();
  const userId = String(user?._id || user?.id || 'current');
  const cacheKey = `user_preferences_${userId}`;
  // Keep the cache snapshot stable for this account. Reading a fresh object
  // on every render made the fetch effect depend on a changing reference;
  // after each successful fetch it refetched forever and stayed on skeleton.
  const cachedPrefs = useMemo(() => getCachedData(cacheKey, DEFAULT_PREFERENCES), [cacheKey]);
  const [preferences, setPreferences] = useState(() => normalizePreferences(cachedPrefs));
  const [originalPreferences, setOriginalPreferences] = useState(() => normalizePreferences(cachedPrefs));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState({ message: '', type: 'success' });

  const toastTimerRef = useRef(null);

  const hasChanges = useMemo(() =>
    originalPreferences !== null &&
    JSON.stringify(preferences) !== JSON.stringify(originalPreferences),
    [preferences, originalPreferences]
  );

  // ── Toast System ─────────────────────────────────────────────────────────────

  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => setToast({ message: '', type: 'success' }), 4500);
  }, []);

  const handleCloseToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message: '', type: 'success' });
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ── Fetch Preferences ────────────────────────────────────────────────────────

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const fetchPreferences = async () => {
      try {
        const { data } = await axios.get('/api/preferences');
        if (cancelled) return;
        const merged = normalizePreferences(data);
        setPreferences(merged);
        setOriginalPreferences(merged);
        setCachedData(cacheKey, merged);
      } catch (error) {
        console.error('Failed to fetch preferences:', error);
        if (!cancelled) {
          showToast('Unable to refresh preferences. Showing saved settings.', 'error');
          setPreferences(cachedPrefs);
          setOriginalPreferences(cachedPrefs);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchPreferences();
    return () => { cancelled = true; };
  }, [cacheKey, cachedPrefs, showToast]);

  // ── State Updates ────────────────────────────────────────────────────────────

  const updatePreference = useCallback((field, value) => {
    setPreferences(prev => ({ ...prev, [field]: value }));
  }, []);

  const handleTransportToggle = useCallback((modeId) => {
    setPreferences(prev => {
      const isCurrentlySelected = prev.transportModes.includes(modeId);
      if (isCurrentlySelected && prev.transportModes.length === 1) return prev;
      return {
        ...prev,
        transportModes: isCurrentlySelected
          ? prev.transportModes.filter(m => m !== modeId)
          : [...prev.transportModes, modeId]
      };
    });
  }, []);

  // ── System Event Handlers ────────────────────────────────────────────────────

  const handleSave = async () => {
    if (saving || !hasChanges) return;

    setSaving(true);
    try {
      const { data } = await axios.post('/api/preferences', preferences);
      const merged = normalizePreferences(data);
      setPreferences(merged);
      setOriginalPreferences(merged);
      setCachedData(cacheKey, merged);
      showToast('Preferences saved successfully!', 'success');
    } catch (error) {
      console.error('Save failed:', error);
      showToast('Failed to save preferences. Please check connection.', 'error');
    } finally {
      setSaving(false);
    }
  };



  const handleCancel = () => {
    setPreferences(originalPreferences);
    showToast('Changes discarded.', 'success');
  };

  // ── Render Helpers ───────────────────────────────────────────────────────────

  const treeCount = Math.floor(preferences.monthlyGoal / 20);

  if (loading) {
    return (
      <div className="pref-page">
        <div className="pref-shell" aria-busy="true" aria-label="Loading preferences">
          <div className="pref-skeleton">
            <span className="pref-sk pref-sk-title" />
            <span className="pref-sk pref-sk-sub" />
            <span className="pref-sk pref-sk-row" />
            <span className="pref-sk pref-sk-row" />
            <span className="pref-sk pref-sk-row" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pref-page">
      <div className="pref-shell">
        <header className="pref-head">
          <div className="pref-head-copy">
            <h1>How you move</h1>
            <p className="pref-sub">
              These choices steer the routes GreenRoute suggests - the modes it offers,
              the ground it keeps you on, and the carbon it helps you avoid.
            </p>
          </div>

          <p className="pref-head-summary">
            <span>{preferences.sustainabilityPriority}</span>
            <span>{preferences.transportModes.length} modes active</span>
            <span>{preferences.monthlyGoal} kg CO₂ / month</span>
          </p>
        </header>

        {toast.message && (
          <Toast message={toast.message} type={toast.type} onClose={handleCloseToast} />
        )}

        <Section
          title="Transport options"
          subtitle="Pick the ways you are willing to travel. At least one mode stays active."
        >
          <div className="pref-modes-grid">
            {TRANSPORT_MODES.map(mode => {
              const isSelected = preferences.transportModes.includes(mode.id);
              const isOnlySelected = isSelected && preferences.transportModes.length === 1;
              return (
                <TransportModeCard
                  key={mode.id}
                  mode={mode}
                  isSelected={isSelected}
                  isOnlySelected={isOnlySelected}
                  onToggle={() => handleTransportToggle(mode.id)}
                />
              );
            })}
          </div>
        </Section>

        <Section
          title="Route priorities"
          subtitle="Choose whether route results should favor lower emissions or shorter travel time."
        >
          <div className="pref-field">
            <h3 className="pref-field-title">Sustainability focus</h3>
            <RadioGroup
              name="priority"
              options={PRIORITY_OPTIONS}
              value={preferences.sustainabilityPriority}
              onChange={(val) => updatePreference('sustainabilityPriority', val)}
            />
          </div>
        </Section>

        <Section
          title="Comfort limits"
          subtitle="Walking and cycling routes beyond these limits are hidden from results."
        >
          <div className="pref-two-col">
            <RangeSlider
              label="Maximum walking distance"
              value={preferences.maxWalkingDistance}
              min={1}
              max={20}
              unit="km"
              onChange={(val) => updatePreference('maxWalkingDistance', val)}
              formatLabel={(val) => `about ${Math.round(val * 12)} min on foot`}
            />

            <RangeSlider
              label="Maximum cycling distance"
              value={preferences.maxCyclingDistance}
              min={1}
              max={50}
              unit="km"
              onChange={(val) => updatePreference('maxCyclingDistance', val)}
              formatLabel={(val) => `about ${Math.round(val * 3)} min riding`}
            />
          </div>
        </Section>

        <Section
          title="Home and work shortcuts"
          subtitle="Save map-based shortcuts from the Route Planner so locations include accurate coordinates."
        >
          <div className="pref-field">
            <p className="pref-home-work-note">Search for a place in the planner, then choose Set Home or Set Work. The saved shortcuts sync to your account and appear in future searches.</p>
            <button type="button" className="pref-btn-primary" onClick={() => navigate('/')}>Open Route Planner</button>
          </div>
        </Section>

        <Section
          title="Monthly target"
          subtitle="A carbon goal you can keep. The forest is the rough equivalent."
        >
          <div className="pref-goal-grid">
            <div className="pref-goal-control">
              <RangeSlider
                label="Monthly CO₂ reduction target"
                value={preferences.monthlyGoal}
                min={10}
                max={200}
                step={10}
                unit="kg"
                onChange={(val) => updatePreference('monthlyGoal', val)}
              />
              <p className="pref-goal-note">
                Track your saved carbon savings against this monthly target.
              </p>
            </div>

            <div className="pref-forest">
              <div className="pref-forest-head">
                <span className="pref-forest-title">Forest equivalent</span>
                <span className="pref-forest-count">
                  {treeCount > 0 ? `${treeCount} tree-years equivalent` : 'Under 1 tree-year equivalent'}
                </span>
              </div>

              <div className="pref-tree-row" aria-hidden="true">
                {treeCount > 0 ? (
                  Array.from({ length: treeCount }).map((_, idx) => (
                    <SingleTree key={idx} height={idx % 2 === 0 ? 44 : 36} delay={Math.min(idx * 0.04, 0.3)} />
                  ))
                ) : (
                  <SeedlingTree height={34} />
                )}
              </div>

              <p className="pref-forest-note">
                One mature tree absorbs roughly 20 kg of CO₂ a year.
              </p>
            </div>
          </div>
        </Section>
      </div>

      {hasChanges && (
        <div className="pref-savebar" role="region" aria-label="Unsaved preferences">
          <span className="pref-savebar-text">Unsaved changes</span>
          <div className="pref-savebar-actions">
            <button
              onClick={handleCancel}
              className="pref-btn-secondary"
              disabled={saving}
            >
              Discard
            </button>
            <button
              onClick={handleSave}
              className="pref-btn-primary"
              disabled={saving}
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Preferences;
