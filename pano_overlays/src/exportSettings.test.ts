import { describe, expect, it } from 'vitest';
import { buildExportSettings, checkExportSize, exportStem } from './exportSettings';

const input: Parameters<typeof buildExportSettings>[0] = {
  filename: 'Flight.JPG',
  crop: { fullWidth: 800, fullHeight: 400, croppedWidth: 800, croppedHeight: 400, croppedX: 0, croppedY: 0 },
  cameraPosition: [-111.4, 56.9], relativeAltitude: 80,
  headingCenter: 4, headingOffset: 3, headingNudge: 1,
  gpanoHeadingEnabled: false, gpanoHeadingApplied: 0, edgeSpacing: 5,
  ground: {
    groundMode: 'dem', cameraElevation: 280, takeoffElevation: 200, takeoffSource: 'DEM',
    takeoffCoordinates: { lat: 56.89, lon: -111.4 }, demFile: 'pit.tif',
    demCellSize: 1, demRadius: 3000, demCrs: 'EPSG:26912', useShapeZ: true,
    aircraftAsl: 280, groundAsl: 180, heightAboveGround: 100, cameraElevationSource: 'takeoff + relative altitude',
    verticalOffset: 0, gpsStatus: 'RTK', altitudeType: 'RtkAlt',
    demAtLrfTarget: null, djiLrfTargetElevation: null, datumDifference: null,
  },
  displayRadius: 3000, featuresHiddenBeyondRadius: 2, featuresClippedAtRadius: 1,
  fallbackPoints: 3,
  layers: [{ name: 'Pit', visible: true, color: '#ffffff' }],
};
const budgetError = 'Image exceeds the browser export budget (160 megapixels or 32,767 pixels per side).';

describe('export settings', () => {
  it.each([
    ['name.jpg', 'name-overlay'],
    ['Flight.JPG', 'Flight-overlay'],
    ['site.jpeg', 'site-overlay'],
    ['SITE.JPEG', 'SITE-overlay'],
    [undefined, 'synthetic-panorama-overlay'],
  ])('builds the filename stem for %s', (filename, expected) => {
    expect(exportStem(filename)).toBe(expected);
  });

  it.each([
    [32766, 1], [32767, 1], [1, 32767],
    [15999, 10000], [16000, 10000],
  ])('accepts %d × %d within the side and area limits', (width, height) => {
    expect(() => checkExportSize(width, height)).not.toThrow();
  });

  it.each([
    [32768, 1], [1, 32768], [10171, 15731],
  ])('rejects %d × %d with the existing export budget message', (width, height) => {
    expect(() => checkExportSize(width, height)).toThrow(budgetError);
  });

  it('serializes the sidecar fields including elevation and datum diagnostics in order', () => {
    expect(JSON.stringify(buildExportSettings(input), null, 2) + '\n').toBe(`{
  "sourcePanorama": "Flight.JPG",
  "crop": {
    "fullWidth": 800,
    "fullHeight": 400,
    "croppedWidth": 800,
    "croppedHeight": 400,
    "croppedX": 0,
    "croppedY": 0
  },
  "cameraPosition": [
    -111.4,
    56.9
  ],
  "relativeAltitude": 80,
  "headingCenter": 4,
  "headingOffset": 3,
  "headingNudge": 1,
  "gpanoHeadingEnabled": false,
  "gpanoHeadingApplied": 0,
  "edgeSpacing": 5,
  "groundMode": "dem",
  "cameraElevation": 280,
  "takeoffElevation": 200,
  "takeoffSource": "DEM",
  "takeoffCoordinates": {
    "lat": 56.89,
    "lon": -111.4
  },
  "demFile": "pit.tif",
  "demCellSize": 1,
  "demRadius": 3000,
  "demCrs": "EPSG:26912",
  "useShapeZ": true,
  "aircraftAsl": 280,
  "groundAsl": 180,
  "heightAboveGround": 100,
  "cameraElevationSource": "takeoff + relative altitude",
  "verticalOffset": 0,
  "gpsStatus": "RTK",
  "altitudeType": "RtkAlt",
  "demAtLrfTarget": null,
  "djiLrfTargetElevation": null,
  "datumDifference": null,
  "displayRadius": 3000,
  "featuresHiddenBeyondRadius": 2,
  "featuresClippedAtRadius": 1,
  "fallbackPoints": 3,
  "layers": [
    {
      "name": "Pit",
      "visible": true,
      "color": "#ffffff"
    }
  ]
}
`);
  });

  it('writes missing DJI relative altitude as JSON null', () => {
    const text = JSON.stringify(buildExportSettings({ ...input, filename: undefined, relativeAltitude: NaN }));
    expect(JSON.parse(text)).toMatchObject({ sourcePanorama: 'Synthetic panorama', relativeAltitude: null });
  });
});
