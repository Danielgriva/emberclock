import type {
  EchoClone,
  PlayerState,
  PuzzleProp,
  Rect,
  StasisField,
  Vec2,
} from '../types';
import type { ChapterPropSpec } from '../data/chapters';
import {
  circleIntersectsCircle,
  circleIntersectsRect,
  clamp,
  distance,
  normalize,
  segmentIntersectsCircle,
} from './Physics';

export interface InteractPrompt {
  propId: string;
  kind: 'shrine' | 'anvil';
  label: string;
  pos: Vec2;
  keyHint: string;
}

export type PuzzleEvent =
  | {
      type: 'plate_pressed';
      propId: string;
      pos: Vec2;
      activatedBy: 'player' | 'echo' | 'both';
    }
  | {
      type: 'plate_released';
      propId: string;
      pos: Vec2;
    }
  | {
      type: 'gear_locked';
      propId: string;
      pos: Vec2;
      lockDurationSec: number;
    }
  | {
      type: 'gear_unlocked';
      propId: string;
      pos: Vec2;
    }
  | {
      type: 'gate_opened';
      propId: string;
      pos: Vec2;
      label: string;
    }
  | {
      type: 'gate_closed';
      propId: string;
      pos: Vec2;
      label: string;
    }
  | {
      type: 'hazard_hit';
      propId: string;
      hazardKind: 'hazard_lava' | 'hazard_pendulum';
      pos: Vec2;
      damage: number;
      knockbackDir: Vec2;
    }
  | {
      type: 'interact_prompt';
      prompt: InteractPrompt;
    }
  | {
      type: 'shrine_activated';
      propId: string;
      pos: Vec2;
      label: string;
      sceneId?: string;
      unlockNodeId?: string;
      rewardShards: number;
      healAmount: number;
    }
  | {
      type: 'anvil_opened';
      propId: string;
      pos: Vec2;
      label: string;
    };

export interface PuzzleUpdateContext {
  player: PlayerState;
  echoClones: readonly EchoClone[];
  stasisFields: readonly StasisField[];
  extraStasisLockSec?: number;
}

const GEAR_SPIN_SPEED_RAD = 2.6;
const GATE_ANIM_SPEED = 2.4;
const PLATE_ANIM_SPEED = 6.0;
const INTERACT_RANGE_PADDING = 56;
const LAVA_TICK_INTERVAL_SEC = 0.65;
const PENDULUM_HIT_COOLDOWN_SEC = 0.7;
export const PENDULUM_HEAD_RADIUS = 22;
export const PENDULUM_MAX_SWING_RAD = 1.25;
const SHRINE_REWARD_SHARDS = 45;
const SHRINE_HEAL_AMOUNT = 28;

/**
 * Converts static ChapterPropSpec definitions from `src/data/chapters.ts` into live runtime PuzzleProp objects.
 */
export function createPuzzlePropsFromChapter(
  chapterProps: readonly ChapterPropSpec[],
): PuzzleProp[] {
  return chapterProps.map((cp): PuzzleProp => {
    const isPendulum = cp.kind === 'hazard_pendulum';
    const centerPos: Vec2 = isPendulum
      ? { x: cp.x, y: cp.y }
      : { x: cp.x + cp.w * 0.5, y: cp.y + cp.h * 0.5 };

    const radius = Math.max(cp.w, cp.h) * 0.5;
    const metadata: Record<string, string | number | boolean> = {
      stasisFrozen: false,
      latchOpen: true,
    };

    if (cp.requireAllLinks !== undefined) metadata.requireAllLinks = cp.requireAllLinks;
    if (cp.stasisLockSec !== undefined) metadata.stasisLockSec = cp.stasisLockSec;
    if (cp.sceneId !== undefined) metadata.sceneId = cp.sceneId;
    if (cp.unlockNodeId !== undefined) metadata.unlockNodeId = cp.unlockNodeId;
    if (cp.swingRadius !== undefined) metadata.swingRadius = cp.swingRadius;
    if (cp.periodMs !== undefined) metadata.periodMs = cp.periodMs;
    if (cp.phaseOffset !== undefined) metadata.phaseOffset = cp.phaseOffset;

    const initialSwingAngle =
      isPendulum && cp.phaseOffset !== undefined
        ? Math.sin(cp.phaseOffset) * PENDULUM_MAX_SWING_RAD
        : 0;

    return {
      id: cp.id,
      kind: cp.kind,
      pos: centerPos,
      size: { x: cp.w, y: cp.h },
      radius,
      active: false,
      activatedBy: 'none',
      progress: 0,
      timer: 0,
      linkedIds: cp.linkedIds ? [...cp.linkedIds] : [],
      locked: false,
      interacted: false,
      label: cp.label,
      rotation: isPendulum ? initialSwingAngle : 0,
      swingAngle: initialSwingAngle,
      damage: cp.damage ?? (cp.kind === 'hazard_lava' ? 12 : cp.kind === 'hazard_pendulum' ? 18 : 0),
      metadata,
    };
  });
}

/**
 * Returns the world-space axis-aligned bounding box of a PuzzleProp centered at `prop.pos`.
 */
export function getPropRect(prop: PuzzleProp): Rect {
  return {
    x: prop.pos.x - prop.size.x * 0.5,
    y: prop.pos.y - prop.size.y * 0.5,
    w: prop.size.x,
    h: prop.size.y,
  };
}

/**
 * Computes a world-space point along a `hazard_pendulum` elliptical sweep arc for a given `swingAngle`.
 */
export function getPendulumArcPoint(prop: PuzzleProp, swingAngle: number): Vec2 {
  const swingRadius =
    typeof prop.metadata?.swingRadius === 'number' ? prop.metadata.swingRadius : 140;
  // Swing horizontally & vertically in an arc around the pivot so it sweeps across the corridor
  return {
    x: prop.pos.x + Math.sin(swingAngle) * swingRadius * 0.45,
    y: prop.pos.y + Math.cos(swingAngle) * swingRadius,
  };
}

/**
 * Computes the current world position of a sweeping `hazard_pendulum` blade head.
 */
export function getPendulumHeadPos(prop: PuzzleProp): Vec2 {
  return getPendulumArcPoint(prop, prop.swingAngle);
}

/**
 * Manages interactive chapter props: pressure plates (player & Echo Clone), chrono gears (frozen by Stasis),
 * linked sliding gates, lore shrines, forge anvils, braziers, lava hazards, and sweeping pendulums.
 */
export class PuzzleSystem {
  private props: PuzzleProp[] = [];
  private readonly hazardCooldowns = new Map<string, number>();
  private activePrompt: InteractPrompt | null = null;

  constructor(initialProps: PuzzleProp[] = []) {
    this.props = initialProps;
  }

  public loadChapterProps(chapterProps: readonly ChapterPropSpec[]): PuzzleProp[] {
    this.props = createPuzzlePropsFromChapter(chapterProps);
    this.hazardCooldowns.clear();
    this.activePrompt = null;
    return this.props;
  }

  public setProps(props: PuzzleProp[]): void {
    this.props = props;
    this.hazardCooldowns.clear();
    this.activePrompt = null;
  }

  public getProps(): PuzzleProp[] {
    return this.props;
  }

  public getPropById(id: string): PuzzleProp | undefined {
    return this.props.find((p) => p.id === id);
  }

  public getActiveInteractPrompt(): InteractPrompt | null {
    return this.activePrompt;
  }

  /**
   * Returns world AABB colliders for all currently closed gates so movement & projectiles collide with them.
   */
  public getSolidGateRects(): Rect[] {
    const rects: Rect[] = [];
    for (let i = 0; i < this.props.length; i++) {
      const prop = this.props[i];
      if (prop.kind === 'gate' && !prop.active && prop.progress < 0.75) {
        rects.push(getPropRect(prop));
      }
    }
    return rects;
  }

  /**
   * Executes interaction when the player presses [F] near a Lore Shrine or Forge Anvil.
   */
  public tryInteract(player: PlayerState): PuzzleEvent | null {
    if (!player.alive) return null;
    const nearest = this.findNearestInteractable(player);
    if (!nearest) return null;

    if (nearest.kind === 'shrine') {
      if (nearest.interacted) return null;
      nearest.interacted = true;
      nearest.active = true;
      nearest.progress = 1;
      return {
        type: 'shrine_activated',
        propId: nearest.id,
        pos: { x: nearest.pos.x, y: nearest.pos.y },
        label: nearest.label ?? 'Lore Shrine',
        sceneId: typeof nearest.metadata?.sceneId === 'string' ? nearest.metadata.sceneId : undefined,
        unlockNodeId:
          typeof nearest.metadata?.unlockNodeId === 'string'
            ? nearest.metadata.unlockNodeId
            : undefined,
        rewardShards: SHRINE_REWARD_SHARDS,
        healAmount: SHRINE_HEAL_AMOUNT,
      };
    }

    if (nearest.kind === 'anvil') {
      nearest.interacted = true;
      nearest.active = true;
      return {
        type: 'anvil_opened',
        propId: nearest.id,
        pos: { x: nearest.pos.x, y: nearest.pos.y },
        label: nearest.label ?? 'Forge Anvil',
      };
    }

    return null;
  }

  /**
   * Advances all chapter props and returns emitted PuzzleEvents for Audio, VFX, and damage handling.
   */
  public update(dt: number, context: PuzzleUpdateContext): PuzzleEvent[] {
    const clampedDt = Math.max(0, Math.min(dt, 0.1));
    const events: PuzzleEvent[] = [];
    const { player, echoClones, stasisFields, extraStasisLockSec = 0 } = context;

    // Tick hazard damage cooldowns
    for (const [propId, cd] of this.hazardCooldowns.entries()) {
      const next = cd - clampedDt;
      if (next <= 0) {
        this.hazardCooldowns.delete(propId);
      } else {
        this.hazardCooldowns.set(propId, next);
      }
    }

    // Pass 1: Update triggers (pressure plates, chrono gears), hazards, and decorative props
    for (let i = 0; i < this.props.length; i++) {
      const prop = this.props[i];
      switch (prop.kind) {
        case 'pressure_plate':
          this.updatePressurePlate(prop, clampedDt, player, echoClones, events);
          break;
        case 'chrono_gear':
          this.updateChronoGear(prop, clampedDt, stasisFields, extraStasisLockSec, events);
          break;
        case 'hazard_lava':
          this.updateLavaHazard(prop, player, events);
          break;
        case 'hazard_pendulum':
          this.updatePendulumHazard(prop, clampedDt, player, stasisFields, events);
          break;
        case 'brazier':
        case 'shrine':
        case 'anvil':
          prop.timer += clampedDt;
          break;
        case 'gate':
          // Evaluated in Pass 2 after all triggers update
          break;
      }
    }

    // Pass 2: Evaluate gates based on updated trigger states
    for (let i = 0; i < this.props.length; i++) {
      const prop = this.props[i];
      if (prop.kind === 'gate') {
        this.updateGate(prop, clampedDt, events);
      }
    }

    // Pass 3: Compute nearest interactable prompt (Shrine / Anvil)
    const interactable = player.alive ? this.findNearestInteractable(player) : null;
    if (interactable && (interactable.kind === 'shrine' || interactable.kind === 'anvil')) {
      this.activePrompt = {
        propId: interactable.id,
        kind: interactable.kind,
        label:
          interactable.label ??
          (interactable.kind === 'shrine' ? 'Commune with Shrine' : 'Open Forge Anvil'),
        pos: { x: interactable.pos.x, y: interactable.pos.y - interactable.size.y * 0.5 - 18 },
        keyHint: 'F',
      };
      events.push({
        type: 'interact_prompt',
        prompt: this.activePrompt,
      });
    } else {
      this.activePrompt = null;
    }

    return events;
  }

  // =========================================================================
  // Per-Prop Update Logic
  // =========================================================================

  private updatePressurePlate(
    prop: PuzzleProp,
    dt: number,
    player: PlayerState,
    echoClones: readonly EchoClone[],
    events: PuzzleEvent[],
  ): void {
    const rect = getPropRect(prop);
    const expandedRadius = player.radius + 6;
    const playerOn = player.alive && circleIntersectsRect(player.pos, expandedRadius, rect);

    let echoOn = false;
    for (let i = 0; i < echoClones.length; i++) {
      const clone = echoClones[i];
      if (!clone.active || !clone.holdsPlates) continue;
      if (circleIntersectsRect(clone.pos, clone.radius + 8, rect)) {
        echoOn = true;
        break;
      }
    }

    const wasActive = prop.active;
    const isNowActive = playerOn || echoOn;

    prop.active = isNowActive;
    prop.activatedBy =
      playerOn && echoOn ? 'both' : playerOn ? 'player' : echoOn ? 'echo' : 'none';

    prop.progress = clamp(
      prop.progress + (isNowActive ? PLATE_ANIM_SPEED : -PLATE_ANIM_SPEED) * dt,
      0,
      1,
    );

    if (!wasActive && isNowActive && prop.activatedBy !== 'none') {
      events.push({
        type: 'plate_pressed',
        propId: prop.id,
        pos: { x: prop.pos.x, y: prop.pos.y },
        activatedBy: prop.activatedBy,
      });
    } else if (wasActive && !isNowActive) {
      events.push({
        type: 'plate_released',
        propId: prop.id,
        pos: { x: prop.pos.x, y: prop.pos.y },
      });
    }
  }

  private updateChronoGear(
    prop: PuzzleProp,
    dt: number,
    stasisFields: readonly StasisField[],
    extraStasisLockSec: number,
    events: PuzzleEvent[],
  ): void {
    const meta = prop.metadata ?? (prop.metadata = {});
    const isPermanentlySynced = meta.synced === true;

    if (isPermanentlySynced) {
      prop.active = true;
      prop.locked = true;
      prop.progress = 1;
      meta.stasisFrozen = true;
      return;
    }

    const inPlayerStasis = this.isInsidePlayerStasis(prop.pos, prop.radius, stasisFields);
    const lockDuration =
      (typeof meta.stasisLockSec === 'number' ? meta.stasisLockSec : 7.5) + extraStasisLockSec;

    if (inPlayerStasis) {
      const wasLocked = prop.locked;
      prop.locked = true;
      prop.active = true;
      prop.timer = lockDuration;
      prop.progress = 1;
      meta.stasisFrozen = true;
      if (!wasLocked) {
        events.push({
          type: 'gear_locked',
          propId: prop.id,
          pos: { x: prop.pos.x, y: prop.pos.y },
          lockDurationSec: lockDuration,
        });
      }
      return;
    }

    if (prop.locked && prop.timer > 0) {
      prop.timer = Math.max(0, prop.timer - dt);
      prop.progress = clamp(prop.timer / Math.max(0.1, lockDuration), 0, 1);
      meta.stasisFrozen = true;
      if (prop.timer <= 0) {
        prop.locked = false;
        prop.active = false;
        prop.progress = 0;
        meta.stasisFrozen = false;
        events.push({
          type: 'gear_unlocked',
          propId: prop.id,
          pos: { x: prop.pos.x, y: prop.pos.y },
        });
      }
      return;
    }

    // Free spinning state
    meta.stasisFrozen = false;
    prop.active = false;
    prop.locked = false;
    prop.progress = 0;
    prop.rotation = (prop.rotation + GEAR_SPIN_SPEED_RAD * dt) % (Math.PI * 2);
  }

  private updateGate(prop: PuzzleProp, dt: number, events: PuzzleEvent[]): void {
    const meta = prop.metadata ?? (prop.metadata = {});
    const latchOpen = meta.latchOpen !== false;

    // If gate already latched open, keep it smoothly open
    if (latchOpen && prop.locked && prop.active) {
      prop.progress = clamp(prop.progress + GATE_ANIM_SPEED * dt, 0, 1);
      return;
    }

    // Collect triggers linked to this gate (explicit linkedIds or reverse links)
    const triggerIds = new Set<string>(prop.linkedIds);
    for (let i = 0; i < this.props.length; i++) {
      const candidate = this.props[i];
      if (candidate.id !== prop.id && candidate.linkedIds.includes(prop.id)) {
        triggerIds.add(candidate.id);
      }
    }

    const triggers: PuzzleProp[] = [];
    for (const tid of triggerIds) {
      const found = this.props.find((p) => p.id === tid);
      if (found) triggers.push(found);
    }

    const requireAll = meta.requireAllLinks !== false;
    let shouldOpen = false;
    if (triggers.length > 0) {
      shouldOpen = requireAll
        ? triggers.every((t) => t.active)
        : triggers.some((t) => t.active);
    }

    const wasOpen = prop.active;
    if (shouldOpen) {
      prop.active = true;
      if (latchOpen) {
        prop.locked = true;
        // Permanently sync any linked chrono_gears once the gate latches open
        for (let i = 0; i < triggers.length; i++) {
          if (triggers[i].kind === 'chrono_gear') {
            triggers[i].metadata = { ...(triggers[i].metadata ?? {}), synced: true };
            triggers[i].active = true;
            triggers[i].locked = true;
            triggers[i].progress = 1;
          }
        }
      }
      if (!wasOpen) {
        events.push({
          type: 'gate_opened',
          propId: prop.id,
          pos: { x: prop.pos.x, y: prop.pos.y },
          label: prop.label ?? 'Sealed Gate',
        });
      }
    } else if (!latchOpen || !prop.locked) {
      prop.active = false;
      if (wasOpen) {
        events.push({
          type: 'gate_closed',
          propId: prop.id,
          pos: { x: prop.pos.x, y: prop.pos.y },
          label: prop.label ?? 'Sealed Gate',
        });
      }
    }

    prop.progress = clamp(
      prop.progress + (prop.active ? GATE_ANIM_SPEED : -GATE_ANIM_SPEED) * dt,
      0,
      1,
    );
  }

  private updateLavaHazard(
    prop: PuzzleProp,
    player: PlayerState,
    events: PuzzleEvent[],
  ): void {
    if (!player.alive || player.invulnTimer > 0 || player.dashTimer > 0) return;
    if (this.hazardCooldowns.has(prop.id)) return;

    const rect = getPropRect(prop);
    // Shrink hitbox slightly so stepping just near the glowing rim feels fair
    const innerRect: Rect = {
      x: rect.x + 6,
      y: rect.y + 6,
      w: Math.max(8, rect.w - 12),
      h: Math.max(8, rect.h - 12),
    };

    if (circleIntersectsRect(player.pos, player.radius * 0.75, innerRect)) {
      this.hazardCooldowns.set(prop.id, LAVA_TICK_INTERVAL_SEC);
      const knockbackDir = normalize(
        { x: player.pos.x - prop.pos.x, y: player.pos.y - prop.pos.y },
        { x: 0, y: -1 },
      );
      events.push({
        type: 'hazard_hit',
        propId: prop.id,
        hazardKind: 'hazard_lava',
        pos: { x: player.pos.x, y: player.pos.y },
        damage: prop.damage > 0 ? prop.damage : 12,
        knockbackDir,
      });
    }
  }

  private updatePendulumHazard(
    prop: PuzzleProp,
    dt: number,
    player: PlayerState,
    stasisFields: readonly StasisField[],
    events: PuzzleEvent[],
  ): void {
    const meta = prop.metadata ?? (prop.metadata = {});
    const periodSec =
      typeof meta.periodMs === 'number' && meta.periodMs > 100
        ? meta.periodMs / 1000
        : 2.6;

    const headBefore = getPendulumHeadPos(prop);
    const frozen =
      this.isInsidePlayerStasis(prop.pos, prop.radius, stasisFields) ||
      this.isInsidePlayerStasis(headBefore, PENDULUM_HEAD_RADIUS, stasisFields);

    meta.stasisFrozen = frozen;
    prop.locked = frozen;

    if (!frozen) {
      prop.timer += dt;
      const omega = (Math.PI * 2) / periodSec;
      const phaseOffset = typeof meta.phaseOffset === 'number' ? meta.phaseOffset : 0;
      prop.swingAngle = Math.sin(prop.timer * omega + phaseOffset) * PENDULUM_MAX_SWING_RAD;
      prop.rotation = prop.swingAngle;
    }

    // Frozen pendulums are safe to walk past!
    if (frozen || !player.alive || player.invulnTimer > 0 || player.dashTimer > 0) {
      return;
    }
    if (this.hazardCooldowns.has(prop.id)) return;

    const headPos = getPendulumHeadPos(prop);
    const hitHead = circleIntersectsCircle(
      player.pos,
      player.radius * 0.85,
      headPos,
      PENDULUM_HEAD_RADIUS,
    );
    // Also check lower half of the blade arm
    const armMid: Vec2 = {
      x: prop.pos.x + (headPos.x - prop.pos.x) * 0.55,
      y: prop.pos.y + (headPos.y - prop.pos.y) * 0.55,
    };
    const hitArm = segmentIntersectsCircle(
      armMid,
      headPos,
      player.pos,
      player.radius * 0.75 + 6,
    ).hit;

    if (hitHead || hitArm) {
      this.hazardCooldowns.set(prop.id, PENDULUM_HIT_COOLDOWN_SEC);
      const knockbackDir = normalize(
        { x: player.pos.x - headPos.x, y: player.pos.y - headPos.y },
        { x: 1, y: 0 },
      );
      events.push({
        type: 'hazard_hit',
        propId: prop.id,
        hazardKind: 'hazard_pendulum',
        pos: { x: headPos.x, y: headPos.y },
        damage: prop.damage > 0 ? prop.damage : 18,
        knockbackDir,
      });
    }
  }

  private isInsidePlayerStasis(
    pos: Vec2,
    radius: number,
    stasisFields: readonly StasisField[],
  ): boolean {
    for (let i = 0; i < stasisFields.length; i++) {
      const f = stasisFields[i];
      if (f.owner !== 'player') continue;
      if (circleIntersectsCircle(pos, radius, f.pos, f.radius)) {
        return true;
      }
    }
    return false;
  }

  private findNearestInteractable(player: PlayerState): PuzzleProp | null {
    let best: PuzzleProp | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < this.props.length; i++) {
      const prop = this.props[i];
      if (prop.kind !== 'shrine' && prop.kind !== 'anvil') continue;
      if (prop.kind === 'shrine' && prop.interacted) continue;

      const d = distance(player.pos, prop.pos);
      const maxRange = prop.radius + player.radius + INTERACT_RANGE_PADDING;
      if (d <= maxRange && d < bestDist) {
        best = prop;
        bestDist = d;
      }
    }

    return best;
  }
}
