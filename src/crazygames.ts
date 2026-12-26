// CrazyGames HTML5 SDK v3 wrapper with graceful fallback for local / Steam / AdBlock builds

export interface CrazyGamesSettingsState {
  muteAudio: boolean;
  disableChat: boolean;
}

export interface CrazyGamesUserProfile {
  username?: string;
  profilePictureUrl?: string;
}

export interface CrazyGamesFriend {
  id: string;
  username: string;
  profilePictureUrl?: string;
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
    getUser?: () => Promise<CrazyGamesUserProfile | null>;
    isUserAccountAvailable?: boolean | (() => boolean);
    addAuthListener?: (cb: (user: CrazyGamesUserProfile | null) => void) => void;
    removeAuthListener?: (cb: (user: CrazyGamesUserProfile | null) => void) => void;
    listFriends?: (opts?: { page?: number; size?: number }) => Promise<{ friends?: Array<{ id?: string; username?: string; profilePictureUrl?: string }> }>;
    systemInfo?: {
      device?: { type?: 'desktop' | 'tablet' | 'mobile' };
      countryCode?: string;
      locale?: string;
    };
  };
  data?: {
    getItem?: (key: string) => string | null;
    setItem?: (key: string, value: string) => void;
    removeItem?: (key: string) => void;
    clear?: () => void;
  };
  ad?: {
    hasAdblock?: () => Promise<boolean>;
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
  private hasEverStartedGameplay = false;
  private desiredGameplay: 'start' | 'stop' | null = null;
  private muteAudio = false;
  private disableChat = false;
  private cachedUsername: string | null = null;
  private cachedAvatarUrl: string | null = null;
  private cachedAdblock: boolean | null = null;
  private lastReportedRoomKey = '';
  private pendingRoomUpdate: { roomId: string; isJoinable: boolean; inviteParams?: Record<string, string> } | null = null;
  private pendingLeaveRoom = false;
  private pendingGameContext: Record<string, unknown> | null = null;
  private pendingCompletedPct: number | null = null;
  private pendingLoadingStart = false;
  private pendingLoadingStop = false;
  private loadingStartedSent = false;
  private inviteUrlCache = new Map<string, string>();
  private listeners = new Set<(s: CrazyGamesSettingsState) => void>();
  private authListeners = new Set<(user: CrazyGamesUserProfile | null) => void>();
  private joinRoomListeners = new Set<(inviteParams: Record<string, string>) => void>();
  private sdkJoinRoomHandler: ((inviteParams: Record<string, string>) => void) | null = null;
  private sdkSettingsHandler: ((settings: Partial<CrazyGamesSettingsState>) => void) | null = null;
  private sdkAuthHandler: ((user: CrazyGamesUserProfile | null) => void) | null = null;

  private applyUrlHints(): void {
    try {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('disableChat') === 'true') this.disableChat = true;
      if (qs.get('muteAudio') === 'true') this.muteAudio = true;
    } catch {
      // ignore
    }
  }

  isOnCrazyGamesHost(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const host = window.location.hostname || '';
      const env = window.CrazyGames?.SDK?.environment;
      if (env === 'crazygames') return true;
      return (
        /(?:^|\.)crazygames\.(?:com|io|dev)$/i.test(host) ||
        /(?:^|\.)crazygamescdn\.com$/i.test(host) ||
        /(?:^|\.)1001juegos\.com$/i.test(host)
      );
    } catch {
      return false;
    }
  }

  /**
   * Waits briefly if the CrazyGames SDK v3 script tag is still downloading so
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
      const timer = setTimeout(finish, 4000);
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
          const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 8500));
          const res = await Promise.race([
            sdk
              .init()
              .then(() => 'ok' as const)
              .catch(() => 'err' as const),
            timeout,
          ]);
          const env = sdk.environment;
          this.sdkReady = res === 'ok' && env !== 'disabled';
        }
        if (this.sdkReady && sdk?.game) {
          const s = sdk.game.settings;
          if (s) {
            this.muteAudio = Boolean(s.muteAudio ?? this.muteAudio);
            this.disableChat = Boolean(s.disableChat ?? this.disableChat);
          }
          if (sdk.game.addSettingsChangeListener && !this.sdkSettingsHandler) {
            this.sdkSettingsHandler = (updated) => {
              if (typeof updated.muteAudio === 'boolean') this.muteAudio = updated.muteAudio;
              if (typeof updated.disableChat === 'boolean') this.disableChat = updated.disableChat;
              this.notifyListeners();
            };
            sdk.game.addSettingsChangeListener(this.sdkSettingsHandler);
          }

          if (sdk.game.addJoinRoomListener) {
            if (this.sdkJoinRoomHandler) {
              sdk.game.removeJoinRoomListener?.(this.sdkJoinRoomHandler);
            }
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
        if (this.sdkReady && sdk?.user) {
          if (sdk.user.getUser) {
            try {
              const user = await Promise.race([
                sdk.user.getUser(),
                new Promise<null>((r) => setTimeout(() => r(null), 900)),
              ]);
              this.cachedUsername = user?.username ?? null;
              this.cachedAvatarUrl = user?.profilePictureUrl ?? null;
            } catch {
              // guest user fallback
            }
          }
          if (sdk.user.addAuthListener) {
            if (this.sdkAuthHandler) {
              sdk.user.removeAuthListener?.(this.sdkAuthHandler);
            }
            this.sdkAuthHandler = (updatedUser) => {
              this.cachedUsername = updatedUser?.username ?? null;
              this.cachedAvatarUrl = updatedUser?.profilePictureUrl ?? null;
              for (const cb of this.authListeners) cb(updatedUser ?? null);
            };
            sdk.user.addAuthListener(this.sdkAuthHandler);
          }
        }
      } catch {
        this.sdkReady = false;
      }

      this.flushPendingSdkEvents();
      this.notifyListeners();
    })();
    return this.initPromise;
  }

  private flushPendingSdkEvents(): void {
    if (!this.sdkReady) return;
    if (this.pendingLoadingStart && !this.loadingStartedSent) {
      this.pendingLoadingStart = false;
      this.loadingStartedSent = true;
      try {
        window.CrazyGames?.SDK?.game?.loadingStart?.();
      } catch {
        // ignore
      }
    }
    if (this.pendingLoadingStop && this.loadingStartedSent) {
      this.pendingLoadingStop = false;
      this.loadingStartedSent = false;
      try {
        window.CrazyGames?.SDK?.game?.loadingStop?.();
      } catch {
        // ignore
      }
    }
    if (this.pendingLeaveRoom) {
      this.pendingLeaveRoom = false;
      this.pendingRoomUpdate = null;
      this.leftRoom();
    } else if (this.pendingRoomUpdate) {
      const u = this.pendingRoomUpdate;
      this.pendingRoomUpdate = null;
      this.lastReportedRoomKey = '';
      this.updateRoomState(u);
    }
    if (this.pendingGameContext) {
      const ctx = this.pendingGameContext;
      this.pendingGameContext = null;
      this.setGameContext(ctx);
    }
    if (this.pendingCompletedPct !== null) {
      const pct = this.pendingCompletedPct;
      this.pendingCompletedPct = null;
      this.reportGameCompletedPercentage(pct);
    }
    if (this.desiredGameplay === 'start') {
      this.activeGameplay = false;
      this.gameplayStart();
    } else if (this.desiredGameplay === 'stop' && this.hasEverStartedGameplay) {
      this.activeGameplay = true;
      this.gameplayStop();
    }
  }

  dispose(): void {
    try {
      const game = window.CrazyGames?.SDK?.game;
      const user = window.CrazyGames?.SDK?.user;
      if (this.sdkJoinRoomHandler) {
        game?.removeJoinRoomListener?.(this.sdkJoinRoomHandler);
        this.sdkJoinRoomHandler = null;
      }
      if (this.sdkSettingsHandler) {
        game?.removeSettingsChangeListener?.(this.sdkSettingsHandler);
        this.sdkSettingsHandler = null;
      }
      if (this.sdkAuthHandler) {
        user?.removeAuthListener?.(this.sdkAuthHandler);
        this.sdkAuthHandler = null;
      }
    } catch {
      // ignore
    }
    this.listeners.clear();
    this.authListeners.clear();
    this.joinRoomListeners.clear();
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

  onAuthChange(cb: (user: CrazyGamesUserProfile | null) => void): () => void {
    this.authListeners.add(cb);
    return () => {
      this.authListeners.delete(cb);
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

  getAvatarUrl(): string | null {
    return this.cachedAvatarUrl;
  }

  isUserAccountAvailable(): boolean {
    if (!this.sdkReady) return false;
    try {
      const avail = window.CrazyGames?.SDK?.user?.isUserAccountAvailable;
      if (typeof avail === 'function') return Boolean(avail());
      if (typeof avail === 'boolean') return avail;
      return Boolean(window.CrazyGames?.SDK?.user?.getUser);
    } catch {
      return false;
    }
  }

  getSystemLocale(): string {
    try {
      if (this.canReadSdkSync()) {
        const info = window.CrazyGames?.SDK?.user?.systemInfo;
        if (info?.locale) return info.locale;
        if (info?.countryCode) return info.countryCode;
      }
      if (typeof navigator !== 'undefined' && navigator.language) {
        return navigator.language;
      }
    } catch {
      // fallback
    }
    return 'en';
  }

  async listFriends(size = 12): Promise<CrazyGamesFriend[]> {
    if (!this.sdkReady) return [];
    try {
      const fn = window.CrazyGames?.SDK?.user?.listFriends;
      if (typeof fn !== 'function') return [];
      const res = await Promise.race([
        fn({ page: 1, size }),
        new Promise<null>((r) => setTimeout(() => r(null), 1500)),
      ]);
      if (!res?.friends || !Array.isArray(res.friends)) return [];
      return res.friends
        .filter((f): f is { id?: string; username?: string; profilePictureUrl?: string } => Boolean(f && f.username))
        .map((f, idx) => ({
          id: String(f.id ?? f.username ?? `friend_${idx}`),
          username: String(f.username),
          profilePictureUrl: typeof f.profilePictureUrl === 'string' ? f.profilePictureUrl : undefined,
        }));
    } catch {
      return [];
    }
  }

  private canReadSdkSync(): boolean {
    if (this.sdkReady) return true;
    const sdk = typeof window !== 'undefined' ? window.CrazyGames?.SDK : undefined;
    return Boolean(sdk && typeof sdk.init !== 'function');
  }

  isMobileOrTablet(): boolean {
    try {
      const sdkType = this.canReadSdkSync() ? window.CrazyGames?.SDK?.user?.systemInfo?.device?.type : undefined;
      if (sdkType === 'mobile' || sdkType === 'tablet') return true;
      if (sdkType === 'desktop') return false;
      const ua = navigator.userAgent ?? '';
      if (/\bCrOS\b/i.test(ua)) return false;
      const isMobileUa =
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isMobileUa) return true;
      const coarseNoFine =
        Boolean(window.matchMedia?.('(pointer: coarse) and (hover: none)').matches) &&
        !Boolean(window.matchMedia?.('(any-pointer: fine) and (hover: hover)').matches);
      return coarseNoFine;
    } catch {
      return false;
    }
  }

  isLandscapeRequiredPortrait(): boolean {
    if (!this.isMobileOrTablet() || typeof window === 'undefined') return false;
    try {
      if (window.innerWidth > 0 && window.innerHeight > 0) {
        return window.innerHeight > window.innerWidth + 12;
      }
      return window.matchMedia?.('(orientation: portrait)').matches ?? false;
    } catch {
      return false;
    }
  }

  async tryLockLandscapeFullscreen(): Promise<void> {
    if (typeof document === 'undefined') return;
    if (!this.isOnCrazyGamesHost() && !this.sdkReady) {
      try {
        const el = document.documentElement as HTMLElement & {
          webkitRequestFullscreen?: () => Promise<void> | void;
        };
        if (!document.fullscreenElement) {
          if (typeof el.requestFullscreen === 'function') {
            await el.requestFullscreen().catch(() => {});
          } else if (typeof el.webkitRequestFullscreen === 'function') {
            el.webkitRequestFullscreen();
          }
        }
      } catch {
        // Ignore fullscreen denial
      }
    }
    try {
      const orientation = window.screen?.orientation as
        | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
        | undefined;
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape').catch(() => {});
      }
    } catch {
      // Ignore orientation lock denial (iOS Safari / desktop)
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
    if (this.canReadSdkSync()) {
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
      return Boolean(this.canReadSdkSync() && window.CrazyGames?.SDK?.game?.isInstantMultiplayer);
    } catch {
      return false;
    }
  }

  private buildLocalFallbackInviteUrl(roomCode: string): string {
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('czy_invite');
      u.searchParams.delete('czy_invite_params');
      u.searchParams.delete('utm_source');
      u.searchParams.delete('instantJoin');
      u.searchParams.delete('disableChat');
      u.searchParams.delete('muteAudio');
      u.searchParams.set('room', roomCode);
      return u.toString();
    } catch {
      return `?room=${roomCode}`;
    }
  }

  getCachedInviteUrl(roomCode: string): string {
    const clean = roomCode.trim().toUpperCase();
    return this.inviteUrlCache.get(clean) ?? this.buildLocalFallbackInviteUrl(clean);
  }

  async createInviteUrlAsync(roomCode: string): Promise<string> {
    const clean = roomCode.trim().toUpperCase();
    if (!clean) return this.buildLocalFallbackInviteUrl('');
    try {
      const sdk = window.CrazyGames?.SDK;
      if (this.sdkReady && sdk?.game?.inviteLink) {
        const rawResult = sdk.game.inviteLink({ room: clean }) as string | Promise<string>;
        const link = await Promise.resolve(rawResult);
        if (typeof link === 'string' && link.trim().length > 0) {
          const isPlaceholderLocal = link.includes('your-game-will-appear-here');
          if (!isPlaceholderLocal || this.isOnCrazyGamesHost()) {
            this.inviteUrlCache.set(clean, link);
            return link;
          }
        }
      }
    } catch {
      // ignore and fall back cleanly
    }
    const localUrl = this.buildLocalFallbackInviteUrl(clean);
    this.inviteUrlCache.set(clean, localUrl);
    return localUrl;
  }

  createInviteUrl(roomCode: string): string {
    const clean = roomCode.trim().toUpperCase();
    try {
      const sdk = window.CrazyGames?.SDK;
      if (this.sdkReady && sdk?.game?.inviteLink) {
        const rawResult = sdk.game.inviteLink({ room: clean }) as string | Promise<string>;
        if (typeof rawResult === 'string' && rawResult.trim().length > 0) {
          const isPlaceholderLocal = rawResult.includes('your-game-will-appear-here');
          if (!isPlaceholderLocal || this.isOnCrazyGamesHost()) {
            this.inviteUrlCache.set(clean, rawResult);
            return rawResult;
          }
        }
      }
    } catch {
      // ignore
    }
    const localUrl = this.buildLocalFallbackInviteUrl(clean);
    this.inviteUrlCache.set(clean, localUrl);
    return localUrl;
  }

  updateRoomState(opts: { roomId: string; isJoinable: boolean; inviteParams?: Record<string, string> }): void {
    const roomId = opts.roomId.trim().toUpperCase();
    if (!roomId) return;
    const inviteParams = opts.isJoinable ? opts.inviteParams ?? { room: roomId } : undefined;
    const sig = `${roomId}:${opts.isJoinable}:${inviteParams ? JSON.stringify(inviteParams) : 'closed'}`;
    if (sig === this.lastReportedRoomKey && this.sdkReady) return;
    this.lastReportedRoomKey = sig;
    this.pendingLeaveRoom = false;

    if (!this.sdkReady) {
      this.pendingRoomUpdate = { roomId, isJoinable: opts.isJoinable, inviteParams };
      return;
    }
    this.pendingRoomUpdate = null;
    try {
      const game = window.CrazyGames?.SDK?.game;
      if (opts.isJoinable && inviteParams) {
        game?.updateRoom?.({
          roomId,
          isJoinable: true,
          inviteParams,
        });
      } else {
        game?.updateRoom?.({
          roomId,
          isJoinable: false,
        });
      }
    } catch {
      // ignore
    }
  }

  leftRoom(): void {
    this.lastReportedRoomKey = '';
    this.pendingRoomUpdate = null;
    this.inviteUrlCache.clear();
    if (!this.sdkReady) {
      this.pendingLeaveRoom = true;
      return;
    }
    this.pendingLeaveRoom = false;
    try {
      const game = window.CrazyGames?.SDK?.game;
      game?.leftRoom?.();
    } catch {
      // ignore
    }
  }

  setGameContext(context: Record<string, unknown>): void {
    if (!this.sdkReady) {
      this.pendingGameContext = context;
      return;
    }
    this.pendingGameContext = null;
    try {
      window.CrazyGames?.SDK?.game?.setGameContext?.(context);
    } catch {
      // ignore
    }
  }

  clearGameContext(): void {
    this.pendingGameContext = null;
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.clearGameContext?.();
    } catch {
      // ignore
    }
  }

  reportGameCompletedPercentage(percentage: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
    if (!this.sdkReady) {
      this.pendingCompletedPct = clamped;
      return;
    }
    this.pendingCompletedPct = null;
    try {
      window.CrazyGames?.SDK?.game?.reportGameCompletedPercentage?.(clamped);
    } catch {
      // ignore
    }
  }

  isDataModuleAvailable(): boolean {
    return Boolean(this.sdkReady && window.CrazyGames?.SDK?.data?.getItem && window.CrazyGames?.SDK?.data?.setItem);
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
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  getRawSdkDataItem(key: string): string | null {
    try {
      if (this.sdkReady && window.CrazyGames?.SDK?.data?.getItem) {
        const val = window.CrazyGames.SDK.data.getItem(key);
        return val !== undefined ? val : null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  setDataItem(key: string, value: string): void {
    if (value.length > 950_000) return;
    try {
      if (this.sdkReady && window.CrazyGames?.SDK?.data?.setItem) {
        window.CrazyGames.SDK.data.setItem(key, value);
      }
    } catch {
      // ignore
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
    } catch {
      // ignore
    }
  }

  removeDataItem(key: string): void {
    try {
      if (this.sdkReady && window.CrazyGames?.SDK?.data?.removeItem) {
        window.CrazyGames.SDK.data.removeItem(key);
      }
    } catch {
      // ignore
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  }

  clearData(): void {
    try {
      if (this.sdkReady && window.CrazyGames?.SDK?.data?.clear) {
        window.CrazyGames.SDK.data.clear();
      }
    } catch {
      // ignore
    }
  }

  loadingStart(): void {
    if (!this.sdkReady) {
      this.pendingLoadingStart = true;
      return;
    }
    if (this.loadingStartedSent) return;
    this.loadingStartedSent = true;
    try {
      window.CrazyGames?.SDK?.game?.loadingStart?.();
    } catch {
      // ignore
    }
  }

  loadingStop(): void {
    if (!this.sdkReady) {
      this.pendingLoadingStop = true;
      return;
    }
    if (!this.loadingStartedSent) return;
    this.loadingStartedSent = false;
    try {
      window.CrazyGames?.SDK?.game?.loadingStop?.();
    } catch {
      // ignore
    }
  }

  gameplayStart(): void {
    this.desiredGameplay = 'start';
    if (this.activeGameplay) return;
    this.activeGameplay = true;
    if (!this.sdkReady) return;
    try {
      this.hasEverStartedGameplay = true;
      window.CrazyGames?.SDK?.game?.gameplayStart?.();
    } catch {
      // ignore
    }
  }

  gameplayStop(): void {
    this.desiredGameplay = 'stop';
    if (!this.activeGameplay) return;
    this.activeGameplay = false;
    if (!this.sdkReady || !this.hasEverStartedGameplay) return;
    try {
      window.CrazyGames?.SDK?.game?.gameplayStop?.();
    } catch {
      // ignore
    }
  }

  happytime(): void {
    if (!this.sdkReady) return;
    try {
      window.CrazyGames?.SDK?.game?.happytime?.();
    } catch {
      // ignore
    }
  }

  async hasAdblock(): Promise<boolean> {
    if (this.cachedAdblock !== null) return this.cachedAdblock;
    if (!this.sdkReady) return false;
    try {
      const fn = window.CrazyGames?.SDK?.ad?.hasAdblock;
      if (typeof fn !== 'function') return false;
      const detected = await Promise.race([
        fn(),
        new Promise<boolean>((r) => setTimeout(() => r(false), 1200)),
      ]);
      this.cachedAdblock = Boolean(detected);
      return this.cachedAdblock;
    } catch {
      return false;
    }
  }

  requestMidgameAd(onPause: () => void, onResume: () => void): void {
    try {
      const requestAd = this.sdkReady ? window.CrazyGames?.SDK?.ad?.requestAd : undefined;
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

  requestRewardedAd(
    onPause: () => void,
    onReward: () => void,
    onDone: (errCode?: string) => void,
  ): void {
    try {
      const requestAd = this.sdkReady ? window.CrazyGames?.SDK?.ad?.requestAd : undefined;
      if (!requestAd) {
        onDone('unavailable');
        return;
      }
      let rewarded = false;
      requestAd('rewarded', {
        adStarted: () => {
          onPause();
        },
        adFinished: () => {
          if (!rewarded) {
            rewarded = true;
            onReward();
          }
          onDone();
        },
        adError: (err: unknown) => {
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code?: unknown }).code ?? 'adError')
              : 'adError';
          onDone(code);
        },
      });
    } catch {
      onDone('adError');
    }
  }
}

export const crazyGames = new CrazyGamesBridge();
