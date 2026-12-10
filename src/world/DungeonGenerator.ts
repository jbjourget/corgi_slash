import type { ActInfo, BiomeId, MonsterKind } from '../types';

export const enum TileType {
  Void = 0,
  Floor = 1,
  Wall = 2,
  Hazard = 3, // Crypt sunken water, Swamp mire, Abyssal molten lava!
}

export interface DungeonRoom {
  id: number;
  gx: number;
  gz: number;
  gw: number;
  gh: number;
  cx: number; // world X center
  cz: number; // world Z center
  role: 'start' | 'combat' | 'treasure' | 'boss';
}

export interface PropPlacement {
  kind:
    | 'pillar'
    | 'sarcophagus'
    | 'torch'
    | 'hut'
    | 'tree'
    | 'crystal'
    | 'crate'
    | 'shrine'
    | 'strongbox'
    | 'breach'
    | 'npc_vendor'
    | 'map_device'
    | 'campfire'
    | 'archway'
    | 'rubble'
    | 'bones'
    | 'barrel'
    | 'monolith';
  x: number;
  z: number;
  rotY: number;
  scale: number;
  id?: string;
  label?: string;
  solid?: boolean;
  radius?: number;
}

export interface MonsterSpawnSpec {
  kind: MonsterKind;
  x: number;
  z: number;
  rarity: 'normal' | 'magic' | 'rare' | 'boss';
  mods: string[];
}

export interface GeneratedDungeon {
  act: ActInfo;
  isCamp: boolean;
  gridSize: number;
  tileSize: number;
  tiles: Uint8Array;
  explored: Uint8Array;
  rooms: DungeonRoom[];
  startPos: { x: number; z: number };
  bossPos: { x: number; z: number };
  portalPos: { x: number; z: number };
  props: PropPlacement[];
  monsterSpawns: MonsterSpawnSpec[];
}

const ELITE_MOD_POOL = [
  'Hâte',
  'Vampirique',
  'Corrompu',
  'Épineux',
  'Mortier',
  'Fureur',
  'Blindé',
];

const ATLAS_MOD_POOL = [
  '+30% Vie des Monstres · +35% Quantité de Loot',
  'Packs d\'Élites Supplémentaires · +25% XP',
  'Monstres Enragés (+18% Vitesse) · +40% Rareté',
  'Brèche du Néant (Abominations) · +1 Orbe du Chaos garanti',
];

export function generateCampOrHideout(isHideout: boolean): GeneratedDungeon {
  const gridSize = 22;
  const tileSize = 2.0;
  const tiles = new Uint8Array(gridSize * gridSize);
  const explored = new Uint8Array(gridSize * gridSize).fill(1); // Safe hub fully revealed!

  const idx = (gx: number, gz: number) => gz * gridSize + gx;
  // Open courtyard sanctuary (5..16)
  for (let gz = 5; gz <= 16; gz++) {
    for (let gx = 5; gx <= 16; gx++) {
      tiles[idx(gx, gz)] = TileType.Floor;
    }
  }
  // Stone perimeter walls & moat/lava accent
  for (let gz = 4; gz <= 17; gz++) {
    for (let gx = 4; gx <= 17; gx++) {
      if (tiles[idx(gx, gz)] === TileType.Void) {
        tiles[idx(gx, gz)] = (gx === 4 || gz === 4) ? TileType.Wall : TileType.Hazard;
      }
    }
  }

  const cx = 11 * tileSize;
  const cz = 11 * tileSize;
  const props: PropPlacement[] = [
    // Warm central campfire / hearth
    { kind: 'campfire', x: cx, z: cz, rotY: 0, scale: 1, solid: true, radius: 1.05 },
    // Corner torches
    { kind: 'torch', x: 6.5 * tileSize, z: 6.5 * tileSize, rotY: 0, scale: 1 },
    { kind: 'torch', x: 15.5 * tileSize, z: 6.5 * tileSize, rotY: 0, scale: 1 },
    { kind: 'torch', x: 6.5 * tileSize, z: 15.5 * tileSize, rotY: 0, scale: 1 },
    { kind: 'torch', x: 15.5 * tileSize, z: 15.5 * tileSize, rotY: 0, scale: 1 },
    // Blacksmith Vendor NPC (Forge-Toutou) on the left
    {
      kind: 'npc_vendor',
      id: 'npc-vendor',
      label: 'Forge-Toutou (Marchand & Respec)',
      x: cx - 5.2,
      z: cz - 0.6,
      rotY: 0.55,
      scale: 1,
      solid: true,
      radius: 1.25,
    },
    // Atlas Map Device / Campaign Portal near top-center so it is completely clear of the right HUD!
    {
      kind: 'map_device',
      id: 'map-device',
      label: isHideout ? "Dispositif de l'Atlas Infini" : 'Portail de Campagne (Actes)',
      x: cx - 1.0,
      z: cz - 5.0,
      rotY: 0,
      scale: 1,
      solid: true,
      radius: 1.5,
    },
    { kind: 'barrel', x: cx - 6.6, z: cz - 4.2, rotY: 0.4, scale: 1.0 },
    { kind: 'barrel', x: cx + 4.4, z: cz + 3.2, rotY: 1.2, scale: 0.95 },
  ];

  if (isHideout) {
    props.push(
      { kind: 'crystal', x: 6.2 * tileSize, z: 11 * tileSize, rotY: 0.4, scale: 0.9, solid: true, radius: 0.9 },
      { kind: 'monolith', x: 15.6 * tileSize, z: 11 * tileSize, rotY: 0, scale: 0.9, solid: true, radius: 0.9 }
    );
  } else {
    props.push(
      { kind: 'hut', x: 7 * tileSize, z: 14.5 * tileSize, rotY: 0.2, scale: 0.95, solid: true, radius: 1.3 },
      { kind: 'tree', x: 15.2 * tileSize, z: 14.8 * tileSize, rotY: 1.1, scale: 0.95, solid: true, radius: 0.85 }
    );
  }

  return {
    act: {
      actNumber: 0,
      isHideout,
      title: isHideout ? 'Repaire du Corgi (Hideout)' : 'Campement des Exilés',
      subtitle: isHideout
        ? "Votre sanctuaire personnel · Lancez une Carte de l'Atlas Infini ou forgez votre build"
        : 'Zone sûre · Visitez Forge-Toutou ou ouvrez le Portail de Campagne',
      biome: 'camp',
      bossKind: 'boss_malakai',
      bossName: '',
      bossSubtitle: '',
    },
    isCamp: true,
    gridSize,
    tileSize,
    tiles,
    explored,
    rooms: [{ id: 0, gx: 5, gz: 5, gw: 12, gh: 12, cx, cz, role: 'start' }],
    startPos: { x: cx, z: cz + 4.4 },
    bossPos: { x: cx + 5.2, z: cz - 3.6 },
    portalPos: { x: cx + 5.2, z: cz - 3.6 },
    props,
    monsterSpawns: [],
  };
}

export function getActInfo(actNumber: number, atlasTier = 0): ActInfo {
  if (actNumber === 1) {
    return {
      actNumber: 1,
      title: 'Acte I — La Crypte Oubliée',
      subtitle: 'Purgez le Sanctuaire et terrassez Malakai',
      biome: 'crypt',
      bossKind: 'boss_malakai',
      bossName: "L'Archi-Chat Nécromancien Malakai",
      bossSubtitle: 'SEIGNEUR DE LA CRYPTE · BOSS D\'ACTE I',
    };
  }
  if (actNumber === 2) {
    return {
      actNumber: 2,
      title: 'Acte II — Les Marais des Déchus',
      subtitle: 'Traversez la tourbière maudite jusqu\'au nid de Gor\'gath',
      biome: 'wetlands',
      bossKind: 'boss_gorgath',
      bossName: "Gor'gath, l'Essaim Putride",
      bossSubtitle: 'FLÉAU DES MARAIS · BOSS D\'ACTE II',
    };
  }
  if (actNumber === 3) {
    return {
      actNumber: 3,
      title: 'Acte III — Le Creuset Abyssal',
      subtitle: 'Refermez la Faille en abattant le Héraut du Néant',
      biome: 'abyss',
      bossKind: 'boss_malphor',
      bossName: 'Malphor, Héraut du Néant',
      bossSubtitle: 'SEIGNEUR ABYSSAL · BOSS FINAL',
    };
  }

  const tier = Math.max(1, atlasTier || actNumber - 3);
  const biomes: BiomeId[] = ['crypt', 'wetlands', 'abyss'];
  const biome = biomes[(tier - 1) % biomes.length];
  const bosses: Array<{ kind: MonsterKind; name: string }> = [
    { kind: 'boss_malakai', name: `Malakai Corrompu (T${tier})` },
    { kind: 'boss_gorgath', name: `Gor'gath de l'Atlas (T${tier})` },
    { kind: 'boss_malphor', name: `Malphor Infini (T${tier})` },
  ];
  const boss = bosses[(tier - 1) % bosses.length];
  const mod1 = ATLAS_MOD_POOL[(tier - 1) % ATLAS_MOD_POOL.length];
  const mod2 = ATLAS_MOD_POOL[(tier + 1) % ATLAS_MOD_POOL.length];

  return {
    actNumber: 4,
    atlasTier: tier,
    atlasMods: [mod1, mod2],
    title: `Atlas du Néant — Carte Tier ${tier}`,
    subtitle: 'Mode Infini · Explorez, éliminez le Gardien et ouvrez le portail suivant',
    biome,
    bossKind: boss.kind,
    bossName: boss.name,
    bossSubtitle: `GARDIEN DE L'ATLAS · TIER ${tier}`,
  };
}

export function generateDungeon(act: ActInfo): GeneratedDungeon {
  const gridSize = 80; // 160x160 world units (chunked 16x16 greedy meshed!)
  const tileSize = 2.0;
  const tiles = new Uint8Array(gridSize * gridSize); // defaults to Void (0)
  const explored = new Uint8Array(gridSize * gridSize);

  const idx = (gx: number, gz: number) => gz * gridSize + gx;
  const setTile = (gx: number, gz: number, t: TileType) => {
    if (gx >= 1 && gx < gridSize - 1 && gz >= 1 && gz < gridSize - 1) {
      tiles[idx(gx, gz)] = t;
    }
  };
  const getTile = (gx: number, gz: number): TileType => {
    if (gx < 0 || gx >= gridSize || gz < 0 || gz >= gridSize) return TileType.Void;
    return tiles[idx(gx, gz)] as TileType;
  };

  // Carve rooms along a grand progressive dungeon spine with side branches!
  const rooms: DungeonRoom[] = [];
  const tryAddRoom = (
    gx: number,
    gz: number,
    gw: number,
    gh: number,
    role: DungeonRoom['role']
  ): DungeonRoom | null => {
    const pad = 3;
    if (gx < pad || gz < pad || gx + gw >= gridSize - pad || gz + gh >= gridSize - pad) {
      return null;
    }
    for (const r of rooms) {
      if (
        gx < r.gx + r.gw + 3 &&
        gx + gw + 3 > r.gx &&
        gz < r.gz + r.gh + 3 &&
        gz + gh + 3 > r.gz
      ) {
        return null;
      }
    }
    const room: DungeonRoom = {
      id: rooms.length,
      gx,
      gz,
      gw,
      gh,
      cx: (gx + gw / 2) * tileSize,
      cz: (gz + gh / 2) * tileSize,
      role,
    };
    rooms.push(room);

    for (let z = gz; z < gz + gh; z++) {
      for (let x = gx; x < gx + gw; x++) {
        setTile(x, z, TileType.Floor);
      }
    }
    return room;
  };

  // 1. Start Room (bottom-left sanctuary)
  const startRoom = tryAddRoom(5, 64, 8, 8, 'start')!;

  // 2. Grand Boss Sanctum (far top-right)
  const bossRoom = tryAddRoom(63, 5, 11, 11, 'boss')!;

  // 3. Generate 11 intermediate chambers including 2 treasure/shrine alcoves
  const desiredIntermediates = 11;
  for (let attempt = 0; attempt < 360 && rooms.length < desiredIntermediates + 2; attempt++) {
    const gw = 7 + Math.floor(Math.random() * 5);
    const gh = 7 + Math.floor(Math.random() * 5);
    const gx = 4 + Math.floor(Math.random() * (gridSize - gw - 8));
    const gz = 4 + Math.floor(Math.random() * (gridSize - gh - 8));
    const role: DungeonRoom['role'] = rooms.length === 4 || rooms.length === 9 ? 'treasure' : 'combat';
    tryAddRoom(gx, gz, gw, gh, role);
  }

  // Sort rooms from Start toward Boss so corridors weave a natural dungeon flow
  const ordered = [...rooms].sort((a, b) => {
    const da = Math.hypot(a.cx - startRoom.cx, a.cz - startRoom.cz);
    const db = Math.hypot(b.cx - startRoom.cx, b.cz - startRoom.cz);
    return da - db;
  });

  // Carve wide 3-tile navigable corridors connecting consecutive rooms + 2 tactical loops
  const carveCorridor = (r1: DungeonRoom, r2: DungeonRoom) => {
    let x = Math.floor(r1.gx + r1.gw / 2);
    let z = Math.floor(r1.gz + r1.gh / 2);
    const tx = Math.floor(r2.gx + r2.gw / 2);
    const tz = Math.floor(r2.gz + r2.gh / 2);

    const carveBrush = (cx: number, cz: number) => {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          setTile(cx + dx, cz + dz, TileType.Floor);
        }
      }
    };

    const horizFirst = Math.random() < 0.5;
    if (horizFirst) {
      while (x !== tx) {
        carveBrush(x, z);
        x += x < tx ? 1 : -1;
      }
      while (z !== tz) {
        carveBrush(x, z);
        z += z < tz ? 1 : -1;
      }
    } else {
      while (z !== tz) {
        carveBrush(x, z);
        z += z < tz ? 1 : -1;
      }
      while (x !== tx) {
        carveBrush(x, z);
        x += x < tx ? 1 : -1;
      }
    }
    carveBrush(tx, tz);
  };

  for (let i = 0; i < ordered.length - 1; i++) {
    carveCorridor(ordered[i], ordered[i + 1]);
  }
  if (ordered.length >= 6) {
    carveCorridor(ordered[1], ordered[4]);
    carveCorridor(ordered[ordered.length - 5], ordered[ordered.length - 2]);
  }

  // Build crisp 1-tile perimeter walls & scenic hazard trenches (water/mire/lava) outside floor
  for (let gz = 1; gz < gridSize - 1; gz++) {
    for (let gx = 1; gx < gridSize - 1; gx++) {
      if (getTile(gx, gz) !== TileType.Void) continue;
      let touchesFloor = false;
      for (let dz = -1; dz <= 1 && !touchesFloor; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (getTile(gx + dx, gz + dz) === TileType.Floor) {
            touchesFloor = true;
            break;
          }
        }
      }
      if (touchesFloor) {
        // In Abyss & Wetlands, some outer edges become dramatic molten lava / swamp water pools!
        const hazardChance = act.biome === 'abyss' ? 0.38 : act.biome === 'wetlands' ? 0.34 : 0.16;
        if (Math.random() < hazardChance && getTile(gx, gz - 1) !== TileType.Floor) {
          setTile(gx, gz, TileType.Hazard);
        } else {
          setTile(gx, gz, TileType.Wall);
        }
      }
    }
  }

  // Expand hazard pools slightly outward for scenic water/lava pits like image_2, image_3, image_4
  for (let pass = 0; pass < 2; pass++) {
    const toHazard: Array<[number, number]> = [];
    for (let gz = 2; gz < gridSize - 2; gz++) {
      for (let gx = 2; gx < gridSize - 2; gx++) {
        if (getTile(gx, gz) !== TileType.Void) continue;
        if (
          getTile(gx + 1, gz) === TileType.Hazard ||
          getTile(gx - 1, gz) === TileType.Hazard ||
          getTile(gx, gz + 1) === TileType.Hazard ||
          getTile(gx, gz - 1) === TileType.Hazard
        ) {
          if (Math.random() < 0.65) toHazard.push([gx, gz]);
        }
      }
    }
    for (const [gx, gz] of toHazard) setTile(gx, gz, TileType.Hazard);
  }

  // Place Biome Props, Torches, Crates, Shrines, and Monster Packs!
  const props: PropPlacement[] = [];
  const monsterSpawns: MonsterSpawnSpec[] = [];
  let crateSeq = 1;

  const biomeEnemies: Record<BiomeId, MonsterKind[]> = {
    camp: ['skeleton'],
    crypt: ['skeleton', 'zombie', 'cultist', 'golem'],
    wetlands: ['spider', 'zombie', 'skeleton', 'cultist', 'golem'],
    abyss: ['voidling', 'cultist', 'golem', 'skeleton'],
  };

  let strongboxCount = 0;
  let breachCount = 0;

  for (const room of rooms) {
    // Wall torches near north/west corners of each room
    props.push({
      kind: 'torch',
      x: (room.gx + 0.8) * tileSize,
      z: (room.gz + 0.6) * tileSize,
      rotY: 0,
      scale: 1,
    });
    props.push({
      kind: 'torch',
      x: (room.gx + room.gw - 0.8) * tileSize,
      z: (room.gz + 0.6) * tileSize,
      rotY: 0,
      scale: 1,
    });

    // Dense Non-Blocking Floor Kitbashing (Rubble, Scattered Bones, Fallen Skulls!)
    const clutterCount = room.role === 'start' ? 2 : 4;
    for (let k = 0; k < clutterCount; k++) {
      const rx = (room.gx + 1 + Math.random() * (room.gw - 2)) * tileSize;
      const rz = (room.gz + 1 + Math.random() * (room.gh - 2)) * tileSize;
      const kind =
        act.biome === 'crypt'
          ? Math.random() < 0.55
            ? 'bones'
            : 'rubble'
          : act.biome === 'wetlands'
            ? Math.random() < 0.5
              ? 'rubble'
              : 'bones'
            : 'rubble';
      props.push({
        kind,
        x: rx,
        z: rz,
        rotY: Math.random() * Math.PI * 2,
        scale: 0.85 + Math.random() * 0.4,
      });
    }

    // Architectural & Biome Kitbashing per room
    if (room.role !== 'start') {
      if (act.biome === 'crypt') {
        if (room.gw >= 7 && room.gh >= 7) {
          props.push({
            kind: 'pillar',
            x: (room.gx + 1.8) * tileSize,
            z: (room.gz + 1.8) * tileSize,
            rotY: 0,
            scale: 1,
            solid: true,
            radius: 0.95,
          });
          props.push({
            kind: 'pillar',
            x: (room.gx + room.gw - 1.8) * tileSize,
            z: (room.gz + room.gh - 1.8) * tileSize,
            rotY: 0,
            scale: 1,
            solid: true,
            radius: 0.95,
          });
        }
        // Gothic stone archway along north wall of larger chambers (image_2!)
        if (room.gw >= 8 && Math.random() < 0.7) {
          props.push({
            kind: 'archway',
            x: room.cx,
            z: (room.gz + 0.65) * tileSize,
            rotY: 0,
            scale: 1,
          });
        }
        props.push({
          kind: 'sarcophagus',
          x: (room.gx + room.gw - 1.6) * tileSize,
          z: (room.gz + 1.7) * tileSize,
          rotY: Math.random() < 0.5 ? 0 : Math.PI / 2,
          scale: 1,
          solid: true,
          radius: 1.0,
        });
      } else if (act.biome === 'wetlands') {
        props.push({
          kind: 'tree',
          x: (room.gx + 1.4) * tileSize,
          z: (room.gz + 1.5) * tileSize,
          rotY: Math.random() * Math.PI * 2,
          scale: 0.9 + Math.random() * 0.35,
          solid: true,
          radius: 0.85,
        });
        props.push({
          kind: 'barrel',
          x: (room.gx + 1.6) * tileSize,
          z: (room.gz + room.gh - 1.6) * tileSize,
          rotY: Math.random() * Math.PI,
          scale: 1,
          solid: true,
          radius: 0.7,
        });
        if (room.role === 'combat' && Math.random() < 0.65) {
          props.push({
            kind: 'hut',
            x: (room.gx + room.gw - 1.8) * tileSize,
            z: (room.gz + 1.8) * tileSize,
            rotY: 0,
            scale: 1,
            solid: true,
            radius: 1.45,
          });
        }
      } else {
        // Abyssal glowing crystal clusters + carved obsidian monoliths (image_4!)
        props.push({
          kind: 'crystal',
          x: (room.gx + 1.6) * tileSize,
          z: (room.gz + 1.6) * tileSize,
          rotY: Math.random() * Math.PI * 2,
          scale: 1.05 + Math.random() * 0.45,
          solid: true,
          radius: 1.05,
        });
        props.push({
          kind: 'monolith',
          x: (room.gx + room.gw - 1.8) * tileSize,
          z: (room.gz + 1.8) * tileSize,
          rotY: 0,
          scale: 1,
          solid: true,
          radius: 0.95,
        });
        props.push({
          kind: 'crystal',
          x: (room.gx + room.gw - 1.6) * tileSize,
          z: (room.gz + room.gh - 1.6) * tileSize,
          rotY: Math.random() * Math.PI * 2,
          scale: 0.9 + Math.random() * 0.4,
          solid: true,
          radius: 0.95,
        });
      }
    } else {
      // Framing Gothic Archway even in the Start Room so the first frame immediately pops!
      props.push({
        kind: 'archway',
        x: room.cx,
        z: (room.gz + 0.65) * tileSize,
        rotY: 0,
        scale: 1,
      });
      props.push({
        kind: 'barrel',
        x: (room.gx + 1.4) * tileSize,
        z: (room.gz + 1.6) * tileSize,
        rotY: 0.3,
        scale: 1,
        solid: true,
        radius: 0.7,
      });
    }

    // Treasure alcoves: Shrine + Breakable crates!
    if (room.role === 'treasure') {
      props.push({
        kind: 'shrine',
        id: `shrine-${room.id}`,
        x: room.cx,
        z: room.cz,
        rotY: 0,
        scale: 1,
      });
      for (let c = 0; c < 3; c++) {
        props.push({
          kind: 'crate',
          id: `crate-${crateSeq++}`,
          x: room.cx + (c - 1) * 1.9,
          z: room.cz + 2.3,
          rotY: Math.random() * 0.4,
          scale: 1,
        });
      }
    } else if (room.role === 'combat') {
      // Place 2 Strongboxes & 2 Breaches across our grand 80x80 dungeon!
      if (strongboxCount < 2 && room.id % 3 === 1) {
        strongboxCount++;
        props.push({
          kind: 'strongbox',
          id: `strongbox-${room.id}`,
          label: "Coffre-Fort d'Arcaniste [F]",
          x: room.cx,
          z: room.cz,
          rotY: 0,
          scale: 1,
        });
      } else if (breachCount < 2 && room.id % 3 === 2) {
        breachCount++;
        props.push({
          kind: 'breach',
          id: `breach-${room.id}`,
          label: 'Brèche du Néant [F]',
          x: room.cx,
          z: room.cz,
          rotY: 0,
          scale: 1,
        });
      } else if (Math.random() < 0.75) {
        props.push({
          kind: 'crate',
          id: `crate-${crateSeq++}`,
          x: (room.gx + 1.3) * tileSize,
          z: (room.gz + room.gh - 1.4) * tileSize,
          rotY: 0.2,
          scale: 1,
        });
      }
    }

    // Spawn tactical monster packs in Combat & Treasure rooms
    if (room.role === 'combat' || room.role === 'treasure') {
      const pool = biomeEnemies[act.biome];
      const packSize = room.role === 'treasure' ? 4 : 5 + Math.floor(Math.random() * 4);
      const hasRareLeader = room.role === 'treasure' || Math.random() < 0.6;

      for (let m = 0; m < packSize; m++) {
        const angle = (m / packSize) * Math.PI * 2 + Math.random() * 0.5;
        const dist = 1.6 + Math.random() * Math.min(room.gw, room.gh) * 0.4;
        const mx = room.cx + Math.cos(angle) * dist;
        const mz = room.cz + Math.sin(angle) * dist;

        const isLeader = m === 0 && hasRareLeader;
        const isMagic = !isLeader && m <= 2 && Math.random() < 0.35;
        const kind = isLeader
          ? pool[pool.length - 1]
          : pool[Math.floor(Math.random() * pool.length)];

        const mods: string[] = [];
        if (isLeader) {
          const m1 = ELITE_MOD_POOL[Math.floor(Math.random() * ELITE_MOD_POOL.length)];
          const m2 = ELITE_MOD_POOL[(ELITE_MOD_POOL.indexOf(m1) + 2) % ELITE_MOD_POOL.length];
          mods.push(m1, m2);
        } else if (isMagic) {
          mods.push(ELITE_MOD_POOL[Math.floor(Math.random() * ELITE_MOD_POOL.length)]);
        }

        monsterSpawns.push({
          kind,
          x: mx,
          z: mz,
          rarity: isLeader ? 'rare' : isMagic ? 'magic' : 'normal',
          mods,
        });
      }
    }

    // Boss Sanctum!
    if (room.role === 'boss') {
      monsterSpawns.push({
        kind: act.bossKind,
        x: room.cx,
        z: room.cz,
        rarity: 'boss',
        mods: ['Seigneur', 'Corrompu'],
      });
      const guardKind = biomeEnemies[act.biome][0];
      monsterSpawns.push({
        kind: guardKind,
        x: room.cx - 3.0,
        z: room.cz + 2.2,
        rarity: 'magic',
        mods: ['Garde'],
      });
      monsterSpawns.push({
        kind: guardKind,
        x: room.cx + 3.0,
        z: room.cz + 2.2,
        rarity: 'magic',
        mods: ['Garde'],
      });
    }
  }

  return {
    act,
    isCamp: false,
    gridSize,
    tileSize,
    tiles,
    explored,
    rooms,
    startPos: { x: startRoom.cx, z: startRoom.cz },
    bossPos: { x: bossRoom.cx, z: bossRoom.cz },
    portalPos: { x: bossRoom.cx, z: bossRoom.cz - 3.2 },
    props,
    monsterSpawns,
  };
}

export function isWalkable(dungeon: GeneratedDungeon, x: number, z: number, radius = 0.55): boolean {
  const ts = dungeon.tileSize;
  const gs = dungeon.gridSize;
  const offsets = [
    [0, 0],
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
  ];
  for (const [ox, oz] of offsets) {
    const gx = Math.floor((x + ox) / ts);
    const gz = Math.floor((z + oz) / ts);
    if (gx < 0 || gz < 0 || gx >= gs || gz >= gs) return false;
    if (dungeon.tiles[gz * gs + gx] !== TileType.Floor) return false;
  }
  return true;
}

export function resolveDungeonMove(
  dungeon: GeneratedDungeon,
  oldX: number,
  oldZ: number,
  newX: number,
  newZ: number,
  radius = 0.52
): { x: number; z: number } {
  let rx = oldX;
  let rz = oldZ;

  if (isWalkable(dungeon, newX, rz, radius)) rx = newX;
  if (isWalkable(dungeon, rx, newZ, radius)) rz = newZ;

  // Resolve against solid room props (pillars, sarcophagi, crystals, huts)
  for (const p of dungeon.props) {
    if (!p.solid || !p.radius) continue;
    const dx = rx - p.x;
    const dz = rz - p.z;
    const minDist = radius + p.radius;
    const dSq = dx * dx + dz * dz;
    if (dSq > 0.0001 && dSq < minDist * minDist) {
      const d = Math.sqrt(dSq);
      const push = minDist - d;
      const candX = rx + (dx / d) * push;
      const candZ = rz + (dz / d) * push;
      if (isWalkable(dungeon, candX, candZ, radius)) {
        rx = candX;
        rz = candZ;
      }
    }
  }

  return { x: rx, z: rz };
}

export function revealFogOfWar(dungeon: GeneratedDungeon, worldX: number, worldZ: number, tileRadius = 6): void {
  const cgx = Math.floor(worldX / dungeon.tileSize);
  const cgz = Math.floor(worldZ / dungeon.tileSize);
  const gs = dungeon.gridSize;
  const rSq = tileRadius * tileRadius;

  for (let dz = -tileRadius; dz <= tileRadius; dz++) {
    for (let dx = -tileRadius; dx <= tileRadius; dx++) {
      if (dx * dx + dz * dz > rSq) continue;
      const gx = cgx + dx;
      const gz = cgz + dz;
      if (gx >= 0 && gx < gs && gz >= 0 && gz < gs) {
        dungeon.explored[gz * gs + gx] = 1;
      }
    }
  }
}
