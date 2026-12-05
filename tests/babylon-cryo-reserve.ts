import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  BABYLON_CRYO_RESERVE_IDENTITY,
  BABYLON_CRYO_RESERVE_LIGHTING,
  cryoReservePurgeMode,
  cryoReserveRenderProfile,
  cryoReserveValveState,
} from '../src/game/babylonCryoReservePresentation';
import { getMapNavigationPlan } from '../src/game/mapNavigation';
import { auditCryoVisualProvenance } from '../tools/p28g8-cryo-provenance.mjs';
import { auditCryoAndroidAppCrash } from '../tools/p28g8-android-crash-audit.mjs';
import { compactTacticalHazardCue } from '../src/game/compactTacticalCue';

const babylon = readFileSync('src/game/babylonCombatRenderer.ts', 'utf8');
const world = readFileSync('src/game/babylonWorldPresentation.ts', 'utf8');
const readiness = readFileSync('src/game/babylonRefineryMissionReadiness.ts', 'utf8');
const presentation = readFileSync('src/game/babylonCryoReservePresentation.ts', 'utf8');
const telegraphs = readFileSync('src/game/babylonEnemyTelegraphs.ts', 'utf8');
const encounters = readFileSync('src/game/encounters.ts', 'utf8');
const director = readFileSync('src/game/director.ts', 'utf8');
const interdiction = readFileSync('src/game/postKhepriInterdiction.ts', 'utf8');
const smoke = readFileSync('scripts/browser-runtime-smoke.mjs', 'utf8');
const hudCss = readFileSync('src/combatHudGlance.css', 'utf8');
const hudComponent = readFileSync('src/components/GameCanvas.tsx', 'utf8');
const workflow = readFileSync('.github/workflows/browser-e2e.yml', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };

// Shared environmental director messages can strike Cryo regardless of the
// route-specific boiloff warning. Never display just "DIRECTOR EVENT".
assert.equal(compactTacticalHazardCue('DIRECTOR EVENT // LIFE-SUPPORT PURGE // TEMPORARY ATMOSPHERE DEFICIT'),
  'LIFE-SUPPORT PURGE // TEMPORARY ATMOSPHERE DEFICIT');
assert.equal(compactTacticalHazardCue('DIRECTOR EVENT // COOLANT RUPTURE // THERMAL DANGER ACTIVE'),
  'COOLANT RUPTURE // THERMAL DANGER ACTIVE');
assert.equal(compactTacticalHazardCue('SURVEY STATUS // PURGE VALVE OPEN // COOLING'),
  'SURVEY STATUS // PURGE VALVE OPEN');


assert.deepEqual(BABYLON_CRYO_RESERVE_IDENTITY, {
  silhouette: 'tank-gallery',
  material: 'vacuum-jacketed-cryogenic',
  lighting: 'cold-blue',
  propSet: 'purge-service',
});
assert.deepEqual(BABYLON_CRYO_RESERVE_LIGHTING, {
  id: 'cold-blue',
  keyColor: 0xd0e3ed,
  rimColor: 0x77c6de,
  emergencyColor: 0x76cde9,
  keyIntensity: 2.2,
  rimIntensity: 1.65,
  emergencyIntensity: 8.4,
  exposure: 1.13,
});

assert.equal(cryoReservePurgeMode(0), 'nominal');
assert.equal(cryoReservePurgeMode(1), 'boiloff-purge');
assert.equal(cryoReserveValveState(0, 2), 'armed');
assert.equal(cryoReserveValveState(1, 2), 'partial');
assert.equal(cryoReserveValveState(2, 2), 'routed');
assert.equal(cryoReserveValveState(0, 0), 'offline');

const full = cryoReserveRenderProfile(1, false);
const coarse = cryoReserveRenderProfile(1, true);
const performance = cryoReserveRenderProfile(0.5, false);
assert.equal(full.name, 'full');
assert.equal(full.tankInstances, 7);
assert.equal(full.galleryFrameInstances, 6);
assert.equal(full.pipeRunInstances, 4);
assert.equal(full.plumeInstances, 3);
assert.equal(coarse.name, 'full');
assert.equal(coarse.tankInstances, 7);
assert.equal(coarse.galleryFrameInstances, 6);
assert.equal(coarse.pipeRunInstances, 4);
assert.equal(coarse.plumeInstances, 3);
assert.equal(performance.name, 'performance');
assert.equal(performance.pipeRunInstances, 2);
assert.equal(performance.plumeInstances, 1);

const navigation = getMapNavigationPlan('cryo-reserve');
assert.equal(navigation.routes.length, 8);
assert.deepEqual(navigation.landmarks.map(item => item.label), ['SERVICE COLLAR', 'PROPELLANT GALLERY', 'UMBRA TANK FARM']);

assert.ok(encounters.includes("function configureCryoReserve(state: SimState)"));
assert.ok(encounters.includes("coverObject('cryo-tank-a', 'Vacuum-jacket tank A'"));
assert.ok(encounters.includes("coverObject('cryo-tank-b', 'Vacuum-jacket tank B'"));
assert.ok(encounters.includes("coverObject('cryo-tank-c', 'Vacuum-jacket tank C'"));
assert.ok(encounters.includes("addAt('purge-valve-a', 'LH2 purge valve'"));
assert.ok(encounters.includes("addAt('purge-valve-b', 'Methane purge valve'"));
assert.ok(encounters.includes("boss.variant = 'umbraMarshal'"));
assert.ok(encounters.includes("'siphon-node-a'") && encounters.includes("'siphon-node-b'"));
assert.ok(director.includes("state.sectors[0].label = 'SERVICE COLLAR'"));
assert.ok(director.includes("state.sectors[1].label = 'PROPELLANT GALLERY'"));
assert.ok(director.includes("state.sectors[2].label = 'UMBRA TANK FARM'"));
assert.ok(director.includes("deployHazard(state, 980, 520, 'boiloffJet', 6.5)"));
assert.ok(director.includes("deployHazard(state, 1370, 620, 'boiloffJet', 6)"));
assert.ok(director.includes('CRYOGENIC BOILOFF // SERVICE GALLERY PURGE PLUME LIVE'));
assert.ok(director.includes('RESERVE PRESSURE RISE // SECONDARY BOILOFF PURGE'));
assert.ok(interdiction.includes("location: 'cryo-reserve'"));
assert.ok(interdiction.includes("mode: 'thermal-routing'"));
assert.ok(interdiction.includes("deepTarget: 'Umbra Systems Marshal Oren Saal'"));

for (const marker of [
  "environmentVisual = 'procedural-cryo-reserve-babylon'",
  "environmentLandmark = 'staggered-vacuum-jacket-tank-gallery'",
  "environmentComposition = 'service-collar+propellant-gallery+umbra-tank-farm'",
  "environmentZoneIdentity = 'service-collar:valve-service+vacuum-jacket|gallery:staggered-tanks+boiloff-headers+purge-plumes|tank-farm:tank-saddles+umbra-manifold+siphon-bus'",
  "environmentMaterials = 'vacuum-jacketed-steel+frosted-insulation+cold-blue-purge+cold-cyan-service'",
  "environmentPurgeTimeline = '10.0s:first-boiloff>21.0s:secondary-purge'",
  "environmentHazardLanguage = 'shared-hazards+boiloff-jet+limited-atmosphere+damaged-grid+purge-routing'",
  "locationArtIdentity = 'tank-gallery|vacuum-jacketed-cryogenic|cold-blue|purge-service'",
  "interactableBiome = 'cryo-reserve'",
  "bossPresentation = umbraMarshal ? 'oren-saal' : 'reserve-command'",
  "bossSilhouette = 'purge-manifold+cold-siphon-spines+marshal-core'",
  "bossCue = 'purge-lance+bus-siphon+bus-reroute'",
  "babylonCryoReserveParity = 'tank-gallery-architecture+cryogenic-materials+props+interactables+hazards+boiloff-purges+purge-valves+siphon-relays+navigation+boss-cues+shared-world-cues'",
]) assert.ok(presentation.includes(marker), 'missing Cryo Reserve parity marker: ' + marker);

assert.ok(presentation.includes("object.id === 'purge-valve-a'"));
assert.ok(presentation.includes("object.id === 'purge-valve-b'"));
assert.ok(presentation.includes("hazard.active && hazard.kind === 'boiloffJet'"));
assert.ok(presentation.includes("['purgeLance', 'busSiphon', 'busReroute'].includes(activeBoss.bossPattern)"));
assert.ok(babylon.includes("import { BabylonCryoReservePresentation } from './babylonCryoReservePresentation';"));
assert.ok(babylon.includes("const cryoReserveScenario = mission.location === 'cryo-reserve';"));
assert.ok(babylon.includes("this.cryoReservePresentation.sync(state, budget, mission.conditions.includes('low-visibility'));"));
assert.ok(babylon.includes('momentum-exchange,cryo-reserve'));
assert.ok(babylon.includes('this.worldPresentation.sync(state, mission, budget.detailScale);'));
assert.ok(smoke.includes('async function p27C9BabylonCryoReserveAudit()'));
assert.ok(smoke.includes('BROWSER_P27C9_BABYLON_CRYO_RESERVE_PASS'));
assert.ok(smoke.includes("environmentBoiloffObserved === 'sim-hazard-deployed'"));
assert.ok(presentation.includes("this.canvas.dataset.cryoSimulationTime = state.time.toFixed(2)"));
assert.ok(presentation.includes("state.telemetry.environmentBoiloffDeployments ?? 0"));
assert.ok(smoke.includes("simulated-purge-diagnostics="));
assert.ok(smoke.includes("90_000,"));

assert.ok(smoke.includes("['boiloff-purge', 'nominal'].includes(state.hazardMode)"));
assert.ok(!smoke.includes("state.hazardMode !== 'boiloff-purge'"));
assert.ok(!smoke.includes("canvas?.dataset.environmentHazardMode === 'boiloff-purge'"));
assert.ok(presentation.includes("boiloffJets.length > 0 || (state.telemetry.environmentBoiloffDeployments ?? 0) > 0"));
assert.ok(director.includes("if (!hazard) return; Object.assign(hazard"));
assert.ok(director.includes("if (kind === 'boiloffJet') state.telemetry.environmentBoiloffDeployments = (state.telemetry.environmentBoiloffDeployments ?? 0) + 1;"));
assert.ok(director.includes('state.telemetry.environmentBoiloffDeployments = 0;'), 'mission setup must clear prior boiloff proof');
assert.ok(!director.includes("runtime.elapsed >= 10) state.telemetry.environmentBoiloffDeployments"));
assert.ok(presentation.includes("this.canvas.dataset.environmentBoiloffObserved = this.boiloffObserved ? 'sim-hazard-deployed' : 'pending'"));
assert.ok(presentation.includes("this.boiloffObserved = false;\n    this.canvas.dataset.environmentBoiloffObserved = 'pending';"));
assert.ok(smoke.includes("Orbital Station post-movement authored enemy readiness"));
assert.ok(smoke.includes("else if (targetLocation === 'cryo-reserve') await p27C9BabylonCryoReserveAudit();"));
assert.ok(workflow.includes("interdiction.step = 1"));
assert.ok(workflow.includes('BROWSER_E2E_GRAPHICS_PATH=babylon BROWSER_E2E_LOCATION=cryo-reserve'));
assert.ok(workflow.includes('p27c9-cryo-reserve.png'));
assert.ok(pkg.scripts['test:babylon-cryo-reserve']);
assert.ok(pkg.scripts.build.includes('npm run test:babylon-cryo-reserve'));


const crateBindings: [string, string][] = Array.from({ length: 5 }, (_, i) =>
  ['crate-' + i, 'refinery-cover-crate-lod0']);
const processorBinding: [string, string] = ['enemy-tether-a', 'refinery-processor-lod0'];
const mountedBindings: [string, string, number][] = [
  ...crateBindings.map(([id, asset], i): [string, string, number] => [id, asset, i + 1]),
  [...processorBinding, 6],
];
const validG8Proof = {
  task: 'P28-G8', mapReentry: 'exit-to-command-and-redeploy:ready',
  capturedRoute: 'cryo-reserve', backend: 'webgl2',
  tier: 'high', captureMode: 'high-tier-qa-visual-only',
  assetIds: 'refinery-cover-crate-lod0', beforeAssetIds: 'refinery-cover-crate-lod0',
  beforeMappedObjects: 5, beforeAuthoredObjects: 5,
  beforeObjectAssets: crateBindings, objectAssets: crateBindings,
  beforeMountedObjectAssets: mountedBindings, mountedObjectAssets: mountedBindings,
  beforeFallbackObjects: 0, beforePendingCount: 0, beforeFailedCount: 0,
  artState: 'ready', beforeArtState: 'ready',
  mappedObjects: 5, authoredObjects: 5, fallbackObjects: 0, pendingCount: 0, failedCount: 0,
  premium: 'ready', beforePremium: 'ready', premiumBindings: 110,
  ibl: 'shared-prefiltered:ready', beforeIbl: 'shared-prefiltered:ready',
  routeStyle: 'cryo-recessed-service-inlay', routeMaxWidth: 0.16,
  objectiveCue: 'beacon+navigation-path', worldObjects: 5,
  actionInput: 'manual-aim+live-touch-fire', shotsBefore: 2, shotsAfter: 5,
  normalBoiloff: 1,
  hazardLanguage: 'shared-hazards+boiloff-jet+limited-atmosphere+damaged-grid+purge-routing',
  surfaceDetail: 'vacuum-jacket-tank:7+jacket-hoop:35+thermal-sensor:14+gallery-valve-bank:12+frost-cuff:14+pressure-gauge:7+ambient-cold-vent:21+frost-scar:56+frost-cladding:14+jacket-relief-panel:42+instrument-trunk:14',
};
assert.ok(auditCryoVisualProvenance(validG8Proof).valid);
// Newly activated mission hardware is not late asset loading: both frames
// have fully authored, settled active objects, even if the active set grows.
const activatedWorldObject = {
  ...validG8Proof,
  assetIds: 'refinery-cover-crate-lod0,refinery-processor-lod0',
  objectAssets: [...crateBindings, processorBinding],
  mappedObjects: 6,
  authoredObjects: 6,
  worldObjects: 6,
};
assert.ok(auditCryoVisualProvenance(activatedWorldObject).valid,
  'new active mapped object should not be misclassified as late asset pop-in');
const replacedActiveObject = {
  ...activatedWorldObject, mappedObjects: 5, authoredObjects: 5, worldObjects: 5,
  objectAssets: [...crateBindings.slice(1), processorBinding],
};
assert.ok(auditCryoVisualProvenance(replacedActiveObject).valid,
  'one pre-mounted tether activation plus one inactive crate must pass without requiring count growth');
for (const patch of [
  { mappedObjects: 5, authoredObjects: 5 }, // active binding count disagrees
  { beforeMappedObjects: 5, beforeAuthoredObjects: 4 }, // old frame had an unready asset
  { assetIds: 'refinery-processor-lod0', mappedObjects: 6, authoredObjects: 6 }, // incomplete family inventory
  { beforeMountedObjectAssets: mountedBindings.slice(0, -1) }, // genuinely late-mounted processor
  { mountedObjectAssets: [...mountedBindings.slice(0, -1), [...processorBinding, 7]] }, // replacement mount
  { mountedObjectAssets: [...mountedBindings.slice(0, -1), [...processorBinding, 1]] }, // duplicate mount identity
  { beforePendingCount: 1 }, // prior unresolved active world slot
  { beforeFailedCount: null }, // missing evidence is not zero
  { pendingCount: 1 }, // later unresolved active world slot
  { objectAssets: [...crateBindings.slice(1), crateBindings[1], processorBinding] }, // duplicate object id
]) {
  const result = auditCryoVisualProvenance({ ...activatedWorldObject, ...patch });
  assert.ok(result.problems.includes('late-asset-pop-in'),
    'P28-G8 asset delta without fully authored activation was incorrectly approved');
}
for (const [label, patch, reason] of [
  ['other-map', { capturedRoute: 'momentum-exchange' }, 'wrong-map-or-backend'],
  ['missing-asset', { assetIds: '' }, 'not-authored-lod0-flagship-visual'],
  ['unready-ibl', { ibl: 'shared-prefiltered:loading' }, 'missing-or-unready-premium-material'],
  ['unbound-pbr', { premiumBindings: 4 }, 'missing-or-unready-premium-material'],
  ['placeholder', { authoredObjects: 4, fallbackObjects: 1 }, 'procedural-box-or-unresolved-world-slot'],
  ['oversized-route', { routeMaxWidth: 1.2 }, 'oversized-route-material'],
  ['no-reentry', { mapReentry: '' }, 'missing-map-reentry-proof'],
  ['no-combat', { shotsAfter: 2 }, 'no-real-combat-action'],
  ['late-pbr', { beforePremium: 'loading' }, 'late-asset-pop-in'],
  ['wrong-hazard', { hazardLanguage: 'wash' }, 'missing-boiloff-thermal-hazard-cues'],
  ['missing-thermal-dressing', { surfaceDetail: 'vacuum-jacket-tank:7+jacket-hoop:35+thermal-sensor:14+gallery-valve-bank:12' }, 'missing-cryo-material-hardware-detail'],
] as const) {
  const report = auditCryoVisualProvenance({ ...validG8Proof, ...patch });
  assert.ok(!report.valid && report.problems.includes(reason),
    'P28-G8 accepted unsafe screenshot provenance: ' + label);
}
const g8Workflow = readFileSync('.github/workflows/p28-g8-cryo-visual-qa.yml', 'utf8');
const g8Capture = readFileSync('tools/android-p28g8-cryo-capture.mjs', 'utf8');
const g8Shell = readFileSync('tools/android-p28g8-cryo-capture.sh', 'utf8');
assert.ok(g8Capture.includes("interdiction.step = 1"));
assert.ok(g8Capture.includes("interdiction.completed = ['interdiction-0-undecided']"));
assert.ok(g8Capture.includes("d?.babylonScenario === 'cryo-reserve'"));
assert.ok(g8Capture.includes('beforeMappedObjects: beforeVisual.mappedObjects'));
assert.ok(g8Capture.includes('beforeAuthoredObjects: beforeVisual.authoredObjects'));
assert.ok(g8Capture.includes('beforeMountedObjectAssets: beforeVisual.mountedObjectAssets'));
assert.ok(g8Capture.includes('JSON.parse(d.babylonSharedWorldMountedObjectAssets'));
const mountedWorldSource = readFileSync('src/game/babylonWorldPresentation.ts', 'utf8');
assert.ok(mountedWorldSource.includes('mountedObjectAssets?.push([object.id, authoredWorld.assetId, authoredWorld.mount.uniqueId])'),
  'G8 mounted identity proof must observe actual authored mounts, not fabricated family counts');
assert.ok(g8Capture.includes('const current = target.url;'));
assert.ok(hudComponent.includes("activeMission.location === 'cryo-reserve'")
  && hudComponent.includes("message.startsWith('CRYOGENIC BOILOFF')")
  && hudComponent.includes("message.startsWith('UMBRA CRYOGENIC PROPELLANT RESERVE')")
  && hudComponent.includes("return 'ROUTE BOTH PURGE VALVES // CLEAR GALLERY';")
  && hudComponent.includes("message.startsWith('RESERVE PRESSURE RISE')")
  && hudComponent.includes("return compactTacticalHazardCue(message);")
  && hudComponent.includes('aria-label={hud.eventT > 0 && !bossTransitionCue'),
  'Cryo mobile events must be concise while retaining the complete accessible director transcript');
assert.ok(hudCss.includes('.game-root[data-location="cryo-reserve"] .target-readout header b')
  && hudCss.includes('.game-root[data-location="cryo-reserve"] .transient-alert-lane.event .combat-alert b')
  && hudCss.includes('width: min(32vw, 26rem);')
  && hudCss.includes('overflow-wrap: anywhere;'),
  'Cryo target and tactical HUD must show full identities without ellipses or moving touch hitboxes');
assert.ok(hudCss.includes('.game-root[data-location="cryo-reserve"] .boss-name'));
assert.ok(hudCss.includes('.game-root[data-location="cryo-reserve"] .class-mechanic-hud {')
  && hudCss.includes('left: max(6px, env(safe-area-inset-left));')
  && hudCss.includes('top: 22%;')
  && hudCss.includes('width: min(16vw, 13rem);'),
  'G8 actual phone BREACH GUARD card must not hide left-side enemy or danger ring');
assert.ok(hudCss.includes('white-space: normal;'));
assert.ok(hudCss.includes('text-overflow: clip;'));
assert.ok(presentation.includes("MeshBuilder.CreatePlane('p28-g8-ambient-cold-vent-"));
assert.ok(g8Capture.includes('origin=observed-live-webview'));
assert.ok(!g8Capture.includes("waitFor('location.href', 'initial cold WebView URL', 120_000)"));
assert.ok(g8Capture.includes("d.cryoPremiumAssetState === 'ready'"));
assert.ok(g8Capture.includes('const normalBoiloff = await evaluate('));
assert.ok(!g8Capture.includes("'actual Cryo Reserve boiloff purge gameplay'"));
assert.ok(g8Capture.includes('normalBoiloff, beforePosition: before'));
assert.ok(g8Capture.includes("d.babylonSharedWorldArtState === 'ready'"));
assert.ok(g8Capture.includes("d.missionVisualReadiness === 'ready'"));
assert.ok(g8Capture.includes("await awaitCryoReady('post-reentry Cryo Reserve authored-world readiness'"));
assert.ok(g8Capture.includes("actionInput: 'manual-aim+live-touch-fire', shotsBefore, shotsAfter"));
assert.ok(g8Workflow.includes('G8 Independent Copilot PNG Inspection'));
assert.ok(g8Workflow.includes('--attachment android-p28g8-cryo-reserve-normal.png'));
assert.ok(g8Workflow.includes('script: bash tools/android-p28g8-cryo-capture.sh'));
assert.ok(g8Shell.includes('adb install -r "$APK"'));
assert.ok(g8Capture.includes("await call('Runtime.enable', {}, 60_000)")
  && g8Capture.includes("await call('Page.enable', {}, 60_000)")
  && g8Capture.includes("async function call(method, params = {}, timeoutMs = 25_000)"),
  'only Cryo CDP cold-start domain handshake gets 60s; actual game proof remains strict');
assert.ok(g8Shell.includes("grep -qE 'Error: P28-G8 CDP timeout: (Runtime|Page)\\.enable'")
  && g8Shell.includes('ANDROID_P28G8_CDP_STARTUP_RELAUNCH attempt=')
  && g8Shell.includes('if [[ ! -s android-p28g8-cryo-reserve-pixel-report.json ]]'),
  'Cryo may only re-launch an actual native WebView after a proven pre-frame domain timeout');

assert.ok(g8Shell.includes('tools/verify-p28g8-gameplay-frames.mjs'));
assert.ok(g8Shell.includes('node tools/p28g8-android-crash-audit.mjs android-p28g8-cryo-reserve-logcat.txt'));
assert.ok(!g8Shell.includes("grep -E 'FATAL EXCEPTION|Process:"));
const androidInstrumentationCrash = [
  '10-29 14:46:12.400 2428 2442 E AndroidRuntime: FATAL EXCEPTION: UiAutomation',
  '10-29 14:46:12.400 2428 2442 E AndroidRuntime: PID: 2428',
  '10-29 14:46:12.400 2428 2442 E AndroidRuntime: java.lang.RuntimeException: Bad file descriptor',
].join('\n');
assert.deepEqual(auditCryoAndroidAppCrash(androidInstrumentationCrash), { valid: true, reasons: [] },
  'unrelated UiAutomation instrumentation crash must not invalidate real APK frames');
for (const [label, sample] of [
  ['android-runtime', '10-29 E AndroidRuntime: FATAL EXCEPTION: main\n10-29 E AndroidRuntime: Process: app.ironshade.vector, PID: 5000'],
  ['app-anr', '10-29 E ActivityManager: ANR in app.ironshade.vector'],
  ['am-crash', '10-29 I am_crash: [0,5000,app.ironshade.vector,1]'],
] as const) {
  assert.ok(!auditCryoAndroidAppCrash(sample).valid, 'real app crash was ignored: ' + label);
}

assert.ok(g8Shell.includes("report.capturedRoute !== \"cryo-reserve\""));

// P28-G8: actual shared KTX2 material binding, authored-world readiness
// and dedicated cryogenic detail regressions. Live frame proof remains required.
for (const marker of [
  "createBabylonPremiumPbrSurfaceLibrary(scene)",
  "this.premiumSurfaces.get('deck-plate')",
  "this.premiumSurfaces.get('painted-metal')",
  "this.premiumSurfaces.get('bare-metal')",
  "this.premiumSurfaces.get('polymer-rubber')",
  "this.premiumSurfaces.get('emissive-fixture')",
  "const shared = new Set(this.premiumSurfaces.materials.values())",
  "mesh.material instanceof PBRMaterial && shared.has(mesh.material)",
  "material.albedoTexture?.isReady() === true",
  "material.bumpTexture?.isReady() === true",
  "material.metallicTexture?.isReady() === true",
  "premiumReady && this.iblReady ? 'ready' : 'loading'",
  "new CubeTexture('/assets/environments/refinery-prefiltered.env'",
  "this.premiumSurfaces.dispose()",
  "this.iblTexture.dispose()",
  "babylonRouteMarkingWidth(route.kind)",
  "p28-g8-jacket-hoop-",
  "p28-g8-tank-thermal-sensor-",
  "p28-g8-gallery-valve-bank-",
  "p28-g8-header-flange-",
  "p28-g8-purge-handwheel-grip-",
  "p28-g8-valve-control-face-",
  "p28-g8-cryogenic-frost-cuff-",
  "p28-g8-cryogenic-sightline-",
  "p28-g8-tank-pressure-gauge-",
  "p28-g8-ambient-cold-vent-",
  "this.ambientColdVaporMaterial.alpha = 0.76",
  "new DynamicTexture('p28-g8-neck-vapor-soft-alpha'",
  "this.ambientColdVaporMaterial.useAlphaFromDiffuseTexture = true",
  "this.ambientColdVaporTexture.dispose()",
  "p28-g8-frozen-jacket-cladding-",
  "this.ambientColdVaporMaterial.disableDepthWrite = true",
  "p28-g8-tank-frost-scar-",
  "jacket.emissiveColor = colorFromHex(0x80b5c5).scale(0.055)",
  "p28-g8-vacuum-jacket-relief-panel-",
  "p28-g8-tank-instrument-trunk-",
  "const pipeData = [[0.28, 0.28, 9.0], [0.46, 0.72, 10.4]",
  "this.ambientColdVents.forEach((vent, index) =>",
  "this.ambientColdVaporMaterial.dispose()",
  "this.canvas.dataset.cryoPremiumBindings = String(this.premiumBindingCount)",
]) assert.ok(presentation.includes(marker), 'P28-G8 missing visual/readiness gate: ' + marker);
// The true combat hazard remains mechanically legible; only the uninterrupted
// slab opacity/width is reduced for Cryo, with bright source/target/tick cues.
assert.ok(telegraphs.includes("const cryoWarning = this.canvas.dataset.babylonScenario === 'cryo-reserve';"));
assert.ok(telegraphs.includes(': cryoWarning || parallaxWarning'));
assert.ok(telegraphs.includes('? clamp01((parallaxWarning ? 0.12 : 0.14) + Math.sin(state.time * 10 + enemy.id * 0.73) * 0.025)'));
assert.ok(telegraphs.includes("const laneWidth = Math.max(0.08, scaled(profile.width)) * (annexWarning ? 0.64 : cryoWarning ? 0.68 : parallaxWarning ? 0.74 : iceWarning ? 0.48 : 1)"));
assert.ok(telegraphs.includes("tick.setEnabled(annexWarning || momentumWarning || cryoWarning || parallaxWarning || iceWarning)"));
assert.ok(babylon.includes("const cryoActorLift = this.canvas.dataset.babylonScenario === 'cryo-reserve' ? 0.34 : 0;"));
assert.ok(babylon.includes("const cryoContrast = this.canvas.dataset.babylonScenario === 'cryo-reserve';"));
assert.ok(babylon.includes("const cryoWideFraming = !narrow && this.canvas.dataset.babylonScenario === 'cryo-reserve';")
  && babylon.includes("cryoWideFraming ? (this.coarse ? 16.8 : 15.1)")
  && babylon.includes("cryoContrast ? 0.62")
  && babylon.includes("cryoSilhouette ? 1.48 : parallaxSilhouette ? 1.64 : 1")
  && babylon.includes("cryoSilhouette ? 1.28 : parallaxSilhouette ? 1.42 : 1")
  && babylon.includes("cryoSilhouette ? 1.42 : parallaxSilhouette ? 1.60 : 1"),
  'real Cryo enemies and danger rings must be framed away from the touch control edge and retain visible rim cues');

assert.ok(presentation.includes('p28-g9-cryo-hoarfrost-collar-')
  && presentation.includes('p28-g9-cryo-insulation-rime-')
  && presentation.includes('hoarfrost-collar:14+insulation-rime:56'),
  'rough visible frost is physical geometry on the seven actual pressure tanks');
assert.ok(presentation.includes("0x142b33, 0.10, 0.96")
  && presentation.includes("colorFromHex(0x26434f).scale(0.009 * routePulse)"),
  'Cryo floor markings must recede beneath readable machine and hazard cues');
assert.ok(presentation.includes("p28-g8-tank-crystalline-rime-")
  && presentation.includes("0xc2dfe6, 0.08, 0.96, 0xb7e6ef, 0.17"),
  'Cryo frost must exist as lit, curved, visible insulation on actual tank jackets');
// The real 3120x1440 action/device captures clipped the rear tank cap.
// Keep Cryo-only widen proportional, preserving view inclination and other
// missions' camera/touch framing.
const cryoCameraHeights = [16.8, 15.1] as const;
const cryoCameraOffsets = [12.9, 11.7] as const;
const oldCryoHeights = [15.5, 13.9] as const;
const oldCryoOffsets = [11.9, 10.8] as const;
for (let i = 0; i < 2; i++) {
  const depthRatio = Math.hypot(cryoCameraHeights[i], cryoCameraOffsets[i] * Math.SQRT2)
    / Math.hypot(oldCryoHeights[i], oldCryoOffsets[i] * Math.SQRT2);
  const beforeAngle = Math.atan2(oldCryoHeights[i], oldCryoOffsets[i] * Math.SQRT2);
  const afterAngle = Math.atan2(cryoCameraHeights[i], cryoCameraOffsets[i] * Math.SQRT2);
  assert.ok(depthRatio >= 1.075 && depthRatio < 1.10
    && Math.abs(afterAngle - beforeAngle) < 0.008,
    'G8 camera must reveal the rear vessel without altering perspective inclination');
}
assert.ok(babylon.includes("cryoWideFraming ? (this.coarse ? 12.9 : 11.7)")
  && babylon.includes("cryoWideFraming ? (this.coarse ? 16.8 : 15.1)")
  && babylon.includes("momentumWideFraming ? (this.coarse ? 17.0 : 15.2)")
  && babylon.includes("momentumWideFraming ? (this.coarse ? 12.9 : 11.6)"),
  'Cryo camera must widen only its own landscape view, not sibling routes');

assert.ok(babylon.includes("const cryoTouchLanePan = this.canvas.dataset.babylonScenario === 'cryo-reserve' && !narrow ? 5.2 : 0;")
  && babylon.includes('momentumTouchLanePan + cryoTouchLanePan + parallaxTouchLanePan')
  && babylon.includes('momentumTouchLanePan - cryoTouchLanePan - parallaxTouchLanePan'),
  'Cryo combat camera must show real enemy silhouettes outside the unchanged right-side touch rail');
// Protect the actual four eye/target axes, not one incidental adjacency
// between sibling-route expressions. Ice Mine's lateral camera pan is zero
// on Cryo, whose existing near-threat look-ahead remains unchanged.
const cryoCameraBegin = babylon.indexOf('this.camera.position.set(px + cameraOffset');
const cryoCameraEnd = babylon.indexOf('this.camera.setTarget(this.cameraTarget);', cryoCameraBegin);
const cryoCameraBlock = babylon.slice(cryoCameraBegin, cryoCameraEnd);
assert.ok(cryoCameraBegin !== -1 && cryoCameraEnd > cryoCameraBegin
  && babylon.includes("const cryoNearThreatLookAhead = this.canvas.dataset.babylonScenario === 'cryo-reserve' && !narrow ? 4.2 : 0;")
  && (cryoCameraBlock.match(/ \+ cryoNearThreatLookAhead/g) || []).length === 4
  && (cryoCameraBlock.match(/ \+ iceMineNearThreatLookAhead/g) || []).length === 4
  && (cryoCameraBlock.match(/[+-] iceMineTouchLanePan/g) || []).length === 4,
  'Cryo camera must expose near-side live warnings without moving world actors or touch controls');
assert.ok(babylon.includes("colorFromHex(0xa6d8e8).scale(0.34)"));
assert.ok(presentation.includes("this.frostAlbedoTexture = new DynamicTexture('p28-g9-cryo-frost-albedo-atlas'")
  && presentation.includes("this.frostNormalTexture = new DynamicTexture('p28-g9-cryo-frost-normal-atlas'")
  && presentation.includes('frostCrust.bumpTexture = this.frostNormalTexture;')
  && presentation.includes('frozenPanel.bumpTexture = this.frostNormalTexture;')
  && presentation.includes('this.frostAlbedoTexture.dispose();')
  && presentation.includes('this.frostNormalTexture.dispose();'),
  'real Cryo frost surface relief must have deterministic albedo/normal atlases and release GPU resources');
assert.ok(presentation.includes("jacket.albedoColor = new Color3(0.49, 0.63, 0.71)"));
assert.ok(presentation.includes('p28-g9-cryo-circular-thermal-dial-')
  && presentation.includes('p28-g9-cryo-dial-needle-')
  && presentation.includes('p28-g9-cryo-pressure-head-stud-')
  && presentation.includes('p28-g9-cryo-frost-fracture-'),
  'Cryo tanks need readable front-mounted instrumentation and separated frost/steel faces');
assert.ok(world.includes("|| mission.location === 'momentum-exchange' || mission.location === 'cryo-reserve'\n      || mission.location === 'parallax-array';"));
assert.ok(readiness.includes("|| mission.location === 'momentum-exchange' || mission.location === 'cryo-reserve'\n       || mission.location === 'parallax-array');"));
assert.ok(presentation.includes("this.canvas.dataset.babylonRouteMarkingMaxWidth = String(BABYLON_ROUTE_MARKING_WIDTHS.primary)"));
assert.ok(!presentation.includes("const width = route.kind === 'primary' ? 0.12 : 0.076;"));

console.log('BABYLON_CRYO_RESERVE_PASS identity=tank-gallery|vacuum-jacketed-cryogenic|cold-blue|purge-service routes=' + navigation.routes.length + ' landmarks=' + navigation.landmarks.map(item => item.label).join('|') + ' purge=10s>21s valves=2');
