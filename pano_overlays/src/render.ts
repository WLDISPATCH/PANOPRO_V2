import type { MarkerConfig } from '@photo-sphere-viewer/markers-plugin';
import { angles, type localFrame, fromPixel, toPixel, splitSeam, sphere, type Pixel, type Vec } from './geo/core';
import type { Crop } from './geo/pano';
import { cropClip } from './geo/clip';
import { clipRadius } from './geo/radius';
import type { Feature } from './layers';

export type Overlay = { name: string; color: string; paths: Pixel[][]; kind: Feature['kind']; fallback: number };

export function limitFeature(feature: Feature, frame: ReturnType<typeof localFrame>, displayRadius: number | null) {
  if (displayRadius === null) return { feature, clipped: false };
  const paths = feature.paths.map(path => clipRadius(path, frame, displayRadius, feature.kind === 'polygon'));
  const clipped = paths.some(path => path.cut);
  const inside = paths.flatMap(path => path.pieces);
  return {
    feature: inside.length ? { ...feature, paths: inside, kind: clipped && feature.kind === 'polygon' ? 'line' as const : feature.kind } : undefined,
    clipped: Boolean(inside.length && clipped),
  };
}

export function project(feature: Feature, color: string, frame: ReturnType<typeof localFrame>,
    heading: number, width: number, height: number,
    elevation: (vertex: Vec) => { z: number; fallback: boolean }): Overlay {
  let fallback = 0;
  const splits = feature.paths.map(path => splitSeam(path.map(vertex => {
    const ground = elevation(vertex);
    if (ground.fallback) fallback++;
    const [az, el] = angles(frame([vertex[0], vertex[1], ground.z]));
    return toPixel(az, el, heading, width, height);
  }), width));
  const seam = splits.some(parts => parts.length > 1);
  return { name: feature.name, color, paths: splits.flat(), kind: seam ? 'line' : feature.kind, fallback };
}

export function overlayLabel(overlay: Overlay) {
  return overlay.name + (overlay.fallback ? ' · ' + overlay.fallback + ' flat fallback points' : '');
}

function escapeHtml(text: string) {
  const span = document.createElement('span');
  span.textContent = text;
  return span.innerHTML;
}

export function markers(overlays: Overlay[], crop: Crop): MarkerConfig[] {
  const { fullWidth: width, fullHeight: height } = crop;
  const clip = width === crop.croppedWidth && height === crop.croppedHeight ? undefined : cropClip(crop);
  const position = ([x, y]: Pixel) => sphere(...fromPixel(x, y, 0, width, height), 0);
  const pairs = (path: Pixel[]) => path.map(pixel => {
    const { yaw, pitch } = position(pixel);
    return [yaw, pitch] as Pixel;
  });
  return overlays.flatMap<MarkerConfig>((overlay, index) => {
    const { name, color, paths, kind } = overlay;
    const config = { id: String(index), tooltip: escapeHtml(overlayLabel(overlay)), listContent: escapeHtml(name),
      svgStyle: { stroke: color, strokeWidth: '2', fill: color + '42' } };
    if (kind === 'point') return clip && !clip.contains(paths[0][0]) ? [] :
      [{ ...config, position: position(paths[0][0]), circle: 5, svgStyle: { ...config.svgStyle, fill: color } }];
    const cropped = clip && paths.some(path => !path.every(clip.contains)) ? clip : undefined;
    const polygons: MarkerConfig[] = [];
    if (kind === 'polygon') {
      const rings = cropped ? paths.map(cropped.ring) : paths;
      if (rings[0].length >= 3) polygons.push({ ...config, polygon: rings.filter(ring => ring.length >= 3).map(pairs),
        svgStyle: { ...config.svgStyle, fillRule: 'evenodd', stroke: cropped ? 'none' : color } });
      if (!cropped) return polygons;
    }
    const lines = cropped ? paths.flatMap(cropped.line) : paths;
    return [...polygons, ...lines.filter(path => path.length > 1).map((path, part) => ({ ...config,
      id: index + '-' + part, polyline: pairs(path), svgStyle: { ...config.svgStyle, fill: 'none' } }))];
  });
}

export function trace(ctx: CanvasRenderingContext2D, overlay: Overlay, sx: number, sy: number,
    crop: Crop, pointRadius = 5) {
  ctx.beginPath();
  for (const path of overlay.paths) {
    const [x, y] = path[0];
    const px = (x - crop.croppedX) * sx, py = (y - crop.croppedY) * sy;
    if (overlay.kind === 'point') { ctx.arc(px, py, pointRadius, 0, Math.PI * 2); continue; }
    ctx.moveTo(px, py);
    for (let i = 1; i < path.length; i++) {
      const [vx, vy] = path[i];
      ctx.lineTo((vx - crop.croppedX) * sx, (vy - crop.croppedY) * sy);
    }
    if (overlay.kind === 'polygon') ctx.closePath();
  }
}

export function renderFlat(ctx: CanvasRenderingContext2D, image: HTMLImageElement,
    overlays: Overlay[], heading: number, crop: Crop, exportImage = false) {
  const { width, height } = ctx.canvas;
  ctx.drawImage(image, 0, 0, width, height);
  const sx = width / crop.croppedWidth, sy = height / crop.croppedHeight;
  const horizon = (crop.fullHeight / 2 - crop.croppedY) * sy;
  ctx.lineWidth = 1;
  if (!exportImage) for (let az = 0; az < 360; az += 15) {
    const [fullX] = toPixel(az, 0, heading, crop.fullWidth, crop.fullHeight);
    const x = (fullX - crop.croppedX) * sx;
    if (x < 0 || x > width) continue;
    ctx.fillStyle = '#98d9e744';
    ctx.fillRect(x, 0, 1, height);
    if (az % 90 === 0) {
      const label = ['N', 'E', 'S', 'W'][az / 90];
      const left = Math.max(3, Math.min(width - 25, x - 11));
      ctx.fillStyle = '#0a151d';
      ctx.fillRect(left, horizon - 23, 22, 20);
      ctx.font = 'bold 14px sans-serif';
      ctx.fillStyle = '#dcf8ff';
      ctx.textAlign = 'center';
      ctx.fillText(label, left + 11, horizon - 8);
    }
  }
  if (!exportImage) for (let el = -75; el <= 75; el += 15) {
    const [, fullY] = toPixel(0, el, heading, crop.fullWidth, crop.fullHeight);
    const y = (fullY - crop.croppedY) * sy;
    ctx.fillStyle = el === 0 ? '#9ceefa' : '#98d9e744';
    ctx.fillRect(0, y, width, 1);
  }
  const scale = exportImage ? Math.max(1, width / 1600) : 1;
  ctx.lineWidth = 2 * scale;
  for (const overlay of overlays) {
    trace(ctx, overlay, sx, sy, crop, 5 * scale);
    ctx.strokeStyle = overlay.color;
    if (overlay.kind !== 'line') {
      ctx.fillStyle = overlay.color + (overlay.kind === 'polygon' ? '42' : 'ff');
      ctx.fill('evenodd');
    }
    ctx.stroke();
    if (exportImage) {
      const anchor = overlay.paths.flat().find(([x, y]) => x >= crop.croppedX &&
        x < crop.croppedX + width && y >= crop.croppedY && y < crop.croppedY + height);
      if (!anchor) continue;
      const x = anchor[0] - crop.croppedX, y = anchor[1] - crop.croppedY;
      ctx.save();
      ctx.font = 'bold ' + 14 * scale + 'px sans-serif';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3 * scale;
      ctx.strokeStyle = '#10191e';
      ctx.fillStyle = overlay.color;
      const labelX = Math.max(2 * scale, Math.min(x + 8 * scale, width - ctx.measureText(overlay.name).width - 3 * scale));
      const labelY = Math.max(17 * scale, y - 6 * scale);
      ctx.strokeText(overlay.name, labelX, labelY, width - 4 * scale);
      ctx.fillText(overlay.name, labelX, labelY, width - 4 * scale);
      ctx.restore();
    }
  }
}
