import { describe, expect, it } from 'vitest';
import proj4 from 'proj4';
import { EquirectangularAdapter } from '@photo-sphere-viewer/core';
import { angles, calibration, densify, ecef, fromPixel, localFrame, rad,
  signedDegrees, sphere, splitSeam, summarizeChecks, toPixel } from './core';

const width = 3600, height = 1800;
describe('true-north panorama projection', () => {
  it('puts a due-east ENU point at three quarters width on the horizon', () => {
    const [az, el] = angles([100, 0, 0]);
    expect(az).toBe(90);
    expect(el).toBe(0);
    expect(toPixel(az, el, 0, width, height)).toEqual([2700, 900]);
  });

  it('looks down 45° at a point 100 m north and 100 m lower', () => {
    expect(angles([0, 100, -100])).toEqual([0, -45]);
  });

  it('projects the nadir to the last row', () => {
    const enu = localFrame([-111.4, 56.9, 150])([-111.4, 56.9, 0]);
    const [az, el] = angles(enu);
    expect(toPixel(az, el, 0, width, height)[1]).toBe(height);
  });

  it.each([[0, 0], [129, 743], [3599.9, 1800]])('round-trips pixel %s, %s', (x, y) => {
    const [az, el] = fromPixel(x, y, 13, width, height);
    const [px, py] = toPixel(az, el, 13, width, height);
    expect(px).toBeCloseTo(x, 9);
    expect(py).toBeCloseTo(y, 9);
  });

  it('splits a due-south crossing and preserves both seam endpoints', () => {
    const before = toPixel(179, -10, 0, width, height);
    const after = toPixel(181, -12, 0, width, height);
    const parts = splitSeam([before, after], width);
    expect(parts).toHaveLength(2);
    expect(parts[0][1][0]).toBe(width);
    expect(parts[1][0][0]).toBe(0);
    expect(parts[0][1][1]).toBeCloseTo(parts[1][0][1]);
    expect(splitSeam([], width)).toEqual([]);
    expect(splitSeam([before], width)).toEqual([[before]]);
  });

  it('recovers a synthetic 3° heading offset for multiple targets', () => {
    const offsets = [0, 90, 271].map(az => calibration(az, toPixel(az, -10, 3, width, height)[0], width));
    for (const offset of offsets) expect(Math.abs(offset - 3)).toBeLessThan(0.01);
    expect(summarizeChecks(offsets)?.mean).toBeCloseTo(3);
    expect(summarizeChecks([179, -179])).toEqual({ mean: -180, residuals: [-1, 1] });
    expect(summarizeChecks([0, 180])).toBeNull();
    expect(summarizeChecks([])).toBeNull();
  });

  it('differs from UTM grid azimuth away from the central meridian', () => {
    const origin = [-114, 56.9, 0] as const, target = [-114, 56.901, 0] as const;
    const grid = proj4('EPSG:4326', '+proj=utm +zone=12 +datum=WGS84 +units=m');
    const [x0, y0] = grid.forward([origin[0], origin[1]]);
    const [x1, y1] = grid.forward([target[0], target[1]]);
    const gridAz = Math.atan2(x1 - x0, y1 - y0) / rad;
    const [az] = angles(localFrame(origin)(target));
    expect(signedDegrees(az)).toBeCloseTo(0, 7);
    expect(Math.abs(signedDegrees(gridAz - az))).toBeGreaterThan(2);
  });

  it('keeps densified segments within 5 m and handles edges at the antimeridian', () => {
    const points = densify([[179.999, 56.9, 0], [-179.999, 56.9, 0]], 5);
    expect(points.length).toBeGreaterThan(20);
    expect(points.length).toBeLessThan(30);
    for (let i = 1; i < points.length; i++) {
      const delta = ecef(points[i]).map((v, j) => v - ecef(points[i - 1])[j]);
      expect(Math.hypot(...delta)).toBeLessThanOrEqual(5);
    }
    expect(() => densify(points, 0)).toThrow();
    expect(densify([], 5)).toEqual([]);
  });

  it('matches the PSV coordinate conversion for the orientation test marker', () => {
    const tex = { textureX: 2700, textureY: 750 };
    const data = { fullWidth: width, fullHeight: height, croppedWidth: width, croppedHeight: height,
      croppedX: 0, croppedY: 0, poseHeading: 0, posePitch: 0, poseRoll: 0 };
    const psv = EquirectangularAdapter.prototype.textureCoordsToSphericalCoords(tex, data);
    const marker = sphere(90, 15, 0);
    expect(marker.yaw).toBeCloseTo(psv.yaw, 10);
    expect(marker.pitch).toBeCloseTo(psv.pitch, 10);
    expect(sphere(270, -15, 0)).toEqual({ yaw: -Math.PI / 2, pitch: -Math.PI / 12 });
  });
});
