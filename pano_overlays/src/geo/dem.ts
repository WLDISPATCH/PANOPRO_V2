import { fromBlob, type GeoTIFFImage } from 'geotiff';
import proj4 from 'proj4';
import { epsg, gridName, wgs84Transform } from './crs';
import { localFrame, type Vec } from './core';

export type Grid = {
  values: Float32Array;
  width: number; height: number;
  x: number; y: number; dx: number; dy: number;
  crs: string;
};
export type DemRequest = {
  file: Blob; center: [number, number]; radius: number; cell: number;
  override?: string; gridFile?: File;
};

export function bilinear(grid: Grid, x: number, y: number): number | undefined {
  const px = (x - grid.x) / grid.dx, py = (y - grid.y) / grid.dy;
  if (!Number.isFinite(px + py) || px < -0.5 || py < -0.5 ||
      px > grid.width - 0.5 || py > grid.height - 0.5) return;
  const u = Math.max(0, Math.min(grid.width - 1, px)), v = Math.max(0, Math.min(grid.height - 1, py));
  const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
  const at = (col: number, row: number) => grid.values[row * grid.width + col];
  const cells = [[at(i, j), (1 - fx) * (1 - fy)], [at(i + 1, j), fx * (1 - fy)],
    [at(i, j + 1), (1 - fx) * fy], [at(i + 1, j + 1), fx * fy]];
  let z = 0;
  for (const [value, weight] of cells) {
    if (weight <= 1e-10) continue;
    if (!Number.isFinite(value)) return;
    z += value * weight;
  }
  return z;
}

export async function registerGrid(file: File) {
  await proj4.nadgrid(gridName, await fromBlob(file)).ready;
}

export function sampler(grid: Grid) {
  const transform = wgs84Transform(grid.crs);
  return (lon: number, lat: number) => {
    const [x, y] = transform.forward([lon, lat]);
    return bilinear(grid, x, y);
  };
}

export function resolveHeight(point: Vec, flat: number, useFile: boolean,
    terrain?: (lon: number, lat: number) => number | undefined) {
  if (useFile && Number.isFinite(point[2])) return { z: point[2], fallback: false };
  const z = terrain?.(point[0], point[1]);
  return { z: z ?? flat, fallback: terrain !== undefined && z === undefined };
}

export class DemCrsError extends Error {}

function dimensions(image: GeoTIFFImage) {
  return [image.getWidth(), image.getHeight()] as const;
}

export async function loadDem(request: DemRequest, progress: (text: string) => void = () => {}): Promise<Grid> {
  const { file, center, radius, cell, override, gridFile } = request;
  if (!(radius > 0 && cell > 0) || !Number.isFinite(radius + cell)) throw new Error('Enter a positive DEM radius and cell size.');
  const tiff = await fromBlob(file);
  const base = await tiff.getImage();
  const keys = base.getGeoKeys() ?? {};
  const code = keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey;
  const crs = epsg(override || code);
  if (!crs) throw new DemCrsError('Choose a supported EPSG code for this DEM' + (code ? ' (GeoKeys report ' + code + ').' : '.'));
  if (crs === 'EPSG:3401') {
    if (!gridFile) throw new DemCrsError('EPSG:3401 requires the local ' + gridName + ' datum grid.');
    await registerGrid(gridFile);
  }
  if (base.getFileDirectory().ModelTransformation) {
    const matrix = base.getFileDirectory().ModelTransformation as number[];
    if (matrix[1] || matrix[4]) throw new Error('Export a north-up DEM before loading this rotated raster.');
  }
  const transform = wgs84Transform(crs);
  const [cx, cy] = transform.forward(center);
  const origin: Vec = [...center, 0];
  const frame = localFrame(origin);
  const distance = (x: number, y: number) => {
    const [lon, lat] = transform.inverse([x, y]);
    const [e, n] = frame([lon, lat, 0]);
    return Math.hypot(e, n);
  };
  const unit = crs === 'EPSG:4326' || crs === 'EPSG:4269' ? 0.001 : 1;
  const mx = distance(cx + unit, cy) / unit, my = distance(cx, cy + unit) / unit;
  if (!Number.isFinite(cx + cy + mx + my) || Math.min(mx, my) <= 0) throw new Error('Camera position is outside the DEM CRS domain.');
  const [ox, oy] = base.getOrigin();
  const affine = base.getFileDirectory().ModelTransformation as number[] | undefined;
  const resolution = affine ? [affine[0], affine[5]] : base.getResolution();
  function imageResolution(image: GeoTIFFImage): number[] {
    if (image === base) return resolution;
    const directory = image.getFileDirectory();
    const matrix = directory.ModelTransformation as number[] | undefined;
    if (matrix) return [matrix[0], matrix[5]];
    if (directory.ModelPixelScale) return image.getResolution();
    return [resolution[0] * base.getWidth() / image.getWidth(),
      resolution[1] * base.getHeight() / image.getHeight()];
  }
  if (!resolution.every(Number.isFinite) || !resolution[0] || !resolution[1]) {
    throw new Error('The DEM has an invalid pixel resolution.');
  }
  const rasterPoint = keys.GTRasterTypeGeoKey === 2;
  const x0 = ox - (rasterPoint ? resolution[0] / 2 : 0);
  const y0 = oy - (rasterPoint ? resolution[1] / 2 : 0);
  const [bw, bh] = dimensions(base);
  const extent = (c: number, r: number, origin: number, step: number, limit: number) => {
    const ends = [(c - r - origin) / step, (c + r - origin) / step].sort((a, b) => a - b);
    return [Math.max(0, ends[0]), Math.min(limit, ends[1])];
  };
  const [left, right] = extent(cx, radius / mx, x0, resolution[0], bw);
  const [top, bottom] = extent(cy, radius / my, y0, resolution[1], bh);
  if (left >= right || top >= bottom) throw new Error('The camera window does not overlap this DEM.');
  const width = Math.ceil((right - left) * Math.abs(resolution[0]) * mx / cell);
  const height = Math.ceil((bottom - top) * Math.abs(resolution[1]) * my / cell);
  const count = width * height;
  if (!Number.isFinite(count) || count > 40_000_000) throw new Error('DEM window exceeds 40 million cells (160 MB). Increase cell size or reduce radius.');
  const dx = (right - left) * resolution[0] / width, dy = (bottom - top) * resolution[1] / height;
  let level = base;
  for (let i = 1, n = await tiff.getImageCount(); i < n; i++) {
    const candidate = await tiff.getImage(i);
    const dir = candidate.getFileDirectory();
    if (!((Number(dir.NewSubfileType) & 1) || dir.SubfileType === 2)) continue;
    const [sx, sy] = imageResolution(candidate);
    if (Math.abs(sx) <= Math.abs(dx) * 1.01 && Math.abs(sy) <= Math.abs(dy) * 1.01 &&
        Math.abs(sx) >= Math.abs(imageResolution(level)[0])) level = candidate;
  }
  const [sx, sy] = imageResolution(level);
  const [sw, sh] = dimensions(level);
  const perTile = level.getTileWidth() * level.getTileHeight() *
    level.getSamplesPerPixel() * 8;
  if (perTile > 64 * 1024 ** 2) throw new Error('A source tile or strip exceeds the decode budget. Re-export as a tiled GeoTIFF with overviews.');
  const data: Grid = { width, height, crs, dx, dy, x: x0 + left * resolution[0] + dx / 2,
    y: y0 + top * resolution[1] + dy / 2, values: new Float32Array(count) };
  const col = (i: number) => Math.max(0, Math.min(sw - 1, Math.floor((data.x + dx * i - x0) / sx)));
  const row = (j: number) => Math.max(0, Math.min(sh - 1, Math.floor((data.y + dy * j - y0) / sy)));
  const nodata = level.getGDALNoData() ?? base.getGDALNoData();
  // Bound the decoded native-pixel window independently of the output grid size.
  const cols = Math.max(1, Math.min(256, Math.floor(768 / Math.max(1, Math.abs(dx / sx)))));
  const rows = Math.max(1, Math.min(256, Math.floor(768 / Math.max(1, Math.abs(dy / sy)))));
  const nativeCells = (col(width - 1) - col(0) + 1) * (row(height - 1) - row(0) + 1);
  progress('Reading ' + width + ' × ' + height + ' cells (' + Math.ceil(count * 4 / 1e6) +
    ' MB grid).' + (nativeCells > 100_000_000 ? ' Large source window. Tiled overviews can shorten this read.' : ''));
  for (let j = 0; j < height; j += rows) for (let i = 0; i < width; i += cols) {
    const endX = Math.min(width, i + cols), endY = Math.min(height, j + rows);
    const startX = col(i), startY = row(j), stopX = col(endX - 1) + 1, stopY = row(endY - 1) + 1;
    const pixels = await level.readRasters({ window: [startX, startY, stopX, stopY], samples: [0], interleave: true });
    for (let v = j; v < endY; v++) for (let u = i; u < endX; u++) {
      const z = Number(pixels[(row(v) - startY) * (stopX - startX) + col(u) - startX]);
      data.values[v * width + u] = z === nodata ||
        (pixels instanceof Float32Array && z === Math.fround(nodata ?? NaN)) || !Number.isFinite(z) ? NaN : z;
    }
  }
  return data;
}
