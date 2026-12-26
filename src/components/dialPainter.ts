type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Dial = { w: number; h: number; cx: number; cy: number; y: number; min: number; max: number };
export function dialPainter(ctx: Context, { w, h, cx, cy, y, min, max }: Dial) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '13px system-ui, sans-serif';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  return (value: number) => {
    const x = 8 + ((w - 16) * (value - min)) / (max - min);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#a5f3fc';
    ctx.fillText(String(value), cx, cy);
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(w - 8, y);
    ctx.strokeStyle = '#42536a';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(x, y);
    ctx.strokeStyle = '#67e8f9';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#67e8f9';
    ctx.fill();
  };
}
