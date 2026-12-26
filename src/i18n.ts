import type { HudSnapshot } from './game/GameEngine.ts';
import type { LanguageCode } from './types.ts';

export interface UiStrings {
  kickerEdition: string;
  gameTitle: string;
  heroDesc: string;
  storyStartBtn: string;
  storyStartTag: string;
  continueExpedition: string;
  playTag: string;
  testModePlayBtn: string;
  testModeTag: string;
  testRoomBtn: string;
  testHereTag: string;
  levelAtlasBtn: string;
  clearedTag: string;
  settingsBtn: string;
  configTag: string;
  controlsBtn: string;
  helpTag: string;
  difficultyProtocol: string;
  modeStoryLabel: string;
  modeTestLabel: string;
  modeDescStory: string;
  modeDescTest: string;
  survivorRecord: string;
  statCleared: string;
  statLogs: string;
  statRelics: string;
  statEscapes: string;
  languageLabel: string;
  langEn: string;
  langSv: string;
  questCornerTitle: string;
  signalOk: string;
  signalGlitch: string;
  emfNominal: string;
  emfInterference: string;
  concealed: string;
  crouching: string;
  standing: string;
  injured: string;
  criticalTrauma: string;
  winded: string;
  exhausted: string;
  breathLbl: string;
  cutsceneKicker: string;
  cutsceneSubFall: string;
  cutsceneSubCityFall: string;
  cutsceneSubRoadFreeze: string;
  cutsceneSubMemories: string;
  cutsceneSubWake: string;
  cutsceneSkip: string;
  laKicker: string;
  laMonologue: string;
  laSkipHint: string;
  disoriented: string;
  lowCell: string;
  itemAlmond: string;
  itemMedkit: string;
  itemCell: string;
  atlasKicker: string;
  atlasTitle: string;
  atlasSearchPh: string;
  unlockAllOn: string;
  unlockAllOff: string;
  backBtn: string;
  filterAll: string;
  filterOffice: string;
  filterIndustrial: string;
  filterPool: string;
  filterCrimson: string;
  filterDark: string;
  statusCleared: string;
  statusOpen: string;
  statusLocked: string;
  deployBtn: string;
  reachLevel: string;
  settingsKicker: string;
  settingsTitle: string;
  setLanguage: string;
  setSens: string;
  setFov: string;
  setVol: string;
  setQual: string;
  qualLow: string;
  qualMed: string;
  qualHigh: string;
  setVhs: string;
  setInvert: string;
  saveReturn: string;
  manualKicker: string;
  manualTitle: string;
  manualItems: string[];
  returnBtn: string;
  pausedKicker: string;
  resumeBtn: string;
  restartBtn: string;
  enterTestBtn: string;
  switchLevelBtn: string;
  quitMenuBtn: string;
  sandboxComplete: string;
  testRoomCleared: string;
  testRoomClearedBody: (sec: string) => string;
  replayTestBtn: string;
  noclipKicker: string;
  levelSurvived: (name: string) => string;
  clearTimeLbl: string;
  archiveCompletionLbl: string;
  approachingLbl: string;
  threatClassLbl: string;
  enterNextBtn: (code: string, name: string) => string;
  descendTag: string;
  signalLostKicker: string;
  tapeTerminated: string;
  deathBody: (code: string, name: string) => string;
  retryBtn: (code: string) => string;
  respawnTag: string;
  openAtlasBtn: string;
  storeArchiveBtn: string;
  victoryKicker: string;
  victoryTitle: string;
  victoryBody: string;
  finalChoiceHeading: string;
  endingABtn: string;
  endingBBtn: string;
  endingSecretBtn: (found: number, total: number) => string;
  epilogueKicker: string;
  creditsBtn: string;
  creditsTitle: string;
  creditsReplay30: string;
  creditsNewRun: string;
  creditsSelectAny: string;
  touchLight: string;
  touchUse: string;
  touchDrink: string;
  touchMenu: string;
  mapBtn: string;
}

const STRINGS: Record<LanguageCode, UiStrings> = {
  en: {
    kickerEdition: 'M.E.G. ARCHIVE TERMINAL // FOUND FOOTAGE EDITION',
    gameTitle: 'THE BACKROOMS',
    heroDesc:
      'Explore photorealistic Backrooms complexes across <strong>Level 0 – Level 30</strong>. Begin in <strong>Story Mode</strong> inside your rainy Los Angeles apartment, or roam freely as an immortal explorer with unlocked exits in <strong>Test Mode</strong>.',
    storyStartBtn: 'STORY MODE — NEW JOURNEY (RAINY L.A. PROLOGUE)',
    storyStartTag: 'STORY',
    continueExpedition: 'CONTINUE STORY',
    playTag: 'PLAY',
    testModePlayBtn: 'TEST MODE — IMMORTAL & SKIP TASKS',
    testModeTag: 'TEST',
    testRoomBtn: 'TEST ROOM — SANDBOX CHAMBER',
    testHereTag: 'SANDBOX',
    levelAtlasBtn: 'LEVEL SELECT / ATLAS (0 – 30)',
    clearedTag: 'CLEARED',
    settingsBtn: 'LANGUAGE, AUDIO & VIDEO SETTINGS',
    configTag: 'CONFIG',
    controlsBtn: 'SURVIVAL MANUAL & CONTROLS',
    helpTag: 'GUIDE',
    difficultyProtocol: 'GAME MODE (TWO MODES ONLY)',
    modeStoryLabel: 'STORY MODE<br/>True Survival',
    modeTestLabel: 'TEST MODE<br/>Immortal + Skip Tasks',
    modeDescStory: 'Oakridge Residence intro → Levels 0–30. Real damage and mandatory objectives.',
    modeDescTest: 'Immortal, exits always unlocked — entities remain active but cannot harm you.',
    survivorRecord: 'SURVIVOR RECORD',
    statCleared: 'Levels Cleared',
    statLogs: 'M.E.G. Logs Found',
    statRelics: 'Hidden Relics',
    statEscapes: 'Final Escapes',
    languageLabel: 'LANGUAGE',
    langEn: 'English (Default)',
    langSv: 'Svenska',
    questCornerTitle: 'CURRENT OBJECTIVE',
    signalOk: 'SIGNAL OK',
    signalGlitch: 'TRK // INTERFERENCE',
    emfNominal: 'NOMINAL',
    emfInterference: 'INTERFERENCE',
    concealed: 'CONCEALED',
    crouching: 'LOW',
    standing: 'TAPE SP',
    injured: 'INJURED',
    criticalTrauma: 'CRITICAL TRAUMA',
    winded: 'WINDED',
    exhausted: 'EXHAUSTED — CATCH BREATH',
    breathLbl: 'STAMINA',
    cutsceneKicker: 'FIRST-PERSON // NOCLIP BREACH',
    cutsceneSubFall: 'The wet pavement cracks wide open beneath your boots...',
    cutsceneSubCityFall: 'The rain-slick street fractures straight beneath your feet...',
    cutsceneSubRoadFreeze: 'The floor splinters below Oakridge Residence...',
    cutsceneSubMemories: 'Plunging past ceiling ducts, yellow hallways, pipes, and flooded tiles...',
    cutsceneSubWake: 'Impact — damp yellow carpet beneath your hands',
    cutsceneSkip: 'FALLING SEQUENCE',
    laKicker: 'OAKRIDGE RESIDENCE // 22:14 NIGHT',
    laMonologue: 'Quiet evening walk back from late study. An ordinary building, familiar keys, and tired legs.',
    laSkipHint: '[SPACE / CLICK] SKIP',
    disoriented: 'DISORIENTED',
    lowCell: 'LOW CELL',
    itemAlmond: 'Almond',
    itemMedkit: 'Medkit',
    itemCell: 'Cell',
    atlasKicker: 'M.E.G. CARTOGRAPHY DATABASE // LEVELS 00–30',
    atlasTitle: 'Backrooms Complete Atlas (0–30)',
    atlasSearchPh: 'Search level # (0-30), name, or biome...',
    unlockAllOn: 'ALL 31 UNLOCKED: ON',
    unlockAllOff: 'UNLOCK ALL LEVELS (0-30)',
    backBtn: 'BACK',
    filterAll: 'All (0–30)',
    filterOffice: 'Lobby & Offices',
    filterIndustrial: 'Labs & Pipes',
    filterPool: 'Poolrooms & Flooded',
    filterCrimson: 'Crimson & Carnival',
    filterDark: 'Darkness, White & Void',
    statusCleared: '✓ CLEARED',
    statusOpen: 'OPEN',
    statusLocked: 'LOCKED',
    deployBtn: 'DEPLOY',
    reachLevel: 'REACH LV',
    settingsKicker: 'SYSTEM CONFIGURATION',
    settingsTitle: 'Settings',
    setLanguage: 'Language',
    setSens: 'Mouse Sensitivity',
    setFov: 'Camera FOV',
    setVol: 'Master Audio Volume',
    setQual: 'Graphics Quality',
    qualLow: 'Low (Max FPS)',
    qualMed: 'Medium',
    qualHigh: 'High (Cinematic)',
    setVhs: 'Optical Lens Vignette',
    setInvert: 'Invert Look Y-Axis',
    saveReturn: 'SAVE & RETURN',
    manualKicker: 'M.E.G. ORIENTATION BRIEFING',
    manualTitle: 'Field Survival Guide',
    manualItems: [
      '<strong>MOVEMENT:</strong> WASD / Arrows to walk • Shift to Sprint • C / Ctrl to Crouch silently.',
      '<strong>FLASHLIGHT [F / RMB]:</strong> Illuminates dark halls. Aiming directly into a nearby entity’s face (≤2.5m) scares it into fleeing!',
      '<strong>ENTITIES DIFFER:</strong> <strong>Facelings</strong> freeze while watched; <strong>Howlers</strong> track sprinting; <strong>Hounds</strong> lunge down straight halls; <strong>Shadows</strong> phase if ignored; <strong>Skin-Stealers</strong> stalk before striking.',
      '<strong>ALMOND WATER [Q / 1]:</strong> Restores Sanity and Stamina.',
      '<strong>MEDKIT [2] &amp; BATTERY [3]:</strong> Heal wounds or recharge flashlight cells mid-run.',
      '<strong>TOOLS:</strong> [M] Minimap • [G] EMF Tracker • [E] Interact with breakers, valves & doors.',
    ],
    returnBtn: 'RETURN',
    pausedKicker: 'RECORDING PAUSED',
    resumeBtn: 'RESUME EXPEDITION',
    restartBtn: 'RESTART CURRENT LEVEL',
    enterTestBtn: 'ENTER TEST ROOM (SANDBOX)',
    switchLevelBtn: 'SWITCH LEVEL (30-LEVEL ATLAS)',
    quitMenuBtn: 'RETURN TO TITLE TERMINAL',
    sandboxComplete: 'SANDBOX COMPLETE // TEST ROOM',
    testRoomCleared: 'Test Room Cleared',
    testRoomClearedBody: (sec) => `You unlocked and exited the M.E.G. Sandbox Chamber in <strong>${sec}s</strong>.`,
    replayTestBtn: 'REPLAY TEST ROOM',
    noclipKicker: 'NOCLIP SUCCESSFUL',
    levelSurvived: (name) => `${name} Survived`,
    clearTimeLbl: 'Level Clear Time',
    archiveCompletionLbl: 'Archive Completion',
    approachingLbl: 'APPROACHING',
    threatClassLbl: 'THREAT CLASSIFICATION',
    enterNextBtn: (code, name) => `ENTER ${code}: ${name}`,
    descendTag: 'DESCEND',
    signalLostKicker: 'SIGNAL LOST',
    tapeTerminated: 'TAPE TERMINATED',
    deathBody: (code, name) =>
      `An entity intercepted your signal inside <strong>${code}: ${name}</strong>. Your M.E.G. archive progress remains intact.`,
    retryBtn: (code) => `RETRY ${code}`,
    respawnTag: 'RESPAWN',
    openAtlasBtn: 'OPEN LEVEL ATLAS (0–30)',
    storeArchiveBtn: 'STORE IN ARCHIVE & RESUME',
    victoryKicker: 'ARCHIVE FINALITY // THE THRESHOLD BREACHED',
    victoryTitle: 'Morning Light... Outside?',
    victoryBody:
      'Stepping through <strong>The Last Door</strong> after banishing The Architect, the oppressive fluorescent hum abruptly vanishes. Pale dawn light spills across an open, motionless meadow beneath an unfamiliar sky.<br/><br/>Yet just before your M.E.G. recorder shuts off, the lens settles on the far edge of the grass — where a solitary <strong>yellow-wallpapered office doorway</strong> stands humming softly in the wind, and the tape header registers:<br/><span style="color:var(--accent-amber); font-family:var(--font-mono);">SIGNAL DETECTED: LEVEL 31 // CYCLE UNRESOLVED</span>',
    finalChoiceHeading: 'MAKE YOUR FINAL CHOICE',
    endingABtn: 'ENDING A: DROP THE CAMERA & WALK TOWARD THE HORIZON',
    endingBBtn: 'ENDING B: STEP TOWARD THE HUMMING YELLOW DOORWAY',
    endingSecretBtn: (found, total) => `SECRET ENDING: ACTIVATE HIDDEN RELIC ARCHIVE (${found}/${total} RELICS)`,
    epilogueKicker: 'EPILOGUE RECORDED',
    creditsBtn: 'VIEW FINAL CREDITS & ARCHIVE SUMMARY',
    creditsTitle: 'THANK YOU FOR PLAYING',
    creditsReplay30: 'REPLAY LEVEL 30: THE LAST ROOM',
    creditsNewRun: 'START NEW EXPEDITION (LEVEL 0)',
    creditsSelectAny: 'SELECT ANY LEVEL IN ATLAS (0–30)',
    touchLight: 'LIGHT',
    touchUse: 'USE',
    touchDrink: 'DRINK',
    touchMenu: 'MENU',
    mapBtn: 'MAP',
  },
  sv: {
    kickerEdition: 'M.E.G. ARKIVTERMINAL // UPPHITTAD VIDEO',
    gameTitle: 'THE BACKROOMS',
    heroDesc:
      'Utforska enorma, verklighetstrogna Backrooms-komplex genom <strong>Nivå 0 – Nivå 30</strong>. Börja i <strong>Story Mode</strong> i din regniga studentlägenhet i Los Angeles eller hoppa fritt mellan alla nivåer som odödlig i <strong>Test Mode</strong>.',
    storyStartBtn: 'STORY MODE — NYTT SPEL (REGNIGA L.A. PROLOG)',
    storyStartTag: 'STORY',
    continueExpedition: 'FORTSÄTT STORY',
    playTag: 'SPELA',
    testModePlayBtn: 'TEST MODE — ODÖDLIG & HOPPA ÖVER UPPDRAG',
    testModeTag: 'TEST',
    testRoomBtn: 'TESTRUM — SANDBOX-KAMMARE',
    testHereTag: 'SANDBOX',
    levelAtlasBtn: 'VÄLJ NIVÅ / ATLAS (0 – 30)',
    clearedTag: 'KLARA',
    settingsBtn: 'SPRÅK, LJUD & GRAFIKINSTÄLLNINGAR',
    configTag: 'INSTÄLLNINGAR',
    controlsBtn: 'ÖVERLEVNADSGUIDE & KONTROLLER',
    helpTag: 'HJÄLP',
    difficultyProtocol: 'SPELLÄGE (ENDAST TVÅ LÄGEN)',
    modeStoryLabel: 'STORY MODE<br/>Riktig överlevnad',
    modeTestLabel: 'TEST MODE<br/>Odödlig + Fri väg',
    modeDescStory: 'Regnig L.A.-prolog → Nivå 1–30. Full skada och alla uppdrag.',
    modeDescTest: 'Odödlig, inga krav på uppdrag — varelser finns kvar men kan inte skada dig.',
    survivorRecord: 'SPELHISTORIK',
    statCleared: 'Klarade nivåer',
    statLogs: 'Hittade M.E.G.-loggar',
    statRelics: 'Dolda reliker',
    statEscapes: 'Flykter',
    languageLabel: 'SPRÅK',
    langEn: 'English (Huvudspråk)',
    langSv: 'Svenska',
    questCornerTitle: 'AKTUELLT UPPDRAG',
    signalOk: 'SIGNAL OK',
    signalGlitch: 'SPÅR // STÖRNING',
    emfNominal: 'NOMINELL',
    emfInterference: 'STÖRNING',
    concealed: 'GÖMD',
    crouching: 'HUKAD',
    standing: 'BAND SP',
    injured: 'SKADAD',
    criticalTrauma: 'KRITISK SKADA',
    winded: 'ANDFÅDD',
    exhausted: 'UTMATTAD — HÄMTA ANDAN',
    breathLbl: 'ORK',
    cutsceneKicker: 'RULLE 16MM // VERKLIGHETSBROTT',
    cutsceneSubFall: 'Asfalten i regnet spricker rakt under dina fötter...',
    cutsceneSubCityFall: 'En regnig gata i New York viker sig undan under dina steg...',
    cutsceneSubRoadFreeze: 'Synen suddas ut och gatan i L.A. rasar samman...',
    cutsceneSubMemories: 'Minnen och versioner av livet flimrar förbi i fallet',
    cutsceneSubWake: 'Nedslag — signalen återhämtar sig',
    cutsceneSkip: 'FALLSEKVENS',
    laKicker: 'LOS ANGELES // 06:42 • REGNIG MORGON',
    laMonologue: 'Ännu en grå morgon före skiftet. Trött student med för lite sömn, regn mot fönstret och hyran som väntar efter jobbet.',
    laSkipHint: '[MELLANSLAG / KLICK] SKIP',
    disoriented: 'FÖRVIRRAD',
    lowCell: 'SVAGT BATTERI',
    itemAlmond: 'Almond',
    itemMedkit: 'Förband',
    itemCell: 'Batteri',
    atlasKicker: 'M.E.G. KARTDATABAS // NIVÅER 00–30',
    atlasTitle: 'Komplett Nivåatlas (0–30)',
    atlasSearchPh: 'Sök nivå # (0-30), namn eller miljö...',
    unlockAllOn: 'ALLA 31 UPPLÅSTA: PÅ',
    unlockAllOff: 'LÅS UPP ALLA NIVÅER (0-30)',
    backBtn: 'TILLBAKA',
    filterAll: 'Alla (0–30)',
    filterOffice: 'Lobby & Kontor',
    filterIndustrial: 'Lab & Rör',
    filterPool: 'Poolrooms & Översvämmat',
    filterCrimson: 'Rött & Karneval',
    filterDark: 'Mörker, Vitt & Tomrum',
    statusCleared: '✓ KLARAD',
    statusOpen: 'ÖPPEN',
    statusLocked: 'LÅST',
    deployBtn: 'GÅ IN',
    reachLevel: 'NÅ NIVÅ',
    settingsKicker: 'SYSTEMKONFIGURATION',
    settingsTitle: 'Inställningar',
    setLanguage: 'Språk / Language',
    setSens: 'Muskänslighet',
    setFov: 'Synfält (FOV)',
    setVol: 'Huvudvolym',
    setQual: 'Grafikkvalitet',
    qualLow: 'Låg (Max FPS)',
    qualMed: 'Medel',
    qualHigh: 'Hög (Filmisk)',
    setVhs: 'Optisk vinjettering',
    setInvert: 'Invertera Y-axel',
    saveReturn: 'SPARA & TILLBAKA',
    manualKicker: 'M.E.G. ORIENTERING',
    manualTitle: 'Överlevnadsguide',
    manualItems: [
      '<strong>FÖRFLYTTNING:</strong> WASD / Piltangenter • Shift för att springa • C / Ctrl för att huka tyst.',
      '<strong>FICKLAMPA [F / HÖGERKLICK]:</strong> Lyser upp korridorer. Lys nära en varelses ansikte (≤2,5m) för att skrämma iväg den!',
      '<strong>OLIKA VARELSER:</strong> <strong>Facelings</strong> fryser när du tittar på dem; <strong>Howlers</strong> hör om du springer; <strong>Hounds</strong> gör rusningar i raka gångar; <strong>Shadows</strong> teleporterar i mörker; <strong>Skin-Stealers</strong> smyger innan attack.',
      '<strong>ALMOND WATER [Q / 1]:</strong> Återställer förnuft och ork.',
      '<strong>FÖRBAND [2] &amp; BATTERI [3]:</strong> Läker skador eller laddar ficklampan.',
      '<strong>VERKTYG:</strong> [M] Karta • [G] EMF-mätare • [E] Använd säkringar, ventiler & dörrar.',
    ],
    returnBtn: 'TILLBAKA',
    pausedKicker: 'INSPELNING PAUSAD',
    resumeBtn: 'ÅTERUPPTA',
    restartBtn: 'STARTA OM NIVÅ',
    enterTestBtn: 'ÖPPNA TESTRUM (SANDBOX)',
    switchLevelBtn: 'BYT NIVÅ (ATLAS 0–30)',
    quitMenuBtn: 'TILL HUVUDMENYN',
    sandboxComplete: 'TESTRUM KLART',
    testRoomCleared: 'Testrum avklarat',
    testRoomClearedBody: (sec) => `Du låste upp och lämnade M.E.G. Testkammare på <strong>${sec}s</strong>.`,
    replayTestBtn: 'SPELA TESTRUM IGEN',
    noclipKicker: 'NOCLIP LYCKADES',
    levelSurvived: (name) => `${name} Överlevd`,
    clearTimeLbl: 'Tid',
    archiveCompletionLbl: 'Avklarade nivåer',
    approachingLbl: 'NÄRMAR SIG',
    threatClassLbl: 'HOTKLASS',
    enterNextBtn: (code, name) => `GÅ IN I ${code}: ${name}`,
    descendTag: 'NÄSTA',
    signalLostKicker: 'SIGNAL FÖRLORAD',
    tapeTerminated: 'INSPELNING AVBRUTEN',
    deathBody: (code, name) =>
      `En varelse fångade dig i <strong>${code}: ${name}</strong>. Dina framsteg är sparade.`,
    retryBtn: (code) => `FÖRSÖK IGEN: ${code}`,
    respawnTag: 'FÖRSÖK IGEN',
    openAtlasBtn: 'ÖPPNA NIVÅATLAS (0–30)',
    storeArchiveBtn: 'SPARA I ARKIV & FORTSÄTT',
    victoryKicker: 'ARKIV SLUTFÖRT // GRÄNSEN PASSERAD',
    victoryTitle: 'Morgonljus... Utanför?',
    victoryBody:
      'När du kliver genom <strong>Sista Dörren</strong> efter att ha drivit bort The Architect försvinner det tunga lysrörssurret plötsligt. Blek gryning faller över en stilla äng under en främmande himmel.<br/><br/>Men precis innan kameran stängs av stannar linsen vid en ensam <strong>gul-tapetserad kontorsdörr</strong> mitt på fältet — och bandets sidhuvud visar:<br/><span style="color:var(--accent-amber); font-family:var(--font-mono);">SIGNAL UPPTÄCKT: NIVÅ 31 // CYKELN OLÖST</span>',
    finalChoiceHeading: 'GÖR DITT SISTA VAL',
    endingABtn: 'SLUT A: SLÄPP KAMERAN & GÅ MOT HORISONTEN',
    endingBBtn: 'SLUT B: GÅ MOT DEN SURRANDE GULA DÖRREN',
    endingSecretBtn: (found, total) => `HEMLIGT SLUT: AKTIVERA RELIKARKIVET (${found}/${total} RELIKER)`,
    epilogueKicker: 'EPILOG INSPELAD',
    creditsBtn: 'VISA EFTERTEXTER & SAMMANFATTNING',
    creditsTitle: 'TACK FÖR ATT DU SPELADE',
    creditsReplay30: 'SPELA OM NIVÅ 30: SISTA RUMMET',
    creditsNewRun: 'STARTA NY EXPEDITION (NIVÅ 0)',
    creditsSelectAny: 'VÄLJ VALFRI NIVÅ I ATLASEN',
    touchLight: 'LJUS',
    touchUse: 'ANVÄND',
    touchDrink: 'DRICK',
    touchMenu: 'MENY',
    mapBtn: 'KARTA',
  },
};

export function getUiStrings(_lang: LanguageCode): UiStrings {
  return STRINGS.en;
}

export function formatQuestText(hud: HudSnapshot, _lang: LanguageCode): { label: string; tone: 'active' | 'ready' | 'boss' } {
  if (hud.level.id === -4) {
    return {
      label: 'Prize Realm — Walk up the green hill & step inside the house',
      tone: 'ready',
    };
  }

  if (hud.prologueStage === 'intro') {
    const s = hud.introScene ?? 1;
    const labels: Record<number, string> = {
      1: 'Oakridge Street — Night approach (22:14)',
      2: 'Entrance Hallway — Checking mailboxes & walking to Apt 1B',
      3: 'Apartment 1B — Stepping inside for the night',
      4: 'Kitchen & Living Room — Settling in after late study',
      5: 'Living Room — Something sounded like a thud in the hall...',
      6: 'Connecting Hallway — Why is that ceiling light on?',
      7: 'Connecting Hallway — The floor isn’t holding...',
      8: 'Level 0 — Impact',
    };
    return {
      label: labels[s] ?? 'Oakridge Residence — 22:14',
      tone: s >= 6 ? 'boss' : 'active',
    };
  }
  if (hud.prologueStage === 'level0_landing') {
    return {
      label: 'Level 0 — 60 Hz fluorescent hum...',
      tone: 'boss',
    };
  }
  if (hud.prologueStage === 'home_explore') {
    return {
      label: 'Home at last — Oakridge Residence, Apt 1B',
      tone: 'ready',
    };
  }
  if (hud.prologueStage === 'breakfast') {
    return {
      label: 'Apartment 1B — Grab a drink in the kitchen [E]',
      tone: 'active',
    };
  }
  if (hud.prologueStage === 'go_outside') {
    return {
      label: 'Oakridge Residence — Free Exploration',
      tone: 'ready',
    };
  }
  if (hud.prologueStage === 'road_freeze') {
    return {
      label: 'Floor fracturing beneath Oakridge Residence...',
      tone: 'boss',
    };
  }

  if (hud.playMode === 'test' && hud.level.id >= -1) {
    return {
      label: 'TEST MODE — Immortal & tasks optional (Walk straight through Exit [E])',
      tone: 'ready',
    };
  }

  if (hud.hasBoss && hud.bossHp > 0) {
    return {
      label: `Banish the Threshold Watcher with flashlight [F] (${hud.bossHp}/${hud.bossMaxHp})`,
      tone: 'boss',
    };
  }
  if (hud.valveRequired && !hud.valveActivated) {
    if (hud.fusesRequired > 0) {
      return {
        label: `Turn drainage/power valve (0/1) & recover breakers (${hud.fusesCollected}/${hud.fusesRequired})`,
        tone: 'active',
      };
    }
    return {
      label: 'Activate the pump valve and reach the exit',
      tone: 'active',
    };
  }
  if (hud.fusesRequired > 0 && hud.fusesCollected < hud.fusesRequired) {
    return {
      label: `Locate & activate ${hud.fusesRequired} circuit breakers/keys (${hud.fusesCollected}/${hud.fusesRequired})`,
      tone: 'active',
    };
  }
  if (hud.fusesRequired > 0 && hud.fusesCollected >= hud.fusesRequired) {
    return {
      label: 'Exit unlocked — reach the Exit Door',
      tone: 'ready',
    };
  }
  if (hud.level.objective === 'escape_chase') {
    return {
      label: 'Keep moving — reach the Exit Door',
      tone: 'boss',
    };
  }
  if (hud.level.objective === 'noclip_rift') {
    return {
      label: 'Locate the Noclip Exit Rift to escape',
      tone: 'active',
    };
  }
  return {
    label: 'Explore the complex & reach the Exit Door',
    tone: 'active',
  };
}

export interface QuestStepItem {
  label: string;
  done: boolean;
}

export function formatQuestSteps(
  hud: HudSnapshot,
  lang: LanguageCode,
): { title: string; tone: 'active' | 'ready' | 'boss'; steps: QuestStepItem[] } {
  const summary = formatQuestText(hud, lang);
  const steps: QuestStepItem[] = [];

  if (hud.level.id === -4 || hud.prologueStage !== null) {
    return { title: summary.label, tone: summary.tone, steps };
  }

  if (hud.playMode === 'test' && hud.level.id >= -1) {
    steps.push({ label: 'Test Mode: Exits unlocked (optional exploration)', done: true });
    return { title: summary.label, tone: 'ready', steps };
  }

  if (hud.fusesRequired > 0) {
    steps.push({
      label: `Breakers / Keys: ${Math.min(hud.fusesCollected, hud.fusesRequired)}/${hud.fusesRequired}`,
      done: hud.fusesCollected >= hud.fusesRequired,
    });
  }
  if (hud.valveRequired) {
    steps.push({
      label: hud.valveActivated ? 'Pump / Power Valve: Activated' : 'Pump / Power Valve: 0/1',
      done: hud.valveActivated,
    });
  }
  if ((hud.coopConsolesTotal ?? 0) > 0) {
    const active = hud.coopConsolesActive ?? 0;
    const total = hud.coopConsolesTotal ?? 0;
    const done = Boolean(hud.coopConsolesUnlocked);
    steps.push({
      label: done ? 'Security Consoles: Synchronized' : `Sync Consoles: ${active}/${total}`,
      done,
    });
  }
  if (hud.hasBoss) {
    const banished = hud.bossHp <= 0;
    steps.push({
      label: banished
        ? 'Threshold Watcher: Banished'
        : `Flashlight [F] vs Architect (${hud.bossHp}/${hud.bossMaxHp})`,
      done: banished,
    });
  }

  const exitReady =
    hud.fusesCollected >= hud.fusesRequired &&
    (!hud.valveRequired || hud.valveActivated) &&
    ((hud.coopConsolesTotal ?? 0) === 0 || Boolean(hud.coopConsolesUnlocked)) &&
    (!hud.hasBoss || hud.bossHp <= 0);
  steps.push({
    label: exitReady ? 'Step through the Exit Door [E]' : 'Reach the Exit Door',
    done: false,
  });

  return {
    title: summary.label,
    tone: exitReady ? 'ready' : summary.tone,
    steps,
  };
}
