type LoadableImage = Pick<HTMLImageElement, 'decode' | 'complete' | 'naturalWidth' | 'addEventListener'>;

export async function waitForImage(img: LoadableImage): Promise<void> {
  try {
    await img.decode();
  } catch (error) {
    // Qt WebEngine can reject decode() for large panoramas that load successfully.
    if (!img.complete) {
      const listeners = new AbortController();
      try {
        await new Promise<void>((resolve, reject) => {
          img.addEventListener('load', () => resolve(), { signal: listeners.signal });
          img.addEventListener('error', () => reject(error), { signal: listeners.signal });
        });
      } finally {
        listeners.abort();
      }
    }
    if (!(img.naturalWidth > 0)) throw error;
  }
}
