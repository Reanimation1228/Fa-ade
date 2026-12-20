import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { MobileControls } from './components/MobileControls';
import { MultiplayerModal } from './components/MultiplayerModal';
import { SuitCustomizer } from './components/SuitCustomizer';
import { VoiceRecorderModal } from './components/VoiceRecorderModal';
import { FacadeGameEngine } from './game/engine';
import { GamepadUiNavigator, getGamepadGlyphs } from './game/gamepad';
import { FacadeNetClient } from './game/netClient';
import {
  BODY_SWATCHES,
  EYE_SWATCHES,
  HELMET_SWATCHES,
  type ChatMessage,
  type HudSnapshot,
  type PlayerEmote,
  type RoomSnapshot,
  type SuitAppearance,
  type VoiceRecording,
} from './game/types';
import {
  deleteVoiceRecording,
  loadAllVoiceRecordings,
  saveVoiceRecording,
} from './game/voiceStore';

const SUIT_STORAGE_KEY = 'facade_player_suit_v1';
const CALLSIGN_STORAGE_KEY = 'facade_player_callsign_v1';
const FOV_STORAGE_KEY = 'facade_fov_v1';
const SENS_STORAGE_KEY = 'facade_sensitivity_v1';

function loadSavedFov(): number {
  try {
    const raw = localStorage.getItem(FOV_STORAGE_KEY);
    if (raw) {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.max(50, Math.min(105, Math.round(n)));
    }
  } catch {
    // ignore storage errors
  }
  return 62;
}

function loadSavedSensitivity(): number {
  try {
    const raw = localStorage.getItem(SENS_STORAGE_KEY);
    if (raw) {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.max(0.25, Math.min(2.5, Math.round(n * 20) / 20));
    }
  } catch {
    // ignore storage errors
  }
  return 1.0;
}

function loadSavedSuit(): SuitAppearance {
  try {
    const raw = localStorage.getItem(SUIT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SuitAppearance>;
      if (parsed.helmetColor && parsed.bodyColor && parsed.eyeColor) {
        return {
          helmetColor: parsed.helmetColor,
          bodyColor: parsed.bodyColor,
          eyeColor: parsed.eyeColor,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    helmetColor: HELMET_SWATCHES[0],
    bodyColor: BODY_SWATCHES[0],
    eyeColor: EYE_SWATCHES[0],
  };
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  rescuedCount: 0,
  totalCrew: 5,
  interactPrompt: null,
  caption: null,
  captionSource: null,
  rescueFlashText: null,
  pointerLocked: false,
  trackerUp: false,
  flashlightOn: true,
  batteryLevel: 1,
  staminaLow: false,
  chaseIntensity: 0,
  tearProgress: 0,
  deathSubtitle: false,
  deathCause: 'caught',
  deathLineText: '',
  deathLineError: null,
  deathPromptSuggestion: 'Help… over here…',
  oxygenRemaining: 600,
  oxygenTotal: 600,
  recordedCount: 0,
  hasMicSupport: true,
  sectorName: 'Central Atrium',
  showControlsHint: false,
  muted: false,
  runNumber: 1,
  revealCount: 0,
  mpRoomCode: null,
  mpPlayersAlive: 1,
  mpPlayersTotal: 1,
  mpIsHost: false,
  mpEndReason: null,
  mpNearbyTag: null,
  mpMicEnabled: false,
  mpMicSpeaking: false,
  mpActiveEmote: null,
  chatOpen: false,
  playerName: 'Captain',
  introCaption: null,
  introSub: null,
  introProgress: 0,
  godMode: false,
  allLightsOn: false,
  gamepadConnected: false,
  gamepadStyle: null,
};

function loadSavedCallsign(): string {
  try {
    return localStorage.getItem(CALLSIGN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function formatOxygen(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FacadeGameEngine | null>(null);
  const netRef = useRef<FacadeNetClient | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [recordings, setRecordings] = useState<VoiceRecording[]>([]);
  const [manageVoicesOpen, setManageVoicesOpen] = useState(false);
  const [suitOpen, setSuitOpen] = useState(false);
  const [mpOpen, setMpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cheatsOpen, setCheatsOpen] = useState(false);
  const [cheatsUnlocked, setCheatsUnlocked] = useState(false);
  const [cheatCodeInput, setCheatCodeInput] = useState('');
  const [cheatCodeError, setCheatCodeError] = useState<string | null>(null);
  const [mpRoom, setMpRoom] = useState<RoomSnapshot | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpBusy, setMpBusy] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatNowTick, setChatNowTick] = useState(() => Date.now());
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const [callsign, setCallsign] = useState<string>(() => loadSavedCallsign());
  const [playerSuit, setPlayerSuit] = useState<SuitAppearance>(() => loadSavedSuit());
  const [fov, setFov] = useState<number>(() => loadSavedFov());
  const [sensitivity, setSensitivity] = useState<number>(() => loadSavedSensitivity());
  const [touchMode, setTouchMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0
    );
  });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const engine = new FacadeGameEngine(mount, (snapshot) => {
      setHud(snapshot);
    });
    engine.setPlayerSuit(playerSuit);
    engine.setPlayerName(callsign || 'Captain');
    engine.setFov(fov);
    engine.setLookSensitivity(sensitivity);
    engineRef.current = engine;

    const net = new FacadeNetClient((ev) => {
      if (ev.type === 'connected') {
        setMpBusy(false);
      } else if (ev.type === 'disconnected') {
        setMpBusy(false);
      } else if (ev.type === 'error') {
        setMpBusy(false);
        setMpError(ev.message);
      } else if (ev.type === 'room_left') {
        setMpRoom(null);
        setMpError(null);
        setMpBusy(false);
        setChatMessages([]);
      } else if (ev.type === 'room_state') {
        setMpBusy(false);
        setMpError(null);
        setMpRoom(ev.room);
        if (ev.room.phase === 'playing') {
          setMpOpen(false);
          setChatMessages([]);
          engineRef.current?.enterMultiplayerMatch(ev.room);
        } else if (ev.room.phase === 'lobby') {
          engineRef.current?.leaveMultiplayer();
          setMpOpen(true);
        }
      } else if (ev.type === 'player_joined') {
        setMpRoom((prev) => {
          if (!prev || prev.players.some((p) => p.id === ev.player.id)) return prev;
          return { ...prev, players: [...prev.players, ev.player] };
        });
        engineRef.current?.applyRemotePlayerJoined(ev.player);
      } else if (ev.type === 'player_left') {
        setMpRoom((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            hostId: ev.hostId,
            players: prev.players
              .filter((p) => p.id !== ev.playerId)
              .map((p) => ({ ...p, isHost: p.id === ev.hostId })),
          };
        });
        engineRef.current?.applyRemotePlayerLeft(ev.playerId, ev.hostId);
      } else if (ev.type === 'player_moved') {
        engineRef.current?.applyRemotePlayerMove(
          ev.playerId,
          ev.x,
          ev.z,
          ev.yaw,
          ev.speed,
          ev.flashlightOn,
          Boolean(ev.trackerUp),
        );
      } else if (ev.type === 'chat_message') {
        setChatNowTick(Date.now());
        setChatMessages((prev) => [
          ...prev.slice(-14),
          {
            id: ev.id,
            senderId: ev.senderId,
            senderName: ev.senderName,
            text: ev.text,
            timestamp: Date.now(),
          },
        ]);
      } else if (ev.type === 'player_emote') {
        engineRef.current?.applyRemotePlayerEmote(ev.playerId, ev.emote);
        const label =
          ev.emote === 'wave'
            ? 'waves'
            : ev.emote === 'point'
              ? 'points ahead'
              : ev.emote === 'follow'
                ? 'signals to follow'
                : 'signals quiet';
        setChatNowTick(Date.now());
        setChatMessages((prev) => [
          ...prev.slice(-14),
          {
            id: `${Date.now()}_${ev.playerId}_${ev.emote}`,
            senderId: ev.playerId,
            senderName: ev.senderName,
            text: label,
            timestamp: Date.now(),
            isSystem: true,
          },
        ]);
      } else if (ev.type === 'player_mic_state') {
        engineRef.current?.applyRemotePlayerMicState(ev.playerId, ev.active);
      } else if (ev.type === 'voice_chunk') {
        engineRef.current?.applyRemoteVoiceChunk(ev.playerId, ev.data, ev.sampleRate);
      } else if (ev.type === 'crew_rescued') {
        engineRef.current?.applyRemoteCrewRescued(ev.crewIndex, ev.rescuedIds, ev.byName);
      } else if (ev.type === 'battery_picked') {
        engineRef.current?.applyRemoteBatteryPicked(ev.batteryIndex, ev.collectedBatteryIds);
      } else if (ev.type === 'mimic_revealed') {
        engineRef.current?.applyRemoteMimicRevealed(ev.mimicIndex, ev.chasingPlayerId);
      } else if (ev.type === 'mimic_synced') {
        engineRef.current?.applyRemoteMimicSynced(ev.mimicIndex, ev.x, ev.z, ev.yaw, ev.speed, ev.chasing, ev.revealed);
      } else if (ev.type === 'player_caught') {
        engineRef.current?.applyRemotePlayerCaught(ev.playerId, ev.name);
      } else if (ev.type === 'oxygen_tick') {
        engineRef.current?.applyRemoteOxygenTick(ev.oxygenRemaining);
      } else if (ev.type === 'match_ended') {
        engineRef.current?.applyRemoteMatchEnded(ev.endReason);
      }
    });
    netRef.current = net;

    engine.setMultiplayerHandler((action) => {
      if (action.type === 'player_move') {
        net.sendMove(action.x, action.z, action.yaw, action.speed, action.flashlightOn, action.trackerUp);
      } else if (action.type === 'rescue') {
        net.sendRescue(action.crewIndex);
      } else if (action.type === 'pickup') {
        net.sendPickup(action.batteryIndex);
      } else if (action.type === 'mimic_reveal') {
        net.sendMimicReveal(action.mimicIndex);
      } else if (action.type === 'mimic_sync') {
        net.sendMimicSync(action.mimicIndex, action.x, action.z, action.yaw, action.speed, action.chasing, action.revealed);
      } else if (action.type === 'caught') {
        net.sendCaught();
      }
    });

    engine.setMultiplayerCommsHandlers({
      onVoiceChunk: (data, sampleRate) => net.sendVoiceChunk(data, sampleRate),
      onMicState: (active) => net.sendMicState(active),
      onEmote: (emote) => net.sendEmote(emote),
    });

    loadAllVoiceRecordings()
      .then((list) => {
        setRecordings(list);
        engine.setVoiceRecordings(list);
      })
      .catch(() => {});

    return () => {
      net.dispose();
      netRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const uiStateRef = useRef({
    phase: INITIAL_HUD.phase,
    chatOpen: false,
    cheatsOpen: false,
    suitOpen: false,
    mpOpen: false,
    manageVoicesOpen: false,
    settingsOpen: false,
    hasMpRoom: false,
  });
  const prevUiPauseStateRef = useRef({ phase: INITIAL_HUD.phase, chatOpen: false });
  const gamepadNavRef = useRef<GamepadUiNavigator | null>(null);

  useEffect(() => {
    uiStateRef.current = {
      phase: hud.phase,
      chatOpen: hud.chatOpen,
      cheatsOpen,
      suitOpen,
      mpOpen,
      manageVoicesOpen,
      settingsOpen,
      hasMpRoom: Boolean(mpRoom),
    };

    const prev = prevUiPauseStateRef.current;
    if (
      (hud.phase === 'paused' && prev.phase !== 'paused') ||
      (hud.chatOpen && !prev.chatOpen)
    ) {
      gamepadNavRef.current?.suppressFor(260);
    }
    prevUiPauseStateRef.current = { phase: hud.phase, chatOpen: hud.chatOpen };
  }, [hud.phase, hud.chatOpen, cheatsOpen, suitOpen, mpOpen, manageVoicesOpen, settingsOpen, mpRoom]);

  useEffect(() => {
    const nav = new GamepadUiNavigator({
      isUiActive: () => {
        const s = uiStateRef.current;
        return (
          s.cheatsOpen ||
          s.suitOpen ||
          s.mpOpen ||
          s.manageVoicesOpen ||
          s.settingsOpen ||
          s.chatOpen ||
          s.phase === 'title' ||
          s.phase === 'paused' ||
          s.phase === 'escaped' ||
          s.phase === 'mp_lost' ||
          s.phase === 'mp_waiting' ||
          s.phase === 'record_prompt'
        );
      },
      onBack: () => {
        const s = uiStateRef.current;
        if (s.cheatsOpen) {
          setCheatsOpen(false);
          return;
        }
        if (s.settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (s.suitOpen) {
          setSuitOpen(false);
          return;
        }
        if (s.mpOpen) {
          if (s.hasMpRoom) {
            netRef.current?.leaveRoom();
            setMpRoom(null);
            setMpOpen(false);
            setChatMessages([]);
            setChatDraft('');
            engineRef.current?.leaveMultiplayer();
          } else {
            setMpOpen(false);
          }
          return;
        }
        if (s.manageVoicesOpen) {
          setManageVoicesOpen(false);
          return;
        }
        if (s.chatOpen) {
          setChatDraft('');
          engineRef.current?.setChatOpen(false);
          return;
        }
        if (s.phase === 'paused') {
          engineRef.current?.resumeGame();
        }
      },
      onStart: () => {
        const s = uiStateRef.current;
        if (s.cheatsOpen) {
          setCheatsOpen(false);
          return;
        }
        if (s.phase === 'paused') {
          engineRef.current?.resumeGame();
          return;
        }
        if (
          s.phase === 'title' &&
          !s.suitOpen &&
          !s.mpOpen &&
          !s.manageVoicesOpen
        ) {
          engineRef.current?.startGame(false);
        }
      },
    });
    gamepadNavRef.current = nav;
    return () => {
      nav.dispose();
      gamepadNavRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (hud.chatOpen) {
      window.setTimeout(() => chatInputRef.current?.focus(), 10);
    }
  }, [hud.chatOpen]);

  useEffect(() => {
    if (chatMessages.length === 0) return;
    const timer = window.setInterval(() => {
      setChatNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [chatMessages.length]);

  const handleCheatCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cheatCodeInput.trim().toUpperCase() === 'F4C4D3') {
      setCheatsUnlocked(true);
      setCheatCodeError(null);
      setCheatCodeInput('');
    } else {
      setCheatCodeError('Invalid code');
    }
  };

  const handleSaveRecording = async (rec: VoiceRecording) => {
    await saveVoiceRecording(rec);
    const updated = await loadAllVoiceRecordings();
    setRecordings(updated);
    engineRef.current?.setVoiceRecordings(updated);
  };

  const handleDeleteRecording = async (id: string) => {
    await deleteVoiceRecording(id);
    const updated = await loadAllVoiceRecordings();
    setRecordings(updated);
    engineRef.current?.setVoiceRecordings(updated);
  };

  const handleSuitChange = (next: SuitAppearance) => {
    setPlayerSuit(next);
    engineRef.current?.setPlayerSuit(next);
    netRef.current?.updateSuit(next);
    try {
      localStorage.setItem(SUIT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleCallsignChange = (next: string) => {
    setCallsign(next);
    engineRef.current?.setPlayerName(next || 'Captain');
    try {
      localStorage.setItem(CALLSIGN_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleFovChange = (next: number) => {
    const clamped = Math.max(50, Math.min(105, Math.round(next)));
    setFov(clamped);
    engineRef.current?.setFov(clamped);
    try {
      localStorage.setItem(FOV_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  };

  const handleSensitivityChange = (next: number) => {
    const clamped = Math.max(0.25, Math.min(2.5, Math.round(next * 20) / 20));
    setSensitivity(clamped);
    engineRef.current?.setLookSensitivity(clamped);
    try {
      localStorage.setItem(SENS_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  };

  const handleCreateRoom = () => {
    setMpError(null);
    setMpBusy(true);
    netRef.current?.createRoom(callsign.trim() || 'Crew', playerSuit);
  };

  const handleJoinRoom = (code: string) => {
    setMpError(null);
    setMpBusy(true);
    netRef.current?.joinRoom(code, callsign.trim() || 'Crew', playerSuit);
  };

  const handleLeaveRoom = () => {
    netRef.current?.leaveRoom();
    setMpRoom(null);
    setMpOpen(false);
    setChatMessages([]);
    setChatDraft('');
    engineRef.current?.leaveMultiplayer();
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = chatDraft.trim().slice(0, 140);
    if (cleaned) {
      netRef.current?.sendChat(cleaned);
    }
    setChatDraft('');
    engineRef.current?.setChatOpen(false);
  };

  const handleEmoteClick = (emote: PlayerEmote) => {
    engineRef.current?.triggerEmote(emote);
  };

  const handleQuickChat = (text: string) => {
    netRef.current?.sendChat(text);
    setChatDraft('');
    engineRef.current?.setChatOpen(false);
  };

  const glyphs = getGamepadGlyphs(hud.gamepadStyle);
  const isPlayActive = hud.phase === 'playing' || hud.phase === 'chase';
  const hypoxiaFactor =
    isPlayActive && hud.oxygenRemaining <= 90
      ? Math.max(0, 1 - hud.oxygenRemaining / 90)
      : 0;
  const vignetteStrength = Math.min(
    0.98,
    0.72 + hud.chaseIntensity * 0.24 + hypoxiaFactor * 0.26,
  );
  const redEdgeOpacity =
    hud.phase === 'death_cutscene'
      ? hud.deathCause === 'oxygen'
        ? 0.25 + hud.tearProgress * 0.35
        : 0.35 + hud.tearProgress * 0.6
      : Math.max(hud.chaseIntensity * 0.48, hypoxiaFactor * 0.28);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#010102] text-zinc-100 select-none">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Tighter Claustrophobic Darkness Vignette (No HUD bars) */}
      <div
        className="pointer-events-none fixed inset-0 z-10"
        style={{
          background: `radial-gradient(ellipse at center, transparent 22%, rgba(1, 1, 2, ${vignetteStrength}) 78%, rgba(0, 0, 0, 0.98) 100%)`,
        }}
      />

      {redEdgeOpacity > 0.02 && (
        <div
          className="pointer-events-none fixed inset-0 z-10 transition-opacity duration-150"
          style={{
            background: `radial-gradient(ellipse at center, transparent ${
              hud.phase === 'death_cutscene' ? 18 : 48
            }%, rgba(128, 12, 16, ${redEdgeOpacity}) 100%)`,
          }}
        />
      )}

      {/* Visceral Skin-Tear Slash Vignette during Death Cutscene */}
      {hud.phase === 'death_cutscene' && hud.tearProgress > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-20"
          style={{
            opacity: hud.tearProgress,
            background: `linear-gradient(112deg, rgba(24,0,2,${hud.tearProgress * 0.96}) 0%, rgba(130,10,14,${hud.tearProgress * 0.72}) 18%, transparent 34%, transparent 66%, rgba(120,8,12,${hud.tearProgress * 0.75}) 82%, rgba(20,0,2,${hud.tearProgress * 0.98}) 100%)`,
          }}
        />
      )}

      {/* Ultra-Subtle Static Analog Film Grain (zero compositor cost over WebGL) */}
      <div
        className="pointer-events-none fixed inset-0 z-10 opacity-[0.04]"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.55) 0.5px, transparent 0.5px)',
          backgroundSize: '4px 4px',
        }}
      />

      {/* Minimal Center Dot ONLY when interacting */}
      {isPlayActive && hud.interactPrompt && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-amber-100/90" />
          <p className="mt-5 text-xs font-mono-tech tracking-wider text-zinc-100/95 border border-zinc-700/80 bg-black/75 px-3 py-1.5">
            {hud.interactPrompt}
          </p>
        </div>
      )}

      {/* Subtle Nearby Teammate Name Tag + Mic/Emote status (only when close & in line of sight) */}
      {isPlayActive && hud.mpNearbyTag && (
        <div
          className="pointer-events-none fixed z-20 -translate-x-1/2 -translate-y-full text-center drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)]"
          style={{ left: `${hud.mpNearbyTag.x}%`, top: `${hud.mpNearbyTag.y}%` }}
        >
          <div className="text-[11px] font-mono-tech tracking-wider text-zinc-200/85">
            {hud.mpNearbyTag.name}
          </div>
          {hud.mpNearbyTag.badge && (
            <div className="mt-0.5 text-[10px] font-mono-tech tracking-wide text-emerald-300/90">
              {hud.mpNearbyTag.badge}
            </div>
          )}
        </div>
      )}

      {/* Multiplayer Mic, Emotes & Chat HUD (positioned top-left, completely clear of MobileControls) */}
      {hud.mpRoomCode && (isPlayActive || hud.phase === 'mp_waiting') && (
        <div className="fixed top-4 left-4 z-30 flex flex-col items-start gap-2 max-w-[calc(100vw-5.5rem)] pointer-events-none">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 bg-black/70 border border-zinc-800/90 px-2 py-1.5 text-[11px] font-mono-tech text-zinc-300">
            <button
              type="button"
              onClick={() => engineRef.current?.toggleLiveMic()}
              title={`Toggle spatial mic (${hud.gamepadConnected ? glyphs.mic : 'V'})`}
              className={`inline-flex items-center gap-1 px-2 py-1 border cursor-pointer transition-colors ${
                hud.mpMicEnabled
                  ? hud.mpMicSpeaking
                    ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                    : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-700/80 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {hud.mpMicEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              <span>{hud.gamepadConnected ? glyphs.mic : 'V'}</span>
            </button>

            <button
              type="button"
              onClick={() => engineRef.current?.setChatOpen(!hud.chatOpen)}
              title={`Chat (${hud.gamepadConnected ? glyphs.chat : 'T'})`}
              className={`inline-flex items-center gap-1 px-2 py-1 border cursor-pointer transition-colors ${
                hud.chatOpen
                  ? 'border-zinc-300 bg-zinc-200 text-zinc-950'
                  : 'border-zinc-700/80 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{hud.gamepadConnected ? glyphs.chat : 'T'}</span>
            </button>

            {isPlayActive && (
              <div className="flex flex-wrap items-center gap-1 border-l border-zinc-800 pl-1.5">
                {(
                  [
                    { id: 'wave', key: '1', pad: '↑', label: 'Wave' },
                    { id: 'point', key: '2', pad: '→', label: 'Point' },
                    { id: 'follow', key: '3', pad: '↓', label: 'Come' },
                    { id: 'shush', key: '4', pad: '←', label: 'Quiet' },
                  ] as const
                ).map((em) => (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => handleEmoteClick(em.id)}
                    className={`px-1.5 py-1 border cursor-pointer transition-colors ${
                      hud.mpActiveEmote === em.id
                        ? 'border-amber-300/70 bg-amber-300/15 text-amber-100'
                        : 'border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600'
                    }`}
                  >
                    {hud.gamepadConnected ? em.pad : em.key} {em.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="w-72 max-w-[75vw] space-y-1.5">
            {chatMessages
              .filter((m) => hud.chatOpen || chatNowTick - m.timestamp < 9500)
              .slice(-5)
              .map((m) => (
                <div
                  key={m.id}
                  className="bg-black/70 border border-zinc-800/80 px-2.5 py-1 text-xs leading-snug text-zinc-200/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]"
                >
                  <span className="font-mono-tech text-zinc-400 mr-1.5">{m.senderName}:</span>
                  <span className={m.isSystem ? 'italic text-zinc-400' : 'text-zinc-100 break-words'}>
                    {m.text}
                  </span>
                </div>
              ))}

            {hud.chatOpen && (
              <div data-gamepad-scope="chat" className="pointer-events-auto space-y-1.5 pt-1">
                <div className="flex flex-wrap gap-1">
                  {['Over here', 'Follow me', "It's a mimic!", 'Quiet'].map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() => handleQuickChat(phrase)}
                      className="px-2 py-0.5 text-[10px] font-mono-tech border border-zinc-700 bg-black/80 hover:border-zinc-400 text-zinc-300 cursor-pointer"
                    >
                      {phrase}
                    </button>
                  ))}
                </div>
                <form onSubmit={handleChatSubmit} className="flex items-center gap-1.5">
                  <input
                    ref={chatInputRef}
                    type="text"
                    maxLength={140}
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setChatDraft('');
                        engineRef.current?.setChatOpen(false);
                      }
                    }}
                    placeholder="Type message… (Enter send, Esc close)"
                    className="flex-1 bg-black/85 border border-zinc-600 focus:border-zinc-300 outline-none px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
                  />
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subtle Fleeting Crew Found / Cell Loaded Pulse */}
      {isPlayActive && hud.rescueFlashText && (
        <div className="pointer-events-none fixed inset-x-0 top-1/4 z-20 flex justify-center">
          <span className="font-display text-4xl font-semibold tracking-[0.22em] text-zinc-100/85 drop-shadow-[0_2px_18px_rgba(0,0,0,0.95)]">
            {hud.rescueFlashText}
          </span>
        </div>
      )}

      {/* Spatial Voice Whisper Caption */}
      {(isPlayActive || hud.phase === 'reveal_cutscene') && hud.caption && (
        <div
          className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-6 ${
            touchMode ? 'bottom-36 sm:bottom-14' : 'bottom-14'
          }`}
        >
          <p
            className={`max-w-xl text-center text-sm md:text-base tracking-wide drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] ${
              hud.captionSource === 'alien'
                ? 'font-display text-3xl tracking-[0.28em] text-red-400'
                : 'text-amber-100/85'
            }`}
          >
            {hud.caption}
          </p>
        </div>
      )}

      {/* Quiet Fading Controls Hint (only first 7s of run, then vanishes completely) */}
      {isPlayActive && hud.showControlsHint && !hud.caption && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center px-6">
          <p className="text-xs font-mono-tech text-zinc-400/75 tracking-wide text-center">
            {hud.gamepadConnected
              ? hud.mpRoomCode
                ? `LS move · RS look · ${glyphs.sprint} run · ${glyphs.flashlight} light · ${glyphs.tracker} tracker · ${glyphs.interact} interact · ${glyphs.mic} mic · D-Pad emote`
                : `LS move · RS look · ${glyphs.sprint} run · ${glyphs.flashlight} light · ${glyphs.tracker} tracker · ${glyphs.interact} interact · ${glyphs.pause} pause`
              : hud.mpRoomCode
                ? 'WASD move · F light · Q tracker · E interact · V mic · T chat · 1-4 emote'
                : 'WASD move · Shift run · F light · Q tracker · E interact · Esc pause'}
          </p>
        </div>
      )}

      {/* Death Cutscene Dynamic AI Whisper Subtitle */}
      {hud.phase === 'death_cutscene' && hud.deathSubtitle && (
        <div className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center px-8 gap-3">
          <p className="font-display text-4xl md:text-6xl font-medium tracking-wide text-red-200/95 drop-shadow-[0_4px_24px_rgba(0,0,0,0.98)] text-center max-w-2xl">
            {hud.deathLineText
              ? `“${hud.deathLineText}”`
              : hud.deathLineError
                ? hud.deathCause === 'oxygen'
                  ? '“out of breath…”'
                  : '“you’re my next façade…”'
                : '…'}
          </p>
          {hud.deathLineError && (
            <p className="text-xs text-zinc-400/80 text-center max-w-md">
              {hud.deathLineError}
            </p>
          )}
        </div>
      )}

      {/* Multi-Touch Mobile Controls */}
      {isPlayActive && touchMode && (
        <MobileControls
          flashlightOn={hud.flashlightOn}
          trackerUp={hud.trackerUp}
          canInteract={Boolean(hud.interactPrompt)}
          onMove={(dx, dy) => engineRef.current?.setVirtualMove(dx, dy)}
          onLook={(dx, dy) => engineRef.current?.addLookDelta(dx, dy)}
          onSprint={(active) => engineRef.current?.setVirtualSprint(active)}
          onToggleFlashlight={() => engineRef.current?.toggleFlashlight()}
          onToggleTracker={() => engineRef.current?.toggleTracker()}
          onInteract={() => engineRef.current?.triggerInteract()}
          onPause={() => engineRef.current?.pauseGame()}
        />
      )}

      {/* Minimal Cinematic Intro / Victory Cutscene Overlay */}
      {(hud.phase === 'intro_cutscene' || hud.phase === 'victory_cutscene') && (
        <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between">
          <div className="h-[11vh] bg-gradient-to-b from-black via-black/95 to-black/80 flex items-center justify-end px-8">
            <button
              type="button"
              onClick={() =>
                hud.phase === 'victory_cutscene'
                  ? engineRef.current?.skipVictoryCutscene()
                  : engineRef.current?.skipIntro()
              }
              className="pointer-events-auto text-xs font-mono-tech tracking-[0.2em] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer uppercase"
            >
              Skip
            </button>
          </div>

          <div className="h-[13vh] bg-gradient-to-t from-black via-black/95 to-black/80 flex flex-col items-center justify-center px-6 text-center">
            <p
              className={`font-display text-2xl md:text-3xl tracking-[0.22em] text-zinc-100/95 uppercase transition-opacity duration-500 ${
                hud.introCaption ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {hud.introCaption || '\u00A0'}
            </p>
            <p
              className={`mt-1 text-[11px] font-mono-tech tracking-[0.18em] text-zinc-400/90 uppercase transition-opacity duration-500 ${
                hud.introSub ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {hud.introSub || '\u00A0'}
            </p>
          </div>
        </div>
      )}

      {/* Minimal Title Overlay (live dark atrium behind) */}
      {hud.phase === 'title' && !manageVoicesOpen && !suitOpen && !mpOpen && !settingsOpen && (
        <div className="fixed inset-0 z-30 flex flex-col justify-between p-10 md:p-16 bg-gradient-to-t from-black/75 via-black/20 to-black/55">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono-tech text-zinc-400 tracking-[0.22em]">
              USV-09
            </span>
            <button
              type="button"
              onClick={() => engineRef.current?.toggleMute()}
              className="text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer p-2"
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            >
              {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          <div className="max-w-xl">
            <h1 className="font-display text-7xl md:text-9xl font-bold tracking-[0.14em] text-zinc-100 leading-[0.88]">
              FAÇADE
            </h1>
            <p className="mt-5 text-sm md:text-base text-zinc-300/85 leading-relaxed max-w-md">
              Power is dead and ten minutes of oxygen remain. Five real crewmates are still roaming the decks—something else is calling out in their voices.
            </p>

            <div className="mt-7 max-w-xs">
              <label
                htmlFor="captain-name"
                className="block text-[11px] font-mono-tech text-zinc-400 tracking-[0.16em] mb-1.5 uppercase"
              >
                Captain name
              </label>
              <input
                id="captain-name"
                type="text"
                maxLength={18}
                value={callsign}
                onChange={(e) => handleCallsignChange(e.target.value)}
                placeholder="Captain"
                className="w-full bg-black/55 border-b border-zinc-600 focus:border-zinc-200 outline-none py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600 tracking-wide transition-colors"
              />
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-6">
              <button
                type="button"
                onClick={() => engineRef.current?.startGame(false)}
                className="bg-zinc-100 hover:bg-white active:scale-[0.98] text-zinc-950 text-sm font-semibold px-8 py-3 transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                Enter Ship
              </button>

              <button
                type="button"
                onClick={() => {
                  setMpError(null);
                  setMpOpen(true);
                  netRef.current?.connect();
                }}
                className="text-sm text-zinc-200 hover:text-white underline underline-offset-4 decoration-zinc-500 hover:decoration-zinc-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Multiplayer
              </button>

              <button
                type="button"
                onClick={() => setSuitOpen(true)}
                className="text-sm text-zinc-300/85 hover:text-zinc-100 underline underline-offset-4 decoration-zinc-600 hover:decoration-zinc-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Suit colors
              </button>

              <button
                type="button"
                onClick={() => setManageVoicesOpen(true)}
                className="text-sm text-zinc-300/85 hover:text-zinc-100 underline underline-offset-4 decoration-zinc-600 hover:decoration-zinc-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Voice lines{recordings.length > 0 ? ` (${recordings.length})` : ''}
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="text-sm text-zinc-300/85 hover:text-zinc-100 underline underline-offset-4 decoration-zinc-600 hover:decoration-zinc-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Settings
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>
              {hud.gamepadConnected ? 'Controller connected · D-Pad / Stick navigate' : 'Headphones recommended'}
            </span>
            <span className="font-mono-tech">
              {hud.gamepadConnected
                ? `LS · RS · ${glyphs.flashlight} · ${glyphs.tracker} · ${glyphs.interact}`
                : 'WASD · F · Q · E'}
            </span>
          </div>
        </div>
      )}

      {/* Minimal Pause Overlay */}
      {hud.phase === 'paused' && (
        <div data-gamepad-scope="pause" className="fixed inset-0 z-30 flex items-center justify-center bg-black/78 px-6">
          <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto border border-zinc-800 bg-[#07080b] p-8 text-zinc-200">
            <h2 className="font-display text-4xl font-semibold tracking-wider text-zinc-100">
              Paused
            </h2>
            <p className="mt-2 text-xs text-zinc-400 tabular-nums">
              {hud.sectorName} · {hud.rescuedCount} / {hud.totalCrew} found
              {hud.mpRoomCode ? ` · Room ${hud.mpRoomCode} (${hud.mpPlayersAlive}/${hud.mpPlayersTotal} alive)` : ''}
            </p>
            <div className="mt-5 grid grid-cols-2 gap-4 border-t border-zinc-800/80 pt-4 text-xs font-mono-tech">
              <div>
                <div className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  Oxygen
                </div>
                <div className={`mt-1 text-sm tabular-nums ${hud.oxygenRemaining <= 90 ? 'text-red-400' : 'text-zinc-200'}`}>
                  O2 {formatOxygen(hud.oxygenRemaining)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                  Flashlight
                </div>
                <div className="mt-2 h-1.5 w-full bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${hud.batteryLevel < 0.22 ? 'bg-red-400' : 'bg-amber-200/90'}`}
                    style={{ width: `${Math.round(Math.max(0, Math.min(1, hud.batteryLevel)) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 space-y-1.5 text-xs text-zinc-400 font-mono-tech border-t border-zinc-800/80 pt-4">
              {hud.gamepadConnected ? (
                <>
                  <div>LS / RS — Move &amp; Look</div>
                  <div>{glyphs.sprint} — Run</div>
                  <div>{glyphs.flashlight} — Flashlight</div>
                  <div>{glyphs.tracker} — Motion tracker</div>
                  <div>{glyphs.interact} — Help crew / Take power cell</div>
                  {hud.mpRoomCode && <div>D-Pad / {glyphs.mic} / {glyphs.chat} — Emote / Mic / Chat</div>}
                </>
              ) : (
                <>
                  <div>WASD / Arrows — Move</div>
                  <div>Shift — Run</div>
                  <div>F — Flashlight</div>
                  <div>Q / Tab / Right-Click — Motion tracker</div>
                  <div>E — Help crew / Take power cell</div>
                </>
              )}
            </div>
            <div className="mt-5 space-y-3 border-t border-zinc-800/80 pt-4 text-xs">
              <div>
                <div className="flex items-center justify-between text-zinc-300 mb-1.5">
                  <span>POV (FOV)</span>
                  <span className="font-mono-tech text-zinc-400 tabular-nums">{fov}°</span>
                </div>
                <input
                  type="range"
                  aria-label="POV (FOV)"
                  min={50}
                  max={105}
                  step={1}
                  value={fov}
                  onChange={(e) => handleFovChange(Number(e.target.value))}
                  className="w-full h-1.5 bg-zinc-800 accent-zinc-200 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-zinc-300 mb-1.5">
                  <span>Sensitivity</span>
                  <span className="font-mono-tech text-zinc-400 tabular-nums">{sensitivity.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  aria-label="Look sensitivity"
                  min={0.25}
                  max={2.5}
                  step={0.05}
                  value={sensitivity}
                  onChange={(e) => handleSensitivityChange(Number(e.target.value))}
                  className="w-full h-1.5 bg-zinc-800 accent-zinc-200 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between pt-1 text-zinc-300">
                <span>Touch controls</span>
                <button
                  type="button"
                  onClick={() => setTouchMode((v) => !v)}
                  className="underline underline-offset-4 text-zinc-200 hover:text-white cursor-pointer"
                >
                  {touchMode ? 'On' : 'Off'}
                </button>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-zinc-400">
              <span>Override</span>
              <button
                type="button"
                onClick={() => {
                  setCheatCodeError(null);
                  setCheatsOpen(true);
                }}
                className="underline underline-offset-4 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                Cheats
              </button>
            </div>
            <div className="mt-6 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setCheatsOpen(false);
                    engineRef.current?.resumeGame();
                  }}
                  className="bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-semibold px-6 py-2.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Resume
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCheatsOpen(false);
                    if (hud.mpRoomCode) {
                      handleLeaveRoom();
                    } else {
                      engineRef.current?.returnToMenu();
                    }
                  }}
                  className="text-sm text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {hud.mpRoomCode ? 'Leave room' : 'Main menu'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => engineRef.current?.toggleMute()}
                className="text-sm text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Post-Death Voice Recording Prompt */}
      {hud.phase === 'record_prompt' && (
        <VoiceRecorderModal
          mode="death_prompt"
          recordings={recordings}
          hasMicSupport={hud.hasMicSupport}
          suggestedLabel={hud.deathPromptSuggestion}
          deathLine={hud.deathLineText || undefined}
          deathCause={hud.deathCause}
          onSave={handleSaveRecording}
          onDelete={handleDeleteRecording}
          onContinue={() => engineRef.current?.finishDeathPrompt()}
        />
      )}

      {/* Multiplayer Waiting / Spectate after being caught */}
      {hud.phase === 'mp_waiting' && (
        <div className="fixed inset-x-0 bottom-10 z-30 flex justify-center px-6">
          <div className="border border-zinc-800 bg-black/75 px-6 py-4 flex flex-wrap items-center gap-5 text-xs font-mono-tech text-zinc-300">
            <span className="tabular-nums">
              You were taken · {hud.mpPlayersAlive} / {hud.mpPlayersTotal} surviving
            </span>
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="text-zinc-400 hover:text-white underline underline-offset-4 cursor-pointer"
            >
              Leave room
            </button>
          </div>
        </div>
      )}

      {/* Title Screen Multiplayer Room / Lobby Modal */}
      {mpOpen && (
        <MultiplayerModal
          room={mpRoom}
          callsign={callsign}
          error={mpError}
          busy={mpBusy}
          onCallsignChange={handleCallsignChange}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLaunch={() => netRef.current?.startMatch()}
          onLeave={handleLeaveRoom}
          onClose={() => setMpOpen(false)}
        />
      )}

      {/* Title Screen Suit Customizer */}
      {suitOpen && (
        <SuitCustomizer
          suit={playerSuit}
          onChange={handleSuitChange}
          onClose={() => setSuitOpen(false)}
          onStart={() => {
            setSuitOpen(false);
            engineRef.current?.startGame(false);
          }}
        />
      )}

      {/* Title Screen Voice Line Manager */}
      {manageVoicesOpen && (
        <VoiceRecorderModal
          mode="manage"
          recordings={recordings}
          hasMicSupport={hud.hasMicSupport}
          onSave={handleSaveRecording}
          onDelete={handleDeleteRecording}
          onContinue={() => setManageVoicesOpen(false)}
        />
      )}

      {/* Title Screen Camera & Control Settings Modal */}
      {settingsOpen && (
        <div data-gamepad-scope="settings" className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 px-6">
          <div className="w-full max-w-sm border border-zinc-800 bg-[#07080b] p-7 text-zinc-200">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <h2 className="font-display text-3xl font-semibold tracking-wider text-zinc-100">
                Settings
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                Done
              </button>
            </div>
            <div className="mt-5 space-y-4 text-xs">
              <div>
                <div className="flex items-center justify-between text-zinc-300 mb-1.5">
                  <span>POV (FOV)</span>
                  <span className="font-mono-tech text-zinc-400 tabular-nums">{fov}°</span>
                </div>
                <input
                  type="range"
                  aria-label="POV (FOV)"
                  min={50}
                  max={105}
                  step={1}
                  value={fov}
                  onChange={(e) => handleFovChange(Number(e.target.value))}
                  className="w-full h-1.5 bg-zinc-800 accent-zinc-200 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-zinc-300 mb-1.5">
                  <span>Look Sensitivity</span>
                  <span className="font-mono-tech text-zinc-400 tabular-nums">{sensitivity.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  aria-label="Look sensitivity"
                  min={0.25}
                  max={2.5}
                  step={0.05}
                  value={sensitivity}
                  onChange={(e) => handleSensitivityChange(Number(e.target.value))}
                  className="w-full h-1.5 bg-zinc-800 accent-zinc-200 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3.5 text-zinc-300">
                <span>Touch controls</span>
                <button
                  type="button"
                  onClick={() => setTouchMode((v) => !v)}
                  className="underline underline-offset-4 text-zinc-200 hover:text-white cursor-pointer"
                >
                  {touchMode ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    handleFovChange(62);
                    handleSensitivityChange(1.0);
                  }}
                  className="text-zinc-500 hover:text-zinc-200 underline underline-offset-4 cursor-pointer"
                >
                  Reset defaults
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="bg-zinc-100 hover:bg-white text-zinc-950 font-semibold px-5 py-2 cursor-pointer transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Escape / All 5 Real Crew Found */}
      {hud.phase === 'escaped' && (
        <div data-gamepad-scope="escaped" className="fixed inset-0 z-30 flex items-center justify-center bg-black/72 px-6">
          <div className="max-w-md border border-zinc-700/80 bg-[#090c10] p-10 text-center">
            <p className="text-xs font-mono-tech text-zinc-400 mb-3">
              Emergency power restored
            </p>
            <h2 className="font-display text-5xl font-semibold tracking-wider text-zinc-100">
              All five survived
            </h2>
            <p className="mt-4 text-sm text-zinc-300/85 leading-relaxed">
              You pulled every real crew member out of the dark. Behind the sealed bulkheads, something is still listening.
            </p>
            <div className="mt-8 flex items-center justify-center gap-5">
              {hud.mpRoomCode ? (
                <>
                  {hud.mpIsHost ? (
                    <button
                      type="button"
                      onClick={() => netRef.current?.startMatch()}
                      className="bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-semibold px-8 py-3 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Play again
                    </button>
                  ) : (
                    <span className="text-xs font-mono-tech text-zinc-500">
                      Waiting on host…
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleLeaveRoom}
                    className="text-sm text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Leave room
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startGame(true)}
                    className="bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-semibold px-8 py-3 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Play again
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.returnToMenu()}
                    className="text-sm text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Main menu
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Multiplayer Defeat (All Caught or Oxygen Depleted) */}
      {hud.phase === 'mp_lost' && (
        <div data-gamepad-scope="mp_lost" className="fixed inset-0 z-30 flex items-center justify-center bg-black/78 px-6">
          <div className="max-w-md border border-red-900/50 bg-[#080608] p-10 text-center">
            <p className="text-xs font-mono-tech text-red-400/80 mb-3">
              {hud.mpRoomCode ? `Room ${hud.mpRoomCode}` : 'Transmission lost'}
            </p>
            <h2 className="font-display text-5xl font-semibold tracking-wider text-zinc-100">
              {hud.mpEndReason === 'oxygen' ? 'Oxygen depleted' : 'No one escaped'}
            </h2>
            <p className="mt-4 text-sm text-zinc-400 leading-relaxed tabular-nums">
              {hud.rescuedCount} of {hud.totalCrew} real crewmates were found before the dark took the rest.
            </p>
            <div className="mt-8 flex items-center justify-center gap-5">
              {hud.mpIsHost ? (
                <button
                  type="button"
                  onClick={() => netRef.current?.startMatch()}
                  className="bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-semibold px-8 py-3 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Play again
                </button>
              ) : (
                <span className="text-xs font-mono-tech text-zinc-500">
                  Waiting on host…
                </span>
              )}
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="text-sm text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Leave room
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Cheats Menu opened from Pause Menu (locked behind passcode F4C4D3) */}
      {cheatsOpen && (
        <div data-gamepad-scope="cheats" className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 px-6">
          <div className="w-full max-w-xs border border-zinc-700/80 bg-[#08090c] p-6 text-zinc-200 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <span className="font-mono-tech text-xs tracking-[0.2em] text-zinc-400 uppercase">
                Override
              </span>
              <button
                type="button"
                onClick={() => setCheatsOpen(false)}
                className="text-xs text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            {!cheatsUnlocked ? (
              <form onSubmit={handleCheatCodeSubmit} className="mt-4 space-y-3 text-xs font-mono-tech">
                <input
                  type="text"
                  autoFocus
                  maxLength={12}
                  value={cheatCodeInput}
                  onChange={(e) => {
                    setCheatCodeInput(e.target.value.toUpperCase());
                    setCheatCodeError(null);
                  }}
                  placeholder="Enter access code"
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-zinc-500 outline-none px-3 py-2 text-zinc-100 tracking-[0.18em] uppercase"
                />
                {cheatCodeError && (
                  <p className="text-[11px] text-red-400">{cheatCodeError}</p>
                )}
                <button
                  type="submit"
                  className="w-full bg-zinc-100 hover:bg-white text-zinc-950 font-semibold py-2 cursor-pointer transition-colors"
                >
                  Unlock
                </button>
              </form>
            ) : (
              <div className="mt-4 space-y-3 text-xs font-mono-tech">
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleGodMode()}
                  className="w-full flex items-center justify-between border border-zinc-800 hover:border-zinc-600 px-3.5 py-2.5 cursor-pointer transition-colors"
                >
                  <span>God Mode</span>
                  <span className={hud.godMode ? 'text-emerald-400' : 'text-zinc-500'}>
                    {hud.godMode ? 'ON' : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleAllLights()}
                  className="w-full flex items-center justify-between border border-zinc-800 hover:border-zinc-600 px-3.5 py-2.5 cursor-pointer transition-colors"
                >
                  <span>All Lights On</span>
                  <span className={hud.allLightsOn ? 'text-amber-300' : 'text-zinc-500'}>
                    {hud.allLightsOn ? 'ON' : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCheatsOpen(false);
                    engineRef.current?.triggerInstantWin();
                  }}
                  className="w-full flex items-center justify-between border border-zinc-800 hover:border-zinc-600 px-3.5 py-2.5 cursor-pointer transition-colors text-zinc-300"
                >
                  <span>Play Victory Ending</span>
                  <span className="text-zinc-500">→</span>
                </button>

                <button
                  type="button"
                  onClick={() => engineRef.current?.playRandomVoiceTest()}
                  className="w-full flex items-center justify-between border border-zinc-800 hover:border-zinc-600 px-3.5 py-2.5 cursor-pointer transition-colors text-zinc-300"
                >
                  <span>Test Voice Clip</span>
                  <span className="text-zinc-500">♪</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
