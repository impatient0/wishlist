import { describe, expect, it } from 'vitest';
import { STAMP_MASKS, getStampStyle, hashString } from './stamps';

describe('deterministic rubber stamps (DESIGN.md §5.6)', () => {
  it('ships exactly 6 procedural SVG masks with zero <filter> elements and zero raw hex colours', () => {
    expect(STAMP_MASKS).toHaveLength(6);
    for (const mask of STAMP_MASKS) {
      expect(mask.startsWith('url("data:image/svg+xml,')).toBe(true);
      const decoded = decodeURIComponent(mask);
      expect(decoded).toContain('<mask ');
      expect(decoded).not.toContain('<filter');
      expect(decoded).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });

  it('produces stable rotation, translation, and mask selection within bounds', () => {
    const first = getStampStyle('item-alpha');
    const second = getStampStyle('item-alpha');
    expect(first).toEqual(second);
    expect(hashString('item-alpha')).toBe(hashString('item-alpha'));

    const seenMasks = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      const style = getStampStyle(`gift-${i}`);
      const absRot = Math.abs(style.rotationDeg);
      expect(absRot).toBeGreaterThanOrEqual(2.5);
      expect(absRot).toBeLessThanOrEqual(8);
      expect(style.dx).toBeGreaterThanOrEqual(-14);
      expect(style.dx).toBeLessThanOrEqual(14);
      expect(style.dy).toBeGreaterThanOrEqual(-4);
      expect(style.dy).toBeLessThanOrEqual(4);
      expect(style.maskIndex).toBeGreaterThanOrEqual(0);
      expect(style.maskIndex).toBeLessThan(6);
      seenMasks.add(style.maskIndex);
    }
    expect(seenMasks.size).toBe(6);

    const compact = getStampStyle('item-alpha', true);
    expect(compact.dx).toBe(0);
    expect(compact.dy).toBe(0);
    expect(compact.rotationDeg).toBe(first.rotationDeg);
    expect(compact.maskIndex).toBe(first.maskIndex);
  });
});
