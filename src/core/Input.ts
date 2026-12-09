import type { Vec2 } from '../types';

export class Input {
  private keysDown = new Set<string>();
  private keysPressed = new Set<string>();
  private mouseButtonsDown = new Set<number>();
  private mouseButtonsPressed = new Set<number>();
  public mouseScreen: Vec2 = { x: 0, y: 0 };

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      // Prevent scrolling / tab focus jumps during gameplay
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

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });
  }

  /**
   * Uses physical key codes so both AZERTY (ZQSD) and QWERTY (WASD)
   * work seamlessly without conflicting with A (KeyQ on AZERTY) for Os Spectral.
   */
  public getMoveVector(): Vec2 {
    let x = 0;
    let y = 0;

    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) y -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) y += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) x -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) x += 1;

    const len = Math.hypot(x, y);
    if (len > 0) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  public isMouseDown(button: number): boolean {
    return this.mouseButtonsDown.has(button);
  }

  public wasMousePressed(button: number): boolean {
    return this.mouseButtonsPressed.has(button);
  }

  public isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  public wasKeyPressed(code: string): boolean {
    return this.keysPressed.has(code);
  }

  /** E or A on AZERTY (KeyQ), E or Q on QWERTY */
  public wasSpectralBonePressed(): boolean {
    return this.keysPressed.has('KeyE') || this.keysPressed.has('KeyQ');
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

  public wasEscapePressed(): boolean {
    return this.keysPressed.has('Escape');
  }

  public endFrame(): void {
    this.keysPressed.clear();
    this.mouseButtonsPressed.clear();
  }
}
