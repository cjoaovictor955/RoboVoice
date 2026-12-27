type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Dial = { w: number; h: number; cx: number; cy: number; y: number; min: number; max: number; percentage?: boolean };
export function dialPainter(ctx: Context, { w, h, cx, cy, y, min, max, percentage }: Dial) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '13px system-ui, sans-serif';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  const inset = percentage ? 20 : 8;
  return (value: number) => {
    const x = inset + ((w - 2 * inset) * (value - min)) / (max - min);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#a5f3fc';
    ctx.fillText(percentage ? Math.round(value * 100) + '%' : String(value), cx, cy);
    ctx.beginPath();
    ctx.moveTo(inset, y);
    ctx.lineTo(w - inset, y);
    ctx.strokeStyle = '#42536a';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(inset, y);
    ctx.lineTo(x, y);
    ctx.strokeStyle = '#67e8f9';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#67e8f9';
    ctx.fill();
  };
}
