import { DemCrsError, loadDem, type DemRequest } from './geo/dem';

self.onmessage = async (event: MessageEvent<DemRequest>) => {
  try {
    const grid = await loadDem(event.data, text => self.postMessage({ text }));
    self.postMessage({ grid }, { transfer: [grid.values.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error), crs: error instanceof DemCrsError });
  }
};
