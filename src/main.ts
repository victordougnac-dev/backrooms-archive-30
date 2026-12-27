import './style.css';
import { crazyGames } from './crazygames.ts';
import { GameEngine } from './game/GameEngine.ts';
import {
  loadSaveData,
  loadSettings,
  loadSoloSaveSlots,
  migrateLocalToSdkData,
  upsertSaveSlot,
  writeSaveData,
} from './storage.ts';
import { GameUI } from './ui/GameUI.ts';

function bootstrap(): void {
  crazyGames.loadingStart();
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;

  const settings = loadSettings();
  const save = loadSaveData();

  let ui: GameUI | null = null;

  const engine = new GameEngine(canvas, settings, save, {
    onHudUpdate: (hud) => ui?.updateHud(hud),
    onLoreCollected: (title, text) => ui?.showLorePopup(title, text),
    onLevelComplete: (completedId, elapsed) => ui?.showLevelComplete(completedId, elapsed),
    onVictoryTriggered: (elapsedRunSec) => ui?.showVictory('cinematic', elapsedRunSec),
    onPlayerDeath: (levelId, killerKind) => ui?.showDeath(levelId, killerKind),
    onPauseRequested: () => ui?.showPause(),
    onPartyResumedRequested: () => ui?.handlePartyResumed(),
    onHudWalkthroughStart: () => ui?.startPostFallWalkthrough(),
    onNotification: (msg) => ui?.showNotification(msg),
    onSaveChanged: () => {
      if (ui) {
        ui.persistActiveSave();
      } else {
        writeSaveData(save);
        if (!engine.getCoopState().active) {
          try {
            crazyGames.setDataItem('backrooms_archive_100_solo_v3', JSON.stringify(save));
          } catch {
            // ignore
          }
        }
      }
      const cleared = save.completedLevels.filter((id) => id >= 0 && id <= 30).length;
      crazyGames.reportGameCompletedPercentage(Math.round((cleared / 31) * 100));
    },
    onCoopStateChanged: () => ui?.refreshCoopState(),
    onCoopTransitionSync: (state) => ui?.handleCoopTransitionSync(state),
    onReturnToLobbyRequested: () => ui?.handleReturnToLobby(),
  });

  ui = new GameUI(uiRoot, engine, settings, save);

  const flushBeforeExit = () => {
    ui?.persistActiveSave();
  };
  window.addEventListener('beforeunload', flushBeforeExit);
  window.addEventListener('pagehide', flushBeforeExit);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushBeforeExit();
  });

  crazyGames.onJoinRoom((inviteParams) => {
    ui?.handlePlatformJoinRoom(inviteParams);
  });

  const applyAuthenticatedProfile = () => {
    const cgUser = crazyGames.getUsername();
    if (cgUser && (!save.playerName || save.playerName === 'Operative')) {
      save.playerName = cgUser.slice(0, 18);
      writeSaveData(save);
    }
    if (engine.getCoopState().active) {
      engine.setCoopProfile(save.playerName ?? 'Operative', save.suitColor ?? 'yellow');
    }
  };

  crazyGames.onAuthChange(() => {
    const { hasCloudData } = migrateLocalToSdkData();
    if (hasCloudData) {
      ui?.syncCloudState(loadSettings(), loadSaveData());
    }
    applyAuthenticatedProfile();
    ui?.refreshPlatformDeviceState();
  });

  void crazyGames.init().then(() => {
    const { hasCloudData } = migrateLocalToSdkData();
    if (hasCloudData) {
      ui?.syncCloudState(loadSettings(), loadSaveData());
    }
    ui?.refreshPlatformDeviceState();
    applyAuthenticatedProfile();
    void crazyGames.hasAdblock();

    // Personal CrazyGames Data Module restores only personal Solo progression (never overwrites Party saves)
    const soloCloudRaw =
      crazyGames.getDataItem('backrooms_archive_100_solo_v3') ??
      crazyGames.getDataItem('backrooms_archive_100_save_v1');
    if (soloCloudRaw && !crazyGames.getInviteRoomCode()) {
      try {
        const parsed = JSON.parse(soloCloudRaw) as Partial<typeof save> & { soloSlots?: unknown[] };
        if (typeof parsed.highestUnlocked === 'number' && parsed.highestUnlocked > save.highestUnlocked) {
          save.highestUnlocked = parsed.highestUnlocked;
        }
        if (Array.isArray(parsed.completedLevels)) {
          for (const id of parsed.completedLevels) {
            if (!save.completedLevels.includes(id)) save.completedLevels.push(id);
          }
        }
        if (Array.isArray(parsed.soloSlots) && loadSoloSaveSlots().length === 0) {
          for (const rec of parsed.soloSlots) {
            if (rec && typeof rec === 'object' && typeof (rec as { slotId?: unknown }).slotId === 'string') {
              upsertSaveSlot(rec as never);
            }
          }
        }
        writeSaveData(save);
      } catch {
        // ignore malformed cloud data
      }
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        crazyGames.loadingStop();
        const inviteRoom = crazyGames.getInviteRoomCode();
        if (inviteRoom) {
          void ui?.handleInviteLaunch(inviteRoom);
        } else if (crazyGames.isInstantMultiplayer()) {
          ui?.launchInstantMultiplayerLobby();
        }
      });
    });
  });
}

bootstrap();
