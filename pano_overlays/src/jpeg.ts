import { exportPose, type Crop } from './geo/pano';

const ascii = new TextEncoder();
const exifId = ascii.encode('Exif\0\0');
const xmpId = ascii.encode('http://ns.adobe.com/xap/1.0/\0');
const extendedXmpId = ascii.encode('http://ns.adobe.com/xmp/extension/\0');
const matches = (source: Uint8Array, offset: number, prefix: Uint8Array) =>
  prefix.every((value, index) => source[offset + index] === value);

function jpegSegments(jpg: Uint8Array) {
  if (jpg[0] !== 255 || jpg[1] !== 216) throw new Error('Expected a JPEG image.');
  const segments: { marker: number; start: number; payload: number; end: number }[] = [];
  for (let start = 2; start < jpg.length;) {
    let cursor = start;
    if (jpg[cursor] !== 255) throw new Error('Malformed JPEG segment.');
    while (jpg[cursor] === 255) cursor++;
    const marker = jpg[cursor++];
    if (marker === 0xda || marker === 0xd9) break;
    const length = jpg[cursor] * 256 + jpg[cursor + 1];
    const end = cursor + length;
    if (!Number.isFinite(end) || length < 2 || end > jpg.length) throw new Error('Invalid JPEG segment length.');
    segments.push({ marker, start, payload: cursor + 2, end });
    start = end;
  }
  return segments;
}

export function originalExif(jpeg: Uint8Array) {
  return jpegSegments(jpeg).filter(s => s.marker === 225 && matches(jpeg, s.payload, exifId))
    .map(s => jpeg.slice(s.start, s.end));
}

function normalizedExif(segment: Uint8Array) {
  // The browser already applies EXIF orientation when decoding a source image.
  const offset = 4 + exifId.length;
  if (segment.length < offset + 8) return segment;
  const bytes = new DataView(segment.buffer, segment.byteOffset + offset, segment.byteLength - offset);
  const endian = bytes.getUint16(0);
  if (endian !== 0x4949 && endian !== 0x4d4d) return segment;
  const little = endian === 0x4949, ifd = bytes.getUint32(4, little);
  if (ifd + 2 > bytes.byteLength) return segment;
  const count = bytes.getUint16(ifd, little);
  for (let entry = ifd + 2, i = 0; i < count && entry + 12 <= bytes.byteLength; i++, entry += 12) {
    if (bytes.getUint16(entry, little) !== 0x0112 || bytes.getUint16(entry + 2, little) !== 3 ||
        bytes.getUint32(entry + 4, little) !== 1) continue;
    const copy = segment.slice();
    new DataView(copy.buffer).setUint16(offset + entry + 8, 1, little);
    return copy;
  }
  return segment;
}

export function app1(id: Uint8Array, payload: Uint8Array) {
  const length = 2 + id.length + payload.length;
  if (length > 65535) throw new Error('JPEG APP1 metadata exceeds its segment limit.');
  const result = new Uint8Array(length + 2);
  result.set([255, 225, length >> 8, length & 255]);
  result.set(id, 4);
  result.set(payload, 4 + id.length);
  return result;
}

export function gpanoXmp(crop: Crop, heading: number) {
  const attrs = {
    ProjectionType: 'equirectangular', UsePanoramaViewer: 'True', PoseHeadingDegrees: exportPose(heading),
    PosePitchDegrees: 0, PoseRollDegrees: 0,
    FullPanoWidthPixels: crop.fullWidth, FullPanoHeightPixels: crop.fullHeight,
    CroppedAreaImageWidthPixels: crop.croppedWidth, CroppedAreaImageHeightPixels: crop.croppedHeight,
    CroppedAreaLeftPixels: crop.croppedX, CroppedAreaTopPixels: crop.croppedY,
  };
  return '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" ' +
    Object.entries(attrs).map(([k, v]) => 'GPano:' + k + '="' + v + '"').join(' ') +
    '/></rdf:RDF></x:xmpmeta>';
}

export function writePanoramaJpeg(jpeg: Uint8Array, crop: Crop, heading: number, exif: Uint8Array[] = []) {
  const segments = jpegSegments(jpeg);
  // Keep an initial JFIF APP0 first. Drop old EXIF and XMP from the re-encoded image.
  const header = segments[0]?.marker === 224 ? segments[0].end : 2;
  const drop = segments.filter(s => s.marker === 225 && [exifId, xmpId, extendedXmpId]
    .some(id => matches(jpeg, s.payload, id)));
  const parts = [jpeg.subarray(0, header), ...exif.map(normalizedExif), app1(xmpId, ascii.encode(gpanoXmp(crop, heading)))];
  let start = header;
  for (const segment of drop) {
    parts.push(jpeg.subarray(start, segment.start));
    start = segment.end;
  }
  parts.push(jpeg.subarray(start));
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}
