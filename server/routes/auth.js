const express = require('express');
const passport = require('passport');
const crypto = require('crypto');

const router = express.Router();
const User = require('../models/User');
const { generateToken, verifyToken } = require('../utils/token');

const sanitizeName = (s) =>
    String(s).replace(/[<>\x00-\x1F\x7F]/g, '').trim().slice(0, 50);

// Public web origin used for Google OAuth redirects.
const clientUrl = () =>
    (process.env.CLIENT_URL || 'https://green-route-seven.vercel.app').replace(/\/$/, '');

const exchangeCodes = new Map();

setInterval(() => {
    const now = Date.now();
    for (const [code, entry] of exchangeCodes.entries()) {
        if (entry.expiresAt < now) {
            exchangeCodes.delete(code);
        }
    }
}, 60 * 1000).unref();

router.post('/register', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { displayName, email, password } = body;

    if (typeof displayName !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ message: 'Display name, email and password must be text.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ message: 'Please enter a valid email address' });
    }

    if (displayName.trim().length === 0 || displayName.trim().length > 50) {
        return res.status(400).json({ message: 'Display name must be between 1 and 50 characters' });
    }

    if (password.length < 8) {
        return res.status(400).json({ message: 'Password must be at least 8 characters' });
    }
    if (password.length > 128 || Buffer.byteLength(password, 'utf8') > 72) {
        return res.status(400).json({ message: 'Password is too long (maximum 72 bytes)' });
    }

    const safeDisplayName = sanitizeName(displayName);
    if (!safeDisplayName) {
        return res.status(400).json({ message: 'Display name must contain valid characters.' });
    }

    try {
        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(400).json({ message: 'Unable to create an account with those details.' });
        }

        const user = new User({
            displayName: safeDisplayName,
            email: normalizedEmail,
            password
        });

        await user.save();

        req.session.regenerate(err => {
            if (err) {
                return res.status(500).json({ message: 'Session error during registration' });
            }

            req.login(user, loginErr => {
                if (loginErr) {
                    return res.status(500).json({ message: 'Login after registration failed' });
                }

                const token = generateToken(user);
                res.status(201).json({
                    id: user._id,
                    displayName: user.displayName,
                    email: user.email,
                    image: user.image,
                    theme: user.theme,
                    preferences: user.preferences,
                    territoryStats: user.territoryStats,
                    token
                });
            });
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(400).json({ message: 'Unable to create an account with those details.' });
        }
        console.error(error);
        res.status(500).json({ message: 'Server error' });
    }
});

router.post('/login', (req, res, next) => {
    passport.authenticate('local', (err, user, info) => {
        if (err) return next(err);
        if (!user) {
            return res.status(400).json({ message: info ? info.message : 'Invalid credentials' });
        }

        req.session.regenerate(regenErr => {
            if (regenErr) return next(regenErr);

            req.logIn(user, loginErr => {
                if (loginErr) return next(loginErr);

                const token = generateToken(user);
                return res.status(200).json({
                    id: user._id,
                    displayName: user.displayName,
                    email: user.email,
                    image: user.image,
                    theme: user.theme,
                    preferences: user.preferences,
                    territoryStats: user.territoryStats,
                    token
                });
            });
        });
    })(req, res, next);
});

router.get(
    '/google',
    passport.authenticate('google', {
        scope: ['profile', 'email']
    })
);

const GOOGLE_FAILURE_CODES = new Set([
    'auth_failed',
    'google_profile_invalid',
    'google_email_unverified',
    'google_password_account',
    'google_account_mismatch'
]);

router.get('/google/callback', (req, res, next) => {
    const cleanClientUrl = clientUrl();
    passport.authenticate('google', (err, user, info) => {
        if (err) return next(err);
        if (!user) {
            const code = typeof info?.code === 'string' ? info.code.toLowerCase() : 'auth_failed';
            const safeCode = GOOGLE_FAILURE_CODES.has(code) ? code : 'auth_failed';
            return res.redirect(`${cleanClientUrl}/login?error=${safeCode}`);
        }

        req.logIn(user, (loginErr) => {
            if (loginErr) return next(loginErr);

            const exchangeCode = crypto.randomBytes(32).toString('hex');
            exchangeCodes.set(exchangeCode, {
                userId: user._id,
                expiresAt: Date.now() + 30 * 1000
            });

            return res.redirect(`${cleanClientUrl}/login?code=${exchangeCode}`);
        });
    })(req, res, next);
});

router.post('/exchange', async (req, res) => {
    const { code } = req.body;
    if (!code || typeof code !== 'string') {
        return res.status(400).json({ message: 'Authorization code is required' });
    }

    const entry = exchangeCodes.get(code);
    if (!entry) {
        return res.status(400).json({ message: 'Invalid or expired authorization code' });
    }

    exchangeCodes.delete(code);

    if (Date.now() > entry.expiresAt) {
        return res.status(400).json({ message: 'Authorization code has expired' });
    }

    try {
        const user = await User.findById(entry.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        req.session.regenerate(err => {
            if (err) {
                return res.status(500).json({ message: 'Session error during auth exchange' });
            }

            req.login(user, loginErr => {
                if (loginErr) {
                    return res.status(500).json({ message: 'Login failed during auth exchange' });
                }

                const token = generateToken(user);
                return res.json({
                    id: user._id,
                    displayName: user.displayName,
                    email: user.email,
                    image: user.image,
                    theme: user.theme,
                    preferences: user.preferences,
                    territoryStats: user.territoryStats,
                    token
                });
            });
        });
    } catch (err) {
        console.error('Error during code exchange:', err);
        return res.status(500).json({ message: 'Internal server error during exchange' });
    }
});

router.post('/logout', async (req, res, next) => {
    try {
        let user = req.user;
        if (!user) {
            const authHeader = req.headers.authorization || req.headers.Authorization;
            if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
                const decoded = verifyToken(authHeader.slice(7).trim());
                if (decoded?.id) user = await User.findById(decoded.id);
            }
        }
        if (user) {
            user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
            await user.save();
            const io = req.app.get('io');
            if (io) io.in(`user:${user._id}`).disconnectSockets(true);
        }
    } catch (err) {
        console.error('Failed to revoke bearer tokens during logout:', err);
        return next(err);
    }

    req.logout(err => {
        if (err) return next(err);

        req.session.destroy(err => {
            if (err) {
                return res.status(500).json({ message: 'Logout failed' });
            }

            res.clearCookie('gr.sid');
            res.json({ message: 'Logout successful' });
        });
    });
});

router.get('/current_user', async (req, res) => {
    if (req.user) {
        return res.json({
            id: req.user._id,
            displayName: req.user.displayName,
            email: req.user.email,
            image: req.user.image,
            theme: req.user.theme,
            preferences: req.user.preferences,
            territoryStats: req.user.territoryStats
        });
    }

    const authHeader = req.headers.authorization || req.headers.Authorization;
    let token = null;
    if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        token = authHeader.slice(7).trim();
    }

    if (token) {
        const decoded = verifyToken(token);
        if (decoded && decoded.id) {
            try {
                const user = await User.findById(decoded.id);
                if (user) {
                    const tokenVersion = Number.isInteger(decoded.version) ? decoded.version : 0;
                    const currentVersion = Number.isInteger(user.tokenVersion) ? user.tokenVersion : 0;
                    if (tokenVersion !== currentVersion) return res.json(null);
                    return res.json({
                        id: user._id,
                        displayName: user.displayName,
                        email: user.email,
                        image: user.image,
                        theme: user.theme,
                        preferences: user.preferences,
                        territoryStats: user.territoryStats
                    });
                }
            } catch (err) {
                console.error('Error fetching current_user by token:', err);
            }
        }
    }

    res.json(null);
});

module.exports = router;
