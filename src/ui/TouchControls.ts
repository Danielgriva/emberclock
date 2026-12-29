import { audioEngine } from '../audio';
import type { TouchControlsMode } from '../types/game';
import type { HudStateSnapshot } from './HUD';

export type TouchActionId =
  | 'attack'
  | 'dash'
  | 'parry'
  | 'stasis'
  | 'rewind'
  | 'interact'
  | 'overdrive';

export interface TouchControlsCallbacks {
  onMove: (x: number, y: number) => void;
  onAction: (action: TouchActionId, pressed: boolean) => void;
  onReleaseAll?: () => void;
}

const JOYSTICK_MAX_RADIUS = 46;
const JOYSTICK_DEADZONE = 0.12;
const RING_RADIUS = 25;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function appendNodes(parent: Node, ...nodes: Node[]): void {
  for (const node of nodes) {
    parent.appendChild(node);
  }
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const touchPoints =
    typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
  const narrow = window.innerWidth <= 900;
  return coarse || touchPoints || narrow;
}

interface TouchButtonSlot {
  action: TouchActionId;
  btn: HTMLButtonElement;
  ring?: SVGCircleElement;
  cdText?: HTMLElement;
  chargesWrap?: HTMLElement;
}

export class TouchControls {
  private readonly root: HTMLElement;
  private readonly moveZoneEl: HTMLElement;
  private readonly idleGuideEl: HTMLElement;
  private readonly dynamicRingEl: HTMLElement;
  private readonly knobEl: HTMLElement;
  private readonly actionClusterEl: HTMLElement;
  private readonly interactBtn: HTMLButtonElement;
  private readonly interactTextEl: HTMLElement;
  private readonly slots: Record<Exclude<TouchActionId, 'interact'>, TouchButtonSlot>;

  private readonly callbacks: TouchControlsCallbacks;
  private mountContainer: HTMLElement | null = null;
  private mode: TouchControlsMode = 'auto';
  private hapticsEnabled = true;
  private gameplayVisible = false;
  private touchEnabled = false;

  // Multi-touch pointer state
  private activeMovePointerId: number | null = null;
  private moveOriginX = 0;
  private moveOriginY = 0;
  private readonly actionPointerMap = new Map<TouchActionId, number>();

  // Diff caches for 60fps HUD updates
  private lastDashKey = '';
  private lastParryKey = '';
  private lastStasisKey = '';
  private lastRewindKey = '';
  private lastOverdriveKey = '';
  private lastInteractPrompt: string | null = null;

  private readonly handleViewportChange = (): void => {
    this.evaluateTouchActive();
  };

  private readonly handleWindowBlur = (): void => {
    this.releaseAll();
  };

  constructor(callbacks: TouchControlsCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.id = 'touch-controls';
    this.root.className = 'touch-controls is-hidden';
    this.root.setAttribute('aria-label', 'Touch Controls');

    // === LEFT HALF FLOATING ANALOG JOYSTICK ZONE ===
    this.moveZoneEl = document.createElement('div');
    this.moveZoneEl.id = 'touch-move-zone';
    this.moveZoneEl.className = 'touch-move-zone';

    this.idleGuideEl = document.createElement('div');
    this.idleGuideEl.id = 'touch-joystick-guide';
    this.idleGuideEl.className = 'touch-joystick-guide';
    const guideKnob = document.createElement('div');
    guideKnob.className = 'touch-joystick-guide__knob';
    const guideLabel = document.createElement('span');
    guideLabel.className = 'touch-joystick-guide__label';
    guideLabel.textContent = 'MOVE';
    appendNodes(this.idleGuideEl, guideKnob, guideLabel);

    this.dynamicRingEl = document.createElement('div');
    this.dynamicRingEl.id = 'touch-joystick-ring';
    this.dynamicRingEl.className = 'touch-joystick-ring is-hidden';

    this.knobEl = document.createElement('div');
    this.knobEl.id = 'touch-joystick-knob';
    this.knobEl.className = 'touch-joystick-knob';
    appendNodes(this.dynamicRingEl, this.knobEl);

    appendNodes(this.moveZoneEl, this.idleGuideEl, this.dynamicRingEl);
    this.bindJoystickEvents();

    // === RIGHT THUMB ERGONOMIC RADIAL ACTION CLUSTER ===
    this.actionClusterEl = document.createElement('div');
    this.actionClusterEl.id = 'touch-action-cluster';
    this.actionClusterEl.className = 'touch-action-cluster';

    // Contextual Interact Pill
    this.interactBtn = document.createElement('button');
    this.interactBtn.type = 'button';
    this.interactBtn.id = 'touch-btn-interact';
    this.interactBtn.className = 'touch-interact-pill is-hidden';
    const interactIcon = document.createElement('span');
    interactIcon.className = 'touch-interact-pill__icon';
    interactIcon.textContent = '◈';
    this.interactTextEl = document.createElement('span');
    this.interactTextEl.textContent = 'Tap to Interact';
    appendNodes(this.interactBtn, interactIcon, this.interactTextEl);
    this.bindActionButton('interact', this.interactBtn, 10);

    // Radial Cluster Pad
    const pad = document.createElement('div');
    pad.className = 'touch-action-pad';

    const attackSlot = this.createActionButton(
      'attack',
      'touch-btn-attack',
      'touch-btn touch-btn--attack',
      '⚔',
      'SLASH',
      false,
      false,
      8,
    );
    const dashSlot = this.createActionButton(
      'dash',
      'touch-btn-dash',
      'touch-btn touch-btn--dash',
      '»',
      'DASH',
      true,
      true,
      8,
    );
    const parrySlot = this.createActionButton(
      'parry',
      'touch-btn-parry',
      'touch-btn touch-btn--parry',
      '◈',
      'PARRY',
      true,
      false,
      14,
    );
    const stasisSlot = this.createActionButton(
      'stasis',
      'touch-btn-stasis',
      'touch-btn touch-btn--stasis',
      '⏳',
      'STASIS',
      true,
      false,
      14,
    );
    const rewindSlot = this.createActionButton(
      'rewind',
      'touch-btn-rewind',
      'touch-btn touch-btn--rewind',
      '↺',
      'REWIND',
      true,
      false,
      14,
    );
    const overdriveSlot = this.createActionButton(
      'overdrive',
      'touch-btn-overdrive',
      'touch-btn touch-btn--overdrive is-dimmed',
      '✦',
      'DRIVE',
      false,
      false,
      16,
    );

    this.slots = {
      attack: attackSlot,
      dash: dashSlot,
      parry: parrySlot,
      stasis: stasisSlot,
      rewind: rewindSlot,
      overdrive: overdriveSlot,
    };

    appendNodes(
      pad,
      attackSlot.btn,
      dashSlot.btn,
      parrySlot.btn,
      stasisSlot.btn,
      rewindSlot.btn,
      overdriveSlot.btn,
    );

    appendNodes(this.actionClusterEl, this.interactBtn, pad);
    appendNodes(this.root, this.moveZoneEl, this.actionClusterEl);
  }

  private createActionButton(
    action: Exclude<TouchActionId, 'interact'>,
    id: string,
    className: string,
    icon: string,
    label: string,
    withRing: boolean,
    withCharges: boolean,
    hapticMs: number,
  ): TouchButtonSlot {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = className;
    btn.setAttribute('aria-label', label);

    let ring: SVGCircleElement | undefined;
    let cdText: HTMLElement | undefined;
    let chargesWrap: HTMLElement | undefined;

    if (withRing) {
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', 'touch-btn__svg');
      svg.setAttribute('viewBox', '0 0 56 56');

      const bg = document.createElementNS(svgNS, 'circle');
      bg.setAttribute('class', 'touch-btn__ring-bg');
      bg.setAttribute('cx', '28');
      bg.setAttribute('cy', '28');
      bg.setAttribute('r', String(RING_RADIUS));

      const fg = document.createElementNS(svgNS, 'circle');
      fg.setAttribute('class', 'touch-btn__ring-fg');
      fg.setAttribute('cx', '28');
      fg.setAttribute('cy', '28');
      fg.setAttribute('r', String(RING_RADIUS));
      fg.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
      fg.setAttribute('stroke-dashoffset', '0');

      appendNodes(svg, bg, fg);
      appendNodes(btn, svg);
      ring = fg;

      cdText = document.createElement('span');
      cdText.className = 'touch-btn__cd is-hidden';
      appendNodes(btn, cdText);
    }

    const iconEl = document.createElement('span');
    iconEl.className = 'touch-btn__icon';
    iconEl.textContent = icon;

    const labelEl = document.createElement('span');
    labelEl.className = 'touch-btn__label';
    labelEl.textContent = label;

    appendNodes(btn, iconEl, labelEl);

    if (withCharges) {
      chargesWrap = document.createElement('span');
      chargesWrap.id = 'touch-dash-charges';
      chargesWrap.className = 'touch-btn__charges';
      appendNodes(btn, chargesWrap);
    }

    this.bindActionButton(action, btn, hapticMs);
    return { action, btn, ring, cdText, chargesWrap };
  }

  private bindActionButton(
    action: TouchActionId,
    btn: HTMLButtonElement,
    hapticMs: number,
  ): void {
    const releasePointer = (e: PointerEvent): void => {
      const tracked = this.actionPointerMap.get(action);
      if (tracked !== e.pointerId) return;
      this.actionPointerMap.delete(action);
      btn.classList.remove('is-pressed');
      if (btn.hasPointerCapture(e.pointerId)) {
        try {
          btn.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer already released
        }
      }
      this.callbacks.onAction(action, false);
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void audioEngine.unlock();

      if (this.actionPointerMap.has(action)) return;
      this.actionPointerMap.set(action, e.pointerId);
      btn.classList.add('is-pressed');

      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events without active browser pointer id
      }

      this.vibrate(hapticMs);
      this.callbacks.onAction(action, true);
    });

    btn.addEventListener('pointerup', releasePointer);
    btn.addEventListener('pointercancel', releasePointer);
    btn.addEventListener('lostpointercapture', releasePointer);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindJoystickEvents(): void {
    const finishStick = (e: PointerEvent): void => {
      if (this.activeMovePointerId !== e.pointerId) return;
      this.resetJoystick();
      if (this.moveZoneEl.hasPointerCapture(e.pointerId)) {
        try {
          this.moveZoneEl.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
    };

    this.moveZoneEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      void audioEngine.unlock();

      if (this.activeMovePointerId !== null) return;
      this.activeMovePointerId = e.pointerId;

      const rect = this.moveZoneEl.getBoundingClientRect();
      const pad = 64;
      const localX = Math.max(pad, Math.min(rect.width - pad, e.clientX - rect.left));
      const localY = Math.max(pad, Math.min(rect.height - pad, e.clientY - rect.top));

      this.moveOriginX = rect.left + localX;
      this.moveOriginY = rect.top + localY;

      this.dynamicRingEl.style.left = `${localX.toFixed(1)}px`;
      this.dynamicRingEl.style.top = `${localY.toFixed(1)}px`;
      this.knobEl.style.transform = 'translate(-50%, -50%)';
      this.dynamicRingEl.classList.remove('is-hidden');
      this.idleGuideEl.classList.add('is-active');

      try {
        this.moveZoneEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore on synthetic pointers
      }

      this.updateStickFromPoint(e.clientX, e.clientY);
    });

    this.moveZoneEl.addEventListener('pointermove', (e) => {
      if (this.activeMovePointerId !== e.pointerId) return;
      e.preventDefault();
      this.updateStickFromPoint(e.clientX, e.clientY);
    });

    this.moveZoneEl.addEventListener('pointerup', finishStick);
    this.moveZoneEl.addEventListener('pointercancel', finishStick);
    this.moveZoneEl.addEventListener('lostpointercapture', finishStick);
    this.moveZoneEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private updateStickFromPoint(clientX: number, clientY: number): void {
    const dx = clientX - this.moveOriginX;
    const dy = clientY - this.moveOriginY;
    const dist = Math.hypot(dx, dy);

    const clampedDist = Math.min(JOYSTICK_MAX_RADIUS, dist);
    const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
    const offsetX = Math.cos(angle) * clampedDist;
    const offsetY = Math.sin(angle) * clampedDist;

    this.knobEl.style.transform = `translate(calc(-50% + ${offsetX.toFixed(1)}px), calc(-50% + ${offsetY.toFixed(1)}px))`;

    const rawMag = clampedDist / JOYSTICK_MAX_RADIUS;
    if (rawMag < JOYSTICK_DEADZONE) {
      this.callbacks.onMove(0, 0);
      return;
    }

    const rescaled = (rawMag - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE);
    const nx = Math.cos(angle) * rescaled;
    const ny = Math.sin(angle) * rescaled;
    this.callbacks.onMove(nx, ny);
  }

  private resetJoystick(): void {
    this.activeMovePointerId = null;
    this.dynamicRingEl.classList.add('is-hidden');
    this.idleGuideEl.classList.remove('is-active');
    this.knobEl.style.transform = 'translate(-50%, -50%)';
    this.callbacks.onMove(0, 0);
  }

  private vibrate(ms: number): void {
    if (!this.hapticsEnabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      // Ignore browser vibrate restrictions
    }
  }

  private evaluateTouchActive(): void {
    const enabled =
      this.mode === 'on'
        ? true
        : this.mode === 'off'
          ? false
          : detectTouchDevice();

    this.touchEnabled = enabled;
    if (this.mountContainer) {
      this.mountContainer.classList.toggle('is-touch-active', enabled);
    }
    this.syncVisibility();
  }

  private syncVisibility(): void {
    const shouldShow = this.touchEnabled && this.gameplayVisible;
    const wasShown = !this.root.classList.contains('is-hidden');
    this.root.classList.toggle('is-hidden', !shouldShow);
    if (wasShown && !shouldShow) {
      this.releaseAll();
    }
  }

  public mount(container: HTMLElement): void {
    this.mountContainer = container;
    container.appendChild(this.root);
    window.addEventListener('resize', this.handleViewportChange, { passive: true });
    window.addEventListener('orientationchange', this.handleViewportChange, { passive: true });
    window.addEventListener('blur', this.handleWindowBlur);
    this.evaluateTouchActive();
  }

  public setMode(mode: TouchControlsMode): void {
    this.mode = mode;
    this.evaluateTouchActive();
  }

  public getMode(): TouchControlsMode {
    return this.mode;
  }

  public setHaptics(enabled: boolean): void {
    this.hapticsEnabled = enabled;
  }

  public setVisible(visible: boolean): void {
    this.gameplayVisible = visible;
    this.syncVisibility();
  }

  public isTouchVisible(): boolean {
    return this.touchEnabled && this.gameplayVisible;
  }

  public isTouchEnabled(): boolean {
    return this.touchEnabled;
  }

  public releaseAll(): void {
    if (this.activeMovePointerId !== null) {
      this.resetJoystick();
    } else {
      this.callbacks.onMove(0, 0);
    }

    if (this.actionPointerMap.size > 0) {
      const activeActions = Array.from(this.actionPointerMap.keys());
      this.actionPointerMap.clear();
      for (const action of activeActions) {
        if (action === 'interact') {
          this.interactBtn.classList.remove('is-pressed');
        } else {
          this.slots[action].btn.classList.remove('is-pressed');
        }
        this.callbacks.onAction(action, false);
      }
    }

    this.callbacks.onReleaseAll?.();
  }

  public updateFromHud(state: HudStateSnapshot): void {
    if (!this.touchEnabled) return;
    const a = state.abilities;

    // Dash charges + cooldown ring
    const dashKey = `${a.dashCharges}/${a.maxDashCharges}:${a.dashCooldown.toFixed(1)}`;
    if (dashKey !== this.lastDashKey) {
      this.lastDashKey = dashKey;
      const onCd = a.dashCharges === 0 && a.dashCooldown > 0.04;
      this.applySlotRing(this.slots.dash, onCd ? a.dashCooldown : 0, Math.max(0.1, a.dashMaxCooldown), false);
      const wrap = this.slots.dash.chargesWrap;
      if (wrap) {
        wrap.replaceChildren();
        for (let i = 0; i < a.maxDashCharges; i++) {
          const pip = document.createElement('span');
          pip.className =
            i < a.dashCharges
              ? 'touch-btn__charge-pip'
              : 'touch-btn__charge-pip is-spent';
          appendNodes(wrap, pip);
        }
      }
    }

    // Parry
    const parryKey = `${a.parryActive}:${a.parryCooldown.toFixed(1)}`;
    if (parryKey !== this.lastParryKey) {
      this.lastParryKey = parryKey;
      this.applySlotRing(
        this.slots.parry,
        a.parryCooldown,
        Math.max(0.1, a.parryMaxCooldown),
        a.parryActive,
      );
    }

    // Stasis
    const stasisKey = `${a.stasisActive}:${a.stasisCooldown.toFixed(1)}`;
    if (stasisKey !== this.lastStasisKey) {
      this.lastStasisKey = stasisKey;
      this.applySlotRing(
        this.slots.stasis,
        a.stasisCooldown,
        Math.max(0.1, a.stasisMaxCooldown),
        a.stasisActive,
      );
    }

    // Rewind / Echo
    const rewindKey = `${a.echoActive}:${a.rewindCooldown.toFixed(1)}`;
    if (rewindKey !== this.lastRewindKey) {
      this.lastRewindKey = rewindKey;
      this.applySlotRing(
        this.slots.rewind,
        a.rewindCooldown,
        Math.max(0.1, a.rewindMaxCooldown),
        a.echoActive,
      );
    }

    // Overdrive ready highlight (when chrono >= 100 or active)
    const odReady = state.overdriveActive || state.chrono >= 100;
    const odKey = `${state.overdriveActive}:${odReady}`;
    if (odKey !== this.lastOverdriveKey) {
      this.lastOverdriveKey = odKey;
      this.slots.overdrive.btn.classList.toggle('is-dimmed', !odReady);
      this.slots.overdrive.btn.classList.toggle('is-ready-pulse', odReady && !state.overdriveActive);
      this.slots.overdrive.btn.classList.toggle('is-active', state.overdriveActive);
    }

    // Contextual Interact Pill (strip desktop [F] keycap prefix on mobile)
    if (state.interactPrompt !== this.lastInteractPrompt) {
      this.lastInteractPrompt = state.interactPrompt;
      if (state.interactPrompt) {
        const cleanPrompt = state.interactPrompt.replace(/^\s*\[[^\]]+\]\s*/i, '').trim();
        this.interactTextEl.textContent = `Tap: ${cleanPrompt || 'Interact'}`;
        this.interactBtn.classList.remove('is-hidden');
      } else {
        this.interactBtn.classList.add('is-hidden');
      }
    }
  }

  private applySlotRing(
    slot: TouchButtonSlot,
    remaining: number,
    maxCd: number,
    isActive: boolean,
  ): void {
    const onCooldown = remaining > 0.05;
    slot.btn.classList.toggle('is-cooldown', onCooldown);
    slot.btn.classList.toggle('is-active', isActive);

    if (slot.ring) {
      const progress = onCooldown ? Math.max(0, Math.min(1, 1 - remaining / maxCd)) : 1;
      const offset = RING_CIRCUMFERENCE * (1 - progress);
      slot.ring.setAttribute('stroke-dashoffset', offset.toFixed(1));
    }

    if (slot.cdText) {
      if (onCooldown) {
        slot.cdText.textContent =
          remaining >= 10 ? String(Math.ceil(remaining)) : remaining.toFixed(1);
        slot.cdText.classList.remove('is-hidden');
      } else {
        slot.cdText.classList.add('is-hidden');
      }
    }
  }

  public dispose(): void {
    this.releaseAll();
    window.removeEventListener('resize', this.handleViewportChange);
    window.removeEventListener('orientationchange', this.handleViewportChange);
    window.removeEventListener('blur', this.handleWindowBlur);
    if (this.mountContainer) {
      this.mountContainer.classList.remove('is-touch-active');
    }
    this.root.remove();
  }
}
