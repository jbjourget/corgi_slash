import {
  RARITY_META,
  SLOT_LABELS,
  type ActiveSkillSlot,
  type ClassId,
  type CombatLogEntry,
  type ControlMode,
  type EquipSlot,
  type EquipmentItem,
  type GameState,
  type GroundLoot,
  type RunStats,
} from '../types';
import { CLASS_LIST } from '../data/Classes';
import { SUPPORT_GEM_DEFS } from '../data/Gems';
import { scoreItem } from '../data/Items';
import type { Player } from '../entities/Player';
import type { Monster } from '../entities/Monster';
import { TileType, type GeneratedDungeon } from '../world/DungeonGenerator';

export interface FloatingDamageView {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  opacity: number;
}

export interface GroundLootView {
  loot: GroundLoot;
  screenX: number;
  screenY: number;
  isNearest: boolean;
}

export interface WorldEventView {
  id: string;
  kind: 'strongbox' | 'breach' | 'npc_vendor' | 'map_device';
  label: string;
  screenX: number;
  screenY: number;
}

export interface HUDActions {
  onSelectClass: (id: ClassId) => void;
  onStartGame: (startInCamp: boolean) => void;
  onRestart: () => void;
  onEnterAct: (actNum: number, atlasTier?: number) => void;
  onEnterCamp: () => void;
  onResume: () => void;
  onToggleInventory: () => void;
  onToggleGems: () => void;
  onToggleTree: () => void;
  onToggleControlMode: () => void;
  onToggleMobileMode: () => void;
  onToggleFullscreen: () => void;
  onToggleMute: () => void;
  onUseFlask: (idx: 0 | 1 | 2) => void;
  onPickupLoot: (lootId: string) => void;
  onTriggerEvent: (eventId: string) => void;
  onEquipBagItem: (itemId: string) => void;
  onChaosBagItem: (itemId: string) => void;
  onSalvageBagItem: (itemId: string) => void;
  onSocketGem: (gemInstanceId: string, slot: ActiveSkillSlot) => void;
  onUnsocketGem: (slot: ActiveSkillSlot, socketIdx: 0 | 1) => void;
  onVendorBuy: (sku: 'chaos' | 'gem' | 'gamble' | 'respec') => void;
  onReturnMenu: () => void;
}

export interface HUDState {
  state: GameState;
  selectedClass: ClassId;
  controlMode: ControlMode;
  mobileMode: boolean;
  isFullscreen: boolean;
  player: Player;
  dungeon: GeneratedDungeon;
  boss: Monster | null;
  hoveredMonster: Monster | null;
  targetElite: Monster | null;
  bossDefeated: boolean;
  portalOpen: boolean;
  zoneBannerTimer: number;
  combatLog: CombatLogEntry[];
  lootViews: GroundLootView[];
  eventViews: WorldEventView[];
  damageViews: FloatingDamageView[];
  runStats: RunStats;
  muted: boolean;
}

const SKILL_EMOJI: Record<string, string> = {
  sword: '⚔️',
  hammer: '🔨',
  bow: '🏹',
  lightning: '⚡',
  quake: '💥',
  bark: '🔊',
  volley: '🔥',
  bone: '🦴',
  orb: '🔮',
  warcry: '🦁',
  rain: '🌧️',
  storm: '⛈️',
  holy: '☀️',
  dash: '🐾',
};

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

export class HUD {
  private root: HTMLElement;
  private actions: HUDActions;

  private worldOverlay: HTMLDivElement;
  private liveHudWrap: HTMLDivElement;
  private minimapCanvas: HTMLCanvasElement;
  private modalLayer: HTMLDivElement;
  private treeLayer: HTMLDivElement;

  private plateNodes = new Map<string, HTMLButtonElement>();
  private dmgNodes = new Map<number, HTMLDivElement>();

  private lastModalKey = '';
  private lastLiveHtml = '';
  private lastHudTick = 0;

  constructor(root: HTMLElement, actions: HUDActions) {
    this.root = root;
    this.actions = actions;
    this.root.innerHTML = '';

    this.worldOverlay = document.createElement('div');
    this.worldOverlay.className = 'world-overlay-layer';

    this.liveHudWrap = document.createElement('div');
    this.modalLayer = document.createElement('div');
    this.treeLayer = document.createElement('div');

    this.minimapCanvas = document.createElement('canvas');
    this.minimapCanvas.id = 'minimap-canvas';
    this.minimapCanvas.width = 176;
    this.minimapCanvas.height = 176;

    this.root.appendChild(this.worldOverlay);
    this.root.appendChild(this.liveHudWrap);
    this.root.appendChild(this.modalLayer);
    this.root.appendChild(this.treeLayer);

    this.bindEvents();
  }

  public getTreeContainer(): HTMLElement {
    return this.treeLayer;
  }

  public forceRefreshModal(): void {
    this.lastModalKey = '';
  }

  private bindEvents(): void {
    this.root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('[data-action]') as HTMLElement | null;
      if (!btn) return;

      const act = btn.dataset.action;
      if (act === 'select-class' && btn.dataset.id) {
        this.actions.onSelectClass(btn.dataset.id as ClassId);
      } else if (act === 'start-dungeon') {
        this.actions.onStartGame(false);
      } else if (act === 'start-camp') {
        this.actions.onStartGame(true);
      } else if (act === 'restart') {
        this.actions.onRestart();
      } else if (act === 'enter-act' && btn.dataset.act) {
        this.actions.onEnterAct(Number(btn.dataset.act), Number(btn.dataset.tier ?? 0));
      } else if (act === 'camp') {
        this.actions.onEnterCamp();
      } else if (act === 'resume') {
        this.actions.onResume();
      } else if (act === 'inventory') {
        this.actions.onToggleInventory();
      } else if (act === 'gems') {
        this.actions.onToggleGems();
      } else if (act === 'tree') {
        this.actions.onToggleTree();
      } else if (act === 'control-mode') {
        this.actions.onToggleControlMode();
      } else if (act === 'mobile-mode') {
        this.actions.onToggleMobileMode();
      } else if (act === 'fullscreen') {
        this.actions.onToggleFullscreen();
      } else if (act === 'mute') {
        this.actions.onToggleMute();
      } else if (act === 'menu') {
        this.actions.onReturnMenu();
      } else if (act === 'flask' && btn.dataset.idx) {
        this.actions.onUseFlask(Number(btn.dataset.idx) as 0 | 1 | 2);
      } else if (act === 'pickup' && btn.dataset.id) {
        this.actions.onPickupLoot(btn.dataset.id);
      } else if (act === 'event' && btn.dataset.id) {
        this.actions.onTriggerEvent(btn.dataset.id);
      } else if (act === 'equip-bag' && btn.dataset.id) {
        this.actions.onEquipBagItem(btn.dataset.id);
      } else if (act === 'chaos-bag' && btn.dataset.id) {
        this.actions.onChaosBagItem(btn.dataset.id);
      } else if (act === 'salvage-bag' && btn.dataset.id) {
        this.actions.onSalvageBagItem(btn.dataset.id);
      } else if (act === 'socket-gem' && btn.dataset.id && btn.dataset.slot) {
        this.actions.onSocketGem(btn.dataset.id, btn.dataset.slot as ActiveSkillSlot);
      } else if (act === 'unsocket-gem' && btn.dataset.slot && btn.dataset.idx) {
        this.actions.onUnsocketGem(btn.dataset.slot as ActiveSkillSlot, Number(btn.dataset.idx) as 0 | 1);
      } else if (act === 'vendor-buy' && btn.dataset.sku) {
        this.actions.onVendorBuy(btn.dataset.sku as 'chaos' | 'gem' | 'gamble' | 'respec');
      }
    });
  }

  public render(ctx: HUDState): void {
    const showLive =
      ctx.state === 'playing' ||
      ctx.state === 'inventory' ||
      ctx.state === 'gems' ||
      ctx.state === 'vendor' ||
      ctx.state === 'mapdevice' ||
      ctx.state === 'paused';

    if (showLive) {
      this.renderWorldOverlay(ctx.damageViews, ctx.lootViews, ctx.eventViews);
    } else if (this.plateNodes.size > 0 || this.dmgNodes.size > 0) {
      this.plateNodes.forEach((n) => n.remove());
      this.dmgNodes.forEach((n) => n.remove());
      this.plateNodes.clear();
      this.dmgNodes.clear();
    }

    const now = performance.now();
    if (!showLive) {
      if (this.lastLiveHtml !== '') {
        this.lastLiveHtml = '';
        this.liveHudWrap.innerHTML = '';
      }
    } else if (now - this.lastHudTick > 65) {
      this.lastHudTick = now;
      this.renderLiveHud(ctx);
      this.drawMinimap(ctx);
    }

    const key = this.computeModalKey(ctx);
    if (key !== this.lastModalKey) {
      this.lastModalKey = key;
      this.renderModal(ctx);
    }
  }

  private renderWorldOverlay(
    damages: FloatingDamageView[],
    loots: GroundLootView[],
    events: WorldEventView[]
  ): void {
    // 1. Floating Damage Numbers (reused by ID)
    const activeDmgIds = new Set<number>();
    for (const d of damages) {
      activeDmgIds.add(d.id);
      let el = this.dmgNodes.get(d.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'dmg-float';
        el.textContent = d.text;
        el.style.color = d.color;
        el.style.fontSize = `${d.size}px`;
        this.worldOverlay.appendChild(el);
        this.dmgNodes.set(d.id, el);
      }
      el.style.left = `${d.x.toFixed(1)}px`;
      el.style.top = `${d.y.toFixed(1)}px`;
      el.style.opacity = d.opacity.toFixed(2);
    }
    for (const [id, el] of this.dmgNodes) {
      if (!activeDmgIds.has(id)) {
        el.remove();
        this.dmgNodes.delete(id);
      }
    }

    // 2. Persistent Clickable Plates (World Events + Ground Loot!)
    const activePlateKeys = new Set<string>();

    for (const ev of events) {
      const key = `ev:${ev.id}`;
      activePlateKeys.add(key);
      let btn = this.plateNodes.get(key);
      if (!btn) {
        btn = document.createElement('button');
        const cls =
          ev.kind === 'breach' ? 'breach' : ev.kind === 'npc_vendor' || ev.kind === 'map_device' ? 'npc' : '';
        btn.className = `event-plate ${cls}`;
        btn.dataset.action = 'event';
        btn.dataset.id = ev.id;
        btn.textContent = ev.label;
        this.worldOverlay.appendChild(btn);
        this.plateNodes.set(key, btn);
      }
      btn.style.left = `${ev.screenX.toFixed(1)}px`;
      btn.style.top = `${ev.screenY.toFixed(1)}px`;
    }

    for (const lv of loots) {
      const key = `loot:${lv.loot.id}`;
      activePlateKeys.add(key);
      let btn = this.plateNodes.get(key);
      let labelText = '';
      if (lv.loot.kind === 'chaos_orb') {
        labelText = `◆ ORBE DU CHAOS${lv.isNearest ? ' [F]' : ''}`;
      } else if (lv.loot.kind === 'support_gem' && lv.loot.gem) {
        const def = SUPPORT_GEM_DEFS[lv.loot.gem.gemId];
        labelText = `💎 ${def.name.toUpperCase()} [GEMME]${lv.isNearest ? ' [F]' : ''}`;
      } else if (lv.loot.item) {
        const meta = RARITY_META[lv.loot.item.rarity];
        labelText = `${lv.loot.item.name.toUpperCase()} [${meta.label.toUpperCase()}]${lv.isNearest ? ' [F]' : ''}`;
      }

      if (!btn) {
        btn = document.createElement('button');
        btn.className = 'loot-plate';
        btn.dataset.action = 'pickup';
        btn.dataset.id = lv.loot.id;
        if (lv.loot.kind === 'chaos_orb') {
          btn.style.color = '#fde68a';
          btn.style.background = 'rgba(42,24,8,0.95)';
          btn.style.borderColor = '#f59e0b';
        } else if (lv.loot.kind === 'support_gem' && lv.loot.gem) {
          const def = SUPPORT_GEM_DEFS[lv.loot.gem.gemId];
          btn.style.color = def.color;
          btn.style.background = 'rgba(12,24,36,0.96)';
          btn.style.borderColor = def.color;
        } else if (lv.loot.item) {
          const meta = RARITY_META[lv.loot.item.rarity];
          btn.style.color = meta.color;
          btn.style.background = meta.bg;
          btn.style.borderColor = meta.border;
        }
        this.worldOverlay.appendChild(btn);
        this.plateNodes.set(key, btn);
      }
      if (btn.textContent !== labelText) btn.textContent = labelText;
      btn.style.left = `${lv.screenX.toFixed(1)}px`;
      btn.style.top = `${lv.screenY.toFixed(1)}px`;
    }

    for (const [key, btn] of this.plateNodes) {
      if (!activePlateKeys.has(key)) {
        btn.remove();
        this.plateNodes.delete(key);
      }
    }
  }

  private renderLiveHud(ctx: HUDState): void {
    const p = ctx.player;
    const stats = p.getStats();
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    const manaPct = stats.bloodMagic
      ? 100
      : Math.max(0, Math.min(100, (p.mana / Math.max(1, p.maxMana)) * 100));
    const xpPct = Math.max(0, Math.min(100, (p.xp / Math.max(1, p.xpToNext)) * 100));

    // Top-Center Target Bar: Boss > Hovered Enemy > Damaged Elite!
    const featured =
      ctx.boss && !ctx.boss.dead
        ? ctx.boss
        : ctx.hoveredMonster && !ctx.hoveredMonster.dead
          ? ctx.hoveredMonster
          : ctx.targetElite && !ctx.targetElite.dead
            ? ctx.targetElite
            : null;

    const targetHtml = featured
      ? `
        <div class="hud-boss-wrap" style="border-color:${featured.isBoss ? 'rgba(234,179,8,0.8)' : featured.rarity === 'rare' ? '#facc15' : featured.rarity === 'magic' ? '#60a5fa' : 'rgba(186,148,92,0.55)'}">
          <div class="hud-boss-name">${featured.isBoss ? '👑 ' : ''}${featured.name.toUpperCase()}</div>
          <div class="hud-boss-sub">${
            featured.isBoss
              ? ctx.dungeon.act.bossSubtitle
              : featured.mods.length > 0
                ? `${featured.rarity.toUpperCase()} · ${featured.mods.join(' · ')}`
                : `${Math.ceil(featured.hp)} / ${featured.maxHp} PV`
          }</div>
          <div class="hud-boss-track">
            <div class="hud-boss-fill" style="width:${Math.max(0, (featured.hp / featured.maxHp) * 100)}%"></div>
          </div>
        </div>
      `
      : '';

    const bannerHtml =
      ctx.zoneBannerTimer > 0
        ? `<div class="hud-zone-banner" style="opacity:${Math.min(1, ctx.zoneBannerTimer * 1.4)}">${ctx.dungeon.act.title.toUpperCase()}</div>`
        : '';

    const skills = p.classDef.skills;
    const renderSkill = (
      slotKey: ActiveSkillSlot | 'space',
      sk: typeof skills.lmb,
      cdLeft: number,
      cdMax: number
    ) => {
      const ready = cdLeft <= 0.04;
      const pct = ready ? 0 : Math.min(100, (cdLeft / Math.max(0.05, cdMax)) * 100);
      const sup = slotKey === 'space' ? null : p.getSkillSupport(slotKey);
      const effMana = Math.round(sk.manaCost * (sup ? sup.manaMult : 1));
      const oom = !p.canPaySkillCost(effMana);
      const gemDots =
        slotKey === 'space'
          ? ''
          : `<div class="skill-gem-dots">${p.skillSupports[slotKey]
              .filter(Boolean)
              .map(
                (g) =>
                  `<span class="skill-gem-dot" style="background:${SUPPORT_GEM_DEFS[g!.gemId].color}"></span>`
              )
              .join('')}</div>`;

      return `
        <div class="skill-slot ${ready ? 'ready' : ''} ${oom ? 'oom' : ''}" title="${sk.name} : ${sk.description}">
          <span>${SKILL_EMOJI[sk.icon] ?? '⚔️'}</span>
          ${!ready ? `<div class="skill-cd-mask" style="height:${pct}%"></div>` : ''}
          ${!ready && cdLeft > 0.15 ? `<div class="skill-cd-num">${cdLeft.toFixed(1)}</div>` : ''}
          <span class="skill-keycap">${sk.keyLabel}</span>
          ${effMana > 0 ? `<span class="skill-mana">${effMana}</span>` : ''}
          ${gemDots}
          <span class="skill-mini-name">${sk.name.split(' ')[0]}</span>
        </div>
      `;
    };

    const flasksHtml = p.flasks
      .map((f, idx) => {
        const pct = Math.round((f.charges / f.maxCharges) * 100);
        return `
          <button class="flask-slot" data-action="flask" data-idx="${idx}" title="${f.name} (${f.charges}/${f.maxCharges})">
            <div class="flask-fill" style="height:${pct}%;background:${f.color}"></div>
            <span class="flask-key">${f.keyLabel}</span>
          </button>
        `;
      })
      .join('');

    const logHtml = ctx.combatLog
      .slice(-5)
      .map((entry) => `<div class="log-${entry.tone}">${entry.text}</div>`)
      .join('');

    const atlasModsHtml = ctx.dungeon.act.atlasMods
      ? ctx.dungeon.act.atlasMods.map((m) => `<div class="atlas-mod-chip">✦ ${m}</div>`).join('')
      : '';

    const questLines = ctx.dungeon.isCamp
      ? `
        <div class="quest-line">• Parler à <strong>Forge-Toutou</strong> (achats &amp; respec)</div>
        <div class="quest-line">• Utiliser le <strong>${ctx.dungeon.act.isHideout ? "Dispositif de l'Atlas" : 'Portail de Campagne'}</strong></div>
      `
      : `
        <div class="quest-line ${ctx.bossDefeated ? 'done' : ''}">• Vaincre ${ctx.dungeon.act.bossName}</div>
        <div class="quest-line">${ctx.portalOpen ? '• ✦ Emprunter le Portail (Salle du Boss)' : '• Explorer le donjon &amp; ouvrir les événements'}</div>
      `;

    const nextHtml = `
      ${targetHtml}
      ${bannerHtml}

      <div class="hud-top-right">
        <div class="minimap-frame" id="minimap-slot"></div>
        <div class="quest-panel">
          <div class="quest-act-title">${ctx.dungeon.act.title}</div>
          ${questLines}
          ${atlasModsHtml}
        </div>
        <div class="hud-top-btns">
          <button id="btn-tree" class="hud-icon-btn" data-action="tree" title="Arbre de Compétences (P)">
            🌳 Arbre <span class="key-chip">P</span>
            ${p.passivePoints > 0 ? `<span class="hud-badge pulse">${p.passivePoints}</span>` : ''}
          </button>
          <button id="btn-gems" class="hud-icon-btn" data-action="gems" title="Gemmes de Support (G)">
            💎 Gemmes <span class="key-chip">G</span>
            ${p.gemBag.length > 0 ? `<span class="hud-badge">${p.gemBag.length}</span>` : ''}
          </button>
          <button id="btn-inventory" class="hud-icon-btn" data-action="inventory" title="Inventaire (I ou Tab)">
            🎒 Sac <span class="key-chip">I</span>
            ${p.backpack.length > 0 ? `<span class="hud-badge">${p.backpack.length}</span>` : ''}
          </button>
        </div>
        <div class="hud-top-btns">
          <button id="btn-ctrl-mode" class="hud-icon-btn desktop-only-btn" data-action="control-mode" title="Basculer déplacement ZQSD / Clic PoE">
            ${ctx.controlMode === 'wasd' ? '⌨️ ZQSD' : '🖱️ Clic PoE'}
          </button>
          <button id="btn-mobile-mode" class="hud-icon-btn" data-action="mobile-mode" title="Activer / désactiver le mode Tactile Mobile">
            ${ctx.mobileMode ? '📱 Tactile ON' : '📱 Tactile'}
          </button>
          <button id="btn-fullscreen" class="hud-icon-btn" data-action="fullscreen" title="Basculer Plein écran">
            ${ctx.isFullscreen ? '🗗 Quitter' : '⛶ Plein écran'}
          </button>
          ${
            !ctx.dungeon.isCamp
              ? `<button id="btn-camp" class="hud-icon-btn" data-action="camp" title="Retourner au Camp / Hideout (B)">🏕️ Camp <span class="key-chip">B</span></button>`
              : ''
          }
          <button id="btn-mute" class="hud-icon-btn" data-action="mute">${ctx.muted ? '🔇' : '🔊'}</button>
        </div>
      </div>

      <div class="hud-log-box">${logHtml}</div>

      <div class="hud-bottom-bar">
        <div class="orb-shell" aria-label="Vie">
          <div class="orb-liquid life" style="height:${hpPct}%"></div>
          <div class="orb-gloss"></div>
          <div class="orb-text">
            <span>${Math.ceil(p.hp)}/${p.maxHp}</span>
            <span class="orb-sub">VIE</span>
          </div>
        </div>

        <div class="center-dock">
          <div class="dock-top-row">
            <div class="flasks-row">${flasksHtml}</div>
            <div class="skills-row">
              ${renderSkill('lmb', skills.lmb, p.cdLmb, (skills.lmb.cooldown * p.getSkillSupport('lmb').cooldownMult) / Math.max(0.4, stats.attackSpeed))}
              ${renderSkill('rmb', skills.rmb, p.cdRmb, skills.rmb.cooldown * p.getSkillSupport('rmb').cooldownMult * (1 - stats.cooldownReduction))}
              ${renderSkill('e', skills.e, p.cdE, skills.e.cooldown * p.getSkillSupport('e').cooldownMult * (1 - stats.cooldownReduction))}
              ${renderSkill('r', skills.r, p.cdR, skills.r.cooldown * p.getSkillSupport('r').cooldownMult * (1 - stats.cooldownReduction))}
              ${renderSkill('space', skills.space, p.cdSpace, skills.space.cooldown * (1 - stats.cooldownReduction))}
            </div>
          </div>
          <div class="xp-bar-row">
            <span class="xp-lvl">NIV. ${p.level}</span>
            <div class="xp-track"><div class="xp-fill" style="width:${xpPct}%"></div></div>
            <span class="xp-lvl" style="color:#fde047">🪙 ${p.gold}</span>
          </div>
        </div>

        <div class="orb-shell" aria-label="Mana">
          <div class="orb-liquid ${stats.bloodMagic ? 'life' : 'mana'}" style="height:${manaPct}%"></div>
          <div class="orb-gloss"></div>
          <div class="orb-text">
            <span>${stats.bloodMagic ? 'SANG' : `${Math.floor(p.mana)}/${p.maxMana}`}</span>
            <span class="orb-sub">${stats.bloodMagic ? 'MAGIE' : 'MANA'}</span>
          </div>
        </div>
      </div>
    `;

    if (nextHtml !== this.lastLiveHtml) {
      this.lastLiveHtml = nextHtml;
      this.liveHudWrap.innerHTML = nextHtml;
      const slot = this.liveHudWrap.querySelector('#minimap-slot');
      if (slot) slot.appendChild(this.minimapCanvas);
    }
  }

  private drawMinimap(ctx: HUDState): void {
    const mctx = this.minimapCanvas.getContext('2d');
    if (!mctx) return;
    const d = ctx.dungeon;
    const gs = d.gridSize;
    const size = 176;

    // On large 80x80 dungeons, show a crisp 46-tile scrolling tactical window centered on the Corgi!
    const viewTiles = d.isCamp ? gs : Math.min(gs, 46);
    const cell = size / viewTiles;

    const playerTileX = ctx.player.x / d.tileSize;
    const playerTileZ = ctx.player.z / d.tileSize;

    const minTileX = d.isCamp ? 0 : Math.max(0, Math.min(gs - viewTiles, playerTileX - viewTiles / 2));
    const minTileZ = d.isCamp ? 0 : Math.max(0, Math.min(gs - viewTiles, playerTileZ - viewTiles / 2));

    const toMapX = (tx: number) => (tx - minTileX) * cell;
    const toMapY = (tz: number) => (tz - minTileZ) * cell;

    mctx.fillStyle = '#09080d';
    mctx.fillRect(0, 0, size, size);

    const gxStart = Math.max(0, Math.floor(minTileX));
    const gxEnd = Math.min(gs, Math.ceil(minTileX + viewTiles));
    const gzStart = Math.max(0, Math.floor(minTileZ));
    const gzEnd = Math.min(gs, Math.ceil(minTileZ + viewTiles));

    for (let gz = gzStart; gz < gzEnd; gz++) {
      for (let gx = gxStart; gx < gxEnd; gx++) {
        const i = gz * gs + gx;
        if (!d.explored[i]) continue;
        const t = d.tiles[i] as TileType;
        const mx = toMapX(gx);
        const my = toMapY(gz);
        if (t === TileType.Floor) {
          mctx.fillStyle = 'rgba(148, 138, 165, 0.45)';
          mctx.fillRect(mx, my, cell + 0.5, cell + 0.5);
        } else if (t === TileType.Wall) {
          mctx.fillStyle = 'rgba(222, 188, 134, 0.78)';
          mctx.fillRect(mx, my, cell + 0.5, cell + 0.5);
        } else if (t === TileType.Hazard) {
          mctx.fillStyle =
            d.act.biome === 'abyss'
              ? 'rgba(249, 115, 22, 0.6)'
              : d.act.biome === 'wetlands'
                ? 'rgba(34, 197, 94, 0.48)'
                : 'rgba(56, 189, 248, 0.38)';
          mctx.fillRect(mx, my, cell + 0.5, cell + 0.5);
        }
      }
    }

    // Event markers (Strongbox gold, Breach magenta, Shrines emerald, NPCs cyan)
    for (const p of d.props) {
      if (
        p.kind === 'strongbox' ||
        p.kind === 'breach' ||
        p.kind === 'shrine' ||
        p.kind === 'npc_vendor' ||
        p.kind === 'map_device'
      ) {
        const gx = Math.floor(p.x / d.tileSize);
        const gz = Math.floor(p.z / d.tileSize);
        if (!d.explored[gz * gs + gx]) continue;
        const mx = toMapX(p.x / d.tileSize);
        const my = toMapY(p.z / d.tileSize);
        if (mx < 0 || mx > size || my < 0 || my > size) continue;
        mctx.fillStyle =
          p.kind === 'strongbox'
            ? '#facc15'
            : p.kind === 'breach'
              ? '#d946ef'
              : p.kind === 'shrine'
                ? '#4ade80'
                : p.kind === 'npc_vendor'
                  ? '#fb923c'
                  : '#38bdf8';
        mctx.beginPath();
        mctx.arc(mx, my, 3.3, 0, Math.PI * 2);
        mctx.fill();
      }
    }

    if (!d.isCamp) {
      // Edge-clamped Boss Skull compass marker so you always know which way to push!
      const rawBx = toMapX(d.bossPos.x / d.tileSize);
      const rawBz = toMapY(d.bossPos.z / d.tileSize);
      const bx = Math.max(9, Math.min(size - 9, rawBx));
      const bz = Math.max(9, Math.min(size - 9, rawBz));

      mctx.fillStyle = ctx.bossDefeated ? '#38bdf8' : '#ef4444';
      mctx.beginPath();
      mctx.arc(bx, bz, 5.5, 0, Math.PI * 2);
      mctx.fill();
      mctx.font = 'bold 9px sans-serif';
      mctx.textAlign = 'center';
      mctx.textBaseline = 'middle';
      mctx.fillStyle = '#fff';
      mctx.fillText(ctx.bossDefeated ? '◎' : '☠', bx, bz + 0.5);
    }

    // Player Dot
    const px = toMapX(playerTileX);
    const pz = toMapY(playerTileZ);
    mctx.fillStyle = '#facc15';
    mctx.beginPath();
    mctx.arc(px, pz, 3.9, 0, Math.PI * 2);
    mctx.fill();
    mctx.strokeStyle = '#000';
    mctx.lineWidth = 1;
    mctx.stroke();
  }

  private computeModalKey(ctx: HUDState): string {
    if (ctx.state === 'playing' || ctx.state === 'tree') return 'none';
    if (ctx.state === 'menu') return `menu:${ctx.selectedClass}:${ctx.isFullscreen}`;
    if (ctx.state === 'inventory') {
      const p = ctx.player;
      const eqSig = Object.values(p.equipment).map((i) => i?.id ?? '-').join(',');
      const bagSig = p.backpack.map((i) => `${i.id}:${i.affixes.length}`).join(',');
      return `inv:${eqSig}:${bagSig}:${p.chaosOrbs}:${p.gold}:${p.level}`;
    }
    if (ctx.state === 'gems') {
      const p = ctx.player;
      const sockSig = Object.values(p.skillSupports).flat().map((g) => g?.instanceId ?? '-').join(',');
      const bagSig = p.gemBag.map((g) => g.instanceId).join(',');
      return `gems:${sockSig}:${bagSig}`;
    }
    if (ctx.state === 'vendor') {
      return `vendor:${ctx.player.gold}:${ctx.player.chaosOrbs}:${ctx.player.gemBag.length}:${ctx.player.backpack.length}`;
    }
    if (ctx.state === 'mapdevice') {
      return `mapdev:${ctx.runStats.highestUnlockedAct}:${ctx.runStats.hideoutUnlocked}:${ctx.runStats.atlasTierReached}`;
    }
    return `${ctx.state}:${ctx.runStats.enemiesKilled}:${ctx.runStats.actReached}`;
  }

  private renderModal(ctx: HUDState): void {
    if (ctx.state === 'playing' || ctx.state === 'tree') {
      this.modalLayer.innerHTML = '';
      return;
    }

    if (ctx.state === 'menu') {
      const cards = CLASS_LIST.map((c) => {
        const sel = c.id === ctx.selectedClass;
        const starterDef = SUPPORT_GEM_DEFS[c.starterGem];
        return `
          <button class="class-card ${sel ? 'selected' : ''}" data-action="select-class" data-id="${c.id}">
            <div class="class-name">${c.name}</div>
            <div class="class-arch" style="color:${c.accentColor}">${c.title}</div>
            <div class="class-desc">${c.description}</div>
            <div style="font-size:10.5px;color:${starterDef.color}">💎 Support : ${starterDef.name}</div>
            <div class="class-attrs">
              <span>FOR ${c.baseStr}</span>
              <span>DEX ${c.baseDex}</span>
              <span>INT ${c.baseInt}</span>
            </div>
          </button>
        `;
      }).join('');

      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel">
            <h1 class="game-title">PATH OF CORGI</h1>
            <p class="game-sub">
              Hack &amp; Slash Voxel 3D · Camp &amp; Hideout · Gemmes de Support · Arbre PoE · Événements &amp; Atlas Infini
            </p>
            <div class="class-grid">${cards}</div>
            <div class="controls-strip">
              <span><span class="key-chip">ZQSD / Clic PoE</span> Déplacement</span>
              <span><span class="key-chip">LMB / RMB / E / R</span> Compétences</span>
              <span><span class="key-chip">1 · 2 · 3</span> Flacons</span>
              <span><span class="key-chip">G</span> Gemmes Support</span>
              <span><span class="key-chip">P</span> Arbre Passifs</span>
              <span><span class="key-chip">I</span> Inventaire</span>
              <span><span class="key-chip">B</span> Camp / Hideout</span>
            </div>
            <div class="btn-row">
              <button id="btn-play" class="btn-primary" data-action="start-camp">🏕️ DÉMARRER AU CAMP</button>
              <button id="btn-play-fast" class="btn-secondary" data-action="start-dungeon">⚔️ DIRECT EN ACTE I</button>
              <button id="btn-menu-fs" class="btn-secondary" data-action="fullscreen">${ctx.isFullscreen ? '🗗 QUITTER PLEIN ÉCRAN' : '⛶ PLEIN ÉCRAN'}</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'gems') {
      const p = ctx.player;
      const activeSlots: ActiveSkillSlot[] = ['lmb', 'rmb', 'e', 'r'];

      const skillsHtml = activeSlots
        .map((slot) => {
          const sk = p.classDef.skills[slot];
          const sockets = p.skillSupports[slot];
          const compiled = p.getSkillSupport(slot);
          const effMana = Math.round(sk.manaCost * compiled.manaMult);

          const sockBtns = ([0, 1] as const)
            .map((idx) => {
              const g = sockets[idx];
              if (!g) {
                return `<span class="gem-socket">○ Emplacement Support vide</span>`;
              }
              const def = SUPPORT_GEM_DEFS[g.gemId];
              return `<button class="gem-socket filled" data-action="unsocket-gem" data-slot="${slot}" data-idx="${idx}" style="border-color:${def.color}" title="Cliquer pour retirer">${def.icon} ${def.name} ✕</button>`;
            })
            .join('');

          return `
            <div class="gem-skill-row">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong style="font-family:var(--font-display);font-size:13.5px;color:#fde68a">${SKILL_EMOJI[sk.icon] ?? '⚔️'} ${sk.name} (${sk.keyLabel})</strong>
                <span style="font-size:11px;color:#93c5fd">Coût Mana : ${effMana} · ×${compiled.damageMult.toFixed(2)} Dégâts</span>
              </div>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${sk.description}</div>
              <div class="gem-sockets-row">${sockBtns}</div>
            </div>
          `;
        })
        .join('');

      const stashHtml =
        p.gemBag.length === 0
          ? `<div style="grid-column:1/-1;color:var(--text-muted);font-size:12px">Aucune gemme en réserve. Trouvez-en dans les Coffres-Forts, Brèches ou chez Forge-Toutou au Camp !</div>`
          : p.gemBag
              .map((g) => {
                const def = SUPPORT_GEM_DEFS[g.gemId];
                return `
                  <div class="gem-stash-card" style="border-color:${def.color}">
                    <div style="font-family:var(--font-display);font-size:12.5px;font-weight:700;color:${def.color}">${def.icon} ${def.name}</div>
                    <div style="font-size:11px;color:#d6ccbc">${def.description}</div>
                    <div style="display:flex;gap:4px;margin-top:4px">
                      <button class="mini-btn" data-action="socket-gem" data-id="${g.instanceId}" data-slot="lmb">→ LMB</button>
                      <button class="mini-btn" data-action="socket-gem" data-id="${g.instanceId}" data-slot="rmb">→ RMB</button>
                      <button class="mini-btn" data-action="socket-gem" data-id="${g.instanceId}" data-slot="e">→ E</button>
                      <button class="mini-btn" data-action="socket-gem" data-id="${g.instanceId}" data-slot="r">→ R</button>
                    </div>
                  </div>
                `;
              })
              .join('');

      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel" style="max-width:760px">
            <div class="inv-header" style="margin-bottom:12px">
              <h2 class="inv-title">💎 GEMMES DE COMPÉTENCES &amp; SUPPORTS</h2>
              <button class="hud-icon-btn" data-action="resume">Fermer (G)</button>
            </div>
            ${skillsHtml}
            <div class="slot-hdr" style="margin:12px 0 6px">Réserve de Gemmes de Support (${p.gemBag.length})</div>
            <div class="gem-stash-grid">${stashHtml}</div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'vendor') {
      const p = ctx.player;
      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel" style="max-width:680px">
            <div class="inv-header">
              <h2 class="inv-title">⚒️ FORGE-TOUTOU — MARCHAND &amp; ARTISAN</h2>
              <span style="color:#fde047;font-weight:800;font-size:14px">🪙 ${p.gold} Or</span>
            </div>
            <p class="game-sub" style="margin:10px 0 0;text-align:left">
              « Wouf ! Apporte-moi l'or des cryptes et je forgerai ton destin, jeune exilé. »
            </p>
            <div class="vendor-grid">
              <div class="vendor-card">
                <h3>◆ Orbe du Chaos</h3>
                <p>Relance aléatoirement 3 à 4 affixes Rare sur n'importe quel objet de votre sac.</p>
                <button class="btn-primary" data-action="vendor-buy" data-sku="chaos" style="padding:8px 14px;font-size:12px" ${p.gold < 50 ? 'disabled' : ''}>Acheter · 50 Or</button>
              </div>
              <div class="vendor-card">
                <h3>💎 Gemme de Support</h3>
                <p>Obtenez une nouvelle Gemme de Support à sertir sur vos compétences (G).</p>
                <button class="btn-primary" data-action="vendor-buy" data-sku="gem" style="padding:8px 14px;font-size:12px" ${p.gold < 45 ? 'disabled' : ''}>Acheter · 45 Or</button>
              </div>
              <div class="vendor-card">
                <h3>🎁 Pari Mystère (Rare / Unique)</h3>
                <p>Forge un équipement Rare garanti avec une belle chance de tomber un objet Unique !</p>
                <button class="btn-primary" data-action="vendor-buy" data-sku="gamble" style="padding:8px 14px;font-size:12px" ${p.gold < 65 ? 'disabled' : ''}>Parier · 65 Or</button>
              </div>
              <div class="vendor-card">
                <h3>📜 Parchemin de Respec</h3>
                <p>Rembourse tous vos points alloués dans l'Arbre de Passifs pour refaire votre build.</p>
                <button class="btn-secondary" data-action="vendor-buy" data-sku="respec" style="padding:8px 14px;font-size:12px" ${p.gold < 40 ? 'disabled' : ''}>Réinitialiser · 40 Or</button>
              </div>
            </div>
            <div class="btn-row">
              <button class="btn-secondary" data-action="resume">Fermer</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'mapdevice') {
      const s = ctx.runStats;
      const nextTier = Math.max(1, s.atlasTierReached + 1);
      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel" style="max-width:720px">
            <div class="inv-header">
              <h2 class="inv-title">${s.hideoutUnlocked ? "🌌 DISPOSITIF DE L'ATLAS INFINI" : '🌀 PORTAIL DE CAMPAGNE'}</h2>
              <button class="hud-icon-btn" data-action="resume">Fermer</button>
            </div>
            <p class="game-sub" style="margin:10px 0 0;text-align:left">
              Choisissez votre destination procédurale. Chaque donjon génère une nouvelle carte, des Coffres-Forts et une Brèche du Néant.
            </p>
            <div class="act-select-grid">
              <button class="act-card" data-action="enter-act" data-act="1">
                <strong style="color:#fde68a;font-family:var(--font-display)">ACTE I — LA CRYPTE OUBLIÉE</strong>
                <span style="font-size:12px;color:#cbbfa9">Squelettes, Golems &amp; Boss Malakai</span>
              </button>
              <button class="act-card" data-action="enter-act" data-act="2" ${s.highestUnlockedAct < 2 ? 'disabled' : ''}>
                <strong style="color:#4ade80;font-family:var(--font-display)">ACTE II — LES MARAIS DES DÉCHUS</strong>
                <span style="font-size:12px;color:#cbbfa9">${s.highestUnlockedAct < 2 ? '🔒 Terminez l\'Acte I pour débloquer' : 'Tisseuses, Goules &amp; Boss Gor\'gath'}</span>
              </button>
              <button class="act-card" data-action="enter-act" data-act="3" ${s.highestUnlockedAct < 3 ? 'disabled' : ''}>
                <strong style="color:#fb7185;font-family:var(--font-display)">ACTE III — LE CREUSET ABYSSAL</strong>
                <span style="font-size:12px;color:#cbbfa9">${s.highestUnlockedAct < 3 ? '🔒 Terminez l\'Acte II pour débloquer' : 'Lave, Cristaux &amp; Boss Malphor'}</span>
              </button>
              <button class="act-card" data-action="enter-act" data-act="4" data-tier="${nextTier}" style="border-color:#a855f7" ${!s.hideoutUnlocked ? 'disabled' : ''}>
                <strong style="color:#d8b4fe;font-family:var(--font-display)">♾️ ATLAS INFINI — CARTE TIER ${nextTier}</strong>
                <span style="font-size:12px;color:#cbbfa9">${!s.hideoutUnlocked ? '🔒 Terminez l\'Acte III pour débloquer le Hideout & l\'Atlas' : 'Modificateurs aléatoires · Loot &amp; XP massifs'}</span>
              </button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'inventory') {
      const p = ctx.player;
      const stats = p.getStats();
      const slots: EquipSlot[] = ['weapon', 'helmet', 'armor', 'collar', 'ring', 'boots'];

      const paperdollHtml = slots
        .map((slot) => {
          const item = p.equipment[slot];
          if (!item) {
            return `
              <div class="equip-slot-card">
                <span class="slot-hdr">${SLOT_LABELS[slot]}</span>
                <span class="slot-item-sub" style="opacity:0.5">Vide</span>
              </div>
            `;
          }
          const meta = RARITY_META[item.rarity];
          const primaryStat = item.baseDamage
            ? `Dégâts ${item.baseDamage} · ${item.baseAttackSpeed?.toFixed(2)}x`
            : `Armure ${item.baseArmor ?? 0}`;
          return `
            <div class="equip-slot-card" style="border-color:${meta.border}">
              <span class="slot-hdr">${SLOT_LABELS[slot]}</span>
              <div class="slot-item-name" style="color:${meta.color}">${item.name}</div>
              <div class="slot-item-sub">${primaryStat}</div>
              ${item.affixes.slice(0, 2).map((a) => `<div class="slot-item-sub" style="color:#93c5fd">${a.label}</div>`).join('')}
            </div>
          `;
        })
        .join('');

      const bagHtml =
        p.backpack.length === 0
          ? `<div style="grid-column:1/-1;color:var(--text-muted);font-size:12px;padding:10px 0">Sac vide. Ramassez les objets au sol avec <strong>F</strong> ou en cliquant leur étiquette.</div>`
          : p.backpack
              .map((item: EquipmentItem) => {
                const meta = RARITY_META[item.rarity];
                const eq = p.equipment[item.slot];
                const delta = scoreItem(item) - scoreItem(eq);
                const deltaBadge =
                  delta > 0
                    ? `<span class="delta-up">▲ +${delta}</span>`
                    : delta < 0
                      ? `<span class="delta-down">▼ ${delta}</span>`
                      : '';
                const baseLine = item.baseDamage
                  ? `Dégâts ${item.baseDamage} · ${item.baseAttackSpeed?.toFixed(2)}x`
                  : `Armure ${item.baseArmor ?? 0}`;

                return `
                  <div class="bag-card" style="border-color:${meta.border}">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
                      <span class="slot-hdr">${SLOT_LABELS[item.slot]} · iLvl ${item.itemLevel}</span>
                      ${deltaBadge}
                    </div>
                    <div class="slot-item-name" style="color:${meta.color}">${item.name}</div>
                    <div class="slot-item-sub">${baseLine}</div>
                    ${item.affixes.map((a) => `<div class="slot-item-sub" style="color:#93c5fd">${a.label}</div>`).join('')}
                    ${item.uniqueEffect ? `<div class="slot-item-sub" style="color:#fb923c">★ ${item.uniqueEffect}</div>` : ''}
                    <div class="bag-card-actions">
                      <button class="mini-btn" data-action="equip-bag" data-id="${item.id}">Équiper</button>
                      ${
                        p.chaosOrbs > 0 && item.rarity !== 'unique'
                          ? `<button class="mini-btn chaos" data-action="chaos-bag" data-id="${item.id}" title="Relancer les affixes Rare (coûte 1 Orbe du Chaos)">◆ Chaos</button>`
                          : ''
                      }
                      <button class="mini-btn" data-action="salvage-bag" data-id="${item.id}" title="Vendre pour de l'or">🪙</button>
                    </div>
                  </div>
                `;
              })
              .join('');

      this.modalLayer.innerHTML = `
        <div class="inv-drawer">
          <div class="inv-header">
            <h2 class="inv-title">INVENTAIRE · ${p.classDef.name.toUpperCase()}</h2>
            <button class="hud-icon-btn" data-action="resume">Fermer (I)</button>
          </div>

          <div class="paperdoll-grid">${paperdollHtml}</div>

          <div class="attr-strip">
            <span style="color:#f87171">FOR <strong>${stats.str}</strong></span>
            <span style="color:#4ade80">DEX <strong>${stats.dex}</strong></span>
            <span style="color:#60a5fa">INT <strong>${stats.int}</strong></span>
          </div>

          <div class="stats-mini-grid">
            <span>Dégâts Mêlée : <strong>${stats.meleeDamage}</strong></span>
            <span>Dégâts Proj./Sort : <strong>${stats.projectileDamage}/${stats.spellDamage}</strong></span>
            <span>Critique : <strong>${Math.round(stats.critChance * 100)}% (${Math.round(stats.critMulti * 100)}%)</strong></span>
            <span>Armure : <strong>${stats.armor} (${Math.round(stats.damageReduction * 100)}%)</strong></span>
            <span>Vol de Vie : <strong>${Math.round(stats.lifesteal * 100)}%</strong></span>
            <span>Orbes du Chaos : <strong style="color:#fde047">◆ ${p.chaosOrbs}</strong></span>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px">
            <span class="slot-hdr">Sac à dos (${p.backpack.length} / ${p.maxBackpack})</span>
            <span class="slot-hdr" style="color:#fde047">🪙 ${p.gold} Or</span>
          </div>
          <div class="bag-grid">${bagHtml}</div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'paused') {
      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel" style="max-width:460px;text-align:center">
            <h2 class="game-title" style="font-size:28px">PAUSE</h2>
            <p class="game-sub">Le Corgi reprend son souffle...</p>
            <div class="btn-row">
              <button class="btn-primary" data-action="resume">Reprendre</button>
              <button class="btn-secondary" data-action="camp">🏕️ Camp / Hideout</button>
              <button class="btn-secondary" data-action="menu">Menu</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'gameover' || ctx.state === 'victory') {
      const isWin = ctx.state === 'victory';
      const s = ctx.runStats;
      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel" style="max-width:640px;text-align:center;border-color:${isWin ? '#f59e0b' : '#dc2626'}">
            <h2 class="game-title" style="font-size:30px;color:${isWin ? '#fde047' : '#f87171'}">
              ${isWin ? 'REPAIRE & ATLAS DÉBLOQUÉS !' : 'VOUS AVEZ SUCCOMBÉ'}
            </h2>
            <p class="game-sub">
              ${
                isWin
                  ? "Malphor est vaincu ! Votre Repaire du Corgi (Hideout) et le Dispositif de l'Atlas Infini sont ouverts."
                  : 'Vous pouvez retourner au Campement avec tout votre équipement ou recommencer une nouvelle run.'
              }
            </p>
            <div class="run-stats-grid">
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.atlasTierReached > 0 ? `Atlas T${s.atlasTierReached}` : `Acte ${s.actReached}`}</div>
                <div class="run-stat-lbl">Progression</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.damageDealt.toLocaleString('fr-FR')}</div>
                <div class="run-stat-lbl">Dégâts infligés</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.enemiesKilled}</div>
                <div class="run-stat-lbl">Monstres (${s.eventsCleared} Événements)</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.lootFound}</div>
                <div class="run-stat-lbl">Loots (${s.uniquesFound} ★ Uniques)</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">Niv. ${s.levelReached}</div>
                <div class="run-stat-lbl">Niveau atteint</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${formatTime(s.timeSurvived)}</div>
                <div class="run-stat-lbl">Temps de jeu</div>
              </div>
            </div>
            <div class="btn-row">
              <button id="btn-back-camp" class="btn-primary" data-action="camp">
                ${isWin ? '🏰 Aller au Repaire (Hideout)' : '🏕️ Retour au Camp (Garder le stuff)'}
              </button>
              <button id="btn-retry" class="btn-secondary" data-action="restart">🔄 Nouvelle Run</button>
              <button class="btn-secondary" data-action="menu">Classes</button>
            </div>
          </div>
        </div>
      `;
    }
  }
}
