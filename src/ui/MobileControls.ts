import type { ActiveSkillSlot } from '../types';
import type { Player } from '../entities/Player';

const SKILL_EMOJI: Record<string, string> = {
  sword: '⚔️',
  hammer: '🔨',
  bow: '🏹',
  lightning: '⚡',
  quake: '💥',
  bark: '🔊',
  volley: '🔥',
  bone: '🦴',
  orb: '🔮',
  warcry: '🦁',
  rain: '🌧️',
  storm: '⛈️',
  holy: '☀️',
  dash: '🐾',
};

export interface MobileButtonView {
  el: HTMLButtonElement;
  iconEl: HTMLSpanElement;
  cdMaskEl: HTMLDivElement;
  cdNumEl: HTMLSpanElement;
  labelEl: HTMLSpanElement;
}

export interface MobileUpdateState {
  visible: boolean;
  isCamp: boolean;
  player: Player;
  interactLabel: string | null;
}

/**
 * Persistent multi-touch ARPG controller (Diablo Immortal / Torchlight Infinite style):
 * - Left analog virtual thumbstick mapped directly to isometric world movement
 * - Right action cluster: holdable Attack (LMB) + RMB / E / R / Dash (Space)
 * - Contextual Interact button when near Forge-Toutou, Portal, Strongbox, Breach or Loot
 *
 * Uses its own persistent DOM nodes + Pointer Capture so 65ms HUD ticks NEVER interrupt touch holds.
 */
export class MobileControls {
  private layer: HTMLDivElement;
  private joyZone: HTMLDivElement;
  private joyBase: HTMLDivElement;
  private joyKnob: HTMLDivElement;
  private interactBtn: HTMLButtonElement;
  private interactLabelEl: HTMLSpanElement;
  private buttons: Record<ActiveSkillSlot | 'space', MobileButtonView>;

  private enabled: boolean;
  private joyPointerId: number | null = null;
  private joyCenterX = 0;
  private joyCenterY = 0;
  private joyMaxRadius = 46;
  private stickScreenX = 0;
  private stickScreenY = 0;

  private attackPointerId: number | null = null;
  private attackHeld = false;
  private pressedSlots = new Set<ActiveSkillSlot | 'space' | 'interact'>();
  private onFirstTouch?: () => void;
  private touchedOnce = false;

  constructor(parent: HTMLElement, onFirstTouch?: () => void) {
    this.onFirstTouch = onFirstTouch;
    this.enabled = MobileControls.detectTouchDevice();

    this.layer = document.createElement('div');
    this.layer.className = 'mobile-controls-layer';

    // Left Virtual Thumbstick
    this.joyZone = document.createElement('div');
    this.joyZone.className = 'mobile-joy-zone';

    this.joyBase = document.createElement('div');
    this.joyBase.className = 'mobile-joy-base';

    this.joyKnob = document.createElement('div');
    this.joyKnob.className = 'mobile-joy-knob';

    this.joyBase.appendChild(this.joyKnob);
    this.joyZone.appendChild(this.joyBase);
    this.layer.appendChild(this.joyZone);

    // Contextual Interact Pill (above right pad)
    this.interactBtn = document.createElement('button');
    this.interactBtn.type = 'button';
    this.interactBtn.className = 'mobile-interact-btn';
    this.interactBtn.style.display = 'none';
    this.interactLabelEl = document.createElement('span');
    this.interactBtn.appendChild(this.interactLabelEl);
    this.layer.appendChild(this.interactBtn);

    // Right Action Cluster
    const pad = document.createElement('div');
    pad.className = 'mobile-action-pad';

    const makeBtn = (slot: ActiveSkillSlot | 'space', cls: string): MobileButtonView => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `mobile-skill-btn ${cls}`;
      el.dataset.slot = slot;

      const iconEl = document.createElement('span');
      iconEl.className = 'mobile-skill-icon';

      const cdMaskEl = document.createElement('div');
      cdMaskEl.className = 'mobile-skill-cd';

      const cdNumEl = document.createElement('span');
      cdNumEl.className = 'mobile-skill-cd-num';

      const labelEl = document.createElement('span');
      labelEl.className = 'mobile-skill-tag';

      el.appendChild(iconEl);
      el.appendChild(cdMaskEl);
      el.appendChild(cdNumEl);
      el.appendChild(labelEl);
      pad.appendChild(el);
      return { el, iconEl, cdMaskEl, cdNumEl, labelEl };
    };

    this.buttons = {
      lmb: makeBtn('lmb', 'slot-lmb'),
      rmb: makeBtn('rmb', 'slot-rmb'),
      e: makeBtn('e', 'slot-e'),
      r: makeBtn('r', 'slot-r'),
      space: makeBtn('space', 'slot-space'),
    };

    this.layer.appendChild(pad);
    parent.appendChild(this.layer);

    this.syncBodyClass();
    this.bindEvents();
  }

  public static detectTouchDevice(): boolean {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const touchPoints = navigator.maxTouchPoints ?? 0;
    return coarse || touchPoints > 0 || window.innerWidth <= 860;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(val: boolean): void {
    this.enabled = val;
    if (!val) {
      this.resetInputs();
    }
    this.syncBodyClass();
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  private syncBodyClass(): void {
    document.body.classList.toggle('mobile-mode', this.enabled);
  }

  private notifyTouch(): void {
    if (!this.touchedOnce) {
      this.touchedOnce = true;
      this.onFirstTouch?.();
    }
  }

  private bindEvents(): void {
    // Auto-enable touch mode if user actually touches screen
    window.addEventListener(
      'touchstart',
      () => {
        this.notifyTouch();
        if (!this.enabled) {
          this.setEnabled(true);
        }
      },
      { passive: true, once: true }
    );

    // Virtual Thumbstick (multi-touch safe with pointer capture)
    this.joyZone.addEventListener('pointerdown', (e) => {
      if (this.joyPointerId !== null) return;
      e.preventDefault();
      this.notifyTouch();
      this.joyPointerId = e.pointerId;
      this.joyZone.setPointerCapture(e.pointerId);
      const rect = this.joyBase.getBoundingClientRect();
      this.joyCenterX = rect.left + rect.width / 2;
      this.joyCenterY = rect.top + rect.height / 2;
      this.joyMaxRadius = Math.max(34, rect.width * 0.42);
      this.joyBase.classList.add('active');
      this.updateStick(e.clientX, e.clientY);
    });

    this.joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this.updateStick(e.clientX, e.clientY);
    });

    const releaseStick = (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.stickScreenX = 0;
      this.stickScreenY = 0;
      this.joyBase.classList.remove('active');
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
    };
    this.joyZone.addEventListener('pointerup', releaseStick);
    this.joyZone.addEventListener('pointercancel', releaseStick);

    // Holdable Main Attack Button (LMB)
    const lmbEl = this.buttons.lmb.el;
    lmbEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.notifyTouch();
      this.attackPointerId = e.pointerId;
      this.attackHeld = true;
      this.pressedSlots.add('lmb');
      lmbEl.classList.add('pressed');
      try {
        lmbEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    });
    const releaseAttack = (e: PointerEvent) => {
      if (e.pointerId !== this.attackPointerId) return;
      this.attackPointerId = null;
      this.attackHeld = false;
      lmbEl.classList.remove('pressed');
    };
    lmbEl.addEventListener('pointerup', releaseAttack);
    lmbEl.addEventListener('pointercancel', releaseAttack);

    // Tap Skill Buttons (RMB, E, R, Space)
    for (const slot of ['rmb', 'e', 'r', 'space'] as const) {
      const btn = this.buttons[slot].el;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.notifyTouch();
        this.pressedSlots.add(slot);
        btn.classList.add('pressed');
      });
      const unpress = () => btn.classList.remove('pressed');
      btn.addEventListener('pointerup', unpress);
      btn.addEventListener('pointercancel', unpress);
      btn.addEventListener('pointerleave', unpress);
    }

    // Contextual Interact Button
    this.interactBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.notifyTouch();
      this.pressedSlots.add('interact');
      this.interactBtn.classList.add('pressed');
    });
    const unpressInt = () => this.interactBtn.classList.remove('pressed');
    this.interactBtn.addEventListener('pointerup', unpressInt);
    this.interactBtn.addEventListener('pointercancel', unpressInt);

    window.addEventListener('blur', () => this.resetInputs());
  }

  private updateStick(clientX: number, clientY: number): void {
    const dx = clientX - this.joyCenterX;
    const dy = clientY - this.joyCenterY;
    const dist = Math.hypot(dx, dy);
    const maxR = this.joyMaxRadius;
    const clamped = Math.min(dist, maxR);
    const nx = dist > 4 ? dx / dist : 0;
    const ny = dist > 4 ? dy / dist : 0;
    const mag = dist > 6 ? clamped / maxR : 0;

    this.stickScreenX = nx * mag;
    this.stickScreenY = ny * mag;
    this.joyKnob.style.transform = `translate(calc(-50% + ${(nx * clamped).toFixed(1)}px), calc(-50% + ${(ny * clamped).toFixed(1)}px))`;
  }

  public resetInputs(): void {
    this.joyPointerId = null;
    this.stickScreenX = 0;
    this.stickScreenY = 0;
    this.attackPointerId = null;
    this.attackHeld = false;
    this.pressedSlots.clear();
    this.joyBase.classList.remove('active');
    this.joyKnob.style.transform = 'translate(-50%, -50%)';
    this.buttons.lmb.el.classList.remove('pressed');
  }

  /**
   * Maps screen-space thumbstick into isometric world-space (x, z)
   * matching Input.getIsometricMoveVector().
   */
  public getIsometricMoveVector(): { x: number; z: number } {
    if (!this.enabled) return { x: 0, z: 0 };
    const sx = this.stickScreenX;
    const sy = this.stickScreenY;
    const mag = Math.hypot(sx, sy);
    if (mag < 0.08) return { x: 0, z: 0 };

    let wx = sx + sy;
    let wz = -sx + sy;
    const len = Math.hypot(wx, wz);
    if (len > 0) {
      wx = (wx / len) * Math.min(1, mag);
      wz = (wz / len) * Math.min(1, mag);
    }
    return { x: wx, z: wz };
  }

  public isAttackHeld(): boolean {
    return this.enabled && this.attackHeld;
  }

  public wasPressed(slot: ActiveSkillSlot | 'space' | 'interact'): boolean {
    return this.enabled && this.pressedSlots.has(slot);
  }

  public endFrame(): void {
    this.pressedSlots.clear();
  }

  public updateVisuals(state: MobileUpdateState): void {
    const show = this.enabled && state.visible;
    this.layer.style.display = show ? 'block' : 'none';
    if (!show) {
      if (this.attackHeld || this.joyPointerId !== null) this.resetInputs();
      return;
    }

    const p = state.player;
    const stats = p.getStats();
    const skills = p.classDef.skills;

    const syncSlot = (
      slot: ActiveSkillSlot | 'space',
      sk: typeof skills.lmb,
      cdLeft: number,
      cdMax: number,
      disabledInCamp: boolean
    ) => {
      const view = this.buttons[slot];
      const emoji = SKILL_EMOJI[sk.icon] ?? '⚔️';
      if (view.iconEl.textContent !== emoji) view.iconEl.textContent = emoji;

      const tag = slot === 'space' ? 'DASH' : slot === 'lmb' ? 'ATK' : sk.name.split(' ')[0].slice(0, 6);
      if (view.labelEl.textContent !== tag) view.labelEl.textContent = tag;

      const ready = cdLeft <= 0.04;
      const pct = ready ? 0 : Math.min(100, (cdLeft / Math.max(0.05, cdMax)) * 100);
      view.cdMaskEl.style.height = `${pct.toFixed(0)}%`;
      view.cdNumEl.textContent = !ready && cdLeft > 0.15 ? cdLeft.toFixed(1) : '';

      const sup = slot === 'space' ? null : p.getSkillSupport(slot);
      const effMana = Math.round(sk.manaCost * (sup ? sup.manaMult : 1));
      const oom = !p.canPaySkillCost(effMana);
      view.el.classList.toggle('oom', oom || disabledInCamp);
      view.el.classList.toggle('ready', ready && !oom && !disabledInCamp);
    };

    syncSlot(
      'lmb',
      skills.lmb,
      p.cdLmb,
      (skills.lmb.cooldown * p.getSkillSupport('lmb').cooldownMult) / Math.max(0.4, stats.attackSpeed),
      state.isCamp
    );
    syncSlot(
      'rmb',
      skills.rmb,
      p.cdRmb,
      skills.rmb.cooldown * p.getSkillSupport('rmb').cooldownMult * (1 - stats.cooldownReduction),
      state.isCamp
    );
    syncSlot(
      'e',
      skills.e,
      p.cdE,
      skills.e.cooldown * p.getSkillSupport('e').cooldownMult * (1 - stats.cooldownReduction),
      state.isCamp
    );
    syncSlot(
      'r',
      skills.r,
      p.cdR,
      skills.r.cooldown * p.getSkillSupport('r').cooldownMult * (1 - stats.cooldownReduction),
      state.isCamp
    );
    syncSlot(
      'space',
      skills.space,
      p.cdSpace,
      skills.space.cooldown * (1 - stats.cooldownReduction),
      false
    );

    if (state.interactLabel) {
      this.interactBtn.style.display = 'inline-flex';
      const txt = `🖐️ ${state.interactLabel}`;
      if (this.interactLabelEl.textContent !== txt) this.interactLabelEl.textContent = txt;
    } else {
      this.interactBtn.style.display = 'none';
    }
  }
}
