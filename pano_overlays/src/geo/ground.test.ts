import { describe, expect, it } from 'vitest';
import { checkLrfDatum, resolveGround } from './ground';

const takeoffWarning = 'No valid DEM elevation at takeoff. Enter its elevation or check the window and coordinates.';
const cameraWarning = 'Enter camera coordinates, an elevation reference and relative altitude, or a camera override with a flat reference.';
const input = {
  groundMode: 'dem' as const, relative: 80, cameraPosition: [-111.4, 56.9] as [number, number],
  takeoffLat: 56.89, takeoffLon: -111.4, typedTakeoff: NaN, cameraOverride: NaN, loading: false,
};
const terrain = (_lon: number, lat: number) => lat === input.takeoffLat ? 200 : 180;
const dji = {
  ...input, relative: 62.405, absoluteAltitude: 440.079, verticalOffset: 0, gpsStatus: 'RTK',
  cameraPosition: [-111.519412007, 57.382188120] as [number, number],
  takeoffLat: NaN, takeoffLon: NaN,
};
const lrf = { status: 'Normal', lat: 57.3845667, lon: -111.5194127, absoluteAltitude: 357.400, verticalOffset: 0 };

describe('ground diagnostics and elevation precedence', () => {
  it('prefers an entered takeoff elevation over the DEM sample', () => {
    expect(resolveGround({ ...input, terrain, typedTakeoff: 210 })).toMatchObject({
      elevation: 290, takeoffElevation: 210, takeoffSource: 'entered',
      camera: [-111.4, 56.9, 290], ready: true, warnings: [],
    });
  });

  it('uses the DEM sample at takeoff when no elevation was entered', () => {
    expect(resolveGround({ ...input, terrain })).toMatchObject({
      elevation: 280, takeoffElevation: 200, takeoffSource: 'DEM',
      takeoffCoordinates: { lat: 56.89, lon: -111.4 }, warnings: [],
    });
  });

  it('infers takeoff from the camera override minus relative altitude', () => {
    expect(resolveGround({ ...input, takeoffLat: NaN, terrain, cameraOverride: 310 })).toMatchObject({
      elevation: 310, takeoffElevation: 230, takeoffSource: 'camera override minus relative altitude',
      warnings: ['Flat reference inferred from camera override minus relative altitude.'],
    });
  });

  it('uses a local zero in flat mode when neither elevation is entered', () => {
    expect(resolveGround({ ...input, groundMode: 'flat', terrain })).toMatchObject({
      elevation: 80, takeoffElevation: 0, takeoffSource: 'local zero',
      under: undefined, agl: 80, ready: true, warnings: [],
    });
  });

  it('reports an unavailable camera and missing takeoff sample in DEM mode', () => {
    expect(resolveGround({ ...input, terrain: () => undefined })).toMatchObject({
      camera: undefined, elevation: undefined, takeoffElevation: undefined, ready: false,
      warnings: [cameraWarning, takeoffWarning],
    });
  });

  it('subtracts the DEM under the camera from the camera elevation for AGL', () => {
    expect(resolveGround({ ...input, terrain })).toMatchObject({ elevation: 280, under: 180, agl: 100 });
  });

  it('leaves camera elevation unavailable without relative altitude or an override', () => {
    expect(resolveGround({ ...input, relative: NaN, terrain })).toMatchObject({
      camera: undefined, elevation: undefined, takeoffElevation: 200, ready: false, warnings: [cameraWarning],
    });
  });

  it.each([
    [true, 'DEM window is loading.'],
    [false, 'Load a DEM window to use terrain.'],
  ])('reports a DEM without a sampler when loading is %s', (loading, warning) => {
    expect(resolveGround({ ...input, typedTakeoff: 200, loading })).toMatchObject({
      elevation: 280, under: undefined, agl: undefined, camera: undefined, ready: false, warnings: [warning],
    });
  });
});

describe('DJI absolute elevation', () => {
  it('uses DJI heights in flat mode without a takeoff input', () => {
    const state = resolveGround({ ...dji, groundMode: 'flat' });
    expect(state).toMatchObject({ elevation: 440.079, cameraElevationSource: 'DJI AbsoluteAltitude',
      takeoffSource: 'DJI AbsoluteAltitude', ready: true, warnings: [] });
    expect(state.takeoffElevation).toBeCloseTo(377.674, 8);
  });

  it('keeps the camera override above typed takeoff and DJI', () => {
    expect(resolveGround({ ...dji, groundMode: 'flat', typedTakeoff: 390, cameraOverride: 450 }))
      .toMatchObject({ elevation: 450, cameraElevationSource: 'camera override', takeoffElevation: 390 });
  });

  it('keeps typed takeoff plus relative altitude above DJI', () => {
    expect(resolveGround({ ...dji, groundMode: 'flat', typedTakeoff: 390 }))
      .toMatchObject({ elevation: 452.405, cameraElevationSource: 'takeoff + relative altitude', takeoffSource: 'entered' });
  });

  it('prefers DJI over a sampled takeoff and computes A minus B', () => {
    const state = resolveGround({ ...dji, takeoffLat: 57.37, takeoffLon: -111.5,
      terrain: (_lon, lat) => lat === 57.37 ? 300 : 372 });
    expect(state).toMatchObject({ elevation: 440.079, under: 372, groundUnderCamera: 372, takeoffSource: 'DJI AbsoluteAltitude' });
    expect(state.agl).toBeCloseTo(68.079, 8);
  });

  it('keeps B and C unavailable when the DEM has no sample under the aircraft', () => {
    expect(resolveGround({ ...dji, terrain: () => undefined }))
      .toMatchObject({ elevation: 440.079, groundUnderCamera: undefined, agl: undefined });
  });

  it('uses DJI absolute altitude when relative altitude is missing without inventing a flat reference', () => {
    const state = resolveGround({ ...dji, relative: NaN, groundMode: 'flat' });
    expect(state).toMatchObject({ elevation: 440.079, takeoffElevation: undefined, groundUnderCamera: undefined, agl: undefined });
    expect(state.warnings).toContain('DJI RelativeAltitude is missing. The takeoff elevation and flat reference are unavailable.');
  });

  it('identifies a non-RTK GPS status in the warning', () => {
    expect(resolveGround({ ...dji, groundMode: 'flat', gpsStatus: 'GPS' }).warnings)
      .toContain('DJI AbsoluteAltitude is not RTK-corrected (GPS status: GPS) and may be off by metres.');
  });

  it('adds the same vertical offset to the aircraft and laser target heights', () => {
    expect(resolveGround({ ...dji, groundMode: 'flat', verticalOffset: 18 }).elevation).toBeCloseTo(458.079, 8);
    expect(checkLrfDatum({ ...lrf, verticalOffset: 18, terrain: () => 375.4 })?.djiLrfTargetElevation).toBeCloseTo(375.4, 8);
  });
});

describe('laser target datum check', () => {
  it('samples the target coordinates and reports half a metre without a warning', () => {
    const result = checkLrfDatum({ ...lrf, terrain: (lon, lat) => lon === lrf.lon && lat === lrf.lat ? 357.9 : undefined });
    expect(result).toMatchObject({ demAtLrfTarget: 357.9, djiLrfTargetElevation: 357.4, datumDifference: 0.5, warning: undefined });
  });

  it('warns about an 18 metre difference without correcting the DJI height', () => {
    const result = checkLrfDatum({ ...lrf, terrain: () => 375.4 });
    expect(result?.datumDifference).toBeCloseTo(18, 8);
    expect(result?.djiLrfTargetElevation).toBe(357.4);
    expect(result?.warning).toContain('differ by 18.00 m');
  });

  it('reports unavailable terrain and difference outside the loaded window', () => {
    expect(checkLrfDatum({ ...lrf, terrain: () => undefined }))
      .toMatchObject({ demAtLrfTarget: undefined, djiLrfTargetElevation: 357.4, datumDifference: undefined, warning: undefined });
  });

  it('omits the check without a normal status, valid target, or loaded DEM', () => {
    expect(checkLrfDatum({ ...lrf, status: 'Invalid', terrain: () => 375.4 })).toBeUndefined();
    expect(checkLrfDatum({ ...lrf, absoluteAltitude: NaN, terrain: () => 375.4 })).toBeUndefined();
    expect(checkLrfDatum(lrf)).toBeUndefined();
  });
});
