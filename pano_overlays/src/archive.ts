import { unzipSync } from 'fflate';
import { combine, parseDbf, parseShp } from 'shpjs';
import { epsg, wgs84Transform } from './geo/crs';

const maxArchive = 96 * 1024 ** 2;
function extract(data: Uint8Array, extensions: RegExp) {
  if (data.byteLength > maxArchive) throw new Error('ZIP exceeds the 96 MiB input limit.');
  let total = 0;
  return unzipSync(data, { filter(file) {
    if (!extensions.test(file.name)) return false;
    total += file.originalSize;
    if (total > maxArchive) throw new Error('Selected ZIP entries exceed the 96 MiB decoded limit.');
    return true;
  } });
}

export function kmzKml(data: Uint8Array) {
  const entries = extract(data, /\.kml$/i);
  const paths = Object.keys(entries);
  const main = paths.find(path => path.toLowerCase() === 'doc.kml') ?? paths[0];
  if (!main) throw new Error('The KMZ has no KML document.');
  return new TextDecoder().decode(entries[main]);
}

export function reprojectShp(shp: Uint8Array, prj: string) {
  const projection = prj.trim();
  if (!projection) throw new Error('The shapefile projection (.prj) is missing.');
  const code = /^EPSG:\d+$/i.test(projection) ? epsg(projection) : projection;
  if (!code) throw new Error('Unrecognized shapefile EPSG code.');
  const transform = wgs84Transform(code);
  function coordinates(value: unknown[]): unknown[] {
    if (typeof value[0] !== 'number') return value.map(part => coordinates(part as unknown[]));
    const [lon, lat] = transform.inverse([Number(value[0]), Number(value[1])]);
    if (!Number.isFinite(lon + lat)) throw new Error('A shapefile coordinate falls outside its projection domain.');
    return [lon, lat, ...value.slice(2)];
  }
  return parseShp(shp).map(shape => shape && { ...shape, coordinates: coordinates(shape.coordinates) });
}

export function shapefiles(data: Uint8Array) {
  const entries = new Map(Object.entries(extract(data, /\.(shp|prj|dbf|cpg)$/i))
    .map(([name, bytes]) => [name.toLowerCase(), bytes]));
  const files = [...entries.keys()].filter(path => path.endsWith('.shp'));
  if (!files.length) throw new Error('The ZIP has no shapefile.');
  const decode = new TextDecoder();
  return files.map(path => {
    const base = path.slice(0, -4);
    const read = (extension: string) => entries.get(base + extension);
    const prj = read('.prj'), dbf = read('.dbf'), cpg = read('.cpg');
    if (!prj) throw new Error('Missing .prj for ' + path);
    const shapes = reprojectShp(read('.shp')!, decode.decode(prj));
    return { name: path.split('/').at(-1)!, data: combine([shapes, dbf ? parseDbf(dbf, cpg ? decode.decode(cpg).trim() : undefined) : []]) };
  });
}
