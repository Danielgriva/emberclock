/**
 * EMBERCLOCK: CHRONICLES OF THE SUNDERING
 * Combat & Boss AI Barrel Exports
 */

export {
  createRelicRuntimeState,
  resetRelicRuntimeState,
  hasRelic,
  computeRelicStats,
  syncPlayerRelicCaps,
  getRelicAttackSpeedMult,
  getEffectiveParryWindow,
  getShardGainMultiplier,
  updateRelicRuntime,
  onPlayerAttackHit,
  onPlayerComboFinisher,
  onPlayerPerfectParry,
  onProjectileParried,
  onEchoExpired,
  onStasisShatterOrKill,
  onPlayerIncomingDamage,
  recordTargetStasisDamage,
  type RelicRuntimeState,
  type RelicRuntimeUpdateOptions,
  type ComputedRelicStats,
  type RelicHitContext,
  type RelicHitResolution,
  type RelicDamageIntakeResult,
  type RelicTickResult,
  type EchoDetonationResult,
  type ParryLightningResult,
  type ObstacleRect,
} from './RelicHooks';

export {
  createProjectile,
  updateProjectiles,
  type CreateProjectileOptions,
  type ProjectileUpdateContext,
  type ProjectileUpdateResult,
} from './ProjectileSystem';

export {
  PlayerCombatSystem,
  createPlayerState,
  tryParryMeleeAttack,
  tryTriggerChronoDodge,
  applyPlayerDamage,
  detonateStasisTarget,
  getComboRank,
  getComboRankInfo,
  HEAVY_CHARGE_THRESHOLD_SEC,
  type ChronoDodgeInfo,
  type HeavyCleaveInfo,
  type ComboRankInfo,
  type PlayerCombatInput,
  type PlayerCombatContext,
  type PlayerCombatStepResult,
  type MeleeParryCheckResult,
  type PlayerDamageResult,
} from './PlayerCombat';

export {
  createEnemy,
  updateEnemiesAI,
  resetEnemyAIState,
  type EnemyAIContext,
  type EnemyAIUpdateResult,
} from './EnemyAI';

export {
  createBoss,
  updateBossAI,
  resetBossRuntime,
  type ActiveBossBeam,
  type BossAIContext,
  type BossUpdateResult,
} from './BossAI';
