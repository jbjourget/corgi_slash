import * as THREE from 'three';
import { TileType, type GeneratedDungeon } from './DungeonGenerator';
import { getBiomeMaterials, type WaterShaderUniforms } from '../voxel/VoxelTextures';
import { getWallHeightAt } from './ModularKitInstancer';

export interface TerrainChunk {
  cx: number;
  cz: number;
  centerX: number;
  centerZ: number;
  group: THREE.Group;
}

interface QuadBuilder {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

function createBuilder(): QuadBuilder {
  return { positions: [], normals: [], uvs: [], colors: [], indices: [] };
}

function macroShade(wx: number, wz: number): number {
  const n1 = Math.sin(wx * 0.21 + wz * 0.14) * Math.cos(wz * 0.19 - wx * 0.11);
  const n2 = Math.sin(wx * 0.43 - wz * 0.37 + 1.3) * 0.5;
  const n3 = Math.cos((wx + wz) * 0.11 + 2.4) * 0.4;
  return 0.94 + (n1 * 0.55 + n2 * 0.3 + n3 * 0.25) * 0.16;
}

function pushQuad(
  b: QuadBuilder,
  v0: [number, number, number],
  v1: [number, number, number],
  v2: [number, number, number],
  v3: [number, number, number],
  normal: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  uv3: [number, number],
  c0: number,
  c1: number,
  c2: number,
  c3: number,
  tintBottom?: [number, number, number]
): void {
  const base = b.positions.length / 3;
  b.positions.push(...v0, ...v1, ...v2, ...v3);
  b.normals.push(...normal, ...normal, ...normal, ...normal);
  b.uvs.push(...uv0, ...uv1, ...uv2, ...uv3);

  const shades = [c0, c1, c2, c3];
  for (let i = 0; i < 4; i++) {
    const s = Math.max(0.22, Math.min(1.18, shades[i]));
    if (tintBottom && i < 2) {
      b.colors.push(
        Math.min(1.75, s * tintBottom[0]),
        Math.min(1.4, s * tintBottom[1]),
        Math.min(1.4, s * tintBottom[2])
      );
    } else {
      b.colors.push(s, s, s);
    }
  }

  if (c0 + c2 > c1 + c3) {
    b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  } else {
    b.indices.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  }
}

function tileHash(gx: number, gz: number, salt = 0): number {
  let h = Math.imul(gx * 374761393 + gz * 668265263 + salt * 1442695041, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function pushReliefBox(
  b: QuadBuilder,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  uvScale: number,
  topShade: number,
  sideBaseShade: number,
  tintBottom?: [number, number, number]
): void {
  const sTop = topShade;
  const sSideTop = topShade * 0.94;
  pushQuad(
    b,
    [x0, y1, z1],
    [x1, y1, z1],
    [x1, y1, z0],
    [x0, y1, z0],
    [0, 1, 0],
    [x0 * uvScale, z1 * uvScale],
    [x1 * uvScale, z1 * uvScale],
    [x1 * uvScale, z0 * uvScale],
    [x0 * uvScale, z0 * uvScale],
    sTop,
    sTop,
    sTop,
    sTop
  );
  pushQuad(
    b,
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
    [0, 0, 1],
    [x0 * uvScale, y0 * uvScale],
    [x1 * uvScale, y0 * uvScale],
    [x1 * uvScale, y1 * uvScale],
    [x0 * uvScale, y1 * uvScale],
    sideBaseShade,
    sideBaseShade,
    sSideTop,
    sSideTop,
    tintBottom
  );
  pushQuad(
    b,
    [x1, y0, z1],
    [x1, y0, z0],
    [x1, y1, z0],
    [x1, y1, z1],
    [1, 0, 0],
    [z1 * uvScale, y0 * uvScale],
    [z0 * uvScale, y0 * uvScale],
    [z0 * uvScale, y1 * uvScale],
    [z1 * uvScale, y1 * uvScale],
    sideBaseShade * 0.94,
    sideBaseShade * 0.94,
    sSideTop * 0.94,
    sSideTop * 0.94,
    tintBottom
  );
  pushQuad(
    b,
    [x1, y0, z0],
    [x0, y0, z0],
    [x0, y1, z0],
    [x1, y1, z0],
    [0, 0, -1],
    [x1 * uvScale, y0 * uvScale],
    [x0 * uvScale, y0 * uvScale],
    [x0 * uvScale, y1 * uvScale],
    [x1 * uvScale, y1 * uvScale],
    sideBaseShade * 0.85,
    sideBaseShade * 0.85,
    sSideTop * 0.85,
    sSideTop * 0.85,
    tintBottom
  );
  pushQuad(
    b,
    [x0, y0, z0],
    [x0, y0, z1],
    [x0, y1, z1],
    [x0, y1, z0],
    [-1, 0, 0],
    [z0 * uvScale, y0 * uvScale],
    [z1 * uvScale, y0 * uvScale],
    [z1 * uvScale, y1 * uvScale],
    [z0 * uvScale, y1 * uvScale],
    sideBaseShade * 0.85,
    sideBaseShade * 0.85,
    sSideTop * 0.85,
    sSideTop * 0.85,
    tintBottom
  );
}

function finalizeGeometry(b: QuadBuilder): THREE.BufferGeometry | null {
  if (b.indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
  geo.setIndex(b.indices);
  return geo;
}

function calcCornerAO(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return 0.34;
  const occ = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  if (occ === 2) return 0.5;
  if (occ === 1) return 0.7;
  return 1.0;
}

/**
 * Splits a procedural dungeon into 16x16 Chunks with:
 * - Matte sub-floor ready for our Blender 3D InstancedMesh flagstones & rubble
 * - Zero black void: extended sunken water basins (with submerged floor) or deep Abyssal magma chasms
 * - Stepped cliff ledges, volcanic lava under-glow & rising red-orange chasm mist
 */
export function buildChunkedDungeonMeshes(
  dungeon: GeneratedDungeon,
  chunkTiles = 16
): {
  chunks: TerrainChunk[];
  hazardMaterial: THREE.MeshStandardMaterial | null;
  waterUniforms: WaterShaderUniforms | null;
  hazardTexture: THREE.Texture | null;
  hazardNormalTexture: THREE.Texture | null;
} {
  const gs = dungeon.gridSize;
  const ts = dungeon.tileSize;
  const biome = dungeon.act.biome;
  const isAbyss = biome === 'abyss';
  const mats = getBiomeMaterials(biome);

  const floorUvScale = 0.2;
  const wallUvH = 0.24;
  const wallUvV = 0.24;
  const hazardUvScale = isAbyss ? 0.22 : 0.26;

  const cliffBottomTint: [number, number, number] = isAbyss
    ? [1.95, 0.78, 0.34]
    : biome === 'wetlands'
      ? [0.64, 0.78, 0.64]
      : [0.64, 0.76, 0.84];

  const getTile = (gx: number, gz: number): TileType => {
    if (gx < 0 || gz < 0 || gx >= gs || gz >= gs) return TileType.Void;
    return dungeon.tiles[gz * gs + gx] as TileType;
  };
  const isWall = (gx: number, gz: number) => getTile(gx, gz) === TileType.Wall;
  const isFloor = (gx: number, gz: number) => getTile(gx, gz) === TileType.Floor;

  // Precompute extended basin mask (4 tiles around any walkable floor/wall -> eliminates black void!)
  const pad = 4;
  const extW = gs + pad * 2;
  const isWaterOrBasin = new Uint8Array(extW * extW);
  const shoreLevel = new Float32Array(extW * extW);

  const extIdx = (gx: number, gz: number) => (gz + pad) * extW + (gx + pad);

  for (let gz = -pad; gz < gs + pad; gz++) {
    for (let gx = -pad; gx < gs + pad; gx++) {
      const t = getTile(gx, gz);
      if (t === TileType.Floor || t === TileType.Wall) continue;

      let minDist = 99;
      for (let dz = -pad; dz <= pad; dz++) {
        for (let dx = -pad; dx <= pad; dx++) {
          const nt = getTile(gx + dx, gz + dz);
          if (nt === TileType.Floor || nt === TileType.Wall) {
            const d = Math.hypot(dx, dz);
            if (d < minDist) minDist = d;
          }
        }
      }

      if (t === TileType.Hazard || minDist <= pad) {
        const ei = extIdx(gx, gz);
        isWaterOrBasin[ei] = 1;
        // 1.0 right along cliff shore -> fades smoothly to 0.15 further out into deep basin!
        shoreLevel[ei] = Math.max(0.15, Math.min(1.0, 1.15 - (minDist - 1) * 0.32));
      }
    }
  }

  const chunks: TerrainChunk[] = [];
  const minTile = -pad;
  const maxTile = gs + pad;
  const totalSpan = maxTile - minTile;
  const numChunks = Math.ceil(totalSpan / chunkTiles);

  const cliffDropY = isAbyss ? -3.4 : -1.75;
  const basinFloorY = isAbyss ? -3.6 : -1.62;
  const waterSurfaceY = isAbyss ? -2.2 : -0.38;

  for (let cz = 0; cz < numChunks; cz++) {
    for (let cx = 0; cx < numChunks; cx++) {
      const startX = minTile + cx * chunkTiles;
      const startZ = minTile + cz * chunkTiles;
      const endX = Math.min(maxTile, startX + chunkTiles);
      const endZ = Math.min(maxTile, startZ + chunkTiles);

      const floorB = createBuilder();
      const basinB = createBuilder();
      const wallSideB = createBuilder();
      const wallCapB = createBuilder();
      const hazardB = createBuilder();
      const abyssGlowB = createBuilder();

      const localW = endX - startX;
      const localH = endZ - startZ;
      const floorMerged = new Uint8Array(localW * localH);
      const lIdx = (gx: number, gz: number) => (gz - startZ) * localW + (gx - startX);

      const hasAdjacentWall = (gx: number, gz: number): boolean => {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx !== 0 || dz !== 0) && isWall(gx + dx, gz + dz)) return true;
          }
        }
        return false;
      };

      // 1. FLOOR PASS (Smooth matte sub-floor beneath 3D InstancedMesh slabs + per-vertex wall AO)
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          if (getTile(gx, gz) !== TileType.Floor) continue;
          const li = lIdx(gx, gz);
          if (floorMerged[li]) continue;

          if (!hasAdjacentWall(gx, gz)) {
            let rw = 1;
            while (
              rw < 3 &&
              gx + rw < endX &&
              getTile(gx + rw, gz) === TileType.Floor &&
              !floorMerged[lIdx(gx + rw, gz)] &&
              !hasAdjacentWall(gx + rw, gz)
            ) {
              rw++;
            }
            let rh = 1;
            let canGrow = true;
            while (rh < 3 && gz + rh < endZ && canGrow) {
              for (let dx = 0; dx < rw; dx++) {
                if (
                  getTile(gx + dx, gz + rh) !== TileType.Floor ||
                  floorMerged[lIdx(gx + dx, gz + rh)] ||
                  hasAdjacentWall(gx + dx, gz + rh)
                ) {
                  canGrow = false;
                  break;
                }
              }
              if (canGrow) rh++;
            }
            for (let dz = 0; dz < rh; dz++) {
              for (let dx = 0; dx < rw; dx++) {
                floorMerged[lIdx(gx + dx, gz + dz)] = 1;
              }
            }

            const x0 = gx * ts;
            const x1 = (gx + rw) * ts;
            const z0 = gz * ts;
            const z1 = (gz + rh) * ts;
            pushQuad(
              floorB,
              [x0, 0, z1],
              [x1, 0, z1],
              [x1, 0, z0],
              [x0, 0, z0],
              [0, 1, 0],
              [x0 * floorUvScale, z1 * floorUvScale],
              [x1 * floorUvScale, z1 * floorUvScale],
              [x1 * floorUvScale, z0 * floorUvScale],
              [x0 * floorUvScale, z0 * floorUvScale],
              macroShade(x0, z1),
              macroShade(x1, z1),
              macroShade(x1, z0),
              macroShade(x0, z0)
            );
          } else {
            floorMerged[li] = 1;
            const x0 = gx * ts;
            const x1 = (gx + 1) * ts;
            const z0 = gz * ts;
            const z1 = (gz + 1) * ts;

            const nW = isWall(gx, gz - 1);
            const sW = isWall(gx, gz + 1);
            const wW = isWall(gx - 1, gz);
            const eW = isWall(gx + 1, gz);

            const aoSW = calcCornerAO(sW, wW, isWall(gx - 1, gz + 1)) * macroShade(x0, z1);
            const aoSE = calcCornerAO(sW, eW, isWall(gx + 1, gz + 1)) * macroShade(x1, z1);
            const aoNE = calcCornerAO(nW, eW, isWall(gx + 1, gz - 1)) * macroShade(x1, z0);
            const aoNW = calcCornerAO(nW, wW, isWall(gx - 1, gz - 1)) * macroShade(x0, z0);

            pushQuad(
              floorB,
              [x0, 0, z1],
              [x1, 0, z1],
              [x1, 0, z0],
              [x0, 0, z0],
              [0, 1, 0],
              [x0 * floorUvScale, z1 * floorUvScale],
              [x1 * floorUvScale, z1 * floorUvScale],
              [x1 * floorUvScale, z0 * floorUvScale],
              [x0 * floorUvScale, z0 * floorUvScale],
              aoSW,
              aoSE,
              aoNE,
              aoNW
            );
          }
        }
      }

      // 1B. DEEP STEPPED CLIFF EDGES WHERE FLOOR MEETS WATER BASIN OR ABYSSAL CHASM
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          if (getTile(gx, gz) !== TileType.Floor) continue;
          const x0 = gx * ts;
          const x1 = (gx + 1) * ts;
          const z0 = gz * ts;
          const z1 = (gz + 1) * ts;
          const r1 = tileHash(gx, gz, 1);
          const r2 = tileHash(gx, gz, 2);
          const r3 = tileHash(gx, gz, 3);
          const shade = macroShade(x0 + 1, z0 + 1);

          const southOpen = !isFloor(gx, gz + 1) && !isWall(gx, gz + 1);
          const eastOpen = !isFloor(gx + 1, gz) && !isWall(gx + 1, gz);
          const northOpen = !isFloor(gx, gz - 1) && !isWall(gx, gz - 1);
          const westOpen = !isFloor(gx - 1, gz) && !isWall(gx - 1, gz);

          if (southOpen) {
            pushQuad(
              wallSideB,
              [x0, cliffDropY, z1],
              [x1, cliffDropY, z1],
              [x1, 0, z1],
              [x0, 0, z1],
              [0, 0, 1],
              [x0 * wallUvH, cliffDropY * wallUvV],
              [x1 * wallUvH, cliffDropY * wallUvV],
              [x1 * wallUvH, 0],
              [x0 * wallUvH, 0],
              isAbyss ? 0.92 : 0.44,
              isAbyss ? 0.92 : 0.44,
              0.92,
              0.92,
              cliffBottomTint
            );
            const lx0 = x0 + r2 * 0.45;
            const lx1 = Math.min(x1 - 0.08, lx0 + 0.8 + r3 * 0.65);
            pushReliefBox(
              wallCapB,
              lx0,
              -0.65,
              z1,
              lx1,
              -0.14 - r1 * 0.14,
              z1 + 0.42,
              wallUvH,
              shade * 0.86,
              0.42,
              isAbyss ? cliffBottomTint : undefined
            );
            if (isAbyss) {
              pushQuad(
                abyssGlowB,
                [x0, cliffDropY + 0.4, z1 + 0.18],
                [x1, cliffDropY + 0.4, z1 + 0.18],
                [x1, -0.05, z1 + 0.18],
                [x0, -0.05, z1 + 0.18],
                [0, 0, 1],
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
                1,
                1,
                1,
                1
              );
            }
          }
          if (eastOpen) {
            pushQuad(
              wallSideB,
              [x1, cliffDropY, z1],
              [x1, cliffDropY, z0],
              [x1, 0, z0],
              [x1, 0, z1],
              [1, 0, 0],
              [z1 * wallUvH, cliffDropY * wallUvV],
              [z0 * wallUvH, cliffDropY * wallUvV],
              [z0 * wallUvH, 0],
              [z1 * wallUvH, 0],
              isAbyss ? 0.92 : 0.44,
              isAbyss ? 0.92 : 0.44,
              0.92,
              0.92,
              cliffBottomTint
            );
            const lz0 = z0 + r3 * 0.45;
            const lz1 = Math.min(z1 - 0.08, lz0 + 0.8 + r2 * 0.65);
            pushReliefBox(
              wallCapB,
              x1,
              -0.65,
              lz0,
              x1 + 0.42,
              -0.14 - r1 * 0.14,
              lz1,
              wallUvH,
              shade * 0.84,
              0.42,
              isAbyss ? cliffBottomTint : undefined
            );
            if (isAbyss) {
              pushQuad(
                abyssGlowB,
                [x1 + 0.18, cliffDropY + 0.4, z1],
                [x1 + 0.18, cliffDropY + 0.4, z0],
                [x1 + 0.18, -0.05, z0],
                [x1 + 0.18, -0.05, z1],
                [1, 0, 0],
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
                1,
                1,
                1,
                1
              );
            }
          }
          if (northOpen && r3 < 0.52) {
            pushReliefBox(wallCapB, x0 + 0.25, -0.58, z0 - 0.38, x1 - 0.28, -0.16, z0, wallUvH, shade * 0.78, 0.38);
          }
          if (westOpen && r2 < 0.52) {
            pushReliefBox(wallCapB, x0 - 0.38, -0.58, z0 + 0.25, x0, -0.16, z1 - 0.28, wallUvH, shade * 0.78, 0.38);
          }
        }
      }

      // 2. SUNKEN BASIN FLOOR + TRANSLUCENT WATER / DEEP ABYSSAL MAGMA (Zero black void!)
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          const ei = extIdx(gx, gz);
          if (!isWaterOrBasin[ei]) continue;

          const x0 = gx * ts;
          const x1 = (gx + 1) * ts;
          const z0 = gz * ts;
          const z1 = (gz + 1) * ts;
          const sVal = shoreLevel[ei];
          const isExplicitHazard = getTile(gx, gz) === TileType.Hazard;

          // Sunken dark stone/mud floor underneath translucent water!
          if (!isAbyss) {
            pushQuad(
              basinB,
              [x0, basinFloorY, z1],
              [x1, basinFloorY, z1],
              [x1, basinFloorY, z0],
              [x0, basinFloorY, z0],
              [0, 1, 0],
              [x0 * floorUvScale, z1 * floorUvScale],
              [x1 * floorUvScale, z1 * floorUvScale],
              [x1 * floorUvScale, z0 * floorUvScale],
              [x0 * floorUvScale, z0 * floorUvScale],
              0.42 + sVal * 0.36,
              0.42 + sVal * 0.36,
              0.42 + sVal * 0.36,
              0.42 + sVal * 0.36
            );
          }

          // Water surface (semi-transparent shader) or Abyssal lava floor (deeper in outer canyon!)
          const hy = isAbyss ? (isExplicitHazard ? -0.95 : waterSurfaceY) : waterSurfaceY;
          pushQuad(
            hazardB,
            [x0, hy, z1],
            [x1, hy, z1],
            [x1, hy, z0],
            [x0, hy, z0],
            [0, 1, 0],
            [x0 * hazardUvScale, z1 * hazardUvScale],
            [x1 * hazardUvScale, z1 * hazardUvScale],
            [x1 * hazardUvScale, z0 * hazardUvScale],
            [x0 * hazardUvScale, z0 * hazardUvScale],
            isAbyss ? 0.95 : sVal,
            isAbyss ? 0.95 : sVal,
            isAbyss ? 0.95 : sVal,
            isAbyss ? 0.95 : sVal
          );
        }
      }

      // 3. WALL PASS (Deep walls dropping all the way into water basins or volcanic chasms!)
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          if (getTile(gx, gz) !== TileType.Wall) continue;
          const x0 = gx * ts;
          const x1 = (gx + 1) * ts;
          const z0 = gz * ts;
          const z1 = (gz + 1) * ts;
          const h = getWallHeightAt(gx, gz);

          // Top cap face
          pushQuad(
            wallCapB,
            [x0, h, z1],
            [x1, h, z1],
            [x1, h, z0],
            [x0, h, z0],
            [0, 1, 0],
            [x0 * floorUvScale, z1 * floorUvScale],
            [x1 * floorUvScale, z1 * floorUvScale],
            [x1 * floorUvScale, z0 * floorUvScale],
            [x0 * floorUvScale, z0 * floorUvScale],
            macroShade(x0, z1),
            macroShade(x1, z1),
            macroShade(x1, z0),
            macroShade(x0, z0)
          );

          // South face (+Z)
          const sTile = getTile(gx, gz + 1);
          const sH = sTile === TileType.Wall ? getWallHeightAt(gx, gz + 1) : sTile === TileType.Floor ? 0 : cliffDropY;
          if (sH < h) {
            const sIsChasm = sTile !== TileType.Wall && sTile !== TileType.Floor;
            const baseAo = sIsChasm && isAbyss ? 0.9 : sH <= 0 ? 0.46 : 0.74;
            pushQuad(
              wallSideB,
              [x0, sH, z1],
              [x1, sH, z1],
              [x1, h, z1],
              [x0, h, z1],
              [0, 0, 1],
              [x0 * wallUvH, sH * wallUvV],
              [x1 * wallUvH, sH * wallUvV],
              [x1 * wallUvH, h * wallUvV],
              [x0 * wallUvH, h * wallUvV],
              baseAo * macroShade(x0, z1),
              baseAo * macroShade(x1, z1),
              1.02 * macroShade(x1, z1),
              1.02 * macroShade(x0, z1),
              sIsChasm ? cliffBottomTint : undefined
            );
          }

          // East face (+X)
          const eTile = getTile(gx + 1, gz);
          const eH = eTile === TileType.Wall ? getWallHeightAt(gx + 1, gz) : eTile === TileType.Floor ? 0 : cliffDropY;
          if (eH < h) {
            const eIsChasm = eTile !== TileType.Wall && eTile !== TileType.Floor;
            const baseAo = eIsChasm && isAbyss ? 0.9 : eH <= 0 ? 0.44 : 0.72;
            pushQuad(
              wallSideB,
              [x1, eH, z1],
              [x1, eH, z0],
              [x1, h, z0],
              [x1, h, z1],
              [1, 0, 0],
              [z1 * wallUvH, eH * wallUvV],
              [z0 * wallUvH, eH * wallUvV],
              [z0 * wallUvH, h * wallUvV],
              [z1 * wallUvH, h * wallUvV],
              baseAo * macroShade(x1, z1),
              baseAo * macroShade(x1, z0),
              0.96 * macroShade(x1, z0),
              0.96 * macroShade(x1, z1),
              eIsChasm ? cliffBottomTint : undefined
            );
          }

          // North face (-Z)
          const nTile = getTile(gx, gz - 1);
          const nH = nTile === TileType.Wall ? getWallHeightAt(gx, gz - 1) : nTile === TileType.Floor ? 0 : cliffDropY;
          if (nH < h) {
            pushQuad(
              wallSideB,
              [x1, nH, z0],
              [x0, nH, z0],
              [x0, h, z0],
              [x1, h, z0],
              [0, 0, -1],
              [x1 * wallUvH, nH * wallUvV],
              [x0 * wallUvH, nH * wallUvV],
              [x0 * wallUvH, h * wallUvV],
              [x1 * wallUvH, h * wallUvV],
              0.44,
              0.44,
              0.88,
              0.88
            );
          }

          // West face (-X)
          const wTile = getTile(gx - 1, gz);
          const wH = wTile === TileType.Wall ? getWallHeightAt(gx - 1, gz) : wTile === TileType.Floor ? 0 : cliffDropY;
          if (wH < h) {
            pushQuad(
              wallSideB,
              [x0, wH, z0],
              [x0, wH, z1],
              [x0, h, z1],
              [x0, h, z0],
              [-1, 0, 0],
              [z0 * wallUvH, wH * wallUvV],
              [z1 * wallUvH, wH * wallUvV],
              [z1 * wallUvH, h * wallUvV],
              [z0 * wallUvH, h * wallUvV],
              0.44,
              0.44,
              0.88,
              0.88
            );
          }
        }
      }

      const group = new THREE.Group();
      const fGeo = finalizeGeometry(floorB);
      if (fGeo) {
        const m = new THREE.Mesh(fGeo, mats.floor);
        m.receiveShadow = true;
        group.add(m);
      }
      const bGeo = finalizeGeometry(basinB);
      if (bGeo) {
        const m = new THREE.Mesh(bGeo, mats.basinFloor);
        m.receiveShadow = true;
        group.add(m);
      }
      const wsGeo = finalizeGeometry(wallSideB);
      if (wsGeo) {
        const m = new THREE.Mesh(wsGeo, mats.wall);
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }
      const wcGeo = finalizeGeometry(wallCapB);
      if (wcGeo) {
        const m = new THREE.Mesh(wcGeo, mats.wallCap);
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }
      const hGeo = finalizeGeometry(hazardB);
      if (hGeo) {
        const m = new THREE.Mesh(hGeo, mats.hazard);
        m.receiveShadow = isAbyss;
        if (!isAbyss) m.renderOrder = 2;
        group.add(m);
      }
      const agGeo = finalizeGeometry(abyssGlowB);
      if (agGeo && mats.abyssGlow) {
        const m = new THREE.Mesh(agGeo, mats.abyssGlow);
        m.renderOrder = 3;
        group.add(m);
      }

      if (group.children.length > 0) {
        chunks.push({
          cx,
          cz,
          centerX: (startX + localW / 2) * ts,
          centerZ: (startZ + localH / 2) * ts,
          group,
        });
      }
    }
  }

  return {
    chunks,
    hazardMaterial: mats.hazardStandard,
    waterUniforms: mats.waterUniforms,
    hazardTexture: mats.hazardTexture,
    hazardNormalTexture: mats.hazardNormalTexture,
  };
}
