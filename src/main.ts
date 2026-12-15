import './style.css';
import { crazyGames } from './crazygames.ts';
import { GameEngine } from './game/GameEngine.ts';
import { loadSaveData, loadSettings, writeSaveData } from './storage.ts';
import { GameUI } from './ui/GameUI.ts';

function bootstrap(): void {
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
    onPlayerDeath: (levelId) => ui?.showDeath(levelId),
    onPauseRequested: () => ui?.showPause(),
    onNotification: (msg) => ui?.showNotification(msg),
    onSaveChanged: () => {
      if (ui) {
        ui.persistActiveSave();
      } else {
        writeSaveData(save);
        try {
          crazyGames.setDataItem('backrooms_archive_100_save_v1', JSON.stringify(save));
        } catch {
          // ignore
        }
      }
      const cleared = save.completedLevels.filter((id) => id >= 0 && id <= 30).length;
      crazyGames.reportGameCompletedPercentage(Math.round((cleared / 31) * 100));
    },
    onCoopStateChanged: () => ui?.refreshCoopState(),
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

  void crazyGames.init().then(() => {
    crazyGames.loadingStart();
    const cgUser = crazyGames.getUsername();
    if (cgUser && (!save.playerName || save.playerName === 'Operative')) {
      save.playerName = cgUser.slice(0, 18);
      writeSaveData(save);
    }
    const cloudRaw = crazyGames.getDataItem('backrooms_archive_100_save_v1');
    if (cloudRaw) {
      try {
        const parsed = JSON.parse(cloudRaw) as Partial<typeof save>;
        if (typeof parsed.highestUnlocked === 'number' && parsed.highestUnlocked > save.highestUnlocked) {
          save.highestUnlocked = parsed.highestUnlocked;
        }
        if (Array.isArray(parsed.completedLevels)) {
          for (const id of parsed.completedLevels) {
            if (!save.completedLevels.includes(id)) save.completedLevels.push(id);
          }
        }
        writeSaveData(save);
      } catch {
        // ignore malformed cloud data
      }
    }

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
}

bootstrap();
