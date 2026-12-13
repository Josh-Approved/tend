/** Trust-core tests for first / again reminders on birthdays and dates. */

import { describe, it, expect } from '@jest/globals';
import { cleanDateChoice, cleanDateReminder, reminderOffsets, repeatPresetsFor } from '../dateReminder';

describe('reminderOffsets', () => {
  it('just once, whenever the first one is', () => {
    expect(reminderOffsets({ leadDays: 0, repeatDays: null })).toEqual([0]);
    expect(reminderOffsets({ leadDays: 7, repeatDays: null })).toEqual([7]);
  });
  it('again on the day', () => {
    expect(reminderOffsets({ leadDays: 7, repeatDays: 0 })).toEqual([7, 0]);
  });
  it('a repeat always lands on the day, even when it does not divide evenly', () => {
    expect(reminderOffsets({ leadDays: 7, repeatDays: 3 })).toEqual([7, 4, 1, 0]);
    expect(reminderOffsets({ leadDays: 3, repeatDays: 1 })).toEqual([3, 2, 1, 0]);
    expect(reminderOffsets({ leadDays: 14, repeatDays: 7 })).toEqual([14, 7, 0]);
  });
  it('never goes past the day: a birthday that has been cannot be chased', () => {
    for (const leadDays of [1, 2, 5, 30]) {
      for (const repeatDays of [0, 1, 3, 7]) {
        expect(Math.min(...reminderOffsets({ leadDays, repeatDays }))).toBe(0);
      }
    }
  });
});

describe('cleanDateReminder', () => {
  it('a repeat that no longer fits inside the lead becomes "on the day"', () => {
    expect(cleanDateReminder({ leadDays: 3, repeatDays: 7 })).toEqual({ leadDays: 3, repeatDays: 0 });
  });
  it('nothing repeats when the first reminder is already the day', () => {
    expect(cleanDateReminder({ leadDays: 0, repeatDays: 1 })).toEqual({ leadDays: 0, repeatDays: null });
  });
  it('clamps and refuses junk', () => {
    expect(cleanDateReminder({ leadDays: 9999, repeatDays: null })!.leadDays).toBe(90);
    expect(cleanDateReminder({ repeatDays: 1 })).toBeNull();
    expect(cleanDateReminder('off')).toBeNull();
    expect(cleanDateReminder(null)).toBeNull();
    expect(cleanDateReminder({ leadDays: '7', repeatDays: 1 })).toBeNull();
    expect(cleanDateReminder({ leadDays: 7, repeatDays: 'daily' })).toEqual({ leadDays: 7, repeatDays: null });
    expect(cleanDateReminder({ leadDays: 7, repeatDays: 7 })).toEqual({ leadDays: 7, repeatDays: 0 });
  });
  it('a single date can also be off, or have no choice of its own', () => {
    expect(cleanDateChoice('off')).toBe('off');
    expect(cleanDateChoice(undefined)).toBeUndefined();
  });
});

it('only offers repeats that fit before the day', () => {
  expect(repeatPresetsFor(1)).toEqual([null, 0]);
  expect(repeatPresetsFor(7)).toEqual([null, 0, 1, 3]);
  expect(repeatPresetsFor(14)).toEqual([null, 0, 1, 3, 7]);
});
