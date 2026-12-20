import React, { useRef, useState } from 'react';
import { Flashlight, Hand, Pause, Radar, Zap } from 'lucide-react';

interface MobileControlsProps {
  flashlightOn: boolean;
  trackerUp: boolean;
  canInteract: boolean;
  onMove: (dx: number, dy: number) => void;
  onLook: (dx: number, dy: number) => void;
  onSprint: (active: boolean) => void;
  onToggleFlashlight: () => void;
  onToggleTracker: () => void;
  onInteract: () => void;
  onPause: () => void;
}

const JOY_RADIUS = 52;

export const MobileControls: React.FC<MobileControlsProps> = ({
  flashlightOn,
  trackerUp,
  canInteract,
  onMove,
  onLook,
  onSprint,
  onToggleFlashlight,
  onToggleTracker,
  onInteract,
  onPause,
}) => {
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });
  const [sprintHeld, setSprintHeld] = useState(false);

  const joyTouchId = useRef<number | null>(null);
  const joyOrigin = useRef({ x: 0, y: 0 });
  const lookTouchId = useRef<number | null>(null);
  const lookPrev = useRef({ x: 0, y: 0 });

  const handleJoyStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyTouchId.current !== null) return;
    const t = e.changedTouches[0];
    joyTouchId.current = t.identifier;
    joyOrigin.current = { x: t.clientX, y: t.clientY };
    setKnob({ x: 0, y: 0, active: true });
  };

  const handleJoyMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyTouchId.current === null) return;
    const t = Array.from(e.changedTouches).find((item) => item.identifier === joyTouchId.current);
    if (!t) return;
    const rawX = t.clientX - joyOrigin.current.x;
    const rawY = t.clientY - joyOrigin.current.y;
    const dist = Math.hypot(rawX, rawY);
    const clamped = Math.min(JOY_RADIUS, dist);
    const angle = Math.atan2(rawY, rawX);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    setKnob({ x: kx, y: ky, active: true });
    onMove(kx / JOY_RADIUS, -ky / JOY_RADIUS);
  };

  const handleJoyEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyTouchId.current === null) return;
    const ended = Array.from(e.changedTouches).some((item) => item.identifier === joyTouchId.current);
    if (!ended) return;
    joyTouchId.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onMove(0, 0);
  };

  const handleLookStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (lookTouchId.current !== null) return;
    const t = e.changedTouches[0];
    lookTouchId.current = t.identifier;
    lookPrev.current = { x: t.clientX, y: t.clientY };
  };

  const handleLookMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (lookTouchId.current === null) return;
    const t = Array.from(e.changedTouches).find((item) => item.identifier === lookTouchId.current);
    if (!t) return;
    const dx = t.clientX - lookPrev.current.x;
    const dy = t.clientY - lookPrev.current.y;
    lookPrev.current = { x: t.clientX, y: t.clientY };
    onLook(dx, dy);
  };

  const handleLookEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (lookTouchId.current === null) return;
    const ended = Array.from(e.changedTouches).some((item) => item.identifier === lookTouchId.current);
    if (!ended) return;
    lookTouchId.current = null;
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-25 touch-none select-none">
      {/* Right-half invisible look swipe zone */}
      <div
        className="pointer-events-auto fixed inset-y-0 right-0 w-1/2 touch-none"
        onTouchStart={handleLookStart}
        onTouchMove={handleLookMove}
        onTouchEnd={handleLookEnd}
        onTouchCancel={handleLookEnd}
      />

      {/* Minimal Top-Right Pause button */}
      <button
        type="button"
        onClick={onPause}
        aria-label="Pause"
        className="pointer-events-auto fixed top-4 right-4 w-11 h-11 rounded-full bg-black/45 border border-white/15 text-zinc-200 flex items-center justify-center active:bg-white/20"
      >
        <Pause className="w-4 h-4" />
      </button>

      {/* Left-Thumb Virtual Joystick */}
      <div
        className="pointer-events-auto fixed bottom-7 left-7 w-28 h-28 rounded-full border border-white/15 bg-black/25 flex items-center justify-center touch-none"
        onTouchStart={handleJoyStart}
        onTouchMove={handleJoyMove}
        onTouchEnd={handleJoyEnd}
        onTouchCancel={handleJoyEnd}
      >
        <div
          className={`w-11 h-11 rounded-full border transition-colors ${
            knob.active
              ? 'bg-white/25 border-white/50'
              : 'bg-white/10 border-white/25'
          }`}
          style={{
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
        />
      </div>

      {/* Right-Thumb Compact Action Cluster (>= 44px touch targets) */}
      <div className="pointer-events-auto fixed bottom-7 right-6 flex flex-col items-end gap-3">
        {canInteract && (
          <button
            type="button"
            onClick={onInteract}
            aria-label="Interact"
            className="w-12 h-12 rounded-full bg-amber-100/20 border border-amber-200/70 text-amber-100 flex items-center justify-center active:bg-amber-200/35"
          >
            <Hand className="w-5 h-5" />
          </button>
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleFlashlight}
            aria-label="Toggle flashlight"
            className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors ${
              flashlightOn
                ? 'bg-amber-200/15 border-amber-200/45 text-amber-100'
                : 'bg-black/45 border-white/15 text-zinc-400'
            }`}
          >
            <Flashlight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleTracker}
            aria-label="Toggle motion tracker"
            className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors ${
              trackerUp
                ? 'bg-emerald-400/15 border-emerald-300/45 text-emerald-200'
                : 'bg-black/45 border-white/15 text-zinc-400'
            }`}
          >
            <Radar className="w-4 h-4" />
          </button>

          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              setSprintHeld(true);
              onSprint(true);
            }}
            onTouchEnd={(e) => {
              e.stopPropagation();
              setSprintHeld(false);
              onSprint(false);
            }}
            onTouchCancel={() => {
              setSprintHeld(false);
              onSprint(false);
            }}
            aria-label="Hold to run"
            className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors ${
              sprintHeld
                ? 'bg-white/25 border-white/60 text-white'
                : 'bg-black/45 border-white/15 text-zinc-300'
            }`}
          >
            <Zap className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
