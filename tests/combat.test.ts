import { beforeEach, describe, expect, it } from 'vitest';
import {
  PlayerCombatSystem,
  applyPlayerDamage,
  computeRelicStats,
  createBoss,
  createEnemy,
  createPlayerState,
  createProjectile,
  createRelicRuntimeState,
  detonateStasisTarget,
  onEchoExpired,
  onPlayerAttackHit,
  onPlayerComboFinisher,
  onPlayerIncomingDamage,
  onPlayerPerfectParry,
  onStasisShatterOrKill,
  resetBossRuntime,
  resetEnemyAIState,
  syncPlayerRelicCaps,
  updateBossAI,
  updateEnemiesAI,
  updateProjectiles,
  updateRelicRuntime,
  getComboRank,
  getComboRankInfo,
  getEffectiveParryWindow,
  getRelicAttackSpeedMult,
  type ChronoDodgeInfo,
  type HeavyCleaveInfo,
  type PlayerCombatInput,
} from '../src/combat';
import { RELICS } from '../src/data/relics';
import type { BossId, EnemyKind, Projectile, Rect, StasisField } from '../src/types';
import { VFXManager } from '../src/vfx';

const IDLE_INPUT: PlayerCombatInput = {
  moveDir: { x: 0, y: 0 },
  aimDir: { x: 1, y: 0 },
  attackPressed: false,
  dashPressed: false,
  parryPressed: false,
  stasisPressed: false,
  rewindPressed: false,
  overdrivePressed: false,
};

const WORLD_BOUNDS: Rect = { x: 36, y: 36, w: 1528, h: 928 };

const ALL_10_ENEMIES: readonly EnemyKind[] = [
  'cinder_automaton',
  'gear_hound',
  'aqueduct_lancer',
  'chronomancer_acolyte',
  'pendulum_drone',
  'shielded_sentinel',
  'ember_mortar',
  'rift_stalker',
  'eclipse_turret',
  'gilded_templar',
];

const ALL_5_BOSSES: readonly BossId[] = [
  'vulkan',
  'maren',
  'vex',
  'eclipse_engine',
  'solis',
];

beforeEach(() => {
  resetEnemyAIState();
  resetBossRuntime();
});

describe('RelicHooks — All 14 Chrono Relics', () => {
  it('computes distinct non-default modifiers across all 14 relics', () => {
    expect(RELICS).toHaveLength(14);
    const baseline = computeRelicStats([]);

    for (const relic of RELICS) {
      const single = computeRelicStats([relic.id]);
      expect(single, `Relic ${relic.id} should modify at least one stat`).not.toEqual(baseline);
    }
  });

  it('triggers offensive & utility relics: cinder_edge, parry_lightning, echo_detonator, stasis_siphon, twin_escapement, solar_lens, clockwork_overdrive, pendulum_metronome, mainspring_coil, loom_thread', () => {
    // 1. cinder_edge: +25% blade damage + burn DoT tick
    const pCinder = createPlayerState({ x: 200, y: 200 }, {}, ['cinder_edge']);
    const rtCinder = createRelicRuntimeState();
    const dummy = createEnemy('cinder_automaton', 260, 200);
    const hitRes = onPlayerAttackHit({
      player: pCinder,
      runtime: rtCinder,
      baseDamage: 20,
      comboStep: 1,
      targetId: dummy.id,
      targetIsBoss: false,
      targetEnemy: dummy,
      forceCrit: false,
    });
    expect(hitRes.damage).toBeGreaterThanOrEqual(25);
    expect(hitRes.appliedBurn).toBe(true);
    expect(dummy.burnTimer).toBeGreaterThan(0);

    const hpBeforeBurn = dummy.hp;
    for (let i = 0; i < 12; i++) {
      updateRelicRuntime(0.1, pCinder, rtCinder, [dummy], null);
    }
    expect(dummy.hp).toBeLessThan(hpBeforeBurn);

    // 2. parry_lightning: chains lightning to up to 3 foes + extends parry window
    const pPlain = createPlayerState({ x: 200, y: 200 });
    const pParry = createPlayerState({ x: 200, y: 200 }, {}, ['parry_lightning']);
    expect(getEffectiveParryWindow(pParry)).toBeGreaterThan(getEffectiveParryWindow(pPlain));

    const rtParry = createRelicRuntimeState();
    const foes = [
      createEnemy('gear_hound', 260, 200),
      createEnemy('gear_hound', 290, 220),
      createEnemy('gear_hound', 310, 180),
      createEnemy('gear_hound', 320, 240),
    ];
    const lightning = onPlayerPerfectParry(pParry, rtParry, foes, null);
    expect(lightning.triggered).toBe(true);
    expect(lightning.targetsHit).toBe(3);
    expect(lightning.totalDamage).toBeGreaterThanOrEqual(38 * 3);

    // 3. echo_detonator: AoE blast on expiry
    const pEcho = createPlayerState({ x: 200, y: 200 }, {}, ['echo_detonator', 'loom_thread']);
    const rtEcho = createRelicRuntimeState();
    const nearFoe = createEnemy('cinder_automaton', 280, 200);
    const det = onEchoExpired(pEcho, rtEcho, { x: 240, y: 200 }, [nearFoe], null);
    expect(det.triggered).toBe(true);
    expect(det.hitCount).toBe(1);
    expect(det.totalDamage).toBeGreaterThanOrEqual(65);
    expect(computeRelicStats(['loom_thread']).echoDamageRatio).toBeGreaterThan(0.5);
    expect(computeRelicStats(['loom_thread']).echoDurationBonusSec).toBeGreaterThan(0);

    // 4. stasis_siphon: heals HP & restores Chrono
    const pSiphon = createPlayerState({ x: 200, y: 200 }, {}, ['stasis_siphon', 'solar_lens']);
    pSiphon.hp = 60;
    pSiphon.chrono = 40;
    const healed = onStasisShatterOrKill(pSiphon);
    expect(healed.healedHp).toBeGreaterThan(0);
    expect(healed.restoredChrono).toBeGreaterThan(0);
    expect(pSiphon.hp).toBeGreaterThan(60);
    expect(pSiphon.chrono).toBeGreaterThan(40);
    const solarStats = computeRelicStats(['solar_lens']);
    expect(solarStats.stasisRadiusMult).toBeGreaterThan(1);
    expect(solarStats.stasisDurationBonusSec).toBeGreaterThan(0);

    // 5. twin_escapement & mainspring_coil stat caps
    const pCaps = createPlayerState({ x: 200, y: 200 }, {}, ['twin_escapement', 'mainspring_coil']);
    expect(pCaps.maxDashCharges).toBeGreaterThan(pPlain.maxDashCharges);
    expect(pCaps.maxChrono).toBeGreaterThan(pPlain.maxChrono);

    // 6. clockwork_overdrive: launches arc_wave on 3rd-hit finisher
    const pOverdrive = createPlayerState({ x: 200, y: 200 }, {}, ['clockwork_overdrive']);
    const projs: Projectile[] = [];
    const wave = onPlayerComboFinisher(pOverdrive, 0, 24, projs);
    expect(wave).not.toBeNull();
    expect(wave!.kind).toBe('arc_wave');
    expect(projs).toHaveLength(1);

    // 7. pendulum_metronome: stacks tempo & guarantees crit on 4th hit
    const pTempo = createPlayerState({ x: 200, y: 200 }, {}, ['pendulum_metronome']);
    const rtTempo = createRelicRuntimeState();
    const target = createEnemy('cinder_automaton', 260, 200);
    let fourthHitCrit = false;
    for (let h = 1; h <= 4; h++) {
      const r = onPlayerAttackHit({
        player: pTempo,
        runtime: rtTempo,
        baseDamage: 20,
        comboStep: 1,
        targetId: target.id,
        targetIsBoss: false,
        targetEnemy: target,
      });
      if (h === 4) fourthHitCrit = r.isMetronomeCrit;
    }
    expect(rtTempo.tempoStacks).toBe(4);
    expect(fourthHitCrit).toBe(true);
    expect(getRelicAttackSpeedMult(pTempo, rtTempo)).toBeGreaterThan(1);
  });

  it('triggers defensive relics: verdigris_aegis, hourglass_heart, and zero_hour_crown', () => {
    // verdigris_aegis absorbs damage then regenerates after cooldown
    const pAegis = createPlayerState({ x: 200, y: 200 }, {}, ['verdigris_aegis']);
    const rtAegis = createRelicRuntimeState();
    syncPlayerRelicCaps(pAegis, rtAegis);
    expect(rtAegis.aegisShield).toBeGreaterThan(0);

    const aegisIntake = onPlayerIncomingDamage(pAegis, rtAegis, 20);
    expect(aegisIntake.aegisAbsorbed).toBe(20);
    expect(aegisIntake.immediateDamage).toBe(0);

    // hourglass_heart defers damage into sand-bleed pool and drains smoothly
    const pHourglass = createPlayerState({ x: 200, y: 200 }, {}, ['hourglass_heart']);
    expect(pHourglass.maxHp).toBeGreaterThan(120);
    const rtHourglass = createRelicRuntimeState();
    const hgIntake = onPlayerIncomingDamage(pHourglass, rtHourglass, 40);
    expect(hgIntake.bleedDeferred).toBeGreaterThan(0);
    expect(hgIntake.immediateDamage).toBeLessThan(40);
    expect(rtHourglass.sandBleedPool).toBeGreaterThan(0);

    const tick = updateRelicRuntime(0.5, pHourglass, rtHourglass, [], null);
    expect(tick.sandBleedDamage).toBeGreaterThan(0);

    // zero_hour_crown triggers time dilation when dropping below HP threshold
    const pCrown = createPlayerState({ x: 200, y: 200 }, {}, ['zero_hour_crown']);
    const rtCrown = createRelicRuntimeState();
    pCrown.hp = Math.round(pCrown.maxHp * 0.35);
    const crownIntake = onPlayerIncomingDamage(pCrown, rtCrown, 25);
    expect(crownIntake.zeroHourTriggered).toBe(true);

    const crownTick = updateRelicRuntime(0.1, pCrown, rtCrown, [], null);
    expect(crownTick.globalEnemyTimeScale).toBeLessThan(1);
  });
});

describe('PlayerCombatSystem — 3-Hit Combo, Dash-Cancel, Parry & Stasis Shatter', () => {
  it('scales 3-hit combo damage (Hit 3 > Hit 2 > Hit 1) and supports dash-cancel out of recovery', () => {
    const combat = new PlayerCombatSystem();
    const player = createPlayerState({ x: 300, y: 300 });
    const runtime = createRelicRuntimeState();
    const enemy = createEnemy('cinder_automaton', 355, 300, 4.0); // High HP dummy
    const hitDamages: number[] = [];

    const origRandom = Math.random;
    Math.random = () => 0.99; // Disable random base crits for deterministic combo scaling check
    try {
      for (let step = 1; step <= 3; step++) {
        // Wait for active + recovery to finish between swings while staying inside combo chain window
        if (step > 1) {
          let guard = 0;
          while ((player.attackTimer > 0 || player.attackCooldown > 0) && guard < 40) {
            combat.update(0.016, IDLE_INPUT, {
              player,
              enemies: [enemy],
              boss: null,
              projectiles: [],
              stasisFields: [],
              echoClones: [],
              obstacles: [],
              worldBounds: WORLD_BOUNDS,
              relicRuntime: runtime,
            });
            guard++;
          }
        }

        // Keep enemy squarely in front of Kaelen (counteracting lunge/knockback)
        enemy.pos.x = player.pos.x + 52;
        enemy.pos.y = player.pos.y;
        const hpBefore = enemy.hp;

        const res = combat.update(
          0.016,
          { ...IDLE_INPUT, attackPressed: true },
          {
            player,
            enemies: [enemy],
            boss: null,
            projectiles: [],
            stasisFields: [],
            echoClones: [],
            obstacles: [],
            worldBounds: WORLD_BOUNDS,
            relicRuntime: runtime,
          },
        );

        expect(res.attacked).toBe(true);
        expect(res.comboStepTriggered).toBe(step);
        expect(res.enemiesHit).toBe(1);
        hitDamages.push(hpBefore - enemy.hp);
      }
    } finally {
      Math.random = origRandom;
    }

    // Strict 1.0x < 1.15x < 1.65x 3-hit combo damage progression
    expect(hitDamages[0]).toBeGreaterThan(0);
    expect(hitDamages[1]).toBeGreaterThan(hitDamages[0]);
    expect(hitDamages[2]).toBeGreaterThan(hitDamages[1]);

    // Dash-cancel immediately out of Hit 3 recovery!
    const dashRes = combat.update(
      0.016,
      { ...IDLE_INPUT, moveDir: { x: 1, y: 0 }, dashPressed: true },
      {
        player,
        enemies: [enemy],
        boss: null,
        projectiles: [],
        stasisFields: [],
        echoClones: [],
        obstacles: [],
        worldBounds: WORLD_BOUNDS,
        relicRuntime: runtime,
      },
    );

    expect(dashRes.dashed).toBe(true);
    expect(dashRes.dashCancelled).toBe(true);
    expect(player.invulnTimer).toBeGreaterThan(0);
    expect(player.dashTimer).toBeGreaterThan(0);
  });

  it('executes Timed Parry melee stagger and Projectile Reflection (1.6x speed, 2.5x dmg, 3-way eclipse_prism split)', () => {
    // 1. Melee Parry stagger
    const player = createPlayerState({ x: 300, y: 300 }, {}, ['parry_lightning']);
    const runtime = createRelicRuntimeState();
    const attacker = createEnemy('cinder_automaton', 340, 300);
    player.parryWindowTimer = 0.24;
    player.chrono = 50;

    const dmgRes = applyPlayerDamage(player, 24, attacker.pos, runtime, {
      parryable: true,
      attackerEnemy: attacker,
      enemies: [attacker],
    });

    expect(dmgRes.parried).toBe(true);
    expect(dmgRes.damageTaken).toBe(0);
    expect(attacker.state).toBe('staggered');
    expect(attacker.staggerTimer).toBeGreaterThan(1.0);
    expect(player.perfectParries).toBe(1);
    expect(player.chrono).toBeGreaterThan(50);

    // 2. Projectile Reflection without eclipse_prism: 1.6x speed, 2.5x damage
    const pReflect = createPlayerState({ x: 300, y: 300 });
    pReflect.parryWindowTimer = 0.24;
    const rtReflect = createRelicRuntimeState();
    const hostileBolt = createProjectile({
      owner: 'enemy',
      kind: 'ember_bolt',
      pos: { x: 315, y: 300 },
      vel: { x: -300, y: 0 },
      damage: 20,
      radius: 8,
    });
    const projectiles = [hostileBolt];
    const reflectRes = updateProjectiles(0.016, {
      projectiles,
      player: pReflect,
      enemies: [],
      boss: null,
      obstacles: [],
      stasisFields: [],
      relicRuntime: rtReflect,
      worldBounds: WORLD_BOUNDS,
    });

    expect(reflectRes.projectilesParried).toBe(1);
    expect(reflectRes.playerDamageTaken).toBe(0);
    expect(projectiles).toHaveLength(1);
    const reflectedBolt = projectiles[0];
    expect(reflectedBolt.owner).toBe('player');
    expect(reflectedBolt.parried).toBe(true);
    expect(reflectedBolt.damage).toBe(50); // 20 * 2.5
    expect(Math.hypot(reflectedBolt.vel.x, reflectedBolt.vel.y)).toBeCloseTo(480, 0); // 300 * 1.6 (reflection speed floor is 260 px/s base)

    // 3. Projectile Reflection WITH eclipse_prism: splits into 3 homing reflected projectiles!
    const pPrism = createPlayerState({ x: 300, y: 300 }, {}, ['eclipse_prism']);
    pPrism.parryWindowTimer = 0.24;
    const rtPrism = createRelicRuntimeState();
    const prismBolt = createProjectile({
      owner: 'boss',
      kind: 'molten_orb',
      pos: { x: 314, y: 300 },
      vel: { x: -220, y: 0 },
      damage: 20,
      radius: 10,
    });
    const prismList = [prismBolt];
    const prismRes = updateProjectiles(0.016, {
      projectiles: prismList,
      player: pPrism,
      enemies: [createEnemy('gear_hound', 450, 300)],
      boss: null,
      obstacles: [],
      stasisFields: [],
      relicRuntime: rtPrism,
      worldBounds: WORLD_BOUNDS,
    });

    expect(prismRes.projectilesParried).toBe(1);
    expect(prismList).toHaveLength(3);
    expect(prismList.every((p) => p.owner === 'player' && p.parried && p.homing)).toBe(true);
  });

  it('stores kinetic damage on Stasis-frozen enemies and detonates at 1.35x with AoE splash and stasis_siphon heal', () => {
    const combat = new PlayerCombatSystem();
    const player = createPlayerState({ x: 300, y: 300 }, {}, ['stasis_siphon']);
    player.hp = 80;
    const runtime = createRelicRuntimeState();
    const primary = createEnemy('shielded_sentinel', 350, 300, 2.5);
    const bystander = createEnemy('cinder_automaton', 420, 300, 2.0);
    const stasisFields: StasisField[] = [];

    // Cast Stasis (Q)
    const castRes = combat.update(
      0.016,
      { ...IDLE_INPUT, stasisPressed: true },
      {
        player,
        enemies: [primary, bystander],
        boss: null,
        projectiles: [],
        stasisFields,
        echoClones: [],
        obstacles: [],
        worldBounds: WORLD_BOUNDS,
        relicRuntime: runtime,
      },
    );
    expect(castRes.stasisCast).toBe(true);
    expect(stasisFields).toHaveLength(1);

    // Position primary inside the newly spawned stasis bubble and slash it
    primary.pos = { x: stasisFields[0].pos.x, y: stasisFields[0].pos.y };
    bystander.pos = { x: primary.pos.x + 70, y: primary.pos.y };
    player.pos = { x: primary.pos.x - 45, y: primary.pos.y };
    primary.stasisFactor = 0.05;
    primary.state = 'frozen';

    // Attack from behind Sentinel's facing so shield doesn't block
    primary.facing = { x: 1, y: 0 };

    combat.update(
      0.016,
      { ...IDLE_INPUT, aimDir: { x: 1, y: 0 }, attackPressed: true },
      {
        player,
        enemies: [primary, bystander],
        boss: null,
        projectiles: [],
        stasisFields,
        echoClones: [],
        obstacles: [],
        worldBounds: WORLD_BOUNDS,
        relicRuntime: runtime,
      },
    );

    const stored = runtime.stasisStoredDamage.get(primary.id) ?? 0;
    expect(stored).toBeGreaterThan(0);

    const primaryHpBefore = primary.hp;
    const bystanderHpBefore = bystander.hp;
    const playerHpBefore = player.hp;

    const shatter = detonateStasisTarget(
      primary.id,
      primary.pos,
      player,
      [primary, bystander],
      null,
      runtime,
    );

    expect(shatter.detonatedDamage).toBe(Math.max(1, Math.round(stored * 1.35)));
    expect(primary.hp).toBe(Math.max(0, primaryHpBefore - shatter.detonatedDamage));
    expect(primary.shield).toBe(0); // Shatter breaks Sentinel shield
    expect(bystander.hp).toBeLessThan(bystanderHpBefore); // AoE splash
    expect(player.hp).toBeGreaterThan(playerHpBefore); // stasis_siphon heal
  });

  it('unleashes Heavy Charge Cleave on attack release after >= 0.45s charge, shattering Sentinel shields', () => {
    const combat = new PlayerCombatSystem();
    const player = createPlayerState({ x: 300, y: 300 });
    const runtime = createRelicRuntimeState();
    const sentinel = createEnemy('shielded_sentinel', 370, 300, 1.5);
    sentinel.facing = { x: -1, y: 0 }; // Facing player with front shield up
    expect(sentinel.shield).toBeGreaterThan(0);

    const cleaveEvents: HeavyCleaveInfo[] = [];

    // Charge attackHeld for 0.50s (>= 0.45s threshold)
    for (let i = 0; i < 10; i++) {
      combat.update(
        0.05,
        { ...IDLE_INPUT, attackHeld: true },
        {
          player,
          enemies: [sentinel],
          boss: null,
          projectiles: [],
          stasisFields: [],
          echoClones: [],
          obstacles: [],
          worldBounds: WORLD_BOUNDS,
          relicRuntime: runtime,
          onHeavyCleave: (info) => cleaveEvents.push(info),
        },
      );
    }
    expect(player.heavyChargeTimer).toBeGreaterThanOrEqual(0.45);

    // Release attackHeld -> unleashes Heavy Charge Crucible Cleave!
    const hpBefore = sentinel.hp;
    const releaseRes = combat.update(
      0.016,
      { ...IDLE_INPUT, attackHeld: false },
      {
        player,
        enemies: [sentinel],
        boss: null,
        projectiles: [],
        stasisFields: [],
        echoClones: [],
        obstacles: [],
        worldBounds: WORLD_BOUNDS,
        relicRuntime: runtime,
        onHeavyCleave: (info) => cleaveEvents.push(info),
      },
    );

    expect(releaseRes.attacked).toBe(true);
    expect(releaseRes.heavyCleaveTriggered).toBe(true);
    expect(releaseRes.comboStepTriggered).toBe(3);
    expect(releaseRes.enemiesHit).toBe(1);
    expect(sentinel.shield).toBe(0);
    expect(hpBefore - sentinel.hp).toBeGreaterThanOrEqual(45); // 22 * 2.2x = 48 base cleave
    expect(cleaveEvents).toHaveLength(1);
    expect(cleaveEvents[0].shieldsShattered).toBeGreaterThanOrEqual(1);
  });

  it('triggers Perfect Chrono Dodge (onChronoDodge) once per dash, restoring Chrono and refunding dash cooldown', () => {
    const player = createPlayerState({ x: 300, y: 300 });
    const runtime = createRelicRuntimeState();
    const attacker = createEnemy('cinder_automaton', 340, 300);

    // Active early dash window (dashTimer >= 0.02)
    player.dashTimer = 0.12;
    player.dashCooldown = 0.8;
    player.chrono = 40;

    const dodges: ChronoDodgeInfo[] = [];
    const res1 = applyPlayerDamage(player, 25, attacker.pos, runtime, {
      attackerEnemy: attacker,
      enemies: [attacker],
      onChronoDodge: (info) => dodges.push(info),
    });

    expect(res1.applied).toBe(false);
    expect(res1.damageTaken).toBe(0);
    expect(dodges).toHaveLength(1);
    expect(dodges[0].chronoRestored).toBe(15);
    expect(dodges[0].dashCooldownRefunded).toBeCloseTo(0.4, 4);
    expect(player.chrono).toBe(55);
    expect(player.dashCooldown).toBeCloseTo(0.4, 4);

    // Second overlap during the same dash does NOT double-trigger Chrono Dodge
    const res2 = applyPlayerDamage(player, 25, attacker.pos, runtime, {
      attackerEnemy: attacker,
      enemies: [attacker],
      onChronoDodge: (info) => dodges.push(info),
    });
    expect(res2.applied).toBe(false);
    expect(dodges).toHaveLength(1);
  });

  it('grants Parry Riposte window (riposteTimer) guaranteeing a 2.0x Crit counter-strike', () => {
    const combat = new PlayerCombatSystem();
    const player = createPlayerState({ x: 300, y: 300 });
    const runtime = createRelicRuntimeState();
    const dummy = createEnemy('cinder_automaton', 350, 300, 5.0);

    const origRandom = Math.random;
    Math.random = () => 0.99; // Disable random base crits so crit comes strictly from Riposte
    try {
      // Baseline normal Hit 1 damage
      const hpBeforeNormal = dummy.hp;
      const normalRes = combat.update(
        0.016,
        { ...IDLE_INPUT, attackPressed: true },
        {
          player,
          enemies: [dummy],
          boss: null,
          projectiles: [],
          stasisFields: [],
          echoClones: [],
          obstacles: [],
          worldBounds: WORLD_BOUNDS,
          relicRuntime: runtime,
        },
      );
      expect(normalRes.riposteTriggered).toBe(false);
      const normalDamage = hpBeforeNormal - dummy.hp;

      // Reset swing recovery and land a Perfect Melee Parry -> opens riposteTimer
      combat.reset();
      player.attackTimer = 0;
      player.attackCooldown = 0;
      player.parryWindowTimer = 0.24;

      const parryRes = applyPlayerDamage(player, 20, dummy.pos, runtime, {
        parryable: true,
        attackerEnemy: dummy,
        enemies: [dummy],
      });
      expect(parryRes.parried).toBe(true);
      expect(player.riposteTimer).toBeGreaterThan(0.5);

      // Keep enemy in range and unleash Parry Riposte!
      dummy.pos = { x: player.pos.x + 52, y: player.pos.y };
      const hpBeforeRiposte = dummy.hp;
      const riposteRes = combat.update(
        0.016,
        { ...IDLE_INPUT, attackPressed: true },
        {
          player,
          enemies: [dummy],
          boss: null,
          projectiles: [],
          stasisFields: [],
          echoClones: [],
          obstacles: [],
          worldBounds: WORLD_BOUNDS,
          relicRuntime: runtime,
        },
      );
      const riposteDamage = hpBeforeRiposte - dummy.hp;

      expect(riposteRes.attacked).toBe(true);
      expect(riposteRes.riposteTriggered).toBe(true);
      expect(player.riposteTimer).toBe(0);
      expect(riposteDamage).toBeGreaterThanOrEqual(Math.round(normalDamage * 1.9));
    } finally {
      Math.random = origRandom;
    }
  });

  it('computes Combo Rank progression across D / C / B / A / S / SSS with scaling bonuses', () => {
    expect(getComboRank(0)).toBe('D');
    expect(getComboRank(1)).toBe('D');
    expect(getComboRank(2)).toBe('C');
    expect(getComboRank(4)).toBe('C');
    expect(getComboRank(5)).toBe('B');
    expect(getComboRank(9)).toBe('B');
    expect(getComboRank(10)).toBe('A');
    expect(getComboRank(17)).toBe('A');
    expect(getComboRank(18)).toBe('S');
    expect(getComboRank(29)).toBe('S');
    expect(getComboRank(30)).toBe('SSS');
    expect(getComboRank(60)).toBe('SSS');

    const tiers = [0, 2, 5, 10, 18, 30].map((n) => getComboRankInfo(n));
    expect(tiers.map((t) => t.rank)).toEqual(['D', 'C', 'B', 'A', 'S', 'SSS']);
    for (let i = 1; i < tiers.length; i++) {
      expect(tiers[i].chronoRegenBonus).toBeGreaterThan(tiers[i - 1].chronoRegenBonus);
      expect(tiers[i].shardBonus).toBeGreaterThan(tiers[i - 1].shardBonus);
    }
  });
});

describe('EnemyAI — All 10 Enemy Archetypes', () => {
  it('spawns, chases/attacks, freezes in Stasis, and dies cleanly for all 10 archetypes', () => {
    for (const kind of ALL_10_ENEMIES) {
      resetEnemyAIState();
      const player = createPlayerState({ x: 300, y: 300 });
      const runtime = createRelicRuntimeState();
      const enemy = createEnemy(kind, 410, 300, 1.0, false);
      const projectiles: Projectile[] = [];

      expect(enemy.kind).toBe(kind);
      expect(enemy.hp).toBeGreaterThan(0);

      // Step AI for 3 seconds: enemy should transition out of idle and fire at least one attack or move
      const startX = enemy.pos.x;
      const startY = enemy.pos.y;
      let sawActivity = false;
      let attacksFired = 0;

      for (let i = 0; i < 60; i++) {
        player.invulnTimer = 0;
        const step = updateEnemiesAI(0.05, {
          enemies: [enemy],
          player,
          boss: null,
          projectiles,
          obstacles: [],
          worldBounds: WORLD_BOUNDS,
          relicRuntime: runtime,
        });
        attacksFired += step.attacksFired;
        if (enemy.state !== 'idle' || enemy.telegraphProgress > 0 || projectiles.length > 0) {
          sawActivity = true;
        }
      }

      const moved = Math.hypot(enemy.pos.x - startX, enemy.pos.y - startY) > 1;
      expect(
        sawActivity || moved || attacksFired > 0,
        `Enemy ${kind} showed no AI activity`,
      ).toBe(true);

      // Freeze in Stasis -> enemy stays frozen and fires 0 attacks
      enemy.stasisFactor = 0.05;
      enemy.state = 'frozen';
      const frozenPos = { ...enemy.pos };
      const frozenStep = updateEnemiesAI(0.05, {
        enemies: [enemy],
        player,
        boss: null,
        projectiles,
        obstacles: [],
        worldBounds: WORLD_BOUNDS,
        relicRuntime: runtime,
      });
      expect(frozenStep.attacksFired).toBe(0);
      expect(Math.hypot(enemy.pos.x - frozenPos.x, enemy.pos.y - frozenPos.y)).toBeLessThan(2);

      // Clean death handling
      enemy.hp = 0;
      enemy.state = 'dead';
      const deadStep = updateEnemiesAI(0.05, {
        enemies: [enemy],
        player,
        boss: null,
        projectiles,
        obstacles: [],
        worldBounds: WORLD_BOUNDS,
        relicRuntime: runtime,
      });
      expect(deadStep.attacksFired).toBe(0);
      expect(deadStep.playerDamageTaken).toBe(0);
    }
  });
});

describe('BossAI — All 5 Multi-Phase Bosses', () => {
  it('runs Phase 1 telegraphs, Phase 2 transition, Solis Phase 3 transition, and defeat for all 5 bosses', () => {
    const arena: Rect = { x: 1080, y: 60, w: 480, h: 880 };

    for (const bossId of ALL_5_BOSSES) {
      resetBossRuntime();
      const vfx = new VFXManager();
      const player = createPlayerState({ x: 1180, y: 500 });
      const runtime = createRelicRuntimeState();
      const boss = createBoss(bossId, { x: 1380, y: 500 });
      const enemies = [] as ReturnType<typeof createEnemy>[];
      const projectiles: Projectile[] = [];

      expect(boss.bossId).toBe(bossId);
      expect(boss.maxPhases).toBe(bossId === 'solis' ? 3 : 2);

      // Advance through intro + first attack cycles to observe telegraph / attack generation
      let sawTelegraphOrAttack = false;
      for (let i = 0; i < 80; i++) {
        player.hp = player.maxHp;
        player.alive = true;
        player.invulnTimer = 0;
        const step = updateBossAI(0.05, {
          boss,
          player,
          enemies,
          projectiles,
          obstacles: [],
          arenaBounds: arena,
          relicRuntime: runtime,
          vfx,
        });
        if (
          boss.telegraphKind !== 'none' ||
          projectiles.length > 0 ||
          step.activeBeams.length > 0 ||
          step.spawnedEnemies.length > 0
        ) {
          sawTelegraphOrAttack = true;
        }
      }
      expect(sawTelegraphOrAttack, `Boss ${bossId} should generate telegraphs/attacks in Phase 1`).toBe(
        true,
      );

      // Trigger Phase 2 transition (all bosses have Phase 2 threshold in [0.48..0.66])
      boss.hp = Math.floor(boss.maxHp * 0.45);
      const p2 = updateBossAI(0.05, {
        boss,
        player,
        enemies,
        projectiles,
        obstacles: [],
        arenaBounds: arena,
        relicRuntime: runtime,
        vfx,
      });
      expect(p2.phaseChanged, `Boss ${bossId} should transition to Phase 2`).toBe(true);
      expect(p2.newPhase).toBe(2);
      expect(boss.phase).toBe(2);
      expect(p2.calloutLine).toBeTruthy();

      // Let phase_shift finish cleanly
      for (let i = 0; i < 30; i++) {
        updateBossAI(0.05, {
          boss,
          player,
          enemies,
          projectiles,
          obstacles: [],
          arenaBounds: arena,
          relicRuntime: runtime,
          vfx,
        });
      }

      // Trigger Phase 3 for Chronarch Solis
      if (bossId === 'solis') {
        boss.hp = Math.round(boss.maxHp * 0.25);
        const p3 = updateBossAI(0.05, {
          boss,
          player,
          enemies,
          projectiles,
          obstacles: [],
          arenaBounds: arena,
          relicRuntime: runtime,
          vfx,
        });
        expect(p3.phaseChanged).toBe(true);
        expect(p3.newPhase).toBe(3);
        expect(boss.phase).toBe(3);
        expect(p3.calloutLine).toBeTruthy();
      }

      // Trigger clean defeat
      boss.hp = 0;
      const defeat = updateBossAI(0.05, {
        boss,
        player,
        enemies,
        projectiles,
        obstacles: [],
        arenaBounds: arena,
        relicRuntime: runtime,
        vfx,
      });
      expect(defeat.defeated).toBe(true);
      expect(boss.state).toBe('defeated');
    }
  });
});
