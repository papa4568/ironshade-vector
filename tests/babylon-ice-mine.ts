import { compactIceTacticalCue } from '../src/game/compactTacticalCue';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BABYLON_ICE_MINE_IDENTITY,
  BABYLON_ICE_MINE_LIGHTING,
  BABYLON_ICE_MINE_PREMIUM_SURFACES,
  iceMineFractureBudget,
} from '../src/game/babylonIceMinePresentation';
import { getMapNavigationPlan } from '../src/game/mapNavigation';
import { BABYLON_ROUTE_MARKING_WIDTHS } from '../src/game/babylonRouteMarkings';
import { createDefaultCampaign, generateStandardContracts } from '../src/game/campaign';
import { auditAuthoredVisualProvenance, auditIceWarningCapture } from '../tools/p28g5-ice-provenance.mjs';
import { findLiveWarningPair, liveWarningCandidates } from '../tools/live-enemy-warning-proof.mjs';
import { auditBrightEdgeMargins } from '../tools/p28g5-bright-edge.mjs';

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// Cross-location exact APK review showed the Ice Mine assist target
// (Long Arc Jury-Rig Foreman) truncating its full identity at phone zoom.
// This source contract binds the fix to the informational HUD only.
const combatHud = read('src/combatHudGlance.css');
assert(combatHud.includes('.game-root[data-location="ice-mine"] .target-readout {')
  && combatHud.includes('width: min(28vw, 22rem);')
  && combatHud.includes('.game-root[data-location="ice-mine"] .target-readout header b {')
  && combatHud.includes('white-space: normal;')
  && combatHud.includes('text-overflow: clip;')
  && combatHud.includes('overflow-wrap: anywhere;'),
  'G5 target identification must not ellipsize the Foreman on landscape Android');
const renderer = read('src/game/babylonCombatRenderer.ts');
assert(renderer.includes("const iceMineNearThreatLookAhead = this.canvas.dataset.babylonScenario === 'ice-mine' && !narrow ? 4.2 : 0"),
  'Ice Mine near-side live hostiles must stay above bottom-edge gameplay banner');
// Only match the actual camera eye/aim expressions. A new route-local offset
// is allowed between the Ice and Cryo terms; each existing offset must still
// translate both coordinates of the eye AND target, with no world-state change.
const cameraEyeStart = renderer.indexOf('this.camera.position.set(px + cameraOffset');
const cameraTargetStart = renderer.indexOf('this.cameraTarget.set(', cameraEyeStart);
const cameraApplyStart = renderer.indexOf('this.camera.setTarget(this.cameraTarget);', cameraTargetStart);
assert(cameraEyeStart !== -1 && cameraTargetStart > cameraEyeStart && cameraApplyStart > cameraTargetStart,
  'Ice/Cryo visual regression must inspect the actual camera eye and target');
const cameraEye = renderer.slice(cameraEyeStart, cameraTargetStart);
const cameraAim = renderer.slice(cameraTargetStart, cameraApplyStart);
assert(renderer.includes("const cryoNearThreatLookAhead = this.canvas.dataset.babylonScenario === 'cryo-reserve' && !narrow ? 4.2 : 0;"),
  'Cryo near-threat look-ahead must remain route-scoped');
for (const routeOffset of ['iceMineNearThreatLookAhead', 'cryoNearThreatLookAhead']) {
  const count = (text: string) => text.split(' + ' + routeOffset).length - 1;
  assert(count(cameraEye) === 2 && count(cameraAim) === 2,
    'Ice/Cryo camera offset must translate both eye and target axes: ' + routeOffset);
}
assert(renderer.includes("const iceContrast = this.canvas.dataset.babylonScenario === 'ice-mine'")
  && renderer.includes("iceContrast ? colorFromHex(0x8ccfe4).scale(0.38)")
  && renderer.includes("iceMineTouchLanePan = this.canvas.dataset.babylonScenario === 'ice-mine' && !narrow ? 4.4 : 0")
  && renderer.includes("iceMineNearThreatLookAhead - iceMineTouchLanePan")
  && renderer.includes("iceMineNearThreatLookAhead + iceMineTouchLanePan"),
  'Ice Mine real hostile mesh contrast and touch-lane framing must remain route-local');
assert(compactIceTacticalCue('SUBSURFACE ICE-MINING INSTALLATION // ISOLATE BOTH THAW-GRID BRANCHES BEFORE DAMAGED HEATING LINES DESTABILIZE THE BORE WALLS. // BREACH GUARD') === 'ISOLATE BOTH THAW-GRID BRANCHES', 'Ice tactical compact cue case 1');
assert(compactIceTacticalCue('TACTICAL ALERT // DAMAGED GRID // KEEP CLEAR // extra detail') === 'DAMAGED GRID // KEEP CLEAR', 'Ice tactical compact cue case 2');
assert(compactIceTacticalCue('BREACH GUARD') === 'BREACH GUARD', 'Ice tactical compact cue case 3');
const telegraphs = read('src/game/babylonEnemyTelegraphs.ts');
const ice = read('src/game/babylonIceMinePresentation.ts');
assert(telegraphs.includes("const iceWarning = this.canvas.dataset.babylonScenario === 'ice-mine'")
  && telegraphs.includes("clamp01(0.12 + Math.sin(state.time * 10 + enemy.id * 0.73) * 0.015)")
  && telegraphs.includes("parallaxWarning || iceWarning ? visual.laneMaterial")
  && telegraphs.includes("iceWarning ? 0.48 : 1"),
  'P28-G9 sibling proof must preserve Ice Mine danger rings without opaque salmon lane slabs');
const world = read('src/game/babylonWorldPresentation.ts');
const browser = read('scripts/browser-runtime-smoke.mjs');
const workflow = read('.github/workflows/browser-e2e.yml');
const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };

assert(
  JSON.stringify(BABYLON_ICE_MINE_IDENTITY) === JSON.stringify({
    silhouette: 'bore-crystals',
    material: 'frosted-industrial',
    lighting: 'ice-cyan',
    propSet: 'drill-service',
  }),
  'P27-C5 Babylon Ice Mine art identity must preserve the Three baseline.',
);


assert(
  BABYLON_ICE_MINE_LIGHTING.id === 'ice-cyan'
    && BABYLON_ICE_MINE_LIGHTING.keyColor === 0xd2e7ef
    && BABYLON_ICE_MINE_LIGHTING.rimColor === 0x7ec9df
    && BABYLON_ICE_MINE_LIGHTING.emergencyColor === 0x76cde9
    && BABYLON_ICE_MINE_LIGHTING.keyIntensity === 2.1
    && BABYLON_ICE_MINE_LIGHTING.rimIntensity === 1.1
    && BABYLON_ICE_MINE_LIGHTING.emergencyIntensity === 8
    && BABYLON_ICE_MINE_LIGHTING.exposure === 1.08,
  'P27-C5 Babylon Ice Mine lighting must retain the ice-cyan Three profile.',
);


const fullFracture = iceMineFractureBudget(false, 1);
const coarseFracture = iceMineFractureBudget(true, 1);
const reducedFracture = iceMineFractureBudget(true, 0.54);
assert(
  fullFracture.shardBudget === 8
    && fullFracture.crackBudget === 3
    && fullFracture.detail === '8-shards+3-cracks+frost-pulse'
    && coarseFracture.shardBudget === 8
    && coarseFracture.crackBudget === 3
    && coarseFracture.detail === '8-shards+3-cracks+frost-pulse'
    && reducedFracture.shardBudget === 4
    && reducedFracture.crackBudget === 2
    && reducedFracture.detail === '4-shards+2-cracks+frost-pulse',
  'P27-C5 Babylon fracture cues must retain flagship density for coarse input and reduce only under the adaptive VFX budget.',
);

const navigation = getMapNavigationPlan('ice-mine');
assert(
  navigation.routes.length >= 6
    && navigation.routes.some(route => route.kind === 'primary' && route.id === 'primary-spine')
    && navigation.landmarks.map(item => item.label).join('|') === 'ACCESS BORE|EXTRACTION TUNNEL|SUBGLACIAL VAULT',
  'P27-C5 Ice Mine must retain deterministic navigation and all three landmarks.',
);

assert(
  ice.includes("environmentVisual = 'procedural-ice-mine-babylon'")
    && ice.includes("environmentLandmark = 'subglacial-vault-ice-pillars'")
    && ice.includes("environmentComposition = 'access-bore+reinforced-extraction-tunnel+subglacial-vault'")
    && ice.includes("environmentTunnelSequence = 'access-bore>extraction-tunnel>subglacial-vault'")
    && ice.includes("environmentMachineDetail = 'cryo-pump:2+coolant-manifold:3+freeze-compressor:2'")
    && ice.includes("environmentBrittleSupportIds = BRITTLE_SUPPORT_IDS.join(',')")
    && ice.includes("environmentFractureVfx = 'support-cracks+shard-burst+frost-pulse'")
    && ice.includes("environmentHazardLanguage = 'shared-hazards+brittle-support-fracture'")
    && ice.includes("bossPresentation = 'rhea-kade'")
    && ice.includes("bossSilhouette = 'bore-cowl+cryo-tanks+fracture-ram'")
    && ice.includes("bossCue = 'fracture-ring+cryo-halo+fracture-ram'")
    && ice.includes("locationArtIdentity = 'bore-crystals|frosted-industrial|ice-cyan|drill-service'")
    && ice.includes("babylonIceMineParity = 'architecture+frost-materials+props+interactables+hazards+fracture+navigation+boss-cues+shared-world-cues'"),
  'P27-C5 Babylon Ice Mine must expose architecture, frost materials, machinery, fracture hazards, navigation, boss cues, and parity telemetry.',
);

assert(
  renderer.includes("const iceMineScenario = mission.location === 'ice-mine';")
    && renderer.includes("this.canvas.dataset.babylonScenario = mission.location;")
    && renderer.includes('this.worldPresentation.sync(state, mission, budget.detailScale);')
    && renderer.includes('this.iceMinePresentation.sync(')
    && renderer.includes("this.jovianHarvesterPresentation.release('scenario-switch');")
    && renderer.includes("this.iceMinePresentation.release('scenario-switch');"),
  'P27-C5 renderer must run Ice Mine through shared Babylon gameplay cues while keeping location presentations isolated.',
);

assert(
  world.includes('biomeWorldState(mission.location, state)')
    && world.includes('this.syncObjects(state, detailScale);')
    && world.includes('this.syncHazards(')
    && world.includes('this.syncObjective(')
    && world.includes('this.syncGroundLoot(state, detailScale);')
    && world.includes('this.syncBreaches('),
  'P27-C5 shared Babylon world presentation must retain interactables, hazards, objectives, loot, breaches, and location state cues.',
);

assert(
  browser.includes('BROWSER_P27C5_BABYLON_ICE_MINE_PASS')
    && workflow.includes('BROWSER_E2E_GRAPHICS_PATH=babylon BROWSER_E2E_LOCATION=ice-mine'),
  'P27-C5 must be covered by the headed Babylon browser route on desktop and mobile-landscape.',
);

assert(
  pkg.scripts?.['test:babylon-ice-mine']?.includes('tests/babylon-ice-mine.ts')
    && pkg.scripts?.build?.includes('npm run test:babylon-ice-mine'),
  'P27-C5 unit/source regression must be wired into the full production build.',
);

const readiness = read('src/game/babylonRefineryMissionReadiness.ts');
assert(
  BABYLON_ICE_MINE_PREMIUM_SURFACES.join(',') === 'deck-plate,painted-metal,bare-metal,polymer-rubber,emissive-fixture'
    && ice.includes('this.premiumSurfaces = createBabylonPremiumPbrSurfaceLibrary(scene)')
    && ice.includes("new CubeTexture('/assets/environments/refinery-prefiltered.env'")
    && ice.includes('ice.subSurface.isTranslucencyEnabled = true')
    && ice.includes('ice.clearCoat.roughness = 0.15')
    && ice.includes("this.canvas.dataset.babylonEnvironmentState = premiumReady && this.iblReady ? 'ready' : 'loading'")
    && ice.includes('this.premiumSurfaces.dispose()')
    && ice.includes('this.iblTexture.dispose()')
    && ice.includes('this.iceVeinTexture.dispose()')
    && ice.includes('frost.albedoTexture = this.iceVeinTexture;')
    && ice.includes('ice.albedoTexture = this.iceVeinTexture;'),
  'P28-G5 must deliver premium KTX2/IBL readiness, frosted translucency and owned resource cleanup.',
);
assert(
  ['p28-g5-frost-wall-strata-', 'p28-g5-frost-wall-buttress-', 'p28-g5-bore-wall-crystal-facet-', 'p28-g5-frost-wall-footing-', 'p28-g5-frost-wall-cap-', 'p28-g5-frame-diagonal-brace-',
    'p28-g5-service-recessed-rail-', 'p28-g5-service-deck-crossbar-', 'p28-g5-cryo-pump-collar-',
    'p28-g5-manifold-feed-', 'p28-g5-compressor-cooling-bank-', 'p28-g5-ice-pillar-facet-seam-']
    .every(name => ice.includes(name))
    && ice.includes('babylonRouteMarkingWidth(route.kind)')
    && BABYLON_ROUTE_MARKING_WIDTHS.primary <= 0.20
    && !ice.includes("scaled(route.kind === 'primary' ? 72")
    && ice.includes('this.groundingSource.createInstance')
    && ice.includes('this.enemyGrounding.delete(id)')
    && ice.includes('this.groundingTexture.dispose()')
    && ice.includes("this.canvas.dataset.environmentSurfaceDetail = 'frost-wall:10+ice-pillar:5'")
    && ice.includes('this.canvas.dataset.icePremiumSurfaceDetail')
    && ice.includes('crystal-facets:40')
    && ice.includes('relief-veins:70')
    && ice.includes('p28-g5-frost-wall-relief-vein-')
    && ice.includes('p28-g5-compressor-relief-fin-')
    && ice.includes("0x76b9cb, 0.03, 0.48")
    && ice.includes("0xa6d7eb, 0.02, 0.21"),
  'P28-G5 scene depth, grounding and narrow route inlays must not regress.',
);
assert(
  ice.includes('collar.parent = pump;')
    && ice.includes('collar.position.set(0, ring * scale, 0);')
    && !ice.includes('collar.parent = this.root;')
    && !ice.includes('collar.rotation.y = Math.PI / 2;'),
  'P28-G5 cryo pump collars must inherit pump bore orientation and local axis offset.',
);
assert(
  world.includes("mission.location === 'ice-mine'")
    && readiness.includes("mission.location === 'ice-mine'")
    && ice.includes('this.syncBrittleSupports(state, renderBudget)')
    && ice.includes('this.fracturePulses.set(id, pulse)')
    && ice.includes('this.bossCueRoot.setEnabled(Boolean(activeBoss))'),
  'P28-G5 must await shared-world authored LOD0 and retain live fracture/boss hazard cues.',
);
const iceRotation = generateStandardContracts({ ...createDefaultCampaign(), cycle: 3 });
assert(iceRotation.some(contract => contract.location === 'ice-mine')
    && !generateStandardContracts({ ...createDefaultCampaign(), cycle: 2 }).some(contract => contract.location === 'ice-mine'),
  'P28-G5 Android visual QA must use the actual cycle-three rotating Ice Mine contract.');
const proof = {
  capturedRoute: 'ice-mine', backend: 'webgl2', tier: 'high', captureMode: 'high-tier-qa-visual-only',
  assetIds: 'refinery-crate-lod0,refinery-pipe-rack-lod0',
  beforeAssetIds: 'refinery-crate-lod0,refinery-pipe-rack-lod0',
  mappedObjects: 16, authoredObjects: 16, fallbackObjects: 0,
  artState: 'ready', beforeArtState: 'ready', premium: 'ready', beforePremium: 'ready',
  premiumBindings: 100, ibl: 'shared-prefiltered:ready', beforeIbl: 'shared-prefiltered:ready',
  routeStyle: 'ice-recessed-bore-inlay', routeMaxWidth: 0.16,
  objectiveCue: 'beacon+navigation-path', worldObjects: 16, groundProps: 4,
  fractureLanguage: 'shared-hazards+brittle-support-fracture',
};
assert(auditAuthoredVisualProvenance(proof).valid, 'P28-G5 legitimate Ice Mine provenance must pass.');
assert(auditAuthoredVisualProvenance({
  ...proof,
  beforeAssetIds: 'refinery-pipe-rack-lod0,' + proof.assetIds,
}).valid, 'Camera-culling an initially visible authored asset is not late asset pop-in.');
const introducedLod = auditAuthoredVisualProvenance({
  ...proof,
  beforeAssetIds: 'refinery-pipe-rack-lod0',
});
assert(!introducedLod.valid && introducedLod.problems.includes('late-asset-pop-in'),
  'Newly visible authored assets absent from the ready-before view must fail G5 provenance.');

for (const [name, change, expected] of [
  ['wrong-route', {capturedRoute: 'jovian-harvester'}, 'wrong-map-or-backend'],
  ['fallback', {fallbackObjects: 1}, 'procedural-box-or-unresolved-world-slot'],
  ['premium', {premiumBindings: 39}, 'missing-or-unready-premium-material'],
  ['route-band', {routeMaxWidth: 0.24}, 'oversized-route-material'],
  ['fracture', {fractureLanguage: 'no-fracture'}, 'missing-fracture-cue'],
  ['late-pop-in', {beforeArtState: 'loading'}, 'late-asset-pop-in'],
] as const) {
  const audit = auditAuthoredVisualProvenance({ ...proof, ...change });
  assert(!audit.valid && audit.problems.includes(expected), 'P28-G5 negative control admitted ' + name);
}


// The shared center crop misses edge-to-edge Android landscape letterboxing.
const marginFrame = (margin: number, right = false) => {
  const width = 200, height = 100, pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = (y * width + x) * 4;
    const bright = right ? x >= width - margin : x < margin;
    pixels[p] = pixels[p + 1] = pixels[p + 2] = bright ? 250 : 15;
    pixels[p + 3] = 255;
  }
  return { width, height, pixels };
};
assert(auditBrightEdgeMargins(marginFrame(0)).valid, 'Dark full-bleed gameplay must pass edge audit.');
assert(!auditBrightEdgeMargins(marginFrame(16)).valid, 'P28-G5 must reject a white left Android letterbox.');
assert(!auditBrightEdgeMargins(marginFrame(16, true)).valid, 'P28-G5 must reject a white right Android letterbox.');

// An idle or unrelated attack must not attest an actual warning frame.
const activeIceWarning = { active: 1, id: '17', last: 'elite:standard|elite-bracket|range:690|remaining:0.61' };
const laterIceWarning = { ...activeIceWarning, last: activeIceWarning.last.replace('0.61', '0.32') };
assert(auditIceWarningCapture(activeIceWarning, laterIceWarning));
for (const bad of [
  { ...laterIceWarning, active: 0 }, { ...laterIceWarning, id: '18' },
  { ...laterIceWarning, last: laterIceWarning.last.replace('0.32', '0.00') },
  { ...laterIceWarning, last: laterIceWarning.last.replace('0.32', '0.80') },
  { ...laterIceWarning, last: laterIceWarning.last.replace('elite-bracket', 'rifle-line') },
  { ...laterIceWarning, last: 'invalid' },
]) assert(!auditIceWarningCapture(activeIceWarning, bad));
assert(!auditIceWarningCapture({ ...activeIceWarning, last: activeIceWarning.last.replace('0.61', '0.20') }, laterIceWarning));
// Native capture must survive a change in the highest-countdown enemy
// without granting evidence to a newly started, unrelated or expired attack.
const otherWarning = { ...activeIceWarning, id: '18', last: activeIceWarning.last.replace('0.61', '0.85') };
const otherLater = { ...otherWarning, last: otherWarning.last.replace('0.85', '0.56') };
assert(findLiveWarningPair([activeIceWarning, otherWarning], [otherLater, laterIceWarning])?.warningAfter === laterIceWarning,
  'Match the persistent attack even if rendered source ordering changes');
assert(findLiveWarningPair([activeIceWarning, otherWarning], [otherLater])?.warningBefore === otherWarning,
  'Other remaining same-source attacks may attest the native frame');
assert(findLiveWarningPair([activeIceWarning], [otherLater]) === null, 'A new source cannot attest the captured frame');
assert(findLiveWarningPair([activeIceWarning], [{ ...laterIceWarning, last: laterIceWarning.last.replace('0.32', '0.80') }]) === null,
  'A restarted attack cannot attest the captured frame');
assert(liveWarningCandidates([null, activeIceWarning, { ...activeIceWarning, last: activeIceWarning.last.replace('0.61', '0.20') }]).length === 1,
  'Only active valid warnings with remaining capture time are eligible');
const captureHelper = read('tools/live-enemy-warning-capture.mjs');
const nativeCaptureAt = captureHelper.indexOf("adb('shell', 'screencap', '-p', remote)");
const postSampleAt = captureHelper.indexOf('const after = await readSample()', nativeCaptureAt);
const pullAt = captureHelper.indexOf("adb('pull', remote, path)", postSampleAt);
const auditAt = captureHelper.indexOf('auditGameplayFrame(decodeScreenshotPng(png))', pullAt);
assert(nativeCaptureAt >= 0 && postSampleAt > nativeCaptureAt && pullAt > postSampleAt && auditAt > pullAt,
  'Native screenshot bracketing excludes transfer and pixel decoding latency');
assert(captureHelper.includes('await recoverFrame(path);') && captureHelper.includes('else if (match)'),
  'Obstruction recovery must not be accepted as the bracketed attack image');
// Exact-APK normal/action proof must exercise genuine Ice Mine cycle-three
// deployment and reject missing textures, fallback slots and pale route bands.
const capture = read('tools/android-p28g5-ice-capture.mjs');
const iceVisualWorkflow = read('.github/workflows/p28-g5-ice-visual-qa.yml');
const shell = read('tools/android-p28g5-ice-capture.sh');
const verifier = read('tools/verify-p28g5-gameplay-frames.mjs');
assert(
  capture.includes('state.campaign.cycle = 3')
    && capture.includes("d?.babylonScenario === 'ice-mine'")
    && capture.includes("d.icePremiumAssetState === 'ready'")
    && capture.includes("Number(d.icePremiumBindings || 0) >= 80")
    && capture.includes("d.environmentIbl === 'shared-prefiltered:ready'")
    && capture.includes("d.environmentHazardLanguage === 'shared-hazards+brittle-support-fracture'")
    && capture.includes("d.babylonSharedWorldArtState === 'ready'")
    && capture.includes("d.missionVisualReadiness === 'ready'")
    && capture.includes("Number(d.babylonRouteMarkingMaxWidth) <= 0.20")
    && capture.includes("actionInput: 'manual-aim+live-touch-fire'")
    && capture.includes('shotsAfter > shotsBefore')
    && capture.includes('captureLiveEnemyWarning({')
    && capture.includes('readSample: () => evaluate(warningSnapshot)')
    && verifier.includes('auditIceWarningCapture(state.warningBefore, state.warningAfter)')
    && capture.includes("Input.dispatchTouchEvent")
    && shell.includes('android-p28g5-ice-mine-normal.png')
    && shell.includes('if [[ ! -s android-p28g5-ice-mine-device.png ]]; then')
    && shell.includes('mv "$diagnostic_frame" android-p28g5-ice-mine-device.png')
    && !shell.includes('screencap -p > android-p28g5-ice-mine-device.png')
    && verifier.includes('auditGameplayPair')
    && verifier.includes('auditBrightEdgeMargins')
    && shell.includes('P28-G5 Android display has a bright outer letterbox')
    && iceVisualWorkflow.includes('ironshade-vector-pr-android-apk')
    && iceVisualWorkflow.includes("'tools/p28g5-android-frame.mjs'")
    && iceVisualWorkflow.includes("'src/game/babylonRouteMarkings.ts'")
    && iceVisualWorkflow.includes("'src/game/babylonPremiumPbrSurfaceLibrary.ts'")
    && iceVisualWorkflow.includes('G5 Independent Copilot PNG Inspection')
    && iceVisualWorkflow.includes("'tools/p28g5-bright-edge.mjs'")
    && iceVisualWorkflow.includes('const repaired = match[0].replace')
    && iceVisualWorkflow.includes('id: visual_evidence_upload')
    && iceVisualWorkflow.includes('artifact-ids:')
    && iceVisualWorkflow.includes('screenshot_artifact_id')
    && !iceVisualWorkflow.includes('name: p28-g5-exact-apk-ice-${{ github.event.pull_request.head.sha }}\n\n      - name: Verify screenshot origin')
    && iceVisualWorkflow.includes('--attachment android-p28g5-ice-mine-normal.png')
    && iceVisualWorkflow.includes('--attachment android-p28g5-ice-mine-action.png')
    && iceVisualWorkflow.includes('--model auto --no-ask-user')
    && iceVisualWorkflow.includes('imagesActuallyViewed !== true')
    && iceVisualWorkflow.includes('p28g5-copilot-visual-review.json')
    && iceVisualWorkflow.includes('github.event.pull_request.head.sha'),
  'P28-G5 exact-APK Ice Mine proof must enforce real textures/LOD0/route/frame content.');

console.log('BABYLON_ICE_MINE_PASS identity=bore-crystals+frosted-industrial+ice-cyan+drill-service fracture=state-linked navigation=shared boss=rhea-kade world=shared-cues browser=headed');
