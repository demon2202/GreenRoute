const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const passport = require('passport');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const http = require('http');
const cookieParser = require('cookie-parser');

const setupSocket = require('./socket');

require('./config/passport');

const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const territoryRoutes = require('./routes/territory');
const terraRoutes = require('./routes/terra');

const app = express();


const IS_PROD = process.env.NODE_ENV === 'production';

// GR_TEST_MODE=1 raises the in-process rate limits so the isolated test API
// (spawned by tests/run-all.cjs) can serve the whole suite from one cold start.
// It is a test-only switch and must be ignored in production.
const GR_TEST_MODE = process.env.GR_TEST_MODE === '1' && !IS_PROD;
if (process.env.GR_TEST_MODE === '1') {
    if (GR_TEST_MODE) {
        console.warn('GR_TEST_MODE=1 active (non-production): API rate limits raised for tests.');
    } else {
        console.warn('GR_TEST_MODE=1 ignored in production: API rate limits unchanged.');
    }
}
const SERVER_WS_URL = process.env.SERVER_URL
    ? process.env.SERVER_URL.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:').replace(/\/+$/, '')
    : null;

// Fail early instead of starting with unsigned sessions or an insecure
// cross-site cookie configuration. TOKEN_SECRET is checked by utils/token.
if (!process.env.COOKIE_KEY || process.env.COOKIE_KEY.length < 32) {
    throw new Error('COOKIE_KEY must be set to at least 32 characters.');
}
if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI must be set.');
}

app.set('trust proxy', 1);

app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                styleSrc: [
                    "'self'",
                    "'unsafe-inline'",
                    'https://fonts.googleapis.com',
                    'https://api.mapbox.com'
                ],
                fontSrc: [
                    "'self'",
                    'https://fonts.gstatic.com'
                ],
                scriptSrc: [
                    "'self'"
                ],
                connectSrc: [
                    "'self'",
                    'https://api.mapbox.com',
                    'https://events.mapbox.com',
                    process.env.CLIENT_URL,
                    process.env.SERVER_URL,
                    SERVER_WS_URL,
                    'https://api.openweathermap.org',
                    'https://api.waqi.info',
                    'ws://localhost:5000',
                    'ws://127.0.0.1:5000',
                ].filter(Boolean),
                imgSrc: [
                    "'self'",
                    'data:',
                    'blob:',
                    'https:'
                ],
                workerSrc: [
                    "'self'",
                    'blob:'
                ],
                objectSrc: ["'none'"]
            }
        }
    })
);

const limiter = rateLimit({
    // Roomier than a plain API cap: a single TERRA story-card render fetches a
    // dozen+ map tiles through /api/terra/tile, so 200/15min would throttle
    // genuine users mid-export. Auth stays tightly capped below.
    windowMs: 15 * 60 * 1000,
    max: GR_TEST_MODE ? 1000000 : 2400,
    message: 'Too many requests from this IP'
});

app.use('/api', limiter);

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: GR_TEST_MODE ? 1000000 : 15,
    message: 'Too many login attempts, please try again later'
});

app.use('/api/auth/login',    authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/google',   authLimiter);
app.use('/api/auth/exchange', authLimiter);

const ALLOWED_ORIGINS = [
    process.env.CLIENT_URL ? process.env.CLIENT_URL.replace(/\/$/, '') : null,
    'https://green-route-seven.vercel.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5000',
    'http://127.0.0.1:5000',
].filter(Boolean);

app.use(
    cors({
        origin: (origin, cb) => {
            if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
            const err = new Error(`CORS: origin ${origin} not allowed`);
            err.status = 403;
            err.isCorsError = true;
            cb(err);
        },
        credentials: true
    })
);

const originGuard = (req, res, next) => {
    const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
    if (safeMethods.includes(req.method)) return next();

    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) return next();

    const origin = req.headers.origin;
    // Browser cookie sessions need an Origin on state-changing requests.
    // Native/API clients without an Origin must use the bearer token instead.
    if (!origin) {
        if (req.isAuthenticated && req.isAuthenticated()) {
            return res.status(403).json({ message: 'Origin required for session-authenticated requests.' });
        }
        return next();
    }

    if (!ALLOWED_ORIGINS.includes(origin)) {
        return res.status(403).json({ message: 'Forbidden: cross-origin request rejected.' });
    }
    next();
};

app.use(express.json({ limit: '15mb' })); // base64 photo data URIs need extra room
app.use(express.urlencoded({
    extended: true,
    limit: '15mb'
}));
app.use(mongoSanitize({ replaceWith: '_' }));
app.use(cookieParser());

// Legacy /uploads path for journey photos stored by older versions of the
// app. Current media is kept in MongoDB (see routes/terra.js); these files are
// served read-only with nosniff and no directory listing when present.
const UPLOADS_DIR = path.join(__dirname, 'uploads');
app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
        index: false,
        dotfiles: 'deny',
        maxAge: '7d',
        setHeaders: (res) => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
        }
    })
);

const mongooseConnectionPromise = mongoose.connect(process.env.MONGO_URI)
.then(m => {
    console.log('MongoDB connected successfully');
    return m.connection.getClient();
})
.catch(err => {
    console.error('MongoDB connection error on startup:', err);
    throw err;
});

mongoose.connection.on('error', err => {
    console.error('MongoDB connection error:', err);
});

app.use(
    session({
        secret: process.env.COOKIE_KEY,
        name: 'gr.sid',
        resave: false,
        saveUninitialized: false,
        store: MongoStore.create({
            clientPromise: mongooseConnectionPromise,
            touchAfter: 24 * 3600
        }),
        cookie: {
            // SameSite=None is only accepted by browsers with Secure enabled.
            // Never allow an environment override to weaken production cookies.
            secure: IS_PROD || process.env.COOKIE_SECURE !== 'false',
            httpOnly: true,
            sameSite: IS_PROD ? 'none' : 'lax',
            maxAge: 24 * 60 * 60 * 1000
        }
    })
);

app.use(passport.initialize());
app.use(passport.session());
app.use('/api', originGuard);
// API responses are user-specific and change after every saved trip or edit.
// Never let the browser or an intermediary reuse a stale JSON response.
app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception thrown:', err);
});

app.use('/api/auth', authRoutes);
app.use('/api', apiRoutes);
app.use('/api/territory', territoryRoutes);
app.use('/api/terra', terraRoutes);

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// A process cannot wake itself after Render spins it down; this only keeps an
// already-running production instance warm between requests. External pingers
// (GitHub Actions, UptimeRobot) are what wake a sleeping instance.
const SELF_URL = (process.env.SERVER_URL || '').replace(/\/+$/, '');
if (IS_PROD && process.env.GR_TEST_MODE !== '1' && SELF_URL) {
    let healthUrl = null;
    try {
        const parsed = new URL('/health', `${SELF_URL}/`);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            healthUrl = parsed;
        } else {
            throw new Error('unsupported protocol');
        }
    } catch {
        console.error('Self-ping disabled: SERVER_URL must be a valid http(s) URL.');
    }
    if (healthUrl) {
        const client = healthUrl.protocol === 'http:' ? require('http') : require('https');
        const keepAlive = () => {
            try {
                const req = client.get(healthUrl, { timeout: 15000 }, (res) => res.resume());
                req.on('timeout', () => req.destroy());
                req.on('error', () => {});
            } catch (err) {
                console.error(`Self-ping error: ${err.message}`);
            }
        };
        setTimeout(() => {
            keepAlive();
            setInterval(keepAlive, 13 * 60 * 1000);
        }, 5 * 60 * 1000);
    }
}

app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    if (err.isCorsError || (err.message && err.message.startsWith('CORS:'))) {
        return res.status(403).json({ message: 'Forbidden: origin not allowed.' });
    }

    const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
        ? err.status
        : 500;

    if (!IS_PROD) {
        console.error(err.stack || err);
    } else {
        console.error(`[${new Date().toISOString()}] ${err.message}`);
    }

    res.status(status).json({
        message: IS_PROD && status >= 500
            ? 'Internal server error'
            : (err.message || 'Request failed')
    });
});

app.use((req, res) => {
    res.status(404).json({
        message: 'Route not found'
    });
});

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

const io = setupSocket(server);
app.set('io', io);

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV}`);
});

process.on('SIGTERM', () => {

    console.log('SIGTERM received');

    server.close(() => {

        mongoose.connection.close();

        console.log('Server closed');
    });
});

module.exports = app;
