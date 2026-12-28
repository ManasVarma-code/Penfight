import { live } from '../src/game/live';
import { getRivalPen } from '../src/game/garage';
import { randomInt } from 'node:crypto';
import {
  DOUBLE_KO_WINDOW_MS, DRAW_SHOT_LIMIT, FIXED_DT, HARD_TURN_TIMEOUT_SECONDS,
  REST_HOLD_SECONDS, SUDDEN_DEATH_START_SHOT, TURBO_IMPULSE_MULT, getDeskById, getPenById,
} from '../src/game/content';
import {
  ONLINE_DESK, ONLINE_FRAME_MS, ONLINE_PEN, onlineTurboReady,
  type OnlineFlick, type OnlineMatchState, type OnlineReplay, type OnlineSide,
} from '../src/game/onlineProtocol';
import { MatterPhysicsAdapter } from '../src/game/physics/matterAdapter';
import { getTournamentReactionSeconds, planTournamentFlick } from '../src/game/ai/aiController';
import type { OpponentSpec, PhysicsEvent } from '../src/game/types';

const TURN_MS = 30_000;
const ONLINE_REST_HOLD_SECONDS = 0.22;
const KO_PRESENTATION_MS = 650;
export const otherSide = (side: OnlineSide): OnlineSide => side === 'p1' ? 'p2' : 'p1';

function recordFrame(physics: MatterPhysicsAdapter, events: PhysicsEvent[]) {
  const snapshot = physics.snapshot();
  // The adapter reuses its live trail arrays. Keep replay frames independent.
  return {
    snapshot: {
      ...snapshot,
      p1: { ...snapshot.p1, trail: snapshot.p1.trail.slice(-6).map(point => ({ ...point })) },
      p2: { ...snapshot.p2, trail: snapshot.p2.trail.slice(-6).map(point => ({ ...point })) },
    },
    events,
  };
}

export function parseFlick(value: unknown): OnlineFlick | null {
  if (typeof value !== 'object' || value === null) return null;
  const { aimRadians, gripOffset01, normalizedPower } = value as Partial<OnlineFlick>;
  if (typeof aimRadians !== 'number' || !Number.isFinite(aimRadians) || Math.abs(aimRadians) > 10_000
      || typeof gripOffset01 !== 'number' || !(gripOffset01 >= -1 && gripOffset01 <= 1)
      || typeof normalizedPower !== 'number' || !(normalizedPower >= 0.05 && normalizedPower <= 1)) return null;
  return { aimRadians, gripOffset01, normalizedPower };
}

export class OnlineMatch {
  private readonly physics: MatterPhysicsAdapter;
  private readonly seed = randomInt(1, 1_000_000);
  private starter: OnlineSide = 'p1';
  private roundSeedOffset = 0;
  private extendedRevision?: number;
  private readonly desk;
  private readonly playerPen;
  private readonly rivalPen;
  private readonly accuracy = live.aiPercent;
  readonly state: OnlineMatchState;
  readonly playedSides = new Set<OnlineSide>();
  startsAt: number;
  replay?: OnlineReplay;
  finishedAt?: number;

  constructor(now: number, private readonly rival?: OpponentSpec, equippedPen: string = ONLINE_PEN,
    preserveHostedGuestPhysics = false, readonly onlineBot = false) {
    this.physics = new MatterPhysicsAdapter(preserveHostedGuestPhysics);
    this.startsAt = now;
    this.desk = getDeskById(onlineBot ? ONLINE_DESK : rival?.deskId ?? ONLINE_DESK);
    this.playerPen = getPenById(rival ? equippedPen : ONLINE_PEN);
    this.rivalPen = rival ? getRivalPen(rival) : getPenById(ONLINE_PEN);
    this.physics.initializeRound(this.seed, this.playerPen, this.rivalPen, 'p2', this.desk, !!rival && !onlineBot, !rival || onlineBot);
    this.state = {
      duelPhysics: preserveHostedGuestPhysics ? 'guest' : 'standard',
      revision: 0, snapshot: this.physics.snapshot(), score: { p1: 0, p2: 0 },
      surge: { p1: 0, p2: 0 }, turn: 'p1', round: 1, shots: 0, winner: null,
      deadline: now + TURN_MS,
    };
  }

  private resetRound() {
    this.starter = otherSide(this.onlineBot ? this.state.turn : this.starter);
    this.state.turn = this.starter;
    this.state.shots = 0;
    this.physics.initializeRound(this.seed + ++this.roundSeedOffset, this.playerPen, this.rivalPen,
      'p2', this.desk, !!this.rival && !this.onlineBot, !this.rival || this.onlineBot);
  }

  forfeit(side: OnlineSide, now: number) {
    if (this.state.winner) return;
    this.state.winner = otherSide(side);
    this.state.revision++;
    this.replay = undefined;
    this.finishedAt = now;
  }

  expireTurn(now: number) {
    if (now >= this.state.deadline) this.forfeit(this.state.turn, now);
  }

  startAfterIntro(now: number) {
    this.startsAt = now + 2500;
    this.state.deadline = this.startsAt + TURN_MS;
  }

  allowReconnect(now: number, lastSeen: number) {
    if (this.state.winner || now < this.state.deadline || now - lastSeen <= 6000
      || this.extendedRevision === this.state.revision) return;
    this.state.deadline = Math.max(this.state.deadline, Math.min(now + 12_000, lastSeen + 45_000));
    this.extendedRevision = this.state.revision;
  }

  playAi(now: number): void {
    const state = this.state;
    if (!this.rival || state.winner || state.turn !== 'p2' || now >= state.deadline) return;
    const rivalIndex = this.rival.index;
    const shotId = `${this.seed}_${state.revision + 1}`;
    const pause = this.onlineBot ? 1.05 + ((this.seed + state.revision * 113) % 850) / 1_000
      : getTournamentReactionSeconds(rivalIndex, shotId);
    const readyAt = (this.replay?.endAt ?? this.startsAt) + pause * 1000;
    if (now < readyAt) return;
    const suddenDeath = 1 + Math.max(0, Math.min(5, state.shots + 1 - SUDDEN_DEATH_START_SHOT + 1)) * 0.03;
    const plan = planTournamentFlick(
      { ...state.snapshot, p2: { ...state.snapshot.p2, owner: 'ai' } },
      this.desk, rivalIndex, shotId, onlineTurboReady(state, 'p2') ? TURBO_IMPULSE_MULT : 1, suddenDeath, undefined, this.accuracy
    );
    let next = plan.next();
    while (!next.done) next = plan.next();
    const shot = next.value.shot;
    if (this.onlineBot) {
      const variation = (this.seed + Math.imul(state.revision + 1, 193)) % 100;
      const errorChance = 22 - Math.floor(rivalIndex / 3);
      if (variation < errorChance) {
        const direction = variation % 2 ? 1 : -1;
        shot.aimRadians += direction * (0.10 + variation * 0.013);
        shot.gripOffset01 = Math.max(-1, Math.min(1, shot.gripOffset01 + direction * 0.14));
        shot.normalizedPower = Math.max(0.05, Math.min(1, shot.normalizedPower * (variation < 5 ? 1.14 : 0.65)));
      }
    }
    this.play('p2', state.revision, shot, now);
  }

  play(side: OnlineSide, revision: number, flick: OnlineFlick, now: number): boolean {
    this.expireTurn(now);
    const state = this.state;
    if (now < this.startsAt || state.winner || side !== state.turn || revision !== state.revision
        || (this.replay && now < this.replay.endAt)) return false;

    this.playedSides.add(side);
    const turbo = onlineTurboReady(state, side);
    if (turbo) state.surge[side] = 0;
    state.shots++;
    const suddenDeath = 1 + Math.max(0, Math.min(5, state.shots - SUDDEN_DEATH_START_SHOT + 1)) * 0.03;
    this.physics.submitFlick(
      { ...flick, playerId: side, shotId: String(state.revision + 1) },
      turbo ? TURBO_IMPULSE_MULT : 1,
      suddenDeath
    );

    const frames: OnlineReplay['frames'] = [recordFrame(this.physics, [])];
    let events: PhysicsEvent[] = [];
    let firstOut: OnlineSide | undefined;
    let firstOutStep = 0;
    let doubleKo = false;
    let surgeAwarded = false;
    const koWindowSteps = Math.ceil(DOUBLE_KO_WINDOW_MS / (FIXED_DT * 1000));
    const turnSteps = Math.ceil(HARD_TURN_TIMEOUT_SECONDS / FIXED_DT);
    const fallSteps = Math.ceil(KO_PRESENTATION_MS * 0.35 / (FIXED_DT * 1000));

    for (let step = 1; step <= turnSteps + koWindowSteps + fallSteps; step++) {
      for (const event of this.physics.stepFixed(FIXED_DT)) {
        events.push(event);
        if (!surgeAwarded && event.attackerOwner === side) {
          const gain = event.type === 'whip_crit' ? 35
            : event.type === 'collision' && event.impulse >= 3.5 ? 10 : 0;
          if (gain) {
            state.surge[side] = Math.min(100, state.surge[side] + gain);
            surgeAwarded = true;
          }
        }
        if (event.type === 'ring_out' && (event.targetOwner === 'p1' || event.targetOwner === 'p2')) {
          if (!firstOut) {
            firstOut = event.targetOwner;
            firstOutStep = step;
          } else if (step - firstOutStep <= koWindowSteps && event.targetOwner !== firstOut) {
            doubleKo = true;
          }
        }
      }
      const stop = firstOut
        ? step - firstOutStep >= koWindowSteps + fallSteps
        : step >= turnSteps || this.physics.getRestDuration() >=
          (this.rival && !this.onlineBot ? REST_HOLD_SECONDS : ONLINE_REST_HOLD_SECONDS);
      if (step % 4 === 0 || stop) {
        const frame = recordFrame(this.physics, events);
        frames.push(frame);
        if (firstOut && step - firstOutStep > koWindowSteps) {
          // Extend the already simulated fall in presentation, without extra physics.
          frames.push({ snapshot: frame.snapshot, events: [] }, { snapshot: frame.snapshot, events: [] });
        }
        events = [];
      }
      if (stop) break;
    }

    if (doubleKo || (!firstOut && state.shots >= DRAW_SHOT_LIMIT)) {
      this.resetRound();
    } else if (firstOut) {
      const pointWinner = otherSide(firstOut);
      if (++state.score[pointWinner] === 2) {
        state.winner = pointWinner;
      } else {
        state.round++;
        this.resetRound();
      }
    } else {
      this.physics.dampToRest();
      this.physics.clearTurboFlags();
      state.turn = otherSide(side);
    }

    const startAt = Date.now();
    const endAt = startAt + frames.length * ONLINE_FRAME_MS;
    this.replay = { frames, startAt, endAt, power: flick.normalizedPower, turbo };
    state.deadline = endAt + TURN_MS;
    state.snapshot = this.physics.snapshot();
    state.revision++;
    if (state.winner) this.finishedAt = endAt;
    return true;
  }
}
