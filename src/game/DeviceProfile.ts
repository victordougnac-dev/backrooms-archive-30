import type { QualityPreset } from '../types.ts';
import { crazyGames } from '../crazygames.ts';

export type DeviceTierId =
  | 'desktop_high'
  | 'laptop_balanced'
  | 'chromebook'
  | 'tablet'
  | 'mobile'
  | 'software_gpu';

export interface DevicePerformanceProfile {
  tier: DeviceTierId;
  recommendedQuality: QualityPreset;
  isTouchFormFactor: boolean;
  isPhone: boolean;
  isTablet: boolean;
  isChromebook: boolean;
  isSoftwareGpu: boolean;
  maxDpr: number;
  minDynamicScale: number;
  texSize: 256 | 512 | 1024;
  maxAnisotropy: number;
  enableComposer: boolean;
  enableBloom: boolean;
  enableShadows: boolean;
  shadowMapSize: 512 | 1024;
  pointLightBudget: number;
  particleCount: number;
  farMultiplier: number;
  gpuName: string;
}

export function detectDeviceFormFactor(): {
  isTouchFormFactor: boolean;
  isPhone: boolean;
  isTablet: boolean;
  isChromebook: boolean;
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isTouchFormFactor: false, isPhone: false, isTablet: false, isChromebook: false };
  }
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouch = navigator.maxTouchPoints || 0;
  const maxDim = Math.max(window.innerWidth || 0, window.innerHeight || 0, window.screen?.width || 0, window.screen?.height || 0);
  const minDim = Math.min(window.innerWidth || 9999, window.innerHeight || 9999);

  const isChromebook = /\bCrOS\b/i.test(ua);
  const isIPad =
    /\biPad\b/i.test(ua) ||
    (/MacIntel/i.test(platform) && maxTouch > 1);
  const isPhoneUa =
    /\biPhone\b|\biPod\b|\bWindows Phone\b|\bIEMobile\b|\bOpera Mini\b/i.test(ua) ||
    (/\bAndroid\b/i.test(ua) && /\bMobile\b/i.test(ua));
  const isAndroidTablet = /\bAndroid\b/i.test(ua) && !/\bMobile\b/i.test(ua);
  const coarseOnly =
    Boolean(window.matchMedia?.('(pointer: coarse) and (hover: none)').matches) &&
    !Boolean(window.matchMedia?.('(any-pointer: fine) and (hover: hover)').matches);

  let sdkType: string | undefined;
  if (crazyGames.isSdkReady()) {
    try {
      sdkType = window.CrazyGames?.SDK?.user?.systemInfo?.device?.type;
    } catch {
      sdkType = undefined;
    }
  }
  if (sdkType === 'mobile') {
    return { isTouchFormFactor: true, isPhone: true, isTablet: false, isChromebook };
  }
  if (sdkType === 'tablet') {
    return { isTouchFormFactor: true, isPhone: false, isTablet: true, isChromebook };
  }

  const isTablet = isIPad || isAndroidTablet || (!isPhoneUa && !isChromebook && coarseOnly && maxDim >= 900 && minDim >= 520);
  const isPhone = isPhoneUa || (!isTablet && !isChromebook && coarseOnly && maxDim < 960);
  const isTouchFormFactor = isPhone || isTablet;
  return { isTouchFormFactor, isPhone, isTablet, isChromebook };
}

export function resolveDevicePerformanceProfile(gpuRendererName = ''): DevicePerformanceProfile {
  const gpuName = gpuRendererName || '';
  const isSoftwareGpu = /SwiftShader|llvmpipe|Softpipe/i.test(gpuName);
  const form = detectDeviceFormFactor();
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const memGb =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? Number((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4)
      : 4;

  if (isSoftwareGpu) {
    return {
      tier: 'software_gpu',
      recommendedQuality: 'low',
      ...form,
      isSoftwareGpu: true,
      maxDpr: 0.72,
      minDynamicScale: 0.65,
      texSize: 256,
      maxAnisotropy: 1,
      enableComposer: false,
      enableBloom: false,
      enableShadows: false,
      shadowMapSize: 512,
      pointLightBudget: 3,
      particleCount: 30,
      farMultiplier: 0.74,
      gpuName,
    };
  }

  if (form.isPhone) {
    return {
      tier: 'mobile',
      recommendedQuality: 'low',
      ...form,
      isSoftwareGpu: false,
      maxDpr: 1.35,
      minDynamicScale: 0.68,
      texSize: 512,
      maxAnisotropy: 4,
      enableComposer: false,
      enableBloom: false,
      enableShadows: false,
      shadowMapSize: 512,
      pointLightBudget: 4,
      particleCount: 44,
      farMultiplier: 0.84,
      gpuName,
    };
  }

  if (form.isTablet) {
    return {
      tier: 'tablet',
      recommendedQuality: 'medium',
      ...form,
      isSoftwareGpu: false,
      maxDpr: 1.45,
      minDynamicScale: 0.72,
      texSize: 512,
      maxAnisotropy: 4,
      enableComposer: false,
      enableBloom: false,
      enableShadows: false,
      shadowMapSize: 512,
      pointLightBudget: 5,
      particleCount: 68,
      farMultiplier: 0.90,
      gpuName,
    };
  }

  if (form.isChromebook) {
    return {
      tier: 'chromebook',
      recommendedQuality: 'low',
      ...form,
      isSoftwareGpu: false,
      maxDpr: 1.15,
      minDynamicScale: 0.68,
      texSize: 512,
      maxAnisotropy: 2,
      enableComposer: false,
      enableBloom: false,
      enableShadows: false,
      shadowMapSize: 512,
      pointLightBudget: 4,
      particleCount: 48,
      farMultiplier: 0.85,
      gpuName,
    };
  }

  const hasDedicatedGpu =
    /NVIDIA|GeForce|RTX|GTX|Quadro|Radeon\s*RX|Radeon\s*Pro|Arc\s*A|Apple\s*M[1-9]/i.test(gpuName);
  const looksIntegratedOrLow =
    !hasDedicatedGpu &&
    (/Intel|UHD|Iris|HD Graphics|Mali|Adreno|PowerVR|Mesa|ANGLE/i.test(gpuName) || cores <= 4 || memGb <= 4);

  if (looksIntegratedOrLow) {
    return {
      tier: 'laptop_balanced',
      recommendedQuality: 'medium',
      ...form,
      isSoftwareGpu: false,
      maxDpr: 1.45,
      minDynamicScale: 0.72,
      texSize: 512,
      maxAnisotropy: 4,
      enableComposer: true,
      enableBloom: false,
      enableShadows: false,
      shadowMapSize: 512,
      pointLightBudget: 6,
      particleCount: 95,
      farMultiplier: 0.94,
      gpuName,
    };
  }

  return {
    tier: 'desktop_high',
    recommendedQuality: 'high',
    ...form,
    isSoftwareGpu: false,
    maxDpr: 1.75,
    minDynamicScale: 0.78,
    texSize: 1024,
    maxAnisotropy: 8,
    enableComposer: true,
    enableBloom: true,
    enableShadows: true,
    shadowMapSize: 1024,
    pointLightBudget: 8,
    particleCount: 165,
    farMultiplier: 1.0,
    gpuName,
  };
}
