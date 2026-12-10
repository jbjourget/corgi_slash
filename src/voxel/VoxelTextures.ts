import * as THREE from 'three';
import type { BiomeId } from '../types';

export interface BiomeMaterialSet {
  floor: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  wallCap: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  hazardTexture: THREE.CanvasTexture;
}

export interface SharedPropMaterials {
  carvedStone: THREE.MeshStandardMaterial;
  darkStone: THREE.MeshStandardMaterial;
  woodPlank: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial;
  ironMetal: THREE.MeshStandardMaterial;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makePixelCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function toPixelTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeat = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function shadeHex(hex: number, delta: number): string {
  const r = Math.max(0, Math.min(255, ((hex >> 16) & 255) + delta));
  const g = Math.max(0, Math.min(255, ((hex >> 8) & 255) + delta));
  const b = Math.max(0, Math.min(255, (hex & 255) + delta));
  return `rgb(${r},${g},${b})`;
}

/**
 * Generates crisp 32x32 pixel-art flagstone PBR maps (albedo + bump + roughness)
 * with recessed mortar grooves, pixel grit, cracks, and optional damp/moss/ember accents.
 */
function buildFlagstonePBR(
  baseHex: number,
  mortarHex: number,
  accentHex: number | null,
  accentRate: number,
  seed: number,
  baseRoughness = 0.84
): THREE.MeshStandardMaterial {
  const size = 32;
  const rand = seededRand(seed);
  const [albedoC, aCtx] = makePixelCanvas(size);
  const [bumpC, bCtx] = makePixelCanvas(size);
  const [roughC, rCtx] = makePixelCanvas(size);

  // Fill stone base with subtle micro-pixel grain
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const jitter = Math.floor((rand() - 0.5) * 18);
      aCtx.fillStyle = shadeHex(baseHex, jitter);
      aCtx.fillRect(x, y, 1, 1);

      const bVal = 175 + Math.floor((rand() - 0.5) * 32);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(x, y, 1, 1);

      const rVal = Math.round(baseRoughness * 255) + Math.floor((rand() - 0.5) * 26);
      const rc = Math.max(60, Math.min(250, rVal));
      rCtx.fillStyle = `rgb(${rc},${rc},${rc})`;
      rCtx.fillRect(x, y, 1, 1);
    }
  }

  // Flagstone mortar grid (2x2 uneven gothic flagstones per tile!)
  const drawMortarLine = (x: number, y: number, w: number, h: number) => {
    aCtx.fillStyle = shadeHex(mortarHex, -6);
    aCtx.fillRect(x, y, w, h);
    bCtx.fillStyle = 'rgb(36,36,36)';
    bCtx.fillRect(x, y, w, h);
    rCtx.fillStyle = 'rgb(240,240,240)';
    rCtx.fillRect(x, y, w, h);
  };

  drawMortarLine(0, 0, size, 1);
  drawMortarLine(0, 15, size, 2);
  drawMortarLine(0, 0, 1, size);
  drawMortarLine(16, 0, 2, 16);
  drawMortarLine(9, 16, 2, 16);

  // Subtle top bevel highlight along stone edges
  aCtx.fillStyle = 'rgba(255,255,255,0.08)';
  aCtx.fillRect(1, 1, 15, 1);
  aCtx.fillRect(18, 1, 14, 1);
  aCtx.fillRect(1, 17, 8, 1);
  aCtx.fillRect(11, 17, 21, 1);

  // Pixel cracks
  for (let c = 0; c < 3; c++) {
    let cx = 3 + Math.floor(rand() * 25);
    let cy = 3 + Math.floor(rand() * 25);
    for (let s = 0; s < 5; s++) {
      aCtx.fillStyle = shadeHex(mortarHex, -10);
      aCtx.fillRect(cx, cy, 1, 1);
      bCtx.fillStyle = 'rgb(50,50,50)';
      bCtx.fillRect(cx, cy, 1, 1);
      cx = Math.max(1, Math.min(30, cx + (rand() < 0.5 ? 1 : -1)));
      cy = Math.max(1, Math.min(30, cy + (rand() < 0.5 ? 1 : 0)));
    }
  }

  // Biome accents (damp puddles / swamp moss / abyssal ember fissures!)
  if (accentHex !== null && accentRate > 0) {
    const patches = Math.floor(accentRate * 14);
    for (let p = 0; p < patches; p++) {
      const px = 2 + Math.floor(rand() * 26);
      const py = 2 + Math.floor(rand() * 26);
      const pw = 2 + Math.floor(rand() * 3);
      const ph = 2 + Math.floor(rand() * 3);
      aCtx.fillStyle = shadeHex(accentHex, Math.floor((rand() - 0.5) * 16));
      aCtx.fillRect(px, py, pw, ph);
      // Damp moss or puddle gloss
      rCtx.fillStyle = 'rgb(75,75,75)';
      rCtx.fillRect(px, py, pw, ph);
    }
  }

  return new THREE.MeshStandardMaterial({
    map: toPixelTexture(albedoC, true),
    bumpMap: toPixelTexture(bumpC, false),
    bumpScale: 0.16,
    roughnessMap: toPixelTexture(roughC, false),
    roughness: 1.0,
    metalness: 0.08,
    vertexColors: true, // Used for Baked Per-Vertex Ambient Occlusion!
    flatShading: true,
  });
}

/**
 * Generates coursed gothic masonry brick wall PBR maps (32x32).
 */
function buildMasonryWallPBR(
  brickHex: number,
  mortarHex: number,
  mossHex: number | null,
  seed: number
): THREE.MeshStandardMaterial {
  const size = 32;
  const rand = seededRand(seed);
  const [albedoC, aCtx] = makePixelCanvas(size);
  const [bumpC, bCtx] = makePixelCanvas(size);

  // Mortar background
  aCtx.fillStyle = shadeHex(mortarHex, -4);
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(40,40,40)';
  bCtx.fillRect(0, 0, size, size);

  // 4 staggered brick courses
  const rows = 4;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 8;
    for (let c = -1; c < 3; c++) {
      const bx = c * 16 + offset;
      const by = r * rowH;
      const bw = 15;
      const bh = rowH - 1;
      const tone = Math.floor((rand() - 0.5) * 20);

      for (let py = by + 1; py < by + bh; py++) {
        for (let px = bx + 1; px < bx + bw; px++) {
          const wx = ((px % size) + size) % size;
          const wy = ((py % size) + size) % size;
          const grit = Math.floor((rand() - 0.5) * 14);
          aCtx.fillStyle = shadeHex(brickHex, tone + grit);
          aCtx.fillRect(wx, wy, 1, 1);

          const bv = 180 + Math.floor((rand() - 0.5) * 30);
          bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bCtx.fillRect(wx, wy, 1, 1);
        }
      }

      // Top highlight edge of brick
      aCtx.fillStyle = 'rgba(255,255,255,0.09)';
      for (let px = bx + 1; px < bx + bw; px++) {
        aCtx.fillRect(((px % size) + size) % size, by + 1, 1, 1);
      }
    }
  }

  if (mossHex !== null) {
    for (let i = 0; i < 16; i++) {
      const mx = Math.floor(rand() * 30);
      const my = 18 + Math.floor(rand() * 13);
      aCtx.fillStyle = shadeHex(mossHex, Math.floor((rand() - 0.5) * 14));
      aCtx.fillRect(mx, my, 2, 2);
    }
  }

  return new THREE.MeshStandardMaterial({
    map: toPixelTexture(albedoC, true),
    bumpMap: toPixelTexture(bumpC, false),
    bumpScale: 0.22,
    roughness: 0.88,
    metalness: 0.08,
    vertexColors: true,
    flatShading: true,
  });
}

/**
 * Generates animated shimmering water / toxic mire / molten lava hazard PBR texture.
 */
function buildHazardMaterial(biome: BiomeId): {
  mat: THREE.MeshStandardMaterial;
  tex: THREE.CanvasTexture;
} {
  const size = 32;
  const rand = seededRand(biome === 'abyss' ? 999 : biome === 'wetlands' ? 777 : 555);
  const [c, ctx] = makePixelCanvas(size);

  if (biome === 'abyss') {
    // Glowing molten magma with dark floating obsidian crust chunks!
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const wave = Math.sin(x * 0.35 + y * 0.2) + Math.cos(y * 0.4 - x * 0.15);
        if (wave > 0.7) ctx.fillStyle = '#fef08a';
        else if (wave > -0.1) ctx.fillStyle = '#f97316';
        else if (wave > -0.8) ctx.fillStyle = '#dc2626';
        else ctx.fillStyle = '#291518';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    const tex = toPixelTexture(c, true, 1);
    return {
      tex,
      mat: new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(0xff6b2b),
        emissiveIntensity: 1.7,
        roughness: 0.35,
        metalness: 0.1,
        vertexColors: true,
      }),
    };
  }

  const base = biome === 'wetlands' ? 0x1e4430 : 0x16303f;
  const hi = biome === 'wetlands' ? 0x34d399 : 0x38bdf8;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ripple = Math.sin(x * 0.45 + Math.sin(y * 0.35) * 2);
      ctx.fillStyle = ripple > 0.72 && rand() < 0.55 ? shadeHex(hi, -30) : shadeHex(base, Math.floor((rand() - 0.5) * 14));
      ctx.fillRect(x, y, 1, 1);
    }
  }
  const tex = toPixelTexture(c, true, 1);
  return {
    tex,
    mat: new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(biome === 'wetlands' ? 0x15803d : 0x0c4a6e),
      emissiveIntensity: biome === 'wetlands' ? 0.5 : 0.35,
      roughness: 0.14, // Wet reflective surface catching torchlight!
      metalness: 0.48,
      vertexColors: true,
    }),
  };
}

function buildWoodPlankMaterial(baseHex: number, seed: number): THREE.MeshStandardMaterial {
  const size = 16;
  const rand = seededRand(seed);
  const [c, ctx] = makePixelCanvas(size);
  const [b, bCtx] = makePixelCanvas(size);

  for (let y = 0; y < size; y++) {
    const isSeam = y % 4 === 0;
    for (let x = 0; x < size; x++) {
      const grain = Math.floor((rand() - 0.5) * 16);
      ctx.fillStyle = isSeam ? shadeHex(baseHex, -34) : shadeHex(baseHex, grain);
      ctx.fillRect(x, y, 1, 1);
      const bv = isSeam ? 45 : 180 + grain;
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 1, 1);
    }
  }

  return new THREE.MeshStandardMaterial({
    map: toPixelTexture(c, true),
    bumpMap: toPixelTexture(b, false),
    bumpScale: 0.14,
    roughness: 0.85,
    metalness: 0.05,
    flatShading: true,
  });
}

function buildSpeckledMaterial(
  baseHex: number,
  seed: number,
  roughness: number,
  metalness: number
): THREE.MeshStandardMaterial {
  const size = 16;
  const rand = seededRand(seed);
  const [c, ctx] = makePixelCanvas(size);
  const [b, bCtx] = makePixelCanvas(size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const g = Math.floor((rand() - 0.5) * 20);
      ctx.fillStyle = shadeHex(baseHex, g);
      ctx.fillRect(x, y, 1, 1);
      const bv = 165 + g * 2;
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 1, 1);
    }
  }

  return new THREE.MeshStandardMaterial({
    map: toPixelTexture(c, true),
    bumpMap: toPixelTexture(b, false),
    bumpScale: 0.12,
    roughness,
    metalness,
    flatShading: true,
  });
}

const biomeMatCache = new Map<BiomeId, BiomeMaterialSet>();
let sharedPropsCache: SharedPropMaterials | null = null;

export function getBiomeMaterials(biome: BiomeId): BiomeMaterialSet {
  const cached = biomeMatCache.get(biome);
  if (cached) return cached;

  let set: BiomeMaterialSet;
  if (biome === 'crypt') {
    const haz = buildHazardMaterial('crypt');
    set = {
      floor: buildFlagstonePBR(0x524d5c, 0x1e1a24, 0x2b3e4f, 0.35, 101, 0.78),
      wall: buildMasonryWallPBR(0x454050, 0x191620, 0x2d3c30, 102),
      wallCap: buildFlagstonePBR(0x3a3544, 0x16131c, null, 0, 103, 0.86),
      hazard: haz.mat,
      hazardTexture: haz.tex,
    };
  } else if (biome === 'wetlands') {
    const haz = buildHazardMaterial('wetlands');
    set = {
      floor: buildFlagstonePBR(0x4f523e, 0x22261b, 0x355c34, 0.7, 201, 0.64),
      wall: buildMasonryWallPBR(0x444c3c, 0x1c2118, 0x366434, 202),
      wallCap: buildFlagstonePBR(0x3c4634, 0x181d15, 0x3b6e39, 0.5, 203, 0.82),
      hazard: haz.mat,
      hazardTexture: haz.tex,
    };
  } else if (biome === 'abyss') {
    const haz = buildHazardMaterial('abyss');
    set = {
      floor: buildFlagstonePBR(0x473945, 0x1b121b, 0xb8371c, 0.32, 301, 0.8),
      wall: buildMasonryWallPBR(0x3d2a38, 0x180f18, null, 302),
      wallCap: buildFlagstonePBR(0x30212e, 0x140d14, 0x8f2419, 0.2, 303, 0.85),
      hazard: haz.mat,
      hazardTexture: haz.tex,
    };
  } else {
    // Camp / Hideout warm sanctuary stone
    const haz = buildHazardMaterial('crypt');
    set = {
      floor: buildFlagstonePBR(0x63594d, 0x29221c, 0x45583a, 0.25, 401, 0.78),
      wall: buildMasonryWallPBR(0x52483e, 0x221c17, 0x3f5436, 402),
      wallCap: buildFlagstonePBR(0x473f36, 0x1d1713, null, 0, 403, 0.84),
      hazard: haz.mat,
      hazardTexture: haz.tex,
    };
  }

  biomeMatCache.set(biome, set);
  return set;
}

export function getSharedPropMaterials(): SharedPropMaterials {
  if (sharedPropsCache) return sharedPropsCache;
  sharedPropsCache = {
    carvedStone: buildSpeckledMaterial(0x635d6e, 501, 0.82, 0.12),
    darkStone: buildSpeckledMaterial(0x3b3644, 502, 0.88, 0.1),
    woodPlank: buildWoodPlankMaterial(0x704929, 503),
    darkWood: buildWoodPlankMaterial(0x452b18, 504),
    bone: buildSpeckledMaterial(0xdfd8c8, 505, 0.74, 0.08),
    ironMetal: buildSpeckledMaterial(0x5c6675, 506, 0.38, 0.78),
  };
  return sharedPropsCache;
}
