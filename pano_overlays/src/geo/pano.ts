import { signedDegrees, wrapDegrees } from './core';
import type { Metadata } from '../metadata';

export type Crop = { fullWidth: number; fullHeight: number; croppedWidth: number; croppedHeight: number;
  croppedX: number; croppedY: number };

export function imageCrop(metadata: Metadata, width: number, height: number): { crop: Crop; warning?: string } {
  const full: Crop = { fullWidth: width, fullHeight: height, croppedWidth: width, croppedHeight: height, croppedX: 0, croppedY: 0 };
  const keys = ['FullPanoWidthPixels', 'FullPanoHeightPixels', 'CroppedAreaImageWidthPixels',
    'CroppedAreaImageHeightPixels', 'CroppedAreaLeftPixels', 'CroppedAreaTopPixels'];
  const values = keys.map(key => metadata['GPano.' + key]?.trim());
  if (!values.some(Boolean)) return { crop: full, warning: width === height * 2 ? undefined :
    'Image is not 2:1 and has no GPano crop. Export requires valid crop metadata.' };
  const [fullWidth, fullHeight, croppedWidth, croppedHeight, croppedX, croppedY] = values.map(value => value ? Number(value) : NaN);
  if (![fullWidth, fullHeight, croppedWidth, croppedHeight, croppedX, croppedY].every(Number.isSafeInteger) ||
      fullWidth !== fullHeight * 2 || croppedWidth !== width || croppedHeight !== height ||
      croppedX < 0 || croppedY < 0 || croppedX + width > fullWidth || croppedY + height > fullHeight) {
    return { crop: full, warning: 'GPano crop fields do not match the image. Using the full-sphere assumption.' };
  }
  return { crop: { fullWidth, fullHeight, croppedWidth, croppedHeight, croppedX, croppedY } };
}

export function gpanoHeading(metadata: Metadata, enabled: boolean) {
  const n = Number(metadata['GPano.PoseHeadingDegrees']);
  return enabled && Number.isFinite(n) ? signedDegrees(n) : 0;
}

export function exportPose(heading: number) {
  return wrapDegrees(heading);
}
