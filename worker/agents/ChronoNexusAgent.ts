import {
  Agent,
  callable,
  getCurrentAgent,
  type Connection,
  type ConnectionContext,
  type StreamingResponse,
} from 'agents';
import type {
  ActivePlayerPresence,
  ChronicleFeedItem,
  ChronoEchoInput,
  ChronoEchoRecord,
  ChronoNexusState,
  ChronoOracleContext,
  ChronoOracleResponse,
  ChronoRiftEvent,
  ChronoRiftModifierId,
  DailyLeaderboardEntry,
  DailyLeaderboardResponse,
  DailyRunResult,
  DailyRunSubmission,
  DailySunderingChallenge,
  LeaderboardEntry,
  LeaderboardSubmission,
  LiveRunResult,
  PresenceInput,
} from '../../src/types/api';
import type { BossId, ChapterId, ChronoPath, Grade } from '../../src/types/game';
import {
  isBossId,
  isChapterId,
  isChronoPath,
  isGrade,
  isPlainObject,
  sanitizeText,
  toSafeInt,
  validateLeaderboardSubmission,
} from '../shared/validation';

const LEADERBOARD_DO_NAME = 'leaderboard-global';
const MAX_ACTIVE_PLAYERS = 16;
const MAX_FEED_ITEMS = 12;
const MAX_ECHOES_PER_CHAPTER = 40;
const RIFT_DURATION_MS = 15 * 60 * 1000;

interface RiftTemplate {
  modifierId: ChronoRiftModifierId;
  title: string;
  subtitle: string;
  description: string;
  accentColor: string;
  chapterFocus: ChapterId;
  rewardBonusPct: number;
}

const RIFT_TEMPLATES: readonly RiftTemplate[] = [
  {
    modifierId: 'ember_surge',
    title: 'Ember Surge',
    subtitle: 'Foundry Crucible Overheat',
    description:
      'Crucible Cleave and 3rd-hit slashes ignite volatile embers; +20% Cinder Shard yield across Aethel-Vane.',
    accentColor: '#E04F2E',
    chapterFocus: 1,
    rewardBonusPct: 20,
  },
  {
    modifierId: 'stasis_echo',
    title: 'Harmonic Stasis',
    subtitle: 'Aqueduct Resonance Tide',
    description:
      'Frozen targets build kinetic charge faster inside Chrono Stasis; Shatter detonations ripple further.',
    accentColor: '#2E9E8F',
    chapterFocus: 2,
    rewardBonusPct: 15,
  },
  {
    modifierId: 'pendulum_haste',
    title: 'Pendulum Haste',
    subtitle: 'Obsidian Spire Acceleration',
    description:
      'Echo Rewind and Chrono Dash recover rapidly as the Spire gears race toward midnight.',
    accentColor: '#D99B26',
    chapterFocus: 3,
    rewardBonusPct: 20,
  },
  {
    modifierId: 'eclipse_bounty',
    title: 'Eclipse Bounty',
    subtitle: 'Observatory Alignment',
    description:
      'Deflecting projectiles with Timed Parry grants bonus Chrono and elevates score multipliers.',
    accentColor: '#F2B830',
    chapterFocus: 4,
    rewardBonusPct: 25,
  },
  {
    modifierId: 'verdigris_ward',
    title: 'Verdigris Ward',
    subtitle: 'Preserver Bastion Pulse',
    description:
      'Aegis barriers and perfect dodges fortify Kaelen against elite waves and boss shockwaves.',
    accentColor: '#3EB7A6',
    chapterFocus: 2,
    rewardBonusPct: 15,
  },
  {
    modifierId: 'zero_hour_frenzy',
    title: 'Zero Hour Frenzy',
    subtitle: '11:59:59 Temporal Convergence',
    description:
      'High-stakes convergence inside the Sanctum: faster combo escalation and +30% prestige score bonus.',
    accentColor: '#F5C754',
    chapterFocus: 5,
    rewardBonusPct: 30,
  },
];

interface DailyRunRow {
  id: string;
  date_key: string;
  player_name: string;
  score: number;
  time_ms: number;
  grade: string;
  chrono_path: string;
  relics_count: number;
  created_at: string;
  [key: string]: string | number | boolean | null;
}

interface EchoRow {
  id: string;
  chapter: number;
  x: number;
  y: number;
  player_name: string;
  message: string;
  chrono_path: string;
  created_at: string;
  [key: string]: string | number | boolean | null;
}

interface CountRow {
  total: number;
  [key: string]: string | number | boolean | null;
}

function getUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function hashDateKey(dateKey: string): number {
  let hash = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    hash ^= dateKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function buildChronoRiftEvent(index: number, nowMs = Date.now()): ChronoRiftEvent {
  const safeIdx = ((index % RIFT_TEMPLATES.length) + RIFT_TEMPLATES.length) % RIFT_TEMPLATES.length;
  const tpl = RIFT_TEMPLATES[safeIdx];
  const slot = Math.floor(nowMs / RIFT_DURATION_MS);
  const startedAt = new Date(slot * RIFT_DURATION_MS).toISOString();
  const endsAt = new Date((slot + 1) * RIFT_DURATION_MS).toISOString();

  return {
    id: `rift_${tpl.modifierId}_${slot}`,
    modifierId: tpl.modifierId,
    title: tpl.title,
    subtitle: tpl.subtitle,
    description: tpl.description,
    accentColor: tpl.accentColor,
    chapterFocus: tpl.chapterFocus,
    rewardBonusPct: tpl.rewardBonusPct,
    startedAt,
    endsAt,
    completions: 0,
  };
}

export function buildDailySundering(dateKey = getUtcDateKey()): DailySunderingChallenge {
  const seed = hashDateKey(`emberclock-daily-${dateKey}`);
  const chapter = ((seed % 5) + 1) as ChapterId;
  const tpl = RIFT_TEMPLATES[(seed >>> 4) % RIFT_TEMPLATES.length];
  const paths: readonly ChronoPath[] = ['preserver', 'breaker', 'weaver'];
  const recommendedPath = paths[(seed >>> 8) % paths.length];

  const chapterTitles: Record<ChapterId, string> = {
    1: 'Crucible of Vulkan-09',
    2: 'Tide-Clock Gauntlet',
    3: 'Pendulum Spire Ascent',
    4: 'Eclipse Core Breach',
    5: 'Zero Hour Reckoning',
  };

  const targetTimes: Record<ChapterId, number> = {
    1: 115_000,
    2: 130_000,
    3: 145_000,
    4: 160_000,
    5: 185_000,
  };

  return {
    dateKey,
    seed,
    title: `Daily Sundering: ${chapterTitles[chapter]}`,
    subtitle: `${tpl.title} • Seed #${(seed % 9000) + 1000}`,
    chapter,
    modifierId: tpl.modifierId,
    modifierLabel: tpl.title,
    targetTimeMs: targetTimes[chapter],
    bonusShards: 250 + chapter * 50,
    recommendedPath,
  };
}

interface BossTactics {
  name: string;
  headline: string;
  advice: string;
  relics: string[];
  steps: string[];
}

const BOSS_TACTICS: Record<BossId, BossTactics> = {
  vulkan: {
    name: 'Vulkan-09, The Kiln Warden',
    headline: 'Break the Kiln Core During Molten Windup',
    advice:
      'Vulkan-09 exposes his furnace core before radial slag slams. Drop Chrono Stasis while he winds up to trigger a Core-Interrupt, stack kinetic hits inside the amber dome, and let Shatter strip his armor plating.',
    relics: ['solar_lens', 'cinder_edge', 'stasis_siphon'],
    steps: [
      'Cast Chrono Stasis [Q] as Vulkan begins his furnace telegraph to interrupt and freeze his momentum.',
      'Hold Attack for a Crucible Cleave (0.45s) or finish a 3-hit combo inside Stasis to bank 1.35x Shatter damage.',
      'Use Chrono Dash across the shockwave ring—timing the first 0.14s triggers Perfect Chrono Dodge for +15 Chrono.',
    ],
  },
  maren: {
    name: 'Sister Maren, Tide-Clock Oracle',
    headline: 'Reflect Tide Rings & Rewind Out of Undertow',
    advice:
      'Sister Maren floods the aqueducts with oscillating projectile rings and Undertow Stasis pools. Timed Parry reflects her water-clock orbs at 2.5x damage, while Echo Rewind snaps you cleanly out of her Undertow freeze.',
    relics: ['eclipse_prism', 'parry_lightning', 'verdigris_aegis'],
    steps: [
      'Meet Maren’s outer tide rings with Timed Parry [K / Right-Click]—Eclipse Prism splits reflected bolts 3-way.',
      'If caught inside her Undertow Time-Freeze zone, trigger Echo Rewind [E] immediately to escape and leave an attacking clone.',
      'Chain Parry Riposte (1.1s guaranteed 2.0x crit window) right after deflecting her volley.',
    ],
  },
  vex: {
    name: 'Archon Vex, The Pendulum Knight',
    headline: 'Respect Crimson Counter-Stance & Punish Recovery',
    advice:
      'Archon Vex punishes blind aggression during his Crimson Counter-Stance and sweeps the Spire with crescent dashes. Bait his lunge, Perfect-Dodge or Parry the strike, then unleash a Riposte combo while his guard opens.',
    relics: ['pendulum_metronome', 'twin_escapement', 'parry_lightning'],
    steps: [
      'Hold fire when Vex raises his crimson counter blade—strike after his stance flashes out or shatter it with Stasis.',
      'Dash perpendicular to his pendulum corridor charge; Twin Escapement gives extra dashes for Phase 2 double-sweeps.',
      'Build Tempo stacks with Pendulum Metronome to turn every 4th strike into a guaranteed critical punish.',
    ],
  },
  eclipse_engine: {
    name: 'The Eclipse Engine',
    headline: 'Sever the Overclock Tether & Reflect Solar Volleys',
    advice:
      'In Phase 2, the Twin Chrono-Cores link via an Overclock Tether while firing rotating astrolabe volleys. Freeze the active core in Chrono Stasis, reflect crossfire orbs with Parry, and detonate Echo clones between both pylons.',
    relics: ['echo_detonator', 'eclipse_prism', 'clockwork_overdrive'],
    steps: [
      'Position near the centerline so Echo Rewind [E] leaves a clone pressuring one core while you flank the other.',
      'Deflect dense Observatory projectiles with Timed Parry to turn the Engine’s own bullet storm against its shield.',
      'Use Crucible Cleave (hold Attack) to crack shielded turret adds before they narrow your dodge lanes.',
    ],
  },
  solis: {
    name: 'Chronarch Solis, The Unwound God',
    headline: 'Survive Clockhand Lasers & Shatter the Zero Hour Crown',
    advice:
      'Chronarch Solis escalates through 3 celestial phases: sweeping solar arcs, Phase 2 Mirror Clones with center-arena Clockhand Lasers, and Phase 3 Zero Hour Time-Stop Shockwaves. Rotate between beams, bank Overdrive for Phase 3, and chain Parries into Riposte bursts.',
    relics: ['zero_hour_crown', 'hourglass_heart', 'clockwork_overdrive'],
    steps: [
      'In Phase 2, glide clockwise alongside Solis’s center Clockhand Lasers while cleaving Mirror Clones for free Chrono.',
      'Save Overdrive [R] and Echo Rewind [E] for Phase 3’s Zero Hour Time-Stop Shockwave to reposition without losing combo rank.',
      'Equip Hourglass Heart to defer burst damage into sand-bleed while Stasis Siphon heals you on Shatter detonations.',
    ],
  },
};

const PATH_INSIGHTS: Record<ChronoPath, string> = {
  preserver:
    'Preserver Path amplifies Stasis duration, defensive plating, and control—lean into Solar Lens + Verdigris Aegis + Stasis Siphon.',
  breaker:
    'Breaker Path maximizes blade fury, crit scaling, and ember burst—pair Cinder Edge + Pendulum Metronome + Clockwork Overdrive.',
  weaver:
    'Weaver Path accelerates Echo Rewind, Chrono regen, and temporal uptime—combine Loom Thread + Echo Detonator + Twin Escapement.',
};

function inferBossFromContext(context: ChronoOracleContext): BossId | null {
  if (context.bossId && isBossId(context.bossId)) {
    return context.bossId;
  }
  const q = (context.question ?? '').toLowerCase();
  if (q.includes('vulkan') || q.includes('kiln') || q.includes('foundry')) return 'vulkan';
  if (q.includes('maren') || q.includes('tide') || q.includes('aqueduct') || q.includes('undertow')) {
    return 'maren';
  }
  if (q.includes('vex') || q.includes('pendulum') || q.includes('spire')) return 'vex';
  if (q.includes('eclipse') || q.includes('observatory') || q.includes('tether')) {
    return 'eclipse_engine';
  }
  if (q.includes('solis') || q.includes('sanctum') || q.includes('zero hour') || q.includes('laser')) {
    return 'solis';
  }
  if (context.chapter && isChapterId(context.chapter)) {
    const byChapter: Record<ChapterId, BossId> = {
      1: 'vulkan',
      2: 'maren',
      3: 'vex',
      4: 'eclipse_engine',
      5: 'solis',
    };
    return byChapter[context.chapter];
  }
  return null;
}

export function generateChronoOracleAdvice(
  context: ChronoOracleContext,
  state: ChronoNexusState,
): ChronoOracleResponse {
  const path: ChronoPath = context.chronoPath && isChronoPath(context.chronoPath)
    ? context.chronoPath
    : 'weaver';
  const question = sanitizeText(context.question ?? '', 240);
  const lowerQ = question.toLowerCase();
  const bossId = inferBossFromContext(context);
  const equipped = Array.isArray(context.equippedRelics)
    ? context.equippedRelics.filter((r): r is string => typeof r === 'string').slice(0, 8)
    : [];

  if (lowerQ.includes('daily') || lowerQ.includes('rift') || lowerQ.includes('event')) {
    const { dailySundering, activeRift } = state;
    return {
      headline: `Active World Convergence: ${activeRift.title}`,
      advice: `The current Chrono-Rift is ${activeRift.title} (${activeRift.subtitle}, +${activeRift.rewardBonusPct}% bonus). Today’s Daily Sundering targets Chapter ${dailySundering.chapter} (${dailySundering.title}) with a par target of ${Math.round(dailySundering.targetTimeMs / 1000)}s and +${dailySundering.bonusShards} bonus Cinder Shards.`,
      recommendedRelics:
        dailySundering.recommendedPath === 'breaker'
          ? ['cinder_edge', 'pendulum_metronome', 'clockwork_overdrive']
          : dailySundering.recommendedPath === 'preserver'
            ? ['solar_lens', 'stasis_siphon', 'verdigris_aegis']
            : ['loom_thread', 'echo_detonator', 'twin_escapement'],
      tacticalSteps: [
        `Focus Chapter ${activeRift.chapterFocus} while ${activeRift.title} is active to maximize shard yield.`,
        `For today’s Daily Sundering, aim under ${Math.round(dailySundering.targetTimeMs / 1000)}s using aggressive dash-cancels.`,
        `Leave a Chrono-Echo near tough puzzle plates or boss gates so fellow Chrono-Smiths see your line.`,
      ],
      pathInsight: PATH_INSIGHTS[path],
      generatedAt: new Date().toISOString(),
    };
  }

  if (lowerQ.includes('puzzle') || lowerQ.includes('plate') || lowerQ.includes('gear') || lowerQ.includes('gate')) {
    return {
      headline: 'Temporal Puzzle Mastery Across Aethel-Vane',
      advice:
        'Every mechanism in the five chapters responds to your Astrolabe powers. Pressure plates can be held down by an Echo Clone while you cross the gate; spinning Chrono-Gears and Pendulums lock solidly when caught inside a Chrono Stasis bubble.',
      recommendedRelics: ['solar_lens', 'loom_thread', 'mainspring_coil'],
      tacticalSteps: [
        'Stand on a dual pressure plate for ~1.5s, step toward the second plate, and trigger Echo Rewind [E] so your Echo Clone holds the first plate.',
        'Cast Chrono Stasis [Q] directly onto spinning Chrono-Gears in Chapter 2 & 4 to lock open hydraulic gates.',
        'Freeze swinging Obsidian Pendulums in Stasis to cross corridors safely without burning dash charges.',
      ],
      pathInsight: PATH_INSIGHTS[path],
      generatedAt: new Date().toISOString(),
    };
  }

  if (lowerQ.includes('parry') || lowerQ.includes('dodge') || lowerQ.includes('combo') || lowerQ.includes('cleave')) {
    return {
      headline: 'SSS Zero Hour Combat Flow',
      advice:
        'Reaching SSS Zero Hour combo rank multiplies Chrono regen and score. Chain 3-hit combos with dash-cancels, hold Attack (0.45s) for Crucible Cleave to crack Shielded Sentinels and manually detonate frozen Stasis targets, and fish for Timed Parries to ignite the 1.1s Riposte crit window.',
      recommendedRelics: ['pendulum_metronome', 'parry_lightning', 'clockwork_overdrive'],
      tacticalSteps: [
        'Dash-cancel immediately after Hit 3 to stay mobile while keeping your combo timer ticking.',
        'Trigger Perfect Chrono Dodge in the first 0.14s of a dash through an attack for micro slow-mo, +15 Chrono, and 50% dash cooldown refund.',
        'After a Timed Parry, strike within 1.1s to unleash a guaranteed 2.0x Riposte critical hit.',
      ],
      pathInsight: PATH_INSIGHTS[path],
      generatedAt: new Date().toISOString(),
    };
  }

  if (bossId) {
    const tactics = BOSS_TACTICS[bossId];
    const missingRecommended = tactics.relics.filter((r) => !equipped.includes(r));
    const relicNote =
      equipped.length > 0 && missingRecommended.length === 0
        ? ' Your current relic loadout is already finely tuned for this duel!'
        : '';

    return {
      headline: `${tactics.name} — ${tactics.headline}`,
      advice: `${tactics.advice}${relicNote} Active Rift (${state.activeRift.title}) grants +${state.activeRift.rewardBonusPct}% bonus rewards on clears.`,
      recommendedRelics: tactics.relics,
      tacticalSteps: tactics.steps,
      pathInsight: PATH_INSIGHTS[path],
      generatedAt: new Date().toISOString(),
    };
  }

  return {
    headline: 'Chrono-Oracle Tactical Briefing',
    advice: `Welcome, ${sanitizeText(context.playerName ?? 'Chrono-Smith', 24) || 'Chrono-Smith'}. Aethel-Vane currently pulses under ${state.activeRift.title}. Balance Chrono Stasis [Q] kinetic shatters with Echo Rewind [E] clones, upgrade your Forge Anvil tracks between chapters, and ask me about any Boss (Vulkan, Maren, Vex, Eclipse Engine, Solis), Puzzle, or Daily Sundering.`,
    recommendedRelics:
      path === 'breaker'
        ? ['cinder_edge', 'clockwork_overdrive', 'pendulum_metronome']
        : path === 'preserver'
          ? ['solar_lens', 'stasis_siphon', 'hourglass_heart']
          : ['loom_thread', 'echo_detonator', 'twin_escapement'],
    tacticalSteps: [
      'Hold Attack (0.45s) to unleash Crucible Cleave—shatters Sentinel shields and detonates frozen Stasis targets early.',
      'Parry incoming projectiles to send them back at 2.5x damage and trigger a guaranteed 2.0x Riposte strike.',
      `Check today’s Daily Sundering (${state.dailySundering.title}) for +${state.dailySundering.bonusShards} Cinder Shards.`,
    ],
    pathInsight: PATH_INSIGHTS[path],
    generatedAt: new Date().toISOString(),
  };
}

export class ChronoNexusAgent extends Agent<Env, ChronoNexusState> {
  initialState: ChronoNexusState = {
    version: 2,
    onlineCount: 0,
    activePlayers: [],
    activeRift: buildChronoRiftEvent(0),
    dailySundering: buildDailySundering(),
    worldAlignment: {
      preserver: 0,
      breaker: 0,
      weaver: 0,
    },
    recentFeed: [],
    totalLiveRuns: 0,
    topScore: 0,
    fastestClearMs: null,
    updatedAt: new Date().toISOString(),
  };

  validateStateChange(_nextState: ChronoNexusState, source: Connection | 'server'): void {
    if (source !== 'server') {
      throw new Error('ChronoNexusAgent state is server-authoritative and read-only to clients.');
    }
  }

  async onStart(): Promise<void> {
    this.sql`
      CREATE TABLE IF NOT EXISTS daily_sundering_runs (
        id TEXT PRIMARY KEY,
        date_key TEXT NOT NULL,
        player_name TEXT NOT NULL,
        score INTEGER NOT NULL,
        time_ms INTEGER NOT NULL,
        grade TEXT NOT NULL,
        chrono_path TEXT NOT NULL,
        relics_count INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )
    `;
    this.sql`
      CREATE INDEX IF NOT EXISTS idx_daily_runs_date_score
        ON daily_sundering_runs (date_key, score DESC, time_ms ASC)
    `;
    this.sql`
      CREATE TABLE IF NOT EXISTS chrono_echoes (
        id TEXT PRIMARY KEY,
        chapter INTEGER NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        player_name TEXT NOT NULL,
        message TEXT NOT NULL,
        chrono_path TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `;
    this.sql`
      CREATE INDEX IF NOT EXISTS idx_chrono_echoes_chapter_created
        ON chrono_echoes (chapter, created_at DESC)
    `;

    // Idempotent Agents SDK schedules (safe on every DO wake)
    try {
      await this.schedule('0 0 * * *', 'rotateDailySundering');
      await this.scheduleEvery(900, 'tickChronoRift');
    } catch {
      // Ignore if running in minimal unit test shim without alarm storage
    }

    const todayKey = getUtcDateKey();
    const liveConnections = this.countLiveConnections();
    const current = this.state;

    if (
      current.dailySundering.dateKey !== todayKey ||
      current.onlineCount !== liveConnections ||
      Date.parse(current.activeRift.endsAt) <= Date.now()
    ) {
      const nextRift =
        Date.parse(current.activeRift.endsAt) <= Date.now()
          ? buildChronoRiftEvent(Math.floor(Date.now() / RIFT_DURATION_MS))
          : current.activeRift;
      this.setState({
        ...current,
        onlineCount: liveConnections,
        dailySundering:
          current.dailySundering.dateKey !== todayKey
            ? buildDailySundering(todayKey)
            : current.dailySundering,
        activeRift: nextRift,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  onRequest(_request: Request): Response {
    return Response.json(
      {
        ok: true,
        agent: 'ChronoNexusAgent',
        instance: 'aethel-vane',
        state: this.state,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }

  onConnect(_connection: Connection, _ctx: ConnectionContext): void {
    const onlineCount = this.countLiveConnections();
    this.setState({
      ...this.state,
      onlineCount,
      updatedAt: new Date().toISOString(),
    });
  }

  onClose(connection: Connection): void {
    const onlineCount = Math.max(
      0,
      Array.from(this.getConnections()).filter((c) => c.id !== connection.id).length,
    );
    const activePlayers = this.state.activePlayers.filter((p) => p.id !== connection.id);
    this.setState({
      ...this.state,
      onlineCount,
      activePlayers,
      updatedAt: new Date().toISOString(),
    });
  }

  async tickChronoRift(): Promise<void> {
    const currentIdx = RIFT_TEMPLATES.findIndex(
      (t) => t.modifierId === this.state.activeRift.modifierId,
    );
    const nextRift = buildChronoRiftEvent(currentIdx + 1, Date.now());
    const feedItem: ChronicleFeedItem = {
      id: crypto.randomUUID(),
      kind: 'rift',
      playerName: 'Aethel-Vane',
      summary: `Chrono-Rift shifted to ${nextRift.title} (+${nextRift.rewardBonusPct}% bonus)`,
      chronoPath: 'weaver',
      chapter: nextRift.chapterFocus,
      createdAt: new Date().toISOString(),
    };
    this.setState({
      ...this.state,
      activeRift: nextRift,
      recentFeed: [feedItem, ...this.state.recentFeed].slice(0, MAX_FEED_ITEMS),
      updatedAt: new Date().toISOString(),
    });
  }

  async rotateDailySundering(): Promise<void> {
    const dailySundering = buildDailySundering(getUtcDateKey());
    this.setState({
      ...this.state,
      dailySundering,
      updatedAt: new Date().toISOString(),
    });
  }

  @callable()
  announcePresence(input: PresenceInput): ActivePlayerPresence {
    if (!isPlainObject(input)) {
      throw new Error('Presence input must be an object.');
    }

    const playerName =
      typeof input.playerName === 'string'
        ? sanitizeText(input.playerName, 24) || 'Chrono-Smith'
        : 'Chrono-Smith';
    const chapter: ChapterId = isChapterId(input.chapter) ? input.chapter : 1;
    const chronoPath: ChronoPath = isChronoPath(input.chronoPath) ? input.chronoPath : 'weaver';
    const mode =
      typeof input.mode === 'string' ? sanitizeText(input.mode, 24) || 'playing' : 'playing';

    const ctx = getCurrentAgent();
    const connId = ctx.connection?.id ?? `anon_${playerName.toLowerCase()}`;
    const entry: ActivePlayerPresence = {
      id: connId,
      playerName,
      chapter,
      mode,
      chronoPath,
      updatedAt: new Date().toISOString(),
    };

    const filtered = this.state.activePlayers.filter((p) => p.id !== connId);
    const activePlayers = [entry, ...filtered].slice(0, MAX_ACTIVE_PLAYERS);
    const onlineCount = Math.max(this.countLiveConnections(), activePlayers.length);

    this.setState({
      ...this.state,
      onlineCount,
      activePlayers,
      updatedAt: entry.updatedAt,
    });

    return entry;
  }

  @callable()
  async recordLiveRun(submission: LeaderboardSubmission): Promise<LiveRunResult> {
    const validated = validateLeaderboardSubmission(submission);
    if (!validated.ok) {
      throw new Error(`Invalid run submission: ${validated.details.join('; ')}`);
    }

    let entry: LeaderboardEntry;
    if (this.env && this.env.EMBERCLOCK_STORE) {
      const storeStub = this.env.EMBERCLOCK_STORE.getByName(LEADERBOARD_DO_NAME);
      entry = await storeStub.submitLeaderboardRun(validated.value);
    } else {
      entry = {
        id: crypto.randomUUID(),
        rank: 1,
        ...validated.value,
        createdAt: new Date().toISOString(),
      };
    }

    this.applyRunToWorldState(entry);

    return {
      ok: true,
      entry,
      worldAlignment: this.state.worldAlignment,
      totalLiveRuns: this.state.totalLiveRuns,
    };
  }

  async ingestExternalRun(entry: LeaderboardEntry): Promise<void> {
    this.applyRunToWorldState(entry);
  }

  @callable()
  submitDailyRun(input: DailyRunSubmission): DailyRunResult {
    if (!isPlainObject(input)) {
      throw new Error('Daily run submission must be an object.');
    }

    const playerName =
      typeof input.playerName === 'string' ? sanitizeText(input.playerName, 24) : '';
    if (playerName.length < 1) {
      throw new Error('playerName is required.');
    }

    const score = toSafeInt(input.score, -1, 0, 10_000_000);
    const timeMs = toSafeInt(input.timeMs, -1, 1_000, 86_400_000);
    const relicsCount = toSafeInt(input.relicsCount, 0, 0, 50);
    const grade: Grade = isGrade(input.grade) ? input.grade : 'C';
    const chronoPath: ChronoPath = isChronoPath(input.chronoPath) ? input.chronoPath : 'weaver';

    const todayKey = getUtcDateKey();
    const dateKey =
      typeof input.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.dateKey)
        ? input.dateKey
        : todayKey;

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    this.sql`
      INSERT INTO daily_sundering_runs (
        id, date_key, player_name, score, time_ms, grade, chrono_path, relics_count, created_at
      ) VALUES (
        ${id}, ${dateKey}, ${playerName}, ${score}, ${timeMs}, ${grade}, ${chronoPath}, ${relicsCount}, ${createdAt}
      )
    `;

    const rankRows = this.sql<CountRow>`
      SELECT COUNT(*) AS total
      FROM daily_sundering_runs
      WHERE date_key = ${dateKey}
        AND (
          score > ${score}
          OR (score = ${score} AND time_ms < ${timeMs})
          OR (score = ${score} AND time_ms = ${timeMs} AND created_at < ${createdAt})
        )
    `;
    const rank = (rankRows[0]?.total ?? 0) + 1;

    const totalRows = this.sql<CountRow>`
      SELECT COUNT(*) AS total FROM daily_sundering_runs WHERE date_key = ${dateKey}
    `;
    const totalToday = totalRows[0]?.total ?? 1;

    const entry: DailyLeaderboardEntry = {
      id,
      rank,
      dateKey,
      playerName,
      score,
      timeMs,
      grade,
      chronoPath,
      relicsCount,
      createdAt,
    };

    const feedItem: ChronicleFeedItem = {
      id: crypto.randomUUID(),
      kind: 'daily',
      playerName,
      summary: `Cleared Daily Sundering (${grade}, ${score.toLocaleString()} pts, Rank #${rank})`,
      chronoPath,
      score,
      grade,
      chapter: this.state.dailySundering.chapter,
      createdAt,
    };

    const nextAlignment: Record<ChronoPath, number> = {
      ...this.state.worldAlignment,
      [chronoPath]: this.state.worldAlignment[chronoPath] + 1,
    };

    this.setState({
      ...this.state,
      worldAlignment: nextAlignment,
      activeRift: {
        ...this.state.activeRift,
        completions: this.state.activeRift.completions + 1,
      },
      recentFeed: [feedItem, ...this.state.recentFeed].slice(0, MAX_FEED_ITEMS),
      updatedAt: createdAt,
    });

    return {
      ok: true,
      entry,
      totalToday,
    };
  }

  @callable()
  getDailyLeaderboard(dateKey?: string, limit = 25): DailyLeaderboardResponse {
    const resolvedDate =
      typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
        ? dateKey
        : getUtcDateKey();
    const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);

    const rows = this.sql<DailyRunRow>`
      SELECT id, date_key, player_name, score, time_ms, grade, chrono_path, relics_count, created_at
      FROM daily_sundering_runs
      WHERE date_key = ${resolvedDate}
      ORDER BY score DESC, time_ms ASC, created_at ASC
      LIMIT ${clampedLimit}
    `;

    const countRows = this.sql<CountRow>`
      SELECT COUNT(*) AS total FROM daily_sundering_runs WHERE date_key = ${resolvedDate}
    `;
    const total = countRows[0]?.total ?? 0;

    const entries: DailyLeaderboardEntry[] = rows.map((row, idx) => ({
      id: row.id,
      rank: idx + 1,
      dateKey: row.date_key,
      playerName: row.player_name,
      score: row.score,
      timeMs: row.time_ms,
      grade: isGrade(row.grade) ? row.grade : 'C',
      chronoPath: isChronoPath(row.chrono_path) ? row.chrono_path : 'weaver',
      relicsCount: row.relics_count,
      createdAt: row.created_at,
    }));

    return {
      ok: true,
      dateKey: resolvedDate,
      challenge:
        resolvedDate === this.state.dailySundering.dateKey
          ? this.state.dailySundering
          : buildDailySundering(resolvedDate),
      entries,
      total,
    };
  }

  @callable()
  leaveChronoEcho(input: ChronoEchoInput): ChronoEchoRecord {
    if (!isPlainObject(input)) {
      throw new Error('Chrono Echo input must be an object.');
    }

    if (!isChapterId(input.chapter)) {
      throw new Error('chapter must be an integer between 1 and 5.');
    }

    const playerName =
      typeof input.playerName === 'string'
        ? sanitizeText(input.playerName, 24) || 'Chrono-Smith'
        : 'Chrono-Smith';
    const message = typeof input.message === 'string' ? sanitizeText(input.message, 120) : '';
    if (message.length < 1) {
      throw new Error('Chrono Echo message must be 1-120 characters.');
    }

    const chronoPath: ChronoPath = isChronoPath(input.chronoPath) ? input.chronoPath : 'weaver';
    const rawX = typeof input.x === 'number' && Number.isFinite(input.x) ? input.x : 800;
    const rawY = typeof input.y === 'number' && Number.isFinite(input.y) ? input.y : 500;
    const x = Math.round(Math.min(Math.max(rawX, 0), 1600));
    const y = Math.round(Math.min(Math.max(rawY, 0), 1000));

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    this.sql`
      INSERT INTO chrono_echoes (id, chapter, x, y, player_name, message, chrono_path, created_at)
      VALUES (${id}, ${input.chapter}, ${x}, ${y}, ${playerName}, ${message}, ${chronoPath}, ${createdAt})
    `;

    // Prune oldest echoes beyond cap per chapter
    this.sql`
      DELETE FROM chrono_echoes
      WHERE chapter = ${input.chapter}
        AND id NOT IN (
          SELECT id FROM chrono_echoes
          WHERE chapter = ${input.chapter}
          ORDER BY created_at DESC
          LIMIT ${MAX_ECHOES_PER_CHAPTER}
        )
    `;

    const record: ChronoEchoRecord = {
      id,
      chapter: input.chapter,
      x,
      y,
      playerName,
      message,
      chronoPath,
      createdAt,
    };

    const feedItem: ChronicleFeedItem = {
      id: crypto.randomUUID(),
      kind: 'echo',
      playerName,
      summary: `Ch.${input.chapter} Echo: "${message}"`,
      chronoPath,
      chapter: input.chapter,
      createdAt,
    };

    this.setState({
      ...this.state,
      recentFeed: [feedItem, ...this.state.recentFeed].slice(0, MAX_FEED_ITEMS),
      updatedAt: createdAt,
    });

    return record;
  }

  @callable()
  getChapterEchoes(chapter: ChapterId, limit = 12): ChronoEchoRecord[] {
    if (!isChapterId(chapter)) {
      return [];
    }
    const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), 30);
    const rows = this.sql<EchoRow>`
      SELECT id, chapter, x, y, player_name, message, chrono_path, created_at
      FROM chrono_echoes
      WHERE chapter = ${chapter}
      ORDER BY created_at DESC
      LIMIT ${clampedLimit}
    `;

    return rows.map((row) => ({
      id: row.id,
      chapter: isChapterId(row.chapter) ? row.chapter : chapter,
      x: row.x,
      y: row.y,
      playerName: row.player_name,
      message: row.message,
      chronoPath: isChronoPath(row.chrono_path) ? row.chrono_path : 'weaver',
      createdAt: row.created_at,
    }));
  }

  @callable()
  consultChronoOracle(context: ChronoOracleContext = {}): ChronoOracleResponse {
    return generateChronoOracleAdvice(context, this.state);
  }

  @callable({ streaming: true })
  async streamChronoOracle(
    stream: StreamingResponse,
    context: ChronoOracleContext = {},
  ): Promise<void> {
    try {
      const response = generateChronoOracleAdvice(context, this.state);
      const segments: string[] = [
        `${response.headline}\n\n`,
        `${response.advice}\n\n`,
        `Recommended Relics: ${response.recommendedRelics.join(', ')}\n`,
        ...response.tacticalSteps.map((step, i) => `${i + 1}. ${step}\n`),
        `\n${response.pathInsight}`,
      ];

      for (const segment of segments) {
        if (stream.isClosed) {
          return;
        }
        stream.send(segment);
      }

      stream.end(response);
    } catch (error) {
      stream.error(error instanceof Error ? error.message : 'Chrono-Oracle stream failed');
    }
  }

  private countLiveConnections(): number {
    try {
      return Array.from(this.getConnections()).length;
    } catch {
      return 0;
    }
  }

  private applyRunToWorldState(entry: LeaderboardEntry): void {
    const now = new Date().toISOString();
    const nextAlignment: Record<ChronoPath, number> = {
      ...this.state.worldAlignment,
      [entry.chronoPath]: this.state.worldAlignment[entry.chronoPath] + 1,
    };

    const modeLabel =
      entry.mode === 'boss_rush'
        ? 'Boss Rush'
        : entry.mode === 'speedrun'
          ? 'Speedrun'
          : 'Campaign';

    const rankTag = entry.rank !== undefined ? ` • Rank #${entry.rank}` : '';
    const feedItem: ChronicleFeedItem = {
      id: crypto.randomUUID(),
      kind: 'run',
      playerName: entry.playerName,
      summary: `${modeLabel} ${entry.grade}-Rank (${entry.score.toLocaleString()} pts${rankTag})`,
      chronoPath: entry.chronoPath,
      score: entry.score,
      grade: entry.grade,
      createdAt: entry.createdAt,
    };

    const fastestClearMs =
      this.state.fastestClearMs === null
        ? entry.timeMs
        : Math.min(this.state.fastestClearMs, entry.timeMs);

    this.setState({
      ...this.state,
      worldAlignment: nextAlignment,
      totalLiveRuns: this.state.totalLiveRuns + 1,
      topScore: Math.max(this.state.topScore, entry.score),
      fastestClearMs,
      activeRift: {
        ...this.state.activeRift,
        completions: this.state.activeRift.completions + 1,
      },
      recentFeed: [feedItem, ...this.state.recentFeed].slice(0, MAX_FEED_ITEMS),
      updatedAt: now,
    });
  }
}
