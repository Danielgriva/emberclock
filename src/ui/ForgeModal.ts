import { audioEngine } from '../audio';
import {
  RELICS,
  UPGRADES,
  getNextUpgradeTier,
  getUpgradeCumulativeBonus,
  type RelicData,
  type UpgradeTrackId,
} from '../data';
import type { ChronoPath, UpgradeLevels } from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export interface ForgeStateSnapshot {
  emberShards: number;
  chronoCores: number;
  upgrades: UpgradeLevels;
  unlockedRelics: readonly string[];
  equippedRelics: readonly string[];
  chronoPath: ChronoPath;
}

export interface ForgeModalCallbacks {
  onClose: () => void;
  onPurchaseUpgrade: (trackId: UpgradeTrackId) => boolean;
  onPurchaseRelic: (relicId: string) => boolean;
  onToggleEquipRelic: (relicId: string) => boolean;
}

type ForgeTab = 'upgrades' | 'relics';
type RelicFilter = 'all' | 'owned' | 'equipped';

const MAX_EQUIPPED_RELICS = 4;

export class ForgeModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: ForgeModalCallbacks;
  private tabUpgradesBtn!: HTMLButtonElement;
  private tabRelicsBtn!: HTMLButtonElement;
  private resourcesEl!: HTMLElement;
  private bodyEl!: HTMLElement;
  private feedbackEl!: HTMLElement;

  private activeTab: ForgeTab = 'upgrades';
  private relicFilter: RelicFilter = 'all';
  private state: ForgeStateSnapshot = {
    emberShards: 0,
    chronoCores: 0,
    upgrades: { blade: 0, astrolabe: 0, plating: 0, echoCore: 0, stasisLens: 0 },
    unlockedRelics: [],
    equippedRelics: [],
    chronoPath: 'weaver',
  };

  constructor(callbacks: ForgeModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'forge-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Chrono Forge and Relics');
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
    eyebrow.textContent = 'CRUCIBLE ANVIL • TEMPER & RELIC SOCKETRY';
    const title = document.createElement('h2');
    title.className = 'ec-modal__title';
    title.textContent = 'Chrono Forge';
    appendNodes(titleWrap, eyebrow, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-forge-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.textContent = 'Close [Esc]';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(header, titleWrap, closeBtn);

    // Tabs
    const tabs = document.createElement('div');
    tabs.className = 'ec-tabs';

    this.tabUpgradesBtn = document.createElement('button');
    this.tabUpgradesBtn.type = 'button';
    this.tabUpgradesBtn.id = 'tab-forge-upgrades';
    this.tabUpgradesBtn.className = 'ec-tab is-active';
    this.tabUpgradesBtn.textContent = 'Forge Upgrades (5 Tracks)';
    this.tabUpgradesBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.55);
      this.activeTab = 'upgrades';
      this.render();
    });

    this.tabRelicsBtn = document.createElement('button');
    this.tabRelicsBtn.type = 'button';
    this.tabRelicsBtn.id = 'tab-forge-relics';
    this.tabRelicsBtn.className = 'ec-tab';
    this.tabRelicsBtn.textContent = `Chrono Relics (${RELICS.length})`;
    this.tabRelicsBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.55);
      this.activeTab = 'relics';
      this.render();
    });

    appendNodes(tabs, this.tabUpgradesBtn, this.tabRelicsBtn);

    // Resource bar
    this.resourcesEl = document.createElement('div');
    this.resourcesEl.className = 'forge-resource-bar';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'ec-modal__body';

    const footer = document.createElement('footer');
    footer.className = 'ec-modal__footer';
    this.feedbackEl = document.createElement('span');
    this.feedbackEl.id = 'forge-feedback';
    this.feedbackEl.className = 'ec-status-msg';
    this.feedbackEl.textContent = 'Spend Cinder Shards to temper gear or acquire Chrono Relics.';
    appendNodes(footer, this.feedbackEl);

    appendNodes(modal, header, tabs, this.resourcesEl, this.bodyEl, footer);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  private renderResources(): void {
    this.resourcesEl.replaceChildren();

    const pills = document.createElement('div');
    pills.className = 'forge-resource-pills';

    const shards = document.createElement('span');
    shards.className = 'hud-currency';
    shards.innerHTML = `<span class="hud-currency__dot hud-currency__dot--shard"></span> Cinder Shards: <strong id="forge-shards-val">${Math.floor(this.state.emberShards)}</strong>`;

    const cores = document.createElement('span');
    cores.className = 'hud-currency';
    cores.innerHTML = `<span class="hud-currency__dot hud-currency__dot--core"></span> Chrono Cores: <strong id="forge-cores-val">${Math.floor(this.state.chronoCores)}</strong>`;

    const equipped = document.createElement('span');
    equipped.className = 'ec-tag';
    equipped.textContent = `Equipped Relics: ${this.state.equippedRelics.length} / ${MAX_EQUIPPED_RELICS}`;

    appendNodes(pills, shards, cores, equipped);

    const pathBadge = document.createElement('span');
    pathBadge.className = `ec-tag ec-tag--${this.state.chronoPath}`;
    pathBadge.textContent = `Path Resonance: ${this.state.chronoPath}`;

    appendNodes(this.resourcesEl, pills, pathBadge);
  }

  private renderUpgradesTab(): void {
    const grid = document.createElement('div');
    grid.className = 'upgrade-list';

    for (const track of UPGRADES) {
      const level = this.state.upgrades[track.id] ?? 0;
      const nextTier = getNextUpgradeTier(track.id, level);
      const currentBonus = getUpgradeCumulativeBonus(track.id, level);
      const isMaxed = nextTier === null;
      const needsCore =
        nextTier !== null &&
        track.coreCostFromLevel !== undefined &&
        nextTier.tier >= track.coreCostFromLevel;
      const canAffordShards = nextTier !== null && this.state.emberShards >= nextTier.cost;
      const canAffordCore = !needsCore || this.state.chronoCores >= 1;
      const canBuy = !isMaxed && canAffordShards && canAffordCore;

      const card = document.createElement('article');
      card.className = 'upgrade-card';
      card.id = `upgrade-card-${track.id}`;

      const top = document.createElement('div');
      top.className = 'upgrade-card__top';

      const info = document.createElement('div');
      const name = document.createElement('h3');
      name.className = 'upgrade-card__name';
      name.textContent = `${track.iconGlyph} ${track.name}`;
      const sub = document.createElement('div');
      sub.className = 'upgrade-card__sub';
      sub.textContent = `${track.subtitle} • Tier ${level} / ${track.maxLevel}`;
      appendNodes(info, name, sub);

      const levelTag = document.createElement('span');
      levelTag.className = isMaxed ? 'ec-tag ec-tag--mythic' : 'ec-tag';
      levelTag.textContent = isMaxed ? 'MAXED' : `LV ${level}`;
      appendNodes(top, info, levelTag);

      // Pips
      const pips = document.createElement('div');
      pips.className = 'upgrade-pips';
      for (let t = 1; t <= track.maxLevel; t++) {
        const pip = document.createElement('span');
        pip.className = t <= level ? 'upgrade-pip is-filled' : 'upgrade-pip';
        appendNodes(pips, pip);
      }

      const desc = document.createElement('p');
      desc.className = 'relic-card__desc';
      desc.textContent = track.description;

      // Stat Diff Preview
      const diff = document.createElement('div');
      diff.className = 'upgrade-card__diff';

      const curSpan = document.createElement('span');
      curSpan.textContent = `Current: +${currentBonus.primary} ${track.unit}`;

      const nextSpan = document.createElement('span');
      nextSpan.className = 'upgrade-card__diff-next';
      nextSpan.textContent = nextTier
        ? `Next (${nextTier.label}): ${nextTier.summary}`
        : 'Masterwork Forged';

      appendNodes(diff, curSpan, nextSpan);

      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.id = `btn-upgrade-${track.id}`;
      buyBtn.className = canBuy ? 'ec-btn ec-btn--primary' : 'ec-btn';
      buyBtn.disabled = !canBuy;
      buyBtn.textContent = isMaxed
        ? 'Fully Tempered'
        : `Forge Tier ${nextTier.tier} — ${nextTier.cost} Shards${needsCore ? ' + 1 Core' : ''}`;

      buyBtn.addEventListener('click', () => {
        const ok = this.callbacks.onPurchaseUpgrade(track.id);
        if (ok) {
          audioEngine.playSfx('anvil_forge', 0.85);
          this.setFeedback(`Forged ${track.name} Tier ${level + 1}!`, 'ok');
        } else {
          this.setFeedback('Insufficient Cinder Shards or Chrono Cores.', 'error');
        }
      });

      appendNodes(card, top, pips, desc, diff, buyBtn);
      appendNodes(grid, card);
    }

    appendNodes(this.bodyEl, grid);
  }

  private renderRelicsTab(): void {
    // Active Synergy Summary
    const equippedList: RelicData[] = this.state.equippedRelics
      .map((id) => RELICS.find((r) => r.id === id))
      .filter((r): r is RelicData => r !== undefined);

    const matchingPathCount = equippedList.filter(
      (r) => r.pathAffinity === this.state.chronoPath,
    ).length;

    const synergyBar = document.createElement('div');
    synergyBar.className = 'relic-synergy-bar';
    const synLeft = document.createElement('div');
    synLeft.textContent =
      equippedList.length === 0
        ? 'No Chrono Relics socketed. Equip up to 4 relics to build passive combat synergies.'
        : `Active Sockets (${equippedList.length}/${MAX_EQUIPPED_RELICS}): ${equippedList.map((r) => r.name).join(' • ')}`;

    const synRight = document.createElement('span');
    synRight.className =
      matchingPathCount >= 2 ? `ec-tag ec-tag--${this.state.chronoPath}` : 'ec-tag';
    synRight.textContent =
      matchingPathCount >= 2
        ? `${this.state.chronoPath.toUpperCase()} SYNERGY x${matchingPathCount}`
        : `Path Resonance: ${matchingPathCount}/2`;

    appendNodes(synergyBar, synLeft, synRight);

    // Filter Row
    const controls = document.createElement('div');
    controls.className = 'relic-controls-row';

    const filters = document.createElement('div');
    filters.className = 'relic-filter-group';

    const filterDefs: Array<{ id: RelicFilter; label: string }> = [
      { id: 'all', label: `All (${RELICS.length})` },
      { id: 'owned', label: `Owned (${this.state.unlockedRelics.length})` },
      { id: 'equipped', label: `Equipped (${this.state.equippedRelics.length})` },
    ];

    for (const def of filterDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-relic-filter-${def.id}`;
      btn.className =
        this.relicFilter === def.id ? 'ec-btn ec-btn--sm ec-btn--primary' : 'ec-btn ec-btn--sm';
      btn.textContent = def.label;
      btn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.5);
        this.relicFilter = def.id;
        this.render();
      });
      appendNodes(filters, btn);
    }

    appendNodes(controls, filters);

    const grid = document.createElement('div');
    grid.className = 'relic-grid';

    const filtered = RELICS.filter((r) => {
      if (this.relicFilter === 'owned') return this.state.unlockedRelics.includes(r.id);
      if (this.relicFilter === 'equipped') return this.state.equippedRelics.includes(r.id);
      return true;
    });

    for (const relic of filtered) {
      const owned = this.state.unlockedRelics.includes(relic.id);
      const equipped = this.state.equippedRelics.includes(relic.id);
      const matchesPath = relic.pathAffinity === this.state.chronoPath;

      const card = document.createElement('article');
      card.className = equipped ? 'relic-card is-equipped' : 'relic-card';
      card.id = `relic-card-${relic.id}`;

      const head = document.createElement('div');
      head.className = 'relic-card__head';

      const leftHead = document.createElement('div');
      leftHead.style.display = 'flex';
      leftHead.style.gap = '10px';
      leftHead.style.alignItems = 'center';

      const icon = document.createElement('div');
      icon.className = 'relic-card__icon';
      icon.textContent = relic.iconSymbol;

      const titleBlock = document.createElement('div');
      const title = document.createElement('h3');
      title.className = 'relic-card__title';
      title.textContent = relic.name;
      const sub = document.createElement('div');
      sub.className = 'upgrade-card__sub';
      sub.textContent = relic.subtitle;
      appendNodes(titleBlock, title, sub);

      appendNodes(leftHead, icon, titleBlock);

      const tagsWrap = document.createElement('div');
      tagsWrap.style.display = 'flex';
      tagsWrap.style.flexDirection = 'column';
      tagsWrap.style.alignItems = 'flex-end';
      tagsWrap.style.gap = '4px';

      const rarityTag = document.createElement('span');
      rarityTag.className = `ec-tag ec-tag--${relic.rarity}`;
      rarityTag.textContent = relic.rarity;
      appendNodes(tagsWrap, rarityTag);

      if (relic.pathAffinity !== 'neutral') {
        const synTag = document.createElement('span');
        synTag.className = `ec-tag ec-tag--${relic.pathAffinity}`;
        synTag.textContent = matchesPath ? `★ ${relic.pathAffinity}` : relic.pathAffinity;
        appendNodes(tagsWrap, synTag);
      }

      appendNodes(head, leftHead, tagsWrap);

      const desc = document.createElement('p');
      desc.className = 'relic-card__desc';
      desc.textContent = relic.description;

      const lore = document.createElement('p');
      lore.className = 'relic-card__lore';
      lore.textContent = relic.lore;

      const actions = document.createElement('div');
      actions.className = 'relic-card__actions';

      const summary = document.createElement('span');
      summary.className = 'ec-status-msg';
      summary.textContent = owned ? (equipped ? 'Socketed' : 'In Vault') : `Ch. ${relic.chapter}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-relic-action-${relic.id}`;

      if (!owned) {
        const canBuy = this.state.emberShards >= relic.cost;
        btn.className = canBuy ? 'ec-btn ec-btn--sm ec-btn--primary' : 'ec-btn ec-btn--sm';
        btn.disabled = !canBuy;
        btn.textContent = `Buy — ${relic.cost} Shards`;
        btn.addEventListener('click', () => {
          const ok = this.callbacks.onPurchaseRelic(relic.id);
          if (ok) {
            audioEngine.playSfx('pickup_relic', 0.85);
            this.setFeedback(`Acquired ${relic.name}!`, 'ok');
          } else {
            this.setFeedback('Not enough Cinder Shards.', 'error');
          }
        });
      } else if (equipped) {
        btn.className = 'ec-btn ec-btn--sm ec-btn--ember';
        btn.textContent = 'Unequip';
        btn.addEventListener('click', () => {
          const ok = this.callbacks.onToggleEquipRelic(relic.id);
          if (ok) {
            audioEngine.playSfx('ui_click', 0.65);
            this.setFeedback(`Unequipped ${relic.name}.`, 'ok');
          }
        });
      } else {
        const hasSlot = this.state.equippedRelics.length < MAX_EQUIPPED_RELICS;
        btn.className = hasSlot ? 'ec-btn ec-btn--sm ec-btn--verdigris' : 'ec-btn ec-btn--sm';
        btn.disabled = !hasSlot;
        btn.textContent = hasSlot ? 'Equip' : 'Slots Full (4/4)';
        btn.addEventListener('click', () => {
          const ok = this.callbacks.onToggleEquipRelic(relic.id);
          if (ok) {
            audioEngine.playSfx('gear_lock', 0.75);
            this.setFeedback(`Socketed ${relic.name}!`, 'ok');
          }
        });
      }

      appendNodes(actions, summary, btn);
      appendNodes(card, head, desc, lore, actions);
      appendNodes(grid, card);
    }

    appendNodes(this.bodyEl, synergyBar, controls, grid);
  }

  private setFeedback(text: string, tone: 'neutral' | 'ok' | 'error' = 'neutral'): void {
    this.feedbackEl.textContent = text;
    this.feedbackEl.className =
      tone === 'ok'
        ? 'ec-status-msg is-ok'
        : tone === 'error'
          ? 'ec-status-msg is-error'
          : 'ec-status-msg';
  }

  private render(): void {
    this.tabUpgradesBtn.classList.toggle('is-active', this.activeTab === 'upgrades');
    this.tabRelicsBtn.classList.toggle('is-active', this.activeTab === 'relics');
    this.renderResources();
    this.bodyEl.replaceChildren();
    if (this.activeTab === 'upgrades') {
      this.renderUpgradesTab();
    } else {
      this.renderRelicsTab();
    }
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(state: ForgeStateSnapshot, initialTab: ForgeTab = 'upgrades'): void {
    this.state = state;
    this.activeTab = initialTab;
    this.render();
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('ui_open', 0.6);
  }

  public updateState(state: ForgeStateSnapshot): void {
    this.state = state;
    if (this.isOpen()) {
      this.render();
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
