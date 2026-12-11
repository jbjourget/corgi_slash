import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { BiomeId } from '../types';
import type { GeneratedDungeon, PropPlacement } from './DungeonGenerator';
import { buildChunkedDungeonMeshes, type TerrainChunk } from './VoxelChunkMesher';
import { populateModularDungeonKit } from './ModularKitInstancer';
import type { GlbAnimator } from '../voxel/ModelRegistry';
import {
  addTexturedBox,
  addVoxelBox,
  createAbyssalCrystalClusterMesh,
  createBarrelClusterMesh,
  createBonePileMesh,
  createBreachMesh,
  createCampfireMesh,
  createChiseledPillarMesh,
  createGnarledTreeMesh,
  createGothicArchwayMesh,
  createMapDeviceMesh,
  createNpcBlacksmithMesh,
  createObsidianMonolithMesh,
  createRubblePileMesh,
  createSarcophagusMesh,
  createStrongboxMesh,
  createWetlandsHutMesh,
  getVoxelMaterial,
} from '../voxel/VoxelModels';
import {
  getSharedPropMaterials,
  getSplatterDecalMaterial,
  setTextureAnisotropy,
  type WaterShaderUniforms,
} from '../voxel/VoxelTextures';

interface VoxelParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface RingVfx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface SlashVfx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface LightningVfx {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface TelegraphMesh {
  group: THREE.Group;
  fill: THREE.Mesh;
}

export interface BreakableCrate {
  id: string;
  x: number;
  z: number;
  mesh: THREE.Group;
  broken: boolean;
}

export interface DungeonShrine {
  id: string;
  x: number;
  z: number;
  mesh: THREE.Group;
  used: boolean;
}

export interface WorldEventNode {
  id: string;
  kind: 'strongbox' | 'breach' | 'npc_vendor' | 'map_device';
  label: string;
  x: number;
  z: number;
  mesh: THREE.Group;
  state: 'idle' | 'active' | 'done';
  guardIds: number[];
  timer: number;
}

const PARTICLE_BOX = new THREE.BoxGeometry(1, 1, 1);
const DECAL_GEO = new THREE.PlaneGeometry(1, 1);

/**
 * Ensures transparent meshes (translucent water, abyssal glow mist, blood decals, VFX rings)
 * are excluded from GTAO's opaque depth/normal G-buffer pass so contact shadows render crisply
 * on submerged rocks and 3D flagstones without rectangular artifacts.
 */
class TransparentSafeGTAOPass extends GTAOPass {
  public _overrideVisibility(): void {
    const baseFn = (GTAOPass.prototype as unknown as { _overrideVisibility?: () => void })._overrideVisibility;
    baseFn?.call(this);
    const cache = (this as unknown as { _visibilityCache?: THREE.Object3D[] })._visibilityCache;
    if (!cache) return;
    this.scene.traverse((obj) => {
      if (!obj.visible || !(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      const isTransparent = Array.isArray(mat) ? mat.some((m) => m.transparent) : Boolean(mat?.transparent);
      if (isTransparent) {
        obj.visible = false;
        cache.push(obj);
      }
    });
  }
}

export class DungeonRenderer {
  public renderer: THREE.WebGLRenderer;
  public composer: EffectComposer;
  private gtaoPass: GTAOPass;
  private bloomPass: UnrealBloomPass;
  private readonly isCoarseTouch: boolean;
  public scene: THREE.Scene;
  public camera: THREE.OrthographicCamera;

  private worldGroup = new THREE.Group();
  private decalGroup = new THREE.Group();
  private entityGroup = new THREE.Group();
  private vfxGroup = new THREE.Group();

  private dungeonBuildId = 0;
  private terrainChunks: TerrainChunk[] = [];
  private hazardMaterial: THREE.MeshStandardMaterial | null = null;
  private waterUniforms: WaterShaderUniforms | null = null;
  private hazardTexture: THREE.Texture | null = null;
  private hazardNormalTexture: THREE.Texture | null = null;
  private activeBiome: BiomeId = 'crypt';
  private weatherTimer = 0;

  private playerLight: THREE.PointLight;
  private dirLight: THREE.DirectionalLight;
  private ambientLight: THREE.HemisphereLight;
  private hoverRing: THREE.Mesh;
  private moveMarker: THREE.Mesh;
  private moveMarkerTimer = 0;

  private frustumSize = 18;
  private aspect = 16 / 9;
  private camTarget = new THREE.Vector3();
  private shakeMag = 0;
  private shakeDur = 0;
  private shakeTimer = 0;

  private particles: VoxelParticle[] = [];
  private rings: RingVfx[] = [];
  private slashes: SlashVfx[] = [];
  private lightnings: LightningVfx[] = [];
  private torchFlames: THREE.Mesh[] = [];
  private torchPositions: Array<{ x: number; z: number }> = [];
  private torchLights: THREE.PointLight[] = [];
  private portalGroup: THREE.Group | null = null;
  private telegraphMap = new Map<number, TelegraphMesh>();
  private decals: THREE.Mesh[] = [];

  public crates: BreakableCrate[] = [];
  public shrines: DungeonShrine[] = [];
  public events: WorldEventNode[] = [];

  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;

    // Max anisotropic filtering keeps Poly Haven PBR stone & normal maps razor-sharp at isometric angles
    setTextureAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    this.isCoarseTouch =
      (typeof window !== 'undefined' &&
        (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0)) ||
      false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x09080e);
    this.scene.fog = new THREE.FogExp2(0x0a0910, 0.011);

    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 180);

    this.ambientLight = new THREE.HemisphereLight(0xaec2eb, 0x2a2334, 1.35);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xeef2ff, 1.65);
    this.dirLight.castShadow = true;
    const shadowSize = this.isCoarseTouch ? 1024 : 2048;
    this.dirLight.shadow.mapSize.width = shadowSize;
    this.dirLight.shadow.mapSize.height = shadowSize;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 90;
    const sc = 20;
    this.dirLight.shadow.camera.left = -sc;
    this.dirLight.shadow.camera.right = sc;
    this.dirLight.shadow.camera.top = sc;
    this.dirLight.shadow.camera.bottom = -sc;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.022;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    this.playerLight = new THREE.PointLight(0xffb85c, 3.6, 18, 1.35);
    this.scene.add(this.playerLight);

    for (let i = 0; i < 6; i++) {
      const tl = new THREE.PointLight(0xff9436, 4.4, 17, 1.3);
      tl.position.set(0, -100, 0);
      this.scene.add(tl);
      this.torchLights.push(tl);
    }

    // Enemy hover telegraph target ring
    this.hoverRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.12, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    this.hoverRing.rotation.x = -Math.PI / 2;
    this.hoverRing.visible = false;
    this.scene.add(this.hoverRing);

    // Click-to-Move ground ring
    this.moveMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.48, 20),
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    this.moveMarker.rotation.x = -Math.PI / 2;
    this.moveMarker.visible = false;
    this.scene.add(this.moveMarker);

    this.scene.add(this.worldGroup);
    this.scene.add(this.decalGroup);
    this.scene.add(this.entityGroup);
    this.scene.add(this.vfxGroup);

    // Selective Dark-Fantasy Post-Processing Pipeline: Render -> GTAO Contact Shadows -> Bloom -> Output
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    const aoScale = this.isCoarseTouch ? 0.5 : 0.75;
    this.gtaoPass = new TransparentSafeGTAOPass(
      this.scene,
      this.camera,
      Math.max(256, Math.floor(window.innerWidth * aoScale)),
      Math.max(256, Math.floor(window.innerHeight * aoScale))
    );
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = this.isCoarseTouch ? 0.62 : 0.72;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.48,
      distanceExponent: 1.6,
      thickness: 0.85,
      scale: 1.15,
      samples: this.isCoarseTouch ? 8 : 12,
      distanceFallOff: 1.0,
    });
    this.gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      rings: 2,
      samples: this.isCoarseTouch ? 8 : 12,
    });
    this.composer.addPass(this.gtaoPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.3,
      0.42,
      0.95
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  public getEntityGroup(): THREE.Group {
    return this.entityGroup;
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    const aoScale = this.isCoarseTouch ? 0.5 : 0.75;
    this.gtaoPass.setSize(Math.max(256, Math.floor(width * aoScale)), Math.max(256, Math.floor(height * aoScale)));
    this.bloomPass.setSize(width, height);
    this.aspect = Math.max(0.5, width / Math.max(1, height));
    this.updateFrustum();
  }

  public adjustZoom(delta: number): void {
    this.frustumSize = Math.max(12.5, Math.min(25, this.frustumSize + delta));
    this.updateFrustum();
  }

  private updateFrustum(): void {
    const halfH = this.frustumSize / 2;
    const halfW = halfH * this.aspect;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  public shake(magnitude: number, duration: number): void {
    if (magnitude >= this.shakeMag * (this.shakeTimer / Math.max(0.01, this.shakeDur))) {
      this.shakeMag = magnitude;
      this.shakeDur = duration;
      this.shakeTimer = duration;
    }
  }

  public snapCamera(x: number, z: number): void {
    this.camTarget.set(x, 0, z);
    this.applyCameraPosition(0, 0);
  }

  public updateCamera(targetX: number, targetZ: number, dt: number): void {
    const smooth = 1 - Math.exp(-8.5 * dt);
    this.camTarget.x += (targetX - this.camTarget.x) * smooth;
    this.camTarget.z += (targetZ - this.camTarget.z) * smooth;

    let sx = 0;
    let sz = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeDur > 0 ? this.shakeTimer / this.shakeDur : 0;
      const m = this.shakeMag * decay;
      sx = (Math.random() * 2 - 1) * m;
      sz = (Math.random() * 2 - 1) * m;
    }

    this.applyCameraPosition(sx, sz);

    this.playerLight.position.set(targetX, 3.6, targetZ);
    this.dirLight.position.set(targetX + 18, 28, targetZ + 14);
    this.dirLight.target.position.set(targetX, 0, targetZ);
  }

  private applyCameraPosition(shakeX: number, shakeZ: number): void {
    const dist = 28;
    this.camera.position.set(
      this.camTarget.x + dist + shakeX,
      dist * 1.05,
      this.camTarget.z + dist + shakeZ
    );
    this.camera.lookAt(this.camTarget.x + shakeX, 0.4, this.camTarget.z + shakeZ);
  }

  public setHoverTarget(x: number, z: number, radius: number, colorHex: number, visible: boolean): void {
    this.hoverRing.visible = visible;
    if (visible) {
      this.hoverRing.position.set(x, 0.16, z);
      this.hoverRing.scale.setScalar(radius * 1.3);
      (this.hoverRing.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    }
  }

  public showMoveMarker(x: number, z: number): void {
    this.moveMarker.visible = true;
    this.moveMarker.position.set(x, 0.15, z);
    this.moveMarker.scale.setScalar(1);
    this.moveMarkerTimer = 0.45;
  }

  public screenToGround(screenX: number, screenY: number, viewW: number, viewH: number): { x: number; z: number } {
    const ndcX = (screenX / Math.max(1, viewW)) * 2 - 1;
    const ndcY = -(screenY / Math.max(1, viewH)) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return { x: this.camTarget.x, z: this.camTarget.z };
  }

  public worldToScreen(
    x: number,
    y: number,
    z: number,
    viewW: number,
    viewH: number
  ): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z);
    v.project(this.camera);
    const visible = v.z >= -1 && v.z <= 1;
    return {
      x: (v.x * 0.5 + 0.5) * viewW,
      y: (-v.y * 0.5 + 0.5) * viewH,
      visible,
    };
  }

  public clearVfxAndEntities(): void {
    this.entityGroup.clear();
    this.vfxGroup.clear();
    this.decalGroup.clear();
    this.decals = [];
    this.particles = [];
    this.rings = [];
    this.slashes = [];
    this.lightnings = [];
    this.telegraphMap.clear();
    this.portalGroup = null;
    this.hoverRing.visible = false;
    this.moveMarker.visible = false;
  }

  public buildDungeonWorld(dungeon: GeneratedDungeon): void {
    // Dispose previous chunk geometries to keep GPU memory clean across zone transitions
    for (const chunk of this.terrainChunks) {
      chunk.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
    }
    this.terrainChunks = [];
    this.hazardMaterial = null;
    this.waterUniforms = null;
    this.hazardTexture = null;
    this.hazardNormalTexture = null;

    this.worldGroup.clear();
    const buildId = ++this.dungeonBuildId;
    this.torchFlames = [];
    this.torchPositions = [];
    this.crates = [];
    this.shrines = [];
    this.events = [];
    this.portalGroup = null;

    const biome = dungeon.act.biome;
    this.activeBiome = biome;
    this.configureBiomeLighting(biome, dungeon.act.isHideout ?? false);

    // 1. Chunked 16x16 Terrain + Extended Deep Water Basins / Volcanic Chasm (Zero Black Void!)
    const built = buildChunkedDungeonMeshes(dungeon, 16);
    this.terrainChunks = built.chunks;
    this.hazardMaterial = built.hazardMaterial;
    this.waterUniforms = built.waterUniforms;
    this.hazardTexture = built.hazardTexture;
    this.hazardNormalTexture = built.hazardNormalTexture;
    for (const chunk of this.terrainChunks) {
      this.worldGroup.add(chunk.group);
    }

    // 1B. Modular Blender 3D Kit Instancer (Sculpted 3D flagstones, rubble, eroded wall crowns, buttresses & submerged ruins!)
    populateModularDungeonKit(dungeon, this.worldGroup, () => this.dungeonBuildId === buildId);

    // 2. Start Waypoint & Boss Medallion (for combat dungeons)
    const wp = new THREE.Group();
    wp.position.set(dungeon.startPos.x, 0.14, dungeon.startPos.z);
    const wpRing = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.55, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    wpRing.rotation.x = -Math.PI / 2;
    wp.add(wpRing);
    this.worldGroup.add(wp);

    if (!dungeon.isCamp) {
      const bm = new THREE.Mesh(
        new THREE.RingGeometry(2.6, 3.1, 32),
        new THREE.MeshBasicMaterial({
          color: biome === 'abyss' ? 0xf43f5e : biome === 'wetlands' ? 0x22c55e : 0xc026d3,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.5,
        })
      );
      bm.rotation.x = -Math.PI / 2;
      bm.position.set(dungeon.bossPos.x, 0.14, dungeon.bossPos.z);
      this.worldGroup.add(bm);
    }

    // 3. Biome & Hub Props + Kitbashing Clutter + Random Events
    for (const p of dungeon.props) {
      this.buildProp(p, biome, dungeon.act.isHideout ?? false);
    }
  }

  private configureBiomeLighting(biome: BiomeId, isHideout: boolean): void {
    const torchHex =
      biome === 'wetlands'
        ? 0xffa63d
        : biome === 'abyss'
          ? 0xff6e4a
          : isHideout
            ? 0xc084fc
            : 0xff9a38;
    for (const tl of this.torchLights) {
      tl.color.setHex(torchHex);
    }

    if (biome === 'camp') {
      const bg = isHideout ? 0x100b18 : 0x0f0c0a;
      this.scene.background = new THREE.Color(bg);
      this.scene.fog = new THREE.FogExp2(bg, 0.0085);
      this.ambientLight.color.setHex(isHideout ? 0xc8b8f8 : 0xfde68a);
      this.ambientLight.groundColor.setHex(0x36281e);
      this.ambientLight.intensity = 1.42;
      this.dirLight.color.setHex(0xfff1d4);
      this.dirLight.intensity = 1.62;
      this.playerLight.color.setHex(0xffc068);
    } else if (biome === 'crypt') {
      // Target 1: Cool moonlit slate-blue ambient contrasted with warm orange torches
      this.scene.background = new THREE.Color(0x0b0d14);
      this.scene.fog = new THREE.FogExp2(0x0b0d14, 0.0115);
      this.ambientLight.color.setHex(0x9bb8e8);
      this.ambientLight.groundColor.setHex(0x282d3e);
      this.ambientLight.intensity = 1.38;
      this.dirLight.color.setHex(0xdce8ff);
      this.dirLight.intensity = 1.58;
      this.playerLight.color.setHex(0xffb45c);
    } else if (biome === 'wetlands') {
      // Target 2: Misty cold bog-green overcast contrasted with warm cabin lanterns & violet lightning
      this.scene.background = new THREE.Color(0x0c1510);
      this.scene.fog = new THREE.FogExp2(0x0c1510, 0.014);
      this.ambientLight.color.setHex(0x98c4a8);
      this.ambientLight.groundColor.setHex(0x213024);
      this.ambientLight.intensity = 1.42;
      this.dirLight.color.setHex(0xd0ead8);
      this.dirLight.intensity = 1.5;
      this.playerLight.color.setHex(0xffc466);
    } else {
      // Target 3: Readable dark charcoal basalt + dramatic warm volcanic lava under-glow!
      this.scene.background = new THREE.Color(0x160a10);
      this.scene.fog = new THREE.FogExp2(0x160a10, 0.011);
      this.ambientLight.color.setHex(0xc8a4dc);
      this.ambientLight.groundColor.setHex(0x8e2c16);
      this.ambientLight.intensity = 1.48;
      this.dirLight.color.setHex(0xffc8b0);
      this.dirLight.intensity = 1.62;
      this.playerLight.color.setHex(0xff9654);
    }
  }

  private buildProp(p: PropPlacement, biome: BiomeId, isHideout: boolean): void {
    const pm = getSharedPropMaterials();
    let g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.rotY;
    g.scale.setScalar(p.scale);

    if (p.kind === 'pillar') {
      g = createChiseledPillarMesh(biome === 'wetlands', biome === 'abyss');
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'sarcophagus') {
      g = createSarcophagusMesh(biome === 'wetlands');
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'torch') {
      addTexturedBox(g, 0.22, 1.55, 0.22, 0, 0.78, 0, pm.ironMetal);
      addTexturedBox(g, 0.44, 0.2, 0.44, 0, 1.6, 0, pm.ironMetal);
      const flameColor = biome === 'wetlands' ? 0xf59e0b : 0xf97316;
      const flame = addVoxelBox(g, 0.28, 0.4, 0.28, 0, 1.88, 0, 0xffb347, flameColor, 1.45);
      this.torchFlames.push(flame);
      this.torchPositions.push({ x: p.x, z: p.z });
    } else if (p.kind === 'hut') {
      g = createWetlandsHutMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'tree') {
      g = createGnarledTreeMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'crystal') {
      g = createAbyssalCrystalClusterMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'crate') {
      addTexturedBox(g, 0.9, 0.85, 0.9, 0, 0.42, 0, pm.woodPlank);
      addTexturedBox(g, 0.96, 0.14, 0.96, 0, 0.72, 0, pm.darkWood);
      addTexturedBox(g, 0.96, 0.14, 0.96, 0, 0.16, 0, pm.darkWood);
      this.crates.push({ id: p.id ?? `crate-${this.crates.length}`, x: p.x, z: p.z, mesh: g, broken: false });
    } else if (p.kind === 'shrine') {
      addTexturedBox(g, 1.2, 0.35, 1.2, 0, 0.18, 0, pm.darkStone);
      addTexturedBox(g, 0.55, 1.35, 0.55, 0, 1.02, 0, pm.carvedStone);
      addVoxelBox(g, 0.42, 0.42, 0.42, 0, 2.0, 0, 0xfacc15, 0xf59e0b, 2.1);
      this.shrines.push({ id: p.id ?? 'shrine', x: p.x, z: p.z, mesh: g, used: false });
    } else if (p.kind === 'strongbox') {
      g = createStrongboxMesh();
      g.position.set(p.x, 0, p.z);
      this.events.push({
        id: p.id ?? 'strongbox',
        kind: 'strongbox',
        label: p.label ?? "Coffre-Fort d'Arcaniste [F]",
        x: p.x,
        z: p.z,
        mesh: g,
        state: 'idle',
        guardIds: [],
        timer: 0,
      });
    } else if (p.kind === 'breach') {
      g = createBreachMesh();
      g.position.set(p.x, 0, p.z);
      this.events.push({
        id: p.id ?? 'breach',
        kind: 'breach',
        label: p.label ?? 'Brèche du Néant [F]',
        x: p.x,
        z: p.z,
        mesh: g,
        state: 'idle',
        guardIds: [],
        timer: 0,
      });
    } else if (p.kind === 'npc_vendor') {
      g = createNpcBlacksmithMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      this.torchPositions.push({ x: p.x - 1.2, z: p.z - 0.4 });
      this.events.push({
        id: p.id ?? 'npc-vendor',
        kind: 'npc_vendor',
        label: p.label ?? 'Forge-Toutou [F]',
        x: p.x,
        z: p.z,
        mesh: g,
        state: 'idle',
        guardIds: [],
        timer: 0,
      });
    } else if (p.kind === 'map_device') {
      g = createMapDeviceMesh(isHideout);
      g.position.set(p.x, 0, p.z);
      this.events.push({
        id: p.id ?? 'map-device',
        kind: 'map_device',
        label: p.label ?? 'Portail de Campagne [F]',
        x: p.x,
        z: p.z,
        mesh: g,
        state: 'idle',
        guardIds: [],
        timer: 0,
      });
    } else if (p.kind === 'campfire') {
      g = createCampfireMesh();
      g.position.set(p.x, 0, p.z);
      this.torchPositions.push({ x: p.x, z: p.z });
    } else if (p.kind === 'archway') {
      g = createGothicArchwayMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'rubble') {
      g = createRubblePileMesh(biome === 'wetlands');
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'bones') {
      g = createBonePileMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'barrel') {
      g = createBarrelClusterMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    } else if (p.kind === 'monolith') {
      g = createObsidianMonolithMesh();
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rotY;
      g.scale.setScalar(p.scale);
    }

    this.worldGroup.add(g);
  }

  public spawnEndPortal(x: number, z: number): void {
    if (this.portalGroup) return;
    const pm = getSharedPropMaterials();
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    addTexturedBox(g, 0.48, 2.8, 0.48, -1.25, 1.4, 0, pm.carvedStone);
    addTexturedBox(g, 0.48, 2.8, 0.48, 1.25, 1.4, 0, pm.carvedStone);
    addTexturedBox(g, 3.1, 0.48, 0.58, 0, 2.9, 0, pm.darkStone);

    const swirl = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 2.5),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    swirl.name = 'portal_swirl';
    swirl.position.y = 1.4;
    g.add(swirl);

    const floorRing = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 1.85, 28),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.08;
    g.add(floorRing);

    this.portalGroup = g;
    this.vfxGroup.add(g);
  }

  /** Persistent wet glossy blood, toxic ichor, or scorch splatters on the dungeon floor */
  public spawnGroundDecal(x: number, z: number, colorHex: number, size = 1.0): void {
    const mat = getSplatterDecalMaterial(colorHex);
    const mesh = new THREE.Mesh(DECAL_GEO, mat);
    mesh.receiveShadow = true;
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    const s = size * (0.95 + Math.random() * 0.75);
    mesh.scale.set(s, s * (0.8 + Math.random() * 0.35), 1);
    mesh.position.set(x + (Math.random() - 0.5) * 0.35, 0.125, z + (Math.random() - 0.5) * 0.35);
    this.decalGroup.add(mesh);
    this.decals.push(mesh);

    if (this.decals.length > 140) {
      const oldest = this.decals.shift()!;
      this.decalGroup.remove(oldest);
    }
  }

  public spawnVoxelBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 10,
    speed = 5.5,
    size = 0.18
  ): void {
    const mat = getVoxelMaterial(colorHex, colorHex, 0.55, 0.55);
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 260) break;
      const mesh = new THREE.Mesh(PARTICLE_BOX, mat);
      const s = size * (0.65 + Math.random() * 0.75);
      mesh.scale.set(s, s, s);
      mesh.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      this.vfxGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.2 + Math.random() * 4.5,
        vz: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        gravity: 14,
      });
    }
  }

  public spawnRingVfx(x: number, z: number, maxRadius: number, colorHex: number, duration = 0.36): void {
    const geo = new THREE.RingGeometry(0.75, 1.0, 28);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.12, z);
    mesh.scale.setScalar(0.3);
    this.vfxGroup.add(mesh);
    this.rings.push({ mesh, life: duration, maxLife: duration, maxScale: maxRadius });
  }

  public spawnSlashVfx(x: number, z: number, angleY: number, radius: number, colorHex: number): void {
    const geo = new THREE.RingGeometry(radius * 0.48, radius, 16, 1, -Math.PI * 0.42, Math.PI * 0.84);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = angleY - Math.PI / 2;
    mesh.position.set(x, 0.55, z);
    this.vfxGroup.add(mesh);
    this.slashes.push({ mesh, life: 0.18, maxLife: 0.18 });
  }

  public spawnLightningBolt(x1: number, z1: number, x2: number, z2: number, colorHex = 0x7dd3fc): void {
    const pts: THREE.Vector3[] = [];
    const segs = 7;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const jitter = i === 0 || i === segs ? 0 : 0.42;
      pts.push(
        new THREE.Vector3(
          x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
          0.95 + Math.sin(t * Math.PI) * 0.35 + (Math.random() - 0.5) * jitter * 0.5,
          z1 + (z2 - z1) * t + (Math.random() - 0.5) * jitter
        )
      );
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 1,
    });
    const line = new THREE.Line(geo, mat);
    this.vfxGroup.add(line);
    this.lightnings.push({ line, life: 0.24, maxLife: 0.24 });
  }

  public syncTelegraphZone(
    id: number,
    x: number,
    z: number,
    radius: number,
    progress: number,
    colorHex: number
  ): void {
    let entry = this.telegraphMap.get(id);
    if (!entry) {
      const group = new THREE.Group();
      group.position.set(x, 0.09, z);
      const outer = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.9, radius, 28),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.88 })
      );
      outer.rotation.x = -Math.PI / 2;
      group.add(outer);

      const fill = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 28),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.34 })
      );
      fill.rotation.x = -Math.PI / 2;
      fill.scale.setScalar(0.05);
      group.add(fill);

      this.vfxGroup.add(group);
      entry = { group, fill };
      this.telegraphMap.set(id, entry);
    }
    entry.fill.scale.setScalar(Math.max(0.05, Math.min(1, progress)));
  }

  public removeTelegraphZone(id: number): void {
    const entry = this.telegraphMap.get(id);
    if (!entry) return;
    this.vfxGroup.remove(entry.group);
    this.telegraphMap.delete(id);
  }

  public updateVfx(dt: number, time: number): void {
    // 1. Chunk Distance Culling (keeps 80x80 maps locked at 60 FPS)
    const cullDistSq = 46 * 46;
    for (let i = 0; i < this.terrainChunks.length; i++) {
      const ch = this.terrainChunks[i];
      const dx = ch.centerX - this.camTarget.x;
      const dz = ch.centerZ - this.camTarget.z;
      ch.group.visible = dx * dx + dz * dz < cullDistSq;
    }

    // 2. Animated translucent depth water shader (with live torch specular reflections!) & volcanic magma
    if (this.waterUniforms) {
      this.waterUniforms.uTime.value = time;
    }
    if (this.hazardTexture) {
      const speed = this.activeBiome === 'abyss' ? 0.042 : 0.032;
      this.hazardTexture.offset.x = (this.hazardTexture.offset.x + dt * speed) % 1;
      this.hazardTexture.offset.y = (this.hazardTexture.offset.y + dt * speed * 0.55) % 1;
    }
    if (this.hazardNormalTexture) {
      const nSpeed = this.activeBiome === 'abyss' ? 0.035 : 0.048;
      this.hazardNormalTexture.offset.x = (this.hazardNormalTexture.offset.x - dt * nSpeed * 0.7) % 1;
      this.hazardNormalTexture.offset.y = (this.hazardNormalTexture.offset.y + dt * nSpeed) % 1;
    }
    if (this.hazardMaterial && this.activeBiome === 'abyss') {
      this.hazardMaterial.emissiveIntensity = 1.05 + Math.sin(time * 2.1) * 0.16;
    }

    // 3. Subtle atmospheric biome weather particles (wetlands rain, abyss embers, crypt motes)
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0 && this.particles.length < 180) {
      this.weatherTimer = this.activeBiome === 'wetlands' ? 0.045 : this.activeBiome === 'abyss' ? 0.08 : 0.14;
      const wx = this.camTarget.x + (Math.random() - 0.5) * 26;
      const wz = this.camTarget.z + (Math.random() - 0.5) * 26;
      if (this.activeBiome === 'wetlands') {
        const mat = getVoxelMaterial(0x93c5fd, 0x60a5fa, 0.5, 0.3);
        const mesh = new THREE.Mesh(PARTICLE_BOX, mat);
        mesh.scale.set(0.045, 0.55, 0.045);
        mesh.position.set(wx, 10.5, wz);
        this.vfxGroup.add(mesh);
        this.particles.push({
          mesh,
          vx: -1.4,
          vy: -17,
          vz: 0.8,
          life: 0.65,
          maxLife: 0.65,
          gravity: 0,
        });
      } else if (this.activeBiome === 'abyss') {
        const mat = getVoxelMaterial(0xfb923c, 0xf97316, 1.9, 0.4);
        const mesh = new THREE.Mesh(PARTICLE_BOX, mat);
        const s = 0.08 + Math.random() * 0.08;
        mesh.scale.set(s, s, s);
        mesh.position.set(wx, 0.25, wz);
        this.vfxGroup.add(mesh);
        this.particles.push({
          mesh,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 1.8 + Math.random() * 1.8,
          vz: (Math.random() - 0.5) * 1.4,
          life: 1.4,
          maxLife: 1.4,
          gravity: -0.6,
        });
      } else if (this.activeBiome === 'crypt') {
        const mat = getVoxelMaterial(0xc4b5fd, 0x818cf8, 0.6, 0.7);
        const mesh = new THREE.Mesh(PARTICLE_BOX, mat);
        mesh.scale.set(0.06, 0.06, 0.06);
        mesh.position.set(wx, 0.8 + Math.random() * 3.5, wz);
        this.vfxGroup.add(mesh);
        this.particles.push({
          mesh,
          vx: (Math.random() - 0.5) * 0.4,
          vy: 0.25 + Math.random() * 0.3,
          vz: (Math.random() - 0.5) * 0.4,
          life: 1.8,
          maxLife: 1.8,
          gravity: 0,
        });
      }
    }

    // Flicker wall torches
    for (let i = 0; i < this.torchFlames.length; i++) {
      const f = this.torchFlames[i];
      const s = 0.88 + 0.18 * Math.sin(time * 13 + i * 1.9);
      f.scale.set(0.32 * s, 0.44 * s, 0.32 * s);
    }

    // Rotate Atlas Map Device core & animate idle GLB NPCs (e.g. Forge-Toutou)
    for (const ev of this.events) {
      const core = ev.mesh.getObjectByName('map_device_core');
      if (core) {
        core.rotation.y += dt * 1.8;
        core.rotation.x += dt * 1.1;
      }
      const npcAnim = ev.mesh.userData.glbAnimator as GlbAnimator | undefined;
      if (npcAnim) {
        npcAnim.update({ dt, time, isMoving: false, walkPhase: 0 });
      }
    }

    // Click-to-Move marker fade
    if (this.moveMarkerTimer > 0) {
      this.moveMarkerTimer -= dt;
      this.moveMarker.scale.setScalar(0.75 + (this.moveMarkerTimer / 0.45) * 0.55);
      (this.moveMarker.material as THREE.MeshBasicMaterial).opacity = Math.max(0, this.moveMarkerTimer / 0.45);
      if (this.moveMarkerTimer <= 0) this.moveMarker.visible = false;
    }

    // Snap 6 dynamic flickering PointLights to nearest torches
    if (this.torchPositions.length > 0) {
      const sorted = this.torchPositions
        .map((tp, idx) => ({
          x: tp.x,
          z: tp.z,
          idx,
          dSq: (tp.x - this.camTarget.x) ** 2 + (tp.z - this.camTarget.z) ** 2,
        }))
        .sort((a, b) => a.dSq - b.dSq);

      for (let i = 0; i < this.torchLights.length; i++) {
        const tl = this.torchLights[i];
        const t = sorted[i];
        if (t && t.dSq < 460) {
          tl.position.set(t.x, 2.35, t.z);
          tl.intensity = 4.4 + Math.sin(time * 12 + t.idx * 2.1) * 0.7;
          if (this.waterUniforms) {
            this.waterUniforms.uTorchPos.value[i].set(t.x, 2.35, t.z);
          }
        } else {
          tl.intensity = 0;
          if (this.waterUniforms) {
            this.waterUniforms.uTorchPos.value[i].set(0, -100, 0);
          }
        }
      }
    } else if (this.waterUniforms) {
      for (let i = 0; i < 6; i++) {
        this.waterUniforms.uTorchPos.value[i].set(0, -100, 0);
      }
    }

    if (this.portalGroup) {
      const swirl = this.portalGroup.getObjectByName('portal_swirl');
      if (swirl) swirl.scale.x = 0.92 + Math.sin(time * 5) * 0.08;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.vfxGroup.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.gravity === 0 && p.vy < -5) {
        if (p.mesh.position.y < 0.08) {
          // Subtle raindrop splash ripple in Wetlands (inspired by Target 2!)
          if (this.activeBiome === 'wetlands' && this.rings.length < 18 && Math.random() < 0.22) {
            this.spawnRingVfx(p.mesh.position.x, p.mesh.position.z, 0.42, 0x8fb8a0, 0.32);
          }
          this.vfxGroup.remove(p.mesh);
          this.particles.splice(i, 1);
          continue;
        }
      } else {
        p.mesh.rotation.x += dt * 7;
        p.mesh.rotation.y += dt * 5;
        if (p.mesh.position.y < 0.08) {
          p.mesh.position.y = 0.08;
          p.vy *= -0.35;
          p.vx *= 0.7;
          p.vz *= 0.7;
        }
        const ratio = Math.max(0.01, p.life / p.maxLife);
        p.mesh.scale.multiplyScalar(0.97 + ratio * 0.03);
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.vfxGroup.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - prog, 3);
      r.mesh.scale.setScalar(0.3 + eased * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.92;
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.vfxGroup.remove(s.mesh);
        s.mesh.geometry.dispose();
        (s.mesh.material as THREE.Material).dispose();
        this.slashes.splice(i, 1);
        continue;
      }
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (s.life / s.maxLife) * 0.88;
    }

    for (let i = this.lightnings.length - 1; i >= 0; i--) {
      const l = this.lightnings[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.vfxGroup.remove(l.line);
        l.line.geometry.dispose();
        (l.line.material as THREE.Material).dispose();
        this.lightnings.splice(i, 1);
        continue;
      }
      (l.line.material as THREE.LineBasicMaterial).opacity = l.life / l.maxLife;
    }
  }

  public render(): void {
    this.composer.render();
  }
}
