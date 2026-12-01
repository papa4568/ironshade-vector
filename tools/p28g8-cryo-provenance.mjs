// P28-G8 live Cryo Reserve scene provenance. Pixel/Copilot review is separate.
export function auditCryoVisualProvenance(state) {
  const finite = key => Number.isFinite(Number(state?.[key])) ? Number(state[key]) : NaN;
  const mapped = finite('mappedObjects'), authored = finite('authoredObjects'), fallback = finite('fallbackObjects');
  const problems = [];
  if (state?.mapReentry !== 'exit-to-command-and-redeploy:ready') problems.push('missing-map-reentry-proof');
  if (state?.capturedRoute !== 'cryo-reserve' || state?.backend !== 'webgl2') problems.push('wrong-map-or-backend');
  if (state?.tier !== 'high' || state?.captureMode !== 'high-tier-qa-visual-only'
      || !state?.assetIds || !state.assetIds.split(',').every(id => id.endsWith('-lod0')))
    problems.push('not-authored-lod0-flagship-visual');
  if (state?.artState !== 'ready' || !(mapped > 0 && authored === mapped && fallback === 0))
    problems.push('procedural-box-or-unresolved-world-slot');
  if (state?.premium !== 'ready' || !(finite('premiumBindings') >= 70)
      || state?.ibl !== 'shared-prefiltered:ready')
    problems.push('missing-or-unready-premium-material');
  if (state?.routeStyle !== 'cryo-recessed-service-inlay'
      || !(finite('routeMaxWidth') > 0 && finite('routeMaxWidth') <= 0.20))
    problems.push('oversized-route-material');
  if (state?.objectiveCue !== 'beacon+navigation-path' || !(finite('worldObjects') >= 1))
    problems.push('missing-or-occluded-objective');
  if (state?.actionInput !== 'manual-aim+live-touch-fire' || !(finite('shotsAfter') > finite('shotsBefore')))
    problems.push('no-real-combat-action');
  if (!state?.surfaceDetail?.includes('jacket-hoop:35')
      || !state?.surfaceDetail?.includes('thermal-sensor:14')
      || !state?.surfaceDetail?.includes('gallery-valve-bank:12')
      || !state?.surfaceDetail?.includes('frost-cuff:14')
      || !state?.surfaceDetail?.includes('pressure-gauge:7')
      || !state?.surfaceDetail?.includes('ambient-cold-vent:21')
      || !state?.surfaceDetail?.includes('frost-scar:56')
      || !state?.surfaceDetail?.includes('frost-cladding:14')
      || !state?.surfaceDetail?.includes('jacket-relief-panel:42')
      || !state?.surfaceDetail?.includes('instrument-trunk:14'))
    problems.push('missing-cryo-material-hardware-detail');
  if (state?.hazardLanguage !== 'shared-hazards+boiloff-jet+limited-atmosphere+damaged-grid+purge-routing')
    problems.push('missing-boiloff-thermal-hazard-cues');
  // Counts and family names alone cannot identify a real activation: a
  // destroyed crate and a newly active tether can leave the count unchanged.
  // Every active object in the later frame must have the same concrete
  // authored mount identity already present in the normal frame, even if
  // that mount was disabled then. Missing mounts, replacement mounts and
  // mismatched families fail closed rather than inferring readiness.
  const toBindings = (entries, mounted) => {
    if (!Array.isArray(entries) || entries.length === 0) return null;
    const result = new Map();
    const mountIds = new Set();
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== (mounted ? 3 : 2)
          || typeof entry[0] !== 'string' || !entry[0]
          || typeof entry[1] !== 'string' || !entry[1].endsWith('-lod0')
          || result.has(entry[0])) return null;
      if (mounted && (!Number.isSafeInteger(entry[2]) || entry[2] < 0 || mountIds.has(entry[2]))) return null;
      if (mounted) mountIds.add(entry[2]);
      result.set(entry[0], { asset: entry[1], mount: mounted ? entry[2] : null });
    }
    return result;
  };
  const before = toBindings(state?.beforeObjectAssets, false);
  const after = toBindings(state?.objectAssets, false);
  const beforeMounted = toBindings(state?.beforeMountedObjectAssets, true);
  const afterMounted = toBindings(state?.mountedObjectAssets, true);
  const familyNames = bindings => bindings
    ? [...new Set([...bindings.values()].map(binding => binding.asset))].sort().join(',') : '';
  const matchesMounted = (active, mounted) => active && mounted
    && [...active].every(([id, binding]) => mounted.get(id)?.asset === binding.asset);
  const alreadyMounted = after && beforeMounted && afterMounted
    && [...after].every(([id, binding]) => beforeMounted.get(id)?.asset === binding.asset
      && beforeMounted.get(id)?.mount === afterMounted.get(id)?.mount);
  if (!before || !after || !beforeMounted || !afterMounted
      || before.size !== state?.beforeMappedObjects || before.size !== state?.beforeAuthoredObjects
      || after.size !== state?.mappedObjects || after.size !== state?.authoredObjects
      || ![...before.keys()].some(id => after.has(id))
      || state?.beforeAssetIds !== familyNames(before) || state?.assetIds !== familyNames(after)
      || !matchesMounted(before, beforeMounted) || !matchesMounted(after, afterMounted) || !alreadyMounted
      || state?.beforeFallbackObjects !== 0 || state?.beforePendingCount !== 0 || state?.beforeFailedCount !== 0
      || state?.fallbackObjects !== 0 || state?.pendingCount !== 0 || state?.failedCount !== 0
      || state?.beforeArtState !== 'ready' || state?.beforePremium !== 'ready'
      || state?.beforeIbl !== 'shared-prefiltered:ready')
    problems.push('late-asset-pop-in');
  return { valid: problems.length === 0, problems };
}
