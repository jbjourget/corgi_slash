import {
  RARITY_META,
  type CollarStats,
  type EquipSlot,
  type EquipmentItem,
  type GroundLoot,
  type PassiveDef,
  type Rarity,
  type SwordStats,
} from '../types';

let itemSeq = 1;

const SWORD_PREFIXES: Record<Rarity, string[]> = {
  common: ['Épée Rouillée', 'Lame Ébréchée', 'Bâton Taillé', 'Glaive de Niche'],
  magic: ['Lame Runique', 'Espadon d\'Argent', 'Sabre des Croquettes', 'Tranche-Chat'],
  rare: ['Fendoir d\'Os Maudit', 'Claymore du Molosse', 'Lame de Sang Royal', 'Faucheuse du Chenil'],
  legendary: ['Excalicorgi', 'Croc-du-Néant', 'Brise-Litière Éternel', 'Épée du Très Bon Toutou'],
};

const COLLAR_PREFIXES: Record<Rarity, string[]> = {
  common: ['Collier en Cuir Usé', 'Laisse Effilochée', 'Médaille Ternie'],
  magic: ['Collier d\'Argent', 'Grelot Arcanique', 'Harnais Runique'],
  rare: ['Collier d\'Obsidienne', 'Chapelet des Âmes', 'Laisse du Seigneur Noir'],
  legendary: ['Collier de l\'Archi-Corgi', 'Cœur de Cerbère', 'Médaillon du Bon Garçon'],
};

const LEGENDARY_SWORD_EFFECTS: Array<{
  id: NonNullable<EquipmentItem['legendaryId']>;
  text: string;
}> = [
  { id: 'bleed', text: 'Fureur Sanguine : +30% dégâts sur les ennemis blessés' },
  { id: 'triple_bone', text: 'Os Spectral tire +2 os supplémentaires en éventail' },
];

const LEGENDARY_COLLAR_EFFECTS: Array<{
  id: NonNullable<EquipmentItem['legendaryId']>;
  text: string;
}> = [
  { id: 'echo_bark', text: 'Aboiement Arcanique déclenche un second écho explosif' },
  { id: 'aegis_zoomies', text: 'Zoomies restaure 10 PV et repousse les ennemis proches' },
];

export const PASSIVE_POOL: PassiveDef[] = [
  {
    id: 'vampiric_fangs',
    name: 'Crocs Vampiriques',
    description: '+5% de vol de vie sur toutes les attaques',
    icon: '🩸',
    maxStacks: 4,
    accent: '#ef4444',
  },
  {
    id: 'colossal_sword',
    name: 'Épée Colossale',
    description: '+25% de portée et taille du Coup d\'Épée',
    icon: '⚔️',
    maxStacks: 4,
    accent: '#e2e8f0',
  },
  {
    id: 'corgi_fury',
    name: 'Fureur du Corgi',
    description: '+15% chances de critique et +25% dégâts critiques',
    icon: '💥',
    maxStacks: 4,
    accent: '#facc15',
  },
  {
    id: 'crit_lightning',
    name: 'Éclairs sur Critique',
    description: 'Chaque coup critique libère un éclair en chaîne sur les ennemis proches',
    icon: '⚡',
    maxStacks: 4,
    accent: '#38bdf8',
  },
  {
    id: 'canine_frenzy',
    name: 'Frénésie Canine',
    description: '+22% de vitesse d\'attaque',
    icon: '🌪️',
    maxStacks: 4,
    accent: '#fb923c',
  },
  {
    id: 'wind_paws',
    name: 'Pattes de Vent',
    description: '+14% vitesse de déplacement et -15% cooldown de Zoomies',
    icon: '🐾',
    maxStacks: 4,
    accent: '#fde047',
  },
  {
    id: 'cerberus_heart',
    name: 'Cœur de Cerbère',
    description: '+35 PV max et soigne immédiatement 40 PV',
    icon: '❤️',
    maxStacks: 5,
    accent: '#f43f5e',
  },
  {
    id: 'seismic_bark',
    name: 'Aboiement Sismique',
    description: '+35% dégâts et portée de l\'Aboiement Arcanique',
    icon: '🔊',
    maxStacks: 4,
    accent: '#60a5fa',
  },
  {
    id: 'blazing_bone',
    name: 'Os Incandescent',
    description: '+35% dégâts d\'Os Spectral et +1 projectile en éventail',
    icon: '🦴',
    maxStacks: 3,
    accent: '#fb923c',
  },
  {
    id: 'runic_fur',
    name: 'Fourrure Runique',
    description: '-12% dégâts reçus et +10% réduction de cooldown',
    icon: '🛡️',
    maxStacks: 3,
    accent: '#a3e635',
  },
];

export function createStarterSword(): EquipmentItem {
  return {
    id: 'starter-sword',
    name: 'Épée du Jeune Corgi',
    slot: 'sword',
    rarity: 'common',
    level: 1,
    swordStats: {
      damage: 24,
      attackSpeed: 1.0,
      range: 96,
    },
  };
}

export function createStarterCollar(): EquipmentItem {
  return {
    id: 'starter-collar',
    name: 'Collier de Cuir Simple',
    slot: 'collar',
    rarity: 'common',
    level: 1,
    collarStats: {
      maxHp: 20,
      moveSpeed: 0,
      critChance: 0.05,
      cooldownReduction: 0,
    },
  };
}

export class LootSystem {
  public groundItems: GroundLoot[] = [];

  public clear(): void {
    this.groundItems = [];
  }

  public rollRarity(wave: number, forceMinRarity?: Rarity): Rarity {
    const order: Rarity[] = ['common', 'magic', 'rare', 'legendary'];
    const r = Math.random();
    const legChance = Math.min(0.24, 0.04 + wave * 0.025);
    const rareChance = Math.min(0.42, 0.16 + wave * 0.04);
    const magicChance = 0.4;

    let rolled: Rarity = 'common';
    if (r < legChance) rolled = 'legendary';
    else if (r < legChance + rareChance) rolled = 'rare';
    else if (r < legChance + rareChance + magicChance) rolled = 'magic';

    if (forceMinRarity && order.indexOf(rolled) < order.indexOf(forceMinRarity)) {
      rolled = forceMinRarity;
    }
    return rolled;
  }

  public generateItem(wave: number, forceMinRarity?: Rarity, forceSlot?: EquipSlot): EquipmentItem {
    const rarity = this.rollRarity(wave, forceMinRarity);
    const slot: EquipSlot = forceSlot ?? (Math.random() < 0.52 ? 'sword' : 'collar');

    const rarityMult: Record<Rarity, number> = {
      common: 1.0,
      magic: 1.24,
      rare: 1.54,
      legendary: 1.92,
    };
    const mult = rarityMult[rarity] * (1 + (wave - 1) * 0.16);
    const randRange = (min: number, max: number) => min + Math.random() * (max - min);

    if (slot === 'sword') {
      const names = SWORD_PREFIXES[rarity];
      const name = names[Math.floor(Math.random() * names.length)];
      const swordStats: SwordStats = {
        damage: Math.round(randRange(22, 30) * mult),
        attackSpeed: Number((0.92 + randRange(0, 0.18) * rarityMult[rarity]).toFixed(2)),
        range: Math.round(92 + randRange(4, 18) * rarityMult[rarity]),
      };
      const item: EquipmentItem = {
        id: `item-${itemSeq++}`,
        name,
        slot,
        rarity,
        level: wave,
        swordStats,
      };
      if (rarity === 'legendary') {
        const eff = LEGENDARY_SWORD_EFFECTS[Math.floor(Math.random() * LEGENDARY_SWORD_EFFECTS.length)];
        item.legendaryId = eff.id;
        item.legendaryEffect = eff.text;
      }
      return item;
    } else {
      const names = COLLAR_PREFIXES[rarity];
      const name = names[Math.floor(Math.random() * names.length)];
      const collarStats: CollarStats = {
        maxHp: Math.round(randRange(18, 32) * mult),
        moveSpeed: Math.round(randRange(6, 22) * rarityMult[rarity]),
        critChance: Number(Math.min(0.45, randRange(0.03, 0.09) * rarityMult[rarity]).toFixed(2)),
        cooldownReduction: Number(Math.min(0.32, randRange(0.02, 0.08) * rarityMult[rarity]).toFixed(2)),
      };
      const item: EquipmentItem = {
        id: `item-${itemSeq++}`,
        name,
        slot,
        rarity,
        level: wave,
        collarStats,
      };
      if (rarity === 'legendary') {
        const eff = LEGENDARY_COLLAR_EFFECTS[Math.floor(Math.random() * LEGENDARY_COLLAR_EFFECTS.length)];
        item.legendaryId = eff.id;
        item.legendaryEffect = eff.text;
      }
      return item;
    }
  }

  public spawnDrop(
    x: number,
    y: number,
    wave: number,
    forceMinRarity?: Rarity,
    forceSlot?: EquipSlot
  ): GroundLoot {
    const item = this.generateItem(wave, forceMinRarity, forceSlot);
    const angle = Math.random() * Math.PI * 2;
    const offset = 16 + Math.random() * 20;
    const loot: GroundLoot = {
      id: item.id,
      item,
      x: x + Math.cos(angle) * offset,
      y: y + Math.sin(angle) * offset,
      spawnTime: performance.now(),
      bobPhase: Math.random() * Math.PI * 2,
      beamAlpha: 0,
    };
    this.groundItems.push(loot);
    return loot;
  }

  public update(dt: number): void {
    for (const loot of this.groundItems) {
      loot.bobPhase += dt * 3.2;
      loot.beamAlpha = Math.min(1, loot.beamAlpha + dt * 3.5);
    }
  }

  public getNearestLoot(x: number, y: number, maxDist = 115): GroundLoot | null {
    let best: GroundLoot | null = null;
    let bestDist = maxDist;
    for (const loot of this.groundItems) {
      const d = Math.hypot(loot.x - x, loot.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = loot;
      }
    }
    return best;
  }

  public removeLoot(id: string): GroundLoot | null {
    const idx = this.groundItems.findIndex((l) => l.id === id);
    if (idx === -1) return null;
    const [removed] = this.groundItems.splice(idx, 1);
    return removed;
  }

  public draw(ctx: CanvasRenderingContext2D, time: number, nearestId: string | null): void {
    for (const loot of this.groundItems) {
      const meta = RARITY_META[loot.item.rarity];
      const bob = Math.sin(loot.bobPhase) * 4;
      const isHighlighted = loot.id === nearestId;
      const isLegendary = loot.item.rarity === 'legendary';

      ctx.save();
      ctx.globalAlpha = loot.beamAlpha;

      // Ground halo ring
      const pulse = 1 + 0.14 * Math.sin(time * 5 + loot.bobPhase);
      const ringRadius = (isLegendary ? 28 : 19) * pulse;
      const groundGlow = ctx.createRadialGradient(loot.x, loot.y, 2, loot.x, loot.y, ringRadius);
      groundGlow.addColorStop(0, meta.glow);
      groundGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = groundGlow;
      ctx.beginPath();
      ctx.arc(loot.x, loot.y, ringRadius, 0, Math.PI * 2);
      ctx.fill();

      // Vertical Beam of Light!
      const beamHeight = isLegendary ? 260 : loot.item.rarity === 'rare' ? 185 : loot.item.rarity === 'magic' ? 135 : 92;
      const bw = meta.beamWidth * (isHighlighted ? 1.25 : 1);
      const beamGrad = ctx.createLinearGradient(loot.x, loot.y, loot.x, loot.y - beamHeight);
      beamGrad.addColorStop(0, meta.glow);
      beamGrad.addColorStop(0.55, meta.color + '44');
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');

      ctx.fillStyle = beamGrad;
      ctx.fillRect(loot.x - bw / 2, loot.y - beamHeight, bw, beamHeight);

      // Bright central core line
      const coreGrad = ctx.createLinearGradient(loot.x, loot.y, loot.x, loot.y - beamHeight * 0.85);
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(0.4, meta.color);
      coreGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = coreGrad;
      ctx.fillRect(loot.x - 1.5, loot.y - beamHeight * 0.85, 3, beamHeight * 0.85);

      // Procedural item icon hovering above ground
      ctx.save();
      ctx.translate(loot.x, loot.y - 8 + bob);
      if (loot.item.slot === 'sword') {
        ctx.rotate(-Math.PI / 4);
        ctx.fillStyle = meta.color;
        ctx.fillRect(-2, -13, 4, 18);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-6, 3, 12, 3);
        ctx.fillStyle = '#78350f';
        ctx.fillRect(-1.5, 6, 3, 6);
      } else {
        // Runic collar ring
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(0, 8, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Label pill above item
      const label = loot.item.name;
      ctx.font = '600 12px Inter, sans-serif';
      const textW = ctx.measureText(label).width;
      const padX = 8;
      const boxW = textW + padX * 2;
      const boxH = 22;
      const bx = loot.x - boxW / 2;
      const by = loot.y - 42 + bob * 0.4;

      ctx.fillStyle = isHighlighted ? 'rgba(18, 14, 20, 0.94)' : 'rgba(12, 10, 15, 0.78)';
      ctx.strokeStyle = isHighlighted ? meta.color : meta.color + '88';
      ctx.lineWidth = isHighlighted ? 1.8 : 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = meta.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, loot.x, by + boxH / 2 + 0.5);

      ctx.restore();
    }
  }
}
