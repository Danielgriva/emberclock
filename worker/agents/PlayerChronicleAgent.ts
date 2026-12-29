import { Agent, callable, type Connection, type ConnectionContext } from 'agents';
import type {
  BuildPresetInput,
  BuildPresetRecord,
  LatestSaveResult,
  PersonalRunRecord,
  PlayerChronicleState,
  RestoreRevisionResult,
  SaveRevisionSummary,
  SaveSyncResult,
} from '../../src/types/api';
import type { ChronoPath, Grade, RunSummary, SaveSlotData } from '../../src/types/game';
import {
  isChapterId,
  isChronoPath,
  isGrade,
  isLeaderboardMode,
  isPlainObject,
  normalizeSaveSlotObject,
  sanitizeText,
  SYNC_CODE_REGEX,
  toSafeInt,
  toSafeStringArray,
} from '../shared/validation';

const MAX_REVISIONS = 20;
const MAX_PRESETS = 8;
const MAX_PERSONAL_RUNS = 30;

interface RevisionRow {
  id: string;
  note: string;
  player_name: string;
  current_chapter: number;
  chrono_path: string;
  ember_shards: number;
  best_score: number;
  save_json: string;
  created_at: string;
  [key: string]: string | number | boolean | null;
}

interface PresetRow {
  id: string;
  name: string;
  chrono_path: string;
  relics_json: string;
  notes: string;
  updated_at: string;
  [key: string]: string | number | boolean | null;
}

interface PersonalRunRow {
  id: string;
  mode: string;
  victory: number;
  score: number;
  time_ms: number;
  grade: string;
  ending: string;
  chrono_path: string;
  chapters_cleared: number;
  bosses_defeated: number;
  max_combo: number;
  perfect_parries: number;
  completed_at: string;
  [key: string]: string | number | boolean | null;
}

interface CountRow {
  total: number;
  [key: string]: string | number | boolean | null;
}

export class PlayerChronicleAgent extends Agent<Env, PlayerChronicleState> {
  initialState: PlayerChronicleState = {
    syncCode: '',
    playerName: 'Kaelen',
    currentChapter: 1,
    chronoPath: 'weaver',
    emberShards: 0,
    chronoCores: 0,
    bestScore: 0,
    revisionCount: 0,
    connectedDevices: 0,
    lastSyncedAt: null,
  };

  validateStateChange(_nextState: PlayerChronicleState, source: Connection | 'server'): void {
    if (source !== 'server') {
      throw new Error('PlayerChronicleAgent state is server-authoritative and read-only to clients.');
    }
  }

  async onStart(): Promise<void> {
    this.sql`
      CREATE TABLE IF NOT EXISTS save_revisions (
        id TEXT PRIMARY KEY,
        note TEXT NOT NULL,
        player_name TEXT NOT NULL,
        current_chapter INTEGER NOT NULL,
        chrono_path TEXT NOT NULL,
        ember_shards INTEGER NOT NULL,
        best_score INTEGER NOT NULL,
        save_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `;
    this.sql`
      CREATE INDEX IF NOT EXISTS idx_revisions_created
        ON save_revisions (created_at DESC)
    `;
    this.sql`
      CREATE TABLE IF NOT EXISTS build_presets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        chrono_path TEXT NOT NULL,
        relics_json TEXT NOT NULL,
        notes TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `;
    this.sql`
      CREATE TABLE IF NOT EXISTS personal_runs (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        victory INTEGER NOT NULL,
        score INTEGER NOT NULL,
        time_ms INTEGER NOT NULL,
        grade TEXT NOT NULL,
        ending TEXT NOT NULL,
        chrono_path TEXT NOT NULL,
        chapters_cleared INTEGER NOT NULL,
        bosses_defeated INTEGER NOT NULL,
        max_combo INTEGER NOT NULL,
        perfect_parries INTEGER NOT NULL,
        completed_at TEXT NOT NULL
      )
    `;

    const code = this.resolveSyncCode();
    const revRows = this.sql<CountRow>`SELECT COUNT(*) AS total FROM save_revisions`;
    const revisionCount = revRows[0]?.total ?? 0;
    const connectedDevices = this.countLiveConnections();

    if (
      this.state.syncCode !== code ||
      this.state.revisionCount !== revisionCount ||
      this.state.connectedDevices !== connectedDevices
    ) {
      this.setState({
        ...this.state,
        syncCode: code,
        revisionCount,
        connectedDevices,
      });
    }
  }

  onRequest(_request: Request): Response {
    return Response.json(
      {
        ok: true,
        agent: 'PlayerChronicleAgent',
        syncCode: this.resolveSyncCode(),
        state: this.state,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }

  onConnect(_connection: Connection, _ctx: ConnectionContext): void {
    this.setState({
      ...this.state,
      syncCode: this.resolveSyncCode(),
      connectedDevices: this.countLiveConnections(),
    });
  }

  onClose(connection: Connection): void {
    const remaining = Math.max(
      0,
      Array.from(this.getConnections()).filter((c) => c.id !== connection.id).length,
    );
    this.setState({
      ...this.state,
      connectedDevices: remaining,
    });
  }

  @callable()
  async syncSaveSlot(save: SaveSlotData, note = 'Cloud Sync'): Promise<SaveSyncResult> {
    if (!isPlainObject(save)) {
      throw new Error('Save payload must be a valid SaveSlotData object.');
    }

    const code = this.resolveSyncCode();
    const parsed = normalizeSaveSlotObject(save, code || undefined);
    if (!parsed.ok) {
      throw new Error(`Invalid save payload: ${parsed.details.join('; ')}`);
    }

    const cleanNote = sanitizeText(note, 64) || 'Cloud Sync';
    const createdAt = new Date().toISOString();
    const normalizedSave: SaveSlotData = {
      ...parsed.save,
      syncCode: code || parsed.save.syncCode,
      updatedAt: createdAt,
    };

    const id = crypto.randomUUID();
    const saveJson = JSON.stringify(normalizedSave);

    this.sql`
      INSERT INTO save_revisions (
        id, note, player_name, current_chapter, chrono_path, ember_shards, best_score, save_json, created_at
      ) VALUES (
        ${id},
        ${cleanNote},
        ${normalizedSave.playerName},
        ${normalizedSave.currentChapter},
        ${normalizedSave.chronoPath},
        ${normalizedSave.emberShards},
        ${normalizedSave.bestScore},
        ${saveJson},
        ${createdAt}
      )
    `;

    // Keep latest MAX_REVISIONS snapshots
    this.sql`
      DELETE FROM save_revisions
      WHERE id NOT IN (
        SELECT id FROM save_revisions
        ORDER BY created_at DESC
        LIMIT ${MAX_REVISIONS}
      )
    `;

    // Mirror to legacy EmberclockStore so REST GET /api/save/:code stays 100% consistent
    await this.mirrorToLegacyStore(code, normalizedSave);

    const revRows = this.sql<CountRow>`SELECT COUNT(*) AS total FROM save_revisions`;
    const revisionCount = revRows[0]?.total ?? 1;

    this.setState({
      ...this.state,
      syncCode: code,
      playerName: normalizedSave.playerName,
      currentChapter: normalizedSave.currentChapter,
      chronoPath: normalizedSave.chronoPath,
      emberShards: normalizedSave.emberShards,
      chronoCores: normalizedSave.chronoCores,
      bestScore: Math.max(this.state.bestScore, normalizedSave.bestScore),
      revisionCount,
      connectedDevices: this.countLiveConnections(),
      lastSyncedAt: createdAt,
    });

    const revision: SaveRevisionSummary = {
      id,
      note: cleanNote,
      playerName: normalizedSave.playerName,
      currentChapter: normalizedSave.currentChapter,
      chronoPath: normalizedSave.chronoPath,
      emberShards: normalizedSave.emberShards,
      bestScore: normalizedSave.bestScore,
      createdAt,
    };

    return {
      ok: true,
      revision,
      save: normalizedSave,
    };
  }

  @callable()
  async getLatestSave(): Promise<LatestSaveResult> {
    const rows = this.sql<RevisionRow>`
      SELECT id, note, player_name, current_chapter, chrono_path, ember_shards, best_score, save_json, created_at
      FROM save_revisions
      ORDER BY created_at DESC
      LIMIT 1
    `;

    const latest = rows[0];
    if (latest) {
      const parsed = this.safeParseSave(latest.save_json);
      if (parsed) {
        return {
          ok: true,
          save: parsed,
          updatedAt: latest.created_at,
        };
      }
    }

    // Fallback to legacy EmberclockStore if synced previously via REST /api/save
    const code = this.resolveSyncCode();
    if (code && this.env && this.env.EMBERCLOCK_STORE) {
      try {
        const legacyStub = this.env.EMBERCLOCK_STORE.getByName(`save:${code}`);
        const legacy = await legacyStub.getCloudSave(code);
        if (legacy) {
          return {
            ok: true,
            save: legacy.save,
            updatedAt: legacy.updatedAt,
          };
        }
      } catch {
        // Ignore fallback lookup error
      }
    }

    return {
      ok: true,
      save: null,
      updatedAt: null,
    };
  }

  @callable()
  listRevisions(limit = MAX_REVISIONS): SaveRevisionSummary[] {
    const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), MAX_REVISIONS);
    const rows = this.sql<RevisionRow>`
      SELECT id, note, player_name, current_chapter, chrono_path, ember_shards, best_score, save_json, created_at
      FROM save_revisions
      ORDER BY created_at DESC
      LIMIT ${clampedLimit}
    `;

    return rows.map((row) => ({
      id: row.id,
      note: row.note,
      playerName: row.player_name,
      currentChapter: isChapterId(row.current_chapter) ? row.current_chapter : 1,
      chronoPath: isChronoPath(row.chrono_path) ? row.chrono_path : 'weaver',
      emberShards: row.ember_shards,
      bestScore: row.best_score,
      createdAt: row.created_at,
    }));
  }

  @callable()
  async restoreRevision(revisionId: string): Promise<RestoreRevisionResult> {
    if (typeof revisionId !== 'string' || revisionId.trim().length < 1) {
      return { ok: false, error: 'revisionId is required.' };
    }

    const rows = this.sql<RevisionRow>`
      SELECT id, note, player_name, current_chapter, chrono_path, ember_shards, best_score, save_json, created_at
      FROM save_revisions
      WHERE id = ${revisionId.trim()}
      LIMIT 1
    `;

    const row = rows[0];
    if (!row) {
      return { ok: false, error: 'Save revision not found.' };
    }

    const parsedSave = this.safeParseSave(row.save_json);
    if (!parsedSave) {
      return { ok: false, error: 'Stored save revision data is corrupted.' };
    }

    const synced = await this.syncSaveSlot(
      parsedSave,
      `Restored (${sanitizeText(row.note, 36)})`,
    );

    return {
      ok: true,
      save: synced.save,
      revision: synced.revision,
    };
  }

  @callable()
  saveBuildPreset(preset: BuildPresetInput): BuildPresetRecord {
    if (!isPlainObject(preset)) {
      throw new Error('Build preset must be an object.');
    }

    const name = typeof preset.name === 'string' ? sanitizeText(preset.name, 32) : '';
    if (name.length < 1) {
      throw new Error('Build preset name is required (1-32 characters).');
    }

    const chronoPath: ChronoPath = isChronoPath(preset.chronoPath) ? preset.chronoPath : 'weaver';
    const equippedRelics = toSafeStringArray(preset.equippedRelics, 4, 48);
    const notes = typeof preset.notes === 'string' ? sanitizeText(preset.notes, 120) : '';
    const updatedAt = new Date().toISOString();
    const id =
      typeof preset.id === 'string' && sanitizeText(preset.id, 48).length > 0
        ? sanitizeText(preset.id, 48)
        : crypto.randomUUID();

    this.sql`
      INSERT INTO build_presets (id, name, chrono_path, relics_json, notes, updated_at)
      VALUES (${id}, ${name}, ${chronoPath}, ${JSON.stringify(equippedRelics)}, ${notes}, ${updatedAt})
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        chrono_path = excluded.chrono_path,
        relics_json = excluded.relics_json,
        notes = excluded.notes,
        updated_at = excluded.updated_at
    `;

    // Enforce cap of MAX_PRESETS
    this.sql`
      DELETE FROM build_presets
      WHERE id NOT IN (
        SELECT id FROM build_presets
        ORDER BY updated_at DESC
        LIMIT ${MAX_PRESETS}
      )
    `;

    return {
      id,
      name,
      chronoPath,
      equippedRelics,
      notes,
      updatedAt,
    };
  }

  @callable()
  listBuildPresets(): BuildPresetRecord[] {
    const rows = this.sql<PresetRow>`
      SELECT id, name, chrono_path, relics_json, notes, updated_at
      FROM build_presets
      ORDER BY updated_at DESC
      LIMIT ${MAX_PRESETS}
    `;

    return rows.map((row) => {
      let relics: string[] = [];
      try {
        relics = toSafeStringArray(JSON.parse(row.relics_json), 4, 48);
      } catch {
        relics = [];
      }
      return {
        id: row.id,
        name: row.name,
        chronoPath: isChronoPath(row.chrono_path) ? row.chrono_path : 'weaver',
        equippedRelics: relics,
        notes: row.notes,
        updatedAt: row.updated_at,
      };
    });
  }

  @callable()
  deleteBuildPreset(id: string): { ok: true; deleted: boolean } {
    if (typeof id !== 'string' || id.trim().length < 1) {
      return { ok: true, deleted: false };
    }
    const cleanId = id.trim();
    const existing = this.sql<CountRow>`
      SELECT COUNT(*) AS total FROM build_presets WHERE id = ${cleanId}
    `;
    if ((existing[0]?.total ?? 0) === 0) {
      return { ok: true, deleted: false };
    }
    this.sql`DELETE FROM build_presets WHERE id = ${cleanId}`;
    return { ok: true, deleted: true };
  }

  @callable()
  recordPersonalRun(summary: RunSummary): PersonalRunRecord {
    if (!isPlainObject(summary)) {
      throw new Error('Run summary must be an object.');
    }

    const mode = isLeaderboardMode(summary.mode) ? summary.mode : 'campaign';
    const victory = Boolean(summary.victory);
    const score = toSafeInt(summary.score, 0, 0, 10_000_000);
    const timeMs = toSafeInt(summary.timeMs, 1_000, 1_000, 86_400_000);
    const grade: Grade = isGrade(summary.grade) ? summary.grade : 'C';
    const ending =
      typeof summary.ending === 'string'
        ? sanitizeText(summary.ending, 64) || 'ending_weaver'
        : 'ending_weaver';
    const chronoPath: ChronoPath = isChronoPath(summary.chronoPath) ? summary.chronoPath : 'weaver';
    const chaptersCleared = toSafeInt(summary.chaptersCleared, 0, 0, 5);
    const bossesDefeated = toSafeInt(summary.bossesDefeated, 0, 0, 5);
    const maxCombo = toSafeInt(summary.maxCombo, 0, 0, 99_999);
    const perfectParries = toSafeInt(summary.perfectParries, 0, 0, 99_999);
    const completedAt =
      typeof summary.completedAt === 'string' && summary.completedAt.length > 0
        ? summary.completedAt
        : new Date().toISOString();

    const id = crypto.randomUUID();
    this.sql`
      INSERT INTO personal_runs (
        id, mode, victory, score, time_ms, grade, ending, chrono_path,
        chapters_cleared, bosses_defeated, max_combo, perfect_parries, completed_at
      ) VALUES (
        ${id}, ${mode}, ${victory ? 1 : 0}, ${score}, ${timeMs}, ${grade}, ${ending}, ${chronoPath},
        ${chaptersCleared}, ${bossesDefeated}, ${maxCombo}, ${perfectParries}, ${completedAt}
      )
    `;

    this.sql`
      DELETE FROM personal_runs
      WHERE id NOT IN (
        SELECT id FROM personal_runs
        ORDER BY completed_at DESC
        LIMIT ${MAX_PERSONAL_RUNS}
      )
    `;

    if (score > this.state.bestScore) {
      this.setState({
        ...this.state,
        bestScore: score,
      });
    }

    return {
      id,
      mode,
      victory,
      score,
      timeMs,
      grade,
      ending,
      chronoPath,
      chaptersCleared,
      bossesDefeated,
      maxCombo,
      perfectParries,
      completedAt,
    };
  }

  @callable()
  getPersonalJournal(limit = 20): PersonalRunRecord[] {
    const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), MAX_PERSONAL_RUNS);
    const rows = this.sql<PersonalRunRow>`
      SELECT id, mode, victory, score, time_ms, grade, ending, chrono_path,
             chapters_cleared, bosses_defeated, max_combo, perfect_parries, completed_at
      FROM personal_runs
      ORDER BY completed_at DESC
      LIMIT ${clampedLimit}
    `;

    return rows.map((row) => ({
      id: row.id,
      mode: isLeaderboardMode(row.mode) ? row.mode : 'campaign',
      victory: row.victory === 1,
      score: row.score,
      timeMs: row.time_ms,
      grade: isGrade(row.grade) ? row.grade : 'C',
      ending: row.ending,
      chronoPath: isChronoPath(row.chrono_path) ? row.chrono_path : 'weaver',
      chaptersCleared: row.chapters_cleared,
      bossesDefeated: row.bosses_defeated,
      maxCombo: row.max_combo,
      perfectParries: row.perfect_parries,
      completedAt: row.completed_at,
    }));
  }

  private resolveSyncCode(): string {
    const rawName = typeof this.name === 'string' ? this.name.trim().toUpperCase() : '';
    return SYNC_CODE_REGEX.test(rawName) ? rawName : this.state.syncCode;
  }

  private countLiveConnections(): number {
    try {
      return Array.from(this.getConnections()).length;
    } catch {
      return 0;
    }
  }

  private safeParseSave(rawJson: string): SaveSlotData | null {
    try {
      const parsed: unknown = JSON.parse(rawJson);
      if (!isPlainObject(parsed)) {
        return null;
      }
      const normalized = normalizeSaveSlotObject(parsed, this.resolveSyncCode() || undefined);
      return normalized.ok ? normalized.save : null;
    } catch {
      return null;
    }
  }

  private async mirrorToLegacyStore(code: string, save: SaveSlotData): Promise<void> {
    if (!code || !this.env || !this.env.EMBERCLOCK_STORE) {
      return;
    }
    try {
      const stub = this.env.EMBERCLOCK_STORE.getByName(`save:${code}`);
      await stub.putCloudSave(code, save);
    } catch {
      // Non-fatal mirror failure; Agent SQLite remains authoritative
    }
  }
}
