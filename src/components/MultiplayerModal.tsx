import React, { useState } from 'react';
import { Check, Copy, Users, X } from 'lucide-react';
import type { RoomSnapshot } from '../game/types';

interface MultiplayerModalProps {
  room: RoomSnapshot | null;
  callsign: string;
  error: string | null;
  busy: boolean;
  onCallsignChange: (name: string) => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLaunch: () => void;
  onLeave: () => void;
  onClose: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  room,
  callsign,
  error,
  busy,
  onCallsignChange,
  onCreateRoom,
  onJoinRoom,
  onLaunch,
  onLeave,
  onClose,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const isHost = Boolean(room && room.hostId === room.youId);

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  return (
    <div data-gamepad-scope="multiplayer" className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 px-5">
      <div className="w-full max-w-md border border-zinc-800 bg-[#07080b] p-8 text-zinc-200">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-mono-tech text-zinc-500 tracking-[0.2em]">
              USV-09 · CO-OP
            </p>
            <h2 className="mt-1 font-display text-4xl font-semibold tracking-wider text-zinc-100">
              {room ? 'Deck Lobby' : 'Multiplayer'}
            </h2>
          </div>
          <button
            type="button"
            onClick={room ? onLeave : onClose}
            className="text-zinc-500 hover:text-zinc-200 transition-colors p-1 cursor-pointer"
            aria-label={room ? 'Leave room' : 'Close multiplayer menu'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!room ? (
          <div className="mt-6 space-y-6">
            <div>
              <label
                htmlFor="mp-callsign"
                className="block text-xs font-mono-tech text-zinc-400 mb-2"
              >
                Your callsign
              </label>
              <input
                id="mp-callsign"
                type="text"
                maxLength={18}
                value={callsign}
                onChange={(e) => onCallsignChange(e.target.value)}
                placeholder="Crew"
                className="w-full bg-[#0d1016] border border-zinc-800 focus:border-zinc-500 outline-none px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600"
              />
            </div>

            <div className="border-t border-zinc-800/80 pt-5 space-y-4">
              <button
                type="button"
                disabled={busy}
                onClick={onCreateRoom}
                className="w-full bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 text-sm font-semibold py-3 transition-colors cursor-pointer"
              >
                {busy ? 'Connecting…' : 'Create room'}
              </button>

              <div className="flex items-center gap-3 text-xs text-zinc-600 font-mono-tech">
                <div className="flex-1 h-px bg-zinc-800/80" />
                <span>OR</span>
                <div className="flex-1 h-px bg-zinc-800/80" />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (joinCode.trim().length >= 4) {
                    onJoinRoom(joinCode.trim().toUpperCase());
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, ''))}
                  placeholder="ROOM CODE"
                  className="flex-1 min-w-0 bg-[#0d1016] border border-zinc-800 focus:border-zinc-500 outline-none px-3.5 py-2.5 text-sm font-mono-tech tracking-[0.22em] text-zinc-100 placeholder:text-zinc-600 uppercase"
                />
                <button
                  type="submit"
                  disabled={busy || joinCode.trim().length < 4}
                  className="border border-zinc-700 hover:border-zinc-400 disabled:opacity-40 text-zinc-100 text-sm font-medium px-5 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Join
                </button>
              </form>
            </div>

            {error && (
              <p className="text-xs text-red-400 leading-relaxed">
                {error}
              </p>
            )}

            <p className="text-xs text-zinc-500 leading-relaxed">
              Up to 6 players share one powerless ship, one 10-minute oxygen reserve, and five real crewmates to find. Your suit colors appear to teammates—and may be worn by a mimic.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="border border-zinc-800 bg-[#0b0e14] p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono-tech text-zinc-500 tracking-[0.18em]">
                  ROOM CODE
                </p>
                <p className="mt-1 font-mono-tech text-3xl font-medium tracking-[0.28em] text-zinc-100">
                  {room.code}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 border border-zinc-700 hover:border-zinc-400 text-zinc-200 text-xs font-mono-tech px-3 py-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-mono-tech text-zinc-500 mb-3">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  Crew ({room.players.length} / 6)
                </span>
                <span>{isHost ? 'You are host' : 'Waiting on host'}</span>
              </div>

              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {room.players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 border border-zinc-800/70 bg-[#0a0d12] px-3 py-2"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <svg width="24" height="28" viewBox="0 0 24 28" className="shrink-0">
                        <rect x="6" y="13" width="12" height="12" rx="2" fill={p.suit.bodyColor} />
                        <circle cx="12" cy="8" r="6" fill={p.suit.helmetColor} />
                        <rect x="8.2" y="6" width="7.6" height="4" rx="1.5" fill="#10151d" />
                        {p.suit.eyeDrawing ? (
                          <image
                            href={p.suit.eyeDrawing}
                            x="8.2"
                            y="6"
                            width="7.6"
                            height="4"
                            preserveAspectRatio="none"
                          />
                        ) : (
                          <>
                            <circle cx="10.4" cy="8" r="1.15" fill={p.suit.eyeColor} />
                            <circle cx="13.6" cy="8" r="1.15" fill={p.suit.eyeColor} />
                          </>
                        )}
                      </svg>
                      <span className="text-sm text-zinc-100 truncate">
                        {p.name}
                        {p.id === room.youId ? ' (you)' : ''}
                      </span>
                    </div>
                    {p.isHost && (
                      <span className="text-[11px] font-mono-tech text-amber-200/80 shrink-0">
                        HOST
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {error && (
              <p className="text-xs text-red-400 leading-relaxed">
                {error}
              </p>
            )}

            <div className="flex items-center justify-between gap-4 pt-2 border-t border-zinc-800/80">
              <button
                type="button"
                onClick={onLeave}
                className="text-sm text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Leave room
              </button>
              {isHost ? (
                <button
                  type="button"
                  onClick={onLaunch}
                  className="bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-semibold px-7 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Launch Ship
                </button>
              ) : (
                <span className="text-xs font-mono-tech text-zinc-500">
                  Ready…
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
