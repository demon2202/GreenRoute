# GreenRoute

GreenRoute is an eco-friendly navigation app with route planning, saved
places, trip history, territory capture, and the ROAM journey recorder
(activity cards with shareable story images and optional video clips).

The repository contains two apps:

- `client/` - React frontend (Create React App, Mapbox GL, Socket.IO client)
- `server/` - Express API (MongoDB/Mongoose, Passport, Socket.IO)

## Getting started

Requires Node.js 18+ and a MongoDB instance.

```bash
npm install                              # root tooling (concurrently)
npm run install-all                      # client + server dependencies
cp server/.env.example server/.env       # fill in secrets and provider keys
cp client/.env.example client/.env       # add the Mapbox public token
npm run dev                              # client on :3000 + API on :5000
```

Run only the API from the repository root with `npm start` (equivalent to
`node server/server.js`). The API listens on `PORT` (default `5000`).

## Environment variables

Server configuration is read from `server/.env` (see `server/.env.example`).
Never commit a real `.env`.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (default `5000`) |
| `NODE_ENV` | `development` or `production` |
| `MONGO_URI` | MongoDB connection string |
| `COOKIE_KEY` | Session-cookie signing secret (32+ chars) |
| `TOKEN_SECRET` | HMAC secret for API bearer tokens (32+ chars) |
| `COOKIE_SECURE` | Local-dev cookie override; production always forces `Secure` |
| `CLIENT_URL` | Allowed web origin (CORS + OAuth redirects) |
| `SERVER_URL` | This API's public URL (CSP, legacy photo URLs, keep-alive) |
| `MAPBOX_API_KEY` | Mapbox access token for route planning |
| `OPENWEATHERMAP_API_KEY` | OpenWeatherMap API key for weather |
| `WAQI_API_KEY` | World Air Quality Index token for AQI |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional Google sign-in |
| `ALLOW_SIMULATION` | `true` enables QA simulated territory endpoints (dev only) |

Frontend configuration lives in `client/.env` (see `client/.env.example`):

| Variable | Purpose |
| --- | --- |
| `REACT_APP_MAPBOX_API_KEY` | Mapbox public token (`pk.*`) for maps and search |
| `REACT_APP_API_URL` | Optional API base URL override |

## API outline

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`
- `GET /api/auth/current_user`
- `GET /api/auth/google` and `GET /api/auth/google/callback` (when configured)
- `GET/POST/DELETE /api/history`, `/api/saved-places`, `/api/preferences`
- `GET /api/route`, `/api/weather`, `/api/aqi` (Mapbox/weather/AQI proxies)
- `/api/territory/*` - territory capture, attacks, and leaderboards
- `/api/terra/*` - ROAM journeys, photos, videos, and map tiles

Every `/api` route except the public auth endpoints requires authentication
via session cookie **or** `Authorization: Bearer <token>`. User data
(including ROAM journeys and their media) is scoped to the owner: every query
filters by `req.user.id`, so users cannot read or mutate another user's data.

### ROAM (TERRA)

- `GET/POST /api/terra/activities` - list / create journeys
- `GET/PATCH/DELETE /api/terra/activities/:id` - read / edit story / delete
- `GET /api/terra/activities/:id/photo` - stream the stored journey photo
- `GET/POST/DELETE /api/terra/activities/:id/video` - stream (HTTP Range
  supported), upload, or remove the optional video clip (max 12 MB; MP4,
  WebM, or MOV)
- `POST /api/terra/media` - multipart photo upload (max 8 MB, images only)
- `GET /api/terra/tile/:z/:x/:y` - authenticated map-tile proxy used by the
  story-card renderer

Journey metrics are computed on the server from the recorded GPS track; the
client cannot supply distance, duration, speed, or emission values. Photos are
stored as validated base64 data URIs and videos in MongoDB (`TerraVideo`), so
no uploads are written to local disk. Deleting a journey also removes its
stored video. Legacy `/uploads/terra/...` photo paths are still readable.

## Security notes

- Passwords are hashed with bcrypt (10 rounds); Google-account users have no
  password.
- Sessions live in MongoDB via `connect-mongo`; login regenerates the session.
  Cookies are `httpOnly`, `SameSite=None; Secure` in production.
- API bearer tokens are HMAC-SHA256 signed with constant-time comparison and
  expire after 30 days; logout and email changes revoke existing tokens.
- `helmet`, `express-mongo-sanitize`, per-route rate limits, and a strict CORS
  origin allow-list are applied globally. State-changing cookie-session
  requests must come from an allowed origin.
- Uploaded images and videos are validated by magic bytes (not just the
  multipart MIME type) and served with `X-Content-Type-Options: nosniff`.

## Deployment

- Render backend: root directory `server`, start command `npm start`.
- Vercel frontend builds `client/` and proxies `/api/*` to the API server.
- `.github/workflows/keep_alive.yml` pings `/health` so the free tier stays
  warm (not required for local development).
