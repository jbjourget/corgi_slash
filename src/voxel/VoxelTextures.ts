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

const loader = new THREE.TextureLoader();
const textureCache = new Map<string, THREE.Texture>();
const BASE_TEX_URL = `${import.meta.env.BASE_URL}textures/`;

let maxAnisotropy = 8;
let waterEnvMap: THREE.Texture | null = null;
const reflectiveMats: THREE.MeshStandardMaterial[] = [];

export function setWaterEnvMap(envTex: THREE.Texture): void {
  waterEnvMap = envTex;
  for (const m of reflectiveMats) {
    m.envMap = envTex;
    m.needsUpdate = true;
  }
}

export function setTextureAnisotropy(maxAniso: number): void {
  maxAnisotropy = Math.max(1, Math.min(8, maxAniso));
  for (const tex of textureCache.values()) {
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
  }
}

let fallbackDiffCanvas: HTMLCanvasElement | null = null;
function getFallbackDiffCanvas(): HTMLCanvasElement {
  if (fallbackDiffCanvas) return fallbackDiffCanvas;
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 2;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#555260';
  ctx.fillRect(0, 0, 2, 2);
  fallbackDiffCanvas = c;
  return c;
}

function pixelateToHdVoxelCanvas(img: HTMLImageElement, targetRes: number, boostContrast: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = targetRes;
  c.height = targetRes;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(img, 0, 0, targetRes, targetRes);

  if (boostContrast) {
    const id = ctx.getImageData(0, 0, targetRes, targetRes);
    const d = id.data;
    // Slight dark-fantasy micro-contrast so voxel stone blocks pop sharply
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.max(0, Math.min(255, Math.round((d[i] - 110) * 1.16 + 110)));
      d[i + 1] = Math.max(0, Math.min(255, Math.round((d[i + 1] - 110) * 1.16 + 110)));
      d[i + 2] = Math.max(0, Math.min(255, Math.round((d[i + 2] - 110) * 1.16 + 110)));
    }
    ctx.putImageData(id, 0, 0);
  }
  return c;
}

function loadPbrMap(pack: string, kind: 'diff' | 'nor_gl' | 'arm' | 'rough', isColor: boolean): THREE.Texture {
  const key = `${pack}/${kind}`;
  const existing = textureCache.get(key);
  if (existing) return existing;

  const url = `${BASE_TEX_URL}${pack}/${kind}.webp`;
  const tex = loader.load(url, (loadedTex) => {
    const srcImg = loadedTex.image as HTMLImageElement;
    if (srcImg && srcImg.width > 128) {
      // HD-Voxel texel quantization: keeps Poly Haven's rich stone/brick composition + PBR normals,
      // while showing crisp micro-voxel texels (~4cm squares) instead of smooth photo blur!
      const gridRes = kind === 'nor_gl' ? 128 : 96;
      (loadedTex as THREE.Texture<unknown>).image = pixelateToHdVoxelCanvas(srcImg, gridRes, isColor);
      loadedTex.magFilter = THREE.NearestFilter;
      loadedTex.minFilter = THREE.NearestMipmapLinearFilter;
      loadedTex.needsUpdate = true;
    }
  });
  if (isColor) {
    // Neutral fallback color while WebP streams in so geometry never flashes pitch black
    (tex as THREE.Texture<unknown>).image = getFallbackDiffCanvas();
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;
  textureCache.set(key, tex);
  return tex;
}

interface PackConfig {
  pack: string;
  hasArm: boolean;
  hasRough?: boolean;
  tint?: number;
  normalStrength?: number;
  roughness?: number;
  metalness?: number;
  vertexColors?: boolean;
  repeat?: number;
}

function createPolyHavenMaterial(cfg: PackConfig): THREE.MeshStandardMaterial {
  const map = loadPbrMap(cfg.pack, 'diff', true);
  const normalMap = loadPbrMap(cfg.pack, 'nor_gl', false);

  if (cfg.repeat && cfg.repeat !== 1) {
    map.repeat.set(cfg.repeat, cfg.repeat);
    normalMap.repeat.set(cfg.repeat, cfg.repeat);
  }

  const params: THREE.MeshStandardMaterialParameters = {
    color: cfg.tint ?? 0xffffff,
    map,
    normalMap,
    normalScale: new THREE.Vector2(cfg.normalStrength ?? 1.35, cfg.normalStrength ?? 1.35),
    roughness: cfg.roughness ?? 0.92,
    metalness: cfg.metalness ?? 0.08,
    vertexColors: cfg.vertexColors ?? true,
  };

  if (cfg.hasArm) {
    const arm = loadPbrMap(cfg.pack, 'arm', false);
    if (cfg.repeat && cfg.repeat !== 1) arm.repeat.set(cfg.repeat, cfg.repeat);
    arm.channel = 0;
    params.roughnessMap = arm;
    params.metalnessMap = arm;
    params.aoMap = arm;
    params.aoMapIntensity = 0.65;
  } else if (cfg.hasRough) {
    const rough = loadPbrMap(cfg.pack, 'rough', false);
    if (cfg.repeat && cfg.repeat !== 1) rough.repeat.set(cfg.repeat, cfg.repeat);
    params.roughnessMap = rough;
  }

  return new THREE.MeshStandardMaterial(params);
}

/**
 * Generates a tileable 256x256 organic wave normal map so dark dungeon water & swamp mire
 * catch crisp specular reflections from torches, spells, and moonlight!
 */
function buildWaterRippleNormalMap(seed: number): THREE.CanvasTexture {
  const size = 256;
  const hField = new Float32Array(size * size);

  // Seamless periodic multi-wave height field
  const waves = [
    { fx: 2, fy: 3, amp: 0.42, ph: seed * 0.7 },
    { fx: 5, fy: -2, amp: 0.28, ph: seed * 1.3 },
    { fx: -4, fy: 6, amp: 0.18, ph: seed * 2.1 },
    { fx: 8, fy: 7, amp: 0.12, ph: seed * 3.7 },
    { fx: -9, fy: -5, amp: 0.09, ph: seed * 5.2 },
  ];

  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      let h = 0;
      for (const w of waves) {
        h += Math.sin((nx * w.fx + ny * w.fy) * twoPi + w.ph) * w.amp;
      }
      hField[y * size + x] = h;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const strength = 2.4;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (hField[y * size + xp] - hField[y * size + xm]) * strength;
      const dy = (hField[yp * size + x] - hField[ym * size + x]) * strength;
      const len = Math.hypot(dx, dy, 1);
      const nx = -dx / len;
      const ny = -dy / len;
      const nz = 1 / len;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Subtle murky depth color texture for dark reflective dungeon water / swamp mire.
 */
function buildDarkWaterColorMap(baseRgb: [number, number, number], accentRgb: [number, number, number]): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const v =
        0.5 +
        0.24 * Math.sin((nx * 2 + ny * 3) * twoPi) +
        0.16 * Math.cos((nx * 4 - ny * 2) * twoPi) +
        0.1 * Math.sin((nx * 6 + ny * 5) * twoPi);
      const t = Math.max(0, Math.min(1, v));
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(baseRgb[0] + (accentRgb[0] - baseRgb[0]) * t);
      img.data[idx + 1] = Math.round(baseRgb[1] + (accentRgb[1] - baseRgb[1]) * t);
      img.data[idx + 2] = Math.round(baseRgb[2] + (accentRgb[2] - baseRgb[2]) * t);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-res 256x256 incandescent abyssal lava texture with cooling basalt crusts & glowing orange veins.
 */
function buildMoltenLavaMaterial(): {
  mat: THREE.MeshStandardMaterial;
  tex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
} {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const n1 = Math.sin((nx * 2 + ny * 1) * twoPi + Math.cos(ny * 3 * twoPi) * 1.4);
      const n2 = Math.cos((nx * 3 - ny * 4) * twoPi + Math.sin(nx * 2 * twoPi) * 1.1);
      const n3 = Math.sin((nx * 6 + ny * 5) * twoPi) * 0.45;
      const ridge = 1 - Math.abs(n1 * 0.55 + n2 * 0.35 + n3 * 0.25);
      const heat = Math.pow(Math.max(0, Math.min(1, ridge)), 2.0);

      let r = 28;
      let g = 14;
      let b = 18;
      if (heat > 0.76) {
        r = 255;
        g = 240;
        b = 135;
      } else if (heat > 0.5) {
        r = 248;
        g = 112;
        b = 26;
      } else if (heat > 0.32) {
        r = 165;
        g = 34;
        b = 18;
      } else if (heat > 0.2) {
        r = 72;
        g = 20;
        b = 20;
      }
      const idx = (y * size + x) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;

  const normalTex = buildWaterRippleNormalMap(91);

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xff5a18),
    emissiveMap: tex,
    emissiveIntensity: 2.25,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.42,
    metalness: 0.08,
    vertexColors: true,
  });

  return { mat, tex, normalTex };
}

function buildDarkReflectiveWaterMaterial(
  baseRgb: [number, number, number],
  accentRgb: [number, number, number],
  emissiveHex: number,
  emissiveIntensity: number,
  seed: number
): {
  mat: THREE.MeshStandardMaterial;
  tex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
} {
  const tex = buildDarkWaterColorMap(baseRgb, accentRgb);
  const normalTex = buildWaterRippleNormalMap(seed);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.3, 0.3),
    roughness: 0.25,
    metalness: 0.16,
    envMap: waterEnvMap,
    envMapIntensity: 0.34,
    emissive: new THREE.Color(emissiveHex),
    emissiveIntensity,
    vertexColors: true,
  });
  reflectiveMats.push(mat);
  return { mat, tex, normalTex };
}

const biomeCache = new Map<BiomeId, BiomeMaterialSet>();

export function getBiomeMaterials(biome: BiomeId): BiomeMaterialSet {
  const cached = biomeCache.get(biome);
  if (cached) return cached;

  let set: BiomeMaterialSet;

  if (biome === 'camp') {
    const water = buildDarkReflectiveWaterMaterial([14, 30, 42], [28, 56, 72], 0x0b2533, 0.22, 11);
    set = {
      floor: createPolyHavenMaterial({
        pack: 'cobblestone_floor_03',
        hasArm: false,
        hasRough: true,
        tint: 0xbdaea0,
        normalStrength: 1.4,
        roughness: 0.9,
        metalness: 0.06,
      }),
      wall: createPolyHavenMaterial({
        pack: 'castle_brick_01',
        hasArm: false,
        hasRough: true,
        tint: 0x9c8e80,
        normalStrength: 1.5,
        roughness: 0.94,
        metalness: 0.05,
      }),
      wallCap: createPolyHavenMaterial({
        pack: 'brick_wall_10',
        hasArm: true,
        tint: 0x867870,
        normalStrength: 1.25,
        roughness: 0.96,
        metalness: 0.05,
      }),
      hazard: water.mat,
      hazardTexture: water.tex,
      hazardNormalTexture: water.normalTex,
    };
  } else if (biome === 'crypt') {
    const water = buildDarkReflectiveWaterMaterial([12, 24, 30], [24, 46, 54], 0x0c242e, 0.26, 29);
    set = {
      floor: createPolyHavenMaterial({
        pack: 'crypt_flagstones',
        hasArm: true,
        tint: 0xb6bdd0,
        normalStrength: 1.55,
        roughness: 0.88,
        metalness: 0.1,
      }),
      wall: createPolyHavenMaterial({
        pack: 'medieval_blocks_03',
        hasArm: true,
        tint: 0x9aa4bc,
        normalStrength: 1.65,
        roughness: 0.94,
        metalness: 0.08,
      }),
      wallCap: createPolyHavenMaterial({
        pack: 'cobblestone_floor_03',
        hasArm: false,
        hasRough: true,
        tint: 0x747c90,
        normalStrength: 1.25,
        roughness: 0.95,
        metalness: 0.06,
      }),
      hazard: water.mat,
      hazardTexture: water.tex,
      hazardNormalTexture: water.normalTex,
    };
  } else if (biome === 'wetlands') {
    const mire = buildDarkReflectiveWaterMaterial([14, 30, 20], [28, 58, 36], 0x0e2a18, 0.28, 53);
    set = {
      floor: createPolyHavenMaterial({
        pack: 'brown_mud_leaves_01',
        hasArm: true,
        tint: 0xc2c8b0,
        normalStrength: 1.6,
        roughness: 0.86,
        metalness: 0.06,
      }),
      wall: createPolyHavenMaterial({
        pack: 'mossy_stone_wall',
        hasArm: true,
        tint: 0xb2bca8,
        normalStrength: 1.65,
        roughness: 0.94,
        metalness: 0.05,
      }),
      wallCap: createPolyHavenMaterial({
        pack: 'mossy_brick',
        hasArm: true,
        tint: 0x98a68e,
        normalStrength: 1.35,
        roughness: 0.95,
        metalness: 0.05,
      }),
      hazard: mire.mat,
      hazardTexture: mire.tex,
      hazardNormalTexture: mire.normalTex,
    };
  } else {
    // Abyssal Crucible
    const lava = buildMoltenLavaMaterial();
    set = {
      floor: createPolyHavenMaterial({
        pack: 'marble_rock_03',
        hasArm: true,
        tint: 0x806a78,
        normalStrength: 1.75,
        roughness: 0.84,
        metalness: 0.16,
      }),
      wall: createPolyHavenMaterial({
        pack: 'dark_rock',
        hasArm: true,
        tint: 0xb49cae,
        normalStrength: 1.75,
        roughness: 0.9,
        metalness: 0.12,
      }),
      wallCap: createPolyHavenMaterial({
        pack: 'rock_face',
        hasArm: true,
        tint: 0x825450,
        normalStrength: 1.45,
        roughness: 0.92,
        metalness: 0.1,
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
      return (lazyPropCache.carvedStone ??= createPolyHavenMaterial({
        pack: 'medieval_blocks_03',
        hasArm: true,
        tint: 0xa2a8b8,
        normalStrength: 1.45,
        roughness: 0.9,
        metalness: 0.08,
        vertexColors: false,
      }));
    },
    get darkStone() {
      return (lazyPropCache.darkStone ??= createPolyHavenMaterial({
        pack: 'dark_rock',
        hasArm: true,
        tint: 0xa494aa,
        normalStrength: 1.55,
        roughness: 0.86,
        metalness: 0.14,
        vertexColors: false,
      }));
    },
    get mossyStone() {
      return (lazyPropCache.mossyStone ??= createPolyHavenMaterial({
        pack: 'mossy_stone_wall',
        hasArm: true,
        tint: 0xb4bea8,
        normalStrength: 1.45,
        roughness: 0.92,
        metalness: 0.05,
        vertexColors: false,
      }));
    },
    get brickAccent() {
      return (lazyPropCache.brickAccent ??= createPolyHavenMaterial({
        pack: 'castle_brick_07',
        hasArm: false,
        hasRough: true,
        tint: 0xaa9284,
        normalStrength: 1.4,
        roughness: 0.92,
        metalness: 0.06,
        vertexColors: false,
      }));
    },
    get woodPlank() {
      return (lazyPropCache.woodPlank ??= createPolyHavenMaterial({
        pack: 'old_planks_02',
        hasArm: false,
        hasRough: true,
        tint: 0xc2a88c,
        normalStrength: 1.45,
        roughness: 0.88,
        metalness: 0.04,
        vertexColors: false,
      }));
    },
    get darkWood() {
      return (lazyPropCache.darkWood ??= createPolyHavenMaterial({
        pack: 'dark_wooden_planks',
        hasArm: true,
        tint: 0xaa9684,
        normalStrength: 1.45,
        roughness: 0.88,
        metalness: 0.05,
        vertexColors: false,
      }));
    },
    get mudDirt() {
      return (lazyPropCache.mudDirt ??= createPolyHavenMaterial({
        pack: 'brown_mud_03',
        hasArm: false,
        tint: 0x968c80,
        normalStrength: 1.4,
        roughness: 0.92,
        metalness: 0.04,
        vertexColors: false,
      }));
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
        color: 0x3b4252,
        roughness: 0.36,
        metalness: 0.84,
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
  // Irregular central splatter + radiating droplets
  const blobs: Array<[number, number, number, number]> = [
    [0, 0, 26, 0.92],
    [-12, -8, 17, 0.88],
    [14, 6, 15, 0.85],
    [-6, 15, 13, 0.82],
    [10, -14, 12, 0.82],
    [-26, 4, 9, 0.78],
    [28, -4, 8, 0.76],
    [4, 29, 7, 0.75],
    [-20, -24, 7, 0.74],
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
    opacity: 0.82,
    roughness: 0.2, // wet glossy fresh blood sheen!
    metalness: 0.08,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  decalMatCache.set(colorHex, mat);
  return mat;
}
