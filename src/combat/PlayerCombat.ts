/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * PlayerCombat — Hades-grade 3-hit melee combo with dash-cancel, Chrono Dash with
 * multi-charge i-frames, Timed Escapement Parry (0.24s window), Chrono Stasis kinetic
 * damage stacking + 1.35x shatter detonation, and Echo Rewind combat hooks.
 */

import type { IAudioEngine } from '../audio';
import { BESTIARY_BY_ID, getUpgradeCumulativeBonus } from '../data';
import {
  CHRONO_PATH_BOONS,
  computeEffectiveStats,
  getCachedEffectiveStats,
  type ChronoSystem,
  type EffectivePlayerStats,
} from '../engine';
import type {
  BossState,
  ChronoPath,
  ComboRank,
  EchoClone,
  EnemyState,
  PlayerState,
  Projectile,
  Rect,
  StasisField,
  UpgradeLevels,
  Vec2,
} from '../types';
import { VFX_PALETTE, type VFXManager } from '../vfx';
import {
  arcIntersectsCircle,
  computeRelicStats,
  getEffectiveParryWindow,
  getRelicAttackSpeedMult,
  getShardGainMultiplier,
  isBlockedByFrontShield,
  normalizeVec,
  onEchoExpired,
  onPlayerAttackHit,
  onPlayerComboFinisher,
  onPlayerIncomingDamage,
  onPlayerPerfectParry,
  onStasisShatterOrKill,
  recordTargetStasisDamage,
  resolveEntityObstacles,
  syncPlayerRelicCaps,
  type ObstacleRect,
  type RelicRuntimeState,
} from './RelicHooks';

// ============================================================================
// TYPES & CONSTANTS
// ============================================================================

export interface ChronoDodgeInfo {
  pos: Vec2;
  chronoRestored: number;
  dashCooldownRefunded: number;
}

export interface HeavyCleaveInfo {
  pos: Vec2;
  angle: number;
  range: number;
  damage: number;
  stasisShattered: number;
  shieldsShattered: number;
}

export interface ComboRankInfo {
  rank: ComboRank;
  label: string;
  minCombo: number;
  chronoRegenBonus: number;
  shardBonus: number;
  trailScale: number;
  color: string;
}

const COMBO_RANK_TABLE: readonly ComboRankInfo[] = [
  { rank: 'SSS', label: 'ZERO HOUR', minCombo: 30, chronoRegenBonus: 0.5, shardBonus: 0.5, trailScale: 1.45, color: '#FFF2B2' },
  { rank: 'S', label: 'SOVEREIGN', minCombo: 18, chronoRegenBonus: 0.4, shardBonus: 0.35, trailScale: 1.32, color: '#F2C04B' },
  { rank: 'A', label: 'ASTRA', minCombo: 10, chronoRegenBonus: 0.28, shardBonus: 0.25, trailScale: 1.22, color: '#F28034' },
  { rank: 'B', label: 'BRASSWORK', minCombo: 5, chronoRegenBonus: 0.18, shardBonus: 0.15, trailScale: 1.14, color: '#48D1BE' },
  { rank: 'C', label: 'CADENCE', minCombo: 2, chronoRegenBonus: 0.1, shardBonus: 0.1, trailScale: 1.06, color: '#C8A26A' },
  { rank: 'D', label: 'DORMANT', minCombo: 0, chronoRegenBonus: 0, shardBonus: 0, trailScale: 1.0, color: '#8C7A65' },
];

export function getComboRank(comboCount: number): ComboRank {
  if (comboCount >= 30) return 'SSS';
  if (comboCount >= 18) return 'S';
  if (comboCount >= 10) return 'A';
  if (comboCount >= 5) return 'B';
  if (comboCount >= 2) return 'C';
  return 'D';
}

export function getComboRankInfo(comboCount: number): ComboRankInfo {
  for (let i = 0; i < COMBO_RANK_TABLE.length; i++) {
    if (comboCount >= COMBO_RANK_TABLE[i].minCombo) {
      return COMBO_RANK_TABLE[i];
    }
  }
  return COMBO_RANK_TABLE[COMBO_RANK_TABLE.length - 1];
}

export interface PlayerCombatInput {
  moveDir: Vec2;
  aimDir: Vec2;
  attackPressed: boolean;
  dashPressed: boolean;
  parryPressed: boolean;
  stasisPressed: boolean;
  rewindPressed: boolean;
  overdrivePressed?: boolean;
  attackHeld?: boolean;
  heavyReleaseDurationSec?: number;
}

export interface PlayerCombatContext {
  player: PlayerState;
  enemies: EnemyState[];
  boss: BossState | null;
  projectiles: Projectile[];
  stasisFields: StasisField[];
  echoClones: EchoClone[];
  obstacles: readonly ObstacleRect[];
  worldBounds?: Rect;
  relicRuntime: RelicRuntimeState;
  effectiveStats?: EffectivePlayerStats;
  chronoPath?: ChronoPath;
  chronoSystem?: ChronoSystem;
  vfx?: VFXManager;
  audio?: IAudioEngine;
  /** Optional hook so ChronoSystem can spawn its own StasisField when Q is pressed. */
  onRequestStasis?: (pos: Vec2, radius: number, duration: number) => StasisField | null;
  /** Optional hook so ChronoSystem can perform its full Ring-Buffer Echo Rewind when E is pressed. */
  onRequestEchoRewind?: () => EchoClone | null;
  /** Optional callback fired when a Heavy Charge Crucible Cleave unleashes. */
  onHeavyCleave?: (info: HeavyCleaveInfo) => void;
  /** Optional callback fired when a Perfect Chrono Dodge triggers during dash overlap. */
  onChronoDodge?: (info: ChronoDodgeInfo) => void;
}

export interface PlayerCombatStepResult {
  attacked: boolean;
  comboStepTriggered: 0 | 1 | 2 | 3;
  heavyCleaveTriggered: boolean;
  riposteTriggered: boolean;
  dashed: boolean;
  dashCancelled: boolean;
  parryStarted: boolean;
  stasisCast: boolean;
  rewindCast: boolean;
  overdriveActivated: boolean;
  enemiesHit: number;
  enemiesKilled: EnemyState[];
  bossHit: boolean;
  bossDefeated: boolean;
  stasisShatters: number;
  shardsEarned: number;
  scoreEarned: number;
}

export interface MeleeParryCheckResult {
  parried: boolean;
  killedEnemies: EnemyState[];
  bossDefeated: boolean;
}

export interface PlayerDamageResult {
  applied: boolean;
  parried: boolean;
  chronoDodged: boolean;
  damageTaken: number;
  aegisAbsorbed: number;
  bleedDeferred: number;
  zeroHourTriggered: boolean;
  died: boolean;
}

interface ComboStepSpec {
  step: 1 | 2 | 3;
  damageMult: number;
  range: number;
  arcSpan: number;
  activeDuration: number;
  recoveryDuration: number;
  lungeSpeed: number;
  knockback: number;
  sfx: 'slash_1' | 'slash_2' | 'slash_3';
}

const COMBO_SPECS: Readonly<Record<1 | 2 | 3, ComboStepSpec>> = {
  1: {
    step: 1,
    damageMult: 1.0,
    range: 94,
    arcSpan: (115 * Math.PI) / 180,
    activeDuration: 0.16,
    recoveryDuration: 0.13,
    lungeSpeed: 165,
    knockback: 120,
    sfx: 'slash_1',
  },
  2: {
    step: 2,
    damageMult: 1.15,
    range: 100,
    arcSpan: (135 * Math.PI) / 180,
    activeDuration: 0.18,
    recoveryDuration: 0.15,
    lungeSpeed: 215,
    knockback: 155,
    sfx: 'slash_2',
  },
  3: {
    step: 3,
    damageMult: 1.65,
    range: 120,
    arcSpan: (195 * Math.PI) / 180,
    activeDuration: 0.24,
    recoveryDuration: 0.25,
    lungeSpeed: 325,
    knockback: 280,
    sfx: 'slash_3',
  },
};

const BASE_MOVE_SPEED = 245;
const BASE_BLADE_DAMAGE = 22;
const DASH_SPEED = 735;
const DASH_DURATION = 0.16;
const DASH_IFRAMES = 0.22;
const BASE_DASH_COOLDOWN = 1.15;
const PARRY_COOLDOWN = 0.7;
const RIPOSTE_WINDOW_SEC = 1.1;
const STASIS_COST = 30;
const STASIS_COOLDOWN = 7.5;
const BASE_STASIS_RADIUS = 125;
const BASE_STASIS_DURATION = 3.8;
const STASIS_SHATTER_MULT = 1.35;
const STASIS_SHATTER_AOE = 128;
const ECHO_COST = 25;
const ECHO_COOLDOWN = 6.5;
const BASE_ECHO_DURATION = 3.2;
const OVERDRIVE_COST = 60;
const OVERDRIVE_DURATION = 5.5;
const BASE_CHRONO_REGEN_PER_SEC = 10;
const COMBO_CHAIN_WINDOW = 0.65;

export const HEAVY_CHARGE_THRESHOLD_SEC = 0.45;
const HEAVY_CHARGE_MAX_SEC = 0.85;
const HEAVY_CLEAVE_DAMAGE_MULT = 2.2;
const HEAVY_CLEAVE_RANGE = 150;
const HEAVY_CLEAVE_ARC = (210 * Math.PI) / 180;
const HEAVY_CLEAVE_ACTIVE_DURATION = 0.24;
const HEAVY_CLEAVE_RECOVERY_DURATION = 0.24;
const HEAVY_CLEAVE_LUNGE = 360;
const HEAVY_CLEAVE_KNOCKBACK = 340;

let fieldSeq = 1;
let echoSeq = 1;

// ============================================================================
// PLAYER FACTORY
// ============================================================================

export function createPlayerState(
  spawnPos: Vec2,
  upgrades?: Partial<UpgradeLevels>,
  equippedRelics: readonly string[] = [],
  chronoPath?: ChronoPath,
): PlayerState {
  const upg: UpgradeLevels = {
    blade: upgrades?.blade ?? 0,
    astrolabe: upgrades?.astrolabe ?? 0,
    plating: upgrades?.plating ?? 0,
    echoCore: upgrades?.echoCore ?? 0,
    stasisLens: upgrades?.stasisLens ?? 0,
  };

  const stats = computeRelicStats(equippedRelics);
  const pathHpBonus = chronoPath ? CHRONO_PATH_BOONS[chronoPath].maxHpBonus : 0;
  const platingHp = getUpgradeCumulativeBonus('plating', upg.plating).primary;
  const astrolabeChrono = getUpgradeCumulativeBonus('astrolabe', upg.astrolabe).primary;
  const maxHp = Math.round(120 + pathHpBonus + platingHp + stats.maxHpBonus);
  const maxChrono = Math.round(100 + astrolabeChrono + stats.maxChronoBonus);
  const maxDashCharges = 2 + stats.dashChargesBonus;

  return {
    pos: { x: spawnPos.x, y: spawnPos.y },
    vel: { x: 0, y: 0 },
    facing: { x: 1, y: 0 },
    radius: 16,
    hp: maxHp,
    maxHp,
    chrono: maxChrono,
    maxChrono,
    dashCharges: maxDashCharges,
    maxDashCharges,
    dashCooldown: 0,
    dashTimer: 0,
    dashDir: { x: 1, y: 0 },
    invulnTimer: 0,
    hitFlashTimer: 0,
    attackComboStep: 0,
    attackTimer: 0,
    attackCooldown: 0,
    attackArcAngle: 0,
    heavyChargeTimer: 0,
    parryWindowTimer: 0,
    parryCooldown: 0,
    stasisCooldown: 0,
    echoCooldown: 0,
    rewindCooldown: 0,
    overdriveTimer: 0,
    overdriveActive: false,
    comboCount: 0,
    comboTimer: 0,
    maxCombo: 0,
    emberShards: 0,
    chronoCores: 0,
    relics: [...equippedRelics],
    equippedRelics: [...equippedRelics],
    upgrades: upg,
    alive: true,
    score: 0,
    damageTaken: 0,
    perfectParries: 0,
    echoesTriggered: 0,
    stasisCaptures: 0,
    riposteTimer: 0,
    chronoDodgeTimer: 0,
    comboRank: 'D',
  };
}

// ============================================================================
// STANDALONE PARRY, DAMAGE & STASIS HELPERS (CALLED BY ENEMY/BOSS AI TOO)
// ============================================================================

/**
 * Checks if an incoming enemy/boss melee attack is intercepted by Kaelen's active
 * Timed Escapement Parry window (0.24s base).
 * On success: negates hit, staggers attacker, grants Chrono Energy, 0.085s hitstop + slow-mo flash,
 * and triggers Voltaic Escapement chain lightning!
 */
/**
 * Triggers Perfect Chrono Dodge when an attack or projectile overlaps Kaelen during
 * the first 0.14s of a Chrono Dash (`dashTimer >= 0.02`), max once per dash.
 */
export function tryTriggerChronoDodge(
  player: PlayerState,
  vfx?: VFXManager,
  audio?: IAudioEngine,
  onChronoDodge?: (info: ChronoDodgeInfo) => void,
): boolean {
  if (!player.alive || player.dashTimer < 0.02 || (player.chronoDodgeTimer ?? 0) > 0) {
    return false;
  }

  player.chronoDodgeTimer = 0.28;
  const prevChrono = player.chrono;
  player.chrono = Math.min(player.maxChrono, player.chrono + 15);
  const chronoRestored = Math.round(player.chrono - prevChrono);

  let dashCooldownRefunded = 0;
  if (player.dashCooldown > 0) {
    dashCooldownRefunded = player.dashCooldown * 0.5;
    player.dashCooldown = Math.max(0, player.dashCooldown - dashCooldownRefunded);
  } else if (player.dashCharges < player.maxDashCharges) {
    player.dashCharges = Math.min(player.maxDashCharges, player.dashCharges + 1);
    dashCooldownRefunded = BASE_DASH_COOLDOWN * 0.5;
  }

  const dashAngle = Math.atan2(player.dashDir.y, player.dashDir.x);
  if (vfx) {
    vfx.camera.triggerSlowMo(0.35, 0.22, 5.0);
    vfx.spawnShockwave(player.pos, 95, VFX_PALETTE.oxidizedSeafoam, 0.26, 4);
    vfx.spawnBurst({
      pos: player.pos,
      kind: 'afterimage',
      count: 4,
      color: VFX_PALETTE.verdigrisTeal,
      secondaryColor: VFX_PALETTE.oxidizedSeafoam,
      speedMin: 30,
      speedMax: 110,
      lifeMin: 0.18,
      lifeMax: 0.34,
      direction: dashAngle + Math.PI,
      spread: 0.9,
    });
    vfx.spawnFloatingText(
      { x: player.pos.x, y: player.pos.y - 30 },
      'CHRONO DODGE!',
      VFX_PALETTE.oxidizedSeafoam,
      1.15,
    );
  }
  audio?.playSfx('chrono_dodge', 0.9, 0.04);

  onChronoDodge?.({
    pos: { x: player.pos.x, y: player.pos.y },
    chronoRestored,
    dashCooldownRefunded,
  });

  return true;
}

export function tryParryMeleeAttack(
  player: PlayerState,
  attackerPos: Vec2,
  attackerEnemy: EnemyState | null,
  attackerBoss: BossState | null,
  enemies: EnemyState[],
  boss: BossState | null,
  relicRuntime: RelicRuntimeState,
  vfx?: VFXManager,
  audio?: IAudioEngine,
  chronoSystem?: ChronoSystem,
): MeleeParryCheckResult {
  if (!player.alive || player.parryWindowTimer <= 0) {
    return { parried: false, killedEnemies: [], bossDefeated: false };
  }

  // Successful Perfect Melee Parry!
  player.perfectParries += 1;
  player.chrono = Math.min(player.maxChrono, player.chrono + 22);
  player.score += 200;
  player.invulnTimer = Math.max(player.invulnTimer, 0.34);
  player.parryCooldown = Math.min(player.parryCooldown, 0.15);
  player.parryWindowTimer = 0; // Consumed cleanly on parry contact
  player.riposteTimer = RIPOSTE_WINDOW_SEC; // 1.1s guaranteed 2.0x Crit Riposte window!

  if (attackerEnemy && attackerEnemy.state !== 'dead') {
    attackerEnemy.staggerTimer = Math.max(attackerEnemy.staggerTimer, 1.8);
    attackerEnemy.state = 'staggered';
    attackerEnemy.stateTimer = 1.8;
    attackerEnemy.telegraphProgress = 0;
    // Slight knockback away from player
    const push = normalizeVec({
      x: attackerEnemy.pos.x - player.pos.x,
      y: attackerEnemy.pos.y - player.pos.y,
    });
    attackerEnemy.vel.x = push.x * 160;
    attackerEnemy.vel.y = push.y * 160;
  }

  if (attackerBoss && attackerBoss.state !== 'defeated') {
    if (attackerBoss.state !== 'phase_shift') {
      attackerBoss.state = 'staggered';
      attackerBoss.stateTimer = 1.5;
      attackerBoss.weakPointExposed = true;
      attackerBoss.telegraphKind = 'none';
      attackerBoss.telegraphProgress = 0;
    }
  }

  const midX = (player.pos.x + attackerPos.x) * 0.5;
  const midY = (player.pos.y + attackerPos.y) * 0.5;
  vfx?.onParry(midX, midY);
  audio?.playSfx('parry_perfect', 0.95, 0.04);

  // Voltaic Escapement chain lightning!
  const lightning = onPlayerPerfectParry(
    player,
    relicRuntime,
    enemies,
    boss,
    vfx,
    audio,
    chronoSystem,
  );
  const shardMult = getShardGainMultiplier(player);
  for (const killed of lightning.killedEnemies) {
    const spec = BESTIARY_BY_ID[killed.kind];
    const shards = Math.max(1, Math.round(killed.dropShards * shardMult));
    player.emberShards += shards;
    player.score += spec ? spec.scoreValue : 150;
    vfx?.onEnemyDeath(killed.pos.x, killed.pos.y, spec?.colorAccent ?? VFX_PALETTE.emberVermilion, false);
    vfx?.onPickupShards(killed.pos.x, killed.pos.y - 10, shards);
    audio?.playSfx('enemy_death', 0.8, 0.08);
  }

  return {
    parried: true,
    killedEnemies: lightning.killedEnemies,
    bossDefeated: Boolean(boss && boss.hp <= 0),
  };
}

/**
 * Centralized damage handler for Kaelen. Respects i-frames, dash immunity,
 * Perfect Chrono Dodge, optional melee parry interception, and all defensive relics
 * (`verdigris_aegis`, `hourglass_heart`, `zero_hour_crown`).
 */
export function applyPlayerDamage(
  player: PlayerState,
  rawDamage: number,
  sourcePos: Vec2,
  relicRuntime: RelicRuntimeState,
  options?: {
    parryable?: boolean;
    attackerEnemy?: EnemyState | null;
    attackerBoss?: BossState | null;
    enemies?: EnemyState[];
    boss?: BossState | null;
    chronoSystem?: ChronoSystem;
    vfx?: VFXManager;
    audio?: IAudioEngine;
    knockback?: number;
    onChronoDodge?: (info: ChronoDodgeInfo) => void;
  },
): PlayerDamageResult {
  if (!player.alive || rawDamage <= 0) {
    return {
      applied: false,
      parried: false,
      chronoDodged: false,
      damageTaken: 0,
      aegisAbsorbed: 0,
      bleedDeferred: 0,
      zeroHourTriggered: false,
      died: false,
    };
  }

  // Check timed melee parry first
  if (options?.parryable && player.parryWindowTimer > 0) {
    const parryRes = tryParryMeleeAttack(
      player,
      sourcePos,
      options.attackerEnemy ?? null,
      options.attackerBoss ?? null,
      options.enemies ?? [],
      options.boss ?? null,
      relicRuntime,
      options.vfx,
      options.audio,
      options.chronoSystem,
    );
    if (parryRes.parried) {
      return {
        applied: false,
        parried: true,
        chronoDodged: false,
        damageTaken: 0,
        aegisAbsorbed: 0,
        bleedDeferred: 0,
        zeroHourTriggered: false,
        died: false,
      };
    }
  }

  // Dash i-frames (with Perfect Chrono Dodge detection during first 0.14s) or hit invulnerability
  if (player.dashTimer > 0) {
    const dodged = tryTriggerChronoDodge(
      player,
      options?.vfx,
      options?.audio,
      options?.onChronoDodge,
    );
    return {
      applied: false,
      parried: false,
      chronoDodged: dodged,
      damageTaken: 0,
      aegisAbsorbed: 0,
      bleedDeferred: 0,
      zeroHourTriggered: false,
      died: false,
    };
  }

  if (player.invulnTimer > 0) {
    return {
      applied: false,
      parried: false,
      chronoDodged: false,
      damageTaken: 0,
      aegisAbsorbed: 0,
      bleedDeferred: 0,
      zeroHourTriggered: false,
      died: false,
    };
  }

  const intake = onPlayerIncomingDamage(
    player,
    relicRuntime,
    rawDamage,
    options?.vfx,
    options?.audio,
  );

  if (intake.immediateDamage > 0) {
    player.hp = Math.max(0, player.hp - intake.immediateDamage);
    player.damageTaken += intake.immediateDamage;
    player.hitFlashTimer = 0.24;
    player.invulnTimer = 0.68;
    player.comboCount = 0;
    player.comboTimer = 0;
    player.comboRank = 'D';

    const knockAngle = Math.atan2(player.pos.y - sourcePos.y, player.pos.x - sourcePos.x);
    const kb = options?.knockback ?? 160;
    player.vel.x += Math.cos(knockAngle) * kb;
    player.vel.y += Math.sin(knockAngle) * kb;

    options?.vfx?.onHitPlayer(player.pos.x, player.pos.y, intake.immediateDamage, knockAngle);
    options?.audio?.playSfx('hit_player', 0.9, 0.06);

    if (player.hp <= 0) {
      player.alive = false;
    }
  } else {
    // Fully absorbed by Verdigris Aegis — grant brief grace so multi-frame hazard doesn't insta-drain
    player.invulnTimer = Math.max(player.invulnTimer, 0.3);
  }

  return {
    applied: intake.immediateDamage > 0,
    parried: false,
    chronoDodged: false,
    damageTaken: intake.immediateDamage,
    aegisAbsorbed: intake.aegisAbsorbed,
    bleedDeferred: intake.bleedDeferred,
    zeroHourTriggered: intake.zeroHourTriggered,
    died: !player.alive,
  };
}

/**
 * Detonates stored Stasis kinetic damage on a target (1.35x bonus + AoE shatter burst!).
 * Called automatically when a StasisField expires or when a target exits Stasis.
 */
export function detonateStasisTarget(
  targetId: string,
  targetPos: Vec2,
  player: PlayerState,
  enemies: EnemyState[],
  boss: BossState | null,
  relicRuntime: RelicRuntimeState,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): { detonatedDamage: number; killedEnemies: EnemyState[]; bossDefeated: boolean } {
  const stored = relicRuntime.stasisStoredDamage.get(targetId) ?? 0;
  relicRuntime.stasisStoredDamage.delete(targetId);

  if (stored <= 0) {
    return { detonatedDamage: 0, killedEnemies: [], bossDefeated: false };
  }

  const burstDamage = Math.max(1, Math.round(stored * STASIS_SHATTER_MULT));
  const splashDamage = Math.max(1, Math.round(burstDamage * 0.45));
  const killedEnemies: EnemyState[] = [];
  let bossDefeated = false;
  const shardMult = getShardGainMultiplier(player);

  vfx?.onStasisShatter(targetPos.x, targetPos.y, STASIS_SHATTER_AOE, burstDamage);
  audio?.playSfx('stasis_shatter', 0.95, 0.05);

  for (const enemy of enemies) {
    if (enemy.state === 'dead' || enemy.hp <= 0) continue;
    const isPrimary = enemy.id === targetId;
    const dist = Math.hypot(enemy.pos.x - targetPos.x, enemy.pos.y - targetPos.y);
    if (isPrimary || dist <= STASIS_SHATTER_AOE + enemy.radius) {
      const dmg = isPrimary ? burstDamage : splashDamage;
      enemy.hp = Math.max(0, enemy.hp - dmg);
      enemy.hitFlashTimer = 0.2;
      enemy.staggerTimer = Math.max(enemy.staggerTimer, 0.75);
      enemy.state = 'staggered';
      // Shatter breaks Sentinel shield cleanly!
      if (enemy.kind === 'shielded_sentinel' && enemy.shield > 0) {
        enemy.shield = 0;
      }
      if (!isPrimary) {
        vfx?.spawnFloatingText(
          { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 6 },
          `${dmg}`,
          VFX_PALETTE.stasisAmber,
          1.05,
        );
      }
      if (enemy.hp <= 0) {
        enemy.state = 'dead';
        const spec = BESTIARY_BY_ID[enemy.kind];
        const shards = Math.max(1, Math.round(enemy.dropShards * shardMult));
        player.emberShards += shards;
        player.score += spec ? spec.scoreValue : 150;
        killedEnemies.push(enemy);
        vfx?.onEnemyDeath(enemy.pos.x, enemy.pos.y, spec?.colorAccent ?? VFX_PALETTE.stasisAmber, false);
        vfx?.onPickupShards(enemy.pos.x, enemy.pos.y - 10, shards);
        audio?.playSfx('enemy_death', 0.8, 0.08);
      }
    }
  }

  if (boss && boss.state !== 'defeated' && boss.state !== 'phase_shift' && boss.hp > 0) {
    const isPrimary = boss.id === targetId;
    const dist = Math.hypot(boss.pos.x - targetPos.x, boss.pos.y - targetPos.y);
    if (isPrimary || dist <= STASIS_SHATTER_AOE + boss.radius) {
      const dmg = isPrimary ? burstDamage : splashDamage;
      boss.hp = Math.max(0, boss.hp - dmg);
      boss.hitFlashTimer = 0.2;
      if (boss.hp <= 0) {
        boss.state = 'defeated';
        bossDefeated = true;
      }
    }
  }

  // Clepsydra Siphon: shattering an enemy caught in Chrono Stasis restores 14 HP & 15 Chrono!
  onStasisShatterOrKill(player, vfx, audio);

  return { detonatedDamage: burstDamage, killedEnemies, bossDefeated };
}

// ============================================================================
// PLAYER COMBAT CONTROLLER CLASS
// ============================================================================

export class PlayerCombatSystem {
  private swingHitIds = new Set<string>();
  private comboChainTimer = 0;
  private attackActiveRemaining = 0;
  private attackRecoveryRemaining = 0;
  private dashTrailAccum = 0;
  private currentSwingDamage = BASE_BLADE_DAMAGE;
  private currentSwingKnockback = 120;
  private currentSwingRange = 94;
  private currentSwingArc = (115 * Math.PI) / 180;
  private currentSwingIsHeavyCleave = false;
  private currentSwingIsRiposte = false;
  private heavyCleaveStasisShattered = 0;
  private heavyCleaveShieldsShattered = 0;
  private heavyCleaveNotified = true;

  public reset(): void {
    this.swingHitIds.clear();
    this.comboChainTimer = 0;
    this.attackActiveRemaining = 0;
    this.attackRecoveryRemaining = 0;
    this.dashTrailAccum = 0;
    this.currentSwingIsHeavyCleave = false;
    this.currentSwingIsRiposte = false;
    this.heavyCleaveStasisShattered = 0;
    this.heavyCleaveShieldsShattered = 0;
    this.heavyCleaveNotified = true;
  }

  /**
   * Main 60fps player combat update: movement, 3-hit combo + Heavy Charge Cleave + dash-cancel,
   * Chrono Dash, Timed Parry + Riposte, Chrono Stasis, Echo Rewind, Stasis shatter, and Echo attacks.
   */
  public update(
    dt: number,
    input: PlayerCombatInput,
    ctx: PlayerCombatContext,
  ): PlayerCombatStepResult {
    const {
      player,
      enemies,
      projectiles,
      stasisFields,
      echoClones,
      obstacles,
      worldBounds,
      relicRuntime,
      vfx,
      audio,
    } = ctx;

    const res: PlayerCombatStepResult = {
      attacked: false,
      comboStepTriggered: 0,
      heavyCleaveTriggered: false,
      riposteTriggered: false,
      dashed: false,
      dashCancelled: false,
      parryStarted: false,
      stasisCast: false,
      rewindCast: false,
      overdriveActivated: false,
      enemiesHit: 0,
      enemiesKilled: [],
      bossHit: false,
      bossDefeated: false,
      stasisShatters: 0,
      shardsEarned: 0,
      scoreEarned: 0,
    };

    if (!player.alive) return res;

    const authStats =
      ctx.effectiveStats ??
      getCachedEffectiveStats(player) ??
      (ctx.chronoPath
        ? computeEffectiveStats(player.upgrades, player.equippedRelics, ctx.chronoPath)
        : undefined);

    const relicStats = syncPlayerRelicCaps(player, relicRuntime, authStats);
    const bladeUpgrade = getUpgradeCumulativeBonus('blade', player.upgrades.blade);
    const astrolabeUpgrade = getUpgradeCumulativeBonus('astrolabe', player.upgrades.astrolabe);
    const echoCoreUpgrade = getUpgradeCumulativeBonus('echoCore', player.upgrades.echoCore);

    // 1. Tick cooldowns, combo rank & passive Chrono Energy regeneration
    this.tickTimers(
      dt,
      player,
      relicStats,
      astrolabeUpgrade.secondary,
      echoCoreUpgrade.secondary,
      authStats,
    );
    player.comboRank = getComboRank(player.comboCount);

    // Update facing toward aim vector when not locked mid-dash
    if (player.dashTimer <= 0 && (Math.abs(input.aimDir.x) > 0.01 || Math.abs(input.aimDir.y) > 0.01)) {
      player.facing = normalizeVec(input.aimDir, player.facing);
    }

    // 2. Overdrive Activation (R)
    if (input.overdrivePressed && !player.overdriveActive && player.chrono >= OVERDRIVE_COST) {
      player.chrono -= OVERDRIVE_COST;
      player.overdriveActive = true;
      player.overdriveTimer = OVERDRIVE_DURATION;
      res.overdriveActivated = true;
      vfx?.spawnShockwave(player.pos, 150, VFX_PALETTE.solarGold, 0.4, 5);
      vfx?.triggerFlash(VFX_PALETTE.solarGold, 0.35, 0.2);
      vfx?.spawnFloatingText(
        { x: player.pos.x, y: player.pos.y - 34 },
        'CHRONO OVERDRIVE',
        VFX_PALETTE.solarGold,
        1.25,
      );
      audio?.playSfx('overdrive_activate', 0.9, 0.04);
    }

    // 3. Timed Parry Activation (RMB / K)
    if (input.parryPressed && player.parryCooldown <= 0 && player.dashTimer <= 0) {
      const windowSec = getEffectiveParryWindow(player, authStats);
      player.parryWindowTimer = windowSec;
      player.parryCooldown = PARRY_COOLDOWN;
      // Parry cancels attack recovery for crisp Sekiro/Hades defense!
      if (this.attackActiveRemaining <= 0 && this.attackRecoveryRemaining > 0) {
        this.attackRecoveryRemaining = 0;
        player.attackTimer = 0;
      }
      res.parryStarted = true;
      vfx?.spawnShockwave(player.pos, player.radius + 28, VFX_PALETTE.parchmentIvory, windowSec, 3);
      audio?.playSfx('parry_clang', 0.55, 0.08);
    }

    // 4. Chrono Dash Activation (Space / Shift) — SUPPORTS DASH-CANCEL OUT OF RECOVERY!
    if (input.dashPressed && player.dashCharges > 0 && player.dashTimer <= 0) {
      const wasInRecovery = this.attackRecoveryRemaining > 0 || this.attackActiveRemaining > 0;
      if (wasInRecovery) {
        this.attackActiveRemaining = 0;
        this.attackRecoveryRemaining = 0;
        player.attackTimer = 0;
        this.swingHitIds.clear();
        res.dashCancelled = true;
      }

      player.heavyChargeTimer = 0;
      const hasMove = Math.hypot(input.moveDir.x, input.moveDir.y) > 0.1;
      const dashVec = hasMove
        ? normalizeVec(input.moveDir, player.facing)
        : normalizeVec(player.facing);

      player.dashDir = dashVec;
      player.facing = { x: dashVec.x, y: dashVec.y };
      player.dashTimer = DASH_DURATION;
      player.invulnTimer = Math.max(player.invulnTimer, DASH_IFRAMES);
      player.dashCharges -= 1;

      const dashCdSec = authStats
        ? authStats.dashCooldownSec
        : BASE_DASH_COOLDOWN * Math.max(0.45, (1 - echoCoreUpgrade.secondary) * relicStats.dashCooldownMult);
      if (player.dashCooldown <= 0) {
        player.dashCooldown = dashCdSec;
      }

      this.dashTrailAccum = 0;
      res.dashed = true;

      const dashAngle = Math.atan2(dashVec.y, dashVec.x);
      vfx?.onDash(player.pos.x, player.pos.y, dashAngle, VFX_PALETTE.emberVermilion);
      audio?.playSfx('dash_whoosh', 0.85, 0.07);
    }

    // 5. Chrono Stasis (Q)
    if (input.stasisPressed && player.stasisCooldown <= 0 && player.chrono >= STASIS_COST) {
      const stasisRadius = authStats
        ? authStats.stasisRadius
        : Math.round(BASE_STASIS_RADIUS * relicStats.stasisRadiusMult);
      const stasisDuration = authStats
        ? authStats.stasisDurationSec
        : BASE_STASIS_DURATION + relicStats.stasisDurationBonusSec;
      const castPos: Vec2 = {
        x: player.pos.x + player.facing.x * 115,
        y: player.pos.y + player.facing.y * 115,
      };

      let field: StasisField | null = null;
      const delegated = Boolean(ctx.onRequestStasis);
      if (ctx.onRequestStasis) {
        field = ctx.onRequestStasis(castPos, stasisRadius, stasisDuration);
      } else {
        fieldSeq += 1;
        field = {
          id: `stasis_${fieldSeq}`,
          pos: castPos,
          radius: stasisRadius,
          lifetime: stasisDuration,
          maxLifetime: stasisDuration,
          slowFactor: 0.04,
          owner: 'player',
          trappedProjectiles: 0,
        };
        stasisFields.push(field);
      }

      if (field) {
        if (!delegated) {
          player.chrono -= STASIS_COST;
          player.stasisCooldown = STASIS_COOLDOWN;

          // Count newly captured enemies
          let captured = 0;
          for (const enemy of enemies) {
            if (enemy.state === 'dead' || enemy.hp <= 0) continue;
            if (Math.hypot(enemy.pos.x - field.pos.x, enemy.pos.y - field.pos.y) <= field.radius + enemy.radius) {
              captured += 1;
            }
          }
          player.stasisCaptures += captured;
        }
        res.stasisCast = true;

        vfx?.onStasisFreeze(field.pos.x, field.pos.y, field.radius);
        audio?.playSfx('stasis_cast', 0.9, 0.05);
      }
    }

    // 6. Echo Rewind (E)
    if (input.rewindPressed && player.echoCooldown <= 0 && player.chrono >= ECHO_COST) {
      let spawnedEcho: EchoClone | null = null;
      const delegated = Boolean(ctx.onRequestEchoRewind);
      if (ctx.onRequestEchoRewind) {
        spawnedEcho = ctx.onRequestEchoRewind();
      } else {
        echoSeq += 1;
        const echoDuration = BASE_ECHO_DURATION + relicStats.echoDurationBonusSec;
        spawnedEcho = {
          id: `echo_${echoSeq}`,
          pos: { x: player.pos.x, y: player.pos.y },
          facing: { x: player.facing.x, y: player.facing.y },
          radius: player.radius,
          lifetime: echoDuration,
          maxLifetime: echoDuration,
          recording: [],
          playbackIndex: 0,
          active: true,
          attackPulseTimer: 0.35,
          holdsPlates: true,
        };
        echoClones.push(spawnedEcho);
      }

      if (spawnedEcho) {
        if (!delegated) {
          player.chrono -= ECHO_COST;
          const echoCdMult = authStats
            ? authStats.echoCooldownMult
            : Math.max(0.55, 1 - echoCoreUpgrade.secondary);
          player.echoCooldown = ECHO_COOLDOWN * echoCdMult;
          player.rewindCooldown = player.echoCooldown;
          player.invulnTimer = Math.max(player.invulnTimer, 0.45);
          player.echoesTriggered += 1;
        }
        res.rewindCast = true;

        vfx?.onRewind(spawnedEcho.pos.x, spawnedEcho.pos.y, player.pos.x, player.pos.y);
        audio?.playSfx('echo_rewind', 0.9, 0.04);
      }
    }

    // 7. Heavy Charge Cleave ("Crucible Cleave") & 3-Hit Melee Sword Combo Activation (LMB / J)
    const prevHeavyCharge = player.heavyChargeTimer;
    if (input.attackHeld && player.dashTimer <= 0) {
      player.heavyChargeTimer = Math.min(HEAVY_CHARGE_MAX_SEC, player.heavyChargeTimer + dt);
    } else if (!input.attackHeld) {
      player.heavyChargeTimer = 0;
    }

    const heavyReleased =
      player.dashTimer <= 0 &&
      ((!input.attackHeld && prevHeavyCharge >= HEAVY_CHARGE_THRESHOLD_SEC) ||
        (input.heavyReleaseDurationSec ?? 0) >= HEAVY_CHARGE_THRESHOLD_SEC);

    const canStartAttack =
      player.dashTimer <= 0 &&
      this.attackActiveRemaining <= 0 &&
      this.attackRecoveryRemaining <= 0;

    if (heavyReleased && canStartAttack) {
      const atkSpeedMult = getRelicAttackSpeedMult(player, relicRuntime, authStats);
      const aimAngle = Math.atan2(player.facing.y, player.facing.x);
      const baseBlade = BASE_BLADE_DAMAGE + bladeUpgrade.primary;
      const riposteConsumed = (player.riposteTimer ?? 0) > 0;
      if (riposteConsumed) {
        player.riposteTimer = 0;
        res.riposteTriggered = true;
      }

      player.heavyChargeTimer = 0;
      player.attackComboStep = 3;
      player.attackArcAngle = aimAngle;
      this.attackActiveRemaining = HEAVY_CLEAVE_ACTIVE_DURATION / atkSpeedMult;
      this.attackRecoveryRemaining = HEAVY_CLEAVE_RECOVERY_DURATION / atkSpeedMult;
      player.attackTimer = this.attackActiveRemaining + this.attackRecoveryRemaining;
      player.attackCooldown = player.attackTimer;
      this.comboChainTimer = COMBO_CHAIN_WINDOW + player.attackTimer;
      this.swingHitIds.clear();

      this.currentSwingIsHeavyCleave = true;
      this.currentSwingIsRiposte = riposteConsumed;
      this.heavyCleaveStasisShattered = 0;
      this.heavyCleaveShieldsShattered = 0;
      this.heavyCleaveNotified = false;
      this.currentSwingDamage = baseBlade * HEAVY_CLEAVE_DAMAGE_MULT;
      this.currentSwingKnockback = HEAVY_CLEAVE_KNOCKBACK;
      this.currentSwingRange = HEAVY_CLEAVE_RANGE + (riposteConsumed ? 24 : 0);
      this.currentSwingArc = HEAVY_CLEAVE_ARC;

      const lunge = HEAVY_CLEAVE_LUNGE * (riposteConsumed ? 1.25 : 1.0);
      player.vel.x = Math.cos(aimAngle) * lunge;
      player.vel.y = Math.sin(aimAngle) * lunge;

      res.attacked = true;
      res.comboStepTriggered = 3;
      res.heavyCleaveTriggered = true;

      vfx?.onPlayerSlash(player.pos.x, player.pos.y, aimAngle, 3, this.currentSwingRange);
      vfx?.spawnShockwave(
        {
          x: player.pos.x + Math.cos(aimAngle) * 48,
          y: player.pos.y + Math.sin(aimAngle) * 48,
        },
        145,
        VFX_PALETTE.emberVermilion,
        0.32,
        5,
      );
      vfx?.spawnFloatingText(
        { x: player.pos.x, y: player.pos.y - 32 },
        'CRUCIBLE CLEAVE!',
        VFX_PALETTE.emberVermilion,
        1.2,
      );
      audio?.playSfx('heavy_slash', 0.95, 0.04);
    } else if (input.attackPressed && canStartAttack) {
      const nextStep: 1 | 2 | 3 =
        this.comboChainTimer > 0 && player.attackComboStep === 1
          ? 2
          : this.comboChainTimer > 0 && player.attackComboStep === 2
            ? 3
            : 1;

      const spec = COMBO_SPECS[nextStep];
      const atkSpeedMult = getRelicAttackSpeedMult(player, relicRuntime, authStats);
      const aimAngle = Math.atan2(player.facing.y, player.facing.x);
      const baseBlade = BASE_BLADE_DAMAGE + bladeUpgrade.primary;
      const finisherBonus = nextStep === 3 ? 1 + bladeUpgrade.secondary : 1;

      const riposteConsumed = (player.riposteTimer ?? 0) > 0;
      if (riposteConsumed) {
        player.riposteTimer = 0;
        res.riposteTriggered = true;
      }

      player.attackComboStep = nextStep;
      player.attackArcAngle = aimAngle;
      this.attackActiveRemaining = spec.activeDuration / atkSpeedMult;
      this.attackRecoveryRemaining = spec.recoveryDuration / atkSpeedMult;
      player.attackTimer = this.attackActiveRemaining + this.attackRecoveryRemaining;
      player.attackCooldown = player.attackTimer;
      this.comboChainTimer = COMBO_CHAIN_WINDOW + player.attackTimer;
      this.swingHitIds.clear();

      this.currentSwingIsHeavyCleave = false;
      this.currentSwingIsRiposte = riposteConsumed;
      this.heavyCleaveNotified = true;
      this.currentSwingDamage = baseBlade * spec.damageMult * finisherBonus;
      this.currentSwingKnockback = spec.knockback * (riposteConsumed ? 1.25 : 1.0);
      this.currentSwingRange = spec.range + (riposteConsumed ? 24 : 0);
      this.currentSwingArc = spec.arcSpan;

      // Forward combat lunge (extended 1.45x on Parry Counter-Riposte)
      const lungeSpeed = spec.lungeSpeed * (riposteConsumed ? 1.45 : 1.0);
      player.vel.x = Math.cos(aimAngle) * lungeSpeed;
      player.vel.y = Math.sin(aimAngle) * lungeSpeed;

      res.attacked = true;
      res.comboStepTriggered = nextStep;

      vfx?.onPlayerSlash(player.pos.x, player.pos.y, aimAngle, nextStep, this.currentSwingRange);
      audio?.playSfx(spec.sfx, nextStep === 3 ? 0.95 : 0.8, 0.06);

      if (riposteConsumed) {
        vfx?.spawnShockwave(player.pos, 115, VFX_PALETTE.solarGold, 0.28, 4);
        vfx?.spawnFloatingText(
          { x: player.pos.x, y: player.pos.y - 34 },
          'RIPOSTE!',
          VFX_PALETTE.solarGold,
          1.25,
        );
      }

      // Hit 3 wide solar slam shockwave + Overdrive Pinion crescent projectile!
      if (nextStep === 3) {
        const slamPos: Vec2 = {
          x: player.pos.x + Math.cos(aimAngle) * 44,
          y: player.pos.y + Math.sin(aimAngle) * 44,
        };
        vfx?.spawnShockwave(slamPos, 95, VFX_PALETTE.solarGold, 0.28, 4);
        onPlayerComboFinisher(player, aimAngle, baseBlade, projectiles, vfx, audio);
      }
    }

    // 8. Active Swing Hit Detection
    if (this.attackActiveRemaining > 0) {
      this.resolveMeleeHits(ctx, res, authStats);
    }

    // Invoke Heavy Cleave callback once per cleave after initial hit pass
    if (this.currentSwingIsHeavyCleave && !this.heavyCleaveNotified) {
      this.heavyCleaveNotified = true;
      ctx.onHeavyCleave?.({
        pos: { x: player.pos.x, y: player.pos.y },
        angle: player.attackArcAngle,
        range: this.currentSwingRange,
        damage: Math.round(this.currentSwingDamage),
        stasisShattered: this.heavyCleaveStasisShattered,
        shieldsShattered: this.heavyCleaveShieldsShattered,
      });
    }

    // 9. Movement & Physics Integration
    this.integratePlayerMovement(
      dt,
      input,
      player,
      echoCoreUpgrade.primary,
      obstacles,
      worldBounds,
      vfx,
      authStats,
      ctx.chronoSystem,
      stasisFields,
    );

    // 10. Update Active Stasis Fields & Detonate Expired Fields (1.35x Kinetic Shatter!)
    // When ChronoSystem is supplied, it is the single authoritative owner of Stasis bubbles,
    // stasisFactor, kinetic storage, and shatter detonation.
    if (!ctx.chronoSystem) {
      this.updateStasisFields(dt, ctx, res);
    }

    // 11. Update Active Echo Clones (Melee Pulses + Paradox Detonator Expiry Blast!)
    this.updateEchoClones(dt, ctx, res, baseBladeForEcho(player, bladeUpgrade.primary));

    player.comboRank = getComboRank(player.comboCount);
    return res;
  }

  private tickTimers(
    dt: number,
    player: PlayerState,
    relicStats: ReturnType<typeof computeRelicStats>,
    astrolabeRegenBonus: number,
    echoCoreCdReduction: number,
    authStats?: EffectivePlayerStats,
  ): void {
    // Invulnerability, hit flash, parry window, riposte & chrono dodge cooldowns
    if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
    if (player.hitFlashTimer > 0) player.hitFlashTimer = Math.max(0, player.hitFlashTimer - dt);
    if (player.parryWindowTimer > 0) {
      player.parryWindowTimer = Math.max(0, player.parryWindowTimer - dt);
    }
    if (player.parryCooldown > 0) player.parryCooldown = Math.max(0, player.parryCooldown - dt);
    if (player.stasisCooldown > 0) player.stasisCooldown = Math.max(0, player.stasisCooldown - dt);
    if (player.echoCooldown > 0) player.echoCooldown = Math.max(0, player.echoCooldown - dt);
    if (player.rewindCooldown > 0) player.rewindCooldown = Math.max(0, player.rewindCooldown - dt);
    if ((player.riposteTimer ?? 0) > 0) {
      player.riposteTimer = Math.max(0, (player.riposteTimer ?? 0) - dt);
    }
    if ((player.chronoDodgeTimer ?? 0) > 0) {
      player.chronoDodgeTimer = Math.max(0, (player.chronoDodgeTimer ?? 0) - dt);
    }

    // Overdrive timer
    if (player.overdriveActive) {
      player.overdriveTimer = Math.max(0, player.overdriveTimer - dt);
      if (player.overdriveTimer <= 0) {
        player.overdriveActive = false;
      }
    }

    // Combo decay timer
    if (player.comboTimer > 0) {
      player.comboTimer = Math.max(0, player.comboTimer - dt);
      if (player.comboTimer <= 0) {
        player.comboCount = 0;
        player.comboRank = 'D';
      }
    }

    // Attack swing & recovery timers
    if (this.attackActiveRemaining > 0) {
      this.attackActiveRemaining = Math.max(0, this.attackActiveRemaining - dt);
    } else if (this.attackRecoveryRemaining > 0) {
      this.attackRecoveryRemaining = Math.max(0, this.attackRecoveryRemaining - dt);
    }
    player.attackTimer = this.attackActiveRemaining + this.attackRecoveryRemaining;
    if (player.attackCooldown > 0) {
      player.attackCooldown = Math.max(0, player.attackCooldown - dt);
    }
    if (this.comboChainTimer > 0) {
      this.comboChainTimer = Math.max(0, this.comboChainTimer - dt);
      if (this.comboChainTimer <= 0) {
        player.attackComboStep = 0;
      }
    }

    // Dash charge recharge
    if (player.dashCharges < player.maxDashCharges) {
      player.dashCooldown -= dt;
      if (player.dashCooldown <= 0) {
        player.dashCharges += 1;
        const dashCdSec = authStats
          ? authStats.dashCooldownSec
          : BASE_DASH_COOLDOWN * Math.max(0.45, (1 - echoCoreCdReduction) * relicStats.dashCooldownMult);
        player.dashCooldown = player.dashCharges < player.maxDashCharges ? dashCdSec : 0;
      }
    } else {
      player.dashCooldown = 0;
    }

    // Passive Chrono Energy regeneration (scales with authoritative stats + Combo Rank bonus)
    const rankInfo = getComboRankInfo(player.comboCount);
    const baseRegen = authStats
      ? authStats.chronoRegenPerSec
      : BASE_CHRONO_REGEN_PER_SEC * (1 + astrolabeRegenBonus) * relicStats.chronoRegenMult;
    const regenRate = baseRegen * (1 + rankInfo.chronoRegenBonus);
    player.chrono = Math.min(player.maxChrono, player.chrono + regenRate * dt);
  }

  private integratePlayerMovement(
    dt: number,
    input: PlayerCombatInput,
    player: PlayerState,
    moveSpeedPctBonus: number,
    obstacles: readonly ObstacleRect[],
    worldBounds: Rect | undefined,
    vfx: VFXManager | undefined,
    authStats: EffectivePlayerStats | undefined,
    chronoSystem: ChronoSystem | undefined,
    stasisFields: readonly StasisField[],
  ): void {
    if (player.dashTimer > 0) {
      player.dashTimer = Math.max(0, player.dashTimer - dt);
      player.vel.x = player.dashDir.x * DASH_SPEED;
      player.vel.y = player.dashDir.y * DASH_SPEED;

      this.dashTrailAccum += dt;
      if (this.dashTrailAccum >= 0.035) {
        this.dashTrailAccum = 0;
        const angle = Math.atan2(player.dashDir.y, player.dashDir.x);
        vfx?.onDash(player.pos.x, player.pos.y, angle, VFX_PALETTE.solarGold);
      }
    } else if (this.attackActiveRemaining > 0) {
      // Smoothly damp forward lunge during active swing
      const damp = Math.exp(-8.5 * dt);
      player.vel.x *= damp;
      player.vel.y *= damp;
    } else {
      let bossSlowFactor = 1.0;
      if (player.invulnTimer <= 0) {
        if (chronoSystem) {
          bossSlowFactor = Math.min(
            bossSlowFactor,
            chronoSystem.getBossStasisSlowFactor(player.pos, player.radius),
          );
        }
        for (let i = 0; i < stasisFields.length; i++) {
          const field = stasisFields[i];
          if (field.owner !== 'boss' || field.lifetime <= 0) continue;
          const dist = Math.hypot(player.pos.x - field.pos.x, player.pos.y - field.pos.y);
          if (dist <= field.radius + player.radius) {
            bossSlowFactor = Math.min(bossSlowFactor, field.slowFactor);
          }
        }
      }

      const baseSpeed = authStats
        ? authStats.moveSpeed
        : BASE_MOVE_SPEED * (1 + moveSpeedPctBonus / 100);
      const moveSpeed =
        baseSpeed *
        bossSlowFactor *
        (this.attackRecoveryRemaining > 0 ? 0.52 : 1.0);
      const mag = Math.hypot(input.moveDir.x, input.moveDir.y);
      if (mag > 0.05) {
        const clampedMag = Math.min(1, mag);
        const targetVx = (input.moveDir.x / mag) * moveSpeed * clampedMag;
        const targetVy = (input.moveDir.y / mag) * moveSpeed * clampedMag;
        const accel = Math.min(1, 18 * dt);
        player.vel.x += (targetVx - player.vel.x) * accel;
        player.vel.y += (targetVy - player.vel.y) * accel;
      } else {
        const friction = Math.exp(-16 * dt);
        player.vel.x *= friction;
        player.vel.y *= friction;
      }
    }

    player.pos.x += player.vel.x * dt;
    player.pos.y += player.vel.y * dt;

    resolveEntityObstacles(player.pos, player.radius, obstacles, worldBounds);
  }

  private resolveMeleeHits(
    ctx: PlayerCombatContext,
    res: PlayerCombatStepResult,
    authStats?: EffectivePlayerStats,
  ): void {
    const { player, enemies, boss, relicRuntime, chronoSystem, vfx, audio } = ctx;
    const shardMult = getShardGainMultiplier(player);
    const isHeavy = this.currentSwingIsHeavyCleave;
    const isRiposte = this.currentSwingIsRiposte;

    // 1. Check Enemies
    for (const enemy of enemies) {
      if (enemy.state === 'dead' || enemy.hp <= 0) continue;
      if (this.swingHitIds.has(enemy.id)) continue;

      if (
        arcIntersectsCircle(
          player.pos,
          player.attackArcAngle,
          this.currentSwingArc,
          this.currentSwingRange,
          enemy.pos,
          enemy.radius,
        )
      ) {
        this.swingHitIds.add(enemy.id);
        res.enemiesHit += 1;

        let blocked = isBlockedByFrontShield(enemy, player.pos);
        // Crucible Cleave shatters Shielded Sentinel shields straight through the front!
        if (isHeavy && enemy.kind === 'shielded_sentinel' && enemy.shield > 0) {
          blocked = false;
          enemy.shield = 0;
          enemy.staggerTimer = Math.max(enemy.staggerTimer, 1.5);
          enemy.state = 'staggered';
          this.heavyCleaveShieldsShattered += 1;
          vfx?.spawnFloatingText(
            { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 16 },
            'SHIELD SHATTERED!',
            VFX_PALETTE.solarGold,
            1.15,
          );
          audio?.playSfx('parry_perfect', 0.85, 0.08);
        }

        const rawDmg = blocked ? Math.max(1, this.currentSwingDamage * 0.3) : this.currentSwingDamage;

        // Flanking a Shielded Sentinel from behind deals guaranteed crit!
        const isSentinelFlank =
          enemy.kind === 'shielded_sentinel' && !blocked && enemy.shield > 0;

        const hitRes = onPlayerAttackHit({
          player,
          runtime: relicRuntime,
          baseDamage: rawDmg,
          comboStep: player.attackComboStep,
          targetId: enemy.id,
          targetIsBoss: false,
          targetEnemy: enemy,
          forceCrit: isRiposte || isSentinelFlank,
          effectiveStats: authStats,
          critDamageMultOverride: isRiposte ? 2.0 : undefined,
        });

        const hitAngle = Math.atan2(enemy.pos.y - player.pos.y, enemy.pos.x - player.pos.x);

        // Combo + Chrono gain
        player.comboCount += 1;
        player.comboTimer = 3.5;
        if (player.comboCount > player.maxCombo) player.maxCombo = player.comboCount;
        player.chrono = Math.min(player.maxChrono, player.chrono + 6);

        if (blocked) {
          vfx?.spawnFloatingText(
            { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 14 },
            'BLOCKED',
            VFX_PALETTE.burnishedBrass,
            0.85,
          );
          audio?.playSfx('parry_clang', 0.6, 0.12);
        }

        const isFrozen =
          enemy.stasisFactor < 0.25 || Boolean(chronoSystem?.isTargetFrozen(enemy.id));

        if (isFrozen) {
          // Stasis Kinetic Stacking: accumulate damage instead of direct HP loss!
          recordTargetStasisDamage(
            enemy.id,
            hitRes.damage,
            enemy.pos,
            enemy.radius,
            relicRuntime,
            chronoSystem,
          );
          enemy.hitFlashTimer = 0.1;
          vfx?.spawnBurst({
            pos: enemy.pos,
            kind: 'stasis_shard',
            count: 7,
            color: VFX_PALETTE.stasisAmber,
            speedMin: 45,
            speedMax: 135,
            lifeMin: 0.18,
            lifeMax: 0.38,
          });
          vfx?.spawnFloatingText(
            { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 8 },
            `+${hitRes.damage}`,
            VFX_PALETTE.stasisAmber,
            hitRes.isCrit ? 1.15 : 0.95,
          );
          audio?.playSfx('stasis_tick', 0.78, 0.06);

          // Heavy Charge Cleave manually shatters frozen Stasis targets immediately!
          if (isHeavy) {
            if (chronoSystem) {
              const shatterEvents = chronoSystem.shatterTargetStasis(
                enemy.id,
                enemies,
                boss,
                player,
                player.equippedRelics,
                enemy.pos,
                enemy.radius,
              );
              if (shatterEvents.length > 0) {
                res.stasisShatters += 1;
                this.heavyCleaveStasisShattered += 1;
                vfx?.onStasisShatter(enemy.pos.x, enemy.pos.y, STASIS_SHATTER_AOE, hitRes.damage);
                audio?.playSfx('stasis_shatter', 0.95, 0.05);
                if (enemy.hp <= 0 && !res.enemiesKilled.includes(enemy)) {
                  res.enemiesKilled.push(enemy);
                }
                if (boss && boss.hp <= 0) res.bossDefeated = true;
              }
            } else {
              const det = detonateStasisTarget(
                enemy.id,
                enemy.pos,
                player,
                enemies,
                boss,
                relicRuntime,
                vfx,
                audio,
              );
              if (det.detonatedDamage > 0) {
                res.stasisShatters += 1;
                this.heavyCleaveStasisShattered += 1;
                res.enemiesKilled.push(...det.killedEnemies);
                if (det.bossDefeated) res.bossDefeated = true;
              }
            }
          }
        } else {
          enemy.hp = Math.max(0, enemy.hp - hitRes.damage);
          enemy.hitFlashTimer = 0.14;

          // Knockback & poise break
          const kbScale = enemy.kind === 'shielded_sentinel' ? 0.35 : enemy.kind === 'eclipse_turret' ? 0 : 1;
          enemy.vel.x += Math.cos(hitAngle) * this.currentSwingKnockback * kbScale;
          enemy.vel.y += Math.sin(hitAngle) * this.currentSwingKnockback * kbScale;

          if (
            isHeavy ||
            player.attackComboStep === 3 ||
            enemy.kind === 'gear_hound' ||
            enemy.kind === 'chronomancer_acolyte'
          ) {
            if (!blocked) {
              enemy.staggerTimer = Math.max(
                enemy.staggerTimer,
                isHeavy ? 0.85 : player.attackComboStep === 3 ? 0.45 : 0.25,
              );
              enemy.state = 'staggered';
            }
          }

          vfx?.onHitEnemy(enemy.pos.x, enemy.pos.y, hitAngle, hitRes.damage, hitRes.isCrit);
          audio?.playSfx(hitRes.isCrit ? 'hit_crit' : 'hit_enemy', 0.82, 0.08);

          if (enemy.hp <= 0) {
            enemy.state = 'dead';
            const spec = BESTIARY_BY_ID[enemy.kind];
            const shards = Math.max(1, Math.round(enemy.dropShards * shardMult));
            const score = spec ? spec.scoreValue : 150;
            player.emberShards += shards;
            player.score += score;
            res.shardsEarned += shards;
            res.scoreEarned += score;
            res.enemiesKilled.push(enemy);

            vfx?.onEnemyDeath(enemy.pos.x, enemy.pos.y, spec?.colorAccent ?? VFX_PALETTE.emberVermilion, false);
            vfx?.onPickupShards(enemy.pos.x, enemy.pos.y - 10, shards);
            audio?.playSfx('enemy_death', 0.85, 0.08);

            if (enemy.stasisFactor < 0.5) {
              onStasisShatterOrKill(player, vfx, audio);
            }
          }
        }
      }
    }

    // 2. Check Boss
    if (boss && boss.state !== 'defeated' && boss.hp > 0 && !this.swingHitIds.has(boss.id)) {
      if (
        arcIntersectsCircle(
          player.pos,
          player.attackArcAngle,
          this.currentSwingArc,
          this.currentSwingRange,
          boss.pos,
          boss.radius,
        )
      ) {
        this.swingHitIds.add(boss.id);

        // P1 #9: Boss is immune during dramatic phase_shift transition
        if (boss.state === 'phase_shift') {
          vfx?.spawnBurst({
            pos: boss.pos,
            kind: 'spark',
            count: 8,
            color: VFX_PALETTE.burnishedBrass,
            speedMin: 60,
            speedMax: 160,
            lifeMin: 0.16,
            lifeMax: 0.3,
          });
          vfx?.spawnFloatingText(
            { x: boss.pos.x, y: boss.pos.y - boss.radius - 14 },
            'IMMUNE',
            VFX_PALETTE.burnishedBrass,
            0.95,
          );
          audio?.playSfx('parry_clang', 0.55, 0.12);
          return;
        }

        // Archon Vex Crimson Counter-Stance interception!
        if (
          boss.bossId === 'vex' &&
          (boss.counterStanceTimer ?? 0) > 0 &&
          !boss.counterStanceTriggered
        ) {
          boss.counterStanceTriggered = true;
          vfx?.spawnShockwave(boss.pos, 115, VFX_PALETTE.moltenCrimson, 0.28, 4);
          vfx?.spawnFloatingText(
            { x: boss.pos.x, y: boss.pos.y - boss.radius - 16 },
            'COUNTERED!',
            VFX_PALETTE.moltenCrimson,
            1.25,
          );
          audio?.playSfx('parry_clang', 0.95, 0.04);
          return;
        }

        res.bossHit = true;

        let rawDmg = this.currentSwingDamage;
        if (boss.weakPointExposed) {
          rawDmg *= 1.35;
        }
        if (boss.shield > 0) {
          // Shield absorbs 40% while intact, taking shield damage
          const shieldHit = Math.round(rawDmg * 0.6);
          boss.shield = Math.max(0, boss.shield - shieldHit);
          rawDmg *= 0.65;
        }

        const hitRes = onPlayerAttackHit({
          player,
          runtime: relicRuntime,
          baseDamage: rawDmg,
          comboStep: player.attackComboStep,
          targetId: boss.id,
          targetIsBoss: true,
          targetBoss: boss,
          forceCrit: isRiposte || boss.weakPointExposed,
          effectiveStats: authStats,
          critDamageMultOverride: isRiposte ? 2.0 : undefined,
        });

        const hitAngle = Math.atan2(boss.pos.y - player.pos.y, boss.pos.x - player.pos.x);

        player.comboCount += 1;
        player.comboTimer = 3.5;
        if (player.comboCount > player.maxCombo) player.maxCombo = player.comboCount;
        player.chrono = Math.min(player.maxChrono, player.chrono + 7);

        const bossFrozen =
          boss.stasisFactor < 0.25 || Boolean(chronoSystem?.isTargetFrozen(boss.id));

        if (bossFrozen) {
          recordTargetStasisDamage(
            boss.id,
            hitRes.damage,
            boss.pos,
            boss.radius,
            relicRuntime,
            chronoSystem,
          );
          boss.hitFlashTimer = 0.08;
          vfx?.spawnFloatingText(
            { x: boss.pos.x, y: boss.pos.y - boss.radius - 12 },
            `+${hitRes.damage}`,
            VFX_PALETTE.stasisAmber,
            1.05,
          );
          audio?.playSfx('stasis_tick', 0.78, 0.06);

          if (isHeavy) {
            if (chronoSystem) {
              const shatterEvents = chronoSystem.shatterTargetStasis(
                boss.id,
                enemies,
                boss,
                player,
                player.equippedRelics,
                boss.pos,
                boss.radius,
              );
              if (shatterEvents.length > 0) {
                res.stasisShatters += 1;
                this.heavyCleaveStasisShattered += 1;
                vfx?.onStasisShatter(boss.pos.x, boss.pos.y, STASIS_SHATTER_AOE, hitRes.damage);
                audio?.playSfx('stasis_shatter', 0.95, 0.05);
                if (boss.hp <= 0) {
                  boss.state = 'defeated';
                  res.bossDefeated = true;
                }
              }
            } else {
              const det = detonateStasisTarget(
                boss.id,
                boss.pos,
                player,
                enemies,
                boss,
                relicRuntime,
                vfx,
                audio,
              );
              if (det.detonatedDamage > 0) {
                res.stasisShatters += 1;
                this.heavyCleaveStasisShattered += 1;
                if (det.bossDefeated) res.bossDefeated = true;
              }
            }
          }
        } else {
          boss.hp = Math.max(0, boss.hp - hitRes.damage);
          boss.hitFlashTimer = 0.12;
          vfx?.onHitEnemy(boss.pos.x, boss.pos.y, hitAngle, hitRes.damage, hitRes.isCrit);
          audio?.playSfx(hitRes.isCrit ? 'hit_crit' : 'hit_enemy', 0.85, 0.06);

          if (boss.hp <= 0) {
            boss.state = 'defeated';
            res.bossDefeated = true;
          }
        }
      }
    }
  }

  private updateStasisFields(
    dt: number,
    ctx: PlayerCombatContext,
    res: PlayerCombatStepResult,
  ): void {
    const { player, enemies, boss, stasisFields, relicRuntime, vfx, audio } = ctx;

    // 1. Track which entities were frozen before this tick
    const previouslyFrozenIds = new Set<string>();
    for (const enemy of enemies) {
      if (enemy.stasisFactor < 0.25) previouslyFrozenIds.add(enemy.id);
    }
    if (boss && boss.stasisFactor < 0.25) previouslyFrozenIds.add(boss.id);

    // 2. Tick Stasis field lifetimes & prune expired fields
    for (let i = stasisFields.length - 1; i >= 0; i -= 1) {
      const field = stasisFields[i];
      if (!field) continue;
      field.lifetime -= dt;
      if (field.lifetime <= 0) {
        stasisFields.splice(i, 1);
      }
    }

    // 3. Recompute stasisFactor for enemies & boss from remaining active fields
    for (const enemy of enemies) {
      if (enemy.state === 'dead' || enemy.hp <= 0) continue;
      let factor = 1.0;
      for (const field of stasisFields) {
        if (field.owner !== 'player') continue;
        const dist = Math.hypot(enemy.pos.x - field.pos.x, enemy.pos.y - field.pos.y);
        if (dist <= field.radius + enemy.radius) {
          factor = Math.min(factor, Math.min(0.05, field.slowFactor));
        }
      }
      enemy.stasisFactor = factor;

      // If enemy just exited Stasis, detonate any stored kinetic damage!
      if (previouslyFrozenIds.has(enemy.id) && factor >= 0.25) {
        const det = detonateStasisTarget(
          enemy.id,
          enemy.pos,
          player,
          enemies,
          boss,
          relicRuntime,
          vfx,
          audio,
        );
        if (det.detonatedDamage > 0) {
          res.stasisShatters += 1;
          res.enemiesKilled.push(...det.killedEnemies);
          if (det.bossDefeated) res.bossDefeated = true;
        }
      }
    }

    if (boss && boss.state !== 'defeated' && boss.hp > 0) {
      let factor = 1.0;
      for (const field of stasisFields) {
        if (field.owner !== 'player') continue;
        const dist = Math.hypot(boss.pos.x - field.pos.x, boss.pos.y - field.pos.y);
        if (dist <= field.radius + boss.radius) {
          // Bosses resist full 0.05 lock slightly less, freezing to 0.16 so Stasis still stores kinetic damage
          factor = Math.min(factor, 0.16);
        }
      }
      boss.stasisFactor = factor;

      if (previouslyFrozenIds.has(boss.id) && factor >= 0.25) {
        const det = detonateStasisTarget(
          boss.id,
          boss.pos,
          player,
          enemies,
          boss,
          relicRuntime,
          vfx,
          audio,
        );
        if (det.detonatedDamage > 0) {
          res.stasisShatters += 1;
          res.enemiesKilled.push(...det.killedEnemies);
          if (det.bossDefeated) res.bossDefeated = true;
        }
      }
    }
  }

  private updateEchoClones(
    dt: number,
    ctx: PlayerCombatContext,
    res: PlayerCombatStepResult,
    baseBladeDamage: number,
  ): void {
    const { player, enemies, boss, echoClones, relicRuntime, vfx, audio } = ctx;
    const stats = computeRelicStats(player.equippedRelics);
    const echoDmg = Math.max(6, Math.round(baseBladeDamage * stats.echoDamageRatio * stats.bladeDamageMult));
    const shardMult = getShardGainMultiplier(player);

    for (let i = echoClones.length - 1; i >= 0; i -= 1) {
      const clone = echoClones[i];
      if (!clone) continue;

      if (!clone.active || clone.lifetime <= 0) {
        const det = onEchoExpired(
          player,
          relicRuntime,
          clone.pos,
          enemies,
          boss,
          vfx,
          audio,
          ctx.chronoSystem,
        );
        for (const killed of det.killedEnemies) {
          const spec = BESTIARY_BY_ID[killed.kind];
          const shards = Math.max(1, Math.round(killed.dropShards * shardMult));
          player.emberShards += shards;
          player.score += spec ? spec.scoreValue : 150;
          res.shardsEarned += shards;
          res.scoreEarned += spec ? spec.scoreValue : 150;
          res.enemiesKilled.push(killed);
          vfx?.onEnemyDeath(killed.pos.x, killed.pos.y, spec?.colorAccent ?? VFX_PALETTE.verdigrisTeal, false);
          audio?.playSfx('enemy_death', 0.8, 0.08);
        }
        if (boss && boss.hp <= 0) res.bossDefeated = true;
        echoClones.splice(i, 1);
        continue;
      }

      // Tick clone lifetime if not driven externally (when recording is empty)
      if (clone.recording.length === 0) {
        clone.lifetime -= dt;
      }

      // Periodic Echo slash pulse attacking nearby foes (breaks Sentinel shields from behind!)
      clone.attackPulseTimer -= dt;
      if (clone.attackPulseTimer <= 0) {
        clone.attackPulseTimer = 0.58;
        const pulseRange = 88;
        let struckSomething = false;

        for (const enemy of enemies) {
          if (enemy.state === 'dead' || enemy.hp <= 0) continue;
          const dist = Math.hypot(enemy.pos.x - clone.pos.x, enemy.pos.y - clone.pos.y);
          if (dist <= pulseRange + enemy.radius) {
            struckSomething = true;
            // Echo attacks from behind break Shielded Sentinel guard!
            const blocked = isBlockedByFrontShield(enemy, clone.pos);
            if (!blocked && enemy.kind === 'shielded_sentinel' && enemy.shield > 0) {
              enemy.shield = 0;
              enemy.staggerTimer = Math.max(enemy.staggerTimer, 1.2);
              enemy.state = 'staggered';
              vfx?.spawnFloatingText(
                { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 14 },
                'ECHO FLANK!',
                VFX_PALETTE.oxidizedSeafoam,
                1.05,
              );
            }

            const dmg = blocked ? Math.max(1, Math.round(echoDmg * 0.35)) : echoDmg;
            if (enemy.stasisFactor < 0.25 || ctx.chronoSystem?.isTargetFrozen(enemy.id)) {
              recordTargetStasisDamage(
                enemy.id,
                dmg,
                enemy.pos,
                enemy.radius,
                relicRuntime,
                ctx.chronoSystem,
              );
            } else {
              enemy.hp = Math.max(0, enemy.hp - dmg);
              enemy.hitFlashTimer = 0.12;
              vfx?.spawnFloatingText(
                { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 6 },
                `${dmg}`,
                VFX_PALETTE.oxidizedSeafoam,
                0.95,
              );
              if (enemy.hp <= 0) {
                enemy.state = 'dead';
                const spec = BESTIARY_BY_ID[enemy.kind];
                const shards = Math.max(1, Math.round(enemy.dropShards * shardMult));
                player.emberShards += shards;
                player.score += spec ? spec.scoreValue : 150;
                res.shardsEarned += shards;
                res.scoreEarned += spec ? spec.scoreValue : 150;
                res.enemiesKilled.push(enemy);
                vfx?.onEnemyDeath(enemy.pos.x, enemy.pos.y, spec?.colorAccent ?? VFX_PALETTE.verdigrisTeal, false);
                audio?.playSfx('enemy_death', 0.75, 0.08);
              }
            }
          }
        }

        if (boss && boss.state !== 'defeated' && boss.state !== 'phase_shift' && boss.hp > 0) {
          const dist = Math.hypot(boss.pos.x - clone.pos.x, boss.pos.y - clone.pos.y);
          if (dist <= pulseRange + boss.radius) {
            struckSomething = true;
            if (boss.stasisFactor < 0.25 || ctx.chronoSystem?.isTargetFrozen(boss.id)) {
              recordTargetStasisDamage(
                boss.id,
                echoDmg,
                boss.pos,
                boss.radius,
                relicRuntime,
                ctx.chronoSystem,
              );
            } else {
              boss.hp = Math.max(0, boss.hp - echoDmg);
              boss.hitFlashTimer = 0.1;
              vfx?.spawnFloatingText(
                { x: boss.pos.x, y: boss.pos.y - boss.radius - 10 },
                `${echoDmg}`,
                VFX_PALETTE.oxidizedSeafoam,
                1.0,
              );
              if (boss.hp <= 0) {
                boss.state = 'defeated';
                res.bossDefeated = true;
              }
            }
          }
        }

        if (struckSomething) {
          const slashAngle = Math.atan2(clone.facing.y, clone.facing.x);
          vfx?.spawnSlashTrail({
            pos: clone.pos,
            angle: slashAngle,
            arcSpan: Math.PI * 0.9,
            radius: pulseRange,
            color: VFX_PALETTE.verdigrisTeal,
            glowColor: VFX_PALETTE.oxidizedSeafoam,
            duration: 0.2,
          });
          audio?.playSfx('echo_strike', 0.65, 0.08);
        }
      }
    }
  }
}

function baseBladeForEcho(player: PlayerState, bladeBonus: number): number {
  const mult = player.overdriveActive ? 1.25 : 1.0;
  return (BASE_BLADE_DAMAGE + bladeBonus) * mult;
}
