import { strict as assert } from 'node:assert';
import { captureStableNormal } from '../tools/p28g9-parallax-provenance.mjs';

const ready = {
  assetIds: 'refinery-cover-crate-lod0', mappedObjects: 5, authoredObjects: 5,
  artState: 'ready', premium: 'ready', ibl: 'shared-prefiltered:ready',
};
const activated = { ...ready, mappedObjects: 6, authoredObjects: 6 };
const textured = { valid: true, edgeRatio: 0.19 };
const flat = { valid: false, edgeRatio: 0 };

function captureSequence(snapshots: (typeof ready | null)[], inspections: (typeof textured)[]) {
  const calls: string[] = [];
  let captures = 0;
  const result = captureStableNormal({
    snapshot: async () => {
      calls.push('snapshot');
      assert.ok(snapshots.length, 'capture exceeded the expected snapshot budget');
      return snapshots.shift();
    },
    capture: async () => {
      calls.push('capture');
      return 30_000 + ++captures;
    },
    inspect: () => {
      calls.push('inspect');
      assert.ok(inspections.length, 'only stable frames should reach pixel inspection');
      return inspections.shift();
    },
    sleep: async () => { calls.push('wait'); },
    log: () => {},
  });
  return { calls, result };
}

export async function testParallaxNormalFrame() {
  // No readiness, readiness lost, same IDs with a changed inventory, flat
  // pixels, then a stable textured capture on the last permitted attempt.
  const recovery = captureSequence([
    null, ready, null, ready, activated, ready, { ...ready }, activated, { ...activated },
  ], [flat, textured]);
  const frame = await recovery.result;
  const capture = ['wait', 'snapshot', 'capture', 'snapshot'];
  assert.deepEqual(recovery.calls, [
    'wait', 'snapshot', ...capture, ...capture, ...capture, 'inspect', ...capture, 'inspect',
  ]);
  assert.deepEqual(frame, {
    beforeVisual: activated, normalBytes: 30_004, deckNormal: textured,
  });

  const immediate = captureSequence([ready, { ...ready }], [textured]);
  await immediate.result;
  assert.deepEqual(immediate.calls, [...capture, 'inspect'], 'stop at the first valid frame');

  for (const [snapshots, inspections] of [
    [[null], []],
    [[ready, { ...ready, assetIds: 'refinery-processor-lod0' }], []],
    [[ready, ready], [flat]],
  ] as const) {
    const failure = captureSequence(Array(5).fill(snapshots).flat(), Array(5).fill(inspections).flat());
    await assert.rejects(failure.result, /never showed stable authored assets and textured survey deck relief/);
    assert.equal(failure.calls.filter(call => call === 'wait').length, 5);
  }
}
