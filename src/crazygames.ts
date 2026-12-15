// CrazyGames HTML5 SDK v3 wrapper with graceful fallback for local / Steam / AdBlock builds

export interface CrazyGamesSettingsState {
  muteAudio: boolean;
  disableChat: boolean;
}

export interface CrazyGamesRoomUpdate {
  roomId?: string;
  isJoinable?: boolean;
  inviteParams?: Record<string, string>;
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
    reportGameCompletedPercentage?: (percentage: number) => void;
    setGameContext?: (context: Record<string, unknown>) => void;
    clearGameContext?: () => void;
    inviteLink?: (params: Record<string, string>) => string;
    showInviteButton?: (params: Record<string, string>) => string | void;
    hideInviteButton?: () => void;
    getInviteParam?: (key: string) => string | null;
    inviteParams?: Record<string, string> | null;
    isInstantMultiplayer?: boolean;
    updateRoom?: (data: CrazyGamesRoomUpdate) => void;
    leftRoom?: () => void;
    addJoinRoomListener?: (cb: (inviteParams: Record<string, string>) => void) => void;
    removeJoinRoomListener?: (cb: (inviteParams: Record<string, string>) => void) => void;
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
  private initPromise: Promise<void> | null = null;
  private initialized = false;
  private sdkReady = false;
  private activeGameplay = false;
  private muteAudio = false;
  private disableChat = false;
  private cachedUsername: string | null = null;
  private lastReportedRoomKey = '';
  private listeners = new Set<(s: CrazyGamesSettingsState) => void>();
  private joinRoomListeners = new Set<(inviteParams: Record<string, string>) => void>();
  private sdkJoinRoomHandler: ((inviteParams: Record<string, string>) => void) | null = null;

  private applyUrlHints(): void {
    try {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('disableChat') === 'true') this.disableChat = true;
      if (qs.get('muteAudio') === 'true') this.muteAudio = true;
    } catch {
      // ignore
    }
  }

  /**
   * Waits briefly if the CrazyGames SDK v3 async script tag is still downloading so
   * `SDK.init()`, `isInstantMultiplayer`, and `inviteParams` are never missed at startup.
   */
  private async waitForSdkGlobal(): Promise<CrazyGamesSDKGlobal | null> {
    if (window.CrazyGames?.SDK?.init) return window.CrazyGames.SDK;
    if (typeof document === 'undefined') return null;

    const scriptEl = document.querySelector<HTMLScriptElement>('script[src*="crazygames-sdk"]');
    if (!scriptEl) return window.CrazyGames?.SDK ?? null;

    return await new Promise<CrazyGamesSDKGlobal | null>((resolve) => {
      if (window.CrazyGames?.SDK?.init) {
        resolve(window.CrazyGames.SDK);
        return;
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(poll);
        scriptEl.removeEventListener('load', finish);
        scriptEl.removeEventListener('error', finish);
        resolve(window.CrazyGames?.SDK ?? null);
      };
      const timer = setTimeout(finish, 900);
      const poll = setInterval(() => {
        if (window.CrazyGames?.SDK?.init) finish();
      }, 45);
      scriptEl.addEventListener('load', finish, { once: true });
      scriptEl.addEventListener('error', finish, { once: true });
    });
  }

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      if (this.initialized) return;
      this.initialized = true;
      this.applyUrlHints();

      try {
        const sdk = await this.waitForSdkGlobal();
        if (sdk?.init) {
          const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 1200));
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

          if (sdk.game.addJoinRoomListener && !this.sdkJoinRoomHandler) {
            this.sdkJoinRoomHandler = (inviteParams: Record<string, string>) => {
              const cleanParams: Record<string, string> = {};
              if (inviteParams && typeof inviteParams === 'object') {
                for (const [k, v] of Object.entries(inviteParams)) {
                  if (v !== undefined && v !== null) cleanParams[k] = String(v);
                }
              }
              for (const cb of this.joinRoomListeners) cb(cleanParams);
            };
            sdk.game.addJoinRoomListener(this.sdkJoinRoomHandler);
          }
        }
        if (this.sdkReady && sdk?.user?.getUser) {
          try {
            const user = await Promise.race([
              sdk.user.getUser(),
              new Promise<null>((r) => setTimeout(() => r(null), 600)),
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
    })();
    return this.initPromise;
  }

  isSdkReady(): boolean {
    return this.sdkReady;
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

  onJoinRoom(cb: (inviteParams: Record<string, string>) => void): () => void {
    this.joinRoomListeners.add(cb);
    return () => {
      this.joinRoomListeners.delete(cb);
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

  getInviteParams(): Record<string, string> {
    const merged: Record<string, string> = {};
    try {
      const qs = new URLSearchParams(window.location.search);
      const czyParams = qs.get('czy_invite_params');
      if (czyParams) {
        const inner = new URLSearchParams(czyParams);
        inner.forEach((v, k) => {
          if (v) merged[k] = v;
        });
      }
      qs.forEach((v, k) => {
        if (v && k !== 'czy_invite_params') merged[k] = v;
      });
    } catch {
      // ignore
    }
    try {
      const sdkParams = window.CrazyGames?.SDK?.game?.inviteParams;
      if (sdkParams && typeof sdkParams === 'object') {
        for (const [k, v] of Object.entries(sdkParams)) {
          if (v !== undefined && v !== null) merged[k] = String(v);
        }
      }
      const getParam = window.CrazyGames?.SDK?.game?.getInviteParam;
      if (typeof getParam === 'function') {
        for (const key of ['room', 'roomId', 'roomName']) {
          const val = getParam(key);
          if (val) merged[key] = String(val);
        }
      }
    } catch {
      // ignore
    }
    return merged;
  }

  getInviteRoomCode(): string | null {
    const params = this.getInviteParams();
    const raw = params.room || params.roomId || params.roomName || '';
    const trimmed = raw.trim().toUpperCase();
    return trimmed.length > 0 ? trimmed : null;
  }

  /** Strictly reads the official CrazyGames SDK v3 `game.isInstantMultiplayer` flag. */
  isInstantMultiplayer(): boolean {
    try {
      return Boolean(window.CrazyGames?.SDK?.game?.isInstantMultiplayer);
    } catch {
      return false;
    }
  }

  createInviteUrl(roomCode: string): string {
    try {
      const sdk = window.CrazyGames?.SDK;
      const link = sdk?.game?.inviteLink?.({ room: roomCode });
      if (typeof link === 'string' && link.trim().length > 0) {
        const isPlaceholderLocal = link.includes('your-game-will-appear-here');
        const isCgHost =
          sdk?.environment === 'crazygames' ||
          /(?:^|\.)crazygames\.(?:com|io)$/i.test(window.location.hostname || '');
        if (!isPlaceholderLocal || isCgHost) {
          return link;
        }
      }
    } catch {
      // ignore
    }
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('czy_invite');
      u.searchParams.delete('czy_invite_params');
      u.searchParams.set('room', roomCode);
      return u.toString();
    } catch {
      return `?room=${roomCode}`;
    }
  }

  updateRoomState(opts: { roomId: string; isJoinable: boolean; inviteParams?: Record<string, string> }): void {
    const roomId = opts.roomId.trim().toUpperCase();
    if (!roomId) return;
    const inviteParams = opts.inviteParams ?? { room: roomId };
    const sig = `${roomId}:${opts.isJoinable}:${JSON.stringify(inviteParams)}`;
    if (sig === this.lastReportedRoomKey) return;
    this.lastReportedRoomKey = sig;

    if (!this.sdkReady) return;
    try {
      const game = window.CrazyGames?.SDK?.game;
      game?.updateRoom?.({
        roomId,
        isJoinable: opts.isJoinable,
        inviteParams,
      });
      if (opts.isJoinable) {
        game?.showInviteButton?.(inviteParams);
      } else {
        game?.hideInviteButton?.();
      }
    } catch {
      // ignore
    }
  }

  leftRoom(): void {
    this.lastReportedRoomKey = '';
    if (!this.sdkReady) return;
    try {
      const game = window.CrazyGames?.SDK?.game;
      game?.leftRoom?.();
      game?.hideInviteButton?.();
    } catch {
      // ignore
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

  setGameContext(context: Record<string, unknown>): void {
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.setGameContext?.(context);
    } catch {
      // ignore
    }
  }

  clearGameContext(): void {
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.clearGameContext?.();
    } catch {
      // ignore
    }
  }

  reportGameCompletedPercentage(percentage: number): void {
    if (!this.sdkReady) return;
    const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
    try {
      window.CrazyGames?.SDK?.game?.reportGameCompletedPercentage?.(clamped);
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
