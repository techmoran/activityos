import { describe, expect, it } from 'vitest';
import { getInitials } from './student-display';

describe('getInitials', () => {
  it('returns uppercase initials for student names', () => {
    expect(getInitials('maya', 'patel')).toBe('MP');
  });

  it('handles single-character names', () => {
    expect(getInitials('a', 'b')).toBe('AB');
  });
});
