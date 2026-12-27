import { formatKeyCodeLabel } from '../storage.ts';
import type { GameSettings, KeyBindings } from '../types.ts';

export interface WalkthroughStepSpec {
  id: string;
  targetSelector: string | null;
  touchTargetSelector?: string | null;
  forceShowPanel?: 'emf' | 'minimap';
  kicker: string;
  title: string;
  body: string;
  controls: string[];
}

export function buildWalkthroughSteps(opts: {
  lang: GameSettings['language'];
  touch: boolean;
  binds: KeyBindings;
  isCoop: boolean;
}): WalkthroughStepSpec[] {
  const { lang, touch, binds, isCoop } = opts;
  const kFwd = formatKeyCodeLabel(binds.moveForward);
  const kLeft = formatKeyCodeLabel(binds.moveLeft);
  const kBack = formatKeyCodeLabel(binds.moveBackward);
  const kRight = formatKeyCodeLabel(binds.moveRight);
  const kSprint = formatKeyCodeLabel(binds.sprint);
  const kCrouch = formatKeyCodeLabel(binds.crouch);
  const kFlash = formatKeyCodeLabel(binds.flashlight);
  const kUse = formatKeyCodeLabel(binds.interact);
  const kEmf = formatKeyCodeLabel(binds.emf);
  const kMap = formatKeyCodeLabel(binds.minimap);
  const kAlmond = formatKeyCodeLabel(binds.almondWater);
  const kMed = formatKeyCodeLabel(binds.medkit);
  const kBat = formatKeyCodeLabel(binds.battery);
  const kPing = formatKeyCodeLabel(binds.ping);

  if (lang === 'sv') {
    return [
      {
        id: 'welcome',
        targetSelector: null,
        touchTargetSelector: '#touch-pad-left',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 1 AV 9',
        title: 'Du föll ner i The Backrooms (Level 0)',
        body: 'Spelet är pausat medan vi snabbt går igenom allt på skärmen så att du vet exakt hur man spelar. Utforska korridorerna, undvik varelser och ta dig genom alla 30 nivåer.',
        controls: touch
          ? ['Vänster Joystick — Gå', 'Svep höger halva — Titta runt', 'RUN — Slå på/av spring', 'CROUCH — Smyg tyst']
          : [`${kFwd}/${kLeft}/${kBack}/${kRight} eller Piltangenter — Gå`, 'Klicka på skärmen + Mus — Titta', `${kSprint} — Spring`, `${kCrouch} / Ctrl — Huka tyst`],
      },
      {
        id: 'cam_info',
        targetSelector: '.cam-block',
        touchTargetSelector: '.cam-block',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 2 AV 9',
        title: 'Nivåinfo, Tid & Lagstatus',
        body: isCoop
          ? 'Här uppe till vänster ser du vilken nivå du är på, inspelningstid, om du smyger och hälsan på upp till 4 lagkamrater i ditt Party.'
          : 'Här uppe till vänster ser du vilken nivå du är på (av 30 totalt), inspelningstid och om du just nu hukar eller är gömd i ett skåp.',
        controls: isCoop
          ? [touch ? 'PING — Signalera lagkamrater' : `${kPing} — Pinga lagkamrater`, '★ — Visar Party-värden (Host)']
          : ['Level 0–30 — Aktuell sektor', 'Speltid & Smygstatus visas här'],
      },
      {
        id: 'quests',
        targetSelector: '#hud-quest-box',
        touchTargetSelector: '#hud-quest-box',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 3 AV 9',
        title: 'Hur Quests & Utgången fungerar',
        body: 'Här ser du alltid ditt aktuella uppdrag och checklista (○ = kvar, ✓ = klart). Vanliga mål är att hitta Säkringar/Nycklar (Breakers), dra igång vattenpumpar eller synka Co-op-konsoler. När alla mål är ✓ låses den gröna EXIT-dörren upp!',
        controls: touch
          ? ['Följ checklistan tills allt har ✓', 'Tryck USE vid den gröna EXIT-dörren']
          : ['Följ checklistan tills allt har ✓', `Tryck [${kUse}] vid den gröna EXIT-dörren`],
      },
      {
        id: 'emf',
        targetSelector: '#hud-emf-panel',
        touchTargetSelector: '#hud-emf-panel',
        forceShowPanel: 'emf',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 4 AV 9',
        title: 'EMF Anomaly Tracker — Hur du öppnar & använder den',
        body: 'Anomaly Trackern är dold från start! Öppna/stäng den när som helst under spelet. Gröna staplar växer ju närmare du kommer EXIT. Blinkar staplarna RÖDA (INTERFERENCE) finns en farlig Entitet inom 11 meter! Pilen (SIGNAL ↑ --m) pekar alltid rakt mot utgången och visar avståndet.',
        controls: touch
          ? ['Tryck [EMF]-knappen nere till höger för att öppna', 'Eller via MENU -> Settings', 'Grön = Utgång • Röd = Entitet <11m']
          : [`Tryck [${kEmf}] för att öppna/stänga`, 'Eller via [Esc] Settings -> EMF', 'Grön = Utgång • Röd = Entitet <11m'],
      },
      {
        id: 'minimap',
        targetSelector: '#hud-minimap-wrap',
        touchTargetSelector: '#hud-minimap-wrap',
        forceShowPanel: 'minimap',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 5 AV 9',
        title: 'Sektorkarta (Minimap)',
        body: 'Minikartan ritar automatiskt upp alla korridorer du gått igenom så att du aldrig går vilse, och markerar föremål samt utgången när du upptäckt dem.',
        controls: touch
          ? ['Tryck [MAP]-knappen nere till höger för att öppna', 'Grön pil = Din riktning']
          : [`Tryck [${kMap}] för att öppna/stänga`, 'Grön pil = Din riktning'],
      },
      {
        id: 'flashlight',
        targetSelector: '#hud-vitals-panel',
        touchTargetSelector: '#t-light',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 6 AV 9',
        title: 'Ficklampan & Hur du skrämmer Entiteter',
        body: 'Ficklampan startar på 100% varje nivå (tappar 1% vid tändning + 1% var 5:e sekund). VIKTIGT TRICK: Om en Entitet jagar dig — lys med ficklampan rakt i dess ansikte på nära håll (≤2,5 meter) för att skrämma iväg den! Släck lampan när du vill smyga osedd på avstånd.',
        controls: touch
          ? ['Tryck [LIGHT] — Tänd / Släck', 'Lys ≤2,5m i ansiktet — Skrämmer varelser!']
          : [`[${kFlash}] eller Högerklick — Tänd / Släck`, 'Lys ≤2,5m i ansiktet — Skrämmer varelser!'],
      },
      {
        id: 'vitals',
        targetSelector: '#hud-vitals-panel',
        touchTargetSelector: '#hud-vitals-panel',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 7 AV 9',
        title: 'Liv (HP), Ork (Breath) & Förnuft (Mind)',
        body: '• Hälsa (3 pluppar): Minskar om en varelse träffar dig (i Co-op kan lagkamrater rädda dig!).\n• BREATH: Tar slut när du springer och återhämtas när du går.\n• MIND: Sjunker i totalt mörker eller nära entiteter och ger skärmstörningar.',
        controls: ['Håll koll på BREATH innan du springer från fara', 'Stanna nära ljus eller drick Almond Water för MIND'],
      },
      {
        id: 'inventory',
        targetSelector: '.inventory-panel',
        touchTargetSelector: '.inventory-panel',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 8 AV 9',
        title: 'Utrustning & Föremål',
        body: 'Samla föremål du hittar på borden och i korridorerna: Almond Water återställer både Mind och Breath, Förband (Medkit) läker 1 skada, och Batteri (Cell) laddar ficklampan.',
        controls: touch
          ? ['Tryck direkt på facken längst ner:', 'Almond Water • Medkit • Batteri']
          : [`[${kAlmond} / 1] Almond Water`, `[${kMed}] Medkit (+1 Liv)`, `[${kBat}] Batteri (+45%)`],
      },
      {
        id: 'controls_final',
        targetSelector: null,
        touchTargetSelector: '#t-use',
        kicker: 'ÖVERLEVNADSGUIDE // STEG 9 AV 9',
        title: 'Interagera, Gömställen & Pausmeny',
        body: 'Gå nära dörrar, säkringar, lappar eller plåtskåp (Lockers) och använd Interagera. Inuti ett skåp kan du gömma dig säkert från jagande entiteter! Öppna pausmenyn när som helst för inställningar eller för att bjuda in vänner.',
        controls: touch
          ? ['[USE] — Öppna dörrar, plocka upp & göm dig i skåp', '[MENU] uppe till vänster — Pausa & Inställningar']
          : [`[${kUse}] — Dörrar, föremål & göm dig i skåp`, '[Esc] / [P] — Pausa, Inställningar & Party-inbjudan'],
      },
    ];
  }

  return [
    {
      id: 'welcome',
      targetSelector: null,
      touchTargetSelector: '#touch-pad-left',
      kicker: 'FIELD BRIEFING // STEP 1 OF 9',
      title: 'Welcome to The Backrooms (Level 0)',
      body: 'The game is paused right after your fall so you can learn everything on screen. Explore each corridor, survive entity encounters, and escape through all 30 levels.',
      controls: touch
        ? ['Left Joystick — Walk / Move', 'Drag Right Screen — Look Around', 'RUN Button — Toggle Sprint', 'CROUCH — Sneak Quietly']
        : [`${kFwd}/${kLeft}/${kBack}/${kRight} or Arrows — Move`, 'Click Viewport + Mouse — Look', `${kSprint} — Sprint`, `${kCrouch} / Ctrl — Crouch Quietly`],
    },
    {
      id: 'cam_info',
      targetSelector: '.cam-block',
      touchTargetSelector: '.cam-block',
      kicker: 'FIELD BRIEFING // STEP 2 OF 9',
      title: 'Level Status, Timer & Squad HUD',
      body: isCoop
        ? 'The top-left camcorder block displays your current level, tape timer, stealth status, and up to 4 connected Co-op squadmates with live health bars.'
        : 'The top-left camcorder block displays your current level (out of 30), tape timer, and whether you are crouching or concealed inside a locker.',
      controls: isCoop
        ? [touch ? 'PING — Signal teammates' : `${kPing} — Radio Ping teammates`, '★ — Marks Lobby Host']
        : ['Level 0–30 — Active sector', 'Timer & stealth status appear here'],
    },
    {
      id: 'quests',
      targetSelector: '#hud-quest-box',
      touchTargetSelector: '#hud-quest-box',
      kicker: 'FIELD BRIEFING // STEP 3 OF 9',
      title: 'How Quests & Exit Doors Work',
      body: 'Check your active objective and live checklist here (○ = remaining, ✓ = completed). Most levels require finding Breakers/Keys, pulling Drainage Valves, or syncing Co-op Consoles. Once everything shows ✓, the glowing green EXIT Door unlocks!',
      controls: touch
        ? ['Finish every checklist item until ✓', 'Tap [USE] at the green EXIT Door']
        : ['Finish every checklist item until ✓', `Press [${kUse}] at the green EXIT Door`],
    },
    {
      id: 'emf',
      targetSelector: '#hud-emf-panel',
      touchTargetSelector: '#hud-emf-panel',
      forceShowPanel: 'emf',
      kicker: 'FIELD BRIEFING // STEP 4 OF 9',
      title: 'EMF Anomaly Tracker — How to Open & Read It',
      body: 'The Anomaly Tracker starts hidden by default! Toggle it ON/OFF anytime during gameplay. Green bars intensify as you get closer to the Exit. Flashing RED bars (INTERFERENCE) warn that an Entity is within 11m! The SIGNAL arrow (↑ --m) points directly toward the Exit.',
      controls: touch
        ? ['Tap [EMF] (bottom-right) to open/close', 'Or toggle in MENU -> Settings', 'Green = Exit • Red = Entity <11m']
        : [`Press [${kEmf}] anytime to open/close`, 'Or toggle in [Esc] Settings -> EMF', 'Green = Exit • Red = Entity <11m'],
    },
    {
      id: 'minimap',
      targetSelector: '#hud-minimap-wrap',
      touchTargetSelector: '#hud-minimap-wrap',
      forceShowPanel: 'minimap',
      kicker: 'FIELD BRIEFING // STEP 5 OF 9',
      title: 'Sector Minimap',
      body: 'Toggle the Minimap anytime to avoid getting lost. It automatically maps every corridor you explore, displays your green direction arrow, and marks objectives and the Exit.',
      controls: touch
        ? ['Tap [MAP] (bottom-right) to open/close', 'Green Arrow = Your facing']
        : [`Press [${kMap}] anytime to open/close`, 'Green Arrow = Your facing'],
    },
    {
      id: 'flashlight',
      targetSelector: '#hud-vitals-panel',
      touchTargetSelector: '#t-light',
      kicker: 'FIELD BRIEFING // STEP 6 OF 9',
      title: 'Flashlight & Scaring Entities Away',
      body: 'Starts at 100% every level (-1% on turn-on, -1% every 5s lit). KEY SURVIVAL TIP: If an Entity gets close, shine your flashlight directly into its face (≤2.5m) to scare it away! Turn your beam off when sneaking past threats at range.',
      controls: touch
        ? ['Tap [LIGHT] — Toggle On / Off', 'Aim at face ≤2.5m — Scares Entities!']
        : [`[${kFlash}] or Right-Click — Toggle On / Off`, 'Aim at face ≤2.5m — Scares Entities!'],
    },
    {
      id: 'vitals',
      targetSelector: '#hud-vitals-panel',
      touchTargetSelector: '#hud-vitals-panel',
      kicker: 'FIELD BRIEFING // STEP 7 OF 9',
      title: 'Health, Breath (Stamina) & Mind (Sanity)',
      body: '• Health pips (3 HP): Drops if struck by entities (in Co-op, teammates can revive downed players!).\n• BREATH: Drains while sprinting; recovers when walking/still.\n• MIND: Drops in pitch darkness or near entities, causing static glitches.',
      controls: ['Manage BREATH so you can sprint from danger', 'Stay near lights or drink Almond Water for MIND'],
    },
    {
      id: 'inventory',
      targetSelector: '.inventory-panel',
      touchTargetSelector: '.inventory-panel',
      kicker: 'FIELD BRIEFING // STEP 8 OF 9',
      title: 'Inventory & Supplies',
      body: 'Collect supplies from tables and rooms: Almond Water restores Mind & Breath, Medkits heal +1 wound, and Battery Cells recharge your flashlight (+45%, safely blocked if already 100%).',
      controls: touch
        ? ['Tap any item slot at the bottom:', 'Almond Water • Medkit • Battery Cell']
        : [`[${kAlmond} / 1] Almond Water`, `[${kMed}] Medkit (+1 HP)`, `[${kBat}] Battery Cell (+45%)`],
    },
    {
      id: 'controls_final',
      targetSelector: null,
      touchTargetSelector: '#t-use',
      kicker: 'FIELD BRIEFING // STEP 9 OF 9',
      title: 'Interacting, Lockers & Pause Menu',
      body: 'Walk up to Doors, Breakers, Lore Notes, Valves, or Hiding Lockers and press Interact. Hiding inside a Locker keeps you safe from roaming entities! Open Pause anytime for Settings, Co-op Friend Invites, or Freeze for Everybody.',
      controls: touch
        ? ['[USE] — Doors, pickups & hide in Lockers', '[MENU] top-left — Pause & Settings']
        : [`[${kUse}] — Doors, pickups & hide in Lockers`, '[Esc] / [P] — Pause, Settings & Co-op'],
    },
  ];
}
