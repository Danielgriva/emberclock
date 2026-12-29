import { getBiomeBannerUrl } from '../assets/manifest';
import { audioEngine } from '../audio';
import {
  CHAPTER_BY_ID,
  TIMELINE_ERAS,
  TIMELINE_NODES,
  TIMELINE_NODE_BY_ID,
  type TimelineNodeData,
} from '../data';
import type { ChapterId, ChronoPath } from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export interface TimelineStateSnapshot {
  currentChapter: ChapterId;
  unlockedChapters: readonly ChapterId[];
  completedChapters: readonly ChapterId[];
  visitedNodes: readonly string[];
  storyFlags: Readonly<Record<string, boolean | string | number>>;
  chronoPath: ChronoPath;
  unlockedEndings: readonly string[];
}

export interface TimelineDrawerCallbacks {
  onClose: () => void;
  onTimeJumpChapter: (chapterId: ChapterId) => void;
}

const TRACK_BASE_WIDTH = 1960;
const TRACK_HEIGHT = 460;

export class TimelineDrawer {
  private readonly backdrop: HTMLElement;
  private readonly callbacks: TimelineDrawerCallbacks;
  private scrollEl!: HTMLElement;
  private canvasEl!: HTMLElement;
  private graphAreaEl!: HTMLElement;
  private inspectorEl!: HTMLElement;
  private zoomLabelEl!: HTMLElement;
  private progressLabelEl!: HTMLElement;

  private zoom = 1;
  private selectedNodeId: string = TIMELINE_NODES[0]?.id ?? 'node_dying_sun';
  private state: TimelineStateSnapshot = {
    currentChapter: 1,
    unlockedChapters: [1],
    completedChapters: [],
    visitedNodes: [],
    storyFlags: {},
    chronoPath: 'weaver',
    unlockedEndings: [],
  };

  private panPointerId: number | null = null;
  private panStartX = 0;
  private panStartY = 0;
  private panStartScrollLeft = 0;
  private panStartScrollTop = 0;

  constructor(callbacks: TimelineDrawerCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'timeline-modal';
    this.backdrop.className = 'ec-modal-backdrop is-hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Chronicle Timeline');
    this.buildDom();
  }

  private buildDom(): void {
    const modal = document.createElement('div');
    modal.className = 'ec-modal ec-modal--wide';

    // Header
    const header = document.createElement('header');
    header.className = 'ec-modal__header timeline-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ec-modal__title-wrap';

    const eyebrow = document.createElement('span');
    eyebrow.className = 'ec-modal__eyebrow';
    eyebrow.textContent = 'SEVEN ERAS • CAUSALITY MAP';

    const title = document.createElement('h2');
    title.className = 'ec-modal__title';
    title.textContent = 'Chronicle Timeline';

    appendNodes(titleWrap, eyebrow, title);

    const headerActions = document.createElement('div');
    headerActions.className = 'timeline-header__actions';

    this.progressLabelEl = document.createElement('span');
    this.progressLabelEl.className = 'ec-tag';
    this.progressLabelEl.id = 'timeline-discovery-count';
    this.progressLabelEl.textContent = '0 / 20 Nodes';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-timeline-close';
    closeBtn.className = 'ec-btn ec-btn--sm';
    closeBtn.innerHTML = 'Close<span class="kbd-hint"> [Esc]</span>';
    closeBtn.addEventListener('click', () => {
      audioEngine.playSfx('ui_close', 0.6);
      this.callbacks.onClose();
    });

    appendNodes(headerActions, this.progressLabelEl, closeBtn);
    appendNodes(header, titleWrap, headerActions);

    // Body layout
    const layout = document.createElement('div');
    layout.className = 'timeline-layout';

    // Left viewport
    const viewportWrap = document.createElement('div');
    viewportWrap.className = 'timeline-viewport-wrap';

    const toolbar = document.createElement('div');
    toolbar.className = 'timeline-toolbar';

    const legend = document.createElement('div');
    legend.className = 'timeline-toolbar__legend';
    legend.innerHTML =
      '<span class="ec-tag ec-tag--preserver">Preserver</span>' +
      '<span class="ec-tag ec-tag--breaker">Breaker</span>' +
      '<span class="ec-tag ec-tag--weaver">Weaver</span>' +
      '<span>Drag to pan • Select any node to inspect or Time-Jump</span>';

    const zoomControls = document.createElement('div');
    zoomControls.className = 'timeline-toolbar__controls';

    const zoomOutBtn = document.createElement('button');
    zoomOutBtn.type = 'button';
    zoomOutBtn.id = 'btn-timeline-zoom-out';
    zoomOutBtn.className = 'ec-btn ec-btn--sm ec-btn--icon';
    zoomOutBtn.textContent = '−';
    zoomOutBtn.addEventListener('click', () => this.setZoom(this.zoom - 0.15));

    this.zoomLabelEl = document.createElement('span');
    this.zoomLabelEl.className = 'ec-tag';
    this.zoomLabelEl.textContent = '100%';

    const zoomInBtn = document.createElement('button');
    zoomInBtn.type = 'button';
    zoomInBtn.id = 'btn-timeline-zoom-in';
    zoomInBtn.className = 'ec-btn ec-btn--sm ec-btn--icon';
    zoomInBtn.textContent = '+';
    zoomInBtn.addEventListener('click', () => this.setZoom(this.zoom + 0.15));

    const zoomResetBtn = document.createElement('button');
    zoomResetBtn.type = 'button';
    zoomResetBtn.id = 'btn-timeline-zoom-reset';
    zoomResetBtn.className = 'ec-btn ec-btn--sm ec-btn--ghost';
    zoomResetBtn.textContent = 'Reset';
    zoomResetBtn.addEventListener('click', () => this.setZoom(1));

    appendNodes(zoomControls, zoomOutBtn, this.zoomLabelEl, zoomInBtn, zoomResetBtn);
    appendNodes(toolbar, legend, zoomControls);

    this.scrollEl = document.createElement('div');
    this.scrollEl.className = 'timeline-scroll';
    this.scrollEl.id = 'timeline-scroll';

    this.canvasEl = document.createElement('div');
    this.canvasEl.className = 'timeline-canvas';
    this.canvasEl.style.width = `${TRACK_BASE_WIDTH}px`;

    const erasRow = document.createElement('div');
    erasRow.className = 'timeline-eras-row';
    for (const era of TIMELINE_ERAS) {
      const col = document.createElement('div');
      col.className = 'timeline-era-col';
      const roman = document.createElement('div');
      roman.className = 'timeline-era-col__roman';
      roman.textContent = era.roman;
      const name = document.createElement('div');
      name.className = 'timeline-era-col__name';
      name.textContent = era.name;
      const years = document.createElement('div');
      years.className = 'timeline-era-col__years';
      years.textContent = era.yearsLabel;
      appendNodes(col, roman, name, years);
      appendNodes(erasRow, col);
    }

    this.graphAreaEl = document.createElement('div');
    this.graphAreaEl.className = 'timeline-graph-area';
    this.graphAreaEl.style.height = `${TRACK_HEIGHT}px`;

    appendNodes(this.canvasEl, erasRow, this.graphAreaEl);
    appendNodes(this.scrollEl, this.canvasEl);

    // Touch + Mouse drag-to-pan support via Pointer Events
    const stopPan = (e: PointerEvent): void => {
      if (this.panPointerId !== e.pointerId) return;
      this.panPointerId = null;
      if (this.scrollEl.hasPointerCapture(e.pointerId)) {
        try {
          this.scrollEl.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
    };

    this.scrollEl.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button')) return;
      this.panPointerId = e.pointerId;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      this.panStartScrollLeft = this.scrollEl.scrollLeft;
      this.panStartScrollTop = this.scrollEl.scrollTop;
      try {
        this.scrollEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore on synthetic pointers
      }
    });

    this.scrollEl.addEventListener('pointermove', (e) => {
      if (this.panPointerId !== e.pointerId) return;
      e.preventDefault();
      this.scrollEl.scrollLeft = this.panStartScrollLeft - (e.clientX - this.panStartX);
      this.scrollEl.scrollTop = this.panStartScrollTop - (e.clientY - this.panStartY);
    });

    this.scrollEl.addEventListener('pointerup', stopPan);
    this.scrollEl.addEventListener('pointercancel', stopPan);
    this.scrollEl.addEventListener('lostpointercapture', stopPan);

    appendNodes(viewportWrap, toolbar, this.scrollEl);

    // Right inspector
    this.inspectorEl = document.createElement('aside');
    this.inspectorEl.className = 'timeline-inspector';
    this.inspectorEl.id = 'timeline-inspector';

    appendNodes(layout, viewportWrap, this.inspectorEl);
    appendNodes(modal, header, layout);
    appendNodes(this.backdrop, modal);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        audioEngine.playSfx('ui_close', 0.6);
        this.callbacks.onClose();
      }
    });
  }

  private setZoom(nextZoom: number): void {
    this.zoom = Math.max(0.65, Math.min(1.35, Math.round(nextZoom * 100) / 100));
    this.canvasEl.style.transform = `scale(${this.zoom})`;
    this.zoomLabelEl.textContent = `${Math.round(this.zoom * 100)}%`;
  }

  private isNodeUnlocked(node: TimelineNodeData): boolean {
    if (node.unlockedByDefault) return true;
    if (this.state.visitedNodes.includes(node.id)) return true;
    if (node.unlockFlag && this.state.storyFlags[node.unlockFlag]) return true;
    if (node.unlockFlag && this.state.unlockedEndings.includes(node.unlockFlag)) return true;
    if (node.chapterId && this.state.unlockedChapters.includes(node.chapterId)) return true;
    return false;
  }

  private renderGraph(): void {
    this.graphAreaEl.replaceChildren();

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'timeline-svg');
    svg.setAttribute('viewBox', `0 0 ${TRACK_BASE_WIDTH} ${TRACK_HEIGHT}`);
    svg.setAttribute('preserveAspectRatio', 'none');

    let discoveredCount = 0;

    // Render SVG Bezier causal dependency edges first
    for (const node of TIMELINE_NODES) {
      const fromX = node.x * TRACK_BASE_WIDTH;
      const fromY = node.y * TRACK_HEIGHT;
      const fromUnlocked = this.isNodeUnlocked(node);
      if (fromUnlocked) discoveredCount += 1;

      for (const targetId of node.connectedTo) {
        const target = TIMELINE_NODE_BY_ID[targetId];
        if (!target) continue;

        const toX = target.x * TRACK_BASE_WIDTH;
        const toY = target.y * TRACK_HEIGHT;
        const midX = (fromX + toX) * 0.5;

        const path = document.createElementNS(svgNS, 'path');
        const d = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} C ${midX.toFixed(1)} ${fromY.toFixed(1)}, ${midX.toFixed(1)} ${toY.toFixed(1)}, ${toX.toFixed(1)} ${toY.toFixed(1)}`;
        path.setAttribute('d', d);

        const toUnlocked = this.isNodeUnlocked(target);
        let edgeClass = 'timeline-edge';
        if (fromUnlocked && toUnlocked) {
          edgeClass += ' timeline-edge--unlocked';
        }
        if (target.pathAffinity && target.pathAffinity === this.state.chronoPath) {
          edgeClass += ` timeline-edge--${target.pathAffinity}`;
        } else if (target.pathAffinity && toUnlocked) {
          edgeClass += ` timeline-edge--${target.pathAffinity}`;
        }
        path.setAttribute('class', edgeClass);
        appendNodes(svg, path);
      }
    }

    appendNodes(this.graphAreaEl, svg);
    this.progressLabelEl.textContent = `${discoveredCount} / ${TIMELINE_NODES.length} Nodes`;

    // Render interactive Node cards
    for (const node of TIMELINE_NODES) {
      const unlocked = this.isNodeUnlocked(node);
      const isSelected = node.id === this.selectedNodeId;
      const isPlayableChapter = node.chapterId !== undefined;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `timeline-node-${node.id}`;
      btn.className = 'timeline-node';
      if (isPlayableChapter) btn.classList.add('timeline-node--chapter');
      if (!unlocked) btn.classList.add('is-locked');
      if (isSelected) btn.classList.add('is-selected');

      btn.style.left = `${(node.x * 100).toFixed(2)}%`;
      btn.style.top = `${(node.y * 100).toFixed(2)}%`;

      if (isPlayableChapter && node.chapterId) {
        const bannerUrl = getBiomeBannerUrl(node.chapterId);
        if (bannerUrl) {
          const img = document.createElement('img');
          img.className = 'timeline-node__banner';
          img.src = bannerUrl;
          img.alt = CHAPTER_BY_ID[node.chapterId]?.title ?? node.title;
          appendNodes(btn, img);
        }
      }

      const body = document.createElement('div');
      body.className = isPlayableChapter ? 'timeline-node__body' : '';

      const year = document.createElement('div');
      year.className = 'timeline-node__year';
      year.textContent = node.chapterId
        ? `${node.yearLabel} • CH. ${node.chapterId}`
        : node.yearLabel;

      const title = document.createElement('div');
      title.className = 'timeline-node__title';
      title.textContent = unlocked || !node.secret ? node.title : 'Sealed Paradox Fragment';

      appendNodes(body, year, title);
      appendNodes(btn, body);

      btn.addEventListener('click', () => {
        audioEngine.playSfx('ui_click', 0.6);
        this.selectedNodeId = node.id;
        this.renderGraph();
        this.renderInspector();
      });

      appendNodes(this.graphAreaEl, btn);
    }
  }

  private renderInspector(): void {
    this.inspectorEl.replaceChildren();
    const node = TIMELINE_NODE_BY_ID[this.selectedNodeId] ?? TIMELINE_NODES[0];
    if (!node) return;

    const unlocked = this.isNodeUnlocked(node);
    const era = TIMELINE_ERAS[node.eraIndex];

    const scrollBody = document.createElement('div');
    scrollBody.className = 'timeline-inspector__scroll';

    const chapForBanner: ChapterId = node.chapterId ?? node.chapter;
    const bannerUrl = getBiomeBannerUrl(chapForBanner);
    if (bannerUrl) {
      const img = document.createElement('img');
      img.className = 'timeline-inspector__banner';
      img.src = bannerUrl;
      img.alt = node.title;
      appendNodes(scrollBody, img);
    }

    const metaRow = document.createElement('div');
    metaRow.style.display = 'flex';
    metaRow.style.flexWrap = 'wrap';
    metaRow.style.gap = '6px';

    const eraTag = document.createElement('span');
    eraTag.className = 'ec-tag';
    eraTag.textContent = era ? `${era.roman} • ${node.yearLabel}` : node.yearLabel;
    appendNodes(metaRow, eraTag);

    if (node.pathAffinity) {
      const pTag = document.createElement('span');
      pTag.className = `ec-tag ec-tag--${node.pathAffinity}`;
      pTag.textContent = node.pathAffinity;
      appendNodes(metaRow, pTag);
    }

    const statusTag = document.createElement('span');
    statusTag.className = unlocked ? 'ec-tag ec-tag--weaver' : 'ec-tag';
    statusTag.textContent = unlocked ? 'Discovered' : 'Sealed';
    appendNodes(metaRow, statusTag);

    const title = document.createElement('h3');
    title.className = 'timeline-inspector__title';
    title.textContent = unlocked || !node.secret ? node.title : 'Sealed Paradox Fragment';

    const summary = document.createElement('div');
    summary.className = 'timeline-inspector__summary';
    summary.textContent = unlocked
      ? node.summary
      : `Explore Chapter ${node.chapter} and commune with Lore Shrines to unseal this record.`;

    const lore = document.createElement('div');
    lore.className = 'timeline-inspector__lore';
    lore.textContent = unlocked
      ? node.loreBody
      : 'The brass ledger pages for this timestamp remain corroded by Zero Hour static.';

    appendNodes(scrollBody, metaRow, title, summary, lore);

    if (node.relicHint && unlocked) {
      const hint = document.createElement('div');
      hint.className = 'ec-status-msg';
      hint.textContent = `Relic Resonance: ${node.relicHint}`;
      appendNodes(scrollBody, hint);
    }

    appendNodes(this.inspectorEl, scrollBody);

    // Pinned Time-Jump to Chapter Footer Action (always immediately visible)
    const jumpChapterId: ChapterId = node.chapterId ?? node.chapter;
    const chapterDef = CHAPTER_BY_ID[jumpChapterId];
    const chapterUnlocked = this.state.unlockedChapters.includes(jumpChapterId);
    const chapterCleared = this.state.completedChapters.includes(jumpChapterId);

    if (chapterDef) {
      const jumpFooter = document.createElement('div');
      jumpFooter.className = 'timeline-inspector__footer';

      const jumpInfo = document.createElement('div');
      jumpInfo.className = 'ec-status-msg';
      jumpInfo.textContent = `${chapterDef.numberLabel}: ${chapterDef.title}${chapterCleared ? ' (Cleared)' : ''}`;

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.id = 'btn-timeline-jump';
      jumpBtn.className = chapterUnlocked ? 'ec-btn ec-btn--primary' : 'ec-btn';
      jumpBtn.disabled = !chapterUnlocked;
      jumpBtn.textContent = chapterUnlocked
        ? `Time-Jump to Chapter ${jumpChapterId}`
        : `Unlock Chapter ${jumpChapterId} First`;

      jumpBtn.addEventListener('click', () => {
        if (!chapterUnlocked) return;
        audioEngine.playSfx('timeline_jump', 0.85);
        this.callbacks.onTimeJumpChapter(jumpChapterId);
      });

      appendNodes(jumpFooter, jumpInfo, jumpBtn);
      appendNodes(this.inspectorEl, jumpFooter);
    }
  }

  private scrollSelectedNodeIntoView(): void {
    const node = TIMELINE_NODE_BY_ID[this.selectedNodeId] ?? TIMELINE_NODES[0];
    if (!node) return;
    const targetX = node.x * TRACK_BASE_WIDTH * this.zoom;
    const targetY = (68 + 10 + node.y * TRACK_HEIGHT) * this.zoom;
    const desiredLeft = Math.max(0, targetX - this.scrollEl.clientWidth * 0.45);
    const desiredTop = Math.max(0, targetY - this.scrollEl.clientHeight * 0.45);
    this.scrollEl.scrollLeft = desiredLeft;
    this.scrollEl.scrollTop = desiredTop;
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.backdrop);
  }

  public open(state: TimelineStateSnapshot): void {
    this.state = state;
    this.renderGraph();
    this.renderInspector();
    this.backdrop.classList.remove('is-hidden');
    audioEngine.playSfx('ui_open', 0.6);
    requestAnimationFrame(() => {
      this.scrollSelectedNodeIntoView();
    });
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
