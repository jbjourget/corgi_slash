import './style.css';
import {
  RARITY_META,
  type GameState,
  type PassiveDef,
  type RunStats,
} from './types';
import { Input } from './core/Input';
import { AudioSynth } from './core/Audio';
import { Camera } from './core/Camera';
import { Arena } from './systems/Arena';
import { ParticleSystem } from './systems/Particles';
import { LootSystem, PASSIVE_POOL } from './systems/LootSystem';
import { WaveManager } from './systems/WaveManager';
import { Corgi } from './entities/Corgi';
import { Enemy } from './entities/Enemy';
import { ProjectileManager, type TelegraphedZone } from './entities/Projectile';

import { HUD } from './ui/HUD';

class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private input: Input;
  private audio = new AudioSynth();
  private camera = new Camera();
  private arena = new Arena();
  private particles = new ParticleSystem();
  private lootSystem = new LootSystem();
  private waveManager = new WaveManager();
  private projectiles = new ProjectileManager();
  private player = new Corgi();
  private enemies: Enemy[] = [];
  private hud: HUD;

  private state: GameState = 'menu';
  private time = 0;
  private lastTimestamp = 0;
  private autoLoot = false;
  private levelUpChoices: PassiveDef[] = [];
  private pendingWaveDelay = 0;

  private runStats: RunStats = this.freshStats();

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    const hudRoot = document.getElementById('hud-root') as HTMLElement | null;
    if (!canvas || !hudRoot) {
      throw new Error('Canvas or HUD root missing from index.html');
    }
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D rendering context');
    this.ctx = ctx;

    this.input = new Input(this.canvas);
    this.hud = new HUD(hudRoot, {
      onStartGame: () => this.startNewRun(),
      onRestart: () => this.startNewRun(),
      onContinueEndless: () => this.startEndlessMode(),
      onResume: () => {
        if (this.state === 'inventory' || this.state === 'paused') {
          this.state = 'playing';
        }
      },
      onOpenInventory: () => {
        if (this.state === 'playing') this.state = 'inventory';
        else if (this.state === 'inventory') this.state = 'playing';
      },
      onToggleMute: () => {
        this.audio.toggleMute();
      },
      onSelectPassive: (id) => this.applyPassiveChoice(id),
      onEquipFromBag: (itemId) => this.equipFromBag(itemId),
      onEquipGroundLoot: (lootId) => this.equipGroundLoot(lootId),
      onToggleAutoLoot: (enabled) => {
        this.autoLoot = enabled;
        this.hud.forceRefreshModal();
      },
      onReturnMenu: () => {
        this.state = 'menu';
        this.resetWorldForBackdrop();
      },
    });

    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());

    this.resetWorldForBackdrop();
    this.lastTimestamp = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  private freshStats(): RunStats {
    return {
      waveReached: 1,
      endlessMode: false,
      damageDealt: 0,
      enemiesKilled: 0,
      critsLanded: 0,
      lootFound: 0,
      legendariesFound: 0,
      levelReached: 1,
      timeSurvived: 0,
    };
  }

  private handleResize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.camera.resize(w, h);
  }

  private resetWorldForBackdrop(): void {
    this.player.reset(this.arena.width / 2, this.arena.height / 2);
    this.enemies = [];
    this.particles.clear();
    this.lootSystem.clear();
    this.projectiles.clear();
    this.waveManager.reset();
    this.camera.snapTo(this.player.x, this.player.y, this.arena.width, this.arena.height);
  }

  private startNewRun(): void {
    this.audio.unlock();
    this.resetWorldForBackdrop();
    this.runStats = this.freshStats();
    this.pendingWaveDelay = 0;
    this.state = 'playing';
    this.waveManager.startWave(1);
    this.hud.forceRefreshModal();
  }

  private startEndlessMode(): void {
    this.audio.unlock();
    this.waveManager.endlessMode = true;
    this.runStats.endlessMode = true;
    this.player.heal(Math.round(this.player.maxHp * 0.6));
    this.state = 'playing';
    this.waveManager.startWave(6);
    this.runStats.waveReached = 6;
    this.hud.forceRefreshModal();
  }

  private loop(timestamp: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTimestamp) / 1000));
    this.lastTimestamp = timestamp;
    this.time += dt;

    this.handleGlobalShortcuts();

    if (this.state === 'playing') {
      this.updatePlaying(dt);
    } else if (this.state === 'menu') {
      // Gentle atmospheric idle animation behind menu
      this.camera.follow(
        this.player.x + Math.cos(this.time * 0.3) * 60,
        this.player.y + Math.sin(this.time * 0.25) * 40,
        dt,
        this.arena.width,
        this.arena.height
      );
      this.emitAmbientTorchSparks();
      this.particles.update(dt, this.player.x, this.player.y, 0, () => {});
    }

    this.render();
    this.renderHud();
    this.input.endFrame();

    requestAnimationFrame((ts) => this.loop(ts));
  }

  private handleGlobalShortcuts(): void {
    if (this.state === 'levelup') {
      if (this.input.wasKeyPressed('Digit1') && this.levelUpChoices[0]) {
        this.applyPassiveChoice(this.levelUpChoices[0].id);
      } else if (this.input.wasKeyPressed('Digit2') && this.levelUpChoices[1]) {
        this.applyPassiveChoice(this.levelUpChoices[1].id);
      } else if (this.input.wasKeyPressed('Digit3') && this.levelUpChoices[2]) {
        this.applyPassiveChoice(this.levelUpChoices[2].id);
      }
      return;
    }

    if (this.input.wasInventoryPressed()) {
      if (this.state === 'playing') this.state = 'inventory';
      else if (this.state === 'inventory') this.state = 'playing';
    }

    if (this.input.wasEscapePressed()) {
      if (this.state === 'playing') this.state = 'paused';
      else if (this.state === 'paused' || this.state === 'inventory') this.state = 'playing';
    }
  }

  private emitAmbientTorchSparks(): void {
    for (const torch of this.arena.torches) {
      if (Math.random() < 0.06) {
        this.particles.emitBurst(
          torch.x,
          torch.y - 4,
          1,
          Math.random() < 0.5 ? '#fb923c' : '#fde047',
          10,
          35,
          1.5,
          3,
          0.45
        );
      }
    }
  }

  private updatePlaying(dt: number): void {
    this.runStats.timeSurvived += dt;
    this.emitAmbientTorchSparks();

    const moveVec = this.input.getMoveVector();
    const mouseWorld = this.camera.screenToWorld(this.input.mouseScreen.x, this.input.mouseScreen.y);

    this.player.update(dt, moveVec, mouseWorld, this.arena, this.particles);

    // Camera smooth follow with slight cursor look-ahead
    this.camera.follow(
      this.player.x,
      this.player.y,
      dt,
      this.arena.width,
      this.arena.height,
      {
        x: this.input.mouseScreen.x - this.camera.viewWidth / 2,
        y: this.input.mouseScreen.y - this.camera.viewHeight / 2,
      }
    );

    // Legendary echo bark delayed detonation
    if (this.player.barkEchoTimer > 0) {
      this.player.barkEchoTimer -= dt;
      if (this.player.barkEchoTimer <= 0) {
        this.executeArcaneBarkPulse(true);
      }
    }

    // --- Player Skills ---
    // 1. Left Click — Coup d'Épée (can hold)
    if (this.input.isMouseDown(0) && this.player.attackCooldown <= 0) {
      this.performSwordCleave();
    }

    // 2. Space — Zoomies (Dash)
    if (this.input.wasDashPressed()) {
      if (this.player.startZoomies(moveVec)) {
        this.audio.playZoomies();
        this.particles.addRing(this.player.x, this.player.y, 44, '#fde047', 4, 0.25);

        // Legendary collar effect: Aegis Zoomies
        if (this.player.equippedCollar.legendaryId === 'aegis_zoomies') {
          const healed = this.player.heal(10);
          if (healed > 0) {
            this.particles.addFloatingText(this.player.x, this.player.y - 24, `+${healed}`, '#4ade80', 15);
          }
          for (const e of this.enemies) {
            const dx = e.x - this.player.x;
            const dy = e.y - this.player.y;
            const d = Math.hypot(dx, dy);
            if (d < 120 && d > 0.1) {
              e.vx += (dx / d) * 320;
              e.vy += (dy / d) * 320;
            }
          }
        }
      }
    }

    // 3. Right Click — Aboiement Arcanique
    if (this.input.wasMousePressed(2) && this.player.barkCooldown <= 0) {
      this.performArcaneBark();
    }

    // 4. E or A (AZERTY KeyQ) — Os Spectral
    if (this.input.wasSpectralBonePressed() && this.player.boneCooldown <= 0) {
      this.performSpectralBone();
    }

    // 5. Loot pickup (F key or optional auto-loot into bag)
    this.lootSystem.update(dt);
    const nearestLoot = this.lootSystem.getNearestLoot(this.player.x, this.player.y, 118);
    if (nearestLoot && this.input.wasPickupPressed()) {
      this.equipGroundLoot(nearestLoot.id);
    } else if (this.autoLoot && nearestLoot) {
      const dist = Math.hypot(nearestLoot.x - this.player.x, nearestLoot.y - this.player.y);
      if (dist < 36) {
        const picked = this.lootSystem.removeLoot(nearestLoot.id);
        if (picked) {
          this.player.inventory.push(picked.item);
          this.audio.playEquip();
          this.particles.addFloatingText(
            this.player.x,
            this.player.y - 30,
            `+${picked.item.name}`,
            RARITY_META[picked.item.rarity].color,
            13
          );
        }
      }
    }

    // --- Update Waves ---
    if (this.pendingWaveDelay > 0) {
      this.pendingWaveDelay -= dt;
      if (this.pendingWaveDelay <= 0) {
        const nextWave = this.waveManager.wave + 1;
        this.runStats.waveReached = Math.max(this.runStats.waveReached, nextWave);
        this.waveManager.startWave(nextWave);
      }
    } else {
      const { waveCleared } = this.waveManager.update(
        dt,
        this.player.x,
        this.player.y,
        this.arena,
        this.enemies,
        (spawned) => {
          this.particles.emitBurst(spawned.x, spawned.y, 14, '#c084fc', 40, 150, 2.5, 5.5, 0.4);
          if (spawned.kind === 'boss') {
            this.camera.shake(10, 0.35);
            this.audio.playSlam();
          }
        }
      );

      if (waveCleared) {
        if (this.waveManager.wave === 5 && !this.waveManager.endlessMode) {
          this.state = 'victory';
          this.audio.playEnemyDeath(true);
          this.hud.forceRefreshModal();
          return;
        }
        // Brief breather between waves + small heal
        this.pendingWaveDelay = 2.0;
        const healAmt = this.player.heal(Math.round(this.player.maxHp * 0.2));
        if (healAmt > 0) {
          this.particles.addFloatingText(this.player.x, this.player.y - 26, `+${healAmt} PV`, '#4ade80', 16);
        }
        this.waveManager.waveBannerText = `Vague ${this.waveManager.wave} nettoyée !`;
        this.waveManager.waveBannerTimer = 1.9;
      }
    }

    // --- Update Enemies & Separation ---
    const callbacks = {
      onMeleeHitPlayer: (dmg: number, sx: number, sy: number) => {
        this.damagePlayer(dmg, sx, sy);
      },
      onBossSummonSkeletons: (bx: number, by: number) => {
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3 + Math.random() * 0.6;
          const dist = 95 + Math.random() * 45;
          const pos = this.arena.resolveCircleCollision(
            bx + Math.cos(a) * dist,
            by + Math.sin(a) * dist,
            24
          );
          this.waveManager.spawnPortalAt(pos.x, pos.y, 'skeleton', 1.15);
        }
        this.particles.addFloatingText(bx, by - 48, 'INVOCATION !', '#e879f9', 18, true);
      },
    };

    for (const enemy of this.enemies) {
      enemy.update(dt, this.player.x, this.player.y, this.arena, this.projectiles, callbacks);
    }

    // Soft enemy-enemy separation so swarms feel chunky instead of stacking on 1 pixel
    for (let i = 0; i < this.enemies.length; i++) {
      for (let j = i + 1; j < this.enemies.length; j++) {
        const a = this.enemies[i];
        const b = this.enemies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;
        if (distSq > 0.001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const push = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }

    // --- Update Projectiles & Telegraphed Zones ---
    this.projectiles.update(dt, this.arena, this.particles, (zone) => this.detonateZone(zone));
    this.resolveProjectileHits();

    // --- Update Particles & XP Gems ---
    const stats = this.player.getStats();
    this.particles.update(dt, this.player.x, this.player.y, stats.pickupRadius, (xpAmt) => {
      this.audio.playXpPickup();
      const leveledUp = this.player.gainXp(xpAmt);
      if (leveledUp) {
        this.triggerLevelUp();
      }
    });
  }

  private performSwordCleave(): void {
    const stats = this.player.getStats();
    this.player.attackCooldown = this.player.getAttackInterval();
    this.player.swingAnimTimer = 0.18;
    this.player.swingDir *= -1;

    this.audio.playSwordSwing(0.95 + Math.random() * 0.15);

    const swordColor = RARITY_META[this.player.equippedSword.rarity].color;
    this.particles.addSlash(
      this.player.x,
      this.player.y,
      this.player.aimAngle,
      stats.cleaveArc,
      stats.range,
      this.player.swingDir,
      swordColor
    );

    const halfArc = stats.cleaveArc / 2 + 0.16;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      const dx = enemy.x - this.player.x;
      const dy = enemy.y - this.player.y;
      const dist = Math.hypot(dx, dy);

      if (dist > stats.range + enemy.radius) continue;

      const angleToEnemy = Math.atan2(dy, dx);
      let angleDiff = angleToEnemy - this.player.aimAngle;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

      if (Math.abs(angleDiff) <= halfArc || dist < enemy.radius + 26) {
        const isCrit = Math.random() < stats.critChance;
        let dmg = stats.damage * (0.92 + Math.random() * 0.16);
        if (this.player.equippedSword.legendaryId === 'bleed' && enemy.hp < enemy.maxHp) {
          dmg *= 1.3;
        }
        if (isCrit) dmg *= stats.critMultiplier;
        dmg = Math.round(dmg);

        const nx = dist > 0.1 ? dx / dist : Math.cos(this.player.aimAngle);
        const ny = dist > 0.1 ? dy / dist : Math.sin(this.player.aimAngle);
        this.hitEnemy(enemy, i, dmg, isCrit, nx * 210, ny * 210, 'physical');
      }
    }
  }

  private performArcaneBark(): void {
    this.player.barkCooldown = this.player.getEffectiveBarkCd();
    this.executeArcaneBarkPulse(false);

    if (this.player.equippedCollar.legendaryId === 'echo_bark') {
      this.player.barkEchoTimer = 0.42;
    }
  }

  private executeArcaneBarkPulse(isEcho: boolean): void {
    const stats = this.player.getStats();
    const radius = Math.round(168 * stats.barkMultiplier);

    this.audio.playArcaneBark();
    this.camera.shake(isEcho ? 6 : 9, 0.24);
    this.particles.addRing(this.player.x, this.player.y, radius, '#60a5fa', 9, 0.38);
    this.particles.addRing(this.player.x, this.player.y, radius * 0.72, '#bfdbfe', 4, 0.3);
    this.particles.emitBurst(this.player.x, this.player.y, 18, '#93c5fd', 90, 260, 2.5, 5.5, 0.4);
    this.particles.addFloatingText(
      this.player.x,
      this.player.y - 34,
      isEcho ? 'ÉCHO WOUF !' : 'WOUF !',
      '#93c5fd',
      22,
      true
    );

    const baseDmg = stats.damage * 1.45 * stats.barkMultiplier * (isEcho ? 0.7 : 1);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dx = e.x - this.player.x;
      const dy = e.y - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= radius + e.radius) {
        const isCrit = Math.random() < stats.critChance;
        const dmg = Math.round(baseDmg * (isCrit ? stats.critMultiplier : 1));
        const nx = dist > 0.1 ? dx / dist : 1;
        const ny = dist > 0.1 ? dy / dist : 0;
        e.stunTimer = Math.max(e.stunTimer, e.kind === 'boss' ? 0.15 : 0.45);
        this.hitEnemy(e, i, dmg, isCrit, nx * 420, ny * 420, 'arcane');
      }
    }
  }

  private performSpectralBone(): void {
    const stats = this.player.getStats();
    this.player.boneCooldown = this.player.getEffectiveBoneCd();
    this.audio.playSpectralBone();

    const totalBones = 1 + stats.extraBones;
    const spreadStep = 0.14;
    const isCrit = Math.random() < stats.critChance;
    const dmg = Math.round(
      stats.damage * 1.65 * stats.boneMultiplier * (isCrit ? stats.critMultiplier : 1)
    );

    for (let i = 0; i < totalBones; i++) {
      const offset = (i - (totalBones - 1) / 2) * spreadStep;
      const angle = this.player.aimAngle + offset;
      this.projectiles.spawnSpectralBone(
        this.player.x + Math.cos(angle) * 24,
        this.player.y + Math.sin(angle) * 24,
        angle,
        dmg,
        isCrit
      );
    }
  }

  private resolveProjectileHits(): void {
    for (let pi = this.projectiles.projectiles.length - 1; pi >= 0; pi--) {
      const proj = this.projectiles.projectiles[pi];

      if (proj.owner === 'player') {
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          if (proj.hitIds.has(e.id)) continue;
          const dist = Math.hypot(e.x - proj.x, e.y - proj.y);
          if (dist <= proj.radius + e.radius) {
            proj.hitIds.add(e.id);
            const speed = Math.max(1, Math.hypot(proj.vx, proj.vy));
            this.hitEnemy(
              e,
              ei,
              proj.damage,
              proj.isCrit,
              (proj.vx / speed) * 140,
              (proj.vy / speed) * 140,
              'fire'
            );
            if (!proj.pierce) {
              this.projectiles.projectiles.splice(pi, 1);
              break;
            }
          }
        }
      } else {
        // Enemy shadow orb vs Corgi
        const dist = Math.hypot(this.player.x - proj.x, this.player.y - proj.y);
        if (dist <= proj.radius + this.player.radius - 3) {
          this.damagePlayer(proj.damage, proj.x, proj.y);
          this.particles.emitBurst(proj.x, proj.y, 8, '#e879f9', 40, 140, 2, 4.5, 0.3);
          this.projectiles.projectiles.splice(pi, 1);
        }
      }
    }
  }

  private detonateZone(zone: TelegraphedZone): void {
    this.audio.playSlam();
    this.camera.shake(zone.source === 'boss' ? 8 : 6, 0.22);
    this.particles.addRing(zone.x, zone.y, zone.radius, zone.color, 7, 0.34);
    this.particles.emitBurst(
      zone.x,
      zone.y,
      18,
      zone.source === 'boss' ? '#e879f9' : '#f87171',
      60,
      210,
      3,
      6.5,
      0.42
    );

    const dist = Math.hypot(this.player.x - zone.x, this.player.y - zone.y);
    if (dist <= zone.radius + this.player.radius * 0.65) {
      this.damagePlayer(zone.damage, zone.x, zone.y);
    }
  }

  private hitEnemy(
    enemy: Enemy,
    enemyIndex: number,
    damage: number,
    isCrit: boolean,
    knockX: number,
    knockY: number,
    element: 'physical' | 'arcane' | 'fire' | 'lightning'
  ): void {
    const stats = this.player.getStats();
    const died = enemy.applyDamage(damage, knockX, knockY);

    this.runStats.damageDealt += damage;
    if (isCrit) {
      this.runStats.critsLanded++;
      this.camera.shake(4.5, 0.14);
    }
    this.audio.playHit(isCrit);

    // Lifesteal
    if (stats.lifesteal > 0) {
      const steal = Math.max(1, Math.round(damage * stats.lifesteal));
      const healed = this.player.heal(steal);
      if (healed > 0) {
        this.particles.addFloatingText(this.player.x, this.player.y - 22, `+${healed}`, '#4ade80', 13);
      }
    }

    // Floating damage numbers (white normal, larger yellow CRIT)
    const color = isCrit
      ? '#fde047'
      : element === 'arcane'
        ? '#7dd3fc'
        : element === 'fire'
          ? '#fdba74'
          : element === 'lightning'
            ? '#38bdf8'
            : '#ffffff';

    this.particles.addFloatingText(
      enemy.x,
      enemy.y - enemy.radius - 6,
      isCrit ? `${damage}!` : `${damage}`,
      color,
      isCrit ? 24 : 17,
      isCrit
    );

    // Hit particles
    const hitAngle = Math.atan2(knockY, knockX);
    const hitColor =
      enemy.kind === 'skeleton' || enemy.kind === 'golem'
        ? '#e7e5e4'
        : enemy.kind === 'boss'
          ? '#e879f9'
          : '#dc2626';
    this.particles.emitDirectional(enemy.x, enemy.y, hitAngle, 1.1, isCrit ? 10 : 6, hitColor);
    if (isCrit) {
      this.particles.emitBurst(enemy.x, enemy.y, 7, '#facc15', 70, 210, 2, 4.5, 0.3, 'shard');
    }

    // Passive: Éclairs sur Critique
    if (isCrit && stats.lightningOnCrit > 0 && element !== 'lightning') {
      this.triggerCritLightning(enemy, stats.lightningOnCrit);
    }

    if (died) {
      this.handleEnemyDeath(enemy, enemyIndex);
    }
  }

  private triggerCritLightning(origin: Enemy, stacks: number): void {
    const chainTargets = this.enemies
      .filter((e) => e.id !== origin.id && e.hp > 0 && Math.hypot(e.x - origin.x, e.y - origin.y) < 250)
      .slice(0, stacks + 1);

    if (chainTargets.length === 0) return;
    this.audio.playLightning();

    const dmg = Math.round(this.player.getStats().damage * (0.45 + stacks * 0.2));
    for (const target of chainTargets) {
      this.particles.addLightning(origin.x, origin.y, target.x, target.y);
      const idx = this.enemies.indexOf(target);
      if (idx !== -1) {
        this.hitEnemy(target, idx, dmg, false, 0, 0, 'lightning');
      }
    }
  }

  private handleEnemyDeath(enemy: Enemy, idx: number): void {
    // Re-find index in case chain lightning shifted array
    const currentIdx = this.enemies[idx]?.id === enemy.id ? idx : this.enemies.indexOf(enemy);
    if (currentIdx !== -1) {
      this.enemies.splice(currentIdx, 1);
    }

    this.runStats.enemiesKilled++;
    this.audio.playEnemyDeath(enemy.kind === 'boss');

    // Death burst particles
    const burstColor =
      enemy.kind === 'skeleton' || enemy.kind === 'golem'
        ? '#e7e5e4'
        : enemy.kind === 'boss'
          ? '#f0abfc'
          : '#ef4444';
    this.particles.emitBurst(
      enemy.x,
      enemy.y,
      enemy.kind === 'boss' ? 45 : enemy.kind === 'golem' ? 24 : 14,
      burstColor,
      50,
      enemy.kind === 'boss' ? 320 : 200,
      3,
      6.5,
      0.55,
      'shard'
    );

    // XP Gems
    this.particles.spawnXpGems(enemy.x, enemy.y, enemy.xpValue);

    // Loot Drop Rolls
    let dropChance = 0.17;
    let minRarity: 'common' | 'magic' | 'rare' | 'legendary' | undefined;
    if (enemy.kind === 'cultist') dropChance = 0.25;
    else if (enemy.kind === 'golem') {
      dropChance = 0.85;
      minRarity = 'magic';
    } else if (enemy.kind === 'boss') {
      dropChance = 1.0;
      minRarity = 'legendary';
    }

    if (Math.random() < dropChance) {
      const loot = this.lootSystem.spawnDrop(enemy.x, enemy.y, this.waveManager.wave, minRarity);
      this.audio.playLootDrop(loot.item.rarity);
      this.runStats.lootFound++;
      if (loot.item.rarity === 'legendary') {
        this.runStats.legendariesFound++;
        this.particles.addFloatingText(enemy.x, enemy.y - 36, '★ LÉGENDAIRE !', '#fb923c', 22, true);
      }
      // Boss drops a bonus second item too!
      if (enemy.kind === 'boss') {
        const bonus = this.lootSystem.spawnDrop(enemy.x + 28, enemy.y, this.waveManager.wave, 'rare');
        this.runStats.lootFound++;
        if (bonus.item.rarity === 'legendary') this.runStats.legendariesFound++;
      }
    }
  }

  private damagePlayer(rawAmount: number, sourceX: number, sourceY: number): void {
    const taken = this.player.takeDamage(rawAmount);
    if (taken <= 0) return;

    this.audio.playPlayerHurt();
    this.camera.shake(7, 0.22);
    this.particles.addFloatingText(this.player.x, this.player.y - 26, `-${taken}`, '#ef4444', 20, true);
    const a = Math.atan2(this.player.y - sourceY, this.player.x - sourceX);
    this.particles.emitDirectional(this.player.x, this.player.y, a, 1.2, 8, '#dc2626');

    if (this.player.hp <= 0) {
      this.state = 'gameover';
      this.hud.forceRefreshModal();
    }
  }

  private triggerLevelUp(): void {
    this.runStats.levelReached = this.player.level;
    this.audio.playLevelUp();
    this.particles.addRing(this.player.x, this.player.y, 130, '#facc15', 7, 0.55);
    this.particles.emitBurst(this.player.x, this.player.y, 26, '#fde047', 60, 220, 3, 6, 0.55);

    const eligible = PASSIVE_POOL.filter(
      (p) => this.player.getPassiveStacks(p.id) < p.maxStacks
    );
    const shuffled = [...eligible].sort(() => Math.random() - 0.5);
    this.levelUpChoices = shuffled.slice(0, 3);

    if (this.levelUpChoices.length > 0) {
      this.state = 'levelup';
      this.hud.forceRefreshModal();
    }
  }

  private applyPassiveChoice(passiveId: string): void {
    this.player.addPassive(passiveId);
    this.audio.playEquip();
    const def = PASSIVE_POOL.find((p) => p.id === passiveId);
    if (def) {
      this.particles.addFloatingText(this.player.x, this.player.y - 34, def.name, '#fde047', 18, true);
    }
    this.state = 'playing';
    this.hud.forceRefreshModal();
  }

  private equipGroundLoot(lootId: string): void {
    const loot = this.lootSystem.removeLoot(lootId);
    if (!loot) return;
    const oldItem = this.player.equipItem(loot.item);
    this.player.inventory.unshift(oldItem);
    if (this.player.inventory.length > 16) {
      this.player.inventory.pop();
    }
    this.audio.playEquip();
    this.particles.addRing(
      this.player.x,
      this.player.y,
      58,
      RARITY_META[loot.item.rarity].color,
      4,
      0.32
    );
    this.particles.addFloatingText(
      this.player.x,
      this.player.y - 34,
      `Équipé : ${loot.item.name}`,
      RARITY_META[loot.item.rarity].color,
      14
    );
  }

  private equipFromBag(itemId: string): void {
    const idx = this.player.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return;
    const [item] = this.player.inventory.splice(idx, 1);
    const oldItem = this.player.equipItem(item);
    this.player.inventory.splice(idx, 0, oldItem);
    this.audio.playEquip();
    this.hud.forceRefreshModal();
  }

  private render(): void {
    const ctx = this.ctx;
    const vw = this.camera.viewWidth;
    const vh = this.camera.viewHeight;

    ctx.fillStyle = '#09070b';
    ctx.fillRect(0, 0, vw, vh);

    ctx.save();
    this.camera.applyTransform(ctx);

    // 1. Stone dungeon floor
    this.arena.drawFloor(ctx);

    // 2. Ground layer effects: XP gems, shockwaves, telegraphed AoE zones, spawn portals
    this.particles.drawGroundLayer(ctx);
    this.projectiles.drawZones(ctx);
    this.waveManager.drawPortals(ctx, this.time);

    // 3. Loot beams on the ground
    const nearestLoot =
      this.state === 'playing'
        ? this.lootSystem.getNearestLoot(this.player.x, this.player.y, 118)
        : null;
    this.lootSystem.draw(ctx, this.time, nearestLoot?.id ?? null);

    // 4. Pillars & Wall Torches
    this.arena.drawPillarsAndTorches(ctx, this.time);

    // 5. Entities sorted roughly by Y for nice depth
    const drawables: Array<{ y: number; draw: () => void }> = [];
    drawables.push({
      y: this.player.y,
      draw: () => this.player.draw(ctx, this.time),
    });
    for (const enemy of this.enemies) {
      drawables.push({
        y: enemy.y,
        draw: () => enemy.draw(ctx, this.time),
      });
    }
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();

    // 6. Projectiles & Top VFX (slashes, lightning, particles, floating damage numbers)
    this.projectiles.drawProjectiles(ctx);
    this.particles.drawTopLayer(ctx);

    ctx.restore();

    // 7. Dynamic Vignette & Warm Corgi Light Halo (screen space)
    const corgiScreen = this.camera.worldToScreen(this.player.x, this.player.y);
    this.arena.drawLightingAndVignette(ctx, vw, vh, corgiScreen.x, corgiScreen.y, this.time);
  }

  private renderHud(): void {
    const boss = this.enemies.find((e) => e.kind === 'boss') ?? null;
    const nearestLoot =
      this.state === 'playing'
        ? this.lootSystem.getNearestLoot(this.player.x, this.player.y, 118)
        : null;

    this.hud.render({
      state: this.state,
      player: this.player,
      wave: this.waveManager.wave,
      endlessMode: this.waveManager.endlessMode,
      enemiesRemaining: this.waveManager.getRemainingCount(this.enemies.length),
      boss,
      waveBannerText: this.waveManager.waveBannerText,
      waveBannerTimer: this.waveManager.waveBannerTimer,
      nearestLoot,
      levelUpChoices: this.levelUpChoices,
      runStats: this.runStats,
      muted: this.audio.muted,
      autoLoot: this.autoLoot,
    });
  }
}

new Game();
