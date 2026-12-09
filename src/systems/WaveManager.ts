import type { EnemyKind } from '../types';
import type { Arena } from './Arena';
import { Enemy } from '../entities/Enemy';

export interface SpawnPortal {
  x: number;
  y: number;
  kind: EnemyKind;
  waveScale: number;
  elapsed: number;
  duration: number;
}

interface PendingSpawn {
  delay: number;
  kind: EnemyKind;
  waveScale: number;
}

export class WaveManager {
  public wave = 1;
  public endlessMode = false;
  public portals: SpawnPortal[] = [];
  private queue: PendingSpawn[] = [];
  public waveBannerTimer = 0;
  public waveBannerText = '';
  public waveTransitionTimer = 0;

  public reset(): void {
    this.wave = 1;
    this.endlessMode = false;
    this.portals = [];
    this.queue = [];
    this.waveBannerTimer = 0;
    this.waveTransitionTimer = 0;
  }

  public startWave(waveNum: number): void {
    this.wave = waveNum;
    this.queue = [];
    this.portals = [];
    this.waveTransitionTimer = 0;

    const waveScale = 1 + (waveNum - 1) * 0.22;

    if (waveNum === 1) {
      this.waveBannerText = 'Vague 1 — Éveil des Ossements';
      this.enqueueGroup('skeleton', 10, 0.55, waveScale);
      this.enqueueGroup('cultist', 2, 1.4, waveScale, 4.5);
    } else if (waveNum === 2) {
      this.waveBannerText = 'Vague 2 — Le Culte Félin';
      this.enqueueGroup('skeleton', 12, 0.45, waveScale);
      this.enqueueGroup('cultist', 6, 1.0, waveScale, 2.0);
    } else if (waveNum === 3) {
      this.waveBannerText = "Vague 3 — Garde d'Ossements";
      this.enqueueGroup('skeleton', 13, 0.42, waveScale);
      this.enqueueGroup('cultist', 6, 0.95, waveScale, 1.8);
      this.enqueueGroup('golem', 2, 2.6, waveScale, 3.2);
    } else if (waveNum === 4) {
      this.waveBannerText = 'Vague 4 — Marée Nécrotique';
      this.enqueueGroup('skeleton', 16, 0.36, waveScale);
      this.enqueueGroup('cultist', 8, 0.85, waveScale, 1.4);
      this.enqueueGroup('golem', 3, 2.2, waveScale, 2.8);
    } else if (waveNum === 5) {
      this.waveBannerText = "Vague 5 — L'Archi-Chat Nécromancien";
      this.queue.push({ delay: 0.6, kind: 'boss', waveScale: 1.0 });
      this.enqueueGroup('skeleton', 4, 0.7, 1.15, 2.5);
    } else {
      // Endless Mode (Wave 6+)
      const endlessIdx = waveNum - 5;
      const eScale = 1.65 + endlessIdx * 0.32;
      this.waveBannerText = `Mode Infini — Vague ${waveNum}`;
      this.enqueueGroup('skeleton', 14 + endlessIdx * 3, 0.32, eScale);
      this.enqueueGroup('cultist', 6 + endlessIdx * 2, 0.72, eScale, 1.2);
      this.enqueueGroup('golem', 2 + Math.floor(endlessIdx * 0.9), 2.0, eScale, 2.5);
      if (waveNum % 3 === 0) {
        this.queue.push({ delay: 3.0, kind: 'boss', waveScale: 1.15 + endlessIdx * 0.25 });
      }
    }

    this.queue.sort((a, b) => a.delay - b.delay);
    this.waveBannerTimer = 2.8;
  }

  private enqueueGroup(
    kind: EnemyKind,
    count: number,
    spacing: number,
    waveScale: number,
    startOffset = 0.4
  ): void {
    for (let i = 0; i < count; i++) {
      this.queue.push({
        delay: startOffset + i * spacing,
        kind,
        waveScale,
      });
    }
  }

  public spawnPortalAt(x: number, y: number, kind: EnemyKind, waveScale: number): void {
    this.portals.push({
      x,
      y,
      kind,
      waveScale,
      elapsed: 0,
      duration: 1.0, // 1 second telegraph before enemy materializes!
    });
  }

  public getRemainingCount(activeEnemies: number): number {
    return activeEnemies + this.portals.length + this.queue.length;
  }

  public update(
    dt: number,
    playerX: number,
    playerY: number,
    arena: Arena,
    enemies: Enemy[],
    onSpawned?: (enemy: Enemy) => void
  ): { waveCleared: boolean } {
    this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dt);

    // Advance spawn queue
    for (let i = this.queue.length - 1; i >= 0; i--) {
      this.queue[i].delay -= dt;
      if (this.queue[i].delay <= 0) {
        const next = this.queue.splice(i, 1)[0];
        const pos =
          next.kind === 'boss'
            ? arena.getSafeSpawnPoint(playerX, playerY, 360)
            : arena.getSafeSpawnPoint(playerX, playerY, 240);
        this.spawnPortalAt(pos.x, pos.y, next.kind, next.waveScale);
      }
    }

    // Advance active violet portals (1s telegraph)
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const p = this.portals[i];
      p.elapsed += dt;
      if (p.elapsed >= p.duration) {
        const spawned = new Enemy(p.kind, p.x, p.y, p.waveScale);
        enemies.push(spawned);
        onSpawned?.(spawned);
        this.portals.splice(i, 1);
      }
    }

    const waveCleared =
      this.queue.length === 0 && this.portals.length === 0 && enemies.length === 0;
    return { waveCleared };
  }

  public drawPortals(ctx: CanvasRenderingContext2D, time: number): void {
    for (const p of this.portals) {
      const progress = Math.min(1, p.elapsed / p.duration);
      const maxR = p.kind === 'boss' ? 54 : p.kind === 'golem' ? 38 : 26;
      const r = maxR * (0.35 + 0.65 * progress);

      ctx.save();
      ctx.translate(p.x, p.y);

      // Swirling violet ground glow
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 1.45);
      grad.addColorStop(0, 'rgba(232, 121, 249, 0.85)');
      grad.addColorStop(0.5, 'rgba(147, 51, 234, 0.55)');
      grad.addColorStop(1, 'rgba(88, 28, 135, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.45, r * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rotating arcane rune circle
      ctx.rotate(time * 4.2);
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#f5d0fe';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r * 0.35), Math.sin(a) * (r * 0.35));
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.stroke();
      }

      ctx.restore();
    }
  }
}
