/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * World-Space 60FPS Canvas 2D Render Orchestrator.
 *
 * Render Order:
 *  1. Camera transform (center, roll, zoom, world translation)
 *  2. Cached biome tiled floor pattern (single pattern fillRect!)
 *  3. Animated recessed background clockwork gears
 *  4. Ground-plane VFX back layer (scorch decals, stasis seals, custom back VFX)
 *  5. Ground puzzle props (lava pools, pressure plates + conduit lines, chrono gears)
 *  6. Boss ground danger telegraphs & StasisField domes
 *  7. Echo Anchor marker
 *  8. Y-Sorted layer: 2.5D walls/pillars/vats/pylons + shrines/anvils/braziers/gates +
 *     player + echo clones + enemies + boss
 *  9. Overhead hazards (swinging pendulums) & Projectiles
 * 10. Foreground VFX layer (slash trails, lights, sparks, floating damage text)
 * 11. Diegetic world-space `[F] Interact` prompt
 */

import type {
  BossState,
  ChapterId,
  EchoClone,
  EnemyState,
  PlayerState,
  Projectile,
  PuzzleProp,
  Rect,
  StasisField,
  Vec2,
} from '../types/game';
import { BossRenderer } from './BossRenderer';
import { EntityRenderer } from './EntityRenderer';
import {
  BIOME_THEMES,
  TileTextureCache,
  drawGearShape,
  type ObstacleRenderItem,
} from './TileTextures';

export interface WorldCameraView {
  x: number;
  y: number;
  zoom: number;
  roll?: number;
  shakeOffsetX?: number;
  shakeOffsetY?: number;
}

export interface WorldInteractPrompt {
  pos: Vec2;
  keyLabel?: string;
  label: string;
}

export interface WorldRenderState {
  chapterId: ChapterId;
  worldWidth: number;
  worldHeight: number;
  timeSec: number;
  camera: WorldCameraView;
  obstacles?: readonly ObstacleRenderItem[];
  props?: readonly PuzzleProp[];
  player: PlayerState;
  echoClones?: readonly EchoClone[];
  echoAnchor?: Vec2 | null;
  stasisFields?: readonly StasisField[];
  enemies: readonly EnemyState[];
  boss?: BossState | null;
  projectiles: readonly Projectile[];
  bossArena?: Rect | null;
  interactPrompt?: WorldInteractPrompt | null;
  autoInteractPrompt?: boolean;
  highContrastTelegraphs?: boolean;
  /** Optional hook to draw ground-plane VFX (e.g. `vfxManager.renderWorldBack(ctx)`) */
  vfxBackCallback?: (ctx: CanvasRenderingContext2D) => void;
  /** Optional hook to draw foreground VFX (e.g. `vfxManager.renderWorldFront(ctx)`) */
  vfxFrontCallback?: (ctx: CanvasRenderingContext2D) => void;
}

type YSortKind = 'obstacle' | 'prop' | 'player' | 'echo' | 'enemy' | 'boss';

interface YSortEntry {
  sortY: number;
  kind: YSortKind;
  obstacle?: ObstacleRenderItem;
  prop?: PuzzleProp;
  player?: PlayerState;
  echo?: EchoClone;
  enemy?: EnemyState;
  boss?: BossState;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isGroundProp(prop: PuzzleProp): boolean {
  return (
    prop.kind === 'pressure_plate' ||
    prop.kind === 'chrono_gear' ||
    prop.kind === 'hazard_lava'
  );
}

function isOverheadProp(prop: PuzzleProp): boolean {
  return prop.kind === 'hazard_pendulum';
}

export class WorldRenderer {
  public readonly tiles: TileTextureCache;
  public readonly entities: EntityRenderer;
  public readonly bosses: BossRenderer;

  // Reusable Y-sort buffer to prevent per-frame GC churn
  private readonly ySortQueue: YSortEntry[] = [];
  private ySortCount = 0;

  constructor(
    tiles?: TileTextureCache,
    entities?: EntityRenderer,
    bosses?: BossRenderer,
  ) {
    this.tiles = tiles ?? new TileTextureCache();
    this.entities = entities ?? new EntityRenderer();
    this.bosses = bosses ?? new BossRenderer();
  }

  /**
   * Pre-generates all 5 biome floor tile canvases (SSR-safe).
   */
  public prewarm(): void {
    this.tiles.prewarmAll();
  }

  /**
   * Renders one complete world-space frame onto the viewport canvas.
   */
  public render(
    ctx: CanvasRenderingContext2D,
    viewportWidth: number,
    viewportHeight: number,
    state: WorldRenderState,
  ): void {
    const theme = BIOME_THEMES[state.chapterId];
    const zoom = state.camera.zoom > 0 ? state.camera.zoom : 1;
    const roll = state.camera.roll ?? 0;
    const camX = state.camera.x + (state.camera.shakeOffsetX ?? 0);
    const camY = state.camera.y + (state.camera.shakeOffsetY ?? 0);

    // Clear outer backdrop with biome obsidian-charcoal
    ctx.save();
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);

    // Apply camera transform (world centered on camera.x / camera.y)
    ctx.translate(viewportWidth * 0.5, viewportHeight * 0.5);
    if (roll !== 0) {
      ctx.rotate(roll);
    }
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    // 1. Cached biome procedural floor pattern
    this.tiles.renderFloor(
      ctx,
      state.chapterId,
      state.worldWidth,
      state.worldHeight,
      state.timeSec,
      state.bossArena,
    );

    // 2. Animated recessed background clockwork gears
    this.tiles.renderBackgroundClockwork(
      ctx,
      state.chapterId,
      state.worldWidth,
      state.worldHeight,
      state.timeSec,
    );

    // 3. Recessed water canals (obstacles carved into the floor)
    const obstacles = state.obstacles ?? [];
    for (let i = 0; i < obstacles.length; i += 1) {
      const obs = obstacles[i];
      if (obs.kind === 'aqueduct_canal') {
        this.tiles.renderObstacle25D(ctx, obs, state.chapterId, state.timeSec);
      }
    }

    // 4. Scorch & ground VFX back layer
    state.vfxBackCallback?.(ctx);

    // 5. Ground puzzle props + linked power conduits
    const props = state.props ?? [];
    this.renderPuzzleConduits(ctx, props, state.timeSec);
    for (let i = 0; i < props.length; i += 1) {
      const prop = props[i];
      if (isGroundProp(prop)) {
        this.renderPuzzleProp(ctx, prop, state.chapterId, state.timeSec);
      }
    }

    // 6. Stasis field domes & Boss ground danger telegraphs
    if (state.stasisFields) {
      for (let i = 0; i < state.stasisFields.length; i += 1) {
        this.renderStasisField(ctx, state.stasisFields[i], state.timeSec);
      }
    }

    if (state.boss && state.boss.state !== 'defeated') {
      this.bosses.renderTelegraph(
        ctx,
        state.boss,
        state.timeSec,
        state.highContrastTelegraphs ?? false,
      );
    }

    // 7. Echo Anchor marker on floor
    if (state.echoAnchor) {
      this.entities.renderEchoAnchor(ctx, state.echoAnchor, state.timeSec);
    }

    // 8. Y-Sorted layer: 2.5D obstacles, upright props, entities, boss
    this.renderYSortedLayer(ctx, state, obstacles, props);

    // 9. Overhead swinging pendulums & Projectiles
    for (let i = 0; i < props.length; i += 1) {
      const prop = props[i];
      if (isOverheadProp(prop)) {
        this.renderPendulumHazard(ctx, prop, state.timeSec);
      }
    }

    for (let i = 0; i < state.projectiles.length; i += 1) {
      this.entities.renderProjectile(ctx, state.projectiles[i], state.timeSec);
    }

    // 10. Foreground VFX layer (slash trails, dynamic lights, sparks, damage numbers)
    state.vfxFrontCallback?.(ctx);

    // 11. Floating `[F] Interact` diegetic world prompt
    const prompt = this.resolveInteractPrompt(state, props);
    if (prompt) {
      this.renderInteractPrompt(ctx, prompt, state.timeSec);
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Y-SORTED LAYER (ZERO ALLOCATION QUEUE)
  // ---------------------------------------------------------------------------

  private pushYSort(entry: YSortEntry): void {
    if (this.ySortCount < this.ySortQueue.length) {
      const slot = this.ySortQueue[this.ySortCount];
      slot.sortY = entry.sortY;
      slot.kind = entry.kind;
      slot.obstacle = entry.obstacle;
      slot.prop = entry.prop;
      slot.player = entry.player;
      slot.echo = entry.echo;
      slot.enemy = entry.enemy;
      slot.boss = entry.boss;
    } else {
      this.ySortQueue.push(entry);
    }
    this.ySortCount += 1;
  }

  private renderYSortedLayer(
    ctx: CanvasRenderingContext2D,
    state: WorldRenderState,
    obstacles: readonly ObstacleRenderItem[],
    props: readonly PuzzleProp[],
  ): void {
    this.ySortCount = 0;

    for (let i = 0; i < obstacles.length; i += 1) {
      const obs = obstacles[i];
      if (obs.kind === 'aqueduct_canal') continue;
      this.pushYSort({
        sortY: obs.y + obs.h,
        kind: 'obstacle',
        obstacle: obs,
      });
    }

    for (let i = 0; i < props.length; i += 1) {
      const prop = props[i];
      if (isGroundProp(prop) || isOverheadProp(prop)) continue;
      this.pushYSort({
        sortY: prop.pos.y + prop.size.y * 0.5,
        kind: 'prop',
        prop,
      });
    }

    if (state.player.alive) {
      this.pushYSort({
        sortY: state.player.pos.y + state.player.radius * 0.6,
        kind: 'player',
        player: state.player,
      });
    }

    if (state.echoClones) {
      for (let i = 0; i < state.echoClones.length; i += 1) {
        const echo = state.echoClones[i];
        if (!echo.active) continue;
        this.pushYSort({
          sortY: echo.pos.y + echo.radius * 0.6,
          kind: 'echo',
          echo,
        });
      }
    }

    for (let i = 0; i < state.enemies.length; i += 1) {
      const enemy = state.enemies[i];
      if (enemy.state === 'dead') continue;
      this.pushYSort({
        sortY: enemy.pos.y + enemy.radius * 0.6,
        kind: 'enemy',
        enemy,
      });
    }

    if (state.boss && state.boss.state !== 'defeated') {
      this.pushYSort({
        sortY: state.boss.pos.y + state.boss.radius * 0.6,
        kind: 'boss',
        boss: state.boss,
      });
    }

    // Insertion sort on active slice [0, ySortCount) — blazing fast & zero allocations
    for (let i = 1; i < this.ySortCount; i += 1) {
      const current = this.ySortQueue[i];
      const curY = current.sortY;
      let j = i - 1;
      while (j >= 0 && this.ySortQueue[j].sortY > curY) {
        this.ySortQueue[j + 1] = this.ySortQueue[j];
        j -= 1;
      }
      this.ySortQueue[j + 1] = current;
    }

    const entityOpts = {
      highContrastTelegraphs: state.highContrastTelegraphs ?? false,
    };

    for (let i = 0; i < this.ySortCount; i += 1) {
      const item = this.ySortQueue[i];
      switch (item.kind) {
        case 'obstacle':
          if (item.obstacle) {
            this.tiles.renderObstacle25D(ctx, item.obstacle, state.chapterId, state.timeSec);
          }
          break;
        case 'prop':
          if (item.prop) {
            this.renderPuzzleProp(ctx, item.prop, state.chapterId, state.timeSec);
          }
          break;
        case 'player':
          if (item.player) {
            this.entities.renderPlayer(ctx, item.player, state.timeSec);
          }
          break;
        case 'echo':
          if (item.echo) {
            this.entities.renderEchoClone(ctx, item.echo, state.timeSec);
          }
          break;
        case 'enemy':
          if (item.enemy) {
            this.entities.renderEnemy(ctx, item.enemy, state.timeSec, entityOpts);
          }
          break;
        case 'boss':
          if (item.boss) {
            this.bosses.renderBoss(ctx, item.boss, state.timeSec);
          }
          break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // PUZZLE PROPS & HAZARDS
  // ---------------------------------------------------------------------------

  private renderPuzzleConduits(
    ctx: CanvasRenderingContext2D,
    props: readonly PuzzleProp[],
    timeSec: number,
  ): void {
    if (props.length < 2) return;

    ctx.save();
    for (let i = 0; i < props.length; i += 1) {
      const src = props[i];
      if (
        (src.kind !== 'pressure_plate' && src.kind !== 'chrono_gear') ||
        src.linkedIds.length === 0
      ) {
        continue;
      }

      const energized = src.active || src.locked;
      for (let k = 0; k < src.linkedIds.length; k += 1) {
        const targetId = src.linkedIds[k];
        let target: PuzzleProp | undefined;
        for (let m = 0; m < props.length; m += 1) {
          if (props[m].id === targetId) {
            target = props[m];
            break;
          }
        }
        if (!target) continue;

        // Brass recessed floor conduit channel
        ctx.strokeStyle = 'rgba(20, 16, 12, 0.72)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(src.pos.x, src.pos.y);
        ctx.lineTo(target.pos.x, src.pos.y);
        ctx.lineTo(target.pos.x, target.pos.y);
        ctx.stroke();

        // Active energy flow line
        ctx.strokeStyle = energized
          ? src.activatedBy === 'echo'
            ? '#48D1BE'
            : '#F2B830'
          : 'rgba(138, 108, 56, 0.35)';
        ctx.lineWidth = energized ? 2.4 : 1.4;
        if (energized) {
          ctx.setLineDash([12, 8]);
          ctx.lineDashOffset = -timeSec * 48;
        }
        ctx.beginPath();
        ctx.moveTo(src.pos.x, src.pos.y);
        ctx.lineTo(target.pos.x, src.pos.y);
        ctx.lineTo(target.pos.x, target.pos.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  public renderPuzzleProp(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    chapterId: ChapterId,
    timeSec: number,
  ): void {
    switch (prop.kind) {
      case 'pressure_plate':
        this.renderPressurePlate(ctx, prop, timeSec);
        break;
      case 'chrono_gear':
        this.renderChronoGear(ctx, prop, timeSec);
        break;
      case 'gate':
        this.renderSlidingBrassGate(ctx, prop, timeSec);
        break;
      case 'shrine':
        this.renderLoreShrine(ctx, prop, chapterId, timeSec);
        break;
      case 'anvil':
        this.renderForgeAnvil(ctx, prop, timeSec);
        break;
      case 'brazier':
        this.renderBrazier(ctx, prop, chapterId, timeSec);
        break;
      case 'hazard_lava':
        this.renderLavaPool(ctx, prop, timeSec);
        break;
      case 'hazard_pendulum':
        this.renderPendulumHazard(ctx, prop, timeSec);
        break;
    }
  }

  private renderPressurePlate(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    timeSec: number,
  ): void {
    const { pos, size, active, activatedBy } = prop;
    const hw = size.x * 0.5;
    const hh = size.y * 0.5;
    const glowColor =
      activatedBy === 'echo' ? '#48D1BE' : '#F2B830';
    const pulse = 0.72 + 0.28 * Math.sin(timeSec * 5.2);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Recessed bronze outer frame
    ctx.fillStyle = '#181310';
    ctx.strokeStyle = '#9E7434';
    ctx.lineWidth = 2.4;
    ctx.fillRect(-hw, -hh, size.x, size.y);
    ctx.strokeRect(-hw, -hh, size.x, size.y);

    // Depressed vs raised inner switch pad
    const inset = active ? 7 : 5;
    const liftY = active ? 0 : -2.5;
    ctx.fillStyle = active ? '#2C2419' : '#3C3227';
    ctx.strokeStyle = active ? glowColor : '#B58942';
    ctx.lineWidth = active ? 2.4 : 1.6;
    ctx.fillRect(-hw + inset, -hh + inset + liftY, size.x - inset * 2, size.y - inset * 2);
    ctx.strokeRect(-hw + inset, -hh + inset + liftY, size.x - inset * 2, size.y - inset * 2);

    // Etched clockwork pressure glyph in center
    const r = Math.min(hw, hh) * 0.45;
    ctx.strokeStyle = active ? glowColor : 'rgba(217, 164, 56, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, liftY, r, 0, Math.PI * 2);
    ctx.stroke();

    if (active) {
      ctx.fillStyle =
        activatedBy === 'echo'
          ? `rgba(72, 209, 190, ${(0.34 * pulse).toFixed(2)})`
          : `rgba(242, 184, 48, ${(0.34 * pulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(0, liftY, r * 1.15, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = active ? '#FFF5D6' : '#C89236';
    ctx.beginPath();
    ctx.arc(0, liftY, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private renderChronoGear(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    timeSec: number,
  ): void {
    const { pos, radius, locked, active, rotation } = prop;
    const isFrozenLocked = locked || active;
    const r = Math.max(24, radius || Math.min(prop.size.x, prop.size.y) * 0.48);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Recessed floor pit shadow
    ctx.fillStyle = '#0E0B09';
    ctx.beginPath();
    ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7D5C2B';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Spinning brass chrono-gear
    ctx.fillStyle = isFrozenLocked ? '#6E5520' : '#4E3B24';
    ctx.strokeStyle = isFrozenLocked ? '#FFE084' : '#D9A438';
    ctx.lineWidth = 2;
    drawGearShape(
      ctx,
      0,
      0,
      r,
      r * 0.78,
      12,
      isFrozenLocked ? rotation : rotation + timeSec * 1.6,
      6,
      r * 0.24,
    );

    // Amber Stasis Lock brackets & countdown arc when frozen!
    if (isFrozenLocked) {
      const pulse = 0.7 + 0.3 * Math.sin(timeSec * 8);
      ctx.strokeStyle = `rgba(255, 214, 96, ${pulse.toFixed(2)})`;
      ctx.fillStyle = 'rgba(242, 184, 48, 0.2)';
      ctx.lineWidth = 2.6;

      // Hexagonal stasis seal
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
        const vx = Math.cos(ang) * (r + 10);
        const vy = Math.sin(ang) * (r + 10);
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Remaining lock progress ring
      const lockFrac = prop.progress > 0 ? clamp(prop.progress, 0, 1) : 1;
      ctx.strokeStyle = '#FFF3C4';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lockFrac);
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderSlidingBrassGate(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    timeSec: number,
  ): void {
    const { pos, size, active, progress } = prop;
    const openRatio = clamp(active ? Math.max(progress, 0.92) : progress, 0, 1);
    const hw = size.x * 0.5;
    const hh = size.y * 0.5;
    const isVertical = size.y >= size.x;

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Recessed metal floor track
    ctx.fillStyle = '#120F0D';
    ctx.fillRect(-hw, -hh, size.x, size.y);
    ctx.strokeStyle = '#6B5028';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-hw, -hh, size.x, size.y);

    // Twin interlocking riveted brass doors retracting outward
    if (openRatio < 0.99) {
      if (isVertical) {
        const leafH = hh * (1 - openRatio * 0.88);
        // Upper leaf
        this.paintGateLeaf(ctx, -hw + 2, -hh, size.x - 4, leafH, active, timeSec);
        // Lower leaf
        this.paintGateLeaf(ctx, -hw + 2, hh - leafH, size.x - 4, leafH, active, timeSec);
      } else {
        const leafW = hw * (1 - openRatio * 0.88);
        // Left leaf
        this.paintGateLeaf(ctx, -hw, -hh + 2, leafW, size.y - 4, active, timeSec);
        // Right leaf
        this.paintGateLeaf(ctx, hw - leafW, -hh + 2, leafW, size.y - 4, active, timeSec);
      }
    }

    // Gate lock indicator lamps at frame endpoints
    const lampColor = openRatio > 0.6 ? '#48D1BE' : '#E04F2E';
    const lampPos: ReadonlyArray<[number, number]> = isVertical
      ? [
          [0, -hh - 5],
          [0, hh + 5],
        ]
      : [
          [-hw - 5, 0],
          [hw + 5, 0],
        ];
    for (const [lx, ly] of lampPos) {
      ctx.fillStyle = '#241B14';
      ctx.strokeStyle = '#C89236';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = lampColor;
      ctx.beginPath();
      ctx.arc(lx, ly, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private paintGateLeaf(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    active: boolean,
    timeSec: number,
  ): void {
    if (w <= 1 || h <= 1) return;
    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.fillRect(x + 4, y + 4, w, h);

    // Armored iron + hammered brass door plate
    ctx.fillStyle = '#3B2D22';
    ctx.strokeStyle = '#D9A438';
    ctx.lineWidth = 2;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));

    // Inner chevron warning stripes
    ctx.fillStyle = active
      ? 'rgba(72, 209, 190, 0.24)'
      : `rgba(224, 79, 46, ${(0.22 + 0.1 * Math.sin(timeSec * 4)).toFixed(2)})`;
    ctx.fillRect(x + 4, y + 4, Math.max(0, w - 8), Math.max(0, h - 8));
  }

  private renderLoreShrine(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    chapterId: ChapterId,
    timeSec: number,
  ): void {
    const { pos, interacted } = prop;
    const runeColor = chapterId === 2 ? '#48D1BE' : '#F2C04B';
    const bob = Math.sin(timeSec * 3.2) * 5;
    const pulse = 0.72 + 0.28 * Math.sin(timeSec * 4.1);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Soft glowing floor aura
    const aura = ctx.createRadialGradient(0, 4, 4, 0, 4, 42);
    aura.addColorStop(
      0,
      interacted ? 'rgba(217, 164, 56, 0.14)' : 'rgba(242, 192, 75, 0.34)',
    );
    aura.addColorStop(1, 'rgba(242, 192, 75, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 4, 42, 0, Math.PI * 2);
    ctx.fill();

    // Ground shadow
    ctx.fillStyle = 'rgba(8, 6, 4, 0.52)';
    ctx.beginPath();
    ctx.ellipse(2, 14, 24, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Carved 2.5D octagonal stone shrine plinth
    ctx.fillStyle = '#2B241E';
    ctx.strokeStyle = '#C89236';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-20, -4, 40, 22, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#4A3E33';
    ctx.beginPath();
    ctx.roundRect(-16, -12, 32, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Floating rotating lore rune glyph above plinth
    ctx.save();
    ctx.translate(0, -24 + bob);

    ctx.strokeStyle = interacted ? 'rgba(217, 164, 56, 0.55)' : runeColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(timeSec * 0.9);
    ctx.fillStyle = interacted
      ? 'rgba(217, 164, 56, 0.5)'
      : runeColor;
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 0);
    ctx.lineTo(0, 10);
    ctx.lineTo(-7, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFF9E2';
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  private renderForgeAnvil(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    timeSec: number,
  ): void {
    const { pos } = prop;
    const glow = 0.72 + 0.28 * Math.sin(timeSec * 6.5);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Warm forge hearth glow
    const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
    grad.addColorStop(0, `rgba(224, 79, 46, ${(0.34 * glow).toFixed(2)})`);
    grad.addColorStop(1, 'rgba(224, 79, 46, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();

    // Stone hearth base + glowing coal tray
    ctx.fillStyle = '#241C17';
    ctx.strokeStyle = '#8F6A34';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-24, -12, 48, 28, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = `rgba(242, 102, 42, ${glow.toFixed(2)})`;
    ctx.fillRect(-18, 4, 36, 7);

    // Hammered dark iron anvil body + tapered horn
    ctx.fillStyle = '#4B443E';
    ctx.strokeStyle = '#D9A438';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-22, -6);
    ctx.lineTo(14, -6);
    ctx.lineTo(25, -1);
    ctx.lineTo(14, 4);
    ctx.lineTo(-16, 4);
    ctx.lineTo(-18, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Specular polished anvil top
    ctx.fillStyle = '#8F8275';
    ctx.fillRect(-16, -5, 28, 3);

    // Crackling floating forge sparks
    for (let i = 0; i < 3; i += 1) {
      const cycle = (timeSec * 1.9 + i * 0.37) % 1;
      const sx = -10 + i * 10 + Math.sin(timeSec * 7 + i) * 3;
      const sy = -6 - cycle * 22;
      ctx.fillStyle = i % 2 === 0 ? '#FFE28A' : '#F26430';
      ctx.globalAlpha = 1 - cycle;
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2 * (1 - cycle * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  private renderBrazier(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    chapterId: ChapterId,
    timeSec: number,
  ): void {
    const { pos } = prop;
    const isVerdigrisFlame = chapterId === 2;
    const flicker = Math.sin(timeSec * 13 + pos.x * 0.1) * 2.5;
    const glow = 0.72 + 0.28 * Math.sin(timeSec * 9.5 + pos.y * 0.05);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Soft radial firelight pool
    const light = ctx.createRadialGradient(0, -4, 2, 0, -4, 38);
    light.addColorStop(
      0,
      isVerdigrisFlame
        ? `rgba(72, 209, 190, ${(0.34 * glow).toFixed(2)})`
        : `rgba(242, 118, 46, ${(0.36 * glow).toFixed(2)})`,
    );
    light.addColorStop(1, 'rgba(242, 118, 46, 0)');
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.arc(0, -4, 38, 0, Math.PI * 2);
    ctx.fill();

    // Ground shadow
    ctx.fillStyle = 'rgba(8, 6, 4, 0.45)';
    ctx.beginPath();
    ctx.ellipse(2, 8, 13, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cast-iron fire bowl
    ctx.fillStyle = '#2B231E';
    ctx.strokeStyle = '#B8873A';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Multi-layered flickering flame
    ctx.fillStyle = isVerdigrisFlame ? '#2E9E8F' : '#E04F2E';
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.quadraticCurveTo(-5, -14, flicker * 0.5, -19 + flicker * 0.3);
    ctx.quadraticCurveTo(5, -14, 7, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isVerdigrisFlame ? '#B5FAF0' : '#FFE084';
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.quadraticCurveTo(-2, -9, flicker * 0.3, -12);
    ctx.quadraticCurveTo(2, -9, 4, 0);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private renderLavaPool(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    timeSec: number,
  ): void {
    const { pos, size } = prop;
    const hw = size.x * 0.5;
    const hh = size.y * 0.5;
    const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.4 + pos.x * 0.02);

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Cracked dark basalt rim
    ctx.fillStyle = '#211612';
    ctx.beginPath();
    ctx.roundRect(-hw - 4, -hh - 4, size.x + 8, size.y + 8, 12);
    ctx.fill();

    // Molten lava bed
    const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, Math.max(hw, hh));
    grad.addColorStop(0, `rgba(255, 206, 92, ${pulse.toFixed(2)})`);
    grad.addColorStop(0.55, '#E04F2E');
    grad.addColorStop(1, '#7D2010');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, size.x, size.y, 10);
    ctx.fill();

    // Drifting dark obsidian slag crusts
    ctx.fillStyle = 'rgba(42, 18, 12, 0.55)';
    const drift = Math.sin(timeSec * 0.9 + pos.x) * 8;
    ctx.beginPath();
    ctx.ellipse(-hw * 0.32 + drift, -hh * 0.18, hw * 0.24, hh * 0.2, 0.2, 0, Math.PI * 2);
    ctx.ellipse(hw * 0.28 - drift, hh * 0.22, hw * 0.22, hh * 0.18, -0.3, 0, Math.PI * 2);
    ctx.fill();

    // Popping molten bubbles
    const bCycle = (timeSec * 1.1 + pos.x * 0.01) % 1;
    ctx.strokeStyle = `rgba(255, 236, 168, ${(1 - bCycle).toFixed(2)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(hw * 0.12, -hh * 0.1, 3 + bCycle * 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private renderPendulumHazard(
    ctx: CanvasRenderingContext2D,
    prop: PuzzleProp,
    timeSec: number,
  ): void {
    const { pos, swingAngle } = prop;
    const armLen =
      prop.radius > 20
        ? prop.radius
        : Math.max(70, Math.max(prop.size.x, prop.size.y) * 0.65);

    const bx = pos.x + Math.cos(swingAngle) * armLen;
    const by = pos.y + Math.sin(swingAngle) * armLen;

    ctx.save();

    // Danger sweep path arc on floor
    ctx.strokeStyle = 'rgba(224, 79, 46, 0.24)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, armLen, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Overhead pivot mount
    ctx.fillStyle = '#332820';
    ctx.strokeStyle = '#D9A438';
    ctx.lineWidth = 2;
    drawGearShape(ctx, pos.x, pos.y, 16, 12, 8, swingAngle, 4, 5);

    // Swinging iron chain / rod
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(pos.x + 4, pos.y + 8);
    ctx.lineTo(bx + 4, by + 8);
    ctx.stroke();

    ctx.strokeStyle = '#9E7840';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(bx, by);
    ctx.stroke();

    // Gleaming curved crescent scythe-blade
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(swingAngle + Math.PI / 2);

    ctx.fillStyle = '#D9A438';
    ctx.strokeStyle = '#FFF1B8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 22, -Math.PI * 0.65, Math.PI * 0.65);
    ctx.quadraticCurveTo(4, 0, Math.cos(-Math.PI * 0.65) * 22, Math.sin(-Math.PI * 0.65) * 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing ember edge heat
    const heat = 0.6 + 0.35 * Math.sin(timeSec * 10);
    ctx.strokeStyle = `rgba(224, 79, 46, ${heat.toFixed(2)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 23, -Math.PI * 0.58, Math.PI * 0.58);
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // STASIS FIELD DOME
  // ---------------------------------------------------------------------------

  private renderStasisField(
    ctx: CanvasRenderingContext2D,
    field: StasisField,
    timeSec: number,
  ): void {
    const lifeRatio =
      field.maxLifetime > 0 ? clamp(field.lifetime / field.maxLifetime, 0, 1) : 1;
    const fade = clamp(lifeRatio * 4, 0, 1);

    ctx.save();
    ctx.translate(field.pos.x, field.pos.y);
    ctx.globalAlpha = fade;

    // Warm amber translucent stasis dome wash
    const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, field.radius);
    grad.addColorStop(0, 'rgba(242, 184, 48, 0.08)');
    grad.addColorStop(0.75, 'rgba(242, 184, 48, 0.16)');
    grad.addColorStop(1, 'rgba(255, 224, 128, 0.32)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, field.radius, 0, Math.PI * 2);
    ctx.fill();

    // Outer hexagonal brass boundary & ticking clock rim
    ctx.strokeStyle = '#F7D26A';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, field.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(timeSec * 0.35);
    ctx.strokeStyle = 'rgba(255, 238, 178, 0.65)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * Math.PI * 2;
      const inner = i % 3 === 0 ? field.radius - 12 : field.radius - 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
      ctx.lineTo(Math.cos(ang) * field.radius, Math.sin(ang) * field.radius);
      ctx.stroke();
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // FLOATING `[F] INTERACT` DIEGETIC PROMPT
  // ---------------------------------------------------------------------------

  private resolveInteractPrompt(
    state: WorldRenderState,
    props: readonly PuzzleProp[],
  ): WorldInteractPrompt | null {
    if (state.interactPrompt) {
      return state.interactPrompt;
    }
    if (state.autoInteractPrompt === false || !state.player.alive) {
      return null;
    }

    let nearest: PuzzleProp | null = null;
    let bestDistSq = 92 * 92;

    for (let i = 0; i < props.length; i += 1) {
      const p = props[i];
      if (p.kind !== 'shrine' && p.kind !== 'anvil') continue;
      const dx = p.pos.x - state.player.pos.x;
      const dy = p.pos.y - state.player.pos.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        nearest = p;
      }
    }

    if (!nearest) return null;
    return {
      pos: { x: nearest.pos.x, y: nearest.pos.y - 44 },
      keyLabel: 'F',
      label:
        nearest.label ??
        (nearest.kind === 'anvil' ? 'Open Crucible Forge' : 'Commune with Shrine'),
    };
  }

  public renderInteractPrompt(
    ctx: CanvasRenderingContext2D,
    prompt: WorldInteractPrompt,
    timeSec: number,
  ): void {
    const keyLabel = prompt.keyLabel ?? 'F';
    const bob = Math.sin(timeSec * 4.5) * 3.5;

    ctx.save();
    ctx.translate(prompt.pos.x, prompt.pos.y + bob);
    ctx.font = '600 13px "Cinzel", Georgia, serif';
    const labelW = ctx.measureText(prompt.label).width;
    const badgeW = 24;
    const padX = 10;
    const totalW = padX * 2 + badgeW + 8 + labelW;
    const totalH = 30;
    const left = -totalW * 0.5;
    const top = -totalH * 0.5;

    // Dark obsidian brass-bordered floating pill
    ctx.fillStyle = 'rgba(18, 14, 11, 0.9)';
    ctx.strokeStyle = '#E3B04B';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(left, top, totalW, totalH, 6);
    ctx.fill();
    ctx.stroke();

    // Keycap `[F]` square
    ctx.fillStyle = '#D99B26';
    ctx.beginPath();
    ctx.roundRect(left + padX, top + 5, badgeW, 20, 4);
    ctx.fill();

    ctx.fillStyle = '#14100C';
    ctx.font = '700 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(keyLabel, left + padX + badgeW * 0.5, top + 15.5);

    // Warm parchment prompt label
    ctx.fillStyle = '#F7E7C6';
    ctx.font = '600 13px "Cinzel", Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(prompt.label, left + padX + badgeW + 8, top + 15.5);

    ctx.restore();
  }
}
