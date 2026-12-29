import { getPortraitUrl } from '../assets/manifest';
import { audioEngine } from '../audio';
import { getRelicById } from '../data';
import type { BossId, ChronoPath } from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export interface AbilityCooldownSnapshot {
  slashComboStep: 0 | 1 | 2 | 3;
  slashCooldown: number;
  slashMaxCooldown: number;
  parryCooldown: number;
  parryMaxCooldown: number;
  parryActive: boolean;
  dashCharges: number;
  maxDashCharges: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  stasisCooldown: number;
  stasisMaxCooldown: number;
  stasisActive: boolean;
  rewindCooldown: number;
  rewindMaxCooldown: number;
  echoActive: boolean;
}

export interface BossHudState {
  id: BossId;
  name: string;
  title: string;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  phase: 1 | 2 | 3;
  maxPhases: 2 | 3;
  portraitKey?: string;
}

export interface HudStateSnapshot {
  hp: number;
  maxHp: number;
  chrono: number;
  maxChrono: number;
  overdriveActive: boolean;
  emberShards: number;
  chronoCores: number;
  equippedRelics: readonly string[];
  chronoPath: ChronoPath;
  chapterTitle: string;
  objectiveText: string;
  timerMs: number;
  comboCount: number;
  abilities: AbilityCooldownSnapshot;
  boss: BossHudState | null;
  interactPrompt: string | null;
  fps?: number;
  showFps?: boolean;
  muted?: boolean;
}

export interface HudCallbacks {
  onOpenTimeline: () => void;
  onOpenForge: () => void;
  onOpenCodex: () => void;
  onOpenPause: () => void;
  onToggleMute: () => void;
  onToggleFullscreen?: () => void;
  onOpenNexus?: () => void;
}

const RING_RADIUS = 23;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatSpeedrunTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function getComboRankCode(combo: number): 'D' | 'C' | 'B' | 'A' | 'S' | 'SSS' {
  if (combo >= 40) return 'SSS';
  if (combo >= 25) return 'S';
  if (combo >= 15) return 'A';
  if (combo >= 8) return 'B';
  if (combo >= 3) return 'C';
  return 'D';
}

function getComboTierLabel(combo: number): string {
  if (combo >= 40) return 'ZERO HOUR';
  if (combo >= 25) return 'CLOCKWORK FURY';
  if (combo >= 15) return 'SOLAR CADENCE';
  if (combo >= 8) return 'ESCAPEMENT';
  return 'STREAK';
}

function formatPathLabel(path: ChronoPath): string {
  if (path === 'preserver') return 'Preserver';
  if (path === 'breaker') return 'Breaker';
  return 'Weaver';
}

interface AbilitySlotEls {
  wrap: HTMLElement;
  ring: SVGCircleElement;
  cdText: HTMLElement;
  chargesWrap?: HTMLElement;
  nameEl: HTMLElement;
}

export class HUD {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;

  // Vitals elements
  private hpTextEl!: HTMLElement;
  private hpFillEl!: HTMLElement;
  private hpLagEl!: HTMLElement;
  private chronoTextEl!: HTMLElement;
  private chronoFillEl!: HTMLElement;
  private shardsValEl!: HTMLElement;
  private coresValEl!: HTMLElement;
  private pathBadgeEl!: HTMLElement;
  private relicsStripEl!: HTMLElement;

  // Center elements
  private chapterTitleEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private objectiveEl!: HTMLElement;
  private comboWrapEl!: HTMLElement;
  private comboRankEl!: HTMLElement;
  private comboCountEl!: HTMLElement;
  private comboLabelEl!: HTMLElement;

  // Boss bar elements
  private bossWrapEl!: HTMLElement;
  private bossPortraitEl!: HTMLImageElement;
  private bossNameEl!: HTMLElement;
  private bossTitleEl!: HTMLElement;
  private bossPhasesEl!: HTMLElement;
  private bossHpFillEl!: HTMLElement;
  private bossHpLagEl!: HTMLElement;
  private bossSegmentsEl!: HTMLElement;
  private bossShieldTrackEl!: HTMLElement;
  private bossShieldFillEl!: HTMLElement;

  // Right elements
  private muteBtnEl!: HTMLButtonElement;
  private muteIconEl!: HTMLElement;
  private muteLabelEl!: HTMLElement;
  private fpsEl!: HTMLElement;

  // Bottom elements
  private interactBannerEl!: HTMLElement;
  private interactTextEl!: HTMLElement;
  private abilitySlots!: {
    slash: AbilitySlotEls;
    parry: AbilitySlotEls;
    dash: AbilitySlotEls;
    stasis: AbilitySlotEls;
    rewind: AbilitySlotEls;
    overdrive: AbilitySlotEls;
  };

  // Cached values to prevent 60fps DOM thrashing
  private lastHp = -1;
  private lastMaxHp = -1;
  private lagHpRatio = 1;
  private lastChrono = -1;
  private lastMaxChrono = -1;
  private lastOverdrive = false;
  private lastShards = -1;
  private lastCores = -1;
  private lastPath: ChronoPath | '' = '';
  private lastRelicsKey = '';
  private lastChapterTitle = '';
  private lastObjective = '';
  private lastTimerStr = '';
  private lastCombo = -1;
  private lastInteract: string | null = null;
  private lastFpsStr = '';
  private lastShowFps = false;
  private lastMuted = false;

  private lastBossId: BossId | null = null;
  private lastBossHp = -1;
  private lastBossMaxHp = -1;
  private bossLagRatio = 1;
  private lastBossShield = -1;
  private lastBossPhase = -1;
  private lastBossMaxPhases = -1;

  private lastDashKey = '';
  private lastSlashKey = '';
  private lastParryKey = '';
  private lastStasisKey = '';
  private lastRewindKey = '';
  private lastOverdriveHotbarKey = '';

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.id = 'combat-hud';
    this.root.className = 'hud is-hidden';
    this.root.setAttribute('aria-label', 'Combat Heads-Up Display');
    this.buildDom();
  }

  private buildDom(): void {
    const top = document.createElement('div');
    top.className = 'hud__top';

    // === TOP-LEFT: VITALS ===
    const vitals = document.createElement('div');
    vitals.className = 'hud-vitals';
    vitals.id = 'hud-vitals';

    // HP Bar
    const hpRow = document.createElement('div');
    hpRow.className = 'hud-bar-row';
    const hpMeta = document.createElement('div');
    hpMeta.className = 'hud-bar-meta';
    const hpLbl = document.createElement('span');
    hpLbl.className = 'hud-bar-label';
    hpLbl.textContent = 'Vitality';
    this.hpTextEl = document.createElement('span');
    this.hpTextEl.id = 'hud-hp-text';
    this.hpTextEl.textContent = '100 / 100';
    appendNodes(hpMeta, hpLbl, this.hpTextEl);

    const hpTrack = document.createElement('div');
    hpTrack.className = 'hud-bar-track';
    this.hpLagEl = document.createElement('div');
    this.hpLagEl.className = 'hud-bar-lag';
    this.hpLagEl.style.width = '100%';
    this.hpFillEl = document.createElement('div');
    this.hpFillEl.className = 'hud-bar-fill hud-bar-fill--hp';
    this.hpFillEl.style.width = '100%';
    appendNodes(hpTrack, this.hpLagEl, this.hpFillEl);
    appendNodes(hpRow, hpMeta, hpTrack);

    // Chrono Bar
    const chronoRow = document.createElement('div');
    chronoRow.className = 'hud-bar-row';
    const chronoMeta = document.createElement('div');
    chronoMeta.className = 'hud-bar-meta';
    const chronoLbl = document.createElement('span');
    chronoLbl.className = 'hud-bar-label';
    chronoLbl.textContent = 'Chrono Energy';
    this.chronoTextEl = document.createElement('span');
    this.chronoTextEl.id = 'hud-chrono-text';
    this.chronoTextEl.textContent = '100 / 100';
    appendNodes(chronoMeta, chronoLbl, this.chronoTextEl);

    const chronoTrack = document.createElement('div');
    chronoTrack.className = 'hud-bar-track hud-bar-track--chrono';
    this.chronoFillEl = document.createElement('div');
    this.chronoFillEl.className = 'hud-bar-fill hud-bar-fill--chrono';
    this.chronoFillEl.style.width = '100%';
    appendNodes(chronoTrack, this.chronoFillEl);
    appendNodes(chronoRow, chronoMeta, chronoTrack);

    // Resources + Chrono Path
    const resRow = document.createElement('div');
    resRow.className = 'hud-resources';

    const curGroup = document.createElement('div');
    curGroup.className = 'hud-currency-group';

    const shardsEl = document.createElement('span');
    shardsEl.className = 'hud-currency';
    shardsEl.title = 'Cinder Shards';
    const shardDot = document.createElement('span');
    shardDot.className = 'hud-currency__dot hud-currency__dot--shard';
    this.shardsValEl = document.createElement('span');
    this.shardsValEl.id = 'hud-shards-count';
    this.shardsValEl.textContent = '0';
    appendNodes(shardsEl, shardDot, this.shardsValEl);

    const coresEl = document.createElement('span');
    coresEl.className = 'hud-currency';
    coresEl.title = 'Chrono Cores';
    const coreDot = document.createElement('span');
    coreDot.className = 'hud-currency__dot hud-currency__dot--core';
    this.coresValEl = document.createElement('span');
    this.coresValEl.id = 'hud-cores-count';
    this.coresValEl.textContent = '0';
    appendNodes(coresEl, coreDot, this.coresValEl);

    appendNodes(curGroup, shardsEl, coresEl);

    this.pathBadgeEl = document.createElement('span');
    this.pathBadgeEl.id = 'hud-path-badge';
    this.pathBadgeEl.className = 'ec-tag ec-tag--weaver';
    this.pathBadgeEl.textContent = 'Weaver';

    appendNodes(resRow, curGroup, this.pathBadgeEl);

    // Active Relics Strip
    this.relicsStripEl = document.createElement('div');
    this.relicsStripEl.className = 'hud-relics-strip';
    this.relicsStripEl.id = 'hud-relics-strip';

    appendNodes(vitals, hpRow, chronoRow, resRow, this.relicsStripEl);

    // === TOP-CENTER: CHAPTER, OBJECTIVE, TIMER, COMBO & BOSS BAR ===
    const center = document.createElement('div');
    center.className = 'hud-center';

    const objBar = document.createElement('div');
    objBar.className = 'hud-objective-bar';
    const chapRow = document.createElement('div');
    chapRow.className = 'hud-chapter-row';

    this.chapterTitleEl = document.createElement('span');
    this.chapterTitleEl.className = 'hud-chapter-title';
    this.chapterTitleEl.id = 'hud-chapter-title';
    this.chapterTitleEl.textContent = 'Chapter I — The Sunless Foundry';

    this.timerEl = document.createElement('span');
    this.timerEl.className = 'hud-timer';
    this.timerEl.id = 'hud-speedrun-timer';
    this.timerEl.textContent = '00:00.00';

    appendNodes(chapRow, this.chapterTitleEl, this.timerEl);

    this.objectiveEl = document.createElement('div');
    this.objectiveEl.className = 'hud-objective-text';
    this.objectiveEl.id = 'hud-objective-text';
    this.objectiveEl.textContent = 'Unseal the Foundry Gate';

    appendNodes(objBar, chapRow, this.objectiveEl);

    // Combo Counter (compact inline badge with D/C/B/A/S/SSS rank)
    this.comboWrapEl = document.createElement('div');
    this.comboWrapEl.className = 'hud-combo';
    this.comboWrapEl.id = 'hud-combo-badge';
    this.comboRankEl = document.createElement('span');
    this.comboRankEl.className = 'hud-combo__rank';
    this.comboRankEl.id = 'hud-combo-rank';
    this.comboRankEl.textContent = 'D';
    this.comboCountEl = document.createElement('span');
    this.comboCountEl.className = 'hud-combo__count';
    this.comboCountEl.textContent = '0x';
    this.comboLabelEl = document.createElement('span');
    this.comboLabelEl.className = 'hud-combo__label';
    this.comboLabelEl.textContent = 'STREAK';
    appendNodes(this.comboWrapEl, this.comboRankEl, this.comboCountEl, this.comboLabelEl);

    // Boss HP Bar
    this.bossWrapEl = document.createElement('div');
    this.bossWrapEl.className = 'hud-boss is-hidden';
    this.bossWrapEl.id = 'hud-boss-bar';

    const bossRow = document.createElement('div');
    bossRow.className = 'hud-boss__row';

    this.bossPortraitEl = document.createElement('img');
    this.bossPortraitEl.className = 'hud-boss__portrait';
    this.bossPortraitEl.alt = 'Boss Portrait';

    const bossInfo = document.createElement('div');
    bossInfo.className = 'hud-boss__info';

    const bossHeader = document.createElement('div');
    bossHeader.className = 'hud-boss__header';

    const bossNameWrap = document.createElement('div');
    this.bossNameEl = document.createElement('span');
    this.bossNameEl.className = 'hud-boss__name';
    this.bossNameEl.id = 'hud-boss-name';
    this.bossTitleEl = document.createElement('span');
    this.bossTitleEl.className = 'hud-boss__title';
    appendNodes(bossNameWrap, this.bossNameEl, this.bossTitleEl);

    this.bossPhasesEl = document.createElement('div');
    this.bossPhasesEl.className = 'hud-boss__phases';
    appendNodes(bossHeader, bossNameWrap, this.bossPhasesEl);

    const bossTrack = document.createElement('div');
    bossTrack.className = 'hud-boss__track';
    this.bossHpLagEl = document.createElement('div');
    this.bossHpLagEl.className = 'hud-bar-lag';
    this.bossHpLagEl.style.width = '100%';
    this.bossHpFillEl = document.createElement('div');
    this.bossHpFillEl.className = 'hud-bar-fill hud-bar-fill--hp';
    this.bossHpFillEl.style.width = '100%';
    this.bossSegmentsEl = document.createElement('div');
    this.bossSegmentsEl.className = 'hud-boss__segments';
    appendNodes(bossTrack, this.bossHpLagEl, this.bossHpFillEl, this.bossSegmentsEl);

    this.bossShieldTrackEl = document.createElement('div');
    this.bossShieldTrackEl.className = 'hud-boss__shield-track is-hidden';
    this.bossShieldFillEl = document.createElement('div');
    this.bossShieldFillEl.className = 'hud-boss__shield-fill';
    this.bossShieldFillEl.style.width = '0%';
    appendNodes(this.bossShieldTrackEl, this.bossShieldFillEl);

    appendNodes(bossInfo, bossHeader, bossTrack, this.bossShieldTrackEl);
    appendNodes(bossRow, this.bossPortraitEl, bossInfo);
    appendNodes(this.bossWrapEl, bossRow);

    appendNodes(center, objBar, this.comboWrapEl, this.bossWrapEl);

    // === TOP-RIGHT: QUICK ACTIONS & MINIMAP BEZEL ===
    const right = document.createElement('div');
    right.className = 'hud-right';

    const actions = document.createElement('div');
    actions.className = 'hud-actions';

    const timelineBtn = this.makeQuickBtn('btn-hud-timeline', 'T', 'Timeline', '⧖', () =>
      this.callbacks.onOpenTimeline(),
    );
    const forgeBtn = this.makeQuickBtn('btn-hud-forge', 'Tab', 'Forge', '⚒', () =>
      this.callbacks.onOpenForge(),
    );
    const codexBtn = this.makeQuickBtn('btn-hud-codex', 'C', 'Codex', '◈', () =>
      this.callbacks.onOpenCodex(),
    );
    const pauseBtn = this.makeQuickBtn('btn-hud-pause', 'Esc', 'Pause', '❚❚', () =>
      this.callbacks.onOpenPause(),
    );

    this.muteBtnEl = document.createElement('button');
    this.muteBtnEl.type = 'button';
    this.muteBtnEl.id = 'btn-hud-mute';
    this.muteBtnEl.className = 'hud-action-btn';
    this.muteBtnEl.title = 'Toggle Audio Mute';
    this.muteBtnEl.setAttribute('aria-label', 'Toggle Audio Mute');

    this.muteIconEl = document.createElement('span');
    this.muteIconEl.className = 'hud-action-btn__icon';
    this.muteIconEl.setAttribute('aria-hidden', 'true');
    this.muteIconEl.textContent = '🔊';

    this.muteLabelEl = document.createElement('span');
    this.muteLabelEl.className = 'hud-action-btn__label';
    this.muteLabelEl.textContent = 'SFX ON';

    appendNodes(this.muteBtnEl, this.muteIconEl, this.muteLabelEl);
    this.muteBtnEl.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });

    if (this.callbacks.onOpenNexus) {
      const nexusBtn = this.makeQuickBtn('btn-hud-nexus', 'N', 'Nexus', '✦', () =>
        this.callbacks.onOpenNexus?.(),
      );
      nexusBtn.classList.add('hud-action-btn--desktop-only');
      appendNodes(actions, nexusBtn);
    }

    appendNodes(actions, timelineBtn, forgeBtn, codexBtn, pauseBtn, this.muteBtnEl);

    const canFullscreen =
      typeof document !== 'undefined' &&
      Boolean(
        document.fullscreenEnabled ||
          (document as unknown as { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled,
      );
    if (canFullscreen && this.callbacks.onToggleFullscreen) {
      const fsBtn = document.createElement('button');
      fsBtn.type = 'button';
      fsBtn.id = 'btn-hud-fullscreen';
      fsBtn.className = 'hud-action-btn hud-action-btn--icon-only';
      fsBtn.title = 'Toggle Fullscreen';
      fsBtn.setAttribute('aria-label', 'Toggle Fullscreen');
      fsBtn.textContent = '⛶';
      fsBtn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.55);
        this.callbacks.onToggleFullscreen?.();
      });
      appendNodes(actions, fsBtn);
    }

    this.fpsEl = document.createElement('div');
    this.fpsEl.id = 'hud-fps-counter';
    this.fpsEl.className = 'hud-fps is-hidden';
    this.fpsEl.textContent = '60 FPS';

    const minimapBezel = document.createElement('div');
    minimapBezel.id = 'hud-minimap-bezel';
    minimapBezel.className = 'hud-minimap-bezel';
    const minimapLabel = document.createElement('span');
    minimapLabel.className = 'hud-minimap-bezel__label';
    minimapLabel.textContent = 'Astrolabe';
    appendNodes(minimapBezel, minimapLabel);

    appendNodes(right, actions, this.fpsEl, minimapBezel);

    appendNodes(top, vitals, center, right);

    // === BOTTOM ROW ===
    const bottom = document.createElement('div');
    bottom.className = 'hud__bottom';

    const leftBottom = document.createElement('div');
    leftBottom.className = 'hud-left-bottom';

    this.interactBannerEl = document.createElement('div');
    this.interactBannerEl.id = 'hud-interact-banner';
    this.interactBannerEl.className = 'hud-interact-banner is-hidden';
    const fKey = document.createElement('span');
    fKey.className = 'ec-keycap';
    fKey.textContent = 'F';
    this.interactTextEl = document.createElement('span');
    this.interactTextEl.textContent = 'Interact';
    appendNodes(this.interactBannerEl, fKey, this.interactTextEl);

    const hintStrip = document.createElement('div');
    hintStrip.className = 'hud-controls-hint';
    hintStrip.innerHTML =
      '<span><kbd class="ec-keycap">WASD</kbd> Move</span>' +
      '<span><kbd class="ec-keycap">LMB</kbd> Slash</span>' +
      '<span><kbd class="ec-keycap">RMB</kbd> Parry</span>' +
      '<span><kbd class="ec-keycap">Space</kbd> Dash</span>' +
      '<span><kbd class="ec-keycap">Q</kbd> Stasis</span>' +
      '<span><kbd class="ec-keycap">E</kbd> Rewind</span>' +
      '<span><kbd class="ec-keycap">R</kbd> Overdrive</span>';

    appendNodes(leftBottom, this.interactBannerEl, hintStrip);

    // Ability Hotbar (6 slots including [R] Overdrive)
    const hotbar = document.createElement('div');
    hotbar.className = 'hud-hotbar';
    hotbar.id = 'hud-ability-hotbar';

    const slashSlot = this.createAbilitySlot('hud-ability-slash', 'LMB/J', 'Slash', '⚔', false, false);
    const parrySlot = this.createAbilitySlot('hud-ability-parry', 'RMB/K', 'Parry', '◈', false, false);
    const dashSlot = this.createAbilitySlot('hud-ability-dash', 'Space', 'Dash', '»', false, true);
    const stasisSlot = this.createAbilitySlot('hud-ability-stasis', 'Q', 'Stasis', '⏳', true, false);
    const rewindSlot = this.createAbilitySlot('hud-ability-rewind', 'E', 'Rewind', '↺', true, false);
    const overdriveSlot = this.createAbilitySlot('hotbar-overdrive', 'R', 'Overdrive', '✦', true, false);
    overdriveSlot.wrap.classList.add('hud-ability--overdrive');

    this.abilitySlots = {
      slash: slashSlot,
      parry: parrySlot,
      dash: dashSlot,
      stasis: stasisSlot,
      rewind: rewindSlot,
      overdrive: overdriveSlot,
    };

    appendNodes(
      hotbar,
      slashSlot.wrap,
      parrySlot.wrap,
      dashSlot.wrap,
      stasisSlot.wrap,
      rewindSlot.wrap,
      overdriveSlot.wrap,
    );

    const rightSpacer = document.createElement('div');
    appendNodes(bottom, leftBottom, hotbar, rightSpacer);

    appendNodes(this.root, top, bottom);
  }

  private makeQuickBtn(
    id: string,
    keyLabel: string,
    label: string,
    mobileIcon: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'hud-action-btn';
    btn.setAttribute('aria-label', label);

    const kbd = document.createElement('span');
    kbd.className = 'ec-keycap hud-action-btn__key';
    kbd.textContent = keyLabel;

    const icon = document.createElement('span');
    icon.className = 'hud-action-btn__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = mobileIcon;

    const text = document.createElement('span');
    text.className = 'hud-action-btn__label';
    text.textContent = label;

    appendNodes(btn, kbd, icon, text);
    btn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.65);
      onClick();
    });
    return btn;
  }

  private createAbilitySlot(
    id: string,
    keycap: string,
    name: string,
    icon: string,
    isChrono: boolean,
    hasCharges: boolean,
  ): AbilitySlotEls {
    const wrap = document.createElement('div');
    wrap.id = id;
    wrap.className = isChrono
      ? 'hud-ability hud-ability--chrono is-ready'
      : 'hud-ability is-ready';

    const dial = document.createElement('div');
    dial.className = 'hud-ability__dial';

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'hud-ability__svg');
    svg.setAttribute('viewBox', '0 0 54 54');

    const bgCircle = document.createElementNS(svgNS, 'circle');
    bgCircle.setAttribute('class', 'hud-ability__ring-bg');
    bgCircle.setAttribute('cx', '27');
    bgCircle.setAttribute('cy', '27');
    bgCircle.setAttribute('r', String(RING_RADIUS));

    const fgCircle = document.createElementNS(svgNS, 'circle');
    fgCircle.setAttribute('class', 'hud-ability__ring-fg');
    fgCircle.setAttribute('cx', '27');
    fgCircle.setAttribute('cy', '27');
    fgCircle.setAttribute('r', String(RING_RADIUS));
    fgCircle.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
    fgCircle.setAttribute('stroke-dashoffset', '0');

    appendNodes(svg, bgCircle, fgCircle);

    const iconEl = document.createElement('span');
    iconEl.className = 'hud-ability__icon';
    iconEl.textContent = icon;

    const cdText = document.createElement('span');
    cdText.className = 'hud-ability__cd-text is-hidden';

    appendNodes(dial, svg, iconEl, cdText);

    let chargesWrap: HTMLElement | undefined;
    if (hasCharges) {
      chargesWrap = document.createElement('div');
      chargesWrap.className = 'hud-ability__charges';
      appendNodes(dial, chargesWrap);
    }

    const meta = document.createElement('div');
    meta.className = 'hud-ability__meta';

    const keyEl = document.createElement('span');
    keyEl.className = 'ec-keycap';
    keyEl.textContent = keycap;

    const nameEl = document.createElement('span');
    nameEl.className = 'hud-ability__name';
    nameEl.textContent = name;

    appendNodes(meta, keyEl, nameEl);
    appendNodes(wrap, dial, meta);

    return { wrap, ring: fgCircle, cdText, chargesWrap, nameEl };
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.root);
  }

  public show(): void {
    this.root.classList.remove('is-hidden');
  }

  public hide(): void {
    this.root.classList.add('is-hidden');
  }

  public update(state: HudStateSnapshot): void {
    // 1. HP + Smooth Lag Bar
    const hp = Math.max(0, Math.round(state.hp));
    const maxHp = Math.max(1, Math.round(state.maxHp));
    const hpRatio = Math.min(1, hp / maxHp);

    if (hp !== this.lastHp || maxHp !== this.lastMaxHp) {
      this.lastHp = hp;
      this.lastMaxHp = maxHp;
      this.hpTextEl.textContent = `${hp} / ${maxHp}`;
      this.hpFillEl.style.width = `${(hpRatio * 100).toFixed(2)}%`;

      if (hpRatio > this.lagHpRatio) {
        // Snap lag bar immediately upward on heal (no brass delay trail)
        this.hpLagEl.style.transition = 'none';
        this.lagHpRatio = hpRatio;
        this.hpLagEl.style.width = `${(hpRatio * 100).toFixed(2)}%`;
        void this.hpLagEl.offsetWidth;
        this.hpLagEl.style.transition = '';
      } else {
        this.lagHpRatio = hpRatio;
        this.hpLagEl.style.width = `${(hpRatio * 100).toFixed(2)}%`;
      }
    }

    // 2. Chrono Energy & Desktop Overdrive [R] Hotbar Ring
    const chrono = Math.max(0, Math.round(state.chrono));
    const maxChrono = Math.max(1, Math.round(state.maxChrono));
    if (
      chrono !== this.lastChrono ||
      maxChrono !== this.lastMaxChrono ||
      state.overdriveActive !== this.lastOverdrive
    ) {
      this.lastChrono = chrono;
      this.lastMaxChrono = maxChrono;
      this.lastOverdrive = state.overdriveActive;
      this.chronoTextEl.textContent = state.overdriveActive
        ? `OVERDRIVE ${chrono}`
        : `${chrono} / ${maxChrono}`;
      const ratio = Math.min(1, chrono / maxChrono);
      this.chronoFillEl.style.width = `${(ratio * 100).toFixed(2)}%`;
      this.chronoFillEl.className = state.overdriveActive
        ? 'hud-bar-fill hud-bar-fill--overdrive'
        : 'hud-bar-fill hud-bar-fill--chrono';

      const odChargeRatio = state.overdriveActive ? 1 : Math.min(1, chrono / 100);
      const odReady = state.overdriveActive || chrono >= 100;
      const odKey = `${state.overdriveActive}:${odReady}:${Math.round(odChargeRatio * 100)}`;
      if (odKey !== this.lastOverdriveHotbarKey) {
        this.lastOverdriveHotbarKey = odKey;
        const odSlot = this.abilitySlots.overdrive;
        odSlot.wrap.classList.toggle('is-active', state.overdriveActive);
        odSlot.wrap.classList.toggle('is-ready', odReady && !state.overdriveActive);
        odSlot.wrap.classList.toggle('is-cooldown', !odReady);
        odSlot.ring.setAttribute(
          'stroke-dashoffset',
          (RING_CIRCUMFERENCE * (1 - odChargeRatio)).toFixed(1),
        );
        odSlot.nameEl.textContent = state.overdriveActive
          ? 'ACTIVE'
          : odReady
            ? 'READY!'
            : `${Math.min(99, chrono)}%`;
      }
    }

    // 3. Resources & Path
    if (state.emberShards !== this.lastShards) {
      this.lastShards = state.emberShards;
      this.shardsValEl.textContent = String(Math.floor(state.emberShards));
    }
    if (state.chronoCores !== this.lastCores) {
      this.lastCores = state.chronoCores;
      this.coresValEl.textContent = String(Math.floor(state.chronoCores));
    }
    if (state.chronoPath !== this.lastPath) {
      this.lastPath = state.chronoPath;
      this.pathBadgeEl.className = `ec-tag ec-tag--${state.chronoPath}`;
      this.pathBadgeEl.textContent = formatPathLabel(state.chronoPath);
    }

    // 4. Relics Strip (diff by joined ids)
    const relicsKey = state.equippedRelics.join(',');
    if (relicsKey !== this.lastRelicsKey) {
      this.lastRelicsKey = relicsKey;
      this.renderRelicsStrip(state.equippedRelics);
    }

    // 5. Chapter, Objective & Timer
    if (state.chapterTitle !== this.lastChapterTitle) {
      this.lastChapterTitle = state.chapterTitle;
      this.chapterTitleEl.textContent = state.chapterTitle;
    }
    if (state.objectiveText !== this.lastObjective) {
      this.lastObjective = state.objectiveText;
      this.objectiveEl.textContent = state.objectiveText;
    }
    const timerStr = formatSpeedrunTime(state.timerMs);
    if (timerStr !== this.lastTimerStr) {
      this.lastTimerStr = timerStr;
      this.timerEl.textContent = timerStr;
    }

    // 6. Combo Counter + Rank (D/C/B/A/S/SSS)
    if (state.comboCount !== this.lastCombo) {
      const increased = state.comboCount > this.lastCombo && state.comboCount >= 2;
      this.lastCombo = state.comboCount;
      if (state.comboCount >= 2) {
        const rank = getComboRankCode(state.comboCount);
        this.comboWrapEl.classList.add('is-active');
        this.comboWrapEl.setAttribute('data-rank', rank);
        this.comboRankEl.textContent = rank;
        this.comboCountEl.textContent = `${state.comboCount}x`;
        this.comboLabelEl.textContent = getComboTierLabel(state.comboCount);
        if (increased) {
          this.comboWrapEl.classList.remove('is-pulse');
          void this.comboWrapEl.offsetWidth;
          this.comboWrapEl.classList.add('is-pulse');
        }
      } else {
        this.comboWrapEl.classList.remove('is-active', 'is-pulse');
      }
    }

    // 7. Boss HP Bar
    this.updateBossBar(state.boss);

    // 8. Ability Cooldowns
    this.updateAbilities(state.abilities);

    // 9. Interact Prompt
    if (state.interactPrompt !== this.lastInteract) {
      this.lastInteract = state.interactPrompt;
      if (state.interactPrompt) {
        this.interactTextEl.textContent = state.interactPrompt;
        this.interactBannerEl.classList.remove('is-hidden');
      } else {
        this.interactBannerEl.classList.add('is-hidden');
      }
    }

    // 10. FPS & Mute
    const showFps = Boolean(state.showFps);
    if (showFps !== this.lastShowFps) {
      this.lastShowFps = showFps;
      this.fpsEl.classList.toggle('is-hidden', !showFps);
    }
    if (showFps && state.fps !== undefined) {
      const fpsStr = `${Math.round(state.fps)} FPS`;
      if (fpsStr !== this.lastFpsStr) {
        this.lastFpsStr = fpsStr;
        this.fpsEl.textContent = fpsStr;
      }
    }

    const muted = Boolean(state.muted);
    if (muted !== this.lastMuted) {
      this.lastMuted = muted;
      this.muteIconEl.textContent = muted ? '🔇' : '🔊';
      this.muteLabelEl.textContent = muted ? 'MUTED' : 'SFX ON';
    }
  }

  private renderRelicsStrip(equippedIds: readonly string[]): void {
    this.relicsStripEl.replaceChildren();
    for (let i = 0; i < 4; i++) {
      const id = equippedIds[i];
      const relic = id ? getRelicById(id) : undefined;
      const pip = document.createElement('div');
      if (!relic) {
        pip.className = 'hud-relic-pip hud-relic-pip--empty';
        pip.title = 'Empty Relic Socket';
        pip.textContent = '·';
      } else {
        pip.className = 'hud-relic-pip';
        const iconSpan = document.createElement('span');
        iconSpan.textContent = relic.iconSymbol;

        const tooltip = document.createElement('div');
        tooltip.className = 'hud-relic-pip__tooltip';
        const ttName = document.createElement('div');
        ttName.className = 'hud-relic-pip__tt-name';
        ttName.textContent = relic.name;
        const ttEff = document.createElement('div');
        ttEff.className = 'hud-relic-pip__tt-effect';
        ttEff.textContent = relic.passiveEffect.summary;
        appendNodes(tooltip, ttName, ttEff);

        appendNodes(pip, iconSpan, tooltip);
      }
      appendNodes(this.relicsStripEl, pip);
    }
  }

  private updateBossBar(boss: BossHudState | null): void {
    if (!boss) {
      if (this.lastBossId !== null) {
        this.lastBossId = null;
        this.bossWrapEl.classList.remove('is-visible');
        this.bossWrapEl.classList.add('is-hidden');
      }
      return;
    }

    if (boss.id !== this.lastBossId) {
      this.lastBossId = boss.id;
      this.bossLagRatio = 1;
      this.bossNameEl.textContent = boss.name;
      this.bossTitleEl.textContent = boss.title;

      const portraitUrl = getPortraitUrl(boss.portraitKey ?? boss.id) ?? getPortraitUrl('solis');
      if (portraitUrl) {
        this.bossPortraitEl.src = portraitUrl;
        this.bossPortraitEl.classList.remove('is-hidden');
      } else {
        this.bossPortraitEl.classList.add('is-hidden');
      }

      this.bossSegmentsEl.replaceChildren();
      for (let i = 0; i < boss.maxPhases; i++) {
        const seg = document.createElement('div');
        seg.className = 'hud-boss__segment-line';
        appendNodes(this.bossSegmentsEl, seg);
      }

      this.bossWrapEl.classList.remove('is-hidden');
      requestAnimationFrame(() => {
        this.bossWrapEl.classList.add('is-visible');
      });
    }

    if (boss.phase !== this.lastBossPhase || boss.maxPhases !== this.lastBossMaxPhases) {
      this.lastBossPhase = boss.phase;
      this.lastBossMaxPhases = boss.maxPhases;
      this.bossPhasesEl.replaceChildren();
      for (let i = 1; i <= boss.maxPhases; i++) {
        const pip = document.createElement('span');
        pip.className =
          i <= boss.phase ? 'hud-boss__phase-pip is-active' : 'hud-boss__phase-pip';
        appendNodes(this.bossPhasesEl, pip);
      }
    }

    const hp = Math.max(0, Math.round(boss.hp));
    const maxHp = Math.max(1, Math.round(boss.maxHp));
    if (hp !== this.lastBossHp || maxHp !== this.lastBossMaxHp) {
      this.lastBossHp = hp;
      this.lastBossMaxHp = maxHp;
      const ratio = Math.min(1, hp / maxHp);
      this.bossHpFillEl.style.width = `${(ratio * 100).toFixed(2)}%`;
      this.bossLagRatio = ratio;
      this.bossHpLagEl.style.width = `${(this.bossLagRatio * 100).toFixed(2)}%`;
    }

    const shield = Math.max(0, Math.round(boss.shield));
    if (shield !== this.lastBossShield) {
      this.lastBossShield = shield;
      if (boss.maxShield > 0 && shield > 0) {
        this.bossShieldTrackEl.classList.remove('is-hidden');
        this.bossShieldFillEl.style.width = `${Math.min(100, (shield / boss.maxShield) * 100).toFixed(1)}%`;
      } else {
        this.bossShieldTrackEl.classList.add('is-hidden');
      }
    }
  }

  private updateAbilities(a: AbilityCooldownSnapshot): void {
    const slashKey = `${a.slashComboStep}:${a.slashCooldown.toFixed(1)}`;
    if (slashKey !== this.lastSlashKey) {
      this.lastSlashKey = slashKey;
      this.applyAbilityDial(
        this.abilitySlots.slash,
        a.slashCooldown,
        Math.max(0.1, a.slashMaxCooldown),
        a.slashComboStep > 0,
      );
      this.abilitySlots.slash.nameEl.textContent =
        a.slashComboStep > 0 ? `Slash ${a.slashComboStep}/3` : 'Slash';
    }

    const parryKey = `${a.parryActive}:${a.parryCooldown.toFixed(1)}`;
    if (parryKey !== this.lastParryKey) {
      this.lastParryKey = parryKey;
      this.applyAbilityDial(
        this.abilitySlots.parry,
        a.parryCooldown,
        Math.max(0.1, a.parryMaxCooldown),
        a.parryActive,
      );
    }

    const dashKey = `${a.dashCharges}/${a.maxDashCharges}:${a.dashCooldown.toFixed(1)}`;
    if (dashKey !== this.lastDashKey) {
      this.lastDashKey = dashKey;
      const onCd = a.dashCharges === 0 && a.dashCooldown > 0.02;
      this.applyAbilityDial(
        this.abilitySlots.dash,
        onCd ? a.dashCooldown : 0,
        Math.max(0.1, a.dashMaxCooldown),
        false,
      );
      const wrap = this.abilitySlots.dash.chargesWrap;
      if (wrap) {
        wrap.replaceChildren();
        for (let i = 0; i < a.maxDashCharges; i++) {
          const pip = document.createElement('span');
          pip.className =
            i < a.dashCharges
              ? 'hud-ability__charge-pip'
              : 'hud-ability__charge-pip is-spent';
          appendNodes(wrap, pip);
        }
      }
    }

    const stasisKey = `${a.stasisActive}:${a.stasisCooldown.toFixed(1)}`;
    if (stasisKey !== this.lastStasisKey) {
      this.lastStasisKey = stasisKey;
      this.applyAbilityDial(
        this.abilitySlots.stasis,
        a.stasisCooldown,
        Math.max(0.1, a.stasisMaxCooldown),
        a.stasisActive,
      );
    }

    const rewindKey = `${a.echoActive}:${a.rewindCooldown.toFixed(1)}`;
    if (rewindKey !== this.lastRewindKey) {
      this.lastRewindKey = rewindKey;
      this.applyAbilityDial(
        this.abilitySlots.rewind,
        a.rewindCooldown,
        Math.max(0.1, a.rewindMaxCooldown),
        a.echoActive,
      );
      this.abilitySlots.rewind.nameEl.textContent = a.echoActive ? 'Echo Live' : 'Rewind';
    }
  }

  private applyAbilityDial(
    slot: AbilitySlotEls,
    remaining: number,
    maxCd: number,
    isActive: boolean,
  ): void {
    const onCooldown = remaining > 0.05;
    slot.wrap.classList.toggle('is-cooldown', onCooldown);
    slot.wrap.classList.toggle('is-ready', !onCooldown && !isActive);
    slot.wrap.classList.toggle('is-active', isActive);

    const progress = onCooldown ? Math.max(0, Math.min(1, 1 - remaining / maxCd)) : 1;
    const dashOffset = RING_CIRCUMFERENCE * (1 - progress);
    slot.ring.setAttribute('stroke-dashoffset', dashOffset.toFixed(1));

    if (onCooldown) {
      slot.cdText.textContent = remaining >= 10 ? String(Math.ceil(remaining)) : remaining.toFixed(1);
      slot.cdText.classList.remove('is-hidden');
    } else {
      slot.cdText.classList.add('is-hidden');
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
