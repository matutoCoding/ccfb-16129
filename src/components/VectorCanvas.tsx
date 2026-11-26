import { useEffect, useMemo, useRef } from 'react';
import type { ImagePair, VectorField } from '../types';

export function useGrayFrame(pair: ImagePair | undefined, frame: 'a' | 'b'): HTMLCanvasElement | null {
  return useMemo(() => {
    if (!pair?.a || !pair?.b) return null;
    const data = frame === 'a' ? pair.a : pair.b;
    const W = pair.width;
    const H = pair.height;
    const hist = new Uint32Array(4096);
    for (let i = 0; i < data.length; i++) hist[data[i] >> 4]++;
    const lowCount = data.length * 0.002;
    const highCount = data.length * 0.998;
    let acc = 0;
    let lo = 0;
    let hi = 4095;
    for (let i = 0; i < hist.length; i++) {
      acc += hist[i];
      if (acc >= lowCount) { lo = i; break; }
    }
    acc = 0;
    for (let i = 0; i < hist.length; i++) {
      acc += hist[i];
      if (acc >= highCount) { hi = i; break; }
    }
    const black = lo * 16;
    const white = Math.max(black + 1, hi * 16);
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    for (let i = 0, p = 0; i < data.length; i++, p += 4) {
      const v = Math.max(0, Math.min(255, ((data[i] - black) / (white - black)) * 255));
      img.data[p] = v;
      img.data[p + 1] = v;
      img.data[p + 2] = Math.min(255, v + 8);
      img.data[p + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }, [pair, frame]);
}

function speedColor(t: number, alpha = 1): string {
  // deep blue -> cyan -> yellow -> red
  const x = Math.max(0, Math.min(1, t));
  const r = Math.round(255 * Math.min(1, Math.max(0, 2 * x - 0.4)));
  const g = Math.round(220 * Math.min(1, Math.max(0, 1.4 - Math.abs(2 * x - 1.2))));
  const b = Math.round(255 * (1 - x * 0.75));
  return `rgba(${r},${g},${b},${alpha})`;
}

export function VectorCanvas({
  pair, field, frame = 'a', showImage = true, showVectors = true, arrowGain = 7,
  colorMode = 'speed', selectedIndex, onSelect, overlayOnly = false,
}: {
  pair?: ImagePair;
  field?: VectorField;
  frame?: 'a' | 'b';
  showImage?: boolean;
  showVectors?: boolean;
  arrowGain?: number;
  colorMode?: 'speed' | 'quality' | 'post';
  selectedIndex?: number;
  onSelect?: (index: number) => void;
  overlayOnly?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const frameCanvas = useGrayFrame(pair, frame);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !pair) return;
    const W = pair.width;
    const H = pair.height;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    if (showImage && frameCanvas) {
      ctx.globalAlpha = overlayOnly ? 0.55 : 1;
      ctx.drawImage(frameCanvas, 0, 0);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#06101f';
      ctx.fillRect(0, 0, W, H);
    }

    if (field && showVectors) {
      const maxSpeed = Math.max(1, ...field.vectors.map((v) => Math.hypot(v.u, v.v)));
      ctx.lineWidth = Math.max(1, W / 1400);
      for (let idx = 0; idx < field.vectors.length; idx++) {
        const v = field.vectors[idx];
        if (!v.valid) {
          ctx.strokeStyle = 'rgba(255,93,115,.42)';
          ctx.fillStyle = 'rgba(255,93,115,.7)';
        } else if (v.replaced) {
          ctx.strokeStyle = '#c77dff';
          ctx.fillStyle = '#c77dff';
        } else if (colorMode === 'quality') {
          const q = Math.min(1, (v.ppr - 1) / 4);
          ctx.strokeStyle = q > 0.5 ? '#3ddc97' : q > 0.2 ? '#ffd166' : '#ff5d73';
          ctx.fillStyle = ctx.strokeStyle;
        } else if (colorMode === 'post') {
          ctx.strokeStyle = v.replaced ? '#c77dff' : '#4cc9f0';
          ctx.fillStyle = ctx.strokeStyle;
        } else {
          ctx.strokeStyle = speedColor(Math.hypot(v.u, v.v) / maxSpeed, 0.92);
          ctx.fillStyle = ctx.strokeStyle;
        }
        const lenX = v.dx * arrowGain;
        const lenY = v.dy * arrowGain;
        const x2 = v.x + lenX;
        const y2 = v.y + lenY;
        ctx.beginPath();
        ctx.moveTo(v.x, v.y);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const ang = Math.atan2(lenY, lenX);
        const head = Math.max(5, W / 260);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(ang - 0.42), y2 - head * Math.sin(ang - 0.42));
        ctx.lineTo(x2 - head * Math.cos(ang + 0.42), y2 - head * Math.sin(ang + 0.42));
        ctx.closePath();
        ctx.fill();
        if (v.replaced) {
          ctx.beginPath();
          ctx.arc(v.x, v.y, Math.max(3, W / 500), 0, Math.PI * 2);
          ctx.strokeStyle = '#f3e8ff';
          ctx.stroke();
        }
      }

      if (selectedIndex !== undefined && field.vectors[selectedIndex]) {
        const v = field.vectors[selectedIndex];
        const n = field.config.passes[field.config.passes.length - 1].windowSize;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2, W / 900);
        ctx.setLineDash([10, 7]);
        ctx.strokeRect(v.x - n / 2, v.y - n / 2, n, n);
        ctx.setLineDash([]);
      }
    }
  }, [pair, field, frameCanvas, showImage, showVectors, arrowGain, colorMode, selectedIndex, overlayOnly]);

  if (!pair) return <div className="empty"><div className="big">🖼️</div><strong>还没有图像对</strong><span>先在“合成图像”页生成，或在实验档案中导入 TIFF。</span></div>;

  return (
    <div className="canvas-wrap canvas-stage">
      <canvas
        ref={ref}
        onClick={(e) => {
          if (!field || !onSelect || !ref.current) return;
          const rect = ref.current.getBoundingClientRect();
          const x = (e.clientX - rect.left) * pair.width / rect.width;
          const y = (e.clientY - rect.top) * pair.height / rect.height;
          let best = -1;
          let bd = Infinity;
          field.vectors.forEach((v, i) => {
            const d = (v.x - x) ** 2 + (v.y - y) ** 2;
            if (d < bd) { bd = d; best = i; }
          });
          if (best >= 0 && bd < (field.stepX * 1.2) ** 2) onSelect(best);
        }}
      />
    </div>
  );
}
