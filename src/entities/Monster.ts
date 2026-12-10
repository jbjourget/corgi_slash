import type { MonsterKind } from '../types';
import { createMonsterRig, type MonsterVoxelRig } from '../voxel/VoxelModels';
import { resolveDungeonMove, type GeneratedDungeon } from '../world/DungeonGenerator';

let monsterIdSeq = 1;

export interface MonsterActionCallbacks {
  onMeleeHitPlayer: (damage: number, sourceX: number, sourceZ: number) => void;
  onSpawnEnemyProjectile: (
    x: number,
    z: number,
    angle: number,
    speed: number,
    damage: number,
    colorHex: number
  ) => void;
  onSpawnTelegraphZone: (
    x: number,
    z: number,
    radius: number,
    duration: number,
    damage: number,
    colorHex: number
  ) => void;
  onBossSummonMinions: (x: number, z: number, kind: MonsterKind, count: number) => void;
}

const MONSTER_NAMES: Record<MonsterKind, string> = {
  skeleton: 'Squelette Guerrier',
  zombie: 'Goule Putréfiée',
  cultist: 'Chat-Cultiste',
  spider: 'Tisseuse des Marais',
  golem: "Golem d'Os",
  voidling: 'Abomination du Néant',
  boss_malakai: "L'Archi-Chat Nécromancien Malakai",
  boss_gorgath: "Gor'gath, l'Essaim Putride",
  boss_malphor: 'Malphor, Héraut du Néant',
};

export class Monster {
  public readonly id: number;
  public readonly kind: MonsterKind;
  public readonly rarity: 'normal' | 'magic' | 'rare' | 'boss';
  public readonly name: string;
  public readonly mods: string[];
  public readonly isBoss: boolean;

  public x: number;
  public z: number;
  public vx = 0;
  public vz = 0;
  public radius: number;

  public hp: number;
  public maxHp: number;
  public speed: number;
  public damage: number;
  public xpValue: number;

  public dead = false; // SAFE DEATH FLAG — prevents mid-loop splice crashes!
  public aggroed = false;
  public hitFlashTimer = 0;
  public stunTimer = 0;
  public attackTimer = 0.6;
  public slamFreezeTimer = 0;
  public swingAnimTimer = 0;
  public swingAnimDuration = 0.28;
  public animPhase = Math.random() * Math.PI * 2;
  private animTime = Math.random() * 10;

  private bossPattern = 0;
  private bossSpiral = 0;

  public rig: MonsterVoxelRig;

  constructor(
    kind: MonsterKind,
    x: number,
    z: number,
    rarity: 'normal' | 'magic' | 'rare' | 'boss',
    mods: string[],
    actScale: number
  ) {
    this.id = monsterIdSeq++;
    this.kind = kind;
    this.rarity = rarity;
    this.mods = mods;
    this.isBoss = rarity === 'boss';
    this.x = x;
    this.z = z;

    const baseName = MONSTER_NAMES[kind];
    this.name =
      rarity === 'rare'
        ? `${baseName} [Élite]`
        : rarity === 'magic'
          ? `${baseName} Maudit`
          : baseName;

    const rarityHpMult = rarity === 'boss' ? 1 : rarity === 'rare' ? 2.4 : rarity === 'magic' ? 1.55 : 1;
    const rarityDmgMult = rarity === 'boss' ? 1 : rarity === 'rare' ? 1.35 : rarity === 'magic' ? 1.15 : 1;
    const hasteMult = mods.includes('Hâte') ? 1.25 : 1;

    switch (kind) {
      case 'skeleton':
        this.radius = 0.55;
        this.maxHp = Math.round(52 * actScale * rarityHpMult);
        this.speed = 4.3 * hasteMult;
        this.damage = Math.round(12 * actScale * rarityDmgMult);
        this.xpValue = 16;
        break;
      case 'zombie':
        this.radius = 0.62;
        this.maxHp = Math.round(78 * actScale * rarityHpMult);
        this.speed = 3.15 * hasteMult;
        this.damage = Math.round(16 * actScale * rarityDmgMult);
        this.xpValue = 20;
        break;
      case 'cultist':
        this.radius = 0.58;
        this.maxHp = Math.round(68 * actScale * rarityHpMult);
        this.speed = 3.4 * hasteMult;
        this.damage = Math.round(15 * actScale * rarityDmgMult);
        this.xpValue = 24;
        break;
      case 'spider':
        this.radius = 0.68;
        this.maxHp = Math.round(74 * actScale * rarityHpMult);
        this.speed = 4.8 * hasteMult;
        this.damage = Math.round(15 * actScale * rarityDmgMult);
        this.xpValue = 24;
        break;
      case 'golem':
        this.radius = 0.95;
        this.maxHp = Math.round(240 * actScale * rarityHpMult);
        this.speed = 2.4 * hasteMult;
        this.damage = Math.round(30 * actScale * rarityDmgMult);
        this.xpValue = 58;
        break;
      case 'voidling':
        this.radius = 0.72;
        this.maxHp = Math.round(125 * actScale * rarityHpMult);
        this.speed = 3.6 * hasteMult;
        this.damage = Math.round(20 * actScale * rarityDmgMult);
        this.xpValue = 36;
        break;
      case 'boss_malakai':
        this.radius = 1.2;
        this.maxHp = Math.round(1150 * actScale);
        this.speed = 3.4;
        this.damage = Math.round(22 * actScale);
        this.xpValue = 280;
        this.attackTimer = 1.8;
        break;
      case 'boss_gorgath':
        this.radius = 1.3;
        this.maxHp = Math.round(1550 * actScale);
        this.speed = 3.2;
        this.damage = Math.round(26 * actScale);
        this.xpValue = 360;
        this.attackTimer = 1.8;
        break;
      case 'boss_malphor':
        this.radius = 1.3;
        this.maxHp = Math.round(2050 * actScale);
        this.speed = 3.6;
        this.damage = Math.round(30 * actScale);
        this.xpValue = 450;
        this.attackTimer = 1.6;
        break;
    }

    if (rarity === 'rare') this.xpValue = Math.round(this.xpValue * 2.5);
    else if (rarity === 'magic') this.xpValue = Math.round(this.xpValue * 1.5);

    this.hp = this.maxHp;
    this.rig = createMonsterRig(kind, rarity);
    this.rig.root.position.set(this.x, 0, this.z);
  }

  public applyDamage(amount: number, knockX: number, knockZ: number): boolean {
    if (this.dead) return false;
    this.aggroed = true;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.12;
    const kbResist = this.isBoss ? 0.1 : this.kind === 'golem' ? 0.25 : 1.0;
    this.vx += knockX * kbResist;
    this.vz += knockZ * kbResist;
    if (this.hp <= 0) {
      this.dead = true;
      return true;
    }
    return false;
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    dungeon: GeneratedDungeon,
    cb: MonsterActionCallbacks
  ): void {
    if (this.dead) return;

    this.animPhase += dt * 9;
    this.animTime += dt;
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.slamFreezeTimer = Math.max(0, this.slamFreezeTimer - dt);

    const dx = playerX - this.x;
    const dz = playerZ - this.z;
    const dist = Math.max(0.001, Math.hypot(dx, dz));
    const nx = dx / dist;
    const nz = dz / dist;

    // Aggro radius like real PoE dungeon packs!
    const aggroDist = this.isBoss ? 14.5 : 11.5;
    if (!this.aggroed && dist < aggroDist) {
      this.aggroed = true;
    }

    const damp = Math.exp(-8 * dt);
    this.vx *= damp;
    this.vz *= damp;

    let nextX = this.x + this.vx * dt;
    let nextZ = this.z + this.vz * dt;

    if (this.aggroed && this.stunTimer <= 0 && this.slamFreezeTimer <= 0) {
      this.attackTimer = Math.max(0, this.attackTimer - dt);

      if (this.isBoss) {
        this.updateBoss(dt, nx, nz, dist, playerX, playerZ, cb);
        if (dist > 8.5) {
          nextX += nx * this.speed * dt;
          nextZ += nz * this.speed * dt;
        } else if (dist < 4.2) {
          nextX -= nx * this.speed * 0.55 * dt;
          nextZ -= nz * this.speed * 0.55 * dt;
        } else {
          nextX += -nz * this.speed * 0.45 * dt;
          nextZ += nx * this.speed * 0.45 * dt;
        }
      } else if (this.kind === 'cultist' || this.kind === 'voidling') {
        if (dist < 5.0) {
          nextX -= nx * this.speed * 0.65 * dt;
          nextZ -= nz * this.speed * 0.65 * dt;
        } else if (dist > 8.5) {
          nextX += nx * this.speed * dt;
          nextZ += nz * this.speed * dt;
        }
        if (this.attackTimer <= 0 && dist < 13) {
          const baseAngle = Math.atan2(dx, dz);
          const color = this.kind === 'voidling' ? 0xf43f5e : 0xc026d3;
          this.swingAnimDuration = 0.28;
          this.swingAnimTimer = 0.28;
          if (this.kind === 'voidling') {
            for (const off of [-0.22, 0, 0.22]) {
              cb.onSpawnEnemyProjectile(this.x, this.z, baseAngle + off, 9.2, this.damage, color);
            }
            this.attackTimer = 2.2;
          } else {
            cb.onSpawnEnemyProjectile(this.x, this.z, baseAngle, 8.2, this.damage, color);
            this.attackTimer = 1.9 + Math.random() * 0.4;
          }
        }
      } else if (this.kind === 'golem') {
        if (dist > 2.4) {
          nextX += nx * this.speed * dt;
          nextZ += nz * this.speed * dt;
        } else if (this.attackTimer <= 0) {
          cb.onSpawnTelegraphZone(
            this.x + nx * 1.4,
            this.z + nz * 1.4,
            2.9,
            1.0,
            this.damage,
            0xef4444
          );
          this.slamFreezeTimer = 1.0;
          this.attackTimer = 2.6;
        }
      } else if (this.kind === 'spider') {
        if (dist > 1.35) {
          nextX += nx * this.speed * dt;
          nextZ += nz * this.speed * dt;
        } else if (this.attackTimer <= 0) {
          this.swingAnimDuration = 0.24;
          this.swingAnimTimer = 0.24;
          cb.onMeleeHitPlayer(this.damage, this.x, this.z);
          this.attackTimer = 0.85;
        }
        if (dist > 4.0 && dist < 8.5 && this.attackTimer <= 0) {
          this.swingAnimDuration = 0.24;
          this.swingAnimTimer = 0.24;
          cb.onSpawnEnemyProjectile(this.x, this.z, Math.atan2(dx, dz), 9.5, this.damage * 0.85, 0x4ade80);
          this.attackTimer = 2.1;
        }
      } else {
        // Skeleton & Zombie melee swarm
        if (dist > this.radius + 0.8) {
          nextX += nx * this.speed * dt;
          nextZ += nz * this.speed * dt;
        } else if (this.attackTimer <= 0) {
          this.swingAnimDuration = 0.28;
          this.swingAnimTimer = 0.28;
          cb.onMeleeHitPlayer(this.damage, this.x, this.z);
          this.attackTimer = 0.9;
        }
      }

      if (this.rarity === 'rare' && this.mods.includes('Mortier') && Math.random() < dt * 0.35 && dist < 11) {
        cb.onSpawnTelegraphZone(playerX, playerZ, 2.0, 1.15, Math.round(this.damage * 1.1), 0xf97316);
      }
    }

    this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);

    const prevX = this.x;
    const prevZ = this.z;
    const resolved = resolveDungeonMove(dungeon, this.x, this.z, nextX, nextZ, this.radius);
    this.x = resolved.x;
    this.z = resolved.z;

    const movedDist = Math.hypot(this.x - prevX, this.z - prevZ);
    const isMoving = this.aggroed && this.stunTimer <= 0 && this.slamFreezeTimer <= 0 && movedDist > dt * 0.25;
    const attackProgress =
      this.swingAnimTimer > 0
        ? Math.min(1, Math.max(0, 1 - this.swingAnimTimer / Math.max(0.05, this.swingAnimDuration)))
        : 0;
    const windupProgress =
      this.slamFreezeTimer > 0 ? Math.min(1, Math.max(0, 1 - this.slamFreezeTimer / 1.0)) : 0;

    // Update 3D rig (GLB AnimationMixer/procedural fallback OR articulated voxel rig)
    this.rig.root.position.set(this.x, 0, this.z);
    if (this.aggroed) {
      this.rig.root.rotation.y = Math.atan2(dx, dz);
    }

    const glbActive = this.rig.updateGlbAnim({
      dt,
      time: this.animTime,
      isMoving,
      walkPhase: this.animPhase,
      attackProgress,
      attackDir: 1,
      windupProgress,
    });

    if (glbActive) {
      this.rig.body.position.y = 0;
    } else {
      if (this.aggroed) {
        this.rig.body.position.y = Math.abs(Math.sin(this.animPhase)) * 0.1;
      } else {
        this.rig.body.position.y = Math.sin(this.animPhase * 0.35) * 0.03;
      }

      if (this.slamFreezeTimer > 0) {
        // Raise bone club high overhead while telegraphing slam!
        this.rig.weaponArm.rotation.x = windupProgress < 0.85 ? -1.45 * (windupProgress / 0.85) : 0.7;
      } else if (this.swingAnimTimer > 0) {
        this.rig.weaponArm.rotation.x = -1.2 + Math.sin(attackProgress * Math.PI) * 2.1;
      } else {
        this.rig.weaponArm.rotation.x = this.aggroed ? Math.sin(this.animPhase) * 0.22 : 0;
      }
    }

    this.rig.setHitFlash(this.hitFlashTimer > 0);
  }

  private updateBoss(
    _dt: number,
    _nx: number,
    _nz: number,
    _dist: number,
    playerX: number,
    playerZ: number,
    cb: MonsterActionCallbacks
  ): void {
    if (this.attackTimer > 0) return;

    const enraged = this.hp < this.maxHp * 0.5;
    const pat = this.bossPattern % 3;
    this.bossPattern++;
    this.swingAnimDuration = 0.34;
    this.swingAnimTimer = 0.34;

    const projColor =
      this.kind === 'boss_gorgath' ? 0x4ade80 : this.kind === 'boss_malphor' ? 0xf43f5e : 0xe879f9;

    if (pat === 0) {
      // Pattern 1: Expanding ring of dark/blight/void orbs
      const count = enraged ? 14 : 10;
      this.bossSpiral += 0.35;
      for (let i = 0; i < count; i++) {
        const a = this.bossSpiral + (i * Math.PI * 2) / count;
        cb.onSpawnEnemyProjectile(
          this.x + Math.sin(a) * 1.2,
          this.z + Math.cos(a) * 1.2,
          a,
          enraged ? 9.5 : 8.0,
          this.damage,
          projColor
        );
      }
      this.attackTimer = enraged ? 2.0 : 2.5;
    } else if (pat === 1) {
      // Pattern 2: Telegraphed AoE eruption zones around the player
      const zones = enraged ? 5 : 3;
      for (let i = 0; i < zones; i++) {
        const r = i === 0 ? 0.5 : 2.8 + Math.random() * 2.5;
        const a = (i * Math.PI * 2) / Math.max(1, zones - 1) + Math.random() * 0.5;
        cb.onSpawnTelegraphZone(
          playerX + Math.cos(a) * r,
          playerZ + Math.sin(a) * r,
          2.6,
          1.15,
          Math.round(this.damage * 1.3),
          projColor
        );
      }
      this.attackTimer = enraged ? 2.2 : 2.7;
    } else {
      // Pattern 3: Summon biome minions!
      const minionKind: MonsterKind =
        this.kind === 'boss_gorgath'
          ? 'spider'
          : this.kind === 'boss_malphor'
            ? 'voidling'
            : 'skeleton';
      cb.onBossSummonMinions(this.x, this.z, minionKind, enraged ? 3 : 2);
      this.attackTimer = enraged ? 2.6 : 3.2;
    }
  }
}
