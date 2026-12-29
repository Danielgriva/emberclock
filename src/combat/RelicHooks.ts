/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * RelicHooks — Mechanical combat hooks for all 14 Chrono Relics (src/data/relics.ts).
 */

import type { IAudioEngine } from '../audio';
import { getRelicById, getUpgradeCumulativeBonus } from '../data';
import {
  CHRONO_PATH_BOONS,
  getCachedEffectiveStats,
  type ChronoSystem,
  type EffectivePlayerStats,
} from '../engine';
import type {
  BossState,
  EnemyState,
  PlayerState,
  Projectile,
  Rect,
  Vec2,
} from '../types';
import { VFX_PALETTE, type VFXManager } from '../vfx';

// ============================================================================
// RUNTIME STATE & COMPUTED MODIFIERS
// ============================================================================

export interface RelicRuntimeState {
  /** Current Verdigris Aegis shield HP remaining. */
  aegisShield: number;
  /** Cooldown timer until Verdigris Aegis regenerates (seconds). */
  aegisCooldownTimer: number;
  /** Current Pendulum Metronome Tempo stacks (0..6). */
  tempoStacks: number;
  /** Time remaining before Tempo stacks decay (seconds). */
  tempoDecayTimer: number;
  /** Consecutive hit counter for Pendulum Metronome guaranteed 4th-hit crit. */
  metronomeHitCounter: number;
  /** Pending temporal sand-bleed pool from Hourglass Heart. */
  sandBleedPool: number;
  /** Timer accumulator for smooth sand-bleed HP drain ticks. */
  sandBleedTickAccum: number;
  /** Remaining duration of Diadem of Zero Hour time-dilation (seconds). */
  zeroHourActiveTimer: number;
  /** Cooldown remaining before Diadem of Zero Hour can trigger again (seconds). */
  zeroHourCooldownTimer: number;
  /** Remaining Cinder Burn timer on the active boss (seconds). */
  bossBurnTimer: number;
  /** Active Cinder Burn DPS on the boss. */
  bossBurnDps: number;
  /** Per-enemy burn DPS map (keyed by EnemyState.id). */
  enemyBurnDps: Map<string, number>;
  /** Per-enemy/boss burn tick accumulator for crisp floating damage numbers. */
  burnTickAccum: Map<string, number>;
  /** Kinetic damage accumulated on Stasis-frozen entities (keyed by entity id). */
  stasisStoredDamage: Map<string, number>;
}

export interface ComputedRelicStats {
  bladeDamageMult: number;
  maxHpBonus: number;
  maxChronoBonus: number;
  chronoRegenMult: number;
  stasisRadiusMult: number;
  stasisDurationBonusSec: number;
  dashChargesBonus: number;
  dashCooldownMult: number;
  critChanceBonus: number;
  parryWindowBonusSec: number;
  attackSpeedPerTempoStack: number;
  critPerTempoStack: number;
  maxTempoStacks: number;
  echoDamageRatio: number;
  echoDurationBonusSec: number;
  reflectDamageMult: number;
  reflectSplitCount: number;
  lowHpDamageMult: number;
  burnDps: number;
  burnDurationSec: number;
  parryLightningDamage: number;
  parryLightningTargets: number;
  echoDetonationDamage: number;
  echoDetonationRadius: number;
  stasisShatterHealHp: number;
  stasisShatterChrono: number;
  bleedConversionRatio: number;
  comboShockwaveDamageMult: number;
  comboShockwaveRange: number;
  aegisShieldAmount: number;
  aegisCooldownSec: number;
  zeroHourTriggerHpRatio: number;
  zeroHourSlowFactor: number;
  zeroHourDurationSec: number;
  zeroHourCooldownSec: number;
  shardGainMult: number;
}

export interface RelicHitContext {
  player: PlayerState;
  runtime: RelicRuntimeState;
  baseDamage: number;
  comboStep: 0 | 1 | 2 | 3;
  targetId: string;
  targetIsBoss: boolean;
  targetEnemy?: EnemyState;
  targetBoss?: BossState;
  forceCrit?: boolean;
  effectiveStats?: EffectivePlayerStats;
  critDamageMultOverride?: number;
}

export interface RelicHitResolution {
  damage: number;
  isCrit: boolean;
  isMetronomeCrit: boolean;
  appliedBurn: boolean;
  tempoStacks: number;
}

export interface RelicDamageIntakeResult {
  immediateDamage: number;
  aegisAbsorbed: number;
  bleedDeferred: number;
  zeroHourTriggered: boolean;
}

export interface RelicTickResult {
  /** Multiplier applied to enemy & boss simulation speed (0.5 during Zero Hour, else 1.0). */
  globalEnemyTimeScale: number;
  /** Enemies slain by Cinder Burn DoT this tick. */
  burnKills: EnemyState[];
  /** True if boss was defeated by burn DoT this tick. */
  bossBurnDefeated: boolean;
  /** Sand-bleed HP drained from player this tick. */
  sandBleedDamage: number;
}

export interface EchoDetonationResult {
  triggered: boolean;
  hitCount: number;
  killedEnemies: EnemyState[];
  bossHit: boolean;
  totalDamage: number;
}

export interface ParryLightningResult {
  triggered: boolean;
  targetsHit: number;
  killedEnemies: EnemyState[];
  bossHit: boolean;
  totalDamage: number;
}

// ============================================================================
// CONSTANTS & FACTORY
// ============================================================================

const BASE_PLAYER_MAX_HP = 120;
const BASE_PLAYER_MAX_CHRONO = 100;
const BASE_PLAYER_DASH_CHARGES = 2;
const BASE_ECHO_DAMAGE_RATIO = 0.55;
const TEMPO_DECAY_SECONDS = 3.2;
const SAND_BLEED_DRAIN_PER_SEC = 7.5;
const BURN_TICK_INTERVAL = 0.5;

let relicProjectileSeq = 1;

function nextRelicProjectileId(prefix: string): string {
  relicProjectileSeq += 1;
  return `${prefix}_${relicProjectileSeq}`;
}

export function createRelicRuntimeState(): RelicRuntimeState {
  return {
    aegisShield: 0,
    aegisCooldownTimer: 0,
    tempoStacks: 0,
    tempoDecayTimer: 0,
    metronomeHitCounter: 0,
    sandBleedPool: 0,
    sandBleedTickAccum: 0,
    zeroHourActiveTimer: 0,
    zeroHourCooldownTimer: 0,
    bossBurnTimer: 0,
    bossBurnDps: 0,
    enemyBurnDps: new Map<string, number>(),
    burnTickAccum: new Map<string, number>(),
    stasisStoredDamage: new Map<string, number>(),
  };
}

export function resetRelicRuntimeState(runtime: RelicRuntimeState): void {
  runtime.aegisShield = 0;
  runtime.aegisCooldownTimer = 0;
  runtime.tempoStacks = 0;
  runtime.tempoDecayTimer = 0;
  runtime.metronomeHitCounter = 0;
  runtime.sandBleedPool = 0;
  runtime.sandBleedTickAccum = 0;
  runtime.zeroHourActiveTimer = 0;
  runtime.zeroHourCooldownTimer = 0;
  runtime.bossBurnTimer = 0;
  runtime.bossBurnDps = 0;
  runtime.enemyBurnDps.clear();
  runtime.burnTickAccum.clear();
  runtime.stasisStoredDamage.clear();
}

export function hasRelic(player: PlayerState, relicId: string): boolean {
  return player.equippedRelics.includes(relicId);
}

/**
 * Records kinetic damage on a stasis-frozen target into ChronoSystem when supplied,
 * falling back to `runtime.stasisStoredDamage` for standalone combat callers/tests.
 */
export function recordTargetStasisDamage(
  targetId: string,
  damage: number,
  targetPos: Vec2,
  targetRadius: number,
  runtime: RelicRuntimeState,
  chronoSystem?: ChronoSystem,
): void {
  if (damage <= 0) return;
  if (chronoSystem) {
    const res = chronoSystem.recordStasisDamage(targetId, damage, targetPos, targetRadius);
    if (res.stored) return;
  }
  const stored = runtime.stasisStoredDamage.get(targetId) ?? 0;
  runtime.stasisStoredDamage.set(targetId, stored + damage);
}

/**
 * Aggregates all 14 Chrono Relics currently equipped into one clean stat bundle.
 */
export function computeRelicStats(equippedRelics: readonly string[]): ComputedRelicStats {
  const stats: ComputedRelicStats = {
    bladeDamageMult: 1.0,
    maxHpBonus: 0,
    maxChronoBonus: 0,
    chronoRegenMult: 1.0,
    stasisRadiusMult: 1.0,
    stasisDurationBonusSec: 0,
    dashChargesBonus: 0,
    dashCooldownMult: 1.0,
    critChanceBonus: 0,
    parryWindowBonusSec: 0,
    attackSpeedPerTempoStack: 0,
    critPerTempoStack: 0,
    maxTempoStacks: 0,
    echoDamageRatio: BASE_ECHO_DAMAGE_RATIO,
    echoDurationBonusSec: 0,
    reflectDamageMult: 1.0,
    reflectSplitCount: 1,
    lowHpDamageMult: 0,
    burnDps: 0,
    burnDurationSec: 0,
    parryLightningDamage: 0,
    parryLightningTargets: 0,
    echoDetonationDamage: 0,
    echoDetonationRadius: 0,
    stasisShatterHealHp: 0,
    stasisShatterChrono: 0,
    bleedConversionRatio: 0,
    comboShockwaveDamageMult: 0,
    comboShockwaveRange: 0,
    aegisShieldAmount: 0,
    aegisCooldownSec: 0,
    zeroHourTriggerHpRatio: 0,
    zeroHourSlowFactor: 1.0,
    zeroHourDurationSec: 0,
    zeroHourCooldownSec: 0,
    shardGainMult: 1.0,
  };

  for (const id of equippedRelics) {
    const relic = getRelicById(id);
    if (!relic) continue;
    const m = relic.modifiers;

    // 1. cinder_edge
    if (m.bladeDamageMult) stats.bladeDamageMult += m.bladeDamageMult;
    if (m.burnDps) stats.burnDps += m.burnDps;
    if (m.burnDurationSec) stats.burnDurationSec = Math.max(stats.burnDurationSec, m.burnDurationSec);

    // 2. parry_lightning
    if (m.parryLightningDamage) stats.parryLightningDamage += m.parryLightningDamage;
    if (m.parryLightningTargets) {
      stats.parryLightningTargets = Math.max(stats.parryLightningTargets, m.parryLightningTargets);
    }
    if (relic.passiveEffect.stat === 'parryWindow') {
      stats.parryWindowBonusSec += relic.passiveEffect.value;
    }

    // 3. echo_detonator
    if (m.echoDetonationDamage) stats.echoDetonationDamage += m.echoDetonationDamage;
    if (m.echoDetonationRadius) {
      stats.echoDetonationRadius = Math.max(stats.echoDetonationRadius, m.echoDetonationRadius);
    }
    if (id === 'echo_detonator' && relic.passiveEffect.stat === 'echoDamage') {
      stats.echoDamageRatio += relic.passiveEffect.value * 0.5;
    }

    // 4. stasis_siphon
    if (m.stasisShatterHealHp) stats.stasisShatterHealHp += m.stasisShatterHealHp;
    if (m.stasisShatterChrono) stats.stasisShatterChrono += m.stasisShatterChrono;
    if (id === 'stasis_siphon' && relic.passiveEffect.stat === 'chronoRegen') {
      stats.chronoRegenMult += relic.passiveEffect.value;
    }

    // 5. twin_escapement
    if (m.dashChargesBonus) stats.dashChargesBonus += m.dashChargesBonus;
    if (m.dashCooldownMult) stats.dashCooldownMult *= m.dashCooldownMult;

    // 6. hourglass_heart
    if (m.maxHpBonus) stats.maxHpBonus += m.maxHpBonus;
    if (m.bleedConversionRatio) {
      stats.bleedConversionRatio = Math.min(0.65, stats.bleedConversionRatio + m.bleedConversionRatio);
    }

    // 7. solar_lens
    if (m.stasisRadiusMult) stats.stasisRadiusMult *= m.stasisRadiusMult;
    if (m.stasisDurationBonusSec) stats.stasisDurationBonusSec += m.stasisDurationBonusSec;

    // 8. clockwork_overdrive
    if (m.comboShockwaveDamageMult) {
      stats.comboShockwaveDamageMult = Math.max(
        stats.comboShockwaveDamageMult,
        m.comboShockwaveDamageMult,
      );
      if (!m.bladeDamageMult && relic.passiveEffect.stat === 'damage') {
        stats.bladeDamageMult += relic.passiveEffect.value;
      }
    }
    if (m.comboShockwaveRange) {
      stats.comboShockwaveRange = Math.max(stats.comboShockwaveRange, m.comboShockwaveRange);
    }

    // 9. verdigris_aegis
    if (m.aegisShieldAmount) stats.aegisShieldAmount += m.aegisShieldAmount;
    if (m.aegisCooldownSec) {
      stats.aegisCooldownSec =
        stats.aegisCooldownSec > 0
          ? Math.min(stats.aegisCooldownSec, m.aegisCooldownSec)
          : m.aegisCooldownSec;
    }

    // 10. pendulum_metronome
    if (m.attackSpeedPerTempoStack) stats.attackSpeedPerTempoStack += m.attackSpeedPerTempoStack;
    if (m.critPerTempoStack) stats.critPerTempoStack += m.critPerTempoStack;
    if (m.maxTempoStacks) stats.maxTempoStacks = Math.max(stats.maxTempoStacks, m.maxTempoStacks);
    if (id === 'pendulum_metronome' && relic.passiveEffect.stat === 'critChance') {
      stats.critChanceBonus += relic.passiveEffect.value;
    }

    // 11. mainspring_coil
    if (m.maxChronoBonus) stats.maxChronoBonus += m.maxChronoBonus;
    if (m.chronoRegenMult) stats.chronoRegenMult *= m.chronoRegenMult;

    // 12. eclipse_prism
    if (m.reflectSplitCount) {
      stats.reflectSplitCount = Math.max(stats.reflectSplitCount, m.reflectSplitCount);
    }
    if (m.reflectDamageMult) stats.reflectDamageMult *= m.reflectDamageMult;
    if (id === 'eclipse_prism' && relic.passiveEffect.stat === 'critChance') {
      stats.critChanceBonus += relic.passiveEffect.value;
    }

    // 13. loom_thread
    if (m.echoDamageRatio) {
      stats.echoDamageRatio = Math.max(stats.echoDamageRatio, m.echoDamageRatio);
    }
    if (m.echoDurationBonusSec) stats.echoDurationBonusSec += m.echoDurationBonusSec;

    // 14. zero_hour_crown
    if (m.zeroHourTriggerHpRatio) {
      stats.zeroHourTriggerHpRatio = Math.max(
        stats.zeroHourTriggerHpRatio,
        m.zeroHourTriggerHpRatio,
      );
    }
    if (m.zeroHourSlowFactor) {
      stats.zeroHourSlowFactor = Math.min(stats.zeroHourSlowFactor, m.zeroHourSlowFactor);
    }
    if (m.zeroHourDurationSec) {
      stats.zeroHourDurationSec = Math.max(stats.zeroHourDurationSec, m.zeroHourDurationSec);
    }
    if (m.zeroHourCooldownSec) {
      stats.zeroHourCooldownSec =
        stats.zeroHourCooldownSec > 0
          ? Math.min(stats.zeroHourCooldownSec, m.zeroHourCooldownSec)
          : m.zeroHourCooldownSec;
    }
    if (m.lowHpDamageMult) stats.lowHpDamageMult += m.lowHpDamageMult;
    if (relic.passiveEffect.stat === 'shardGain') {
      stats.shardGainMult += relic.passiveEffect.value;
    }
  }

  return stats;
}

/**
 * Synchronizes player resource caps (Max HP, Max Chrono, Max Dash Charges) with
 * equipped relics and Forge upgrade levels, and initializes Verdigris Aegis if ready.
 */
export function syncPlayerRelicCaps(
  player: PlayerState,
  runtime: RelicRuntimeState,
  effectiveStats?: EffectivePlayerStats,
): ComputedRelicStats {
  const stats = computeRelicStats(player.equippedRelics);
  const auth = effectiveStats ?? getCachedEffectiveStats(player);
  const platingBonus = getUpgradeCumulativeBonus('plating', player.upgrades.plating).primary;
  const astrolabeBonus = getUpgradeCumulativeBonus('astrolabe', player.upgrades.astrolabe).primary;

  const targetMaxHp = auth
    ? auth.maxHp
    : Math.round(BASE_PLAYER_MAX_HP + platingBonus + stats.maxHpBonus);
  const targetMaxChrono = auth
    ? auth.maxChrono
    : Math.round(BASE_PLAYER_MAX_CHRONO + astrolabeBonus + stats.maxChronoBonus);
  const targetDashCharges = auth
    ? auth.maxDashCharges
    : BASE_PLAYER_DASH_CHARGES + stats.dashChargesBonus;

  if (targetMaxHp !== player.maxHp) {
    const delta = targetMaxHp - player.maxHp;
    player.maxHp = targetMaxHp;
    if (delta > 0) {
      player.hp = Math.min(player.maxHp, player.hp + delta);
    } else {
      player.hp = Math.min(player.maxHp, player.hp);
    }
  }

  if (targetMaxChrono !== player.maxChrono) {
    const delta = targetMaxChrono - player.maxChrono;
    player.maxChrono = targetMaxChrono;
    if (delta > 0) {
      player.chrono = Math.min(player.maxChrono, player.chrono + delta);
    } else {
      player.chrono = Math.min(player.maxChrono, player.chrono);
    }
  }

  if (targetDashCharges !== player.maxDashCharges) {
    const delta = targetDashCharges - player.maxDashCharges;
    player.maxDashCharges = targetDashCharges;
    if (delta > 0) {
      player.dashCharges = Math.min(player.maxDashCharges, player.dashCharges + delta);
    } else {
      player.dashCharges = Math.min(player.maxDashCharges, player.dashCharges);
    }
  }

  // Initialize Verdigris Aegis barrier if newly equipped and off cooldown
  if (stats.aegisShieldAmount > 0 && runtime.aegisShield <= 0 && runtime.aegisCooldownTimer <= 0) {
    runtime.aegisShield = stats.aegisShieldAmount;
  } else if (stats.aegisShieldAmount <= 0) {
    runtime.aegisShield = 0;
  }

  return stats;
}

/** Returns attack speed multiplier from Chrono Path boons + Pendulum Metronome tempo stacks + Overdrive. */
export function getRelicAttackSpeedMult(
  player: PlayerState,
  runtime: RelicRuntimeState,
  effectiveStats?: EffectivePlayerStats,
): number {
  const stats = computeRelicStats(player.equippedRelics);
  const auth = effectiveStats ?? getCachedEffectiveStats(player);
  const pathBonus = auth ? CHRONO_PATH_BOONS[auth.chronoPath].attackSpeedBonus : 0;
  let mult = 1.0 + pathBonus + runtime.tempoStacks * stats.attackSpeedPerTempoStack;
  if (player.overdriveActive) {
    mult += 0.25;
  }
  return mult;
}

/** Returns total parry window duration in seconds (0.24s base + path boon + upgrades + Voltaic Escapement). */
export function getEffectiveParryWindow(
  player: PlayerState,
  effectiveStats?: EffectivePlayerStats,
): number {
  const auth = effectiveStats ?? getCachedEffectiveStats(player);
  if (auth) {
    return auth.parryWindowSec;
  }
  const stats = computeRelicStats(player.equippedRelics);
  const precisionMs = getUpgradeCumulativeBonus('stasisLens', player.upgrades.stasisLens).secondary;
  return 0.24 + precisionMs / 1000 + stats.parryWindowBonusSec;
}

/** Returns effective shard gain multiplier (Diadem of Zero Hour grants +25%). */
export function getShardGainMultiplier(player: PlayerState): number {
  return computeRelicStats(player.equippedRelics).shardGainMult;
}

// ============================================================================
// PER-FRAME RELIC RUNTIME UPDATE
// ============================================================================

/**
 * Ticks all timed relic systems:
 * - Verdigris Aegis shield regeneration
 * - Hourglass Heart temporal sand-bleed drain
 * - Pendulum Metronome tempo decay
 * - Diadem of Zero Hour time-dilation timer & cooldown
 * - Cinder-Whet Edge burn DoT ticks on enemies & boss
 */
export interface RelicRuntimeUpdateOptions {
  effectiveStats?: EffectivePlayerStats;
  chronoSystem?: ChronoSystem;
}

export function updateRelicRuntime(
  dt: number,
  player: PlayerState,
  runtime: RelicRuntimeState,
  enemies: EnemyState[],
  boss: BossState | null,
  vfx?: VFXManager,
  audio?: IAudioEngine,
  options?: RelicRuntimeUpdateOptions,
): RelicTickResult {
  const stats = syncPlayerRelicCaps(player, runtime, options?.effectiveStats);
  const chronoSystem = options?.chronoSystem;
  const burnKills: EnemyState[] = [];
  let bossBurnDefeated = false;
  let sandBleedDamage = 0;

  // 1. Verdigris Aegis recharge
  if (stats.aegisShieldAmount > 0 && runtime.aegisShield <= 0) {
    if (runtime.aegisCooldownTimer > 0) {
      runtime.aegisCooldownTimer = Math.max(0, runtime.aegisCooldownTimer - dt);
    }
    if (runtime.aegisCooldownTimer <= 0) {
      runtime.aegisShield = stats.aegisShieldAmount;
      vfx?.spawnShockwave(player.pos, player.radius + 22, VFX_PALETTE.verdigrisTeal, 0.35, 3);
      vfx?.spawnFloatingText(
        { x: player.pos.x, y: player.pos.y - 26 },
        'AEGIS READY',
        VFX_PALETTE.oxidizedSeafoam,
        0.9,
      );
      audio?.playSfx('shrine_chime', 0.45, 0.08);
    }
  }

  // 2. Pendulum Metronome tempo stack decay
  if (runtime.tempoStacks > 0) {
    runtime.tempoDecayTimer -= dt;
    if (runtime.tempoDecayTimer <= 0) {
      runtime.tempoStacks = 0;
      runtime.metronomeHitCounter = 0;
    }
  }

  // 3. Hourglass Heart slow-draining temporal sand-bleed (never kills directly below 1 HP unless player has 0)
  if (runtime.sandBleedPool > 0 && player.alive) {
    const drain = Math.min(runtime.sandBleedPool, SAND_BLEED_DRAIN_PER_SEC * dt);
    runtime.sandBleedPool -= drain;
    runtime.sandBleedTickAccum += drain;
    if (runtime.sandBleedTickAccum >= 1) {
      const whole = Math.floor(runtime.sandBleedTickAccum);
      runtime.sandBleedTickAccum -= whole;
      const clamped = Math.min(whole, Math.max(0, player.hp - 1));
      if (clamped > 0) {
        player.hp -= clamped;
        sandBleedDamage = clamped;
        vfx?.spawnBurst({
          pos: player.pos,
          kind: 'chrono_mote',
          count: 3,
          color: VFX_PALETTE.sunlitSandstone,
          speedMin: 18,
          speedMax: 45,
          lifeMin: 0.25,
          lifeMax: 0.45,
        });
      }
    }
  }

  // 4. Diadem of Zero Hour active dilation & cooldown
  if (runtime.zeroHourActiveTimer > 0) {
    runtime.zeroHourActiveTimer = Math.max(0, runtime.zeroHourActiveTimer - dt);
  }
  if (runtime.zeroHourCooldownTimer > 0) {
    runtime.zeroHourCooldownTimer = Math.max(0, runtime.zeroHourCooldownTimer - dt);
  }
  const globalEnemyTimeScale =
    runtime.zeroHourActiveTimer > 0 && stats.zeroHourSlowFactor < 1
      ? stats.zeroHourSlowFactor
      : 1.0;

  // 5. Cinder-Whet Edge burn DoT on enemies
  for (const enemy of enemies) {
    if (enemy.state === 'dead' || enemy.hp <= 0) {
      runtime.enemyBurnDps.delete(enemy.id);
      runtime.burnTickAccum.delete(enemy.id);
      continue;
    }
    if (enemy.burnTimer > 0) {
      enemy.burnTimer = Math.max(0, enemy.burnTimer - dt);
      const dps = runtime.enemyBurnDps.get(enemy.id) ?? Math.max(8, stats.burnDps);
      const prevAccum = runtime.burnTickAccum.get(enemy.id) ?? 0;
      const nextAccum = prevAccum + dt;

      if (nextAccum >= BURN_TICK_INTERVAL) {
        runtime.burnTickAccum.set(enemy.id, nextAccum - BURN_TICK_INTERVAL);
        const tickDmg = Math.max(1, Math.round(dps * BURN_TICK_INTERVAL));

        if (enemy.stasisFactor < 0.25 || chronoSystem?.isTargetFrozen(enemy.id)) {
          // Stasis-frozen enemies store burn kinetic damage too
          recordTargetStasisDamage(enemy.id, tickDmg, enemy.pos, enemy.radius, runtime, chronoSystem);
        } else {
          enemy.hp = Math.max(0, enemy.hp - tickDmg);
          enemy.hitFlashTimer = Math.max(enemy.hitFlashTimer, 0.06);
          vfx?.spawnFloatingText(
            { x: enemy.pos.x + (Math.random() - 0.5) * 14, y: enemy.pos.y - enemy.radius - 6 },
            `${tickDmg}`,
            VFX_PALETTE.emberVermilion,
            0.85,
          );
          vfx?.spawnBurst({
            pos: enemy.pos,
            kind: 'ember',
            count: 4,
            color: VFX_PALETTE.emberVermilion,
            secondaryColor: VFX_PALETTE.solarGold,
            speedMin: 25,
            speedMax: 75,
            lifeMin: 0.2,
            lifeMax: 0.45,
          });
          if (enemy.hp <= 0) {
            enemy.state = 'dead';
            burnKills.push(enemy);
          }
        }
      } else {
        runtime.burnTickAccum.set(enemy.id, nextAccum);
      }

      if (enemy.burnTimer <= 0) {
        runtime.enemyBurnDps.delete(enemy.id);
        runtime.burnTickAccum.delete(enemy.id);
      }
    }
  }

  // 6. Cinder-Whet Edge burn DoT on Boss (immune during phase_shift)
  if (
    boss &&
    boss.state !== 'defeated' &&
    boss.state !== 'phase_shift' &&
    boss.hp > 0 &&
    runtime.bossBurnTimer > 0
  ) {
    runtime.bossBurnTimer = Math.max(0, runtime.bossBurnTimer - dt);
    const bossKey = boss.id;
    const prevAccum = runtime.burnTickAccum.get(bossKey) ?? 0;
    const nextAccum = prevAccum + dt;
    if (nextAccum >= BURN_TICK_INTERVAL) {
      runtime.burnTickAccum.set(bossKey, nextAccum - BURN_TICK_INTERVAL);
      const tickDmg = Math.max(1, Math.round(runtime.bossBurnDps * BURN_TICK_INTERVAL));
      if (boss.stasisFactor < 0.25 || chronoSystem?.isTargetFrozen(boss.id)) {
        recordTargetStasisDamage(boss.id, tickDmg, boss.pos, boss.radius, runtime, chronoSystem);
      } else {
        boss.hp = Math.max(0, boss.hp - tickDmg);
        boss.hitFlashTimer = Math.max(boss.hitFlashTimer, 0.05);
        vfx?.spawnFloatingText(
          { x: boss.pos.x + (Math.random() - 0.5) * 24, y: boss.pos.y - boss.radius - 8 },
          `${tickDmg}`,
          VFX_PALETTE.emberVermilion,
          0.9,
        );
        vfx?.spawnBurst({
          pos: boss.pos,
          kind: 'ember',
          count: 5,
          color: VFX_PALETTE.emberVermilion,
          speedMin: 35,
          speedMax: 95,
          lifeMin: 0.25,
          lifeMax: 0.5,
        });
        if (boss.hp <= 0) {
          boss.state = 'defeated';
          bossBurnDefeated = true;
        }
      }
    } else {
      runtime.burnTickAccum.set(bossKey, nextAccum);
    }
    if (runtime.bossBurnTimer <= 0) {
      runtime.burnTickAccum.delete(bossKey);
    }
  }

  return {
    globalEnemyTimeScale,
    burnKills,
    bossBurnDefeated,
    sandBleedDamage,
  };
}

// ============================================================================
// COMBAT EVENT HOOKS
// ============================================================================

/**
 * Resolves damage multipliers, critical strike rolls, Pendulum Metronome tempo stacks
 * (plus guaranteed crit every 4th hit), Diadem of Zero Hour low-HP bonus, and Cinder Burn.
 */
export function onPlayerAttackHit(ctx: RelicHitContext): RelicHitResolution {
  const { player, runtime, baseDamage } = ctx;
  const stats = computeRelicStats(player.equippedRelics);
  const precisionCritPct = getUpgradeCumulativeBonus(
    'stasisLens',
    player.upgrades.stasisLens,
  ).primary;

  // Pendulum Metronome: build tempo stacks & track every 4th hit guaranteed crit
  let isMetronomeCrit = false;
  if (hasRelic(player, 'pendulum_metronome')) {
    const cap = stats.maxTempoStacks > 0 ? stats.maxTempoStacks : 6;
    runtime.tempoStacks = Math.min(cap, runtime.tempoStacks + 1);
    runtime.tempoDecayTimer = TEMPO_DECAY_SECONDS;
    runtime.metronomeHitCounter += 1;
    if (runtime.metronomeHitCounter >= 4) {
      runtime.metronomeHitCounter = 0;
      isMetronomeCrit = true;
    }
  }

  // Damage multiplier: Cinder-Whet Edge + Overdrive Pinion + Chrono Path Boon + Path Synergy + Zero Hour Crown + Overdrive
  const auth = ctx.effectiveStats ?? getCachedEffectiveStats(player);
  const pathBoon = auth ? CHRONO_PATH_BOONS[auth.chronoPath] : null;
  let dmgMult =
    stats.bladeDamageMult +
    (pathBoon ? pathBoon.bladeDamageMult : 0) +
    (auth ? auth.activeSynergyCount * 0.04 : 0);
  const hpRatio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
  if (stats.lowHpDamageMult > 0 && hpRatio <= Math.max(0.35, stats.zeroHourTriggerHpRatio)) {
    dmgMult += stats.lowHpDamageMult;
  }
  if (player.overdriveActive) {
    dmgMult += 0.25;
  }

  // Crit chance: base 8% + Path boon + Precision Escapement upgrade + Relic bonuses + Tempo stacks
  const critChance = Math.min(
    0.95,
    0.08 +
      (pathBoon ? pathBoon.critChanceBonus : 0) +
      precisionCritPct / 100 +
      stats.critChanceBonus +
      runtime.tempoStacks * stats.critPerTempoStack,
  );
  const isCrit = Boolean(ctx.forceCrit) || isMetronomeCrit || Math.random() < critChance;
  const critMult = isCrit ? (ctx.critDamageMultOverride ?? (auth ? auth.critDamageMult : 1.55)) : 1.0;

  const finalDamage = Math.max(1, Math.round(baseDamage * dmgMult * critMult));

  // Cinder-Whet Edge burn ignition
  let appliedBurn = false;
  if (stats.burnDps > 0 && stats.burnDurationSec > 0) {
    appliedBurn = true;
    if (ctx.targetIsBoss && ctx.targetBoss) {
      runtime.bossBurnTimer = Math.max(runtime.bossBurnTimer, stats.burnDurationSec);
      runtime.bossBurnDps = stats.burnDps;
    } else if (ctx.targetEnemy) {
      ctx.targetEnemy.burnTimer = Math.max(ctx.targetEnemy.burnTimer, stats.burnDurationSec);
      runtime.enemyBurnDps.set(ctx.targetEnemy.id, stats.burnDps);
    }
  }

  return {
    damage: finalDamage,
    isCrit,
    isMetronomeCrit,
    appliedBurn,
    tempoStacks: runtime.tempoStacks,
  };
}

/**
 * Overdrive Pinion (`clockwork_overdrive`):
 * Combo Hit 3 unleashes a piercing ember crescent shockwave projectile!
 */
export function onPlayerComboFinisher(
  player: PlayerState,
  aimAngle: number,
  baseBladeDamage: number,
  projectiles: Projectile[],
  vfx?: VFXManager,
  audio?: IAudioEngine,
): Projectile | null {
  const stats = computeRelicStats(player.equippedRelics);
  if (stats.comboShockwaveDamageMult <= 0) return null;

  const speed = 520;
  const range = Math.max(150, stats.comboShockwaveRange);
  const lifetime = Math.max(0.32, range / speed);
  const damage = Math.round(baseBladeDamage * stats.comboShockwaveDamageMult * stats.bladeDamageMult);
  const dirX = Math.cos(aimAngle);
  const dirY = Math.sin(aimAngle);

  const shockwaveProj: Projectile = {
    id: nextRelicProjectileId('overdrive_wave'),
    owner: 'player',
    kind: 'arc_wave',
    pos: {
      x: player.pos.x + dirX * (player.radius + 18),
      y: player.pos.y + dirY * (player.radius + 18),
    },
    vel: {
      x: dirX * speed,
      y: dirY * speed,
    },
    radius: 26,
    damage,
    lifetime,
    maxLifetime: lifetime,
    color: VFX_PALETTE.emberVermilion,
    piercing: true,
    homing: false,
    stasisFactor: 1,
    parried: false,
    hitIds: [],
  };

  projectiles.push(shockwaveProj);
  vfx?.spawnShockwave(player.pos, 72, VFX_PALETTE.emberVermilion, 0.24, 3);
  audio?.playSfx('heavy_slash', 0.65, 0.08);
  return shockwaveProj;
}

/**
 * Voltaic Escapement (`parry_lightning`):
 * Perfect parries arc brass lightning to up to 3 nearby enemies/boss for 38 shock damage!
 */
export function onPlayerPerfectParry(
  player: PlayerState,
  runtime: RelicRuntimeState,
  enemies: EnemyState[],
  boss: BossState | null,
  vfx?: VFXManager,
  audio?: IAudioEngine,
  chronoSystem?: ChronoSystem,
): ParryLightningResult {
  const stats = computeRelicStats(player.equippedRelics);
  if (stats.parryLightningDamage <= 0 || stats.parryLightningTargets <= 0) {
    return { triggered: false, targetsHit: 0, killedEnemies: [], bossHit: false, totalDamage: 0 };
  }

  interface LightningCandidate {
    id: string;
    pos: Vec2;
    distSq: number;
    enemy?: EnemyState;
    isBoss: boolean;
  }

  const maxRangeSq = 340 * 340;
  const candidates: LightningCandidate[] = [];

  for (const enemy of enemies) {
    if (enemy.state === 'dead' || enemy.hp <= 0) continue;
    const dx = enemy.pos.x - player.pos.x;
    const dy = enemy.pos.y - player.pos.y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= maxRangeSq) {
      candidates.push({ id: enemy.id, pos: enemy.pos, distSq: dSq, enemy, isBoss: false });
    }
  }

  if (boss && boss.state !== 'defeated' && boss.state !== 'phase_shift' && boss.hp > 0) {
    const dx = boss.pos.x - player.pos.x;
    const dy = boss.pos.y - player.pos.y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= maxRangeSq) {
      candidates.push({ id: boss.id, pos: boss.pos, distSq: dSq, isBoss: true });
    }
  }

  candidates.sort((a, b) => a.distSq - b.distSq);
  const chosen = candidates.slice(0, stats.parryLightningTargets);

  const killedEnemies: EnemyState[] = [];
  let bossHit = false;
  let totalDamage = 0;
  const shockDamage = Math.round(stats.parryLightningDamage);

  let prevX = player.pos.x;
  let prevY = player.pos.y;

  for (const target of chosen) {
    vfx?.onLightningChain(prevX, prevY, target.pos.x, target.pos.y, VFX_PALETTE.solarGold);
    prevX = target.pos.x;
    prevY = target.pos.y;

    if (target.isBoss && boss) {
      bossHit = true;
      totalDamage += shockDamage;
      if (boss.stasisFactor < 0.25 || chronoSystem?.isTargetFrozen(boss.id)) {
        recordTargetStasisDamage(boss.id, shockDamage, boss.pos, boss.radius, runtime, chronoSystem);
        vfx?.spawnFloatingText(
          { x: boss.pos.x, y: boss.pos.y - boss.radius - 10 },
          `+${shockDamage}`,
          VFX_PALETTE.stasisAmber,
          1.0,
        );
      } else {
        boss.hp = Math.max(0, boss.hp - shockDamage);
        boss.hitFlashTimer = 0.14;
        vfx?.spawnFloatingText(
          { x: boss.pos.x, y: boss.pos.y - boss.radius - 10 },
          `${shockDamage}⚡`,
          VFX_PALETTE.solarGold,
          1.15,
        );
        if (boss.hp <= 0) {
          boss.state = 'defeated';
        }
      }
    } else if (target.enemy) {
      const enemy = target.enemy;
      totalDamage += shockDamage;
      if (enemy.stasisFactor < 0.25 || chronoSystem?.isTargetFrozen(enemy.id)) {
        recordTargetStasisDamage(enemy.id, shockDamage, enemy.pos, enemy.radius, runtime, chronoSystem);
        vfx?.spawnFloatingText(
          { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 8 },
          `+${shockDamage}`,
          VFX_PALETTE.stasisAmber,
          0.95,
        );
      } else {
        enemy.hp = Math.max(0, enemy.hp - shockDamage);
        enemy.hitFlashTimer = 0.14;
        enemy.staggerTimer = Math.max(enemy.staggerTimer, 0.35);
        vfx?.spawnFloatingText(
          { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 8 },
          `${shockDamage}⚡`,
          VFX_PALETTE.solarGold,
          1.1,
        );
        if (enemy.hp <= 0) {
          enemy.state = 'dead';
          killedEnemies.push(enemy);
        }
      }
    }
  }

  if (chosen.length > 0) {
    audio?.playSfx('parry_clang', 0.8, 0.12);
  }

  return {
    triggered: chosen.length > 0,
    targetsHit: chosen.length,
    killedEnemies,
    bossHit,
    totalDamage,
  };
}

/**
 * Eclipse Prism (`eclipse_prism`):
 * Parried projectiles reflect at 1.6x speed & 2.5x damage — and with Eclipse Prism,
 * split into 3 homing solar shards dealing 160% total reflected damage!
 */
export function onProjectileParried(
  player: PlayerState,
  original: Projectile,
  reflectAngle: number,
  vfx?: VFXManager,
): Projectile[] {
  const stats = computeRelicStats(player.equippedRelics);
  const origSpeed = Math.max(260, Math.hypot(original.vel.x, original.vel.y));
  const reflectedSpeed = origSpeed * 1.6;
  const baseReflectedDmg = Math.max(24, Math.round(original.damage * 2.5));

  if (stats.reflectSplitCount >= 3) {
    // Eclipse Prism: 3 homing solar shards totaling 160% of reflected damage
    const totalDmg = Math.round(baseReflectedDmg * stats.reflectDamageMult);
    const perShardDmg = Math.max(12, Math.round(totalDmg / stats.reflectSplitCount));
    const spreadStep = 0.26; // ~15 degrees between shards
    const mid = (stats.reflectSplitCount - 1) * 0.5;
    const spawned: Projectile[] = [];

    for (let i = 0; i < stats.reflectSplitCount; i += 1) {
      const angle = reflectAngle + (i - mid) * spreadStep;
      spawned.push({
        id: nextRelicProjectileId('prism_shard'),
        owner: 'player',
        kind: 'parried_orb',
        pos: { x: original.pos.x, y: original.pos.y },
        vel: {
          x: Math.cos(angle) * reflectedSpeed,
          y: Math.sin(angle) * reflectedSpeed,
        },
        radius: Math.max(9, original.radius * 0.9),
        damage: perShardDmg,
        lifetime: 2.2,
        maxLifetime: 2.2,
        color: VFX_PALETTE.solarGold,
        piercing: false,
        homing: true,
        stasisFactor: 1,
        parried: true,
        hitIds: [],
      });
    }

    vfx?.spawnFloatingText(
      { x: player.pos.x, y: player.pos.y - 34 },
      'PRISM SPLIT ×3',
      VFX_PALETTE.solarGold,
      1.1,
    );
    return spawned;
  }

  // Standard single enhanced reflection
  return [
    {
      id: nextRelicProjectileId('parried_orb'),
      owner: 'player',
      kind: 'parried_orb',
      pos: { x: original.pos.x, y: original.pos.y },
      vel: {
        x: Math.cos(reflectAngle) * reflectedSpeed,
        y: Math.sin(reflectAngle) * reflectedSpeed,
      },
      radius: Math.max(10, original.radius * 1.15),
      damage: Math.round(baseReflectedDmg * stats.reflectDamageMult),
      lifetime: 2.4,
      maxLifetime: 2.4,
      color: VFX_PALETTE.solarGold,
      piercing: false,
      homing: false,
      stasisFactor: 1,
      parried: true,
      hitIds: [],
    },
  ];
}

/**
 * Paradox Detonator (`echo_detonator`):
 * When an Echo Clone collapses, detonates in a 155px temporal blast dealing 65 damage!
 */
export function onEchoExpired(
  player: PlayerState,
  runtime: RelicRuntimeState,
  echoPos: Vec2,
  enemies: EnemyState[],
  boss: BossState | null,
  vfx?: VFXManager,
  audio?: IAudioEngine,
  chronoSystem?: ChronoSystem,
): EchoDetonationResult {
  const stats = computeRelicStats(player.equippedRelics);
  if (stats.echoDetonationDamage <= 0 || stats.echoDetonationRadius <= 0) {
    return { triggered: false, hitCount: 0, killedEnemies: [], bossHit: false, totalDamage: 0 };
  }

  const radius = stats.echoDetonationRadius;
  const damage = Math.round(stats.echoDetonationDamage);
  const killedEnemies: EnemyState[] = [];
  let hitCount = 0;
  let bossHit = false;
  let totalDamage = 0;

  vfx?.spawnShockwave(echoPos, radius, VFX_PALETTE.verdigrisTeal, 0.34, 5);
  vfx?.spawnBurst({
    pos: echoPos,
    kind: 'echo_trail',
    count: 26,
    color: VFX_PALETTE.verdigrisTeal,
    secondaryColor: VFX_PALETTE.solarGold,
    speedMin: 90,
    speedMax: 290,
    lifeMin: 0.25,
    lifeMax: 0.55,
  });
  vfx?.addScreenShake(0.35);
  vfx?.spawnFloatingText(
    { x: echoPos.x, y: echoPos.y - 24 },
    'PARADOX BLAST',
    VFX_PALETTE.oxidizedSeafoam,
    1.15,
  );
  audio?.playSfx('stasis_shatter', 0.85, 0.08);

  for (const enemy of enemies) {
    if (enemy.state === 'dead' || enemy.hp <= 0) continue;
    const dist = Math.hypot(enemy.pos.x - echoPos.x, enemy.pos.y - echoPos.y);
    if (dist <= radius + enemy.radius) {
      hitCount += 1;
      totalDamage += damage;
      if (enemy.stasisFactor < 0.25 || chronoSystem?.isTargetFrozen(enemy.id)) {
        recordTargetStasisDamage(enemy.id, damage, enemy.pos, enemy.radius, runtime, chronoSystem);
      } else {
        enemy.hp = Math.max(0, enemy.hp - damage);
        enemy.hitFlashTimer = 0.16;
        enemy.staggerTimer = Math.max(enemy.staggerTimer, 0.45);
        vfx?.spawnFloatingText(
          { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 6 },
          `${damage}`,
          VFX_PALETTE.oxidizedSeafoam,
          1.15,
        );
        if (enemy.hp <= 0) {
          enemy.state = 'dead';
          killedEnemies.push(enemy);
        }
      }
    }
  }

  if (boss && boss.state !== 'defeated' && boss.state !== 'phase_shift' && boss.hp > 0) {
    const dist = Math.hypot(boss.pos.x - echoPos.x, boss.pos.y - echoPos.y);
    if (dist <= radius + boss.radius) {
      hitCount += 1;
      bossHit = true;
      totalDamage += damage;
      if (boss.stasisFactor < 0.25 || chronoSystem?.isTargetFrozen(boss.id)) {
        recordTargetStasisDamage(boss.id, damage, boss.pos, boss.radius, runtime, chronoSystem);
      } else {
        boss.hp = Math.max(0, boss.hp - damage);
        boss.hitFlashTimer = 0.14;
        vfx?.spawnFloatingText(
          { x: boss.pos.x, y: boss.pos.y - boss.radius - 10 },
          `${damage}`,
          VFX_PALETTE.oxidizedSeafoam,
          1.2,
        );
        if (boss.hp <= 0) {
          boss.state = 'defeated';
        }
      }
    }
  }

  return { triggered: true, hitCount, killedEnemies, bossHit, totalDamage };
}

/**
 * Clepsydra Siphon (`stasis_siphon`):
 * Shattering or slaying an enemy caught in Chrono Stasis restores 14 HP & 15 Chrono Energy!
 */
export function onStasisShatterOrKill(
  player: PlayerState,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): { healedHp: number; restoredChrono: number } {
  const stats = computeRelicStats(player.equippedRelics);
  if (stats.stasisShatterHealHp <= 0 && stats.stasisShatterChrono <= 0) {
    return { healedHp: 0, restoredChrono: 0 };
  }

  const healPotency = 1 + getUpgradeCumulativeBonus('plating', player.upgrades.plating).secondary;
  const rawHeal = Math.round(stats.stasisShatterHealHp * healPotency);
  const prevHp = player.hp;
  player.hp = Math.min(player.maxHp, player.hp + rawHeal);
  const healedHp = player.hp - prevHp;

  const prevChrono = player.chrono;
  player.chrono = Math.min(player.maxChrono, player.chrono + stats.stasisShatterChrono);
  const restoredChrono = Math.round(player.chrono - prevChrono);

  if (healedHp > 0) {
    vfx?.onHeal(player.pos.x, player.pos.y, healedHp);
  } else if (restoredChrono > 0) {
    vfx?.spawnFloatingText(
      { x: player.pos.x, y: player.pos.y - 24 },
      `+${restoredChrono} CHRONO`,
      VFX_PALETTE.verdigrisTeal,
      0.95,
    );
  }
  audio?.playSfx('heal_chime', 0.65, 0.06);

  return { healedHp, restoredChrono };
}

/**
 * Resolves incoming damage to the player through:
 * 1. Verdigris Aegis (`verdigris_aegis`) — absorbs up to 25 dmg on a 14s CD
 * 2. Hourglass Heart (`hourglass_heart`) — converts 30% of burst damage into sand-bleed
 * 3. Diadem of Zero Hour (`zero_hour_crown`) — triggers 3s 50% time dilation below 35% HP
 */
export function onPlayerIncomingDamage(
  player: PlayerState,
  runtime: RelicRuntimeState,
  rawDamage: number,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): RelicDamageIntakeResult {
  const stats = computeRelicStats(player.equippedRelics);
  let remaining = Math.max(0, Math.round(rawDamage));
  let aegisAbsorbed = 0;
  let bleedDeferred = 0;
  let zeroHourTriggered = false;

  // 1. Verdigris Aegis barrier
  if (stats.aegisShieldAmount > 0 && runtime.aegisShield > 0 && remaining > 0) {
    aegisAbsorbed = Math.min(runtime.aegisShield, remaining);
    runtime.aegisShield -= aegisAbsorbed;
    remaining -= aegisAbsorbed;
    if (runtime.aegisShield <= 0) {
      runtime.aegisCooldownTimer = stats.aegisCooldownSec > 0 ? stats.aegisCooldownSec : 14;
      vfx?.spawnShockwave(player.pos, player.radius + 32, VFX_PALETTE.verdigrisTeal, 0.3, 4);
      vfx?.spawnFloatingText(
        { x: player.pos.x, y: player.pos.y - 28 },
        `AEGIS -${aegisAbsorbed}`,
        VFX_PALETTE.oxidizedSeafoam,
        1.0,
      );
      audio?.playSfx('parry_clang', 0.6, 0.1);
    }
  }

  // 2. Hourglass Heart burst-to-bleed cushioning
  if (stats.bleedConversionRatio > 0 && remaining >= 4) {
    bleedDeferred = Math.round(remaining * stats.bleedConversionRatio);
    remaining = Math.max(1, remaining - bleedDeferred);
    runtime.sandBleedPool += bleedDeferred;
  }

  // 3. Check Diadem of Zero Hour trigger after projected HP drop
  const projectedHp = Math.max(0, player.hp - remaining);
  const thresholdHp = player.maxHp * stats.zeroHourTriggerHpRatio;
  if (
    stats.zeroHourTriggerHpRatio > 0 &&
    projectedHp > 0 &&
    projectedHp <= thresholdHp &&
    runtime.zeroHourCooldownTimer <= 0 &&
    runtime.zeroHourActiveTimer <= 0
  ) {
    zeroHourTriggered = true;
    runtime.zeroHourActiveTimer = stats.zeroHourDurationSec > 0 ? stats.zeroHourDurationSec : 3;
    runtime.zeroHourCooldownTimer = stats.zeroHourCooldownSec > 0 ? stats.zeroHourCooldownSec : 20;
    vfx?.spawnShockwave(player.pos, 260, VFX_PALETTE.solarGold, 0.5, 5);
    vfx?.triggerFlash(VFX_PALETTE.stasisAmber, 0.45, 0.25);
    vfx?.spawnFloatingText(
      { x: player.pos.x, y: player.pos.y - 40 },
      'ZERO HOUR DILATION',
      VFX_PALETTE.solarGold,
      1.3,
    );
    audio?.playSfx('stasis_cast', 0.9, 0.05);
  }

  return {
    immediateDamage: remaining,
    aegisAbsorbed,
    bleedDeferred,
    zeroHourTriggered,
  };
}

// ============================================================================
// SHARED INTERNAL GEOMETRY HELPERS (USED ACROSS src/combat/*)
// ============================================================================

export interface ObstacleRect extends Rect {
  blocksProjectiles?: boolean;
}

export function clampNum(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function normalizeAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDelta(from: number, to: number): number {
  return normalizeAngle(to - from);
}

export function normalizeVec(v: Vec2, fallback: Vec2 = { x: 1, y: 0 }): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len <= 1e-6) return { x: fallback.x, y: fallback.y };
  return { x: v.x / len, y: v.y / len };
}

export function circleIntersectsRect(pos: Vec2, radius: number, rect: Rect): boolean {
  const cx = clampNum(pos.x, rect.x, rect.x + rect.w);
  const cy = clampNum(pos.y, rect.y, rect.y + rect.h);
  const dx = pos.x - cx;
  const dy = pos.y - cy;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Smooth circle-vs-AABB sliding resolution with world-bounds clamping.
 */
export function resolveEntityObstacles(
  pos: Vec2,
  radius: number,
  obstacles: readonly ObstacleRect[],
  worldBounds?: Rect,
): boolean {
  let collided = false;
  for (let pass = 0; pass < 2; pass += 1) {
    for (const rect of obstacles) {
      const cx = clampNum(pos.x, rect.x, rect.x + rect.w);
      const cy = clampNum(pos.y, rect.y, rect.y + rect.h);
      const dx = pos.x - cx;
      const dy = pos.y - cy;
      const distSq = dx * dx + dy * dy;

      if (distSq < radius * radius) {
        collided = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.y += (dy / dist) * push;
        } else {
          // Center inside rect — push out along shallowest axis
          const left = pos.x - rect.x;
          const right = rect.x + rect.w - pos.x;
          const top = pos.y - rect.y;
          const bottom = rect.y + rect.h - pos.y;
          const minEdge = Math.min(left, right, top, bottom);
          if (minEdge === left) pos.x = rect.x - radius;
          else if (minEdge === right) pos.x = rect.x + rect.w + radius;
          else if (minEdge === top) pos.y = rect.y - radius;
          else pos.y = rect.y + rect.h + radius;
        }
      }
    }
  }

  if (worldBounds) {
    const minX = worldBounds.x + radius;
    const maxX = worldBounds.x + worldBounds.w - radius;
    const minY = worldBounds.y + radius;
    const maxY = worldBounds.y + worldBounds.h - radius;
    if (pos.x < minX) {
      pos.x = minX;
      collided = true;
    } else if (pos.x > maxX) {
      pos.x = maxX;
      collided = true;
    }
    if (pos.y < minY) {
      pos.y = minY;
      collided = true;
    } else if (pos.y > maxY) {
      pos.y = maxY;
      collided = true;
    }
  }

  return collided;
}

/**
 * Tests whether a circle at `targetPos` (with `targetRadius`) intersects a line segment `[a, b]`
 * expanded by `beamHalfWidth`. Ideal for boss sweeping laser beams and piercing dashes.
 */
export function segmentIntersectsCircle(
  a: Vec2,
  b: Vec2,
  targetPos: Vec2,
  targetRadius: number,
  beamHalfWidth = 0,
): boolean {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= 1e-6) {
    const r = targetRadius + beamHalfWidth;
    const dx = targetPos.x - a.x;
    const dy = targetPos.y - a.y;
    return dx * dx + dy * dy <= r * r;
  }
  const t = clampNum(((targetPos.x - a.x) * abx + (targetPos.y - a.y) * aby) / abLenSq, 0, 1);
  const closestX = a.x + abx * t;
  const closestY = a.y + aby * t;
  const dx = targetPos.x - closestX;
  const dy = targetPos.y - closestY;
  const combined = targetRadius + beamHalfWidth;
  return dx * dx + dy * dy <= combined * combined;
}

/**
 * Tests whether a target circle intersects a melee slash arc/cone.
 */
export function arcIntersectsCircle(
  origin: Vec2,
  aimAngle: number,
  arcSpan: number,
  arcRadius: number,
  targetPos: Vec2,
  targetRadius: number,
): boolean {
  const dx = targetPos.x - origin.x;
  const dy = targetPos.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist > arcRadius + targetRadius) return false;
  if (dist <= targetRadius + 8) return true; // Point-blank overlap always connects
  const angleToTarget = Math.atan2(dy, dx);
  const angularMargin = Math.atan2(targetRadius, Math.max(1, dist));
  return Math.abs(angleDelta(aimAngle, angleToTarget)) <= arcSpan * 0.5 + angularMargin;
}

/**
 * Checks whether an attack coming from `attackerPos` hits a Shielded Sentinel from the front.
 */
export function isBlockedByFrontShield(enemy: EnemyState, attackerPos: Vec2): boolean {
  if (enemy.kind !== 'shielded_sentinel') return false;
  if (enemy.state === 'staggered' || enemy.state === 'frozen' || enemy.stasisFactor < 0.25) {
    return false;
  }
  if (enemy.shield <= 0) return false;
  const facingAngle = Math.atan2(enemy.facing.y, enemy.facing.x);
  const incomingAngle = Math.atan2(attackerPos.y - enemy.pos.y, attackerPos.x - enemy.pos.x);
  return Math.abs(angleDelta(facingAngle, incomingAngle)) <= Math.PI * 0.52;
}
