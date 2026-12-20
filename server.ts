import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '64kb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface DeathLineRequest {
  cause?: 'caught' | 'oxygen';
  rescuedCount?: number;
  totalCrew?: number;
  sectorName?: string;
  runNumber?: number;
  previousLines?: string[];
}

app.post('/api/death-line', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Check Settings > Secrets to enable generated death lines.',
      });
      return;
    }

    const body = (req.body || {}) as DeathLineRequest;
    const cause = body.cause === 'oxygen' ? 'oxygen' : 'caught';
    const rescued = Number.isFinite(body.rescuedCount) ? Number(body.rescuedCount) : 0;
    const total = Number.isFinite(body.totalCrew) ? Number(body.totalCrew) : 5;
    const sector = typeof body.sectorName === 'string' && body.sectorName.trim() ? body.sectorName.trim().slice(0, 60) : 'the dark corridor';
    const run = Number.isFinite(body.runNumber) ? Number(body.runNumber) : 1;
    const previousLines = Array.isArray(body.previousLines)
      ? body.previousLines.filter((l): l is string => typeof l === 'string').slice(-12)
      : [];

    const avoidBlock = previousLines.length > 0
      ? `NEVER repeat or closely paraphrase any of these previous lines: ${previousLines.map((l) => `"${l}"`).join(', ')}.`
      : 'Do not use generic clichés.';

    const causeContext = cause === 'oxygen'
      ? `The ship's oxygen hit zero in ${sector} while the player found ${rescued} of ${total} real crewmates (run #${run}). The mimic stands over them in the suffocating dark, ready to wear their voice and face.`
      : `The mimic alien just chased down and caught the player in ${sector} after tearing off their face skin to wear it like a grotesque mask. They found ${rescued} of ${total} real crewmates (run #${run}).`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You write terrifying, sparse sci-fi horror dialogue for a shape-shifting alien mimic aboard a powerless derelict spaceship. It steals human faces and voices to lure survivors. Return JSON matching the requested schema. "line" must be ONE haunting, chilling sentence of 4 to 9 words, lowercase or quiet tone, ending with an ellipsis if natural — never goofy, never poetic fluff, pure visceral dread. "recordPrompt" must be a short 3 to 6 word distressed human plea for help that the player can read aloud into their mic so the mimic can use it next run.',
      input: `${causeContext} ${avoidBlock} Generate one completely fresh, deeply unsettling line the alien whispers to the dying player, plus a short distress plea suggestion for the player to record.`,
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            line: {
              type: 'string',
              description: 'A single eerie 4-9 word line spoken by the skin-mask alien to the player upon death.',
            },
            recordPrompt: {
              type: 'string',
              description: 'A short 3-6 word distressed human plea for help to suggest recording.',
            },
          },
          required: ['line', 'recordPrompt'],
        },
      },
      store: false,
    });

    const raw = interaction.output_text?.trim() || '';
    if (!raw) {
      res.status(502).json({ error: 'Model returned an empty response.' });
      return;
    }

    const parsed = JSON.parse(raw) as { line?: string; recordPrompt?: string };
    const line = typeof parsed.line === 'string' && parsed.line.trim() ? parsed.line.trim() : '';
    const recordPrompt = typeof parsed.recordPrompt === 'string' && parsed.recordPrompt.trim()
      ? parsed.recordPrompt.trim()
      : 'Help… I am right here…';

    if (!line) {
      res.status(502).json({ error: 'Model response missing death line text.' });
      return;
    }

    res.json({ line, recordPrompt });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate death line.';
    console.error('[/api/death-line]', message);
    res.status(500).json({ error: message });
  }
});

// ---- Real-Time Multiplayer Room Server (/ws) ----
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{4,6}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_ROOMS = 100;
const MAX_PLAYERS_PER_ROOM = 6;
const TOTAL_CREW = 5;
const TOTAL_MIMICS = 2;
const MAX_BATTERIES = 12;
const OXYGEN_TOTAL = 600;

const SERVER_HELMETS = ['#8c949c', '#4e5861', '#a66e3a', '#6e342d', '#3f594b', '#b5a892', '#2d3138'];
const SERVER_BODIES = ['#c96e32', '#8f744c', '#526e7a', '#7d3e34', '#56664c', '#444a52', '#9c8b6e'];
const SERVER_EYES = ['#e8f3f8', '#ffcf70', '#7bf0b8', '#f07167', '#80caff', '#d8b4fe'];

const EYE_DRAWING_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]{10,16000}$/;
const VALID_EMOTES = new Set(['wave', 'point', 'follow', 'shush']);

interface SuitData {
  helmetColor: string;
  bodyColor: string;
  eyeColor: string;
  eyeDrawing?: string;
}

interface ActorSeed {
  suitTint: number;
  helmetTint: number;
  eyeTint: number;
  eyeDrawing?: string;
  personaIndex: number;
}

interface MatchConfig {
  seed: number;
  crewConfigs: ActorSeed[];
  mimicConfigs: ActorSeed[];
  oxygenTotal: number;
}

interface ServerPlayer {
  id: string;
  name: string;
  suit: SuitData;
  ws: WebSocket;
  alive: boolean;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  flashlightOn: boolean;
  trackerUp: boolean;
  micActive: boolean;
  msgCount: number;
  msgWindowStart: number;
}

interface GameRoom {
  code: string;
  hostId: string;
  phase: 'lobby' | 'playing' | 'ended';
  players: Map<string, ServerPlayer>;
  rescuedIds: Set<number>;
  collectedBatteryIds: Set<number>;
  revealedMimics: Map<number, string>; // mimicIndex -> chasingPlayerId
  oxygenRemaining: number;
  oxygenTotal: number;
  endReason: 'escaped' | 'oxygen' | 'all_caught' | null;
  matchConfig: MatchConfig | null;
  runNumber: number;
}

const rooms = new Map<string, GameRoom>();

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Crew';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 18);
  return cleaned || 'Crew';
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 140);
}

function sanitizeHex(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && HEX_COLOR_RE.test(raw)) return raw;
  return fallback;
}

function sanitizeEyeDrawing(raw: unknown): string | undefined {
  if (typeof raw === 'string' && EYE_DRAWING_RE.test(raw)) return raw;
  return undefined;
}

function sanitizeSuit(raw: unknown): SuitData {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SuitData>;
  return {
    helmetColor: sanitizeHex(s.helmetColor, SERVER_HELMETS[0]),
    bodyColor: sanitizeHex(s.bodyColor, SERVER_BODIES[0]),
    eyeColor: sanitizeHex(s.eyeColor, SERVER_EYES[0]),
    eyeDrawing: sanitizeEyeDrawing(s.eyeDrawing),
  };
}

function clampCoord(raw: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function hexToNum(hex: string): number {
  return parseInt(hex.slice(1), 16);
}

function pickHex(list: string[]): number {
  return hexToNum(list[Math.floor(Math.random() * list.length)]);
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(5);
    for (let i = 0; i < 5; i++) {
      code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
}

function buildMatchConfig(players: ServerPlayer[]): MatchConfig {
  const doppelSource = players.length > 0
    ? players[Math.floor(Math.random() * players.length)].suit
    : null;
  const doppelIsMimic = Boolean(doppelSource) && Math.random() < 0.8;
  const doppelMimicIdx = Math.floor(Math.random() * TOTAL_MIMICS);
  const doppelCrewIdx = Math.floor(Math.random() * TOTAL_CREW);

  const crewConfigs: ActorSeed[] = Array.from({ length: TOTAL_CREW }, (_, idx) => {
    const isDoppel = Boolean(doppelSource) && !doppelIsMimic && idx === doppelCrewIdx;
    return {
      suitTint: isDoppel && doppelSource ? hexToNum(doppelSource.bodyColor) : pickHex(SERVER_BODIES),
      helmetTint: isDoppel && doppelSource ? hexToNum(doppelSource.helmetColor) : pickHex(SERVER_HELMETS),
      eyeTint: isDoppel && doppelSource ? hexToNum(doppelSource.eyeColor) : pickHex(SERVER_EYES),
      eyeDrawing: isDoppel && doppelSource ? doppelSource.eyeDrawing : undefined,
      personaIndex: idx % 3,
    };
  });

  const mimicConfigs: ActorSeed[] = Array.from({ length: TOTAL_MIMICS }, (_, idx) => {
    const isDoppel = Boolean(doppelSource) && doppelIsMimic && idx === doppelMimicIdx;
    return {
      suitTint: isDoppel && doppelSource ? hexToNum(doppelSource.bodyColor) : pickHex(SERVER_BODIES),
      helmetTint: isDoppel && doppelSource ? hexToNum(doppelSource.helmetColor) : pickHex(SERVER_HELMETS),
      eyeTint: isDoppel && doppelSource ? hexToNum(doppelSource.eyeColor) : pickHex(SERVER_EYES),
      eyeDrawing: isDoppel && doppelSource ? doppelSource.eyeDrawing : undefined,
      personaIndex: Math.floor(Math.random() * 3),
    };
  });

  return {
    seed: crypto.randomInt(1, 2_000_000_000),
    crewConfigs,
    mimicConfigs,
    oxygenTotal: OXYGEN_TOTAL,
  };
}

function sendJson(ws: WebSocket, payload: object): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoomFor(room: GameRoom, youId: string) {
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    youId,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      suit: p.suit,
      isHost: p.id === room.hostId,
      alive: p.alive,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      speed: p.speed,
      flashlightOn: p.flashlightOn,
      trackerUp: p.trackerUp,
      micActive: p.micActive,
    })),
    rescuedIds: Array.from(room.rescuedIds),
    collectedBatteryIds: Array.from(room.collectedBatteryIds),
    revealedMimicIds: Array.from(room.revealedMimics.keys()),
    oxygenRemaining: room.oxygenRemaining,
    oxygenTotal: room.oxygenTotal,
    endReason: room.endReason,
    matchConfig: room.matchConfig,
    runNumber: room.runNumber,
  };
}

function broadcastRoomState(room: GameRoom): void {
  for (const p of room.players.values()) {
    sendJson(p.ws, { type: 'room_state', room: serializeRoomFor(room, p.id) });
  }
}

function broadcastToRoom(room: GameRoom, payload: object, excludeId?: string): void {
  const encoded = JSON.stringify(payload);
  for (const p of room.players.values()) {
    if (excludeId && p.id === excludeId) continue;
    if (p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(encoded);
    }
  }
}

function removePlayerFromRoom(playerId: string, roomCode: string | null): void {
  if (!roomCode) return;
  const room = rooms.get(roomCode);
  if (!room) return;
  if (!room.players.has(playerId)) return;

  room.players.delete(playerId);
  if (room.players.size === 0) {
    rooms.delete(roomCode);
    return;
  }

  if (room.hostId === playerId) {
    const nextHost = room.players.keys().next().value;
    if (nextHost) room.hostId = nextHost;
  }

  broadcastToRoom(room, {
    type: 'player_left',
    playerId,
    hostId: room.hostId,
  });

  if (room.phase === 'playing') {
    const anyAlive = Array.from(room.players.values()).some((p) => p.alive);
    if (!anyAlive) {
      room.phase = 'ended';
      room.endReason = 'all_caught';
      broadcastToRoom(room, { type: 'match_ended', endReason: 'all_caught' });
    }
  }
}

function isAllowedOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const forwardedHost = req.headers['x-forwarded-host'];
    const rawHost = Array.isArray(forwardedHost) ? forwardedHost[0] : (forwardedHost || req.headers.host || '');
    const allowedHost = rawHost.split(',')[0].trim().toLowerCase();
    if (!allowedHost) return true;
    return parsed.host.toLowerCase() === allowedHost || parsed.hostname.toLowerCase() === allowedHost.split(':')[0];
  } catch {
    return false;
  }
}

function attachMultiplayerServer(server: http.Server): void {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 65536,
    verifyClient: (info, cb) => {
      if (!isAllowedOrigin(info.req)) {
        cb(false, 403, 'Forbidden origin');
        return;
      }
      cb(true);
    },
  });

  // Authoritative 1-second oxygen tick across all active rooms
  setInterval(() => {
    for (const room of rooms.values()) {
      if (room.phase !== 'playing') continue;
      room.oxygenRemaining = Math.max(0, room.oxygenRemaining - 1);
      broadcastToRoom(room, { type: 'oxygen_tick', oxygenRemaining: room.oxygenRemaining });
      if (room.oxygenRemaining <= 0) {
        room.phase = 'ended';
        room.endReason = 'oxygen';
        broadcastToRoom(room, { type: 'match_ended', endReason: 'oxygen' });
      }
    }
  }, 1000);

  wss.on('connection', (ws) => {
    const playerId = crypto.randomUUID();
    let currentRoomCode: string | null = null;
    let rateCount = 0;
    let rateWindowStart = Date.now();

    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - rateWindowStart > 1000) {
        rateWindowStart = now;
        rateCount = 0;
      }
      rateCount += 1;
      if (rateCount > 90) return; // drop spammy bursts silently

      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(String(raw));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'create_room') {
        if (currentRoomCode) {
          removePlayerFromRoom(playerId, currentRoomCode);
          currentRoomCode = null;
        }
        if (rooms.size >= MAX_ROOMS) {
          sendJson(ws, { type: 'error', message: 'Server rooms are full. Try again shortly.' });
          return;
        }
        const code = generateRoomCode();
        const player: ServerPlayer = {
          id: playerId,
          name: sanitizeName(msg.name),
          suit: sanitizeSuit(msg.suit),
          ws,
          alive: true,
          x: 0,
          z: 0,
          yaw: 0,
          speed: 0,
          flashlightOn: true,
          trackerUp: false,
          micActive: false,
          msgCount: 0,
          msgWindowStart: now,
        };
        const room: GameRoom = {
          code,
          hostId: playerId,
          phase: 'lobby',
          players: new Map([[playerId, player]]),
          rescuedIds: new Set(),
          collectedBatteryIds: new Set(),
          revealedMimics: new Map(),
          oxygenRemaining: OXYGEN_TOTAL,
          oxygenTotal: OXYGEN_TOTAL,
          endReason: null,
          matchConfig: null,
          runNumber: 1,
        };
        rooms.set(code, room);
        currentRoomCode = code;
        sendJson(ws, { type: 'room_state', room: serializeRoomFor(room, playerId) });
        return;
      }

      if (type === 'join_room') {
        const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
        if (!ROOM_CODE_RE.test(code)) {
          sendJson(ws, { type: 'error', message: 'Enter a valid 4–6 character room code.' });
          return;
        }
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', message: `Room ${code} was not found.` });
          return;
        }
        if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
          sendJson(ws, { type: 'error', message: 'That room is already full (6 max).' });
          return;
        }
        if (room.phase === 'playing') {
          sendJson(ws, { type: 'error', message: 'That ship run has already launched. Wait for the next round.' });
          return;
        }
        if (currentRoomCode && currentRoomCode !== code) {
          removePlayerFromRoom(playerId, currentRoomCode);
        }
        const player: ServerPlayer = {
          id: playerId,
          name: sanitizeName(msg.name),
          suit: sanitizeSuit(msg.suit),
          ws,
          alive: true,
          x: 0,
          z: 0,
          yaw: 0,
          speed: 0,
          flashlightOn: true,
          trackerUp: false,
          micActive: false,
          msgCount: 0,
          msgWindowStart: now,
        };
        room.players.set(playerId, player);
        currentRoomCode = code;
        sendJson(ws, { type: 'room_state', room: serializeRoomFor(room, playerId) });
        broadcastToRoom(
          room,
          {
            type: 'player_joined',
            player: {
              id: player.id,
              name: player.name,
              suit: player.suit,
              isHost: false,
              alive: true,
              x: 0,
              z: 0,
              yaw: 0,
              speed: 0,
              flashlightOn: true,
              trackerUp: false,
              micActive: false,
            },
          },
          playerId,
        );
        return;
      }

      if (type === 'leave_room') {
        removePlayerFromRoom(playerId, currentRoomCode);
        currentRoomCode = null;
        return;
      }

      if (!currentRoomCode) return;
      const room = rooms.get(currentRoomCode);
      if (!room) {
        currentRoomCode = null;
        return;
      }
      const me = room.players.get(playerId);
      if (!me) return;

      if (type === 'update_suit') {
        me.suit = sanitizeSuit(msg.suit);
        if (room.phase === 'lobby') {
          broadcastRoomState(room);
        }
        return;
      }

      if (type === 'chat') {
        if (now - me.msgWindowStart > 3000) {
          me.msgWindowStart = now;
          me.msgCount = 0;
        }
        me.msgCount += 1;
        if (me.msgCount > 5) return;
        const text = sanitizeChatText(msg.text);
        if (!text) return;
        broadcastToRoom(room, {
          type: 'chat_message',
          id: crypto.randomUUID(),
          senderId: playerId,
          senderName: me.name,
          text,
          timestamp: now,
        });
        return;
      }

      if (type === 'emote') {
        const emote = typeof msg.emote === 'string' && VALID_EMOTES.has(msg.emote) ? msg.emote : '';
        if (!emote || !me.alive) return;
        broadcastToRoom(room, {
          type: 'player_emote',
          playerId,
          senderName: me.name,
          emote,
        });
        return;
      }

      if (type === 'mic_state') {
        me.micActive = Boolean(msg.active);
        broadcastToRoom(
          room,
          {
            type: 'player_mic_state',
            playerId,
            active: me.micActive,
          },
          playerId,
        );
        return;
      }

      if (type === 'voice_chunk') {
        if (typeof msg.data !== 'string' || msg.data.length === 0 || msg.data.length > 24000) return;
        if (!/^[A-Za-z0-9+/=]+$/.test(msg.data)) return;
        const sampleRate = clampCoord(msg.sampleRate, 8000, 48000, 16000);
        broadcastToRoom(
          room,
          {
            type: 'voice_chunk',
            playerId,
            name: me.name,
            data: msg.data,
            sampleRate,
          },
          playerId,
        );
        return;
      }

      if (type === 'start_match') {
        if (room.hostId !== playerId) {
          sendJson(ws, { type: 'error', message: 'Only the room host can launch the ship.' });
          return;
        }
        const playerList = Array.from(room.players.values());
        room.runNumber = room.matchConfig ? room.runNumber + 1 : 1;
        room.phase = 'playing';
        room.endReason = null;
        room.rescuedIds.clear();
        room.collectedBatteryIds.clear();
        room.revealedMimics.clear();
        room.oxygenRemaining = OXYGEN_TOTAL;
        room.matchConfig = buildMatchConfig(playerList);
        for (const p of playerList) {
          p.alive = true;
          p.x = 0;
          p.z = 0;
          p.yaw = 0;
          p.speed = 0;
          p.flashlightOn = true;
          p.trackerUp = false;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'return_lobby') {
        if (room.hostId !== playerId) return;
        room.phase = 'lobby';
        room.endReason = null;
        room.rescuedIds.clear();
        room.collectedBatteryIds.clear();
        room.revealedMimics.clear();
        room.oxygenRemaining = OXYGEN_TOTAL;
        for (const p of room.players.values()) p.alive = true;
        broadcastRoomState(room);
        return;
      }

      if (room.phase !== 'playing') return;

      if (type === 'player_move') {
        if (!me.alive) return;
        me.x = clampCoord(msg.x, -120, 120, me.x);
        me.z = clampCoord(msg.z, -120, 120, me.z);
        me.yaw = clampCoord(msg.yaw, -100, 100, me.yaw);
        me.speed = clampCoord(msg.speed, 0, 12, 0);
        me.flashlightOn = Boolean(msg.flashlightOn);
        me.trackerUp = Boolean(msg.trackerUp);
        broadcastToRoom(
          room,
          {
            type: 'player_moved',
            playerId,
            x: me.x,
            z: me.z,
            yaw: me.yaw,
            speed: me.speed,
            flashlightOn: me.flashlightOn,
            trackerUp: me.trackerUp,
          },
          playerId,
        );
        return;
      }

      if (type === 'rescue') {
        if (!me.alive) return;
        const idx = typeof msg.crewIndex === 'number' && Number.isInteger(msg.crewIndex) ? msg.crewIndex : -1;
        if (idx < 0 || idx >= TOTAL_CREW || room.rescuedIds.has(idx)) return;
        room.rescuedIds.add(idx);
        broadcastToRoom(room, {
          type: 'crew_rescued',
          crewIndex: idx,
          rescuedIds: Array.from(room.rescuedIds),
          byName: me.name,
        });
        if (room.rescuedIds.size >= TOTAL_CREW) {
          room.phase = 'ended';
          room.endReason = 'escaped';
          broadcastToRoom(room, { type: 'match_ended', endReason: 'escaped' });
        }
        return;
      }

      if (type === 'pickup') {
        if (!me.alive) return;
        const idx = typeof msg.batteryIndex === 'number' && Number.isInteger(msg.batteryIndex) ? msg.batteryIndex : -1;
        if (idx < 0 || idx >= MAX_BATTERIES || room.collectedBatteryIds.has(idx)) return;
        room.collectedBatteryIds.add(idx);
        broadcastToRoom(room, {
          type: 'battery_picked',
          batteryIndex: idx,
          collectedBatteryIds: Array.from(room.collectedBatteryIds),
        });
        return;
      }

      if (type === 'mimic_reveal') {
        if (!me.alive) return;
        const idx = typeof msg.mimicIndex === 'number' && Number.isInteger(msg.mimicIndex) ? msg.mimicIndex : -1;
        if (idx < 0 || idx >= TOTAL_MIMICS) return;
        if (!room.revealedMimics.has(idx)) {
          room.revealedMimics.set(idx, playerId);
          broadcastToRoom(room, {
            type: 'mimic_revealed',
            mimicIndex: idx,
            chasingPlayerId: playerId,
          });
        }
        return;
      }

      if (type === 'mimic_sync') {
        const idx = typeof msg.mimicIndex === 'number' && Number.isInteger(msg.mimicIndex) ? msg.mimicIndex : -1;
        if (idx < 0 || idx >= TOTAL_MIMICS) return;
        const authorityId = room.revealedMimics.get(idx) || room.hostId;
        if (playerId !== authorityId && playerId !== room.hostId) return;
        broadcastToRoom(
          room,
          {
            type: 'mimic_synced',
            mimicIndex: idx,
            x: clampCoord(msg.x, -120, 120, 0),
            z: clampCoord(msg.z, -120, 120, 0),
            yaw: clampCoord(msg.yaw, -100, 100, 0),
            speed: clampCoord(msg.speed, 0, 12, 0),
            chasing: Boolean(msg.chasing),
            revealed: Boolean(msg.revealed),
          },
          playerId,
        );
        return;
      }

      if (type === 'caught') {
        if (!me.alive) return;
        me.alive = false;
        broadcastToRoom(room, { type: 'player_caught', playerId, name: me.name });
        const anyAlive = Array.from(room.players.values()).some((p) => p.alive);
        if (!anyAlive) {
          room.phase = 'ended';
          room.endReason = 'all_caught';
          broadcastToRoom(room, { type: 'match_ended', endReason: 'all_caught' });
        }
      }
    });

    ws.on('close', () => {
      removePlayerFromRoom(playerId, currentRoomCode);
      currentRoomCode = null;
    });
  });
}

async function start() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    let cachedClient: string | null = null;
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        if (!cachedClient) {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          cachedClient = result.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled in middleware mode */',
          );
        }
        res.type('application/javascript').send(cachedClient);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  attachMultiplayerServer(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FAÇADE server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
