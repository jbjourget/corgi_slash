export type GameState =
  | 'menu'
  | 'playing'
  | 'inventory'
  | 'gems'
  | 'tree'
  | 'vendor'
  | 'mapdevice'
  | 'paused'
  | 'victory'
  | 'gameover';

export type SceneMode = 'camp' | 'dungeon';

export type ControlMode = 'wasd' | 'click';

export type ClassId = 'marauder' | 'ranger' | 'sorcerer' | 'templar';

export type WeaponKind = 'greatsword' | 'warhammer' | 'bow' | 'staff';

export type EquipSlot = 'weapon' | 'helmet' | 'armor' | 'collar' | 'ring' | 'boots';

export type ActiveSkillSlot = 'lmb' | 'rmb' | 'e' | 'r';

export type Rarity = 'common' | 'magic' | 'rare' | 'unique';

export type BiomeId = 'camp' | 'crypt' | 'wetlands' | 'abyss';

export type MonsterKind =
  | 'skeleton'
  | 'zombie'
  | 'cultist'
  | 'spider'
  | 'golem'
  | 'voidling'
  | 'boss_malakai'
  | 'boss_gorgath'
  | 'boss_malphor';

export type SupportGemId =
  | 'multi_proj'
  | 'chain_lightning'
  | 'increased_aoe'
  | 'life_leech'
  | 'added_lightning'
  | 'echo_repeat'
  | 'faster_attacks'
  | 'brutality';

export interface SupportGemDef {
  id: SupportGemId;
  name: string;
  shortName: string;
  color: string;
  icon: string;
  manaMult: number;
  description: string;
  damageMult?: number;
  cooldownMult?: number;
  aoeMult?: number;
  extraProjectiles?: number;
  chainCount?: number;
  lifestealAdd?: number;
  critAdd?: number;
  knockbackMult?: number;
  echoRepeat?: boolean;
}

export interface SupportGemItem {
  instanceId: string;
  gemId: SupportGemId;
  name: string;
  level: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface ItemAffix {
  label: string;
  stat:
    | 'damage'
    | 'attackSpeed'
    | 'maxHp'
    | 'maxMana'
    | 'armor'
    | 'moveSpeed'
    | 'critChance'
    | 'critMulti'
    | 'str'
    | 'dex'
    | 'int'
    | 'lifesteal'
    | 'cooldownReduction'
    | 'fireDamage'
    | 'lightningDamage';
  value: number;
  isPercent?: boolean;
}

export interface EquipmentItem {
  id: string;
  name: string;
  baseName: string;
  slot: EquipSlot;
  weaponKind?: WeaponKind;
  rarity: Rarity;
  itemLevel: number;
  baseDamage?: number;
  baseAttackSpeed?: number;
  baseArmor?: number;
  affixes: ItemAffix[];
  uniqueEffect?: string;
  uniqueId?: 'excalicorgi' | 'stormcaller_staff' | 'void_piercer' | 'aegis_collar' | 'blood_ring';
}

export interface GroundLoot {
  id: string;
  kind: 'equipment' | 'chaos_orb' | 'support_gem' | 'gold';
  item?: EquipmentItem;
  gem?: SupportGemItem;
  amount?: number;
  x: number;
  z: number;
  bobPhase: number;
}

export interface FlaskState {
  id: 'life' | 'mana' | 'quicksilver';
  name: string;
  keyLabel: string;
  charges: number;
  maxCharges: number;
  useCost: number;
  color: string;
  activeTimer: number;
}

export interface SkillSlotInfo {
  slot: 'lmb' | 'rmb' | 'e' | 'r' | 'space';
  keyLabel: string;
  name: string;
  description: string;
  manaCost: number;
  cooldown: number;
  icon: string;
}

export interface ClassDef {
  id: ClassId;
  name: string;
  title: string;
  archetype: string;
  description: string;
  startNodeId: string;
  weaponKind: WeaponKind;
  starterGem: SupportGemId;
  accentColor: string;
  helmetColor: number;
  armorColor: number;
  baseStr: number;
  baseDex: number;
  baseInt: number;
  skills: Record<'lmb' | 'rmb' | 'e' | 'r' | 'space', SkillSlotInfo>;
}

export type PassiveNodeKind = 'start' | 'small' | 'notable' | 'keystone';

export interface PassiveStatMod {
  str?: number;
  dex?: number;
  int?: number;
  maxHpFlat?: number;
  maxHpPct?: number;
  maxManaFlat?: number;
  maxManaPct?: number;
  damagePct?: number;
  meleeDamagePct?: number;
  projectileDamagePct?: number;
  spellDamagePct?: number;
  attackSpeedPct?: number;
  moveSpeedPct?: number;
  critChancePct?: number;
  critMultiPct?: number;
  armorFlat?: number;
  armorPct?: number;
  lifestealPct?: number;
  cdrPct?: number;
  extraProjectiles?: number;
  aoePct?: number;
  flaskGainPct?: number;
  keystone?:
    | 'resolute_technique'
    | 'mind_over_matter'
    | 'blood_magic'
    | 'storm_heart'
    | 'point_blank'
    | 'corgi_frenzy';
}

export interface PassiveNodeDef {
  id: string;
  name: string;
  kind: PassiveNodeKind;
  x: number;
  y: number;
  icon: string;
  accent: string;
  description: string[];
  mods: PassiveStatMod;
  neighbors: string[];
  classStart?: ClassId;
}

export interface PlayerComputedStats {
  str: number;
  dex: number;
  int: number;
  maxHp: number;
  maxMana: number;
  hpRegen: number;
  manaRegen: number;
  armor: number;
  damageReduction: number;
  baseDamage: number;
  meleeDamage: number;
  projectileDamage: number;
  spellDamage: number;
  attackSpeed: number;
  moveSpeed: number;
  critChance: number;
  critMulti: number;
  lifesteal: number;
  cooldownReduction: number;
  aoeScale: number;
  extraProjectiles: number;
  flaskGainMult: number;
  resoluteTechnique: boolean;
  mindOverMatter: boolean;
  bloodMagic: boolean;
  stormHeart: boolean;
  pointBlank: boolean;
  corgiFrenzy: boolean;
}

export interface ActInfo {
  actNumber: number; // 0 = Camp/Hideout, 1-3 = Campaign Acts, 4 = Atlas Endless
  title: string;
  subtitle: string;
  biome: BiomeId;
  bossKind: MonsterKind;
  bossName: string;
  bossSubtitle: string;
  atlasTier?: number;
  atlasMods?: string[];
  isHideout?: boolean;
}

export interface CombatLogEntry {
  id: number;
  text: string;
  tone: 'system' | 'loot' | 'rare' | 'unique' | 'combat' | 'quest' | 'gem';
}

export interface RunStats {
  actReached: number;
  highestUnlockedAct: number;
  hideoutUnlocked: boolean;
  atlasTierReached: number;
  damageDealt: number;
  enemiesKilled: number;
  elitesKilled: number;
  bossesKilled: number;
  eventsCleared: number;
  critsLanded: number;
  lootFound: number;
  uniquesFound: number;
  levelReached: number;
  timeSurvived: number;
}

export const RARITY_META: Record<
  Rarity,
  { label: string; color: string; bg: string; border: string; beamHex: number }
> = {
  common: {
    label: 'Commun',
    color: '#e5e7eb',
    bg: 'rgba(20, 20, 26, 0.92)',
    border: '#9ca3af',
    beamHex: 0xe5e7eb,
  },
  magic: {
    label: 'Magique',
    color: '#7aa2ff',
    bg: 'rgba(15, 22, 42, 0.94)',
    border: '#60a5fa',
    beamHex: 0x60a5fa,
  },
  rare: {
    label: 'Rare',
    color: '#fde047',
    bg: 'rgba(34, 28, 12, 0.95)',
    border: '#eab308',
    beamHex: 0xfacc15,
  },
  unique: {
    label: 'Unique',
    color: '#fb923c',
    bg: 'rgba(42, 20, 10, 0.96)',
    border: '#f97316',
    beamHex: 0xf97316,
  },
};

export const SLOT_LABELS: Record<EquipSlot, string> = {
  weapon: 'Arme',
  helmet: 'Casque',
  armor: 'Armure',
  collar: 'Collier Runique',
  ring: 'Anneau',
  boots: 'Bottes',
};
