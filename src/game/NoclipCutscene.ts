import * as THREE from 'three';
import {
  buildFirstPersonFallShaft,
  type FallShaftController,
} from '../world/FirstPersonFallShaft.ts';

export type CutsceneVariant = 'ny_city' | 'la_road';

export interface CutsceneStateSnapshot {
  active: boolean;
  progress: number; // 0..1
  phase: 'noclip_breach' | 'reality_descent' | 'ground_recovery';
  filmFlashAlpha: number;
  glitchPulse: number;
  blurFactor: number;
  variant: CutsceneVariant;
  fallFactor: number;
  landingBrace: number;
  velocityFrac: number;
  stratumIndex: number;
}

export class NoclipCutscene {
  readonly group = new THREE.Group();
  private cityStage = new THREE.Group();
  private cityLight!: THREE.PointLight;
  private rainPosAttr: THREE.BufferAttribute | null = null;
  private asphaltSplitLeft!: THREE.Mesh;
  private asphaltSplitRight!: THREE.Mesh;
  private fallShaft!: FallShaftController;

  private active = false;
  private elapsed = 0;
  private duration = 6.2;
  private variant: CutsceneVariant = 'ny_city';

  private spawnX = 0;
  private spawnY = 0;
  private spawnZ = 0;
  private spawnYaw = 0;

  private builtObjects = false;

  private preferLowQuality = false;

  constructor() {
    this.group.name = 'noclipCutsceneRig';
    this.group.visible = false;
  }

  private buildSceneObjects(): void {
    // 1. Multi-layer 3D Architectural Fall Shaft below the breach (Strict First-Person POV, ZERO third-person body!)
    this.fallShaft = buildFirstPersonFallShaft(0, 0, this.preferLowQuality);
    this.group.add(this.fallShaft.group);

    // 2. Real-World Rainy City Street Stage surrounding the 4.2m breach perimeter (`Y = 0`)
    const wetAsphaltMat = new THREE.MeshStandardMaterial({
      color: 0x242a36,
      roughness: 0.28,
      metalness: 0.20,
    });
    // Outer wet road frame leaving central 2.1x2.1 opening cleanly covered initially by fracturing slabs
    const outerAsphaltSegments: Array<[number, number, number, number]> = [
      [26, 10, 0, -6.05],
      [26, 10, 0, 6.05],
      [10, 2.1, -6.05, 0],
      [10, 2.1, 6.05, 0],
    ];
    for (const [w, d, x, z] of outerAsphaltSegments) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), wetAsphaltMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.01, z);
      this.cityStage.add(m);
    }

    // Splitting fracture road slabs directly beneath player boots (open cleanly from center at breach)
    this.asphaltSplitLeft = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.10, 2.2), wetAsphaltMat);
    this.asphaltSplitLeft.position.set(-0.56, -0.04, 0);
    this.asphaltSplitRight = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.10, 2.2), wetAsphaltMat);
    this.asphaltSplitRight.position.set(0.56, -0.04, 0);
    this.cityStage.add(this.asphaltSplitLeft, this.asphaltSplitRight);

    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xe6b842 });
    for (const zOff of [-0.1, 0.1]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(18, 0.09), yellowLineMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(-1.5, 0.016, zOff - 1.95);
      this.cityStage.add(line);
    }

    const curbMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.72 });
    const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(24, 0.14, 5.5), curbMat);
    sidewalk.position.set(0, 0.04, 4.45);
    this.cityStage.add(sidewalk);

    // City brownstone & brick facades + illuminated apartment windows across the rainy street
    const brickMat = new THREE.MeshStandardMaterial({ color: 0x262932, roughness: 0.86 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.78 });
    const winWarmMat = new THREE.MeshBasicMaterial({ color: 0xffd490 });
    const winCoolMat = new THREE.MeshBasicMaterial({ color: 0x9ec8f0 });

    const buildings = [
      { x: -6.8, z: -6.5, w: 6.5, h: 17.5, d: 4.5 },
      { x: 0.2, z: -7.1, w: 6.2, h: 21.0, d: 4.8 },
      { x: 6.9, z: -6.3, w: 6.4, h: 16.0, d: 4.4 },
      { x: -9.8, z: 0.5, w: 4.2, h: 15.0, d: 9.5 },
      { x: 9.8, z: 0.5, w: 4.2, h: 16.5, d: 9.5 },
    ];
    for (const b of buildings) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), brickMat);
      body.position.set(b.x, b.h * 0.5, b.z);
      this.cityStage.add(body);

      const cornice = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.3, 0.45, b.d + 0.3), trimMat);
      cornice.position.set(b.x, b.h - 0.2, b.z);
      this.cityStage.add(cornice);

      if (b.z < -4.5) {
        for (let row = 0; row < 4; row++) {
          for (let col = -1; col <= 1; col++) {
            const win = new THREE.Mesh(
              new THREE.PlaneGeometry(0.95, 1.35),
              (row + col) % 2 === 0 ? winWarmMat : winCoolMat,
            );
            win.position.set(b.x + col * 1.75, 2.8 + row * 3.1, b.z + b.d * 0.5 + 0.04);
            this.cityStage.add(win);
          }
        }
      }
    }

    // Iron fire-escape balcony silhouette on central brick tower visible from player eyes
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.55, metalness: 0.6 });
    const escapeDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 1.15), ironMat);
    escapeDeck.position.set(-2.4, 5.2, -4.2);
    const escapeLadder = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.8, 0.08), ironMat);
    escapeLadder.position.set(-1.3, 4.8, -3.85);
    escapeLadder.rotation.z = 0.22;
    this.cityStage.add(escapeDeck, escapeLadder);

    // Sodium-amber rainy streetlamp casting warm highlights over wet road & receding upward during breach
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x20242a, metalness: 0.72, roughness: 0.42 });
    const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.8, 10), poleMat);
    lampPost.position.set(-2.85, 2.4, -2.1);
    const lampArm = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.08), poleMat);
    lampArm.position.set(-2.3, 4.7, -2.1);
    const lampBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd28c }),
    );
    lampBulb.position.set(-1.82, 4.58, -2.1);
    this.cityLight = new THREE.PointLight(0xffc278, 12.5, 28, 1.3);
    this.cityLight.position.set(-1.82, 4.35, -2.1);
    const cityHemi = new THREE.HemisphereLight(0x88a8dc, 0x262b36, 0.85);
    this.cityStage.add(lampPost, lampArm, lampBulb, this.cityLight, cityHemi);

    // Rain streaks across night sky
    const rCount = 65;
    const rArr = new Float32Array(rCount * 6);
    for (let i = 0; i < rCount; i++) {
      const rx = ((i * 19) % 14) - 7;
      const ry = ((i * 7) % 7) + 0.4;
      const rz = ((i * 13) % 10) - 5;
      const idx = i * 6;
      rArr[idx] = rx; rArr[idx + 1] = ry; rArr[idx + 2] = rz;
      rArr[idx + 3] = rx - 0.08; rArr[idx + 4] = ry - 0.62; rArr[idx + 5] = rz;
    }
    const rainGeo = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(rArr, 3);
    rainGeo.setAttribute('position', this.rainPosAttr);
    const rainMat = new THREE.LineBasicMaterial({ color: 0xaec8e8, transparent: true, opacity: 0.45, depthWrite: false });
    this.cityStage.add(new THREE.LineSegments(rainGeo, rainMat));

    const citySky = new THREE.Mesh(
      new THREE.SphereGeometry(24, 18, 12),
      new THREE.MeshBasicMaterial({ color: 0x162236, side: THREE.BackSide }),
    );
    this.cityStage.add(citySky);
    this.group.add(this.cityStage);
  }

  start(
    spawnX: number,
    spawnY: number,
    spawnZ: number,
    spawnYaw: number,
    variant: CutsceneVariant = 'ny_city',
    preferLow = false,
  ): void {
    this.preferLowQuality = preferLow;
    if (!this.builtObjects) {
      this.builtObjects = true;
      this.buildSceneObjects();
    }
    if (this.cityLight) {
      this.cityLight.intensity = 12.5;
    }
    this.spawnX = spawnX;
    this.spawnY = spawnY;
    this.spawnZ = spawnZ;
    this.spawnYaw = spawnYaw;
    this.variant = variant;
    this.duration = variant === 'la_road' ? 6.4 : 6.0;
    this.elapsed = 0;
    this.active = true;
    this.group.visible = true;
    this.cityStage.visible = true;
    this.asphaltSplitLeft.position.set(-0.56, -0.04, 0);
    this.asphaltSplitLeft.rotation.z = 0;
    this.asphaltSplitRight.position.set(0.56, -0.04, 0);
    this.asphaltSplitRight.rotation.z = 0;
  }

  skip(): void {
    this.active = false;
    this.group.visible = false;
  }

  setSpawnTarget(spawnX: number, spawnY: number, spawnZ: number, spawnYaw: number): void {
    this.spawnX = spawnX;
    this.spawnY = spawnY;
    this.spawnZ = spawnZ;
    this.spawnYaw = spawnYaw;
  }

  isActive(): boolean {
    return this.active;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, baseFov: number): CutsceneStateSnapshot {
    if (!this.active) {
      return {
        active: false,
        progress: 1,
        phase: 'ground_recovery',
        filmFlashAlpha: 0,
        glitchPulse: 0,
        blurFactor: 0,
        variant: this.variant,
        fallFactor: 0,
        landingBrace: 0,
        velocityFrac: 0,
        stratumIndex: 6,
      };
    }
    this.elapsed += dt;
    const p = Math.min(1, this.elapsed / this.duration);

    if (p >= 1) {
      this.active = false;
      this.group.visible = false;
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
      return {
        active: false,
        progress: 1,
        phase: 'ground_recovery',
        filmFlashAlpha: 0,
        glitchPulse: 0,
        blurFactor: 0,
        variant: this.variant,
        fallFactor: 0,
        landingBrace: 0,
        velocityFrac: 0,
        stratumIndex: 6,
      };
    }

    // Center temporary breach & multi-layer architectural column offset cleanly from destination spawn
    this.group.position.set(this.spawnX + 180, 0, this.spawnZ + 180);
    const sx = this.group.position.x;
    const sz = this.group.position.z;

    // Rain streaks fall naturally past the city breach rim
    if (this.rainPosAttr && this.cityStage.visible) {
      const rPos = this.rainPosAttr.array as Float32Array;
      for (let i = 0; i < rPos.length; i += 6) {
        rPos[i + 1] -= dt * 11.5;
        rPos[i + 4] -= dt * 11.5;
        rPos[i] -= dt * 1.4;
        rPos[i + 3] -= dt * 1.4;
        if (rPos[i + 1] < 0.05) {
          const nx = (Math.random() - 0.5) * 14;
          const ny = 6.8 + Math.random() * 1.5;
          rPos[i] = nx; rPos[i + 1] = ny;
          rPos[i + 3] = nx - 0.08; rPos[i + 4] = ny - 0.62;
        }
      }
      this.rainPosAttr.needsUpdate = true;
    }

    const stage1End = 0.25; // Strict 1st-person street walk + underfoot floor fracture -> drop initiation
    const stage2End = 0.84; // Continuous 1st-person plunge through all 7 architectural reality strata

    if (p < stage1End) {
      const t = p / stage1End;
      this.group.visible = true;
      this.cityStage.visible = true;

      // Subtle step forward + sudden weight drop as wet asphalt splits open underneath YOUR boots
      const stepBob = Math.sin(t * Math.PI * 3.0) * 0.032 * Math.max(0, 1 - t * 1.6);
      const crackT = Math.max(0, (t - 0.36) / 0.64);
      const dropEase = crackT * crackT * crackT;

      this.asphaltSplitLeft.position.set(-0.56 - crackT * 0.58, -0.04 - dropEase * 0.45, 0);
      this.asphaltSplitLeft.rotation.z = crackT * 0.92;
      this.asphaltSplitRight.position.set(0.56 + crackT * 0.58, -0.04 - dropEase * 0.45, 0);
      this.asphaltSplitRight.rotation.z = -crackT * 0.92;

      const eyeY = 1.66 + stepBob - dropEase * 2.1;
      const swayX = Math.sin(t * 9.0) * crackT * 0.09;
      const swayZ = 0.42 - t * 0.42;

      // Gaze pitches naturally downward toward fracturing ground right as you slip in
      const pitch = -0.06 - Math.pow(crackT, 1.35) * 0.82;
      const yaw = Math.sin(t * 2.5) * 0.14;
      const roll = Math.sin(crackT * Math.PI) * 0.14;

      camera.position.set(sx + swayX, eyeY, sz + swayZ);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(pitch, yaw, roll);
      camera.fov = baseFov + crackT * 4.5;
      camera.updateProjectionMatrix();

      this.fallShaft.update(eyeY, this.elapsed);

      return {
        active: true,
        progress: p,
        phase: 'noclip_breach',
        filmFlashAlpha: 0,
        glitchPulse: crackT * 0.45,
        blurFactor: 0,
        variant: this.variant,
        fallFactor: Math.min(1, crackT * 1.25),
        landingBrace: 0,
        velocityFrac: Math.min(0.32, crackT * 0.35),
        stratumIndex: 0,
      };
    } else if (p < stage2End) {
      // STAGE 2: Strict 1st-Person POV Plunge through 7 Stacked Backrooms Architectural Realms
      const t = (p - stage1End) / (stage2End - stage1End);
      this.group.visible = true;
      // Keep cityStage visible cleanly for the upper part of the drop so you see street buildings receding above when glancing up
      this.cityStage.visible = t < 0.38;

      // Smooth accelerating downward descent from Y = -0.45m -> -44.6m (zero abrupt teleportation)
      const fallDepth = -0.45 - Math.pow(t, 1.32) * 44.15;
      // Gentle controlled head drift inside safe shaft radius (<= ±0.24m inside 1.55m clear core)
      const swayX = Math.sin(this.elapsed * 2.4) * 0.22;
      const swayZ = Math.cos(this.elapsed * 2.1) * 0.20;

      // Look upward initially at receding apartment/street hole above, sweep horizontally past passing yellow corridors/pipes, pitch down toward carpet below
      const pitchCurve =
        t < 0.26
          ? THREE.MathUtils.lerp(-0.55, 0.72, Math.sin((t / 0.26) * (Math.PI * 0.5)))
          : THREE.MathUtils.lerp(0.72, -0.52, (t - 0.26) / 0.74);
      const glanceYaw = Math.sin(t * Math.PI * 1.85) * 0.95 + Math.cos(this.elapsed * 1.6) * 0.12;
      const roll = Math.sin(this.elapsed * 2.8) * 0.14;

      camera.position.set(sx + swayX, fallDepth, sz + swayZ);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(pitchCurve, glanceYaw, roll);
      camera.fov = baseFov + 4.5 + Math.sin(t * Math.PI) * 7.5;
      camera.updateProjectionMatrix();

      this.fallShaft.update(fallDepth, this.elapsed);
      const stratumIndex = this.fallShaft.getStratumIndex(fallDepth);

      return {
        active: true,
        progress: p,
        phase: 'reality_descent',
        filmFlashAlpha: 0.12,
        glitchPulse: stratumIndex === 2 || stratumIndex === 4 ? 0.22 : 0.08,
        blurFactor: 0,
        variant: this.variant,
        fallFactor: 1.0,
        landingBrace: t > 0.85 ? (t - 0.85) / 0.15 : 0,
        velocityFrac: Math.min(1, 0.30 + t * 0.72),
        stratumIndex,
      };
    } else {
      // STAGE 3: Seamless First-Person Impact & Stand-Up Recovery on actual destination Level floor
      const t = (p - stage2End) / (1 - stage2End);
      this.group.visible = false;
      this.cityStage.visible = false;

      const easeOut = 1 - Math.pow(1 - t, 2.6);
      const impactDip = Math.sin(Math.min(1, t * 3.8) * Math.PI) * 0.14;
      const camY = this.spawnY + 0.38 + easeOut * (1.66 - 0.38) - impactDip;

      camera.position.set(this.spawnX, camY, this.spawnZ);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = this.spawnYaw + (1 - easeOut) * 0.22;
      camera.rotation.x = -0.40 * (1 - easeOut);
      camera.rotation.z = 0.24 * (1 - easeOut);
      camera.fov = baseFov + (1 - easeOut) * 5.0;
      camera.updateProjectionMatrix();

      return {
        active: true,
        progress: p,
        phase: 'ground_recovery',
        filmFlashAlpha: 0,
        glitchPulse: (1 - easeOut) * 0.18,
        blurFactor: 0,
        variant: this.variant,
        fallFactor: 0,
        landingBrace: Math.max(0, 1 - t * 1.45),
        velocityFrac: 0,
        stratumIndex: 6,
      };
    }
  }
}
