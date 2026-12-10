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
 * Adds a quad with per-vertex Baked Ambient Occlusion (ao0..ao3) and
 * automatic diagonal flip so AO gradients interpolate smoothly with zero diamond artifacts!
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
  ao0: number,
  ao1: number,
  ao2: number,
  ao3: number,
  tint = 1.0
): void {
  const base = b.positions.length / 3;
  b.positions.push(...v0, ...v1, ...v2, ...v3);
  b.normals.push(...normal, ...normal, ...normal, ...normal);
  b.uvs.push(...uv0, ...uv1, ...uv2, ...uv3);

  const aos = [ao0, ao1, ao2, ao3];
  for (const ao of aos) {
    const shade = Math.max(0.28, Math.min(1.15, ao * tint));
    b.colors.push(shade, shade, shade);
  }

  // Flip quad diagonal based on AO values (standard Minecraft/voxel smooth AO rule!)
  if (ao0 + ao2 > ao1 + ao3) {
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
 * Returns a shade multiplier between 0.44 (deep corner) and 1.0 (open floor).
 */
function calcCornerAO(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return 0.44;
  const occ = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  if (occ === 2) return 0.58;
  if (occ === 1) return 0.76;
  return 1.0;
}

/**
 * Splits a large procedural dungeon into 16x16 tile Chunks using Greedy Meshing
 * for flat uniform faces + Baked Per-Vertex Ambient Occlusion on floor & wall seams!
 */
export function buildChunkedDungeonMeshes(
  dungeon: GeneratedDungeon,
  chunkTiles = 16
): { chunks: TerrainChunk[]; hazardTexture: THREE.CanvasTexture } {
  const gs = dungeon.gridSize;
  const ts = dungeon.tileSize;
  const mats = getBiomeMaterials(dungeon.act.biome);

  const getTile = (gx: number, gz: number): TileType => {
    if (gx < 0 || gz < 0 || gx >= gs || gz >= gs) return TileType.Void;
    return dungeon.tiles[gz * gs + gx] as TileType;
  };
  const isWall = (gx: number, gz: number) => getTile(gx, gz) === TileType.Wall;

  const wallHeightAt = (gx: number, gz: number): number => {
    // Organic stepped stone ruin height variation
    const hash = ((gx * 37 + gz * 19) ^ (gx * 7)) & 7;
    return 2.0 + (hash % 4) * 0.42;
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

      // Track visited floor tiles with uniform (open, AO=1) for Greedy Merging!
      const localW = endX - startX;
      const localH = endZ - startZ;
      const floorMerged = new Uint8Array(localW * localH);
      const hazardMerged = new Uint8Array(localW * localH);

      const lIdx = (gx: number, gz: number) => (gz - startZ) * localW + (gx - startX);

      // Helper: true if tile has any adjacent wall (so it needs per-vertex AO rather than greedy merge)
      const hasAdjacentWall = (gx: number, gz: number): boolean => {
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx !== 0 || dz !== 0) && isWall(gx + dx, gz + dz)) return true;
          }
        }
        return false;
      };

      // 1. FLOOR PASS (Greedy Merge open tiles + Per-Vertex AO on border tiles + exposed curb edges over water/lava!)
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          if (getTile(gx, gz) !== TileType.Floor) continue;
          const li = lIdx(gx, gz);
          if (floorMerged[li]) continue;

          if (!hasAdjacentWall(gx, gz)) {
            // Greedy-merge maximal open rectangle!
            let rw = 1;
            while (
              gx + rw < endX &&
              getTile(gx + rw, gz) === TileType.Floor &&
              !floorMerged[lIdx(gx + rw, gz)] &&
              !hasAdjacentWall(gx + rw, gz)
            ) {
              rw++;
            }
            let rh = 1;
            let canGrow = true;
            while (gz + rh < endZ && canGrow) {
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
              [0, rh],
              [rw, rh],
              [rw, 0],
              [0, 0],
              1,
              1,
              1,
              1,
              1.0
            );
          } else {
            // Single tile with rich Baked Per-Vertex Ambient Occlusion!
            floorMerged[li] = 1;
            const x0 = gx * ts;
            const x1 = (gx + 1) * ts;
            const z0 = gz * ts;
            const z1 = (gz + 1) * ts;

            const nW = isWall(gx, gz - 1);
            const sW = isWall(gx, gz + 1);
            const wW = isWall(gx - 1, gz);
            const eW = isWall(gx + 1, gz);

            const aoSW = calcCornerAO(sW, wW, isWall(gx - 1, gz + 1));
            const aoSE = calcCornerAO(sW, eW, isWall(gx + 1, gz + 1));
            const aoNE = calcCornerAO(nW, eW, isWall(gx + 1, gz - 1));
            const aoNW = calcCornerAO(nW, wW, isWall(gx - 1, gz - 1));

            pushQuad(
              floorB,
              [x0, 0, z1],
              [x1, 0, z1],
              [x1, 0, z0],
              [x0, 0, z0],
              [0, 1, 0],
              [0, 1],
              [1, 1],
              [1, 0],
              [0, 0],
              aoSW,
              aoSE,
              aoNE,
              aoNW,
              1.0
            );
          }

          // Add recessed stone curb sides wherever Floor overhangs Hazard or Void!
          const x0 = gx * ts;
          const x1 = (gx + 1) * ts;
          const z0 = gz * ts;
          const z1 = (gz + 1) * ts;
          const drop = -0.62;
          if (getTile(gx, gz + 1) === TileType.Hazard || getTile(gx, gz + 1) === TileType.Void) {
            pushQuad(
              wallSideB,
              [x0, drop, z1],
              [x1, drop, z1],
              [x1, 0, z1],
              [x0, 0, z1],
              [0, 0, 1],
              [0, 0],
              [1, 0],
              [1, 0.4],
              [0, 0.4],
              0.55,
              0.55,
              0.92,
              0.92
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
              [0, 0],
              [1, 0],
              [1, 0.4],
              [0, 0.4],
              0.55,
              0.55,
              0.92,
              0.92
            );
          }
        }
      }

      // 2. HAZARD PASS (Greedy-merged water / swamp mire / glowing magma sheets!)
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
          const hy = -0.42;
          pushQuad(
            hazardB,
            [x0, hy, z1],
            [x1, hy, z1],
            [x1, hy, z0],
            [x0, hy, z0],
            [0, 1, 0],
            [0, rh],
            [rw, rh],
            [rw, 0],
            [0, 0],
            0.95,
            0.95,
            0.95,
            0.95
          );
        }
      }

      // 3. WALL PASS (Face-culled stepped masonry walls with base Vertex AO!)
      for (let gz = startZ; gz < endZ; gz++) {
        for (let gx = startX; gx < endX; gx++) {
          if (getTile(gx, gz) !== TileType.Wall) continue;
          const x0 = gx * ts;
          const x1 = (gx + 1) * ts;
          const z0 = gz * ts;
          const z1 = (gz + 1) * ts;
          const h = wallHeightAt(gx, gz);
          const vRepeat = h / ts;

          // Top cap face
          const capTint = 0.88 + (((gx * 13 + gz * 7) & 3) * 0.06);
          pushQuad(
            wallCapB,
            [x0, h, z1],
            [x1, h, z1],
            [x1, h, z0],
            [x0, h, z0],
            [0, 1, 0],
            [0, 1],
            [1, 1],
            [1, 0],
            [0, 0],
            1,
            1,
            1,
            1,
            capTint
          );

          // South face (+Z) — heavily visible to isometric camera!
          const sH = isWall(gx, gz + 1) ? wallHeightAt(gx, gz + 1) : 0;
          if (sH < h) {
            const baseAo = sH === 0 ? 0.56 : 0.78;
            pushQuad(
              wallSideB,
              [x0, sH, z1],
              [x1, sH, z1],
              [x1, h, z1],
              [x0, h, z1],
              [0, 0, 1],
              [0, 0],
              [1, 0],
              [1, vRepeat],
              [0, vRepeat],
              baseAo,
              baseAo,
              1.0,
              1.0
            );
          }

          // East face (+X) — heavily visible to isometric camera!
          const eH = isWall(gx + 1, gz) ? wallHeightAt(gx + 1, gz) : 0;
          if (eH < h) {
            const baseAo = eH === 0 ? 0.54 : 0.76;
            pushQuad(
              wallSideB,
              [x1, eH, z1],
              [x1, eH, z0],
              [x1, h, z0],
              [x1, h, z1],
              [1, 0, 0],
              [0, 0],
              [1, 0],
              [1, vRepeat],
              [0, vRepeat],
              baseAo,
              baseAo,
              0.96,
              0.96
            );
          }

          // North face (-Z) & West face (-X) for shadow casting & inner corners
          const nH = isWall(gx, gz - 1) ? wallHeightAt(gx, gz - 1) : 0;
          if (nH < h) {
            pushQuad(
              wallSideB,
              [x1, nH, z0],
              [x0, nH, z0],
              [x0, h, z0],
              [x1, h, z0],
              [0, 0, -1],
              [0, 0],
              [1, 0],
              [1, vRepeat],
              [0, vRepeat],
              0.55,
              0.55,
              0.9,
              0.9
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
              [0, 0],
              [1, 0],
              [1, vRepeat],
              [0, vRepeat],
              0.55,
              0.55,
              0.9,
              0.9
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

  return { chunks, hazardTexture: mats.hazardTexture };
}
