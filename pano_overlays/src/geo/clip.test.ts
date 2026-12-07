import { describe, expect, it } from 'vitest';
import { cropClip } from './clip';
import type { Pixel } from './core';

const clip = cropClip({
  fullWidth: 4000, fullHeight: 2000,
  croppedX: 300, croppedY: 250, croppedWidth: 2000, croppedHeight: 900,
});

describe('cropClip.contains', () => {
  it('accepts a point inside the crop', () => {
    expect(clip.contains([1000, 600])).toBe(true);
  });

  it('rejects a point outside the crop', () => {
    expect(clip.contains([299, 600])).toBe(false);
  });

  it('includes points exactly on all four edges', () => {
    const edges: Pixel[] = [[300, 600], [2300, 600], [1000, 250], [1000, 1150]];
    for (const point of edges) expect(clip.contains(point)).toBe(true);
  });
});

describe('cropClip.line', () => {
  it('keeps an inside path unchanged as one piece', () => {
    const path: Pixel[] = [[500, 400], [900, 700]];
    expect(clip.line(path)).toEqual([path]);
  });

  it('discards a path entirely outside', () => {
    expect(clip.line([[100, 400], [200, 700]])).toEqual([]);
  });

  it('cuts a one-edge crossing exactly at the edge', () => {
    expect(clip.line([[500, 700], [100, 500]])).toEqual([[[500, 700], [300, 600]]]);
  });

  it('keeps one piece with both ends on the border for an entering and leaving path', () => {
    expect(clip.line([[100, 600], [2500, 600]])).toEqual([[[300, 600], [2300, 600]]]);
  });

  it('returns two pieces when the path leaves and re-enters', () => {
    expect(clip.line([[500, 400], [100, 600], [500, 800]])).toEqual([
      [[500, 400], [300, 500]],
      [[300, 700], [500, 800]],
    ]);
  });

  it('merges several consecutive inside segments into one piece', () => {
    const path: Pixel[] = [[500, 400], [800, 700], [1200, 500], [1700, 950]];
    expect(clip.line(path)).toEqual([path]);
  });
});

describe('cropClip.ring', () => {
  it('keeps an inside polygon unchanged', () => {
    const ring: Pixel[] = [[500, 400], [900, 500], [600, 800]];
    expect(clip.ring(ring)).toEqual(ring);
  });

  it('clips a polygon covering the crop to its four corners', () => {
    const corners = clip.ring([[100, 50], [3300, 50], [3300, 1650], [100, 1650]]);
    expect(corners).toHaveLength(4);
    expect(corners).toEqual(expect.arrayContaining([[300, 250], [2300, 250], [2300, 1150], [300, 1150]]));
  });

  it('keeps a partial overlap inside the crop with exact edge intersections', () => {
    const clipped = clip.ring([[100, 350], [500, 350], [500, 750], [100, 750]]);
    expect(clipped).toHaveLength(4);
    expect(clipped.every(clip.contains)).toBe(true);
    expect(clipped).toEqual(expect.arrayContaining([[300, 350], [500, 350], [500, 750], [300, 750]]));
  });

  it('discards a polygon entirely outside', () => {
    expect(clip.ring([[100, 350], [200, 450], [150, 750]])).toEqual([]);
  });
});
