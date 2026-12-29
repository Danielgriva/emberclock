/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Procedural offscreen tile texture cache & 2.5D architectural obstacle renderer.
 *
 * Palette discipline: warm obsidian charcoal, hammered bronze/brass, sunlit sandstone,
 * verdigris oxidized copper, ember vermilion, parchment gold.
 */

import type { ChapterId, Rect } from '../types/game';

export type ObstacleVisualKind =
  | 'wall'
  | 'pillar'
  | 'foundry_vat'
  | 'aqueduct_canal'
  | 'basalt_block'
  | 'sandstone_ruin'
  | 'dial_pylon';

export interface ObstacleRenderItem extends Rect {
  id?: string;
  kind?: ObstacleVisualKind;
  blocksProjectiles?: boolean;
}

export interface BiomeVisualTheme {
  readonly chapterId: ChapterId;
  readonly name: string;
  readonly bg: string;
  readonly floorBase: string;
  readonly floorAlt: string;
  readonly floorGroove: string;
  readonly floorInlay: string;
  readonly wallFacade: string;
  readonly wallFacadeDark: string;
  readonly wallTop: string;
  readonly wallTopEdge: string;
  readonly wallTrim: string;
  readonly accent: string;
  readonly accentSecondary: string;
  readonly shadowColor: string;
  readonly gearColor: string;
  readonly gearStroke: string;
}

export const BIOME_THEMES: Readonly<Record<ChapterId, BiomeVisualTheme>> = {
  1: {
    chapterId: 1,
    name: 'The Sunless Foundry',
    bg: '#14110F',
    floorBase: '#1F1A17',
    floorAlt: '#26201C',
    floorGroove: '#110E0C',
    floorInlay: '#8F6B36',
    wallFacade: '#2B221D',
    wallFacadeDark: '#1C1613',
    wallTop: '#44352C',
    wallTopEdge: '#664F3E',
    wallTrim: '#C99132',
    accent: '#E04F2E',
    accentSecondary: '#D99B26',
    shadowColor: 'rgba(8, 6, 4, 0.56)',
    gearColor: 'rgba(82, 60, 42, 0.24)',
    gearStroke: 'rgba(184, 134, 62, 0.28)',
  },
  2: {
    chapterId: 2,
    name: 'Verdigris Aqueducts',
    bg: '#121B1A',
    floorBase: '#1E2B29',
    floorAlt: '#263633',
    floorGroove: '#141E1C',
    floorInlay: '#3A8F82',
    wallFacade: '#273835',
    wallFacadeDark: '#1A2725',
    wallTop: '#435E58',
    wallTopEdge: '#62837B',
    wallTrim: '#C4A068',
    accent: '#35A897',
    accentSecondary: '#C8A26A',
    shadowColor: 'rgba(7, 14, 13, 0.52)',
    gearColor: 'rgba(54, 118, 108, 0.18)',
    gearStroke: 'rgba(176, 148, 96, 0.26)',
  },
  3: {
    chapterId: 3,
    name: 'Obsidian Spire',
    bg: '#131210',
    floorBase: '#1C1A18',
    floorAlt: '#23201D',
    floorGroove: '#0E0D0C',
    floorInlay: '#C89632',
    wallFacade: '#272421',
    wallFacadeDark: '#171513',
    wallTop: '#3C3732',
    wallTopEdge: '#5B534B',
    wallTrim: '#D9A438',
    accent: '#D99B26',
    accentSecondary: '#C9472B',
    shadowColor: 'rgba(6, 5, 4, 0.62)',
    gearColor: 'rgba(90, 74, 48, 0.2)',
    gearStroke: 'rgba(217, 164, 56, 0.28)',
  },
  4: {
    chapterId: 4,
    name: 'Astral Observatory',
    bg: '#1B1510',
    floorBase: '#2E231B',
    floorAlt: '#382B21',
    floorGroove: '#1B140F',
    floorInlay: '#C89B54',
    wallFacade: '#423225',
    wallFacadeDark: '#2B2017',
    wallTop: '#6A513D',
    wallTopEdge: '#8D6E52',
    wallTrim: '#DF9B3B',
    accent: '#E05A2E',
    accentSecondary: '#D8B16E',
    shadowColor: 'rgba(14, 9, 6, 0.5)',
    gearColor: 'rgba(130, 96, 56, 0.2)',
    gearStroke: 'rgba(220, 174, 96, 0.3)',
  },
  5: {
    chapterId: 5,
    name: 'Zero Hour Sanctum',
    bg: '#110E0B',
    floorBase: '#191511',
    floorAlt: '#221C15',
    floorGroove: '#0D0A08',
    floorInlay: '#EBB63E',
    wallFacade: '#292118',
    wallFacadeDark: '#16110C',
    wallTop: '#4C3D24',
    wallTopEdge: '#7D6335',
    wallTrim: '#F2C04B',
    accent: '#F2B830',
    accentSecondary: '#E04F2E',
    shadowColor: 'rgba(6, 4, 2, 0.65)',
    gearColor: 'rgba(176, 132, 48, 0.22)',
    gearStroke: 'rgba(242, 192, 75, 0.34)',
  },
} as const;

const TILE_SIZE = 256;
const EXTRUSION_WALL = 18;
const EXTRUSION_PILLAR = 24;

/**
 * Draws a crisp procedural clockwork gear centered at (cx, cy).
 * Shared utility used by TileTextures, WorldRenderer, EntityRenderer, and BossRenderer.
 */
export function drawGearShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  teeth: number,
  rotation: number,
  spokes = 6,
  hubRadius?: number,
): void {
  const safeTeeth = Math.max(4, Math.floor(teeth));
  const step = (Math.PI * 2) / safeTeeth;
  const toothHalf = step * 0.26;
  const rootHalf = step * 0.16;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);

  ctx.beginPath();
  for (let i = 0; i < safeTeeth; i += 1) {
    const base = i * step;
    const a0 = base - toothHalf;
    const a1 = base - rootHalf;
    const a2 = base + rootHalf;
    const a3 = base + toothHalf;

    const x0 = Math.cos(a0) * innerRadius;
    const y0 = Math.sin(a0) * innerRadius;
    if (i === 0) {
      ctx.moveTo(x0, y0);
    } else {
      ctx.lineTo(x0, y0);
    }
    ctx.lineTo(Math.cos(a1) * outerRadius, Math.sin(a1) * outerRadius);
    ctx.lineTo(Math.cos(a2) * outerRadius, Math.sin(a2) * outerRadius);
    ctx.lineTo(Math.cos(a3) * innerRadius, Math.sin(a3) * innerRadius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner cutout ring & spokes
  const ringR = innerRadius * 0.72;
  const coreR = hubRadius ?? innerRadius * 0.28;
  if (ringR > coreR + 3) {
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();

    if (spokes > 0) {
      for (let s = 0; s < spokes; s += 1) {
        const ang = (s / spokes) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * coreR, Math.sin(ang) * coreR);
        ctx.lineTo(Math.cos(ang) * ringR, Math.sin(ang) * ringR);
        ctx.stroke();
      }
    }
  }

  // Center axle hub
  ctx.beginPath();
  ctx.arc(0, 0, coreR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function drawBrassRivet(ctx: CanvasRenderingContext2D, x: number, y: number, r = 2.6): void {
  ctx.fillStyle = '#0F0C0A';
  ctx.beginPath();
  ctx.arc(x + 0.8, y + 0.8, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#B8873A';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F0CF82';
  ctx.beginPath();
  ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Chapter 1: Sunless Foundry — riveted dark iron grates, recessed ember channels, brass bolts.
 */
function paintFoundryTile(ctx: CanvasRenderingContext2D): void {
  const s = TILE_SIZE;
  ctx.fillStyle = '#1E1916';
  ctx.fillRect(0, 0, s, s);

  // Recessed molten ember sub-channels running along 128px axes
  const channelWidth = 10;
  ctx.fillStyle = '#110D0B';
  ctx.fillRect(s / 2 - channelWidth / 2, 0, channelWidth, s);
  ctx.fillRect(0, s / 2 - channelWidth / 2, s, channelWidth);

  const vGrad = ctx.createLinearGradient(s / 2 - 4, 0, s / 2 + 4, 0);
  vGrad.addColorStop(0, 'rgba(224, 79, 46, 0.05)');
  vGrad.addColorStop(0.5, 'rgba(235, 108, 42, 0.42)');
  vGrad.addColorStop(1, 'rgba(224, 79, 46, 0.05)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(s / 2 - 4, 0, 8, s);

  const hGrad = ctx.createLinearGradient(0, s / 2 - 4, 0, s / 2 + 4);
  hGrad.addColorStop(0, 'rgba(224, 79, 46, 0.05)');
  hGrad.addColorStop(0.5, 'rgba(235, 108, 42, 0.42)');
  hGrad.addColorStop(1, 'rgba(224, 79, 46, 0.05)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, s / 2 - 4, s, 8);

  // Iron grate crossbars over ember channels
  ctx.fillStyle = '#2B231E';
  for (let i = 6; i < s; i += 16) {
    ctx.fillRect(s / 2 - 6, i, 12, 5);
    ctx.fillRect(i, s / 2 - 6, 5, 12);
  }

  // Four heavy riveted iron plates
  const plateInset = 8;
  const half = s / 2;
  const quadrants: ReadonlyArray<[number, number]> = [
    [plateInset, plateInset],
    [half + plateInset, plateInset],
    [plateInset, half + plateInset],
    [half + plateInset, half + plateInset],
  ];
  const pw = half - plateInset * 2;

  for (let q = 0; q < quadrants.length; q += 1) {
    const [px, py] = quadrants[q];
    ctx.fillStyle = q % 2 === 0 ? '#241E1B' : '#29221E';
    ctx.fillRect(px, py, pw, pw);

    // Subtle brushed iron highlight bevel
    ctx.strokeStyle = 'rgba(217, 173, 109, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + pw, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py + pw);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(8, 6, 5, 0.7)';
    ctx.beginPath();
    ctx.moveTo(px + pw, py);
    ctx.lineTo(px + pw, py + pw);
    ctx.lineTo(px, py + pw);
    ctx.stroke();

    // Inner recessed floor grate slots on alternating plates
    if (q === 0 || q === 3) {
      ctx.fillStyle = '#15110F';
      for (let g = 18; g < pw - 16; g += 14) {
        ctx.fillRect(px + 20, py + g, pw - 40, 5);
        ctx.fillStyle = 'rgba(224, 79, 46, 0.16)';
        ctx.fillRect(px + 22, py + g + 1, pw - 44, 2);
        ctx.fillStyle = '#15110F';
      }
    } else {
      // Hammered diamond tread etching
      ctx.strokeStyle = 'rgba(130, 102, 74, 0.12)';
      ctx.lineWidth = 1;
      for (let d = 22; d < pw - 14; d += 22) {
        for (let e = 22; e < pw - 14; e += 22) {
          ctx.beginPath();
          ctx.moveTo(px + d - 4, py + e);
          ctx.lineTo(px + d + 4, py + e);
          ctx.moveTo(px + d, py + e - 4);
          ctx.lineTo(px + d, py + e + 4);
          ctx.stroke();
        }
      }
    }

    // Brass corner bolts
    drawBrassRivet(ctx, px + 9, py + 9, 2.5);
    drawBrassRivet(ctx, px + pw - 9, py + 9, 2.5);
    drawBrassRivet(ctx, px + 9, py + pw - 9, 2.5);
    drawBrassRivet(ctx, px + pw - 9, py + pw - 9, 2.5);
  }

  // Central bronze intersection junction medallion
  ctx.fillStyle = '#332820';
  ctx.strokeStyle = '#9E7334';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(half, half, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(235, 114, 46, 0.55)';
  ctx.beginPath();
  ctx.arc(half, half, 4.5, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Chapter 2: Verdigris Aqueducts — weathered limestone flagstones, oxidized copper inlays,
 * and shallow shimmering water runoff channels.
 */
function paintAqueductsTile(ctx: CanvasRenderingContext2D): void {
  const s = TILE_SIZE;
  ctx.fillStyle = '#15201E';
  ctx.fillRect(0, 0, s, s);

  // Staggered weathered limestone flagstones (4 rows)
  const rowH = 64;
  const tones = ['#23322F', '#273734', '#21302D', '#2A3B37', '#1F2D2A'];
  for (let row = 0; row < 4; row += 1) {
    const y = row * rowH;
    const offset = row % 2 === 0 ? 0 : 64;
    const widths = row % 2 === 0 ? [128, 128] : [64, 128, 64];
    let cursor = 0;
    for (let i = 0; i < widths.length; i += 1) {
      const w = widths[i];
      const toneIdx = (row * 3 + i * 2 + (offset > 0 ? 1 : 0)) % tones.length;
      const pad = 2.5;

      ctx.fillStyle = tones[toneIdx];
      ctx.fillRect(cursor + pad, y + pad, w - pad * 2, rowH - pad * 2);

      // Subtle stone top-left highlight & bottom-right bevel
      ctx.strokeStyle = 'rgba(176, 206, 196, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cursor + w - pad, y + pad);
      ctx.lineTo(cursor + pad, y + pad);
      ctx.lineTo(cursor + pad, y + rowH - pad);
      ctx.stroke();

      // Subtle weathered limestone speckles
      ctx.fillStyle = 'rgba(198, 182, 148, 0.05)';
      ctx.fillRect(cursor + 12, y + 14, 18, 6);
      ctx.fillRect(cursor + w - 34, y + rowH - 22, 16, 5);

      cursor += w;
    }
  }

  // Shallow shimmering water runoff channel across horizontal center
  const canalY = 114;
  const canalH = 28;
  ctx.fillStyle = '#112524';
  ctx.fillRect(0, canalY, s, canalH);

  const waterGrad = ctx.createLinearGradient(0, canalY, 0, canalY + canalH);
  waterGrad.addColorStop(0, 'rgba(34, 122, 112, 0.55)');
  waterGrad.addColorStop(0.5, 'rgba(66, 176, 158, 0.45)');
  waterGrad.addColorStop(1, 'rgba(26, 98, 92, 0.55)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, canalY + 3, s, canalH - 6);

  // Shimmering water current streaks
  ctx.strokeStyle = 'rgba(168, 238, 224, 0.34)';
  ctx.lineWidth = 1.2;
  for (let x = 14; x < s; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, canalY + 10);
    ctx.quadraticCurveTo(x + 14, canalY + 7, x + 28, canalY + 11);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + 18, canalY + 18);
    ctx.quadraticCurveTo(x + 30, canalY + 21, x + 40, canalY + 17);
    ctx.stroke();
  }

  // Verdigris bronze coping borders along the water channel
  ctx.fillStyle = '#3E7A70';
  ctx.fillRect(0, canalY - 3, s, 3);
  ctx.fillRect(0, canalY + canalH, s, 3);
  ctx.fillStyle = '#B8955E';
  for (let x = 16; x < s; x += 64) {
    ctx.fillRect(x, canalY - 3, 18, 2);
    ctx.fillRect(x + 32, canalY + canalH + 1, 18, 2);
  }

  // Oxidized verdigris geometric diamond inlays in upper/lower flagstones
  ctx.strokeStyle = 'rgba(72, 184, 166, 0.32)';
  ctx.lineWidth = 1.5;
  const diamonds: ReadonlyArray<[number, number]> = [
    [64, 32],
    [192, 32],
    [128, 224],
  ];
  for (const [dx, dy] of diamonds) {
    ctx.beginPath();
    ctx.moveTo(dx, dy - 12);
    ctx.lineTo(dx + 16, dy);
    ctx.lineTo(dx, dy + 12);
    ctx.lineTo(dx - 16, dy);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = 'rgba(196, 160, 104, 0.35)';
    ctx.beginPath();
    ctx.arc(dx, dy, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Chapter 3: Obsidian Spire — hexagonal basalt tiles with thin inlaid gold clock-tick meridians.
 */
function paintSpireTile(ctx: CanvasRenderingContext2D): void {
  const s = TILE_SIZE;
  ctx.fillStyle = '#121110';
  ctx.fillRect(0, 0, s, s);

  // Seamless flat-top hexagonal basalt lattice
  // Tileable grid dimensions: dx = 64, dy = 64 (slightly elongated architectural hex)
  const hexRx = 34;
  const hexRy = 30;
  const cols = 5;
  const rows = 5;

  for (let r = -1; r <= rows; r += 1) {
    for (let c = -1; c <= cols; c += 1) {
      const cx = c * 64 + (r % 2 !== 0 ? 32 : 0);
      const cy = r * 64;

      ctx.beginPath();
      for (let v = 0; v < 6; v += 1) {
        const ang = (Math.PI / 3) * v + Math.PI / 6;
        const vx = cx + Math.cos(ang) * (hexRx - 2);
        const vy = cy + Math.sin(ang) * (hexRy - 2);
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();

      const shade = (Math.abs(c * 7 + r * 11) % 3);
      ctx.fillStyle = shade === 0 ? '#1C1A18' : shade === 1 ? '#221F1C' : '#191715';
      ctx.fill();

      ctx.strokeStyle = 'rgba(217, 164, 56, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Subtle inner obsidian facet bevel
      ctx.beginPath();
      for (let v = 0; v < 6; v += 1) {
        const ang = (Math.PI / 3) * v + Math.PI / 6;
        const vx = cx + Math.cos(ang) * (hexRx - 8);
        const vy = cy + Math.sin(ang) * (hexRy - 8);
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(255, 232, 180, 0.04)';
      ctx.stroke();
    }
  }

  // Thin inlaid parchment-gold clock-tick meridians
  ctx.strokeStyle = 'rgba(217, 164, 56, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(s / 2, 0);
  ctx.lineTo(s / 2, s);
  ctx.moveTo(0, s / 2);
  ctx.lineTo(s, s / 2);
  ctx.stroke();

  // Meridian tick notches
  ctx.strokeStyle = 'rgba(242, 198, 98, 0.45)';
  for (let t = 16; t < s; t += 32) {
    ctx.beginPath();
    ctx.moveTo(s / 2 - 5, t);
    ctx.lineTo(s / 2 + 5, t);
    ctx.moveTo(t, s / 2 - 5);
    ctx.lineTo(t, s / 2 + 5);
    ctx.stroke();
  }

  // Central compass escapement star
  ctx.strokeStyle = 'rgba(232, 182, 74, 0.45)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 18, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#D99B26';
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 3, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Chapter 4: Astral Observatory — carved astronomical sandstone astrolabe rings & star-chart bronze tracks.
 */
function paintObservatoryTile(ctx: CanvasRenderingContext2D): void {
  const s = TILE_SIZE;
  ctx.fillStyle = '#2B2018';
  ctx.fillRect(0, 0, s, s);

  // Carved sunlit sandstone ashlar blocks
  const blockSize = 64;
  const sandstoneTones = ['#32261D', '#372A20', '#2E221A', '#3B2D22'];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const bx = col * blockSize;
      const by = row * blockSize;
      ctx.fillStyle = sandstoneTones[(row * 5 + col * 3) % sandstoneTones.length];
      ctx.fillRect(bx + 1.5, by + 1.5, blockSize - 3, blockSize - 3);

      // Subtle warm sandstone grain lines
      ctx.strokeStyle = 'rgba(222, 182, 122, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx + 8, by + 20 + ((col * 7) % 14));
      ctx.lineTo(bx + blockSize - 10, by + 20 + ((col * 7) % 14));
      ctx.stroke();
    }
  }

  // Recessed bronze star-chart orthogonal tracks
  ctx.strokeStyle = 'rgba(206, 152, 74, 0.36)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, s - 2, s - 2);

  // Diagonal celestial sighting lines
  ctx.strokeStyle = 'rgba(218, 170, 92, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s, s);
  ctx.moveTo(s, 0);
  ctx.lineTo(0, s);
  ctx.stroke();

  // Carved astronomical astrolabe ring centered in tile
  const cx = s / 2;
  const cy = s / 2;
  ctx.strokeStyle = 'rgba(214, 162, 78, 0.44)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(214, 162, 78, 0.28)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 76, 0, Math.PI * 2);
  ctx.stroke();

  // Degree tick marks around astrolabe ring
  for (let i = 0; i < 24; i += 1) {
    const ang = (i / 24) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? 72 : 78;
    const r1 = 88;
    ctx.strokeStyle = major ? 'rgba(240, 194, 102, 0.58)' : 'rgba(204, 154, 78, 0.35)';
    ctx.lineWidth = major ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    ctx.stroke();
  }

  // Offset orbital bronze ellipse & brass star-studs
  ctx.strokeStyle = 'rgba(224, 96, 48, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx + 14, cy - 10, 46, 0, Math.PI * 2);
  ctx.stroke();

  drawBrassRivet(ctx, cx, cy, 3.2);
  drawBrassRivet(ctx, cx + 88, cy, 2.2);
  drawBrassRivet(ctx, cx - 88, cy, 2.2);
  drawBrassRivet(ctx, cx, cy + 88, 2.2);
  drawBrassRivet(ctx, cx, cy - 88, 2.2);
}

/**
 * Chapter 5: Zero Hour Sanctum — translucent obsidian glass slabs over golden sundial etchings
 * and recessed brass clockwork inlays.
 */
function paintSanctumTile(ctx: CanvasRenderingContext2D): void {
  const s = TILE_SIZE;
  ctx.fillStyle = '#14110D';
  ctx.fillRect(0, 0, s, s);

  // Sub-glass recessed static clockwork etching
  ctx.fillStyle = 'rgba(138, 102, 38, 0.14)';
  ctx.strokeStyle = 'rgba(232, 182, 68, 0.24)';
  ctx.lineWidth = 1.2;
  drawGearShape(ctx, 64, 64, 42, 34, 12, 0.2, 4, 10);
  drawGearShape(ctx, 192, 192, 46, 38, 14, -0.35, 6, 11);

  // Translucent dark obsidian glass panes (2x2 grid)
  const pane = 128;
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const px = col * pane;
      const py = row * pane;

      const glassGrad = ctx.createLinearGradient(px, py, px + pane, py + pane);
      glassGrad.addColorStop(0, 'rgba(38, 31, 22, 0.72)');
      glassGrad.addColorStop(0.5, 'rgba(22, 18, 14, 0.62)');
      glassGrad.addColorStop(1, 'rgba(46, 36, 22, 0.74)');
      ctx.fillStyle = glassGrad;
      ctx.fillRect(px + 3, py + 3, pane - 6, pane - 6);

      // Diagonal glass specular gleam
      ctx.strokeStyle = 'rgba(248, 226, 168, 0.08)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 14, py + 12);
      ctx.lineTo(px + 54, py + 12);
      ctx.moveTo(px + 12, py + 14);
      ctx.lineTo(px + 12, py + 44);
      ctx.stroke();

      // Golden inlay frame border
      ctx.strokeStyle = 'rgba(236, 184, 66, 0.34)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 3, py + 3, pane - 6, pane - 6);

      // Corner gold brackets
      drawBrassRivet(ctx, px + 10, py + 10, 2.2);
      drawBrassRivet(ctx, px + pane - 10, py + pane - 10, 2.2);
    }
  }

  // Central golden sundial crosshairs
  ctx.strokeStyle = 'rgba(242, 192, 75, 0.42)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(242, 184, 48, 0.55)';
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 4, 0, Math.PI * 2);
  ctx.fill();
}

export class TileTextureCache {
  private readonly tileCanvases = new Map<ChapterId, HTMLCanvasElement>();
  private readonly patternCache = new WeakMap<
    CanvasRenderingContext2D,
    Map<ChapterId, CanvasPattern | null>
  >();

  public getTheme(chapterId: ChapterId): BiomeVisualTheme {
    return BIOME_THEMES[chapterId];
  }

  /**
   * Lazily generates and caches the procedural offscreen tile canvas for a biome.
   * Returns null in non-DOM / SSR environments.
   */
  public getFloorTileCanvas(chapterId: ChapterId): HTMLCanvasElement | null {
    const existing = this.tileCanvases.get(chapterId);
    if (existing) {
      return existing;
    }

    const canvas = createOffscreenCanvas(TILE_SIZE, TILE_SIZE);
    if (!canvas) {
      return null;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }

    switch (chapterId) {
      case 1:
        paintFoundryTile(ctx);
        break;
      case 2:
        paintAqueductsTile(ctx);
        break;
      case 3:
        paintSpireTile(ctx);
        break;
      case 4:
        paintObservatoryTile(ctx);
        break;
      case 5:
        paintSanctumTile(ctx);
        break;
    }

    this.tileCanvases.set(chapterId, canvas);
    return canvas;
  }

  /**
   * Returns a cached CanvasPattern per (CanvasRenderingContext2D, ChapterId) pair.
   * Never calls `createPattern` per frame!
   */
  public getFloorPattern(
    ctx: CanvasRenderingContext2D,
    chapterId: ChapterId,
  ): CanvasPattern | null {
    let ctxMap = this.patternCache.get(ctx);
    if (!ctxMap) {
      ctxMap = new Map<ChapterId, CanvasPattern | null>();
      this.patternCache.set(ctx, ctxMap);
    }

    if (ctxMap.has(chapterId)) {
      return ctxMap.get(chapterId) ?? null;
    }

    const tile = this.getFloorTileCanvas(chapterId);
    const pattern = tile ? ctx.createPattern(tile, 'repeat') : null;
    ctxMap.set(chapterId, pattern);
    return pattern;
  }

  /**
   * Pre-warms all 5 biome offscreen canvases (optional, safe to call on startup).
   */
  public prewarmAll(): void {
    const chapters: readonly ChapterId[] = [1, 2, 3, 4, 5];
    for (const id of chapters) {
      this.getFloorTileCanvas(id);
    }
  }

  /**
   * Draws the tiled biome floor in ONE pattern fillRect + subtle biome floor landmarks.
   */
  public renderFloor(
    ctx: CanvasRenderingContext2D,
    chapterId: ChapterId,
    worldWidth: number,
    worldHeight: number,
    timeSec: number,
    bossArena?: Rect | null,
  ): void {
    const theme = BIOME_THEMES[chapterId];
    const pattern = this.getFloorPattern(ctx, chapterId);

    ctx.save();
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, worldWidth, worldHeight);
    } else {
      ctx.fillStyle = theme.floorBase;
      ctx.fillRect(0, 0, worldWidth, worldHeight);
    }

    // Subtle animated biome floor accent
    if (chapterId === 1) {
      // Soft pulsing ember glow along main foundry grates + rising diagonal heat-shimmer bands
      const pulse = 0.05 + 0.03 * Math.sin(timeSec * 2.1);
      ctx.fillStyle = `rgba(224, 79, 46, ${pulse.toFixed(3)})`;
      ctx.fillRect(0, worldHeight * 0.5 - 12, worldWidth, 24);

      ctx.fillStyle = 'rgba(242, 128, 52, 0.045)';
      for (let b = 0; b < 3; b += 1) {
        const bandY = worldHeight - (((timeSec * 28 + b * (worldHeight / 3)) % (worldHeight + 120)) - 60);
        const wave = Math.sin(timeSec * 2.4 + b * 2.1) * 14;
        ctx.fillRect(0, bandY + wave, worldWidth, 22);
      }
    } else if (chapterId === 2) {
      // Gentle water-light caustics drifting horizontally + suspended frozen water droplets
      const shimmerShift = (timeSec * 24) % 256;
      ctx.strokeStyle = 'rgba(120, 224, 206, 0.09)';
      ctx.lineWidth = 2;
      for (let y = 128; y < worldHeight; y += 256) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(worldWidth, y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(164, 242, 228, 0.08)';
        for (let x = shimmerShift; x < worldWidth; x += 256) {
          ctx.fillRect(x, y - 5, 42, 3);
        }
      }
      // 12 deterministic suspended frozen water droplet pearls bobbing gently
      for (let i = 0; i < 12; i += 1) {
        const dx = ((i * 197 + 120) % Math.max(200, worldWidth - 160)) + 80;
        const dy = ((i * 149 + 96) % Math.max(200, worldHeight - 160)) + 80;
        const bob = Math.sin(timeSec * 2.2 + i * 1.1) * 2.2;
        ctx.fillStyle = 'rgba(155, 245, 230, 0.28)';
        ctx.beginPath();
        ctx.arc(dx, dy + bob, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(216, 255, 246, 0.85)';
        ctx.beginPath();
        ctx.arc(dx - 0.8, dy + bob - 0.8, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (chapterId === 3) {
      // Chapter 3 Obsidian Spire: monumental 12-second sweeping clock-hand shadow + slow minute hand
      const cx = worldWidth * 0.5;
      const cy = worldHeight * 0.5;
      const reach = Math.hypot(worldWidth, worldHeight) * 0.58;
      const handAngle = (timeSec / 12) * Math.PI * 2 - Math.PI * 0.5;
      const minuteAngle = (timeSec / 720) * Math.PI * 2 - Math.PI * 0.5;

      // Subtle slow minute shadow
      ctx.strokeStyle = 'rgba(6, 5, 4, 0.18)';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(minuteAngle) * reach * 0.72, cy + Math.sin(minuteAngle) * reach * 0.72);
      ctx.stroke();

      // Monumental sweeping 12-second shadow band with golden rim edge
      ctx.strokeStyle = 'rgba(6, 5, 4, 0.34)';
      ctx.lineWidth = 46;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(handAngle) * reach, cy + Math.sin(handAngle) * reach);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(242, 192, 75, 0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(handAngle) * reach, cy + Math.sin(handAngle) * reach);
      ctx.stroke();
    } else if (chapterId === 4) {
      // Monumental celestial meridian arcs + diagonal drifting Eclipse Corona light shafts
      const cx = worldWidth * 0.5;
      const cy = worldHeight * 0.5;
      ctx.strokeStyle = 'rgba(218, 174, 96, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 340, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 210, 0, Math.PI * 2);
      ctx.stroke();

      // 3 slow-drifting diagonal Eclipse Corona light shafts (~28 deg)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(0.49);
      for (let s = -1; s <= 1; s += 1) {
        const offset = s * 280 + Math.sin(timeSec * 0.35 + s * 1.7) * 55;
        const shaftGrad = ctx.createLinearGradient(offset - 65, 0, offset + 65, 0);
        shaftGrad.addColorStop(0, 'rgba(242, 184, 48, 0)');
        shaftGrad.addColorStop(0.45, 'rgba(242, 184, 48, 0.075)');
        shaftGrad.addColorStop(0.58, 'rgba(224, 79, 46, 0.055)');
        shaftGrad.addColorStop(1, 'rgba(242, 184, 48, 0)');
        ctx.fillStyle = shaftGrad;
        ctx.fillRect(offset - 65, -worldHeight, 130, worldHeight * 2);
      }
      ctx.restore();
    }

    // Boss arena inlaid floor boundary frame
    if (bossArena) {
      ctx.strokeStyle = theme.wallTrim;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(bossArena.x + 4, bossArena.y + 4, bossArena.w - 8, bossArena.h - 8);

      const arenaCx = bossArena.x + bossArena.w * 0.5;
      const arenaCy = bossArena.y + bossArena.h * 0.5;
      const arenaR = Math.min(bossArena.w, bossArena.h) * 0.34;
      ctx.beginPath();
      ctx.arc(arenaCx, arenaCy, arenaR, 0, Math.PI * 2);
      ctx.stroke();

      // 12 clock ticks around boss arena ring
      for (let i = 0; i < 12; i += 1) {
        const ang = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(arenaCx + Math.cos(ang) * (arenaR - 10), arenaCy + Math.sin(ang) * (arenaR - 10));
        ctx.lineTo(arenaCx + Math.cos(ang) * (arenaR + 6), arenaCy + Math.sin(ang) * (arenaR + 6));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  /**
   * Renders monumental recessed clockwork gears turning beneath the floor.
   * Especially dramatic in Chapter 5 (Zero Hour Sanctum) beneath translucent obsidian glass!
   */
  public renderBackgroundClockwork(
    ctx: CanvasRenderingContext2D,
    chapterId: ChapterId,
    worldWidth: number,
    worldHeight: number,
    timeSec: number,
    bossPhase: 1 | 2 | 3 = 1,
  ): void {
    const theme = BIOME_THEMES[chapterId];
    ctx.save();

    if (chapterId === 5) {
      // Colossal recessed golden sundial floor with rotating clockwork accelerating per Solis boss phase!
      const cx = worldWidth * 0.56;
      const cy = worldHeight * 0.5;
      const phaseSpeed = bossPhase === 3 ? 4.0 : bossPhase === 2 ? 2.1 : 1.0;
      const shudder =
        bossPhase >= 2
          ? Math.sin(timeSec * (bossPhase === 3 ? 42 : 24)) * (bossPhase === 3 ? 0.045 : 0.018)
          : 0;

      // Sub-glass counter-rotating brass gear train
      ctx.fillStyle = bossPhase === 3 ? 'rgba(176, 86, 28, 0.28)' : 'rgba(136, 98, 32, 0.22)';
      ctx.strokeStyle = bossPhase === 3 ? 'rgba(255, 168, 72, 0.45)' : 'rgba(242, 192, 75, 0.34)';
      ctx.lineWidth = 2;
      drawGearShape(ctx, cx, cy, 290, 264, 24, timeSec * 0.14 * phaseSpeed + shudder, 12, 54);
      drawGearShape(ctx, cx - 350, cy - 170, 148, 130, 16, -timeSec * 0.28 * phaseSpeed, 6, 30);
      drawGearShape(ctx, cx - 350, cy + 170, 148, 130, 16, -timeSec * 0.28 * phaseSpeed, 6, 30);
      drawGearShape(ctx, cx + 310, cy - 210, 124, 108, 14, -timeSec * 0.32 * phaseSpeed, 6, 26);
      drawGearShape(ctx, cx + 310, cy + 210, 124, 108, 14, -timeSec * 0.32 * phaseSpeed, 6, 26);

      // Golden recessed sundial spokes & Roman-style hour bands
      ctx.strokeStyle =
        bossPhase === 3
          ? `rgba(255, 140, 62, ${(0.38 + 0.14 * Math.sin(timeSec * 7)).toFixed(3)})`
          : 'rgba(242, 192, 75, 0.32)';
      ctx.lineWidth = bossPhase === 3 ? 3.2 : 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 340, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 195, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 12; i += 1) {
        const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
        const major = i % 3 === 0;
        ctx.strokeStyle = major
          ? 'rgba(247, 210, 106, 0.45)'
          : 'rgba(232, 178, 64, 0.26)';
        ctx.lineWidth = major ? 3 : 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 70, cy + Math.sin(ang) * 70);
        ctx.lineTo(cx + Math.cos(ang) * 340, cy + Math.sin(ang) * 340);
        ctx.stroke();
      }

      // Sweeping golden sundial gnomon hand (accelerates + shudders in P2/P3)
      const handAng = timeSec * 0.08 * phaseSpeed + shudder - Math.PI / 2;
      ctx.strokeStyle = 'rgba(255, 224, 128, 0.42)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(handAng) * 315, cy + Math.sin(handAng) * 315);
      ctx.stroke();

      // Phase 2/3 accelerating Zero Hour second hand
      if (bossPhase >= 2) {
        const secAng = timeSec * 0.45 * phaseSpeed - shudder * 1.4 - Math.PI / 2;
        ctx.strokeStyle = bossPhase === 3 ? 'rgba(255, 106, 56, 0.72)' : 'rgba(242, 192, 75, 0.46)';
        ctx.lineWidth = bossPhase === 3 ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(secAng) * 336, cy + Math.sin(secAng) * 336);
        ctx.stroke();
      }

      // Translucent obsidian glass glaze on top of the gearwork (pulses fiery gold in Phase 3)
      const glassAura = ctx.createRadialGradient(cx, cy, 40, cx, cy, 400);
      glassAura.addColorStop(
        0,
        bossPhase === 3 ? 'rgba(255, 148, 56, 0.16)' : 'rgba(242, 184, 48, 0.08)',
      );
      glassAura.addColorStop(0.6, 'rgba(20, 16, 12, 0.14)');
      glassAura.addColorStop(1, 'rgba(14, 11, 8, 0.02)');
      ctx.fillStyle = glassAura;
      ctx.beginPath();
      ctx.arc(cx, cy, 400, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Subtle recessed architectural clockwork machinery in Chapters 1–4
      ctx.fillStyle = theme.gearColor;
      ctx.strokeStyle = theme.gearStroke;
      ctx.lineWidth = 1.6;

      const g1x = worldWidth * 0.32;
      const g1y = worldHeight * 0.5;
      const g2x = worldWidth * 0.78;
      const g2y = worldHeight * 0.5;

      drawGearShape(ctx, g1x, g1y, 138, 122, 16, timeSec * 0.12, 6, 26);
      drawGearShape(ctx, g1x + 178, g1y - 125, 86, 74, 12, -timeSec * 0.19, 4, 18);
      drawGearShape(ctx, g2x, g2y, 168, 150, 18, -timeSec * 0.1, 8, 34);
    }

    ctx.restore();
  }

  /**
   * Renders a wall, pillar, foundry vat, canal, basalt monolith, sandstone ruin,
   * or dial pylon with crisp 2.5D top-down depth extrusion (cast shadow + facade + top cap).
   */
  public renderObstacle25D(
    ctx: CanvasRenderingContext2D,
    obstacle: ObstacleRenderItem,
    chapterId: ChapterId,
    timeSec: number,
  ): void {
    const theme = BIOME_THEMES[chapterId];
    const kind: ObstacleVisualKind = obstacle.kind ?? 'wall';
    const { x, y, w, h } = obstacle;

    // Special case: recessed aqueduct water canal (carved DOWN into floor, not extruded up)
    if (kind === 'aqueduct_canal') {
      this.renderAqueductCanal(ctx, obstacle, timeSec);
      return;
    }

    const isTall = kind === 'pillar' || kind === 'basalt_block' || kind === 'dial_pylon';
    const depth = isTall ? EXTRUSION_PILLAR : EXTRUSION_WALL;

    ctx.save();

    // 1. Directional ground cast shadow (warm dark SE drop shadow)
    ctx.fillStyle = theme.shadowColor;
    ctx.beginPath();
    ctx.moveTo(x + 8, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w + 14, y + h + 12);
    ctx.lineTo(x + 18, y + h + 12);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x + w, y + 6);
    ctx.lineTo(x + w + 14, y + 16);
    ctx.lineTo(x + w + 14, y + h + 12);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();

    // 2. Front vertical facade (lower face from y+h-depth to y+h)
    const facadeH = Math.min(depth, Math.max(10, h * 0.48));
    const topY = y - (depth - facadeH);
    const topH = h - facadeH + (depth - facadeH);

    const facadeGrad = ctx.createLinearGradient(x, y + h - facadeH, x, y + h);
    facadeGrad.addColorStop(0, theme.wallFacade);
    facadeGrad.addColorStop(1, theme.wallFacadeDark);
    ctx.fillStyle = facadeGrad;
    ctx.fillRect(x, y + h - facadeH, w, facadeH);

    // Masonry / panel seam lines on front facade
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.lineWidth = 1;
    for (let sx = x + 36; sx < x + w - 12; sx += 36) {
      ctx.beginPath();
      ctx.moveTo(sx, y + h - facadeH + 2);
      ctx.lineTo(sx, y + h - 1);
      ctx.stroke();
    }

    // Base plinth ambient occlusion strip
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillRect(x, y + h - 3, w, 3);

    // 3. Raised 2.5D top cap
    const capY = topY;
    const capH = Math.max(8, topH);
    ctx.fillStyle = theme.wallTop;
    ctx.fillRect(x, capY, w, capH);

    // Inner recessed bevel panel on top cap
    if (w > 22 && capH > 22) {
      ctx.fillStyle = theme.wallFacade;
      ctx.fillRect(x + 5, capY + 5, w - 10, capH - 10);
      ctx.strokeStyle = 'rgba(255, 238, 198, 0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 5.5, capY + 5.5, w - 11, capH - 11);
    }

    // Crisp outer top-cap edge highlights
    ctx.strokeStyle = theme.wallTopEdge;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 0.8, capY + 0.8, w - 1.6, capH - 1.6);

    // Brass lip separating top cap from front facade
    ctx.fillStyle = theme.wallTrim;
    ctx.globalAlpha = 0.72;
    ctx.fillRect(x + 1, y + h - facadeH - 1.5, w - 2, 2.5);
    ctx.globalAlpha = 1;

    // 4. Kind-specific architectural detailing
    if (kind === 'foundry_vat') {
      this.paintFoundryVatContents(ctx, x, capY, w, capH, timeSec);
    } else if (kind === 'pillar') {
      this.paintPillarMedallion(ctx, x, capY, w, capH, theme);
    } else if (kind === 'basalt_block') {
      this.paintBasaltFractures(ctx, x, capY, w, capH, theme);
    } else if (kind === 'sandstone_ruin') {
      this.paintSandstoneCarvings(ctx, x, capY, w, capH, theme);
    } else if (kind === 'dial_pylon') {
      this.paintDialPylonCrest(ctx, x, capY, w, capH, timeSec, theme);
    } else if (w >= 48 && capH >= 24) {
      // Standard wall brass corner bolts every 128px along long walls
      const step = 128;
      for (let rx = x + 16; rx < x + w - 12; rx += step) {
        drawBrassRivet(ctx, rx, capY + Math.min(12, capH * 0.5), 2.2);
      }
    }

    ctx.restore();
  }

  private renderAqueductCanal(
    ctx: CanvasRenderingContext2D,
    obs: ObstacleRenderItem,
    timeSec: number,
  ): void {
    const { x, y, w, h } = obs;
    ctx.save();

    // Carved limestone stone rim
    ctx.fillStyle = '#384F4A';
    ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
    ctx.strokeStyle = '#C4A068';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - 3.5, y - 3.5, w + 7, h + 7);

    // Recessed deep shadow edge
    ctx.fillStyle = '#0D1E1D';
    ctx.fillRect(x, y, w, h);

    // Shimmering deep verdigris water basin
    const grad = ctx.createLinearGradient(x, y, x + w, y);
    grad.addColorStop(0, '#164540');
    grad.addColorStop(0.5, '#26786D');
    grad.addColorStop(1, '#15423D');
    ctx.fillStyle = grad;
    ctx.fillRect(x + 4, y + 6, w - 8, h - 10);

    // Flowing vertical water current lines
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 4, y + 6, w - 8, h - 10);
    ctx.clip();

    const flowOffset = (timeSec * 38) % 36;
    ctx.strokeStyle = 'rgba(154, 238, 224, 0.35)';
    ctx.lineWidth = 1.6;
    for (let cy = y - 36 + flowOffset; cy < y + h + 36; cy += 36) {
      ctx.beginPath();
      ctx.moveTo(x + 12, cy);
      ctx.quadraticCurveTo(x + w * 0.5, cy + 8, x + w - 12, cy + 2);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(220, 250, 244, 0.22)';
    ctx.lineWidth = 1;
    for (let cx = x + 18; cx < x + w - 12; cx += 24) {
      ctx.beginPath();
      ctx.moveTo(cx, y + 6);
      ctx.lineTo(cx, y + h - 4);
      ctx.stroke();
    }
    ctx.restore();

    // Inner recess cast shadow under top rim
    ctx.fillStyle = 'rgba(6, 14, 13, 0.45)';
    ctx.fillRect(x, y, w, 7);

    // Waterfall mist spray puffs billowing softly along stone coping edges
    for (let m = 0; m < 4; m += 1) {
      const py = y + ((m + 0.5) / 4) * h;
      const sway = Math.sin(timeSec * 1.8 + m * 1.4) * 3;
      const mistA = 0.14 + 0.08 * Math.sin(timeSec * 2.2 + m);
      ctx.fillStyle = `rgba(195, 248, 240, ${mistA.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x + 4 + sway, py, 9, 0, Math.PI * 2);
      ctx.arc(x + w - 4 - sway, py, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5 suspended frozen water droplets hovering over the rushing canal
    for (let d = 0; d < 5; d += 1) {
      const dx = x + 14 + ((d * 37) % Math.max(16, w - 28));
      const dy = y + 18 + ((d * 53) % Math.max(16, h - 36)) + Math.sin(timeSec * 2.6 + d) * 2.2;
      ctx.fillStyle = 'rgba(180, 250, 242, 0.72)';
      ctx.beginPath();
      ctx.arc(dx, dy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private paintFoundryVatContents(
    ctx: CanvasRenderingContext2D,
    x: number,
    capY: number,
    w: number,
    capH: number,
    timeSec: number,
  ): void {
    const pad = 11;
    const vx = x + pad;
    const vy = capY + pad;
    const vw = Math.max(12, w - pad * 2);
    const vh = Math.max(12, capH - pad * 2);

    const pulse = 0.85 + 0.15 * Math.sin(timeSec * 3.4 + x * 0.02);
    const grad = ctx.createRadialGradient(
      vx + vw * 0.5,
      vy + vh * 0.5,
      4,
      vx + vw * 0.5,
      vy + vh * 0.5,
      Math.max(vw, vh) * 0.65,
    );
    grad.addColorStop(0, `rgba(255, 214, 108, ${pulse.toFixed(2)})`);
    grad.addColorStop(0.55, '#E04F2E');
    grad.addColorStop(1, '#782214');

    ctx.fillStyle = grad;
    ctx.fillRect(vx, vy, vw, vh);

    // Floating dark slag islands & simmering bubbles
    ctx.fillStyle = 'rgba(38, 18, 12, 0.52)';
    ctx.beginPath();
    ctx.ellipse(
      vx + vw * 0.35 + Math.sin(timeSec * 0.9) * 4,
      vy + vh * 0.38,
      vw * 0.18,
      vh * 0.1,
      0.2,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 232, 160, 0.72)';
    const bx = vx + vw * 0.62;
    const by = vy + vh * 0.62;
    const br = 3 + 2.5 * ((timeSec * 1.4 + x) % 1);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();

    // Rising heat-shimmer waves & 3 ascending molten slag ember motes
    ctx.strokeStyle = 'rgba(255, 208, 128, 0.22)';
    ctx.lineWidth = 1.4;
    for (let wIdx = 0; wIdx < 2; wIdx += 1) {
      const wy = vy + vh * (0.3 + wIdx * 0.35) + Math.sin(timeSec * 3 + wIdx) * 3;
      ctx.beginPath();
      ctx.moveTo(vx + 6, wy);
      ctx.quadraticCurveTo(vx + vw * 0.5, wy - 4, vx + vw - 6, wy);
      ctx.stroke();
    }
    for (let m = 0; m < 3; m += 1) {
      const frac = (timeSec * 0.85 + m * 0.33 + x * 0.01) % 1;
      const mx = vx + vw * (0.25 + m * 0.25) + Math.sin(timeSec * 4 + m) * 4;
      const my = vy + vh * 0.75 - frac * (vh * 0.9 + 14);
      ctx.fillStyle = `rgba(255, 224, 138, ${(1 - frac).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(mx, my, 2.1 * (1 - frac * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    // Heavy iron corner clamps
    drawBrassRivet(ctx, x + 6, capY + 6, 2.6);
    drawBrassRivet(ctx, x + w - 6, capY + 6, 2.6);
    drawBrassRivet(ctx, x + 6, capY + capH - 6, 2.6);
    drawBrassRivet(ctx, x + w - 6, capY + capH - 6, 2.6);
  }

  private paintPillarMedallion(
    ctx: CanvasRenderingContext2D,
    x: number,
    capY: number,
    w: number,
    capH: number,
    theme: BiomeVisualTheme,
  ): void {
    const cx = x + w * 0.5;
    const cy = capY + capH * 0.5;
    const r = Math.min(w, capH) * 0.28;

    ctx.strokeStyle = theme.wallTrim;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = theme.accent;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    drawBrassRivet(ctx, x + 8, capY + 8, 2.2);
    drawBrassRivet(ctx, x + w - 8, capY + 8, 2.2);
    drawBrassRivet(ctx, x + 8, capY + capH - 8, 2.2);
    drawBrassRivet(ctx, x + w - 8, capY + capH - 8, 2.2);
  }

  private paintBasaltFractures(
    ctx: CanvasRenderingContext2D,
    x: number,
    capY: number,
    w: number,
    capH: number,
    theme: BiomeVisualTheme,
  ): void {
    ctx.strokeStyle = theme.wallTrim;
    ctx.globalAlpha = 0.52;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.2, capY + 6);
    ctx.lineTo(x + w * 0.48, capY + capH * 0.46);
    ctx.lineTo(x + w * 0.78, capY + capH * 0.72);
    ctx.moveTo(x + w * 0.48, capY + capH * 0.46);
    ctx.lineTo(x + w * 0.24, capY + capH - 8);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private paintSandstoneCarvings(
    ctx: CanvasRenderingContext2D,
    x: number,
    capY: number,
    w: number,
    capH: number,
    theme: BiomeVisualTheme,
  ): void {
    ctx.strokeStyle = theme.wallTrim;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x + 9, capY + 9, Math.max(4, w - 18), Math.max(4, capH - 18));

    const cx = x + w * 0.5;
    const cy = capY + capH * 0.5;
    const r = Math.min(w, capH) * 0.24;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private paintDialPylonCrest(
    ctx: CanvasRenderingContext2D,
    x: number,
    capY: number,
    w: number,
    capH: number,
    timeSec: number,
    theme: BiomeVisualTheme,
  ): void {
    const cx = x + w * 0.5;
    const cy = capY + capH * 0.5;
    const r = Math.min(w, capH) * 0.34;
    const glow = 0.55 + 0.35 * Math.sin(timeSec * 2.6 + x * 0.03);

    ctx.strokeStyle = theme.wallTrim;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // 4 solar needle points
    ctx.fillStyle = `rgba(242, 192, 75, ${glow.toFixed(2)})`;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2 + timeSec * 0.35;
      const rad = i % 2 === 0 ? r * 0.92 : r * 0.36;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
}

export const tileTextureCache = new TileTextureCache();
