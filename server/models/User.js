const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
    googleId: {
        type: String,
        sparse: true
    },
    displayName: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true
    },
    password: {
        type: String
    },
    tokenVersion: {
        type: Number,
        default: 0,
        min: 0
    },
    image: {
        type: String,
        default: ''
    },
    theme: {
        type: String,
        default: 'light',
        enum: ['light', 'dark', 'auto']
    },
    // Map colour scheme the USER picked (independent of the app light/dark
    // theme): 'normal' = standard/colourful basemap, 'dark' = black basemap.
    // null means "not chosen yet" so each screen keeps its own default
    // (route planner → normal, TERRA → dark) until the user decides.
    mapStyle: {
        type: String,
        enum: ['normal', 'dark', null],
        default: null
    },
    // FIXED: Simplified preferences schema to avoid nested field conflicts
    preferences: {
        type: Map,
        of: mongoose.Schema.Types.Mixed,
        default: () => new Map([
            ['transportModes', ['Walking', 'Cycling', 'Mixed Routes']],
            ['sustainabilityPriority', 'Eco First'],
            ['weatherSensitivity', 'Moderate'],
            ['maxWalkingDistance', 3],
            ['maxCyclingDistance', 15],
            ['monthlyGoal', 60],
            ['homeAddress', ''],
            ['workAddress', '']
        ])
    },
    tripHistory: [{
        clientId: { type: String, default: '' },
        originName: { type: String, required: true },
        destinationName: { type: String, required: true },
        originCoords: {
            lat: { type: Number, required: true },
            lng: { type: Number, required: true }
        },
        destinationCoords: {
            lat: { type: Number, required: true },
            lng: { type: Number, required: true }
        },
        mode: { 
            type: String, 
            required: true,
            lowercase: true
        },
        distance: { 
            type: Number, 
            required: true,
            min: 0
        },
        duration: { 
            type: Number, 
            required: true,
            min: 0
        },
        co2Saved: { 
            type: Number, 
            required: true,
            min: 0
        },
        calories: { 
            type: Number, 
            default: 0,
            min: 0
        },
        date: { 
            type: Date, 
            default: Date.now 
        }
    }],
    savedPlaces: [{
        name: { type: String, required: true },
        category: { type: String, default: 'Custom' },
        coordinates: {
            lat: { type: Number, required: true },
            lng: { type: Number, required: true }
        },
        address: { type: String, default: '' },
        preferredMode: { type: String, default: 'cycling' },
        savedAt: { type: Date, default: Date.now }
    }],
    stats: {
        totalCo2Saved: { type: Number, default: 0 },
        totalTrips: { type: Number, default: 0 },
        totalDistance: { type: Number, default: 0 },
        totalDuration: { type: Number, default: 0 }
    },
    territoryStats: {
        areaOwned: { type: Number, default: 0 },
        successfulCaptures: { type: Number, default: 0 },
        successfulDefenses: { type: Number, default: 0 },
        longestStreak: { type: Number, default: 0 },
        empireScore: { type: Number, default: 0 }
    },
    lastCoords: {
        lat: { type: Number },
        lng: { type: Number }
    },
    // Home / Work shortcuts for the one-box SearchBox.
    // Shape: { home: { coordinates: [lng, lat], name: String }, work: {...} }
    // Either or both may be null until the user sets them.
    homeWork: {
        home: {
            coordinates: { type: [Number] },
            name: { type: String, default: '' }
        },
        work: {
            coordinates: { type: [Number] },
            name: { type: String, default: '' }
        }
    },
    movementHistory: {
        type: [{
            lat: { type: Number, required: true },
            lng: { type: Number, required: true },
            timestamp: { type: Date, default: Date.now }
        }],
        default: []
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Index for dynamic ranking queries
UserSchema.index({ 'territoryStats.empireScore': -1 });
UserSchema.index({ 'territoryStats.areaOwned': -1 });

// Hash password before saving
UserSchema.pre('save', async function() {
    if (!this.isModified('password') || !this.password) {
        return;
    }

    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

// Method to compare passwords
UserSchema.methods.matchPassword = async function(enteredPassword) {
    if (!this.password) return false;
    return await bcrypt.compare(enteredPassword, this.password);
};

// Update aggregated stats
UserSchema.methods.updateAggregatedStats = function() {
    if (!this.tripHistory || this.tripHistory.length === 0) {
        this.stats = {
            totalCo2Saved: 0,
            totalTrips: 0,
            totalDistance: 0,
            totalDuration: 0
        };
        return;
    }

    this.stats.totalCo2Saved = this.tripHistory.reduce((sum, trip) => 
        sum + (parseFloat(trip.co2Saved) || 0), 0
    );
    this.stats.totalTrips = this.tripHistory.length;
    this.stats.totalDistance = this.tripHistory.reduce((sum, trip) => 
        sum + (parseFloat(trip.distance) || 0), 0
    );
    this.stats.totalDuration = this.tripHistory.reduce((sum, trip) => 
        sum + (parseInt(trip.duration) || 0), 0
    );
};

module.exports = mongoose.model('User', UserSchema);
