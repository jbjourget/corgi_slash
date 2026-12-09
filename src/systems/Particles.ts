export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  drag: number;
  shape: 'circle' | 'square' | 'shard';
  rotation: number;
  vRot: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  fontSize: number;
  life: number;
  maxLife: number;
  isCrit: boolean;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  lineWidth: number;
  life: number;
  maxLife: number;
}

export interface SlashEffect {
  x: number;
  y: number;
  angle: number;
  arc: number;
  radius: number;
  swingDir: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface LightningArc {
  points: Array<{ x: number; y: number }>;
  life: number;
  maxLife: number;
}

export interface XpGem {
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  bobPhase: number;
}

export class ParticleSystem {
  public particles: Particle[] = [];
  public texts: FloatingText[] = [];
  public rings: ShockwaveRing[] = [];
  public slashes: SlashEffect[] = [];
  public lightning: LightningArc[] = [];
  public xpGems: XpGem[] = [];

  public clear(): void {
    this.particles = [];
    this.texts = [];
    this.rings = [];
    this.slashes = [];
    this.lightning = [];
    this.xpGems = [];
  }

  public emitBurst(
    x: number,
    y: number,
    count: number,
    color: string,
    speedMin = 40,
    speedMax = 180,
    sizeMin = 2.5,
    sizeMax = 6,
    life = 0.45,
    shape: Particle['shape'] = 'circle'
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        color,
        alpha: 1,
        life,
        maxLife: life * (0.75 + Math.random() * 0.5),
        drag: 4.5,
        shape,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 12,
      });
    }
  }

  public emitDirectional(
    x: number,
    y: number,
    dirAngle: number,
    spread: number,
    count: number,
    color: string,
    speedMin = 90,
    speedMax = 260,
    shape: Particle['shape'] = 'shard'
  ): void {
    for (let i = 0; i < count; i++) {
      const a = dirAngle + (Math.random() - 0.5) * spread;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = 0.28 + Math.random() * 0.25;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 3 + Math.random() * 4.5,
        color,
        alpha: 1,
        life: maxLife,
        maxLife,
        drag: 5.5,
        shape,
        rotation: a,
        vRot: (Math.random() - 0.5) * 14,
      });
    }
  }

  public addFloatingText(
    x: number,
    y: number,
    text: string,
    color = '#ffffff',
    fontSize = 18,
    isCrit = false
  ): void {
    this.texts.push({
      x: x + (Math.random() - 0.5) * 20,
      y: y - 10,
      vy: isCrit ? -78 : -54,
      text,
      color,
      fontSize,
      life: isCrit ? 0.9 : 0.68,
      maxLife: isCrit ? 0.9 : 0.68,
      isCrit,
    });
  }

  public addRing(
    x: number,
    y: number,
    maxRadius: number,
    color: string,
    lineWidth = 6,
    duration = 0.38
  ): void {
    this.rings.push({
      x,
      y,
      radius: 14,
      maxRadius,
      color,
      lineWidth,
      life: duration,
      maxLife: duration,
    });
  }

  public addSlash(
    x: number,
    y: number,
    angle: number,
    arc: number,
    radius: number,
    swingDir: number,
    color = '#f8fafc'
  ): void {
    this.slashes.push({
      x,
      y,
      angle,
      arc,
      radius,
      swingDir,
      color,
      life: 0.19,
      maxLife: 0.19,
    });
  }

  public addLightning(x1: number, y1: number, x2: number, y2: number): void {
    const segments = 6;
    const points: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
    for (let i = 1; i < segments; i++) {
      const t = i / segments;
      const jitter = 18;
      points.push({
        x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
        y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
      });
    }
    points.push({ x: x2, y: y2 });
    this.lightning.push({ points, life: 0.22, maxLife: 0.22 });
  }

  public spawnXpGems(x: number, y: number, totalXp: number): void {
    const count = totalXp >= 60 ? 5 : totalXp >= 25 ? 3 : 1;
    const perGem = Math.max(1, Math.round(totalXp / count));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 75;
      this.xpGems.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        value: perGem,
        bobPhase: Math.random() * Math.PI * 2,
      });
    }
  }

  public update(
    dt: number,
    playerX: number,
    playerY: number,
    pickupRadius: number,
    onCollectXp: (amount: number) => void
  ): void {
    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;
      p.alpha = Math.max(0, p.life / p.maxLife);
    }

    // Floating damage texts
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.texts.splice(i, 1);
        continue;
      }
      t.y += t.vy * dt;
      t.vy *= Math.exp(-2.6 * dt);
    }

    // Shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - progress, 3);
      r.radius = 14 + (r.maxRadius - 14) * eased;
    }

    // Slash arcs
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.slashes.splice(i, 1);
      }
    }

    // Lightning
    for (let i = this.lightning.length - 1; i >= 0; i--) {
      const l = this.lightning[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.lightning.splice(i, 1);
      }
    }

    // XP Gems magnetic pull
    for (let i = this.xpGems.length - 1; i >= 0; i--) {
      const g = this.xpGems[i];
      g.bobPhase += dt * 5;
      const dx = playerX - g.x;
      const dy = playerY - g.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 24) {
        onCollectXp(g.value);
        this.xpGems.splice(i, 1);
        continue;
      }

      if (dist < pickupRadius) {
        const pull = 560 * (1 - dist / (pickupRadius * 1.15)) + 260;
        g.vx += (dx / dist) * pull * dt * 5.2;
        g.vy += (dy / dist) * pull * dt * 5.2;
        const speed = Math.hypot(g.vx, g.vy);
        if (speed > 560) {
          g.vx = (g.vx / speed) * 560;
          g.vy = (g.vy / speed) * 560;
        }
      } else {
        const damp = Math.exp(-5 * dt);
        g.vx *= damp;
        g.vy *= damp;
      }

      g.x += g.vx * dt;
      g.y += g.vy * dt;
    }
  }

  public drawGroundLayer(ctx: CanvasRenderingContext2D): void {
    // XP Gems
    for (const g of this.xpGems) {
      const bob = Math.sin(g.bobPhase) * 2.5;
      // Glow
      ctx.fillStyle = 'rgba(52, 211, 153, 0.25)';
      ctx.beginPath();
      ctx.arc(g.x, g.y + bob, 11, 0, Math.PI * 2);
      ctx.fill();

      // Diamond crystal
      ctx.save();
      ctx.translate(g.x, g.y + bob);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 6.5);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#d1fae5';
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(2.4, -0.5);
      ctx.lineTo(0, 1.5);
      ctx.lineTo(-2.4, -0.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Shockwave rings
    for (const r of this.rings) {
      const alpha = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * alpha;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  public drawTopLayer(ctx: CanvasRenderingContext2D): void {
    // Sword slash trails
    for (const s of this.slashes) {
      const t = s.life / s.maxLife;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.globalAlpha = t * 0.85;
      const start = s.angle - s.arc / 2;
      const end = s.angle + s.arc / 2;

      // Outer glowing sweep
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 18 * t;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, s.radius * 0.84, start, end);
      ctx.stroke();

      // Inner razor edge
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5 * t;
      ctx.beginPath();
      ctx.arc(0, 0, s.radius * 0.94, start, end);
      ctx.stroke();
      ctx.restore();
    }

    // Lightning chains
    for (const l of this.lightning) {
      const alpha = l.life / l.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 5;
      ctx.beginPath();
      l.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      ctx.strokeStyle = '#f0f9ff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'square') {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      } else {
        // Bone/spark shard
        ctx.fillRect(-p.size, -p.size * 0.32, p.size * 2, p.size * 0.64);
      }
      ctx.restore();
    }

    // Floating Damage Numbers
    for (const t of this.texts) {
      const ratio = Math.max(0, t.life / t.maxLife);
      const scale = t.isCrit ? 1 + Math.sin((1 - ratio) * Math.PI) * 0.26 : 1;
      ctx.save();
      ctx.globalAlpha = Math.min(1, ratio * 1.45);
      ctx.translate(t.x, t.y);
      ctx.scale(scale, scale);
      ctx.font = `800 ${t.fontSize}px 'Cinzel', 'Inter', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = t.isCrit ? 4.5 : 3.2;
      ctx.strokeStyle = 'rgba(10, 8, 14, 0.92)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }
}
