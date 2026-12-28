const { Server } = require("socket.io");
const User = require('./models/User');

const ALLOWED_ORIGINS = [
    process.env.CLIENT_URL,
    'https://green-route-seven.vercel.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5000',
    'http://127.0.0.1:5000',
].filter(Boolean);

const setupSocket = (server) => {
    const io = new Server(server, {
        cors: {
            origin: (origin, callback) => {
                // Allow requests with no origin (e.g., server-to-server) or known origins
                if (!origin || ALLOWED_ORIGINS.includes(origin)) {
                    callback(null, true);
                } else {
                    callback(new Error('Socket CORS: origin not allowed'));
                }
            },
            methods: ["GET", "POST"],
            credentials: true,
        },
    });

    // Middleware: authenticate socket connections via session OR auth token
    io.use(async (socket, next) => {
        try {
            const session = socket.request?.session;
            // 1. Check Passport session cookie (desktop / same-origin)
            if (session && session.passport && session.passport.user) {
                const sessionUser = await User.findById(String(session.passport.user))
                    .select('_id')
                    .lean();
                if (sessionUser) {
                    // Expose the authenticated user id so handlers can scope their
                    // events to this user (same as the Bearer-token path below).
                    socket.userId = String(sessionUser._id);
                    return next();
                }
            }

            // 2. Check auth token in handshake (mobile / cross-origin)
            const token = socket.handshake?.auth?.token ||
                (socket.handshake?.headers?.authorization?.startsWith('Bearer ')
                    ? socket.handshake.headers.authorization.slice(7).trim()
                    : null);

            if (token) {
                const { verifyToken } = require('./utils/token');
                const decoded = verifyToken(token);
                if (decoded && decoded.id) {
                    const user = await User.findById(decoded.id)
                        .select('_id tokenVersion')
                        .lean();
                    if (user) {
                        const tokenVersion = Number.isInteger(decoded.version) ? decoded.version : 0;
                        const currentVersion = Number.isInteger(user.tokenVersion) ? user.tokenVersion : 0;
                        if (tokenVersion === currentVersion) {
                            socket.userId = String(user._id);
                            return next();
                        }
                    }
                }
            }

            // No unauthenticated fallback: every environment requires auth.
            next(new Error('Unauthorized: please log in first'));
        } catch (err) {
            console.error('[socket auth] authentication check failed:', err.message);
            next(new Error('Unauthorized: please log in first'));
        }
    });

    io.on('connection', (socket) => {
        if (socket.userId) socket.join(`user:${socket.userId}`);
    });

    return io;
};

module.exports = setupSocket;
