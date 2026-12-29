/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Pre-allocated 60fps 2D Particle System (1,200 pooled particles, zero per-frame allocations).
 */

export const VFX_PALETTE = {
  emberVermilion: '#E04F2E',
  moltenCrimson: '#C93622',
  solarGold: '#F2B93B',
  burnishedBrass: '#D99B26',
  deepBrass: '#8C5E14',
  parchmentIvory: '#FFF4DC',
  incandescentCore: '#FFFDF5',
  verdigrisTeal: '#2E9E8F',
  oxidizedSeafoam: '#5BC4B5',
  stasisAmber: '#F5C754',
  obsidianSmoke: '#1C1816',
  volcanicAsh: '#3A322D',
  sunlitSandstone: '#C8A26A',
} as const;

import type { ParticleKind, VFXBurstOptions } from '../types/vfx';

export type { ParticleKind, VFXBurstOptions };

export type ParticleLayer = 'back' | 'front';

export type BiomeTheme =
  | 'foundry'
  | 'aqueduct'
  | 'spire'
  | 'observatory'
  | 'sanctum'
  | string;

export interface WorldBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

export interface ParticleSpawnOptions {
  kind: ParticleKind;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  ax?: number;
  ay?: number;
  drag?: number;
  life?: number;
  size?: number;
  endSize?: number;
  color?: string;
  secondaryColor?: string;
  alpha?: number;
  rotation?: number;
  vRot?: number;
  additive?: boolean;
  layer?: ParticleLayer;
  targetX?: number;
  targetY?: number;
  lineWidth?: number;
  teeth?: number;
  seed?: number;
}

export interface GenericBurstOptions {
  x: number;
  y: number;
  kind?: ParticleKind;
  count?: number;
  color?: string;
  secondaryColor?: string;
  speedMin?: number;
  speedMax?: number;
  angle?: number;
  spread?: number;
  sizeMin?: number;
  sizeMax?: number;
  lifeMin?: number;
  lifeMax?: number;
  additive?: boolean;
}

interface PooledParticle {
  active: boolean;
  kind: ParticleKind;
  layer: ParticleLayer;
  additive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  drag: number;
  age: number;
  life: number;
  invLife: number;
  size: number;
  endSize: number;
  color: string;
  secondaryColor: string;
  alpha: number;
  rotation: number;
  vRot: number;
  targetX: number;
  targetY: number;
  lineWidth: number;
  teeth: number;
  seed: number;
}

const DEFAULT_POOL_CAPACITY = 1200;
const TWO_PI = Math.PI * 2;

function createEmptyParticle(): PooledParticle {
  return {
    active: false,
    kind: 'ember',
    layer: 'front',
    additive: true,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    ax: 0,
    ay: 0,
    drag: 0,
    age: 0,
    life: 1,
    invLife: 1,
    size: 4,
    endSize: 0,
    color: VFX_PALETTE.emberVermilion,
    secondaryColor: VFX_PALETTE.parchmentIvory,
    alpha: 1,
    rotation: 0,
    vRot: 0,
    targetX: 0,
    targetY: 0,
    lineWidth: 2,
    teeth: 6,
    seed: 0,
  };
}

/** Fast deterministic pseudo-random in [-1, 1] for allocation-free procedural bolts. */
function hashSigned(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return (s - Math.floor(s)) * 2 - 1;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export class ParticleSystem {
  private readonly capacity: number;
  private readonly pool: PooledParticle[];
  private readonly activeIndices: Int32Array;
  private readonly freeStack: Int32Array;
  private activeCount = 0;
  private freeCount: number;
  private ambientAccumulator = 0;
  private seedCounter = 1;

  constructor(capacity = DEFAULT_POOL_CAPACITY) {
    this.capacity = Math.max(64, capacity);
    this.pool = new Array<PooledParticle>(this.capacity);
    this.activeIndices = new Int32Array(this.capacity);
    this.freeStack = new Int32Array(this.capacity);
    this.freeCount = this.capacity;

    for (let i = 0; i < this.capacity; i++) {
      this.pool[i] = createEmptyParticle();
      this.freeStack[i] = this.capacity - 1 - i;
    }
  }

  public getCapacity(): number {
    return this.capacity;
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  public clear(): void {
    for (let i = 0; i < this.activeCount; i++) {
      const idx = this.activeIndices[i];
      this.pool[idx].active = false;
      this.freeStack[this.freeCount++] = idx;
    }
    this.activeCount = 0;
    this.ambientAccumulator = 0;
  }

  /**
   * Acquires a pooled particle slot with O(1) cost and zero heap allocations.
   * When full, gracefully recycles the oldest active particle.
   */
  public spawn(opts: ParticleSpawnOptions): void {
    let idx: number;
    if (this.freeCount > 0) {
      idx = this.freeStack[--this.freeCount];
      this.activeIndices[this.activeCount++] = idx;
    } else {
      // Pool at max capacity: recycle oldest active slot in place
      idx = this.activeIndices[0];
      // Rotate oldest to tail so active list keeps rough FIFO aging
      for (let i = 0; i < this.activeCount - 1; i++) {
        this.activeIndices[i] = this.activeIndices[i + 1];
      }
      this.activeIndices[this.activeCount - 1] = idx;
    }

    const p = this.pool[idx];
    const kind = opts.kind;
    const life = Math.max(0.016, opts.life ?? 0.5);

    p.active = true;
    p.kind = kind;
    p.layer = opts.layer ?? (kind === 'scorch' ? 'back' : 'front');
    p.additive =
      opts.additive ??
      (kind !== 'smoke' &&
        kind !== 'ash' &&
        kind !== 'scorch' &&
        kind !== 'gear' &&
        kind !== 'blood_oil');
    p.x = opts.x;
    p.y = opts.y;
    p.vx = opts.vx ?? 0;
    p.vy = opts.vy ?? 0;
    p.ax = opts.ax ?? 0;
    p.ay = opts.ay ?? 0;
    p.drag = opts.drag ?? 0;
    p.age = 0;
    p.life = life;
    p.invLife = 1 / life;
    p.size = opts.size ?? 4;
    p.endSize = opts.endSize ?? 0;
    p.color = opts.color ?? VFX_PALETTE.emberVermilion;
    p.secondaryColor = opts.secondaryColor ?? VFX_PALETTE.parchmentIvory;
    p.alpha = opts.alpha ?? 1;
    p.rotation = opts.rotation ?? 0;
    p.vRot = opts.vRot ?? 0;
    p.targetX = opts.targetX ?? opts.x;
    p.targetY = opts.targetY ?? opts.y;
    p.lineWidth = opts.lineWidth ?? 2;
    p.teeth = opts.teeth ?? 6;
    p.seed = opts.seed ?? this.seedCounter++;
  }

  /** Contract-aligned burst spawner matching `VFXBurstOptions` from `src/types/vfx.ts`. */
  public spawnBurst(options: VFXBurstOptions): void {
    const count = Math.max(1, options.count);
    const baseAngle = options.direction ?? 0;
    const spread = options.spread ?? TWO_PI;
    const speedMin = options.speedMin ?? 70;
    const speedMax = options.speedMax ?? 240;
    const sizeMin = options.sizeMin ?? 3;
    const sizeMax = options.sizeMax ?? 7;
    const lifeMin = options.lifeMin ?? 0.25;
    const lifeMax = options.lifeMax ?? 0.55;
    const ay = options.gravity ?? 0;

    for (let i = 0; i < count; i++) {
      const a = baseAngle + (Math.random() - 0.5) * spread;
      const spd = randRange(speedMin, speedMax);
      this.spawn({
        kind: options.kind,
        x: options.pos.x,
        y: options.pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        ay,
        drag: 3.0,
        size: randRange(sizeMin, sizeMax),
        endSize: options.kind === 'shockwave' || options.kind === 'chrono_ring' ? sizeMax * 5 : 0.4,
        life: randRange(lifeMin, lifeMax),
        color: options.color ?? VFX_PALETTE.emberVermilion,
        secondaryColor: options.secondaryColor ?? VFX_PALETTE.parchmentIvory,
        rotation: a,
        vRot: randRange(-6, 6),
        additive: options.glow,
      });
    }
  }

  public emitBurst(opts: GenericBurstOptions): void {
    const count = opts.count ?? 12;
    const kind = opts.kind ?? 'spark';
    const baseAngle = opts.angle ?? 0;
    const spread = opts.spread ?? TWO_PI;
    const speedMin = opts.speedMin ?? 80;
    const speedMax = opts.speedMax ?? 260;
    const sizeMin = opts.sizeMin ?? 3;
    const sizeMax = opts.sizeMax ?? 7;
    const lifeMin = opts.lifeMin ?? 0.25;
    const lifeMax = opts.lifeMax ?? 0.55;

    for (let i = 0; i < count; i++) {
      const a = baseAngle + (Math.random() - 0.5) * spread;
      const spd = randRange(speedMin, speedMax);
      this.spawn({
        kind,
        x: opts.x,
        y: opts.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 3.2,
        size: randRange(sizeMin, sizeMax),
        endSize: 0,
        life: randRange(lifeMin, lifeMax),
        color: opts.color ?? VFX_PALETTE.emberVermilion,
        secondaryColor: opts.secondaryColor ?? VFX_PALETTE.parchmentIvory,
        rotation: a,
        vRot: randRange(-6, 6),
        additive: opts.additive,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // HIGH-LEVEL COMBAT & CHRONO BURST PRESETS
  // ---------------------------------------------------------------------------

  public emitHitSparks(x: number, y: number, angle: number, isCrit = false): void {
    const sparkCount = isCrit ? 22 : 11;
    const spread = isCrit ? 1.55 : 1.05;

    // Hot contact shockwave ring
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: isCrit ? 10 : 6,
      endSize: isCrit ? 64 : 34,
      life: isCrit ? 0.26 : 0.16,
      color: isCrit ? VFX_PALETTE.solarGold : VFX_PALETTE.emberVermilion,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: isCrit ? 4 : 2.5,
      alpha: 0.95,
      additive: true,
    });

    // Directional razor sparks
    for (let i = 0; i < sparkCount; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const spd = randRange(isCrit ? 220 : 150, isCrit ? 520 : 340);
      const isGold = isCrit ? i % 3 !== 0 : i % 3 === 0;
      this.spawn({
        kind: 'spark',
        x: x + Math.cos(a) * randRange(0, 6),
        y: y + Math.sin(a) * randRange(0, 6),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 4.5,
        ay: 140,
        size: randRange(isCrit ? 10 : 7, isCrit ? 20 : 13),
        endSize: 2,
        life: randRange(0.14, isCrit ? 0.36 : 0.26),
        color: isGold ? VFX_PALETTE.solarGold : VFX_PALETTE.emberVermilion,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        lineWidth: isCrit ? 2.4 : 1.8,
        additive: true,
      });
    }

    // Lingering floating embers
    const emberCount = isCrit ? 10 : 5;
    for (let i = 0; i < emberCount; i++) {
      const a = angle + (Math.random() - 0.5) * Math.PI * 1.2;
      const spd = randRange(45, 160);
      this.spawn({
        kind: 'ember',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - randRange(15, 45),
        ay: -30,
        drag: 2.2,
        size: randRange(2.5, isCrit ? 5.5 : 4.2),
        endSize: 0.4,
        life: randRange(0.35, 0.7),
        color: isCrit ? VFX_PALETTE.solarGold : VFX_PALETTE.emberVermilion,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        additive: true,
      });
    }

    // Critical hits kick off tiny spinning brass gears + golden second ring
    if (isCrit) {
      this.spawn({
        kind: 'shockwave',
        x,
        y,
        size: 4,
        endSize: 42,
        life: 0.18,
        color: VFX_PALETTE.parchmentIvory,
        secondaryColor: VFX_PALETTE.solarGold,
        lineWidth: 2.5,
        alpha: 0.9,
        additive: true,
      });

      for (let i = 0; i < 4; i++) {
        const a = angle + (Math.random() - 0.5) * 1.8;
        const spd = randRange(90, 210);
        this.spawn({
          kind: 'gear',
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 35,
          ay: 260,
          drag: 1.5,
          size: randRange(4.5, 7.5),
          endSize: 3,
          life: randRange(0.45, 0.72),
          color: VFX_PALETTE.burnishedBrass,
          secondaryColor: VFX_PALETTE.solarGold,
          rotation: randRange(0, TWO_PI),
          vRot: randRange(-11, 11),
          teeth: 6,
          additive: false,
        });
      }
    }
  }

  public emitParryBurst(x: number, y: number): void {
    // Blazing solar gold primary shockwave
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: 10,
      endSize: 112,
      life: 0.34,
      color: VFX_PALETTE.solarGold,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 5,
      alpha: 1,
      additive: true,
    });

    // Crisp parchment-ivory inner flash ring
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: 4,
      endSize: 64,
      life: 0.2,
      color: VFX_PALETTE.parchmentIvory,
      secondaryColor: VFX_PALETTE.solarGold,
      lineWidth: 3.5,
      alpha: 1,
      additive: true,
    });

    // 26 radial golden-ivory sparks
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TWO_PI + randRange(-0.08, 0.08);
      const spd = randRange(210, 480);
      this.spawn({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 4.2,
        size: randRange(12, 24),
        endSize: 2,
        life: randRange(0.2, 0.42),
        color: i % 4 === 0 ? VFX_PALETTE.parchmentIvory : VFX_PALETTE.solarGold,
        secondaryColor: VFX_PALETTE.incandescentCore,
        lineWidth: 2.5,
        additive: true,
      });
    }

    // Spinning brass clockwork cogs bursting outward
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TWO_PI + randRange(-0.2, 0.2);
      const spd = randRange(110, 220);
      this.spawn({
        kind: 'gear',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 2.8,
        size: randRange(5.5, 9),
        endSize: 4,
        life: randRange(0.45, 0.7),
        color: VFX_PALETTE.burnishedBrass,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        rotation: randRange(0, TWO_PI),
        vRot: (i % 2 === 0 ? 1 : -1) * randRange(7, 13),
        teeth: 8,
        additive: false,
      });
    }
  }

  public emitStasisFreeze(x: number, y: number, radius: number): void {
    const safeRadius = Math.max(24, radius);

    // Ground amber crystalline seal ring
    this.spawn({
      kind: 'shockwave',
      layer: 'back',
      x,
      y,
      size: safeRadius * 0.2,
      endSize: safeRadius,
      life: 0.42,
      color: VFX_PALETTE.stasisAmber,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 4,
      alpha: 0.95,
      additive: true,
    });

    // Secondary slower harmonic ring
    this.spawn({
      kind: 'shockwave',
      layer: 'front',
      x,
      y,
      size: safeRadius * 0.85,
      endSize: safeRadius * 1.06,
      life: 0.55,
      color: VFX_PALETTE.burnishedBrass,
      secondaryColor: VFX_PALETTE.stasisAmber,
      lineWidth: 2.2,
      alpha: 0.8,
      additive: true,
    });

    // Floating geometric crystal runes around perimeter
    const runeCount = Math.min(20, Math.max(10, Math.floor(safeRadius / 9)));
    for (let i = 0; i < runeCount; i++) {
      const a = (i / runeCount) * TWO_PI;
      const dist = safeRadius * randRange(0.72, 1.02);
      const px = x + Math.cos(a) * dist;
      const py = y + Math.sin(a) * dist;
      this.spawn({
        kind: 'crystal',
        x: px,
        y: py,
        vx: -Math.sin(a) * 18,
        vy: Math.cos(a) * 18 - 10,
        drag: 1.6,
        size: randRange(5.5, 10),
        endSize: 2,
        life: randRange(0.7, 1.15),
        color: i % 2 === 0 ? VFX_PALETTE.stasisAmber : VFX_PALETTE.parchmentIvory,
        secondaryColor: VFX_PALETTE.solarGold,
        rotation: a,
        vRot: randRange(-2.5, 2.5),
        alpha: 0.9,
        additive: true,
      });
    }

    // Suspended miniature clockwork gears orbiting the freeze edge
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TWO_PI + 0.25;
      const dist = safeRadius * 0.6;
      this.spawn({
        kind: 'gear',
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        vx: Math.cos(a) * 16,
        vy: Math.sin(a) * 16,
        drag: 2.5,
        size: randRange(5, 8.5),
        endSize: 5,
        life: randRange(0.65, 1.0),
        color: VFX_PALETTE.burnishedBrass,
        secondaryColor: VFX_PALETTE.stasisAmber,
        rotation: a,
        vRot: (i % 2 === 0 ? 1 : -1) * 3.5,
        teeth: 8,
        additive: false,
      });
    }
  }

  public emitStasisShatter(x: number, y: number, radius: number): void {
    const safeRadius = Math.max(28, radius);

    // Subtle amber-cracked ground scorch decal
    this.emitScorchDecal(x, y, safeRadius * 0.48, VFX_PALETTE.stasisAmber, 5.0);

    // Double concentric shatter shockwaves
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: safeRadius * 0.25,
      endSize: safeRadius * 1.45,
      life: 0.34,
      color: VFX_PALETTE.stasisAmber,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 5.5,
      alpha: 1,
      additive: true,
    });
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: safeRadius * 0.1,
      endSize: safeRadius * 1.1,
      life: 0.24,
      color: VFX_PALETTE.parchmentIvory,
      secondaryColor: VFX_PALETTE.solarGold,
      lineWidth: 3.5,
      alpha: 0.95,
      additive: true,
    });

    // Explosive amber diamond shard burst
    const shardCount = 28;
    for (let i = 0; i < shardCount; i++) {
      const a = (i / shardCount) * TWO_PI + randRange(-0.14, 0.14);
      const startDist = randRange(0, safeRadius * 0.35);
      const spd = randRange(200, 520);
      this.spawn({
        kind: 'crystal',
        x: x + Math.cos(a) * startDist,
        y: y + Math.sin(a) * startDist,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 3.4,
        ay: 120,
        size: randRange(6, 13.5),
        endSize: 1.5,
        life: randRange(0.32, 0.68),
        color: i % 3 === 0 ? VFX_PALETTE.parchmentIvory : VFX_PALETTE.stasisAmber,
        secondaryColor: VFX_PALETTE.solarGold,
        rotation: a,
        vRot: randRange(-14, 14),
        alpha: 1,
        additive: true,
      });
    }

    // High-energy golden sparks & shattered cogs
    for (let i = 0; i < 16; i++) {
      const a = randRange(0, TWO_PI);
      const spd = randRange(160, 440);
      this.spawn({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 4.5,
        size: randRange(10, 18),
        endSize: 2,
        life: randRange(0.2, 0.4),
        color: VFX_PALETTE.solarGold,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        lineWidth: 2.2,
        additive: true,
      });
    }

    for (let i = 0; i < 6; i++) {
      const a = randRange(0, TWO_PI);
      const spd = randRange(130, 290);
      this.spawn({
        kind: 'gear',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        ay: 240,
        drag: 1.8,
        size: randRange(5, 8.5),
        endSize: 3,
        life: randRange(0.45, 0.75),
        color: VFX_PALETTE.burnishedBrass,
        secondaryColor: VFX_PALETTE.stasisAmber,
        rotation: randRange(0, TWO_PI),
        vRot: randRange(-15, 15),
        teeth: 6,
        additive: false,
      });
    }
  }

  public emitRewindSwirl(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): void {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dist = Math.hypot(dx, dy);
    const dirAngle = Math.atan2(dy, dx);
    const perpX = dist > 0.001 ? -dy / dist : 0;
    const perpY = dist > 0.001 ? dx / dist : 1;

    // Verdigris temporal anchor & arrival shockwaves
    this.spawn({
      kind: 'shockwave',
      x: fromX,
      y: fromY,
      size: 6,
      endSize: 58,
      life: 0.32,
      color: VFX_PALETTE.verdigrisTeal,
      secondaryColor: VFX_PALETTE.oxidizedSeafoam,
      lineWidth: 3.5,
      alpha: 0.9,
      additive: true,
    });
    this.spawn({
      kind: 'shockwave',
      x: toX,
      y: toY,
      size: 56,
      endSize: 8,
      life: 0.28,
      color: VFX_PALETTE.oxidizedSeafoam,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 3.5,
      alpha: 0.95,
      additive: true,
    });

    // Temporal verdigris arc connecting departure to arrival
    if (dist > 8) {
      this.spawn({
        kind: 'lightning_arc',
        x: fromX,
        y: fromY,
        targetX: toX,
        targetY: toY,
        life: 0.26,
        color: VFX_PALETTE.verdigrisTeal,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        lineWidth: 2.6,
        alpha: 0.9,
        additive: true,
      });
    }

    // Spiraling verdigris ribbon particles along the rewind path
    const ribbonSteps = Math.min(28, Math.max(12, Math.floor(dist / 16)));
    for (let i = 0; i < ribbonSteps; i++) {
      const t = ribbonSteps > 1 ? i / (ribbonSteps - 1) : 0.5;
      const helixOffset = Math.sin(t * Math.PI * 4) * 16 * Math.sin(t * Math.PI);
      const px = fromX + dx * t + perpX * helixOffset;
      const py = fromY + dy * t + perpY * helixOffset;
      this.spawn({
        kind: i % 3 === 0 ? 'afterimage' : 'ember',
        x: px,
        y: py,
        vx: -Math.cos(dirAngle) * randRange(25, 75) + perpX * randRange(-24, 24),
        vy: -Math.sin(dirAngle) * randRange(25, 75) + perpY * randRange(-24, 24),
        drag: 3.2,
        size: i % 3 === 0 ? randRange(10, 16) : randRange(3.5, 6.5),
        endSize: 0.5,
        life: randRange(0.24, 0.52),
        color: i % 2 === 0 ? VFX_PALETTE.verdigrisTeal : VFX_PALETTE.oxidizedSeafoam,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        rotation: dirAngle,
        alpha: 0.85,
        additive: true,
      });
    }

    // Counter-clockwise clock-hand swirl around destination
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TWO_PI;
      const r = randRange(18, 42);
      // Tangential counter-clockwise velocity
      const tx = Math.sin(a);
      const ty = -Math.cos(a);
      this.spawn({
        kind: i % 3 === 0 ? 'gear' : 'spark',
        x: toX + Math.cos(a) * r,
        y: toY + Math.sin(a) * r,
        vx: tx * randRange(110, 210) - Math.cos(a) * 45,
        vy: ty * randRange(110, 210) - Math.sin(a) * 45,
        drag: 3.5,
        size: i % 3 === 0 ? randRange(5, 8) : randRange(8, 14),
        endSize: 1.5,
        life: randRange(0.28, 0.5),
        color: i % 3 === 0 ? VFX_PALETTE.burnishedBrass : VFX_PALETTE.verdigrisTeal,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        rotation: a,
        vRot: -12,
        teeth: 6,
        additive: i % 3 !== 0,
      });
    }
  }

  public emitDashTrail(
    x: number,
    y: number,
    angle: number,
    color: string = VFX_PALETTE.emberVermilion,
  ): void {
    // Crisp fading silhouette chevron / afterimage ring
    this.spawn({
      kind: 'afterimage',
      x,
      y,
      vx: -Math.cos(angle) * 28,
      vy: -Math.sin(angle) * 28,
      drag: 4,
      size: 18,
      endSize: 26,
      life: 0.24,
      color,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      rotation: angle,
      alpha: 0.72,
      additive: true,
    });

    // Wake sparks & kicked-up dust
    for (let i = 0; i < 3; i++) {
      const backA = angle + Math.PI + randRange(-0.55, 0.55);
      const spd = randRange(40, 120);
      this.spawn({
        kind: i === 0 ? 'dust' : 'ember',
        x: x + randRange(-6, 6),
        y: y + randRange(-6, 6),
        vx: Math.cos(backA) * spd,
        vy: Math.sin(backA) * spd,
        drag: 3.6,
        size: i === 0 ? randRange(4, 7) : randRange(2.5, 4.5),
        endSize: 0.5,
        life: randRange(0.18, 0.36),
        color: i === 0 ? VFX_PALETTE.sunlitSandstone : color,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        alpha: i === 0 ? 0.45 : 0.9,
        additive: i !== 0,
      });
    }
  }

  public emitBossSlam(x: number, y: number, radius: number): void {
    const r = Math.max(48, radius);

    // Persistent scorch crater decal on ground layer
    this.spawn({
      kind: 'scorch',
      layer: 'back',
      x,
      y,
      size: r * 0.72,
      endSize: r * 0.76,
      life: 4.5,
      color: VFX_PALETTE.obsidianSmoke,
      secondaryColor: VFX_PALETTE.emberVermilion,
      rotation: randRange(0, TWO_PI),
      alpha: 0.78,
      additive: false,
    });

    // Twin seismic shockwaves
    this.spawn({
      kind: 'shockwave',
      layer: 'back',
      x,
      y,
      size: r * 0.15,
      endSize: r * 1.15,
      life: 0.38,
      color: VFX_PALETTE.emberVermilion,
      secondaryColor: VFX_PALETTE.solarGold,
      lineWidth: 7,
      alpha: 1,
      additive: true,
    });
    this.spawn({
      kind: 'shockwave',
      layer: 'front',
      x,
      y,
      size: r * 0.08,
      endSize: r * 0.85,
      life: 0.28,
      color: VFX_PALETTE.solarGold,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 4,
      alpha: 0.95,
      additive: true,
    });

    // Billowing obsidian smoke ring
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TWO_PI + randRange(-0.15, 0.15);
      const spd = randRange(r * 0.9, r * 1.9);
      this.spawn({
        kind: 'smoke',
        x: x + Math.cos(a) * r * 0.12,
        y: y + Math.sin(a) * r * 0.12,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 3.5,
        size: randRange(12, 22),
        endSize: randRange(32, 48),
        life: randRange(0.45, 0.85),
        color: VFX_PALETTE.obsidianSmoke,
        secondaryColor: VFX_PALETTE.volcanicAsh,
        alpha: 0.6,
        additive: false,
      });
    }

    // Radial molten sparks + flying brass debris cogs
    for (let i = 0; i < 28; i++) {
      const a = randRange(0, TWO_PI);
      const spd = randRange(160, 480);
      this.spawn({
        kind: i % 3 === 0 ? 'ember' : 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - randRange(0, 60),
        ay: 200,
        drag: 3.1,
        size: i % 3 === 0 ? randRange(3.5, 6.5) : randRange(10, 20),
        endSize: 1.2,
        life: randRange(0.28, 0.62),
        color: i % 2 === 0 ? VFX_PALETTE.emberVermilion : VFX_PALETTE.solarGold,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        lineWidth: 2.5,
        additive: true,
      });
    }

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TWO_PI + randRange(-0.2, 0.2);
      const spd = randRange(120, 260);
      this.spawn({
        kind: 'gear',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        ay: 310,
        drag: 1.6,
        size: randRange(6, 10),
        endSize: 4,
        life: randRange(0.55, 0.9),
        color: VFX_PALETTE.burnishedBrass,
        secondaryColor: VFX_PALETTE.emberVermilion,
        rotation: randRange(0, TWO_PI),
        vRot: randRange(-12, 12),
        teeth: 8,
        additive: false,
      });
    }
  }

  public emitLightningChain(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string = VFX_PALETTE.solarGold,
  ): void {
    // Primary crackling bolt
    this.spawn({
      kind: 'lightning_arc',
      x: x1,
      y: y1,
      targetX: x2,
      targetY: y2,
      life: 0.24,
      color,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 3.2,
      alpha: 1,
      additive: true,
    });

    // Secondary harmonic filament bolt
    this.spawn({
      kind: 'lightning_arc',
      x: x1,
      y: y1,
      targetX: x2,
      targetY: y2,
      life: 0.18,
      color: VFX_PALETTE.parchmentIvory,
      secondaryColor: color,
      lineWidth: 1.6,
      alpha: 0.85,
      additive: true,
    });

    // Endpoint discharge sparks
    const endpoints: ReadonlyArray<readonly [number, number]> = [
      [x1, y1],
      [x2, y2],
    ];
    for (let e = 0; e < endpoints.length; e++) {
      const ex = endpoints[e][0];
      const ey = endpoints[e][1];
      this.spawn({
        kind: 'shockwave',
        x: ex,
        y: ey,
        size: 4,
        endSize: 28,
        life: 0.18,
        color,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        lineWidth: 2.2,
        alpha: 0.9,
        additive: true,
      });
      for (let i = 0; i < 6; i++) {
        const a = randRange(0, TWO_PI);
        const spd = randRange(90, 240);
        this.spawn({
          kind: 'spark',
          x: ex,
          y: ey,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          drag: 5,
          size: randRange(7, 14),
          endSize: 1.5,
          life: randRange(0.14, 0.28),
          color,
          secondaryColor: VFX_PALETTE.parchmentIvory,
          lineWidth: 1.8,
          additive: true,
        });
      }
    }
  }

  public emitAmbientBiome(bounds: WorldBounds, theme: BiomeTheme, dt: number): void {
    if (dt <= 0) return;

    const bx = bounds.x ?? 0;
    const by = bounds.y ?? 0;
    const bw = Math.max(100, bounds.width);
    const bh = Math.max(100, bounds.height);

    // Normalize theme string to one of our 5 chapters' distinct atmospheres
    const normalized = theme.toLowerCase();
    const rate = 22; // ~22 ambient motes/sec across arena (lightweight, lush atmosphere)
    this.ambientAccumulator += dt * rate;
    const toSpawn = Math.min(8, Math.floor(this.ambientAccumulator));
    this.ambientAccumulator -= toSpawn;

    for (let i = 0; i < toSpawn; i++) {
      const px = bx + Math.random() * bw;
      const py = by + Math.random() * bh;

      if (normalized.includes('aqueduct') || normalized.includes('verdigris') || normalized.includes('2')) {
        // Chapter 2: Aqueduct verdigris mist clouds + suspended frozen water droplets + limestone dust
        const roll = Math.random();
        if (roll < 0.28) {
          this.spawn({
            kind: 'verdigris_mist',
            x: px,
            y: py,
            vx: randRange(10, 26),
            vy: randRange(-6, 6),
            size: randRange(8, 16),
            endSize: randRange(12, 20),
            life: randRange(2.4, 4.0),
            color: VFX_PALETTE.verdigrisTeal,
            secondaryColor: VFX_PALETTE.oxidizedSeafoam,
            alpha: 0.18,
            additive: false,
          });
        } else if (roll < 0.56) {
          // Suspended frozen mid-air water droplets shimmering in time-dilated aqueduct mist
          this.spawn({
            kind: 'chrono_mote',
            x: px,
            y: py,
            vx: randRange(-2, 2),
            vy: randRange(-3, 3),
            size: randRange(2.2, 3.8),
            endSize: 1.4,
            life: randRange(2.4, 4.2),
            color: '#9BF5E6',
            secondaryColor: '#FFFFFF',
            alpha: 0.62,
            additive: true,
          });
        } else {
          this.spawn({
            kind: 'dust',
            x: px,
            y: py,
            vx: randRange(12, 34),
            vy: randRange(-14, 10),
            size: randRange(1.8, 4.2),
            endSize: 1,
            life: randRange(1.8, 3.4),
            color: VFX_PALETTE.parchmentIvory,
            secondaryColor: VFX_PALETTE.oxidizedSeafoam,
            alpha: 0.4,
            additive: true,
          });
        }
      } else if (normalized.includes('spire') || normalized.includes('obsidian') || normalized.includes('3')) {
        // Chapter 3: Obsidian ash flakes + rotating miniature brass clock-shavings
        const roll = Math.random();
        if (roll < 0.08) {
          this.spawn({
            kind: 'gear',
            x: px,
            y: py,
            vx: randRange(-10, 14),
            vy: randRange(8, 22),
            size: randRange(3.0, 4.5),
            endSize: 2.6,
            life: randRange(2.2, 3.8),
            color: VFX_PALETTE.burnishedBrass,
            secondaryColor: VFX_PALETTE.solarGold,
            rotation: randRange(0, TWO_PI),
            vRot: randRange(-3.5, 3.5),
            teeth: 6,
            alpha: 0.28,
            additive: false,
          });
        } else {
          const isAsh = roll < 0.74;
          this.spawn({
            kind: isAsh ? 'ash' : 'dust',
            x: px,
            y: py,
            vx: randRange(-18, 22),
            vy: isAsh ? randRange(14, 36) : randRange(-12, 8),
            size: isAsh ? randRange(2.5, 5.5) : randRange(1.8, 3.5),
            endSize: isAsh ? 2 : 0.8,
            life: randRange(2.0, 4.0),
            color: isAsh ? VFX_PALETTE.volcanicAsh : VFX_PALETTE.burnishedBrass,
            secondaryColor: VFX_PALETTE.solarGold,
            rotation: randRange(0, TWO_PI),
            vRot: randRange(-3, 3),
            alpha: isAsh ? 0.55 : 0.42,
            additive: !isAsh,
          });
        }
      } else if (normalized.includes('observatory') || normalized.includes('eclipse') || normalized.includes('4')) {
        // Chapter 4: Diagonal Eclipse Corona golden motes + sandstone dust + vermilion sparks
        const roll = Math.random();
        if (roll < 0.34) {
          this.spawn({
            kind: 'dust',
            x: px,
            y: py,
            vx: randRange(18, 36),
            vy: randRange(12, 24),
            size: randRange(2.2, 4.4),
            endSize: 0.8,
            life: randRange(1.8, 3.2),
            color: '#F5C754',
            secondaryColor: VFX_PALETTE.parchmentIvory,
            alpha: 0.52,
            additive: true,
          });
        } else {
          const isSpark = roll < 0.62;
          this.spawn({
            kind: isSpark ? 'ember' : 'dust',
            x: px,
            y: py,
            vx: randRange(-16, 26),
            vy: isSpark ? randRange(-32, -12) : randRange(-10, 10),
            size: isSpark ? randRange(2, 4) : randRange(2, 4.5),
            endSize: 0.6,
            life: randRange(1.5, 3.0),
            color: isSpark ? VFX_PALETTE.emberVermilion : VFX_PALETTE.sunlitSandstone,
            secondaryColor: VFX_PALETTE.solarGold,
            alpha: isSpark ? 0.7 : 0.38,
            additive: true,
          });
        }
      } else if (normalized.includes('sanctum') || normalized.includes('zero') || normalized.includes('solar') || normalized.includes('5')) {
        // Chapter 5: Golden dust motes + floating celestial gears + Zero Hour crimson-gold sparks
        const roll = Math.random();
        if (roll < 0.14) {
          this.spawn({
            kind: 'gear',
            x: px,
            y: py,
            vx: randRange(-8, 8),
            vy: randRange(-22, -8),
            size: randRange(3.5, 6),
            endSize: 3,
            life: randRange(2.2, 3.6),
            color: VFX_PALETTE.burnishedBrass,
            secondaryColor: VFX_PALETTE.solarGold,
            rotation: randRange(0, TWO_PI),
            vRot: randRange(-2.5, 2.5),
            teeth: 6,
            alpha: 0.36,
            additive: false,
          });
        } else if (roll < 0.28) {
          this.spawn({
            kind: 'ember',
            x: px,
            y: py,
            vx: randRange(-14, 14),
            vy: randRange(-38, -16),
            size: randRange(2.0, 3.8),
            endSize: 0.6,
            life: randRange(1.2, 2.4),
            color: VFX_PALETTE.moltenCrimson,
            secondaryColor: VFX_PALETTE.solarGold,
            alpha: 0.64,
            additive: true,
          });
        } else {
          this.spawn({
            kind: 'dust',
            x: px,
            y: py,
            vx: randRange(-10, 10),
            vy: randRange(-28, -10),
            size: randRange(2, 4.8),
            endSize: 1,
            life: randRange(1.8, 3.4),
            color: roll < 0.65 ? VFX_PALETTE.solarGold : VFX_PALETTE.parchmentIvory,
            secondaryColor: VFX_PALETTE.stasisAmber,
            alpha: 0.48,
            additive: true,
          });
        }
      } else {
        // Default / Chapter 1 ("The Sunless Foundry"): molten slag ember plumes + heat wisps + ash
        const roll = Math.random();
        if (roll < 0.18) {
          this.spawn({
            kind: 'ember',
            x: px,
            y: py,
            vx: randRange(-10, 16),
            vy: randRange(-65, -30),
            size: randRange(2.6, 5.2),
            endSize: 0.7,
            life: randRange(1.5, 2.9),
            color: '#FFE28A',
            secondaryColor: VFX_PALETTE.emberVermilion,
            alpha: 0.85,
            additive: true,
          });
        } else if (roll < 0.34) {
          this.spawn({
            kind: 'dust',
            x: px,
            y: py,
            vx: randRange(-6, 10),
            vy: randRange(-26, -12),
            size: randRange(5, 10),
            endSize: randRange(8, 14),
            life: randRange(1.6, 2.8),
            color: VFX_PALETTE.emberVermilion,
            secondaryColor: VFX_PALETTE.stasisAmber,
            alpha: 0.16,
            additive: true,
          });
        } else if (roll < 0.68) {
          this.spawn({
            kind: 'ember',
            x: px,
            y: py,
            vx: randRange(-14, 24),
            vy: randRange(-44, -18),
            size: randRange(2, 4.4),
            endSize: 0.5,
            life: randRange(1.4, 2.8),
            color: roll < 0.5 ? VFX_PALETTE.emberVermilion : VFX_PALETTE.solarGold,
            secondaryColor: VFX_PALETTE.parchmentIvory,
            alpha: 0.75,
            additive: true,
          });
        } else {
          this.spawn({
            kind: 'ash',
            x: px,
            y: py,
            vx: randRange(-10, 18),
            vy: randRange(-12, 16),
            size: randRange(2.2, 4.8),
            endSize: 1.5,
            life: randRange(2.0, 3.6),
            color: VFX_PALETTE.volcanicAsh,
            secondaryColor: VFX_PALETTE.obsidianSmoke,
            rotation: randRange(0, TWO_PI),
            vRot: randRange(-2.5, 2.5),
            alpha: 0.45,
            additive: false,
          });
        }
      }
    }
  }

  public emitFootstepDust(
    x: number,
    y: number,
    theme: BiomeTheme = 'foundry',
    moveAngle = 0,
  ): void {
    const normalized = theme.toLowerCase();
    const backAngle = moveAngle + Math.PI;
    let color: string = VFX_PALETTE.volcanicAsh;
    let accent: string = VFX_PALETTE.emberVermilion;
    let additive = false;

    if (normalized.includes('aqueduct') || normalized.includes('verdigris') || normalized.includes('2')) {
      color = VFX_PALETTE.oxidizedSeafoam;
      accent = VFX_PALETTE.verdigrisTeal;
      additive = true;
    } else if (normalized.includes('spire') || normalized.includes('obsidian') || normalized.includes('3')) {
      color = VFX_PALETTE.volcanicAsh;
      accent = VFX_PALETTE.burnishedBrass;
    } else if (normalized.includes('observatory') || normalized.includes('eclipse') || normalized.includes('4')) {
      color = VFX_PALETTE.sunlitSandstone;
      accent = VFX_PALETTE.solarGold;
    } else if (normalized.includes('sanctum') || normalized.includes('zero') || normalized.includes('5')) {
      color = VFX_PALETTE.solarGold;
      accent = VFX_PALETTE.parchmentIvory;
      additive = true;
    }

    const count = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const a = backAngle + randRange(-0.55, 0.55);
      const spd = randRange(18, 48);
      this.spawn({
        kind: i === 0 && normalized.includes('foundry') && Math.random() < 0.28 ? 'ember' : 'dust',
        layer: 'back',
        x: x + randRange(-4, 4),
        y: y + randRange(-2, 4),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 6,
        drag: 5.5,
        size: randRange(2.5, 5.2),
        endSize: 1.0,
        life: randRange(0.22, 0.38),
        color,
        secondaryColor: accent,
        alpha: randRange(0.35, 0.52),
        additive,
      });
    }
  }

  public emitScorchDecal(
    x: number,
    y: number,
    radius = 32,
    accentColor: string = VFX_PALETTE.emberVermilion,
    life = 6.5,
  ): void {
    const safeR = Math.max(10, radius);
    this.spawn({
      kind: 'scorch',
      layer: 'back',
      x,
      y,
      size: safeR,
      endSize: safeR * 1.06,
      life: Math.max(0.5, life),
      color: VFX_PALETTE.obsidianSmoke,
      secondaryColor: accentColor,
      rotation: randRange(0, TWO_PI),
      alpha: 0.72,
      additive: false,
    });
  }

  public emitHeavyCleave(x: number, y: number, angle: number, radius = 150): void {
    const safeR = Math.max(60, radius);
    this.emitScorchDecal(
      x + Math.cos(angle) * 44,
      y + Math.sin(angle) * 44,
      safeR * 0.34,
      VFX_PALETTE.emberVermilion,
      6.5,
    );
    this.spawn({
      kind: 'shockwave',
      x: x + Math.cos(angle) * 36,
      y: y + Math.sin(angle) * 36,
      size: 16,
      endSize: safeR * 1.05,
      life: 0.34,
      color: VFX_PALETTE.emberVermilion,
      secondaryColor: VFX_PALETTE.solarGold,
      lineWidth: 6,
      alpha: 1,
      additive: true,
    });
    for (let i = 0; i < 22; i++) {
      const a = angle + randRange(-1.45, 1.45);
      const spd = randRange(160, 440);
      this.spawn({
        kind: i % 5 === 0 ? 'gear' : i % 2 === 0 ? 'spark' : 'ember',
        x: x + Math.cos(a) * 18,
        y: y + Math.sin(a) * 18,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 4.0,
        size: i % 5 === 0 ? randRange(5, 8) : randRange(3, 7),
        endSize: 0.8,
        life: randRange(0.24, 0.56),
        color: i % 3 === 0 ? VFX_PALETTE.solarGold : VFX_PALETTE.emberVermilion,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        rotation: a,
        vRot: randRange(-12, 12),
        teeth: 6,
        alpha: 0.96,
        additive: i % 5 !== 0,
      });
    }
  }

  public emitChronoDodge(x: number, y: number, angle: number): void {
    for (let i = 0; i < 3; i++) {
      const dist = i * 16;
      this.spawn({
        kind: 'afterimage',
        x: x - Math.cos(angle) * dist,
        y: y - Math.sin(angle) * dist,
        vx: -Math.cos(angle) * 35,
        vy: -Math.sin(angle) * 35,
        size: 18 - i * 2,
        endSize: 12,
        life: 0.24 + i * 0.05,
        color: VFX_PALETTE.verdigrisTeal,
        secondaryColor: VFX_PALETTE.oxidizedSeafoam,
        alpha: 0.72 - i * 0.14,
        additive: true,
      });
    }
    this.spawn({
      kind: 'chrono_ring',
      x,
      y,
      size: 14,
      endSize: 96,
      life: 0.3,
      color: VFX_PALETTE.oxidizedSeafoam,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 3.6,
      alpha: 0.95,
      additive: true,
    });
    for (let i = 0; i < 12; i++) {
      const a = angle + Math.PI + randRange(-0.9, 0.9);
      const spd = randRange(90, 260);
      this.spawn({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 4.5,
        size: randRange(2.5, 5.5),
        endSize: 0.6,
        life: randRange(0.18, 0.36),
        color: VFX_PALETTE.oxidizedSeafoam,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        alpha: 0.92,
        additive: true,
      });
    }
  }

  public emitDeathExplosion(
    x: number,
    y: number,
    color: string = VFX_PALETTE.emberVermilion,
    isBoss = false,
  ): void {
    // Persistent battlefield scorch decal
    this.spawn({
      kind: 'scorch',
      layer: 'back',
      x,
      y,
      size: isBoss ? 86 : 34,
      endSize: isBoss ? 92 : 36,
      life: isBoss ? 12.0 : 6.0,
      color: VFX_PALETTE.obsidianSmoke,
      secondaryColor: color,
      rotation: randRange(0, TWO_PI),
      alpha: isBoss ? 0.85 : 0.65,
      additive: false,
    });

    // Expanding shockwaves
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: isBoss ? 16 : 8,
      endSize: isBoss ? 190 : 72,
      life: isBoss ? 0.55 : 0.28,
      color,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: isBoss ? 7 : 3.5,
      alpha: 1,
      additive: true,
    });

    if (isBoss) {
      this.spawn({
        kind: 'shockwave',
        x,
        y,
        size: 10,
        endSize: 135,
        life: 0.42,
        color: VFX_PALETTE.solarGold,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        lineWidth: 5,
        alpha: 1,
        additive: true,
      });
      this.spawn({
        kind: 'shockwave',
        x,
        y,
        size: 6,
        endSize: 82,
        life: 0.26,
        color: VFX_PALETTE.parchmentIvory,
        secondaryColor: VFX_PALETTE.solarGold,
        lineWidth: 3.5,
        alpha: 1,
        additive: true,
      });
    }

    // Smoke cloud
    const smokeCount = isBoss ? 24 : 8;
    for (let i = 0; i < smokeCount; i++) {
      const a = randRange(0, TWO_PI);
      const spd = randRange(isBoss ? 50 : 25, isBoss ? 220 : 100);
      this.spawn({
        kind: 'smoke',
        x: x + randRange(-8, 8),
        y: y + randRange(-8, 8),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        drag: 2.8,
        size: randRange(isBoss ? 16 : 9, isBoss ? 30 : 16),
        endSize: randRange(isBoss ? 44 : 24, isBoss ? 68 : 34),
        life: randRange(0.45, isBoss ? 1.15 : 0.72),
        color: VFX_PALETTE.obsidianSmoke,
        secondaryColor: VFX_PALETTE.volcanicAsh,
        alpha: 0.65,
        additive: false,
      });
    }

    // Sparks & embers
    const sparkCount = isBoss ? 48 : 16;
    for (let i = 0; i < sparkCount; i++) {
      const a = randRange(0, TWO_PI);
      const spd = randRange(isBoss ? 160 : 110, isBoss ? 560 : 320);
      this.spawn({
        kind: i % 3 === 0 ? 'ember' : 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - randRange(0, 50),
        ay: 140,
        drag: 3.2,
        size: i % 3 === 0 ? randRange(3, isBoss ? 7 : 5) : randRange(10, isBoss ? 24 : 16),
        endSize: 1,
        life: randRange(0.28, isBoss ? 0.9 : 0.52),
        color: i % 3 === 0 ? VFX_PALETTE.solarGold : color,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        lineWidth: isBoss ? 2.8 : 2,
        additive: true,
      });
    }

    // Shattered clockwork gears (signature Emberclock automaton death!)
    const gearCount = isBoss ? 16 : 5;
    for (let i = 0; i < gearCount; i++) {
      const a = randRange(0, TWO_PI);
      const spd = randRange(90, isBoss ? 340 : 190);
      this.spawn({
        kind: 'gear',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - randRange(25, 80),
        ay: 280,
        drag: 1.4,
        size: randRange(isBoss ? 6 : 4.5, isBoss ? 12.5 : 7.5),
        endSize: 3.5,
        life: randRange(0.55, isBoss ? 1.2 : 0.8),
        color: i % 2 === 0 ? VFX_PALETTE.burnishedBrass : VFX_PALETTE.solarGold,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        rotation: randRange(0, TWO_PI),
        vRot: randRange(-14, 14),
        teeth: i % 2 === 0 ? 8 : 6,
        additive: false,
      });
    }

    // Boss kill adds celebratory crystal shards
    if (isBoss) {
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * TWO_PI + randRange(-0.1, 0.1);
        const spd = randRange(180, 420);
        this.spawn({
          kind: 'crystal',
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          drag: 2.8,
          size: randRange(7, 14),
          endSize: 2,
          life: randRange(0.45, 0.95),
          color: i % 2 === 0 ? VFX_PALETTE.solarGold : VFX_PALETTE.parchmentIvory,
          secondaryColor: VFX_PALETTE.stasisAmber,
          rotation: a,
          vRot: randRange(-10, 10),
          additive: true,
        });
      }
    }
  }

  public emitHeal(x: number, y: number): void {
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: 8,
      endSize: 44,
      life: 0.35,
      color: VFX_PALETTE.verdigrisTeal,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 2.5,
      alpha: 0.85,
      additive: true,
    });
    for (let i = 0; i < 10; i++) {
      const a = randRange(0, TWO_PI);
      const r = randRange(4, 22);
      this.spawn({
        kind: 'heal',
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r * 0.6,
        vx: randRange(-12, 12),
        vy: randRange(-75, -35),
        drag: 1.2,
        size: randRange(4.5, 8),
        endSize: 1.5,
        life: randRange(0.5, 0.9),
        color: i % 2 === 0 ? VFX_PALETTE.verdigrisTeal : VFX_PALETTE.oxidizedSeafoam,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        alpha: 0.95,
        additive: true,
      });
    }
  }

  public emitPickup(x: number, y: number, color: string = VFX_PALETTE.solarGold): void {
    this.spawn({
      kind: 'shockwave',
      x,
      y,
      size: 4,
      endSize: 28,
      life: 0.22,
      color,
      secondaryColor: VFX_PALETTE.parchmentIvory,
      lineWidth: 2,
      alpha: 0.9,
      additive: true,
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TWO_PI + randRange(-0.2, 0.2);
      const spd = randRange(65, 160);
      this.spawn({
        kind: 'ember',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 20,
        drag: 3.8,
        size: randRange(2.5, 5),
        endSize: 0.5,
        life: randRange(0.24, 0.45),
        color,
        secondaryColor: VFX_PALETTE.parchmentIvory,
        additive: true,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // SIMULATION & RENDERING
  // ---------------------------------------------------------------------------

  public update(dt: number): void {
    if (dt <= 0 || this.activeCount === 0) return;

    let i = 0;
    while (i < this.activeCount) {
      const idx = this.activeIndices[i];
      const p = this.pool[idx];

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.freeStack[this.freeCount++] = idx;
        this.activeCount--;
        this.activeIndices[i] = this.activeIndices[this.activeCount];
        continue;
      }

      if (p.drag > 0) {
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
      }

      p.vx += p.ax * dt;
      p.vy += p.ay * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;

      i++;
    }
  }

  /** Renders ground-layer decals (scorch marks, ground stasis rings). */
  public renderBack(ctx: CanvasRenderingContext2D): void {
    this.renderLayer(ctx, 'back');
  }

  /** Renders foreground combat particles, gears, sparks, crystals, and lightning arcs. */
  public renderFront(ctx: CanvasRenderingContext2D): void {
    this.renderLayer(ctx, 'front');
  }

  private renderLayer(ctx: CanvasRenderingContext2D, layer: ParticleLayer): void {
    if (this.activeCount === 0) return;

    // Pass 1: Standard alpha ('source-over') particles
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.pool[this.activeIndices[i]];
      if (p.layer === layer && !p.additive) {
        this.drawParticle(ctx, p);
      }
    }
    ctx.restore();

    // Pass 2: Additive ('lighter') glowing particles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.pool[this.activeIndices[i]];
      if (p.layer === layer && p.additive) {
        this.drawParticle(ctx, p);
      }
    }
    ctx.restore();
  }

  private drawParticle(ctx: CanvasRenderingContext2D, p: PooledParticle): void {
    const t = p.age * p.invLife;
    const invT = 1 - t;
    const size = p.size + (p.endSize - p.size) * t;

    switch (p.kind) {
      case 'ember':
      case 'chrono_mote':
      case 'gold_glint': {
        const alpha = p.alpha * (t < 0.15 ? t / 0.15 : invT);
        if (alpha <= 0.01 || size <= 0.1) return;
        ctx.globalAlpha = alpha;
        // Soft outer ember glow
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size * 1.45, 0, TWO_PI);
        ctx.fill();
        // Bright ivory hot core
        ctx.fillStyle = p.secondaryColor;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size * 0.55, 0, TWO_PI);
        ctx.fill();
        break;
      }

      case 'spark': {
        const alpha = p.alpha * invT;
        if (alpha <= 0.01) return;
        const speed = Math.hypot(p.vx, p.vy);
        const dirX = speed > 0.1 ? p.vx / speed : Math.cos(p.rotation);
        const dirY = speed > 0.1 ? p.vy / speed : Math.sin(p.rotation);
        const tailLen = Math.max(3, size * (0.4 + 0.6 * invT));

        ctx.globalAlpha = alpha;
        ctx.lineCap = 'round';
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.lineWidth * (0.5 + 0.5 * invT);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - dirX * tailLen, p.y - dirY * tailLen);
        ctx.stroke();

        // Incandescent front needle
        ctx.strokeStyle = p.secondaryColor;
        ctx.lineWidth = Math.max(1, p.lineWidth * 0.45);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - dirX * tailLen * 0.48, p.y - dirY * tailLen * 0.48);
        ctx.stroke();
        break;
      }

      case 'gear': {
        const alpha = p.alpha * (t < 0.72 ? 1 : (1 - t) / 0.28);
        if (alpha <= 0.01 || size <= 0.5) return;
        const teeth = Math.max(4, p.teeth);
        const outerR = size;
        const innerR = size * 0.72;
        const holeR = size * 0.28;
        const step = TWO_PI / (teeth * 2);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);

        ctx.beginPath();
        for (let k = 0; k < teeth * 2; k++) {
          const r = k % 2 === 0 ? outerR : innerR;
          const a = k * step;
          const gx = Math.cos(a) * r;
          const gy = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(gx, gy);
          else ctx.lineTo(gx, gy);
        }
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.strokeStyle = p.secondaryColor;
        ctx.lineWidth = 1;
        ctx.stroke();

        // Center axle hole
        ctx.fillStyle = VFX_PALETTE.obsidianSmoke;
        ctx.beginPath();
        ctx.arc(0, 0, holeR, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'crystal':
      case 'stasis_shard': {
        const alpha = p.alpha * (t < 0.12 ? t / 0.12 : invT);
        if (alpha <= 0.01 || size <= 0.3) return;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);

        // Diamond shard polygon
        ctx.beginPath();
        ctx.moveTo(0, -size * 1.35);
        ctx.lineTo(size * 0.65, 0);
        ctx.lineTo(0, size * 1.35);
        ctx.lineTo(-size * 0.65, 0);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();

        // Specular facet highlight
        ctx.beginPath();
        ctx.moveTo(0, -size * 1.1);
        ctx.lineTo(size * 0.42, -size * 0.08);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fillStyle = p.secondaryColor;
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'smoke':
      case 'blood_oil': {
        const alpha = p.alpha * (t < 0.2 ? t / 0.2 : invT * invT);
        if (alpha <= 0.01 || size <= 0.5) return;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, TWO_PI);
        ctx.fill();
        ctx.globalAlpha = alpha * 0.45;
        ctx.fillStyle = p.secondaryColor;
        ctx.beginPath();
        ctx.arc(p.x - size * 0.2, p.y - size * 0.18, size * 0.62, 0, TWO_PI);
        ctx.fill();
        break;
      }

      case 'shockwave':
      case 'chrono_ring': {
        const easeOut = 1 - invT * invT;
        const r = p.size + (p.endSize - p.size) * easeOut;
        const alpha = p.alpha * invT;
        if (alpha <= 0.01 || r <= 0.5) return;

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.8, p.lineWidth * (0.25 + 0.75 * invT));
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TWO_PI);
        ctx.stroke();

        // Crisp inner bright echo rim
        if (r > 8) {
          ctx.globalAlpha = alpha * 0.55;
          ctx.strokeStyle = p.secondaryColor;
          ctx.lineWidth = Math.max(0.6, p.lineWidth * 0.35 * invT);
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 0.92, 0, TWO_PI);
          ctx.stroke();
        }
        break;
      }

      case 'heal': {
        const alpha = p.alpha * (t < 0.2 ? t / 0.2 : invT);
        if (alpha <= 0.01 || size <= 0.4) return;
        const swayX = p.x + Math.sin(p.age * 7 + p.seed) * 4;
        const arm = size * 0.95;
        const thick = Math.max(1.4, size * 0.32);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(swayX, p.y);
        ctx.fillStyle = p.color;
        ctx.fillRect(-thick * 0.5, -arm, thick, arm * 2);
        ctx.fillRect(-arm, -thick * 0.5, arm * 2, thick);
        ctx.fillStyle = p.secondaryColor;
        ctx.beginPath();
        ctx.arc(0, 0, thick * 0.65, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'ash': {
        const alpha = p.alpha * (t < 0.15 ? t / 0.15 : invT);
        if (alpha <= 0.01 || size <= 0.2) return;
        const tumble = 0.35 + 0.65 * Math.abs(Math.cos(p.age * 4.5 + p.seed));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(1, tumble);
        ctx.fillStyle = p.color;
        ctx.fillRect(-size * 0.7, -size * 0.45, size * 1.4, size * 0.9);
        ctx.restore();
        break;
      }

      case 'dust':
      case 'verdigris_mist': {
        // Bell-curve fade in and fade out for silky ambient motes
        const bell = Math.sin(t * Math.PI);
        const alpha = p.alpha * bell;
        if (alpha <= 0.01 || size <= 0.2) return;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, TWO_PI);
        ctx.fill();
        break;
      }

      case 'afterimage':
      case 'echo_trail': {
        const alpha = p.alpha * invT * invT;
        if (alpha <= 0.01 || size <= 0.5) return;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);

        // Directional tapered dash silhouette arc + trailing chevron
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, 3.2 * invT);
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.75, -Math.PI * 0.55, Math.PI * 0.55);
        ctx.stroke();

        ctx.strokeStyle = p.secondaryColor;
        ctx.lineWidth = Math.max(1, 1.6 * invT);
        ctx.beginPath();
        ctx.moveTo(-size * 0.35, -size * 0.55);
        ctx.lineTo(size * 0.55, 0);
        ctx.lineTo(-size * 0.35, size * 0.55);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case 'lightning_arc': {
        const alpha = p.alpha * (invT * 0.85 + 0.15);
        if (alpha <= 0.02) return;
        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 2) return;

        const segments = Math.min(16, Math.max(5, Math.floor(dist / 26)));
        const perpX = -dy / dist;
        const perpY = dx / dist;
        // Flicker bolt jaggedness every ~40ms without heap allocation
        const flickerFrame = Math.floor(p.age * 25);
        const jitterAmp = Math.min(28, dist * 0.14);

        const traceBolt = (): void => {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          for (let s = 1; s < segments; s++) {
            const frac = s / segments;
            const envelope = Math.sin(frac * Math.PI);
            const jitter =
              hashSigned(p.seed * 31 + flickerFrame * 17 + s * 7) *
              jitterAmp *
              envelope;
            ctx.lineTo(
              p.x + dx * frac + perpX * jitter,
              p.y + dy * frac + perpY * jitter,
            );
          }
          ctx.lineTo(p.targetX, p.targetY);
        };

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Pass A: wide colored outer electric halo
        ctx.globalAlpha = alpha * 0.42;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.lineWidth * 2.8;
        traceBolt();
        ctx.stroke();

        // Pass B: crisp saturated bolt
        ctx.globalAlpha = alpha * 0.92;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.lineWidth;
        traceBolt();
        ctx.stroke();

        // Pass C: blazing parchment-ivory inner core filament
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = p.secondaryColor;
        ctx.lineWidth = Math.max(0.8, p.lineWidth * 0.42);
        traceBolt();
        ctx.stroke();
        break;
      }

      case 'scorch': {
        // Hold steady for 65% of life then slowly fade into the stonework
        const fade = t < 0.65 ? 1 : (1 - t) / 0.35;
        const alpha = p.alpha * fade;
        if (alpha <= 0.01 || size <= 1) return;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);

        // Charred obsidian core
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.62, 0, TWO_PI);
        ctx.fill();

        // Outer soot ring
        ctx.globalAlpha = alpha * 0.42;
        ctx.beginPath();
        ctx.arc(0, 0, size, 0, TWO_PI);
        ctx.fill();

        // Cooling molten fracture lines (fade faster than soot)
        const emberGlow = Math.max(0, 1 - t * 2.4);
        if (emberGlow > 0.02) {
          ctx.globalAlpha = alpha * emberGlow * 0.7;
          ctx.strokeStyle = p.secondaryColor;
          ctx.lineWidth = 1.6;
          for (let c = 0; c < 6; c++) {
            const ca = (c / 6) * TWO_PI + hashSigned(p.seed + c) * 0.25;
            const len = size * (0.48 + Math.abs(hashSigned(p.seed * 3 + c)) * 0.42);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(ca) * len, Math.sin(ca) * len);
            ctx.stroke();
          }
        }
        ctx.restore();
        break;
      }
    }
  }
}
