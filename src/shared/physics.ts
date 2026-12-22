import {
  CIRCLE_OBSTACLES,
  GRID_COLS,
  GRID_ROWS,
  RECT_OBSTACLES,
  TILE_SIZE,
  VEHICLE_SPECS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  isPlayableTile,
  type PlayerInput,
  type PlayerSnapshot,
  type VehicleSpec,
} from './gameConstants.ts';

export interface VehicleKinematics {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  wheelAngle: number;
  speed: number;
  plowDown: boolean;
  boosting: boolean;
  boostEnergy: number;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(from: number, to: number, t: number): number {
  const diff = normalizeAngle(to - from);
  return from + diff * t;
}

/**
 * Shared deterministic vehicle step used identically by:
 * - Authoritative server simulation loop (up to 120Hz)
 * - Client-side prediction for zero-latency local steering
 */
export function stepVehiclePhysics(
  state: VehicleKinematics,
  input: Pick<PlayerInput, 'throttle' | 'steer' | 'brake' | 'plowDown' | 'boost'>,
  spec: VehicleSpec,
  dt: number
): void {
  const clampedDt = clamp(dt, 0.001, 0.05);
  const throttle = clamp(input.throttle, -1, 1);
  const steer = clamp(input.steer, -1, 1);

  state.plowDown = Boolean(input.plowDown);

  // Boost energy management
  const wantsBoost = Boolean(input.boost) && throttle > 0.1 && state.boostEnergy > 0.05;
  state.boosting = wantsBoost;
  if (wantsBoost) {
    state.boostEnergy = clamp(state.boostEnergy - spec.boostDrainRate * clampedDt, 0, 1);
  } else {
    state.boostEnergy = clamp(state.boostEnergy + spec.boostRegenRate * clampedDt, 0, 1);
  }

  // Smooth front wheel steering visualization
  const targetWheelAngle = steer * 0.58;
  state.wheelAngle += (targetWheelAngle - state.wheelAngle) * clamp(clampedDt * 14, 0, 1);

  const speedCapBase = state.plowDown ? spec.maxSpeed * spec.plowDragMultiplier : spec.maxSpeed;
  const maxForwardSpeed = wantsBoost ? speedCapBase * spec.boostMultiplier : speedCapBase;
  const maxReverseSpeed = state.plowDown ? spec.reverseSpeed * 0.72 : spec.reverseSpeed;

  let speed = state.speed;

  if (input.brake) {
    const decel = spec.brakeDecel * clampedDt;
    if (Math.abs(speed) <= decel) {
      speed = 0;
    } else {
      speed -= Math.sign(speed) * decel;
    }
  } else if (Math.abs(throttle) > 0.01) {
    const boostAccel = wantsBoost ? 1.45 : 1;
    const tractionAccel = state.plowDown ? 0.85 : 1;
    if (throttle > 0) {
      speed += throttle * spec.accel * boostAccel * tractionAccel * clampedDt;
    } else {
      // Pressing reverse while moving forward brakes harder
      const mult = speed > 10 ? 1.75 : 0.78;
      speed += throttle * spec.accel * mult * clampedDt;
    }
  } else {
    // Natural rolling resistance
    const dragFactor = Math.exp(-(state.plowDown ? spec.drag * 1.65 : spec.drag) * clampedDt);
    speed *= dragFactor;
    if (Math.abs(speed) < 2) speed = 0;
  }

  speed = clamp(speed, -maxReverseSpeed, maxForwardSpeed);

  // Turning rate scales nicely with motion so the tractor feels grounded (not spinning in place)
  const absSpeed = Math.abs(speed);
  if (absSpeed > 4 && Math.abs(steer) > 0.01) {
    const speedFactor = clamp(absSpeed / 90, 0.25, 1.0);
    const highSpeedStability = 1 - clamp((absSpeed - 190) / 360, 0, 0.28);
    const direction = speed >= 0 ? 1 : -1;
    const plowTurnScale = state.plowDown ? 0.88 : 1;
    state.angle = normalizeAngle(
      state.angle + steer * direction * spec.turnRate * speedFactor * highSpeedStability * plowTurnScale * clampedDt
    );
  }

  const cosA = Math.cos(state.angle);
  const sinA = Math.sin(state.angle);
  state.speed = speed;
  state.vx = cosA * speed;
  state.vy = sinA * speed;
  state.x += state.vx * clampedDt;
  state.y += state.vy * clampedDt;

  // Keep inside wooden fence perimeter (with slight bounce/stop)
  const wallPad = spec.radius + 14;
  if (state.x < wallPad) {
    state.x = wallPad;
    state.speed *= 0.45;
  } else if (state.x > WORLD_WIDTH - wallPad) {
    state.x = WORLD_WIDTH - wallPad;
    state.speed *= 0.45;
  }
  if (state.y < wallPad) {
    state.y = wallPad;
    state.speed *= 0.45;
  } else if (state.y > WORLD_HEIGHT - wallPad) {
    state.y = WORLD_HEIGHT - wallPad;
    state.speed *= 0.45;
  }

  // Resolve farmyard landmark obstacles
  resolveObstacleCollisions(state, spec.radius);
}

export function resolveObstacleCollisions(state: VehicleKinematics, radius: number): void {
  // Circle obstacles (silos, trees, hay bales)
  for (let i = 0; i < CIRCLE_OBSTACLES.length; i++) {
    const obs = CIRCLE_OBSTACLES[i];
    const dx = state.x - obs.x;
    const dy = state.y - obs.y;
    const minDist = radius + obs.r;
    const distSq = dx * dx + dy * dy;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq) || 0.001;
      const push = minDist - dist;
      state.x += (dx / dist) * push;
      state.y += (dy / dist) * push;
      state.speed *= 0.72;
    }
  }

  // Axis-aligned rect obstacles (barn, shed, water troughs)
  for (let i = 0; i < RECT_OBSTACLES.length; i++) {
    const r = RECT_OBSTACLES[i];
    const closestX = clamp(state.x, r.x, r.x + r.w);
    const closestY = clamp(state.y, r.y, r.y + r.h);
    const dx = state.x - closestX;
    const dy = state.y - closestY;
    const distSq = dx * dx + dy * dy;
    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.001) {
        const push = radius - dist;
        state.x += (dx / dist) * push;
        state.y += (dy / dist) * push;
      } else {
        // Fallback push out vertically
        state.y = r.y + r.h + radius;
      }
      state.speed *= 0.68;
    }
  }
}

export function resolvePlayerCollisions(players: PlayerSnapshot[]): void {
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    const specA = VEHICLE_SPECS[a.vehicleType];
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      const specB = VEHICLE_SPECS[b.vehicleType];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minDist = specA.radius + specB.radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const overlap = (minDist - dist) * 0.5;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
        // Soft momentum exchange / damping
        a.speed *= 0.88;
        b.speed *= 0.88;
      }
    }
  }
}

/**
 * Returns tile indices spanned by the rear-mounted plow blade when lowered.
 */
export function getPlowTileIndices(player: Pick<PlayerSnapshot, 'x' | 'y' | 'angle' | 'vehicleType'>): number[] {
  const spec = VEHICLE_SPECS[player.vehicleType];
  const cosA = Math.cos(player.angle);
  const sinA = Math.sin(player.angle);

  // Center of rear plow blade
  const px = player.x - cosA * spec.plowOffset;
  const py = player.y - sinA * spec.plowOffset;

  // Perpendicular axis along the blade
  const perpX = -sinA;
  const perpY = cosA;

  const halfW = spec.plowWidth * 0.5;
  const steps = Math.max(4, Math.ceil(spec.plowWidth / 8));
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const u = -halfW + (i / steps) * spec.plowWidth;
    const wx = px + perpX * u;
    const wy = py + perpY * u;
    const col = Math.floor(wx / TILE_SIZE);
    const row = Math.floor(wy / TILE_SIZE);
    if (col >= 0 && col < GRID_COLS && row >= 0 && row < GRID_ROWS && isPlayableTile(col, row)) {
      const idx = row * GRID_COLS + col;
      if (!indices.includes(idx)) {
        indices.push(idx);
      }
    }
  }

  return indices;
}
