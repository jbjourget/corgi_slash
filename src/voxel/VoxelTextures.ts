import * as THREE from 'three';
import type { BiomeId } from '../types';

export interface WaterShaderUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uDeepColor: THREE.IUniform<THREE.Color>;
  uShallowColor: THREE.IUniform<THREE.Color>;
  uRippleColor: THREE.IUniform<THREE.Color>;
  uTorchColor: THREE.IUniform<THREE.Color>;
  uTorchPos: THREE.IUniform<THREE.Vector3[]>;
  uOpacity: THREE.IUniform<number>;
}

export interface BiomeMaterialSet {
  floor: THREE.MeshStandardMaterial;
  basinFloor: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  wallCap: THREE.MeshStandardMaterial;
  hazard: THREE.Material;
  hazardStandard: THREE.MeshStandardMaterial | null;
  waterUniforms: WaterShaderUniforms | null;
  abyssGlow: THREE.ShaderMaterial | null;
  hazardTexture: THREE.Texture | null;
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
  // Handled natively by custom GLSL translucent depth water shader with live torch specular reflections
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
 * Generates a tileable subtle dark-fantasy CanvasTexture + soft sculpted NormalMap.
 * Uses LinearFilter for organic matte stone/dirt surfaces (matching Images 2 & 3 where
 * 3D geometry + GTAO carry the crisp edges rather than harsh 2D grid outlines!).
 */
function finalizeMattePair(
  size: number,
  albedoData: Uint8ClampedArray,
  heightField: Float32Array,
  normalStrength: number,
  roughness: number,
  metalness: number,
  vertexColors: boolean,
  nearest = false,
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
  map.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;
  generatedTextures.push(map);

  const norCanvas = document.createElement('canvas');
  norCanvas.width = size;
  norCanvas.height = size;
  const norCtx = norCanvas.getContext('2d')!;
  const norImg = norCtx.createImageData(size, size);
  const strength = 2.0;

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
      norImg.data[idx] = clampByte(((-dx / len) * 0.5 + 0.5) * 255);
      norImg.data[idx + 1] = clampByte(((-dy / len) * 0.5 + 0.5) * 255);
      norImg.data[idx + 2] = clampByte(((1 / len) * 0.5 + 0.5) * 255);
      norImg.data[idx + 3] = 255;
    }
  }
  norCtx.putImageData(norImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(norCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.magFilter = THREE.LinearFilter;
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
 * Subtle Matte Sub-Floor Material (ZERO 2D black grid lines!).
 * Acts as dark packed earth, crushed stone dust & muted moss underneath our real 3D InstancedMesh slabs!
 */
function buildSubtleGroundMaterial(opts: {
  seed: number;
  baseA: RGB;
  baseB: RGB;
  accent?: RGB;
  accentThresh?: number;
  emberFleck?: RGB;
  roughness?: number;
}): THREE.MeshStandardMaterial {
  const size = 128;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      // Seamless multi-frequency organic stone dust & dirt undulations
      const fbm =
        0.5 +
        0.22 * Math.sin((nx * 2 + ny * 1) * twoPi + opts.seed * 0.4) +
        0.18 * Math.cos((nx * 1 - ny * 2) * twoPi + opts.seed * 0.9) +
        0.12 * Math.sin((nx * 4 - ny * 3) * twoPi + opts.seed * 1.3) +
        0.08 * Math.cos((nx * 6 + ny * 5) * twoPi);
      const grain = (pxHash(x, y, opts.seed + 11) - 0.5) * 0.14;
      const clump = (pxHash(x >> 2, y >> 2, opts.seed + 23) - 0.5) * 0.12;
      const t = Math.max(0, Math.min(1, fbm + clump));

      let rgb = lerpRgb(opts.baseA, opts.baseB, t);
      let h = 0.45 + t * 0.3 + grain * 0.5;

      if (opts.accent && opts.accentThresh !== undefined && t > opts.accentThresh) {
        const m = Math.min(1, (t - opts.accentThresh) * 3.2);
        rgb = lerpRgb(rgb, opts.accent, m * 0.72);
        h += m * 0.16;
      }

      // Tiny scattered stone grit / pebbles (very subtle!)
      const pN = pxHash(x >> 1, y >> 1, opts.seed + 41);
      if (pN > 0.94) {
        rgb = shadeRgb(rgb, 1.18);
        h += 0.18;
      } else if (opts.emberFleck && pN < 0.012) {
        rgb = opts.emberFleck;
        h = 0.2;
      }

      rgb = shadeRgb(rgb, 1 + grain);
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(rgb[0]);
      data[idx + 1] = clampByte(rgb[1]);
      data[idx + 2] = clampByte(rgb[2]);
      data[idx + 3] = 255;
      hf[y * size + x] = h;
    }
  }

  return finalizeMattePair(size, data, hf, 0.48, opts.roughness ?? 0.9, 0.05, true).mat;
}

/**
 * Soft Sculpted Monolith Stone Masonry (for dungeon walls & carved props).
 * Low-contrast mortar grooves + subtle matte weathering — ZERO harsh Minecraft black outlines!
 */
function buildSubtleMasonryMaterial(opts: {
  seed: number;
  cols: number;
  rows: number;
  palette: RGB[];
  mortar: RGB;
  moss?: RGB;
  mossChance?: number;
  normalStrength?: number;
  roughness?: number;
  metalness?: number;
  vertexColors?: boolean;
}): THREE.MeshStandardMaterial {
  const size = 128;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const cellW = size / opts.cols;
  const cellH = size / opts.rows;
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / cellH);
    const localY = y - row * cellH;
    const rowShift = row % 2 === 1 ? Math.floor(cellW * 0.5) : 0;

    for (let x = 0; x < size; x++) {
      const sx = (x + rowShift) % size;
      const col = Math.floor(sx / cellW);
      const localX = sx - col * cellW;

      const blockHash = pxHash(col, row, opts.seed);
      const blockHash2 = pxHash(col + 17, row + 31, opts.seed + 5);
      const pxN = pxHash(x, y, opts.seed + 13);
      const macro =
        0.94 +
        0.08 * Math.sin(((x / size) * 2 + (y / size) * 2) * twoPi + opts.seed) +
        0.05 * Math.cos(((x / size) * 4 - (y / size) * 3) * twoPi);

      const isMortar = localX === 0 || localY === 0;
      const isSoftBevel = localX === 1 || localY === 1;
      const isBottomShadow = localX === cellW - 1 || localY === cellH - 1;

      let rgb: RGB;
      let h = 0.65;

      if (isMortar) {
        // Soft recessed seam (NOT pitch-black outlines!)
        rgb = shadeRgb(opts.mortar, 0.92 + pxN * 0.16);
        h = 0.24;
      } else {
        const base = opts.palette[Math.floor(blockHash * opts.palette.length) % opts.palette.length];
        let shade = (0.94 + (blockHash2 - 0.5) * 0.12) * macro;
        if (isSoftBevel) {
          shade *= 1.07;
          h = 0.78;
        } else if (isBottomShadow) {
          shade *= 0.9;
          h = 0.52;
        } else {
          shade *= 1 + (pxN - 0.5) * 0.09;
          h = 0.66 + (pxN - 0.5) * 0.14;
        }
        rgb = shadeRgb(base, shade);
      }

      if (opts.moss && opts.mossChance) {
        const mWave =
          0.5 +
          0.3 * Math.sin(((x / size) * 3 + (y / size) * 2) * twoPi + opts.seed) +
          (pxHash(x >> 2, y >> 2, opts.seed + 71) - 0.5) * 0.45;
        if (mWave > 1 - opts.mossChance) {
          rgb = lerpRgb(rgb, shadeRgb(opts.moss, 0.85 + pxN * 0.25), 0.68);
          h += 0.08;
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

  return finalizeMattePair(
    size,
    data,
    hf,
    opts.normalStrength ?? 0.55,
    opts.roughness ?? 0.88,
    opts.metalness ?? 0.05,
    opts.vertexColors ?? true
  ).mat;
}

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
        h = 0.2;
      } else {
        const base = palette[Math.floor(pxHash(row, sx >> 5, seed + 3) * palette.length) % palette.length];
        let shade = 0.9 + grain * 0.18 + (n - 0.5) * 0.08;
        if (ly === 1) {
          shade *= 1.08;
          h = 0.8;
        } else if (ly === plankH - 1) {
          shade *= 0.88;
          h = 0.48;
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
  return finalizeMattePair(size, data, hf, 0.5, 0.86, 0.04, false).mat;
}

/**
 * Custom GLSL Translucent Murky Depth Water Shader (Image 2 signature look!):
 * - Semi-transparent so sunken basin floor & 3D submerged ruins show clearly through the water!
 * - Subtle organic textured ripples & murky surface variation (not flat blue rectangles, not plastic!)
 * - Shimmering golden-orange dynamic specular reflections of nearby torches on the water surface!
 */
function buildDepthWaterShaderMaterial(opts: {
  deepHex: number;
  shallowHex: number;
  rippleHex: number;
  torchHex: number;
  opacity: number;
}): { mat: THREE.ShaderMaterial; uniforms: WaterShaderUniforms } {
  const defaultTorches = Array.from({ length: 6 }, () => new THREE.Vector3(0, -100, 0));
  const uniforms: WaterShaderUniforms = {
    uTime: { value: 0 },
    uDeepColor: { value: new THREE.Color(opts.deepHex) },
    uShallowColor: { value: new THREE.Color(opts.shallowHex) },
    uRippleColor: { value: new THREE.Color(opts.rippleHex) },
    uTorchColor: { value: new THREE.Color(opts.torchHex) },
    uTorchPos: { value: defaultTorches },
    uOpacity: { value: opts.opacity },
  };

  const vertexShader = /* glsl */ `
    varying vec3 vWorldPos;
    varying float vShore;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      #ifdef USE_COLOR
        vShore = color.r;
      #else
        vShore = 0.5;
      #endif
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uDeepColor;
    uniform vec3 uShallowColor;
    uniform vec3 uRippleColor;
    uniform vec3 uTorchColor;
    uniform vec3 uTorchPos[6];
    uniform float uOpacity;

    varying vec3 vWorldPos;
    varying float vShore;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main() {
      vec2 p = vWorldPos.xz;
      // Subtle slightly-textured dual-layer organic ripples
      float n1 = vnoise(p * 1.45 + vec2(uTime * 0.22, uTime * 0.14));
      float n2 = vnoise(p * 3.1 - vec2(uTime * 0.18, -uTime * 0.25));
      float n3 = vnoise(floor(p * 5.0) * 0.5 + vec2(uTime * 0.12, 0.0));
      float ripple = n1 * 0.5 + n2 * 0.35 + n3 * 0.15;

      // Murky depth blend: slightly lighter/clearer near cliffs & shores, deeper further out
      float shoreMix = clamp(vShore, 0.0, 1.0);
      vec3 col = mix(uDeepColor, uShallowColor, shoreMix * 0.65 + ripple * 0.35);

      // Crisp subtle surface texture highlights & foam wisps near shoreline
      float crest = smoothstep(0.64, 0.84, ripple);
      col = mix(col, uRippleColor, crest * (0.28 + shoreMix * 0.25));

      // Shimmering golden-amber reflections of nearby wall torches & fire (Image 2 signature detail!)
      vec3 torchGlow = vec3(0.0);
      for (int i = 0; i < 6; i++) {
        vec3 tp = uTorchPos[i];
        if (tp.y < -50.0) continue;
        vec2 d = p - tp.xz;
        float dist = length(d);
        if (dist < 11.5) {
          // Warm ambient bounce on water surface
          float softAtt = pow(max(0.0, 1.0 - dist / 11.5), 2.2);
          torchGlow += uTorchColor * softAtt * 0.26;
          // Broken dancing specular flame glint on distorted ripples!
          float glintDist = max(0.0, 1.0 - dist / 6.5);
          float specWave = vnoise(p * 2.8 + vec2(uTime * 0.85, -uTime * 0.65));
          float glint = smoothstep(0.58, 0.82, specWave) * glintDist * glintDist;
          torchGlow += uTorchColor * vec3(1.25, 1.05, 0.7) * glint * 1.35;
        }
      }

      col += torchGlow;

      // Distance fade softly into dark crypt/swamp background
      float alpha = clamp(uOpacity - shoreMix * 0.16 + length(torchGlow) * 0.18, 0.52, 0.92);
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
  });

  return { mat, uniforms };
}

/**
 * Vertical rising volcanic red-orange haze along Abyssal Chasm cliffs (Image 3 signature detail!).
 */
function buildAbyssalGlowMistMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: /* glsl */ `
      varying float vHeight;
      void main() {
        vHeight = uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vHeight;
      void main() {
        float fade = pow(max(0.0, 1.0 - vHeight), 1.85);
        vec3 col = mix(vec3(0.65, 0.1, 0.06), vec3(1.0, 0.36, 0.1), fade);
        gl_FragColor = vec4(col, fade * 0.42);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Rich stylized volcanic lava with dark chunky basalt crusts & molten orange-red veins (zero white blowout).
 */
function buildVoxelLavaMaterial(): {
  mat: THREE.MeshStandardMaterial;
  tex: THREE.CanvasTexture;
  normalTex: THREE.CanvasTexture;
} {
  const size = 64;
  const data = new Uint8ClampedArray(size * size * 4);
  const hf = new Float32Array(size * size);
  const twoPi = Math.PI * 2;

  const crustDark: RGB = [28, 15, 19];
  const crustMid: RGB = [46, 22, 24];
  const magmaDarkRed: RGB = [148, 26, 18];
  const magmaOrange: RGB = [232, 86, 18];
  const magmaHotAmber: RGB = [255, 178, 50];

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const n1 = Math.sin((nx * 2 + ny * 1) * twoPi + Math.cos(ny * 2 * twoPi) * 1.15);
      const n2 = Math.cos((nx * 2 - ny * 3) * twoPi + Math.sin(nx * 2 * twoPi) * 0.95);
      const n3 = Math.sin((nx * 4 + ny * 4) * twoPi) * 0.35;
      const ridge = 1 - Math.abs(n1 * 0.55 + n2 * 0.38 + n3 * 0.22);
      const jitter = (pxHash(x >> 1, y >> 1, 811) - 0.5) * 0.1;
      const heat = Math.max(0, Math.min(1, Math.pow(Math.max(0, ridge), 1.85) + jitter));

      let rgb: RGB;
      let h: number;
      if (heat > 0.78) {
        rgb = magmaHotAmber;
        h = 0.2;
      } else if (heat > 0.54) {
        rgb = magmaOrange;
        h = 0.28;
      } else if (heat > 0.35) {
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

  const pair = finalizeMattePair(size, data, hf, 0.45, 0.55, 0.06, true, false, {
    color: 0xff5a18,
    intensity: 1.12,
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
    const water = buildDepthWaterShaderMaterial({
      deepHex: 0x0e202c,
      shallowHex: 0x1b3a4a,
      rippleHex: 0x4b778a,
      torchHex: 0xffa43c,
      opacity: 0.76,
    });
    set = {
      floor: buildSubtleGroundMaterial({
        seed: 101,
        baseA: [58, 50, 42],
        baseB: [76, 66, 55],
        accent: [62, 74, 44],
        accentThresh: 0.76,
      }),
      basinFloor: buildSubtleGroundMaterial({
        seed: 109,
        baseA: [22, 30, 36],
        baseB: [34, 44, 50],
      }),
      wall: buildSubtleMasonryMaterial({
        seed: 102,
        cols: 4,
        rows: 8,
        palette: [
          [104, 90, 76],
          [116, 100, 84],
          [94, 80, 68],
        ],
        mortar: [68, 58, 49],
        moss: [66, 84, 44],
        mossChance: 0.14,
      }),
      wallCap: buildSubtleMasonryMaterial({
        seed: 103,
        cols: 4,
        rows: 4,
        palette: [
          [94, 82, 70],
          [104, 90, 78],
        ],
        mortar: [64, 54, 46],
        normalStrength: 0.45,
      }),
      hazard: water.mat,
      hazardStandard: null,
      waterUniforms: water.uniforms,
      abyssGlow: null,
      hazardTexture: null,
      hazardNormalTexture: null,
    };
  } else if (biome === 'crypt') {
    const water = buildDepthWaterShaderMaterial({
      deepHex: 0x0d1e24,
      shallowHex: 0x1d383c,
      rippleHex: 0x4a7074,
      torchHex: 0xff9a34,
      opacity: 0.76,
    });
    set = {
      floor: buildSubtleGroundMaterial({
        seed: 201,
        baseA: [48, 50, 56],
        baseB: [66, 66, 72],
        accent: [52, 62, 46],
        accentThresh: 0.74,
      }),
      basinFloor: buildSubtleGroundMaterial({
        seed: 209,
        baseA: [18, 26, 28],
        baseB: [28, 38, 40],
      }),
      wall: buildSubtleMasonryMaterial({
        seed: 202,
        cols: 4,
        rows: 8,
        palette: [
          [82, 87, 98],
          [92, 97, 110],
          [74, 78, 88],
          [88, 88, 94],
        ],
        mortar: [52, 56, 64],
        moss: [58, 74, 48],
        mossChance: 0.18,
      }),
      wallCap: buildSubtleMasonryMaterial({
        seed: 203,
        cols: 4,
        rows: 4,
        palette: [
          [74, 79, 90],
          [84, 89, 100],
        ],
        mortar: [48, 52, 60],
        normalStrength: 0.45,
      }),
      hazard: water.mat,
      hazardStandard: null,
      waterUniforms: water.uniforms,
      abyssGlow: null,
      hazardTexture: null,
      hazardNormalTexture: null,
    };
  } else if (biome === 'wetlands') {
    const mire = buildDepthWaterShaderMaterial({
      deepHex: 0x0e1d14,
      shallowHex: 0x1e3824,
      rippleHex: 0x527858,
      torchHex: 0xffa63d,
      opacity: 0.78,
    });
    set = {
      floor: buildSubtleGroundMaterial({
        seed: 301,
        baseA: [50, 45, 34],
        baseB: [68, 61, 45],
        accent: [54, 76, 36],
        accentThresh: 0.5,
      }),
      basinFloor: buildSubtleGroundMaterial({
        seed: 309,
        baseA: [16, 24, 18],
        baseB: [26, 38, 26],
      }),
      wall: buildSubtleMasonryMaterial({
        seed: 302,
        cols: 4,
        rows: 8,
        palette: [
          [82, 88, 78],
          [94, 98, 86],
          [72, 78, 68],
        ],
        mortar: [50, 56, 46],
        moss: [64, 90, 42],
        mossChance: 0.44,
      }),
      wallCap: buildSubtleMasonryMaterial({
        seed: 303,
        cols: 4,
        rows: 4,
        palette: [
          [74, 84, 66],
          [86, 96, 74],
        ],
        mortar: [48, 56, 44],
        moss: [70, 98, 44],
        mossChance: 0.5,
        normalStrength: 0.45,
      }),
      hazard: mire.mat,
      hazardStandard: null,
      waterUniforms: mire.uniforms,
      abyssGlow: null,
      hazardTexture: null,
      hazardNormalTexture: null,
    };
  } else {
    // Abyssal Crucible — matte dark volcanic basalt + deep magma chasm + rising red-orange mist!
    const lava = buildVoxelLavaMaterial();
    set = {
      floor: buildSubtleGroundMaterial({
        seed: 401,
        baseA: [46, 40, 48],
        baseB: [64, 56, 66],
        emberFleck: [168, 54, 24],
        roughness: 0.86,
      }),
      basinFloor: buildSubtleGroundMaterial({
        seed: 409,
        baseA: [36, 18, 22],
        baseB: [56, 26, 28],
      }),
      wall: buildSubtleMasonryMaterial({
        seed: 402,
        cols: 4,
        rows: 8,
        palette: [
          [78, 68, 76],
          [90, 78, 86],
          [66, 56, 64],
          [84, 70, 72],
        ],
        mortar: [46, 36, 42],
        normalStrength: 0.62,
        roughness: 0.86,
        metalness: 0.08,
      }),
      wallCap: buildSubtleMasonryMaterial({
        seed: 403,
        cols: 4,
        rows: 4,
        palette: [
          [68, 58, 66],
          [80, 68, 74],
        ],
        mortar: [42, 34, 40],
        normalStrength: 0.48,
      }),
      hazard: lava.mat,
      hazardStandard: lava.mat,
      waterUniforms: null,
      abyssGlow: buildAbyssalGlowMistMaterial(),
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
      return (lazyPropCache.carvedStone ??= buildSubtleMasonryMaterial({
        seed: 601,
        cols: 4,
        rows: 4,
        palette: [
          [94, 98, 108],
          [106, 110, 120],
          [84, 88, 98],
        ],
        mortar: [60, 64, 72],
        normalStrength: 0.48,
        roughness: 0.86,
        vertexColors: false,
      }));
    },
    get darkStone() {
      return (lazyPropCache.darkStone ??= buildSubtleMasonryMaterial({
        seed: 602,
        cols: 4,
        rows: 4,
        palette: [
          [72, 64, 76],
          [84, 74, 88],
          [62, 56, 68],
        ],
        mortar: [44, 38, 48],
        normalStrength: 0.5,
        roughness: 0.84,
        metalness: 0.08,
        vertexColors: false,
      }));
    },
    get mossyStone() {
      return (lazyPropCache.mossyStone ??= buildSubtleMasonryMaterial({
        seed: 603,
        cols: 4,
        rows: 4,
        palette: [
          [86, 92, 82],
          [98, 104, 92],
        ],
        mortar: [54, 60, 50],
        moss: [66, 92, 42],
        mossChance: 0.42,
        normalStrength: 0.48,
        roughness: 0.88,
        vertexColors: false,
      }));
    },
    get brickAccent() {
      return (lazyPropCache.brickAccent ??= buildSubtleMasonryMaterial({
        seed: 604,
        cols: 4,
        rows: 8,
        palette: [
          [112, 90, 80],
          [124, 100, 88],
          [98, 78, 70],
        ],
        mortar: [66, 52, 46],
        normalStrength: 0.5,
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
        [52, 36, 24],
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
        [36, 26, 18],
        606
      ));
    },
    get mudDirt() {
      return (lazyPropCache.mudDirt ??= buildSubtleGroundMaterial({
        seed: 607,
        baseA: [54, 48, 38],
        baseB: [72, 64, 50],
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
        color: 0x454d5e,
        roughness: 0.42,
        metalness: 0.28,
      }));
    },
  };
  return propProxy;
}

// Organic wet blood / ichor / scorch splatter texture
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
    polygonOffsetFactor: -4,
  });
  decalMatCache.set(colorHex, mat);
  return mat;
}
