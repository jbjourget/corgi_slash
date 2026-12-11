import * as THREE from 'three';
import type { MonsterKind, Rarity, WeaponKind } from '../types';
import { RARITY_META } from '../types';
import { getSharedPropMaterials } from './VoxelTextures';
import { GlbAnimator, trySwapWithGlb, type GlbAnimInput } from './ModelRegistry';

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map<string, THREE.MeshStandardMaterial>();

export function getVoxelMaterial(
  color: number,
  emissive = 0x000000,
  emissiveIntensity = 0,
  roughness = 0.78,
  metalness = 0.12
): THREE.MeshStandardMaterial {
  const key = `${color}_${emissive}_${emissiveIntensity}_${roughness}_${metalness}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity,
      roughness,
      metalness,
      flatShading: true,
    });
    matCache.set(key, m);
  }
  return m;
}

export function addVoxelBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  emissive = 0x000000,
  emissiveIntensity = 0,
  roughness = 0.75,
  metalness = 0.14
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    UNIT_BOX,
    getVoxelMaterial(color, emissive, emissiveIntensity, roughness, metalness)
  );
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function addTexturedBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  material: THREE.Material
): THREE.Mesh {
  const mesh = new THREE.Mesh(UNIT_BOX, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export interface CorgiVoxelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  earL: THREE.Group;
  earR: THREE.Group;
  tail: THREE.Group;
  legs: THREE.Mesh[];
  weaponPivot: THREE.Group;
  helmetSlot: THREE.Group;
  armorSlot: THREE.Group;
  collarMesh: THREE.Mesh;
  rebuildWeapon: (kind: WeaponKind, rarity: Rarity) => void;
  rebuildGear: (helmetColor: number, armorColor: number, collarRarity: Rarity) => void;
  setHitFlash: (flashing: boolean) => void;
  updateGlbAnim: (input: GlbAnimInput) => boolean;
}

function buildWeaponMesh(kind: WeaponKind, rarity: Rarity): THREE.Group {
  const g = new THREE.Group();
  const accentHex = RARITY_META[rarity].beamHex;
  const glowInt = rarity === 'unique' ? 1.4 : rarity === 'rare' ? 0.85 : rarity === 'magic' ? 0.55 : 0.15;

  if (kind === 'greatsword') {
    // Leather grip & gold pommel
    addVoxelBox(g, 0.12, 0.12, 0.34, 0, 0, -0.04, 0x4a2511);
    addVoxelBox(g, 0.17, 0.17, 0.14, 0, 0, -0.24, 0xeab308, 0xd97706, 0.3, 0.4, 0.6);
    // Crossguard
    addVoxelBox(g, 0.54, 0.16, 0.14, 0, 0, 0.18, 0xcbd5e1, accentHex, glowInt * 0.4, 0.4, 0.7);
    // Broad voxel blade
    addVoxelBox(g, 0.24, 0.08, 1.15, 0, 0, 0.82, 0xe2e8f0, accentHex, glowInt * 0.55, 0.3, 0.75);
    // Glowing rune fuller
    addVoxelBox(g, 0.08, 0.1, 0.85, 0, 0, 0.78, accentHex, accentHex, glowInt, 0.3, 0.4);
    // Pointed blade tip
    addVoxelBox(g, 0.15, 0.07, 0.24, 0, 0, 1.48, 0xf8fafc, accentHex, glowInt * 0.7, 0.25, 0.8);
  } else if (kind === 'warhammer') {
    // Heavy iron-bound shaft
    addVoxelBox(g, 0.12, 0.12, 1.25, 0, 0, 0.48, 0x5c361c);
    addVoxelBox(g, 0.16, 0.16, 0.16, 0, 0, -0.18, 0x94a3b8, 0, 0, 0.5, 0.7);
    // Massive glowing voxel hammerhead (inspired by image_2!)
    addVoxelBox(g, 0.68, 0.42, 0.44, 0, 0, 1.14, 0x64748b, 0, 0, 0.45, 0.75);
    addVoxelBox(g, 0.76, 0.32, 0.32, 0, 0, 1.14, 0x94a3b8, 0, 0, 0.4, 0.8);
    // Fiery/runic impact runes on both faces
    addVoxelBox(g, 0.79, 0.16, 0.18, 0, 0, 1.14, accentHex, accentHex, Math.max(0.85, glowInt), 0.3, 0.2);
    addVoxelBox(g, 0.22, 0.46, 0.22, 0, 0, 1.14, 0xf59e0b, 0xf59e0b, 0.7, 0.35, 0.5);
  } else if (kind === 'bow') {
    // Curved runic voxel bow (inspired by image_4!)
    addVoxelBox(g, 0.14, 0.12, 0.24, 0, 0, 0.36, 0x6b3a19);
    // Upper & lower limbs
    addVoxelBox(g, 0.42, 0.1, 0.12, -0.24, 0, 0.26, 0x92400e, accentHex, glowInt * 0.5);
    addVoxelBox(g, 0.42, 0.1, 0.12, 0.24, 0, 0.26, 0x92400e, accentHex, glowInt * 0.5);
    addVoxelBox(g, 0.34, 0.1, 0.12, -0.52, 0, 0.05, 0xf59e0b, accentHex, Math.max(0.7, glowInt));
    addVoxelBox(g, 0.34, 0.1, 0.12, 0.52, 0, 0.05, 0xf59e0b, accentHex, Math.max(0.7, glowInt));
    // Glowing bowstring
    addVoxelBox(g, 1.12, 0.03, 0.03, 0, 0, -0.05, 0xfef08a, 0xfef08a, 1.2);
    // Knocked flaming arrow
    addVoxelBox(g, 0.06, 0.06, 0.85, 0, 0.04, 0.36, 0xfef3c7, 0xf97316, 0.9);
    addVoxelBox(g, 0.14, 0.1, 0.16, 0, 0.04, 0.82, 0xfb923c, 0xf97316, 1.5);
  } else {
    // Arcane Staff (inspired by image_3!)
    addVoxelBox(g, 0.11, 0.11, 1.38, 0, 0, 0.52, 0x3b2619);
    // Curling staff prongs
    addVoxelBox(g, 0.36, 0.12, 0.14, 0, 0, 1.24, 0x52525b, 0, 0, 0.5, 0.6);
    addVoxelBox(g, 0.1, 0.1, 0.28, -0.18, 0, 1.38, 0x71717a, 0, 0, 0.5, 0.6);
    addVoxelBox(g, 0.1, 0.1, 0.28, 0.18, 0, 1.38, 0x71717a, 0, 0, 0.5, 0.6);
    // Pulsing arcane crystal orb
    const orbColor = rarity === 'common' ? 0x60a5fa : accentHex;
    addVoxelBox(g, 0.28, 0.28, 0.28, 0, 0, 1.44, orbColor, orbColor, Math.max(1.2, glowInt), 0.2, 0.3);
    addVoxelBox(g, 0.16, 0.16, 0.16, 0, 0, 1.44, 0xffffff, 0xffffff, 1.8);
  }

  return g;
}

export function createCorgiRig(
  weaponKind: WeaponKind,
  helmetColor: number,
  armorColor: number
): CorgiVoxelRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const furOrange = 0xd97324;
  const furDark = 0xa84d12;
  const furCream = 0xfff3e0;

  // Elongated Voxel Loaf Torso
  addVoxelBox(bodyGroup, 0.72, 0.54, 1.06, 0, 0.56, 0, furOrange);
  // Saddle shading on back
  addVoxelBox(bodyGroup, 0.64, 0.1, 0.72, 0, 0.84, -0.04, furDark);
  // Fluffy white chest & belly
  addVoxelBox(bodyGroup, 0.62, 0.44, 0.32, 0, 0.52, 0.46, furCream);
  addVoxelBox(bodyGroup, 0.58, 0.16, 0.84, 0, 0.32, 0.04, furCream);

  // Cute fluffy nub tail
  const tail = new THREE.Group();
  tail.position.set(0, 0.66, -0.56);
  addVoxelBox(tail, 0.26, 0.24, 0.24, 0, 0.04, -0.08, furCream);
  bodyGroup.add(tail);

  // 4 stubby animated voxel paws
  const legPositions: Array<[number, number, number]> = [
    [-0.24, 0.18, 0.34],
    [0.24, 0.18, 0.34],
    [-0.24, 0.18, -0.34],
    [0.24, 0.18, -0.34],
  ];
  const legs = legPositions.map(([x, y, z]) =>
    addVoxelBox(bodyGroup, 0.2, 0.36, 0.22, x, y, z, furCream)
  );

  // Armor Slot (pauldrons + chestplate)
  const armorSlot = new THREE.Group();
  bodyGroup.add(armorSlot);

  // Runic Collar
  const collarMesh = addVoxelBox(bodyGroup, 0.76, 0.14, 0.18, 0, 0.68, 0.44, 0xe5e7eb, 0xe5e7eb, 0.35);

  // Voxel Head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.86, 0.52);
  bodyGroup.add(headGroup);

  addVoxelBox(headGroup, 0.66, 0.54, 0.58, 0, 0.16, 0.06, furOrange);
  // White cheeks & snout blaze
  addVoxelBox(headGroup, 0.42, 0.26, 0.34, 0, 0.06, 0.34, furCream);
  addVoxelBox(headGroup, 0.16, 0.26, 0.1, 0, 0.22, 0.34, furCream);
  // Black boop nose
  addVoxelBox(headGroup, 0.18, 0.12, 0.12, 0, 0.12, 0.5, 0x181018);
  // Expressive dark eyes + bright specular
  addVoxelBox(headGroup, 0.1, 0.12, 0.08, -0.22, 0.22, 0.34, 0x110c14);
  addVoxelBox(headGroup, 0.1, 0.12, 0.08, 0.22, 0.22, 0.34, 0x110c14);
  addVoxelBox(headGroup, 0.04, 0.04, 0.09, -0.2, 0.25, 0.35, 0xffffff, 0xffffff, 0.8);
  addVoxelBox(headGroup, 0.04, 0.04, 0.09, 0.24, 0.25, 0.35, 0xffffff, 0xffffff, 0.8);

  // Big Pointy Bouncy Voxel Ears!
  const earL = new THREE.Group();
  earL.position.set(-0.24, 0.44, -0.02);
  addVoxelBox(earL, 0.2, 0.34, 0.16, 0, 0.14, 0, furOrange);
  addVoxelBox(earL, 0.11, 0.22, 0.06, 0, 0.12, 0.07, 0xf4a5ab);
  addVoxelBox(earL, 0.12, 0.14, 0.12, 0, 0.34, 0, furDark);
  headGroup.add(earL);

  const earR = new THREE.Group();
  earR.position.set(0.24, 0.44, -0.02);
  addVoxelBox(earR, 0.2, 0.34, 0.16, 0, 0.14, 0, furOrange);
  addVoxelBox(earR, 0.11, 0.22, 0.06, 0, 0.12, 0.07, 0xf4a5ab);
  addVoxelBox(earR, 0.12, 0.14, 0.12, 0, 0.34, 0, furDark);
  headGroup.add(earR);

  // Helmet Slot atop head (fits neatly between the big ears!)
  const helmetSlot = new THREE.Group();
  headGroup.add(helmetSlot);

  // Weapon Pivot anchored cleanly at the right side of snout/mouth
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'weapon_pivot';
  weaponPivot.position.set(0.46, 0.72, 0.56);
  bodyGroup.add(weaponPivot);

  const rebuildWeapon = (kind: WeaponKind, rarity: Rarity) => {
    weaponPivot.clear();
    weaponPivot.add(buildWeaponMesh(kind, rarity));
  };

  const rebuildGear = (hCol: number, aCol: number, collarRarity: Rarity) => {
    helmetSlot.clear();
    // Stylized warrior brow-helm / circlet between the ears
    addVoxelBox(helmetSlot, 0.42, 0.16, 0.48, 0, 0.46, 0.02, hCol, 0, 0, 0.45, 0.65);
    addVoxelBox(helmetSlot, 0.12, 0.14, 0.12, 0, 0.48, 0.28, 0xf59e0b, 0xf59e0b, 0.5);

    armorSlot.clear();
    // Voxel Pauldrons & Back Saddle Plate
    addVoxelBox(armorSlot, 0.84, 0.28, 0.56, 0, 0.68, -0.02, aCol, 0, 0, 0.55, 0.5);
    addVoxelBox(armorSlot, 0.22, 0.24, 0.28, -0.42, 0.72, 0.14, hCol, 0, 0, 0.4, 0.7);
    addVoxelBox(armorSlot, 0.22, 0.24, 0.28, 0.42, 0.72, 0.14, hCol, 0, 0, 0.4, 0.7);

    const cHex = RARITY_META[collarRarity].beamHex;
    collarMesh.material = getVoxelMaterial(cHex, cHex, collarRarity === 'common' ? 0.15 : 0.75, 0.4, 0.5);
  };

  rebuildWeapon(weaponKind, 'common');
  rebuildGear(helmetColor, armorColor, 'common');

  // Swap body with custom corgi_hero.glb if present in public/models/ (keeps dynamic equipped weapon!)
  let glbAnimator: GlbAnimator | null = null;
  trySwapWithGlb('corgi_hero', bodyGroup, 1.0, ['weapon_pivot'], ({ object, animations }) => {
    glbAnimator = new GlbAnimator(object, animations);
  });

  const updateGlbAnim = (input: GlbAnimInput): boolean => {
    if (!glbAnimator) return false;
    glbAnimator.update(input);
    return true;
  };

  const flashMat = getVoxelMaterial(0xffffff, 0xff4444, 0.9);
  const originalMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  let isFlashing = false;

  const setHitFlash = (flashing: boolean) => {
    if (flashing === isFlashing) return;
    isFlashing = flashing;
    bodyGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (flashing) {
          originalMats.set(obj, obj.material);
          obj.material = flashMat;
        } else {
          const orig = originalMats.get(obj);
          if (orig) obj.material = orig;
        }
      }
    });
    if (!flashing) originalMats.clear();
  };

  return {
    root,
    bodyGroup,
    headGroup,
    earL,
    earR,
    tail,
    legs,
    weaponPivot,
    helmetSlot,
    armorSlot,
    collarMesh,
    rebuildWeapon,
    rebuildGear,
    setHitFlash,
    updateGlbAnim,
  };
}

export interface MonsterVoxelRig {
  root: THREE.Group;
  body: THREE.Group;
  weaponArm: THREE.Group;
  setHitFlash: (flashing: boolean) => void;
  updateGlbAnim: (input: GlbAnimInput) => boolean;
}

export function createMonsterRig(
  kind: MonsterKind,
  rarity: 'normal' | 'magic' | 'rare' | 'boss'
): MonsterVoxelRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const weaponArm = new THREE.Group();
  root.add(body);
  body.add(weaponArm);

  const scale =
    rarity === 'boss' ? 1.0 : rarity === 'rare' ? 1.26 : rarity === 'magic' ? 1.12 : 1.0;
  body.scale.setScalar(scale);

  if (kind === 'skeleton') {
    const bone = 0xe7e2d5;
    const boneDark = 0xa8a29e;
    addVoxelBox(body, 0.14, 0.52, 0.14, -0.16, 0.26, 0, boneDark);
    addVoxelBox(body, 0.14, 0.52, 0.14, 0.16, 0.26, 0, boneDark);
    addVoxelBox(body, 0.44, 0.16, 0.24, 0, 0.56, 0, boneDark);
    addVoxelBox(body, 0.48, 0.46, 0.28, 0, 0.9, 0, bone);
    addVoxelBox(body, 0.36, 0.08, 0.3, 0, 0.86, 0.02, 0x1c1917);
    addVoxelBox(body, 0.36, 0.08, 0.3, 0, 1.0, 0.02, 0x1c1917);
    addVoxelBox(body, 0.42, 0.42, 0.4, 0, 1.38, 0.02, bone);
    addVoxelBox(body, 0.1, 0.1, 0.08, -0.1, 1.4, 0.22, 0x0c0a09);
    addVoxelBox(body, 0.1, 0.1, 0.08, 0.1, 1.4, 0.22, 0x0c0a09);
    addVoxelBox(body, 0.05, 0.05, 0.09, -0.1, 1.4, 0.23, 0xfef08a, 0xf59e0b, 1.4);
    addVoxelBox(body, 0.05, 0.05, 0.09, 0.1, 1.4, 0.23, 0xfef08a, 0xf59e0b, 1.4);
    addVoxelBox(body, 0.13, 0.48, 0.13, -0.34, 0.9, 0.08, boneDark);
    // Articulated right weapon arm + Rusted Voxel Battleaxe!
    weaponArm.position.set(0.34, 1.02, 0.08);
    addVoxelBox(weaponArm, 0.13, 0.46, 0.13, 0, -0.16, 0.08, boneDark);
    addVoxelBox(weaponArm, 0.08, 0.08, 0.78, 0.02, -0.26, 0.42, 0x573b22);
    addVoxelBox(weaponArm, 0.28, 0.36, 0.15, 0.02, -0.22, 0.74, 0x94a3b8, 0, 0, 0.45, 0.7);
  } else if (kind === 'zombie') {
    const flesh = 0x5c6852;
    const rot = 0x7f1d1d;
    const rags = 0x2e2926;
    addVoxelBox(body, 0.2, 0.52, 0.22, -0.18, 0.26, 0, rags);
    addVoxelBox(body, 0.2, 0.52, 0.22, 0.18, 0.26, 0, rags);
    addVoxelBox(body, 0.62, 0.62, 0.4, 0, 0.82, 0.04, rags);
    addVoxelBox(body, 0.32, 0.26, 0.42, 0.1, 0.88, 0.06, rot);
    addVoxelBox(body, 0.46, 0.44, 0.44, 0, 1.32, 0.14, flesh);
    addVoxelBox(body, 0.1, 0.08, 0.08, -0.12, 1.36, 0.36, 0xef4444, 0xef4444, 1.9);
    addVoxelBox(body, 0.1, 0.08, 0.08, 0.12, 1.36, 0.36, 0xef4444, 0xef4444, 1.9);
    weaponArm.position.set(0, 0.96, 0.14);
    addVoxelBox(weaponArm, 0.18, 0.18, 0.58, -0.38, 0, 0.22, flesh);
    addVoxelBox(weaponArm, 0.18, 0.18, 0.58, 0.38, -0.04, 0.22, flesh);
  } else if (kind === 'cultist') {
    const robe = 0x321c44;
    const trim = 0x9333ea;
    addVoxelBox(body, 0.64, 0.86, 0.56, 0, 0.44, 0, robe);
    addVoxelBox(body, 0.54, 0.38, 0.48, 0, 1.02, 0, robe);
    addVoxelBox(body, 0.5, 0.46, 0.48, 0, 1.4, 0.04, robe);
    addVoxelBox(body, 0.14, 0.24, 0.14, -0.18, 1.72, 0.04, robe);
    addVoxelBox(body, 0.14, 0.24, 0.14, 0.18, 1.72, 0.04, robe);
    addVoxelBox(body, 0.34, 0.26, 0.1, 0, 1.36, 0.26, 0x09040d);
    addVoxelBox(body, 0.09, 0.06, 0.08, -0.1, 1.38, 0.3, 0xfacc15, 0xfacc15, 1.8);
    addVoxelBox(body, 0.09, 0.06, 0.08, 0.1, 1.38, 0.3, 0xfacc15, 0xfacc15, 1.8);
    weaponArm.position.set(0.44, 0.95, 0.22);
    addVoxelBox(weaponArm, 0.1, 1.45, 0.1, 0, -0.15, 0, 0x44403c);
    addVoxelBox(weaponArm, 0.26, 0.26, 0.26, 0, 0.62, 0, trim, 0xd946ef, 2.0);
  } else if (kind === 'spider') {
    const chitin = 0x26222c;
    const toxic = 0x4ade80;
    addVoxelBox(body, 0.64, 0.36, 0.58, 0, 0.4, 0.22, chitin);
    addVoxelBox(body, 0.84, 0.56, 0.88, 0, 0.56, -0.46, 0x1e2b20);
    addVoxelBox(body, 0.52, 0.26, 0.56, 0, 0.82, -0.46, toxic, toxic, 1.6);
    addVoxelBox(body, 0.08, 0.08, 0.08, -0.16, 0.46, 0.52, 0xef4444, 0xef4444, 1.8);
    addVoxelBox(body, 0.08, 0.08, 0.08, 0.16, 0.46, 0.52, 0xef4444, 0xef4444, 1.8);
    addVoxelBox(body, 0.06, 0.06, 0.08, -0.06, 0.5, 0.52, 0xfacc15, 0xfacc15, 1.8);
    addVoxelBox(body, 0.06, 0.06, 0.08, 0.06, 0.5, 0.52, 0xfacc15, 0xfacc15, 1.8);
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 4; i++) {
        const lz = 0.35 - i * 0.26;
        addVoxelBox(body, 0.58, 0.1, 0.1, side * 0.52, 0.42, lz, chitin);
        addVoxelBox(body, 0.1, 0.44, 0.1, side * 0.78, 0.22, lz, 0x3b3545);
      }
    }
  } else if (kind === 'golem') {
    const stone = 0x57534e;
    const bone = 0xd6d3d1;
    const core = 0xf97316;
    addVoxelBox(body, 0.42, 0.78, 0.42, -0.38, 0.39, 0, stone);
    addVoxelBox(body, 0.42, 0.78, 0.42, 0.38, 0.39, 0, stone);
    addVoxelBox(body, 1.25, 1.05, 0.84, 0, 1.24, 0, stone);
    addVoxelBox(body, 0.52, 0.46, 0.88, 0, 1.24, 0.04, core, core, 1.7);
    addVoxelBox(body, 1.38, 0.18, 0.9, 0, 1.56, 0, bone);
    addVoxelBox(body, 0.56, 0.56, 0.56, -0.86, 1.52, 0.04, bone);
    addVoxelBox(body, 0.56, 0.56, 0.56, 0.86, 1.52, 0.04, bone);
    addVoxelBox(body, 0.64, 0.58, 0.62, 0, 2.02, 0.14, bone);
    addVoxelBox(body, 0.16, 0.1, 0.08, -0.16, 2.04, 0.46, core, core, 2.2);
    addVoxelBox(body, 0.16, 0.1, 0.08, 0.16, 2.04, 0.46, core, core, 2.2);
    addVoxelBox(body, 0.38, 0.88, 0.38, -0.88, 0.88, 0.14, stone);
    weaponArm.position.set(0.88, 1.32, 0.14);
    addVoxelBox(weaponArm, 0.38, 0.88, 0.38, 0, -0.44, 0.1, stone);
    addVoxelBox(weaponArm, 0.44, 0.44, 1.2, 0.02, -0.7, 0.62, bone);
  } else if (kind === 'voidling') {
    const obs = 0x1c1428;
    const voidGlow = 0xd946ef;
    const crystal = 0xf43f5e;
    addVoxelBox(body, 0.76, 1.05, 0.62, 0, 0.92, 0, obs);
    addVoxelBox(body, 0.24, 0.58, 0.66, 0, 0.96, 0.04, voidGlow, voidGlow, 1.9);
    for (let i = -1; i <= 1; i++) {
      addVoxelBox(body, 0.16, 0.56, 0.16, i * 0.28, 0.28, i * 0.12, 0x3b1754);
    }
    addVoxelBox(body, 0.58, 0.52, 0.56, 0, 1.66, 0.06, obs);
    addVoxelBox(body, 0.16, 0.44, 0.16, -0.34, 1.94, 0, crystal, crystal, 1.7);
    addVoxelBox(body, 0.16, 0.44, 0.16, 0.34, 1.94, 0, crystal, crystal, 1.7);
    addVoxelBox(body, 0.34, 0.12, 0.1, 0, 1.68, 0.34, voidGlow, voidGlow, 2.2);
  } else if (kind === 'boss_malakai') {
    const cloak = 0x1a0e26;
    const crimson = 0x7f1d1d;
    const gold = 0xeab308;
    const necro = 0xe879f9;
    addVoxelBox(body, 1.35, 1.65, 1.1, 0, 0.85, 0, cloak);
    addVoxelBox(body, 1.48, 0.42, 1.2, 0, 1.56, 0, crimson);
    addVoxelBox(body, 0.75, 0.65, 1.15, 0, 1.05, 0.05, 0xd6d3d1);
    addVoxelBox(body, 0.92, 0.82, 0.86, 0, 2.15, 0.08, 0x27272a);
    addVoxelBox(body, 0.24, 0.48, 0.22, -0.34, 2.75, 0.06, 0x27272a);
    addVoxelBox(body, 0.24, 0.48, 0.22, 0.34, 2.75, 0.06, 0x27272a);
    addVoxelBox(body, 0.58, 0.26, 0.58, 0, 2.68, 0.08, gold, gold, 0.8, 0.3, 0.8);
    addVoxelBox(body, 0.16, 0.34, 0.16, 0, 2.94, 0.08, gold, gold, 1.1, 0.3, 0.8);
    addVoxelBox(body, 0.2, 0.1, 0.1, -0.22, 2.18, 0.52, necro, necro, 2.4);
    addVoxelBox(body, 0.2, 0.1, 0.1, 0.22, 2.18, 0.52, necro, necro, 2.4);
    weaponArm.position.set(0.98, 1.55, 0.35);
    addVoxelBox(weaponArm, 0.18, 2.6, 0.18, 0, -0.2, 0, 0x451a03);
    addVoxelBox(weaponArm, 0.54, 0.54, 0.54, 0, 1.25, 0, necro, necro, 2.2);
  } else if (kind === 'boss_gorgath') {
    const bark = 0x283622;
    const blight = 0x22c55e;
    const violet = 0xc026d3;
    addVoxelBox(body, 1.65, 1.55, 1.35, 0, 1.1, 0, bark);
    addVoxelBox(body, 1.05, 0.72, 1.42, 0, 1.15, 0.04, blight, blight, 1.7);
    addVoxelBox(body, 0.5, 0.95, 0.5, -0.58, 0.48, 0, 0x1c2418);
    addVoxelBox(body, 0.5, 0.95, 0.5, 0.58, 0.48, 0, 0x1c2418);
    addVoxelBox(body, 0.72, 0.72, 0.72, -1.08, 1.78, 0, bark);
    addVoxelBox(body, 0.72, 0.72, 0.72, 1.08, 1.78, 0, bark);
    addVoxelBox(body, 0.44, 0.44, 0.44, -1.12, 2.18, 0, blight, blight, 2.0);
    addVoxelBox(body, 0.44, 0.44, 0.44, 1.12, 2.18, 0, violet, violet, 2.0);
    addVoxelBox(body, 0.95, 0.85, 0.88, 0, 2.25, 0.16, 0x3f4e36);
    addVoxelBox(body, 0.24, 0.14, 0.12, -0.22, 2.3, 0.62, violet, violet, 2.4);
    addVoxelBox(body, 0.24, 0.14, 0.12, 0.22, 2.3, 0.62, violet, violet, 2.4);
  } else {
    const obs = 0x140d1e;
    const crimson = 0xf43f5e;
    const voidPurple = 0xa855f7;
    addVoxelBox(body, 1.48, 1.85, 1.2, 0, 1.28, 0, obs);
    addVoxelBox(body, 0.54, 1.15, 1.26, 0, 1.32, 0.05, voidPurple, voidPurple, 2.1);
    for (let s = -1; s <= 1; s += 2) {
      addVoxelBox(body, 0.34, 1.25, 0.34, s * 1.12, 1.95, -0.18, crimson, crimson, 1.9);
      addVoxelBox(body, 0.26, 0.95, 0.26, s * 1.48, 1.65, -0.32, voidPurple, voidPurple, 1.8);
      addVoxelBox(body, 0.24, 0.95, 0.24, s * 0.72, 0.48, 0.24, 0x2e1065);
    }
    addVoxelBox(body, 0.92, 0.84, 0.84, 0, 2.52, 0.1, obs);
    addVoxelBox(body, 0.56, 0.18, 0.14, 0, 2.56, 0.54, crimson, crimson, 2.4);
    addVoxelBox(body, 0.28, 0.62, 0.28, 0, 3.12, 0.08, crimson, crimson, 2.2);
  }

  if (rarity === 'magic' || rarity === 'rare') {
    const auraColor = rarity === 'rare' ? 0xfacc15 : 0x60a5fa;
    const ringGeo = new THREE.RingGeometry(0.75 * scale, 0.96 * scale, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color: auraColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    root.add(ring);
  }

  const flashMat = getVoxelMaterial(0xffffff, 0xffffff, 1.3);
  const savedMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  let flashingState = false;

  const setHitFlash = (flashing: boolean) => {
    if (flashing === flashingState) return;
    flashingState = flashing;
    body.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (flashing) {
          savedMats.set(obj, obj.material);
          obj.material = flashMat;
        } else {
          const orig = savedMats.get(obj);
          if (orig) obj.material = orig;
        }
      }
    });
    if (!flashing) savedMats.clear();
  };

  // Swap with custom public/models/<kind>.glb if available (inherits rarity scale, aura ring, shadows & hit-flash!)
  let glbAnimator: GlbAnimator | null = null;
  trySwapWithGlb(kind, body, 1.0, [], ({ object, animations }) => {
    glbAnimator = new GlbAnimator(object, animations);
  });

  const updateGlbAnim = (input: GlbAnimInput): boolean => {
    if (!glbAnimator) return false;
    glbAnimator.update(input);
    return true;
  };

  return { root, body, weaponArm, setHitFlash, updateGlbAnim };
}

export function createLootBeamMesh(rarity: Rarity, isChaosOrb = false, customColorHex?: number): THREE.Group {
  const group = new THREE.Group();
  const color = customColorHex ?? (isChaosOrb ? 0xf59e0b : RARITY_META[rarity].beamHex);

  const itemMesh = new THREE.Group();
  itemMesh.name = 'loot_spin';
  if (customColorHex) {
    // Faceted glowing Support Gem!
    addVoxelBox(itemMesh, 0.28, 0.38, 0.28, 0, 0.42, 0, color, color, 1.6, 0.2, 0.4);
    addVoxelBox(itemMesh, 0.36, 0.16, 0.16, 0, 0.42, 0, 0xffffff, color, 1.8);
  } else if (isChaosOrb) {
    addVoxelBox(itemMesh, 0.3, 0.3, 0.3, 0, 0.38, 0, 0xf59e0b, 0xf59e0b, 1.4);
    addVoxelBox(itemMesh, 0.18, 0.18, 0.34, 0, 0.38, 0, 0xfef08a, 0xfef08a, 1.7);
  } else {
    addVoxelBox(itemMesh, 0.28, 0.28, 0.28, 0, 0.36, 0, color, color, 1.0);
    addVoxelBox(itemMesh, 0.36, 0.1, 0.1, 0, 0.36, 0, 0xffffff, color, 1.2);
  }
  group.add(itemMesh);

  // Sleek translucent additive light pillar (refined like PoE/Diablo!)
  const beamHeight = customColorHex
    ? 4.2
    : isChaosOrb
      ? 4.0
      : rarity === 'unique'
        ? 5.8
        : rarity === 'rare'
          ? 3.8
          : rarity === 'magic'
            ? 2.4
            : 1.4;
  const beamRadius = rarity === 'unique' ? 0.12 : rarity === 'rare' || customColorHex ? 0.08 : 0.05;
  const beamGeo = new THREE.CylinderGeometry(beamRadius * 0.25, beamRadius, beamHeight, 8, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: rarity === 'unique' || customColorHex ? 0.38 : rarity === 'rare' ? 0.28 : rarity === 'magic' ? 0.18 : 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.y = beamHeight / 2;
  group.add(beam);

  return group;
}

export function createStrongboxMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  // Ornate locked iron-and-gold chest with weathered wood planks
  addTexturedBox(g, 1.35, 0.72, 0.92, 0, 0.36, 0, pm.darkWood);
  addTexturedBox(g, 1.42, 0.26, 0.98, 0, 0.82, 0, pm.woodPlank);
  addVoxelBox(g, 1.44, 0.14, 1.0, 0, 0.68, 0, 0xeab308, 0xd97706, 0.6, 0.3, 0.8);
  addVoxelBox(g, 0.26, 0.3, 0.14, 0, 0.62, 0.48, 0xfacc15, 0xf59e0b, 1.5);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.25, 24),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
  );
  ring.name = 'aura_ring';
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  g.add(ring);
  trySwapWithGlb('strongbox', g, 1.0, ['aura_ring']);
  return g;
}

export function createBreachMesh(): THREE.Group {
  const g = new THREE.Group();
  // Eldritch clasped hand / crystal rift
  addVoxelBox(g, 0.42, 1.4, 0.42, 0, 0.7, 0, 0x3b0764, 0xa855f7, 1.6);
  addVoxelBox(g, 0.18, 0.8, 0.18, -0.32, 1.25, 0.1, 0xc026d3, 0xd946ef, 2.0);
  addVoxelBox(g, 0.18, 0.95, 0.18, 0.3, 1.32, -0.08, 0xc026d3, 0xd946ef, 2.0);
  addVoxelBox(g, 0.22, 1.15, 0.22, 0, 1.48, 0, 0xf43f5e, 0xf43f5e, 2.2);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.35, 28),
    new THREE.MeshBasicMaterial({ color: 0xd946ef, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  g.add(ring);
  return g;
}

export function createNpcBlacksmithMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  // Iron anvil & castle-brick glowing forge hearth
  addTexturedBox(g, 1.1, 0.55, 0.65, 1.25, 0.28, 0.2, pm.ironMetal);
  addTexturedBox(g, 1.35, 0.2, 0.52, 1.25, 0.64, 0.2, pm.ironMetal);
  addTexturedBox(g, 0.92, 0.88, 0.92, -1.25, 0.44, -0.4, pm.brickAccent);
  addVoxelBox(g, 0.6, 0.25, 0.6, -1.25, 0.92, -0.4, 0xf97316, 0xf97316, 2.0);
  // Forge-Toutou (Wise Blacksmith Corgi wearing leather apron & smith goggles!)
  addVoxelBox(g, 0.74, 0.58, 0.96, 0, 0.56, 0, 0xc26520);
  addVoxelBox(g, 0.78, 0.44, 0.55, 0, 0.52, 0.14, 0x451a03); // leather apron
  addVoxelBox(g, 0.64, 0.52, 0.54, 0, 1.02, 0.46, 0xc26520);
  addVoxelBox(g, 0.38, 0.24, 0.28, 0, 0.92, 0.72, 0xfef3c7);
  addVoxelBox(g, 0.18, 0.3, 0.14, -0.22, 1.38, 0.44, 0xc26520);
  addVoxelBox(g, 0.18, 0.3, 0.14, 0.22, 1.38, 0.44, 0xc26520);
  addVoxelBox(g, 0.58, 0.14, 0.16, 0, 1.16, 0.7, 0xfacc15, 0xf59e0b, 0.9); // brass goggles
  trySwapWithGlb('npc_blacksmith', g, 1.0, [], ({ object, animations }) => {
    g.userData.glbAnimator = new GlbAnimator(object, animations);
  });
  return g;
}

export function createMapDeviceMesh(isHideout: boolean): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  const glowCol = isHideout ? 0xa855f7 : 0x38bdf8;
  // Stepped carved stone Atlas dais
  addTexturedBox(g, 2.8, 0.32, 2.8, 0, 0.16, 0, isHideout ? pm.darkStone : pm.carvedStone);
  addTexturedBox(g, 2.1, 0.28, 2.1, 0, 0.42, 0, pm.carvedStone);
  // 4 floating rune pylons
  const corners = [
    [-1.15, -1.15],
    [1.15, -1.15],
    [-1.15, 1.15],
    [1.15, 1.15],
  ];
  for (const [cx, cz] of corners) {
    addTexturedBox(g, 0.34, 1.5, 0.34, cx, 0.9, cz, pm.darkStone);
    addVoxelBox(g, 0.26, 0.34, 0.26, cx, 1.85, cz, glowCol, glowCol, 2.0);
  }
  // Swirling central Atlas Core
  const core = addVoxelBox(g, 0.65, 0.65, 0.65, 0, 1.55, 0, glowCol, glowCol, 2.2);
  core.name = 'map_device_core';
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.45, 1.85, 32),
    new THREE.MeshBasicMaterial({ color: glowCol, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  g.add(ring);
  return g;
}

export function createCampfireMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    addTexturedBox(g, 0.44, 0.28, 0.44, Math.cos(a) * 0.85, 0.14, Math.sin(a) * 0.85, pm.carvedStone);
  }
  addTexturedBox(g, 1.1, 0.22, 0.24, 0, 0.16, 0, pm.darkWood);
  addTexturedBox(g, 0.24, 0.22, 1.1, 0, 0.2, 0, pm.darkWood);
  const f1 = addVoxelBox(g, 0.44, 0.64, 0.44, 0, 0.52, 0, 0xea580c, 0xea580c, 1.3);
  f1.name = 'campfire_flame';
  addVoxelBox(g, 0.24, 0.82, 0.24, 0, 0.66, 0, 0xffb347, 0xf59e0b, 1.55);
  return g;
}

/** Gothic stone archway with Poly Haven carved blocks & iron portcullis teeth */
export function createGothicArchwayMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  // Twin stepped carved stone pillars
  addTexturedBox(g, 0.88, 0.45, 0.98, -2.2, 0.22, 0, pm.darkStone);
  addTexturedBox(g, 0.88, 0.45, 0.98, 2.2, 0.22, 0, pm.darkStone);
  addTexturedBox(g, 0.68, 2.9, 0.78, -2.2, 1.8, 0, pm.carvedStone);
  addTexturedBox(g, 0.68, 2.9, 0.78, 2.2, 1.8, 0, pm.carvedStone);
  // Stepped gothic arch lintel
  addTexturedBox(g, 1.12, 0.55, 0.88, -1.65, 3.45, 0, pm.carvedStone);
  addTexturedBox(g, 1.12, 0.55, 0.88, 1.65, 3.45, 0, pm.carvedStone);
  addTexturedBox(g, 2.95, 0.62, 0.92, 0, 3.85, 0, pm.darkStone);
  // Keystone & hanging iron portcullis bars
  addTexturedBox(g, 0.58, 0.74, 1.0, 0, 3.9, 0, pm.carvedStone);
  for (let x = -1.2; x <= 1.21; x += 0.6) {
    addTexturedBox(g, 0.1, 0.72, 0.1, x, 3.25, 0, pm.ironMetal);
  }
  return g;
}

/** Scattered stone rubble & cracked masonry debris with Poly Haven rock PBR */
export function createRubblePileMesh(isMossy = false): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  const mainMat = isMossy ? pm.mossyStone : pm.carvedStone;
  addTexturedBox(g, 0.48, 0.22, 0.42, -0.3, 0.11, 0.15, mainMat);
  addTexturedBox(g, 0.34, 0.18, 0.36, 0.25, 0.09, -0.18, mainMat);
  addTexturedBox(g, 0.26, 0.14, 0.24, 0.05, 0.24, 0.04, pm.darkStone);
  addTexturedBox(g, 0.22, 0.12, 0.28, -0.52, 0.06, -0.25, pm.darkStone);
  return g;
}

/** Scattered dungeon bones, ribcage & fallen skull */
export function createBonePileMesh(): THREE.Group {
  const g = new THREE.Group();
  const bone = 0xe7e0d0;
  const shade = 0xb5ae9e;
  addVoxelBox(g, 0.32, 0.28, 0.32, 0.22, 0.14, 0.12, bone);
  addVoxelBox(g, 0.08, 0.08, 0.06, 0.16, 0.16, 0.28, 0x110e14);
  addVoxelBox(g, 0.08, 0.08, 0.06, 0.28, 0.16, 0.28, 0x110e14);
  const b1 = addVoxelBox(g, 0.62, 0.1, 0.12, -0.22, 0.05, -0.14, shade);
  b1.rotation.y = 0.55;
  const b2 = addVoxelBox(g, 0.54, 0.1, 0.11, -0.1, 0.09, 0.26, bone);
  b2.rotation.y = -0.7;
  addVoxelBox(g, 0.36, 0.08, 0.24, -0.35, 0.06, 0.1, shade);
  return g;
}

/** Iron-banded wooden barrel cluster using Poly Haven weathered planks */
export function createBarrelClusterMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  const makeBarrel = (bx: number, bz: number, h: number) => {
    addTexturedBox(g, 0.62, h, 0.62, bx, h / 2, bz, pm.woodPlank);
    addTexturedBox(g, 0.66, 0.1, 0.66, bx, h * 0.25, bz, pm.ironMetal);
    addTexturedBox(g, 0.66, 0.1, 0.66, bx, h * 0.78, bz, pm.ironMetal);
  };
  makeBarrel(-0.32, 0, 0.88);
  makeBarrel(0.36, 0.22, 0.76);
  return g;
}

/** Carved Abyssal Obsidian Monolith with chipped sub-voxel crown, glowing runes & base crystal shards */
export function createObsidianMonolithMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  // Stepped wide plinth
  addTexturedBox(g, 1.62, 0.34, 1.62, 0, 0.17, 0, pm.darkStone);
  addTexturedBox(g, 1.32, 0.3, 1.32, 0, 0.48, 0, pm.darkStone);
  // Central basalt column
  addTexturedBox(g, 0.98, 2.75, 0.98, 0, 1.98, 0, pm.darkStone);
  // Chipped asymmetric sub-voxel crown (missing corner notches like zoomed reference!)
  addTexturedBox(g, 0.72, 0.36, 0.98, -0.13, 3.48, 0, pm.darkStone);
  addTexturedBox(g, 0.42, 0.24, 0.62, 0.26, 3.42, -0.18, pm.darkStone);
  addTexturedBox(g, 0.24, 0.22, 0.24, -0.34, 3.74, 0.28, pm.darkStone);
  // Glowing vertical rune glyphs on all sides
  addVoxelBox(g, 0.16, 1.6, 1.03, 0, 1.95, 0, 0xf43f5e, 0xf43f5e, 2.0);
  addVoxelBox(g, 1.03, 0.16, 0.16, 0, 2.35, 0, 0xd946ef, 0xd946ef, 2.0);
  addVoxelBox(g, 1.03, 0.16, 0.16, 0, 1.55, 0, 0xf97316, 0xf97316, 2.0);
  // Tiny glowing red crystal nubs at base
  addVoxelBox(g, 0.2, 0.38, 0.2, -0.92, 0.19, 0.42, 0xf43f5e, 0xe11d48, 2.2, 0.18, 0.2);
  addVoxelBox(g, 0.14, 0.24, 0.14, -0.74, 0.12, 0.68, 0xfb7185, 0xf43f5e, 2.2, 0.18, 0.2);
  return g;
}

/** Chiseled ruined dungeon pillar with chipped sub-voxel corners & fallen base rubble */
export function createChiseledPillarMesh(isMossy: boolean, isAbyss: boolean): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  const mainMat = isMossy ? pm.mossyStone : isAbyss ? pm.darkStone : pm.carvedStone;
  // Stepped wide stone plinth
  addTexturedBox(g, 1.66, 0.34, 1.66, 0, 0.17, 0, pm.darkStone);
  addTexturedBox(g, 1.38, 0.28, 1.38, 0, 0.48, 0, mainMat);
  // Carved column shaft with recessed relief bands
  addTexturedBox(g, 1.12, 2.35, 1.12, 0, 1.78, 0, mainMat);
  addTexturedBox(g, 1.24, 0.22, 1.24, 0, 1.12, 0, pm.darkStone);
  addTexturedBox(g, 1.24, 0.22, 1.24, 0, 2.52, 0, pm.darkStone);
  // Chipped eroded voxel capital (asymmetric sub-voxels missing corner chunks!)
  addTexturedBox(g, 1.38, 0.26, 1.1, 0, 3.08, -0.14, mainMat);
  addTexturedBox(g, 0.96, 0.26, 0.34, -0.2, 3.08, 0.52, mainMat);
  addTexturedBox(g, 0.54, 0.22, 0.54, -0.34, 3.3, -0.3, pm.darkStone);
  addTexturedBox(g, 0.38, 0.18, 0.42, 0.36, 3.28, -0.22, mainMat);
  // Small fallen masonry chunks around base
  addTexturedBox(g, 0.34, 0.18, 0.32, 0.92, 0.09, 0.56, mainMat);
  addTexturedBox(g, 0.24, 0.14, 0.26, -0.88, 0.07, 0.72, pm.darkStone);
  // Warm amber rune sconce
  addVoxelBox(g, 0.22, 0.28, 1.18, 0, 1.85, 0, 0xf59e0b, 0xd97706, 1.45);
  trySwapWithGlb('pillar_crypt', g, 1.0);
  return g;
}

/** Sculpted Gothic Crypt Sarcophagus with stepped plinth, beveled lid & carved cross */
export function createSarcophagusMesh(isMossy: boolean): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  const mainMat = isMossy ? pm.mossyStone : pm.carvedStone;
  // Stepped base plinth
  addTexturedBox(g, 1.54, 0.22, 2.38, 0, 0.11, 0, pm.darkStone);
  // Main stone coffin body
  addTexturedBox(g, 1.26, 0.68, 2.08, 0, 0.54, 0, mainMat);
  // Beveled overhanging stone lid (slightly ajar/chipped feel)
  addTexturedBox(g, 1.42, 0.2, 2.24, 0, 0.96, 0, pm.carvedStone);
  addTexturedBox(g, 1.08, 0.12, 1.88, 0, 1.1, 0, mainMat);
  // Carved gothic relief cross on top
  addTexturedBox(g, 0.18, 0.1, 1.15, 0, 1.2, 0.05, pm.darkStone);
  addTexturedBox(g, 0.68, 0.1, 0.18, 0, 1.2, -0.22, pm.darkStone);
  // Broken rubble chip beside base
  addTexturedBox(g, 0.3, 0.14, 0.28, 0.88, 0.07, 0.65, mainMat);
  trySwapWithGlb('sarcophagus', g, 1.0);
  return g;
}

const CRYSTAL_SHAFT_GEO = new THREE.CylinderGeometry(0.18, 0.34, 1.0, 6);
const CRYSTAL_TIP_GEO = new THREE.ConeGeometry(0.18, 0.42, 6);
const CRYSTAL_BASE_GEO = new THREE.OctahedronGeometry(0.24, 0);

/** Dramatic faceted crimson/magenta Abyssal Crystal Spire Cluster (inspired by e170c0e0!) */
export function createAbyssalCrystalClusterMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();

  // Jagged dark obsidian rock outcrop base
  addTexturedBox(g, 1.55, 0.32, 1.45, 0, 0.16, 0, pm.darkStone);
  addTexturedBox(g, 1.05, 0.26, 1.05, 0.12, 0.38, -0.08, pm.darkStone);

  const makeSpire = (
    x: number,
    z: number,
    scaleR: number,
    height: number,
    rotX: number,
    rotZ: number,
    colorHex: number,
    emissiveHex: number
  ) => {
    const mat = getVoxelMaterial(colorHex, emissiveHex, 1.75, 0.14, 0.22);
    const spire = new THREE.Group();
    spire.position.set(x, 0.24, z);
    spire.rotation.set(rotX, Math.random() * Math.PI, rotZ);

    const shaft = new THREE.Mesh(CRYSTAL_SHAFT_GEO, mat);
    shaft.scale.set(scaleR, height, scaleR);
    shaft.position.y = height * 0.5;
    shaft.castShadow = true;
    spire.add(shaft);

    const tip = new THREE.Mesh(CRYSTAL_TIP_GEO, mat);
    tip.scale.set(scaleR, scaleR * 1.35, scaleR);
    tip.position.y = height + scaleR * 0.28;
    tip.castShadow = true;
    spire.add(tip);

    g.add(spire);
  };

  makeSpire(0, 0, 1.05, 2.35, 0.06, -0.08, 0xfb7185, 0xe11d48);
  makeSpire(-0.52, 0.22, 0.8, 1.75, 0.22, 0.32, 0xf43f5e, 0xbe123c);
  makeSpire(0.56, -0.18, 0.72, 1.55, -0.18, -0.34, 0xe879f9, 0xc026d3);
  makeSpire(0.28, 0.48, 0.56, 1.15, 0.36, -0.18, 0xfda4af, 0xf43f5e);
  makeSpire(-0.36, -0.46, 0.52, 1.05, -0.3, 0.24, 0xd946ef, 0xa21caf);

  // Tiny faceted glowing micro-crystals scattered around the base
  const shardMat = getVoxelMaterial(0xfda4af, 0xf43f5e, 2.2, 0.14, 0.2);
  const shards: Array<[number, number, number]> = [
    [-0.85, 0.52, 0.85],
    [0.78, 0.62, 0.68],
    [-0.2, 0.88, 0.6],
  ];
  for (const [sx, sz, sc] of shards) {
    const m = new THREE.Mesh(CRYSTAL_BASE_GEO, shardMat);
    m.position.set(sx, 0.18 * sc, sz);
    m.scale.setScalar(sc);
    g.add(m);
  }
  trySwapWithGlb('crystal_abyss', g, 1.0);
  return g;
}

/** Weathered Wetlands Wooden Shack with corner timbers & stepped mossy roof (inspired by bc267406!) */
export function createWetlandsHutMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  // Stone foundation pad
  addTexturedBox(g, 2.75, 0.24, 2.45, 0, 0.12, 0, pm.mossyStone);
  // Plank cabin walls
  addTexturedBox(g, 2.5, 1.7, 2.2, 0, 1.05, 0, pm.woodPlank);
  // Corner timber posts
  const corners: Array<[number, number]> = [
    [-1.25, -1.1],
    [1.25, -1.1],
    [-1.25, 1.1],
    [1.25, 1.1],
  ];
  for (const [cx, cz] of corners) {
    addTexturedBox(g, 0.24, 1.92, 0.24, cx, 1.08, cz, pm.darkWood);
  }
  // Recessed dark doorway + timber lintel
  addVoxelBox(g, 0.82, 1.28, 0.18, 0, 0.82, 1.12, 0x0c0907);
  addTexturedBox(g, 1.08, 0.18, 0.26, 0, 1.5, 1.14, pm.darkWood);
  // Stepped shingled roof with weathered gap / rafters
  addTexturedBox(g, 2.95, 0.36, 2.65, 0, 2.04, 0, pm.darkWood);
  addTexturedBox(g, 2.35, 0.36, 2.2, 0, 2.38, 0, pm.mossyStone);
  addTexturedBox(g, 1.65, 0.34, 1.75, -0.15, 2.72, 0, pm.darkWood);
  addTexturedBox(g, 0.85, 0.26, 1.35, -0.1, 2.98, 0, pm.darkWood);
  trySwapWithGlb('hut_wetlands', g, 1.0);
  return g;
}

/** Gnarled crooked dead Swamp Tree with root buttresses & hanging moss (inspired by bc267406!) */
export function createGnarledTreeMesh(): THREE.Group {
  const g = new THREE.Group();
  const pm = getSharedPropMaterials();
  // Flaring root buttresses
  addTexturedBox(g, 1.25, 0.32, 0.42, 0, 0.16, 0, pm.darkWood);
  addTexturedBox(g, 0.42, 0.32, 1.25, 0, 0.16, 0, pm.darkWood);
  // Crooked stepped trunk
  addTexturedBox(g, 0.62, 1.25, 0.62, 0, 0.78, 0, pm.darkWood);
  addTexturedBox(g, 0.5, 1.15, 0.5, 0.12, 1.85, -0.08, pm.darkWood);
  addTexturedBox(g, 0.36, 0.9, 0.36, -0.04, 2.75, 0.04, pm.darkWood);
  // Jagged gnarled branches
  addTexturedBox(g, 1.45, 0.24, 0.24, 0.72, 2.25, 0, pm.darkWood);
  addTexturedBox(g, 0.22, 0.85, 0.22, 1.32, 2.62, 0, pm.darkWood);
  addTexturedBox(g, 0.24, 0.24, 1.35, -0.15, 2.45, 0.62, pm.darkWood);
  addTexturedBox(g, 0.2, 0.72, 0.2, -0.15, 2.82, 1.18, pm.darkWood);
  addTexturedBox(g, 1.1, 0.2, 0.2, -0.58, 2.85, -0.22, pm.darkWood);
  // Hanging swamp moss tendrils
  addVoxelBox(g, 0.14, 0.65, 0.14, 1.05, 1.85, 0.05, 0x3b4d2b);
  addVoxelBox(g, 0.14, 0.55, 0.14, -0.15, 2.05, 0.92, 0x344626);
  addVoxelBox(g, 0.12, 0.5, 0.12, -0.82, 2.52, -0.22, 0x3b4d2b);
  trySwapWithGlb('tree_wetlands', g, 1.0);
  return g;
}



