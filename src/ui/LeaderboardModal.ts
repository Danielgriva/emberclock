import { audioEngine } from '../audio';
import { apiClient, saveManager } from '../services';
import type { GlobalStats, LeaderboardEntry, LeaderboardMode } from '../types/api';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export interface LeaderboardModalCallbacks {
  onClose: () => void;
}

function formatRunTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function formatEndingShort(endingId: string): string {
  if (endingId === 'ending_preserver') return 'Gilded Meridian';
  if (endingId === 'ending_breaker') return 'Ash & True Dawn';
  if (endingId === 'ending_weaver') return 'Braided Hour';
  return endingId || '—';
}

export class LeaderboardModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: LeaderboardModalCallbacks;
  private tabButtons!: Record<LeaderboardMode, HTMLButtonElement>;
  private telemetryEl!: HTMLElement;
  private tableContainerEl!: HTMLElement;
  private statusEl!: HTMLElement;

  private activeMode: LeaderboardMode = 'campaign';
  private loading = false;

  constructor(callbacks: LeaderboardModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'leaderboard-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Global Leaderboard');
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
    eyebrow.textContent = 'CLOUDFLARE CHRONICLE LEDGER • GLOBAL RANKINGS';
    const title = document.createElement('h2');
    title.className = 'ec-modal__title';
    title.textContent = 'Global Leaderboard';
    appendNodes(titleWrap, eyebrow, title);

    const headerActions = document.createElement('div');
    headerActions.style.display = 'flex';
    headerActions.style.gap = '8px';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.id = 'btn-lb-refresh';
    refreshBtn.className = 'ec-btn ec-btn--sm';
    refreshBtn.textContent = 'Refresh';
    refreshBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.55);
      void this.loadData();
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-lb-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.textContent = 'Close [Esc]';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(headerActions, refreshBtn, closeBtn);
    appendNodes(header, titleWrap, headerActions);

    const tabs = document.createElement('div');
    tabs.className = 'ec-tabs';

    const campaignBtn = this.makeTab('tab-lb-campaign', 'Campaign', 'campaign');
    const bossRushBtn = this.makeTab('tab-lb-boss_rush', 'Boss Rush', 'boss_rush');
    const speedrunBtn = this.makeTab('tab-lb-speedrun', 'Speedrun', 'speedrun');

    this.tabButtons = {
      campaign: campaignBtn,
      boss_rush: bossRushBtn,
      speedrun: speedrunBtn,
    };

    appendNodes(tabs, campaignBtn, bossRushBtn, speedrunBtn);

    const body = document.createElement('div');
    body.className = 'ec-modal__body';

    this.telemetryEl = document.createElement('div');
    this.telemetryEl.className = 'lb-telemetry';
    this.telemetryEl.id = 'lb-telemetry-bar';

    this.tableContainerEl = document.createElement('div');
    this.tableContainerEl.className = 'lb-table-wrap';
    this.tableContainerEl.id = 'lb-table-container';

    appendNodes(body, this.telemetryEl, this.tableContainerEl);

    const footer = document.createElement('footer');
    footer.className = 'ec-modal__footer';
    this.statusEl = document.createElement('span');
    this.statusEl.id = 'lb-status-text';
    this.statusEl.className = 'ec-status-msg';
    this.statusEl.textContent = 'Ready.';
    appendNodes(footer, this.statusEl);

    appendNodes(modal, header, tabs, body, footer);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  private makeTab(id: string, label: string, mode: LeaderboardMode): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'ec-tab';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.55);
      this.activeMode = mode;
      this.syncTabStyles();
      void this.loadData();
    });
    return btn;
  }

  private syncTabStyles(): void {
    (Object.keys(this.tabButtons) as LeaderboardMode[]).forEach((mode) => {
      this.tabButtons[mode].classList.toggle('is-active', mode === this.activeMode);
    });
  }

  private renderTelemetry(stats: GlobalStats | null): void {
    this.telemetryEl.replaceChildren();

    const makeCell = (label: string, val: string): HTMLElement => {
      const cell = document.createElement('div');
      cell.className = 'stat-cell';
      const l = document.createElement('div');
      l.className = 'stat-cell__label';
      l.textContent = label;
      const v = document.createElement('div');
      v.className = 'stat-cell__value';
      v.textContent = val;
      appendNodes(cell, l, v);
      return cell;
    };

    if (!stats) {
      appendNodes(this.telemetryEl, 
        makeCell('Total Runs', 'Offline'),
        makeCell('Top Score', '—'),
        makeCell('Fastest Clear', '—'),
        makeCell('Favored Path', '—'),
      );
      return;
    }

    const { preserver, breaker, weaver } = stats.pathDistribution;
    let favored = 'Weaver';
    if (preserver >= breaker && preserver >= weaver) favored = 'Preserver';
    else if (breaker >= preserver && breaker >= weaver) favored = 'Breaker';

    appendNodes(this.telemetryEl, 
      makeCell('Global Runs', stats.totalRuns.toLocaleString()),
      makeCell('Top Score', stats.topScore.toLocaleString()),
      makeCell(
        'Fastest Clear',
        stats.fastestClearMs !== null ? formatRunTime(stats.fastestClearMs) : '—',
      ),
      makeCell('Favored Path', favored),
    );
  }

  private renderTable(entries: readonly LeaderboardEntry[]): void {
    this.tableContainerEl.replaceChildren();

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '32px';
      empty.style.textAlign = 'center';
      empty.className = 'ec-status-msg';
      empty.textContent =
        'No chronicles recorded in this category yet. Complete a run and submit your score to claim Rank #1.';
      appendNodes(this.tableContainerEl, empty);
      return;
    }

    const table = document.createElement('table');
    table.className = 'lb-table';

    const thead = document.createElement('thead');
    thead.innerHTML =
      '<tr><th>Rank</th><th>Chrono-Smith</th><th>Grade</th><th>Score</th><th>Time</th><th>Path</th><th>Ending</th></tr>';

    const tbody = document.createElement('tbody');
    entries.forEach((entry, index) => {
      const rank = entry.rank ?? index + 1;
      const tr = document.createElement('tr');

      const tdRank = document.createElement('td');
      const medal = document.createElement('span');
      medal.className =
        rank <= 3 ? `lb-rank-medal lb-rank-medal--${rank}` : 'lb-rank-medal';
      medal.textContent = String(rank);
      appendNodes(tdRank, medal);

      const tdName = document.createElement('td');
      tdName.style.fontWeight = '600';
      tdName.textContent = entry.playerName;

      const tdGrade = document.createElement('td');
      const gBadge = document.createElement('span');
      gBadge.className = `grade-badge grade-badge--${entry.grade}`;
      gBadge.textContent = entry.grade;
      appendNodes(tdGrade, gBadge);

      const tdScore = document.createElement('td');
      tdScore.style.fontFamily = 'var(--font-mono)';
      tdScore.textContent = entry.score.toLocaleString();

      const tdTime = document.createElement('td');
      tdTime.style.fontFamily = 'var(--font-mono)';
      tdTime.textContent = formatRunTime(entry.timeMs);

      const tdPath = document.createElement('td');
      const pTag = document.createElement('span');
      pTag.className = `ec-tag ec-tag--${entry.chronoPath}`;
      pTag.textContent = entry.chronoPath;
      appendNodes(tdPath, pTag);

      const tdEnding = document.createElement('td');
      tdEnding.textContent = formatEndingShort(entry.ending);

      appendNodes(tr, tdRank, tdName, tdGrade, tdScore, tdTime, tdPath, tdEnding);
      appendNodes(tbody, tr);
    });

    appendNodes(table, thead, tbody);
    appendNodes(this.tableContainerEl, table);
  }

  private async loadData(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.statusEl.textContent = 'Querying Cloudflare Chronicle Ledger...';
    this.statusEl.className = 'ec-status-msg';

    const [lbRes, statsRes] = await Promise.all([
      apiClient.fetchLeaderboard(this.activeMode, 25),
      apiClient.fetchGlobalStats(),
    ]);

    this.loading = false;

    if (statsRes.ok) {
      this.renderTelemetry(statsRes.data);
    } else {
      this.renderTelemetry(null);
    }

    if (lbRes.ok) {
      this.renderTable(lbRes.data.entries);
      this.statusEl.textContent = `Live Cloudflare Worker • Showing ${lbRes.data.entries.length} of ${lbRes.data.total} runs.`;
      this.statusEl.className = 'ec-status-msg is-ok';
    } else {
      const localEntries = saveManager
        .loadGlobalProfile()
        .localLeaderboardCache.filter((e) => e.mode === this.activeMode);
      this.renderTable(localEntries);
      this.statusEl.textContent = `Offline mode — displaying ${localEntries.length} cached local run(s). (${lbRes.error})`;
      this.statusEl.className = 'ec-status-msg is-error';
    }
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(mode: LeaderboardMode = 'campaign'): void {
    this.activeMode = mode;
    this.syncTabStyles();
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('ui_open', 0.6);
    void this.loadData();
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
