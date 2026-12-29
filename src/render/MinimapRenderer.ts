/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Circular Brass-Bezel Compass / Tactical Minimap Renderer.
 * Can render to a dedicated corner canvas or directly into a HUD region on the main canvas.
 */

import type {
  BossState,
  ChapterId,
  EchoClone,
  EnemyState,
  PlayerState,
  PuzzleProp,
  Rect,
  Vec2,
} from '../types/game';
import { BIOME_THEMES, type ObstacleRenderItem } from './TileTextures';

export interface MinimapRenderState {
  chapterId: ChapterId;
  worldWidth: number;
  worldHeight: number;
  timeSec: number;
  obstacles?: readonly ObstacleRenderItem[];
  props?: readonly PuzzleProp[];
  player: PlayerState;
  echoClones?: readonly EchoClone[];
  echoAnchor?: Vec2 | null;
  enemies: readonly EnemyState[];
  boss?: BossState | null;
  bossArena?: Rect | null;
}

export interface MinimapDrawOptions {
  /** Center X on destination canvas */
  cx: number;
  /** Center Y on destination canvas */
  cy: number;
  /** Outer dial radius in pixels (default 76) */
  radius: number;
  /** 'fit' displays entire arena inside the bezel; 'follow' centers around player */
  mode?: 'fit' | 'follow';
  /** Zoom radius in world units when mode === 'follow' (default 760) */
  followRange?: number;
}

export class MinimapRenderer {
  /**
   * Convenience helper to render directly onto a dedicated corner <canvas> element.
   */
  public renderToCanvas(
    canvas: HTMLCanvasElement,
    state: MinimapRenderState,
    mode: 'fit' | 'follow' = 'follow',
    dpr?: number,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const clientW =
      typeof canvas.clientWidth === 'number' && canvas.clientWidth > 0 ? canvas.clientWidth : 0;
    const clientH =
      typeof canvas.clientHeight === 'number' && canvas.clientHeight > 0 ? canvas.clientHeight : 0;
    const scale =
      dpr !== undefined && Number.isFinite(dpr) && dpr > 0
        ? dpr
        : clientW > 0 && canvas.width > 0
          ? Math.max(1, Math.min(3, canvas.width / clientW))
          : 1;
    const cssW = clientW > 0 ? clientW : canvas.width / scale;
    const cssH = clientH > 0 ? clientH : canvas.height / scale;
    if (cssW <= 0 || cssH <= 0) return;

    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Frame circular astrolabe clear of bottom-left ASTROLABE label on rectangular (174x112) & square bezels
    let cx: number;
    let cy: number;
    let radius: number;
    if (cssW > cssH * 1.28) {
      radius = Math.max(24, cssH * 0.5 - 5);
      cx = cssW - radius - 6;
      cy = cssH * 0.5;

      // Hammered-brass tactical meridian ticks & chapter numeral in upper-left panel
      const roman = ['I', 'II', 'III', 'IV', 'V'][state.chapterId - 1] ?? 'I';
      ctx.strokeStyle = 'rgba(200, 162, 106, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8, 12);
      ctx.lineTo(52, 12);
      ctx.moveTo(8, 28);
      ctx.lineTo(44, 28);
      ctx.stroke();

      ctx.fillStyle = '#E6C27A';
      ctx.font = 'bold 10px Cinzel, Georgia, serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`CH ${roman}`, 9, 20);
    } else {
      radius = Math.max(24, Math.min(cssW, cssH - 14) * 0.5 - 4);
      cx = cssW * 0.5;
      cy = (cssH - 12) * 0.5 + 2;
    }

    this.render(ctx, state, {
      cx,
      cy,
      radius,
      mode,
    });
    ctx.restore();
  }

  /**
   * Renders the circular brass-bezel compass minimap into any canvas HUD region.
   */
  public render(
    ctx: CanvasRenderingContext2D,
    state: MinimapRenderState,
    options: MinimapDrawOptions,
  ): void {
    const { cx, cy, radius } = options;
    const mode = options.mode ?? 'follow';
    const followRange = options.followRange ?? 760;
    const innerR = Math.max(12, radius - 6);
    const theme = BIOME_THEMES[state.chapterId];

    // Map world coordinate -> minimap pixel coordinate
    const scale =
      mode === 'fit'
        ? (innerR * 1.82) / Math.max(1, Math.max(state.worldWidth, state.worldHeight))
        : innerR / Math.max(200, followRange);

    const originX = mode === 'fit' ? state.worldWidth * 0.5 : state.player.pos.x;
    const originY = mode === 'fit' ? state.worldHeight * 0.5 : state.player.pos.y;

    const toMapX = (wx: number): number => cx + (wx - originX) * scale;
    const toMapY = (wy: number): number => cy + (wy - originY) * scale;

    ctx.save();

    // 1. Soft drop shadow beneath compass bezel
    ctx.fillStyle = 'rgba(6, 4, 2, 0.55)';
    ctx.beginPath();
    ctx.arc(cx + 2, cy + 3, radius + 2, 0, Math.PI * 2);
    ctx.fill();

    // 2. Dark obsidian dial face
    ctx.fillStyle = '#14110E';
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fill();

    // 3. Clipped map interior
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, innerR - 1, 0, Math.PI * 2);
    ctx.clip();

    // Subtle biome floor arena rectangle
    const arenaX = toMapX(0);
    const arenaY = toMapY(0);
    const arenaW = state.worldWidth * scale;
    const arenaH = state.worldHeight * scale;
    ctx.fillStyle = theme.floorBase;
    ctx.fillRect(arenaX, arenaY, arenaW, arenaH);

    // Subtle astrolabe crosshairs inside map face
    ctx.strokeStyle = 'rgba(217, 164, 56, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - innerR, cy);
    ctx.lineTo(cx + innerR, cy);
    ctx.moveTo(cx, cy - innerR);
    ctx.lineTo(cx, cy + innerR);
    ctx.stroke();

    // Boss arena zone tint
    if (state.bossArena) {
      ctx.fillStyle = 'rgba(242, 184, 48, 0.08)';
      ctx.strokeStyle = 'rgba(242, 184, 48, 0.35)';
      ctx.lineWidth = 1;
      const bx = toMapX(state.bossArena.x);
      const by = toMapY(state.bossArena.y);
      const bw = state.bossArena.w * scale;
      const bh = state.bossArena.h * scale;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
    }

    // Walls & obstacles
    const obstacles = state.obstacles ?? [];
    for (let i = 0; i < obstacles.length; i += 1) {
      const obs = obstacles[i];
      const ox = toMapX(obs.x);
      const oy = toMapY(obs.y);
      const ow = Math.max(1.5, obs.w * scale);
      const oh = Math.max(1.5, obs.h * scale);

      ctx.fillStyle =
        obs.kind === 'aqueduct_canal'
          ? 'rgba(46, 158, 143, 0.5)'
          : obs.kind === 'foundry_vat'
            ? 'rgba(224, 79, 46, 0.5)'
            : '#594C3F';
      ctx.fillRect(ox, oy, ow, oh);
    }

    // Puzzle Props: gates, shrines, anvils, plates, chrono gears
    const props = state.props ?? [];
    for (let i = 0; i < props.length; i += 1) {
      const prop = props[i];
      const px = toMapX(prop.pos.x);
      const py = toMapY(prop.pos.y);

      if (prop.kind === 'gate') {
        const gw = Math.max(2.5, prop.size.x * scale);
        const gh = Math.max(2.5, prop.size.y * scale);
        ctx.fillStyle = prop.active ? 'rgba(72, 209, 190, 0.45)' : '#E3B04B';
        ctx.fillRect(px - gw * 0.5, py - gh * 0.5, gw, gh);
      } else if (prop.kind === 'shrine') {
        // Warm gold shrine diamond
        ctx.fillStyle = prop.interacted ? '#9E8148' : '#F7D26A';
        ctx.beginPath();
        ctx.moveTo(px, py - 4);
        ctx.lineTo(px + 3.5, py);
        ctx.lineTo(px, py + 4);
        ctx.lineTo(px - 3.5, py);
        ctx.closePath();
        ctx.fill();
      } else if (prop.kind === 'anvil') {
        // Ember-gold anvil square
        ctx.fillStyle = '#F29A38';
        ctx.fillRect(px - 3, py - 2.5, 6, 5);
        ctx.strokeStyle = '#FFF1B8';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(px - 3, py - 2.5, 6, 5);
      } else if (prop.kind === 'pressure_plate' || prop.kind === 'chrono_gear') {
        ctx.strokeStyle = prop.active || prop.locked ? '#48D1BE' : '#C89236';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.stroke();
      } else if (prop.kind === 'hazard_lava') {
        const lw = Math.max(3, prop.size.x * scale);
        const lh = Math.max(3, prop.size.y * scale);
        ctx.fillStyle = 'rgba(224, 79, 46, 0.42)';
        ctx.fillRect(px - lw * 0.5, py - lh * 0.5, lw, lh);
      }
    }

    // Echo Anchor (verdigris ring)
    if (state.echoAnchor) {
      const ax = toMapX(state.echoAnchor.x);
      const ay = toMapY(state.echoAnchor.y);
      ctx.strokeStyle = '#48D1BE';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Active Echo Clones (verdigris ring + dot)
    if (state.echoClones) {
      for (let i = 0; i < state.echoClones.length; i += 1) {
        const echo = state.echoClones[i];
        if (!echo.active) continue;
        const ex = toMapX(echo.pos.x);
        const ey = toMapY(echo.pos.y);
        ctx.strokeStyle = '#7CECD9';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(ex, ey, 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Enemies (crisp ember vermilion dots)
    for (let i = 0; i < state.enemies.length; i += 1) {
      const enemy = state.enemies[i];
      if (enemy.state === 'dead') continue;
      const ex = toMapX(enemy.pos.x);
      const ey = toMapY(enemy.pos.y);
      ctx.fillStyle = '#E04F2E';
      ctx.beginPath();
      ctx.arc(ex, ey, enemy.elite ? 3.4 : 2.5, 0, Math.PI * 2);
      ctx.fill();

      if (enemy.elite) {
        ctx.strokeStyle = '#F7D26A';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Boss (pulsing radiant gold diamond!)
    if (state.boss && state.boss.state !== 'defeated') {
      const bx = toMapX(state.boss.pos.x);
      const by = toMapY(state.boss.pos.y);
      const pulse = 0.75 + 0.35 * Math.sin(state.timeSec * 6.5);

      ctx.strokeStyle = `rgba(247, 210, 106, ${(0.7 * pulse).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, by, 6 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#F2B830';
      ctx.strokeStyle = '#FFF7D6';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx, by - 5.5);
      ctx.lineTo(bx + 5.5, by);
      ctx.lineTo(bx, by + 5.5);
      ctx.lineTo(bx - 5.5, by);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Player direction chevron (parchment-ivory & brass gold)
    if (state.player.alive) {
      const px = toMapX(state.player.pos.x);
      const py = toMapY(state.player.pos.y);
      const aim =
        state.player.facing.x === 0 && state.player.facing.y === 0
          ? 0
          : Math.atan2(state.player.facing.y, state.player.facing.x);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(aim);

      ctx.fillStyle = '#FFF5D6';
      ctx.strokeStyle = '#1A130D';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(6.5, 0);
      ctx.lineTo(-4.5, -4.5);
      ctx.lineTo(-2.2, 0);
      ctx.lineTo(-4.5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Inner glass rim shadow
    const rimShadow = ctx.createRadialGradient(cx, cy, innerR * 0.72, cx, cy, innerR);
    rimShadow.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rimShadow.addColorStop(1, 'rgba(8, 6, 4, 0.55)');
    ctx.fillStyle = rimShadow;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore(); // end map clip

    // 4. Hand-crafted hammered brass compass bezel
    const bezelGrad = ctx.createLinearGradient(
      cx - radius,
      cy - radius,
      cx + radius,
      cy + radius,
    );
    bezelGrad.addColorStop(0, '#F0CF82');
    bezelGrad.addColorStop(0.35, '#B88430');
    bezelGrad.addColorStop(0.7, '#6E4C1B');
    bezelGrad.addColorStop(1, '#D9A438');

    ctx.strokeStyle = bezelGrad;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 2.5, 0, Math.PI * 2);
    ctx.stroke();

    // Inner crisp gold hairline
    ctx.strokeStyle = '#3B2810';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // 12 compass clock-tick notches around the brass bezel
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const major = i % 3 === 0;
      const r0 = major ? innerR - 4 : innerR - 2;
      const r1 = radius - 1;
      ctx.strokeStyle = major ? '#FFF1B8' : '#7D5A22';
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }

    // North brass pointer finial
    ctx.fillStyle = '#E04F2E';
    ctx.strokeStyle = '#FFF1B8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius - 3);
    ctx.lineTo(cx + 4, cy - radius + 5);
    ctx.lineTo(cx - 4, cy - radius + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }
}
