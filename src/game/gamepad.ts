export type GamepadStyle = 'xbox' | 'playstation' | 'nintendo';

export interface GamepadPlayState {
  connected: boolean;
  style: GamepadStyle;
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  sprintHeld: boolean;
  interactPressed: boolean;
  flashlightPressed: boolean;
  trackerPressed: boolean;
  pausePressed: boolean;
  skipPressed: boolean;
  micPressed: boolean;
  chatPressed: boolean;
  emoteUpPressed: boolean;
  emoteRightPressed: boolean;
  emoteDownPressed: boolean;
  emoteLeftPressed: boolean;
  backPressed: boolean;
  l3Pressed: boolean;
}

export function detectGamepadStyle(id: string): GamepadStyle {
  const lower = (id || '').toLowerCase();
  if (
    lower.includes('playstation') ||
    lower.includes('dualsense') ||
    lower.includes('dualshock') ||
    lower.includes('wireless controller') ||
    lower.includes('054c')
  ) {
    return 'playstation';
  }
  if (
    lower.includes('nintendo') ||
    lower.includes('switch') ||
    lower.includes('pro controller') ||
    lower.includes('joy-con') ||
    lower.includes('057e')
  ) {
    return 'nintendo';
  }
  return 'xbox';
}

export function getGamepadGlyphs(style: GamepadStyle | null) {
  if (style === 'playstation') {
    return {
      interact: '✕',
      back: '○',
      flashlight: '□ / R2',
      tracker: '△ / L2',
      sprint: 'L1 / L3',
      mic: 'R1',
      pause: 'Options',
      chat: 'Create',
    };
  }
  if (style === 'nintendo') {
    return {
      interact: 'B',
      back: 'A',
      flashlight: 'Y / ZR',
      tracker: 'X / ZL',
      sprint: 'L / LS',
      mic: 'R',
      pause: '+',
      chat: '-',
    };
  }
  return {
    interact: 'A',
    back: 'B',
    flashlight: 'X / RT',
    tracker: 'Y / LT',
    sprint: 'LB / L3',
    mic: 'RB',
    pause: 'Start',
    chat: 'View',
  };
}

function getConnectedPads(): Gamepad[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  const list = navigator.getGamepads();
  const pads: Gamepad[] = [];
  for (let i = 0; i < list.length; i++) {
    const pad = list[i];
    if (pad && pad.connected) pads.push(pad);
  }
  return pads;
}

function isBtnDown(pad: Gamepad, idx: number, triggerThreshold = 0.52): boolean {
  const btn = pad.buttons[idx];
  if (!btn) return false;
  return btn.pressed || btn.value >= triggerThreshold;
}

function applyRadialStick(
  rawX: number,
  rawY: number,
  deadzone: number,
  curve = 1.0,
): { x: number; y: number } {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const norm = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const curved = curve === 1 ? norm : Math.pow(norm, curve);
  return {
    x: (rawX / mag) * curved,
    y: (rawY / mag) * curved,
  };
}

export class GamepadReader {
  private prevButtons = new Map<string, boolean>();
  private sprintToggled = false;
  private wasMoving = false;

  public pollGameplay(): GamepadPlayState {
    const pads = getConnectedPads();
    if (pads.length === 0) {
      this.prevButtons.clear();
      this.sprintToggled = false;
      this.wasMoving = false;
      return {
        connected: false,
        style: 'xbox',
        moveX: 0,
        moveY: 0,
        lookX: 0,
        lookY: 0,
        sprintHeld: false,
        interactPressed: false,
        flashlightPressed: false,
        trackerPressed: false,
        pausePressed: false,
        skipPressed: false,
        micPressed: false,
        chatPressed: false,
        emoteUpPressed: false,
        emoteRightPressed: false,
        emoteDownPressed: false,
        emoteLeftPressed: false,
        backPressed: false,
        l3Pressed: false,
      };
    }

    // Pick first pad with active input, or pad 0
    const activePad =
      pads.find(
        (p) =>
          p.buttons.some((b) => b.pressed || b.value > 0.3) ||
          p.axes.some((a) => Math.abs(a) > 0.2),
      ) || pads[0];

    const style = detectGamepadStyle(activePad.id);

    const ls = applyRadialStick(activePad.axes[0] ?? 0, activePad.axes[1] ?? 0, 0.16, 1.0);
    const rs = applyRadialStick(activePad.axes[2] ?? 0, activePad.axes[3] ?? 0, 0.14, 1.55);

    const justPressed = (key: string, down: boolean): boolean => {
      const prev = this.prevButtons.get(key) ?? false;
      this.prevButtons.set(key, down);
      return down && !prev;
    };

    const aDown = isBtnDown(activePad, 0);
    const bDown = isBtnDown(activePad, 1);
    const xDown = isBtnDown(activePad, 2);
    const yDown = isBtnDown(activePad, 3);
    const lbDown = isBtnDown(activePad, 4);
    const rbDown = isBtnDown(activePad, 5);
    const ltDown = isBtnDown(activePad, 6, 0.55);
    const rtDown = isBtnDown(activePad, 7, 0.55);
    const selectDown = isBtnDown(activePad, 8);
    const startDown = isBtnDown(activePad, 9);
    const l3Down = isBtnDown(activePad, 10);
    const upDown = isBtnDown(activePad, 12);
    const downDown = isBtnDown(activePad, 13);
    const leftDown = isBtnDown(activePad, 14);
    const rightDown = isBtnDown(activePad, 15);

    const movingNow = Math.hypot(ls.x, ls.y) > 0.15;
    const l3Pressed = justPressed('l3', l3Down);
    if (l3Pressed) {
      this.sprintToggled = !this.sprintToggled;
    }
    if (!movingNow && this.wasMoving) {
      this.sprintToggled = false;
    }
    this.wasMoving = movingNow;

    const interactPressed = justPressed('a', aDown);
    const backPressed = justPressed('b', bDown);
    const flashlightPressed = justPressed('flash', xDown || rtDown);
    const trackerPressed = justPressed('tracker', yDown || ltDown);
    const pausePressed = justPressed('start', startDown) || backPressed;
    const skipPressed = interactPressed || justPressed('skip_start', startDown) || backPressed;
    const micPressed = justPressed('rb', rbDown);
    const chatPressed = justPressed('select', selectDown);
    const emoteUpPressed = justPressed('dup', upDown);
    const emoteRightPressed = justPressed('dright', rightDown);
    const emoteDownPressed = justPressed('ddown', downDown);
    const emoteLeftPressed = justPressed('dleft', leftDown);

    return {
      connected: true,
      style,
      moveX: ls.x,
      moveY: -ls.y,
      lookX: rs.x,
      lookY: rs.y,
      sprintHeld: lbDown || l3Down || this.sprintToggled,
      interactPressed,
      flashlightPressed,
      trackerPressed,
      pausePressed,
      skipPressed,
      micPressed,
      chatPressed,
      emoteUpPressed,
      emoteRightPressed,
      emoteDownPressed,
      emoteLeftPressed,
      backPressed,
      l3Pressed,
    };
  }

  public syncEdgeState(): void {
    const pads = getConnectedPads();
    if (pads.length === 0) return;
    const p = pads[0];
    this.prevButtons.set('a', isBtnDown(p, 0));
    this.prevButtons.set('b', isBtnDown(p, 1));
    this.prevButtons.set('flash', isBtnDown(p, 2) || isBtnDown(p, 7, 0.55));
    this.prevButtons.set('tracker', isBtnDown(p, 3) || isBtnDown(p, 6, 0.55));
    this.prevButtons.set('start', isBtnDown(p, 9));
    this.prevButtons.set('skip_start', isBtnDown(p, 9));
    this.prevButtons.set('rb', isBtnDown(p, 5));
    this.prevButtons.set('select', isBtnDown(p, 8));
    this.prevButtons.set('l3', isBtnDown(p, 10));
    this.prevButtons.set('dup', isBtnDown(p, 12));
    this.prevButtons.set('dright', isBtnDown(p, 15));
    this.prevButtons.set('ddown', isBtnDown(p, 13));
    this.prevButtons.set('dleft', isBtnDown(p, 14));
  }
}

export function triggerGamepadRumble(
  weakMagnitude: number,
  strongMagnitude: number,
  durationMs: number,
): void {
  const pads = getConnectedPads();
  for (const pad of pads) {
    try {
      const actuator = (
        pad as Gamepad & {
          vibrationActuator?: {
            playEffect?: (
              type: string,
              params: {
                startDelay?: number;
                duration: number;
                weakMagnitude: number;
                strongMagnitude: number;
              },
            ) => Promise<void>;
          };
        }
      ).vibrationActuator;
      if (actuator?.playEffect) {
        actuator
          .playEffect('dual-rumble', {
            startDelay: 0,
            duration: durationMs,
            weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
            strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
          })
          .catch(() => {});
        break;
      }
    } catch {
      // Ignore unsupported haptic APIs
    }
  }
}

type NavDirection = 'up' | 'down' | 'left' | 'right';

export interface GamepadUiOptions {
  isUiActive: () => boolean;
  onBack?: () => void;
  onStart?: () => void;
}

export class GamepadUiNavigator {
  private options: GamepadUiOptions;
  private rafId = 0;
  private disposed = false;
  private prevA = false;
  private prevB = false;
  private prevStart = false;
  private lastDir: NavDirection | null = null;
  private dirHoldStart = 0;
  private lastRepeatAt = 0;
  private activeElement: HTMLElement | null = null;
  private suppressUntil = 0;

  constructor(options: GamepadUiOptions) {
    this.options = options;
    window.addEventListener('pointerdown', this.handlePointerDown, true);
    this.loop();
  }

  public suppressFor(ms: number): void {
    this.suppressUntil = performance.now() + ms;
    this.syncButtons();
  }

  private handlePointerDown = () => {
    this.clearHighlight();
  };

  private clearHighlight(): void {
    if (this.activeElement) {
      this.activeElement.removeAttribute('data-gamepad-focus');
      this.activeElement = null;
    }
  }

  private syncButtons(): void {
    const pads = getConnectedPads();
    if (pads.length === 0) {
      this.prevA = false;
      this.prevB = false;
      this.prevStart = false;
      return;
    }
    const p = pads[0];
    this.prevA = isBtnDown(p, 0);
    this.prevB = isBtnDown(p, 1);
    this.prevStart = isBtnDown(p, 9);
  }

  private getTopScope(): ParentNode {
    const scopes = Array.from(document.querySelectorAll<HTMLElement>('[data-gamepad-scope]')).filter(
      (el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed',
    );
    if (scopes.length > 0) {
      return scopes[scopes.length - 1];
    }
    return document;
  }

  private getFocusableElements(): HTMLElement[] {
    const scope = this.getTopScope();
    const candidates = Array.from(
      scope.querySelectorAll<HTMLElement>(
        'button, input:not([type="hidden"]), select, textarea, a[href], [data-gamepad-item="true"]',
      ),
    );
    return candidates.filter((el) => {
      if ((el as HTMLButtonElement).disabled) return false;
      if (el.getAttribute('aria-hidden') === 'true') return false;
      if (el.dataset.gamepadIgnore === 'true') return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      // Allow opacity-0 color inputs only if wrapped in a visible interactive label
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      return true;
    });
  }

  private setActive(el: HTMLElement | null): void {
    if (this.activeElement && this.activeElement !== el) {
      this.activeElement.removeAttribute('data-gamepad-focus');
    }
    this.activeElement = el;
    if (el) {
      el.setAttribute('data-gamepad-focus', 'true');
      el.focus({ preventScroll: false });
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  private moveFocus(dir: NavDirection): void {
    const list = this.getFocusableElements();
    if (list.length === 0) return;

    if (!this.activeElement || !list.includes(this.activeElement)) {
      const currentFocused = document.activeElement as HTMLElement | null;
      if (currentFocused && list.includes(currentFocused)) {
        this.setActive(currentFocused);
        return;
      }
      this.setActive(list[0]);
      return;
    }

    // If current element is a range slider, Left/Right adjusts value cleanly
    if (
      this.activeElement instanceof HTMLInputElement &&
      this.activeElement.type === 'range' &&
      (dir === 'left' || dir === 'right')
    ) {
      const step = Number(this.activeElement.step || 1) || 1;
      const min = Number(this.activeElement.min || 0);
      const max = Number(this.activeElement.max || 100);
      const cur = Number(this.activeElement.value || 0);
      const next = Math.max(min, Math.min(max, cur + (dir === 'right' ? step : -step)));
      if (next !== cur) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(this.activeElement, String(next));
        this.activeElement.dispatchEvent(new Event('input', { bubbles: true }));
        this.activeElement.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    const curRect = this.activeElement.getBoundingClientRect();
    const curCx = curRect.left + curRect.width / 2;
    const curCy = curRect.top + curRect.height / 2;

    let best: HTMLElement | null = null;
    let bestScore = Infinity;

    for (const el of list) {
      if (el === this.activeElement) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = cx - curCx;
      const dy = cy - curCy;

      let primary = 0;
      let secondary = 0;
      if (dir === 'up') {
        if (dy >= -4) continue;
        primary = -dy;
        secondary = Math.abs(dx);
      } else if (dir === 'down') {
        if (dy <= 4) continue;
        primary = dy;
        secondary = Math.abs(dx);
      } else if (dir === 'left') {
        if (dx >= -4) continue;
        primary = -dx;
        secondary = Math.abs(dy);
      } else {
        if (dx <= 4) continue;
        primary = dx;
        secondary = Math.abs(dy);
      }

      const score = primary + secondary * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (best) {
      this.setActive(best);
    }
  }

  private activateCurrent(): void {
    const list = this.getFocusableElements();
    if (list.length === 0) return;

    const target =
      this.activeElement && list.includes(this.activeElement)
        ? this.activeElement
        : list[0];

    this.setActive(target);
    if (target instanceof HTMLInputElement && (target.type === 'text' || target.type === 'search')) {
      target.focus();
      return;
    }
    target.click();
  }

  private loop = () => {
    if (this.disposed) return;

    const active = this.options.isUiActive();
    const now = performance.now();

    if (!active) {
      this.clearHighlight();
      this.lastDir = null;
      this.syncButtons();
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }

    const pads = getConnectedPads();
    if (pads.length === 0) {
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }

    const pad =
      pads.find(
        (p) =>
          p.buttons.some((b) => b.pressed || b.value > 0.35) ||
          Math.abs(p.axes[0] ?? 0) > 0.35 ||
          Math.abs(p.axes[1] ?? 0) > 0.35,
      ) || pads[0];

    const aDown = isBtnDown(pad, 0);
    const bDown = isBtnDown(pad, 1);
    const startDown = isBtnDown(pad, 9);

    if (now < this.suppressUntil) {
      this.prevA = aDown;
      this.prevB = bDown;
      this.prevStart = startDown;
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }

    // Ensure current scope has a valid visible highlight if user already interacted by pad
    if (this.activeElement && !this.getFocusableElements().includes(this.activeElement)) {
      this.clearHighlight();
    }

    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    let dir: NavDirection | null = null;
    if (isBtnDown(pad, 12) || ly < -0.55) dir = 'up';
    else if (isBtnDown(pad, 13) || ly > 0.55) dir = 'down';
    else if (isBtnDown(pad, 14) || lx < -0.55) dir = 'left';
    else if (isBtnDown(pad, 15) || lx > 0.55) dir = 'right';

    if (dir) {
      if (dir !== this.lastDir) {
        this.lastDir = dir;
        this.dirHoldStart = now;
        this.lastRepeatAt = now;
        this.moveFocus(dir);
      } else if (now - this.dirHoldStart > 360 && now - this.lastRepeatAt > 135) {
        this.lastRepeatAt = now;
        this.moveFocus(dir);
      }
    } else {
      this.lastDir = null;
    }

    if (aDown && !this.prevA) {
      this.activateCurrent();
    }
    if (bDown && !this.prevB) {
      this.options.onBack?.();
    }
    if (startDown && !this.prevStart) {
      this.options.onStart?.();
    }

    this.prevA = aDown;
    this.prevB = bDown;
    this.prevStart = startDown;
    this.rafId = requestAnimationFrame(this.loop);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('pointerdown', this.handlePointerDown, true);
    this.clearHighlight();
  }
}
