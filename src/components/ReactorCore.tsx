import { useEffect, useRef } from 'react';

interface ReactorCoreProps {
  romanticMode: boolean;
  speaking: boolean;
}

export function ReactorCore({ romanticMode, speaking }: ReactorCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speakingRef = useRef(speaking);
  speakingRef.current = speaking;

  useEffect(() => {
    if (romanticMode) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let tick = 0;

    const draw = () => {
      tick += 1;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const active = speakingRef.current;

      ctx.clearRect(0, 0, w, h);

      const pulse =
        Math.sin(tick * (active ? 0.25 : 0.06)) * (active ? 6 : 3);
      const colorCore = active ? '#00E5FF' : '#1C3A52';
      const colorRing = active ? '#00E5FF' : '#15293A';
      const colorDim = '#0C1824';

      // Outer instrument ring
      const rOut = 114;
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, 0, Math.PI * 2);
      ctx.strokeStyle = colorDim;
      ctx.lineWidth = 1;
      ctx.stroke();

      // 60 rotating dial ticks
      for (let i = 0; i < 60; i++) {
        const ang = ((i * 6 + tick * 0.6) * Math.PI) / 180;
        const len = i % 5 === 0 ? 10 : 5;
        const x1 = cx + Math.cos(ang) * (rOut - 2);
        const y1 = cy + Math.sin(ang) * (rOut - 2);
        const x2 = cx + Math.cos(ang) * (rOut - 2 - len);
        const y2 = cy + Math.sin(ang) * (rOut - 2 - len);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = i % 5 === 0 ? colorRing : colorDim;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Two counter-rotating radar arcs
      const rArc1 = 90;
      const start1 = (((tick * 2.4) % 360) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(cx, cy, rArc1, start1, start1 + (70 * Math.PI) / 180);
      ctx.strokeStyle = colorRing;
      ctx.lineWidth = 2;
      ctx.stroke();

      const rArc2 = 72;
      const start2 = (((-tick * 1.7) % 360) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(cx, cy, rArc2, start2, start2 + (50 * Math.PI) / 180);
      ctx.strokeStyle = colorRing;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Segmented middle ring
      const rMid = 56;
      ctx.beginPath();
      ctx.arc(cx, cy, rMid, 0, Math.PI * 2);
      ctx.strokeStyle = colorRing;
      ctx.lineWidth = 2;
      ctx.stroke();

      for (let i = 0; i < 12; i++) {
        const ang = (i * 30 * Math.PI) / 180;
        const x1 = cx + Math.cos(ang) * (rMid - 4);
        const y1 = cy + Math.sin(ang) * (rMid - 4);
        const x2 = cx + Math.cos(ang) * (rMid + 4);
        const y2 = cy + Math.sin(ang) * (rMid + 4);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = colorDim;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Concentric glowing core layers
      const rCore = 32 + pulse;
      const layers: [number, string][] = [
        [rCore + 14, '#06141F'],
        [rCore + 7, active ? '#0E3A4C' : '#0C2838'],
        [rCore, active ? '#15577A' : '#123C52'],
        [rCore - 9, colorCore],
        [rCore - 18, active ? '#D9FBFF' : '#2E5C78'],
      ];

      for (const [rad, fill] of layers) {
        const radius = Math.max(rad, 2);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
      }

      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, [romanticMode]);

  if (!romanticMode) {
    return (
      <div className="relative flex items-center justify-center w-[320px] h-[320px]">
        <canvas
          ref={canvasRef}
          width={320}
          height={320}
          className="block"
          aria-label="Núcleo Arc Reactor de SADDY"
        />
      </div>
    );
  }

  return (
    <div className="relative flex items-center justify-center w-[320px] h-[320px] rounded-full overflow-hidden border border-[#152635] bg-[#020713]">
      <img
        src={
          speaking
            ? '/assets/aistudio/avatar_real_hologram_speaking_7f2c706e.png'
            : '/assets/aistudio/avatar_saddy_bdd915d1.png'
        }
        alt="Avatar holográfico de SADDY"
        referrerPolicy="no-referrer"
        className={`h-full w-full object-cover hologram-breathe transition-opacity duration-200 ${
          speaking ? 'brightness-115 contrast-110' : 'brightness-95'
        }`}
      />
      {/* Subtle cyan scanline overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(0,229,255,0.06)_0px,rgba(0,229,255,0.06)_1px,transparent_1px,transparent_5px)]"
      />
      {/* Sweeping hologram scan line */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[#67F1FF]/60 shadow-[0_0_12px_#00E5FF] hologram-scan-line"
      />
    </div>
  );
}
