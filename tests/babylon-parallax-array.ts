import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { InternalTexture, InternalTextureSource } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Scene } from '@babylonjs/core/scene';
import { babylonRouteMarkingWidth } from '../src/game/babylonRouteMarkings';
import { createDefaultCampaign } from '../src/game/campaign';
import { applyEncounterLayout } from '../src/game/encounters';
import { getParallaxDebtContract } from '../src/game/parallaxDebt';
import { AdaptiveRenderBudget } from '../src/game/renderQuality';
import { createSimulation } from '../src/game/sim';
import {
  BabylonParallaxArrayPresentation,
  BABYLON_PARALLAX_ARRAY_IDENTITY,
  BABYLON_PARALLAX_ARRAY_LIGHTING,
  parallaxArrayRenderProfile,
  parallaxReferenceState,
  parallaxShearMode,
} from '../src/game/babylonParallaxArrayPresentation';
import { getMapNavigationPlan } from '../src/game/mapNavigation';

const babylon = readFileSync('src/game/babylonCombatRenderer.ts', 'utf8');
const presentation = readFileSync('src/game/babylonParallaxArrayPresentation.ts', 'utf8');
const encounters = readFileSync('src/game/encounters.ts', 'utf8');
const director = readFileSync('src/game/director.ts', 'utf8');
const sim = readFileSync('src/game/sim.ts', 'utf8');
const parallax = readFileSync('src/game/parallaxDebt.ts', 'utf8');
const smoke = readFileSync('scripts/browser-runtime-smoke.mjs', 'utf8');
const workflow = readFileSync('.github/workflows/browser-e2e.yml', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };

assert.deepEqual(BABYLON_PARALLAX_ARRAY_IDENTITY, {
  silhouette: 'baseline-pylons',
  material: 'metrology-composite',
  lighting: 'reference-violet',
  propSet: 'inertial-reference',
});
assert.deepEqual(BABYLON_PARALLAX_ARRAY_LIGHTING, {
  id: 'reference-violet',
  keyColor: 0xe2ddf1,
  rimColor: 0x9a87cf,
  emergencyColor: 0x7864ba,
  keyIntensity: 2.2,
  rimIntensity: 1.15,
  emergencyIntensity: 8.1,
  exposure: 1.06,
});

assert.deepEqual(parallaxArrayRenderProfile(1, false), {
  name: 'full',
  frameInstances: 3,
  carriageInstances: 3,
  anchorInstances: 8,
  shearInstances: 3,
});
assert.equal(parallaxArrayRenderProfile(0.8, false).name, 'balanced');
assert.equal(parallaxArrayRenderProfile(0.5, false).name, 'performance');
assert.deepEqual(parallaxArrayRenderProfile(1, true), parallaxArrayRenderProfile(1, false), 'Coarse input alone must preserve the full Parallax Array profile.');
assert.equal(parallaxReferenceState(0, 3), 'armed');
assert.equal(parallaxReferenceState(1, 3), 'partial');
assert.equal(parallaxReferenceState(3, 3), 'aligned');
assert.equal(parallaxReferenceState(0, 0), 'offline');
assert.equal(parallaxShearMode(1, 0.1), 'reference-shear');
assert.equal(parallaxShearMode(0, 0.4), 'gravity-split');
assert.equal(parallaxShearMode(0, 0.2), 'nominal');

const navigation = getMapNavigationPlan('parallax-array');
assert.ok(navigation.routes.length >= 6);
assert.deepEqual(navigation.landmarks.map(item => item.label), ['NEAR BASELINE', 'CROSS-TRACK GALLERY', 'DEEP REFERENCE']);

for (const marker of [
  "patchObject(state, 'bulkhead-a', { label: 'Near-baseline mass carriage'",
  "patchObject(state, 'bulkhead-b', { label: 'Reference interferometer housing'",
  "patchObject(state, 'conduit-a', { label: 'Baseline timing bus'",
  "patchObject(state, 'arena-cover', { label: 'Deep-reference carriage'",
  "['parallax-frame-a', 760, 340]",
  "['parallax-frame-b', 1080, 690]",
  "['parallax-frame-c', 1370, 390]",
  "addAt('reference-node-a', labels[0], 'gravityControl', 0)",
  "addAt('reference-node-b', labels[1], 'gravityControl', 1)",
  "addAt('reference-node-c', labels[2], 'gravityControl', 2)",
]) assert.ok(encounters.includes(marker), 'missing Parallax authored encounter cue: ' + marker);

assert.ok(director.includes("contract.location === 'parallax-array'"));
assert.ok(director.includes("runtime.elapsed >= 8"));
assert.ok(director.includes("deployHazard(state, 980, 420, 'vectorWash', 6)"));
assert.ok(director.includes("runtime.elapsed >= 19"));
assert.ok(director.includes("deployHazard(state, 1420, 620, 'vectorWash', 6)"));
assert.ok(sim.includes("object.id.startsWith('reference-node-')"));
assert.ok(sim.includes('PHYSICAL BASELINE ALIGNED'));
assert.ok(sim.includes("boss.variant === 'baselineKeeper'"));
assert.ok(sim.includes("['parallaxSweep', 'baselineFork', 'shearCollapse', 'baselineFork']"));
assert.ok(parallax.includes("title: 'Parallax Debt // Blind Meridian'"));
assert.ok(parallax.includes("deepTarget: 'Baseline Keeper Sera Nox'"));
assert.ok(parallax.includes("phaseFinale: true"));

for (const marker of [
  "environmentVisual = 'procedural-parallax-array-babylon'",
  "environmentLandmark = 'three-point-long-baseline'",
  "environmentComposition = 'three-point-baseline+cross-track-frames+perimeter-shear-anchors'",
  "environmentMaterials = 'graphite-structure+reference-shell+violet-alignment+cyan-readout'",
  "environmentZoneIdentity = 'near-baseline:reference-pylon+mass-carriage|cross-track:reference-frame+timing-bus|deep-reference:baseline-pylon+shear-anchor'",
  "readabilityLanguage = 'baseline-silhouette+violet-cyan+luminance'",
  "environmentReferenceNodeIds = 'reference-node-a,reference-node-b,reference-node-c'",
  "environmentShearTimeline = '8.0s:first-shear>19.0s:deep-reference-reversal'",
  "environmentHazardLanguage = 'shared-hazards+reference-shear+gravity-split+physical-baseline-alignment'",
  "locationArtIdentity = 'baseline-pylons|metrology-composite|reference-violet|inertial-reference'",
  "interactableBiome = 'parallax-array'",
  "bossPresentation = baselineKeeper ? 'sera-nox' : 'array-command'",
  "bossSilhouette = 'triple-reference-crown+baseline-forks+shear-core'",
  "bossCue = 'baseline-fork+parallax-sweep+shear-collapse'",
  "babylonParallaxArrayParity = 'baseline-pylon-architecture+metrology-reference+props+interactables+hazards+reference-shear+physical-alignment+navigation+boss-cues+shared-world-cues'",
]) assert.ok(presentation.includes(marker), 'missing Parallax Babylon parity marker: ' + marker);

assert.ok(presentation.includes("object.id.startsWith('reference-node-')"));
assert.ok(presentation.includes("hazard.active && hazard.kind === 'vectorWash'"));
assert.ok(presentation.includes("['baselineFork', 'parallaxSweep', 'shearCollapse'].includes(activeBoss.bossPattern)"));
assert.ok(babylon.includes("import { BabylonParallaxArrayPresentation } from './babylonParallaxArrayPresentation';"));
assert.ok(babylon.includes("const parallaxArrayScenario = mission.location === 'parallax-array';"));
assert.ok(babylon.includes("this.parallaxArrayPresentation.sync(state, budget, mission.conditions.includes('low-visibility'));"));
assert.ok(babylon.includes('momentum-exchange,cryo-reserve,parallax-array'));
assert.ok(babylon.includes('this.worldPresentation.sync(state, mission, budget.detailScale);'));
assert.ok(smoke.includes('async function p27C10BabylonParallaxArrayAudit()'));
assert.ok(smoke.includes('BROWSER_P27C10_BABYLON_PARALLAX_ARRAY_PASS'));
assert.ok(smoke.includes("else if (targetLocation === 'parallax-array') await p27C10BabylonParallaxArrayAudit();"));
assert.ok(smoke.includes("if (targetLocation === 'parallax-array') {"));
assert.ok(smoke.includes("parallaxDebt.step = 2"));
assert.ok(smoke.includes("state.profile.level = Math.max(15, state.profile.level || 1)"));
assert.ok(smoke.includes("BROWSER_PARALLAX_ARRAY_SEED_PASS parallaxDebt=active step=2 level>=15 stage=predeploy"));
assert.ok(smoke.includes("BROWSER_PARALLAX_ARRAY_SEED_RESTORE_PASS stage=babylon-exit"));
assert.ok(smoke.includes("state.hazardMode === 'gravity-split' && gravitySheared"));
assert.ok(workflow.includes('BROWSER_E2E_GRAPHICS_PATH=babylon BROWSER_E2E_LOCATION=parallax-array'));
assert.ok(workflow.includes('p27c10-parallax-array.png'));
assert.ok(pkg.scripts['test:babylon-parallax-array']);
assert.ok(pkg.scripts.build.includes('npm run test:babylon-parallax-array'));

// Inspect real Babylon geometry and material assignments. The browser proof
// separately covers texture decoding and the appearance of the lit scene.
const engine = new NullEngine();
const scene = new Scene(engine);
// NullEngine has no browser network stack. Hold the cube map pending until
// the first sync to exercise the loading gate independently of PBR bindings.
const cube = new InternalTexture(engine, InternalTextureSource.Cube);
engine.createCubeTexture = url => {
  assert.equal(url, '/assets/environments/refinery-prefiltered.env');
  return cube;
};
const canvas = { dataset: {} } as HTMLCanvasElement;
const array = new BabylonParallaxArrayPresentation(scene, canvas, true);
const state = createSimulation();
const campaign = createDefaultCampaign();
Object.assign(campaign.story.parallaxDebt, { status: 'active', step: 2 });
const contract = getParallaxDebtContract(campaign, 15);
assert.ok(contract && contract.location === 'parallax-array');
applyEncounterLayout(state, contract);
const high = new AdaptiveRenderBudget(true).sample(1000 / 60, 1, 'flagship');
const low = new AdaptiveRenderBudget(true).sample(1000 / 60, 0.5, 'performance');
const visible = (prefix: string) => scene.meshes.filter(mesh => mesh.name.startsWith(prefix) && mesh.isEnabled());
array.sync(state, high, false);
assert.equal(canvas.dataset.babylonEnvironmentState, 'loading');
assert.equal(canvas.dataset.environmentIbl, 'shared-prefiltered:loading');
cube.isReady = true;
array.sync(state, high, false);
assert.equal(canvas.dataset.babylonEnvironmentState, 'ready');
assert.equal(canvas.dataset.environmentIbl, 'shared-prefiltered:ready');
assert.ok(scene.environmentTexture);
assert.equal(canvas.dataset.babylonRouteMarkingProfile, 'parallax-recessed-baseline-inlay');
const bound = visible('').filter(mesh => mesh.material?.name.startsWith('premium-pbr:'));
assert.ok(bound.length >= 75, 'flagship premium binding budget');
assert.equal(Number(canvas.dataset.parallaxPremiumBindings), bound.length);
const fixture = scene.getMaterialByName('premium-pbr:emissive-fixture');
assert.ok(fixture instanceof PBRMaterial && fixture.emissiveTexture);
const emissive = fixture.emissiveTexture;
fixture.emissiveTexture = null;
array.sync(state, high, false);
assert.equal(canvas.dataset.babylonEnvironmentState, 'loading', 'missing fixture map must block readiness');
fixture.emissiveTexture = emissive;
array.sync(state, high, false);
assert.equal(canvas.dataset.babylonEnvironmentState, 'ready');
assert.equal(canvas.dataset.environmentReferenceNodes, 'armed:0/3');
assert.equal(visible('p27-c10-shear-disc-').length, 0);
for (const route of navigation.routes) {
  const segments = visible('p27-c10-route-' + route.id + '-');
  assert.equal(segments.length, route.points.length - 1);
  for (const segment of segments) {
    const width = segment.getBoundingInfo().boundingBox.extendSize.z * 2 * segment.scaling.z;
    assert.ok(Math.abs(width - babylonRouteMarkingWidth(route.kind)) < 1e-5, segment.name);
    assert.ok(width <= 0.161, 'oversized inlay ' + segment.name);
  }
}
for (const [prefix, count, surface] of [
  ['p27-c10-parallax-floor-mesh', 1, 'deck-plate'],
  ['p28-g9-pylon-isolator-', 3, 'polymer-rubber'],
  ['p28-g9-pylon-turntable-', 3, 'bare-metal'],
  ['p28-g9-pylon-index-', 3, 'emissive-fixture'],
  ['p28-g9-frame-optic-', 3, 'bare-metal'],
  ['p28-g9-carriage-encoder-', 3, 'painted-metal'],
] as const) {
  const meshes = visible(prefix);
  assert.equal(meshes.length, count, prefix);
  for (const mesh of meshes) {
    assert.equal(mesh.isPickable, false);
    const material = mesh.material;
    assert.ok(material instanceof PBRMaterial);
    assert.equal(material.name, 'premium-pbr:' + surface);
    assert.ok(material.albedoTexture && material.bumpTexture && material.metallicTexture);
    if (surface === 'emissive-fixture') assert.ok(material.emissiveTexture);
  }
}
const initialMeshCount = scene.meshes.length;
assert.equal(visible('p28-g9-vernier-tick-').length, 15);
state.objects.find(object => object.id === 'reference-node-a')!.exposed = true;
Object.assign(state.hazards[0], { active: true, kind: 'vectorWash', x: 980, y: 420, radius: 120 });
array.sync(state, low, true);
assert.equal(canvas.dataset.environmentReferenceNodes, 'partial:1/3');
assert.equal(canvas.dataset.environmentHazardMode, 'reference-shear');
assert.equal(visible('p27-c10-shear-disc-').length, 1);
assert.equal(visible('p27-c10-pylon-core-').length, 3);
assert.ok(scene.getMeshByName('p27-c10-pylon-core-0')!.scaling.x > scene.getMeshByName('p27-c10-pylon-core-1')!.scaling.x);
assert.equal(visible('p28-g9-vernier-tick-').length, 0);
assert.equal(visible('p28-g9-frame-optic-').length, 2);
array.release('test-exit');
assert.equal(scene.environmentTexture, null);
assert.equal(visible('p28-g9-').length, 0);
array.sync(state, high, false);
assert.equal(visible('p28-g9-vernier-tick-').length, 15);
assert.ok(scene.environmentTexture, 're-entry must restore environment lighting');
assert.equal(scene.meshes.length, initialMeshCount, 're-entry must reuse hardware');
array.dispose();
assert.equal(scene.meshes.length, 0);
assert.ok(!scene.materials.some(material => material.name.startsWith('premium-pbr:')));
scene.dispose();
engine.dispose();

console.log('BABYLON_PARALLAX_ARRAY_PASS identity=baseline-pylons|metrology-composite|reference-violet|inertial-reference routes='
  + navigation.routes.length + ' landmarks=' + navigation.landmarks.map(item => item.label).join('|') + ' shear=8s>19s references=3');
