// P28-G5: exact-APK Android WebView visual proof for the Ice Mine route.
// Screenshots and telemetry are captured from the live, deployed combat scene.
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { captureAcceptedG5Frame } from './p28g5-android-frame.mjs';
import { iceWarningSample, auditIceWarningCapture } from './p28g5-ice-provenance.mjs';

const endpoint = process.env.CDP_ENDPOINT ?? 'http://127.0.0.1:9222';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const start = Date.now();
const deadlineMs = 120_000;
if (typeof WebSocket !== 'function') throw new Error('Node 22 WebSocket is required for Android visual QA.');

async function waitForTarget() {
  while (Date.now() - start < deadlineMs) {
    try {
      const response = await fetch(endpoint + '/json/list');
      if (!response.ok) throw new Error('CDP returned ' + response.status);
      const targets = await response.json();
      const target = targets.find(item => item.title === 'Ironshade Vector' && item.webSocketDebuggerUrl);
      if (target) return target;
    } catch {}
    await sleep(400);
  }
  throw new Error('P28-G5 Android WebView CDP target did not start.');
}

// Android may replace the first WebView target while landscape/immersive mode
// settles. Always re-query the live target after a bounded socket failure.
const socket = await (async () => {
  let lastError = '';
  while (Date.now() - start < deadlineMs) {
    const target = await waitForTarget();
    try {
      return await new Promise((resolve, reject) => {
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        const timer = setTimeout(() => reject(new Error('WebView socket handshake timeout')), 7_500);
        ws.addEventListener('open', () => { clearTimeout(timer); resolve(ws); }, { once: true });
        ws.addEventListener('error', () => {
          clearTimeout(timer);
          reject(new Error('WebView target closed during startup'));
        }, { once: true });
        ws.addEventListener('close', () => {
          clearTimeout(timer);
          reject(new Error('WebView target was replaced during startup'));
        }, { once: true });
      });
    } catch (error) {
      lastError = String(error);
      await sleep(500);
    }
  }
  throw new Error('P28-G5 Android WebView CDP connection never stabilized: ' + lastError);
})();
const pending = new Map();
let nextId = 0;
socket.addEventListener('message', event => {
  let message;
  try { message = JSON.parse(String(event.data)); } catch { return; }
  const request = pending.get(message.id);
  if (!request) return;
  pending.delete(message.id);
  clearTimeout(request.timer);
  if (message.error) request.reject(new Error(message.error.message ?? 'CDP failure'));
  else request.resolve(message.result);
});
async function call(method, params = {}) {
  return await new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('P28-G5 CDP timeout: ' + method));
    }, 25_000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await call('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text ?? 'JavaScript evaluation failed');
  return response.result?.value;
}
async function waitFor(expression, label, ms = 60_000) {
  const until = Date.now() + ms;
  let last = null;
  while (Date.now() < until) {
    try { last = await evaluate(expression); if (last) return last; } catch {}
    await sleep(250);
  }
  throw new Error('P28-G5 Android ' + label + ' timed out; last=' + JSON.stringify(last));
}
async function clickButton(label) {
  const found = await evaluate(`(() => {
    const label = ${JSON.stringify(label.toLowerCase())};
    const button = [...document.querySelectorAll('button')].find(candidate =>
      (candidate.getAttribute('aria-label') || candidate.textContent || '').trim().toLowerCase() === label);
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  if (!found) throw new Error('P28-G5 Android action unavailable: ' + label);
}
async function capture(path) {
  return await captureAcceptedG5Frame(path, 'P28-G5');
}

try {
  await call('Runtime.enable');
  await call('Page.enable');
  // A cold Android WebView can stall while compiling the flagship client.
  // Retry only startup; all route, pixel and asset assertions remain strict.
  const current = await waitFor('location.href', 'initial cold WebView URL', 120_000);
  const url = new URL(current);
  url.search = '';
  url.searchParams.set('graphicsCompare', '1');
  url.searchParams.set('graphicsPath', 'babylon');
  url.searchParams.set('babylonBackend', 'webgl2');
  url.searchParams.set('p28FlagshipVisualQa', '1');
  await call('Page.navigate', { url: url.toString() });
  const surface = await waitFor(`(() => {
    if (document.readyState !== 'complete') return '';
    if (document.querySelector('.class-intake')) return 'intake';
    return [...document.querySelectorAll('button')].some(b =>
      (b.getAttribute('aria-label') || b.textContent || '').trim().toLowerCase() === 'operations')
      ? 'command' : '';
  })()`, 'command/intake');
  if (surface === 'intake') {
    const selectedClass = await evaluate(`(() => {
      const b = document.querySelector('[aria-label="Select Vanguard class"]');
      if (!b) return false;
      b.click(); return true;
    })()`);
    if (!selectedClass) throw new Error('P28-G5 cannot select Vanguard.');
    await waitFor('Boolean(document.querySelector(\'[aria-label="Confirm Vanguard"]\') && !document.querySelector(\'[aria-label="Confirm Vanguard"]\').disabled)', 'class confirm');
    await clickButton('Confirm Vanguard');
  }
  await waitFor(`[...document.querySelectorAll('button')].some(b =>
    (b.getAttribute('aria-label') || b.textContent || '').trim().toLowerCase() === 'operations')`, 'Command Deck');
  // Rotating Ice Mine appears in cycle three: the eleven-location
  // standard rotation yields slots 3, 4, 5, including Ice at index 5. Keep the same
  // campaign state precondition from generateStandardContracts; do not loosen
  // the production unlock rule or forge a contract DOM node for QA.
  const seeded = await evaluate(`(() => {
    const stateKey = 'ironshade-vector-state-v1';
    const campaignKey = 'ironshade-vector-campaign-v1';
    const stateRaw = localStorage.getItem(stateKey);
    const campaignRaw = localStorage.getItem(campaignKey);
    // Fresh class intake persists campaign in state; returning players may
    // also have the dedicated campaign key. The headed browser QA handles both.
    let updated = false;
    if (stateRaw) {
      const state = JSON.parse(stateRaw);
      if (state?.campaign) {
        state.campaign.cycle = 3;
        localStorage.setItem(stateKey, JSON.stringify(state));
        updated = true;
      }
    }
    if (campaignRaw) {
      const campaign = JSON.parse(campaignRaw);
      campaign.cycle = 3;
      localStorage.setItem(campaignKey, JSON.stringify(campaign));
      updated = true;
    }
    return updated;
  })()`);
  if (!seeded) throw new Error('P28-G5 could not seed the persisted cycle-three campaign for Ice Mine.');
  await call('Page.reload', { ignoreCache: true });
  await waitFor(`[...document.querySelectorAll('button')].some(b =>
    (b.getAttribute('aria-label') || b.textContent || '').trim().toLowerCase() === 'operations')`, 'cycle-three Command Deck');
  await clickButton('Operations');
  await waitFor(`[...document.querySelectorAll('button')].some(b =>
    (b.textContent || '').trim().toLowerCase() === 'contracts')`, 'Operations');
  await clickButton('Contracts');
  await waitFor('Boolean(document.querySelector(\'button[data-location="ice-mine"]\'))', 'Ice Mine contract');
  const selected = await evaluate(`(() => {
    const b = document.querySelector('button[data-location="ice-mine"]');
    if (!b || b.disabled) return false;
    b.click(); return true;
  })()`);
  if (!selected) throw new Error('P28-G5 could not select Ice Mine.');
  await waitFor('document.querySelector(\'button[data-location="ice-mine"]\')?.classList.contains("selected")', 'contract selection');
  await clickButton('Deploy Selected Contract');

  const ready = `(() => {
    const d = document.querySelector('canvas')?.dataset;
    return d?.babylonScenario === 'ice-mine'
      && d.graphicsPathLoaded === 'babylon'
      && d.babylonBackend === 'webgl2'
      && d.renderTier === 'high'
      && d.p28FlagshipCapture === 'high-tier-qa-visual-only'
      && Boolean(d.babylonSharedWorldAssets)
      && d.babylonSharedWorldAssets.split(',').every(id => id.endsWith('-lod0'))
      && d.babylonInit === 'ready'
      && Number(d.babylonFrames || 0) >= 2
      && d.babylonEnvironmentState === 'ready'
      && d.icePremiumAssetState === 'ready'
      && Number(d.icePremiumBindings || 0) >= 80
      && d.icePremiumSurfaces === 'deck-plate,painted-metal,bare-metal,polymer-rubber,emissive-fixture'
      && d.environmentIbl === 'shared-prefiltered:ready'
      && d.environmentHazardLanguage === 'shared-hazards+brittle-support-fracture'
      && d.environmentFractureVfx === 'support-cracks+shard-burst+frost-pulse'
      && d.iceGrounding === 'player+enemies:soft-contact'
      && Number(d.iceGroundedProps) === 4
      && d.babylonRouteMarkingProfile === 'ice-recessed-bore-inlay'
      && Number(d.babylonRouteMarkingMaxWidth) > 0
      && Number(d.babylonRouteMarkingMaxWidth) <= 0.20
      && d.babylonSharedWorldArtState === 'ready'
      && d.missionVisualReadiness === 'ready'
      && d.missionVisualMode === 'authored'
      && Number(d.babylonSharedWorldPendingCount || 0) === 0
      && Number(d.babylonSharedWorldFailedCount || 0) === 0
      && Number(d.babylonSharedWorldMappedCount || 0) > 0
      && Number(d.babylonSharedWorldAuthoredCount || 0) === Number(d.babylonSharedWorldMappedCount || 0)
      && Number(d.babylonSharedWorldFallbackCount || 0) === 0
      && d.objectiveWorldCue === 'beacon+navigation-path'
      && d.interactableReadability === 'shape-coded+state-emissive+floor-cue:quality-safe';
  })()`;
  await waitFor(ready, 'Ice Mine route / authored-world visual readiness', 90_000);
  await sleep(650);
  // Shift the actual player/camera toward the opposing combat line before
  // freezing the normal scene: target silhouettes should not sit entirely
  // behind the right-hand landscape touch controls.
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  await sleep(1200);
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  await sleep(450);
  await waitFor(ready, 'reframed Ice Mine combat line', 20_000);
  const beforeVisual = await evaluate(`(() => {
    const d = document.querySelector('canvas')?.dataset ?? {};
    return { assetIds: d.babylonSharedWorldAssets ?? '',
      artState: d.babylonSharedWorldArtState ?? '',
      premium: d.icePremiumAssetState ?? '', ibl: d.environmentIbl ?? '' };
  })()`);
  const normalBytes = await capture('android-p28g5-ice-mine-normal.png');
  const before = await evaluate("document.querySelector('canvas')?.dataset.babylonIceMinePlayerPosition ?? ''");
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  await sleep(650);
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  await sleep(500);
  await waitFor(ready, 'post-input Ice Mine cues', 20_000);
  // An action frame must contain real combat, not just a changed walking
  // position. Use the same on-screen manual-aim + touch FIRE path as G9.
  const combatInput = await evaluate(`(() => {
    const canvas = document.querySelector('canvas')?.getBoundingClientRect();
    const fire = document.querySelector('.fire-button');
    const target = fire?.getBoundingClientRect();
    if (!canvas || !target || !target.width || !target.height || fire.disabled) return null;
    return {
      aimX: canvas.left + canvas.width * 0.72,
      aimY: canvas.top + canvas.height * 0.50,
      fireX: target.left + target.width / 2,
      fireY: target.top + target.height / 2,
    };
  })()`);
  if (!combatInput) throw new Error('P28-G5 real FIRE control is not visible');
  const touch = async (type, id, x, y) => await call('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ id, x, y }],
  });
  await touch('touchStart', 497, combatInput.aimX, combatInput.aimY);
  await touch('touchMove', 497, combatInput.aimX + 38, combatInput.aimY - 16);
  await sleep(130);
  await touch('touchEnd', 497, combatInput.aimX + 38, combatInput.aimY - 16);
  await sleep(400);
  const shotsBefore = await evaluate("Number(document.querySelector('.game-root')?.dataset.weaponShots ?? '0')");
  let shotsAfter = shotsBefore;
  let actionBytes = 0;
  for (let attempt = 0; attempt < 3 && shotsAfter <= shotsBefore; attempt += 1) {
    await touch('touchStart', 510 + attempt, combatInput.fireX, combatInput.fireY);
    try {
      for (let i = 0; i < 5 && shotsAfter <= shotsBefore; i += 1) {
        await sleep(280);
        shotsAfter = await evaluate("Number(document.querySelector('.game-root')?.dataset.weaponShots ?? '0')");
      }
      if (shotsAfter > shotsBefore) {
        await waitFor(ready, 'live-fire Ice Mine authored scene', 20_000);
      }
    } finally {
      await touch('touchEnd', 510 + attempt, combatInput.fireX, combatInput.fireY);
    }
    if (shotsAfter <= shotsBefore) await sleep(400);
  }
  if (shotsAfter <= shotsBefore) {
    throw new Error('P28-G5 action screenshot requires real shots after touch FIRE: ' + shotsBefore + '->' + shotsAfter);
  }
  // A shot count alone can select an idle frame between enemy wind-ups.
  // Observe the rendered attack on both sides of the native screenshot.
  // No simulation pause, synthetic telegraph, recoloring or edited frame.
  const warningSnapshot = `(() => {
    const d = document.querySelector('canvas')?.dataset;
    return { active: Number(d?.babylonEnemyTelegraphActive ?? 0),
      id: d?.babylonEnemyTelegraphLastId ?? '', last: d?.babylonEnemyTelegraphLast ?? '' };
  })()`;
  let warningBefore = null;
  let warningAfter = null;
  const warningDeadline = Date.now() + 45_000;
  while (Date.now() < warningDeadline) {
    const beforeWarning = await evaluate(warningSnapshot);
    if ((iceWarningSample(beforeWarning)?.remaining ?? 0) < 0.28) {
      await sleep(80);
      continue;
    }
    const bytes = await capture('android-p28g5-ice-mine-action.png');
    const afterWarning = await evaluate(warningSnapshot);
    if (auditIceWarningCapture(beforeWarning, afterWarning)) {
      warningBefore = beforeWarning;
      warningAfter = afterWarning;
      actionBytes = bytes;
      break;
    }
    await sleep(80);
  }
  if (actionBytes < 20_000 || !auditIceWarningCapture(warningBefore, warningAfter)) {
    throw new Error('P28-G5 no real active enemy warning bracketed the action screenshot');
  }
  console.log('P28G5_LIVE_WARNING_FRAME_PASS ' + JSON.stringify({ warningBefore, warningAfter }));
  const result = await evaluate(`(() => {
    const canvas = document.querySelector('canvas');
    const d = canvas?.dataset ?? {};
    return {
      capturedRoute: d.babylonScenario ?? '',
      tier: d.renderTier ?? '', captureMode: d.p28FlagshipCapture ?? '',
      backend: d.babylonBackend ?? '',
      routeStyle: d.babylonRouteMarkingProfile ?? '',
      routeMaxWidth: Number(d.babylonRouteMarkingMaxWidth || 0),
      mappedObjects: Number(d.babylonSharedWorldMappedCount || 0),
      authoredObjects: Number(d.babylonSharedWorldAuthoredCount || 0),
      fallbackObjects: Number(d.babylonSharedWorldFallbackCount || 0),
      assetIds: d.babylonSharedWorldAssets ?? '',
      artState: d.babylonSharedWorldArtState ?? '',
      premium: d.icePremiumAssetState ?? '', premiumBindings: Number(d.icePremiumBindings || 0),
      ibl: d.environmentIbl ?? '', groundProps: Number(d.iceGroundedProps || 0),
      fractureLanguage: d.environmentHazardLanguage ?? '', fractureVfx: d.environmentFractureVfx ?? '',
      worldObjects: Number(d.worldObjectCount || 0),
      playerPosition: d.babylonIceMinePlayerPosition ?? '',
      objectiveCue: d.objectiveWorldCue ?? '',
      width: canvas?.width ?? 0, height: canvas?.height ?? 0,
    };
  })()`);
  if (result.tier !== 'high' || result.captureMode !== 'high-tier-qa-visual-only'
      || before === result.playerPosition || result.capturedRoute !== 'ice-mine' || result.artState !== 'ready' || result.premium !== 'ready'
    || !result.assetIds || result.fallbackObjects > 0 || result.authoredObjects !== result.mappedObjects
    || !result.tier || result.width <= 0 || result.height <= 0
    || !(shotsAfter > shotsBefore) || !(normalBytes > 20_000 && actionBytes > 20_000)) {
    throw new Error('P28-G5 actual Android visual proof incomplete: ' + JSON.stringify(result));
  }
  writeFileSync('android-p28g5-ice-mine.json', JSON.stringify({
    task: 'P28-G5', deviceValidation: 'emulator-visual-evidence-not-physical-thermal-acceptance',
    normalScreenshot: 'android-p28g5-ice-mine-normal.png',
    actionScreenshot: 'android-p28g5-ice-mine-action.png',
    screenshotsBytes: [normalBytes, actionBytes], beforePosition: before,
    actionInput: 'manual-aim+live-touch-fire', shotsBefore, shotsAfter, warningBefore, warningAfter,
    beforeAssetIds: beforeVisual.assetIds, beforeArtState: beforeVisual.artState,
    beforePremium: beforeVisual.premium, beforeIbl: beforeVisual.ibl, ...result,
  }, null, 2) + '\n');
  console.log('ANDROID_P28G5_ICE_VISUAL_CAPTURE_PASS route=ice-mine authored=' + result.authoredObjects + ' width=' + result.routeMaxWidth + ' tier=' + result.tier);
} finally {
  socket.close();
}
