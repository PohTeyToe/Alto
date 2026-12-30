// What is heard, as bars.
import { useEffect, useRef } from "react";

const BAR = 3;
const GAP = 3;

export function Wave({ of }: { of?: AnalyserNode }) {
  const node = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = node.current!;
    const pen = canvas.getContext("2d")!;
    const heard = new Float32Array(1024);
    const tall: number[] = [];
    let frame = 0;
    const draw = () => {
      const [w, h, dpr] = [canvas.clientWidth, canvas.clientHeight, devicePixelRatio];
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) [canvas.width, canvas.height] = [w * dpr, h * dpr];
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      pen.clearRect(0, 0, w, h);
      pen.fillStyle = getComputedStyle(canvas).color;
      of?.getFloatTimeDomainData(heard);
      const bars = Math.floor((w + GAP) / (BAR + GAP));
      const each = Math.floor(heard.length / bars);
      for (let i = 0; i < bars; i++) {
        let loud = 0;
        for (let n = i * each; of && n < (i + 1) * each; n++) loud = Math.max(loud, Math.abs(heard[n]!));
        // Up at once, down slowly.
        tall[i] = Math.max(loud, (tall[i] ?? 0) * 0.86);
        const high = Math.max(BAR, Math.min(1, tall[i]! * 1.6) * h);
        pen.beginPath();
        pen.roundRect(i * (BAR + GAP), (h - high) / 2, BAR, high, BAR / 2);
        pen.fill();
      }
      if (of) frame = requestAnimationFrame(draw);
    };
    draw();
    const resized = new ResizeObserver(draw);
    resized.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, [of]);
  return <canvas ref={node} className="beats-wave" data-on={!!of || undefined} aria-hidden />;
}
