import type { Pixel } from './core';
import type { Crop } from './pano';

type Border = { axis: 0 | 1; limit: number; sign: 1 | -1 };

export function cropClip(crop: Crop) {
  const borders: Border[] = [
    { axis: 0, limit: crop.croppedX, sign: 1 },
    { axis: 0, limit: crop.croppedX + crop.croppedWidth, sign: -1 },
    { axis: 1, limit: crop.croppedY, sign: 1 },
    { axis: 1, limit: crop.croppedY + crop.croppedHeight, sign: -1 },
  ];
  const contains = (point: Pixel) => borders.every(b => (point[b.axis] - b.limit) * b.sign >= 0);
  function distance(point: Pixel, border: Border) {
    return (point[border.axis] - border.limit) * border.sign;
  }
  const between = (a: Pixel, b: Pixel, t: number): Pixel =>
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  function segment(a: Pixel, b: Pixel): [Pixel, Pixel] | undefined {
    let from = 0, to = 1;
    for (const border of borders) {
      const d0 = distance(a, border), d1 = distance(b, border);
      if (d0 < 0 && d1 < 0) return;
      if (d0 < 0) from = Math.max(from, d0 / (d0 - d1));
      if (d1 < 0) to = Math.min(to, d0 / (d0 - d1));
    }
    if (from < to) return [from ? between(a, b, from) : a, to === 1 ? b : between(a, b, to)];
  }
  function line(path: Pixel[]) {
    const paths: Pixel[][] = [];
    let last: Pixel | undefined;
    for (let i = 1; i < path.length; i++) {
      const part = segment(path[i - 1], path[i]);
      if (!part) { last = undefined; continue; }
      if (last === part[0]) paths.at(-1)!.push(part[1]);
      else paths.push(part);
      last = part[1];
    }
    return paths;
  }
  function ring(path: Pixel[]) {
    for (const border of borders) {
      if (!path.length) break;
      const clipped: Pixel[] = [];
      let a = path.at(-1)!;
      for (const b of path) {
        const d0 = distance(a, border), d1 = distance(b, border);
        if ((d0 < 0) !== (d1 < 0)) clipped.push(between(a, b, d0 / (d0 - d1)));
        if (d1 >= 0) clipped.push(b);
        a = b;
      }
      path = clipped;
    }
    return path;
  }
  return { contains, line, ring };
}
