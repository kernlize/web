import { describe, expect, it } from 'vitest';
import { leaseWords } from './lease-words';

describe('leaseWords', () => {
  it('writes the lease lengths the kernel offers in plain words', () => {
    expect(leaseWords(5 * 60_000)).toBe('5 minutes');
    expect(leaseWords(10 * 60_000)).toBe('10 minutes');
    expect(leaseWords(60 * 60_000)).toBe('1 hour');
    expect(leaseWords(24 * 60 * 60_000)).toBe('1 day');
  });

  it('uses the largest whole unit that divides the length', () => {
    expect(leaseWords(60_000)).toBe('1 minute');
    expect(leaseWords(1_000)).toBe('1 second');
    expect(leaseWords(90_000)).toBe('90 seconds');
  });

  it('keeps milliseconds when no whole second fits', () => {
    expect(leaseWords(1_500)).toBe('1500 ms');
  });
});
