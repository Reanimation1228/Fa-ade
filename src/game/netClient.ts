import type { PlayerEmote, RoomPlayerInfo, RoomSnapshot, SuitAppearance } from '../game/types';

export type NetClientEvent =
  | { type: 'connected' }
  | { type: 'disconnected' }
  | { type: 'room_state'; room: RoomSnapshot }
  | { type: 'room_left' }
  | { type: 'error'; message: string }
  | { type: 'player_moved'; playerId: string; x: number; z: number; yaw: number; speed: number; flashlightOn: boolean; trackerUp?: boolean }
  | { type: 'player_joined'; player: RoomPlayerInfo }
  | { type: 'player_left'; playerId: string; hostId: string }
  | { type: 'player_caught'; playerId: string; name: string }
  | { type: 'crew_rescued'; crewIndex: number; rescuedIds: number[]; byName: string }
  | { type: 'battery_picked'; batteryIndex: number; collectedBatteryIds: number[] }
  | { type: 'mimic_revealed'; mimicIndex: number; chasingPlayerId: string }
  | { type: 'mimic_synced'; mimicIndex: number; x: number; z: number; yaw: number; speed: number; chasing: boolean; revealed: boolean }
  | { type: 'oxygen_tick'; oxygenRemaining: number }
  | { type: 'match_ended'; endReason: 'escaped' | 'oxygen' | 'all_caught' }
  | { type: 'chat_message'; id: string; senderId: string; senderName: string; text: string; timestamp: number }
  | { type: 'player_emote'; playerId: string; senderName: string; emote: PlayerEmote }
  | { type: 'player_mic_state'; playerId: string; active: boolean }
  | { type: 'voice_chunk'; playerId: string; name: string; data: string; sampleRate: number };

export class FacadeNetClient {
  private ws: WebSocket | null = null;
  private onEvent: (ev: NetClientEvent) => void;
  private pendingMessages: object[] = [];
  private closedByUser = false;

  constructor(onEvent: (ev: NetClientEvent) => void) {
    this.onEvent = onEvent;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.closedByUser = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.onEvent({ type: 'connected' });
        while (this.pendingMessages.length > 0 && ws.readyState === WebSocket.OPEN) {
          const msg = this.pendingMessages.shift();
          if (msg) ws.send(JSON.stringify(msg));
        }
      });

      ws.addEventListener('message', (ev) => {
        try {
          const data = JSON.parse(String(ev.data)) as NetClientEvent;
          if (data && typeof data.type === 'string') {
            this.onEvent(data);
          }
        } catch {
          // Ignore malformed payloads
        }
      });

      ws.addEventListener('close', () => {
        this.ws = null;
        if (!this.closedByUser) {
          this.onEvent({ type: 'disconnected' });
        }
      });

      ws.addEventListener('error', () => {
        this.onEvent({ type: 'error', message: 'Unable to reach multiplayer server.' });
      });
    } catch {
      this.onEvent({ type: 'error', message: 'WebSocket connection failed.' });
    }
  }

  public isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private send(payload: object): void {
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.pendingMessages.push(payload);
      this.connect();
      return;
    }
    if (this.ws.readyState === WebSocket.CONNECTING) {
      this.pendingMessages.push(payload);
      return;
    }
    this.ws.send(JSON.stringify(payload));
  }

  public createRoom(name: string, suit: SuitAppearance): void {
    this.send({ type: 'create_room', name, suit });
  }

  public joinRoom(code: string, name: string, suit: SuitAppearance): void {
    this.send({ type: 'join_room', code: code.trim().toUpperCase(), name, suit });
  }

  public updateSuit(suit: SuitAppearance): void {
    if (this.isConnected()) {
      this.send({ type: 'update_suit', suit });
    }
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public returnToLobby(): void {
    this.send({ type: 'return_lobby' });
  }

  public leaveRoom(): void {
    if (this.isConnected()) {
      this.send({ type: 'leave_room' });
    }
    this.onEvent({ type: 'room_left' });
  }

  public sendMove(
    x: number,
    z: number,
    yaw: number,
    speed: number,
    flashlightOn: boolean,
    trackerUp: boolean,
  ): void {
    if (this.isConnected()) {
      this.send({ type: 'player_move', x, z, yaw, speed, flashlightOn, trackerUp });
    }
  }

  public sendChat(text: string): void {
    if (this.isConnected() && text.trim()) {
      this.send({ type: 'chat', text });
    }
  }

  public sendEmote(emote: PlayerEmote): void {
    if (this.isConnected()) {
      this.send({ type: 'emote', emote });
    }
  }

  public sendMicState(active: boolean): void {
    if (this.isConnected()) {
      this.send({ type: 'mic_state', active });
    }
  }

  public sendVoiceChunk(data: string, sampleRate: number): void {
    if (this.isConnected()) {
      this.send({ type: 'voice_chunk', data, sampleRate });
    }
  }

  public sendRescue(crewIndex: number): void {
    this.send({ type: 'rescue', crewIndex });
  }

  public sendPickup(batteryIndex: number): void {
    this.send({ type: 'pickup', batteryIndex });
  }

  public sendMimicReveal(mimicIndex: number): void {
    this.send({ type: 'mimic_reveal', mimicIndex });
  }

  public sendMimicSync(
    mimicIndex: number,
    x: number,
    z: number,
    yaw: number,
    speed: number,
    chasing: boolean,
    revealed: boolean,
  ): void {
    if (this.isConnected()) {
      this.send({ type: 'mimic_sync', mimicIndex, x, z, yaw, speed, chasing, revealed });
    }
  }

  public sendCaught(): void {
    this.send({ type: 'caught' });
  }

  public dispose(): void {
    this.closedByUser = true;
    this.pendingMessages = [];
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
  }
}
