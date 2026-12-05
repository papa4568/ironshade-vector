import type { Hazard } from './sim';

// One shared allocation contract: only washes with an authored shear rig
// may dim the generic boundary. Preserve active simulation-array order,
// including reuse of inactive pool slots, across both presentation passes.
export const PARALLAX_SHEAR_RIG_CAPACITY = 3;

export function parallaxShearRigLimit(detailScale: number): number {
  return detailScale < 0.62 ? 1 : detailScale < 0.9 ? 2 : PARALLAX_SHEAR_RIG_CAPACITY;
}

export function selectParallaxAuthoredShears(hazards: readonly Hazard[], detailScale: number): Hazard[] {
  return hazards.filter(hazard => hazard.active && hazard.kind === 'vectorWash')
    .slice(0, parallaxShearRigLimit(detailScale));
}
