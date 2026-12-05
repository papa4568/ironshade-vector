// Native action screenshot: bracket only the Android framebuffer capture,
// not its PNG transfer, decode, pixel audit, or obstruction recovery.
// Original device PNG bytes, real running simulation, no image modification.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { auditGameplayFrame, decodeScreenshotPng } from '../scripts/verify-p28g2-gameplay-frames.mjs';
import { needsQuickstepRecovery } from '../scripts/android-quickstep-dialog-policy.mjs';
import { liveWarningCandidates, findLiveWarningPair } from './live-enemy-warning-proof.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const adb = (...args) => execFileSync('adb', args, { timeout: 15000, maxBuffer: 16 * 1024 * 1024 });

export async function captureLiveEnemyWarning({ path, label, readSample, recoverFrame, durationMs = 45000 }) {
  const remote = '/data/local/tmp/ironshade-live-warning-' + process.pid + '.png';
  const deadline = Date.now() + durationMs;
  let samples = 0, eligible = 0, captures = 0, unmatched = 0, obstructed = 0;
  let last = null;
  try {
    while (Date.now() < deadline) {
      const before = await readSample();
      samples++;
      const candidates = liveWarningCandidates(before);
      if (!candidates.length) {
        await sleep(80);
        continue;
      }
      eligible++;
      const started = Date.now();
      adb('shell', 'screencap', '-p', remote);
      // Read the post-capture state BEFORE copying/decoding the PNG.
      const after = await readSample();
      const elapsedMs = Date.now() - started;
      captures++;
      const match = findLiveWarningPair(candidates, after);
      adb('pull', remote, path);
      const png = readFileSync(path);
      if (png.length < 20000 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
        throw new Error(label + ' invalid native warning screenshot');
      const frame = auditGameplayFrame(decodeScreenshotPng(png));
      last = { before, after, elapsedMs, pixelValid: frame.valid };
      if (!frame.valid) {
        if (!needsQuickstepRecovery(frame))
          throw new Error(label + ' native warning screenshot failed existing pixel gate: ' + JSON.stringify(frame));
        obstructed++;
        // Recovery may wait for native UI; its frame is never used as
        // bracketed evidence. Start a fresh attack sample after recovery.
        await recoverFrame(path);
      } else if (match) {
        const evidence = { ...match, actionBytes: png.length, captureWallMs: elapsedMs,
          attempts: { samples, eligible, captures, unmatched, obstructed } };
        console.log(label + '_LIVE_WARNING_FRAME_PASS ' + JSON.stringify(evidence));
        return evidence;
      } else unmatched++;
      await sleep(80);
    }
    throw new Error(label + ' no real active enemy warning bracketed the native screenshot: '
      + JSON.stringify({ samples, eligible, captures, unmatched, obstructed, last }));
  } finally {
    try { adb('shell', 'rm', '-f', remote); } catch {}
  }
}
