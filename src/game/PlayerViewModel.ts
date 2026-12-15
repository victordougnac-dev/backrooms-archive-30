import * as THREE from 'three';

export interface ViewModelState {
  moved: boolean;
  sprinting: boolean;
  crouching: boolean;
  exhausted?: boolean;
  yawDelta: number;
  pitchDelta: number;
  strafeInput: number;
  forwardInput: number;
  flashlightOn: boolean;
  flickerThreat: number;
  battery: number;
  bobPhase: number;
  elapsedSec: number;
  fallFactor?: number;
  landingBrace?: number;
}

/**
 * Articulated GTA 6-style first-person human forearm, jacket sleeve, wristwatch,
 * sculpted hand & knurled tactical LED flashlight with spring-damped inertia
 * and subtle volumetric dust-cone light scatter.
 */
import { SUIT_COLOR_CATALOG, type SuitColorId } from '../types.ts';
import { ensureSharedHazmatTextures } from './HazmatTextures.ts';

export class PlayerViewModel {
  readonly root = new THREE.Group();
  private readonly armPivot = new THREE.Group();
  private readonly leftHandPivot = new THREE.Group();
  private readonly sleeveMat: THREE.MeshStandardMaterial;
  private readonly cuffRibMat: THREE.MeshStandardMaterial;
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly knuckleMat: THREE.MeshStandardMaterial;
  private readonly nailMat: THREE.MeshStandardMaterial;
  private readonly lensMat: THREE.MeshStandardMaterial;
  private readonly coneMat: THREE.MeshBasicMaterial;
  private readonly beamCone: THREE.Mesh;
  private readonly bezelPoint: THREE.Object3D;
  private readonly watchGroup = new THREE.Group();
  private readonly cuffLip: THREE.Mesh;

  private swayX = 0;
  private swayY = 0;
  private swayRotX = 0;
  private swayRotY = 0;
  private sprintBlend = 0;
  private crouchBlend = 0;
  private togglePunch = 0;
  private prevForward = 0;
  private accelPitch = 0;
  private wasOn = true;

  constructor() {
    this.root.name = 'playerFirstPersonRig';

    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x24292e,
      roughness: 0.88,
      metalness: 0.04,
    });
    // Procedural woven cotton/nylon jacket weave & human skin micro-pore textures
    const weaveCanvas = document.createElement('canvas');
    weaveCanvas.width = 128;
    weaveCanvas.height = 128;
    const wCtx = weaveCanvas.getContext('2d')!;
    wCtx.fillStyle = '#c8c8c8';
    wCtx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 2) {
      for (let x = 0; x < 128; x += 2) {
        wCtx.fillStyle = (x + y) % 4 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.12)';
        wCtx.fillRect(x, y, 2, 1);
      }
    }
    const sleeveTex = new THREE.CanvasTexture(weaveCanvas);
    sleeveTex.wrapS = sleeveTex.wrapT = THREE.RepeatWrapping;
    sleeveTex.repeat.set(4, 4);
    this.sleeveMat.map = sleeveTex;

    const skinCanvas = document.createElement('canvas');
    skinCanvas.width = 128;
    skinCanvas.height = 128;
    const sCtx = skinCanvas.getContext('2d')!;
    sCtx.fillStyle = '#d8d8d8';
    sCtx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      const dark = i % 2 === 0;
      sCtx.fillStyle = dark ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.12)';
      sCtx.fillRect((i * 37) % 128, (i * 73) % 128, 2, 2);
    }
    const skinTex = new THREE.CanvasTexture(skinCanvas);
    skinTex.wrapS = skinTex.wrapT = THREE.RepeatWrapping;

    this.cuffRibMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e22,
      roughness: 0.92,
    });
    this.skinMat = new THREE.MeshStandardMaterial({
      color: 0xd1a286,
      map: skinTex,
      roughness: 0.72,
      metalness: 0.02,
    });
    this.knuckleMat = new THREE.MeshStandardMaterial({
      color: 0xb98569,
      map: skinTex,
      roughness: 0.74,
    });
    this.nailMat = new THREE.MeshStandardMaterial({
      color: 0xdec4b4,
      roughness: 0.35,
      metalness: 0.05,
    });
    const sleeveMat = this.sleeveMat;
    const cuffRibMat = this.cuffRibMat;
    const skinMat = this.skinMat;
    const knuckleMat = this.knuckleMat;
    const nailMat = this.nailMat;
    const watchSteelMat = new THREE.MeshStandardMaterial({
      color: 0x8c959e,
      roughness: 0.30,
      metalness: 0.82,
    });
    const watchDialMat = new THREE.MeshStandardMaterial({
      color: 0x141a1e,
      emissive: 0x1f3a2e,
      emissiveIntensity: 0.45,
      roughness: 0.20,
    });
    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0x22262b,
      roughness: 0.36,
      metalness: 0.78,
    });
    const knurlMat = new THREE.MeshStandardMaterial({
      color: 0x353b42,
      roughness: 0.55,
      metalness: 0.72,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xc8d0d8,
      roughness: 0.22,
      metalness: 0.90,
    });
    this.lensMat = new THREE.MeshStandardMaterial({
      color: 0xfff5de,
      emissive: 0xffebb8,
      emissiveIntensity: 1.4,
      roughness: 0.14,
      metalness: 0.10,
    });

    // Right arm base resting ergonomically in bottom-right shoulder quadrant
    this.armPivot.position.set(0.24, -0.23, -0.34);
    this.root.add(this.armPivot);

    // Tapered weathered field jacket forearm curving back toward shoulder
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.068, 0.34, 16), sleeveMat);
    sleeve.rotation.set(Math.PI * 0.44, 0, -0.18);
    sleeve.position.set(0.065, -0.08, 0.16);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.050, 0.045, 16), cuffRibMat);
    cuff.rotation.set(Math.PI * 0.44, 0, -0.18);
    cuff.position.set(0.032, -0.028, 0.02);
    this.cuffLip = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.006, 8, 18), cuffRibMat);
    this.cuffLip.rotation.set(-Math.PI * 0.06, 0, -0.18);
    this.cuffLip.position.set(0.026, -0.020, 0.002);

    // Wrist + stainless watch (hidden automatically when sealed Hazmat PPE gloves are equipped)
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.040, 0.075, 14), skinMat);
    wrist.rotation.set(Math.PI * 0.44, 0, -0.16);
    wrist.position.set(0.018, -0.014, -0.015);
    const watchBand = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.020, 16), watchSteelMat);
    watchBand.rotation.set(Math.PI * 0.44, 0, -0.16);
    watchBand.position.set(0.020, -0.016, -0.008);
    const watchBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 16), watchSteelMat);
    watchBezel.rotation.set(0.2, 0.1, 0.55);
    watchBezel.position.set(-0.016, 0.004, -0.006);
    const watchDial = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.009, 14), watchDialMat);
    watchDial.rotation.copy(watchBezel.rotation);
    watchDial.position.copy(watchBezel.position);
    this.watchGroup.add(watchBand, watchBezel, watchDial);

    // Sculpted anatomical right palm + naturally staggered articulated fingers wrapping tactical flashlight grip
    const handGroup = new THREE.Group();
    handGroup.position.set(0.0, 0.004, -0.055);
    handGroup.rotation.set(0.08, 0.12, -0.12);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 14), skinMat);
    palm.scale.set(0.92, 0.72, 1.32);
    palm.position.set(0.014, -0.004, 0.006);
    const metacarpalBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.019, 0.046, 8, 12), knuckleMat);
    metacarpalBridge.rotation.x = Math.PI * 0.5;
    metacarpalBridge.position.set(0.004, 0.008, -0.002);
    handGroup.add(palm, metacarpalBridge);

    // 4 anatomically staggered curled fingers (index -> pinky) hugging barrel cleanly
    const fingerSpecs = [
      { z: -0.028, rad: 0.0082, curl: -0.14 },
      { z: -0.009, rad: 0.0085, curl: -0.10 },
      { z: 0.010,  rad: 0.0080, curl: -0.06 },
      { z: 0.028,  rad: 0.0072, curl: -0.02 },
    ];
    for (const fs of fingerSpecs) {
      const prox = new THREE.Mesh(new THREE.CapsuleGeometry(fs.rad, 0.030, 6, 10), skinMat);
      prox.rotation.z = Math.PI * 0.42;
      prox.position.set(-0.014, -0.013, fs.z);
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(fs.rad * 1.05, 8, 8), knuckleMat);
      knuckle.position.set(-0.029, -0.011, fs.z);
      const dist = new THREE.Mesh(new THREE.CapsuleGeometry(fs.rad * 0.88, 0.024, 6, 10), knuckleMat);
      dist.rotation.z = fs.curl;
      dist.position.set(-0.031, 0.004, fs.z);
      const nail = new THREE.Mesh(new THREE.SphereGeometry(fs.rad * 0.62, 10, 8), nailMat);
      nail.scale.set(0.35, 0.95, 1.15);
      nail.position.set(-0.036, 0.013, fs.z);
      handGroup.add(prox, knuckle, dist, nail);
    }

    // Thumb resting on top tactical power switch
    const thumbProx = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.011, 0.042, 10), skinMat);
    thumbProx.rotation.set(Math.PI * 0.36, 0, 0.42);
    thumbProx.position.set(-0.008, 0.024, 0.012);
    const thumbTip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.0095, 0.028, 10), knuckleMat);
    thumbTip.rotation.set(Math.PI * 0.45, 0, 0.18);
    thumbTip.position.set(-0.002, 0.030, -0.014);
    handGroup.add(thumbProx, thumbTip);

    // Knurled tactical LED flashlight barrel
    const torchGroup = new THREE.Group();
    torchGroup.position.set(-0.004, 0.008, -0.018);

    const tailCap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.026, 18), chromeMat);
    tailCap.rotation.x = Math.PI / 2;
    tailCap.position.z = 0.088;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.145, 20), barrelMat);
    body.rotation.x = Math.PI / 2;
    body.position.z = 0.005;
    const gripSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.072, 20), knurlMat);
    gripSleeve.rotation.x = Math.PI / 2;
    gripSleeve.position.z = 0.012;
    const switchCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.022, 18), barrelMat);
    switchCollar.rotation.x = Math.PI / 2;
    switchCollar.position.z = -0.036;
    const powerBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.008, 12), chromeMat);
    powerBtn.position.set(0, 0.020, -0.036);
    const headCone = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.0195, 0.044, 22), barrelMat);
    headCone.rotation.x = Math.PI / 2;
    headCone.position.z = -0.068;
    const bezelCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.0295, 0.0295, 0.016, 22), chromeMat);
    bezelCrown.rotation.x = Math.PI / 2;
    bezelCrown.position.z = -0.095;
    const lensDisc = new THREE.Mesh(new THREE.CircleGeometry(0.024, 20), this.lensMat);
    lensDisc.rotation.y = Math.PI;
    lensDisc.position.z = -0.101;

    this.bezelPoint = new THREE.Object3D();
    this.bezelPoint.position.set(0, 0, -0.11);
    torchGroup.add(this.bezelPoint);

    // Soft cubic-falloff volumetric dust cone radiating naturally from the bezel without any hard rim
    const coneLen = 3.2;
    const coneGeo = new THREE.CylinderGeometry(0.026, 0.54, coneLen, 24, 1, true);
    coneGeo.translate(0, -coneLen * 0.5, 0);
    coneGeo.rotateX(Math.PI / 2);

    const beamCanvas = document.createElement('canvas');
    beamCanvas.width = 16;
    beamCanvas.height = 128;
    const bCtx = beamCanvas.getContext('2d')!;
    const bGrad = bCtx.createLinearGradient(0, 0, 0, 128);
    bGrad.addColorStop(0.0, '#ffffff');
    bGrad.addColorStop(0.18, '#9a9a9a');
    bGrad.addColorStop(0.55, '#2a2a2a');
    bGrad.addColorStop(0.88, '#050505');
    bGrad.addColorStop(1.0, '#000000');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, 0, 16, 128);
    const beamAlpha = new THREE.CanvasTexture(beamCanvas);

    this.coneMat = new THREE.MeshBasicMaterial({
      color: 0xf7ead0,
      transparent: true,
      alphaMap: beamAlpha,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    this.beamCone = new THREE.Mesh(coneGeo, this.coneMat);
    this.beamCone.position.z = -0.105;
    torchGroup.add(tailCap, body, gripSleeve, switchCollar, powerBtn, headCone, bezelCrown, lensDisc, this.beamCone);

    handGroup.add(torchGroup);
    this.armPivot.add(sleeve, cuff, this.cuffLip, wrist, this.watchGroup, handGroup);

    // Secondary sculpted left forearm & organic anatomical hand for sprint balance
    this.leftHandPivot.position.set(-0.28, -0.34, -0.26);
    const leftSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.064, 0.28, 16), sleeveMat);
    leftSleeve.rotation.set(Math.PI * 0.42, 0, 0.22);
    leftSleeve.position.set(-0.04, -0.05, 0.12);
    const leftCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.036, 14), cuffRibMat);
    leftCuff.rotation.set(Math.PI * 0.42, 0, 0.22);
    leftCuff.position.set(-0.015, -0.018, 0.018);
    const leftPalm = new THREE.Mesh(new THREE.SphereGeometry(0.033, 14, 12), skinMat);
    leftPalm.scale.set(0.90, 0.66, 1.35);
    leftPalm.position.set(0.008, 0.008, -0.025);
    leftPalm.rotation.set(0.18, -0.22, 0.14);
    const leftHandGroup = new THREE.Group();
    leftHandGroup.add(leftPalm);
    for (let lf = 0; lf < 4; lf++) {
      const lx = -0.018 + lf * 0.012;
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0072, 0.032, 6, 8), skinMat);
      f.rotation.x = Math.PI * 0.42;
      f.position.set(lx + 0.010, 0.004, -0.062);
      leftHandGroup.add(f);
    }
    const leftThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.028, 6, 8), knuckleMat);
    leftThumb.rotation.set(Math.PI * 0.38, 0.22, -0.45);
    leftThumb.position.set(0.036, 0.012, -0.032);
    leftHandGroup.add(leftThumb);
    this.leftHandPivot.add(leftSleeve, leftCuff, leftHandGroup);
    this.root.add(this.leftHandPivot);
  }

  update(dt: number, s: ViewModelState): void {
    if (s.flashlightOn !== this.wasOn) {
      this.wasOn = s.flashlightOn;
      this.togglePunch = 1.0;
    }
    this.togglePunch = Math.max(0, this.togglePunch - dt * 7.5);

    const damp = 1 - Math.exp(-dt * 12);
    this.sprintBlend += ((s.sprinting ? 1 : 0) - this.sprintBlend) * (1 - Math.exp(-dt * 8));
    this.crouchBlend += ((s.crouching ? 1 : 0) - this.crouchBlend) * (1 - Math.exp(-dt * 9));

    // Spring-damped mouse-look rotational & positional inertia (GTA 6 tactile hand lag)
    const targetSwayY = Math.max(-0.06, Math.min(0.06, s.yawDelta * 0.95));
    const targetSwayX = Math.max(-0.05, Math.min(0.05, s.pitchDelta * 0.85));
    this.swayRotY += (targetSwayY - this.swayRotY) * damp;
    this.swayRotX += (targetSwayX - this.swayRotX) * damp;
    this.swayX += (-s.strafeInput * 0.018 + this.swayRotY * 0.35 - this.swayX) * damp;
    this.swayY += (this.swayRotX * 0.30 - this.swayY) * damp;

    const fwdStep = (s.forwardInput - this.prevForward) / Math.max(0.012, dt);
    this.prevForward = s.forwardInput;
    const clampedAccel = Math.max(-0.045, Math.min(0.045, fwdStep * 0.004));
    this.accelPitch += (clampedAccel - this.accelPitch) * (1 - Math.exp(-dt * 9));

    // Weighted figure-8 walking/jogging hand gait + idle / exhausted human breathing
    const breathAmp = s.exhausted ? 0.014 : 0.0045;
    const breathFreq = s.exhausted ? 4.4 : 1.65;
    const breathY = Math.sin(s.elapsedSec * breathFreq) * breathAmp;
    const walkAmp = s.moved ? (s.sprinting ? 0.026 : s.crouching ? 0.008 : 0.013) : 0;
    const strideY = Math.sin(s.bobPhase * 2) * walkAmp * 0.55 - Math.abs(Math.cos(s.bobPhase)) * walkAmp * 0.45;
    const strideX = Math.cos(s.bobPhase) * walkAmp * (s.sprinting ? 1.45 : 0.85);

    const fall = Math.max(0, Math.min(1, s.fallFactor ?? 0));
    const brace = Math.max(0, Math.min(1, s.landingBrace ?? 0));
    const reachWave = Math.sin(s.elapsedSec * 7.8) * fall;
    const reachWaveOpp = Math.cos(s.elapsedSec * 6.9) * fall;

    this.armPivot.position.set(
      0.24 - this.sprintBlend * 0.075 + fall * 0.055 - brace * 0.04 + this.swayX + strideX + reachWave * 0.024,
      -0.23 - this.sprintBlend * 0.028 - this.crouchBlend * 0.018 - (s.exhausted ? 0.024 : 0) + fall * 0.032 - brace * 0.022 + this.swayY + strideY + breathY - Math.sin(this.togglePunch * Math.PI) * 0.014 + Math.abs(reachWave) * 0.018,
      -0.34 + this.sprintBlend * 0.035 - fall * 0.05 - brace * 0.04 + Math.sin(s.bobPhase) * walkAmp * 0.45 - this.accelPitch * 0.25,
    );

    this.armPivot.rotation.set(
      -0.02 + this.swayRotX - this.accelPitch - this.sprintBlend * 0.24 - (s.exhausted ? 0.07 : 0) + fall * (0.28 + reachWave * 0.16) - brace * 0.28 + Math.sin(s.bobPhase * 2) * (s.moved ? 0.025 : 0.004) - this.togglePunch * 0.06,
      0.04 + this.swayRotY + this.sprintBlend * 0.42 - fall * 0.22 - s.strafeInput * 0.04,
      0.03 - s.strafeInput * 0.07 + this.sprintBlend * 0.16 - fall * (0.18 + reachWaveOpp * 0.08),
    );

    // Secondary left hand rises subtly into lower-left peripheral vision when sprinting, crouching, falling, or bracing
    const leftLift = Math.max(this.sprintBlend * 0.14, this.crouchBlend * 0.06, fall * 0.17, brace * 0.15);
    this.leftHandPivot.position.set(
      -0.28 - fall * 0.02 + brace * 0.05 + this.swayX * 0.7 - strideX * 1.2 + reachWaveOpp * 0.026,
      -0.38 + leftLift + breathY + Math.cos(s.bobPhase * 2) * walkAmp * 0.8 + Math.sin(s.elapsedSec * 8.4) * fall * 0.022,
      -0.28 - leftLift * 0.28 - fall * 0.04 - this.accelPitch * 0.2,
    );
    this.leftHandPivot.rotation.set(
      0.22 - this.accelPitch * 0.85 - this.sprintBlend * 0.25 + fall * (0.34 - reachWave * 0.16) - brace * 0.30,
      -0.28 - this.sprintBlend * 0.24 + fall * 0.18,
      -0.14 + fall * (0.16 + reachWave * 0.08),
    );

    // Torch lens emission & volumetric cone visibility
    if (!s.flashlightOn) {
      this.lensMat.emissiveIntensity = 0.0;
      this.lensMat.color.setHex(0x4a4d50);
      this.beamCone.visible = false;
    } else {
      const lowBat = s.battery < 18 && Math.random() < 0.14 ? 0.25 : 1.0;
      const threat = s.flickerThreat > 0.1 && Math.random() < s.flickerThreat * 0.45 ? 0.25 : 1.0;
      const mult = lowBat * threat;
      this.lensMat.color.setHex(0xfff5de);
      this.lensMat.emissiveIntensity = 1.65 * mult;
      this.beamCone.visible = true;
      this.coneMat.opacity = 0.014 * mult;
    }
  }

  getBeamWorldPose(outPos: THREE.Vector3, outDir: THREE.Vector3): void {
    this.bezelPoint.getWorldPosition(outPos);
    const q = new THREE.Quaternion();
    this.bezelPoint.getWorldQuaternion(q);
    outDir.set(0, 0, -1).applyQuaternion(q).normalize();
  }

  setHazmatMode(enabled: boolean, suitColor: SuitColorId = 'yellow'): void {
    this.watchGroup.visible = !enabled;
    if (!enabled) {
      this.sleeveMat.color.setHex(0x24292e);
      this.sleeveMat.normalMap = null;
      this.sleeveMat.roughness = 0.88;
      this.sleeveMat.metalness = 0.04;
      this.sleeveMat.needsUpdate = true;
      this.cuffRibMat.color.setHex(0x1a1e22);
      this.cuffRibMat.roughness = 0.92;
      this.skinMat.color.setHex(0xd1a286);
      this.skinMat.normalMap = null;
      this.skinMat.roughness = 0.72;
      this.skinMat.needsUpdate = true;
      this.knuckleMat.color.setHex(0xb98569);
      this.nailMat.color.setHex(0xdec4b4);
      return;
    }
    const spec = SUIT_COLOR_CATALOG[suitColor] ?? SUIT_COLOR_CATALOG.yellow;
    const pbr = ensureSharedHazmatTextures();
    this.sleeveMat.color.setHex(spec.mainHex);
    this.sleeveMat.normalMap = pbr?.suitNormalTex ?? null;
    this.sleeveMat.normalScale.set(0.85, 0.85);
    this.sleeveMat.roughness = 0.72;
    this.sleeveMat.metalness = 0.03;
    this.sleeveMat.needsUpdate = true;
    this.cuffRibMat.color.setHex(spec.seamHex);
    this.cuffRibMat.roughness = 0.52;
    this.skinMat.color.setHex(0x1b1e24);
    this.skinMat.normalMap = pbr?.rubberNormalTex ?? null;
    this.skinMat.normalScale.set(0.75, 0.75);
    this.skinMat.roughness = 0.56;
    this.skinMat.needsUpdate = true;
    this.knuckleMat.color.setHex(0x15181d);
    this.nailMat.color.setHex(0x181c22);
  }
}
