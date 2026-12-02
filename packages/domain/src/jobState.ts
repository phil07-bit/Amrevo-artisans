/**
 * The job lifecycle. Both apps, the API and the ops console share this one table,
 * so an illegal transition is impossible to express anywhere in the system.
 */
export const JOB_STATES = [
  'requested', 'matching', 'unmatched', 'scheduled', 'assigned', 'en_route', 'arrived',
  'quoted', 'in_progress', 'paused', 'completed', 'disputed', 'paid', 'rated',
  'closed_callout_only', 'cancelled',
] as const;
export type JobState = (typeof JOB_STATES)[number];

export type Actor = 'client' | 'artisan' | 'system' | 'ops';

export const JOB_EVENTS = [
  'AUTHORISE_CALLOUT', 'ACCEPT', 'MATCH_TIMEOUT', 'SCHEDULE', 'DEPART', 'ARRIVE',
  'SEND_QUOTE', 'APPROVE_QUOTE', 'DECLINE_QUOTE', 'PAUSE', 'RESUME', 'COMPLETE',
  'CONFIRM', 'DISPUTE', 'RESOLVE', 'BOTH_RATED', 'CANCEL',
] as const;
export type JobEvent = (typeof JOB_EVENTS)[number];

interface Rule { from: readonly JobState[]; to: JobState; actors: readonly Actor[] }

const CANCELLABLE: readonly JobState[] = ['requested', 'matching', 'unmatched', 'scheduled', 'assigned', 'en_route'];

export const TRANSITIONS: Record<JobEvent, Rule> = {
  AUTHORISE_CALLOUT: { from: ['requested'], to: 'matching', actors: ['system'] },
  ACCEPT: { from: ['matching', 'scheduled'], to: 'assigned', actors: ['artisan'] },
  MATCH_TIMEOUT: { from: ['matching'], to: 'unmatched', actors: ['system'] },
  SCHEDULE: { from: ['unmatched', 'requested'], to: 'scheduled', actors: ['client'] },
  DEPART: { from: ['assigned'], to: 'en_route', actors: ['artisan'] },
  ARRIVE: { from: ['en_route', 'assigned'], to: 'arrived', actors: ['artisan'] },
  // A revised quote (scope change mid-job) moves the job back to "quoted": work stops until approved.
  SEND_QUOTE: { from: ['arrived', 'quoted', 'in_progress', 'paused'], to: 'quoted', actors: ['artisan'] },
  APPROVE_QUOTE: { from: ['quoted'], to: 'in_progress', actors: ['client'] },
  DECLINE_QUOTE: { from: ['quoted'], to: 'closed_callout_only', actors: ['client'] },
  PAUSE: { from: ['in_progress'], to: 'paused', actors: ['artisan'] },
  RESUME: { from: ['paused'], to: 'in_progress', actors: ['artisan'] },
  COMPLETE: { from: ['in_progress'], to: 'completed', actors: ['artisan'] },
  CONFIRM: { from: ['completed'], to: 'paid', actors: ['client', 'system'] },
  DISPUTE: { from: ['completed', 'paid'], to: 'disputed', actors: ['client', 'artisan'] },
  RESOLVE: { from: ['disputed'], to: 'paid', actors: ['ops'] },
  BOTH_RATED: { from: ['paid'], to: 'rated', actors: ['system'] },
  CANCEL: { from: CANCELLABLE, to: 'cancelled', actors: ['client', 'artisan', 'ops'] },
};

export class IllegalTransition extends Error {
  constructor(public readonly state: JobState, public readonly event: JobEvent, public readonly actor: Actor, reason: string) {
    super(`${event} by ${actor} not allowed from ${state}: ${reason}`);
    this.name = 'IllegalTransition';
  }
}

export function nextState(state: JobState, event: JobEvent, actor: Actor): JobState {
  const rule = TRANSITIONS[event];
  if (!rule) throw new IllegalTransition(state, event, actor, 'unknown event');
  if (!rule.from.includes(state)) throw new IllegalTransition(state, event, actor, 'wrong state');
  if (!rule.actors.includes(actor)) throw new IllegalTransition(state, event, actor, 'actor not permitted');
  return rule.to;
}

export const canTransition = (state: JobState, event: JobEvent, actor: Actor): boolean => {
  try { nextState(state, event, actor); return true; } catch { return false; }
};

/** Events an actor can trigger from a state: drives which buttons each app shows. */
export const availableEvents = (state: JobState, actor: Actor): JobEvent[] =>
  JOB_EVENTS.filter((e) => canTransition(state, e, actor));

export const isTerminal = (s: JobState) => s === 'rated' || s === 'cancelled' || s === 'closed_callout_only';

/** Generate a 4-digit start code the client reads out on arrival. */
export function makeStartCode(random: () => number = Math.random): string {
  return String(Math.floor(random() * 10_000)).padStart(4, '0');
}
