import { describe, expect, it } from 'vitest';
import { suggestionPlacement } from './suggestion-placement';
const bounds = { top: 70, bottom: 700, left: 20, right: 700 };
describe('suggestion placement within modal/header/action bounds', () => {
 it('opens below when the full list fits', () => {
  expect(suggestionPlacement({ top: 100, bottom: 144, left: 30, width: 300 }, bounds)).toEqual({ side: 'below', top: 150, left: 30, width: 300, maxHeight: 280 });
 });
 it('flips above instead of covering the action bar', () => {
  const result = suggestionPlacement({ top: 600, bottom: 644, left: 30, width: 300 }, bounds);
  expect(result.side).toBe('above'); expect(result.top + result.maxHeight).toBeLessThan(600);
 });
 it('constrains the list height when neither direction fits', () => {
  const result = suggestionPlacement({ top: 160, bottom: 204, left: 30, width: 300 }, { ...bounds, bottom: 300 });
  expect(result.maxHeight).toBe(90); expect(result.top + result.maxHeight).toBeLessThanOrEqual(300);
 });
 it('clamps horizontal bounds without overflow', () => {
  const result = suggestionPlacement({ top: 120, bottom: 164, left: -40, width: 900 }, { ...bounds, right: 370 });
  expect(result.left).toBe(20); expect(result.width).toBe(350);
 });
 it('recomputes against a scrolled anchor and smaller viewport', () => {
  const anchor = { top: 250, bottom: 294, left: 30, width: 300 };
  const before = suggestionPlacement(anchor, bounds);
  const after = suggestionPlacement(anchor, { ...bounds, bottom: 330 });
  expect(before.side).toBe('below'); expect(after.side).toBe('above'); expect(after.top).toBeGreaterThanOrEqual(bounds.top);
 });
});
