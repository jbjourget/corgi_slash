export type GameState =
  | 'menu'
  | 'playing'
  | 'levelup'
  | 'inventory'
  | 'paused'
  | 'victory'
  | 'gameover';

export type Rarity = 'common' | 'magic' | 'rare' | 'legendary';

export type EquipSlot = 'sword' | 'collar';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Pillar {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number; // bounding circle approx for smooth collision if needed
}

export interface Torch {
  x: number;
  y: number;
  wall: 'top' | 'bottom' | 'left' | 'right';
  phase: number;
}

export interface SwordStats {
  damage: number;
  attackSpeed: number; // multiplier, e.g. 1.0 = base
  range: number; // cleave radius in px
}

export interface CollarStats {
  maxHp: number;
  moveSpeed: number; // bonus px/s
  critChance: number; // 0..1 bonus
  cooldownReduction: number; // 0..0.5 bonus
}

export interface EquipmentItem {
  id: string;
  name: string;
  slot: EquipSlot;
  rarity: Rarity;
  level: number;
  swordStats?: SwordStats;
  collarStats?: CollarStats;
  legendaryEffect?: string;
  legendaryId?: 'bleed' | 'echo_bark' | 'triple_bone' | 'aegis_zoomies';
}

export interface GroundLoot {
  id: string;
  item: EquipmentItem;
  x: number;
  y: number;
  spawnTime: number;
  bobPhase: number;
  beamAlpha: number;
}

export interface PassiveDef {
  id: string;
  name: string;
  description: string;
  icon: string;
  maxStacks: number;
  accent: string;
}

export interface PlayerComputedStats {
  damage: number;
  attackSpeed: number;
  range: number;
  cleaveArc: number;
  maxHp: number;
  moveSpeed: number;
  critChance: number;
  critMultiplier: number;
  cooldownReduction: number;
  lifesteal: number;
  damageReduction: number;
  pickupRadius: number;
  barkMultiplier: number;
  boneMultiplier: number;
  extraBones: number;
  lightningOnCrit: number;
  zoomiesCdr: number;
}

export interface RunStats {
  waveReached: number;
  endlessMode: boolean;
  damageDealt: number;
  enemiesKilled: number;
  critsLanded: number;
  lootFound: number;
  legendariesFound: number;
  levelReached: number;
  timeSurvived: number;
}

export type EnemyKind = 'skeleton' | 'cultist' | 'golem' | 'boss';

export const RARITY_META: Record<
  Rarity,
  { label: string; color: string; glow: string; beamWidth: number }
> = {
  common: {
    label: 'Commun',
    color: '#e2e8f0',
    glow: 'rgba(226, 232, 240, 0.45)',
    beamWidth: 12,
  },
  magic: {
    label: 'Magique',
    color: '#60a5fa',
    glow: 'rgba(96, 165, 250, 0.55)',
    beamWidth: 16,
  },
  rare: {
    label: 'Rare',
    color: '#facc15',
    glow: 'rgba(250, 204, 21, 0.65)',
    beamWidth: 20,
  },
  legendary: {
    label: 'Légendaire',
    color: '#fb923c',
    glow: 'rgba(251, 146, 60, 0.85)',
    beamWidth: 28,
  },
};
