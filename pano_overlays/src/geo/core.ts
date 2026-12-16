export type Vec = readonly [number, number, number];
export type Pixel = [number, number];
export const rad = Math.PI / 180;
const a = 6378137;
const e2 = 6.6943799901413165e-3;
export const wrap01 = (n: number) => n - Math.floor(n);
export const wrapDegrees = (n: number) => {
  const degrees = n % 360;
  return degrees < 0 ? degrees + 360 : degrees === 0 ? 0 : degrees;
};
export const signedDegrees = (n: number) => wrapDegrees(n + 180) - 180;

export function ecef([lon, lat, height]: Vec): Vec {
  const phi = lat * rad, lambda = lon * rad;
  const sin = Math.sin(phi);
  // WGS84 prime vertical radius, followed by the ellipsoidal Cartesian position.
  const radius = a / Math.sqrt(1 - e2 * sin * sin);
  return [(radius + height) * Math.cos(phi) * Math.cos(lambda),
    (radius + height) * Math.cos(phi) * Math.sin(lambda),
    (radius * (1 - e2) + height) * sin];
}

export function localFrame(camera: Vec) {
  const [ox, oy, oz] = ecef(camera);
  const l = camera[0] * rad, p = camera[1] * rad;
  const sl = Math.sin(l), cl = Math.cos(l), sp = Math.sin(p), cp = Math.cos(p);
  return (target: Vec): Vec => {
    const [tx, ty, tz] = ecef(target);
    const x = tx - ox, y = ty - oy, z = tz - oz;
    // Rotate the displacement into true east, north and ellipsoid-normal up.
    return [-sl * x + cl * y, -sp * cl * x - sp * sl * y + cp * z,
      cp * cl * x + cp * sl * y + sp * z];
  };
}

export function angles([east, north, up]: Vec): Pixel {
  const horizontal = Math.hypot(east, north);
  return [horizontal < 1e-8 ? 0 : wrapDegrees(Math.atan2(east, north) / rad),
    Math.atan2(up, horizontal < 1e-8 ? 0 : horizontal) / rad];
}

export function toPixel(az: number, el: number, heading: number, width: number, height: number): Pixel {
  return [width * wrap01((az - heading) / 360 + 0.5), height * (0.5 - el / 180)];
}

export function fromPixel(x: number, y: number, heading: number, width: number, height: number): Pixel {
  return [wrapDegrees(heading + (x / width - 0.5) * 360), (0.5 - y / height) * 180];
}

export function sphere(az: number, el: number, heading: number) {
  return { yaw: signedDegrees(az - heading) * rad, pitch: el * rad };
}

export function densify(path: Vec[], spacing: number): Vec[] {
  if (!Number.isFinite(spacing) || spacing <= 0) throw new Error("Spacing must be positive.");
  if (!path.length) return [];
  const result: Vec[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const [lon, lat, z] = path[i - 1];
    const [nextLon, nextLat, nextZ] = path[i];
    const dl = signedDegrees(nextLon - lon), dp = nextLat - lat;
    // A conservative upper bound on the WGS84 length of the interpolated lon/lat edge.
    const maxCos = lat * nextLat <= 0 ? 1 : Math.cos(Math.min(Math.abs(lat), Math.abs(nextLat)) * rad);
    const dz = nextZ - z;
    const length = Math.hypot(6400000 * rad * dl * maxCos, 6400000 * rad * dp, Number.isFinite(dz) ? dz : 0);
    const steps = Math.max(1, Math.ceil(length / spacing));
    if (result.length + steps > 250000) throw new Error("An edge path exceeds 250,000 samples. Increase spacing or simplify the layer.");
    for (let j = 1; j < steps; j++) {
      const t = j / steps;
      result.push([signedDegrees(lon + t * dl), lat + t * dp, z + t * dz]);
    }
    result.push(path[i]);
  }
  return result;
}

export function splitSeam(points: Pixel[], width: number): Pixel[][] {
  if (!points.length) return [];
  const pieces: Pixel[][] = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    if (Math.abs(x1 - x0) > width / 2) {
      const edge = x0 > x1 ? width : 0;
      const x = x1 + (edge === width ? width : -width);
      const y = y0 + (y1 - y0) * (edge - x0) / (x - x0);
      pieces.at(-1)!.push([edge, y]);
      pieces.push([[width - edge, y]]);
    }
    pieces.at(-1)!.push(points[i]);
  }
  return pieces;
}

export function calibration(expectedAz: number, x: number, width: number) {
  return signedDegrees(expectedAz - (x / width - 0.5) * 360);
}

export function summarizeChecks(offsets: number[]) {
  const x = offsets.reduce((sum, offset) => sum + Math.cos(offset * rad), 0);
  const y = offsets.reduce((sum, offset) => sum + Math.sin(offset * rad), 0);
  if (Math.hypot(x, y) <= offsets.length * 1e-10) return null;
  const mean = signedDegrees(Math.atan2(y, x) / rad);
  return { mean, residuals: offsets.map(offset => signedDegrees(offset - mean)) };
}

