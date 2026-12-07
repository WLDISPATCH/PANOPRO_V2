import { mkdirSync, writeFileSync } from 'node:fs';

const folder = new URL('../public/sample/', import.meta.url);
mkdirSync(folder, { recursive: true });
const width = 1600, height = 800;
const grid = [];
for (let x = 0; x <= width; x += width / 24) grid.push('<path d="M' + x + ' 0V800"/>');
for (let y = 0; y <= height; y += height / 12) grid.push('<path d="M0 ' + y + 'H1600"/>');
const compass = [[24, 'S'], [400, 'W'], [800, 'N'], [1200, 'E'], [1576, 'S']];
const targets = [[-111.4, 56.903, 'North survey target'], [-111.394, 56.9, 'East survey target']];
const crosses = targets.map(([lon, lat, name]) => {
  const rad = Math.PI / 180, origin = [-111.4, 56.9, 105];
  const ecef = ([longitude, latitude, altitude]) => {
    const p = latitude * rad, l = longitude * rad;
    const n = 6378137 / Math.sqrt(1 - 0.0066943799901413165 * Math.sin(p) ** 2);
    return [(n + altitude) * Math.cos(p) * Math.cos(l), (n + altitude) * Math.cos(p) * Math.sin(l),
      (n * (1 - 0.0066943799901413165) + altitude) * Math.sin(p)];
  };
  const base = ecef(origin);
  const [dx, dy, dz] = ecef([lon, lat, 0]).map((c, i) => c - base[i]);
  const l = origin[0] * rad, p = origin[1] * rad;
  const east = -Math.sin(l) * dx + Math.cos(l) * dy;
  const north = -Math.sin(p) * (Math.cos(l) * dx + Math.sin(l) * dy) + Math.cos(p) * dz;
  const up = Math.cos(p) * (Math.cos(l) * dx + Math.sin(l) * dy) + Math.sin(p) * dz;
  const x = width * (0.5 + Math.atan2(east, north) / (2 * Math.PI));
  const y = height * (0.5 - Math.atan2(up, Math.hypot(east, north)) / Math.PI);
  return '<g transform="translate(' + x + ' ' + y + ')"><path d="M-12 0H12M0 -12V12" stroke="#f8fff9" stroke-width="2"/><text y="28">' + name + '</text></g>';
});
const pano = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800" viewBox="0 0 1600 800">' +
  '<rect width="1600" height="400" fill="#203c51"/><rect y="400" width="1600" height="400" fill="#273c35"/>' +
  '<g fill="none" stroke="#638392" opacity=".52">' + grid.join('') + '</g><path d="M0 400H1600" stroke="#b3e5dc" stroke-width="2"/>' +
  '<g text-anchor="middle" fill="#f0f8f7" font-family="sans-serif" font-size="20">' +
  compass.map(([x, label]) => '<text x="' + x + '" y="387">' + label + '</text>').join('') + crosses.join('') + '</g></svg>';
const feature = (name, type, coordinates) => ({ type: 'Feature', properties: { name }, geometry: { type, coordinates } });
const shapes = { type: 'FeatureCollection', features: [
  ...targets.map(([lon, lat, name]) => feature(name, 'Point', [lon, lat])),
  feature('North lease boundary', 'Polygon', [[[-111.405,56.902],[-111.403,56.905],[-111.397,56.905],[-111.398,56.902],[-111.405,56.902]]]),
  feature('Haul road', 'LineString', [[-111.408,56.898],[-111.406,56.901],[-111.399,56.903],[-111.393,56.904]]),
  feature('South exclusion zone', 'Polygon', [[[-111.402,56.896],[-111.398,56.896],[-111.399,56.898],[-111.401,56.898],[-111.402,56.896]]]),
]};
writeFileSync(new URL('panorama.svg', folder), pano);
writeFileSync(new URL('shapes.geojson', folder), JSON.stringify(shapes, null, 2) + '\n');
writeFileSync(new URL('camera.json', folder), JSON.stringify({ lat: 56.9, lon: -111.4, RelativeAltitude: 105 }) + '\n');
