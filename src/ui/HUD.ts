import {
  RARITY_META,
  type EquipmentItem,
  type GameState,
  type GroundLoot,
  type PassiveDef,
  type RunStats,
} from '../types';
import type { Corgi } from '../entities/Corgi';
import type { Enemy } from '../entities/Enemy';

export interface HUDActions {
  onStartGame: () => void;
  onRestart: () => void;
  onContinueEndless: () => void;
  onResume: () => void;
  onOpenInventory: () => void;
  onToggleMute: () => void;
  onSelectPassive: (passiveId: string) => void;
  onEquipFromBag: (itemId: string) => void;
  onEquipGroundLoot: (lootId: string) => void;
  onToggleAutoLoot: (enabled: boolean) => void;
  onReturnMenu: () => void;
}

export interface HUDRenderContext {
  state: GameState;
  player: Corgi;
  wave: number;
  endlessMode: boolean;
  enemiesRemaining: number;
  boss: Enemy | null;
  waveBannerText: string;
  waveBannerTimer: number;
  nearestLoot: GroundLoot | null;
  levelUpChoices: PassiveDef[];
  runStats: RunStats;
  muted: boolean;
  autoLoot: boolean;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function renderDelta(diff: number, suffix = '', isPercent = false): string {
  const rounded = isPercent ? Math.round(diff * 100) : Math.round(diff * 100) / 100;
  if (Math.abs(rounded) < 0.005) {
    return `<span class="delta-same">=</span>`;
  }
  if (rounded > 0) {
    return `<span class="delta-up">▲ +${rounded}${suffix}</span>`;
  }
  return `<span class="delta-down">▼ ${rounded}${suffix}</span>`;
}

function renderItemComparisonRows(item: EquipmentItem, equipped: EquipmentItem): string {
  if (item.slot === 'sword' && item.swordStats && equipped.swordStats) {
    const s = item.swordStats;
    const eq = equipped.swordStats;
    return `
      <div class="loot-stat-line">
        <span>Dégâts : <strong>${s.damage}</strong></span>
        ${renderDelta(s.damage - eq.damage)}
      </div>
      <div class="loot-stat-line">
        <span>Vit. Attaque : <strong>${s.attackSpeed.toFixed(2)}x</strong></span>
        ${renderDelta(s.attackSpeed - eq.attackSpeed, 'x')}
      </div>
      <div class="loot-stat-line">
        <span>Portée : <strong>${s.range}</strong></span>
        ${renderDelta(s.range - eq.range)}
      </div>
    `;
  }
  if (item.slot === 'collar' && item.collarStats && equipped.collarStats) {
    const c = item.collarStats;
    const eq = equipped.collarStats;
    return `
      <div class="loot-stat-line">
        <span>PV Max : <strong>+${c.maxHp}</strong></span>
        ${renderDelta(c.maxHp - eq.maxHp)}
      </div>
      <div class="loot-stat-line">
        <span>Vitesse : <strong>+${c.moveSpeed}</strong></span>
        ${renderDelta(c.moveSpeed - eq.moveSpeed)}
      </div>
      <div class="loot-stat-line">
        <span>Critique : <strong>+${Math.round(c.critChance * 100)}%</strong></span>
        ${renderDelta(c.critChance - eq.critChance, '%', true)}
      </div>
      <div class="loot-stat-line">
        <span>Réduc. CD : <strong>+${Math.round(c.cooldownReduction * 100)}%</strong></span>
        ${renderDelta(c.cooldownReduction - eq.cooldownReduction, '%', true)}
      </div>
    `;
  }
  return '';
}

export class HUD {
  private root: HTMLElement;
  private actions: HUDActions;
  private lastModalKey = '';

  // Persistent live HUD containers for flicker-free 60fps updates
  private liveLayer: HTMLDivElement;
  private modalLayer: HTMLDivElement;

  constructor(root: HTMLElement, actions: HUDActions) {
    this.root = root;
    this.actions = actions;
    this.root.innerHTML = '';

    this.liveLayer = document.createElement('div');
    this.modalLayer = document.createElement('div');
    this.root.appendChild(this.liveLayer);
    this.root.appendChild(this.modalLayer);

    this.bindDelegatedClicks();
  }

  private bindDelegatedClicks(): void {
    this.root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const btn = target.closest('[data-action]') as HTMLElement | null;
      if (!btn) return;

      const act = btn.dataset.action;
      if (act === 'start') this.actions.onStartGame();
      else if (act === 'restart') this.actions.onRestart();
      else if (act === 'endless') this.actions.onContinueEndless();
      else if (act === 'resume') this.actions.onResume();
      else if (act === 'inventory') this.actions.onOpenInventory();
      else if (act === 'mute') this.actions.onToggleMute();
      else if (act === 'menu') this.actions.onReturnMenu();
      else if (act === 'passive' && btn.dataset.id) {
        this.actions.onSelectPassive(btn.dataset.id);
      } else if (act === 'equip-bag' && btn.dataset.id) {
        this.actions.onEquipFromBag(btn.dataset.id);
      } else if (act === 'equip-ground' && btn.dataset.id) {
        this.actions.onEquipGroundLoot(btn.dataset.id);
      }
    });

    this.root.addEventListener('change', (e) => {
      const target = e.target as HTMLInputElement | null;
      if (target && target.dataset.action === 'toggle-autoloot') {
        this.actions.onToggleAutoLoot(target.checked);
      }
    });
  }

  public render(ctx: HUDRenderContext): void {
    if (ctx.state === 'menu') {
      this.liveLayer.innerHTML = '';
    } else {
      this.renderLiveHud(ctx);
    }

    const modalKey = this.computeModalKey(ctx);
    if (modalKey !== this.lastModalKey) {
      this.lastModalKey = modalKey;
      this.renderModal(ctx);
    }
  }

  public forceRefreshModal(): void {
    this.lastModalKey = '';
  }

  private computeModalKey(ctx: HUDRenderContext): string {
    if (ctx.state === 'playing') return 'none';
    if (ctx.state === 'inventory') {
      return `inv:${ctx.player.equippedSword.id}:${ctx.player.equippedCollar.id}:${ctx.player.inventory.length}:${ctx.autoLoot}`;
    }
    if (ctx.state === 'levelup') {
      return `lvl:${ctx.player.level}:${ctx.levelUpChoices.map((c) => c.id).join(',')}`;
    }
    return `${ctx.state}:${ctx.runStats.enemiesKilled}:${ctx.runStats.waveReached}`;
  }

  private renderLiveHud(ctx: HUDRenderContext): void {
    const p = ctx.player;
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    const xpPct = Math.max(0, Math.min(100, (p.xp / Math.max(1, p.xpToNext)) * 100));

    const attackInterval = p.getAttackInterval();
    const zoomiesMax = p.getEffectiveZoomiesCd();
    const barkMax = p.getEffectiveBarkCd();
    const boneMax = p.getEffectiveBoneCd();

    const waveLabel = ctx.endlessMode ? `Infini — Vague ${ctx.wave}` : `Vague ${ctx.wave} / 5`;

    const bossHtml =
      ctx.boss && ctx.boss.hp > 0
        ? `
        <div class="hud-boss-wrap">
          <div class="hud-boss-header">
            <span class="hud-boss-name">👑 ${ctx.boss.name}</span>
            <span class="hud-boss-hp-text">${Math.ceil(ctx.boss.hp)} / ${ctx.boss.maxHp} PV</span>
          </div>
          <div class="hud-boss-track">
            <div class="hud-boss-fill" style="width:${Math.max(0, (ctx.boss.hp / ctx.boss.maxHp) * 100)}%"></div>
          </div>
        </div>
      `
        : '';

    const bannerHtml =
      ctx.waveBannerTimer > 0
        ? `<div class="hud-wave-banner" style="opacity:${Math.min(1, ctx.waveBannerTimer * 1.4)}">${ctx.waveBannerText}</div>`
        : '';

    let lootCardHtml = '';
    if (ctx.nearestLoot && ctx.state === 'playing') {
      const item = ctx.nearestLoot.item;
      const meta = RARITY_META[item.rarity];
      const equipped = item.slot === 'sword' ? p.equippedSword : p.equippedCollar;
      lootCardHtml = `
        <div class="loot-compare-card" style="border-color:${meta.color}">
          <div class="loot-header">
            <span class="loot-title" style="color:${meta.color}">${item.name}</span>
            <span class="loot-slot-tag">${item.slot === 'sword' ? 'Épée' : 'Collier'}</span>
          </div>
          <div style="font-size:11px;color:${meta.color};opacity:0.85">${meta.label} · Niv. ${item.level}</div>
          <div class="loot-stats-list">
            ${renderItemComparisonRows(item, equipped)}
          </div>
          ${item.legendaryEffect ? `<div class="loot-legendary-note">★ ${item.legendaryEffect}</div>` : ''}
          <div class="loot-prompt">
            <span><span class="key-chip">F</span> Équiper</span>
            <button class="hud-icon-btn" data-action="equip-ground" data-id="${ctx.nearestLoot.id}" style="padding:4px 9px;font-size:11px">Ramasser</button>
          </div>
        </div>
      `;
    }

    this.liveLayer.innerHTML = `
      ${bossHtml}
      ${bannerHtml}

      <div class="hud-top-right">
        <div class="hud-wave-card">
          <div class="hud-wave-title">${waveLabel}</div>
          <div class="hud-wave-sub">
            <span>Ennemis : <strong>${ctx.enemiesRemaining}</strong></span>
            <span>Tués : <strong>${ctx.runStats.enemiesKilled}</strong></span>
          </div>
        </div>
        <div class="hud-actions-row">
          <button id="btn-mute" class="hud-icon-btn" data-action="mute" title="Activer / couper le son">
            ${ctx.muted ? '🔇 Muet' : '🔊 Audio'}
          </button>
          <button id="btn-inventory" class="hud-icon-btn" data-action="inventory" title="Ouvrir l'inventaire (I ou Tab)">
            🎒 Sac <span class="key-chip">I</span>
            ${p.inventory.length > 0 ? `<span class="hud-badge">${p.inventory.length}</span>` : ''}
          </button>
        </div>
      </div>

      <div class="hud-bottom-dock">
        <div class="life-orb-shell" aria-label="Points de vie">
          <div class="life-orb-liquid" style="height:${hpPct}%"></div>
          <div class="life-orb-gloss"></div>
          <div class="life-orb-text">
            <span>${Math.ceil(p.hp)}/${p.maxHp}</span>
            <span class="life-orb-label">PV</span>
          </div>
        </div>

        <div class="skill-dock-panel">
          <div class="skills-row">
            ${this.renderSkillSlot('LMB', 'Épée', p.attackCooldown, attackInterval, this.svgSword())}
            ${this.renderSkillSlot('Espace', 'Zoomies', p.zoomiesCooldown, zoomiesMax, this.svgZoomies())}
            ${this.renderSkillSlot('RMB', 'Aboiement', p.barkCooldown, barkMax, this.svgBark())}
            ${this.renderSkillSlot('E / A', 'Os', p.boneCooldown, boneMax, this.svgBone())}
          </div>
          <div class="xp-bar-row">
            <span class="xp-level-pill">Niv. ${p.level}</span>
            <div class="xp-track">
              <div class="xp-fill" style="width:${xpPct}%"></div>
            </div>
          </div>
        </div>
      </div>

      ${lootCardHtml}
    `;
  }

  private renderSkillSlot(
    keyLabel: string,
    name: string,
    cdLeft: number,
    cdMax: number,
    svg: string
  ): string {
    const ready = cdLeft <= 0.02;
    const pct = ready ? 0 : Math.min(100, (cdLeft / Math.max(0.05, cdMax)) * 100);
    return `
      <div class="skill-slot ${ready ? 'is-ready' : ''}">
        ${svg}
        ${!ready ? `<div class="skill-cd-mask" style="height:${pct}%"></div>` : ''}
        ${!ready && cdLeft > 0.15 ? `<div class="skill-cd-num">${cdLeft.toFixed(1)}</div>` : ''}
        <span class="skill-keycap">${keyLabel}</span>
        <span class="skill-name-mini">${name}</span>
      </div>
    `;
  }

  private renderModal(ctx: HUDRenderContext): void {
    if (ctx.state === 'playing') {
      this.modalLayer.innerHTML = '';
      return;
    }

    if (ctx.state === 'menu') {
      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel menu-panel">
            <h1 class="game-title">PATH OF CORGI</h1>
            <p class="game-subtitle">
              Armez vos crocs d'une épée bien trop grande pour vos pattes.<br/>
              Purgez les 5 vagues du donjon et terrassez <strong>L'Archi-Chat Nécromancien</strong> !
            </p>
            <div class="controls-grid">
              <div class="control-row"><span>Déplacement</span><span class="key-chip">ZQSD / WASD</span></div>
              <div class="control-row"><span>Coup d'Épée</span><span class="key-chip">Clic Gauche</span></div>
              <div class="control-row"><span>Zoomies (Dash)</span><span class="key-chip">Espace</span></div>
              <div class="control-row"><span>Aboiement Arcanique</span><span class="key-chip">Clic Droit</span></div>
              <div class="control-row"><span>Os Spectral</span><span class="key-chip">E ou A</span></div>
              <div class="control-row"><span>Loot / Inventaire</span><span class="key-chip">F / I (Tab)</span></div>
            </div>
            <div class="btn-row">
              <button id="btn-play" class="btn-primary" data-action="start">⚔️ JOUER</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'levelup') {
      const cardsHtml = ctx.levelUpChoices
        .map((choice, idx) => {
          const currentRank = ctx.player.getPassiveStacks(choice.id);
          return `
            <button class="passive-card" data-action="passive" data-id="${choice.id}">
              <span class="key-chip">${idx + 1}</span>
              <div class="passive-icon">${choice.icon}</div>
              <div class="passive-name">${choice.name}</div>
              <div class="passive-desc">${choice.description}</div>
              <div class="passive-rank">Rang ${currentRank} → ${currentRank + 1} / ${choice.maxStacks}</div>
            </button>
          `;
        })
        .join('');

      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel">
            <h2 class="modal-heading">NIVEAU ${ctx.player.level} ATTEINT !</h2>
            <p class="modal-sub">Choisissez une amélioration passive (cliquez ou appuyez sur 1, 2, 3)</p>
            <div class="passive-cards-grid">${cardsHtml}</div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'inventory') {
      const p = ctx.player;
      const stats = p.getStats();
      const swMeta = RARITY_META[p.equippedSword.rarity];
      const colMeta = RARITY_META[p.equippedCollar.rarity];

      const bagHtml =
        p.inventory.length === 0
          ? `<p style="color:var(--text-muted);font-size:13px">Votre sac est vide. Ramassez des objets au sol avec <strong>F</strong>.</p>`
          : p.inventory
              .map((item) => {
                const meta = RARITY_META[item.rarity];
                const eq = item.slot === 'sword' ? p.equippedSword : p.equippedCollar;
                return `
                  <div class="bag-item" data-action="equip-bag" data-id="${item.id}" style="border-color:${meta.color}66">
                    <div class="loot-header">
                      <strong style="color:${meta.color};font-size:13px">${item.name}</strong>
                      <span class="loot-slot-tag">${item.slot === 'sword' ? 'Épée' : 'Collier'} · Cliquer pour équiper</span>
                    </div>
                    <div class="loot-stats-list" style="margin:6px 0 0">
                      ${renderItemComparisonRows(item, eq)}
                    </div>
                    ${item.legendaryEffect ? `<div class="loot-legendary-note">★ ${item.legendaryEffect}</div>` : ''}
                  </div>
                `;
              })
              .join('');

      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel">
            <h2 class="modal-heading">ÉQUIPEMENT DU CORGI</h2>
            <p class="modal-sub">Appuyez sur <strong>I</strong>, <strong>Tab</strong> ou <strong>Échap</strong> pour reprendre le combat</p>

            <div class="inventory-grid">
              <div>
                <h3 class="inv-section-title">Équipé</h3>
                <div class="equipped-box" style="border-color:${swMeta.color}">
                  <div class="loot-header">
                    <strong style="color:${swMeta.color}">${p.equippedSword.name}</strong>
                    <span class="loot-slot-tag">Épée</span>
                  </div>
                  <div style="font-size:12px;color:#d6ccbc;margin-top:4px">
                    Dégâts ${p.equippedSword.swordStats!.damage} · Vitesse ${p.equippedSword.swordStats!.attackSpeed.toFixed(2)}x · Portée ${p.equippedSword.swordStats!.range}
                  </div>
                  ${p.equippedSword.legendaryEffect ? `<div class="loot-legendary-note">★ ${p.equippedSword.legendaryEffect}</div>` : ''}
                </div>

                <div class="equipped-box" style="border-color:${colMeta.color}">
                  <div class="loot-header">
                    <strong style="color:${colMeta.color}">${p.equippedCollar.name}</strong>
                    <span class="loot-slot-tag">Collier Runique</span>
                  </div>
                  <div style="font-size:12px;color:#d6ccbc;margin-top:4px">
                    +${p.equippedCollar.collarStats!.maxHp} PV · +${p.equippedCollar.collarStats!.moveSpeed} Vit. · +${Math.round(p.equippedCollar.collarStats!.critChance * 100)}% Crit · +${Math.round(p.equippedCollar.collarStats!.cooldownReduction * 100)}% CDR
                  </div>
                  ${p.equippedCollar.legendaryEffect ? `<div class="loot-legendary-note">★ ${p.equippedCollar.legendaryEffect}</div>` : ''}
                </div>

                <h3 class="inv-section-title" style="margin-top:14px">Statistiques Totales</h3>
                <div class="stats-summary-grid">
                  <div class="stat-pair"><span>Dégâts</span><strong>${stats.damage}</strong></div>
                  <div class="stat-pair"><span>Vit. Attaque</span><strong>${stats.attackSpeed.toFixed(2)}x</strong></div>
                  <div class="stat-pair"><span>Critique</span><strong>${Math.round(stats.critChance * 100)}%</strong></div>
                  <div class="stat-pair"><span>Réduc. CD</span><strong>${Math.round(stats.cooldownReduction * 100)}%</strong></div>
                  <div class="stat-pair"><span>Vol de vie</span><strong>${Math.round(stats.lifesteal * 100)}%</strong></div>
                  <div class="stat-pair"><span>Vitesse</span><strong>${Math.round(stats.moveSpeed)}</strong></div>
                </div>
              </div>

              <div>
                <h3 class="inv-section-title">Sac à dos (${p.inventory.length})</h3>
                <div class="bag-list">${bagHtml}</div>
              </div>
            </div>

            <div class="inv-footer">
              <label class="toggle-label">
                <input type="checkbox" data-action="toggle-autoloot" ${ctx.autoLoot ? 'checked' : ''} />
                Ramassage automatique dans le sac en marchant dessus
              </label>
              <button class="btn-primary" data-action="resume" style="padding:9px 20px;font-size:13px">Reprendre</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'paused') {
      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel menu-panel">
            <h2 class="modal-heading">PAUSE</h2>
            <p class="modal-sub">Le Corgi reprend son souffle...</p>
            <div class="btn-row">
              <button class="btn-primary" data-action="resume">Reprendre</button>
              <button class="btn-secondary" data-action="restart">Recommencer</button>
              <button class="btn-secondary" data-action="menu">Menu</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    if (ctx.state === 'gameover' || ctx.state === 'victory') {
      const isVictory = ctx.state === 'victory';
      const s = ctx.runStats;
      this.modalLayer.innerHTML = `
        <div class="overlay-backdrop">
          <div class="modal-panel menu-panel" style="max-width:620px;border-color:${isVictory ? '#f59e0b' : '#dc2626'}">
            <h2 class="modal-heading" style="font-size:30px;color:${isVictory ? '#fde047' : '#f87171'}">
              ${isVictory ? 'VICTOIRE DU BON TOUTOU !' : 'VOUS AVEZ SUCCOMBÉ'}
            </h2>
            <p class="modal-sub">
              ${
                isVictory
                  ? "L'Archi-Chat Nécromancien est vaincu ! Le mode Infini est désormais débloqué."
                  : 'Les ténèbres ont eu raison de vos petites pattes... mais les croquettes vous rappellent au combat.'
              }
            </p>
            <div class="run-stats-grid">
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.waveReached}${s.endlessMode ? ' ∞' : ' / 5'}</div>
                <div class="run-stat-lbl">Vague atteinte</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.damageDealt.toLocaleString('fr-FR')}</div>
                <div class="run-stat-lbl">Dégâts infligés</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.enemiesKilled}</div>
                <div class="run-stat-lbl">Ennemis tués</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${s.lootFound}</div>
                <div class="run-stat-lbl">Loots trouvés (${s.legendariesFound} ★)</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">Niv. ${s.levelReached}</div>
                <div class="run-stat-lbl">Niveau atteint</div>
              </div>
              <div class="run-stat-tile">
                <div class="run-stat-val">${formatTime(s.timeSurvived)}</div>
                <div class="run-stat-lbl">Temps survécu</div>
              </div>
            </div>
            <div class="btn-row">
              ${
                isVictory
                  ? `<button id="btn-endless" class="btn-primary" data-action="endless">♾️ Mode Infini</button>`
                  : ''
              }
              <button id="btn-retry" class="${isVictory ? 'btn-secondary' : 'btn-primary'}" data-action="restart">
                🔄 ${isVictory ? 'Nouvelle Run' : 'Réessayer'}
              </button>
              <button class="btn-secondary" data-action="menu">Menu</button>
            </div>
          </div>
        </div>
      `;
    }
  }

  private svgSword(): string {
    return `<svg viewBox="0 0 32 32" fill="none"><path d="M24 5L11 18M24 5L27 5L27 8L14 21M11 18L7 14M14 21L18 25M11 18L14 21M9 20L5 24L8 27L12 23" stroke="#f3eadb" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  private svgZoomies(): string {
    return `<svg viewBox="0 0 32 32" fill="none"><path d="M5 12H15M3 17H13M6 22H14" stroke="#facc15" stroke-width="2.2" stroke-linecap="round"/><path d="M18 10L26 16L18 22" stroke="#fef08a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  private svgBark(): string {
    return `<svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="4" fill="#60a5fa"/><circle cx="16" cy="16" r="8.5" stroke="#93c5fd" stroke-width="2" stroke-dasharray="4 3"/><circle cx="16" cy="16" r="12.5" stroke="#60a5fa" stroke-width="1.6" opacity="0.75"/></svg>`;
  }

  private svgBone(): string {
    return `<svg viewBox="0 0 32 32" fill="none"><path d="M10 22L22 10" stroke="#fffbeb" stroke-width="5" stroke-linecap="round"/><circle cx="9" cy="20" r="2.6" fill="#fed7aa"/><circle cx="12" cy="23" r="2.6" fill="#fed7aa"/><circle cx="20" cy="9" r="2.6" fill="#fed7aa"/><circle cx="23" cy="12" r="2.6" fill="#fed7aa"/><path d="M16 11L24 6L21 15" stroke="#fb923c" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  }
}
