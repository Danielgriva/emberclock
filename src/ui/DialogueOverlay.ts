import { ASSET_URLS, getPortraitUrl } from '../assets/manifest';
import { audioEngine } from '../audio';
import { SPEAKER_PROFILES, getRelicById } from '../data';
import type { DialogueChoiceData, DialogueLineData, DialogueSceneData } from '../data/story';
import type { ChronoPath } from '../types/game';

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

export interface DialogueContext {
  storyFlags?: Readonly<Record<string, boolean | string | number>>;
  chronoPath?: ChronoPath;
}

export interface DialogueCallbacks {
  onChoiceSelected?: (choice: DialogueChoiceData, scene: DialogueSceneData) => void;
  onSceneComplete: (scene: DialogueSceneData, lastChoice?: DialogueChoiceData) => void;
}

const CHARS_PER_SEC = 58;

export class DialogueOverlay {
  private readonly root: HTMLElement;
  private readonly portraitFrameEl: HTMLElement;
  private readonly speakerNameEl: HTMLElement;
  private readonly speakerTitleEl: HTMLElement;
  private readonly sceneTitleEl: HTMLElement;
  private readonly boxEl: HTMLElement;
  private readonly textEl: HTMLElement;
  private readonly choicesEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly skipBtn: HTMLButtonElement;

  private activeScene: DialogueSceneData | null = null;
  private activeContext: DialogueContext = {};
  private activeCallbacks: DialogueCallbacks | null = null;
  private lineIndex = 0;
  private currentLine: DialogueLineData | null = null;
  private lastChoice: DialogueChoiceData | undefined;

  private fullText = '';
  private revealedCount = 0;
  private typingDone = false;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private charAccumulator = 0;
  private blipCounter = 0;

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.activeScene) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      this.handleAdvanceInteraction();
      return;
    }

    if (this.typingDone && this.currentLine?.choices && this.currentLine.choices.length > 0) {
      const num = Number(e.key);
      if (num >= 1 && num <= 9) {
        const buttons = this.choicesEl.querySelectorAll<HTMLButtonElement>('button.dialogue-choice-btn');
        const target = buttons[num - 1];
        if (target && !target.disabled) {
          e.preventDefault();
          e.stopPropagation();
          target.click();
        }
      }
    }
  };

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'dialogue-overlay';
    this.root.className = 'dialogue-overlay is-hidden';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Story Dialogue');

    const stage = document.createElement('div');
    stage.className = 'dialogue-stage';

    this.portraitFrameEl = document.createElement('div');
    this.portraitFrameEl.className = 'dialogue-portrait-frame';
    this.portraitFrameEl.id = 'dialogue-portrait-frame';

    this.boxEl = document.createElement('div');
    this.boxEl.className = 'dialogue-box';
    this.boxEl.id = 'dialogue-box';

    const header = document.createElement('div');
    header.className = 'dialogue-box__header';

    const speakerWrap = document.createElement('div');
    speakerWrap.className = 'dialogue-box__speaker';

    this.speakerNameEl = document.createElement('div');
    this.speakerNameEl.className = 'dialogue-box__name';
    this.speakerNameEl.id = 'dialogue-speaker-name';

    this.speakerTitleEl = document.createElement('div');
    this.speakerTitleEl.className = 'dialogue-box__title';
    this.speakerTitleEl.id = 'dialogue-speaker-title';

    appendNodes(speakerWrap, this.speakerNameEl, this.speakerTitleEl);

    this.sceneTitleEl = document.createElement('div');
    this.sceneTitleEl.className = 'dialogue-box__scene-title';

    appendNodes(header, speakerWrap, this.sceneTitleEl);

    this.textEl = document.createElement('div');
    this.textEl.className = 'dialogue-box__text';
    this.textEl.id = 'dialogue-text';

    this.choicesEl = document.createElement('div');
    this.choicesEl.className = 'dialogue-choices is-hidden';
    this.choicesEl.id = 'dialogue-choices';

    const footer = document.createElement('div');
    footer.className = 'dialogue-box__footer';

    this.promptEl = document.createElement('span');
    this.promptEl.id = 'dialogue-advance-prompt';
    this.promptEl.innerHTML = 'Tap<span class="kbd-hint"> or press [Space]</span> to continue';

    this.skipBtn = document.createElement('button');
    this.skipBtn.type = 'button';
    this.skipBtn.id = 'btn-dialogue-skip';
    this.skipBtn.className = 'ec-btn ec-btn--ghost ec-btn--sm';
    this.skipBtn.textContent = 'Skip Scene';
    this.skipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      audioEngine.playSfx('ui_click', 0.6);
      this.skipScene();
    });

    appendNodes(footer, this.promptEl, this.skipBtn);

    appendNodes(this.boxEl, header, this.textEl, this.choicesEl, footer);
    this.root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button')) return;
      this.handleAdvanceInteraction();
    });

    appendNodes(stage, this.portraitFrameEl, this.boxEl);
    appendNodes(this.root, stage);
  }

  public mount(container: HTMLElement): void {
    container.appendChild(this.root);
  }

  public isOpen(): boolean {
    return this.activeScene !== null;
  }

  public open(
    scene: DialogueSceneData,
    callbacks: DialogueCallbacks,
    context: DialogueContext = {},
  ): void {
    this.stopTyping();
    this.activeScene = scene;
    this.activeCallbacks = callbacks;
    this.activeContext = context;
    this.lastChoice = undefined;
    this.lineIndex = 0;

    this.sceneTitleEl.textContent = scene.title;
    this.root.classList.remove('is-hidden');
    audioEngine.playSfx('ui_open', 0.55);
    window.addEventListener('keydown', this.handleKeyDown, true);

    const firstValid = this.findNextEligibleIndex(0);
    if (firstValid === -1) {
      this.finishScene();
      return;
    }
    this.showLineAt(firstValid);
  }

  public close(): void {
    this.stopTyping();
    this.activeScene = null;
    this.currentLine = null;
    this.activeCallbacks = null;
    this.root.classList.add('is-hidden');
    window.removeEventListener('keydown', this.handleKeyDown, true);
  }

  private findNextEligibleIndex(startIdx: number): number {
    if (!this.activeScene) return -1;
    const flags = this.activeContext.storyFlags ?? {};
    for (let i = startIdx; i < this.activeScene.lines.length; i++) {
      const candidate = this.activeScene.lines[i];
      if (candidate.requiresFlag && !flags[candidate.requiresFlag]) {
        continue;
      }
      if (candidate.requiresPath && this.activeContext.chronoPath && candidate.requiresPath !== this.activeContext.chronoPath) {
        continue;
      }
      return i;
    }
    return -1;
  }

  private showLineAt(index: number): void {
    if (!this.activeScene) return;
    const line = this.activeScene.lines[index];
    if (!line) {
      this.finishScene();
      return;
    }

    this.lineIndex = index;
    this.currentLine = line;
    this.fullText = line.text;
    this.revealedCount = 0;
    this.typingDone = false;
    this.charAccumulator = 0;
    this.blipCounter = 0;

    const profile = SPEAKER_PROFILES[line.speaker];
    const accent = profile?.accentColor ?? '#D99B26';
    this.boxEl.style.borderTopColor = accent;
    this.speakerNameEl.textContent = line.speakerName || profile.name;
    this.speakerNameEl.style.color = accent;
    this.speakerTitleEl.textContent = line.speakerTitle ?? profile.title;

    // Portrait frame
    this.portraitFrameEl.replaceChildren();
    const portraitUrl = getPortraitUrl(line.speaker);
    if (portraitUrl) {
      const img = document.createElement('img');
      img.className = 'dialogue-portrait-frame__img';
      img.src = portraitUrl;
      img.alt = `${line.speakerName} portrait`;
      appendNodes(this.portraitFrameEl, img);
    } else {
      const crest = document.createElement('img');
      crest.className = 'dialogue-portrait-frame__crest';
      crest.src = ASSET_URLS.crest;
      crest.alt = 'The Brass Ledger';
      appendNodes(this.portraitFrameEl, crest);
    }

    const emotionTag = document.createElement('span');
    emotionTag.className = 'dialogue-portrait-frame__emotion';
    emotionTag.textContent = line.emotion;
    appendNodes(this.portraitFrameEl, emotionTag);

    if (line.sfx) {
      audioEngine.playSfx(line.sfx, 0.75);
    }

    // Hide choices until typing completes
    this.choicesEl.replaceChildren();
    this.choicesEl.classList.add('is-hidden');
    this.textEl.textContent = '';

    const hasChoices = Boolean(line.choices && line.choices.length > 0);
    this.skipBtn.classList.toggle('is-hidden', hasChoices);
    this.promptEl.innerHTML = 'Tap<span class="kbd-hint"> or press [Space]</span> to reveal';

    this.startTyping();
  }

  private startTyping(): void {
    this.stopTyping();
    this.lastFrameTime = performance.now();

    const step = (now: number): void => {
      const dt = Math.min(0.1, Math.max(0, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      this.charAccumulator += dt * CHARS_PER_SEC;
      const charsToAdd = Math.floor(this.charAccumulator);
      if (charsToAdd > 0) {
        this.charAccumulator -= charsToAdd;
        const prevCount = this.revealedCount;
        this.revealedCount = Math.min(this.fullText.length, this.revealedCount + charsToAdd);
        this.textEl.textContent = this.fullText.slice(0, this.revealedCount);

        for (let i = prevCount; i < this.revealedCount; i++) {
          const ch = this.fullText[i];
          if (ch && ch !== ' ' && ch !== '\n') {
            this.blipCounter += 1;
            if (this.blipCounter % 3 === 1 && this.currentLine) {
              audioEngine.playDialogueBlip(this.currentLine.speaker);
            }
          }
        }
      }

      if (this.revealedCount >= this.fullText.length) {
        this.completeCurrentTyping();
        return;
      }

      this.rafId = requestAnimationFrame(step);
    };

    this.rafId = requestAnimationFrame(step);
  }

  private stopTyping(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private completeCurrentTyping(): void {
    this.stopTyping();
    this.revealedCount = this.fullText.length;
    this.textEl.textContent = this.fullText;
    this.typingDone = true;

    if (this.currentLine?.choices && this.currentLine.choices.length > 0) {
      this.renderChoices(this.currentLine.choices);
      this.promptEl.innerHTML =
        'Tap a Temporal Choice<span class="kbd-hint"> (or press 1–3)</span>';
    } else {
      this.promptEl.innerHTML = 'Tap<span class="kbd-hint"> or press [Space]</span> to continue';
    }
  }

  private renderChoices(choices: readonly DialogueChoiceData[]): void {
    this.choicesEl.replaceChildren();
    const flags = this.activeContext.storyFlags ?? {};

    choices.forEach((choice, idx) => {
      if (choice.requirementFlag && !flags[choice.requirementFlag]) {
        return;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `dialogue-choice-${choice.id}`;
      const pathClass = choice.pathShift ? ` dialogue-choice-btn--${choice.pathShift.path}` : '';
      btn.className = `dialogue-choice-btn${pathClass}`;

      const main = document.createElement('div');
      main.className = 'dialogue-choice-btn__main';

      const lbl = document.createElement('div');
      lbl.className = 'dialogue-choice-btn__label';
      lbl.textContent = `${idx + 1}. ${choice.label}`;

      const preview = document.createElement('div');
      preview.className = 'dialogue-choice-btn__preview';
      preview.textContent = choice.previewText;

      appendNodes(main, lbl, preview);

      const tags = document.createElement('div');
      tags.className = 'dialogue-choice-btn__tags';

      if (choice.pathShift) {
        const pTag = document.createElement('span');
        pTag.className = `ec-tag ec-tag--${choice.pathShift.path}`;
        const pName =
          choice.pathShift.path.charAt(0).toUpperCase() + choice.pathShift.path.slice(1);
        pTag.textContent = `${pName} +${choice.pathShift.amount}`;
        appendNodes(tags, pTag);
      }

      if (choice.grantRelicId) {
        const relic = getRelicById(choice.grantRelicId);
        const rTag = document.createElement('span');
        rTag.className = 'ec-tag ec-tag--mythic';
        rTag.textContent = relic ? `Relic: ${relic.name}` : 'Relic Reward';
        appendNodes(tags, rTag);
      }

      if (choice.grantShards && choice.grantShards > 0) {
        const sTag = document.createElement('span');
        sTag.className = 'ec-tag';
        sTag.textContent = `+${choice.grantShards} Shards`;
        appendNodes(tags, sTag);
      }

      appendNodes(btn, main, tags);

      btn.addEventListener('mouseenter', () => audioEngine.playSfx('ui_hover', 0.45));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        audioEngine.playSfx('ui_click', 0.75);
        this.selectChoice(choice);
      });

      appendNodes(this.choicesEl, btn);
    });

    this.choicesEl.classList.remove('is-hidden');
  }

  private selectChoice(choice: DialogueChoiceData): void {
    if (!this.activeScene) return;
    this.lastChoice = choice;
    this.activeCallbacks?.onChoiceSelected?.(choice, this.activeScene);

    if (choice.nextLineId) {
      const targetIdx = this.activeScene.lines.findIndex((l) => l.id === choice.nextLineId);
      if (targetIdx !== -1) {
        this.showLineAt(targetIdx);
        return;
      }
    }

    this.advancePastCurrentLine();
  }

  private handleAdvanceInteraction(): void {
    if (!this.activeScene || !this.currentLine) return;
    if (!this.typingDone) {
      this.completeCurrentTyping();
      return;
    }

    // Wait for explicit choice button click if choices are presented
    if (this.currentLine.choices && this.currentLine.choices.length > 0) {
      return;
    }

    audioEngine.playSfx('ui_click', 0.45);
    this.advancePastCurrentLine();
  }

  private advancePastCurrentLine(): void {
    if (!this.activeScene || !this.currentLine) return;

    if (this.currentLine.endScene) {
      this.finishScene();
      return;
    }

    if (this.currentLine.nextLineId) {
      const targetIdx = this.activeScene.lines.findIndex(
        (l) => l.id === this.currentLine?.nextLineId,
      );
      if (targetIdx !== -1) {
        this.showLineAt(targetIdx);
        return;
      }
    }

    const nextIdx = this.findNextEligibleIndex(this.lineIndex + 1);
    if (nextIdx === -1) {
      this.finishScene();
    } else {
      this.showLineAt(nextIdx);
    }
  }

  private skipScene(): void {
    if (!this.activeScene) return;
    // If there is an unmade choice line ahead, jump straight to that choice line so choices are never accidentally skipped
    for (let i = this.lineIndex; i < this.activeScene.lines.length; i++) {
      const candidate = this.activeScene.lines[i];
      if (candidate.choices && candidate.choices.length > 0) {
        this.showLineAt(i);
        this.completeCurrentTyping();
        return;
      }
    }
    this.finishScene();
  }

  private finishScene(): void {
    const finishedScene = this.activeScene;
    const cb = this.activeCallbacks;
    const choice = this.lastChoice;
    this.close();
    if (finishedScene && cb) {
      cb.onSceneComplete(finishedScene, choice);
    }
  }

  public dispose(): void {
    this.close();
    this.root.remove();
  }
}
