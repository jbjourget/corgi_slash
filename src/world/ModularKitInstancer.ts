import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BiomeId } from '../types';
import { TileType, type GeneratedDungeon } from './DungeonGenerator';

type KitKey =
  | 'kit_slab_1'
  | 'kit_slab_2'
  | 'kit_slab_3'
  | 'kit_rubble_1'
  | 'kit_rubble_2'
  | 'kit_wall_crown'
  | 'kit_wall_buttress'
  | 'kit_bones_filler';

interface KitAsset {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  color: THREE.Color;
}

const BASE_MODEL_URL = `${import.meta.env.BASE_URL}models/`;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

const kitCache = new Map<KitKey, Promise<KitAsset | null>>();

function loadKitAsset(key: KitKey): Promise<KitAsset | null> {
  const existing = kitCache.get(key);
  if (existing) return existing;

  const url = `${BASE_MODEL_URL}${key}.glb`;
  const promise = new Promise<KitAsset | null>((resolve) => {
    loader.load(
      url,
      (gltf) => {
        let foundMesh: THREE.Mesh | null = null;
        gltf.scene.traverse((obj) => {
          if (!foundMesh && obj instanceof THREE.Mesh && obj.geometry) {
            foundMesh = obj;
          }
        });
        if (!foundMesh) {
          resolve(null);
          return;
        }
        const mesh = foundMesh as THREE.Mesh;
        const geo = mesh.geometry.clone();
        // Bake any node transform into geometry so InstancedMesh matrices are clean world-space
        mesh.updateMatrixWorld(true);
        geo.applyMatrix4(mesh.matrixWorld);

        const mat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          flatShading: true,
          roughness: 0.88,
          metalness: 0.05,
        });
        resolve({ geometry: geo, material: mat });
      },
      undefined,
      (err) => {
        console.warn(`[ModularKitInstancer] Failed to load ${url}:`, err);
        resolve(null);
      }
    );
  });

  kitCache.set(key, promise);
  return promise;
}

function hash2(gx: number, gz: number, salt = 0): number {
  let h = Math.imul(gx * 374761393 + gz * 668265263 + salt * 1442695041, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function getWallHeightAt(gx: number, gz: number): number {
  const hash = ((gx * 37 + gz * 19) ^ (gx * 7)) & 7;
  return 2.05 + (hash % 4) * 0.42;
}

const BIOME_PALETTES: Record<BiomeId, number[]> = {
  crypt: [0x6e7584, 0x7a8090, 0x626774, 0x76706a, 0x67707a],
  wetlands: [0x636c5e, 0x717866, 0x566150, 0x6b6859, 0x5c6d4f],
  abyss: [0x5c5260, 0x6a5e6e, 0x4f4653, 0x6c585a, 0x594a52],
  camp: [0x907e6a, 0x9e8a74, 0x80705e, 0x8a7d70],
};

function pickBiomeStoneColor(biome: BiomeId, gx: number, gz: number, salt: number, warmBoost = 0): THREE.Color {
  const pal = BIOME_PALETTES[biome];
  const idx = Math.floor(hash2(gx, gz, salt) * pal.length) % pal.length;
  const col = new THREE.Color(pal[idx]);
  const v = 0.86 + hash2(gx, gz, salt + 7) * 0.24;
  col.multiplyScalar(v);
  if (warmBoost > 0) {
    col.r = Math.min(1.25, col.r + warmBoost * 0.32);
    col.g = Math.min(1.0, col.g + warmBoost * 0.1);
  }
  return col;
}

/**
 * Populates a GeneratedDungeon with thousands of real 3D sculpted Blender voxel slabs,
 * wall-base rubble, ruined wall crowns, buttresses, submerged underwater stones & fallen skeletons
 * using only 8 InstancedMesh draw calls!
 */
export function populateModularDungeonKit(
  dungeon: GeneratedDungeon,
  parentGroup: THREE.Group,
  isStillCurrent: () => boolean
): void {
  const keys: KitKey[] = [
    'kit_slab_1',
    'kit_slab_2',
    'kit_slab_3',
    'kit_rubble_1',
    'kit_rubble_2',
    'kit_wall_crown',
    'kit_wall_buttress',
    'kit_bones_filler',
  ];

  Promise.all(keys.map((k) => loadKitAsset(k))).then((assets) => {
    if (!isStillCurrent()) return;

    const assetMap = new Map<KitKey, KitAsset>();
    keys.forEach((k, idx) => {
      const a = assets[idx];
      if (a) assetMap.set(k, a);
    });
    if (assetMap.size === 0) return;

    const lists: Record<KitKey, InstanceTransform[]> = {
      kit_slab_1: [],
      kit_slab_2: [],
      kit_slab_3: [],
      kit_rubble_1: [],
      kit_rubble_2: [],
      kit_wall_crown: [],
      kit_wall_buttress: [],
      kit_bones_filler: [],
    };

    const gs = dungeon.gridSize;
    const ts = dungeon.tileSize;
    const biome = dungeon.act.biome;
    const isAbyss = biome === 'abyss';
    const isWetlands = biome === 'wetlands';
    const isCrypt = biome === 'crypt';

    const getTile = (gx: number, gz: number): TileType => {
      if (gx < 0 || gz < 0 || gx >= gs || gz >= gs) return TileType.Void;
      return dungeon.tiles[gz * gs + gx] as TileType;
    };
    const isWall = (gx: number, gz: number) => getTile(gx, gz) === TileType.Wall;
    const isFloor = (gx: number, gz: number) => getTile(gx, gz) === TileType.Floor;
    const isHazard = (gx: number, gz: number) => getTile(gx, gz) === TileType.Hazard;

    const hasAdjacent = (gx: number, gz: number, target: TileType): boolean => {
      return (
        getTile(gx + 1, gz) === target ||
        getTile(gx - 1, gz) === target ||
        getTile(gx, gz + 1) === target ||
        getTile(gx, gz - 1) === target
      );
    };

    const isNearPlayable = (gx: number, gz: number, radius: number): boolean => {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const t = getTile(gx + dx, gz + dz);
          if (t === TileType.Floor || t === TileType.Wall) return true;
        }
      }
      return false;
    };

    for (let gz = -3; gz < gs + 3; gz++) {
      for (let gx = -3; gx < gs + 3; gx++) {
        const tile = getTile(gx, gz);
        const cx = (gx + 0.5) * ts;
        const cz = (gz + 0.5) * ts;
        const r1 = hash2(gx, gz, 101);
        const r2 = hash2(gx, gz, 202);
        const r3 = hash2(gx, gz, 303);
        const r4 = hash2(gx, gz, 404);

        // 1) WALKABLE FLOOR: Real 3D irregular sculpted flagstones + wall-base rubble + floor bones
        if (tile === TileType.Floor) {
          const adjWall = hasAdjacent(gx, gz, TileType.Wall);
          const adjHaz = hasAdjacent(gx, gz, TileType.Hazard) || hasAdjacent(gx, gz, TileType.Void);
          const warm = isAbyss && adjHaz ? 0.65 : 0;

          // Wetlands leaves organic mud/moss patches between stone slabs; Crypt/Abyss/Camp are heavily paved!
          const slabCoverage = isWetlands ? 0.42 : dungeon.isCamp ? 0.86 : 0.82;
          if (r1 < slabCoverage) {
            const slabKey: KitKey =
              adjHaz || r2 < 0.34 ? 'kit_slab_2' : r2 < 0.72 ? 'kit_slab_1' : 'kit_slab_3';
            const rot90 = Math.floor(r3 * 4) * (Math.PI / 2);
            const microYaw = (r4 - 0.5) * (dungeon.isCamp ? 0.08 : 0.16);
            const tiltX = (r2 - 0.5) * (dungeon.isCamp ? 0.02 : 0.055);
            const tiltZ = (r3 - 0.5) * (dungeon.isCamp ? 0.02 : 0.055);
            const scaleXZ = (slabKey === 'kit_slab_3' ? 0.92 : 1.04) + (r4 - 0.5) * 0.16;
            const scaleY = 0.55 + r1 * 0.45;
            lists[slabKey].push({
              x: cx + (r2 - 0.5) * 0.24,
              y: -0.04 + r3 * 0.025,
              z: cz + (r3 - 0.5) * 0.24,
              rx: tiltX,
              ry: rot90 + microYaw,
              rz: tiltZ,
              sx: scaleXZ,
              sy: scaleY,
              sz: scaleXZ,
              color: pickBiomeStoneColor(biome, gx, gz, 11, warm),
            });

            // Secondary offset small broken slab to create dense irregular stone mosaic (Images 2 & 3!)
            if (!dungeon.isCamp && slabKey === 'kit_slab_3' && r4 > 0.35) {
              lists.kit_slab_3.push({
                x: cx + (r2 > 0.5 ? -0.58 : 0.58),
                y: -0.05 + r4 * 0.03,
                z: cz + (r3 > 0.5 ? -0.55 : 0.55),
                rx: (r1 - 0.5) * 0.07,
                ry: rot90 + Math.PI * 0.5 + (r2 - 0.5) * 0.25,
                rz: (r4 - 0.5) * 0.07,
                sx: 0.72 + r1 * 0.22,
                sy: 0.5 + r2 * 0.35,
                sz: 0.72 + r1 * 0.22,
                color: pickBiomeStoneColor(biome, gx, gz, 19, warm),
              });
            }
          }

          // Dense 3D rubble filler hugging walls, corners & broken cliff edges!
          if (!dungeon.isCamp && (adjWall || adjHaz) && r2 < 0.56) {
            // Push rubble slightly toward the nearest wall/edge so walking centers stay clean
            let ox = (r3 - 0.5) * 0.9;
            let oz = (r4 - 0.5) * 0.9;
            if (isWall(gx, gz - 1)) oz = -0.68 + r4 * 0.22;
            else if (isWall(gx, gz + 1)) oz = 0.68 - r4 * 0.22;
            if (isWall(gx - 1, gz)) ox = -0.68 + r3 * 0.22;
            else if (isWall(gx + 1, gz)) ox = 0.68 - r3 * 0.22;

            const rubKey: KitKey = r1 < 0.68 ? 'kit_rubble_1' : 'kit_rubble_2';
            const sc = (rubKey === 'kit_rubble_1' ? 0.62 : 0.52) + r3 * 0.34;
            lists[rubKey].push({
              x: cx + ox,
              y: -0.02,
              z: cz + oz,
              rx: (r1 - 0.5) * 0.14,
              ry: r4 * Math.PI * 2,
              rz: (r2 - 0.5) * 0.14,
              sx: sc,
              sy: sc * (0.75 + r1 * 0.4),
              sz: sc,
              color: pickBiomeStoneColor(biome, gx, gz, 29, warm),
            });
          }

          // Fallen sculpted floor skeletons / bones in Crypt & Wetlands (Image 2 detail!)
          if ((isCrypt || isWetlands) && adjWall && r3 < 0.16) {
            lists.kit_bones_filler.push({
              x: cx + (r1 - 0.5) * 0.75,
              y: 0.04,
              z: cz + (r2 - 0.5) * 0.75,
              rx: 0,
              ry: r4 * Math.PI * 2,
              rz: 0,
              sx: 0.95 + r1 * 0.35,
              sy: 0.95 + r1 * 0.35,
              sz: 0.95 + r1 * 0.35,
              color: new THREE.Color(0xffffff),
            });
          }
        }

        // 2) WALLS: Eroded chipped voxel crowns & sculpted vertical buttresses!
        if (tile === TileType.Wall) {
          const h = getWallHeightAt(gx, gz);
          const sOpen = !isWall(gx, gz + 1);
          const eOpen = !isWall(gx + 1, gz);
          const nOpen = !isWall(gx, gz - 1);
          const wOpen = !isWall(gx - 1, gz);
          const isBoundary = sOpen || eOpen || nOpen || wOpen;
          const warm = isAbyss && hasAdjacent(gx, gz, TileType.Hazard) ? 0.85 : 0;

          if (isBoundary && r1 < 0.68) {
            const rot90 = Math.floor(r2 * 4) * (Math.PI / 2);
            lists.kit_wall_crown.push({
              x: cx + (r3 - 0.5) * 0.18,
              y: h - 0.08,
              z: cz + (r4 - 0.5) * 0.18,
              rx: 0,
              ry: rot90,
              rz: 0,
              sx: 1.18 + r3 * 0.16,
              sy: 0.95 + r4 * 0.55,
              sz: 1.18 + r3 * 0.16,
              color: pickBiomeStoneColor(biome, gx, gz, 43, warm * 0.4),
            });
          }

          // Vertical carved stone buttress / broken pilaster hugging exposed South/East wall faces
          if ((sOpen || eOpen) && r2 < 0.34) {
            const bx = eOpen && !sOpen ? cx + 0.88 : cx + (r3 - 0.5) * 0.4;
            const bz = sOpen ? cz + 0.88 : cz + (r4 - 0.5) * 0.4;
            const scaleY = (h / 2.2) * (0.85 + r1 * 0.28);
            lists.kit_wall_buttress.push({
              x: bx,
              y: isAbyss && (isHazard(gx, gz + 1) || isHazard(gx + 1, gz)) ? -1.4 : -0.05,
              z: bz,
              rx: 0,
              ry: Math.floor(r4 * 4) * (Math.PI / 2),
              rz: 0,
              sx: 0.95 + r3 * 0.3,
              sy: isAbyss && (isHazard(gx, gz + 1) || isHazard(gx + 1, gz)) ? scaleY * 1.5 : scaleY,
              sz: 0.95 + r3 * 0.3,
              color: pickBiomeStoneColor(biome, gx, gz, 57, warm),
            });
          }
        }

        // 3) WATER BASINS & ABYSS CHASMS (Submerged ruined stones & fallen cliff boulders — kills empty void!)
        const isOuterBasin = tile === TileType.Void && isNearPlayable(gx, gz, 3);
        if (tile === TileType.Hazard || isOuterBasin) {
          const adjFloorOrWall =
            isFloor(gx + 1, gz) ||
            isFloor(gx - 1, gz) ||
            isFloor(gx, gz + 1) ||
            isFloor(gx, gz - 1) ||
            isWall(gx + 1, gz) ||
            isWall(gx - 1, gz) ||
            isWall(gx, gz + 1) ||
            isWall(gx, gz - 1);

          const density = adjFloorOrWall ? 0.58 : 0.28;
          if (r1 < density) {
            const submergedKey: KitKey = r2 < 0.52 ? 'kit_rubble_2' : r2 < 0.82 ? 'kit_slab_2' : 'kit_rubble_1';
            // In water biomes: some stones sit fully underwater (-1.2m), some poke right above the surface (-0.32m)!
            const baseY = isAbyss
              ? -2.8 + r3 * 1.4
              : adjFloorOrWall && r4 < 0.48
                ? -0.62 + r3 * 0.36
                : -1.32 + r3 * 0.45;
            const sc = (adjFloorOrWall ? 0.88 : 1.05) + r4 * 0.55;
            const col = pickBiomeStoneColor(biome, gx, gz, 71, isAbyss ? 1.15 : 0);
            if (!isAbyss && baseY < -0.75) {
              // Darken deeply submerged blocks for underwater depth feel!
              col.multiplyScalar(0.62);
            }
            lists[submergedKey].push({
              x: cx + (r2 - 0.5) * 0.9,
              y: baseY,
              z: cz + (r3 - 0.5) * 0.9,
              rx: (r1 - 0.5) * 0.38,
              ry: r4 * Math.PI * 2,
              rz: (r2 - 0.5) * 0.38,
              sx: sc,
              sy: sc * (0.75 + r3 * 0.65),
              sz: sc,
              color: col,
            });
          }
        }
      }
    }

    const kitGroup = new THREE.Group();
    kitGroup.name = 'modular_3d_kit';
    const dummy = new THREE.Object3D();

    for (const key of keys) {
      const asset = assetMap.get(key);
      const items = lists[key];
      if (!asset || items.length === 0) continue;

      const inst = new THREE.InstancedMesh(asset.geometry, asset.material, items.length);
      inst.name = `inst_${key}`;
      const isFloorLayer = key === 'kit_slab_1' || key === 'kit_slab_2' || key === 'kit_slab_3' || key === 'kit_bones_filler';
      inst.castShadow = !isFloorLayer;
      inst.receiveShadow = true;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, it.rz);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, it.color);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      kitGroup.add(inst);
    }

    parentGroup.add(kitGroup);
  });
}
