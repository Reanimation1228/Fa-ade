import React, { useEffect, useRef, useState } from 'react';
import { Eraser, FlipHorizontal2, Pencil, RotateCcw, Sparkles } from 'lucide-react';
import {
  BODY_SWATCHES,
  EYE_SWATCHES,
  HELMET_SWATCHES,
  type SuitAppearance,
} from '../game/types';

interface SuitCustomizerProps {
  suit: SuitAppearance;
  onChange: (next: SuitAppearance) => void;
  onClose: () => void;
  onStart: () => void;
}

const EYE_CANVAS_W = 64;
const EYE_CANVAS_H = 32;

export const SuitCustomizer: React.FC<SuitCustomizerProps> = ({
  suit,
  onChange,
  onClose,
  onStart,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const [tool, setTool] = useState<'draw' | 'erase'>('draw');
  const [brushSize, setBrushSize] = useState<number>(2);
  const [mirrorX, setMirrorX] = useState<boolean>(true);

  const seedDefaultEyes = (ctx: CanvasRenderingContext2D, color: string) => {
    ctx.clearRect(0, 0, EYE_CANVAS_W, EYE_CANVAS_H);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(20, 16, 4.2, 0, Math.PI * 2);
    ctx.arc(44, 16, 4.2, 0, Math.PI * 2);
    ctx.fill();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (suit.eyeDrawing) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, EYE_CANVAS_W, EYE_CANVAS_H);
        ctx.drawImage(img, 0, 0, EYE_CANVAS_W, EYE_CANVAS_H);
      };
      img.src = suit.eyeDrawing;
    } else {
      seedDefaultEyes(ctx, suit.eyeColor);
    }
  }, []);

  const commitCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    onChange({ ...suit, eyeDrawing: url });
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * EYE_CANVAS_W;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * EYE_CANVAS_H;
    return {
      x: Math.max(0, Math.min(EYE_CANVAS_W, x)),
      y: Math.max(0, Math.min(EYE_CANVAS_H, y)),
    };
  };

  const strokeSegment = (
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawLine = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = brushSize;
      if (tool === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = suit.eyeColor;
      }
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    };

    drawLine(from.x, from.y, to.x, to.y);
    if (mirrorX) {
      drawLine(EYE_CANVAS_W - from.x, from.y, EYE_CANVAS_W - to.x, to.y);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPtRef.current = pt;
    strokeSegment(pt, { x: pt.x + 0.01, y: pt.y + 0.01 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const pt = getCanvasPoint(e);
    strokeSegment(lastPtRef.current, pt);
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    commitCanvas();
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, EYE_CANVAS_W, EYE_CANVAS_H);
    commitCanvas();
  };

  const handleResetDefaultEyes = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      seedDefaultEyes(ctx, suit.eyeColor);
    }
    onChange({ ...suit, eyeDrawing: undefined });
  };

  const handleRecolorExistingDrawing = (nextColor: string) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      onChange({ ...suit, eyeColor: nextColor });
      return;
    }
    if (!suit.eyeDrawing) {
      seedDefaultEyes(ctx, nextColor);
      onChange({ ...suit, eyeColor: nextColor });
      return;
    }
    // Keep their custom shapes cleanly intact when they change eye ink color
    onChange({ ...suit, eyeColor: nextColor });
  };

  const renderColorRow = (
    label: string,
    swatches: string[],
    selected: string,
    onPick: (color: string) => void,
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs gap-3">
        <span className="text-zinc-300">{label}</span>
        <div className="flex items-center gap-2">
          <label
            tabIndex={0}
            data-gamepad-item="true"
            className="relative flex items-center gap-2 cursor-pointer border border-zinc-700/90 hover:border-zinc-400 bg-[#0d1016] px-2 py-1 transition-colors"
          >
            <span
              className="w-4 h-4 border border-white/20 shrink-0"
              style={{ backgroundColor: selected }}
            />
            <span className="font-mono-tech text-[11px] text-zinc-300 uppercase">
              {selected}
            </span>
            <input
              type="color"
              data-gamepad-ignore="true"
              value={/^#[0-9a-fA-F]{6}$/.test(selected) ? selected : '#ffffff'}
              onChange={(e) => onPick(e.target.value)}
              aria-label={`Choose any ${label.toLowerCase()} color`}
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {swatches.map((hex) => {
          const active = selected.toLowerCase() === hex.toLowerCase();
          return (
            <button
              key={hex}
              type="button"
              onClick={() => onPick(hex)}
              aria-label={`${label} quick color ${hex}`}
              className={`w-6 h-6 rounded-full border transition-transform cursor-pointer ${
                active
                  ? 'border-white scale-110 ring-2 ring-white/30'
                  : 'border-zinc-700 hover:scale-105'
              }`}
              style={{ backgroundColor: hex }}
            />
          );
        })}
      </div>
    </div>
  );

  return (
    <div data-gamepad-scope="suit" className="fixed inset-0 z-40 flex items-center justify-center bg-black/88 px-4 py-6 overflow-y-auto">
      <div className="w-full max-w-xl border border-zinc-800/90 bg-[#07080a] p-6 md:p-8 text-zinc-200 shadow-2xl my-auto">
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="text-xs font-mono-tech text-zinc-500 mb-2">EVA Suit</p>
            <h2 className="font-display text-4xl font-semibold tracking-wide text-zinc-100 leading-none">
              Customize your look
            </h2>
            <p className="mt-3 text-xs text-zinc-400 leading-relaxed max-w-xs">
              Pick any colors and draw your own visor eyes. On the next run, someone aboard will wear your exact look.
            </p>
          </div>

          {/* Crisp minimal suit silhouette preview with custom drawn visor */}
          <div className="relative w-22 h-30 shrink-0 border border-zinc-800/80 bg-[#040507] p-2 flex items-center justify-center">
            <svg
              viewBox="0 0 88 120"
              className="w-full h-full"
              aria-label="Suit color preview"
            >
              <rect x="20" y="50" width="48" height="44" rx="10" fill={suit.bodyColor} />
              <rect x="8" y="54" width="14" height="36" rx="6" fill={suit.bodyColor} />
              <rect x="66" y="54" width="14" height="36" rx="6" fill={suit.bodyColor} />
              <rect x="29" y="50" width="6" height="44" fill="#171a1f" />
              <rect x="53" y="50" width="6" height="44" fill="#171a1f" />
              <rect x="20" y="88" width="48" height="8" fill="#171a1f" />
              <rect x="24" y="96" width="16" height="20" rx="3" fill={suit.bodyColor} />
              <rect x="48" y="96" width="16" height="20" rx="3" fill={suit.bodyColor} />
              <circle cx="44" cy="30" r="20" fill={suit.helmetColor} />
              <rect x="28" y="21" width="32" height="16" rx="5" fill="#0b0f16" />
              {suit.eyeDrawing ? (
                <image
                  href={suit.eyeDrawing}
                  x="28"
                  y="21"
                  width="32"
                  height="16"
                  preserveAspectRatio="none"
                />
              ) : (
                <>
                  <circle cx="38" cy="29" r="2.7" fill={suit.eyeColor} />
                  <circle cx="50" cy="29" r="2.7" fill={suit.eyeColor} />
                </>
              )}
            </svg>
          </div>
        </div>

        <div className="mt-6 space-y-4 border-t border-zinc-800/80 pt-5">
          {renderColorRow('Helmet', HELMET_SWATCHES, suit.helmetColor, (helmetColor) =>
            onChange({ ...suit, helmetColor }),
          )}
          {renderColorRow('Body suit', BODY_SWATCHES, suit.bodyColor, (bodyColor) =>
            onChange({ ...suit, bodyColor }),
          )}
          {renderColorRow('Eye ink color', EYE_SWATCHES, suit.eyeColor, handleRecolorExistingDrawing)}
        </div>

        {/* Custom Visor Eye Drawing Pad */}
        <div className="mt-5 border-t border-zinc-800/80 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-xs text-zinc-300">Draw helmet eyes</span>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tech">
              <button
                type="button"
                onClick={() => setTool('draw')}
                className={`px-2 py-1 border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  tool === 'draw'
                    ? 'border-zinc-200 bg-zinc-100 text-zinc-950'
                    : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Pencil className="w-3 h-3" />
                Draw
              </button>
              <button
                type="button"
                onClick={() => setTool('erase')}
                className={`px-2 py-1 border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  tool === 'erase'
                    ? 'border-zinc-200 bg-zinc-100 text-zinc-950'
                    : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Eraser className="w-3 h-3" />
                Erase
              </button>
              <button
                type="button"
                onClick={() => setMirrorX((m) => !m)}
                title="Mirror left and right eye"
                className={`px-2 py-1 border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  mirrorX
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                    : 'border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <FlipHorizontal2 className="w-3 h-3" />
                Mirror
              </button>
              <button
                type="button"
                onClick={() => setBrushSize((s) => (s >= 4 ? 1 : s + 1))}
                className="px-2 py-1 border border-zinc-700 text-zinc-300 hover:border-zinc-500 cursor-pointer"
              >
                Size {brushSize}
              </button>
              <button
                type="button"
                onClick={handleClearCanvas}
                className="px-2 py-1 border border-zinc-700 text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={handleResetDefaultEyes}
                title="Reset to default visor eyes"
                className="px-2 py-1 border border-zinc-700 text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Default
              </button>
            </div>
          </div>

          <div className="relative border border-zinc-700/80 bg-[#080c12] p-2 flex flex-col items-center">
            <canvas
              ref={canvasRef}
              width={EYE_CANVAS_W}
              height={EYE_CANVAS_H}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="w-full max-w-[320px] aspect-[2/1] bg-[#0d121a] border border-zinc-800 cursor-crosshair touch-none"
              style={{ imageRendering: 'pixelated' }}
            />
            {mirrorX && (
              <div className="pointer-events-none absolute top-2 bottom-2 left-1/2 w-px bg-zinc-700/50" />
            )}
            <p className="mt-2 text-[11px] font-mono-tech text-zinc-500 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" />
              Draw directly inside your visor glass (glows in the dark)
            </p>
          </div>
        </div>

        <div className="mt-7 flex items-center justify-between border-t border-zinc-800/80 pt-5">
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onStart}
            className="bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-semibold px-7 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Enter Ship
          </button>
        </div>
      </div>
    </div>
  );
};

