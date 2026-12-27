/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Bespoke multi-part articulated 2D rigs & telegraph renderer for all 5 Bosses:
 * - vulkan (Crucible Warden)
 * - maren (Clepsydra Oracle)
 * - vex (Knight of the Severed Minute)
 * - eclipse_engine (Twin Chrono-Engine)
 * - solis (Sovereign of Zero Hour)
 */

import type { BossId, BossState } from '../types/game';
import { drawGearShape } from './TileTextures';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeBossId(raw: string): BossId {
  const lower = raw.toLowerCase();
  if (lower.startsWith('vulkan')) return 'vulkan';
  if (lower.startsWith('maren')) return 'maren';
  if (lower.startsWith('vex')) return 'vex';
  if (lower.startsWith('eclipse')) return 'eclipse_engine';
  return 'solis';
}

export class BossRenderer {
  // ---------------------------------------------------------------------------
  // BOSS TELEGRAPH SHAPES (GROUND LAYER)
  // ---------------------------------------------------------------------------

  public renderTelegraph(
    ctx: CanvasRenderingContext2D,
    boss: BossState,
    timeSec: number,
    highContrast = false,
  ): void {
    if (boss.state === 'defeated' || boss.telegraphKind === 'none') {
      return;
    }

    const progress = clamp(boss.telegraphProgress, 0, 1);
    const pulse = 0.72 + 0.28 * Math.sin(timeSec * 24);
    const fillBase = highContrast
      ? `rgba(255, 76, 32, ${(0.18 + progress * 0.28).toFixed(2)})`
      : `rgba(224, 79, 46, ${(0.12 + progress * 0.22).toFixed(2)})`;
    const fillInner = highContrast
      ? `rgba(255, 198, 72, ${(0.22 + progress * 0.36).toFixed(2)})`
      : `rgba(242, 162, 54, ${(0.16 + progress * 0.3).toFixed(2)})`;
    const strokeEdge = highContrast
      ? `rgba(255, 232, 118, ${(0.92 * pulse).toFixed(2)})`
      : `rgba(247, 194, 82, ${(0.82 * pulse).toFixed(2)})`;

    ctx.save();

    switch (boss.telegraphKind) {
      case 'aoe': {
        const tx = boss.telegraphPos.x;
        const ty = boss.telegraphPos.y;
        const r = Math.max(24, boss.telegraphRadius);

        // Outer danger boundary
        ctx.fillStyle = fillBase;
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.fill();

        // Charging inner slam fill
        ctx.fillStyle = fillInner;
        ctx.beginPath();
        ctx.arc(tx, ty, r * progress, 0, Math.PI * 2);
        ctx.fill();

        // Crisp segmented warning perimeter
        ctx.strokeStyle = strokeEdge;
        ctx.lineWidth = highContrast ? 3 : 2.2;
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.stroke();

        // Clockwork crosshair ticks
        ctx.strokeStyle = 'rgba(255, 232, 164, 0.72)';
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 8; i += 1) {
          const ang = (i / 8) * Math.PI * 2 + timeSec * 0.4;
          ctx.beginPath();
          ctx.moveTo(tx + Math.cos(ang) * (r - 10), ty + Math.sin(ang) * (r - 10));
          ctx.lineTo(tx + Math.cos(ang) * (r + 4), ty + Math.sin(ang) * (r + 4));
          ctx.stroke();
        }
        break;
      }

      case 'ring': {
        const tx = boss.telegraphPos.x;
        const ty = boss.telegraphPos.y;
        const maxR = Math.max(48, boss.telegraphRadius);
        const curR = maxR * (0.28 + 0.72 * progress);
        const band = Math.max(18, maxR * 0.22);

        ctx.strokeStyle = fillInner;
        ctx.lineWidth = band;
        ctx.beginPath();
        ctx.arc(tx, ty, curR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = strokeEdge;
        ctx.lineWidth = highContrast ? 3 : 2;
        ctx.beginPath();
        ctx.arc(tx, ty, curR + band * 0.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(8, curR - band * 0.5), 0, Math.PI * 2);
        ctx.stroke();
        break;
      }

      case 'line': {
        const len = Math.max(180, boss.telegraphRadius);
        const halfW = Math.max(18, boss.radius * 0.65);

        ctx.translate(boss.pos.x, boss.pos.y);
        ctx.rotate(boss.telegraphAngle);

        // Dash lane / beam corridor
        ctx.fillStyle = fillBase;
        ctx.fillRect(0, -halfW, len, halfW * 2);

        // Converging inner charge bar
        const chargeW = halfW * (0.18 + 0.82 * progress);
        ctx.fillStyle = fillInner;
        ctx.fillRect(0, -chargeW, len, chargeW * 2);

        // Crisp border rails
        ctx.strokeStyle = strokeEdge;
        ctx.lineWidth = highContrast ? 2.8 : 2;
        ctx.strokeRect(0, -halfW, len, halfW * 2);

        // Animated forward directional chevrons
        const flow = (timeSec * 160) % 44;
        ctx.strokeStyle = 'rgba(255, 240, 186, 0.75)';
        ctx.lineWidth = 2;
        for (let cx = flow; cx < len - 16; cx += 44) {
          ctx.beginPath();
          ctx.moveTo(cx - 10, -halfW * 0.55);
          ctx.lineTo(cx + 4, 0);
          ctx.lineTo(cx - 10, halfW * 0.55);
          ctx.stroke();
        }
        break;
      }

      case 'cone': {
        const reach = Math.max(110, boss.telegraphRadius);
        const halfSpread = 0.52;

        ctx.translate(boss.pos.x, boss.pos.y);
        ctx.rotate(boss.telegraphAngle);

        ctx.fillStyle = fillBase;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach, -halfSpread, halfSpread);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = fillInner;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach * progress, -halfSpread, halfSpread);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = strokeEdge;
        ctx.lineWidth = highContrast ? 2.8 : 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach, -halfSpread, halfSpread);
        ctx.closePath();
        ctx.stroke();
        break;
      }

      case 'sweep': {
        const reach = Math.max(220, boss.telegraphRadius);
        const sweepSpan = 0.95;
        const startAng = boss.telegraphAngle - sweepSpan * 0.5;
        const sweepBeam = startAng + sweepSpan * progress;

        ctx.translate(boss.pos.x, boss.pos.y);

        // Sweeping laser sector wash
        ctx.fillStyle = fillBase;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach, startAng, startAng + sweepSpan);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(242, 162, 54, 0.5)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, reach, startAng, startAng + sweepSpan);
        ctx.stroke();

        // Active razor laser sweep line
        ctx.strokeStyle = 'rgba(224, 79, 46, 0.65)';
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(sweepBeam) * reach, Math.sin(sweepBeam) * reach);
        ctx.stroke();

        ctx.strokeStyle = '#FFF7D6';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(sweepBeam) * reach, Math.sin(sweepBeam) * reach);
        ctx.stroke();
        break;
      }
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // BOSS MULTI-PART RIGS
  // ---------------------------------------------------------------------------

  public renderBoss(
    ctx: CanvasRenderingContext2D,
    boss: BossState,
    timeSec: number,
  ): void {
    if (boss.state === 'defeated') {
      return;
    }

    const id = normalizeBossId(boss.bossId);
    const { pos, radius } = boss;
    const aim =
      boss.facing.x === 0 && boss.facing.y === 0
        ? Math.PI
        : Math.atan2(boss.facing.y, boss.facing.x);
    const flash = boss.hitFlashTimer > 0;
    const isPhaseShift = boss.state === 'phase_shift';

    ctx.save();

    // 1. Heavy boss contact ground shadow
    ctx.fillStyle = 'rgba(6, 4, 2, 0.58)';
    ctx.beginPath();
    ctx.ellipse(
      pos.x,
      pos.y + radius * 0.68,
      radius * 1.18,
      radius * 0.58,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // 2. Phase transition surging golden shockwave aura
    if (isPhaseShift) {
      const wave = (timeSec * 3.5) % 1;
      ctx.strokeStyle = `rgba(247, 210, 106, ${(1 - wave).toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius * (1.1 + wave * 1.15), 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Boss-specific articulated multi-part rig
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (boss.state === 'staggered' || isPhaseShift) {
      ctx.translate(Math.sin(timeSec * 42) * 3.5, Math.cos(timeSec * 36) * 1.5);
    }

    switch (id) {
      case 'vulkan':
        this.drawVulkan(ctx, boss, aim, timeSec, flash);
        break;
      case 'maren':
        this.drawMaren(ctx, boss, aim, timeSec, flash);
        break;
      case 'vex':
        this.drawVex(ctx, boss, aim, timeSec, flash);
        break;
      case 'eclipse_engine':
        this.drawEclipseEngine(ctx, boss, aim, timeSec, flash);
        break;
      case 'solis':
        this.drawSolis(ctx, boss, aim, timeSec, flash);
        break;
    }

    ctx.restore();

    // 4. Exposed Weak Point golden target reticle
    if (boss.weakPointExposed) {
      const pulse = 0.72 + 0.28 * Math.sin(timeSec * 14);
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(timeSec * 1.8);
      ctx.strokeStyle = `rgba(255, 224, 102, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, radius + 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 5. Chrono Stasis amber crystal framing if slowed by player Stasis
    if (boss.stasisFactor < 0.7) {
      const r = radius + 11;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.strokeStyle = 'rgba(247, 210, 106, 0.82)';
      ctx.fillStyle = 'rgba(242, 184, 48, 0.16)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
        const vx = Math.cos(ang) * r;
        const vy = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 1. VULKAN — Massive furnace torso, glowing grate ribs, piston gauntlets,
  //    rotating shoulder vents, intensifying Phase 2 molten core.
  // ---------------------------------------------------------------------------

  private drawVulkan(
    ctx: CanvasRenderingContext2D,
    boss: BossState,
    aim: number,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = boss.radius;
    const p2 = boss.phase >= 2 || boss.enraged;
    const slamExt =
      boss.state === 'attack'
        ? 15
        : boss.state === 'windup'
          ? -11 * clamp(boss.telegraphProgress, 0, 1)
          : Math.sin(timeSec * 3.5) * 3;
    const moltenPulse = 0.78 + 0.22 * Math.sin(timeSec * (p2 ? 12 : 5));

    ctx.save();
    ctx.rotate(aim);

    // Heavy twin piston gauntlets (left & right articulated arms)
    for (const side of [-1, 1] as const) {
      const armPush = side === 1 ? slamExt : slamExt * 0.7;
      ctx.save();
      ctx.translate(armPush, side * (r * 0.88));

      // Hydraulic piston rod
      ctx.fillStyle = flash ? '#FFFFFF' : '#7D5C34';
      ctx.fillRect(-r * 0.45, -6, r * 0.9, 12);

      // Massive iron furnace fist
      ctx.fillStyle = flash ? '#FFF7E6' : '#3C281E';
      ctx.strokeStyle = flash ? '#FFFFFF' : p2 ? '#FF8B38' : '#C89236';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(r * 0.2, -16, 30, 32, 6);
      ctx.fill();
      ctx.stroke();

      // Heated knuckle slag strips
      if (!flash) {
        ctx.fillStyle = p2 ? '#FFE394' : '#E04F2E';
        ctx.fillRect(r * 0.2 + 22, -11, 5, 22);
      }
      ctx.restore();
    }

    // Rotating shoulder furnace vents (exhaust gears)
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = flash ? '#FFFFFF' : '#523426';
      ctx.strokeStyle = flash ? '#FFFFFF' : '#D99B26';
      ctx.lineWidth = 1.8;
      drawGearShape(
        ctx,
        -r * 0.32,
        side * (r * 0.76),
        16,
        11.5,
        8,
        timeSec * (p2 ? 4.2 : 1.8) * side,
        4,
        5,
      );
      if (!flash) {
        ctx.fillStyle = p2
          ? `rgba(255, 212, 102, ${moltenPulse.toFixed(2)})`
          : `rgba(224, 79, 46, ${moltenPulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(-r * 0.32, side * (r * 0.76), 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Massive hunched iron furnace torso
    ctx.fillStyle = flash ? '#FFF7E6' : '#4A2F22';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#B57E38';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(-r * 0.84, -r * 0.9, r * 1.64, r * 1.8, 12);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Glowing molten furnace core & iron grate ribs
      const coreGrad = ctx.createRadialGradient(4, 0, 3, 4, 0, r * 0.64);
      coreGrad.addColorStop(0, p2 ? '#FFF9D6' : '#FFD470');
      coreGrad.addColorStop(0.5, p2 ? '#FF7B2E' : '#E04F2E');
      coreGrad.addColorStop(1, '#52190E');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.roundRect(-r * 0.36, -r * 0.56, r * 0.9, r * 1.12, 6);
      ctx.fill();

      // Heavy iron grate rib bars across core
      ctx.fillStyle = '#291B14';
      const ribGap = p2 ? 12 : 9.5;
      for (let ry = -r * 0.44; ry <= r * 0.44; ry += ribGap) {
        ctx.fillRect(-r * 0.38, ry - 2, r * 0.94, 4);
      }

      // Armored bull-horned furnace head
      ctx.fillStyle = '#2C1F19';
      ctx.strokeStyle = '#D99B26';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r * 0.24, 0, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Blazing twin slit optics
      ctx.fillStyle = p2 ? '#FFF3C4' : '#FF8438';
      ctx.fillRect(r * 0.38, -8, 6, 5);
      ctx.fillRect(r * 0.38, 3, 6, 5);
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 2. MAREN — Floating verdigris oracle surrounded by 3 counter-rotating
  //    water-clock astrolabe rings & crystal orbs.
  // ---------------------------------------------------------------------------

  private drawMaren(
    ctx: CanvasRenderingContext2D,
    boss: BossState,
    aim: number,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = boss.radius;
    const p2 = boss.phase >= 2 || boss.enraged;
    const floatY = Math.sin(timeSec * 3.1) * 5;
    const speedMult = p2 ? 1.85 : 1;

    ctx.save();
    ctx.translate(0, floatY);

    // 3 Counter-rotating water-clock astrolabe rings & crystal orbs
    const ringConfigs = [
      { rad: r * 1.38, speed: 0.9 * speedMult, orbs: 4, color: '#48D1BE' },
      { rad: r * 1.12, speed: -1.45 * speedMult, orbs: 3, color: '#D9A852' },
      { rad: r * 0.86, speed: 2.2 * speedMult, orbs: 2, color: '#9BF5E6' },
    ];

    for (let idx = 0; idx < ringConfigs.length; idx += 1) {
      const cfg = ringConfigs[idx];
      ctx.save();
      ctx.rotate(timeSec * cfg.speed + idx * 0.8);

      ctx.strokeStyle = flash
        ? '#FFFFFF'
        : idx === 1
          ? 'rgba(217, 168, 82, 0.8)'
          : 'rgba(72, 209, 190, 0.76)';
      ctx.lineWidth = idx === 0 ? 2.6 : 2;
      ctx.beginPath();
      ctx.arc(0, 0, cfg.rad, 0, Math.PI * 1.72);
      ctx.stroke();

      // Astrolabe degree notches
      if (!flash) {
        for (let t = 0; t < 8; t += 1) {
          const ang = (t / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * (cfg.rad - 4), Math.sin(ang) * (cfg.rad - 4));
          ctx.lineTo(Math.cos(ang) * (cfg.rad + 4), Math.sin(ang) * (cfg.rad + 4));
          ctx.stroke();
        }
      }

      // Orbiting crystal hydro-orbs
      for (let o = 0; o < cfg.orbs; o += 1) {
        const ang = (o / cfg.orbs) * Math.PI * 2;
        const ox = Math.cos(ang) * cfg.rad;
        const oy = Math.sin(ang) * cfg.rad;
        ctx.fillStyle = flash ? '#FFFFFF' : cfg.color;
        ctx.strokeStyle = flash ? '#FFFFFF' : '#E6FCF8';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ox, oy, idx === 0 ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Floating verdigris oracle silhouette facing player
    ctx.rotate(aim);

    // Flowing hydro-silk mantle trailing behind
    ctx.fillStyle = flash ? '#FFF7E6' : '#1E4E48';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#C8A26A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r * 0.55, 0);
    ctx.quadraticCurveTo(0, -r * 0.78, -r * 0.92, -r * 0.45 + Math.sin(timeSec * 5) * 3);
    ctx.lineTo(-r * 0.68, 0);
    ctx.lineTo(-r * 0.92, r * 0.45 + Math.sin(timeSec * 5) * 3);
    ctx.quadraticCurveTo(0, r * 0.78, r * 0.55, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner gilded bodice & veiled oracle crown
    ctx.fillStyle = flash ? '#FFFFFF' : '#296E65';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F2C04B';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Luminous verdigris veil face & golden crescent tiara
      ctx.strokeStyle = '#F7D26A';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(4, 0, r * 0.34, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();

      ctx.fillStyle = p2 ? '#FFF3C4' : '#9BF5E6';
      ctx.beginPath();
      ctx.arc(r * 0.16, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 3. VEX — Sharp-angled obsidian knight with twin golden crescent blades &
  //    orbiting pendulum crest.
  // ---------------------------------------------------------------------------

  private drawVex(
    ctx: CanvasRenderingContext2D,
    boss: BossState,
    aim: number,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = boss.radius;
    const p2 = boss.phase >= 2 || boss.enraged;
    const bladeFlare =
      boss.state === 'attack'
        ? -0.65
        : boss.state === 'windup'
          ? 0.55
          : 0.12 * Math.sin(timeSec * 5);

    ctx.save();
    ctx.rotate(aim);

    // Orbiting notched pendulum crest behind Vex
    ctx.save();
    const pendSwing = Math.sin(timeSec * (p2 ? 6.5 : 3.4)) * 0.95;
    ctx.rotate(Math.PI + pendSwing);
    ctx.strokeStyle = flash ? '#FFFFFF' : '#D99B26';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(r * 1.25, 0);
    ctx.stroke();

    ctx.fillStyle = flash ? '#FFFFFF' : '#F2C04B';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#1E1A18';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(r * 1.25, 0, 10, -Math.PI * 0.6, Math.PI * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Twin golden crescent blades on articulated flanks
    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(r * 0.15, side * (r * 0.72));
      ctx.rotate(side * (0.28 + bladeFlare));

      ctx.fillStyle = flash ? '#FFFFFF' : p2 ? '#FFE394' : '#E3B04B';
      ctx.strokeStyle = flash ? '#FFFFFF' : '#634314';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.quadraticCurveTo(r * 0.6, side * 24, r * 1.48, side * 4);
      ctx.quadraticCurveTo(r * 0.58, side * 8, -10, -side * 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Split dark obsidian knight mantle
    ctx.fillStyle = flash ? '#FFFFFF' : '#19171A';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#C89236';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-4, -r * 0.55);
    ctx.lineTo(-r * 1.32, -r * 0.65);
    ctx.lineTo(-r * 0.82, 0);
    ctx.lineTo(-r * 1.32, r * 0.65);
    ctx.lineTo(-4, r * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Razor-angled faceted obsidian breastplate
    ctx.fillStyle = flash ? '#FFF7E6' : '#242126';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#D99B26';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(r * 0.88, 0);
    ctx.lineTo(r * 0.15, -r * 0.82);
    ctx.lineTo(-r * 0.72, -r * 0.56);
    ctx.lineTo(-r * 0.52, 0);
    ctx.lineTo(-r * 0.72, r * 0.56);
    ctx.lineTo(r * 0.15, r * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Angular crowned obsidian helm & vermilion-gold visor
      ctx.fillStyle = '#141216';
      ctx.strokeStyle = '#F2C04B';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(r * 0.52, 0);
      ctx.lineTo(0, -r * 0.38);
      ctx.lineTo(-r * 0.36, 0);
      ctx.lineTo(0, r * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = p2 ? '#FF6B38' : '#F7D26A';
      ctx.fillRect(r * 0.18, -5.5, 5, 11);
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 4. ECLIPSE ENGINE — Linked Dual Chrono-Cores (Solar Core + Shadow Core)
  //    orbiting an energy tether with rotating brass escapement rings!
  // ---------------------------------------------------------------------------

  private drawEclipseEngine(
    ctx: CanvasRenderingContext2D,
    boss: BossState,
    aim: number,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = boss.radius;
    const p2 = boss.phase >= 2 || boss.enraged;
    const orbitSpeed = p2 ? 2.4 : 1.35;
    const orbitAng = timeSec * orbitSpeed + aim * 0.2;
    const sep = r * 0.72;

    const sx = Math.cos(orbitAng) * sep;
    const sy = Math.sin(orbitAng) * sep;
    const dx = -sx;
    const dy = -sy;

    // Outer interlocking brass escapement gear rings
    ctx.save();
    ctx.fillStyle = flash ? 'rgba(255,255,255,0.4)' : 'rgba(92, 68, 36, 0.34)';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#D99B26';
    ctx.lineWidth = 2.2;
    drawGearShape(ctx, 0, 0, r * 1.32, r * 1.15, 20, timeSec * 0.7, 0, r * 0.92);
    ctx.restore();

    ctx.save();
    ctx.rotate(-timeSec * 1.1);
    ctx.strokeStyle = flash ? '#FFFFFF' : 'rgba(224, 96, 48, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, 0, Math.PI * 1.6);
    ctx.stroke();
    ctx.restore();

    // Crackling golden-vermilion energy tether linking the Dual Chrono-Cores
    ctx.save();
    ctx.strokeStyle = flash ? '#FFFFFF' : '#E04F2E';
    ctx.lineWidth = p2 ? 8 : 5.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(dx, dy);
    ctx.stroke();

    ctx.strokeStyle = '#FFF4C4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    const midAmp = Math.sin(timeSec * 22) * 7;
    const perpX = -Math.sin(orbitAng);
    const perpY = Math.cos(orbitAng);
    ctx.quadraticCurveTo(perpX * midAmp, perpY * midAmp, dx, dy);
    ctx.stroke();
    ctx.restore();

    // Central brass pivot axle
    ctx.fillStyle = flash ? '#FFFFFF' : '#3D2A20';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F2C04B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // SOLAR CORE (blazing ember-gold orb with brass collar)
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = flash ? '#FFFFFF' : '#E04F2E';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#FFF1B8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      const solarGrad = ctx.createRadialGradient(-3, -3, 2, 0, 0, r * 0.42);
      solarGrad.addColorStop(0, '#FFFDF0');
      solarGrad.addColorStop(0.5, '#F2B830');
      solarGrad.addColorStop(1, '#C93A1E');
      ctx.fillStyle = solarGrad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
      ctx.fill();

      // Rotating sun spikes
      ctx.rotate(timeSec * 3.2);
      ctx.strokeStyle = '#FFE49C';
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * (r * 0.44), Math.sin(ang) * (r * 0.44));
        ctx.lineTo(Math.cos(ang) * (r * 0.62), Math.sin(ang) * (r * 0.62));
        ctx.stroke();
      }
    }
    ctx.restore();

    // SHADOW CORE (obsidian-bronze eclipsed core with thin gold corona ring)
    ctx.save();
    ctx.translate(dx, dy);
    ctx.fillStyle = flash ? '#FFFFFF' : '#181412';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#D99B26';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Eclipsed crescent rim highlight
      ctx.strokeStyle = '#F7D26A';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.32, -Math.PI * 0.65, Math.PI * 0.35);
      ctx.stroke();

      // Inner verdigris-gold chrono iris
      ctx.fillStyle = '#38BFA7';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 5. SOLIS — Colossal celestial clockwork sovereign with 12-spoked fractured
  //    golden sundial halo, 3 distinct visual phases, & radiant ember wings!
  // ---------------------------------------------------------------------------

  private drawSolis(
    ctx: CanvasRenderingContext2D,
    boss: BossState,
    aim: number,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = boss.radius;
    const phase = boss.phase;
    const fractureOffset = phase === 1 ? 0 : phase === 2 ? 9 : 17;
    const haloSpeed = phase === 1 ? 0.45 : phase === 2 ? 0.95 : 1.7;

    // 1. 12-Spoked Fractured Golden Sundial Halo
    ctx.save();
    ctx.rotate(timeSec * haloSpeed);

    const haloR = r * 1.48 + fractureOffset * 0.4;
    const arcCount = phase === 1 ? 1 : phase === 2 ? 4 : 6;
    const gap = phase === 1 ? 0 : phase === 2 ? 0.14 : 0.24;

    ctx.strokeStyle = flash ? '#FFFFFF' : phase === 3 ? '#FFF1B8' : '#F2B830';
    ctx.lineWidth = phase === 3 ? 4 : 3;
    for (let a = 0; a < arcCount; a += 1) {
      const start = (a / arcCount) * Math.PI * 2 + gap * 0.5;
      const end = ((a + 1) / arcCount) * Math.PI * 2 - gap * 0.5;
      const radShift = a % 2 === 0 ? fractureOffset * 0.35 : -fractureOffset * 0.2;
      ctx.beginPath();
      ctx.arc(0, 0, haloR + radShift, start, end);
      ctx.stroke();
    }

    // 12 Sundial spokes (alternating long Roman hour lances)
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * Math.PI * 2;
      const major = i % 3 === 0;
      const inner = r * 0.82 + (phase >= 2 ? 6 : 0);
      const outer = haloR + (major ? 16 : 6) + (i % 2 === 0 ? fractureOffset * 0.3 : 0);

      ctx.strokeStyle = flash
        ? '#FFFFFF'
        : major
          ? '#FFF1B8'
          : phase === 3
            ? '#FF8A38'
            : '#D99B26';
      ctx.lineWidth = major ? 3 : 1.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
      ctx.lineTo(Math.cos(ang) * outer, Math.sin(ang) * outer);
      ctx.stroke();
    }
    ctx.restore();

    // Phase 3 counter-rotating Zero Hour inner gear corona
    if (phase >= 3 && !flash) {
      ctx.save();
      ctx.fillStyle = 'rgba(224, 79, 46, 0.28)';
      ctx.strokeStyle = '#FFF3C4';
      ctx.lineWidth = 1.6;
      drawGearShape(ctx, 0, 0, r * 1.15, r * 0.98, 16, -timeSec * 1.9, 8, r * 0.5);
      ctx.restore();
    }

    // 2. Radiant Ember Clockwork Wings (oriented relative to aim)
    ctx.save();
    ctx.rotate(aim);

    const wingSpread = 0.22 * Math.sin(timeSec * (phase === 3 ? 8 : 4.2));
    const featherCount = phase === 1 ? 3 : phase === 2 ? 4 : 5;

    for (const side of [-1, 1] as const) {
      for (let f = 0; f < featherCount; f += 1) {
        const fAng = side * (1.28 + f * 0.24 + wingSpread);
        const fLen = r * (1.58 - f * 0.14) + (phase >= 2 ? 10 : 0);
        ctx.save();
        ctx.rotate(fAng);

        ctx.fillStyle = flash
          ? '#FFFFFF'
          : phase === 3
            ? '#FFF0B2'
            : f % 2 === 0
              ? '#E04F2E'
              : '#F2B830';
        ctx.strokeStyle = flash ? '#FFFFFF' : '#4A2B12';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(r * 0.35, 0);
        ctx.lineTo(fLen * 0.72, -6);
        ctx.lineTo(fLen, 0);
        ctx.lineTo(fLen * 0.72, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3. Celestial Sovereign Armored Torso & Crowned Mask
    ctx.fillStyle = flash ? '#FFF7E6' : '#241B12';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F2C04B';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.72, r * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Exposed celestial sundial chest core (intensifies with phase)
      const coreGrad = ctx.createRadialGradient(4, 0, 2, 4, 0, r * 0.52);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.45, phase === 3 ? '#FFDC78' : '#F2B830');
      coreGrad.addColorStop(1, phase >= 2 ? '#E04F2E' : '#8C5B16');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(4, 0, r * (0.34 + phase * 0.05), 0, Math.PI * 2);
      ctx.fill();

      // Sovereign golden sunburst helm mask
      ctx.fillStyle = '#17110B';
      ctx.strokeStyle = '#F7D26A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r * 0.16, 0, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Radiant sovereign visor cross
      ctx.fillStyle = '#FFFDF0';
      ctx.fillRect(r * 0.28, -7, 4.5, 14);
      ctx.fillRect(r * 0.22, -2, 11, 4);
    }

    ctx.restore();
  }
}
