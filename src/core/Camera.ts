import type { Vec2 } from '../types';

export class Camera {
  public x = 0;
  public y = 0;
  public viewWidth = 1280;
  public viewHeight = 720;

  private shakeMagnitude = 0;
  private shakeDuration = 0;
  private shakeTimer = 0;
  public offsetX = 0;
  public offsetY = 0;

  public resize(width: number, height: number): void {
    this.viewWidth = width;
    this.viewHeight = height;
  }

  public snapTo(targetX: number, targetY: number, worldWidth: number, worldHeight: number): void {
    this.x = targetX;
    this.y = targetY;
    this.clamp(worldWidth, worldHeight);
  }

  public follow(
    targetX: number,
    targetY: number,
    dt: number,
    worldWidth: number,
    worldHeight: number,
    mouseOffset?: Vec2
  ): void {
    // Slight look-ahead toward cursor for responsive ARPG feel
    let aimBiasX = 0;
    let aimBiasY = 0;
    if (mouseOffset) {
      aimBiasX = Math.max(-70, Math.min(70, mouseOffset.x * 0.12));
      aimBiasY = Math.max(-55, Math.min(55, mouseOffset.y * 0.12));
    }

    const desiredX = targetX + aimBiasX;
    const desiredY = targetY + aimBiasY;
    const smoothing = 1 - Math.exp(-8.5 * dt);

    this.x += (desiredX - this.x) * smoothing;
    this.y += (desiredY - this.y) * smoothing;

    this.clamp(worldWidth, worldHeight);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeDuration > 0 ? this.shakeTimer / this.shakeDuration : 0;
      const mag = this.shakeMagnitude * decay;
      this.offsetX = (Math.random() * 2 - 1) * mag;
      this.offsetY = (Math.random() * 2 - 1) * mag;
    } else {
      this.offsetX = 0;
      this.offsetY = 0;
    }
  }

  private clamp(worldWidth: number, worldHeight: number): void {
    const halfW = this.viewWidth / 2;
    const halfH = this.viewHeight / 2;
    const pad = 90;

    if (worldWidth + pad * 2 <= this.viewWidth) {
      this.x = worldWidth / 2;
    } else {
      this.x = Math.max(halfW - pad, Math.min(worldWidth - halfW + pad, this.x));
    }

    if (worldHeight + pad * 2 <= this.viewHeight) {
      this.y = worldHeight / 2;
    } else {
      this.y = Math.max(halfH - pad, Math.min(worldHeight - halfH + pad, this.y));
    }
  }

  public shake(magnitude: number, duration: number): void {
    if (magnitude >= this.shakeMagnitude * (this.shakeTimer / Math.max(0.001, this.shakeDuration))) {
      this.shakeMagnitude = magnitude;
      this.shakeDuration = duration;
      this.shakeTimer = duration;
    }
  }

  public screenToWorld(screenX: number, screenY: number): Vec2 {
    return {
      x: screenX - this.viewWidth / 2 + this.x,
      y: screenY - this.viewHeight / 2 + this.y,
    };
  }

  public worldToScreen(worldX: number, worldY: number): Vec2 {
    return {
      x: worldX - this.x + this.viewWidth / 2 + this.offsetX,
      y: worldY - this.y + this.viewHeight / 2 + this.offsetY,
    };
  }

  public applyTransform(ctx: CanvasRenderingContext2D): void {
    ctx.translate(
      Math.round(this.viewWidth / 2 - this.x + this.offsetX),
      Math.round(this.viewHeight / 2 - this.y + this.offsetY)
    );
  }
}
