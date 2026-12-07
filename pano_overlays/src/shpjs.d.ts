declare module 'shpjs' {
  export function parseShp(data: Uint8Array): ({ type: string; coordinates: unknown[] } | null)[];
  export function parseDbf(data: Uint8Array, encoding?: string): Record<string, unknown>[];
  export function combine(parts: [unknown[], Record<string, unknown>[]]): unknown;
}
