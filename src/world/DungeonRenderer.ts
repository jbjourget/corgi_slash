import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { BiomeId } from '../types';
import type { GeneratedDungeon, PropPlacement } from './DungeonGenerator';
import { buildChunkedDungeonMeshes, type TerrainChunk } from './VoxelChunkMesher';
import {
  addVoxelBox,
  createBarrelClusterMesh,
  createBonePileMesh,
  createBreachMesh,
  createCampfireMesh,
  createGothicArchwayMesh,
  createMapDeviceMesh,
  createNpcBlacksmithMesh,
  createObsidianMonolithMesh,
  createRubblePileMesh,
  createStrongboxMesh,
  getVoxelMaterial,
} from '../voxel/VoxelModels';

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

export class DungeonRenderer {
  public renderer: THREE.WebGLRenderer;
  public composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  public scene: THREE.Scene;
  public camera: THREE.OrthographicCamera;

  private worldGroup = new THREE.Group();
  private decalGroup = new THREE.Group();
  private entityGroup = new THREE.Group();
  private vfxGroup = new THREE.Group();

  private terrainChunks: TerrainChunk[] = [];
  private hazardTexture: THREE.CanvasTexture | null = null;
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
    this.renderer.toneMappingExposure = 1.32;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0a10);
    this.scene.fog = new THREE.FogExp2(0x0c0b12, 0.011);

    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 180);

    this.ambientLight = new THREE.HemisphereLight(0xb2c2e8, 0x2f2838, 1.3);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xeef2ff, 1.42);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 1024;
    this.dirLight.shadow.mapSize.height = 1024;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 90;
    const sc = 24;
    this.dirLight.shadow.camera.left = -sc;
    this.dirLight.shadow.camera.right = sc;
    this.dirLight.shadow.camera.top = sc;
    this.dirLight.shadow.camera.bottom = -sc;
    this.dirLight.shadow.bias = -0.001;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    this.playerLight = new THREE.PointLight(0xffb85c, 4.0, 22, 1.25);
    this.scene.add(this.playerLight);

    for (let i = 0; i < 6; i++) {
      const tl = new THREE.PointLight(0xff9436, 3.2, 14, 1.35);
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

    // Selective AAA Post-Processing Bloom Pipeline
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.38, // tasteful glow strength
      0.45, // radius
      0.92 // high threshold so ONLY emissive torches/spells/crystals/loot bloom!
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
      this.hoverRing.position.set(x, 0.09, z);
      this.hoverRing.scale.setScalar(radius * 1.3);
      (this.hoverRing.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    }
  }

  public showMoveMarker(x: number, z: number): void {
    this.moveMarker.visible = true;
    this.moveMarker.position.set(x, 0.08, z);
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
    this.hazardTexture = null;

    this.worldGroup.clear();
    this.torchFlames = [];
    this.torchPositions = [];
    this.crates = [];
    this.shrines = [];
    this.events = [];
    this.portalGroup = null;

    const biome = dungeon.act.biome;
    this.activeBiome = biome;
    this.configureBiomeLighting(biome, dungeon.act.isHideout ?? false);

    // 1. Chunked 16x16 Greedy Mesher + Pixel-Art PBR Textures + Baked Per-Vertex Ambient Occlusion
    const built = buildChunkedDungeonMeshes(dungeon, 16);
    this.terrainChunks = built.chunks;
    this.hazardTexture = built.hazardTexture;
    for (const chunk of this.terrainChunks) {
      this.worldGroup.add(chunk.group);
    }

    // 2. Start Waypoint & Boss Medallion (for combat dungeons)
    const wp = new THREE.Group();
    wp.position.set(dungeon.startPos.x, 0.04, dungeon.startPos.z);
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
      bm.position.set(dungeon.bossPos.x, 0.05, dungeon.bossPos.z);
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
        ? 0x86efac
        : biome === 'abyss'
          ? 0xfb7185
          : isHideout
            ? 0xc084fc
            : 0xff9d42;
    for (const tl of this.torchLights) {
      tl.color.setHex(torchHex);
    }

    if (biome === 'camp') {
      const bg = isHideout ? 0x100b18 : 0x120f0d;
      this.scene.background = new THREE.Color(bg);
      this.scene.fog = new THREE.FogExp2(bg, 0.008);
      this.ambientLight.color.setHex(isHideout ? 0xc4b5fd : 0xfde68a);
      this.ambientLight.groundColor.setHex(0x2d241c);
      this.ambientLight.intensity = 1.4;
      this.dirLight.color.setHex(0xfff4d6);
      this.dirLight.intensity = 1.48;
      this.playerLight.color.setHex(0xffc069);
    } else if (biome === 'crypt') {
      this.scene.background = new THREE.Color(0x0c0b12);
      this.scene.fog = new THREE.FogExp2(0x0c0b12, 0.011);
      this.ambientLight.color.setHex(0xb2c2e8);
      this.ambientLight.groundColor.setHex(0x2f2838);
      this.ambientLight.intensity = 1.32;
      this.dirLight.color.setHex(0xeef2ff);
      this.dirLight.intensity = 1.45;
      this.playerLight.color.setHex(0xffb85c);
    } else if (biome === 'wetlands') {
      this.scene.background = new THREE.Color(0x0d130f);
      this.scene.fog = new THREE.FogExp2(0x0d130f, 0.012);
      this.ambientLight.color.setHex(0xa8d6b4);
      this.ambientLight.groundColor.setHex(0x253324);
      this.ambientLight.intensity = 1.36;
      this.dirLight.color.setHex(0xddf5e2);
      this.dirLight.intensity = 1.4;
      this.playerLight.color.setHex(0xfde047);
    } else {
      this.scene.background = new THREE.Color(0x160a10);
      this.scene.fog = new THREE.FogExp2(0x160a10, 0.011);
      this.ambientLight.color.setHex(0xdf94b2);
      this.ambientLight.groundColor.setHex(0x451a1f);
      this.ambientLight.intensity = 1.3;
      this.dirLight.color.setHex(0xffcdc0);
      this.dirLight.intensity = 1.48;
      this.playerLight.color.setHex(0xff9b54);
    }
  }

  private buildProp(p: PropPlacement, biome: BiomeId, isHideout: boolean): void {
    let g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.rotY;
    g.scale.setScalar(p.scale);

    if (p.kind === 'pillar') {
      addVoxelBox(g, 1.5, 0.4, 1.5, 0, 0.2, 0, 0x4b4656);
      addVoxelBox(g, 1.15, 2.8, 1.15, 0, 1.8, 0, 0x5c5668);
      addVoxelBox(g, 1.45, 0.35, 1.45, 0, 3.3, 0, 0x4b4656);
      addVoxelBox(g, 0.3, 0.3, 1.2, 0, 2.0, 0, 0xf59e0b, 0xd97706, 1.2);
    } else if (p.kind === 'sarcophagus') {
      addVoxelBox(g, 1.25, 0.85, 2.1, 0, 0.42, 0, 0x4f4b57);
      addVoxelBox(g, 1.38, 0.24, 2.22, 0, 0.94, 0, 0x625d6b);
      addVoxelBox(g, 0.16, 0.12, 1.1, 0, 1.1, 0, 0x35313b);
      addVoxelBox(g, 0.65, 0.12, 0.16, 0, 1.1, -0.25, 0x35313b);
    } else if (p.kind === 'torch') {
      addVoxelBox(g, 0.22, 1.55, 0.22, 0, 0.78, 0, 0x3f3734);
      addVoxelBox(g, 0.44, 0.2, 0.44, 0, 1.6, 0, 0x574c45);
      const flameColor = biome === 'wetlands' ? 0x4ade80 : 0xf97316;
      const flame = addVoxelBox(g, 0.32, 0.44, 0.32, 0, 1.88, 0, 0xfef08a, flameColor, 2.4);
      this.torchFlames.push(flame);
      this.torchPositions.push({ x: p.x, z: p.z });
    } else if (p.kind === 'hut') {
      addVoxelBox(g, 2.5, 1.8, 2.2, 0, 0.9, 0, 0x4a3423);
      addVoxelBox(g, 0.75, 1.2, 0.2, 0, 0.6, 1.12, 0x140e0a);
      addVoxelBox(g, 2.8, 0.45, 2.6, 0, 1.95, 0, 0x35402b);
      addVoxelBox(g, 2.2, 0.45, 2.2, 0, 2.38, 0, 0x2b3622);
      addVoxelBox(g, 1.4, 0.45, 1.6, 0, 2.8, 0, 0x242e1d);
    } else if (p.kind === 'tree') {
      addVoxelBox(g, 0.55, 2.4, 0.55, 0, 1.2, 0, 0x38281c);
      addVoxelBox(g, 1.35, 0.32, 0.32, 0.45, 2.1, 0, 0x2e2117);
      addVoxelBox(g, 0.32, 0.32, 1.25, -0.25, 2.3, 0.4, 0x2e2117);
      addVoxelBox(g, 0.24, 0.85, 0.24, 0.95, 2.5, 0, 0x2e2117);
      addVoxelBox(g, 0.24, 0.75, 0.24, -0.5, 2.65, -0.35, 0x2e2117);
    } else if (p.kind === 'crystal') {
      addVoxelBox(g, 0.65, 2.5, 0.65, 0, 1.25, 0, 0xf43f5e, 0xe11d48, 1.7, 0.2, 0.3);
      addVoxelBox(g, 0.48, 1.7, 0.48, 0.55, 0.85, 0.25, 0xd946ef, 0xc026d3, 1.6, 0.2, 0.3);
      addVoxelBox(g, 0.44, 1.35, 0.44, -0.48, 0.68, -0.22, 0xfb7185, 0xf43f5e, 1.8, 0.2, 0.3);
    } else if (p.kind === 'crate') {
      addVoxelBox(g, 0.9, 0.85, 0.9, 0, 0.42, 0, 0x784b26);
      addVoxelBox(g, 0.96, 0.14, 0.96, 0, 0.72, 0, 0x4b2e16);
      addVoxelBox(g, 0.96, 0.14, 0.96, 0, 0.16, 0, 0x4b2e16);
      this.crates.push({ id: p.id ?? `crate-${this.crates.length}`, x: p.x, z: p.z, mesh: g, broken: false });
    } else if (p.kind === 'shrine') {
      addVoxelBox(g, 1.2, 0.35, 1.2, 0, 0.18, 0, 0x44403c);
      addVoxelBox(g, 0.55, 1.35, 0.55, 0, 1.02, 0, 0x57534e);
      addVoxelBox(g, 0.42, 0.42, 0.42, 0, 2.0, 0, 0xfacc15, 0xf59e0b, 2.0);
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
      const tone =
        biome === 'wetlands' ? 0x4c5442 : biome === 'abyss' ? 0x3b2a3e : biome === 'camp' ? 0x5c5347 : 0x514b5c;
      g = createRubblePileMesh(tone);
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
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    addVoxelBox(g, 0.45, 2.8, 0.45, -1.25, 1.4, 0, 0x3b3545);
    addVoxelBox(g, 0.45, 2.8, 0.45, 1.25, 1.4, 0, 0x3b3545);
    addVoxelBox(g, 3.1, 0.45, 0.55, 0, 2.9, 0, 0x524961);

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

  /** Persistent blood, toxic ichor, or scorch splatters on the dungeon floor (like image_2!) */
  public spawnGroundDecal(x: number, z: number, colorHex: number, size = 1.0): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(DECAL_GEO, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    const s = size * (0.7 + Math.random() * 0.65);
    mesh.scale.set(s, s * (0.65 + Math.random() * 0.45), 1);
    mesh.position.set(x + (Math.random() - 0.5) * 0.4, 0.045, z + (Math.random() - 0.5) * 0.4);
    this.decalGroup.add(mesh);
    this.decals.push(mesh);

    if (this.decals.length > 140) {
      const oldest = this.decals.shift()!;
      this.decalGroup.remove(oldest);
      (oldest.material as THREE.Material).dispose();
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

    // 2. Animated scrolling water / mire / magma surface UVs
    if (this.hazardTexture) {
      const speed = this.activeBiome === 'abyss' ? 0.14 : 0.09;
      this.hazardTexture.offset.x = (this.hazardTexture.offset.x + dt * speed) % 1;
      this.hazardTexture.offset.y = (this.hazardTexture.offset.y + dt * speed * 0.6) % 1;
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

    // Rotate Atlas Map Device core
    for (const ev of this.events) {
      const core = ev.mesh.getObjectByName('map_device_core');
      if (core) {
        core.rotation.y += dt * 1.8;
        core.rotation.x += dt * 1.1;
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
          tl.intensity = 3.2 + Math.sin(time * 12 + t.idx * 2.1) * 0.55;
        } else {
          tl.intensity = 0;
        }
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
