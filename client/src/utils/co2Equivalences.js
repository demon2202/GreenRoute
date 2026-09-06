// CO₂ equivalences — converts abstract "kg CO₂ saved" numbers into
// concrete, tangible comparisons users actually understand.
//
// Factors (per kg CO₂):
//   - Tree: 1 mature tree absorbs ~21 kg CO₂/year → 1 kg = 1/21 ≈ 0.048 tree-years
//   - Car km: average petrol car emits ~0.192 kg CO₂/km → 1 kg = 5.2 km avoided
//   - Phone charge: 1 full charge ≈ 0.0082 kg CO₂ (EPA) → 1 kg = 122 charges
//   - LED bulb hour: 10W × 1h = 0.005 kg → 1 kg = 200 bulb-hours
//   - Beef meal: 1 kg beef ≈ 27 kg CO₂ → 1 kg CO₂ = 0.037 beef meals
//   - Coffee cup (latte): ~0.34 kg CO₂/cup → 1 kg = 2.9 cups
//   - Plastic bottle: 1 PET bottle ≈ 0.082 kg CO₂ → 1 kg = 12.2 bottles
//   - Google searches: 1 search ≈ 0.0002 kg → 1 kg = 5000 searches
//
// Sources: EPA equivalencies calculator, Mike Berners-Lee "How Bad Are Bananas?"

const FACTORS = {
  trees: 1 / 21,              // tree-years of CO₂ absorption
  carKm: 1 / 0.192,           // km of petrol driving avoided
  phoneCharges: 1 / 0.0082,   // full phone charges
  bulbHours: 1 / 0.005,       // hours of 10W LED
  beefMeals: 1 / 27,          // beef meals not eaten
  coffeeCups: 1 / 0.34,      // latte cups not produced
  plasticBottles: 1 / 0.082, // PET bottles not manufactured
  googleSearches: 1 / 0.0002, // web searches
};

export function computeEquivalences(co2Kg) {
  const kg = Number(co2Kg) || 0;
  return {
    trees: +(kg * FACTORS.trees).toFixed(2),         // "0.3 trees planted for a year"
    carKm: +(kg * FACTORS.carKm).toFixed(1),          // "18.2 km of driving avoided"
    phoneCharges: Math.round(kg * FACTORS.phoneCharges),
    bulbHours: Math.round(kg * FACTORS.bulbHours),
    beefMeals: +(kg * FACTORS.beefMeals).toFixed(2),
    coffeeCups: +(kg * FACTORS.coffeeCups).toFixed(1),
    plasticBottles: Math.round(kg * FACTORS.plasticBottles),
    googleSearches: Math.round(kg * FACTORS.googleSearches),
  };
}

// Format the equivalences into a shareable one-liner.
export function formatEquivalences(co2Kg) {
  const e = computeEquivalences(co2Kg);
  return `🌳 ${e.trees} trees · 🚗 ${e.carKm} km driving · 🔌 ${e.phoneCharges} phone charges`;
}

// Pick the 3 most impressive equivalences for compact display.
export function topEquivalences(co2Kg) {
  const e = computeEquivalences(co2Kg);
  return [
    { icon: '🌳', value: e.trees, label: 'trees planted', suffix: '' },
    { icon: '🚗', value: e.carKm, label: 'km of driving avoided', suffix: 'km' },
    { icon: '🔌', value: e.phoneCharges, label: 'phone charges', suffix: '' },
  ];
}
