import * as THREE from 'three';
import type { SuitColorId } from '../types.ts';
import {
  applySuitColor,
  createHazmatAvatar,
  disposeHazmatAvatar,
  poseHazmatShowcase,
  type HazmatAvatarRig,
} from './HazmatAvatar.ts';
import { getIndoorEnvironmentMap } from '../world/TextureFactory.ts';

/**
 * Isolated 3D Multiplayer Lobby Showcase for the exact in-game HazmatAvatar.
 *
 * Design guarantees:
 * - Strict automatic continuous 360-degree rotation around vertical Y axis only.
 * - Fixed camera + full-body head-to-boot framing with multi-angle studio lighting
 *   (illuminating front, sides, and complete back equally).
 * - Zero manual rotation controls (no mouse/touch drag, wheel, buttons, or sliders).
 * - Preserves live rotation yaw smoothly across DOM refreshes while swapping colors
 *   instantaneously on the exact gameplay rig.
 */
export class HazmatShowcaseController {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private rig: HazmatAvatarRig | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private container: HTMLElement | null = null;

  private stageGeometries: THREE.BufferGeometry[] = [];
  private stageMaterials: THREE.Material[] = [];

  private rafId = 0;
  private lastTickMs = 0;
  private lastSoftRenderMs = 0;
  private isSoftwareGpu = false;
  private yawRad = 0;
  // ~0.44 rad/s => one calm, seamless 360° cinematic turn every ~14.3 seconds
  private readonly rotationSpeedRad = 0.44;
  private disposed = false;

  attachTo(container: HTMLElement, suitColor: SuitColorId): void {
    this.disposed = false;
    this.container = container;

    if (!this.renderer || !this.scene || !this.camera || !this.rig) {
      this.initScene(container, suitColor);
    } else {
      this.setSuitColor(suitColor);
      if (this.renderer.domElement.parentElement !== container) {
        container.innerHTML = '';
        container.appendChild(this.renderer.domElement);
      }
      this.updateSize();
    }

    this.resizeObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.updateSize());
      this.resizeObserver.observe(container);
    }

    if (!this.rafId) {
      this.lastTickMs = performance.now();
      this.startLoop();
    }
  }

  private initScene(container: HTMLElement, suitColor: SuitColorId): void {
    container.innerHTML = '';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      container.dataset.showcaseFallback = 'no-webgl';
      return;
    }

    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rName = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      this.isSoftwareGpu = /SwiftShader|llvmpipe|Softpipe/i.test(rName);
    } catch {
      this.isSoftwareGpu = false;
    }

    const canvas = renderer.domElement;
    canvas.id = 'hazmat-showcase-canvas';
    canvas.tabIndex = -1;
    // Strictly non-interactive canvas: player only watches automatic 360° rotation
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !this.isSoftwareGpu;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c0b08);
    scene.fog = new THREE.FogExp2(0x0c0b08, 0.045);
    if (!this.isSoftwareGpu) {
      try {
        scene.environment = getIndoorEnvironmentMap();
        scene.environmentIntensity = 0.78;
      } catch {
        // safe in test runtimes
      }
    }

    // Fixed front camera framing full character height (0.00m .. ~1.81m) with clean top/bottom margins
    const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 30);
    camera.position.set(0, 1.04, 3.72);
    camera.lookAt(0, 0.91, 0);

    // 4-point inspection lighting illuminating front, sides, visor curve, and rear PAPR pack clearly
    const hemi = new THREE.HemisphereLight(0xf6eed8, 0x262930, this.isSoftwareGpu ? 1.25 : 0.96);
    scene.add(hemi);

    const keyFront = new THREE.DirectionalLight(0xfff1d6, 1.44);
    keyFront.position.set(2.2, 3.1, 3.2);
    keyFront.castShadow = !this.isSoftwareGpu;
    keyFront.shadow.mapSize.set(1024, 1024);
    keyFront.shadow.camera.near = 0.5;
    keyFront.shadow.camera.far = 12;
    keyFront.shadow.camera.left = -1.2;
    keyFront.shadow.camera.right = 1.2;
    keyFront.shadow.camera.top = 2.4;
    keyFront.shadow.camera.bottom = -0.5;
    keyFront.shadow.bias = -0.0004;
    scene.add(keyFront);

    const fillLeft = new THREE.DirectionalLight(0xc8daee, 0.85);
    fillLeft.position.set(-2.8, 2.0, 2.2);
    scene.add(fillLeft);

    const backKey = new THREE.DirectionalLight(0xffe7bd, 1.28);
    backKey.position.set(0.9, 2.7, -3.4);
    scene.add(backKey);

    const backRim = new THREE.PointLight(0xdce6f5, 1.55, 7, 1.5);
    backRim.position.set(-1.5, 1.55, -2.3);
    scene.add(backRim);

    // Grounded M.E.G. inspection pedestal directly below y = 0.00
    const plinthGeo = new THREE.CylinderGeometry(0.66, 0.72, 0.06, 36);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x171511,
      roughness: 0.78,
      metalness: 0.16,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.set(0, -0.03, 0);
    plinth.receiveShadow = true;
    scene.add(plinth);
    this.stageGeometries.push(plinthGeo);
    this.stageMaterials.push(plinthMat);

    const rimGeo = new THREE.RingGeometry(0.56, 0.585, 48);
    const rimMat = new THREE.MeshBasicMaterial({
      color: 0xb39b56,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(0, 0.001, 0);
    scene.add(rim);
    this.stageGeometries.push(rimGeo);
    this.stageMaterials.push(rimMat);

    // Subtle dark chamber backdrop cylinder so contrast remains rich
    const bgGeo = new THREE.CylinderGeometry(3.8, 3.8, 5.2, 24, 1, true);
    const bgMat = new THREE.MeshStandardMaterial({
      color: 0x12100c,
      roughness: 0.94,
      metalness: 0.04,
      side: THREE.BackSide,
    });
    const bgWall = new THREE.Mesh(bgGeo, bgMat);
    bgWall.position.set(0, 2.0, 0);
    scene.add(bgWall);
    this.stageGeometries.push(bgGeo);
    this.stageMaterials.push(bgMat);

    // Exact in-game HazmatAvatar rig posed for calm 360-degree presentation
    const rig = createHazmatAvatar(suitColor);
    poseHazmatShowcase(rig);
    rig.root.rotation.set(0, this.yawRad, 0);
    rig.root.updateMatrixWorld(true);

    // Snap boot soles flush onto pedestal floor y = 0.000 (exclude hidden flashlight cone)
    const bounds = new THREE.Box3();
    rig.root.traverse((obj) => {
      if (!obj.visible || obj === rig.flashlightCone) return;
      if ((obj as THREE.Mesh).isMesh) {
        bounds.expandByObject(obj);
      }
    });
    const groundOffset = !bounds.isEmpty() && Number.isFinite(bounds.min.y) ? -bounds.min.y : 0;
    rig.root.position.set(0, groundOffset, 0);
    scene.add(rig.root);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.rig = rig;
    this.updateSize();
    this.renderFrame();
  }

  setSuitColor(suitColor: SuitColorId): void {
    if (this.container) {
      this.container.dataset.suitColor = suitColor;
    }
    if (!this.rig) return;
    applySuitColor(this.rig, suitColor);
    poseHazmatShowcase(this.rig);
    this.renderFrame();
  }

  updateSize(): void {
    if (!this.renderer || !this.camera || !this.container) return;
    const w = Math.max(180, Math.round(this.container.clientWidth || 260));
    const h = Math.max(220, Math.round(this.container.clientHeight || 280));
    const dpr = this.isSoftwareGpu ? 0.7 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private renderFrame(): void {
    if (!this.renderer || !this.scene || !this.camera) return;
    this.renderer.render(this.scene, this.camera);
  }

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed || !this.renderer) {
        this.rafId = 0;
        return;
      }
      if (this.isSoftwareGpu && now - this.lastSoftRenderMs < 140) {
        this.rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.14, Math.max(0.001, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;

      if (this.rig) {
        this.yawRad = (this.yawRad + dt * this.rotationSpeedRad) % (Math.PI * 2);
        this.rig.root.rotation.set(0, this.yawRad, 0);
        if (this.container) {
          this.container.dataset.rotationYaw = this.yawRad.toFixed(4);
          this.container.dataset.suitColor = this.rig.suitColor;
        }
      }

      const rStart = performance.now();
      this.renderFrame();
      const rMs = performance.now() - rStart;
      if (!this.isSoftwareGpu && rMs > 45) {
        this.isSoftwareGpu = true;
        this.renderer.shadowMap.enabled = false;
        this.updateSize();
      }
      this.lastSoftRenderMs = performance.now();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  getRotationYaw(): number {
    return this.yawRad;
  }

  getRig(): HazmatAvatarRig | null {
    return this.rig;
  }

  detachAndDispose(): void {
    this.disposed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    if (this.rig) {
      disposeHazmatAvatar(this.rig);
      this.rig = null;
    }
    for (const g of this.stageGeometries) g.dispose();
    for (const m of this.stageMaterials) m.dispose();
    this.stageGeometries = [];
    this.stageMaterials = [];

    if (this.renderer) {
      this.renderer.domElement.remove();
      this.renderer.dispose();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
    this.container = null;
  }
}
