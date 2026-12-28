import React, { useState } from 'react';
import axios from 'axios';
import { readMapStyle, setMapStyle } from '../mapTheme';
import './Settings.css';

/* ── Minimal SVG marks ── */
const Icon = ({ name, size = 18 }) => {
  const icons = {
    user: (
      <>
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </>
    ),
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </>
    ),
    moon: (
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
    ),
    monitor: (
      <>
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <line x1="8" y1="21" x2="16" y2="21" />
        <line x1="12" y1="17" x2="12" y2="21" />
      </>
    ),
    map: (
      <>
        <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" />
        <path d="M9 3v15M15 6v15" />
      </>
    ),
    route: (
      <>
        <circle cx="6" cy="19" r="3" />
        <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
        <circle cx="18" cy="5" r="3" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </>
    ),
    chart: (
      <>
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </>
    ),
    medal: (
      <>
        <circle cx="12" cy="8" r="6" />
        <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
      </>
    ),
    save: (
      <>
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
        <polyline points="17 21 17 13 7 13 7 21" />
        <polyline points="7 3 7 8 15 8" />
      </>
    ),
  };

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {icons[name]}
    </svg>
  );
};

const THEME_CHOICES = [
  { id: 'light', label: 'Light', note: 'Clean and bright', icon: 'sun' },
  { id: 'dark', label: 'Dark', note: 'Easy on the eyes', icon: 'moon' },
  { id: 'auto', label: 'System', note: 'Match the OS setting', icon: 'monitor' },
];

const Settings = ({ user, theme, themeMode, onThemeChange, onUserUpdate }) => {
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  // Map colours are a user map preference, separate from the app light/dark theme.
  const [mapColour, setMapColour] = useState(() => readMapStyle() || 'normal');
  const chooseMapColour = async (v) => {
    setMapColour(v);
    await setMapStyle(v);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    try {
      const emailChanged = email.trim().toLowerCase() !== (user?.email || '').toLowerCase();
      const { data } = await axios.put('/api/profile', {
        displayName,
        email,
        ...(emailChanged ? { currentPassword } : {})
      });
      // An email change bumps tokenVersion server-side and returns a fresh
      // token for this device. Store it before updating React state so the
      // next API call cannot race ahead with the revoked token, and never
      // spread the token into the user object.
      const { token, ...profile } = data || {};
      if (token) {
        try { localStorage.setItem('gr_token', token); } catch { /* ignore storage errors */ }
      }
      if (data && onUserUpdate) onUserUpdate((current) => ({ ...current, ...profile }));
      if (data?.displayName) setDisplayName(data.displayName);
      if (data?.email) setEmail(data.email);
      setCurrentPassword('');
      setMsg('Profile updated successfully!');
      setTimeout(() => setMsg(''), 3500);
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to update profile');
      setTimeout(() => setMsg(''), 3500);
    } finally {
      setSaving(false);
    }
  };

  const initials = (user?.displayName || 'User')
    .split(' ')
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="settings-page">
      <div className="settings-shell">
        <header className="settings-head">
          <div>
            <h1>Settings</h1>
            <p className="settings-sub">
              Update your profile and choose how GreenRoute looks on this device.
            </p>
          </div>
        </header>

        {/* ── Profile ── */}
        <section className="settings-section">
          <div className="settings-section-intro">
            <h2>Profile</h2>
            <p>The name shown beside your standing. Your email stays private.</p>
          </div>

          <div className="settings-section-body settings-profile-layout">
            <form onSubmit={handleSaveProfile} className="settings-form">
              {msg && (
                <div
                  className={`settings-msg ${msg.includes('success') ? 'success' : 'error'}`}
                  role="status"
                >
                  {msg}
                </div>
              )}

              <div className="settings-form-row">
                <div className="settings-field">
                  <label htmlFor="settings-name">Display name</label>
                  <input
                    id="settings-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                  />
                </div>

                <div className="settings-field">
                  <label htmlFor="settings-email">Email address</label>
                  <input
                    id="settings-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
              </div>

              {email.trim().toLowerCase() !== (user?.email || '').toLowerCase() && (
                <div className="settings-field">
                  <label htmlFor="settings-current-password">Current password</label>
                  <input
                    id="settings-current-password"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Required to change email"
                    autoComplete="current-password"
                    required
                  />
                </div>
              )}

              <button type="submit" disabled={saving} className="settings-save">
                <Icon name="save" size={14} />
                {saving ? 'Saving…' : 'Save profile'}
              </button>
            </form>

            <aside className="settings-profile-card" aria-label="Profile preview">
              <p className="settings-profile-card-label">How you appear</p>
              <div className="settings-identity">
                <div className="settings-avatar">
                  {user?.image ? (
                    <img src={user.image} alt="" />
                  ) : (
                    <span aria-hidden="true">{initials}</span>
                  )}
                </div>
                <div className="settings-identity-copy">
                  <strong>{displayName || 'GreenRoute member'}</strong>
                  <span>{email || 'No email on file'}</span>
                </div>
              </div>
              <p className="settings-profile-note">
                Your name and avatar appear on leaderboards and saved routes. Your email stays private.
              </p>
            </aside>
          </div>
        </section>

        {/* ── Appearance ── */}
        <section className="settings-section">
          <div className="settings-section-intro">
            <h2>Appearance</h2>
            <p>Choose how the interface reads on this device. It applies immediately.</p>
          </div>

          <div className="settings-section-body">
            <div className="settings-theme-grid" role="group" aria-label="Interface theme">
              {THEME_CHOICES.map(choice => (
                <button
                  key={choice.id}
                  type="button"
                  className={`settings-theme ${themeMode === choice.id ? 'selected' : ''}`}
                  onClick={() => onThemeChange(choice.id)}
                  aria-pressed={themeMode === choice.id}
                >
                  <span className={`settings-theme-swatch ${choice.id}`} aria-hidden="true">
                    <span className="swatch-bar" />
                    <span className="swatch-panel" />
                  </span>
                  <span className="settings-theme-label">
                    <Icon name={choice.icon} size={14} />
                    {choice.label}
                  </span>
                  <span className="settings-theme-note">{choice.note}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ── Map colours ── */}
        <section className="settings-section">
          <div className="settings-section-intro">
            <h2>Map colours</h2>
            <p>Independent of the interface theme. Route Planner and ROAM remember this choice.</p>
          </div>

          <div className="settings-section-body">
            <div className="settings-theme-grid settings-map-grid" role="group" aria-label="Map colours">
              <button
                type="button"
                className={`settings-theme ${mapColour === 'normal' ? 'selected' : ''}`}
                onClick={() => chooseMapColour('normal')}
                aria-pressed={mapColour === 'normal'}
              >
                <span className="settings-theme-swatch map-normal" aria-hidden="true">
                  <span className="swatch-road" />
                </span>
                <span className="settings-theme-label">
                  <Icon name="map" size={14} />
                  Standard colours
                </span>
                <span className="settings-theme-note">The route-planner look</span>
              </button>

              <button
                type="button"
                className={`settings-theme ${mapColour === 'dark' ? 'selected' : ''}`}
                onClick={() => chooseMapColour('dark')}
                aria-pressed={mapColour === 'dark'}
              >
                <span className="settings-theme-swatch map-dark" aria-hidden="true">
                  <span className="swatch-road" />
                </span>
                <span className="settings-theme-label">
                  <Icon name="map" size={14} />
                  Black
                </span>
                <span className="settings-theme-note">A low-light map</span>
              </button>
            </div>

            <p className="settings-note">
              Until you choose, the Route Planner starts in standard colours and ROAM in black.
              You can also switch inside ROAM from the map screen.
            </p>
          </div>
        </section>

      </div>
    </div>
  );
};

export default Settings;
