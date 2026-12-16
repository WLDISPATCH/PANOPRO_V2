export function hasWebGL(canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return Boolean(context);
}
