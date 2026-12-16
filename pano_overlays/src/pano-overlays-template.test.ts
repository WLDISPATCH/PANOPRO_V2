import { expect, it } from 'vitest';
import { panoOverlayTemplate } from './template';

it('uses unique po- ids and resolves label and datalist references', () => {
  const ids = Array.from(panoOverlayTemplate.matchAll(/\bid="([^"]+)"/g), match => match[1]);
  const targets = new Set(ids);
  expect(ids.length).toBeGreaterThan(0);
  expect(targets.size).toBe(ids.length);
  for (const id of ids) expect(id).toMatch(/^po-/);
  for (const match of panoOverlayTemplate.matchAll(/\b(?:for|list)="([^"]+)"/g)) {
    expect(targets.has(match[1])).toBe(true);
  }
});
