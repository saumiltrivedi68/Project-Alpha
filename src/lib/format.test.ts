import { describe, expect, it } from 'vitest';
import { countdownLabel, dueLabel, dueShort } from './format';

const TODAY = '2026-10-30';

describe('dueLabel', () => {
  it('says overdue, today, tomorrow or in how many days', () => {
    expect(dueLabel('2026-10-27', TODAY)).toBe('Overdue by 3 days');
    expect(dueLabel('2026-10-29', TODAY)).toBe('Overdue by 1 day');
    expect(dueLabel('2026-10-30', TODAY)).toBe('Due today');
    expect(dueLabel('2026-10-31', TODAY)).toBe('Due tomorrow');
    expect(dueLabel('2026-11-08', TODAY)).toBe('Due in 9 days');
    expect(dueLabel(null, TODAY)).toBe('No due date');
  });
});

describe('dueShort', () => {
  it('gives a signed day count, today, or a dash', () => {
    expect(dueShort('2026-10-29', TODAY)).toBe('−1d');
    expect(dueShort('2026-10-30', TODAY)).toBe('today');
    expect(dueShort('2026-11-01', TODAY)).toBe('+2d');
    expect(dueShort(null, TODAY)).toBe('—');
  });
});

describe('countdownLabel', () => {
  it('counts down to the event and stops after it', () => {
    expect(countdownLabel('2026-11-22', TODAY)).toBe('T-23 days');
    expect(countdownLabel('2026-10-31', TODAY)).toBe('T-1 day');
    expect(countdownLabel('2026-10-30', TODAY)).toBe('Event day');
    expect(countdownLabel('2026-10-01', TODAY)).toBeNull();
    expect(countdownLabel(null, TODAY)).toBeNull();
  });
});
