import { describe, expect, it } from 'vitest';
import { AudioEngine, type MusicMood } from '../src/audio';
import { VFXManager, VFX_PALETTE } from '../src/vfx';

function createMockCanvasContext(): {
  ctx: CanvasRenderingContext2D;
  getSaveDepth: () => number;
  getDrawCalls: () => number;
} {
  let saveDepth = 0;
  let drawCalls = 0;

  const mockGradient = {
    addColorStop: () => {},
  };

  const mock: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '16px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    shadowColor: 'transparent',
    shadowBlur: 0,
    save: () => {
      saveDepth += 1;
    },
    restore: () => {
      saveDepth -= 1;
    },
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    setTransform: () => {},
    clearRect: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    ellipse: () => {},
    rect: () => {},
    fill: () => {
      drawCalls += 1;
    },
    stroke: () => {
      drawCalls += 1;
    },
    fillRect: () => {
      drawCalls += 1;
    },
    strokeRect: () => {
      drawCalls += 1;
    },
    fillText: () => {
      drawCalls += 1;
    },
    strokeText: () => {
      drawCalls += 1;
    },
    setLineDash: () => {},
    createRadialGradient: () => mockGradient,
    createLinearGradient: () => mockGradient,
  };

  return {
    ctx: mock as unknown as CanvasRenderingContext2D,
    getSaveDepth: () => saveDepth,
    getDrawCalls: () => drawCalls,
  };
}

describe('AudioEngine (SSR/Node safety, mixer, moods, time-warp)', () => {
  it('operates safely in Node/SSR without Web Audio API', async () => {
    const engine = new AudioEngine();
    await expect(engine.unlock()).resolves.toBeUndefined();

    expect(() => engine.playSfx('slash_1')).not.toThrow();
    expect(() => engine.playSfx('parry_clang', 0.8, 0.05)).not.toThrow();
    expect(() => engine.playDialogueBlip('kaelen')).not.toThrow();
    expect(() => engine.playDialogueBlip('solis')).not.toThrow();
    expect(() => engine.duckMusic(0.5, 0.3)).not.toThrow();
    expect(() => engine.triggerRewindWarp()).not.toThrow();

    engine.dispose();
    // Safe to call after dispose
    expect(() => engine.playSfx('ui_click')).not.toThrow();
  });

  it('clamps and persists mixer settings and mute toggling', () => {
    const engine = new AudioEngine();
    engine.setMasterVolume(1.5);
    engine.setMusicVolume(-0.2);
    engine.setSfxVolume(0.42);
    expect(engine.getSettings()).toEqual({
      masterVolume: 1,
      musicVolume: 0,
      sfxVolume: 0.42,
      muted: false,
    });

    expect(engine.toggleMute()).toBe(true);
    expect(engine.getSettings().muted).toBe(true);
    expect(engine.toggleMute()).toBe(false);

    engine.setSettings({ masterVolume: 0.7, musicVolume: 0.5, muted: true });
    expect(engine.getSettings()).toEqual({
      masterVolume: 0.7,
      musicVolume: 0.5,
      sfxVolume: 0.42,
      muted: true,
    });

    engine.dispose();
  });

  it('tracks mood transitions and time-warp intensity clamping', () => {
    const engine = new AudioEngine();
    expect(engine.getMood()).toBe('silent');

    const moods: MusicMood[] = ['title', 'explore', 'combat', 'boss', 'victory', 'silent'];
    for (const mood of moods) {
      engine.setMood(mood, 0.4);
      expect(engine.getMood()).toBe(mood);
      expect(engine.getMusicMood()).toBe(mood);
    }

    engine.setMusicMood('boss');
    expect(engine.getMood()).toBe('boss');

    engine.setTimeWarp(0.85);
    expect(engine.getTimeWarp()).toBeCloseTo(0.85, 5);
    engine.setTimeWarp(3.5);
    expect(engine.getTimeWarp()).toBe(1);
    engine.setTimeWarp(-1);
    expect(engine.getTimeWarp()).toBe(0);

    engine.dispose();
  });

  it('tracks biome chapters (1..5), boss phases (1..3), and chrono_dodge SFX safely in Node', () => {
    const engine = new AudioEngine();

    for (const ch of [1, 2, 3, 4, 5] as const) {
      engine.setBiome(ch);
      expect(engine.getBiome()).toBe(ch);
    }

    engine.setChapter(4);
    expect(engine.getBiome()).toBe(4);

    for (const phase of [1, 2, 3] as const) {
      engine.setBossPhase(phase);
      expect(engine.getBossPhase()).toBe(phase);
    }

    expect(() => engine.playSfx('chrono_dodge', 0.9, 0.04)).not.toThrow();
    engine.dispose();
  });
});

describe('VFXManager (pooling, hitstop, slow-mo, camera projection, lighting)', () => {
  it('enforces the 1,200 particle pool cap on overflow and expires cleanly', () => {
    const vfx = new VFXManager();
    expect(vfx.particles.getCapacity()).toBe(1200);

    for (let i = 0; i < 1500; i++) {
      vfx.particles.spawn({
        kind: 'ember',
        x: i % 400,
        y: (i * 3) % 400,
        life: 0.2,
      });
    }

    expect(vfx.particles.getActiveCount()).toBe(1200);

    // Advance beyond particle lifetime -> all expire back to pool
    for (let i = 0; i < 6; i++) {
      vfx.update(0.05);
    }
    expect(vfx.particles.getActiveCount()).toBe(0);
  });

  it('returns simDt === 0 during hitstop and 0 < simDt < rawDt during slow-mo', () => {
    const vfx = new VFXManager();
    const rawDt = 0.016;

    // Baseline normal step
    const normalDt = vfx.update(rawDt);
    expect(normalDt).toBeCloseTo(rawDt, 6);
    expect(vfx.isHitStopped()).toBe(false);

    // Hitstop
    vfx.triggerHitStop(0.05);
    expect(vfx.isHitStopped()).toBe(true);
    const frozenDt = vfx.update(rawDt);
    expect(frozenDt).toBe(0);

    // Expire hitstop
    vfx.update(0.05);
    expect(vfx.isHitStopped()).toBe(false);
    const resumedDt = vfx.update(rawDt);
    expect(resumedDt).toBeCloseTo(rawDt, 6);

    // Slow-mo
    vfx.camera.triggerSlowMo(0.25, 0.2, 4.0);
    const slowDt = vfx.update(rawDt);
    expect(slowDt).toBeGreaterThan(0);
    expect(slowDt).toBeLessThan(rawDt);
    expect(slowDt).toBeCloseTo(rawDt * 0.25, 5);
  });

  it('preserves exact camera worldToScreen <-> screenToWorld projection round-trip', () => {
    const vfx = new VFXManager();
    vfx.camera.setViewport(1280, 720);
    vfx.camera.snapTo(640, 420);
    vfx.camera.setBaseZoom(1.15);
    vfx.camera.addTrauma(0.5);
    vfx.update(0.016);

    const points = [
      { x: 640, y: 420 },
      { x: 120, y: 880 },
      { x: 1410, y: 155 },
    ];

    for (const pt of points) {
      const screen = vfx.camera.worldToScreen(pt.x, pt.y, 1280, 720);
      const back = vfx.camera.screenToWorld(screen.x, screen.y, 1280, 720);
      expect(back.x).toBeCloseTo(pt.x, 4);
      expect(back.y).toBeCloseTo(pt.y, 4);
    }
  });

  it('updates lighting, telegraphs, and post-FX states and renders with balanced ctx.save/restore depth', () => {
    const vfx = new VFXManager();

    // Exercise choreographed combat/time triggers + lighting & post-FX hooks
    vfx.onPlayerSlash(300, 300, 0.4, 3);
    vfx.onHitEnemy(360, 310, 0.4, 48, true);
    vfx.onParry(320, 305);
    vfx.onStasisFreeze(420, 300, 125);
    vfx.onStasisShatter(420, 300, 125, 92);
    vfx.onRewind(420, 300, 260, 280);
    vfx.onBossPhaseTransition(900, 500, 'PHASE II');

    vfx.setDynamicLights([
      { pos: { x: 300, y: 300 }, radius: 140, color: VFX_PALETTE.solarGold, intensity: 0.7 },
    ]);
    vfx.lighting.setStasisZones([{ x: 420, y: 300, radius: 125, remainingRatio: 0.7 }]);
    vfx.lighting.spawnTelegraph({
      shape: 'circle',
      x: 500,
      y: 400,
      radius: 90,
      duration: 0.8,
    });
    vfx.lighting.pushTelegraph({
      shape: 'cone',
      x: 500,
      y: 400,
      radius: 140,
      angle: 0,
      spread: 0.9,
      progress: 0.5,
    });
    vfx.lighting.setStasisIntensity(0.8);
    vfx.lighting.setHealthPercent(0.2);

    // Step past initial parry hitstop so particles/text advance
    for (let i = 0; i < 8; i++) {
      vfx.update(0.02);
    }

    const { ctx, getSaveDepth, getDrawCalls } = createMockCanvasContext();
    vfx.renderWorldBack(ctx);
    expect(getSaveDepth()).toBe(0);

    vfx.renderWorldFront(ctx);
    expect(getSaveDepth()).toBe(0);

    vfx.renderScreenPost(ctx, 1280, 720, 0.25);
    expect(getSaveDepth()).toBe(0);

    vfx.render(ctx, { x: 100, y: 100 });
    expect(getSaveDepth()).toBe(0);

    vfx.renderLighting(ctx, { x: 100, y: 100 }, 1280, 720, 0.2);
    expect(getSaveDepth()).toBe(0);
    expect(getDrawCalls()).toBeGreaterThan(10);

    vfx.clear();
    expect(vfx.particles.getActiveCount()).toBe(0);
  });

  it('clears per-frame telegraphs cleanly and preserves HiDPI transform in renderScreenPost unless explicit DPR is passed', () => {
    const vfx = new VFXManager();

    // Verify clearFrameTelegraphs prevents stale telegraphs from rendering
    vfx.lighting.pushTelegraph({
      shape: 'circle',
      x: 400,
      y: 300,
      radius: 100,
      progress: 0.6,
    });
    vfx.lighting.clearFrameTelegraphs();

    const emptyMock = createMockCanvasContext();
    vfx.lighting.renderTelegraphs(emptyMock.ctx);
    expect(emptyMock.getDrawCalls()).toBe(0);
    expect(emptyMock.getSaveDepth()).toBe(0);

    // Track setTransform calls on renderScreenPost
    const transformCalls: number[][] = [];
    const dprMock = createMockCanvasContext();
    (dprMock.ctx as unknown as { setTransform: (...args: number[]) => void }).setTransform = (
      ...args: number[]
    ) => {
      transformCalls.push(args);
    };

    // Default call without explicit DPR must preserve caller's DPR matrix (no setTransform(1,0,0,1,0,0) reset!)
    vfx.lighting.setStasisIntensity(0.7);
    vfx.lighting.update(0.05);
    vfx.lighting.renderScreenPost(dprMock.ctx, 1280, 720, 0.2);
    expect(transformCalls).toHaveLength(0);
    expect(dprMock.getSaveDepth()).toBe(0);
    expect(dprMock.getDrawCalls()).toBeGreaterThan(0);

    // Explicit dpr=2 applies exact HiDPI scale matrix
    vfx.lighting.renderScreenPost(dprMock.ctx, 1280, 720, 0.2, 2);
    expect(transformCalls).toEqual([[2, 0, 0, 2, 0, 0]]);
    expect(dprMock.getSaveDepth()).toBe(0);
  });
});
