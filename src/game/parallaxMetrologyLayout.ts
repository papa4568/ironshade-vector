// Compact visual-only instrument footprints. Simulation colliders, node positions,
// objective signals and hazard rigs keep their original ownership.
export const PARALLAX_INSTRUMENT_ENVELOPES = Object.freeze({
  pylon: [0.82, 0.70, 0.82] as const,
  frame: [1, 0.80, 1] as const,
  carriage: [0.90, 0.78, 0.90] as const,
  console: [0.90, 0.80, 0.90] as const,
});

// A shared station layout drives both the machined surface engraving and the
// raised physical registration tabs. Fractions are measured along each baseline.
export function parallaxBaselineStations() {
  return Array.from({ length: 13 }, (_, i) => {
    const station = i + 1;
    return { station, fraction: station / 14, major: station % 5 === 0 };
  });
}
