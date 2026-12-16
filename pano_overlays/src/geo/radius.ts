import { signedDegrees, type localFrame, type Vec } from './core';

export function clipRadius(path: Vec[], frame: ReturnType<typeof localFrame>, radius: number, ring = false) {
  const horizontal = ([lon, lat]: Vec) => frame([lon, lat, 0]);
  const samples = path.map(horizontal);
  const inside = samples.map(([e, n]) => Math.hypot(e, n) <= radius);
  const cut = inside.some(value => !value);
  if (!path.length) return { pieces: [], cut };
  if (!cut) return { pieces: [path], cut };

  const pieces: Vec[][] = [];
  let piece: Vec[] | undefined;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const [e, n] = samples[i - 1], [endE, endN] = samples[i];
    const interpolate = (t: number): Vec => [
      signedDegrees(a[0] + signedDegrees(b[0] - a[0]) * t),
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const distance = (t: number) => {
      const [east, north] = horizontal(interpolate(t));
      return Math.hypot(east, north);
    };
    let interior = inside[i - 1] ? 0 : 1;
    if (!inside[i - 1] && !inside[i]) {
      // The closest point on the short ENU chord detects crossings with both ends outside.
      const de = endE - e, dn = endN - n;
      interior = -(e * de + n * dn) / (de * de + dn * dn);
      if (!(interior > 0 && interior < 1) || distance(interior) >= radius) {
        piece = undefined;
        continue;
      }
    }
    const boundary = (outside: number) => {
      // Solve on the interpolated geographic edge so the emitted sample remains inside.
      let inner = interior;
      for (let j = 0; j < 32; j++) {
        const middle = (outside + inner) / 2;
        if (distance(middle) <= radius) inner = middle;
        else outside = middle;
      }
      return inner;
    };
    const start = inside[i - 1] ? 0 : boundary(0);
    const end = inside[i] ? 1 : boundary(1);
    if (start >= end) { piece = undefined; continue; }
    const first = start === 0 ? a : interpolate(start);
    const last = end === 1 ? b : interpolate(end);
    if (piece && start === 0) piece.push(last);
    else { piece = [first, last]; pieces.push(piece); }
    if (end !== 1) piece = undefined;
  }
  if (ring && pieces.length > 1 && pieces[0][0] === path[0] && pieces.at(-1)!.at(-1) === path.at(-1)) {
    pieces[0] = pieces.pop()!.concat(pieces[0].slice(1));
  }
  return { pieces, cut };
}
