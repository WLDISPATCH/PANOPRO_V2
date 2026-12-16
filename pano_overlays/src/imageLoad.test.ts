import { expect, it, vi } from 'vitest';
import { waitForImage } from './imageLoad';

const decodeError = new Error('The source image cannot be decoded.');

function fakeImage(complete: boolean, naturalWidth: number) {
  return Object.assign(new EventTarget(), {
    complete,
    naturalWidth,
    decode: vi.fn<() => Promise<void>>().mockRejectedValue(decodeError),
  });
}

it('uses a successful decode immediately', async () => {
  const img = fakeImage(false, 0);
  img.decode.mockResolvedValue(undefined);
  await expect(waitForImage(img)).resolves.toBeUndefined();
  expect(img.decode).toHaveBeenCalledOnce();
});

it('accepts a loaded 14400-pixel-wide panorama after decode rejects', async () => {
  await expect(waitForImage(fakeImage(true, 14400))).resolves.toBeUndefined();
});

it('preserves the decode error for a completed image with zero width', async () => {
  await expect(waitForImage(fakeImage(true, 0))).rejects.toBe(decodeError);
});

it('waits for a pending image to load after decode rejects', async () => {
  const img = fakeImage(false, 0);
  const result = waitForImage(img);
  await Promise.resolve();
  img.complete = true;
  img.naturalWidth = 14400;
  img.dispatchEvent(new Event('load'));
  await expect(result).resolves.toBeUndefined();
});

it('preserves the decode error if the pending load fails', async () => {
  const img = fakeImage(false, 0);
  const result = waitForImage(img);
  await Promise.resolve();
  img.complete = true;
  img.dispatchEvent(new Event('error'));
  await expect(result).rejects.toBe(decodeError);
});
