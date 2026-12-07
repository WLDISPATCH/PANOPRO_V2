import { describe, expect, it } from 'vitest';
import { localFrame, type Vec } from './core';
import { clipRadius } from './radius';
import { limitFeature, project } from '../render';
import type { Feature } from '../layers';

const frame = localFrame([-111.4, 56.9, 0]);
const point = (east: number, north = 0, z = 0): Vec =>
  [-111.4 + east / 61000, 56.9 + north / 111000, z];
const distance = ([lon, lat]: Vec) => {
  const [east, north] = frame([lon, lat, 0]);
  return Math.hypot(east, north);
};
const radius = 100;
const near = point(98), far = point(102);
const ring = [point(97, -2), point(102, -2), point(102, 2), point(97, 2), point(97, -2)];

describe('clipRadius', () => {
  it('returns an inside path unchanged and ignores height', () => {
    const path = [point(96, 0, NaN), point(98, 0, 100000)];
    expect(clipRadius(path, frame, radius)).toEqual({ pieces: [path], cut: false });
  });

  it('returns no pieces for a fully outside path', () => {
    expect(clipRadius([far, point(104)], frame, radius)).toEqual({ pieces: [], cut: true });
  });

  it('cuts a crossing within a centimetre of the radius', () => {
    const { pieces } = clipRadius([near, far], frame, radius);
    expect(pieces).toHaveLength(1);
    expect(pieces[0][0]).toBe(near);
    expect(Math.abs(distance(pieces[0][1]) - radius)).toBeLessThan(0.01);
  });

  it('keeps one piece for an out–in–out path', () => {
    const { pieces } = clipRadius([point(102, -2), near, point(102, 2)], frame, radius);
    expect(pieces).toHaveLength(1);
    expect(pieces[0][1]).toBe(near);
    for (const vertex of [pieces[0][0], pieces[0][2]]) expect(Math.abs(distance(vertex) - radius)).toBeLessThan(0.01);
  });

  it('splits an in–out–in path into two pieces', () => {
    const last = point(98, 2);
    const { pieces } = clipRadius([near, far, last], frame, radius);
    expect(pieces).toHaveLength(2);
    expect(pieces[0][0]).toBe(near);
    expect(pieces[1].at(-1)).toBe(last);
  });

  it('reports a cut ring and keeps its connected outline together across the closing vertex', () => {
    const { pieces, cut } = clipRadius(ring, frame, radius, true);
    expect(cut).toBe(true);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toHaveLength(4);
    expect(pieces[0].every(vertex => distance(vertex) <= radius)).toBe(true);
  });

  it('keeps an inside segment when both ends lie just outside the radius', () => {
    const path = [point(0, -102), point(0, 102)];
    const { pieces } = clipRadius(path, frame, radius);
    expect(pieces).toHaveLength(1);
    for (const vertex of pieces[0]) expect(Math.abs(distance(vertex) - radius)).toBeLessThan(0.01);
  });
});

describe('radius-limited overlays', () => {
  const polygon: Feature = { name: 'Boundary', kind: 'polygon', paths: [ring] };
  const camera = localFrame([-111.4, 56.9, 80]);

  it('hides a feature beyond the radius', () => {
    expect(limitFeature({ name: 'Far', kind: 'point', paths: [[far]] }, frame, radius))
      .toEqual({ feature: undefined, clipped: false });
  });

  it('projects a crossing polygon as an outline and looks up only retained vertices', () => {
    const { feature, clipped } = limitFeature(polygon, frame, radius);
    expect(clipped).toBe(true);
    const sampled: Vec[] = [];
    const overlay = project(feature!, '#fff', camera, 0, 3600, 1800, vertex => {
      sampled.push(vertex);
      return { z: 0, fallback: distance(vertex) > radius };
    });
    expect(overlay.kind).toBe('line');
    expect(overlay.fallback).toBe(0);
    expect(sampled).toHaveLength(4);
    expect(sampled.every(vertex => distance(vertex) <= radius)).toBe(true);
  });

  it('keeps polygon fill when all vertices are inside the radius', () => {
    const inside: Feature = { ...polygon, paths: [[point(88, -2), point(92), point(88, 2), point(88, -2)]] };
    expect(limitFeature(inside, frame, radius)).toEqual({ feature: inside, clipped: false });
  });

  it('keeps the same projected pixels in flat mode with a radius configured', () => {
    const elevation = () => ({ z: 0, fallback: false });
    const settings = { windowRadius: 100 };
    const displayRadius = (mode: 'dem' | 'flat') => mode === 'dem' ? settings.windowRadius : null;
    const flat = limitFeature(polygon, frame, displayRadius('flat'));
    expect(project(flat.feature!, '#fff', camera, 0, 3600, 1800, elevation))
      .toEqual(project(polygon, '#fff', camera, 0, 3600, 1800, elevation));
  });
});
