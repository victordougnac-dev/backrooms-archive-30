export type IntroSceneId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type IntroMilestoneEvent =
  | 'main_door_open'
  | 'main_door_close'
  | 'apt_unlock'
  | 'apt_door_close'
  | 'kitchen_sip'
  | 'first_flicker'
  | 'distant_thud'
  | 'hallway_wrong'
  | 'floor_crack'
  | 'level0_arrival';

export interface IntroSyncSnapshot {
  elapsedSec: number;
  scene: IntroSceneId;
  playerIds: string[];
  skipVotes: string[];
  firedEvents: IntroMilestoneEvent[];
  skippedOrFinished: boolean;
}

export const INTRO_CORRIDOR_SKIP_TARGET_SEC = 122.0;
export const INTRO_CUTOFF_LEVEL0_SEC = 130.0;
export const INTRO_TOTAL_DURATION_SEC = 136.0;

const PRE_CORRIDOR_MILESTONES: IntroMilestoneEvent[] = [
  'main_door_open',
  'main_door_close',
  'apt_unlock',
  'apt_door_close',
  'kitchen_sip',
  'first_flicker',
  'distant_thud',
  'hallway_wrong',
];

export function sceneForTime(t: number): IntroSceneId {
  if (t < 15.0) return 1;
  if (t < 36.0) return 2;
  if (t < 52.0) return 3;
  if (t < 80.0) return 4;
  if (t < 98.0) return 5;
  if (t < 118.0) return 6;
  if (t < 130.0) return 7;
  return 8;
}

export class IntroSyncController {
  private elapsedSec = 0;
  private playerIds: string[] = ['local'];
  private skipVotes = new Set<string>();
  private firedEvents = new Set<IntroMilestoneEvent>();
  private completed = false;
  private skippedByVote = false;

  reset(playerIds: string[] = ['local']): void {
    this.elapsedSec = 0;
    this.playerIds = playerIds.length > 0 ? playerIds.slice(0, 4) : ['local'];
    this.skipVotes.clear();
    this.firedEvents.clear();
    this.completed = false;
    this.skippedByVote = false;
  }

  setPlayers(playerIds: string[]): void {
    this.playerIds = playerIds.length > 0 ? playerIds.slice(0, 4) : ['local'];
    // Clean up stale votes from disconnected players
    const valid = new Set(this.playerIds);
    for (const v of Array.from(this.skipVotes)) {
      if (!valid.has(v)) this.skipVotes.delete(v);
    }
    this.evaluateUnanimousSkip();
  }

  private evaluateUnanimousSkip(): boolean {
    if (this.elapsedSec >= INTRO_CORRIDOR_SKIP_TARGET_SEC) {
      return false;
    }
    if (this.playerIds.length > 0 && this.skipVotes.size >= this.playerIds.length) {
      this.skippedByVote = true;
      this.completed = false;
      this.elapsedSec = INTRO_CORRIDOR_SKIP_TARGET_SEC;
      this.skipVotes.clear();
      for (const ev of PRE_CORRIDOR_MILESTONES) {
        this.firedEvents.add(ev);
      }
      return true;
    }
    return false;
  }

  /** Toggles skip vote for a specific player. Unanimous skip jumps to the elongated corridor before the fall so players always experience the fall animation. */
  toggleSkipVote(playerId = 'local'): { unanimousSkip: boolean; votes: number; required: number } {
    if (this.elapsedSec >= INTRO_CORRIDOR_SKIP_TARGET_SEC || this.completed) {
      return { unanimousSkip: false, votes: 0, required: this.playerIds.length };
    }
    if (!this.playerIds.includes(playerId)) {
      return { unanimousSkip: false, votes: this.skipVotes.size, required: this.playerIds.length };
    }
    if (this.skipVotes.has(playerId)) {
      this.skipVotes.delete(playerId);
    } else {
      this.skipVotes.add(playerId);
    }
    const unanimousSkip = this.evaluateUnanimousSkip();
    return {
      unanimousSkip,
      votes: this.skipVotes.size,
      required: this.playerIds.length,
    };
  }

  canSkipToCorridor(): boolean {
    return !this.completed && this.elapsedSec < INTRO_CORRIDOR_SKIP_TARGET_SEC;
  }

  forceFinish(): void {
    this.completed = true;
    this.skippedByVote = true;
    this.elapsedSec = INTRO_TOTAL_DURATION_SEC;
  }

  step(dt: number): {
    elapsedSec: number;
    scene: IntroSceneId;
    newlyFired: IntroMilestoneEvent[];
    enteredLevel0: boolean;
    finished: boolean;
  } {
    if (this.completed) {
      return {
        elapsedSec: this.elapsedSec,
        scene: 8,
        newlyFired: [],
        enteredLevel0: false,
        finished: true,
      };
    }

    const prev = this.elapsedSec;
    this.elapsedSec = Math.min(INTRO_TOTAL_DURATION_SEC, this.elapsedSec + dt);
    const newlyFired: IntroMilestoneEvent[] = [];

    const triggers: Array<[number, IntroMilestoneEvent]> = [
      [16.8, 'main_door_open'],
      [23.5, 'main_door_close'],
      [37.2, 'apt_unlock'],
      [44.2, 'apt_door_close'],
      [61.5, 'kitchen_sip'],
      [81.8, 'first_flicker'],
      [88.0, 'distant_thud'],
      [99.0, 'hallway_wrong'],
      [124.2, 'floor_crack'],
      [INTRO_CUTOFF_LEVEL0_SEC, 'level0_arrival'],
    ];

    for (const [atSec, ev] of triggers) {
      if (this.elapsedSec >= atSec && !this.firedEvents.has(ev)) {
        this.firedEvents.add(ev);
        newlyFired.push(ev);
      }
    }

    const enteredLevel0 = prev < INTRO_CUTOFF_LEVEL0_SEC && this.elapsedSec >= INTRO_CUTOFF_LEVEL0_SEC;
    if (this.elapsedSec >= INTRO_TOTAL_DURATION_SEC) {
      this.completed = true;
    }

    return {
      elapsedSec: this.elapsedSec,
      scene: sceneForTime(this.elapsedSec),
      newlyFired,
      enteredLevel0,
      finished: this.completed,
    };
  }

  getElapsed(): number {
    return this.elapsedSec;
  }

  getScene(): IntroSceneId {
    return sceneForTime(this.elapsedSec);
  }

  hasFired(ev: IntroMilestoneEvent): boolean {
    return this.firedEvents.has(ev);
  }

  isActive(): boolean {
    return !this.completed;
  }

  isInLevel0Landing(): boolean {
    return !this.completed && this.elapsedSec >= INTRO_CUTOFF_LEVEL0_SEC;
  }

  wasSkippedByVote(): boolean {
    return this.skippedByVote;
  }

  getSkipVoteStatus(): { votes: number; required: number; isMultiplayer: boolean } {
    return {
      votes: this.skipVotes.size,
      required: this.playerIds.length,
      isMultiplayer: this.playerIds.length > 1,
    };
  }

  getSnapshot(): IntroSyncSnapshot {
    return {
      elapsedSec: this.elapsedSec,
      scene: sceneForTime(this.elapsedSec),
      playerIds: [...this.playerIds],
      skipVotes: Array.from(this.skipVotes),
      firedEvents: Array.from(this.firedEvents),
      skippedOrFinished: this.completed,
    };
  }

  applySnapshot(snap: IntroSyncSnapshot): void {
    this.playerIds = snap.playerIds.length > 0 ? snap.playerIds.slice(0, 4) : ['local'];
    this.skipVotes = new Set(snap.skipVotes);
    this.firedEvents = new Set(snap.firedEvents);
    this.completed = snap.skippedOrFinished;
    // Smooth convergence when drift is minor, immediate snap if large rewind/fast-forward
    if (Math.abs(snap.elapsedSec - this.elapsedSec) > 0.45) {
      this.elapsedSec = snap.elapsedSec;
    } else {
      this.elapsedSec = this.elapsedSec * 0.4 + snap.elapsedSec * 0.6;
    }
  }
}
