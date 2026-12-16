import exifr from 'exifr';

export const details: Record<string, string> = {
  lat: 'Latitude (°)', lon: 'Longitude (°)', RelativeAltitude: 'Relative altitude (m)',
  AbsoluteAltitude: 'Absolute altitude (m)', GimbalYawDegree: 'Gimbal yaw (°)',
  FlightYawDegree: 'Flight yaw (°)',
  GpsStatus: 'GPS status', AltitudeType: 'Altitude type',
  LRFStatus: 'LRF status', LRFTargetDistance: 'LRF target distance (m)',
  LRFTargetLat: 'LRF target latitude (°)', LRFTargetLon: 'LRF target longitude (°)',
  LRFTargetAbsAlt: 'LRF target absolute altitude (m)', LRFTargetAlt: 'LRF target relative altitude (m)',
};
export type Metadata = Record<string, string>;

export async function readMetadata(file: File) {
  const values: Metadata = {};
  const warnings: string[] = [];
  const set = (key: string, value: unknown) => {
    if (typeof value === 'boolean' || (typeof value === 'string' && value.trim()) ||
        (typeof value === 'number' && Number.isFinite(value))) values[key] = String(value);
  };
  const dji = 'http://www.dji.com/drone-dji/1.0/';
  const gpano = 'http://ns.google.com/photos/1.0/panorama/';
  const bytes = new TextDecoder().decode(await file.arrayBuffer());
  // Standard JPEG XMP packets contain RDF with namespace-qualified attributes or elements.
  for (const packet of bytes.matchAll(/<(?:[\w.-]+:)?xmpmeta\b[\s\S]*?<\/(?:[\w.-]+:)?xmpmeta\s*>/g)) {
    const xml = new DOMParser().parseFromString(packet[0], 'application/xml');
    for (const element of xml.querySelectorAll('*')) {
      for (const item of [element, ...element.attributes]) {
        const value = item.textContent;
        if (item.namespaceURI === gpano) set('GPano.' + item.localName, value);
        if (item.namespaceURI !== dji) continue;
        switch (item.localName) {
          case 'GpsLatitude': case 'GPSLatitude': set('lat', value); break;
          case 'GpsLongitude': case 'GPSLongitude': set('lon', value); break;
          case 'GpsLongtitude': if (!values.lon) set('lon', value); break;
          default: if (Object.hasOwn(details, item.localName)) set(item.localName, value);
        }
      }
    }
  }

  const [gps, xmp] = await Promise.allSettled([
    exifr.gps(file),
    exifr.parse(file, { xmp: true, tiff: false, exif: false, gps: false }),
  ]);
  const parsed = xmp.status === 'fulfilled' ? xmp.value : undefined;
  const exif = gps.status === 'fulfilled' ? gps.value : undefined;
  const coordinate = (key: 'lat' | 'lon', xmpValue: unknown, exifValue: unknown, max: number) => {
    for (const value of [values[key], xmpValue, exifValue]) {
      if ((typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
          Number.isFinite(Number(value)) && Math.abs(Number(value)) <= max) {
        set(key, value);
        return;
      }
    }
  };
  coordinate('lat', parsed?.GpsLatitude ?? parsed?.GPSLatitude, exif?.latitude, 90);
  coordinate('lon', parsed?.GpsLongitude ?? parsed?.GPSLongitude ?? parsed?.GpsLongtitude, exif?.longitude, 180);
  for (const key of Object.keys(details).slice(2)) {
    if (!values[key]) set(key, parsed?.[key]);
  }
  if (gps.status === 'rejected' || xmp.status === 'rejected') warnings.push('Some metadata could not be read. Check the fields below.');
  return { values, warnings };
}
