import type {
  ActiveSkillSlot,
  ClassDef,
  ClassId,
  EquipSlot,
  EquipmentItem,
  FlaskState,
  PlayerComputedStats,
  SupportGemItem,
  WeaponKind,
} from '../types';
import { CLASSES } from '../data/Classes';
import {
  compileSkillSupports,
  createSupportGem,
  type CompiledSkillSupport,
} from '../data/Gems';
import { createStarterEquipment, rerollWithChaosOrb } from '../data/Items';
import { PASSIVE_NODE_MAP, canAllocateNode } from '../data/PassiveTree';
import { createCorgiRig, type CorgiVoxelRig } from '../voxel/VoxelModels';
import { resolveDungeonMove, type GeneratedDungeon } from '../world/DungeonGenerator';

export class Player {
  public classId: ClassId = 'templar';
  public classDef: ClassDef = CLASSES.templar;

  public x = 0;
  public z = 0;
  public facingAngle = 0; // radians in XZ plane (0 = +Z)
  public radius = 0.55;

  public hp = 150;
  public maxHp = 150;
  public mana = 80;
  public maxMana = 80;
  public xp = 0;
  public xpToNext = 80;
  public level = 1;

  // PoE Passive Skill Tree progression
  public passivePoints = 1;
  public allocatedNodes = new Set<string>();

  // 6 Equipment Slots + 24-slot Backpack + Chaos Orbs + Gold
  public equipment: Record<EquipSlot, EquipmentItem | null> = createStarterEquipment('greatsword');
  public backpack: EquipmentItem[] = [];
  public readonly maxBackpack = 24;
  public chaosOrbs = 1;
  public gold = 60;

  // PoE Support Gems (2 sockets per active skill slot!)
  public skillSupports: Record<ActiveSkillSlot, [SupportGemItem | null, SupportGemItem | null]> = {
    lmb: [null, null],
    rmb: [null, null],
    e: [null, null],
    r: [null, null],
  };
  public gemBag: SupportGemItem[] = [];

  // PoE Rechargeable Flasks (keys 1, 2, 3)
  public flasks: FlaskState[] = [];

  // Cooldowns & Buffs
  public cdLmb = 0;
  public cdRmb = 0;
  public cdE = 0;
  public cdR = 0;
  public cdSpace = 0;

  public dashTimer = 0;
  public dashDirX = 0;
  public dashDirZ = 1;
  public invulnTimer = 0;
  public hurtFlashTimer = 0;
  public swingAnimTimer = 0;
  public swingDir = 1;
  public warcryBuffTimer = 0;
  public speedFlaskTimer = 0;
  public walkPhase = 0;
  public isMoving = false;

  public rig: CorgiVoxelRig;

  constructor(classId: ClassId = 'templar') {
    this.classId = classId;
    this.classDef = CLASSES[classId];
    this.rig = createCorgiRig(
      this.classDef.weaponKind,
      this.classDef.helmetColor,
      this.classDef.armorColor
    );
    this.reset(classId, 0, 0);
  }

  public reset(classId: ClassId, startX: number, startZ: number): void {
    this.classId = classId;
    this.classDef = CLASSES[classId];
    this.x = startX;
    this.z = startZ;

    this.level = 1;
    this.xp = 0;
    this.xpToNext = 85;
    this.passivePoints = 1;
    this.allocatedNodes = new Set<string>([this.classDef.startNodeId]);

    this.equipment = createStarterEquipment(this.classDef.weaponKind);
    this.backpack = [];
    this.chaosOrbs = 1;
    this.gold = 60;

    // Socket starter class Support Gem into LMB + give a bonus utility Support Gem in gemBag!
    this.skillSupports = {
      lmb: [createSupportGem(this.classDef.starterGem, 1), null],
      rmb: [null, null],
      e: [null, null],
      r: [null, null],
    };
    this.gemBag = [
      createSupportGem(this.classDef.starterGem === 'life_leech' ? 'faster_attacks' : 'life_leech', 1),
    ];

    this.flasks = [
      {
        id: 'life',
        name: 'Flacon de Vie',
        keyLabel: '1',
        charges: 60,
        maxCharges: 60,
        useCost: 20,
        color: '#dc2626',
        activeTimer: 0,
      },
      {
        id: 'mana',
        name: 'Flacon de Mana',
        keyLabel: '2',
        charges: 60,
        maxCharges: 60,
        useCost: 20,
        color: '#2563eb',
        activeTimer: 0,
      },
      {
        id: 'quicksilver',
        name: 'Flacon de Vif-Argent',
        keyLabel: '3',
        charges: 40,
        maxCharges: 40,
        useCost: 20,
        color: '#10b981',
        activeTimer: 0,
      },
    ];

    this.cdLmb = 0;
    this.cdRmb = 0;
    this.cdE = 0;
    this.cdR = 0;
    this.cdSpace = 0;
    this.dashTimer = 0;
    this.invulnTimer = 0;
    this.hurtFlashTimer = 0;
    this.swingAnimTimer = 0;
    this.warcryBuffTimer = 0;
    this.speedFlaskTimer = 0;

    const stats = this.getStats();
    this.maxHp = stats.maxHp;
    this.hp = this.maxHp;
    this.maxMana = stats.maxMana;
    this.mana = this.maxMana;

    this.syncVisualRig();
  }

  public getSkillSupport(slot: ActiveSkillSlot): CompiledSkillSupport {
    return compileSkillSupports(this.skillSupports[slot]);
  }

  public socketSupportGem(gemInstanceId: string, targetSlot: ActiveSkillSlot): boolean {
    const idx = this.gemBag.findIndex((g) => g.instanceId === gemInstanceId);
    if (idx === -1) return false;
    const gem = this.gemBag[idx];
    const sockets = this.skillSupports[targetSlot];

    // Prevent duplicate gem type on same skill
    if (sockets.some((s) => s?.gemId === gem.gemId)) return false;

    const emptyIdx = sockets[0] === null ? 0 : sockets[1] === null ? 1 : -1;
    if (emptyIdx === -1) {
      // Swap out socket 1
      const replaced = sockets[1]!;
      sockets[1] = gem;
      this.gemBag.splice(idx, 1, replaced);
    } else {
      sockets[emptyIdx] = gem;
      this.gemBag.splice(idx, 1);
    }
    return true;
  }

  public unsocketSupportGem(slot: ActiveSkillSlot, socketIdx: 0 | 1): boolean {
    const gem = this.skillSupports[slot][socketIdx];
    if (!gem) return false;
    this.skillSupports[slot][socketIdx] = null;
    this.gemBag.push(gem);
    return true;
  }

  public refundAllPassives(): number {
    const refunded = Math.max(0, this.allocatedNodes.size - 1);
    if (refunded === 0) return 0;
    this.allocatedNodes = new Set<string>([this.classDef.startNodeId]);
    this.passivePoints += refunded;
    const next = this.getStats();
    this.maxHp = next.maxHp;
    this.maxMana = next.maxMana;
    this.hp = Math.min(this.hp, this.maxHp);
    this.mana = Math.min(this.mana, this.maxMana);
    return refunded;
  }

  public getWeaponKind(): WeaponKind {
    return this.equipment.weapon?.weaponKind ?? this.classDef.weaponKind;
  }

  public syncVisualRig(): void {
    const w = this.equipment.weapon;
    const col = this.equipment.collar;
    this.rig.rebuildWeapon(w?.weaponKind ?? this.classDef.weaponKind, w?.rarity ?? 'common');
    this.rig.rebuildGear(
      this.classDef.helmetColor,
      this.classDef.armorColor,
      col?.rarity ?? 'common'
    );
  }

  public hasUnique(id: NonNullable<EquipmentItem['uniqueId']>): boolean {
    for (const item of Object.values(this.equipment)) {
      if (item?.uniqueId === id) return true;
    }
    return false;
  }

  public allocatePassive(nodeId: string): boolean {
    if (this.passivePoints <= 0) return false;
    if (!canAllocateNode(nodeId, this.allocatedNodes)) return false;

    const prevMaxHp = this.getStats().maxHp;
    const prevMaxMana = this.getStats().maxMana;

    this.allocatedNodes.add(nodeId);
    this.passivePoints -= 1;

    const next = this.getStats();
    this.maxHp = next.maxHp;
    this.maxMana = next.maxMana;
    if (next.maxHp > prevMaxHp) this.hp += next.maxHp - prevMaxHp;
    if (next.maxMana > prevMaxMana) this.mana += next.maxMana - prevMaxMana;
    return true;
  }

  public addItemToBackpack(item: EquipmentItem): boolean {
    if (this.backpack.length >= this.maxBackpack) return false;
    this.backpack.push(item);
    return true;
  }

  public equipFromBackpack(itemId: string): EquipmentItem | null {
    const idx = this.backpack.findIndex((i) => i.id === itemId);
    if (idx === -1) return null;
    const [item] = this.backpack.splice(idx, 1);

    const prevStats = this.getStats();
    const oldItem = this.equipment[item.slot];
    this.equipment[item.slot] = item;
    if (oldItem) {
      this.backpack.splice(idx, 0, oldItem);
    }

    const nextStats = this.getStats();
    this.maxHp = nextStats.maxHp;
    this.maxMana = nextStats.maxMana;
    if (nextStats.maxHp > prevStats.maxHp) this.hp += nextStats.maxHp - prevStats.maxHp;
    this.hp = Math.min(this.hp, this.maxHp);
    this.mana = Math.min(this.mana, this.maxMana);

    this.syncVisualRig();
    return item;
  }

  public applyChaosOrbToBagItem(itemId: string): EquipmentItem | null {
    if (this.chaosOrbs <= 0) return null;
    const idx = this.backpack.findIndex((i) => i.id === itemId);
    if (idx === -1) return null;
    if (this.backpack[idx].rarity === 'unique') return null;

    this.chaosOrbs -= 1;
    this.backpack[idx] = rerollWithChaosOrb(this.backpack[idx]);
    return this.backpack[idx];
  }

  public salvageBagItem(itemId: string): number {
    const idx = this.backpack.findIndex((i) => i.id === itemId);
    if (idx === -1) return 0;
    const [item] = this.backpack.splice(idx, 1);
    const val = item.rarity === 'unique' ? 80 : item.rarity === 'rare' ? 30 : item.rarity === 'magic' ? 14 : 6;
    this.gold += val;
    return val;
  }

  public useFlask(index: 0 | 1 | 2): boolean {
    const f = this.flasks[index];
    if (!f || f.charges < f.useCost) return false;
    f.charges -= f.useCost;

    if (f.id === 'life') {
      this.heal(Math.round(this.maxHp * 0.45));
      f.activeTimer = 0.6;
    } else if (f.id === 'mana') {
      this.mana = Math.min(this.maxMana, this.mana + Math.round(this.maxMana * 0.55));
      f.activeTimer = 0.6;
    } else {
      this.speedFlaskTimer = 4.5;
      f.activeTimer = 4.5;
    }
    return true;
  }

  public refillFlasksOnKill(amount = 6): void {
    const gain = Math.round(amount * this.getStats().flaskGainMult);
    for (const f of this.flasks) {
      f.charges = Math.min(f.maxCharges, f.charges + gain);
    }
  }

  public getStats(): PlayerComputedStats {
    let str = this.classDef.baseStr + (this.level - 1) * 2;
    let dex = this.classDef.baseDex + (this.level - 1) * 2;
    let int = this.classDef.baseInt + (this.level - 1) * 2;

    let maxHpFlat = 115 + (this.level - 1) * 14;
    let maxHpPct = 0;
    let maxManaFlat = 65 + (this.level - 1) * 6;
    let maxManaPct = 0;
    let armorFlat = 12;
    let armorPct = 0;

    let dmgPct = 0;
    let meleePct = 0;
    let projPct = 0;
    let spellPct = 0;
    let attackSpeedPct = 0;
    let moveSpeedPct = 0;
    let critChancePct = 8;
    let critMultiPct = 75; // base 175%
    let lifestealPct = 0;
    let cdrPct = 0;
    let aoePct = 0;
    let extraProjectiles = 0;
    let flaskGainPct = 0;

    let resoluteTechnique = false;
    let mindOverMatter = false;
    let bloodMagic = false;
    let stormHeart = false;
    let pointBlank = false;
    let corgiFrenzy = false;

    // 1. Passive Skill Tree nodes
    for (const id of this.allocatedNodes) {
      const node = PASSIVE_NODE_MAP.get(id);
      if (!node) continue;
      const m = node.mods;
      if (m.str) str += m.str;
      if (m.dex) dex += m.dex;
      if (m.int) int += m.int;
      if (m.maxHpFlat) maxHpFlat += m.maxHpFlat;
      if (m.maxHpPct) maxHpPct += m.maxHpPct;
      if (m.maxManaFlat) maxManaFlat += m.maxManaFlat;
      if (m.maxManaPct) maxManaPct += m.maxManaPct;
      if (m.armorFlat) armorFlat += m.armorFlat;
      if (m.armorPct) armorPct += m.armorPct;
      if (m.damagePct) dmgPct += m.damagePct;
      if (m.meleeDamagePct) meleePct += m.meleeDamagePct;
      if (m.projectileDamagePct) projPct += m.projectileDamagePct;
      if (m.spellDamagePct) spellPct += m.spellDamagePct;
      if (m.attackSpeedPct) attackSpeedPct += m.attackSpeedPct;
      if (m.moveSpeedPct) moveSpeedPct += m.moveSpeedPct;
      if (m.critChancePct) critChancePct += m.critChancePct;
      if (m.critMultiPct) critMultiPct += m.critMultiPct;
      if (m.lifestealPct) lifestealPct += m.lifestealPct;
      if (m.cdrPct) cdrPct += m.cdrPct;
      if (m.aoePct) aoePct += m.aoePct;
      if (m.extraProjectiles) extraProjectiles += m.extraProjectiles;
      if (m.flaskGainPct) flaskGainPct += m.flaskGainPct;

      if (m.keystone === 'resolute_technique') resoluteTechnique = true;
      if (m.keystone === 'mind_over_matter') mindOverMatter = true;
      if (m.keystone === 'blood_magic') bloodMagic = true;
      if (m.keystone === 'storm_heart') stormHeart = true;
      if (m.keystone === 'point_blank') pointBlank = true;
      if (m.keystone === 'corgi_frenzy') corgiFrenzy = true;
    }

    // 2. Equipped Items (all 6 slots!)
    let weaponBaseDmg = 24;
    let weaponBaseSpd = 1.0;

    for (const item of Object.values(this.equipment)) {
      if (!item) continue;
      if (item.slot === 'weapon') {
        weaponBaseDmg = item.baseDamage ?? 24;
        weaponBaseSpd = item.baseAttackSpeed ?? 1.0;
      }
      if (item.baseArmor) armorFlat += item.baseArmor;

      for (const aff of item.affixes) {
        switch (aff.stat) {
          case 'damage':
            dmgPct += aff.value;
            break;
          case 'attackSpeed':
            attackSpeedPct += aff.value;
            break;
          case 'maxHp':
            maxHpFlat += aff.value;
            break;
          case 'maxMana':
            maxManaFlat += aff.value;
            break;
          case 'armor':
            armorFlat += aff.value;
            break;
          case 'moveSpeed':
            moveSpeedPct += aff.value;
            break;
          case 'critChance':
            critChancePct += aff.value;
            break;
          case 'critMulti':
            critMultiPct += aff.value;
            break;
          case 'str':
            str += aff.value;
            break;
          case 'dex':
            dex += aff.value;
            break;
          case 'int':
            int += aff.value;
            break;
          case 'lifesteal':
            lifestealPct += aff.value;
            break;
          case 'cooldownReduction':
            cdrPct += aff.value;
            break;
        }
      }
    }

    // Unique item passive bonuses
    if (this.hasUnique('void_piercer')) {
      extraProjectiles += 2;
      critMultiPct += 25;
    }
    if (this.hasUnique('blood_ring') && this.hp < this.maxHp * 0.6) {
      dmgPct += 25;
    }

    // Active temporary buffs
    if (this.warcryBuffTimer > 0) {
      dmgPct += 40;
      attackSpeedPct += 30;
    }
    if (this.speedFlaskTimer > 0) {
      moveSpeedPct += 35;
    }

    // PoE-style attribute scaling!
    maxHpFlat += Math.floor(str * 1.4);
    meleePct += Math.floor(str * 0.45);
    critChancePct += Math.floor(dex * 0.25);
    attackSpeedPct += Math.floor(dex * 0.3);
    maxManaFlat += Math.floor(int * 1.6);
    spellPct += Math.floor(int * 0.5);

    const maxHp = Math.round(maxHpFlat * (1 + maxHpPct / 100));
    const maxMana = bloodMagic ? 0 : Math.round(maxManaFlat * (1 + maxManaPct / 100));
    const armor = Math.round(armorFlat * (1 + armorPct / 100));
    const damageReduction = Math.min(0.65, armor / (armor + 180));

    const baseDamage = Math.round(weaponBaseDmg * (1 + dmgPct / 100));
    const meleeDamage = Math.round(baseDamage * (1 + meleePct / 100));
    const projectileDamage = Math.round(baseDamage * (1 + projPct / 100));
    const spellDamage = Math.round(baseDamage * (1 + spellPct / 100));

    return {
      str,
      dex,
      int,
      maxHp,
      maxMana,
      hpRegen: 1.5 + str * 0.06,
      manaRegen: 6.5 + int * 0.22,
      armor,
      damageReduction,
      baseDamage,
      meleeDamage,
      projectileDamage,
      spellDamage,
      attackSpeed: weaponBaseSpd * (1 + attackSpeedPct / 100),
      moveSpeed: 7.4 * (1 + moveSpeedPct / 100),
      critChance: resoluteTechnique ? 0 : Math.min(0.88, critChancePct / 100),
      critMulti: 1 + critMultiPct / 100,
      lifesteal: lifestealPct / 100,
      cooldownReduction: Math.min(0.55, cdrPct / 100),
      aoeScale: 1 + aoePct / 100,
      extraProjectiles,
      flaskGainMult: 1 + flaskGainPct / 100,
      resoluteTechnique,
      mindOverMatter,
      bloodMagic,
      stormHeart,
      pointBlank,
      corgiFrenzy,
    };
  }

  public canPaySkillCost(manaCost: number): boolean {
    if (manaCost <= 0) return true;
    const stats = this.getStats();
    if (stats.bloodMagic) {
      return this.hp > manaCost + 5;
    }
    return this.mana >= manaCost;
  }

  public paySkillCost(manaCost: number): void {
    if (manaCost <= 0) return;
    if (this.getStats().bloodMagic) {
      this.hp = Math.max(1, this.hp - Math.round(manaCost * 0.7));
    } else {
      this.mana = Math.max(0, this.mana - manaCost);
    }
  }

  public heal(amount: number): number {
    if (amount <= 0) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return Math.round(this.hp - before);
  }

  public takeDamage(rawAmount: number): number {
    if (this.invulnTimer > 0) return 0;
    const stats = this.getStats();
    let dmg = Math.max(1, Math.round(rawAmount * (1 - stats.damageReduction)));

    // Keystone: Mind Over Matter (35% taken from Mana before Life!)
    if (stats.mindOverMatter && this.mana > 0) {
      const absorbed = Math.min(this.mana, Math.round(dmg * 0.35));
      this.mana -= absorbed;
      dmg -= absorbed;
    }

    this.hp = Math.max(0, this.hp - dmg);
    this.invulnTimer = 0.36;
    this.hurtFlashTimer = 0.16;
    return dmg;
  }

  public gainXp(amount: number): boolean {
    this.xp += amount;
    if (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level += 1;
      this.passivePoints += 1;
      this.xpToNext = Math.round(85 * Math.pow(1.34, this.level - 1));
      const next = this.getStats();
      this.maxHp = next.maxHp;
      this.maxMana = next.maxMana;
      this.hp = this.maxHp;
      this.mana = this.maxMana;
      return true;
    }
    return false;
  }

  public startZoomies(moveVec: { x: number; z: number }): boolean {
    if (this.cdSpace > 0 || this.dashTimer > 0) return false;
    const len = Math.hypot(moveVec.x, moveVec.z);
    if (len > 0.1) {
      this.dashDirX = moveVec.x / len;
      this.dashDirZ = moveVec.z / len;
    } else {
      this.dashDirX = Math.sin(this.facingAngle);
      this.dashDirZ = Math.cos(this.facingAngle);
    }
    const stats = this.getStats();
    const baseCd = this.classDef.skills.space.cooldown;
    const frenzyFactor = stats.corgiFrenzy ? 0.75 : 1;
    this.cdSpace = baseCd * (1 - stats.cooldownReduction) * frenzyFactor;
    this.dashTimer = 0.2;
    this.invulnTimer = Math.max(this.invulnTimer, 0.3);
    return true;
  }

  public update(
    dt: number,
    moveVec: { x: number; z: number },
    aimPoint: { x: number; z: number },
    dungeon: GeneratedDungeon,
    time: number
  ): void {
    const stats = this.getStats();
    this.maxHp = stats.maxHp;
    this.maxMana = stats.maxMana;

    // Natural regen
    if (this.hp > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + stats.hpRegen * dt);
    }
    if (!stats.bloodMagic && this.mana < this.maxMana) {
      this.mana = Math.min(this.maxMana, this.mana + stats.manaRegen * dt);
    }

    // Timers
    this.cdLmb = Math.max(0, this.cdLmb - dt);
    this.cdRmb = Math.max(0, this.cdRmb - dt);
    this.cdE = Math.max(0, this.cdE - dt);
    this.cdR = Math.max(0, this.cdR - dt);
    this.cdSpace = Math.max(0, this.cdSpace - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);
    this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);
    this.warcryBuffTimer = Math.max(0, this.warcryBuffTimer - dt);
    this.speedFlaskTimer = Math.max(0, this.speedFlaskTimer - dt);

    for (const f of this.flasks) {
      f.activeTimer = Math.max(0, f.activeTimer - dt);
    }

    // Aim angle in XZ plane
    const adx = aimPoint.x - this.x;
    const adz = aimPoint.z - this.z;
    if (adx * adx + adz * adz > 0.01) {
      this.facingAngle = Math.atan2(adx, adz);
    }

    // Movement / Zoomies Dash
    let nextX = this.x;
    let nextZ = this.z;
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      const dashSpeed = stats.moveSpeed * 2.95;
      nextX += this.dashDirX * dashSpeed * dt;
      nextZ += this.dashDirZ * dashSpeed * dt;
      this.isMoving = true;
      this.walkPhase += dt * 26;
    } else {
      const mLen = Math.hypot(moveVec.x, moveVec.z);
      this.isMoving = mLen > 0.05;
      if (this.isMoving) {
        nextX += moveVec.x * stats.moveSpeed * dt;
        nextZ += moveVec.z * stats.moveSpeed * dt;
        this.walkPhase += dt * 15;
      }
    }

    const resolved = resolveDungeonMove(dungeon, this.x, this.z, nextX, nextZ, this.radius);
    this.x = resolved.x;
    this.z = resolved.z;

    // Update 3D Corgi Rig transforms (GLB AnimationMixer/procedural fallback OR voxel rig)
    this.rig.root.position.set(this.x, 0, this.z);
    this.rig.root.rotation.y = this.facingAngle;

    const attackProgress =
      this.swingAnimTimer > 0 ? Math.min(1, Math.max(0, 1 - this.swingAnimTimer / 0.18)) : 0;

    const glbActive = this.rig.updateGlbAnim({
      dt,
      time,
      isMoving: this.isMoving,
      isDashing: this.dashTimer > 0,
      walkPhase: this.walkPhase,
      attackProgress,
      attackDir: this.swingDir,
    });

    if (glbActive) {
      // GlbAnimator drives breathing, waddle, bounce, wind-up/lunge & squash-and-stretch on the GLB root
      this.rig.bodyGroup.position.y = 0;
    } else {
      const bounce = this.isMoving ? Math.abs(Math.sin(this.walkPhase)) * 0.14 : Math.sin(time * 3.5) * 0.03;
      this.rig.bodyGroup.position.y = bounce;

      // Animated stubby voxel legs
      const legSwing = this.isMoving ? Math.sin(this.walkPhase) * 0.55 : 0;
      this.rig.legs[0].rotation.x = legSwing;
      this.rig.legs[1].rotation.x = -legSwing;
      this.rig.legs[2].rotation.x = -legSwing;
      this.rig.legs[3].rotation.x = legSwing;

      // Bouncy pointed ears & happy tail wag!
      const earJiggle = this.isMoving ? Math.sin(this.walkPhase) * 0.18 : Math.sin(time * 3.2) * 0.04;
      this.rig.earL.rotation.z = 0.12 + earJiggle;
      this.rig.earR.rotation.z = -0.12 - earJiggle;
      this.rig.tail.rotation.y = Math.sin(time * (this.isMoving ? 18 : 7)) * 0.45;
    }

    // Dynamic equipped weapon swing animation (preserved alongside GLB hero!)
    if (this.swingAnimTimer > 0) {
      const start = -this.swingDir * 1.15;
      const end = this.swingDir * 1.15;
      const eased = 1 - Math.pow(1 - attackProgress, 3);
      this.rig.weaponPivot.rotation.y = start + (end - start) * eased;
    } else {
      this.rig.weaponPivot.rotation.y = -this.swingDir * 0.22;
    }

    this.rig.setHitFlash(this.hurtFlashTimer > 0);
  }
}
