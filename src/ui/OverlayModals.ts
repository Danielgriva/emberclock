import { getBiomeBannerUrl, getPortraitUrl } from '../assets/manifest';
import { audioEngine } from '../audio';
import {
  ACHIEVEMENT_BY_ID,
  BOSS_ARCHETYPES,
  CHAPTER_BY_ID,
  ENDINGS,
  getEndingByPath,
  type EndingData,
} from '../data';
import { apiClient, saveManager, type SaveSlotKey } from '../services';
import type {
  BossId,
  ChapterId,
  GameSettings,
  RunSummary,
  SaveSlotData,
  TouchControlsMode,
} from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

function formatTimeMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function formatSlotLabel(slotKey: SaveSlotKey): string {
  if (slotKey === 'autosave') return 'Autosave Slot';
  if (slotKey === 'slot_1') return 'Chronicle Slot I';
  if (slotKey === 'slot_2') return 'Chronicle Slot II';
  return 'Chronicle Slot III';
}

/* ==========================================================================
   1. PAUSE MODAL
   ========================================================================== */

export interface PauseModalCallbacks {
  onResume: () => void;
  onOpenSaveSlots: () => void;
  onOpenTimeline: () => void;
  onOpenForge: () => void;
  onOpenCodex: () => void;
  onOpenNexus?: () => void;
  onOpenSettings: () => void;
  onReturnToTitle: () => void;
}

export class PauseModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: PauseModalCallbacks;

  constructor(callbacks: PauseModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'pause-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Game Paused');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal ec-modal--narrow';

    const header = document.createElement('header');
    header.className = 'ec-modal__header';
    const wrap = document.createElement('div');
    wrap.className = 'ec-modal__title-wrap';
    wrap.innerHTML =
      '<span class="ec-modal__eyebrow">ESCAPEMENT ARRESTED</span>' +
      '<h2 class="ec-modal__title">Chronicle Paused</h2>';
    appendNodes(header, wrap);

    const body = document.createElement('div');
    body.className = 'ec-modal__body';

    const list = document.createElement('div');
    list.className = 'pause-menu-list';

    const makeBtn = (
      id: string,
      label: string,
      keyHint: string | null,
      variant: 'primary' | 'default' | 'ember',
      fn: () => void,
    ): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.className =
        variant === 'primary'
          ? 'ec-btn ec-btn--primary'
          : variant === 'ember'
            ? 'ec-btn ec-btn--ember'
            : 'ec-btn';
      btn.textContent = label;
      if (keyHint) {
        const hint = document.createElement('span');
        hint.className = 'kbd-hint';
        hint.textContent = ` ${keyHint}`;
        appendNodes(btn, hint);
      }
      btn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.65);
        fn();
      });
      return btn;
    };

    const buttons: HTMLButtonElement[] = [
      makeBtn('btn-pause-resume', 'Resume Chronicle', '[Esc]', 'primary', () =>
        this.callbacks.onResume(),
      ),
      makeBtn('btn-pause-save', 'Save / Load & Cloud Sync', null, 'default', () =>
        this.callbacks.onOpenSaveSlots(),
      ),
      makeBtn('btn-pause-timeline', 'Chronicle Timeline', '[T]', 'default', () =>
        this.callbacks.onOpenTimeline(),
      ),
      makeBtn('btn-pause-forge', 'Chrono Forge & Relics', '[Tab]', 'default', () =>
        this.callbacks.onOpenForge(),
      ),
      makeBtn('btn-pause-codex', 'Brass Ledger Codex', '[C]', 'default', () =>
        this.callbacks.onOpenCodex(),
      ),
    ];

    if (this.callbacks.onOpenNexus) {
      buttons.push(
        makeBtn('btn-pause-nexus', 'Chrono Nexus (Live World)', '[N]', 'default', () =>
          this.callbacks.onOpenNexus?.(),
        ),
      );
    }

    buttons.push(
      makeBtn('btn-pause-settings', 'Settings & Controls', null, 'default', () =>
        this.callbacks.onOpenSettings(),
      ),
      makeBtn('btn-pause-title', 'Return to Title Screen', null, 'ember', () =>
        this.callbacks.onReturnToTitle(),
      ),
    );

    appendNodes(list, ...buttons);

    appendNodes(body, list);
    appendNodes(modal, header, body);
    appendNodes(this.backdrop, modal);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(): void {
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('ui_open', 0.55);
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

/* ==========================================================================
   2. SETTINGS, AUDIO MIXER & CONTROLS MODAL
   ========================================================================== */

export interface SettingsModalCallbacks {
  onClose: () => void;
  onSettingsChanged: (settings: GameSettings) => void;
  onToggleFullscreen?: () => void;
}

export class SettingsModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: SettingsModalCallbacks;
  private settings: GameSettings = saveManager.loadSettings();

  private masterInput!: HTMLInputElement;
  private masterVal!: HTMLElement;
  private musicInput!: HTMLInputElement;
  private musicVal!: HTMLElement;
  private sfxInput!: HTMLInputElement;
  private sfxVal!: HTMLElement;
  private muteToggle!: HTMLInputElement;
  private shakeToggle!: HTMLInputElement;
  private reducedMotionToggle!: HTMLInputElement;
  private damageNumToggle!: HTMLInputElement;
  private fpsToggle!: HTMLInputElement;
  private contrastToggle!: HTMLInputElement;
  private touchModeSelect!: HTMLSelectElement;
  private hapticsToggle!: HTMLInputElement;

  constructor(callbacks: SettingsModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'settings-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Settings and Controls');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal ec-modal--medium';

    const header = document.createElement('header');
    header.className = 'ec-modal__header';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'ec-modal__title-wrap';
    titleWrap.innerHTML =
      '<span class="ec-modal__eyebrow">CALIBRATION & BINDINGS</span>' +
      '<h2 class="ec-modal__title">Settings & Controls</h2>';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-settings-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.innerHTML = 'Close<span class="kbd-hint"> [Esc]</span>';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(header, titleWrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'ec-modal__body';

    const grid = document.createElement('div');
    grid.className = 'settings-grid';

    // Left column: Audio + Display + Mobile Touch
    const leftCol = document.createElement('div');
    leftCol.style.display = 'flex';
    leftCol.style.flexDirection = 'column';
    leftCol.style.gap = '20px';

    const audioSec = document.createElement('section');
    audioSec.className = 'settings-section';
    const audioH = document.createElement('h3');
    audioH.className = 'settings-section__title';
    audioH.textContent = 'Procedural Audio Mixer';
    appendNodes(audioSec, audioH);

    const masterRow = this.createSliderRow('setting-master-vol', 'Master Volume', (v) =>
      this.patchSettings({ masterVolume: v }),
    );
    this.masterInput = masterRow.input;
    this.masterVal = masterRow.valEl;

    const musicRow = this.createSliderRow('setting-music-vol', 'Music Volume', (v) =>
      this.patchSettings({ musicVolume: v }),
    );
    this.musicInput = musicRow.input;
    this.musicVal = musicRow.valEl;

    const sfxRow = this.createSliderRow('setting-sfx-vol', 'SFX Volume', (v) =>
      this.patchSettings({ sfxVolume: v }),
    );
    this.sfxInput = sfxRow.input;
    this.sfxVal = sfxRow.valEl;

    const muteRow = this.createToggleRow('setting-mute', 'Mute All Audio', (checked) =>
      this.patchSettings({ muted: checked }),
    );
    this.muteToggle = muteRow.input;

    appendNodes(audioSec, masterRow.row, musicRow.row, sfxRow.row, muteRow.row);

    const visualSec = document.createElement('section');
    visualSec.className = 'settings-section';
    const visH = document.createElement('h3');
    visH.className = 'settings-section__title';
    visH.textContent = 'Display, Touch & Accessibility';
    appendNodes(visualSec, visH);

    const touchModeRow = document.createElement('label');
    touchModeRow.className = 'setting-row';
    touchModeRow.htmlFor = 'setting-touch-mode';
    const touchLbl = document.createElement('span');
    touchLbl.textContent = 'Touch Controls';
    this.touchModeSelect = document.createElement('select');
    this.touchModeSelect.id = 'setting-touch-mode';
    this.touchModeSelect.className = 'ec-input';
    this.touchModeSelect.style.width = '164px';
    this.touchModeSelect.style.padding = '6px 10px';
    this.touchModeSelect.innerHTML =
      '<option value="auto">Auto (Detect)</option>' +
      '<option value="on">Always On</option>' +
      '<option value="off">Off</option>';
    this.touchModeSelect.addEventListener('change', () => {
      audioEngine.playSfx('ui_click', 0.5);
      this.patchSettings({
        touchControlsMode: this.touchModeSelect.value as TouchControlsMode,
      });
    });
    appendNodes(touchModeRow, touchLbl, this.touchModeSelect);

    const hapticsRow = this.createToggleRow(
      'setting-haptics',
      'Haptic Feedback (Vibration)',
      (c) => this.patchSettings({ hapticsEnabled: c }),
    );
    this.hapticsToggle = hapticsRow.input;

    const shakeRow = this.createToggleRow('setting-screen-shake', 'Combat Screen Shake', (c) =>
      this.patchSettings({ screenShake: c }),
    );
    this.shakeToggle = shakeRow.input;

    const rmRow = this.createToggleRow('setting-reduced-motion', 'Reduced Motion', (c) =>
      this.patchSettings({ reducedMotion: c }),
    );
    this.reducedMotionToggle = rmRow.input;

    const dmgRow = this.createToggleRow('setting-damage-numbers', 'Floating Damage Numbers', (c) =>
      this.patchSettings({ showDamageNumbers: c }),
    );
    this.damageNumToggle = dmgRow.input;

    const fpsRow = this.createToggleRow('setting-show-fps', 'Show FPS Counter', (c) =>
      this.patchSettings({ showFps: c }),
    );
    this.fpsToggle = fpsRow.input;

    const contrastRow = this.createToggleRow(
      'setting-high-contrast',
      'High-Contrast Boss Telegraphs',
      (c) => this.patchSettings({ highContrastTelegraphs: c }),
    );
    this.contrastToggle = contrastRow.input;

    const fsRow = document.createElement('div');
    fsRow.className = 'setting-row';
    const fsLbl = document.createElement('span');
    fsLbl.textContent = 'Fullscreen Display';
    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.id = 'btn-settings-fullscreen';
    fsBtn.className = 'ec-btn ec-btn--sm';
    fsBtn.textContent = 'Toggle Fullscreen';
    fsBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.55);
      this.callbacks.onToggleFullscreen?.();
    });
    appendNodes(fsRow, fsLbl, fsBtn);

    appendNodes(
      visualSec,
      touchModeRow,
      hapticsRow.row,
      shakeRow.row,
      rmRow.row,
      dmgRow.row,
      fpsRow.row,
      contrastRow.row,
      fsRow,
    );
    appendNodes(leftCol, audioSec, visualSec);

    // Right column: Controls Reference
    const ctrlSec = document.createElement('section');
    ctrlSec.className = 'settings-section';
    const ctrlH = document.createElement('h3');
    ctrlH.className = 'settings-section__title';
    ctrlH.textContent = 'Keyboard, Mouse & Gamepad Controls';

    const ctrlTable = document.createElement('div');
    ctrlTable.className = 'controls-table';

    const bindings: Array<[string, string]> = [
      ['Move', 'WASD / Arrows / Left Stick'],
      ['Emberblade Slash (Hold: Cleave)', 'LMB / J / Gamepad X / RT'],
      ['Escapement Parry', 'RMB / K / Gamepad B / LT'],
      ['Chrono Dash (2 Charges)', 'Space / Shift / Gamepad A'],
      ['Chrono Stasis Field', 'Q / Gamepad LB'],
      ['Echo Rewind (Hold: Anchor)', 'E / Gamepad RB'],
      ['Chrono Overdrive', 'R / Gamepad L3 / R3'],
      ['Interact (Shrine / Forge Anvil)', 'F / Gamepad Y'],
      ['Chronicle Timeline', 'T / Gamepad Back'],
      ['Chrono Forge & Relics', 'Tab'],
      ['Brass Ledger Codex', 'C'],
      ['Chrono Nexus (Live World)', 'N'],
      ['Pause Menu', 'Esc / P / Gamepad Start'],
    ];

    for (const [action, keys] of bindings) {
      const row = document.createElement('div');
      row.className = 'controls-row';
      const a = document.createElement('span');
      a.textContent = action;
      const k = document.createElement('span');
      k.className = 'ec-tag';
      k.textContent = keys;
      appendNodes(row, a, k);
      appendNodes(ctrlTable, row);
    }

    appendNodes(ctrlSec, ctrlH, ctrlTable);
    appendNodes(grid, leftCol, ctrlSec);
    appendNodes(body, grid);

    const footer = document.createElement('footer');
    footer.className = 'ec-modal__footer';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.id = 'btn-settings-reset';
    resetBtn.className = 'ec-btn ec-btn--ghost ec-btn--sm';
    resetBtn.textContent = 'Reset Defaults';
    resetBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.6);
      this.patchSettings({ ...saveManager.DEFAULT_GAME_SETTINGS });
    });

    const note = document.createElement('span');
    note.className = 'ec-status-msg';
    note.textContent = 'Settings save automatically to local storage.';
    appendNodes(footer, note, resetBtn);

    appendNodes(modal, header, body, footer);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  private createSliderRow(
    id: string,
    label: string,
    onChange: (val: number) => void,
  ): { row: HTMLElement; input: HTMLInputElement; valEl: HTMLElement } {
    const row = document.createElement('label');
    row.className = 'setting-row';
    row.htmlFor = id;

    const lbl = document.createElement('span');
    lbl.textContent = label;

    const wrap = document.createElement('div');
    wrap.className = 'setting-slider-wrap';

    const input = document.createElement('input');
    input.type = 'range';
    input.id = id;
    input.className = 'setting-slider';
    input.min = '0';
    input.max = '100';
    input.step = '1';

    const valEl = document.createElement('span');
    valEl.className = 'setting-val';
    valEl.textContent = '80%';

    input.addEventListener('input', () => {
      const ratio = Number(input.value) / 100;
      valEl.textContent = `${input.value}%`;
      onChange(ratio);
    });

    appendNodes(wrap, input, valEl);
    appendNodes(row, lbl, wrap);
    return { row, input, valEl };
  }

  private createToggleRow(
    id: string,
    label: string,
    onChange: (checked: boolean) => void,
  ): { row: HTMLElement; input: HTMLInputElement } {
    const row = document.createElement('label');
    row.className = 'setting-row';
    row.htmlFor = id;

    const lbl = document.createElement('span');
    lbl.textContent = label;

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.style.width = '18px';
    input.style.height = '18px';
    input.style.accentColor = 'var(--brass-primary)';
    input.style.cursor = 'pointer';

    input.addEventListener('change', () => {
      audioEngine.playSfx('ui_click', 0.5);
      onChange(input.checked);
    });

    appendNodes(row, lbl, input);
    return { row, input };
  }

  private patchSettings(partial: Partial<GameSettings>): void {
    this.settings = saveManager.saveSettings(partial);
    audioEngine.setSettings({
      masterVolume: this.settings.masterVolume,
      musicVolume: this.settings.musicVolume,
      sfxVolume: this.settings.sfxVolume,
      muted: this.settings.muted,
    });
    document.documentElement.setAttribute(
      'data-reduced-motion',
      this.settings.reducedMotion ? 'true' : 'false',
    );
    this.syncInputs();
    this.callbacks.onSettingsChanged(this.settings);
  }

  private syncInputs(): void {
    const m = Math.round(this.settings.masterVolume * 100);
    const mu = Math.round(this.settings.musicVolume * 100);
    const s = Math.round(this.settings.sfxVolume * 100);

    this.masterInput.value = String(m);
    this.masterVal.textContent = `${m}%`;
    this.musicInput.value = String(mu);
    this.musicVal.textContent = `${mu}%`;
    this.sfxInput.value = String(s);
    this.sfxVal.textContent = `${s}%`;
    this.muteToggle.checked = this.settings.muted;
    this.shakeToggle.checked = this.settings.screenShake;
    this.reducedMotionToggle.checked = this.settings.reducedMotion;
    this.damageNumToggle.checked = this.settings.showDamageNumbers;
    this.fpsToggle.checked = this.settings.showFps;
    this.contrastToggle.checked = this.settings.highContrastTelegraphs;
    this.touchModeSelect.value = this.settings.touchControlsMode ?? 'auto';
    this.hapticsToggle.checked = this.settings.hapticsEnabled ?? true;
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(currentSettings?: GameSettings): void {
    this.settings = currentSettings ?? saveManager.loadSettings();
    this.syncInputs();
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

/* ==========================================================================
   3. SAVE SLOTS & CLOUDFLARE CLOUD SYNC MODAL
   ========================================================================== */

export interface SaveSlotsModalCallbacks {
  onClose: () => void;
  onLoadSave: (save: SaveSlotData) => void;
  onSaveToSlot?: (slotKey: SaveSlotKey) => SaveSlotData | null;
  getCurrentSaveForUpload?: () => SaveSlotData | null;
}

export class SaveSlotsModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: SaveSlotsModalCallbacks;
  private slotsListEl!: HTMLElement;
  private syncInputEl!: HTMLInputElement;
  private importSlotSelectEl!: HTMLSelectElement;
  private statusEl!: HTMLElement;
  private allowSaving = false;

  constructor(callbacks: SaveSlotsModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'save-slots-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Save Slots and Cloud Sync');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal ec-modal--medium';

    const header = document.createElement('header');
    header.className = 'ec-modal__header';
    const wrap = document.createElement('div');
    wrap.className = 'ec-modal__title-wrap';
    wrap.innerHTML =
      '<span class="ec-modal__eyebrow">LOCAL LEDGER & CLOUDFLARE KV SYNC</span>' +
      '<h2 class="ec-modal__title">Save Slots & Cloud Sync</h2>';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-saves-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.innerHTML = 'Close<span class="kbd-hint"> [Esc]</span>';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(header, wrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'ec-modal__body';

    this.slotsListEl = document.createElement('div');
    this.slotsListEl.className = 'save-slots-list';
    this.slotsListEl.id = 'save-slots-list';

    // Cloud Import Box
    const cloudBox = document.createElement('section');
    cloudBox.className = 'cloud-sync-box';

    const cloudTitle = document.createElement('h3');
    cloudTitle.className = 'settings-section__title';
    cloudTitle.textContent = 'Import Chronicle by 8-Char Cloudflare Sync Code';

    const row = document.createElement('div');
    row.className = 'cloud-sync-row';

    this.syncInputEl = document.createElement('input');
    this.syncInputEl.type = 'text';
    this.syncInputEl.id = 'input-cloud-sync-code';
    this.syncInputEl.className = 'ec-input ec-input--mono';
    this.syncInputEl.maxLength = 8;
    this.syncInputEl.placeholder = 'e.g. K7M9P2X4';

    this.importSlotSelectEl = document.createElement('select');
    this.importSlotSelectEl.id = 'select-cloud-import-slot';
    this.importSlotSelectEl.className = 'ec-input';
    this.importSlotSelectEl.style.width = '180px';
    this.importSlotSelectEl.innerHTML =
      '<option value="slot_1">Into Slot I</option>' +
      '<option value="slot_2">Into Slot II</option>' +
      '<option value="slot_3">Into Slot III</option>' +
      '<option value="autosave">Into Autosave</option>';

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.id = 'btn-cloud-import';
    importBtn.className = 'ec-btn ec-btn--verdigris';
    importBtn.textContent = 'Import Cloud Save';
    importBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.65);
      void this.handleCloudImport();
    });

    appendNodes(row, this.syncInputEl, this.importSlotSelectEl, importBtn);
    appendNodes(cloudBox, cloudTitle, row);

    appendNodes(body, this.slotsListEl, cloudBox);

    const footer = document.createElement('footer');
    footer.className = 'ec-modal__footer';
    this.statusEl = document.createElement('span');
    this.statusEl.id = 'saves-status-msg';
    this.statusEl.className = 'ec-status-msg';
    this.statusEl.textContent = 'Select a slot to save, load, or upload to Cloudflare Cloud.';
    appendNodes(footer, this.statusEl);

    appendNodes(modal, header, body, footer);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  private renderSlots(): void {
    this.slotsListEl.replaceChildren();
    const summaries = saveManager.listAllSlots();

    for (const summary of summaries) {
      const card = document.createElement('div');
      card.className = 'save-slot-card';
      card.id = `save-slot-${summary.slotKey}`;

      const info = document.createElement('div');
      info.className = 'save-slot-card__info';

      const title = document.createElement('div');
      title.className = 'save-slot-card__title';
      title.textContent = summary.exists
        ? `${formatSlotLabel(summary.slotKey)} — ${summary.playerName}`
        : `${formatSlotLabel(summary.slotKey)} — Empty`;

      const meta = document.createElement('div');
      meta.className = 'save-slot-card__meta';
      if (summary.exists) {
        const codeTxt = summary.syncCode ? ` • Cloud Code: ${summary.syncCode}` : '';
        meta.textContent = `Ch. ${summary.currentChapter} • ${summary.chronoPath.toUpperCase()} • ${summary.emberShards} Shards • ${summary.relicsCount} Relics • ${formatTimeMs(summary.totalPlayTimeMs)}${codeTxt}`;
      } else {
        meta.textContent = 'No saved chronicle in this slot.';
      }

      appendNodes(info, title, meta);

      const actions = document.createElement('div');
      actions.className = 'save-slot-card__actions';

      if (this.allowSaving && summary.slotKey !== 'autosave' && this.callbacks.onSaveToSlot) {
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.id = `btn-save-${summary.slotKey}`;
        saveBtn.className = 'ec-btn ec-btn--sm ec-btn--primary';
        saveBtn.textContent = summary.exists ? 'Overwrite' : 'Save Here';
        saveBtn.addEventListener('click', () => {
          audioEngine.playSfx('gear_lock', 0.7);
          const saved = this.callbacks.onSaveToSlot?.(summary.slotKey);
          if (saved) {
            this.setStatus(`Saved chronicle to ${formatSlotLabel(summary.slotKey)}.`, 'ok');
            this.renderSlots();
          }
        });
        appendNodes(actions, saveBtn);
      }

      if (summary.exists) {
        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.id = `btn-load-${summary.slotKey}`;
        loadBtn.className = 'ec-btn ec-btn--sm';
        loadBtn.textContent = 'Load';
        loadBtn.addEventListener('click', () => {
          const loaded = saveManager.loadSlot(summary.slotKey);
          if (loaded) {
            audioEngine.playSfx('timeline_jump', 0.75);
            this.callbacks.onLoadSave(loaded);
          }
        });

        const uploadBtn = document.createElement('button');
        uploadBtn.type = 'button';
        uploadBtn.id = `btn-cloud-upload-${summary.slotKey}`;
        uploadBtn.className = 'ec-btn ec-btn--sm ec-btn--verdigris';
        uploadBtn.textContent = 'Upload to Cloudflare';
        uploadBtn.addEventListener('click', () => {
          audioEngine.playSfx('ui_click', 0.6);
          void this.handleCloudUpload(summary.slotKey);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.id = `btn-delete-${summary.slotKey}`;
        delBtn.className = 'ec-btn ec-btn--sm ec-btn--ghost';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', () => {
          audioEngine.playSfx('ui_click', 0.55);
          saveManager.deleteSlot(summary.slotKey);
          this.setStatus(`Deleted ${formatSlotLabel(summary.slotKey)}.`, 'neutral');
          this.renderSlots();
        });

        appendNodes(actions, loadBtn, uploadBtn, delBtn);
      }

      appendNodes(card, info, actions);
      appendNodes(this.slotsListEl, card);
    }
  }

  private async handleCloudUpload(slotKey: SaveSlotKey): Promise<void> {
    const slotData = saveManager.loadSlot(slotKey) ?? this.callbacks.getCurrentSaveForUpload?.();
    if (!slotData) {
      this.setStatus('No save data available to upload.', 'error');
      return;
    }

    this.setStatus('Uploading chronicle to Cloudflare Cloud...', 'neutral');
    const result = await saveManager.exportSaveToCloud(slotData, slotData.syncCode);
    if (result.ok) {
      this.setStatus(
        `Cloud Sync Complete! Your 8-character Sync Code is: ${result.data.code}`,
        'ok',
      );
      this.renderSlots();
    } else {
      this.setStatus(`Cloud upload failed: ${result.error}`, 'error');
    }
  }

  private async handleCloudImport(): Promise<void> {
    const code = this.syncInputEl.value.trim().toUpperCase();
    if (!code) {
      this.setStatus('Enter an 8-character Sync Code first.', 'error');
      return;
    }

    const targetSlot = this.importSlotSelectEl.value as SaveSlotKey;
    this.setStatus(`Fetching cloud save ${code}...`, 'neutral');
    const result = await saveManager.importSaveFromCloud(code, targetSlot);
    if (result.ok) {
      this.syncInputEl.value = '';
      this.setStatus(
        `Imported cloud save ${result.data.code} into ${formatSlotLabel(targetSlot)}!`,
        'ok',
      );
      this.renderSlots();
    } else {
      this.setStatus(`Cloud import failed: ${result.error}`, 'error');
    }
  }

  private setStatus(text: string, tone: 'neutral' | 'ok' | 'error'): void {
    this.statusEl.textContent = text;
    this.statusEl.className =
      tone === 'ok'
        ? 'ec-status-msg is-ok'
        : tone === 'error'
          ? 'ec-status-msg is-error'
          : 'ec-status-msg';
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(allowSaving: boolean): void {
    this.allowSaving = allowSaving;
    this.renderSlots();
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

/* ==========================================================================
   4. CHAPTER INTRO BANNER (BIOME BANNER ART)
   ========================================================================== */

export class ChapterIntroBanner {
  private readonly root: HTMLElement;
  private readonly cardEl: HTMLElement;
  private readonly eyebrowEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private hideTimer: number | null = null;

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'chapter-intro-banner';
    this.root.className = 'chapter-banner is-hidden';
    this.root.setAttribute('aria-live', 'polite');

    this.cardEl = document.createElement('div');
    this.cardEl.className = 'chapter-banner__card';

    const scrim = document.createElement('div');
    scrim.className = 'chapter-banner__scrim';

    const content = document.createElement('div');
    content.className = 'chapter-banner__content';

    this.eyebrowEl = document.createElement('div');
    this.eyebrowEl.className = 'chapter-banner__eyebrow';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'chapter-banner__title';

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'chapter-banner__subtitle';

    appendNodes(content, this.eyebrowEl, this.titleEl, this.subtitleEl);
    appendNodes(this.cardEl, scrim, content);
    appendNodes(this.root, this.cardEl);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.root);
  }

  public show(chapterId: ChapterId, durationMs = 3600): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }

    const chap = CHAPTER_BY_ID[chapterId];
    const bannerUrl = getBiomeBannerUrl(chapterId);
    if (bannerUrl) {
      this.cardEl.style.backgroundImage = `url('${bannerUrl}')`;
    }

    this.eyebrowEl.textContent = `${chap.numberLabel} • ${chap.eraLabel}`;
    this.titleEl.textContent = chap.title;
    this.subtitleEl.textContent = `${chap.subtitle} — ${chap.regionName}`;

    this.root.classList.remove('is-hidden');
    requestAnimationFrame(() => {
      this.root.classList.add('is-visible');
    });

    this.hideTimer = window.setTimeout(() => {
      this.root.classList.remove('is-visible');
      this.hideTimer = window.setTimeout(() => {
        this.root.classList.add('is-hidden');
        this.hideTimer = null;
      }, 460);
    }, durationMs);
  }

  public hide(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.root.classList.remove('is-visible');
    this.root.classList.add('is-hidden');
  }

  public dispose(): void {
    this.hide();
    this.root.remove();
  }
}

/* ==========================================================================
   5. VICTORY SCREEN (EPILOGUE SLIDES + GRADE SUMMARY + LEADERBOARD SUBMIT)
   ========================================================================== */

export interface VictoryModalCallbacks {
  onReturnToTitle: () => void;
  onOpenLeaderboard: () => void;
  onNewChronicle?: () => void;
  onClose?: () => void;
}

export class VictoryModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: VictoryModalCallbacks;
  private bodyEl!: HTMLElement;
  private footerEl!: HTMLElement;

  private summary: RunSummary | null = null;
  private ending: EndingData = ENDINGS.ending_weaver;
  private slideIndex = 0;
  private showingSummary = false;
  private submitted = false;
  private replayOnly = false;

  constructor(callbacks: VictoryModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'victory-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Chronicle Victory Epilogue');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal ec-modal--medium';

    const header = document.createElement('header');
    header.className = 'ec-modal__header';
    const wrap = document.createElement('div');
    wrap.className = 'ec-modal__title-wrap';
    wrap.innerHTML =
      '<span class="ec-modal__eyebrow">CHRONICLE COMPLETE • ZERO HOUR RESOLVED</span>' +
      '<h2 class="ec-modal__title" id="victory-ending-title">The Braided Hour</h2>';
    appendNodes(header, wrap);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'ec-modal__body';

    this.footerEl = document.createElement('footer');
    this.footerEl.className = 'ec-modal__footer';

    appendNodes(modal, header, this.bodyEl, this.footerEl);
    appendNodes(this.backdrop, modal);
  }

  private render(): void {
    const titleEl = this.backdrop.querySelector('#victory-ending-title');
    if (titleEl) {
      titleEl.textContent = `${this.ending.title} — ${this.ending.badgeLabel}`;
    }

    this.bodyEl.replaceChildren();
    this.footerEl.replaceChildren();

    if (!this.showingSummary) {
      this.renderEpilogueSlide();
    } else {
      this.renderRunSummary();
    }
  }

  private renderEpilogueSlide(): void {
    const slides = this.ending.slides;
    const slide = slides[this.slideIndex] ?? slides[0];

    const stage = document.createElement('div');
    stage.className = `epilogue-stage epilogue-stage--${slide.visualMood}`;

    const top = document.createElement('div');
    top.style.display = 'flex';
    top.style.flexDirection = 'column';
    top.style.gap = '10px';

    const cap = document.createElement('span');
    cap.className = `ec-tag ec-tag--${this.ending.path}`;
    cap.style.alignSelf = 'flex-start';
    cap.textContent = `${slide.caption} (${this.slideIndex + 1} / ${slides.length})`;

    const h3 = document.createElement('h3');
    h3.className = 'epilogue-slide__heading';
    h3.textContent = slide.heading;

    const body = document.createElement('p');
    body.className = 'epilogue-slide__body';
    body.textContent = slide.body;

    appendNodes(top, cap, h3, body);

    const quote = document.createElement('div');
    quote.className = 'relic-card__lore';
    quote.textContent = this.ending.narrationQuote;

    appendNodes(stage, top, quote);
    appendNodes(this.bodyEl, stage);

    const leftActions = document.createElement('div');
    leftActions.style.display = 'flex';
    leftActions.style.gap = '8px';

    if (this.slideIndex > 0) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.id = 'btn-epilogue-prev';
      prevBtn.className = 'ec-btn ec-btn--sm';
      prevBtn.textContent = 'Previous Slide';
      prevBtn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.55);
        this.slideIndex -= 1;
        this.render();
      });
      appendNodes(leftActions, prevBtn);
    }

    const rightActions = document.createElement('div');
    rightActions.style.display = 'flex';
    rightActions.style.gap = '8px';

    if (!this.replayOnly) {
      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.id = 'btn-epilogue-skip';
      skipBtn.className = 'ec-btn ec-btn--ghost ec-btn--sm';
      skipBtn.textContent = 'Skip to Run Summary';
      skipBtn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.6);
        this.showingSummary = true;
        this.render();
      });
      appendNodes(rightActions, skipBtn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.id = 'btn-epilogue-next';
    nextBtn.className = 'ec-btn ec-btn--primary ec-btn--sm';
    const isLast = this.slideIndex >= slides.length - 1;
    nextBtn.textContent = isLast
      ? this.replayOnly
        ? 'Close Epilogue'
        : 'View Run Summary'
      : 'Next Slide';

    nextBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.65);
      if (isLast) {
        if (this.replayOnly) {
          this.close();
          this.callbacks.onClose?.();
        } else {
          this.showingSummary = true;
          this.render();
        }
      } else {
        this.slideIndex += 1;
        this.render();
      }
    });

    appendNodes(rightActions, nextBtn);
    appendNodes(this.footerEl, leftActions, rightActions);
  }

  private renderRunSummary(): void {
    const s = this.summary;
    if (!s) return;

    const topGrid = document.createElement('div');
    topGrid.className = 'victory-summary-grid';

    const stamp = document.createElement('div');
    stamp.className = 'victory-grade-stamp';
    stamp.innerHTML =
      `<span class="ec-modal__eyebrow">FINAL GRADE</span>` +
      `<span class="victory-grade-stamp__letter" id="victory-grade">${s.grade}</span>`;

    const statsGrid = document.createElement('div');
    statsGrid.className = 'victory-stats-grid';

    const addCell = (label: string, value: string): void => {
      const c = document.createElement('div');
      c.className = 'stat-cell';
      const l = document.createElement('div');
      l.className = 'stat-cell__label';
      l.textContent = label;
      const v = document.createElement('div');
      v.className = 'stat-cell__value';
      v.textContent = value;
      appendNodes(c, l, v);
      appendNodes(statsGrid, c);
    };

    addCell('Total Score', s.score.toLocaleString());
    addCell('Clear Time', formatTimeMs(s.timeMs));
    addCell('Chrono Path', s.chronoPath.toUpperCase());
    addCell('Max Combo', `${s.maxCombo}x`);
    addCell('Perfect Parries', String(s.perfectParries));
    addCell('Damage Taken', String(Math.round(s.damageTaken)));

    appendNodes(topGrid, stamp, statsGrid);

    // Global Leaderboard Submit Form
    const formWrap = document.createElement('div');
    formWrap.className = 'victory-submit-form';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.id = 'input-victory-player-name';
    nameInput.className = 'ec-input';
    nameInput.maxLength = 24;
    nameInput.value = s.playerName || 'Kaelen';
    nameInput.placeholder = 'Enter Chrono-Smith Name';
    nameInput.disabled = this.submitted;

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.id = 'btn-victory-submit-score';
    submitBtn.className = 'ec-btn ec-btn--primary';
    submitBtn.disabled = this.submitted;
    submitBtn.textContent = this.submitted ? 'Submitted to Cloudflare' : 'Submit to Global Leaderboard';

    const statusMsg = document.createElement('div');
    statusMsg.id = 'victory-submit-status';
    statusMsg.className = 'ec-status-msg';
    statusMsg.style.marginTop = '8px';
    statusMsg.textContent = this.submitted
      ? 'Your chronicle has been inscribed on the global ledger.'
      : 'Submit your verified clear to the live Cloudflare Workers leaderboard.';

    submitBtn.addEventListener('click', async () => {
      if (this.submitted) return;
      const cleanName = nameInput.value.trim().slice(0, 24) || 'Kaelen';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting...';

      const res = await apiClient.submitLeaderboardRun({
        playerName: cleanName,
        mode: s.mode,
        score: s.score,
        timeMs: Math.max(1000, Math.round(s.timeMs)),
        grade: s.grade,
        ending: this.ending.id,
        chaptersCleared: Math.max(1, s.chaptersCleared),
        relicsCount: s.relicsCount,
        chronoPath: s.chronoPath,
      });

      if (res.ok) {
        this.submitted = true;
        saveManager.cacheLocalLeaderboardEntry(res.data.entry);
        audioEngine.playSfx('achievement_unlock', 0.85);
        submitBtn.textContent = 'Submitted!';
        nameInput.disabled = true;
        statusMsg.className = 'ec-status-msg is-ok';
        statusMsg.textContent = `Recorded on Global Leaderboard! Rank #${res.data.entry.rank ?? '—'}`;
      } else {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Retry Submit';
        statusMsg.className = 'ec-status-msg is-error';
        statusMsg.textContent = `Could not reach Cloudflare Worker (${res.error}). Saved locally.`;
        saveManager.cacheLocalLeaderboardEntry({
          id: `local_${Date.now()}`,
          playerName: cleanName,
          mode: s.mode,
          score: s.score,
          timeMs: Math.max(1000, Math.round(s.timeMs)),
          grade: s.grade,
          ending: this.ending.id,
          chaptersCleared: Math.max(1, s.chaptersCleared),
          relicsCount: s.relicsCount,
          chronoPath: s.chronoPath,
          createdAt: new Date().toISOString(),
        });
      }
    });

    appendNodes(formWrap, nameInput, submitBtn);
    appendNodes(this.bodyEl, topGrid, formWrap, statusMsg);

    const replaySlidesBtn = document.createElement('button');
    replaySlidesBtn.type = 'button';
    replaySlidesBtn.id = 'btn-victory-replay-slides';
    replaySlidesBtn.className = 'ec-btn ec-btn--ghost ec-btn--sm';
    replaySlidesBtn.textContent = 'Replay Epilogue';
    replaySlidesBtn.addEventListener('click', () => {
      this.slideIndex = 0;
      this.showingSummary = false;
      this.render();
    });

    const rightBtns = document.createElement('div');
    rightBtns.style.display = 'flex';
    rightBtns.style.gap = '8px';

    const lbBtn = document.createElement('button');
    lbBtn.type = 'button';
    lbBtn.id = 'btn-victory-leaderboard';
    lbBtn.className = 'ec-btn ec-btn--verdigris ec-btn--sm';
    lbBtn.textContent = 'Global Leaderboard';
    lbBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.65);
      this.callbacks.onOpenLeaderboard();
    });

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.id = 'btn-victory-title';
    titleBtn.className = 'ec-btn ec-btn--primary ec-btn--sm';
    titleBtn.textContent = 'Return to Title';
    titleBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.65);
      this.close();
      this.callbacks.onReturnToTitle();
    });

    appendNodes(rightBtns, lbBtn, titleBtn);
    appendNodes(this.footerEl, replaySlidesBtn, rightBtns);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(summary: RunSummary): void {
    this.summary = summary;
    this.ending =
      summary.ending === 'ending_preserver'
        ? ENDINGS.ending_preserver
        : summary.ending === 'ending_breaker'
          ? ENDINGS.ending_breaker
          : summary.ending === 'ending_weaver'
            ? ENDINGS.ending_weaver
            : getEndingByPath(summary.chronoPath);
    this.slideIndex = 0;
    this.showingSummary = false;
    this.submitted = false;
    this.replayOnly = false;
    this.render();
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('victory_fanfare', 0.85);
  }

  public openEndingReplay(ending: EndingData): void {
    this.summary = null;
    this.ending = ending;
    this.slideIndex = 0;
    this.showingSummary = false;
    this.replayOnly = true;
    this.render();
    this.backdrop.classList.remove('is-hidden');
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

/* ==========================================================================
   6. GAME OVER / DEFEAT MODAL
   ========================================================================== */

export interface GameOverModalCallbacks {
  onRetryChapter: () => void;
  onOpenSaveSlots: () => void;
  onReturnToTitle: () => void;
}

export class GameOverModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: GameOverModalCallbacks;
  private subtitleEl!: HTMLElement;

  constructor(callbacks: GameOverModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'gameover-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Defeat');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal ec-modal--narrow';

    const header = document.createElement('header');
    header.className = 'ec-modal__header';
    const wrap = document.createElement('div');
    wrap.className = 'ec-modal__title-wrap';
    wrap.innerHTML =
      '<span class="ec-modal__eyebrow" style="color: var(--ember-bright);">MAINSPRING UNWOUND</span>' +
      '<h2 class="ec-modal__title">Time Shattered</h2>';
    appendNodes(header, wrap);

    const body = document.createElement('div');
    body.className = 'ec-modal__body';

    this.subtitleEl = document.createElement('p');
    this.subtitleEl.className = 'relic-card__desc';
    this.subtitleEl.style.marginBottom = '18px';
    this.subtitleEl.textContent =
      'The Emberclock falters, yet your Echo remembers the rhythm. Rewind to the chapter threshold and strike true.';

    const list = document.createElement('div');
    list.className = 'pause-menu-list';

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.id = 'btn-gameover-retry';
    retryBtn.className = 'ec-btn ec-btn--primary';
    retryBtn.textContent = 'Retry Chapter';
    retryBtn.addEventListener('click', () => {
      audioEngine.playSfx('timeline_jump', 0.75);
      this.close();
      this.callbacks.onRetryChapter();
    });

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.id = 'btn-gameover-load';
    loadBtn.className = 'ec-btn';
    loadBtn.textContent = 'Load Saved Chronicle';
    loadBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.6);
      this.close();
      this.callbacks.onOpenSaveSlots();
    });

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.id = 'btn-gameover-title';
    titleBtn.className = 'ec-btn ec-btn--ember';
    titleBtn.textContent = 'Return to Title';
    titleBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_click', 0.6);
      this.close();
      this.callbacks.onReturnToTitle();
    });

    appendNodes(list, retryBtn, loadBtn, titleBtn);
    appendNodes(body, this.subtitleEl, list);
    appendNodes(modal, header, body);
    appendNodes(this.backdrop, modal);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(chapterTitle?: string): void {
    if (chapterTitle) {
      this.subtitleEl.textContent = `Fallen in ${chapterTitle}. Rewind the mainspring to retry from the chapter gate, or load a previous Chronicle slot.`;
    }
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('gameover_toll', 0.85);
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

/* ==========================================================================
   7. BOSS RUSH ARENA SELECTOR MODAL
   ========================================================================== */

export interface BossRushModalCallbacks {
  onClose: () => void;
  onStartFullGauntlet: () => void;
  onPracticeBoss: (bossId: BossId) => void;
}

export class BossRushModal {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: BossRushModalCallbacks;

  constructor(callbacks: BossRushModalCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'boss-rush-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Boss Rush Arena');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal';

    const header = document.createElement('header');
    header.className = 'ec-modal__header';
    const wrap = document.createElement('div');
    wrap.className = 'ec-modal__title-wrap';
    wrap.innerHTML =
      '<span class="ec-modal__eyebrow">THE SANCTUM GAUNTLET • FIVE GUARDIANS</span>' +
      '<h2 class="ec-modal__title">Boss Rush Arena</h2>';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-boss-rush-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.innerHTML = 'Close<span class="kbd-hint"> [Esc]</span>';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(header, wrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'ec-modal__body';

    // Gauntlet Banner Action
    const gauntletBox = document.createElement('div');
    gauntletBox.className = 'relic-synergy-bar';
    gauntletBox.style.marginBottom = '16px';

    const gText = document.createElement('div');
    gText.innerHTML =
      '<strong style="color: var(--brass-bright); font-family: var(--font-display);">FULL 5-GUARDIAN GAUNTLET</strong><br/>' +
      'Confront Vulkan-09, Sister Maren, Archon Vex, The Eclipse Engine, and Chronarch Solis back-to-back for Global Boss Rush rankings.';

    const fullBtn = document.createElement('button');
    fullBtn.type = 'button';
    fullBtn.id = 'btn-boss-rush-full';
    fullBtn.className = 'ec-btn ec-btn--primary';
    fullBtn.textContent = 'Begin 5-Boss Gauntlet';
    fullBtn.addEventListener('click', () => {
      audioEngine.playSfx('boss_roar', 0.75);
      this.close();
      this.callbacks.onStartFullGauntlet();
    });

    appendNodes(gauntletBox, gText, fullBtn);

    const grid = document.createElement('div');
    grid.className = 'boss-rush-grid';

    for (const boss of BOSS_ARCHETYPES) {
      const card = document.createElement('article');
      card.className = 'boss-card';

      const portraitUrl = getPortraitUrl(boss.portraitKey ?? boss.id) ?? getPortraitUrl('solis');
      if (portraitUrl) {
        const img = document.createElement('img');
        img.className = 'boss-card__img';
        img.src = portraitUrl;
        img.alt = boss.name;
        appendNodes(card, img);
      }

      const cBody = document.createElement('div');
      cBody.className = 'boss-card__body';

      const name = document.createElement('h3');
      name.className = 'relic-card__title';
      name.textContent = boss.name;

      const sub = document.createElement('div');
      sub.className = 'upgrade-card__sub';
      sub.textContent = `${boss.title} • ${boss.hpLabel}`;

      const phasesCount = boss.phases?.length ?? 2;
      const tag = document.createElement('span');
      tag.className = 'ec-tag ec-tag--breaker';
      tag.style.alignSelf = 'flex-start';
      tag.textContent = `Ch. ${boss.chapter} • ${phasesCount} Phases`;

      const practiceBtn = document.createElement('button');
      practiceBtn.type = 'button';
      practiceBtn.id = `btn-boss-practice-${boss.id}`;
      practiceBtn.className = 'ec-btn ec-btn--sm';
      practiceBtn.textContent = 'Duel Guardian';
      practiceBtn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.7);
        this.close();
        this.callbacks.onPracticeBoss(boss.id as BossId);
      });

      appendNodes(cBody, name, sub, tag, practiceBtn);
      appendNodes(card, cBody);
      appendNodes(grid, card);
    }

    appendNodes(body, gauntletBox, grid);
    appendNodes(modal, header, body);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(): void {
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

/* ==========================================================================
   8. ACHIEVEMENT & NOTIFICATION TOAST QUEUE
   ========================================================================== */

export interface ToastOptions {
  eyebrow: string;
  title: string;
  description: string;
  iconSymbol?: string;
  durationMs?: number;
}

export class ToastManager {
  private readonly container: HTMLElement;

  constructor() {
    this.container = document.createElement('div');
    this.container.id = 'toast-container';
    this.container.className = 'toast-container';
    this.container.setAttribute('aria-live', 'polite');
  }

  public mount(parent: HTMLElement): void {
    parent.appendChild(this.container);
  }

  public showAchievement(achievementId: string): void {
    const ach = ACHIEVEMENT_BY_ID[achievementId];
    if (!ach) return;
    audioEngine.playSfx('achievement_unlock', 0.85);
    this.show({
      eyebrow: `ACHIEVEMENT UNLOCKED • +${ach.rewardShards} SHARDS`,
      title: ach.name,
      description: ach.description,
      iconSymbol: ach.iconSymbol,
      durationMs: 4800,
    });
  }

  public show(opts: ToastOptions): void {
    const isNarrowPortrait = typeof window !== 'undefined' && window.innerWidth <= 600;
    const isCompactViewport =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 900 || window.innerHeight <= 500);
    const maxVisibleToasts = isNarrowPortrait ? 1 : isCompactViewport ? 2 : 4;
    while (
      this.container.children.length >= maxVisibleToasts &&
      this.container.firstElementChild
    ) {
      this.container.firstElementChild.remove();
    }

    const toast = document.createElement('div');
    toast.className = 'ec-toast';

    const emblem = document.createElement('div');
    emblem.className = 'ec-toast__emblem';
    emblem.textContent = opts.iconSymbol ?? '◈';

    const content = document.createElement('div');
    const eyebrow = document.createElement('div');
    eyebrow.className = 'ec-toast__eyebrow';
    eyebrow.textContent = opts.eyebrow;

    const title = document.createElement('div');
    title.className = 'ec-toast__title';
    title.textContent = opts.title;

    const desc = document.createElement('div');
    desc.className = 'ec-toast__desc';
    desc.textContent = opts.description;

    appendNodes(content, eyebrow, title, desc);
    appendNodes(toast, emblem, content);
    appendNodes(this.container, toast);

    const ttl = opts.durationMs ?? 3800;
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => {
        toast.remove();
      }, 280);
    }, ttl);
  }

  public dispose(): void {
    this.container.remove();
  }
}
