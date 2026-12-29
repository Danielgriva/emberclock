/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * BossAI — Multi-phase AI choreography for all 5 Chapter Bosses:
 *   1. Vulkan-09 (2 phases)
 *   2. Sister Maren (2 phases)
 *   3. Archon Vex (2 phases)
 *   4. The Eclipse Engine (2 phases)
 *   5. Chronarch Solis (3 phases!)
 */

import type { IAudioEngine } from '../audio';
import { BESTIARY_BY_ID } from '../data';
import { BOSS_STASIS_TIME_SCALE, type ChronoSystem } from '../engine';
import type {
  BossId,
  BossState,
  ChapterId,
  EnemyState,
  PlayerState,
  Projectile,
  Rect,
  StasisField,
  Vec2,
} from '../types';
import { VFX_PALETTE, type VFXManager } from '../vfx';
import { createEnemy } from './EnemyAI';
import { applyPlayerDamage, type ChronoDodgeInfo } from './PlayerCombat';
import { createProjectile } from './ProjectileSystem';
import {
  arcIntersectsCircle,
  clampNum,
  normalizeVec,
  resolveEntityObstacles,
  segmentIntersectsCircle,
  type ObstacleRect,
  type RelicRuntimeState,
} from './RelicHooks';

// ============================================================================
// PUBLIC TYPES
// ============================================================================

export interface ActiveBossBeam {
  origin: Vec2;
  angle: number;
  length: number;
  width: number;
  color: string;
}

export interface BossAIContext {
  boss: BossState;
  player: PlayerState;
  enemies: EnemyState[];
  projectiles: Projectile[];
  obstacles: readonly ObstacleRect[];
  arenaBounds: Rect;
  relicRuntime: RelicRuntimeState;
  chronoSystem?: ChronoSystem;
  stasisFields?: StasisField[];
  emitLifecycleFx?: boolean;
  globalEnemyTimeScale?: number;
  vfx?: VFXManager;
  audio?: IAudioEngine;
  onChronoDodge?: (info: ChronoDodgeInfo) => void;
}

export interface SpawnedBossStasisFieldInfo {
  pos: Vec2;
  radius: number;
  durationSec: number;
  slowFactor: number;
}

export interface BossUpdateResult {
  phaseChanged: boolean;
  newPhase: 1 | 2 | 3;
  calloutLine: string | null;
  defeated: boolean;
  playerDamageTaken: number;
  parriesTriggered: number;
  spawnedEnemies: EnemyState[];
  activeBeams: ActiveBossBeam[];
  spawnedBossStasisFields?: SpawnedBossStasisFieldInfo[];
}

// ============================================================================
// INTERNAL DELAYED EFFECTS & PER-BOSS AUXILIARY STATE
// ============================================================================

interface DelayedAoeZone {
  pos: Vec2;
  radius: number;
  elapsed: number;
  duration: number;
  damage: number;
  color: string;
  accentColor: string;
  spawnShards?: boolean;
}

interface DelayedShadowDash {
  origin: Vec2;
  dir: Vec2;
  length: number;
  elapsed: number;
  duration: number;
  damage: number;
}

interface UndertowPoolFallback {
  pos: Vec2;
  radius: number;
  remaining: number;
  maxDuration: number;
  slowFactor: number;
}

interface BossAuxState {
  patternIndex: number;
  subTimer: number;
  subCounter: number;
  didMeleeHit: boolean;
  beamBaseAngle: number;
  beamSweepDir: 1 | -1;
  beamHitCooldown: number;
  delayedAoes: DelayedAoeZone[];
  shadowDashes: DelayedShadowDash[];
  activeBeams: ActiveBossBeam[];
  introCalloutSent: boolean;
  defeatedTriggered: boolean;
  orbitAngle: number;
  coreDesyncTriggered: boolean;
  counterRipostePending: boolean;
  counterRiposteTimer: number;
  undertowPools: UndertowPoolFallback[];
}

const bossAuxMap = new Map<string, BossAuxState>();
let bossInstanceSeq = 1;
let bossStasisFieldSeq = 1;

function getBossAux(boss: BossState): BossAuxState {
  let aux = bossAuxMap.get(boss.id);
  if (!aux) {
    aux = {
      patternIndex: 0,
      subTimer: 0,
      subCounter: 0,
      didMeleeHit: false,
      beamBaseAngle: 0,
      beamSweepDir: 1,
      beamHitCooldown: 0,
      delayedAoes: [],
      shadowDashes: [],
      activeBeams: [],
      introCalloutSent: false,
      defeatedTriggered: false,
      orbitAngle: 0,
      coreDesyncTriggered: false,
      counterRipostePending: false,
      counterRiposteTimer: 0,
      undertowPools: [],
    };
    bossAuxMap.set(boss.id, aux);
  }
  return aux;
}

export function resetBossRuntime(bossId?: string): void {
  if (bossId) {
    bossAuxMap.delete(bossId);
  } else {
    bossAuxMap.clear();
  }
}

// ============================================================================
// BOSS FACTORY
// ============================================================================

/**
 * Instantiates any of the 5 Chapter Bosses using canonical stats from src/data/bestiary.ts.
 */
export function createBoss(bossId: BossId, spawnPos: Vec2): BossState {
  bossInstanceSeq += 1;
  const spec = BESTIARY_BY_ID[bossId];
  const maxPhases: 2 | 3 = bossId === 'solis' ? 3 : 2;
  const initialShield = bossId === 'maren' ? 120 : bossId === 'eclipse_engine' ? 100 : 0;

  const boss: BossState = {
    id: `boss_${bossId}_${bossInstanceSeq}`,
    bossId,
    name: spec.name,
    title: spec.title,
    chapter: spec.chapter as ChapterId,
    pos: { x: spawnPos.x, y: spawnPos.y },
    vel: { x: 0, y: 0 },
    facing: { x: -1, y: 0 },
    radius: spec.radius,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    shield: initialShield,
    maxShield: initialShield,
    phase: 1,
    maxPhases,
    phaseTransitionTimer: 0,
    pattern: 'idle',
    patternStep: 0,
    patternTimer: 0.75,
    state: 'intro',
    stateTimer: 0.9,
    hitFlashTimer: 0,
    stasisFactor: 1.0,
    enraged: false,
    telegraphKind: 'none',
    telegraphProgress: 0,
    telegraphPos: { x: spawnPos.x, y: spawnPos.y },
    telegraphRadius: 0,
    telegraphAngle: 0,
    weakPointExposed: false,
  };

  getBossAux(boss);
  return boss;
}

// ============================================================================
// MAIN BOSS AI UPDATE LOOP
// ============================================================================

export function updateBossAI(dt: number, ctx: BossAIContext): BossUpdateResult {
  const { boss, player, enemies, projectiles, obstacles, arenaBounds, relicRuntime, vfx, audio } = ctx;
  const globalScale = ctx.globalEnemyTimeScale ?? 1.0;
  const aux = getBossAux(boss);
  const spec = BESTIARY_BY_ID[boss.bossId];

  const result: BossUpdateResult = {
    phaseChanged: false,
    newPhase: boss.phase,
    calloutLine: null,
    defeated: false,
    playerDamageTaken: 0,
    parriesTriggered: 0,
    spawnedEnemies: [],
    activeBeams: [],
    spawnedBossStasisFields: [],
  };

  aux.activeBeams.length = 0;

  // 1. Defeated check
  if (boss.hp <= 0 || boss.state === 'defeated') {
    boss.hp = 0;
    boss.state = 'defeated';
    boss.telegraphKind = 'none';
    boss.telegraphProgress = 0;
    boss.counterStanceTimer = 0;
    boss.overclockTetherActive = false;
    boss.zeroHourPulseTimer = 0;
    if (!aux.defeatedTriggered) {
      aux.defeatedTriggered = true;
      result.defeated = true;
      if (ctx.emitLifecycleFx) {
        vfx?.onEnemyDeath(boss.pos.x, boss.pos.y, spec.colorAccent, true);
        audio?.playSfx('boss_defeat', 1.0, 0.02);
      }
    }
    return result;
  }

  if (boss.hitFlashTimer > 0) {
    boss.hitFlashTimer = Math.max(0, boss.hitFlashTimer - dt);
  }
  if (aux.beamHitCooldown > 0) {
    aux.beamHitCooldown = Math.max(0, aux.beamHitCooldown - dt);
  }

  // Boss stasis factor <= 0.20 satisfies < 0.25 kinetic-storage & interrupt checks while applying 0.35 slow resistance
  const bossTimeScale = boss.stasisFactor < 0.25 ? BOSS_STASIS_TIME_SCALE : boss.stasisFactor;
  const effDt = dt * bossTimeScale * globalScale;

  // Update Eclipse Engine twin Sol/Umbra orbital cores & Stasis vulnerability every tick
  if (boss.bossId === 'eclipse_engine') {
    updateEclipseEngineCores(effDt, boss, aux, ctx);
  }

  // Update standalone Undertow pools fallback (when caller didn't pass chronoSystem)
  tickUndertowFallbackPools(dt, aux, player, vfx);

  // 2. Always tick delayed arena AoEs & Shadow Echo dashes (scaled by effDt!)
  tickDelayedHazards(effDt, boss, aux, player, enemies, projectiles, relicRuntime, result, vfx, audio, ctx.onChronoDodge);

  // 3. Check Phase Transitions (2 phases for bosses 1-4; 3 phases for Chronarch Solis!)
  const hpRatio = boss.maxHp > 0 ? boss.hp / boss.maxHp : 0;
  const targetPhase = computeTargetPhase(boss.bossId, hpRatio);
  if (targetPhase > boss.phase && boss.state !== 'phase_shift') {
    boss.phase = targetPhase;
    boss.state = 'phase_shift';
    boss.phaseTransitionTimer = 1.35;
    boss.stateTimer = 1.35;
    boss.telegraphKind = 'none';
    boss.telegraphProgress = 0;
    boss.weakPointExposed = false;
    boss.counterStanceTimer = 0;
    boss.counterStanceTriggered = false;
    boss.overclockTetherActive = false;
    boss.zeroHourPulseTimer = 0;
    boss.enraged = targetPhase >= 2;
    boss.vel.x = 0;
    boss.vel.y = 0;
    aux.patternIndex = 0;
    aux.subCounter = 0;
    aux.counterRipostePending = false;

    // Refresh Maren's / Eclipse Engine's phase shield
    if (boss.bossId === 'maren') {
      boss.shield = 140;
      boss.maxShield = 140;
    } else if (boss.bossId === 'eclipse_engine') {
      boss.shield = 120;
      boss.maxShield = 120;
    }

    const phaseSpec = spec.phases?.find((p) => p.phase === targetPhase);
    const phaseLabel =
      targetPhase === 3 ? 'PHASE III — ZERO HOUR' : `PHASE II — ${(phaseSpec?.name ?? 'OVERDRIVE').toUpperCase()}`;

    result.phaseChanged = true;
    result.newPhase = targetPhase;
    result.calloutLine = phaseSpec?.calloutLine ?? null;

    vfx?.onBossPhaseTransition(boss.pos.x, boss.pos.y, phaseLabel);
    audio?.playSfx('boss_phase', 1.0, 0.02);
    return result;
  }

  // 4. Special States: intro, phase_shift, staggered
  if (boss.state === 'intro') {
    if (!aux.introCalloutSent) {
      aux.introCalloutSent = true;
      result.calloutLine = spec.phases?.[0]?.calloutLine ?? null;
      if (ctx.emitLifecycleFx) {
        audio?.playSfx('boss_roar', 0.9, 0.04);
      }
    }
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      boss.state = 'move';
      boss.stateTimer = 0.65;
    }
    return result;
  }

  if (boss.state === 'phase_shift') {
    boss.phaseTransitionTimer = Math.max(0, boss.phaseTransitionTimer - dt);
    boss.stateTimer = boss.phaseTransitionTimer;
    // Emit radiating golden/ember shockwave pulse midway
    if (boss.phaseTransitionTimer <= 0) {
      boss.state = 'move';
      boss.stateTimer = 0.4;
      vfx?.spawnShockwave(boss.pos, 220, spec.colorAccent, 0.45, 5);
    }
    return result;
  }

  if (boss.state === 'staggered') {
    boss.stateTimer -= effDt;
    boss.telegraphKind = 'none';
    boss.telegraphProgress = 0;
    boss.counterStanceTimer = 0;
    boss.overclockTetherActive = false;
    boss.zeroHourPulseTimer = 0;
    boss.vel.x *= Math.exp(-9 * effDt);
    boss.vel.y *= Math.exp(-9 * effDt);
    boss.pos.x += boss.vel.x * effDt;
    boss.pos.y += boss.vel.y * effDt;
    resolveEntityObstacles(boss.pos, boss.radius, obstacles, arenaBounds);

    if (boss.stateTimer <= 0) {
      boss.weakPointExposed = false;
      boss.state = 'move';
      boss.stateTimer = 0.55;
    }
    return result;
  }

  // Stasis special interrupt: freezing Vulkan during bull_rush or overheat_nova stuns him!
  if (
    boss.bossId === 'vulkan' &&
    boss.stasisFactor < 0.25 &&
    ((boss.pattern === 'bull_rush' && boss.state === 'attack') ||
      (boss.pattern === 'overheat_nova' &&
        (boss.state === 'attack' || (boss.state === 'windup' && boss.telegraphProgress >= 0.4))))
  ) {
    boss.state = 'staggered';
    boss.stateTimer = 2.0;
    boss.weakPointExposed = true;
    boss.vel.x = 0;
    boss.vel.y = 0;
    vfx?.spawnFloatingText(
      { x: boss.pos.x, y: boss.pos.y - boss.radius - 18 },
      'CORE INTERRUPTED!',
      VFX_PALETTE.stasisAmber,
      1.3,
    );
    return result;
  }

  // Archon Vex Crimson Counter-Stance: Chrono Stasis shatters his defensive guard!
  if (
    boss.bossId === 'vex' &&
    boss.pattern === 'counter_stance' &&
    (boss.counterStanceTimer ?? 0) > 0 &&
    boss.stasisFactor < 0.25
  ) {
    boss.counterStanceTimer = 0;
    boss.counterStanceTriggered = false;
    aux.counterRipostePending = false;
    boss.state = 'staggered';
    boss.stateTimer = 2.0;
    boss.weakPointExposed = true;
    boss.vel.x = 0;
    boss.vel.y = 0;
    vfx?.spawnShockwave(boss.pos, 130, VFX_PALETTE.stasisAmber, 0.35, 5);
    vfx?.spawnFloatingText(
      { x: boss.pos.x, y: boss.pos.y - boss.radius - 18 },
      'STANCE SHATTERED!',
      VFX_PALETTE.stasisAmber,
      1.3,
    );
    audio?.playSfx('stasis_shatter', 0.9, 0.05);
    return result;
  }

  if (!player.alive) {
    boss.vel.x *= Math.exp(-8 * effDt);
    boss.vel.y *= Math.exp(-8 * effDt);
    return result;
  }

  const phaseSpec = spec.phases?.find((p) => p.phase === boss.phase);
  const speedMult = phaseSpec?.speedMult ?? 1.0;
  const cdMult = phaseSpec?.attackCooldownMult ?? 1.0;
  const baseSpeed = spec.speed * speedMult;
  const baseDmg = spec.attackDamage;

  const dirToPlayer = normalizeVec(
    { x: player.pos.x - boss.pos.x, y: player.pos.y - boss.pos.y },
    boss.facing,
  );
  const distToPlayer = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);

  // 5. Boss State Machine: move / idle -> windup -> attack -> recover
  switch (boss.state) {
    case 'idle':
    case 'move': {
      boss.telegraphKind = 'none';
      boss.telegraphProgress = 0;
      boss.weakPointExposed = false;
      boss.facing = dirToPlayer;
      boss.stateTimer -= effDt;

      // Archetype positioning while between attacks
      if (boss.bossId === 'maren' || boss.bossId === 'eclipse_engine') {
        const preferredDist = boss.bossId === 'eclipse_engine' ? 230 : 210;
        const moveSign = distToPlayer < preferredDist - 40 ? -0.7 : distToPlayer > preferredDist + 60 ? 0.85 : 0;
        const strafe = { x: -dirToPlayer.y * aux.beamSweepDir, y: dirToPlayer.x * aux.beamSweepDir };
        boss.vel.x = (dirToPlayer.x * moveSign + strafe.x * 0.6) * baseSpeed;
        boss.vel.y = (dirToPlayer.y * moveSign + strafe.y * 0.6) * baseSpeed;
      } else {
        // Vulkan, Vex, Solis close distance aggressively
        const approach = distToPlayer > boss.radius + 70 ? 1.0 : 0.25;
        boss.vel.x = dirToPlayer.x * baseSpeed * approach;
        boss.vel.y = dirToPlayer.y * baseSpeed * approach;
      }

      if (boss.stateTimer <= 0) {
        const nextPattern = pickNextBossPattern(boss, aux, distToPlayer, enemies);
        beginBossPatternWindup(boss, aux, nextPattern, player, dirToPlayer, arenaBounds, cdMult, audio);
      }
      break;
    }

    case 'windup': {
      boss.stateTimer -= effDt;
      const windupTotal = Math.max(0.1, boss.patternTimer);
      boss.telegraphProgress = clampNum(1 - boss.stateTimer / windupTotal, 0, 1);

      boss.vel.x *= Math.exp(-10 * effDt);
      boss.vel.y *= Math.exp(-10 * effDt);

      // Solis arena-center glide for 12-spoke clockhand_lasers & Phase 3 Zero Hour Time-Stop Shockwave
      if (
        boss.bossId === 'solis' &&
        (boss.pattern === 'clockhand_lasers' || boss.pattern === 'zero_hour_shockwave')
      ) {
        const cx = arenaBounds.x + arenaBounds.w * 0.5;
        const cy = arenaBounds.y + arenaBounds.h * 0.5;
        const glide = 1 - Math.exp(-5.5 * effDt);
        boss.pos.x += (cx - boss.pos.x) * glide;
        boss.pos.y += (cy - boss.pos.y) * glide;
        boss.telegraphPos = { x: boss.pos.x, y: boss.pos.y };
        if (boss.pattern === 'zero_hour_shockwave') {
          boss.zeroHourPulseTimer = Math.max(0, boss.stateTimer);
        }
      }

      // Sister Maren Undertow Time-Freeze tracks player gently for first 35% of windup
      if (boss.pattern === 'undertow_freeze' && boss.telegraphProgress < 0.35) {
        boss.telegraphPos = { x: player.pos.x, y: player.pos.y };
      }

      // Gentle aim tracking in first half of windup for directional attacks
      if (
        boss.telegraphProgress < 0.45 &&
        (boss.telegraphKind === 'line' || boss.telegraphKind === 'cone')
      ) {
        boss.facing = dirToPlayer;
        boss.telegraphAngle = Math.atan2(dirToPlayer.y, dirToPlayer.x);
      }

      pushBossTelegraphToVfx(boss, vfx);

      if (boss.stateTimer <= 0) {
        boss.state = 'attack';
        boss.telegraphProgress = 0;
        aux.didMeleeHit = false;
        aux.subTimer = 0;
        startBossPatternAttack(
          boss,
          aux,
          player,
          enemies,
          projectiles,
          arenaBounds,
          baseDmg,
          result,
          ctx,
          vfx,
          audio,
        );
      }
      break;
    }

    case 'attack': {
      boss.stateTimer -= effDt;
      updateBossPatternAttack(
        effDt,
        boss,
        aux,
        player,
        enemies,
        projectiles,
        obstacles,
        arenaBounds,
        relicRuntime,
        baseDmg,
        result,
        ctx,
        vfx,
        audio,
      );

      if (boss.state !== 'attack') {
        // Staggered mid-attack by parry or wall collision!
        break;
      }

      if (boss.stateTimer <= 0) {
        // Clean up pattern-specific flags
        if (boss.pattern === 'overclock_tether') {
          boss.overclockTetherActive = false;
        }
        if (boss.pattern === 'zero_hour_shockwave') {
          boss.zeroHourPulseTimer = 0;
        }
        if (boss.pattern === 'counter_stance') {
          const triggered = Boolean(boss.counterStanceTriggered);
          boss.counterStanceTimer = 0;
          boss.counterStanceTriggered = false;
          aux.counterRipostePending = false;
          if (!triggered) {
            // Waiting out Vex's stance leaves a brief counter-window
            boss.weakPointExposed = true;
          }
        }
        // Multi-step combos (Vex 3-beat duelist combo, Solis 3-dash combo)
        if (handleMultiStepContinuation(boss, aux, player, dirToPlayer, audio)) {
          break;
        }
        boss.state = 'recover';
        boss.telegraphKind = 'none';
        boss.stateTimer = Math.max(0.32, 0.62 * cdMult);
      }
      break;
    }

    case 'recover': {
      boss.stateTimer -= effDt;
      boss.telegraphKind = 'none';
      boss.overclockTetherActive = false;
      boss.counterStanceTimer = 0;
      boss.vel.x *= Math.exp(-9 * effDt);
      boss.vel.y *= Math.exp(-9 * effDt);
      if (boss.stateTimer <= 0) {
        boss.weakPointExposed = false;
        boss.state = 'move';
        boss.stateTimer = Math.max(0.35, 0.72 * cdMult);
      }
      break;
    }
  }

  // 6. Integrate Boss Position & Arena Collision (detect Vulkan wall-slam stun!)
  boss.pos.x += boss.vel.x * effDt;
  boss.pos.y += boss.vel.y * effDt;
  const hitWall = resolveEntityObstacles(boss.pos, boss.radius, obstacles, arenaBounds);

  if (hitWall && boss.bossId === 'vulkan' && boss.pattern === 'bull_rush' && boss.state === 'attack') {
    boss.state = 'staggered';
    boss.stateTimer = 1.9;
    boss.weakPointExposed = true;
    boss.vel.x = 0;
    boss.vel.y = 0;
    vfx?.onBossSlam(boss.pos.x, boss.pos.y, 110);
    vfx?.spawnFloatingText(
      { x: boss.pos.x, y: boss.pos.y - boss.radius - 18 },
      'WALL STUN!',
      VFX_PALETTE.solarGold,
      1.3,
    );
    audio?.playSfx('boss_slam', 0.95, 0.05);
  }

  // 7. Body Contact Damage
  if (player.alive && boss.state !== 'recover' && boss.state !== 'windup') {
    const dist = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);
    if (dist < player.radius + boss.radius - 4) {
      const contactRes = applyPlayerDamage(player, spec.contactDamage, boss.pos, relicRuntime, {
        parryable: false,
        attackerBoss: boss,
        enemies,
        boss,
        chronoSystem: ctx.chronoSystem,
        vfx,
        audio,
        knockback: 220,
        onChronoDodge: ctx.onChronoDodge,
      });
      result.playerDamageTaken += contactRes.damageTaken;
    }
  }

  result.activeBeams = aux.activeBeams.slice();
  return result;
}

// ============================================================================
// PHASE THRESHOLDS & PATTERN SELECTION
// ============================================================================

function computeTargetPhase(bossId: BossId, hpRatio: number): 1 | 2 | 3 {
  if (bossId === 'solis') {
    if (hpRatio <= 0.33) return 3;
    if (hpRatio <= 0.66) return 2;
    return 1;
  }
  const p2Threshold = bossId === 'vex' ? 0.48 : 0.5;
  return hpRatio <= p2Threshold ? 2 : 1;
}

function countLiveSummons(enemies: readonly EnemyState[]): number {
  let count = 0;
  for (const e of enemies) {
    if (e.state !== 'dead' && e.hp > 0) count += 1;
  }
  return count;
}

function pickNextBossPattern(
  boss: BossState,
  aux: BossAuxState,
  _distToPlayer: number,
  enemies: readonly EnemyState[],
): string {
  const liveAdds = countLiveSummons(enemies);
  let pool: readonly string[];

  switch (boss.bossId) {
    case 'vulkan':
      pool =
        boss.phase === 1
          ? ['piston_slam', 'molten_spread', 'bull_rush']
          : ['piston_slam', 'overheat_nova', 'bull_rush', 'furnace_mortar_rain', 'molten_spread'];
      break;

    case 'maren':
      pool =
        boss.phase === 1
          ? ['clepsydra_spiral', 'undertow_freeze', 'tide_sweep', 'water_blink']
          : liveAdds < 2
            ? ['dual_spiral_barrage', 'undertow_freeze', 'summon_acolytes', 'tide_sweep', 'water_blink']
            : ['dual_spiral_barrage', 'undertow_freeze', 'tide_sweep', 'water_blink', 'clepsydra_spiral'];
      break;

    case 'vex':
      pool =
        boss.phase === 1
          ? ['pendulum_dash', 'duelist_combo', 'saw_blades', 'temporal_feint']
          : ['shadow_echo_dash', 'counter_stance', 'duelist_combo', 'cross_arena_cleave', 'temporal_feint'];
      break;

    case 'eclipse_engine':
      pool =
        boss.phase === 1
          ? liveAdds < 2
            ? ['dual_core_laser', 'solar_shadow_rings', 'orb_turrets']
            : ['dual_core_laser', 'solar_shadow_rings']
          : ['overdrive_beam_cross', 'overclock_tether', 'homing_eclipse_salvo', 'solar_shadow_rings'];
      break;

    case 'solis':
      if (boss.phase === 1) {
        pool = ['sundial_blades', 'solar_arcs', 'judgement_pillars'];
      } else if (boss.phase === 2) {
        pool =
          liveAdds < 2
            ? ['time_fracture', 'rapid_dash_combo', 'summon_drones', 'sundial_blades']
            : ['time_fracture', 'rapid_dash_combo', 'solar_arcs', 'sundial_blades'];
      } else {
        pool = ['zero_hour_shockwave', 'clockhand_lasers', 'meteoric_slam', 'chrono_orb_punish', 'rapid_dash_combo'];
      }
      break;
  }

  const chosen = pool[aux.patternIndex % pool.length] ?? pool[0];
  aux.patternIndex += 1;
  return chosen;
}

// ============================================================================
// PATTERN WINDUP & TELEGRAPHS
// ============================================================================

function beginBossPatternWindup(
  boss: BossState,
  aux: BossAuxState,
  pattern: string,
  player: PlayerState,
  dirToPlayer: Vec2,
  _arenaBounds: Rect,
  cdMult: number,
  audio?: IAudioEngine,
): void {
  boss.pattern = pattern;
  boss.patternStep = 0;
  boss.state = 'windup';
  boss.facing = dirToPlayer;
  const aimAngle = Math.atan2(dirToPlayer.y, dirToPlayer.x);
  boss.telegraphAngle = aimAngle;
  boss.telegraphPos = { x: boss.pos.x, y: boss.pos.y };
  aux.beamSweepDir = aux.beamSweepDir === 1 ? -1 : 1;

  let windupSec = 0.68;

  switch (pattern) {
    // --- VULKAN-09 ---
    case 'piston_slam':
      windupSec = 0.72;
      boss.telegraphKind = 'aoe';
      boss.telegraphRadius = 140;
      boss.telegraphPos = { x: boss.pos.x, y: boss.pos.y };
      break;
    case 'molten_spread':
      windupSec = 0.56;
      boss.telegraphKind = 'cone';
      boss.telegraphRadius = 250;
      break;
    case 'bull_rush':
      windupSec = 0.7;
      boss.telegraphKind = 'line';
      boss.telegraphRadius = 420;
      break;
    case 'overheat_nova':
      windupSec = 0.85;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 190;
      break;
    case 'furnace_mortar_rain':
      windupSec = 0.6;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 110;
      break;

    // --- SISTER MAREN ---
    case 'clepsydra_spiral':
    case 'dual_spiral_barrage':
      windupSec = 0.62;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 125;
      break;
    case 'tide_sweep':
      windupSec = 0.72;
      boss.telegraphKind = 'sweep';
      boss.telegraphRadius = 360;
      aux.beamBaseAngle = aimAngle - aux.beamSweepDir * 0.75;
      boss.telegraphAngle = aux.beamBaseAngle;
      break;
    case 'water_blink':
      windupSec = 0.52;
      boss.telegraphKind = 'aoe';
      boss.telegraphRadius = 125;
      break;
    case 'summon_acolytes':
      windupSec = 0.68;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 140;
      break;
    case 'undertow_freeze':
      windupSec = 0.68;
      boss.telegraphKind = 'aoe';
      boss.telegraphRadius = 145;
      boss.telegraphPos = { x: player.pos.x, y: player.pos.y };
      break;

    // --- ARCHON VEX ---
    case 'pendulum_dash':
    case 'shadow_echo_dash':
      windupSec = 0.52;
      boss.telegraphKind = 'line';
      boss.telegraphRadius = 380;
      break;
    case 'counter_stance':
      windupSec = 0.38;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 115;
      break;
    case 'duelist_combo':
      windupSec = 0.44;
      boss.telegraphKind = 'cone';
      boss.telegraphRadius = 126;
      break;
    case 'saw_blades':
    case 'cross_arena_cleave':
      windupSec = 0.55;
      boss.telegraphKind = 'cone';
      boss.telegraphRadius = 260;
      break;
    case 'temporal_feint':
      windupSec = 0.46;
      boss.telegraphKind = 'aoe';
      boss.telegraphRadius = 64;
      boss.telegraphPos = {
        x: player.pos.x - player.facing.x * 76,
        y: player.pos.y - player.facing.y * 76,
      };
      break;

    // --- THE ECLIPSE ENGINE ---
    case 'dual_core_laser':
      windupSec = 0.78;
      boss.telegraphKind = 'sweep';
      boss.telegraphRadius = 460;
      aux.beamBaseAngle = aimAngle - aux.beamSweepDir * 0.55;
      boss.telegraphAngle = aux.beamBaseAngle;
      break;
    case 'solar_shadow_rings':
      windupSec = 0.72;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 210;
      break;
    case 'orb_turrets':
      windupSec = 0.62;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 140;
      break;
    case 'overdrive_beam_cross':
      windupSec = 0.85;
      boss.telegraphKind = 'sweep';
      boss.telegraphRadius = 480;
      aux.beamBaseAngle = aimAngle + Math.PI * 0.25;
      boss.telegraphAngle = aux.beamBaseAngle;
      break;
    case 'overclock_tether':
      windupSec = 0.68;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 195;
      break;
    case 'homing_eclipse_salvo':
      windupSec = 0.6;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 140;
      break;

    // --- CHRONARCH SOLIS (3 PHASES!) ---
    case 'sundial_blades':
      windupSec = 0.58;
      boss.telegraphKind = 'cone';
      boss.telegraphRadius = 280;
      break;
    case 'solar_arcs':
      windupSec = 0.54;
      boss.telegraphKind = 'cone';
      boss.telegraphRadius = 150;
      break;
    case 'judgement_pillars':
    case 'time_fracture':
      windupSec = 0.55;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 130;
      break;
    case 'summon_drones':
      windupSec = 0.65;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 140;
      break;
    case 'rapid_dash_combo':
      windupSec = 0.44;
      boss.telegraphKind = 'line';
      boss.telegraphRadius = 360;
      break;
    case 'clockhand_lasers':
      windupSec = 0.88;
      boss.telegraphKind = 'sweep';
      boss.telegraphRadius = 540;
      aux.beamBaseAngle = aimAngle + 0.35;
      boss.telegraphAngle = aux.beamBaseAngle;
      break;
    case 'zero_hour_shockwave':
      windupSec = 1.15;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 340;
      boss.zeroHourPulseTimer = 1.15;
      break;
    case 'meteoric_slam':
      windupSec = 0.82;
      boss.telegraphKind = 'aoe';
      boss.telegraphRadius = 175;
      boss.telegraphPos = { x: player.pos.x, y: player.pos.y };
      break;
    case 'chrono_orb_punish':
      windupSec = 0.65;
      boss.telegraphKind = 'ring';
      boss.telegraphRadius = 150;
      break;
  }

  const scaled = Math.max(0.32, windupSec * Math.max(0.75, cdMult));
  boss.patternTimer = scaled;
  boss.stateTimer = scaled;
  audio?.playSfx('boss_telegraph', 0.72, 0.05);
}

function pushBossTelegraphToVfx(boss: BossState, vfx?: VFXManager): void {
  if (!vfx || boss.telegraphKind === 'none') return;
  const p = boss.telegraphProgress;
  const spec = BESTIARY_BY_ID[boss.bossId];
  const color = spec.colorAccent;

  switch (boss.telegraphKind) {
    case 'aoe':
      vfx.lighting.pushTelegraph({
        shape: 'circle',
        x: boss.telegraphPos.x,
        y: boss.telegraphPos.y,
        radius: boss.telegraphRadius,
        progress: p,
        color,
        accentColor: VFX_PALETTE.solarGold,
      });
      break;

    case 'ring':
      if (boss.pattern === 'zero_hour_shockwave') {
        vfx.lighting.pushTelegraph({
          shape: 'ring',
          x: boss.pos.x,
          y: boss.pos.y,
          radius: boss.telegraphRadius,
          innerRadius: 95,
          progress: p,
          color: VFX_PALETTE.stasisAmber,
          accentColor: VFX_PALETTE.parchmentIvory,
        });
      } else {
        vfx.lighting.pushTelegraph({
          shape: 'circle',
          x: boss.telegraphPos.x,
          y: boss.telegraphPos.y,
          radius: boss.telegraphRadius,
          progress: p,
          color,
          accentColor: VFX_PALETTE.solarGold,
        });
      }
      break;

    case 'cone':
      vfx.lighting.pushTelegraph({
        shape: 'cone',
        x: boss.pos.x,
        y: boss.pos.y,
        radius: boss.telegraphRadius,
        angle: boss.telegraphAngle,
        spread: Math.PI * 0.7,
        progress: p,
        color,
        accentColor: VFX_PALETTE.solarGold,
      });
      break;

    case 'line':
      vfx.lighting.pushTelegraph({
        shape: 'line',
        x: boss.pos.x,
        y: boss.pos.y,
        length: boss.telegraphRadius,
        width: boss.radius * 1.35,
        angle: boss.telegraphAngle,
        progress: p,
        color,
        accentColor: VFX_PALETTE.solarGold,
      });
      break;

    case 'sweep': {
      // Show laser beam preview lines depending on pattern!
      const spokeCount =
        boss.pattern === 'clockhand_lasers'
          ? 6
          : boss.pattern === 'overdrive_beam_cross'
            ? 4
            : boss.pattern === 'dual_core_laser'
              ? 2
              : 1;
      for (let k = 0; k < spokeCount; k += 1) {
        const angle =
          spokeCount === 2
            ? boss.telegraphAngle + (k === 0 ? -0.32 : 0.32)
            : boss.telegraphAngle + (k * Math.PI * 2) / spokeCount;
        vfx.lighting.pushTelegraph({
          shape: 'line',
          x: boss.pos.x,
          y: boss.pos.y,
          length: boss.telegraphRadius,
          width: 24,
          angle,
          progress: p,
          color: boss.bossId === 'maren' ? VFX_PALETTE.oxidizedSeafoam : VFX_PALETTE.emberVermilion,
          accentColor: VFX_PALETTE.solarGold,
        });
      }
      break;
    }
  }
}

// ============================================================================
// PATTERN EXECUTION START
// ============================================================================

function startBossPatternAttack(
  boss: BossState,
  aux: BossAuxState,
  player: PlayerState,
  enemies: EnemyState[],
  projectiles: Projectile[],
  arenaBounds: Rect,
  baseDmg: number,
  result: BossUpdateResult,
  ctx: BossAIContext,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): void {
  const angle = boss.telegraphAngle;
  aux.subCounter = 0;
  aux.subTimer = 0;

  switch (boss.pattern) {
    // ======================== VULKAN-09 ========================
    case 'piston_slam': {
      boss.stateTimer = 0.28;
      vfx?.onBossSlam(boss.pos.x, boss.pos.y, 145);
      audio?.playSfx('boss_slam', 0.95, 0.04);
      // Radial 8-orb molten slag wave
      const count = boss.phase >= 2 ? 10 : 8;
      for (let k = 0; k < count; k += 1) {
        const a = (k * Math.PI * 2) / count + angle * 0.25;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'molten_orb',
            pos: { x: boss.pos.x + Math.cos(a) * boss.radius, y: boss.pos.y + Math.sin(a) * boss.radius },
            vel: { x: Math.cos(a) * 250, y: Math.sin(a) * 250 },
            radius: 10,
            damage: Math.round(baseDmg * 0.8),
            lifetime: 2.6,
            color: VFX_PALETTE.emberVermilion,
          }),
        );
      }
      break;
    }

    case 'molten_spread': {
      boss.stateTimer = 0.25;
      const bolts = boss.phase >= 2 ? 7 : 5;
      const mid = (bolts - 1) * 0.5;
      for (let i = 0; i < bolts; i += 1) {
        const a = angle + (i - mid) * 0.18;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'molten_orb',
            pos: { x: boss.pos.x + Math.cos(a) * 34, y: boss.pos.y + Math.sin(a) * 34 },
            vel: { x: Math.cos(a) * 310, y: Math.sin(a) * 310 },
            radius: 10,
            damage: Math.round(baseDmg * 0.85),
            lifetime: 2.4,
            color: VFX_PALETTE.moltenCrimson,
          }),
        );
      }
      audio?.playSfx('projectile_fire', 0.9, 0.06);
      break;
    }

    case 'bull_rush': {
      boss.stateTimer = 0.72;
      boss.vel.x = Math.cos(angle) * 490;
      boss.vel.y = Math.sin(angle) * 490;
      audio?.playSfx('boss_roar', 0.85, 0.06);
      break;
    }

    case 'overheat_nova': {
      boss.stateTimer = 0.4;
      vfx?.onBossSlam(boss.pos.x, boss.pos.y, 195);
      audio?.playSfx('boss_slam', 1.0, 0.04);
      // Overheated 12-orb ring of fire!
      for (let k = 0; k < 12; k += 1) {
        const a = (k * Math.PI * 2) / 12;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'molten_orb',
            pos: { x: boss.pos.x + Math.cos(a) * 38, y: boss.pos.y + Math.sin(a) * 38 },
            vel: { x: Math.cos(a) * 230, y: Math.sin(a) * 230 },
            radius: 11,
            damage: Math.round(baseDmg * 0.85),
            lifetime: 2.8,
            color: VFX_PALETTE.emberVermilion,
          }),
        );
      }
      break;
    }

    case 'furnace_mortar_rain': {
      boss.stateTimer = 0.55;
      // Drop 4 staggered telegraphed AoE furnace mortars across arena (1 aimed at player, 3 around)
      for (let k = 0; k < 4; k += 1) {
        const target =
          k === 0
            ? { x: player.pos.x, y: player.pos.y }
            : randomArenaPoint(arenaBounds, 90);
        aux.delayedAoes.push({
          pos: target,
          radius: 88,
          elapsed: -k * 0.24,
          duration: 0.95,
          damage: Math.round(baseDmg * 0.9),
          color: VFX_PALETTE.emberVermilion,
          accentColor: VFX_PALETTE.solarGold,
          spawnShards: true,
        });
      }
      audio?.playSfx('boss_roar', 0.75, 0.08);
      break;
    }

    // ======================== SISTER MAREN ========================
    case 'clepsydra_spiral': {
      boss.stateTimer = 1.2;
      aux.beamBaseAngle = angle;
      audio?.playSfx('projectile_fire', 0.85, 0.05);
      break;
    }

    case 'dual_spiral_barrage': {
      boss.stateTimer = 1.65;
      aux.beamBaseAngle = angle;
      // Also drop 2 delayed undertow tidal rings near player
      for (let k = 0; k < 2; k += 1) {
        aux.delayedAoes.push({
          pos: {
            x: clampNum(player.pos.x + (k === 0 ? 0 : (Math.random() - 0.5) * 180), arenaBounds.x + 80, arenaBounds.x + arenaBounds.w - 80),
            y: clampNum(player.pos.y + (k === 0 ? 0 : (Math.random() - 0.5) * 180), arenaBounds.y + 80, arenaBounds.y + arenaBounds.h - 80),
          },
          radius: 95,
          elapsed: -k * 0.38,
          duration: 0.95,
          damage: Math.round(baseDmg * 0.85),
          color: VFX_PALETTE.verdigrisTeal,
          accentColor: VFX_PALETTE.oxidizedSeafoam,
        });
      }
      audio?.playSfx('projectile_fire', 0.9, 0.04);
      break;
    }

    case 'tide_sweep': {
      boss.stateTimer = 1.05;
      audio?.playSfx('boss_laser', 0.85, 0.05);
      break;
    }

    case 'water_blink': {
      boss.stateTimer = 0.35;
      // Leave delayed tidal ring burst at departure point!
      aux.delayedAoes.push({
        pos: { x: boss.pos.x, y: boss.pos.y },
        radius: 125,
        elapsed: 0,
        duration: 0.55,
        damage: Math.round(baseDmg * 0.9),
        color: VFX_PALETTE.verdigrisTeal,
        accentColor: VFX_PALETTE.oxidizedSeafoam,
      });
      // Teleport across arena center from player
      const centerX = arenaBounds.x + arenaBounds.w * 0.5;
      const centerY = arenaBounds.y + arenaBounds.h * 0.5;
      const destX = clampNum(centerX + (centerX - player.pos.x) * 0.72, arenaBounds.x + 90, arenaBounds.x + arenaBounds.w - 90);
      const destY = clampNum(centerY + (centerY - player.pos.y) * 0.72, arenaBounds.y + 90, arenaBounds.y + arenaBounds.h - 90);
      vfx?.onRewind(boss.pos.x, boss.pos.y, destX, destY);
      boss.pos.x = destX;
      boss.pos.y = destY;
      audio?.playSfx('echo_spawn', 0.8, 0.06);
      break;
    }

    case 'summon_acolytes': {
      boss.stateTimer = 0.5;
      const toSpawn = Math.max(0, 2 - countLiveSummons(enemies));
      for (let i = 0; i < toSpawn; i += 1) {
        const offset = (i === 0 ? -1 : 1) * 110;
        const sx = clampNum(boss.pos.x + offset, arenaBounds.x + 70, arenaBounds.x + arenaBounds.w - 70);
        const sy = clampNum(boss.pos.y + 60, arenaBounds.y + 70, arenaBounds.y + arenaBounds.h - 70);
        const add = createEnemy('chronomancer_acolyte', sx, sy, 1.0, false);
        enemies.push(add);
        result.spawnedEnemies.push(add);
        vfx?.spawnShockwave({ x: sx, y: sy }, 65, VFX_PALETTE.verdigrisTeal, 0.35, 3);
      }
      audio?.playSfx('echo_spawn', 0.9, 0.05);
      break;
    }

    case 'undertow_freeze': {
      boss.stateTimer = 0.45;
      const poolPos: Vec2 = {
        x: clampNum(boss.telegraphPos.x, arenaBounds.x + 80, arenaBounds.x + arenaBounds.w - 80),
        y: clampNum(boss.telegraphPos.y, arenaBounds.y + 80, arenaBounds.y + arenaBounds.h - 80),
      };
      const poolRadius = 145;
      const poolDuration = 4.0;
      const poolSlowFactor = 0.42;

      if (ctx.chronoSystem) {
        ctx.chronoSystem.addBossStasisField(poolPos, poolRadius, poolDuration, poolSlowFactor);
      } else if (ctx.stasisFields) {
        bossStasisFieldSeq += 1;
        ctx.stasisFields.push({
          id: `boss_undertow_${bossStasisFieldSeq}`,
          pos: { x: poolPos.x, y: poolPos.y },
          radius: poolRadius,
          lifetime: poolDuration,
          maxLifetime: poolDuration,
          slowFactor: poolSlowFactor,
          owner: 'boss',
          trappedProjectiles: 0,
        });
      } else {
        aux.undertowPools.push({
          pos: { x: poolPos.x, y: poolPos.y },
          radius: poolRadius,
          remaining: poolDuration,
          maxDuration: poolDuration,
          slowFactor: poolSlowFactor,
        });
      }

      result.spawnedBossStasisFields?.push({
        pos: { x: poolPos.x, y: poolPos.y },
        radius: poolRadius,
        durationSec: poolDuration,
        slowFactor: poolSlowFactor,
      });

      vfx?.spawnShockwave(poolPos, poolRadius, VFX_PALETTE.verdigrisTeal, 0.42, 5);
      vfx?.spawnFloatingText(
        { x: poolPos.x, y: poolPos.y - 26 },
        'UNDERTOW STASIS!',
        VFX_PALETTE.oxidizedSeafoam,
        1.15,
      );
      audio?.playSfx('stasis_cast', 0.92, 0.04);
      break;
    }

    // ======================== ARCHON VEX ========================
    case 'counter_stance': {
      boss.stateTimer = 0.9;
      boss.counterStanceTimer = 0.9;
      boss.counterStanceTriggered = false;
      aux.counterRipostePending = false;
      aux.counterRiposteTimer = 0;
      boss.vel.x = 0;
      boss.vel.y = 0;
      vfx?.spawnShockwave(boss.pos, 115, VFX_PALETTE.moltenCrimson, 0.3, 4);
      vfx?.spawnFloatingText(
        { x: boss.pos.x, y: boss.pos.y - boss.radius - 18 },
        'COUNTER-STANCE!',
        VFX_PALETTE.moltenCrimson,
        1.2,
      );
      audio?.playSfx('parry_clang', 0.88, 0.05);
      break;
    }

    case 'pendulum_dash':
    case 'shadow_echo_dash': {
      boss.stateTimer = 0.36;
      const dashDir = { x: Math.cos(angle), y: Math.sin(angle) };
      const startPos = { x: boss.pos.x, y: boss.pos.y };
      boss.vel.x = dashDir.x * 620;
      boss.vel.y = dashDir.y * 620;
      vfx?.onBossSweep(boss.pos.x, boss.pos.y, angle, 118, Math.PI * 0.85, VFX_PALETTE.burnishedBrass);
      audio?.playSfx('dash_whoosh', 0.95, 0.06);

      // Phase 2 Shadow Echo mimics Vex's pendulum dash 0.72s later!
      if (boss.pattern === 'shadow_echo_dash' || boss.phase >= 2) {
        aux.shadowDashes.push({
          origin: startPos,
          dir: dashDir,
          length: 340,
          elapsed: 0,
          duration: 0.75,
          damage: Math.round(baseDmg * 0.85),
        });
      }
      break;
    }

    case 'duelist_combo': {
      boss.stateTimer = 0.24;
      const step = boss.patternStep;
      boss.vel.x = Math.cos(angle) * (step === 2 ? 320 : 220);
      boss.vel.y = Math.sin(angle) * (step === 2 ? 320 : 220);
      vfx?.onBossSweep(
        boss.pos.x,
        boss.pos.y,
        angle,
        step === 2 ? 138 : 118,
        step === 2 ? Math.PI * 1.1 : Math.PI * 0.85,
        step === 2 ? VFX_PALETTE.emberVermilion : VFX_PALETTE.solarGold,
        step === 1,
      );
      audio?.playSfx(step === 2 ? 'heavy_slash' : 'slash_2', 0.9, 0.05);
      break;
    }

    case 'saw_blades':
    case 'cross_arena_cleave': {
      boss.stateTimer = 0.35;
      const count = boss.pattern === 'cross_arena_cleave' ? 5 : 3;
      const mid = (count - 1) * 0.5;
      for (let i = 0; i < count; i += 1) {
        const a = angle + (i - mid) * 0.25;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'pendulum_blade',
            pos: { x: boss.pos.x + Math.cos(a) * 32, y: boss.pos.y + Math.sin(a) * 32 },
            vel: { x: Math.cos(a) * 340, y: Math.sin(a) * 340 },
            radius: 13,
            damage: Math.round(baseDmg * 0.85),
            lifetime: 2.8,
            color: VFX_PALETTE.burnishedBrass,
          }),
        );
      }
      audio?.playSfx('slash_3', 0.9, 0.08);
      break;
    }

    case 'temporal_feint': {
      boss.stateTimer = 0.26;
      vfx?.spawnBurst({
        pos: boss.pos,
        kind: 'echo_trail',
        count: 16,
        color: VFX_PALETTE.solarGold,
        speedMin: 50,
        speedMax: 160,
        lifeMin: 0.2,
        lifeMax: 0.4,
      });
      boss.pos.x = clampNum(boss.telegraphPos.x, arenaBounds.x + 60, arenaBounds.x + arenaBounds.w - 60);
      boss.pos.y = clampNum(boss.telegraphPos.y, arenaBounds.y + 60, arenaBounds.y + arenaBounds.h - 60);
      const slashDir = normalizeVec({ x: player.pos.x - boss.pos.x, y: player.pos.y - boss.pos.y });
      boss.facing = slashDir;
      boss.telegraphAngle = Math.atan2(slashDir.y, slashDir.x);
      boss.vel.x = slashDir.x * 260;
      boss.vel.y = slashDir.y * 260;
      vfx?.onBossSweep(boss.pos.x, boss.pos.y, boss.telegraphAngle, 120, Math.PI * 0.95, VFX_PALETTE.solarGold);
      audio?.playSfx('slash_2', 0.9, 0.08);
      break;
    }

    // ======================== THE ECLIPSE ENGINE ========================
    case 'dual_core_laser': {
      boss.stateTimer = 1.6;
      audio?.playSfx('boss_laser', 0.95, 0.03);
      break;
    }

    case 'overdrive_beam_cross': {
      boss.stateTimer = 2.6;
      audio?.playSfx('boss_laser', 1.0, 0.02);
      break;
    }

    case 'overclock_tether': {
      boss.stateTimer = 1.8;
      boss.overclockTetherActive = true;
      aux.subCounter = 0;
      vfx?.spawnShockwave(boss.pos, 165, VFX_PALETTE.solarGold, 0.36, 4);
      vfx?.spawnFloatingText(
        { x: boss.pos.x, y: boss.pos.y - boss.radius - 18 },
        'OVERCLOCK TETHER!',
        VFX_PALETTE.solarGold,
        1.2,
      );
      audio?.playSfx('boss_laser', 0.95, 0.04);
      break;
    }

    case 'solar_shadow_rings': {
      boss.stateTimer = 0.45;
      vfx?.onBossSlam(boss.pos.x, boss.pos.y, 215);
      audio?.playSfx('boss_slam', 0.9, 0.04);
      // 10-way alternating Solar/Umbra radial bolts
      const count = boss.phase >= 2 ? 12 : 10;
      for (let k = 0; k < count; k += 1) {
        const a = (k * Math.PI * 2) / count;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: k % 2 === 0 ? 'ember_bolt' : 'chrono_shard',
            pos: { x: boss.pos.x + Math.cos(a) * 44, y: boss.pos.y + Math.sin(a) * 44 },
            vel: { x: Math.cos(a) * 260, y: Math.sin(a) * 260 },
            radius: 10,
            damage: Math.round(baseDmg * 0.8),
            lifetime: 2.6,
            color: k % 2 === 0 ? VFX_PALETTE.emberVermilion : VFX_PALETTE.solarGold,
          }),
        );
      }
      break;
    }

    case 'orb_turrets': {
      boss.stateTimer = 0.5;
      const toSpawn = Math.max(0, 2 - countLiveSummons(enemies));
      for (let i = 0; i < toSpawn; i += 1) {
        const a = angle + (i === 0 ? -1.1 : 1.1);
        const sx = clampNum(boss.pos.x + Math.cos(a) * 130, arenaBounds.x + 70, arenaBounds.x + arenaBounds.w - 70);
        const sy = clampNum(boss.pos.y + Math.sin(a) * 130, arenaBounds.y + 70, arenaBounds.y + arenaBounds.h - 70);
        const drone = createEnemy('pendulum_drone', sx, sy, 1.15, false);
        enemies.push(drone);
        result.spawnedEnemies.push(drone);
        vfx?.spawnShockwave({ x: sx, y: sy }, 65, VFX_PALETTE.solarGold, 0.35, 3);
      }
      audio?.playSfx('echo_spawn', 0.85, 0.06);
      break;
    }

    case 'homing_eclipse_salvo': {
      boss.stateTimer = 1.35;
      audio?.playSfx('projectile_fire', 0.9, 0.05);
      break;
    }

    // ======================== CHRONARCH SOLIS (3 PHASES!) ========================
    case 'sundial_blades': {
      boss.stateTimer = 0.38;
      const count = boss.phase >= 2 ? 9 : 7;
      const mid = (count - 1) * 0.5;
      for (let i = 0; i < count; i += 1) {
        const a = angle + (i - mid) * 0.17;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'chrono_shard',
            pos: { x: boss.pos.x + Math.cos(a) * 38, y: boss.pos.y + Math.sin(a) * 38 },
            vel: { x: Math.cos(a) * 335, y: Math.sin(a) * 335 },
            radius: 10,
            damage: Math.round(baseDmg * 0.78),
            lifetime: 2.6,
            color: VFX_PALETTE.solarGold,
          }),
        );
      }
      audio?.playSfx('projectile_fire', 0.95, 0.04);
      break;
    }

    case 'solar_arcs': {
      boss.stateTimer = 0.32;
      boss.vel.x = Math.cos(angle) * 280;
      boss.vel.y = Math.sin(angle) * 280;
      vfx?.onBossSweep(boss.pos.x, boss.pos.y, angle, 150, Math.PI * 1.15, VFX_PALETTE.solarGold);
      for (let k = -1; k <= 1; k += 1) {
        const a = angle + k * 0.28;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'arc_wave',
            pos: { x: boss.pos.x + Math.cos(a) * 40, y: boss.pos.y + Math.sin(a) * 40 },
            vel: { x: Math.cos(a) * 350, y: Math.sin(a) * 350 },
            radius: 16,
            damage: Math.round(baseDmg * 0.85),
            lifetime: 1.8,
            color: VFX_PALETTE.solarGold,
          }),
        );
      }
      audio?.playSfx('heavy_slash', 0.95, 0.04);
      break;
    }

    case 'judgement_pillars': {
      boss.stateTimer = 0.5;
      for (let k = 0; k < 3; k += 1) {
        const pos =
          k === 0
            ? { x: player.pos.x, y: player.pos.y }
            : {
                x: clampNum(player.pos.x + (k === 1 ? -135 : 135), arenaBounds.x + 80, arenaBounds.x + arenaBounds.w - 80),
                y: clampNum(player.pos.y + (Math.random() - 0.5) * 140, arenaBounds.y + 80, arenaBounds.y + arenaBounds.h - 80),
              };
        aux.delayedAoes.push({
          pos,
          radius: 96,
          elapsed: -k * 0.22,
          duration: 0.9,
          damage: Math.round(baseDmg * 0.9),
          color: VFX_PALETTE.solarGold,
          accentColor: VFX_PALETTE.parchmentIvory,
        });
      }
      audio?.playSfx('boss_telegraph', 0.85, 0.05);
      break;
    }

    case 'time_fracture': {
      boss.stateTimer = 0.6;
      // Phase 2: 5 staggered Time-Fracture arena zones + blink!
      for (let k = 0; k < 5; k += 1) {
        const target =
          k === 0
            ? { x: player.pos.x, y: player.pos.y }
            : randomArenaPoint(arenaBounds, 95);
        aux.delayedAoes.push({
          pos: target,
          radius: 102,
          elapsed: -k * 0.18,
          duration: 0.95,
          damage: Math.round(baseDmg * 0.9),
          color: VFX_PALETTE.stasisAmber,
          accentColor: VFX_PALETTE.emberVermilion,
        });
      }
      audio?.playSfx('stasis_cast', 0.9, 0.04);
      break;
    }

    case 'summon_drones': {
      boss.stateTimer = 0.5;
      const toSpawn = Math.max(0, 2 - countLiveSummons(enemies));
      for (let i = 0; i < toSpawn; i += 1) {
        const a = angle + (i === 0 ? -1.2 : 1.2);
        const sx = clampNum(boss.pos.x + Math.cos(a) * 125, arenaBounds.x + 70, arenaBounds.x + arenaBounds.w - 70);
        const sy = clampNum(boss.pos.y + Math.sin(a) * 125, arenaBounds.y + 70, arenaBounds.y + arenaBounds.h - 70);
        const clone = createEnemy('rift_stalker', sx, sy, 1.1, false);
        clone.name = 'Solis Mirror Clone';
        clone.isMirrorClone = true;
        clone.hp = Math.round(clone.maxHp * 0.85);
        clone.maxHp = clone.hp;
        clone.dropShards = 18;
        enemies.push(clone);
        result.spawnedEnemies.push(clone);
        vfx?.spawnShockwave({ x: sx, y: sy }, 74, VFX_PALETTE.solarGold, 0.38, 4);
      }
      if (toSpawn > 0) {
        vfx?.spawnFloatingText(
          { x: boss.pos.x, y: boss.pos.y - boss.radius - 18 },
          'FRACTURED MINUTE!',
          VFX_PALETTE.solarGold,
          1.2,
        );
      }
      audio?.playSfx('echo_spawn', 0.9, 0.05);
      break;
    }

    case 'rapid_dash_combo': {
      boss.stateTimer = 0.3;
      boss.vel.x = Math.cos(angle) * 640;
      boss.vel.y = Math.sin(angle) * 640;
      vfx?.onBossSweep(boss.pos.x, boss.pos.y, angle, 130, Math.PI * 0.9, VFX_PALETTE.solarGold);
      audio?.playSfx('dash_whoosh', 0.95, 0.06);
      break;
    }

    case 'clockhand_lasers': {
      // Phase 3: 12-spoke / 6-line diameter clock-hand sweeping lasers across the Sanctum!
      boss.stateTimer = 2.85;
      audio?.playSfx('boss_laser', 1.0, 0.02);
      break;
    }

    case 'zero_hour_shockwave': {
      // Phase 3: Zero Hour Time-Stop Shockwave (annulus [95, 340], eye of the storm < 95px is safe!)
      boss.stateTimer = 0.65;
      boss.zeroHourPulseTimer = 0.65;
      aux.didMeleeHit = false;
      vfx?.spawnShockwave(boss.pos, 340, VFX_PALETTE.stasisAmber, 0.55, 7);
      vfx?.camera.triggerSlowMo(0.45, 0.25, 4.0);
      vfx?.triggerFlash(VFX_PALETTE.solarGold, 0.42, 0.2);
      vfx?.spawnFloatingText(
        { x: boss.pos.x, y: boss.pos.y - boss.radius - 22 },
        'ZERO HOUR — TIME STOP!',
        VFX_PALETTE.solarGold,
        1.35,
      );
      audio?.playSfx('boss_slam', 1.0, 0.02);

      // Brief time-stop ripple field
      if (ctx.chronoSystem) {
        ctx.chronoSystem.addBossStasisField(boss.pos, 340, 1.2, 0.55);
      }
      result.spawnedBossStasisFields?.push({
        pos: { x: boss.pos.x, y: boss.pos.y },
        radius: 340,
        durationSec: 1.2,
        slowFactor: 0.55,
      });
      break;
    }

    case 'meteoric_slam': {
      boss.stateTimer = 0.38;
      // Teleport onto telegraphed impact point and crash down with 12 golden shards!
      boss.pos.x = clampNum(boss.telegraphPos.x, arenaBounds.x + 65, arenaBounds.x + arenaBounds.w - 65);
      boss.pos.y = clampNum(boss.telegraphPos.y, arenaBounds.y + 65, arenaBounds.y + arenaBounds.h - 65);
      vfx?.onBossSlam(boss.pos.x, boss.pos.y, 180);
      audio?.playSfx('boss_slam', 1.0, 0.03);
      for (let k = 0; k < 12; k += 1) {
        const a = (k * Math.PI * 2) / 12;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'ember_bolt',
            pos: { x: boss.pos.x + Math.cos(a) * 38, y: boss.pos.y + Math.sin(a) * 38 },
            vel: { x: Math.cos(a) * 285, y: Math.sin(a) * 285 },
            radius: 10,
            damage: Math.round(baseDmg * 0.78),
            lifetime: 2.5,
            color: VFX_PALETTE.solarGold,
          }),
        );
      }
      break;
    }

    case 'chrono_orb_punish': {
      // Phase 3: 4 slow golden reflectable Chrono-Orbs — reflecting them deals huge stagger + punish!
      boss.stateTimer = 1.45;
      audio?.playSfx('stasis_cast', 0.85, 0.06);
      break;
    }
  }
}

// ============================================================================
// PER-FRAME ACTIVE ATTACK RESOLUTION
// ============================================================================

function updateBossPatternAttack(
  dt: number,
  boss: BossState,
  aux: BossAuxState,
  player: PlayerState,
  enemies: EnemyState[],
  projectiles: Projectile[],
  _obstacles: readonly ObstacleRect[],
  _arenaBounds: Rect,
  relicRuntime: RelicRuntimeState,
  baseDmg: number,
  result: BossUpdateResult,
  ctx: BossAIContext,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): void {
  const angle = boss.telegraphAngle;

  switch (boss.pattern) {
    // --- Melee / Slam / Rush Hits ---
    case 'piston_slam':
    case 'overheat_nova':
    case 'meteoric_slam': {
      if (!aux.didMeleeHit && player.alive) {
        const radius =
          boss.pattern === 'overheat_nova'
            ? 185
            : boss.pattern === 'meteoric_slam'
              ? 175
              : 140;
        const dist = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);
        if (dist <= radius + player.radius * 0.5) {
          aux.didMeleeHit = true;
          const dmgRes = applyPlayerDamage(player, baseDmg, boss.pos, relicRuntime, {
            parryable: boss.pattern === 'piston_slam',
            attackerBoss: boss,
            enemies,
            boss,
            vfx,
            audio,
            knockback: 280,
          });
          result.playerDamageTaken += dmgRes.damageTaken;
          if (dmgRes.parried) result.parriesTriggered += 1;
        }
      }
      break;
    }

    case 'bull_rush':
    case 'pendulum_dash':
    case 'shadow_echo_dash':
    case 'rapid_dash_combo': {
      if (!aux.didMeleeHit && player.alive) {
        const dist = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);
        if (dist <= boss.radius + player.radius + 20) {
          aux.didMeleeHit = true;
          const dmgRes = applyPlayerDamage(player, baseDmg, boss.pos, relicRuntime, {
            parryable: true,
            attackerBoss: boss,
            enemies,
            boss,
            vfx,
            audio,
            knockback: 240,
          });
          result.playerDamageTaken += dmgRes.damageTaken;
          if (dmgRes.parried) result.parriesTriggered += 1;
        }
      }
      break;
    }

    case 'duelist_combo':
    case 'temporal_feint':
    case 'solar_arcs': {
      boss.vel.x *= Math.exp(-6 * dt);
      boss.vel.y *= Math.exp(-6 * dt);
      if (!aux.didMeleeHit && player.alive) {
        const reach = boss.pattern === 'solar_arcs' ? 152 : boss.patternStep === 2 ? 140 : 122;
        if (arcIntersectsCircle(boss.pos, angle, Math.PI * 0.95, reach, player.pos, player.radius)) {
          aux.didMeleeHit = true;
          const dmgRes = applyPlayerDamage(
            player,
            boss.patternStep === 2 ? Math.round(baseDmg * 1.15) : baseDmg,
            boss.pos,
            relicRuntime,
            {
              parryable: true,
              attackerBoss: boss,
              enemies,
              boss,
              vfx,
              audio,
              knockback: 220,
            },
          );
          result.playerDamageTaken += dmgRes.damageTaken;
          if (dmgRes.parried) result.parriesTriggered += 1;
        }
      }
      break;
    }

    case 'solar_shadow_rings': {
      if (!aux.didMeleeHit && player.alive) {
        const dist = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);
        if (dist <= 205 + player.radius * 0.4) {
          aux.didMeleeHit = true;
          const dmgRes = applyPlayerDamage(player, Math.round(baseDmg * 0.9), boss.pos, relicRuntime, {
            parryable: false,
            attackerBoss: boss,
            enemies,
            boss,
            vfx,
            audio,
            knockback: 230,
          });
          result.playerDamageTaken += dmgRes.damageTaken;
        }
      }
      break;
    }

    // --- Continuous Spiral / Salvo Emitters ---
    case 'clepsydra_spiral': {
      aux.subTimer += dt;
      if (aux.subTimer >= 0.14) {
        aux.subTimer -= 0.14;
        const a = aux.beamBaseAngle + aux.subCounter * 0.72 * aux.beamSweepDir;
        aux.subCounter += 1;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'tide_ring',
            pos: { x: boss.pos.x + Math.cos(a) * 34, y: boss.pos.y + Math.sin(a) * 34 },
            vel: { x: Math.cos(a) * 235, y: Math.sin(a) * 235 },
            radius: 11,
            damage: Math.round(baseDmg * 0.8),
            lifetime: 3.2,
            color: VFX_PALETTE.oxidizedSeafoam,
          }),
        );
      }
      break;
    }

    case 'dual_spiral_barrage': {
      aux.subTimer += dt;
      if (aux.subTimer >= 0.16) {
        aux.subTimer -= 0.16;
        const a1 = aux.beamBaseAngle + aux.subCounter * 0.65;
        const a2 = aux.beamBaseAngle - aux.subCounter * 0.65 + Math.PI;
        aux.subCounter += 1;
        for (const a of [a1, a2]) {
          projectiles.push(
            createProjectile({
              owner: 'boss',
              kind: 'tide_ring',
              pos: { x: boss.pos.x + Math.cos(a) * 34, y: boss.pos.y + Math.sin(a) * 34 },
              vel: { x: Math.cos(a) * 245, y: Math.sin(a) * 245 },
              radius: 11,
              damage: Math.round(baseDmg * 0.78),
              lifetime: 3.2,
              color: VFX_PALETTE.oxidizedSeafoam,
            }),
          );
        }
      }
      break;
    }

    case 'homing_eclipse_salvo': {
      aux.subTimer += dt;
      if (aux.subTimer >= 0.21 && aux.subCounter < 6) {
        aux.subTimer -= 0.21;
        const a = Math.atan2(player.pos.y - boss.pos.y, player.pos.x - boss.pos.x) + (aux.subCounter % 2 === 0 ? 0.45 : -0.45);
        aux.subCounter += 1;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'molten_orb',
            pos: { x: boss.pos.x + Math.cos(a) * 44, y: boss.pos.y + Math.sin(a) * 44 },
            vel: { x: Math.cos(a) * 220, y: Math.sin(a) * 220 },
            radius: 11,
            damage: Math.round(baseDmg * 0.8),
            lifetime: 3.6,
            color: VFX_PALETTE.emberVermilion,
            homing: true,
          }),
        );
        audio?.playSfx('projectile_fire', 0.65, 0.1);
      }
      break;
    }

    case 'chrono_orb_punish': {
      aux.subTimer += dt;
      if (aux.subTimer >= 0.32 && aux.subCounter < 4) {
        aux.subTimer -= 0.32;
        const aimToPlayer = Math.atan2(player.pos.y - boss.pos.y, player.pos.x - boss.pos.x);
        aux.subCounter += 1;
        projectiles.push(
          createProjectile({
            owner: 'boss',
            kind: 'chrono_shard',
            pos: { x: boss.pos.x + Math.cos(aimToPlayer) * 42, y: boss.pos.y + Math.sin(aimToPlayer) * 42 },
            vel: { x: Math.cos(aimToPlayer) * 210, y: Math.sin(aimToPlayer) * 210 },
            radius: 14,
            damage: Math.round(baseDmg * 0.9),
            lifetime: 4.0,
            color: VFX_PALETTE.solarGold,
            homing: true,
          }),
        );
        audio?.playSfx('projectile_fire', 0.78, 0.06);
      }
      break;
    }

    // --- Sweeping Laser Beams (Maren Tide Sweep, Eclipse Dual Core / Cross, Solis 12-Spoke Clock Hands!) ---
    case 'tide_sweep': {
      aux.beamBaseAngle += aux.beamSweepDir * 1.45 * dt;
      emitAndResolveBossBeam(
        boss,
        aux,
        aux.beamBaseAngle,
        380,
        24,
        VFX_PALETTE.oxidizedSeafoam,
        Math.round(baseDmg * 0.85),
        player,
        enemies,
        relicRuntime,
        result,
        vfx,
        audio,
      );
      break;
    }

    case 'dual_core_laser': {
      aux.beamBaseAngle += aux.beamSweepDir * 0.9 * dt;
      for (const offset of [-0.32, 0.32]) {
        emitAndResolveBossBeam(
          boss,
          aux,
          aux.beamBaseAngle + offset,
          470,
          22,
          offset < 0 ? VFX_PALETTE.emberVermilion : VFX_PALETTE.solarGold,
          Math.round(baseDmg * 0.85),
          player,
          enemies,
          relicRuntime,
          result,
          vfx,
          audio,
        );
      }
      break;
    }

    case 'overdrive_beam_cross': {
      aux.beamBaseAngle += aux.beamSweepDir * 0.68 * dt;
      for (let k = 0; k < 4; k += 1) {
        const a = aux.beamBaseAngle + k * (Math.PI * 0.5);
        emitAndResolveBossBeam(
          boss,
          aux,
          a,
          500,
          20,
          k % 2 === 0 ? VFX_PALETTE.emberVermilion : VFX_PALETTE.solarGold,
          Math.round(baseDmg * 0.85),
          player,
          enemies,
          relicRuntime,
          result,
          vfx,
          audio,
        );
      }
      break;
    }

    case 'clockhand_lasers': {
      // 6 opposing clock-hand beams = 12-spoke solar dial sweep!
      aux.beamBaseAngle += aux.beamSweepDir * 0.52 * dt;
      for (let k = 0; k < 6; k += 1) {
        const a = aux.beamBaseAngle + (k * Math.PI * 2) / 6;
        emitAndResolveBossBeam(
          boss,
          aux,
          a,
          560,
          18,
          k % 2 === 0 ? VFX_PALETTE.solarGold : VFX_PALETTE.emberVermilion,
          Math.round(baseDmg * 0.85),
          player,
          enemies,
          relicRuntime,
          result,
          vfx,
          audio,
          ctx.onChronoDodge,
        );
      }
      break;
    }

    case 'counter_stance': {
      // Archon Vex Crimson Counter-Stance: if struck by player, launch a fast parryable riposte lunge!
      boss.counterStanceTimer = Math.max(0, (boss.counterStanceTimer ?? 0) - dt);
      if (boss.counterStanceTriggered && !aux.counterRipostePending) {
        aux.counterRipostePending = true;
        aux.counterRiposteTimer = 0.26;
        boss.stateTimer = Math.max(boss.stateTimer, 0.34);
        const aimAngle = Math.atan2(player.pos.y - boss.pos.y, player.pos.x - boss.pos.x);
        boss.telegraphAngle = aimAngle;
        boss.facing = { x: Math.cos(aimAngle), y: Math.sin(aimAngle) };
        vfx?.lighting.pushTelegraph({
          shape: 'line',
          x: boss.pos.x,
          y: boss.pos.y,
          length: 210,
          width: 44,
          angle: aimAngle,
          progress: 0.85,
          color: VFX_PALETTE.moltenCrimson,
          accentColor: VFX_PALETTE.solarGold,
        });
      }

      if (aux.counterRipostePending) {
        aux.counterRiposteTimer -= dt;
        if (aux.counterRiposteTimer <= 0 && !aux.didMeleeHit) {
          aux.didMeleeHit = true;
          const aimAngle = Math.atan2(player.pos.y - boss.pos.y, player.pos.x - boss.pos.x);
          boss.vel.x = Math.cos(aimAngle) * 580;
          boss.vel.y = Math.sin(aimAngle) * 580;
          vfx?.onBossSweep(boss.pos.x, boss.pos.y, aimAngle, 145, Math.PI * 0.85, VFX_PALETTE.moltenCrimson);
          audio?.playSfx('heavy_slash', 0.95, 0.04);

          const dist = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);
          if (player.alive && dist <= 185 + player.radius) {
            const dmgRes = applyPlayerDamage(player, Math.round(baseDmg * 1.15), boss.pos, relicRuntime, {
              parryable: true,
              attackerBoss: boss,
              enemies,
              boss,
              chronoSystem: ctx.chronoSystem,
              vfx,
              audio,
              knockback: 230,
              onChronoDodge: ctx.onChronoDodge,
            });
            result.playerDamageTaken += dmgRes.damageTaken;
            if (dmgRes.parried) result.parriesTriggered += 1;
          }
          boss.counterStanceTimer = 0;
          boss.stateTimer = Math.min(boss.stateTimer, 0.08);
        }
      }
      break;
    }

    case 'overclock_tether': {
      // Eclipse Engine P2: twin opposing rotating tether beams + finishing Core Re-Synchronization Pulse
      boss.overclockTetherActive = true;
      for (let k = 0; k < 2; k += 1) {
        const a = aux.orbitAngle + k * Math.PI;
        emitAndResolveBossBeam(
          boss,
          aux,
          a,
          155,
          22,
          k === 0 ? VFX_PALETTE.solarGold : VFX_PALETTE.verdigrisTeal,
          Math.round(baseDmg * 0.8),
          player,
          enemies,
          relicRuntime,
          result,
          vfx,
          audio,
          ctx.onChronoDodge,
        );
      }

      // Finishing 195px Core Re-Synchronization Pulse unless Stasis-interrupted
      if (boss.stateTimer <= 0.14 && aux.subCounter === 0) {
        aux.subCounter = 1;
        if (boss.stasisFactor >= 0.25 && !boss.solCoreFrozen && !boss.umbraCoreFrozen) {
          vfx?.onBossSlam(boss.pos.x, boss.pos.y, 195);
          audio?.playSfx('boss_slam', 0.9, 0.04);
          const dist = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);
          if (player.alive && dist <= 195 + player.radius) {
            const dmgRes = applyPlayerDamage(player, Math.round(baseDmg * 0.95), boss.pos, relicRuntime, {
              parryable: false,
              attackerBoss: boss,
              enemies,
              boss,
              chronoSystem: ctx.chronoSystem,
              vfx,
              audio,
              knockback: 220,
              onChronoDodge: ctx.onChronoDodge,
            });
            result.playerDamageTaken += dmgRes.damageTaken;
          }
        }
      }
      break;
    }

    case 'zero_hour_shockwave': {
      boss.zeroHourPulseTimer = Math.max(0, boss.stateTimer);
      if (!aux.didMeleeHit && player.alive) {
        aux.didMeleeHit = true;
        const dist = Math.hypot(player.pos.x - boss.pos.x, player.pos.y - boss.pos.y);
        // Annular shockwave [95, 340]: dashing into < 95px eye or backing > 340px avoids cleanly!
        if (dist >= 95 && dist <= 340 + player.radius * 0.4) {
          const dmgRes = applyPlayerDamage(player, Math.round(baseDmg * 1.15), boss.pos, relicRuntime, {
            parryable: false,
            attackerBoss: boss,
            enemies,
            boss,
            chronoSystem: ctx.chronoSystem,
            vfx,
            audio,
            knockback: 260,
            onChronoDodge: ctx.onChronoDodge,
          });
          result.playerDamageTaken += dmgRes.damageTaken;
        }
      }
      break;
    }
  }
}

function emitAndResolveBossBeam(
  boss: BossState,
  aux: BossAuxState,
  beamAngle: number,
  length: number,
  width: number,
  color: string,
  damage: number,
  player: PlayerState,
  enemies: EnemyState[],
  relicRuntime: RelicRuntimeState,
  result: BossUpdateResult,
  vfx?: VFXManager,
  audio?: IAudioEngine,
  onChronoDodge?: (info: ChronoDodgeInfo) => void,
): void {
  aux.activeBeams.push({
    origin: { x: boss.pos.x, y: boss.pos.y },
    angle: beamAngle,
    length,
    width,
    color,
  });

  // Render bright active beam overlay through VFX LightingOverlay so it's always crystal-clear!
  vfx?.lighting.pushTelegraph({
    shape: 'line',
    x: boss.pos.x,
    y: boss.pos.y,
    length,
    width,
    angle: beamAngle,
    progress: 1.0,
    color,
    accentColor: VFX_PALETTE.incandescentCore,
  });

  if (player.alive && aux.beamHitCooldown <= 0) {
    const endPoint: Vec2 = {
      x: boss.pos.x + Math.cos(beamAngle) * length,
      y: boss.pos.y + Math.sin(beamAngle) * length,
    };
    if (segmentIntersectsCircle(boss.pos, endPoint, player.pos, player.radius, width * 0.45)) {
      aux.beamHitCooldown = 0.45;
      const dmgRes = applyPlayerDamage(player, damage, boss.pos, relicRuntime, {
        parryable: false,
        attackerBoss: boss,
        enemies,
        boss,
        vfx,
        audio,
        knockback: 180,
        onChronoDodge,
      });
      result.playerDamageTaken += dmgRes.damageTaken;
    }
  }
}

function handleMultiStepContinuation(
  boss: BossState,
  _aux: BossAuxState,
  player: PlayerState,
  dirToPlayer: Vec2,
  audio?: IAudioEngine,
): boolean {
  if (!player.alive) return false;

  // Archon Vex 3-Beat Duelist Combo (Beat 1 -> Beat 2 -> Beat 3 heavy!)
  if (boss.pattern === 'duelist_combo' && boss.patternStep < 2) {
    boss.patternStep += 1;
    boss.state = 'windup';
    boss.facing = dirToPlayer;
    boss.telegraphAngle = Math.atan2(dirToPlayer.y, dirToPlayer.x);
    boss.telegraphKind = 'cone';
    boss.telegraphRadius = boss.patternStep === 2 ? 140 : 124;
    boss.patternTimer = boss.patternStep === 2 ? 0.54 : 0.36;
    boss.stateTimer = boss.patternTimer;
    audio?.playSfx('boss_telegraph', 0.65, 0.08);
    return true;
  }

  // Chronarch Solis 3-Beat Rapid Dash Combo!
  if (boss.pattern === 'rapid_dash_combo' && boss.patternStep < 2) {
    boss.patternStep += 1;
    boss.state = 'windup';
    boss.facing = dirToPlayer;
    boss.telegraphAngle = Math.atan2(dirToPlayer.y, dirToPlayer.x);
    boss.telegraphKind = 'line';
    boss.telegraphRadius = 360;
    boss.patternTimer = 0.36;
    boss.stateTimer = 0.36;
    audio?.playSfx('boss_telegraph', 0.7, 0.08);
    return true;
  }

  return false;
}

// ============================================================================
// DELAYED ARENA HAZARDS (MORTARS, JUDGEMENT PILLARS, TIME FRACTURES, SHADOW ECHOES)
// ============================================================================

function tickDelayedHazards(
  dt: number,
  boss: BossState,
  aux: BossAuxState,
  player: PlayerState,
  enemies: EnemyState[],
  projectiles: Projectile[],
  relicRuntime: RelicRuntimeState,
  result: BossUpdateResult,
  vfx?: VFXManager,
  audio?: IAudioEngine,
  onChronoDodge?: (info: ChronoDodgeInfo) => void,
): void {
  // 1. Delayed AoE Zones (Mortars, Undertow Rings, Judgement Pillars, Time Fractures)
  for (let i = aux.delayedAoes.length - 1; i >= 0; i -= 1) {
    const aoe = aux.delayedAoes[i];
    if (!aoe) continue;
    aoe.elapsed += dt;
    if (aoe.elapsed < 0) continue; // Staggered delay not yet started

    const progress = clampNum(aoe.elapsed / aoe.duration, 0, 1);
    vfx?.lighting.pushTelegraph({
      shape: 'circle',
      x: aoe.pos.x,
      y: aoe.pos.y,
      radius: aoe.radius,
      progress,
      color: aoe.color,
      accentColor: aoe.accentColor,
    });

    if (aoe.elapsed >= aoe.duration) {
      // Detonate AoE!
      vfx?.spawnShockwave(aoe.pos, aoe.radius, aoe.color, 0.34, 5);
      vfx?.spawnBurst({
        pos: aoe.pos,
        kind: 'ember',
        count: 18,
        color: aoe.color,
        secondaryColor: aoe.accentColor,
        speedMin: 60,
        speedMax: 220,
        lifeMin: 0.25,
        lifeMax: 0.55,
      });
      audio?.playSfx('boss_slam', 0.72, 0.08);

      if (aoe.spawnShards) {
        for (let k = 0; k < 4; k += 1) {
          const a = k * (Math.PI * 0.5);
          projectiles.push(
            createProjectile({
              owner: 'boss',
              kind: 'molten_orb',
              pos: { x: aoe.pos.x, y: aoe.pos.y },
              vel: { x: Math.cos(a) * 185, y: Math.sin(a) * 185 },
              radius: 8,
              damage: Math.round(aoe.damage * 0.65),
              lifetime: 1.3,
              color: aoe.color,
            }),
          );
        }
      }

      if (player.alive) {
        const dist = Math.hypot(player.pos.x - aoe.pos.x, player.pos.y - aoe.pos.y);
        if (dist <= aoe.radius + player.radius * 0.45) {
          const dmgRes = applyPlayerDamage(player, aoe.damage, aoe.pos, relicRuntime, {
            parryable: false,
            attackerBoss: boss,
            enemies,
            boss,
            vfx,
            audio,
            knockback: 210,
            onChronoDodge,
          });
          result.playerDamageTaken += dmgRes.damageTaken;
        }
      }

      aux.delayedAoes.splice(i, 1);
    }
  }

  // 2. Archon Vex Phase 2 Shadow Echo Dashes!
  for (let i = aux.shadowDashes.length - 1; i >= 0; i -= 1) {
    const echo = aux.shadowDashes[i];
    if (!echo) continue;
    echo.elapsed += dt;
    const progress = clampNum(echo.elapsed / echo.duration, 0, 1);
    const angle = Math.atan2(echo.dir.y, echo.dir.x);

    vfx?.lighting.pushTelegraph({
      shape: 'line',
      x: echo.origin.x,
      y: echo.origin.y,
      length: echo.length,
      width: 44,
      angle,
      progress,
      color: VFX_PALETTE.solarGold,
      accentColor: VFX_PALETTE.emberVermilion,
    });

    if (echo.elapsed >= echo.duration) {
      const endPos: Vec2 = {
        x: echo.origin.x + echo.dir.x * echo.length,
        y: echo.origin.y + echo.dir.y * echo.length,
      };
      vfx?.onBossSweep(
        (echo.origin.x + endPos.x) * 0.5,
        (echo.origin.y + endPos.y) * 0.5,
        angle,
        110,
        Math.PI * 0.7,
        VFX_PALETTE.solarGold,
      );
      audio?.playSfx('echo_strike', 0.85, 0.08);

      if (player.alive && segmentIntersectsCircle(echo.origin, endPos, player.pos, player.radius, 22)) {
        const dmgRes = applyPlayerDamage(player, echo.damage, echo.origin, relicRuntime, {
          parryable: true,
          attackerBoss: null,
          enemies,
          boss,
          vfx,
          audio,
          knockback: 180,
          onChronoDodge,
        });
        result.playerDamageTaken += dmgRes.damageTaken;
        if (dmgRes.parried) result.parriesTriggered += 1;
      }

      aux.shadowDashes.splice(i, 1);
    }
  }
}

function updateEclipseEngineCores(
  effDt: number,
  boss: BossState,
  aux: BossAuxState,
  ctx: BossAIContext,
): void {
  aux.orbitAngle += effDt * (boss.phase >= 2 ? 1.95 : 1.35);
  const orbitRadius =
    boss.pattern === 'overclock_tether' && boss.state === 'attack'
      ? 125
      : boss.phase >= 2
        ? 84
        : 68;
  const cos = Math.cos(aux.orbitAngle);
  const sin = Math.sin(aux.orbitAngle);
  const solPos: Vec2 = { x: boss.pos.x + cos * orbitRadius, y: boss.pos.y + sin * orbitRadius };
  const umbraPos: Vec2 = { x: boss.pos.x - cos * orbitRadius, y: boss.pos.y - sin * orbitRadius };
  boss.solCorePos = solPos;
  boss.umbraCorePos = umbraPos;

  const isCoreFrozen = (corePos: Vec2): boolean => {
    if (boss.stasisFactor < 0.25) return true;
    if (ctx.chronoSystem?.isPointInStasis(corePos, 24, 'player')) return true;
    if (ctx.stasisFields) {
      for (let i = 0; i < ctx.stasisFields.length; i++) {
        const f = ctx.stasisFields[i];
        if (f.owner !== 'player' || f.lifetime <= 0) continue;
        if (Math.hypot(corePos.x - f.pos.x, corePos.y - f.pos.y) <= f.radius + 24) {
          return true;
        }
      }
    }
    return false;
  };

  boss.solCoreFrozen = isCoreFrozen(solPos);
  boss.umbraCoreFrozen = isCoreFrozen(umbraPos);

  if (boss.solCoreFrozen || boss.umbraCoreFrozen) {
    boss.weakPointExposed = true;
    if (!aux.coreDesyncTriggered) {
      aux.coreDesyncTriggered = true;
      if (boss.shield > 0) {
        boss.shield = Math.max(0, Math.round(boss.shield * 0.5));
      }
      ctx.vfx?.spawnFloatingText(
        { x: boss.pos.x, y: boss.pos.y - boss.radius - 20 },
        'CORE DESYNCHRONIZED!',
        VFX_PALETTE.stasisAmber,
        1.25,
      );
    }
  } else {
    aux.coreDesyncTriggered = false;
  }
}

function tickUndertowFallbackPools(
  dt: number,
  aux: BossAuxState,
  player: PlayerState,
  vfx?: VFXManager,
): void {
  for (let i = aux.undertowPools.length - 1; i >= 0; i -= 1) {
    const pool = aux.undertowPools[i];
    pool.remaining -= dt;
    if (pool.remaining <= 0) {
      aux.undertowPools.splice(i, 1);
      continue;
    }
    vfx?.lighting.pushTelegraph({
      shape: 'circle',
      x: pool.pos.x,
      y: pool.pos.y,
      radius: pool.radius,
      progress: 1 - pool.remaining / Math.max(0.1, pool.maxDuration),
      color: VFX_PALETTE.verdigrisTeal,
      accentColor: VFX_PALETTE.moltenCrimson,
    });
    if (player.alive && player.invulnTimer <= 0 && player.dashTimer <= 0) {
      const dist = Math.hypot(player.pos.x - pool.pos.x, player.pos.y - pool.pos.y);
      if (dist <= pool.radius + player.radius) {
        player.vel.x *= pool.slowFactor;
        player.vel.y *= pool.slowFactor;
      }
    }
  }
}

function randomArenaPoint(bounds: Rect, margin: number): Vec2 {
  const minX = bounds.x + margin;
  const maxX = Math.max(minX + 10, bounds.x + bounds.w - margin);
  const minY = bounds.y + margin;
  const maxY = Math.max(minY + 10, bounds.y + bounds.h - margin);
  return {
    x: minX + Math.random() * (maxX - minX),
    y: minY + Math.random() * (maxY - minY),
  };
}
