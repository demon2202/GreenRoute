// GeoJSON helpers for territory overlap checks.
function boundaryToShape(boundary) {
    if (!Array.isArray(boundary) || boundary.length < 4) return null;
    const ring = boundary.map((coord) => {
        if (!Array.isArray(coord) || coord.length < 2) return null;
        const lng = Number(coord[0]);
        const lat = Number(coord[1]);
        if (!Number.isFinite(lng) || !Number.isFinite(lat) ||
            lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
        return [lng, lat];
    });
    if (ring.some((coord) => coord === null)) return null;
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) return null;
    return { type: 'Polygon', coordinates: [ring] };
}

function isValidShape(shape) {
    if (!shape || shape.type !== 'Polygon' || !Array.isArray(shape.coordinates)) return false;
    if (shape.coordinates.length !== 1 || !Array.isArray(shape.coordinates[0])) return false;
    return boundaryToShape(shape.coordinates[0]) !== null;
}

module.exports = { boundaryToShape, isValidShape };
