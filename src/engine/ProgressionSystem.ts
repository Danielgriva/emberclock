import type {
  BossId,
  ChronoPath,
  Grade,
  PlayerState,
  RelicDef,
  SaveSlotData,
  UpgradeLevels,
} from '../types';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_BY_ID,
  type AchievementData,
} from '../data/achievements';
import { RELIC_BY_ID, type RelicData } from '../data/relics';
import {
  UPGRADE_BY_ID,
  getNextUpgradeTier,
  getUpgradeCumulativeBonus,
  type UpgradeTrackId,
} from '../data/upgrades';
import { clamp } from './Physics';

export interface EffectivePlayerStats {
  maxHp: number;
  maxChrono: number;
  chronoRegenPerSec: number;
  bladeDamage: number;
  attackDamageMult: number;
  chronoPath: ChronoPath;
  finisherDamageMult: number;
  moveSpeed: number;
  attackSpeedMult: number;
  critChance: number;
  critDamageMult: number;
  maxDashCharges: number;
  dashCooldownSec: number;
  parryWindowSec: number;
  stasisRadius: number;
  stasisDurationSec: number;
  stasisDamageMult: number;
  echoCooldownMult: number;
  echoDamageRatio: number;
  echoDurationBonusSec: number;
  echoRewindHealRatio: number;
  healPotencyMult: number;
  shardGainMult: number;
  reflectDamageMult: number;
  reflectSplitCount: number;
  // Relic triggered effects
  burnDps: number;
  burnDurationSec: number;
  parryLightningDamage: number;
  parryLightningTargets: number;
  echoDetonationDamage: number;
  echoDetonationRadius: number;
  stasisShatterHealHp: number;
  stasisShatterChrono: number;
  bleedConversionRatio: number;
  comboShockwaveDamageMult: number;
  comboShockwaveRange: number;
  aegisShieldAmount: number;
  aegisCooldownSec: number;
  zeroHourTriggerHpRatio: number;
  zeroHourSlowFactor: number;
  zeroHourDurationSec: number;
  zeroHourCooldownSec: number;
  lowHpDamageMult: number;
  maxTempoStacks: number;
  attackSpeedPerTempoStack: number;
  critPerTempoStack: number;
  activeSynergyCount: number;
}

export interface ComputeStatsOptions {
  currentHpRatio?: number;
  tempoStacks?: number;
  customRelics?: readonly RelicDef[];
}

export interface ChronoPathBoon {
  path: ChronoPath;
  title: string;
  summary: string;
  maxHpBonus: number;
  bladeDamageMult: number;
  critChanceBonus: number;
  attackSpeedBonus: number;
  chronoRegenMult: number;
  dashCooldownMult: number;
  parryWindowBonusSec: number;
  stasisDurationBonusSec: number;
  stasisDamageMultBonus: number;
  echoDamageRatioBonus: number;
  echoRewindHealBonus: number;
}

export const BASE_PLAYER_STATS = {
  maxHp: 120,
  maxChrono: 100,
  chronoRegenPerSec: 10,
  bladeDamage: 22,
  finisherDamageMult: 1.45,
  moveSpeed: 245,
  attackSpeedMult: 1.0,
  critChance: 0.08,
  critDamageMult: 1.65,
  maxDashCharges: 2,
  dashCooldownSec: 1.15,
  parryWindowSec: 0.24,
  stasisRadius: 125,
  stasisDurationSec: 3.8,
  stasisDamageMult: 1.25,
  echoDamageRatio: 0.55,
  echoRewindHealRatio: 0.6,
} as const;

export const CHRONO_PATH_BOONS: Readonly<Record<ChronoPath, ChronoPathBoon>> = {
  preserver: {
    path: 'preserver',
    title: 'Warden of the Dial',
    summary: '+15 Max HP, +0.5s Stasis, +40ms Parry Window, +15% Stasis Shatter DMG',
    maxHpBonus: 15,
    bladeDamageMult: 0,
    critChanceBonus: 0,
    attackSpeedBonus: 0,
    chronoRegenMult: 1.0,
    dashCooldownMult: 1.0,
    parryWindowBonusSec: 0.04,
    stasisDurationBonusSec: 0.5,
    stasisDamageMultBonus: 0.15,
    echoDamageRatioBonus: 0,
    echoRewindHealBonus: 0,
  },
  breaker: {
    path: 'breaker',
    title: 'Shatterer of Hours',
    summary: '+15% Blade DMG, +6% Crit Chance, +10% Attack Speed',
    maxHpBonus: 0,
    bladeDamageMult: 0.15,
    critChanceBonus: 0.06,
    attackSpeedBonus: 0.1,
    chronoRegenMult: 1.0,
    dashCooldownMult: 1.0,
    parryWindowBonusSec: 0,
    stasisDurationBonusSec: 0,
    stasisDamageMultBonus: 0,
    echoDamageRatioBonus: 0,
    echoRewindHealBonus: 0,
  },
  weaver: {
    path: 'weaver',
    title: 'Loom-Walker',
    summary: '+15% Echo Rewind Heal, +15% Echo DMG, +20% Chrono Regen, -10% Dash CD',
    maxHpBonus: 0,
    bladeDamageMult: 0,
    critChanceBonus: 0,
    attackSpeedBonus: 0,
    chronoRegenMult: 1.2,
    dashCooldownMult: 0.9,
    parryWindowBonusSec: 0,
    stasisDurationBonusSec: 0,
    stasisDamageMultBonus: 0,
    echoDamageRatioBonus: 0.15,
    echoRewindHealBonus: 0.15,
  },
};

export interface UpgradeCost {
  shards: number;
  cores: number;
  nextTierLabel: string;
}

export interface GradeEvaluationInput {
  clearTimeMs: number;
  parTimeMs: number;
  damageTaken: number;
  perfectParries: number;
  maxCombo: number;
}

export interface GradeEvaluationResult {
  grade: Grade;
  rating: number;
  timePoints: number;
  survivalPoints: number;
  stylePoints: number;
  flawlessBonus: boolean;
}

export interface AchievementEvalStats {
  enemiesDefeated?: number;
  parriesLanded?: number;
  stasisTargetsFrozen?: number;
  echoComboHits?: number;
  defeatedBosses?: readonly string[];
  sRanksEarned?: number;
  campaignCleared?: boolean;
  campaignTimeMs?: number;
  relicsOwnedCount?: number;
  timelineNodesUnlockedCount?: number;
  distinctEndingsCount?: number;
  bossRushClears?: number;
  flawlessBossKills?: number;
}

export interface AchievementUnlockResult {
  newlyUnlockedIds: string[];
  newlyUnlocked: AchievementData[];
  totalRewardShards: number;
}

export interface AchievementProgress {
  id: string;
  current: number;
  target: number;
  ratio: number;
  unlocked: boolean;
}

const GRADE_ORDER: Readonly<Record<Grade, number>> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
};

function isRelicData(relic: RelicDef): relic is RelicData {
  return 'modifiers' in relic && typeof (relic as RelicData).modifiers === 'object';
}

function normalizeBossAlias(bossId: string): BossId | null {
  switch (bossId) {
    case 'vulkan':
    case 'vulkan_09':
      return 'vulkan';
    case 'maren':
    case 'sister_maren':
      return 'maren';
    case 'vex':
    case 'archon_vex':
      return 'vex';
    case 'eclipse_engine':
      return 'eclipse_engine';
    case 'solis':
    case 'chronarch_solis':
      return 'solis';
    default:
      return null;
  }
}

/**
 * Computes effective Kaelen stats from base stats + UpgradeLevels + equipped Relics + ChronoPath boons.
 */
export function computeEffectiveStats(
  upgrades: UpgradeLevels,
  equippedRelicIds: readonly string[],
  chronoPath: ChronoPath,
  options: ComputeStatsOptions = {},
): EffectivePlayerStats {
  const boon = CHRONO_PATH_BOONS[chronoPath];

  const bladeUp = getUpgradeCumulativeBonus('blade', upgrades.blade);
  const platingUp = getUpgradeCumulativeBonus('plating', upgrades.plating);
  const astrolabeUp = getUpgradeCumulativeBonus('astrolabe', upgrades.astrolabe);
  const stasisUp = getUpgradeCumulativeBonus('stasisLens', upgrades.stasisLens);
  const echoUp = getUpgradeCumulativeBonus('echoCore', upgrades.echoCore);

  let maxHp = BASE_PLAYER_STATS.maxHp + platingUp.primary + boon.maxHpBonus;
  let maxChrono = BASE_PLAYER_STATS.maxChrono + astrolabeUp.primary;
  let chronoRegenPerSec =
    BASE_PLAYER_STATS.chronoRegenPerSec * (1 + astrolabeUp.secondary) * boon.chronoRegenMult;

  const baseBladeFlat = BASE_PLAYER_STATS.bladeDamage + bladeUp.primary;
  let bladeDamageMultTotal = 1 + boon.bladeDamageMult;
  const finisherDamageMult = BASE_PLAYER_STATS.finisherDamageMult + bladeUp.secondary;

  const moveSpeed = BASE_PLAYER_STATS.moveSpeed * (1 + echoUp.primary / 100);
  let attackSpeedMult = BASE_PLAYER_STATS.attackSpeedMult + boon.attackSpeedBonus;
  let critChance =
    BASE_PLAYER_STATS.critChance + stasisUp.primary / 100 + boon.critChanceBonus;
  const critDamageMult = BASE_PLAYER_STATS.critDamageMult;

  let maxDashCharges: number = BASE_PLAYER_STATS.maxDashCharges;
  let dashCooldownMult = Math.max(0.35, 1 - echoUp.secondary) * boon.dashCooldownMult;
  const echoCooldownMult = Math.max(0.4, 1 - echoUp.secondary);

  let parryWindowSec =
    BASE_PLAYER_STATS.parryWindowSec +
    stasisUp.secondary / 1000 +
    boon.parryWindowBonusSec;

  let stasisRadius: number = BASE_PLAYER_STATS.stasisRadius;
  let stasisDurationSec =
    BASE_PLAYER_STATS.stasisDurationSec +
    upgrades.stasisLens * 0.25 +
    boon.stasisDurationBonusSec;
  const stasisDamageMult =
    BASE_PLAYER_STATS.stasisDamageMult +
    upgrades.stasisLens * 0.05 +
    boon.stasisDamageMultBonus;

  let echoDamageRatio = BASE_PLAYER_STATS.echoDamageRatio + boon.echoDamageRatioBonus;
  let echoDurationBonusSec = 0;
  const echoRewindHealRatio = clamp(
    BASE_PLAYER_STATS.echoRewindHealRatio + boon.echoRewindHealBonus,
    0,
    1,
  );
  const healPotencyMult = 1 + platingUp.secondary;
  let shardGainMult = 1.0;

  let reflectDamageMult = 1.0;
  let reflectSplitCount = 1;

  // Triggered relic accumulators
  let burnDps = 0;
  let burnDurationSec = 0;
  let parryLightningDamage = 0;
  let parryLightningTargets = 0;
  let echoDetonationDamage = 0;
  let echoDetonationRadius = 0;
  let stasisShatterHealHp = 0;
  let stasisShatterChrono = 0;
  let bleedConversionRatio = 0;
  let comboShockwaveDamageMult = 0;
  let comboShockwaveRange = 0;
  let aegisShieldAmount = 0;
  let aegisCooldownSec = 0;
  let zeroHourTriggerHpRatio = 0;
  let zeroHourSlowFactor = 1;
  let zeroHourDurationSec = 0;
  let zeroHourCooldownSec = 0;
  let lowHpDamageMult = 0;
  let maxTempoStacks = 0;
  let attackSpeedPerTempoStack = 0;
  let critPerTempoStack = 0;
  let activeSynergyCount = 0;

  const customRelicMap = new Map<string, RelicDef>();
  if (options.customRelics) {
    for (let i = 0; i < options.customRelics.length; i++) {
      customRelicMap.set(options.customRelics[i].id, options.customRelics[i]);
    }
  }

  const seenRelics = new Set<string>();
  for (let i = 0; i < equippedRelicIds.length; i++) {
    const id = equippedRelicIds[i];
    if (seenRelics.has(id)) continue;
    seenRelics.add(id);

    const relic: RelicDef | undefined = customRelicMap.get(id) ?? RELIC_BY_ID[id];
    if (!relic) continue;

    if (relic.pathSynergy === chronoPath) {
      activeSynergyCount += 1;
    }

    if (isRelicData(relic)) {
      const m = relic.modifiers;
      if (m.bladeDamageMult) bladeDamageMultTotal += m.bladeDamageMult;
      if (m.maxHpBonus) maxHp += m.maxHpBonus;
      if (m.maxChronoBonus) maxChrono += m.maxChronoBonus;
      if (m.chronoRegenMult) chronoRegenPerSec *= m.chronoRegenMult;
      if (m.stasisRadiusMult) stasisRadius *= m.stasisRadiusMult;
      if (m.stasisDurationBonusSec) stasisDurationSec += m.stasisDurationBonusSec;
      if (m.dashChargesBonus) maxDashCharges += m.dashChargesBonus;
      if (m.dashCooldownMult) dashCooldownMult *= m.dashCooldownMult;
      if (m.critChanceBonus) critChance += m.critChanceBonus;
      if (m.echoDamageRatio) echoDamageRatio = Math.max(echoDamageRatio, m.echoDamageRatio);
      if (m.echoDurationBonusSec) echoDurationBonusSec += m.echoDurationBonusSec;
      if (m.reflectDamageMult) reflectDamageMult = Math.max(reflectDamageMult, m.reflectDamageMult);
      if (m.reflectSplitCount) reflectSplitCount = Math.max(reflectSplitCount, m.reflectSplitCount);
      if (m.lowHpDamageMult) lowHpDamageMult += m.lowHpDamageMult;
      if (m.burnDps) burnDps += m.burnDps;
      if (m.burnDurationSec) burnDurationSec = Math.max(burnDurationSec, m.burnDurationSec);
      if (m.parryLightningDamage) parryLightningDamage += m.parryLightningDamage;
      if (m.parryLightningTargets) {
        parryLightningTargets = Math.max(parryLightningTargets, m.parryLightningTargets);
      }
      if (m.echoDetonationDamage) echoDetonationDamage += m.echoDetonationDamage;
      if (m.echoDetonationRadius) {
        echoDetonationRadius = Math.max(echoDetonationRadius, m.echoDetonationRadius);
      }
      if (m.stasisShatterHealHp) stasisShatterHealHp += m.stasisShatterHealHp;
      if (m.stasisShatterChrono) stasisShatterChrono += m.stasisShatterChrono;
      if (m.bleedConversionRatio) {
        bleedConversionRatio = clamp(bleedConversionRatio + m.bleedConversionRatio, 0, 0.75);
      }
      if (m.comboShockwaveDamageMult) {
        comboShockwaveDamageMult = Math.max(comboShockwaveDamageMult, m.comboShockwaveDamageMult);
      }
      if (m.comboShockwaveRange) {
        comboShockwaveRange = Math.max(comboShockwaveRange, m.comboShockwaveRange);
      }
      if (m.aegisShieldAmount) aegisShieldAmount += m.aegisShieldAmount;
      if (m.aegisCooldownSec) {
        aegisCooldownSec =
          aegisCooldownSec === 0
            ? m.aegisCooldownSec
            : Math.min(aegisCooldownSec, m.aegisCooldownSec);
      }
      if (m.zeroHourTriggerHpRatio) {
        zeroHourTriggerHpRatio = Math.max(zeroHourTriggerHpRatio, m.zeroHourTriggerHpRatio);
      }
      if (m.zeroHourSlowFactor) {
        zeroHourSlowFactor = Math.min(zeroHourSlowFactor, m.zeroHourSlowFactor);
      }
      if (m.zeroHourDurationSec) {
        zeroHourDurationSec = Math.max(zeroHourDurationSec, m.zeroHourDurationSec);
      }
      if (m.zeroHourCooldownSec) {
        zeroHourCooldownSec =
          zeroHourCooldownSec === 0
            ? m.zeroHourCooldownSec
            : Math.min(zeroHourCooldownSec, m.zeroHourCooldownSec);
      }
      if (m.maxTempoStacks) maxTempoStacks = Math.max(maxTempoStacks, m.maxTempoStacks);
      if (m.attackSpeedPerTempoStack) attackSpeedPerTempoStack += m.attackSpeedPerTempoStack;
      if (m.critPerTempoStack) critPerTempoStack += m.critPerTempoStack;

      // Also honor passiveEffect bonuses that aren't duplicated in modifiers
      if (relic.passiveEffect.stat === 'damage' && !m.bladeDamageMult) {
        bladeDamageMultTotal += relic.passiveEffect.value;
      } else if (relic.passiveEffect.stat === 'chronoRegen' && !m.chronoRegenMult) {
        chronoRegenPerSec *= 1 + relic.passiveEffect.value;
      } else if (relic.passiveEffect.stat === 'parryWindow') {
        parryWindowSec += relic.passiveEffect.value;
      } else if (relic.passiveEffect.stat === 'shardGain') {
        shardGainMult += relic.passiveEffect.value;
      } else if (relic.passiveEffect.stat === 'echoDamage' && !m.echoDamageRatio) {
        echoDamageRatio += relic.passiveEffect.value * 0.5;
      } else if (relic.passiveEffect.stat === 'critChance' && !m.critChanceBonus && !m.critPerTempoStack) {
        critChance += relic.passiveEffect.value;
      }
    } else {
      // Generic RelicDef fallback (for custom test relics)
      const { stat, value } = relic.passiveEffect;
      switch (stat) {
        case 'damage':
          bladeDamageMultTotal += value;
          break;
        case 'chronoRegen':
          chronoRegenPerSec *= 1 + value;
          break;
        case 'maxHp':
          maxHp += value;
          break;
        case 'dashCooldown':
          dashCooldownMult *= Math.max(0.25, 1 + value);
          break;
        case 'stasisDuration':
          stasisDurationSec += value;
          break;
        case 'echoDamage':
          echoDamageRatio += value;
          break;
        case 'critChance':
          critChance += value;
          break;
        case 'parryWindow':
          parryWindowSec += value;
          break;
        case 'shardGain':
          shardGainMult += value;
          break;
      }
    }
  }

  // Path synergy reward: +4% blade damage & +5% chrono regen per attuned relic
  if (activeSynergyCount > 0) {
    bladeDamageMultTotal += activeSynergyCount * 0.04;
    chronoRegenPerSec *= 1 + activeSynergyCount * 0.05;
  }

  // Dynamic Tempo stacks (Pendulum Metronome)
  const activeStacks = clamp(options.tempoStacks ?? 0, 0, maxTempoStacks);
  if (activeStacks > 0) {
    attackSpeedMult += activeStacks * attackSpeedPerTempoStack;
    critChance += activeStacks * critPerTempoStack;
  }

  // Dynamic Low-HP damage boost (Diadem of Zero Hour)
  if (
    lowHpDamageMult > 0 &&
    zeroHourTriggerHpRatio > 0 &&
    options.currentHpRatio !== undefined &&
    options.currentHpRatio <= zeroHourTriggerHpRatio
  ) {
    bladeDamageMultTotal += lowHpDamageMult;
  }

  const bladeDamage = Math.max(1, Math.round(baseBladeFlat * bladeDamageMultTotal));
  const dashCooldownSec = Math.max(0.35, BASE_PLAYER_STATS.dashCooldownSec * dashCooldownMult);

  return {
    maxHp: Math.round(maxHp),
    maxChrono: Math.round(maxChrono),
    chronoRegenPerSec: Number(chronoRegenPerSec.toFixed(2)),
    bladeDamage,
    attackDamageMult: Number(bladeDamageMultTotal.toFixed(3)),
    chronoPath,
    finisherDamageMult: Number(finisherDamageMult.toFixed(3)),
    moveSpeed: Math.round(moveSpeed),
    attackSpeedMult: Number(attackSpeedMult.toFixed(3)),
    critChance: clamp(Number(critChance.toFixed(3)), 0, 0.95),
    critDamageMult,
    maxDashCharges: Math.max(1, Math.round(maxDashCharges)),
    dashCooldownSec: Number(dashCooldownSec.toFixed(3)),
    parryWindowSec: Number(parryWindowSec.toFixed(3)),
    stasisRadius: Math.round(stasisRadius),
    stasisDurationSec: Number(stasisDurationSec.toFixed(2)),
    stasisDamageMult: Number(stasisDamageMult.toFixed(2)),
    echoCooldownMult: Number(echoCooldownMult.toFixed(3)),
    echoDamageRatio: Number(echoDamageRatio.toFixed(3)),
    echoDurationBonusSec: Number(echoDurationBonusSec.toFixed(2)),
    echoRewindHealRatio: Number(echoRewindHealRatio.toFixed(3)),
    healPotencyMult: Number(healPotencyMult.toFixed(2)),
    shardGainMult: Number(shardGainMult.toFixed(2)),
    reflectDamageMult: Number(reflectDamageMult.toFixed(2)),
    reflectSplitCount,
    burnDps,
    burnDurationSec,
    parryLightningDamage,
    parryLightningTargets,
    echoDetonationDamage,
    echoDetonationRadius,
    stasisShatterHealHp,
    stasisShatterChrono,
    bleedConversionRatio,
    comboShockwaveDamageMult,
    comboShockwaveRange,
    aegisShieldAmount,
    aegisCooldownSec,
    zeroHourTriggerHpRatio,
    zeroHourSlowFactor,
    zeroHourDurationSec,
    zeroHourCooldownSec,
    lowHpDamageMult,
    maxTempoStacks,
    attackSpeedPerTempoStack,
    critPerTempoStack,
    activeSynergyCount,
  };
}

const appliedStatsCache = new WeakMap<
  PlayerState,
  { stats: EffectivePlayerStats; key: string }
>();

function buildPlayerBuildKey(player: PlayerState): string {
  const u = player.upgrades;
  return `${u.blade}:${u.astrolabe}:${u.plating}:${u.echoCore}:${u.stasisLens}|${player.equippedRelics.join(',')}`;
}

/**
 * Returns the most recently applied authoritative EffectivePlayerStats for `player`
 * if the player's upgrades and equipped relics still match. Enables legacy 2-arg
 * `syncPlayerRelicCaps(player, runtime)` callers to preserve Chrono Path boons.
 */
export function getCachedEffectiveStats(player: PlayerState): EffectivePlayerStats | undefined {
  const cached = appliedStatsCache.get(player);
  if (!cached) return undefined;
  if (cached.key !== buildPlayerBuildKey(player)) return undefined;
  return cached.stats;
}

/**
 * Syncs computed max pools (HP, Chrono, Dash charges) onto a live PlayerState object.
 */
export function applyEffectiveStatsToPlayer(
  player: PlayerState,
  stats: EffectivePlayerStats,
  preserveHpRatio = false,
): void {
  const prevRatio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
  const hpIncrease = Math.max(0, stats.maxHp - player.maxHp);

  player.maxHp = stats.maxHp;
  if (preserveHpRatio) {
    player.hp = clamp(Math.round(stats.maxHp * prevRatio), 1, stats.maxHp);
  } else {
    player.hp = clamp(player.hp + hpIncrease, 0, stats.maxHp);
  }

  const chronoIncrease = Math.max(0, stats.maxChrono - player.maxChrono);
  player.maxChrono = stats.maxChrono;
  player.chrono = clamp(player.chrono + chronoIncrease, 0, stats.maxChrono);

  const dashDelta = Math.max(0, stats.maxDashCharges - player.maxDashCharges);
  player.maxDashCharges = stats.maxDashCharges;
  player.dashCharges = clamp(player.dashCharges + dashDelta, 0, stats.maxDashCharges);

  appliedStatsCache.set(player, { stats, key: buildPlayerBuildKey(player) });
}

/**
 * Returns the shard & chrono core cost for the next upgrade level on `trackId`, or null if maxed.
 */
export function getUpgradeCost(
  trackId: UpgradeTrackId,
  currentLevel: number,
): UpgradeCost | null {
  const track = UPGRADE_BY_ID[trackId];
  const nextTier = getNextUpgradeTier(trackId, currentLevel);
  if (!nextTier) return null;
  const nextLevel = currentLevel + 1;
  const cores =
    track.coreCostFromLevel !== undefined && nextLevel >= track.coreCostFromLevel
      ? nextLevel - track.coreCostFromLevel + 1
      : 0;
  return {
    shards: nextTier.cost,
    cores,
    nextTierLabel: nextTier.label,
  };
}

export function canAffordUpgrade(
  trackId: UpgradeTrackId,
  currentLevel: number,
  emberShards: number,
  chronoCores: number,
): boolean {
  const cost = getUpgradeCost(trackId, currentLevel);
  if (!cost) return false;
  return emberShards >= cost.shards && chronoCores >= cost.cores;
}

/**
 * Evaluates a Chapter or Run Grade (S / A / B / C) from clear time, damage taken, parries landed, and combo peak.
 */
export function evaluateGrade(input: GradeEvaluationInput): GradeEvaluationResult {
  const safePar = Math.max(10_000, input.parTimeMs);
  const safeTime = Math.max(1, input.clearTimeMs);

  // Time score: 40 pts at or under parTime, decaying linearly down to 0 at 2.2x parTime
  const timeRatio = safeTime / safePar;
  const timePoints =
    timeRatio <= 1
      ? 40
      : Math.round(clamp((2.2 - timeRatio) / 1.2, 0, 1) * 40);

  // Survival score: 35 pts at 0 damage taken, loses 0.35 pts per HP lost (floors at 0 at 100+ dmg)
  const damageTaken = Math.max(0, input.damageTaken);
  const survivalPoints = Math.round(clamp(35 - damageTaken * 0.35, 0, 35));

  // Style score: Perfect parries (up to 15 pts) + Peak combo (up to 10 pts) + Flawless mastery (+5 pts)
  const parryPts = Math.min(15, Math.max(0, input.perfectParries) * 3.5);
  const comboPts = Math.min(10, Math.max(0, input.maxCombo) * 0.65);
  const flawlessBonus = damageTaken === 0;
  const stylePoints = Math.round(clamp(parryPts + comboPts + (flawlessBonus ? 5 : 0), 0, 30));

  const rating = clamp(timePoints + survivalPoints + stylePoints, 0, 100);

  let grade: Grade;
  if (rating >= 85) {
    grade = 'S';
  } else if (rating >= 70) {
    grade = 'A';
  } else if (rating >= 50) {
    grade = 'B';
  } else {
    grade = 'C';
  }

  return {
    grade,
    rating,
    timePoints,
    survivalPoints,
    stylePoints,
    flawlessBonus,
  };
}

export function compareGrades(a: Grade, b: Grade): number {
  return GRADE_ORDER[a] - GRADE_ORDER[b];
}

/**
 * Computes a deterministic numeric chapter score from run performance metrics.
 */
export function calculateChapterScore(input: GradeEvaluationInput): number {
  const evalRes = evaluateGrade(input);
  const speedBonus = Math.max(0, Math.round((input.parTimeMs - input.clearTimeMs) / 50));
  const parryScore = Math.max(0, input.perfectParries) * 180;
  const comboScore = Math.max(0, input.maxCombo) * 45;
  const damagePenalty = Math.max(0, input.damageTaken) * 12;
  const gradeBonus =
    evalRes.grade === 'S'
      ? 1200
      : evalRes.grade === 'A'
        ? 750
        : evalRes.grade === 'B'
          ? 350
          : 100;

  return Math.max(
    100,
    Math.round(1500 + speedBonus + parryScore + comboScore + gradeBonus - damagePenalty),
  );
}

/**
 * Extracts the current numeric value for an achievement `conditionKey` from `AchievementEvalStats`.
 */
function resolveAchievementConditionValue(
  conditionKey: string,
  stats: AchievementEvalStats,
): number {
  const normalizedBosses = new Set<BossId>();
  if (stats.defeatedBosses) {
    for (let i = 0; i < stats.defeatedBosses.length; i++) {
      const alias = normalizeBossAlias(stats.defeatedBosses[i]);
      if (alias) normalizedBosses.add(alias);
    }
  }

  switch (conditionKey) {
    case 'enemies_defeated':
      return stats.enemiesDefeated ?? 0;
    case 'parries_landed':
      return stats.parriesLanded ?? 0;
    case 'stasis_targets_frozen':
      return stats.stasisTargetsFrozen ?? 0;
    case 'echo_combo_hits':
      return stats.echoComboHits ?? 0;
    case 'boss_vulkan':
      return normalizedBosses.has('vulkan') ? 1 : 0;
    case 'boss_maren':
      return normalizedBosses.has('maren') ? 1 : 0;
    case 'boss_vex':
      return normalizedBosses.has('vex') ? 1 : 0;
    case 'boss_eclipse_engine':
      return normalizedBosses.has('eclipse_engine') ? 1 : 0;
    case 'boss_solis':
      return normalizedBosses.has('solis') ? 1 : 0;
    case 's_ranks_earned':
      return stats.sRanksEarned ?? 0;
    case 'campaign_clear_under_480s':
      return stats.campaignCleared &&
        stats.campaignTimeMs !== undefined &&
        stats.campaignTimeMs > 0 &&
        stats.campaignTimeMs <= 480_000
        ? 1
        : 0;
    case 'relics_owned':
      return stats.relicsOwnedCount ?? 0;
    case 'timeline_nodes_unlocked':
      return stats.timelineNodesUnlockedCount ?? 0;
    case 'distinct_endings_seen':
      return stats.distinctEndingsCount ?? 0;
    case 'boss_rush_clears':
      return stats.bossRushClears ?? 0;
    case 'flawless_boss_kills':
      return stats.flawlessBossKills ?? 0;
    default:
      return 0;
  }
}

/**
 * Checks all achievement conditions against current run/lifetime stats and returns newly unlocked IDs & shard rewards.
 */
export function evaluateAchievements(
  stats: AchievementEvalStats,
  alreadyUnlocked: readonly string[],
): AchievementUnlockResult {
  const unlockedSet = new Set<string>(alreadyUnlocked);
  const newlyUnlockedIds: string[] = [];
  const newlyUnlocked: AchievementData[] = [];
  let totalRewardShards = 0;

  for (let i = 0; i < ACHIEVEMENTS.length; i++) {
    const ach = ACHIEVEMENTS[i];
    if (unlockedSet.has(ach.id)) continue;

    const currentValue = resolveAchievementConditionValue(ach.conditionKey, stats);
    if (currentValue >= ach.targetValue) {
      newlyUnlockedIds.push(ach.id);
      newlyUnlocked.push(ach);
      totalRewardShards += ach.rewardShards;
    }
  }

  return {
    newlyUnlockedIds,
    newlyUnlocked,
    totalRewardShards,
  };
}

/**
 * Computes progress toward a specific achievement for Codex / Achievements UI bars.
 */
export function getAchievementProgress(
  achievementId: string,
  stats: AchievementEvalStats,
  alreadyUnlocked: readonly string[] = [],
): AchievementProgress | null {
  const ach = ACHIEVEMENT_BY_ID[achievementId];
  if (!ach) return null;
  const isUnlocked = alreadyUnlocked.includes(ach.id);
  const rawCurrent = resolveAchievementConditionValue(ach.conditionKey, stats);
  const current = isUnlocked ? ach.targetValue : Math.min(rawCurrent, ach.targetValue);
  return {
    id: ach.id,
    current,
    target: ach.targetValue,
    ratio: clamp(current / Math.max(1, ach.targetValue), 0, 1),
    unlocked: isUnlocked || rawCurrent >= ach.targetValue,
  };
}

/**
 * Merges SaveSlotData persistent counters with live session counters into an AchievementEvalStats payload.
 */
export function buildAchievementStatsFromSave(
  save: SaveSlotData,
  sessionOverlay: Partial<AchievementEvalStats> = {},
): AchievementEvalStats {
  const defeatedBosses = new Set<string>(save.defeatedBosses);
  if (sessionOverlay.defeatedBosses) {
    for (let i = 0; i < sessionOverlay.defeatedBosses.length; i++) {
      defeatedBosses.add(sessionOverlay.defeatedBosses[i]);
    }
  }

  return {
    enemiesDefeated: sessionOverlay.enemiesDefeated ?? 0,
    parriesLanded: sessionOverlay.parriesLanded ?? 0,
    stasisTargetsFrozen: sessionOverlay.stasisTargetsFrozen ?? 0,
    echoComboHits: sessionOverlay.echoComboHits ?? 0,
    defeatedBosses: Array.from(defeatedBosses),
    sRanksEarned: sessionOverlay.sRanksEarned ?? 0,
    campaignCleared:
      sessionOverlay.campaignCleared ?? save.completedChapters.length >= 5,
    campaignTimeMs: sessionOverlay.campaignTimeMs,
    relicsOwnedCount: Math.max(
      save.unlockedRelics.length,
      sessionOverlay.relicsOwnedCount ?? 0,
    ),
    timelineNodesUnlockedCount: Math.max(
      save.visitedTimelineNodes.length,
      sessionOverlay.timelineNodesUnlockedCount ?? 0,
    ),
    distinctEndingsCount: Math.max(
      save.unlockedEndings.length,
      sessionOverlay.distinctEndingsCount ?? 0,
    ),
    bossRushClears: sessionOverlay.bossRushClears ?? 0,
    flawlessBossKills: sessionOverlay.flawlessBossKills ?? 0,
  };
}

/**
 * Object-oriented facade wrapping stat computation, grading, upgrade queries, and achievement evaluation.
 */
export class ProgressionSystem {
  public computeStats(
    upgrades: UpgradeLevels,
    equippedRelicIds: readonly string[],
    chronoPath: ChronoPath,
    options?: ComputeStatsOptions,
  ): EffectivePlayerStats {
    return computeEffectiveStats(upgrades, equippedRelicIds, chronoPath, options);
  }

  public applyStatsToPlayer(
    player: PlayerState,
    stats: EffectivePlayerStats,
    preserveHpRatio = false,
  ): void {
    applyEffectiveStatsToPlayer(player, stats, preserveHpRatio);
  }

  public evaluateGrade(input: GradeEvaluationInput): GradeEvaluationResult {
    return evaluateGrade(input);
  }

  public calculateScore(input: GradeEvaluationInput): number {
    return calculateChapterScore(input);
  }

  public evaluateAchievements(
    stats: AchievementEvalStats,
    alreadyUnlocked: readonly string[],
  ): AchievementUnlockResult {
    return evaluateAchievements(stats, alreadyUnlocked);
  }

  public getAchievementProgress(
    achievementId: string,
    stats: AchievementEvalStats,
    alreadyUnlocked?: readonly string[],
  ): AchievementProgress | null {
    return getAchievementProgress(achievementId, stats, alreadyUnlocked);
  }

  public getUpgradeCost(trackId: UpgradeTrackId, currentLevel: number): UpgradeCost | null {
    return getUpgradeCost(trackId, currentLevel);
  }

  public canAffordUpgrade(
    trackId: UpgradeTrackId,
    currentLevel: number,
    emberShards: number,
    chronoCores: number,
  ): boolean {
    return canAffordUpgrade(trackId, currentLevel, emberShards, chronoCores);
  }
}
