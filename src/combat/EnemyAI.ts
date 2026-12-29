/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * EnemyAI — Full state machines (idle, patrol, chase, windup, attack, recover,
 * staggered, frozen, dead) for all 10 Enemy Archetypes from src/data/bestiary.ts.
 */

import type { IAudioEngine } from '../audio';
import { BESTIARY_BY_ID } from '../data';
import type {
  BossState,
  EnemyKind,
  EnemyState,
  PlayerState,
  Projectile,
  Rect,
  Vec2,
} from '../types';
import { VFX_PALETTE, type VFXManager } from '../vfx';
import { applyPlayerDamage, type ChronoDodgeInfo } from './PlayerCombat';
import { createProjectile } from './ProjectileSystem';
import {
  angleDelta,
  arcIntersectsCircle,
  clampNum,
  normalizeVec,
  resolveEntityObstacles,
  type ObstacleRect,
  type RelicRuntimeState,
} from './RelicHooks';

// ============================================================================
// TYPES & PER-ENEMY AUXILIARY RUNTIME STATE
// ============================================================================

export interface EnemyAIContext {
  enemies: EnemyState[];
  player: PlayerState;
  boss: BossState | null;
  projectiles: Projectile[];
  obstacles: readonly ObstacleRect[];
  worldBounds?: Rect;
  relicRuntime: RelicRuntimeState;
  globalEnemyTimeScale?: number;
  vfx?: VFXManager;
  audio?: IAudioEngine;
  onChronoDodge?: (info: ChronoDodgeInfo) => void;
}

export interface EnemyAIUpdateResult {
  playerDamageTaken: number;
  parriesTriggered: number;
  attacksFired: number;
}

interface EnemyAuxData {
  orbitDir: 1 | -1;
  orbitAngle: number;
  turretAngle: number;
  attackVariant: number;
  comboSubStep: 0 | 1;
  targetPos: Vec2;
  attackDidHit: boolean;
  blinkCooldown: number;
}

const enemyAuxMap = new Map<string, EnemyAuxData>();
let enemyCounter = 1;

function getAux(enemy: EnemyState): EnemyAuxData {
  let aux = enemyAuxMap.get(enemy.id);
  if (!aux) {
    aux = {
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      orbitAngle: Math.random() * Math.PI * 2,
      turretAngle: 0,
      attackVariant: 0,
      comboSubStep: 0,
      targetPos: { x: enemy.pos.x, y: enemy.pos.y },
      attackDidHit: false,
      blinkCooldown: 0,
    };
    enemyAuxMap.set(enemy.id, aux);
  }
  return aux;
}

export function resetEnemyAIState(): void {
  enemyAuxMap.clear();
}

// ============================================================================
// ENEMY FACTORY
// ============================================================================

/**
 * Creates a fully initialized EnemyState for any of the 10 Enemy Archetypes,
 * scaled cleanly by chapter progression and optional elite status.
 */
export function createEnemy(
  kind: EnemyKind,
  x: number,
  y: number,
  chapterScale = 1.0,
  elite = false,
): EnemyState {
  enemyCounter += 1;
  const spec = BESTIARY_BY_ID[kind];
  const hpMult = chapterScale * (elite ? 1.45 : 1.0);
  const dmgMult = (0.85 + chapterScale * 0.15) * (elite ? 1.2 : 1.0);
  const maxHp = Math.max(20, Math.round(spec.maxHp * hpMult));
  const maxShield = kind === 'shielded_sentinel' ? Math.round(60 * hpMult) : 0;

  const enemy: EnemyState = {
    id: `enemy_${kind}_${enemyCounter}`,
    kind,
    name: elite ? `Elite ${spec.name}` : spec.name,
    pos: { x, y },
    vel: { x: 0, y: 0 },
    facing: { x: -1, y: 0 },
    radius: elite ? Math.round(spec.radius * 1.12) : spec.radius,
    hp: maxHp,
    maxHp,
    shield: maxShield,
    maxShield,
    damage: Math.max(6, Math.round(spec.attackDamage * dmgMult)),
    speed: spec.speed * (elite ? 1.08 : 1.0),
    state: 'idle',
    stateTimer: 0.4 + Math.random() * 0.5,
    attackCooldown: 0.5 + Math.random() * 0.5,
    hitFlashTimer: 0,
    staggerTimer: 0,
    stasisFactor: 1.0,
    burnTimer: 0,
    patrolOrigin: { x, y },
    patrolTarget: null,
    telegraphProgress: 0,
    telegraphDir: { x: -1, y: 0 },
    elite,
    dropShards: Math.round(spec.shardReward * (elite ? 1.6 : 1.0)),
  };

  getAux(enemy);
  return enemy;
}

// ============================================================================
// MAIN ENEMY AI UPDATE LOOP
// ============================================================================

const AGGRO_RANGE = 520;
const DEAGGRO_RANGE = 760;

export function updateEnemiesAI(dt: number, ctx: EnemyAIContext): EnemyAIUpdateResult {
  const {
    enemies,
    player,
    boss,
    projectiles,
    obstacles,
    worldBounds,
    relicRuntime,
    vfx,
    audio,
  } = ctx;
  const globalScale = ctx.globalEnemyTimeScale ?? 1.0;

  const result: EnemyAIUpdateResult = {
    playerDamageTaken: 0,
    parriesTriggered: 0,
    attacksFired: 0,
  };

  // 1. Clean up aux data for dead enemies & apply soft separation between living enemies
  applyEnemySeparation(enemies, dt);

  for (const enemy of enemies) {
    if (enemy.state === 'dead' || enemy.hp <= 0) {
      enemy.state = 'dead';
      enemy.telegraphProgress = 0;
      enemyAuxMap.delete(enemy.id);
      continue;
    }

    if (enemy.hitFlashTimer > 0) {
      enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
    }

    // 2. Chrono Stasis Frozen Lock — pauses AI & movement while accumulating shatter damage!
    if (enemy.stasisFactor < 0.25) {
      enemy.state = 'frozen';
      enemy.vel.x = 0;
      enemy.vel.y = 0;
      continue;
    } else if (enemy.state === 'frozen') {
      enemy.state = 'chase';
      enemy.stateTimer = 0.2;
    }

    const effDt = dt * enemy.stasisFactor * globalScale;
    const aux = getAux(enemy);
    const spec = BESTIARY_BY_ID[enemy.kind];

    if (enemy.attackCooldown > 0) {
      enemy.attackCooldown = Math.max(0, enemy.attackCooldown - effDt);
    }
    if (aux.blinkCooldown > 0) {
      aux.blinkCooldown = Math.max(0, aux.blinkCooldown - effDt);
    }

    // 3. Staggered State (from Parry, Hit 3 slam, or Shield Break)
    if (enemy.staggerTimer > 0 || enemy.state === 'staggered') {
      enemy.staggerTimer = Math.max(0, enemy.staggerTimer - effDt);
      enemy.state = 'staggered';
      enemy.telegraphProgress = 0;
      // Damp knockback velocity smoothly
      const damp = Math.exp(-8 * effDt);
      enemy.vel.x *= damp;
      enemy.vel.y *= damp;
      enemy.pos.x += enemy.vel.x * effDt;
      enemy.pos.y += enemy.vel.y * effDt;
      resolveEntityObstacles(enemy.pos, enemy.radius, obstacles, worldBounds);

      if (enemy.staggerTimer <= 0) {
        enemy.state = 'chase';
        enemy.attackCooldown = Math.max(enemy.attackCooldown, 0.45);
      }
      continue;
    }

    const dxToPlayer = player.pos.x - enemy.pos.x;
    const dyToPlayer = player.pos.y - enemy.pos.y;
    const distToPlayer = Math.hypot(dxToPlayer, dyToPlayer);
    const dirToPlayer = normalizeVec({ x: dxToPlayer, y: dyToPlayer }, enemy.facing);

    // 4. State Machine Dispatch
    switch (enemy.state) {
      case 'idle': {
        enemy.telegraphProgress = 0;
        enemy.vel.x *= Math.exp(-10 * effDt);
        enemy.vel.y *= Math.exp(-10 * effDt);
        enemy.stateTimer -= effDt;

        if (player.alive && distToPlayer <= AGGRO_RANGE) {
          enemy.state = 'chase';
          enemy.stateTimer = 0;
        } else if (enemy.stateTimer <= 0 && enemy.speed > 0) {
          // Pick a patrol point near patrolOrigin
          const angle = Math.random() * Math.PI * 2;
          const dist = 45 + Math.random() * 85;
          enemy.patrolTarget = {
            x: enemy.patrolOrigin.x + Math.cos(angle) * dist,
            y: enemy.patrolOrigin.y + Math.sin(angle) * dist,
          };
          enemy.state = 'patrol';
          enemy.stateTimer = 2.6;
        }
        break;
      }

      case 'patrol': {
        enemy.telegraphProgress = 0;
        enemy.stateTimer -= effDt;
        if (player.alive && distToPlayer <= AGGRO_RANGE) {
          enemy.state = 'chase';
          enemy.patrolTarget = null;
          break;
        }
        if (!enemy.patrolTarget || enemy.stateTimer <= 0) {
          enemy.state = 'idle';
          enemy.stateTimer = 1.0 + Math.random() * 1.2;
          enemy.patrolTarget = null;
          break;
        }
        const toPatrol = {
          x: enemy.patrolTarget.x - enemy.pos.x,
          y: enemy.patrolTarget.y - enemy.pos.y,
        };
        const pDist = Math.hypot(toPatrol.x, toPatrol.y);
        if (pDist < 16) {
          enemy.state = 'idle';
          enemy.stateTimer = 1.0 + Math.random() * 1.2;
          enemy.patrolTarget = null;
        } else {
          const pDir = normalizeVec(toPatrol);
          enemy.facing = pDir;
          enemy.vel.x = pDir.x * enemy.speed * 0.48;
          enemy.vel.y = pDir.y * enemy.speed * 0.48;
        }
        break;
      }

      case 'chase': {
        enemy.telegraphProgress = 0;
        if (!player.alive || distToPlayer > DEAGGRO_RANGE) {
          enemy.state = 'idle';
          enemy.stateTimer = 0.8;
          break;
        }

        // Smoothly turn facing toward player (Sentinel turns deliberately so players can flank!)
        if (enemy.kind === 'shielded_sentinel') {
          turnFacingSlowly(enemy, dirToPlayer, 2.3, effDt);
        } else {
          enemy.facing = dirToPlayer;
        }

        const shouldWindup = updateArchetypeChase(
          enemy,
          aux,
          player,
          distToPlayer,
          dirToPlayer,
          spec.attackRange,
          effDt,
          obstacles,
          worldBounds,
          vfx,
        );

        if (shouldWindup && enemy.attackCooldown <= 0) {
          beginEnemyWindup(enemy, aux, player, distToPlayer, dirToPlayer, audio);
        }
        break;
      }

      case 'windup': {
        const windupDur = getWindupDuration(enemy.kind, aux.comboSubStep);
        enemy.stateTimer -= effDt;
        enemy.telegraphProgress = clampNum(1 - enemy.stateTimer / Math.max(0.05, windupDur), 0, 1);

        // Damp velocity during windup
        enemy.vel.x *= Math.exp(-12 * effDt);
        enemy.vel.y *= Math.exp(-12 * effDt);

        // Gently track player during early windup (first 55%) for fair dodge timing
        if (enemy.telegraphProgress < 0.55 && enemy.kind !== 'ember_mortar' && enemy.kind !== 'eclipse_turret') {
          if (enemy.kind === 'shielded_sentinel') {
            turnFacingSlowly(enemy, dirToPlayer, 2.6, effDt);
          } else {
            enemy.facing = dirToPlayer;
          }
          enemy.telegraphDir = { x: enemy.facing.x, y: enemy.facing.y };
        }

        // Push clear visual telegraph to VFX LightingOverlay!
        pushEnemyTelegraph(enemy, aux, vfx);

        if (enemy.stateTimer <= 0) {
          enemy.state = 'attack';
          enemy.stateTimer = getAttackDuration(enemy.kind, aux.comboSubStep);
          enemy.telegraphProgress = 0;
          aux.attackDidHit = false;
          executeEnemyAttackStart(enemy, aux, player, projectiles, obstacles, worldBounds, vfx, audio);
          result.attacksFired += 1;
        }
        break;
      }

      case 'attack': {
        enemy.stateTimer -= effDt;
        const hitInfo = updateEnemyActiveAttack(
          enemy,
          aux,
          player,
          enemies,
          boss,
          projectiles,
          relicRuntime,
          effDt,
          vfx,
          audio,
        );
        result.playerDamageTaken += hitInfo.playerDamage;
        result.parriesTriggered += hitInfo.parried ? 1 : 0;

        if (enemy.state !== 'attack') {
          // Was staggered by a parry mid-attack!
          break;
        }

        if (enemy.stateTimer <= 0) {
          // Gilded Templar 2-beat combo transitions straight from Beat 1 into Beat 2 windup!
          if (enemy.kind === 'gilded_templar' && aux.comboSubStep === 0 && player.alive && distToPlayer < 165) {
            aux.comboSubStep = 1;
            enemy.facing = dirToPlayer;
            enemy.telegraphDir = dirToPlayer;
            enemy.state = 'windup';
            enemy.stateTimer = getWindupDuration('gilded_templar', 1);
            audio?.playSfx('enemy_windup', 0.75, 0.08);
          } else {
            aux.comboSubStep = 0;
            enemy.state = 'recover';
            enemy.stateTimer = getRecoverDuration(enemy.kind);
            enemy.attackCooldown = (spec.attackCooldownMs / 1000) * (enemy.elite ? 0.85 : 1.0);
          }
        }
        break;
      }

      case 'recover': {
        enemy.stateTimer -= effDt;
        enemy.telegraphProgress = 0;
        enemy.vel.x *= Math.exp(-10 * effDt);
        enemy.vel.y *= Math.exp(-10 * effDt);
        if (enemy.stateTimer <= 0) {
          enemy.state = 'chase';
        }
        break;
      }
    }

    // 5. Integrate Velocity + Smooth Obstacle Avoidance
    if (enemy.speed > 0 || enemy.state === 'attack') {
      enemy.pos.x += enemy.vel.x * effDt;
      enemy.pos.y += enemy.vel.y * effDt;
      const hitWall = resolveEntityObstacles(enemy.pos, enemy.radius, obstacles, worldBounds);
      // Slide around obstacle smoothly while chasing
      if (hitWall && enemy.state === 'chase') {
        const perp = { x: -enemy.facing.y * aux.orbitDir, y: enemy.facing.x * aux.orbitDir };
        enemy.pos.x += perp.x * enemy.speed * 0.45 * effDt;
        enemy.pos.y += perp.y * enemy.speed * 0.45 * effDt;
        resolveEntityObstacles(enemy.pos, enemy.radius, obstacles, worldBounds);
      }
    }

    // 6. Soft Body Contact Damage (only if player walks directly into an active non-staggered foe)
    if (
      player.alive &&
      enemy.state !== 'windup' &&
      enemy.state !== 'recover' &&
      enemy.state !== 'idle'
    ) {
      const dist = Math.hypot(player.pos.x - enemy.pos.x, player.pos.y - enemy.pos.y);
      if (dist < player.radius + enemy.radius - 3) {
        const contactRes = applyPlayerDamage(
          player,
          Math.max(5, Math.round(spec.contactDamage * 0.85)),
          enemy.pos,
          relicRuntime,
          {
            parryable: false,
            attackerEnemy: enemy,
            enemies,
            boss,
            vfx,
            audio,
            knockback: 140,
            onChronoDodge: ctx.onChronoDodge,
          },
        );
        result.playerDamageTaken += contactRes.damageTaken;
      }
    }
  }

  return result;
}

// ============================================================================
// ARCHETYPE MOVEMENT, WINDUP, TELEGRAPHS & ATTACK BEHAVIORS
// ============================================================================

function turnFacingSlowly(enemy: EnemyState, targetDir: Vec2, turnRate: number, dt: number): void {
  const curAngle = Math.atan2(enemy.facing.y, enemy.facing.x);
  const desired = Math.atan2(targetDir.y, targetDir.x);
  const diff = angleDelta(curAngle, desired);
  const step = clampNum(diff, -turnRate * dt, turnRate * dt);
  const next = curAngle + step;
  enemy.facing = { x: Math.cos(next), y: Math.sin(next) };
}

function updateArchetypeChase(
  enemy: EnemyState,
  aux: EnemyAuxData,
  player: PlayerState,
  dist: number,
  dir: Vec2,
  attackRange: number,
  dt: number,
  obstacles: readonly ObstacleRect[],
  worldBounds: Rect | undefined,
  vfx: VFXManager | undefined,
): boolean {
  switch (enemy.kind) {
    case 'cinder_automaton':
    case 'shielded_sentinel':
    case 'gilded_templar': {
      // Steady melee advance
      if (dist > attackRange * 0.82) {
        enemy.vel.x = dir.x * enemy.speed;
        enemy.vel.y = dir.y * enemy.speed;
        return false;
      }
      enemy.vel.x *= 0.6;
      enemy.vel.y *= 0.6;
      return true;
    }

    case 'gear_hound': {
      // Fast pack rusher — flanks slightly at an angle while closing in, lunges at mid-close range
      if (dist > 135) {
        const flankAngle = Math.atan2(dir.y, dir.x) + aux.orbitDir * 0.34;
        enemy.vel.x = Math.cos(flankAngle) * enemy.speed;
        enemy.vel.y = Math.sin(flankAngle) * enemy.speed;
        return false;
      }
      return true;
    }

    case 'aqueduct_lancer': {
      // Positions at spear-lunge sweet spot (~125px) or throws water-lance from afar (210-320px)
      if (dist > 290) {
        enemy.vel.x = dir.x * enemy.speed;
        enemy.vel.y = dir.y * enemy.speed;
        return false;
      }
      if (dist > 180 && dist <= 290) {
        aux.attackVariant = 1; // Ranged water-lance toss
        enemy.vel.x = dir.x * enemy.speed * 0.3;
        enemy.vel.y = dir.y * enemy.speed * 0.3;
        return true;
      }
      if (dist > 138) {
        enemy.vel.x = dir.x * enemy.speed;
        enemy.vel.y = dir.y * enemy.speed;
        return false;
      }
      aux.attackVariant = 0; // Piercing jet-thrust dash-lunge
      return true;
    }

    case 'chronomancer_acolyte': {
      // Kites away if player gets close; blinks back on cooldown
      if (dist < 130 && aux.blinkCooldown <= 0) {
        aux.blinkCooldown = 4.2;
        vfx?.spawnBurst({
          pos: enemy.pos,
          kind: 'chrono_mote',
          count: 10,
          color: VFX_PALETTE.verdigrisTeal,
          speedMin: 40,
          speedMax: 120,
          lifeMin: 0.2,
          lifeMax: 0.4,
        });
        enemy.pos.x -= dir.x * 115;
        enemy.pos.y -= dir.y * 115;
        resolveEntityObstacles(enemy.pos, enemy.radius, obstacles, worldBounds);
      }

      if (dist < 165) {
        enemy.vel.x = -dir.x * enemy.speed;
        enemy.vel.y = -dir.y * enemy.speed;
      } else if (dist > attackRange) {
        enemy.vel.x = dir.x * enemy.speed;
        enemy.vel.y = dir.y * enemy.speed;
        return false;
      } else {
        // Gentle strafe while casting
        const strafe = { x: -dir.y * aux.orbitDir, y: dir.x * aux.orbitDir };
        enemy.vel.x = strafe.x * enemy.speed * 0.55;
        enemy.vel.y = strafe.y * enemy.speed * 0.55;
      }
      return dist <= attackRange;
    }

    case 'pendulum_drone': {
      // Smoothly orbits the player at ~145px radius!
      aux.orbitAngle += aux.orbitDir * 1.9 * dt;
      const desiredRadius = 148;
      const desiredX = player.pos.x + Math.cos(aux.orbitAngle) * desiredRadius;
      const desiredY = player.pos.y + Math.sin(aux.orbitAngle) * desiredRadius;
      const toSlot = normalizeVec({ x: desiredX - enemy.pos.x, y: desiredY - enemy.pos.y });
      enemy.vel.x = toSlot.x * enemy.speed;
      enemy.vel.y = toSlot.y * enemy.speed;
      return dist <= 260;
    }

    case 'ember_mortar': {
      // Close-range blind spot (< 85px): slowly backs up, cannot lob shells point-blank!
      if (dist < 85) {
        enemy.vel.x = -dir.x * enemy.speed;
        enemy.vel.y = -dir.y * enemy.speed;
        return false;
      }
      if (dist > attackRange) {
        enemy.vel.x = dir.x * enemy.speed;
        enemy.vel.y = dir.y * enemy.speed;
        return false;
      }
      enemy.vel.x = 0;
      enemy.vel.y = 0;
      return true;
    }

    case 'rift_stalker': {
      // Stalks fast, then triggers behind-the-back Chrono Blink when within 270px!
      if (dist > 265) {
        enemy.vel.x = dir.x * enemy.speed;
        enemy.vel.y = dir.y * enemy.speed;
        return false;
      }
      // Pick blink destination 68px behind player's facing vector
      aux.targetPos = {
        x: player.pos.x - player.facing.x * 68,
        y: player.pos.y - player.facing.y * 68,
      };
      return true;
    }

    case 'eclipse_turret': {
      // Stationary solar pylon
      enemy.vel.x = 0;
      enemy.vel.y = 0;
      return dist <= attackRange;
    }
  }
}

function getWindupDuration(kind: EnemyKind, comboSubStep: 0 | 1): number {
  switch (kind) {
    case 'cinder_automaton':
      return 0.68;
    case 'gear_hound':
      return 0.36;
    case 'aqueduct_lancer':
      return 0.56;
    case 'chronomancer_acolyte':
      return 0.58;
    case 'pendulum_drone':
      return 0.45;
    case 'shielded_sentinel':
      return 0.64;
    case 'ember_mortar':
      return 0.92;
    case 'rift_stalker':
      return 0.46;
    case 'eclipse_turret':
      return 0.62;
    case 'gilded_templar':
      return comboSubStep === 0 ? 0.52 : 0.48;
  }
}

function getAttackDuration(kind: EnemyKind, comboSubStep: 0 | 1): number {
  switch (kind) {
    case 'cinder_automaton':
      return 0.22;
    case 'gear_hound':
      return 0.28;
    case 'aqueduct_lancer':
      return 0.32;
    case 'chronomancer_acolyte':
      return 0.16;
    case 'pendulum_drone':
      return 0.2;
    case 'shielded_sentinel':
      return 0.22;
    case 'ember_mortar':
      return 0.18;
    case 'rift_stalker':
      return 0.24;
    case 'eclipse_turret':
      return 0.2;
    case 'gilded_templar':
      return comboSubStep === 0 ? 0.22 : 0.26;
  }
}

function getRecoverDuration(kind: EnemyKind): number {
  switch (kind) {
    case 'cinder_automaton':
      return 0.55;
    case 'gear_hound':
      return 0.35;
    case 'aqueduct_lancer':
      return 0.62;
    case 'chronomancer_acolyte':
      return 0.48;
    case 'pendulum_drone':
      return 0.32;
    case 'shielded_sentinel':
      return 0.55;
    case 'ember_mortar':
      return 0.72;
    case 'rift_stalker':
      return 0.42;
    case 'eclipse_turret':
      return 0.5;
    case 'gilded_templar':
      return 0.52;
  }
}

function beginEnemyWindup(
  enemy: EnemyState,
  aux: EnemyAuxData,
  player: PlayerState,
  _dist: number,
  dir: Vec2,
  audio?: IAudioEngine,
): void {
  enemy.state = 'windup';
  enemy.stateTimer = getWindupDuration(enemy.kind, aux.comboSubStep);
  enemy.telegraphProgress = 0;
  enemy.telegraphDir = { x: dir.x, y: dir.y };
  enemy.facing = { x: dir.x, y: dir.y };

  if (enemy.kind === 'ember_mortar') {
    // Predict player position slightly for artillery shell
    aux.targetPos = {
      x: player.pos.x + player.vel.x * 0.28,
      y: player.pos.y + player.vel.y * 0.28,
    };
  } else if (enemy.kind === 'rift_stalker') {
    aux.targetPos = {
      x: player.pos.x - player.facing.x * 68,
      y: player.pos.y - player.facing.y * 68,
    };
  }

  audio?.playSfx('enemy_windup', 0.5, 0.1);
}

function pushEnemyTelegraph(
  enemy: EnemyState,
  aux: EnemyAuxData,
  vfx?: VFXManager,
): void {
  if (!vfx) return;
  const angle = Math.atan2(enemy.telegraphDir.y, enemy.telegraphDir.x);
  const p = enemy.telegraphProgress;

  switch (enemy.kind) {
    case 'cinder_automaton':
      vfx.lighting.pushTelegraph({
        shape: 'cone',
        x: enemy.pos.x,
        y: enemy.pos.y,
        radius: 82,
        angle,
        spread: Math.PI * 0.78,
        progress: p,
        color: VFX_PALETTE.emberVermilion,
        accentColor: VFX_PALETTE.solarGold,
      });
      break;

    case 'gear_hound':
      vfx.lighting.pushTelegraph({
        shape: 'line',
        x: enemy.pos.x,
        y: enemy.pos.y,
        length: 135,
        width: 28,
        angle,
        progress: p,
        color: VFX_PALETTE.burnishedBrass,
      });
      break;

    case 'aqueduct_lancer':
      vfx.lighting.pushTelegraph({
        shape: 'line',
        x: enemy.pos.x,
        y: enemy.pos.y,
        length: aux.attackVariant === 1 ? 260 : 185,
        width: 26,
        angle,
        progress: p,
        color: VFX_PALETTE.oxidizedSeafoam,
        accentColor: VFX_PALETTE.solarGold,
      });
      break;

    case 'shielded_sentinel':
      vfx.lighting.pushTelegraph({
        shape: 'cone',
        x: enemy.pos.x,
        y: enemy.pos.y,
        radius: 76,
        angle,
        spread: Math.PI * 0.65,
        progress: p,
        color: VFX_PALETTE.burnishedBrass,
      });
      break;

    case 'ember_mortar':
      vfx.lighting.pushTelegraph({
        shape: 'circle',
        x: aux.targetPos.x,
        y: aux.targetPos.y,
        radius: 78,
        progress: p,
        color: VFX_PALETTE.emberVermilion,
        accentColor: VFX_PALETTE.solarGold,
      });
      break;

    case 'rift_stalker':
      // Shimmer ring at blink landing point behind player!
      vfx.lighting.pushTelegraph({
        shape: 'circle',
        x: aux.targetPos.x,
        y: aux.targetPos.y,
        radius: 42,
        progress: p,
        color: VFX_PALETTE.verdigrisTeal,
        accentColor: VFX_PALETTE.solarGold,
      });
      break;

    case 'eclipse_turret':
      if (aux.attackVariant % 2 === 1) {
        for (let k = 0; k < 4; k += 1) {
          vfx.lighting.pushTelegraph({
            shape: 'line',
            x: enemy.pos.x,
            y: enemy.pos.y,
            length: 260,
            width: 16,
            angle: aux.turretAngle + k * (Math.PI * 0.5),
            progress: p,
            color: VFX_PALETTE.emberVermilion,
          });
        }
      } else {
        vfx.lighting.pushTelegraph({
          shape: 'cone',
          x: enemy.pos.x,
          y: enemy.pos.y,
          radius: 210,
          angle,
          spread: 0.65,
          progress: p,
          color: VFX_PALETTE.solarGold,
        });
      }
      break;

    case 'gilded_templar':
      if (aux.comboSubStep === 0) {
        vfx.lighting.pushTelegraph({
          shape: 'cone',
          x: enemy.pos.x,
          y: enemy.pos.y,
          radius: 105,
          angle,
          spread: Math.PI * 0.9,
          progress: p,
          color: VFX_PALETTE.solarGold,
        });
      } else {
        vfx.lighting.pushTelegraph({
          shape: 'line',
          x: enemy.pos.x,
          y: enemy.pos.y,
          length: 145,
          width: 44,
          angle,
          progress: p,
          color: VFX_PALETTE.emberVermilion,
          accentColor: VFX_PALETTE.solarGold,
        });
      }
      break;

    case 'chronomancer_acolyte':
    case 'pendulum_drone':
      vfx.lighting.pushTelegraph({
        shape: 'circle',
        x: enemy.pos.x,
        y: enemy.pos.y,
        radius: enemy.radius + 18,
        progress: p,
        color: VFX_PALETTE.solarGold,
      });
      break;
  }
}

function executeEnemyAttackStart(
  enemy: EnemyState,
  aux: EnemyAuxData,
  player: PlayerState,
  projectiles: Projectile[],
  obstacles: readonly ObstacleRect[],
  worldBounds: Rect | undefined,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): void {
  const angle = Math.atan2(enemy.telegraphDir.y, enemy.telegraphDir.x);

  switch (enemy.kind) {
    case 'cinder_automaton': {
      enemy.vel.x = enemy.telegraphDir.x * 110;
      enemy.vel.y = enemy.telegraphDir.y * 110;
      vfx?.spawnShockwave(
        {
          x: enemy.pos.x + enemy.telegraphDir.x * 42,
          y: enemy.pos.y + enemy.telegraphDir.y * 42,
        },
        78,
        VFX_PALETTE.emberVermilion,
        0.28,
        4,
      );
      audio?.playSfx('boss_slam', 0.55, 0.12);
      break;
    }

    case 'gear_hound': {
      // High-speed coiled lunge!
      enemy.vel.x = enemy.telegraphDir.x * 440;
      enemy.vel.y = enemy.telegraphDir.y * 440;
      audio?.playSfx('dash', 0.55, 0.15);
      break;
    }

    case 'aqueduct_lancer': {
      if (aux.attackVariant === 1) {
        // Pressurized Water-Lance Toss (reflectable!)
        projectiles.push(
          createProjectile({
            owner: 'enemy',
            kind: 'chrono_shard',
            pos: {
              x: enemy.pos.x + Math.cos(angle) * (enemy.radius + 10),
              y: enemy.pos.y + Math.sin(angle) * (enemy.radius + 10),
            },
            vel: { x: Math.cos(angle) * 350, y: Math.sin(angle) * 350 },
            radius: 9,
            damage: enemy.damage,
            lifetime: 2.2,
            color: VFX_PALETTE.oxidizedSeafoam,
          }),
        );
        audio?.playSfx('projectile_fire', 0.7, 0.08);
      } else {
        // Linear Jet-Thrust Lunge
        enemy.vel.x = enemy.telegraphDir.x * 510;
        enemy.vel.y = enemy.telegraphDir.y * 510;
        audio?.playSfx('dash_whoosh', 0.7, 0.08);
      }
      break;
    }

    case 'chronomancer_acolyte': {
      // Alternates 3-bolt spread and slow homing golden Chrono-Orb (prime Parry reflect target!)
      aux.attackVariant += 1;
      if (aux.attackVariant % 2 === 0) {
        // Slow homing golden orb
        projectiles.push(
          createProjectile({
            owner: 'enemy',
            kind: 'chrono_shard',
            pos: {
              x: enemy.pos.x + Math.cos(angle) * 18,
              y: enemy.pos.y + Math.sin(angle) * 18,
            },
            vel: { x: Math.cos(angle) * 215, y: Math.sin(angle) * 215 },
            radius: 10,
            damage: enemy.damage,
            lifetime: 3.4,
            color: VFX_PALETTE.solarGold,
            homing: true,
          }),
        );
      } else {
        // 3-bolt spread
        for (let k = -1; k <= 1; k += 1) {
          const a = angle + k * 0.24;
          projectiles.push(
            createProjectile({
              owner: 'enemy',
              kind: 'chrono_shard',
              pos: { x: enemy.pos.x + Math.cos(a) * 18, y: enemy.pos.y + Math.sin(a) * 18 },
              vel: { x: Math.cos(a) * 265, y: Math.sin(a) * 265 },
              radius: 8,
              damage: Math.round(enemy.damage * 0.85),
              lifetime: 2.6,
              color: VFX_PALETTE.solarGold,
            }),
          );
        }
      }
      audio?.playSfx('projectile_fire', 0.72, 0.08);
      break;
    }

    case 'pendulum_drone': {
      // 4-way radial brass razor-blade burst
      const baseAngle = aux.orbitAngle;
      for (let k = 0; k < 4; k += 1) {
        const a = baseAngle + k * (Math.PI * 0.5);
        projectiles.push(
          createProjectile({
            owner: 'enemy',
            kind: 'pendulum_blade',
            pos: { x: enemy.pos.x + Math.cos(a) * 16, y: enemy.pos.y + Math.sin(a) * 16 },
            vel: { x: Math.cos(a) * 255, y: Math.sin(a) * 255 },
            radius: 8,
            damage: enemy.damage,
            lifetime: 2.2,
            color: VFX_PALETTE.emberVermilion,
          }),
        );
      }
      audio?.playSfx('projectile_fire', 0.65, 0.12);
      break;
    }

    case 'shielded_sentinel': {
      enemy.vel.x = enemy.telegraphDir.x * 165;
      enemy.vel.y = enemy.telegraphDir.y * 165;
      vfx?.spawnShockwave(
        {
          x: enemy.pos.x + enemy.telegraphDir.x * 36,
          y: enemy.pos.y + enemy.telegraphDir.y * 36,
        },
        68,
        VFX_PALETTE.burnishedBrass,
        0.24,
        3,
      );
      audio?.playSfx('heavy_slash', 0.7, 0.08);
      break;
    }

    case 'ember_mortar': {
      // Detonates telegraphed AoE ember shell at aux.targetPos + scatters 4 ember bolts
      vfx?.spawnShockwave(aux.targetPos, 82, VFX_PALETTE.emberVermilion, 0.34, 5);
      vfx?.spawnBurst({
        pos: aux.targetPos,
        kind: 'ember',
        count: 18,
        color: VFX_PALETTE.emberVermilion,
        secondaryColor: VFX_PALETTE.solarGold,
        speedMin: 60,
        speedMax: 210,
        lifeMin: 0.25,
        lifeMax: 0.55,
      });
      for (let k = 0; k < 4; k += 1) {
        const a = k * (Math.PI * 0.5) + Math.PI * 0.25;
        projectiles.push(
          createProjectile({
            owner: 'enemy',
            kind: 'molten_orb',
            pos: { x: aux.targetPos.x, y: aux.targetPos.y },
            vel: { x: Math.cos(a) * 170, y: Math.sin(a) * 170 },
            radius: 7,
            damage: Math.round(enemy.damage * 0.6),
            lifetime: 1.1,
            color: VFX_PALETTE.emberVermilion,
          }),
        );
      }
      audio?.playSfx('boss_slam', 0.65, 0.1);
      break;
    }

    case 'rift_stalker': {
      // Vanish burst at old pos -> Blink behind player -> slash toward player!
      vfx?.spawnBurst({
        pos: enemy.pos,
        kind: 'echo_trail',
        count: 12,
        color: VFX_PALETTE.verdigrisTeal,
        speedMin: 40,
        speedMax: 140,
        lifeMin: 0.18,
        lifeMax: 0.35,
      });
      enemy.pos.x = aux.targetPos.x;
      enemy.pos.y = aux.targetPos.y;
      resolveEntityObstacles(enemy.pos, enemy.radius, obstacles, worldBounds);

      const slashDir = normalizeVec({
        x: player.pos.x - enemy.pos.x,
        y: player.pos.y - enemy.pos.y,
      });
      enemy.facing = slashDir;
      enemy.telegraphDir = slashDir;
      enemy.vel.x = slashDir.x * 230;
      enemy.vel.y = slashDir.y * 230;

      vfx?.spawnSlashTrail({
        pos: enemy.pos,
        angle: Math.atan2(slashDir.y, slashDir.x),
        arcSpan: Math.PI * 0.85,
        radius: 72,
        color: VFX_PALETTE.verdigrisTeal,
        glowColor: VFX_PALETTE.solarGold,
        duration: 0.22,
      });
      audio?.playSfx('slash_2', 0.8, 0.12);
      break;
    }

    case 'eclipse_turret': {
      aux.attackVariant += 1;
      if (aux.attackVariant % 2 === 0) {
        // Rotating 4-way laser/bolt cross emitter!
        for (let k = 0; k < 4; k += 1) {
          const a = aux.turretAngle + k * (Math.PI * 0.5);
          projectiles.push(
            createProjectile({
              owner: 'enemy',
              kind: 'ember_bolt',
              pos: { x: enemy.pos.x + Math.cos(a) * 24, y: enemy.pos.y + Math.sin(a) * 24 },
              vel: { x: Math.cos(a) * 285, y: Math.sin(a) * 285 },
              radius: 8,
              damage: enemy.damage,
              lifetime: 2.4,
              color: VFX_PALETTE.emberVermilion,
            }),
          );
        }
        aux.turretAngle += Math.PI / 8; // Rotate 22.5 deg every volley
      } else {
        // Tri-bolt solar spread toward player
        for (let k = -1; k <= 1; k += 1) {
          const a = angle + k * 0.22;
          projectiles.push(
            createProjectile({
              owner: 'enemy',
              kind: 'ember_bolt',
              pos: { x: enemy.pos.x + Math.cos(a) * 24, y: enemy.pos.y + Math.sin(a) * 24 },
              vel: { x: Math.cos(a) * 310, y: Math.sin(a) * 310 },
              radius: 8,
              damage: enemy.damage,
              lifetime: 2.3,
              color: VFX_PALETTE.solarGold,
            }),
          );
        }
      }
      audio?.playSfx('projectile_fire', 0.78, 0.06);
      break;
    }

    case 'gilded_templar': {
      enemy.vel.x = enemy.telegraphDir.x * (aux.comboSubStep === 0 ? 180 : 240);
      enemy.vel.y = enemy.telegraphDir.y * (aux.comboSubStep === 0 ? 180 : 240);
      vfx?.spawnSlashTrail({
        pos: enemy.pos,
        angle,
        arcSpan: aux.comboSubStep === 0 ? Math.PI * 0.95 : Math.PI * 0.55,
        radius: 102,
        color: VFX_PALETTE.solarGold,
        glowColor: VFX_PALETTE.emberVermilion,
        duration: 0.25,
        mirror: aux.comboSubStep === 1,
      });

      // Beat 2 launches a forward solar arc wave!
      if (aux.comboSubStep === 1) {
        projectiles.push(
          createProjectile({
            owner: 'enemy',
            kind: 'arc_wave',
            pos: {
              x: enemy.pos.x + Math.cos(angle) * 32,
              y: enemy.pos.y + Math.sin(angle) * 32,
            },
            vel: { x: Math.cos(angle) * 340, y: Math.sin(angle) * 340 },
            radius: 16,
            damage: Math.round(enemy.damage * 0.9),
            lifetime: 1.4,
            color: VFX_PALETTE.solarGold,
            piercing: false,
          }),
        );
      }
      audio?.playSfx(aux.comboSubStep === 0 ? 'slash_2' : 'heavy_slash', 0.85, 0.06);
      break;
    }
  }
}

function updateEnemyActiveAttack(
  enemy: EnemyState,
  aux: EnemyAuxData,
  player: PlayerState,
  enemies: EnemyState[],
  boss: BossState | null,
  _projectiles: Projectile[],
  relicRuntime: RelicRuntimeState,
  dt: number,
  vfx?: VFXManager,
  audio?: IAudioEngine,
): { playerDamage: number; parried: boolean } {
  if (!player.alive || aux.attackDidHit) {
    enemy.vel.x *= Math.exp(-5 * dt);
    enemy.vel.y *= Math.exp(-5 * dt);
    return { playerDamage: 0, parried: false };
  }

  const angle = Math.atan2(enemy.telegraphDir.y, enemy.telegraphDir.x);
  let hitDetected = false;
  let parryable = true;
  let attackDmg = enemy.damage;
  let sourcePos: Vec2 = enemy.pos;

  switch (enemy.kind) {
    case 'cinder_automaton':
      hitDetected = arcIntersectsCircle(
        enemy.pos,
        angle,
        Math.PI * 0.8,
        84,
        player.pos,
        player.radius,
      );
      break;

    case 'gear_hound':
      hitDetected =
        Math.hypot(player.pos.x - enemy.pos.x, player.pos.y - enemy.pos.y) <=
        enemy.radius + player.radius + 14;
      break;

    case 'aqueduct_lancer':
      if (aux.attackVariant === 0) {
        hitDetected =
          Math.hypot(player.pos.x - enemy.pos.x, player.pos.y - enemy.pos.y) <=
          enemy.radius + player.radius + 18;
      }
      break;

    case 'shielded_sentinel':
      hitDetected = arcIntersectsCircle(
        enemy.pos,
        angle,
        Math.PI * 0.68,
        78,
        player.pos,
        player.radius,
      );
      break;

    case 'ember_mortar':
      parryable = false;
      sourcePos = aux.targetPos;
      hitDetected =
        Math.hypot(player.pos.x - aux.targetPos.x, player.pos.y - aux.targetPos.y) <=
        78 + player.radius * 0.6;
      break;

    case 'rift_stalker':
      hitDetected = arcIntersectsCircle(
        enemy.pos,
        angle,
        Math.PI * 0.85,
        74,
        player.pos,
        player.radius,
      );
      break;

    case 'gilded_templar':
      attackDmg = aux.comboSubStep === 1 ? Math.round(enemy.damage * 1.15) : enemy.damage;
      hitDetected = arcIntersectsCircle(
        enemy.pos,
        angle,
        aux.comboSubStep === 0 ? Math.PI * 0.92 : Math.PI * 0.62,
        106,
        player.pos,
        player.radius,
      );
      break;

    case 'chronomancer_acolyte':
    case 'pendulum_drone':
    case 'eclipse_turret':
      // Ranged archetypes deal damage via projectiles
      break;
  }

  enemy.vel.x *= Math.exp(-5 * dt);
  enemy.vel.y *= Math.exp(-5 * dt);

  if (!hitDetected) {
    return { playerDamage: 0, parried: false };
  }

  aux.attackDidHit = true;
  const dmgRes = applyPlayerDamage(player, attackDmg, sourcePos, relicRuntime, {
    parryable,
    attackerEnemy: enemy,
    enemies,
    boss,
    vfx,
    audio,
    knockback: enemy.kind === 'cinder_automaton' || enemy.kind === 'shielded_sentinel' ? 230 : 160,
  });

  return {
    playerDamage: dmgRes.damageTaken,
    parried: dmgRes.parried,
  };
}

function applyEnemySeparation(enemies: EnemyState[], dt: number): void {
  const count = enemies.length;
  for (let i = 0; i < count; i += 1) {
    const a = enemies[i];
    if (!a || a.state === 'dead' || a.hp <= 0 || a.stasisFactor < 0.25 || a.speed <= 0) continue;
    for (let j = i + 1; j < count; j += 1) {
      const b = enemies[j];
      if (!b || b.state === 'dead' || b.hp <= 0 || b.stasisFactor < 0.25) continue;
      const dx = a.pos.x - b.pos.x;
      const dy = a.pos.y - b.pos.y;
      const minDist = a.radius + b.radius + 6;
      const distSq = dx * dx + dy * dy;
      if (distSq > 0.001 && distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const push = ((minDist - dist) / minDist) * 140 * dt;
        const nx = dx / dist;
        const ny = dy / dist;
        a.pos.x += nx * push;
        a.pos.y += ny * push;
        if (b.speed > 0) {
          b.pos.x -= nx * push;
          b.pos.y -= ny * push;
        }
      }
    }
  }
}
