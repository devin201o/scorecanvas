import { describe, expect, it } from 'vitest';
import { wedgeAt } from './radial';

describe('wedgeAt', () => {
  it('numbers slices clockwise from the top', () => {
    expect(wedgeAt(0, -100, 6)).toBe(0); // up
    expect(wedgeAt(100, -58, 6)).toBe(1); // 60°: up-right
    expect(wedgeAt(100, 58, 6)).toBe(2); // 120°: down-right
    expect(wedgeAt(0, 100, 6)).toBe(3); // down
    expect(wedgeAt(-100, 0, 4)).toBe(3); // left, with 4 slices
  });

  it('wraps around just left of the top', () => {
    expect(wedgeAt(-10, -100, 6)).toBe(0);
    expect(wedgeAt(-100, -40, 6)).toBe(5);
  });

  it('splits at slice boundaries', () => {
    // 6 slices: slice 0 spans -30°..30°.
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return wedgeAt(100 * Math.sin(a), -100 * Math.cos(a), 6);
    };
    expect(at(29)).toBe(0);
    expect(at(31)).toBe(1);
    expect(at(-29)).toBe(0);
    expect(at(-31)).toBe(5);
  });

  it('has a dead zone in the centre', () => {
    expect(wedgeAt(5, 5, 6)).toBe(-1);
    expect(wedgeAt(0, -40, 6, 50)).toBe(-1);
  });
});
