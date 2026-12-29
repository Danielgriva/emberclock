import { audioEngine } from '../audio';
import { CHAPTER_BY_ID, getRelicById } from '../data';
import type { ChapterId, ChronoPath, Grade } from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export type NexusConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'offline';

export interface ChronoRiftEventView {
  id: string;
  name: string;
  description: string;
  mutatorLabel?: string;
  modifierLabel?: string;
  accentColor?: string;
  endsAt?: string;
}

export interface DailySunderingView {
  dateKey: string;
  title: string;
  subtitle?: string;
  modifierSummary?: string;
  description?: string;
  chapterId?: ChapterId;
  seed?: number | string;
}

export interface DailyLeaderboardRow {
  id?: string;
  rank?: number;
  playerName: string;
  score: number;
  timeMs: number;
  grade: Grade;
  chronoPath: ChronoPath;
  createdAt?: string;
}

export interface ChronoFeedItemView {
  id?: string;
  kind?: string;
  playerName?: string;
  message?: string;
  summary?: string;
  chronoPath?: ChronoPath;
  createdAt?: string;
}

export interface ChronoEchoView {
  id: string;
  chapter: ChapterId;
  x?: number;
  y?: number;
  playerName: string;
  message: string;
  chronoPath: ChronoPath;
  createdAt?: string;
}

export interface ChronoNexusWorldState {
  version?: string | number;
  onlineCount: number;
  activePlayers?: ReadonlyArray<{ playerName: string; chapter?: ChapterId; chronoPath?: ChronoPath }>;
  activeRift?: ChronoRiftEventView | null;
  dailySundering?: DailySunderingView | null;
  worldAlignment?: Readonly<Record<ChronoPath, number>>;
  recentFeed?: readonly ChronoFeedItemView[];
  totalLiveRuns?: number;
  topScore?: number;
  fastestClearMs?: number | null;
  updatedAt?: string;
}

export interface SaveRevisionView {
  id: string | number;
  note?: string;
  chapter?: ChapterId;
  currentChapter?: ChapterId;
  emberShards?: number;
  bestScore?: number;
  createdAt: string;
}

export interface BuildPresetView {
  id: string;
  name: string;
  chronoPath: ChronoPath;
  equippedRelics: readonly string[];
  updatedAt?: string;
}

export interface PlayerChronicleView {
  syncCode?: string;
  playerName?: string;
  currentChapter?: ChapterId;
  chronoPath?: ChronoPath;
  revisionCount?: number;
  connectedDevices?: number;
  lastSyncedAt?: string;
  revisions?: readonly SaveRevisionView[];
  presets?: readonly BuildPresetView[];
}

export interface ChronoOracleQuery {
  question: string;
  chapter?: ChapterId;
  chronoPath?: ChronoPath;
  equippedRelics?: readonly string[];
}

export interface ChronoNexusModalCallbacks {
  onClose: () => void;
  onStartDailySundering?: () => void;
  onRefreshDailyLeaderboard?: () => Promise<readonly DailyLeaderboardRow[]>;
  onLeaveEcho?: (message: string) => Promise<ChronoEchoView | null>;
  onLoadChapterEchoes?: () => Promise<readonly ChronoEchoView[]>;
  onStreamOracle?: (
    query: ChronoOracleQuery,
    onChunk: (chunk: string) => void,
  ) => Promise<string | null>;
  onRestoreRevision?: (revisionId: string | number) => Promise<boolean>;
  onSavePreset?: (name: string) => Promise<BuildPresetView | null>;
  onLoadPreset?: (presetId: string) => Promise<boolean>;
  onDeletePreset?: (presetId: string) => Promise<boolean>;
}

type NexusTab = 'world' | 'daily' | 'oracle' | 'chronicle';

function formatTimeMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export class ChronoNexusModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: ChronoNexusModalCallbacks;
  private tabButtons!: Record<NexusTab, HTMLButtonElement>;
  private statusBadgeEl!: HTMLElement;
  private bodyEl!: HTMLElement;
  private footerEl!: HTMLElement;

  private activeTab: NexusTab = 'world';
  private connectionStatus: NexusConnectionStatus = 'offline';
  private worldState: ChronoNexusWorldState | null = null;
  private chronicleState: PlayerChronicleView | null = null;
  private dailyEntries: readonly DailyLeaderboardRow[] = [];
  private chapterEchoes: readonly ChronoEchoView[] = [];
  private oracleOutput = '';
  private oracleStreaming = false;
  private currentChapter: ChapterId = 1;
  private currentPath: ChronoPath = 'weaver';
  private currentRelics: readonly string[] = [];

  constructor(callbacks: ChronoNexusModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'chrono-nexus-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Chrono Nexus Live World');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal';

    const header = document.createElement('header');
    header.className = 'ec-modal__header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ec-modal__title-wrap';
    const eyebrow = document.createElement('span');
    eyebrow.className = 'ec-modal__eyebrow';
    eyebrow.textContent = 'CLOUDFLARE AGENTS SDK • AETHEL-VANE NEXUS';
    const title = document.createElement('h2');
    title.className = 'ec-modal__title';
    title.textContent = 'Chrono Nexus';
    appendNodes(titleWrap, eyebrow, title);

    const actions = document.createElement('div');
    actions.className = 'timeline-header__actions';

    this.statusBadgeEl = document.createElement('span');
    this.statusBadgeEl.id = 'nexus-connection-badge';
    this.statusBadgeEl.className = 'ec-tag';
    this.statusBadgeEl.textContent = 'OFFLINE';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-nexus-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.innerHTML = 'Close<span class="kbd-hint"> [Esc]</span>';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(actions, this.statusBadgeEl, closeBtn);
    appendNodes(header, titleWrap, actions);

    const tabs = document.createElement('div');
    tabs.className = 'ec-tabs';

    const tWorld = this.makeTab('tab-nexus-world', 'Live World', 'world');
    const tDaily = this.makeTab('tab-nexus-daily', 'Daily Sundering', 'daily');
    const tOracle = this.makeTab('tab-nexus-oracle', 'Chrono-Oracle', 'oracle');
    const tChron = this.makeTab('tab-nexus-chronicle', 'Chronicle Sync', 'chronicle');

    this.tabButtons = {
      world: tWorld,
      daily: tDaily,
      oracle: tOracle,
      chronicle: tChron,
    };
    appendNodes(tabs, tWorld, tDaily, tOracle, tChron);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'ec-modal__body';

    const footer = document.createElement('footer');
    footer.className = 'ec-modal__footer';
    this.footerEl = document.createElement('span');
    this.footerEl.id = 'nexus-footer-status';
    this.footerEl.className = 'ec-status-msg';
    this.footerEl.textContent = 'Connected to Aethel-Vane live agent state.';
    appendNodes(footer, this.footerEl);

    appendNodes(modal, header, tabs, this.bodyEl, footer);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  private makeTab(id: string, label: string, tab: NexusTab): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'ec-tab';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.55);
      this.activeTab = tab;
      this.render();
      if (tab === 'daily' && this.callbacks.onRefreshDailyLeaderboard) {
        void this.refreshDaily();
      } else if (tab === 'world' && this.callbacks.onLoadChapterEchoes) {
        void this.refreshEchoes();
      }
    });
    return btn;
  }

  private syncStatusBadge(): void {
    if (this.connectionStatus === 'connected') {
      this.statusBadgeEl.className = 'ec-tag ec-tag--weaver';
      const count = this.worldState?.onlineCount ?? 1;
      this.statusBadgeEl.textContent = `LIVE • ${count} ONLINE`;
    } else if (this.connectionStatus === 'connecting') {
      this.statusBadgeEl.className = 'ec-tag ec-tag--preserver';
      this.statusBadgeEl.textContent = 'SYNCING...';
    } else {
      this.statusBadgeEl.className = 'ec-tag';
      this.statusBadgeEl.textContent = 'LOCAL MODE';
    }
  }

  private renderWorldTab(): void {
    const w = this.worldState;

    // 1. Active Chrono-Rift Banner
    const riftCard = document.createElement('section');
    riftCard.className = 'nexus-banner';
    const rift = w?.activeRift;

    const riftEyebrow = document.createElement('span');
    riftEyebrow.className = 'ec-tag ec-tag--preserver';
    riftEyebrow.textContent = rift ? 'ACTIVE CHRONO-RIFT EVENT' : 'CHRONO-RIFT STANDBY';

    const riftTitle = document.createElement('h3');
    riftTitle.className = 'upgrade-card__name';
    riftTitle.textContent = rift ? rift.name : 'Meridian Equilibrium';

    const riftDesc = document.createElement('p');
    riftDesc.className = 'relic-card__desc';
    riftDesc.textContent = rift
      ? `${rift.description}${rift.mutatorLabel || rift.modifierLabel ? ` (${rift.mutatorLabel ?? rift.modifierLabel})` : ''}`
      : 'Connect to the live Cloudflare ChronoNexusAgent to receive rotating 15-minute Chrono-Rift world events and presence pulses.';

    appendNodes(riftCard, riftEyebrow, riftTitle, riftDesc);

    // 2. Presence + World Alignment Grid
    const topGrid = document.createElement('div');
    topGrid.className = 'nexus-grid';

    // Online Chronomancers
    const presenceCard = document.createElement('div');
    presenceCard.className = 'nexus-panel';
    const presTitle = document.createElement('h4');
    presTitle.className = 'settings-section__title';
    presTitle.textContent = `Active Chrono-Smiths (${w?.onlineCount ?? 0})`;
    appendNodes(presenceCard, presTitle);

    const chips = document.createElement('div');
    chips.className = 'nexus-chip-list';
    const players = w?.activePlayers ?? [];
    if (players.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'ec-status-msg';
      empty.textContent = 'You are currently exploring Aethel-Vane solo.';
      appendNodes(chips, empty);
    } else {
      for (const p of players.slice(0, 12)) {
        const chip = document.createElement('span');
        chip.className = `ec-tag ec-tag--${p.chronoPath ?? 'weaver'}`;
        chip.textContent = `${p.playerName}${p.chapter ? ` • Ch.${p.chapter}` : ''}`;
        appendNodes(chips, chip);
      }
    }
    appendNodes(presenceCard, chips);

    // World Alignment Meter
    const alignCard = document.createElement('div');
    alignCard.className = 'nexus-panel';
    const alignTitle = document.createElement('h4');
    alignTitle.className = 'settings-section__title';
    alignTitle.textContent = 'Global World Alignment';
    appendNodes(alignCard, alignTitle);

    const align = w?.worldAlignment ?? { preserver: 1, breaker: 1, weaver: 1 };
    const total = Math.max(1, align.preserver + align.breaker + align.weaver);
    const barsWrap = document.createElement('div');
    barsWrap.className = 'path-meter-bars';
    const pathDefs: Array<{ key: ChronoPath; label: string; color: string }> = [
      { key: 'preserver', label: 'Preserver', color: 'var(--path-preserver)' },
      { key: 'breaker', label: 'Breaker', color: 'var(--path-breaker)' },
      { key: 'weaver', label: 'Weaver', color: 'var(--path-weaver)' },
    ];
    for (const def of pathDefs) {
      const pct = Math.round(((align[def.key] ?? 0) / total) * 100);
      const col = document.createElement('div');
      const meta = document.createElement('div');
      meta.className = 'hud-bar-meta';
      meta.innerHTML = `<span>${def.label}</span><span>${pct}%</span>`;
      const track = document.createElement('div');
      track.className = 'hud-bar-track';
      const fill = document.createElement('div');
      fill.className = 'hud-bar-fill';
      fill.style.background = def.color;
      fill.style.width = `${pct}%`;
      appendNodes(track, fill);
      appendNodes(col, meta, track);
      appendNodes(barsWrap, col);
    }
    appendNodes(alignCard, barsWrap);

    appendNodes(topGrid, presenceCard, alignCard);

    // 3. Leave a Chrono-Echo + Live Activity Feed
    const bottomGrid = document.createElement('div');
    bottomGrid.className = 'nexus-grid';

    // Chrono-Echo Composer
    const echoCard = document.createElement('div');
    echoCard.className = 'nexus-panel';
    const echoTitle = document.createElement('h4');
    echoTitle.className = 'settings-section__title';
    const chapTitle = CHAPTER_BY_ID[this.currentChapter]?.title ?? `Chapter ${this.currentChapter}`;
    echoTitle.textContent = `Chrono-Echoes — ${chapTitle}`;

    const echoForm = document.createElement('div');
    echoForm.className = 'cloud-sync-row';
    const echoInput = document.createElement('input');
    echoInput.type = 'text';
    echoInput.id = 'input-nexus-echo';
    echoInput.className = 'ec-input';
    echoInput.maxLength = 80;
    echoInput.placeholder = 'Leave a tactical message for fellow Chrono-Smiths...';

    const echoBtn = document.createElement('button');
    echoBtn.type = 'button';
    echoBtn.id = 'btn-nexus-leave-echo';
    echoBtn.className = 'ec-btn ec-btn--verdigris ec-btn--sm';
    echoBtn.textContent = 'Leave Echo';
    echoBtn.addEventListener('click', async () => {
      const msg = echoInput.value.trim();
      if (!msg) return;
      echoBtn.disabled = true;
      audioEngine.playSfx('shrine_chime', 0.7);
      const created = await this.callbacks.onLeaveEcho?.(msg);
      echoBtn.disabled = false;
      if (created) {
        echoInput.value = '';
        this.chapterEchoes = [created, ...this.chapterEchoes].slice(0, 10);
        this.setFooterStatus('Chrono-Echo etched into the current chapter!', 'ok');
        this.render();
      } else {
        this.setFooterStatus('Could not broadcast Chrono-Echo (offline).', 'error');
      }
    });

    appendNodes(echoForm, echoInput, echoBtn);

    const echoList = document.createElement('div');
    echoList.className = 'nexus-feed-list';
    if (this.chapterEchoes.length === 0) {
      const none = document.createElement('div');
      none.className = 'ec-status-msg';
      none.textContent = 'No Chrono-Echoes discovered in this chapter yet.';
      appendNodes(echoList, none);
    } else {
      for (const echo of this.chapterEchoes.slice(0, 6)) {
        const row = document.createElement('div');
        row.className = 'nexus-feed-item';
        const author = document.createElement('span');
        author.className = `ec-tag ec-tag--${echo.chronoPath}`;
        author.textContent = echo.playerName;
        const msg = document.createElement('span');
        msg.textContent = `“${echo.message}”`;
        appendNodes(row, author, msg);
        appendNodes(echoList, row);
      }
    }
    appendNodes(echoCard, echoTitle, echoForm, echoList);

    // Live World Activity Feed
    const feedCard = document.createElement('div');
    feedCard.className = 'nexus-panel';
    const feedTitle = document.createElement('h4');
    feedTitle.className = 'settings-section__title';
    feedTitle.textContent = 'Live Chronicle Feed';

    const feedList = document.createElement('div');
    feedList.className = 'nexus-feed-list';
    const feed = w?.recentFeed ?? [];
    if (feed.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ec-status-msg';
      empty.textContent = 'Awaiting live clear broadcasts from across Aethel-Vane.';
      appendNodes(feedList, empty);
    } else {
      for (const item of feed.slice(0, 8)) {
        const row = document.createElement('div');
        row.className = 'nexus-feed-item';
        const tag = document.createElement('span');
        tag.className = `ec-tag ec-tag--${item.chronoPath ?? 'preserver'}`;
        tag.textContent = item.playerName ?? 'Chronicle';
        const txt = document.createElement('span');
        txt.textContent = item.message ?? item.summary ?? 'Completed a run.';
        appendNodes(row, tag, txt);
        appendNodes(feedList, row);
      }
    }
    appendNodes(feedCard, feedTitle, feedList);

    appendNodes(bottomGrid, echoCard, feedCard);
    appendNodes(this.bodyEl, riftCard, topGrid, bottomGrid);
  }

  private renderDailyTab(): void {
    const daily = this.worldState?.dailySundering;

    const card = document.createElement('section');
    card.className = 'nexus-banner';

    const headerRow = document.createElement('div');
    headerRow.style.display = 'flex';
    headerRow.style.justifyContent = 'space-between';
    headerRow.style.alignItems = 'center';
    headerRow.style.flexWrap = 'wrap';
    headerRow.style.gap = '10px';

    const left = document.createElement('div');
    const dateTag = document.createElement('span');
    dateTag.className = 'ec-tag ec-tag--breaker';
    dateTag.textContent = daily ? `DAILY SUNDERING • ${daily.dateKey}` : 'DAILY SUNDERING CHALLENGE';

    const title = document.createElement('h3');
    title.className = 'upgrade-card__name';
    title.style.marginTop = '6px';
    title.textContent = daily?.title ?? 'Crucible of the Fractured Minute';

    const desc = document.createElement('p');
    desc.className = 'relic-card__desc';
    desc.textContent =
      daily?.modifierSummary ??
      daily?.description ??
      'Confront today’s deterministic modifier seed across Aethel-Vane and post your score to the 24-hour Daily Ledger.';

    appendNodes(left, dateTag, title, desc);

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.id = 'btn-nexus-play-daily';
    playBtn.className = 'ec-btn ec-btn--primary';
    playBtn.textContent = 'Play Daily Sundering';
    playBtn.addEventListener('click', () => {
      audioEngine.playSfx('timeline_jump', 0.8);
      this.callbacks.onStartDailySundering?.();
    });

    appendNodes(headerRow, left, playBtn);
    appendNodes(card, headerRow);

    // Daily Leaderboard Table
    const lbWrap = document.createElement('div');
    lbWrap.className = 'lb-table-wrap';
    lbWrap.style.marginTop = '14px';

    if (this.dailyEntries.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '24px';
      empty.style.textAlign = 'center';
      empty.className = 'ec-status-msg';
      empty.textContent = 'No Daily Sundering clears posted yet today. Claim Rank #1!';
      appendNodes(lbWrap, empty);
    } else {
      const table = document.createElement('table');
      table.className = 'lb-table';
      const thead = document.createElement('thead');
      thead.innerHTML =
        '<tr><th>Rank</th><th>Chrono-Smith</th><th>Grade</th><th>Score</th><th>Time</th><th>Path</th></tr>';
      const tbody = document.createElement('tbody');
      this.dailyEntries.forEach((entry, idx) => {
        const tr = document.createElement('tr');
        const rank = entry.rank ?? idx + 1;
        tr.innerHTML =
          `<td><span class="lb-rank-medal ${rank <= 3 ? `lb-rank-medal--${rank}` : ''}">${rank}</span></td>` +
          `<td></td>` +
          `<td><span class="grade-badge grade-badge--${entry.grade}">${entry.grade}</span></td>` +
          `<td style="font-family:var(--font-mono)">${entry.score.toLocaleString()}</td>` +
          `<td style="font-family:var(--font-mono)">${formatTimeMs(entry.timeMs)}</td>` +
          `<td><span class="ec-tag ec-tag--${entry.chronoPath}">${entry.chronoPath}</span></td>`;
        const nameCell = tr.children[1];
        if (nameCell) nameCell.textContent = entry.playerName;
        appendNodes(tbody, tr);
      });
      appendNodes(table, thead, tbody);
      appendNodes(lbWrap, table);
    }

    appendNodes(this.bodyEl, card, lbWrap);
  }

  private renderOracleTab(): void {
    const intro = document.createElement('p');
    intro.className = 'relic-card__desc';
    intro.style.marginBottom = '12px';
    intro.textContent =
      'Consult the Chrono-Oracle (streaming Cloudflare Agent RPC) for live boss tactics, Relic synergies, S-Rank routing, and Chrono Path guidance tailored to your current loadout.';

    const promptsRow = document.createElement('div');
    promptsRow.className = 'nexus-chip-list';
    promptsRow.style.marginBottom = '12px';

    const presets: Array<{ id: string; label: string; q: string }> = [
      {
        id: 'boss',
        label: 'Boss Tactics',
        q: `How do I counter the Chapter ${this.currentChapter} Guardian and reach Phase 2 cleanly?`,
      },
      {
        id: 'relics',
        label: 'Relic Synergy',
        q: `What Relic build synergizes best with my ${this.currentPath} Chrono Path?`,
      },
      {
        id: 'srank',
        label: 'S-Rank Speedrun',
        q: 'How can I consistently earn S-Rank grades and SSS Zero Hour combos?',
      },
      {
        id: 'endings',
        label: 'Ending Paths',
        q: 'Compare the Preserver, Breaker, and Weaver endings and boons.',
      },
    ];

    for (const p of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-oracle-preset-${p.id}`;
      btn.className = 'ec-btn ec-btn--sm';
      btn.disabled = this.oracleStreaming;
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.6);
        void this.askOracle(p.q);
      });
      appendNodes(promptsRow, btn);
    }

    const formRow = document.createElement('div');
    formRow.className = 'cloud-sync-row';
    formRow.style.marginBottom = '14px';

    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'input-oracle-question';
    input.className = 'ec-input';
    input.maxLength = 180;
    input.placeholder = 'Ask the Chrono-Oracle about bosses, relics, parries, or time puzzles...';
    input.disabled = this.oracleStreaming;

    const askBtn = document.createElement('button');
    askBtn.type = 'button';
    askBtn.id = 'btn-oracle-ask';
    askBtn.className = 'ec-btn ec-btn--primary';
    askBtn.disabled = this.oracleStreaming;
    askBtn.textContent = this.oracleStreaming ? 'Channeling...' : 'Consult Oracle';

    const triggerAsk = (): void => {
      const q = input.value.trim();
      if (!q || this.oracleStreaming) return;
      audioEngine.playSfx('shrine_chime', 0.65);
      void this.askOracle(q);
    };

    askBtn.addEventListener('click', triggerAsk);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerAsk();
      }
    });

    appendNodes(formRow, input, askBtn);

    const outputBox = document.createElement('div');
    outputBox.id = 'oracle-stream-output';
    outputBox.className = 'nexus-oracle-output';
    outputBox.textContent =
      this.oracleOutput ||
      '“Speak your inquiry into the brass receiver, Chrono-Smith. The Ledger remembers every gear and every Guardian.”';

    appendNodes(this.bodyEl, intro, promptsRow, formRow, outputBox);
  }

  private renderChronicleTab(): void {
    const c = this.chronicleState;

    const statusCard = document.createElement('section');
    statusCard.className = 'nexus-banner';
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';
    row.style.alignItems = 'center';
    row.style.flexWrap = 'wrap';
    row.style.gap = '10px';

    const info = document.createElement('div');
    const code = c?.syncCode ?? 'Not Linked';
    const title = document.createElement('h3');
    title.className = 'upgrade-card__name';
    title.textContent = `Player Chronicle Sync — ${code}`;
    const sub = document.createElement('div');
    sub.className = 'ec-status-msg';
    sub.textContent = c?.syncCode
      ? `Connected Devices: ${c.connectedDevices ?? 1} • Revisions Stored: ${c.revisionCount ?? c.revisions?.length ?? 0}`
      : 'Upload any save slot via Save Slots & Cloud Sync to bind your live cross-device PlayerChronicleAgent.';
    appendNodes(info, title, sub);

    const badge = document.createElement('span');
    badge.className = c?.syncCode ? 'ec-tag ec-tag--weaver' : 'ec-tag';
    badge.textContent = c?.syncCode ? `SYNC ${c.syncCode}` : 'UNLINKED';

    appendNodes(row, info, badge);
    appendNodes(statusCard, row);

    const grid = document.createElement('div');
    grid.className = 'nexus-grid';
    grid.style.marginTop = '14px';

    // Save Revisions
    const revPanel = document.createElement('div');
    revPanel.className = 'nexus-panel';
    const revH = document.createElement('h4');
    revH.className = 'settings-section__title';
    revH.textContent = 'Save Revision History (Rollback)';
    appendNodes(revPanel, revH);

    const revisions = c?.revisions ?? [];
    if (revisions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ec-status-msg';
      empty.textContent = 'No cloud revisions recorded yet. Upload a save to create snapshots.';
      appendNodes(revPanel, empty);
    } else {
      const list = document.createElement('div');
      list.className = 'nexus-feed-list';
      for (const rev of revisions.slice(0, 8)) {
        const item = document.createElement('div');
        item.className = 'nexus-revision-row';

        const meta = document.createElement('div');
        const chap = rev.currentChapter ?? rev.chapter ?? 1;
        meta.innerHTML = `<strong>Ch. ${chap}</strong>${rev.note ? ` — ${rev.note}` : ''}<div class="upgrade-card__sub">${rev.createdAt.slice(0, 16).replace('T', ' ')}</div>`;

        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.id = `btn-restore-rev-${rev.id}`;
        restoreBtn.className = 'ec-btn ec-btn--sm ec-btn--verdigris';
        restoreBtn.textContent = 'Restore';
        restoreBtn.addEventListener('click', async () => {
          audioEngine.playSfx('timeline_jump', 0.75);
          const ok = await this.callbacks.onRestoreRevision?.(rev.id);
          this.setFooterStatus(
            ok ? `Restored save revision #${rev.id}!` : 'Failed to restore revision.',
            ok ? 'ok' : 'error',
          );
        });

        appendNodes(item, meta, restoreBtn);
        appendNodes(list, item);
      }
      appendNodes(revPanel, list);
    }

    // Build Presets
    const presetPanel = document.createElement('div');
    presetPanel.className = 'nexus-panel';
    const preH = document.createElement('h4');
    preH.className = 'settings-section__title';
    preH.textContent = 'Relic Build Presets';

    const saveRow = document.createElement('div');
    saveRow.className = 'cloud-sync-row';
    const presetInput = document.createElement('input');
    presetInput.type = 'text';
    presetInput.id = 'input-nexus-preset-name';
    presetInput.className = 'ec-input';
    presetInput.maxLength = 28;
    presetInput.placeholder = 'Preset name (e.g. Boss Breaker)';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.id = 'btn-save-preset';
    saveBtn.className = 'ec-btn ec-btn--sm ec-btn--primary';
    saveBtn.textContent = 'Save Build';
    saveBtn.addEventListener('click', async () => {
      const name = presetInput.value.trim() || `${this.currentPath.toUpperCase()} Loadout`;
      audioEngine.playSfx('anvil_forge', 0.7);
      const saved = await this.callbacks.onSavePreset?.(name);
      if (saved) {
        presetInput.value = '';
        this.setFooterStatus(`Saved build preset “${saved.name}”.`, 'ok');
      } else {
        this.setFooterStatus('Link a Cloud Sync code to store build presets.', 'error');
      }
    });
    appendNodes(saveRow, presetInput, saveBtn);
    appendNodes(presetPanel, preH, saveRow);

    const presets = c?.presets ?? [];
    const presetList = document.createElement('div');
    presetList.className = 'nexus-feed-list';
    if (presets.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ec-status-msg';
      empty.textContent = 'No saved relic presets yet.';
      appendNodes(presetList, empty);
    } else {
      for (const preset of presets) {
        const item = document.createElement('div');
        item.className = 'nexus-revision-row';

        const relicNames = preset.equippedRelics
          .map((id) => getRelicById(id)?.name ?? id)
          .join(', ');
        const meta = document.createElement('div');
        meta.innerHTML = `<strong></strong> <span class="ec-tag ec-tag--${preset.chronoPath}">${preset.chronoPath}</span><div class="upgrade-card__sub">${relicNames || 'No relics'}</div>`;
        const strongEl = meta.querySelector('strong');
        if (strongEl) strongEl.textContent = preset.name;

        const btnGroup = document.createElement('div');
        btnGroup.style.display = 'flex';
        btnGroup.style.gap = '6px';

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.id = `btn-load-preset-${preset.id}`;
        loadBtn.className = 'ec-btn ec-btn--sm ec-btn--verdigris';
        loadBtn.textContent = 'Equip';
        loadBtn.addEventListener('click', async () => {
          audioEngine.playSfx('gear_lock', 0.7);
          const ok = await this.callbacks.onLoadPreset?.(preset.id);
          this.setFooterStatus(
            ok ? `Equipped build preset “${preset.name}”.` : 'Could not apply build preset.',
            ok ? 'ok' : 'error',
          );
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.id = `btn-delete-preset-${preset.id}`;
        delBtn.className = 'ec-btn ec-btn--sm ec-btn--ghost';
        delBtn.textContent = 'Del';
        delBtn.addEventListener('click', async () => {
          audioEngine.playSfx('ui_click', 0.55);
          await this.callbacks.onDeletePreset?.(preset.id);
        });

        appendNodes(btnGroup, loadBtn, delBtn);
        appendNodes(item, meta, btnGroup);
        appendNodes(presetList, item);
      }
    }
    appendNodes(presetPanel, presetList);

    appendNodes(grid, revPanel, presetPanel);
    appendNodes(this.bodyEl, statusCard, grid);
  }

  private async askOracle(question: string): Promise<void> {
    this.oracleStreaming = true;
    this.oracleOutput = '';
    this.render();

    const outputEl = this.bodyEl.querySelector<HTMLElement>('#oracle-stream-output');
    if (outputEl) {
      outputEl.textContent = 'Attuning the Brass Astrolabe...';
    }

    const query: ChronoOracleQuery = {
      question,
      chapter: this.currentChapter,
      chronoPath: this.currentPath,
      equippedRelics: this.currentRelics,
    };

    try {
      let receivedAny = false;
      const finalReply = await this.callbacks.onStreamOracle?.(query, (chunk) => {
        if (!receivedAny) {
          this.oracleOutput = '';
          receivedAny = true;
        }
        this.oracleOutput += chunk;
        const liveEl = this.bodyEl.querySelector<HTMLElement>('#oracle-stream-output');
        if (liveEl) liveEl.textContent = this.oracleOutput;
      });

      if (!receivedAny && finalReply) {
        this.oracleOutput = finalReply;
      } else if (!receivedAny && !finalReply) {
        this.oracleOutput = this.buildOfflineOracleAdvice(question);
      }
      this.setFooterStatus('Chrono-Oracle transmission complete.', 'ok');
    } catch {
      this.oracleOutput = this.buildOfflineOracleAdvice(question);
      this.setFooterStatus('Offline fallback — Local Brass Ledger advice shown.', 'neutral');
    } finally {
      this.oracleStreaming = false;
      this.render();
    }
  }

  private buildOfflineOracleAdvice(question: string): string {
    const q = question.toLowerCase();
    if (q.includes('boss') || q.includes('guardian')) {
      return `Chapter ${this.currentChapter} Tactical Brief: Freeze heavy windups with Chrono Stasis [Q] to stack kinetic shatter damage, then release a Heavy Charge Cleave (hold Slash) or Parry [RMB/K] to trigger a 2.0x Riposte crit window.`;
    }
    if (q.includes('relic') || q.includes('build')) {
      return `Path Synergy (${this.currentPath.toUpperCase()}): Socket at least 2 Relics matching your active Chrono Path in the Chrono Forge [Tab] to unlock Path Resonance bonuses, and pair Stasis Siphon with Paradox Detonator for sustained Arena control.`;
    }
    return `Chrono-Smith Guidance (${this.currentPath.toUpperCase()}): Chain Perfect Chrono Dodges and Escapement Parries to climb to S/SSS Zero Hour combo rank for faster Chrono recharge and Cinder Shard gains.`;
  }

  private async refreshDaily(): Promise<void> {
    if (!this.callbacks.onRefreshDailyLeaderboard) return;
    try {
      this.dailyEntries = await this.callbacks.onRefreshDailyLeaderboard();
      if (this.isOpen() && this.activeTab === 'daily') {
        this.render();
      }
    } catch {
      // Keep cached entries
    }
  }

  private async refreshEchoes(): Promise<void> {
    if (!this.callbacks.onLoadChapterEchoes) return;
    try {
      this.chapterEchoes = await this.callbacks.onLoadChapterEchoes();
      if (this.isOpen() && this.activeTab === 'world') {
        this.render();
      }
    } catch {
      // Keep cached echoes
    }
  }

  private setFooterStatus(text: string, tone: 'neutral' | 'ok' | 'error'): void {
    this.footerEl.textContent = text;
    this.footerEl.className =
      tone === 'ok'
        ? 'ec-status-msg is-ok'
        : tone === 'error'
          ? 'ec-status-msg is-error'
          : 'ec-status-msg';
  }

  private render(): void {
    (Object.keys(this.tabButtons) as NexusTab[]).forEach((t) => {
      this.tabButtons[t].classList.toggle('is-active', t === this.activeTab);
    });
    this.syncStatusBadge();
    this.bodyEl.replaceChildren();

    if (this.activeTab === 'world') {
      this.renderWorldTab();
    } else if (this.activeTab === 'daily') {
      this.renderDailyTab();
    } else if (this.activeTab === 'oracle') {
      this.renderOracleTab();
    } else {
      this.renderChronicleTab();
    }
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public updateNexusState(
    state: ChronoNexusWorldState | null,
    status?: NexusConnectionStatus,
  ): void {
    this.worldState = state;
    if (status) this.connectionStatus = status;
    if (this.isOpen()) {
      this.render();
    } else {
      this.syncStatusBadge();
    }
  }

  public updateChronicleState(state: PlayerChronicleView | null): void {
    this.chronicleState = state;
    if (this.isOpen() && this.activeTab === 'chronicle') {
      this.render();
    }
  }

  public open(options?: {
    initialTab?: NexusTab;
    chapter?: ChapterId;
    chronoPath?: ChronoPath;
    equippedRelics?: readonly string[];
    worldState?: ChronoNexusWorldState | null;
    chronicleState?: PlayerChronicleView | null;
    status?: NexusConnectionStatus;
  }): void {
    if (options?.initialTab) this.activeTab = options.initialTab;
    if (options?.chapter) this.currentChapter = options.chapter;
    if (options?.chronoPath) this.currentPath = options.chronoPath;
    if (options?.equippedRelics) this.currentRelics = options.equippedRelics;
    if (options?.worldState !== undefined) this.worldState = options.worldState;
    if (options?.chronicleState !== undefined) this.chronicleState = options.chronicleState;
    if (options?.status) this.connectionStatus = options.status;

    this.render();
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('ui_open', 0.6);

    if (this.activeTab === 'daily') {
      void this.refreshDaily();
    } else if (this.activeTab === 'world') {
      void this.refreshEchoes();
    }
  }

  public close(): void {
    this.backdrop.classList.add('is-hidden');
  }

  public isOpen(): boolean {
    return !this.backdrop.classList.contains('is-hidden');
  }

  public dispose(): void {
    this.backdrop.remove();
  }
}
