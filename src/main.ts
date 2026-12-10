import './style.css';
import * as THREE from 'three';
import {
  RARITY_META,
  type ClassId,
  type CombatLogEntry,
  type ControlMode,
  type GameState,
  type GroundLoot,
  type MonsterKind,
  type RunStats,
  type SupportGemItem,
} from './types';
import { Input } from './core/Input';
import { AudioSynth } from './core/Audio';
import { rollRandomSupportGem, SUPPORT_GEM_DEFS } from './data/Gems';
import { generateEquipmentItem } from './data/Items';
import { addVoxelBox, createLootBeamMesh } from './voxel/VoxelModels';
import {
  generateCampOrHideout,
  generateDungeon,
  getActInfo,
  isWalkable,
  revealFogOfWar,
  type GeneratedDungeon,
} from './world/DungeonGenerator';
import { DungeonRenderer, type WorldEventNode } from './world/DungeonRenderer';
import { Player } from './entities/Player';
import { Monster } from './entities/Monster';
import {
  HUD,
  type FloatingDamageView,
  type GroundLootView,
  type WorldEventView,
} from './ui/HUD';
import { PassiveTreeUI } from './ui/PassiveTreeUI';
import { MobileControls } from './ui/MobileControls';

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
  chainCount: number;
  lifestealBonus: number;
  knockMult: number;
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
  lifestealBonus: number;
}

interface EchoCast {
  delay: number;
  fn: () => void;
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
  private echoes: EchoCast[] = [];
  private groundLoot: GroundLoot[] = [];
  private lootMeshes = new Map<string, THREE.Group>();
  private floatingDamages: FloatingDamage3D[] = [];
  private combatLog: CombatLogEntry[] = [];

  private hud: HUD;
  private passiveTreeUI: PassiveTreeUI;
  private mobileControls: MobileControls;

  private state: GameState = 'menu';
  private selectedClass: ClassId = 'templar';
  private controlMode: ControlMode = 'wasd';
  private clickMoveTarget: { x: number; z: number } | null = null;
  private clickAttackTarget: Monster | null = null;
  private hoveredMonster: Monster | null = null;

  private currentAct = 0; // 0 = Camp/Hideout, 1-3 = Campaign Acts, 4 = Atlas Endless
  private atlasTier = 0;
  private bossDefeated = false;
  private portalOpen = false;
  private zoneBannerTimer = 0;
  private hitStopTimer = 0;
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
    this.mobileControls = new MobileControls(
      document.getElementById('app') ?? document.body,
      () => this.audio.unlock()
    );
    this.player = new Player(this.selectedClass);
    this.dungeon = generateCampOrHideout(false);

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
      onStartGame: (startInCamp) => this.startNewRun(startInCamp),
      onRestart: () => this.startNewRun(true),
      onEnterAct: (actNum, tier = 0) => this.enterDungeonAct(actNum, tier),
      onEnterCamp: () => this.enterCampHub(),
      onResume: () => {
        if (
          this.state === 'inventory' ||
          this.state === 'gems' ||
          this.state === 'vendor' ||
          this.state === 'mapdevice' ||
          this.state === 'paused'
        ) {
          this.state = 'playing';
          this.hud.forceRefreshModal();
        }
      },
      onToggleInventory: () => this.togglePanel('inventory'),
      onToggleGems: () => this.togglePanel('gems'),
      onToggleTree: () => this.toggleTree(),
      onToggleControlMode: () => {
        this.controlMode = this.controlMode === 'wasd' ? 'click' : 'wasd';
        this.clickMoveTarget = null;
        this.clickAttackTarget = null;
        this.pushLog(
          this.controlMode === 'click'
            ? 'Contrôles : Mode Clic PoE (Clic gauche = déplacer / attaquer, Shift = sur place)'
            : 'Contrôles : Mode ZQSD / WASD',
          'system'
        );
      },
      onToggleMute: () => {
        this.audio.toggleMute();
      },
      onToggleMobileMode: () => {
        const on = this.mobileControls.toggle();
        this.pushLog(
          on
            ? 'Mode Mobile / Tactile activé (joystick + visée auto)'
            : 'Mode Mobile / Tactile désactivé',
          'system'
        );
      },
      onToggleFullscreen: () => this.toggleFullscreen(),
      onUseFlask: (idx) => this.triggerFlask(idx),
      onPickupLoot: (lootId) => this.pickupLootById(lootId),
      onTriggerEvent: (eventId) => this.triggerWorldEventById(eventId),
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
      onSocketGem: (gemId, slot) => {
        if (this.player.socketSupportGem(gemId, slot)) {
          this.audio.playPassiveNode();
          this.pushLog(`Gemme sertie sur ${slot.toUpperCase()} !`, 'gem');
          this.hud.forceRefreshModal();
        }
      },
      onUnsocketGem: (slot, idx) => {
        if (this.player.unsocketSupportGem(slot, idx)) {
          this.audio.playEquip();
          this.hud.forceRefreshModal();
        }
      },
      onVendorBuy: (sku) => this.handleVendorBuy(sku),
      onReturnMenu: () => {
        this.closeTree();
        this.state = 'menu';
        this.loadCampWorld(false);
        this.hud.forceRefreshModal();
      },
    });

    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
    document.addEventListener('fullscreenchange', () => {
      this.handleResize();
      this.hud.forceRefreshModal();
    });

    this.loadCampWorld(false);
    this.lastTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  private freshStats(): RunStats {
    return {
      actReached: 1,
      highestUnlockedAct: 1,
      hideoutUnlocked: false,
      atlasTierReached: 0,
      damageDealt: 0,
      enemiesKilled: 0,
      elitesKilled: 0,
      bossesKilled: 0,
      eventsCleared: 0,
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
    if (this.combatLog.length > 20) this.combatLog.shift();
  }

  private isFullscreen(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  private toggleFullscreen(): void {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (this.isFullscreen()) {
      const exit = document.exitFullscreen?.bind(document) ?? doc.webkitExitFullscreen?.bind(doc);
      Promise.resolve(exit?.()).catch(() => {});
    } else {
      const req = root.requestFullscreen?.bind(root) ?? root.webkitRequestFullscreen?.bind(root);
      Promise.resolve(req?.()).catch(() => {});
    }
  }

  private startNewRun(startInCamp: boolean): void {
    this.audio.unlock();
    if (this.mobileControls.isEnabled() && !this.isFullscreen()) {
      const root = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      const req = root.requestFullscreen?.bind(root) ?? root.webkitRequestFullscreen?.bind(root);
      Promise.resolve(req?.()).catch(() => {});
    }
    this.closeTree();
    this.runStats = this.freshStats();
    this.combatLog = [];
    this.player.reset(this.selectedClass, 0, 0);
    if (startInCamp) {
      this.enterCampHub();
    } else {
      this.enterDungeonAct(1, 0);
    }
  }

  private enterCampHub(): void {
    this.audio.unlock();
    this.closeTree();
    this.currentAct = 0;
    this.player.hp = this.player.maxHp;
    this.player.mana = this.player.maxMana;
    for (const f of this.player.flasks) f.charges = f.maxCharges;
    this.loadCampWorld(this.runStats.hideoutUnlocked);
    this.state = 'playing';
    this.zoneBannerTimer = 2.8;
    this.pushLog(
      this.runStats.hideoutUnlocked
        ? 'Bienvenue dans votre Repaire du Corgi (Hideout) !'
        : 'Campement des Exilés · Vie, Mana & Flacons restaurés.',
      'quest'
    );
    this.hud.forceRefreshModal();
  }

  private loadCampWorld(isHideout: boolean): void {
    this.clearLevelEntities();
    this.dungeon = generateCampOrHideout(isHideout);
    this.renderer3d.buildDungeonWorld(this.dungeon);
    this.placePlayerAtStart();
  }

  private enterDungeonAct(actNum: number, atlasTier = 0): void {
    this.audio.unlock();
    this.closeTree();
    this.clearLevelEntities();
    this.currentAct = actNum;
    this.atlasTier = atlasTier;
    if (actNum === 4) {
      this.runStats.atlasTierReached = Math.max(this.runStats.atlasTierReached, atlasTier);
    } else {
      this.runStats.actReached = Math.max(this.runStats.actReached, actNum);
    }

    const actInfo = getActInfo(actNum, atlasTier);
    this.dungeon = generateDungeon(actInfo);
    this.renderer3d.buildDungeonWorld(this.dungeon);
    this.placePlayerAtStart();

    const actScale = actNum <= 3 ? 1 + (actNum - 1) * 0.52 : 2.4 + atlasTier * 0.62;
    for (const sp of this.dungeon.monsterSpawns) {
      const m = new Monster(sp.kind, sp.x, sp.z, sp.rarity, sp.mods, actScale);
      this.monsters.push(m);
      this.renderer3d.getEntityGroup().add(m.rig.root);
    }

    this.state = 'playing';
    this.zoneBannerTimer = 3.2;
    this.pushLog(`Entrée : ${actInfo.title}`, 'quest');
    this.hud.forceRefreshModal();
  }

  private clearLevelEntities(): void {
    this.renderer3d.clearVfxAndEntities();
    this.monsters = [];
    this.projectiles = [];
    this.zones = [];
    this.echoes = [];
    this.groundLoot = [];
    this.lootMeshes.clear();
    this.floatingDamages = [];
    this.targetElite = null;
    this.hoveredMonster = null;
    this.clickMoveTarget = null;
    this.clickAttackTarget = null;
    this.bossDefeated = false;
    this.portalOpen = false;
  }

  private placePlayerAtStart(): void {
    this.player.x = this.dungeon.startPos.x;
    this.player.z = this.dungeon.startPos.z;
    this.player.rig.root.position.set(this.player.x, 0, this.player.z);
    this.renderer3d.getEntityGroup().add(this.player.rig.root);
    this.renderer3d.snapCamera(this.player.x, this.player.z);
    revealFogOfWar(this.dungeon, this.player.x, this.player.z, 7);
  }

  private togglePanel(panel: 'inventory' | 'gems'): void {
    if (this.state === panel) {
      this.state = 'playing';
      this.hud.forceRefreshModal();
    } else if (
      this.state === 'playing' ||
      this.state === 'inventory' ||
      this.state === 'gems' ||
      this.state === 'vendor' ||
      this.state === 'mapdevice' ||
      this.state === 'tree'
    ) {
      this.closeTree();
      this.state = panel;
      this.hud.forceRefreshModal();
    }
  }

  private toggleTree(): void {
    if (this.state === 'tree') {
      this.closeTree();
      return;
    }
    if (
      this.state === 'playing' ||
      this.state === 'inventory' ||
      this.state === 'gems' ||
      this.state === 'vendor' ||
      this.state === 'mapdevice'
    ) {
      this.state = 'tree';
      this.hud.forceRefreshModal();
      this.passiveTreeUI.mount(this.hud.getTreeContainer(), this.player);
    }
  }

  private closeTree(): void {
    if (this.passiveTreeUI.isOpen()) this.passiveTreeUI.unmount();
    if (this.state === 'tree') {
      this.state = 'playing';
      this.hud.forceRefreshModal();
    }
  }

  private handleVendorBuy(sku: 'chaos' | 'gem' | 'gamble' | 'respec'): void {
    const p = this.player;
    if (sku === 'chaos' && p.gold >= 50) {
      p.gold -= 50;
      p.chaosOrbs += 1;
      this.audio.playLootDrop('rare');
      this.pushLog('Acheté : Orbe du Chaos (+1)', 'rare');
    } else if (sku === 'gem' && p.gold >= 45) {
      p.gold -= 45;
      const gem = rollRandomSupportGem(Math.max(1, Math.floor(p.level / 2)));
      p.gemBag.push(gem);
      this.audio.playPassiveNode();
      this.pushLog(`Acheté : Gemme ${gem.name}`, 'gem');
    } else if (sku === 'gamble' && p.gold >= 65) {
      if (p.backpack.length >= p.maxBackpack) {
        this.pushLog('Sac plein ! Vendez un objet avant de parier.', 'combat');
        return;
      }
      p.gold -= 65;
      const isUniqueRoll = Math.random() < 0.24;
      const ilvl = Math.max(2, this.runStats.highestUnlockedAct * 2 + this.runStats.atlasTierReached * 2);
      const item = generateEquipmentItem(ilvl, isUniqueRoll ? 'unique' : 'rare', p.classDef.weaponKind);
      p.addItemToBackpack(item);
      this.audio.playLootDrop(item.rarity);
      this.pushLog(
        `Pari Forge-Toutou : ${item.name} [${RARITY_META[item.rarity].label}] !`,
        item.rarity === 'unique' ? 'unique' : 'rare'
      );
    } else if (sku === 'respec' && p.gold >= 40) {
      const refunded = p.refundAllPassives();
      if (refunded > 0) {
        p.gold -= 40;
        this.audio.playLevelUp();
        this.pushLog(`Respec effectué : ${refunded} points de passif remboursés !`, 'quest');
      } else {
        this.pushLog('Aucun point de passif à rembourser.', 'system');
      }
    }
    this.hud.forceRefreshModal();
  }

  private loop(ts: number): void {
    requestAnimationFrame((next) => this.loop(next));

    try {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.time += dt;

      this.handleShortcuts();

      if (this.state === 'playing') {
        if (this.hitStopTimer > 0) {
          this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
        } else {
          this.updatePlaying(dt);
        }
      } else if (this.state === 'menu') {
        const ox = this.dungeon.startPos.x + Math.cos(this.time * 0.28) * 3.0;
        const oz = this.dungeon.startPos.z + Math.sin(this.time * 0.24) * 3.0;
        this.renderer3d.updateCamera(ox, oz, dt);
        this.renderer3d.updateVfx(dt, this.time);
        this.player.rig.tail.rotation.y = Math.sin(this.time * 8) * 0.45;
      }

      this.renderer3d.render();
      this.renderHud();
      this.input.endFrame();
      this.mobileControls.endFrame();
    } catch (err) {
      console.error('[Path of Corgi] Safe loop guard caught error:', err);
      this.input.endFrame();
      this.mobileControls.endFrame();
    }
  }

  private handleShortcuts(): void {
    if (this.state === 'menu' || this.state === 'gameover' || this.state === 'victory') return;

    if (this.input.wasTreePressed()) {
      this.toggleTree();
      return;
    }
    if (this.input.wasGemsPressed()) {
      this.togglePanel('gems');
      return;
    }
    if (this.input.wasInventoryPressed()) {
      this.togglePanel('inventory');
      return;
    }
    if (this.input.wasCampPortalPressed() && this.state === 'playing' && !this.dungeon.isCamp) {
      this.audio.playPortal();
      this.enterCampHub();
      return;
    }
    if (this.input.wasEscapePressed()) {
      if (this.state === 'tree') this.closeTree();
      else if (
        this.state === 'inventory' ||
        this.state === 'gems' ||
        this.state === 'vendor' ||
        this.state === 'mapdevice' ||
        this.state === 'paused'
      ) {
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
    const isMobile = this.mobileControls.isEnabled();
    const mouseAimPoint = this.renderer3d.screenToGround(
      this.input.mouseScreen.x,
      this.input.mouseScreen.y,
      viewW,
      viewH
    );

    // Dual Movement: WASD/ZQSD + Virtual Mobile Thumbstick OR Click-to-Move PoE Mode!
    const kbMove = this.input.getIsometricMoveVector();
    const touchMove = this.mobileControls.getIsometricMoveVector();
    const hasTouchMove = Math.hypot(touchMove.x, touchMove.z) > 0.05;
    let moveVec = hasTouchMove ? touchMove : kbMove;
    const hasDirectMove = Math.hypot(moveVec.x, moveVec.z) > 0.05;
    if (hasDirectMove) {
      this.clickMoveTarget = null;
      this.clickAttackTarget = null;
    }

    // Enemy Targeting: Auto-Aim nearest enemy on Mobile Touch, Hover Raycast on Desktop!
    let autoTarget: Monster | null = null;
    if (isMobile) {
      autoTarget = this.findNearestMonster(13.5);
      this.hoveredMonster = autoTarget;
    } else {
      this.hoveredMonster = this.findHoveredMonster(mouseAimPoint.x, mouseAimPoint.z);
    }

    if (this.hoveredMonster) {
      const col = this.hoveredMonster.isBoss
        ? 0xf43f5e
        : this.hoveredMonster.rarity === 'rare'
          ? 0xfacc15
          : this.hoveredMonster.rarity === 'magic'
            ? 0x60a5fa
            : 0xfef08a;
      this.renderer3d.setHoverTarget(
        this.hoveredMonster.x,
        this.hoveredMonster.z,
        this.hoveredMonster.radius,
        col,
        true
      );
    } else {
      this.renderer3d.setHoverTarget(0, 0, 1, 0xffffff, false);
    }

    let wantsLmbAttack = false;
    if (isMobile) {
      wantsLmbAttack = this.mobileControls.isAttackHeld() || this.mobileControls.wasPressed('lmb');
    } else if (this.controlMode === 'click') {
      if (this.input.isMouseDown(0)) {
        if (this.input.isShiftDown()) {
          this.clickMoveTarget = null;
          wantsLmbAttack = true;
        } else if (this.hoveredMonster) {
          this.clickAttackTarget = this.hoveredMonster;
          this.clickMoveTarget = null;
        } else {
          this.clickAttackTarget = null;
          this.clickMoveTarget = { x: mouseAimPoint.x, z: mouseAimPoint.z };
          if (this.input.wasMousePressed(0)) {
            this.renderer3d.showMoveMarker(mouseAimPoint.x, mouseAimPoint.z);
          }
        }
      }

      if (this.clickAttackTarget) {
        if (this.clickAttackTarget.dead) {
          this.clickAttackTarget = null;
        } else {
          const weaponKind = this.player.getWeaponKind();
          const desiredRange = weaponKind === 'bow' || weaponKind === 'staff' ? 8.5 : 2.9;
          const dx = this.clickAttackTarget.x - this.player.x;
          const dz = this.clickAttackTarget.z - this.player.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= desiredRange + this.clickAttackTarget.radius) {
            wantsLmbAttack = true;
          } else if (dist > 0.1) {
            moveVec = { x: dx / dist, z: dz / dist };
          }
        }
      } else if (this.clickMoveTarget && !hasDirectMove) {
        const dx = this.clickMoveTarget.x - this.player.x;
        const dz = this.clickMoveTarget.z - this.player.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.35) {
          this.clickMoveTarget = null;
        } else {
          moveVec = { x: dx / dist, z: dz / dist };
        }
      }
    } else {
      wantsLmbAttack = this.input.isMouseDown(0);
    }

    let effectiveAim: { x: number; z: number };
    if (isMobile) {
      if (autoTarget && !autoTarget.dead) {
        effectiveAim = { x: autoTarget.x, z: autoTarget.z };
      } else if (hasDirectMove) {
        effectiveAim = { x: this.player.x + moveVec.x * 5, z: this.player.z + moveVec.z * 5 };
      } else {
        effectiveAim = {
          x: this.player.x + Math.sin(this.player.facingAngle) * 5,
          z: this.player.z + Math.cos(this.player.facingAngle) * 5,
        };
      }
    } else {
      effectiveAim =
        this.clickAttackTarget && !this.clickAttackTarget.dead
          ? { x: this.clickAttackTarget.x, z: this.clickAttackTarget.z }
          : mouseAimPoint;
    }

    this.player.update(dt, moveVec, effectiveAim, this.dungeon, this.time);
    revealFogOfWar(this.dungeon, this.player.x, this.player.z, 6);

    const camOffsetX = isMobile
      ? moveVec.x * 1.1
      : Math.max(-2.0, Math.min(2.0, (mouseAimPoint.x - this.player.x) * 0.12));
    const camOffsetZ = isMobile
      ? moveVec.z * 1.1
      : Math.max(-2.0, Math.min(2.0, (mouseAimPoint.z - this.player.z) * 0.12));
    this.renderer3d.updateCamera(this.player.x + camOffsetX, this.player.z + camOffsetZ, dt);

    // Delayed Support-Gem Echo Repeats
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      this.echoes[i].delay -= dt;
      if (this.echoes[i].delay <= 0) {
        const fn = this.echoes[i].fn;
        this.echoes.splice(i, 1);
        fn();
      }
    }

    // Flasks 1, 2, 3
    if (this.input.wasKeyPressed('Digit1')) this.triggerFlask(0);
    if (this.input.wasKeyPressed('Digit2')) this.triggerFlask(1);
    if (this.input.wasKeyPressed('Digit3')) this.triggerFlask(2);

    // Combat skills (disabled inside safe Camp/Hideout except Zoomies!)
    if (!this.dungeon.isCamp) {
      if (wantsLmbAttack && this.player.cdLmb <= 0) {
        this.castSkillLmb(effectiveAim, 1.0, false);
      }
      if ((this.input.wasMousePressed(2) || this.mobileControls.wasPressed('rmb')) && this.player.cdRmb <= 0) {
        this.castSkillRmb(effectiveAim, 1.0, false);
      }
      if ((this.input.wasSkillEPressed() || this.mobileControls.wasPressed('e')) && this.player.cdE <= 0) {
        this.castSkillE(effectiveAim, 1.0, false);
      }
      if ((this.input.wasSkillRPressed() || this.mobileControls.wasPressed('r')) && this.player.cdR <= 0) {
        this.castSkillR(effectiveAim, 1.0, false);
      }
    }

    if (this.input.wasDashPressed() || this.mobileControls.wasPressed('space')) {
      if (this.player.startZoomies(moveVec)) {
        this.clickMoveTarget = null;
        this.audio.playZoomies();
        this.renderer3d.spawnRingVfx(this.player.x, this.player.z, 1.8, 0xfde047, 0.25);
        this.renderer3d.spawnVoxelBurst(this.player.x, 0.4, this.player.z, 0xfacc15, 8, 4.5, 0.14);
        if (this.player.hasUnique('aegis_collar')) {
          const healed = this.player.heal(14);
          if (healed > 0) this.addFloatText(this.player.x, 1.5, this.player.z, `+${healed}`, '#4ade80', 15);
        }
      }
    }

    // Interact with nearest Loot OR World Event / Camp NPC via F or Mobile Interact!
    if (this.input.wasPickupPressed() || this.mobileControls.wasPressed('interact')) {
      const nearestEv = this.getNearestInteractableEvent(3.8);
      if (nearestEv) {
        this.triggerWorldEventById(nearestEv.id);
      } else {
        const nearestLoot = this.getNearestGroundLoot(4.4);
        if (nearestLoot) this.pickupLootById(nearestLoot.id);
      }
    }

    // Update Active Strongbox & Breach Events!
    this.updateWorldEvents(dt);

    // Check Shrines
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

    // Check End-of-Level Portal in Dungeon
    if (this.portalOpen && !this.dungeon.isCamp) {
      const distPortal = Math.hypot(
        this.player.x - this.dungeon.portalPos.x,
        this.player.z - this.dungeon.portalPos.z
      );
      if (distPortal < 1.9) {
        this.audio.playPortal();
        if (this.currentAct < 3) {
          this.runStats.highestUnlockedAct = Math.max(this.runStats.highestUnlockedAct, this.currentAct + 1);
          this.enterDungeonAct(this.currentAct + 1, 0);
          return;
        } else if (this.currentAct === 3) {
          this.runStats.hideoutUnlocked = true;
          this.state = 'victory';
          this.hud.forceRefreshModal();
          return;
        } else {
          this.enterDungeonAct(4, this.atlasTier + 1);
          return;
        }
      }
    }

    // Update Monsters
    const monsterCb = {
      onMeleeHitPlayer: (dmg: number, sx: number, sz: number) => this.damagePlayer(dmg, sx, sz),
      onSpawnEnemyProjectile: (x: number, z: number, angle: number, speed: number, damage: number, colorHex: number) => {
        this.spawnProjectile('enemy', 'enemy_orb', x, z, angle, speed, damage, false, false, colorHex, 0, 0, 1);
      },
      onSpawnTelegraphZone: (x: number, z: number, radius: number, duration: number, damage: number, colorHex: number) => {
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
          lifestealBonus: 0,
        });
      },
      onBossSummonMinions: (bx: number, bz: number, kind: MonsterKind, count: number) => {
        this.spawnWaveAround(bx, bz, kind, count, 'normal');
        this.addFloatText(bx, 2.8, bz, 'INVOCATION !', '#e879f9', 18);
      },
    };

    for (const m of this.monsters) {
      if (m.dead) continue;
      const dSq = (m.x - this.player.x) ** 2 + (m.z - this.player.z) ** 2;
      const inRange = dSq < 34 * 34;
      m.rig.root.visible = inRange;
      if (inRange) {
        m.update(dt, this.player.x, this.player.z, this.dungeon, monsterCb);
      }
    }

    // Soft separation among active nearby monsters
    for (let i = 0; i < this.monsters.length; i++) {
      const a = this.monsters[i];
      if (a.dead || !a.rig.root.visible) continue;
      for (let j = i + 1; j < this.monsters.length; j++) {
        const b = this.monsters[j];
        if (b.dead || !b.rig.root.visible) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minD = a.radius + b.radius;
        const dSq = dx * dx + dz * dz;
        if (dSq > 0.0005 && dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.45;
          a.x -= (dx / d) * push;
          a.z -= (dz / d) * push;
          b.x += (dx / d) * push;
          b.z += (dz / d) * push;
        }
      }
    }

    this.updateProjectiles(dt);
    this.updateZones(dt);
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

    for (let i = this.floatingDamages.length - 1; i >= 0; i--) {
      const f = this.floatingDamages[i];
      f.life -= dt;
      f.y += dt * 1.45;
      if (f.life <= 0) this.floatingDamages.splice(i, 1);
    }

    this.renderer3d.updateVfx(dt, this.time);
  }

  private findNearestMonster(maxDist: number): Monster | null {
    let best: Monster | null = null;
    let bestD = maxDist;
    for (const m of this.monsters) {
      if (m.dead) continue;
      const d = Math.hypot(m.x - this.player.x, m.z - this.player.z);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  private findHoveredMonster(gx: number, gz: number): Monster | null {
    let best: Monster | null = null;
    let bestD = 1.65;
    for (const m of this.monsters) {
      if (m.dead) continue;
      const d = Math.hypot(m.x - gx, m.z - gz) - m.radius * 0.5;
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  // ============== WORLD EVENTS (STRONGBOX, BREACH, CAMP NPCS) ==============
  private getNearestInteractableEvent(maxDist: number): WorldEventNode | null {
    let best: WorldEventNode | null = null;
    let bestD = maxDist;
    for (const ev of this.renderer3d.events) {
      if (ev.state !== 'idle') continue;
      const d = Math.hypot(ev.x - this.player.x, ev.z - this.player.z);
      if (d < bestD) {
        bestD = d;
        best = ev;
      }
    }
    return best;
  }

  private triggerWorldEventById(eventId: string): void {
    const ev = this.renderer3d.events.find((e) => e.id === eventId);
    if (!ev || ev.state !== 'idle') return;

    if (ev.kind === 'npc_vendor') {
      this.state = 'vendor';
      this.hud.forceRefreshModal();
      return;
    }
    if (ev.kind === 'map_device') {
      this.state = 'mapdevice';
      this.hud.forceRefreshModal();
      return;
    }

    if (ev.kind === 'strongbox') {
      ev.state = 'active';
      this.audio.playSlam();
      this.renderer3d.shake(0.45, 0.25);
      this.renderer3d.spawnRingVfx(ev.x, ev.z, 5.2, 0xfacc15, 0.5);
      this.addFloatText(ev.x, 2.2, ev.z, 'EMBUSCADE DU COFFRE-FORT !', '#fde047', 20);
      this.pushLog("Coffre-Fort verrouillé ! Éliminez les gardiens pour l'ouvrir.", 'quest');
      const guards = this.spawnWaveAround(ev.x, ev.z, 'skeleton', 3, 'magic');
      const leader = this.spawnWaveAround(ev.x, ev.z, 'golem', 1, 'rare');
      ev.guardIds = [...guards, ...leader].map((m) => m.id);
    } else if (ev.kind === 'breach') {
      ev.state = 'active';
      ev.timer = 9.0;
      this.audio.playPortal();
      this.renderer3d.shake(0.5, 0.3);
      this.renderer3d.spawnRingVfx(ev.x, ev.z, 7.5, 0xd946ef, 0.7);
      this.addFloatText(ev.x, 2.4, ev.z, 'BRÈCHE DU NÉANT OUVERTE !', '#f5d0fe', 20);
      this.pushLog('Brèche du Néant active (9s) ! Abattez les monstres du Néant !', 'unique');
      this.spawnWaveAround(ev.x, ev.z, 'voidling', 3, 'magic');
    }
  }

  private updateWorldEvents(dt: number): void {
    for (const ev of this.renderer3d.events) {
      if (ev.state !== 'active') continue;

      if (ev.kind === 'strongbox') {
        const aliveGuards = ev.guardIds.some((id) => this.monsters.some((m) => m.id === id && !m.dead));
        if (!aliveGuards) {
          ev.state = 'done';
          ev.mesh.visible = false;
          this.runStats.eventsCleared++;
          this.audio.playLevelUp();
          this.renderer3d.spawnVoxelBurst(ev.x, 0.8, ev.z, 0xfacc15, 22, 7.5, 0.2);
          this.addFloatText(ev.x, 2.4, ev.z, 'COFFRE-FORT OUVERT !', '#fde047', 21);
          this.pushLog('Coffre-Fort déverrouillé : trésor obtenu !', 'unique');
          // Focused quality reward instead of floor clutter
          const ilvl = this.currentAct <= 3 ? this.currentAct * 2 + 1 : 7 + this.atlasTier * 2;
          this.spawnGroundEquipment(
            ev.x,
            ev.z,
            generateEquipmentItem(ilvl, Math.random() < 0.3 ? 'unique' : 'rare', this.player.classDef.weaponKind)
          );
          if (Math.random() < 0.35) {
            this.spawnSupportGemDrop(ev.x - 1.0, ev.z + 0.6, rollRandomSupportGem(Math.max(1, Math.floor(this.player.level / 2))));
          }
          this.player.gold += 55;
        }
      } else if (ev.kind === 'breach') {
        const prevTick = Math.floor(ev.timer / 2.8);
        ev.timer -= dt;
        const nextTick = Math.floor(ev.timer / 2.8);
        if (nextTick < prevTick && ev.timer > 0.5) {
          this.renderer3d.spawnRingVfx(ev.x, ev.z, 6.8, 0xd946ef, 0.55);
          this.spawnWaveAround(ev.x, ev.z, 'voidling', 2, Math.random() < 0.4 ? 'rare' : 'magic');
        }
        if (ev.timer <= 0) {
          ev.state = 'done';
          ev.mesh.visible = false;
          this.runStats.eventsCleared++;
          this.audio.playLootDrop('unique');
          this.addFloatText(ev.x, 2.4, ev.z, 'BRÈCHE REFERMÉE !', '#e879f9', 20);
          const gotGem = Math.random() < 0.4;
          const gotChaos = Math.random() < 0.4;
          if (gotGem) {
            this.spawnSupportGemDrop(ev.x, ev.z, rollRandomSupportGem(Math.max(1, Math.floor(this.player.level / 2))));
          }
          if (gotChaos || !gotGem) {
            this.spawnChaosOrbDrop(ev.x + (gotGem ? 1.0 : 0), ev.z);
          }
          this.pushLog('Brèche refermée : récompense du Néant obtenue !', 'gem');
        }
      }
    }
  }

  private spawnWaveAround(
    cx: number,
    cz: number,
    kind: MonsterKind,
    count: number,
    rarity: 'normal' | 'magic' | 'rare'
  ): Monster[] {
    const actScale = this.currentAct <= 3 ? 1 + (this.currentAct - 1) * 0.5 : 2.4 + this.atlasTier * 0.6;
    const spawned: Monster[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / Math.max(1, count)) * Math.PI * 2 + Math.random();
      const sx = cx + Math.cos(a) * 2.8;
      const sz = cz + Math.sin(a) * 2.8;
      if (!isWalkable(this.dungeon, sx, sz, 0.5)) continue;
      const mods = rarity === 'rare' ? ['Corrompu', 'Hâte'] : rarity === 'magic' ? ['Fureur'] : [];
      const m = new Monster(kind, sx, sz, rarity, mods, actScale);
      m.aggroed = true;
      this.monsters.push(m);
      this.renderer3d.getEntityGroup().add(m.rig.root);
      this.renderer3d.spawnRingVfx(sx, sz, 1.4, 0xc026d3, 0.35);
      spawned.push(m);
    }
    return spawned;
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

  // ============== PLAYER SKILLS + SUPPORT GEMS ==============
  private rollCrit(baseDamage: number, bonusCrit = 0): { dmg: number; isCrit: boolean } {
    const stats = this.player.getStats();
    const chance = stats.resoluteTechnique ? 0 : Math.min(0.92, stats.critChance + bonusCrit);
    const isCrit = Math.random() < chance;
    const raw = baseDamage * (0.92 + Math.random() * 0.16) * (isCrit ? stats.critMulti : 1);
    return { dmg: Math.max(1, Math.round(raw)), isCrit };
  }

  private castSkillLmb(aim: { x: number; z: number }, echoMult: number, isEcho: boolean): void {
    const stats = this.player.getStats();
    const sup = this.player.getSkillSupport('lmb');
    const sk = this.player.classDef.skills.lmb;

    if (!isEcho) {
      this.player.cdLmb = (sk.cooldown * sup.cooldownMult) / Math.max(0.4, stats.attackSpeed);
      if (sup.echoRepeat) {
        this.echoes.push({ delay: 0.14, fn: () => this.castSkillLmb(aim, 0.55, true) });
      }
    }
    this.player.swingAnimTimer = 0.18;
    this.player.swingDir *= -1;

    const weaponKind = this.player.getWeaponKind();
    const angle = Math.atan2(aim.x - this.player.x, aim.z - this.player.z);

    if (weaponKind === 'bow') {
      this.audio.playBowShot();
      const count = 1 + stats.extraProjectiles + sup.extraProjectiles;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.12;
        const { dmg, isCrit } = this.rollCrit(stats.projectileDamage * sup.damageMult * echoMult, sup.critAdd);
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
          0xfb923c,
          sup.chainCount,
          sup.lifestealAdd,
          sup.knockbackMult
        );
      }
      return;
    }

    if (weaponKind === 'staff') {
      this.audio.playLightning();
      const range = 10.5 * stats.aoeScale * sup.aoeMult;
      const first = this.findNearestEnemyToPoint(aim.x, aim.z, 5.5, range);
      if (!first) {
        this.renderer3d.spawnLightningBolt(
          this.player.x,
          this.player.z,
          this.player.x + Math.sin(angle) * 6.5,
          this.player.z + Math.cos(angle) * 6.5,
          0x93c5fd
        );
        return;
      }
      const chains = 3 + sup.chainCount + (this.player.hasUnique('stormcaller_staff') ? 2 : 0);
      const hitSet = new Set<number>();
      let curr: Monster | null = first;
      let prevX = this.player.x;
      let prevZ = this.player.z;

      for (let c = 0; c < chains && curr; c++) {
        hitSet.add(curr.id);
        this.renderer3d.spawnLightningBolt(prevX, prevZ, curr.x, curr.z, 0xa5b4fc);
        const { dmg, isCrit } = this.rollCrit(
          stats.spellDamage * sup.damageMult * echoMult * (1 - c * 0.1),
          sup.critAdd
        );
        this.damageMonster(curr, dmg, isCrit, 0, 0, 'lightning', sup.lifestealAdd, 0);
        prevX = curr.x;
        prevZ = curr.z;
        curr = this.findNextChainTarget(prevX, prevZ, hitSet, 5.8);
      }
      return;
    }

    // Greatsword or Warhammer Cleave!
    this.audio.playSwordSwing(weaponKind === 'warhammer' ? 0.8 : 1.02);
    const cleaveRange = (weaponKind === 'warhammer' ? 3.2 : 3.55) * stats.aoeScale * sup.aoeMult;
    const rarityHex = RARITY_META[this.player.equipment.weapon?.rarity ?? 'common'].beamHex;
    this.renderer3d.spawnSlashVfx(this.player.x, this.player.z, angle, cleaveRange, rarityHex);

    this.damageCratesNear(
      this.player.x + Math.sin(angle) * 1.6,
      this.player.z + Math.cos(angle) * 1.6,
      cleaveRange * 0.85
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

      if (Math.abs(diff) <= 1.18 || dist < m.radius + 1.2) {
        hitAny = true;
        let mult = (weaponKind === 'warhammer' ? 1.14 : 1.0) * sup.damageMult * echoMult;
        if (this.player.hasUnique('excalicorgi') && m.hp < m.maxHp) mult *= 1.35;
        const { dmg, isCrit } = this.rollCrit(stats.meleeDamage * mult, sup.critAdd);
        const nx = dist > 0.05 ? dx / dist : Math.sin(angle);
        const nz = dist > 0.05 ? dz / dist : Math.cos(angle);
        this.damageMonster(
          m,
          dmg,
          isCrit,
          nx * 6.5 * sup.knockbackMult,
          nz * 6.5 * sup.knockbackMult,
          'physical',
          sup.lifestealAdd,
          sup.chainCount
        );
      }
    }

    if (hitAny && !stats.bloodMagic) {
      this.player.mana = Math.min(this.player.maxMana, this.player.mana + 5);
    }
  }

  private castSkillRmb(aim: { x: number; z: number }, echoMult: number, isEcho: boolean): void {
    const sk = this.player.classDef.skills.rmb;
    const sup = this.player.getSkillSupport('rmb');
    const effMana = Math.round(sk.manaCost * sup.manaMult);

    if (!isEcho) {
      if (!this.player.canPaySkillCost(effMana)) {
        this.addFloatText(this.player.x, 1.9, this.player.z, 'MANA INSUFFISANT', '#60a5fa', 13);
        return;
      }
      this.player.paySkillCost(effMana);
      this.player.cdRmb = sk.cooldown * sup.cooldownMult * (1 - this.player.getStats().cooldownReduction);
      if (sup.echoRepeat) {
        this.echoes.push({ delay: 0.2, fn: () => this.castSkillRmb(aim, 0.55, true) });
      }
    }

    const stats = this.player.getStats();
    const angle = Math.atan2(aim.x - this.player.x, aim.z - this.player.z);

    if (this.player.classId === 'ranger') {
      this.audio.playBowShot();
      const count = 5 + stats.extraProjectiles + sup.extraProjectiles;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.14;
        const { dmg, isCrit } = this.rollCrit(
          stats.projectileDamage * 1.18 * sup.damageMult * echoMult,
          sup.critAdd
        );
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
          0xfacc15,
          sup.chainCount,
          sup.lifestealAdd,
          sup.knockbackMult
        );
      }
      return;
    }

    this.audio.playArcaneBark();
    this.renderer3d.shake(0.45, 0.22);
    const radius = 5.4 * stats.aoeScale * sup.aoeMult;
    const color =
      this.player.classId === 'marauder'
        ? 0xf97316
        : this.player.classId === 'templar'
          ? 0xfacc15
          : 0x60a5fa;
    this.renderer3d.spawnRingVfx(this.player.x, this.player.z, radius, color, 0.42);
    this.renderer3d.spawnVoxelBurst(this.player.x, 0.5, this.player.z, color, 16, 7.5, 0.2);
    this.renderer3d.spawnGroundDecal(this.player.x, this.player.z, 0x1e1b24, radius * 0.55);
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
      (this.player.classId === 'marauder' ? stats.meleeDamage * 1.6 : stats.spellDamage * 1.65) *
      sup.damageMult *
      echoMult;
    for (const m of this.monsters) {
      if (m.dead) continue;
      const dx = m.x - this.player.x;
      const dz = m.z - this.player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= radius + m.radius) {
        const { dmg, isCrit } = this.rollCrit(base, sup.critAdd);
        const nx = dist > 0.05 ? dx / dist : 1;
        const nz = dist > 0.05 ? dz / dist : 0;
        m.stunTimer = Math.max(m.stunTimer, m.isBoss ? 0.2 : 0.65);
        this.damageMonster(
          m,
          dmg,
          isCrit,
          nx * 13 * sup.knockbackMult,
          nz * 13 * sup.knockbackMult,
          'arcane',
          sup.lifestealAdd,
          sup.chainCount
        );
      }
    }
  }

  private castSkillE(aim: { x: number; z: number }, echoMult: number, isEcho: boolean): void {
    const sk = this.player.classDef.skills.e;
    const sup = this.player.getSkillSupport('e');
    const effMana = Math.round(sk.manaCost * sup.manaMult);

    if (!isEcho) {
      if (!this.player.canPaySkillCost(effMana)) {
        this.addFloatText(this.player.x, 1.9, this.player.z, 'MANA INSUFFISANT', '#60a5fa', 13);
        return;
      }
      this.player.paySkillCost(effMana);
      this.player.cdE = sk.cooldown * sup.cooldownMult * (1 - this.player.getStats().cooldownReduction);
      if (sup.echoRepeat) {
        this.echoes.push({ delay: 0.18, fn: () => this.castSkillE(aim, 0.55, true) });
      }
    }

    const stats = this.player.getStats();
    this.audio.playSpectralBone();
    const angle = Math.atan2(aim.x - this.player.x, aim.z - this.player.z);
    const count = 1 + stats.extraProjectiles + sup.extraProjectiles;

    for (let i = 0; i < count; i++) {
      const off = (i - (count - 1) / 2) * 0.15;
      if (this.player.classId === 'sorcerer') {
        const { dmg, isCrit } = this.rollCrit(stats.spellDamage * 1.85 * sup.damageMult * echoMult, sup.critAdd);
        this.spawnProjectile('player', 'void_orb', this.player.x, this.player.z, angle + off, 9.5, dmg, isCrit, true, 0xa855f7, sup.chainCount, sup.lifestealAdd, sup.knockbackMult);
      } else if (this.player.classId === 'ranger') {
        const { dmg, isCrit } = this.rollCrit(stats.projectileDamage * 1.75 * sup.damageMult * echoMult, sup.critAdd);
        this.spawnProjectile('player', 'lightning_arrow', this.player.x, this.player.z, angle + off, 21, dmg, isCrit, false, 0x38bdf8, sup.chainCount, sup.lifestealAdd, sup.knockbackMult);
      } else {
        const { dmg, isCrit } = this.rollCrit(stats.baseDamage * 1.8 * sup.damageMult * echoMult, sup.critAdd);
        this.spawnProjectile('player', 'bone', this.player.x, this.player.z, angle + off, 17.5, dmg, isCrit, true, 0xfb923c, sup.chainCount, sup.lifestealAdd, sup.knockbackMult);
      }
    }
  }

  private castSkillR(aim: { x: number; z: number }, echoMult: number, isEcho: boolean): void {
    const sk = this.player.classDef.skills.r;
    const sup = this.player.getSkillSupport('r');
    const effMana = Math.round(sk.manaCost * sup.manaMult);

    if (!isEcho) {
      if (!this.player.canPaySkillCost(effMana)) {
        this.addFloatText(this.player.x, 1.9, this.player.z, 'MANA INSUFFISANT', '#60a5fa', 13);
        return;
      }
      this.player.paySkillCost(effMana);
      this.player.cdR = sk.cooldown * sup.cooldownMult * (1 - this.player.getStats().cooldownReduction);
    }

    const stats = this.player.getStats();
    if (this.player.classId === 'marauder') {
      this.audio.playArcaneBark();
      this.player.warcryBuffTimer = 6.5;
      const healed = this.player.heal(Math.round(this.player.maxHp * 0.24));
      this.renderer3d.spawnRingVfx(this.player.x, this.player.z, 4.4 * sup.aoeMult, 0xef4444, 0.45);
      this.addFloatText(this.player.x, 2.2, this.player.z, `CRI DE GUERRE ! +${healed}`, '#fca5a5', 18);
    } else if (this.player.classId === 'templar') {
      this.audio.playLevelUp();
      this.zones.push({
        id: seqId++,
        x: this.player.x,
        z: this.player.z,
        radius: 4.5 * stats.aoeScale * sup.aoeMult,
        elapsed: 0,
        duration: 5.5,
        damage: Math.round(stats.spellDamage * 0.85 * sup.damageMult * echoMult),
        colorHex: 0xfacc15,
        owner: 'player_holy',
        tickTimer: 0,
        lifestealBonus: sup.lifestealAdd,
      });
      this.addFloatText(this.player.x, 2.0, this.player.z, 'SOL CONSACRÉ !', '#fde047', 17);
    } else {
      this.audio.playLightning();
      this.zones.push({
        id: seqId++,
        x: aim.x,
        z: aim.z,
        radius: 4.4 * stats.aoeScale * sup.aoeMult,
        elapsed: 0,
        duration: 3.5,
        damage: Math.round(
          (this.player.classId === 'ranger' ? stats.projectileDamage : stats.spellDamage) *
            0.95 *
            sup.damageMult *
            echoMult
        ),
        colorHex: this.player.classId === 'ranger' ? 0xfb923c : 0x60a5fa,
        owner: 'player_rain',
        tickTimer: 0,
        lifestealBonus: sup.lifestealAdd,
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
    colorHex: number,
    chainCount: number,
    lifestealBonus: number,
    knockMult: number
  ): void {
    const mesh = new THREE.Group();
    if (kind === 'bone') {
      addVoxelBox(mesh, 0.16, 0.14, 0.72, 0, 0.65, 0, 0xfffbeb, colorHex, 1.4);
      addVoxelBox(mesh, 0.34, 0.16, 0.16, 0, 0.65, 0.32, 0xfffbeb, colorHex, 1.4);
      addVoxelBox(mesh, 0.34, 0.16, 0.16, 0, 0.65, -0.32, 0xfffbeb, colorHex, 1.4);
    } else if (kind === 'arrow' || kind === 'lightning_arrow') {
      addVoxelBox(mesh, 0.1, 0.1, 0.9, 0, 0.7, 0, colorHex, colorHex, 1.8);
      addVoxelBox(mesh, 0.2, 0.1, 0.2, 0, 0.7, 0.42, 0xffffff, colorHex, 2.2);
    } else if (kind === 'void_orb') {
      addVoxelBox(mesh, 0.55, 0.55, 0.55, 0, 0.75, 0, colorHex, colorHex, 2.0);
    } else {
      addVoxelBox(mesh, 0.34, 0.34, 0.34, 0, 0.7, 0, colorHex, colorHex, 1.9);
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
      chainCount,
      lifestealBonus,
      knockMult,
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
      if (p.kind === 'bone' || p.kind === 'void_orb') p.mesh.rotation.y += dt * 12;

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
              (p.vx / spd) * 4.5 * p.knockMult,
              (p.vz / spd) * 4.5 * p.knockMult,
              p.kind === 'lightning_arrow' ? 'lightning' : 'fire',
              p.lifestealBonus,
              p.chainCount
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
              this.damageMonster(m, dmg, isCrit, 0, 0, 'arcane', z.lifestealBonus, 0);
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
          this.renderer3d.spawnGroundDecal(z.x, z.z, 0x261722, z.radius * 0.7);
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
    element: 'physical' | 'arcane' | 'fire' | 'lightning',
    extraLifesteal: number,
    supportChainCount: number
  ): void {
    if (m.dead) return;
    const stats = this.player.getStats();

    m.applyDamage(damage, kbX, kbZ);
    if (m.rarity === 'rare' || m.rarity === 'magic') this.targetElite = m;

    this.runStats.damageDealt += damage;
    if (isCrit) {
      this.runStats.critsLanded++;
      this.renderer3d.shake(0.28, 0.13);
      // Punchy AAA ARPG Hit-Stop on Heavy Crits!
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.028);
    }
    this.audio.playHit(isCrit);

    const totalSteal = stats.lifesteal + extraLifesteal;
    if (totalSteal > 0) {
      const steal = Math.max(1, Math.round(damage * totalSteal));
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
    this.renderer3d.spawnVoxelBurst(m.x, 0.9, m.z, hitVoxelCol, isCrit ? 9 : 4, 5.2, 0.14);

    // Persistent ground splatter on crits!
    if (isCrit) {
      const decalCol = m.kind === 'spider' || m.kind === 'boss_gorgath' ? 0x15803d : 0x7f1d1d;
      this.renderer3d.spawnGroundDecal(m.x, m.z, decalCol, 0.95);
    }

    // Chain Lightning from Storm Heart Keystone OR Chain Support Gem!
    const chains = (isCrit && stats.stormHeart ? 2 : 0) + supportChainCount;
    if (chains > 0 && element !== 'lightning') {
      this.triggerChainLightningFrom(m, chains);
    }
  }

  private triggerChainLightningFrom(origin: Monster, maxTargets: number): void {
    const targets = this.monsters
      .filter((e) => !e.dead && e.id !== origin.id && Math.hypot(e.x - origin.x, e.z - origin.z) < 6.5)
      .slice(0, maxTargets);
    if (targets.length === 0) return;

    this.audio.playLightning();
    const dmg = Math.round(this.player.getStats().spellDamage * 0.55);
    for (const t of targets) {
      this.renderer3d.spawnLightningBolt(origin.x, origin.z, t.x, t.z, 0x38bdf8);
      this.damageMonster(t, dmg, false, 0, 0, 'lightning', 0, 0);
    }
  }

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
      this.player.gold += m.isBoss ? 80 : m.rarity === 'rare' ? 18 : m.rarity === 'magic' ? 9 : 4;

      // Chunky 3D Voxel Death Shatter + Persistent Floor Blood/Ichor Splatter!
      const isToxic = m.kind === 'spider' || m.kind === 'boss_gorgath';
      const burstCol =
        m.kind === 'skeleton' || m.kind === 'golem'
          ? 0xe7e5e4
          : isToxic
            ? 0x22c55e
            : m.isBoss
              ? 0xf43f5e
              : 0x991b1b;
      this.renderer3d.spawnVoxelBurst(m.x, 1.0, m.z, burstCol, m.isBoss ? 38 : 15, m.isBoss ? 9 : 6, 0.22);
      this.renderer3d.spawnGroundDecal(m.x, m.z, isToxic ? 0x166534 : 0x6b1218, m.isBoss ? 2.4 : 1.25);

      if (m.isBoss || m.rarity === 'rare') {
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.045);
      }

      if (this.player.gainXp(m.xpValue)) {
        this.runStats.levelReached = this.player.level;
        this.audio.playLevelUp();
        this.renderer3d.spawnRingVfx(this.player.x, this.player.z, 4.2, 0xfacc15, 0.55);
        this.addFloatText(this.player.x, 2.4, this.player.z, `NIVEAU ${this.player.level} ! (+1 PT PASSIF)`, '#fde047', 21);
        this.pushLog(`Niveau ${this.player.level} atteint ! +1 point d'Arbre (P)`, 'quest');
      }

      this.rollLootDrop(m.x, m.z, m.rarity);

      if (m.isBoss) {
        this.bossDefeated = true;
        this.portalOpen = true;
        this.player.passivePoints += 1;
        if (this.currentAct < 3) {
          this.runStats.highestUnlockedAct = Math.max(this.runStats.highestUnlockedAct, this.currentAct + 1);
        } else if (this.currentAct === 3) {
          this.runStats.hideoutUnlocked = true;
        }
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
      source === 'boss' ? 1.0 : source === 'rare' ? 0.25 : source === 'magic' ? 0.08 : source === 'crate' ? 0.06 : 0.03;

    if (Math.random() < dropChance) {
      const minRarity =
        source === 'boss'
          ? Math.random() < 0.55
            ? 'unique'
            : 'rare'
          : source === 'rare'
            ? 'rare'
            : source === 'magic'
              ? 'magic'
              : undefined;
      const item = generateEquipmentItem(ilvl, minRarity, this.player.classDef.weaponKind);
      this.spawnGroundEquipment(x, z, item);
    }

    // Support Gem Drops (rare & exciting)
    const gemChance =
      source === 'boss' ? 0.45 : source === 'rare' ? 0.06 : source === 'magic' ? 0.01 : source === 'crate' ? 0.01 : 0.004;
    if (Math.random() < gemChance) {
      this.spawnSupportGemDrop(x - 0.9, z + 0.7, rollRandomSupportGem(Math.max(1, Math.floor(this.player.level / 2))));
    }

    // Chaos Orb Drops (rare & exciting)
    const chaosChance =
      source === 'boss' ? 0.45 : source === 'rare' ? 0.06 : source === 'magic' ? 0.01 : source === 'crate' ? 0.015 : 0.005;
    if (Math.random() < chaosChance) {
      this.spawnChaosOrbDrop(x + 0.8, z - 0.7);
    }
  }

  private spawnChaosOrbDrop(x: number, z: number): void {
    const id = `loot-${seqId++}`;
    this.groundLoot.push({ id, kind: 'chaos_orb', x, z, bobPhase: Math.random() * 6 });
    const mesh = createLootBeamMesh('rare', true);
    mesh.position.set(x, 0, z);
    this.renderer3d.getEntityGroup().add(mesh);
    this.lootMeshes.set(id, mesh);
    this.audio.playLootDrop('rare');
    this.pushLog('Loot : Orbe du Chaos !', 'rare');
  }

  private spawnSupportGemDrop(x: number, z: number, gem: SupportGemItem): void {
    const id = gem.instanceId;
    const def = SUPPORT_GEM_DEFS[gem.gemId];
    const hexNum = parseInt(def.color.replace('#', ''), 16);
    this.groundLoot.push({ id, kind: 'support_gem', gem, x, z, bobPhase: Math.random() * 6 });
    const mesh = createLootBeamMesh('rare', false, hexNum);
    mesh.position.set(x, 0, z);
    this.renderer3d.getEntityGroup().add(mesh);
    this.lootMeshes.set(id, mesh);
    this.audio.playPassiveNode();
    this.pushLog(`💎 Gemme de Support : ${def.name} !`, 'gem');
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
    } else if (loot.kind === 'support_gem' && loot.gem) {
      this.player.gemBag.push(loot.gem);
      this.audio.playPassiveNode();
      this.pushLog(`Gemme ramassée : ${loot.gem.name} (G pour sertir)`, 'gem');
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
    if (this.state === 'inventory' || this.state === 'gems') this.hud.forceRefreshModal();
  }

  private damageCratesNear(x: number, z: number, radius: number): void {
    for (const crate of this.renderer3d.crates) {
      if (crate.broken) continue;
      if (Math.hypot(crate.x - x, crate.z - z) <= radius) {
        crate.broken = true;
        crate.mesh.visible = false;
        this.audio.playEnemyDeath(false);
        this.renderer3d.spawnVoxelBurst(crate.x, 0.5, crate.z, 0x854d0e, 10, 5.5, 0.18);
        this.player.gold += 14 + Math.floor(Math.random() * 14);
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

    const nearestLoot = this.getNearestGroundLoot(4.4);
    const lootViews: GroundLootView[] = [];
    for (const l of this.groundLoot) {
      const dist = Math.hypot(l.x - this.player.x, l.z - this.player.z);
      if (dist > 10) continue;
      const proj = this.renderer3d.worldToScreen(l.x, 1.4, l.z, vw, vh);
      if (!proj.visible) continue;
      lootViews.push({
        loot: l,
        screenX: proj.x,
        screenY: proj.y,
        isNearest: nearestLoot?.id === l.id,
      });
    }

    const eventViews: WorldEventView[] = [];
    for (const ev of this.renderer3d.events) {
      if (ev.state !== 'idle') continue;
      const dist = Math.hypot(ev.x - this.player.x, ev.z - this.player.z);
      if (dist > 15) continue;
      const proj = this.renderer3d.worldToScreen(ev.x, 2.2, ev.z, vw, vh);
      if (!proj.visible) continue;
      eventViews.push({
        id: ev.id,
        kind: ev.kind,
        label: ev.label,
        screenX: proj.x,
        screenY: proj.y,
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

    const nearestEvForMobile = this.getNearestInteractableEvent(4.0);
    const interactLabel = nearestEvForMobile
      ? nearestEvForMobile.label.replace(/\s*\[F\]/i, '')
      : nearestLoot
        ? 'Ramasser'
        : null;

    this.mobileControls.updateVisuals({
      visible: this.state === 'playing',
      isCamp: this.dungeon.isCamp,
      player: this.player,
      interactLabel,
    });

    this.hud.render({
      state: this.state,
      selectedClass: this.selectedClass,
      controlMode: this.controlMode,
      mobileMode: this.mobileControls.isEnabled(),
      isFullscreen: this.isFullscreen(),
      player: this.player,
      dungeon: this.dungeon,
      boss,
      hoveredMonster: this.hoveredMonster,
      targetElite: this.targetElite,
      bossDefeated: this.bossDefeated,
      portalOpen: this.portalOpen,
      zoneBannerTimer: this.zoneBannerTimer,
      combatLog: this.combatLog,
      lootViews,
      eventViews,
      damageViews,
      runStats: this.runStats,
      muted: this.audio.muted,
    });
  }
}

new PathOfCorgiGame();
