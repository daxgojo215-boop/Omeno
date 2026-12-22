export type SyncRateHz = 30 | 60 | 90 | 120;

export const SYNC_RATE_OPTIONS: SyncRateHz[] = [30, 60, 90, 120];
export const DEFAULT_SYNC_RATE: SyncRateHz = 120;

export const WORLD_WIDTH = 2400;
export const WORLD_HEIGHT = 1600;
export const TILE_SIZE = 20;
export const GRID_COLS = WORLD_WIDTH / TILE_SIZE; // 120
export const GRID_ROWS = WORLD_HEIGHT / TILE_SIZE; // 80
export const TOTAL_TILES = GRID_COLS * GRID_ROWS; // 9600

// Arable field bounds (inside dirt track & barn yard perimeter)
export const FIELD_RECT = {
  x: 180,
  y: 180,
  w: 2040,
  h: 1240,
} as const;

export const FIELD_TILE_BOUNDS = {
  minCol: Math.floor(FIELD_RECT.x / TILE_SIZE), // 9
  maxCol: Math.floor((FIELD_RECT.x + FIELD_RECT.w) / TILE_SIZE) - 1, // 110
  minRow: Math.floor(FIELD_RECT.y / TILE_SIZE), // 9
  maxRow: Math.floor((FIELD_RECT.y + FIELD_RECT.h) / TILE_SIZE) - 1, // 70
} as const;

export type VehicleType = 'tractor' | 'crawler' | 'utv';

export interface VehicleSpec {
  id: VehicleType;
  label: string;
  tagline: string;
  maxSpeed: number;
  reverseSpeed: number;
  accel: number;
  brakeDecel: number;
  drag: number;
  plowDragMultiplier: number;
  turnRate: number; // rad/s at optimal speed
  radius: number;
  length: number;
  width: number;
  plowWidth: number;
  plowOffset: number; // behind vehicle center
  boostMultiplier: number;
  boostDrainRate: number;
  boostRegenRate: number;
}

export const VEHICLE_SPECS: Record<VehicleType, VehicleSpec> = {
  tractor: {
    id: 'tractor',
    label: 'Classic Tractor',
    tagline: 'Balanced speed & 3-row plow',
    maxSpeed: 235,
    reverseSpeed: 105,
    accel: 290,
    brakeDecel: 420,
    drag: 2.1,
    plowDragMultiplier: 0.72,
    turnRate: 2.85,
    radius: 21,
    length: 54,
    width: 34,
    plowWidth: 60,
    plowOffset: 38,
    boostMultiplier: 1.42,
    boostDrainRate: 0.38,
    boostRegenRate: 0.22,
  },
  crawler: {
    id: 'crawler',
    label: 'Heavy Crawler',
    tagline: 'Wide 4-row deep furrow blade',
    maxSpeed: 192,
    reverseSpeed: 90,
    accel: 245,
    brakeDecel: 460,
    drag: 2.35,
    plowDragMultiplier: 0.86,
    turnRate: 2.35,
    radius: 24,
    length: 58,
    width: 40,
    plowWidth: 82,
    plowOffset: 42,
    boostMultiplier: 1.38,
    boostDrainRate: 0.34,
    boostRegenRate: 0.2,
  },
  utv: {
    id: 'utv',
    label: 'Scout UTV',
    tagline: 'Fast turner & nimble 2-row blade',
    maxSpeed: 295,
    reverseSpeed: 130,
    accel: 390,
    brakeDecel: 500,
    drag: 2.25,
    plowDragMultiplier: 0.66,
    turnRate: 3.45,
    radius: 17,
    length: 44,
    width: 28,
    plowWidth: 42,
    plowOffset: 31,
    boostMultiplier: 1.48,
    boostDrainRate: 0.44,
    boostRegenRate: 0.3,
  },
};

export const PAINT_COLORS = [
  { id: 'emerald', label: 'Heritage Green', hex: '#2f7a3e' },
  { id: 'red', label: 'Harvest Red', hex: '#b83b2e' },
  { id: 'amber', label: 'Combine Amber', hex: '#d48b1f' },
  { id: 'cobalt', label: 'Field Cobalt', hex: '#2c5f9b' },
  { id: 'teal', label: 'Pine Teal', hex: '#246f6b' },
  { id: 'terracotta', label: 'Barn Rust', hex: '#9e4c32' },
] as const;

export interface RectObstacle {
  kind: 'barn' | 'shed' | 'trough';
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface CircleObstacle {
  kind: 'silo' | 'tree' | 'bale';
  x: number;
  y: number;
  r: number;
  variant?: number;
}

// Farmyard perimeter landmarks — placed outside the main arable field so players have wide open plowing space
export const RECT_OBSTACLES: RectObstacle[] = [
  { kind: 'barn', x: 30, y: 36, w: 120, h: 86, label: 'Red Barn' },
  { kind: 'shed', x: 2248, y: 40, w: 112, h: 72, label: 'Tool Shed' },
  { kind: 'trough', x: 1080, y: 58, w: 116, h: 32 },
  { kind: 'trough', x: 1160, y: 1506, w: 116, h: 32 },
];

export const CIRCLE_OBSTACLES: CircleObstacle[] = [
  // Silos beside the barn
  { kind: 'silo', x: 170, y: 66, r: 28 },
  { kind: 'silo', x: 228, y: 62, r: 22 },
  // Hay bales grouped in corners
  { kind: 'bale', x: 2285, y: 1485, r: 19, variant: 0 },
  { kind: 'bale', x: 2328, y: 1492, r: 19, variant: 1 },
  { kind: 'bale', x: 2306, y: 1526, r: 19, variant: 2 },
  { kind: 'bale', x: 76, y: 1495, r: 19, variant: 1 },
  { kind: 'bale', x: 118, y: 1516, r: 19, variant: 0 },
  // Windbreak trees around outer edge
  { kind: 'tree', x: 360, y: 58, r: 26, variant: 0 },
  { kind: 'tree', x: 465, y: 54, r: 22, variant: 1 },
  { kind: 'tree', x: 720, y: 56, r: 25, variant: 2 },
  { kind: 'tree', x: 1540, y: 55, r: 26, variant: 1 },
  { kind: 'tree', x: 1720, y: 58, r: 24, variant: 0 },
  { kind: 'tree', x: 1980, y: 56, r: 26, variant: 2 },
  { kind: 'tree', x: 2120, y: 60, r: 22, variant: 1 },
  { kind: 'tree', x: 56, y: 340, r: 24, variant: 0 },
  { kind: 'tree', x: 54, y: 680, r: 26, variant: 2 },
  { kind: 'tree', x: 58, y: 1020, r: 23, variant: 1 },
  { kind: 'tree', x: 56, y: 1290, r: 25, variant: 0 },
  { kind: 'tree', x: 2342, y: 350, r: 25, variant: 1 },
  { kind: 'tree', x: 2346, y: 690, r: 27, variant: 0 },
  { kind: 'tree', x: 2340, y: 1010, r: 23, variant: 2 },
  { kind: 'tree', x: 2344, y: 1270, r: 25, variant: 1 },
  { kind: 'tree', x: 340, y: 1542, r: 25, variant: 2 },
  { kind: 'tree', x: 650, y: 1544, r: 23, variant: 0 },
  { kind: 'tree', x: 890, y: 1540, r: 26, variant: 1 },
  { kind: 'tree', x: 1580, y: 1542, r: 25, variant: 0 },
  { kind: 'tree', x: 1860, y: 1540, r: 24, variant: 2 },
  { kind: 'tree', x: 2070, y: 1544, r: 26, variant: 1 },
];

export const TOTAL_PLAYABLE_TILES = (() => {
  let count = 0;
  for (let r = FIELD_TILE_BOUNDS.minRow; r <= FIELD_TILE_BOUNDS.maxRow; r++) {
    for (let c = FIELD_TILE_BOUNDS.minCol; c <= FIELD_TILE_BOUNDS.maxCol; c++) {
      count++;
    }
  }
  return count;
})();

export function isPlayableTile(col: number, row: number): boolean {
  return (
    col >= FIELD_TILE_BOUNDS.minCol &&
    col <= FIELD_TILE_BOUNDS.maxCol &&
    row >= FIELD_TILE_BOUNDS.minRow &&
    row <= FIELD_TILE_BOUNDS.maxRow
  );
}

// Spawn points spaced around the perimeter dirt road facing into the field
export const SPAWN_POINTS: Array<{ x: number; y: number; angle: number }> = [
  { x: 420, y: 140, angle: Math.PI / 2 },
  { x: 960, y: 140, angle: Math.PI / 2 },
  { x: 1500, y: 140, angle: Math.PI / 2 },
  { x: 1960, y: 140, angle: Math.PI / 2 },
  { x: 420, y: 1460, angle: -Math.PI / 2 },
  { x: 960, y: 1460, angle: -Math.PI / 2 },
  { x: 1500, y: 1460, angle: -Math.PI / 2 },
  { x: 1960, y: 1460, angle: -Math.PI / 2 },
  { x: 140, y: 520, angle: 0 },
  { x: 140, y: 1080, angle: 0 },
  { x: 2260, y: 520, angle: Math.PI },
  { x: 2260, y: 1080, angle: Math.PI },
];

export interface PlayerInput {
  seq: number;
  throttle: number; // -1 to 1
  steer: number; // -1 to 1
  brake: boolean;
  plowDown: boolean;
  boost: boolean;
  dt: number; // seconds clamped server-side
}

export interface PlayerSnapshot {
  id: string;
  slot: number; // 1..255 compact tile owner index
  name: string;
  color: string;
  vehicleType: VehicleType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  wheelAngle: number;
  speed: number;
  plowDown: boolean;
  boosting: boolean;
  boostEnergy: number; // 0..1
  ackSeq: number;
  plowedCount: number;
  honkAt?: number;
}

export type TileDelta = [tileIndex: number, ownerSlot: number];

export interface RoomSummary {
  roomId: string;
  playerCount: number;
  tickHz: SyncRateHz;
  plowedPercent: number;
  createdAt: number;
}

export type ClientMessage =
  | {
      type: 'join';
      roomId: string;
      name: string;
      color: string;
      vehicleType: VehicleType;
      preferredHz?: SyncRateHz;
    }
  | {
      type: 'input';
      seq: number;
      throttle: number;
      steer: number;
      brake: boolean;
      plowDown: boolean;
      boost: boolean;
      dt: number;
    }
  | {
      type: 'ping';
      t: number;
    }
  | {
      type: 'room:setRate';
      hz: SyncRateHz;
    }
  | {
      type: 'room:resetField';
    }
  | {
      type: 'player:update';
      name?: string;
      color?: string;
      vehicleType?: VehicleType;
    }
  | {
      type: 'horn';
    };

export type ServerMessage =
  | {
      type: 'init';
      playerId: string;
      roomId: string;
      tickHz: SyncRateHz;
      serverTime: number;
      players: PlayerSnapshot[];
      /** Run-length encoded pairs [count, ownerSlot] across TOTAL_TILES */
      plowedRle: number[];
      totalPlayableTiles: number;
      plowedCount: number;
    }
  | {
      type: 'snapshot';
      tick: number;
      serverTime: number;
      tickHz: SyncRateHz;
      players: PlayerSnapshot[];
      tilesDelta: TileDelta[];
      plowedCount: number;
    }
  | {
      type: 'player:joined';
      player: PlayerSnapshot;
    }
  | {
      type: 'player:left';
      playerId: string;
    }
  | {
      type: 'player:horn';
      playerId: string;
      serverTime: number;
    }
  | {
      type: 'field:reset';
      serverTime: number;
      plowedCount: number;
    }
  | {
      type: 'room:rate';
      tickHz: SyncRateHz;
    }
  | {
      type: 'pong';
      t: number;
      serverTime: number;
    }
  | {
      type: 'error';
      message: string;
    };

export function encodePlowedRle(grid: Uint8Array): number[] {
  const rle: number[] = [];
  if (grid.length === 0) return rle;
  let current = grid[0];
  let count = 1;
  for (let i = 1; i < grid.length; i++) {
    if (grid[i] === current) {
      count++;
    } else {
      rle.push(count, current);
      current = grid[i];
      count = 1;
    }
  }
  rle.push(count, current);
  return rle;
}

export function decodePlowedRle(rle: number[], target: Uint8Array): void {
  target.fill(0);
  let idx = 0;
  for (let i = 0; i + 1 < rle.length; i += 2) {
    const count = rle[i];
    const value = rle[i + 1];
    const end = Math.min(idx + count, target.length);
    for (let j = idx; j < end; j++) {
      target[j] = value;
    }
    idx = end;
  }
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return cleaned || 'FIELD1';
}

export function sanitizePlayerName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  return cleaned || 'Driver';
}
