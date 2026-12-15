# Backrooms: Archive 30

A 3D WebGL psychological horror & exploration game spanning **Levels 0 through 30** plus a dedicated **Test Room**, built with **Three.js**, **TypeScript**, and **Web Audio API**. Engineered for zero-external-asset instant loading on **CrazyGames** and straightforward desktop packaging for **Steam** or **Epic Games Store** (via Electron/Tauri).

## Features
- **Complete 30-Level Campaign (Level 0 – Level 30) + Test Room**: Handcrafted flagship **Levels 1–30** including *The Yellow Office*, *Poolrooms*, *Red Factory*, *Hospital*, *Infinite Library*, *Neon Arcade*, *Frozen Complex*, *Endless Desert*, *Underwater Research Facility (21)*, *Infinite Mansion (22)*, *Crystal Caverns (23)*, *Abandoned City (24)*, *The Red Void (25)*, **The Forgotten Temple (26)**, **The Abandoned Laboratory (27)**, **The White Infinity (28)**, **The Black Cathedral (29)**, and **The Last Room (30)** finale.
- **Final Boss, Endings & Secret Relics**: Confront **The Architect of the Threshold** in *The Last Room* using your flashlight & Memory Relics, choose your fate in the **Frontrooms Cinematic Ending**, unlock the **Secret Ending** via **Hidden Anomaly Relics** across deep levels, and browse full **Credits** & **Replay** options.
- **Non-Maze Spatial Architectures & Custom 3D Props**: Ancient stone temple statues & water channels, containment labs with glass chambers, blinding white impossible geometry & black doors, abyssal stained-glass cathedrals with suspended walkways, and surreal fragments of earlier levels with movement-reactive lighting.
- **5 Horror Entities + Boss Encounter**: *Bacteria (Howler)*, *Smiler* (stunned with direct flashlight beams), *Skin-Stealer*, *Partygoer (=))*, *Shadow Lurker*, and *The Architect*.
- **Survival & Exploration Mechanics**: Flashlight battery, Stamina, Sanity, Drainage Pump Valves, Warping Doors, Secret Rooms, Hidden Anomaly Relics, Almond Water, Medkits, Breaker Fuses, EMF Anomaly Tracker, Fog-of-War Minimap, M.E.G. Lore Dossiers, and optional VHS Bodycam filter.
- **Complete M.E.G. Atlas (Levels 0–30)**: Searchable, filterable archive of all levels with an **Unlock All Levels** explorer toggle for instant testing.
- **Difficulty Modes**: *Explorer (No Damage)*, *Survival (Balanced)*, and *Nightmare (Lethal)*.
- **CrazyGames SDK v3 Ready**: Integrated lifecycle hooks (`gameplayStart`, `gameplayStop`, `happytime`, `loadingStart`, `loadingStop`, `requestMidgameAd`) with safe local fallback.

## Controls
- `WASD` / `Arrow Keys`: Move
- `Mouse`: Look (Click canvas for Pointer Lock, or drag-look fallback)
- `Shift`: Sprint
- `C` / `Ctrl`: Crouch (quieter, harder for entities to detect)
- `F`: Toggle Flashlight (aim at Smilers to stun them briefly)
- `E`: Interact / Pick up / Enter Exit Threshold
- `Q` / `1`: Drink Almond Water (+Sanity, +Stamina)
- `2`: Use Medkit (+1 Health)
- `3`: Use Spare Battery (+65% Charge)
- `G`: Toggle EMF Anomaly Tracker
- `M`: Toggle M.E.G. Minimap
- `Esc` / `P`: Pause Menu

## Development & CrazyGames / Desktop Build
```bash
npm install
npm run dev      # Start local dev server
npm run build    # Typecheck & output production bundle to dist/
```

### Publishing to CrazyGames
1. Run `npm run build`.
2. Zip the **contents** of `dist/` (so `index.html` is at the root of the zip) and upload to the CrazyGames Developer Portal.

### Packaging for Steam / Epic Games Store
Wrap the built `dist/` folder in **Electron** or **Tauri** with fullscreen launch and Steamworks/EOS SDK bindings.
