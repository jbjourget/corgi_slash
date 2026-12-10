import type { SupportGemDef, SupportGemId, SupportGemItem } from '../types';

let gemSeq = 1;

export const SUPPORT_GEM_DEFS: Record<SupportGemId, SupportGemDef> = {
  multi_proj: {
    id: 'multi_proj',
    name: 'Projectiles Multiples',
    shortName: 'Multi-Proj',
    color: '#22c55e',
    icon: '✳️',
    manaMult: 1.25,
    description: '+2 projectiles supplémentaires en éventail (-10% dégâts par projectile)',
    extraProjectiles: 2,
    damageMult: 0.9,
  },
  chain_lightning: {
    id: 'chain_lightning',
    name: "Chaîne d'Éclairs",
    shortName: 'Chaîne',
    color: '#38bdf8',
    icon: '⚡',
    manaMult: 1.2,
    description: 'Les coups ricochent sur 2 ennemis proches en éclairs (45% dégâts)',
    chainCount: 2,
  },
  increased_aoe: {
    id: 'increased_aoe',
    name: 'Zone Étendue',
    shortName: 'Zone +35%',
    color: '#60a5fa',
    icon: '🌀',
    manaMult: 1.15,
    description: '+35% portée et taille de zone de la compétence liée',
    aoeMult: 1.35,
  },
  life_leech: {
    id: 'life_leech',
    name: 'Vol de Vie',
    shortName: 'Vol Vie',
    color: '#ef4444',
    icon: '🩸',
    manaMult: 1.15,
    description: '+7% de Vol de Vie sur les dégâts infligés par cette compétence',
    lifestealAdd: 0.07,
  },
  added_lightning: {
    id: 'added_lightning',
    name: 'Foudre Ajoutée',
    shortName: 'Foudre+',
    color: '#7dd3fc',
    icon: '🌩️',
    manaMult: 1.2,
    description: '+26% dégâts de foudre et +12% chances de critique',
    damageMult: 1.26,
    critAdd: 0.12,
  },
  echo_repeat: {
    id: 'echo_repeat',
    name: 'Écho de Combat',
    shortName: 'Écho',
    color: '#c084fc',
    icon: '🔁',
    manaMult: 1.3,
    description: 'Déclenche automatiquement une réplique rapide à 55% dégâts',
    echoRepeat: true,
  },
  faster_attacks: {
    id: 'faster_attacks',
    name: 'Frénésie Rapide',
    shortName: 'Hâte +28%',
    color: '#4ade80',
    icon: '💨',
    manaMult: 1.1,
    description: '+28% vitesse d\'attaque et -20% temps de recharge',
    cooldownMult: 0.8,
  },
  brutality: {
    id: 'brutality',
    name: 'Brutalité',
    shortName: 'Brutal +35%',
    color: '#f97316',
    icon: '💥',
    manaMult: 1.2,
    description: '+35% dégâts bruts et recul amplifié sur la compétence liée',
    damageMult: 1.35,
    knockbackMult: 1.45,
  },
};

export const SUPPORT_GEM_LIST: SupportGemDef[] = Object.values(SUPPORT_GEM_DEFS);

export function createSupportGem(gemId: SupportGemId, level = 1): SupportGemItem {
  const def = SUPPORT_GEM_DEFS[gemId];
  return {
    instanceId: `gem-${gemSeq++}`,
    gemId,
    name: def.name,
    level,
  };
}

export function rollRandomSupportGem(level = 1): SupportGemItem {
  const list = SUPPORT_GEM_LIST;
  const pick = list[Math.floor(Math.random() * list.length)];
  return createSupportGem(pick.id, level);
}

export interface CompiledSkillSupport {
  damageMult: number;
  cooldownMult: number;
  manaMult: number;
  aoeMult: number;
  extraProjectiles: number;
  chainCount: number;
  lifestealAdd: number;
  critAdd: number;
  knockbackMult: number;
  echoRepeat: boolean;
}

export function compileSkillSupports(gems: Array<SupportGemItem | null>): CompiledSkillSupport {
  const out: CompiledSkillSupport = {
    damageMult: 1,
    cooldownMult: 1,
    manaMult: 1,
    aoeMult: 1,
    extraProjectiles: 0,
    chainCount: 0,
    lifestealAdd: 0,
    critAdd: 0,
    knockbackMult: 1,
    echoRepeat: false,
  };

  for (const g of gems) {
    if (!g) continue;
    const def = SUPPORT_GEM_DEFS[g.gemId];
    if (!def) continue;
    const lvlBonus = 1 + (g.level - 1) * 0.08;
    if (def.damageMult) out.damageMult *= def.damageMult >= 1 ? 1 + (def.damageMult - 1) * lvlBonus : def.damageMult;
    if (def.cooldownMult) out.cooldownMult *= def.cooldownMult;
    out.manaMult *= def.manaMult;
    if (def.aoeMult) out.aoeMult *= def.aoeMult;
    if (def.extraProjectiles) out.extraProjectiles += def.extraProjectiles;
    if (def.chainCount) out.chainCount += def.chainCount;
    if (def.lifestealAdd) out.lifestealAdd += def.lifestealAdd;
    if (def.critAdd) out.critAdd += def.critAdd;
    if (def.knockbackMult) out.knockbackMult *= def.knockbackMult;
    if (def.echoRepeat) out.echoRepeat = true;
  }

  return out;
}
