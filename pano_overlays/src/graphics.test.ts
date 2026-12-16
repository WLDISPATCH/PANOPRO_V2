import { expect, it, vi } from 'vitest';
import { hasWebGL } from './graphics';

it('detects a canvas without WebGL 2', () => {
  const getContext = vi.fn().mockReturnValue(null);
  expect(hasWebGL({ getContext } as unknown as HTMLCanvasElement)).toBe(false);
  expect(getContext).toHaveBeenCalledWith('webgl2');
});
