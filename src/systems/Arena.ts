import type { Pillar, Torch, Vec2 } from '../types';

export class Arena {
  public readonly width = 2000;
  public readonly height = 1440;
  public readonly wallThickness = 72;
  public readonly tileSize = 64;

  public pillars: Pillar[] = [];
  public torches: Torch[] = [];

  private floorCanvas: HTMLCanvasElement;

  constructor() {
    this.setupPillars();
    this.setupTorches();
    this.floorCanvas = this.prerenderFloor();
  }

  private setupPillars(): void {
    const cx = this.width / 2;
    const cy = this.height / 2;
    const pw = 88;
    const ph = 88;
    const positions: Vec2[] = [
      { x: cx - 440, y: cy - 300 },
      { x: cx + 440, y: cy - 300 },
      { x: cx - 440, y: cy + 300 },
      { x: cx + 440, y: cy + 300 },
      { x: cx - 680, y: cy },
      { x: cx + 680, y: cy },
    ];

    this.pillars = positions.map((p) => ({
      x: p.x - pw / 2,
      y: p.y - ph / 2,
      w: pw,
      h: ph,
      radius: 48,
    }));
  }

  private setupTorches(): void {
    const t = this.wallThickness;
    const w = this.width;
    const h = this.height;
    let idx = 0;

    // Top & bottom walls
    for (let x = 220; x <= w - 220; x += 310) {
      this.torches.push({ x, y: t + 4, wall: 'top', phase: idx++ * 1.3 });
      this.torches.push({ x, y: h - t - 4, wall: 'bottom', phase: idx++ * 1.7 });
    }
    // Left & right walls
    for (let y = 240; y <= h - 240; y += 320) {
      this.torches.push({ x: t + 4, y, wall: 'left', phase: idx++ * 1.1 });
      this.torches.push({ x: w - t - 4, y, wall: 'right', phase: idx++ * 1.9 });
    }
  }

  private seededRandom(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  private prerenderFloor(): HTMLCanvasElement {
    const off = document.createElement('canvas');
    off.width = this.width;
    off.height = this.height;
    const ctx = off.getContext('2d');
    if (!ctx) return off;

    const rand = this.seededRandom(133742);
    const ts = this.tileSize;

    // Base dark slate background
    ctx.fillStyle = '#141217';
    ctx.fillRect(0, 0, this.width, this.height);

    // Individual dungeon flagstones
    for (let gy = 0; gy < Math.ceil(this.height / ts); gy++) {
      for (let gx = 0; gx < Math.ceil(this.width / ts); gx++) {
        const x = gx * ts;
        const y = gy * ts;
        const shade = 22 + Math.floor(rand() * 11);
        const warm = Math.floor(rand() * 5);
        ctx.fillStyle = `rgb(${shade + warm}, ${shade}, ${shade + 4})`;
        ctx.fillRect(x + 2, y + 2, ts - 4, ts - 4);

        // Subtle stone bevel highlight & shadow
        ctx.fillStyle = 'rgba(255, 240, 220, 0.03)';
        ctx.fillRect(x + 2, y + 2, ts - 4, 3);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
        ctx.fillRect(x + 2, y + ts - 5, ts - 4, 3);

        // Occasional cracks
        if (rand() < 0.26) {
          ctx.strokeStyle = 'rgba(6, 5, 8, 0.65)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          const cx = x + 10 + rand() * (ts - 20);
          const cy = y + 10 + rand() * (ts - 20);
          ctx.moveTo(cx, cy);
          const mx = cx + (rand() - 0.5) * 24;
          const my = cy + (rand() - 0.5) * 24;
          ctx.lineTo(mx, my);
          ctx.lineTo(mx + (rand() - 0.5) * 18, my + (rand() - 0.5) * 18);
          ctx.stroke();
        }

        // Occasional subtle pebbles or dusty moss specks
        if (rand() < 0.16) {
          ctx.fillStyle = rand() < 0.5 ? 'rgba(42, 48, 36, 0.28)' : 'rgba(62, 54, 48, 0.28)';
          ctx.beginPath();
          ctx.arc(x + 12 + rand() * (ts - 24), y + 12 + rand() * (ts - 24), 2 + rand() * 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Gothic central stone dais & faded paw-rune medallion
    const cx = this.width / 2;
    const cy = this.height / 2;

    ctx.save();
    ctx.strokeStyle = 'rgba(138, 108, 72, 0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 185, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(138, 108, 72, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 165, 0, Math.PI * 2);
    ctx.stroke();

    // Compass spokes
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 120, cy + Math.sin(a) * 120);
      ctx.lineTo(cx + Math.cos(a) * 185, cy + Math.sin(a) * 185);
      ctx.stroke();
    }

    // Subtle parodic Corgi Paw Crest in center floor
    ctx.fillStyle = 'rgba(148, 114, 74, 0.10)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 16, 36, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    const toes = [
      { dx: -36, dy: -16 },
      { dx: -13, dy: -32 },
      { dx: 13, dy: -32 },
      { dx: 36, dy: -16 },
    ];
    for (const toe of toes) {
      ctx.beginPath();
      ctx.ellipse(cx + toe.dx, cy + toe.dy, 12, 15, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Dungeon Perimeter Walls
    const wt = this.wallThickness;
    ctx.fillStyle = '#0d0b0f';
    ctx.fillRect(0, 0, this.width, wt);
    ctx.fillRect(0, this.height - wt, this.width, wt);
    ctx.fillRect(0, 0, wt, this.height);
    ctx.fillRect(this.width - wt, 0, wt, this.height);

    // Wall brick trim
    ctx.fillStyle = '#252029';
    ctx.fillRect(wt - 14, wt - 14, this.width - (wt - 14) * 2, 14);
    ctx.fillRect(wt - 14, this.height - wt, this.width - (wt - 14) * 2, 14);
    ctx.fillRect(wt - 14, wt - 14, 14, this.height - (wt - 14) * 2);
    ctx.fillRect(this.width - wt, wt - 14, 14, this.height - (wt - 14) * 2);

    // Inner iron-gold trim line
    ctx.strokeStyle = 'rgba(166, 130, 82, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(wt, wt, this.width - wt * 2, this.height - wt * 2);

    // Subtle floor drop shadow along walls
    const topGrad = ctx.createLinearGradient(0, wt, 0, wt + 42);
    topGrad.addColorStop(0, 'rgba(0,0,0,0.65)');
    topGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(wt, wt, this.width - wt * 2, 42);

    return off;
  }

  public resolveCircleCollision(x: number, y: number, radius: number): Vec2 {
    const wt = this.wallThickness;
    let rx = Math.max(wt + radius, Math.min(this.width - wt - radius, x));
    let ry = Math.max(wt + radius, Math.min(this.height - wt - radius, y));

    for (const p of this.pillars) {
      const closestX = Math.max(p.x, Math.min(rx, p.x + p.w));
      const closestY = Math.max(p.y, Math.min(ry, p.y + p.h));
      const dx = rx - closestX;
      const dy = ry - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq < radius * radius) {
        if (distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          rx += (dx / dist) * overlap;
          ry += (dy / dist) * overlap;
        } else {
          // Center inside pillar fallback: push out along nearest edge
          const leftDist = rx - p.x;
          const rightDist = p.x + p.w - rx;
          const topDist = ry - p.y;
          const bottomDist = p.y + p.h - ry;
          const minDist = Math.min(leftDist, rightDist, topDist, bottomDist);
          if (minDist === leftDist) rx = p.x - radius;
          else if (minDist === rightDist) rx = p.x + p.w + radius;
          else if (minDist === topDist) ry = p.y - radius;
          else ry = p.y + p.h + radius;
        }
      }
    }

    return { x: rx, y: ry };
  }

  public hitsObstacle(x: number, y: number, radius = 4): boolean {
    const wt = this.wallThickness;
    if (x - radius < wt || x + radius > this.width - wt || y - radius < wt || y + radius > this.height - wt) {
      return true;
    }
    for (const p of this.pillars) {
      const closestX = Math.max(p.x, Math.min(x, p.x + p.w));
      const closestY = Math.max(p.y, Math.min(y, p.y + p.h));
      const dx = x - closestX;
      const dy = y - closestY;
      if (dx * dx + dy * dy < radius * radius) {
        return true;
      }
    }
    return false;
  }

  public getSafeSpawnPoint(avoidX: number, avoidY: number, minDist = 260): Vec2 {
    const pad = this.wallThickness + 65;
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = pad + Math.random() * (this.width - pad * 2);
      const y = pad + Math.random() * (this.height - pad * 2);
      if (Math.hypot(x - avoidX, y - avoidY) < minDist) continue;
      if (this.hitsObstacle(x, y, 42)) continue;
      return { x, y };
    }
    return { x: this.width / 2, y: this.wallThickness + 120 };
  }

  public drawFloor(ctx: CanvasRenderingContext2D): void {
    ctx.drawImage(this.floorCanvas, 0, 0);
  }

  public drawPillarsAndTorches(ctx: CanvasRenderingContext2D, time: number): void {
    // Draw stone pillars with 2.5D top-down depth
    for (const p of this.pillars) {
      // Cast shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.roundRect(p.x + 10, p.y + 14, p.w, p.h, 8);
      ctx.fill();

      // Pillar lower shaft
      ctx.fillStyle = '#242029';
      ctx.beginPath();
      ctx.roundRect(p.x, p.y, p.w, p.h, 7);
      ctx.fill();

      // Pillar top cap (slightly raised visually)
      const capGrad = ctx.createLinearGradient(p.x, p.y - 12, p.x + p.w, p.y + p.h - 10);
      capGrad.addColorStop(0, '#3e3846');
      capGrad.addColorStop(1, '#29242f');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.roundRect(p.x + 3, p.y - 10, p.w - 6, p.h - 4, 6);
      ctx.fill();

      ctx.strokeStyle = 'rgba(180, 148, 102, 0.32)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Engraved gothic rune square on pillar cap
      ctx.strokeStyle = 'rgba(15, 12, 18, 0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x + 17, p.y + 6, p.w - 34, p.h - 36);

      // Subtle glowing rune center
      const pulse = 0.25 + 0.15 * Math.sin(time * 2.2 + p.x * 0.01);
      ctx.fillStyle = `rgba(218, 165, 92, ${pulse})`;
      ctx.beginPath();
      ctx.arc(p.x + p.w / 2, p.y + p.h / 2 - 12, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw flickering wall torches
    for (const torch of this.torches) {
      const flicker =
        0.88 +
        0.12 * Math.sin(time * 11 + torch.phase) +
        0.07 * Math.sin(time * 23 + torch.phase * 2.1);

      // Warm floor glow
      const glowRadius = 155 * flicker;
      const glow = ctx.createRadialGradient(torch.x, torch.y, 4, torch.x, torch.y, glowRadius);
      glow.addColorStop(0, 'rgba(255, 168, 66, 0.34)');
      glow.addColorStop(0.45, 'rgba(230, 102, 32, 0.12)');
      glow.addColorStop(1, 'rgba(230, 102, 32, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(torch.x, torch.y, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Iron sconce bracket
      ctx.fillStyle = '#3c3430';
      ctx.beginPath();
      ctx.arc(torch.x, torch.y, 8, 0, Math.PI * 2);
      ctx.fill();

      // Outer flame
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(
        torch.x + Math.sin(time * 15 + torch.phase) * 1.4,
        torch.y - 2,
        7.5 * flicker,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // Inner bright core
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(
        torch.x + Math.cos(time * 19 + torch.phase) * 1,
        torch.y - 2,
        3.8 * flicker,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  /**
   * Renders atmospheric dark vignette + warm dynamic halo centered on the Corgi in screen space.
   */
  public drawLightingAndVignette(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    corgiScreenX: number,
    corgiScreenY: number,
    time: number
  ): void {
    const pulse = 1 + 0.025 * Math.sin(time * 5.2);

    // Subtle warm lantern glow around the Corgi
    const haloRadius = 290 * pulse;
    const warmHalo = ctx.createRadialGradient(
      corgiScreenX,
      corgiScreenY,
      10,
      corgiScreenX,
      corgiScreenY,
      haloRadius
    );
    warmHalo.addColorStop(0, 'rgba(255, 206, 130, 0.13)');
    warmHalo.addColorStop(0.55, 'rgba(255, 164, 84, 0.04)');
    warmHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = warmHalo;
    ctx.fillRect(0, 0, viewW, viewH);

    // Dynamic dark dungeon vignette centered smoothly on the Corgi
    const maxDim = Math.max(viewW, viewH);
    const vignette = ctx.createRadialGradient(
      corgiScreenX,
      corgiScreenY,
      Math.min(viewW, viewH) * 0.24,
      corgiScreenX,
      corgiScreenY,
      maxDim * 0.78
    );
    vignette.addColorStop(0, 'rgba(6, 4, 10, 0)');
    vignette.addColorStop(0.62, 'rgba(8, 6, 12, 0.34)');
    vignette.addColorStop(1, 'rgba(4, 3, 7, 0.82)');

    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, viewW, viewH);
  }
}
