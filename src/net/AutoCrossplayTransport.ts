import type { CoopNetworkStatus, CoopPacketEnvelope, CoopPacketHandler, CoopTransport } from './CoopTransport.ts';

const DEFAULT_MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function resolveCrossplayBrokerUrls(): string[] {
  if (typeof window === 'undefined') return [];
  const custom: string[] = [];
  try {
    const qs = new URLSearchParams(window.location.search);
    const q = qs.get('mqtt')?.trim();
    if (q && /^wss?:\/\//i.test(q)) custom.push(q);
  } catch {
    // ignore
  }
  try {
    const winGlobal = (window as { __COOP_MQTT_URL__?: unknown }).__COOP_MQTT_URL__;
    if (typeof winGlobal === 'string' && /^wss?:\/\//i.test(winGlobal.trim())) {
      custom.push(winGlobal.trim());
    }
  } catch {
    // ignore
  }
  try {
    const envObj = (import.meta as { env?: Record<string, string | undefined> }).env;
    const envUrl = envObj?.VITE_COOP_MQTT_URL?.trim();
    if (envUrl && /^wss?:\/\//i.test(envUrl)) custom.push(envUrl);
  } catch {
    // ignore
  }
  if (custom.length > 0) return custom;
  return DEFAULT_MQTT_BROKERS;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeVarInt(n: number): number[] {
  const out: number[] = [];
  let x = n;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    out.push(digit);
  } while (x > 0);
  return out;
}

function encodeUtf8Field(str: string): Uint8Array<ArrayBuffer> {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(new ArrayBuffer(2 + bytes.length));
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

export function encodeMqttConnect(clientId: string, keepAliveSec = 25): Uint8Array<ArrayBuffer> {
  const proto = encodeUtf8Field('MQTT');
  const cid = encodeUtf8Field(clientId);
  const bodyLen = proto.length + 1 + 1 + 2 + cid.length;
  const rem = encodeVarInt(bodyLen);
  const out = new Uint8Array(new ArrayBuffer(1 + rem.length + bodyLen));
  let o = 0;
  out[o++] = 0x10;
  for (const b of rem) out[o++] = b;
  out.set(proto, o);
  o += proto.length;
  out[o++] = 0x04; // MQTT 3.1.1
  out[o++] = 0x02; // Clean session
  out[o++] = (keepAliveSec >> 8) & 0xff;
  out[o++] = keepAliveSec & 0xff;
  out.set(cid, o);
  return out;
}

export function encodeMqttSubscribe(packetId: number, topic: string): Uint8Array<ArrayBuffer> {
  const tf = encodeUtf8Field(topic);
  const bodyLen = 2 + tf.length + 1;
  const rem = encodeVarInt(bodyLen);
  const out = new Uint8Array(new ArrayBuffer(1 + rem.length + bodyLen));
  let o = 0;
  out[o++] = 0x82;
  for (const b of rem) out[o++] = b;
  out[o++] = (packetId >> 8) & 0xff;
  out[o++] = packetId & 0xff;
  out.set(tf, o);
  o += tf.length;
  out[o] = 0x00; // QoS 0
  return out;
}

export function encodeMqttPublish(topic: string, payloadBytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const tf = encodeUtf8Field(topic);
  const bodyLen = tf.length + payloadBytes.length;
  const rem = encodeVarInt(bodyLen);
  const out = new Uint8Array(new ArrayBuffer(1 + rem.length + bodyLen));
  let o = 0;
  out[o++] = 0x30; // PUBLISH QoS 0
  for (const b of rem) out[o++] = b;
  out.set(tf, o);
  o += tf.length;
  out.set(payloadBytes, o);
  return out;
}

export function encodeMqttPingreq(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(2));
  out[0] = 0xc0;
  out[1] = 0x00;
  return out;
}

export function encodeMqttDisconnect(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(2));
  out[0] = 0xe0;
  out[1] = 0x00;
  return out;
}

export class MqttStreamParser {
  private buf = new Uint8Array(0);

  push(chunk: Uint8Array): Array<{ type: number; byte0: number; body: Uint8Array }> {
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf, 0);
    merged.set(chunk, this.buf.length);
    this.buf = merged;

    const packets: Array<{ type: number; byte0: number; body: Uint8Array }> = [];
    let offset = 0;
    while (offset + 2 <= this.buf.length) {
      const byte0 = this.buf[offset];
      let mult = 1;
      let remLen = 0;
      let lenBytes = 0;
      let completeVarInt = false;
      for (let i = 1; i <= 4; i++) {
        if (offset + i >= this.buf.length) break;
        const enc = this.buf[offset + i];
        remLen += (enc & 0x7f) * mult;
        lenBytes = i;
        if ((enc & 0x80) === 0) {
          completeVarInt = true;
          break;
        }
        mult *= 128;
      }
      if (!completeVarInt) break;
      const headerLen = 1 + lenBytes;
      if (offset + headerLen + remLen > this.buf.length) break;
      const body = this.buf.slice(offset + headerLen, offset + headerLen + remLen);
      packets.push({ type: (byte0 >> 4) & 0x0f, byte0, body });
      offset += headerLen + remLen;
    }
    if (offset > 0) {
      this.buf = this.buf.slice(offset);
    }
    return packets;
  }

  reset(): void {
    this.buf = new Uint8Array(0);
  }
}

export function decodeMqttPublishBody(byte0: number, body: Uint8Array): { topic: string; payloadText: string } | null {
  if (body.length < 2) return null;
  const topicLen = (body[0] << 8) | body[1];
  let idx = 2 + topicLen;
  if (idx > body.length) return null;
  const topic = textDecoder.decode(body.slice(2, idx));
  const qos = (byte0 >> 1) & 0x03;
  if (qos > 0) {
    if (idx + 2 > body.length) return null;
    idx += 2;
  }
  const payloadText = textDecoder.decode(body.slice(idx));
  return { topic, payloadText };
}

type CrossplayBrokerMsg =
  | { t: 'hello'; from: string }
  | { t: 'bye'; from: string }
  | {
      t: 'sig';
      from: string;
      to: string;
      sig:
        | { type: 'offer' | 'answer'; sdp: string }
        | { type: 'ice'; candidate: RTCIceCandidateInit };
    }
  | { t: 'env'; from: string; env: CoopPacketEnvelope };

interface PeerRtcEntry {
  pc: RTCPeerConnection;
  reliable: RTCDataChannel | null;
  fast: RTCDataChannel | null;
  pendingIce: RTCIceCandidateInit[];
  makingOffer: boolean;
  lastInitMs: number;
}

/**
 * Automatic zero-config cross-device multiplayer transport (Mobile <-> Desktop):
 * - Opens a lightweight MQTT-over-WSS signaling & fallback channel when inside a Party room
 * - Automatically negotiates direct peer-to-peer WebRTC DataChannels by Room Code / Invite Link
 * - Seamlessly falls back to WSS relay if cellular CGNAT blocks direct UDP hole-punching
 */
export class AutoCrossplayTransport implements CoopTransport {
  readonly kind = 'webrtc' as const;
  private readonly brokerUrls: string[];
  private brokerIdx = 0;

  private ws: WebSocket | null = null;
  private parser = new MqttStreamParser();
  private handlers = new Set<CoopPacketHandler>();
  private statusListeners = new Set<(s: CoopNetworkStatus) => void>();

  private activeRoom = '';
  private activePeerId = '';
  private suppressed = false;
  private closed = false;

  private brokerConnected = false;
  private brokerConnecting = false;
  private packetIdSeq = 1;
  private reconnectDelayMs = 700;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connackTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private helloTimer: ReturnType<typeof setInterval> | null = null;

  private peers = new Map<string, PeerRtcEntry>();
  private knownRoomPeers = new Map<string, number>();
  private pendingOutgoing: CoopPacketEnvelope[] = [];
  private lastHelloReplyMs = new Map<string, number>();
  private lastFastRelayMs = 0;

  constructor(brokerUrls?: string[]) {
    this.brokerUrls = brokerUrls && brokerUrls.length > 0 ? brokerUrls : resolveCrossplayBrokerUrls();
  }

  private emitStatus(): void {
    const s = this.getNetworkStatus();
    for (const cb of this.statusListeners) cb(s);
  }

  setSuppressed(suppressed: boolean): void {
    if (this.suppressed === suppressed) return;
    this.suppressed = suppressed;
    if (suppressed) {
      this.teardownSocket(false);
      this.teardownAllPeers();
      this.emitStatus();
    } else if (this.activeRoom && this.activePeerId && !this.closed) {
      this.connectBroker();
    }
  }

  getConnectedPeerCount(): number {
    let n = 0;
    for (const p of this.peers.values()) {
      if (p.reliable?.readyState === 'open' || p.fast?.readyState === 'open') n += 1;
    }
    return n;
  }

  getNetworkStatus(): CoopNetworkStatus {
    const rtcPeers = this.getConnectedPeerCount();
    const activeUrl = this.brokerUrls[this.brokerIdx] ?? null;
    if (this.suppressed) {
      return {
        mode: 'local_p2p',
        wsUrl: null,
        wsConnected: false,
        webrtcPeers: rtcPeers,
        label: 'DEDICATED RELAY ACTIVE',
      };
    }
    if (rtcPeers > 0) {
      return {
        mode: 'online_ws',
        wsUrl: activeUrl,
        wsConnected: this.brokerConnected,
        webrtcPeers: rtcPeers,
        label: `CROSSPLAY P2P (${rtcPeers})`,
      };
    }
    if (this.brokerConnected) {
      return {
        mode: 'online_ws',
        wsUrl: activeUrl,
        wsConnected: true,
        webrtcPeers: 0,
        label: 'CROSSPLAY READY',
      };
    }
    if (this.brokerConnecting && this.activeRoom) {
      return {
        mode: 'connecting_ws',
        wsUrl: activeUrl,
        wsConnected: false,
        webrtcPeers: 0,
        label: 'CONNECTING CROSSPLAY...',
      };
    }
    return {
      mode: 'local_p2p',
      wsUrl: activeUrl,
      wsConnected: false,
      webrtcPeers: 0,
      label: 'SAME-BROWSER / P2P',
    };
  }

  onStatusChange(cb: (status: CoopNetworkStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.getNetworkStatus());
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  setActiveRoom(roomCode: string, peerId: string): void {
    const cleanRoom = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const cleanPeer = peerId.trim().slice(0, 64);
    if (this.activeRoom === cleanRoom && this.activePeerId === cleanPeer) {
      if (cleanRoom && !this.suppressed && !this.brokerConnected && !this.brokerConnecting) {
        this.connectBroker();
      }
      return;
    }

    if (this.activeRoom && this.brokerConnected && this.activePeerId) {
      this.publishBrokerMsg(this.activeRoom, { t: 'bye', from: this.activePeerId });
    }
    this.teardownAllPeers();
    this.knownRoomPeers.clear();
    this.lastHelloReplyMs.clear();
    this.pendingOutgoing = [];

    this.activeRoom = cleanRoom;
    this.activePeerId = cleanPeer;

    if (!cleanRoom || !cleanPeer) {
      this.teardownSocket(true);
      this.emitStatus();
      return;
    }

    if (!this.suppressed) {
      this.teardownSocket(false);
      this.reconnectDelayMs = 700;
      this.connectBroker();
    }
  }

  private topicForRoom(room: string): string {
    return `br100/v1/rooms/${room}`;
  }

  private connectBroker(): void {
    if (this.closed || this.suppressed || !this.activeRoom || !this.activePeerId) return;
    if (typeof WebSocket === 'undefined' || this.brokerUrls.length === 0) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

    const url = this.brokerUrls[this.brokerIdx % this.brokerUrls.length];
    this.brokerConnecting = true;
    this.emitStatus();

    try {
      const sock = new WebSocket(url, ['mqtt']);
      sock.binaryType = 'arraybuffer';
      this.ws = sock;
      this.parser.reset();

      if (this.connackTimer) clearTimeout(this.connackTimer);
      this.connackTimer = setTimeout(() => {
        if (this.ws === sock && !this.brokerConnected) {
          try {
            sock.close();
          } catch {
            // ignore
          }
        }
      }, 3200);

      sock.onopen = () => {
        if (this.closed || this.ws !== sock) {
          try {
            sock.close();
          } catch {
            // ignore
          }
          return;
        }
        const shortPeer = this.activePeerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
        const clientId = `br_${shortPeer}_${Math.random().toString(36).slice(2, 7)}`;
        try {
          sock.send(encodeMqttConnect(clientId, 25));
        } catch {
          // ignore
        }
      };

      sock.onmessage = (ev) => {
        if (this.closed || this.ws !== sock) return;
        const raw = ev.data;
        if (!(raw instanceof ArrayBuffer)) return;
        const pkts = this.parser.push(new Uint8Array(raw));
        for (const pkt of pkts) {
          if (pkt.type === 2) {
            // CONNACK
            if (this.connackTimer) {
              clearTimeout(this.connackTimer);
              this.connackTimer = null;
            }
            const returnCode = pkt.body.length >= 2 ? pkt.body[1] : 1;
            if (returnCode !== 0) {
              sock.close();
              return;
            }
            this.brokerConnected = true;
            this.brokerConnecting = false;
            this.reconnectDelayMs = 700;
            this.subscribeRoom();
            this.startKeepalive();
            this.emitStatus();
          } else if (pkt.type === 3) {
            // PUBLISH
            const decoded = decodeMqttPublishBody(pkt.byte0, pkt.body);
            if (!decoded || !this.activeRoom) continue;
            if (decoded.topic !== this.topicForRoom(this.activeRoom)) continue;
            this.handleBrokerPayload(decoded.payloadText);
          }
        }
      };

      const onDrop = () => {
        if (this.ws !== sock) return;
        this.ws = null;
        if (this.connackTimer) {
          clearTimeout(this.connackTimer);
          this.connackTimer = null;
        }
        this.stopKeepalive();
        const wasConnected = this.brokerConnected;
        this.brokerConnected = false;
        this.brokerConnecting = false;
        if (!wasConnected) {
          this.brokerIdx = (this.brokerIdx + 1) % this.brokerUrls.length;
        }
        this.emitStatus();
        if (!this.closed && !this.suppressed && this.activeRoom) {
          this.scheduleReconnect();
        }
      };

      sock.onclose = onDrop;
      sock.onerror = onDrop;
    } catch {
      this.brokerConnected = false;
      this.brokerConnecting = false;
      this.brokerIdx = (this.brokerIdx + 1) % this.brokerUrls.length;
      this.emitStatus();
      this.scheduleReconnect();
    }
  }

  private subscribeRoom(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.activeRoom) return;
    const pid = (this.packetIdSeq++ & 0xffff) || 1;
    try {
      this.ws.send(encodeMqttSubscribe(pid, this.topicForRoom(this.activeRoom)));
      this.publishBrokerMsg(this.activeRoom, { t: 'hello', from: this.activePeerId });
      if (this.pendingOutgoing.length > 0) {
        const flushed = this.pendingOutgoing.splice(0, this.pendingOutgoing.length);
        for (const env of flushed) {
          this.publishBrokerMsg(this.activeRoom, { t: 'env', from: this.activePeerId, env });
        }
      }
    } catch {
      // ignore
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.suppressed || !this.activeRoom || this.reconnectTimer) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(5000, Math.round(this.reconnectDelayMs * 1.55));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectBroker();
    }, delay);
  }

  private startKeepalive(): void {
    this.stopKeepalive();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(encodeMqttPingreq());
        } catch {
          // ignore
        }
      }
    }, 18000);
    this.helloTimer = setInterval(() => {
      if (!this.brokerConnected || !this.activeRoom || !this.activePeerId) return;
      const now = Date.now();
      for (const [pid, ts] of this.knownRoomPeers.entries()) {
        if (now - ts > 24000) this.knownRoomPeers.delete(pid);
      }
      if (this.knownRoomPeers.size === 0 || !this.allKnownPeersRtcOpen()) {
        this.publishBrokerMsg(this.activeRoom, { t: 'hello', from: this.activePeerId });
      }
    }, 2600);
  }

  private stopKeepalive(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.helloTimer) {
      clearInterval(this.helloTimer);
      this.helloTimer = null;
    }
  }

  private teardownSocket(sendDisconnect: boolean): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connackTimer) {
      clearTimeout(this.connackTimer);
      this.connackTimer = null;
    }
    this.stopKeepalive();
    this.brokerConnected = false;
    this.brokerConnecting = false;
    const sock = this.ws;
    this.ws = null;
    if (sock) {
      if (sendDisconnect && sock.readyState === WebSocket.OPEN) {
        try {
          sock.send(encodeMqttDisconnect());
        } catch {
          // ignore
        }
      }
      try {
        sock.close();
      } catch {
        // ignore
      }
    }
  }

  private publishBrokerMsg(room: string, msg: CrossplayBrokerMsg): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.brokerConnected) return false;
    try {
      const payloadBytes = textEncoder.encode(JSON.stringify(msg));
      this.ws.send(encodeMqttPublish(this.topicForRoom(room), payloadBytes));
      return true;
    } catch {
      return false;
    }
  }

  private handleBrokerPayload(raw: string): void {
    let msg: CrossplayBrokerMsg;
    try {
      msg = JSON.parse(raw) as CrossplayBrokerMsg;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || !msg.from || msg.from === this.activePeerId) return;

    this.knownRoomPeers.set(msg.from, Date.now());

    if (msg.t === 'bye') {
      this.knownRoomPeers.delete(msg.from);
      this.closePeer(msg.from);
      return;
    }

    if (msg.t === 'hello') {
      const now = Date.now();
      const lastRep = this.lastHelloReplyMs.get(msg.from) ?? 0;
      if (now - lastRep > 1400) {
        this.lastHelloReplyMs.set(msg.from, now);
        this.publishBrokerMsg(this.activeRoom, { t: 'hello', from: this.activePeerId });
      }
      if (typeof RTCPeerConnection !== 'undefined' && this.activePeerId.localeCompare(msg.from) < 0) {
        const existing = this.peers.get(msg.from);
        const alreadyLive =
          existing &&
          (existing.pc.connectionState === 'connected' ||
            existing.pc.connectionState === 'connecting' ||
            now - existing.lastInitMs < 4500);
        if (!alreadyLive) {
          void this.initiateRtcOffer(msg.from);
        }
      }
      return;
    }

    if (msg.t === 'sig') {
      if (msg.to !== this.activePeerId) return;
      void this.handleRtcSignal(msg.from, msg.sig);
      return;
    }

    if (msg.t === 'env' && msg.env && msg.env.roomCode === this.activeRoom && msg.env.senderId) {
      for (const h of this.handlers) h(msg.env);
    }
  }

  private createPeerEntry(remoteId: string): PeerRtcEntry {
    this.closePeer(remoteId);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const entry: PeerRtcEntry = {
      pc,
      reliable: null,
      fast: null,
      pendingIce: [],
      makingOffer: false,
      lastInitMs: Date.now(),
    };
    this.peers.set(remoteId, entry);

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.activeRoom && this.brokerConnected) {
        this.publishBrokerMsg(this.activeRoom, {
          t: 'sig',
          from: this.activePeerId,
          to: remoteId,
          sig: { type: 'ice', candidate: ev.candidate.toJSON() },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed') {
        if (this.peers.get(remoteId) === entry) {
          this.peers.delete(remoteId);
        }
      }
      this.emitStatus();
    };

    pc.ondatachannel = (ev) => {
      if (ev.channel.label === 'fast') entry.fast = ev.channel;
      else entry.reliable = ev.channel;
      this.wireDataChannel(ev.channel);
    };

    return entry;
  }

  private wireDataChannel(ch: RTCDataChannel): void {
    ch.onopen = () => this.emitStatus();
    ch.onclose = () => this.emitStatus();
    ch.onmessage = (ev) => {
      try {
        const env = JSON.parse(String(ev.data)) as CoopPacketEnvelope;
        if (env && env.roomCode === this.activeRoom && env.senderId) {
          this.knownRoomPeers.set(env.senderId, Date.now());
          for (const h of this.handlers) h(env);
        }
      } catch {
        // ignore invalid packet
      }
    };
  }

  private async initiateRtcOffer(remoteId: string): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined' || !this.activeRoom) return;
    const entry = this.createPeerEntry(remoteId);
    entry.makingOffer = true;
    try {
      const reliable = entry.pc.createDataChannel('reliable', { ordered: true });
      const fast = entry.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
      entry.reliable = reliable;
      entry.fast = fast;
      this.wireDataChannel(reliable);
      this.wireDataChannel(fast);

      const offer = await entry.pc.createOffer();
      await entry.pc.setLocalDescription(offer);
      if (this.peers.get(remoteId) !== entry || !this.activeRoom) return;
      this.publishBrokerMsg(this.activeRoom, {
        t: 'sig',
        from: this.activePeerId,
        to: remoteId,
        sig: { type: 'offer', sdp: entry.pc.localDescription?.sdp ?? offer.sdp ?? '' },
      });
    } catch {
      this.closePeer(remoteId);
    } finally {
      entry.makingOffer = false;
    }
  }

  private async handleRtcSignal(
    remoteId: string,
    sig:
      | { type: 'offer' | 'answer'; sdp: string }
      | { type: 'ice'; candidate: RTCIceCandidateInit },
  ): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined' || !this.activeRoom) return;
    try {
      if (sig.type === 'offer') {
        const entry = this.createPeerEntry(remoteId);
        await entry.pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
        for (const cand of entry.pendingIce.splice(0)) {
          await entry.pc.addIceCandidate(cand);
        }
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        if (this.peers.get(remoteId) !== entry || !this.activeRoom) return;
        this.publishBrokerMsg(this.activeRoom, {
          t: 'sig',
          from: this.activePeerId,
          to: remoteId,
          sig: { type: 'answer', sdp: entry.pc.localDescription?.sdp ?? answer.sdp ?? '' },
        });
      } else if (sig.type === 'answer') {
        const entry = this.peers.get(remoteId);
        if (!entry || entry.pc.signalingState !== 'have-local-offer') return;
        await entry.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
        for (const cand of entry.pendingIce.splice(0)) {
          await entry.pc.addIceCandidate(cand);
        }
      } else if (sig.type === 'ice') {
        const entry = this.peers.get(remoteId);
        if (!entry) return;
        if (entry.pc.remoteDescription) {
          await entry.pc.addIceCandidate(sig.candidate);
        } else {
          entry.pendingIce.push(sig.candidate);
        }
      }
    } catch {
      // ignore transient ICE/SDP races
    }
  }

  private isPeerRtcOpen(peerId: string): boolean {
    const p = this.peers.get(peerId);
    if (!p) return false;
    return p.reliable?.readyState === 'open' || p.fast?.readyState === 'open';
  }

  private allKnownPeersRtcOpen(): boolean {
    if (this.knownRoomPeers.size === 0) return false;
    for (const id of this.knownRoomPeers.keys()) {
      if (!this.isPeerRtcOpen(id)) return false;
    }
    return true;
  }

  private closePeer(peerId: string): void {
    const p = this.peers.get(peerId);
    if (!p) return;
    this.peers.delete(peerId);
    try {
      p.fast?.close();
    } catch {
      // ignore
    }
    try {
      p.reliable?.close();
    } catch {
      // ignore
    }
    try {
      p.pc.close();
    } catch {
      // ignore
    }
  }

  private teardownAllPeers(): void {
    for (const id of Array.from(this.peers.keys())) {
      this.closePeer(id);
    }
  }

  send(env: CoopPacketEnvelope): void {
    if (this.closed || this.suppressed || !this.activeRoom || env.roomCode !== this.activeRoom) return;

    let deliveredDirect = false;
    if (env.targetId) {
      const targetEntry = this.peers.get(env.targetId);
      const ch = env.channel === 'fast' && targetEntry?.fast?.readyState === 'open'
        ? targetEntry.fast
        : targetEntry?.reliable;
      if (ch && ch.readyState === 'open') {
        try {
          ch.send(JSON.stringify(env));
          deliveredDirect = true;
        } catch {
          // fallback below
        }
      }
    } else {
      const raw = JSON.stringify(env);
      let anyOpen = false;
      for (const p of this.peers.values()) {
        const ch = env.channel === 'fast' && p.fast?.readyState === 'open' ? p.fast : p.reliable;
        if (ch && ch.readyState === 'open') {
          try {
            ch.send(raw);
            anyOpen = true;
          } catch {
            // ignore
          }
        }
      }
      deliveredDirect = anyOpen && this.allKnownPeersRtcOpen();
    }

    if (deliveredDirect) return;

    // Seamless fallback via WSS MQTT broker while WebRTC opens OR behind strict symmetric mobile CGNAT
    if (env.channel === 'fast') {
      const now = Date.now();
      if (now - this.lastFastRelayMs < 80) return;
      this.lastFastRelayMs = now;
    }

    if (this.brokerConnected) {
      this.publishBrokerMsg(this.activeRoom, { t: 'env', from: this.activePeerId, env });
    } else if (env.channel === 'reliable') {
      this.pendingOutgoing.push(env);
      if (this.pendingOutgoing.length > 48) {
        this.pendingOutgoing.shift();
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
    if (this.activeRoom && this.brokerConnected && this.activePeerId) {
      this.publishBrokerMsg(this.activeRoom, { t: 'bye', from: this.activePeerId });
    }
    this.teardownSocket(true);
    this.teardownAllPeers();
    this.knownRoomPeers.clear();
    this.handlers.clear();
    this.statusListeners.clear();
  }
}
