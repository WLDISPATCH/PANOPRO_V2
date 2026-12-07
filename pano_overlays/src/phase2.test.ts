import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeArrayBuffer } from 'geotiff';
import { zipSync, strToU8 } from 'fflate';
import exifr from 'exifr';
import { loadDem, resolveHeight, sampler } from './geo/dem';
import { wgs84Transform } from './geo/crs';
import { angles, localFrame, rad } from './geo/core';
import { gpanoHeading, imageCrop } from './geo/pano';
import { app1, originalExif, writePanoramaJpeg } from './jpeg';
import { parseKml, parseShapes, readShapes, sampleFeatures } from './layers';
import { project } from './render';
import { kmzKml, shapefiles } from './archive';

const location = [-111.4, 56.9] as [number, number];
const crs = wgs84Transform('EPSG:26912');
const [x, y] = crs.forward(location);

function tinyDem(pixels: number[]) {
  return new Blob([writeArrayBuffer(pixels, {
    width: 3, height: 3, GeographicTypeGeoKey: 4269, ProjectedCSTypeGeoKey: 26912,
    GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1,
    ModelTiepoint: [0, 0, 0, x - 1.5, y + 1.5, 0], ModelPixelScale: [1, 1, 0],
    GDAL_NODATA: '255\0',
  })]);
}

function pointShp(x: number, y: number, z: number) {
  const bytes = new Uint8Array(144);
  const view = new DataView(bytes.buffer);
  view.setInt32(0, 9994);
  view.setInt32(24, bytes.length / 2);
  view.setInt32(28, 1000, true);
  view.setInt32(32, 11, true);
  view.setInt32(100, 1);
  view.setInt32(104, 18);
  view.setInt32(108, 11, true);
  view.setFloat64(112, x, true);
  view.setFloat64(120, y, true);
  view.setFloat64(128, z, true);
  return bytes;
}

function nameDbf(name: Uint8Array) {
  const headerLength = 65;
  const recordLength = 1 + name.length;
  const dbf = new Uint8Array(headerLength + recordLength + 1);
  const view = new DataView(dbf.buffer);
  dbf[0] = 3; // dBASE III, one character field and one live record.
  view.setUint32(4, 1, true);
  view.setUint16(8, headerLength, true);
  view.setUint16(10, recordLength, true);
  dbf.set(strToU8('NAME'), 32);
  dbf[43] = 67; // Character field.
  dbf[48] = name.length;
  dbf[64] = 13; // Field descriptor terminator.
  dbf[65] = 32; // Record is active.
  dbf.set(name, 66);
  dbf[dbf.length - 1] = 26;
  return dbf;
}

describe('compressed GIS imports', () => {
  const point = pointShp(-111.4, 56.9, 325);
  const prj = strToU8('EPSG:4326');

  it('prefers the root doc.kml over earlier KML entries', () => {
    const zip = zipSync({ 'nested/doc.kml': strToU8('nested'), 'first.kml': strToU8('first'), 'doc.kml': strToU8('root') });
    expect(kmzKml(zip)).toBe('root');
  });

  it('uses the first KML when there is no root doc.kml', () => {
    const zip = zipSync({ 'assets/icon.png': Uint8Array.of(0), 'nested/doc.kml': strToU8('first'), 'second.kml': strToU8('second') });
    expect(kmzKml(zip)).toBe('first');
  });

  it('reports a KMZ without a KML document', () => {
    expect(() => kmzKml(zipSync({ 'notes.txt': strToU8('notes') }))).toThrow('The KMZ has no KML document.');
  });

  it('returns two layers named after their shapefiles', () => {
    const zip = zipSync({ 'sites/north.shp': point, 'sites/north.prj': prj, 'roads/south.shp': point, 'roads/south.prj': prj });
    expect(shapefiles(zip).map(layer => layer.name)).toEqual(['north.shp', 'south.shp']);
  });

  it('decodes DBF names and attributes using the non-UTF-8 CPG', async () => {
    const name = 'Lac Ste. Anne – Fosse';
    const dbf = nameDbf(Uint8Array.of(...strToU8('Lac Ste. Anne '), 0x96, ...strToU8(' Fosse')));
    const entries = { 'site.shp': point, 'site.prj': prj, 'site.dbf': dbf };
    const encoded = zipSync({ ...entries, 'site.cpg': strToU8('1252') });
    expect(shapefiles(encoded)[0].data).toMatchObject({ features: [{ properties: { NAME: name } }] });
    expect(shapefiles(zipSync(entries))[0].data).not.toMatchObject({ features: [{ properties: { NAME: name } }] });
    const [layer] = await readShapes(new File([new Uint8Array(encoded)], 'site.zip'));
    expect(layer.features[0].name).toBe(name);
  });

  it('finds uppercase SHP and PRJ extensions', () => {
    const zip = zipSync({ 'SITE.SHP': point, 'SITE.PRJ': prj });
    expect(shapefiles(zip)).toMatchObject([{ name: 'site.shp', data: { features: [{ geometry: { type: 'Point' } }] } }]);
  });

  it('names the shapefile path if its PRJ is missing', () => {
    expect(() => shapefiles(zipSync({ 'sites/north.shp': point }))).toThrow('Missing .prj for sites/north.shp');
  });
});

function gpsExif() {
  const bytes = new Uint8Array(128);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x4949);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, 1, true);
  view.setUint16(26, 4, true);
  function entry(offset: number, tag: number, type: number, count: number, value: number) {
    view.setUint16(offset, tag, true);
    view.setUint16(offset + 2, type, true);
    view.setUint32(offset + 4, count, true);
    view.setUint32(offset + 8, value, true);
  }
  entry(10, 0x8825, 4, 1, 26);
  entry(28, 1, 2, 2, 'N'.charCodeAt(0));
  entry(40, 2, 5, 3, 80);
  entry(52, 3, 2, 2, 'W'.charCodeAt(0));
  entry(64, 4, 5, 3, 104);
  [56, 54, 0, 111, 24, 0].forEach((n, i) => {
    view.setUint32(80 + i * 8, n, true);
    view.setUint32(84 + i * 8, 1, true);
  });
  return app1(strToU8('Exif\0\0'), bytes);
}

// A DOM fixture for togeojson's KML traversal in Node. The browser smoke test also reads KMZ XML.
class KmlNode {
  nodeType = 1;
  constructor(readonly localName: string, readonly textContent = '', readonly children: KmlNode[] = []) {}
  get nodeName() { return this.localName; }
  get tagName() { return this.localName; }
  get childNodes() { return { length: this.children.length, item: (i: number) => this.children[i] }; }
  normalize() {}
  getAttribute() { return null; }
  getElementsByTagName(tag: string): KmlNode[] {
    return this.children.flatMap(node => [...(node.localName === tag ? [node] : []), ...node.getElementsByTagName(tag)]);
  }
}

describe('Phase 2 terrain and interchange', () => {
  beforeEach(() => {
    vi.stubGlobal('FileReader', class {
      onload?: (event: { target: { result: ArrayBuffer } }) => void;
      onerror?: (reason: unknown) => void;
      readAsArrayBuffer(blob: Blob) {
        void blob.arrayBuffer().then(result => this.onload?.({ target: { result } }), error => this.onerror?.(error));
      }
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads a tiny GeoTIFF and samples its grid bilinearly with nodata', async () => {
    const grid = await loadDem({ file: tinyDem([10, 20, 30, 30, 40, 50, 90, 100, 255]), center: location, radius: 5, cell: 1.001 });
    expect(grid.crs).toBe('EPSG:26912');
    const sample = sampler(grid);
    const sampleOffset = (dx: number, dy: number) => {
      const [lon, lat] = crs.inverse([x + dx, y + dy]);
      return sample(lon, lat);
    };
    expect(sampleOffset(-0.5, 0.5)).toBeCloseTo(25, 5);
    expect(sampleOffset(0.5, -0.5)).toBeUndefined();
    expect(sampleOffset(10, 0)).toBeUndefined();
    const [lon, lat] = crs.inverse([x + 10, y]);
    expect(resolveHeight([lon, lat, NaN], 123, false, sample)).toEqual({ z: 123, fallback: true });
  });

  it('projects the same pixels for flat mode and a constant DEM at takeoff elevation', async () => {
    const grid = await loadDem({ file: tinyDem(Array(9).fill(200)), center: location, radius: 5, cell: 1.001 });
    const feature = parseShapes({ type: 'LineString', coordinates: [crs.inverse([x - 0.5, y]), crs.inverse([x + 0.5, y])] })[0];
    const frame = localFrame([...location, 280]);
    const terrain = sampler(grid);
    const flat = project(feature, '#fff', frame, 0, 3600, 1800, v => resolveHeight(v, 200, false));
    const dem = project(feature, '#fff', frame, 0, 3600, 1800, v => resolveHeight(v, 200, false, terrain));
    expect(dem).toEqual(flat);
  });

  it('counts every densified vertex beyond the DEM window as a flat fallback', async () => {
    const terrain = sampler(await loadDem({ file: tinyDem(Array(9).fill(200)), center: location, radius: 5, cell: 1.001 }));
    const [feature] = sampleFeatures(parseShapes({
      type: 'LineString', coordinates: [crs.inverse([x - 1, y]), crs.inverse([x + 4, y])],
    }), 1.1);
    expect(feature.paths[0]).toHaveLength(6);
    const overlay = project(feature, '#ffffff', localFrame([...location, 280]), 0, 3600, 1800,
      vertex => resolveHeight(vertex, 200, false, terrain));
    expect(overlay.fallback).toBe(3);
  });

  it('corrects roughly 70 m of range error for a pit 20 m below takeoff', async () => {
    const ground = sampler(await loadDem({ file: tinyDem(Array(9).fill(180)), center: location, radius: 5, cell: 1.001 }));
    const [lon, lat] = crs.inverse([x - 280, y]);
    const frame = localFrame([lon, lat, 280]);
    const point = [...location, NaN] as const;
    const projectDown = (z: number) => angles(frame([...location, z]))[1];
    const flat = projectDown(resolveHeight(point, 200, false).z);
    const terrain = projectDown(resolveHeight(point, 200, false, ground).z);
    const [e, n, u] = frame([...location, 180]);
    const trueRange = Math.hypot(e, n);
    expect(trueRange).toBeCloseTo(280, 0);
    expect(-u / Math.tan(-flat * rad) - trueRange).toBeCloseTo(70, 0);
    expect(-u / Math.tan(-terrain * rad)).toBeCloseTo(trueRange, 8);
  });

  it('uses KML Z only when selected and interpolates it across densified edges', () => {
    const container = new KmlNode('kml', '', [
      new KmlNode('Placemark', '', [
        new KmlNode('LineString', '', [ new KmlNode('coordinates', '-111.4,56.9,300 -111.399,56.9,340') ]),
      ]),
    ]);
    vi.stubGlobal('DOMParser', class {
      parseFromString() {
        return { documentElement: container, querySelector: () => null,
          getElementsByTagName: (tag: string) => container.getElementsByTagName(tag) };
      }
    });
    const feature = sampleFeatures(parseKml('<kml/>'), 5)[0];
    const middle = feature.paths[0][Math.floor(feature.paths[0].length / 2)];
    expect(resolveHeight(feature.paths[0][0], 200, true).z).toBe(300);
    expect(resolveHeight(feature.paths[0][0], 200, false).z).toBe(200);
    expect(resolveHeight(middle, 200, true).z).toBeGreaterThan(315);
    expect(resolveHeight(middle, 200, true).z).toBeLessThan(325);
  });

  it('reprojects an EPSG:3400 zipped shapefile .prj fixture within 0.1 m', async () => {
    // At the central meridian, northing is the GRS80 meridian arc to 57° scaled by 0.9992.
    const expected = [-115, 57, 325] as const;
    const wkt = 'PROJCS["NAD83 / Alberta 10-TM (Forest)",GEOGCS["NAD83",DATUM["North_American_Datum_1983",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",-115],PARAMETER["scale_factor",0.9992],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["metre",1],AUTHORITY["EPSG","3400"]]';
    const archive = zipSync({ 'survey/point.shp': pointShp(500000, 6314857.955017, 325), 'survey/point.prj': strToU8(wkt) });
    const [layer] = await readShapes(new File([new Uint8Array(archive)], 'survey.zip'));
    const result = layer.features[0].paths[0][0];
    expect(Math.hypot(...localFrame(expected)(result))).toBeLessThan(0.1);
    expect(result[2]).toBe(325);
  });

  it('round-trips GPano crop and original EXIF GPS in a JPEG APP1 export', async () => {
    const bare = Uint8Array.of(255, 216, 255, 217);
    const gps = gpsExif();
    const geometry = { fullWidth: 4000, fullHeight: 2000, croppedWidth: 2000, croppedHeight: 900, croppedX: 300, croppedY: 250 };
    const original = writePanoramaJpeg(bare, geometry, 15, [gps]);
    const exported = writePanoramaJpeg(original, geometry, -3, originalExif(original));
    expect(originalExif(exported)).toEqual([gps]);
    const tags = await exifr.parse(exported, { xmp: true, gps: true });
    expect(tags).toMatchObject({ ProjectionType: 'equirectangular', UsePanoramaViewer: true,
      PoseHeadingDegrees: 357, FullPanoWidthPixels: 4000, FullPanoHeightPixels: 2000,
      CroppedAreaImageWidthPixels: 2000, CroppedAreaImageHeightPixels: 900,
      CroppedAreaLeftPixels: 300, CroppedAreaTopPixels: 250 });
    const coords = await exifr.gps(exported);
    expect(coords.latitude).toBeCloseTo(56.9, 8);
    expect(coords.longitude).toBeCloseTo(-111.4, 8);
  });

  it('keeps partial image placement independent of the default true-north heading', () => {
    const data = { 'GPano.FullPanoWidthPixels': '4000', 'GPano.FullPanoHeightPixels': '2000',
      'GPano.CroppedAreaImageWidthPixels': '2000', 'GPano.CroppedAreaImageHeightPixels': '900',
      'GPano.CroppedAreaLeftPixels': '300', 'GPano.CroppedAreaTopPixels': '250', 'GPano.PoseHeadingDegrees': '12' };
    expect(imageCrop(data, 2000, 900).crop.croppedX).toBe(300);
    expect(imageCrop(data, 1000, 900).warning).toBeTruthy();
    expect(gpanoHeading(data, false)).toBe(0);
    expect(gpanoHeading(data, true)).toBeCloseTo(12);
  });
});
