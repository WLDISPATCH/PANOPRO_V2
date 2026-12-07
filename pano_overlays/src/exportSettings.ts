import type { Crop } from './geo/pano';
import type { setupGround } from './ground';
import type { Layer } from './layers';

type GroundSettings = ReturnType<ReturnType<typeof setupGround>['state']>['settings'];
type ExportSettingsInput = {
  filename?: string;
  crop: Crop;
  cameraPosition?: [number, number];
  relativeAltitude: number;
  headingCenter: number;
  headingOffset: number;
  headingNudge: number;
  gpanoHeadingEnabled: boolean;
  gpanoHeadingApplied: number;
  edgeSpacing: number;
  ground: GroundSettings;
  displayRadius: number | null;
  featuresHiddenBeyondRadius: number;
  featuresClippedAtRadius: number;
  fallbackPoints: number;
  layers: Pick<Layer, 'name' | 'visible' | 'color'>[];
};

export function exportStem(filename?: string) {
  return (filename ?? 'synthetic-panorama').replace(/\.jpe?g$/i, '') + '-overlay';
}

export function checkExportSize(width: number, height: number) {
  if (Math.max(width, height) > 32767 || width * height > 160_000_000) {
    throw new Error('Image exceeds the browser export budget (160 megapixels or 32,767 pixels per side).');
  }
}

export function buildExportSettings(input: ExportSettingsInput) {
  return {
    sourcePanorama: input.filename ?? 'Synthetic panorama',
    crop: input.crop,
    cameraPosition: input.cameraPosition,
    relativeAltitude: input.relativeAltitude,
    headingCenter: input.headingCenter,
    headingOffset: input.headingOffset,
    headingNudge: input.headingNudge,
    gpanoHeadingEnabled: input.gpanoHeadingEnabled,
    gpanoHeadingApplied: input.gpanoHeadingApplied,
    edgeSpacing: input.edgeSpacing,
    ...input.ground,
    displayRadius: input.displayRadius,
    featuresHiddenBeyondRadius: input.featuresHiddenBeyondRadius,
    featuresClippedAtRadius: input.featuresClippedAtRadius,
    fallbackPoints: input.fallbackPoints,
    layers: input.layers.map(({ name, visible, color }) => ({ name, visible, color })),
  };
}
