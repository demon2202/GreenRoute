# GreenRoute

**Eco-friendly, territory-based navigation.** Plan low-carbon routes, save places, track trip history, capture real-world territory by walking its boundary, and record ROAM journeys with photos and video.

> Live demo: https://green-route-seven.vercel.app · API: https://greenroute-backend-syxi.onrender.com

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
3. [System architecture](#system-architecture)
4. [How the server works](#how-the-server-works)
5. [How routes are saved](#how-routes-are-saved)
6. [How territory capture works (server, not client)](#how-territory-capture-works-server-not-client)
7. [How ROAM journey recording works (server-verified)](#how-roam-journey-recording-works-server-verified)
8. [How we protect your data](#how-we-protect-your-data)
9. [Client routes / pages](#client-routes--pages)
10. [API reference](#api-reference)
11. [Environment variables](#environment-variables)
12. [Getting started](#getting-started)
13. [Deployment notes](#deployment-notes)
14. [Security audit](#security-audit)

---

## Features & site map

```mermaid
flowchart TD
    subgraph Auth["Authentication"]
        A1[Login / Signup] --> A2[Google OAuth]
        A2 --> A3[Session + bearer token]
        A3 --> A4[Logout / token revocation]
    end

    subgraph Plan["Plan a trip"]
        P1[Route planner home] --> P2[Search origin/destination]
        P2 --> P3[Mapbox directions]
        P3 --> P4[Weather & AQI overlay]
        P4 --> P5[Save trip to history]
    end

    subgraph ROAM["ROAM journey recorder"]
        R1[Record GPS track] --> R2[Save journey]
        R2 --> R3[Photo & video upload]
        R3 --> R4[Shareable story card]
    end

    subgraph Territory["Territory capture"]
        T1[Walk boundary w/ GPS] --> T2[Server verifies track]
        T2 --> T3[Claim territory]
        T3 --> T4[Attack / defend]
        T4 --> T5[Leaderboard]
    end

    subgraph Profile["Profile & history"]
        H1[Trip history] --> H2[Saved places]
        H2 --> H3[Preferences]
        H3 --> H4[Settings]
        H4 --> H5[Leaderboard]
    end

    Auth --> Plan
    Plan --> ROAM
    ROAM --> Territory
    Territory --> Profile
```

### What each part of the website does

| Part of the website | What it does | Where it lives |
|---------------------|--------------|----------------|
| **Login / Register / Google OAuth** | Create account, sign in, sign out, federated Google login | `client/src/components/Login.js`, `server/routes/auth.js` |
| **Route planner** | Search origin/destination, get Mapbox directions, view weather & AQI, choose transport mode | `client/src/pages/RoutePlanner.js`, `server/routes/api.js` |
| **ROAM journey recorder** | Record GPS track, save journey, attach photo + video, build shareable story | `client/src/pages/Terra.js`, `server/routes/terra.js` |
| **Territory capture** | Walk territory boundary with GPS, server verifies you actually traced it, claim it | `client/src/pages/Territories.js`, `server/routes/territory.js` |
| **Territory attack / leaderboard** | Attack other territories, server-tracked laps, empire & carbon leaderboards | `server/routes/territory.js`, `client/src/pages/Leaderboard.js` |
| **Trip history** | Saved trips with distance, duration, CO₂ saved, calories; CSV export | `client/src/pages/TripHistory.js`, `server/routes/api.js` |
| **Saved places** | Home/work shortcuts and favourite destinations | `client/src/pages/SavedPlaces.js`, `server/routes/api.js` |
| **Settings / preferences** | Theme, map style, display name, sustainability priority, goals | `client/src/pages/Settings.js`, `client/src/pages/Preferences.js` |
| **Leaderboard** | Carbon saved and territory/empire rankings across all users | `client/src/pages/Leaderboard.js`, `server/routes/territory.js` |
| **Real-time events** | Capture/steal/activity broadcasts over Socket.IO | `server/socket.js`, `client/src/pages/Territories.js` |

---

## Screenshots

Open the live site and navigate to each page:

| Page | URL |
|------|-----|
| Home / route planner | https://green-route-seven.vercel.app/ |
| Login | https://green-route-seven.vercel.app/login |
| Territory map | https://green-route-seven.vercel.app/territory |
| ROAM recorder | https://green-route-seven.vercel.app/roam |
| Leaderboard | https://green-route-seven.vercel.app/leaderboard |
| Trip history | https://green-route-seven.vercel.app/history |
| Saved places | https://green-route-seven.vercel.app/saved |
| Preferences | https://green-route-seven.vercel.app/preferences |
| Settings | https://green-route-seven.vercel.app/settings |

> Full QA evidence (44 screenshots: light/dark, 1440px & 375px, edge cases) is in `audit/screenshots/` — local only, not committed to this public repository.

---

## System architecture

Here is the complete, connected architecture diagram showing how every piece fits together — from the browser all the way to the database and external APIs.

```mermaid
flowchart TB
    subgraph Client["📱 Client — React (Create React App)"]
        direction TB
        UI[Pages & components<br/>Login • Planner • ROAM • Territory<br/>Leaderboard • Settings • History]
        API[axios API client<br/>Bearer token from localStorage<br/>withCredentials: true]
        Socket[Socket.IO client<br/>Real-time territory events]
        Map[Mapbox GL maps + search<br/>Public pk.* token]
    end

    subgraph Vercel["☁️ Vercel — Frontend hosting<br/>green-route-seven.vercel.app"]
        direction TB
        Proxy[Reverse proxy<br/>/api → Render<br/>/health → Render<br/>/socket.io → Render]
        Build[Static build<br/>client/build/]
    end

    subgraph Internet["🌐 HTTPS / WSS"]
        Client -.->|Same-origin API calls| Proxy
        Client -.->|Socket.IO over WSS| Proxy
    end

    subgraph Render["🖥️ Render — Backend<br/>greenroute-backend-syxi.onrender.com"]
        direction TB
        GW[Express app + global middleware<br/>CORS • helmet • rateLimit • mongoSanitize<br/>originGuard • Cache-Control: no-store]
        
        subgraph Routes["Route groups"]
            Auth[/api/auth<br/>register, login, logout,<br/>google OAuth, exchange]
            Core[/api<br/>route, weather, aqi,<br/>history, saved-places,<br/>preferences, theme, profile]
            Terr[/api/territory<br/>claim, track, attack/lap,<br/>leaderboard, notifications]
            Terra[/api/terra<br/>activities, media, video,<br/>tile proxy]
        end

        Sockets[Socket.IO server<br/>Real-time capture/steal<br/>broadcasts]
    end

    subgraph DB["🗄️ MongoDB (Mongoose)"]
        direction TB
        Users[(User<br/>profiles, tokens,<br/>sessions, prefs)]
        Sess[(sessions<br/>connect-mongo store)]
        TerrD[(Territory,<br/>TerritoryTrack,<br/>TerritoryAttack)]
        TerraD[(TerraActivity,<br/>TerraVideo)]
    end

    subgraph External["🔗 Third-party APIs"]
        Mapbox[Mapbox Directions<br/>+ tiles + geocoding]
        Weather[OpenWeatherMap]
        AQI[WAQI Air Quality]
        Google[Google OAuth 2.0]
    end

    %% Client → Vercel → Render
    UI --> API
    UI --> Socket
    API --> Proxy
    Socket --> Proxy
    Proxy --> GW

    %% Render internal flow
    GW --> Auth
    GW --> Core
    GW --> Terr
    GW --> Terra
    GW --> Sockets

    %% Render → Database
    Auth --> Users
    Auth --> Sess
    Core --> Users
    Terr --> TerrD
    Terra --> TerraD

    %% Render → External APIs
    Core -.->|Server-side only<br/>secret keys never| Mapbox
    Core -.->|Server-side only| Weather
    Core -.->|Server-side only| AQI
    Auth -.-> Google

    %% Styling
    classDef client fill:#e1f5fe,stroke:#01579b,stroke-width:2px
    classDef vercel fill:#e8f5e9,stroke:#1b5e20,stroke-width:2px
    classDef render fill:#fff3e0,stroke:#e65100,stroke-width:2px
    classDef db fill:#f3e5f5,stroke:#4a148c,stroke-width:2px
    classDef ext fill:#ffebee,stroke:#b71c1c,stroke-width:2px
    
    class UI,API,Socket,Map client;
    class Proxy,Build vercel;
    class GW,Auth,Core,Terr,Terra,Sockets render;
    class Users,Sess,TerrD,TerraD db;
    class Mapbox,Weather,AQI,Google ext;
```

### How the pieces connect (step by step)

1. **Browser** loads the React app from Vercel (`green-route-seven.vercel.app`).
2. **Client** makes API calls to the **same origin** (Vercel domain). No direct calls to `onrender.com` — this prevents ad-blockers from blocking the requests (`ERR_BLOCKED_BY_CLIENT`).
3. **Vercel reverse proxy** forwards `/api`, `/health`, and `/socket.io` to the Render backend.
4. **Render Express server** receives the request, runs global middleware (CORS, helmet, rate limiting, NoSQL sanitization, origin guard), then routes to the appropriate route group.
5. **Route handler** validates input, talks to **MongoDB** via Mongoose, and may call third-party APIs (Mapbox, weather, AQI) server-side using secret keys that never reach the browser.
6. **Socket.IO** runs on the same HTTP server for real-time territory events (capture, steal, attack progress).
7. **Response** flows back: Render → Vercel → Browser.

---

## How the server works

The server (`server/server.js`) is a single Express process that:

1. **Connects to MongoDB** via Mongoose (`MONGO_URI`) and creates a `connect-mongo` session store.
2. **Applies global middleware** on every `/api` request:
   - `helmet` — CSP, `script-src 'self'`, `object-src 'none'`, strict `connectSrc`
   - `cors` — allow-list of origins only
   - `originGuard` — state-changing cookie requests need an allowed `Origin`
   - `express-mongo-sanitize` — strips `$`/`__proto__` keys (NoSQL injection protection)
   - Body parser (15 MB limit), cookie parser, `Cache-Control: no-store`
3. **Rate-limits**: 2400 req/15min/IP globally; 15 req/15min/IP on auth; 20 req/15min/user on proxies (route/weather/AQI).
4. **Mounts route groups**: `/api/auth`, `/api`, `/api/territory`, `/api/terra`, plus public `/health`.
5. **Attaches Socket.IO** to the same HTTP server for real-time territory events.
6. **Fails fast on startup** if `COOKIE_KEY` (< 32 chars), `TOKEN_SECRET` (< 32 chars), or `MONGO_URI` is missing.
7. **Keeps itself warm** in production by pinging `/health` every 13 minutes (Render free tier).

---

## How routes are saved

Route planning and trip saving happen **entirely on the server**. The client never sends distance, CO₂, or calorie values it computed itself — the server recomputes everything.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (browser)
    participant V as Vercel proxy
    participant S as Server (Express)
    participant M as Mapbox API
    participant DB as MongoDB

    C->>V: POST /api/route {origin, dest, modes}
    V->>S: POST /api/route (proxied)
    S->>S: validate coords, mode enum
    S->>M: Directions request (server secret key)
    M-->>S: route geometry + distance/duration
    S->>S: cache 3 minutes
    S-->>V: 200 route card
    V-->>C: 200 route card

    C->>V: POST /api/history {route, mode, duration, clientId}
    V->>S: POST /api/history (proxied)
    S->>S: recompute distance via haversine<br/>clamp duration 1-1440 min<br/>CO₂ = distance × modeEmission<br/>calories = distance × factor
    S->>DB: append to user.tripHistory (max 200)<br/>recompute aggregated stats
    DB-->>S: saved
    S-->>V: 201 trip saved
    V-->>C: 201 trip saved
```

### What the server computes (never trusted from client)

| Metric | How it's computed |
|--------|-------------------|
| **Distance** | Haversine formula over route points, capped at 2000 km |
| **Duration** | Clamped to 1–1440 minutes |
| **CO₂ saved** | `distance × (0.21 − modeEmission)` — walking/cycling = 0, transit = 0.04, driving = 0.21 kg/km |
| **Calories** | `distance × 65` (walking) or `distance × 40` (cycling) |
| **Start/end gap** | Route must start/end within 1.5 km of declared places |

Client-supplied metric values are **ignored**. Only server-computed values are stored.

---

## How territory capture works (server, not client)

This is GreenRoute's core differentiator: **territory capture is verified on the server, never trusted from the client.** The client can send a polygon boundary and lat/lng, but the server only accepts a claim if it can prove the user actually walked the boundary.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (browser)
    participant T as Territory route
    participant DB as MongoDB
    participant S as Socket.IO

    C->>C: Walk boundary with GPS on (watchPosition)
    C->>DB: POST /api/territory/track {lat, lng} (repeatedly)
    DB-->>C: store server-stamped track point (TerritoryTrack)

    C->>T: POST /api/territory/claim {boundary polygon}
    T->>T: 1. Validate polygon (closed, no self-intersection,<br/>0.1–5 km perimeter, ≤0.5 km² area)
    T->>DB: 2. Load user + last territory (15-min cooldown)
    T->>DB: 3. Daily claim cap (new accounts 2/day, others 10/day,<br/>rolling 24h)
    T->>DB: 4. Load server track points (last 2h) — NOT client lat/lng
    T->>T: 5. Check evidence: ≥8 points, track fresh (<30s),<br/>≥70% boundary coverage, pace ≤15 km/h
    alt evidence OK
        T->>DB: 6. Three-stage overlap check vs other users<br/>($geoIntersects + bbox + edge intersection)
        alt no overlap
            T->>DB: 7. Write Territory + TerritoryActivity +<br/>Notification in MongoDB transaction
            T->>S: emit capture events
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
| `lat`/`lng` in claim body | Ignored as proof — only a coarse sanity check |
| Client-drawn path/boundary | Re-validated geometrically (closed, no self-intersection, size limits) |
| `isSimulated` flag | Blocked unless `ALLOW_SIMULATION=true` (dev/QA only) |
| **Nothing** — GPS tracking is separate | **Server-stamped `TerritoryTrack` points** with speed/teleport checks |

### Server-side evidence checks before a claim is accepted

1. **Minimum points** — at least 8 server-stamped track points in the last 2 hours
2. **Freshness** — last GPS fix less than 30 seconds old
3. **Boundary coverage** — tracked walk within 40 m of ≥70% of sampled boundary outline
4. **Pace** — time between first/last on-boundary points must be ≥ perimeter at 15 km/h (no driving)
5. **Cooldown** — 15 minutes between a user's own claims
6. **Daily cap** — new accounts (<24 h): 2/day; everyone else: 10/day (rolling 24 h)
7. **Overlap** — three-stage check so no two users own overlapping territory
8. **Adjacent merge** — if new polygon touches user's own territory, they merge

The whole claim (Territory + TerritoryActivity + Notification) is written in a **MongoDB transaction** — all or nothing.

### Territory attack (`POST /api/territory/attack/lap`)

Attacks are also server-authoritative:
- Server creates/updates `TerritoryAttack` and increments laps itself (client's `lapsCompleted` is ignored)
- Minimum elapsed time enforced on **every lap including the first**
- Checkpoints must be near the boundary and ordered
- When `lapsCompleted ≥ requiredLaps` (defense level), ownership transfers, notification written, capture/steal Socket.IO events emitted

---

## How ROAM journey recording works (server-verified)

ROAM (TERRA) is GreenRoute's Strava-style journey recorder. A user records a real GPS track, and the server turns it into a journey with authoritative metrics, an optional photo, an optional video clip, and a shareable story card. **The server is the authority** — the client never sends distance, CO₂, or calorie values it computed itself.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (browser)
    participant T as Terra route
    participant DB as MongoDB

    C->>C: Record GPS track via watchPosition<br/>(lat, lng, ts, elevation)
    C->>T: POST /api/terra/activities {route, mode, startTime,<br/>endTime, title, caption, ...}
    T->>T: Validate route (2–4000 points, valid coords, end ≥ start)
    T->>T: Compute metrics server-side (terraMath utils)
    T->>T: distanceKm, avgSpeedKmh, maxSpeedKmh<br/>elevationGain/lossM, co2SavedKg,<br/>caloriesKcal, ecoScore (0–100)
    T->>DB: Write TerraActivity scoped to req.user.id<br/>(own collection, never in User doc)
    T-->>C: 201 journey created + hasPhoto/hasVideo flags

    alt Photo
        C->>T: POST /api/terra/media (multipart, max 8 MB, image/*)
        T->>T: Validate magic bytes (PNG/JPEG/WebP/GIF),<br/>reject fake bytes
        T->>T: Convert to base64 data URI
        C->>T: PATCH /api/terra/activities/:id {photo: dataURI}
        T->>DB: Store photo inside activity document<br/>(no files on disk)
    end

    alt Video
        C->>T: POST /api/terra/activities/:id/video<br/>(multipart, max 12 MB, mp4/webm/mov)
        T->>T: Validate magic header (ftyp/EBML), min 1 KB,<br/>MIME match
        T->>DB: Upsert TerraVideo binary (no disk)
        C->>T: GET /api/terra/activities/:id/video<br/>(HTTP Range streaming, 206)
        T->>DB: Stream video bytes with nosniff
    end

    C->>T: PATCH /api/terra/activities/:id {title, caption, bg,<br/>mapStyle, cardStats}
    T->>T: Sanitize title/caption/videoCaption; ignore client metrics
    T->>DB: Update story fields only
    T-->>C: 200 story updated

    C->>T: GET /api/terra/activities/:id
    T->>DB: Read own activity (+ hasVideo), 404 if not owner
    T-->>C: 200 journey detail for share card
```

### What the client sends vs. what the server actually uses

| Client sends | Server actually uses / computes |
|--------------|---------------------------------|
| Route points (lat/lng/ts) | Validated, stored as raw track |
| Distance / duration / CO₂ / calories | **Ignored** — recomputed by `computeMetrics`/`ecoMetrics` from track |
| Mode | Validated against enum (`walkrun`, `walking`, `running`, `cycling`, `driving`) |
| Title / caption | Sanitized, truncated (80 / 220 chars) |
| Photo file | Magic-byte validated (not just MIME), max 8 MB, base64 data URI in MongoDB |
| Video file | Magic-header validated (ftyp/EBML), min 1 KB, max 12 MB, binary in `TerraVideo` |

### Server-computed metrics (never trusted from client)

All metrics computed in `server/utils/terraMath.js` from the recorded GPS track:
- **distanceKm** — haversine over consecutive route points
- **durationSec** — `endTime − startTime`, clamped
- **avgSpeedKmh / maxSpeedKmh** — derived from point-to-point speeds
- **elevationGainM / elevationLossM** — summed from GPS elevation points
- **co2SavedKg** — distance × mode emission factor
- **caloriesKcal** — distance × 65 (walking) or × 40 (cycling)
- **ecoScore** — 0–100 sustainability score

### Media handling — nothing touches disk

- **Photos** (max 8 MB): `multer.memoryStorage()`, magic-byte detection confirms real PNG/JPEG/WebP/GIF, stored as base64 data URI inside `TerraActivity.photo`
- **Videos** (max 12 MB): memory storage, MIME filter, magic-header check, min 1 KB, stored as binary `TerraVideo`, served with HTTP Range (206) + `nosniff`
- **Ownership**: every media read/write scoped to `req.user.id` — user B cannot access user A's media (404). Deleting a journey also removes its video.

---

## How we protect your data

Security is layered across transport, authentication, authorization, input validation, and real-time events.

```mermaid
flowchart TD
    subgraph Transport["🔒 Transport & network"]
        T1[HTTPS / WSS only]
        T2[Vercel proxy — no direct onrender.com<br/>calls from browser (avoids ad-blocker blocking)]
        T3[CORS allow-list + originGuard]
        T4[Helmet Content Security Policy<br/>script-src 'self', object-src 'none']
        T5[X-Content-Type-Options: nosniff]
    end

    subgraph AuthN["🔑 Authentication"]
        A1[Session cookie gr.sid<br/>httpOnly, SameSite=None, Secure]
        A2[HMAC-SHA256 bearer token<br/>30-day expiry]
        A3[tokenVersion revocation<br/>on logout / email change]
        A4[Constant-time signature comparison]
    end

    subgraph AuthZ["🛡️ Authorization & scoping"]
        Z1[ensureAuth on every /api route]
        Z2[Every query filtered by req.user.id]
        Z3[Cross-user access → 404 (no IDOR)]
        Z4[Leaderboard exposes public fields only]
    end

    subgraph Input["📝 Input validation & sanitization"]
        I1[express-mongo-sanitize<br/>NoSQL injection protection]
        I2[Type + range + enum checks<br/>on every field]
        I3[Uploads validated by magic bytes<br/>not just MIME type]
        I4[Client-supplied metrics ignored<br/>server recomputes everything]
    end

    subgraph Realtime["⚡ Real-time (Socket.IO)"]
        R1[Socket handshake authenticated<br/>(session or bearer token)]
        R2[tokenVersion checked on connect]
        R3[No raw io.emit to everyone<br/>events scoped to relevant users]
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
| **Sessions** | `express-session` + `connect-mongo` (MongoDB store). Cookie `gr.sid` is `httpOnly`, `SameSite=None; Secure` in production, 24 h maxAge. Login regenerates session. |
| **Bearer tokens** | HMAC-SHA256 signed with `TOKEN_SECRET` (≥32 chars), constant-time comparison, 30-day lifetime, no future timestamps. `tokenVersion` embedded; logout/email change bumps it and revokes all tokens. Tokens never in URLs. |
| **Per-request auth** | `ensureAuth` checks Passport session **or** validates bearer token **and** `tokenVersion` against user record. Returns 401 if revoked/missing. |
| **Authorization / IDOR** | Every route scopes queries by `req.user.id`. User B cannot read/write User A's history, saved places, ROAM journeys, photos, or videos (404 cross-user). Leaderboard/stats expose public fields only. |
| **NoSQL injection** | `express-mongo-sanitize` strips `$`/`__proto__` keys. `sortBy` on leaderboards is allowlisted. |
| **Rate limiting** | Global 2400/15min/IP; auth 15/15min/IP; proxies 20/15min/user. 15 MB body cap; oversized → 413. |
| **CORS / origin** | `originGuard` rejects state-changing cookie requests from disallowed origins. Socket.IO uses same CORS allow-list. |
| **Uploads** | Photos (max 8 MB) and videos (max 12 MB) validated by **magic bytes**, stored in MongoDB (no local disk), served with `nosniff`. |
| **Cache** | All `/api` responses set `Cache-Control: no-store` — user-specific JSON never cached. |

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
| POST | `/api/terra/media` | Photo upload (max 8 MB, image/*, magic-byte validated) |
| GET | `/api/terra/activities` | List own journeys (limit 100) |
| POST | `/api/terra/activities` | Create ROAM journey — metrics server-side |
| GET | `/api/terra/activities/:id` | Read own journey (+ hasVideo), 404 if not owner |
| PATCH | `/api/terra/activities/:id` | Edit story fields; client metrics ignored |
| DELETE | `/api/terra/activities/:id` | Delete own journey + video |
| GET/POST/DELETE | `/api/terra/activities/:id/video` | Stream/upload/remove video (max 12 MB, Range 206) |
| GET | `/api/terra/tile/:z/:x/:y` | Authenticated map-tile proxy |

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
| `REACT_APP_MAPBOX_API_KEY` | Public Mapbox token (`pk.*`) — compiled into bundle |
| `REACT_APP_API_URL` | Optional API base URL override (unset = same-origin via Vercel) |

> Never commit a real `.env`. Only `.env.example` templates are safe to commit. This repo is public — `audit/` and `server/.env.test` are intentionally gitignored.

---

## Getting started

Requires Node.js 18+ and a MongoDB instance.

```bash
# 1. Install dependencies (client + server)
npm run install-all

# 2. Configure environment (never commit real .env files)
cp server/.env.example server/.env     # fill in MONGO_URI, COOKIE_KEY, TOKEN_SECRET, …
cp client/.env.example client/.env     # add the public Mapbox pk.* token

# 3. Run both apps concurrently
npm run dev                            # client :3000 + API :5000

# Or run only the API
npm start                              # node server/server.js  (PORT default 5000)
```

The API exposes `/health` for uptime checks. In production the server pings itself every 13 minutes to stay warm on the free Render tier.

---

## Deployment notes

| Platform | Role | Details |
|----------|------|---------|
| **Render** | Backend | Root directory `server`, start command `npm start`. Set all server env vars in the Render dashboard. |
| **Vercel** | Frontend | Builds `client/`; `vercel.json` proxies `/api`, `/health`, `/socket.io` to Render. Set `REACT_APP_MAPBOX_API_KEY` in Vercel dashboard. |

### Important: same-origin proxy (fixes ad-blocker blocking)

All client API calls go to the **Vercel domain** (`green-route-seven.vercel.app`), and Vercel proxies them to Render. Do **not** set `REACT_APP_API_URL` to the Render URL in Vercel — leave it unset so the client stays same-origin. This prevents ad-blockers/privacy extensions from blocking direct `onrender.com` requests (`ERR_BLOCKED_BY_CLIENT`).

### Production checklist
- [ ] Set `NODE_ENV=production` on the server
- [ ] Set `COOKIE_KEY` and `TOKEN_SECRET` (≥32 chars each) — server refuses to start otherwise
- [ ] Set `MONGO_URI` to a production MongoDB (replica set required for transactions)
- [ ] Set `CLIENT_URL` to your Vercel domain
- [ ] Set `SERVER_URL` for keep-alive ping and CSP
- [ ] Configure Mapbox/OpenWeatherMap/WAQI keys
- [ ] Do **not** commit `.env`, `audit/`, or `server/.env.test`

---

## Security audit

A full QA + security audit was completed on 2026-12-22 (22 findings: 2 Critical, 5 High, 6 Medium, 9 Low). The audit artifacts — `audit/REPORT.md`, `audit/inventory.md`, `audit/DESIGN-batch2.md`, `audit/FIXES.md`, `audit/DEPLOY.md`, `audit/UI-SWEEP.md`, and 44 screenshots — are **local only** and intentionally not committed to this public repository.

Key takeaways:
- Access scoping (IDOR checks), CORS/Origin protection, sanitized rendering, upload ownership, and most validation passed.
- The audit recommends strengthening server-authoritative territory capture and fixing the bearer-token leak to third-party hosts — see `audit/REPORT.md` locally for details.

---

*Built with MERN · Mapbox GL · Socket.IO · MongoDB*
