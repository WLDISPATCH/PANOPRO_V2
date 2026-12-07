import type { Vec } from './core';

type Terrain = (lon: number, lat: number) => number | undefined;

type GroundInput = {
  groundMode: 'flat' | 'dem';
  relative: number;
  cameraPosition?: [number, number];
  takeoffLat: number;
  takeoffLon: number;
  typedTakeoff: number;
  cameraOverride: number;
  loading: boolean;
  terrain?: Terrain;
  absoluteAltitude?: number;
  verticalOffset?: number;
  gpsStatus?: string;
};

export function resolveGround(input: GroundInput) {
  const { groundMode, relative, cameraPosition: coords, takeoffLat: lat, takeoffLon: lon, loading } = input;
  const terrain = groundMode === 'dem' ? input.terrain : undefined;
  const validTakeoff = Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  const takeoffCoordinates = validTakeoff ? { lat, lon } : undefined;
  const typed = Number.isFinite(input.typedTakeoff) ? input.typedTakeoff : undefined;
  const override = Number.isFinite(input.cameraOverride) ? input.cameraOverride : undefined;
  const hasRelative = Number.isFinite(relative);
  const absolute = input.absoluteAltitude;
  const djiElevation = override === undefined && !(typed !== undefined && hasRelative) &&
    absolute !== undefined && Number.isFinite(absolute) ? absolute + (input.verticalOffset ?? 0) : undefined;
  const takeoffFromDem = djiElevation === undefined && validTakeoff ? terrain?.(lon, lat) : undefined;
  const takeoff = typed ?? takeoffFromDem;
  const derived = override !== undefined && hasRelative ? override - relative : undefined;
  const takeoffElevation = djiElevation !== undefined ? (hasRelative ? djiElevation - relative : undefined) :
    takeoff ?? derived ?? (groundMode === 'flat' && override === undefined ? 0 : undefined);
  const elevation = override ?? djiElevation ?? (takeoffElevation !== undefined && hasRelative ? takeoffElevation + relative : undefined);
  const cameraElevationSource = override !== undefined ? 'camera override' :
    djiElevation !== undefined ? 'DJI AbsoluteAltitude' : elevation !== undefined ? 'takeoff + relative altitude' : undefined;
  const under = coords ? terrain?.(...coords) : undefined;
  const camera: Vec | undefined = coords && elevation !== undefined && takeoffElevation !== undefined ? [...coords, elevation] : undefined;
  const warnings: string[] = [];
  if (groundMode === 'dem' && !terrain) warnings.push(loading ? 'DEM window is loading.' : 'Load a DEM window to use terrain.');
  if (djiElevation !== undefined && takeoffElevation === undefined) {
    warnings.push('DJI RelativeAltitude is missing. The takeoff elevation and flat reference are unavailable.');
  } else if (!camera) {
    warnings.push('Enter camera coordinates, an elevation reference and relative altitude, or a camera override with a flat reference.');
  }
  if (djiElevation === undefined && terrain && validTakeoff && takeoffFromDem === undefined && typed === undefined) {
    warnings.push('No valid DEM elevation at takeoff. Enter its elevation or check the window and coordinates.');
  }
  if (derived !== undefined && takeoff === undefined) warnings.push('Flat reference inferred from camera override minus relative altitude.');
  if (input.gpsStatus && input.gpsStatus !== 'RTK') {
    warnings.push('DJI AbsoluteAltitude is not RTK-corrected (GPS status: ' + input.gpsStatus + ') and may be off by metres.');
  }

  const groundUnderCamera = under ?? (groundMode === 'flat' ? takeoffElevation : undefined);
  return {
    camera: groundMode === 'dem' && !terrain ? undefined : camera,
    ready: Boolean(camera && (groundMode === 'flat' || terrain)),
    warnings, elevation, under, groundUnderCamera, cameraElevationSource, agl: elevation !== undefined && groundUnderCamera !== undefined
      ? elevation - groundUnderCamera : undefined,
    takeoffElevation, takeoffSource: djiElevation !== undefined ? 'DJI AbsoluteAltitude' :
      typed !== undefined ? 'entered' : takeoffFromDem !== undefined ? 'DEM' :
      derived !== undefined ? 'camera override minus relative altitude' : 'local zero',
    takeoffCoordinates,
  };
}

export function checkLrfDatum(input: {
  status?: string; lat: number; lon: number; absoluteAltitude: number; verticalOffset: number; terrain?: Terrain;
}) {
  const { status, lat, lon, absoluteAltitude, verticalOffset, terrain } = input;
  if (!terrain || status !== 'Normal' || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) ||
      !Number.isFinite(absoluteAltitude)) return;
  const demAtLrfTarget = terrain(lon, lat);
  const djiLrfTargetElevation = absoluteAltitude + verticalOffset;
  const datumDifference = demAtLrfTarget === undefined ? undefined : demAtLrfTarget - djiLrfTargetElevation;
  const warning = datumDifference !== undefined && Math.abs(datumDifference) > 2
    ? 'DEM and DJI heights differ by ' + Math.abs(datumDifference).toFixed(2) +
      ' m at the laser target. Check the vertical datum or set a vertical offset.'
    : undefined;
  return { demAtLrfTarget, djiLrfTargetElevation, datumDifference, warning };
}
