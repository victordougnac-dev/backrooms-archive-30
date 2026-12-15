// CrazyGames HTML5 SDK v3 wrapper with graceful fallback for local / Steam / AdBlock builds

export interface CrazyGamesSettingsState {
  muteAudio: boolean;
  disableChat: boolean;
}

interface CrazyGamesSDKGlobal {
  init?: () => Promise<void>;
  environment?: string;
  game?: {
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
    loadingStart?: () => void;
    loadingStop?: () => void;
    inviteLink?: (params: Record<string, string>) => string;
    showInviteButton?: (params: Record<string, string>) => string;
    hideInviteButton?: () => void;
    getInviteParam?: (key: string) => string | null;
    isInstantMultiplayer?: boolean;
    settings?: Partial<CrazyGamesSettingsState>;
    addSettingsChangeListener?: (cb: (settings: Partial<CrazyGamesSettingsState>) => void) => void;
    removeSettingsChangeListener?: (cb: (settings: Partial<CrazyGamesSettingsState>) => void) => void;
  };
  user?: {
    getUser?: () => Promise<{ username?: string; profilePictureUrl?: string } | null>;
    systemInfo?: {
      device?: { type?: 'desktop' | 'tablet' | 'mobile' };
    };
  };
  data?: {
    getItem?: (key: string) => string | null;
    setItem?: (key: string, value: string) => void;
  };
  ad?: {
    requestAd?: (
      type: 'midgame' | 'rewarded',
      callbacks?: {
        adStarted?: () => void;
        adFinished?: () => void;
        adError?: (error: unknown) => void;
      },
    ) => void;
  };
}

declare global {
  interface Window {
    CrazyGames?: {
      SDK?: CrazyGamesSDKGlobal;
    };
  }
}

class CrazyGamesBridge {
  private initialized = false;
  private sdkReady = false;
  private activeGameplay = false;
  private muteAudio = false;
  private disableChat = false;
  private cachedUsername: string | null = null;
  private listeners = new Set<(s: CrazyGamesSettingsState) => void>();

  private applyUrlHints(): void {
    try {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('disableChat') === 'true') this.disableChat = true;
      if (qs.get('muteAudio') === 'true') this.muteAudio = true;
    } catch {
      // ignore
    }
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.applyUrlHints();

    try {
      const sdk = window.CrazyGames?.SDK;
      if (sdk?.init) {
        const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 600));
        const res = await Promise.race([sdk.init().then(() => 'ok' as const), timeout]);
        this.sdkReady = res === 'ok';
      }
      if (this.sdkReady && sdk?.game) {
        const s = sdk.game.settings;
        if (s) {
          this.muteAudio = Boolean(s.muteAudio ?? this.muteAudio);
          this.disableChat = Boolean(s.disableChat ?? this.disableChat);
        }
        sdk.game.addSettingsChangeListener?.((updated) => {
          if (typeof updated.muteAudio === 'boolean') this.muteAudio = updated.muteAudio;
          if (typeof updated.disableChat === 'boolean') this.disableChat = updated.disableChat;
          this.notifyListeners();
        });
      }
      if (this.sdkReady && sdk?.user?.getUser) {
        try {
          const user = await Promise.race([
            sdk.user.getUser(),
            new Promise<null>((r) => setTimeout(() => r(null), 500)),
          ]);
          if (user?.username) {
            this.cachedUsername = user.username;
          }
        } catch {
          // guest user fallback
        }
      }
    } catch {
      this.sdkReady = false;
    }
    this.notifyListeners();
  }

  private notifyListeners(): void {
    const snap = this.getPlatformSettings();
    for (const l of this.listeners) l(snap);
  }

  onPlatformSettingsChange(cb: (s: CrazyGamesSettingsState) => void): () => void {
    this.listeners.add(cb);
    cb(this.getPlatformSettings());
    return () => {
      this.listeners.delete(cb);
    };
  }

  getPlatformSettings(): CrazyGamesSettingsState {
    return {
      muteAudio: this.muteAudio,
      disableChat: this.disableChat,
    };
  }

  isChatDisabled(): boolean {
    return this.disableChat;
  }

  isPlatformMuted(): boolean {
    return this.muteAudio;
  }

  getUsername(): string | null {
    return this.cachedUsername;
  }

  isMobileOrTablet(): boolean {
    try {
      const sdkType = window.CrazyGames?.SDK?.user?.systemInfo?.device?.type;
      if (sdkType === 'mobile' || sdkType === 'tablet') return true;
      if (sdkType === 'desktop') return false;
      const ua = navigator.userAgent ?? '';
      const isMobileUa =
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isMobileUa) return true;
      return window.matchMedia?.('(pointer: coarse) and (hover: none)').matches ?? false;
    } catch {
      return false;
    }
  }

  getInviteRoomCode(): string | null {
    try {
      const sdkParam = window.CrazyGames?.SDK?.game?.getInviteParam?.('room');
      if (sdkParam) return sdkParam.trim().toUpperCase();
    } catch {
      // ignore
    }
    try {
      const qs = new URLSearchParams(window.location.search);
      const param = qs.get('room');
      return param ? param.trim().toUpperCase() : null;
    } catch {
      return null;
    }
  }

  isInstantMultiplayer(): boolean {
    try {
      return Boolean(window.CrazyGames?.SDK?.game?.isInstantMultiplayer);
    } catch {
      return false;
    }
  }

  createInviteUrl(roomCode: string): string {
    try {
      const link = window.CrazyGames?.SDK?.game?.inviteLink?.({ room: roomCode });
      if (link) return link;
    } catch {
      // ignore
    }
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('room', roomCode);
      return u.toString();
    } catch {
      return `?room=${roomCode}`;
    }
  }

  showInviteButton(roomCode: string): void {
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.showInviteButton?.({ room: roomCode });
    } catch {
      // ignore
    }
  }

  hideInviteButton(): void {
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.hideInviteButton?.();
    } catch {
      // ignore
    }
  }

  getDataItem(key: string): string | null {
    try {
      if (this.sdkReady && window.CrazyGames?.SDK?.data?.getItem) {
        const val = window.CrazyGames.SDK.data.getItem(key);
        if (val !== null && val !== undefined) return val;
      }
    } catch {
      // ignore
    }
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  setDataItem(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // ignore
    }
    try {
      if (this.sdkReady && window.CrazyGames?.SDK?.data?.setItem) {
        window.CrazyGames.SDK.data.setItem(key, value);
      }
    } catch {
      // ignore
    }
  }

  loadingStart(): void {
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.loadingStart?.();
    } catch {
      // ignore
    }
  }

  loadingStop(): void {
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.loadingStop?.();
    } catch {
      // ignore
    }
  }

  gameplayStart(): void {
    if (this.activeGameplay) return;
    this.activeGameplay = true;
    try {
      window.CrazyGames?.SDK?.game?.gameplayStart?.();
    } catch {
      // ignore
    }
  }

  gameplayStop(): void {
    if (!this.activeGameplay) return;
    this.activeGameplay = false;
    try {
      window.CrazyGames?.SDK?.game?.gameplayStop?.();
    } catch {
      // ignore
    }
  }

  happytime(): void {
    try {
      window.CrazyGames?.SDK?.game?.happytime?.();
    } catch {
      // ignore
    }
  }

  requestMidgameAd(onPause: () => void, onResume: () => void): void {
    try {
      const requestAd = window.CrazyGames?.SDK?.ad?.requestAd;
      if (!requestAd) {
        onResume();
        return;
      }
      requestAd('midgame', {
        adStarted: onPause,
        adFinished: onResume,
        adError: onResume,
      });
    } catch {
      onResume();
    }
  }
}

export const crazyGames = new CrazyGamesBridge();
