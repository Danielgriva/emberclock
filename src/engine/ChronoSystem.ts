import type {
  BossState,
  ChronoPath,
  EchoClone,
  EchoSnapshot,
  EnemyState,
  PlayerState,
  Projectile,
  Vec2,
} from '../types';
import { RELIC_BY_ID } from '../data/relics';
import {
  angleOf,
  arcIntersectsCircle,
  circleIntersectsCircle,
  clamp,
  distance,
  lerpVec2,
  normalize,
} from './Physics';

export interface ChronoSnapshot extends EchoSnapshot {
  aimAngle: number;
  comboStep: 0 | 1 | 2 | 3;
}

export interface EchoAnchor {
  pos: Vec2;
  facing: Vec2;
  hp: number;
  chrono: number;
  timestamp: number;
  remaining: number;
  maxDuration: number;
}

export interface EchoCloneRuntime extends EchoClone {
  recording: ChronoSnapshot[];
  elapsed: number;
  playbackDuration: number;
  lingerDuration: number;
  damagePerHit: number;
  detonateOnExpiry: boolean;
  detonationDamage: number;
  detonationRadius: number;
  slashRange: number;
  slashHalfAngle: number;
  pulseHitIds: Set<string>;
  lastSnapshotAttacking: boolean;
}

export interface StasisBubble {
  id: string;
  x: number;
  y: number;
  pos: Vec2;
  radius: number;
  lifetime: number;
  maxLifetime: number;
  remaining: number;
  maxDuration: number;
  slowFactor: number;
  owner: 'player' | 'boss';
  trappedProjectiles: number;
  damageMultiplier: number;
  storedDamageMap: Map<string, number>;
  capturedTargetIds: Set<string>;
}

export interface EchoRewindOptions {
  equippedRelics?: readonly string[];
  chronoPath?: ChronoPath;
  bladeDamage?: number;
  chronoCost?: number;
  cooldownSec?: number;
  bonusHealRatio?: number;
  echoDamageRatio?: number;
  echoDurationBonusSec?: number;
}

export interface EchoRewindResult {
  triggered: boolean;
  reason?: 'dead' | 'cooldown' | 'insufficient_chrono' | 'no_history';
  fromPos: Vec2;
  toPos: Vec2;
  healedHp: number;
  clone: EchoCloneRuntime | null;
}

export interface CastStasisOptions {
  equippedRelics?: readonly string[];
  chronoPath?: ChronoPath;
  stasisLensLevel?: number;
  radius?: number;
  durationSec?: number;
  damageMultiplier?: number;
  chronoCost?: number;
  cooldownSec?: number;
}

export interface ChronoUpdateContext {
  player: PlayerState;
  enemies: EnemyState[];
  boss: BossState | null;
  projectiles: Projectile[];
  equippedRelics?: readonly string[];
  chronoPath?: ChronoPath;
}

export type ChronoEvent =
  | {
      type: 'echo_anchor_set';
      pos: Vec2;
    }
  | {
      type: 'echo_rewind';
      fromPos: Vec2;
      toPos: Vec2;
      healedHp: number;
      cloneId: string;
    }
  | {
      type: 'echo_slash';
      cloneId: string;
      pos: Vec2;
      angle: number;
      radius: number;
    }
  | {
      type: 'echo_hit';
      cloneId: string;
      targetId: string;
      isBoss: boolean;
      pos: Vec2;
      damage: number;
      killed: boolean;
    }
  | {
      type: 'echo_detonation';
      cloneId: string;
      pos: Vec2;
      radius: number;
      damage: number;
      hitTargetIds: string[];
    }
  | {
      type: 'stasis_cast';
      fieldId: string;
      pos: Vec2;
      radius: number;
      duration: number;
      owner: 'player' | 'boss';
    }
  | {
      type: 'stasis_capture';
      fieldId: string;
      targetId: string;
      isBoss: boolean;
      pos: Vec2;
    }
  | {
      type: 'stasis_shatter';
      fieldId: string;
      pos: Vec2;
      radius: number;
      totalDetonatedDamage: number;
      hitTargets: Array<{ targetId: string; isBoss: boolean; pos: Vec2; damage: number; killed: boolean }>;
    }
  | {
      type: 'stasis_siphon_heal';
      pos: Vec2;
      healHp: number;
      restoreChrono: number;
    };

export const ECHO_SAMPLE_RATE_HZ = 30;
export const ECHO_SAMPLE_INTERVAL_SEC = 1 / ECHO_SAMPLE_RATE_HZ;
export const ECHO_BUFFER_DURATION_SEC = 3.0;
export const ECHO_BUFFER_CAPACITY = Math.round(ECHO_BUFFER_DURATION_SEC * ECHO_SAMPLE_RATE_HZ); // 90 samples
export const ECHO_REWIND_LOOKBACK_SEC = 2.5;
export const ECHO_DEFAULT_HEAL_RATIO = 0.6;
export const ECHO_INVULN_SEC = 0.45;
export const ECHO_DEFAULT_CHRONO_COST = 25;
export const ECHO_DEFAULT_COOLDOWN_SEC = 6.5;
export const ECHO_DEFAULT_LINGER_SEC = 1.4;

export const STASIS_DEFAULT_RADIUS = 125;
export const STASIS_DEFAULT_DURATION_SEC = 3.8;
export const STASIS_DEFAULT_CHRONO_COST = 30;
export const STASIS_DEFAULT_COOLDOWN_SEC = 7.5;
export const STASIS_DEFAULT_DAMAGE_MULT = 1.25;
export const STASIS_SHATTER_AOE_RADIUS = 115;
export const STASIS_SHATTER_AOE_RATIO = 0.45;
export const MAX_ACTIVE_PLAYER_STASIS_FIELDS = 3;
export const BOSS_STASIS_FACTOR = 0.2;
export const BOSS_STASIS_TIME_SCALE = 0.35;

function applyDamageToTarget(
  target: { hp: number; shield: number; hitFlashTimer: number },
  damage: number,
): { applied: number; killed: boolean } {
  if (target.hp <= 0 || damage <= 0) {
    return { applied: 0, killed: false };
  }
  let remaining = Math.max(1, Math.round(damage));
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, remaining);
    target.shield -= absorbed;
    remaining -= absorbed;
  }
  const actualHpDamage = Math.min(target.hp, remaining);
  target.hp = Math.max(0, target.hp - remaining);
  target.hitFlashTimer = Math.max(target.hitFlashTimer, 0.14);
  return {
    applied: Math.max(1, Math.round(damage)),
    killed: actualHpDamage > 0 && target.hp <= 0,
  };
}

/**
 * Manages Echo Rewind (3.0s @ 30Hz circular ring buffer, HP restoration, Echo Clone replay & detonation)
 * and Chrono Stasis (freezing bubbles, kinetic damage storage, and shatter AoE bursts).
 */
export class ChronoSystem {
  private readonly ringBuffer: Array<ChronoSnapshot | null>;
  private writeIndex = 0;
  private sampleCount = 0;
  private sampleAccumulator = 0;
  private clockSec = 0;
  private nextEntityUid = 1;

  private anchor: EchoAnchor | null = null;
  private clones: EchoCloneRuntime[] = [];
  private stasisFields: StasisBubble[] = [];
  private evictedStasisFields: StasisBubble[] = [];
  private readonly frozenTargetIds = new Set<string>();

  constructor() {
    this.ringBuffer = new Array<ChronoSnapshot | null>(ECHO_BUFFER_CAPACITY).fill(null);
  }

  public reset(): void {
    this.ringBuffer.fill(null);
    this.writeIndex = 0;
    this.sampleCount = 0;
    this.sampleAccumulator = 0;
    this.clockSec = 0;
    this.anchor = null;
    this.clones = [];
    this.stasisFields = [];
    this.evictedStasisFields = [];
    this.frozenTargetIds.clear();
  }

  public getClockSec(): number {
    return this.clockSec;
  }

  public getSampleCount(): number {
    return this.sampleCount;
  }

  public getEchoAnchor(): EchoAnchor | null {
    return this.anchor;
  }

  public clearEchoAnchor(): void {
    this.anchor = null;
  }

  public getEchoClones(): readonly EchoCloneRuntime[] {
    return this.clones;
  }

  public getStasisFields(): readonly StasisBubble[] {
    return this.stasisFields;
  }

  /**
   * Returns all recorded snapshots ordered chronologically (oldest -> newest).
   */
  public getHistorySnapshots(): ChronoSnapshot[] {
    if (this.sampleCount === 0) return [];
    const result: ChronoSnapshot[] = [];
    const startIdx =
      this.sampleCount < ECHO_BUFFER_CAPACITY
        ? 0
        : this.writeIndex;
    for (let i = 0; i < this.sampleCount; i++) {
      const snap = this.ringBuffer[(startIdx + i) % ECHO_BUFFER_CAPACITY];
      if (snap) result.push(snap);
    }
    return result;
  }

  /**
   * Returns the world position the player would rewind to if Echo Rewind were pressed right now.
   */
  public getRewindPreviewPos(): Vec2 | null {
    if (this.anchor) {
      return { x: this.anchor.pos.x, y: this.anchor.pos.y };
    }
    const targetSnap = this.findSnapshotAtLookback(ECHO_REWIND_LOOKBACK_SEC);
    if (!targetSnap) return null;
    return { x: targetSnap.pos.x, y: targetSnap.pos.y };
  }

  /**
   * Records a single snapshot of player state into the 3.0s @ 30Hz ring buffer.
   */
  public recordSnapshot(player: PlayerState, timestampSec: number = this.clockSec): void {
    const facingNorm = normalize(player.facing, { x: 1, y: 0 });
    const snap: ChronoSnapshot = {
      timestamp: timestampSec,
      pos: { x: player.pos.x, y: player.pos.y },
      facing: facingNorm,
      hp: player.hp,
      chrono: player.chrono,
      attacking: player.attackTimer > 0,
      dashing: player.dashTimer > 0,
      aimAngle: angleOf(facingNorm),
      comboStep: player.attackComboStep,
    };

    this.ringBuffer[this.writeIndex] = snap;
    this.writeIndex = (this.writeIndex + 1) % ECHO_BUFFER_CAPACITY;
    if (this.sampleCount < ECHO_BUFFER_CAPACITY) {
      this.sampleCount += 1;
    }
  }

  /**
   * Pins a manual Echo Anchor at the player's current position (useful for Ch3 dual-plate puzzles and tactical dives).
   */
  public setEchoAnchor(player: PlayerState, durationSec = 8.0): EchoAnchor {
    const facingNorm = normalize(player.facing, { x: 1, y: 0 });
    this.anchor = {
      pos: { x: player.pos.x, y: player.pos.y },
      facing: facingNorm,
      hp: player.hp,
      chrono: player.chrono,
      timestamp: this.clockSec,
      remaining: durationSec,
      maxDuration: durationSec,
    };
    return this.anchor;
  }

  /**
   * Rewinds the player to their pinned Echo Anchor or 2.5s ago, restores 60%+ of HP lost in that window,
   * grants 0.45s invulnerability, and spawns an active EchoClone that physically replays movement & slashes.
   */
  public triggerEchoRewind(
    player: PlayerState,
    options: EchoRewindOptions = {},
  ): EchoRewindResult {
    const fromPos: Vec2 = { x: player.pos.x, y: player.pos.y };

    if (!player.alive) {
      return { triggered: false, reason: 'dead', fromPos, toPos: fromPos, healedHp: 0, clone: null };
    }
    if (player.rewindCooldown > 0) {
      return { triggered: false, reason: 'cooldown', fromPos, toPos: fromPos, healedHp: 0, clone: null };
    }

    const chronoCost = options.chronoCost ?? ECHO_DEFAULT_CHRONO_COST;
    if (player.chrono < chronoCost) {
      return {
        triggered: false,
        reason: 'insufficient_chrono',
        fromPos,
        toPos: fromPos,
        healedHp: 0,
        clone: null,
      };
    }

    const history = this.getHistorySnapshots();
    const activeAnchor = this.anchor;
    const lookbackSnap = this.findSnapshotAtLookback(ECHO_REWIND_LOOKBACK_SEC);

    if (!activeAnchor && !lookbackSnap) {
      return { triggered: false, reason: 'no_history', fromPos, toPos: fromPos, healedHp: 0, clone: null };
    }

    const targetPos: Vec2 = activeAnchor
      ? { x: activeAnchor.pos.x, y: activeAnchor.pos.y }
      : { x: lookbackSnap!.pos.x, y: lookbackSnap!.pos.y };
    const targetFacing: Vec2 = activeAnchor
      ? { x: activeAnchor.facing.x, y: activeAnchor.facing.y }
      : { x: lookbackSnap!.facing.x, y: lookbackSnap!.facing.y };
    const targetHp = activeAnchor ? activeAnchor.hp : lookbackSnap!.hp;
    const sliceStartTime = activeAnchor ? activeAnchor.timestamp : lookbackSnap!.timestamp;

    const equippedRelics = options.equippedRelics ?? player.equippedRelics;
    const hasLoomThread = equippedRelics.includes('loom_thread');
    const hasEchoDetonator = equippedRelics.includes('echo_detonator');
    const chronoPath = options.chronoPath ?? 'weaver';

    // Build chronological replay slice from rewind target -> current player position
    const slice: ChronoSnapshot[] = history
      .filter((s) => s.timestamp >= sliceStartTime - 0.001)
      .map((s) => ({
        ...s,
        pos: { x: s.pos.x, y: s.pos.y },
        facing: { x: s.facing.x, y: s.facing.y },
      }));

    const currentFacing = normalize(player.facing, targetFacing);
    const currentSnap: ChronoSnapshot = {
      timestamp: this.clockSec,
      pos: { x: fromPos.x, y: fromPos.y },
      facing: currentFacing,
      hp: player.hp,
      chrono: player.chrono,
      attacking: player.attackTimer > 0,
      dashing: player.dashTimer > 0,
      aimAngle: angleOf(currentFacing),
      comboStep: player.attackComboStep,
    };

    if (slice.length === 0) {
      slice.push(
        {
          timestamp: sliceStartTime,
          pos: { x: targetPos.x, y: targetPos.y },
          facing: { x: targetFacing.x, y: targetFacing.y },
          hp: targetHp,
          chrono: player.chrono,
          attacking: false,
          dashing: false,
          aimAngle: angleOf(targetFacing),
          comboStep: 0,
        },
        currentSnap,
      );
    } else {
      slice.push(currentSnap);
    }

    // Restore player state
    player.pos.x = targetPos.x;
    player.pos.y = targetPos.y;
    player.facing.x = targetFacing.x;
    player.facing.y = targetFacing.y;
    player.vel.x = 0;
    player.vel.y = 0;

    // Restore 60% of HP lost during window (+15% on Weaver path + optional relic bonus)
    const hpLost = Math.max(0, targetHp - player.hp);
    const healRatio = clamp(
      ECHO_DEFAULT_HEAL_RATIO +
        (chronoPath === 'weaver' ? 0.15 : 0) +
        (options.bonusHealRatio ?? 0),
      0,
      1,
    );
    const healedHp = Math.round(hpLost * healRatio);
    player.hp = Math.min(player.maxHp, player.hp + healedHp);

    // Brief invulnerability + cooldown + energy spend
    player.invulnTimer = Math.max(player.invulnTimer, ECHO_INVULN_SEC);
    player.chrono = Math.max(0, player.chrono - chronoCost);
    const cooldownSec = options.cooldownSec ?? ECHO_DEFAULT_COOLDOWN_SEC;
    player.rewindCooldown = cooldownSec;
    player.echoCooldown = cooldownSec;
    player.echoesTriggered += 1;

    // Consume anchor if it was used
    this.anchor = null;

    // Compute Echo Clone combat parameters
    const baseBladeDamage = options.bladeDamage ?? 22 + player.upgrades.blade * 6;
    const loomMods = hasLoomThread ? RELIC_BY_ID['loom_thread']?.modifiers : undefined;
    const detMods = hasEchoDetonator ? RELIC_BY_ID['echo_detonator']?.modifiers : undefined;

    let echoDamageRatio = options.echoDamageRatio ?? (loomMods?.echoDamageRatio ?? 0.55);
    if (chronoPath === 'weaver' && options.echoDamageRatio === undefined) {
      echoDamageRatio += 0.15;
    }
    if (hasEchoDetonator) {
      echoDamageRatio *= 1.35;
    }

    const rawSpan = Math.max(
      0.35,
      slice[slice.length - 1].timestamp - slice[0].timestamp,
    );
    const playbackDuration = clamp(rawSpan, 0.35, ECHO_REWIND_LOOKBACK_SEC);
    const lingerDuration =
      ECHO_DEFAULT_LINGER_SEC +
      (loomMods?.echoDurationBonusSec ?? 0) +
      (options.echoDurationBonusSec ?? 0);
    const totalLifetime = playbackDuration + lingerDuration;

    const clone: EchoCloneRuntime = {
      id: `echo_${this.nextEntityUid++}`,
      pos: { x: slice[0].pos.x, y: slice[0].pos.y },
      facing: { x: slice[0].facing.x, y: slice[0].facing.y },
      radius: player.radius,
      lifetime: totalLifetime,
      maxLifetime: totalLifetime,
      recording: slice,
      playbackIndex: 0,
      active: true,
      attackPulseTimer: 0,
      holdsPlates: true,
      elapsed: 0,
      playbackDuration,
      lingerDuration,
      damagePerHit: Math.max(4, Math.round(baseBladeDamage * echoDamageRatio)),
      detonateOnExpiry: hasEchoDetonator,
      detonationDamage: detMods?.echoDetonationDamage ?? 65,
      detonationRadius: detMods?.echoDetonationRadius ?? 155,
      slashRange: 78,
      slashHalfAngle: Math.PI * 0.48,
      pulseHitIds: new Set<string>(),
      lastSnapshotAttacking: false,
    };

    // Keep at most 2 active clones simultaneously
    if (this.clones.length >= 2) {
      this.clones.shift();
    }
    this.clones.push(clone);

    return {
      triggered: true,
      fromPos,
      toPos: targetPos,
      healedHp,
      clone,
    };
  }

  /**
   * Casts a player Chrono Stasis bubble at `targetPos`.
   */
  public castStasisField(
    player: PlayerState,
    targetPos: Vec2,
    options: CastStasisOptions = {},
  ): StasisBubble | null {
    if (!player.alive || player.stasisCooldown > 0) {
      return null;
    }
    const chronoCost = options.chronoCost ?? STASIS_DEFAULT_CHRONO_COST;
    if (player.chrono < chronoCost) {
      return null;
    }

    const equippedRelics = options.equippedRelics ?? player.equippedRelics;
    const hasSolarLens = equippedRelics.includes('solar_lens');
    const solarMods = hasSolarLens ? RELIC_BY_ID['solar_lens']?.modifiers : undefined;
    const stasisLensLevel = options.stasisLensLevel ?? player.upgrades.stasisLens;
    const chronoPath = options.chronoPath ?? 'preserver';

    const radius =
      options.radius ??
      STASIS_DEFAULT_RADIUS * (solarMods?.stasisRadiusMult ?? 1);
    const duration =
      options.durationSec ??
      STASIS_DEFAULT_DURATION_SEC +
        (solarMods?.stasisDurationBonusSec ?? 0) +
        stasisLensLevel * 0.25 +
        (chronoPath === 'preserver' ? 0.5 : 0);
    const damageMultiplier =
      options.damageMultiplier ??
      STASIS_DEFAULT_DAMAGE_MULT +
        stasisLensLevel * 0.05 +
        (chronoPath === 'preserver' ? 0.15 : 0);

    player.chrono = Math.max(0, player.chrono - chronoCost);
    player.stasisCooldown = options.cooldownSec ?? STASIS_DEFAULT_COOLDOWN_SEC;

    // Limit max concurrent player bubbles (evict oldest and queue for clean kinetic detonation)
    const playerFields = this.stasisFields.filter((f) => f.owner === 'player');
    if (playerFields.length >= MAX_ACTIVE_PLAYER_STASIS_FIELDS) {
      const oldest = playerFields[0];
      this.stasisFields = this.stasisFields.filter((f) => f.id !== oldest.id);
      this.evictedStasisFields.push(oldest);
    }

    const bubble: StasisBubble = {
      id: `stasis_${this.nextEntityUid++}`,
      x: targetPos.x,
      y: targetPos.y,
      pos: { x: targetPos.x, y: targetPos.y },
      radius,
      lifetime: duration,
      maxLifetime: duration,
      remaining: duration,
      maxDuration: duration,
      slowFactor: 0.05,
      owner: 'player',
      trappedProjectiles: 0,
      damageMultiplier,
      storedDamageMap: new Map<string, number>(),
      capturedTargetIds: new Set<string>(),
    };

    this.stasisFields.push(bubble);
    return bubble;
  }

  /**
   * Spawns a boss-owned stasis/dilation hazard zone.
   */
  public addBossStasisField(
    pos: Vec2,
    radius: number,
    durationSec: number,
    slowFactor = 0.45,
  ): StasisBubble {
    const bubble: StasisBubble = {
      id: `boss_stasis_${this.nextEntityUid++}`,
      x: pos.x,
      y: pos.y,
      pos: { x: pos.x, y: pos.y },
      radius,
      lifetime: durationSec,
      maxLifetime: durationSec,
      remaining: durationSec,
      maxDuration: durationSec,
      slowFactor,
      owner: 'boss',
      trappedProjectiles: 0,
      damageMultiplier: 1,
      storedDamageMap: new Map<string, number>(),
      capturedTargetIds: new Set<string>(),
    };
    this.stasisFields.push(bubble);
    return bubble;
  }

  /**
   * Returns true if `pos` (with optional `entityRadius`) overlaps any active Stasis bubble.
   */
  public isPointInStasis(
    pos: Vec2,
    entityRadius = 0,
    owner: 'player' | 'boss' | 'any' = 'player',
  ): boolean {
    for (let i = 0; i < this.stasisFields.length; i++) {
      const f = this.stasisFields[i];
      if (owner !== 'any' && f.owner !== owner) continue;
      if (circleIntersectsCircle(pos, entityRadius, f.pos, f.radius)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns whether an enemy or boss ID is currently stasis-frozen inside a player bubble.
   */
  public isTargetFrozen(targetId: string): boolean {
    return this.frozenTargetIds.has(targetId);
  }

  /**
   * Returns the effective time scale (`slowFactor` inside a bubble, `1.0` outside).
   */
  public getStasisFactorAt(
    pos: Vec2,
    entityRadius = 0,
    owner: 'player' | 'boss' | 'any' = 'player',
  ): number {
    let factor = 1;
    for (let i = 0; i < this.stasisFields.length; i++) {
      const f = this.stasisFields[i];
      if (owner !== 'any' && f.owner !== owner) continue;
      if (circleIntersectsCircle(pos, entityRadius, f.pos, f.radius)) {
        factor = Math.min(factor, f.slowFactor);
      }
    }
    return factor;
  }

  /**
   * Returns the effective boss-owned stasis slow factor at `pos` (e.g. Sister Maren Undertow pools),
   * or `1.0` when outside all boss stasis pools.
   */
  public getBossStasisSlowFactor(pos: Vec2, entityRadius = 0): number {
    return this.getStasisFactorAt(pos, entityRadius, 'boss');
  }

  /**
   * Accumulates kinetic damage on a stasis-frozen target so it detonates with a bonus multiplier when shattered.
   */
  public recordStasisDamage(
    targetId: string,
    rawDamage: number,
    targetPos?: Vec2,
    targetRadius = 0,
  ): { stored: boolean; totalStored: number; fieldId: string | null } {
    if (rawDamage <= 0) {
      return { stored: false, totalStored: this.getStoredDamage(targetId), fieldId: null };
    }

    for (let i = 0; i < this.stasisFields.length; i++) {
      const field = this.stasisFields[i];
      if (field.owner !== 'player') continue;

      const insideById = field.capturedTargetIds.has(targetId);
      const insideByPos =
        targetPos !== undefined &&
        circleIntersectsCircle(targetPos, targetRadius, field.pos, field.radius);

      if (insideById || insideByPos) {
        field.capturedTargetIds.add(targetId);
        this.frozenTargetIds.add(targetId);
        const amplified = rawDamage * field.damageMultiplier;
        const prev = field.storedDamageMap.get(targetId) ?? 0;
        const next = prev + amplified;
        field.storedDamageMap.set(targetId, next);
        return { stored: true, totalStored: next, fieldId: field.id };
      }
    }

    return { stored: false, totalStored: 0, fieldId: null };
  }

  /**
   * Total kinetic damage currently stored on a target across all active player Stasis bubbles.
   */
  public getStoredDamage(targetId: string): number {
    let total = 0;
    for (let i = 0; i < this.stasisFields.length; i++) {
      const val = this.stasisFields[i].storedDamageMap.get(targetId);
      if (val !== undefined) total += val;
    }
    return total;
  }

  /**
   * Manually shatters all active player Stasis bubbles currently trapping `targetId`
   * (or overlapping `targetPos`), immediately detonating their stored kinetic damage.
   */
  public shatterTargetStasis(
    targetId: string,
    enemies: EnemyState[],
    boss: BossState | null,
    player?: PlayerState,
    equippedRelics?: readonly string[],
    targetPos?: Vec2,
    targetRadius = 0,
  ): ChronoEvent[] {
    const events: ChronoEvent[] = [];
    const remaining: StasisBubble[] = [];
    for (let i = 0; i < this.stasisFields.length; i++) {
      const f = this.stasisFields[i];
      const matchesTarget =
        f.owner === 'player' &&
        (f.capturedTargetIds.has(targetId) ||
          f.storedDamageMap.has(targetId) ||
          (targetPos !== undefined &&
            circleIntersectsCircle(targetPos, targetRadius, f.pos, f.radius)));
      if (matchesTarget) {
        events.push(...this.detonateStasisField(f, enemies, boss, player, equippedRelics));
      } else {
        remaining.push(f);
      }
    }
    this.stasisFields = remaining;
    return events;
  }

  /**
   * Manually shatters a specific Stasis bubble, detonating all stored kinetic damage in an AoE burst.
   */
  public shatterStasisField(
    fieldId: string,
    enemies: EnemyState[],
    boss: BossState | null,
    player?: PlayerState,
    equippedRelics?: readonly string[],
  ): ChronoEvent[] {
    const idx = this.stasisFields.findIndex((f) => f.id === fieldId);
    if (idx === -1) return [];
    const [field] = this.stasisFields.splice(idx, 1);
    return this.detonateStasisField(field, enemies, boss, player, equippedRelics);
  }

  /**
   * Manually shatters all active player Stasis bubbles.
   */
  public shatterAllPlayerFields(
    enemies: EnemyState[],
    boss: BossState | null,
    player?: PlayerState,
    equippedRelics?: readonly string[],
  ): ChronoEvent[] {
    const events: ChronoEvent[] = [];
    const remaining: StasisBubble[] = [];
    for (let i = 0; i < this.stasisFields.length; i++) {
      const f = this.stasisFields[i];
      if (f.owner === 'player') {
        events.push(...this.detonateStasisField(f, enemies, boss, player, equippedRelics));
      } else {
        remaining.push(f);
      }
    }
    this.stasisFields = remaining;
    return events;
  }

  /**
   * Advances Echo snapshot recording (30Hz), Echo Clone replay & combat, and Chrono Stasis bubbles.
   * Returns structured ChronoEvents so GameController can trigger Audio, VFX, and floating damage numbers.
   */
  public update(dt: number, context: ChronoUpdateContext): ChronoEvent[] {
    const clampedDt = Math.max(0, Math.min(dt, 0.1));
    this.clockSec += clampedDt;
    const events: ChronoEvent[] = [];

    const { player, enemies, boss, projectiles } = context;
    const equippedRelics = context.equippedRelics ?? player.equippedRelics;

    // 1. Record 30Hz circular ring buffer snapshot
    this.sampleAccumulator += clampedDt;
    if (this.sampleCount === 0 && player.alive) {
      this.recordSnapshot(player, this.clockSec);
      this.sampleAccumulator = 0;
    } else if (this.sampleAccumulator >= ECHO_SAMPLE_INTERVAL_SEC && player.alive) {
      this.recordSnapshot(player, this.clockSec);
      this.sampleAccumulator %= ECHO_SAMPLE_INTERVAL_SEC;
    }

    // 2. Tick Echo Anchor expiration
    if (this.anchor) {
      this.anchor.remaining -= clampedDt;
      if (this.anchor.remaining <= 0) {
        this.anchor = null;
      }
    }

    // 3. Update active Echo Clones (replay movement, execute slashes, detonate on expiry)
    const survivingClones: EchoCloneRuntime[] = [];
    for (let i = 0; i < this.clones.length; i++) {
      const clone = this.clones[i];
      this.updateEchoClone(clone, clampedDt, enemies, boss, events);
      if (clone.active && clone.lifetime > 0) {
        survivingClones.push(clone);
      }
    }
    this.clones = survivingClones;

    // 4. Update active Chrono Stasis bubbles
    this.frozenTargetIds.clear();
    // Reset stasis factors before re-applying active bubbles
    for (let i = 0; i < enemies.length; i++) {
      enemies[i].stasisFactor = 1;
      if (enemies[i].state === 'frozen' && enemies[i].hp > 0) {
        enemies[i].state = 'chase';
      }
    }
    if (boss) {
      boss.stasisFactor = 1;
    }
    for (let i = 0; i < projectiles.length; i++) {
      projectiles[i].stasisFactor = 1;
    }

    // Drain any player Stasis bubbles evicted by exceeding MAX_ACTIVE_PLAYER_STASIS_FIELDS
    if (this.evictedStasisFields.length > 0) {
      const evicted = this.evictedStasisFields.splice(0, this.evictedStasisFields.length);
      for (let i = 0; i < evicted.length; i++) {
        events.push(
          ...this.detonateStasisField(evicted[i], enemies, boss, player, equippedRelics),
        );
      }
    }

    const survivingFields: StasisBubble[] = [];
    for (let i = 0; i < this.stasisFields.length; i++) {
      const field = this.stasisFields[i];
      field.lifetime -= clampedDt;
      field.remaining = Math.max(0, field.lifetime);
      field.x = field.pos.x;
      field.y = field.pos.y;

      if (field.lifetime <= 0) {
        if (field.owner === 'player') {
          events.push(
            ...this.detonateStasisField(field, enemies, boss, player, equippedRelics),
          );
        }
        continue;
      }

      if (field.owner === 'player') {
        this.applyPlayerStasisField(field, player, enemies, boss, projectiles, events);
      }

      survivingFields.push(field);
    }
    this.stasisFields = survivingFields;

    return events;
  }

  // =========================================================================
  // Internal helpers
  // =========================================================================

  private findSnapshotAtLookback(lookbackSec: number): ChronoSnapshot | null {
    const history = this.getHistorySnapshots();
    if (history.length === 0) return null;
    const targetTime = this.clockSec - lookbackSec;
    let best = history[0];
    let bestDelta = Math.abs(best.timestamp - targetTime);
    for (let i = 1; i < history.length; i++) {
      const delta = Math.abs(history[i].timestamp - targetTime);
      if (delta < bestDelta) {
        best = history[i];
        bestDelta = delta;
      }
    }
    return best;
  }

  private updateEchoClone(
    clone: EchoCloneRuntime,
    dt: number,
    enemies: EnemyState[],
    boss: BossState | null,
    events: ChronoEvent[],
  ): void {
    clone.elapsed += dt;
    clone.lifetime = Math.max(0, clone.maxLifetime - clone.elapsed);

    if (clone.attackPulseTimer > 0) {
      clone.attackPulseTimer = Math.max(0, clone.attackPulseTimer - dt);
    }

    // Interpolate clone pose along recorded path
    const rec = clone.recording;
    if (rec.length === 1) {
      clone.pos.x = rec[0].pos.x;
      clone.pos.y = rec[0].pos.y;
      clone.facing.x = rec[0].facing.x;
      clone.facing.y = rec[0].facing.y;
      clone.playbackIndex = 0;
    } else if (rec.length > 1) {
      const progress = clamp(clone.elapsed / Math.max(0.05, clone.playbackDuration), 0, 1);
      const floatIdx = progress * (rec.length - 1);
      const idxA = Math.min(rec.length - 1, Math.floor(floatIdx));
      const idxB = Math.min(rec.length - 1, idxA + 1);
      const t = floatIdx - idxA;

      const interpPos = lerpVec2(rec[idxA].pos, rec[idxB].pos, t);
      clone.pos.x = interpPos.x;
      clone.pos.y = interpPos.y;
      clone.facing.x = rec[idxB].facing.x;
      clone.facing.y = rec[idxB].facing.y;
      clone.playbackIndex = idxA;

      const snap = rec[idxB];
      const shouldPulseSlash =
        progress < 1 &&
        snap.attacking &&
        (!clone.lastSnapshotAttacking || clone.attackPulseTimer <= 0);
      clone.lastSnapshotAttacking = snap.attacking;

      if (shouldPulseSlash) {
        this.executeEchoSlash(clone, enemies, boss, events);
      }
    }

    // Expiry & optional Paradox Detonator explosion
    if (clone.lifetime <= 0) {
      clone.active = false;
      if (clone.detonateOnExpiry) {
        this.detonateEchoClone(clone, enemies, boss, events);
      }
    }
  }

  private executeEchoSlash(
    clone: EchoCloneRuntime,
    enemies: EnemyState[],
    boss: BossState | null,
    events: ChronoEvent[],
  ): void {
    clone.attackPulseTimer = 0.36;
    clone.pulseHitIds.clear();
    const angle = angleOf(clone.facing);

    events.push({
      type: 'echo_slash',
      cloneId: clone.id,
      pos: { x: clone.pos.x, y: clone.pos.y },
      angle,
      radius: clone.slashRange,
    });

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (enemy.hp <= 0 || enemy.state === 'dead' || clone.pulseHitIds.has(enemy.id)) {
        continue;
      }
      if (
        arcIntersectsCircle(
          clone.pos,
          angle,
          clone.slashHalfAngle,
          clone.slashRange,
          enemy.pos,
          enemy.radius,
        )
      ) {
        clone.pulseHitIds.add(enemy.id);
        const stored = this.recordStasisDamage(enemy.id, clone.damagePerHit, enemy.pos, enemy.radius);
        const dmg = stored.stored ? Math.max(1, Math.round(clone.damagePerHit * 0.25)) : clone.damagePerHit;
        const result = applyDamageToTarget(enemy, dmg);
        if (result.killed) {
          enemy.state = 'dead';
        }
        events.push({
          type: 'echo_hit',
          cloneId: clone.id,
          targetId: enemy.id,
          isBoss: false,
          pos: { x: enemy.pos.x, y: enemy.pos.y },
          damage: result.applied,
          killed: result.killed,
        });
      }
    }

    if (
      boss &&
      boss.hp > 0 &&
      boss.state !== 'defeated' &&
      boss.state !== 'phase_shift' &&
      !clone.pulseHitIds.has(boss.id)
    ) {
      if (
        arcIntersectsCircle(
          clone.pos,
          angle,
          clone.slashHalfAngle,
          clone.slashRange,
          boss.pos,
          boss.radius,
        )
      ) {
        clone.pulseHitIds.add(boss.id);
        const stored = this.recordStasisDamage(boss.id, clone.damagePerHit, boss.pos, boss.radius);
        const dmg = stored.stored ? Math.max(1, Math.round(clone.damagePerHit * 0.4)) : clone.damagePerHit;
        const result = applyDamageToTarget(boss, dmg);
        events.push({
          type: 'echo_hit',
          cloneId: clone.id,
          targetId: boss.id,
          isBoss: true,
          pos: { x: boss.pos.x, y: boss.pos.y },
          damage: result.applied,
          killed: result.killed,
        });
      }
    }
  }

  private detonateEchoClone(
    clone: EchoCloneRuntime,
    enemies: EnemyState[],
    boss: BossState | null,
    events: ChronoEvent[],
  ): void {
    const hitTargetIds: string[] = [];

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (enemy.hp <= 0 || enemy.state === 'dead') continue;
      if (circleIntersectsCircle(clone.pos, clone.detonationRadius, enemy.pos, enemy.radius)) {
        const result = applyDamageToTarget(enemy, clone.detonationDamage);
        if (result.killed) enemy.state = 'dead';
        hitTargetIds.push(enemy.id);
        events.push({
          type: 'echo_hit',
          cloneId: clone.id,
          targetId: enemy.id,
          isBoss: false,
          pos: { x: enemy.pos.x, y: enemy.pos.y },
          damage: result.applied,
          killed: result.killed,
        });
      }
    }

    if (
      boss &&
      boss.hp > 0 &&
      boss.state !== 'defeated' &&
      boss.state !== 'phase_shift' &&
      circleIntersectsCircle(clone.pos, clone.detonationRadius, boss.pos, boss.radius)
    ) {
      const result = applyDamageToTarget(boss, clone.detonationDamage);
      hitTargetIds.push(boss.id);
      events.push({
        type: 'echo_hit',
        cloneId: clone.id,
        targetId: boss.id,
        isBoss: true,
        pos: { x: boss.pos.x, y: boss.pos.y },
        damage: result.applied,
        killed: result.killed,
      });
    }

    events.push({
      type: 'echo_detonation',
      cloneId: clone.id,
      pos: { x: clone.pos.x, y: clone.pos.y },
      radius: clone.detonationRadius,
      damage: clone.detonationDamage,
      hitTargetIds,
    });
  }

  private applyPlayerStasisField(
    field: StasisBubble,
    player: PlayerState,
    enemies: EnemyState[],
    boss: BossState | null,
    projectiles: Projectile[],
    events: ChronoEvent[],
  ): void {
    let trappedProjCount = 0;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (enemy.hp <= 0 || enemy.state === 'dead') continue;
      if (circleIntersectsCircle(field.pos, field.radius, enemy.pos, enemy.radius)) {
        enemy.stasisFactor = Math.min(enemy.stasisFactor, field.slowFactor);
        enemy.state = 'frozen';
        this.frozenTargetIds.add(enemy.id);
        if (!field.capturedTargetIds.has(enemy.id)) {
          field.capturedTargetIds.add(enemy.id);
          player.stasisCaptures += 1;
          events.push({
            type: 'stasis_capture',
            fieldId: field.id,
            targetId: enemy.id,
            isBoss: false,
            pos: { x: enemy.pos.x, y: enemy.pos.y },
          });
        }
      }
    }

    if (
      boss &&
      boss.hp > 0 &&
      boss.state !== 'defeated' &&
      circleIntersectsCircle(field.pos, field.radius, boss.pos, boss.radius)
    ) {
      // Keep boss.stasisFactor <= 0.20 so all < 0.25 kinetic-stacking & Vulkan Core-Interrupt checks pass;
      // BossAI smoothly applies BOSS_STASIS_TIME_SCALE (0.35) resistance to boss movement & timers.
      boss.stasisFactor = Math.min(boss.stasisFactor, BOSS_STASIS_FACTOR);
      this.frozenTargetIds.add(boss.id);
      if (!field.capturedTargetIds.has(boss.id)) {
        field.capturedTargetIds.add(boss.id);
        player.stasisCaptures += 1;
        events.push({
          type: 'stasis_capture',
          fieldId: field.id,
          targetId: boss.id,
          isBoss: true,
          pos: { x: boss.pos.x, y: boss.pos.y },
        });
      }
    }

    for (let i = 0; i < projectiles.length; i++) {
      const proj = projectiles[i];
      if (proj.owner === 'player' || proj.owner === 'echo' || proj.parried) continue;
      if (circleIntersectsCircle(field.pos, field.radius, proj.pos, proj.radius)) {
        proj.stasisFactor = Math.min(proj.stasisFactor, 0.04);
        trappedProjCount += 1;
      }
    }

    field.trappedProjectiles = trappedProjCount;
  }

  private detonateStasisField(
    field: StasisBubble,
    enemies: EnemyState[],
    boss: BossState | null,
    player?: PlayerState,
    equippedRelics?: readonly string[],
  ): ChronoEvent[] {
    const events: ChronoEvent[] = [];
    const hitTargets: Array<{
      targetId: string;
      isBoss: boolean;
      pos: Vec2;
      damage: number;
      killed: boolean;
    }> = [];
    let totalDetonatedDamage = 0;
    let killsFromShatter = 0;

    // Collect splash bursts around each stored-damage epicenter
    const splashCenters: Array<{ sourceId: string; pos: Vec2; splashDamage: number }> = [];

    for (const [targetId, rawStored] of field.storedDamageMap.entries()) {
      const directDamage = Math.round(rawStored);
      if (directDamage <= 0) continue;

      const enemy = enemies.find((e) => e.id === targetId && e.hp > 0 && e.state !== 'dead');
      if (enemy) {
        if (enemy.kind === 'shielded_sentinel' && enemy.shield > 0) {
          enemy.shield = 0;
        }
        const res = applyDamageToTarget(enemy, directDamage);
        if (res.killed) {
          enemy.state = 'dead';
          killsFromShatter += 1;
        } else {
          enemy.staggerTimer = Math.max(enemy.staggerTimer, 0.75);
          enemy.state = 'staggered';
        }
        totalDetonatedDamage += res.applied;
        hitTargets.push({
          targetId: enemy.id,
          isBoss: false,
          pos: { x: enemy.pos.x, y: enemy.pos.y },
          damage: res.applied,
          killed: res.killed,
        });
        splashCenters.push({
          sourceId: enemy.id,
          pos: { x: enemy.pos.x, y: enemy.pos.y },
          splashDamage: Math.max(8, Math.round(directDamage * STASIS_SHATTER_AOE_RATIO)),
        });
        continue;
      }

      if (
        boss &&
        boss.id === targetId &&
        boss.hp > 0 &&
        boss.state !== 'defeated' &&
        boss.state !== 'phase_shift'
      ) {
        const res = applyDamageToTarget(boss, directDamage);
        if (res.killed) killsFromShatter += 1;
        totalDetonatedDamage += res.applied;
        hitTargets.push({
          targetId: boss.id,
          isBoss: true,
          pos: { x: boss.pos.x, y: boss.pos.y },
          damage: res.applied,
          killed: res.killed,
        });
        splashCenters.push({
          sourceId: boss.id,
          pos: { x: boss.pos.x, y: boss.pos.y },
          splashDamage: Math.max(8, Math.round(directDamage * STASIS_SHATTER_AOE_RATIO)),
        });
      }
    }

    // Apply AoE kinetic shatter splash to nearby enemies
    for (let s = 0; s < splashCenters.length; s++) {
      const burst = splashCenters[s];
      for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.id === burst.sourceId || enemy.hp <= 0 || enemy.state === 'dead') continue;
        if (distance(burst.pos, enemy.pos) <= STASIS_SHATTER_AOE_RADIUS + enemy.radius) {
          const res = applyDamageToTarget(enemy, burst.splashDamage);
          if (res.killed) {
            enemy.state = 'dead';
            killsFromShatter += 1;
          }
          totalDetonatedDamage += res.applied;
          hitTargets.push({
            targetId: enemy.id,
            isBoss: false,
            pos: { x: enemy.pos.x, y: enemy.pos.y },
            damage: res.applied,
            killed: res.killed,
          });
        }
      }
    }

    events.push({
      type: 'stasis_shatter',
      fieldId: field.id,
      pos: { x: field.pos.x, y: field.pos.y },
      radius: field.radius,
      totalDetonatedDamage,
      hitTargets,
    });

    // Clepsydra Siphon relic healing on stasis shatter / kill
    if (player && player.alive) {
      const relics = equippedRelics ?? player.equippedRelics;
      if (relics.includes('stasis_siphon') && (killsFromShatter > 0 || totalDetonatedDamage > 0)) {
        const siphonMods = RELIC_BY_ID['stasis_siphon']?.modifiers;
        const procs = Math.max(1, killsFromShatter);
        const healHp = (siphonMods?.stasisShatterHealHp ?? 14) * procs;
        const restoreChrono = (siphonMods?.stasisShatterChrono ?? 15) * procs;
        player.hp = Math.min(player.maxHp, player.hp + healHp);
        player.chrono = Math.min(player.maxChrono, player.chrono + restoreChrono);
        events.push({
          type: 'stasis_siphon_heal',
          pos: { x: player.pos.x, y: player.pos.y },
          healHp,
          restoreChrono,
        });
      }
    }

    return events;
  }
}
