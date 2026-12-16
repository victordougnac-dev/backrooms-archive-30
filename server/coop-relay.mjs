import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 256 * 1024;
const MAX_ROOM_SOCKETS = 8; // Allows host (4 max) to inspect and return explicit ROOM_FULL to 5th+ joiners
const DEFAULT_PARTY_SAVES_PATH = process.env.PARTY_SAVES_PATH || path.resolve(process.cwd(), '.party-saves.json');

function loadPartySavesFromDisk(filePath) {
  const map = new Map();
  try {
    if (!fs.existsSync(filePath)) return map;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (k && v && typeof v === 'object') {
          map.set(k, v);
        }
      }
    }
  } catch {
    // ignore corrupt/unreadable save file at startup
  }
  return map;
}

function persistPartySavesToDisk(filePath, map) {
  try {
    const obj = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch {
    // ignore read-only fs errors in restricted sandboxes
  }
}

function sanitizePartySaveId(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
}

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendJson(client, obj) {
  if (!client || client.closed || client.socket.destroyed) return;
  try {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    client.socket.write(encodeWsFrame(0x1, payload));
  } catch {
    // ignore broken pipe; close listener cleans up
  }
}

export function attachCoopRelayToHttpServer(server, wsPath = '/coop-ws', options = {}) {
  /** @type {Map<string, Map<string, { peerId: string; roomCode: string; socket: import('node:net').Socket; closed: boolean; joined: boolean }>>} */
  const rooms = new Map();
  const allClients = new Set();
  const savesFilePath = options.partySavesPath || DEFAULT_PARTY_SAVES_PATH;
  const partySaves = loadPartySavesFromDisk(savesFilePath);

  function savePartyRecord(rawSaveId, record) {
    const saveId = sanitizePartySaveId(rawSaveId || record?.saveId);
    if (!saveId || !record || typeof record !== 'object') return null;
    const updatedAt = typeof record.updatedAt === 'number' ? record.updatedAt : Date.now();
    const clean = {
      ...record,
      saveId,
      partyCode: record.partyCode ? String(record.partyCode).trim().toUpperCase().slice(0, 8) : undefined,
      updatedAt,
    };
    partySaves.set(saveId, clean);
    persistPartySavesToDisk(savesFilePath, partySaves);
    return clean;
  }

  function findPartyRecord(rawSaveId, rawPartyCode) {
    const saveId = sanitizePartySaveId(rawSaveId);
    if (saveId && partySaves.has(saveId)) {
      return partySaves.get(saveId);
    }
    const partyCode = String(rawPartyCode || '').trim().toUpperCase().slice(0, 8);
    if (partyCode) {
      let best = null;
      for (const rec of partySaves.values()) {
        if (rec.partyCode === partyCode && (!best || (rec.updatedAt || 0) >= (best.updatedAt || 0))) {
          best = rec;
        }
      }
      return best;
    }
    return null;
  }

  function removeClient(client, notifyRoom = true) {
    if (client.closed && !client.roomCode) return;
    const prevRoom = client.roomCode;
    const prevPeer = client.peerId;
    client.roomCode = '';
    if (prevRoom && rooms.has(prevRoom)) {
      const rm = rooms.get(prevRoom);
      if (rm && rm.get(prevPeer) === client) {
        rm.delete(prevPeer);
        if (rm.size === 0) {
          rooms.delete(prevRoom);
        } else if (notifyRoom) {
          const dropEnvelope = {
            roomCode: prevRoom,
            senderId: prevPeer,
            channel: 'reliable',
            payload: { kind: 'peer_leave', reason: 'timeout' },
          };
          for (const peer of rm.values()) {
            sendJson(peer, { type: 'envelope', env: dropEnvelope });
          }
        }
      }
    }
  }

  function handleMessage(client, rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'ping') {
      sendJson(client, { type: 'pong', ts: Date.now() });
      return;
    }

    if (msg.type === 'join_channel') {
      const roomCode = String(msg.roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const peerId = String(msg.peerId || '').trim().slice(0, 64);
      if (!peerId) return;

      if (client.roomCode && (client.roomCode !== roomCode || client.peerId !== peerId)) {
        removeClient(client, true);
      }
      client.peerId = peerId;
      if (!roomCode) {
        sendJson(client, { type: 'channel_left' });
        return;
      }

      let rm = rooms.get(roomCode);
      if (!rm) {
        rm = new Map();
        rooms.set(roomCode, rm);
      }
      if (!rm.has(peerId) && rm.size >= MAX_ROOM_SOCKETS) {
        sendJson(client, { type: 'relay_error', reason: 'ROOM_FULL', roomCode });
        return;
      }

      const prev = rm.get(peerId);
      if (prev && prev !== client) {
        prev.roomCode = '';
        try { prev.socket.end(); } catch { /* ignore */ }
      }
      client.roomCode = roomCode;
      client.joined = true;
      rm.set(peerId, client);
      sendJson(client, { type: 'channel_joined', roomCode, peerCount: rm.size });
      return;
    }

    if (msg.type === 'leave_channel') {
      removeClient(client, Boolean(msg.notify));
      return;
    }

    if (msg.type === 'save_party_state') {
      const saved = savePartyRecord(msg.saveId, msg.record);
      sendJson(client, {
        type: 'party_save_ack',
        saveId: saved ? saved.saveId : sanitizePartySaveId(msg.saveId),
        ok: Boolean(saved),
        updatedAt: saved?.updatedAt ?? Date.now(),
      });
      return;
    }

    if (msg.type === 'load_party_state') {
      const rec = findPartyRecord(msg.saveId, msg.partyCode);
      sendJson(client, {
        type: 'party_save_data',
        reqId: msg.reqId || '',
        saveId: sanitizePartySaveId(msg.saveId) || (rec ? rec.saveId : ''),
        found: Boolean(rec),
        record: rec ?? null,
      });
      return;
    }

    if (msg.type === 'envelope' && msg.env && typeof msg.env === 'object') {
      const env = msg.env;
      const roomCode = String(env.roomCode || client.roomCode || '').trim().toUpperCase();
      if (!roomCode) return;
      const rm = rooms.get(roomCode);
      if (!rm) return;

      if (env.targetId) {
        const target = rm.get(String(env.targetId));
        if (target && target !== client) {
          sendJson(target, { type: 'envelope', env });
        }
      } else {
        for (const peer of rm.values()) {
          if (peer !== client && peer.peerId !== env.senderId) {
            sendJson(peer, { type: 'envelope', env });
          }
        }
      }
    }
  }

  const onUpgrade = (req, socket) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      if (reqUrl.pathname !== wsPath) return;

      const key = req.headers['sec-websocket-key'];
      if (!key || typeof key !== 'string') {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          '\r\n',
        ].join('\r\n'),
      );
      socket.setNoDelay?.(true);

      const client = {
        peerId: '',
        roomCode: '',
        socket,
        closed: false,
        joined: false,
      };
      allClients.add(client);

      let buf = Buffer.alloc(0);
      let fragOp = 0;
      let fragChunks = [];

      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
          const b0 = buf[0];
          const b1 = buf[1];
          const fin = Boolean(b0 & 0x80);
          const opcode = b0 & 0x0f;
          const masked = Boolean(b1 & 0x80);
          let payloadLen = b1 & 0x7f;
          let offset = 2;

          if (payloadLen === 126) {
            if (buf.length < 4) return;
            payloadLen = buf.readUInt16BE(2);
            offset = 4;
          } else if (payloadLen === 127) {
            if (buf.length < 10) return;
            const bigLen = buf.readBigUInt64BE(2);
            if (bigLen > BigInt(MAX_FRAME_BYTES)) {
              socket.destroy();
              return;
            }
            payloadLen = Number(bigLen);
            offset = 10;
          }

          if (payloadLen > MAX_FRAME_BYTES) {
            socket.destroy();
            return;
          }

          const maskLen = masked ? 4 : 0;
          if (buf.length < offset + maskLen + payloadLen) return;

          let payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + payloadLen));
          if (masked) {
            const mask = buf.subarray(offset, offset + 4);
            for (let i = 0; i < payload.length; i++) {
              payload[i] ^= mask[i & 3];
            }
          }
          buf = buf.subarray(offset + maskLen + payloadLen);

          if (opcode === 0x8) {
            client.closed = true;
            try { socket.write(encodeWsFrame(0x8, Buffer.alloc(0))); } catch { /* ignore */ }
            socket.end();
            return;
          }
          if (opcode === 0x9) {
            try { socket.write(encodeWsFrame(0xA, payload)); } catch { /* ignore */ }
            continue;
          }
          if (opcode === 0xA) continue;

          if (opcode !== 0x0) {
            fragOp = opcode;
            fragChunks = [payload];
          } else {
            fragChunks.push(payload);
          }

          if (fin) {
            const full = fragChunks.length === 1 ? fragChunks[0] : Buffer.concat(fragChunks);
            const activeOp = fragOp;
            fragChunks = [];
            fragOp = 0;
            if (activeOp === 0x1) {
              handleMessage(client, full.toString('utf8'));
            }
          }
        }
      });

      const cleanup = () => {
        if (client.closed && !allClients.has(client)) return;
        client.closed = true;
        allClients.delete(client);
        removeClient(client, true);
      };
      socket.on('close', cleanup);
      socket.on('error', cleanup);
    } catch {
      try { socket.destroy(); } catch { /* ignore */ }
    }
  };

  const onHttpRequest = (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/api/party-save') return false;

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return true;
      }

      if (req.method === 'GET') {
        const saveId = reqUrl.searchParams.get('saveId') || '';
        const partyCode = reqUrl.searchParams.get('partyCode') || '';
        const rec = findPartyRecord(saveId, partyCode);
        res.writeHead(rec ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: Boolean(rec), found: Boolean(rec), record: rec ?? null }));
        return true;
      }

      if (req.method === 'POST') {
        const chunks = [];
        let total = 0;
        req.on('data', (chunk) => {
          total += chunk.length;
          if (total <= 512 * 1024) chunks.push(chunk);
        });
        req.on('end', () => {
          if (res.writableEnded) return;
          if (total > 512 * 1024) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'PAYLOAD_TOO_LARGE' }));
            return;
          }
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const saved = savePartyRecord(body?.saveId, body?.record ?? body);
            res.writeHead(saved ? 200 : 400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: Boolean(saved), record: saved ?? null }));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'INVALID_JSON' }));
          }
        });
        return true;
      }

      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'METHOD_NOT_ALLOWED' }));
      return true;
    } catch {
      if (!res.writableEnded) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
      }
      return true;
    }
  };

  const prevRequestListeners = server.listeners('request').slice();
  server.removeAllListeners('request');
  const rootRequestHandler = (req, res) => {
    if (onHttpRequest(req, res)) return;
    for (const listener of prevRequestListeners) {
      listener.call(server, req, res);
    }
  };

  server.on('upgrade', onUpgrade);
  server.on('request', rootRequestHandler);

  return {
    getStats() {
      return {
        rooms: rooms.size,
        clients: allClients.size,
        partySaves: partySaves.size,
      };
    },
    savePartyState(saveId, record) {
      return savePartyRecord(saveId, record);
    },
    getPartyState(saveId, partyCode) {
      return findPartyRecord(saveId, partyCode);
    },
    close() {
      server.off('upgrade', onUpgrade);
      server.off('request', rootRequestHandler);
      for (const listener of prevRequestListeners) {
        server.on('request', listener);
      }
      for (const c of allClients) {
        c.closed = true;
        try { c.socket.destroy(); } catch { /* ignore */ }
      }
      allClients.clear();
      rooms.clear();
    },
  };
}

export function startStandaloneCoopRelay(port = Number(process.env.PORT || 8080), host = process.env.HOST || '0.0.0.0') {
  let relay;
  const server = http.createServer((req, res) => {
    if (res.writableEnded || (req.url && req.url.startsWith('/api/party-save'))) return;
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.url === '/health') {
      const stats = relay.getStats();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...stats }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Backrooms Archive 30 Co-op WebSocket Relay Active (/coop-ws)\n');
  });
  relay = attachCoopRelayToHttpServer(server, '/coop-ws');
  server.listen(port, host, () => {
    console.log(`[coop-relay] Listening on ws://${host}:${port}/coop-ws`);
  });
  return { server, relay };
}

const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));

if (isDirectRun) {
  startStandaloneCoopRelay();
}
