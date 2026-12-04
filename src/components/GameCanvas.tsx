import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import '../part2.css';
import '../part4.css';
import '../part5.css';
import '../part6.css';
import '../part7.css';
import '../combatHudGlance.css';
import '../combatHudLayout.css';
import { applyMissionSetup, continueIntoDeepZone, createDirector, stepMissionDirector, type DirectorRuntime } from '../game/director';
import { getMissionObjectiveStatus, getNextMissionObjectiveTarget } from '../game/encounters';
import { findNavigationPath } from '../game/mapPathfinding';
import { getMegastructureStageContract, type Contract, type ExpeditionProgress } from '../game/campaign';
import { abilityUsesTargetAcquisition, createSimulation, createTargetControlMemory, getAbilityConfig, getAbilityKit, getBoss, getClassMechanicStatus, getContextAction, getPlayerSector, getSquadRemaining, getStatusLabels, getWeaponConfig, getWorldSize, resetTargetControlMemory, setAim, setMove, stepSimulation, triggerAbility, triggerDodge, triggerFire, triggerInteract, triggerReload, triggerVent, triggerConsumable, updateMobileTargetControl, weaponHandlingProfiles, type CombatBuild, type CombatObject, type Enemy, type SimState, type TargetControlMemory, type Telemetry, type Vec2, type WeaponId } from '../game/sim';
import type { ProfileSettings } from '../game/meta';
import { consumableDefinitions, type ConsumableId, type ConsumableInventory } from '../game/consumables';
import { weaponVariantPresentation } from '../game/classArsenal';
import type { EquipmentFaction } from '../game/factionGear';
import { combatAudioEnvironment, feedback, impactSurfaceForObject } from '../game/feedback';
import { PerformanceDiagnostics, resolvePerformanceDeviceTier } from '../game/performanceDiagnostics';
import { CombatCameraFeedbackRuntime } from '../game/combatCameraFeedback';
import { createCombatGraphicsBackend, resolveCombatGraphicsPathSelection, type CombatGraphicsBackend } from '../game/combatGraphicsBackend';
import { combatPointerMedia, defaultCombatInputCapabilities, keyboardMoveFromCodes, resolveCombatInputCapabilities, subscribePointerCapabilityChanges, type CombatInputCapabilities } from '../game/combatInputCapabilities';
import { combatClassLabel, exclusiveProtocolCombinationForInstances } from '../game/eliteProtocols';
import { enhancedProtocolVisualSpecFor, protocolVisualCss, protocolVisualSpecFor } from '../game/protocolVisualLanguage';
import { enemyStatusVisualIds, enemyStatusVisualSpecFor, playerStatusVisualSpecFor, resolvePlayerStatusVisuals, statusVisualCss } from '../game/statusVisualLanguage';
import { protocolPresentationFor } from '../game/eliteProtocolPresentation';
import { enhancedProtocolVariantPresentationFor } from '../game/enhancedProtocolVariantPresentation';
import { mutationPresentationFor } from '../game/t9MutationPresentation';
import { resolveEnemyPresentation } from '../game/enemyPresentation';
import { dangerousEnemyCombinationReadiness, resolveEnemyLifecyclePresentation, type EnemyLifecycleTiming } from '../game/enemyLifecyclePresentation';
import { enemyHudReadabilityTelemetry, resolveEnemyHudReadability } from '../game/enemyMobileReadability';
import { bossPhaseMutationPresentationFor } from '../game/bossPhaseMutationPresentation';
import { commandTargetMutationName } from '../game/commandTargetMutations';
import { groundLootPresentation, type GroundLootReceipt } from '../game/fieldLoot';
import { carryExpeditionLoot } from '../game/expeditionCarry';
import { classSkillIconAssets, operatorClassIconAssets } from '../game/mobileUiAssets';
import { biomeWorldState, hazardWorldPresentation, interactableWorldPresentation } from '../game/worldMaterialPolish';
import { compactIceTacticalCue, compactTacticalHazardCue } from '../game/compactTacticalCue';

type Props = { build: CombatBuild; mission: Contract; profileSettings: ProfileSettings; consumables: ConsumableInventory; buildLabel: string; operatorFaction: EquipmentFaction | null; onProfileSettingsChange: (settings: Partial<ProfileSettings>) => void; onConsumablesChange: (consumables: ConsumableInventory) => void; onMissionResolve: (telemetry: Telemetry, depth: 'safe' | 'deep', salvageTags: number, expeditionProgress?: ExpeditionProgress, fieldLoot?: GroundLootReceipt[]) => void; onAttemptFailed: (telemetry: Telemetry) => void; onReturnToHub: () => void };
type HudState = { classId: 'vanguard' | 'vector' | 'systems' | 'none'; classLabel: string; classDetail: string; classActive: boolean; hp: number; maxHp: number; armor: number; maxArmor: number; capacitor: number; maxCapacitor: number; mag: number; heat: number; weapon: WeaponId; ability: [number, number, number]; dodge: number; reload: number; venting: boolean; dead: boolean; complete: boolean; kills: number; squadRemaining: number; extractionReady: boolean; pressureState: string; pressure: number; gravity: number; eventText: string; eventT: number; contextLabel: string; bossActive: boolean; bossLabel: string; bossHp: number; bossMaxHp: number; bossArmor: number; bossMaxArmor: number; bossPhase: number; bossPattern: string; commandTargetMutationNames: string[]; bossPhaseMutationNames: string[]; vacuumExposure: number; disrupted: number; consumableCooldown: number; damageDealt: number; damageTaken: number; shots: Record<WeaponId, number>; abilityUses: [number, number, number] };
type StickState = { pointerId: number; originX: number; originY: number; x: number; y: number } | null;
type PendingMegastructureTransit = { nextStage: number; nextMission: Contract; optionalRecovered: number } | null;

function touchClusterStyle(settings: ProfileSettings, cluster: 'movement' | 'action'): CSSProperties {
  const leftHanded = settings.hudLayoutPreset === 'left-handed';
  const anchoredLeft = cluster === 'movement' ? !leftHanded : leftHanded;
  const inset = cluster === 'movement' ? settings.movementClusterInset : settings.actionClusterInset;
  const lift = cluster === 'movement' ? settings.movementClusterLift : settings.actionClusterLift;
  const scale = cluster === 'movement' ? settings.movementClusterScale : settings.actionClusterScale;
  return {
    '--iv-cluster-x': `${Math.round(inset * 48) * (anchoredLeft ? 1 : -1)}px`,
    '--iv-cluster-y': `-${Math.round(lift * 64)}px`,
    '--iv-cluster-scale': String(scale),
  } as CSSProperties;
}
const isoScaleX = 0.72;
const isoScaleY = 0.39;
const roleColors: Record<Enemy['role'], string> = { assault: '#b35a4b', suppressor: '#b67850', technician: '#7d6daf', elite: '#c34f6e', boss: '#d04c46' };

function project(x: number, y: number, cx: number, cy: number, width: number, height: number) { const dx = x - cx; const dy = y - cy; return { x: width / 2 + (dx - dy) * isoScaleX, y: height / 2 + (dx + dy) * isoScaleY }; }
function screenVectorToWorld(dx: number, dy: number): Vec2 { const wx = dx / (2 * isoScaleX) + dy / (2 * isoScaleY); const wy = dy / (2 * isoScaleY) - dx / (2 * isoScaleX); const l = Math.hypot(wx, wy); return l > 0.01 ? { x: wx / l, y: wy / l } : { x: 0, y: 0 }; }
function objectiveScreenDirection(dx: number, dy: number) { const sx = (dx - dy) * isoScaleX; const sy = (dx + dy) * isoScaleY; const angle = Math.atan2(sy, sx); const octant = (Math.round(angle / (Math.PI / 4)) + 8) % 8; return ['RIGHT', 'DOWN-RIGHT', 'DOWN', 'DOWN-LEFT', 'LEFT', 'UP-LEFT', 'UP', 'UP-RIGHT'][octant]; }
function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, stroke: string) { ctx.beginPath(); ctx.moveTo(x, y - h / 2); ctx.lineTo(x + w / 2, y); ctx.lineTo(x, y + h / 2); ctx.lineTo(x - w / 2, y); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.stroke(); }
function drawGroundLootShape(ctx: CanvasRenderingContext2D, shape: ReturnType<typeof groundLootPresentation>['shape'], x: number, y: number, size: number) {
  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(x, y - size); ctx.lineTo(x + size, y); ctx.lineTo(x, y + size); ctx.lineTo(x - size, y);
  } else if (shape === 'bar') {
    ctx.rect(x - size * 1.35, y - size * 0.42, size * 2.7, size * 0.84);
  } else {
    const points = shape === 'star' ? 10 : 6;
    for (let index = 0; index < points; index += 1) {
      const radius = shape === 'star' && index % 2 === 1 ? size * 0.45 : size;
      const angle = -Math.PI / 2 + index * Math.PI * 2 / points;
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}
function objectColor(object: CombatObject) {
  if (object.kind === 'conduit') return object.exposed ? '#77542d' : '#293d39';
  if (object.kind === 'coolant') return '#2d5360';
  if (object.kind === 'breachPlate') return '#453d37';
  if (object.kind === 'doorControl') return '#416d62';
  if (object.kind === 'gravityControl') return '#536d8c';
  if (object.kind === 'sealControl') return '#805b42';
  if (object.kind === 'powerControl') return '#654f7a';
  if (object.kind === 'salvageNode') return '#6c6b46';
  if (object.kind === 'anchorNode') return '#6f3d68';
  if (object.material === 'light') return '#3c4741';
  if (object.material === 'industrial') return '#2f3a39';
  return '#222b2a';
}

function drawObject(ctx: CanvasRenderingContext2D, object: CombatObject, camX: number, camY: number, width: number, height: number) {
  if (!object.active) return; const a = project(object.x, object.y, camX, camY, width, height); const b = project(object.x + object.w, object.y, camX, camY, width, height); const c = project(object.x + object.w, object.y + object.h, camX, camY, width, height); const d = project(object.x, object.y + object.h, camX, camY, width, height); const isPanel = object.kind === 'doorControl' || object.kind === 'gravityControl' || object.kind === 'sealControl' || object.kind === 'powerControl' || object.kind === 'salvageNode'; const topOffset = isPanel ? 12 : 24;
  ctx.fillStyle = objectColor(object); ctx.strokeStyle = object.exposed ? '#dfaa58' : '#52635f'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = isPanel ? '#162523' : '#151d1c'; ctx.beginPath(); ctx.moveTo(a.x, a.y - topOffset); ctx.lineTo(b.x, b.y - topOffset); ctx.lineTo(c.x, c.y - topOffset); ctx.lineTo(d.x, d.y - topOffset); ctx.closePath(); ctx.fill(); ctx.stroke();
  if (isPanel) { const center = project(object.x + object.w / 2, object.y + object.h / 2, camX, camY, width, height); const presentation = interactableWorldPresentation(object.kind); if (presentation) { const color = object.exposed ? '#8bd29a' : `#${presentation.color.toString(16).padStart(6, '0')}`; ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.globalAlpha = object.exposed ? 0.82 : 0.68; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(center.x, center.y - 3, 15 * presentation.scaleX, 8 * presentation.scaleZ, 0, 0, Math.PI * 2); ctx.stroke(); drawGroundLootShape(ctx, presentation.shape, center.x, center.y - topOffset - 8, 5); ctx.restore(); } }
  if (object.destructible && object.maxHp < 9000) { const pct = Math.max(0, object.hp / object.maxHp); const center = project(object.x + object.w / 2, object.y + object.h / 2, camX, camY, width, height); ctx.fillStyle = 'rgba(5,8,8,.8)'; ctx.fillRect(center.x - 22, center.y - topOffset - 18, 44, 3); ctx.fillStyle = object.exposed ? '#e5a34f' : '#7b9d91'; ctx.fillRect(center.x - 22, center.y - topOffset - 18, 44 * pct, 3); }
}

function renderPressureFlow(ctx: CanvasRenderingContext2D, state: SimState, camX: number, camY: number, width: number, height: number, quality: number) {
  for (const breach of state.breaches) { if (!breach.active) continue; const bp = project(breach.x, breach.y, camX, camY, width, height); ctx.strokeStyle = breach.boss ? 'rgba(239,111,78,.75)' : 'rgba(222,154,82,.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(bp.x, bp.y - 8, 26, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; const count = quality < 0.8 ? 5 : 9; for (let i = 0; i < count; i += 1) { const phase = (state.time * (160 + i * 9) + i * 83) % 360; const angle = i / count * Math.PI * 2; const distance = 90 + phase; const wx = breach.x - Math.cos(angle) * distance; const wy = breach.y - Math.sin(angle) * distance; const start = project(wx, wy, camX, camY, width, height); const end = project(wx + Math.cos(angle) * 62, wy + Math.sin(angle) * 62, camX, camY, width, height); ctx.strokeStyle = 'rgba(185,215,205,.18)'; ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke(); } }
}

function drawMobileTargetLock(ctx: CanvasRenderingContext2D, enemy: Enemy, pos: Vec2, time: number, reducedMotion: boolean) {
  const radiusX = enemy.role === 'boss' ? 50 : 33;
  const radiusY = enemy.role === 'boss' ? 58 : 39;
  const arm = enemy.role === 'boss' ? 15 : 11;
  const left = pos.x - radiusX;
  const right = pos.x + radiusX;
  const top = pos.y - 12 - radiusY;
  const bottom = pos.y - 12 + radiusY;
  const pulse = reducedMotion ? 0.9 : 0.78 + Math.sin(time * 8) * 0.1;
  ctx.strokeStyle = `rgba(167,238,215,${pulse})`;
  ctx.lineWidth = enemy.role === 'boss' ? 3 : 2.4;
  ctx.beginPath();
  ctx.moveTo(left + arm, top); ctx.lineTo(left, top); ctx.lineTo(left, top + arm);
  ctx.moveTo(right - arm, top); ctx.lineTo(right, top); ctx.lineTo(right, top + arm);
  ctx.moveTo(left, bottom - arm); ctx.lineTo(left, bottom); ctx.lineTo(left + arm, bottom);
  ctx.moveTo(right - arm, bottom); ctx.lineTo(right, bottom); ctx.lineTo(right, bottom - arm);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(190,244,227,.58)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y - 12, radiusX * 0.72, radiusY * 0.72, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(208,255,239,.96)';
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y - 17); ctx.lineTo(pos.x + 5, pos.y - 12); ctx.lineTo(pos.x, pos.y - 7); ctx.lineTo(pos.x - 5, pos.y - 12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(220,255,244,.94)';
  ctx.font = '900 8px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(enemy.role === 'boss' ? 'BOSS LOCK' : 'ASSIST LOCK', pos.x, top - 7);
  ctx.textAlign = 'left';
  ctx.lineWidth = 1;
}

function drawObjectiveMarker(ctx: CanvasRenderingContext2D, state: SimState, mission: Contract, object: CombatObject, camX: number, camY: number, width: number, height: number, time: number) {
  if (!object.active) return;
  const mandatoryIds = mission.objectiveMode === 'pressure-recovery' ? ['service-seal'] : mission.objectiveMode === 'grid-isolation' ? ['grid-isolator-a', 'grid-isolator-b'] : mission.objectiveMode === 'gravity-stabilization' ? ['gravity-control-a', 'gravity-control-b'] : mission.objectiveMode === 'machinery-recovery' ? ['salvage-node-a', 'salvage-node-b'] : mission.objectiveMode === 'emergency-boarding' ? ['door-control', 'boarding-lock'] : mission.objectiveMode === 'momentum-capture' ? ['capture-drum-a', 'capture-drum-b'] : mission.objectiveMode === 'thermal-routing' ? ['purge-valve-a', 'purge-valve-b'] : mission.objectiveMode === 'reference-alignment' ? ['reference-node-a', 'reference-node-b', 'reference-node-c'] : ['salvage-node-a', 'salvage-node-b', 'salvage-node-c'];
  const optional = !!mission.megastructure && object.id === 'mega-optional-cache';
  if (!mandatoryIds.includes(object.id) && !optional) return;
  const reopenedSeal = object.id === 'service-seal' && state.breaches.some(breach => breach.id === 'service-breach' && breach.active);
  if (object.exposed && !reopenedSeal) return;
  const pos = project(object.x + object.w / 2, object.y + object.h / 2, camX, camY, width, height);
  const pulse = 0.72 + Math.sin(time * 6) * 0.18;
  ctx.strokeStyle = `rgba(191,221,151,${pulse})`; ctx.fillStyle = `rgba(191,221,151,${0.08 + pulse * 0.06})`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 34); ctx.lineTo(pos.x + 10, pos.y - 24); ctx.lineTo(pos.x, pos.y - 14); ctx.lineTo(pos.x - 10, pos.y - 24); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(214,232,185,.92)'; ctx.font = '800 7px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.fillText(optional ? 'OPT' : 'OBJ', pos.x, pos.y - 39); ctx.textAlign = 'left'; ctx.lineWidth = 1;
}

function renderLocationScenery(ctx: CanvasRenderingContext2D, mission: Contract, camX: number, camY: number, width: number, height: number) {
  if (mission.location === 'damaged-vessel') {
    ctx.strokeStyle = 'rgba(109,145,154,.13)'; ctx.lineWidth = 4;
    for (const x of [360, 820, 1215, 1510, 1980]) { const a = project(x, 180, camX, camY, width, height); const b = project(x, 900, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(174,102,77,.12)'; ctx.lineWidth = 2;
    for (const y of [250, 820]) { const a = project(160, y, camX, camY, width, height); const b = project(1490, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  } else if (mission.location === 'asteroid-refinery') {
    ctx.strokeStyle = 'rgba(192,133,73,.14)'; ctx.lineWidth = 5;
    for (const y of [300, 760]) { const a = project(340, y, camX, camY, width, height); const b = project(2200, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    for (const point of [{ x: 720, y: 500 }, { x: 1390, y: 520 }, { x: 1990, y: 520 }]) { const pos = project(point.x, point.y, camX, camY, width, height); ctx.strokeStyle = 'rgba(198,149,92,.18)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 62, 31, 0, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 31, 15, 0, 0, Math.PI * 2); ctx.stroke(); }
  } else if (mission.location === 'spin-habitat') {
    const center = project(980, 520, camX, camY, width, height); ctx.strokeStyle = 'rgba(117,171,169,.16)'; ctx.lineWidth = 4; for (const radius of [90, 150, 215]) { ctx.beginPath(); ctx.ellipse(center.x, center.y, radius * 1.45, radius * 0.72, 0, 0, Math.PI * 2); ctx.stroke(); } const spoke = project(1450, 520, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(center.x, center.y); ctx.lineTo(spoke.x, spoke.y); ctx.stroke();
  } else if (mission.location === 'jovian-harvester') {
    ctx.strokeStyle = 'rgba(213,151,86,.14)'; ctx.lineWidth = 4; for (const x of [430, 820, 1210, 1600, 1990]) { const a = project(x, 200, camX, camY, width, height); const b = project(x + 160, 860, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.strokeStyle = 'rgba(230,184,116,.08)'; for (const y of [300, 520, 740]) { const a = project(160, y, camX, camY, width, height); const b = project(2220, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  } else if (mission.location === 'ice-mine') {
    ctx.strokeStyle = 'rgba(133,197,218,.17)'; ctx.lineWidth = 5; for (const y of [250, 790]) { const a = project(180, y, camX, camY, width, height); const b = project(2240, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.strokeStyle = 'rgba(180,226,238,.11)'; ctx.lineWidth = 2; for (const x of [520, 1030, 1500, 1980]) { const a = project(x, 190, camX, camY, width, height); const b = project(x + 90, 870, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  } else if (mission.location === 'solar-yard') {
    ctx.strokeStyle = 'rgba(245,166,77,.18)'; ctx.lineWidth = 5; for (const x of [520, 900, 1280, 1660, 2040]) { const a = project(x, 240, camX, camY, width, height); const b = project(x, 820, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.strokeStyle = 'rgba(255,208,124,.1)'; ctx.lineWidth = 2; for (const y of [350, 690]) { const a = project(260, y, camX, camY, width, height); const b = project(2180, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  } else if (mission.location === 'momentum-exchange') { ctx.strokeStyle = 'rgba(111,178,201,.17)'; ctx.lineWidth = 4; for (const y of [330, 520, 710]) { const a = project(260, y, camX, camY, width, height); const b = project(2200, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.setLineDash([12, 8]); for (const x of [650, 1080, 1510, 1940]) { const a = project(x, 220, camX, camY, width, height); const b = project(x, 840, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.setLineDash([]); }
  else if (mission.location === 'parallax-array') { ctx.strokeStyle = 'rgba(160,139,211,.18)'; ctx.lineWidth = 3; for (const x of [520, 980, 1440, 1960]) { const a = project(x, 230, camX, camY, width, height); const b = project(x, 830, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.setLineDash([8,6]); for (const y of [350, 690]) { const a = project(260, y, camX, camY, width, height); const b = project(2180, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.setLineDash([]); }
  else if (mission.location === 'cryo-reserve') { ctx.strokeStyle = 'rgba(125,190,211,.16)'; ctx.lineWidth = 3; for (const point of [{x:650,y:360},{x:1050,y:610},{x:1450,y:360},{x:1950,y:560}]) { const p = project(point.x, point.y, camX, camY, width, height); ctx.beginPath(); ctx.ellipse(p.x,p.y,78,42,0,0,Math.PI*2); ctx.stroke(); ctx.beginPath(); ctx.ellipse(p.x,p.y,52,28,0,0,Math.PI*2); ctx.stroke(); } }
  else if (mission.location === 'lattice-annex') {
    ctx.strokeStyle = 'rgba(168,183,178,.16)'; ctx.lineWidth = 4; for (const y of [285, 520, 755]) { const a = project(260, y, camX, camY, width, height); const b = project(2210, y, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } ctx.strokeStyle = 'rgba(119,152,160,.16)'; ctx.lineWidth = 2; for (const x of [520, 920, 1320, 1720, 2120]) { const a = project(x, 210, camX, camY, width, height); const b = project(x, 845, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } const reference = project(1960, 520, camX, camY, width, height); for (const radius of [38, 76, 118]) { ctx.beginPath(); ctx.ellipse(reference.x, reference.y, radius * 1.35, radius * .72, 0, 0, Math.PI * 2); ctx.stroke(); }
  } else { const railA = project(1550, 260, camX, camY, width, height); const railB = project(2180, 260, camX, camY, width, height); ctx.strokeStyle = 'rgba(78,125,113,.11)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(railA.x, railA.y); ctx.lineTo(railB.x, railB.y); ctx.stroke(); }
  ctx.lineWidth = 1;
}

function drawEnemyTelegraph(ctx: CanvasRenderingContext2D, state: SimState, enemy: Enemy, pos: Vec2, camX: number, camY: number, width: number, height: number) {
  const warningPulse = 0.65 + Math.sin(state.time * 16) * 0.18; ctx.strokeStyle = `rgba(255,143,109,${warningPulse})`; ctx.lineWidth = enemy.role === 'boss' ? 3 : 2; ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 12, enemy.role === 'boss' ? 43 : 28, enemy.role === 'boss' ? 50 : 32, 0, 0, Math.PI * 2); ctx.stroke();
  if (enemy.role === 'boss' && enemy.bossPattern === 'massPulse') { const radius = 270 * (1 - enemy.telegraph / 0.82) + 40; ctx.strokeStyle = 'rgba(239,101,78,.72)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(pos.x, pos.y, radius * 1.35, radius * 0.72, 0, 0, Math.PI * 2); ctx.stroke(); }
  else if (enemy.role === 'boss' && enemy.bossPattern === 'craneLock') { ctx.strokeStyle = 'rgba(99,158,192,.8)'; ctx.setLineDash([7, 6]); ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 120, 64, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && enemy.bossPattern === 'gravityFlip') { ctx.strokeStyle = 'rgba(113,182,218,.82)'; ctx.setLineDash([10, 7]); ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 210, 112, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && enemy.bossPattern === 'anchorCast') { ctx.strokeStyle = 'rgba(211,116,158,.78)'; ctx.setLineDash([5, 5]); for (const node of state.objects) { if (node.kind !== 'anchorNode' || !node.id.startsWith('foundry-anchor') || node.hp <= 0) continue; const target = project(node.x + node.w / 2, node.y + node.h / 2, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 12); ctx.lineTo(target.x, target.y - 12); ctx.stroke(); } ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'tetherCast' || enemy.bossPattern === 'gravityOverride')) { ctx.strokeStyle = 'rgba(116,192,219,.82)'; ctx.setLineDash([8, 6]); ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 180, 96, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'pressureLock' || enemy.bossPattern === 'doorCycle' || enemy.bossPattern === 'barricadeCommand')) { ctx.strokeStyle = 'rgba(202,184,126,.78)'; ctx.setLineDash([6, 5]); ctx.strokeRect(pos.x - 72, pos.y - 58, 144, 92); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && enemy.bossPattern === 'droneCommand') { ctx.strokeStyle = 'rgba(172,214,204,.76)'; for (const radius of [55, 78]) { ctx.beginPath(); ctx.arc(pos.x, pos.y - 12, radius, 0, Math.PI * 2); ctx.stroke(); } }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'latticePulse' || enemy.bossPattern === 'auditPulse')) { ctx.strokeStyle = 'rgba(188,142,214,.82)'; for (const radius of [95, 150]) { ctx.beginPath(); ctx.ellipse(pos.x, pos.y, radius * 1.35, radius * 0.72, 0, 0, Math.PI * 2); ctx.stroke(); } }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'pressureCascade' || enemy.bossPattern === 'phaseFork')) { ctx.strokeStyle = 'rgba(103,176,205,.84)'; ctx.setLineDash([11, 7]); ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 220, 118, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'shutterDebt' || enemy.bossPattern === 'seizureWall')) { ctx.strokeStyle = 'rgba(211,178,112,.82)'; ctx.setLineDash([6, 5]); ctx.strokeRect(pos.x - 82, pos.y - 64, 164, 104); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'machineChoir' || enemy.bossPattern === 'thermalCascade')) { ctx.strokeStyle = 'rgba(114,212,195,.82)'; for (const radius of [52, 82, 112]) { ctx.beginPath(); ctx.arc(pos.x, pos.y - 12, radius, 0, Math.PI * 2); ctx.stroke(); } }
  else if (enemy.role === 'boss' && enemy.bossPattern === 'referenceLock') { ctx.strokeStyle = 'rgba(151,188,198,.84)'; ctx.setLineDash([7, 5]); for (const node of state.objects) { if (!node.id.startsWith('lattice-reference') || !node.active || node.hp <= 0) continue; const target = project(node.x + node.w / 2, node.y + node.h / 2, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 12); ctx.lineTo(target.x, target.y - 12); ctx.stroke(); } ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && enemy.bossPattern === 'archivePurge') { ctx.strokeStyle = 'rgba(204,184,137,.82)'; ctx.setLineDash([8, 5]); ctx.strokeRect(pos.x - 88, pos.y - 64, 176, 104); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'brakeWave' || enemy.bossPattern === 'purgeLance')) { ctx.strokeStyle = 'rgba(104,190,220,.86)'; ctx.setLineDash([12, 7]); ctx.beginPath(); ctx.ellipse(pos.x, pos.y, 225, 118, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'partitionSweep' || enemy.bossPattern === 'shutterGeometry')) { ctx.strokeStyle = 'rgba(214,183,112,.84)'; ctx.setLineDash([7, 5]); ctx.strokeRect(pos.x - 92, pos.y - 66, 184, 108); ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && (enemy.bossPattern === 'busSiphon' || enemy.bossPattern === 'relayRecall')) { ctx.strokeStyle = 'rgba(135,205,190,.86)'; ctx.setLineDash([6, 5]); for (const node of state.objects) { if (node.kind !== 'anchorNode' || (!node.id.includes('siphon') && !node.id.startsWith('custody-reference'))) continue; const target = project(node.x + node.w / 2, node.y + node.h / 2, camX, camY, width, height); ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 12); ctx.lineTo(target.x, target.y - 12); ctx.stroke(); } ctx.setLineDash([]); }
  else if (enemy.role === 'boss' && enemy.bossPattern === 'busReroute') { ctx.strokeStyle = 'rgba(170,128,220,.84)'; for (const radius of [70, 115]) { ctx.beginPath(); ctx.ellipse(pos.x, pos.y, radius * 1.35, radius * .72, 0, 0, Math.PI * 2); ctx.stroke(); } }
  else { const length = enemy.variant === 'marksman' ? 920 : enemy.variant === 'meleeExosuit' ? 190 : enemy.role === 'assault' ? 340 : enemy.role === 'boss' ? 680 : 560; const aimEnd = project(enemy.x + enemy.telegraphAim.x * length, enemy.y + enemy.telegraphAim.y * length, camX, camY, width, height); ctx.strokeStyle = `rgba(238,102,78,${0.35 + Math.min(0.55, 1 - enemy.telegraph)})`; ctx.lineWidth = enemy.variant === 'marksman' ? 3 : enemy.role === 'boss' ? 4 : 2; if (enemy.variant === 'marksman') ctx.setLineDash([14, 6]); ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 12); ctx.lineTo(aimEnd.x, aimEnd.y - 12); ctx.stroke(); ctx.setLineDash([]); if (enemy.bossPattern === 'forgeSweep') { ctx.strokeStyle = 'rgba(246,164,91,.48)'; for (const offset of [-18, 18]) { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 12 + offset * 0.3); ctx.lineTo(aimEnd.x, aimEnd.y - 12 + offset); ctx.stroke(); } } }
  ctx.lineWidth = 1;
}

type CanvasEnemyLifecycleMemory = {
  active: boolean;
  dead: boolean;
  bossPhase: Enemy['bossPhase'];
  activatedAt: number;
  phaseAt: number;
  deathAt: number;
};

function syncCanvasEnemyLifecycleMemory(state: SimState, memory: Map<number, CanvasEnemyLifecycleMemory>) {
  for (const enemy of state.enemies) {
    const tracked = memory.get(enemy.id) ?? {
      active: false,
      dead: false,
      bossPhase: enemy.bossPhase,
      activatedAt: -1,
      phaseAt: -1,
      deathAt: -1,
    };
    if (enemy.active && !tracked.active) tracked.activatedAt = state.time;
    if (enemy.bossPhase !== tracked.bossPhase) tracked.phaseAt = state.time;
    if (enemy.dead && !tracked.dead) tracked.deathAt = state.time;
    tracked.active = enemy.active;
    tracked.dead = enemy.dead;
    tracked.bossPhase = enemy.bossPhase;
    memory.set(enemy.id, tracked);
  }
}

function canvasEnemyLifecycleTiming(state: SimState, enemy: Enemy, memory: Map<number, CanvasEnemyLifecycleMemory>): EnemyLifecycleTiming {
  const tracked = memory.get(enemy.id);
  return {
    sinceActivated: tracked?.activatedAt != null && tracked.activatedAt >= 0 ? state.time - tracked.activatedAt : -1,
    sincePhaseChange: tracked?.phaseAt != null && tracked.phaseAt >= 0 ? state.time - tracked.phaseAt : -1,
    sinceDeath: tracked?.deathAt != null && tracked.deathAt >= 0 ? state.time - tracked.deathAt : -1,
  };
}

function drawEnemyLifecyclePresentation(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  enemy: Enemy,
  pos: Vec2,
  reducedEffects: boolean,
  memory: Map<number, CanvasEnemyLifecycleMemory>,
) {
  const lifecycle = resolveEnemyLifecyclePresentation(enemy, canvasEnemyLifecycleTiming(state, enemy, memory));
  if (lifecycle.spawn <= 0 && lifecycle.phaseTransition <= 0 && lifecycle.dangerousReadiness <= 0 && lifecycle.persistentDisabled <= 0) return;

  const radius = enemy.role === 'boss' ? 44 : enemy.role === 'elite' ? 34 : 28;
  const motion = reducedEffects ? 0 : 1;
  ctx.save();

  if (lifecycle.spawn > 0) {
    const expand = radius * (0.78 + (1 - lifecycle.spawn) * 0.45);
    ctx.strokeStyle = `rgba(126,224,213,${0.28 + lifecycle.spawn * 0.62})`;
    ctx.lineWidth = enemy.role === 'boss' ? 3.2 : 2.4;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - 9, expand * 1.35, expand * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(146,236,224,${0.24 + lifecycle.spawn * 0.42})`;
    for (let index = 0; index < (reducedEffects ? 2 : 4); index += 1) {
      const phase = index / 4 * Math.PI * 2 + state.time * 2.4 * motion;
      ctx.fillRect(pos.x + Math.cos(phase) * radius - 2, pos.y - 12 + Math.sin(phase) * radius * 0.44 - 5, 4, 10);
    }
  }

  if (lifecycle.phaseTransition > 0) {
    const phaseRadius = radius * (1.1 + lifecycle.phaseTransition * 0.36);
    ctx.strokeStyle = `rgba(255,177,91,${0.38 + lifecycle.phaseTransition * 0.52})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - 14, phaseRadius * 1.42, phaseRadius * 0.64, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - 14, phaseRadius * 0.92, phaseRadius * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (lifecycle.dangerousReadiness > 0 && !enemy.dead) {
    const readiness = lifecycle.dangerousReadiness;
    const crownY = pos.y - (enemy.role === 'boss' ? 74 : 62);
    ctx.strokeStyle = `rgba(255,116,82,${0.4 + readiness * 0.5})`;
    ctx.fillStyle = `rgba(255,160,98,${0.34 + readiness * 0.42})`;
    ctx.lineWidth = enemy.role === 'boss' ? 3.2 : 2.6;
    const markerCount = reducedEffects ? 3 : 5;
    for (let index = 0; index < markerCount; index += 1) {
      const offset = (index - (markerCount - 1) / 2) * 12;
      const lift = reducedEffects ? 0 : Math.sin(state.time * 7 + enemy.id * 0.41 + index) * 2.5 * readiness;
      ctx.beginPath();
      ctx.moveTo(pos.x + offset, crownY - 8 - lift);
      ctx.lineTo(pos.x + offset + 5, crownY + 2 - lift);
      ctx.lineTo(pos.x + offset - 5, crownY + 2 - lift);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  if (lifecycle.persistentDisabled > 0) {
    const residue = 0.42 + lifecycle.disable * 0.34;
    ctx.strokeStyle = `rgba(196,107,84,${residue})`;
    ctx.lineWidth = enemy.role === 'boss' ? 3 : 2.2;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 1, radius * 1.15, radius * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(128,72,62,${0.3 + lifecycle.disable * 0.24})`;
    ctx.fillRect(pos.x - 11, pos.y - 8, 22, 6);
  }

  ctx.restore();
}

function tacticalRoleTag(enemy: Enemy) { const labels: Partial<Record<Enemy['variant'], string>> = { shieldBoarder: 'SHIELD', tetherOperator: 'TETHER', droneCarrier: 'CARRIER', coverBreacher: 'BREACHER', marksman: 'MARKSMAN', vacuumSaboteur: 'VACUUM', repairDrone: 'REPAIR', gravitySpecialist: 'GRAVITY', meleeExosuit: 'EXOSUIT', salvageThief: 'THIEF', impulseRigger: 'IMPULSE', boiloffTech: 'BOILOFF', partitionRigger: 'PARTITION', recoilBroker: 'RECOIL', siphonTech: 'SIPHON', purgeOrchestrator: 'PURGE', custodyPorter: 'CUSTODY', geometryTech: 'GEOMETRY' }; return labels[enemy.variant] ?? ''; }
function protocolTag(enemy: Enemy) { const packageDefinition = exclusiveProtocolCombinationForInstances(enemy.protocols); const visible = enemy.protocols.slice(0, 2).map(protocol => { const variantPresentation = protocol.variantId ? enhancedProtocolVariantPresentationFor(protocol.variantId) : undefined; return `${variantPresentation ? '▲' : ''}${variantPresentation?.shortName ?? protocolPresentationFor(protocol.id).shortName}`; }); const hidden = Math.max(0, enemy.protocols.length - visible.length); const detail = `${visible.join(' · ')}${hidden > 0 ? ` · +${hidden}` : ''}`; return packageDefinition ? `${packageDefinition.shortName} // ${detail}` : detail; }
function mutationTag(enemy: Enemy) { return enemy.mutations.map(id => `MUT:${mutationPresentationFor(id).shortName}`).join(' · '); }

function drawEnemyProtocolPresentation(ctx: CanvasRenderingContext2D, state: SimState, enemy: Enemy, pos: Vec2, reducedEffects: boolean) {
  if (enemy.protocols.length === 0) return;
  const presentation = resolveEnemyPresentation(enemy);
  const lead = presentation.vfx[0];
  const readability = lead && lead.source !== 'protocol' && lead.priority > 2 ? 0.28 : 1;
  const visible = enemy.protocols.slice(0, 3);
  ctx.save();
  ctx.globalAlpha *= readability;

  visible.forEach((protocol, index) => {
    const spec = protocolVisualSpecFor(protocol.id);
    const slot = (index - (visible.length - 1) / 2) * 22;
    const windup = protocol.windup > 0 ? Math.min(1, 0.6 + protocol.windup * 0.5) : Math.min(1, 0.45 + enemy.protocolPulse * 0.4);
    const pulse = reducedEffects ? 0.78 : 0.72 + Math.sin(state.time * (3.2 + spec.phase * 0.08) + enemy.id * 0.31 + spec.phase) * 0.16;
    const radius = 10 + spec.radius * 18;
    const anchorY = pos.y - 22 - (spec.height - 0.75) * 20;
    const motion = reducedEffects ? 0 : 1;
    const drift = spec.motion === 'orbit'
      ? Math.sin(state.time * 2.1 + spec.phase) * 3 * motion
      : spec.motion === 'vent'
        ? Math.sin(state.time * 5.4 + spec.phase) * 2 * motion
        : spec.motion === 'scan'
          ? Math.sin(state.time * 4.2 + spec.phase) * 2.5 * motion
          : spec.motion === 'heat'
            ? Math.sin(state.time * 7.2 + spec.phase) * 1.8 * motion
            : 0;
    const x = pos.x + slot + drift;
    const y = anchorY;
    const primary = protocolVisualCss(spec.primary, 0.82);
    const accent = protocolVisualCss(spec.accent, 0.42 + pulse * 0.34);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(spec.scale, spec.scale);
    ctx.strokeStyle = accent;
    ctx.fillStyle = primary;
    ctx.lineWidth = 2.2;

    ctx.beginPath();
    ctx.ellipse(0, 4, radius * (0.9 + windup * 0.08), radius * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (spec.signature === 'split') {
      ctx.fillRect(-radius - 5, -9, 8, 24);
      ctx.fillRect(radius - 3, -9, 8, 24);
      ctx.beginPath();
      ctx.moveTo(-radius + 3, -5);
      ctx.lineTo(radius - 3, -5);
      ctx.stroke();
    } else if (spec.signature === 'crown') {
      ctx.beginPath();
      ctx.moveTo(-radius, 7);
      ctx.lineTo(-radius * 0.52, -9);
      ctx.lineTo(0, 1);
      ctx.lineTo(radius * 0.52, -9);
      ctx.lineTo(radius, 7);
      ctx.stroke();
    } else if (spec.signature === 'rails') {
      for (const dy of [-6, 5]) {
        ctx.beginPath();
        ctx.moveTo(-radius, dy);
        ctx.lineTo(radius, dy);
        ctx.stroke();
      }
      ctx.fillRect(-4, -12, 8, 25);
    } else if (spec.signature === 'ring') {
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.66, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.28, 0, Math.PI * 2);
      ctx.stroke();
    } else if (spec.signature === 'fork') {
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(0, -8);
      ctx.moveTo(0, -3);
      ctx.lineTo(-radius * 0.72, -11);
      ctx.moveTo(0, -3);
      ctx.lineTo(radius * 0.72, -11);
      ctx.stroke();
    } else if (spec.signature === 'clamp') {
      ctx.beginPath();
      ctx.moveTo(-radius, -10);
      ctx.lineTo(-radius, 12);
      ctx.lineTo(-radius * 0.48, 12);
      ctx.moveTo(radius, -10);
      ctx.lineTo(radius, 12);
      ctx.lineTo(radius * 0.48, 12);
      ctx.stroke();
    } else if (spec.signature === 'grid') {
      ctx.strokeRect(-radius * 0.72, -10, radius * 1.44, 22);
      ctx.beginPath();
      ctx.moveTo(-radius * 0.72, 1);
      ctx.lineTo(radius * 0.72, 1);
      ctx.moveTo(0, -10);
      ctx.lineTo(0, 12);
      ctx.stroke();
    } else if (spec.signature === 'fan') {
      for (const angle of [-0.55, -0.18, 0.18, 0.55]) {
        ctx.beginPath();
        ctx.moveTo(0, 8);
        ctx.lineTo(Math.sin(angle) * radius * 1.15, -Math.cos(angle) * radius);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -radius);
      ctx.lineTo(radius * 0.68, 0);
      ctx.lineTo(0, radius * 0.58);
      ctx.lineTo(-radius * 0.68, 0);
      ctx.closePath();
      ctx.stroke();
    }

    for (let node = 0; node < spec.nodeCount; node += 1) {
      const angle = -Math.PI * 0.8 + (node / Math.max(1, spec.nodeCount - 1)) * Math.PI * 1.6;
      const nodeRadius = radius * 0.78;
      const nx = Math.cos(angle) * nodeRadius;
      const ny = Math.sin(angle) * nodeRadius * 0.5;
      ctx.beginPath();
      ctx.arc(nx, ny, 2.6 + windup * 0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (protocol.enhanced && protocol.variantId) {
      const variant = enhancedProtocolVisualSpecFor(protocol.variantId);
      const markerCount = reducedEffects ? Math.min(2, variant.spokes) : variant.spokes;
      ctx.strokeStyle = protocolVisualCss(spec.accent, 0.62 + pulse * 0.28);
      ctx.lineWidth = 2.6;
      const markerRadius = radius * variant.scale;
      ctx.beginPath();
      ctx.ellipse(0, 2, markerRadius, markerRadius * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
      for (let spoke = 0; spoke < markerCount; spoke += 1) {
        const angle = variant.phase + spoke * (Math.PI * 2 / Math.max(1, markerCount)) + (reducedEffects ? 0 : state.time * 0.35);
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * markerRadius * 0.66, Math.sin(angle) * markerRadius * 0.31);
        ctx.lineTo(Math.cos(angle) * markerRadius, Math.sin(angle) * markerRadius * 0.48);
        ctx.stroke();
      }
      if (variant.marker === 'cross' || variant.marker === 'grid' || variant.marker === 'mesh') {
        ctx.beginPath();
        ctx.moveTo(-markerRadius * 0.58, -markerRadius * 0.25);
        ctx.lineTo(markerRadius * 0.58, markerRadius * 0.25);
        ctx.moveTo(markerRadius * 0.58, -markerRadius * 0.25);
        ctx.lineTo(-markerRadius * 0.58, markerRadius * 0.25);
        ctx.stroke();
      } else if (variant.marker === 'twin' || variant.marker === 'double') {
        ctx.beginPath();
        ctx.ellipse(0, 2, markerRadius * 0.72, markerRadius * 0.32, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  });

  ctx.restore();
}

function drawEnemyMutationPresentation(ctx: CanvasRenderingContext2D, state: SimState, enemy: Enemy, pos: Vec2, reducedEffects: boolean) {
  const presentation = resolveEnemyPresentation(enemy);
  const mutationCues = new Set(presentation.animation.filter(layer => layer.source === 'mutation').map(layer => layer.cue));
  const reinforced = mutationCues.has('core-braced');
  const mantle = mutationCues.has('mantle-settle');
  const hunter = mutationCues.has('hunter-ready');
  const redline = mutationCues.has('redline-tension');
  const countermass = mutationCues.has('countermass-ready');
  const relay = mutationCues.has('relay-ready');
  if (!reinforced && !mantle && !hunter && !redline && !countermass && !relay) return;

  const lead = presentation.vfx[0];
  const readability = lead && lead.source !== 'mutation' && lead.priority > 2 ? 0.3 : 1;
  const motion = reducedEffects ? 0 : 1;
  ctx.save();
  ctx.globalAlpha *= readability;

  if (reinforced) {
    const pulse = reducedEffects ? 0.78 : 0.72 + Math.sin(state.time * 3.1 + enemy.id) * 0.16;
    ctx.strokeStyle = `rgba(111,209,197,${0.36 + pulse * 0.26})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - 14, 26 + pulse * 3, 15 + pulse * 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(82,102,107,.9)';
    ctx.fillRect(pos.x - 24, pos.y - 32, 7, 35);
    ctx.fillRect(pos.x + 17, pos.y - 32, 7, 35);
  }

  if (mantle) {
    ctx.fillStyle = 'rgba(186,172,139,.88)';
    ctx.strokeStyle = 'rgba(239,198,132,.68)';
    for (const [dx, dy, w, h] of [[-25, -31, 16, 10], [9, -31, 16, 10], [-22, -14, 13, 9], [9, -14, 13, 9], [-8, -39, 16, 8]] as const) {
      ctx.fillRect(pos.x + dx, pos.y + dy, w, h);
      ctx.strokeRect(pos.x + dx, pos.y + dy, w, h);
    }
    const sparkCount = reducedEffects ? 2 : 4;
    ctx.fillStyle = 'rgba(255,185,105,.78)';
    for (let index = 0; index < sparkCount; index += 1) {
      const phase = state.time * (1.5 + index * 0.12) + enemy.id * 0.37 + index * 1.8;
      const sx = pos.x + Math.sin(phase * 1.7) * (22 + index * 3);
      const sy = pos.y - 7 + ((phase * 9) % 28) * motion;
      ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
    }
  }

  if (hunter) {
    const pulse = reducedEffects ? 0.82 : 0.78 + Math.sin(state.time * 7.1 + enemy.id * 0.61) * 0.14;
    ctx.strokeStyle = `rgba(126,229,228,${0.38 + pulse * 0.28})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - 31, 12 + pulse * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash(reducedEffects ? [] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(pos.x - 38 - pulse * 4, pos.y - 13);
    ctx.lineTo(pos.x - 14, pos.y - 13);
    ctx.moveTo(pos.x + 14, pos.y - 13);
    ctx.lineTo(pos.x + 38 + pulse * 4, pos.y - 13);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (redline) {
    const heat = reducedEffects ? 0.78 : 0.74 + Math.sin(state.time * 8.6 + enemy.id * 0.49) * 0.18;
    ctx.strokeStyle = `rgba(255,112,76,${0.42 + heat * 0.32})`;
    ctx.fillStyle = `rgba(120,49,39,${0.76 + heat * 0.14})`;
    ctx.lineWidth = 3;
    for (const x of [-14, 0, 14]) ctx.fillRect(pos.x + x - 3, pos.y - 38, 6, 34);
    ctx.beginPath();
    ctx.moveTo(pos.x - 18, pos.y - 31);
    ctx.lineTo(pos.x + 18, pos.y - 31);
    ctx.moveTo(pos.x - 18, pos.y - 14);
    ctx.lineTo(pos.x + 18, pos.y - 14);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - 23, 14 + heat * 2 * motion, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (countermass) {
    const swing = reducedEffects ? 0 : Math.sin(state.time * 2.4 + enemy.id * 0.37) * 4;
    ctx.strokeStyle = 'rgba(147,171,224,.66)';
    ctx.fillStyle = 'rgba(70,82,104,.92)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - 10, 34, 13, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (const side of [-1, 1]) {
      const px = pos.x + side * (31 + swing);
      ctx.beginPath();
      ctx.moveTo(pos.x + side * 10, pos.y - 10);
      ctx.lineTo(px, pos.y - 10);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, pos.y - 10, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (relay) {
    const snap = reducedEffects ? 0.76 : Math.max(0.18, Math.sin(state.time * 13.5 + enemy.id * 0.73) * 0.5 + 0.5);
    ctx.strokeStyle = `rgba(158,242,239,${0.34 + snap * 0.36})`;
    ctx.fillStyle = 'rgba(70,102,108,.92)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - 34, 11 + snap * 2 * motion, 0, Math.PI * 2);
    ctx.stroke();
    for (const x of [-13, 0, 13]) {
      ctx.beginPath();
      ctx.arc(pos.x + x, pos.y - 38 - (x === 0 ? 5 : 0), 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const snapCount = reducedEffects ? 1 : 2;
    for (let index = 0; index < snapCount; index += 1) {
      const side = index === 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(pos.x + side * 12, pos.y - 24);
      ctx.lineTo(pos.x + side * (29 + snap * 5), pos.y - 24);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawEnemyStatusPresentation(ctx: CanvasRenderingContext2D, state: SimState, enemy: Enemy, pos: Vec2, reducedEffects: boolean) {
  const presentation = resolveEnemyPresentation(enemy);
  const active = enemyStatusVisualIds.filter(id => enemy.statuses[id] > 0);
  if (active.length === 0) return;

  ctx.save();
  for (const id of active) {
    const spec = enemyStatusVisualSpecFor(id);
    const intensity = Math.min(1, 0.4 + enemy.statuses[id] * 0.6);
    const leading = presentation.vfx[0];
    const readability = leading && leading.source !== 'status' && leading.priority > spec.priority ? 0.28 : 1;
    const motion = reducedEffects ? 0 : 1;
    const pulse = reducedEffects ? 0.78 : 0.72 + Math.sin(state.time * (id === 'disrupted' ? 11 : id === 'marked' ? 6.2 : 4.2) + enemy.id * 0.47) * 0.16;
    const radius = (enemy.role === 'boss' ? 40 : enemy.role === 'elite' ? 31 : 26) * spec.scale;
    ctx.globalAlpha = readability;
    ctx.strokeStyle = statusVisualCss(spec.accent, 0.38 + intensity * 0.42);
    ctx.fillStyle = statusVisualCss(spec.primary, 0.38 + intensity * 0.34);
    ctx.lineWidth = spec.priority >= 4 ? 2.6 : 2;

    if (spec.signature === 'fracture') {
      const crackCount = reducedEffects ? 2 : 4;
      for (let index = 0; index < crackCount; index += 1) {
        const side = index % 2 === 0 ? -1 : 1;
        const y = pos.y - 38 + index * 10;
        ctx.beginPath();
        ctx.moveTo(pos.x + side * 10, y);
        ctx.lineTo(pos.x + side * (22 + index * 2), y + 5);
        ctx.lineTo(pos.x + side * (29 + index * 2), y - 1);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 10, radius * (0.78 + pulse * 0.08 * motion), -0.9, 0.9);
      ctx.stroke();
    } else if (spec.signature === 'jitter') {
      const jitter = Math.sin(state.time * 18 + enemy.id) * 4 * motion;
      ctx.setLineDash(reducedEffects ? [7, 6] : [4, 4]);
      ctx.strokeRect(pos.x - radius + jitter, pos.y - 42, radius * 2, 50);
      ctx.setLineDash([]);
      const arcCount = reducedEffects ? 2 : 4;
      for (let index = 0; index < arcCount; index += 1) {
        const side = index % 2 === 0 ? -1 : 1;
        const y = pos.y - 34 + index * 11;
        ctx.beginPath();
        ctx.moveTo(pos.x + side * 7, y);
        ctx.lineTo(pos.x + side * 17, y - 5);
        ctx.lineTo(pos.x + side * 28, y + 2);
        ctx.stroke();
      }
    } else if (spec.signature === 'reticle') {
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 18, radius * (0.78 + pulse * 0.06 * motion), 0, Math.PI * 2);
      ctx.stroke();
      for (const [dx, dy] of [[-radius, 0], [radius, 0], [0, -radius * 0.72], [0, radius * 0.72]] as const) {
        ctx.beginPath();
        ctx.moveTo(pos.x + dx * 0.68, pos.y - 18 + dy * 0.68);
        ctx.lineTo(pos.x + dx, pos.y - 18 + dy);
        ctx.stroke();
      }
    } else if (spec.signature === 'impact') {
      const kick = Math.sin(state.time * 20 + enemy.id) * 3 * motion;
      for (let index = 0; index < 3; index += 1) {
        const angle = -0.7 + index * 0.7;
        ctx.beginPath();
        ctx.moveTo(pos.x + kick, pos.y - 12);
        ctx.lineTo(pos.x + Math.cos(angle) * radius, pos.y - 12 + Math.sin(angle) * radius * 0.72);
        ctx.stroke();
      }
    } else if (spec.signature === 'arc') {
      const nodeCount = reducedEffects ? Math.min(3, spec.nodeCount) : spec.nodeCount;
      const nodes: Array<{ x: number; y: number }> = [];
      for (let index = 0; index < nodeCount; index += 1) {
        const angle = index * (Math.PI * 2 / nodeCount) + (reducedEffects ? 0 : state.time * 0.4);
        const node = { x: pos.x + Math.cos(angle) * radius, y: pos.y - 17 + Math.sin(angle) * radius * 0.48 };
        nodes.push(node);
        ctx.beginPath();
        ctx.arc(node.x, node.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let index = 0; index < nodes.length; index += 1) {
        const next = nodes[(index + 1) % nodes.length]!;
        const current = nodes[index]!;
        ctx.beginPath();
        ctx.moveTo(current.x, current.y);
        ctx.lineTo((current.x + next.x) / 2 + Math.sin(state.time * 9 + index) * 3 * motion, (current.y + next.y) / 2);
        ctx.lineTo(next.x, next.y);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y - 12, radius, radius * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
      const ventCount = reducedEffects ? 2 : 4;
      for (let index = 0; index < ventCount; index += 1) {
        const side = index % 2 === 0 ? -1 : 1;
        const offset = Math.floor(index / 2) * 10;
        ctx.beginPath();
        ctx.moveTo(pos.x + side * (12 + offset), pos.y - 34);
        ctx.lineTo(pos.x + side * (23 + offset), pos.y - 43 - pulse * 3 * motion);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawEnemySilhouette(ctx: CanvasRenderingContext2D, enemy: Enemy, pos: Vec2) {
  const fill = roleColors[enemy.role]; const stroke = enemy.statuses.marked > 0 ? '#d9e778' : '#e0a27b'; ctx.fillStyle = fill; ctx.strokeStyle = stroke;
  if (enemy.variant === 'shieldBoarder') { ctx.beginPath(); ctx.roundRect(pos.x - 22, pos.y - 34, 44, 55, 7); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#a9c9be'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(pos.x + 8, pos.y - 8, 32, -1.15, 1.15); ctx.stroke(); ctx.lineWidth = 1; return; }
  if (enemy.variant === 'tetherOperator') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 36); ctx.lineTo(pos.x + 20, pos.y - 8); ctx.lineTo(pos.x, pos.y + 24); ctx.lineTo(pos.x - 20, pos.y - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#91b9d2'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 7, 28, 0.2, 2.8); ctx.stroke(); return; }
  if (enemy.variant === 'droneCarrier') { ctx.beginPath(); ctx.roundRect(pos.x - 26, pos.y - 34, 52, 55, 8); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#a6c9bb'; for (const dx of [-32, 32]) { ctx.beginPath(); ctx.arc(pos.x + dx, pos.y - 9, 9, 0, Math.PI * 2); ctx.stroke(); } return; }
  if (enemy.variant === 'coverBreacher') { ctx.beginPath(); ctx.roundRect(pos.x - 27, pos.y - 35, 54, 58, 7); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d6a675'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(pos.x + 5, pos.y - 18); ctx.lineTo(pos.x + 39, pos.y - 4); ctx.stroke(); ctx.lineWidth = 1; return; }
  if (enemy.variant === 'marksman') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 36); ctx.lineTo(pos.x + 15, pos.y - 6); ctx.lineTo(pos.x + 9, pos.y + 22); ctx.lineTo(pos.x - 9, pos.y + 22); ctx.lineTo(pos.x - 15, pos.y - 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d6b38e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(pos.x + 5, pos.y - 18); ctx.lineTo(pos.x + 47, pos.y - 18); ctx.stroke(); ctx.lineWidth = 1; return; }
  if (enemy.variant === 'vacuumSaboteur') { ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 8, 25, 34, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#87aebc'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 18, 15, 0, Math.PI * 2); ctx.stroke(); return; }
  if (enemy.variant === 'repairDrone') { ctx.beginPath(); ctx.arc(pos.x, pos.y - 9, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#9ed0b8'; ctx.beginPath(); ctx.moveTo(pos.x - 8, pos.y - 9); ctx.lineTo(pos.x + 8, pos.y - 9); ctx.moveTo(pos.x, pos.y - 17); ctx.lineTo(pos.x, pos.y - 1); ctx.stroke(); return; }
  if (enemy.variant === 'gravitySpecialist') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 34); ctx.lineTo(pos.x + 20, pos.y - 6); ctx.lineTo(pos.x, pos.y + 23); ctx.lineTo(pos.x - 20, pos.y - 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#86b9d7'; ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 8, 33, 16, 0, 0, Math.PI * 2); ctx.stroke(); return; }
  if (enemy.variant === 'meleeExosuit') { ctx.beginPath(); ctx.roundRect(pos.x - 31, pos.y - 39, 62, 64, 9); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d0a277'; ctx.lineWidth = 4; ctx.strokeRect(pos.x - 38, pos.y - 24, 76, 34); ctx.lineWidth = 1; return; }
  if (enemy.variant === 'partitionRigger') { ctx.beginPath(); ctx.roundRect(pos.x - 23, pos.y - 35, 46, 58, 7); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d2bd83'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(pos.x - 31, pos.y - 24); ctx.lineTo(pos.x - 31, pos.y + 18); ctx.moveTo(pos.x + 31, pos.y - 24); ctx.lineTo(pos.x + 31, pos.y + 18); ctx.stroke(); ctx.lineWidth = 1; return; }
  if (enemy.variant === 'recoilBroker') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 36); ctx.lineTo(pos.x + 25, pos.y - 8); ctx.lineTo(pos.x + 13, pos.y + 24); ctx.lineTo(pos.x - 13, pos.y + 24); ctx.lineTo(pos.x - 25, pos.y - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#7fc2d6'; ctx.beginPath(); ctx.moveTo(pos.x - 34, pos.y - 4); ctx.lineTo(pos.x + 34, pos.y - 4); ctx.stroke(); return; }
  if (enemy.variant === 'siphonTech') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 35); ctx.lineTo(pos.x + 21, pos.y - 8); ctx.lineTo(pos.x, pos.y + 24); ctx.lineTo(pos.x - 21, pos.y - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#9b82cf'; for (const dx of [-25,25]) { ctx.beginPath(); ctx.arc(pos.x + dx, pos.y - 7, 8, 0, Math.PI * 2); ctx.stroke(); } return; }
  if (enemy.variant === 'purgeOrchestrator') { ctx.beginPath(); ctx.roundRect(pos.x - 24, pos.y - 35, 48, 58, 8); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#9bd7e5'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 11, 30, -1.1, 1.1); ctx.stroke(); return; }
  if (enemy.variant === 'custodyPorter') { ctx.beginPath(); ctx.roundRect(pos.x - 22, pos.y - 34, 44, 56, 7); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d1c078'; ctx.strokeRect(pos.x - 28, pos.y - 1, 18, 23); ctx.strokeRect(pos.x + 10, pos.y - 1, 18, 23); return; }
  if (enemy.variant === 'geometryTech') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 35); ctx.lineTo(pos.x + 22, pos.y - 8); ctx.lineTo(pos.x, pos.y + 24); ctx.lineTo(pos.x - 22, pos.y - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#c8b78c'; ctx.strokeRect(pos.x - 31, pos.y - 19, 62, 18); return; }
  if (enemy.variant === 'transferAdjudicator') { ctx.beginPath(); ctx.moveTo(pos.x - 43, pos.y - 36); ctx.lineTo(pos.x + 30, pos.y - 44); ctx.lineTo(pos.x + 47, pos.y + 8); ctx.lineTo(pos.x + 14, pos.y + 31); ctx.lineTo(pos.x - 34, pos.y + 22); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#88c9dc'; for (const dx of [-48,48]) { ctx.beginPath(); ctx.arc(pos.x + dx, pos.y - 5, 13, 0, Math.PI * 2); ctx.stroke(); } return; }
  if (enemy.variant === 'umbraMarshal') { ctx.beginPath(); ctx.roundRect(pos.x - 38, pos.y - 43, 76, 68, 10); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#9eddea'; ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 10, 50, 26, 0, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#1c2a2e'; ctx.fillRect(pos.x - 25, pos.y - 29, 50, 13); return; }
  if (enemy.variant === 'custodyDirector') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 47); ctx.lineTo(pos.x + 39, pos.y - 27); ctx.lineTo(pos.x + 46, pos.y + 11); ctx.lineTo(pos.x + 20, pos.y + 31); ctx.lineTo(pos.x - 20, pos.y + 31); ctx.lineTo(pos.x - 46, pos.y + 11); ctx.lineTo(pos.x - 39, pos.y - 27); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d2c49a'; ctx.beginPath(); ctx.moveTo(pos.x - 57, pos.y - 29); ctx.lineTo(pos.x + 57, pos.y - 29); ctx.moveTo(pos.x - 52, pos.y + 7); ctx.lineTo(pos.x + 52, pos.y + 7); ctx.stroke(); return; }
  if (enemy.variant === 'impulseRigger') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 36); ctx.lineTo(pos.x + 24, pos.y - 9); ctx.lineTo(pos.x + 12, pos.y + 24); ctx.lineTo(pos.x - 12, pos.y + 24); ctx.lineTo(pos.x - 24, pos.y - 9); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#8ac6d8'; for (const dx of [-28,28]) { ctx.beginPath(); ctx.arc(pos.x + dx, pos.y - 6, 9, 0, Math.PI * 2); ctx.stroke(); } return; }
  if (enemy.variant === 'boiloffTech') { ctx.beginPath(); ctx.roundRect(pos.x - 22, pos.y - 34, 44, 56, 8); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#9bd7e5'; ctx.beginPath(); ctx.moveTo(pos.x - 28, pos.y - 18); ctx.lineTo(pos.x + 28, pos.y - 18); ctx.moveTo(pos.x, pos.y - 28); ctx.lineTo(pos.x, pos.y + 12); ctx.stroke(); return; }
  if (enemy.variant === 'salvageThief') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 34); ctx.lineTo(pos.x + 19, pos.y - 8); ctx.lineTo(pos.x + 12, pos.y + 22); ctx.lineTo(pos.x - 12, pos.y + 22); ctx.lineTo(pos.x - 19, pos.y - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#c8bc7a'; ctx.strokeRect(pos.x - 19, pos.y - 3, 15, 20); return; }
  if (enemy.variant === 'pressureBroker') { ctx.beginPath(); ctx.moveTo(pos.x - 34, pos.y - 36); ctx.lineTo(pos.x + 24, pos.y - 42); ctx.lineTo(pos.x + 38, pos.y + 8); ctx.lineTo(pos.x + 8, pos.y + 29); ctx.lineTo(pos.x - 31, pos.y + 17); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#8ac3d2'; ctx.beginPath(); ctx.arc(pos.x + 4, pos.y - 8, 46, -1.2, 1.15); ctx.stroke(); return; }
  if (enemy.variant === 'bondArbiter') { ctx.beginPath(); ctx.roundRect(pos.x - 42, pos.y - 44, 84, 67, 8); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d0bd8e'; ctx.strokeRect(pos.x - 49, pos.y - 25, 98, 25); ctx.beginPath(); ctx.moveTo(pos.x - 32, pos.y + 26); ctx.lineTo(pos.x + 32, pos.y + 26); ctx.stroke(); return; }
  if (enemy.variant === 'forgeChorus') { for (const offset of [-28, 0, 28]) { ctx.beginPath(); ctx.arc(pos.x + offset, pos.y - 10 + Math.abs(offset) * 0.2, offset === 0 ? 23 : 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); } ctx.strokeStyle = '#89d8ca'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 8, 58, 0, Math.PI * 2); ctx.stroke(); return; }
  if (enemy.variant === 'cascadeCustodian') { ctx.beginPath(); ctx.moveTo(pos.x - 38, pos.y - 38); ctx.lineTo(pos.x + 38, pos.y - 38); ctx.lineTo(pos.x + 49, pos.y - 5); ctx.lineTo(pos.x + 29, pos.y + 30); ctx.lineTo(pos.x - 29, pos.y + 30); ctx.lineTo(pos.x - 49, pos.y - 5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#a8d2c7'; for (const radius of [24, 42, 58]) { ctx.beginPath(); ctx.arc(pos.x, pos.y - 8, radius, 0, Math.PI * 2); ctx.stroke(); } ctx.fillStyle = '#17211f'; ctx.fillRect(pos.x - 24, pos.y - 17, 48, 18); return; }
  if (enemy.variant === 'latticeCustodian') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 46); ctx.lineTo(pos.x + 34, pos.y - 28); ctx.lineTo(pos.x + 42, pos.y + 10); ctx.lineTo(pos.x + 18, pos.y + 31); ctx.lineTo(pos.x - 18, pos.y + 31); ctx.lineTo(pos.x - 42, pos.y + 10); ctx.lineTo(pos.x - 34, pos.y - 28); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#adc8c4'; ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 8, 58, 28, 0, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(pos.x - 50, pos.y - 30); ctx.lineTo(pos.x + 50, pos.y - 30); ctx.stroke(); return; }
  if (enemy.variant === 'meridianCommander') { ctx.beginPath(); ctx.roundRect(pos.x - 36, pos.y - 42, 72, 62, 10); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#27302e'; ctx.fillRect(pos.x - 30, pos.y - 31, 60, 11); ctx.strokeStyle = '#a9c4ba'; ctx.strokeRect(pos.x - 43, pos.y - 21, 86, 19); return; }
  if (enemy.variant === 'salvageCaptain') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 42); ctx.lineTo(pos.x + 25, pos.y - 14); ctx.lineTo(pos.x + 18, pos.y + 24); ctx.lineTo(pos.x - 18, pos.y + 24); ctx.lineTo(pos.x - 25, pos.y - 14); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d7b47a'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 8, 45, -0.8, 0.8); ctx.stroke(); return; }
  if (enemy.variant === 'yardmind') { ctx.beginPath(); ctx.moveTo(pos.x - 42, pos.y - 30); ctx.lineTo(pos.x + 42, pos.y - 30); ctx.lineTo(pos.x + 50, pos.y); ctx.lineTo(pos.x + 25, pos.y + 30); ctx.lineTo(pos.x - 25, pos.y + 30); ctx.lineTo(pos.x - 50, pos.y); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#1b2725'; ctx.fillRect(pos.x - 31, pos.y - 17, 62, 34); ctx.strokeStyle = '#8ed1c8'; ctx.beginPath(); ctx.arc(pos.x, pos.y, 12, 0, Math.PI * 2); ctx.stroke(); return; }
  if (enemy.variant === 'maintenanceDrone' || enemy.variant === 'gravityDrone') { ctx.beginPath(); ctx.arc(pos.x, pos.y - 9, enemy.role === 'elite' ? 22 : 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.strokeStyle = enemy.variant === 'gravityDrone' ? '#8fbfd2' : '#b5d7c3'; ctx.beginPath(); ctx.moveTo(pos.x - 28, pos.y - 9); ctx.lineTo(pos.x + 28, pos.y - 9); ctx.stroke(); return; }
  if (enemy.variant === 'barricadeTrooper') { ctx.beginPath(); ctx.roundRect(pos.x - 24, pos.y - 34, 48, 54, 7); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#9bb4aa'; ctx.strokeRect(pos.x - 31, pos.y - 20, 62, 28); return; }
  if (enemy.variant === 'tetherRigger') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 35); ctx.lineTo(pos.x + 21, pos.y - 8); ctx.lineTo(pos.x, pos.y + 24); ctx.lineTo(pos.x - 21, pos.y - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = '#d7b47a'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 8, 31, -1.1, 1.1); ctx.stroke(); return; }
  if (enemy.variant === 'foundryMarshal') { ctx.beginPath(); ctx.moveTo(pos.x - 30, pos.y - 38); ctx.lineTo(pos.x + 30, pos.y - 38); ctx.lineTo(pos.x + 38, pos.y - 8); ctx.lineTo(pos.x + 24, pos.y + 22); ctx.lineTo(pos.x - 24, pos.y + 22); ctx.lineTo(pos.x - 38, pos.y - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#25211d'; ctx.fillRect(pos.x - 20, pos.y - 28, 40, 9); ctx.fillStyle = '#d58d55'; ctx.fillRect(pos.x - 13, pos.y - 24, 26, 3); return; }
  if (enemy.role === 'boss') { ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 12, 30, 37, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.strokeStyle = 'rgba(225,129,104,.55)'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 12, 38, 0, Math.PI * 2); ctx.stroke(); return; }
  if (enemy.variant === 'anchorEngineer' || enemy.role === 'elite') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 38); ctx.lineTo(pos.x + 25, pos.y - 22); ctx.lineTo(pos.x + 22, pos.y + 14); ctx.lineTo(pos.x, pos.y + 28); ctx.lineTo(pos.x - 22, pos.y + 14); ctx.lineTo(pos.x - 25, pos.y - 22); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#1f171f'; ctx.fillRect(pos.x - 15, pos.y - 19, 30, 7); return; }
  if (enemy.role === 'suppressor') { ctx.beginPath(); ctx.roundRect(pos.x - 23, pos.y - 31, 46, 42, 8); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#231a17'; ctx.fillRect(pos.x - 28, pos.y - 18, 56, 6); return; }
  if (enemy.role === 'technician') { ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 35); ctx.lineTo(pos.x + 21, pos.y - 10); ctx.lineTo(pos.x, pos.y + 24); ctx.lineTo(pos.x - 21, pos.y - 10); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#21192b'; ctx.fillRect(pos.x - 9, pos.y - 17, 18, 7); return; }
  ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 34); ctx.lineTo(pos.x + 20, pos.y - 14); ctx.lineTo(pos.x + 15, pos.y + 22); ctx.lineTo(pos.x - 15, pos.y + 22); ctx.lineTo(pos.x - 20, pos.y - 14); ctx.closePath(); ctx.fill(); ctx.stroke();
  if (enemy.variant === 'vectorSkirmisher') { ctx.strokeStyle = '#d8b081'; ctx.beginPath(); ctx.moveTo(pos.x - 25, pos.y + 20); ctx.lineTo(pos.x - 34, pos.y + 28); ctx.moveTo(pos.x + 25, pos.y + 20); ctx.lineTo(pos.x + 34, pos.y + 28); ctx.stroke(); }
}

function drawOperatorStatusPresentation(ctx: CanvasRenderingContext2D, state: SimState, pos: Vec2, reducedEffects: boolean) {
  const player = state.player;
  const sector = getPlayerSector(state);
  const active = resolvePlayerStatusVisuals({
    heat: player.weaponHeat[player.currentWeapon] ?? 0,
    disrupted: player.disrupted,
    vacuumExposure: player.vacuumExposure,
    pressureState: sector.pressureState,
    pressure: sector.pressure,
  });
  if (active.length === 0) return;

  ctx.save();
  active.forEach((entry, index) => {
    const spec = playerStatusVisualSpecFor(entry.id);
    const motion = reducedEffects ? 0 : 1;
    const pulse = reducedEffects ? 0.8 : 0.76 + Math.sin(state.time * (entry.id === 'disrupted' ? 12 : entry.id === 'thermal' ? 7.5 : 4.2) + index) * 0.16;
    const radius = 30 + index * 6;
    ctx.strokeStyle = statusVisualCss(spec.accent, 0.34 + entry.intensity * 0.44);
    ctx.fillStyle = statusVisualCss(spec.primary, 0.2 + entry.intensity * 0.28);
    ctx.lineWidth = entry.priority >= 4 ? 2.5 : 2;

    if (spec.signature === 'heat') {
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 14, radius * (0.9 + pulse * 0.08 * motion), Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(pos.x + side * 14, pos.y - 35);
        ctx.lineTo(pos.x + side * (22 + pulse * 3 * motion), pos.y - 48);
        ctx.stroke();
      }
    } else if (spec.signature === 'jitter') {
      const jitter = Math.sin(state.time * 20) * 3 * motion;
      ctx.setLineDash(reducedEffects ? [7, 6] : [4, 3]);
      ctx.strokeRect(pos.x - 26 + jitter, pos.y - 48, 52, 58);
      ctx.setLineDash([]);
    } else if (spec.signature === 'pressure') {
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y - 12, radius, radius * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pos.x - 22, pos.y - 29);
      ctx.lineTo(pos.x - 34 - pulse * 4 * motion, pos.y - 38);
      ctx.moveTo(pos.x + 22, pos.y - 29);
      ctx.lineTo(pos.x + 34 + pulse * 4 * motion, pos.y - 38);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y - 12, radius + 4, (radius + 4) * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      const streamCount = reducedEffects ? 2 : 4;
      for (let stream = 0; stream < streamCount; stream += 1) {
        const side = stream % 2 === 0 ? -1 : 1;
        const height = 34 + Math.floor(stream / 2) * 8;
        ctx.beginPath();
        ctx.moveTo(pos.x + side * (10 + stream * 3), pos.y - 31);
        ctx.lineTo(pos.x + side * (27 + stream * 3), pos.y - height - pulse * 4 * motion);
        ctx.stroke();
      }
    }
  });
  ctx.restore();
}

function drawOperatorSilhouette(ctx: CanvasRenderingContext2D, state: SimState, pos: Vec2, faction: EquipmentFaction | null) {
  const player = state.player;
  const disruptedStroke = player.disrupted > 0 ? '#b78bd0' : null;
  const fill = player.dead ? '#573d3a' : player.invulnerable > 0 ? '#e6f5ce' : faction === 'meridian' ? '#7896a7' : faction === 'heliostat' ? '#b88458' : faction === 'longarc' ? '#8e9672' : '#83b2a5';
  ctx.strokeStyle = disruptedStroke ?? (faction === 'meridian' ? '#b5cbd7' : faction === 'heliostat' ? '#e5c08d' : faction === 'longarc' ? '#c8c99d' : '#d3e5dd');
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (faction === 'meridian') {
    ctx.moveTo(pos.x, pos.y - 40); ctx.lineTo(pos.x + 23, pos.y - 28); ctx.lineTo(pos.x + 22, pos.y + 12); ctx.lineTo(pos.x + 10, pos.y + 27); ctx.lineTo(pos.x - 10, pos.y + 27); ctx.lineTo(pos.x - 22, pos.y + 12); ctx.lineTo(pos.x - 23, pos.y - 28);
  } else if (faction === 'heliostat') {
    ctx.moveTo(pos.x, pos.y - 43); ctx.lineTo(pos.x + 16, pos.y - 25); ctx.lineTo(pos.x + 12, pos.y + 17); ctx.lineTo(pos.x + 6, pos.y + 28); ctx.lineTo(pos.x - 6, pos.y + 28); ctx.lineTo(pos.x - 12, pos.y + 17); ctx.lineTo(pos.x - 16, pos.y - 25);
  } else if (faction === 'longarc') {
    ctx.moveTo(pos.x - 2, pos.y - 40); ctx.lineTo(pos.x + 19, pos.y - 21); ctx.lineTo(pos.x + 14, pos.y + 20); ctx.lineTo(pos.x + 5, pos.y + 27); ctx.lineTo(pos.x - 11, pos.y + 23); ctx.lineTo(pos.x - 19, pos.y + 7); ctx.lineTo(pos.x - 16, pos.y - 27);
  } else {
    ctx.moveTo(pos.x, pos.y - 40); ctx.lineTo(pos.x + 18, pos.y - 25); ctx.lineTo(pos.x + 15, pos.y + 13); ctx.lineTo(pos.x + 8, pos.y + 25); ctx.lineTo(pos.x - 8, pos.y + 25); ctx.lineTo(pos.x - 15, pos.y + 13); ctx.lineTo(pos.x - 18, pos.y - 25);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#18211f'; ctx.fillRect(pos.x - 12, pos.y - 27, 24, 8);
  if (faction === 'meridian') { ctx.fillStyle = '#405765'; ctx.fillRect(pos.x - 26, pos.y - 13, 8, 29); ctx.fillRect(pos.x + 18, pos.y - 13, 8, 29); }
  else if (faction === 'heliostat') { ctx.strokeStyle = '#d7a75e'; ctx.beginPath(); ctx.moveTo(pos.x - 18, pos.y - 8); ctx.lineTo(pos.x - 27, pos.y + 11); ctx.moveTo(pos.x + 18, pos.y - 8); ctx.lineTo(pos.x + 27, pos.y + 11); ctx.stroke(); }
  else if (faction === 'longarc') { ctx.fillStyle = '#596044'; ctx.fillRect(pos.x - 24, pos.y - 12, 9, 25); ctx.strokeStyle = '#c4b476'; ctx.beginPath(); ctx.moveTo(pos.x + 16, pos.y - 4); ctx.lineTo(pos.x + 25, pos.y + 16); ctx.stroke(); }
  else { ctx.fillStyle = '#536f68'; ctx.fillRect(pos.x - 22, pos.y - 10, 7, 25); }
  const variantPresentation = weaponVariantPresentation(state.weapons[player.currentWeapon].variantId);
  const baseWeaponLength = player.currentWeapon === 'rail' ? 34 : player.currentWeapon === 'breacher' ? 26 : 30;
  const weaponLength = baseWeaponLength * (variantPresentation?.silhouetteScaleX ?? 1);
  ctx.strokeStyle = player.currentWeapon === 'rail' ? '#9ec8d7' : player.currentWeapon === 'breacher' ? '#c9a178' : '#9fbba8';
  ctx.lineWidth = player.currentWeapon === 'rail' ? 5 : 4;
  ctx.beginPath(); ctx.moveTo(pos.x + 10, pos.y - 14); ctx.lineTo(pos.x + 10 + player.aim.x * weaponLength, pos.y - 14 + player.aim.y * weaponLength * 0.55); ctx.stroke(); ctx.lineWidth = 1;
}

function renderGame(ctx: CanvasRenderingContext2D, state: SimState, width: number, height: number, quality: number, mission: Contract, mobileTargetId: number | null, operatorFaction: EquipmentFaction | null, reducedTargetMotion: boolean, compactLayout: boolean, lifecycleMemory: Map<number, CanvasEnemyLifecycleMemory>) {
  const p = state.player; ctx.clearRect(0, 0, width, height); const bg = ctx.createLinearGradient(0, 0, 0, height); if (mission.location === 'damaged-vessel') { bg.addColorStop(0, '#0d1118'); bg.addColorStop(1, '#030506'); } else if (mission.location === 'asteroid-refinery') { bg.addColorStop(0, '#151009'); bg.addColorStop(1, '#050504'); } else if (mission.location === 'spin-habitat') { bg.addColorStop(0, '#0a1719'); bg.addColorStop(1, '#030708'); } else if (mission.location === 'jovian-harvester') { bg.addColorStop(0, '#1c120a'); bg.addColorStop(1, '#060403'); } else if (mission.location === 'ice-mine') { bg.addColorStop(0, '#0b1820'); bg.addColorStop(1, '#030608'); } else if (mission.location === 'solar-yard') { bg.addColorStop(0, '#201108'); bg.addColorStop(1, '#070403'); } else if (mission.location === 'lattice-annex') { bg.addColorStop(0, '#111718'); bg.addColorStop(1, '#030506'); } else if (mission.location === 'momentum-exchange') { bg.addColorStop(0, '#07151c'); bg.addColorStop(1, '#020507'); } else if (mission.location === 'cryo-reserve') { bg.addColorStop(0, '#07131a'); bg.addColorStop(1, '#020507'); } else if (mission.location === 'parallax-array') { bg.addColorStop(0, '#0d0a18'); bg.addColorStop(1, '#030207'); } else { bg.addColorStop(0, '#071010'); bg.addColorStop(1, '#030606'); } ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height); const camX = p.x; const camY = p.y; const world = getWorldSize(); const center = project(world.w / 2, world.h / 2, camX, camY, width, height); drawDiamond(ctx, center.x, center.y, world.w * 1.45, world.h * 0.78, '#101716', '#263431');
  ctx.lineWidth = 1; for (let x = 100; x < world.w; x += 120) { const a = project(x, 160, camX, camY, width, height); const b = project(x, 920, camX, camY, width, height); ctx.strokeStyle = 'rgba(97,130,122,.09)'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } for (let y = 160; y < 930; y += 110) { const a = project(80, y, camX, camY, width, height); const b = project(2240, y, camX, camY, width, height); ctx.strokeStyle = 'rgba(97,130,122,.09)'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  renderLocationScenery(ctx, mission, camX, camY, width, height);
  for (const sector of state.sectors) { const c = project(sector.x + sector.w / 2, sector.y + sector.h / 2, camX, camY, width, height); const tint = sector.pressureState === 'decompressing' ? 'rgba(150,75,48,.1)' : sector.pressureState === 'vacuum' ? 'rgba(77,91,108,.08)' : sector.pressureState === 'leaking' ? 'rgba(143,96,58,.06)' : 'rgba(74,128,112,.025)'; drawDiamond(ctx, c.x, c.y, sector.w * 1.43, sector.h * 0.77, tint, 'rgba(121,158,148,.07)'); ctx.fillStyle = sector.pressureState === 'decompressing' ? 'rgba(240,132,94,.7)' : sector.pressureState === 'vacuum' ? 'rgba(153,177,190,.52)' : 'rgba(121,158,148,.28)'; ctx.font = '10px ui-monospace, monospace'; ctx.fillText(`${sector.id} // ${sector.label} // ${sector.pressureState.toUpperCase()} ${(sector.pressure * 100).toFixed(0)}% // ${sector.gravity.toFixed(2)}G`, c.x - 165, c.y - 92); }
  renderPressureFlow(ctx, state, camX, camY, width, height, quality);
  for (const object of state.objects) { drawObject(ctx, object, camX, camY, width, height); drawObjectiveMarker(ctx, state, mission, object, camX, camY, width, height, state.time); }
  for (const hazard of state.hazards) { if (!hazard.active) continue; const pos = project(hazard.x, hazard.y, camX, camY, width, height); const presentation = hazardWorldPresentation(hazard.kind); const pulse = 0.76 + Math.sin(state.time * presentation.pulseHz) * 0.14; const color = `#${presentation.color.toString(16).padStart(6, '0')}`; ctx.save(); ctx.globalAlpha = pulse; ctx.setLineDash(hazard.kind === 'shockGrid' ? [5, 5] : hazard.kind === 'vectorWash' ? [12, 5] : [9, 7]); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(pos.x, pos.y, hazard.radius * 1.35 * presentation.scaleX, hazard.radius * 0.72 * presentation.scaleZ, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); drawGroundLootShape(ctx, presentation.shape, pos.x, pos.y - 8, Math.max(5, Math.min(10, hazard.radius * 0.14))); ctx.restore(); ctx.lineWidth = 1; }
  for (const drop of state.groundLoot) {
    if (!drop.active || drop.collected) continue;
    const pos = project(drop.x, drop.y, camX, camY, width, height);
    const presentation = groundLootPresentation(drop.rarity);
    const color = `#${presentation.color.toString(16).padStart(6, '0')}`;
    const pulse = 0.88 + Math.sin(state.time * 7 + drop.enemyId) * 0.12;
    const markerSize = 7 * presentation.markerScale;
    const ringRadius = 10 * presentation.ringScale;
    const beaconHeight = 26 + 24 * presentation.beaconScale;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.5 + presentation.rank * 0.5;
    ctx.globalAlpha = 0.34 + presentation.rank * 0.08;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y - 13);
    ctx.lineTo(pos.x, pos.y - beaconHeight);
    ctx.stroke();
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - 8, ringRadius, 0, Math.PI * 2);
    ctx.stroke();
    drawGroundLootShape(ctx, presentation.shape, pos.x, pos.y - 22, markerSize);
    ctx.restore();
    if (presentation.rank >= 2) {
      ctx.fillStyle = 'rgba(5,8,9,.88)';
      ctx.fillRect(pos.x - 54, pos.y - beaconHeight - 13, 108, 14);
      ctx.fillStyle = color;
      ctx.font = '900 7px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(presentation.label, pos.x, pos.y - beaconHeight - 3);
      ctx.textAlign = 'left';
    }
  }
  if (quality > 0.65) for (const debris of state.debris) { if (!debris.active) continue; const pos = project(debris.x, debris.y, camX, camY, width, height); ctx.fillStyle = '#66736f'; ctx.beginPath(); ctx.arc(pos.x, pos.y - 8, debris.radius, 0, Math.PI * 2); ctx.fill(); }
  for (const projectile of state.projectiles) { if (!projectile.active) continue; const pos = project(projectile.x, projectile.y, camX, camY, width, height); const playerShot = projectile.owner === 'player'; ctx.fillStyle = playerShot ? projectile.weapon === 'rail' ? '#b9e8ff' : projectile.weapon === 'breacher' ? '#ffddb3' : '#d9f3c6' : '#ef8a6e'; if (quality > 0.7) { ctx.shadowBlur = 10; ctx.shadowColor = ctx.fillStyle; } ctx.beginPath(); ctx.arc(pos.x, pos.y - 12, projectile.radius + 1, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; }
  for (const effect of state.effects) { if (!effect.active) continue; const pos = project(effect.x, effect.y, camX, camY, width, height); const progress = 1 - effect.life / Math.max(0.01, effect.maxLife); const radius = effect.radius * (0.4 + progress * 0.8); ctx.strokeStyle = effect.kind === 'arc' ? `rgba(132,202,235,${1 - progress})` : effect.kind === 'breach' ? `rgba(240,125,77,${1 - progress})` : effect.kind === 'mark' ? `rgba(208,224,122,${1 - progress})` : `rgba(194,221,211,${0.72 * (1 - progress)})`; ctx.lineWidth = effect.kind === 'arc' ? 3 : 2; ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 10, radius * 1.35, radius * 0.72, 0, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
  for (const enemy of state.enemies) { if (!enemy.active) continue; const pos = project(enemy.x, enemy.y, camX, camY, width, height); if (enemy.variant === 'tetherOperator' && !enemy.dead) { const tether = state.objects.find(object => object.id.startsWith('enemy-tether') && object.active && object.label.endsWith(`#${enemy.id}`)); if (tether) { const tetherPos = project(tether.x + tether.w / 2, tether.y + tether.h / 2, camX, camY, width, height); ctx.strokeStyle = 'rgba(112,181,214,.7)'; ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.moveTo(pos.x, pos.y - 10); ctx.lineTo(tetherPos.x, tetherPos.y - 8); ctx.stroke(); ctx.setLineDash([]); } } if (!enemy.dead && enemy.id === mobileTargetId) drawMobileTargetLock(ctx, enemy, pos, state.time, reducedTargetMotion); if (enemy.dead) {
      ctx.save();
      ctx.globalAlpha = 0.32 + enemy.deathT * 0.28;
      drawEnemyProtocolPresentation(ctx, state, enemy, pos, true);
      drawEnemyMutationPresentation(ctx, state, enemy, pos, true);
      const side = enemy.id % 2 === 0 ? 1 : -1;
      ctx.translate(pos.x, pos.y - 10);
      ctx.rotate(side * (0.72 + (1 - Math.min(1, enemy.deathT / 0.8)) * 0.28));
      ctx.fillStyle = roleColors[enemy.role];
      ctx.strokeStyle = 'rgba(215,166,145,.44)';
      ctx.lineWidth = 2;
      const bodyWidth = enemy.role === 'boss' ? 38 : enemy.role === 'elite' ? 30 : 26;
      const bodyHeight = enemy.role === 'boss' ? 42 : 34;
      ctx.fillRect(-bodyWidth / 2, -bodyHeight / 2, bodyWidth, bodyHeight);
      ctx.strokeRect(-bodyWidth / 2, -bodyHeight / 2, bodyWidth, bodyHeight);
      ctx.beginPath();
      ctx.arc(0, -bodyHeight / 2 - 8, enemy.role === 'boss' ? 10 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      drawEnemyLifecyclePresentation(ctx, state, enemy, pos, reducedTargetMotion, lifecycleMemory);
      continue;
    }
    if ((enemy.combatClass === 'enhanced' || enemy.combatClass === 'elite') && enemy.statuses.disrupted <= 0) { ctx.strokeStyle = enemy.combatClass === 'elite' ? 'rgba(207,107,139,.42)' : 'rgba(126,177,196,.32)'; ctx.setLineDash(enemy.combatClass === 'enhanced' ? [7, 5] : []); ctx.beginPath(); ctx.ellipse(pos.x, pos.y, enemy.combatClass === 'elite' ? 96 : 78, enemy.combatClass === 'elite' ? 48 : 39, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    if (enemy.protocolPulse > 0) { ctx.strokeStyle = `rgba(198,221,168,${Math.min(0.8, enemy.protocolPulse * 0.62)})`; ctx.beginPath(); ctx.ellipse(pos.x, pos.y - 8, 54 + enemy.protocolPulse * 10, 28 + enemy.protocolPulse * 5, 0, 0, Math.PI * 2); ctx.stroke(); }
    drawEnemyProtocolPresentation(ctx, state, enemy, pos, reducedTargetMotion);
    drawEnemyMutationPresentation(ctx, state, enemy, pos, reducedTargetMotion);
    drawEnemySilhouette(ctx, enemy, pos);
    drawEnemyStatusPresentation(ctx, state, enemy, pos, reducedTargetMotion);
    drawEnemyLifecyclePresentation(ctx, state, enemy, pos, reducedTargetMotion, lifecycleMemory);
    if (enemy.telegraph > 0) drawEnemyTelegraph(ctx, state, enemy, pos, camX, camY, width, height);
    const hudReadability = resolveEnemyHudReadability(enemy, compactLayout, enemy.id === mobileTargetId);
    const hpWidth = enemy.role === 'boss' ? 96 : enemy.role === 'elite' ? 66 : 54;
    const hpPct = enemy.hp / enemy.maxHp;
    const armorPct = enemy.maxArmor > 0 ? enemy.armor / enemy.maxArmor : 0;
    const healthY = pos.y - 54;
    if (hudReadability.showHealthBar) {
      ctx.fillStyle = 'rgba(8,11,12,.94)'; ctx.fillRect(pos.x - hpWidth / 2 - 1, healthY - 1, hpWidth + 2, 9);
      ctx.fillStyle = enemy.armor <= 0 && enemy.maxArmor > 0 ? '#ff8069' : '#dc6758'; ctx.fillRect(pos.x - hpWidth / 2, healthY, hpWidth * hpPct, 7);
      ctx.strokeStyle = 'rgba(239,244,242,.34)'; ctx.strokeRect(pos.x - hpWidth / 2 - .5, healthY - .5, hpWidth + 1, 8);
      if (enemy.armor > 0) { ctx.fillStyle = 'rgba(8,11,12,.94)'; ctx.fillRect(pos.x - hpWidth / 2 - 1, pos.y - 63, hpWidth + 2, 6); ctx.fillStyle = '#72bde2'; ctx.fillRect(pos.x - hpWidth / 2, pos.y - 62, hpWidth * armorPct, 4); }
    }
    const statuses = hudReadability.showStatusText ? getStatusLabels(enemy) : [];
    if (statuses.length > 0) { ctx.font = '8px ui-monospace, monospace'; ctx.fillStyle = '#d6e0bb'; ctx.textAlign = 'center'; ctx.fillText(statuses.slice(0, 2).join(' · '), pos.x, pos.y - 66); ctx.textAlign = 'left'; }
    const roleTag = hudReadability.showRoleTag ? tacticalRoleTag(enemy) : '';
    const classTag = hudReadability.showClassTag && (enemy.combatClass === 'enhanced' || enemy.combatClass === 'elite') ? `${combatClassLabel(enemy.combatClass)} // ${enemy.label.toUpperCase()}` : '';
    const protocols = hudReadability.showModifierTag ? [mutationTag(enemy), protocolTag(enemy)].filter(Boolean).join(' // ') : '';
    const tagY = pos.y - (statuses.length > 0 ? 76 : 67);
    if (roleTag) { ctx.font = '800 7px ui-monospace, monospace'; ctx.fillStyle = '#a9bbb5'; ctx.textAlign = 'center'; ctx.fillText(roleTag, pos.x, tagY); ctx.textAlign = 'left'; }
    if (classTag) { ctx.font = '800 7px ui-monospace, monospace'; ctx.fillStyle = enemy.combatClass === 'elite' ? '#e3a8ba' : '#a8ccd5'; ctx.textAlign = 'center'; ctx.fillText(classTag, pos.x, tagY - (roleTag ? 10 : 0)); ctx.textAlign = 'left'; }
    if (protocols) { ctx.font = '700 7px ui-monospace, monospace'; ctx.fillStyle = '#c8d8a5'; ctx.textAlign = 'center'; ctx.fillText(protocols, pos.x, tagY - (roleTag ? 20 : 10) - (classTag ? 10 : 0)); ctx.textAlign = 'left'; }
    if (hudReadability.showBossPattern && enemy.role === 'boss' && enemy.bossPattern !== 'none') { ctx.font = '9px ui-monospace, monospace'; ctx.fillStyle = '#f1b49c'; ctx.textAlign = 'center'; ctx.fillText(enemy.bossPattern.toUpperCase(), pos.x, pos.y - 78); ctx.textAlign = 'left'; }
  }
  for (const popup of state.damageNumbers) {
    if (!popup.active) continue;
    const progress = 1 - popup.life / Math.max(0.01, popup.maxLife);
    const pos = project(popup.x, popup.y, camX, camY, width, height);
    const fade = Math.max(0, Math.min(1, 1 - Math.max(0, progress - 0.55) / 0.45));
    const heavy = popup.kind === 'heavy';
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${heavy ? 22 : 18}px ui-monospace, monospace`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = heavy ? 5 : 4;
    ctx.strokeStyle = 'rgba(3,6,7,.92)';
    const label = String(Math.max(1, Math.round(popup.value)));
    const y = pos.y - 76 - progress * 34;
    ctx.strokeText(label, pos.x, y);
    ctx.fillStyle = popup.kind === 'armor' ? '#8ee8ff' : heavy ? '#ffd27a' : '#fff0dc';
    ctx.fillText(label, pos.x, y);
    ctx.restore();
  }
  const playerPos = project(p.x, p.y, camX, camY, width, height); const aimEnd = project(p.x + p.aim.x * 96, p.y + p.aim.y * 96, camX, camY, width, height); ctx.strokeStyle = '#b5d6ca'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(playerPos.x, playerPos.y - 18); ctx.lineTo(aimEnd.x, aimEnd.y - 18); ctx.stroke(); ctx.lineWidth = 1; drawOperatorSilhouette(ctx, state, playerPos, operatorFaction);
  drawOperatorStatusPresentation(ctx, state, playerPos, reducedTargetMotion);
  if (state.weaponFlash > 0) { const handling = weaponHandlingProfiles[p.currentWeapon]; const variantPresentation = weaponVariantPresentation(state.weapons[p.currentWeapon].variantId); const flash = Math.min(1, state.weaponFlash * 8); ctx.save(); ctx.fillStyle = p.currentWeapon === 'rail' ? '#b8edff' : p.currentWeapon === 'breacher' ? '#fff1c7' : '#efffc7'; if (quality > 0.7) { ctx.shadowBlur = 18 + handling.cameraKick * 2; ctx.shadowColor = ctx.fillStyle; } ctx.translate(aimEnd.x, aimEnd.y - 18); ctx.rotate(Math.atan2(p.aim.y, p.aim.x)); ctx.beginPath(); ctx.ellipse(0, 0, (6 + flash * 5) * handling.muzzleLength * (variantPresentation?.muzzleLengthMul ?? 1), (5 + flash * 2) * handling.muzzleWidth * (variantPresentation?.muzzleWidthMul ?? 1), 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
  if (state.pulse > 0) { const radius = (0.36 - state.pulse) / 0.36 * 285; ctx.strokeStyle = `rgba(139,220,205,${state.pulse / 0.36})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(playerPos.x, playerPos.y - 10, radius * 1.4, radius * 0.76, 0, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
  if (mission.location === 'solar-yard' && state.time >= 10 && state.time < 18 && !state.objects.find(object => object.id === 'solar-shutter')?.exposed) { const pulse = 0.035 + Math.sin(state.time * 5) * 0.012; ctx.fillStyle = `rgba(245,142,62,${pulse})`; ctx.fillRect(0, 0, width, height); }
  if (mission.conditions.includes('low-visibility')) { ctx.fillStyle = 'rgba(9,12,12,.16)'; ctx.fillRect(0, 0, width, height); }
}

function hudFrom(state: SimState): HudState { const sector = getPlayerSector(state); const p = state.player; const boss = getBoss(state); const context = getContextAction(state); const squadRemaining = getSquadRemaining(state); const classStatus = getClassMechanicStatus(state); return { classId: classStatus.id, classLabel: classStatus.label, classDetail: classStatus.detail, classActive: classStatus.active, hp: p.hp, maxHp: p.maxHp, armor: p.armor, maxArmor: p.maxArmor, capacitor: p.capacitor, maxCapacitor: p.maxCapacitor, mag: p.mags[p.currentWeapon], heat: p.weaponHeat[p.currentWeapon], weapon: p.currentWeapon, ability: [...p.abilityCooldowns] as [number, number, number], dodge: p.dodgeCooldown, reload: p.reloadT, venting: p.ventT > 0, dead: p.dead, complete: state.complete, kills: state.kills, squadRemaining, extractionReady: state.bossGateHold && squadRemaining === 0 && !state.bossActive && !state.complete, pressureState: sector.pressureState, pressure: sector.pressure, gravity: sector.gravity, eventText: state.eventText, eventT: state.eventT, contextLabel: context?.label ?? '', bossActive: state.bossActive && !!boss && !boss.dead, bossLabel: boss?.label ?? 'Deep-zone target', bossHp: boss?.hp ?? 0, bossMaxHp: boss?.maxHp ?? 1, bossArmor: boss?.armor ?? 0, bossMaxArmor: boss?.maxArmor ?? 1, bossPhase: boss?.bossPhase ?? 1, bossPattern: boss?.bossPattern ?? 'none', commandTargetMutationNames: boss?.commandTargetMutations.map(commandTargetMutationName) ?? [], bossPhaseMutationNames: boss?.bossPhaseMutations.map(id => bossPhaseMutationPresentationFor(id).shortName) ?? [], vacuumExposure: p.vacuumExposure, disrupted: p.disrupted, consumableCooldown: p.consumableCooldown, damageDealt: state.telemetry.damageDealt, damageTaken: state.telemetry.damageTaken, shots: { ...state.telemetry.weaponShots }, abilityUses: [...state.telemetry.abilityUses] as [number, number, number] }; }
function readBrowserCombatInputCapabilities(): CombatInputCapabilities {
  return resolveCombatInputCapabilities({
    viewportWidth: window.innerWidth,
    primaryCoarse: window.matchMedia(combatPointerMedia.primaryCoarse).matches,
    primaryFine: window.matchMedia(combatPointerMedia.primaryFine).matches,
    anyCoarse: window.matchMedia(combatPointerMedia.anyCoarse).matches,
    anyFine: window.matchMedia(combatPointerMedia.anyFine).matches,
  });
}
function useCombatInputCapabilities() {
  const [capabilities, setCapabilities] = useState<CombatInputCapabilities>(() => typeof window === 'undefined' ? defaultCombatInputCapabilities : readBrowserCombatInputCapabilities());
  useEffect(() => {
    const update = () => setCapabilities(readBrowserCombatInputCapabilities());
    const pointerQueries = Object.values(combatPointerMedia).map(query => window.matchMedia(query));
    const unsubscribePointerChanges = subscribePointerCapabilityChanges(pointerQueries, update);
    window.addEventListener('resize', update);
    return () => {
      unsubscribePointerChanges();
      window.removeEventListener('resize', update);
    };
  }, []);
  return capabilities;
}
function pointerUsesFineInput(pointerType: string, capabilities: CombatInputCapabilities) {
  if (pointerType === 'mouse' || pointerType === 'pen') return true;
  if (pointerType === 'touch') return false;
  return capabilities.primaryPointer === 'fine';
}
function pct(value: number, max: number) { return `${Math.max(0, Math.min(100, value / Math.max(1, max) * 100))}%`; }
type FeedbackSnapshot = {
  damageTaken: number;
  damageDealt: number;
  armor: number;
  reload: boolean;
  reloadWeapon: WeaponId;
  vent: boolean;
  ventWeapon: WeaponId;
  eventText: string;
  bossPattern: string;
  bossPhase: number;
  telegraphToken: string;
  collectedLoot: number;
  impactSerial: number;
  mutationToken: string;
  statusToken: string;
  playerStatusToken: string;
  activeEnemyToken: string;
  deadEnemyToken: string;
  dangerEnemyToken: string;
  biomeStateToken: string;
};
const presentationMutationAudioIds = ['reinforced-core', 'ablative-mantle', 'hunter-servo', 'redline-bus', 'countermass-rig', 'relay-reflex'] as const;
type PresentationMutationAudioId = (typeof presentationMutationAudioIds)[number];
function isPresentationMutationAudioId(id: Enemy['mutations'][number]): id is PresentationMutationAudioId { return presentationMutationAudioIds.some(candidate => candidate === id); }
function activeMutationToken(state: SimState) {
  return state.enemies
    .filter(enemy => enemy.active && !enemy.dead)
    .flatMap(enemy => enemy.mutations.filter(isPresentationMutationAudioId).map(id => `${enemy.id}:${id}`))
    .sort()
    .join(',');
}
function activeTelegraphToken(state: SimState) {
  return state.enemies.filter(enemy => enemy.active && !enemy.dead && enemy.telegraph > 0.01).map(enemy => enemy.id).sort((a, b) => a - b).join(',');
}
function activeEnemyStatusToken(state: SimState) {
  return state.enemies
    .filter(enemy => enemy.active && !enemy.dead)
    .flatMap(enemy => enemyStatusVisualIds.filter(id => enemy.statuses[id] > 0).map(id => `${enemy.id}:${id}`))
    .sort()
    .join(',');
}
function activeEnemyLifecycleToken(state: SimState) {
  return state.enemies.filter(enemy => enemy.active && !enemy.dead).map(enemy => String(enemy.id)).sort().join(',');
}
function deadEnemyLifecycleToken(state: SimState) {
  return state.enemies.filter(enemy => enemy.active && enemy.dead).map(enemy => String(enemy.id)).sort().join(',');
}
function dangerousEnemyLifecycleToken(state: SimState) {
  return state.enemies
    .filter(enemy => dangerousEnemyCombinationReadiness(enemy) > 0)
    .map(enemy => String(enemy.id))
    .sort()
    .join(',');
}
function activePlayerStatusToken(state: SimState) {
  const sector = getPlayerSector(state);
  return resolvePlayerStatusVisuals({
    heat: state.player.weaponHeat[state.player.currentWeapon] ?? 0,
    disrupted: state.player.disrupted,
    vacuumExposure: state.player.vacuumExposure,
    pressureState: sector.pressureState,
    pressure: sector.pressure,
  }).map(entry => entry.id).sort().join(',');
}
function feedbackSnapshotFrom(state: SimState, mission: Contract): FeedbackSnapshot {
  const boss = getBoss(state);
  return {
    damageTaken: state.telemetry.damageTaken,
    damageDealt: state.telemetry.damageDealt,
    armor: state.player.armor,
    reload: state.player.reloadT > 0,
    reloadWeapon: state.player.reloadWeapon,
    vent: state.player.ventT > 0,
    ventWeapon: state.player.currentWeapon,
    eventText: state.eventText,
    bossPattern: boss?.bossPattern ?? 'none',
    bossPhase: boss?.bossPhase ?? 1,
    telegraphToken: activeTelegraphToken(state),
    collectedLoot: state.collectedLoot.length,
    impactSerial: state.impactSerial,
    mutationToken: activeMutationToken(state),
    statusToken: activeEnemyStatusToken(state),
    playerStatusToken: activePlayerStatusToken(state),
    activeEnemyToken: activeEnemyLifecycleToken(state),
    deadEnemyToken: deadEnemyLifecycleToken(state),
    dangerEnemyToken: dangerousEnemyLifecycleToken(state),
    biomeStateToken: biomeWorldState(mission.location, state).id,
  };
}
function syncCombatFeedback(state: SimState, previous: FeedbackSnapshot, mission: Contract): FeedbackSnapshot {
  const boss = getBoss(state);
  const reload = state.player.reloadT > 0;
  const vent = state.player.ventT > 0;
  const sector = getPlayerSector(state);
  feedback.setEnvironment(combatAudioEnvironment(mission.location, sector.pressureState));
  if (state.telemetry.damageTaken > previous.damageTaken) feedback.cue('damage'); else if (state.player.armor < previous.armor) feedback.cue('armor');
  if (state.impactEvent && state.impactEvent.serial > previous.impactSerial) {
    const surface = state.impactEvent.target === 'enemy'
      ? state.impactEvent.surface
      : impactSurfaceForObject(state.impactEvent.material, state.impactEvent.objectKind, mission.location);
    feedback.impact(surface, state.impactEvent.heavy);
  } else if (state.telemetry.damageDealt > previous.damageDealt) {
    feedback.impact('field');
  }

  if (reload && !previous.reload) feedback.foley('reload', state.player.reloadWeapon, 'start');
  else if (!reload && previous.reload && state.player.currentWeapon === previous.reloadWeapon) feedback.foley('reload', previous.reloadWeapon, 'complete');
  if (vent && !previous.vent) feedback.foley('vent', state.player.currentWeapon, 'start');
  else if (!vent && previous.vent) feedback.foley('vent', previous.ventWeapon, 'complete');

  let environmentEventCue: 'breach' | 'gravity' | 'machinery' | null = null;
  if (state.eventText !== previous.eventText) {
    const text = state.eventText.toUpperCase();
    if (text.includes('BREACH') || text.includes('DECOMPRESS') || text.includes('PURGE') || text.includes('BOILOFF')) environmentEventCue = 'breach';
    else if (text.includes('GRAVITY') || text.includes('SPIN') || text.includes('COUNTERMASS') || text.includes('COUNTERFORCE') || text.includes('RECOIL VECTOR')) environmentEventCue = 'gravity';
    else if (text.includes('GRID') || text.includes('ANCHOR') || text.includes('INTERLOCK') || text.includes('MANIFOLD') || text.includes('RECOVERY TAG') || text.includes('SIPHON') || text.includes('PARTITION') || text.includes('SHUTTER') || text.includes('CUSTODY') || text.includes('RELAY') || text.includes('GEOMETRY')) environmentEventCue = 'machinery';
    if (environmentEventCue) feedback.cue(environmentEventCue);
  }
  const biomeState = biomeWorldState(mission.location, state);
  if (biomeState.id !== previous.biomeStateToken && biomeState.audioCue && biomeState.audioCue !== environmentEventCue) feedback.cue(biomeState.audioCue);

  const latestLoot = state.collectedLoot[state.collectedLoot.length - 1];
  if (state.collectedLoot.length > previous.collectedLoot && latestLoot) feedback.cue(groundLootPresentation(latestLoot.rarity).pickupCue);

  const bossPattern = boss?.bossPattern ?? 'none';
  const bossPhase = boss?.bossPhase ?? 1;
  const previousMutations = new Set(previous.mutationToken.split(',').filter(Boolean));
  const freshMutation = state.enemies
    .filter(enemy => enemy.active && !enemy.dead)
    .flatMap(enemy => enemy.mutations.filter(isPresentationMutationAudioId).map(cue => ({ token: `${enemy.id}:${cue}`, cue })))
    .find(entry => !previousMutations.has(entry.token));
  if (freshMutation) feedback.mutation(freshMutation.cue);

  const previousStatuses = new Set(previous.statusToken.split(',').filter(Boolean));
  const freshStatus = state.enemies
    .filter(enemy => enemy.active && !enemy.dead)
    .flatMap(enemy => enemyStatusVisualIds
      .filter(cue => enemy.statuses[cue] > 0)
      .map(cue => ({ token: `${enemy.id}:${cue}`, cue, priority: enemyStatusVisualSpecFor(cue).priority, role: enemy.role })))
    .filter(entry => !previousStatuses.has(entry.token))
    .sort((a, b) => b.priority - a.priority || (b.role === 'boss' ? 3 : b.role === 'elite' ? 2 : 1) - (a.role === 'boss' ? 3 : a.role === 'elite' ? 2 : 1))[0];
  if (freshStatus) feedback.status(freshStatus.cue);

  const previousPlayerStatuses = new Set(previous.playerStatusToken.split(',').filter(Boolean));
  const sectorStatus = getPlayerSector(state);
  const freshPlayerStatus = resolvePlayerStatusVisuals({
    heat: state.player.weaponHeat[state.player.currentWeapon] ?? 0,
    disrupted: state.player.disrupted,
    vacuumExposure: state.player.vacuumExposure,
    pressureState: sectorStatus.pressureState,
    pressure: sectorStatus.pressure,
  }).find(entry => !previousPlayerStatuses.has(entry.id));
  if (freshPlayerStatus) feedback.playerStatus(freshPlayerStatus.id);

  const telegraphing = state.enemies.filter(enemy => enemy.active && !enemy.dead && enemy.telegraph > 0.01);
  const previousTelegraphs = new Set(previous.telegraphToken.split(',').filter(Boolean));
  const freshTelegraph = telegraphing
    .filter(enemy => !previousTelegraphs.has(String(enemy.id)))
    .sort((a, b) => (b.role === 'boss' ? 3 : b.role === 'elite' ? 2 : 1) - (a.role === 'boss' ? 3 : a.role === 'elite' ? 2 : 1))[0];
  const previousActiveEnemies = new Set(previous.activeEnemyToken.split(',').filter(Boolean));
  const freshActivation = state.enemies
    .filter(enemy => enemy.active && !enemy.dead && !previousActiveEnemies.has(String(enemy.id)))
    .sort((a, b) => (b.role === 'boss' ? 3 : b.role === 'elite' ? 2 : 1) - (a.role === 'boss' ? 3 : a.role === 'elite' ? 2 : 1))[0];
  const previousDisabledEnemies = new Set(previous.deadEnemyToken.split(',').filter(Boolean));
  const freshDisable = state.enemies
    .filter(enemy => enemy.active && enemy.dead && !previousDisabledEnemies.has(String(enemy.id)))
    .sort((a, b) => (b.role === 'boss' ? 3 : b.role === 'elite' ? 2 : 1) - (a.role === 'boss' ? 3 : a.role === 'elite' ? 2 : 1))[0];
  const previousDangerousEnemies = new Set(previous.dangerEnemyToken.split(',').filter(Boolean));
  const freshDanger = state.enemies
    .filter(enemy => dangerousEnemyCombinationReadiness(enemy) > 0 && !previousDangerousEnemies.has(String(enemy.id)))
    .sort((a, b) => dangerousEnemyCombinationReadiness(b) - dangerousEnemyCombinationReadiness(a))[0];

  if (boss && bossPhase > previous.bossPhase) feedback.threat('boss-phase');
  else if (freshDanger) feedback.threat('danger-ready');
  else if (freshActivation) feedback.threat(freshActivation.role === 'boss' ? 'boss-spawn' : freshActivation.role === 'elite' ? 'elite-spawn' : 'enemy-spawn');
  else if (freshDisable) feedback.threat(freshDisable.role === 'boss' ? 'boss-disable' : 'enemy-disable');
  else if (bossPattern !== 'none' && bossPattern !== previous.bossPattern) feedback.threat('boss-telegraph');
  else if (freshTelegraph) feedback.threat(freshTelegraph.role === 'boss' ? 'boss-telegraph' : freshTelegraph.role === 'elite' ? 'elite-telegraph' : 'enemy-telegraph');

  return feedbackSnapshotFrom(state, mission);
}

export default function GameCanvas({ build, mission, profileSettings, consumables, buildLabel, operatorFaction, onProfileSettingsChange, onConsumablesChange, onMissionResolve, onAttemptFailed, onReturnToHub }: Props) {
  const firstMission = mission.megastructure ? getMegastructureStageContract(mission, 0) : mission;
  const [activeMission, setActiveMission] = useState<Contract>(firstMission);
  const [deploymentCueVisible, setDeploymentCueVisible] = useState(true);
  const [bossTransitionCue, setBossTransitionCue] = useState<{ key: string; kicker: string; title: string; detail: string } | null>(null);
  const bossPresentationRef = useRef({ active: false, phase: 1 });
  const activeMissionRef = useRef<Contract>(firstMission);
  const expeditionStageRef = useRef(0);
  const expeditionTagsRef = useRef(0);
  const expeditionOptionalRef = useRef(0);
  const createMissionState = useCallback((stageMission: Contract, carry?: SimState) => {
    const state = createSimulation(build);
    applyMissionSetup(state, stageMission);
    if (carry) {
      state.collectedLoot = carryExpeditionLoot(carry.collectedLoot);
      state.time = carry.time + 1;
      state.player.hp = Math.min(state.player.maxHp, carry.player.hp);
      state.player.armor = Math.min(state.player.maxArmor, carry.player.armor);
      state.player.capacitor = Math.min(state.player.maxCapacitor, carry.player.capacitor + 12);
      state.player.currentWeapon = carry.player.currentWeapon;
      state.player.weaponHeat = { carbine: carry.player.weaponHeat.carbine * 0.65, breacher: carry.player.weaponHeat.breacher * 0.65, rail: carry.player.weaponHeat.rail * 0.65 };
      state.telemetry = { ...carry.telemetry, protocolCombinations: { ...carry.telemetry.protocolCombinations }, weaponShots: { ...carry.telemetry.weaponShots }, abilityUses: [...carry.telemetry.abilityUses] as [number, number, number], trace: [...carry.telemetry.trace], duration: state.time };
      state.eventText = stageMission.megastructureArrivalCue
        ? `${stageMission.megastructureArrivalCue} // SUIT DAMAGE CARRIED FORWARD`
        : `DERELICT TRANSIT // ${stageMission.locationName.toUpperCase()} // SUIT DAMAGE CARRIED FORWARD`;
      state.eventT = 4;
    }
    return state;
  }, [build]);
  const canvasRef = useRef<HTMLCanvasElement>(null); const graphicsBackendRef = useRef<CombatGraphicsBackend | null>(null); const canvasEnemyLifecycleRef = useRef(new Map<number, CanvasEnemyLifecycleMemory>()); const [initialMissionState] = useState(() => createMissionState(firstMission)); const stateRef = useRef<SimState>(initialMissionState); const [initialDirector] = useState(() => createDirector()); const directorRef = useRef<DirectorRuntime>(initialDirector); const keysRef = useRef(new Set<string>()); const fireSourcesRef = useRef({ mouse: false, aim: false, button: false }); const inputCapabilities = useCombatInputCapabilities(); const compactLayout = inputCapabilities.compactLayout; const [restartKey, setRestartKey] = useState(0); const [hud, setHud] = useState<HudState>(() => hudFrom(stateRef.current)); const moveStick = useRef<StickState>(null); const aimStick = useRef<StickState>(null); const mobileTargetControlRef = useRef<TargetControlMemory>(createTargetControlMemory()); const manualAimUntilRef = useRef(0); const manualAimPointerRef = useRef<number | null>(null); const tutorialStepRef = useRef(profileSettings.tutorialComplete ? 5 : 0); const [tutorialStep, setTutorialStep] = useState(tutorialStepRef.current); const feedbackSnapshotRef = useRef<FeedbackSnapshot>(feedbackSnapshotFrom(stateRef.current, firstMission)); const cameraFeedbackRef = useRef(new CombatCameraFeedbackRuntime());
  const consumableStockRef = useRef<ConsumableInventory>({ ...consumables });
  const profileSettingsRef = useRef(profileSettings);
  const [consumableStock, setConsumableStock] = useState<ConsumableInventory>(() => ({ ...consumables }));
  const [pendingTransit, setPendingTransit] = useState<PendingMegastructureTransit>(null);
  const [targetAnnouncement, setTargetAnnouncement] = useState('');
  const targetFeedbackIdRef = useRef<number | null>(null);
  const gamepadButtonsRef = useRef<boolean[]>([]);
  const gamepadAimActiveRef = useRef(false);
  const gamepadMoveActiveRef = useRef(false);
  useEffect(() => { profileSettingsRef.current = profileSettings; }, [profileSettings]);
  useEffect(() => {
    consumableStockRef.current = { ...consumables };
    setConsumableStock({ ...consumables });
  }, [consumables]);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('p27d5Lifecycle') !== '1') return;
    const restartRenderer = () => setRestartKey(value => value + 1);
    const returnToHub = () => onReturnToHub();
    window.addEventListener('ironshade:p27d5-restart-renderer', restartRenderer);
    window.addEventListener('ironshade:p27d5-return-to-hub', returnToHub);
    return () => {
      window.removeEventListener('ironshade:p27d5-restart-renderer', restartRenderer);
      window.removeEventListener('ironshade:p27d5-return-to-hub', returnToHub);
    };
  }, [onReturnToHub]);
  const clearAssistedTarget = useCallback((announcement = '') => {
    const hadTarget = mobileTargetControlRef.current.targetId != null || targetFeedbackIdRef.current != null;
    resetTargetControlMemory(mobileTargetControlRef.current);
    targetFeedbackIdRef.current = null;
    if (announcement && hadTarget) setTargetAnnouncement(announcement);
  }, []);
  const updateAssistedTarget = useCallback((state: SimState, aimAssist: ProfileSettings['aimAssist']) => {
    const targetId = updateMobileTargetControl(state, aimAssist, mobileTargetControlRef.current);
    if (targetId === targetFeedbackIdRef.current) return targetId;
    targetFeedbackIdRef.current = targetId;
    if (targetId == null) {
      setTargetAnnouncement('Assisted target released.');
      return null;
    }
    const target = state.enemies.find(enemy => enemy.id === targetId && enemy.active && !enemy.dead);
    feedback.cue('targetLock');
    setTargetAnnouncement(`Assisted target locked: ${target?.label ?? 'hostile'}.`);
    return targetId;
  }, []);
  const restart = useCallback(() => { const startMission = mission.megastructure ? getMegastructureStageContract(mission, 0) : mission; expeditionStageRef.current = 0; expeditionTagsRef.current = 0; expeditionOptionalRef.current = 0; setPendingTransit(null); activeMissionRef.current = startMission; setActiveMission(startMission); stateRef.current = createMissionState(startMission); directorRef.current = createDirector(); setHud(hudFrom(stateRef.current)); fireSourcesRef.current = { mouse: false, aim: false, button: false }; clearAssistedTarget(); manualAimUntilRef.current = 0; manualAimPointerRef.current = null; canvasEnemyLifecycleRef.current.clear(); feedbackSnapshotRef.current = feedbackSnapshotFrom(stateRef.current, startMission); cameraFeedbackRef.current.reset({ impactEvent: stateRef.current.impactEvent, damageTaken: stateRef.current.telemetry.damageTaken }); setRestartKey(value => value + 1); }, [clearAssistedTarget, createMissionState, mission]);
  const beginMegastructureTransit = useCallback(() => { const current = stateRef.current; const optionalRecovered = current.objects.some(object => object.id === 'mega-optional-cache' && object.exposed) ? 1 : 0; const nextStage = expeditionStageRef.current + 1; const nextMission = getMegastructureStageContract(mission, nextStage); setPendingTransit({ nextStage, nextMission, optionalRecovered }); }, [mission]);
  const completeMegastructureTransit = useCallback(() => { if (!pendingTransit) return; const current = stateRef.current; expeditionTagsRef.current += current.kills + pendingTransit.optionalRecovered * 2; expeditionOptionalRef.current += pendingTransit.optionalRecovered; const nextState = createMissionState(pendingTransit.nextMission, current); expeditionStageRef.current = pendingTransit.nextStage; activeMissionRef.current = pendingTransit.nextMission; setActiveMission(pendingTransit.nextMission); stateRef.current = nextState; directorRef.current = createDirector(); fireSourcesRef.current = { mouse: false, aim: false, button: false }; clearAssistedTarget(); setHud(hudFrom(nextState)); canvasEnemyLifecycleRef.current.clear(); feedbackSnapshotRef.current = feedbackSnapshotFrom(nextState, pendingTransit.nextMission); cameraFeedbackRef.current.reset({ impactEvent: nextState.impactEvent, damageTaken: nextState.telemetry.damageTaken }); setPendingTransit(null); setRestartKey(value => value + 1); }, [clearAssistedTarget, createMissionState, pendingTransit]);
  const advanceTutorial = useCallback((completedStep: number) => { if (tutorialStepRef.current !== completedStep) return; const next = completedStep + 1; tutorialStepRef.current = next; setTutorialStep(next); if (next >= 5) onProfileSettingsChange({ tutorialComplete: true }); }, [onProfileSettingsChange]);
  const fireCurrent = useCallback((targetingIntent: 'manual' | 'acquire' = 'manual', preferredTargetId: number | null = null) => { const state = stateRef.current; const fired = triggerFire(state, targetingIntent, preferredTargetId); if (fired) { const weapon = state.player.currentWeapon; feedback.cue(weapon, state.weapons[weapon].variantId); advanceTutorial(1); } return fired; }, [advanceTutorial]);
  const useAbility = useCallback((index: number, source: 'keyboard' | 'pointer' | 'touch' | 'gamepad' = 'pointer') => {
    feedback.unlock();
    const state = stateRef.current;
    const manualTargeting = source === 'gamepad'
      ? gamepadAimActiveRef.current
      : source === 'touch'
        ? performance.now() < manualAimUntilRef.current || !!aimStick.current
        : source === 'keyboard'
          ? inputCapabilities.finePointerAvailable || performance.now() < manualAimUntilRef.current || !!aimStick.current
          : true;
    const assistedTargeting = !manualTargeting && abilityUsesTargetAcquisition(state, index);
    const targetId = assistedTargeting ? updateAssistedTarget(state, profileSettings.aimAssist) : null;
    if (!assistedTargeting) clearAssistedTarget();
    if (triggerAbility(state, index, assistedTargeting ? 'acquire' : 'manual', targetId)) { if (state.build.operatorClass) feedback.skill(state.build.operatorClass, index); else feedback.cue('ability'); advanceTutorial(2); }
  }, [advanceTutorial, clearAssistedTarget, inputCapabilities.finePointerAvailable, profileSettings.aimAssist, updateAssistedTarget]);
  const useDodge = useCallback(() => { feedback.unlock(); if (triggerDodge(stateRef.current)) { feedback.cue('dodge'); advanceTutorial(3); } }, [advanceTutorial]);
  const useInteract = useCallback(() => { feedback.unlock(); if (triggerInteract(stateRef.current)) advanceTutorial(4); }, [advanceTutorial]);
  const useConsumable = useCallback((id: ConsumableId) => {
    feedback.unlock();
    const current = consumableStockRef.current;
    if ((current[id] ?? 0) <= 0) return false;
    if (!triggerConsumable(stateRef.current, id)) return false;
    const next = { ...current, [id]: current[id] - 1 };
    consumableStockRef.current = next;
    setConsumableStock(next);
    onConsumablesChange(next);
    feedback.cue('ability');
    return true;
  }, [onConsumablesChange]);
  useEffect(() => { const clearInputs = () => { keysRef.current.clear(); fireSourcesRef.current = { mouse: false, aim: false, button: false }; moveStick.current = null; aimStick.current = null; clearAssistedTarget(); gamepadButtonsRef.current = []; gamepadAimActiveRef.current = false; gamepadMoveActiveRef.current = false; manualAimPointerRef.current = null; setMove(stateRef.current, { x: 0, y: 0 }); document.querySelectorAll<HTMLElement>('.touch-stick').forEach(element => { element.style.setProperty('--knob-x', '0px'); element.style.setProperty('--knob-y', '0px'); }); }; const onVisibility = () => { if (document.hidden) clearInputs(); }; window.addEventListener('blur', clearInputs); document.addEventListener('visibilitychange', onVisibility); return () => { window.removeEventListener('blur', clearInputs); document.removeEventListener('visibilitychange', onVisibility); }; }, []);
  useEffect(() => { const down = (event: KeyboardEvent) => { feedback.unlock(); keysRef.current.add(event.code); if (['KeyW','KeyA','KeyS','KeyD'].includes(event.code)) advanceTutorial(0); if (event.code === 'Space') { event.preventDefault(); useDodge(); } if (event.code === 'KeyQ') useAbility(0, 'keyboard'); if (event.code === 'KeyE') useAbility(1, 'keyboard'); if (event.code === 'KeyF') useAbility(2, 'keyboard'); if (event.code === 'KeyR') triggerReload(stateRef.current); if (event.code === 'KeyV') triggerVent(stateRef.current); if (event.code === 'KeyX') useInteract(); if (event.code === 'Digit4') useConsumable('medGel'); if (event.code === 'Digit5') useConsumable('armorPatch'); if (event.code === 'Digit6') useConsumable('capacitorCell'); }; const up = (event: KeyboardEvent) => keysRef.current.delete(event.code); window.addEventListener('keydown', down); window.addEventListener('keyup', up); return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); }; }, [advanceTutorial, useAbility, useDodge, useInteract, useConsumable]);
  useEffect(() => { const canvas = canvasRef.current; if (!canvas) return; const graphicsPathSelection = resolveCombatGraphicsPathSelection(window.location.search); let graphicsBackend: CombatGraphicsBackend | null = null; try { graphicsBackend = createCombatGraphicsBackend(canvas, compactLayout, undefined, graphicsPathSelection.selectedId, { babylonBackend: graphicsPathSelection.babylonBackendRequested ?? undefined }); } catch (error) { console.warn('Three.js renderer unavailable; falling back to Canvas 2D.', error); } graphicsBackendRef.current = graphicsBackend; const ctx = graphicsBackend ? null : canvas.getContext('2d'); if (!graphicsBackend && !ctx) return; const loadedGraphicsPath = graphicsBackend?.loadedId ?? 'canvas2d'; canvas.dataset.graphicsPathSelection = graphicsPathSelection.mode; canvas.dataset.graphicsPathRequested = graphicsPathSelection.requestedId ?? ''; canvas.dataset.babylonBackendRequested = graphicsPathSelection.babylonBackendRequested ?? ''; canvas.dataset.graphicsPathLoaded = loadedGraphicsPath; canvas.dataset.graphicsPathFallback = graphicsPathSelection.requestedId && loadedGraphicsPath !== 'initializing' && loadedGraphicsPath !== graphicsPathSelection.requestedId ? `${graphicsPathSelection.requestedId}->${loadedGraphicsPath}:unsupported` : ''; const memoryProfile = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory; const deviceMemoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory; const performanceTierOverride = new URLSearchParams(window.location.search).get('perfTier'); const performanceDiagnostics = new PerformanceDiagnostics(resolvePerformanceDeviceTier({ hardwareConcurrency: navigator.hardwareConcurrency, deviceMemoryGb }, performanceTierOverride), `${activeMissionRef.current.location}:${compactLayout ? 'touch' : 'pointer'}:${loadedGraphicsPath}`); let diagnosticsPublishTimer = 0; let frame = 0; let previous = performance.now(); let accumulator = 0; let hudTimer = 0; const fixed = 1 / 60; const loop = (now: number) => { const frameStartedAt = performance.now(); const frameIntervalMs = Math.min(50, Math.max(0, now - previous)); const elapsed = frameIntervalMs / 1000; previous = now; accumulator += elapsed; const state = stateRef.current; const keys = keysRef.current; const keyMove = keyboardMoveFromCodes(keys);
      const gamepad = typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads()).find(candidate => candidate && candidate.connected !== false) ?? null : null;
      const axis = (index: number) => Math.abs(gamepad?.axes[index] ?? 0) >= 0.18 ? gamepad?.axes[index] ?? 0 : 0;
      const leftX = axis(0); const leftY = axis(1); const rightX = axis(2); const rightY = axis(3);
      const gamepadMoveActive = !!gamepad && Math.hypot(leftX, leftY) > 0;
      const gamepadAimActive = !!gamepad && Math.hypot(rightX, rightY) > 0;
      if (gamepadMoveActive) {
        setMove(state, screenVectorToWorld(leftX, leftY));
        if (!gamepadMoveActiveRef.current) advanceTutorial(0);
      } else if (keyMove.x !== 0 || keyMove.y !== 0) setMove(state, keyMove);
      else if (!moveStick.current || gamepadMoveActiveRef.current) setMove(state, { x: 0, y: 0 });
      gamepadMoveActiveRef.current = gamepadMoveActive;
      if (gamepadAimActive) {
        if (!gamepadAimActiveRef.current) clearAssistedTarget('Manual controller aim active; assisted target released.');
        setAim(state, screenVectorToWorld(rightX, rightY), profileSettingsRef.current.aimAssist === 'balanced' ? 0.18 : 0.08);
      }
      gamepadAimActiveRef.current = gamepadAimActive;
      const gamepadPressed = (index: number) => !!gamepad && !!gamepad.buttons[index] && (gamepad.buttons[index].pressed || gamepad.buttons[index].value > 0.5);
      const gamepadJustPressed = (index: number) => gamepadPressed(index) && !gamepadButtonsRef.current[index];
      if (gamepad) {
        if (gamepadJustPressed(0)) useDodge();
        if (gamepadJustPressed(2)) useInteract();
        if (gamepadJustPressed(3)) triggerReload(state);
        if (gamepadJustPressed(4)) useAbility(0, 'gamepad');
        if (gamepadJustPressed(5)) useAbility(1, 'gamepad');
        if (gamepadJustPressed(6)) useAbility(2, 'gamepad');
        gamepadButtonsRef.current = gamepad.buttons.map(button => button.pressed || button.value > 0.5);
      } else gamepadButtonsRef.current = [];
      const gamepadTriggerFire = gamepadPressed(7);
      const gamepadStickFire = gamepadAimActive && profileSettingsRef.current.rightStickFire;
      const gamepadFire = gamepadTriggerFire || gamepadStickFire;
      let steps = 0;
      while (accumulator >= fixed && steps < 5) {
        const checkpoint = state.bossGateHold && getSquadRemaining(state) === 0 && getMissionObjectiveStatus(state, activeMissionRef.current).complete && !state.bossActive;
        if (checkpoint && mobileTargetControlRef.current.targetId != null) clearAssistedTarget('Boss gate locked; assisted target released.');
        if (!checkpoint) {
          const desktopPointerManual = inputCapabilities.primaryPointer === 'fine' && !gamepad;
          const manualTargeting = desktopPointerManual || fireSourcesRef.current.mouse || fireSourcesRef.current.aim || gamepadAimActive || now < manualAimUntilRef.current || !!aimStick.current;
          const assistedFire = fireSourcesRef.current.button || gamepadTriggerFire;
          let targetId: number | null = null;
          if (assistedFire && !manualTargeting) targetId = updateAssistedTarget(state, profileSettingsRef.current.aimAssist);
          else if (manualTargeting || !assistedFire) clearAssistedTarget();
          if (fireSourcesRef.current.mouse || fireSourcesRef.current.aim || fireSourcesRef.current.button || gamepadFire) fireCurrent(manualTargeting ? 'manual' : 'acquire', targetId);
          stepSimulation(state, fixed);
          stepMissionDirector(state, directorRef.current, activeMissionRef.current, fixed);
        }
        accumulator -= fixed;
        steps += 1;
      }
      // Observational QA only: real director clock/event flags explain why an
      // Android screenshot missed a short-lived Parallax shear window.
      if (activeMissionRef.current.location === 'parallax-array') {
        canvas.dataset.parallaxDirectorElapsed = directorRef.current.elapsed.toFixed(2);
        canvas.dataset.parallaxDirectorEventA = directorRef.current.locationEventA ? 'triggered' : 'pending';
        canvas.dataset.parallaxDirectorEventB = directorRef.current.locationEventB ? 'triggered' : 'pending';
      }
      const cpuMs = performance.now() - frameStartedAt;
      const animationStartedAt = performance.now();
      syncCanvasEnemyLifecycleMemory(state, canvasEnemyLifecycleRef.current);
      let animationMs = performance.now() - animationStartedAt;
      const audioStartedAt = performance.now();
      feedbackSnapshotRef.current = syncCombatFeedback(state, feedbackSnapshotRef.current, activeMissionRef.current);
      const audioMs = performance.now() - audioStartedAt;
      const cameraAnimationStartedAt = performance.now();
      const cameraFeedback = cameraFeedbackRef.current.sample({
        time: state.time,
        deltaSeconds: elapsed,
        weaponFlash: state.weaponFlash,
        weapon: state.player.currentWeapon,
        impactEvent: state.impactEvent,
        damageTaken: state.telemetry.damageTaken,
        screenShake: profileSettingsRef.current.screenShake && !profileSettingsRef.current.reducedMotion,
        effectIntensity: profileSettingsRef.current.effectIntensity,
      });
      animationMs += performance.now() - cameraAnimationStartedAt;
      const uiStartedAt = performance.now();
      canvas.dataset.controllerInput = gamepad ? 'connected' : 'none';
      canvas.dataset.assistedTargetId = mobileTargetControlRef.current.targetId == null ? '' : String(mobileTargetControlRef.current.targetId);
      canvas.dataset.targetFeedbackMotion = profileSettingsRef.current.effectIntensity === 'reduced' || profileSettingsRef.current.reducedMotion ? 'reduced' : 'full';
      canvas.dataset.reducedMotion = profileSettingsRef.current.reducedMotion ? 'true' : 'false';
      canvas.dataset.cameraFeedback = `${cameraFeedback.mode}:${cameraFeedback.magnitude.toFixed(2)}`;
      canvas.dataset.weaponVariant = state.weapons[state.player.currentWeapon].variantId ?? 'family-service';
      const qaSector = getPlayerSector(state);
      canvas.dataset.playerStatusPresentation = resolvePlayerStatusVisuals({
        heat: state.player.weaponHeat[state.player.currentWeapon] ?? 0,
        disrupted: state.player.disrupted,
        vacuumExposure: state.player.vacuumExposure,
        pressureState: qaSector.pressureState,
        pressure: qaSector.pressure,
      }).map(entry => entry.id).join('+');
      canvas.dataset.enemyStatusPresentation = state.enemies
        .filter(enemy => enemy.active && !enemy.dead)
        .flatMap(enemy => enemyStatusVisualIds.filter(id => enemy.statuses[id] > 0).map(id => `${enemy.id}:${id}`))
        .sort()
        .join('+');
      canvas.dataset.enemyLifecyclePresentation = state.enemies
        .filter(enemy => enemy.active)
        .flatMap(enemy => {
          const lifecycle = resolveEnemyLifecyclePresentation(enemy, canvasEnemyLifecycleTiming(state, enemy, canvasEnemyLifecycleRef.current));
          return [
            lifecycle.spawn > 0 ? `${enemy.id}:spawn` : '',
            lifecycle.phaseTransition > 0 ? `${enemy.id}:phase` : '',
            lifecycle.dangerousReadiness > 0 ? `${enemy.id}:readiness` : '',
            lifecycle.persistentDisabled > 0 ? `${enemy.id}:disabled` : '',
          ].filter(Boolean);
        })
        .sort()
        .join('+');
      canvas.dataset.enemyLifecycleReducedEffects = profileSettingsRef.current.effectIntensity === 'reduced' ? 'preserved' : 'full';
      canvas.dataset.enemyHudReadability = enemyHudReadabilityTelemetry(compactLayout, profileSettingsRef.current.effectIntensity === 'reduced');
      let uiMs = performance.now() - uiStartedAt;
      const rect = canvas.getBoundingClientRect(); const selectedQuality = profileSettingsRef.current.graphicsQuality; const baseQuality = selectedQuality === 'flagship' ? 1 : selectedQuality === 'performance' ? 0.5 : compactLayout || rect.width < 700 || rect.height < 500 ? 0.72 : 1; const visualQuality = profileSettingsRef.current.effectIntensity === 'reduced' ? baseQuality * 0.62 : baseQuality; canvas.dataset.graphicsQuality = selectedQuality; const renderStartedAt = performance.now(); if (graphicsBackend) { const firingIntent = fireSourcesRef.current.mouse || fireSourcesRef.current.aim || fireSourcesRef.current.button; graphicsBackend.render(state, rect.width, rect.height, visualQuality, selectedQuality, activeMissionRef.current, mobileTargetControlRef.current.targetId, operatorFaction, profileSettingsRef.current.effectIntensity === 'reduced', firingIntent, cameraFeedback); } else if (ctx) { const dpr = Math.min(2, window.devicePixelRatio || 1); const targetW = Math.max(1, Math.floor(rect.width * dpr)); const targetH = Math.max(1, Math.floor(rect.height * dpr)); if (canvas.width !== targetW || canvas.height !== targetH) { canvas.width = targetW; canvas.height = targetH; } ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.translate(cameraFeedback.canvasOffsetX, cameraFeedback.canvasOffsetY); renderGame(ctx, state, rect.width, rect.height, visualQuality, activeMissionRef.current, mobileTargetControlRef.current.targetId, operatorFaction, profileSettingsRef.current.effectIntensity === 'reduced', compactLayout, canvasEnemyLifecycleRef.current); } const renderMs = performance.now() - renderStartedAt; const gpuStats = graphicsBackend?.performanceStats(); hudTimer += elapsed; if (hudTimer >= 0.075) { const hudStartedAt = performance.now(); setHud(hudFrom(state)); uiMs += performance.now() - hudStartedAt; hudTimer = 0; } const heapUsedMb = typeof memoryProfile?.usedJSHeapSize === 'number' ? memoryProfile.usedJSHeapSize / (1024 * 1024) : undefined; performanceDiagnostics.sample({ frameMs: frameIntervalMs, cpuMs, renderMs, uiMs, animationMs, audioMs, gpuDrawCalls: gpuStats?.drawCalls, gpuTriangles: gpuStats?.triangles, heapUsedMb }); diagnosticsPublishTimer += elapsed; if (diagnosticsPublishTimer >= 0.5) { const report = performanceDiagnostics.snapshot(); const audioStats = feedback.performanceStats(); canvas.dataset.audioVirtualization = `active:${audioStats.activeVoices}/18+tails:${audioStats.activeTailVoices}/5+virtualized:${audioStats.virtualizedVoices}+tail-virtualized:${audioStats.virtualizedTailVoices}+reason:${audioStats.lastVirtualizationReason}`; canvas.dataset.performanceBudgetVersion = report.budgetVersion; canvas.dataset.performanceDeviceTier = report.deviceTier; canvas.dataset.performanceScenario = report.scenario; canvas.dataset.performanceSampleCount = String(report.sampleCount); canvas.dataset.performanceStatus = report.status; canvas.dataset.performanceRegressions = report.regressions.length ? report.regressions.join('+') : 'none'; canvas.dataset.performanceReport = JSON.stringify(report); diagnosticsPublishTimer = 0; } frame = requestAnimationFrame(loop); }; frame = requestAnimationFrame(loop); return () => { cancelAnimationFrame(frame); graphicsBackend?.dispose(); if (graphicsBackendRef.current === graphicsBackend) graphicsBackendRef.current = null; }; }, [activeMission, advanceTutorial, clearAssistedTarget, compactLayout, fireCurrent, operatorFaction, restartKey, updateAssistedTarget, useAbility, useDodge, useInteract]);
  const updateAimFromPointer = (clientX: number, clientY: number) => { const canvas = canvasRef.current; if (!canvas) return; const rect = canvas.getBoundingClientRect(); const threeDirection = graphicsBackendRef.current?.screenDirection(clientX, clientY, rect, stateRef.current.player); setAim(stateRef.current, threeDirection ?? screenVectorToWorld(clientX - (rect.left + rect.width / 2), clientY - (rect.top + rect.height / 2)), false); };
  const onCanvasPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => { if (!pointerUsesFineInput(event.pointerType, inputCapabilities)) { if (manualAimPointerRef.current !== event.pointerId) return; updateAimFromPointer(event.clientX, event.clientY); manualAimUntilRef.current = performance.now() + 1600; clearAssistedTarget('Manual aim active; assisted target released.'); return; } updateAimFromPointer(event.clientX, event.clientY); };
  const onCanvasPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => { feedback.unlock(); if (!pointerUsesFineInput(event.pointerType, inputCapabilities)) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left + rect.width * 0.42) return; manualAimPointerRef.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); updateAimFromPointer(event.clientX, event.clientY); manualAimUntilRef.current = performance.now() + 1600; clearAssistedTarget('Manual aim active; assisted target released.'); advanceTutorial(1); return; } updateAimFromPointer(event.clientX, event.clientY); if (event.button === 0) { fireSourcesRef.current.mouse = true; advanceTutorial(1); } if (event.button === 2) useAbility(0, 'pointer'); };
  const onCanvasPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => { if (!pointerUsesFineInput(event.pointerType, inputCapabilities)) { if (manualAimPointerRef.current === event.pointerId) manualAimPointerRef.current = null; return; } if (event.button === 0) fireSourcesRef.current.mouse = false; };
  const beginStick = (kind: 'move' | 'aim', event: React.PointerEvent<HTMLDivElement>) => { const rect = event.currentTarget.getBoundingClientRect(); const value: StickState = { pointerId: event.pointerId, originX: rect.left + rect.width / 2, originY: rect.top + rect.height / 2, x: 0, y: 0 }; event.currentTarget.setPointerCapture(event.pointerId); if (kind === 'move') moveStick.current = value; else { aimStick.current = value; clearAssistedTarget('Manual aim active; assisted target released.'); } };
  const updateStick = (kind: 'move' | 'aim', event: React.PointerEvent<HTMLDivElement>) => { const target = kind === 'move' ? moveStick.current : aimStick.current; if (!target || target.pointerId !== event.pointerId) return; const dx = event.clientX - target.originX; const dy = event.clientY - target.originY; const l = Math.hypot(dx, dy); const scale = l > 42 ? 42 / l : 1; target.x = dx * scale; target.y = dy * scale; event.currentTarget.style.setProperty('--knob-x', `${target.x}px`); event.currentTarget.style.setProperty('--knob-y', `${target.y}px`); const worldDir = screenVectorToWorld(target.x, target.y); if (kind === 'move') { setMove(stateRef.current, worldDir); if (l > 7) advanceTutorial(0); } else if (l > 7) { clearAssistedTarget(); setAim(stateRef.current, worldDir, profileSettings.aimAssist === 'balanced' ? 0.22 : 0.11); fireSourcesRef.current.aim = profileSettings.rightStickFire && l > 24; if (fireSourcesRef.current.aim) advanceTutorial(1); } else fireSourcesRef.current.aim = false; };
  const endStick = (kind: 'move' | 'aim', event: React.PointerEvent<HTMLDivElement>) => { const target = kind === 'move' ? moveStick.current : aimStick.current; if (!target || target.pointerId !== event.pointerId) return; event.currentTarget.style.setProperty('--knob-x', '0px'); event.currentTarget.style.setProperty('--knob-y', '0px'); if (kind === 'move') { moveStick.current = null; setMove(stateRef.current, { x: 0, y: 0 }); } else { aimStick.current = null; fireSourcesRef.current.aim = false; } };
  const weapon = getWeaponConfig(stateRef.current, hud.weapon);
  const abilityKit = getAbilityKit(stateRef.current);
  const abilityConfigs = abilityKit.map((_, index) => getAbilityConfig(stateRef.current, index));
  const skillIcons = hud.classId === 'none' ? null : classSkillIconAssets[hud.classId];
  const abilityReady = hud.ability.map(value => value <= 0);
  const dodgeReady = hud.dodge <= 0;
  const consumableReady = hud.consumableCooldown <= 0 && !hud.dead;
  const visibleConsumables = compactLayout ? consumableDefinitions.filter(item => consumableStock[item.id] > 0) : consumableDefinitions;
  const statusItems = [hud.vacuumExposure > 0.5 ? 'VACUUM EXPOSURE' : '', hud.disrupted > 0 ? 'ELECTRONIC DISRUPTION' : '', hud.heat >= 0.98 ? 'OVERHEAT' : ''].filter(Boolean);
  const currentOptionalRecovered = activeMission.megastructure && stateRef.current.objects.some(object => object.id === 'mega-optional-cache' && object.exposed) ? 1 : 0;
  const salvageTags = expeditionTagsRef.current + hud.kills + currentOptionalRecovered * 2 + (hud.complete ? 3 : 0);
  const objectiveStatus = getMissionObjectiveStatus(stateRef.current, activeMission);
  const objectiveTarget = getNextMissionObjectiveTarget(stateRef.current, activeMission);
  const contextAction = getContextAction(stateRef.current);
  const objectiveActionReady = !!objectiveTarget && contextAction?.id === objectiveTarget.id;
  const routeNeeded = !!objectiveTarget && hud.squadRemaining === 0 && !hud.bossActive && !objectiveStatus.complete;
  const objectiveRoute = routeNeeded && objectiveTarget ? findNavigationPath(stateRef.current, objectiveTarget) : null;
  const objectiveWaypoint = objectiveRoute?.complete && objectiveRoute.points.length > 1 ? objectiveRoute.points[1] : objectiveTarget ? { x: objectiveTarget.x + objectiveTarget.w / 2, y: objectiveTarget.y + objectiveTarget.h / 2 } : null;
  const objectiveDelta = objectiveWaypoint ? { x: objectiveWaypoint.x - stateRef.current.player.x, y: objectiveWaypoint.y - stateRef.current.player.y } : null;
  const objectiveRange = objectiveRoute?.complete ? Math.round(objectiveRoute.points.slice(1).reduce((total, routePoint, index) => { const previous = objectiveRoute.points[index]; return total + Math.hypot(routePoint.x - previous.x, routePoint.y - previous.y); }, 0)) : objectiveTarget ? Math.round(Math.hypot(objectiveTarget.x + objectiveTarget.w / 2 - stateRef.current.player.x, objectiveTarget.y + objectiveTarget.h / 2 - stateRef.current.player.y)) : 0;
  const objectiveDirection = objectiveDelta ? objectiveScreenDirection(objectiveDelta.x, objectiveDelta.y) : '';
  const objectiveRouteMode = objectiveRoute?.complete ? 'ROUTE' : 'DIRECT';
  const objectiveQaRoute = objectiveTarget ? findNavigationPath(stateRef.current, objectiveTarget) : null;
  const objectiveQaWaypoint = objectiveQaRoute?.complete && objectiveQaRoute.points.length > 1 ? objectiveQaRoute.points[1] : objectiveTarget ? { x: objectiveTarget.x + objectiveTarget.w / 2, y: objectiveTarget.y + objectiveTarget.h / 2 } : null;
  const objectiveQaDelta = objectiveQaWaypoint ? { x: objectiveQaWaypoint.x - stateRef.current.player.x, y: objectiveQaWaypoint.y - stateRef.current.player.y } : null;
  const objectiveQaRange = objectiveQaRoute?.complete ? Math.round(objectiveQaRoute.points.slice(1).reduce((total, routePoint, index) => { const previous = objectiveQaRoute.points[index]; return total + Math.hypot(routePoint.x - previous.x, routePoint.y - previous.y); }, 0)) : objectiveRange;
  const objectiveQaDirection = objectiveQaDelta ? objectiveScreenDirection(objectiveQaDelta.x, objectiveQaDelta.y) : objectiveDirection;
  const extractionReady = hud.extractionReady && objectiveStatus.complete;
  const postClearObjective = hud.squadRemaining === 0 && !hud.bossActive && !objectiveStatus.complete;
  const remainingHostiles = stateRef.current.enemies.filter(enemy => enemy.role !== 'boss' && enemy.active && !enemy.dead).sort((a, b) => Math.hypot(a.x - stateRef.current.player.x, a.y - stateRef.current.player.y) - Math.hypot(b.x - stateRef.current.player.x, b.y - stateRef.current.player.y));
  const nearestHostile = remainingHostiles[0] ?? null;
  const nearestHostileRange = nearestHostile ? Math.round(Math.hypot(nearestHostile.x - stateRef.current.player.x, nearestHostile.y - stateRef.current.player.y)) : 0;
  const nearestHostileDirection = nearestHostile ? objectiveScreenDirection(nearestHostile.x - stateRef.current.player.x, nearestHostile.y - stateRef.current.player.y) : '';
  const nearestHostileScreenAim = nearestHostile ? (() => {
    const dx = nearestHostile.x - stateRef.current.player.x;
    const dy = nearestHostile.y - stateRef.current.player.y;
    const sx = (dx - dy) * isoScaleX;
    const sy = (dx + dy) * isoScaleY;
    const magnitude = Math.hypot(sx, sy);
    return magnitude > 0.01 ? { x: sx / magnitude, y: sy / magnitude } : { x: 0, y: 0 };
  })() : null;
  const lockedTargetId = mobileTargetControlRef.current.targetId;
  const lockedHostile = lockedTargetId == null ? null : stateRef.current.enemies.find(enemy => enemy.id === lockedTargetId && enemy.active && !enemy.dead) ?? null;
  const focusEnemy = hud.bossActive ? null : lockedHostile;
  const nearbyLoot = stateRef.current.groundLoot.filter(drop => drop.active && !drop.collected).sort((a, b) => Math.hypot(a.x - stateRef.current.player.x, a.y - stateRef.current.player.y) - Math.hypot(b.x - stateRef.current.player.x, b.y - stateRef.current.player.y))[0] ?? null;
  const nearbyLootDelta = nearbyLoot ? { x: nearbyLoot.x - stateRef.current.player.x, y: nearbyLoot.y - stateRef.current.player.y } : null;
  const nearbyLootRange = nearbyLootDelta ? Math.round(Math.hypot(nearbyLootDelta.x, nearbyLootDelta.y)) : 0;
  const nearbyLootDirection = nearbyLootDelta ? objectiveScreenDirection(nearbyLootDelta.x, nearbyLootDelta.y) : '';
  const nearbyLootPresentation = nearbyLoot ? groundLootPresentation(nearbyLoot.rarity) : null;
  const extractionSweepActive = objectiveStatus.complete && hud.squadRemaining > 0 && !hud.bossActive;
  const hostileRoute = extractionSweepActive && nearestHostile ? findNavigationPath(stateRef.current, { x: nearestHostile.x, y: nearestHostile.y }) : null;
  const hostileWaypoint = hostileRoute?.complete && hostileRoute.points.length > 1 ? hostileRoute.points[1] : nearestHostile ? { x: nearestHostile.x, y: nearestHostile.y } : null;
  const hostileDelta = hostileWaypoint ? { x: hostileWaypoint.x - stateRef.current.player.x, y: hostileWaypoint.y - stateRef.current.player.y } : null;
  const hostileRange = hostileRoute?.complete ? Math.round(hostileRoute.points.slice(1).reduce((total, routePoint, index) => { const previous = hostileRoute.points[index]; return total + Math.hypot(routePoint.x - previous.x, routePoint.y - previous.y); }, 0)) : nearestHostileRange;
  const hostileDirection = hostileDelta ? objectiveScreenDirection(hostileDelta.x, hostileDelta.y) : '';
  const hostileRouteMode = hostileRoute?.complete ? 'ROUTE' : 'DIRECT';
  const mandatoryFinale = !!(mission.storyFinale || mission.campaignFinale || mission.escalationFinale);
  const isMegastructure = !!mission.megastructure;
  const megastructureStageCount = mission.megastructureStageCount ?? 4;
  const finalMegastructureStage = isMegastructure && expeditionStageRef.current + 1 >= megastructureStageCount;
  const megastructureHasBoss = !!mission.megastructureBossTarget;
  const expeditionProgress: ExpeditionProgress = { zonesCompleted: expeditionStageRef.current + 1, optionalRecovered: expeditionOptionalRef.current + currentOptionalRecovered };
  useEffect(() => {
    setDeploymentCueVisible(true);
    setBossTransitionCue(null);
    bossPresentationRef.current = { active: false, phase: 1 };
    const timer = window.setTimeout(() => setDeploymentCueVisible(false), 3600);
    return () => window.clearTimeout(timer);
  }, [activeMission.id]);

  const bossMutationSignature = hud.bossPhaseMutationNames.join(' + ');
  useEffect(() => {
    const previous = bossPresentationRef.current;
    const phaseShift = previous.active && hud.bossActive && hud.bossPhase > previous.phase;
    if (hud.bossActive && (!previous.active || phaseShift)) {
      setBossTransitionCue({
        key: `${activeMission.id}:${hud.bossLabel}:${hud.bossPhase}`,
        kicker: phaseShift ? 'COMMAND TARGET // PHASE SHIFT' : 'COMMAND TARGET // CONTACT',
        title: phaseShift ? `${hud.bossLabel} // phase ${hud.bossPhase}` : hud.bossLabel,
        detail: bossMutationSignature
          ? `${bossMutationSignature} // attack profile changed; control remains live.`
          : phaseShift
            ? 'Attack profile reconfigured // control remains live.'
            : 'Deep-zone command signal acquired // weapons remain live.',
      });
    }
    bossPresentationRef.current = { active: hud.bossActive, phase: hud.bossPhase };
  }, [activeMission.id, bossMutationSignature, hud.bossActive, hud.bossLabel, hud.bossPhase]);

  useEffect(() => {
    if (!bossTransitionCue) return;
    const timer = window.setTimeout(() => setBossTransitionCue(null), 2400);
    return () => window.clearTimeout(timer);
  }, [bossTransitionCue?.key]);

  const tutorialCue = tutorialStep < 4
    ? {
        label: `FIELD COACH // ${tutorialStep + 1}/5`,
        detail: tutorialStep === 0
          ? (compactLayout ? 'LEFT STICK — MOVE' : 'WASD — MOVE')
          : tutorialStep === 1
            ? (compactLayout ? 'HOLD FIRE — LOCK & TRACK · DRAG OPEN RIGHT FIELD TO BIAS AIM' : 'MOUSE + LMB — AIM & FIRE')
            : tutorialStep === 2
              ? (compactLayout ? `${abilityKit.map(ability => ability.shortName).join(' / ')} — TAP AN ABILITY` : `Q / E / F — ${abilityKit.map(ability => ability.shortName).join(' / ')}`)
              : (compactLayout ? 'DODGE — BREAK THE LINE' : 'SPACE — DODGE'),
      }
    : tutorialStep === 4 && hud.contextLabel
      ? { label: 'FIELD COACH // 5/5', detail: compactLayout ? `ACT — ${hud.contextLabel}` : `X — ${hud.contextLabel}` }
      : null;
  // The full director event stays in the accessible status, while the compact
  // landscape callout contains the one immediate action the player needs.
  // Long mission titles previously hid the entire lower lab/transfer lane.
  const tacticalRouteCue = (message: string) => {
    if (activeMission.location === 'ice-mine') return compactIceTacticalCue(message);
    if (activeMission.location === 'cryo-reserve') {
      // Android's compact combat banner is not the director transcript.
      // Retain that full event in its existing accessible aria-label/title.
      // Render only the immediate thermal warning in the playable viewport.
      // This authored operation briefing is several sentences long. Keep
      // its full original message available to screen readers rather than
      // obscuring the lower-center combat floor with the visual transcript.
      if (message.startsWith('UMBRA CRYOGENIC PROPELLANT RESERVE'))
        return 'ROUTE BOTH PURGE VALVES // CLEAR GALLERY';
      if (message.startsWith('CRYOGENIC BOILOFF')) return 'BOILOFF JET // GALLERY PURGE';
      if (message.startsWith('RESERVE PRESSURE RISE')) return 'PRESSURE RISE // SECOND PURGE';
      if (message.startsWith('PURGE ROUTE LOCKED')) return 'BOILOFF ROUTED TO VACUUM';
      if (message.startsWith('THERMAL ROUTE STABLE')) return 'THERMAL ROUTE STABLE';
      return compactTacticalHazardCue(message);
    }
    if (activeMission.location === 'lattice-annex') {
      if (message.startsWith('KHEPRI SURVEY ANNEX')) return 'ISOLATE BOTH GRID BRANCHES';
      if (message.startsWith('DRONE ESCORT')) return 'DRONES INBOUND // ISOLATE GRID';
      if (message.startsWith('SURVEY SHIELD')) return 'SURVEY SHIELD // CUSTODIAN ACTIVE';
      if (message.startsWith('DAMAGED GRID')) return 'GRID ARC LIVE // KEEP CLEAR';
      if (message.startsWith('GRID ISOLATION')) return 'ISOLATE BOTH GRID BRANCHES';
      // Keep the hazard identity AND immediate consequence visible in two
      // compact lines; the full event remains in the accessible transcript.
      return compactTacticalHazardCue(message);
    }
    if (activeMission.location === 'parallax-array') {
      // Only the small landscape banner is shortened. The full original
      // director event remains on the alert's aria-label and title.
      if (message.startsWith('DIRECTOR EVENT') && message.includes('LIFE-SUPPORT PURGE'))
        return 'LIFE-SUPPORT PURGE // AIR LOW';
      if (message.startsWith('DIRECTOR EVENT'))
        return message.split(' // ').slice(1, 3).join(' // ') || 'DIRECTOR EVENT LIVE';
      if (message.startsWith('TACTICAL ALERT') && message.includes('DAMAGED GRID'))
        return 'GRID ARC LIVE // CLEAR FIELD';
      if (message.startsWith('TACTICAL ALERT')) return message.split(' // ').slice(0, 2).join(' // ');
      if (message.startsWith('REACTIVE PLATING')) return 'REACTIVE PLATING ACTIVE';
      if (message.startsWith('CISLUNAR PARALLAX ARRAY')) return 'ALIGN 3 REFERENCE PYLONS';
      if (message.startsWith('PARALLAX SHEAR')) return 'SHEAR FRONT LIVE // ALIGN PYLONS';
      if (message.startsWith('DEEP REFERENCE REVERSAL')) return 'DEEP REFERENCE // SHEAR REVERSAL';
      if (message.startsWith('REFERENCE TECH')) return 'MASS STANDARD AT RISK';
      if (message.startsWith('BASELINE')) return 'BASELINE ALIGNMENT SHIFT';
    }
    if (activeMission.location === 'momentum-exchange') {
      if (message.startsWith('CISLUNAR MOMENTUM EXCHANGE')) return 'CAPTURE BOTH TRANSFER DRUMS';
      if (message.startsWith('COUNTERMASS MOBILITY')) return 'LATERAL VECTOR BURST';
      if (message.startsWith('MOMENTUM EXCHANGE')) return 'CAPTURE MOMENTUM TRANSFER DRUMS';
      if (message.startsWith('COUNTERMASS WASH')) return 'COUNTERMASS FRONT LIVE';
      if (message.startsWith('TRANSFER REVERSAL')) return 'SECOND WASH CROSSING LANE';
      if (message.startsWith('MAGNETIC LOCK')) return 'MASS-WELL LOCK LIVE';
    }
    return message;
  };
  const transientCue = bossTransitionCue
    ? { kind: 'event', label: bossTransitionCue.kicker, detail: `${bossTransitionCue.title} // ${bossTransitionCue.detail}` }
    : deploymentCueVisible && !hud.dead && !hud.complete
      ? { kind: 'event', label: `DROP VECTOR // OP T${activeMission.operationTier ?? 1}`, detail: activeMission.title }
      : hud.eventT > 0
        ? { kind: 'event', label: 'TACTICAL', detail: tacticalRouteCue(hud.eventText) }
        : statusItems.length > 0
          ? { kind: 'status', label: 'STATUS', detail: statusItems.slice(0, 3).join(' · ') }
          : tutorialCue
            ? { kind: 'tutorial', ...tutorialCue }
            : null;

  return <div className={`game-root class-${hud.classId}`} data-location={activeMission.location} data-mission-presentation="non-blocking-cues" data-compact-layout={compactLayout ? 'true' : 'false'} data-primary-pointer={inputCapabilities.primaryPointer} data-fine-pointer-available={inputCapabilities.finePointerAvailable ? 'true' : 'false'} data-touch-pointer-available={inputCapabilities.touchPointerAvailable ? 'true' : 'false'} data-tutorial-step={tutorialStep} data-class-skill-kit={abilityKit.map(ability => ability.shortName).join("/")} data-class-skill-gear={build.singularTraits.join("+") || "none"} data-standard-repeatable={activeMission.standardRepeatable ? 'true' : 'false'} data-repeatable-family={activeMission.standardRepeatable ? activeMission.archetype : ''} data-objective-complete={objectiveStatus.complete ? 'true' : 'false'} data-objective-progress={objectiveStatus.progress} data-objective-required={objectiveStatus.required} data-objective-direction={objectiveQaDirection} data-objective-range={objectiveQaRange} data-objective-action-ready={objectiveActionReady ? 'true' : 'false'} data-objective-target-id={objectiveTarget?.id ?? ''} data-context-action-id={contextAction?.id ?? ''} data-context-action-label={contextAction?.label ?? ''} data-nearest-hostile-direction={nearestHostileDirection} data-nearest-hostile-range={nearestHostileRange} data-nearest-hostile-aim-x={nearestHostileScreenAim?.x ?? 0} data-nearest-hostile-aim-y={nearestHostileScreenAim?.y ?? 0} data-extraction-hostile-direction={hostileDirection} data-extraction-hostile-range={hostileRange} data-squad-remaining={hud.squadRemaining} data-player-health={hud.hp} data-player-armor={hud.armor} data-player-capacitor={hud.capacitor} data-weapon-mag={hud.mag} data-weapon-heat={hud.heat} data-weapon-reload={hud.reload} data-weapon-venting={hud.venting ? 'true' : 'false'} data-weapon-shots={hud.shots[hud.weapon]} data-damage-dealt={hud.damageDealt} data-extraction-ready={extractionReady ? 'true' : 'false'} onContextMenu={event => event.preventDefault()}>
    {!compactLayout && deploymentCueVisible && !hud.dead && !hud.complete && <div className={`mission-cinematic deployment-cue ${profileSettings.effectIntensity === 'reduced' ? 'reduced-motion' : ''}`} data-presentation="deployment" role="status" aria-live="polite" aria-atomic="true"><small>DROP VECTOR // OP T{activeMission.operationTier ?? 1} · ML {activeMission.monsterLevel ?? 1}</small><b>{activeMission.title}</b><span>{activeMission.locationName} // {activeMission.objective}</span><em>{activeMission.conditionLabels.slice(0, 2).join(' · ') || activeMission.directorPreview}</em></div>}
    {!compactLayout && bossTransitionCue && !hud.dead && !hud.complete && <div className={`mission-cinematic boss-transition-cue ${profileSettings.effectIntensity === 'reduced' ? 'reduced-motion' : ''}`} data-presentation="boss-transition" role="status" aria-live="polite" aria-atomic="true"><small>{bossTransitionCue.kicker}</small><b>{bossTransitionCue.title}</b><span>{bossTransitionCue.detail}</span></div>}
    <div className="mission-chip">OP T{activeMission.operationTier ?? 1} // ML {activeMission.monsterLevel ?? 1} // {activeMission.locationName.toUpperCase()} <span className="mission-build-label">// {buildLabel.toUpperCase()}</span></div>
    <canvas ref={canvasRef} className="game-canvas" aria-label="Vector Combat contract field" aria-describedby="target-lock-status" onPointerMove={onCanvasPointerMove} onPointerDown={onCanvasPointerDown} onPointerUp={onCanvasPointerUp} onPointerCancel={onCanvasPointerUp} onPointerLeave={() => { fireSourcesRef.current.mouse = false; }} />
    <div id="target-lock-status" className="combat-sr-status" role="status" aria-live="polite" aria-atomic="true">{targetAnnouncement}</div>
    <div className="hud-top" data-hud-layer="core"><div className="vitals"><div className="barline"><span>HEALTH</span><div className="bar"><i style={{ width: pct(hud.hp, hud.maxHp) }} /></div><b>{Math.ceil(hud.hp)}</b></div><div className="barline"><span>ARMOR</span><div className="bar armor"><i style={{ width: pct(hud.armor, hud.maxArmor) }} /></div><b>{Math.ceil(hud.armor)}</b></div><div className="barline"><span>CAP</span><div className="bar capacitor"><i style={{ width: pct(hud.capacitor, hud.maxCapacitor) }} /></div><b>{Math.ceil(hud.capacitor)}</b></div></div><div className={`mission-card ${hud.bossActive ? 'boss-objective-card' : ''}`} aria-label="Current combat objective"><b>{hud.bossActive ? 'COMMAND TARGET // ACTIVE' : `${objectiveStatus.label.toUpperCase()} // ${objectiveStatus.progress}/${objectiveStatus.required}`}</b><span>{hud.bossActive ? 'Defeat the target to clear the deep zone' : objectiveStatus.detail}</span></div></div>
    {hud.classId !== 'none' && !hud.dead && (!compactLayout || hud.classActive) && <div className={`class-mechanic-hud class-${hud.classId} ${hud.classActive ? 'active' : ''}`} data-hud-layer="context" aria-label="Class signature status"><img src={operatorClassIconAssets[hud.classId]} alt="" aria-hidden="true" /><div><small>{hud.classLabel}</small><b>{hud.classDetail}</b></div></div>}
    {focusEnemy && !hud.dead && <div className="target-readout" data-hud-layer="context" data-target-id={focusEnemy.id} aria-label={`Assisted target locked: ${focusEnemy.label}`}><header><small>ASSIST LOCK</small><b>{focusEnemy.label.toUpperCase()}</b></header><div className="target-health-track" aria-label="Hostile health"><i style={{ width: pct(focusEnemy.hp, focusEnemy.maxHp) }} /></div>{focusEnemy.armor > 0 && <div className="target-armor-track" aria-label="Hostile armor"><i style={{ width: pct(focusEnemy.armor, focusEnemy.maxArmor) }} /></div>}<div className="target-values"><span>HP {Math.ceil(focusEnemy.hp)} / {Math.ceil(focusEnemy.maxHp)}</span><span className={focusEnemy.maxArmor > 0 && focusEnemy.armor <= 0 ? 'armor-broken' : ''}>{focusEnemy.maxArmor <= 0 ? 'UNARMORED' : focusEnemy.armor > 0 ? `ARMOR ${Math.ceil(focusEnemy.armor)} / ${Math.ceil(focusEnemy.maxArmor)}` : 'ARMOR BROKEN · HEALTH EXPOSED'}</span></div></div>}
    {nearbyLoot && nearbyLootPresentation && !hud.dead && <div className={`loot-radar rarity-${nearbyLoot.rarity.toLowerCase()}`} data-hud-layer="context" style={{ '--loot-color': `#${nearbyLootPresentation.color.toString(16).padStart(6, '0')}` } as React.CSSProperties} aria-label={`${nearbyLootPresentation.label}, ${nearbyLootDirection}, range ${nearbyLootRange}`}><small>DROP ON DECK</small><b><span className="loot-radar-shape" aria-hidden="true">{nearbyLootPresentation.icon}</span>{nearbyLootPresentation.label}</b><span className="loot-radar-meta">{nearbyLootDirection} · RANGE {nearbyLootRange} · ML {nearbyLoot.monsterLevel}</span>{nearbyLoot.rarity === 'Singular' && <span className="loot-radar-signature">✦ CHASE RECOVERY · FIXED RULE REVEALS ON PICKUP</span>}<span className="loot-radar-instruction">Walk over the rarity-shaped beacon to recover it.</span></div>}
    {isMegastructure && !hud.dead && !hud.bossActive && <div className={`mega-objective-chip ${currentOptionalRecovered ? 'complete' : ''}`} data-hud-layer="context"><small>OPTIONAL RECOVERY</small><b>{activeMission.megastructureOptionalLabel ?? 'Derelict archive'}</b><span>{currentOptionalRecovered ? 'BANKED IF YOU EXTRACT' : 'ACT TO TAG · +OPTIONAL EXPEDITION YIELD'}</span></div>}
    {postClearObjective && !hud.dead && <div className="post-clear-objective" data-hud-layer="context" role="status"><small>HOSTILES CLEARED // CONTRACT NOT COMPLETE</small><b>{objectiveStatus.detail}</b><span>{objectiveTarget ? `NEXT ACT // ${objectiveTarget.label.toUpperCase()} // ${objectiveRouteMode} ${objectiveDirection} // RANGE ${objectiveRange}` : 'SYSTEM RECOVERY IN PROGRESS // HOLD THE ZONE'}</span></div>}
    {extractionSweepActive && !hud.dead && <div className="post-clear-objective" data-hud-layer="context" role="status"><small>PRIMARY OBJECTIVE SECURED // EXTRACTION SWEEP</small><b>{hud.squadRemaining} hostile{hud.squadRemaining === 1 ? '' : 's'} remain</b><span>{nearestHostile ? `NEAREST // ${nearestHostile.label.toUpperCase()} // ${hostileRouteMode} ${hostileDirection} // RANGE ${hostileRange}` : 'TACTICAL TRACKER ACQUIRING LAST CONTACT'}</span></div>}
    {hud.bossActive && <div className="boss-hud boss-hud--top" data-hud-layer="context" aria-label="Boss status"><div className="boss-heading"><small>COMMAND TARGET</small><b className="boss-name">{hud.bossLabel.toUpperCase()}</b><span className="boss-phase">P{hud.bossPhase}</span></div><div className="boss-meter-row"><div className="boss-bars" aria-label="Boss health and armor"><i className="boss-health" style={{ width: pct(hud.bossHp, hud.bossMaxHp) }} /><i className="boss-armor" style={{ width: pct(hud.bossArmor, hud.bossMaxArmor) }} /></div><div className="boss-values"><span>HP {Math.ceil(hud.bossHp)} / {Math.ceil(hud.bossMaxHp)}</span><span className={hud.bossMaxArmor > 0 && hud.bossArmor <= 0 ? 'armor-broken' : ''}>{hud.bossMaxArmor <= 0 ? 'UNARMORED' : hud.bossArmor > 0 ? `AR ${Math.ceil(hud.bossArmor)} / ${Math.ceil(hud.bossMaxArmor)}` : 'ARMOR BROKEN · HEALTH EXPOSED'}</span></div></div><div className="boss-status-row">{hud.bossPattern !== 'none' && <small className="boss-tell">{hud.bossPattern.toUpperCase()} TELEGRAPH</small>}{hud.commandTargetMutationNames.length > 0 && <small className="boss-technical">COMMAND PACKAGE // {hud.commandTargetMutationNames.join(' + ')}</small>}{hud.bossPhaseMutationNames.length > 0 && <small className="boss-technical">PHASE MUTATION // {hud.bossPhaseMutationNames.join(' + ')} · {hud.bossPhase === 1 ? 'ARMED' : 'ACTIVE'}</small>}</div></div>}
    {compactLayout && transientCue && !hud.dead && !hud.complete && <div className={`transient-alert-lane ${transientCue.kind}`} data-hud-layer="transient" data-presentation={bossTransitionCue ? 'boss-transition' : deploymentCueVisible ? 'deployment' : undefined} role="status" aria-live="polite" aria-atomic="true">{transientCue.kind === 'event' ? <div className="combat-alert"
      aria-label={hud.eventT > 0 && !bossTransitionCue && !deploymentCueVisible ? hud.eventText : undefined}
      title={hud.eventT > 0 && !bossTransitionCue && !deploymentCueVisible ? hud.eventText : undefined}>
      <small>{transientCue.label}</small><b>{transientCue.detail}</b></div> : transientCue.kind === 'status' ? <div className="status-rack" aria-label="Combat status"><small>{transientCue.label}</small><span>{transientCue.detail}</span></div> : <div className="tutorial-coach"><small>{transientCue.label}</small><b>{transientCue.detail}</b></div>}</div>}
    {!compactLayout && hud.eventT > 0 && <div className="combat-alert">{hud.eventText}</div>}
    {!compactLayout && statusItems.length > 0 && <div className="status-rack" aria-label="Combat status">{statusItems.map(item => <span key={item}>{item}</span>)}</div>}
    <div className="weapon-hud"><small>{weapon.name}</small><strong>{hud.reload > 0 ? 'RLD' : `${hud.mag} / ${weapon.magazine}`}</strong><div className="heat-track"><i style={{ width: `${hud.heat * 100}%` }} /></div><span>{hud.venting ? 'VENTING' : hud.heat >= 0.98 ? 'OVERHEAT · V' : 'HEAT'}</span></div>
    {!compactLayout && visibleConsumables.length > 0 && <div className="combat-consumables" aria-label="Field consumables">{visibleConsumables.map(item => <button key={item.id} aria-label={item.name} disabled={!consumableReady || consumableStock[item.id] <= 0} onClick={() => useConsumable(item.id)}><small>{item.hotkey}</small><b>{item.shortName}</b><span>x{consumableStock[item.id]}</span></button>)}</div>}
    <div className="desktop-actions">{abilityKit.map((ability, index) => <button key={ability.shortName} className="action-chip" aria-label={ability.name} title={ability.description} disabled={!abilityReady[index]} onClick={() => useAbility(index)}>{skillIcons && <img src={skillIcons[index]} alt="" aria-hidden="true" />}<b>{['Q', 'E', 'F'][index]} · {ability.shortName}</b><span>{abilityReady[index] ? `${abilityConfigs[index].cost} CAP` : `${hud.ability[index].toFixed(1)}s`}</span></button>)}<button className="action-chip" disabled={!dodgeReady} onClick={useDodge}><b>SPACE · DODGE</b><span>{dodgeReady ? 'READY' : `${hud.dodge.toFixed(1)}s`}</span></button></div>
    {hud.contextLabel && <button className="context-action" onClick={useInteract}><b>X</b> {hud.contextLabel}</button>}
    {compactLayout && <div className="touch-ui" aria-label="Touch combat controls" data-layout-preset={profileSettings.hudLayoutPreset} data-movement-inset={profileSettings.movementClusterInset} data-movement-lift={profileSettings.movementClusterLift} data-movement-scale={profileSettings.movementClusterScale} data-action-inset={profileSettings.actionClusterInset} data-action-lift={profileSettings.actionClusterLift} data-action-scale={profileSettings.actionClusterScale}>
      <div className="touch-control-cluster movement-control-cluster" data-control-cluster="movement" style={touchClusterStyle(profileSettings, 'movement')}>
        <div className="touch-stick move-stick" aria-label="Movement stick" onPointerDown={event => beginStick('move', event)} onPointerMove={event => updateStick('move', event)} onPointerUp={event => endStick('move', event)} onPointerCancel={event => endStick('move', event)} onLostPointerCapture={event => endStick('move', event)} />
        <div className="touch-utility-rail" aria-label="Field utilities">
          {visibleConsumables.map(item => <button key={item.id} className="touch-button consumable-button" aria-label={item.name} disabled={!consumableReady || consumableStock[item.id] <= 0} onPointerDown={() => useConsumable(item.id)}><span>{item.shortName}</span><small>x{consumableStock[item.id]}</small></button>)}
          {hud.heat > 0.55 && <button className="touch-button vent-button" onPointerDown={() => triggerVent(stateRef.current)}><span>VENT</span><small>{hud.heat >= 0.88 ? 'CRITICAL' : 'HOT'}</small></button>}
        </div>
      </div>
      <div className="touch-control-cluster action-control-cluster" data-control-cluster="action" style={touchClusterStyle(profileSettings, 'action')}>
        <div className="combat-dock" aria-label="Combat actions">
          <div className="touch-ability-fan">
            {abilityKit.map((ability, index) => <button key={ability.shortName} className={`touch-button ability-button ability-${index}`} aria-label={ability.name} title={ability.description} disabled={!abilityReady[index]} onPointerDown={() => useAbility(index, 'touch')}>{skillIcons && <img src={skillIcons[index]} alt="" aria-hidden="true" />}<span>{ability.shortName}</span><small>{abilityReady[index] ? 'READY' : `${hud.ability[index].toFixed(0)}s`}</small></button>)}
          </div>
          <button className="touch-button dodge-button" aria-label="Dodge" disabled={!dodgeReady} onPointerDown={useDodge}><span>DODGE</span><small>{dodgeReady ? 'READY' : `${hud.dodge.toFixed(1)}s`}</small></button>
          <button className="touch-button fire-button" aria-label="Hold to fire with assisted targeting" onPointerDown={() => { feedback.unlock(); fireSourcesRef.current.button = true; const manualTargeting = performance.now() < manualAimUntilRef.current || !!aimStick.current; const targetId = manualTargeting ? null : updateAssistedTarget(stateRef.current, profileSettings.aimAssist); if (manualTargeting) clearAssistedTarget(); advanceTutorial(1); fireCurrent(manualTargeting ? 'manual' : 'acquire', targetId); }} onPointerUp={() => { fireSourcesRef.current.button = false; clearAssistedTarget(); }} onPointerCancel={() => { fireSourcesRef.current.button = false; clearAssistedTarget(); }} onPointerLeave={() => { fireSourcesRef.current.button = false; clearAssistedTarget(); }}><span>FIRE</span><small>{hud.reload > 0 ? 'RELOAD' : hud.heat >= 0.98 ? 'OVERHEAT' : hud.heat >= 0.75 ? `HOT · ${hud.mag}` : `ASSIST · ${hud.mag}`}</small></button>
          {hud.contextLabel && <button className="touch-button interact-button" onPointerDown={useInteract}><span>ACT</span><small>NEARBY</small></button>}
        </div>
      </div>
    </div>}
    <div className="rotate-note">LANDSCAPE RECOMMENDED<span>Controls remain active in portrait; rotate for the clearest combat view.</span></div>
    {!compactLayout && tutorialCue && <div className="tutorial-coach" role="status"><small>{tutorialCue.label}</small><b>{tutorialCue.detail}</b></div>}
    {pendingTransit && !hud.dead && <div className="overlay" role="dialog" aria-label="Megastructure stage transit"><div className="overlay-card extraction-card mega-checkpoint mega-transit-card"><span className="card-kicker">INTERNAL TRANSIT // SPACE {expeditionStageRef.current + 1} → {pendingTransit.nextStage + 1}</span><h2>{pendingTransit.nextMission.megastructureTransitionRoute ?? `Transit to ${pendingTransit.nextMission.locationName}`}</h2><p>{pendingTransit.nextMission.megastructureTransitionDetail ?? 'Internal route is stable. Suit integrity and expedition recoveries remain live through the handoff.'}</p><div className="mega-transit-progress">{mission.megastructureZoneNames?.map((zone, index) => <span key={zone} className={index < pendingTransit.nextStage ? 'secured' : index === pendingTransit.nextStage ? 'next' : ''}><small>{index < pendingTransit.nextStage ? 'SECURED' : index === pendingTransit.nextStage ? 'NEXT' : `SPACE ${index + 1}`}</small><b>{zone}</b></span>)}</div><div className="mega-transit-carry"><span><small>RECOVERY TAGS</small><b>{salvageTags}</b></span><span><small>SUIT HEALTH</small><b>{Math.ceil(hud.hp)} / {Math.ceil(hud.maxHp)}</b></span><span><small>ARMOR</small><b>{Math.ceil(hud.armor)} / {Math.ceil(hud.maxArmor)}</b></span><span><small>TRANSIT SERVICE</small><b>+12 CAP · 35% HEAT VENT</b></span></div><div className="mega-transit-arrival"><small>ARRIVAL CUE</small><b>{pendingTransit.nextMission.megastructureArrivalCue ?? 'DERELICT TRANSIT // NEXT SPACE READY'}</b></div><div className="overlay-actions"><button onClick={() => setPendingTransit(null)}>Return to checkpoint</button><button className="primary" onClick={completeMegastructureTransit}>Enter {mission.megastructureZoneNames?.[pendingTransit.nextStage] ?? 'next space'}</button></div></div></div>}
    {!pendingTransit && extractionReady && !hud.dead && isMegastructure && !finalMegastructureStage && <div className="overlay" role="dialog" aria-label="Megastructure extraction checkpoint"><div className="overlay-card extraction-card mega-checkpoint"><span className="card-kicker">DERELICT SPACE {expeditionStageRef.current + 1}/{megastructureStageCount} SECURED</span><h2>Extract here or continue inward?</h2><p>{salvageTags} recovery tags are bankable now. Suit health and armor will carry into {mission.megastructureZoneNames?.[expeditionStageRef.current + 1] ?? 'the next space'}; weapon heat partially bleeds off during transit.</p><div className="extraction-choice"><button className="safe" onClick={() => onMissionResolve(stateRef.current.telemetry, 'safe', salvageTags, expeditionProgress, stateRef.current.collectedLoot)}><b>Extract expedition</b><span>Bank rewards scaled to {expeditionProgress.zonesCompleted}/{megastructureStageCount} secured spaces and {expeditionProgress.optionalRecovered} optional recoveries.</span></button><button className="deep" onClick={beginMegastructureTransit}><b>Transit deeper</b><span>Review the internal route into space {expeditionStageRef.current + 2}: {mission.megastructureZoneNames?.[expeditionStageRef.current + 1] ?? 'unknown compartment'}.</span></button></div></div></div>}
    {!pendingTransit && extractionReady && !hud.dead && isMegastructure && finalMegastructureStage && !megastructureHasBoss && <div className="overlay" role="dialog" aria-label="Megastructure expedition complete"><div className="overlay-card extraction-card mega-checkpoint"><span className="card-kicker">DERELICT TRAVERSE COMPLETE</span><h2>No command target survived.</h2><p>All {megastructureStageCount} connected spaces are secured. This site ends with a recovery vault rather than a boss signal; {expeditionProgress.optionalRecovered} optional recoveries are currently bankable.</p><div className="overlay-actions"><button className="primary" onClick={() => onMissionResolve(stateRef.current.telemetry, 'safe', salvageTags, expeditionProgress, stateRef.current.collectedLoot)}>Bank full expedition</button></div></div></div>}
    {!pendingTransit && extractionReady && !hud.dead && (!isMegastructure || (finalMegastructureStage && megastructureHasBoss)) && <div className="overlay" role="dialog" aria-label="Extraction decision"><div className="overlay-card extraction-card"><span className="card-kicker">PRIMARY OBJECTIVE SECURED</span><h2>{isMegastructure ? 'The final derelict space is secure.' : mandatoryFinale ? 'The finale target is deeper.' : 'Bank salvage or go deeper?'}</h2><p>{salvageTags} salvage tags are currently recoverable. {isMegastructure ? `The expedition can bank now, or breach the sealed command zone containing ${mission.megastructureBossTarget}.` : mandatoryFinale ? `Safe extraction still banks ordinary rewards, but ${activeMission.deepTarget} remains unresolved and this finale contract will repeat.` : `Safe extraction banks them now. The sealed deep zone contains ${activeMission.deepTarget} and a higher material/equipment reward.`}</p><div className="extraction-choice"><button className="safe" onClick={() => onMissionResolve(stateRef.current.telemetry, 'safe', salvageTags, isMegastructure ? expeditionProgress : undefined, stateRef.current.collectedLoot)}><b>{isMegastructure ? 'Bank full expedition' : mandatoryFinale ? 'Withdraw safely' : 'Extract safely'}</b><span>{isMegastructure ? `Secure all ${megastructureStageCount} spaces without taking the optional boss risk.` : mandatoryFinale ? 'Bank ordinary rewards. Finale progression remains open.' : 'Bank current salvage, reputation, XP and one equipment recovery.'}</span></button><button className="deep" onClick={() => { continueIntoDeepZone(stateRef.current, directorRef.current); setHud(hudFrom(stateRef.current)); }}><b>{isMegastructure ? 'Breach command zone' : mandatoryFinale ? 'Enter finale zone' : 'Continue deeper'}</b><span>{isMegastructure ? `Optional boss: ${mission.megastructureBossTarget}. Deep victory adds the expedition boss multiplier and second recovery.` : mission.escalationFinale ? 'Defeat ORO-7 to clear all three accumulated failure states and finish the escalation.' : mission.campaignFinale ? 'Defeat Survey Custodian Veyra Senn to complete The Black Lattice and bank the chapter evidence.' : mission.storyFinale ? 'Defeat the story target to close the arc and quarantine its trace.' : 'About 65% more salvage, additional reputation, second equipment recovery, boss risk.'}</span></button></div></div></div>}
    {hud.dead && <div className="overlay" role="dialog" aria-label="Operator down"><div className="overlay-card"><span className="card-kicker">SUIT TELEMETRY LOST</span><h2>Operator down</h2><p>Unbanked contract salvage is lost. Permanent equipment, XP, progression, reputation, and ship upgrades remain intact.</p><div className="overlay-actions"><button className="primary" onClick={() => { onAttemptFailed(stateRef.current.telemetry); restart(); }}>{isMegastructure ? 'Restart expedition' : 'Restart contract'}</button><button onClick={() => { onAttemptFailed(stateRef.current.telemetry); onReturnToHub(); }}>Return to Quiet Signal</button></div></div></div>}
    {hud.complete && !hud.dead && <div className="overlay" role="dialog" aria-label="Deep zone complete"><div className="overlay-card combat-complete"><span className="card-kicker">DEEP ZONE SECURED</span><h2>{hud.bossLabel} defeated</h2><p>{isMegastructure ? 'The derelict command target is down. Deep extraction banks the full four-space expedition, optional recoveries, and boss multiplier.' : mandatoryFinale ? 'The required finale target is down. Deep extraction banks the enhanced recovery and advances the operation.' : 'The optional threat is down. Deep extraction banks the higher salvage multiplier and a second equipment recovery.'}</p><div className="telemetry-grid"><span><small>DAMAGE DEALT</small><b>{Math.round(hud.damageDealt)}</b></span><span><small>DAMAGE TAKEN</small><b>{Math.round(hud.damageTaken)}</b></span><span><small>SALVAGE TAGS</small><b>{salvageTags}</b></span><span><small>ABILITY USES</small><b>{hud.abilityUses.reduce((sum, value) => sum + value, 0)}</b></span></div><div className="overlay-actions"><button className="primary" onClick={() => onMissionResolve(stateRef.current.telemetry, 'deep', salvageTags, isMegastructure ? expeditionProgress : undefined, stateRef.current.collectedLoot)}>Deep extract + recover</button><button onClick={restart}>Run contract again</button></div></div></div>}
  </div>;
}
