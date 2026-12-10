import * as THREE from 'three';
import type { BiomeId } from '../types';
import { TileType, type GeneratedDungeon, type PropPlacement } from './DungeonGenerator';
import { addVoxelBox, getVoxelMaterial } from '../voxel/VoxelModels';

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

const PARTICLE_BOX = new THREE.BoxGeometry(1, 1, 1);

export class DungeonRenderer {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.OrthographicCamera;

  private worldGroup = new THREE.Group();
  private entityGroup = new THREE.Group();
  private vfxGroup = new THREE.Group();
  private playerLight: THREE.PointLight;
  private dirLight: THREE.DirectionalLight;
  private ambientLight: THREE.HemisphereLight;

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

  public crates: BreakableCrate[] = [];
  public shrines: DungeonShrine[] = [];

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
    this.renderer.toneMappingExposure = 1.38;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0a10);

    // Classic Diablo/PoE Orthographic Isometric Camera (45 deg yaw, ~35.26 deg pitch)
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 180);

    this.ambientLight = new THREE.HemisphereLight(0xaab8d8, 0x2d2433, 1.35);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xeef2ff, 1.45);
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

    // Warm dynamic lantern light attached smoothly above the Corgi
    this.playerLight = new THREE.PointLight(0xffb85c, 4.2, 22, 1.25);
    this.scene.add(this.playerLight);

    // Dynamic pool of 6 real 3D PointLights that automatically snap to the nearest torches!
    for (let i = 0; i < 6; i++) {
      const tl = new THREE.PointLight(0xff9436, 3.2, 13, 1.4);
      tl.position.set(0, -100, 0);
      this.scene.add(tl);
      this.torchLights.push(tl);
    }

    this.scene.add(this.worldGroup);
    this.scene.add(this.entityGroup);
    this.scene.add(this.vfxGroup);
  }

  public getEntityGroup(): THREE.Group {
    return this.entityGroup;
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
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

    // Move player lantern & shadow frustum with Corgi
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

  /** Converts screen pixel mouse coords into world (x, z) ground-plane coords */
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

  /** Projects world (x, y, z) to screen pixels for HUD loot labels & floating damage numbers */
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
    this.particles = [];
    this.rings = [];
    this.slashes = [];
    this.lightnings = [];
    this.telegraphMap.clear();
    this.portalGroup = null;
  }

  public buildDungeonWorld(dungeon: GeneratedDungeon): void {
    this.worldGroup.clear();
    this.torchFlames = [];
    this.torchPositions = [];
    this.crates = [];
    this.shrines = [];
    this.portalGroup = null;

    const biome = dungeon.act.biome;
    this.configureBiomeLighting(biome);

    const gs = dungeon.gridSize;
    const ts = dungeon.tileSize;

    // Count instances per tile type
    const floorCoords: Array<[number, number]> = [];
    const wallCoords: Array<[number, number]> = [];
    const hazardCoords: Array<[number, number]> = [];

    for (let gz = 0; gz < gs; gz++) {
      for (let gx = 0; gx < gs; gx++) {
        const t = dungeon.tiles[gz * gs + gx] as TileType;
        if (t === TileType.Floor) floorCoords.push([gx, gz]);
        else if (t === TileType.Wall) wallCoords.push([gx, gz]);
        else if (t === TileType.Hazard) hazardCoords.push([gx, gz]);
      }
    }

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // 1. Instanced Floor Voxel Slabs
    const floorGeo = new THREE.BoxGeometry(ts * 0.95, 0.5, ts * 0.95);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: biome === 'wetlands' ? 0.62 : 0.82,
      metalness: 0.1,
      flatShading: true,
    });
    const floorMesh = new THREE.InstancedMesh(floorGeo, floorMat, floorCoords.length);
    floorMesh.receiveShadow = true;

    const floorPalettes: Record<BiomeId, number[]> = {
      crypt: [0x4c4756, 0x565060, 0x413d4a, 0x5d5766],
      wetlands: [0x4a5240, 0x585240, 0x3e4937, 0x625846],
      abyss: [0x463a47, 0x543e48, 0x3a2f3d, 0x5d4145],
    };
    const fPal = floorPalettes[biome];

    floorCoords.forEach(([gx, gz], i) => {
      const hJitter = ((gx * 37 + gz * 17) % 5) * 0.028;
      dummy.position.set((gx + 0.5) * ts, -0.25 + hJitter, (gz + 0.5) * ts);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      floorMesh.setMatrixAt(i, dummy.matrix);
      color.setHex(fPal[(gx * 13 + gz * 7) % fPal.length]);
      floorMesh.setColorAt(i, color);
    });
    floorMesh.instanceMatrix.needsUpdate = true;
    if (floorMesh.instanceColor) floorMesh.instanceColor.needsUpdate = true;
    this.worldGroup.add(floorMesh);

    // 2. Instanced Perimeter Dungeon Voxel Walls (weathered stone / mud ruins / basalt cliffs)
    const wallGeo = new THREE.BoxGeometry(ts * 0.98, 2.4, ts * 0.98);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.08,
      flatShading: true,
    });
    const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, wallCoords.length);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;

    const wallPalettes: Record<BiomeId, number[]> = {
      crypt: [0x393444, 0x453f52, 0x312d3b],
      wetlands: [0x3d4736, 0x4c5240, 0x353d30],
      abyss: [0x382838, 0x472d3b, 0x2f2130],
    };
    const wPal = wallPalettes[biome];

    wallCoords.forEach(([gx, gz], i) => {
      const hScale = 0.72 + ((gx * 29 + gz * 19) % 5) * 0.14;
      dummy.position.set((gx + 0.5) * ts, (2.4 * hScale) / 2 - 0.1, (gz + 0.5) * ts);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, hScale, 1);
      dummy.updateMatrix();
      wallMesh.setMatrixAt(i, dummy.matrix);
      color.setHex(wPal[(gx * 7 + gz * 11) % wPal.length]);
      wallMesh.setColorAt(i, color);
    });
    wallMesh.instanceMatrix.needsUpdate = true;
    if (wallMesh.instanceColor) wallMesh.instanceColor.needsUpdate = true;
    this.worldGroup.add(wallMesh);

    // 3. Instanced Scenic Hazard Basins (Crypt Water / Swamp Mire / Glowing Molten Lava!)
    if (hazardCoords.length > 0) {
      const hazGeo = new THREE.BoxGeometry(ts * 1.02, 0.3, ts * 1.02);
      const hazMat =
        biome === 'abyss'
          ? new THREE.MeshStandardMaterial({
              color: 0xf97316,
              emissive: 0xea580c,
              emissiveIntensity: 1.75,
              roughness: 0.3,
              flatShading: true,
            })
          : biome === 'wetlands'
            ? new THREE.MeshStandardMaterial({
                color: 0x224b35,
                emissive: 0x16a34a,
                emissiveIntensity: 0.48,
                roughness: 0.25,
                metalness: 0.3,
                flatShading: true,
              })
            : new THREE.MeshStandardMaterial({
                color: 0x1d3544,
                emissive: 0x0ea5e9,
                emissiveIntensity: 0.32,
                roughness: 0.2,
                metalness: 0.45,
                flatShading: true,
              });

      const hazMesh = new THREE.InstancedMesh(hazGeo, hazMat, hazardCoords.length);
      hazardCoords.forEach(([gx, gz], i) => {
        dummy.position.set((gx + 0.5) * ts, -0.45, (gz + 0.5) * ts);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hazMesh.setMatrixAt(i, dummy.matrix);
      });
      hazMesh.instanceMatrix.needsUpdate = true;
      this.worldGroup.add(hazMesh);
    }

    // 4. Start Room Glowing Waypoint Pad
    const wp = new THREE.Group();
    wp.position.set(dungeon.startPos.x, 0.04, dungeon.startPos.z);
    const wpRing = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.55, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    wpRing.rotation.x = -Math.PI / 2;
    wp.add(wpRing);
    this.worldGroup.add(wp);

    // 5. Boss Sanctum Floor Medallion
    const bm = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.1, 32),
      new THREE.MeshBasicMaterial({
        color: biome === 'abyss' ? 0xf43f5e : biome === 'wetlands' ? 0x22c55e : 0xc026d3,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.48,
      })
    );
    bm.rotation.x = -Math.PI / 2;
    bm.position.set(dungeon.bossPos.x, 0.05, dungeon.bossPos.z);
    this.worldGroup.add(bm);

    // 6. Biome Voxel Props (pillars, sarcophagi, torches, wooden huts, dead trees, glowing crystals, crates, shrines)
    for (const p of dungeon.props) {
      this.buildProp(p, biome);
    }
  }

  private configureBiomeLighting(biome: BiomeId): void {
    const torchHex = biome === 'wetlands' ? 0x86efac : biome === 'abyss' ? 0xfb7185 : 0xff9d42;
    for (const tl of this.torchLights) {
      tl.color.setHex(torchHex);
    }

    if (biome === 'crypt') {
      this.scene.background = new THREE.Color(0x0c0b12);
      this.ambientLight.color.setHex(0xb2c2e8);
      this.ambientLight.groundColor.setHex(0x2f2838);
      this.ambientLight.intensity = 1.32;
      this.dirLight.color.setHex(0xeef2ff);
      this.dirLight.intensity = 1.45;
      this.playerLight.color.setHex(0xffb85c);
    } else if (biome === 'wetlands') {
      this.scene.background = new THREE.Color(0x0d130f);
      this.ambientLight.color.setHex(0xa8d6b4);
      this.ambientLight.groundColor.setHex(0x253324);
      this.ambientLight.intensity = 1.36;
      this.dirLight.color.setHex(0xddf5e2);
      this.dirLight.intensity = 1.4;
      this.playerLight.color.setHex(0xfde047);
    } else {
      this.scene.background = new THREE.Color(0x160a10);
      this.ambientLight.color.setHex(0xdf94b2);
      this.ambientLight.groundColor.setHex(0x451a1f);
      this.ambientLight.intensity = 1.3;
      this.dirLight.color.setHex(0xffcdc0);
      this.dirLight.intensity = 1.48;
      this.playerLight.color.setHex(0xff9b54);
    }
  }

  private buildProp(p: PropPlacement, biome: BiomeId): void {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.rotY;
    g.scale.setScalar(p.scale);

    if (p.kind === 'pillar') {
      addVoxelBox(g, 1.5, 0.4, 1.5, 0, 0.2, 0, 0x4b4656);
      addVoxelBox(g, 1.15, 2.8, 1.15, 0, 1.8, 0, 0x5c5668);
      addVoxelBox(g, 1.45, 0.35, 1.45, 0, 3.3, 0, 0x4b4656);
      addVoxelBox(g, 0.3, 0.3, 1.2, 0, 2.0, 0, 0xf59e0b, 0xd97706, 0.85);
    } else if (p.kind === 'sarcophagus') {
      addVoxelBox(g, 1.25, 0.85, 2.1, 0, 0.42, 0, 0x4f4b57);
      addVoxelBox(g, 1.38, 0.24, 2.22, 0, 0.94, 0, 0x625d6b);
      addVoxelBox(g, 0.16, 0.12, 1.1, 0, 1.1, 0, 0x35313b);
      addVoxelBox(g, 0.65, 0.12, 0.16, 0, 1.1, -0.25, 0x35313b);
    } else if (p.kind === 'torch') {
      addVoxelBox(g, 0.22, 1.55, 0.22, 0, 0.78, 0, 0x3f3734);
      addVoxelBox(g, 0.44, 0.2, 0.44, 0, 1.6, 0, 0x574c45);
      const flameColor = biome === 'wetlands' ? 0x4ade80 : 0xf97316;
      const flame = addVoxelBox(g, 0.32, 0.44, 0.32, 0, 1.88, 0, 0xfef08a, flameColor, 2.2);
      this.torchFlames.push(flame);
      this.torchPositions.push({ x: p.x, z: p.z });
    } else if (p.kind === 'hut') {
      // Dilapidated voxel swamp shack (image_3!)
      addVoxelBox(g, 2.5, 1.8, 2.2, 0, 0.9, 0, 0x4a3423);
      addVoxelBox(g, 0.75, 1.2, 0.2, 0, 0.6, 1.12, 0x140e0a);
      addVoxelBox(g, 2.8, 0.45, 2.6, 0, 1.95, 0, 0x35402b);
      addVoxelBox(g, 2.2, 0.45, 2.2, 0, 2.38, 0, 0x2b3622);
      addVoxelBox(g, 1.4, 0.45, 1.6, 0, 2.8, 0, 0x242e1d);
    } else if (p.kind === 'tree') {
      // Gnarled dead voxel swamp tree (image_3!)
      addVoxelBox(g, 0.55, 2.4, 0.55, 0, 1.2, 0, 0x38281c);
      addVoxelBox(g, 1.35, 0.32, 0.32, 0.45, 2.1, 0, 0x2e2117);
      addVoxelBox(g, 0.32, 0.32, 1.25, -0.25, 2.3, 0.4, 0x2e2117);
      addVoxelBox(g, 0.24, 0.85, 0.24, 0.95, 2.5, 0, 0x2e2117);
      addVoxelBox(g, 0.24, 0.75, 0.24, -0.5, 2.65, -0.35, 0x2e2117);
    } else if (p.kind === 'crystal') {
      // Towering luminous crimson/violet abyssal crystal cluster (image_4!)
      addVoxelBox(g, 0.65, 2.5, 0.65, 0, 1.25, 0, 0xf43f5e, 0xe11d48, 1.4, 0.2, 0.3);
      addVoxelBox(g, 0.48, 1.7, 0.48, 0.55, 0.85, 0.25, 0xd946ef, 0xc026d3, 1.3, 0.2, 0.3);
      addVoxelBox(g, 0.44, 1.35, 0.44, -0.48, 0.68, -0.22, 0xfb7185, 0xf43f5e, 1.5, 0.2, 0.3);
    } else if (p.kind === 'crate') {
      addVoxelBox(g, 0.9, 0.85, 0.9, 0, 0.42, 0, 0x784b26);
      addVoxelBox(g, 0.96, 0.14, 0.96, 0, 0.72, 0, 0x4b2e16);
      addVoxelBox(g, 0.96, 0.14, 0.96, 0, 0.16, 0, 0x4b2e16);
      this.crates.push({ id: p.id ?? `crate-${this.crates.length}`, x: p.x, z: p.z, mesh: g, broken: false });
    } else if (p.kind === 'shrine') {
      addVoxelBox(g, 1.2, 0.35, 1.2, 0, 0.18, 0, 0x44403c);
      addVoxelBox(g, 0.55, 1.35, 0.55, 0, 1.02, 0, 0x57534e);
      addVoxelBox(g, 0.42, 0.42, 0.42, 0, 2.0, 0, 0xfacc15, 0xf59e0b, 1.8);
      this.shrines.push({ id: p.id ?? 'shrine', x: p.x, z: p.z, mesh: g, used: false });
    }

    this.worldGroup.add(g);
  }

  public spawnEndPortal(x: number, z: number): void {
    if (this.portalGroup) return;
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    // Gothic Voxel Archway
    addVoxelBox(g, 0.45, 2.8, 0.45, -1.25, 1.4, 0, 0x3b3545);
    addVoxelBox(g, 0.45, 2.8, 0.45, 1.25, 1.4, 0, 0x3b3545);
    addVoxelBox(g, 3.1, 0.45, 0.55, 0, 2.9, 0, 0x524961);

    // Swirling Portal Core
    const swirl = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 2.5),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      })
    );
    swirl.name = 'portal_swirl';
    swirl.position.y = 1.4;
    g.add(swirl);

    const floorRing = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 1.85, 28),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.08;
    g.add(floorRing);

    this.portalGroup = g;
    this.vfxGroup.add(g);
  }

  // ============== 3D VOXEL VFX HELPERS ==============
  public spawnVoxelBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 10,
    speed = 5.5,
    size = 0.18
  ): void {
    const mat = getVoxelMaterial(colorHex, colorHex, 0.45, 0.6);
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
      opacity: 0.9,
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
      opacity: 0.85,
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
    this.lightnings.push({ line, life: 0.22, maxLife: 0.22 });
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
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      outer.rotation.x = -Math.PI / 2;
      group.add(outer);

      const fill = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 28),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.32 })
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
    // Flicker wall torches
    for (let i = 0; i < this.torchFlames.length; i++) {
      const f = this.torchFlames[i];
      const s = 0.88 + 0.18 * Math.sin(time * 13 + i * 1.9);
      f.scale.set(0.32 * s, 0.44 * s, 0.32 * s);
    }

    // Snap dynamic 3D PointLights onto the 6 closest dungeon torches for warm amber pools!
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

    // Animate exit portal
    if (this.portalGroup) {
      const swirl = this.portalGroup.getObjectByName('portal_swirl');
      if (swirl) {
        swirl.scale.x = 0.92 + Math.sin(time * 5) * 0.08;
      }
    }

    // Voxel particles with gravity + floor bounce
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

    // Rings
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
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.9;
    }

    // Slashes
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
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (s.life / s.maxLife) * 0.85;
    }

    // Lightning bolts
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
    this.renderer.render(this.scene, this.camera);
  }
}
