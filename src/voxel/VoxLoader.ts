import * as THREE from 'three';

export interface VoxVoxel {
  x: number;
  y: number;
  z: number;
  colorIndex: number;
}

export interface ParsedVoxModel {
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  voxels: VoxVoxel[];
  palette: number[]; // 256 RGB hex colors
}

/**
 * Lightweight MagicaVoxel (.vox) RIFF binary parser & face-culled Three.js BufferGeometry builder.
 * Allows dropping any `.vox` asset from MagicaVoxel into `public/models/` and rendering it directly
 * with sharp flat-shaded voxel lighting and baked vertex colors in a single draw call!
 */
export function parseVoxBuffer(buffer: ArrayBuffer): ParsedVoxModel {
  const view = new DataView(buffer);
  const decoder = new TextDecoder('ascii');
  const magic = decoder.decode(new Uint8Array(buffer, 0, 4));
  if (magic !== 'VOX ') {
    throw new Error('Invalid MagicaVoxel .vox header');
  }

  let sizeX = 16;
  let sizeY = 16;
  let sizeZ = 16;
  const voxels: VoxVoxel[] = [];
  const palette: number[] = new Array(256).fill(0xcccccc);

  // Default fallback palette if RGBA chunk is omitted
  for (let i = 0; i < 256; i++) {
    const r = ((i * 53) % 200) + 40;
    const g = ((i * 97) % 200) + 40;
    const b = ((i * 193) % 200) + 40;
    palette[i] = (r << 16) | (g << 8) | b;
  }

  let offset = 8; // skip 'VOX ' + version int32
  const readChunk = (start: number, end: number) => {
    let pos = start;
    while (pos + 12 <= end) {
      const id = decoder.decode(new Uint8Array(buffer, pos, 4));
      const contentSize = view.getUint32(pos + 4, true);
      const childrenSize = view.getUint32(pos + 8, true);
      const contentStart = pos + 12;

      if (id === 'SIZE' && contentSize >= 12) {
        sizeX = view.getInt32(contentStart, true);
        sizeY = view.getInt32(contentStart + 4, true);
        sizeZ = view.getInt32(contentStart + 8, true);
      } else if (id === 'XYZI' && contentSize >= 4) {
        const num = view.getUint32(contentStart, true);
        for (let i = 0; i < num; i++) {
          const base = contentStart + 4 + i * 4;
          if (base + 4 > contentStart + contentSize) break;
          voxels.push({
            x: view.getUint8(base),
            y: view.getUint8(base + 2), // MagicaVoxel Z-up -> Three.js Y-up
            z: view.getUint8(base + 1),
            colorIndex: view.getUint8(base + 3),
          });
        }
      } else if (id === 'RGBA' && contentSize >= 1024) {
        for (let i = 0; i < 255; i++) {
          const base = contentStart + i * 4;
          const r = view.getUint8(base);
          const g = view.getUint8(base + 1);
          const b = view.getUint8(base + 2);
          palette[i + 1] = (r << 16) | (g << 8) | b;
        }
      }

      if (childrenSize > 0) {
        readChunk(contentStart + contentSize, contentStart + contentSize + childrenSize);
      }
      pos = contentStart + contentSize + childrenSize;
    }
  };

  readChunk(offset, buffer.byteLength);
  return { sizeX, sizeY, sizeZ, voxels, palette };
}

/**
 * Builds an optimized face-culled single-draw-call Three.js Mesh from a parsed MagicaVoxel model.
 */
export function buildVoxMesh(model: ParsedVoxModel, voxelSize = 0.08): THREE.Mesh {
  const occupied = new Set<string>();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (const v of model.voxels) {
    occupied.add(key(v.x, v.y, v.z));
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const colorObj = new THREE.Color();

  const cx = model.sizeX / 2;
  const cz = model.sizeY / 2;

  const faces: Array<{
    dir: [number, number, number];
    corners: Array<[number, number, number]>;
  }> = [
    { dir: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
    { dir: [-1, 0, 0], corners: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
    { dir: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
    { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { dir: [0, 0, 1], corners: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]] },
    { dir: [0, 0, -1], corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
  ];

  for (const v of model.voxels) {
    colorObj.setHex(model.palette[v.colorIndex] ?? 0xcccccc);
    for (const face of faces) {
      const nx = v.x + face.dir[0];
      const ny = v.y + face.dir[1];
      const nz = v.z + face.dir[2];
      if (occupied.has(key(nx, ny, nz))) continue;

      const baseIdx = positions.length / 3;
      for (const [dx, dy, dz] of face.corners) {
        positions.push((v.x + dx - cx) * voxelSize, (v.y + dy) * voxelSize, (v.z + dz - cz) * voxelSize);
        normals.push(face.dir[0], face.dir[1], face.dir[2]);
        colors.push(colorObj.r, colorObj.g, colorObj.b);
      }
      indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.12,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export async function loadVoxFromUrl(url: string, voxelSize = 0.08): Promise<THREE.Mesh> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch .vox file: ${url}`);
  const buf = await res.arrayBuffer();
  return buildVoxMesh(parseVoxBuffer(buf), voxelSize);
}
