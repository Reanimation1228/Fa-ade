export type GamePhase =
  | 'title'
  | 'intro_cutscene'
  | 'playing'
  | 'paused'
  | 'reveal_cutscene'
  | 'chase'
  | 'death_cutscene'
  | 'record_prompt'
  | 'mp_waiting'
  | 'victory_cutscene'
  | 'escaped'
  | 'mp_lost';

export type MultiplayerRoomPhase = 'lobby' | 'playing' | 'ended';

export type MpEndReason = 'escaped' | 'oxygen' | 'all_caught' | null;

export type PlayerEmote = 'wave' | 'point' | 'follow' | 'shush';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface RoomPlayerInfo {
  id: string;
  name: string;
  suit: SuitAppearance;
  isHost: boolean;
  alive: boolean;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  flashlightOn: boolean;
  trackerUp?: boolean;
  micActive?: boolean;
}

export interface RoomActorSeed {
  suitTint: number;
  helmetTint: number;
  eyeTint: number;
  eyeDrawing?: string;
  personaIndex: number;
}

export interface RoomMatchConfig {
  seed: number;
  crewConfigs: RoomActorSeed[];
  mimicConfigs: RoomActorSeed[];
  oxygenTotal: number;
}

export interface RoomSnapshot {
  code: string;
  phase: MultiplayerRoomPhase;
  hostId: string;
  youId: string;
  players: RoomPlayerInfo[];
  rescuedIds: number[];
  collectedBatteryIds: number[];
  revealedMimicIds: number[];
  oxygenRemaining: number;
  oxygenTotal: number;
  endReason: MpEndReason;
  matchConfig: RoomMatchConfig | null;
  runNumber: number;
}

export type MpActionPayload =
  | { type: 'rescue'; crewIndex: number }
  | { type: 'pickup'; batteryIndex: number }
  | { type: 'mimic_reveal'; mimicIndex: number }
  | { type: 'caught' }
  | { type: 'player_move'; x: number; z: number; yaw: number; speed: number; flashlightOn: boolean; trackerUp: boolean }
  | { type: 'mimic_sync'; mimicIndex: number; x: number; z: number; yaw: number; speed: number; chasing: boolean; revealed: boolean };

export interface SuitAppearance {
  helmetColor: string;
  bodyColor: string;
  eyeColor: string;
  eyeDrawing?: string;
}

export const HELMET_SWATCHES = [
  '#8c949c',
  '#4e5861',
  '#a66e3a',
  '#6e342d',
  '#3f594b',
  '#b5a892',
  '#2d3138',
];

export const BODY_SWATCHES = [
  '#c96e32',
  '#8f744c',
  '#526e7a',
  '#7d3e34',
  '#56664c',
  '#444a52',
  '#9c8b6e',
];

export const EYE_SWATCHES = [
  '#e8f3f8',
  '#ffcf70',
  '#7bf0b8',
  '#f07167',
  '#80caff',
  '#d8b4fe',
];

export interface VoiceRecording {
  id: string;
  label: string;
  blob: Blob;
  mimeType: string;
  createdAt: number;
  durationMs: number;
  source: 'player_death' | 'custom_crew';
  data?: ArrayBuffer;
}

export interface HudSnapshot {
  phase: GamePhase;
  rescuedCount: number;
  totalCrew: number;
  interactPrompt: string | null;
  caption: string | null;
  captionSource: 'crew' | 'mimic' | 'alien' | null;
  rescueFlashText: string | null;
  pointerLocked: boolean;
  trackerUp: boolean;
  flashlightOn: boolean;
  batteryLevel: number; // internal, only used for diegetic subtle icon flicker if paused/needed
  staminaLow: boolean;
  chaseIntensity: number; // 0..1 proximity terror
  tearProgress: number; // 0..1 during death cutscene
  deathSubtitle: boolean;
  deathCause: 'caught' | 'oxygen';
  deathLineText: string;
  deathLineError: string | null;
  deathPromptSuggestion: string;
  oxygenRemaining: number; // seconds remaining out of 600
  oxygenTotal: number;
  recordedCount: number;
  hasMicSupport: boolean;
  sectorName: string;
  showControlsHint: boolean;
  muted: boolean;
  runNumber: number;
  revealCount: number;
  mpRoomCode: string | null;
  mpPlayersAlive: number;
  mpPlayersTotal: number;
  mpIsHost: boolean;
  mpEndReason: MpEndReason;
  mpNearbyTag: { name: string; x: number; y: number; badge?: string } | null;
  mpMicEnabled: boolean;
  mpMicSpeaking: boolean;
  mpActiveEmote: PlayerEmote | null;
  chatOpen: boolean;
  playerName: string;
  introCaption: string | null;
  introSub: string | null;
  introProgress: number;
  godMode: boolean;
  allLightsOn: boolean;
  gamepadConnected: boolean;
  gamepadStyle: 'xbox' | 'playstation' | 'nintendo' | null;
}

export interface GridCell {
  x: number;
  z: number;
}

export type TileType = 'void' | 'floor' | 'wall' | 'door' | 'pillar' | 'window';

export interface ShipSector {
  name: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  tint: number;
}

export interface LightFixtureSpec {
  x: number;
  z: number;
  color: number;
  intensity: number;
  flicker: boolean;
  emergency: boolean;
}

export interface PropSpec {
  kind: 'crate' | 'console' | 'cryo' | 'table' | 'barrel' | 'pipe' | 'battery';
  x: number;
  z: number;
  rotY: number;
  id?: string;
}

export interface ShipMapData {
  width: number;
  height: number;
  cellSize: number;
  tiles: TileType[][];
  sectors: ShipSector[];
  lights: LightFixtureSpec[];
  props: PropSpec[];
  playerSpawn: GridCell;
  crewSpawns: GridCell[];
  mimicSpawns: GridCell[];
  batterySpawns: GridCell[];
  walkableCells: GridCell[];
}
