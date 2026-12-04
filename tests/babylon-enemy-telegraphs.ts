import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import {
  BabylonEnemyTelegraphs,
  babylonEnemyTelegraphEffectsMode,
  babylonEnemyTelegraphProfile,
} from '../src/game/babylonEnemyTelegraphs';
import {
  createSimulation,
  neutralCombatBuild,
  type Enemy,
  type SimState,
} from '../src/game/sim';

function isolatedEnemyState(overrides: Partial<Enemy>) {
  const state = createSimulation(structuredClone(neutralCombatBuild));
  const enemy = state.enemies.find(candidate => candidate.role !== 'boss') ?? state.enemies[0];
  assert.ok(enemy, 'P27-B8 needs a representative enemy from the simulation fixture.');
  Object.assign(enemy, {
    active: true,
    dead: false,
    role: 'assault',
    variant: 'standard',
    combatClass: 'standard',
    x: state.player.x + 180,
    y: state.player.y,
    vx: 0,
    vy: 0,
    telegraph: 0.45,
    telegraphAim: { x: 1, y: 0 },
    bossPhase: 1,
    bossPattern: 'none',
    patternIndex: 0,
    anchored: false,
    ...overrides,
  });
  enemy.statuses.armorBreach = 0;
  enemy.statuses.disrupted = 0;
  enemy.statuses.marked = 0;
  enemy.statuses.stagger = 0;
  enemy.statuses.conductive = 0;
  enemy.statuses.vacuum = 0;
  state.enemies = [enemy];
  return { state, enemy };
}

function rendererOwnedSnapshot(state: SimState) {
  return structuredClone({
    time: state.time,
    player: state.player,
    enemies: state.enemies,
    projectiles: state.projectiles,
    hazards: state.hazards,
    effects: state.effects,
    impactEvent: state.impactEvent,
    telemetry: state.telemetry,
  });
}

function syncReadOnly(telegraphs: BabylonEnemyTelegraphs, state: SimState, detailScale: number) {
  const before = rendererOwnedSnapshot(state);
  telegraphs.sync(state, detailScale);
  assert.deepEqual(rendererOwnedSnapshot(state), before, 'Babylon enemy telegraph presentation must remain read-only.');
}

{
  const { enemy } = isolatedEnemyState({ role: 'assault', variant: 'standard' });
  const profile = babylonEnemyTelegraphProfile(enemy);
  assert.equal(profile.mode, 'rifle-line');
  assert.equal(profile.range, 330, 'Assault warnings must use the same 330-unit attack range as simulation.');
}

{
  const { enemy } = isolatedEnemyState({ role: 'elite', variant: 'standard' });
  const profile = babylonEnemyTelegraphProfile(enemy);
  assert.equal(profile.mode, 'elite-bracket');
  assert.equal(profile.range, 690, 'Elite warnings must preserve the same 690-unit attack range as simulation.');
}

{
  const { enemy } = isolatedEnemyState({ role: 'suppressor', variant: 'marksman' });
  const profile = babylonEnemyTelegraphProfile(enemy);
  assert.equal(profile.mode, 'marksman-lance');
  assert.equal(profile.range, 930, 'Marksman warnings must preserve the same 930-unit attack range as simulation.');
}

{
  const { enemy } = isolatedEnemyState({ role: 'assault', variant: 'meleeExosuit' });
  const profile = babylonEnemyTelegraphProfile(enemy);
  assert.equal(profile.mode, 'melee-wedge');
  assert.equal(profile.range, 155, 'Melee exosuit warnings must preserve the same 155-unit attack range as simulation.');
}

assert.equal(babylonEnemyTelegraphEffectsMode(1, false), 'full');
assert.equal(babylonEnemyTelegraphEffectsMode(0.55, false), 'reduced');
assert.equal(
  babylonEnemyTelegraphEffectsMode(1, true),
  'full',
  'Phone/coarse input alone must not lower telegraph presentation quality.',
);

{
  const { state, enemy } = isolatedEnemyState({
    role: 'assault',
    variant: 'standard',
    telegraph: 0.45,
    telegraphAim: { x: 1, y: 0 },
  });
  const before = rendererOwnedSnapshot(state);
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const canvas = { dataset: { babylonScenario: 'ice-mine' } } as HTMLCanvasElement;
  const telegraphs = new BabylonEnemyTelegraphs(scene, canvas, false);
  try {
    syncReadOnly(telegraphs, state, 1);
    const lane = scene.getMeshByName('p27-b8-telegraph-lane-' + enemy.id);
    assert.ok(lane?.isEnabled(), 'Normal enemy warning must render a live Babylon floor lane.');
    const ring = scene.getMeshByName('p27-b8-source-ring-' + enemy.id);
    assert.ok((lane?.material?.alpha ?? 1) <= 0.40, 'Warning floor fill must not obscure the Ice Mine operator and machinery.');
    assert.ok(ring?.isEnabled(), 'Ice Mine must show the source ring during an actual warning.');
    assert.ok(ring && (ring.material?.alpha ?? 0) >= 0.84, 'Ice Mine source warnings must retain strong combat readability.');
    assert.ok(ring.scaling.x >= 1.49 && ring.position.y === 0.09, 'Ice Mine source ring must extend beyond the enemy feet and rise above the floor.');
    assert.notEqual(lane?.material, ring.material, 'Floor-fill transparency must not weaken the warning markers.');
    assert.ok((lane?.material?.alpha ?? 0) >= 0.105 - 1e-6 && (lane?.material?.alpha ?? 1) <= 0.135 + 1e-6, 'Ice Mine lane must remain distinct but translucent during a real warning.');
    const ticks = Array.from({ length: 4 }, (_, i) => scene.getMeshByName('p28-g6-attack-warning-tick-' + enemy.id + '-' + i));
    assert.ok(ticks.every(tick => tick?.isEnabled() && tick.position.y === 0.11), 'Four raised warning teeth must distinguish Ice Mine attack sources from passive circles.');
    const glyph = [0, 1].map(i => scene.getMeshByName('p28-g5-g6-live-windup-chevron-' + enemy.id + '-' + i));
    assert.ok(glyph.every(part => part?.isEnabled() && part.position.y === 2.82 && part.material === ring.material));
    assert.ok(glyph.every(part => part && !part.isPickable));
    canvas.dataset.babylonScenario = 'lattice-annex';
    syncReadOnly(telegraphs, state, 0.54);
    assert.ok(glyph.every(part => part?.isEnabled()));
    assert.ok((ring.material?.alpha ?? 0) >= 0.84);
    // Real camera projection distinguishes a visible active warning from
    // a valid simulation attack outside the current gameplay frame.
    const target = new Vector3(enemy.x * 0.02, 2.82, enemy.y * 0.02);
    const camera = new FreeCamera('warning-proof-camera', target.add(new Vector3(0, 12, -12)), scene);
    camera.setTarget(target);
    scene.activeCamera = camera;
    scene.setTransformMatrix(camera.getViewMatrix(true), camera.getProjectionMatrix(true));
    syncReadOnly(telegraphs, state, 1);
    const sample = JSON.parse(canvas.dataset.babylonVisibleWarningSample || 'null');
    assert.equal(sample?.id, String(enemy.id), 'An active onscreen warning must identify its true source.');
    const away = new Vector3(100, 0, 0);
    camera.position.addInPlace(away);
    camera.setTarget(target.add(away));
    scene.setTransformMatrix(camera.getViewMatrix(true), camera.getProjectionMatrix(true));
    syncReadOnly(telegraphs, state, 1);
    assert.equal(canvas.dataset.babylonVisibleWarningSample, '', 'Offscreen warning must not attest an onscreen capture.');
    assert.equal(canvas.dataset.babylonEnemyTelegraphActive, '1', 'Projection must not change the real active attack.');
    canvas.dataset.babylonScenario = 'asteroid-refinery';
    syncReadOnly(telegraphs, state, 1);
    assert.ok(glyph.every(part => part && !part.isEnabled()), 'Ice/Annex elevated warning must not leak into the refinery.');
    assert.equal(ring.position.y, 0, 'Source-ring elevation must reset outside Ice Mine.');
    assert.equal(ring.scaling.x, 1.15, 'Source-ring size must reset outside Ice Mine.');
    assert.ok(ticks.every(tick => tick && !tick.isEnabled() && tick.position.y === 0.022), 'Ice Mine warning teeth must not leak into the refinery.');
    assert.equal(lane?.material?.alpha, ring?.material?.alpha,
      'Non-Ice gameplay must retain the original full-opacity attack warning.');
    assert(Math.abs((lane?.scaling.x ?? 0) - 6.6) < 0.001, 'Normal attack lane must scale to 330 simulation units at the shared world scale.');
    assert.equal(canvas.dataset.babylonEnemyTelegraphActive, '1');
    assert.equal(canvas.dataset.babylonEnemyTelegraphModes, 'rifle-line');
    assert.match(canvas.dataset.babylonEnemyTelegraphLast ?? '', /range:330/);
    assert.deepEqual(rendererOwnedSnapshot(state), before, 'Babylon normal telegraph rendering must not mutate simulation state.');
    canvas.dataset.babylonScenario = 'ice-mine';
    enemy.telegraph = 0;
    syncReadOnly(telegraphs, state, 1);
    assert.equal(ring.isEnabled(), false, 'An idle enemy must not display a false danger ring.');
    assert.ok(glyph.every(part => part && !part.isEnabled()), 'Idle actors must not show the raised warning.');
    assert.ok(ticks.every(tick => tick && !tick.isEnabled()), 'Idle enemies must not display false warning teeth.');
    assert.equal(canvas.dataset.babylonEnemyTelegraphActive, '0');
  } finally {
    telegraphs.dispose();
    scene.dispose();
    engine.dispose();
  }
}

{
  const { state, enemy } = isolatedEnemyState({
    role: 'elite',
    variant: 'standard',
    telegraph: 0.64,
    telegraphAim: { x: 0.8, y: 0.6 },
  });
  const before = rendererOwnedSnapshot(state);
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const canvas = { dataset: {} } as HTMLCanvasElement;
  const telegraphs = new BabylonEnemyTelegraphs(scene, canvas, true);
  try {
    syncReadOnly(telegraphs, state, 1);
    assert.equal(canvas.dataset.babylonEnemyTelegraphEffectsMode, 'full');
    assert.equal(canvas.dataset.babylonEnemyTelegraphModes, 'elite-bracket');
    assert.equal(scene.getMeshByName('p27-b8-telegraph-side-a-' + enemy.id)?.isEnabled(), true);
    assert.equal(scene.getMeshByName('p27-b8-telegraph-side-b-' + enemy.id)?.isEnabled(), true);
    assert.equal(scene.getMeshByName('p27-b8-target-ring-' + enemy.id)?.isEnabled(), true);
    assert.deepEqual(rendererOwnedSnapshot(state), before, 'Phone-mode elite tell rendering must remain read-only.');
  } finally {
    telegraphs.dispose();
    scene.dispose();
    engine.dispose();
  }
}

{
  const { state, enemy: boss } = isolatedEnemyState({
    role: 'boss',
    variant: 'standard',
    combatClass: 'elite',
    telegraph: 0.95,
    telegraphAim: { x: 1, y: 0 },
    bossPattern: 'coilFan',
    bossPhase: 1,
    patternIndex: 1,
  });
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const canvas = { dataset: {} } as HTMLCanvasElement;
  const telegraphs = new BabylonEnemyTelegraphs(scene, canvas, true);
  try {
    syncReadOnly(telegraphs, state, 1);
    assert.equal(canvas.dataset.babylonEnemyTelegraphEffectsMode, 'full');
    assert.equal(canvas.dataset.babylonBossPatternCue, 'coilFan:boss-fan');
    assert.equal(scene.getMeshByName('p27-b8-telegraph-lane-' + boss.id)?.isEnabled(), true);
    assert.equal(scene.getMeshByName('p27-b8-telegraph-side-a-' + boss.id)?.isEnabled(), true);
    assert.equal(scene.getMeshByName('p27-b8-telegraph-side-b-' + boss.id)?.isEnabled(), true);

    boss.bossPattern = 'massPulse';
    boss.telegraph = 0.82;
    syncReadOnly(telegraphs, state, 1);
    assert.equal(canvas.dataset.babylonBossPatternCue, 'massPulse:boss-pulse');
    assert.equal(scene.getMeshByName('p27-b8-telegraph-pulse-' + boss.id)?.isEnabled(), true);
    assert.match(canvas.dataset.babylonEnemyTelegraphLast ?? '', /range:330/);

    state.player.vx = 80;
    state.player.vy = -40;
    boss.bossPattern = 'craneLock';
    boss.telegraph = 1.05;
    syncReadOnly(telegraphs, state, 1);
    const expectedX = state.player.x + state.player.vx * 0.45;
    const expectedY = state.player.y + state.player.vy * 0.45;
    assert.equal(canvas.dataset.babylonBossPatternCue, 'craneLock:boss-ground-lock');
    assert.equal(canvas.dataset.babylonBossGroundLock, expectedX.toFixed(1) + ',' + expectedY.toFixed(1));
    assert.equal(scene.getMeshByName('p27-b8-target-ring-' + boss.id)?.isEnabled(), true);
    assert.equal(scene.getMeshByName('p27-b8-target-cross-a-' + boss.id)?.isEnabled(), true);

    boss.telegraph = 0;
    boss.bossPattern = 'none';
    state.time = 20;
    syncReadOnly(telegraphs, state, 1);
    boss.bossPhase = 2;
    syncReadOnly(telegraphs, state, 1);
    state.time = 20.55;
    syncReadOnly(telegraphs, state, 1);
    assert.equal(canvas.dataset.babylonBossPhaseCue, 'phase:2|transition:active');
    assert(Number(canvas.dataset.babylonBossPhaseTransition) > 0.95, 'Boss phase transition must use the shared 1.1-second lifecycle envelope.');
    assert.equal(scene.getMeshByName('p27-b8-phase-inner-' + boss.id)?.isEnabled(), true, 'Phase two must keep a persistent inner phase ring.');
    assert.equal(scene.getMeshByName('p27-b8-phase-spoke-' + boss.id + '-0')?.isEnabled(), true, 'Shared phase-transition timing must drive the distinct transition spokes.');

    state.time = 21.2;
    syncReadOnly(telegraphs, state, 1);
    assert.equal(canvas.dataset.babylonBossPhaseCue, 'phase:2|transition:idle');
    assert.equal(scene.getMeshByName('p27-b8-phase-spoke-' + boss.id + '-0')?.isEnabled(), false, 'Transition-only spokes must turn off after the shared lifecycle window.');
    assert.equal(scene.getMeshByName('p27-b8-phase-inner-' + boss.id)?.isEnabled(), true, 'Persistent phase-two identity must remain after the transition burst.');
    assert.equal(canvas.dataset.babylonEnemyTelegraphSimulationOwnership, 'read-only-presentation');
  } finally {
    telegraphs.dispose();
    scene.dispose();
    engine.dispose();
  }
}

const rendererSource = readFileSync('src/game/babylonCombatRenderer.ts', 'utf8');
assert.match(rendererSource, /from '.\/babylonEnemyTelegraphs'/, 'Babylon combat renderer must own the dedicated B8 telegraph layer.');
assert.match(rendererSource, /new BabylonEnemyTelegraphs\(scene, canvas, qualityCoarse\)/, 'Babylon combat renderer must construct B8 with the shared scene and quality mode.');
assert.match(rendererSource, /this\.enemyTelegraphs\.sync\(state, quality\)/, 'Babylon combat renderer must synchronize B8 every refinery frame.');
assert.match(rendererSource, /this\.enemyTelegraphs\.release\('scenario-exit'\)/, 'Babylon scenario exit must release telegraph presentation.');
assert.match(rendererSource, /this\.enemyTelegraphs\.dispose\(\)/, 'Babylon renderer teardown must dispose B8 resources.');

console.log('P27_B8_BABYLON_ENEMY_TELEGRAPHS_PASS normal=range-line elite=range-bracket boss=fan+pulse+ground-lock phase=shared-1.1s phone=critical-cues-retained simulation=unchanged');
