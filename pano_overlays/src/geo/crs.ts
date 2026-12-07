import proj4 from 'proj4';

const csrs = '+ellps=GRS80 +towgs84=-0.991,1.9072,0.5129,-1.25033e-07,-4.6785e-08,-5.6529e-08,0 +units=m +no_defs +type=crs';
const nad83 = '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs';
const alberta = '+proj=tmerc +lat_0=0 +lon_0=-115 +k=0.9992 +y_0=0 ';
export const gridName = 'ca_nrc_ABCSRSV4.tif';
export const presets = {
  // NAD83(CSRS) / UTM 12N: https://epsg.io/2956
  2956: '+proj=utm +zone=12 ' + csrs,
  // NAD83 / UTM 12N: https://epsg.io/26912.proj4
  26912: '+proj=utm +zone=12 ' + nad83,
  // NAD83 / Alberta 10-TM (Forest): https://epsg.io/3400.proj4
  3400: alberta + '+x_0=500000 ' + nad83,
  // NAD83 / Alberta 10-TM (Resource): https://epsg.io/3401
  3401: alberta + '+x_0=0 +ellps=GRS80 +nadgrids=' + gridName + ' +units=m +no_defs +type=crs',
  // NAD83(CSRS) / Alberta 10-TM (Forest): https://epsg.io/3402
  3402: alberta + '+x_0=500000 ' + csrs,
  // NAD83(CSRS) / Alberta 10-TM (Resource): https://epsg.io/3403
  3403: alberta + '+x_0=0 ' + csrs,
};
for (const [code, def] of Object.entries(presets)) proj4.defs('EPSG:' + code, def);

export function epsg(code: string | number | undefined) {
  const number = String(code ?? '').trim().replace(/^EPSG:\s*/i, '');
  const name = 'EPSG:' + number;
  return /^\d+$/.test(number) && proj4.defs(name) ? name : undefined;
}

export function wgs84Transform(crs: string) {
  return proj4('EPSG:4326', crs);
}
