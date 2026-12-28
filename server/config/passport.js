const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const LocalStrategy = require('passport-local').Strategy;
const User = require('../models/User');

// Same normalization as local registration so Google profiles cannot bypass it.
const sanitizeName = (value) =>
    String(value).replace(/[<>\x00-\x1F\x7F]/g, '').trim().slice(0, 50);

const normalizeGoogleEmail = (record) => {
    if (!record || typeof record.value !== 'string') return null;
    const email = record.value.trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    return email;
};

passport.serializeUser((user, done) => {
    done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
    try {
        const user = await User.findById(id);
        done(null, user);
    } catch (err) {
        done(err, null);
    }
});

passport.use(new LocalStrategy({
    usernameField: 'email',
    passwordField: 'password'
}, async (email, password, done) => {
    try {
        const user = await User.findOne({ 
            email: email.toLowerCase() 
        });

        if (!user) {
            return done(null, false, { message: 'Invalid email or password.' });
        }

        if (!user.password) {
            // Generic message - don't reveal the auth provider
            return done(null, false, { message: 'Invalid email or password.' });
        }

        // Verify password
        const isMatch = await user.matchPassword(password);
        if (!isMatch) {
            return done(null, false, { message: 'Invalid email or password.' });
        }

        return done(null, user);
    } catch (err) {
        return done(err);
    }
}));

// Google OAuth Strategy
// Only registered when credentials exist - otherwise the server would be
// unable to start at all for local/dev environments that never use Google
// sign-in (email/password auth is always available).
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy({
        clientID: GOOGLE_CLIENT_ID,
        clientSecret: GOOGLE_CLIENT_SECRET,
        callbackURL: '/api/auth/google/callback',
        proxy: true,
        state: true
    },
    async (accessToken, refreshToken, profile, done) => {
        try {
            const googleId = typeof profile?.id === 'string' ? profile.id.trim() : '';
            if (!googleId) {
                return done(null, false, {
                    message: 'Google sign-in did not provide an account identifier. Please try again.',
                    code: 'GOOGLE_PROFILE_INVALID'
                });
            }

            const emailRecord = Array.isArray(profile.emails) ? profile.emails[0] : null;
            const email = normalizeGoogleEmail(emailRecord);
            const emailVerified = emailRecord?.verified === true;

            if (!email || !emailVerified) {
                return done(null, false, {
                    message: 'A verified email address is required.',
                    code: 'GOOGLE_EMAIL_UNVERIFIED'
                });
            }

            // A returning Google user is identified by stable Google ID.
            const linkedUser = await User.findOne({ googleId });
            if (linkedUser) {
                return done(null, linkedUser);
            }

            // Never auto-link Google sign-in to an existing account by email.
            const existingUser = await User.findOne({ email });
            if (existingUser) {
                if (existingUser.googleId) {
                    // Same email belongs to a different Google account.
                    return done(null, false, {
                        message: 'This email is already linked to a different Google account. Please sign in with your password instead.',
                        code: 'GOOGLE_ACCOUNT_MISMATCH'
                    });
                }
                // Existing password/local account: require password sign-in instead of linking.
                return done(null, false, {
                    message: 'An account with this email already exists. Please sign in with your password instead.',
                    code: 'GOOGLE_PASSWORD_ACCOUNT'
                });
            }

            const safeDisplayName = sanitizeName(profile.displayName || '')
                || sanitizeName(email.split('@')[0])
                || 'GreenRoute User';
            const photo = Array.isArray(profile.photos) && typeof profile.photos[0]?.value === 'string'
                ? profile.photos[0].value
                : '';

            const user = await new User({
                googleId,
                displayName: safeDisplayName,
                email,
                image: photo
            }).save();

            return done(null, user);
        } catch (err) {
            return done(err, null);
        }
    })
  );
}
