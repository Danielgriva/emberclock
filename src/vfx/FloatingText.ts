/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Elastic-bounce floating combat numbers & heroic callouts with pre-allocated pool.
 */

import { VFX_PALETTE } from './ParticleSystem';

export type FloatingTextStyle =
  | 'damage'
  | 'crit'
  | 'player_damage'
  | 'heal'
  | 'parry'
  | 'shatter'
  | 'rewind'
  | 'stasis'
  | 'shards'
  | 'buff';

export interface FloatingTextOptions {
  x: number;
  y: number;
  text: string;
  style?: FloatingTextStyle;
  color?: string;
  strokeColor?: string;
  fontSize?: number;
  life?: number;
  vx?: number;
  vy?: number;
  gravity?: number;
  popScale?: number;
  displayFont?: boolean;
}

interface PooledFloatingText {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  age: number;
  life: number;
  text: string;
  color: string;
  strokeColor: string;
  glowColor: string | null;
  fontSize: number;
  popScale: number;
  displayFont: boolean;
}

const TEXT_POOL_CAPACITY = 96;
const OUTLINE_COLOR = '#161412';

function createEmptyText(): PooledFloatingText {
  return {
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    gravity: 160,
    drag: 2.0,
    age: 0,
    life: 0.85,
    text: '',
    color: VFX_PALETTE.parchmentIvory,
    strokeColor: OUTLINE_COLOR,
    glowColor: null,
    fontSize: 18,
    popScale: 1.4,
    displayFont: false,
  };
}

/**
 * Elastic ease-out overshoot curve for crisp "pop" scale animation.
 * Peaks above 1.0 around t=0.14 and settles cleanly to 1.0 by t=0.38.
 */
function elasticScale(age: number, popScale: number): number {
  if (age < 0.08) {
    const u = age / 0.08;
    // Rapid launch from 0.45 -> popScale
    return 0.45 + (popScale - 0.45) * (1 - (1 - u) * (1 - u));
  }
  if (age < 0.36) {
    const u = (age - 0.08) / 0.28;
    const damp = Math.exp(-u * 5.2);
    const bounce = Math.cos(u * Math.PI * 2.1);
    return 1 + (popScale - 1) * damp * bounce;
  }
  return 1;
}

export class FloatingTextSystem {
  private readonly pool: PooledFloatingText[];
  private activeCount = 0;
  private cursor = 0;
  private scatterParity = 1;

  constructor() {
    this.pool = new Array<PooledFloatingText>(TEXT_POOL_CAPACITY);
    for (let i = 0; i < TEXT_POOL_CAPACITY; i++) {
      this.pool[i] = createEmptyText();
    }
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  public clear(): void {
    for (let i = 0; i < TEXT_POOL_CAPACITY; i++) {
      this.pool[i].active = false;
    }
    this.activeCount = 0;
  }

  public spawn(opts: FloatingTextOptions): void {
    let slot: PooledFloatingText | null = null;
    for (let i = 0; i < TEXT_POOL_CAPACITY; i++) {
      const idx = (this.cursor + i) % TEXT_POOL_CAPACITY;
      if (!this.pool[idx].active) {
        slot = this.pool[idx];
        this.cursor = (idx + 1) % TEXT_POOL_CAPACITY;
        this.activeCount++;
        break;
      }
    }
    if (!slot) {
      slot = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % TEXT_POOL_CAPACITY;
    }

    const style = opts.style ?? 'damage';
    this.scatterParity *= -1;
    const defaultVx = this.scatterParity * (18 + Math.random() * 30);

    let color: string = VFX_PALETTE.parchmentIvory;
    let glowColor: string | null = null;
    let fontSize = 18;
    let life = 0.78;
    let vy = -105;
    let gravity = 190;
    let popScale = 1.38;
    let displayFont = false;

    switch (style) {
      case 'crit':
        color = VFX_PALETTE.solarGold;
        glowColor = VFX_PALETTE.emberVermilion;
        fontSize = 27;
        life = 1.0;
        vy = -138;
        gravity = 210;
        popScale = 1.78;
        displayFont = false;
        break;
      case 'player_damage':
        color = VFX_PALETTE.emberVermilion;
        glowColor = VFX_PALETTE.moltenCrimson;
        fontSize = 21;
        life = 0.88;
        vy = -115;
        gravity = 240;
        popScale = 1.5;
        break;
      case 'heal':
        color = VFX_PALETTE.oxidizedSeafoam;
        glowColor = VFX_PALETTE.verdigrisTeal;
        fontSize = 19;
        life = 0.95;
        vy = -78;
        gravity = 30;
        popScale = 1.35;
        break;
      case 'parry':
        color = VFX_PALETTE.solarGold;
        glowColor = VFX_PALETTE.parchmentIvory;
        fontSize = 26;
        life = 1.1;
        vy = -96;
        gravity = 60;
        popScale = 1.85;
        displayFont = true;
        break;
      case 'shatter':
        color = VFX_PALETTE.stasisAmber;
        glowColor = VFX_PALETTE.solarGold;
        fontSize = 25;
        life = 1.05;
        vy = -108;
        gravity = 70;
        popScale = 1.75;
        displayFont = true;
        break;
      case 'rewind':
        color = VFX_PALETTE.oxidizedSeafoam;
        glowColor = VFX_PALETTE.verdigrisTeal;
        fontSize = 23;
        life = 1.0;
        vy = -90;
        gravity = 45;
        popScale = 1.65;
        displayFont = true;
        break;
      case 'stasis':
        color = VFX_PALETTE.stasisAmber;
        glowColor = VFX_PALETTE.burnishedBrass;
        fontSize = 22;
        life = 0.98;
        vy = -82;
        gravity = 35;
        popScale = 1.55;
        displayFont = true;
        break;
      case 'shards':
        color = VFX_PALETTE.solarGold;
        glowColor = VFX_PALETTE.burnishedBrass;
        fontSize = 17;
        life = 1.05;
        vy = -74;
        gravity = 25;
        popScale = 1.38;
        break;
      case 'buff':
        color = VFX_PALETTE.parchmentIvory;
        glowColor = VFX_PALETTE.burnishedBrass;
        fontSize = 18;
        life = 1.15;
        vy = -68;
        gravity = 20;
        popScale = 1.45;
        displayFont = true;
        break;
      case 'damage':
      default:
        break;
    }

    slot.active = true;
    slot.x = opts.x + (Math.random() - 0.5) * 14;
    slot.y = opts.y - 10;
    slot.vx = opts.vx ?? (displayFont ? defaultVx * 0.25 : defaultVx);
    slot.vy = opts.vy ?? vy;
    slot.gravity = opts.gravity ?? gravity;
    slot.drag = displayFont ? 3.2 : 1.9;
    slot.age = 0;
    slot.life = Math.max(0.25, opts.life ?? life);
    slot.text = opts.text;
    slot.color = opts.color ?? color;
    slot.strokeColor = opts.strokeColor ?? OUTLINE_COLOR;
    slot.glowColor = glowColor;
    slot.fontSize = opts.fontSize ?? fontSize;
    slot.popScale = opts.popScale ?? popScale;
    slot.displayFont = opts.displayFont ?? displayFont;
  }

  public spawnDamage(x: number, y: number, amount: number, isCrit = false): void {
    const rounded = Math.max(1, Math.round(amount));
    this.spawn({
      x,
      y,
      text: isCrit ? `${rounded}!` : `${rounded}`,
      style: isCrit ? 'crit' : 'damage',
    });
  }

  public spawnPlayerDamage(x: number, y: number, amount: number): void {
    const rounded = Math.max(1, Math.round(amount));
    this.spawn({
      x,
      y,
      text: `-${rounded}`,
      style: 'player_damage',
    });
  }

  public spawnHeal(x: number, y: number, amount: number): void {
    const rounded = Math.max(1, Math.round(amount));
    this.spawn({
      x,
      y,
      text: `+${rounded}`,
      style: 'heal',
      vx: (Math.random() - 0.5) * 14,
    });
  }

  public spawnParry(x: number, y: number): void {
    this.spawn({
      x,
      y: y - 16,
      text: 'PARRY!',
      style: 'parry',
      vx: 0,
    });
  }

  public spawnShatter(x: number, y: number): void {
    this.spawn({
      x,
      y: y - 16,
      text: 'SHATTER!',
      style: 'shatter',
      vx: 0,
    });
  }

  public spawnRewind(x: number, y: number): void {
    this.spawn({
      x,
      y: y - 14,
      text: 'REWIND!',
      style: 'rewind',
      vx: 0,
    });
  }

  public spawnStasis(x: number, y: number): void {
    this.spawn({
      x,
      y: y - 14,
      text: 'STASIS!',
      style: 'stasis',
      vx: 0,
    });
  }

  public spawnShards(x: number, y: number, amount: number): void {
    const rounded = Math.max(1, Math.round(amount));
    this.spawn({
      x,
      y: y - 12,
      text: `+${rounded} SHARDS`,
      style: 'shards',
      vx: (Math.random() - 0.5) * 12,
    });
  }

  public spawnBuff(x: number, y: number, label: string, color?: string): void {
    this.spawn({
      x,
      y: y - 16,
      text: label.toUpperCase(),
      style: 'buff',
      color,
      vx: 0,
    });
  }

  public spawnCallout(
    x: number,
    y: number,
    text: string,
    style: FloatingTextStyle = 'buff',
  ): void {
    this.spawn({ x, y, text, style });
  }

  public update(dt: number): void {
    if (dt <= 0 || this.activeCount === 0) return;

    for (let i = 0; i < TEXT_POOL_CAPACITY; i++) {
      const item = this.pool[i];
      if (!item.active) continue;

      item.age += dt;
      if (item.age >= item.life) {
        item.active = false;
        this.activeCount = Math.max(0, this.activeCount - 1);
        continue;
      }

      const damp = Math.exp(-item.drag * dt);
      item.vx *= damp;
      item.vy += item.gravity * dt;
      item.x += item.vx * dt;
      item.y += item.vy * dt;
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (this.activeCount === 0) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (let i = 0; i < TEXT_POOL_CAPACITY; i++) {
      const item = this.pool[i];
      if (!item.active) continue;

      const t = item.age / item.life;
      // Hold crisp opacity through 68% of life, then fade smoothly
      const alpha = t < 0.68 ? 1 : Math.max(0, (1 - t) / 0.32);
      if (alpha <= 0.01) continue;

      const scale = elasticScale(item.age, item.popScale);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(item.x, item.y);
      ctx.scale(scale, scale);

      ctx.font = item.displayFont
        ? `700 ${item.fontSize}px "Cinzel", Georgia, serif`
        : `800 ${item.fontSize}px "Space Grotesk", "JetBrains Mono", system-ui, sans-serif`;

      // Subtle dark grounding shadow
      ctx.fillStyle = 'rgba(12, 10, 9, 0.55)';
      ctx.fillText(item.text, 0, 2.5);

      // Thick dark obsidian outline for razor readability over bright combat FX
      ctx.strokeStyle = item.strokeColor;
      ctx.lineWidth = Math.max(3.5, item.fontSize * 0.22);
      ctx.strokeText(item.text, 0, 0);

      // Soft colored halo for crits / parries / chrono callouts
      if (item.glowColor) {
        ctx.save();
        ctx.globalAlpha = alpha * 0.4;
        ctx.strokeStyle = item.glowColor;
        ctx.lineWidth = Math.max(2, item.fontSize * 0.11);
        ctx.strokeText(item.text, 0, 0);
        ctx.restore();
      }

      // Main vibrant fill
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, 0, 0);

      ctx.restore();
    }

    ctx.restore();
  }
}
