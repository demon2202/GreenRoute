/*
 * Backfill GeoJSON `shape` on territories created before H-04.
 * Safe to run repeatedly. Existing docs that cannot be converted are left
 * without a shape; the overlap query's legacy fallback still checks them.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const Territory = require('../models/Territory');
const { boundaryToShape, isValidShape } = require('../utils/territoryShape');

async function main() {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI must be set.');
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
    try {
        const indexName = await Territory.collection.createIndex({ shape: '2dsphere' });
        const docs = await Territory.find({}, { _id: 1, boundary: 1, shape: 1 }).lean();
        let updated = 0;
        let skipped = 0;
        let failed = 0;

        for (const doc of docs) {
            if (isValidShape(doc.shape)) {
                skipped++;
                continue;
            }
            try {
                const shape = boundaryToShape(doc.boundary);
                if (!shape) throw new Error('Invalid boundary geometry');
                await Territory.collection.updateOne({ _id: doc._id }, { $set: { shape } });
                updated++;
                console.log(`[territory-backfill] updated ${doc._id}`);
            } catch (err) {
                failed++;
                console.error(`[territory-backfill] failed ${doc._id}: ${err.message}`);
            }
        }

        console.log(`[territory-backfill] scanned=${docs.length} updated=${updated} skipped=${skipped} failed=${failed} index=${indexName}`);
        if (failed > 0) process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    main().catch((err) => {
        console.error('[territory-backfill] fatal:', err.message);
        process.exit(1);
    });
}

module.exports = { main };
