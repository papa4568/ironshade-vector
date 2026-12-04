/** A real attack must bracket the native screenshot: active rendered cue,
 * same source and mode, strictly positive and non-increasing remaining time.
 * A stale last-cue field alone is not evidence. Actual pixels are still
 * required by the independent image inspection and existing frame auditor. */
export function liveWarningSample(sample) {
  if (!sample || !Number.isInteger(sample.active) || sample.active <= 0
      || typeof sample.id !== 'string' || !/^\d+$/.test(sample.id)
      || typeof sample.last !== 'string') return null;
  const match = /^(.*\|range:\d+(?:\.\d+)?)\|remaining:(\d+(?:\.\d+)?)$/.exec(sample.last);
  if (!match) return null;
  const remaining = Number(match[2]);
  if (!(remaining > 0 && remaining <= 2)) return null;
  return { id: sample.id, cue: match[1], remaining };
}
export function auditLiveWarningCapture(before, after) {
  const a = liveWarningSample(before), b = liveWarningSample(after);
  return Boolean(a && b && a.remaining >= 0.28 && a.id === b.id
    && a.cue === b.cue && b.remaining <= a.remaining);
}

// Match all currently projected sources. A different enemy becoming the
// highest-countdown source must not invalidate a still-active captured attack.
export function liveWarningCandidates(samples) {
  return Array.isArray(samples) ? samples.filter(sample => (liveWarningSample(sample)?.remaining ?? 0) >= 0.28) : [];
}

export function findLiveWarningPair(before, after) {
  if (!Array.isArray(after)) return null;
  for (const warningBefore of liveWarningCandidates(before)) {
    const warningAfter = after.find(sample => auditLiveWarningCapture(warningBefore, sample));
    if (warningAfter) return { warningBefore, warningAfter };
  }
  return null;
}
