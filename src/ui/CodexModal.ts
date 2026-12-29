import { getPortraitUrl } from '../assets/manifest';
import { audioEngine } from '../audio';
import {
  ACHIEVEMENTS,
  BESTIARY,
  ENDINGS,
  type BestiaryData,
  type EndingData,
} from '../data';
import { saveManager } from '../services';
import type { BossId, ChronoPath } from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export interface CodexStateSnapshot {
  discoveredBestiary: readonly string[];
  killCounts?: Readonly<Record<string, number>>;
  defeatedBosses: readonly BossId[];
  unlockedAchievements: readonly string[];
  achievementProgress?: Readonly<Record<string, number>>;
  chronoPath: ChronoPath;
  pathAffinity: Readonly<Record<ChronoPath, number>>;
  unlockedEndings: readonly string[];
  storyFlags: Readonly<Record<string, boolean | string | number>>;
}

export interface CodexModalCallbacks {
  onClose: () => void;
  onReplayEnding?: (ending: EndingData) => void;
}

type CodexTab = 'bestiary' | 'achievements' | 'endings';
type BestiaryFilter = 'all' | 'enemies' | 'bosses';

export class CodexModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: CodexModalCallbacks;
  private tabBestiaryBtn!: HTMLButtonElement;
  private tabAchievementsBtn!: HTMLButtonElement;
  private tabEndingsBtn!: HTMLButtonElement;
  private bodyEl!: HTMLElement;
  private footerStatEl!: HTMLElement;

  private activeTab: CodexTab = 'bestiary';
  private bestiaryFilter: BestiaryFilter = 'all';
  private selectedBestiaryId: string = BESTIARY[0]?.id ?? 'cinder_automaton';
  private state: CodexStateSnapshot = {
    discoveredBestiary: [],
    defeatedBosses: [],
    unlockedAchievements: [],
    chronoPath: 'weaver',
    pathAffinity: { preserver: 0, breaker: 0, weaver: 0 },
    unlockedEndings: [],
    storyFlags: {},
  };

  constructor(callbacks: CodexModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'codex-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'The Brass Ledger Codex');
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
    eyebrow.textContent = 'ARCHIVIST LYRA’S BRASS LEDGER • ARCHIVE & MASTERY';
    const title = document.createElement('h2');
    title.className = 'ec-modal__title';
    title.textContent = 'Chronicle Codex';
    appendNodes(titleWrap, eyebrow, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-codex-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.innerHTML = 'Close<span class="kbd-hint"> [Esc]</span>';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(header, titleWrap, closeBtn);

    const tabs = document.createElement('div');
    tabs.className = 'ec-tabs';

    this.tabBestiaryBtn = this.makeTab('tab-codex-bestiary', `Bestiary (${BESTIARY.length})`, 'bestiary');
    this.tabAchievementsBtn = this.makeTab(
      'tab-codex-achievements',
      `Achievements (${ACHIEVEMENTS.length})`,
      'achievements',
    );
    this.tabEndingsBtn = this.makeTab('tab-codex-endings', 'Endings & Choices', 'endings');

    appendNodes(tabs, this.tabBestiaryBtn, this.tabAchievementsBtn, this.tabEndingsBtn);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'ec-modal__body';

    const footer = document.createElement('footer');
    footer.className = 'ec-modal__footer';
    this.footerStatEl = document.createElement('span');
    this.footerStatEl.className = 'ec-status-msg';
    appendNodes(footer, this.footerStatEl);

    appendNodes(modal, header, tabs, this.bodyEl, footer);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  private makeTab(id: string, label: string, tab: CodexTab): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'ec-tab';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.55);
      this.activeTab = tab;
      this.render();
    });
    return btn;
  }

  private getMergedDiscoverySet(): Set<string> {
    const profile = saveManager.loadGlobalProfile();
    return new Set([
      ...profile.discoveredBestiary,
      ...this.state.discoveredBestiary,
      ...this.state.defeatedBosses,
    ]);
  }

  private getMergedAchievementsSet(): Set<string> {
    const profile = saveManager.loadGlobalProfile();
    return new Set([...profile.unlockedAchievements, ...this.state.unlockedAchievements]);
  }

  private getMergedEndingsSet(): Set<string> {
    const profile = saveManager.loadGlobalProfile();
    return new Set([...profile.unlockedEndings, ...this.state.unlockedEndings]);
  }

  private renderBestiary(): void {
    const discovered = this.getMergedDiscoverySet();

    const filterRow = document.createElement('div');
    filterRow.className = 'relic-controls-row';
    const filterGroup = document.createElement('div');
    filterGroup.className = 'relic-filter-group';

    const filters: Array<{ id: BestiaryFilter; label: string }> = [
      { id: 'all', label: `All (${BESTIARY.length})` },
      { id: 'enemies', label: 'Enemies (10)' },
      { id: 'bosses', label: 'Guardians / Bosses (5)' },
    ];

    for (const f of filters) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-bestiary-filter-${f.id}`;
      btn.className =
        this.bestiaryFilter === f.id ? 'ec-btn ec-btn--sm ec-btn--primary' : 'ec-btn ec-btn--sm';
      btn.textContent = f.label;
      btn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.5);
        this.bestiaryFilter = f.id;
        this.render();
      });
      appendNodes(filterGroup, btn);
    }

    const summary = document.createElement('span');
    summary.className = 'ec-tag';
    summary.textContent = `Logged: ${discovered.size} / ${BESTIARY.length}`;
    appendNodes(filterRow, filterGroup, summary);

    const entries = BESTIARY.filter((e) => {
      if (this.bestiaryFilter === 'enemies') return !e.isBoss;
      if (this.bestiaryFilter === 'bosses') return e.isBoss;
      return true;
    });

    if (!entries.some((e) => e.id === this.selectedBestiaryId) && entries.length > 0) {
      this.selectedBestiaryId = entries[0].id;
    }

    const layout = document.createElement('div');
    layout.className = 'bestiary-layout';

    const listEl = document.createElement('div');
    listEl.className = 'bestiary-list';

    for (const entry of entries) {
      const isDiscovered = discovered.has(entry.id) || entry.chapter === 1;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `bestiary-entry-${entry.id}`;
      btn.className = 'bestiary-item';
      if (entry.id === this.selectedBestiaryId) btn.classList.add('is-selected');
      if (!isDiscovered) btn.classList.add('is-undiscovered');

      const left = document.createElement('div');
      const name = document.createElement('div');
      name.style.fontWeight = '600';
      name.textContent = isDiscovered ? entry.name : 'Uncharted Automaton';
      const sub = document.createElement('div');
      sub.className = 'upgrade-card__sub';
      sub.textContent = isDiscovered ? `Ch. ${entry.chapter} • ${entry.title}` : `Chapter ${entry.chapter}`;
      appendNodes(left, name, sub);

      const badge = document.createElement('span');
      badge.className = entry.isBoss ? 'ec-tag ec-tag--breaker' : 'ec-tag';
      badge.textContent = entry.isBoss ? 'BOSS' : `T${entry.threatLevel}`;

      appendNodes(btn, left, badge);
      btn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.5);
        this.selectedBestiaryId = entry.id;
        this.render();
      });

      appendNodes(listEl, btn);
    }

    const detail = document.createElement('div');
    detail.className = 'bestiary-detail';
    const selected: BestiaryData | undefined = entries.find(
      (e) => e.id === this.selectedBestiaryId,
    );

    if (selected) {
      const isDiscovered = discovered.has(selected.id) || selected.chapter === 1;
      const kills = this.state.killCounts?.[selected.id] ?? (discovered.has(selected.id) ? 1 : 0);

      const header = document.createElement('div');
      header.className = 'bestiary-detail__header';

      const portraitUrl = selected.portraitKey ? getPortraitUrl(selected.portraitKey) : null;
      if (portraitUrl && isDiscovered) {
        const img = document.createElement('img');
        img.className = 'bestiary-detail__portrait';
        img.src = portraitUrl;
        img.alt = selected.name;
        appendNodes(header, img);
      }

      const titleCol = document.createElement('div');
      const nameEl = document.createElement('h3');
      nameEl.className = 'timeline-inspector__title';
      nameEl.textContent = isDiscovered ? selected.name : 'Uncharted Hostile';
      const subEl = document.createElement('div');
      subEl.className = 'timeline-inspector__summary';
      subEl.textContent = isDiscovered
        ? `${selected.title} • Chapter ${selected.chapter}`
        : `Encounter in Chapter ${selected.chapter} to unlock tactical records.`;
      appendNodes(titleCol, nameEl, subEl);
      appendNodes(header, titleCol);

      const stats = document.createElement('div');
      stats.className = 'bestiary-detail__stats';
      appendNodes(stats, 
        this.makeStatCell('Vitality', isDiscovered ? selected.hpLabel : '???'),
        this.makeStatCell('Threat', '★'.repeat(selected.threatLevel)),
        this.makeStatCell('Shards', isDiscovered ? `+${selected.shardReward}` : '???'),
        this.makeStatCell('Defeated', String(kills)),
      );

      const desc = document.createElement('p');
      desc.className = 'relic-card__desc';
      desc.textContent = isDiscovered
        ? selected.description
        : 'Field telemetry pending. Confront this foe in combat to record its chassis schematic and weak points.';

      const weakBox = document.createElement('div');
      weakBox.className = 'timeline-inspector__lore';
      weakBox.textContent = isDiscovered
        ? `Weakness: ${selected.weakness} — Tip: ${selected.tacticalTip}`
        : 'Weakness analysis locked.';

      const quote = document.createElement('p');
      quote.className = 'relic-card__lore';
      quote.textContent = isDiscovered ? selected.loreQuote : '';

      appendNodes(detail, header, stats, desc, weakBox, quote);
    }

    appendNodes(layout, listEl, detail);
    appendNodes(this.bodyEl, filterRow, layout);
    this.footerStatEl.textContent = `Bestiary Completion: ${discovered.size} / ${BESTIARY.length} archetypes catalogued.`;
  }

  private renderAchievements(): void {
    const unlockedSet = this.getMergedAchievementsSet();
    const grid = document.createElement('div');
    grid.className = 'achievement-grid';

    for (const ach of ACHIEVEMENTS) {
      const unlocked = unlockedSet.has(ach.id);
      const rawProg =
        this.state.achievementProgress?.[ach.id] ??
        this.state.achievementProgress?.[ach.conditionKey] ??
        (unlocked ? ach.targetValue : 0);
      const clampedProg = Math.min(ach.targetValue, Math.max(0, rawProg));
      const pct = Math.round((clampedProg / Math.max(1, ach.targetValue)) * 100);

      const card = document.createElement('article');
      card.className = unlocked ? 'achievement-card is-unlocked' : 'achievement-card';
      card.id = `codex-ach-${ach.id}`;

      const top = document.createElement('div');
      top.className = 'relic-card__head';

      const title = document.createElement('h3');
      title.className = 'relic-card__title';
      title.textContent =
        unlocked || !ach.hidden ? `${ach.iconSymbol} ${ach.name}` : '◈ Hidden Chronicle Feat';

      const rarity = document.createElement('span');
      rarity.className = `ec-tag ec-tag--${ach.rarity}`;
      rarity.textContent = unlocked ? 'UNLOCKED' : ach.rarity;

      appendNodes(top, title, rarity);

      const desc = document.createElement('p');
      desc.className = 'relic-card__desc';
      desc.textContent =
        unlocked || !ach.hidden
          ? ach.description
          : 'Complete secret temporal feats across Aethel-Vane to unveil this mark.';

      const track = document.createElement('div');
      track.className = 'achievement-progress-track';
      const fill = document.createElement('div');
      fill.className = 'achievement-progress-fill';
      fill.style.width = `${unlocked ? 100 : pct}%`;
      appendNodes(track, fill);

      const foot = document.createElement('div');
      foot.className = 'relic-card__actions';
      const progTxt = document.createElement('span');
      progTxt.className = 'ec-status-msg';
      progTxt.textContent = `${unlocked ? ach.targetValue : clampedProg} / ${ach.targetValue}`;
      const rewardTxt = document.createElement('span');
      rewardTxt.className = unlocked ? 'ec-tag ec-tag--weaver' : 'ec-tag';
      rewardTxt.textContent = unlocked ? `Claimed +${ach.rewardShards} Shards` : `+${ach.rewardShards} Shards`;
      appendNodes(foot, progTxt, rewardTxt);

      appendNodes(card, top, desc, track, foot);
      appendNodes(grid, card);
    }

    appendNodes(this.bodyEl, grid);
    this.footerStatEl.textContent = `Achievements Unlocked: ${unlockedSet.size} / ${ACHIEVEMENTS.length}`;
  }

  private renderEndings(): void {
    const unlockedEndings = this.getMergedEndingsSet();
    const { preserver, breaker, weaver } = this.state.pathAffinity;
    const total = Math.max(1, preserver + breaker + weaver);

    // Path Alignment Meter
    const meterCard = document.createElement('div');
    meterCard.className = 'path-meter-card';

    const meterHead = document.createElement('div');
    meterHead.style.display = 'flex';
    meterHead.style.justifyContent = 'space-between';
    meterHead.style.alignItems = 'center';

    const h3 = document.createElement('h3');
    h3.className = 'upgrade-card__name';
    h3.textContent = 'Chrono Path Alignment';

    const dominantTag = document.createElement('span');
    dominantTag.className = `ec-tag ec-tag--${this.state.chronoPath}`;
    dominantTag.textContent = `Dominant: ${this.state.chronoPath}`;

    appendNodes(meterHead, h3, dominantTag);

    const bars = document.createElement('div');
    bars.className = 'path-meter-bars';

    const paths: Array<{ key: ChronoPath; label: string; score: number; color: string }> = [
      { key: 'preserver', label: 'Preserver', score: preserver, color: 'var(--path-preserver)' },
      { key: 'breaker', label: 'Breaker', score: breaker, color: 'var(--path-breaker)' },
      { key: 'weaver', label: 'Weaver', score: weaver, color: 'var(--path-weaver)' },
    ];

    for (const p of paths) {
      const col = document.createElement('div');
      const lbl = document.createElement('div');
      lbl.className = 'hud-bar-meta';
      lbl.innerHTML = `<span>${p.label}</span><span>${p.score} pts</span>`;
      const track = document.createElement('div');
      track.className = 'hud-bar-track';
      const fill = document.createElement('div');
      fill.className = 'hud-bar-fill';
      fill.style.background = p.color;
      fill.style.width = `${Math.round((p.score / total) * 100)}%`;
      appendNodes(track, fill);
      appendNodes(col, lbl, track);
      appendNodes(bars, col);
    }

    appendNodes(meterCard, meterHead, bars);

    // Endings Grid
    const grid = document.createElement('div');
    grid.className = 'endings-grid';

    const endingList: EndingData[] = [
      ENDINGS.ending_preserver,
      ENDINGS.ending_breaker,
      ENDINGS.ending_weaver,
    ];

    for (const ending of endingList) {
      const unlocked = unlockedEndings.has(ending.id);
      const card = document.createElement('article');
      card.className = `ending-card ending-card--${ending.path}${unlocked ? '' : ' is-locked'}`;
      card.id = `codex-ending-${ending.id}`;

      const badge = document.createElement('span');
      badge.className = `ec-tag ec-tag--${ending.path}`;
      badge.textContent = unlocked ? ending.badgeLabel : 'LOCKED ENDING';

      const title = document.createElement('h3');
      title.className = 'upgrade-card__name';
      title.textContent = unlocked ? ending.title : 'Unwritten Future';

      const sub = document.createElement('div');
      sub.className = 'upgrade-card__sub';
      sub.textContent = ending.subtitle;

      const quote = document.createElement('p');
      quote.className = 'relic-card__lore';
      quote.textContent = unlocked
        ? ending.narrationQuote
        : 'Reach Zero Hour Sanctum and complete Chronarch Solis’s trial along this Path to witness this epilogue.';

      appendNodes(card, badge, title, sub, quote);

      if (unlocked && this.callbacks.onReplayEnding) {
        const replayBtn = document.createElement('button');
        replayBtn.type = 'button';
        replayBtn.id = `btn-replay-${ending.id}`;
        replayBtn.className = 'ec-btn ec-btn--sm';
        replayBtn.textContent = 'View Epilogue Slides';
        replayBtn.addEventListener('click', () => {
          audioEngine.playSfx('ui_click', 0.65);
          this.callbacks.onReplayEnding?.(ending);
        });
        appendNodes(card, replayBtn);
      }

      appendNodes(grid, card);
    }

    appendNodes(this.bodyEl, meterCard, grid);
    this.footerStatEl.textContent = `Endings Witnessed: ${unlockedEndings.size} / 3`;
  }

  private makeStatCell(label: string, value: string): HTMLElement {
    const cell = document.createElement('div');
    cell.className = 'stat-cell';
    const l = document.createElement('div');
    l.className = 'stat-cell__label';
    l.textContent = label;
    const v = document.createElement('div');
    v.className = 'stat-cell__value';
    v.textContent = value;
    appendNodes(cell, l, v);
    return cell;
  }

  private render(): void {
    this.tabBestiaryBtn.classList.toggle('is-active', this.activeTab === 'bestiary');
    this.tabAchievementsBtn.classList.toggle('is-active', this.activeTab === 'achievements');
    this.tabEndingsBtn.classList.toggle('is-active', this.activeTab === 'endings');

    this.bodyEl.replaceChildren();
    if (this.activeTab === 'bestiary') {
      this.renderBestiary();
    } else if (this.activeTab === 'achievements') {
      this.renderAchievements();
    } else {
      this.renderEndings();
    }
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(state: CodexStateSnapshot, initialTab: CodexTab = 'bestiary'): void {
    this.state = state;
    this.activeTab = initialTab;
    this.render();
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('ui_open', 0.6);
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
