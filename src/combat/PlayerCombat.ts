/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * PlayerCombat — Hades-grade 3-hit melee combo with dash-cancel, Chrono Dash with
 * multi-charge i-frames, Timed Escapement Parry (0.24s window), Chrono Stasis kinetic
 * damage stacking + 1.35x shatter detonation, and Echo Rewind combat hooks.
 */

import type { IAudioEngine } from '../audio';
import { BESTIARY_BY_ID, getUpgradeCumulativeBonus } from '../data';
import type {
  BossState,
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
  resolveEntityObstacles,
  syncPlayerRelicCaps,
  type ObstacleRect,
  type RelicRuntimeState,
} from './RelicHooks';

// ============================================================================
// TYPES & CONSTANTS
// ============================================================================

export interface PlayerCombatInput {
  moveDir: Vec2;
  aimDir: Vec2;
  attackPressed: boolean;
  dashPressed: boolean;
  parryPressed: boolean;
  stasisPressed: boolean;
  rewindPressed: boolean;
  overdrivePressed?: boolean;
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
  vfx?: VFXManager;
  audio?: IAudioEngine;
  /** Optional hook so ChronoSystem can spawn its own StasisField when Q is pressed. */
  onRequestStasis?: (pos: Vec2, radius: number, duration: number) => StasisField | null;
  /** Optional hook so ChronoSystem can perform its full Ring-Buffer Echo Rewind when E is pressed. */
  onRequestEchoRewind?: () => EchoClone | null;
}

export interface PlayerCombatStepResult {
  attacked: boolean;
  comboStepTriggered: 0 | 1 | 2 | 3;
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

const BASE_MOVE_SPEED = 248;
const BASE_BLADE_DAMAGE = 22;
const DASH_SPEED = 735;
const DASH_DURATION = 0.16;
const DASH_IFRAMES = 0.22;
const BASE_DASH_COOLDOWN = 0.85;
const PARRY_COOLDOWN = 0.7;
const STASIS_COST = 25;
const STASIS_COOLDOWN = 5.5;
const BASE_STASIS_RADIUS = 138;
const BASE_STASIS_DURATION = 3.2;
const STASIS_SHATTER_MULT = 1.35;
const STASIS_SHATTER_AOE = 128;
const ECHO_COST = 30;
const ECHO_COOLDOWN = 6.5;
const BASE_ECHO_DURATION = 3.2;
const OVERDRIVE_COST = 60;
const OVERDRIVE_DURATION = 5.5;
const BASE_CHRONO_REGEN_PER_SEC = 7.5;
const COMBO_CHAIN_WINDOW = 0.65;

let fieldSeq = 1;
let echoSeq = 1;

// ============================================================================
// PLAYER FACTORY
// ============================================================================

export function createPlayerState(
  spawnPos: Vec2,
  upgrades?: Partial<UpgradeLevels>,
  equippedRelics: readonly string[] = [],
): PlayerState {
  const upg: UpgradeLevels = {
    blade: upgrades?.blade ?? 0,
    astrolabe: upgrades?.astrolabe ?? 0,
    plating: upgrades?.plating ?? 0,
    echoCore: upgrades?.echoCore ?? 0,
    stasisLens: upgrades?.stasisLens ?? 0,
  };

  const stats = computeRelicStats(equippedRelics);
  const platingHp = getUpgradeCumulativeBonus('plating', upg.plating).primary;
  const astrolabeChrono = getUpgradeCumulativeBonus('astrolabe', upg.astrolabe).primary;
  const maxHp = Math.round(120 + platingHp + stats.maxHpBonus);
  const maxChrono = Math.round(100 + astrolabeChrono + stats.maxChronoBonus);
  const maxDashCharges = 1 + stats.dashChargesBonus;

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
  const lightning = onPlayerPerfectParry(player, relicRuntime, enemies, boss, vfx, audio);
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
 * optional melee parry interception, and all defensive relics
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
    vfx?: VFXManager;
    audio?: IAudioEngine;
    knockback?: number;
  },
): PlayerDamageResult {
  if (!player.alive || rawDamage <= 0) {
    return {
      applied: false,
      parried: false,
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
    );
    if (parryRes.parried) {
      return {
        applied: false,
        parried: true,
        damageTaken: 0,
        aegisAbsorbed: 0,
        bleedDeferred: 0,
        zeroHourTriggered: false,
        died: false,
      };
    }
  }

  // Dash i-frames or hit invulnerability
  if (player.invulnTimer > 0 || player.dashTimer > 0) {
    return {
      applied: false,
      parried: false,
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

  if (boss && boss.state !== 'defeated' && boss.hp > 0) {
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

  public reset(): void {
    this.swingHitIds.clear();
    this.comboChainTimer = 0;
    this.attackActiveRemaining = 0;
    this.attackRecoveryRemaining = 0;
    this.dashTrailAccum = 0;
  }

  /**
   * Main 60fps player combat update: movement, 3-hit combo + dash-cancel,
   * Chrono Dash, Timed Parry, Chrono Stasis, Echo Rewind, Stasis shatter, and Echo attacks.
   */
  public update(
    dt: number,
    input: PlayerCombatInput,
    ctx: PlayerCombatContext,
  ): PlayerCombatStepResult {
    const { player, enemies, projectiles, stasisFields, echoClones, obstacles, worldBounds, relicRuntime, vfx, audio } = ctx;

    const res: PlayerCombatStepResult = {
      attacked: false,
      comboStepTriggered: 0,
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

    const relicStats = syncPlayerRelicCaps(player, relicRuntime);
    const bladeUpgrade = getUpgradeCumulativeBonus('blade', player.upgrades.blade);
    const astrolabeUpgrade = getUpgradeCumulativeBonus('astrolabe', player.upgrades.astrolabe);
    const echoCoreUpgrade = getUpgradeCumulativeBonus('echoCore', player.upgrades.echoCore);

    // 1. Tick cooldowns & passive Chrono Energy regeneration
    this.tickTimers(dt, player, relicStats, astrolabeUpgrade.secondary, echoCoreUpgrade.secondary);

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
      const windowSec = getEffectiveParryWindow(player);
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

      const hasMove = Math.hypot(input.moveDir.x, input.moveDir.y) > 0.1;
      const dashVec = hasMove
        ? normalizeVec(input.moveDir, player.facing)
        : normalizeVec(player.facing);

      player.dashDir = dashVec;
      player.facing = { x: dashVec.x, y: dashVec.y };
      player.dashTimer = DASH_DURATION;
      player.invulnTimer = Math.max(player.invulnTimer, DASH_IFRAMES);
      player.dashCharges -= 1;

      const cdMult = Math.max(0.45, (1 - echoCoreUpgrade.secondary) * relicStats.dashCooldownMult);
      if (player.dashCooldown <= 0) {
        player.dashCooldown = BASE_DASH_COOLDOWN * cdMult;
      }

      this.dashTrailAccum = 0;
      res.dashed = true;

      const dashAngle = Math.atan2(dashVec.y, dashVec.x);
      vfx?.onDash(player.pos.x, player.pos.y, dashAngle, VFX_PALETTE.emberVermilion);
      audio?.playSfx('dash_whoosh', 0.85, 0.07);
    }

    // 5. Chrono Stasis (Q)
    if (input.stasisPressed && player.stasisCooldown <= 0 && player.chrono >= STASIS_COST) {
      const stasisRadius = Math.round(BASE_STASIS_RADIUS * relicStats.stasisRadiusMult);
      const stasisDuration = BASE_STASIS_DURATION + relicStats.stasisDurationBonusSec;
      const castPos: Vec2 = {
        x: player.pos.x + player.facing.x * 115,
        y: player.pos.y + player.facing.y * 115,
      };

      let field: StasisField | null = null;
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
        player.chrono -= STASIS_COST;
        player.stasisCooldown = STASIS_COOLDOWN;
        res.stasisCast = true;

        // Count newly captured enemies
        let captured = 0;
        for (const enemy of enemies) {
          if (enemy.state === 'dead' || enemy.hp <= 0) continue;
          if (Math.hypot(enemy.pos.x - field.pos.x, enemy.pos.y - field.pos.y) <= field.radius + enemy.radius) {
            captured += 1;
          }
        }
        player.stasisCaptures += captured;

        vfx?.onStasisFreeze(field.pos.x, field.pos.y, field.radius);
        audio?.playSfx('stasis_cast', 0.9, 0.05);
      }
    }

    // 6. Echo Rewind (E)
    if (input.rewindPressed && player.echoCooldown <= 0 && player.chrono >= ECHO_COST) {
      let spawnedEcho: EchoClone | null = null;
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
        // Apply Spindle of Braided Seconds (+1.5s Echo duration) if not already applied
        if (relicStats.echoDurationBonusSec > 0 && ctx.onRequestEchoRewind) {
          spawnedEcho.lifetime += relicStats.echoDurationBonusSec;
          spawnedEcho.maxLifetime += relicStats.echoDurationBonusSec;
        }
        player.chrono -= ECHO_COST;
        const echoCdMult = Math.max(0.55, 1 - echoCoreUpgrade.secondary);
        player.echoCooldown = ECHO_COOLDOWN * echoCdMult;
        player.rewindCooldown = player.echoCooldown;
        player.invulnTimer = Math.max(player.invulnTimer, 0.45);
        player.echoesTriggered += 1;
        res.rewindCast = true;

        vfx?.onRewind(spawnedEcho.pos.x, spawnedEcho.pos.y, player.pos.x, player.pos.y);
        audio?.playSfx('echo_rewind', 0.9, 0.04);
      }
    }

    // 7. 3-Hit Melee Sword Combo Activation (LMB / J)
    const canStartAttack =
      player.dashTimer <= 0 &&
      this.attackActiveRemaining <= 0 &&
      this.attackRecoveryRemaining <= 0;

    if (input.attackPressed && canStartAttack) {
      const nextStep: 1 | 2 | 3 =
        this.comboChainTimer > 0 && player.attackComboStep === 1
          ? 2
          : this.comboChainTimer > 0 && player.attackComboStep === 2
            ? 3
            : 1;

      const spec = COMBO_SPECS[nextStep];
      const atkSpeedMult = getRelicAttackSpeedMult(player, relicRuntime);
      const aimAngle = Math.atan2(player.facing.y, player.facing.x);
      const baseBlade = BASE_BLADE_DAMAGE + bladeUpgrade.primary;
      const finisherBonus = nextStep === 3 ? 1 + bladeUpgrade.secondary : 1;

      player.attackComboStep = nextStep;
      player.attackArcAngle = aimAngle;
      this.attackActiveRemaining = spec.activeDuration / atkSpeedMult;
      this.attackRecoveryRemaining = spec.recoveryDuration / atkSpeedMult;
      player.attackTimer = this.attackActiveRemaining + this.attackRecoveryRemaining;
      player.attackCooldown = player.attackTimer;
      this.comboChainTimer = COMBO_CHAIN_WINDOW + player.attackTimer;
      this.swingHitIds.clear();

      this.currentSwingDamage = baseBlade * spec.damageMult * finisherBonus;
      this.currentSwingKnockback = spec.knockback;
      this.currentSwingRange = spec.range;
      this.currentSwingArc = spec.arcSpan;

      // Forward combat lunge
      player.vel.x = Math.cos(aimAngle) * spec.lungeSpeed;
      player.vel.y = Math.sin(aimAngle) * spec.lungeSpeed;

      res.attacked = true;
      res.comboStepTriggered = nextStep;

      vfx?.onPlayerSlash(player.pos.x, player.pos.y, aimAngle, nextStep, spec.range);
      audio?.playSfx(spec.sfx, nextStep === 3 ? 0.95 : 0.8, 0.06);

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
      this.resolveMeleeHits(ctx, res);
    }

    // 9. Movement & Physics Integration
    this.integratePlayerMovement(dt, input, player, echoCoreUpgrade.primary, obstacles, worldBounds, vfx);

    // 10. Update Active Stasis Fields & Detonate Expired Fields (1.35x Kinetic Shatter!)
    this.updateStasisFields(dt, ctx, res);

    // 11. Update Active Echo Clones (Melee Pulses + Paradox Detonator Expiry Blast!)
    this.updateEchoClones(dt, ctx, res, baseBladeForEcho(player, bladeUpgrade.primary));

    return res;
  }

  private tickTimers(
    dt: number,
    player: PlayerState,
    relicStats: ReturnType<typeof computeRelicStats>,
    astrolabeRegenBonus: number,
    echoCoreCdReduction: number,
  ): void {
    // Invulnerability, hit flash, parry window
    if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
    if (player.hitFlashTimer > 0) player.hitFlashTimer = Math.max(0, player.hitFlashTimer - dt);
    if (player.parryWindowTimer > 0) {
      player.parryWindowTimer = Math.max(0, player.parryWindowTimer - dt);
    }
    if (player.parryCooldown > 0) player.parryCooldown = Math.max(0, player.parryCooldown - dt);
    if (player.stasisCooldown > 0) player.stasisCooldown = Math.max(0, player.stasisCooldown - dt);
    if (player.echoCooldown > 0) player.echoCooldown = Math.max(0, player.echoCooldown - dt);
    if (player.rewindCooldown > 0) player.rewindCooldown = Math.max(0, player.rewindCooldown - dt);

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
        const cdMult = Math.max(0.45, (1 - echoCoreCdReduction) * relicStats.dashCooldownMult);
        player.dashCooldown =
          player.dashCharges < player.maxDashCharges ? BASE_DASH_COOLDOWN * cdMult : 0;
      }
    } else {
      player.dashCooldown = 0;
    }

    // Passive Chrono Energy regeneration
    const regenRate =
      BASE_CHRONO_REGEN_PER_SEC * (1 + astrolabeRegenBonus) * relicStats.chronoRegenMult;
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
      const moveSpeed =
        BASE_MOVE_SPEED *
        (1 + moveSpeedPctBonus / 100) *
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

  private resolveMeleeHits(ctx: PlayerCombatContext, res: PlayerCombatStepResult): void {
    const { player, enemies, boss, relicRuntime, vfx, audio } = ctx;
    const shardMult = getShardGainMultiplier(player);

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

        const blocked = isBlockedByFrontShield(enemy, player.pos);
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
          forceCrit: isSentinelFlank,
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

        if (enemy.stasisFactor < 0.25) {
          // Stasis Kinetic Stacking: accumulate damage instead of direct HP loss!
          const stored = relicRuntime.stasisStoredDamage.get(enemy.id) ?? 0;
          relicRuntime.stasisStoredDamage.set(enemy.id, stored + hitRes.damage);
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
        } else {
          enemy.hp = Math.max(0, enemy.hp - hitRes.damage);
          enemy.hitFlashTimer = 0.14;

          // Knockback & poise break
          const kbScale = enemy.kind === 'shielded_sentinel' ? 0.35 : enemy.kind === 'eclipse_turret' ? 0 : 1;
          enemy.vel.x += Math.cos(hitAngle) * this.currentSwingKnockback * kbScale;
          enemy.vel.y += Math.sin(hitAngle) * this.currentSwingKnockback * kbScale;

          if (player.attackComboStep === 3 || enemy.kind === 'gear_hound' || enemy.kind === 'chronomancer_acolyte') {
            if (!blocked) {
              enemy.staggerTimer = Math.max(enemy.staggerTimer, player.attackComboStep === 3 ? 0.45 : 0.25);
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
          forceCrit: boss.weakPointExposed,
        });

        const hitAngle = Math.atan2(boss.pos.y - player.pos.y, boss.pos.x - player.pos.x);

        player.comboCount += 1;
        player.comboTimer = 3.5;
        if (player.comboCount > player.maxCombo) player.maxCombo = player.comboCount;
        player.chrono = Math.min(player.maxChrono, player.chrono + 7);

        if (boss.stasisFactor < 0.25) {
          const stored = relicRuntime.stasisStoredDamage.get(boss.id) ?? 0;
          relicRuntime.stasisStoredDamage.set(boss.id, stored + hitRes.damage);
          boss.hitFlashTimer = 0.08;
          vfx?.spawnFloatingText(
            { x: boss.pos.x, y: boss.pos.y - boss.radius - 12 },
            `+${hitRes.damage}`,
            VFX_PALETTE.stasisAmber,
            1.05,
          );
          audio?.playSfx('stasis_tick', 0.78, 0.06);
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
        const det = onEchoExpired(player, relicRuntime, clone.pos, enemies, boss, vfx, audio);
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
            if (enemy.stasisFactor < 0.25) {
              const stored = relicRuntime.stasisStoredDamage.get(enemy.id) ?? 0;
              relicRuntime.stasisStoredDamage.set(enemy.id, stored + dmg);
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

        if (boss && boss.state !== 'defeated' && boss.hp > 0) {
          const dist = Math.hypot(boss.pos.x - clone.pos.x, boss.pos.y - clone.pos.y);
          if (dist <= pulseRange + boss.radius) {
            struckSomething = true;
            if (boss.stasisFactor < 0.25) {
              const stored = relicRuntime.stasisStoredDamage.get(boss.id) ?? 0;
              relicRuntime.stasisStoredDamage.set(boss.id, stored + echoDmg);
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
