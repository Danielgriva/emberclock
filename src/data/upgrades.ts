import type { UpgradeDef, UpgradeLevels } from '../types';

export type UpgradeTrackId = keyof UpgradeLevels;

export interface UpgradeTierDef {
  tier: number;
  label: string;
  cost: number;
  bonusValue: number;
  secondaryBonusValue: number;
  summary: string;
}

export interface UpgradeData extends UpgradeDef {
  trackCode: 'blade_temper' | 'vitality_vessel' | 'chrono_capacitor' | 'precision_escapement' | 'dash_flywheel';
  iconGlyph: string;
  accentColor: string;
  statLabel: string;
  unit: string;
  tiers: readonly UpgradeTierDef[];
}

export const UPGRADES: readonly UpgradeData[] = [
  {
    id: 'blade',
    trackCode: 'blade_temper',
    name: 'Blade Temper',
    subtitle: 'Crucible-Folded Falchion',
    iconGlyph: '⚔️',
    accentColor: '#E04F2E',
    description: 'Reforge the Emberblade in cinder slag to boost base slash damage and 3rd-hit finisher force.',
    maxLevel: 5,
    baseCost: 40,
    costScale: 1.65,
    coreCostFromLevel: 4,
    effectPerLevel: '+6 Base DMG & +6% Combo Finisher',
    statDelta: 6,
    statLabel: 'Blade Damage',
    unit: 'DMG',
    tiers: [
      { tier: 1, label: 'Annealed Edge', cost: 40, bonusValue: 4, secondaryBonusValue: 0.05, summary: '+4 Base DMG, +5% Finisher' },
      { tier: 2, label: 'Slag-Quenched', cost: 85, bonusValue: 9, secondaryBonusValue: 0.1, summary: '+9 Base DMG, +10% Finisher' },
      { tier: 3, label: 'Crucible-Folded', cost: 145, bonusValue: 15, secondaryBonusValue: 0.16, summary: '+15 Base DMG, +16% Finisher' },
      { tier: 4, label: 'Sun-Brand Alloy', cost: 220, bonusValue: 22, secondaryBonusValue: 0.22, summary: '+22 Base DMG, +22% Finisher' },
      { tier: 5, label: 'Eclipse Cleaver', cost: 320, bonusValue: 30, secondaryBonusValue: 0.3, summary: '+30 Base DMG, +30% Finisher' },
    ],
  },
  {
    id: 'plating',
    trackCode: 'vitality_vessel',
    name: 'Vitality Vessel',
    subtitle: 'Reinforced Brass Cuirass',
    iconGlyph: '❤️',
    accentColor: '#D9534F',
    description: 'Line Kaelen’s clockwork harness with tempered plates to expand Max HP and shrine restoration.',
    maxLevel: 5,
    baseCost: 35,
    costScale: 1.65,
    coreCostFromLevel: 4,
    effectPerLevel: '+30 Max HP & +10% Heal Potency',
    statDelta: 30,
    statLabel: 'Max Health',
    unit: 'HP',
    tiers: [
      { tier: 1, label: 'Riveted Plate', cost: 35, bonusValue: 20, secondaryBonusValue: 0.1, summary: '+20 Max HP, +10% Heal Potency' },
      { tier: 2, label: 'Foundry Mail', cost: 80, bonusValue: 45, secondaryBonusValue: 0.2, summary: '+45 Max HP, +20% Heal Potency' },
      { tier: 3, label: 'Aqueduct Mantle', cost: 140, bonusValue: 75, secondaryBonusValue: 0.3, summary: '+75 Max HP, +30% Heal Potency' },
      { tier: 4, label: 'Spire Bulwark', cost: 215, bonusValue: 110, secondaryBonusValue: 0.4, summary: '+110 Max HP, +40% Heal Potency' },
      { tier: 5, label: 'Chronarch Aegis', cost: 310, bonusValue: 150, secondaryBonusValue: 0.5, summary: '+150 Max HP, +50% Heal Potency' },
    ],
  },
  {
    id: 'astrolabe',
    trackCode: 'chrono_capacitor',
    name: 'Chrono Capacitor',
    subtitle: 'Mainspring Reserve Drum',
    iconGlyph: '⏳',
    accentColor: '#2E9E8F',
    description: 'Expand the Emberclock Gauntlet’s reserve coil for larger Chrono Energy pools and faster recharge.',
    maxLevel: 5,
    baseCost: 40,
    costScale: 1.65,
    coreCostFromLevel: 4,
    effectPerLevel: '+25 Max Chrono & +13% Regen',
    statDelta: 25,
    statLabel: 'Chrono Energy',
    unit: 'CE',
    tiers: [
      { tier: 1, label: 'Copper Barrel', cost: 40, bonusValue: 15, secondaryBonusValue: 0.12, summary: '+15 Max Chrono, +12% Regen' },
      { tier: 2, label: 'Quartz Drum', cost: 85, bonusValue: 35, secondaryBonusValue: 0.24, summary: '+35 Max Chrono, +24% Regen' },
      { tier: 3, label: 'Tide-Clock Core', cost: 145, bonusValue: 60, secondaryBonusValue: 0.36, summary: '+60 Max Chrono, +36% Regen' },
      { tier: 4, label: 'Astrolabe Coil', cost: 225, bonusValue: 90, secondaryBonusValue: 0.5, summary: '+90 Max Chrono, +50% Regen' },
      { tier: 5, label: 'Perpetual Spring', cost: 325, bonusValue: 125, secondaryBonusValue: 0.65, summary: '+125 Max Chrono, +65% Regen' },
    ],
  },
  {
    id: 'stasisLens',
    trackCode: 'precision_escapement',
    name: 'Precision Escapement',
    subtitle: 'Jeweled Balance Wheel',
    iconGlyph: '🎯',
    accentColor: '#D99B26',
    description: 'Calibrate ruby bearings inside the gauntlet to raise Critical Chance, Stasis hold, and Parry window.',
    maxLevel: 5,
    baseCost: 45,
    costScale: 1.65,
    coreCostFromLevel: 4,
    effectPerLevel: '+6% Crit Chance & +26ms Parry Window',
    statDelta: 6,
    statLabel: 'Crit & Stasis',
    unit: '%',
    tiers: [
      { tier: 1, label: 'Honed Pivot', cost: 45, bonusValue: 5, secondaryBonusValue: 25, summary: '+5% Crit Chance, +25ms Parry Window' },
      { tier: 2, label: 'Ruby Bearing', cost: 90, bonusValue: 10, secondaryBonusValue: 50, summary: '+10% Crit Chance, +50ms Parry Window' },
      { tier: 3, label: 'Balanced Hair-Spring', cost: 150, bonusValue: 16, secondaryBonusValue: 75, summary: '+16% Crit Chance, +75ms Parry Window' },
      { tier: 4, label: 'Vexian Caliper', cost: 230, bonusValue: 22, secondaryBonusValue: 100, summary: '+22% Crit Chance, +100ms Parry Window' },
      { tier: 5, label: 'Master Chronometer', cost: 330, bonusValue: 30, secondaryBonusValue: 130, summary: '+30% Crit Chance, +130ms Parry Window' },
    ],
  },
  {
    id: 'echoCore',
    trackCode: 'dash_flywheel',
    name: 'Dash Flywheel',
    subtitle: 'Momentum Spur-Gear',
    iconGlyph: '💨',
    accentColor: '#C8A26A',
    description: 'Attach a geared kinetic flywheel to Kaelen’s greaves for faster stride, Echo agility, and Dash recovery.',
    maxLevel: 5,
    baseCost: 35,
    costScale: 1.65,
    coreCostFromLevel: 4,
    effectPerLevel: '+6% Move Speed & -6% Dash/Echo CD',
    statDelta: 6,
    statLabel: 'Mobility',
    unit: '%',
    tiers: [
      { tier: 1, label: 'Oiled Spur', cost: 35, bonusValue: 6, secondaryBonusValue: 0.06, summary: '+6% Move Speed, -6% Dash CD' },
      { tier: 2, label: 'Brass Ratchet', cost: 75, bonusValue: 12, secondaryBonusValue: 0.12, summary: '+12% Move Speed, -12% Dash CD' },
      { tier: 3, label: 'Wind-Step Pinion', cost: 135, bonusValue: 18, secondaryBonusValue: 0.18, summary: '+18% Move Speed, -18% Dash CD' },
      { tier: 4, label: 'Spire Gyro', cost: 210, bonusValue: 25, secondaryBonusValue: 0.24, summary: '+25% Move Speed, -24% Dash CD' },
      { tier: 5, label: 'Meridian Blur', cost: 300, bonusValue: 32, secondaryBonusValue: 0.3, summary: '+32% Move Speed, -30% Dash CD' },
    ],
  },
];

export const UPGRADE_BY_ID: Readonly<Record<UpgradeTrackId, UpgradeData>> = {
  blade: UPGRADES[0],
  plating: UPGRADES[1],
  astrolabe: UPGRADES[2],
  stasisLens: UPGRADES[3],
  echoCore: UPGRADES[4],
};

export function getNextUpgradeTier(trackId: UpgradeTrackId, currentLevel: number): UpgradeTierDef | null {
  const track = UPGRADE_BY_ID[trackId];
  if (currentLevel >= track.maxLevel) return null;
  return track.tiers[currentLevel] ?? null;
}

export function getUpgradeCumulativeBonus(
  trackId: UpgradeTrackId,
  currentLevel: number,
): { primary: number; secondary: number } {
  if (currentLevel <= 0) return { primary: 0, secondary: 0 };
  const track = UPGRADE_BY_ID[trackId];
  const clamped = Math.min(currentLevel, track.maxLevel);
  const tier = track.tiers[clamped - 1];
  return {
    primary: tier?.bonusValue ?? 0,
    secondary: tier?.secondaryBonusValue ?? 0,
  };
}

export type { UpgradeDef, UpgradeLevels };
