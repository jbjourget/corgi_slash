import {
  PASSIVE_EDGES,
  PASSIVE_NODES,
  PASSIVE_NODE_MAP,
  canAllocateNode,
} from '../data/PassiveTree';
import type { PassiveNodeDef } from '../types';
import type { Player } from '../entities/Player';

export class PassiveTreeUI {
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private tooltipEl: HTMLDivElement | null = null;
  private pointsEl: HTMLElement | null = null;

  private panX = 0;
  private panY = 0;
  private zoom = 0.76;
  private dragging = false;
  private dragMoved = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private hoveredNode: PassiveNodeDef | null = null;

  private player: Player | null = null;
  private onAllocate: (nodeId: string) => void;
  private onClose: () => void;

  constructor(onAllocate: (nodeId: string) => void, onClose: () => void) {
    this.onAllocate = onAllocate;
    this.onClose = onClose;
  }

  public mount(parent: HTMLElement, player: Player): void {
    this.player = player;
    const startNode = PASSIVE_NODE_MAP.get(player.classDef.startNodeId);
    if (startNode) {
      this.panX = -startNode.x * 0.45;
      this.panY = -startNode.y * 0.45;
    } else {
      this.panX = 0;
      this.panY = 0;
    }
    this.zoom = 0.76;

    const wrap = document.createElement('div');
    wrap.className = 'tree-overlay';
    wrap.innerHTML = `
      <div class="tree-topbar">
        <div>
          <h2 class="tree-title">ARBRE DE COMPÉTENCES PASSIVES</h2>
          <div class="tree-sub">Glisser pour naviguer · Molette pour zoomer · Cliquez un nœud connecté pour l'allouer</div>
        </div>
        <div class="tree-top-actions">
          <div class="tree-points-pill">Points disponibles : <strong id="tree-points-val">${player.passivePoints}</strong></div>
          <button class="hud-icon-btn" id="tree-zoom-out" title="Dézoomer">➖</button>
          <button class="hud-icon-btn" id="tree-zoom-in" title="Zoomer">➕</button>
          <button class="hud-icon-btn" id="tree-center-btn">🎯 Centrer</button>
          <button class="btn-primary" id="tree-close-btn" style="padding:8px 18px;font-size:13px">Fermer (P)</button>
        </div>
      </div>
      <div class="tree-canvas-wrap">
        <canvas id="passive-tree-canvas"></canvas>
        <div id="tree-tooltip" class="tree-tooltip" style="display:none"></div>
      </div>
    `;
    parent.appendChild(wrap);

    this.container = wrap;
    this.canvas = wrap.querySelector('#passive-tree-canvas');
    this.tooltipEl = wrap.querySelector('#tree-tooltip');
    this.pointsEl = wrap.querySelector('#tree-points-val');

    wrap.querySelector('#tree-close-btn')?.addEventListener('click', () => this.onClose());
    wrap.querySelector('#tree-zoom-in')?.addEventListener('click', () => {
      this.zoom = Math.min(1.5, this.zoom * 1.18);
      this.draw();
    });
    wrap.querySelector('#tree-zoom-out')?.addEventListener('click', () => {
      this.zoom = Math.max(0.42, this.zoom * 0.84);
      this.draw();
    });
    wrap.querySelector('#tree-center-btn')?.addEventListener('click', () => {
      this.panX = 0;
      this.panY = 0;
      this.zoom = 0.72;
      this.draw();
    });

    this.bindCanvasEvents();
    this.resizeCanvas();
    this.draw();
  }

  public unmount(): void {
    if (this.container) {
      this.container.remove();
      this.container = null;
      this.canvas = null;
      this.tooltipEl = null;
      this.pointsEl = null;
    }
  }

  public isOpen(): boolean {
    return this.container !== null;
  }

  private resizeCanvas(): void {
    if (!this.canvas) return;
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
  }

  private screenToTree(sx: number, sy: number): { x: number; y: number } {
    if (!this.canvas) return { x: 0, y: 0 };
    const rect = this.canvas.getBoundingClientRect();
    const cx = rect.width / 2 + this.panX;
    const cy = rect.height / 2 + this.panY;
    return {
      x: (sx - cx) / this.zoom,
      y: (sy - cy) / this.zoom,
    };
  }

  private nodeRadius(node: PassiveNodeDef): number {
    if (node.kind === 'keystone') return 30;
    if (node.kind === 'start') return 28;
    if (node.kind === 'notable') return 23;
    return 15;
  }

  private bindCanvasEvents(): void {
    if (!this.canvas) return;
    const canvas = this.canvas;

    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragMoved = false;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.canvas || !this.player) return;
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this.dragging) {
        const dx = e.clientX - this.lastMouseX;
        const dy = e.clientY - this.lastMouseY;
        if (Math.hypot(dx, dy) > 3) this.dragMoved = true;
        this.panX += dx;
        this.panY += dy;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.draw();
      }

      const pt = this.screenToTree(sx, sy);
      let found: PassiveNodeDef | null = null;
      for (const n of PASSIVE_NODES) {
        const r = this.nodeRadius(n) + 6;
        if (Math.hypot(pt.x - n.x, pt.y - n.y) <= r) {
          found = n;
          break;
        }
      }
      this.hoveredNode = found;
      this.updateTooltip(found, sx, sy);
      this.draw();
    });

    window.addEventListener('mouseup', () => {
      if (!this.dragging) return;
      const wasClick = !this.dragMoved;
      this.dragging = false;
      if (wasClick && this.hoveredNode && this.player) {
        if (this.player.passivePoints > 0 && canAllocateNode(this.hoveredNode.id, this.player.allocatedNodes)) {
          this.onAllocate(this.hoveredNode.id);
          if (this.pointsEl) {
            this.pointsEl.textContent = String(this.player.passivePoints);
          }
          this.draw();
        }
      }
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.9;
        this.zoom = Math.max(0.45, Math.min(1.5, this.zoom * factor));
        this.draw();
      },
      { passive: false }
    );

    // Touch pan, tap-to-allocate & 2-finger pinch zoom for Mobile!
    let pinchDist = 0;
    let touchMoved = false;
    let lastTouchX = 0;
    let lastTouchY = 0;

    canvas.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        if (e.touches.length === 1) {
          touchMoved = false;
          lastTouchX = e.touches[0].clientX;
          lastTouchY = e.touches[0].clientY;
        } else if (e.touches.length === 2) {
          touchMoved = true;
          pinchDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
        }
      },
      { passive: false }
    );

    canvas.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        if (e.touches.length === 1) {
          const dx = e.touches[0].clientX - lastTouchX;
          const dy = e.touches[0].clientY - lastTouchY;
          if (Math.hypot(dx, dy) > 4) touchMoved = true;
          this.panX += dx;
          this.panY += dy;
          lastTouchX = e.touches[0].clientX;
          lastTouchY = e.touches[0].clientY;
          this.draw();
        } else if (e.touches.length === 2) {
          const nextDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          if (pinchDist > 0) {
            this.zoom = Math.max(0.42, Math.min(1.5, this.zoom * (nextDist / pinchDist)));
            this.draw();
          }
          pinchDist = nextDist;
        }
      },
      { passive: false }
    );

    canvas.addEventListener('touchend', (e) => {
      if (e.touches.length === 0 && !touchMoved && this.canvas && this.player) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = lastTouchX - rect.left;
        const sy = lastTouchY - rect.top;
        const pt = this.screenToTree(sx, sy);
        let found: PassiveNodeDef | null = null;
        for (const n of PASSIVE_NODES) {
          if (Math.hypot(pt.x - n.x, pt.y - n.y) <= this.nodeRadius(n) + 12) {
            found = n;
            break;
          }
        }
        this.hoveredNode = found;
        this.updateTooltip(found, sx, sy);
        if (found && this.player.passivePoints > 0 && canAllocateNode(found.id, this.player.allocatedNodes)) {
          this.onAllocate(found.id);
          if (this.pointsEl) this.pointsEl.textContent = String(this.player.passivePoints);
        }
        this.draw();
      }
      if (e.touches.length < 2) pinchDist = 0;
    });
  }

  private updateTooltip(node: PassiveNodeDef | null, sx: number, sy: number): void {
    if (!this.tooltipEl || !this.player) return;
    if (!node) {
      this.tooltipEl.style.display = 'none';
      return;
    }

    const allocated = this.player.allocatedNodes.has(node.id);
    const available = this.player.passivePoints > 0 && canAllocateNode(node.id, this.player.allocatedNodes);
    const kindLabel =
      node.kind === 'keystone'
        ? 'KEYSTONE'
        : node.kind === 'notable'
          ? 'PASSIF NOTABLE'
          : node.kind === 'start'
            ? 'ORIGINE DE CLASSE'
            : 'PASSIF MINEUR';

    const statusHtml = allocated
      ? `<div class="tt-status tt-alloc">✓ Alloué</div>`
      : available
        ? `<div class="tt-status tt-avail">✦ Cliquer pour allouer (1 pt)</div>`
        : `<div class="tt-status tt-locked">Connectez un nœud adjacent</div>`;

    this.tooltipEl.innerHTML = `
      <div class="tt-kind" style="color:${node.accent}">${kindLabel}</div>
      <div class="tt-name">${node.icon} ${node.name}</div>
      <div class="tt-lines">${node.description.map((d) => `<div>${d}</div>`).join('')}</div>
      ${statusHtml}
    `;
    this.tooltipEl.style.display = 'block';
    this.tooltipEl.style.left = `${Math.min(window.innerWidth - 290, sx + 22)}px`;
    this.tooltipEl.style.top = `${Math.max(16, Math.min(window.innerHeight - 230, sy - 20))}px`;
  }

  public draw(): void {
    if (!this.canvas || !this.player) return;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;

    // Deep starry obsidian constellation backdrop
    const bg = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, Math.max(w, h) * 0.7);
    bg.addColorStop(0, '#17131e');
    bg.addColorStop(1, '#08070b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 + this.panX, h / 2 + this.panY);
    ctx.scale(this.zoom, this.zoom);

    // Subtle zodiacal rings behind the tree
    ctx.strokeStyle = 'rgba(188, 148, 92, 0.08)';
    ctx.lineWidth = 1.5;
    for (const r of [120, 240, 440, 620]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Quadrant Labels
    ctx.font = '700 18px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
    ctx.fillText('FORCE · MARAUDEUR', -450, -245);
    ctx.fillStyle = 'rgba(34, 197, 94, 0.32)';
    ctx.fillText('DEXTÉRITÉ · RÔDEUR', 450, -245);
    ctx.fillStyle = 'rgba(96, 165, 250, 0.32)';
    ctx.fillText('INTELLIGENCE · SORCIER', 0, -660);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.32)';
    ctx.fillText('HYBRIDE · TEMPLIER', 0, 565);

    const allocated = this.player.allocatedNodes;

    // Draw Edges
    for (const [idA, idB] of PASSIVE_EDGES) {
      const a = PASSIVE_NODE_MAP.get(idA);
      const b = PASSIVE_NODE_MAP.get(idB);
      if (!a || !b) continue;

      const bothAlloc = allocated.has(idA) && allocated.has(idB);
      const oneAlloc = allocated.has(idA) || allocated.has(idB);

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);

      if (bothAlloc) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 5;
      } else if (oneAlloc && this.player.passivePoints > 0) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.42)';
        ctx.lineWidth = 3;
      } else {
        ctx.strokeStyle = 'rgba(130, 120, 145, 0.24)';
        ctx.lineWidth = 2;
      }
      ctx.stroke();
    }

    // Draw Nodes
    for (const node of PASSIVE_NODES) {
      const r = this.nodeRadius(node);
      const isAlloc = allocated.has(node.id);
      const isAvail = !isAlloc && this.player.passivePoints > 0 && canAllocateNode(node.id, allocated);
      const isHover = this.hoveredNode?.id === node.id;

      ctx.save();
      ctx.translate(node.x, node.y);

      // Glow behind allocated or allocatable nodes
      if (isAlloc || isAvail || isHover) {
        const glowR = r * 1.65;
        const g = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, glowR);
        g.addColorStop(
          0,
          isAlloc ? 'rgba(245, 158, 11, 0.52)' : isAvail ? 'rgba(96, 165, 250, 0.45)' : 'rgba(255,255,255,0.25)'
        );
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, glowR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Node shape (Octagon for Keystones, Circle for others)
      ctx.beginPath();
      if (node.kind === 'keystone') {
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + Math.PI / 8;
          const px = Math.cos(ang) * r;
          const py = Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        ctx.arc(0, 0, r, 0, Math.PI * 2);
      }

      ctx.fillStyle = isAlloc
        ? '#2d1e0d'
        : isAvail
          ? '#1a2233'
          : '#121017';
      ctx.fill();

      ctx.lineWidth = isAlloc ? 3.5 : isHover ? 3 : node.kind === 'keystone' ? 2.8 : 2;
      ctx.strokeStyle = isAlloc
        ? '#fbbf24'
        : isAvail
          ? '#60a5fa'
          : node.kind === 'keystone'
            ? node.accent
            : 'rgba(160, 148, 130, 0.45)';
      ctx.stroke();

      // Icon inside node
      ctx.font = `${node.kind === 'small' ? 14 : 20}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = isAlloc || isAvail || isHover ? 1 : 0.6;
      ctx.fillText(node.icon, 0, 1);

      // Show short label under Notables, Keystones, and Starts
      if (node.kind !== 'small') {
        ctx.globalAlpha = isAlloc || isAvail || isHover ? 0.95 : 0.65;
        ctx.font = `700 ${node.kind === 'keystone' ? 12 : 10.5}px Cinzel, serif`;
        ctx.fillStyle = isAlloc ? '#fde68a' : node.kind === 'keystone' ? node.accent : '#d6ccbc';
        ctx.fillText(node.name, 0, r + 14);
      }

      ctx.restore();
    }

    ctx.restore();
  }
}
