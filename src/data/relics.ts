import type { ChapterId, ChronoPath, RelicDef, RelicRarity, RelicStatKey } from '../types';

export type RelicPathAffinity = ChronoPath | 'neutral';

export interface RelicModifiers {
  bladeDamageMult?: number;
  maxHpBonus?: number;
  maxChronoBonus?: number;
  chronoRegenMult?: number;
  stasisRadiusMult?: number;
  stasisDurationBonusSec?: number;
  dashChargesBonus?: number;
  dashCooldownMult?: number;
  critChanceBonus?: number;
  attackSpeedPerTempoStack?: number;
  critPerTempoStack?: number;
  maxTempoStacks?: number;
  echoDamageRatio?: number;
  echoDurationBonusSec?: number;
  reflectDamageMult?: number;
  lowHpDamageMult?: number;
  burnDps?: number;
  burnDurationSec?: number;
  parryLightningDamage?: number;
  parryLightningTargets?: number;
  echoDetonationDamage?: number;
  echoDetonationRadius?: number;
  stasisShatterHealHp?: number;
  stasisShatterChrono?: number;
  bleedConversionRatio?: number;
  comboShockwaveDamageMult?: number;
  comboShockwaveRange?: number;
  aegisShieldAmount?: number;
  aegisCooldownSec?: number;
  reflectSplitCount?: number;
  zeroHourTriggerHpRatio?: number;
  zeroHourSlowFactor?: number;
  zeroHourDurationSec?: number;
  zeroHourCooldownSec?: number;
}

export interface RelicData extends RelicDef {
  cost: number;
  accentColor: string;
  pathAffinity: RelicPathAffinity;
  modifiers: RelicModifiers;
}

export const RELICS: readonly RelicData[] = [
  {
    id: 'cinder_edge',
    name: 'Cinder-Whet Edge',
    subtitle: 'Slag-Tempered Fuller',
    rarity: 'common',
    chapter: 1,
    iconSymbol: '🔥',
    pathSynergy: 'breaker',
    pathAffinity: 'breaker',
    cost: 75,
    accentColor: '#E04F2E',
    description: '+25% Emberblade damage. Strikes ignite targets with Cinder Burn for 8 dmg/sec over 3s.',
    lore: 'Quenched in reversed furnace ash from Foundry Crucible IV; the edge grows hotter the slower its wielder breathes.',
    passiveEffect: {
      stat: 'damage',
      value: 0.25,
      summary: '+25% Blade DMG & Cinder Burn DoT',
    },
    modifiers: {
      bladeDamageMult: 0.25,
      burnDps: 8,
      burnDurationSec: 3,
    },
  },
  {
    id: 'parry_lightning',
    name: 'Voltaic Escapement',
    subtitle: 'Arc-Tooth Coil',
    rarity: 'rare',
    chapter: 3,
    iconSymbol: '⚡',
    pathSynergy: 'preserver',
    pathAffinity: 'preserver',
    cost: 110,
    accentColor: '#F2B830',
    description: 'Perfect Escapement Parries discharge brass lightning to up to 3 nearby foes for 38 shock damage.',
    lore: 'Salvaged from a lightning-arrestor atop the Obsidian Spire. Every deflected blow repays interest.',
    passiveEffect: {
      stat: 'parryWindow',
      value: 0.06,
      summary: 'Parry arcs 38 lightning to 3 foes (+60ms window)',
    },
    modifiers: {
      parryLightningDamage: 38,
      parryLightningTargets: 3,
    },
  },
  {
    id: 'echo_detonator',
    name: 'Paradox Detonator',
    subtitle: 'Collapsed Second Charge',
    rarity: 'rare',
    chapter: 2,
    iconSymbol: '💥',
    pathSynergy: 'weaver',
    pathAffinity: 'weaver',
    cost: 120,
    accentColor: '#2E9E8F',
    description: 'When Echo Rewind ends, your afterimage collapses in a 155px temporal blast dealing 65 damage.',
    lore: 'Two versions of the same heartbeat cannot occupy one brass chamber without something breaking.',
    passiveEffect: {
      stat: 'echoDamage',
      value: 0.35,
      summary: 'Echo explodes for 65 DMG on expiry (+35% Echo DMG)',
    },
    modifiers: {
      echoDetonationDamage: 65,
      echoDetonationRadius: 155,
    },
  },
  {
    id: 'stasis_siphon',
    name: 'Clepsydra Siphon',
    subtitle: 'Verdigris Marrow Tap',
    rarity: 'rare',
    chapter: 2,
    iconSymbol: '💧',
    pathSynergy: 'preserver',
    pathAffinity: 'preserver',
    cost: 115,
    accentColor: '#2E9E8F',
    description: 'Shattering or slaying an enemy caught in Chrono Stasis restores 14 HP and 15 Chrono Energy.',
    lore: 'Sister Maren forbade drinking stolen seconds; the aqueduct smiths built siphons anyway.',
    passiveEffect: {
      stat: 'chronoRegen',
      value: 0.2,
      summary: 'Stasis kills heal +14 HP & +15 Chrono',
    },
    modifiers: {
      stasisShatterHealHp: 14,
      stasisShatterChrono: 15,
    },
  },
  {
    id: 'twin_escapement',
    name: 'Twin Escapement',
    subtitle: 'Dual-Pallet Fork',
    rarity: 'rare',
    chapter: 3,
    iconSymbol: '🪽',
    pathSynergy: 'weaver',
    pathAffinity: 'weaver',
    cost: 160,
    accentColor: '#D99B26',
    description: 'Grants +1 Dash charge and reduces Dash cooldown by 15%.',
    lore: 'Two anchor pallets striking alternate beats allow a courier to step between the ticks of a clock.',
    passiveEffect: {
      stat: 'dashCooldown',
      value: -0.15,
      summary: '+1 Dash Charge & -15% Dash Cooldown',
    },
    modifiers: {
      dashChargesBonus: 1,
      dashCooldownMult: 0.85,
    },
  },
  {
    id: 'hourglass_heart',
    name: 'Hourglass Heart',
    subtitle: 'Sand-Cushioned Vessel',
    rarity: 'common',
    chapter: 1,
    iconSymbol: '⏳',
    pathSynergy: 'preserver',
    pathAffinity: 'preserver',
    cost: 85,
    accentColor: '#C8A26A',
    description: '+35 Max HP. Converts 30% of incoming burst damage into slow-draining temporal sand-bleed.',
    lore: 'Fatal wounds arrive politely when measured through a narrow neck of fused quartz.',
    passiveEffect: {
      stat: 'maxHp',
      value: 35,
      summary: '+35 Max HP & 30% staggered damage cushion',
    },
    modifiers: {
      maxHpBonus: 35,
      bleedConversionRatio: 0.3,
    },
  },
  {
    id: 'solar_lens',
    name: 'Heliostat Lens',
    subtitle: 'Biconvex Meridian Glass',
    rarity: 'rare',
    chapter: 4,
    iconSymbol: '🔆',
    pathSynergy: 'preserver',
    pathAffinity: 'preserver',
    cost: 125,
    accentColor: '#E8B84B',
    description: '+35% Chrono Stasis bubble radius and +1.2s freeze duration on enemies and mechanisms.',
    lore: 'Ground by Observatory opticians to hold noon still long enough to etch a century onto copper.',
    passiveEffect: {
      stat: 'stasisDuration',
      value: 1.2,
      summary: '+35% Stasis Radius & +1.2s Freeze Duration',
    },
    modifiers: {
      stasisRadiusMult: 1.35,
      stasisDurationBonusSec: 1.2,
    },
  },
  {
    id: 'clockwork_overdrive',
    name: 'Overdrive Pinion',
    subtitle: 'Unregulated Gear Train',
    rarity: 'rare',
    chapter: 2,
    iconSymbol: '⚙️',
    pathSynergy: 'breaker',
    pathAffinity: 'breaker',
    cost: 155,
    accentColor: '#E04F2E',
    description: '+15% Blade DMG. Your 3rd combo slash unleashes a piercing ember shockwave (150px range, 140% blade damage).',
    lore: 'Strip the governor spring from a kiln hammer and it sings once before shaking the floor apart.',
    passiveEffect: {
      stat: 'damage',
      value: 0.15,
      summary: '+15% Blade DMG & 3rd Combo Slash 140% Ember Shockwave',
    },
    modifiers: {
      bladeDamageMult: 0.15,
      comboShockwaveDamageMult: 1.4,
      comboShockwaveRange: 150,
    },
  },
  {
    id: 'verdigris_aegis',
    name: 'Verdigris Aegis',
    subtitle: 'Patina Ward Plate',
    rarity: 'common',
    chapter: 2,
    iconSymbol: '🛡️',
    pathSynergy: 'preserver',
    pathAffinity: 'preserver',
    cost: 90,
    accentColor: '#3BB3A2',
    description: 'Every 14s forms a copper patina barrier that absorbs up to 25 damage from the next hit.',
    lore: 'Salt-aged copper outlasts the iron that mocked it; slow corrosion is its own kind of armor.',
    passiveEffect: {
      stat: 'maxHp',
      value: 25,
      summary: 'Regenerating 25-DMG Patina Shield (14s CD)',
    },
    modifiers: {
      aegisShieldAmount: 25,
      aegisCooldownSec: 14,
    },
  },
  {
    id: 'pendulum_metronome',
    name: 'Pendulum Metronome',
    subtitle: 'Vexian Tempo Weight',
    rarity: 'rare',
    chapter: 3,
    iconSymbol: '🕰️',
    pathSynergy: 'breaker',
    pathAffinity: 'breaker',
    cost: 150,
    accentColor: '#D99B26',
    description: 'Consecutive strikes build up to 6 Tempo stacks (+7% attack speed and +5% crit chance per stack).',
    lore: 'Archon Vex drilled his knights to strike on the downbeat until their pulses matched the Spire.',
    passiveEffect: {
      stat: 'critChance',
      value: 0.12,
      summary: 'Tempo stacks up to +42% Atk Spd & +30% Crit',
    },
    modifiers: {
      attackSpeedPerTempoStack: 0.07,
      critPerTempoStack: 0.05,
      maxTempoStacks: 6,
    },
  },
  {
    id: 'mainspring_coil',
    name: 'Wound Mainspring',
    subtitle: 'High-Tension Ribbon',
    rarity: 'common',
    chapter: 1,
    iconSymbol: '🌀',
    pathAffinity: 'neutral',
    cost: 60,
    accentColor: '#C8A26A',
    description: '+25 Max Chrono Energy and +30% passive Chrono regeneration.',
    lore: 'Standard-issue apprentice stock from the Sunless Foundry, coiled tight enough to shear fingers.',
    passiveEffect: {
      stat: 'chronoRegen',
      value: 0.3,
      summary: '+25 Max Chrono & +30% Chrono Regen',
    },
    modifiers: {
      maxChronoBonus: 25,
      chronoRegenMult: 1.3,
    },
  },
  {
    id: 'eclipse_prism',
    name: 'Eclipse Prism',
    subtitle: 'Tri-Faceted Refractory',
    rarity: 'mythic',
    chapter: 4,
    iconSymbol: '🔺',
    pathSynergy: 'breaker',
    pathAffinity: 'breaker',
    cost: 210,
    accentColor: '#F26430',
    description: 'Parried projectiles split into 3 homing solar shards dealing 160% total reflected damage.',
    lore: 'Carved from the fractured dome glass of the Shattered Observatory; it remembers the sun in triplicate.',
    passiveEffect: {
      stat: 'critChance',
      value: 0.15,
      summary: 'Reflected orbs split into 3 homing shards (160% DMG)',
    },
    modifiers: {
      reflectSplitCount: 3,
      reflectDamageMult: 1.6,
    },
  },
  {
    id: 'loom_thread',
    name: 'Spindle of Braided Seconds',
    subtitle: 'Chrono-Loom Bobbin',
    rarity: 'rare',
    chapter: 4,
    iconSymbol: '🧵',
    pathSynergy: 'weaver',
    pathAffinity: 'weaver',
    cost: 165,
    accentColor: '#41B8A6',
    description: 'Your Echo Clone strikes for 85% of your blade damage and lingers +1.5s longer on the field.',
    lore: 'Archivist Lyra swore time was a ledger; the Weavers proved it was cloth that could be re-stitched.',
    passiveEffect: {
      stat: 'echoDamage',
      value: 0.35,
      summary: 'Echo Clone deals 85% DMG & lasts +1.5s',
    },
    modifiers: {
      echoDamageRatio: 0.85,
      echoDurationBonusSec: 1.5,
    },
  },
  {
    id: 'zero_hour_crown',
    name: 'Diadem of Zero Hour',
    subtitle: 'Fragment of the Final Tick',
    rarity: 'mythic',
    chapter: 5,
    iconSymbol: '👑',
    pathSynergy: 'weaver',
    pathAffinity: 'weaver',
    cost: 230,
    accentColor: '#F2B830',
    description: 'Dropping below 35% HP warps enemy speed to 50% for 3s (20s CD) and grants +30% all damage.',
    lore: 'Forged from the splintered minute hand of the Great Sundial, frozen forever one breath before midnight.',
    passiveEffect: {
      stat: 'shardGain',
      value: 0.25,
      summary: 'Low-HP Time Dilation +30% DMG & +25% Shards',
    },
    modifiers: {
      zeroHourTriggerHpRatio: 0.35,
      zeroHourSlowFactor: 0.5,
      zeroHourDurationSec: 3,
      zeroHourCooldownSec: 20,
      lowHpDamageMult: 0.3,
    },
  },
];

export const RELIC_BY_ID: Readonly<Record<string, RelicData>> = Object.fromEntries(
  RELICS.map((r) => [r.id, r]),
);

export function getRelicById(id: string): RelicData | undefined {
  return RELIC_BY_ID[id];
}

export type { ChapterId, ChronoPath, RelicDef, RelicRarity, RelicStatKey };
