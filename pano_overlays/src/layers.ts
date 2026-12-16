import { kml } from '@tmcw/togeojson';
import { densify, type Vec } from './geo/core';
import { kmzKml, shapefiles } from './archive';

export type Feature = { name: string; kind: 'point' | 'line' | 'polygon'; paths: Vec[][] };
export type Layer = { name: string; color: string; visible: boolean; features: Feature[] };

function vertex(value: unknown): Vec {
  if (!Array.isArray(value)) throw new Error('Invalid GIS coordinate.');
  const [lon, lat, z] = value;
  if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) ||
      !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
    throw new Error('Expected WGS84 longitude and latitude in decimal degrees.');
  }
  return [lon, lat, Number.isFinite(z) ? z : NaN];
}

function path(value: unknown, minimum: number) {
  if (!Array.isArray(value) || value.length < minimum) throw new Error('Incomplete GIS path.');
  return value.map(vertex);
}

export function parseShapes(data: any): Feature[] {
  const features: Feature[] = [];
  function visit(node: any, name = 'Unnamed feature') {
    if (!node) return;
    const coords = node.coordinates;
    switch (node.type) {
      case 'FeatureCollection': node.features.forEach((item: unknown) => visit(item)); break;
      case 'Feature': {
        const label = Object.entries(node.properties ?? {}).find(([key, value]) => /^name$/i.test(key) && value != null)?.[1];
        visit(node.geometry, String(label ?? node.id ?? name));
        break;
      }
      case 'GeometryCollection': node.geometries.forEach((item: unknown) => visit(item, name)); break;
      case 'Point': features.push({ name, kind: 'point', paths: [[vertex(coords)]] }); break;
      case 'LineString': features.push({ name, kind: 'line', paths: [path(coords, 2)] }); break;
      case 'Polygon': {
        if (!Array.isArray(coords) || !coords.length) throw new Error('Empty polygon.');
        const paths = coords.map((ring: unknown) => {
          const points = path(ring, 3);
          const first = points[0], last = points.at(-1)!;
          if (first[0] !== last[0] || first[1] !== last[1]) points.push(first);
          return points;
        });
        features.push({ name, kind: 'polygon', paths });
        break;
      }
      case 'MultiPoint':
      case 'MultiLineString':
      case 'MultiPolygon':
        coords.forEach((coordinates: unknown) => visit({ type: node.type.slice(5), coordinates }, name));
        break;
      default: throw new Error('Unsupported GeoJSON geometry.');
    }
  }
  if (data?.crs) throw new Error('Convert the layer to standard WGS84 GeoJSON before opening it.');
  visit(data);
  if (!features.length) throw new Error('The file contains no supported geometries.');
  return features;
}

export function parseKml(content: string) {
  const doc = new DOMParser().parseFromString(content, 'application/xml');
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'kml') {
    throw new Error('Invalid KML document.');
  }
  return parseShapes(kml(doc));
}

export async function readShapes(file: File) {
  const name = file.name;
  if (/\.(kmz|zip)$/i.test(name)) {
    if (file.size > 96 * 1024 ** 2) throw new Error('ZIP exceeds the 96 MiB input limit.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.kmz$/i.test(name)) return [{ name, features: parseKml(kmzKml(bytes)) }];
    return shapefiles(bytes).map(entry => ({ name: name + ' / ' + entry.name, features: parseShapes(entry.data) }));
  }
  const content = await file.text();
  return [{ name, features: /\.kml$/i.test(name) ? parseKml(content) : parseShapes(JSON.parse(content)) }];
}

export function sampleFeatures(features: Feature[], spacing: number) {
  return features.map(feature => ({ ...feature, paths: feature.paths.map(points => densify(points, spacing)) }));
}
