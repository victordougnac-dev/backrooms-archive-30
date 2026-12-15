export interface CoopPacketEnvelope {
  roomCode: string;
  senderId: string;
  targetId?: string;
  channel: 'fast' | 'reliable';
  payload: unknown;
}

export type CoopPacketHandler = (env: CoopPacketEnvelope) => void;

export interface CoopTransport {
  readonly kind: 'broadcast' | 'webrtc' | 'loopback';
  send(env: CoopPacketEnvelope): void;
  subscribe(handler: CoopPacketHandler): () => void;
  close(): void;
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
  unreliableDropRate = 0; // 0..1 affects 'fast' unreliable channel cleanly; 'reliable' auto-delivers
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
 * SDP offer/answer bundles (zero backend credential dependencies). Bridges directly into
 * a primary Broadcast/Sim transport or acts standalone for remote friends.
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

export class CompositeCoopTransport implements CoopTransport {
  readonly kind = 'broadcast' as const;
  private primary: CoopTransport;
  private secondary: CoopTransport | null;

  constructor(primary: CoopTransport, secondary: CoopTransport | null = null) {
    this.primary = primary;
    this.secondary = secondary;
  }

  send(env: CoopPacketEnvelope): void {
    this.primary.send(env);
    this.secondary?.send(env);
  }

  subscribe(handler: CoopPacketHandler): () => void {
    const u1 = this.primary.subscribe(handler);
    const u2 = this.secondary?.subscribe(handler);
    return () => {
      u1();
      u2?.();
    };
  }

  close(): void {
    this.primary.close();
    this.secondary?.close();
  }
}
