import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../src/data/achievements';
import {
  ChronoSystem,
  ECHO_BUFFER_CAPACITY,
  ECHO_INVULN_SEC,
  InputManager,
  ProgressionSystem,
  PuzzleSystem,
  applyEffectiveStatsToPlayer,
  arcIntersectsCircle,
  circleIntersectsRect,
  clampToWorldBounds,
  compareGrades,
  createPuzzlePropsFromChapter,
  distance,
  getPendulumHeadPos,
  hasLineOfSight,
  resolveCircleAABB,
  resolveCircleObstacles,
  ringIntersectsCircle,
  screenToWorld,
  segmentIntersectsCircle,
  worldToScreen,
  type AchievementEvalStats,
} from '../src/engine';
import type {
  BossState,
  EnemyState,
  PlayerState,
  Projectile,
  Rect,
  UpgradeLevels,
} from '../src/types';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    pos: { x: 200, y: 200 },
    vel: { x: 0, y: 0 },
    facing: { x: 1, y: 0 },
    radius: 16,
    hp: 120,
    maxHp: 120,
    chrono: 100,
    maxChrono: 100,
    dashCharges: 2,
    maxDashCharges: 2,
    dashCooldown: 0,
    dashTimer: 0,
    dashDir: { x: 1, y: 0 },
    invulnTimer: 0,
    hitFlashTimer: 0,
    attackComboStep: 0,
    attackTimer: 0,
    attackCooldown: 0,
    attackArcAngle: 0,
    heavyChargeTimer: 0,
    parryWindowTimer: 0,
    parryCooldown: 0,
    stasisCooldown: 0,
    echoCooldown: 0,
    rewindCooldown: 0,
    overdriveTimer: 0,
    overdriveActive: false,
    comboCount: 0,
    comboTimer: 0,
    maxCombo: 0,
    emberShards: 0,
    chronoCores: 0,
    relics: [],
    equippedRelics: [],
    upgrades: { blade: 0, astrolabe: 0, plating: 0, echoCore: 0, stasisLens: 0 },
    alive: true,
    score: 0,
    damageTaken: 0,
    perfectParries: 0,
    echoesTriggered: 0,
    stasisCaptures: 0,
    ...overrides,
  };
}

function makeEnemy(id: string, x: number, y: number, hp = 100): EnemyState {
  return {
    id,
    kind: 'cinder_automaton',
    name: 'Cinder Automaton',
    pos: { x, y },
    vel: { x: 0, y: 0 },
    facing: { x: -1, y: 0 },
    radius: 20,
    hp,
    maxHp: hp,
    shield: 0,
    maxShield: 0,
    damage: 14,
    speed: 90,
    state: 'chase',
    stateTimer: 0,
    attackCooldown: 0,
    hitFlashTimer: 0,
    staggerTimer: 0,
    stasisFactor: 1,
    burnTimer: 0,
    patrolOrigin: { x, y },
    patrolTarget: null,
    telegraphProgress: 0,
    telegraphDir: { x: -1, y: 0 },
    elite: false,
    dropShards: 12,
  };
}

function makeBoss(x: number, y: number, hp = 600): BossState {
  return {
    id: 'boss_vulkan',
    bossId: 'vulkan',
    name: 'Vulkan-09',
    title: 'The Kiln Warden',
    chapter: 1,
    pos: { x, y },
    vel: { x: 0, y: 0 },
    facing: { x: -1, y: 0 },
    radius: 34,
    hp,
    maxHp: hp,
    shield: 0,
    maxShield: 0,
    phase: 1,
    maxPhases: 2,
    phaseTransitionTimer: 0,
    pattern: 'idle',
    patternStep: 0,
    patternTimer: 0,
    state: 'idle',
    stateTimer: 0,
    hitFlashTimer: 0,
    stasisFactor: 1,
    enraged: false,
    telegraphKind: 'none',
    telegraphProgress: 0,
    telegraphPos: { x, y },
    telegraphRadius: 0,
    telegraphAngle: 0,
    weakPointExposed: false,
  };
}

function makeProjectile(
  id: string,
  owner: Projectile['owner'],
  x: number,
  y: number,
): Projectile {
  return {
    id,
    owner,
    kind: 'ember_bolt',
    pos: { x, y },
    vel: { x: -200, y: 0 },
    radius: 8,
    damage: 15,
    lifetime: 2,
    maxLifetime: 2,
    color: '#E04F2E',
    piercing: false,
    homing: false,
    stasisFactor: 1,
    parried: false,
    hitIds: [],
  };
}

describe('Physics', () => {
  it('resolves Circle-AABB cardinal face pushout and smooth radial corner sliding', () => {
    const box: Rect = { x: 100, y: 100, w: 100, h: 100 };

    // Left face penetration
    const face = resolveCircleAABB({ x: 90, y: 150 }, 16, box);
    expect(face.collided).toBe(true);
    expect(face.normal.x).toBeCloseTo(-1, 5);
    expect(face.normal.y).toBeCloseTo(0, 5);
    expect(face.pos.x).toBeCloseTo(84, 5);
    expect(face.pos.y).toBeCloseTo(150, 5);

    // Top-left corner sliding: normal must be radial diagonal (-sqrt(1/2), -sqrt(1/2))
    const corner = resolveCircleAABB({ x: 92, y: 92 }, 16, box);
    expect(corner.collided).toBe(true);
    expect(corner.normal.x).toBeCloseTo(-Math.SQRT1_2, 4);
    expect(corner.normal.y).toBeCloseTo(-Math.SQRT1_2, 4);
    expect(distance(corner.pos, { x: 100, y: 100 })).toBeCloseTo(16, 4);

    // Circle center embedded inside box ejects through shallowest face
    const inside = resolveCircleAABB({ x: 105, y: 150 }, 16, box);
    expect(inside.collided).toBe(true);
    expect(inside.normal).toEqual({ x: -1, y: 0 });
    expect(inside.pos.x).toBeCloseTo(84, 5);

    // Multi-obstacle L-corner resolution clears both walls
    const walls: Rect[] = [
      { x: 0, y: 0, w: 200, h: 20 },
      { x: 0, y: 0, w: 20, h: 200 },
    ];
    const multi = resolveCircleObstacles({ x: 25, y: 25 }, 16, walls, 3);
    expect(multi.collided).toBe(true);
    expect(multi.pos.x).toBeGreaterThanOrEqual(36 - 1e-4);
    expect(multi.pos.y).toBeGreaterThanOrEqual(36 - 1e-4);
    expect(circleIntersectsRect(multi.pos, 15.9, walls[0])).toBe(false);
    expect(circleIntersectsRect(multi.pos, 15.9, walls[1])).toBe(false);
  });

  it('detects cone/arc hits including angular radius grazing and wraparound across +/-PI', () => {
    const origin = { x: 100, y: 100 };
    const halfArc = Math.PI / 4; // +/- 45 deg
    const range = 80;

    // Directly ahead within range
    expect(arcIntersectsCircle(origin, 0, halfArc, range, { x: 160, y: 100 }, 15)).toBe(true);
    // Directly behind
    expect(arcIntersectsCircle(origin, 0, halfArc, range, { x: 40, y: 100 }, 15)).toBe(false);
    // Out of range
    expect(arcIntersectsCircle(origin, 0, halfArc, range, { x: 210, y: 100 }, 15)).toBe(false);
    // Grazing edge just outside 45 deg angle, caught by target circle radius
    expect(arcIntersectsCircle(origin, 0, halfArc, range, { x: 135, y: 145 }, 16)).toBe(true);
    // Wraparound across PI / -PI
    expect(arcIntersectsCircle(origin, Math.PI, halfArc, range, { x: 45, y: 110 }, 12)).toBe(true);
    expect(arcIntersectsCircle(origin, -Math.PI, halfArc, range, { x: 45, y: 90 }, 12)).toBe(true);
  });

  it('handles segment-circle laser collision, line of sight, ring overlap, and world clamping', () => {
    // Laser from (0,0) to (200,0)
    const directHit = segmentIntersectsCircle({ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 100, y: 10 }, 16);
    expect(directHit.hit).toBe(true);
    expect(directHit.t).toBeCloseTo(0.5, 5);
    expect(directHit.closestPoint).toEqual({ x: 100, y: 0 });

    // Miss outside laser radius
    const miss = segmentIntersectsCircle({ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 100, y: 30 }, 16);
    expect(miss.hit).toBe(false);

    // Past endpoint clamps t=1
    const beyond = segmentIntersectsCircle({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 112, y: 0 }, 16);
    expect(beyond.hit).toBe(true);
    expect(beyond.t).toBe(1);

    // Line of sight blocked by pillar
    const pillar: Rect = { x: 80, y: 80, w: 40, h: 40 };
    expect(hasLineOfSight({ x: 20, y: 100 }, { x: 180, y: 100 }, [pillar])).toBe(false);
    expect(hasLineOfSight({ x: 20, y: 40 }, { x: 180, y: 40 }, [pillar])).toBe(true);

    // Expanding shockwave ring
    expect(ringIntersectsCircle({ x: 0, y: 0 }, 80, 100, { x: 90, y: 0 }, 10)).toBe(true);
    expect(ringIntersectsCircle({ x: 0, y: 0 }, 80, 100, { x: 10, y: 0 }, 10)).toBe(false);

    // World bounds clamping
    const clampedMin = clampToWorldBounds({ x: -50, y: -20 }, 16, 1600, 1000, 36);
    expect(clampedMin).toEqual({ x: 52, y: 52 });
    const clampedMax = clampToWorldBounds({ x: 1700, y: 1200 }, 16, 1600, 1000, 36);
    expect(clampedMax).toEqual({ x: 1548, y: 948 });
  });
});

describe('InputManager', () => {
  it('buffers combat actions for 140ms, consumes once, and expires past window', () => {
    const input = new InputManager({ bufferWindowMs: 140 });
    input.simulateKeyDown('KeyJ', 1000);

    expect(input.hasBuffered('attack', 1000)).toBe(true);
    expect(input.hasBuffered('attack', 1140)).toBe(true);
    expect(input.consumeBuffered('attack', 1120)).toBe(true);
    // Consumed once -> cannot double-fire
    expect(input.consumeBuffered('attack', 1125)).toBe(false);

    // Expiration past 140ms
    input.simulateKeyDown('Space', 2000);
    input.update(2141);
    expect(input.hasBuffered('dash', 2141)).toBe(false);
    expect(input.consumeBuffered('dash', 2141)).toBe(false);
  });

  it('clears all held keys, mouse buttons, and buffers on blur / clearAllInputs', () => {
    const listeners = new Map<string, Set<EventListener>>();
    const mockWindow = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn);
      },
    };
    const originalWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = mockWindow;

    try {
      const input = new InputManager();
      input.attach();
      input.simulateKeyDown('KeyW', 100);
      input.simulateKeyDown('KeyD', 100);
      input.simulatePointerDown(0, 100);

      const move = input.getMoveVector();
      expect(Math.hypot(move.x, move.y)).toBeCloseTo(1, 5);
      expect(input.isActionHeld('attack')).toBe(true);
      expect(input.hasBuffered('attack', 120)).toBe(true);

      // Fire window blur event
      for (const fn of listeners.get('blur') ?? []) {
        fn(new Event('blur'));
      }

      expect(input.getMoveVector()).toEqual({ x: 0, y: 0 });
      expect(input.isActionHeld('attack')).toBe(false);
      expect(input.isKeyDown('KeyW')).toBe(false);
      expect(input.hasBuffered('attack', 120)).toBe(false);

      input.detach();
      expect(input.isAttached()).toBe(false);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = originalWindow;
      }
    }
  });

  it('handles dialogue choice keys 1/2/3 and screenToWorld/worldToScreen round-trip', () => {
    const input = new InputManager();
    expect(input.getDialogueChoiceJustPressed()).toBe(-1);

    input.simulateKeyDown('Digit1', 10);
    expect(input.getDialogueChoiceJustPressed()).toBe(0);
    input.endFrame();
    expect(input.getDialogueChoiceJustPressed()).toBe(-1);

    input.simulateKeyDown('Digit2', 20);
    expect(input.getDialogueChoiceJustPressed()).toBe(1);
    input.endFrame();

    input.simulateKeyDown('Digit3', 30);
    expect(input.getDialogueChoiceJustPressed()).toBe(2);
    input.endFrame();

    const cam = { x: 420, y: 310, zoom: 1.25, viewportWidth: 1280, viewportHeight: 720, originCentered: true };
    const world = { x: 640, y: 510 };
    const screen = worldToScreen(world, cam);
    const back = screenToWorld(screen, cam);
    expect(back.x).toBeCloseTo(world.x, 5);
    expect(back.y).toBeCloseTo(world.y, 5);
  });

  it('filters touch joystick deadzone (< 0.12) and normalizes diagonal vectors (> 1)', () => {
    const input = new InputManager();

    // Below 0.12 deadzone -> zeroed
    input.setTouchMoveVector(0.08, -0.06); // mag = 0.10 <= 0.12
    expect(input.getMoveVector()).toEqual({ x: 0, y: 0 });
    expect(input.isTouchActive()).toBe(true);

    // Partial analog magnitude preserved
    input.setTouchMoveVector(0.5, 0);
    expect(input.getMoveVector()).toEqual({ x: 0.5, y: 0 });

    // Diagonal (1, 1) normalized to unit length
    input.setTouchMoveVector(1, 1);
    const diag = input.getMoveVector();
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 5);
    expect(diag.x).toBeCloseTo(Math.SQRT1_2, 5);
    expect(diag.y).toBeCloseTo(Math.SQRT1_2, 5);

    // Non-finite inputs safely zero out
    input.setTouchMoveVector(Number.NaN, Number.POSITIVE_INFINITY);
    expect(input.getMoveVector()).toEqual({ x: 0, y: 0 });
  });

  it('supports simultaneous multi-touch actions with 140ms buffering, hold/release, and zero-stick clearing', () => {
    const input = new InputManager({ bufferWindowMs: 140 });

    // Simultaneous multi-touch press: attack + dash + stasis + overdrive
    input.triggerTouchAction('attack', true, 1000);
    input.triggerTouchAction('dash', true, 1010);
    input.triggerTouchAction('stasis', true, 1020);
    input.triggerTouchAction('overdrive', true, 1025);

    expect(input.isActionHeld('attack')).toBe(true);
    expect(input.isActionHeld('dash')).toBe(true);
    expect(input.isActionHeld('stasis')).toBe(true);
    expect(input.isActionHeld('overdrive')).toBe(true);
    expect(input.wasJustPressed('overdrive')).toBe(true);

    // 140ms input buffer consumes once within window
    expect(input.hasBuffered('attack', 1100)).toBe(true);
    expect(input.consumeBuffered('attack', 1100)).toBe(true);
    expect(input.consumeBuffered('attack', 1105)).toBe(false);

    // Stasis expires past 140ms window
    expect(input.hasBuffered('stasis', 1161)).toBe(false);
    expect(input.consumeBuffered('stasis', 1161)).toBe(false);

    // Attack hold duration tracks continuously until release
    expect(input.getAttackHoldDurationMs(1250)).toBe(250);

    // Releasing one action keeps others held (independent multi-touch)
    input.triggerTouchAction('dash', false, 1260);
    expect(input.isActionHeld('dash')).toBe(false);
    expect(input.isActionHeld('attack')).toBe(true);
    expect(input.isActionHeld('stasis')).toBe(true);

    // clearTouchInputs zeroes touch move + held actions cleanly
    input.setTouchMoveVector(0.8, 0.2);
    input.clearTouchInputs();
    expect(input.getMoveVector()).toEqual({ x: 0, y: 0 });
    expect(input.isActionHeld('attack')).toBe(false);
    expect(input.isActionHeld('stasis')).toBe(false);
    expect(input.isActionHeld('overdrive')).toBe(false);
    expect(input.getAttackHoldDurationMs(1300)).toBe(0);

    // clearAllInputs also clears touch state + buffers with zero stick
    input.setTouchMoveVector(-0.7, 0.4);
    input.triggerTouchAction('rewind', true, 1400);
    input.clearAllInputs();
    expect(input.getMoveVector()).toEqual({ x: 0, y: 0 });
    expect(input.isActionHeld('rewind')).toBe(false);
    expect(input.hasBuffered('rewind', 1420)).toBe(false);
  });

  it('tracks isTouchActive transitions and resolves touch aim priority without snapping to (0, 0)', () => {
    const input = new InputManager();
    const cam = { x: 500, y: 500, zoom: 1, viewportWidth: 1280, viewportHeight: 720, originCentered: true };
    const playerPos = { x: 500, y: 500 };

    // Mouse moves to top-left (0, 0) -> desktop mode
    input.simulatePointerMove(0, 0);
    expect(input.isTouchActive()).toBe(false);

    // Touch move down-right (+1, +1 -> +45 deg) flips isTouchActive true and drives aim
    input.setTouchMoveVector(1, 1);
    expect(input.isTouchActive()).toBe(true);
    expect(input.getAimAngle(playerPos, cam)).toBeCloseTo(Math.PI / 4, 4);

    // Explicit touch aim overrides move direction (straight up = -PI/2)
    input.setTouchAimVector(0, -1);
    expect(input.getAimAngle(playerPos, cam)).toBeCloseTo(-Math.PI / 2, 4);

    // Clearing touch aim falls back to active touch move vector (+45 deg)
    input.clearTouchAim();
    expect(input.getAimAngle(playerPos, cam)).toBeCloseTo(Math.PI / 4, 4);

    // Releasing joystick preserves last non-zero touch facing (+45 deg) — NEVER snaps to mouse (0, 0)!
    input.setTouchMoveVector(0, 0);
    expect(input.getAimAngle(playerPos, cam)).toBeCloseTo(Math.PI / 4, 4);

    // Explicit desktop keyboard or mouse input flips isTouchActive back to false
    input.simulateKeyDown('KeyW', 2000);
    expect(input.isTouchActive()).toBe(false);
    input.triggerTouchAction('parry', true, 2050);
    expect(input.isTouchActive()).toBe(true);
    input.simulatePointerMove(900, 360);
    expect(input.isTouchActive()).toBe(false);
    expect(input.getAimAngle(playerPos, cam)).toBeCloseTo(0, 4);
  });

  it('supports setModalBlocking to suppress combat buffers while allowing KeyP pause', () => {
    const input = new InputManager({ bufferWindowMs: 140 });

    // KeyP triggers pause justPressed and held state
    input.simulateKeyDown('KeyP', 100);
    expect(input.wasJustPressed('pause')).toBe(true);
    expect(input.isActionHeld('pause')).toBe(true);
    input.simulateKeyUp('KeyP');
    input.endFrame();
    expect(input.isActionHeld('pause')).toBe(false);

    // Pre-buffer an attack, then enable modal blocking -> existing buffer clears & new combat buffers suppressed
    input.simulateKeyDown('KeyJ', 200);
    expect(input.hasBuffered('attack', 220)).toBe(true);

    input.setModalBlocking(true);
    expect(input.isModalBlocking()).toBe(true);
    expect(input.hasBuffered('attack', 220)).toBe(false);

    input.simulateKeyUp('KeyJ');
    input.simulateKeyDown('Space', 250);
    input.simulatePointerDown(0, 260);
    expect(input.hasBuffered('dash', 260)).toBe(false);
    expect(input.hasBuffered('attack', 260)).toBe(false);

    // Pause shortcut (KeyP / Escape) still works while modal blocking is active
    input.simulateKeyDown('KeyP', 270);
    expect(input.wasJustPressed('pause')).toBe(true);
    input.simulateKeyUp('KeyP');
    input.simulateKeyUp('Space');
    input.simulatePointerUp(0);
    input.endFrame();

    // Disabling modal blocking restores combat buffering
    input.setModalBlocking(false);
    expect(input.isModalBlocking()).toBe(false);
    input.simulateKeyDown('Space', 300);
    expect(input.hasBuffered('dash', 320)).toBe(true);
  });
});

describe('ChronoSystem', () => {
  it('maintains a 3.0s @ 30Hz circular snapshot buffer capped at 90 samples in chronological order', () => {
    const chrono = new ChronoSystem();
    const player = makePlayer();

    for (let i = 0; i < 130; i++) {
      player.pos.x = 100 + i * 2;
      chrono.recordSnapshot(player, i / 30);
    }

    expect(chrono.getSampleCount()).toBe(ECHO_BUFFER_CAPACITY);
    const history = chrono.getHistorySnapshots();
    expect(history).toHaveLength(90);
    expect(history[0].pos.x).toBe(100 + 40 * 2);
    expect(history[history.length - 1].pos.x).toBe(100 + 129 * 2);
    for (let i = 1; i < history.length; i++) {
      expect(history[i].timestamp).toBeGreaterThan(history[i - 1].timestamp);
    }
  });

  it('executes Echo Rewind HP restoration, invuln, EchoClone replay slash damage, and echo_detonator blast', () => {
    const chrono = new ChronoSystem();
    const player = makePlayer({
      pos: { x: 100, y: 300 },
      hp: 120,
      maxHp: 120,
      chrono: 100,
      equippedRelics: ['echo_detonator'],
    });
    const enemy = makeEnemy('e1', 215, 300, 140);

    // Simulate 1.2s of moving right while swinging near x=180
    for (let step = 0; step < 36; step++) {
      player.pos.x = 100 + step * 3;
      player.attackTimer = step >= 20 && step <= 26 ? 0.15 : 0;
      if (step === 30) {
        player.hp = 60; // Took 60 damage
      }
      chrono.update(1 / 30, { player, enemies: [enemy], boss: null, projectiles: [] });
    }

    // Trigger Echo Rewind on 'preserver' path (60% HP restore) vs check exact restore
    const rewind = chrono.triggerEchoRewind(player, { chronoPath: 'preserver' });
    expect(rewind.triggered).toBe(true);
    expect(rewind.healedHp).toBe(36); // 60% of 60 HP lost
    expect(player.hp).toBe(96);
    expect(player.invulnTimer).toBeCloseTo(ECHO_INVULN_SEC, 5);
    expect(player.echoesTriggered).toBe(1);
    expect(rewind.clone).not.toBeNull();
    expect(rewind.clone!.detonateOnExpiry).toBe(true);

    // Advance clone through playback + linger until expiry & detonation
    let sawEchoHit = false;
    let sawDetonation = false;
    const hpBeforeReplay = enemy.hp;

    for (let f = 0; f < 160; f++) {
      const evs = chrono.update(1 / 30, { player, enemies: [enemy], boss: null, projectiles: [] });
      for (const ev of evs) {
        if (ev.type === 'echo_hit') sawEchoHit = true;
        if (ev.type === 'echo_detonation') {
          sawDetonation = true;
          expect(ev.damage).toBe(65);
          expect(ev.radius).toBe(155);
          expect(ev.hitTargetIds).toContain('e1');
        }
      }
    }

    expect(sawEchoHit).toBe(true);
    expect(sawDetonation).toBe(true);
    expect(enemy.hp).toBeLessThan(hpBeforeReplay - 65);
    expect(chrono.getEchoClones()).toHaveLength(0);
  });

  it('freezes enemies & enemy projectiles in Chrono Stasis, accumulates kinetic damage, shatters with AoE, and heals via stasis_siphon', () => {
    const chrono = new ChronoSystem();
    const player = makePlayer({
      hp: 70,
      maxHp: 120,
      chrono: 80,
      maxChrono: 100,
      equippedRelics: ['stasis_siphon'],
    });
    const enemyMain = makeEnemy('e_main', 400, 300, 100);
    const enemyNear = makeEnemy('e_near', 470, 300, 100);
    const boss = makeBoss(430, 300, 500);
    const enemyProj = makeProjectile('p_enemy', 'enemy', 410, 310);
    const playerProj = makeProjectile('p_player', 'player', 410, 310);

    const bubble = chrono.castStasisField(player, { x: 410, y: 300 }, { chronoPath: 'preserver' });
    expect(bubble).not.toBeNull();

    const captureEvents = chrono.update(0.05, {
      player,
      enemies: [enemyMain, enemyNear],
      boss,
      projectiles: [enemyProj, playerProj],
    });

    expect(captureEvents.some((e) => e.type === 'stasis_capture' && e.targetId === 'e_main')).toBe(true);
    expect(enemyMain.state).toBe('frozen');
    expect(enemyMain.stasisFactor).toBeLessThan(0.1);
    expect(boss.stasisFactor).toBeCloseTo(0.2, 5);
    expect(boss.stasisFactor).toBeLessThan(0.25);
    expect(enemyProj.stasisFactor).toBeLessThan(0.1);
    expect(playerProj.stasisFactor).toBe(1);
    expect(chrono.isTargetFrozen('e_main')).toBe(true);

    // Accumulate kinetic damage on e_main
    const stored = chrono.recordStasisDamage('e_main', 80, enemyMain.pos, enemyMain.radius);
    expect(stored.stored).toBe(true);
    expect(stored.totalStored).toBeGreaterThan(80); // Amplified by stasis damageMultiplier

    const hpBeforeShatter = player.hp;
    const chronoBeforeShatter = player.chrono;

    // Shatter the bubble
    const shatterEvents = chrono.shatterStasisField(
      bubble!.id,
      [enemyMain, enemyNear],
      boss,
      player,
      player.equippedRelics,
    );

    const shatterEvt = shatterEvents.find((e) => e.type === 'stasis_shatter');
    expect(shatterEvt).toBeDefined();
    expect(enemyMain.hp).toBe(0);
    expect(enemyMain.state).toBe('dead');
    // Splash hit nearby enemy
    expect(enemyNear.hp).toBeLessThan(100);

    // stasis_siphon healed player HP & restored Chrono
    const siphonEvt = shatterEvents.find((e) => e.type === 'stasis_siphon_heal');
    expect(siphonEvt).toBeDefined();
    expect(player.hp).toBeGreaterThan(hpBeforeShatter);
    expect(player.chrono).toBeGreaterThan(chronoBeforeShatter);
  });
});

describe('PuzzleSystem', () => {
  it('activates pressure plates via Player AND EchoClone to open linked gates', () => {
    const props = createPuzzlePropsFromChapter([
      {
        id: 'plate_a',
        kind: 'pressure_plate',
        x: 200,
        y: 200,
        w: 60,
        h: 60,
        linkedIds: ['gate_1'],
      },
      {
        id: 'plate_b',
        kind: 'pressure_plate',
        x: 400,
        y: 200,
        w: 60,
        h: 60,
        linkedIds: ['gate_1'],
      },
      {
        id: 'gate_1',
        kind: 'gate',
        x: 600,
        y: 160,
        w: 36,
        h: 160,
        linkedIds: ['plate_a', 'plate_b'],
        requireAllLinks: true,
      },
    ]);

    const puzzle = new PuzzleSystem(props);
    expect(puzzle.getSolidGateRects()).toHaveLength(1);

    const player = makePlayer({ pos: { x: 230, y: 230 } });
    // Only player on plate_a -> gate stays closed
    let evs = puzzle.update(0.05, { player, echoClones: [], stasisFields: [] });
    expect(evs.some((e) => e.type === 'plate_pressed' && e.propId === 'plate_a' && e.activatedBy === 'player')).toBe(
      true,
    );
    expect(puzzle.getPropById('gate_1')!.active).toBe(false);

    // Add EchoClone standing on plate_b -> both active -> gate opens!
    const clone = {
      id: 'echo_1',
      pos: { x: 430, y: 230 },
      facing: { x: 1, y: 0 },
      radius: 16,
      lifetime: 2,
      maxLifetime: 2,
      recording: [],
      playbackIndex: 0,
      active: true,
      attackPulseTimer: 0,
      holdsPlates: true,
    };

    evs = puzzle.update(0.05, { player, echoClones: [clone], stasisFields: [] });
    expect(evs.some((e) => e.type === 'plate_pressed' && e.propId === 'plate_b' && e.activatedBy === 'echo')).toBe(
      true,
    );
    expect(evs.some((e) => e.type === 'gate_opened' && e.propId === 'gate_1')).toBe(true);
    expect(puzzle.getPropById('gate_1')!.active).toBe(true);
    expect(puzzle.getSolidGateRects()).toHaveLength(0);
  });

  it('freezes chrono_gear in Stasis to unlock a gate and freezes pendulums safely', () => {
    const props = createPuzzlePropsFromChapter([
      {
        id: 'gear_1',
        kind: 'chrono_gear',
        x: 300,
        y: 300,
        w: 56,
        h: 56,
        stasisLockSec: 6,
        linkedIds: ['sluice_gate'],
      },
      {
        id: 'sluice_gate',
        kind: 'gate',
        x: 500,
        y: 250,
        w: 36,
        h: 160,
        linkedIds: ['gear_1'],
        requireAllLinks: true,
      },
      {
        id: 'pend_1',
        kind: 'hazard_pendulum',
        x: 700,
        y: 200,
        w: 40,
        h: 40,
        swingRadius: 120,
        periodMs: 2000,
        damage: 20,
      },
    ]);

    const puzzle = new PuzzleSystem(props);
    const player = makePlayer({ pos: { x: 100, y: 100 } });

    // Unfrozen: gear spins & pendulum swings
    puzzle.update(0.1, { player, echoClones: [], stasisFields: [] });
    expect(puzzle.getPropById('gear_1')!.rotation).toBeGreaterThan(0);
    const pendAngleBefore = puzzle.getPropById('pend_1')!.swingAngle;
    expect(pendAngleBefore).not.toBe(0);

    // Place Stasis bubble over gear_1 & pend_1
    const stasisGear = {
      id: 's1',
      pos: { x: 328, y: 328 },
      radius: 100,
      lifetime: 3,
      maxLifetime: 3,
      slowFactor: 0.05,
      owner: 'player' as const,
      trappedProjectiles: 0,
    };
    const pendHead = getPendulumHeadPos(puzzle.getPropById('pend_1')!);
    const stasisPend = {
      id: 's2',
      pos: pendHead,
      radius: 80,
      lifetime: 3,
      maxLifetime: 3,
      slowFactor: 0.05,
      owner: 'player' as const,
      trappedProjectiles: 0,
    };

    // Place player right at frozen pendulum head to verify it does not deal damage while frozen
    player.pos = { x: pendHead.x, y: pendHead.y };
    const evs = puzzle.update(0.1, {
      player,
      echoClones: [],
      stasisFields: [stasisGear, stasisPend],
    });

    expect(evs.some((e) => e.type === 'gear_locked' && e.propId === 'gear_1')).toBe(true);
    expect(evs.some((e) => e.type === 'gate_opened' && e.propId === 'sluice_gate')).toBe(true);
    expect(puzzle.getPropById('pend_1')!.locked).toBe(true);
    expect(puzzle.getPropById('pend_1')!.swingAngle).toBe(pendAngleBefore);
    expect(evs.some((e) => e.type === 'hazard_hit')).toBe(false);
  });

  it('shows interact prompts and triggers shrine (once) and anvil (repeatable)', () => {
    const props = createPuzzlePropsFromChapter([
      {
        id: 'shrine_1',
        kind: 'shrine',
        x: 200,
        y: 200,
        w: 56,
        h: 56,
        label: 'Shrine of the First Forge',
        sceneId: 'ch1_shrine',
        unlockNodeId: 'node_first_foundry',
      },
      {
        id: 'anvil_1',
        kind: 'anvil',
        x: 500,
        y: 200,
        w: 54,
        h: 44,
        label: 'Crucible Forge Anvil',
      },
    ]);

    const puzzle = new PuzzleSystem(props);
    const player = makePlayer({ pos: { x: 228, y: 240 } });

    const evs = puzzle.update(0.05, { player, echoClones: [], stasisFields: [] });
    expect(evs.some((e) => e.type === 'interact_prompt' && e.prompt.propId === 'shrine_1')).toBe(true);
    expect(puzzle.getActiveInteractPrompt()?.kind).toBe('shrine');

    const shrineAct = puzzle.tryInteract(player);
    expect(shrineAct).not.toBeNull();
    expect(shrineAct!.type).toBe('shrine_activated');
    if (shrineAct!.type === 'shrine_activated') {
      expect(shrineAct!.sceneId).toBe('ch1_shrine');
      expect(shrineAct!.unlockNodeId).toBe('node_first_foundry');
    }
    // Second shrine interact returns null (already communed)
    expect(puzzle.tryInteract(player)).toBeNull();

    // Move near anvil -> repeatable interaction
    player.pos = { x: 525, y: 220 };
    puzzle.update(0.05, { player, echoClones: [], stasisFields: [] });
    expect(puzzle.getActiveInteractPrompt()?.kind).toBe('anvil');
    const anvil1 = puzzle.tryInteract(player);
    const anvil2 = puzzle.tryInteract(player);
    expect(anvil1?.type).toBe('anvil_opened');
    expect(anvil2?.type).toBe('anvil_opened');
  });
});

describe('ProgressionSystem', () => {
  const progression = new ProgressionSystem();

  it('aggregates upgrades, relics, and Chrono Paths into effective stats and applies them to PlayerState', () => {
    const baseUpgrades: UpgradeLevels = { blade: 0, astrolabe: 0, plating: 0, echoCore: 0, stasisLens: 0 };
    const maxUpgrades: UpgradeLevels = { blade: 5, astrolabe: 5, plating: 5, echoCore: 5, stasisLens: 5 };

    const preserverBase = progression.computeStats(baseUpgrades, [], 'preserver');
    const breakerBase = progression.computeStats(baseUpgrades, [], 'breaker');
    const weaverBase = progression.computeStats(baseUpgrades, [], 'weaver');

    expect(preserverBase.maxHp).toBe(135); // 120 + 15 preserver boon
    expect(breakerBase.bladeDamage).toBeGreaterThan(preserverBase.bladeDamage);
    expect(weaverBase.chronoRegenPerSec).toBeGreaterThan(preserverBase.chronoRegenPerSec);
    expect(weaverBase.echoRewindHealRatio).toBeCloseTo(0.75, 5);

    const kitted = progression.computeStats(
      maxUpgrades,
      ['cinder_edge', 'solar_lens', 'pendulum_metronome', 'zero_hour_crown'],
      'breaker',
      { tempoStacks: 5, currentHpRatio: 0.2 },
    );

    expect(kitted.maxHp).toBeGreaterThan(250);
    expect(kitted.bladeDamage).toBeGreaterThan(75);
    expect(kitted.burnDps).toBe(8);
    expect(kitted.stasisRadius).toBeGreaterThan(125);
    expect(kitted.attackSpeedMult).toBeGreaterThan(1.3);
    expect(kitted.activeSynergyCount).toBeGreaterThanOrEqual(1);

    // Syncing stats onto live PlayerState expands max pools cleanly
    const player = makePlayer({ hp: 100, maxHp: 120, chrono: 50, maxChrono: 100 });
    applyEffectiveStatsToPlayer(player, kitted, false);
    expect(player.maxHp).toBe(kitted.maxHp);
    expect(player.hp).toBeGreaterThan(100);
    expect(player.maxChrono).toBe(kitted.maxChrono);

    // Upgrade cost & affordability checks
    const tier1Cost = progression.getUpgradeCost('blade', 0);
    expect(tier1Cost).not.toBeNull();
    expect(tier1Cost!.cores).toBe(0);
    expect(progression.canAffordUpgrade('blade', 0, tier1Cost!.shards, 0)).toBe(true);
    expect(progression.canAffordUpgrade('blade', 0, tier1Cost!.shards - 1, 0)).toBe(false);
    expect(progression.getUpgradeCost('blade', 5)).toBeNull();
  });

  it('evaluates S/A/B/C grades accurately and orders scores monotonically', () => {
    const s = progression.evaluateGrade({
      clearTimeMs: 70_000,
      parTimeMs: 95_000,
      damageTaken: 0,
      perfectParries: 4,
      maxCombo: 18,
    });
    const a = progression.evaluateGrade({
      clearTimeMs: 105_000,
      parTimeMs: 95_000,
      damageTaken: 35,
      perfectParries: 3,
      maxCombo: 10,
    });
    const b = progression.evaluateGrade({
      clearTimeMs: 120_000,
      parTimeMs: 95_000,
      damageTaken: 50,
      perfectParries: 2,
      maxCombo: 8,
    });
    const c = progression.evaluateGrade({
      clearTimeMs: 250_000,
      parTimeMs: 95_000,
      damageTaken: 140,
      perfectParries: 0,
      maxCombo: 2,
    });

    expect(s.grade).toBe('S');
    expect(s.flawlessBonus).toBe(true);
    expect(a.grade).toBe('A');
    expect(b.grade).toBe('B');
    expect(c.grade).toBe('C');

    expect(compareGrades('S', 'A')).toBeGreaterThan(0);
    expect(compareGrades('B', 'C')).toBeGreaterThan(0);

    const scoreS = progression.calculateScore({
      clearTimeMs: 70_000,
      parTimeMs: 95_000,
      damageTaken: 0,
      perfectParries: 4,
      maxCombo: 18,
    });
    const scoreC = progression.calculateScore({
      clearTimeMs: 250_000,
      parTimeMs: 95_000,
      damageTaken: 140,
      perfectParries: 0,
      maxCombo: 2,
    });
    expect(scoreS).toBeGreaterThan(scoreC);
  });

  it('evaluates all 16 achievements cleanly and skips already-unlocked entries', () => {
    const fullStats: AchievementEvalStats = {
      enemiesDefeated: 50,
      parriesLanded: 12,
      stasisTargetsFrozen: 30,
      echoComboHits: 4,
      defeatedBosses: ['vulkan', 'maren', 'vex', 'eclipse_engine', 'solis'],
      sRanksEarned: 2,
      campaignCleared: true,
      campaignTimeMs: 420_000,
      relicsOwnedCount: 10,
      timelineNodesUnlockedCount: 18,
      distinctEndingsCount: 3,
      bossRushClears: 1,
      flawlessBossKills: 1,
    };

    const res = progression.evaluateAchievements(fullStats, []);
    expect(res.newlyUnlockedIds).toHaveLength(16);
    expect(new Set(res.newlyUnlockedIds)).toEqual(new Set(ACHIEVEMENTS.map((a) => a.id)));
    const expectedTotalShards = ACHIEVEMENTS.reduce((sum, a) => sum + a.rewardShards, 0);
    expect(res.totalRewardShards).toBe(expectedTotalShards);

    // Re-evaluating with all unlocked yields zero new unlocks
    const second = progression.evaluateAchievements(fullStats, res.newlyUnlockedIds);
    expect(second.newlyUnlockedIds).toHaveLength(0);
    expect(second.totalRewardShards).toBe(0);

    // Individual check: speedrunner fails when > 480s
    const slowCampaign = progression.evaluateAchievements(
      { campaignCleared: true, campaignTimeMs: 500_000 },
      [],
    );
    expect(slowCampaign.newlyUnlockedIds).not.toContain('speedrunner_8m');

    // Progress helper works for partial progress
    const progress = progression.getAchievementProgress('untouchable_parry', { parriesLanded: 4 });
    expect(progress).toEqual({
      id: 'untouchable_parry',
      current: 4,
      target: 10,
      ratio: 0.4,
      unlocked: false,
    });
  });
});
