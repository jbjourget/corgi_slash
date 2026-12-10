import type {
  EquipSlot,
  EquipmentItem,
  ItemAffix,
  Rarity,
  WeaponKind,
} from '../types';

let itemIdSeq = 1;

const WEAPON_BASES: Record<
  WeaponKind,
  Array<{ name: string; dmg: number; spd: number }>
> = {
  greatsword: [
    { name: 'Espadon Rouillé', dmg: 26, spd: 1.0 },
    { name: 'Claymore de Crypte', dmg: 32, spd: 1.04 },
    { name: 'Lame d\'Obsidienne', dmg: 39, spd: 1.08 },
    { name: 'Fendoir Royal', dmg: 46, spd: 1.12 },
  ],
  warhammer: [
    { name: 'Marteau de Fer', dmg: 31, spd: 0.88 },
    { name: 'Masse des Tombes', dmg: 38, spd: 0.9 },
    { name: 'Broyeur de Golem', dmg: 46, spd: 0.93 },
    { name: 'Marteau du Jugement', dmg: 54, spd: 0.96 },
  ],
  bow: [
    { name: 'Arc Court d\'Os', dmg: 21, spd: 1.22 },
    { name: 'Arc Composite Sombre', dmg: 26, spd: 1.28 },
    { name: 'Arc des Marais', dmg: 32, spd: 1.32 },
    { name: 'Arc du Néant', dmg: 38, spd: 1.38 },
  ],
  staff: [
    { name: 'Bâton de Bois Mort', dmg: 24, spd: 1.05 },
    { name: 'Sceptre Runique', dmg: 30, spd: 1.1 },
    { name: 'Bâton d\'Orage', dmg: 37, spd: 1.14 },
    { name: 'Bâton de l\'Archimage', dmg: 45, spd: 1.18 },
  ],
};

const ARMOR_BASES: Record<Exclude<EquipSlot, 'weapon'>, Array<{ name: string; armor: number }>> = {
  helmet: [
    { name: 'Casque de Fer', armor: 18 },
    { name: 'Capuche du Cultiste', armor: 14 },
    { name: 'Heaume des Cryptes', armor: 28 },
    { name: 'Couronne Runique', armor: 24 },
  ],
  armor: [
    { name: 'Cuirasse Usée', armor: 34 },
    { name: 'Brigandine Sombre', armor: 46 },
    { name: 'Harnois de Plaques', armor: 64 },
    { name: 'Robe du Néant', armor: 42 },
  ],
  collar: [
    { name: 'Collier de Cuir', armor: 6 },
    { name: 'Amulette d\'Ambre', armor: 10 },
    { name: 'Collier Runique', armor: 14 },
    { name: 'Médaillon Corrompu', armor: 18 },
  ],
  ring: [
    { name: 'Anneau de Fer', armor: 4 },
    { name: 'Bague de Rubis', armor: 6 },
    { name: 'Anneau Flétri', armor: 9 },
    { name: 'Sceau du Néant', armor: 12 },
  ],
  boots: [
    { name: 'Bottes de Marche', armor: 14 },
    { name: 'Grèves de Fer', armor: 24 },
    { name: 'Sandales d\'Exilé', armor: 20 },
    { name: 'Bottes du Traqueur', armor: 30 },
  ],
};

const RARE_PREFIXES = [
  'Rage',
  'Tempête',
  'Sang',
  'Néant',
  'Éclipse',
  'Fureur',
  'Crocs',
  'Cendre',
  'Givre',
  'Obsidienne',
];

const RARE_SUFFIXES = [
  'du Molosse',
  'des Cryptes',
  'du Néant',
  'de l\'Exilé',
  'Maudit',
  'de la Meute',
  'Éternel',
  'du Fléau',
];

interface UniqueTemplate {
  name: string;
  baseName: string;
  slot: EquipSlot;
  weaponKind?: WeaponKind;
  uniqueId: NonNullable<EquipmentItem['uniqueId']>;
  uniqueEffect: string;
  baseDamage?: number;
  baseAttackSpeed?: number;
  baseArmor?: number;
  affixes: ItemAffix[];
}

const UNIQUE_TEMPLATES: UniqueTemplate[] = [
  {
    name: 'Excalicorgi',
    baseName: 'Fendoir Royal',
    slot: 'weapon',
    weaponKind: 'greatsword',
    uniqueId: 'excalicorgi',
    uniqueEffect: '+35% dégâts contre les ennemis blessés & frappes flamboyantes',
    baseDamage: 48,
    baseAttackSpeed: 1.18,
    affixes: [
      { label: '+28% Dégâts', stat: 'damage', value: 28, isPercent: true },
      { label: '+16 Force', stat: 'str', value: 16 },
      { label: '+12% Critique', stat: 'critChance', value: 12, isPercent: true },
    ],
  },
  {
    name: 'Bâton de l\'Orage Éternel',
    baseName: 'Bâton d\'Orage',
    slot: 'weapon',
    weaponKind: 'staff',
    uniqueId: 'stormcaller_staff',
    uniqueEffect: 'Vos attaques d\'Arc Électrique rebondissent sur +2 cibles supplémentaires',
    baseDamage: 42,
    baseAttackSpeed: 1.2,
    affixes: [
      { label: '+35 Mana Max', stat: 'maxMana', value: 35 },
      { label: '+18 Intelligence', stat: 'int', value: 18 },
      { label: '+14% Réduction CD', stat: 'cooldownReduction', value: 14, isPercent: true },
    ],
  },
  {
    name: 'Perce-Néant',
    baseName: 'Arc du Néant',
    slot: 'weapon',
    weaponKind: 'bow',
    uniqueId: 'void_piercer',
    uniqueEffect: 'Vos tirs gagnent +2 projectiles en éventail et +25% dégâts critiques',
    baseDamage: 38,
    baseAttackSpeed: 1.38,
    affixes: [
      { label: '+18 Dextérité', stat: 'dex', value: 18 },
      { label: '+15% Critique', stat: 'critChance', value: 15, isPercent: true },
      { label: '+30% Dégâts Critiques', stat: 'critMulti', value: 30, isPercent: true },
    ],
  },
  {
    name: 'Collier de l\'Archi-Corgi',
    baseName: 'Médaillon Corrompu',
    slot: 'collar',
    uniqueId: 'aegis_collar',
    uniqueEffect: 'Zoomies vous soigne de 14 PV et repousse les ennemis proches',
    baseArmor: 26,
    affixes: [
      { label: '+55 PV Max', stat: 'maxHp', value: 55 },
      { label: '+14% Vitesse', stat: 'moveSpeed', value: 14, isPercent: true },
      { label: '+12% Réduction CD', stat: 'cooldownReduction', value: 12, isPercent: true },
    ],
  },
  {
    name: 'Anneau de Sang Royal',
    baseName: 'Sceau du Néant',
    slot: 'ring',
    uniqueId: 'blood_ring',
    uniqueEffect: '+8% Vol de Vie & +25% Dégâts quand vous êtes sous 60% PV',
    baseArmor: 15,
    affixes: [
      { label: '+8% Vol de Vie', stat: 'lifesteal', value: 8, isPercent: true },
      { label: '+42 PV Max', stat: 'maxHp', value: 42 },
      { label: '+10% Critique', stat: 'critChance', value: 10, isPercent: true },
    ],
  },
];

function randInt(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function rollAffixesForSlot(slot: EquipSlot, count: number, ilvl: number): ItemAffix[] {
  const scale = 1 + (ilvl - 1) * 0.16;
  const pool: Array<() => ItemAffix> =
    slot === 'weapon'
      ? [
          () => {
            const v = Math.round(randInt(10, 22) * scale);
            return { label: `+${v}% Dégâts`, stat: 'damage', value: v, isPercent: true };
          },
          () => {
            const v = randInt(6, 16);
            return { label: `+${v}% Vit. Attaque`, stat: 'attackSpeed', value: v, isPercent: true };
          },
          () => {
            const v = randInt(5, 13);
            return { label: `+${v}% Critique`, stat: 'critChance', value: v, isPercent: true };
          },
          () => {
            const v = Math.round(randInt(14, 28) * Math.sqrt(scale));
            return { label: `+${v}% Dégâts Critiques`, stat: 'critMulti', value: v, isPercent: true };
          },
          () => {
            const v = randInt(2, 5);
            return { label: `+${v}% Vol de Vie`, stat: 'lifesteal', value: v, isPercent: true };
          },
          () => {
            const v = Math.round(randInt(6, 14) * scale);
            return { label: `+${v} Force`, stat: 'str', value: v };
          },
          () => {
            const v = Math.round(randInt(6, 14) * scale);
            return { label: `+${v} Intelligence`, stat: 'int', value: v };
          },
        ]
      : [
          () => {
            const v = Math.round(randInt(16, 36) * scale);
            return { label: `+${v} PV Max`, stat: 'maxHp', value: v };
          },
          () => {
            const v = Math.round(randInt(14, 30) * scale);
            return { label: `+${v} Mana Max`, stat: 'maxMana', value: v };
          },
          () => {
            const v = Math.round(randInt(16, 38) * scale);
            return { label: `+${v} Armure`, stat: 'armor', value: v };
          },
          () => {
            const v = randInt(5, 14);
            return { label: `+${v}% Vitesse`, stat: 'moveSpeed', value: v, isPercent: true };
          },
          () => {
            const v = randInt(4, 11);
            return { label: `+${v}% Critique`, stat: 'critChance', value: v, isPercent: true };
          },
          () => {
            const v = randInt(4, 11);
            return { label: `+${v}% Réduc. CD`, stat: 'cooldownReduction', value: v, isPercent: true };
          },
          () => {
            const v = Math.round(randInt(6, 14) * scale);
            return { label: `+${v} Force`, stat: 'str', value: v };
          },
          () => {
            const v = Math.round(randInt(6, 14) * scale);
            return { label: `+${v} Dextérité`, stat: 'dex', value: v };
          },
          () => {
            const v = Math.round(randInt(6, 14) * scale);
            return { label: `+${v} Intelligence`, stat: 'int', value: v };
          },
        ];

  const usedStats = new Set<string>();
  const result: ItemAffix[] = [];
  let guard = 0;
  while (result.length < count && guard++ < 30) {
    const aff = pick(pool)();
    if (usedStats.has(aff.stat)) continue;
    usedStats.add(aff.stat);
    result.push(aff);
  }
  return result;
}

export function createStarterEquipment(weaponKind: WeaponKind): Record<EquipSlot, EquipmentItem | null> {
  const base = WEAPON_BASES[weaponKind][0];
  return {
    weapon: {
      id: `item-${itemIdSeq++}`,
      name: base.name,
      baseName: base.name,
      slot: 'weapon',
      weaponKind,
      rarity: 'common',
      itemLevel: 1,
      baseDamage: base.dmg,
      baseAttackSpeed: base.spd,
      affixes: [],
    },
    helmet: {
      id: `item-${itemIdSeq++}`,
      name: 'Casque de Recrue',
      baseName: 'Casque de Fer',
      slot: 'helmet',
      rarity: 'common',
      itemLevel: 1,
      baseArmor: 14,
      affixes: [{ label: '+12 PV Max', stat: 'maxHp', value: 12 }],
    },
    armor: {
      id: `item-${itemIdSeq++}`,
      name: 'Tunique du Chenil',
      baseName: 'Cuirasse Usée',
      slot: 'armor',
      rarity: 'common',
      itemLevel: 1,
      baseArmor: 26,
      affixes: [{ label: '+16 PV Max', stat: 'maxHp', value: 16 }],
    },
    collar: {
      id: `item-${itemIdSeq++}`,
      name: 'Collier de Cuir Simple',
      baseName: 'Collier de Cuir',
      slot: 'collar',
      rarity: 'common',
      itemLevel: 1,
      baseArmor: 5,
      affixes: [{ label: '+5% Critique', stat: 'critChance', value: 5, isPercent: true }],
    },
    ring: null,
    boots: {
      id: `item-${itemIdSeq++}`,
      name: 'Bottes d\'Exilé',
      baseName: 'Bottes de Marche',
      slot: 'boots',
      rarity: 'common',
      itemLevel: 1,
      baseArmor: 10,
      affixes: [{ label: '+6% Vitesse', stat: 'moveSpeed', value: 6, isPercent: true }],
    },
  };
}

export function generateEquipmentItem(
  itemLevel: number,
  forceMinRarity?: Rarity,
  preferredWeapon?: WeaponKind
): EquipmentItem {
  const order: Rarity[] = ['common', 'magic', 'rare', 'unique'];
  const r = Math.random();
  const uniqueChance = Math.min(0.16, 0.03 + itemLevel * 0.015);
  const rareChance = Math.min(0.42, 0.18 + itemLevel * 0.035);
  const magicChance = 0.4;

  let rarity: Rarity = 'common';
  if (r < uniqueChance) rarity = 'unique';
  else if (r < uniqueChance + rareChance) rarity = 'rare';
  else if (r < uniqueChance + rareChance + magicChance) rarity = 'magic';

  if (forceMinRarity && order.indexOf(rarity) < order.indexOf(forceMinRarity)) {
    rarity = forceMinRarity;
  }

  if (rarity === 'unique') {
    const tpl = pick(UNIQUE_TEMPLATES);
    const scale = 1 + Math.max(0, itemLevel - 2) * 0.14;
    return {
      id: `item-${itemIdSeq++}`,
      name: tpl.name,
      baseName: tpl.baseName,
      slot: tpl.slot,
      weaponKind: tpl.weaponKind,
      rarity: 'unique',
      itemLevel,
      baseDamage: tpl.baseDamage ? Math.round(tpl.baseDamage * scale) : undefined,
      baseAttackSpeed: tpl.baseAttackSpeed,
      baseArmor: tpl.baseArmor ? Math.round(tpl.baseArmor * scale) : undefined,
      affixes: tpl.affixes.map((a) => ({ ...a })),
      uniqueEffect: tpl.uniqueEffect,
      uniqueId: tpl.uniqueId,
    };
  }

  const slots: EquipSlot[] = ['weapon', 'weapon', 'helmet', 'armor', 'collar', 'ring', 'boots'];
  const slot = pick(slots);
  const tierIdx = Math.min(3, Math.floor((itemLevel - 1) / 2));
  const affixCount = rarity === 'common' ? 0 : rarity === 'magic' ? randInt(1, 2) : randInt(3, 4);
  const affixes = rollAffixesForSlot(slot, affixCount, itemLevel);

  if (slot === 'weapon') {
    const kinds: WeaponKind[] = ['greatsword', 'warhammer', 'bow', 'staff'];
    const weaponKind =
      preferredWeapon && Math.random() < 0.45 ? preferredWeapon : pick(kinds);
    const base = WEAPON_BASES[weaponKind][tierIdx];
    const scale = 1 + (itemLevel - 1) * 0.12;
    const name =
      rarity === 'rare'
        ? `${pick(RARE_PREFIXES)} ${pick(RARE_SUFFIXES)}`
        : rarity === 'magic'
          ? `${base.name} Runique`
          : base.name;

    return {
      id: `item-${itemIdSeq++}`,
      name,
      baseName: base.name,
      slot: 'weapon',
      weaponKind,
      rarity,
      itemLevel,
      baseDamage: Math.round(base.dmg * scale),
      baseAttackSpeed: base.spd,
      affixes,
    };
  } else {
    const base = ARMOR_BASES[slot][tierIdx];
    const scale = 1 + (itemLevel - 1) * 0.14;
    const name =
      rarity === 'rare'
        ? `${pick(RARE_PREFIXES)} ${pick(RARE_SUFFIXES)}`
        : rarity === 'magic'
          ? `${base.name} Enchanté`
          : base.name;

    return {
      id: `item-${itemIdSeq++}`,
      name,
      baseName: base.name,
      slot,
      rarity,
      itemLevel,
      baseArmor: Math.round(base.armor * scale),
      affixes,
    };
  }
}

/** Chaos Orb reroll: keeps base & slot, rerolls 3-4 Rare affixes! */
export function rerollWithChaosOrb(item: EquipmentItem): EquipmentItem {
  if (item.rarity === 'unique') return item;
  const affixes = rollAffixesForSlot(item.slot, randInt(3, 4), item.itemLevel + 1);
  return {
    ...item,
    rarity: 'rare',
    name: `${pick(RARE_PREFIXES)} ${pick(RARE_SUFFIXES)}`,
    affixes,
  };
}

export function scoreItem(item: EquipmentItem | null): number {
  if (!item) return 0;
  let score = (item.baseDamage ?? 0) * 2.4 + (item.baseArmor ?? 0) * 0.7;
  for (const a of item.affixes) {
    if (a.stat === 'damage') score += a.value * 1.8;
    else if (a.stat === 'attackSpeed') score += a.value * 2.2;
    else if (a.stat === 'critChance') score += a.value * 2.5;
    else if (a.stat === 'maxHp') score += a.value * 0.8;
    else if (a.stat === 'lifesteal') score += a.value * 5;
    else score += a.value * 1.1;
  }
  if (item.rarity === 'unique') score += 45;
  return Math.round(score);
}
