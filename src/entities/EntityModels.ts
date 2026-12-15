import { buildEarlyEntity } from './models/earlyEntities.ts';
import { buildMidEntity } from './models/midEntities.ts';
import { buildDeepEntity } from './models/deepEntities.ts';
import { buildEndgameEntity } from './models/endgameEntities.ts';
import { getEntityProfile } from './EntityProfiles.ts';
import { animateEntityRig, type EntityRig } from './EntityRig.ts';
import type { EntityBehaviorState, EntityKind } from '../types.ts';

export type { EntityRig } from './EntityRig.ts';

export function createEntityRig(kind: EntityKind): EntityRig {
  const res =
    buildEarlyEntity(kind) ??
    buildMidEntity(kind) ??
    buildDeepEntity(kind) ??
    buildEndgameEntity(kind);
  if (res) return res;
  throw new Error(`Model builder not registered for EntityKind: ${kind}`);
}

export function stepEntityRigAnimation(
  rig: EntityRig,
  phase: number,
  state: EntityBehaviorState,
  elapsed: number,
  speedRatio: number,
  turnDelta: number,
  frozen = false,
  lookTargetYaw = 0,
): void {
  const profile = getEntityProfile(rig.kind);
  animateEntityRig(rig, profile, phase, state, elapsed, speedRatio, turnDelta, frozen, lookTargetYaw);
}
