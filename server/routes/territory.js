const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Territory = require('../models/Territory');
const TerritoryAttack = require('../models/TerritoryAttack');
const Notification = require('../models/Notification');
const User = require('../models/User');
const TerritoryActivity = require('../models/TerritoryActivity');
const TerritoryTrack = require('../models/TerritoryTrack');
const { ensureAuth } = require('../middleware/auth');
const { boundaryToShape } = require('../utils/territoryShape');

// Shared pace limit (km/h): C-02 attack laps and C-01 claim timing both use this.
const MAX_SPEED_KMH = 15;
// C-01: server-owned track evidence and claim gate tolerances.
const TRACK_TTL_SECONDS = 2 * 60 * 60;
const TRACK_MAX_POINTS_PER_USER = 2000;
const TRACK_MIN_INTERVAL_MS = 3 * 1000;
const TRACK_MIN_DISTANCE_M = 3;
const TRACK_MAX_AGE_MS = 30000;
const MIN_TRACK_POINTS = 8;
const COVERAGE_MIN = 0.70;
const COVERAGE_SAMPLE_M = 25;
const COVERAGE_TOLERANCE_M = 40;
const NEW_ACCOUNT_HOURS = 24;
const NEW_ACCOUNT_DAILY = 2;
const DAILY_CAP = 10;
// Claim caps count captures in a rolling 24-hour window, not the UTC calendar day.
const CLAIM_CAP_WINDOW_MS = 24 * 60 * 60 * 1000;
// Existing /track pairwise sanity limits.
const TRACK_TELEPORT_KMH = 120;
const TRACK_TELEPORT_MIN_M = 50;
const TRACK_PAIR_MAX_KMH = 45;
const TRACK_PAIR_MAX_MIN_M = 30;

// Parse a "south,west,north,east" bounds query into a safe Mongo $box filter.
// Omitted bounds intentionally mean "no filter" (global view). Any supplied
// bounds value that is malformed, out of range, inverted, antimeridian-crossing,
// or world-spanning is rejected with 400 instead of silently falling back to a
// global scan.
const BOUNDS_ERROR = 'Invalid bounds. Use south,west,north,east within valid latitude/longitude ranges.';

function parseBounds(bounds) {
    if (bounds === undefined) return { box: null };
    if (typeof bounds !== 'string') return { error: BOUNDS_ERROR };

    const raw = bounds.trim();
    if (!raw) return { error: BOUNDS_ERROR };
    const tokens = raw.split(',').map((part) => part.trim());
    if (tokens.length !== 4 || tokens.some((part) => part === '')) return { error: BOUNDS_ERROR };

    const parts = tokens.map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return { error: BOUNDS_ERROR };

    let [south, west, north, east] = parts;
    if (south < -90 || north > 90 || south >= north) return { error: BOUNDS_ERROR };

    // Unwrap longitudes that Mapbox reports beyond ±180.
    west = ((west + 540) % 360) - 180;
    east = ((east + 540) % 360) - 180;

    // Antimeridian-crossing or world-spanning views are not a single $box.
    if (east <= west || east - west >= 340) return { error: BOUNDS_ERROR };

    return { box: [[west, south], [east, north]] };
}

// Dynamic defense level calculation and decay logic
function updateCellDefenseAndDecay(territory) {
    const now = new Date();
    const daysSinceCaptured = (now - territory.createdAt) / (1000 * 60 * 60 * 24);
    const daysSinceLastVisited = (now - (territory.lastVisitedAt || territory.createdAt)) / (1000 * 60 * 60 * 24);
    
    // Maintenance progression
    let baseLevel = 1;
    if (daysSinceCaptured >= 120) baseLevel = 5;
    else if (daysSinceCaptured >= 60) baseLevel = 4;
    else if (daysSinceCaptured >= 30) baseLevel = 3;
    else if (daysSinceCaptured >= 7) baseLevel = 2;
    
    // Inactivity decay
    let decay = 0;
    if (daysSinceLastVisited >= 30) decay = 2;
    else if (daysSinceLastVisited >= 14) decay = 1;
    
    territory.defenseLevel = Math.max(1, Math.min(5, baseLevel - decay));
    return territory;
}

// Calculate distance between two coordinates in meters
function getOrthoDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // meters
    const phi1 = lat1 * Math.PI / 180;
    const phi2 = lat2 * Math.PI / 180;
    const dPhi = (lat2 - lat1) * Math.PI / 180;
    const dLambda = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
              Math.cos(phi1) * Math.cos(phi2) *
              Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

// C-02 helpers: distance to polygon boundary, server-track freshness, lap timing.
function getPointToSegmentDistanceMeters(lat, lng, aLng, aLat, bLng, bLat) {
    const mPerLat = 111320;
    const mPerLng = 111320 * Math.cos(lat * Math.PI / 180);
    const ax = (aLng - lng) * mPerLng;
    const ay = (aLat - lat) * mPerLat;
    const bx = (bLng - lng) * mPerLng;
    const by = (bLat - lat) * mPerLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 0 ? -(ax * dx + ay * dy) / lenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = ax + t * dx;
    const py = ay + t * dy;
    return Math.sqrt(px * px + py * py);
}

function distanceToBoundaryMeters(lat, lng, boundary) {
    if (!Array.isArray(boundary) || boundary.length < 2) return Infinity;
    const first = boundary[0];
    const last = boundary[boundary.length - 1];
    const isClosed = Array.isArray(first) && Array.isArray(last) &&
        Number(first[0]) === Number(last[0]) && Number(first[1]) === Number(last[1]);
    const segCount = isClosed ? boundary.length - 1 : boundary.length;
    let minDist = Infinity;
    for (let i = 0; i < segCount; i++) {
        const a = boundary[i];
        const b = boundary[(i + 1) % boundary.length];
        if (!Array.isArray(a) || !Array.isArray(b)) continue;
        const aLng = Number(a[0]), aLat = Number(a[1]);
        const bLng = Number(b[0]), bLat = Number(b[1]);
        if (![aLng, aLat, bLng, bLat].every(Number.isFinite)) continue;
        const d = getPointToSegmentDistanceMeters(lat, lng, aLng, aLat, bLng, bLat);
        if (d < minDist) minDist = d;
    }
    return minDist;
}

async function getLatestServerTrackPoint(userId) {
    const point = await TerritoryTrack.findOne({ userId })
        .sort({ timestamp: -1 })
        .select('lat lng timestamp')
        .lean();
    if (!point) return null;
    const lat = Number(point.lat);
    const lng = Number(point.lng);
    const timestamp = new Date(point.timestamp);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !Number.isNaN(timestamp.getTime())) {
        return { lat, lng, timestamp };
    }
    return null;
}

async function checkTrackEvidenceAtPerimeter(userId, territory, nowMs = Date.now()) {
    const point = await getLatestServerTrackPoint(userId);
    if (!point) {
        return {
            ok: false,
            error: 'No recent GPS tracking found. Turn on GPS tracking near the territory perimeter and try again.'
        };
    }
    const ageMs = nowMs - point.timestamp.getTime();
    if (!Number.isFinite(ageMs) || ageMs < -5000 || ageMs > TRACK_MAX_AGE_MS) {
        return {
            ok: false,
            error: 'Your last tracked GPS fix is too old. Keep GPS tracking on and try again.'
        };
    }
    const distanceM = distanceToBoundaryMeters(point.lat, point.lng, territory.boundary);
    if (!Number.isFinite(distanceM)) {
        return { ok: false, error: 'Unable to verify your position near the territory perimeter.' };
    }
    if (distanceM > COVERAGE_TOLERANCE_M) {
        return {
            ok: false,
            error: `You must be within ${COVERAGE_TOLERANCE_M} m of the territory perimeter.`
        };
    }
    return { ok: true, distanceM, point };
}

// C-01: write one server-stamped track point as an independent insert. The
// User document is never saved here, so concurrent duplicate watchPosition
// callbacks can no longer hit a Mongoose version race on the shared document.
async function recordServerTrackPoint(userId, lat, lng) {
    const latNum = parseFloat(lat);
    const lngNum = parseFloat(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum) ||
        latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) {
        throw new Error('Location data appears invalid.');
    }

    const now = new Date();
    const nowMs = now.getTime();
    const latest = await TerritoryTrack.findOne({ userId })
        .sort({ timestamp: -1 })
        .select('lat lng timestamp')
        .lean();

    if (latest) {
        const latestMs = new Date(latest.timestamp).getTime();
        const distance = getOrthoDistance(Number(latest.lat), Number(latest.lng), latNum, lngNum);
        const timeDiff = (nowMs - latestMs) / 1000;
        if (timeDiff > 0) {
            const speedKmh = (distance / timeDiff) * 3.6;
            if (speedKmh > TRACK_TELEPORT_KMH && distance > TRACK_TELEPORT_MIN_M) {
                throw new Error(`GPS jump detected. Speed too high (${speedKmh.toFixed(1)} km/h). Teleporting is not allowed.`);
            }
            if (speedKmh > TRACK_PAIR_MAX_KMH && distance > TRACK_PAIR_MAX_MIN_M) {
                throw new Error(`Movement speed is too fast (${speedKmh.toFixed(1)} km/h). Claims are only allowed while walking, running, or cycling.`);
            }
        }
        // Skip near-duplicate fixes: under ~3 s AND under ~3 m from the last stored point.
        const elapsedSinceLastMs = nowMs - latestMs;
        if (elapsedSinceLastMs < TRACK_MIN_INTERVAL_MS && distance < TRACK_MIN_DISTANCE_M) {
            return { skipped: true };
        }
    }

    const count = await TerritoryTrack.countDocuments({ userId });
    if (count >= TRACK_MAX_POINTS_PER_USER) {
        const excess = count - TRACK_MAX_POINTS_PER_USER + 1;
        const oldest = await TerritoryTrack.find({ userId })
            .sort({ timestamp: 1 })
            .limit(excess)
            .select('_id')
            .lean();
        if (oldest.length) {
            await TerritoryTrack.deleteMany({ _id: { $in: oldest.map((doc) => doc._id) } });
        }
    }

    await TerritoryTrack.create({ userId, lat: latNum, lng: lngNum, timestamp: now });
    return { skipped: false, point: { lat: latNum, lng: lngNum, timestamp: now } };
}

// C-01: sample the closed boundary ring every COVERAGE_SAMPLE_M meters.
function sampleBoundaryPoints(boundary, stepMeters) {
    if (!Array.isArray(boundary) || boundary.length < 4) return [];
    const first = boundary[0];
    const last = boundary[boundary.length - 1];
    const isClosed = Array.isArray(first) && Array.isArray(last) &&
        Number(first[0]) === Number(last[0]) && Number(first[1]) === Number(last[1]);
    const ring = isClosed ? boundary.slice(0, -1) : boundary.slice();
    if (ring.length < 3) return [];

    const segments = [];
    let total = 0;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        if (!Array.isArray(a) || !Array.isArray(b)) continue;
        const aLng = Number(a[0]), aLat = Number(a[1]);
        const bLng = Number(b[0]), bLat = Number(b[1]);
        if (![aLng, aLat, bLng, bLat].every(Number.isFinite)) continue;
        const len = getOrthoDistance(aLat, aLng, bLat, bLng);
        if (len <= 0) continue;
        segments.push({ aLng, aLat, bLng, bLat, len, start: total });
        total += len;
    }
    if (total <= 0) return [];

    const step = Number.isFinite(stepMeters) && stepMeters > 0 ? stepMeters : total;
    const samples = [];
    for (let d = 0; d < total - 1e-6; d += step) {
        let seg = segments[segments.length - 1];
        for (let i = 0; i < segments.length; i++) {
            if (d < segments[i].start + segments[i].len) {
                seg = segments[i];
                break;
            }
        }
        const t = seg.len > 0 ? (d - seg.start) / seg.len : 0;
        samples.push({
            lat: seg.aLat + (seg.bLat - seg.aLat) * t,
            lng: seg.aLng + (seg.bLng - seg.aLng) * t
        });
    }
    return samples;
}

function buildClaimRejection(status, reason, error, numbers = {}) {
    return { ok: false, status, body: { error, reason, ...numbers } };
}

// C-01 claim proof: evaluate only server-stamped track points from the TTL
// window. Client-supplied lat/lng/path are never used as evidence.
async function checkClaimTrackEvidence(userId, boundary, perimeterKm, nowMs, session = null) {
    const windowStart = new Date(nowMs - TRACK_TTL_SECONDS * 1000);
    const query = TerritoryTrack.find({
        userId,
        timestamp: { $gte: windowStart, $lte: new Date(nowMs) }
    }).sort({ timestamp: 1 }).select('lat lng timestamp').lean();
    if (session) query.session(session);
    const points = await query;

    if (points.length < MIN_TRACK_POINTS) {
        return buildClaimRejection(
            400, 'TOO_FEW_POINTS',
            'Not enough tracked movement to verify this claim. Keep GPS tracking on, walk the full outline, and try again.',
            { points: points.length, required: MIN_TRACK_POINTS }
        );
    }

    const latestMs = new Date(points[points.length - 1].timestamp).getTime();
    const ageMs = nowMs - latestMs;
    if (!Number.isFinite(ageMs) || ageMs > TRACK_MAX_AGE_MS) {
        return buildClaimRejection(
            400, 'STALE_TRACK',
            'Your last tracked GPS fix is too old. Keep GPS tracking on and try again.',
            {
                ageSec: Number.isFinite(ageMs) ? Number((ageMs / 1000).toFixed(1)) : null,
                maxAgeSec: TRACK_MAX_AGE_MS / 1000
            }
        );
    }

    const samples = sampleBoundaryPoints(boundary, COVERAGE_SAMPLE_M);
    if (!samples.length) {
        return buildClaimRejection(
            400, 'COVERAGE_LOW',
            'Unable to verify your walked path against the territory outline.',
            { coverage: 0, required: COVERAGE_MIN }
        );
    }

    let covered = 0;
    for (const sample of samples) {
        let hit = false;
        for (const point of points) {
            const distance = getOrthoDistance(sample.lat, sample.lng, Number(point.lat), Number(point.lng));
            if (distance <= COVERAGE_TOLERANCE_M) {
                hit = true;
                break;
            }
        }
        if (hit) covered += 1;
    }
    const coverage = covered / samples.length;
    const coverageRounded = Number(coverage.toFixed(2));
    if (coverage < COVERAGE_MIN) {
        const pct = Math.round(coverage * 100);
        const requiredPct = Math.round(COVERAGE_MIN * 100);
        return buildClaimRejection(
            400, 'COVERAGE_LOW',
            `Your tracked walk covered ${pct}% of the outline (${requiredPct}% required). Walk the full boundary with GPS on and try again.`,
            { coverage: coverageRounded, required: COVERAGE_MIN }
        );
    }

    const matching = points.filter((point) =>
        distanceToBoundaryMeters(Number(point.lat), Number(point.lng), boundary) <= COVERAGE_TOLERANCE_M
    );
    const firstMs = matching.length ? new Date(matching[0].timestamp).getTime() : null;
    const lastMs = matching.length ? new Date(matching[matching.length - 1].timestamp).getTime() : null;
    const elapsedMs = firstMs !== null && lastMs !== null ? Math.max(0, lastMs - firstMs) : 0;
    const requiredMs = (Number(perimeterKm) / MAX_SPEED_KMH) * 3600 * 1000;
    if (!Number.isFinite(requiredMs) || elapsedMs < requiredMs) {
        return buildClaimRejection(
            400, 'TOO_FAST',
            `That loop was too fast to verify. Walk the outline at a normal pace (${MAX_SPEED_KMH} km/h max) and try again.`,
            {
                elapsedSec: Number((elapsedMs / 1000).toFixed(1)),
                requiredSec: Math.ceil((Number.isFinite(requiredMs) ? requiredMs : 0) / 1000)
            }
        );
    }

    return {
        ok: true,
        points: points.length,
        coverage: coverageRounded,
        elapsedSec: Number((elapsedMs / 1000).toFixed(1)),
        requiredSec: Math.ceil(requiredMs / 1000)
    };
}

async function checkDailyClaimCap(user, nowMs, session = null) {
    const createdMs = user.createdAt ? new Date(user.createdAt).getTime() : 0;
    const isNewAccount = Number.isFinite(createdMs) && createdMs > 0 &&
        (nowMs - createdMs) < NEW_ACCOUNT_HOURS * 60 * 60 * 1000;
    const limit = isNewAccount ? NEW_ACCOUNT_DAILY : DAILY_CAP;
    // Rolling 24-hour window: captures older than this no longer count even
    // if they happened on the current UTC calendar day.
    const windowStart = new Date(nowMs - CLAIM_CAP_WINDOW_MS);
    const query = TerritoryActivity.countDocuments({
        userId: user._id,
        type: 'capture',
        createdAt: { $gt: windowStart, $lte: new Date(nowMs) }
    });
    if (session) query.session(session);
    const used = await query;
    if (used >= limit) {
        return {
            ok: false,
            status: 429,
            body: {
                error: isNewAccount
                    ? `New accounts can claim up to ${NEW_ACCOUNT_DAILY} territories in a rolling 24-hour window. Try again once an earlier claim is more than 24 hours old.`
                    : `Territory claim limit reached (${DAILY_CAP} per rolling 24 hours). Try again once an earlier claim is more than 24 hours old.`,
                reason: 'DAILY_CAP',
                limit,
                used,
                scope: isNewAccount ? 'new_account' : 'daily'
            }
        };
    }
    return { ok: true, used, limit, scope: isNewAccount ? 'new_account' : 'daily' };
}

function logClaimRejection(userId, rejection) {
    const { reason, error, ...numbers } = rejection.body || {};
    console.warn('[claim rejected]', JSON.stringify({ userId: String(userId), reason, ...numbers }));
}

function getTerritoryPerimeterKm(territory) {
    const stored = Number(territory?.perimeter);
    if (Number.isFinite(stored) && stored > 0) return stored;
    if (Array.isArray(territory?.boundary)) {
        const computed = calculateAreaAndPerimeter(territory.boundary);
        if (Number.isFinite(computed.perimeter) && computed.perimeter > 0) return computed.perimeter;
    }
    return 0;
}

function getMinLapMsForTerritory(territory) {
    return (getTerritoryPerimeterKm(territory) / MAX_SPEED_KMH) * 3600 * 1000;
}

// Anchor for the next lap's minimum-time check: server startedAt before the
// first accepted lap, server lastLapAt for every later lap. Legacy docs without
// the explicit fields fall back to createdAt/updatedAt.
function getAttackAnchorTimeMs(attack) {
    if (attack.lastLapAt) {
        const t = new Date(attack.lastLapAt).getTime();
        if (Number.isFinite(t)) return t;
    }
    if ((Number(attack.lapsCompleted) || 0) > 0) {
        const t = new Date(attack.updatedAt || attack.createdAt).getTime();
        if (Number.isFinite(t)) return t;
    }
    const started = new Date(attack.startedAt || attack.createdAt).getTime();
    return Number.isFinite(started) ? started : Date.now();
}

function buildLapTiming(attack, minLapMs, nowMs = Date.now()) {
    const earliestLapMs = getAttackAnchorTimeMs(attack) + minLapMs;
    const remainingMs = Math.max(0, earliestLapMs - nowMs);
    return {
        earliestLapAt: new Date(earliestLapMs),
        retryAfterSec: Math.ceil(remainingMs / 1000)
    };
}

function isRetryableLapTransactionError(err) {
    if (!err) return false;
    const transientLabel = typeof err.hasErrorLabel === 'function' && err.hasErrorLabel('TransientTransactionError');
    return err.code === 112 || err.code === 251 || transientLabel;
}

// Geometry helper: Ray-casting Point-in-Polygon
function isPointInPolygon(point, polygon) {
    const x = point[0], y = point[1];
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i][0], yi = polygon[i][1];
        const xj = polygon[j][0], yj = polygon[j][1];
        
        const intersect = ((yi > y) !== (yj > y))
            && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

// Geometry helper: Bounding box of a polygon
function getBoundingBox(polygon) {
    let minLng = Infinity, maxLng = -Infinity;
    let minLat = Infinity, maxLat = -Infinity;
    polygon.forEach(coord => {
        const [lng, lat] = coord;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
    });
    return { minLng, maxLng, minLat, maxLat };
}

// Geometry helper: Bounding box overlap
function boxesIntersect(box1, box2) {
    return (box1.minLng <= box2.maxLng && box1.maxLng >= box2.minLng &&
            box1.minLat <= box2.maxLat && box1.maxLat >= box2.minLat);
}

// Geometry helper: Line segment intersection check
function lineSegmentsIntersect(p1, q1, p2, q2) {
    function ccw(A, B, C) {
        return (C[1] - A[1]) * (B[0] - A[0]) > (B[1] - A[1]) * (C[0] - A[0]);
    }
    return ccw(p1, p2, q2) !== ccw(q1, p2, q2) && ccw(p1, q1, p2) !== ccw(p1, q1, q2);
}

// Geometry helper: Check if two polygons overlap
function polygonsIntersect(poly1, poly2) {
    for (let i = 0; i < poly1.length - 1; i++) {
        for (let j = 0; j < poly2.length - 1; j++) {
            if (lineSegmentsIntersect(poly1[i], poly1[i+1], poly2[j], poly2[j+1])) {
                return true;
            }
        }
    }
    if (isPointInPolygon(poly1[0], poly2)) return true;
    if (isPointInPolygon(poly2[0], poly1)) return true;
    return false;
}

// Geometry helper: Self-intersection validation
function isSelfIntersecting(polygon) {
    if (polygon.length < 4) return false;
    for (let i = 0; i < polygon.length - 1; i++) {
        for (let j = i + 2; j < polygon.length - 1; j++) {
            if (i === 0 && j === polygon.length - 2) continue;
            if (lineSegmentsIntersect(polygon[i], polygon[i+1], polygon[j], polygon[j+1])) {
                return true;
            }
        }
    }
    return false;
}

// Geometry helper: Local origin projected Shoelace area and perimeter calculation
function calculateAreaAndPerimeter(boundary) {
    if (boundary.length < 4) return { area: 0, perimeter: 0 };
    
    let perimeter = 0;
    let area = 0;
    
    const originLng = boundary[0][0];
    const originLat = boundary[0][1];
    
    const latToKm = 111.32;
    const lngToKm = 111.32 * Math.cos(originLat * Math.PI / 180);
    
    const projectedPoints = boundary.map(coord => [
        (coord[0] - originLng) * lngToKm, // x in km
        (coord[1] - originLat) * latToKm  // y in km
    ]);
    
    for (let i = 0; i < boundary.length - 1; i++) {
        const p1 = projectedPoints[i];
        const p2 = projectedPoints[i+1];
        
        area += (p1[0] * p2[1]) - (p2[0] * p1[1]);
        
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        perimeter += Math.sqrt(dx * dx + dy * dy);
    }
    
    area = Math.abs(area) / 2; // in km²
    
    return { area, perimeter };
}

/* Refresh area + empire score AFTER the claim/attack transaction commits.
   The GPS tracker inserts independent track points and only updates lastCoords
   atomically, but touching user stats inside the transaction would still
   contend on the same user document. $inc keeps counters atomic; area is
   recomputed from the committed territories. */
async function refreshUserTerritoryStats(userId) {
    try {
        const owned = await Territory.find({ owner: userId }).select('area').lean();
        const areaOwned = parseFloat(
            owned.reduce((sum, t) => sum + (Number(t.area) || 0), 0).toFixed(4)
        );
        const fresh = await User.findById(userId).select('territoryStats').lean();
        const stats = fresh?.territoryStats || {};
        const empireScore = Math.round(
            (areaOwned * 15) +
            ((stats.successfulCaptures || 0) * 5) +
            ((stats.successfulDefenses || 0) * 3) +
            ((stats.longestStreak || 0) * 10)
        );
        await User.updateOne(
            { _id: userId },
            { $set: { 'territoryStats.areaOwned': areaOwned, 'territoryStats.empireScore': empireScore } }
        );
    } catch (err) {
        console.error('[territory stats]', err.message);
    }
}

// GET /api/territory/territories - Retrieve visible territories in viewport
router.get('/territories', ensureAuth, async (req, res) => {
    try {
        const parsedBounds = parseBounds(req.query.bounds);
        if (parsedBounds.error) return res.status(400).json({ error: parsedBounds.error });
        const { box } = parsedBounds;
        let query = {};
        if (box) {
            query.location = { $geoWithin: { $box: box } };
        }

        const list = await Territory.find(query)
            .populate('owner', 'displayName image')
            .sort({ createdAt: -1 })
            .limit(box ? 500 : 1200)
            .lean();

        // Dynamically compute/update defense level and return formatting
        const processed = list.map(t => {
            const updated = updateCellDefenseAndDecay(t);
            return {
                ...updated,
                cellId: t._id.toString(), // Keep cellId for client-side drawing fallback mapping
                ownerName: t.owner?.displayName || 'Unknown',
                ownerImage: t.owner?.image || ''
            };
        });

        res.json({ cells: processed });
    } catch (err) {
        console.error('[territory fetch error]', err);
        res.status(500).json({ error: 'Failed to fetch territories.' });
    }
});

// GET /api/territory/notifications - Retrieve user alerts
router.get('/notifications', ensureAuth, async (req, res) => {
    try {
        const list = await Notification.find({ userId: req.user.id })
            .sort({ createdAt: -1 })
            .limit(30)
            .lean();
        res.json(list);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch notifications' });
    }
});

// POST /api/territory/notifications/read - Mark user alerts as read
router.post('/notifications/read', ensureAuth, async (req, res) => {
    try {
        await Notification.updateMany({ userId: req.user.id, read: false }, { read: true });
        res.json({ message: 'Notifications marked as read' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to clear notification alerts' });
    }
});

// POST /api/territory/track - Update user location and log server-stamped track evidence
router.post('/track', ensureAuth, async (req, res) => {
    const { lat, lng } = req.body || {};
    if (lat === undefined || lng === undefined) {
        return res.status(400).json({ error: 'Coordinates are required.' });
    }

    try {
        const result = await recordServerTrackPoint(req.user.id, lat, lng);
        if (!result.skipped) {
            // Atomic single-field update; no shared document save/version check.
            await User.updateOne(
                { _id: req.user.id },
                { $set: { lastCoords: { lat: parseFloat(lat), lng: parseFloat(lng) } } }
            );
        }
        res.json({ message: 'Location updated successfully.' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// POST /api/territory/claim - Capture a new loop territory
router.post('/claim', ensureAuth, async (req, res) => {
    // Client lat/lng and walked path are never trusted as proof for C-01;
    // only server-stamped track points are evaluated below.
    const { boundary, isSimulated } = req.body || {};

    if (!boundary || !Array.isArray(boundary) || boundary.length < 4) {
        return res.status(400).json({ error: 'Valid polygon boundary is required.' });
    }

    const isClosed = boundary[0][0] === boundary[boundary.length - 1][0] &&
                     boundary[0][1] === boundary[boundary.length - 1][1];
    if (!isClosed) {
        return res.status(400).json({ error: 'Polygon must be closed.' });
    }
    const newShape = boundaryToShape(boundary);
    if (!newShape) {
        return res.status(400).json({ error: 'Valid polygon boundary is required.' });
    }

    if (process.env.ALLOW_SIMULATION !== 'true' && isSimulated) {
        return res.status(403).json({ error: 'Simulation mode is disabled.' });
    }

    // 1. Self-intersection check
    if (isSelfIntersecting(boundary)) {
        return res.status(400).json({ error: 'Malformed territory: path cannot intersect itself.' });
    }

    // 2. Enforce MVP sizing limits
    const { area, perimeter } = calculateAreaAndPerimeter(boundary);
    if (perimeter < 0.1) {
        return res.status(400).json({ error: `Territory perimeter must be at least 100 meters (Current: ${Math.round(perimeter * 1000)} meters)` });
    }
    if (area > 0.5) {
        return res.status(400).json({ error: `Area exceeds MVP size limit of 0.5 km² (Current: ${area.toFixed(3)} km²)` });
    }
    if (perimeter > 5.0) {
        return res.status(400).json({ error: `Perimeter exceeds limit of 5.0 km (Current: ${perimeter.toFixed(2)} km)` });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const user = await User.findById(req.user.id).session(session);
        if (!user) {
            await session.abortTransaction();
            session.endSession();
            return res.status(404).json({ error: 'User not found' });
        }

        // 3. Enforce 15-minute creation cooldown
        const lastTerritory = await Territory.findOne({ owner: req.user.id })
            .sort({ createdAt: -1 })
            .session(session);
        if (lastTerritory) {
            const timeDiffMin = (Date.now() - lastTerritory.createdAt.getTime()) / (1000 * 60);
            if (timeDiffMin < 15) {
                await session.abortTransaction();
                session.endSession();
                return res.status(400).json({
                    error: `Capture cooldown active. Please wait ${Math.ceil(15 - timeDiffMin)} minutes before creating another territory.`
                });
            }
        }

        // 3b. Daily claim caps (new accounts <24 h: 2/day; everyone: 10/day)
        const claimNowMs = Date.now();
        const capCheck = await checkDailyClaimCap(user, claimNowMs, session);
        if (!capCheck.ok) {
            await session.abortTransaction();
            session.endSession();
            logClaimRejection(user._id, capCheck);
            return res.status(capCheck.status).json(capCheck.body);
        }

        // 3c. Server-track proof gate: points, freshness, boundary coverage, pace.
        // Client lat/lng/path are ignored; evidence is consumed on success.
        const evidenceCheck = await checkClaimTrackEvidence(user._id, boundary, perimeter, claimNowMs, session);
        if (!evidenceCheck.ok) {
            await session.abortTransaction();
            session.endSession();
            logClaimRejection(user._id, evidenceCheck);
            return res.status(evidenceCheck.status).json(evidenceCheck.body);
        }

        // 4. Three-Stage Overlap Checking
        const newBox = getBoundingBox(boundary);

        // Stage 1: Spatial query on polygon intersection (legacy docs without
        // shape are still fetched and checked by Stage 2/3 below).
        const nearbyTerritories = await Territory.find({
            owner: { $ne: user._id },
            $or: [
                { shape: { $geoIntersects: { $geometry: newShape } } },
                { shape: { $exists: false } }
            ]
        }).session(session);

        // Stage 2 & 3: Bounding box and full edge checks
        for (const t of nearbyTerritories) {
            // Only check overlap with OTHER users' territories
            if (t.owner.toString() !== user._id.toString()) {
                const tBox = getBoundingBox(t.boundary);
                if (boxesIntersect(newBox, tBox)) {
                    if (polygonsIntersect(boundary, t.boundary)) {
                        await session.abortTransaction();
                        session.endSession();
                        return res.status(400).json({ error: 'Cannot claim territory. Overlaps with an existing claim.' });
                    }
                }
            }
        }

        // 5. Merge Adjacent Territories owned by the same user
        const turf = require('@turf/turf');
        let newPoly = turf.polygon([boundary]);
        let mergedBoundary = boundary;
        let territoriesToDelete = [];
        let maxDefenseLevel = 1;
        let maxStrength = 10;
        let mergedArea = area;
        let mergedPerimeter = perimeter;

        // Fetch all of the user's existing territories
        const myTerritories = await Territory.find({ owner: user._id }).session(session);

        for (const t of myTerritories) {
            const existingPoly = turf.polygon([t.boundary]);
            // If they touch or overlap
            if (!turf.booleanDisjoint(newPoly, existingPoly)) {
                try {
                    const unioned = turf.union(turf.featureCollection([newPoly, existingPoly]));
                    if (unioned && unioned.geometry.type === 'Polygon') {
                        newPoly = unioned;
                        mergedBoundary = unioned.geometry.coordinates[0];
                        territoriesToDelete.push(t._id);
                        
                        // Preserve the highest stats from merged fragments
                        if (t.defenseLevel > maxDefenseLevel) maxDefenseLevel = t.defenseLevel;
                        if (t.strength > maxStrength) maxStrength = t.strength;
                    }
                } catch (unionErr) {
                    console.warn('Failed to merge adjacent territories:', unionErr);
                }
            }
        }

        // Delete absorbed territory fragments
        if (territoriesToDelete.length > 0) {
            await Territory.deleteMany({ _id: { $in: territoriesToDelete } }).session(session);
            // Calculate area and perimeter of the merged shape
            const turfStats = calculateAreaAndPerimeter(mergedBoundary);
            mergedArea = turfStats.area;
            mergedPerimeter = turfStats.perimeter;

            // Re-validate merged shape against size limits (audit §3.2).
            // Without this check, repeated adjacent claims can accumulate unlimited area
            // because the per-claim validation only ran on the NEW polygon, not the union.
            if (mergedArea > 0.5) {
                await session.abortTransaction();
                session.endSession();
                return res.status(400).json({ error: `Merged territory exceeds the 0.5 km² area limit (merged: ${mergedArea.toFixed(3)} km²).` });
            }
            if (mergedPerimeter > 5.0) {
                await session.abortTransaction();
                session.endSession();
                return res.status(400).json({ error: `Merged territory exceeds the 5.0 km perimeter limit (merged: ${mergedPerimeter.toFixed(2)} km).` });
            }
        }

        // Calculate centroid of the merged boundary
        let sumLng = 0, sumLat = 0;
        const ptsCount = mergedBoundary.length;
        mergedBoundary.forEach(coord => {
            sumLng += coord[0];
            sumLat += coord[1];
        });
        const centroidLng = sumLng / ptsCount;
        const centroidLat = sumLat / ptsCount;

        // Create/Save the territory
        const mergedShape = boundaryToShape(mergedBoundary);
        if (!mergedShape) {
            await session.abortTransaction();
            session.endSession();
            return res.status(400).json({ error: 'Valid polygon boundary is required.' });
        }
        const territory = new Territory({
            owner: user._id,
            boundary: mergedBoundary,
            shape: mergedShape,
            area: parseFloat(mergedArea.toFixed(4)),
            perimeter: parseFloat(mergedPerimeter.toFixed(3)),
            defenseLevel: maxDefenseLevel,
            strength: maxStrength,
            location: {
                type: 'Point',
                coordinates: [parseFloat(centroidLng), parseFloat(centroidLat)]
            }
        });
        await territory.save({ session });

        // Create activity record
        const activityMsg = territoriesToDelete.length > 0 
            ? `${user.displayName} expanded and merged their territories into a larger zone`
            : `${user.displayName} created a new territory custom shape`;

        await TerritoryActivity.create([{
            userId: user._id,
            userName: user.displayName,
            userImage: user.image || '',
            type: 'capture',
            cellId: territory._id.toString(),
            message: activityMsg,
            location: {
                type: 'Point',
                coordinates: [parseFloat(centroidLng), parseFloat(centroidLat)]
            }
        }], { session });

        // Evidence is single-use: discard this user's track points up to the
        // claim time atomically with the territory/activity write.
        await TerritoryTrack.deleteMany({
            userId: user._id,
            timestamp: { $lte: new Date(claimNowMs) }
        }).session(session);

        await session.commitTransaction();
        session.endSession();

        /* User stats are updated AFTER the transaction commits. The GPS
           tracker (/track) now inserts independent track points and only
           atomically updates lastCoords, but keeping user stats outside the
           transaction still avoids any user-document contention. */
        try {
            await User.updateOne(
                { _id: user._id },
                { $inc: { 'territoryStats.successfulCaptures': 1 } }
            );
            await refreshUserTerritoryStats(user._id);
        } catch (statsErr) {
            console.error('[claim stats]', statsErr.message);
        }

        console.log('[claim accepted]', JSON.stringify({
            userId: String(user._id),
            points: evidenceCheck.points,
            coverage: evidenceCheck.coverage,
            elapsedSec: evidenceCheck.elapsedSec,
            requiredSec: evidenceCheck.requiredSec
        }));

        res.json({
            message: territoriesToDelete.length > 0 ? 'Territories merged successfully!' : 'Territory created!',
            wasCaptured: true,
            territoryId: territory._id
        });
    } catch (err) {
        await session.abortTransaction();
        session.endSession();
        console.error('[claim error]', err);
        res.status(500).json({ error: 'Failed to capture territory.' });
    }
});

// POST /api/territory/attack/start - Begin or resume an attack session
// SECURITY: The server owns attack timing. A valid start requires a recent
// server-stamped /track point near the territory perimeter; repeated starts
// resume the existing session and never reset startedAt.
router.post('/attack/start', ensureAuth, async (req, res) => {
    const { territoryId, isSimulated } = req.body || {};

    if (!territoryId || !mongoose.Types.ObjectId.isValid(String(territoryId))) {
        return res.status(400).json({ error: 'Valid territory ID is required.' });
    }
    if (process.env.ALLOW_SIMULATION !== 'true' && isSimulated) {
        return res.status(403).json({ error: 'Simulation mode is disabled.' });
    }

    try {
        const territory = await Territory.findById(territoryId);
        if (!territory) {
            return res.status(404).json({ error: 'Territory not found.' });
        }
        if (territory.owner.toString() === req.user.id) {
            return res.status(400).json({ error: 'Cannot attack your own territory. Visit it to maintain it.' });
        }

        const minLapMs = getMinLapMsForTerritory(territory);
        if (!Number.isFinite(minLapMs) || minLapMs <= 0) {
            return res.status(400).json({ error: 'Territory perimeter is invalid.' });
        }

        const trackCheck = await checkTrackEvidenceAtPerimeter(req.user.id, territory, Date.now());
        if (!trackCheck.ok) {
            return res.status(400).json({ error: trackCheck.error });
        }

        const now = new Date();
        let attack;
        try {
            attack = await TerritoryAttack.findOneAndUpdate(
                { territoryId: territory._id, attackerId: req.user.id },
                {
                    $setOnInsert: {
                        territoryId: territory._id,
                        attackerId: req.user.id,
                        attackerName: req.user.displayName || 'Unknown',
                        lapsCompleted: 0,
                        checkpointsVisited: [],
                        startedAt: now,
                        lastLapAt: null,
                        createdAt: now,
                        updatedAt: now
                    }
                },
                { upsert: true, new: true, setDefaultsOnInsert: false }
            );
        } catch (err) {
            if (err && err.code === 11000) {
                attack = await TerritoryAttack.findOne({ territoryId: territory._id, attackerId: req.user.id });
            } else {
                throw err;
            }
        }
        if (!attack) {
            return res.status(500).json({ error: 'Failed to start attack.' });
        }

        const timing = buildLapTiming(attack, minLapMs, Date.now());
        const startedAt = new Date(attack.startedAt || attack.createdAt);
        return res.json({
            message: (Number(attack.lapsCompleted) || 0) > 0
                ? 'Attack session resumed.'
                : 'Perimeter locked. Walk the full outline to log a lap.',
            territoryId: territory._id.toString(),
            lapsCompleted: Number(attack.lapsCompleted) || 0,
            requiredLaps: territory.defenseLevel,
            startedAt: startedAt.toISOString(),
            earliestLapAt: timing.earliestLapAt.toISOString(),
            retryAfterSec: timing.retryAfterSec,
            serverTime: new Date().toISOString()
        });
    } catch (err) {
        console.error('[attack start error]', err);
        res.status(500).json({ error: 'Failed to start attack.' });
    }
});

// POST /api/territory/attack/lap - Record a completed lap on an existing session
// SECURITY: The server is authoritative on lap counts and timing.
//   - No session (old clients / missing /attack/start) => 4xx, no lap counted.
//   - Minimum lap time = territory perimeter / MAX_SPEED_KMH, enforced with
//     server time before every lap including the first.
//   - Each lap needs a recent server-stamped /track point near the perimeter.
//   - Atomic conditional increment ensures concurrent lap posts count once.
router.post('/attack/lap', ensureAuth, async (req, res) => {
    const { territoryId, checkpointsVisited, isSimulated } = req.body || {};

    if (!territoryId || !mongoose.Types.ObjectId.isValid(String(territoryId))) {
        return res.status(400).json({ error: 'Valid territory ID is required.' });
    }

    // Gate simulation via dedicated env var, not NODE_ENV (see Fix 4)
    if (process.env.ALLOW_SIMULATION !== 'true' && isSimulated) {
        return res.status(403).json({ error: 'Simulation mode is disabled.' });
    }

    const runLapTransaction = async () => {
        const session = await mongoose.startSession();
        session.startTransaction();
        try {
            const territory = await Territory.findById(territoryId).session(session);
            if (!territory) {
                await session.abortTransaction();
                return { status: 404, body: { error: 'Territory not found.' } };
            }

            // Self-attacking prevention
            if (territory.owner.toString() === req.user.id) {
                await session.abortTransaction();
                return { status: 400, body: { error: 'Cannot attack your own territory. Visit it to maintain it.' } };
            }

            if (!isSimulated && (!Array.isArray(checkpointsVisited) || checkpointsVisited.length < 2)) {
                await session.abortTransaction();
                return { status: 400, body: { error: 'At least two boundary checkpoints are required for a lap.' } };
            }

            // Find the existing attack session. Never create one here; old
            // clients that skip /attack/start must be refused.
            const attack = await TerritoryAttack.findOne({
                territoryId,
                attackerId: req.user.id
            }).session(session);
            if (!attack) {
                await session.abortTransaction();
                return {
                    status: 400,
                    body: { error: 'Attack session not started. Start an attack from the territory perimeter first.' }
                };
            }

            // Server-tracked proximity replaces client lat/lng assertions.
            const now = new Date();
            const nowMs = now.getTime();
            const trackCheck = await checkTrackEvidenceAtPerimeter(req.user.id, territory, nowMs);
            if (!trackCheck.ok) {
                await session.abortTransaction();
                return { status: 400, body: { error: trackCheck.error } };
            }

            if (!isSimulated) {
                const validCheckpoints = checkpointsVisited.every(cp => {
                    const cpLat = parseFloat(cp?.lat);
                    const cpLng = parseFloat(cp?.lng);
                    if (!Number.isFinite(cpLat) || !Number.isFinite(cpLng)) return false;
                    return territory.boundary.some(coord =>
                        getOrthoDistance(cpLat, cpLng, coord[1], coord[0]) <= 1000
                    );
                });
                if (!validCheckpoints) {
                    await session.abortTransaction();
                    return { status: 400, body: { error: 'All lap checkpoints must be near the territory boundary.' } };
                }
            }

            const minLapMs = getMinLapMsForTerritory(territory);
            if (!Number.isFinite(minLapMs) || minLapMs <= 0) {
                await session.abortTransaction();
                return { status: 400, body: { error: 'Territory perimeter is invalid.' } };
            }

            // Minimum time before EVERY lap, including the first (server time only).
            const timing = buildLapTiming(attack, minLapMs, nowMs);
            if (nowMs < timing.earliestLapAt.getTime()) {
                await session.abortTransaction();
                const waitSec = Math.max(1, timing.retryAfterSec);
                return {
                    status: 429,
                    body: {
                        error: `Lap too soon. Please wait ${waitSec}s before recording this lap.`,
                        retryAfterSec: waitSec,
                        earliestLapAt: timing.earliestLapAt.toISOString(),
                        serverTime: now.toISOString(),
                        lapsCompleted: Number(attack.lapsCompleted) || 0,
                        requiredLaps: territory.defenseLevel
                    }
                };
            }

            // Get updated defense level (decays inside)
            updateCellDefenseAndDecay(territory);
            const requiredLaps = territory.defenseLevel;

            // Atomic conditional increment: matching lapsCompleted/updatedAt makes
            // concurrent lap requests contend for one update; only one can win.
            const lapUpdate = {
                $inc: { lapsCompleted: 1 },
                $set: { lastLapAt: now, updatedAt: now }
            };
            if (checkpointsVisited) {
                lapUpdate.$set.checkpointsVisited = checkpointsVisited;
            }
            const lapGuard = {
                _id: attack._id,
                lapsCompleted: attack.lapsCompleted
            };
            if (attack.updatedAt) lapGuard.updatedAt = attack.updatedAt;
            const updatedAttack = await TerritoryAttack.findOneAndUpdate(
                lapGuard,
                lapUpdate,
                { new: true, session }
            );
            if (!updatedAttack) {
                await session.abortTransaction();
                return { retry: true };
            }

            // Update territory status to under_attack
            if (territory.status !== 'under_attack') {
                territory.status = 'under_attack';
                await territory.save({ session });
            }

            const io = req.app.get('io');
            const lapsCompleted = updatedAttack.lapsCompleted;

            if (lapsCompleted >= requiredLaps) {
                // Ownership transfer
                const oldOwnerId = territory.owner;
                const newOwner = await User.findById(req.user.id).session(session);
                const oldOwnerObj = await User.findById(oldOwnerId).session(session);

                // Push old owner to history
                const ownershipSeconds = Math.round((Date.now() - territory.createdAt.getTime()) / 1000);

                territory.captureHistory.push({
                    owner: oldOwnerId,
                    ownerName: oldOwnerObj?.displayName || 'Unknown',
                    capturedAt: territory.createdAt,
                    duration: ownershipSeconds
                });
                if (territory.captureHistory.length > 50) {
                    territory.captureHistory = territory.captureHistory.slice(-50);
                }

                // Assign new owner
                territory.owner = newOwner._id;
                territory.createdAt = new Date();
                territory.lastVisitedAt = new Date();
                territory.strength = 10;
                territory.defenseLevel = 1;
                territory.status = 'active';
                territory.battlesCount += 1;
                await territory.save({ session });

                // Delete all TerritoryAttack documents for this territory
                await TerritoryAttack.deleteMany({ territoryId }).session(session);

                // Activity feed
                const activityMsg = `${newOwner.displayName} conquered a territory from ${oldOwnerObj?.displayName || 'Unknown'} after completing ${requiredLaps} laps`;
                await TerritoryActivity.create([{
                    userId: newOwner._id,
                    userName: newOwner.displayName,
                    userImage: newOwner.image || '',
                    type: 'steal',
                    cellId: territory._id.toString(),
                    message: activityMsg,
                    location: territory.location
                }], { session });

                // Push notification
                const notificationMsg = `${newOwner.displayName} stole your territory after completing ${requiredLaps} laps.`;
                await Notification.create([{
                    userId: oldOwnerId,
                    type: 'steal',
                    message: notificationMsg
                }], { session });

                await session.commitTransaction();

                /* Same reason as claims: update the user documents only after the
                   transaction has committed, so the attacker's live /track writes
                   cannot collide with the ownership transfer. */
                try {
                    await User.updateOne(
                        { _id: newOwner._id },
                        { $inc: { 'territoryStats.successfulCaptures': 1 } }
                    );
                    await refreshUserTerritoryStats(newOwner._id);
                    if (oldOwnerObj) await refreshUserTerritoryStats(oldOwnerObj._id);
                } catch (statsErr) {
                    console.error('[attack stats]', statsErr.message);
                }

                // Sockets: notify only the previous owner; no global capture feed.
                if (io) {
                    io.to(`user:${oldOwnerId.toString()}`).emit('territoryStolen', {
                        message: `${newOwner.displayName} stole your territory!`
                    });
                }

                return {
                    status: 200,
                    body: {
                        message: 'Territory conquered successfully!',
                        wasCaptured: true,
                        lapsCompleted,
                        requiredLaps
                    }
                };
            }

            await session.commitTransaction();

            if (io) {
                const progress = {
                    territoryId: territory._id.toString(),
                    attackerName: updatedAttack.attackerName,
                    lapsCompleted,
                    requiredLaps
                };
                io.to(`user:${String(req.user.id)}`).emit('attackProgress', { ...progress, isOwner: false });
                io.to(`user:${territory.owner.toString()}`).emit('attackProgress', { ...progress, isOwner: true });
            }

            const nextTiming = buildLapTiming(updatedAttack, minLapMs, nowMs);
            return {
                status: 200,
                body: {
                    message: `Lap ${lapsCompleted} registered.`,
                    wasCaptured: false,
                    lapsCompleted,
                    requiredLaps,
                    earliestLapAt: nextTiming.earliestLapAt.toISOString(),
                    retryAfterSec: nextTiming.retryAfterSec,
                    serverTime: new Date().toISOString()
                }
            };
        } catch (err) {
            if (session.inTransaction()) {
                try { await session.abortTransaction(); } catch (_) {}
            }
            throw err;
        } finally {
            await session.endSession();
        }
    };

    const MAX_ATTEMPTS = 3;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        try {
            const result = await runLapTransaction();
            if (result.retry) {
                if (attempt === MAX_ATTEMPTS - 1) {
                    return res.status(409).json({ error: 'Lap state changed. Please retry.' });
                }
                continue;
            }
            return res.status(result.status).json(result.body);
        } catch (err) {
            if (isRetryableLapTransactionError(err) && attempt < MAX_ATTEMPTS - 1) {
                continue;
            }
            console.error('[attack lap error]', err);
            return res.status(500).json({ error: 'Failed to record lap.' });
        }
    }
});

// GET /api/territory/territories/:territoryId/stats - Dynamic stats profile card lookup
router.get('/territories/:territoryId/stats', ensureAuth, async (req, res) => {
    try {
        const { territoryId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(territoryId)) {
            return res.status(400).json({ error: 'Invalid territory ID.' });
        }
        const territory = await Territory.findById(territoryId)
            .populate('owner', 'displayName image territoryStats')
            .lean();
        
        if (!territory) {
            return res.status(404).json({ error: 'Territory not found.' });
        }

        // Apply dynamic defense levels and decay calculations
        const updated = updateCellDefenseAndDecay(territory);

        // Compute dynamic ranking: sort all users who own at least 1 cell by score
        const allEmpireUsers = await User.find({ 'territoryStats.areaOwned': { $gt: 0 } }, '_id territoryStats')
            .sort({ 'territoryStats.empireScore': -1 })
            .lean();
        
        const ownerIndex = allEmpireUsers.findIndex(u => u._id.toString() === territory.owner?._id.toString());
        const dynamicRank = ownerIndex !== -1 ? ownerIndex + 1 : null;

        // Count ongoing attackers
        const activeAttacksCount = await TerritoryAttack.countDocuments({ territoryId });

        res.json({
            cell: {
                territoryId: territory._id,
                area: updated.area,
                perimeter: updated.perimeter,
                defenseLevel: updated.defenseLevel,
                strength: updated.strength,
                status: updated.status,
                createdAt: updated.createdAt,
                lastVisitedAt: updated.lastVisitedAt,
                battlesCount: updated.battlesCount,
                territoryType: updated.territoryType,
                activeAttacksCount
            },
            owner: {
                userId: territory.owner?._id || null,
                displayName: territory.owner?.displayName || 'Unknown',
                image: territory.owner?.image || '',
                areaOwned: territory.owner?.territoryStats?.areaOwned || 0,
                empireScore: territory.owner?.territoryStats?.empireScore || 0,
                successfulCaptures: territory.owner?.territoryStats?.successfulCaptures || 0,
                successfulDefenses: territory.owner?.territoryStats?.successfulDefenses || 0,
                rank: dynamicRank
            }
        });
    } catch (err) {
        console.error('[territory stats query error]', err);
        res.status(500).json({ error: 'Failed to inspect territory.' });
    }
});

// GET /api/territory/inspect/:cellId - Backwards compatible legacy redirect for client pages
router.get('/inspect/:cellId', ensureAuth, async (req, res) => {
    try {
        const { cellId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(cellId)) {
            return res.status(400).json({ error: 'Invalid cell ID.' });
        }
        const territory = await Territory.findById(cellId)
            .populate('owner', 'displayName image territoryStats')
            .lean();
        
        if (!territory) {
            return res.status(404).json({ error: 'Territory not found.' });
        }

        const updated = updateCellDefenseAndDecay(territory);

        const allEmpireUsers = await User.find({ 'territoryStats.areaOwned': { $gt: 0 } }, '_id territoryStats')
            .sort({ 'territoryStats.empireScore': -1 })
            .lean();
        
        const ownerIndex = allEmpireUsers.findIndex(u => u._id.toString() === territory.owner?._id.toString());
        const dynamicRank = ownerIndex !== -1 ? ownerIndex + 1 : null;

        res.json({
            cell: {
                cellId: territory._id.toString(),
                strength: updated.strength,
                defenseLevel: updated.defenseLevel,
                lastVisitedAt: updated.lastVisitedAt || updated.createdAt,
                battlesCount: updated.battlesCount || 0,
                capturedAt: updated.createdAt,
                area: updated.area,
                perimeter: updated.perimeter,
                boundary: updated.boundary,
                status: updated.status
            },
            owner: {
                userId: territory.owner?._id || null,
                displayName: territory.owner?.displayName || 'Unknown',
                image: territory.owner?.image || '',
                cellsCount: territory.owner?.territoryStats?.areaOwned ? Math.ceil(territory.owner.territoryStats.areaOwned / 0.015) : 0, // Fallback cell count representation
                areaKm2: territory.owner?.territoryStats?.areaOwned || 0,
                empireScore: territory.owner?.territoryStats?.empireScore || 0,
                successfulCaptures: territory.owner?.territoryStats?.successfulCaptures || 0,
                successfulDefenses: territory.owner?.territoryStats?.successfulDefenses || 0,
                rank: dynamicRank
            }
        });
    } catch (err) {
        console.error('[territory inspect legacy error]', err);
        res.status(500).json({ error: 'Failed to inspect cell.' });
    }
});

// GET /api/territory/contested - Retrieve most contested territories sorted by battlesCount
router.get('/contested', ensureAuth, async (req, res) => {
    try {
        const territories = await Territory.find({})
            .sort({ battlesCount: -1 })
            .limit(10)
            .populate('owner', 'displayName image')
            .lean();

        const formatted = territories.map(t => ({
            territoryId: t._id,
            area: t.area,
            perimeter: t.perimeter,
            battlesCount: t.battlesCount,
            ownerName: t.owner?.displayName || 'Unknown',
            ownerImage: t.owner?.image || '',
            territoryType: t.territoryType,
            status: t.status
        }));

        res.json(formatted);
    } catch (err) {
        console.error('[contested fetch error]', err);
        res.status(500).json({ error: 'Failed to fetch contested leaderboard.' });
    }
});

// GET /api/territory/leaderboard - Return territory leaderboard based on sortBy
router.get('/leaderboard', ensureAuth, async (req, res) => {
    try {
        const { sortBy = 'empireScore' } = req.query;

        const validSortFields = {
            empireScore: 'empireScore',
            areaOwned: 'areaOwned',
            captures: 'successfulCaptures',
            defenses: 'successfulDefenses'
        };

        const sortKey = validSortFields[sortBy] || 'empireScore';

        // Fetch counts/areas directly from User to get latest stats
        const users = await User.find({}, 'displayName image territoryStats').lean();

        const ranked = users.map(u => {
            const areaOwned = u.territoryStats?.areaOwned || 0;
            const captures = u.territoryStats?.successfulCaptures || 0;
            const defenses = u.territoryStats?.successfulDefenses || 0;
            const streak = u.territoryStats?.longestStreak || 0;
            // Calculate dynamic empireScore: (areaOwned * 15) + (captures * 5) + (defenses * 3) + (streak * 10)
            const empireScore = Math.round((areaOwned * 15) + (captures * 5) + (defenses * 3) + (streak * 10));
            return {
                userId: u._id,
                displayName: u.displayName,
                image: u.image || '',
                cellsCount: areaOwned > 0 ? Math.ceil(areaOwned / 0.015) : 0, // Fallback mapping for leaderboard display columns
                areaKm2: areaOwned,
                areaOwned,
                empireScore,
                successfulCaptures: captures,
                successfulDefenses: defenses
            };
        });

        // Filter out users with 0 area owned
        let filteredRanked = ranked.filter(r => r.areaOwned > 0);

        // Sort by the chosen metric, breaking ties with areaOwned descending
        filteredRanked.sort((a, b) => b[sortKey] - a[sortKey] || b.areaOwned - a.areaOwned);

        // Add dynamic rank
        filteredRanked = filteredRanked.map((item, index) => ({
            ...item,
            rank: index + 1
        }));

        const currentUserIdStr = req.user.id.toString();
        const currentUserRankInfo = filteredRanked.find(u => u.userId.toString() === currentUserIdStr);

        res.json({
            leaderboard: filteredRanked.slice(0, 50),
            currentUser: currentUserRankInfo || null
        });
    } catch (err) {
        console.error('[territory leaderboard fetch error]', err);
        res.status(500).json({ error: 'Failed to fetch leaderboard.' });
    }
});

// GET /api/territory/leaderboard/active - Return most active players today
router.get('/leaderboard/active', ensureAuth, async (req, res) => {
    try {
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const mostActiveToday = await TerritoryActivity.aggregate([
            { $match: { createdAt: { $gte: oneDayAgo } } },
            {
                $group: {
                    _id: '$userId',
                    count: { $sum: 1 },
                    userName: { $first: '$userName' },
                    userImage: { $first: '$userImage' }
                }
            },
            { $sort: { count: -1 } },
            { $limit: 5 }
        ]);

        res.json(mostActiveToday);
    } catch (err) {
        console.error('[territory active fetch error]', err);
        res.status(500).json({ error: 'Failed to fetch active players.' });
    }
});

// GET /api/territory/leaderboard/aggressive - Return most aggressive players (steals)
router.get('/leaderboard/aggressive', ensureAuth, async (req, res) => {
    try {
        const mostAggressive = await TerritoryActivity.aggregate([
            { $match: { type: 'steal' } },
            {
                $group: {
                    _id: '$userId',
                    count: { $sum: 1 },
                    userName: { $first: '$userName' },
                    userImage: { $first: '$userImage' }
                }
            },
            { $sort: { count: -1 } },
            { $limit: 5 }
        ]);

        res.json(mostAggressive);
    } catch (err) {
        console.error('[territory aggressive fetch error]', err);
        res.status(500).json({ error: 'Failed to fetch aggressive players.' });
    }
});

// GET /api/territory/activity - Fetch viewport-based activity or global fallback
router.get('/activity', ensureAuth, async (req, res) => {
    try {
        const parsedBounds = parseBounds(req.query.bounds);
        if (parsedBounds.error) return res.status(400).json({ error: parsedBounds.error });
        const { box } = parsedBounds;
        let query = {};
        if (box) {
            query.location = { $geoWithin: { $box: box } };
        }

        let activities = await TerritoryActivity.find(query)
            .sort({ createdAt: -1 })
            .limit(20)
            .lean();

        res.json(activities);
    } catch (err) {
        console.error('[territory activity fetch error]', err);
        res.status(500).json({ error: 'Failed to fetch activity.' });
    }
});

module.exports = router;
