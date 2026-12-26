import type {
  ArchetypeId,
  BiomeId,
  EntityKind,
  LevelDefinition,
  LevelEntitySpawn,
  LevelPalette,
  ObjectiveKind,
} from '../types.ts';

interface CuratedLevelSeed {
  id: number;
  name: string;
  survivalClass: string;
  biome: BiomeId;
  archetype: ArchetypeId;
  objective: ObjectiveKind;
  requiredFuses: number;
  entities: Array<{ kind: EntityKind | string; count: number }>;
  description: string;
  loreNoteText: string;
}

const LEGACY_TO_DESIGNED: Record<string, EntityKind> = {
  howler: 'filament_strider',
  smiler: 'cryo_phantom',
  skinstealer: 'specimen_27',
  partygoer: 'midway_harvester',
  shadow: 'nave_warden',
  hound: 'deck_jackal',
  faceling: 'showroom_mannequin',
};

function normalizeEntityKind(kind: string): EntityKind {
  return (LEGACY_TO_DESIGNED[kind] ?? kind) as EntityKind;
}

const BIOME_PALETTES: Record<BiomeId, LevelPalette> = {
  lobby: {
    wallColor: 0xc9bc78,
    floorColor: 0x86774c,
    ceilingColor: 0xbdb9a0,
    fogColor: 0x453e24,
    fogDensity: 0.022,
    ambientColor: 0xe6dcad,
    ambientIntensity: 0.74,
    lightColor: 0xf7ebc1,
    lightIntensity: 1.56,
    flickerChance: 0.18,
    waterLevel: 0,
  },
  warehouse: {
    wallColor: 0x6b7078,
    floorColor: 0x454a52,
    ceilingColor: 0x353940,
    fogColor: 0x1e2228,
    fogDensity: 0.032,
    ambientColor: 0x9aa4b2,
    ambientIntensity: 0.54,
    lightColor: 0xd6e2ee,
    lightIntensity: 1.35,
    flickerChance: 0.28,
    waterLevel: 0,
  },
  pipes: {
    wallColor: 0x63574d,
    floorColor: 0x3d3732,
    ceilingColor: 0x302b28,
    fogColor: 0x221b16,
    fogDensity: 0.035,
    ambientColor: 0xa68a72,
    ambientIntensity: 0.52,
    lightColor: 0xe8b27c,
    lightIntensity: 1.3,
    flickerChance: 0.24,
    waterLevel: 0,
  },
  electrical: {
    wallColor: 0x545b64,
    floorColor: 0x363b42,
    ceilingColor: 0x282d33,
    fogColor: 0x161b22,
    fogDensity: 0.034,
    ambientColor: 0x809cb8,
    ambientIntensity: 0.52,
    lightColor: 0xb8d4eb,
    lightIntensity: 1.35,
    flickerChance: 0.38,
    waterLevel: 0,
  },
  office: {
    wallColor: 0xa3a094,
    floorColor: 0x545a64,
    ceilingColor: 0x96948c,
    fogColor: 0x262b33,
    fogDensity: 0.028,
    ambientColor: 0xb2bac4,
    ambientIntensity: 0.6,
    lightColor: 0xe4ebf2,
    lightIntensity: 1.32,
    flickerChance: 0.18,
    waterLevel: 0,
  },
  hotel: {
    wallColor: 0x783c42,
    floorColor: 0x4f262a,
    ceilingColor: 0x45352d,
    fogColor: 0x241316,
    fogDensity: 0.031,
    ambientColor: 0xbf9476,
    ambientIntensity: 0.56,
    lightColor: 0xe6be8a,
    lightIntensity: 1.35,
    flickerChance: 0.22,
    waterLevel: 0,
  },
  darkness: {
    wallColor: 0x3d424a,
    floorColor: 0x272a30,
    ceilingColor: 0x1e2026,
    fogColor: 0x10131a,
    fogDensity: 0.038,
    ambientColor: 0x626e82,
    ambientIntensity: 0.44,
    lightColor: 0x9eb2cc,
    lightIntensity: 1.15,
    flickerChance: 0.42,
    waterLevel: 0,
  },
  flooded: {
    wallColor: 0x52656b,
    floorColor: 0x2f4147,
    ceilingColor: 0x313d40,
    fogColor: 0x142228,
    fogDensity: 0.032,
    ambientColor: 0x82a6ad,
    ambientIntensity: 0.54,
    lightColor: 0xa8d4db,
    lightIntensity: 1.25,
    flickerChance: 0.25,
    waterLevel: 0.18,
    waterColor: 0x225a66,
  },
  cavern: {
    wallColor: 0x575049,
    floorColor: 0x3a342f,
    ceilingColor: 0x2b2724,
    fogColor: 0x181614,
    fogDensity: 0.035,
    ambientColor: 0x82918a,
    ambientIntensity: 0.5,
    lightColor: 0x94c4b0,
    lightIntensity: 1.25,
    flickerChance: 0.14,
    waterLevel: 0.08,
    waterColor: 0x1c453d,
  },
  suburbs: {
    wallColor: 0x5e6470,
    floorColor: 0x343d34,
    ceilingColor: 0x1a1e29,
    fogColor: 0x161b26,
    fogDensity: 0.028,
    ambientColor: 0x7b88a6,
    ambientIntensity: 0.52,
    lightColor: 0xe3bf88,
    lightIntensity: 1.3,
    flickerChance: 0.18,
    waterLevel: 0,
  },
  city: {
    wallColor: 0x4a525e,
    floorColor: 0x2d323b,
    ceilingColor: 0x161c26,
    fogColor: 0x161d29,
    fogDensity: 0.025,
    ambientColor: 0x8296b8,
    ambientIntensity: 0.55,
    lightColor: 0xa8d0ed,
    lightIntensity: 1.35,
    flickerChance: 0.16,
    waterLevel: 0,
  },
  poolrooms: {
    wallColor: 0xbdd0d4,
    floorColor: 0x84b3b8,
    ceilingColor: 0xc8d7da,
    fogColor: 0x2a4e57,
    fogDensity: 0.022,
    ambientColor: 0xaad4db,
    ambientIntensity: 0.68,
    lightColor: 0xd0edf2,
    lightIntensity: 1.35,
    flickerChance: 0.06,
    waterLevel: 0.26,
    waterColor: 0x2b92a3,
  },
  crimson: {
    wallColor: 0x702c2c,
    floorColor: 0x3d1a1a,
    ceilingColor: 0x2b1212,
    fogColor: 0x2e0c0c,
    fogDensity: 0.032,
    ambientColor: 0xb55252,
    ambientIntensity: 0.54,
    lightColor: 0xe86464,
    lightIntensity: 1.35,
    flickerChance: 0.45,
    waterLevel: 0,
  },
  carnival: {
    wallColor: 0x724354,
    floorColor: 0x422c3a,
    ceilingColor: 0x291a24,
    fogColor: 0x24141e,
    fogDensity: 0.029,
    ambientColor: 0xb0829c,
    ambientIntensity: 0.54,
    lightColor: 0xe0c584,
    lightIntensity: 1.32,
    flickerChance: 0.3,
    waterLevel: 0,
  },
  void: {
    wallColor: 0x353b4a,
    floorColor: 0x242836,
    ceilingColor: 0x161822,
    fogColor: 0x10131c,
    fogDensity: 0.028,
    ambientColor: 0x7d8fb3,
    ambientIntensity: 0.48,
    lightColor: 0x99cbd6,
    lightIntensity: 1.25,
    flickerChance: 0.28,
    waterLevel: 0,
  },
};

const CURATED_SEEDS: CuratedLevelSeed[] = [
  {
    id: 0,
    name: 'The Lobby',
    survivalClass: 'Class 1',
    biome: 'lobby',
    archetype: 'office_maze',
    objective: 'exit_door',
    requiredFuses: 0,
    entities: [{ kind: 'filament_strider', count: 1 }],
    description:
      'Six hundred million square miles of randomly segmented empty rooms, moist mono-yellow carpet, and maddening 60Hz fluorescent hum.',
    loreNoteText:
      'M.E.G. Entry #000: A solitary Filament Strider haunts the outer hallways. It hunts sprinting footsteps—stop running when you hear dry chitin clicks and do not drop your guard if it steps out of sight.',
  },
  {
    id: 1,
    name: 'The Yellow Office',
    survivalClass: 'Class 2',
    biome: 'lobby',
    archetype: 'office_maze',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'An enormous endless office complex of stained yellow wallpaper, damp beige carpets, cubicles, broken computers, fallen ceiling tiles, and impossibly huge interior halls.',
    loreNoteText:
      'M.E.G. Office Memo #01: This sector appears completely deserted—no confirmed hostiles inside. Flip all three hidden electrical switches amidst the humming cubicles to unbolt the Emergency Exit.',
  },
  {
    id: 2,
    name: 'The Flooded Basement',
    survivalClass: 'Class 3',
    biome: 'flooded',
    archetype: 'pipe_tunnels',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [{ kind: 'pipe_maw', count: 2 }],
    description:
      'A vast underground maintenance facility of concrete walls, exposed steam pipes, rusty metal doors, drainage tunnels, and submerged corridors.',
    loreNoteText:
      'M.E.G. Maintenance Log #02: Blind Pipe-Maw Lurkers hunt water splashes using acoustic sonar clicks. Crouch-wade quietly, operate the Pump Valve to drain tunnels, and restore 2 breakers.',
  },
  {
    id: 3,
    name: 'The Endless Hotel',
    survivalClass: 'Class 3',
    biome: 'hotel',
    archetype: 'hotel',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [],
    description:
      'A gigantic abandoned hotel with hundreds of identical doors, reception desks, impossible furniture rooms, a grand chandelier ballroom, and warping doorways.',
    loreNoteText:
      'M.E.G. Guest Ledger #03: Uninhabited yet deeply disorienting. Some suite doors warp to distant wings. Find the Room Breakers to power the Service Elevator.',
  },
  {
    id: 4,
    name: 'The Parking Structure',
    survivalClass: 'Class 4',
    biome: 'warehouse',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'deck_jackal', count: 2 }],
    description:
      'An enormous multi-deck underground parking garage with ramps, rows of abandoned vehicles, concrete pillars, painted arrows, and hidden maintenance corridors.',
    loreNoteText:
      'M.E.G. Security Log #04: Deck Jackals stalk between parked sedans, their amber eyes catching flashlight beams down open bays. Cut your beam behind cars and gather 3 Access Cards.',
  },
  {
    id: 5,
    name: 'The Abandoned Shopping Mall',
    survivalClass: 'Class 4',
    biome: 'office',
    archetype: 'poolrooms',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'showroom_mannequin', count: 1 }],
    description:
      'An enormous dead shopping mall with an open central atrium, decorative fountain, escalators, overturned food court tables, broken neon signs, and dark shop windows.',
    loreNoteText:
      'M.E.G. Mall Broadcast #05: One Showroom Mannequin refuses to stay behind storefront glass. Keep your eyes locked on it while backing away—it moves only when unwatched.',
  },
  {
    id: 6,
    name: 'The Poolrooms',
    survivalClass: 'Class 3',
    biome: 'poolrooms',
    archetype: 'poolrooms',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'An enormous network of indoor swimming pools with crystal-clear turquoise water, white/light-blue tiles, arches, pillars, underwater tunnels, and dark towering ceilings.',
    loreNoteText:
      'M.E.G. Poolrooms Log #06: No hostile entities recorded here—only echoing tile chambers and warm deep pools. Swim through submerged passages and activate the 3 Symbol Pedestals.',
  },
  {
    id: 7,
    name: 'The Abandoned Waterpark',
    survivalClass: 'Class 3',
    biome: 'poolrooms',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [{ kind: 'chlorine_leech', count: 1 }],
    description:
      'A massive indoor waterpark of giant empty slides, broken wave pools, lazy rivers, lifeguard towers, locker rooms, and leaking ceilings.',
    loreNoteText:
      'M.E.G. Waterpark Log #07: Listen for wet gill-wheezes beneath fiberglass slides—a Chlorine Leech-Husk lurks in deeper basins. Stick to elevated dry walkways when possible.',
  },
  {
    id: 8,
    name: 'The Underground Subway',
    survivalClass: 'Class 4',
    biome: 'electrical',
    archetype: 'pipe_tunnels',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [{ kind: 'third_rail_wretch', count: 2 }],
    description:
      'An endless underground subway network with multiple platforms, abandoned trains, flickering signs, ticket machines, impossible station clocks, and dark tunnels.',
    loreNoteText:
      'M.E.G. Transit Log #08: Third-Rail Wretches fuse copper coils into the dark platforms and investigate tripped breakers. Clear an escape lane before flipping station switches.',
  },
  {
    id: 9,
    name: 'The Abandoned School',
    survivalClass: 'Class 4',
    biome: 'office',
    archetype: 'office_maze',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'A gigantic deserted school spanning classrooms, locker hallways, gymnasium, library, cafeteria, science labs, teacher offices, and a hidden archive.',
    loreNoteText:
      'M.E.G. School Note #09: Completely empty classrooms and silent gyms—yet chalk dust hangs in the air as if lessons ended moments ago. Gather 3 missing classroom keys.',
  },
  {
    id: 10,
    name: 'The Infinite Server Facility',
    survivalClass: 'Class 5',
    biome: 'electrical',
    archetype: 'bunker',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'cryo_phantom', count: 2 }],
    description:
      'A gigantic underground computer facility filled with endless server racks, blue and red status LEDs, cooling towers, cable floors, and sudden power blackouts.',
    loreNoteText:
      'M.E.G. Server Log #10 [EXTREME THREAT]: Cryo-Arc Phantoms prowl server aisles and accelerate in darkness. Blast sustained Flashlight [F] directly into their halogen jaws to stun them!',
  },
  {
    id: 11,
    name: 'The Red Factory',
    survivalClass: 'Class 4',
    biome: 'crimson',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'slag_foreman', count: 2 }],
    description:
      'A massive abandoned industrial factory bathed in dark red emergency lighting, steam-filled corridors, tall chimneys, moving conveyor belts, and towering machinery.',
    loreNoteText:
      'M.E.G. Factory Log #11: Slag-Grate Foremen charge relentlessly down open conveyor bays, but their iron bulk pivots slowly—bait charges sideways around foundry machinery.',
  },
  {
    id: 12,
    name: 'The Abandoned Hospital',
    survivalClass: 'Class 4',
    biome: 'office',
    archetype: 'office_maze',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'paging_orderly', count: 1 }],
    description:
      'An enormous deserted hospital with sterile white corridors, patient rooms, reception, operating theatres, medical storage, wheelchairs, and sealed restricted wings.',
    loreNoteText:
      'M.E.G. Medical Record #12: Listen for a squeaking IV pole caster wheel—The Paging Orderly tracks injured survivors from afar. Keep wounds bandaged with Medkits [2].',
  },
  {
    id: 13,
    name: 'The Infinite Library',
    survivalClass: 'Class 3',
    biome: 'hotel',
    archetype: 'hotel',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'A gigantic multi-floor library of impossibly tall bookshelves, wooden staircases, secret reading rooms, dusty light shafts, and voids without a ceiling.',
    loreNoteText:
      'M.E.G. Archive Note #13: Silent, uninhabited stacks stretching upward into dust light. Collect the 3 Ancient Symbol Tomes in peace—though watch footing on lofty stairways.',
  },
  {
    id: 14,
    name: 'The Abandoned Airport',
    survivalClass: 'Class 4',
    biome: 'city',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'terminal_attendant', count: 1 }],
    description:
      'An enormous nocturnal airport terminal with flickering departure boards, check-in desks, security gates, baggage carousels, and parked aircraft visible outside giant windows.',
    loreNoteText:
      'M.E.G. Transit Notice #14: A Terminal Attendant patrols security gates and baggage carousels. Crouch behind check-in desks to stay clear of its long concourse sightlines.',
  },
  {
    id: 15,
    name: 'The Underground Forest',
    survivalClass: 'Class 4',
    biome: 'cavern',
    archetype: 'cavern',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'bark_stag', count: 1 }],
    description:
      'An enormous fog-drenched subterranean forest beneath an artificial concrete ceiling — towering roots, glowing plants, abandoned cabins pierced by trees, streams, and caves.',
    loreNoteText:
      'M.E.G. Survey #15: Watch for faint turquoise glowing chests among dark roots—The Bark-Borer Stag blends into trunks until disturbed by sprinting or bright beams.',
  },
  {
    id: 16,
    name: 'The Neon Arcade',
    survivalClass: 'Class 4',
    biome: 'carnival',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'ticket_jester', count: 1 }],
    description:
      'A gigantic abandoned arcade of neon signage, patterned carpet, rows of arcade cabinets, prize counters, racing sims, dance machines, party rooms, and hidden maintenance halls.',
    loreNoteText:
      'M.E.G. Arcade Log #16: Activating arcade breaker tokens draws The Ticket-Booth Jester out of prize closets. Grab your token and slip quickly around cabinet rows.',
  },
  {
    id: 17,
    name: 'The Frozen Complex',
    survivalClass: 'Class 4',
    biome: 'poolrooms',
    archetype: 'bunker',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'A vast frozen underground facility of snow-drifted corridors, slick ice chambers, frosted windows, refrigerated storage vaults, and sudden blizzard gusts.',
    loreNoteText:
      'M.E.G. Cryo Note #17: No lifeforms survive the subzero blackout here—only howling air vents and cracking ice walls. Restore 3 heating cores across the frost vaults.',
  },
  {
    id: 18,
    name: 'The Endless Desert',
    survivalClass: 'Class 4',
    biome: 'suburbs',
    archetype: 'cavern',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'sun_nomad', count: 1 }],
    description:
      'A gigantic indoor desert of rolling dunes bathed in blazing artificial orange sunlight, buried ruins, dry riverbeds, distant towers, and subterranean chambers.',
    loreNoteText:
      'M.E.G. Dune Survey #18: Stay inside low dune troughs and ruin walls—The Sun-Bleached Nomad spots exposed silhouettes across open ridges from afar.',
  },
  {
    id: 19,
    name: 'The Abandoned Amusement Park',
    survivalClass: 'Class 5',
    biome: 'carnival',
    archetype: 'night_city',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'midway_harvester', count: 2 }],
    description:
      'A huge deserted theme park featuring a towering Ferris wheel, roller coaster tracks, central plaza carousel, ticket booths, game stalls, and backlot maintenance rooms.',
    loreNoteText:
      'M.E.G. Midway Log #19: Midway Harvesters stalk the carousel plaza and race toward freshly powered Ride Breakers. Cut through maintenance alleys after tripping switches.',
  },
  {
    id: 20,
    name: 'The Giant Underground Tunnels',
    survivalClass: 'Class 5',
    biome: 'pipes',
    archetype: 'pipe_tunnels',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'borehole_colossus', count: 2 }],
    description:
      'Colossal interconnected subterranean bores with massive concrete pillars, industrial bridges over dark water channels, railway tracks, abandoned vehicles, and deep vertical shafts.',
    loreNoteText:
      'M.E.G. Tunnel Log #20 [EXTREME THREAT]: Borehole Colossi charge fiercely along main railway bores—stick to narrow side maintenance shafts when their heavy footsteps shake the tracks.',
  },
  {
    id: 21,
    name: 'The Underwater Research Facility',
    survivalClass: 'Class 4',
    biome: 'flooded',
    archetype: 'bunker',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'bathysphere_husk', count: 1 }],
    description:
      'A massive abyssal research station with thick observation windows overlooking deep dark water, flooded laboratories, a submarine docking bay, and pressure alarms.',
    loreNoteText:
      'M.E.G. Abyss Log #21: Listen for rhythmic scuba regulator bubbles and heavy brass dive-boots. The Bathysphere Husk is slow—use observation loop halls to outmaneuver it.',
  },
  {
    id: 22,
    name: 'The Infinite Mansion',
    survivalClass: 'Class 4',
    biome: 'hotel',
    archetype: 'hotel',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'A gigantic abandoned mansion with grand staircases, chandeliers, ballrooms, libraries, watching portraits, secret corridors, and impossible room connections.',
    loreNoteText:
      'M.E.G. Estate Ledger #22: Eerily vacant despite watching portraits and warm candle chandeliers. Search hidden hallways calmly for 3 Brass Mansion Keys.',
  },
  {
    id: 23,
    name: 'The Crystal Caverns',
    survivalClass: 'Class 4',
    biome: 'cavern',
    archetype: 'cavern',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'quartz_scavenger', count: 1 }],
    description:
      'Enormous underground caverns illuminated by towering violet and turquoise crystals, natural stone bridges across deep subterranean lakes, waterfalls, and ancient ruins.',
    loreNoteText:
      'M.E.G. Speleo Log #23: A Quartz Scavenger curls motionless amidst violet geodes—listen for glassy tuning-fork hums before crossing narrow stone lake bridges.',
  },
  {
    id: 24,
    name: 'The Abandoned City',
    survivalClass: 'Class 4',
    biome: 'city',
    archetype: 'night_city',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'An enormous motionless metropolis frozen under unchanging artificial daylight — skyscrapers, central plaza fountains, rooftop gardens, traffic lights, and empty apartments.',
    loreNoteText:
      'M.E.G. Metro Survey #24: Population zero. Traffic lights cycle over empty avenues in eerie calm. Collect 3 City Access Cards to reach the Skyscraper Penthouse Exit.',
  },
  {
    id: 25,
    name: 'The Red Void',
    survivalClass: 'Class 5',
    biome: 'crimson',
    archetype: 'void_liminal',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'meridian_watchman', count: 1 }],
    description:
      'A surreal crimson-and-black abyss of suspended floating platforms, impossible staircases rising through darkness, distorted gravity zones, and impossible structures.',
    loreNoteText:
      'M.E.G. Anomaly #25: A Meridian Watchman orbits suspended Reality Pylons to brass chime rhythms. Wait for its pendulum circuit to rotate past before bridging gaps.',
  },
  {
    id: 26,
    name: 'The Forgotten Temple',
    survivalClass: 'Class 4',
    biome: 'cavern',
    archetype: 'cavern',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'basalt_hierophant', count: 1 }],
    description:
      'A gigantic subterranean temple of towering stone pillars, ancient statues, water channels, echoing ceremonial halls, carved wall runes, and a mysterious central sanctum.',
    loreNoteText:
      'M.E.G. Expedition #26: Operating temple valves and rune seals alerts The Basalt Hierophant. Slip behind carved limestone columns to break its pursuit.',
  },
  {
    id: 27,
    name: 'The Abandoned Laboratory',
    survivalClass: 'Class 4',
    biome: 'electrical',
    archetype: 'bunker',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'specimen_27', count: 2 }],
    description:
      'A colossal secret research facility split into containment wings, glass observation rooms, control centers, lockdown security sectors, and abandoned experiments.',
    loreNoteText:
      'M.E.G. Dossier #27: Two Specimens breached containment and trace low-health survivors by scent. Scout glass observation corridors cleanly before opening lockdown doors.',
  },
  {
    id: 28,
    name: 'The White Infinity',
    survivalClass: 'Class 4',
    biome: 'void',
    archetype: 'office_maze',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [],
    description:
      'An endless blinding-white expanse of minimalist halls, impossible geometric chambers, eerie silence, shifting room layouts, and stark solitary black doors.',
    loreNoteText:
      'M.E.G. Anomaly #28: Total acoustic solitude before the Abyssal Endgame. Follow subtle architectural anomalies and black doors to align 3 White Prism Keys.',
  },
  {
    id: 29,
    name: 'The Black Cathedral',
    survivalClass: 'Class 5',
    biome: 'darkness',
    archetype: 'void_liminal',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'nave_warden', count: 2 }],
    description:
      'An abyssal cathedral soaring into shadow with colossal black pillars, giant red-and-purple stained glass windows, suspended walkways, staircases, and echoing chimes.',
    loreNoteText:
      'M.E.G. Warning #29 [EXTREME THREAT]: Six-winged Nave Wardens sweep the grand aisles. Hug perimeter colonnades or sear their stained-glass visage with sustained beams!',
  },
  {
    id: 30,
    name: 'The Last Room',
    survivalClass: 'Class Deadzone',
    biome: 'void',
    archetype: 'void_liminal',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [{ kind: 'architect_sentinel', count: 2 }],
    description:
      'Level 30 — Begins as an endless empty white corridor before fracturing into floating structures, impossible staircases, fragments of prior levels, and the Final Boss sanctum.',
    loreNoteText:
      'M.E.G. Final Record #30 [APEX DEADZONE]: Gather 3 Memory Relics guarded by Marble Sentinels, overload The Architect chest core with your Flashlight [F], and open The Last Door.',
  },
  {
    id: 31,
    name: 'Roller Rink',
    survivalClass: 'Class 2',
    biome: 'carnival',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [
      { kind: 'partygoer', count: 2 },
      { kind: 'smiler', count: 1 },
    ],
    description:
      'UV-lit retro carpet halls and polished skating floors echoing with warped synthpop.',
    loreNoteText:
      'M.E.G. Entry #031: Avoid the disco alcoves when Partygoers patrol the center lane.',
  },
  {
    id: 32,
    name: 'Forest of Skeletons',
    survivalClass: 'Class 4',
    biome: 'darkness',
    archetype: 'cavern',
    objective: 'noclip_rift',
    requiredFuses: 0,
    entities: [
      { kind: 'shadow', count: 3 },
      { kind: 'howler', count: 1 },
    ],
    description:
      'Twisted bleached tree trunks crowded so tightly they form a suffocating subterranean labyrinth.',
    loreNoteText:
      'M.E.G. Entry #032: Keep your flashlight beam focused ahead; shadows weave swiftly between trunks.',
  },
  {
    id: 33,
    name: 'Endless Mall',
    survivalClass: 'Class 2',
    biome: 'office',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [
      { kind: 'skinstealer', count: 2 },
      { kind: 'partygoer', count: 1 },
    ],
    description:
      'Shuttered 1990s shopping concourses bathed in dim skylight glow and eerie elevator muzak.',
    loreNoteText:
      'M.E.G. Entry #033: Restore power to the service escalator with three mall breaker fuses.',
  },
  {
    id: 34,
    name: 'Sewer Overflow',
    survivalClass: 'Class 4',
    biome: 'flooded',
    archetype: 'pipe_tunnels',
    objective: 'exit_door',
    requiredFuses: 0,
    entities: [
      { kind: 'howler', count: 3 },
      { kind: 'smiler', count: 1 },
    ],
    description:
      'Slick brick drainage tunnels knee-deep in dark runoff, echoing with echoing splashes.',
    loreNoteText:
      'M.E.G. Entry #034: Howlers track noise through the water. Sprint only when you have a clear escape lane.',
  },
  {
    id: 35,
    name: 'Empty Car Park',
    survivalClass: 'Class 3',
    biome: 'warehouse',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [
      { kind: 'smiler', count: 2 },
      { kind: 'skinstealer', count: 2 },
    ],
    description:
      'Endless underground concrete parking decks with numbered pillars and dead fluorescent bays.',
    loreNoteText:
      'M.E.G. Entry #035: Pillar shadows conceal Smilers — sweep corners with your beam before stepping out.',
  },
  {
    id: 36,
    name: 'The Airport',
    survivalClass: 'Class 1',
    biome: 'office',
    archetype: 'office_maze',
    objective: 'exit_door',
    requiredFuses: 0,
    entities: [
      { kind: 'skinstealer', count: 1 },
      { kind: 'shadow', count: 1 },
    ],
    description:
      'Deserted departure terminals, motionless baggage carousels, and endless rows of vinyl waiting chairs.',
    loreNoteText:
      'M.E.G. Entry #036: Gate B-37 leads directly into the submerged ceramic halls.',
  },
  {
    id: 37,
    name: 'Sublime (The Poolrooms)',
    survivalClass: 'Class 1',
    biome: 'poolrooms',
    archetype: 'poolrooms',
    objective: 'noclip_rift',
    requiredFuses: 0,
    entities: [{ kind: 'shadow', count: 1 }],
    description:
      'Iconic pristine white-and-aqua ceramic chambers filled with warm, rippling turquoise pools and surreal diffused daylight.',
    loreNoteText:
      'M.E.G. Entry #037: Deceptively serene. Deep water slows footsteps, and rare ripples still move without a breeze.',
  },
  {
    id: 38,
    name: 'Crimson Run (Level !)',
    survivalClass: 'Class 5',
    biome: 'crimson',
    archetype: 'crimson_run',
    objective: 'escape_chase',
    requiredFuses: 0,
    entities: [
      { kind: 'howler', count: 2 },
      { kind: 'partygoer', count: 2 },
    ],
    description:
      'RUN FOR YOUR LIFE. A blazing red emergency-lit hospital corridor packed with overturned carts and relentless pursuers.',
    loreNoteText:
      'M.E.G. URGENT: DO NOT STOP! Sprint forward, weave past obstacles, and dive through the green exit gate!',
  },
  {
    id: 39,
    name: 'The Enchanted Forest',
    survivalClass: 'Class 2',
    biome: 'cavern',
    archetype: 'cavern',
    objective: 'noclip_rift',
    requiredFuses: 0,
    entities: [
      { kind: 'shadow', count: 2 },
      { kind: 'skinstealer', count: 1 },
    ],
    description:
      'Bioluminescent turquoise groves beneath an impenetrable canopy of fog and twisted moss.',
    loreNoteText:
      'M.E.G. Entry #039: Strange chimes drift from the deeper grove; stay on the glowing path.',
  },
  {
    id: 40,
    name: 'Roller Disco Arcade',
    survivalClass: 'Class 2',
    biome: 'carnival',
    archetype: 'office_maze',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [
      { kind: 'partygoer', count: 2 },
      { kind: 'smiler', count: 1 },
    ],
    description:
      'Checkered neon corridors lined with dead claw machines and balloons that drift against the draft.',
    loreNoteText:
      'M.E.G. Entry #040: Never touch red balloons floating alone in hallways.',
  },
  {
    id: 41,
    name: 'Black Lake',
    survivalClass: 'Class 3',
    biome: 'flooded',
    archetype: 'poolrooms',
    objective: 'exit_door',
    requiredFuses: 0,
    entities: [
      { kind: 'shadow', count: 2 },
      { kind: 'smiler', count: 1 },
    ],
    description:
      'Mirror-still obsidian water enclosed by tall tiled monoliths and cold pale light shafts.',
    loreNoteText:
      'M.E.G. Entry #041: Your reflection lags half a second behind your actual movement.',
  },
  {
    id: 42,
    name: 'Horizon',
    survivalClass: 'Class 2',
    biome: 'city',
    archetype: 'night_city',
    objective: 'noclip_rift',
    requiredFuses: 0,
    entities: [
      { kind: 'skinstealer', count: 2 },
      { kind: 'shadow', count: 1 },
    ],
    description:
      'A desolate coastal highway suspended between black sea mist and dead neon billboards.',
    loreNoteText:
      'M.E.G. Entry #042: Every billboard reads the exact timestamp on your camcorder.',
  },
  {
    id: 43,
    name: 'Water World',
    survivalClass: 'Class 3',
    biome: 'poolrooms',
    archetype: 'poolrooms',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [
      { kind: 'howler', count: 1 },
      { kind: 'shadow', count: 2 },
    ],
    description:
      'Decaying aquatic theme park ruins submerged under echoing chlorined basins and dripping walkways.',
    loreNoteText:
      'M.E.G. Entry #043: Locate two pump fuses to unseal the dry maintenance hatch.',
  },
  {
    id: 44,
    name: 'Retail Hell',
    survivalClass: 'Class 4',
    biome: 'lobby',
    archetype: 'warehouse',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [
      { kind: 'skinstealer', count: 2 },
      { kind: 'partygoer', count: 2 },
    ],
    description:
      'Blindingly sterile big-box store aisles repeating infinitely with warped loudspeaker intercom static.',
    loreNoteText:
      'M.E.G. Entry #044: Employees here are not human. Keep shelves between you and patrol lines.',
  },
  {
    id: 45,
    name: 'Deep Ocean Lab',
    survivalClass: 'Class 4',
    biome: 'electrical',
    archetype: 'bunker',
    objective: 'collect_fuses',
    requiredFuses: 3,
    entities: [
      { kind: 'smiler', count: 2 },
      { kind: 'howler', count: 2 },
    ],
    description:
      'Pressurized steel research tubes groaning under crushing unseen ocean pressure.',
    loreNoteText:
      'M.E.G. Entry #045: Flashing red beacons mark active breach zones.',
  },
  {
    id: 46,
    name: 'Arabian Desert Night',
    survivalClass: 'Class 3',
    biome: 'suburbs',
    archetype: 'cavern',
    objective: 'noclip_rift',
    requiredFuses: 0,
    entities: [
      { kind: 'shadow', count: 2 },
      { kind: 'skinstealer', count: 2 },
    ],
    description:
      'Cold starless sandstone canyons and ruined adobe arches swept by silent black sand.',
    loreNoteText:
      'M.E.G. Entry #046: Footprints vanish behind you within seconds.',
  },
  {
    id: 47,
    name: 'Snake Forest',
    survivalClass: 'Class 4',
    biome: 'cavern',
    archetype: 'pipe_tunnels',
    objective: 'exit_door',
    requiredFuses: 0,
    entities: [
      { kind: 'howler', count: 3 },
      { kind: 'shadow', count: 1 },
    ],
    description:
      'Winding root-choked earthen tunnels where gnarled branches scrape against your shoulders.',
    loreNoteText:
      'M.E.G. Entry #047: Stay vigilant at every fork — Howlers circle in pairs.',
  },
  {
    id: 48,
    name: 'Sunset Beach',
    survivalClass: 'Class 1',
    biome: 'poolrooms',
    archetype: 'poolrooms',
    objective: 'noclip_rift',
    requiredFuses: 0,
    entities: [{ kind: 'shadow', count: 1 }],
    description:
      'An uncanny indoor shoreline bathed in frozen golden-cyan twilight and gentle artificial surf.',
    loreNoteText:
      'M.E.G. Entry #048: Catch your breath and restore your sanity before the deep midpoint levels.',
  },
  {
    id: 49,
    name: 'Trench Warfare',
    survivalClass: 'Class 5',
    biome: 'pipes',
    archetype: 'pipe_tunnels',
    objective: 'escape_chase',
    requiredFuses: 0,
    entities: [
      { kind: 'howler', count: 3 },
      { kind: 'smiler', count: 2 },
    ],
    description:
      'Muddy corrugated trenches echoing with distant concussions and blinding flare-light flickers.',
    loreNoteText:
      'M.E.G. Entry #049: Push forward through the trench network without hesitating.',
  },
  {
    id: 50,
    name: 'Moribund Highway',
    survivalClass: 'Class 3',
    biome: 'hotel',
    archetype: 'hotel',
    objective: 'collect_fuses',
    requiredFuses: 2,
    entities: [
      { kind: 'skinstealer', count: 2 },
      { kind: 'smiler', count: 2 },
    ],
    description:
      'A desolate roadside motel and highway overpass frozen in endless damp dusk.',
    loreNoteText:
      'M.E.G. Entry #050: Halfway mark reached. Motel rooms hide valuable Almond Water and fuses.',
  },
];

// Generate remaining curated levels 51..99 with authentic lore inspirations & distinct gameplay
const EXTRA_LEVEL_SPECS: Array<{
  id: number;
  name: string;
  survivalClass: string;
  biome: BiomeId;
  archetype: ArchetypeId;
  objective: ObjectiveKind;
  requiredFuses: number;
  entities: Array<{ kind: EntityKind | string; count: number }>;
  description: string;
  note: string;
}> = [
  { id: 51, name: 'The Forgotten City', survivalClass: 'Class 2', biome: 'city', archetype: 'night_city', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'skinstealer', count: 2 }, { kind: 'shadow', count: 1 }], description: 'Colossal marble-and-glass ruins of a forgotten metropolis stretching into fog.', note: 'Keep to the lit plazas.' },
  { id: 52, name: 'Destination Reached (School)', survivalClass: 'Class 3', biome: 'office', archetype: 'office_maze', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'partygoer', count: 2 }, { kind: 'skinstealer', count: 1 }], description: 'Infinite locked school lockers, scuffed linoleum, and echoing distant bells.', note: 'Check locker alcoves to break line of sight.' },
  { id: 53, name: 'Alone', survivalClass: 'Class 2', biome: 'hotel', archetype: 'hotel', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'shadow', count: 2 }], description: 'An eerie empty house whose hallways stretch ten times longer than its exterior.', note: 'Sanity slips quietly in empty rooms.' },
  { id: 54, name: 'Stairwell Of Spirals', survivalClass: 'Class 4', biome: 'warehouse', archetype: 'bunker', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'smiler', count: 2 }, { kind: 'howler', count: 2 }], description: 'Concrete stairwell landings spiraling past numbered grey steel doors.', note: 'Three breaker cores unbolt the roof access.' },
  { id: 55, name: 'Pit Stop', survivalClass: 'Class 3', biome: 'suburbs', archetype: 'night_city', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'howler', count: 2 }, { kind: 'smiler', count: 1 }], description: 'A lonely desert roadside gas station and service bay beneath a starless sky.', note: 'Watch the fuel pumps and shadowed bays.' },
  { id: 56, name: 'Frostbite', survivalClass: 'Class 4', biome: 'flooded', archetype: 'bunker', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'shadow', count: 3 }, { kind: 'howler', count: 1 }], description: 'Sub-zero icebound corridors coated in rime frost and freezing mist.', note: 'Keep moving so your vision does not frost over.' },
  { id: 57, name: 'Diurnal Art Gallery', survivalClass: 'Class 2', biome: 'hotel', archetype: 'hotel', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'skinstealer', count: 2 }, { kind: 'shadow', count: 1 }], description: 'Velvet-draped exhibition halls hung with portraits whose eyes follow your beam.', note: 'Do not linger in front of blank canvases.' },
  { id: 58, name: 'Water Wonder', survivalClass: 'Class 3', biome: 'poolrooms', archetype: 'poolrooms', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'howler', count: 2 }, { kind: 'skinstealer', count: 1 }], description: 'Decaying indoor waterslide bathhouse with slick ceramic channels and echoes.', note: 'Watch blind corners around tiled pools.' },
  { id: 59, name: 'Drownsong', survivalClass: 'Class 4', biome: 'flooded', archetype: 'warehouse', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'shadow', count: 2 }, { kind: 'smiler', count: 2 }], description: 'Submerged timber chambers humming with muffled underwater chords.', note: 'Find two waterproof fuses to unlock the hatch.' },
  { id: 60, name: 'The Baywalk', survivalClass: 'Class 2', biome: 'flooded', archetype: 'poolrooms', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'shadow', count: 2 }, { kind: 'skinstealer', count: 1 }], description: 'Misty coastal boardwalks over shallow tide channels.', note: 'Your EMF tracker cuts cleanly through the fog.' },
  { id: 61, name: 'Backrooms Country Club', survivalClass: 'Class 3', biome: 'hotel', archetype: 'hotel', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'smiler', count: 2 }, { kind: 'howler', count: 2 }], description: 'Abandoned resort lounges, marble columns, and unlit dining halls.', note: 'Power up the service exit with three fuses.' },
  { id: 62, name: 'Jungle Backyard', survivalClass: 'Class 3', biome: 'cavern', archetype: 'cavern', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'skinstealer', count: 2 }, { kind: 'shadow', count: 2 }], description: 'Overgrown brutalist backyard choked by dark vines under damp mist.', note: 'Follow bioluminescent markers toward the exit tear.' },
  { id: 63, name: 'Tranquility', survivalClass: 'Class 1', biome: 'poolrooms', archetype: 'poolrooms', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'shadow', count: 1 }], description: 'Vaulted pastel bathhouses filled with gentle echoing water drops.', note: 'Recover Almond Water reserves while exploring.' },
  { id: 64, name: 'The Lurking Darkness', survivalClass: 'Class 5', biome: 'darkness', archetype: 'bunker', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'smiler', count: 3 }, { kind: 'shadow', count: 2 }], description: 'An unlit subterranean vault where even flashlight beams seem compressed.', note: 'Flashlight stuns Smilers briefly — aim true!' },
  { id: 65, name: 'Bloodstained Garden', survivalClass: 'Class 5', biome: 'crimson', archetype: 'crimson_run', objective: 'escape_chase', requiredFuses: 0, entities: [{ kind: 'howler', count: 3 }, { kind: 'skinstealer', count: 2 }], description: 'Emergency-lit crimson corridors echoing with alarms. Keep sprinting!', note: 'Sprint past obstacles without hesitation.' },
  { id: 66, name: 'Exhibit (Dark Carnival)', survivalClass: 'Class 4', biome: 'carnival', archetype: 'night_city', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'partygoer', count: 3 }, { kind: 'smiler', count: 1 }], description: 'Rotting striped exhibit tents, crooked mirrors, and calliope music in the mist.', note: 'Power the exit turnstile; avoid laughing silhouettes.' },
  { id: 67, name: 'Bakery Desire', survivalClass: 'Class 3', biome: 'pipes', archetype: 'hotel', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'skinstealer', count: 2 }, { kind: 'howler', count: 1 }], description: 'Warm soot-covered brick bakery kitchens smelling of burnt sugar and ash.', note: 'Stealth past patrol routes around kitchen islands.' },
  { id: 68, name: 'Theater The Eater', survivalClass: 'Class 4', biome: 'carnival', archetype: 'hotel', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'partygoer', count: 2 }, { kind: 'skinstealer', count: 2 }], description: 'An endless velvet movie theater filled with dead projector hum and empty seats.', note: 'Two circuit fuses unlock the projection exit.' },
  { id: 69, name: 'Road Trip of Affliction', survivalClass: 'Class 4', biome: 'suburbs', archetype: 'night_city', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'smiler', count: 3 }, { kind: 'shadow', count: 1 }], description: 'A fog-shrouded midnight interstate lined with rusted guardrails and streetlamps.', note: 'Stay sharp near shadowed shoulders.' },
  { id: 70, name: 'Froidetown', survivalClass: 'Class 3', biome: 'city', archetype: 'night_city', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'howler', count: 2 }, { kind: 'smiler', count: 2 }], description: 'Snow-choked quiet mountain town streets under pale freezing streetlights.', note: 'Collect three breaker fuses to unseal the town hall exit.' },
  { id: 71, name: 'Void Basement', survivalClass: 'Class 5', biome: 'darkness', archetype: 'pipe_tunnels', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'smiler', count: 3 }, { kind: 'howler', count: 2 }], description: 'Cramped foundation pipes submerged in ink-black shadow.', note: 'Use hiding closets whenever multiple Smilers converge.' },
  { id: 72, name: 'The Pit', survivalClass: 'Class 4', biome: 'cavern', archetype: 'cavern', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'shadow', count: 2 }, { kind: 'smiler', count: 1 }], description: 'Deep stone excavation chasm with narrow maintenance bridges.', note: 'Collect two generator fuses.' },
  { id: 73, name: 'The Redlands', survivalClass: 'Class 5', biome: 'crimson', archetype: 'crimson_run', objective: 'escape_chase', requiredFuses: 0, entities: [{ kind: 'howler', count: 3 }, { kind: 'partygoer', count: 2 }], description: 'Scarlet-drenched endless corridors pulsating like a living heartbeat.', note: 'Do not look back. Sprint straight through the gauntlet.' },
  { id: 74, name: 'Stage Fright', survivalClass: 'Class 4', biome: 'carnival', archetype: 'hotel', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'partygoer', count: 3 }, { kind: 'shadow', count: 1 }], description: 'Empty velvet auditoriums and dressing rooms lit by cracked vanity bulbs.', note: 'Hide when spotlights flicker.' },
  { id: 75, name: 'Liminality', survivalClass: 'Class 3', biome: 'lobby', archetype: 'office_maze', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'shadow', count: 2 }, { kind: 'howler', count: 2 }], description: 'Pure uncanny liminal rooms stitching together empty malls, halls, and waiting rooms.', note: 'Follow the EMF signal toward the exit.' },
  { id: 76, name: 'Charwood Brink', survivalClass: 'Class 4', biome: 'cavern', archetype: 'cavern', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'skinstealer', count: 2 }, { kind: 'smiler', count: 1 }], description: 'Charred woodland ruins and ash-covered stone paths.', note: 'Keep your flashlight charged.' },
  { id: 77, name: 'Oh, Shenandoah (Subway)', survivalClass: 'Class 3', biome: 'electrical', archetype: 'pipe_tunnels', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'howler', count: 2 }, { kind: 'smiler', count: 2 }], description: 'Connected subway tunnels and quiet rural depots stretching endlessly.', note: 'Weave through tight maintenance alcoves.' },
  { id: 78, name: 'Space Station', survivalClass: 'Class 4', biome: 'void', archetype: 'bunker', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'shadow', count: 3 }, { kind: 'smiler', count: 1 }], description: 'Silent pressurized hull corridors looking out onto starless pitch-black void.', note: 'Slot three power cells into the escape airlock.' },
  { id: 79, name: 'Ghosts in the Machine', survivalClass: 'Class 4', biome: 'electrical', archetype: 'bunker', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'skinstealer', count: 2 }, { kind: 'shadow', count: 2 }], description: 'Humming server corridors pulsing with CRT terminal static.', note: 'Locate the glowing rift near the mainframe.' },
  { id: 80, name: 'Sententia Oblita', survivalClass: 'Class 3', biome: 'hotel', archetype: 'hotel', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'skinstealer', count: 2 }, { kind: 'smiler', count: 2 }], description: 'Forgotten roadside motel wings and damp carpeted corridors.', note: 'Check open room alcoves for supplies.' },
  { id: 81, name: 'Afterhours Ending', survivalClass: 'Class 3', biome: 'office', archetype: 'office_maze', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'howler', count: 2 }, { kind: 'shadow', count: 2 }], description: 'Empty late-night corporate towers bathed in cold cubicle gloom.', note: 'Follow the EMF anomaly bearing.' },
  { id: 82, name: 'Self-Automated Trade', survivalClass: 'Class 4', biome: 'pipes', archetype: 'warehouse', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'howler', count: 3 }, { kind: 'skinstealer', count: 1 }], description: 'Clanking conveyor lines, oil drums, and automated factory halls.', note: 'Three heavy fuses power the main freight door.' },
  { id: 83, name: 'The Sunken Submarine', survivalClass: 'Class 4', biome: 'flooded', archetype: 'bunker', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'shadow', count: 3 }, { kind: 'smiler', count: 1 }], description: 'Half-flooded steel submarine bulkheads creaking under abyssal pressure.', note: 'Watch flooded hatches ahead.' },
  { id: 84, name: 'The Shifting Hedge Maze', survivalClass: 'Class 4', biome: 'cavern', archetype: 'cavern', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'howler', count: 2 }, { kind: 'partygoer', count: 2 }], description: 'Towering manicured garden hedges shifting quietly in mist.', note: 'Three stone cores unlock the gazebo gate.' },
  { id: 85, name: 'Brilliant Evermore', survivalClass: 'Class 4', biome: 'warehouse', archetype: 'night_city', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'skinstealer', count: 3 }, { kind: 'shadow', count: 1 }], description: 'Foggy shipping harbor containers and industrial floodlights.', note: 'Check container gaps carefully before sprinting.' },
  { id: 86, name: 'Rivergate Tower', survivalClass: 'Class 3', biome: 'city', archetype: 'night_city', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'smiler', count: 2 }, { kind: 'shadow', count: 2 }], description: 'Silent glass skybridges and neon-lit rooftops above an abyssal fog bank.', note: 'Power the express elevator with two fuses.' },
  { id: 87, name: 'Hallways of Time', survivalClass: 'Class 5', biome: 'hotel', archetype: 'hotel', objective: 'escape_chase', requiredFuses: 0, entities: [{ kind: 'howler', count: 3 }, { kind: 'shadow', count: 2 }], description: 'Antique wooden corridors trembling with ticking grandfather clocks.', note: 'Keep moving forward—do not get cornered!' },
  { id: 88, name: 'Muted Lake', survivalClass: 'Class 4', biome: 'flooded', archetype: 'poolrooms', objective: 'collect_fuses', requiredFuses: 2, entities: [{ kind: 'shadow', count: 3 }, { kind: 'smiler', count: 2 }], description: 'Mirror-still fog lake, sunken piers, and eerie quiet.', note: 'Two resonance cores stabilize the exit rift.' },
  { id: 89, name: 'Dreaded Park', survivalClass: 'Class 4', biome: 'suburbs', archetype: 'night_city', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'smiler', count: 3 }, { kind: 'howler', count: 1 }], description: 'Midnight city park paths lined with iron streetlamps and dark trees.', note: 'Stay near streetlamp pools.' },
  { id: 90, name: 'Newly Renovated Home', survivalClass: 'Class 3', biome: 'lobby', archetype: 'office_maze', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'partygoer', count: 2 }, { kind: 'skinstealer', count: 2 }], description: 'Uncanny freshly painted suburban rooms with empty drywall and dropcloths.', note: 'Restore power to the basement exit.' },
  { id: 91, name: 'But a Memory', survivalClass: 'Class 4', biome: 'cavern', archetype: 'cavern', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'shadow', count: 3 }, { kind: 'howler', count: 2 }], description: 'Faded twilight ruins where every whisper repeats softly.', note: 'Follow the pale green rift signal.' },
  { id: 92, name: 'Fallout Shelter', survivalClass: 'Class 5', biome: 'crimson', archetype: 'crimson_run', objective: 'escape_chase', requiredFuses: 0, entities: [{ kind: 'howler', count: 3 }, { kind: 'smiler', count: 2 }], description: 'Searing red blast-door bunker corridors shaking with siren alarms.', note: 'Weave clean through barricades and sprint!' },
  { id: 93, name: 'The Summit', survivalClass: 'Class 4', biome: 'void', archetype: 'void_liminal', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'shadow', count: 3 }, { kind: 'smiler', count: 2 }], description: 'Frozen mountain peak walkways suspended above an endless cloud sea.', note: 'Gather three stabilizer cores to activate the portal.' },
  { id: 94, name: 'Motion', survivalClass: 'Class 5', biome: 'suburbs', archetype: 'night_city', objective: 'noclip_rift', requiredFuses: 0, entities: [{ kind: 'partygoer', count: 2 }, { kind: 'shadow', count: 3 }], description: 'Uncanny stop-motion hills, silent toy-like houses, and a watchful floating castle.', note: 'Do not stop walking when night falls over the hills.' },
  { id: 95, name: 'Come, Sweet Agape', survivalClass: 'Class 5', biome: 'pipes', archetype: 'pipe_tunnels', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'howler', count: 3 }, { kind: 'smiler', count: 2 }], description: 'Surreal industrial catacombs humming with warm vapor.', note: 'Three heavy industrial fuses unseal the upper hatch.' },
  { id: 96, name: 'Solace', survivalClass: 'Class 4', biome: 'poolrooms', archetype: 'poolrooms', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'smiler', count: 2 }, { kind: 'shadow', count: 2 }], description: 'Quiet sunlit indoor bathhouse courtyard before the final three levels.', note: 'Use your flashlight sparingly.' },
  { id: 97, name: 'Lighthouse', survivalClass: 'Class 5', biome: 'flooded', archetype: 'poolrooms', objective: 'collect_fuses', requiredFuses: 3, entities: [{ kind: 'shadow', count: 3 }, { kind: 'smiler', count: 2 }], description: 'Flooded spiral stone galleries swept by a cold piercing beacon beam.', note: 'Three beacon fuses ignite the final ascent.' },
  { id: 98, name: 'Downtown Diner', survivalClass: 'Class 4', biome: 'carnival', archetype: 'hotel', objective: 'exit_door', requiredFuses: 0, entities: [{ kind: 'partygoer', count: 3 }, { kind: 'skinstealer', count: 2 }], description: 'A solitary 1950s checkered diner surrounded by infinite black void before Level 99.', note: 'Drink your last Almond Water. Level 99 lies beyond the kitchen door.' },
  { id: 99, name: 'Ghoul Town (The Threshold)', survivalClass: 'Class Deadzone', biome: 'void', archetype: 'void_liminal', objective: 'collect_fuses', requiredFuses: 4, entities: [{ kind: 'shadow', count: 3 }, { kind: 'smiler', count: 2 }, { kind: 'howler', count: 1 }], description: 'Level 99 — Abandoned twilight town & The Liminal Threshold. Align four Reality Anchors to noclip back to the Frontrooms.', note: 'M.E.G. Final Log: Activate all 4 Reality Anchors and step into the Extraction Rift to escape the Backrooms forever.' },
];

const LEVEL_DIMENSIONS: Record<number, { grid: number; cell: number; height: number }> = {
  0:  { grid: 29, cell: 4.4, height: 5.2 },
  1:  { grid: 31, cell: 4.2, height: 6.2 },
  2:  { grid: 25, cell: 3.6, height: 3.8 },
  3:  { grid: 31, cell: 4.1, height: 8.8 },
  4:  { grid: 33, cell: 4.6, height: 4.4 },
  5:  { grid: 35, cell: 4.5, height: 11.4 },
  6:  { grid: 31, cell: 4.4, height: 13.5 },
  7:  { grid: 35, cell: 4.5, height: 14.5 },
  8:  { grid: 33, cell: 4.2, height: 9.6 },
  9:  { grid: 33, cell: 4.0, height: 8.4 },
  10: { grid: 29, cell: 3.9, height: 12.0 },
  11: { grid: 35, cell: 4.6, height: 22.0 },
  12: { grid: 33, cell: 3.8, height: 7.4 },
  13: { grid: 31, cell: 4.2, height: 24.0 },
  14: { grid: 37, cell: 4.7, height: 16.5 },
  15: { grid: 33, cell: 4.4, height: 17.5 },
  16: { grid: 27, cell: 4.0, height: 8.6 },
  17: { grid: 27, cell: 3.9, height: 14.0 },
  18: { grid: 39, cell: 4.9, height: 16.5 },
  19: { grid: 37, cell: 4.7, height: 16.5 },
  20: { grid: 37, cell: 4.8, height: 23.0 },
  21: { grid: 29, cell: 4.2, height: 10.2 },
  22: { grid: 33, cell: 4.2, height: 13.0 },
  23: { grid: 35, cell: 4.6, height: 22.0 },
  24: { grid: 39, cell: 4.9, height: 18.5 },
  25: { grid: 35, cell: 4.6, height: 17.0 },
  26: { grid: 35, cell: 4.5, height: 24.0 },
  27: { grid: 33, cell: 4.1, height: 13.5 },
  28: { grid: 29, cell: 4.6, height: 20.0 },
  29: { grid: 35, cell: 4.8, height: 26.0 },
  30: { grid: 37, cell: 4.7, height: 21.0 },
};

function computeGridSize(id: number, archetype: ArchetypeId): number {
  if (LEVEL_DIMENSIONS[id]) return LEVEL_DIMENSIONS[id].grid;
  if (archetype === 'crimson_run') return 25;
  const base = 19 + Math.min(8, Math.floor(id / 6) * 2);
  return base % 2 === 0 ? base + 1 : base;
}

function tintColor(hex: number, id: number): number {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  const shift = ((id * 17) % 24) - 12;
  const clamp = (v: number) => Math.max(8, Math.min(245, v + shift));
  return (clamp(r) << 16) | (clamp(g) << 8) | clamp(b);
}

function buildLevelDefinition(seed: CuratedLevelSeed): LevelDefinition {
  const basePalette = BIOME_PALETTES[seed.biome];
  const palette: LevelPalette = {
    ...basePalette,
    wallColor: seed.id <= 30 ? basePalette.wallColor : tintColor(basePalette.wallColor, seed.id),
    floorColor: seed.id <= 30 ? basePalette.floorColor : tintColor(basePalette.floorColor, seed.id + 5),
    fogDensity: Math.min(0.115, basePalette.fogDensity + (seed.id > 30 ? 0.006 : 0)),
  };

  if (seed.id === 11) {
    palette.wallColor = 0x7a3434;
    palette.floorColor = 0x422a2a;
    palette.ceilingColor = 0x2e1818;
    palette.fogColor = 0x301010;
    palette.fogDensity = 0.026;
    palette.ambientIntensity = 0.56;
    palette.lightColor = 0xff6b5b;
  } else if (seed.id === 12) {
    palette.wallColor = 0xdce3ea;
    palette.floorColor = 0xb8c3cf;
    palette.ceilingColor = 0xe6ebf0;
    palette.fogColor = 0x2c3945;
    palette.fogDensity = 0.022;
    palette.lightColor = 0xdff5ff;
    palette.ambientIntensity = 0.68;
  } else if (seed.id === 13) {
    palette.wallColor = 0x73462c;
    palette.floorColor = 0x4f301e;
    palette.ceilingColor = 0x2a1c14;
    palette.fogColor = 0x261a12;
    palette.fogDensity = 0.022;
    palette.ambientIntensity = 0.56;
    palette.lightColor = 0xffdca0;
  } else if (seed.id === 14) {
    palette.wallColor = 0x62738a;
    palette.floorColor = 0x3e4959;
    palette.ceilingColor = 0x2b3647;
    palette.fogColor = 0x162133;
    palette.fogDensity = 0.021;
    palette.ambientIntensity = 0.58;
    palette.lightColor = 0xc4e8ff;
  } else if (seed.id === 15) {
    palette.wallColor = 0x415e40;
    palette.floorColor = 0x344a32;
    palette.ceilingColor = 0x4a5057;
    palette.fogColor = 0x1d3328;
    palette.fogDensity = 0.027;
    palette.ambientColor = 0x7fc4a8;
    palette.ambientIntensity = 0.56;
    palette.lightColor = 0x98fad4;
    palette.waterLevel = 0.12;
    palette.waterColor = 0x237d82;
  } else if (seed.id === 16) {
    palette.wallColor = 0x382b59;
    palette.floorColor = 0x241d42;
    palette.ceilingColor = 0x1a142e;
    palette.fogColor = 0x1e1036;
    palette.fogDensity = 0.024;
    palette.ambientColor = 0xa37df7;
    palette.ambientIntensity = 0.58;
    palette.lightColor = 0xf87185;
  } else if (seed.id === 17) {
    palette.wallColor = 0xc2ddeb;
    palette.floorColor = 0x9cc9df;
    palette.ceilingColor = 0xb0d2e0;
    palette.fogColor = 0x6c90a8;
    palette.fogDensity = 0.032;
    palette.ambientColor = 0xbce6ff;
    palette.ambientIntensity = 0.66;
    palette.lightColor = 0xe0f7ff;
    palette.waterLevel = 0;
  } else if (seed.id === 18) {
    palette.wallColor = 0xd49d4a;
    palette.floorColor = 0xc08636;
    palette.ceilingColor = 0x96541f;
    palette.fogColor = 0x8a4818;
    palette.fogDensity = 0.022;
    palette.ambientColor = 0xf5ad2b;
    palette.ambientIntensity = 0.64;
    palette.lightColor = 0xfde68a;
  } else if (seed.id === 19) {
    palette.wallColor = 0x632b59;
    palette.floorColor = 0x3a2945;
    palette.ceilingColor = 0x1c1426;
    palette.fogColor = 0x1d0f2b;
    palette.fogDensity = 0.023;
    palette.ambientColor = 0xe06cf5;
    palette.ambientIntensity = 0.55;
    palette.lightColor = 0xfef08a;
  } else if (seed.id === 20) {
    palette.wallColor = 0x525a66;
    palette.floorColor = 0x383e47;
    palette.ceilingColor = 0x282d36;
    palette.fogColor = 0x161b24;
    palette.fogDensity = 0.025;
    palette.ambientColor = 0x8599b2;
    palette.ambientIntensity = 0.54;
    palette.lightColor = 0xf7b23b;
    palette.waterLevel = 0.14;
    palette.waterColor = 0x1b4d61;
  } else if (seed.id === 21) {
    palette.wallColor = 0x39677d;
    palette.floorColor = 0x264857;
    palette.ceilingColor = 0x1a3542;
    palette.fogColor = 0x0e2838;
    palette.fogDensity = 0.025;
    palette.ambientColor = 0x5ccaf9;
    palette.ambientIntensity = 0.58;
    palette.lightColor = 0x8beeff;
    palette.waterLevel = 0.2;
    palette.waterColor = 0x157899;
  } else if (seed.id === 22) {
    palette.wallColor = 0x7a333b;
    palette.floorColor = 0x4f2721;
    palette.ceilingColor = 0x38231c;
    palette.fogColor = 0x261214;
    palette.fogDensity = 0.024;
    palette.ambientColor = 0xe0b36e;
    palette.ambientIntensity = 0.58;
    palette.lightColor = 0xffe4a0;
  } else if (seed.id === 23) {
    palette.wallColor = 0x4e3e61;
    palette.floorColor = 0x312842;
    palette.ceilingColor = 0x221b30;
    palette.fogColor = 0x1e1336;
    palette.fogDensity = 0.024;
    palette.ambientColor = 0xb873f9;
    palette.ambientIntensity = 0.56;
    palette.lightColor = 0x73f2dd;
    palette.waterLevel = 0.18;
    palette.waterColor = 0x1d91a3;
  } else if (seed.id === 24) {
    palette.wallColor = 0x9aa6b8;
    palette.floorColor = 0x454b54;
    palette.ceilingColor = 0xb8d4eb;
    palette.fogColor = 0x92aec4;
    palette.fogDensity = 0.018;
    palette.ambientColor = 0xdbeafe;
    palette.ambientIntensity = 0.72;
    palette.lightColor = 0xf4f8fc;
  } else if (seed.id === 25) {
    palette.wallColor = 0x3d161d;
    palette.floorColor = 0x471b22;
    palette.ceilingColor = 0x210c10;
    palette.fogColor = 0x2b0a0e;
    palette.fogDensity = 0.026;
    palette.ambientColor = 0xf26363;
    palette.ambientIntensity = 0.5;
    palette.lightColor = 0xff5252;
  } else if (seed.id === 26) {
    palette.wallColor = 0x7d715c;
    palette.floorColor = 0x52493b;
    palette.ceilingColor = 0x2e2820;
    palette.fogColor = 0x211c14;
    palette.fogDensity = 0.022;
    palette.ambientColor = 0xe08f24;
    palette.ambientIntensity = 0.6;
    palette.lightColor = 0xfde46b;
    palette.waterLevel = 0.14;
    palette.waterColor = 0x1c6b73;
  } else if (seed.id === 27) {
    palette.wallColor = 0xc5d0dc;
    palette.floorColor = 0x425268;
    palette.ceilingColor = 0x2a394f;
    palette.fogColor = 0x122233;
    palette.fogDensity = 0.022;
    palette.ambientColor = 0x56c8fa;
    palette.ambientIntensity = 0.62;
    palette.lightColor = 0x8beeff;
  } else if (seed.id === 28) {
    palette.wallColor = 0xe1e6ec;
    palette.floorColor = 0xd2d9e2;
    palette.ceilingColor = 0xebeff3;
    palette.fogColor = 0xdbe2ea;
    palette.fogDensity = 0.019;
    palette.ambientColor = 0xf0f4f8;
    palette.ambientIntensity = 0.74;
    palette.lightColor = 0xf4f7fa;
  } else if (seed.id === 29) {
    palette.wallColor = 0x342942;
    palette.floorColor = 0x251d30;
    palette.ceilingColor = 0x1b1424;
    palette.fogColor = 0x200d2b;
    palette.fogDensity = 0.022;
    palette.ambientColor = 0xa855f7;
    palette.ambientIntensity = 0.56;
    palette.lightColor = 0xf7637a;
  } else if (seed.id === 30) {
    palette.wallColor = 0xdce3ec;
    palette.floorColor = 0xc8d2de;
    palette.ceilingColor = 0x1d2940;
    palette.fogColor = 0xb8c5d6;
    palette.fogDensity = 0.019;
    palette.ambientColor = 0xfef08a;
    palette.ambientIntensity = 0.68;
    palette.lightColor = 0xffe082;
  }

  // Atmospheric horror darkness & depth fog pass (preserves serene bright sanctuaries & Poolrooms readability)
  const isBrightSanctuary = seed.id === 12 || seed.id === 28 || seed.id === 30 || seed.biome === 'poolrooms';
  if (isBrightSanctuary) {
    palette.fogDensity = Math.min(0.036, palette.fogDensity * 1.12);
    palette.ambientIntensity = Math.max(0.38, palette.ambientIntensity * 0.86);
  } else {
    palette.fogDensity = Math.min(0.056, Math.max(0.030, palette.fogDensity * 1.32));
    palette.ambientIntensity = Math.max(0.24, Math.min(0.46, palette.ambientIntensity * 0.68));
    palette.lightIntensity = Math.max(0.88, palette.lightIntensity * 0.88);
  }

  const dim = LEVEL_DIMENSIONS[seed.id];
  const cellSize = dim
    ? dim.cell
    : seed.archetype === 'pipe_tunnels'
      ? 3.0
      : seed.archetype === 'night_city' || seed.archetype === 'warehouse'
        ? 4.0
        : 3.5;

  const wallHeight = dim
    ? dim.height
    : seed.archetype === 'warehouse' || seed.archetype === 'night_city'
      ? 4.8
      : seed.archetype === 'pipe_tunnels'
        ? 3.0
        : seed.archetype === 'poolrooms'
          ? 4.4
          : 3.6;

  const baseDrain =
    seed.biome === 'darkness' || seed.biome === 'void'
      ? 1.25
      : seed.biome === 'crimson'
        ? 1.45
        : seed.biome === 'poolrooms' || seed.biome === 'lobby'
          ? 0.32
          : 0.65;
  const sanityDrain = Number((baseDrain + seed.id * 0.022).toFixed(2));

  return {
    id: seed.id,
    code: `LEVEL ${seed.id}`,
    name: seed.name,
    survivalClass: seed.survivalClass,
    biome: seed.biome,
    archetype: seed.archetype,
    objective: seed.objective,
    requiredFuses: seed.requiredFuses,
    gridSize: computeGridSize(seed.id, seed.archetype),
    cellSize,
    wallHeight,
    sanityDrain,
    entities: seed.entities.map((e): LevelEntitySpawn => ({ kind: normalizeEntityKind(e.kind), count: e.count })),
    palette,
    description: seed.description,
    loreNoteTitle: `M.E.G. ARCHIVE // LEVEL ${String(seed.id).padStart(2, '0')}`,
    loreNoteText: seed.loreNoteText,
  };
}

const ALL_SEEDS: CuratedLevelSeed[] = [
  ...CURATED_SEEDS,
  ...EXTRA_LEVEL_SPECS.map((spec) => ({
    id: spec.id,
    name: spec.name,
    survivalClass: spec.survivalClass,
    biome: spec.biome,
    archetype: spec.archetype,
    objective: spec.objective,
    requiredFuses: spec.requiredFuses,
    entities: spec.entities,
    description: spec.description,
    loreNoteText: `M.E.G. Entry #${String(spec.id).padStart(3, '0')}: ${spec.note}`,
  })),
].filter((s) => s.id >= 0 && s.id <= 30);

export const LEVELS_DATA: LevelDefinition[] = ALL_SEEDS
  .sort((a, b) => a.id - b.id)
  .map(buildLevelDefinition);

export const TEST_ROOM_LEVEL: LevelDefinition = {
  id: -1,
  code: 'TEST ROOM',
  name: 'M.E.G. Sandbox Chamber',
  survivalClass: 'Sandbox',
  biome: 'lobby',
  archetype: 'test_room',
  objective: 'collect_fuses',
  requiredFuses: 2,
  gridSize: 19,
  cellSize: 4.1,
  wallHeight: 4.4,
  sanityDrain: 0.25,
  entities: [
    { kind: 'cryo_phantom', count: 1 },
    { kind: 'filament_strider', count: 1 },
    { kind: 'pipe_maw', count: 1 },
    { kind: 'showroom_mannequin', count: 1 },
  ],
  palette: {
    ...BIOME_PALETTES.lobby,
    waterLevel: 0.14,
    waterColor: 0x25a9bd,
  },
  description:
    'Open M.E.G. testing chamber with all supplies, shallow water basin, hiding alcoves, 2 breaker fuses, and 4 flagship 3D entities (Cryo-Arc Phantom, Filament Strider, Pipe-Maw Lurker & Showroom Mannequin).',
  loreNoteTitle: 'M.E.G. SANDBOX // TEST CHAMBER',
  loreNoteText:
    'Welcome to the Test Room! Pick up Almond Water, Batteries, Medkits, and 2 Fuses. Shine your Flashlight [F] at the Cryo-Arc Phantom to stun it, keep eyes on Showroom Mannequins to freeze them, crouch-wade past Pipe-Maw Lurkers, and unlock the Exit Portal.',
};

export const PROLOGUE_LEVEL: LevelDefinition = {
  id: -2,
  code: 'OAKRIDGE RESIDENCE // 22:14',
  name: 'Oakridge Residence — Apt 1B',
  survivalClass: 'Real World',
  biome: 'lobby',
  archetype: 'night_city',
  objective: 'collect_fuses',
  requiredFuses: 1,
  gridSize: 18,
  cellSize: 2.5,
  wallHeight: 3.0,
  sanityDrain: 0,
  entities: [],
  palette: {
    ...BIOME_PALETTES.office,
    ambientColor: 0x8ea2ba,
    ambientIntensity: 0.78,
    fogColor: 0x101724,
    fogDensity: 0.011,
  },
  description:
    'A quiet residential apartment building on Oakridge Street. You arrive home late from campus for an ordinary evening before studying.',
  loreNoteTitle: 'OAKRIDGE RESIDENCE // 22:14',
  loreNoteText:
    'Midterm notes waiting on the coffee table. Grab a drink in the kitchen, settle in for the night, and check the hallway light.',
};

export const BLISS_PRIZE_LEVEL: LevelDefinition = {
  id: -4,
  code: 'HORIZON // PRIZE REALM',
  name: 'The Bliss Hills — Sunny Meadow',
  survivalClass: 'Safe // Nostalgia',
  biome: 'lobby',
  archetype: 'meadow',
  objective: 'exit_door',
  requiredFuses: 0,
  gridSize: 22,
  cellSize: 3.0,
  wallHeight: 3.2,
  sanityDrain: 0,
  entities: [],
  palette: {
    ...BIOME_PALETTES.office,
    ambientColor: 0xe6f4ff,
    ambientIntensity: 0.96,
    fogColor: 0x7bc2ff,
    fogDensity: 0.0045,
  },
  description:
    'Endless sunlit rolling green hills under an azure sky strewn with bright clouds. A quiet house sits on the ridge ahead.',
  loreNoteTitle: 'HORIZON // BLISS HILLS',
  loreNoteText:
    'The fluorescent hum is gone. Only warm meadow wind, rolling green hills, and an impossibly familiar house waiting on the hilltop.',
};

export function getLevelDefinition(id: number): LevelDefinition {
  if (id === -4) return BLISS_PRIZE_LEVEL;
  if (id === -2) return PROLOGUE_LEVEL;
  if (id === -1) return TEST_ROOM_LEVEL;
  const clamped = Math.max(0, Math.min(LEVELS_DATA.length - 1, id));
  return LEVELS_DATA[clamped];
}

export const ENTITY_LABELS: Record<EntityKind, string> = {
  filament_strider: 'The Filament Strider',
  pipe_maw: 'The Pipe-Maw Lurker',
  deck_jackal: 'The Deck Jackal',
  showroom_mannequin: 'The Showroom Mannequin',
  chlorine_leech: 'The Chlorine Leech-Husk',
  third_rail_wretch: 'The Third-Rail Wretch',
  cryo_phantom: 'The Cryo-Arc Phantom',
  slag_foreman: 'The Slag-Grate Foreman',
  paging_orderly: 'The Paging Orderly',
  terminal_attendant: 'The Terminal Attendant',
  bark_stag: 'The Bark-Borer Stag',
  ticket_jester: 'The Ticket-Booth Jester',
  sun_nomad: 'The Sun-Bleached Nomad',
  midway_harvester: 'The Midway Harvester',
  borehole_colossus: 'The Borehole Colossus',
  bathysphere_husk: 'The Bathysphere Husk',
  quartz_scavenger: 'The Quartz Scavenger',
  meridian_watchman: 'The Meridian Watchman',
  basalt_hierophant: 'The Basalt Hierophant',
  specimen_27: 'Specimen #27',
  nave_warden: 'The Nave Warden',
  architect_zero: 'The Architect (Entity-Zero)',
  architect_sentinel: 'Marble Shard Sentinel',
};
