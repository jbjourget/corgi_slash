import './style.css';
import * as THREE from 'three';
import {
  RARITY_META,
  type ClassId,
  type CombatLogEntry,
  type GameState,
  type GroundLoot,
  type MonsterKind,
  type RunStats,
} from './types';
import { Input } from './core/Input';
import { AudioSynth } from './core/Audio';
import { generateEquipmentItem } from './data/Items';
import { addVoxelBox, createLootBeamMesh } from './voxel/VoxelModels';
import {
  generateDungeon,
  getActInfo,
  isWalkable,
  revealFogOfWar,
  type GeneratedDungeon,
} from './world/DungeonGenerator';
import { DungeonRenderer } from './world/DungeonRenderer';
import { Player } from './entities/Player';
import { Monster } from './entities/Monster';
import { HUD, type FloatingDamageView, type GroundLootView } from './ui/HUD';
import { PassiveTreeUI } from './ui/PassiveTreeUI';

interface Projectile3D {
  id: number;
  owner: 'player' | 'enemy';
  kind: 'arrow' | 'bone' | 'void_orb' | 'lightning_arrow' | 'enemy_orb';
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  damage: number;
  isCrit: boolean;
  pierce: boolean;
  life: number;
  hitIds: Set<number>;
  mesh: THREE.Group;
}

interface TelegraphZone3D {
  id: number;
  x: number;
  z: number;
  radius: number;
  elapsed: number;
  duration: number;
  damage: number;
  colorHex: number;
  owner: 'enemy' | 'player_holy' | 'player_rain';
  tickTimer: number;
}

interface FloatingDamage3D {
  id: number;
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

let seqId = 1;

class PathOfCorgiGame {
  private renderer3d: DungeonRenderer;
  private input: Input;
  private audio = new AudioSynth();
  private player: Player;
  private dungeon: GeneratedDungeon;
  private monsters: Monster[] = [];
  private projectiles: Projectile3D[] = [];
  private zones: TelegraphZone3D[] = [];
  private groundLoot: GroundLoot[] = [];
  private lootMeshes = new Map<string, THREE.Group>();
  private floatingDamages: FloatingDamage3D[] = [];
  private combatLog: CombatLogEntry[] = [];

  private hud: HUD;
  private passiveTreeUI: PassiveTreeUI;

  private state: GameState = 'menu';
  private selectedClass: ClassId = 'templar';
  private currentAct = 1;
  private atlasTier = 0;
  private bossDefeated = false;
  private portalOpen = false;
  private zoneBannerTimer = 0;
  private targetElite: Monster | null = null;
  private time = 0;
  private lastTs = 0;
  private runStats: RunStats = this.freshStats();

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    const hudRoot = document.getElementById('hud-root') as HTMLElement | null;
    if (!canvas || !hudRoot) throw new Error('Missing #game-canvas or #hud-root');

    this.renderer3d = new DungeonRenderer(canvas);
    this.input = new Input(canvas);
    this.player = new Player(this.selectedClass);
    this.dungeon = generateDungeon(getActInfo(1));

    this.passiveTreeUI = new PassiveTreeUI(
      (nodeId) => {
        if (this.player.allocatePassive(nodeId)) {
          this.audio.playPassiveNode();
          this.pushLog(`Passif alloué ! (${this.player.passivePoints} pt restant)`, 'quest');
        }
      },
      () => this.closeTree()
    );

    this.hud = new HUD(hudRoot, {
      onSelectClass: (id) => {
        this.selectedClass = id;
        this.player.reset(id, this.dungeon.startPos.x, this.dungeon.startPos.z);
        this.hud.forceRefreshModal();
      },
      onStartGame: () => this.startCampaign(),
      onRestart: () => this.startCampaign(),
      onEnterAtlas: () => this.enterAtlasLevel(1),
      onResume: () => {
        if (this.state === 'inventory' || this.state === 'paused') {
          this.state = 'playing';
          this.hud.forceRefreshModal();
        }
      },
      onToggleInventory: () => this.toggleInventory(),
      onToggleTree: () => this.toggleTree(),
      onToggleMute: () => {
        this.audio.toggleMute();
      },
      onUseFlask: (idx) => this.triggerFlask(idx),
      onPickupLoot: (lootId) => this.pickupLootById(lootId),
      onEquipBagItem: (itemId) => {
        const eq = this.player.equipFromBackpack(itemId);
        if (eq) {
          this.audio.playEquip();
          this.pushLog(`Équipé : ${eq.name}`, eq.rarity === 'unique' ? 'unique' : 'loot');
          this.hud.forceRefreshModal();
        }
      },
      onChaosBagItem: (itemId) => {
        const rolled = this.player.applyChaosOrbToBagItem(itemId);
        if (rolled) {
          this.audio.playLootDrop('rare');
          this.pushLog(`Orbe du Chaos → ${rolled.name}`, 'rare');
          this.hud.forceRefreshModal();
        }
      },
      onSalvageBagItem: (itemId) => {
        const gold = this.player.salvageBagItem(itemId);
        if (gold > 0) {
          this.audio.playXpPickup();
          this.pushLog(`Objet vendu : +${gold} Or`, 'system');
          this.hud.forceRefreshModal();
        }
      },
      onReturnMenu: () => {
        this.closeTree();
        this.state = 'menu';
        this.loadLevel(1, 0, true);
        this.hud.forceRefreshModal();
      },
    });

    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());

    this.loadLevel(1, 0, true);
    this.lastTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  private freshStats(): RunStats {
    return {
      actReached: 1,
      atlasTierReached: 0,
      damageDealt: 0,
      enemiesKilled: 0,
      elitesKilled: 0,
      bossesKilled: 0,
      critsLanded: 0,
      lootFound: 0,
      uniquesFound: 0,
      levelReached: 1,
      timeSurvived: 0,
    };
  }

  private handleResize(): void {
    this.renderer3d.resize(window.innerWidth, window.innerHeight);
  }

  private pushLog(text: string, tone: CombatLogEntry['tone'] = 'system'): void {
    this.combatLog.push({ id: seqId++, text, tone });
    if (this.combatLog.length > 18) this.combatLog.shift();
  }

  private startCampaign(): void {
    this.audio.unlock();
    this.closeTree();
    this.runStats = this.freshStats();
    this.combatLog = [];
    this.currentAct = 1;
    this.atlasTier = 0;
    this.player.reset(this.selectedClass, 0, 0);
    this.loadLevel(1, 0, false);
    this.state = 'playing';
    this.hud.forceRefreshModal();
  }

  private enterAtlasLevel(tier: number): void {
    this.audio.unlock();
    this.closeTree();
    this.currentAct = 4;
    this.atlasTier = tier;
    this.runStats.atlasTierReached = Math.max(this.runStats.atlasTierReached, tier);
    this.loadLevel(4, tier, false);
    this.state = 'playing';
    this.hud.forceRefreshModal();
  }

  private loadLevel(actNum: number, atlasTier: number, backdropOnly: boolean): void {
    this.renderer3d.clearVfxAndEntities();
    this.monsters = [];
    this.projectiles = [];
    this.zones = [];
    this.groundLoot = [];
    this.lootMeshes.clear();
    this.floatingDamages = [];
    this.targetElite = null;
    this.bossDefeated = false;
    this.portalOpen = false;

    const actInfo = getActInfo(actNum, atlasTier);
    this.dungeon = generateDungeon(actInfo);
    this.renderer3d.buildDungeonWorld(this.dungeon);

    // Place Corgi at Start Room Waypoint
    this.player.x = this.dungeon.startPos.x;
    this.player.z = this.dungeon.startPos.z;
    this.player.rig.root.position.set(this.player.x, 0, this.player.z);
    this.renderer3d.getEntityGroup().add(this.player.rig.root);
    this.renderer3d.snapCamera(this.player.x, this.player.z);
    revealFogOfWar(this.dungeon, this.player.x, this.player.z, 7);

    if (!backdropOnly) {
      const actScale = actNum <= 3 ? 1 + (actNum - 1) * 0.55 : 2.5 + atlasTier * 0.65;
      for (const sp of this.dungeon.monsterSpawns) {
        const m = new Monster(sp.kind, sp.x, sp.z, sp.rarity, sp.mods, actScale);
        this.monsters.push(m);
        this.renderer3d.getEntityGroup().add(m.rig.root);
      }

      this.zoneBannerTimer = 3.2;
      this.pushLog(`Entrée : ${actInfo.title}`, 'quest');
      this.runStats.actReached = Math.max(this.runStats.actReached, actNum);
    }
  }

  private toggleInventory(): void {
    if (this.state === 'playing') {
      this.state = 'inventory';
      this.hud.forceRefreshModal();
    } else if (this.state === 'inventory') {
      this.state = 'playing';
      this.hud.forceRefreshModal();
    } else if (this.state === 'tree') {
      this.closeTree();
      this.state = 'inventory';
      this.hud.forceRefreshModal();
    }
  }

  private toggleTree(): void {
    if (this.state === 'tree') {
      this.closeTree();
      return;
    }
    if (this.state === 'playing' || this.state === 'inventory') {
      this.state = 'tree';
      this.hud.forceRefreshModal();
      this.passiveTreeUI.mount(this.hud.getTreeContainer(), this.player);
    }
  }

  private closeTree(): void {
    if (this.passiveTreeUI.isOpen()) {
      this.passiveTreeUI.unmount();
    }
    if (this.state === 'tree') {
      this.state = 'playing';
      this.hud.forceRefreshModal();
    }
  }

  private loop(ts: number): void {
    // Schedule next frame FIRST so no transient exception can ever stall the game!
    requestAnimationFrame((next) => this.loop(next));

    try {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.time += dt;

      this.handleShortcuts();

      if (this.state === 'playing') {
        this.updatePlaying(dt);
      } else if (this.state === 'menu') {
        // Live atmospheric camera orbit in menu
        const ox = this.dungeon.startPos.x + Math.cos(this.time * 0.28) * 3.5;
        const oz = this.dungeon.startPos.z + Math.sin(this.time * 0.24) * 3.5;
        this.renderer3d.updateCamera(ox, oz, dt);
        this.renderer3d.updateVfx(dt, this.time);
        this.player.rig.tail.rotation.y = Math.sin(this.time * 8) * 0.45;
      }

      this.renderer3d.render();
      this.renderHud();
      this.input.endFrame();
    } catch (err) {
      console.error('[Path of Corgi] Safe loop guard caught error:', err);
      this.input.endFrame();
    }
  }

  private handleShortcuts(): void {
    if (this.state === 'menu' || this.state === 'gameover' || this.state === 'victory') return;

    if (this.input.wasTreePressed()) {
      this.toggleTree();
      return;
    }
    if (this.input.wasInventoryPressed()) {
      this.toggleInventory();
      return;
    }
    if (this.input.wasEscapePressed()) {
      if (this.state === 'tree') this.closeTree();
      else if (this.state === 'inventory' || this.state === 'paused') {
        this.state = 'playing';
        this.hud.forceRefreshModal();
      } else if (this.state === 'playing') {
        this.state = 'paused';
        this.hud.forceRefreshModal();
      }
    }
  }

  private updatePlaying(dt: number): void {
    this.runStats.timeSurvived += dt;
    this.zoneBannerTimer = Math.max(0, this.zoneBannerTimer - dt);

    if (this.input.wheelDelta !== 0) {
      this.renderer3d.adjustZoom(this.input.wheelDelta * 1.1);
      this.input.wheelDelta = 0;
    }

    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    const moveVec = this.input.getIsometricMoveVector();
    const aimPoint = this.renderer3d.screenToGround(
      this.input.mouseScreen.x,
      this.input.mouseScreen.y,
      viewW,
      viewH
    );

    this.player.update(dt, moveVec, aimPoint, this.dungeon, this.time);
    revealFogOfWar(this.dungeon, this.player.x, this.player.z, 6);

    // Subtle look-ahead camera toward cursor
    const camX = this.player.x + Math.max(-2.2, Math.min(2.2, (aimPoint.x - this.player.x) * 0.14));
    const camZ = this.player.z + Math.max(-2.2, Math.min(2.2, (aimPoint.z - this.player.z) * 0.14));
    this.renderer3d.updateCamera(camX, camZ, dt);

    // Flask hotkeys 1, 2, 3
    if (this.input.wasKeyPressed('Digit1')) this.triggerFlask(0);
    if (this.input.wasKeyPressed('Digit2')) this.triggerFlask(1);
    if (this.input.wasKeyPressed('Digit3')) this.triggerFlask(2);

    // Skills
    if (this.input.isMouseDown(0) && this.player.cdLmb <= 0) {
      this.castSkillLmb(aimPoint);
    }
    if (this.input.wasMousePressed(2) && this.player.cdRmb <= 0) {
      this.castSkillRmb(aimPoint);
    }
    if (this.input.wasSkillEPressed() && this.player.cdE <= 0) {
      this.castSkillE(aimPoint);
    }
    if (this.input.wasSkillRPressed() && this.player.cdR <= 0) {
      this.castSkillR(aimPoint);
    }
    if (this.input.wasDashPressed()) {
      if (this.player.startZoomies(moveVec)) {
        this.audio.playZoomies();
        this.renderer3d.spawnRingVfx(this.player.x, this.player.z, 1.8, 0xfde047, 0.25);
        this.renderer3d.spawnVoxelBurst(this.player.x, 0.4, this.player.z, 0xfacc15, 8, 4.5, 0.14);
        if (this.player.hasUnique('aegis_collar')) {
          const healed = this.player.heal(14);
          if (healed > 0) this.addFloatText(this.player.x, 1.5, this.player.z, `+${healed}`, '#4ade80', 15);
          for (const m of this.monsters) {
            if (m.dead) continue;
            const d = Math.hypot(m.x - this.player.x, m.z - this.player.z);
            if (d < 4.0 && d > 0.1) {
              m.vx += ((m.x - this.player.x) / d) * 10;
              m.vz += ((m.z - this.player.z) / d) * 10;
            }
          }
        }
      }
    }

    // Loot Pickup via F key
    if (this.input.wasPickupPressed()) {
      const nearest = this.getNearestGroundLoot(4.2);
      if (nearest) this.pickupLootById(nearest.id);
    }

    // Check Shrines interaction (walk close to activate!)
    for (const sh of this.renderer3d.shrines) {
      if (sh.used) continue;
      if (Math.hypot(sh.x - this.player.x, sh.z - this.player.z) < 1.8) {
        sh.used = true;
        this.player.heal(this.player.maxHp);
        this.player.mana = this.player.maxMana;
        this.player.warcryBuffTimer = Math.max(this.player.warcryBuffTimer, 8);
        this.audio.playLevelUp();
        this.renderer3d.spawnRingVfx(sh.x, sh.z, 4.5, 0xfacc15, 0.5);
        this.addFloatText(sh.x, 2.2, sh.z, 'AUTEL DE FRÉNÉSIE !', '#fde047', 19);
        this.pushLog('Autel activé : Vie/Mana restaurés + Frénésie 8s !', 'quest');
      }
    }

    // Check End-of-Level Portal entry!
    if (this.portalOpen) {
      const distPortal = Math.hypot(
        this.player.x - this.dungeon.portalPos.x,
        this.player.z - this.dungeon.portalPos.z
      );
      if (distPortal < 1.85) {
        this.audio.playPortal();
        if (this.currentAct < 3) {
          this.currentAct += 1;
          this.loadLevel(this.currentAct, 0, false);
          return;
        } else if (this.currentAct === 3) {
          this.state = 'victory';
          this.hud.forceRefreshModal();
          return;
        } else {
          // Endless Atlas Tier++
          this.enterAtlasLevel(this.atlasTier + 1);
          return;
        }
      }
    }

    // Update Monsters safely
    const monsterCb = {
      onMeleeHitPlayer: (dmg: number, sx: number, sz: number) => this.damagePlayer(dmg, sx, sz),
      onSpawnEnemyProjectile: (
        x: number,
        z: number,
        angle: number,
        speed: number,
        damage: number,
        colorHex: number
      ) => {
        this.spawnProjectile('enemy', 'enemy_orb', x, z, angle, speed, damage, false, false, colorHex);
      },
      onSpawnTelegraphZone: (
        x: number,
        z: number,
        radius: number,
        duration: number,
        damage: number,
        colorHex: number
      ) => {
        this.zones.push({
          id: seqId++,
          x,
          z,
          radius,
          elapsed: 0,
          duration,
          damage,
          colorHex,
          owner: 'enemy',
          tickTimer: 0,
        });
      },
      onBossSummonMinions: (bx: number, bz: number, kind: MonsterKind, count: number) => {
        const actScale = this.currentAct <= 3 ? 1 + (this.currentAct - 1) * 0.5 : 2.4 + this.atlasTier * 0.6;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + Math.random();
          const sx = bx + Math.cos(a) * 2.8;
          const sz = bz + Math.sin(a) * 2.8;
          if (!isWalkable(this.dungeon, sx, sz, 0.5)) continue;
          const m = new Monster(kind, sx, sz, 'normal', [], actScale);
          m.aggroed = true;
          this.monsters.push(m);
          this.renderer3d.getEntityGroup().add(m.rig.root);
          this.renderer3d.spawnRingVfx(sx, sz, 1.5, 0xc026d3, 0.4);
        }
        this.addFloatText(bx, 2.8, bz, 'INVOCATION !', '#e879f9', 18);
      },
    };

    for (const m of this.monsters) {
      if (!m.dead) {
        m.update(dt, this.player.x, this.player.z, this.dungeon, monsterCb);
      }
    }

    // Soft separation among alive monsters
    for (let i = 0; i < this.monsters.length; i++) {
      const a = this.monsters[i];
      if (a.dead) continue;
      for (let j = i + 1; j < this.monsters.length; j++) {
        const b = this.monsters[j];
        if (b.dead) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minD = a.radius + b.radius;
        const dSq = dx * dx + dz * dz;
        if (dSq > 0.0005 && dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.45;
          const nx = dx / d;
          const nz = dz / d;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
        }
      }
    }

    this.updateProjectiles(dt);
    this.updateZones(dt);

    // SAFE DEDICATED DEATH SWEEP (zero mid-loop array splicing bugs!)
    this.sweepDeadMonsters();

    // Animate 3D ground loot
    for (const loot of this.groundLoot) {
      loot.bobPhase += dt * 3;
      const mesh = this.lootMeshes.get(loot.id);
      if (mesh) {
        const spin = mesh.getObjectByName('loot_spin');
        if (spin) {
          spin.rotation.y += dt * 2.2;
          spin.position.y = Math.sin(loot.bobPhase) * 0.14;
        }
      }
    }

    // Floating damage numbers update
    for (let i = this.floatingDamages.length - 1; i >= 0; i--) {
      const f = this.floatingDamages[i];
      f.life -= dt;
      f.y += dt * 1.45;
      if (f.life <= 0) this.floatingDamages.splice(i, 1);
    }

    this.renderer3d.updateVfx(dt, this.time);
  }

  private triggerFlask(idx: 0 | 1 | 2): void {
    if (this.player.useFlask(idx)) {
      this.audio.playFlask();
      const colors = [0xef4444, 0x3b82f6, 0x10b981];
      this.renderer3d.spawnRingVfx(this.player.x, this.player.z, 1.6, colors[idx], 0.35);
      const labels = ['+VIE', '+MANA', 'VIF-ARGENT !'];
      const hexTxt = ['#4ade80', '#60a5fa', '#34d399'];
      this.addFloatText(this.player.x, 1.8, this.player.z, labels[idx], hexTxt[idx], 15);
    }
  }

  // ============== PLAYER SKILLS ==============
  private rollCrit(baseDamage: number): { dmg: number; isCrit: boolean } {
    const stats = this.player.getStats();
    const isCrit = Math.random() < stats.critChance;
    const raw = baseDamage * (0.92 + Math.random() * 0.16) * (isCrit ? stats.critMulti : 1);
    return { dmg: Math.max(1, Math.round(raw)), isCrit };
  }

  private castSkillLmb(aim: { x: number; z: number }): void {
    const stats = this.player.getStats();
    const sk = this.player.classDef.skills.lmb;
    this.player.cdLmb = sk.cooldown / Math.max(0.4, stats.attackSpeed);
    this.player.swingAnimTimer = 0.18;
    this.player.swingDir *= -1;

    const weaponKind = this.player.getWeaponKind();
    const angle = Math.atan2(aim.x - this.player.x, aim.z - this.player.z);

    if (weaponKind === 'bow') {
      // Piercing Runic Arrow(s)
      this.audio.playBowShot();
      const count = 1 + stats.extraProjectiles;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.12;
        const { dmg, isCrit } = this.rollCrit(stats.projectileDamage);
        this.spawnProjectile(
          'player',
          'arrow',
          this.player.x,
          this.player.z,
          angle + off,
          19,
          dmg,
          isCrit,
          false,
          0xfb923c
        );
      }
      return;
    }

    if (weaponKind === 'staff') {
      // Chain Lightning Arc (inspired by image_3!)
      this.audio.playLightning();
      const range = 10.5 * stats.aoeScale;
      const first = this.findNearestEnemyToPoint(aim.x, aim.z, 5.5, range);
      if (!first) {
        // Zap visually toward cursor anyway
        this.renderer3d.spawnLightningBolt(
          this.player.x,
          this.player.z,
          this.player.x + Math.sin(angle) * 6.5,
          this.player.z + Math.cos(angle) * 6.5,
          0x93c5fd
        );
        return;
      }
      const chains = 3 + (this.player.hasUnique('stormcaller_staff') ? 2 : 0);
      const hitSet = new Set<number>();
      let curr: Monster | null = first;
      let prevX = this.player.x;
      let prevZ = this.player.z;

      for (let c = 0; c < chains && curr; c++) {
        hitSet.add(curr.id);
        this.renderer3d.spawnLightningBolt(prevX, prevZ, curr.x, curr.z, 0xa5b4fc);
        const { dmg, isCrit } = this.rollCrit(stats.spellDamage * (1 - c * 0.12));
        this.damageMonster(curr, dmg, isCrit, 0, 0, 'lightning');
        prevX = curr.x;
        prevZ = curr.z;
        curr = this.findNextChainTarget(prevX, prevZ, hitSet, 5.5);
      }
      return;
    }

    // Greatsword or Warhammer Cleave!
    this.audio.playSwordSwing(weaponKind === 'warhammer' ? 0.8 : 1.02);
    const cleaveRange = (weaponKind === 'warhammer' ? 3.2 : 3.55) * stats.aoeScale;
    const rarityHex = RARITY_META[this.player.equipment.weapon?.rarity ?? 'common'].beamHex;
    this.renderer3d.spawnSlashVfx(this.player.x, this.player.z, angle, cleaveRange, rarityHex);

    // Check breakable crates too!
    this.damageCratesNear(
      this.player.x + Math.sin(angle) * 1.6,
      this.player.z + Math.cos(angle) * 1.6,
      cleaveRange * 0.8
    );

    let hitAny = false;
    for (const m of this.monsters) {
      if (m.dead) continue;
      const dx = m.x - this.player.x;
      const dz = m.z - this.player.z;
      const dist = Math.hypot(dx, dz);
      if (dist > cleaveRange + m.radius) continue;

      const angToM = Math.atan2(dx, dz);
      let diff = angToM - angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      if (Math.abs(diff) <= 1.15 || dist < m.radius + 1.2) {
        hitAny = true;
        let mult = weaponKind === 'warhammer' ? 1.12 : 1.0;
        if (this.player.hasUnique('excalicorgi') && m.hp < m.maxHp) mult *= 1.35;
        const { dmg, isCrit } = this.rollCrit(stats.meleeDamage * mult);
        const nx = dist > 0.05 ? dx / dist : Math.sin(angle);
        const nz = dist > 0.05 ? dz / dist : Math.cos(angle);
        this.damageMonster(m, dmg, isCrit, nx * 6.5, nz * 6.5, 'physical');
      }
    }

    // Melee hit restores slight Mana like PoE!
    if (hitAny && !stats.bloodMagic) {
      this.player.mana = Math.min(this.player.maxMana, this.player.mana + 5);
    }
  }

  private castSkillRmb(aim: { x: number; z: number }): void {
    const sk = this.player.classDef.skills.rmb;
    if (!this.player.canPaySkillCost(sk.manaCost)) {
      this.addFloatText(this.player.x, 1.9, this.player.z, 'MANA INSUFFISANT', '#60a5fa', 13);
      return;
    }
    const stats = this.player.getStats();
    this.player.paySkillCost(sk.manaCost);
    this.player.cdRmb = sk.cooldown * (1 - stats.cooldownReduction);

    const angle = Math.atan2(aim.x - this.player.x, aim.z - this.player.z);

    if (this.player.classId === 'ranger') {
      // 5+ Arrow Fan Volley (image_4!)
      this.audio.playBowShot();
      const count = 5 + stats.extraProjectiles;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.14;
        const { dmg, isCrit } = this.rollCrit(stats.projectileDamage * 1.18);
        this.spawnProjectile(
          'player',
          'arrow',
          this.player.x,
          this.player.z,
          angle + off,
          20,
          dmg,
          isCrit,
          true,
          0xfacc15
        );
      }
      return;
    }

    // Arcane Bark / Seismic Quake / Holy Bark Circular AoE!
    this.audio.playArcaneBark();
    this.renderer3d.shake(0.45, 0.22);
    const radius = 5.4 * stats.aoeScale;
    const color =
      this.player.classId === 'marauder'
        ? 0xf97316
        : this.player.classId === 'templar'
          ? 0xfacc15
          : 0x60a5fa;
    this.renderer3d.spawnRingVfx(this.player.x, this.player.z, radius, color, 0.42);
    this.renderer3d.spawnVoxelBurst(this.player.x, 0.5, this.player.z, color, 16, 7.5, 0.2);
    this.addFloatText(
      this.player.x,
      2.1,
      this.player.z,
      this.player.classId === 'marauder' ? 'SECOUSSE !' : 'WOUF !',
      '#fde68a',
      20
    );

    if (this.player.classId === 'templar') {
      const healed = this.player.heal(Math.round(this.player.maxHp * 0.12));
      if (healed > 0) this.addFloatText(this.player.x, 1.5, this.player.z, `+${healed}`, '#4ade80', 15);
    }

    this.damageCratesNear(this.player.x, this.player.z, radius);

    const base =
      this.player.classId === 'marauder' ? stats.meleeDamage * 1.6 : stats.spellDamage * 1.65;
    for (const m of this.monsters) {
      if (m.dead) continue;
      const dx = m.x - this.player.x;
      const dz = m.z - this.player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius + m.radius) {
        const { dmg, isCrit } = this.rollCrit(base);
        const nx = dist > 0.05 ? dx / dist : 1;
        const nz = dist > 0.05 ? dz / dist : 0;
        m.stunTimer = Math.max(m.stunTimer, m.isBoss ? 0.2 : 0.65);
        this.damageMonster(m, dmg, isCrit, nx * 13, nz * 13, 'arcane');
      }
    }
  }

  private castSkillE(aim: { x: number; z: number }): void {
    const sk = this.player.classDef.skills.e;
    if (!this.player.canPaySkillCost(sk.manaCost)) {
      this.addFloatText(this.player.x, 1.9, this.player.z, 'MANA INSUFFISANT', '#60a5fa', 13);
      return;
    }
    const stats = this.player.getStats();
    this.player.paySkillCost(sk.manaCost);
    this.player.cdE = sk.cooldown * (1 - stats.cooldownReduction);
    this.audio.playSpectralBone();

    const angle = Math.atan2(aim.x - this.player.x, aim.z - this.player.z);
    const count = 1 + stats.extraProjectiles;

    if (this.player.classId === 'sorcerer') {
      // Slow piercing Void/Storm Orb
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.18;
        const { dmg, isCrit } = this.rollCrit(stats.spellDamage * 1.85);
        this.spawnProjectile(
          'player',
          'void_orb',
          this.player.x,
          this.player.z,
          angle + off,
          9.5,
          dmg,
          isCrit,
          true,
          0xa855f7
        );
      }
    } else if (this.player.classId === 'ranger') {
      // Exploding Lightning Arrow
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.14;
        const { dmg, isCrit } = this.rollCrit(stats.projectileDamage * 1.75);
        this.spawnProjectile(
          'player',
          'lightning_arrow',
          this.player.x,
          this.player.z,
          angle + off,
          21,
          dmg,
          isCrit,
          false,
          0x38bdf8
        );
      }
    } else {
      // Classic Flaming Piercing Spectral Bone!
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.14;
        const { dmg, isCrit } = this.rollCrit(stats.baseDamage * 1.8);
        this.spawnProjectile(
          'player',
          'bone',
          this.player.x,
          this.player.z,
          angle + off,
          17.5,
          dmg,
          isCrit,
          true,
          0xfb923c
        );
      }
    }
  }

  private castSkillR(aim: { x: number; z: number }): void {
    const sk = this.player.classDef.skills.r;
    if (!this.player.canPaySkillCost(sk.manaCost)) {
      this.addFloatText(this.player.x, 1.9, this.player.z, 'MANA INSUFFISANT', '#60a5fa', 13);
      return;
    }
    const stats = this.player.getStats();
    this.player.paySkillCost(sk.manaCost);
    this.player.cdR = sk.cooldown * (1 - stats.cooldownReduction);

    if (this.player.classId === 'marauder') {
      // Warcry buff + instant heal
      this.audio.playArcaneBark();
      this.player.warcryBuffTimer = 6.0;
      const healed = this.player.heal(Math.round(this.player.maxHp * 0.22));
      this.renderer3d.spawnRingVfx(this.player.x, this.player.z, 4.2, 0xef4444, 0.45);
      this.addFloatText(this.player.x, 2.2, this.player.z, `CRI DE GUERRE ! +${healed}`, '#fca5a5', 18);
    } else if (this.player.classId === 'templar') {
      // Consecrated Ground zone under feet
      this.audio.playLevelUp();
      this.zones.push({
        id: seqId++,
        x: this.player.x,
        z: this.player.z,
        radius: 4.5 * stats.aoeScale,
        elapsed: 0,
        duration: 5.5,
        damage: Math.round(stats.spellDamage * 0.8),
        colorHex: 0xfacc15,
        owner: 'player_holy',
        tickTimer: 0,
      });
      this.addFloatText(this.player.x, 2.0, this.player.z, 'SOL CONSACRÉ !', '#fde047', 17);
    } else {
      // Ranger Rain of Fangs OR Sorcerer Lightning Storm at cursor!
      this.audio.playLightning();
      this.zones.push({
        id: seqId++,
        x: aim.x,
        z: aim.z,
        radius: 4.4 * stats.aoeScale,
        elapsed: 0,
        duration: 3.4,
        damage: Math.round(
          (this.player.classId === 'ranger' ? stats.projectileDamage : stats.spellDamage) * 0.95
        ),
        colorHex: this.player.classId === 'ranger' ? 0xfb923c : 0x60a5fa,
        owner: 'player_rain',
        tickTimer: 0,
      });
    }
  }

  private spawnProjectile(
    owner: 'player' | 'enemy',
    kind: Projectile3D['kind'],
    x: number,
    z: number,
    angle: number,
    speed: number,
    damage: number,
    isCrit: boolean,
    pierce: boolean,
    colorHex: number
  ): void {
    const mesh = new THREE.Group();
    if (kind === 'bone') {
      addVoxelBox(mesh, 0.16, 0.14, 0.72, 0, 0.65, 0, 0xfffbeb, colorHex, 1.1);
      addVoxelBox(mesh, 0.34, 0.16, 0.16, 0, 0.65, 0.32, 0xfffbeb, colorHex, 1.1);
      addVoxelBox(mesh, 0.34, 0.16, 0.16, 0, 0.65, -0.32, 0xfffbeb, colorHex, 1.1);
    } else if (kind === 'arrow' || kind === 'lightning_arrow') {
      addVoxelBox(mesh, 0.1, 0.1, 0.9, 0, 0.7, 0, colorHex, colorHex, 1.6);
      addVoxelBox(mesh, 0.2, 0.1, 0.2, 0, 0.7, 0.42, 0xffffff, colorHex, 2.0);
    } else if (kind === 'void_orb') {
      addVoxelBox(mesh, 0.55, 0.55, 0.55, 0, 0.75, 0, colorHex, colorHex, 1.8);
    } else {
      // Enemy orb
      addVoxelBox(mesh, 0.34, 0.34, 0.34, 0, 0.7, 0, colorHex, colorHex, 1.7);
    }
    mesh.position.set(x, 0, z);
    mesh.rotation.y = angle;
    this.renderer3d.getEntityGroup().add(mesh);

    this.projectiles.push({
      id: seqId++,
      owner,
      kind,
      x,
      z,
      vx: Math.sin(angle) * speed,
      vz: Math.cos(angle) * speed,
      radius: kind === 'void_orb' ? 0.75 : kind === 'bone' ? 0.52 : 0.4,
      damage,
      isCrit,
      pierce,
      life: owner === 'enemy' ? 2.8 : 1.6,
      hitIds: new Set<number>(),
      mesh,
    });
  }

  private updateProjectiles(dt: number): void {
    const stats = this.player.getStats();

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, 0, p.z);
      if (p.kind === 'bone' || p.kind === 'void_orb') {
        p.mesh.rotation.y += dt * 12;
      }

      let destroy = p.life <= 0 || !isWalkable(this.dungeon, p.x, p.z, 0.22);

      if (!destroy && p.owner === 'player') {
        this.damageCratesNear(p.x, p.z, 0.9);
        for (const m of this.monsters) {
          if (m.dead || p.hitIds.has(m.id)) continue;
          const dist = Math.hypot(m.x - p.x, m.z - p.z);
          if (dist <= p.radius + m.radius) {
            p.hitIds.add(m.id);
            let dmg = p.damage;
            if (stats.pointBlank) {
              const dPlayer = Math.hypot(m.x - this.player.x, m.z - this.player.z);
              if (dPlayer < 7.5) dmg = Math.round(dmg * 1.25);
            }
            const spd = Math.max(1, Math.hypot(p.vx, p.vz));
            this.damageMonster(
              m,
              dmg,
              p.isCrit,
              (p.vx / spd) * 4.5,
              (p.vz / spd) * 4.5,
              p.kind === 'lightning_arrow' ? 'lightning' : 'fire'
            );

            if (p.kind === 'lightning_arrow') {
              this.renderer3d.spawnRingVfx(p.x, p.z, 3.2, 0x38bdf8, 0.3);
              this.triggerChainLightningFrom(m, 3);
            }

            if (!p.pierce) {
              destroy = true;
              break;
            }
          }
        }
      } else if (!destroy && p.owner === 'enemy') {
        const dist = Math.hypot(this.player.x - p.x, this.player.z - p.z);
        if (dist <= p.radius + this.player.radius * 0.85) {
          this.damagePlayer(p.damage, p.x, p.z);
          destroy = true;
        }
      }

      if (destroy) {
        this.renderer3d.spawnVoxelBurst(p.x, 0.7, p.z, p.owner === 'enemy' ? 0xd946ef : 0xfb923c, 5, 4, 0.12);
        this.renderer3d.getEntityGroup().remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateZones(dt: number): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.elapsed += dt;
      const prog = Math.min(1, z.elapsed / z.duration);
      this.renderer3d.syncTelegraphZone(z.id, z.x, z.z, z.radius, prog, z.colorHex);

      if (z.owner === 'player_holy' || z.owner === 'player_rain') {
        z.tickTimer -= dt;
        if (z.tickTimer <= 0) {
          z.tickTimer = 0.55;
          if (z.owner === 'player_holy') {
            if (Math.hypot(this.player.x - z.x, this.player.z - z.z) <= z.radius) {
              this.player.heal(10);
              this.player.mana = Math.min(this.player.maxMana, this.player.mana + 6);
            }
          } else {
            this.renderer3d.spawnLightningBolt(
              z.x + (Math.random() - 0.5) * z.radius,
              z.z + (Math.random() - 0.5) * z.radius,
              z.x + (Math.random() - 0.5) * z.radius,
              z.z + (Math.random() - 0.5) * z.radius,
              z.colorHex
            );
          }

          for (const m of this.monsters) {
            if (m.dead) continue;
            if (Math.hypot(m.x - z.x, m.z - z.z) <= z.radius + m.radius) {
              const { dmg, isCrit } = this.rollCrit(z.damage);
              this.damageMonster(m, dmg, isCrit, 0, 0, 'arcane');
            }
          }
        }
      }

      if (z.elapsed >= z.duration) {
        this.renderer3d.removeTelegraphZone(z.id);
        if (z.owner === 'enemy') {
          this.audio.playSlam();
          this.renderer3d.shake(0.45, 0.2);
          this.renderer3d.spawnRingVfx(z.x, z.z, z.radius, z.colorHex, 0.35);
          this.renderer3d.spawnVoxelBurst(z.x, 0.4, z.z, z.colorHex, 14, 6.5, 0.2);
          if (Math.hypot(this.player.x - z.x, this.player.z - z.z) <= z.radius + this.player.radius * 0.7) {
            this.damagePlayer(z.damage, z.x, z.z);
          }
        }
        this.zones.splice(i, 1);
      }
    }
  }

  private damageMonster(
    m: Monster,
    damage: number,
    isCrit: boolean,
    kbX: number,
    kbZ: number,
    element: 'physical' | 'arcane' | 'fire' | 'lightning'
  ): void {
    if (m.dead) return;
    const stats = this.player.getStats();

    m.applyDamage(damage, kbX, kbZ);
    if (m.rarity === 'rare' || m.rarity === 'magic') {
      this.targetElite = m;
    }

    this.runStats.damageDealt += damage;
    if (isCrit) {
      this.runStats.critsLanded++;
      this.renderer3d.shake(0.24, 0.12);
    }
    this.audio.playHit(isCrit);

    // Lifesteal
    if (stats.lifesteal > 0) {
      const steal = Math.max(1, Math.round(damage * stats.lifesteal));
      this.player.heal(steal);
    }

    const txtColor = isCrit
      ? '#fde047'
      : element === 'lightning'
        ? '#7dd3fc'
        : element === 'arcane'
          ? '#c4b5fd'
          : element === 'fire'
            ? '#fdba74'
            : '#ffffff';

    this.addFloatText(m.x, 1.9, m.z, isCrit ? `${damage}!` : `${damage}`, txtColor, isCrit ? 22 : 16);

    const hitVoxelCol =
      m.kind === 'skeleton' || m.kind === 'golem'
        ? 0xe7e5e4
        : m.kind === 'spider' || m.kind === 'boss_gorgath'
          ? 0x4ade80
          : 0xdc2626;
    this.renderer3d.spawnVoxelBurst(m.x, 0.9, m.z, hitVoxelCol, isCrit ? 8 : 4, 5.0, 0.14);

    // Keystone: Storm Heart (Crits trigger Chain Lightning!) — safe because dead monsters aren't spliced mid-loop!
    if (isCrit && stats.stormHeart && element !== 'lightning') {
      this.triggerChainLightningFrom(m, 2);
    }
  }

  private triggerChainLightningFrom(origin: Monster, maxTargets: number): void {
    const targets = this.monsters
      .filter((e) => !e.dead && e.id !== origin.id && Math.hypot(e.x - origin.x, e.z - origin.z) < 6.5)
      .slice(0, maxTargets);
    if (targets.length === 0) return;

    this.audio.playLightning();
    const dmg = Math.round(this.player.getStats().spellDamage * 0.65);
    for (const t of targets) {
      this.renderer3d.spawnLightningBolt(origin.x, origin.z, t.x, t.z, 0x38bdf8);
      this.damageMonster(t, dmg, false, 0, 0, 'lightning');
    }
  }

  /** Safe dedicated cleanup pass for all dead monsters — 100% crash-proof! */
  private sweepDeadMonsters(): void {
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      if (!m.dead) continue;

      this.renderer3d.getEntityGroup().remove(m.rig.root);
      this.monsters.splice(i, 1);

      this.runStats.enemiesKilled++;
      if (m.rarity === 'rare' || m.rarity === 'magic') this.runStats.elitesKilled++;
      if (m.isBoss) this.runStats.bossesKilled++;

      this.audio.playEnemyDeath(m.isBoss);
      this.player.refillFlasksOnKill(m.isBoss ? 30 : m.rarity === 'rare' ? 14 : 6);

      // Chunky 3D Voxel Death Shatter!
      const burstCol =
        m.kind === 'skeleton' || m.kind === 'golem'
          ? 0xe7e5e4
          : m.kind === 'spider' || m.kind === 'boss_gorgath'
            ? 0x22c55e
            : m.isBoss
              ? 0xf43f5e
              : 0x991b1b;
      this.renderer3d.spawnVoxelBurst(m.x, 1.0, m.z, burstCol, m.isBoss ? 36 : 14, m.isBoss ? 9 : 6, 0.22);

      // XP & Level-Up
      if (this.player.gainXp(m.xpValue)) {
        this.runStats.levelReached = this.player.level;
        this.audio.playLevelUp();
        this.renderer3d.spawnRingVfx(this.player.x, this.player.z, 4.2, 0xfacc15, 0.55);
        this.addFloatText(this.player.x, 2.4, this.player.z, `NIVEAU ${this.player.level} ! (+1 PT PASSIF)`, '#fde047', 21);
        this.pushLog(`Niveau ${this.player.level} atteint ! +1 point d'Arbre (P)`, 'quest');
      }

      // Drop Equipment & Chaos Orbs
      this.rollLootDrop(m.x, m.z, m.rarity);

      // Boss Defeated -> Spawn Exit Portal + Bonus Passive Point!
      if (m.isBoss) {
        this.bossDefeated = true;
        this.portalOpen = true;
        this.player.passivePoints += 1;
        this.renderer3d.spawnEndPortal(this.dungeon.portalPos.x, this.dungeon.portalPos.z);
        this.audio.playPortal();
        this.pushLog(`${m.name} vaincu ! +1 Point Passif · Portail ouvert !`, 'unique');
        this.addFloatText(m.x, 2.8, m.z, 'PORTAIL OUVERT ! (+1 PASSIF)', '#7dd3fc', 22);
      }
    }
  }

  private rollLootDrop(x: number, z: number, source: 'normal' | 'magic' | 'rare' | 'boss' | 'crate'): void {
    const ilvl = this.currentAct <= 3 ? this.currentAct * 2 : 6 + this.atlasTier * 2;
    const dropChance =
      source === 'boss' ? 1.0 : source === 'rare' ? 0.95 : source === 'magic' ? 0.42 : source === 'crate' ? 0.55 : 0.16;

    if (Math.random() < dropChance) {
      const minRarity =
        source === 'boss' ? 'unique' : source === 'rare' ? 'rare' : source === 'magic' ? 'magic' : undefined;
      const item = generateEquipmentItem(ilvl, minRarity, this.player.classDef.weaponKind);
      this.spawnGroundEquipment(x, z, item);

      if (source === 'boss') {
        const bonus = generateEquipmentItem(ilvl + 1, 'rare', this.player.classDef.weaponKind);
        this.spawnGroundEquipment(x + 1.4, z + 0.8, bonus);
      }
    }

    // Chaos Orb Currency Drops!
    const chaosChance = source === 'boss' ? 1.0 : source === 'rare' ? 0.35 : source === 'crate' ? 0.2 : 0.04;
    if (Math.random() < chaosChance) {
      const id = `loot-${seqId++}`;
      const lx = x + (Math.random() - 0.5) * 1.4;
      const lz = z + (Math.random() - 0.5) * 1.4;
      this.groundLoot.push({ id, kind: 'chaos_orb', x: lx, z: lz, bobPhase: Math.random() * 6 });
      const mesh = createLootBeamMesh('rare', true);
      mesh.position.set(lx, 0, lz);
      this.renderer3d.getEntityGroup().add(mesh);
      this.lootMeshes.set(id, mesh);
      this.audio.playLootDrop('rare');
      this.pushLog('Loot : Orbe du Chaos !', 'rare');
    }
  }

  private spawnGroundEquipment(x: number, z: number, item: ReturnType<typeof generateEquipmentItem>): void {
    const id = item.id;
    const lx = x + (Math.random() - 0.5) * 1.4;
    const lz = z + (Math.random() - 0.5) * 1.4;
    this.groundLoot.push({ id, kind: 'equipment', item, x: lx, z: lz, bobPhase: Math.random() * 6 });

    const mesh = createLootBeamMesh(item.rarity, false);
    mesh.position.set(lx, 0, lz);
    this.renderer3d.getEntityGroup().add(mesh);
    this.lootMeshes.set(id, mesh);

    this.audio.playLootDrop(item.rarity);
    this.runStats.lootFound++;
    if (item.rarity === 'unique') {
      this.runStats.uniquesFound++;
      this.pushLog(`★ UNIQUE : ${item.name} !`, 'unique');
    } else if (item.rarity === 'rare') {
      this.pushLog(`Loot : ${item.name} [Rare]`, 'rare');
    }
  }

  private getNearestGroundLoot(maxDist: number): GroundLoot | null {
    let best: GroundLoot | null = null;
    let bestD = maxDist;
    for (const l of this.groundLoot) {
      const d = Math.hypot(l.x - this.player.x, l.z - this.player.z);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return best;
  }

  private pickupLootById(lootId: string): void {
    const idx = this.groundLoot.findIndex((l) => l.id === lootId);
    if (idx === -1) return;
    const loot = this.groundLoot[idx];

    if (loot.kind === 'chaos_orb') {
      this.player.chaosOrbs += 1;
      this.audio.playEquip();
      this.pushLog('Ramassé : Orbe du Chaos (+1)', 'rare');
    } else if (loot.item) {
      if (!this.player.addItemToBackpack(loot.item)) {
        this.addFloatText(this.player.x, 2.0, this.player.z, 'SAC PLEIN !', '#f87171', 16);
        return;
      }
      this.audio.playEquip();
      this.pushLog(`Sac : ${loot.item.name}`, loot.item.rarity === 'unique' ? 'unique' : 'loot');
    }

    this.groundLoot.splice(idx, 1);
    const mesh = this.lootMeshes.get(lootId);
    if (mesh) {
      this.renderer3d.getEntityGroup().remove(mesh);
      this.lootMeshes.delete(lootId);
    }
    if (this.state === 'inventory') this.hud.forceRefreshModal();
  }

  private damageCratesNear(x: number, z: number, radius: number): void {
    for (const crate of this.renderer3d.crates) {
      if (crate.broken) continue;
      if (Math.hypot(crate.x - x, crate.z - z) <= radius) {
        crate.broken = true;
        crate.mesh.visible = false;
        this.audio.playEnemyDeath(false);
        this.renderer3d.spawnVoxelBurst(crate.x, 0.5, crate.z, 0x854d0e, 10, 5.5, 0.18);
        this.player.gold += 12 + Math.floor(Math.random() * 14);
        this.rollLootDrop(crate.x, crate.z, 'crate');
      }
    }
  }

  private damagePlayer(rawDmg: number, sx: number, sz: number): void {
    const taken = this.player.takeDamage(rawDmg);
    if (taken <= 0) return;
    this.audio.playPlayerHurt();
    this.renderer3d.shake(0.38, 0.2);
    this.addFloatText(this.player.x, 1.9, this.player.z, `-${taken}`, '#ef4444', 19);
    this.renderer3d.spawnVoxelBurst(this.player.x, 0.7, this.player.z, 0xdc2626, 6, 4.5, 0.14);
    void sx;
    void sz;

    if (this.player.hp <= 0) {
      this.state = 'gameover';
      this.hud.forceRefreshModal();
    }
  }

  private findNearestEnemyToPoint(px: number, pz: number, maxFromPoint: number, maxFromPlayer: number): Monster | null {
    let best: Monster | null = null;
    let bestScore = Infinity;
    for (const m of this.monsters) {
      if (m.dead) continue;
      const dPlayer = Math.hypot(m.x - this.player.x, m.z - this.player.z);
      if (dPlayer > maxFromPlayer) continue;
      const dCursor = Math.hypot(m.x - px, m.z - pz);
      if (dCursor < maxFromPoint && dCursor < bestScore) {
        bestScore = dCursor;
        best = m;
      }
    }
    return best;
  }

  private findNextChainTarget(x: number, z: number, exclude: Set<number>, maxDist: number): Monster | null {
    let best: Monster | null = null;
    let bestD = maxDist;
    for (const m of this.monsters) {
      if (m.dead || exclude.has(m.id)) continue;
      const d = Math.hypot(m.x - x, m.z - z);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  private addFloatText(x: number, y: number, z: number, text: string, color: string, size: number): void {
    this.floatingDamages.push({
      id: seqId++,
      x: x + (Math.random() - 0.5) * 0.4,
      y,
      z: z + (Math.random() - 0.5) * 0.4,
      text,
      color,
      size,
      life: 0.75,
      maxLife: 0.75,
    });
  }

  private renderHud(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const boss =
      this.monsters.find(
        (m) =>
          m.isBoss &&
          !m.dead &&
          (m.aggroed || Math.hypot(m.x - this.player.x, m.z - this.player.z) < 17)
      ) ?? null;

    const nearestLoot = this.getNearestGroundLoot(4.2);
    const lootViews: GroundLootView[] = [];
    for (const l of this.groundLoot) {
      const dist = Math.hypot(l.x - this.player.x, l.z - this.player.z);
      if (dist > 15) continue;
      const proj = this.renderer3d.worldToScreen(l.x, 1.4, l.z, vw, vh);
      if (!proj.visible) continue;
      lootViews.push({
        loot: l,
        screenX: proj.x,
        screenY: proj.y,
        isNearest: nearestLoot?.id === l.id,
      });
    }

    const damageViews: FloatingDamageView[] = [];
    for (const f of this.floatingDamages) {
      const proj = this.renderer3d.worldToScreen(f.x, f.y, f.z, vw, vh);
      if (!proj.visible) continue;
      damageViews.push({
        id: f.id,
        x: proj.x,
        y: proj.y,
        text: f.text,
        color: f.color,
        size: f.size,
        opacity: Math.max(0, Math.min(1, (f.life / f.maxLife) * 1.4)),
      });
    }

    this.hud.render({
      state: this.state,
      selectedClass: this.selectedClass,
      player: this.player,
      dungeon: this.dungeon,
      boss,
      targetElite: this.targetElite,
      bossDefeated: this.bossDefeated,
      portalOpen: this.portalOpen,
      zoneBannerTimer: this.zoneBannerTimer,
      combatLog: this.combatLog,
      lootViews,
      damageViews,
      runStats: this.runStats,
      muted: this.audio.muted,
    });
  }
}

new PathOfCorgiGame();
