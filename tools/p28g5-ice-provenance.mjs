// Supplemental G5 visual provenance: fail closed against every G5 asset and route constraint.
export function auditAuthoredVisualProvenance(state) {
  const finite = key => Number.isFinite(Number(state?.[key])) ? Number(state[key]) : NaN;
  const mapped = finite('mappedObjects'), authored = finite('authoredObjects'), fallback = finite('fallbackObjects');
  const problems = [];
  if (state?.capturedRoute !== 'ice-mine' || state?.backend !== 'webgl2') problems.push('wrong-map-or-backend');
  if (state?.tier !== 'high' || state?.captureMode !== 'high-tier-qa-visual-only'
      || !state?.assetIds || !state.assetIds.split(',').every(id => id.endsWith('-lod0')))
    problems.push('not-authored-lod0-flagship-visual');
  if (state?.artState !== 'ready' || !(mapped > 0 && authored === mapped && fallback === 0))
    problems.push('procedural-box-or-unresolved-world-slot');
  if (state?.premium !== 'ready' || !(finite('premiumBindings') >= 80)
      || state?.ibl !== 'shared-prefiltered:ready') problems.push('missing-or-unready-premium-material');
  if (state?.routeStyle !== 'ice-recessed-bore-inlay'
      || !(finite('routeMaxWidth') > 0 && finite('routeMaxWidth') <= 0.20)) problems.push('oversized-route-material');
  if (state?.objectiveCue !== 'beacon+navigation-path' || !(finite('worldObjects') >= 1))
    problems.push('missing-or-occluded-objective');
  if (!state?.assetIds || !(finite('groundProps') >= 4)) problems.push('missing-asset-provenance');
  if (state?.fractureLanguage !== 'shared-hazards+brittle-support-fracture')
    problems.push('missing-fracture-cue');
  // Moving the real camera can cull a once-visible authored prop. That is
  // not late pop-in: reject any newly visible asset missing before capture,
  // while retaining both-frame readiness and zero-fallback requirements.
  const beforeIds = new Set(String(state?.beforeAssetIds ?? '').split(',').filter(Boolean));
  const afterIds = String(state?.assetIds ?? '').split(',').filter(Boolean);
  if (!beforeIds.size || !afterIds.every(id => beforeIds.has(id))
      || state?.beforeArtState !== 'ready'
      || state?.beforePremium !== 'ready' || state?.beforeIbl !== 'shared-prefiltered:ready')
    problems.push('late-asset-pop-in');
  return { valid: problems.length === 0, problems };
}

/** A real attack must bracket the native screenshot: active rendered cue,
 * same source and mode, strictly positive and non-increasing remaining time.
 * A stale last-cue field alone is not evidence. Actual pixels are still
 * required by the independent image inspection and existing frame auditor. */
export function iceWarningSample(sample) {
  if (!sample || !Number.isInteger(sample.active) || sample.active <= 0
      || typeof sample.id !== 'string' || !/^\d+$/.test(sample.id)
      || typeof sample.last !== 'string') return null;
  const match = /^(.*\|range:\d+(?:\.\d+)?)\|remaining:(\d+(?:\.\d+)?)$/.exec(sample.last);
  if (!match) return null;
  const remaining = Number(match[2]);
  if (!(remaining > 0 && remaining <= 2)) return null;
  return { id: sample.id, cue: match[1], remaining };
}
export function auditIceWarningCapture(before, after) {
  const a = iceWarningSample(before), b = iceWarningSample(after);
  return Boolean(a && b && a.remaining >= 0.28 && a.id === b.id
    && a.cue === b.cue && b.remaining <= a.remaining);
}
