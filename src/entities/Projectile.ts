import type { Arena } from '../systems/Arena';
import type { ParticleSystem } from '../systems/Particles';

export interface Projectile {
  id: number;
  owner: 'player' | 'enemy';
  kind: 'spectral_bone' | 'shadow_orb';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  isCrit: boolean;
  life: number;
  maxLife: number;
  rotation: number;
  pierce: boolean;
  hitIds: Set<number>;
}

export interface TelegraphedZone {
  id: number;
  x: number;
  y: number;
  radius: number;
  elapsed: number;
  duration: number;
  damage: number;
  color: string;
  source: 'golem' | 'boss';
  detonated: boolean;
}

let projSeq = 1;
let zoneSeq = 1;

export class ProjectileManager {
  public projectiles: Projectile[] = [];
  public zones: TelegraphedZone[] = [];

  public clear(): void {
    this.projectiles = [];
    this.zones = [];
  }

  public spawnSpectralBone(
    x: number,
    y: number,
    angle: number,
    damage: number,
    isCrit: boolean
  ): void {
    const speed = 640;
    this.projectiles.push({
      id: projSeq++,
      owner: 'player',
      kind: 'spectral_bone',
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 16,
      damage,
      isCrit,
      life: 1.45,
      maxLife: 1.45,
      rotation: angle,
      pierce: true,
      hitIds: new Set<number>(),
    });
  }

  public spawnShadowOrb(
    x: number,
    y: number,
    angle: number,
    speed: number,
    damage: number
  ): void {
    this.projectiles.push({
      id: projSeq++,
      owner: 'enemy',
      kind: 'shadow_orb',
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 9,
      damage,
      isCrit: false,
      life: 3.4,
      maxLife: 3.4,
      rotation: angle,
      pierce: false,
      hitIds: new Set<number>(),
    });
  }

  public spawnTelegraphZone(
    x: number,
    y: number,
    radius: number,
    duration: number,
    damage: number,
    source: 'golem' | 'boss'
  ): void {
    this.zones.push({
      id: zoneSeq++,
      x,
      y,
      radius,
      elapsed: 0,
      duration,
      damage,
      color: source === 'golem' ? '#ef4444' : '#c026d3',
      source,
      detonated: false,
    });
  }

  public update(
    dt: number,
    arena: Arena,
    particles: ParticleSystem,
    onZoneDetonate: (zone: TelegraphedZone) => void
  ): void {
    // Update projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.kind === 'spectral_bone') {
        p.rotation += dt * 15;
        if (Math.random() < 0.7) {
          particles.emitBurst(
            p.x + (Math.random() - 0.5) * 8,
            p.y + (Math.random() - 0.5) * 8,
            1,
            Math.random() < 0.55 ? '#fb923c' : '#38bdf8',
            15,
            55,
            2.5,
            5,
            0.24
          );
        }
      } else if (Math.random() < 0.35) {
        particles.emitBurst(p.x, p.y, 1, '#a855f7', 5, 25, 2, 4, 0.2);
      }

      // Blocked by arena walls or stone pillars
      if (arena.hitsObstacle(p.x, p.y, p.radius * 0.65)) {
        particles.emitBurst(
          p.x,
          p.y,
          p.kind === 'spectral_bone' ? 12 : 7,
          p.kind === 'spectral_bone' ? '#fb923c' : '#a855f7',
          40,
          150,
          2,
          5,
          0.32
        );
        this.projectiles.splice(i, 1);
      }
    }

    // Update telegraphed AoE ground zones
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.elapsed += dt;
      if (z.elapsed >= z.duration) {
        z.detonated = true;
        onZoneDetonate(z);
        this.zones.splice(i, 1);
      }
    }
  }

  public drawZones(ctx: CanvasRenderingContext2D): void {
    for (const z of this.zones) {
      const progress = Math.min(1, z.elapsed / z.duration);
      ctx.save();

      // Base warning circle
      ctx.fillStyle = z.source === 'golem' ? 'rgba(239, 68, 68, 0.14)' : 'rgba(192, 38, 211, 0.16)';
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.fill();

      // Expanding fill indicator showing exact detonation timing
      ctx.fillStyle = z.source === 'golem' ? 'rgba(239, 68, 68, 0.32)' : 'rgba(217, 70, 239, 0.34)';
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * progress, 0, Math.PI * 2);
      ctx.fill();

      // Crisp outer ring
      ctx.strokeStyle = z.color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Inner pulsing warning core right before detonation
      if (progress > 0.75) {
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius * progress, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  public drawProjectiles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);

      if (p.kind === 'spectral_bone') {
        // Fiery spectral aura
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
        glow.addColorStop(0, 'rgba(254, 240, 138, 0.85)');
        glow.addColorStop(0.45, 'rgba(249, 115, 22, 0.55)');
        glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        ctx.fill();

        // Spinning procedural bone silhouette
        ctx.rotate(p.rotation);
        ctx.fillStyle = '#fffbeb';
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 2;

        ctx.beginPath();
        ctx.roundRect(-13, -3.5, 26, 7, 3);
        ctx.fill();
        ctx.stroke();

        // Bone knobs at both ends
        const knobs = [
          [-13, -4],
          [-13, 4],
          [13, -4],
          [13, 4],
        ];
        for (const [kx, ky] of knobs) {
          ctx.beginPath();
          ctx.arc(kx, ky, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // Enemy dark shadow orb
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 18);
        glow.addColorStop(0, 'rgba(240, 171, 252, 0.95)');
        glow.addColorStop(0.45, 'rgba(147, 51, 234, 0.7)');
        glow.addColorStop(1, 'rgba(88, 28, 135, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#2e1065';
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fae8ff';
        ctx.beginPath();
        ctx.arc(-2, -2, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }
}
