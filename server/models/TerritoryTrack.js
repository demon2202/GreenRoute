const mongoose = require('mongoose');

// C-01: server-stamped GPS track points live in their own time-bounded
// collection instead of being embedded in User.movementHistory. Every point is
// an independent insert, so concurrent /track callbacks never race on a shared
// User document version.
const TerritoryTrackSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    lat: {
        type: Number,
        required: true
    },
    lng: {
        type: Number,
        required: true
    },
    timestamp: {
        type: Date,
        required: true,
        default: Date.now
    }
});

// Per-user recent track lookup / evidence window query.
TerritoryTrackSchema.index({ userId: 1, timestamp: 1 });
// TTL index: track evidence is discarded about 2 hours after receipt.
TerritoryTrackSchema.index({ timestamp: 1 }, { expireAfterSeconds: 2 * 60 * 60 });

module.exports = mongoose.model('TerritoryTrack', TerritoryTrackSchema);
