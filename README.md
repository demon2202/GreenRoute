# GreenRoute

[![GitHub: demon2202](https://img.shields.io/badge/GitHub-demon2202-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/demon2202)

**Eco-friendly, territory-based navigation.** Plan low-carbon routes, save the places you use often, track your trip history, claim real-world territory by walking its boundary, and record ROAM journeys with photos, video and shareable story cards.

GreenRoute is a full-stack MERN application built around one idea: the greenest trip is the one you can see, compare and feel good about taking. It recommends walking, cycling and transit options, shows the carbon each choice avoids, and turns everyday movement into something worth returning to — a ledger of trips, a map of ground covered, and a journal of journeys.

The repository contains two apps:

| Folder | App | Stack |
|--------|-----|-------|
| `client/` | React frontend | Create React App, Mapbox GL, Socket.IO client |
| `server/` | Express API | Node.js, MongoDB/Mongoose, Passport, Socket.IO |

**Screenshots.** Every image in this README was captured from GreenRoute running against an isolated documentation dataset (a demo account for **Maya Rao** plus a small set of demo people in Bhopal). No real user accounts, emails, trips or locations appear in the screenshots.

---

## Table of contents

1. [What is GreenRoute?](#what-is-greenroute)
2. [Pages & screenshots](#pages--screenshots)
3. [System architecture](#system-architecture)
4. [How the server works](#how-the-server-works)
5. [How routes are saved](#how-routes-are-saved)
6. [How territory capture works](#how-territory-capture-works)
7. [How ROAM journey recording works](#how-roam-journey-recording-works)
8. [How we protect your data](#how-we-protect-your-data)
9. [Client routes / pages](#client-routes--pages)
10. [API reference](#api-reference)
11. [Environment variables](#environment-variables)
12. [Getting started](#getting-started)
13. [Deployment notes](#deployment-notes)
14. [Security summary](#security-summary)

---

## What is GreenRoute?

| Part of the product | What it does | Where it lives |
|---------------------|--------------|----------------|
| **Login / accounts** | Create an account, sign in with email/password or Google, sign out | `client/src/components/Login.js`, `server/routes/auth.js` |
| **Route planner** | Search origin/destination, compare low-carbon routes, view weather & air quality, navigate | `client/src/pages/RoutePlanner.js`, `server/routes/api.js` |
| **Saved places** | Keep frequently used destinations with a preferred mode and one-tap planning | `client/src/pages/SavedPlaces.js`, `server/routes/api.js` |
| **Trip history** | Review logged trips, repeat routes, export CSV, clear history | `client/src/pages/TripHistory.js`, `server/routes/api.js` |
| **Preferences** | Choose transport modes, route priority, comfort limits and a monthly carbon goal | `client/src/pages/Preferences.js`, `server/routes/api.js` |
| **Settings** | Profile, appearance (light/dark/system), map colours | `client/src/pages/Settings.js`, `client/src/mapTheme.js` |
| **Leaderboard** | Carbon-saving and territory standings with podium and searchable table | `client/src/pages/Leaderboard.js`, `server/routes/territory.js` |
| **Territory capture** | Walk a closed loop with GPS to claim ground, inspect the map, attack rival cells | `client/src/pages/Territories.js`, `server/routes/territory.js` |
| **ROAM journey recorder** | Record GPS journeys, attach photo/video, build 9:16 story cards, view journey detail | `client/src/pages/Terra.js`, `client/src/pages/terra/*`, `server/routes/terra.js` |
| **Real-time events** | Socket.IO pushes attack progress and stolen-territory notices to the affected users | `server/socket.js`, `server/routes/territory.js` |

### Project layout

```
client/
  src/
    App.js                 routes, auth bootstrap, theme wiring
    mapTheme.js            map-colour preference (normal / dark)
    components/            Layout (sidebar + mobile drawer), Login, SearchBox, UIProvider
    pages/                 RoutePlanner, SavedPlaces, TripHistory, Preferences,
                           Settings, Leaderboard, Territories, Terra
    pages/terra/           ROAM home, record, story, detail, map & canvas helpers
server/
  server.js                Express app, middleware, sessions, Socket.IO bootstrap
  socket.js                authenticated Socket.IO setup
  routes/                  auth.js, api.js, territory.js, terra.js
  models/                  User, Territory, TerritoryActivity, TerritoryTrack,
                           TerritoryAttack, Notification, TerraActivity, TerraVideo
  utils/                   terraMath.js, territoryShape.js, token.js
```

---

## Pages & screenshots

```mermaid
flowchart LR
    Login["Login / Create account"] --> Planner["Route Planner"]
    Planner --> Saved["Saved Places"]
    Planner --> History["Trip History"]
    Planner --> Prefs["Preferences"]
    Saved --> Planner
    History --> Planner
    Prefs --> Planner
    Login --> Territory["Territory"]
    Login --> Roam["ROAM"]
    Login --> Boards["Leaderboard"]
    Login --> Settings["Settings"]
    Territory --> Boards
```

| Page | Route | Core job |
|------|-------|----------|
| Login & accounts | `/login` | Sign in or create an account |
| Route Planner | `/` | Compare low-carbon routes and navigate |
| Saved Places | `/saved` | Plan a trip to a saved destination in one click |
| Trip History | `/history` | Review, repeat and export logged trips |
| Preferences | `/preferences` | Tune modes, route priorities, comfort limits and monthly target |
| Settings | `/settings` | Manage profile, appearance and map colours |
| Leaderboard | `/leaderboard` | Compare carbon impact and territory standings |
| Territory | `/territory` | Claim and defend real-world cells by walking the boundary |
| ROAM | `/roam` (`/terra` redirects here) | Record journeys and turn them into story cards |
| Mobile navigation | all pages | Full navigation and live impact summary on small screens |

### Login & accounts

![GreenRoute login page with a map illustration and sign-in form](docs/screenshots/login.png)

**What it does.** A split-screen entry point: the left side tells the brand story with a live Mapbox route visual over Bhopal (route length, CO₂ avoided, mode), while the right side hosts **Sign in** and **Create account** tabs, a **Continue with Google** button, email/password fields and inline validation.

**How it works.** `/login` is the only public page; any other route redirects here when there is no valid session, and authenticated visitors are sent to `/`. Email sign-in posts to `/api/auth/login`, registration to `/api/auth/register`. The server rate-limits both (and the Google routes) at 15 requests per 15 minutes per IP, verifies passwords with bcrypt, regenerates the session on login and returns a signed bearer token alongside the `gr.sid` session cookie. Google sign-in runs the OAuth redirect through `/api/auth/google` and `/api/auth/google/callback`, then exchanges a single-use code via `POST /api/auth/exchange`. Errors such as an expired session, an existing email linked to Google, or an unverified Google address are shown in plain language.

**Why it matters.** Every personal feature — trips, saved places, ROAM media, territory — sits behind authentication. The login page sets the tone for the product (low-carbon travel, clear practical value) and offers Google as an optional shortcut without making it mandatory.

---

### Route Planner

![Route planner in its empty state, ready for an origin and destination](docs/screenshots/planner-empty.png)

![Route planner showing a planned Home to Work cycle route with carbon, energy and elevation details](docs/screenshots/planner-routes.png)

![Route planner asking for a starting point after a destination was chosen from Saved Places](docs/screenshots/planner-origin-prompt.png)

![Route planner in dark mode with a black map, route line and carbon cards](docs/screenshots/planner-dark.png)

**What it does.** The Route Planner is the app's home page and main workspace.

- **Set the trip.** Choose an origin and destination through search, the current location, a map click, Home/Work shortcuts, or a destination handed over from Saved Places or Trip History. Swap the two points at any time.
- **Compare modes.** Walk / Run, Cycle and Transit are compared side by side. Route cards show the recommended or fastest option, travel time, distance, CO₂ avoided, energy / calories, tree-days offset and an elevation profile; walking and cycling routes include turn-by-turn steps.
- **Navigate.** Starting a route switches the map into navigation with progress along the polyline, remaining distance and ETA, a voice toggle and recenter. A trip is written to history only after real GPS movement is verified.
- **Read the conditions.** Weather and air-quality cards give temperature, humidity, wind, visibility and an AQI band with plain-language guidance.
- **Use the map.** Switch between standard and black map colours, toggle 3D buildings, traffic and satellite layers, change departure time, revisit recent routes and open the **Weekly eco report**.
- **Stay out of dead ends.** Choosing the same origin and destination is rejected with a clear message. Choosing only a destination (for example from Saved Places when location permission is denied) shows the origin prompt with a **Use current location** action. Once both ends are set, the search form collapses into a **Route query** summary pill with **Edit**, so the planner never falls back to asking "Where to?" while routes load.

**How it works.** `RoutePlanner.js` calls `POST /api/route`, which proxies Mapbox Directions server-side using `MAPBOX_API_KEY`, caches results for three minutes and is limited to 20 requests per 15 minutes per user. Walking and cycling are routed by Mapbox; Transit uses the same planning shell with honest stop-level guidance rather than invented service data. `/api/weather` and `/api/aqi` proxy OpenWeatherMap and WAQI behind the same user rate limit. Saved origins/destinations and Home/Work shortcuts are loaded from the API, while recent routes live in local storage (`gr_recent_routes`).

Preferences come into play automatically: enabled transport modes, the sustainability priority (Eco First, Balanced, Speed First) and maximum walking/cycling distances filter or order what is offered. Same-place detection uses haversine distance (≤ 25 m) across search selection, map-click destination, quick destination, deep links and `planRoute`, so every entry path behaves consistently. Weather and air-quality cards are requested for the destination coordinates and refreshed when the destination changes; client-side caching keeps repeat views instant. When a journey completes, the planner sends the route geometry to `POST /api/history`; the server recomputes distance, CO₂ and calories and stores the trip (a local copy is kept as an offline fallback).

**Why it matters.** Most people want to travel greener but do not know what it costs in time or effort. The planner puts carbon next to time and distance at the moment of choice, surfaces health-relevant air quality, and removes the small points of friction — retyping an address, guessing which mode is offered, or losing the form after choosing a place — that would otherwise push someone back to the car.

---

### Saved Places

![Saved places page listing five demo places with categories, thumbnails and Plan route actions](docs/screenshots/saved-places.png)

**What it does.** A tidy directory of the addresses used most often. Summary tiles show how many places are saved (and how many were added this month), CO₂ saved, and the most common preferred mode. A search box and category chips (**All**, **Home Base**, **Workplace**, **Studio & Office**, **Park & Nature**) filter the list. Each row has a static Mapbox thumbnail, category and added date, place name, address, preferred mode, **Plan route** action and delete button. **Add place** opens a focused modal for name, category (including **Fitness & Health** and **Saved Place**), preferred mode (walking or cycling) and address or landmark.

**How it works.** `GET /api/saved-places` loads the account's places; the list is cached locally (`gr_saved_places`) so it renders immediately. Adding a place geocodes the typed address through Mapbox Places when a token is configured and saves via `POST /api/saved-places` (if the API is unreachable the place is kept on the device and labelled as such). Deleting calls `DELETE /api/saved-places/:id`. **Plan route** stores the chosen coordinates in `sessionStorage.gr_quick_destination` and navigates to `/`; the Route Planner picks it up as the destination and either completes the plan or shows the origin prompt from the screenshot above. Destinations can also be saved directly from the planner's bookmark button.

**Why it matters.** Friction is the enemy of green habits. Keeping frequent destinations with their preferred mode turns "maybe I'll cycle" into two clicks, and the compact summary reinforces how much carbon those regular choices have already avoided.

---

### Trip History

![Trip history page with 26 logged journeys, summary statistics and Repeat route actions](docs/screenshots/history.png)

**What it does.** A chronological ledger of every logged trip. Three summary cards show total CO₂ saved (with change this month), total journeys (and this month), and the primary mode with its share of trips. Search and mode chips (**All**, **Walking**, **Cycling**, **Driving**, **Transit**) narrow the list. Each journey row presents a small route map thumbnail, date and time, mode, origin → destination, duration, distance and CO₂ saved, with a **Repeat route** shortcut. The header also offers CSV export and a confirmed **Clear history** action.

**How it works.** `GET /api/history` returns the newest trips first (up to 200 are retained). Entries are created by the Route Planner after verified travel through `POST /api/history`: the server validates the geometry, recomputes the distance with haversine, clamps duration, derives CO₂ saved and calories, and deduplicates submissions by `clientId`. **Repeat route** passes the trip's places, coordinates and mode to `/?from=…&to=…&from_coords=…&to_coords=…&mode=…`. CSV export is generated in the browser with RFC 4180 quoting and formula-prefix escaping (so a place name starting with `=` cannot become a spreadsheet formula). Clearing calls `DELETE /api/history` after confirmation.

**Why it matters.** A carbon receipt makes impact visible over time and gives people a reason to keep choosing low-carbon trips. One-click repeat turns history into a planning shortcut, and export lets someone keep their own record.

---

### Preferences

![Preferences page showing transport options, route priorities, comfort limits and shortcuts](docs/screenshots/preferences.png)

**What it does.** The controls that shape every route recommendation.

- **Transport options** — enable Walking, Cycling and/or Mixed Routes (at least one stays active).
- **Route priorities** — choose **Eco First** (lowest emissions), **Balanced** (optimal balance of time and CO₂) or **Speed First** (fastest available route).
- **Comfort limits** — sliders for maximum walking distance (1–20 km) and maximum cycling distance (1–50 km), each with an estimated time hint.
- **Home and work shortcuts** — explains how to set Home/Work from the planner and links straight there.
- **Monthly target** — a monthly CO₂ reduction goal (10–200 kg in steps of 10) with a forest-equivalent visual; one mature tree is treated as absorbing roughly 20 kg per year. A sticky save bar appears whenever there are unsaved changes.

**How it works.** Preferences load from `GET /api/preferences` and save via `POST /api/preferences` with server-side validation (enums for priority and modes, numeric ranges for distances and goal). The planner reads the same record when ranking modes and routes and when showing the monthly goal in its header; the weekly eco report also grades progress against the goal. Changes stay local until the user saves them; Discard reverts the form to the last saved values.

**Why it matters.** Sustainability is personal. Some people will accept a longer walk to avoid emissions, others need speed. Making those trade-offs explicit keeps suggestions realistic, prevents routes that exceed someone's comfort (for example, a 12 km walk), and turns an abstract carbon target into a visible monthly commitment.

---

### Settings

![Settings page with profile fields, appearance choices and map colour options](docs/screenshots/settings.png)

**What it does.** Profile and device appearance in one calm page. The **Profile** section edits display name and email, shows a live preview card with initials-based avatar, and reminds the user that their email stays private. **Appearance** offers Light, Dark and System, applied immediately. **Map colours** chooses Standard colours or Black independently of the app theme.

**How it works.** Saving the profile calls `PUT /api/profile`; changing the email requires the current password, bumps `tokenVersion` (revoking old tokens) and returns a fresh token so the current device stays signed in. Initials are derived from the display name. Theme changes update the UI context and `localStorage.gr_theme` immediately, then sync through `POST /api/theme`. Map colour is stored separately in `localStorage.gr_map_style` and synced through `POST /api/mapstyle`; until someone chooses, the Route Planner starts in standard colours and ROAM starts in black.

**Why it matters.** Accessibility and comfort matter — light screens for daylight, dark screens for night rides — and the map colour preference should follow the user across Route Planner and ROAM. Keeping email private while showing a friendly display name and avatar lets leaderboards feel social without exposing contact details.

---

### Leaderboard

![Carbon leaderboard with the user ranked third, podium and standings table](docs/screenshots/leaderboard-carbon.png)

![Territory leaderboard with territory scores, area owned, captures and defenses](docs/screenshots/leaderboard-territory.png)

**What it does.** Two friendly competitions share one page.

- **Carbon** ranks people by CO₂ saved, distance or journeys. The personal standing card shows rank, the selected total, journey count, equivalences (trees, petrol kilometres avoided, phone charges, plastic bottles) and a percentile bar. Below it are the top-three podium and a searchable **Standings** table.
- **Territory** ranks by territory score, area owned, captures or defenses. It adds **Most active today** and **Most aggressive** callouts, a top-three podium and a standings table with territory points, area in km², captures and defenses.

**How it works.** Carbon data comes from `GET /api/leaderboard`; territory data from `GET /api/territory/leaderboard`, with `/leaderboard/active` and `/leaderboard/aggressive` feeding the callouts. Rankings are derived from server-stored aggregates and leaderboard sort options are allowlisted; the server exposes only public fields (display name, avatar initials, aggregate stats) — never emails or private trip data. Results are cached briefly in the client and refreshed when the board or sort option changes.

**Why it matters.** Lightweight social proof works. Seeing that neighbours are saving carbon or holding nearby ground makes participation feel normal, gives people a reason to come back, and celebrates both low-carbon travel and active exploration.

---

### Territory

![Territory map showing colour-coded claimed cells around Bhopal, claim panel and nearby activity feed](docs/screenshots/territory-map.png)

**What it does.** Territory turns a walk, run or ride into a claim on the map. The left panel shows the user's area (km²), score and cells held, offers **World view** and **Follow GPS**, explains when to zoom to street level to capture, and starts GPS tracking. **Nearby activity** lists recent captures, defenses and steals with who, what and when. On the map, claimed cells are drawn in their owner's colour with an initial label; clicking a cell opens its **Territory Profile**. Once near a rival cell, the attacker can start an attack and walk perimeter checkpoint laps to take it over. Notifications and live events keep both sides informed.

**How it works.** All capture logic is server-authoritative:

1. **Track.** While GPS is on, the browser posts positions to `POST /api/territory/track`. The server stamps and stores them as `TerritoryTrack` points, applying throttling, retention (2 hours) and teleport/speed sanity checks.
2. **Claim.** `POST /api/territory/claim` accepts a closed polygon boundary and re-validates its geometry, perimeter (100 m–5 km) and area (≤ 0.5 km²). It then checks the user's server-stamped track from the last 2 hours: at least 8 points, the latest fix no older than 30 seconds, at least 70% of sampled outline points covered within 40 m, and elapsed time no faster than 15 km/h around the perimeter. Cooldowns (15 minutes between claims) and rolling 24-hour caps (2 for accounts under 24 hours old, 10 otherwise) apply, along with overlap checks against other owners and merging with the user's own adjacent territory. Territory, activity and notification writes happen in a MongoDB transaction.
3. **Attack.** `POST /api/territory/attack/start` requires recent server-stamped GPS evidence near the perimeter. Each `POST /api/territory/attack/lap` validates a fresh perimeter track point, minimum elapsed time for the lap (including the first) and ordered checkpoints; the client's lap count is never trusted. When the required laps are completed, ownership transfers in a transaction.
4. **Live updates.** The server pushes `attackProgress` to the attacker and owner rooms and `territoryStolen` to the previous owner's room over an authenticated Socket.IO connection (each socket joins `user:<id>` after session or token verification).
5. **Reading the map.** `GET /api/territory/territories` returns cells inside the current viewport bounds (or globally when zoomed out). Each territory stores a GeoJSON `shape` mirror with a 2dsphere index for efficient viewport queries; notifications, contested cells, activity and inspect endpoints round out the page.

**Why it matters.** Territory gives walking and cycling a playful, place-based reward and makes "ground covered" literal. Because claims and attacks require server-verified physical movement at human pace, the game stays fair and rewards real activity rather than taps on a screen.

---

### ROAM (journey recorder)

ROAM lives at `/roam` (the old `/terra` path redirects there) and has four views stored in the URL (`?view=record|story|detail&id=…`) so refreshes and back/forward navigation work naturally.

#### ROAM home

![ROAM home dashboard with journey stats, weekly progress, latest journey card and recent journeys](docs/screenshots/roam-home.png)

**What it does.** "Your roads, remembered." The dashboard shows lifetime totals (journeys, distance, CO₂ avoided), a **Start journey** button with a Cycling / Walk + Run mode toggle, a **This Week** progress ring against the weekly distance goal with distance, climbed and moving time, a monthly summary (rides, climbed, longest, tree and driving equivalents), the latest journey as a 9:16 card, and a **Recent journeys** gallery whose cards open full-screen.

**How it works.** `GET /api/terra/activities` returns the account's latest journeys (up to 100, newest first). The home view aggregates lifetime/week/month totals from those server-returned records and draws the latest card's route on canvas. Selecting a mode opens the recorder with that mode preselected.

**Why it matters.** A personal outdoor journal makes everyday active travel feel worth recording. Progress rings, streaks of weekly distance and carbon equivalents give gentle motivation without turning the page into a spreadsheet.

#### Recording a journey

![ROAM recorder in dark mode showing live timer, route trace and distance and speed cards](docs/screenshots/roam-record.png)

**What it does.** A full-screen recording view with a dark map, a large elapsed timer, a **Recording** status pill, live route trace, distance, average speed, current speed, GPS point count, **Pause** and **Finish**. Finishing opens the story editor.

**How it works.** The browser's geolocation `watchPosition` supplies latitude, longitude, timestamp and optional elevation; the route is drawn as it grows. On **Finish**, the client sends the raw track, mode, start/end times and optional title to `POST /api/terra/activities`. The server requires 2–4000 valid points, valid timestamps with end not before start, and a supported mode (`walkrun` or `cycling`), then recomputes every metric in `server/utils/terraMath.js`: haversine distance, duration, average/max speed (with per-mode sanity caps), elevation gain/loss, CO₂ saved, calories and an eco score. Client-supplied metric values are discarded.

**Why it matters.** Recording should be one tap and zero fiddling. Because all numbers come from the raw GPS track and server-side math, the journey is trustworthy when it later appears on the dashboard or a story card.

#### Story editor

![ROAM story editor with a live 9:16 preview, map or photo background, map colours, video upload and text fields](docs/screenshots/roam-story.png)

**What it does.** "Make it yours." A live 9:16 preview sits beside editing controls: background **Map** or **Photo**, map colours **Black** or **Standard**, an optional **Journey video** clip (MP4, WebM or MOV, up to 12 MB) with a short overlay caption, a title, and a personal note. The preview updates instantly. Actions save the story, **Download PNG**, **Share** (native share where available, otherwise download), and download a captioned video when a clip is attached.

**How it works.** Text and style edits are saved with `PATCH /api/terra/activities/:id` (title, caption, video caption, background, map style, card stats); the server sanitizes and length-limits each field and ignores any metric fields. Photos are uploaded to `POST /api/terra/media` (multipart, max 8 MB, `image/*`, verified by magic bytes for PNG/JPEG/WebP/GIF) and stored as a base64 data URI inside the activity — nothing is written to disk. Videos are uploaded to `POST /api/terra/activities/:id/video` (multipart, max 12 MB, minimum 1 KB, magic-header and MIME validation) and stored as binary in `TerraVideo`. The card is rendered in the browser on a canvas; basemap tiles for export come through the authenticated `GET /api/terra/tile/:z/:x/:y` proxy, which caches Carto/OpenStreetMap tiles server-side so the canvas stays untainted. Only the owner can read or modify the journey or its media (requests for someone else's journey return 404).

**Why it matters.** A story card turns a routine ride or walk into something shareable that looks good and carries real numbers — distance, pace, elevation, carbon avoided. Keeping media in MongoDB without a disk upload path simplifies deployment and removes a common source of orphaned files and path traversal bugs.

#### Journey detail

![ROAM journey detail page with full-screen route map, metrics strip and Share card / Edit story actions](docs/screenshots/roam-detail.png)

**What it does.** A full-screen view of one journey: the route drawn over a black or colour map, title, date, mode, **Share card**, **Edit story**, **Delete**, the metrics strip (distance, time, speed, CO₂ saved, elevation gain and eco score), and an **Analysis** drawer with splits and climbing details. If a video was attached, it can be played in an overlay.

**How it works.** `GET /api/terra/activities/:id` returns the journey only if it belongs to the signed-in user (404 otherwise), including `hasPhoto`/`hasVideo` flags. Videos stream from `GET /api/terra/activities/:id/video` with HTTP Range support (206) and `X-Content-Type-Options: nosniff`. Sharing re-renders the card from stored data; deleting calls `DELETE /api/terra/activities/:id` and also removes the attached `TerraVideo`. The detail map opens in the style saved on the story card, and toggling map colours persists the shared preference.

**Why it matters.** Detail is where a recorded activity becomes a keepsake: the route is the hero, the numbers are the proof, and sharing or editing is one click away. Owner-scoped reads keep location history and personal media private by default.

---

### Mobile navigation

![GreenRoute mobile drawer showing brand, Plan a trip, workspace links, weekly impact and account controls](docs/screenshots/mobile-drawer.png)

**What it does.** On small screens the desktop sidebar becomes a top header and a slide-in drawer. The drawer contains the GreenRoute brand, a prominent **Plan a trip** button, the full workspace navigation (Routes, Territory, Roam, Leaderboard, Trip history, Saved places, Preferences), a **This week** impact card (CO₂ avoided, journeys, distance, level and a link to Standings) and account controls (Dark mode switch, Settings, Sign out).

**How it works.** `client/src/components/Layout.js` wraps every authenticated page. The sidebar is always visible on desktop and toggled by the header on mobile; the drawer closes on route change, on backdrop click and on `Escape`, and the menu toggle and navigation landmarks carry accessible labels. Impact numbers come from `GET /api/stats`, refresh on focus, on navigation and every 45 seconds, and react immediately to the `gr:stats-updated` event fired after a completed trip or journey. The theme switch writes `gr_theme` and syncs to `/api/theme`.

**Why it matters.** Territory walks and ROAM journeys happen on phones, so navigation has to be just as complete on a small screen. Keeping live impact visible in the drawer reminds people of their progress wherever they are in the app, and one-tap theme switching keeps screens comfortable outdoors at night.

---

## System architecture

Here is how the pieces connect, from the browser to MongoDB and the external providers.

```mermaid
flowchart TD
    subgraph Client["Client - React (Create React App)"]
        direction TB
        UI["Pages and components"]
        API["axios API client"]
        Socket["Socket.IO client"]
        Map["Mapbox GL maps"]
    end

    subgraph Vercel["Vercel - frontend hosting"]
        direction TB
        Build["Static build client/build/"]
        Proxy["Same-origin reverse proxy"]
    end

    subgraph Render["Render - backend"]
        direction TB
        GW["Express app + middleware"]
        subgraph Routes["Route groups"]
            Auth["/api/auth"]
            Core["/api core"]
            Terr["/api/territory"]
            Terra["/api/terra"]
        end
        Sockets["Socket.IO server"]
    end

    subgraph DB["MongoDB (Mongoose)"]
        direction TB
        Users["User + session store"]
        TerrD["Territory, Track, Attack, Activity, Notification"]
        TerraD["TerraActivity + TerraVideo"]
    end

    subgraph External["Third-party APIs"]
        Mapbox["Mapbox Directions, Geocoding and Tiles"]
        Weather["OpenWeatherMap"]
        AQI["WAQI Air Quality"]
        Google["Google OAuth 2.0"]
    end

    UI --> API
    UI --> Socket
    API --> Proxy
    Socket --> Proxy
    Proxy --> GW

    GW --> Auth
    GW --> Core
    GW --> Terr
    GW --> Terra
    GW --> Sockets

    Auth --> Users
    Core --> Users
    Terr --> TerrD
    Terra --> TerraD

    Core -.-> Mapbox
    Core -.-> Weather
    Core -.-> AQI
    Auth -.-> Google
    Terra -.-> Mapbox
```

### How the pieces connect (step by step)

1. **Browser** loads the React application from Vercel.
2. **Client** sends API calls to the **same origin** (the Vercel domain). In local development it defaults to `http://localhost:5000`.
3. **Vercel reverse proxy** forwards `/api`, `/health` and `/socket.io` to the Render backend, so ad-blockers never see a direct `onrender.com` request.
4. **Express server** runs global middleware (Helmet CSP, CORS allow-list, `originGuard`, NoSQL sanitization, body limits, rate limits) and routes to the right group.
5. **Route handlers** validate input, read/write MongoDB through Mongoose, and call third-party APIs with server-side keys that never reach the browser.
6. **Socket.IO** shares the HTTP server and delivers territory events to authenticated per-user rooms.
7. **Response** flows back through the proxy to the browser.

---

## How the server works

`server/server.js` is a single Express process that:

1. **Connects to MongoDB** via Mongoose (`MONGO_URI`) and configures a `connect-mongo` session store.
2. **Applies global middleware:**
   - `helmet` — Content Security Policy (`script-src 'self'`, `object-src 'none'`, explicit `connectSrc` allow-list for Mapbox, weather, AQI and the API), `img-src` for map tiles and data/blob previews.
   - `cors` — explicit allow-list of origins.
   - `originGuard` — state-changing requests carrying an `Origin` must come from an allow-listed origin (others get 403); session-authenticated writes without an `Origin` are rejected, while header-based bearer clients are exempt.
   - `express-mongo-sanitize` — strips `$`/`__proto__` keys to prevent NoSQL operator injection.
   - `express.json` / `express.urlencoded` with a 15 MB limit (base64 photo data URIs need the room).
   - Cookie parser and `Cache-Control: no-store` on every `/api` response.
3. **Rate-limits:** 2400 requests / 15 min / IP across `/api`; 15 requests / 15 min / IP on auth endpoints; 20 requests / 15 min / user on `/api/route`, `/api/weather` and `/api/aqi`.
4. **Mounts route groups:** `/api/auth`, `/api`, `/api/territory`, `/api/terra`, plus public `GET /health` (status, timestamp, uptime).
5. **Attaches Socket.IO** to the same HTTP server; every connection is authenticated by session cookie or bearer token, and bearer tokens are checked against `tokenVersion`.
6. **Fails fast on startup** if `MONGO_URI` is missing or if `COOKIE_KEY` / `TOKEN_SECRET` are shorter than 32 characters.
7. **Keeps itself warm** in production by calling its own `/health` endpoint every 13 minutes (Render free tier), starting five minutes after boot.

---

## How routes are saved

Route planning and trip saving happen **entirely on the server**. The client never supplies trusted distance, CO₂ or calorie values — the server recomputes everything from geometry.

```mermaid
sequenceDiagram
    participant C as Client (browser)
    participant V as Vercel proxy
    participant S as Server (Express)
    participant M as Mapbox Directions
    participant DB as MongoDB

    C->>V: POST /api/route {origin, destination, modes}
    V->>S: proxy
    S->>S: validate coordinates and mode enum
    S->>M: Directions request (server secret key)
    M-->>S: geometry, distance, duration
    S->>S: cache response for 3 minutes
    S-->>V: 200 route cards
    V-->>C: 200 route cards

    Note over C: User travels — planner verifies real GPS progress
    C->>V: POST /api/history {originName, destinationName, coords, mode, routeCoordinates, duration, clientId}
    V->>S: proxy
    S->>S: validate geometry (2-5000 points), start/end within 1.5 km
    S->>S: haversine distance (max 2000 km)
    S->>S: clamp duration 1-1440 min
    S->>S: CO2 = distance x (0.21 - modeEmission)
    S->>S: calories = distance x 65 walking / 40 cycling
    S->>DB: append trip (dedupe by clientId, keep max 200)
    DB-->>S: saved
    S-->>V: 201 trip saved
    V-->>C: 201 trip saved
```

### What the server computes (never trusted from the client)

| Metric | How it is computed |
|--------|--------------------|
| **Distance** | Haversine formula over the submitted route coordinates, capped at 2000 km |
| **Duration** | Clamped to 1–1440 minutes |
| **CO₂ saved** | `distance × (0.21 − modeEmission)` where walking/cycling = 0, transit = 0.04, driving = 0.21 kg/km |
| **Calories** | `distance × 65` (walking) or `distance × 40` (cycling), otherwise 0 |
| **Start/end gap** | Route must begin and end within 1.5 km of the declared places |
| **Deduplication** | `clientId` identifies a submission; retries return the existing trip instead of adding a duplicate |

Client-supplied distance, CO₂ and calorie values are **ignored**. Only the server-computed values are stored.

---

## How territory capture works

Territory capture is GreenRoute's core differentiator: **claims are verified on the server, never trusted from the client.** The browser can draw a polygon and send a latitude/longitude, but the server only accepts a claim when server-stamped GPS track points prove the user actually walked the outline at a believable pace.

```mermaid
sequenceDiagram
    participant C as Client (browser)
    participant T as Territory routes
    participant DB as MongoDB
    participant S as Socket.IO

    C->>C: Walk boundary with GPS on (watchPosition)
    C->>T: POST /api/territory/track {lat, lng} repeatedly
    T->>DB: store server-stamped TerritoryTrack point

    C->>T: POST /api/territory/claim {boundary polygon}
    T->>T: 1. Validate polygon closed, no self-intersection
    T->>T: 2. Check size limits (0.1-5 km perimeter, <= 0.5 km2)
    T->>DB: 3. Load user, enforce 15-minute creation cooldown
    T->>DB: 4. Enforce rolling 24-hour claim cap
    T->>DB: 5. Load server track points (last 2 hours), never client lat/lng as proof
    T->>T: 6. Evidence: 8+ points, fresh fix, 70% outline coverage, pace <= 15 km/h
    alt evidence OK
        T->>DB: 7. Three-stage overlap check, merge with own adjacent territory
        alt no blocking overlap
            T->>DB: 8. Write Territory + TerritoryActivity + Notification in a transaction
            T-->>C: 200 Territory created
        else overlap
            T-->>C: 400 overlaps with an existing claim
        end
    else evidence fails
        T-->>C: 400 too few points / stale / too fast / low coverage
    end
```

### Why the server is the authority

| What the client sends | What the server actually uses |
|-----------------------|-------------------------------|
| `lat` / `lng` in the claim body | A coarse sanity check only — never proof of walking |
| Client-drawn boundary | Re-validated geometrically (closed, non-self-intersecting, size limits) |
| `isSimulated` flag | Blocked unless `ALLOW_SIMULATION=true` (explicitly opt-in for development/QA) |
| GPS tracking | **Server-stamped `TerritoryTrack` points** with retention, rate and teleport checks |
| Attack lap count | Ignored — the server increments laps and enforces timing itself |

### Server-side checks before a claim is accepted

1. **Minimum points** — at least 8 server-stamped track points in the last 2 hours.
2. **Freshness** — the latest GPS fix is less than 30 seconds old.
3. **Boundary coverage** — tracked movement passes within 40 m of at least 70% of sampled outline points.
4. **Pace** — elapsed time between first and last on-boundary points must be no faster than 15 km/h around the perimeter (prevents driving a capture).
5. **Cooldown** — 15 minutes between a user's own claims.
6. **Daily cap** — rolling 24-hour limit: 2 claims for accounts younger than 24 hours, 10 for everyone else.
7. **Overlap** — three-stage check ensures no two users own overlapping territory.
8. **Adjacent merge** — a new polygon touching the user's own territory merges into it (still subject to size limits).

The claim writes `Territory`, `TerritoryActivity` and `Notification` documents in a **MongoDB transaction** — all or nothing. (This is why the API needs a replica-set MongoDB.)

### Territory attack (`POST /api/territory/attack/start` and `/api/territory/attack/lap`)

Attacks are server-authoritative too:

- Starting an attack requires recent server-stamped track evidence near the territory perimeter.
- Every lap (including the first) requires a fresh perimeter track point and at least the perimeter's minimum walk time at 15 km/h; checkpoints must be visited in order.
- The client's `lapsCompleted` value is ignored. When the server's lap count reaches the defense level, ownership transfers, a notification is written, and `attackProgress` / `territoryStolen` events are emitted to the affected users' rooms.
- Ownership changes and lap updates also run in transactions, with retry handling for transient transaction errors.

---

## How ROAM journey recording works

ROAM (served by the `/api/terra` routes) is the Strava-style journey recorder and journal. A user records a real GPS track, and the server turns it into a journey with authoritative metrics, an optional photo, an optional video clip and a shareable 9:16 story card. **The server is the authority** — the client never supplies trusted distance, CO₂ or calorie values.

```mermaid
sequenceDiagram
    participant C as Client (browser)
    participant T as Terra routes
    participant DB as MongoDB
    participant V as TerraVideo

    C->>C: Record GPS track via watchPosition (lat, lng, ts, elevation)
    C->>T: POST /api/terra/activities {route, mode, startTime, endTime, title, caption}
    T->>T: Validate route (2-4000 points), mode (walkrun/cycling), timestamps
    T->>T: Compute metrics server-side (terraMath)
    T->>DB: Create TerraActivity scoped to req.user.id
    T-->>C: 201 journey created

    alt Photo
        C->>T: POST /api/terra/media (multipart, max 8 MB, image/*)
        T->>T: Magic-byte check (PNG / JPEG / WebP / GIF)
        T->>T: Convert to base64 data URI
        C->>T: PATCH /api/terra/activities/:id {photo, bg}
        T->>DB: Store photo inside the activity document (no files on disk)
    end

    alt Video
        C->>T: POST /api/terra/activities/:id/video (multipart, max 12 MB, MP4/WebM/MOV)
        T->>T: Check size (>= 1 KB), magic header and MIME match
        T->>V: Upsert binary video document
        C->>T: GET /api/terra/activities/:id/video (Range streaming, 206)
        T->>V: Stream bytes with nosniff
    end

    C->>T: PATCH /api/terra/activities/:id {title, caption, videoCaption, bg, mapStyle, cardStats}
    T->>T: Sanitize and length-limit text, ignore client metrics
    T->>DB: Update story fields only
    T-->>C: 200 story updated

    C->>T: GET /api/terra/activities/:id
    T->>DB: Read own activity (+ hasVideo), 404 if not the owner
    T-->>C: 200 journey detail for the share card
```

### What the client sends vs. what the server actually uses

| Client sends | Server actually uses / computes |
|--------------|---------------------------------|
| Route points (lat/lng/ts/elevation) | Validated (2–4000 points), stored as the raw track |
| Distance / duration / CO₂ / calories | **Ignored** — recomputed by `computeMetrics` and `ecoMetrics` from the track |
| Mode | Validated against `walkrun` or `cycling` |
| Title / caption / video caption | Sanitized and truncated to 80 / 220 / 120 characters |
| Photo file | Magic-byte validated (not just MIME), max 8 MB, stored as base64 data URI inside the activity |
| Video file | Magic-header validated (MP4 brands / WebM EBML), min 1 KB, max 12 MB, binary in `TerraVideo` |

### Server-computed metrics

All metrics are computed in `server/utils/terraMath.js` from the recorded GPS track:

- **distanceKm** — haversine sum over consecutive points
- **durationSec** — elapsed time between `startTime` and `endTime`, at least 1 second
- **avgSpeedKmh / maxSpeedKmh** — derived from point-to-point speeds with mode-specific sanity caps
- **elevationGainM / elevationLossM** — summed from GPS elevation points when present
- **co2SavedKg** — human-powered modes avoid `distance × 0.21 kg/km` of driving emissions
- **caloriesKcal** — derived from distance and mode
- **ecoScore** — 0–100 sustainability score

### Media handling — nothing touches disk

- **Photos** (max 8 MB): `multer.memoryStorage()`, magic-byte detection confirms real PNG/JPEG/WebP/GIF, stored as a base64 data URI in `TerraActivity.photo`.
- **Videos** (max 12 MB, min 1 KB): memory storage, MIME allow-list, magic-header check, stored as binary in `TerraVideo`, served with HTTP Range (206) and `X-Content-Type-Options: nosniff`.
- **Ownership**: every media read, write and delete is scoped to `req.user.id` — another user receives 404. Deleting a journey also removes its video.
- **Map tiles for export**: `GET /api/terra/tile/:z/:x/:y` is authenticated, validates zoom/tile bounds, caches Carto/OpenStreetMap tiles in memory and returns images to the story-card canvas.

---

## How we protect your data

Security is layered across transport, authentication, authorization, validation and real-time events.

```mermaid
flowchart TD
    subgraph Transport["Transport & network"]
        T1["HTTPS / WSS in production"]
        T2["Vercel proxy - no direct onrender.com calls from the browser"]
        T3["CORS allow-list + originGuard"]
        T4["Helmet Content Security Policy"]
        T5["X-Content-Type-Options nosniff"]
    end

    subgraph AuthN["Authentication"]
        A1["Session cookie gr.sid (httpOnly, Secure in production)"]
        A2["HMAC-SHA256 bearer token, 30-day expiry"]
        A3["tokenVersion revocation on logout / email change"]
        A4["Constant-time signature comparison"]
    end

    subgraph AuthZ["Authorization & scoping"]
        Z1["ensureAuth on every /api route except auth endpoints and /health"]
        Z2["Personal queries filtered by req.user.id"]
        Z3["Cross-user access returns 404 (no IDOR)"]
        Z4["Leaderboards and map views expose public fields only"]
    end

    subgraph Input["Input validation & sanitization"]
        I1["express-mongo-sanitize (NoSQL injection protection)"]
        I2["Type + range + enum checks on every field"]
        I3["Uploads validated by magic bytes, not just MIME"]
        I4["Client-supplied metrics ignored; server recomputes"]
    end

    subgraph Realtime["Real-time Socket.IO"]
        R1["Handshake authenticated by session or bearer token"]
        R2["tokenVersion checked for bearer-token connections"]
        R3["Events sent only to per-user rooms, never broadcast to everyone"]
    end

    Transport --> AuthN
    AuthN --> AuthZ
    AuthZ --> Input
    Input --> Realtime
```

### Specific protections

| Area | Protection |
|------|------------|
| **Passwords** | bcrypt hashing (10 rounds). Google OAuth accounts have no local password. |
| **Sessions** | `express-session` + `connect-mongo`. Cookie `gr.sid` is `httpOnly`, `SameSite=None; Secure` in production and `SameSite=Lax` in non-production development (cookie `Secure` can be disabled for local HTTP via `COOKIE_SECURE=false`), 24-hour lifetime. Login regenerates the session. |
| **Bearer tokens** | HMAC-SHA256 signed with `TOKEN_SECRET` (≥32 chars), constant-time comparison, 30-day lifetime, no future timestamps, `tokenVersion` embedded. Logout and email changes bump `tokenVersion`, revoking old tokens. Query-string tokens are intentionally unsupported — tokens are accepted only in the `Authorization: Bearer` header. |
| **Per-request auth** | `ensureAuth` accepts a Passport session **or** validates the bearer token **and** matches `tokenVersion` against the user record. Missing/revoked credentials return 401. |
| **Authorization / IDOR** | Personal routes scope queries by `req.user.id`. User B cannot read, write or delete User A's history, saved places, ROAM journeys, photos or videos (404 on cross-user access). Shared map and leaderboard reads expose only intended public fields. |
| **NoSQL injection** | `express-mongo-sanitize` strips `$`/`__proto__` keys. Leaderboard sort keys are allowlisted, not taken raw from input. |
| **Validation** | `express-validator` and explicit checks cover coordinates, polygon geometry, mode enums, lengths, numeric ranges, durations and upload sizes. Oversized bodies return 413; malformed viewport bounds return 400 instead of scanning globally. |
| **Rate limiting** | `/api` 2400/15 min/IP; auth 15/15 min/IP; route, weather and AQI proxies 20/15 min/user. |
| **CORS / origin** | `originGuard` rejects cross-origin state-changing requests and requires an allow-listed `Origin` for session-authenticated writes (bearer-token clients are exempt); Socket.IO applies the same origin allow-list. |
| **Uploads** | Photos (max 8 MB) and videos (max 12 MB) are validated by magic bytes, stored in MongoDB (no local disk path), and served with `nosniff`. |
| **Caching** | Every `/api` response sets `Cache-Control: no-store` so personal JSON is never cached by browsers or intermediaries. |

---

## Client routes / pages

Defined in `client/src/App.js`. Every page except `/login` requires authentication; routes are lazy-loaded and wrapped in the shared `Layout`.

| Route | Page | Guard / notes |
|-------|------|---------------|
| `/login` | Login / create account | Redirects authenticated users to `/` |
| `/` | Route Planner | Auth required |
| `/saved` | Saved Places | Auth required |
| `/history` | Trip History | Auth required |
| `/preferences` | Preferences | Auth required |
| `/settings` | Settings | Auth required |
| `/leaderboard` | Carbon & Territory leaderboards | Auth required |
| `/territory` | Territory map, GPS capture, attacks | Auth required |
| `/roam` | ROAM hub; `?view=record\|story\|detail&id=…` selects a view | Auth required |
| `/terra` | Redirects to `/roam` | Auth required |
| `*` | Redirects to `/` | Auth required |

The app is responsive (desktop at 1440×900 and mobile at 375×812), supports light / dark / system themes persisted in `gr_theme`, and stores the independent map-colour preference in `gr_map_style`.

---

## API reference

All routes live under `/api`. Every route except auth endpoints and `GET /health` requires `ensureAuth` (session cookie **or** `Authorization: Bearer <token>`).

### Auth — `server/routes/auth.js`

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/register` | Create an account (rate-limited) |
| POST | `/api/auth/login` | Sign in (rate-limited) |
| POST | `/api/auth/logout` | Sign out — bumps `tokenVersion`, clears cookie |
| GET | `/api/auth/current_user` | Return the public profile for the current user |
| GET | `/api/auth/google` | Google OAuth redirect |
| GET | `/api/auth/google/callback` | Google OAuth callback |
| POST | `/api/auth/exchange` | Exchange a single-use OAuth code for a session/token |

### Core — `server/routes/api.js`

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/route` | Route planning via server-side Mapbox proxy (20/15 min/user, 3-min cache) |
| GET | `/api/weather` | OpenWeatherMap proxy |
| GET | `/api/aqi` | WAQI air-quality proxy |
| GET | `/api/history` | List trip history, newest first |
| POST | `/api/history` | Save a trip with server-recomputed metrics; idempotent on `clientId` |
| DELETE | `/api/history` | Clear trip history |
| GET | `/api/saved-places` | List saved places |
| POST | `/api/saved-places` | Add a saved place |
| DELETE | `/api/saved-places/:id` | Delete a saved place |
| GET | `/api/preferences` | Read user preferences |
| POST | `/api/preferences` | Update user preferences |
| POST | `/api/theme` | Set UI theme (`light`, `dark` or `auto`) |
| POST | `/api/mapstyle` | Set map colour (`normal` or `dark`) |
| POST | `/api/places/home-work` | Save Home / Work shortcut coordinates |
| GET | `/api/places/home-work` | Read Home / Work shortcuts |
| GET | `/api/profile` | Current user's profile (never returns the password hash) |
| PUT | `/api/profile` | Update display name / email (email change requires current password) |
| GET | `/api/stats` | Aggregated trip stats for the sidebar and dashboard |
| GET | `/api/leaderboard` | Public carbon leaderboard |

### Territory — `server/routes/territory.js`

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/territory/territories` | Territories in the viewport (`bounds=south,west,north,east` optional) |
| GET | `/api/territory/notifications` | User's notifications |
| POST | `/api/territory/notifications/read` | Mark notifications as read |
| POST | `/api/territory/track` | Record a server-stamped GPS track point |
| POST | `/api/territory/claim` | Claim territory (server-verified evidence + transaction) |
| POST | `/api/territory/attack/start` | Start an attack from the territory perimeter |
| POST | `/api/territory/attack/lap` | Record an attack lap (server-authoritative) |
| GET | `/api/territory/territories/:territoryId/stats` | Stats for one territory |
| GET | `/api/territory/inspect/:cellId` | Inspect a cell's territory profile |
| GET | `/api/territory/contested` | Contested territories |
| GET | `/api/territory/leaderboard` | Territory / empire leaderboard |
| GET | `/api/territory/leaderboard/active` | Most active this day |
| GET | `/api/territory/leaderboard/aggressive` | Most aggressive attackers |
| GET | `/api/territory/activity` | Nearby activity feed |

### ROAM / TERRA — `server/routes/terra.js`

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/terra/media` | Photo upload (max 8 MB, `image/*`, magic-byte validated) |
| GET | `/api/terra/activities` | List own journeys (latest 100) |
| POST | `/api/terra/activities` | Create a journey — metrics computed server-side |
| GET | `/api/terra/activities/:id` | Read own journey (+ `hasVideo`), 404 if not owner |
| PATCH | `/api/terra/activities/:id` | Update story fields; client metrics ignored |
| DELETE | `/api/terra/activities/:id` | Delete own journey and its video |
| GET | `/api/terra/activities/:id/photo` | Serve own journey photo |
| POST | `/api/terra/activities/:id/video` | Upload/replace video (max 12 MB, MP4/WebM/MOV) |
| GET | `/api/terra/activities/:id/video` | Stream own video (HTTP Range 206) |
| DELETE | `/api/terra/activities/:id/video` | Remove video |
| GET | `/api/terra/tile/:z/:x/:y` | Authenticated, cached basemap tile proxy for story export |

### Health

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Public health check (status, timestamp, uptime) |

---

## Environment variables

Server (`server/.env`, copied from `server/.env.example`):

| Variable | Purpose |
|----------|---------|
| `PORT` | HTTP port (default `5000`) |
| `NODE_ENV` | `development` or `production` |
| `MONGO_URI` | MongoDB connection string **(secret)** |
| `COOKIE_KEY` | Session-cookie signing secret, 32+ chars **(secret)** |
| `TOKEN_SECRET` | HMAC secret for bearer tokens, 32+ chars **(secret)** |
| `COOKIE_SECURE` | Local HTTP override (`false`); production always forces `Secure` |
| `CLIENT_URL` | Allowed web origin (CORS + OAuth redirects) |
| `SERVER_URL` | API's public URL (CSP, keep-alive ping) |
| `MAPBOX_API_KEY` | Mapbox server token **(secret)** |
| `OPENWEATHERMAP_API_KEY` | Weather API key **(secret)** |
| `WAQI_API_KEY` | Air-quality token **(secret)** |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional Google sign-in credentials **(secret)**; leave blank to disable |
| `ALLOW_SIMULATION` | `true` enables QA simulated territory endpoints (leave `false` outside development) |

Frontend (`client/.env`, copied from `client/.env.example`):

| Variable | Purpose |
|----------|---------|
| `REACT_APP_MAPBOX_API_KEY` | Public Mapbox token (`pk.*`) — compiled into the bundle |
| `REACT_APP_API_URL` | Optional API base URL override (blank = `http://localhost:5000` locally, same-origin in production) |

> Only `.env.example` templates belong in the repository. Never commit real `.env` files, keys, tokens or database URIs — keep local environment files and test configuration out of version control.

---

## Getting started

Requires **Node.js 18+** and **MongoDB** (a replica-set deployment, including a single-node replica set, for territory and attack transactions).

```bash
# 1. Install dependencies (client + server)
npm run install-all

# 2. Configure environment (never commit real .env files)
cp server/.env.example server/.env     # fill in MONGO_URI, COOKIE_KEY, TOKEN_SECRET, API keys
cp client/.env.example client/.env     # add the public Mapbox pk.* token

# 3. Run both apps concurrently
npm run dev                            # client :3000 + API :5000

# Or run only the API
npm start                              # node server/server.js (PORT defaults to 5000)
```

The API exposes `/health` for uptime checks. In production the server pings itself every 13 minutes to stay warm on Render's free tier. Weather and air-quality cards need their provider keys; territory streaming needs a working MongoDB replica set; Google sign-in needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (the server still boots without them).

---

## Deployment notes

| Platform | Role | Details |
|----------|------|---------|
| **Render** | Backend | Root directory `server`, start command `npm start`. Set all server env vars in the Render dashboard. |
| **Vercel** | Frontend | Builds `client/`; the root `vercel.json` proxies `/api`, `/health` and `/socket.io` to Render. Set `REACT_APP_MAPBOX_API_KEY` in the Vercel dashboard. |

### Same-origin proxy (prevents ad-blocker breakage)

The client sends API and Socket.IO traffic to its own origin and Vercel proxies it to Render. Leave `REACT_APP_API_URL` unset in Vercel so requests stay same-origin; this avoids ad-blockers and privacy extensions blocking direct `onrender.com` calls (`ERR_BLOCKED_BY_CLIENT`).

### Production checklist

- [ ] Set `NODE_ENV=production` on the server
- [ ] Set `COOKIE_KEY` and `TOKEN_SECRET` (≥32 chars each) — the server refuses to start otherwise
- [ ] Point `MONGO_URI` at a production MongoDB deployment with replica-set support
- [ ] Set `CLIENT_URL` to the public frontend origin
- [ ] Set `SERVER_URL` for the keep-alive ping and CSP
- [ ] Configure Mapbox, OpenWeatherMap and WAQI keys; add Google OAuth credentials if Google sign-in is wanted
- [ ] Leave `ALLOW_SIMULATION` unset/false
- [ ] Do not commit `.env` files or secrets

---

## Security summary

GreenRoute treats the **server as the authority** for anything that affects a user's account, impact, territory or media:

- **Authentication** uses bcrypt-hashed passwords, `httpOnly` session cookies backed by MongoDB, and HMAC-SHA256 bearer tokens that can be revoked through `tokenVersion`. HTTP bearer tokens are accepted only from the `Authorization` header, never from query strings.
- **Authorization** is enforced per request (`ensureAuth`) and per record (`req.user.id` scoping with 404 for cross-user access). Public leaderboards expose only display names, initials and aggregate stats — never emails.
- **Input handling** combines server-side validation, enum/range checks, NoSQL operator sanitization, a 15 MB body limit, upload magic-byte verification and an origin allow-list for state-changing requests.
- **Integrity** comes from server-side recomputation: trip metrics, ROAM metrics and territory claims/attacks are derived from validated geometry and server-stamped GPS tracks, so client-supplied numbers cannot inflate carbon savings or territory.
- **Media** is validated in memory, stored in MongoDB and served only to its owner with `nosniff` and Range support; no user file is written to the server's disk.
- **Privacy** is visible in the UI: email addresses stay private on the profile and leaderboards, screenshots in this README use isolated demo data, and local environment files are gitignored.

---

*© 2026 [demon2202](https://github.com/demon2202) · Built with MERN · Mapbox GL · Socket.IO · MongoDB*
