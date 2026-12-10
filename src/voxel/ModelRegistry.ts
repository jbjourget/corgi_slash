import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getTextureAnisotropy } from './VoxelTextures';

export type ModelKey =
  | 'corgi_hero'
  | 'npc_blacksmith'
  | 'skeleton'
  | 'zombie'
  | 'cultist'
  | 'spider'
  | 'golem'
  | 'voidling'
  | 'boss_malakai'
  | 'boss_gorgath'
  | 'boss_malphor'
  | 'pillar_crypt'
  | 'sarcophagus'
  | 'crystal_abyss'
  | 'hut_wetlands'
  | 'tree_wetlands'
  | 'strongbox';

interface ModelSpec {
  targetHeight: number;
  rotY?: number; // rotation offset in radians so forward faces +Z
  yOffset?: number;
}

/**
 * Add each ModelKey here as soon as its .glb file is placed in public/models/<key>.glb.
 * Keeps console 100% free of 404s for models still using procedural fallbacks!
 */
export const AVAILABLE_GLB_MODELS = new Set<ModelKey>([
  'corgi_hero',
  'npc_blacksmith',
]);

const MODEL_SPECS: Record<ModelKey, ModelSpec> = {
  corgi_hero: { targetHeight: 1.62, rotY: 0 },
  npc_blacksmith: { targetHeight: 1.88, rotY: 0 },
  skeleton: { targetHeight: 1.85, rotY: 0 },
  zombie: { targetHeight: 1.8, rotY: 0 },
  cultist: { targetHeight: 1.85, rotY: 0 },
  spider: { targetHeight: 1.15, rotY: 0 },
  golem: { targetHeight: 2.7, rotY: 0 },
  voidling: { targetHeight: 2.1, rotY: 0 },
  boss_malakai: { targetHeight: 3.1, rotY: 0 },
  boss_gorgath: { targetHeight: 3.3, rotY: 0 },
  boss_malphor: { targetHeight: 3.6, rotY: 0 },
  pillar_crypt: { targetHeight: 3.4, rotY: 0 },
  sarcophagus: { targetHeight: 1.3, rotY: 0 },
  crystal_abyss: { targetHeight: 2.8, rotY: 0 },
  hut_wetlands: { targetHeight: 3.1, rotY: 0 },
  tree_wetlands: { targetHeight: 3.5, rotY: 0 },
  strongbox: { targetHeight: 1.15, rotY: 0 },
};

const BASE_MODEL_URL = `${import.meta.env.BASE_URL}models/`;
const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const prototypePromises = new Map<ModelKey, Promise<THREE.Group | null>>();

function normalizePrototype(raw: THREE.Object3D, spec: ModelSpec): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(raw);

  if (spec.rotY) {
    raw.rotation.y += spec.rotY;
  }

  raw.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(raw);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxH = Math.max(0.001, size.y);
  const scale = spec.targetHeight / maxH;
  raw.scale.multiplyScalar(scale);

  raw.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(raw);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  // Center horizontally on X/Z and plant feet/base cleanly at y = 0
  raw.position.x -= scaledCenter.x;
  raw.position.z -= scaledCenter.z;
  raw.position.y -= scaledBox.min.y - (spec.yOffset ?? 0);

  const aniso = getTextureAnisotropy();
  raw.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          // Many AI-generated GLBs omit metallicFactor, causing glTF to default to metalness=1.0 (pitch dark without IBL!)
          if (!m.metalnessMap && m.metalness > 0.75) {
            m.metalness = 0.16;
          }
          if (!m.roughnessMap && m.roughness > 0.95) {
            m.roughness = 0.74;
          }
          if (m.map) m.map.anisotropy = aniso;
          if (m.normalMap) m.normalMap.anisotropy = aniso;
          if (m.roughnessMap) m.roughnessMap.anisotropy = aniso;
          m.needsUpdate = true;
        }
      }
    }
  });

  return wrapper;
}

export function loadGlbPrototype(key: ModelKey): Promise<THREE.Group | null> {
  if (!AVAILABLE_GLB_MODELS.has(key)) {
    return Promise.resolve(null);
  }
  const existing = prototypePromises.get(key);
  if (existing) return existing;

  const url = `${BASE_MODEL_URL}${key}.glb`;
  const promise = new Promise<THREE.Group | null>((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => {
        const normalized = normalizePrototype(gltf.scene, MODEL_SPECS[key]);
        resolve(normalized);
      },
      undefined,
      (err) => {
        console.warn(`[ModelRegistry] Failed to load ${url}:`, err);
        resolve(null);
      }
    );
  });

  prototypePromises.set(key, promise);
  return promise;
}

/**
 * Asynchronously swaps procedural fallback meshes inside `container` with a cloned,
 * normalized `.glb` model if listed in AVAILABLE_GLB_MODELS.
 * Objects whose `name` is in `keepNames` (e.g. 'weapon_pivot', 'aura_ring') are preserved!
 */
export function trySwapWithGlb(
  key: ModelKey,
  container: THREE.Group,
  scaleMult = 1.0,
  keepNames: string[] = []
): void {
  if (!AVAILABLE_GLB_MODELS.has(key)) return;
  loadGlbPrototype(key).then((proto) => {
    if (!proto) return;
    // Hide fallback meshes while preserving named anchors (weapons, rings, flames)
    for (const child of container.children) {
      if (keepNames.includes(child.name)) continue;
      child.visible = false;
    }
    const clone = proto.clone(true);
    clone.name = `glb_${key}`;
    clone.scale.multiplyScalar(scaleMult);
    container.add(clone);
  });
}
