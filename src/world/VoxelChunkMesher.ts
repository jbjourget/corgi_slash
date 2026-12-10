import * as THREE from 'three';
import { TileType, type GeneratedDungeon } from './DungeonGenerator';
import { getBiomeMaterials } from '../voxel/VoxelTextures';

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

/**
 * Smooth continuous 2D macro variation (multi-frequency trigonometric fBm)
 * evaluated at world-space vertex positions (wx, wz) to break up texture tiling
 * organically across big chambers with zero seams between neighboring quads.
 */
function macroShade(wx: number, wz: number): number {
  const n1 = Math.sin(wx * 0.21 + wz * 0.14) * Math.cos(wz * 0.19 - wx * 0.11);
  const n2 = Math.sin(wx * 0.43 - wz * 0.37 + 1.3) * 0.5;
  const n3 = Math.cos((wx + wz) * 0.11 + 2.4) * 0.4;
  return 0.94 + (n1 * 0.55 + n2 * 0.3 + n3 * 0.25) * 0.16;
}

/**
 * Adds a quad with per-vertex Baked Ambient Occlusion + smooth macro-shading (c0..c3)
 * and automatic diagonal flip so AO gradients interpolate smoothly with zero diamond artifacts.
 */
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
  c3: number
): void {
  const base = b.positions.length / 3;
  b.positions.push(...v0, ...v1, ...v2, ...v3);
  b.normals.push(...normal, ...normal, ...normal, ...normal);
  b.uvs.push(...uv0, ...uv1, ...uv2, ...uv3);

  const shades = [c0, c1, c2, c3];
  for (const s of shades) {
    const clamped = Math.max(0.24, Math.min(1.16, s));
    b.colors.push(clamped, clamped, clamped);
  }

  // Flip quad diagonal based on brightness values (standard smooth voxel AO rule)
  if (c0 + c2 > c1 + c3) {
    b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  } else {
    b.indices.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  }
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

/**
 * Computes classic 3-neighbor Voxel Ambient Occlusion for a floor corner vertex.
 * Returns a shade multiplier between 0.36 (deep corner) and 1.0 (open floor).
 */
function calcCornerAO(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return 0.36;
  const occ = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  if (occ === 2) return 0.52;
  if (occ === 1) return 0.72;
  return 1.0;
}

/**
 * Splits a large procedural dungeon into 16x16 tile Chunks using Greedy Meshing,
 * seamless world-space Poly Haven PBR UVs, continuous macro anti-tiling variation,
 * and Baked Per-Vertex Ambient Occlusion on floor & wall seams.
 */
export function buildChunkedDungeonMeshes(
  dungeon: GeneratedDungeon,
  chunkTiles = 16
): {
  chunks: TerrainChunk[];
  hazardTexture: THREE.Texture;
  hazardNormalTexture: THREE.Texture | null;
} {
  const gs = dungeon.gridSize;
  const ts = dungeon.tileSize;
  const mats = getBiomeMaterials(dungeon.act.biome);

  // World-space UV scales tuned for Poly Haven 512x512 seamless PBR photos (eliminates grid tiling!)
  const floorUvScale = dungeon.act.biome === 'wetlands' ? 0.14 : dungeon.act.biome === 'abyss' ? 0.15 : 0.19;
  const wallUvH = 0.22;
  const wallUvV = 0.26;
  const hazardUvScale = 0.14;

  const getTile = (gx: number, gz: number): TileType => {
    if (gx < 0 || gz < 0 || gx >= gs || gz >= gs) return TileType.Void;
    return dungeon.tiles[gz * gs + gx] as TileType;
  };
  const isWall = (gx: number, gz: number) => getTile(gx, gz) === TileType.Wall;

  const wallHeightAt = (gx: number, gz: number): number => {
    const hash = ((gx * 37 + gz * 19) ^ (gx * 7)) & 7;
    return 2.05 + (hash % 4) * 0.42;
  };

  const chunks: TerrainChunk[] = [];
  const numChunks = Math.ceil(gs / chunkTiles);

  for (let cz = 0; cz < numChunks; cz++) {
    for (let cx = 0; cx < numChunks; cx++) {
      const startX = cx * chunkTiles;
      const startZ = cz * chunkTiles;
      const endX = Math.min(gs, startX + chunkTiles);
      const endZ = Math.min(gs, startZ + chunkTiles);

      const floorB = createBuilder();
      const wallSideB = createBuilder();
      const wallCapB = createBuilder();
      const hazardB = createBuilder();

      const localW = endX - startX;
      const localH = endZ - startZ;
      const floorMerged = new Uint8Array(localW * localH);
      const hazardMerged = new Uint8Array(localW * localH);

      const lIdx = (gx: number, gz: number) => (gz - startZ) * localW + (gx - startX);

      const hasAdjacentWall = (gx: number, gz: number): boolean => {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx !== 0 || dz !== 0) && isWall(gx + dx, gz + dz)) return true;
          }
        }
        return false;
      };

      // 1. FLOOR PASS (Greedy Merge up to 3x3 for smooth macro-shading + Per-Vertex AO on border tiles!)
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

          // Recessed stone curb sides wherever Floor overhangs Hazard or Void
          const x0 = gx * ts;
          const x1 = (gx + 1) * ts;
          const z0 = gz * ts;
          const z1 = (gz + 1) * ts;
          const drop = -0.68;
          if (getTile(gx, gz + 1) === TileType.Hazard || getTile(gx, gz + 1) === TileType.Void) {
            pushQuad(
              wallSideB,
              [x0, drop, z1],
              [x1, drop, z1],
              [x1, 0, z1],
              [x0, 0, z1],
              [0, 0, 1],
              [x0 * wallUvH, drop * wallUvV],
              [x1 * wallUvH, drop * wallUvV],
              [x1 * wallUvH, 0],
              [x0 * wallUvH, 0],
              0.42,
              0.42,
              0.88,
              0.88
            );
          }
          if (getTile(gx + 1, gz) === TileType.Hazard || getTile(gx + 1, gz) === TileType.Void) {
            pushQuad(
              wallSideB,
              [x1, drop, z1],
              [x1, drop, z0],
              [x1, 0, z0],
              [x1, 0, z1],
              [1, 0, 0],
              [z1 * wallUvH, drop * wallUvV],
              [z0 * wallUvH, drop * wallUvV],
              [z0 * wallUvH, 0],
              [z1 * wallUvH, 0],
              0.42,
              0.42,
              0.88,
              0.88
            );
          }
        }
      }

      // 2. HAZARD PASS (Greedy-merged dark reflective water / swamp mire / incandescent magma!)
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          if (getTile(gx, gz) !== TileType.Hazard) continue;
          const li = lIdx(gx, gz);
          if (hazardMerged[li]) continue;

          let rw = 1;
          while (
            gx + rw < endX &&
            getTile(gx + rw, gz) === TileType.Hazard &&
            !hazardMerged[lIdx(gx + rw, gz)]
          ) {
            rw++;
          }
          let rh = 1;
          let canGrow = true;
          while (gz + rh < endZ && canGrow) {
            for (let dx = 0; dx < rw; dx++) {
              if (
                getTile(gx + dx, gz + rh) !== TileType.Hazard ||
                hazardMerged[lIdx(gx + dx, gz + rh)]
              ) {
                canGrow = false;
                break;
              }
            }
            if (canGrow) rh++;
          }
          for (let dz = 0; dz < rh; dz++) {
            for (let dx = 0; dx < rw; dx++) {
              hazardMerged[lIdx(gx + dx, gz + dz)] = 1;
            }
          }

          const x0 = gx * ts;
          const x1 = (gx + rw) * ts;
          const z0 = gz * ts;
          const z1 = (gz + rh) * ts;
          const hy = -0.38;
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
            0.96,
            0.96,
            0.96,
            0.96
          );
        }
      }

      // 3. WALL PASS (Face-culled stepped masonry walls with seamless world UVs + base Vertex AO!)
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          if (getTile(gx, gz) !== TileType.Wall) continue;
          const x0 = gx * ts;
          const x1 = (gx + 1) * ts;
          const z0 = gz * ts;
          const z1 = (gz + 1) * ts;
          const h = wallHeightAt(gx, gz);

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
          const sH = isWall(gx, gz + 1) ? wallHeightAt(gx, gz + 1) : 0;
          if (sH < h) {
            const baseAo = sH === 0 ? 0.44 : 0.72;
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
              1.02 * macroShade(x0, z1)
            );
          }

          // East face (+X)
          const eH = isWall(gx + 1, gz) ? wallHeightAt(gx + 1, gz) : 0;
          if (eH < h) {
            const baseAo = eH === 0 ? 0.42 : 0.7;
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
              0.96 * macroShade(x1, z1)
            );
          }

          // North face (-Z) & West face (-X)
          const nH = isWall(gx, gz - 1) ? wallHeightAt(gx, gz - 1) : 0;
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
              0.46,
              0.46,
              0.88,
              0.88
            );
          }

          const wH = isWall(gx - 1, gz) ? wallHeightAt(gx - 1, gz) : 0;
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
              0.46,
              0.46,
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
        m.receiveShadow = true;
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

  return { chunks, hazardTexture: mats.hazardTexture, hazardNormalTexture: mats.hazardNormalTexture };
}
