import { describe, expect, it } from 'vitest';
import { availableEvents, IllegalTransition, JOB_STATES, makeStartCode, nextState, TRANSITIONS, type JobEvent, type Actor } from '../src';

describe('job state machine', () => {
  it('walks the happy path', () => {
    const path: [JobEvent, Actor][] = [
      ['AUTHORISE_CALLOUT', 'system'], ['ACCEPT', 'artisan'], ['DEPART', 'artisan'], ['ARRIVE', 'artisan'],
      ['SEND_QUOTE', 'artisan'], ['APPROVE_QUOTE', 'client'], ['COMPLETE', 'artisan'], ['CONFIRM', 'client'], ['BOTH_RATED', 'system'],
    ];
    let s = 'requested' as (typeof JOB_STATES)[number];
    for (const [e, a] of path) s = nextState(s, e, a);
    expect(s).toBe('rated');
  });
  it('stops a client approving their own job as the artisan', () => {
    expect(() => nextState('arrived', 'SEND_QUOTE', 'client')).toThrow(IllegalTransition);
  });
  it('forbids cancelling once work has started', () => {
    expect(() => nextState('in_progress', 'CANCEL', 'client')).toThrow(/wrong state/);
  });
  it('a revised quote pauses work until re-approved', () => {
    expect(nextState('in_progress', 'SEND_QUOTE', 'artisan')).toBe('quoted');
  });
  it('declining a quote closes the job with call-out only', () => {
    expect(nextState('quoted', 'DECLINE_QUOTE', 'client')).toBe('closed_callout_only');
  });
  it('every rule references real states', () => {
    for (const r of Object.values(TRANSITIONS)) {
      expect(JOB_STATES).toContain(r.to);
      r.from.forEach((f) => expect(JOB_STATES).toContain(f));
    }
  });
  it('lists the buttons each side sees', () => {
    expect(availableEvents('quoted', 'client').sort()).toEqual(['APPROVE_QUOTE', 'DECLINE_QUOTE']);
    expect(availableEvents('quoted', 'artisan')).toEqual(['SEND_QUOTE']);
  });
  it('start codes are always 4 digits', () => {
    expect(makeStartCode(() => 0)).toBe('0000');
    expect(makeStartCode(() => 0.99999)).toBe('9999');
  });
});
