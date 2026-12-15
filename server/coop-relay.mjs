import http from 'node:http';
import crypto from 'node:crypto';

const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 256 * 1024;
const MAX_ROOM_SOCKETS = 8; // Allows host (4 max) to inspect and return explicit ROOM_FULL to 5th+ joiners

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

export function attachCoopRelayToHttpServer(server, wsPath = '/coop-ws') {
  /** @type {Map<string, Map<string, { peerId: string; roomCode: string; socket: import('node:net').Socket; closed: boolean; joined: boolean }>>} */
  const rooms = new Map();
  const allClients = new Set();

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

  server.on('upgrade', onUpgrade);

  return {
    getStats() {
      return {
        rooms: rooms.size,
        clients: allClients.size,
      };
    },
    close() {
      server.off('upgrade', onUpgrade);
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
