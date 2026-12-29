/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Articulated top-down 2D renderer for Kaelen (Hero), Echo Clones, Echo Anchor,
 * all 10 bespoke EnemyKind visual rigs, and all ProjectileKind sprites.
 */

import type {
  ChronoPath,
  EchoClone,
  EnemyState,
  PlayerState,
  Projectile,
  Vec2,
} from '../types/game';
import { drawGearShape } from './TileTextures';

export interface EntityRenderOptions {
  highContrastTelegraphs?: boolean;
  storedStasisDamage?: number;
  chronoPath?: ChronoPath;
  riposteReady?: boolean;
  tempoStacks?: number;
  aegisActive?: boolean;
}

const PATH_PALETTES: Readonly<Record<ChronoPath, { trim: string; lining: string; gem: string }>> = {
  preserver: { trim: '#F2C04B', lining: 'rgba(242, 192, 75, 0.45)', gem: '#F7D26A' },
  breaker: { trim: '#E04F2E', lining: 'rgba(224, 79, 46, 0.52)', gem: '#FF7844' },
  weaver: { trim: '#48D1BE', lining: 'rgba(72, 209, 190, 0.48)', gem: '#7CECD9' },
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function vecLength(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

function facingAngle(v: Vec2): number {
  if (v.x === 0 && v.y === 0) {
    return 0;
  }
  return Math.atan2(v.y, v.x);
}

export class EntityRenderer {
  // ---------------------------------------------------------------------------
  // HERO: KAELEN
  // ---------------------------------------------------------------------------

  public renderPlayer(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    timeSec: number,
    options?: EntityRenderOptions,
  ): void {
    if (!player.alive) {
      return;
    }

    const { pos, vel, facing, radius } = player;
    const aim = facingAngle(facing);
    const speed = vecLength(vel);
    const isDashing = player.dashTimer > 0;
    const isAttacking = player.attackTimer > 0;
    const isParrying = player.parryWindowTimer > 0;
    const isHitFlash = player.hitFlashTimer > 0;

    // Subtle invulnerability flicker (when invulnerable after taking a hit, not dashing)
    const invulnAlpha =
      player.invulnTimer > 0 && !isDashing && Math.floor(timeSec * 22) % 2 === 0
        ? 0.55
        : 1;

    // Squash-and-stretch factor on dash, slash, or stride
    let scaleX = 1;
    let scaleY = 1;
    if (isDashing) {
      scaleX = 1.24;
      scaleY = 0.8;
    } else if (isAttacking) {
      const swingPulse = Math.sin(clamp(player.attackTimer * 18, 0, Math.PI));
      scaleX = 1 + 0.14 * swingPulse;
      scaleY = 1 - 0.09 * swingPulse;
    } else if (speed > 20) {
      const stride = Math.sin(timeSec * 13);
      scaleX = 1 + stride * 0.04;
      scaleY = 1 - stride * 0.04;
    }

    ctx.save();
    ctx.globalAlpha = invulnAlpha;

    // 1. Ground contact shadow
    ctx.fillStyle = 'rgba(8, 6, 4, 0.52)';
    ctx.beginPath();
    ctx.ellipse(
      pos.x,
      pos.y + radius * 0.58,
      radius * (isDashing ? 1.15 : 0.96),
      radius * 0.56,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // 2. Chrono Overdrive golden clock-ring aura at feet
    if (player.overdriveActive || player.overdriveTimer > 0) {
      ctx.save();
      ctx.translate(pos.x, pos.y + 4);
      ctx.rotate(timeSec * 1.6);
      ctx.strokeStyle = 'rgba(242, 184, 48, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 12, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 12; i += 1) {
        const ang = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * (radius + 7), Math.sin(ang) * (radius + 7));
        ctx.lineTo(Math.cos(ang) * (radius + 14), Math.sin(ang) * (radius + 14));
        ctx.stroke();
      }
      ctx.restore();
    }

    const pathPalette = options?.chronoPath ? PATH_PALETTES[options.chronoPath] : null;
    const hasAegis =
      player.equippedRelics.includes('verdigris_aegis') && options?.aegisActive !== false;
    const hasCinderEdge = player.equippedRelics.includes('cinder_edge');
    const hasMetronome = player.equippedRelics.includes('pendulum_metronome');
    const riposteReady = Boolean(options?.riposteReady || (player.riposteTimer ?? 0) > 0);

    // 2b. Verdigris Aegis hexagonal oxidized-copper patina barrier ring
    if (hasAegis) {
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(timeSec * 0.9);
      ctx.strokeStyle = 'rgba(72, 209, 190, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const ar = radius + 10;
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * ar, Math.sin(a) * ar);
        else ctx.lineTo(Math.cos(a) * ar, Math.sin(a) * ar);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // 2c. Pendulum Metronome orbiting brass/gold tempo pips
    if (hasMetronome) {
      const pips = Math.max(1, Math.min(4, Math.round(options?.tempoStacks ?? 2)));
      ctx.save();
      ctx.translate(pos.x, pos.y);
      for (let i = 0; i < pips; i += 1) {
        const a = timeSec * 3.2 + (i / pips) * Math.PI * 2;
        const px = Math.cos(a) * (radius + 13);
        const py = Math.sin(a) * (radius + 13);
        ctx.fillStyle = pips >= 3 ? '#FFF4C8' : '#E3B04B';
        ctx.beginPath();
        ctx.arc(px, py, pips >= 3 ? 2.8 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2d. Parry Counter-Riposte radiant solar-gold aura ring
    if (riposteReady) {
      const rp = 0.72 + 0.28 * Math.sin(timeSec * 18);
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.strokeStyle = `rgba(255, 224, 118, ${rp.toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Velocity-trailing obsidian cloak with hammered brass/Path trim (world-aligned trail!)
    this.drawPlayerCloak(ctx, player, aim, timeSec, isHitFlash, pathPalette);

    // 4. Articulated torso, pauldrons, astrolabe gauntlet, broadsword & hood
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(aim);
    ctx.scale(scaleX, scaleY);

    // Subtle idle breathing bob
    const breath = Math.sin(timeSec * 4.2) * 0.8;

    // Off-hand (left side, -Y in facing space): Glowing Astrolabe Gauntlet
    const gauntletX = 6 + (isParrying ? 7 : 0);
    const gauntletY = -radius * 0.68 - breath * 0.4;
    this.drawAstrolabeGauntlet(ctx, gauntletX, gauntletY, player, timeSec, isHitFlash, pathPalette);

    // Main-hand (right side, +Y in facing space): Ember-forged Broadsword
    this.drawEmberBroadsword(ctx, player, timeSec, isHitFlash, hasCinderEdge, riposteReady);

    // Armored torso & hammered bronze pauldrons
    ctx.fillStyle = isHitFlash ? '#FFF7E6' : '#26211E';
    ctx.strokeStyle = isHitFlash ? '#FFFFFF' : '#C89236';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(-1, 0, radius * 0.66, radius * 0.84, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Left & right pauldrons
    const pauldronColor = isHitFlash ? '#FFF7E6' : '#57402A';
    const pauldronTrim = isHitFlash ? '#FFFFFF' : '#E3B04B';
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = pauldronColor;
      ctx.strokeStyle = pauldronTrim;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(-2, side * (radius * 0.58), radius * 0.36, radius * 0.32, side * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Brass chest belt & astrolabe clasp
    if (!isHitFlash) {
      ctx.strokeStyle = '#D99B26';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(4, -radius * 0.42);
      ctx.lineTo(4, radius * 0.42);
      ctx.stroke();

      ctx.fillStyle = '#F2C14E';
      ctx.beginPath();
      ctx.arc(5, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Head: Obsidian hood with brass crest & glowing warm amber visor
    ctx.fillStyle = isHitFlash ? '#FFFFFF' : '#1B1715';
    ctx.strokeStyle = isHitFlash ? '#FFFFFF' : '#D49E3D';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(2, 0, radius * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!isHitFlash) {
      // Hood cowl crown seam
      ctx.strokeStyle = '#C99132';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.34, 0);
      ctx.lineTo(radius * 0.36, 0);
      ctx.stroke();

      // Glowing ember-gold eye slit facing forward
      ctx.fillStyle = '#F7C95C';
      ctx.beginPath();
      ctx.ellipse(radius * 0.28, -2.8, 2.2, 1.3, 0.2, 0, Math.PI * 2);
      ctx.ellipse(radius * 0.28, 2.8, 2.2, 1.3, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Golden Parry Shield Arc when parrying!
    if (isParrying) {
      this.drawParryShieldArc(ctx, radius, player.parryWindowTimer, timeSec);
    }

    // 6. Heavy Charge Crucible Cleave Ring indicator (0.45s full-charge snap)
    if (player.heavyChargeTimer > 0.08) {
      const chargeRatio = clamp(player.heavyChargeTimer / 0.45, 0, 1);
      const isFull = player.heavyChargeTimer >= 0.45;
      ctx.strokeStyle = isFull
        ? '#FFF4C8'
        : `rgba(242, 122, 42, ${(0.45 + chargeRatio * 0.5).toFixed(2)})`;
      ctx.lineWidth = isFull ? 4.2 : 2.5 + chargeRatio * 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 8 + (1 - chargeRatio) * 10, -Math.PI * 0.65, Math.PI * 0.65);
      ctx.stroke();

      if (isFull) {
        const starR = 5.5 + Math.sin(timeSec * 24) * 1.5;
        ctx.fillStyle = '#FFF9E2';
        ctx.beginPath();
        ctx.arc(radius + 8, 0, starR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
    ctx.restore();
  }

  private drawPlayerCloak(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    aim: number,
    timeSec: number,
    isHitFlash: boolean,
    pathPalette: { trim: string; lining: string; gem: string } | null = null,
  ): void {
    const { pos, vel, radius } = player;
    const speed = vecLength(vel);

    // Cloak streams opposite to movement velocity when moving, or behind facing when idle
    const trailAngle =
      speed > 25 ? Math.atan2(-vel.y, -vel.x) : aim + Math.PI;
    const sway = Math.sin(timeSec * (speed > 25 ? 11 : 3.2)) * (speed > 25 ? 0.22 : 0.12);
    const tailLen = radius * (1.18 + clamp(speed / 320, 0, 0.72));

    const perpX = -Math.sin(trailAngle);
    const perpY = Math.cos(trailAngle);
    const dirX = Math.cos(trailAngle + sway);
    const dirY = Math.sin(trailAngle + sway);

    const shoulderSpread = radius * 0.56;
    const tipSpread = radius * (0.44 + Math.sin(timeSec * 6.5) * 0.08);

    const s1x = pos.x + perpX * shoulderSpread;
    const s1y = pos.y + perpY * shoulderSpread;
    const s2x = pos.x - perpX * shoulderSpread;
    const s2y = pos.y - perpY * shoulderSpread;

    const tipCx = pos.x + dirX * tailLen;
    const tipCy = pos.y + dirY * tailLen;
    const t1x = tipCx + perpX * tipSpread;
    const t1y = tipCy + perpY * tipSpread;
    const t2x = tipCx - perpX * tipSpread;
    const t2y = tipCy - perpY * tipSpread;
    const notchX = pos.x + dirX * (tailLen * 0.82);
    const notchY = pos.y + dirY * (tailLen * 0.82);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(s1x, s1y);
    ctx.quadraticCurveTo(
      (s1x + t1x) * 0.5 + perpX * 4,
      (s1y + t1y) * 0.5 + perpY * 4,
      t1x,
      t1y,
    );
    ctx.lineTo(notchX, notchY);
    ctx.lineTo(t2x, t2y);
    ctx.quadraticCurveTo(
      (s2x + t2x) * 0.5 - perpX * 4,
      (s2y + t2y) * 0.5 - perpY * 4,
      s2x,
      s2y,
    );
    ctx.closePath();

    ctx.fillStyle = isHitFlash ? '#FFF7E6' : '#181412';
    ctx.fill();

    // Hammered brass / Chrono Path trim along cloak hem
    ctx.strokeStyle = isHitFlash ? '#FFFFFF' : (pathPalette?.trim ?? '#C89236');
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(t1x, t1y);
    ctx.lineTo(notchX, notchY);
    ctx.lineTo(t2x, t2y);
    ctx.stroke();

    // Subtle ember / Chrono Path lining shimmer inside cloak tail
    if (!isHitFlash) {
      ctx.strokeStyle = pathPalette?.lining ?? 'rgba(224, 79, 46, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(notchX, notchY);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawAstrolabeGauntlet(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    player: PlayerState,
    timeSec: number,
    isHitFlash: boolean,
    pathPalette: { trim: string; lining: string; gem: string } | null = null,
  ): void {
    const chronoRatio = player.maxChrono > 0 ? clamp(player.chrono / player.maxChrono, 0, 1) : 0;
    ctx.save();
    ctx.translate(x, y);

    // Armored gauntlet cuff
    ctx.fillStyle = isHitFlash ? '#FFFFFF' : '#6F522E';
    ctx.strokeStyle = isHitFlash ? '#FFFFFF' : '#E3B04B';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!isHitFlash) {
      // Revolving brass astrolabe halo
      ctx.save();
      ctx.rotate(timeSec * 3.4);
      ctx.strokeStyle = `rgba(242, 192, 75, ${(0.45 + chronoRatio * 0.5).toFixed(2)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 7.6, 0, Math.PI * 1.55);
      ctx.stroke();
      ctx.restore();

      // Glowing chrono core gem (Path-tinted or bright gold when overdrive active)
      ctx.fillStyle = player.overdriveActive ? '#FFF1B8' : (pathPalette?.gem ?? '#4AD4BE');
      ctx.beginPath();
      ctx.arc(0, 0, 2.4 + chronoRatio * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawEmberBroadsword(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    timeSec: number,
    isHitFlash: boolean,
    hasCinderEdge = false,
    riposteReady = false,
  ): void {
    const { radius, attackTimer, attackComboStep, heavyChargeTimer } = player;

    // Determine dynamic blade angle across 3-hit combo arc
    let swordAngle = 0.62; // Resting angled readiness
    let handDist = radius * 0.72;
    let bladeLength = 34 + (player.upgrades.blade ?? 0) * 1.4;

    if (attackTimer > 0) {
      // Normalize timer assuming standard ~0.22-0.30s active swing
      const t = clamp(1 - attackTimer / 0.24, 0, 1);
      if (attackComboStep === 1) {
        // Forehand sweeping cleave (+110 deg -> -105 deg)
        swordAngle = 1.85 - t * 3.65;
      } else if (attackComboStep === 2) {
        // Backhand return slash (-110 deg -> +110 deg)
        swordAngle = -1.9 + t * 3.8;
      } else {
        // Combo finisher 3: wide molten spin cleave
        swordAngle = 2.15 - t * 4.4;
        bladeLength += 7;
      }
      handDist = radius * 0.86;
    } else if (heavyChargeTimer > 0.05) {
      // Pull blade back while charging Crucible Cleave (0.45s threshold)
      const c = clamp(heavyChargeTimer / 0.45, 0, 1);
      swordAngle = 0.62 + c * 1.35;
      handDist = radius * (0.72 - c * 0.14);
    }

    ctx.save();
    ctx.rotate(swordAngle);
    ctx.translate(handDist, 0);

    // Crossguard (hammered brass)
    ctx.fillStyle = isHitFlash ? '#FFFFFF' : '#C89236';
    ctx.fillRect(-3, -7.5, 4.5, 15);

    // Pommel grip
    ctx.fillStyle = isHitFlash ? '#FFFFFF' : '#3A281E';
    ctx.fillRect(-9, -2.2, 6.5, 4.4);

    // Broadsword tapered fuller blade
    ctx.beginPath();
    ctx.moveTo(1.5, -3.8);
    ctx.lineTo(bladeLength - 6, -2.6);
    ctx.lineTo(bladeLength + 2, 0);
    ctx.lineTo(bladeLength - 6, 2.6);
    ctx.lineTo(1.5, 3.8);
    ctx.closePath();

    if (isHitFlash) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    } else {
      const bladeGrad = ctx.createLinearGradient(0, 0, bladeLength, 0);
      bladeGrad.addColorStop(0, '#594A40');
      bladeGrad.addColorStop(0.55, hasCinderEdge ? '#D46E36' : '#9E8570');
      bladeGrad.addColorStop(1, riposteReady ? '#FFF7D0' : '#F7D28B');
      ctx.fillStyle = bladeGrad;
      ctx.fill();

      ctx.strokeStyle = hasCinderEdge ? '#FF7A2E' : '#2B201A';
      ctx.lineWidth = hasCinderEdge ? 1.8 : 1;
      ctx.stroke();

      // Cinder-Whet Edge flickering flame sparks along the blade
      if (hasCinderEdge) {
        for (let s = 0; s < 2; s += 1) {
          const sx = 10 + ((timeSec * 38 + s * 16) % Math.max(12, bladeLength - 12));
          const sy = Math.sin(timeSec * 14 + s * 3) * 4.5;
          ctx.fillStyle = s === 0 ? '#FFE28A' : '#F26430';
          ctx.beginPath();
          ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Parry Riposte twin crossing golden star-glint at blade tip
      if (riposteReady) {
        const tx = bladeLength + 1;
        ctx.strokeStyle = '#FFF6C4';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tx - 6, 0);
        ctx.lineTo(tx + 6, 0);
        ctx.moveTo(tx, -6);
        ctx.lineTo(tx, 6);
        ctx.stroke();
      }

      // Incandescent ember fuller channel down blade center
      const heat =
        attackTimer > 0 || heavyChargeTimer > 0.1 || player.overdriveActive
          ? 0.98
          : 0.58 + 0.25 * Math.sin(timeSec * 5.2);
      ctx.strokeStyle = `rgba(242, 102, 42, ${heat.toFixed(2)})`;
      ctx.lineWidth = attackTimer > 0 ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.moveTo(3, 0);
      ctx.lineTo(bladeLength - 4, 0);
      ctx.stroke();

      if (attackTimer > 0 || heavyChargeTimer > 0.25) {
        ctx.strokeStyle = 'rgba(255, 240, 185, 0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(bladeLength - 2, 0);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawParryShieldArc(
    ctx: CanvasRenderingContext2D,
    radius: number,
    parryTimer: number,
    timeSec: number,
  ): void {
    const arcR = radius + 15;
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 28);
    const fade = clamp(parryTimer / 0.12, 0.35, 1);

    ctx.save();
    // Soft golden barrier wash
    ctx.strokeStyle = `rgba(247, 210, 106, ${(0.35 * fade).toFixed(2)})`;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(2, 0, arcR, -Math.PI * 0.44, Math.PI * 0.44);
    ctx.stroke();

    // Crisp solid brass-gold ward arc
    ctx.strokeStyle = `rgba(255, 232, 148, ${(pulse * fade).toFixed(2)})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(2, 0, arcR, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    // Clockwork escapement ticks on the parry shield
    ctx.strokeStyle = '#FFF7DB';
    ctx.lineWidth = 1.6;
    for (let i = -3; i <= 3; i += 1) {
      const ang = (i / 3) * (Math.PI * 0.38);
      ctx.beginPath();
      ctx.moveTo(2 + Math.cos(ang) * (arcR - 5), Math.sin(ang) * (arcR - 5));
      ctx.lineTo(2 + Math.cos(ang) * (arcR + 4), Math.sin(ang) * (arcR + 4));
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // ECHO CLONE & ECHO ANCHOR
  // ---------------------------------------------------------------------------

  public renderEchoClone(
    ctx: CanvasRenderingContext2D,
    echo: EchoClone,
    timeSec: number,
  ): void {
    if (!echo.active) {
      return;
    }

    const { pos, facing, radius } = echo;
    const aim = facingAngle(facing);
    const lifeRatio =
      echo.maxLifetime > 0 ? clamp(echo.lifetime / echo.maxLifetime, 0, 1) : 1;
    const shimmer = 0.62 + 0.14 * Math.sin(timeSec * 9.5);

    ctx.save();

    // 1. Verdigris ground clock-ring aura showing remaining duration
    ctx.save();
    ctx.translate(pos.x, pos.y + 4);

    ctx.strokeStyle = 'rgba(46, 158, 143, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 10, 0, Math.PI * 2);
    ctx.stroke();

    // Remaining lifetime arc
    ctx.strokeStyle = '#6CE6D2';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      radius + 10,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * lifeRatio,
    );
    ctx.stroke();

    // Rotating subtle clock ticks
    ctx.rotate(-timeSec * 1.4);
    ctx.strokeStyle = 'rgba(130, 240, 222, 0.55)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * (radius + 6), Math.sin(ang) * (radius + 6));
      ctx.lineTo(Math.cos(ang) * (radius + 13), Math.sin(ang) * (radius + 13));
      ctx.stroke();
    }
    ctx.restore();

    // Attack pulse expansion ring
    if (echo.attackPulseTimer > 0) {
      const pulseR = radius + 16 + (1 - clamp(echo.attackPulseTimer / 0.3, 0, 1)) * 28;
      ctx.strokeStyle = 'rgba(122, 242, 222, 0.72)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 2. Translucent verdigris ghost silhouette of Kaelen
    ctx.globalAlpha = shimmer * clamp(lifeRatio * 3.5, 0.25, 1);
    ctx.translate(pos.x, pos.y);
    ctx.rotate(aim);

    // Spectral cloak trail behind echo
    ctx.fillStyle = 'rgba(38, 138, 124, 0.5)';
    ctx.strokeStyle = '#7CECD9';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-4, -radius * 0.52);
    ctx.lineTo(-radius * 1.38, -radius * 0.36 + Math.sin(timeSec * 8) * 2.5);
    ctx.lineTo(-radius * 1.1, 0);
    ctx.lineTo(-radius * 1.38, radius * 0.36 + Math.sin(timeSec * 8) * 2.5);
    ctx.lineTo(-4, radius * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Spectral broadsword
    ctx.save();
    ctx.rotate(echo.attackPulseTimer > 0 ? -1.1 : 0.55);
    ctx.fillStyle = 'rgba(138, 245, 228, 0.75)';
    ctx.beginPath();
    ctx.moveTo(radius * 0.65, -2.6);
    ctx.lineTo(radius * 0.65 + 28, 0);
    ctx.lineTo(radius * 0.65, 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Spectral torso & head
    ctx.fillStyle = 'rgba(46, 166, 148, 0.62)';
    ctx.strokeStyle = '#9BF5E6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.62, radius * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(164, 248, 234, 0.85)';
    ctx.beginPath();
    ctx.arc(2, 0, radius * 0.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /**
   * Renders the grounded verdigris-and-brass Echo Anchor waypoint marker.
   */
  public renderEchoAnchor(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    timeSec: number,
  ): void {
    const pulse = 0.7 + 0.3 * Math.sin(timeSec * 4.4);
    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Outer verdigris temporal ring
    ctx.strokeStyle = `rgba(56, 191, 167, ${(0.55 * pulse).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating brass crosshair compass
    ctx.save();
    ctx.rotate(timeSec * 1.1);
    ctx.strokeStyle = '#D9A438';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i += 1) {
      const ang = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 9, Math.sin(ang) * 9);
      ctx.lineTo(Math.cos(ang) * 21, Math.sin(ang) * 21);
      ctx.stroke();
    }
    ctx.restore();

    // Inner floating diamond crystal
    ctx.fillStyle = '#7CECD9';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.5, 0);
    ctx.lineTo(0, 7);
    ctx.lineTo(-5.5, 0);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 10 BESPOKE ENEMY VISUAL RIGS
  // ---------------------------------------------------------------------------

  public renderEnemy(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    options?: EntityRenderOptions,
  ): void {
    if (enemy.state === 'dead') {
      return;
    }

    const { pos, radius } = enemy;
    const aim = facingAngle(enemy.facing);
    const isHitFlash = enemy.hitFlashTimer > 0;
    const isWindup = enemy.state === 'windup';
    const isAttack = enemy.state === 'attack';
    const isStaggered = enemy.state === 'staggered';
    const isFrozen = enemy.state === 'frozen' || enemy.stasisFactor < 0.45;
    const highContrast = options?.highContrastTelegraphs ?? false;

    ctx.save();

    // 1. Ground shadow
    ctx.fillStyle = 'rgba(8, 6, 4, 0.5)';
    ctx.beginPath();
    ctx.ellipse(
      pos.x,
      pos.y + radius * 0.62,
      radius * 1.02,
      radius * 0.54,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // 2. Elite gilded ground insignia ring
    if (enemy.elite) {
      ctx.save();
      ctx.translate(pos.x, pos.y + 3);
      ctx.rotate(timeSec * 0.9);
      ctx.strokeStyle = 'rgba(242, 192, 75, 0.78)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 3. Red-gold windup telegraph ground ring & directional threat flash
    if (isWindup) {
      this.drawEnemyWindupTelegraph(ctx, enemy, timeSec, highContrast);
    }

    // 4. Enemy bespoke procedural body rig
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (isStaggered) {
      ctx.translate(Math.sin(timeSec * 36) * 2.5, 0);
    }
    ctx.rotate(aim);

    // Squash-and-stretch on windup/attack
    if (isWindup) {
      const pull = 1 - clamp(enemy.telegraphProgress, 0, 1) * 0.14;
      ctx.scale(pull, 2 - pull);
    } else if (isAttack) {
      ctx.scale(1.18, 0.86);
    }

    // Solis Phase 2 Mirror Clone iconic fractured-gold silhouette
    const isMirrorClone =
      Boolean(enemy.isMirrorClone) ||
      enemy.id.includes('solis_clone') ||
      enemy.name.toLowerCase().includes('mirror');

    if (isMirrorClone) {
      this.drawSolisMirrorCloneEnemy(ctx, enemy, timeSec, isHitFlash);
    } else {
      switch (enemy.kind) {
        case 'cinder_automaton':
          this.drawCinderAutomaton(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'gear_hound':
          this.drawGearHound(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'aqueduct_lancer':
          this.drawAqueductLancer(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'chronomancer_acolyte':
          this.drawChronomancerAcolyte(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'pendulum_drone':
          this.drawPendulumDrone(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'shielded_sentinel':
          this.drawShieldedSentinel(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'ember_mortar':
          this.drawEmberMortar(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'rift_stalker':
          this.drawRiftStalker(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'eclipse_turret':
          this.drawEclipseTurret(ctx, enemy, timeSec, isHitFlash);
          break;
        case 'gilded_templar':
          this.drawGildedTemplar(ctx, enemy, timeSec, isHitFlash);
          break;
      }
    }

    // Subtle red-gold rim flash during windup peak
    if (isWindup && !isHitFlash) {
      const flashAlpha = 0.25 + 0.45 * clamp(enemy.telegraphProgress, 0, 1);
      ctx.strokeStyle = `rgba(255, 168, 56, ${flashAlpha.toFixed(2)})`;
      ctx.lineWidth = highContrast ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();

    // 5. Burn flicker embers
    if (enemy.burnTimer > 0) {
      for (let i = 0; i < 3; i += 1) {
        const ang = timeSec * 4.5 + i * 2.1;
        const bx = pos.x + Math.cos(ang) * (radius * 0.6);
        const by = pos.y - 4 - ((timeSec * 28 + i * 11) % 16);
        ctx.fillStyle = i % 2 === 0 ? '#F26430' : '#F7C95C';
        ctx.beginPath();
        ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Stagger orbiting brass stars
    if (isStaggered) {
      for (let i = 0; i < 3; i += 1) {
        const ang = timeSec * 6 + (i / 3) * Math.PI * 2;
        const sx = pos.x + Math.cos(ang) * (radius * 0.72);
        const sy = pos.y - radius - 8 + Math.sin(ang) * 4;
        ctx.fillStyle = '#F7D26A';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 7. Chrono Stasis amber hexagonal crystal encasement + true kinetic damage counter
    if (isFrozen) {
      this.drawStasisCrystalEncasement(
        ctx,
        pos.x,
        pos.y,
        radius,
        enemy.stasisFactor,
        timeSec,
        options?.storedStasisDamage ?? 0,
      );
    }

    // 8. World-space HP & Shield bar above damaged/shielded enemies
    if (enemy.hp < enemy.maxHp || enemy.shield > 0 || enemy.elite) {
      this.drawEnemyHealthBar(ctx, enemy);
    }

    ctx.restore();
  }

  private drawSolisMirrorCloneEnemy(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const shimmer = 0.62 + 0.22 * Math.sin(timeSec * 12);
    ctx.save();
    ctx.globalAlpha *= flash ? 1 : shimmer;

    // Fractured golden sundial halo behind clone
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F7D26A';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Translucent gilded silhouette
    ctx.fillStyle = flash ? '#FFFFFF' : 'rgba(242, 184, 48, 0.55)';
    ctx.strokeStyle = '#FFF3C4';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(r + 6, 0);
    ctx.lineTo(-r * 0.6, -r * 0.85);
    ctx.lineTo(-r * 0.25, 0);
    ctx.lineTo(-r * 0.6, r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner white-gold hourglass core
    ctx.fillStyle = '#FFF9E2';
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawEnemyWindupTelegraph(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    highContrast: boolean,
  ): void {
    // P1 #7: LightingOverlay renders authoritative attack geometry (lines/circles/cones).
    // Keep a crisp, non-contradictory foot threat halo + overhead `!` glint right before strike!
    const progress = clamp(enemy.telegraphProgress, 0, 1);
    const pulse = 0.72 + 0.28 * Math.sin(timeSec * 30);

    ctx.save();
    ctx.translate(enemy.pos.x, enemy.pos.y);

    // Tight pulsing threat ring at enemy base
    ctx.strokeStyle = highContrast
      ? `rgba(255, 76, 32, ${(0.95 * pulse).toFixed(2)})`
      : `rgba(242, 162, 54, ${(0.78 * pulse).toFixed(2)})`;
    ctx.lineWidth = highContrast ? 3.2 : 2.1;
    ctx.beginPath();
    ctx.arc(0, 0, enemy.radius + 4 + progress * 4, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp overhead `!` impact flash badge right before strike lands
    if (progress > 0.58) {
      const gy = -enemy.radius - 18;
      ctx.fillStyle = '#FFF1B8';
      ctx.strokeStyle = highContrast ? '#FF3B20' : '#E04F2E';
      ctx.lineWidth = highContrast ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.moveTo(0, gy - 8);
      ctx.lineTo(7, gy);
      ctx.lineTo(0, gy + 8);
      ctx.lineTo(-7, gy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1A110C';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, gy + 0.5);
    }

    ctx.restore();
  }

  /**
   * 1. Cinder Automaton — bulky riveted furnace torso, glowing grate ribs, heavy slag hammer.
   */
  private drawCinderAutomaton(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const swing =
      enemy.state === 'attack' ? -0.9 : enemy.state === 'windup' ? 0.85 : 0.25;

    // Heavy slag-hammer arm on right side
    ctx.save();
    ctx.rotate(swing);
    ctx.fillStyle = flash ? '#FFFFFF' : '#3C2F28';
    ctx.fillRect(4, r * 0.4, r * 0.9, 6);
    ctx.fillStyle = flash ? '#FFFFFF' : '#634A3B';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#E04F2E';
    ctx.lineWidth = 1.5;
    ctx.fillRect(r * 0.82, r * 0.16, 12, 17);
    ctx.strokeRect(r * 0.82, r * 0.16, 12, 17);
    ctx.restore();

    // Bulky furnace square-octagonal hull
    ctx.fillStyle = flash ? '#FFF7E6' : '#4A3A32';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#96714A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-r * 0.82, -r * 0.88, r * 1.55, r * 1.76, 6);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Glowing ember grate ribs in chest
      const heat = 0.72 + 0.28 * Math.sin(timeSec * 6.4);
      ctx.fillStyle = `rgba(242, 92, 42, ${heat.toFixed(2)})`;
      ctx.fillRect(-r * 0.35, -r * 0.45, r * 0.8, r * 0.9);
      ctx.fillStyle = '#2B201A';
      for (let gy = -r * 0.32; gy <= r * 0.32; gy += 6) {
        ctx.fillRect(-r * 0.35, gy, r * 0.8, 2.2);
      }

      // Riveted iron head dome + furnace visor
      ctx.fillStyle = '#332822';
      ctx.strokeStyle = '#C99132';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(r * 0.12, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFB347';
      ctx.fillRect(r * 0.26, -4, 4.5, 8);
    }
  }

  /**
   * 2. Gear Hound — sleek crouched clockwork mastiff, exposed spinning brass mainspring, snap-jaw.
   */
  private drawGearHound(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const stride = Math.sin(timeSec * 16) * 3;

    // Paws / crouched mechanical legs
    ctx.fillStyle = flash ? '#FFFFFF' : '#5E4B35';
    ctx.fillRect(r * 0.25 + stride, -r * 0.76, 8, 4.5);
    ctx.fillRect(r * 0.25 - stride, r * 0.32, 8, 4.5);
    ctx.fillRect(-r * 0.8 - stride, -r * 0.72, 8, 4.5);
    ctx.fillRect(-r * 0.8 + stride, r * 0.28, 8, 4.5);

    // Tapered sleek chassis
    ctx.fillStyle = flash ? '#FFF7E6' : '#7C6447';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#D99B26';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(r * 1.15, 0);
    ctx.lineTo(r * 0.45, -r * 0.62);
    ctx.lineTo(-r * 0.92, -r * 0.44);
    ctx.lineTo(-r * 1.1, 0);
    ctx.lineTo(-r * 0.92, r * 0.44);
    ctx.lineTo(r * 0.45, r * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Exposed spinning brass mainspring gear along spine
      ctx.fillStyle = '#B8842B';
      ctx.strokeStyle = '#F7D26A';
      ctx.lineWidth = 1.1;
      drawGearShape(ctx, -r * 0.15, 0, r * 0.45, r * 0.32, 8, timeSec * 7.5, 4, 2.5);

      // Snap-jaw snout & ember optics
      ctx.fillStyle = '#E04F2E';
      ctx.beginPath();
      ctx.arc(r * 0.56, -3.4, 2, 0, Math.PI * 2);
      ctx.arc(r * 0.56, 3.4, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 3. Aqueduct Lancer — tall slender verdigris automaton with long thrusting hydraulic lance.
   */
  private drawAqueductLancer(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const thrust =
      enemy.state === 'attack' ? 16 : enemy.state === 'windup' ? -9 : Math.sin(timeSec * 4) * 1.5;

    // Long brass-tipped hydraulic lance
    ctx.save();
    ctx.translate(thrust, r * 0.46);
    ctx.fillStyle = flash ? '#FFFFFF' : '#B89048';
    ctx.fillRect(-r * 0.9, -2, r * 2.3, 4);
    // Gleaming spear head
    ctx.fillStyle = flash ? '#FFFFFF' : '#7CECD9';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#1E4C46';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(r * 1.3, -4.5);
    ctx.lineTo(r * 2.15, 0);
    ctx.lineTo(r * 1.3, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Streamlined verdigris torso & chevron pauldrons
    ctx.fillStyle = flash ? '#FFF7E6' : '#265E57';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#C8A26A';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(r * 0.72, 0);
    ctx.lineTo(0, -r * 0.88);
    ctx.lineTo(-r * 0.72, -r * 0.55);
    ctx.lineTo(-r * 0.52, 0);
    ctx.lineTo(-r * 0.72, r * 0.55);
    ctx.lineTo(0, r * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Flared bronze crest helm
      ctx.fillStyle = '#1B3F3A';
      ctx.strokeStyle = '#48C4B2';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(2, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#9BF5E6';
      ctx.fillRect(r * 0.16, -2.5, 5, 5);
    }
  }

  /**
   * 4. Chronomancer Acolyte — robed teal-charcoal scholar, bronze astrolabe collar, orbiting hourglass.
   */
  private drawChronomancerAcolyte(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;

    // Draped scholar robes
    ctx.fillStyle = flash ? '#FFF7E6' : '#233D3A';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#D9A438';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Bronze astrolabe shoulder collar
      ctx.strokeStyle = '#F2B830';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, -Math.PI * 0.75, Math.PI * 0.75);
      ctx.stroke();

      // Hooded mask with single glowing gold eye
      ctx.fillStyle = '#152524';
      ctx.beginPath();
      ctx.arc(2, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#F7D26A';
      ctx.beginPath();
      ctx.arc(r * 0.25, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting golden hourglass focus
      const orbAng = timeSec * 2.8;
      const hx = Math.cos(orbAng) * (r + 7);
      const hy = Math.sin(orbAng) * (r + 7);
      ctx.fillStyle = '#F2B830';
      ctx.beginPath();
      ctx.moveTo(hx - 4, hy - 5);
      ctx.lineTo(hx + 4, hy - 5);
      ctx.lineTo(hx, hy);
      ctx.lineTo(hx + 4, hy + 5);
      ctx.lineTo(hx - 4, hy + 5);
      ctx.lineTo(hx, hy);
      ctx.closePath();
      ctx.fill();
    }
  }

  /**
   * 5. Pendulum Drone — hovering obsidian-brass gyro sphere with orbiting curved razor blades.
   */
  private drawPendulumDrone(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const spin = timeSec * (enemy.state === 'attack' ? 11 : 4.5);

    // Orbiting twin crescent pendulum blades
    ctx.save();
    ctx.rotate(spin);
    for (let i = 0; i < 2; i += 1) {
      ctx.rotate(Math.PI);
      ctx.strokeStyle = flash ? '#FFFFFF' : '#E3B04B';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.08, -0.55, 0.55);
      ctx.stroke();

      ctx.strokeStyle = flash ? '#FFFFFF' : '#E04F2E';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.18, -0.45, 0.45);
      ctx.stroke();
    }
    ctx.restore();

    // Central obsidian gyroscope core
    ctx.fillStyle = flash ? '#FFF7E6' : '#2C272B';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#C89236';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Glowing crimson-amber optic lens
      ctx.fillStyle = '#E04F2E';
      ctx.beginPath();
      ctx.arc(r * 0.28, 0, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF1B8';
      ctx.beginPath();
      ctx.arc(r * 0.34, -1, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 6. Shielded Sentinel — heavy armored warden carrying an unmistakable curved directional FRONT SHIELD!
   */
  private drawShieldedSentinel(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const hasShield = enemy.shield > 0 || enemy.maxShield === 0;

    // Short brass-studded war mace on right flank
    ctx.fillStyle = flash ? '#FFFFFF' : '#6B543E';
    ctx.fillRect(0, r * 0.54, r * 0.78, 4.5);
    ctx.fillStyle = flash ? '#FFFFFF' : '#D99B26';
    ctx.beginPath();
    ctx.arc(r * 0.85, r * 0.6, 5.2, 0, Math.PI * 2);
    ctx.fill();

    // Broad armored body
    ctx.fillStyle = flash ? '#FFF7E6' : '#4B443B';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#B58942';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-r * 0.78, -r * 0.84, r * 1.4, r * 1.68, 7);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Helm with horizontal iron visor
      ctx.fillStyle = '#2E2924';
      ctx.beginPath();
      ctx.arc(-1, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F2B830';
      ctx.fillRect(r * 0.14, -4, 3.5, 8);
    }

    // UNMISTAKABLE DIRECTIONAL FRONT TOWER SHIELD
    ctx.save();
    const shieldOffset = enemy.state === 'attack' ? 5 : 0;
    ctx.translate(shieldOffset, 0);

    // Curved thick iron-and-brass tower shield plate
    ctx.strokeStyle = flash ? '#FFFFFF' : '#2D251E';
    ctx.lineWidth = 10;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    ctx.strokeStyle = flash
      ? '#FFFFFF'
      : hasShield
        ? '#E3B04B'
        : '#756654';
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, -Math.PI * 0.4, Math.PI * 0.4);
    ctx.stroke();

    // Active energy ward sheen on front of shield when shield HP > 0
    if (enemy.shield > 0 && !flash) {
      const shimmer = 0.55 + 0.3 * Math.sin(timeSec * 6);
      ctx.strokeStyle = `rgba(247, 210, 106, ${shimmer.toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.15, -Math.PI * 0.36, Math.PI * 0.36);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 7. Ember Mortar — heavy tripod artillery rig with wide brass mortar barrel & molten hopper.
   */
  private drawEmberMortar(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const recoil = enemy.state === 'attack' ? -5 : 0;

    // 4 heavy splayed iron tripod anchor legs
    ctx.strokeStyle = flash ? '#FFFFFF' : '#3D2C24';
    ctx.lineWidth = 5;
    for (let i = 0; i < 4; i += 1) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * (r * 1.05), Math.sin(ang) * (r * 1.05));
      ctx.stroke();
    }

    // Round heavy furnace chassis
    ctx.fillStyle = flash ? '#FFF7E6' : '#3D2722';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#B57B3A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Wide brass mortar barrel aiming forward
    ctx.fillStyle = flash ? '#FFFFFF' : '#7D5C34';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#E3B04B';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-4 + recoil, -r * 0.36, r * 1.24, r * 0.72);
    ctx.strokeRect(-4 + recoil, -r * 0.36, r * 1.24, r * 0.72);

    if (!flash) {
      // Glowing molten bore mouth
      const glow = 0.7 + 0.3 * Math.sin(timeSec * 8);
      ctx.fillStyle = `rgba(255, 118, 46, ${glow.toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(r * 1.15 + recoil, 0, 3.8, r * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear molten ember hopper
      ctx.fillStyle = '#F26430';
      ctx.beginPath();
      ctx.arc(-r * 0.34, 0, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 8. Rift Stalker — razor-angled sleek obsidian assassin with twin curved verdigris rift daggers.
   */
  private drawRiftStalker(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const flicker = 0.78 + 0.22 * Math.sin(timeSec * 14 + enemy.pos.x * 0.05);

    ctx.save();
    if (!flash) {
      ctx.globalAlpha = flicker;
    }

    // Twin curved verdigris rift daggers extending forward
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = flash ? '#FFFFFF' : '#38BFA7';
      ctx.strokeStyle = flash ? '#FFFFFF' : '#B5FAF0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r * 0.2, side * (r * 0.48));
      ctx.quadraticCurveTo(r * 0.9, side * (r * 0.85), r * 1.42, side * (r * 0.22));
      ctx.quadraticCurveTo(r * 0.78, side * (r * 0.45), r * 0.12, side * (r * 0.3));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Razor-faceted angular obsidian torso
    ctx.fillStyle = flash ? '#FFF7E6' : '#201D1E';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#38BFA7';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(r * 0.92, 0);
    ctx.lineTo(-r * 0.15, -r * 0.76);
    ctx.lineTo(-r * 1.05, -r * 0.34);
    ctx.lineTo(-r * 0.62, 0);
    ctx.lineTo(-r * 1.05, r * 0.34);
    ctx.lineTo(-r * 0.15, r * 0.76);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Twin slanted verdigris visor slits
      ctx.fillStyle = '#7CECD9';
      ctx.fillRect(r * 0.32, -4.5, 4.5, 2.2);
      ctx.fillRect(r * 0.32, 2.3, 4.5, 2.2);
    }

    ctx.restore();
  }

  /**
   * 9. Eclipse Turret — stationary octagonal hammered-brass gun emplacement with twin solar prism lenses.
   */
  private drawEclipseTurret(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;

    // Stationary octagonal riveted baseplate (counter-rotated out of aim so base feels bolted!)
    ctx.save();
    ctx.rotate(-facingAngle(enemy.facing));
    ctx.fillStyle = flash ? '#FFF7E6' : '#3D2F23';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#B88940';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const vx = Math.cos(ang) * (r * 0.96);
      const vy = Math.sin(ang) * (r * 0.96);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Rotating twin solar-prism emitter rails
    ctx.fillStyle = flash ? '#FFFFFF' : '#634832';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#E3B04B';
    ctx.lineWidth = 1.5;
    ctx.fillRect(0, -r * 0.44, r * 1.18, r * 0.24);
    ctx.strokeRect(0, -r * 0.44, r * 1.18, r * 0.24);
    ctx.fillRect(0, r * 0.2, r * 1.18, r * 0.24);
    ctx.strokeRect(0, r * 0.2, r * 1.18, r * 0.24);

    // Central brass turret cap & solar focusing core
    ctx.fillStyle = flash ? '#FFFFFF' : '#4E3826';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F2B830';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      const charge =
        enemy.state === 'windup'
          ? 0.55 + enemy.telegraphProgress * 0.45
          : 0.45 + 0.25 * Math.sin(timeSec * 5.2);
      ctx.fillStyle = `rgba(242, 92, 42, ${charge.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(r * 0.25, 0, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF1B8';
      ctx.beginPath();
      ctx.arc(r * 0.3, 0, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 10. Gilded Templar — imposing royal-gold knight with sunburst helm, flowing tabard, ornate clockwork halberd.
   */
  private drawGildedTemplar(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
    timeSec: number,
    flash: boolean,
  ): void {
    const r = enemy.radius;
    const halberdSwing =
      enemy.state === 'attack' ? -1.15 : enemy.state === 'windup' ? 1.1 : 0.45;

    // Flowing crimson-gold battle tabard behind knight
    ctx.fillStyle = flash ? '#FFFFFF' : '#7A251B';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F2C04B';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.55);
    ctx.lineTo(-r * 1.25, -r * 0.42 + Math.sin(timeSec * 6) * 2);
    ctx.lineTo(-r * 1.25, r * 0.42 + Math.sin(timeSec * 6) * 2);
    ctx.lineTo(-r * 0.2, r * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ornate golden clockwork halberd
    ctx.save();
    ctx.rotate(halberdSwing);
    ctx.fillStyle = flash ? '#FFFFFF' : '#C89236';
    ctx.fillRect(-r * 0.7, r * 0.46, r * 2.45, 4);
    // Crescent axe blade + spear tip
    ctx.fillStyle = flash ? '#FFFFFF' : '#F7D26A';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#5E4014';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(r * 1.2, r * 0.46);
    ctx.quadraticCurveTo(r * 1.65, r * 1.12, r * 1.92, r * 0.48);
    ctx.lineTo(r * 2.2, r * 0.48);
    ctx.lineTo(r * 1.68, r * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Royal gilded plate shoulders & breastplate
    ctx.fillStyle = flash ? '#FFF7E6' : '#8C6A20';
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F7D26A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.74, r * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      // Sunburst crested greathelm
      ctx.fillStyle = '#332512';
      ctx.strokeStyle = '#F7D26A';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(2, 0, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Sunburst crown spikes
      ctx.strokeStyle = '#FFF0B2';
      ctx.lineWidth = 1.6;
      for (let i = -2; i <= 2; i += 1) {
        const ang = Math.PI + i * 0.36;
        ctx.beginPath();
        ctx.moveTo(2 + Math.cos(ang) * (r * 0.44), Math.sin(ang) * (r * 0.44));
        ctx.lineTo(2 + Math.cos(ang) * (r * 0.76), Math.sin(ang) * (r * 0.76));
        ctx.stroke();
      }

      // Radiant T-visor glow
      ctx.fillStyle = '#FFF3C4';
      ctx.fillRect(r * 0.22, -4.5, 4, 9);
    }
  }

  // ---------------------------------------------------------------------------
  // CHRONO STASIS CRYSTAL ENCASEMENT + HP BAR
  // ---------------------------------------------------------------------------

  public drawStasisCrystalEncasement(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    stasisFactor: number,
    timeSec: number,
    storedDamage = 0,
  ): void {
    const r = radius + 9;
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 8);
    const kineticIntensity = clamp(1 - stasisFactor, 0.25, 1);
    const chargeRatio = storedDamage > 0 ? clamp(storedDamage / 120, 0.15, 1) : 0;

    ctx.save();
    ctx.translate(x, y);

    // Translucent faceted amber -> incandescent white-gold hexagonal crystal prism
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const vx = Math.cos(ang) * r;
      const vy = Math.sin(ang) * (r * 1.08);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();

    const fillR = Math.round(242 + 13 * chargeRatio);
    const fillG = Math.round(184 + 58 * chargeRatio);
    const fillB = Math.round(48 + 148 * chargeRatio);
    ctx.fillStyle = `rgba(${fillR}, ${fillG}, ${fillB}, ${(0.24 * kineticIntensity + chargeRatio * 0.18).toFixed(2)})`;
    ctx.fill();
    ctx.strokeStyle = chargeRatio > 0.6
      ? `rgba(255, 248, 212, ${(0.95 * pulse).toFixed(2)})`
      : `rgba(255, 224, 128, ${(0.88 * pulse).toFixed(2)})`;
    ctx.lineWidth = 2.2 + chargeRatio * 1.2;
    ctx.stroke();

    // Inner crystalline facet lines
    ctx.strokeStyle = 'rgba(255, 244, 198, 0.48)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.08);
    ctx.lineTo(-r * 0.35, 0);
    ctx.lineTo(0, r * 1.08);
    ctx.moveTo(r * 0.86, -r * 0.54);
    ctx.lineTo(-r * 0.35, 0);
    ctx.stroke();

    // Progressive incandescent fracture cracks as stored kinetic damage climbs!
    const crackCount =
      storedDamage >= 120
        ? 6
        : storedDamage >= 75
          ? 5
          : storedDamage >= 40
            ? 4
            : storedDamage >= 15
              ? 2
              : 0;
    if (crackCount > 0) {
      ctx.strokeStyle = storedDamage >= 75 ? '#FFF9DC' : '#FFD464';
      ctx.lineWidth = 1.6;
      for (let c = 0; c < crackCount; c += 1) {
        const a = (c / 6) * Math.PI * 2 + 0.3;
        const midR = r * 0.48;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a + 0.16) * midR, Math.sin(a + 0.16) * midR);
        ctx.lineTo(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94);
        ctx.stroke();
      }
    }

    // Pulsing kinetic stored-damage arc around crystal base
    const arcProgress = chargeRatio > 0 ? chargeRatio : kineticIntensity;
    ctx.strokeStyle = chargeRatio > 0.5
      ? `rgba(255, 216, 98, ${(0.9 * pulse).toFixed(2)})`
      : `rgba(224, 96, 46, ${(0.75 * pulse).toFixed(2)})`;
    ctx.lineWidth = 2.6 + chargeRatio;
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * arcProgress);
    ctx.stroke();

    // True Kinetic Counter Badge ("STORED: N")
    if (storedDamage >= 1) {
      const label = `STORED: ${Math.round(storedDamage)}`;
      const by = r + 15;
      ctx.fillStyle = 'rgba(18, 12, 9, 0.86)';
      ctx.strokeStyle = '#F2C04B';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-38, by - 8, 76, 16);
      ctx.strokeRect(-38, by - 8, 76, 16);
      ctx.fillStyle = '#FFF4C8';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, by);
    }

    ctx.restore();
  }

  private drawEnemyHealthBar(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyState,
  ): void {
    const barW = Math.max(30, enemy.radius * 1.9);
    const barH = 5;
    const bx = enemy.pos.x - barW * 0.5;
    const by = enemy.pos.y - enemy.radius - 14;
    const hpRatio = enemy.maxHp > 0 ? clamp(enemy.hp / enemy.maxHp, 0, 1) : 0;

    ctx.save();
    // Dark obsidian backing frame
    ctx.fillStyle = 'rgba(14, 11, 9, 0.85)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);

    // Ember vermilion HP fill
    ctx.fillStyle = enemy.elite ? '#F2B830' : '#E04F2E';
    ctx.fillRect(bx, by, barW * hpRatio, barH);

    // Subtle top specular highlight
    ctx.fillStyle = 'rgba(255, 232, 185, 0.35)';
    ctx.fillRect(bx, by, barW * hpRatio, 1.5);

    // Optional directional shield bar stacked cleanly above HP bar
    if (enemy.maxShield > 0 && enemy.shield > 0) {
      const shRatio = clamp(enemy.shield / enemy.maxShield, 0, 1);
      ctx.fillStyle = 'rgba(14, 11, 9, 0.85)';
      ctx.fillRect(bx - 1, by - 6, barW + 2, 4);
      ctx.fillStyle = '#E8C15A';
      ctx.fillRect(bx, by - 5, barW * shRatio, 2.5);
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // PROJECTILES
  // ---------------------------------------------------------------------------

  public renderProjectile(
    ctx: CanvasRenderingContext2D,
    proj: Projectile,
    timeSec: number,
  ): void {
    const { pos, vel, radius, kind, parried } = proj;
    const angle = facingAngle(vel);
    const isReflected = parried || kind === 'parried_orb';

    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Subtle ground shadow beneath projectile
    ctx.fillStyle = 'rgba(8, 6, 4, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, radius + 6, radius * 0.85, radius * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Chrono Stasis amber ring if slowed
    if (proj.stasisFactor < 0.5) {
      ctx.strokeStyle = 'rgba(242, 184, 48, 0.78)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (isReflected) {
      // VISUALLY UNMISTAKABLE REFLECTED GOLD PARRY-BOLT
      ctx.rotate(angle);
      // Radiant golden wake
      const wakeGrad = ctx.createLinearGradient(-radius * 3.4, 0, radius, 0);
      wakeGrad.addColorStop(0, 'rgba(242, 184, 48, 0)');
      wakeGrad.addColorStop(1, 'rgba(255, 232, 148, 0.75)');
      ctx.fillStyle = wakeGrad;
      ctx.beginPath();
      ctx.moveTo(radius, -radius * 0.7);
      ctx.lineTo(-radius * 3.4, 0);
      ctx.lineTo(radius, radius * 0.7);
      ctx.closePath();
      ctx.fill();

      // Rotating brass counter-ring
      ctx.save();
      ctx.rotate(timeSec * 12);
      ctx.strokeStyle = '#F7D26A';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 3.5, 0, Math.PI * 1.5);
      ctx.stroke();
      ctx.restore();

      // Bright gold core orb
      ctx.fillStyle = '#F2B830';
      ctx.strokeStyle = '#FFF9E0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    switch (kind) {
      case 'ember_bolt': {
        ctx.rotate(angle);
        // Tapered molten ember streak
        const grad = ctx.createLinearGradient(-radius * 2.8, 0, radius * 1.3, 0);
        grad.addColorStop(0, 'rgba(224, 79, 46, 0)');
        grad.addColorStop(0.55, '#E04F2E');
        grad.addColorStop(1, '#FFF1B8');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(radius * 1.4, 0);
        ctx.lineTo(-radius * 0.4, -radius * 0.85);
        ctx.lineTo(-radius * 2.8, 0);
        ctx.lineTo(-radius * 0.4, radius * 0.85);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FFE89E';
        ctx.beginPath();
        ctx.arc(radius * 0.2, 0, radius * 0.48, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'chrono_shard': {
        ctx.rotate(angle);
        ctx.fillStyle = '#F2B830';
        ctx.strokeStyle = '#FFF3C4';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(radius * 1.5, 0);
        ctx.lineTo(0, -radius * 0.78);
        ctx.lineTo(-radius * 1.3, 0);
        ctx.lineTo(0, radius * 0.78);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }

      case 'arc_wave': {
        ctx.rotate(angle);
        ctx.strokeStyle = proj.color || '#E06832';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(-radius * 0.4, 0, radius * 1.35, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.stroke();

        ctx.strokeStyle = '#FFF1B8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-radius * 0.25, 0, radius * 1.35, -Math.PI * 0.34, Math.PI * 0.34);
        ctx.stroke();
        break;
      }

      case 'molten_orb': {
        // Heavy swirling magma sphere
        const orbGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, radius * 1.2);
        orbGrad.addColorStop(0, '#FFF1B8');
        orbGrad.addColorStop(0.45, '#F26430');
        orbGrad.addColorStop(1, '#5C1B10');
        ctx.fillStyle = orbGrad;
        ctx.beginPath();
        ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#D99B26';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }

      case 'tide_ring': {
        // Shimmering verdigris water-orb with rotating brass ring
        const waterGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, radius);
        waterGrad.addColorStop(0, '#D4FAF2');
        waterGrad.addColorStop(0.55, '#35A897');
        waterGrad.addColorStop(1, '#194D46');
        ctx.fillStyle = waterGrad;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.rotate(timeSec * 6);
        ctx.strokeStyle = '#D4B176';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, radius + 2.5, 0, Math.PI * 1.4);
        ctx.stroke();
        break;
      }

      case 'pendulum_blade': {
        // Spinning notched brass saw-gear
        ctx.fillStyle = '#C89236';
        ctx.strokeStyle = '#FFF1B8';
        ctx.lineWidth = 1.4;
        drawGearShape(ctx, 0, 0, radius * 1.32, radius * 0.86, 8, timeSec * 16, 4, radius * 0.32);

        ctx.fillStyle = '#E04F2E';
        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.28, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'solar_beam': {
        // Searing gold-vermilion lance/laser beam segment
        ctx.rotate(angle);
        const beamLen = Math.max(26, radius * 4.2);
        ctx.strokeStyle = 'rgba(224, 79, 46, 0.52)';
        ctx.lineWidth = radius * 1.9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-beamLen * 0.5, 0);
        ctx.lineTo(beamLen * 0.5, 0);
        ctx.stroke();

        ctx.strokeStyle = '#F7C95C';
        ctx.lineWidth = radius * 1.05;
        ctx.beginPath();
        ctx.moveTo(-beamLen * 0.48, 0);
        ctx.lineTo(beamLen * 0.48, 0);
        ctx.stroke();

        ctx.strokeStyle = '#FFFDF0';
        ctx.lineWidth = Math.max(2, radius * 0.42);
        ctx.beginPath();
        ctx.moveTo(-beamLen * 0.44, 0);
        ctx.lineTo(beamLen * 0.44, 0);
        ctx.stroke();
        break;
      }
    }

    ctx.restore();
  }
}
