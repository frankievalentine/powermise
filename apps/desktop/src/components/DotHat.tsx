import { useEffect, useRef } from "react";
import hatUrl from "../assets/hat.png";

const BAYER = [1, 9, 3, 11, 13, 5, 15, 7, 4, 12, 2, 10, 16, 8, 14, 6].map((n) => n / 17);

/** powermise's chef hat drawn in dots, swaying and leaning toward the pointer
 *  (still when the computer asks for less motion). Purely decorative. */
export function DotHat({ className, cell = 9 }: { className?: string; cell?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: 0, y: 0 };
    const eased = { x: 0, y: 0 };
    let frame = 0;
    let dots: { n: number; size: number; pixels: Uint8ClampedArray } | null = null;
    const image = new Image();
    image.src = hatUrl;

    const measure = () => {
      const size = canvas.clientWidth;
      if (!size || !image.complete || !image.naturalWidth) return;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = canvas.height = size * ratio;
      const n = Math.floor(size / cell);
      const small = document.createElement("canvas");
      small.width = small.height = n;
      const sampler = small.getContext("2d", { willReadFrequently: true })!;
      // Leaves out the empty margin around the artwork.
      sampler.drawImage(image, 37, 52, 410, 375, 0, n * 0.04, n, n * 0.92);
      dots = { n, size, pixels: sampler.getImageData(0, 0, n, n).data };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };

    const draw = (now: number) => {
      if (!dots) return;
      const { n, size, pixels } = dots;
      const context = canvas.getContext("2d")!;
      eased.x += (pointer.x - eased.x) * 0.06;
      eased.y += (pointer.y - eased.y) * 0.06;
      const t = calm.matches ? 0 : now / 1000;
      const turn = eased.x * 0.55 + Math.sin(t * 0.46) * 0.06;
      const lean = eased.y * 0.3 + Math.sin(t * 0.38) * 0.03;
      const lift = Math.sin(t * 0.72) * n * 0.012;
      const squeeze = 1 / Math.cos(turn);
      const ratio = canvas.width / size;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, size, size);
      context.fillStyle = getComputedStyle(canvas).color;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const depth = 1 + ((x - n / 2) / n) * Math.sin(turn) * 0.5;
          const sx = Math.round((x - n / 2) * squeeze * depth + n / 2);
          const sy = Math.round(
            (y - n / 2 - lift) * depth * (1 + Math.abs(lean) * 0.1) + n / 2 + lean * (x - n / 2) * 0.12,
          );
          if (sx < 0 || sy < 0 || sx >= n || sy >= n) continue;
          const i = (sy * n + sx) * 4;
          if (pixels[i + 3] < 90) continue;
          const luma = (pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) / 255;
          if (luma * luma * 1.12 < BAYER[(y % 4) * 4 + (x % 4)]) continue;
          context.fillRect(x * cell, y * cell, cell - 0.7, cell - 0.7);
        }
      }
      if (!calm.matches) frame = requestAnimationFrame(draw);
    };

    const move = (event: PointerEvent) => {
      if (calm.matches) return;
      const box = canvas.getBoundingClientRect();
      pointer.x = Math.max(-1, Math.min(1, (event.clientX - box.left - box.width / 2) / innerWidth));
      pointer.y = Math.max(-1, Math.min(1, (event.clientY - box.top - box.height / 2) / innerHeight));
    };
    image.addEventListener("load", measure);
    addEventListener("pointermove", move, { passive: true });
    const resized = new ResizeObserver(measure);
    resized.observe(canvas);
    return () => {
      dots = null;
      cancelAnimationFrame(frame);
      image.removeEventListener("load", measure);
      removeEventListener("pointermove", move);
      resized.disconnect();
    };
  }, [cell]);

  return <canvas ref={ref} className={className} aria-hidden />;
}
