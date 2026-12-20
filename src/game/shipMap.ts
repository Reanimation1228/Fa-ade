import type {
  GridCell,
  LightFixtureSpec,
  PropSpec,
  ShipMapData,
  ShipSector,
  TileType,
} from './types';

export const CELL_SIZE = 4.6;
export const WALL_HEIGHT = 3.9;
const MAP_W = 35;
const MAP_H = 35;

export function gridToWorld(gx: number, gz: number): { x: number; z: number } {
  return {
    x: (gx - MAP_W / 2 + 0.5) * CELL_SIZE,
    z: (gz - MAP_H / 2 + 0.5) * CELL_SIZE,
  };
}

export function worldToGrid(wx: number, wz: number): GridCell {
  return {
    x: Math.floor(wx / CELL_SIZE + MAP_W / 2),
    z: Math.floor(wz / CELL_SIZE + MAP_H / 2),
  };
}

export function isWalkableTile(tile: TileType | undefined): boolean {
  return tile === 'floor' || tile === 'door';
}

export function buildShipMap(): ShipMapData {
  const tiles: TileType[][] = Array.from({ length: MAP_H }, () =>
    Array.from({ length: MAP_W }, () => 'void' as TileType),
  );

  const carveRect = (x1: number, z1: number, x2: number, z2: number) => {
    for (let z = z1; z <= z2; z++) {
      for (let x = x1; x <= x2; x++) {
        if (z > 0 && z < MAP_H - 1 && x > 0 && x < MAP_W - 1) {
          tiles[z][x] = 'floor';
        }
      }
    }
  };

  const carveCorridorH = (x1: number, x2: number, z: number, width = 2) => {
    const start = Math.min(x1, x2);
    const end = Math.max(x1, x2);
    for (let x = start; x <= end; x++) {
      for (let w = 0; w < width; w++) {
        if (z + w > 0 && z + w < MAP_H - 1) {
          tiles[z + w][x] = 'floor';
        }
      }
    }
  };

  const carveCorridorV = (z1: number, z2: number, x: number, width = 2) => {
    const start = Math.min(z1, z2);
    const end = Math.max(z1, z2);
    for (let z = start; z <= end; z++) {
      for (let w = 0; w < width; w++) {
        if (x + w > 0 && x + w < MAP_W - 1) {
          tiles[z][x + w] = 'floor';
        }
      }
    }
  };

  const sectors: ShipSector[] = [
    { name: 'Command Bridge', x1: 13, z1: 2, x2: 21, z2: 7, tint: 0x3b4e63 },
    { name: 'Cryo Bay', x1: 2, z1: 3, x2: 9, z2: 10, tint: 0x2f5360 },
    { name: 'Medbay', x1: 25, z1: 3, x2: 32, z2: 10, tint: 0x4c373c },
    { name: 'Central Atrium', x1: 12, z1: 12, x2: 22, z2: 22, tint: 0x2c343d },
    { name: 'Hydroponics Deck', x1: 2, z1: 14, x2: 8, z2: 22, tint: 0x2d4338 },
    { name: 'Cargo Hold', x1: 26, z1: 14, x2: 32, z2: 22, tint: 0x463a2a },
    { name: 'Crew Quarters', x1: 2, z1: 26, x2: 10, z2: 32, tint: 0x3c343c },
    { name: 'Reactor Core', x1: 13, z1: 26, x2: 21, z2: 32, tint: 0x542c24 },
    { name: 'Airlock Annex', x1: 24, z1: 26, x2: 32, z2: 32, tint: 0x363c42 },
  ];

  // Carve rooms
  for (const s of sectors) {
    carveRect(s.x1, s.z1, s.x2, s.z2);
  }

  // Spine corridors (wide claustrophobic loop corridors + cross-links)
  carveCorridorV(7, 26, 16, 2); // Main north-south spine
  carveCorridorH(8, 26, 16, 2); // Main east-west spine

  // Outer perimeter maintenance ring (creates awesome chase escape loops!)
  carveCorridorH(6, 28, 5, 1); // North loop
  carveCorridorH(6, 28, 29, 1); // South loop
  carveCorridorV(6, 29, 5, 1); // West loop
  carveCorridorV(6, 29, 29, 1); // East loop

  // Extra diagonal-feeling connectors to remove dead-end traps during chases
  carveCorridorH(9, 14, 10, 1);
  carveCorridorH(20, 25, 10, 1);
  carveCorridorV(10, 15, 11, 1);
  carveCorridorV(10, 15, 23, 1);
  carveCorridorH(10, 14, 24, 1);
  carveCorridorH(20, 24, 24, 1);
  carveCorridorV(22, 26, 11, 1);
  carveCorridorV(22, 26, 23, 1);

  // Add structural pillars in large rooms for tension & line-of-sight breaks
  const pillarCoords: [number, number][] = [
    [14, 14], [20, 14], [14, 20], [20, 20], // Atrium pillars
    [17, 17], // Center atrium pillar
    [15, 4], [19, 4], // Bridge
    [15, 29], [19, 29], // Reactor core shields
    [28, 16], [28, 20], [30, 18], // Cargo racks
    [4, 16], [6, 20], // Hydroponics
    [4, 6], [7, 8], // Cryo columns
    [27, 6], [30, 8], // Medbay dividers
    [26, 28], [30, 30], // Airlock
  ];
  for (const [px, pz] of pillarCoords) {
    tiles[pz][px] = 'pillar';
  }

  // Wrap every floor tile adjacent to void in bulkhead walls
  for (let z = 0; z < MAP_H; z++) {
    for (let x = 0; x < MAP_W; x++) {
      if (tiles[z][x] !== 'void') continue;
      let touchesFloor = false;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nz = z + dz;
          const nx = x + dx;
          if (nz >= 0 && nz < MAP_H && nx >= 0 && nx < MAP_W) {
            if (tiles[nz][nx] === 'floor' || tiles[nz][nx] === 'pillar') {
              touchesFloor = true;
            }
          }
        }
      }
      if (touchesFloor) tiles[z][x] = 'wall';
    }
  }

  const walkableCells: GridCell[] = [];
  for (let z = 0; z < MAP_H; z++) {
    for (let x = 0; x < MAP_W; x++) {
      if (isWalkableTile(tiles[z][x])) {
        walkableCells.push({ x, z });
      }
    }
  }

  // Dim emergency lighting fixtures across the huge ship (very low intensity — darkness dominates!)
  const lights: LightFixtureSpec[] = [
    // Player spawn emergency amber light
    { x: 17, z: 18, color: 0x993322, intensity: 2.2, flicker: true, emergency: true },
    // Bridge
    { x: 17, z: 4, color: 0x2f5f7a, intensity: 2.6, flicker: true, emergency: false },
    { x: 14, z: 6, color: 0x992820, intensity: 1.8, flicker: true, emergency: true },
    // Cryo Bay
    { x: 5, z: 5, color: 0x2a6978, intensity: 2.4, flicker: false, emergency: false },
    { x: 8, z: 9, color: 0x8f261e, intensity: 1.8, flicker: true, emergency: true },
    // Medbay
    { x: 28, z: 5, color: 0x9e3434, intensity: 2.5, flicker: true, emergency: true },
    { x: 31, z: 9, color: 0x5d7a82, intensity: 1.6, flicker: true, emergency: false },
    // Hydroponics
    { x: 5, z: 18, color: 0x386144, intensity: 2.2, flicker: true, emergency: false },
    // Cargo Hold
    { x: 29, z: 17, color: 0x9c6522, intensity: 2.3, flicker: true, emergency: false },
    { x: 31, z: 21, color: 0x88241d, intensity: 1.7, flicker: true, emergency: true },
    // Crew Quarters
    { x: 6, z: 29, color: 0x7a4838, intensity: 2.0, flicker: true, emergency: false },
    // Reactor Core (sinister crimson glow)
    { x: 17, z: 29, color: 0xb8291d, intensity: 3.4, flicker: true, emergency: true },
    // Airlock Annex
    { x: 28, z: 29, color: 0x455a6e, intensity: 2.2, flicker: true, emergency: false },
    // Corridors
    { x: 16, z: 10, color: 0x8a241c, intensity: 1.5, flicker: true, emergency: true },
    { x: 16, z: 24, color: 0x8a241c, intensity: 1.5, flicker: true, emergency: true },
    { x: 10, z: 16, color: 0x7a5228, intensity: 1.3, flicker: true, emergency: true },
    { x: 24, z: 16, color: 0x7a5228, intensity: 1.3, flicker: true, emergency: true },
    { x: 5, z: 12, color: 0x7a201c, intensity: 1.2, flicker: true, emergency: true },
    { x: 29, z: 12, color: 0x7a201c, intensity: 1.2, flicker: true, emergency: true },
    { x: 5, z: 24, color: 0x7a201c, intensity: 1.2, flicker: true, emergency: true },
    { x: 29, z: 24, color: 0x7a201c, intensity: 1.2, flicker: true, emergency: true },
  ];

  // Atmospheric industrial props placed out of main corridor choke points
  const props: PropSpec[] = [
    // Bridge consoles
    { kind: 'console', x: 17, z: 3, rotY: 0 },
    { kind: 'console', x: 14, z: 3, rotY: 0.3 },
    { kind: 'console', x: 20, z: 3, rotY: -0.3 },
    // Cryo pods
    { kind: 'cryo', x: 3, z: 4, rotY: 0 },
    { kind: 'cryo', x: 3, z: 7, rotY: 0 },
    { kind: 'cryo', x: 8, z: 4, rotY: Math.PI },
    { kind: 'cryo', x: 8, z: 7, rotY: Math.PI },
    // Medbay tables
    { kind: 'table', x: 26, z: 4, rotY: 0 },
    { kind: 'table', x: 31, z: 4, rotY: 0 },
    { kind: 'barrel', x: 26, z: 9, rotY: 0.4 },
    // Hydroponics barrels/crates
    { kind: 'crate', x: 3, z: 15, rotY: 0.2 },
    { kind: 'crate', x: 3, z: 21, rotY: -0.1 },
    { kind: 'barrel', x: 7, z: 15, rotY: 0.5 },
    { kind: 'console', x: 7, z: 21, rotY: Math.PI / 2 },
    // Cargo Hold stacks
    { kind: 'crate', x: 27, z: 15, rotY: 0.1 },
    { kind: 'crate', x: 31, z: 15, rotY: -0.2 },
    { kind: 'crate', x: 27, z: 21, rotY: 0.05 },
    { kind: 'barrel', x: 31, z: 19, rotY: 0 },
    // Crew Quarters
    { kind: 'table', x: 3, z: 27, rotY: 0 },
    { kind: 'crate', x: 3, z: 31, rotY: 0.4 },
    { kind: 'console', x: 9, z: 27, rotY: Math.PI },
    // Reactor Core
    { kind: 'console', x: 14, z: 31, rotY: Math.PI },
    { kind: 'console', x: 20, z: 31, rotY: Math.PI },
    { kind: 'barrel', x: 14, z: 27, rotY: 0 },
    { kind: 'barrel', x: 20, z: 27, rotY: 1.1 },
    // Airlock Annex
    { kind: 'crate', x: 25, z: 27, rotY: 0.15 },
    { kind: 'console', x: 31, z: 27, rotY: -Math.PI / 2 },
    { kind: 'barrel', x: 25, z: 31, rotY: 0 },
    // Atrium derelict crates
    { kind: 'crate', x: 13, z: 13, rotY: 0.25 },
    { kind: 'crate', x: 21, z: 21, rotY: -0.35 },
  ];

  const batterySpawns: GridCell[] = [
    { x: 19, z: 15 },
    { x: 16, z: 6 },
    { x: 6, z: 8 },
    { x: 29, z: 7 },
    { x: 4, z: 19 },
    { x: 30, z: 16 },
    { x: 8, z: 30 },
    { x: 17, z: 31 },
    { x: 27, z: 30 },
  ];

  const crewSpawns: GridCell[] = [
    { x: 6, z: 5 },   // Cryo Bay
    { x: 29, z: 5 },  // Medbay
    { x: 4, z: 20 },  // Hydroponics
    { x: 8, z: 29 },  // Crew Quarters
    { x: 29, z: 29 }, // Airlock Annex
  ];

  // Only 2 Mimics prowling the massive derelict ship (fewer aliens, far more paranoia!)
  const mimicSpawns: GridCell[] = [
    { x: 17, z: 5 },  // Command Bridge
    { x: 17, z: 28 }, // Reactor Core
  ];

  return {
    width: MAP_W,
    height: MAP_H,
    cellSize: CELL_SIZE,
    tiles,
    sectors,
    lights,
    props,
    playerSpawn: { x: 17, z: 19 },
    crewSpawns,
    mimicSpawns,
    batterySpawns,
    walkableCells,
  };
}

export function getSectorAt(map: ShipMapData, gx: number, gz: number): string {
  for (const s of map.sectors) {
    if (gx >= s.x1 && gx <= s.x2 && gz >= s.z1 && gz <= s.z2) {
      return s.name;
    }
  }
  return 'Service Corridor';
}

export function hasLineOfSight(
  map: ShipMapData,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.01) return true;
  const steps = Math.ceil(dist / (CELL_SIZE * 0.35));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const g = worldToGrid(ax + dx * t, az + dz * t);
    const tile = map.tiles[g.z]?.[g.x];
    if (!isWalkableTile(tile)) return false;
  }
  return true;
}

export function findPathBFS(
  map: ShipMapData,
  start: GridCell,
  goal: GridCell,
  maxVisited = 520,
): GridCell[] {
  if (start.x === goal.x && start.z === goal.z) return [];
  const key = (x: number, z: number) => z * map.width + x;
  const queue: GridCell[] = [start];
  const visited = new Set<number>([key(start.x, start.z)]);
  const parent = new Map<number, GridCell>();
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let found = false;
  let head = 0;
  while (head < queue.length && visited.size < maxVisited) {
    const cur = queue[head++];
    if (cur.x === goal.x && cur.z === goal.z) {
      found = true;
      break;
    }
    for (const [dx, dz] of dirs) {
      const nx = cur.x + dx;
      const nz = cur.z + dz;
      const tile = map.tiles[nz]?.[nx];
      if (!isWalkableTile(tile)) continue;
      const k = key(nx, nz);
      if (visited.has(k)) continue;
      visited.add(k);
      parent.set(k, cur);
      queue.push({ x: nx, z: nz });
    }
  }

  if (!found) return [];
  const path: GridCell[] = [];
  let cur: GridCell | undefined = goal;
  while (cur && !(cur.x === start.x && cur.z === start.z)) {
    path.push(cur);
    cur = parent.get(key(cur.x, cur.z));
  }
  path.reverse();
  return path;
}
