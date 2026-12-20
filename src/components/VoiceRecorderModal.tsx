import React, { useEffect, useRef, useState } from 'react';
import { Mic, Play, RotateCcw, Square, Trash2, Upload } from 'lucide-react';
import type { VoiceRecording } from '../game/types';

interface VoiceRecorderModalProps {
  mode: 'death_prompt' | 'manage';
  recordings: VoiceRecording[];
  hasMicSupport: boolean;
  suggestedLabel?: string;
  deathLine?: string;
  deathCause?: 'caught' | 'oxygen';
  onSave: (recording: VoiceRecording) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onContinue: () => void;
}

export const VoiceRecorderModal: React.FC<VoiceRecorderModalProps> = ({
  mode,
  recordings,
  hasMicSupport,
  suggestedLabel,
  deathLine,
  deathCause = 'caught',
  onSave,
  onDelete,
  onContinue,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pendingBlob, setPendingBlob] = useState<Blob | null>(null);
  const [label, setLabel] = useState(
    suggestedLabel || (mode === 'death_prompt' ? 'Help… over here…' : 'Crew distress line'),
  );
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const streamRef = useRef<MediaStream | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const activeAudioElRef = useRef<HTMLAudioElement | null>(null);

  const stopPreviewPlayback = () => {
    try {
      activeSourceRef.current?.stop();
    } catch {
      // already stopped
    }
    activeSourceRef.current = null;
    if (activeAudioElRef.current) {
      activeAudioElRef.current.pause();
      activeAudioElRef.current = null;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      stopPreviewPlayback();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setErrorMsg(null);
    if (!hasMicSupport) {
      setErrorMsg('Microphone recording is unavailable in this browser. Upload an audio clip instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedType =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t))
          : undefined;
      const mr = supportedType
        ? new MediaRecorder(stream, { mimeType: supportedType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = mr;

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const mimeType = mr.mimeType || supportedType || chunksRef.current[0]?.type || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        stream.getTracks().forEach((t) => t.stop());
        if (blob.size === 0) {
          setErrorMsg('No audio was captured. Speak closer to your microphone or upload a clip.');
          return;
        }
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        setPreviewUrl(URL.createObjectURL(blob));
        setPendingBlob(blob);
      };

      startTimeRef.current = Date.now();
      setElapsedMs(0);
      mr.start(100);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        const diff = Date.now() - startTimeRef.current;
        setElapsedMs(diff);
        if (diff >= 6500) {
          stopRecording();
        }
      }, 60);
    } catch {
      setErrorMsg('Microphone access was denied. You can upload a short clip or continue without recording.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size === 0) {
      setErrorMsg('That audio file appears to be empty.');
      return;
    }
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    setPreviewUrl(URL.createObjectURL(file));
    setPendingBlob(file);
    setLabel(file.name.replace(/\.[^/.]+$/, '').slice(0, 32));
    setErrorMsg(null);
  };

  const handleSave = async () => {
    if (!pendingBlob) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const data = await pendingBlob.arrayBuffer();
      if (!data || data.byteLength === 0) {
        setErrorMsg('That clip is empty and could not be saved.');
        return;
      }
      const mimeType = pendingBlob.type || 'audio/webm';
      const rec: VoiceRecording = {
        id: `voice_${Date.now()}`,
        label: label.trim() || 'Recorded echo',
        blob: new Blob([data.slice(0)], { type: mimeType }),
        data: data.slice(0),
        mimeType,
        createdAt: Date.now(),
        durationMs: Math.max(500, elapsedMs || 2000),
        source: mode === 'death_prompt' ? 'player_death' : 'custom_crew',
      };
      await onSave(rec);
      setPendingBlob(null);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      setPreviewUrl(null);
      if (mode === 'death_prompt') {
        onContinue();
      }
    } catch {
      setErrorMsg('Could not save that clip. Try recording again or uploading an MP3/WAV file.');
    } finally {
      setSaving(false);
    }
  };

  const playStored = async (rec: VoiceRecording) => {
    setErrorMsg(null);
    if (playingId === rec.id) {
      stopPreviewPlayback();
      return;
    }
    stopPreviewPlayback();

    let rawBytes: ArrayBuffer | null = null;
    if (rec.data && rec.data.byteLength > 0) {
      rawBytes = rec.data.slice(0);
    } else if (rec.blob && rec.blob.size > 0) {
      try {
        rawBytes = await rec.blob.arrayBuffer();
      } catch {
        rawBytes = null;
      }
    }

    if (!rawBytes || rawBytes.byteLength === 0) {
      setErrorMsg(`“${rec.label}” has no saved audio data — please delete and re-record or re-upload it.`);
      return;
    }

    // 1. Primary path: Web Audio API (most reliable across iframes & codecs)
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.connect(ctx.destination);
      activeSourceRef.current = src;
      setPlayingId(rec.id);
      src.onended = () => {
        if (activeSourceRef.current === src) {
          activeSourceRef.current = null;
          setPlayingId(null);
        }
      };
      src.start(0);
      return;
    } catch {
      // Fall through to HTMLAudioElement fallback
    }

    // 2. Fallback path: HTMLAudioElement with rebuilt Blob MIME type
    try {
      const blob = new Blob([rawBytes.slice(0)], { type: rec.mimeType || 'audio/webm' });
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      activeAudioElRef.current = a;
      setPlayingId(rec.id);
      a.onended = () => {
        URL.revokeObjectURL(url);
        if (activeAudioElRef.current === a) activeAudioElRef.current = null;
        setPlayingId(null);
      };
      a.onerror = () => {
        URL.revokeObjectURL(url);
        if (activeAudioElRef.current === a) activeAudioElRef.current = null;
        setPlayingId(null);
        setErrorMsg(`This browser couldn't play “${rec.label}”. Try uploading an MP3 or WAV clip.`);
      };
      await a.play();
    } catch {
      setPlayingId(null);
      setErrorMsg(`Could not play “${rec.label}”. Try re-recording or uploading an MP3/WAV clip.`);
    }
  };

  return (
    <div data-gamepad-scope="voice" className="fixed inset-0 z-40 flex items-center justify-center bg-black/88 px-6">
      <div className="w-full max-w-lg border border-zinc-800/90 bg-[#08090c] p-8 text-zinc-200 shadow-2xl">
        <div className="mb-6">
          <p className="text-xs font-mono-tech text-red-400/90 mb-2">
            {mode === 'death_prompt'
              ? deathCause === 'oxygen'
                ? 'Oxygen depleted'
                : 'It wears your voice now'
              : 'Recorded Voice Lines'}
          </p>
          <h2 className="font-display text-4xl font-semibold tracking-tight text-zinc-100 leading-none">
            {mode === 'death_prompt' ? 'Record a voice line' : 'Your echoes aboard the ship'}
          </h2>
          {mode === 'death_prompt' && deathLine && (
            <p className="mt-3 text-sm italic text-red-200/85">
              “{deathLine}”
            </p>
          )}
          <p className="mt-3 text-sm text-zinc-400 leading-relaxed">
            {mode === 'death_prompt'
              ? 'Speak a short plea for help — up to 6 seconds. On every run after this, the mimics will lure you through the dark using your own voice.'
              : 'Record or upload short clips. Mimics play these back spatially from the darkness on future runs.'}
          </p>
        </div>

        <div className="space-y-4 border-t border-zinc-800/80 pt-5">
          <div>
            <label htmlFor="voice-label" className="block text-xs text-zinc-400 mb-1.5">
              Caption label
            </label>
            <input
              id="voice-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={40}
              className="w-full bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500/70"
              placeholder="Help… over here…"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isRecording ? (
              <button
                type="button"
                onClick={startRecording}
                className="inline-flex items-center gap-2 bg-red-700 hover:bg-red-600 text-white text-sm font-medium px-5 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Mic className="w-4 h-4" />
                <span>{pendingBlob ? 'Record again' : 'Start recording'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-medium px-5 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="font-mono-tech">Stop ({(elapsedMs / 1000).toFixed(1)}s)</span>
              </button>
            )}

            <label
              tabIndex={0}
              data-gamepad-item="true"
              className="inline-flex items-center gap-2 border border-zinc-700 hover:border-zinc-500 text-zinc-300 text-sm px-4 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4" />
              <span>Upload clip</span>
              <input type="file" data-gamepad-ignore="true" accept="audio/*" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          {errorMsg && (
            <p className="text-xs text-red-400">{errorMsg}</p>
          )}

          {previewUrl && (
            <div className="border border-zinc-800 bg-zinc-950/90 p-3 flex items-center justify-between gap-3">
              <audio src={previewUrl} controls className="h-8 flex-1 min-w-0" />
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                  setPendingBlob(null);
                }}
                className="text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Discard</span>
              </button>
            </div>
          )}

          {recordings.length > 0 && mode === 'manage' && (
            <div className="space-y-2 pt-2 max-h-40 overflow-y-auto">
              {recordings.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between border border-zinc-800/80 px-3 py-2 text-xs"
                >
                  <span className="text-zinc-300 truncate">{rec.label}</span>
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => playStored(rec)}
                      className={`${playingId === rec.id ? 'text-red-400' : 'text-zinc-400 hover:text-zinc-100'} cursor-pointer`}
                      aria-label={playingId === rec.id ? `Stop ${rec.label}` : `Play ${rec.label}`}
                    >
                      {playingId === rec.id ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(rec.id)}
                      className="text-zinc-500 hover:text-red-400 cursor-pointer"
                      aria-label={`Delete ${rec.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-7 flex items-center justify-between gap-4 border-t border-zinc-800/80 pt-5">
          <button
            type="button"
            onClick={onContinue}
            className="text-sm text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {mode === 'death_prompt' ? 'Skip & wake again' : 'Back'}
          </button>

          {pendingBlob && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 text-sm font-semibold px-6 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving…' : mode === 'death_prompt' ? 'Save & enter again' : 'Save voice line'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
