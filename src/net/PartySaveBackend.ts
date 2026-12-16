import type { GamePlayMode, LevelCheckpointState, SaveSlotRecord } from '../types';
import { resolveDefaultCoopRelayUrl, type CoopTransport } from './CoopTransport';

export interface AuthoritativePartySaveRecord {
  saveId: string;
  partyCode?: string;
  title: string;
  levelId: number;
  levelSeed: number;
  playMode: GamePlayMode;
  elapsedSec: number;
  checkpoint?: LevelCheckpointState | null;
  updatedAt: number;
}

export function resolvePartySaveApiUrl(): string | null {
  const wsUrl = resolveDefaultCoopRelayUrl();
  if (wsUrl) {
    try {
      const httpUrl = wsUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
      const parsed = new URL(httpUrl);
      parsed.pathname = '/api/party-save';
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    } catch {
      // fall through
    }
  }
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, host, hostname } = window.location;
    if ((protocol === 'http:' || protocol === 'https:') && host) {
      const isStaticPortal =
        /(?:^|\.)crazygames\.(?:com|io|dev)$/i.test(hostname) ||
        /(?:^|\.)crazygamescdn\.com$/i.test(hostname) ||
        /(?:^|\.)1001juegos\.com$/i.test(hostname);
      if (!isStaticPortal) {
        return `${protocol}//${host}/api/party-save`;
      }
    }
  }
  return null;
}

export function buildPartyRecordFromSlot(slot: SaveSlotRecord): AuthoritativePartySaveRecord {
  return {
    saveId: slot.slotId,
    partyCode: slot.partyRoomCode,
    title: slot.slotName,
    levelId: slot.saveData.currentLevel,
    levelSeed: slot.checkpoint?.levelSeed ?? 42,
    playMode: slot.saveData.playMode,
    elapsedSec: 0,
    checkpoint: slot.checkpoint ? { ...slot.checkpoint } : null,
    updatedAt: slot.lastPlayedAt || Date.now(),
  };
}

export async function saveAuthoritativePartyState(
  record: AuthoritativePartySaveRecord,
  transport?: CoopTransport | null,
): Promise<{ ok: boolean; updatedAt: number }> {
  const payload = {
    ...record,
    updatedAt: record.updatedAt || Date.now(),
  };

  let wsSent = false;
  if (transport?.sendControl) {
    wsSent = transport.sendControl({
      type: 'save_party_state',
      saveId: payload.saveId,
      record: payload,
    });
  }

  const apiUrl = resolvePartySaveApiUrl();
  if (apiUrl && typeof fetch === 'function') {
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ saveId: payload.saveId, record: payload }),
      });
      if (res.ok) {
        const json = (await res.json()) as { ok?: boolean; record?: { updatedAt?: number } };
        return {
          ok: Boolean(json?.ok),
          updatedAt: json?.record?.updatedAt ?? payload.updatedAt,
        };
      }
    } catch {
      // network/relay may be unavailable in offline single-browser mode
    }
  }

  return { ok: wsSent, updatedAt: payload.updatedAt };
}

export async function loadAuthoritativePartyState(
  saveId: string,
  partyCode?: string,
  transport?: CoopTransport | null,
): Promise<AuthoritativePartySaveRecord | null> {
  if (transport?.sendControl && transport?.onControlMessage) {
    const reqId = `ps_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const wsRec = await new Promise<AuthoritativePartySaveRecord | null>((resolve) => {
      let settled = false;
      const done = (val: AuthoritativePartySaveRecord | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsub();
        resolve(val);
      };
      const timer = setTimeout(() => done(null), 1400);
      const unsub = transport.onControlMessage!((msg) => {
        if (msg.type === 'party_save_data' && (msg.reqId === reqId || msg.saveId === saveId)) {
          done(msg.found && msg.record ? (msg.record as AuthoritativePartySaveRecord) : null);
        }
      });
      const ok = transport.sendControl!({
        type: 'load_party_state',
        reqId,
        saveId,
        partyCode: partyCode || '',
      });
      if (!ok) done(null);
    });
    if (wsRec) return wsRec;
  }

  const apiUrl = resolvePartySaveApiUrl();
  if (apiUrl && typeof fetch === 'function') {
    try {
      const u = new URL(apiUrl);
      if (saveId) u.searchParams.set('saveId', saveId);
      if (partyCode) u.searchParams.set('partyCode', partyCode);
      const res = await fetch(u.toString(), { method: 'GET' });
      if (res.ok) {
        const json = (await res.json()) as { found?: boolean; record?: AuthoritativePartySaveRecord | null };
        if (json?.found && json.record) {
          return json.record;
        }
      }
    } catch {
      // offline/unreachable relay fallback
    }
  }
  return null;
}
