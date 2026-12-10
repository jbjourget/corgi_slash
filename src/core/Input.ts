import type { Vec2 } from '../types';

export class Input {
  private keysDown = new Set<string>();
  private keysPressed = new Set<string>();
  private mouseButtonsDown = new Set<number>();
  private mouseButtonsPressed = new Set<number>();
  public mouseScreen: Vec2 = { x: 0, y: 0 };
  public wheelDelta = 0;

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (!this.keysDown.has(e.code)) {
        this.keysPressed.add(e.code);
      }
      this.keysDown.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.keysPressed.clear();
      this.mouseButtonsDown.clear();
      this.mouseButtonsPressed.clear();
    });

    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseScreen.x = e.clientX - rect.left;
      this.mouseScreen.y = e.clientY - rect.top;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseScreen.x = e.clientX - rect.left;
      this.mouseScreen.y = e.clientY - rect.top;
      if (!this.mouseButtonsDown.has(e.button)) {
        this.mouseButtonsPressed.add(e.button);
      }
      this.mouseButtonsDown.add(e.button);
    });

    window.addEventListener('mouseup', (e) => {
      this.mouseButtonsDown.delete(e.button);
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        this.wheelDelta += Math.sign(e.deltaY);
      },
      { passive: true }
    );

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
  }

  /**
   * Maps screen-relative ZQSD / WASD / Arrows into isometric world-space (x, z)
   * where camera sits at (+1, +1, +1) looking toward (0, 0, 0).
   */
  public getIsometricMoveVector(): { x: number; z: number } {
    let sx = 0; // screen right
    let sy = 0; // screen down

    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) sy -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) sy += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) sx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) sx += 1;

    if (sx === 0 && sy === 0) return { x: 0, z: 0 };

    // Screen Right in iso = (+1, -1); Screen Down in iso = (+1, +1)
    let wx = sx + sy;
    let wz = -sx + sy;
    const len = Math.hypot(wx, wz);
    if (len > 0) {
      wx /= len;
      wz /= len;
    }
    return { x: wx, z: wz };
  }

  public isMouseDown(button: number): boolean {
    return this.mouseButtonsDown.has(button);
  }

  public wasMousePressed(button: number): boolean {
    return this.mouseButtonsPressed.has(button);
  }

  public wasKeyPressed(code: string): boolean {
    return this.keysPressed.has(code);
  }

  public wasSkillEPressed(): boolean {
    return this.keysPressed.has('KeyE') || this.keysPressed.has('KeyQ');
  }

  public wasSkillRPressed(): boolean {
    return this.keysPressed.has('KeyR');
  }

  public wasDashPressed(): boolean {
    return this.keysPressed.has('Space');
  }

  public wasPickupPressed(): boolean {
    return this.keysPressed.has('KeyF');
  }

  public wasInventoryPressed(): boolean {
    return this.keysPressed.has('KeyI') || this.keysPressed.has('Tab');
  }

  public wasTreePressed(): boolean {
    return this.keysPressed.has('KeyP') || this.keysPressed.has('KeyT');
  }

  public wasGemsPressed(): boolean {
    return this.keysPressed.has('KeyG');
  }

  public wasCampPortalPressed(): boolean {
    return this.keysPressed.has('KeyB');
  }

  public isShiftDown(): boolean {
    return this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');
  }

  public wasEscapePressed(): boolean {
    return this.keysPressed.has('Escape');
  }

  public endFrame(): void {
    this.keysPressed.clear();
    this.mouseButtonsPressed.clear();
    this.wheelDelta = 0;
  }
}
