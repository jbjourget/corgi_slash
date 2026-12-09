import {
  RARITY_META,
  type EquipmentItem,
  type PlayerComputedStats,
  type Vec2,
} from '../types';
import { createStarterCollar, createStarterSword } from '../systems/LootSystem';
import type { Arena } from '../systems/Arena';
import type { ParticleSystem } from '../systems/Particles';

interface DashGhost {
  x: number;
  y: number;
  facing: number;
  life: number;
}

export class Corgi {
  public x = 1000;
  public y = 720;
  public radius = 19;

  public hp = 120;
  public maxHp = 120;
  public xp = 0;
  public xpToNext = 60;
  public level = 1;

  public aimAngle = 0;
  public moveDir: Vec2 = { x: 0, y: 0 };
  public walkCycle = 0;
  public isMoving = false;
  public facingSign = 1; // 1 = right, -1 = left

  // Equipment & inventory
  public equippedSword: EquipmentItem = createStarterSword();
  public equippedCollar: EquipmentItem = createStarterCollar();
  public inventory: EquipmentItem[] = [];
  public passives = new Map<string, number>();

  // Skill cooldowns (seconds remaining)
  public attackCooldown = 0;
  public zoomiesCooldown = 0;
  public barkCooldown = 0;
  public boneCooldown = 0;

  // Base cooldowns
  public readonly baseZoomiesCd = 2.0;
  public readonly baseBarkCd = 5.0;
  public readonly baseBoneCd = 4.0;

  // Active combat / animation state
  public dashTimer = 0;
  public dashDir: Vec2 = { x: 1, y: 0 };
  public invulnTimer = 0;
  public hurtFlashTimer = 0;
  public swingAnimTimer = 0;
  public swingDir = 1; // alternates +1 / -1 for snappy slash feel
  public barkEchoTimer = 0; // legendary echo bark

  private ghosts: DashGhost[] = [];

  public reset(startX: number, startY: number): void {
    this.x = startX;
    this.y = startY;
    this.equippedSword = createStarterSword();
    this.equippedCollar = createStarterCollar();
    this.inventory = [];
    this.passives.clear();

    this.level = 1;
    this.xp = 0;
    this.xpToNext = 60;

    const stats = this.getStats();
    this.maxHp = stats.maxHp;
    this.hp = this.maxHp;

    this.attackCooldown = 0;
    this.zoomiesCooldown = 0;
    this.barkCooldown = 0;
    this.boneCooldown = 0;
    this.dashTimer = 0;
    this.invulnTimer = 0;
    this.hurtFlashTimer = 0;
    this.swingAnimTimer = 0;
    this.barkEchoTimer = 0;
    this.ghosts = [];
  }

  public getPassiveStacks(id: string): number {
    return this.passives.get(id) ?? 0;
  }

  public addPassive(id: string): void {
    const prevMax = this.getStats().maxHp;
    this.passives.set(id, this.getPassiveStacks(id) + 1);
    const nextMax = this.getStats().maxHp;
    this.maxHp = nextMax;
    if (nextMax > prevMax) {
      this.hp = Math.min(this.maxHp, this.hp + (nextMax - prevMax));
    }
    if (id === 'cerberus_heart') {
      this.heal(40);
    }
  }

  public equipItem(item: EquipmentItem): EquipmentItem {
    const prevMax = this.getStats().maxHp;
    let previous: EquipmentItem;
    if (item.slot === 'sword') {
      previous = this.equippedSword;
      this.equippedSword = item;
    } else {
      previous = this.equippedCollar;
      this.equippedCollar = item;
    }
    const nextMax = this.getStats().maxHp;
    this.maxHp = nextMax;
    if (nextMax > prevMax) {
      this.hp += nextMax - prevMax;
    }
    this.hp = Math.min(this.hp, this.maxHp);
    return previous;
  }

  public getStats(): PlayerComputedStats {
    const sw = this.equippedSword.swordStats!;
    const col = this.equippedCollar.collarStats!;

    const vampStacks = this.getPassiveStacks('vampiric_fangs');
    const colossalStacks = this.getPassiveStacks('colossal_sword');
    const furyStacks = this.getPassiveStacks('corgi_fury');
    const lightningStacks = this.getPassiveStacks('crit_lightning');
    const frenzyStacks = this.getPassiveStacks('canine_frenzy');
    const windStacks = this.getPassiveStacks('wind_paws');
    const heartStacks = this.getPassiveStacks('cerberus_heart');
    const barkStacks = this.getPassiveStacks('seismic_bark');
    const boneStacks = this.getPassiveStacks('blazing_bone');
    const furStacks = this.getPassiveStacks('runic_fur');

    const maxHp = Math.round(100 + col.maxHp + (this.level - 1) * 10 + heartStacks * 35);
    const damage = Math.round(sw.damage * (1 + (this.level - 1) * 0.06));
    const attackSpeed = sw.attackSpeed * (1 + frenzyStacks * 0.22);
    const range = Math.round(sw.range * (1 + colossalStacks * 0.25));
    const cleaveArc = Math.min(Math.PI * 1.15, Math.PI * (0.68 + colossalStacks * 0.08));
    const moveSpeed = (258 + col.moveSpeed) * (1 + windStacks * 0.14);
    const critChance = Math.min(0.85, 0.08 + col.critChance + furyStacks * 0.15);
    const critMultiplier = 1.85 + furyStacks * 0.25;
    const cooldownReduction = Math.min(0.55, col.cooldownReduction + furStacks * 0.1);
    const damageReduction = Math.min(0.5, furStacks * 0.12);

    const legendaryExtraBones = this.equippedSword.legendaryId === 'triple_bone' ? 2 : 0;

    return {
      damage,
      attackSpeed,
      range,
      cleaveArc,
      maxHp,
      moveSpeed,
      critChance,
      critMultiplier,
      cooldownReduction,
      lifesteal: vampStacks * 0.05,
      damageReduction,
      pickupRadius: 138,
      barkMultiplier: 1 + barkStacks * 0.35,
      boneMultiplier: 1 + boneStacks * 0.35,
      extraBones: boneStacks + legendaryExtraBones,
      lightningOnCrit: lightningStacks,
      zoomiesCdr: Math.min(0.55, windStacks * 0.15),
    };
  }

  public getEffectiveZoomiesCd(): number {
    const s = this.getStats();
    return this.baseZoomiesCd * (1 - s.cooldownReduction) * (1 - s.zoomiesCdr);
  }

  public getEffectiveBarkCd(): number {
    return this.baseBarkCd * (1 - this.getStats().cooldownReduction);
  }

  public getEffectiveBoneCd(): number {
    return this.baseBoneCd * (1 - this.getStats().cooldownReduction);
  }

  public getAttackInterval(): number {
    return 0.42 / Math.max(0.4, this.getStats().attackSpeed);
  }

  public heal(amount: number): number {
    if (amount <= 0) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  public takeDamage(rawAmount: number): number {
    if (this.invulnTimer > 0) return 0;
    const stats = this.getStats();
    const dmg = Math.max(1, Math.round(rawAmount * (1 - stats.damageReduction)));
    this.hp = Math.max(0, this.hp - dmg);
    this.invulnTimer = 0.42;
    this.hurtFlashTimer = 0.2;
    return dmg;
  }

  public gainXp(amount: number): boolean {
    this.xp += amount;
    if (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level += 1;
      this.xpToNext = Math.round(60 * Math.pow(1.36, this.level - 1));
      const newMax = this.getStats().maxHp;
      this.maxHp = newMax;
      this.heal(Math.round(this.maxHp * 0.25));
      return true;
    }
    return false;
  }

  public startZoomies(moveVec: Vec2): boolean {
    if (this.zoomiesCooldown > 0 || this.dashTimer > 0) return false;
    const len = Math.hypot(moveVec.x, moveVec.y);
    if (len > 0.1) {
      this.dashDir = { x: moveVec.x / len, y: moveVec.y / len };
    } else {
      this.dashDir = { x: Math.cos(this.aimAngle), y: Math.sin(this.aimAngle) };
    }
    this.dashTimer = 0.22;
    this.invulnTimer = Math.max(this.invulnTimer, 0.3);
    this.zoomiesCooldown = this.getEffectiveZoomiesCd();
    return true;
  }

  public update(
    dt: number,
    moveVec: Vec2,
    mouseWorld: Vec2,
    arena: Arena,
    particles: ParticleSystem
  ): void {
    const stats = this.getStats();
    this.maxHp = stats.maxHp;

    this.aimAngle = Math.atan2(mouseWorld.y - this.y, mouseWorld.x - this.x);
    if (Math.cos(this.aimAngle) < -0.05) this.facingSign = -1;
    else if (Math.cos(this.aimAngle) > 0.05) this.facingSign = 1;

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.zoomiesCooldown = Math.max(0, this.zoomiesCooldown - dt);
    this.barkCooldown = Math.max(0, this.barkCooldown - dt);
    this.boneCooldown = Math.max(0, this.boneCooldown - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);
    this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);

    // Update dash ghosts
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      this.ghosts[i].life -= dt;
      if (this.ghosts[i].life <= 0) this.ghosts.splice(i, 1);
    }

    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      const dashSpeed = stats.moveSpeed * 3.15;
      this.x += this.dashDir.x * dashSpeed * dt;
      this.y += this.dashDir.y * dashSpeed * dt;
      this.isMoving = true;
      this.walkCycle += dt * 28;

      this.ghosts.push({
        x: this.x,
        y: this.y,
        facing: this.facingSign,
        life: 0.16,
      });

      // Golden zoomies dust trail
      particles.emitBurst(
        this.x - this.dashDir.x * 12,
        this.y + 8,
        2,
        Math.random() < 0.6 ? '#fde047' : '#fbbf24',
        15,
        65,
        3,
        6.5,
        0.32
      );
    } else {
      this.moveDir = moveVec;
      const moving = Math.hypot(moveVec.x, moveVec.y) > 0.05;
      this.isMoving = moving;
      if (moving) {
        this.x += moveVec.x * stats.moveSpeed * dt;
        this.y += moveVec.y * stats.moveSpeed * dt;
        this.walkCycle += dt * 15;
        if (Math.random() < 0.18) {
          particles.emitBurst(this.x, this.y + 13, 1, 'rgba(180, 165, 145, 0.45)', 6, 22, 2, 3.5, 0.22);
        }
      } else {
        this.walkCycle += dt * 2.5; // gentle idle breathing
      }
    }

    const resolved = arena.resolveCircleCollision(this.x, this.y, this.radius);
    this.x = resolved.x;
    this.y = resolved.y;
  }

  public draw(ctx: CanvasRenderingContext2D, time: number): void {
    // Draw Zoomies afterimages
    for (const g of this.ghosts) {
      ctx.save();
      ctx.globalAlpha = (g.life / 0.16) * 0.42;
      ctx.translate(g.x, g.y);
      ctx.scale(g.facing, 1);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.ellipse(0, 2, 20, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const stats = this.getStats();
    const runBounce = this.isMoving ? Math.abs(Math.sin(this.walkCycle)) * 4.5 : Math.sin(time * 3.5) * 1.1;
    const earBounce = this.isMoving ? Math.sin(this.walkCycle * 1.05) * 3.2 : Math.sin(time * 3.5) * 0.8;
    const legSwing = this.isMoving ? Math.sin(this.walkCycle) * 6 : 0;

    ctx.save();
    ctx.translate(this.x, this.y);

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 16, 21, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Invulnerability golden shimmer ring during Zoomies
    if (this.invulnTimer > 0 && this.dashTimer > 0) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.7)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 2, 26, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw the Corgi body (flipped horizontally depending on aim side)
    ctx.save();
    ctx.translate(0, -runBounce);
    ctx.scale(this.facingSign, 1);

    const flashWhite = this.hurtFlashTimer > 0;
    const furMain = flashWhite ? '#ffffff' : '#df7a26';
    const furDark = flashWhite ? '#f8fafc' : '#b45312';
    const furCream = '#fff6e8';

    // Back stubby paws
    ctx.fillStyle = furCream;
    ctx.strokeStyle = '#3b1f0b';
    ctx.lineWidth = 1.6;
    // Hind back paw
    ctx.beginPath();
    ctx.roundRect(-17 - legSwing * 0.7, 9, 7, 9, 3);
    ctx.fill();
    ctx.stroke();
    // Front back paw
    ctx.beginPath();
    ctx.roundRect(6 + legSwing * 0.7, 9, 7, 9, 3);
    ctx.fill();
    ctx.stroke();

    // Cute fluffy Corgi nub tail (wags happily!)
    const tailWag = Math.sin(time * (this.isMoving ? 20 : 8)) * 0.35;
    ctx.save();
    ctx.translate(-21, -2);
    ctx.rotate(tailWag);
    ctx.fillStyle = furCream;
    ctx.beginPath();
    ctx.ellipse(-2, -1, 6.5, 5, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Elongated Loaf Body (signature Corgi silhouette!)
    ctx.fillStyle = furMain;
    ctx.beginPath();
    ctx.roundRect(-22, -9, 38, 21, 11);
    ctx.fill();
    ctx.stroke();

    // Warm dorsal saddle shading
    if (!flashWhite) {
      ctx.fillStyle = furDark;
      ctx.beginPath();
      ctx.ellipse(-5, -5, 13, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fluffy white chest & belly
    ctx.fillStyle = furCream;
    ctx.beginPath();
    ctx.ellipse(9, 4, 11, 8, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-2, 8, 14, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Front stubby paws
    ctx.fillStyle = furCream;
    ctx.beginPath();
    ctx.roundRect(-13 + legSwing * 0.85, 10, 7.5, 9.5, 3);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(10 - legSwing * 0.85, 10, 7.5, 9.5, 3);
    ctx.fill();
    ctx.stroke();

    // Runic Collar around neck (reflects equipped collar rarity!)
    const collarMeta = RARITY_META[this.equippedCollar.rarity];
    ctx.strokeStyle = collarMeta.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(8, -6);
    ctx.quadraticCurveTo(14, 2, 9, 9);
    ctx.stroke();

    // Glowing collar tag
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(14, 6, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Corgi Head
    ctx.save();
    ctx.translate(14, -9);

    // Back Big Pointy Ear (bounces!)
    ctx.save();
    ctx.translate(-3, -7);
    ctx.rotate(-0.22 - earBounce * 0.045);
    ctx.fillStyle = furDark;
    ctx.beginPath();
    ctx.moveTo(-4, 2);
    ctx.lineTo(-9, -15);
    ctx.lineTo(4, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Head base
    ctx.fillStyle = furMain;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12.5, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // White blaze & cheeks
    ctx.fillStyle = furCream;
    ctx.beginPath();
    ctx.ellipse(6, 3.5, 8, 5.5, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(4, -2, 3, 6, 0.15, 0, Math.PI * 2);
    ctx.fill();

    // Front Big Pointy Ear (bounces!)
    ctx.save();
    ctx.translate(-6, -5);
    ctx.rotate(-0.35 + earBounce * 0.055);
    ctx.fillStyle = furMain;
    ctx.beginPath();
    ctx.moveTo(-4, 3);
    ctx.lineTo(-10, -16);
    ctx.lineTo(5, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pink inner ear
    ctx.fillStyle = '#f5a3a8';
    ctx.beginPath();
    ctx.moveTo(-2.5, 0);
    ctx.lineTo(-7, -11);
    ctx.lineTo(2, -2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Determined cute eye
    ctx.fillStyle = '#181018';
    ctx.beginPath();
    ctx.arc(5, -2.5, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(5.8, -3.3, 0.9, 0, Math.PI * 2);
    ctx.fill();

    // Little determined brow
    ctx.strokeStyle = '#5c2808';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(2.5, -6);
    ctx.lineTo(8, -4.6);
    ctx.stroke();

    // Cute black boop nose
    ctx.fillStyle = '#1e1418';
    ctx.beginPath();
    ctx.ellipse(13, 1.8, 2.7, 2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore(); // end head
    ctx.restore(); // end corgi body flip

    // GIANT GREATSWORD HELD IN MOUTH (pivots toward cursor!)
    const mouthX = this.facingSign * 25;
    const mouthY = -runBounce - 5;

    // Swing offset animation
    let swingAngleOffset = 0;
    if (this.swingAnimTimer > 0) {
      const t = 1 - this.swingAnimTimer / 0.18;
      // Fast sweep across the cleave arc
      const startOff = -this.swingDir * 1.15;
      const endOff = this.swingDir * 1.15;
      const eased = 1 - Math.pow(1 - t, 3);
      swingAngleOffset = startOff + (endOff - startOff) * eased;
    } else {
      // Ready stance held slightly cocked
      swingAngleOffset = -this.swingDir * 0.28;
    }

    const swordMeta = RARITY_META[this.equippedSword.rarity];
    const bladeScale = Math.max(0.92, Math.min(1.85, stats.range / 96));

    ctx.save();
    ctx.translate(mouthX, mouthY);
    ctx.rotate(this.aimAngle + swingAngleOffset);

    // Subtle rarity aura on rare/legendary swords
    if (this.equippedSword.rarity === 'legendary' || this.equippedSword.rarity === 'rare') {
      ctx.shadowColor = swordMeta.color;
      ctx.shadowBlur = this.equippedSword.rarity === 'legendary' ? 16 : 9;
    }

    // Leather hilt gripped in jaws
    ctx.fillStyle = '#5c2d16';
    ctx.strokeStyle = '#1c100a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-10, -3.5, 16, 7, 2);
    ctx.fill();
    ctx.stroke();

    // Pommel
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.arc(-11, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ornate Crossguard
    ctx.fillStyle = this.equippedSword.rarity === 'legendary' ? '#f59e0b' : '#cbd5e1';
    ctx.beginPath();
    ctx.roundRect(4, -13, 6, 26, 2);
    ctx.fill();
    ctx.stroke();

    // Massive Broadsword Blade
    const bladeLen = 48 * bladeScale;
    const bladeHalfW = 7.5 * Math.min(1.4, Math.sqrt(bladeScale));

    const bladeGrad = ctx.createLinearGradient(10, -bladeHalfW, 10 + bladeLen, bladeHalfW);
    if (this.equippedSword.rarity === 'legendary') {
      bladeGrad.addColorStop(0, '#fed7aa');
      bladeGrad.addColorStop(0.5, '#fb923c');
      bladeGrad.addColorStop(1, '#fff7ed');
    } else if (this.equippedSword.rarity === 'rare') {
      bladeGrad.addColorStop(0, '#fef08a');
      bladeGrad.addColorStop(0.6, '#eab308');
      bladeGrad.addColorStop(1, '#ffffff');
    } else if (this.equippedSword.rarity === 'magic') {
      bladeGrad.addColorStop(0, '#bfdbfe');
      bladeGrad.addColorStop(0.6, '#60a5fa');
      bladeGrad.addColorStop(1, '#f8fafc');
    } else {
      bladeGrad.addColorStop(0, '#cbd5e1');
      bladeGrad.addColorStop(0.6, '#94a3b8');
      bladeGrad.addColorStop(1, '#f1f5f9');
    }

    ctx.fillStyle = bladeGrad;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(10, -bladeHalfW);
    ctx.lineTo(10 + bladeLen * 0.82, -bladeHalfW * 0.85);
    ctx.lineTo(10 + bladeLen, 0);
    ctx.lineTo(10 + bladeLen * 0.82, bladeHalfW * 0.85);
    ctx.lineTo(10, bladeHalfW);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Central fuller groove
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(10 + bladeLen * 0.72, 0);
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }
}
