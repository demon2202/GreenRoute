import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { renderStory, buildMapLayer, CARD_W, CARD_H, loadImage, absoluteUrl, serverPath, ensureFonts, enabledStats } from './terraCanvas';
import { fmtDist, fmtDuration, weekdayShort } from './geo';
import { resolveMapStyle } from '../../mapTheme';
import { TerraIcon } from './Icons';

const PREV_W = 540;
const PREV_H = 960;

function drawCoverFrame(ctx, video, width, height, title, caption) {
  const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
  const w = video.videoWidth * scale;
  const h = video.videoHeight * scale;
  ctx.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
  const gradient = ctx.createLinearGradient(0, height * 0.58, 0, height);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.78)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 12;
  ctx.font = '600 44px system-ui, sans-serif';
  ctx.fillText(String(title || 'ROAM journey').slice(0, 48), width / 2, height - 108);
  ctx.font = '400 30px system-ui, sans-serif';
  ctx.fillText(String(caption || '').slice(0, 90), width / 2, height - 58);
  ctx.shadowBlur = 0;
}

/* ── Bounded video-export helpers ──
   Seeking a paused video back to 0 can temporarily drop readyState below 2;
   waiting only for `loadeddata` never settles. Poll/listen briefly for any
   readiness event and always cap the wait so the export UI can recover. */
function withTimeout(promise, timeoutMs, code) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(code));
    }, timeoutMs);
    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function waitForVideoReady(video, timeoutMs = 8000) {
  if (video.readyState >= 2 && !video.seeking) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let poll = null;
    const onReady = () => {
      if (video.readyState >= 2) finish();
    };
    const onError = () => finish(new Error('video_load_error'));
    const events = [
      ['loadeddata', onReady], ['canplay', onReady], ['canplaythrough', onReady],
      ['seeked', onReady], ['playing', onReady], ['timeupdate', onReady], ['error', onError],
    ];
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (poll) clearInterval(poll);
      events.forEach(([name, handler]) => video.removeEventListener(name, handler));
    };
    const finish = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err); else resolve();
    };
    events.forEach(([name, handler]) => video.addEventListener(name, handler));
    timer = setTimeout(() => finish(new Error('video_ready_timeout')), timeoutMs);
    poll = setInterval(onReady, 100);
    onReady();
  });
}

function waitForVideoEnded(video, timeoutMs) {
  if (video.ended) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const onEnded = () => finish();
    const onError = () => finish(new Error('video_playback_error'));
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
    };
    const finish = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err); else resolve();
    };
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError);
    timer = setTimeout(() => finish(new Error('video_playback_timeout')), timeoutMs);
    if (video.ended) finish();
  });
}

const VIDEO_EXPORT_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

function pickVideoExportMimeType() {
  if (typeof window.MediaRecorder !== 'function') return '';
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return '';
  if (typeof window.MediaRecorder.isTypeSupported !== 'function') return 'video/webm';
  return VIDEO_EXPORT_MIME_TYPES.find((candidate) => window.MediaRecorder.isTypeSupported(candidate)) || '';
}

const STAT_CARD_DEFS = [
  { key: 'distance', label: 'Distance', format: (a) => `${fmtDist(a.distanceKm)} km` },
  { key: 'time', label: 'Time', format: (a) => fmtDuration(a.durationSec) },
  { key: 'avgSpeed', label: 'Speed', format: (a) => (Number(a.avgSpeedKmh) > 0 ? `${Number(a.avgSpeedKmh).toFixed(1)} km/h` : '-') },
  { key: 'maxSpeed', label: 'Max speed', format: (a) => (Number(a.maxSpeedKmh) > 0 ? `${Number(a.maxSpeedKmh).toFixed(1)} km/h` : '-'), only: (a) => Number(a.maxSpeedKmh) > 0 },
  { key: 'elevation', label: 'Elevation', format: (a) => (a.hasElevation ? `${Math.round(a.elevationGainM || 0)} m` : '-'), only: (a) => !!a.hasElevation },
  { key: 'eco', label: 'Eco score', format: (a) => `${a.ecoScore} · ${Number(a.co2SavedKg).toFixed(2)} kg CO₂` },
];

// Solid-colour backgrounds were removed from ROAM entirely (user directive) -
// a card is only ever a real map or a photo. Legacy 'black'/'color' values on
// older saved journeys read as the plain map card, so no solid colour can show.
function normBg(bg) {
  return bg === 'photo' ? 'photo' : 'map';
}

export default function TerraStory({ activityId, onDone, onOpenDetail, goHome }) {
  const [activity, setActivity] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [videoCaption, setVideoCaption] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoExporting, setVideoExporting] = useState(false);
  const [bg, setBg] = useState('map');
  const [mapStyle, setMapStyle] = useState('dark');
  const [stats, setStats] = useState(null); // ordered enabled keys
  const [photoUrl, setPhotoUrl] = useState(''); // persisted server path
  const [photoImg, setPhotoImg] = useState(null);
  const [mapLayer, setMapLayer] = useState(null); // full-card map (bg 'map')
  const [bandLayer, setBandLayer] = useState(null); // rounded band map
  const [mapBusy, setMapBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState('');
  const [mapFail, setMapFail] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);

  const prevRef = useRef(null);
  const videoRef = useRef(null);
  const fileRef = useRef(null);
  const videoFileRef = useRef(null);
  const cacheRef = useRef(new Map()); // layer key -> canvas
  const buildSeq = useRef(0);

  const toast = (msg, warn) => { setStatus(msg); setTimeout(() => setStatus(''), warn ? 6000 : 2600); };

  // Canvas text is painted into a bitmap, so wait for the webfonts before
  // drawing - otherwise the first paint uses the Georgia/system fallback and
  // the card looks soft until some unrelated state change forces a redraw.
  useEffect(() => {
    let alive = true;
    ensureFonts().then(() => { if (alive) setFontsReady(true); });
    return () => { alive = false; };
  }, []);

  // load activity
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await axios.get(`/api/terra/activities/${activityId}`);
        if (!alive) return;
        setActivity(data);
        setTitle(data.title || '');
        setCaption(data.caption || '');
        setVideoCaption(data.videoCaption || '');
        // Solid-colour cards were removed from ROAM: legacy 'black'/'color'
        // saved backgrounds open as the plain map card. Only Map or Photo remain.
        setBg(normBg(data.bg));
        // Card map colours are the USER preference (default black for ROAM);
        // a legacy 'light' value is never rendered white → normal colours.
        const ms = data.mapStyle === 'dark' || data.mapStyle === 'normal' ? data.mapStyle : resolveMapStyle('terra');
        setMapStyle(ms);
        setStats(enabledStats(data));
        setPhotoUrl(serverPath(data.photo));
        cacheRef.current.clear();
        setMapLayer(null);
        setBandLayer(null);
        setMapFail(false);
      } catch {
        if (alive) setNotFound(true);
      }
    })();
    return () => { alive = false; };
  }, [activityId]);

  useEffect(() => {
    // Wait for the journey document before asking for a clip: the detail
    // response tells us whether one exists, so a journey without video
    // never triggers a pointless 404.
    if (!activity) return undefined;
    if (!activity.hasVideo) { setVideoUrl(''); return undefined; }
    let alive = true;
    let objectUrl = '';
    setVideoUrl('');
    axios.get(`/api/terra/activities/${activityId}/video`, { responseType: 'blob' })
      .then(({ data }) => {
        if (!alive || !data?.size) return;
        objectUrl = URL.createObjectURL(data);
        setVideoUrl(objectUrl);
      })
      .catch(() => { if (alive) setVideoUrl(''); });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activityId, activity]);

  const pinsFor = useCallback((st) => ({
    enableMax: Array.isArray(st) && st.includes('maxSpeed'),
    enableElev: Array.isArray(st) && st.includes('elevation'),
  }), []);

  // Build map layer only for 'map' background. Photo mode draws the route
  // directly on the photo (no map tiles needed), so we skip building entirely.
  useEffect(() => {
    if (!activity || bg !== 'map') {
      setMapLayer(null);
      setMapBusy(false);
      return;
    }
    const st = stats || enabledStats(activity);
    const pinBits = (st.includes('maxSpeed') ? 'm' : '') + (st.includes('elevation') ? 'e' : '');
    const key = `${activity._id}:${mapStyle}:full:${pinBits}`;
    if (cacheRef.current.has(key)) {
      setMapLayer(cacheRef.current.get(key));
      return;
    }
    const seq = ++buildSeq.current;
    const pins = { maxSpeedKmh: activity.maxSpeedKmh, hasElevation: activity.hasElevation, ...pinsFor(st) };
    setMapFail(false);
    setMapBusy(true);
    const t = setTimeout(() => { if (buildSeq.current === seq) setMapBusy(false); }, 30000);
    buildMapLayer(activity.route || [], { style: mapStyle, kind: 'full', pins })
      .then((cnv) => {
        if (buildSeq.current !== seq) return;
        cacheRef.current.set(key, cnv);
        setMapLayer(cnv);
        setMapFail(Number(cnv.tileCount || 0) === 0);
      })
      .catch(() => { if (buildSeq.current === seq) setMapFail(true); })
      .finally(() => {
        clearTimeout(t);
        if (buildSeq.current === seq) setMapBusy(false);
      });
    // buildSeq.current is the latest build counter; the cleanup only clears
    // the busy flag when this effect is still the newest build.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { if (buildSeq.current === seq) setMapBusy(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity, bg, mapStyle, stats]);

  // load photo image whenever we should display one
  useEffect(() => {
    if (!activity || bg !== 'photo') return;
    const src = photoUrl || activity.photo;
    if (!src) { setPhotoImg(null); return; }
    let alive = true;
    loadImage(absoluteUrl(src))
      .then((img) => { if (alive) setPhotoImg(img); })
      .catch(() => { if (alive) setPhotoImg(null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoUrl, bg, activity]);

  // re-render preview
  useEffect(() => {
    if (!prevRef.current || !activity) return;
    const id = requestAnimationFrame(() => {
      const canvas = prevRef.current;
      // Match the backing store to the on-screen box at device pixel ratio.
      // A 324px bitmap stretched over ~300 CSS px (600 device px on retina)
      // was the main cause of the soft, smeared card text.
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const cssW = rect.width || PREV_W / 2;
      const targetW = Math.min(CARD_W, Math.max(PREV_W, Math.round(cssW * dpr)));
      const targetH = Math.round(targetW * (CARD_H / CARD_W));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      renderStory(canvas, activity, {
        bg, mapStyle, title, caption, stats: stats || undefined,
        mapLayer, bandLayer, img: photoImg,
      }).catch(() => {});
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity, title, caption, bg, mapStyle, mapLayer, bandLayer, photoImg, stats, fontsReady]);

  const ensureLayer = useCallback(async (kinds) => {
    if (!activity) return null;
    const st = stats || enabledStats(activity);
    const pinBits = (st.includes('maxSpeed') ? 'm' : '') + (st.includes('elevation') ? 'e' : '');
    const out = {};
    for (const kind of kinds) {
      const key = `${activity._id}:${mapStyle}:${kind}:${pinBits}`;
      let cnv = cacheRef.current.get(key);
      if (!cnv) {
        const pins = { maxSpeedKmh: activity.maxSpeedKmh, hasElevation: activity.hasElevation, ...pinsFor(st) };
        cnv = await buildMapLayer(activity.route || [], { style: mapStyle, kind, pins });
        cacheRef.current.set(key, cnv);
      }
      out[kind] = cnv;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity, mapStyle, stats]);

  const pickPhoto = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('Please choose an image file.', true); return; }
    setBg('photo');
    setPhotoBusy(true);
    const localUrl = URL.createObjectURL(file);
    loadImage(localUrl)
      .then((img) => { setPhotoImg(img); return img; })
      .catch(() => { setPhotoImg(null); toast('Could not read that image.', true); });
    const fd = new FormData();
    fd.append('photo', file);
    axios.post('/api/terra/media', fd, { timeout: 45000 })
      .then(({ data }) => {
        setPhotoUrl(serverPath(data.url));
        toast('Photo added - used as the story background.');
      })
      .catch(() => toast('Photo upload failed - image shows locally but may not persist.', true))
      .finally(() => setPhotoBusy(false));
  };

  const pickVideo = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const supported = ['video/mp4', 'video/webm', 'video/quicktime'];
    if (!supported.includes(file.type)) { toast('Choose an MP4, WebM, or MOV video.', true); return; }
    if (file.size > 12 * 1024 * 1024) { toast('Videos must be 12 MB or smaller.', true); return; }
    setVideoBusy(true);
    try {
      const form = new FormData();
      form.append('video', file);
      await axios.post(`/api/terra/activities/${activityId}/video`, form, { timeout: 90000 });
      const { data } = await axios.get(`/api/terra/activities/${activityId}/video`, { responseType: 'blob' });
      const nextUrl = URL.createObjectURL(data);
      setVideoUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        return nextUrl;
      });
      toast('Video added to this journey.');
    } catch (err) {
      toast(err.response?.data?.error || 'Video upload failed.', true);
    } finally {
      setVideoBusy(false);
    }
  };

  const removeVideo = async () => {
    try {
      await axios.delete(`/api/terra/activities/${activityId}/video`);
      setVideoUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        return '';
      });
      toast('Video removed.');
    } catch {
      toast('Could not remove the video.', true);
    }
  };

  const downloadCaptionedVideo = async () => {
    const video = videoRef.current;
    if (!videoUrl || !video) {
      toast('Add a video before downloading a captioned clip.', true);
      return;
    }
    const mimeType = pickVideoExportMimeType();
    if (!mimeType) {
      toast('Captioned video export is not supported in this browser.', true);
      return;
    }
    if (videoExporting) return;
    setVideoExporting(true);
    let frame = 0;
    let recorder = null;
    let stream = null;
    let sourceStream = null;
    const previousMuted = video.muted;
    try {
      video.pause();
      video.currentTime = 0;
      await waitForVideoReady(video, 8000);

      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1280;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas_unavailable');
      stream = canvas.captureStream(30);
      try {
        sourceStream = video.captureStream?.() || video.mozCaptureStream?.() || null;
        sourceStream?.getAudioTracks().forEach((track) => stream.addTrack(track));
      } catch (audioErr) {
        // Audio capture is optional; the captioned video still renders.
        console.warn('Video audio capture unavailable:', audioErr?.message);
      }
      recorder = new MediaRecorder(stream, { mimeType });
      const chunks = [];
      let recorderError = null;
      const done = new Promise((resolve) => {
        recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
        recorder.onerror = () => { recorderError = new Error('video_recording_failed'); };
        recorder.onstop = resolve;
      });
      const paint = () => {
        if (video.paused || video.ended) return;
        drawCoverFrame(ctx, video, canvas.width, canvas.height, title, videoCaption);
        frame = requestAnimationFrame(paint);
      };
      recorder.start(250);
      drawCoverFrame(ctx, video, canvas.width, canvas.height, title, videoCaption);
      try {
        await withTimeout(video.play(), 5000, 'video_play_timeout');
      } catch (playErr) {
        // Some headless/autoplay policies only allow muted playback.
        if (playErr && playErr.name === 'NotAllowedError' && !video.muted) {
          video.muted = true;
          await withTimeout(video.play(), 5000, 'video_play_timeout');
        } else {
          throw playErr;
        }
      }
      frame = requestAnimationFrame(paint);
      const durationMs = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration * 1000 + 4000
        : 12000;
      await waitForVideoEnded(video, Math.max(6000, Math.min(20000, durationMs)));
      if (recorderError) throw recorderError;
      if (recorder.state !== 'inactive') recorder.stop();
      await withTimeout(done, 5000, 'video_recorder_stop_timeout');
      if (recorderError) throw recorderError;
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size) throw new Error('video_export_empty');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `roam-${(title || 'journey').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webm`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Captioned WebM video downloaded.');
    } catch (err) {
      console.error('Video export failed:', err);
      toast('Could not render the video in this browser. You can still download the original clip.', true);
    } finally {
      cancelAnimationFrame(frame);
      if (recorder && recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* ignore */ }
      }
      try { stream?.getVideoTracks().forEach((track) => track.stop()); } catch { /* ignore */ }
      try { video.pause(); } catch { /* ignore */ }
      try { video.muted = previousMuted; } catch { /* ignore */ }
      setVideoExporting(false);
    }
  };

  const saveStory = async () => {
    if (bg === 'photo' && !photoUrl) {
      toast('Add a photo before saving a photo card.', true);
      return;
    }
    setSaving(true);
    try {
      const body = {
        title, caption, videoCaption,
        bg, // 'map' or 'photo' - solid colour was removed from ROAM
        mapStyle,
        cardStats: stats || enabledStats(activity),
      };
      // Only send `photo` when this card actually uses one. Sending '' while
      // saving a map card used to wipe the photo of an existing photo journey.
      if (bg === 'photo') body.photo = photoUrl;
      await axios.patch(`/api/terra/activities/${activityId}`, body);
      toast('Saved to your journeys');
    } catch (e) {
      toast(e?.response?.data?.error || 'Save failed.', true);
    } finally {
      setSaving(false);
    }
  };

  const doExport = useCallback(async () => {
    await ensureFonts();
    let readyBg = bg;
    let img = photoImg;
    if (readyBg === 'photo' && !img && photoUrl) {
      try { img = await loadImage(absoluteUrl(photoUrl)); } catch { img = null; }
    }
    if (readyBg === 'photo' && !img) readyBg = 'map'; // photo unavailable → plain map card
    // Photo mode: route is drawn directly on the photo - no map tiles needed
    let mapLayer = null;
    if (readyBg === 'map') {
      const layers = await ensureLayer(['full']);
      mapLayer = layers?.full || null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    await renderStory(canvas, activity, {
      bg: readyBg,
      mapStyle,
      title,
      caption,
      stats: stats || undefined,
      mapLayer,
      img: readyBg === 'photo' ? img : null,
    });
    return canvas;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity, bg, title, caption, photoUrl, photoImg, mapStyle, stats]);

  const downloadPNG = async () => {
    if (exporting || !activity) return;
    setExporting(true);
    try {
      const canvas = await doExport();
      const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('export_failed'))), 'image/png'));
      const slug = (title || 'roam').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'journey';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `roam-${slug}.png`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      toast('PNG downloaded (1080×1920)');
    } catch (e) {
      console.error(e);
      toast('Image export failed.', true);
    } finally {
      setExporting(false);
    }
  };

  const sharePNG = async () => {
    if (!activity) return;
    if (!navigator.share) { await downloadPNG(); return; }
    setExporting(true);
    try {
      const canvas = await doExport();
      const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('export_failed'))), 'image/png'));
      const file = new File([blob], `roam-${Date.now()}.png`, { type: 'image/png' });
      const shareData = { files: [file], title: 'ROAM journey', text: `${title || 'My journey'} - ${fmtDist(activity.distanceKm)} km on GreenRoute ROAM` };
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share(shareData);
        toast('Shared');
      } else {
        await downloadPNG();
      }
    } catch (e) {
      if (e && e.name !== 'AbortError') { console.error(e); toast('Share failed - image saved instead.', true); await downloadPNG(); }
    } finally {
      setExporting(false);
    }
  };

  const toggleStat = (key) => {
    setStats((prev) => {
      const cur = prev || enabledStats(activity);
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      return enabledStats({ cardStats: next }); // keep canonical order
    });
  };

  if (notFound) {
    return <div className="terra-page"><div className="terra-empty"><b>Journey not found</b>It may have been deleted.<div style={{ marginTop: 12 }}><button className="terra-btn primary" onClick={goHome}>Back to ROAM</button></div></div></div>;
  }
  if (!activity) {
    return (
      <div className="terra-page">
        <div className="terra-detail-skeleton" aria-busy="true" aria-label="Loading journey">
          <span className="terra-sk-kicker" />
          <span className="terra-sk-title" />
          <span className="terra-sk-sub" />
          <span className="terra-sk-block" />
        </div>
      </div>
    );
  }

  const st = stats || enabledStats(activity);
  const bgTitle = bg === 'map' ? (mapStyle === 'dark' ? 'Map · black' : 'Map · standard colours') : 'Your photo';

  return (
    <div className="terra-page">
      <header className="story-head">
        <div>
          <div className="terra-story-kicker"><TerraIcon name="leaf" size={13} /> Roam story</div>
          <h1 className="story-head-title">Make it yours</h1>
          <p className="story-head-meta">{weekdayShort(activity.startTime)} · {fmtDist(activity.distanceKm)} km · {fmtDuration(activity.durationSec)}</p>
        </div>
        <button className="terra-btn ghost" onClick={goHome}><TerraIcon name="back" size={16} /> Back</button>
      </header>

      <div className="terra-story-wrap">
        <div className="story-preview-box">
          <div className="story-preview-label">Live preview · 9:16</div>
          <div className="story-frame">
            <canvas ref={prevRef} width={PREV_W} height={PREV_H} />
            {(mapBusy || photoBusy) && (
              <div className="story-loading quiet">
                {mapBusy ? 'Preparing map' : 'Preparing photo'}
              </div>
            )}
            {!mapBusy && !photoBusy && mapFail && bg === 'map' && (
              <div className="story-loading warn">
                <span>Map tiles could not load from this device or network. Your route is still drawn on the card.</span>
              </div>
            )}
          </div>
          <div className="story-preview-note">This is exactly what you download and save - everything below updates it instantly.</div>
          {videoUrl && (
            <div className="story-video-preview">
              <div className="story-video-frame" style={{ position: 'relative', width: 'min(100%, 324px)', aspectRatio: '9 / 16', margin: '16px auto 0', overflow: 'hidden', borderRadius: 16, background: '#101512' }}>
                <video ref={videoRef} src={videoUrl} controls playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <div aria-hidden="true" style={{ position: 'absolute', inset: 'auto 0 42px', padding: '56px 18px 18px', background: 'linear-gradient(transparent, rgba(0,0,0,.78))', color: '#fff', textAlign: 'center', pointerEvents: 'none', textShadow: '0 1px 5px #000' }}>
                  <strong style={{ display: 'block', fontSize: 18 }}>{title || 'ROAM journey'}</strong>
                  {videoCaption && <span style={{ display: 'block', marginTop: 6, fontSize: 14 }}>{videoCaption}</span>}
                </div>
              </div>
              <p className="story-preview-note">The text overlay is included in the captioned WebM download. The original video stays unchanged.</p>
            </div>
          )}
        </div>

        <div className="story-panel">
          <h3>Background - {bgTitle}</h3>
          <div className="bg-options">
            <button className={`bg-option ${bg === 'map' ? 'active' : ''}`} onClick={() => setBg('map')}>
              <span className="swatch map"><span className="swatch-line" /></span><span>Map</span>
            </button>
            <button className={`bg-option ${bg === 'photo' ? 'active' : ''}`} onClick={() => fileRef.current?.click()}>
              <span className="swatch photo">{photoImg ? <img src={photoImg.src} alt="" /> : <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fff' }}><TerraIcon name="camera" size={22} /></span>}</span>
              <span>Photo</span>
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="terra-hidden" onChange={pickPhoto} />
          </div>

          {bg === 'map' && (
            <>
              <div className="map-style-row">
                <span className="map-style-label">Map colours</span>
                <div className="map-style-seg">
                  <button className={mapStyle === 'dark' ? 'active' : ''} onClick={() => setMapStyle('dark')} title="Black map"><span className="dot dark" /> Black</button>
                  <button className={mapStyle === 'normal' ? 'active' : ''} onClick={() => setMapStyle('normal')} title="Standard colour map (never white)"><span className="dot normal" /> Standard</button>
                </div>
              </div>
              {!mapBusy && <div className="terra-chip"><TerraIcon name="map" size={12} /> Your real GPS route drawn over the map</div>}
            </>
          )}

          {bg === 'photo' && <div className="terra-chip">Tap the Photo tile again to pick a different picture</div>}

          <hr className="story-divider" />
          <h3>Journey video</h3>
          <div className="story-field">
            <label htmlFor="roam-video">Add a clip <span style={{ fontWeight: 400 }}>(MP4, WebM, or MOV, up to 12 MB)</span></label>
            <input ref={videoFileRef} id="roam-video" type="file" accept="video/mp4,video/webm,video/quicktime" className="terra-hidden" onChange={pickVideo} />
            <div className="story-actions">
              <button type="button" className="terra-btn" onClick={() => videoFileRef.current?.click()} disabled={videoBusy}>
                {videoBusy ? 'Uploading video…' : videoUrl ? 'Replace video' : 'Add video'}
              </button>
              {videoUrl && <button type="button" className="terra-btn ghost" onClick={removeVideo} disabled={videoBusy}>Remove video</button>}
              {videoUrl && <button type="button" className="terra-btn primary" onClick={downloadCaptionedVideo} disabled={videoExporting}>{videoExporting ? 'Rendering video…' : 'Download captioned video'}</button>}
            </div>
            {videoUrl && (
              <>
                <label htmlFor="roam-video-caption">Text overlay on video</label>
                <textarea id="roam-video-caption" value={videoCaption} maxLength={120} onChange={(e) => setVideoCaption(e.target.value)} placeholder="Add a short line to appear over your clip" />
                <div className="char-count">{videoCaption.length}/120</div>
                <p className="story-field-hint">Saving the story saves this text. The captioned download is rendered on this device; it does not overwrite your original clip.</p>
              </>
            )}
          </div>

          <hr className="story-divider" />
          <div className="story-field">
            <label>Title</label>
            <input type="text" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Evening Ride" />
          </div>

          <div className="story-field">
            <label>Your words (shown on the card)</label>
            <textarea value={caption} maxLength={180} onChange={(e) => setCaption(e.target.value)} placeholder="Write something about this journey…" />
            <div className="char-count">{caption.length}/180</div>
          </div>

          <hr className="story-divider" />
          <div className="story-field">
            <label>Stats on the card - tap to show/hide</label>
            <p className="story-field-hint">Distance, Time &amp; Speed are on by default. Switch on Max speed or Elevation to also pin the exact spot onto the route map.</p>
            <div className="terra-stat-grid">
              {STAT_CARD_DEFS.filter((d) => !d.only || d.only(activity)).map((d) => {
                const on = st.includes(d.key);
                return (
                  <button key={d.key} type="button" className={`stat-toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggleStat(d.key)}>
                    <span className="stat-toggle-name">{d.label}</span>
                    <span className="stat-toggle-val">{d.format(activity)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <hr className="story-divider" />
          <div className="story-actions">
            <button className="terra-btn" onClick={saveStory} disabled={saving}>{saving ? 'Saving…' : <><TerraIcon name="leaf" size={15} /> Save to journeys</>}</button>
            <button className="terra-btn primary" onClick={downloadPNG} disabled={exporting}>
              {exporting ? 'Rendering…' : <><TerraIcon name="download" size={15} /> Download PNG</>}
            </button>
            <button className="terra-btn" onClick={sharePNG} disabled={exporting}><TerraIcon name="share" size={15} /> Share</button>
            <button className="terra-btn ghost" onClick={() => onOpenDetail(activityId)}><TerraIcon name="eye" size={15} /> Open full journey</button>
          </div>
          <div className="record-note" style={{ textAlign: 'left' }}>PNG is exported at exactly 1080 × 1920 (9:16) and matches the preview above.</div>
        </div>
      </div>

      {status && <div className="terra-toast">{status}</div>}
    </div>
  );
}
