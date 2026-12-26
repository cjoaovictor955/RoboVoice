import { dialPainter, type Dial } from './dialPainter';

type Setup = { id: number; canvas: OffscreenCanvas; texture?: ImageBitmap; dial?: Dial; density: number };
const layers = new Map<number, (value: number) => void>();
self.onmessage = (event: MessageEvent<Setup | { id: number; value?: number }>) => {
  const data = event.data;
  const { id } = data;
  if ('canvas' in data) {
    const ctx = data.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponível');
    ctx.scale(data.density, data.density);
    const image = data.texture;
    if (image) {
      layers.set(id, (value) => {
        const size = value * 1.1;
        const inset = (110 - size) / 2;
        ctx.clearRect(0, 0, 110, 110);
        ctx.drawImage(image, inset, inset, size, size);
      });
    } else if (data.dial) layers.set(id, dialPainter(ctx, data.dial));
  } else if (data.value === undefined) {
    layers.delete(id);
  } else {
    layers.get(id)?.(data.value);
  }
};
