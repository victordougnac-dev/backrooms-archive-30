export interface CoopPacketEnvelope {
  _eid?: string;
  roomCode: string;
  senderId: string;
  targetId?: string;
  channel: 'fast' | 'reliable';
  payload: unknown;
}

export type CoopPacketHandler = (env: CoopPacketEnvelope) => void;

export type CoopRelayMode = 'online_ws' | 'connecting_ws' | 'local_p2p' | 'offline';

export interface CoopNetworkStatus {
  mode: CoopRelayMode;
  wsUrl: string | null;
  wsConnected: boolean;
  webrtcPeers: number;
  label: string;
}

export interface CoopTransport {
  readonly kind: 'broadcast' | 'websocket' | 'webrtc' | 'loopback' | 'composite';
  send(env: CoopPacketEnvelope): void;
  subscribe(handler: CoopPacketHandler): () => void;
  setActiveRoom?(roomCode: string, peerId: string): void;
  getNetworkStatus?(): CoopNetworkStatus;
  onStatusChange?(cb: (status: CoopNetworkStatus) => void): () => void;
  sendControl?(msg: Record<string, unknown>): boolean;
  onControlMessage?(cb: (msg: Record<string, unknown>) => void): () => void;
  close(): void;
}

/**
 * Resolves the active online WebSocket room/signaling relay URL:
 * 1. Explicit `?ws=wss://...` URL query override
 * 2. Runtime `window.__COOP_WS_URL__`
 * 3. Build-time `import.meta.env.VITE_COOP_WS_URL`
 * 4. Same-origin `/coop-ws` automatically when hosted on a server that supports WebSocket upgrades
 *    (skips auto-probe on static CrazyGames CDN origins unless an explicit URL is configured).
 */
export function resolveDefaultCoopRelayUrl(): string | null {
  if (typeof window === 'undefined') return null;
  let hasExplicitMqtt = false;
  try {
    const qs = new URLSearchParams(window.location.search);
    const param = qs.get('ws')?.trim();
    if (param && /^wss?:\/\//i.test(param)) return param;
    hasExplicitMqtt = Boolean(qs.get('mqtt')?.trim());
  } catch {
    // ignore
  }
  try {
    const winGlobal = (window as { __COOP_WS_URL__?: unknown }).__COOP_WS_URL__;
    if (typeof winGlobal === 'string' && /^wss?:\/\//i.test(winGlobal.trim())) {
      return winGlobal.trim();
    }
  } catch {
    // ignore
  }
  try {
    const envObj = (import.meta as { env?: Record<string, string | undefined> }).env;
    const envUrl = envObj?.VITE_COOP_WS_URL?.trim();
    if (envUrl && /^wss?:\/\//i.test(envUrl)) return envUrl;
  } catch {
    // ignore
  }
  if (hasExplicitMqtt) return null;
  try {
    const { protocol, host, hostname } = window.location;
    if ((protocol === 'http:' || protocol === 'https:') && host) {
      const isStaticPortal =
        /(?:^|\.)crazygames\.(?:com|io|dev)$/i.test(hostname) ||
        /(?:^|\.)crazygamescdn\.com$/i.test(hostname) ||
        /(?:^|\.)1001juegos\.com$/i.test(hostname) ||
        /(?:^|\.)github\.io$/i.test(hostname) ||
        /(?:^|\.)itch\.zone$/i.test(hostname) ||
        /(?:^|\.)itch\.io$/i.test(hostname);
      if (!isStaticPortal) {
        const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
        return `${wsProto}//${host}/coop-ws`;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Real online WebSocket relay transport for cross-device / cross-browser rooms.
 */
export class WebSocketCoopTransport implements CoopTransport {
  readonly kind = 'websocket' as const;
  private readonly url: string;
  private ws: WebSocket | null = null;
  private handlers = new Set<CoopPacketHandler>();
  private statusListeners = new Set<(s: CoopNetworkStatus) => void>();
  private controlListeners = new Set<(msg: Record<string, unknown>) => void>();
  private pendingReliable: CoopPacketEnvelope[] = [];
  private activeRoom = '';
  private activePeerId = '';
  private closed = false;
  private connected = false;
  private connecting = false;
  private reconnectDelayMs = 900;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(url: string) {
    this.url = url;
    this.connect();
  }

  private emitStatus(): void {
    const snap = this.getNetworkStatus();
    for (const cb of this.statusListeners) cb(snap);
  }

  getNetworkStatus(): CoopNetworkStatus {
    return {
      mode: this.connected ? 'online_ws' : this.connecting ? 'connecting_ws' : 'local_p2p',
      wsUrl: this.url,
      wsConnected: this.connected,
      webrtcPeers: 0,
      label: this.connected
        ? 'ONLINE RELAY CONNECTED'
        : this.connecting
          ? 'CONNECTING ONLINE RELAY...'
          : 'SAME-BROWSER / P2P FALLBACK',
    };
  }

  onStatusChange(cb: (status: CoopNetworkStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.getNetworkStatus());
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  sendControl(msg: Record<string, unknown>): boolean {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.rawSend(msg);
    return true;
  }

  onControlMessage(cb: (msg: Record<string, unknown>) => void): () => void {
    this.controlListeners.add(cb);
    return () => {
      this.controlListeners.delete(cb);
    };
  }

  setActiveRoom(roomCode: string, peerId: string): void {
    this.activeRoom = roomCode.trim().toUpperCase();
    this.activePeerId = peerId;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.activeRoom) {
        this.rawSend({ type: 'join_channel', roomCode: this.activeRoom, peerId: this.activePeerId });
      } else {
        this.rawSend({ type: 'leave_channel', notify: false });
      }
    } else if (!this.closed && !this.ws && typeof WebSocket !== 'undefined') {
      this.connect();
    }
  }

  private connect(): void {
    if (this.closed || typeof WebSocket === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.connecting = true;
    this.emitStatus();
    try {
      const sock = new WebSocket(this.url);
      this.ws = sock;

      sock.onopen = () => {
        if (this.closed) {
          sock.close();
          return;
        }
        this.connected = true;
        this.connecting = false;
        this.reconnectDelayMs = 900;
        if (this.activeRoom && this.activePeerId) {
          this.rawSend({ type: 'join_channel', roomCode: this.activeRoom, peerId: this.activePeerId });
        }
        if (this.pendingReliable.length > 0) {
          const flushed = this.pendingReliable.splice(0, this.pendingReliable.length);
          for (const env of flushed) {
            this.rawSend({ type: 'envelope', env });
          }
        }
        this.startPing();
        this.emitStatus();
      };

      sock.onmessage = (ev) => {
        if (this.closed) return;
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown> & {
            type?: string;
            env?: CoopPacketEnvelope;
          };
          if (msg?.type === 'envelope' && msg.env && msg.env.roomCode && msg.env.senderId) {
            for (const h of this.handlers) h(msg.env);
          } else if (msg && typeof msg.type === 'string') {
            for (const cb of this.controlListeners) cb(msg);
          }
        } catch {
          // ignore invalid JSON packet
        }
      };

      const onCloseOrErr = () => {
        this.stopPing();
        const wasConnected = this.connected;
        this.connected = false;
        this.connecting = false;
        if (this.ws === sock) this.ws = null;
        if (!this.closed) {
          if (wasConnected || this.activeRoom) {
            this.scheduleReconnect();
          }
          this.emitStatus();
        }
      };
      sock.onclose = onCloseOrErr;
      sock.onerror = onCloseOrErr;
    } catch {
      this.connected = false;
      this.connecting = false;
      this.scheduleReconnect();
      this.emitStatus();
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(6000, Math.round(this.reconnectDelayMs * 1.6));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.rawSend({ type: 'ping' });
      }
    }, 15000);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private rawSend(obj: unknown): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(obj));
    } catch {
      // ignore closed socket race
    }
  }

  send(env: CoopPacketEnvelope): void {
    if (this.closed) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.rawSend({ type: 'envelope', env });
      return;
    }
    if (env.channel === 'reliable') {
      if (this.pendingReliable.length >= 48) this.pendingReliable.shift();
      this.pendingReliable.push(env);
      if (!this.ws && !this.connecting) this.connect();
    }
  }

  subscribe(handler: CoopPacketHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  close(): void {
    this.closed = true;
    this.controlListeners.clear();
    this.stopPing();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.rawSend({ type: 'leave_channel', notify: true });
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.pendingReliable = [];
    this.handlers.clear();
    this.statusListeners.clear();
  }
}

/**
 * Multi-tab / multi-window same-origin transport using BroadcastChannel with
 * automatic localStorage storage-event fallback. Ideal for zero-config Co-op rooms
 * and iframe / local multi-window play.
 */
export class BroadcastCoopTransport implements CoopTransport {
  readonly kind = 'broadcast' as const;
  private bc: BroadcastChannel | null = null;
  private handlers = new Set<CoopPacketHandler>();
  private readonly storageKey: string;
  private closed = false;

  constructor(channelName = 'backrooms_archive30_coop_v1') {
    this.storageKey = `${channelName}_relay`;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel(channelName);
        this.bc.onmessage = (ev) => {
          if (this.closed) return;
          const env = ev.data as CoopPacketEnvelope;
          if (env && env.roomCode && env.senderId) {
            for (const h of this.handlers) h(env);
          }
        };
      } catch {
        this.bc = null;
      }
    }
    if (!this.bc && typeof window !== 'undefined') {
      try {
        window.addEventListener('storage', this.onStorage);
      } catch {
        // ignore opaque origin restrictions
      }
    }
  }

  private onStorage = (ev: StorageEvent): void => {
    if (this.closed || ev.key !== this.storageKey || !ev.newValue) return;
    try {
      const wrapped = JSON.parse(ev.newValue) as { env?: CoopPacketEnvelope };
      if (wrapped?.env?.roomCode && wrapped.env.senderId) {
        for (const h of this.handlers) h(wrapped.env);
      }
    } catch {
      // ignore malformed packet
    }
  };

  send(env: CoopPacketEnvelope): void {
    if (this.closed) return;
    if (this.bc) {
      try {
        this.bc.postMessage(env);
      } catch {
        // ignore detached channel errors
      }
      return;
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify({ n: Math.random(), env }));
      } catch {
        // ignore quota errors
      }
    }
  }

  subscribe(handler: CoopPacketHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  getNetworkStatus(): CoopNetworkStatus {
    return {
      mode: 'local_p2p',
      wsUrl: null,
      wsConnected: false,
      webrtcPeers: 0,
      label: 'SAME-BROWSER / P2P FALLBACK',
    };
  }

  close(): void {
    this.closed = true;
    this.bc?.close();
    this.bc = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.onStorage);
    }
    this.handlers.clear();
  }
}

/**
 * Simulated configurable-latency & packet-loss network hub for deterministic
 * 1–4 player tests under jitter and packet drops.
 */
export class SimNetworkHub {
  private peers = new Map<string, Set<CoopPacketHandler>>();
  latencyMs = 0;
  jitterMs = 0;
  unreliableDropRate = 0;
  totalSent = 0;
  totalDropped = 0;
  totalBytes = 0;

  createEndpoint(peerId: string): CoopTransport {
    const handlers = new Set<CoopPacketHandler>();
    this.peers.set(peerId, handlers);

    return {
      kind: 'loopback',
      send: (env) => {
        const serialized = JSON.stringify(env);
        this.totalSent += 1;
        this.totalBytes += serialized.length;

        const deliverTo = (targetHandlers: Set<CoopPacketHandler>, parsed: CoopPacketEnvelope) => {
          if (parsed.channel === 'fast' && this.unreliableDropRate > 0 && Math.random() < this.unreliableDropRate) {
            this.totalDropped += 1;
            return;
          }
          const delay =
            this.latencyMs <= 0 && this.jitterMs <= 0
              ? 0
              : Math.max(0, this.latencyMs + (Math.random() * 2 - 1) * this.jitterMs);
          if (delay <= 1) {
            for (const h of targetHandlers) h(parsed);
          } else {
            setTimeout(() => {
              for (const h of targetHandlers) h(parsed);
            }, delay);
          }
        };

        if (env.targetId) {
          const targetSet = this.peers.get(env.targetId);
          if (targetSet) deliverTo(targetSet, JSON.parse(serialized));
        } else {
          for (const [id, set] of this.peers.entries()) {
            if (id === env.senderId) continue;
            deliverTo(set, JSON.parse(serialized));
          }
        }
      },
      subscribe: (handler) => {
        handlers.add(handler);
        return () => {
          handlers.delete(handler);
        };
      },
      close: () => {
        handlers.clear();
        this.peers.delete(peerId);
      },
    };
  }
}

/**
 * Real cross-device WebRTC DataChannel peer manager using manual copy-paste / URL-encoded
 * SDP offer/answer bundles (zero backend credential dependencies).
 */
export class WebRTCPeerBridge implements CoopTransport {
  readonly kind = 'webrtc' as const;
  private handlers = new Set<CoopPacketHandler>();
  private peers = new Map<string, { pc: RTCPeerConnection; reliable: RTCDataChannel | null; fast: RTCDataChannel | null }>();

  isSupported(): boolean {
    return typeof RTCPeerConnection !== 'undefined';
  }

  async createOfferToken(roomCode: string, slotId: string): Promise<string> {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const reliable = pc.createDataChannel('reliable', { ordered: true });
    const fast = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
    this.wireChannel(reliable);
    this.wireChannel(fast);
    this.peers.set(slotId, { pc, reliable, fast });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.waitIceComplete(pc);
    const payload = { r: roomCode, s: pc.localDescription?.sdp ?? '' };
    return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  }

  async acceptOfferCreateAnswerToken(slotId: string, offerToken: string): Promise<{ roomCode: string; answerToken: string }> {
    const raw = JSON.parse(decodeURIComponent(escape(atob(offerToken.trim())))) as { r: string; s: string };
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const entry = { pc, reliable: null as RTCDataChannel | null, fast: null as RTCDataChannel | null };
    this.peers.set(slotId, entry);

    pc.ondatachannel = (ev) => {
      if (ev.channel.label === 'fast') entry.fast = ev.channel;
      else entry.reliable = ev.channel;
      this.wireChannel(ev.channel);
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: raw.s });
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    await this.waitIceComplete(pc);
    const answerToken = btoa(unescape(encodeURIComponent(JSON.stringify({ r: raw.r, s: pc.localDescription?.sdp ?? '' }))));
    return { roomCode: raw.r, answerToken };
  }

  async completeHostWithAnswerToken(slotId: string, answerToken: string): Promise<void> {
    const entry = this.peers.get(slotId);
    if (!entry) throw new Error('Peer slot not awaiting answer');
    const raw = JSON.parse(decodeURIComponent(escape(atob(answerToken.trim())))) as { r: string; s: string };
    await entry.pc.setRemoteDescription({ type: 'answer', sdp: raw.s });
  }

  private waitIceComplete(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        if (pc.iceGatheringState === 'complete') {
          pc.removeEventListener('icegatheringstatechange', done);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', done);
      setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', done);
        resolve();
      }, 1800);
    });
  }

  private wireChannel(ch: RTCDataChannel): void {
    ch.onmessage = (ev) => {
      try {
        const env = JSON.parse(String(ev.data)) as CoopPacketEnvelope;
        if (env && env.roomCode && env.senderId) {
          for (const h of this.handlers) h(env);
        }
      } catch {
        // ignore invalid packet
      }
    };
  }

  getConnectedPeerCount(): number {
    let count = 0;
    for (const p of this.peers.values()) {
      if (p.reliable?.readyState === 'open' || p.fast?.readyState === 'open') count += 1;
    }
    return count;
  }

  send(env: CoopPacketEnvelope): void {
    const msg = JSON.stringify(env);
    for (const p of this.peers.values()) {
      const ch = env.channel === 'fast' && p.fast?.readyState === 'open' ? p.fast : p.reliable;
      if (ch && ch.readyState === 'open') {
        ch.send(msg);
      }
    }
  }

  subscribe(handler: CoopPacketHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  close(): void {
    for (const p of this.peers.values()) {
      p.fast?.close();
      p.reliable?.close();
      p.pc.close();
    }
    this.peers.clear();
    this.handlers.clear();
  }
}

/**
 * Multi-channel deduplicating transport combining online WebSocket relay,
 * same-origin BroadcastChannel, and peer-to-peer WebRTC DataChannels.
 */
export class CompositeCoopTransport implements CoopTransport {
  readonly kind = 'composite' as const;
  private transports: CoopTransport[];
  private seenIds = new Set<string>();
  private seenQueue: string[] = [];
  private packetCounter = 1;
  private handlers = new Set<CoopPacketHandler>();
  private unsubs: Array<() => void> = [];
  private closed = false;

  constructor(...transports: Array<CoopTransport | null | undefined>) {
    this.transports = transports.filter((t): t is CoopTransport => Boolean(t));
    for (const tr of this.transports) {
      const u = tr.subscribe((env) => this.handleIncoming(env));
      this.unsubs.push(u);
    }
  }

  private handleIncoming(env: CoopPacketEnvelope): void {
    if (this.closed) return;
    if (env._eid) {
      if (this.seenIds.has(env._eid)) return;
      this.seenIds.add(env._eid);
      this.seenQueue.push(env._eid);
      if (this.seenQueue.length > 512) {
        const oldest = this.seenQueue.shift();
        if (oldest) this.seenIds.delete(oldest);
      }
    }
    for (const h of this.handlers) h(env);
  }

  setActiveRoom(roomCode: string, peerId: string): void {
    for (const tr of this.transports) {
      tr.setActiveRoom?.(roomCode, peerId);
    }
  }

  getNetworkStatus(): CoopNetworkStatus {
    let wsStatus: CoopNetworkStatus | null = null;
    let autoStatus: CoopNetworkStatus | null = null;
    let webrtcPeers = 0;
    for (const tr of this.transports) {
      const maybePeerCounter = tr as CoopTransport & { getConnectedPeerCount?: () => number };
      if (typeof maybePeerCounter.getConnectedPeerCount === 'function') {
        webrtcPeers += maybePeerCounter.getConnectedPeerCount();
      }
      if (tr.kind === 'websocket' && tr.getNetworkStatus) {
        wsStatus = tr.getNetworkStatus();
      } else if (tr.kind === 'webrtc' && !(tr instanceof WebRTCPeerBridge) && tr.getNetworkStatus) {
        autoStatus = tr.getNetworkStatus();
      }
    }
    if (wsStatus && wsStatus.wsConnected) {
      return {
        ...wsStatus,
        webrtcPeers,
      };
    }
    if (autoStatus && (autoStatus.wsConnected || webrtcPeers > 0 || autoStatus.mode === 'connecting_ws')) {
      return {
        ...autoStatus,
        webrtcPeers: Math.max(webrtcPeers, autoStatus.webrtcPeers),
      };
    }
    if (wsStatus && wsStatus.wsUrl) {
      return {
        ...wsStatus,
        webrtcPeers,
      };
    }
    if (autoStatus) {
      return {
        ...autoStatus,
        webrtcPeers: Math.max(webrtcPeers, autoStatus.webrtcPeers),
      };
    }
    return {
      mode: 'local_p2p',
      wsUrl: null,
      wsConnected: false,
      webrtcPeers,
      label: webrtcPeers > 0 ? `P2P WEBRTC (${webrtcPeers} PEER${webrtcPeers > 1 ? 'S' : ''})` : 'SAME-BROWSER / P2P FALLBACK',
    };
  }

  onStatusChange(cb: (status: CoopNetworkStatus) => void): () => void {
    const unsubs: Array<() => void> = [];
    for (const tr of this.transports) {
      if (tr.onStatusChange) {
        unsubs.push(tr.onStatusChange(() => cb(this.getNetworkStatus())));
      }
    }
    cb(this.getNetworkStatus());
    return () => {
      for (const u of unsubs) u();
    };
  }

  sendControl(msg: Record<string, unknown>): boolean {
    if (this.closed) return false;
    let sent = false;
    for (const tr of this.transports) {
      if (tr.sendControl?.(msg)) {
        sent = true;
      }
    }
    return sent;
  }

  onControlMessage(cb: (msg: Record<string, unknown>) => void): () => void {
    const unsubs: Array<() => void> = [];
    for (const tr of this.transports) {
      if (tr.onControlMessage) {
        unsubs.push(tr.onControlMessage(cb));
      }
    }
    return () => {
      for (const u of unsubs) u();
    };
  }

  send(env: CoopPacketEnvelope): void {
    if (this.closed) return;
    const stamped: CoopPacketEnvelope = env._eid
      ? env
      : {
          ...env,
          _eid: `${env.senderId}_${this.packetCounter++}`,
        };
    for (const tr of this.transports) {
      tr.send(stamped);
    }
  }

  subscribe(handler: CoopPacketHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  close(): void {
    this.closed = true;
    for (const u of this.unsubs) u();
    this.unsubs = [];
    for (const tr of this.transports) tr.close();
    this.handlers.clear();
  }
}
