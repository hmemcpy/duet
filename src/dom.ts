export function element(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
}
export function field<T extends HTMLElement>(id: string, ctor: new () => T): T {
  const node = element(id);
  if (!(node instanceof ctor)) throw new Error(`Wrong element for #${id}`);
  return node;
}
export function context2d(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  return ctx;
}
export function chatImage(canvas: HTMLCanvasElement) {
  for (const quality of [0.8, 0.6, 0.4, 0.2]) {
    const image = canvas.toDataURL("image/jpeg", quality);
    if (image.length < 52000) return image;
  }
  return canvas.toDataURL("image/jpeg", 0.1);
}
