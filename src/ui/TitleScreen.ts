import { ASSET_URLS } from '../assets/manifest';
import { audioEngine } from '../audio';
import { apiClient, saveManager } from '../services';
import type { GlobalStats } from '../types/api';
import type { SaveSlotData } from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export interface TitleScreenCallbacks {
  onNewChronicle: () => void;
  onContinue: (save: SaveSlotData) => void;
  onOpenSaveSlots: () => void;
  onOpenBossRush: () => void;
  onOpenTimeline: () => void;
  onOpenLeaderboard: () => void;
  onOpenNexus?: () => void;
  onOpenSettings: () => void;
}

function formatDurationShort(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function findMostRecentSave(): SaveSlotData | null {
  const slots = saveManager.listAllSlots().filter((s) => s.exists && s.updatedAt !== null);
  if (slots.length === 0) return null;

  slots.sort((a, b) => {
    const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
    const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
    return tb - ta;
  });

  return saveManager.loadSlot(slots[0].slotKey);
}

export class TitleScreen {
  private readonly root: HTMLElement;
  private readonly callbacks: TitleScreenCallbacks;
  private continueBtn: HTMLButtonElement | null = null;
  private continueMetaEl: HTMLElement | null = null;
  private statusDotEl: HTMLElement | null = null;
  private statusTextEl: HTMLElement | null = null;
  private runsCountEl: HTMLElement | null = null;
  private latestSave: SaveSlotData | null = null;
  private mounted = false;

  constructor(callbacks: TitleScreenCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('section');
    this.root.id = 'title-screen';
    this.root.className = 'title-screen';
    this.root.setAttribute('aria-label', 'EMBERCLOCK Title Menu');
    this.buildDom();
  }

  private buildDom(): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'title-screen__backdrop';
    backdrop.style.backgroundImage = `url('${ASSET_URLS.keyArt}')`;

    const scrim = document.createElement('div');
    scrim.className = 'title-screen__scrim';

    const ledger = document.createElement('div');
    ledger.className = 'title-screen__ledger';

    // Brand block
    const brand = document.createElement('header');
    brand.className = 'title-screen__brand';

    const crestRow = document.createElement('div');
    crestRow.className = 'title-screen__crest-row';

    const crestImg = document.createElement('img');
    crestImg.className = 'title-screen__crest';
    crestImg.src = ASSET_URLS.crest;
    crestImg.alt = 'Emberclock Astrolabe Crest';

    const eraMark = document.createElement('div');
    eraMark.className = 'title-screen__era-mark';
    eraMark.textContent = 'AETHEL-VANE • ZERO HOUR 11:59:59';

    appendNodes(crestRow, crestImg, eraMark);

    const h1 = document.createElement('h1');
    h1.className = 'title-screen__heading';
    h1.textContent = 'EMBERCLOCK';

    const subtitle = document.createElement('div');
    subtitle.className = 'title-screen__subtitle';
    subtitle.textContent = 'Chronicles of the Sundering';

    const tagline = document.createElement('p');
    tagline.className = 'title-screen__tagline';
    tagline.textContent =
      'Wield the living mainspring across five fractured chapters. Freeze projectiles in Chrono Stasis, fight beside your past Echo, and decide whether the Great Sundial endures or shatters.';

    appendNodes(brand, crestRow, h1, subtitle, tagline);

    // Primary Navigation Ledger
    const nav = document.createElement('nav');
    nav.className = 'title-screen__nav';
    nav.setAttribute('aria-label', 'Primary Menu');

    const continueBtn = this.createMenuButton(
      'btn-continue',
      'Continue Chronicle',
      '',
      true,
      () => {
        if (this.latestSave) {
          this.callbacks.onContinue(this.latestSave);
        }
      },
    );
    continueBtn.classList.add('is-hidden');
    this.continueBtn = continueBtn;
    this.continueMetaEl = continueBtn.querySelector('.title-menu-btn__meta');

    const newBtn = this.createMenuButton(
      'btn-new-chronicle',
      'New Chronicle',
      'Chapter I — Sunless Foundry',
      true,
      () => this.callbacks.onNewChronicle(),
    );

    const loadBtn = this.createMenuButton(
      'btn-load-cloud',
      'Load / Cloud Save',
      '3 Slots & Cloudflare Sync',
      false,
      () => this.callbacks.onOpenSaveSlots(),
    );

    const bossRushBtn = this.createMenuButton(
      'btn-boss-rush',
      'Boss Rush Arena',
      '5 Guardians • Practice & Gauntlet',
      false,
      () => this.callbacks.onOpenBossRush(),
    );

    const timelineBtn = this.createMenuButton(
      'btn-title-timeline',
      'Chronicle Timeline',
      '7 Eras • 20 Causal Nodes',
      false,
      () => this.callbacks.onOpenTimeline(),
    );

    const nexusBtn = this.createMenuButton(
      'btn-title-nexus',
      'Chrono Nexus',
      'Live World • Daily • Oracle',
      false,
      () => this.callbacks.onOpenNexus?.(),
    );

    const leaderboardBtn = this.createMenuButton(
      'btn-title-leaderboard',
      'Global Leaderboard',
      'Campaign • Boss Rush • Speedrun',
      false,
      () => this.callbacks.onOpenLeaderboard(),
    );

    const settingsBtn = this.createMenuButton(
      'btn-title-settings',
      'Settings & Controls',
      'Audio Mixer • Bindings',
      false,
      () => this.callbacks.onOpenSettings(),
    );

    appendNodes(nav,
      continueBtn,
      newBtn,
      loadBtn,
      bossRushBtn,
      nexusBtn,
      timelineBtn,
      leaderboardBtn,
      settingsBtn,
    );

    // Live Telemetry Footer
    const footer = document.createElement('footer');
    footer.className = 'title-screen__footer';

    const telemetry = document.createElement('div');
    telemetry.className = 'title-telemetry';
    telemetry.id = 'title-telemetry';

    const statusWrap = document.createElement('span');
    statusWrap.className = 'title-telemetry__status';

    const dot = document.createElement('span');
    dot.className = 'title-telemetry__dot';
    this.statusDotEl = dot;

    const statusText = document.createElement('span');
    statusText.id = 'title-connection-status';
    statusText.textContent = 'Connecting to Aethel-Vane Ledger...';
    this.statusTextEl = statusText;

    appendNodes(statusWrap, dot, statusText);

    const runsCount = document.createElement('span');
    runsCount.id = 'title-global-runs';
    runsCount.textContent = 'Global Runs: —';
    this.runsCountEl = runsCount;

    appendNodes(telemetry, statusWrap, runsCount);
    appendNodes(footer, telemetry);

    appendNodes(ledger, brand, nav, footer);

    // Right-hand atmospheric horology note over key art
    const showcase = document.createElement('aside');
    showcase.className = 'title-screen__showcase';

    const note = document.createElement('div');
    note.className = 'title-screen__clock-note';

    const clockTime = document.createElement('div');
    clockTime.className = 'title-screen__clock-time';
    clockTime.textContent = 'XI : LIX : LIX';

    const clockCaption = document.createElement('div');
    clockCaption.className = 'title-screen__clock-caption';
    clockCaption.textContent =
      '“Five Resonant Gears hold the sun at zenith. One fractured mainspring will decide the dawn.”';

    appendNodes(note, clockTime, clockCaption);
    appendNodes(showcase, note);

    appendNodes(this.root, backdrop, scrim, ledger, showcase);
  }

  private createMenuButton(
    id: string,
    label: string,
    meta: string,
    primary: boolean,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = primary ? 'title-menu-btn title-menu-btn--primary' : 'title-menu-btn';

    const labelSpan = document.createElement('span');
    labelSpan.textContent = label;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'title-menu-btn__meta';
    metaSpan.textContent = meta;

    appendNodes(btn, labelSpan, metaSpan);

    btn.addEventListener('mouseenter', () => {
      audioEngine.playSfx('ui_hover', 0.45);
    });
    btn.addEventListener('click', () => {
      void audioEngine.unlock();
      audioEngine.playSfx('ui_click', 0.7);
      onClick();
    });

    return btn;
  }

  public mount(container: HTMLElement): void {
    if (!this.mounted) {
      container.appendChild(this.root);
      this.mounted = true;
    }
    this.refresh();
  }

  public show(): void {
    this.root.classList.remove('is-hidden');
    this.refresh();
  }

  public hide(): void {
    this.root.classList.add('is-hidden');
  }

  public isVisible(): boolean {
    return !this.root.classList.contains('is-hidden');
  }

  public refresh(): void {
    this.latestSave = findMostRecentSave();
    if (this.continueBtn && this.continueMetaEl) {
      if (this.latestSave) {
        this.continueBtn.classList.remove('is-hidden');
        const pathLabel =
          this.latestSave.chronoPath.charAt(0).toUpperCase() +
          this.latestSave.chronoPath.slice(1);
        this.continueMetaEl.textContent = `Ch. ${this.latestSave.currentChapter} • ${pathLabel} • ${formatDurationShort(this.latestSave.totalPlayTimeMs)}`;
      } else {
        this.continueBtn.classList.add('is-hidden');
      }
    }
    void this.fetchTelemetry();
  }

  private async fetchTelemetry(): Promise<void> {
    const result = await apiClient.fetchGlobalStats();
    if (result.ok) {
      this.applyGlobalStats(result.data);
    } else if (this.statusDotEl && this.statusTextEl && this.runsCountEl) {
      this.statusDotEl.className = 'title-telemetry__dot is-offline';
      this.statusTextEl.textContent = 'Offline Ledger (Local Saves Active)';
      const localCount = saveManager.loadGlobalProfile().localLeaderboardCache.length;
      this.runsCountEl.textContent = `Local Runs: ${localCount}`;
    }
  }

  private applyGlobalStats(stats: GlobalStats): void {
    if (!this.statusDotEl || !this.statusTextEl || !this.runsCountEl) return;
    this.statusDotEl.className = 'title-telemetry__dot is-online';
    this.statusTextEl.textContent = 'Cloudflare Chronicle Sync Online';
    const fastest =
      stats.fastestClearMs !== null ? ` • Fastest ${formatDurationShort(stats.fastestClearMs)}` : '';
    this.runsCountEl.textContent = `Global Runs: ${stats.totalRuns.toLocaleString()}${fastest}`;
  }

  public dispose(): void {
    this.root.remove();
    this.mounted = false;
  }
}
