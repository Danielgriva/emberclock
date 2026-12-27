import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_BY_ID,
  BESTIARY,
  BESTIARY_BY_ID,
  BOSS_ARCHETYPES,
  CHAPTERS,
  CHAPTER_BY_ID,
  DIALOGUE_SCENES,
  DIALOGUE_SCENE_BY_ID,
  ENDINGS,
  ENEMY_ARCHETYPES,
  RELICS,
  RELIC_BY_ID,
  SPEAKER_PROFILES,
  TIMELINE_ERAS,
  TIMELINE_NODES,
  TIMELINE_NODE_BY_ID,
  UPGRADES,
  UPGRADE_BY_ID,
  getChapterById,
  getDialogueSceneById,
  getEndingByPath,
  getNextUpgradeTier,
  getNodesByEra,
  getRelicById,
  getUpgradeCumulativeBonus,
  resolveEndingId,
  type EndingId,
  type UpgradeTrackId,
} from '../src/data';
import { circleIntersectsRect, rectContainsPoint } from '../src/engine/Physics';
import type { ChapterId, ChronoPath } from '../src/types';

const PLAYER_COLLISION_RADIUS = 16;

describe('src/data — Chapters integrity', () => {
  it('defines all 5 chapters with matching lookup maps', () => {
    expect(CHAPTERS).toHaveLength(5);
    const ids = CHAPTERS.map((c) => c.id);
    expect(ids).toEqual([1, 2, 3, 4, 5]);

    for (const ch of CHAPTERS) {
      expect(CHAPTER_BY_ID[ch.id]).toBe(ch);
      expect(getChapterById(ch.id)).toBe(ch);
      expect(ch.arenaWidth).toBeGreaterThan(0);
      expect(ch.arenaHeight).toBeGreaterThan(0);
      expect(ch.parTimeMs).toBeGreaterThan(0);
    }
  });

  it('keeps all obstacles inside arena bounds with positive dimensions', () => {
    for (const ch of CHAPTERS) {
      const obstacleIds = new Set<string>();
      for (const obs of ch.obstacles) {
        expect(obstacleIds.has(obs.id), `duplicate obstacle ${obs.id} in Ch ${ch.id}`).toBe(false);
        obstacleIds.add(obs.id);

        expect(obs.w, `${obs.id}.w`).toBeGreaterThan(0);
        expect(obs.h, `${obs.id}.h`).toBeGreaterThan(0);
        expect(obs.x, `${obs.id}.x`).toBeGreaterThanOrEqual(0);
        expect(obs.y, `${obs.id}.y`).toBeGreaterThanOrEqual(0);
        expect(obs.x + obs.w, `${obs.id} right`).toBeLessThanOrEqual(ch.arenaWidth);
        expect(obs.y + obs.h, `${obs.id} bottom`).toBeLessThanOrEqual(ch.arenaHeight);
      }
    }
  });

  it('ensures player, boss, and wave enemy spawn points are inside arena and never stuck inside obstacles', () => {
    for (const ch of CHAPTERS) {
      // Player spawn in arena & clear of obstacles
      expect(ch.playerSpawn.x).toBeGreaterThan(PLAYER_COLLISION_RADIUS);
      expect(ch.playerSpawn.x).toBeLessThan(ch.arenaWidth - PLAYER_COLLISION_RADIUS);
      expect(ch.playerSpawn.y).toBeGreaterThan(PLAYER_COLLISION_RADIUS);
      expect(ch.playerSpawn.y).toBeLessThan(ch.arenaHeight - PLAYER_COLLISION_RADIUS);
      for (const obs of ch.obstacles) {
        expect(
          circleIntersectsRect(ch.playerSpawn, PLAYER_COLLISION_RADIUS, obs),
          `Ch ${ch.id} playerSpawn overlaps obstacle ${obs.id}`,
        ).toBe(false);
      }

      // Boss ID valid, boss spawn in arena & bossArena & clear of obstacles
      expect(ch.bossId, `Ch ${ch.id} bossId`).not.toBeNull();
      const bossSpec = BESTIARY_BY_ID[ch.bossId!];
      expect(bossSpec, `Ch ${ch.id} bossId=${ch.bossId} missing in BESTIARY`).toBeDefined();
      expect(bossSpec.isBoss).toBe(true);
      expect(rectContainsPoint(ch.bossArena, ch.bossSpawn)).toBe(true);

      for (const obs of ch.obstacles) {
        expect(
          circleIntersectsRect(ch.bossSpawn, bossSpec.radius, obs),
          `Ch ${ch.id} bossSpawn overlaps obstacle ${obs.id}`,
        ).toBe(false);
      }

      // Boss arena & trigger zone within arena bounds
      expect(ch.bossArena.x).toBeGreaterThanOrEqual(0);
      expect(ch.bossArena.y).toBeGreaterThanOrEqual(0);
      expect(ch.bossArena.x + ch.bossArena.w).toBeLessThanOrEqual(ch.arenaWidth);
      expect(ch.bossArena.y + ch.bossArena.h).toBeLessThanOrEqual(ch.arenaHeight);
      expect(ch.bossTriggerZone.x).toBeGreaterThanOrEqual(0);
      expect(ch.bossTriggerZone.y).toBeGreaterThanOrEqual(0);
      expect(ch.bossTriggerZone.x + ch.bossTriggerZone.w).toBeLessThanOrEqual(ch.arenaWidth);
      expect(ch.bossTriggerZone.y + ch.bossTriggerZone.h).toBeLessThanOrEqual(ch.arenaHeight);

      // Wave spawns valid & clear of obstacles
      expect(ch.waves.length).toBeGreaterThanOrEqual(2);
      for (const wave of ch.waves) {
        expect(wave.spawns.length).toBeGreaterThan(0);
        for (const spawn of wave.spawns) {
          const enemySpec = BESTIARY_BY_ID[spawn.kind];
          expect(enemySpec, `Unknown enemy kind ${spawn.kind} in ${wave.id}`).toBeDefined();
          expect(enemySpec.isBoss).toBe(false);
          expect(spawn.x).toBeGreaterThan(enemySpec.radius);
          expect(spawn.x).toBeLessThan(ch.arenaWidth - enemySpec.radius);
          expect(spawn.y).toBeGreaterThan(enemySpec.radius);
          expect(spawn.y).toBeLessThan(ch.arenaHeight - enemySpec.radius);

          for (const obs of ch.obstacles) {
            expect(
              circleIntersectsRect({ x: spawn.x, y: spawn.y }, enemySpec.radius, obs),
              `${wave.id} spawn (${spawn.kind} at ${spawn.x},${spawn.y}) overlaps ${obs.id}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  it('validates all chapter prop IDs, linked prop references, and dialogue/timeline hooks', () => {
    for (const ch of CHAPTERS) {
      expect(DIALOGUE_SCENE_BY_ID[ch.introSceneId]).toBeDefined();
      expect(DIALOGUE_SCENE_BY_ID[ch.shrineSceneId]).toBeDefined();
      expect(DIALOGUE_SCENE_BY_ID[ch.preBossSceneId]).toBeDefined();
      expect(DIALOGUE_SCENE_BY_ID[ch.postBossSceneId]).toBeDefined();

      const propIds = new Set<string>();
      for (const prop of ch.props) {
        expect(propIds.has(prop.id), `duplicate prop ${prop.id} in Ch ${ch.id}`).toBe(false);
        propIds.add(prop.id);
      }

      for (const prop of ch.props) {
        if (prop.linkedIds) {
          for (const linkedId of prop.linkedIds) {
            expect(
              propIds.has(linkedId),
              `Ch ${ch.id} prop ${prop.id} links to missing prop ${linkedId}`,
            ).toBe(true);
            expect(linkedId).not.toBe(prop.id);
          }
        }
        if (prop.sceneId) {
          expect(
            DIALOGUE_SCENE_BY_ID[prop.sceneId],
            `Ch ${ch.id} prop ${prop.id} references unknown scene ${prop.sceneId}`,
          ).toBeDefined();
        }
        if (prop.unlockNodeId) {
          expect(
            TIMELINE_NODE_BY_ID[prop.unlockNodeId],
            `Ch ${ch.id} prop ${prop.id} references unknown node ${prop.unlockNodeId}`,
          ).toBeDefined();
        }
      }
    }
  });
});

describe('src/data — Dialogue scenes & endings integrity', () => {
  it('defines 21 unique dialogue scenes with valid speakers, line jumps, relics, and node unlocks', () => {
    expect(DIALOGUE_SCENES).toHaveLength(21);
    const sceneIds = new Set<string>();

    for (const scene of DIALOGUE_SCENES) {
      expect(sceneIds.has(scene.id), `duplicate scene ${scene.id}`).toBe(false);
      sceneIds.add(scene.id);
      expect(DIALOGUE_SCENE_BY_ID[scene.id]).toBe(scene);
      expect(getDialogueSceneById(scene.id)).toBe(scene);
      expect(scene.lines.length).toBeGreaterThan(0);

      if (scene.unlockNodeId) {
        expect(
          TIMELINE_NODE_BY_ID[scene.unlockNodeId],
          `scene ${scene.id} invalid unlockNodeId ${scene.unlockNodeId}`,
        ).toBeDefined();
      }

      const lineIds = new Set<string>();
      for (const l of scene.lines) {
        expect(lineIds.has(l.id), `duplicate line ${l.id} in ${scene.id}`).toBe(false);
        lineIds.add(l.id);
        expect(SPEAKER_PROFILES[l.speaker], `invalid speaker ${l.speaker}`).toBeDefined();
        expect(l.text.trim().length).toBeGreaterThan(0);
      }

      for (const l of scene.lines) {
        if (l.nextLineId) {
          expect(
            lineIds.has(l.nextLineId),
            `${scene.id}.${l.id} invalid nextLineId=${l.nextLineId}`,
          ).toBe(true);
        }

        if (l.choices) {
          const choiceIds = new Set<string>();
          for (const choice of l.choices) {
            expect(choiceIds.has(choice.id), `duplicate choice ${choice.id}`).toBe(false);
            choiceIds.add(choice.id);

            if (choice.nextLineId) {
              expect(
                lineIds.has(choice.nextLineId),
                `${scene.id}.${l.id}.${choice.id} invalid nextLineId=${choice.nextLineId}`,
              ).toBe(true);
            }
            if (choice.nextSceneId) {
              expect(
                DIALOGUE_SCENE_BY_ID[choice.nextSceneId],
                `${scene.id}.${l.id}.${choice.id} invalid nextSceneId=${choice.nextSceneId}`,
              ).toBeDefined();
            }
            if (choice.grantRelicId) {
              expect(
                RELIC_BY_ID[choice.grantRelicId],
                `${scene.id}.${l.id}.${choice.id} invalid grantRelicId=${choice.grantRelicId}`,
              ).toBeDefined();
            }
            if (choice.unlockNodeId) {
              expect(
                TIMELINE_NODE_BY_ID[choice.unlockNodeId],
                `${scene.id}.${l.id}.${choice.id} invalid unlockNodeId=${choice.unlockNodeId}`,
              ).toBeDefined();
            }
            if (choice.endingId) {
              expect(ENDINGS[choice.endingId]).toBeDefined();
            }
          }
        }
      }
    }
  });

  it('defines all 3 Chrono Path endings and resolves paths accurately', () => {
    const endingKeys = Object.keys(ENDINGS) as EndingId[];
    expect(endingKeys).toHaveLength(3);
    expect(endingKeys.sort()).toEqual(['ending_breaker', 'ending_preserver', 'ending_weaver']);

    const paths: ChronoPath[] = ['preserver', 'breaker', 'weaver'];
    for (const p of paths) {
      const ending = getEndingByPath(p);
      expect(ending.path).toBe(p);
      expect(ending.slides.length).toBeGreaterThanOrEqual(3);
      expect(ending.epilogueLines.length).toBeGreaterThanOrEqual(3);
      expect(TIMELINE_NODE_BY_ID[ending.unlockNodeId]).toBeDefined();
    }

    expect(resolveEndingId({ preserver: 10, breaker: 2, weaver: 3 })).toBe('ending_preserver');
    expect(resolveEndingId({ preserver: 2, breaker: 9, weaver: 4 })).toBe('ending_breaker');
    expect(resolveEndingId({ preserver: 2, breaker: 3, weaver: 8 })).toBe('ending_weaver');
    expect(resolveEndingId({ preserver: 10, breaker: 0, weaver: 0 }, 'weaver')).toBe('ending_weaver');
  });
});

describe('src/data — Timeline eras & causal graph', () => {
  it('defines 7 ordered eras and 20 nodes with valid causal links', () => {
    expect(TIMELINE_ERAS).toHaveLength(7);
    const eraById = new Map(TIMELINE_ERAS.map((e) => [e.id, e]));
    expect(eraById.size).toBe(7);
    expect(TIMELINE_ERAS.map((e) => e.order)).toEqual([0, 1, 2, 3, 4, 5, 6]);

    expect(TIMELINE_NODES).toHaveLength(20);
    const nodeIds = new Set<string>();
    const chaptersCovered = new Set<ChapterId>();

    for (const node of TIMELINE_NODES) {
      expect(nodeIds.has(node.id), `duplicate node ${node.id}`).toBe(false);
      nodeIds.add(node.id);
      expect(TIMELINE_NODE_BY_ID[node.id]).toBe(node);

      const era = eraById.get(node.eraId);
      expect(era, `node ${node.id} invalid eraId=${node.eraId}`).toBeDefined();
      expect(node.eraIndex).toBe(era!.order);

      expect(node.x).toBeGreaterThanOrEqual(0);
      expect(node.x).toBeLessThanOrEqual(1);
      expect(node.y).toBeGreaterThanOrEqual(0);
      expect(node.y).toBeLessThanOrEqual(1);
      chaptersCovered.add(node.chapter);
    }

    expect(Array.from(chaptersCovered).sort()).toEqual([1, 2, 3, 4, 5]);

    for (const node of TIMELINE_NODES) {
      for (const targetId of node.connectedTo) {
        expect(
          TIMELINE_NODE_BY_ID[targetId],
          `node ${node.id} connectedTo missing ${targetId}`,
        ).toBeDefined();
        expect(targetId).not.toBe(node.id);
      }
      for (const causeId of node.causalLinks) {
        expect(
          TIMELINE_NODE_BY_ID[causeId],
          `node ${node.id} causalLinks missing ${causeId}`,
        ).toBeDefined();
        expect(causeId).not.toBe(node.id);
      }
    }

    for (const era of TIMELINE_ERAS) {
      const nodesInEra = getNodesByEra(era.order);
      expect(nodesInEra.length).toBeGreaterThan(0);
      for (const n of nodesInEra) {
        expect(n.eraId).toBe(era.id);
      }
    }
  });
});

describe('src/data — Relics, Bestiary, Upgrades, and Achievements', () => {
  it('defines 14 unique Chrono Relics with valid modifiers and lookup helpers', () => {
    expect(RELICS).toHaveLength(14);
    const ids = new Set<string>();
    for (const relic of RELICS) {
      expect(ids.has(relic.id)).toBe(false);
      ids.add(relic.id);
      expect(RELIC_BY_ID[relic.id]).toBe(relic);
      expect(getRelicById(relic.id)).toBe(relic);
      expect(['common', 'rare', 'mythic']).toContain(relic.rarity);
      expect(relic.cost).toBeGreaterThan(0);
      expect(Object.keys(relic.modifiers).length).toBeGreaterThan(0);
      expect(relic.passiveEffect.summary.length).toBeGreaterThan(0);
    }
  });

  it('defines 15 bestiary entries (10 enemy archetypes + 5 multi-phase bosses)', () => {
    expect(BESTIARY).toHaveLength(15);
    expect(ENEMY_ARCHETYPES).toHaveLength(10);
    expect(BOSS_ARCHETYPES).toHaveLength(5);

    const ids = new Set<string>();
    for (const entry of BESTIARY) {
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
      expect(BESTIARY_BY_ID[entry.id]).toBe(entry);
      expect(entry.maxHp).toBeGreaterThan(0);
      expect(entry.radius).toBeGreaterThan(0);
      expect(entry.shardReward).toBeGreaterThan(0);
      expect(entry.scoreValue).toBeGreaterThan(0);
    }

    for (const boss of BOSS_ARCHETYPES) {
      expect(boss.isBoss).toBe(true);
      expect(boss.phases).toBeDefined();
      const expectedPhaseCount = boss.id === 'solis' ? 3 : 2;
      expect(boss.phases!.length).toBe(expectedPhaseCount);
      for (let i = 1; i < boss.phases!.length; i++) {
        expect(boss.phases![i].hpThresholdRatio).toBeLessThan(boss.phases![i - 1].hpThresholdRatio);
      }
    }
  });

  it('defines 5 upgrade tracks x 5 tiers with strictly increasing costs and bonuses', () => {
    expect(UPGRADES).toHaveLength(5);
    const expectedIds: UpgradeTrackId[] = ['blade', 'plating', 'astrolabe', 'stasisLens', 'echoCore'];
    expect(UPGRADES.map((u) => u.id)).toEqual(expectedIds);

    for (const track of UPGRADES) {
      expect(UPGRADE_BY_ID[track.id]).toBe(track);
      expect(track.maxLevel).toBe(5);
      expect(track.tiers).toHaveLength(5);

      for (let i = 0; i < track.tiers.length; i++) {
        const tier = track.tiers[i];
        expect(tier.tier).toBe(i + 1);
        expect(tier.cost).toBeGreaterThan(0);
        expect(tier.bonusValue).toBeGreaterThan(0);
        if (i > 0) {
          expect(tier.cost).toBeGreaterThan(track.tiers[i - 1].cost);
          expect(tier.bonusValue).toBeGreaterThan(track.tiers[i - 1].bonusValue);
        }
        expect(getNextUpgradeTier(track.id, i)).toBe(tier);
      }

      expect(getNextUpgradeTier(track.id, 5)).toBeNull();
      expect(getUpgradeCumulativeBonus(track.id, 0)).toEqual({ primary: 0, secondary: 0 });
      const maxBonus = getUpgradeCumulativeBonus(track.id, 5);
      expect(maxBonus.primary).toBe(track.tiers[4].bonusValue);
      expect(maxBonus.secondary).toBe(track.tiers[4].secondaryBonusValue);
    }
  });

  it('defines 16 unique achievements with valid targets and rewards', () => {
    expect(ACHIEVEMENTS).toHaveLength(16);
    const ids = new Set<string>();
    for (const ach of ACHIEVEMENTS) {
      expect(ids.has(ach.id)).toBe(false);
      ids.add(ach.id);
      expect(ACHIEVEMENT_BY_ID[ach.id]).toBe(ach);
      expect(ach.targetValue).toBeGreaterThan(0);
      expect(ach.rewardShards).toBeGreaterThan(0);
      expect(ach.conditionKey.length).toBeGreaterThan(0);
      expect(['combat', 'story', 'chrono', 'mastery']).toContain(ach.category);
      expect(['bronze', 'silver', 'gold', 'solar']).toContain(ach.rarity);
    }
  });
});
