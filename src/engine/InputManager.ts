import type { Vec2 } from '../types';
import { angleOf, clamp, normalize } from './Physics';

export type BufferedAction =
  | 'attack'
  | 'dash'
  | 'parry'
  | 'stasis'
  | 'rewind'
  | 'interact';

export type InstantAction =
  | 'overdrive'
  | 'timeline'
  | 'forge'
  | 'codex'
  | 'pause'
  | 'choice1'
  | 'choice2'
  | 'choice3';

export type TouchAction =
  | 'attack'
  | 'dash'
  | 'parry'
  | 'stasis'
  | 'rewind'
  | 'interact'
  | 'overdrive';

export type InputAction = BufferedAction | InstantAction;

export interface CameraTransform {
  x: number;
  y: number;
  zoom: number;
  viewportWidth?: number;
  viewportHeight?: number;
  originCentered?: boolean;
}

export interface InputManagerOptions {
  bufferWindowMs?: number;
  gamepadDeadzone?: number;
  touchDeadzone?: number;
}

interface TouchCapableMouseEvent extends MouseEvent {
  sourceCapabilities?: {
    firesTouchEvents?: boolean;
  };
}

const DEFAULT_BUFFER_WINDOW_MS = 140;
const DEFAULT_GAMEPAD_DEADZONE = 0.18;
const DEFAULT_TOUCH_DEADZONE = 0.12;
const TOUCH_AIM_MOVE_THRESHOLD = 0.15;
const SYNTHETIC_MOUSE_GUARD_MS = 1000;

const PREVENT_DEFAULT_CODES = new Set<string>([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
]);

const KEY_TO_BUFFERED_ACTION: Readonly<Record<string, BufferedAction>> = {
  KeyJ: 'attack',
  Space: 'dash',
  ShiftLeft: 'dash',
  ShiftRight: 'dash',
  KeyK: 'parry',
  KeyQ: 'stasis',
  KeyE: 'rewind',
  KeyF: 'interact',
};

const KEY_TO_INSTANT_ACTION: Readonly<Record<string, InstantAction>> = {
  KeyR: 'overdrive',
  KeyT: 'timeline',
  Tab: 'forge',
  KeyC: 'codex',
  Escape: 'pause',
  KeyP: 'pause',
  Digit1: 'choice1',
  Digit2: 'choice2',
  Digit3: 'choice3',
};

function isBufferedAction(action: InputAction): action is BufferedAction {
  return (
    action === 'attack' ||
    action === 'dash' ||
    action === 'parry' ||
    action === 'stasis' ||
    action === 'rewind' ||
    action === 'interact'
  );
}

function nowTimestampMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function screenToWorld(screenPos: Vec2, camera: CameraTransform): Vec2 {
  const safeZoom = camera.zoom > 0.001 ? camera.zoom : 1;
  if (camera.originCentered && camera.viewportWidth && camera.viewportHeight) {
    return {
      x: (screenPos.x - camera.viewportWidth * 0.5) / safeZoom + camera.x,
      y: (screenPos.y - camera.viewportHeight * 0.5) / safeZoom + camera.y,
    };
  }
  return {
    x: screenPos.x / safeZoom + camera.x,
    y: screenPos.y / safeZoom + camera.y,
  };
}

export function worldToScreen(worldPos: Vec2, camera: CameraTransform): Vec2 {
  const safeZoom = camera.zoom > 0.001 ? camera.zoom : 1;
  if (camera.originCentered && camera.viewportWidth && camera.viewportHeight) {
    return {
      x: (worldPos.x - camera.x) * safeZoom + camera.viewportWidth * 0.5,
      y: (worldPos.y - camera.y) * safeZoom + camera.viewportHeight * 0.5,
    };
  }
  return {
    x: (worldPos.x - camera.x) * safeZoom,
    y: (worldPos.y - camera.y) * safeZoom,
  };
}

/**
 * Handles Keyboard, Mouse (screen -> world aiming), Virtual Touch Controls,
 * HTML5 Gamepad API polling, and 140ms combat input buffering with zero stuck keys on window blur.
 */
export class InputManager {
  private readonly bufferWindowMs: number;
  private readonly gamepadDeadzone: number;
  private readonly touchDeadzone: number;

  private canvas: HTMLCanvasElement | null = null;
  private attached = false;

  private readonly keysDown = new Set<string>();
  private readonly mouseButtonsDown = new Set<number>();
  private readonly actionBuffer = new Map<BufferedAction, number>();
  private readonly justPressed = new Set<InputAction>();

  private mouseScreenPos: Vec2 = { x: 0, y: 0 };
  private mouseMoved = false;
  private lastAimSource: 'mouse' | 'gamepad' | 'move' | 'touch' = 'mouse';
  private lastAimAngle = 0;

  private attackHoldStartMs: number | null = null;
  private lastReleasedAttackHoldMs = 0;
  private rewindHoldStartMs: number | null = null;
  private modalBlocking = false;
  private ignoreCanvasMouse = false;
  private currentNowMs = nowTimestampMs();

  // Virtual touch tracking (multi-touch safe)
  private touchMove: Vec2 = { x: 0, y: 0 };
  private touchAim: Vec2 = { x: 0, y: 0 };
  private touchAimActive = false;
  private touchActive = false;
  private lastTouchFacingAngle = 0;
  private lastTouchEventMs = -Infinity;
  private readonly activeTouchActions = new Set<InputAction>();

  // Gamepad tracking
  private gamepadMove: Vec2 = { x: 0, y: 0 };
  private gamepadAim: Vec2 = { x: 0, y: 0 };
  private gamepadAimActive = false;
  private gamepadConnected = false;
  private readonly prevGamepadButtons = new Map<number, boolean>();
  private readonly activeGamepadActions = new Set<InputAction>();

  // Bound event listeners for clean detach()
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onTouchStartBound: () => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onBlurBound: () => void;
  private readonly onVisibilityChangeBound: () => void;

  constructor(options: InputManagerOptions = {}) {
    this.bufferWindowMs = options.bufferWindowMs ?? DEFAULT_BUFFER_WINDOW_MS;
    this.gamepadDeadzone = options.gamepadDeadzone ?? DEFAULT_GAMEPAD_DEADZONE;
    this.touchDeadzone = options.touchDeadzone ?? DEFAULT_TOUCH_DEADZONE;

    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onMouseMoveBound = (e) => this.handleMouseMove(e);
    this.onMouseDownBound = (e) => this.handleMouseDown(e);
    this.onMouseUpBound = (e) => this.handleMouseUp(e);
    this.onTouchStartBound = () => {
      this.lastTouchEventMs = nowTimestampMs();
      this.touchActive = true;
    };
    this.onContextMenuBound = (e) => {
      e.preventDefault();
    };
    this.onBlurBound = () => this.clearAllInputs();
    this.onVisibilityChangeBound = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        this.clearAllInputs();
      }
    };
  }

  public attach(canvas?: HTMLCanvasElement | null): void {
    if (this.attached) {
      this.detach();
    }
    this.canvas = canvas ?? null;
    if (typeof window === 'undefined') {
      this.attached = true;
      return;
    }

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('blur', this.onBlurBound);
    window.addEventListener('touchstart', this.onTouchStartBound, { passive: true });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    }

    const pointerTarget: EventTarget = this.canvas ?? window;
    pointerTarget.addEventListener('mousemove', this.onMouseMoveBound as EventListener);
    pointerTarget.addEventListener('mousedown', this.onMouseDownBound as EventListener);
    if (this.canvas) {
      this.canvas.addEventListener('contextmenu', this.onContextMenuBound);
    }

    this.attached = true;
  }

  public detach(): void {
    if (!this.attached) return;

    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDownBound);
      window.removeEventListener('keyup', this.onKeyUpBound);
      window.removeEventListener('mouseup', this.onMouseUpBound);
      window.removeEventListener('blur', this.onBlurBound);
      window.removeEventListener('touchstart', this.onTouchStartBound);
    }

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    }

    const pointerTarget: EventTarget | null =
      this.canvas ?? (typeof window !== 'undefined' ? window : null);
    if (pointerTarget) {
      pointerTarget.removeEventListener('mousemove', this.onMouseMoveBound as EventListener);
      pointerTarget.removeEventListener('mousedown', this.onMouseDownBound as EventListener);
    }
    if (this.canvas) {
      this.canvas.removeEventListener('contextmenu', this.onContextMenuBound);
    }

    this.canvas = null;
    this.attached = false;
    this.clearAllInputs();
  }

  public isAttached(): boolean {
    return this.attached;
  }

  public isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  /**
   * True whenever virtual touch controls are the active input method.
   * Flips false when explicit desktop keyboard or mouse input is received.
   */
  public isTouchActive(): boolean {
    return this.touchActive;
  }

  public setTouchActive(active: boolean): void {
    this.touchActive = active;
    if (active) {
      this.lastTouchEventMs = nowTimestampMs();
    }
  }

  /**
   * When true, prevents `preventDefault()` on Tab/Space/Arrow keys and suppresses
   * combat action buffering so accessible modal/menu keyboard navigation works cleanly.
   */
  public setModalBlocking(blocked: boolean): void {
    this.modalBlocking = blocked;
    if (blocked) {
      this.actionBuffer.clear();
    }
  }

  public isModalBlocking(): boolean {
    return this.modalBlocking;
  }

  /**
   * When true, suppresses synthetic or stray mouse events targeting the game canvas
   * (useful on iOS Safari when virtual touch rig is active).
   */
  public setIgnoreCanvasMouse(ignore: boolean): void {
    this.ignoreCanvasMouse = ignore;
  }

  /**
   * Sets the analog (-1..1) virtual joystick movement vector.
   * Normalizes if magnitude > 1 and filters small values inside `touchDeadzone`.
   */
  public setTouchMoveVector(x: number, y: number): void {
    const sx = Number.isFinite(x) ? x : 0;
    const sy = Number.isFinite(y) ? y : 0;
    this.touchActive = true;
    this.lastTouchEventMs = nowTimestampMs();

    const mag = Math.hypot(sx, sy);
    if (mag <= this.touchDeadzone) {
      this.touchMove = { x: 0, y: 0 };
      return;
    }

    if (mag > 1) {
      this.touchMove = { x: sx / mag, y: sy / mag };
    } else {
      this.touchMove = { x: sx, y: sy };
    }

    const effectiveMag = Math.hypot(this.touchMove.x, this.touchMove.y);
    if (effectiveMag > TOUCH_AIM_MOVE_THRESHOLD) {
      this.lastTouchFacingAngle = angleOf(this.touchMove);
      if (!this.touchAimActive) {
        this.lastAimAngle = this.lastTouchFacingAngle;
        this.lastAimSource = 'touch';
      }
    }
  }

  /**
   * Sets an explicit directional touch aim vector (e.g. twin-stick or swipe aim).
   */
  public setTouchAimVector(x: number, y: number): void {
    const sx = Number.isFinite(x) ? x : 0;
    const sy = Number.isFinite(y) ? y : 0;
    this.touchActive = true;
    this.lastTouchEventMs = nowTimestampMs();

    const mag = Math.hypot(sx, sy);
    if (mag <= this.touchDeadzone) {
      this.touchAim = { x: 0, y: 0 };
      this.touchAimActive = false;
      return;
    }

    this.touchAim = { x: sx / mag, y: sy / mag };
    this.touchAimActive = true;
    this.lastTouchFacingAngle = angleOf(this.touchAim);
    this.lastAimAngle = this.lastTouchFacingAngle;
    this.lastAimSource = 'touch';
  }

  /**
   * Clears any active directional touch aim vector while preserving the last facing angle.
   */
  public clearTouchAim(): void {
    this.touchAim = { x: 0, y: 0 };
    this.touchAimActive = false;
  }

  /**
   * Triggers or releases a virtual touch combat/interact action.
   * On press (`pressed: true`), feeds the 140ms input buffer, sets `justPressed`, and marks held state.
   */
  public triggerTouchAction(
    action: TouchAction,
    pressed: boolean,
    nowMs: number = nowTimestampMs(),
  ): void {
    this.currentNowMs = nowMs;
    this.touchActive = true;
    this.lastTouchEventMs = nowTimestampMs();

    if (pressed) {
      const wasHeld = this.activeTouchActions.has(action);
      this.activeTouchActions.add(action);
      if (!wasHeld) {
        if (isBufferedAction(action)) {
          this.recordBufferedAction(action, nowMs);
        } else {
          this.justPressed.add(action);
        }
        if (action === 'attack' && this.attackHoldStartMs === null) {
          this.attackHoldStartMs = nowMs;
        }
        if (action === 'rewind' && this.rewindHoldStartMs === null) {
          this.rewindHoldStartMs = nowMs;
        }
      }
    } else {
      this.activeTouchActions.delete(action);
      if (action === 'attack' && !this.isActionHeld('attack')) {
        this.recordAttackRelease(nowMs);
      }
      if (action === 'rewind' && !this.isActionHeld('rewind')) {
        this.rewindHoldStartMs = null;
      }
    }
  }

  /**
   * Zeroes virtual touch move/aim vectors and releases all touch-held actions so inputs never stick.
   */
  public clearTouchInputs(): void {
    this.touchMove = { x: 0, y: 0 };
    this.touchAim = { x: 0, y: 0 };
    this.touchAimActive = false;
    this.activeTouchActions.clear();
    if (!this.isActionHeld('attack')) {
      this.attackHoldStartMs = null;
    }
    if (!this.isActionHeld('rewind')) {
      this.rewindHoldStartMs = null;
    }
  }

  /**
   * Call once at the start of each simulation frame before reading movement/actions.
   * Polls HTML5 Gamepad API and prunes expired input buffers.
   */
  public update(nowMs: number = nowTimestampMs()): void {
    this.currentNowMs = nowMs;
    this.pollGamepad(nowMs);
    this.pruneExpiredBuffers(nowMs);
  }

  /**
   * Call at the end of each simulation frame to clear single-frame edge triggers.
   */
  public endFrame(): void {
    this.justPressed.clear();
    this.lastReleasedAttackHoldMs = 0;
  }

  /**
   * Clears all held keys, mouse buttons, touch inputs, gamepad state, and action buffers.
   * Automatically invoked on window blur / tab hidden to guarantee zero stuck keys.
   */
  public clearAllInputs(): void {
    this.keysDown.clear();
    this.mouseButtonsDown.clear();
    this.actionBuffer.clear();
    this.justPressed.clear();
    this.clearTouchInputs();
    this.attackHoldStartMs = null;
    this.lastReleasedAttackHoldMs = 0;
    this.rewindHoldStartMs = null;
    this.gamepadMove = { x: 0, y: 0 };
    this.gamepadAim = { x: 0, y: 0 };
    this.gamepadAimActive = false;
    this.prevGamepadButtons.clear();
    this.activeGamepadActions.clear();
  }

  /**
   * Normalized 2D movement vector combining WASD, Arrow Keys, Virtual Touch Joystick,
   * and Gamepad Left Stick / D-pad.
   */
  public getMoveVector(): Vec2 {
    let kx = 0;
    let ky = 0;

    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) kx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) kx += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) ky -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) ky += 1;

    if (kx !== 0 || ky !== 0) {
      const norm = normalize({ x: kx, y: ky }, { x: 0, y: 0 });
      if (!this.mouseMoved && !this.gamepadAimActive) {
        this.lastAimAngle = angleOf(norm);
        this.lastAimSource = 'move';
      }
      return norm;
    }

    const touchMag = Math.hypot(this.touchMove.x, this.touchMove.y);
    if (touchMag > 0) {
      const vec =
        touchMag > 1
          ? { x: this.touchMove.x / touchMag, y: this.touchMove.y / touchMag }
          : { x: this.touchMove.x, y: this.touchMove.y };
      if (touchMag > TOUCH_AIM_MOVE_THRESHOLD) {
        this.lastTouchFacingAngle = angleOf(vec);
        if (!this.touchAimActive) {
          this.lastAimAngle = this.lastTouchFacingAngle;
          this.lastAimSource = 'touch';
        }
      }
      return vec;
    }

    const gpMag = Math.hypot(this.gamepadMove.x, this.gamepadMove.y);
    if (gpMag > 0) {
      const clampedMag = clamp(gpMag, 0, 1);
      const scale = clampedMag / gpMag;
      const vec = {
        x: this.gamepadMove.x * scale,
        y: this.gamepadMove.y * scale,
      };
      if (!this.gamepadAimActive && !this.mouseMoved) {
        this.lastAimAngle = angleOf(vec);
        this.lastAimSource = 'move';
      }
      return vec;
    }

    return { x: 0, y: 0 };
  }

  public getMouseScreenPos(): Vec2 {
    return { x: this.mouseScreenPos.x, y: this.mouseScreenPos.y };
  }

  public getMouseWorldPos(camera: CameraTransform): Vec2 {
    return screenToWorld(this.mouseScreenPos, camera);
  }

  /**
   * Computes aim angle in radians from `playerWorldPos` using touch aim/facing (when touch is active),
   * gamepad right stick, or desktop mouse cursor.
   */
  public getAimAngle(playerWorldPos: Vec2, camera: CameraTransform): number {
    if (this.touchActive) {
      if (this.touchAimActive) {
        this.lastTouchFacingAngle = angleOf(this.touchAim);
        this.lastAimAngle = this.lastTouchFacingAngle;
        return this.lastTouchFacingAngle;
      }
      const touchMoveMag = Math.hypot(this.touchMove.x, this.touchMove.y);
      if (touchMoveMag > TOUCH_AIM_MOVE_THRESHOLD) {
        this.lastTouchFacingAngle = angleOf(this.touchMove);
        this.lastAimAngle = this.lastTouchFacingAngle;
        return this.lastTouchFacingAngle;
      }
      return this.lastTouchFacingAngle;
    }

    if (this.lastAimSource === 'gamepad' && this.gamepadAimActive) {
      this.lastAimAngle = angleOf(this.gamepadAim);
      return this.lastAimAngle;
    }

    if (this.mouseMoved) {
      const worldMouse = this.getMouseWorldPos(camera);
      const dx = worldMouse.x - playerWorldPos.x;
      const dy = worldMouse.y - playerWorldPos.y;
      if (dx * dx + dy * dy > 1) {
        this.lastAimAngle = Math.atan2(dy, dx);
      }
      return this.lastAimAngle;
    }

    const move = this.getMoveVector();
    if (move.x * move.x + move.y * move.y > 0.01) {
      this.lastAimAngle = angleOf(move);
    }
    return this.lastAimAngle;
  }

  public getAimDirection(playerWorldPos: Vec2, camera: CameraTransform): Vec2 {
    const angle = this.getAimAngle(playerWorldPos, camera);
    return { x: Math.cos(angle), y: Math.sin(angle) };
  }

  /**
   * Returns true and consumes the buffered action if it was pressed within the 140ms buffer window.
   */
  public consumeBuffered(
    action: BufferedAction,
    nowMs: number = this.currentNowMs,
  ): boolean {
    const stamped = this.actionBuffer.get(action);
    if (stamped === undefined) return false;
    if (nowMs - stamped <= this.bufferWindowMs) {
      this.actionBuffer.delete(action);
      return true;
    }
    this.actionBuffer.delete(action);
    return false;
  }

  /**
   * Peeks whether an action is currently buffered within the buffer window without consuming it.
   */
  public hasBuffered(
    action: BufferedAction,
    nowMs: number = this.currentNowMs,
  ): boolean {
    const stamped = this.actionBuffer.get(action);
    if (stamped === undefined) return false;
    return nowMs - stamped <= this.bufferWindowMs;
  }

  public clearBuffer(action?: BufferedAction): void {
    if (action) {
      this.actionBuffer.delete(action);
    } else {
      this.actionBuffer.clear();
    }
  }

  /**
   * True on the single frame the action transitioned from up -> down.
   */
  public wasJustPressed(action: InputAction): boolean {
    return this.justPressed.has(action);
  }

  /**
   * True while the action's keyboard key, mouse button, virtual touch button, or gamepad button is held down.
   */
  public isActionHeld(action: InputAction): boolean {
    if (this.activeTouchActions.has(action)) return true;
    if (this.activeGamepadActions.has(action)) return true;

    switch (action) {
      case 'attack':
        return this.keysDown.has('KeyJ') || this.mouseButtonsDown.has(0);
      case 'dash':
        return (
          this.keysDown.has('Space') ||
          this.keysDown.has('ShiftLeft') ||
          this.keysDown.has('ShiftRight')
        );
      case 'parry':
        return this.keysDown.has('KeyK') || this.mouseButtonsDown.has(2);
      case 'stasis':
        return this.keysDown.has('KeyQ');
      case 'rewind':
        return this.keysDown.has('KeyE');
      case 'interact':
        return this.keysDown.has('KeyF');
      case 'overdrive':
        return this.keysDown.has('KeyR');
      case 'timeline':
        return this.keysDown.has('KeyT');
      case 'forge':
        return this.keysDown.has('Tab');
      case 'codex':
        return this.keysDown.has('KeyC');
      case 'pause':
        return this.keysDown.has('Escape') || this.keysDown.has('KeyP');
      case 'choice1':
        return this.keysDown.has('Digit1');
      case 'choice2':
        return this.keysDown.has('Digit2');
      case 'choice3':
        return this.keysDown.has('Digit3');
    }
  }

  public isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  /**
   * Returns how long the attack input has been continuously held (ms), for heavy charge attacks.
   */
  public getAttackHoldDurationMs(nowMs: number = this.currentNowMs): number {
    if (this.attackHoldStartMs === null || !this.isActionHeld('attack')) {
      return 0;
    }
    return Math.max(0, nowMs - this.attackHoldStartMs);
  }

  /**
   * Consumes and returns the hold duration (ms) recorded when the attack button was released this frame.
   */
  public consumeAttackReleaseHoldMs(): number {
    const held = this.lastReleasedAttackHoldMs;
    this.lastReleasedAttackHoldMs = 0;
    return held;
  }

  /**
   * Returns how long the rewind/echo input has been continuously held (ms), for placing an Echo Anchor.
   */
  public getRewindHoldDurationMs(nowMs: number = this.currentNowMs): number {
    if (this.rewindHoldStartMs === null || !this.isActionHeld('rewind')) {
      return 0;
    }
    return Math.max(0, nowMs - this.rewindHoldStartMs);
  }

  /**
   * Helper to retrieve the dialogue choice index (0, 1, or 2) pressed this frame, or -1 if none.
   */
  public getDialogueChoiceJustPressed(): 0 | 1 | 2 | -1 {
    if (this.justPressed.has('choice1')) return 0;
    if (this.justPressed.has('choice2')) return 1;
    if (this.justPressed.has('choice3')) return 2;
    return -1;
  }

  // =========================================================================
  // Synthetic helpers (ideal for Vitest / deterministic playback)
  // =========================================================================

  public simulateKeyDown(code: string, nowMs: number = nowTimestampMs()): void {
    this.currentNowMs = nowMs;
    this.touchActive = false;
    if (this.keysDown.has(code)) return;
    this.keysDown.add(code);
    this.triggerActionForKeyCode(code, nowMs);
  }

  public simulateKeyUp(code: string, nowMs: number = this.currentNowMs): void {
    this.keysDown.delete(code);
    if (!this.isActionHeld('attack')) {
      this.recordAttackRelease(nowMs);
    }
    if (!this.isActionHeld('rewind')) {
      this.rewindHoldStartMs = null;
    }
  }

  public simulatePointerMove(screenX: number, screenY: number): void {
    this.mouseScreenPos = { x: screenX, y: screenY };
    this.mouseMoved = true;
    this.touchActive = false;
    this.lastAimSource = 'mouse';
  }

  public simulatePointerDown(button: number, nowMs: number = nowTimestampMs()): void {
    this.currentNowMs = nowMs;
    this.touchActive = false;
    if (this.mouseButtonsDown.has(button)) return;
    this.mouseButtonsDown.add(button);
    if (this.modalBlocking) return;
    if (button === 0) {
      this.recordBufferedAction('attack', nowMs);
      if (this.attackHoldStartMs === null) {
        this.attackHoldStartMs = nowMs;
      }
    } else if (button === 2) {
      this.recordBufferedAction('parry', nowMs);
    }
  }

  public simulatePointerUp(button: number, nowMs: number = this.currentNowMs): void {
    this.mouseButtonsDown.delete(button);
    if (button === 0 && !this.isActionHeld('attack')) {
      this.recordAttackRelease(nowMs);
    }
  }

  // =========================================================================
  // Internal DOM & Gamepad Handlers
  // =========================================================================

  private recordAttackRelease(nowMs: number): void {
    if (this.attackHoldStartMs !== null) {
      this.lastReleasedAttackHoldMs = Math.max(
        this.lastReleasedAttackHoldMs,
        Math.max(0, nowMs - this.attackHoldStartMs),
      );
      this.attackHoldStartMs = null;
    }
  }

  private isSyntheticTouchMouseEvent(e: MouseEvent): boolean {
    if (this.ignoreCanvasMouse && this.canvas !== null && e.target === this.canvas) {
      return true;
    }
    const cap = (e as TouchCapableMouseEvent).sourceCapabilities;
    if (cap?.firesTouchEvents) {
      return true;
    }
    if (
      this.touchActive &&
      nowTimestampMs() - this.lastTouchEventMs < SYNTHETIC_MOUSE_GUARD_MS
    ) {
      return true;
    }
    return false;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (isEditableEventTarget(e.target)) {
      if (e.code === 'Escape') {
        this.justPressed.add('pause');
      }
      return;
    }

    if (!this.modalBlocking && PREVENT_DEFAULT_CODES.has(e.code)) {
      e.preventDefault();
    }

    this.touchActive = false;

    if (e.repeat || this.keysDown.has(e.code)) {
      return;
    }

    const nowMs = nowTimestampMs();
    this.currentNowMs = nowMs;
    this.keysDown.add(e.code);
    this.triggerActionForKeyCode(e.code, nowMs);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
    const nowMs = nowTimestampMs();
    this.currentNowMs = nowMs;
    if (!this.isActionHeld('attack')) {
      this.recordAttackRelease(nowMs);
    }
    if (!this.isActionHeld('rewind')) {
      this.rewindHoldStartMs = null;
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.isSyntheticTouchMouseEvent(e)) {
      return;
    }
    if (this.canvas) {
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? this.canvas.width / rect.width : 1;
      const scaleY = rect.height > 0 ? this.canvas.height / rect.height : 1;
      this.mouseScreenPos = {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY,
      };
    } else {
      this.mouseScreenPos = { x: e.clientX, y: e.clientY };
    }
    this.mouseMoved = true;
    this.touchActive = false;
    this.lastAimSource = 'mouse';
  }

  private handleMouseDown(e: MouseEvent): void {
    if (isEditableEventTarget(e.target)) return;
    if (this.isSyntheticTouchMouseEvent(e)) return;
    if (e.button === 2) {
      e.preventDefault();
    }
    this.handleMouseMove(e);
    this.simulatePointerDown(e.button, nowTimestampMs());
  }

  private handleMouseUp(e: MouseEvent): void {
    if (this.isSyntheticTouchMouseEvent(e)) return;
    this.simulatePointerUp(e.button);
  }

  private triggerActionForKeyCode(code: string, nowMs: number): void {
    const buffered = KEY_TO_BUFFERED_ACTION[code];
    if (buffered) {
      if (this.modalBlocking) return;
      this.recordBufferedAction(buffered, nowMs);
      if (buffered === 'attack' && this.attackHoldStartMs === null) {
        this.attackHoldStartMs = nowMs;
      }
      if (buffered === 'rewind' && this.rewindHoldStartMs === null) {
        this.rewindHoldStartMs = nowMs;
      }
      return;
    }

    const instant = KEY_TO_INSTANT_ACTION[code];
    if (instant) {
      this.justPressed.add(instant);
    }
  }

  private recordBufferedAction(action: BufferedAction, nowMs: number): void {
    this.actionBuffer.set(action, nowMs);
    this.justPressed.add(action);
  }

  private pruneExpiredBuffers(nowMs: number): void {
    for (const [action, stamped] of this.actionBuffer.entries()) {
      if (nowMs - stamped > this.bufferWindowMs) {
        this.actionBuffer.delete(action);
      }
    }
  }

  private pollGamepad(nowMs: number): void {
    this.activeGamepadActions.clear();
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.getGamepads !== 'function'
    ) {
      this.gamepadConnected = false;
      this.gamepadMove = { x: 0, y: 0 };
      this.gamepadAimActive = false;
      return;
    }

    let pads: (Gamepad | null)[];
    try {
      pads = Array.from(navigator.getGamepads());
    } catch {
      this.gamepadConnected = false;
      return;
    }

    const pad = pads.find((p): p is Gamepad => p !== null && p.connected);
    if (!pad) {
      this.gamepadConnected = false;
      this.gamepadMove = { x: 0, y: 0 };
      this.gamepadAimActive = false;
      this.prevGamepadButtons.clear();
      return;
    }

    this.gamepadConnected = true;

    // Left stick + D-pad movement
    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    const lMag = Math.hypot(lx, ly);

    let mx = 0;
    let my = 0;
    if (lMag > this.gamepadDeadzone) {
      const rescaled = (lMag - this.gamepadDeadzone) / (1 - this.gamepadDeadzone);
      mx = (lx / lMag) * clamp(rescaled, 0, 1);
      my = (ly / lMag) * clamp(rescaled, 0, 1);
    }

    // D-pad overrides if pressed (Standard mapping: 12=Up, 13=Down, 14=Left, 15=Right)
    const dUp = pad.buttons[12]?.pressed ?? false;
    const dDown = pad.buttons[13]?.pressed ?? false;
    const dLeft = pad.buttons[14]?.pressed ?? false;
    const dRight = pad.buttons[15]?.pressed ?? false;
    if (dUp || dDown || dLeft || dRight) {
      const dx = (dRight ? 1 : 0) - (dLeft ? 1 : 0);
      const dy = (dDown ? 1 : 0) - (dUp ? 1 : 0);
      const norm = normalize({ x: dx, y: dy }, { x: 0, y: 0 });
      mx = norm.x;
      my = norm.y;
    }
    this.gamepadMove = { x: mx, y: my };

    // Right stick aiming
    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;
    const rMag = Math.hypot(rx, ry);
    if (rMag > this.gamepadDeadzone + 0.08) {
      this.gamepadAim = { x: rx / rMag, y: ry / rMag };
      this.gamepadAimActive = true;
      this.lastAimSource = 'gamepad';
    } else {
      this.gamepadAimActive = false;
    }

    // Standard Gamepad button map (aligned with Settings & Overdrive/Timeline support)
    const buttonMap: ReadonlyArray<{ idx: number; action: InputAction; buffered: boolean }> = [
      { idx: 0, action: 'dash', buffered: true },       // A / Cross
      { idx: 1, action: 'parry', buffered: true },      // B / Circle
      { idx: 2, action: 'attack', buffered: true },     // X / Square
      { idx: 3, action: 'interact', buffered: true },   // Y / Triangle
      { idx: 4, action: 'stasis', buffered: true },     // LB
      { idx: 5, action: 'rewind', buffered: true },     // RB
      { idx: 6, action: 'parry', buffered: true },      // LT
      { idx: 7, action: 'attack', buffered: true },     // RT
      { idx: 8, action: 'timeline', buffered: false },  // Back / Select -> Timeline
      { idx: 9, action: 'pause', buffered: false },     // Start / Options -> Pause
      { idx: 10, action: 'overdrive', buffered: false }, // L3 -> Chrono Overdrive
      { idx: 11, action: 'overdrive', buffered: false }, // R3 -> Chrono Overdrive
    ];

    for (let i = 0; i < buttonMap.length; i++) {
      const { idx, action, buffered } = buttonMap[i];
      const btn = pad.buttons[idx];
      const pressed = Boolean(btn && (btn.pressed || btn.value > 0.45));
      const wasPressed = this.prevGamepadButtons.get(idx) ?? false;

      if (pressed) {
        this.activeGamepadActions.add(action);
      }

      if (pressed && !wasPressed) {
        if (buffered) {
          if (!this.modalBlocking) {
            this.recordBufferedAction(action as BufferedAction, nowMs);
            if (action === 'attack' && this.attackHoldStartMs === null) {
              this.attackHoldStartMs = nowMs;
            }
            if (action === 'rewind' && this.rewindHoldStartMs === null) {
              this.rewindHoldStartMs = nowMs;
            }
          }
        } else {
          this.justPressed.add(action);
        }
      }

      this.prevGamepadButtons.set(idx, pressed);
    }

    if (!this.isActionHeld('attack')) {
      this.recordAttackRelease(nowMs);
    }
    if (!this.isActionHeld('rewind')) {
      this.rewindHoldStartMs = null;
    }
  }
}
