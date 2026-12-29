/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * ProjectileSystem — Updates player, enemy, reflected, and boss projectiles with
 * Stasis mid-air freezing, Parry reflection (1.6x speed / 2.5x dmg / Eclipse Prism 3-way),
 * homing steering, obstacle collisions, and hit resolution.
 */

import type { IAudioEngine } from '../audio';
import { BESTIARY_BY_ID } from '../data';
import type { ChronoSystem } from '../engine';
import type {
  BossState,
  EnemyState,
  PlayerState,
  Projectile,
  ProjectileKind,
  ProjectileOwner,
  Rect,
  StasisField,
  Vec2,
} from '../types';
import { VFX_PALETTE, type VFXManager } from '../vfx';
import { tryTriggerChronoDodge, type ChronoDodgeInfo } from './PlayerCombat';
import {
  angleDelta,
  circleIntersectsRect,
  getShardGainMultiplier,
  isBlockedByFrontShield,
  onPlayerAttackHit,
  onPlayerIncomingDamage,
  onPlayerPerfectParry,
  onProjectileParried,
  onStasisShatterOrKill,
  recordTargetStasisDamage,
  type ObstacleRect,
  type RelicRuntimeState,
} from './RelicHooks';

// ============================================================================
// TYPES & FACTORY
// ============================================================================

export interface CreateProjectileOptions {
  owner: ProjectileOwner;
  kind: ProjectileKind;
  pos: Vec2;
  vel: Vec2;
  radius?: number;
  damage: number;
  lifetime?: number;
  color?: string;
  piercing?: boolean;
  homing?: boolean;
  parried?: boolean;
}

export interface ProjectileUpdateContext {
  projectiles: Projectile[];
  player: PlayerState;
  enemies: EnemyState[];
  boss: BossState | null;
  obstacles: readonly ObstacleRect[];
  stasisFields: readonly StasisField[];
  relicRuntime: RelicRuntimeState;
  chronoSystem?: ChronoSystem;
  worldBounds?: Rect;
  globalEnemyTimeScale?: number;
  vfx?: VFXManager;
  audio?: IAudioEngine;
  onChronoDodge?: (info: ChronoDodgeInfo) => void;
}

export interface ProjectileUpdateResult {
  playerDamageTaken: number;
  enemiesHit: number;
  enemiesKilled: EnemyState[];
  bossHit: boolean;
  bossDefeated: boolean;
  projectilesParried: number;
  chronoDodgesTriggered: number;
  shardsEarned: number;
  scoreEarned: number;
}

let projectileCounter = 1;

export function createProjectile(opts: CreateProjectileOptions): Projectile {
  projectileCounter += 1;
  const maxLifetime = opts.lifetime ?? 3.0;
  return {
    id: `proj_${opts.owner}_${projectileCounter}`,
    owner: opts.owner,
    kind: opts.kind,
    pos: { x: opts.pos.x, y: opts.pos.y },
    vel: { x: opts.vel.x, y: opts.vel.y },
    radius: opts.radius ?? 8,
    damage: Math.max(1, Math.round(opts.damage)),
    lifetime: maxLifetime,
    maxLifetime,
    color: opts.color ?? defaultColorForKind(opts.kind),
    piercing: opts.piercing ?? false,
    homing: opts.homing ?? false,
    stasisFactor: 1,
    parried: opts.parried ?? false,
    hitIds: [],
  };
}

function defaultColorForKind(kind: ProjectileKind): string {
  switch (kind) {
    case 'ember_bolt':
      return VFX_PALETTE.emberVermilion;
    case 'chrono_shard':
      return VFX_PALETTE.solarGold;
    case 'arc_wave':
      return VFX_PALETTE.emberVermilion;
    case 'molten_orb':
      return VFX_PALETTE.moltenCrimson;
    case 'tide_ring':
      return VFX_PALETTE.oxidizedSeafoam;
    case 'pendulum_blade':
      return VFX_PALETTE.burnishedBrass;
    case 'solar_beam':
      return VFX_PALETTE.stasisAmber;
    case 'parried_orb':
      return VFX_PALETTE.solarGold;
  }
}

function isHostileOwner(owner: ProjectileOwner): boolean {
  return owner === 'enemy' || owner === 'boss' || owner === 'hazard';
}

function isFriendlyOwner(owner: ProjectileOwner): boolean {
  return owner === 'player' || owner === 'echo';
}

function findNearestHostileTarget(
  origin: Vec2,
  enemies: readonly EnemyState[],
  boss: BossState | null,
  maxRange: number,
  excludeIds?: readonly string[],
): Vec2 | null {
  let bestPos: Vec2 | null = null;
  let bestDistSq = maxRange * maxRange;

  for (const enemy of enemies) {
    if (enemy.state === 'dead' || enemy.hp <= 0) continue;
    if (excludeIds && excludeIds.includes(enemy.id)) continue;
    const dx = enemy.pos.x - origin.x;
    const dy = enemy.pos.y - origin.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestPos = enemy.pos;
    }
  }

  if (boss && boss.state !== 'defeated' && boss.hp > 0) {
    if (!excludeIds || !excludeIds.includes(boss.id)) {
      const dx = boss.pos.x - origin.x;
      const dy = boss.pos.y - origin.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPos = boss.pos;
      }
    }
  }

  return bestPos;
}

function steerHomingVelocity(
  vel: Vec2,
  from: Vec2,
  target: Vec2,
  turnRateRadPerSec: number,
  dt: number,
): void {
  const speed = Math.hypot(vel.x, vel.y);
  if (speed <= 1e-4) return;
  const currentAngle = Math.atan2(vel.y, vel.x);
  const desiredAngle = Math.atan2(target.y - from.y, target.x - from.x);
  const diff = angleDelta(currentAngle, desiredAngle);
  const maxTurn = turnRateRadPerSec * dt;
  const clamped = Math.max(-maxTurn, Math.min(maxTurn, diff));
  const nextAngle = currentAngle + clamped;
  vel.x = Math.cos(nextAngle) * speed;
  vel.y = Math.sin(nextAngle) * speed;
}

// ============================================================================
// MAIN UPDATE LOOP
// ============================================================================

/**
 * Advances all projectiles in place, resolving Stasis freeze, homing curves,
 * obstacle collisions, Player Parry reflections, and enemy/boss/player hits.
 */
export function updateProjectiles(
  dt: number,
  ctx: ProjectileUpdateContext,
): ProjectileUpdateResult {
  const {
    projectiles,
    player,
    enemies,
    boss,
    obstacles,
    stasisFields,
    relicRuntime,
    worldBounds,
    vfx,
    audio,
  } = ctx;
  const enemyTimeScale = ctx.globalEnemyTimeScale ?? 1.0;

  const result: ProjectileUpdateResult = {
    playerDamageTaken: 0,
    enemiesHit: 0,
    enemiesKilled: [],
    bossHit: false,
    bossDefeated: false,
    projectilesParried: 0,
    chronoDodgesTriggered: 0,
    shardsEarned: 0,
    scoreEarned: 0,
  };

  // Reset trapped projectile counters on active stasis fields
  for (const field of stasisFields) {
    field.trappedProjectiles = 0;
  }

  const newlySpawned: Projectile[] = [];
  const shardMult = getShardGainMultiplier(player);

  for (let i = projectiles.length - 1; i >= 0; i -= 1) {
    const proj = projectiles[i];
    if (!proj) continue;

    // 1. Evaluate Chrono Stasis freezing on hostile projectiles (player-owned Stasis only!)
    let stasisMult = 1.0;
    if (isHostileOwner(proj.owner)) {
      for (const field of stasisFields) {
        if (field.owner !== 'player' || field.lifetime <= 0) continue;
        const dist = Math.hypot(proj.pos.x - field.pos.x, proj.pos.y - field.pos.y);
        if (dist <= field.radius + proj.radius) {
          // Freeze mid-air inside Stasis bubble (0.02 residual drift for visual shimmer)
          stasisMult = Math.min(stasisMult, Math.min(0.02, field.slowFactor));
          field.trappedProjectiles += 1;
        }
      }
      stasisMult *= enemyTimeScale;
    }
    proj.stasisFactor = stasisMult;

    const effectiveDt = dt * stasisMult;

    // 2. Lifetime expiry (frozen projectiles preserve lifetime until Stasis ends!)
    proj.lifetime -= effectiveDt;
    if (proj.lifetime <= 0) {
      projectiles.splice(i, 1);
      continue;
    }

    // 3. Homing guidance
    if (proj.homing && effectiveDt > 0) {
      if (isFriendlyOwner(proj.owner)) {
        const target = findNearestHostileTarget(proj.pos, enemies, boss, 560, proj.hitIds);
        if (target) {
          steerHomingVelocity(proj.vel, proj.pos, target, 6.2, effectiveDt);
        }
      } else if (player.alive) {
        steerHomingVelocity(proj.vel, proj.pos, player.pos, 2.1, effectiveDt);
      }
    }

    // 4. Advance position
    proj.pos.x += proj.vel.x * effectiveDt;
    proj.pos.y += proj.vel.y * effectiveDt;

    // 5. World bounds & obstacle collision
    let destroyed = false;
    if (worldBounds) {
      if (
        proj.pos.x < worldBounds.x - 40 ||
        proj.pos.x > worldBounds.x + worldBounds.w + 40 ||
        proj.pos.y < worldBounds.y - 40 ||
        proj.pos.y > worldBounds.y + worldBounds.h + 40
      ) {
        destroyed = true;
      }
    }

    if (!destroyed) {
      for (const obs of obstacles) {
        if (obs.blocksProjectiles === false) continue;
        if (circleIntersectsRect(proj.pos, proj.radius * 0.8, obs)) {
          destroyed = true;
          vfx?.spawnBurst({
            pos: proj.pos,
            kind: 'spark',
            count: 5,
            color: proj.color,
            speedMin: 40,
            speedMax: 130,
            lifeMin: 0.14,
            lifeMax: 0.28,
          });
          break;
        }
      }
    }

    if (destroyed) {
      projectiles.splice(i, 1);
      continue;
    }

    // 6. Hostile projectile vs Player (Parry Reflection OR Hit)
    if (isHostileOwner(proj.owner) && player.alive) {
      const dx = player.pos.x - proj.pos.x;
      const dy = player.pos.y - proj.pos.y;
      const dist = Math.hypot(dx, dy);

      // Generous parry radius while Parry window is active!
      const canReflect = proj.kind !== 'solar_beam' && !proj.parried;
      if (
        canReflect &&
        player.parryWindowTimer > 0 &&
        dist <= player.radius + proj.radius + 16
      ) {
        // Compute reflection angle: lock onto nearest live enemy/boss, else reverse along player facing
        const reflectTarget = findNearestHostileTarget(player.pos, enemies, boss, 620);
        const reflectAngle = reflectTarget
          ? Math.atan2(reflectTarget.y - proj.pos.y, reflectTarget.x - proj.pos.x)
          : Math.atan2(player.facing.y, player.facing.x);

        const reflected = onProjectileParried(player, proj, reflectAngle, vfx);
        newlySpawned.push(...reflected);

        // Reward perfect projectile parry + grant 1.1s Riposte window
        player.perfectParries += 1;
        player.chrono = Math.min(player.maxChrono, player.chrono + 18);
        player.score += 180;
        player.parryCooldown = Math.min(player.parryCooldown, 0.14);
        player.invulnTimer = Math.max(player.invulnTimer, 0.28);
        player.riposteTimer = 1.1;
        result.projectilesParried += 1;
        result.scoreEarned += 180;

        vfx?.onParry(proj.pos.x, proj.pos.y);
        audio?.playSfx('parry_reflect', 0.95, 0.05);

        // Trigger Voltaic Escapement chain lightning on parry!
        const lightning = onPlayerPerfectParry(
          player,
          relicRuntime,
          enemies,
          boss,
          vfx,
          audio,
          ctx.chronoSystem,
        );
        for (const killed of lightning.killedEnemies) {
          handleEnemyKillRewards(killed, player, shardMult, result, vfx, audio);
        }
        if (boss && boss.hp <= 0 && !result.bossDefeated) {
          result.bossDefeated = true;
        }

        projectiles.splice(i, 1);
        continue;
      }

      // Perfect Chrono Dodge when dashing through a hostile projectile during first 0.14s of dash
      if (player.dashTimer >= 0.02 && dist <= player.radius + proj.radius + 6) {
        if (tryTriggerChronoDodge(player, vfx, audio, ctx.onChronoDodge)) {
          result.chronoDodgesTriggered += 1;
        }
      }

      // Direct hit on player (respect dash i-frames and invuln timer)
      if (
        player.invulnTimer <= 0 &&
        player.dashTimer <= 0 &&
        dist <= player.radius + proj.radius - 2
      ) {
        const intake = onPlayerIncomingDamage(player, relicRuntime, proj.damage, vfx, audio);
        if (intake.immediateDamage > 0) {
          player.hp = Math.max(0, player.hp - intake.immediateDamage);
          player.damageTaken += intake.immediateDamage;
          player.hitFlashTimer = 0.22;
          player.invulnTimer = 0.65;
          player.comboCount = 0;
          player.comboTimer = 0;
          player.comboRank = 'D';
          result.playerDamageTaken += intake.immediateDamage;

          const knockAngle = Math.atan2(proj.vel.y, proj.vel.x);
          vfx?.onHitPlayer(player.pos.x, player.pos.y, intake.immediateDamage, knockAngle);
          audio?.playSfx('hit_player', 0.85, 0.06);

          if (player.hp <= 0) {
            player.alive = false;
          }
        }

        if (!proj.piercing) {
          projectiles.splice(i, 1);
          continue;
        }
      }
    }

    // 7. Friendly projectile vs Enemies & Boss
    if (isFriendlyOwner(proj.owner)) {
      let consumed = false;

      // 7a. Test against Enemies
      for (const enemy of enemies) {
        if (enemy.state === 'dead' || enemy.hp <= 0) continue;
        if (proj.hitIds.includes(enemy.id)) continue;

        const dist = Math.hypot(enemy.pos.x - proj.pos.x, enemy.pos.y - proj.pos.y);
        if (dist <= enemy.radius + proj.radius) {
          proj.hitIds.push(enemy.id);
          result.enemiesHit += 1;

          // Reflected orbs get special synergy: 2x vs Acolytes & shatter Sentinel shields!
          let rawDmg = proj.damage;
          if (proj.parried && enemy.kind === 'chronomancer_acolyte') {
            rawDmg = Math.round(rawDmg * 2.0);
          }

          const blocked = !proj.parried && isBlockedByFrontShield(enemy, proj.pos);
          if (blocked) {
            rawDmg = Math.max(1, Math.round(rawDmg * 0.3));
            vfx?.spawnFloatingText(
              { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 12 },
              'BLOCKED',
              VFX_PALETTE.burnishedBrass,
              0.85,
            );
            audio?.playSfx('parry_clang', 0.55, 0.1);
          } else if (proj.parried && enemy.kind === 'shielded_sentinel' && enemy.shield > 0) {
            enemy.shield = 0;
            enemy.staggerTimer = Math.max(enemy.staggerTimer, 1.5);
            enemy.state = 'staggered';
            vfx?.spawnFloatingText(
              { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 14 },
              'SHIELD SHATTERED!',
              VFX_PALETTE.solarGold,
              1.1,
            );
          }

          const hitRes = onPlayerAttackHit({
            player,
            runtime: relicRuntime,
            baseDamage: rawDmg,
            comboStep: 0,
            targetId: enemy.id,
            targetIsBoss: false,
            targetEnemy: enemy,
            forceCrit: proj.parried,
          });

          const hitAngle = Math.atan2(proj.vel.y, proj.vel.x);

          if (enemy.stasisFactor < 0.25 || ctx.chronoSystem?.isTargetFrozen(enemy.id)) {
            // Kinetic storage while enemy is frozen in Chrono Stasis!
            recordTargetStasisDamage(
              enemy.id,
              hitRes.damage,
              enemy.pos,
              enemy.radius,
              relicRuntime,
              ctx.chronoSystem,
            );
            enemy.hitFlashTimer = 0.1;
            vfx?.spawnBurst({
              pos: enemy.pos,
              kind: 'stasis_shard',
              count: 6,
              color: VFX_PALETTE.stasisAmber,
              speedMin: 40,
              speedMax: 120,
              lifeMin: 0.18,
              lifeMax: 0.36,
            });
            vfx?.spawnFloatingText(
              { x: enemy.pos.x, y: enemy.pos.y - enemy.radius - 8 },
              `+${hitRes.damage}`,
              VFX_PALETTE.stasisAmber,
              1.0,
            );
            audio?.playSfx('stasis_tick', 0.7, 0.08);
          } else {
            enemy.hp = Math.max(0, enemy.hp - hitRes.damage);
            enemy.hitFlashTimer = 0.14;
            if (proj.parried || enemy.kind === 'gear_hound') {
              enemy.staggerTimer = Math.max(enemy.staggerTimer, proj.parried ? 1.0 : 0.25);
              enemy.state = 'staggered';
            }
            vfx?.onHitEnemy(enemy.pos.x, enemy.pos.y, hitAngle, hitRes.damage, hitRes.isCrit);
            audio?.playSfx(hitRes.isCrit ? 'hit_crit' : 'hit_enemy', 0.75, 0.08);

            // Combo increment
            player.comboCount += 1;
            player.comboTimer = 3.5;
            if (player.comboCount > player.maxCombo) player.maxCombo = player.comboCount;

            if (enemy.hp <= 0) {
              enemy.state = 'dead';
              handleEnemyKillRewards(enemy, player, shardMult, result, vfx, audio);
              if (enemy.stasisFactor < 0.5) {
                onStasisShatterOrKill(player, vfx, audio);
              }
            }
          }

          if (!proj.piercing) {
            consumed = true;
            break;
          }
        }
      }

      // 7b. Test against Boss
      if (!consumed && boss && boss.state !== 'defeated' && boss.hp > 0) {
        if (!proj.hitIds.includes(boss.id)) {
          const dist = Math.hypot(boss.pos.x - proj.pos.x, boss.pos.y - proj.pos.y);
          if (dist <= boss.radius + proj.radius) {
            proj.hitIds.push(boss.id);

            // P1 #9: Boss is immune during dramatic phase_shift transition
            if (boss.state === 'phase_shift') {
              vfx?.spawnBurst({
                pos: proj.pos,
                kind: 'spark',
                count: 6,
                color: VFX_PALETTE.burnishedBrass,
                speedMin: 40,
                speedMax: 120,
                lifeMin: 0.14,
                lifeMax: 0.26,
              });
              audio?.playSfx('parry_clang', 0.48, 0.12);
              if (!proj.piercing) consumed = true;
            } else if (
              boss.bossId === 'vex' &&
              (boss.counterStanceTimer ?? 0) > 0 &&
              !boss.counterStanceTriggered
            ) {
              // Archon Vex Crimson Counter-Stance deflects projectile & triggers riposte lunge
              boss.counterStanceTriggered = true;
              vfx?.spawnShockwave(boss.pos, 115, VFX_PALETTE.moltenCrimson, 0.28, 4);
              vfx?.spawnFloatingText(
                { x: boss.pos.x, y: boss.pos.y - boss.radius - 16 },
                'COUNTERED!',
                VFX_PALETTE.moltenCrimson,
                1.25,
              );
              audio?.playSfx('parry_clang', 0.95, 0.04);
              if (!proj.piercing) consumed = true;
            } else {
              result.bossHit = true;

              let rawDmg = proj.damage;
              if (boss.weakPointExposed) {
                rawDmg = Math.round(rawDmg * 1.35);
              }
              // Parried orbs shatter Maren's shield or stagger Solis!
              if (proj.parried) {
                if (boss.shield > 0) {
                  boss.shield = Math.max(0, boss.shield - rawDmg * 2);
                  if (boss.shield <= 0) {
                    boss.weakPointExposed = true;
                    boss.state = 'staggered';
                    boss.stateTimer = 1.8;
                    vfx?.spawnFloatingText(
                      { x: boss.pos.x, y: boss.pos.y - boss.radius - 20 },
                      'GUARD BROKEN!',
                      VFX_PALETTE.solarGold,
                      1.3,
                    );
                  }
                } else if (boss.bossId === 'solis' || boss.bossId === 'maren') {
                  boss.weakPointExposed = true;
                  boss.state = 'staggered';
                  boss.stateTimer = 1.25;
                  vfx?.spawnFloatingText(
                    { x: boss.pos.x, y: boss.pos.y - boss.radius - 18 },
                    'PARRY PUNISH!',
                    VFX_PALETTE.solarGold,
                    1.25,
                  );
                }
              }

              const hitRes = onPlayerAttackHit({
                player,
                runtime: relicRuntime,
                baseDamage: rawDmg,
                comboStep: 0,
                targetId: boss.id,
                targetIsBoss: true,
                targetBoss: boss,
                forceCrit: proj.parried || boss.weakPointExposed,
              });

              const hitAngle = Math.atan2(proj.vel.y, proj.vel.x);

              if (boss.stasisFactor < 0.25 || ctx.chronoSystem?.isTargetFrozen(boss.id)) {
                recordTargetStasisDamage(
                  boss.id,
                  hitRes.damage,
                  boss.pos,
                  boss.radius,
                  relicRuntime,
                  ctx.chronoSystem,
                );
                boss.hitFlashTimer = 0.08;
                vfx?.spawnFloatingText(
                  { x: boss.pos.x, y: boss.pos.y - boss.radius - 12 },
                  `+${hitRes.damage}`,
                  VFX_PALETTE.stasisAmber,
                  1.05,
                );
                audio?.playSfx('stasis_tick', 0.7, 0.08);
              } else {
                boss.hp = Math.max(0, boss.hp - hitRes.damage);
                boss.hitFlashTimer = 0.12;
                vfx?.onHitEnemy(boss.pos.x, boss.pos.y, hitAngle, hitRes.damage, hitRes.isCrit);
                audio?.playSfx(hitRes.isCrit ? 'hit_crit' : 'hit_enemy', 0.8, 0.06);

                player.comboCount += 1;
                player.comboTimer = 3.5;
                if (player.comboCount > player.maxCombo) player.maxCombo = player.comboCount;

                if (boss.hp <= 0) {
                  boss.state = 'defeated';
                  result.bossDefeated = true;
                }
              }

              if (!proj.piercing) {
                consumed = true;
              }
            }
          }
        }
      }

      if (consumed) {
        projectiles.splice(i, 1);
      }
    }
  }

  // Append newly reflected / prism-split projectiles
  if (newlySpawned.length > 0) {
    projectiles.push(...newlySpawned);
  }

  return result;
}

function handleEnemyKillRewards(
  enemy: EnemyState,
  player: PlayerState,
  shardMult: number,
  result: ProjectileUpdateResult,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): void {
  const spec = BESTIARY_BY_ID[enemy.kind];
  const shards = Math.max(1, Math.round(enemy.dropShards * shardMult));
  const score = spec ? spec.scoreValue : 150;

  player.emberShards += shards;
  player.score += score;
  result.shardsEarned += shards;
  result.scoreEarned += score;
  result.enemiesKilled.push(enemy);

  vfx?.onEnemyDeath(enemy.pos.x, enemy.pos.y, spec?.colorAccent ?? VFX_PALETTE.emberVermilion, false);
  vfx?.onPickupShards(enemy.pos.x, enemy.pos.y - 10, shards);
  audio?.playSfx('enemy_death', 0.8, 0.08);
}
