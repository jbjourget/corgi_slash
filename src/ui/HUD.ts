import {
  RARITY_META,
  SLOT_LABELS,
  type ClassId,
  type CombatLogEntry,
  type EquipSlot,
  type EquipmentItem,
  type GameState,
  type GroundLoot,
  type RunStats,
} from '../types';
import { CLASS_LIST } from '../data/Classes';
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

export interface HUDActions {
  onSelectClass: (id: ClassId) => void;
  onStartGame: () => void;
  onRestart: () => void;
  onEnterAtlas: () => void;
  onResume: () => void;
  onToggleInventory: () => void;
  onToggleTree: () => void;
  onToggleMute: () => void;
  onUseFlask: (idx: 0 | 1 | 2) => void;
  onPickupLoot: (lootId: string) => void;
  onEquipBagItem: (itemId: string) => void;
  onChaosBagItem: (itemId: string) => void;
  onSalvageBagItem: (itemId: string) => void;
  onReturnMenu: () => void;
}

export interface HUDState {
  state: GameState;
  selectedClass: ClassId;
  player: Player;
  dungeon: GeneratedDungeon;
  boss: Monster | null;
  targetElite: Monster | null;
  bossDefeated: boolean;
  portalOpen: boolean;
  zoneBannerTimer: number;
  combatLog: CombatLogEntry[];
  lootViews: GroundLootView[];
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
      } else if (act === 'start') {
        this.actions.onStartGame();
      } else if (act === 'restart') {
        this.actions.onRestart();
      } else if (act === 'atlas') {
        this.actions.onEnterAtlas();
      } else if (act === 'resume') {
        this.actions.onResume();
      } else if (act === 'inventory') {
        this.actions.onToggleInventory();
      } else if (act === 'tree') {
        this.actions.onToggleTree();
      } else if (act === 'mute') {
        this.actions.onToggleMute();
      } else if (act === 'menu') {
        this.actions.onReturnMenu();
      } else if (act === 'flask' && btn.dataset.idx) {
        this.actions.onUseFlask(Number(btn.dataset.idx) as 0 | 1 | 2);
      } else if (act === 'pickup' && btn.dataset.id) {
        this.actions.onPickupLoot(btn.dataset.id);
      } else if (act === 'equip-bag' && btn.dataset.id) {
        this.actions.onEquipBagItem(btn.dataset.id);
      } else if (act === 'chaos-bag' && btn.dataset.id) {
        this.actions.onChaosBagItem(btn.dataset.id);
      } else if (act === 'salvage-bag' && btn.dataset.id) {
        this.actions.onSalvageBagItem(btn.dataset.id);
      }
    });
  }

  public render(ctx: HUDState): void {
    const showLive = ctx.state === 'playing' || ctx.state === 'inventory' || ctx.state === 'paused';

    // 1. World-space Floating Damage & Clickable Loot Plates (60fps smooth)
    if (showLive) {
      this.renderWorldOverlay(ctx.damageViews, ctx.lootViews);
    } else {
      if (this.worldOverlay.childElementCount > 0) this.worldOverlay.innerHTML = '';
    }

    // 2. Live HUD Bars + Minimap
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

    // 3. Modals / Drawers (only re-rendered when state key changes!)
    const key = this.computeModalKey(ctx);
    if (key !== this.lastModalKey) {
      this.lastModalKey = key;
      this.renderModal(ctx);
    }
  }

  private renderWorldOverlay(damages: FloatingDamageView[], loots: GroundLootView[]): void {
    let html = '';
    for (const d of damages) {
      html += `<div class="dmg-float" style="left:${d.x.toFixed(1)}px;top:${d.y.toFixed(1)}px;color:${d.color};font-size:${d.size}px;opacity:${d.opacity.toFixed(2)}">${d.text}</div>`;
    }
    for (const lv of loots) {
      if (lv.loot.kind === 'chaos_orb') {
        html += `<button class="loot-plate" data-action="pickup" data-id="${lv.loot.id}" style="left:${lv.screenX.toFixed(1)}px;top:${lv.screenY.toFixed(1)}px;color:#fde68a;background:rgba(42,24,8,0.95);border-color:#f59e0b">◆ ORBE DU CHAOS${lv.isNearest ? ' [F]' : ''}</button>`;
      } else if (lv.loot.item) {
        const meta = RARITY_META[lv.loot.item.rarity];
        html += `<button class="loot-plate" data-action="pickup" data-id="${lv.loot.id}" style="left:${lv.screenX.toFixed(1)}px;top:${lv.screenY.toFixed(1)}px;color:${meta.color};background:${meta.bg};border-color:${meta.border}">${lv.loot.item.name.toUpperCase()} [${meta.label.toUpperCase()}]${lv.isNearest ? ' [F]' : ''}</button>`;
      }
    }
    this.worldOverlay.innerHTML = html;
  }

  private renderLiveHud(ctx: HUDState): void {
    const p = ctx.player;
    const stats = p.getStats();
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    const manaPct = stats.bloodMagic
      ? 100
      : Math.max(0, Math.min(100, (p.mana / Math.max(1, p.maxMana)) * 100));
    const xpPct = Math.max(0, Math.min(100, (p.xp / Math.max(1, p.xpToNext)) * 100));

    // Boss or Rare Elite Bar
    const featured = ctx.boss && !ctx.boss.dead ? ctx.boss : ctx.targetElite && !ctx.targetElite.dead ? ctx.targetElite : null;
    const bossHtml = featured
      ? `
        <div class="hud-boss-wrap">
          <div class="hud-boss-name">${featured.isBoss ? '👑 ' : ''}${featured.name.toUpperCase()}</div>
          <div class="hud-boss-sub">${featured.isBoss ? ctx.dungeon.act.bossSubtitle : `ÉLITE · ${featured.mods.join(' · ')}`}</div>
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
    const skillSlot = (
      sk: typeof skills.lmb,
      cdLeft: number,
      cdMax: number
    ) => {
      const ready = cdLeft <= 0.04;
      const pct = ready ? 0 : Math.min(100, (cdLeft / Math.max(0.05, cdMax)) * 100);
      const oom = !p.canPaySkillCost(sk.manaCost);
      return `
        <div class="skill-slot ${ready ? 'ready' : ''} ${oom ? 'oom' : ''}" title="${sk.name} : ${sk.description}">
          <span>${SKILL_EMOJI[sk.icon] ?? '⚔️'}</span>
          ${!ready ? `<div class="skill-cd-mask" style="height:${pct}%"></div>` : ''}
          ${!ready && cdLeft > 0.15 ? `<div class="skill-cd-num">${cdLeft.toFixed(1)}</div>` : ''}
          <span class="skill-keycap">${sk.keyLabel}</span>
          ${sk.manaCost > 0 ? `<span class="skill-mana">${sk.manaCost}</span>` : ''}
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

    const nextHtml = `
      ${bossHtml}
      ${bannerHtml}

      <div class="hud-top-right">
        <div class="minimap-frame" id="minimap-slot"></div>
        <div class="quest-panel">
          <div class="quest-act-title">${ctx.dungeon.act.title}</div>
          <div class="quest-line ${ctx.bossDefeated ? 'done' : ''}">• Vaincre ${ctx.dungeon.act.bossName}</div>
          <div class="quest-line">${ctx.portalOpen ? '• ✦ Emprunter le Portail (Salle du Boss)' : '• Explorer le donjon jusqu\'au crâne rouge'}</div>
          ${atlasModsHtml}
        </div>
        <div class="hud-top-btns">
          <button id="btn-tree" class="hud-icon-btn" data-action="tree" title="Arbre de Compétences (P)">
            🌳 Arbre <span class="key-chip">P</span>
            ${p.passivePoints > 0 ? `<span class="hud-badge pulse">${p.passivePoints}</span>` : ''}
          </button>
          <button id="btn-inventory" class="hud-icon-btn" data-action="inventory" title="Inventaire (I ou Tab)">
            🎒 Sac <span class="key-chip">I</span>
            ${p.backpack.length > 0 ? `<span class="hud-badge">${p.backpack.length}</span>` : ''}
          </button>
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
              ${skillSlot(skills.lmb, p.cdLmb, skills.lmb.cooldown / Math.max(0.4, stats.attackSpeed))}
              ${skillSlot(skills.rmb, p.cdRmb, skills.rmb.cooldown * (1 - stats.cooldownReduction))}
              ${skillSlot(skills.e, p.cdE, skills.e.cooldown * (1 - stats.cooldownReduction))}
              ${skillSlot(skills.r, p.cdR, skills.r.cooldown * (1 - stats.cooldownReduction))}
              ${skillSlot(skills.space, p.cdSpace, skills.space.cooldown * (1 - stats.cooldownReduction))}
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
      if (slot) {
        slot.appendChild(this.minimapCanvas);
      }
    }
  }

  private drawMinimap(ctx: HUDState): void {
    const mctx = this.minimapCanvas.getContext('2d');
    if (!mctx) return;
    const d = ctx.dungeon;
    const gs = d.gridSize;
    const size = 176;
    const cell = size / gs;

    mctx.fillStyle = '#09080d';
    mctx.fillRect(0, 0, size, size);

    for (let gz = 0; gz < gs; gz++) {
      for (let gx = 0; gx < gs; gx++) {
        const i = gz * gs + gx;
        if (!d.explored[i]) continue;
        const t = d.tiles[i] as TileType;
        if (t === TileType.Floor) {
          mctx.fillStyle = 'rgba(138, 128, 152, 0.42)';
          mctx.fillRect(gx * cell, gz * cell, cell + 0.4, cell + 0.4);
        } else if (t === TileType.Wall) {
          mctx.fillStyle = 'rgba(218, 184, 130, 0.72)';
          mctx.fillRect(gx * cell, gz * cell, cell + 0.4, cell + 0.4);
        } else if (t === TileType.Hazard) {
          mctx.fillStyle =
            d.act.biome === 'abyss'
              ? 'rgba(249, 115, 22, 0.55)'
              : d.act.biome === 'wetlands'
                ? 'rgba(34, 197, 94, 0.45)'
                : 'rgba(56, 189, 248, 0.35)';
          mctx.fillRect(gx * cell, gz * cell, cell + 0.4, cell + 0.4);
        }
      }
    }

    // Start Waypoint (Blue dot)
    mctx.fillStyle = '#38bdf8';
    mctx.beginPath();
    mctx.arc((d.startPos.x / d.tileSize) * cell, (d.startPos.z / d.tileSize) * cell, 3.2, 0, Math.PI * 2);
    mctx.fill();

    // Boss Room Skull Marker (Always visible as compass objective!)
    const bx = (d.bossPos.x / d.tileSize) * cell;
    const bz = (d.bossPos.z / d.tileSize) * cell;
    mctx.fillStyle = ctx.bossDefeated ? '#38bdf8' : '#ef4444';
    mctx.beginPath();
    mctx.arc(bx, bz, 5.2, 0, Math.PI * 2);
    mctx.fill();
    mctx.font = 'bold 9px sans-serif';
    mctx.textAlign = 'center';
    mctx.textBaseline = 'middle';
    mctx.fillStyle = '#fff';
    mctx.fillText(ctx.bossDefeated ? '◎' : '☠', bx, bz + 0.5);

    // Player Dot (bright gold)
    const px = (ctx.player.x / d.tileSize) * cell;
    const pz = (ctx.player.z / d.tileSize) * cell;
    mctx.fillStyle = '#facc15';
    mctx.beginPath();
    mctx.arc(px, pz, 3.6, 0, Math.PI * 2);
    mctx.fill();
    mctx.strokeStyle = '#000';
    mctx.lineWidth = 1;
    mctx.stroke();
  }

  private computeModalKey(ctx: HUDState): string {
    if (ctx.state === 'playing' || ctx.state === 'tree') return 'none';
    if (ctx.state === 'menu') return `menu:${ctx.selectedClass}`;
    if (ctx.state === 'inventory') {
      const p = ctx.player;
      const eqSig = Object.values(p.equipment)
        .map((i) => i?.id ?? '-')
        .join(',');
      const bagSig = p.backpack.map((i) => `${i.id}:${i.affixes.length}`).join(',');
      return `inv:${eqSig}:${bagSig}:${p.chaosOrbs}:${p.gold}:${p.level}`;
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
        return `
          <button class="class-card ${sel ? 'selected' : ''}" data-action="select-class" data-id="${c.id}">
            <div class="class-name">${c.name}</div>
            <div class="class-arch" style="color:${c.accentColor}">${c.title}</div>
            <div class="class-desc">${c.description}</div>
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
              Hack &amp; Slash Voxel Dark Fantasy · 3 Actes procéduraux + Atlas Infini · Arbre de Passifs complet
            </p>
            <div class="class-grid">${cards}</div>
            <div class="controls-strip">
              <span><span class="key-chip">ZQSD / WASD</span> Déplacement</span>
              <span><span class="key-chip">LMB / RMB / E / R</span> Compétences</span>
              <span><span class="key-chip">Espace</span> Zoomies</span>
              <span><span class="key-chip">1 · 2 · 3</span> Flacons</span>
              <span><span class="key-chip">F / Clic</span> Loot</span>
              <span><span class="key-chip">I</span> Inventaire</span>
              <span><span class="key-chip">P</span> Arbre Passifs</span>
            </div>
            <div class="btn-row">
              <button id="btn-play" class="btn-primary" data-action="start">⚔️ ENTRER DANS LA CRYPTE</button>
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
            <p class="game-sub">Le Corgi aiguise ses crocs...</p>
            <div class="btn-row">
              <button class="btn-primary" data-action="resume">Reprendre</button>
              <button class="btn-secondary" data-action="restart">Nouvelle Run</button>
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
              ${isWin ? 'CAMPAGNE TERMINÉE !' : 'VOUS AVEZ SUCCOMBÉ'}
            </h2>
            <p class="game-sub">
              ${
                isWin
                  ? "Malphor est vaincu ! Vous avez débloqué L'Atlas du Néant (Mode Infini) pour chasser le loot ultime."
                  : 'Les profondeurs ont eu raison de vos petites pattes. Reprenez le combat !'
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
                <div class="run-stat-lbl">Monstres tués (${s.elitesKilled} Élites)</div>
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
              ${isWin ? `<button id="btn-atlas" class="btn-primary" data-action="atlas">♾️ Entrer dans l'Atlas Infini</button>` : ''}
              <button id="btn-retry" class="${isWin ? 'btn-secondary' : 'btn-primary'}" data-action="restart">🔄 Nouvelle Partie</button>
              <button class="btn-secondary" data-action="menu">Classes / Menu</button>
            </div>
          </div>
        </div>
      `;
    }
  }
}
