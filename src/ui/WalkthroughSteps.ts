import { formatKeyCodeLabel } from '../storage.ts';
import type { GameSettings, KeyBindings } from '../types.ts';
import type { WalkthroughVisualCard } from './WalkthroughArt.ts';

export interface WalkthroughStepSpec {
  id: string;
  targetSelector: string | null;
  touchTargetSelector?: string | null;
  forceShowPanel?: 'emf' | 'minimap' | 'both';
  kicker: string;
  title: string;
  body: string;
  controls: string[];
  visuals?: WalkthroughVisualCard[];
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
        id: 'move',
        targetSelector: null,
        touchTargetSelector: '#touch-pad-left',
        kicker: 'SNABBGUIDE // STEG 1 AV 6',
        title: 'Gå, Titta & Spring',
        body: isCoop
          ? 'Du är på Level 0 (av 30) tillsammans med ditt lag! Gå runt i korridorerna, klara uppdragen och ta er ut ihop.'
          : 'Du är på Level 0 (av 30). Målet på varje nivå är enkelt: klara checklistan och gå ut genom den gröna EXIT-dörren.',
        controls: touch
          ? ['Vänster Joystick — Gå', 'Svep höger sida — Titta runt', 'RUN — Spring / Av', 'CROUCH — Smyg tyst', ...(isCoop ? ['PING — Signalera lag'] : [])]
          : [`${kFwd}${kLeft}${kBack}${kRight} / Pilar — Gå`, 'Klicka + Mus — Titta runt', `${kSprint} — Spring`, `${kCrouch} — Smyg tyst`, ...(isCoop ? [`${kPing} — Pinga lag`] : [])],
      },
      {
        id: 'objects',
        targetSelector: null,
        touchTargetSelector: '#t-use',
        kicker: 'SNABBGUIDE // STEG 2 AV 6',
        title: 'Det här letar du efter!',
        body: 'Kolla efter de här föremålen i rummen (de har en lysande ring på golvet så du ser dem lätt):',
        visuals: [
          { kind: 'breaker', label: 'BREAKER / BRYTARE', caption: 'Slå på el-säkring' },
          { kind: 'key', label: 'KEY / NYCKEL', caption: 'Plocka upp nyckelkort' },
          { kind: 'drainer', label: 'DRAINER / VENTIL', caption: 'Töm vatten i tunnlar' },
          { kind: 'exit', label: 'GRÖN EXIT-DÖRR', caption: 'Gå ut när allt har ✓' },
        ],
        controls: touch
          ? ['Gå nära & tryck [USE] — Aktivera / Öppna']
          : [`Gå nära & tryck [${kUse}] — Aktivera / Öppna (plockas även upp automatiskt nära)`],
      },
      {
        id: 'quests',
        targetSelector: '#hud-quest-box',
        touchTargetSelector: '#hud-quest-box',
        kicker: 'SNABBGUIDE // STEG 3 AV 6',
        title: 'Quests & Målpilen visar vägen',
        body: 'Här uppe står dina uppdrag (○ = kvar, ✓ = klart). Målpilen precis under checklistan pekar alltid mot nästa Breaker, Drainer eller gröna Exit!',
        controls: ['○ = Kvar att göra', '✓ = Klart', 'Pilen (↑ --m) — Visar riktning & avstånd'],
      },
      {
        id: 'emf_map',
        targetSelector: '#hud-emf-panel',
        touchTargetSelector: '#hud-emf-panel',
        forceShowPanel: 'both',
        kicker: 'SNABBGUIDE // STEG 4 AV 6',
        title: 'Karta & EMF Anomaly Tracker',
        body: 'Minikartan är alltid på så du inte går vilse. EMF Anomaly Trackern är dold från start: öppna den när som helst! Grön = närmare EXIT. Röd blink = Monster inom 11m!',
        controls: touch
          ? ['[EMF]-knapp nere till höger — Öppna/stäng EMF', '[MAP]-knapp — Visa/dölj karta', 'Grön = Exit • Röd = Fara <11m']
          : [`[${kEmf}] (eller Esc -> Settings) — Öppna/stäng EMF`, `[${kMap}] — Visa/dölj karta`, 'Grön = Exit • Röd = Fara <11m'],
      },
      {
        id: 'flashlight',
        targetSelector: '#hud-vitals-panel',
        touchTargetSelector: '#t-light',
        kicker: 'SNABBGUIDE // STEG 5 AV 6',
        title: 'Ficklampan skrämmer varelser!',
        body: 'Om ett monster jagar dig: tänd ficklampan och lys RAKT I ANSIKTET på nära håll (≤2,5m) så blir den rädd och springer iväg!',
        visuals: [
          { kind: 'scare_flash', label: 'SKRÄM MONSTER', caption: 'Lys rakt i ansiktet på ≤2,5 meters avstånd!' },
        ],
        controls: touch
          ? ['[LIGHT] — Tänd / Släck ficklampa (100% varje nivå)']
          : [`[${kFlash}] eller Högerklick — Tänd / Släck (100% varje nivå)`],
      },
      {
        id: 'survival',
        targetSelector: '.inventory-panel',
        touchTargetSelector: '.inventory-panel',
        kicker: 'SNABBGUIDE // STEG 6 AV 6',
        title: 'Liv, Prylar & Gömställen',
        body: 'Plocka prylar på borden för att överleva längre och låsa upp belöningar. Du kan alltid öppna denna guide igen via [?] GUIDE eller Pausmenyn!',
        visuals: [
          { kind: 'items', label: 'ÖVERLEVNAD', caption: 'Medkit (+Liv) • Almond (Mind+Ork) • Batteri' },
          { kind: 'locker', label: 'GÖMSKÅP', caption: 'Göm dig helt säkert från monster' },
        ],
        controls: touch
          ? ['Tryck på facken för Medkit / Almond / Batteri', '[MENU] — Pausa & Inställningar']
          : [`[${kAlmond}] Almond · [${kMed}] Medkit · [${kBat}] Batteri`, '[Esc] / [P] — Paus & [?] Guide'],
      },
    ];
  }

  return [
    {
      id: 'move',
      targetSelector: null,
      touchTargetSelector: '#touch-pad-left',
      kicker: 'QUICK GUIDE // STEP 1 OF 6',
      title: 'Move, Look & Sprint',
      body: isCoop
        ? 'You landed on Level 0 (of 30) with your squad! Explore together, finish the checklist, and escape through the green EXIT door.'
        : 'You landed on Level 0 (of 30). Your goal on every floor is simple: finish the checklist and walk into the glowing green EXIT door.',
      controls: touch
        ? ['Left Pad — Walk', 'Swipe Right Side — Look Around', 'RUN — Sprint On/Off', 'CROUCH — Sneak', ...(isCoop ? ['PING — Signal Squad'] : [])]
        : [`${kFwd}${kLeft}${kBack}${kRight} / Arrows — Walk`, 'Click Screen + Mouse — Look', `${kSprint} — Sprint`, `${kCrouch} — Sneak Quietly`, ...(isCoop ? [`${kPing} — Ping Squad`] : [])],
    },
    {
      id: 'objects',
      targetSelector: null,
      touchTargetSelector: '#t-use',
      kicker: 'QUICK GUIDE // STEP 2 OF 6',
      title: 'What to Look For!',
      body: 'Spot these objects inside rooms (glowing floor rings make them easy to see):',
      visuals: [
        { kind: 'breaker', label: 'BREAKER / SWITCH', caption: 'Flip to restore power' },
        { kind: 'key', label: 'KEY / ACCESS CARD', caption: 'Pick up to unlock Exit' },
        { kind: 'drainer', label: 'DRAINER / VALVE', caption: 'Turn wheel to drain water' },
        { kind: 'exit', label: 'GREEN EXIT DOOR', caption: 'Escape once tasks = ✓' },
      ],
      controls: touch
        ? ['Walk close & tap [USE] — Flip / Open']
        : [`Walk close & press [${kUse}] — Flip / Open (or auto-pickup nearby)`],
    },
    {
      id: 'quests',
      targetSelector: '#hud-quest-box',
      touchTargetSelector: '#hud-quest-box',
      kicker: 'QUICK GUIDE // STEP 3 OF 6',
      title: 'Quests & Target Arrow',
      body: 'Your active checklist is always shown here (○ = left, ✓ = done). The Target Arrow right below points straight to the next Breaker, Drainer, or Unlocked Exit!',
      controls: ['○ = Still to do', '✓ = Completed', 'Arrow (↑ --m) — Points to your next target'],
    },
    {
      id: 'emf_map',
      targetSelector: '#hud-emf-panel',
      touchTargetSelector: '#hud-emf-panel',
      forceShowPanel: 'both',
      kicker: 'QUICK GUIDE // STEP 4 OF 6',
      title: 'Minimap & EMF Anomaly Tracker',
      body: 'Your Minimap stays ON so you never get lost. The EMF Anomaly Tracker starts hidden—open it anytime! Green bars = closer to Exit. Flashing RED = Monster within 11m!',
      controls: touch
        ? ['Tap [EMF] (bottom-right) — Open/Close Tracker', 'Tap [MAP] — Toggle Minimap', 'Green = Exit • Red = Monster <11m']
        : [`Press [${kEmf}] (or Esc -> Settings) — Open/Close EMF`, `Press [${kMap}] — Toggle Minimap`, 'Green = Exit • Red = Monster <11m'],
    },
    {
      id: 'flashlight',
      targetSelector: '#hud-vitals-panel',
      touchTargetSelector: '#t-light',
      kicker: 'QUICK GUIDE // STEP 5 OF 6',
      title: 'Flashlight Scares Monsters!',
      body: 'If a monster chases you, shine your flashlight RIGHT IN ITS FACE at close range (≤2.5m) to scare it away!',
      visuals: [
        { kind: 'scare_flash', label: 'SCARE MONSTERS', caption: 'Shine right at its face within ≤2.5m!' },
      ],
      controls: touch
        ? ['Tap [LIGHT] — On / Off (100% every floor)']
        : [`[${kFlash}] or Right-Click — On / Off (100% every floor)`],
    },
    {
      id: 'survival',
      targetSelector: '.inventory-panel',
      touchTargetSelector: '.inventory-panel',
      kicker: 'QUICK GUIDE // STEP 6 OF 6',
      title: 'Health, Items & Hiding Lockers',
      body: 'Grab items on tables to stay alive longer and earn floor streak bonuses. You can reopen this visual guide anytime from [?] GUIDE or Pause!',
      visuals: [
        { kind: 'items', label: 'SUPPLIES', caption: 'Medkit (+HP) • Almond (Mind+Run) • Battery' },
        { kind: 'locker', label: 'HIDING LOCKER', caption: 'Step inside to hide safely' },
      ],
      controls: touch
        ? ['Tap bottom slots for Medkit / Almond / Battery', '[MENU] — Pause & Settings']
        : [`[${kAlmond}] Almond · [${kMed}] Medkit · [${kBat}] Battery`, '[Esc] / [P] — Pause & [?] Guide'],
    },
  ];
}
