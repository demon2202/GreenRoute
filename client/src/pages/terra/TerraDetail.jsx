import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import TerraMapView from './TerraMapView';
import TerraAnalysis from './TerraAnalysis';
import { ModeGlyph, TerraIcon } from './Icons';
import { fmtDist, fmtDuration, weekdayShort, fmtSpeed } from './geo';
import { resolveMapStyle, setMapStyle } from '../../mapTheme';
import {
  renderStory, buildMapLayer, ensureFonts, loadImage, absoluteUrl,
  CARD_W, CARD_H, enabledStats,
} from './terraCanvas';

/**
 * ROAM journey detail - immersive: the user's real route map fills the whole
 * screen (map colours follow the user's preference) and the journey text is
 * laid over the map, exactly like the full-bleed recorder.
 */
export default function TerraDetail({ activityId, goHome, onEditStory }) {
  const [a, setA] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [mapColour, setMapColour] = useState(() => resolveMapStyle('terra'));
  const [videoUrl, setVideoUrl] = useState('');
  const [videoOpen, setVideoOpen] = useState(false);
  const mapApi = useRef(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setBusy(true);
      try {
        const { data } = await axios.get(`/api/terra/activities/${activityId}`);
        if (alive) {
          setA(data);
          // Open the map in the style saved on the story card, not whatever
          // the user's global preference happens to be (they can still toggle).
          setMapColour(data.mapStyle === 'dark' ? 'dark' : 'normal');
        }
      } catch {
        if (alive) setNotFound(true);
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => { alive = false; };
  }, [activityId]);

  useEffect(() => {
    // Only request the clip when the journey says one exists.
    if (!a) return undefined;
    if (!a.hasVideo) { setVideoUrl(''); return undefined; }
    let alive = true;
    let objectUrl = '';
    axios.get(`/api/terra/activities/${activityId}/video`, { responseType: 'blob' })
      .then(({ data }) => {
        if (!alive || !data?.size) return;
        objectUrl = URL.createObjectURL(data);
        setVideoUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activityId, a]);

  useEffect(() => {
    if (!videoOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setVideoOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [videoOpen]);

  const applyMapColour = async (v) => {
    setMapColour(v);
    setMapStyle(v); // persist preference (local + account)
    if (mapApi.current && mapApi.current.applyTheme) mapApi.current.applyTheme(v);
  };

  if (notFound) {
    return (
      <div className="terra-page">
        <div className="terra-empty"><b>Journey not found</b>It may have been deleted.<div style={{ marginTop: 12 }}><button className="terra-btn primary" onClick={goHome}>Back to ROAM</button></div></div>
      </div>
    );
  }
  if (!a) {
    return (
      <div className="terra-page terra-detail-page">
        {busy ? (
          <div className="terra-detail-skeleton" aria-busy="true" aria-label="Loading journey">
            <span className="terra-sk-kicker" />
            <span className="terra-sk-title" />
            <span className="terra-sk-sub" />
            <span className="terra-sk-block" />
          </div>
        ) : (
          <div className="terra-empty"><b>Nothing here</b>This journey could not be opened.</div>
        )}
      </div>
    );
  }

  const del = async () => {
    if (!window.confirm('Delete this journey permanently?')) return;
    setDeleting(true);
    try {
      await axios.delete(`/api/terra/activities/${a._id}`);
      goHome();
    } catch (e) {
      window.alert(e?.response?.data?.error || 'Delete failed.');
      setDeleting(false);
    }
  };

  // Strava-style share: render the exact story card (saved title, caption,
  // background and map colour) at 1080×1920, then use the native share sheet
  // when available and fall back to a PNG download.
  const shareCard = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await ensureFonts();
      const stats = enabledStats(a);
      const pins = {
        maxSpeedKmh: a.maxSpeedKmh,
        hasElevation: a.hasElevation,
        enableMax: stats.includes('maxSpeed'),
        enableElev: stats.includes('elevation'),
      };
      let bg = a.bg === 'photo' && a.photo ? 'photo' : 'map';
      let img = null;
      if (bg === 'photo') {
        try { img = await loadImage(absoluteUrl(a.photo)); } catch { bg = 'map'; }
      }
      const style = a.mapStyle === 'dark' ? 'dark' : 'normal';
      let mapLayer = null;
      if (bg === 'map') {
        mapLayer = await buildMapLayer(a.route || [], { style, kind: 'full', pins });
      }
      const canvas = document.createElement('canvas');
      canvas.width = CARD_W;
      canvas.height = CARD_H;
      await renderStory(canvas, a, { bg, mapStyle: style, mapLayer, img });
      const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('export_failed'))), 'image/png'));
      const file = new File([blob], `roam-${a._id}.png`, { type: 'image/png' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'ROAM journey',
          text: `${a.title || 'My journey'} - ${fmtDist(a.distanceKm)} km on GreenRoute`,
        });
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `roam-${(a.title || 'journey').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'journey'}.png`;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => { URL.revokeObjectURL(url); link.remove(); }, 4000);
      }
    } catch (e) {
      if (e && e.name !== 'AbortError') {
        console.error(e);
        window.alert('Could not create the share card. Please try again.');
      }
    } finally {
      setExporting(false);
    }
  };

  const stats = [
    { label: 'Distance', value: fmtDist(a.distanceKm), unit: 'km' },
    { label: 'Time', value: fmtDuration(a.durationSec), unit: '' },
    { label: 'Speed', value: fmtSpeed(a.avgSpeedKmh), unit: 'km/h' },
    { label: 'CO₂ saved', value: Number(a.co2SavedKg).toFixed(2), unit: 'kg' },
  ];
  if (a.hasElevation) stats.push({ label: 'Elev gain', value: `${Math.round(a.elevationGainM || 0)}`, unit: 'm' });
  stats.push({ label: 'Eco', value: `${a.ecoScore}`, unit: '/100' });

  return (
    <div className="terra-page terra-detail-immersive">
      <TerraMapView
        points={a.route || []}
        fit
        initialTheme={a.mapStyle}
        center={[a.route?.[0]?.lng || 0, a.route?.[0]?.lat || 0]}
        onReady={(h) => { mapApi.current = h; }}
      />

      {/* top-left heading - back button + title */}
      <div className="td-top">
        <div className="td-heading">
          <button className="td-pill" onClick={goHome}><TerraIcon name="back" size={15} /> Roam</button>
          <h1>{a.title || 'My Journey'}</h1>
          <div className="td-sub">
            <ModeGlyph mode={a.mode} /> {weekdayShort(a.startTime)} · real GPS track
          </div>
        </div>
        <div className="td-actions">
          <div className="map-theme-toggle static" role="group" aria-label="Map colours">
            <button className={mapColour === 'normal' ? 'active' : ''} onClick={() => applyMapColour('normal')} title="Standard map colours">
              <span className="mt-dot normal" />Colour
            </button>
            <button className={mapColour === 'dark' ? 'active' : ''} onClick={() => applyMapColour('dark')} title="Black map">
              <span className="mt-dot dark" />Black
            </button>
          </div>
          <button className="td-pill danger" onClick={del} disabled={deleting}>{deleting ? '…' : <><TerraIcon name="trash" size={14} /> Delete</>}</button>
        </div>
      </div>

      {/* bottom overlay: action buttons → divider → stat tiles */}
      <div className="td-bottom">
        {/* action row - centered above the stats */}
        <div className="td-bottom-actions">
          <button className="td-action-btn share" onClick={shareCard} disabled={exporting || deleting}>
            <TerraIcon name="share" size={14} /> {exporting ? 'Preparing…' : 'Share card'}
          </button>
          <button className="td-action-btn edit" onClick={() => onEditStory(a._id)} disabled={deleting}>
            <TerraIcon name="pen" size={14} /> Edit story
          </button>
          {videoUrl && (
            <button className="td-action-btn video" onClick={() => setVideoOpen(true)} disabled={deleting}>
              <TerraIcon name="play" size={14} /> Journey video
            </button>
          )}
        </div>

        {/* thin divider */}
        <div className="td-bottom-divider" />

        {/* stat tiles */}
        <div className="td-stats-row">
          {stats.map((s) => (
            <div className="td-stat" key={s.label}>
              <span className="td-stat-label">{s.label}</span>
              <span className="td-stat-value">{s.value}{s.unit ? <small> {s.unit}</small> : null}</span>
            </div>
          ))}
        </div>

        {/* ── Strava-style analysis sheet ──
            Collapsible per-km splits + elevation profile + moving time.
            Hidden by default so the immersive map stays the focus;
            tap "Analysis" to expand. */}
        {a && a.route && a.route.length > 1 && (
          <TerraAnalysis activity={a} />
        )}
      </div>

      {videoOpen && videoUrl && (
        <div className="td-video-overlay" role="dialog" aria-modal="true" aria-label="Journey video" onClick={() => setVideoOpen(false)}>
          <div className="td-video-panel" onClick={(e) => e.stopPropagation()}>
            <button className="td-video-close" onClick={() => setVideoOpen(false)} aria-label="Close video">
              <TerraIcon name="close" size={18} />
            </button>
            <div className="td-video-frame">
              <video src={videoUrl} controls autoPlay playsInline preload="metadata" />
              <div className="td-video-caption" aria-hidden="true">
                <strong>{a.title || 'ROAM journey'}</strong>
                {a.videoCaption && <span>{a.videoCaption}</span>}
              </div>
            </div>
            <p className="td-video-note">Overlay text is part of the card. Download a captioned copy from Edit story.</p>
          </div>
        </div>
      )}
    </div>
  );
}
