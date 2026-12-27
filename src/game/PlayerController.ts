import * as THREE from 'three';
import { crazyGames } from '../crazygames.ts';
import type { BuiltLevelData, GameSettings, KeyBindings } from '../types.ts';
import { DEFAULT_KEYBINDS } from '../storage.ts';

export class PlayerController {
  x = 0;
  z = 0;
  currentFloorY = 0;
  yaw = 0;
  pitch = 0;
  eyeHeight = 1.65;

  stamina = 100;
  isExhausted = false;
  private sprintCooldown = 0;
  sanity = 100;
  battery = 100;
  private flashlightDrainTimer = 0;
  health = 3;
  maxHealth = 3;
  flashlightOn = true;
  isCrouching = false;
  isSprinting = false;
  isHiding = false;
  adrenalineTimer = 0;
  private slowTimer = 0;
  private slowFactor = 1.0;
  private hurtImpulseX = 0;
  private hurtImpulseZ = 0;

  private keys = new Set<string>();
  private getBinds: () => KeyBindings = () => DEFAULT_KEYBINDS;
  private bobPhase = 0;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private readonly radius = 0.36;

  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private touchCrouch = false;
  private readonly clipRadius = 0.42;
  private velX = 0;
  private velZ = 0;
  private prevYaw = 0;
  private prevPitch = 0;
  lastYawDelta = 0;
  lastPitchDelta = 0;
  lastForwardInput = 0;
  lastStrafeInput = 0;
  currentBobPhase = 0;

  applyEntityImpact(impact: {
    slowFactor?: number;
    slowDuration?: number;
    staminaDrain?: number;
    sanityLoss?: number;
    batteryDrain?: number;
    knockbackForce?: number;
    fromX?: number;
    fromZ?: number;
  }): void {
    if (impact.slowDuration && impact.slowDuration > 0 && (impact.slowFactor ?? 1) < 1) {
      if (this.slowTimer <= 0 || (impact.slowFactor ?? 1) < this.slowFactor) {
        this.slowFactor = Math.max(0.42, Math.min(1, impact.slowFactor ?? 0.72));
      }
      this.slowTimer = Math.max(this.slowTimer, impact.slowDuration);
    }
    if (impact.staminaDrain && impact.staminaDrain > 0) {
      this.stamina = Math.max(0, this.stamina - impact.staminaDrain);
      if (this.stamina <= 0.5) {
        this.stamina = 0;
        this.isExhausted = true;
        this.sprintCooldown = 1.25;
      }
    }
    if (impact.sanityLoss && impact.sanityLoss > 0) {
      this.sanity = Math.max(0, this.sanity - impact.sanityLoss);
    }
    if (impact.batteryDrain && impact.batteryDrain > 0) {
      this.battery = Math.max(0, this.battery - impact.batteryDrain);
    }
    if (impact.knockbackForce && impact.knockbackForce > 0) {
      let kx = typeof impact.fromX === 'number' ? this.x - impact.fromX : Math.sin(this.yaw);
      let kz = typeof impact.fromZ === 'number' ? this.z - impact.fromZ : Math.cos(this.yaw);
      const len = Math.hypot(kx, kz);
      if (len > 0.01) {
        kx /= len;
        kz /= len;
      } else {
        kx = Math.sin(this.yaw);
        kz = Math.cos(this.yaw);
      }
      this.hurtImpulseX = kx * impact.knockbackForce;
      this.hurtImpulseZ = kz * impact.knockbackForce;
    }
  }

  attach(canvas: HTMLCanvasElement, getSettings: () => GameSettings, isPlaying: () => boolean, onPause: () => void, onActionKey: (code: string) => void): () => void {
    this.getBinds = () => getSettings().keybinds ?? DEFAULT_KEYBINDS;

    const mapMouseButtonCode = (button: number): string | null => {
      if (button === 0) return 'MouseLeft';
      if (button === 1) return 'MouseMiddle';
      if (button === 2) return 'MouseRight';
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPlaying()) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        onPause();
        return;
      }
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
      }
      if (!e.repeat) {
        onActionKey(e.code);
      }
      this.keys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isPlaying()) return;
      const settings = getSettings();
      const sens = 0.0021 * settings.sensitivity;
      const ySign = settings.invertY ? -1 : 1;

      if (document.pointerLockElement === canvas) {
        this.yaw -= e.movementX * sens;
        this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - e.movementY * sens * ySign));
      } else if (this.isDragging) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.yaw -= dx * sens * 1.4;
        this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * sens * 1.4 * ySign));
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (!isPlaying()) return;
      const caps = (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities;
      if (caps?.firesTouchEvents || crazyGames.isMobileOrTablet()) return;
      const isGameTarget = e.target === canvas || document.pointerLockElement === canvas;
      if (!isGameTarget) return;

      const mouseCode = mapMouseButtonCode(e.button);
      if (mouseCode) {
        this.keys.add(mouseCode);
        if (e.button === 2 || e.button === 1) {
          e.preventDefault();
          onActionKey(mouseCode);
        } else if (e.button === 0 && document.pointerLockElement === canvas) {
          onActionKey(mouseCode);
        }
      }

      if (e.button === 0 && e.target === canvas) {
        this.isDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        if (document.pointerLockElement !== canvas) {
          try {
            const req = canvas.requestPointerLock?.() as unknown;
            if (req && typeof (req as Promise<unknown>).catch === 'function') {
              (req as Promise<unknown>).catch(() => {
                // fallback to drag-look inside sandboxed frames
              });
            }
          } catch {
            // fallback to drag-look
          }
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      const mouseCode = mapMouseButtonCode(e.button);
      if (mouseCode) this.keys.delete(mouseCode);
      if (e.button === 0) {
        this.isDragging = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (!isPlaying()) return;
      if (e.target === canvas || document.pointerLockElement === canvas) {
        e.preventDefault();
      }
    };

    const onBlur = () => {
      this.clearInput();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('blur', onBlur);
    };
  }

  clearInput(): void {
    this.keys.clear();
    this.isDragging = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
  }

  setTouchMove(x: number, y: number): void {
    this.touchMoveX = x;
    this.touchMoveY = y;
  }

  setTouchSprint(active: boolean): void {
    this.touchSprint = active;
    if (active) this.touchCrouch = false;
  }

  setTouchCrouch(active: boolean): void {
    this.touchCrouch = active;
    if (active) this.touchSprint = false;
  }

  getTouchStates(): { sprint: boolean; crouch: boolean } {
    return { sprint: this.touchSprint, crouch: this.touchCrouch };
  }

  applyLookDelta(dx: number, dy: number, sensitivity: number): void {
    const sens = 0.0032 * sensitivity;
    this.yaw -= dx * sens;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * sens));
  }

  snapGroundHeight(floorY: number): void {
    this.currentFloorY = floorY;
  }

  getVelocityXZ(): { vx: number; vz: number } {
    return { vx: this.velX, vz: this.velZ };
  }

  applyTeammateSeparation(
    teammates: Array<{ x: number; y: number; z: number; downed?: boolean; hiding?: boolean }>,
    levelData: BuiltLevelData,
    minSep = 0.72,
  ): void {
    if (teammates.length === 0) return;

    // 1) Project velocity out of any inward normal toward an adjacent solid teammate
    // so brushing past friends in tight doorways slides smoothly rather than vibrating or tunneling.
    for (const mate of teammates) {
      if (mate.hiding) continue;
      if (Math.abs(mate.y - this.currentFloorY) > 1.5) continue;
      const targetSep = mate.downed ? Math.max(0.48, minSep * 0.72) : minSep;
      const dx = this.x - mate.x;
      const dz = this.z - mate.z;
      const d = Math.hypot(dx, dz);
      if (d < targetSep + 0.05) {
        const nx = d > 0.001 ? dx / d : 1;
        const nz = d > 0.001 ? dz / d : 0;
        const vn = this.velX * nx + this.velZ * nz;
        if (vn < 0) {
          this.velX -= nx * vn;
          this.velZ -= nz * vn;
        }
      }
    }

    // 2) Iterative multi-pass positional separation routed through moveWithCollision
    // so teammates never clip through each other and never shove each other into walls.
    for (let pass = 0; pass < 3; pass++) {
      let movedInPass = false;
      for (const mate of teammates) {
        if (mate.hiding) continue;
        if (Math.abs(mate.y - this.currentFloorY) > 1.5) continue;
        const targetSep = mate.downed ? Math.max(0.48, minSep * 0.72) : minSep;
        const dx = this.x - mate.x;
        const dz = this.z - mate.z;
        const d = Math.hypot(dx, dz);
        if (d < targetSep) {
          const nx = d > 0.001 ? dx / d : Math.cos(this.yaw + pass * 1.1);
          const nz = d > 0.001 ? dz / d : Math.sin(this.yaw + pass * 1.1);
          const overlap = targetSep - d;
          const push = Math.min(0.26, overlap * 0.68);
          this.moveWithCollision(nx * push, nz * push, levelData);
          movedInPass = true;
        }
      }
      if (!movedInPass) break;
    }
  }

  resetForLevel(x: number, z: number, yaw: number, maxHealth: number, keepStats = false, floorY = 0): void {
    this.x = x;
    this.z = z;
    this.currentFloorY = floorY;
    this.yaw = yaw;
    this.pitch = 0;
    this.prevYaw = yaw;
    this.prevPitch = 0;
    this.velX = 0;
    this.velZ = 0;
    this.lastYawDelta = 0;
    this.lastPitchDelta = 0;
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchCrouch = false;
    this.isCrouching = false;
    this.isSprinting = false;
    this.isHiding = false;
    this.adrenalineTimer = 0;
    this.slowTimer = 0;
    this.slowFactor = 1.0;
    this.hurtImpulseX = 0;
    this.hurtImpulseZ = 0;
    this.maxHealth = maxHealth;
    this.battery = 100;
    this.flashlightDrainTimer = 0;
    if (!keepStats) {
      this.health = maxHealth;
      this.stamina = 100;
      this.isExhausted = false;
      this.sprintCooldown = 0;
      this.sanity = 100;
      this.flashlightOn = true;
    } else {
      this.health = Math.min(maxHealth, Math.max(this.health, 1));
      this.stamina = Math.max(35, Math.min(100, this.stamina));
      this.isExhausted = false;
      this.sprintCooldown = 0;
    }
  }

  /** Turning the flashlight ON deducts 1% immediately and resets the 5-second drain interval. */
  toggleFlashlight(): { on: boolean; changed: boolean; depleted: boolean } {
    if (this.flashlightOn) {
      this.flashlightOn = false;
      return { on: false, changed: true, depleted: false };
    }
    if (this.battery <= 0) {
      return { on: false, changed: false, depleted: true };
    }
    this.flashlightOn = true;
    this.battery = Math.max(0, this.battery - 1);
    this.flashlightDrainTimer = 0;
    if (this.battery <= 0) {
      this.flashlightOn = false;
      return { on: false, changed: false, depleted: true };
    }
    return { on: true, changed: true, depleted: false };
  }

  /** While ON, the flashlight loses 1% every 5 seconds. Returns true if battery just ran out. */
  stepFlashlightDrain(dt: number): boolean {
    if (!this.flashlightOn || this.battery <= 0) return false;
    this.flashlightDrainTimer += Math.max(0, dt);
    while (this.flashlightDrainTimer >= 5.0 && this.battery > 0) {
      this.flashlightDrainTimer -= 5.0;
      this.battery = Math.max(0, this.battery - 1);
    }
    if (this.battery <= 0) {
      this.flashlightOn = false;
      this.flashlightDrainTimer = 0;
      return true;
    }
    return false;
  }

  rechargeBattery(amount: number, turnOn = false): void {
    this.battery = Math.min(100, Math.max(0, this.battery + amount));
    if (turnOn && this.battery > 0) {
      this.flashlightOn = true;
      this.flashlightDrainTimer = 0;
    }
  }

  update(
    dt: number,
    levelData: BuiltLevelData,
    camera: THREE.PerspectiveCamera,
    baseFov: number,
    infiniteStamina = false,
    customBinds?: KeyBindings,
  ): { moved: boolean; wetFloor: boolean; steppedWaterSlow: boolean; becameExhausted: boolean } {
    const binds = customBinds ?? this.getBinds();
    this.adrenalineTimer = Math.max(0, this.adrenalineTimer - dt);
    this.slowTimer = Math.max(0, this.slowTimer - dt);
    if (this.slowTimer <= 0) this.slowFactor = 1.0;

    const crouchPressed =
      this.touchCrouch ||
      this.keys.has(binds.crouch) ||
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight');
    this.isCrouching = crouchPressed;

    let forwardInput = this.touchMoveY;
    let strafeInput = this.touchMoveX;
    if (this.keys.has(binds.moveForward) || this.keys.has('ArrowUp')) forwardInput += 1;
    if (this.keys.has(binds.moveBackward) || this.keys.has('ArrowDown')) forwardInput -= 1;
    if (this.keys.has(binds.moveRight) || this.keys.has('ArrowRight')) strafeInput += 1;
    if (this.keys.has(binds.moveLeft) || this.keys.has('ArrowLeft')) strafeInput -= 1;

    const len = Math.hypot(forwardInput, strafeInput);
    if (len > 1) {
      forwardInput /= len;
      strafeInput /= len;
    }
    this.lastForwardInput = forwardInput;
    this.lastStrafeInput = strafeInput;

    this.lastYawDelta = this.yaw - this.prevYaw;
    this.lastPitchDelta = this.pitch - this.prevPitch;
    this.prevYaw = this.yaw;
    this.prevPitch = this.pitch;

    const gs = levelData.gridSize;
    const cs = levelData.cellSize;
    const half = (gs * cs) / 2;
    const gx = Math.max(0, Math.min(gs - 1, Math.floor((this.x + half) / cs)));
    const gz = Math.max(0, Math.min(gs - 1, Math.floor((this.z + half) / cs)));
    const currentTile = levelData.grid[gz]?.[gx] ?? 0;
    const wetFloor = levelData.definition.palette.waterLevel > 0 || currentTile === 3;
    const waterSlow = wetFloor ? 0.8 : 1.0;

    const wantsMove = len > 0.05;
    const shiftHeld =
      this.touchSprint ||
      this.keys.has(binds.sprint) ||
      (binds.sprint === 'ShiftLeft' && this.keys.has('ShiftRight'));

    let becameExhausted = false;
    if (infiniteStamina) {
      this.stamina = 100;
      this.isExhausted = false;
      this.sprintCooldown = 0;
      this.isSprinting = wantsMove && shiftHeld && !this.isCrouching;
    } else {
      this.isSprinting = wantsMove && shiftHeld && !this.isCrouching && !this.isExhausted && this.stamina > 0;
      if (this.isSprinting) {
        const drainRate = wetFloor ? 30 : this.adrenalineTimer > 0 ? 15 : 24;
        this.stamina = Math.max(0, this.stamina - drainRate * dt);
        this.sprintCooldown = 0.95;
        if (this.stamina <= 0.5) {
          this.stamina = 0;
          this.isExhausted = true;
          this.isSprinting = false;
          this.sprintCooldown = 1.35;
          becameExhausted = true;
        }
      } else {
        if (this.sprintCooldown > 0) {
          this.sprintCooldown = Math.max(0, this.sprintCooldown - dt);
        } else {
          const regen = wantsMove ? 6.5 : this.isCrouching ? 18 : 13.5;
          this.stamina = Math.min(100, this.stamina + regen * dt);
          if (this.isExhausted && this.stamina >= 32) {
            this.isExhausted = false;
          }
        }
      }
    }

    let moveSpeed = this.isCrouching ? 1.55 : this.isSprinting ? 4.35 : 2.55;
    if (this.isExhausted) moveSpeed *= 0.86;
    if (this.adrenalineTimer > 0) moveSpeed *= 1.08;
    if (this.slowTimer > 0) moveSpeed *= this.slowFactor;
    moveSpeed *= waterSlow;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwdX = -sinY;
    const fwdZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    const targetVx = (fwdX * forwardInput + rightX * strafeInput) * moveSpeed;
    const targetVz = (fwdZ * forwardInput + rightZ * strafeInput) * moveSpeed;
    const accelRate = wantsMove ? 14.5 : 24.0;
    const subSteps = dt > 0.035 ? Math.min(8, Math.ceil(dt / 0.035)) : 1;
    const stepDt = dt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      const blend = 1 - Math.exp(-stepDt * accelRate);
      this.velX += (targetVx - this.velX) * blend;
      this.velZ += (targetVz - this.velZ) * blend;
      if (!wantsMove && Math.hypot(this.velX, this.velZ) < 0.045) {
        this.velX = 0;
        this.velZ = 0;
      }

      const speedNow = Math.hypot(this.velX, this.velZ);
      if (speedNow > 0.06) {
        this.moveWithCollision(this.velX * stepDt, this.velZ * stepDt, levelData);
        this.bobPhase += stepDt * (this.isSprinting ? 8.6 : this.isCrouching ? 4.5 : 5.8);
      } else {
        this.bobPhase += stepDt * (this.isExhausted ? 2.0 : 0.75);
      }
      const impMag = Math.hypot(this.hurtImpulseX, this.hurtImpulseZ);
      if (impMag > 0.05) {
        this.moveWithCollision(this.hurtImpulseX * stepDt, this.hurtImpulseZ * stepDt, levelData);
        const decay = Math.exp(-stepDt * 8.5);
        this.hurtImpulseX *= decay;
        this.hurtImpulseZ *= decay;
      } else {
        this.hurtImpulseX = 0;
        this.hurtImpulseZ = 0;
      }
    }
    const isMovingPhys = Math.hypot(this.velX, this.velZ) > 0.06;
    this.currentBobPhase = this.bobPhase;

    // Smooth ground height tracking across slopes/stairs/ramps/bridges
    const targetFloorY = levelData.sampleFloorHeight(this.x, this.z);
    this.currentFloorY += (targetFloorY - this.currentFloorY) * Math.min(1, dt * 16);

    // Prevent camera from clipping through low ceiling clearances
    const ceilY = levelData.sampleCeilHeight(this.x, this.z);
    const maxHeadroom = ceilY > 0 ? Math.max(0.82, ceilY - this.currentFloorY - 0.24) : 2.0;

    // Hiding spot check (3D aware)
    this.isHiding = false;
    for (const spot of levelData.hidingSpots) {
      if (Math.hypot(this.x - spot.x, this.z - spot.z) <= spot.radius && Math.abs(this.currentFloorY - (spot.y ?? this.currentFloorY)) < 1.8) {
        this.isHiding = true;
        break;
      }
    }

    // Grounded realistic human eye height + subtle natural heel-strike gait cadence
    const desiredEye = Math.min(maxHeadroom, this.isCrouching ? 1.00 : 1.66);
    this.eyeHeight += (desiredEye - this.eyeHeight) * Math.min(1, dt * 9.5);

    const gaitAmp = isMovingPhys ? (this.isSprinting ? 0.026 : this.isCrouching ? 0.010 : 0.015) : (this.isExhausted ? 0.006 : 0.002);
    const bobY = isMovingPhys
      ? (Math.sin(this.bobPhase * 2) * 0.60 - Math.abs(Math.cos(this.bobPhase)) * 0.30) * gaitAmp
      : Math.sin(this.bobPhase) * gaitAmp;
    const bobX = isMovingPhys ? Math.cos(this.bobPhase) * (this.isSprinting ? 0.009 : 0.0045) : 0;
    const rawCamX = this.x + rightX * bobX;
    const rawCamZ = this.z + rightZ * bobX;
    const camSafe = !this.collides(rawCamX, rawCamZ, levelData, 0.14);
    const camY = Math.min(
      ceilY > 0 ? ceilY - 0.16 : 999,
      this.currentFloorY + this.eyeHeight + bobY,
    );
    camera.position.set(camSafe ? rawCamX : this.x, camY, camSafe ? rawCamZ : this.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;
    camera.rotation.z = -strafeInput * 0.0045 + (isMovingPhys ? Math.cos(this.bobPhase) * 0.0018 : 0);

    const targetFov = this.isSprinting ? baseFov + 1.8 : this.isCrouching ? baseFov - 1.2 : this.isExhausted ? baseFov - 0.6 : baseFov;
    if (Math.abs(camera.fov - targetFov) > 0.1) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
    }

    return {
      moved: wantsMove,
      wetFloor,
      steppedWaterSlow: wetFloor,
      becameExhausted,
    };
  }

  private moveWithCollision(dx: number, dz: number, levelData: BuiltLevelData): void {
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist / 0.12));
    const sx = dx / steps;
    const sz = dz / steps;
    for (let i = 0; i < steps; i++) {
      const nextX = this.x + sx;
      if (!this.collides(nextX, this.z, levelData)) {
        this.x = nextX;
      } else {
        this.velX *= 0.25;
      }
      const nextZ = this.z + sz;
      if (!this.collides(this.x, nextZ, levelData)) {
        this.z = nextZ;
      } else {
        this.velZ *= 0.25;
      }
    }
  }

  isBlocked(px: number, pz: number, levelData: BuiltLevelData, overrideRadius?: number): boolean {
    return this.collides(px, pz, levelData, overrideRadius);
  }

  private collides(px: number, pz: number, levelData: BuiltLevelData, overrideRadius?: number): boolean {
    const gs = levelData.gridSize;
    const cs = levelData.cellSize;
    const half = (gs * cs) / 2;
    const r = overrideRadius ?? Math.max(this.radius, this.clipRadius);

    // Angled diagonal wall segment collisions
    for (const aw of levelData.angledWalls) {
      if (this.currentFloorY < aw.bottomY - 0.5 || this.currentFloorY > aw.bottomY + aw.height) continue;
      const abx = aw.x2 - aw.x1;
      const abz = aw.z2 - aw.z1;
      const lenSq = abx * abx + abz * abz;
      if (lenSq < 0.001) continue;
      const t = Math.max(0, Math.min(1, ((px - aw.x1) * abx + (pz - aw.z1) * abz) / lenSq));
      const cx = aw.x1 + t * abx;
      const cz = aw.z1 + t * abz;
      const hitR = r + aw.thickness * 0.5;
      if ((px - cx) ** 2 + (pz - cz) ** 2 < hitR * hitR) {
        return true;
      }
    }

    // Solid 3D architectural/furniture AABB hitboxes (crouch-aware vertical span)
    if (levelData.solidBoxes) {
      const pMinY = this.currentFloorY + 0.14;
      const pMaxY = this.currentFloorY + (this.isCrouching ? 1.16 : 1.72);
      for (const b of levelData.solidBoxes) {
        if (pMaxY < b.minY || pMinY > b.maxY) continue;
        const cx = Math.max(b.minX, Math.min(px, b.maxX));
        const cz = Math.max(b.minZ, Math.min(pz, b.maxZ));
        if ((px - cx) ** 2 + (pz - cz) ** 2 < r * r) {
          return true;
        }
      }
    }

    // Structural column collisions
    for (const cp of levelData.customPillars) {
      if (this.currentFloorY < cp.bottomY - 0.5 || this.currentFloorY > cp.bottomY + cp.height) continue;
      const hitR = r + cp.radius * 0.95;
      if ((px - cp.x) ** 2 + (pz - cp.z) ** 2 < hitR * hitR) {
        return true;
      }
    }

    const minGx = Math.floor((px - r + half) / cs);
    const maxGx = Math.floor((px + r + half) / cs);
    const minGz = Math.floor((pz - r + half) / cs);
    const maxGz = Math.floor((pz + r + half) / cs);

    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        if (gx < 0 || gx >= gs || gz < 0 || gz >= gs) return true;
        const tile = levelData.grid[gz][gx];
        const cellCenterX = gx * cs + cs * 0.5 - half;
        const cellCenterZ = gz * cs + cs * 0.5 - half;
        const onPrologueStair =
          levelData.definition.id === -2 &&
          cellCenterX >= 4.5 &&
          cellCenterX <= 9.0 &&
          cellCenterZ >= -6.2 &&
          cellCenterZ <= -1.2;
        let onStairFlight = false;
        for (const sf of levelData.stairFlights ?? []) {
          if (gx >= sf.x0 - 1 && gx <= sf.x1 + 1 && gz >= sf.z0 - 1 && gz <= sf.z1 + 1) {
            onStairFlight = true;
            break;
          }
        }
        const maxStepDiff = onStairFlight ? 1.55 : 1.25;
        const ledgeBlocked =
          !onPrologueStair &&
          (tile === 0 || tile === 3) &&
          Math.abs(levelData.floorH[gz][gx] - this.currentFloorY) > maxStepDiff;

        if (tile === 1 || tile === 2 || ledgeBlocked) {
          const boxMinX = gx * cs - half;
          const boxMaxX = boxMinX + cs;
          const boxMinZ = gz * cs - half;
          const boxMaxZ = boxMinZ + cs;

          let cMinX = boxMinX;
          let cMaxX = boxMaxX;
          let cMinZ = boxMinZ;
          let cMaxZ = boxMaxZ;

          if (tile === 2) {
            const shrink = cs * 0.2;
            cMinX += shrink;
            cMaxX -= shrink;
            cMinZ += shrink;
            cMaxZ -= shrink;
          }

          const closestX = Math.max(cMinX, Math.min(px, cMaxX));
          const closestZ = Math.max(cMinZ, Math.min(pz, cMaxZ));
          if ((px - closestX) ** 2 + (pz - closestZ) ** 2 < r * r) {
            return true;
          }
        }
      }
    }
    return false;
  }
}
