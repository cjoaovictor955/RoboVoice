import type { DetailKey, FaceDetails } from '../utils/faceDetails';

import DrawingWorker from './previewWorker?worker&inline';
import { dialPainter, type Dial } from './dialPainter';

// All temporary layers share one renderer. Keep the synchronous path for
// WebViews without transferable 2D surfaces and when a worker is refused.
let worker: Worker | undefined;
let unavailable = false;
let sequence = 0;
let idleTimer: number | undefined;
const clients = new Map<number, () => void>();
function offload(
  parent: HTMLElement,
  width: number,
  height: number,
  style: string,
  source: Dial | ImageBitmap,
  fallback: () => void,
) {
  if (
    unavailable ||
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined' ||
    !HTMLCanvasElement.prototype.transferControlToOffscreen
  )
    return null;
  const id = ++sequence;
  const canvas = document.createElement('canvas');
  const density = style === 'rv-live-dial' ? Math.min(2, Math.ceil(window.devicePixelRatio || 1)) : 2;
  canvas.className = style;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = width * density;
  canvas.height = height * density;
  try {
    if (!worker) {
      worker = new DrawingWorker();
      worker.onerror = () => {
        unavailable = true;
        worker?.terminate();
        worker = undefined;
        for (const recover of clients.values()) recover();
        clients.clear();
      };
    }
    window.clearTimeout(idleTimer);
    const target = canvas.transferControlToOffscreen();
    if (!('w' in source))
      worker.postMessage({ id, canvas: target, density, texture: source }, [target, source]);
    else worker.postMessage({ id, canvas: target, density, dial: source }, [target]);
    parent.appendChild(canvas);
    clients.set(id, () => {
      canvas.remove();
      fallback();
    });
    return {
      paint(value: number) {
        worker?.postMessage({ id, value });
      },
      dispose() {
        clients.delete(id);
        worker?.postMessage({ id });
        canvas.remove();
        if (!clients.size)
          idleTimer = window.setTimeout(() => {
            worker?.terminate();
            worker = undefined;
          }, 1500);
      },
    };
  } catch {
    canvas.remove();
    if (!clients.size) {
      worker?.terminate();
      worker = undefined;
    }
    unavailable = true;
    return null;
  }
}

// Only the moving parts use temporary drawing surfaces. Static previews, the
// applied face and browsers without 2D canvas keep using the normal SVGs.
function surface(parent: HTMLElement, width: number, height: number, className: string) {
  const canvas = document.createElement('canvas');
  canvas.className = className;
  canvas.setAttribute('aria-hidden', 'true');
  // Keep oversampling for the scalable eye artwork, render a fixed-size dial
  // at the display density instead of allocating four pixels per CSS pixel.
  const density = className === 'rv-live-dial' ? Math.min(2, Math.ceil(window.devicePixelRatio || 1)) : 2;
  canvas.width = width * density;
  canvas.height = height * density;
  // Submit the three small surfaces together at the next compositor frame.
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(density, density);
  parent.appendChild(canvas);
  return ctx;
}

export function dialPreview(
  box: HTMLElement,
  slider: HTMLInputElement,
  number: HTMLElement,
  min: number,
  max: number,
) {
  const w = box.clientWidth;
  const h = box.clientHeight;
  const cx = number.offsetLeft + number.offsetWidth / 2;
  const cy = number.offsetTop + number.offsetHeight / 2;
  const y = slider.offsetTop + slider.offsetHeight / 2;
  const params = { w, h, cx, cy, y, min, max, percentage: number.tagName === 'SPAN' };
  const remote = offload(box, w, h, 'rv-live-dial', params, () => {
    delete box.dataset.live;
  });
  if (remote) {
    box.dataset.live = 'true';
    return {
      paint: remote.paint,
      dispose() {
        remote.dispose();
        delete box.dataset.live;
      },
    };
  }
  const ctx = surface(box, w, h, 'rv-live-dial');
  if (!ctx) return null;
  box.dataset.live = 'true';
  return {
    paint: dialPainter(ctx, params),
    dispose() {
      ctx.canvas.remove();
      delete box.dataset.live;
    },
  };
}

const circle = Math.PI * 2;
const irisFields = new Set<DetailKey>(['iris', 'pupil', 'ring', 'sectors', 'outer', 'reflection']);

function paintLens(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  d: FaceDetails,
  color: string,
  glow: number,
  width: number,
) {
  ctx.save();
  ctx.translate(55, 55);
  ctx.scale(d.iris / 100, d.iris / 100);
  const radius = (width + 20) / 2;
  const halo = ctx.createRadialGradient(0, 0, radius * 0.32, 0, 0, radius);
  halo.addColorStop(0, color);
  halo.addColorStop(1, 'transparent');
  ctx.globalAlpha = glow * 0.45;
  ctx.fillStyle = halo;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.scale(width / 60, width / 60);
  const ring = (r: number, weight: number, opacity: number, ink = color) => {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, circle);
    ctx.strokeStyle = ink;
    ctx.lineWidth = weight;
    ctx.globalAlpha = opacity;
    ctx.stroke();
  };
  ctx.setLineDash([31, 5, 8, 4, 8, 5, 15, 5.68]);
  ring(26, 0.8, d.outer / 100);
  ctx.setLineDash([]);
  ring(21, d.ring / 20, 0.85);
  ring(21, d.ring * 0.014, 0.68, 'white');
  ctx.globalAlpha = d.reflection / 120;
  ctx.lineWidth = d.ring * 0.018;
  ctx.stroke(new Path2D('M-18 -10 A21 21 0 0 1 5 -20 M18 10 A21 21 0 0 1 11 18'));
  if (d.sectors) {
    const step = (31 * Math.PI) / d.sectors;
    ctx.setLineDash([step * 0.46, step * 0.54]);
    ring(15.5, 2.5, 1);
    ctx.setLineDash([]);
  }
  ctx.scale(d.pupil / 100, d.pupil / 100);
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, circle);
  ctx.fillStyle = '#01070e';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.globalAlpha = d.reflection / 100;
  ctx.strokeStyle = '#d8ffff';
  ctx.stroke(new Path2D('M-7 -6 A9 9 0 0 1 0 -9 M6 7L7 6'));
  ctx.restore();
}

export function lensPreview(art: HTMLElement, field: DetailKey, details: FaceDetails, glow: number) {
  if (!irisFields.has(field) || typeof Path2D === 'undefined') return null;
  const pupils = art.querySelectorAll<HTMLElement>('.rv-pupil');
  const layers: Array<{ paint(d: FaceDetails): void; dispose(): void }> = [];
  for (const pupil of pupils) {
    const eye = pupil.parentElement;
    if (!eye || !pupil.querySelector('svg')) continue;
    const width = pupil.offsetWidth;
    const color = getComputedStyle(pupil).color;
    if (
      field === 'iris' &&
      typeof OffscreenCanvas !== 'undefined' &&
      'transferToImageBitmap' in OffscreenCanvas.prototype &&
      !unavailable
    ) {
      const texture = new OffscreenCanvas(220, 220);
      const source = texture.getContext('2d');
      if (source) {
        source.scale(2, 2);
        paintLens(source, { ...details, iris: 100 }, color, glow, width);
        let restored = false;
        const remote = offload(eye, 110, 110, 'rv-live-lens', texture.transferToImageBitmap(), () => {
          restored = true;
          pupil.style.removeProperty('visibility');
        });
        if (remote) {
          pupil.style.visibility = 'hidden';
          layers.push({
            paint(d) {
              if (restored) pupil.style.scale = String(d.iris / 100);
              else remote.paint(d.iris);
            },
            dispose() {
              remote.dispose();
              pupil.style.removeProperty('visibility');
              if (restored) pupil.style.removeProperty('scale');
            },
          });
          continue;
        }
      }
    }
    const ctx = surface(eye, 110, 110, 'rv-live-lens');
    if (!ctx) {
      layers.forEach((layer) => layer.dispose());
      return null;
    }
    // A diameter change only rescales the same artwork. Cache it just for
    // this drag, including the rings, reflections and current palette.
    const cache = field === 'iris' ? document.createElement('canvas') : null;
    if (cache) cache.width = cache.height = 220;
    const source = cache?.getContext('2d');
    if (source) {
      source.scale(2, 2);
      paintLens(source, { ...details, iris: 100 }, color, glow, width);
    }
    pupil.style.visibility = 'hidden';
    layers.push({
      paint(d) {
        ctx.clearRect(0, 0, 110, 110);
        if (source) {
          const size = d.iris * 1.1;
          const inset = (110 - size) / 2;
          ctx.drawImage(source.canvas, inset, inset, size, size);
        } else paintLens(ctx, d, color, glow, width);
      },
      dispose() {
        ctx.canvas.remove();
        pupil.style.removeProperty('visibility');
      },
    });
  }
  if (!layers.length) return null;
  art.dataset.adjustingLens = 'true';
  return {
    paint(d: FaceDetails) {
      for (const layer of layers) layer.paint(d);
    },
    dispose() {
      delete art.dataset.adjustingLens;
      for (const layer of layers) layer.dispose();
    },
  };
}
