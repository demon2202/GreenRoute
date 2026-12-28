# GreenRoute

**Eco-friendly, territory-based navigation.** Plan low-carbon routes, save places, track trip history, capture real-world territory by walking its boundary, and record ROAM journeys with photos and video.

> Live demo: https://green-route-seven.vercel.app · API: https://greenroute-backend-syxi.onrender.com

![GreenRoute overview](https://green-route-seven.vercel.app/)

GreenRoute is a full-stack MERN application that recommends eco-friendly travel routes. Users can interactively **"capture" territory blocks** by physically navigating within their boundaries (verified with server-side GPS tracking), plan routes with Mapbox, and record ROAM journeys with shareable story images and optional video clips.

The repository contains two apps:

| Folder | App | Stack |
|--------|-----|-------|
| `client/` | React frontend | Create React App, Mapbox GL, Socket.IO client |
| `server/` | Express API | MongoDB/Mongoose, Passport, Socket.IO |

---

## Table of contents

1. [Features & site map](#features--site-map)
2. [Screenshots](#screenshots)
3. [Architecture](#architecture)
4. [How it works — server side](#how-it-works--server-side)
5. [How routes are saved](#how-routes-are-saved)
6. [How territory capture works (server, not client)](#how-territory-capture-works-server-not-client)
7. [How ROAM journey recording works (server-verified)](#how-roam-journey-recording-works-server-verified)
8. [How we protect your data](#how-we-protect-your-data)
9. [Client routes / pages](#client-routes--pages)
9. [API reference](#api-reference)
10. [Environment variables](#environment-variables)
11. [Getting started](#getting-started)
12. [Security notes](#security-notes)
13. [Deployment](#deployment)

---

## Features & site map

```mermaid
flowchart TB
    subgraph Auth ["Authentication"]
        A[Login] --> B[Register]
        B --> C[Google OAuth]
        C --> D[Logout / session]
    end

    subgraph Plan ["Plan a trip"]
        E[RoutePlanner / home] --> F[Search places]
        F --> G[Mapbox directions]
        G --> H[Weather & AQI]
    end

    subgraph ROAM ["ROAM journey recorder"]
        I[Record GPS track] --> J[Save activity]
        J --> K[Photo & video]
        K --> L[Shareable story]
    end

    subgraph Territory ["Territory capture"]
        M[Walk boundary w/ GPS] --> N[Server verifies track]
        N --> O[Claim territory]
        O --> P[Attack / defend]
    end

    subgraph Profile ["Profile & history"]
        Q[Settings] --> R[Trip history]
        R --> S[Saved places]
        S --> T[Preferences]
        T --> U[Leaderboard]
    end

    Auth --> Plan
    Plan --> ROAM
    ROAM --> Territory
    Territory --> Profile
```

### What each part does

| Part of the website | What it does | Where it lives |
|---------------------|--------------|----------------|
| **Login / Register / Google OAuth** | Create an account, sign in, sign out, federated Google login | `client/src/pages/Login.js`, `server/routes/auth.js` |
| **Route planner** | Search origin/destination, get Mapbox directions, view weather & AQI, choose transport mode | `client/src/pages/RoutePlanner.js`, `server/routes/api.js` |
| **ROAM journey recorder** | Record a real GPS track, save it as a journey, attach a photo and optional video clip, build a shareable story card — all metrics computed on the server | `client/src/pages/Terra.js`, `server/routes/terra.js` |
| **Territory capture** | Walk a territory boundary with GPS, let the server verify you actually traced it, then claim it | `client/src/pages/Territories.js`, `server/routes/territory.js` |
| **Territory attack / leaderboard** | Attack other territories, laps tracked server-side, empire & carbon leaderboards | `server/routes/territory.js`, `client/src/pages/Leaderboard.js` |
| **Trip history** | Saved trips with distance, duration, CO₂ saved, calories; CSV export | `client/src/pages/TripHistory.js`, `server/routes/api.js` |
| **Saved places** | Home/work shortcuts and favourite destinations | `client/src/pages/SavedPlaces.js`, `server/routes/api.js` |
| **Settings / preferences** | Theme, map style, display name, sustainability priority, walking/cycling/monthly goals | `client/src/pages/Settings.js`, `client/src/pages/Preferences.js` |
| **Leaderboard** | Carbon saved and territory/empire rankings across all users | `client/src/pages/Leaderboard.js`, `server/routes/territory.js` |
| **Real-time events** | Capture/steal/activity broadcasts over Socket.IO | `server/socket.js`, `client/src/pages/Territories.js` |

---

## Screenshots

Below are key screenshots from the deployed app. For the full local QA evidence set (44 screenshots covering light/dark, 1440px and 375px, edge cases), see `audit/screenshots/` — those files are **local only** and are not committed to this public repository.

| Page | Screenshot |
|------|------------|
| Home / route planner | <https://green-route-seven.vercel.app/> |
| Login | <https://green-route-seven.vercel.app/login> |
| Territory map | `<deployed-url>/territory` |
| ROAM recorder | `<deployed-url>/roam` |
| Leaderboard | `<deployed-url>/leaderboard` |

> Tip: open the live site above and navigate to `/login`, `/territory`, `/roam`, `/leaderboard`, `/history`, `/saved`, `/preferences`, and `/settings` to see every page.

---

## Architecture

GreenRoute is a classic client–server web app. The React client talks to the Express API over REST (JSON) and real-time events over Socket.IO. All state and media live in MongoDB; nothing is written to local disk.

```mermaid
flowchart LR
    subgraph Client ["Client — React (Create React App)"]
        direction TB
        UI[Pages & components]
        API[axios API client + Bearer token]
        Socket[Socket.IO client]
        Mapbox[Mapbox GL maps & search]
    end

    subgraph Internet ["HTTPS / WSS"]
        Client -->|REST JSON| Gateway
        Client -.->|Socket.IO events| Gateway
    end

    subgraph Server ["Server — Express (Node.js)"]
        direction TB
        Gateway[Express app + middleware]
        Auth[Auth routes / Passport]
        Core[Core API: route, history, saved places, prefs]
        Terra[TERRA / ROAM: journeys, media, tiles]
        Terr[Territory: claim, attack, leaderboard]
        Sockets[Socket.IO server]
    end

    subgraph DB["MongoDB (Mongoose)"]
        User[(User)]
        Session[(sessions)]
        TerrD[(Territory, tracks, attacks)]
        TerraD[(TerraActivity, TerraVideo)]
    end

    subgraph External ["Third-party APIs"]
        MapboxAPI[Mapbox Directions / tiles]
        Weather[OpenWeatherMap]
        AQI[WAQI]
        Google[Google OAuth]
    end

    Gateway --> Auth
    Gateway --> Core
    Gateway --> Terra
    Gateway --> Terr
    Gateway --> Sockets

    Auth --> User
    Auth --> Session
    Core --> User
    Terra --> TerraD
    Terr --> TerrD

    Core --> MapboxAPI
    Core --> Weather
    Core --> AQI
    Auth --> Google
```

### Data flow at a glance

1. Client sends an authenticated request (session cookie **or** `Authorization: Bearer <token>`).
2. Express middleware validates the origin (CORS + `originGuard`), rate-limits, sanitizes NoSQL input (`express-mongo-sanitize`), and authenticates (`ensureAuth`).
3. The route handler validates input, talks to MongoDB via Mongoose, and may call a third-party API (Mapbox, weather, AQI).
4. The server returns JSON; the client renders it. Real-time territory events are pushed via Socket.IO rooms.

---

## How it works — server side

The server (`server/server.js`) is a single Express process that:

1. **Connects to MongoDB** via Mongoose (`MONGO_URI`) and creates a `connect-mongo` session store.
2. **Applies global middleware**: Helmet CSP, CORS allow-list, `originGuard` (state-changing cookie requests need an allowed `Origin`), 15 MB JSON/urlencoded body parser, `mongoSanitize`, cookie parser, `Cache-Control: no-store` on `/api`.
3. **Rate-limits**: 2400 req/15min/IP globally; 15 req/15min/IP on auth; 20 req/15min/user on proxies (route/weather/AQI).
4. **Mounts route groups**: `/api/auth`, `/api`, `/api/territory`, `/api/terra`, plus `/health`.
5. **Attaches Socket.IO** to the same HTTP server for real-time territory events.
6. **Fails fast on startup** if `COOKIE_KEY` (< 32 chars), `TOKEN_SECRET` (< 32 chars), or `MONGO_URI` is missing.
7. **Keeps itself warm** in production by pinging `/health` every 13 minutes (so the free Render tier doesn't spin down).

All route handlers are wrapped in `asyncHandler` so rejected promises become proper 500 responses instead of hanging.

---

## How routes are saved

Route planning and trip saving happen **entirely on the server** — the client never sends distance, duration, CO₂, or calorie values it computed itself.

### Route planning (`POST /api/route`)

1. Client sends origin/destination `[lng, lat]` and transport modes.
2. Server validates coordinates (finite, in range), mode enum, and that at least one mode is allowed.
3. Server calls **Mapbox Directions** server-side using the secret `MAPBOX_API_KEY` (the key never reaches the browser).
4. The response is cached for 3 minutes; no DB write occurs here.

### Saving a trip (`POST /api/history`)

1. Client sends origin/destination names + coords, mode, route coordinates (2–5000 points), duration, and a `clientId`.
2. Server **recomputes everything itself**:
   - Distance via haversine over the route points (capped at 2000 km).
   - Start/end must be within 1.5 km of the declared places.
   - Duration clamped to 1–1440 minutes.
   - CO₂ saved = `distance × (0.21 − modeEmission)`, where walking/cycling = 0, transit = 0.04, driving = 0.21 kg/km.
   - Calories = distance × 65 (walking) or × 40 (cycling).
3. Client-supplied metrics are **ignored**; only server-computed values are stored.
4. The trip is prepended to the user's `tripHistory` (max 200, deduped by `clientId`), aggregated stats are recomputed, and the `User` document is saved.

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server (Express)
    participant M as Mapbox
    participant DB as MongoDB

    C->>S: POST /api/route {origin, dest, modes}
    S->>M: Directions request (server key)
    M-->>S: route geometry + distance/duration
    S-->>C: 200 route card

    C->>S: POST /api/history {route, mode, duration, clientId}
    S->>S: recompute distance/CO₂/calories server-side
    S->>DB: append to user.tripHistory, update stats
    DB-->>S: saved
    S-->>C: 201 trip saved
```

---

## How territory capture works (server, not client)

This is the core differentiator of GreenRoute: **territory capture is verified on the server, never trusted from the client.** The client can send a polygon boundary and a lat/lng, but the server only accepts a claim if it can prove the user actually walked the boundary.

### The capture flow (`POST /api/territory/claim`)

```mermaid
sequenceDiagram
    participant C as Client
    participant T as Territory route
    participant DB as MongoDB
    participant S as Socket.IO

    C->>C: Walk boundary with GPS on (watchPosition)
    C->>DB: POST /api/territory/track {lat, lng} (repeatedly)
    DB-->>C: store server-stamped track point (TerritoryTrack)

    C->>T: POST /api/territory/claim {boundary polygon}
    T->>T: 1. Validate polygon (closed, no self-intersection, 0.1–5 km perimeter, ≤0.5 km²)
    T->>DB: 2. Load user + last territory (15-min cooldown)
    T->>DB: 3. Daily claim cap (new accounts 2/day, others 10/day, rolling 24h)
    T->>DB: 4. Load server track points (last 2 h), NOT client lat/lng
    T->>T: 5. Check: ≥8 points, track fresh (<30 s), ≥70% boundary coverage, pace ≤15 km/h
    alt evidence ok
        T->>DB: 6. Three-stage overlap check vs other users' territories
        alt no overlap
            T->>DB: 7. Write Territory + TerritoryActivity + Notification in a transaction
            T->>S: emit capture events to relevant sockets
            T-->>C: 200 Territory created
        else overlap
            T-->>C: 400 overlaps with existing claim
        end
    else evidence fail
        T-->>C: 400 too few points / stale / too fast / low coverage
    end
```

### Why the server is the authority

| What the client sends | What the server actually uses |
|-----------------------|-------------------------------|
| `lat`/`lng` in the claim body | Ignored as proof — only used for a coarse "inside or ≤500 m of boundary" sanity check |
| Client-drawn path / boundary | Re-validated geometrically (closed, no self-intersection, size limits) |
| `isSimulated` flag | Blocked unless `ALLOW_SIMULATION=true` (dev/QA only) |
| **Nothing** — GPS tracking is separate | **Server-stamped `TerritoryTrack` points** written by `/api/territory/track`, with speed/teleport checks (no point faster than 120 km/h, no pair faster than 45 km/h) |

### Server-side evidence checks before a claim is accepted

1. **Minimum points** — at least 8 server-stamped track points in the last 2 hours.
2. **Freshness** — the last GPS fix must be less than 30 seconds old.
3. **Boundary coverage** — the tracked walk must come within 40 m of at least 70% of the sampled boundary outline.
4. **Pace** — the time between the first and last on-boundary points must be long enough that the user couldn't have driven the perimeter (max 15 km/h).
5. **Cooldown** — 15 minutes between a user's own claims.
6. **Daily cap** — new accounts (<24 h old): 2 claims/day; everyone else: 10 claims/day (rolling 24 h).
7. **Overlap** — three-stage check (spatial `$geoIntersects` + bounding box + full polygon edge intersection) so no two users can own overlapping territory.
8. **Adjacent merge** — if the new polygon touches one of the user's own territories, they merge into one.

The whole claim (Territory + TerritoryActivity + Notification) is written in a **MongoDB transaction** so it's all-or-nothing.

### Territory attack (`POST /api/territory/attack/lap`)

Attacks are also server-authoritative:
- The server creates/updates the `TerritoryAttack` document and increments laps itself (the client's `lapsCompleted` is ignored).
- A minimum elapsed time (based on perimeter at 15 km/h) is enforced **on every lap, including the first**.
- Checkpoints must be near the boundary and ordered.
- When `lapsCompleted >= requiredLaps` (defense level), ownership transfers, a notification is written, and capture/steal Socket.IO events are emitted.

---

## How ROAM journey recording works (server-verified)

ROAM (TERRA) is GreenRoute's Strava-style journey recorder. A user records a real GPS track, and the server turns it into a journey with authoritative metrics, an optional photo, an optional video clip, and a shareable story card. **Like territory capture, the server is the authority** — the client never sends distance, CO₂, or calorie values it computed itself.

### The ROAM flow

```mermaid
sequenceDiagram
    participant C as Client (browser)
    participant T as Terra route
    participant DB as MongoDB
    participant S as Socket.IO

    C->>C: Record GPS track via watchPosition (lat/lng/ts/ele)
    C->>DB: POST /api/terra/activities {route, mode, startTime, endTime, title, caption, ...}
    T->>T: Validate route (2..4000 points, valid coords, end>=start)
    T->>T: Compute metrics server-side from route (terraMath)
    T->>T: distanceKm, avgSpeedKmh, maxSpeedKmh, elevationGain/lossM
    T->>T: co2SavedKg, caloriesKcal, ecoScore (0-100)
    T->>DB: Write TerraActivity (scoped to req.user.id) in own collection
    T-->>C: 201 journey created + hasPhoto/hasVideo flags

    alt Photo
        C->>T: POST /api/terra/media (multipart, max 8 MB, image/*)
        T->>T: Validate magic bytes (PNG/JPEG/WebP/GIF), reject fake bytes
        T->>T: Convert to base64 data URI
        C->>T: PATCH /api/terra/activities/:id {photo: dataURI}
        T->>DB: Store photo inside activity document (no disk)
    end

    alt Video
        C->>T: POST /api/terra/activities/:id/video (multipart, max 12 MB, mp4/webm/mov)
        T->>T: Validate magic header (ftyp/EBML), min size 1 KB, MIME match
        T->>DB: Upsert TerraVideo inside activity (binary, no disk)
        C->>T: GET /api/terra/activities/:id/video (HTTP Range streaming, 206)
        T->>DB: Stream video bytes with nosniff
    end

    C->>T: PATCH /api/terra/activities/:id {title, caption, bg, mapStyle, cardStats}
    T->>T: Sanitize title/caption/videoCaption; ignore client-supplied metrics
    T->>DB: Update story fields only
    T-->>C: 200 story updated

    C->>T: GET /api/terra/activities/:id
    T->>DB: Read own activity (+ hasVideo), 404 if not owner
    T-->>C: 200 journey detail for share card
```

### What the client sends vs. what the server actually uses

| Client sends | Server actually uses / computes |
|--------------|---------------------------------|
| Route points (lat/lng/ts) | Validated, down-sampled, stored as the raw track |
| Distance / duration / CO₂ / calories | **Ignored** — recomputed by `computeMetrics` / `ecoMetrics` from the track |
| Mode | Validated against enum (`walkrun`, `walking`, `running`, `cycling`, `driving`) |
| Title / caption | Sanitized (strips `<`/`>`/control chars), truncated (80 / 220 chars) |
| Photo file | Magic-byte validated (not just MIME), max 8 MB, stored as base64 data URI in MongoDB |
| Video file | Magic-header validated (ftyp/EBML), min 1 KB, max 12 MB, MIME must match, stored as binary in `TerraVideo` |

### Server-computed metrics (never trusted from client)

All journey metrics are computed in `server/utils/terraMath.js` from the recorded GPS track:

- **distanceKm** — haversine distance over consecutive route points
- **durationSec** — `endTime − startTime`, clamped to sane bounds
- **avgSpeedKmh / maxSpeedKmh** — derived from distance and point-to-point speeds
- **elevationGainM / elevationLossM** — summed from GPS elevation points when available
- **co2SavedKg** — distance × mode emission factor (walking/cycling ≈ 0, transit 0.04, driving 0.21 kg/km)
- **caloriesKcal** — distance × 65 (walking) or × 40 (cycling)
- **ecoScore** — 0–100 sustainability score based on mode and distance

### Media handling — nothing touches disk

- **Photos** (`POST /api/terra/media`, max 8 MB): `multer.memoryStorage()` keeps the file in memory, magic-byte detection confirms it's a real PNG/JPEG/WebP/GIF (fake bytes rejected), then it's converted to a base64 data URI and stored inside the `TerraActivity.photo` field. Legacy `/uploads/terra/...` paths are still readable but no new files are written to disk.
- **Videos** (`POST /api/terra/activities/:id/video`, max 12 MB): memory storage, MIME filter (`video/mp4`, `video/webm`, `video/quicktime`), magic-header check (`ftyp` for MP4 / EBML for WebM), minimum 1 KB to reject header-only files. Stored as a binary `TerraVideo` document linked to the activity. Served with HTTP Range support (206 Partial Content) and `X-Content-Type-Options: nosniff`.
- **Ownership**: every media read/write is scoped to `req.user.id` — user B cannot upload to, stream, or delete user A's video (404). Deleting a journey also removes its associated video.

### Story card & sharing

The client builds a shareable story image from the saved activity: title, caption, map thumbnail (normal/dark style), and stat chips (distance, time, avg speed, max speed, elevation, CO₂, calories, eco score). The story is rendered entirely client-side from the server-authoritative metrics, so a shared card always reflects real, server-computed numbers.

### Data protection for ROAM

| Protection | How it's applied |
|------------|------------------|
| Ownership scoping | Every `TerraActivity`/`TerraVideo` has a `user` field; all queries filter by `req.user.id`; cross-user access returns 404 (no IDOR) |
| Auth required | All `/api/terra/*` routes require `ensureAuth` (session or bearer token with `tokenVersion` check) |
| Input validation | Route points capped at 2–4000; title/caption sanitized and truncated; mode allowlisted; metrics ignored if client-supplied |
| Upload validation | Magic bytes + MIME + size limits; `nosniff` on served media; no local disk storage |
| Cache | `Cache-Control: no-store` on all `/api` responses — journey data is user-specific and never cached by browsers/proxies |

---

## How we protect your data

Security is layered across transport, authentication, authorization, input validation, and real-time events.

```mermaid
flowchart TD
    subgraph Transport ["Transport & network"]
        HTTPS[HTTPS / WSS only]
        CORS[CORS allow-list + originGuard]
        CSP[Helmet Content Security Policy]
        NOSNIFF[X-Content-Type-Options: nosniff]
    end

    subgraph AuthN ["Authentication"]
        Cookie[Session cookie gr.sid — httpOnly, SameSite=None, Secure]
        Bearer[HMAC-SHA256 bearer token — 30-day expiry]
        TokenVersion[tokenVersion revocation on logout / email change]
    end

    subgraph AuthZ ["Authorization & scoping"]
        EnsureAuth[ensureAuth on every /api route]
        OwnerScope[Every query filtered by req.user.id]
        IDOR[No cross-user access — 404 for other users' data]
    end

    subgraph Input ["Input validation & sanitization"]
        Sanitize[express-mongo-sanitize (NoSQL injection)]
        Validate[Type + range + enum checks on every field]
        MagicBytes[Uploads validated by magic bytes, not just MIME]
    end

    subgraph Realtime ["Real-time (Socket.IO)"]
        SockAuth[Socket handshake authenticated (session or token)]
        SockRooms[Events scoped — no raw io.emit to everyone]
    end

    Transport --> AuthN
    AuthN --> AuthZ
    AuthZ --> Input
    Input --> Realtime
```

### Specific protections

| Area | Protection |
|------|------------|
| **Passwords** | bcrypt (10 rounds). Google OAuth users have no password. |
| **Sessions** | `express-session` + `connect-mongo` (MongoDB session store). Cookie `gr.sid` is `httpOnly`, `SameSite=None; Secure` in production, 24 h maxAge. Login regenerates the session. |
| **Bearer tokens** | HMAC-SHA256 signed with `TOKEN_SECRET` (≥32 chars), constant-time comparison, 30-day lifetime, no future timestamps. `tokenVersion` is embedded; logout or email change bumps it and revokes all existing tokens. Tokens are never placed in URLs (avoids log/Referer leakage). |
| **Per-request auth** | `ensureAuth` checks the Passport session **or** validates the bearer token **and** `tokenVersion` against the user record. Returns 401 if revoked or missing. |
| **Authorization / IDOR** | Every mutating or read route scopes queries by `req.user.id`. User B cannot read/write User A's history, saved places, ROAM journeys, photos, or videos (verified: 404 for cross-user access). Leaderboard/stats expose only public fields (no email/password). |
| **NoSQL injection** | `express-mongo-sanitize` strips `$`/`__proto__` keys from request bodies. `sortBy` on leaderboards is allowlisted. |
| **Rate limiting** | Global 2400/15min/IP; auth 15/15min/IP; proxies 20/15min/user. 15 MB body cap; oversized JSON → 413. |
| **CORS / origin** | `originGuard` rejects state-changing cookie requests from disallowed origins. Bearer requests are exempt (mobile/API clients). Socket.IO uses the same CORS allow-list. |
| **Uploads** | Photos (max 8 MB) and videos (max 12 MB) are validated by **magic bytes**, not just MIME type, stored in MongoDB (no local disk), served with `nosniff`. Fake or wrong-type files are rejected. |
| **Cache** | All `/api` responses set `Cache-Control: no-store` so browsers/intermediaries never reuse stale user-specific JSON. |
| **Headers** | Helmet CSP (`script-src 'self'`, `object-src 'none'`), strict `connectSrc` allow-list, `X-Content-Type-Options: nosniff`. |

> ⚠️ Note from the latest security audit: two critical findings remain open — territory claims and attack laps should require stronger server-authoritative movement evidence (the server already verifies track points, but the audit recommends tightening the first-lap timing and client-asserted geometry), and the global axios interceptor historically attached the bearer token to third-party Mapbox/Photon requests. See `audit/REPORT.md` (local only, not committed) for the full finding list.

---

## Client routes / pages

Defined in `client/src/App.js`. Every page except `/login` requires authentication.

| Route | Page | Guard |
|-------|------|-------|
| `/login` | Login / signup | Redirects authenticated users to `/` |
| `/` | Route planner | Auth required |
| `/roam` | ROAM journey recorder (home / record / story / detail) | Auth required |
| `/terra` | Redirects to `/roam` | Auth required |
| `/leaderboard` | Carbon & territory leaderboards | Auth required |
| `/territory` | Territory map, onboarding, GPS capture | Auth required |
| `/history` | Trip history, search, CSV export, clear | Auth required |
| `/preferences` | Sustainability preferences, sliders | Auth required |
| `/saved` | Saved places, home/work shortcuts | Auth required |
| `/settings` | Profile, theme, map style, email | Auth required |
| `*` | Redirect to `/` | Auth required |

The app is responsive (tested at 1440×900 and 375×812) with light/dark/auto themes that persist via `gr_theme`.

---

## API reference

All routes live under `/api`. Every route except auth and `/health` requires `ensureAuth` (session cookie **or** `Authorization: Bearer <token>`).

### Auth — `server/routes/auth.js`

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/register` | Register (rate-limited) |
| POST | `/api/auth/login` | Login (rate-limited) |
| POST | `/api/auth/logout` | Logout — bumps `tokenVersion`, revokes tokens |
| GET | `/api/auth/current_user` | Get public profile for current user |
| GET | `/api/auth/google` | Google OAuth redirect |
| GET | `/api/auth/google/callback` | Google OAuth callback |
| POST | `/api/auth/exchange` | Exchange one-time OAuth code |

### Core — `server/routes/api.js`

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/route` | Mapbox route planning (server-side proxy) |
| GET | `/api/weather` | OpenWeatherMap proxy |
| GET | `/api/aqi` | WAQI air-quality proxy |
| GET/POST/DELETE | `/api/history` | Trip history (server-computed metrics) |
| GET/POST/DELETE | `/api/saved-places` | Saved places |
| GET/POST | `/api/preferences` | User preferences |
| POST | `/api/theme` | Theme (light/dark/auto) |
| POST | `/api/mapstyle` | Map style (normal/dark) |
| GET/PUT | `/api/places/home-work` | Home/work coordinates |
| GET/PUT | `/api/profile` | Public profile (no password) |
| GET | `/api/stats` | Aggregated trip stats |
| GET | `/api/leaderboard` | Public leaderboard |

### Territory — `server/routes/territory.js`

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/territory/territories` | Territories in viewport |
| POST | `/api/territory/track` | Record a server-stamped GPS track point |
| POST | `/api/territory/claim` | Claim territory (server-verified) |
| POST | `/api/territory/attack/lap` | Attack lap (server-authoritative) |
| GET | `/api/territory/territories/:id/stats` | Territory stats |
| GET | `/api/territory/notifications` | User's notifications |
| GET | `/api/territory/leaderboard` | Territory / empire leaderboard |

### TERRA / ROAM — `server/routes/terra.js`

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/terra/media` | Photo upload (max 8 MB, image/*, magic-byte validated, stored as base64 data URI in MongoDB) |
| GET | `/api/terra/activities` | List own journeys (limit 100, strips full photo/route, adds previewRoute/hasPhoto/hasVideo) |
| POST | `/api/terra/activities` | Create ROAM journey — metrics computed server-side from track |
| GET | `/api/terra/activities/:id` | Read own journey (+ hasVideo), 404 if not owner |
| PATCH | `/api/terra/activities/:id` | Edit story fields (title/caption/bg/mapStyle/cardStats/photo); client metrics ignored |
| DELETE | `/api/terra/activities/:id` | Delete own journey + associated video |
| GET/POST/DELETE | `/api/terra/activities/:id/video` | Stream/upload/remove video clip (max 12 MB, HTTP Range 206, magic-header validated) |
| GET | `/api/terra/tile/:z/:x/:y` | Authenticated map-tile proxy for story-card renderer |

### Health

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Public health check (status, timestamp, uptime) |

---

## Environment variables

Server (`server/.env`, from `server/.env.example`):

| Variable | Purpose |
|----------|---------|
| `PORT` | HTTP port (default `5000`) |
| `NODE_ENV` | `development` or `production` |
| `MONGO_URI` | MongoDB connection string **(secret)** |
| `COOKIE_KEY` | Session-cookie signing secret, 32+ chars **(secret)** |
| `TOKEN_SECRET` | HMAC secret for bearer tokens, 32+ chars **(secret)** |
| `COOKIE_SECURE` | Local override; production always forces `Secure` |
| `CLIENT_URL` | Allowed web origin (CORS + OAuth redirects) |
| `SERVER_URL` | API's public URL (CSP, keep-alive ping) |
| `MAPBOX_API_KEY` | Mapbox server token **(secret)** |
| `OPENWEATHERMAP_API_KEY` | Weather API key **(secret)** |
| `WAQI_API_KEY` | Air-quality token **(secret)** |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional Google sign-in **(secret)** |
| `ALLOW_SIMULATION` | `true` enables QA simulated territory endpoints (dev only) |

Frontend (`client/.env`, from `client/.env.example`):

| Variable | Purpose |
|----------|---------|
| `REACT_APP_MAPBOX_API_KEY` | Public Mapbox token (`pk.*`) — compiled into bundle by design |
| `REACT_APP_API_URL` | Optional API base URL override |

> Never commit a real `.env`. Only `.env.example` templates are safe to commit. This repo is public — `audit/` and `server/.env.test` are intentionally gitignored and must not be committed.

---

## Getting started

Requires Node.js 18+ and a MongoDB instance.

```bash
# 1. Install dependencies (client + server)
npm run install-all

# 2. Configure environment (never commit real .env files)
cp server/.env.example server/.env     # fill in MONGO_URI, COOKIE_KEY, TOKEN_SECRET, MAPBOX_API_KEY, …
cp client/.env.example client/.env     # add the public Mapbox pk.* token

# 3. Run both apps concurrently
npm run dev                            # client :3000 + API :5000

# Or run only the API
npm start                              # node server/server.js  (PORT default 5000)
```

The API exposes `/health` for uptime checks. In production the server pings itself every 13 minutes to stay warm on the free Render tier.

---

## Security notes

- Passwords hashed with bcrypt (10 rounds); Google users have no password.
- Sessions in MongoDB via `connect-mongo`; cookies `httpOnly`, `SameSite=None; Secure` in production.
- Bearer tokens HMAC-SHA256, constant-time compare, 30-day expiry, `tokenVersion` revocation on logout/email change.
- `helmet` CSP, `express-mongo-sanitize`, per-route rate limits, strict CORS allow-list, `Cache-Control: no-store` on `/api`.
- Uploads validated by magic bytes (not just MIME), stored in MongoDB, served with `nosniff`.
- All user data scoped to `req.user.id`; cross-user access returns 404 (no IDOR).

---

## Deployment

| Platform | Role | Details |
|----------|------|---------|
| **Render** | Backend | Root directory `server`, start command `npm start`. Set all server env vars in the Render dashboard. |
| **Vercel** | Frontend | Builds `client/`; proxies `/api/*` to the Render API. Set `REACT_APP_API_URL` and `REACT_APP_MAPBOX_API_KEY` in the Vercel dashboard. |
| **Vercel keep-alive** | `.github/workflows/keep_alive.yml` | Pings `/health` so the free tier stays warm (not required for local dev). |

### Production checklist
- [ ] Set `NODE_ENV=production` on the server.
- [ ] Set `COOKIE_KEY` and `TOKEN_SECRET` (≥32 chars each) — the server refuses to start otherwise.
- [ ] Set `MONGO_URI` to a production MongoDB (replica set required for transactions).
- [ ] Set `CLIENT_URL` to your Vercel domain (CORS + OAuth redirects).
- [ ] Set `SERVER_URL` for keep-alive ping and CSP.
- [ ] Configure Mapbox/OpenWeatherMap/WAQI keys.
- [ ] Do **not** commit `.env`, `audit/`, or `server/.env.test`.

---

## Security audit

A full QA + security audit was completed on 2026-12-22 (22 findings: 2 Critical, 5 High, 6 Medium, 9 Low). The audit artifacts — `audit/REPORT.md`, `audit/inventory.md`, `audit/DESIGN-batch2.md`, `audit/FIXES.md`, `audit/DEPLOY.md`, `audit/UI-SWEEP.md`, and 44 screenshots — are **local only** and intentionally not committed to this public repository.

Key takeaways:
- Access scoping (IDOR checks), CORS/Origin protection, sanitized rendering, upload ownership, and most validation passed.
- The audit recommends strengthening server-authoritative territory capture and fixing the bearer-token leak to third-party hosts — see `audit/REPORT.md` locally for details.

---

*Built with MERN · Mapbox GL · Socket.IO · MongoDB*