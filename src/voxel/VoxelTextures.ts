import * as THREE from 'three';
import type { BiomeId } from '../types';

export interface BiomeMaterialSet {
  floor: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  wallCap: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  hazardTexture: THREE.Texture;
  hazardNormalTexture: THREE.Texture | null;
}

export interface SharedPropMaterials {
  carvedStone: THREE.MeshStandardMaterial;
  darkStone: THREE.MeshStandardMaterial;
  mossyStone: THREE.MeshStandardMaterial;
  brickAccent: THREE.MeshStandardMaterial;
  woodPlank: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  mudDirt: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial;
  ironMetal: THREE.MeshStandardMaterial;
}

let maxAnisotropy = 8;
const generatedTextures: THREE.Texture[] = [];

export function setWaterEnvMap(_envTex: THREE.Texture): void {
  // Kept for API compatibility — stylized voxel water uses crisp pixel shimmer instead of blurry PMREM reflections
}

export function getTextureAnisotropy(): number {
  return maxAnisotropy;
}

export function setTextureAnisotropy(maxAniso: number): void {
  maxAnisotropy = Math.max(1, Math.min(8, maxAniso));
  for (const tex of generatedTextures) {
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
  }
}

type RGB = [number, number, number];

function pxHash(x: number, y: number, seed: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + seed * 1442695041, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function shadeRgb(c: RGB, factor: number): RGB {
  return [clampByte(c[0] * factor), clampByte(c[1] * factor), clampByte(c[2] * factor)];
}

/**
 * Generates a tileable crisp pixel-art CanvasTexture + derived sculpted NormalMap from a heightfield.
 * Uses NearestFilter for unmistakable voxel/pixel-art cohesion with Blender assets, while keeping
 * rich dark-fantasy surface bevels, mortar grooves, cracks, and subtle stone grain.
 */
function finalizePixelPair(
  size: number,
  albedoData: Uint8ClampedArray,
  heightField: Float32Array,
  normalStrength: number,
  roughness: number,
  metalness: number,
  vertexColors: boolean,
  emissive?: { color: number; intensity: number; useMap?: boolean }
): { mat: THREE.MeshStandardMaterial; map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const colCtx = colCanvas.getContext('2d')!;
  const colImg = colCtx.createImageData(size, size);
  colImg.data.set(albedoData);
  colCtx.putImageData(colImg, 0, 0);

  const map = new THREE.CanvasTexture(colCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.NearestMipmapLinearFilter;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;
  generatedTextures.push(map);

  // Sculpted normal map from tileable heightfield
  const norCanvas = document.createElement('canvas');
  norCanvas.width = size;
  norCanvas.height = size;
  const norCtx = norCanvas.getContext('2d')!;
  const norImg = norCtx.createImageData(size, size);
  const strength = 2.6;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
      const dy = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;
      const len = Math.hypot(dx, dy, 1);
      const idx = (y * size + x) * 4;
      norImg.data[idx] = clampByte((-dx / len * 0.5 + 0.5) * 255);
      norImg.data[idx + 1] = clampByte((-dy / len * 0.5 + 0.5) * 255);
      norImg.data[idx + 2] = clampByte((1 / len * 0.5 + 0.5) * 255);
      norImg.data[idx + 3] = 255;
    }
  }
  norCtx.putImageData(norImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(norCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.magFilter = THREE.NearestFilter;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.anisotropy = maxAnisotropy;
  normalMap.needsUpdate = true;
  generatedTextures.push(normalMap);

  const params: THREE.MeshStandardMaterialParameters = {
    map,
    normalMap,
    normalScale: new THREE.Vector2(normalStrength, normalStrength),
    roughness,
    metalness,
    vertexColors,
  };
  if (emissive) {
    params.emissive = new THREE.Color(emissive.color);
    params.emissiveIntensity = emissive.intensity;
    if (emissive.useMap) params.emissiveMap = map;
  }

  return { mat: new THREE.MeshStandardMaterial(params), map, normalMap };
}

/**
 * Stylized Flagstone / Stone Masonry Generator (64x64 pixel-art blocks with beveled edges,
 * mortar grooves, weathering, cracks, and optional moss/ember crevices).
 */
function buildFlagstoneMaterial(opts: {
  seed: number;
  cols: number;
  rows: number;
  palette: RGB[];
  mortar: RGB;
  moss?: RGB;
  mossChance?: number;
  emberCrevice?: RGB;
  crackChance?: number;
  normalStrength?: number;
  roughness?: number;
  metalness?: number;
  vertexColors?: boolean;
}): THREE.MeshStandardMaterial {
  const size = 64;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const cellW = size / opts.cols;
  const cellH = size / opts.rows;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / cellH);
    const localY = y - row * cellH;
    const rowShift = (row % 2 === 1 ? Math.floor(cellW * 0.5) : 0);

    for (let x = 0; x < size; x++) {
      const sx = (x + rowShift) % size;
      const col = Math.floor(sx / cellW);
      const localX = sx - col * cellW;

      const blockHash = pxHash(col, row, opts.seed);
      const blockHash2 = pxHash(col + 31, row + 17, opts.seed + 5);
      const pxN = pxHash(x, y, opts.seed + 13);

      // Slight organic jitter on mortar width for hand-chiseled look
      const isMortarX = localX === 0 || (localX === cellW - 1 && pxN < 0.25);
      const isMortarY = localY === 0 || (localY === cellH - 1 && pxN < 0.25);
      const isMortar = isMortarX || isMortarY;

      let rgb: RGB;
      let h = 0.65;

      if (isMortar) {
        rgb = shadeRgb(opts.mortar, 0.88 + pxN * 0.24);
        h = 0.1;
        // Occasional moss creeping in damp mortar seams
        if (opts.moss && opts.mossChance && pxHash(x >> 1, y >> 1, opts.seed + 41) < opts.mossChance) {
          rgb = shadeRgb(opts.moss, 0.8 + pxN * 0.35);
          h = 0.26;
        } else if (opts.emberCrevice && pxHash(x >> 1, y >> 1, opts.seed + 59) < 0.08) {
          rgb = opts.emberCrevice;
          h = 0.14;
        }
      } else {
        const baseIdx = Math.floor(blockHash * opts.palette.length) % opts.palette.length;
        rgb = opts.palette[baseIdx];

        // Subtle sculpted bevel: brighter top-left edge, darker bottom-right edge
        let shade = 0.94 + (blockHash2 - 0.5) * 0.14;
        if (localY === 1 || localX === 1) {
          shade *= 1.14;
          h = 0.86;
        } else if (localY >= cellH - 2 || localX >= cellW - 2) {
          shade *= 0.82;
          h = 0.45;
        } else {
          // Subtle dark-fantasy stone micro-grain (low amplitude, crisp pixel texture)
          const grain = (pxN - 0.5) * 0.14 + (pxHash(x >> 1, y >> 1, opts.seed + 77) - 0.5) * 0.1;
          shade *= 1 + grain;
          h = 0.68 + grain * 0.6;
        }

        // Occasional diagonal stone hairline crack inside a tile
        if (
          opts.crackChance &&
          blockHash2 < opts.crackChance &&
          Math.abs(localX - localY - Math.floor((blockHash - 0.5) * 4)) === 0 &&
          localX > 2 &&
          localX < cellW - 2
        ) {
          rgb = shadeRgb(opts.mortar, 1.15);
          h = 0.25;
        } else {
          rgb = shadeRgb(rgb, shade);
        }

        // Moss patches encroaching near stone borders in mossy biomes
        if (
          opts.moss &&
          opts.mossChance &&
          (localY <= 2 || localX <= 2 || localY >= cellH - 2) &&
          pxHash(x >> 1, y >> 1, opts.seed + 91) < opts.mossChance * 0.72
        ) {
          rgb = shadeRgb(opts.moss, 0.85 + pxN * 0.32);
          h = 0.76;
        }
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(rgb[0]);
      data[idx + 1] = clampByte(rgb[1]);
      data[idx + 2] = clampByte(rgb[2]);
      data[idx + 3] = 255;
      hf[y * size + x] = h;
    }
  }

  return finalizePixelPair(
    size,
    data,
    hf,
    opts.normalStrength ?? 0.68,
    opts.roughness ?? 0.84,
    opts.metalness ?? 0.06,
    opts.vertexColors ?? true
  ).mat;
}

/**
 * Stylized Organic Wetlands Floor (64x64 pixel-art mud, moss-grass patches, pebbles & sunken stones).
 * Matches Target Image 2 (Wetlands of the Fallen) with readable bog ground instead of noisy photo mud.
 */
function buildWetlandsFloorMaterial(): THREE.MeshStandardMaterial {
  const size = 64;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const twoPi = Math.PI * 2;

  const mudDark: RGB = [52, 46, 35];
  const mudMid: RGB = [72, 63, 47];
  const mudLight: RGB = [88, 76, 56];
  const grassDark: RGB = [44, 62, 31];
  const grassMid: RGB = [62, 86, 40];
  const grassLight: RGB = [80, 106, 49];
  const stone: RGB = [96, 98, 88];

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      // Seamless smooth biome patch mask quantized to crisp pixel clusters
      const wave =
        0.5 +
        0.28 * Math.sin((nx * 2 + ny * 1) * twoPi + 0.4) +
        0.22 * Math.cos((nx * 1 - ny * 2) * twoPi + 1.2) +
        0.14 * Math.sin((nx * 4 + ny * 3) * twoPi);
      const n1 = pxHash(x, y, 501);
      const n2 = pxHash(x >> 1, y >> 1, 507);
      const patch = wave + (n2 - 0.5) * 0.24;

      let rgb: RGB;
      let h = 0.5;

      if (patch > 0.56) {
        // Damp mossy grass tuft
        rgb = n1 > 0.72 ? grassLight : n1 < 0.28 ? grassDark : grassMid;
        h = 0.72 + (n1 - 0.5) * 0.22;
      } else if (patch > 0.47) {
        // Blended mossy mud edge
        rgb = lerpRgb(mudMid, grassDark, 0.55);
        rgb = shadeRgb(rgb, 0.9 + n1 * 0.2);
        h = 0.56;
      } else {
        // Dark packed swamp mud + occasional sunken flagstone/pebble
        rgb = n1 > 0.74 ? mudLight : n1 < 0.28 ? mudDark : mudMid;
        h = 0.36 + (n1 - 0.5) * 0.16;
      }

      // Scattered sunken mossy paving stones (gives the ruined bog village feel of Target 2!)
      const sx = x % 16;
      const sy = y % 16;
      const cellH = pxHash(Math.floor(x / 16), Math.floor(y / 16), 521);
      if (cellH < 0.32 && sx >= 4 && sx <= 10 && sy >= 4 && sy <= 9) {
        const isEdge = sx === 4 || sx === 10 || sy === 4 || sy === 9;
        rgb = isEdge ? shadeRgb(stone, 0.76) : shadeRgb(stone, 0.92 + n1 * 0.16);
        h = isEdge ? 0.55 : 0.85;
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(rgb[0]);
      data[idx + 1] = clampByte(rgb[1]);
      data[idx + 2] = clampByte(rgb[2]);
      data[idx + 3] = 255;
      hf[y * size + x] = h;
    }
  }

  return finalizePixelPair(size, data, hf, 0.58, 0.88, 0.04, true).mat;
}

/**
 * Stylized Voxel Wood Planks (for wooden props, crates, barrels, bridges).
 */
function buildWoodPlanksMaterial(palette: RGB[], seam: RGB, seed: number): THREE.MeshStandardMaterial {
  const size = 64;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const plankH = 8;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / plankH);
    const ly = y % plankH;
    const rowOff = Math.floor(pxHash(row, 1, seed) * 32);
    for (let x = 0; x < size; x++) {
      const sx = (x + rowOff) % size;
      const isSeam = ly === 0 || sx === 0;
      const n = pxHash(x, y, seed + 11);
      const grain = pxHash(x >> 2, y, seed + 29);

      let rgb: RGB;
      let h = 0.65;
      if (isSeam) {
        rgb = seam;
        h = 0.15;
      } else {
        const base = palette[Math.floor(pxHash(row, sx >> 5, seed + 3) * palette.length) % palette.length];
        let shade = 0.88 + grain * 0.22 + (n - 0.5) * 0.08;
        if (ly === 1) {
          shade *= 1.1;
          h = 0.82;
        } else if (ly === plankH - 1) {
          shade *= 0.84;
          h = 0.45;
        }
        rgb = shadeRgb(base, shade);
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(rgb[0]);
      data[idx + 1] = clampByte(rgb[1]);
      data[idx + 2] = clampByte(rgb[2]);
      data[idx + 3] = 255;
      hf[y * size + x] = h;
    }
  }
  return finalizePixelPair(size, data, hf, 0.55, 0.86, 0.04, false).mat;
}

/**
 * Crisp 32x32 Voxel Water / Swamp Mire Material (NearestFilter, stepped pixel ripples & subtle glint).
 * Replaces blurry smooth sine-wave PMREM water with cohesive voxel animated water!
 */
function buildVoxelWaterMaterial(opts: {
  deep: RGB;
  mid: RGB;
  shallow: RGB;
  ripple: RGB;
  speck?: RGB;
  emissiveHex: number;
  emissiveIntensity: number;
  seed: number;
}): {
  mat: THREE.MeshStandardMaterial;
  tex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
} {
  const size = 32;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const w1 = Math.sin((nx * 2 + ny * 1) * twoPi + opts.seed);
      const w2 = Math.cos((nx * 1 - ny * 3) * twoPi + opts.seed * 1.7);
      const w3 = Math.sin((nx * 4 + ny * 4) * twoPi);
      const v = 0.5 + w1 * 0.24 + w2 * 0.18 + w3 * 0.1;
      const n = pxHash(x, y, opts.seed + 19);

      // Quantized voxel water bands + crisp horizontal pixel wave crests
      let rgb: RGB;
      let h = 0.45;
      const isCrest =
        (y % 8 === 2 && ((x + (y >> 3) * 7) % 10) < 3) ||
        (y % 8 === 6 && ((x + 5 + (y >> 3) * 5) % 12) < 2);

      if (isCrest && v > 0.48) {
        rgb = opts.ripple;
        h = 0.92;
      } else if (opts.speck && n > 0.92 && v < 0.55) {
        // Floating swamp duckweed / moss pixel flecks
        rgb = opts.speck;
        h = 0.72;
      } else if (v > 0.64) {
        rgb = opts.shallow;
        h = 0.65;
      } else if (v > 0.36) {
        rgb = opts.mid;
        h = 0.48;
      } else {
        rgb = opts.deep;
        h = 0.28;
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(rgb[0]);
      data[idx + 1] = clampByte(rgb[1]);
      data[idx + 2] = clampByte(rgb[2]);
      data[idx + 3] = 255;
      hf[y * size + x] = h;
    }
  }

  const pair = finalizePixelPair(size, data, hf, 0.38, 0.34, 0.14, true, {
    color: opts.emissiveHex,
    intensity: opts.emissiveIntensity,
  });

  return { mat: pair.mat, tex: pair.map, normalTex: pair.normalMap };
}

/**
 * Crisp 32x32 Voxel Molten Lava Material (chunky dark basalt crusts + glowing crimson/orange/amber channels).
 * Carefully tuned so bloom produces rich molten orange-red heat WITHOUT blowing out to white!
 */
function buildVoxelLavaMaterial(): {
  mat: THREE.MeshStandardMaterial;
  tex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
} {
  const size = 32;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const twoPi = Math.PI * 2;

  const crustDark: RGB = [28, 16, 20];
  const crustMid: RGB = [46, 22, 24];
  const magmaDarkRed: RGB = [138, 24, 18];
  const magmaOrange: RGB = [228, 82, 18];
  const magmaHotAmber: RGB = [255, 174, 46];

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const n1 = Math.sin((nx * 2 + ny * 1) * twoPi + Math.cos(ny * 2 * twoPi) * 1.15);
      const n2 = Math.cos((nx * 2 - ny * 3) * twoPi + Math.sin(nx * 2 * twoPi) * 0.95);
      const n3 = Math.sin((nx * 4 + ny * 4) * twoPi) * 0.35;
      const ridge = 1 - Math.abs(n1 * 0.55 + n2 * 0.38 + n3 * 0.22);
      const jitter = (pxHash(x, y, 811) - 0.5) * 0.1;
      const heat = Math.max(0, Math.min(1, Math.pow(Math.max(0, ridge), 1.8) + jitter));

      let rgb: RGB;
      let h: number;
      if (heat > 0.78) {
        rgb = magmaHotAmber;
        h = 0.2;
      } else if (heat > 0.54) {
        rgb = magmaOrange;
        h = 0.28;
      } else if (heat > 0.36) {
        rgb = magmaDarkRed;
        h = 0.42;
      } else if (heat > 0.22) {
        rgb = crustMid;
        h = 0.78;
      } else {
        rgb = crustDark;
        h = 0.92;
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(rgb[0]);
      data[idx + 1] = clampByte(rgb[1]);
      data[idx + 2] = clampByte(rgb[2]);
      data[idx + 3] = 255;
      hf[y * size + x] = h;
    }
  }

  const pair = finalizePixelPair(size, data, hf, 0.45, 0.55, 0.06, true, {
    color: 0xff5a18,
    intensity: 1.15, // rich molten glow in bloom without blinding white blowout!
    useMap: true,
  });

  return { mat: pair.mat, tex: pair.map, normalTex: pair.normalMap };
}

const biomeCache = new Map<BiomeId, BiomeMaterialSet>();

export function getBiomeMaterials(biome: BiomeId): BiomeMaterialSet {
  const cached = biomeCache.get(biome);
  if (cached) return cached;

  let set: BiomeMaterialSet;

  if (biome === 'camp') {
    const water = buildVoxelWaterMaterial({
      deep: [18, 36, 52],
      mid: [26, 52, 72],
      shallow: [38, 70, 94],
      ripple: [86, 134, 162],
      emissiveHex: 0x0e2838,
      emissiveIntensity: 0.22,
      seed: 11,
    });
    set = {
      floor: buildFlagstoneMaterial({
        seed: 101,
        cols: 4,
        rows: 4,
        palette: [
          [116, 100, 82],
          [128, 110, 90],
          [102, 88, 72],
          [110, 98, 86],
        ],
        mortar: [44, 38, 32],
        moss: [66, 84, 44],
        mossChance: 0.1,
        crackChance: 0.2,
        normalStrength: 0.62,
        roughness: 0.86,
      }),
      wall: buildFlagstoneMaterial({
        seed: 102,
        cols: 4,
        rows: 8,
        palette: [
          [104, 88, 74],
          [118, 100, 84],
          [92, 78, 66],
        ],
        mortar: [40, 34, 29],
        moss: [64, 82, 42],
        mossChance: 0.12,
        normalStrength: 0.72,
        roughness: 0.9,
      }),
      wallCap: buildFlagstoneMaterial({
        seed: 103,
        cols: 4,
        rows: 4,
        palette: [
          [92, 79, 68],
          [106, 92, 78],
        ],
        mortar: [36, 31, 26],
        normalStrength: 0.55,
        roughness: 0.92,
      }),
      hazard: water.mat,
      hazardTexture: water.tex,
      hazardNormalTexture: water.normalTex,
    };
  } else if (biome === 'crypt') {
    const water = buildVoxelWaterMaterial({
      deep: [15, 28, 36],
      mid: [22, 42, 52],
      shallow: [32, 58, 68],
      ripple: [72, 112, 124],
      emissiveHex: 0x0c2430,
      emissiveIntensity: 0.24,
      seed: 29,
    });
    set = {
      floor: buildFlagstoneMaterial({
        seed: 201,
        cols: 4,
        rows: 4,
        palette: [
          [90, 92, 102],
          [102, 104, 114],
          [82, 83, 92],
          [96, 91, 88], // warm stone variation like Target 1!
        ],
        mortar: [32, 34, 42],
        moss: [58, 74, 46],
        mossChance: 0.14,
        crackChance: 0.35,
        normalStrength: 0.72,
        roughness: 0.82,
      }),
      wall: buildFlagstoneMaterial({
        seed: 202,
        cols: 4,
        rows: 8,
        palette: [
          [80, 86, 100],
          [94, 100, 116],
          [70, 75, 88],
          [86, 88, 98],
        ],
        mortar: [28, 30, 38],
        moss: [54, 70, 44],
        mossChance: 0.18,
        crackChance: 0.25,
        normalStrength: 0.78,
        roughness: 0.88,
      }),
      wallCap: buildFlagstoneMaterial({
        seed: 203,
        cols: 4,
        rows: 4,
        palette: [
          [70, 76, 90],
          [82, 88, 102],
        ],
        mortar: [26, 28, 36],
        normalStrength: 0.58,
        roughness: 0.9,
      }),
      hazard: water.mat,
      hazardTexture: water.tex,
      hazardNormalTexture: water.normalTex,
    };
  } else if (biome === 'wetlands') {
    const mire = buildVoxelWaterMaterial({
      deep: [16, 30, 20],
      mid: [24, 46, 30],
      shallow: [36, 64, 40],
      ripple: [84, 122, 88],
      speck: [68, 102, 46],
      emissiveHex: 0x0e2818,
      emissiveIntensity: 0.24,
      seed: 53,
    });
    set = {
      floor: buildWetlandsFloorMaterial(),
      wall: buildFlagstoneMaterial({
        seed: 302,
        cols: 4,
        rows: 8,
        palette: [
          [84, 90, 80],
          [98, 102, 90],
          [72, 78, 68],
        ],
        mortar: [32, 38, 28],
        moss: [66, 92, 42],
        mossChance: 0.48,
        crackChance: 0.3,
        normalStrength: 0.72,
        roughness: 0.9,
      }),
      wallCap: buildFlagstoneMaterial({
        seed: 303,
        cols: 4,
        rows: 4,
        palette: [
          [76, 86, 68],
          [88, 98, 76],
        ],
        mortar: [30, 36, 26],
        moss: [74, 104, 46],
        mossChance: 0.55,
        normalStrength: 0.58,
        roughness: 0.92,
      }),
      hazard: mire.mat,
      hazardTexture: mire.tex,
      hazardNormalTexture: mire.normalTex,
    };
  } else {
    // Abyssal Crucible — readable dark charcoal basalt that catches warm lava bounce light!
    const lava = buildVoxelLavaMaterial();
    set = {
      floor: buildFlagstoneMaterial({
        seed: 401,
        cols: 4,
        rows: 4,
        palette: [
          [84, 78, 86],
          [96, 88, 98],
          [72, 66, 76],
          [88, 76, 80],
        ],
        mortar: [30, 24, 30],
        emberCrevice: [152, 52, 24],
        crackChance: 0.4,
        normalStrength: 0.72,
        roughness: 0.8,
        metalness: 0.1,
      }),
      wall: buildFlagstoneMaterial({
        seed: 402,
        cols: 4,
        rows: 8,
        palette: [
          [82, 70, 78],
          [94, 80, 88],
          [68, 58, 66],
          [88, 72, 74],
        ],
        mortar: [28, 20, 24],
        emberCrevice: [148, 48, 22],
        crackChance: 0.32,
        normalStrength: 0.78,
        roughness: 0.86,
        metalness: 0.1,
      }),
      wallCap: buildFlagstoneMaterial({
        seed: 403,
        cols: 4,
        rows: 4,
        palette: [
          [72, 60, 66],
          [84, 68, 74],
        ],
        mortar: [26, 18, 22],
        normalStrength: 0.6,
        roughness: 0.88,
        metalness: 0.08,
      }),
      hazard: lava.mat,
      hazardTexture: lava.tex,
      hazardNormalTexture: lava.normalTex,
    };
  }

  biomeCache.set(biome, set);
  return set;
}

const lazyPropCache: Partial<SharedPropMaterials> = {};
let propProxy: SharedPropMaterials | null = null;

export function getSharedPropMaterials(): SharedPropMaterials {
  if (propProxy) return propProxy;
  propProxy = {
    get carvedStone() {
      return (lazyPropCache.carvedStone ??= buildFlagstoneMaterial({
        seed: 601,
        cols: 4,
        rows: 4,
        palette: [
          [96, 100, 112],
          [110, 114, 126],
          [84, 88, 100],
        ],
        mortar: [36, 38, 46],
        normalStrength: 0.6,
        roughness: 0.86,
        vertexColors: false,
      }));
    },
    get darkStone() {
      return (lazyPropCache.darkStone ??= buildFlagstoneMaterial({
        seed: 602,
        cols: 4,
        rows: 4,
        palette: [
          [74, 66, 78],
          [86, 76, 90],
          [62, 56, 68],
        ],
        mortar: [26, 22, 30],
        normalStrength: 0.62,
        roughness: 0.84,
        metalness: 0.1,
        vertexColors: false,
      }));
    },
    get mossyStone() {
      return (lazyPropCache.mossyStone ??= buildFlagstoneMaterial({
        seed: 603,
        cols: 4,
        rows: 4,
        palette: [
          [88, 94, 84],
          [100, 106, 94],
        ],
        mortar: [32, 38, 28],
        moss: [66, 94, 42],
        mossChance: 0.45,
        normalStrength: 0.6,
        roughness: 0.88,
        vertexColors: false,
      }));
    },
    get brickAccent() {
      return (lazyPropCache.brickAccent ??= buildFlagstoneMaterial({
        seed: 604,
        cols: 4,
        rows: 8,
        palette: [
          [116, 92, 82],
          [128, 102, 90],
          [100, 80, 72],
        ],
        mortar: [40, 32, 28],
        normalStrength: 0.6,
        roughness: 0.88,
        vertexColors: false,
      }));
    },
    get woodPlank() {
      return (lazyPropCache.woodPlank ??= buildWoodPlanksMaterial(
        [
          [118, 86, 58],
          [134, 98, 66],
          [104, 74, 48],
        ],
        [44, 30, 20],
        605
      ));
    },
    get darkWood() {
      return (lazyPropCache.darkWood ??= buildWoodPlanksMaterial(
        [
          [78, 58, 42],
          [92, 68, 48],
          [64, 48, 34],
        ],
        [30, 22, 16],
        606
      ));
    },
    get mudDirt() {
      return (lazyPropCache.mudDirt ??= buildWetlandsFloorMaterial());
    },
    get bone() {
      return (lazyPropCache.bone ??= new THREE.MeshStandardMaterial({
        color: 0xddd4c2,
        roughness: 0.72,
        metalness: 0.04,
      }));
    },
    get ironMetal() {
      return (lazyPropCache.ironMetal ??= new THREE.MeshStandardMaterial({
        color: 0x454d5e,
        roughness: 0.42,
        metalness: 0.28,
      }));
    },
  };
  return propProxy;
}

// Organic wet blood / ichor / scorch splatter texture (replaces flat squares!)
let splatterAlphaTex: THREE.CanvasTexture | null = null;

function getSplatterAlphaTexture(): THREE.CanvasTexture {
  if (splatterAlphaTex) return splatterAlphaTex;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  const blobs: Array<[number, number, number, number]> = [
    [0, 0, 26, 0.94],
    [-12, -8, 17, 0.9],
    [14, 6, 15, 0.88],
    [-6, 15, 13, 0.85],
    [10, -14, 12, 0.84],
    [-26, 4, 9, 0.8],
    [28, -4, 8, 0.78],
    [4, 29, 7, 0.76],
    [-20, -24, 7, 0.75],
    [26, 22, 6, 0.72],
    [-34, -14, 5, 0.7],
    [36, 10, 4.5, 0.68],
    [-10, 38, 4.5, 0.65],
    [22, -32, 4, 0.65],
    [-38, 20, 3.8, 0.62],
    [42, -18, 3.5, 0.6],
    [-4, -40, 4, 0.62],
  ];

  for (const [dx, dy, r, a] of blobs) {
    const grad = ctx.createRadialGradient(cx + dx, cy + dy, r * 0.2, cx + dx, cy + dy, r);
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(0.75, `rgba(255,255,255,${a * 0.85})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  splatterAlphaTex = new THREE.CanvasTexture(c);
  splatterAlphaTex.needsUpdate = true;
  return splatterAlphaTex;
}

const decalMatCache = new Map<number, THREE.MeshStandardMaterial>();

export function getSplatterDecalMaterial(colorHex: number): THREE.MeshStandardMaterial {
  const cached = decalMatCache.get(colorHex);
  if (cached) return cached;
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    alphaMap: getSplatterAlphaTexture(),
    transparent: true,
    opacity: 0.86,
    roughness: 0.22,
    metalness: 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  decalMatCache.set(colorHex, mat);
  return mat;
}
