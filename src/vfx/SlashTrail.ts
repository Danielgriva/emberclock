/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Smooth tapered glowing crescent arc & ribbon trail renderer for Kaelen's 3-hit combo and Boss weapon sweeps.
 */

import { VFX_PALETTE } from './ParticleSystem';

export type SlashComboStep = 1 | 2 | 3;

export interface SlashArcOptions {
  x: number;
  y: number;
  aimAngle: number;
  radius: number;
  arcSpan?: number;
  thickness?: number;
  duration?: number;
  counterClockwise?: boolean;
  primaryColor?: string;
  secondaryColor?: string;
  coreColor?: string;
  doubleCrescent?: boolean;
  isBoss?: boolean;
}

interface PooledSlashArc {
  active: boolean;
  x: number;
  y: number;
  aimAngle: number;
  radius: number;
  arcSpan: number;
  thickness: number;
  age: number;
  duration: number;
  counterClockwise: boolean;
  primaryColor: string;
  secondaryColor: string;
  coreColor: string;
  doubleCrescent: boolean;
  isBoss: boolean;
}

interface RibbonSample {
  x: number;
  y: number;
  age: number;
  life: number;
  width: number;
}

interface PooledRibbon {
  id: string;
  active: boolean;
  color: string;
  coreColor: string;
  samples: RibbonSample[];
  count: number;
}

const SLASH_POOL_CAPACITY = 48;
const RIBBON_POOL_CAPACITY = 32;
const MAX_RIBBON_SAMPLES = 24;
const ARC_SEGMENTS = 22;
const RIBBON_TELEPORT_BREAK_DIST = 220;

function createEmptySlash(): PooledSlashArc {
  return {
    active: false,
    x: 0,
    y: 0,
    aimAngle: 0,
    radius: 56,
    arcSpan: Math.PI * 0.78,
    thickness: 22,
    age: 0,
    duration: 0.2,
    counterClockwise: false,
    primaryColor: VFX_PALETTE.emberVermilion,
    secondaryColor: VFX_PALETTE.solarGold,
    coreColor: VFX_PALETTE.parchmentIvory,
    doubleCrescent: false,
    isBoss: false,
  };
}

function createEmptyRibbon(): PooledRibbon {
  const samples: RibbonSample[] = new Array<RibbonSample>(MAX_RIBBON_SAMPLES);
  for (let i = 0; i < MAX_RIBBON_SAMPLES; i++) {
    samples[i] = { x: 0, y: 0, age: 0, life: 0.2, width: 8 };
  }
  return {
    id: '',
    active: false,
    color: VFX_PALETTE.emberVermilion,
    coreColor: VFX_PALETTE.parchmentIvory,
    samples,
    count: 0,
  };
}

export class SlashTrailRenderer {
  private readonly arcs: PooledSlashArc[];
  private readonly ribbons: PooledRibbon[];
  private activeArcCount = 0;
  private cursor = 0;

  // Pre-allocated scratch buffers for tapered crescent polygon construction (zero GC)
  private readonly outerX = new Float32Array(ARC_SEGMENTS + 1);
  private readonly outerY = new Float32Array(ARC_SEGMENTS + 1);
  private readonly innerX = new Float32Array(ARC_SEGMENTS + 1);
  private readonly innerY = new Float32Array(ARC_SEGMENTS + 1);

  constructor() {
    this.arcs = new Array<PooledSlashArc>(SLASH_POOL_CAPACITY);
    for (let i = 0; i < SLASH_POOL_CAPACITY; i++) {
      this.arcs[i] = createEmptySlash();
    }

    this.ribbons = new Array<PooledRibbon>(RIBBON_POOL_CAPACITY);
    for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
      this.ribbons[i] = createEmptyRibbon();
    }
  }

  public getActiveCount(): number {
    return this.activeArcCount;
  }

  public getActiveRibbonCount(): number {
    let count = 0;
    for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
      if (this.ribbons[i].active && this.ribbons[i].count > 0) count += 1;
    }
    return count;
  }

  public clearRibbon(id: string): void {
    for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
      if (this.ribbons[i].active && this.ribbons[i].id === id) {
        this.ribbons[i].active = false;
        this.ribbons[i].count = 0;
        this.ribbons[i].id = '';
        return;
      }
    }
  }

  public clear(): void {
    for (let i = 0; i < SLASH_POOL_CAPACITY; i++) {
      this.arcs[i].active = false;
    }
    this.activeArcCount = 0;

    for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
      this.ribbons[i].active = false;
      this.ribbons[i].count = 0;
      this.ribbons[i].id = '';
    }
  }

  /**
   * Spawns Kaelen's 3-hit combo sword slash arc:
   * - Hit 1: Crisp Ember Vermilion clockwise crescent
   * - Hit 2: Reverse-sweep Solar Gold counter-clockwise crescent
   * - Hit 3: Wide blazing Solar-Vermilion double crescent finisher
   */
  public addComboSlash(
    x: number,
    y: number,
    aimAngle: number,
    comboStep: SlashComboStep,
    radius?: number,
    intensityScale = 1,
  ): void {
    const scale = Math.max(1, Math.min(1.5, Number.isFinite(intensityScale) ? intensityScale : 1));
    const rScale = 1 + (scale - 1) * 0.18;

    if (comboStep === 1) {
      this.addSlash({
        x,
        y,
        aimAngle,
        radius: (radius ?? 58) * rScale,
        arcSpan: Math.PI * 0.78,
        thickness: 22 * scale,
        duration: 0.19,
        counterClockwise: false,
        primaryColor: VFX_PALETTE.emberVermilion,
        secondaryColor: VFX_PALETTE.solarGold,
        coreColor: VFX_PALETTE.parchmentIvory,
        doubleCrescent: false,
        isBoss: false,
      });
    } else if (comboStep === 2) {
      this.addSlash({
        x,
        y,
        aimAngle,
        radius: (radius ?? 62) * rScale,
        arcSpan: Math.PI * 0.86,
        thickness: 24 * scale,
        duration: 0.21,
        counterClockwise: true,
        primaryColor: VFX_PALETTE.solarGold,
        secondaryColor: VFX_PALETTE.burnishedBrass,
        coreColor: VFX_PALETTE.parchmentIvory,
        doubleCrescent: scale >= 1.25,
        isBoss: false,
      });
    } else {
      // Combo Hit 3: Wide blazing Solar-Vermilion double crescent!
      this.addSlash({
        x,
        y,
        aimAngle,
        radius: (radius ?? 74) * rScale,
        arcSpan: Math.PI * 1.18,
        thickness: 32 * scale,
        duration: 0.28,
        counterClockwise: false,
        primaryColor: VFX_PALETTE.emberVermilion,
        secondaryColor: VFX_PALETTE.solarGold,
        coreColor: VFX_PALETTE.incandescentCore,
        doubleCrescent: true,
        isBoss: false,
      });
    }
  }

  /** Spawns a heavy, imposing boss weapon sweep crescent. */
  public addBossSweep(
    x: number,
    y: number,
    aimAngle: number,
    radius = 122,
    arcSpan = Math.PI * 1.05,
    color: string = VFX_PALETTE.moltenCrimson,
    counterClockwise = false,
  ): void {
    this.addSlash({
      x,
      y,
      aimAngle,
      radius,
      arcSpan,
      thickness: Math.max(30, radius * 0.3),
      duration: 0.34,
      counterClockwise,
      primaryColor: color,
      secondaryColor: VFX_PALETTE.burnishedBrass,
      coreColor: VFX_PALETTE.solarGold,
      doubleCrescent: true,
      isBoss: true,
    });
  }

  /** Generic custom slash arc spawner. */
  public addSlash(opts: SlashArcOptions): void {
    // Prefer an inactive slot; otherwise ring-overwrite
    let slot: PooledSlashArc | null = null;
    for (let i = 0; i < SLASH_POOL_CAPACITY; i++) {
      const idx = (this.cursor + i) % SLASH_POOL_CAPACITY;
      if (!this.arcs[idx].active) {
        slot = this.arcs[idx];
        this.cursor = (idx + 1) % SLASH_POOL_CAPACITY;
        this.activeArcCount++;
        break;
      }
    }

    if (!slot) {
      slot = this.arcs[this.cursor];
      this.cursor = (this.cursor + 1) % SLASH_POOL_CAPACITY;
    }

    slot.active = true;
    slot.x = opts.x;
    slot.y = opts.y;
    slot.aimAngle = opts.aimAngle;
    slot.radius = Math.max(16, opts.radius);
    slot.arcSpan = opts.arcSpan ?? Math.PI * 0.8;
    slot.thickness = opts.thickness ?? 22;
    slot.age = 0;
    slot.duration = Math.max(0.05, opts.duration ?? 0.22);
    slot.counterClockwise = opts.counterClockwise ?? false;
    slot.primaryColor = opts.primaryColor ?? VFX_PALETTE.emberVermilion;
    slot.secondaryColor = opts.secondaryColor ?? VFX_PALETTE.solarGold;
    slot.coreColor = opts.coreColor ?? VFX_PALETTE.parchmentIvory;
    slot.doubleCrescent = opts.doubleCrescent ?? false;
    slot.isBoss = opts.isBoss ?? false;
  }

  /**
   * Appends a point to a named continuous tapered ribbon trail (great for flying blades,
   * boss pendulums, or echo rewind wakes).
   */
  public pushRibbonPoint(
    id: string,
    x: number,
    y: number,
    width = 10,
    life = 0.22,
    color: string = VFX_PALETTE.emberVermilion,
    coreColor: string = VFX_PALETTE.parchmentIvory,
  ): void {
    let ribbon: PooledRibbon | null = null;
    for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
      if (this.ribbons[i].active && this.ribbons[i].id === id) {
        ribbon = this.ribbons[i];
        break;
      }
    }
    if (!ribbon) {
      for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
        if (!this.ribbons[i].active) {
          ribbon = this.ribbons[i];
          ribbon.active = true;
          ribbon.id = id;
          ribbon.count = 0;
          break;
        }
      }
    }
    if (!ribbon) return;

    ribbon.color = color;
    ribbon.coreColor = coreColor;

    // Teleport/blink jump guard so Echo Rewind / blink teleports never draw a full-screen streak
    if (ribbon.count > 0) {
      const prev = ribbon.samples[ribbon.count - 1];
      if (Math.hypot(x - prev.x, y - prev.y) > RIBBON_TELEPORT_BREAK_DIST) {
        ribbon.count = 0;
      }
    }

    // Shift samples if at max length
    if (ribbon.count >= MAX_RIBBON_SAMPLES) {
      for (let i = 0; i < MAX_RIBBON_SAMPLES - 1; i++) {
        const dst = ribbon.samples[i];
        const src = ribbon.samples[i + 1];
        dst.x = src.x;
        dst.y = src.y;
        dst.age = src.age;
        dst.life = src.life;
        dst.width = src.width;
      }
      ribbon.count = MAX_RIBBON_SAMPLES - 1;
    }

    const s = ribbon.samples[ribbon.count++];
    s.x = x;
    s.y = y;
    s.age = 0;
    s.life = Math.max(0.05, life);
    s.width = width;
  }

  public update(dt: number): void {
    if (dt <= 0) return;

    for (let i = 0; i < SLASH_POOL_CAPACITY; i++) {
      const arc = this.arcs[i];
      if (!arc.active) continue;
      arc.age += dt;
      if (arc.age >= arc.duration) {
        arc.active = false;
        this.activeArcCount = Math.max(0, this.activeArcCount - 1);
      }
    }

    for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
      const r = this.ribbons[i];
      if (!r.active) continue;

      let write = 0;
      for (let k = 0; k < r.count; k++) {
        const s = r.samples[k];
        s.age += dt;
        if (s.age < s.life) {
          if (write !== k) {
            const dst = r.samples[write];
            dst.x = s.x;
            dst.y = s.y;
            dst.age = s.age;
            dst.life = s.life;
            dst.width = s.width;
          }
          write++;
        }
      }
      r.count = write;
      if (r.count === 0) {
        r.active = false;
        r.id = '';
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    let hasRibbons = false;
    for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
      if (this.ribbons[i].active && this.ribbons[i].count >= 2) {
        hasRibbons = true;
        break;
      }
    }

    if (this.activeArcCount === 0 && !hasRibbons) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < SLASH_POOL_CAPACITY; i++) {
      const arc = this.arcs[i];
      if (!arc.active) continue;
      this.drawSlashArc(ctx, arc);
    }

    if (hasRibbons) {
      for (let i = 0; i < RIBBON_POOL_CAPACITY; i++) {
        const r = this.ribbons[i];
        if (r.active && r.count >= 2) {
          this.drawRibbon(ctx, r);
        }
      }
    }

    ctx.restore();
  }

  private drawSlashArc(ctx: CanvasRenderingContext2D, arc: PooledSlashArc): void {
    const progress = Math.min(1, arc.age / arc.duration);

    // Head sweeps rapidly across the full arc (0 -> 1 in first 36% of duration)
    // Tail lags smoothly behind so the crescent snaps out and dissolves cleanly
    const headFrac = Math.min(1, 1 - Math.pow(1 - Math.min(1, progress / 0.36), 2.5));
    const tailFrac = progress < 0.16 ? 0 : Math.pow((progress - 0.16) / 0.84, 1.45);
    if (headFrac - tailFrac <= 0.02) return;

    const fade = Math.pow(1 - progress, 0.72);
    const dir = arc.counterClockwise ? -1 : 1;
    const baseStart = arc.aimAngle - dir * (arc.arcSpan * 0.5);
    const startAngle = baseStart + dir * (arc.arcSpan * tailFrac);
    const endAngle = baseStart + dir * (arc.arcSpan * headFrac);

    // Primary crescent
    this.drawCrescentBand(
      ctx,
      arc.x,
      arc.y,
      arc.radius,
      arc.thickness * (0.65 + 0.35 * (1 - progress)),
      startAngle,
      endAngle,
      arc.primaryColor,
      arc.coreColor,
      fade,
    );

    // Hit 3 & Boss sweeps: second offset blazing inner crescent!
    if (arc.doubleCrescent) {
      const innerStart = baseStart + dir * (arc.arcSpan * Math.max(0, tailFrac - 0.05));
      const innerEnd = baseStart + dir * (arc.arcSpan * Math.min(1, headFrac * 0.94));
      this.drawCrescentBand(
        ctx,
        arc.x,
        arc.y,
        arc.radius * (arc.isBoss ? 0.76 : 0.74),
        arc.thickness * 0.62 * (0.7 + 0.3 * (1 - progress)),
        innerStart,
        innerEnd,
        arc.secondaryColor,
        arc.coreColor,
        fade * 0.92,
      );
    }
  }

  private drawCrescentBand(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    maxThickness: number,
    startAngle: number,
    endAngle: number,
    primaryColor: string,
    coreColor: string,
    alpha: number,
  ): void {
    const span = endAngle - startAngle;
    if (Math.abs(span) < 0.01) return;

    const fillCrescent = (thicknessScale: number, radialBias: number): void => {
      for (let i = 0; i <= ARC_SEGMENTS; i++) {
        const u = i / ARC_SEGMENTS;
        const a = startAngle + span * u;
        // Asymmetric blade taper: sharp leading tip (u->1), sleek tapered tail (u->0), fat near u=0.72
        const taper = Math.pow(Math.sin(u * Math.PI), 0.75) * (0.45 + 0.55 * u);
        const halfW = maxThickness * 0.5 * taper * thicknessScale;
        const rMid = radius + radialBias;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        this.outerX[i] = cx + cosA * (rMid + halfW);
        this.outerY[i] = cy + sinA * (rMid + halfW);
        this.innerX[i] = cx + cosA * Math.max(4, rMid - halfW);
        this.innerY[i] = cy + sinA * Math.max(4, rMid - halfW);
      }

      ctx.beginPath();
      ctx.moveTo(this.outerX[0], this.outerY[0]);
      for (let i = 1; i <= ARC_SEGMENTS; i++) {
        ctx.lineTo(this.outerX[i], this.outerY[i]);
      }
      for (let i = ARC_SEGMENTS; i >= 0; i--) {
        ctx.lineTo(this.innerX[i], this.innerY[i]);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Pass 1: Wide warm outer aura
    ctx.globalAlpha = alpha * 0.34;
    ctx.fillStyle = primaryColor;
    fillCrescent(1.65, 2);

    // Pass 2: Saturated main crescent body
    ctx.globalAlpha = alpha * 0.86;
    ctx.fillStyle = primaryColor;
    fillCrescent(1.0, 0);

    // Pass 3: Razor-sharp Parchment Ivory leading edge
    ctx.globalAlpha = alpha * 0.96;
    ctx.fillStyle = coreColor;
    fillCrescent(0.32, maxThickness * 0.24);
  }

  private drawRibbon(ctx: CanvasRenderingContext2D, ribbon: PooledRibbon): void {
    const count = ribbon.count;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < count; i++) {
      const p0 = ribbon.samples[i - 1];
      const p1 = ribbon.samples[i];
      const lifeRatio = 1 - p1.age / p1.life;
      const taper = i / (count - 1);
      const w = Math.max(0.8, p1.width * taper * lifeRatio);

      ctx.globalAlpha = lifeRatio * 0.45;
      ctx.strokeStyle = ribbon.color;
      ctx.lineWidth = w * 2.1;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      ctx.globalAlpha = lifeRatio * 0.92;
      ctx.strokeStyle = ribbon.coreColor;
      ctx.lineWidth = Math.max(0.7, w * 0.55);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  }
}
