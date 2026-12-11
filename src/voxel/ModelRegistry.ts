import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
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
  'skeleton',
  'cultist',
  'golem',
  'boss_malakai',
  'zombie',
  'spider',
  'voidling',
  'boss_gorgath',
  'boss_malphor',
  'pillar_crypt',
  'sarcophagus',
  'crystal_abyss',
  'hut_wetlands',
  'tree_wetlands',
  'strongbox',
]);

interface ModelVariantSpec {
  file: string;
  heightMult?: number;
  weight?: number;
}

/**
 * Multi-variant props (intact, weathered, cracked, broken/ruined) so dungeon rooms
 * feel organic and non-repetitive. Each variant is cached independently once loaded.
 */
const MODEL_VARIANTS: Partial<Record<ModelKey, ModelVariantSpec[]>> = {
  strongbox: [
    { file: 'strongbox', heightMult: 1.0, weight: 1.0 },
    { file: 'strongbox_2', heightMult: 1.0, weight: 1.0 },
  ],
  pillar_crypt: [
    { file: 'pillar_crypt', heightMult: 1.0, weight: 1.0 },
    { file: 'pillar_crypt_2', heightMult: 1.0, weight: 1.1 },
    { file: 'pillar_crypt_3', heightMult: 0.54, weight: 0.9 },
  ],
  sarcophagus: [
    { file: 'sarcophagus', heightMult: 1.0, weight: 1.0 },
    { file: 'sarcophagus_2', heightMult: 1.05, weight: 1.0 },
    { file: 'sarcophagus_3', heightMult: 0.96, weight: 0.9 },
  ],
  crystal_abyss: [
    { file: 'crystal_abyss', heightMult: 1.0, weight: 1.0 },
    { file: 'crystal_abyss_2', heightMult: 0.96, weight: 1.0 },
    { file: 'crystal_abyss_3', heightMult: 0.68, weight: 0.95 },
  ],
  tree_wetlands: [
    { file: 'tree_wetlands', heightMult: 1.0, weight: 1.0 },
    { file: 'tree_wetlands_2', heightMult: 0.92, weight: 1.0 },
    { file: 'tree_wetlands_3', heightMult: 0.62, weight: 0.85 },
  ],
  hut_wetlands: [
    { file: 'hut_wetlands', heightMult: 1.0, weight: 1.0 },
    { file: 'hut_wetlands_2', heightMult: 1.04, weight: 1.0 },
    { file: 'hut_wetlands_3', heightMult: 0.86, weight: 0.85 },
  ],
};

function pickModelVariant(key: ModelKey): ModelVariantSpec {
  const list = MODEL_VARIANTS[key];
  if (!list || list.length === 0) {
    return { file: key, heightMult: 1.0 };
  }
  let total = 0;
  for (const v of list) total += v.weight ?? 1;
  let roll = Math.random() * total;
  for (const v of list) {
    roll -= v.weight ?? 1;
    if (roll <= 0) return v;
  }
  return list[0];
}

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

export interface GlbPrototype {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface GlbInstance {
  object: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface GlbAnimInput {
  dt: number;
  time: number;
  isMoving: boolean;
  isDashing?: boolean;
  walkPhase: number;
  /** 0..1 progress during an active attack swing (0 = not attacking) */
  attackProgress?: number;
  /** +1 or -1 alternating swing twist direction */
  attackDir?: number;
  /** 0..1 progress during a telegraphed heavy wind-up (e.g. Golem slam) */
  windupProgress?: number;
}

type AnimStateName = 'idle' | 'walk' | 'attack';

function findClip(clips: THREE.AnimationClip[], pattern: RegExp): THREE.AnimationClip | null {
  return clips.find((c) => pattern.test(c.name)) ?? null;
}

/**
 * Drives a cloned `.glb` model with either:
 * 1) Native skeletal/keyframe animations via `THREE.AnimationMixer` + smooth `crossFadeTo`, OR
 * 2) Expressive procedural fallback (idle breathing, walk waddle & bounce, attack wind-up/lunge & squash-and-stretch)
 *    for static `.glb` models (`animations.length === 0`, e.g. `corgi_hero.glb`, `npc_blacksmith.glb`).
 */
export class GlbAnimator {
  public readonly root: THREE.Group;
  public readonly hasSkeletalAnims: boolean;

  private readonly baseScale: THREE.Vector3;
  private readonly phaseOffset: number;

  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<AnimStateName, THREE.AnimationAction>> = {};
  private currentState: AnimStateName | null = null;
  private activeAction: THREE.AnimationAction | null = null;
  private prevAttackProgress = 0;

  // Smoothed procedural channels
  private curPosY = 0;
  private curPosZ = 0;
  private curRotX = 0;
  private curRotY = 0;
  private curRotZ = 0;
  private curScaleY = 1;
  private curScaleXZ = 1;

  constructor(root: THREE.Group, animations: THREE.AnimationClip[]) {
    this.root = root;
    this.baseScale = root.scale.clone();
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.hasSkeletalAnims = animations.length > 0;

    if (this.hasSkeletalAnims) {
      this.mixer = new THREE.AnimationMixer(root);

      const idleClip =
        findClip(animations, /idle|stand|breath|wait|rest/i) ?? animations[0] ?? null;
      const walkClip = findClip(
        animations,
        /walk|run|move|locomot|sprint|gallop|trot|crawl/i
      );
      const attackClip = findClip(
        animations,
        /attack|slash|hit|swing|bite|cast|strike|punch|chop|slam/i
      );

      if (idleClip) {
        this.actions.idle = this.mixer.clipAction(idleClip);
      }
      if (walkClip) {
        this.actions.walk = this.mixer.clipAction(walkClip);
      }
      if (attackClip) {
        const act = this.mixer.clipAction(attackClip);
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = false;
        this.actions.attack = act;
      }

      if (this.actions.idle) {
        this.actions.idle.play();
        this.activeAction = this.actions.idle;
        this.currentState = 'idle';
      }
    }
  }

  private transitionTo(state: AnimStateName, fadeDuration: number, forceRestart = false): void {
    const next = this.actions[state];
    if (!next) return;
    if (this.currentState === state && !forceRestart) return;

    next.enabled = true;
    next.setEffectiveWeight(1);
    if (forceRestart || state === 'attack') {
      next.reset();
    }

    if (this.activeAction && this.activeAction !== next) {
      next.play();
      this.activeAction.crossFadeTo(next, fadeDuration, true);
    } else {
      next.play();
    }

    this.activeAction = next;
    this.currentState = state;
  }

  public update(input: GlbAnimInput): void {
    const dt = Math.min(0.1, Math.max(0, input.dt));
    const attackProg = input.attackProgress ?? 0;
    const windupProg = input.windupProgress ?? 0;
    const attackDir = input.attackDir ?? 1;
    const isAttacking = attackProg > 0;
    const isFreshAttack = isAttacking && (this.prevAttackProgress <= 0 || attackProg < this.prevAttackProgress);
    this.prevAttackProgress = attackProg;

    if (this.mixer) {
      if (isAttacking && this.actions.attack) {
        this.transitionTo('attack', 0.07, isFreshAttack);
      } else if (input.isMoving && this.actions.walk) {
        this.transitionTo('walk', 0.14);
        this.actions.walk.timeScale = input.isDashing ? 1.55 : 1.0;
      } else if (this.actions.idle) {
        this.transitionTo('idle', 0.18);
      }

      this.mixer.update(dt);

      // If skeletal model has Idle/Walk clips but no dedicated Attack clip, layer a crisp lunge & squash-stretch!
      if (!this.actions.attack) {
        this.applyProceduralMotion(dt, input.time, false, false, input.walkPhase, attackProg, attackDir, windupProg, true);
      }
      return;
    }

    // Static GLB procedural animation fallback (breathing, waddle, run bounce, wind-up + lunge + squash & stretch)
    this.applyProceduralMotion(
      dt,
      input.time,
      input.isMoving,
      Boolean(input.isDashing),
      input.walkPhase,
      attackProg,
      attackDir,
      windupProg,
      false
    );
  }

  private applyProceduralMotion(
    dt: number,
    time: number,
    isMoving: boolean,
    isDashing: boolean,
    walkPhase: number,
    attackProg: number,
    attackDir: number,
    windupProg: number,
    attackOverlayOnly: boolean
  ): void {
    let targetPosY = 0;
    let targetPosZ = 0;
    let targetRotX = 0;
    let targetRotY = 0;
    let targetRotZ = 0;
    let targetScaleY = 1;
    let targetScaleXZ = 1;

    if (!attackOverlayOnly) {
      if (isMoving) {
        const waddle = Math.sin(walkPhase);
        const hop = Math.abs(Math.sin(walkPhase));
        targetPosY = hop * (isDashing ? 0.22 : 0.14);
        targetRotZ = waddle * (isDashing ? 0.14 : 0.105);
        targetRotX = isDashing ? 0.25 : 0.09;
        // Squash on footstrike, stretch at apex
        targetScaleY = 1 + (hop - 0.45) * (isDashing ? 0.16 : 0.11);
        targetScaleXZ = 1 / Math.sqrt(Math.max(0.75, targetScaleY));
      } else {
        // Soft idle breathing (anchored at feet y = 0!)
        const breath = Math.sin(time * 2.9 + this.phaseOffset);
        targetScaleY = 1 + breath * 0.032;
        targetScaleXZ = 1 - breath * 0.015;
        targetRotZ = Math.sin(time * 1.45 + this.phaseOffset) * 0.018;
      }
    }

    // Telegraphed heavy wind-up & slam (e.g. Golem)
    if (windupProg > 0) {
      if (windupProg < 0.85) {
        const w = windupProg / 0.85;
        targetRotX = -0.34 * w;
        targetPosZ = -0.18 * w;
        targetScaleY = 1 - 0.14 * w;
        targetScaleXZ = 1 + 0.09 * w;
      } else {
        const s = (windupProg - 0.85) / 0.15;
        targetRotX = -0.34 + 0.72 * s;
        targetPosZ = -0.18 + 0.44 * s;
        targetScaleY = 0.84;
        targetScaleXZ = 1.15;
      }
    } else if (attackProg > 0) {
      // Crisp 3-phase attack: wind-up -> lunge & stretch -> squash settle recovery
      if (attackProg < 0.28) {
        const p = attackProg / 0.28;
        targetRotX = -0.2 * p;
        targetRotY = -attackDir * 0.22 * p;
        targetPosZ = -0.11 * p;
        targetScaleY = 1 - 0.09 * p;
        targetScaleXZ = 1 + 0.06 * p;
      } else if (attackProg < 0.64) {
        const p = (attackProg - 0.28) / 0.36;
        const ease = 1 - Math.pow(1 - p, 2);
        targetRotX = -0.2 + 0.44 * ease;
        targetRotY = attackDir * (-0.22 + 0.46 * ease);
        targetPosZ = -0.11 + 0.36 * ease;
        targetPosY += Math.sin(p * Math.PI) * 0.07;
        targetScaleY = 0.91 + 0.19 * ease;
        targetScaleXZ = 1.06 - 0.12 * ease;
      } else {
        const p = (attackProg - 0.64) / 0.36;
        const settle = Math.sin(p * Math.PI);
        targetRotX = 0.24 * (1 - p);
        targetRotY = attackDir * 0.24 * (1 - p);
        targetPosZ = 0.25 * (1 - p);
        targetScaleY = 1 - 0.07 * settle;
        targetScaleXZ = 1 + 0.05 * settle;
      }
    }

    const blend = 1 - Math.exp(-(attackProg > 0 || windupProg > 0 ? 28 : 16) * dt);
    this.curPosY += (targetPosY - this.curPosY) * blend;
    this.curPosZ += (targetPosZ - this.curPosZ) * blend;
    this.curRotX += (targetRotX - this.curRotX) * blend;
    this.curRotY += (targetRotY - this.curRotY) * blend;
    this.curRotZ += (targetRotZ - this.curRotZ) * blend;
    this.curScaleY += (targetScaleY - this.curScaleY) * blend;
    this.curScaleXZ += (targetScaleXZ - this.curScaleXZ) * blend;

    this.root.position.set(0, this.curPosY, this.curPosZ);
    this.root.rotation.set(this.curRotX, this.curRotY, this.curRotZ);
    this.root.scale.set(
      this.baseScale.x * this.curScaleXZ,
      this.baseScale.y * this.curScaleY,
      this.baseScale.z * this.curScaleXZ
    );
  }
}

const BASE_MODEL_URL = `${import.meta.env.BASE_URL}models/`;
const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const prototypePromises = new Map<string, Promise<GlbPrototype | null>>();

function normalizePrototype(raw: THREE.Object3D, spec: ModelSpec, key?: ModelKey): THREE.Group {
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
      const hasVertexColors = Boolean(obj.geometry?.attributes?.color);
      obj.castShadow = true;
      // Avoid self-shadowing acne stripes across stacked micro-voxel stairs while preserving baked Voxel AO & floor shadows!
      obj.receiveShadow = !hasVertexColors;

      const remapMat = (m: THREE.Material): THREE.Material => {
        if (!(m instanceof THREE.MeshStandardMaterial)) return m;

        // glTF 2.0 does not multiply emissiveFactor by COLOR_0 vertex colors, causing Blender's VoxelGlow
        // (emissive=white * strength 4.6) to blow out to blinding white bloom!
        // Replace with self-lit colored MeshBasicMaterial so every glowing voxel keeps its true violet/crimson/green/amber color.
        const isWhiteVertexGlow =
          hasVertexColors &&
          (m.name.includes('VoxelGlow') ||
            (m.emissiveIntensity > 1.2 && m.emissive.r > 0.85 && m.emissive.g > 0.85 && m.emissive.b > 0.85));
        if (isWhiteVertexGlow) {
          // Abyssal crystals should read as shaded, faceted dark-ruby/crimson spires with inner glow
          // rather than unlit flat neon-pink blobs!
          if (key === 'crystal_abyss') {
            return new THREE.MeshStandardMaterial({
              name: m.name,
              vertexColors: true,
              flatShading: true,
              roughness: 0.24,
              metalness: 0.12,
              emissive: new THREE.Color(0x9a1034),
              emissiveIntensity: 0.56,
            });
          }
          return new THREE.MeshBasicMaterial({
            name: m.name,
            vertexColors: true,
            color: new THREE.Color(1.12, 1.12, 1.12),
          });
        }

        // Scene uses water-only PMREM (scene.environment = null), so high metalness renders muddy/pitch-black on armor!
        if (!m.metalnessMap && m.metalness > 0.35) {
          m.metalness = 0.22;
        }
        if (!m.roughnessMap) {
          m.roughness = hasVertexColors
            ? Math.min(0.84, Math.max(0.58, m.roughness))
            : m.roughness > 0.95
              ? 0.74
              : m.roughness;
        }
        if (hasVertexColors) {
          m.flatShading = true;
        }
        if (m.map) m.map.anisotropy = aniso;
        if (m.normalMap) m.normalMap.anisotropy = aniso;
        if (m.roughnessMap) m.roughnessMap.anisotropy = aniso;
        m.needsUpdate = true;
        return m;
      };

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(remapMat);
      } else if (obj.material) {
        obj.material = remapMat(obj.material);
      }
    }
  });

  return wrapper;
}

export function loadGlbPrototype(
  key: ModelKey,
  variant?: ModelVariantSpec
): Promise<GlbPrototype | null> {
  if (!AVAILABLE_GLB_MODELS.has(key)) {
    return Promise.resolve(null);
  }
  const specVariant = variant ?? { file: key, heightMult: 1.0 };
  const cacheKey = specVariant.file;
  const existing = prototypePromises.get(cacheKey);
  if (existing) return existing;

  const baseSpec = MODEL_SPECS[key];
  const effectiveSpec: ModelSpec = {
    ...baseSpec,
    targetHeight: baseSpec.targetHeight * (specVariant.heightMult ?? 1.0),
  };

  const url = `${BASE_MODEL_URL}${cacheKey}.glb`;
  const promise = new Promise<GlbPrototype | null>((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => {
        const normalized = normalizePrototype(gltf.scene, effectiveSpec, key);
        resolve({
          scene: normalized,
          animations: gltf.animations ?? [],
        });
      },
      undefined,
      (err) => {
        console.warn(`[ModelRegistry] Failed to load ${url}:`, err);
        resolve(null);
      }
    );
  });

  prototypePromises.set(cacheKey, promise);
  return promise;
}

/**
 * Asynchronously swaps procedural fallback meshes inside `container` with a cloned,
 * normalized `.glb` model if listed in AVAILABLE_GLB_MODELS.
 * Uses `SkeletonUtils.clone` so rigged `SkinnedMesh` characters keep working skeletons!
 * Objects whose `name` is in `keepNames` (e.g. 'weapon_pivot', 'aura_ring') are preserved!
 */
export function trySwapWithGlb(
  key: ModelKey,
  container: THREE.Group,
  scaleMult = 1.0,
  keepNames: string[] = [],
  onReady?: (instance: GlbInstance) => void
): void {
  if (!AVAILABLE_GLB_MODELS.has(key)) return;
  const variant = pickModelVariant(key);
  loadGlbPrototype(key, variant).then((proto) => {
    if (!proto) return;
    // Hide fallback meshes while preserving named anchors (weapons, rings, flames)
    for (const child of container.children) {
      if (keepNames.includes(child.name)) continue;
      child.visible = false;
    }
    const clone = SkeletonUtils.clone(proto.scene) as THREE.Group;
    clone.name = `glb_${variant.file}`;
    clone.scale.multiplyScalar(scaleMult);
    container.add(clone);
    onReady?.({ object: clone, animations: proto.animations });
  });
}
