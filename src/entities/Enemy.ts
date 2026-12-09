import type { EnemyKind } from '../types';
import type { Arena } from '../systems/Arena';
import type { ProjectileManager } from './Projectile';

let enemySeq = 1;

export interface EnemyCallbacks {
  onMeleeHitPlayer: (damage: number, sourceX: number, sourceY: number) => void;
  onBossSummonSkeletons: (bossX: number, bossY: number) => void;
}

export class Enemy {
  public readonly id: number;
  public readonly kind: EnemyKind;
  public readonly name: string;

  public x: number;
  public y: number;
  public vx = 0;
  public vy = 0;
  public radius: number;

  public hp: number;
  public maxHp: number;
  public speed: number;
  public damage: number;
  public xpValue: number;

  public hitFlashTimer = 0;
  public stunTimer = 0;
  public attackTimer = 0;
  public animPhase = Math.random() * Math.PI * 2;
  public facingSign = 1;

  // Golem slam state
  private slamChargeTimer = 0;

  // Boss pattern cycling
  private bossPatternIndex = 0;
  private bossActionTimer = 2.0;
  private bossSpiralAngle = 0;

  constructor(kind: EnemyKind, x: number, y: number, waveScale = 1) {
    this.id = enemySeq++;
    this.kind = kind;
    this.x = x;
    this.y = y;

    switch (kind) {
      case 'skeleton':
        this.name = 'Squelette Chétif';
        this.radius = 15;
        this.maxHp = Math.round(42 * waveScale);
        this.speed = 138 + Math.random() * 22;
        this.damage = Math.round(10 * waveScale);
        this.xpValue = 12;
        this.attackTimer = 0.4;
        break;
      case 'cultist':
        this.name = 'Chat-Cultiste';
        this.radius = 17;
        this.maxHp = Math.round(64 * waveScale);
        this.speed = 104;
        this.damage = Math.round(13 * waveScale);
        this.xpValue = 20;
        this.attackTimer = 1.1 + Math.random() * 0.7;
        break;
      case 'golem':
        this.name = "Golem d'Os";
        this.radius = 29;
        this.maxHp = Math.round(230 * waveScale);
        this.speed = 66;
        this.damage = Math.round(28 * waveScale);
        this.xpValue = 48;
        this.attackTimer = 1.6;
        break;
      case 'boss':
        this.name = "L'Archi-Chat Nécromancien";
        this.radius = 38;
        this.maxHp = Math.round(1450 * waveScale);
        this.speed = 92;
        this.damage = Math.round(22 * waveScale);
        this.xpValue = 260;
        this.bossActionTimer = 2.1;
        break;
    }

    this.hp = this.maxHp;
  }

  public applyDamage(amount: number, knockX: number, knockY: number): boolean {
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.12;
    const resist = this.kind === 'boss' ? 0.12 : this.kind === 'golem' ? 0.3 : 1;
    this.vx += knockX * resist;
    this.vy += knockY * resist;
    return this.hp <= 0;
  }

  public update(
    dt: number,
    playerX: number,
    playerY: number,
    arena: Arena,
    projectiles: ProjectileManager,
    callbacks: EnemyCallbacks
  ): void {
    this.animPhase += dt * (this.kind === 'skeleton' ? 11 : 6);
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);

    const dx = playerX - this.x;
    const dy = playerY - this.y;
    const dist = Math.max(0.001, Math.hypot(dx, dy));
    const nx = dx / dist;
    const ny = dy / dist;
    this.facingSign = dx >= 0 ? 1 : -1;

    // Knockback damping
    const damp = Math.exp(-8 * dt);
    this.vx *= damp;
    this.vy *= damp;

    if (this.stunTimer <= 0) {
      if (this.kind === 'skeleton') {
        this.updateSkeleton(dt, nx, ny, dist, callbacks);
      } else if (this.kind === 'cultist') {
        this.updateCultist(dt, nx, ny, dist, projectiles);
      } else if (this.kind === 'golem') {
        this.updateGolem(dt, nx, ny, dist, projectiles);
      } else {
        this.updateBoss(dt, nx, ny, dist, playerX, playerY, arena, projectiles, callbacks);
      }
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    const resolved = arena.resolveCircleCollision(this.x, this.y, this.radius);
    this.x = resolved.x;
    this.y = resolved.y;
  }

  private updateSkeleton(
    dt: number,
    nx: number,
    ny: number,
    dist: number,
    callbacks: EnemyCallbacks
  ): void {
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    if (dist > this.radius + 16) {
      this.x += nx * this.speed * dt;
      this.y += ny * this.speed * dt;
    } else if (this.attackTimer <= 0) {
      callbacks.onMeleeHitPlayer(this.damage, this.x, this.y);
      this.attackTimer = 0.85;
    }
  }

  private updateCultist(
    dt: number,
    nx: number,
    ny: number,
    dist: number,
    projectiles: ProjectileManager
  ): void {
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    const idealMin = 240;
    const idealMax = 350;

    if (dist < idealMin) {
      // Kite away slightly
      this.x -= nx * this.speed * 0.78 * dt;
      this.y -= ny * this.speed * 0.78 * dt;
    } else if (dist > idealMax) {
      this.x += nx * this.speed * dt;
      this.y += ny * this.speed * dt;
    } else {
      // Subtle strafe
      const strafeDir = this.id % 2 === 0 ? 1 : -1;
      this.x += -ny * this.speed * 0.42 * strafeDir * dt;
      this.y += nx * this.speed * 0.42 * strafeDir * dt;
    }

    if (this.attackTimer <= 0 && dist < 560) {
      const angle = Math.atan2(ny, nx);
      projectiles.spawnShadowOrb(
        this.x + nx * 16,
        this.y + ny * 16,
        angle,
        255,
        this.damage
      );
      this.attackTimer = 2.0 + Math.random() * 0.45;
    }
  }

  private updateGolem(
    dt: number,
    nx: number,
    ny: number,
    dist: number,
    projectiles: ProjectileManager
  ): void {
    this.attackTimer = Math.max(0, this.attackTimer - dt);

    if (this.slamChargeTimer > 0) {
      this.slamChargeTimer = Math.max(0, this.slamChargeTimer - dt);
      return; // stands rooted while slamming!
    }

    if (dist > 82) {
      this.x += nx * this.speed * dt;
      this.y += ny * this.speed * dt;
    } else if (this.attackTimer <= 0) {
      // Stop and telegraph bright red ground slam
      const slamX = this.x + nx * 38;
      const slamY = this.y + ny * 38;
      projectiles.spawnTelegraphZone(slamX, slamY, 92, 1.05, this.damage, 'golem');
      this.slamChargeTimer = 1.05;
      this.attackTimer = 2.75;
    }
  }

  private updateBoss(
    dt: number,
    nx: number,
    ny: number,
    dist: number,
    playerX: number,
    playerY: number,
    arena: Arena,
    projectiles: ProjectileManager,
    callbacks: EnemyCallbacks
  ): void {
    // Smoothly orbit at mid-range
    if (dist > 340) {
      this.x += nx * this.speed * dt;
      this.y += ny * this.speed * dt;
    } else if (dist < 170) {
      this.x -= nx * this.speed * 0.65 * dt;
      this.y -= ny * this.speed * 0.65 * dt;
    } else {
      this.x += -ny * this.speed * 0.55 * dt;
      this.y += nx * this.speed * 0.55 * dt;
    }

    this.bossActionTimer -= dt;
    if (this.bossActionTimer > 0) return;

    const enraged = this.hp < this.maxHp * 0.5;
    const pattern = this.bossPatternIndex % 3;
    this.bossPatternIndex++;

    if (pattern === 0) {
      // Pattern 1: Ring of dark shadow orbs
      const count = enraged ? 14 : 10;
      this.bossSpiralAngle += 0.38;
      for (let i = 0; i < count; i++) {
        const a = this.bossSpiralAngle + (i * Math.PI * 2) / count;
        projectiles.spawnShadowOrb(
          this.x + Math.cos(a) * 32,
          this.y + Math.sin(a) * 32,
          a,
          enraged ? 265 : 230,
          this.damage
        );
      }
      this.bossActionTimer = enraged ? 2.1 : 2.6;
    } else if (pattern === 1) {
      // Pattern 2: Summon 3 skeletons via telegraphed violet portals
      callbacks.onBossSummonSkeletons(this.x, this.y);
      this.bossActionTimer = enraged ? 2.8 : 3.4;
    } else {
      // Pattern 3: Telegraphed necrotic ground explosion zones around player
      const zoneCount = enraged ? 5 : 3;
      for (let i = 0; i < zoneCount; i++) {
        const offsetR = i === 0 ? 15 : 85 + Math.random() * 90;
        const a = (i * Math.PI * 2) / Math.max(1, zoneCount - 1) + Math.random() * 0.5;
        const zx = Math.max(
          arena.wallThickness + 70,
          Math.min(arena.width - arena.wallThickness - 70, playerX + Math.cos(a) * offsetR)
        );
        const zy = Math.max(
          arena.wallThickness + 70,
          Math.min(arena.height - arena.wallThickness - 70, playerY + Math.sin(a) * offsetR)
        );
        projectiles.spawnTelegraphZone(zx, zy, 82, 1.15, Math.round(this.damage * 1.25), 'boss');
      }
      this.bossActionTimer = enraged ? 2.3 : 2.9;
    }
  }

  public draw(ctx: CanvasRenderingContext2D, time: number): void {
    const bob = Math.sin(this.animPhase) * (this.kind === 'golem' ? 1.8 : 2.6);
    const flash = this.hitFlashTimer > 0;

    ctx.save();
    ctx.translate(this.x, this.y);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, this.radius * 0.8, this.radius * 0.95, this.radius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, -Math.abs(bob));
    ctx.scale(this.facingSign, 1);

    if (this.kind === 'skeleton') {
      this.drawSkeleton(ctx, flash);
    } else if (this.kind === 'cultist') {
      this.drawCultist(ctx, flash, time);
    } else if (this.kind === 'golem') {
      this.drawGolem(ctx, flash);
    } else {
      this.drawBoss(ctx, flash, time);
    }

    ctx.restore();

    // Small overhead HP bar for damaged non-boss enemies
    if (this.kind !== 'boss' && this.hp < this.maxHp) {
      const barW = this.radius * 2.1;
      const barH = 5;
      const bx = -barW / 2;
      const by = -this.radius - 16;
      ctx.fillStyle = 'rgba(10, 8, 12, 0.85)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(bx, by, barW * (this.hp / this.maxHp), barH);
    }

    ctx.restore();
  }

  private drawSkeleton(ctx: CanvasRenderingContext2D, flash: boolean): void {
    const bone = flash ? '#ffffff' : '#e7e5e4';
    const shade = flash ? '#ffffff' : '#a8a29e';

    // Ribcage torso
    ctx.fillStyle = shade;
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-8, -2, 16, 15, 4);
    ctx.fill();
    ctx.stroke();

    // Rib lines
    ctx.strokeStyle = '#292524';
    ctx.beginPath();
    ctx.moveTo(-5, 3);
    ctx.lineTo(5, 3);
    ctx.moveTo(-5, 7);
    ctx.lineTo(5, 7);
    ctx.stroke();

    // Skull
    ctx.fillStyle = bone;
    ctx.strokeStyle = '#1c1917';
    ctx.beginPath();
    ctx.arc(0, -9, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eye sockets
    ctx.fillStyle = '#0c0a09';
    ctx.beginPath();
    ctx.arc(3.5, -10, 2.3, 0, Math.PI * 2);
    ctx.arc(-2.5, -10, 2, 0, Math.PI * 2);
    ctx.fill();

    // Tiny rusty dagger
    ctx.fillStyle = flash ? '#ffffff' : '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(9, 2);
    ctx.lineTo(22, -4);
    ctx.lineTo(12, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawCultist(ctx: CanvasRenderingContext2D, flash: boolean, time: number): void {
    const robe = flash ? '#ffffff' : '#31203d';
    const trim = flash ? '#ffffff' : '#7e22ce';

    // Dark hooded cloak
    ctx.fillStyle = robe;
    ctx.strokeStyle = '#120a18';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-13, 15);
    ctx.lineTo(-9, -8);
    ctx.quadraticCurveTo(0, -19, 10, -8);
    ctx.lineTo(14, 15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pointy cat ears poking through the hood!
    ctx.fillStyle = robe;
    ctx.beginPath();
    ctx.moveTo(-8, -11);
    ctx.lineTo(-11, -22);
    ctx.lineTo(-2, -15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(2, -15);
    ctx.lineTo(9, -22);
    ctx.lineTo(10, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Shadowed hood face
    ctx.fillStyle = '#0b0610';
    ctx.beginPath();
    ctx.ellipse(2, -6, 7.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glowing feline slit eyes
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.ellipse(-0.5, -6.5, 2, 1.3, 0.2, 0, Math.PI * 2);
    ctx.ellipse(5, -6.5, 2, 1.3, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // Cultist staff with glowing dark orb
    ctx.strokeStyle = '#57534e';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(12, 14);
    ctx.lineTo(16, -12);
    ctx.stroke();

    const orbPulse = 4.5 + Math.sin(time * 8) * 1.1;
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.arc(16, -14, orbPulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5d0fe';
    ctx.beginPath();
    ctx.arc(16, -14, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawGolem(ctx: CanvasRenderingContext2D, flash: boolean): void {
    const bone = flash ? '#ffffff' : '#d6d3d1';
    const darkBone = flash ? '#ffffff' : '#78716c';
    const glow = this.slamChargeTimer > 0 ? '#ef4444' : '#fb923c';

    // Massive hulking torso
    ctx.fillStyle = darkBone;
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-24, -18, 48, 38, 12);
    ctx.fill();
    ctx.stroke();

    // Heavy armored bone shoulders
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.arc(-22, -8, 13, 0, Math.PI * 2);
    ctx.arc(22, -8, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing furnace core in ribcage
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 2, 8, 0, Math.PI * 2);
    ctx.fill();

    // Heavy skull
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.roundRect(-12, -30, 24, 20, 7);
    ctx.fill();
    ctx.stroke();

    // Angry glowing eyes
    ctx.fillStyle = glow;
    ctx.fillRect(-7, -23, 5, 3.5);
    ctx.fillRect(3, -23, 5, 3.5);

    // Massive bone club fist
    const raise = this.slamChargeTimer > 0 ? -18 : 0;
    ctx.fillStyle = bone;
    ctx.beginPath();
    ctx.roundRect(22, -4 + raise, 14, 22, 6);
    ctx.fill();
    ctx.stroke();
  }

  private drawBoss(ctx: CanvasRenderingContext2D, flash: boolean, time: number): void {
    const cloak = flash ? '#ffffff' : '#1e102b';
    const trim = flash ? '#ffffff' : '#d97706';
    const aura = ctx.createRadialGradient(0, 0, 12, 0, 0, 62);
    aura.addColorStop(0, 'rgba(192, 38, 211, 0.34)');
    aura.addColorStop(1, 'rgba(192, 38, 211, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();

    // Royal tattered Necromancer Cloak
    ctx.fillStyle = cloak;
    ctx.strokeStyle = trim;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-30, 30);
    ctx.lineTo(-22, -16);
    ctx.quadraticCurveTo(0, -30, 22, -16);
    ctx.lineTo(30, 30);
    ctx.lineTo(15, 22);
    ctx.lineTo(0, 32);
    ctx.lineTo(-15, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crimson mantle
    ctx.fillStyle = flash ? '#ffffff' : '#7f1d1d';
    ctx.beginPath();
    ctx.ellipse(0, -6, 22, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Archi-Cat Head
    ctx.fillStyle = flash ? '#ffffff' : '#27272a';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -22, 16, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tall Regal Cat Ears
    ctx.beginPath();
    ctx.moveTo(-14, -28);
    ctx.lineTo(-18, -46);
    ctx.lineTo(-4, -33);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(4, -33);
    ctx.lineTo(18, -46);
    ctx.lineTo(14, -28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Golden Necromancer Crown between ears
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(-9, -34);
    ctx.lineTo(-7, -46);
    ctx.lineTo(-2, -39);
    ctx.lineTo(0, -50);
    ctx.lineTo(2, -39);
    ctx.lineTo(7, -46);
    ctx.lineTo(9, -34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Menacing glowing magenta eyes
    ctx.fillStyle = '#f0abfc';
    ctx.beginPath();
    ctx.ellipse(-5.5, -22, 4, 2.3, 0.25, 0, Math.PI * 2);
    ctx.ellipse(5.5, -22, 4, 2.3, -0.25, 0, Math.PI * 2);
    ctx.fill();

    // Whiskers
    ctx.strokeStyle = '#a1a1aa';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-12, -18);
    ctx.lineTo(-24, -19);
    ctx.moveTo(-12, -15);
    ctx.lineTo(-23, -13);
    ctx.moveTo(12, -18);
    ctx.lineTo(24, -19);
    ctx.moveTo(12, -15);
    ctx.lineTo(23, -13);
    ctx.stroke();

    // Floating Necrotic Staff
    const staffBob = Math.sin(time * 5) * 4;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(28, 22 + staffBob);
    ctx.lineTo(31, -28 + staffBob);
    ctx.stroke();

    ctx.fillStyle = '#d946ef';
    ctx.beginPath();
    ctx.arc(31, -33 + staffBob, 9 + Math.sin(time * 9) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fae8ff';
    ctx.beginPath();
    ctx.arc(31, -33 + staffBob, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
}
