import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { resolveEnemyLifecyclePresentation } from './enemyLifecyclePresentation';
import type { Enemy, SimState } from './sim';

const WORLD_SCALE = 0.02;
const FLOOR_Y = 0.045;
const TELEGRAPH_COLOR = 0xf2b174;
const ELITE_TELEGRAPH_COLOR = 0xff8a82;
const BOSS_TELEGRAPH_COLOR = 0xffa070;
const BOSS_PHASE_ONE_COLOR = 0x8ee8ff;
const BOSS_PHASE_TWO_COLOR = 0xff8e68;

export type BabylonEnemyTelegraphMode =
  | 'rifle-line'
  | 'marksman-lance'
  | 'melee-wedge'
  | 'elite-bracket'
  | 'boss-fan'
  | 'boss-pulse'
  | 'boss-ground-lock'
  | 'boss-direction';

export type BabylonEnemyTelegraphProfile = {
  mode: BabylonEnemyTelegraphMode;
  range: number;
  width: number;
  targetRadius: number;
  color: number;
};

type TelegraphVisual = {
  root: TransformNode;
  targetRoot: TransformNode;
  phaseRoot: TransformNode;
  sourceRing: Mesh;
  lane: Mesh;
  sideA: Mesh;
  sideB: Mesh;
  pulseRing: Mesh;
  targetRing: Mesh;
  targetCrossA: Mesh;
  targetCrossB: Mesh;
  phaseOuter: Mesh;
  phaseInner: Mesh;
  phaseSpokes: Mesh[];
  annexAttackTicks: Mesh[];
  windupGlyph?: Mesh[];
  attackMaterial: StandardMaterial;
  laneMaterial: StandardMaterial;
  phaseMaterial: StandardMaterial;
};

type BossPhaseTracking = {
  lastPhase: Enemy['bossPhase'];
  phaseEventAt: number;
};

function scaled(value: number) {
  return value * WORLD_SCALE;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function colorFromHex(hex: number) {
  return Color3.FromInts((hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff);
}

function normalizedDirection(x: number, y: number) {
  const length = Math.hypot(x, y);
  return length > 0.001 ? { x: x / length, y: y / length } : { x: 1, y: 0 };
}

export function babylonEnemyTelegraphEffectsMode(detailScale: number, _coarse: boolean) {
  const effectiveDetail = detailScale;
  return effectiveDetail < 0.58 ? 'reduced' as const : 'full' as const;
}

export function babylonEnemyTelegraphProfile(
  enemy: Pick<Enemy, 'role' | 'variant' | 'bossPattern'>,
): BabylonEnemyTelegraphProfile {
  if (enemy.role === 'boss') {
    if (enemy.bossPattern === 'massPulse') {
      return {
        mode: 'boss-pulse',
        range: 330,
        width: 0,
        targetRadius: 330,
        color: BOSS_TELEGRAPH_COLOR,
      };
    }
    if (enemy.bossPattern === 'craneLock') {
      return {
        mode: 'boss-ground-lock',
        range: 0,
        width: 18,
        targetRadius: 112,
        color: BOSS_TELEGRAPH_COLOR,
      };
    }
    if (enemy.bossPattern === 'coilFan') {
      return {
        mode: 'boss-fan',
        range: 700,
        width: 20,
        targetRadius: 0,
        color: BOSS_TELEGRAPH_COLOR,
      };
    }
    return {
      mode: 'boss-direction',
      range: 700,
      width: 26,
      targetRadius: 0,
      color: BOSS_TELEGRAPH_COLOR,
    };
  }

  if (enemy.variant === 'marksman' || enemy.variant === 'baselineMarksman') {
    return {
      mode: 'marksman-lance',
      range: 930,
      width: 12,
      targetRadius: 34,
      color: TELEGRAPH_COLOR,
    };
  }
  if (enemy.variant === 'meleeExosuit') {
    return {
      mode: 'melee-wedge',
      range: 155,
      width: 54,
      targetRadius: 48,
      color: TELEGRAPH_COLOR,
    };
  }
  if (enemy.role === 'elite') {
    return {
      mode: 'elite-bracket',
      range: 690,
      width: 24,
      targetRadius: 38,
      color: ELITE_TELEGRAPH_COLOR,
    };
  }
  return {
    mode: 'rifle-line',
    range: enemy.role === 'assault' ? 330 : 690,
    width: enemy.role === 'suppressor' ? 22 : 18,
    targetRadius: 28,
    color: TELEGRAPH_COLOR,
  };
}

export class BabylonEnemyTelegraphs {
  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly coarse: boolean;
  private readonly visuals = new Map<number, TelegraphVisual>();
  private readonly bossPhaseTracking = new Map<number, BossPhaseTracking>();
  private disposed = false;

  constructor(scene: Scene, canvas: HTMLCanvasElement, coarse: boolean) {
    this.scene = scene;
    this.canvas = canvas;
    this.coarse = coarse;
    this.canvas.dataset.babylonEnemyTelegraphs = 'ready';
    this.canvas.dataset.babylonEnemyTelegraphActive = '0';
    this.canvas.dataset.babylonEnemyTelegraphModes = '';
    this.canvas.dataset.babylonEnemyTelegraphReadability = 'shape-coded+aim+range+phone-safe';
    this.canvas.dataset.babylonBossPatternCue = 'idle';
    this.canvas.dataset.babylonBossPhaseCue = 'idle';
  }

  sync(state: SimState, detailScale: number) {
    if (this.disposed) return;
    const effectsMode = babylonEnemyTelegraphEffectsMode(detailScale, this.coarse);
    const seen = new Set<number>();
    const activeModes = new Set<BabylonEnemyTelegraphMode>();
    const activeRoles = new Set<Enemy['role']>();
    let activeTelegraphs = 0;
    let visibleWarning: { active: number; id: string; last: string; remaining: number } | null = null;
    let bossPatternCue = 'idle';
    let bossPhaseCue = 'idle';
    let transitionStrength = 0;

    for (const enemy of state.enemies) {
      seen.add(enemy.id);
      const needsVisual = enemy.role === 'boss' || (enemy.active && !enemy.dead && enemy.telegraph > 0) || this.visuals.has(enemy.id);
      if (!needsVisual) continue;
      const visual = this.visuals.get(enemy.id) ?? this.createVisual(enemy.id);
      this.resetAttackVisual(visual);

      if (!enemy.active || enemy.dead) {
        visual.phaseRoot.setEnabled(false);
        continue;
      }

      if (enemy.role === 'boss') {
        const phaseTransition = this.syncBossPhaseVisual(visual, enemy, state);
        transitionStrength = Math.max(transitionStrength, phaseTransition);
        bossPhaseCue = `phase:${enemy.bossPhase}|transition:${phaseTransition > 0 ? 'active' : 'idle'}`;
      } else {
        visual.phaseRoot.setEnabled(false);
      }

      if (enemy.telegraph <= 0) continue;
      const profile = babylonEnemyTelegraphProfile(enemy);
      this.syncAttackVisual(visual, enemy, state, profile);
      activeTelegraphs += 1;
      // Use the actual enabled warning mesh and camera projection, not the
      // last enemy in the simulation pool, to select a capture candidate.
      if (visual.windupGlyph?.[0]?.isEnabled() && this.scene.activeCamera) {
        const glyph = visual.windupGlyph[0];
        const engine = this.scene.getEngine();
        const viewport = this.scene.activeCamera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
        glyph.computeWorldMatrix(true);
        const screen = Vector3.Project(glyph.getAbsolutePosition(), Matrix.Identity(),
          this.scene.getTransformMatrix(), viewport);
        const x = (screen.x - viewport.x) / viewport.width;
        const y = (screen.y - viewport.y) / viewport.height;
        if (screen.z >= 0 && screen.z <= 1 && x >= 0.12 && x <= 0.88 && y >= 0.14 && y <= 0.82
            && (!visibleWarning || enemy.telegraph > visibleWarning.remaining)) {
          visibleWarning = { active: 1, id: String(enemy.id),
            last: this.canvas.dataset.babylonEnemyTelegraphLast ?? '', remaining: enemy.telegraph };
        }
      }
      activeModes.add(profile.mode);
      activeRoles.add(enemy.role);
      if (enemy.role === 'boss') bossPatternCue = `${enemy.bossPattern}:${profile.mode}`;
    }

    for (const [id, visual] of this.visuals) {
      if (seen.has(id)) continue;
      this.disposeVisual(visual);
      this.visuals.delete(id);
      this.bossPhaseTracking.delete(id);
    }

    this.canvas.dataset.babylonEnemyTelegraphActive = String(activeTelegraphs);
    this.canvas.dataset.babylonVisibleWarningSample = visibleWarning ? JSON.stringify(visibleWarning) : '';
    this.canvas.dataset.babylonEnemyTelegraphModes = [...activeModes].sort().join(',');
    this.canvas.dataset.babylonEnemyTelegraphRoles = [...activeRoles].sort().join(',');
    this.canvas.dataset.babylonEnemyTelegraphEffectsMode = effectsMode;
    this.canvas.dataset.babylonBossPatternCue = bossPatternCue;
    this.canvas.dataset.babylonBossPhaseCue = bossPhaseCue;
    this.canvas.dataset.babylonBossPhaseTransition = transitionStrength.toFixed(2);
    this.canvas.dataset.babylonEnemyTelegraphs = 'attack+aim+range+boss-pattern+phase';
    this.canvas.dataset.babylonEnemyTelegraphSimulationOwnership = 'read-only-presentation';
  }

  release(reason: string) {
    if (this.disposed) return;
    for (const visual of this.visuals.values()) {
      visual.root.setEnabled(false);
      visual.targetRoot.setEnabled(false);
      visual.phaseRoot.setEnabled(false);
    }
    this.bossPhaseTracking.clear();
    this.canvas.dataset.babylonEnemyTelegraphActive = '0';
    this.canvas.dataset.babylonEnemyTelegraphModes = '';
    this.canvas.dataset.babylonEnemyTelegraphRoles = '';
    this.canvas.dataset.babylonBossPatternCue = 'idle';
    this.canvas.dataset.babylonBossPhaseCue = 'idle';
    this.canvas.dataset.babylonBossPhaseTransition = '0.00';
    this.canvas.dataset.babylonVisibleWarningSample = '';
    this.canvas.dataset.babylonEnemyTelegraphRelease = reason;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const visual of this.visuals.values()) this.disposeVisual(visual);
    this.visuals.clear();
    this.bossPhaseTracking.clear();
    this.canvas.dataset.babylonVisibleWarningSample = '';
    this.canvas.dataset.babylonEnemyTelegraphs = 'disposed';
  }

  private createMaterial(name: string, color: number) {
    const material = new StandardMaterial(name, this.scene);
    const signal = colorFromHex(color);
    material.diffuseColor = signal.scale(0.18);
    material.emissiveColor = signal;
    material.specularColor = Color3.Black();
    material.alpha = 0.72;
    material.disableLighting = true;
    return material;
  }

  private createVisual(id: number): TelegraphVisual {
    const attackMaterial = this.createMaterial(`p27-b8-attack-material-${id}`, TELEGRAPH_COLOR);
    // Preserve the high-contrast perimeter/target warning, but keep the long
    // solid floor fill see-through over operators, loot, and machinery.
    const laneMaterial = this.createMaterial(`p28-g5-floor-lane-material-${id}`, TELEGRAPH_COLOR);
    laneMaterial.alpha = 0.34;
    const phaseMaterial = this.createMaterial(`p27-b8-phase-material-${id}`, BOSS_PHASE_ONE_COLOR);

    const root = new TransformNode(`p27-b8-telegraph-root-${id}`, this.scene);
    root.position.y = FLOOR_Y;

    const sourceRing = MeshBuilder.CreateTorus(`p27-b8-source-ring-${id}`, {
      diameter: 1,
      thickness: 0.06,
      tessellation: 28,
    }, this.scene);
    sourceRing.parent = root;
    sourceRing.material = attackMaterial;
    sourceRing.isPickable = false;

    const lane = MeshBuilder.CreateBox(`p27-b8-telegraph-lane-${id}`, {
      width: 1,
      height: 0.026,
      depth: 1,
    }, this.scene);
    lane.parent = root;
    lane.position.y = 0.01;
    lane.material = laneMaterial;
    lane.isPickable = false;

    const sideA = MeshBuilder.CreateBox(`p27-b8-telegraph-side-a-${id}`, {
      width: 1,
      height: 0.024,
      depth: 1,
    }, this.scene);
    sideA.parent = root;
    sideA.position.y = 0.012;
    sideA.material = attackMaterial;
    sideA.isPickable = false;

    const sideB = sideA.clone(`p27-b8-telegraph-side-b-${id}`);
    sideB.parent = root;
    sideB.material = attackMaterial;
    sideB.isPickable = false;

    const pulseRing = MeshBuilder.CreateTorus(`p27-b8-telegraph-pulse-${id}`, {
      diameter: 1,
      thickness: 0.075,
      tessellation: 40,
    }, this.scene);
    pulseRing.parent = root;
    pulseRing.position.y = 0.008;
    pulseRing.material = attackMaterial;
    pulseRing.isPickable = false;

    // Four isolated warning teeth on active Annex attack rings distinguish
    // enemy danger from the scene's passive metrology and objective circles.
    const annexAttackTicks: Mesh[] = [];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i + 0.5) * Math.PI / 2;
      const tick = MeshBuilder.CreateBox(`p28-g6-attack-warning-tick-${id}-${i}`,
        { width: 0.20, height: 0.035, depth: 0.09 }, this.scene);
      tick.parent = root;
      tick.position.set(Math.cos(angle) * 0.82, 0.022, Math.sin(angle) * 0.82);
      tick.rotation.y = -angle;
      tick.material = attackMaterial;
      tick.isPickable = false;
      tick.setEnabled(false);
      annexAttackTicks.push(tick);
    }

    const targetRoot = new TransformNode(`p27-b8-target-root-${id}`, this.scene);
    targetRoot.position.y = FLOOR_Y + 0.012;
    const targetRing = MeshBuilder.CreateTorus(`p27-b8-target-ring-${id}`, {
      diameter: 1,
      thickness: 0.065,
      tessellation: 32,
    }, this.scene);
    targetRing.parent = targetRoot;
    targetRing.material = attackMaterial;
    targetRing.isPickable = false;

    const targetCrossA = MeshBuilder.CreateBox(`p27-b8-target-cross-a-${id}`, {
      width: 1,
      height: 0.025,
      depth: 0.07,
    }, this.scene);
    targetCrossA.parent = targetRoot;
    targetCrossA.position.y = 0.01;
    targetCrossA.material = attackMaterial;
    targetCrossA.isPickable = false;

    const targetCrossB = targetCrossA.clone(`p27-b8-target-cross-b-${id}`);
    targetCrossB.parent = targetRoot;
    targetCrossB.rotation.y = Math.PI / 2;
    targetCrossB.material = attackMaterial;
    targetCrossB.isPickable = false;

    const phaseRoot = new TransformNode(`p27-b8-phase-root-${id}`, this.scene);
    phaseRoot.position.y = FLOOR_Y + 0.018;

    const phaseOuter = MeshBuilder.CreateTorus(`p27-b8-phase-outer-${id}`, {
      diameter: 3,
      thickness: 0.075,
      tessellation: 48,
    }, this.scene);
    phaseOuter.parent = phaseRoot;
    phaseOuter.material = phaseMaterial;
    phaseOuter.isPickable = false;

    const phaseInner = MeshBuilder.CreateTorus(`p27-b8-phase-inner-${id}`, {
      diameter: 1.72,
      thickness: 0.055,
      tessellation: 36,
    }, this.scene);
    phaseInner.parent = phaseRoot;
    phaseInner.position.y = 0.025;
    phaseInner.material = phaseMaterial;
    phaseInner.isPickable = false;

    const phaseSpokes: Mesh[] = [];
    for (let index = 0; index < 4; index += 1) {
      const angle = index * Math.PI / 2;
      const spoke = MeshBuilder.CreateBox(`p27-b8-phase-spoke-${id}-${index}`, {
        width: 0.78,
        height: 0.03,
        depth: 0.09,
      }, this.scene);
      spoke.parent = phaseRoot;
      spoke.position.set(Math.cos(angle) * 1.15, 0.035, Math.sin(angle) * 1.15);
      spoke.rotation.y = -angle;
      spoke.material = phaseMaterial;
      spoke.isPickable = false;
      phaseSpokes.push(spoke);
    }

    root.setEnabled(false);
    targetRoot.setEnabled(false);
    phaseRoot.setEnabled(false);

    const visual = {
      root,
      targetRoot,
      phaseRoot,
      sourceRing,
      lane,
      sideA,
      sideB,
      pulseRing,
      targetRing,
      targetCrossA,
      targetCrossB,
      phaseOuter,
      phaseInner,
      phaseSpokes,
      annexAttackTicks,
      attackMaterial,
      laneMaterial,
      phaseMaterial,
    };
    this.visuals.set(id, visual);
    return visual;
  }

  private resetAttackVisual(visual: TelegraphVisual) {
    visual.root.setEnabled(false);
    visual.targetRoot.setEnabled(false);
    visual.sourceRing.setEnabled(false);
    visual.lane.setEnabled(false);
    visual.sideA.setEnabled(false);
    visual.sideB.setEnabled(false);
    visual.pulseRing.setEnabled(false);
    for (const tick of visual.annexAttackTicks) tick.setEnabled(false);
    for (const part of visual.windupGlyph ?? []) part.setEnabled(false);
    visual.targetRing.setEnabled(false);
    visual.targetCrossA.setEnabled(false);
    visual.targetCrossB.setEnabled(false);
    visual.sideA.rotation.y = 0;
    visual.sideB.rotation.y = 0;
    visual.sideA.position.z = 0;
    visual.sideB.position.z = 0;
  }

  private syncAttackVisual(
    visual: TelegraphVisual,
    enemy: Enemy,
    state: SimState,
    profile: BabylonEnemyTelegraphProfile,
  ) {
    const signal = colorFromHex(profile.color);
    const momentumWarning = this.canvas.dataset.babylonScenario === 'momentum-exchange';
    // Lattice Annex retains the full warning endpoint, source ring and attack
    // ticks. Only the semi-transparent *fill* of its long rifle lanes is
    // reduced so the actual figures beneath the amber attack path remain
    // recognizable at phone gameplay zoom.
    const annexWarning = this.canvas.dataset.babylonScenario === 'lattice-annex';
    const cryoWarning = this.canvas.dataset.babylonScenario === 'cryo-reserve';
    const parallaxWarning = this.canvas.dataset.babylonScenario === 'parallax-array';
    const iceWarning = this.canvas.dataset.babylonScenario === 'ice-mine';
    const readableWindup = iceWarning || annexWarning;
    const warningSignal = readableWindup ? colorFromHex(0xffae43) : signal;
    visual.attackMaterial.diffuseColor = warningSignal.scale(0.18);
    visual.attackMaterial.emissiveColor = warningSignal;
    visual.attackMaterial.alpha = clamp01((momentumWarning ? 0.46 : parallaxWarning ? 0.36 : cryoWarning ? 0.60 : 0.66)
      + Math.sin(state.time * 10 + enemy.id * 0.73) * (momentumWarning || parallaxWarning ? 0.055 : 0.1));
    // Ice Mine needs a readable perimeter over the crosshatched deck and
    // partially occluding enemy feet. Keep its separately translucent lane.
    if (readableWindup) {
      visual.attackMaterial.alpha = clamp01(0.90 + Math.sin(state.time * 10 + enemy.id * 0.73) * 0.06);
    }
    visual.laneMaterial.diffuseColor = warningSignal.scale(0.18);
    visual.laneMaterial.emissiveColor = warningSignal.scale(cryoWarning || parallaxWarning ? 0.72 : 1);
    visual.laneMaterial.alpha = annexWarning
      ? clamp01(0.17 + Math.sin(state.time * 10 + enemy.id * 0.73) * 0.025)
      : momentumWarning
      ? clamp01(0.09 + Math.sin(state.time * 10 + enemy.id * 0.73) * 0.020)
      : cryoWarning || parallaxWarning
        ? clamp01((parallaxWarning ? 0.12 : 0.14) + Math.sin(state.time * 10 + enemy.id * 0.73) * 0.025)
        : iceWarning
        // Keep the real orange source/target rings, reach and attack timing,
        // but prevent translucent salmon floor fill from washing out Ice
        // Mine operators and machinery on Android action/device frames.
        ? clamp01(0.12 + Math.sin(state.time * 10 + enemy.id * 0.73) * 0.015)
        : visual.attackMaterial.alpha;
    // Keep bright, discrete origin/target rings and warning ticks, but not
    // continuous high-opacity salmon ribbons over moving actors and machinery.
    visual.sideA.material = annexWarning || momentumWarning || cryoWarning || parallaxWarning || iceWarning ? visual.laneMaterial : visual.attackMaterial;
    visual.sideB.material = annexWarning || momentumWarning || cryoWarning || parallaxWarning || iceWarning ? visual.laneMaterial : visual.attackMaterial;

    const originX = scaled(enemy.x);
    const originZ = scaled(enemy.y);
    visual.root.position.set(originX, FLOOR_Y, originZ);
    visual.root.setEnabled(true);
    visual.sourceRing.setEnabled(true);
    const sourceDiameter = (enemy.role === 'boss' ? 2.3 : enemy.role === 'elite' ? 1.55 : 1.15) * (iceWarning ? 1.30 : 1);
    visual.sourceRing.position.y = iceWarning ? 0.09 : 0;
    visual.sourceRing.scaling.set(sourceDiameter, sourceDiameter, sourceDiameter);
    for (const tick of visual.annexAttackTicks) {
      tick.setEnabled(annexWarning || momentumWarning || cryoWarning || parallaxWarning || iceWarning);
      tick.position.y = iceWarning ? 0.11 : 0.022;
      tick.scaling.setAll(annexWarning || momentumWarning || cryoWarning || parallaxWarning || iceWarning ? 1 + 0.18 * Math.sin(state.time * 10) : 1);
    }

    let direction = normalizedDirection(enemy.telegraphAim.x, enemy.telegraphAim.y);
    let laneRange = profile.range;
    let targetX = enemy.x + direction.x * profile.range;
    let targetY = enemy.y + direction.y * profile.range;

    if (profile.mode === 'boss-ground-lock') {
      targetX = state.player.x + state.player.vx * 0.45;
      targetY = state.player.y + state.player.vy * 0.45;
      direction = normalizedDirection(targetX - enemy.x, targetY - enemy.y);
      laneRange = Math.hypot(targetX - enemy.x, targetY - enemy.y);
      this.canvas.dataset.babylonBossGroundLock = `${targetX.toFixed(1)},${targetY.toFixed(1)}`;
    }

    // A small open chevron above the wind-up source remains identifiable
    // when the ground ring is partly behind an armored actor or prop.
    // No filled marker, overlay depth bypass, idle signal or extra hitbox.
    if (readableWindup) {
      if (!visual.windupGlyph) {
        visual.windupGlyph = [-1, 1].map((side, index) => {
          const part = MeshBuilder.CreateBox('p28-g5-g6-live-windup-chevron-' + enemy.id + '-' + index,
            { width: 0.54, height: 0.09, depth: 0.13 }, this.scene);
          part.parent = visual.root;
          part.material = visual.attackMaterial;
          part.isPickable = false;
          part.position.set(-0.08, 2.82, side * 0.19);
          part.rotation.y = side * Math.PI / 4;
          return part;
        });
      }
      for (const part of visual.windupGlyph) {
        part.position.y = enemy.role === 'boss' ? 3.7 : enemy.role === 'elite' ? 3.15 : 2.82;
        part.setEnabled(true);
      }
    }
    visual.root.rotation.y = Math.atan2(-direction.y, direction.x);
    const laneLength = Math.max(0.08, scaled(laneRange));
    // Preserve the full warning reach, source/target rings and orange attack
    // ticks, but stop a wide opaque Cryo laser slab hiding actors and tanks.
    const laneWidth = Math.max(0.08, scaled(profile.width)) * (annexWarning ? 0.64 : cryoWarning ? 0.68 : parallaxWarning ? 0.74 : iceWarning ? 0.48 : 1);
    const setLane = (mesh: Mesh, widthScale = 1) => {
      mesh.position.x = laneLength / 2;
      mesh.scaling.set(laneLength, 1, laneWidth * widthScale);
      mesh.setEnabled(true);
    };

    if (profile.mode === 'boss-pulse') {
      const radius = scaled(profile.targetRadius);
      visual.pulseRing.scaling.set(radius * 2, radius * 2, radius * 2);
      visual.pulseRing.setEnabled(true);
      visual.sourceRing.scaling.set(2.8, 2.8, 2.8);
    } else if (profile.mode === 'boss-fan') {
      setLane(visual.lane, 1.15);
      setLane(visual.sideA, 0.78);
      setLane(visual.sideB, 0.78);
      visual.sideA.rotation.y = 0.12;
      visual.sideB.rotation.y = -0.12;
    } else if (profile.mode === 'elite-bracket') {
      setLane(visual.lane, 0.7);
      setLane(visual.sideA, 0.45);
      setLane(visual.sideB, 0.45);
      visual.sideA.position.z = laneWidth * 1.8;
      visual.sideB.position.z = -laneWidth * 1.8;
      this.positionTargetCue(visual, targetX, targetY, profile.targetRadius, false);
    } else if (profile.mode === 'melee-wedge') {
      setLane(visual.lane, 1.25);
      setLane(visual.sideA, 0.4);
      setLane(visual.sideB, 0.4);
      visual.sideA.rotation.y = 0.3;
      visual.sideB.rotation.y = -0.3;
      this.positionTargetCue(visual, targetX, targetY, profile.targetRadius, false);
    } else {
      setLane(visual.lane, profile.mode === 'marksman-lance' ? 0.58 : 1);
      if (profile.mode === 'boss-direction') {
        setLane(visual.sideA, 0.42);
        setLane(visual.sideB, 0.42);
        visual.sideA.position.z = laneWidth * 1.55;
        visual.sideB.position.z = -laneWidth * 1.55;
      }
      if (profile.mode === 'marksman-lance') {
        this.positionTargetCue(visual, targetX, targetY, profile.targetRadius, true);
      }
    }

    if (profile.mode === 'boss-ground-lock') {
      setLane(visual.lane, 0.72);
      this.positionTargetCue(visual, targetX, targetY, profile.targetRadius, true);
    }

    this.canvas.dataset.babylonEnemyTelegraphLastId = String(enemy.id);
    this.canvas.dataset.babylonEnemyTelegraphLast = [
      `${enemy.role}:${enemy.variant}`,
      profile.mode,
      `range:${profile.mode === 'boss-ground-lock' ? laneRange.toFixed(0) : profile.range}`,
      `remaining:${enemy.telegraph.toFixed(2)}`,
    ].join('|');
  }

  private positionTargetCue(
    visual: TelegraphVisual,
    targetX: number,
    targetY: number,
    radius: number,
    showCross: boolean,
  ) {
    const sceneRadius = Math.max(0.18, scaled(radius));
    visual.targetRoot.position.set(scaled(targetX), FLOOR_Y + 0.012, scaled(targetY));
    visual.targetRoot.setEnabled(true);
    visual.targetRing.scaling.set(sceneRadius * 2, sceneRadius * 2, sceneRadius * 2);
    visual.targetRing.setEnabled(true);
    visual.targetCrossA.scaling.set(sceneRadius * 1.45, 1, 1);
    visual.targetCrossB.scaling.set(sceneRadius * 1.45, 1, 1);
    visual.targetCrossA.setEnabled(showCross);
    visual.targetCrossB.setEnabled(showCross);
  }

  private syncBossPhaseVisual(visual: TelegraphVisual, enemy: Enemy, state: SimState) {
    let tracking = this.bossPhaseTracking.get(enemy.id);
    if (!tracking) {
      tracking = { lastPhase: enemy.bossPhase, phaseEventAt: -1 };
      this.bossPhaseTracking.set(enemy.id, tracking);
    } else if (tracking.lastPhase !== enemy.bossPhase) {
      tracking.lastPhase = enemy.bossPhase;
      tracking.phaseEventAt = state.time;
    }

    const sincePhaseChange = tracking.phaseEventAt >= 0 ? state.time - tracking.phaseEventAt : -1;
    const lifecycle = resolveEnemyLifecyclePresentation(enemy, {
      sinceActivated: -1,
      sincePhaseChange,
      sinceDeath: -1,
    });
    const phaseTwo = enemy.bossPhase === 2;
    const phaseSignal = colorFromHex(phaseTwo ? BOSS_PHASE_TWO_COLOR : BOSS_PHASE_ONE_COLOR);
    visual.phaseMaterial.diffuseColor = phaseSignal.scale(0.16);
    visual.phaseMaterial.emissiveColor = phaseSignal;
    visual.phaseMaterial.alpha = clamp01(
      (this.canvas.dataset.babylonScenario === 'parallax-array' ? 0.27 : 0.42)
      + (phaseTwo ? 0.1 : 0)
      + lifecycle.phaseTransition * 0.24
      + Math.sin(state.time * (phaseTwo ? 5.8 : 3.2) + enemy.patternIndex) * 0.06,
    );

    visual.phaseRoot.position.set(scaled(enemy.x), FLOOR_Y + 0.018, scaled(enemy.y));
    visual.phaseRoot.scaling.setAll(1 + lifecycle.phaseTransition * 0.14);
    visual.phaseRoot.setEnabled(true);
    visual.phaseOuter.setEnabled(true);
    visual.phaseOuter.scaling.setAll(1 + (phaseTwo ? 0.08 : 0.04) * Math.sin(state.time * 4.5));
    visual.phaseInner.setEnabled(phaseTwo);
    visual.phaseInner.scaling.setAll(phaseTwo ? 1 + Math.sin(state.time * 5.4) * 0.06 : 1);
    for (const spoke of visual.phaseSpokes) spoke.setEnabled(lifecycle.phaseTransition > 0);

    return lifecycle.phaseTransition;
  }

  private disposeVisual(visual: TelegraphVisual) {
    visual.attackMaterial.dispose();
    visual.laneMaterial.dispose();
    visual.phaseMaterial.dispose();
    visual.root.dispose();
    visual.targetRoot.dispose();
    visual.phaseRoot.dispose();
  }
}
