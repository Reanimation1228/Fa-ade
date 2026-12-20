import type { VoiceRecording } from './types';

export type CrewVoicePersona = 'scaredy' | 'miku' | 'employee';

export interface VoiceClipSpec {
  url: string;
  caption: string;
}

export const CREW_VOICE_PACKS: Record<CrewVoicePersona, VoiceClipSpec[]> = {
  scaredy: [
    {
      url: '/assets/aistudio/Scaredy-2026-12-20-03-49-_crying-loudly__breathy_-_panting_-COME-HERE__b25b01a3.mp3',
      caption: 'Come here!',
    },
    {
      url: '/assets/aistudio/Scaredy-2026-12-20-03-48-_crying-loudly__breathy_-_panting_please_-If-the_364dc5aa.mp3',
      caption: 'Please… if there’s someone here, come quick!',
    },
    {
      url: '/assets/aistudio/Scaredy-2026-12-20-03-47-_crying-loudly__breathy_-_panting_Are-you-there_f441442d.mp3',
      caption: 'Are you there?',
    },
  ],
  miku: [
    {
      url: '/assets/aistudio/Miku-2026-12-20-03-53-_crying-loudly_-help-me__ea79495b.mp3',
      caption: 'Help me!',
    },
    {
      url: '/assets/aistudio/Miku-2026-12-20-03-51-_crying-loudly__breathy_-_panting_-Is-there-some_ca7a9695.mp3',
      caption: 'Is there someone here?',
    },
    {
      url: '/assets/aistudio/Miku-2026-12-20-03-53-_crying-loudly_-Get-over-here__851b227e.mp3',
      caption: 'Get over here!',
    },
  ],
  employee: [
    {
      url: '/assets/aistudio/Scared-Employee-2026-12-20-03-46-_crying-loudly__breathy_-_panting_Please_-I_m-he_31d994ec.mp3',
      caption: 'Please… I’m here!',
    },
    {
      url: '/assets/aistudio/Scared-Employee-2026-12-20-03-46-_crying-loudly__breathy_-_panting_Is-someone-the_5cc51c5e.mp3',
      caption: 'Is someone there?',
    },
    {
      url: '/assets/aistudio/Scared-Employee-2026-12-20-03-45-_crying-loudly__breathy_-_panting_HELP_-IM-OVER_9e219f70.mp3',
      caption: 'Help! I’m over here!',
    },
  ],
};

export const DEATH_VOICE_CLIPS: VoiceClipSpec[] = [
  {
    url: '/assets/aistudio/Scary-2026-12-20-03-56-You-will-be-my-next-fac_ade.-_audience-laughing__b6d31caa.mp3',
    caption: 'You will be my next façade',
  },
  {
    url: '/assets/aistudio/Scary-2026-12-20-03-55-Your-flesh-is-still-warm.-_audience-laughing__0cff99d0.mp3',
    caption: 'Your flesh is still warm',
  },
  {
    url: '/assets/aistudio/Scary-2026-12-20-03-58-I-will-wear-your-face-like-my-mask.-_creepy-laug_cdb2e319.mp3',
    caption: 'I will wear your face like my mask',
  },
];

export const SUSPECT_VOICE_CLIPS: Record<CrewVoicePersona, VoiceClipSpec> = {
  miku: {
    url: '/assets/aistudio/Miku-2026-12-20-05-02-_whispering_-_breathy_-T-They-aren_t-real__fec74e84.mp3',
    caption: 'T-They aren’t real…',
  },
  scaredy: {
    url: '/assets/aistudio/Scaredy-2026-12-20-05-02-_whispering_-_breathy_-I-don_t_-I-don_t-think-th_a1056938.mp3',
    caption: 'I don’t… I don’t think that’s one of our crew…',
  },
  employee: {
    url: '/assets/aistudio/Scared-Employee-2026-12-20-05-03-_whispering_-_breathy_-Look-at-them_-They-seem-s_5124b1f9.mp3',
    caption: 'Look at them… they seem suspicious…',
  },
};

export const CREW_LINES = [
  "Is anyone still alive out there? I'm near the bulkhead!",
  "Hey! Over here! Please don't leave me in the dark!",
  "Help! The lights went out... I hear something in the vents!",
  "I think I'm alone—wait, did you hear that? Come quick!",
  "Follow my suit beacon! Hurry, please!",
  "Somebody answer me! My battery is dying!",
  "Over this way! Stay quiet and get over here!",
];

export const MIMIC_FALLBACK_LINES = [
  "Hey... come closer... I found the power.",
  "Over here... help me... I'm hurt...",
  "Don't leave me... look at me...",
  "Please... I'm right behind the door...",
  "I'm... I'm real... come here...",
  "Follow my voice... hurry...",
];

export class HorrorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private voiceEchoInput: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private chaseGain: GainNode | null = null;
  private chaseFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private decodedBuffers = new Map<string, AudioBuffer>();
  private crewClipBuffers = new Map<string, AudioBuffer>();
  private pendingRecordings: VoiceRecording[] = [];
  private activeVoices: { actorId: string; src: AudioBufferSourceNode; gain: GainNode; stopped: boolean }[] = [];
  private crewPreloadStarted = false;
  private muted = false;
  private lastFootstep = 0;
  private lastPulse = 0;
  private initialized = false;
  private lastSpokenAt = 0;

  // Live multiplayer proximity microphone capture & jitter-buffered spatial playback
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private micMuteSink: GainNode | null = null;
  private micSpeaking = false;
  private micSilenceFrames = 0;
  private remoteVoiceNextTime = new Map<string, number>();

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);

      // Shared white noise buffer for vents, footsteps, static, tearing foley
      const sampleRate = this.ctx.sampleRate;
      const noiseBuf = this.ctx.createBuffer(1, sampleRate * 2, sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuf;

      // Tight enclosed metallic spaceship room reverb (0.85s tail with early wall reflections)
      const irLen = Math.floor(sampleRate * 0.85);
      const ir = this.ctx.createBuffer(2, irLen, sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const out = ir.getChannelData(ch);
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          const decay = Math.pow(1 - t, 3.4);
          // Brief early-reflection bursts off nearby bulkhead walls (first ~65ms)
          let early = 0;
          if (i < sampleRate * 0.065 && (i % Math.floor(sampleRate * (ch === 0 ? 0.011 : 0.014)) < 6)) {
            early = (Math.random() * 2 - 1) * 0.45 * (1 - i / (sampleRate * 0.065));
          }
          out[i] = (Math.random() * 2 - 1) * decay * 0.34 + early;
        }
      }
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = ir;
      const revFilter = this.ctx.createBiquadFilter();
      revFilter.type = 'highpass';
      revFilter.frequency.value = 180; // remove boomy cave low-end
      const revGain = this.ctx.createGain();
      revGain.gain.value = 0.28;
      this.reverbNode.connect(revFilter);
      revFilter.connect(revGain);
      revGain.connect(this.masterGain);

      // Short multi-tap room slapback bus for realistic enclosed deck echo
      this.voiceEchoInput = this.ctx.createGain();
      this.voiceEchoInput.gain.value = 0.36;

      const echoDelay = this.ctx.createDelay(0.6);
      echoDelay.delayTime.value = 0.095; // 95ms tight steel room reflection
      const echoDamp = this.ctx.createBiquadFilter();
      echoDamp.type = 'lowpass';
      echoDamp.frequency.value = 2100;
      const echoFeedback = this.ctx.createGain();
      echoFeedback.gain.value = 0.22;
      const echoWet = this.ctx.createGain();
      echoWet.gain.value = 0.32;

      // Secondary quick opposite-wall bounce
      const echoDelay2 = this.ctx.createDelay(0.8);
      echoDelay2.delayTime.value = 0.18;
      const echoDamp2 = this.ctx.createBiquadFilter();
      echoDamp2.type = 'lowpass';
      echoDamp2.frequency.value = 1700;
      const echoWet2 = this.ctx.createGain();
      echoWet2.gain.value = 0.14;

      this.voiceEchoInput.connect(echoDelay);
      echoDelay.connect(echoDamp);
      echoDamp.connect(echoFeedback);
      echoFeedback.connect(echoDelay);
      echoDamp.connect(echoWet);
      echoWet.connect(this.masterGain);

      this.voiceEchoInput.connect(echoDelay2);
      echoDelay2.connect(echoDamp2);
      echoDamp2.connect(echoWet2);
      echoWet2.connect(this.masterGain);

      this.startAmbience();
      this.preloadCrewVoiceClips();
      if (this.pendingRecordings.length > 0) {
        this.preloadRecordings(this.pendingRecordings).catch(() => {});
      }
      this.initialized = true;
    } catch {
      // Fail gracefully if Web Audio is unavailable
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.08);
    }
    if (m && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private startAmbience(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0.22;
    this.droneGain.connect(this.masterGain);

    // Sub-bass dead hull drone
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 34.5;
    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'lowpass';
    f1.frequency.value = 88;
    const g1 = this.ctx.createGain();
    g1.gain.value = 0.38;
    osc1.connect(f1);
    f1.connect(g1);
    g1.connect(this.droneGain);
    osc1.start();

    // Slow eerie beating overtone
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 51.8;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 2.6;
    lfo.connect(lfoGain);
    lfoGain.connect(osc2.frequency);
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.12;
    osc2.connect(g2);
    g2.connect(this.droneGain);
    osc2.start();
    lfo.start();

    // Dead ventilation hiss
    const vent = this.ctx.createBufferSource();
    vent.buffer = this.noiseBuffer;
    vent.loop = true;
    const ventFilter = this.ctx.createBiquadFilter();
    ventFilter.type = 'bandpass';
    ventFilter.frequency.value = 290;
    ventFilter.Q.value = 1.4;
    const vg = this.ctx.createGain();
    vg.gain.value = 0.14;
    vent.connect(ventFilter);
    ventFilter.connect(vg);
    vg.connect(this.droneGain);
    vent.start();

    // Chase dread synth bed (ramps in during chase!)
    this.chaseGain = this.ctx.createGain();
    this.chaseGain.gain.value = 0;
    this.chaseFilter = this.ctx.createBiquadFilter();
    this.chaseFilter.type = 'lowpass';
    this.chaseFilter.frequency.value = 420;
    this.chaseFilter.connect(this.chaseGain);
    this.chaseGain.connect(this.masterGain);

    const cOsc = this.ctx.createOscillator();
    cOsc.type = 'sawtooth';
    cOsc.frequency.value = 49;
    const cOsc2 = this.ctx.createOscillator();
    cOsc2.type = 'sawtooth';
    cOsc2.frequency.value = 52.1; // dissonant minor second beat
    cOsc.connect(this.chaseFilter);
    cOsc2.connect(this.chaseFilter);
    cOsc.start();
    cOsc2.start();
  }

  public updateListener(
    x: number,
    y: number,
    z: number,
    fx: number,
    fz: number,
  ): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = x;
      l.positionY.value = y;
      l.positionZ.value = z;
      l.forwardX.value = fx;
      l.forwardY.value = 0;
      l.forwardZ.value = fz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    }
  }

  public updateChaseTension(intensity: number, nowSec: number): void {
    if (!this.ctx || !this.chaseGain || !this.chaseFilter) return;
    const t = Math.max(0, Math.min(1, intensity));
    this.chaseGain.gain.setTargetAtTime(t * 0.28, this.ctx.currentTime, 0.12);
    this.chaseFilter.frequency.setTargetAtTime(180 + t * 1150, this.ctx.currentTime, 0.12);

    // Industrial heartbeat thump scaled to proximity terror
    const interval = 0.92 - t * 0.56;
    if (t > 0.12 && nowSec - this.lastPulse > interval) {
      this.lastPulse = nowSec;
      this.playHeartbeat(0.18 + t * 0.42);
    }
  }

  private playHeartbeat(volume: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const offset of [0, 0.16]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(offset === 0 ? 64 : 52, now + offset);
      osc.frequency.exponentialRampToValueAtTime(24, now + offset + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(offset === 0 ? volume : volume * 0.72, now + offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    }
  }

  public playFootstep(sprinting: boolean, nowSec: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const minInterval = sprinting ? 0.28 : 0.47;
    if (nowSec - this.lastFootstep < minInterval) return;
    this.lastFootstep = nowSec;

    const now = this.ctx.currentTime;
    // Metallic deck clank
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = sprinting ? 520 + Math.random() * 140 : 380 + Math.random() * 90;
    filter.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sprinting ? 0.2 : 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    if (this.reverbNode) g.connect(this.reverbNode);
    src.start(now);
    src.stop(now + 0.12);

    // Subtle low thud
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(92, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.08);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(sprinting ? 0.18 : 0.09, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.1);
  }

  public playNpcFootstep(
    wx: number,
    wz: number,
    dist: number,
    isHeavyAlien: boolean,
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (dist > 22) return;

    const now = this.ctx.currentTime;
    const prox = Math.max(0.05, Math.min(1, 1 - dist / 22));

    const pan = this.ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = 3.2;
    pan.maxDistance = 24;
    pan.rolloffFactor = 1.6;
    pan.positionX.value = wx;
    pan.positionY.value = 0.15;
    pan.positionZ.value = wz;

    // Metallic grating clink
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = isHeavyAlien ? 220 + Math.random() * 90 : 410 + Math.random() * 140;
    flt.Q.value = isHeavyAlien ? 2.0 : 3.5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime((isHeavyAlien ? 0.24 : 0.11) * prox, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isHeavyAlien ? 0.14 : 0.08));

    src.connect(flt);
    flt.connect(g);
    g.connect(pan);
    pan.connect(this.masterGain);
    if (this.reverbNode) pan.connect(this.reverbNode);
    src.start(now);
    src.stop(now + (isHeavyAlien ? 0.16 : 0.1));

    // Low impact thud (extra ominous for chasing alien!)
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(isHeavyAlien ? 74 : 96, now);
    thud.frequency.exponentialRampToValueAtTime(isHeavyAlien ? 24 : 38, now + (isHeavyAlien ? 0.16 : 0.08));
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime((isHeavyAlien ? 0.34 : 0.1) * prox, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (isHeavyAlien ? 0.17 : 0.09));
    thud.connect(tg);
    tg.connect(pan);
    thud.start(now);
    thud.stop(now + (isHeavyAlien ? 0.18 : 0.1));
  }

  public playHullGroan(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const startF = 38 + Math.random() * 34;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(startF * 0.62, now + 2.4);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(160 + Math.random() * 140, now);
    filter.frequency.exponentialRampToValueAtTime(75, now + 2.4);
    filter.Q.value = 6.5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.6);

    osc.connect(filter);
    filter.connect(g);
    if (this.reverbNode) g.connect(this.reverbNode);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 2.8);
  }

  public playFlashlightClick(on: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 1480 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.032);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  public playPickupChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [440, 660];
    freqs.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.07);
      g.gain.linearRampToValueAtTime(0.12, now + i * 0.07 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.25);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.28);
    });
  }

  public playRescueChord(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [293.66, 440, 587.33].forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.06);
      g.gain.linearRampToValueAtTime(0.09, now + i * 0.06 + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
      osc.connect(g);
      if (this.reverbNode) g.connect(this.reverbNode);
      g.connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + 2.0);
    });
  }

  public playTrackerPing(closestDist: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const prox = Math.max(0, Math.min(1, 1 - closestDist / 34));
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = 920 + prox * 620;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.92, now + 0.14);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.045 + prox * 0.075, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playRevealStinger(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Bone neck crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const cf = this.ctx.createBiquadFilter();
    cf.type = 'highpass';
    cf.frequency.value = 1600;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.45, now + 0.18);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    crack.connect(cf);
    cf.connect(cg);
    cg.connect(this.masterGain);
    crack.start(now + 0.18);
    crack.stop(now + 0.32);

    // 2. Massive horror braam
    [55, 58.27, 110].forEach((f) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 1.4, now + 0.65);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 2.8);
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(1600, now + 0.65);
      flt.frequency.exponentialRampToValueAtTime(190, now + 2.8);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + 0.65);
      g.gain.linearRampToValueAtTime(0.24, now + 0.72);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.0);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain);
      if (this.reverbNode) g.connect(this.reverbNode);
      osc.start(now + 0.65);
      osc.stop(now + 3.1);
    });

    // 3. Shrieking alien screech / tearing roar
    const shriek = this.ctx.createOscillator();
    shriek.type = 'sawtooth';
    shriek.frequency.setValueAtTime(640, now + 1.15);
    shriek.frequency.exponentialRampToValueAtTime(1980, now + 1.5);
    shriek.frequency.exponentialRampToValueAtTime(320, now + 2.45);
    const shF = this.ctx.createBiquadFilter();
    shF.type = 'bandpass';
    shF.frequency.value = 1100;
    shF.Q.value = 4.2;
    const shG = this.ctx.createGain();
    shG.gain.setValueAtTime(0.001, now + 1.15);
    shG.gain.linearRampToValueAtTime(0.32, now + 1.25);
    shG.gain.exponentialRampToValueAtTime(0.001, now + 2.5);
    shriek.connect(shF);
    shF.connect(shG);
    shG.connect(this.masterGain);
    if (this.reverbNode) shG.connect(this.reverbNode);
    shriek.start(now + 1.15);
    shriek.stop(now + 2.6);
  }

  public playOxygenWarning(critical: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const beeps = critical ? [0, 0.22, 0.44] : [0, 0.3];
    for (const offset of beeps) {
      const osc = this.ctx.createOscillator();
      osc.type = critical ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(critical ? 520 : 390, now + offset);
      osc.frequency.exponentialRampToValueAtTime(critical ? 340 : 280, now + offset + 0.16);
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 1100;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(critical ? 0.14 : 0.08, now + offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(flt);
      flt.connect(g);
      if (this.reverbNode) g.connect(this.reverbNode);
      g.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    }
  }

  public playSuffocationGasp(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(420, now);
    flt.frequency.exponentialRampToValueAtTime(780, now + 0.35);
    flt.frequency.exponentialRampToValueAtTime(260, now + 0.85);
    flt.Q.value = 2.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.95);
  }

  public playAlienCrawlNoise(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.24 + Math.random() * 0.08;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(520 + Math.random() * 480, t);
      flt.Q.value = 3.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.095, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      src.connect(flt);
      flt.connect(g);
      if (this.reverbNode) g.connect(this.reverbNode);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.13);
    }
  }

  public playPowerDownSequence(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Electrical spark bursts
    for (const off of [0, 0.18, 0.42]) {
      const spark = this.ctx.createBufferSource();
      spark.buffer = this.noiseBuffer;
      const sf = this.ctx.createBiquadFilter();
      sf.type = 'highpass';
      sf.frequency.value = 2200;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.001, now + off);
      sg.gain.linearRampToValueAtTime(0.24, now + off + 0.015);
      sg.gain.exponentialRampToValueAtTime(0.001, now + off + 0.14);
      spark.connect(sf);
      sf.connect(sg);
      if (this.reverbNode) sg.connect(this.reverbNode);
      sg.connect(this.masterGain);
      spark.start(now + off);
      spark.stop(now + off + 0.16);
    }

    // 2. Heavy descending ship reactor / turbine shutdown
    [130, 195, 65].forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx === 2 ? 'sine' : 'sawtooth';
      osc.frequency.setValueAtTime(f, now + 0.05);
      osc.frequency.exponentialRampToValueAtTime(Math.max(18, f * 0.18), now + 2.2);
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(860, now + 0.05);
      flt.frequency.exponentialRampToValueAtTime(95, now + 2.2);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + 0.05);
      g.gain.linearRampToValueAtTime(idx === 2 ? 0.34 : 0.12, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.35);
      osc.connect(flt);
      flt.connect(g);
      if (this.reverbNode) g.connect(this.reverbNode);
      g.connect(this.masterGain);
      osc.start(now + 0.05);
      osc.stop(now + 2.45);
    });

    // 3. Heavy magnetic breaker clunks
    [0.08, 0.52, 0.96].forEach((off) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110, now + off);
      osc.frequency.exponentialRampToValueAtTime(36, now + off + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, now + off);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.18);
      osc.connect(g);
      if (this.reverbNode) g.connect(this.reverbNode);
      g.connect(this.masterGain);
      osc.start(now + off);
      osc.stop(now + off + 0.2);
    });
  }

  public playDeathTearEffects(cause: 'caught' | 'oxygen'): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    if (cause === 'caught') {
      // Viscous skin-tearing noise bursts
      for (const offset of [0.1, 0.55, 1.05]) {
        const rip = this.ctx.createBufferSource();
        rip.buffer = this.noiseBuffer;
        const rf = this.ctx.createBiquadFilter();
        rf.type = 'bandpass';
        rf.frequency.setValueAtTime(880 + Math.random() * 520, now + offset);
        rf.frequency.exponentialRampToValueAtTime(220, now + offset + 0.42);
        rf.Q.value = 1.6;
        const rg = this.ctx.createGain();
        rg.gain.setValueAtTime(0.001, now + offset);
        rg.gain.linearRampToValueAtTime(0.38, now + offset + 0.05);
        rg.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.48);
        rip.connect(rf);
        rf.connect(rg);
        rg.connect(this.masterGain);
        rip.start(now + offset);
        rip.stop(now + offset + 0.52);
      }
    } else {
      // Suffocating gasps + dead valve hiss
      this.playSuffocationGasp();
      window.setTimeout(() => this.playSuffocationGasp(), 950);
    }

    // Low dread drop
    const drop = this.ctx.createOscillator();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(110, now);
    drop.frequency.exponentialRampToValueAtTime(24, now + 2.5);
    const dg = this.ctx.createGain();
    dg.gain.setValueAtTime(0.45, now);
    dg.gain.exponentialRampToValueAtTime(0.001, now + 2.8);
    drop.connect(dg);
    dg.connect(this.masterGain);
    drop.start(now);
    drop.stop(now + 2.9);
  }

  public speakDeathLine(text: string): void {
    if (this.muted || !text.trim()) return;
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text.replace(/[“”"…]/g, ''));
        utt.rate = 0.64;
        utt.pitch = 0.24;
        utt.volume = 0.96;
        const voices = window.speechSynthesis.getVoices();
        const deepVoice = voices.find((v) => /male|daniel|david|alex|fred|google uk english male/i.test(v.name));
        if (deepVoice) utt.voice = deepVoice;
        window.speechSynthesis.speak(utt);
      }
    } catch {
      // Safe fallback
    }
  }

  public playDeathVoiceClip(url: string, fallbackText?: string): void {
    if (this.muted) return;
    if (!this.ctx || !this.masterGain) {
      if (fallbackText) this.speakDeathLine(fallbackText);
      return;
    }

    const playBuf = (buf: AudioBuffer) => {
      if (!this.ctx || !this.masterGain || this.muted) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const dry = this.ctx.createGain();
      dry.gain.value = 1.15;

      const verbSend = this.ctx.createGain();
      verbSend.gain.value = 0.26;

      const echoSend = this.ctx.createGain();
      echoSend.gain.value = 0.20;

      src.connect(dry);
      dry.connect(this.masterGain);

      if (this.reverbNode) {
        src.connect(verbSend);
        verbSend.connect(this.reverbNode);
      }
      if (this.voiceEchoInput) {
        src.connect(echoSend);
        echoSend.connect(this.voiceEchoInput);
      }

      src.start();
    };

    const cached = this.crewClipBuffers.get(url);
    if (cached) {
      playBuf(cached);
      return;
    }

    fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && this.ctx ? this.ctx.decodeAudioData(arr.slice(0)) : null))
      .then((buf) => {
        if (buf) {
          this.crewClipBuffers.set(url, buf);
          playBuf(buf);
        } else if (fallbackText) {
          this.speakDeathLine(fallbackText);
        }
      })
      .catch(() => {
        if (fallbackText) this.speakDeathLine(fallbackText);
      });
  }

  public playSuspectWhisper(wx: number, wy: number, wz: number, url: string): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const cached = this.crewClipBuffers.get(url);
    if (cached) {
      this.playEchoingSpatialBuffer(cached, wx, wy, wz, 1.0, 1.45);
      return;
    }
    fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && this.ctx ? this.ctx.decodeAudioData(arr.slice(0)) : null))
      .then((decoded) => {
        if (decoded) {
          this.crewClipBuffers.set(url, decoded);
          this.playEchoingSpatialBuffer(decoded, wx, wy, wz, 1.0, 1.45);
        }
      })
      .catch(() => {});
  }

  private preloadCrewVoiceClips(): void {
    if (!this.ctx || this.crewPreloadStarted) return;
    this.crewPreloadStarted = true;
    const allClips = [
      ...Object.values(CREW_VOICE_PACKS).flat(),
      ...Object.values(SUSPECT_VOICE_CLIPS),
      ...DEATH_VOICE_CLIPS,
    ];
    for (const clip of allClips) {
      fetch(clip.url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => (arr && this.ctx ? this.ctx.decodeAudioData(arr.slice(0)) : null))
        .then((buf) => {
          if (buf) this.crewClipBuffers.set(clip.url, buf);
        })
        .catch(() => {});
    }
  }

  public async preloadRecordings(recordings: VoiceRecording[]): Promise<void> {
    this.pendingRecordings = recordings;
    if (!this.ctx) return;
    for (const rec of recordings) {
      if (this.decodedBuffers.has(rec.id)) continue;
      try {
        const arr = rec.data && rec.data.byteLength > 0
          ? rec.data.slice(0)
          : rec.blob && rec.blob.size > 0
            ? await rec.blob.arrayBuffer()
            : null;
        if (!arr || arr.byteLength === 0) continue;
        const decoded = await this.ctx.decodeAudioData(arr.slice(0));
        this.decodedBuffers.set(rec.id, decoded);
      } catch {
        // Skip undecodable clip
      }
    }
  }

  public stopActorVoice(actorId: string): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    let stoppedAny = false;
    for (let i = this.activeVoices.length - 1; i >= 0; i--) {
      const entry = this.activeVoices[i];
      if (entry.actorId !== actorId || entry.stopped) continue;
      entry.stopped = true;
      stoppedAny = true;
      try {
        entry.gain.gain.cancelScheduledValues(now);
        entry.gain.gain.setValueAtTime(Math.max(0.001, entry.gain.gain.value), now);
        entry.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        entry.src.stop(now + 0.09);
      } catch {
        // already ended
      }
      this.activeVoices.splice(i, 1);
    }
    return stoppedAny;
  }

  private playEchoingSpatialBuffer(
    buf: AudioBuffer,
    wx: number,
    wy: number,
    wz: number,
    playbackRate: number,
    gainLevel: number,
    actorId?: string,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    if (actorId) {
      this.stopActorVoice(actorId);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;

    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 5.0;
    panner.maxDistance = 32;
    panner.rolloffFactor = 1.12;
    panner.positionX.value = wx;
    panner.positionY.value = wy;
    panner.positionZ.value = wz;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3400; // slightly muffled by helmet & corridor air

    const g = this.ctx.createGain();
    g.gain.value = gainLevel;

    src.connect(filter);
    filter.connect(panner);
    panner.connect(g);
    g.connect(this.masterGain);
    if (this.reverbNode) g.connect(this.reverbNode);
    if (this.voiceEchoInput) g.connect(this.voiceEchoInput);

    if (actorId) {
      const entry = { actorId, src, gain: g, stopped: false };
      this.activeVoices.push(entry);
      src.onended = () => {
        entry.stopped = true;
        const idx = this.activeVoices.indexOf(entry);
        if (idx >= 0) this.activeVoices.splice(idx, 1);
      };
    }

    src.start();
  }

  public playSpatialVoice(
    wx: number,
    wy: number,
    wz: number,
    dist: number,
    isMimic: boolean,
    text: string,
    recording: VoiceRecording | null,
    crewClipUrl?: string | null,
    actorId?: string,
  ): boolean {
    if (!this.ctx || !this.masterGain || this.muted) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const nowSec = performance.now() / 1000;
    if (nowSec - this.lastSpokenAt < 6.5) return false;
    this.lastSpokenAt = nowSec;

    const playCrewFallback = (url?: string | null) => {
      if (!url || !this.ctx) return;
      const rate = isMimic ? 0.92 + Math.random() * 0.05 : 1.0;
      const cachedCrew = this.crewClipBuffers.get(url);
      if (cachedCrew) {
        this.playEchoingSpatialBuffer(cachedCrew, wx, wy, wz, rate, 1.38, actorId);
        return;
      }
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => (arr && this.ctx ? this.ctx.decodeAudioData(arr.slice(0)) : null))
        .then((decoded) => {
          if (decoded) {
            this.crewClipBuffers.set(url, decoded);
            this.playEchoingSpatialBuffer(decoded, wx, wy, wz, rate, 1.38, actorId);
          }
        })
        .catch(() => {});
    };

    // 1. Custom / recorded player voice line with hallway room echo!
    if (recording) {
      const rate = isMimic ? 0.9 + (Math.random() - 0.5) * 0.06 : 1.0;
      const cached = this.decodedBuffers.get(recording.id);
      if (cached) {
        this.playEchoingSpatialBuffer(cached, wx, wy, wz, rate, 1.5, actorId);
        return true;
      }
      const bytesPromise: Promise<ArrayBuffer | null> =
        recording.data && recording.data.byteLength > 0
          ? Promise.resolve(recording.data.slice(0))
          : recording.blob && recording.blob.size > 0
            ? recording.blob.arrayBuffer().catch(() => null)
            : Promise.resolve(null);

      bytesPromise
        .then((arr) => (arr && arr.byteLength > 0 && this.ctx ? this.ctx.decodeAudioData(arr.slice(0)) : null))
        .then((decoded) => {
          if (decoded) {
            this.decodedBuffers.set(recording.id, decoded);
            this.playEchoingSpatialBuffer(decoded, wx, wy, wz, rate, 1.5, actorId);
          } else {
            playCrewFallback(crewClipUrl);
          }
        })
        .catch(() => {
          playCrewFallback(crewClipUrl);
        });
      return true;
    }

    // 2. Real uploaded crew voice MP3 (used by crew members AND subtly imitated by mimics!)
    if (crewClipUrl) {
      playCrewFallback(crewClipUrl);
      return true;
    }

    // 3. Fallback radio crackle + speech if audio clips fail to load
    const vol = Math.max(0.08, Math.min(0.88, 1 - dist / 28));
    this.playRadioSquelch(wx, wy, wz, vol * 0.25);
    try {
      if ('speechSynthesis' in window && dist < 24) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text);
        utt.volume = vol;
        utt.rate = isMimic ? 0.96 + Math.random() * 0.1 : 1.0 + Math.random() * 0.14;
        utt.pitch = isMimic ? 0.86 + Math.random() * 0.16 : 0.9 + Math.random() * 0.24;
        window.speechSynthesis.speak(utt);
      }
    } catch {
      // Safe fallback
    }
    return true;
  }

  private playRadioSquelch(wx: number, wy: number, wz: number, volume: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 1850;
    flt.Q.value = 3.0;
    const pan = this.ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.refDistance = 5;
    pan.maxDistance = 50;
    pan.positionX.value = wx;
    pan.positionY.value = wy;
    pan.positionZ.value = wz;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(flt);
    flt.connect(pan);
    pan.connect(g);
    g.connect(this.masterGain);
    if (this.reverbNode) pan.connect(this.reverbNode);
    src.start(now);
    src.stop(now + 0.25);
  }

  public playPowerUpSequence(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Heavy breaker clunk
    const clunk = this.ctx.createOscillator();
    const clunkG = this.ctx.createGain();
    clunk.type = 'square';
    clunk.frequency.setValueAtTime(160, now);
    clunk.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    clunkG.gain.setValueAtTime(0.32, now);
    clunkG.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    clunk.connect(clunkG);
    clunkG.connect(this.masterGain);
    clunk.start(now);
    clunk.stop(now + 0.18);

    // Rising ship turbine hum
    const hum = this.ctx.createOscillator();
    const hum2 = this.ctx.createOscillator();
    const humFlt = this.ctx.createBiquadFilter();
    const humG = this.ctx.createGain();
    hum.type = 'sawtooth';
    hum2.type = 'triangle';
    hum.frequency.setValueAtTime(42, now + 0.08);
    hum.frequency.exponentialRampToValueAtTime(128, now + 2.4);
    hum2.frequency.setValueAtTime(84, now + 0.08);
    hum2.frequency.exponentialRampToValueAtTime(256, now + 2.4);
    humFlt.type = 'lowpass';
    humFlt.frequency.setValueAtTime(180, now + 0.08);
    humFlt.frequency.exponentialRampToValueAtTime(1100, now + 2.2);
    humG.gain.setValueAtTime(0.001, now);
    humG.gain.linearRampToValueAtTime(0.24, now + 0.9);
    humG.gain.exponentialRampToValueAtTime(0.001, now + 3.4);
    hum.connect(humFlt);
    hum2.connect(humFlt);
    humFlt.connect(humG);
    humG.connect(this.masterGain);
    if (this.reverbNode) humG.connect(this.reverbNode);
    hum.start(now + 0.08);
    hum2.start(now + 0.08);
    hum.stop(now + 3.5);
    hum2.stop(now + 3.5);

    // Overhead fluorescent lights igniting chime
    [330, 440, 659.25].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      const start = now + 0.45 + i * 0.14;
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.09, start + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, start + 1.4);
      o.connect(g);
      g.connect(this.masterGain);
      if (this.reverbNode) g.connect(this.reverbNode);
      o.start(start);
      o.stop(start + 1.45);
    });
  }

  public playShotgunBlast(): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Sharp metallic crack + blasting noise burst
    const blast = this.ctx.createBufferSource();
    blast.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(980, now);
    flt.frequency.exponentialRampToValueAtTime(140, now + 0.42);
    flt.Q.value = 0.7;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.95, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    blast.connect(flt);
    flt.connect(bg);
    bg.connect(this.masterGain);
    if (this.reverbNode) bg.connect(this.reverbNode);
    blast.start(now);
    blast.stop(now + 0.55);

    // Massive chest-thump low-end punch
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(150, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.3);
    sg.gain.setValueAtTime(0.75, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.36);

    // Echoing steel bay crack tail
    if (this.voiceEchoInput) {
      const send = this.ctx.createGain();
      send.gain.value = 0.32;
      bg.connect(send);
      send.connect(this.voiceEchoInput);
    }
  }

  public playShotgunPump(): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const playRack = (offset: number, freq: number, dur: number) => {
      if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = freq;
      flt.Q.value = 4.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.masterGain);
      src.start(now + offset);
      src.stop(now + offset + dur + 0.02);
    };
    playRack(0, 1450, 0.075);
    playRack(0.11, 1850, 0.085);
  }

  public playAlienPainScreech(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoG = this.ctx.createGain();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.72);
    lfo.frequency.value = 34;
    lfoG.gain.value = 95;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1150, now);
    flt.frequency.exponentialRampToValueAtTime(420, now + 0.72);
    flt.Q.value = 2.4;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.76);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    if (this.reverbNode) g.connect(this.reverbNode);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.8);
    lfo.stop(now + 0.8);
  }

  public playAirlockSequence(opening: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Hydraulic hiss / decompression whoosh
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = opening ? 'highpass' : 'bandpass';
    flt.frequency.setValueAtTime(opening ? 950 : 600, now);
    flt.frequency.exponentialRampToValueAtTime(opening ? 2400 : 240, now + (opening ? 1.5 : 0.6));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(opening ? 0.3 : 0.24, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, now + (opening ? 1.75 : 0.75));
    noise.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    if (this.reverbNode) g.connect(this.reverbNode);
    noise.start(now);
    noise.stop(now + (opening ? 1.8 : 0.8));

    // Heavy bulkhead door rumble
    const rumble = this.ctx.createOscillator();
    const rg = this.ctx.createGain();
    rumble.type = 'sawtooth';
    rumble.frequency.setValueAtTime(opening ? 58 : 74, now);
    rumble.frequency.exponentialRampToValueAtTime(opening ? 44 : 38, now + 0.85);
    const rFlt = this.ctx.createBiquadFilter();
    rFlt.type = 'lowpass';
    rFlt.frequency.value = 140;
    rg.gain.setValueAtTime(0.22, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    rumble.connect(rFlt);
    rFlt.connect(rg);
    rg.connect(this.masterGain);
    rumble.start(now);
    rumble.stop(now + 0.95);
  }

  public async startLiveMic(
    onChunk: (pcmBase64: string, sampleRate: number) => void,
    onSpeakingChange: (speaking: boolean) => void,
  ): Promise<boolean> {
    this.unlock();
    if (!this.ctx || !navigator.mediaDevices?.getUserMedia) return false;
    this.stopLiveMic();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (!this.ctx) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }

      const source = this.ctx.createMediaStreamSource(stream);
      const processor = this.ctx.createScriptProcessor(4096, 1, 1);
      const muteSink = this.ctx.createGain();
      muteSink.gain.value = 0; // never play own mic back locally

      const targetRate = 16000;
      const srcRate = this.ctx.sampleRate;

      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        if (!input || input.length === 0) return;

        // Compute RMS loudness to avoid sending background hiss when silent
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) {
          const s = input[i];
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / input.length);
        const active = rms > 0.008;

        if (active) {
          this.micSilenceFrames = 0;
          if (!this.micSpeaking) {
            this.micSpeaking = true;
            onSpeakingChange(true);
          }
        } else {
          this.micSilenceFrames += 1;
          if (this.micSpeaking && this.micSilenceFrames >= 4) {
            this.micSpeaking = false;
            onSpeakingChange(false);
          }
        }

        if (!active && this.micSilenceFrames > 2) return;

        // Downsample linearly to 16 kHz Int16 mono
        const ratio = srcRate / targetRate;
        const outLen = Math.max(1, Math.floor(input.length / ratio));
        const pcm = new Int16Array(outLen);
        for (let i = 0; i < outLen; i++) {
          const idx = Math.min(input.length - 1, Math.floor(i * ratio));
          const clamped = Math.max(-1, Math.min(1, input[idx]));
          pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        }

        const bytes = new Uint8Array(pcm.buffer);
        let binary = '';
        const step = 0x8000;
        for (let i = 0; i < bytes.length; i += step) {
          binary += String.fromCharCode(...bytes.subarray(i, i + step));
        }
        onChunk(btoa(binary), targetRate);
      };

      source.connect(processor);
      processor.connect(muteSink);
      muteSink.connect(this.ctx.destination);

      this.micStream = stream;
      this.micSource = source;
      this.micProcessor = processor;
      this.micMuteSink = muteSink;
      this.micSpeaking = false;
      this.micSilenceFrames = 0;
      return true;
    } catch {
      this.stopLiveMic();
      return false;
    }
  }

  public stopLiveMic(): void {
    try {
      this.micProcessor?.disconnect();
      this.micSource?.disconnect();
      this.micMuteSink?.disconnect();
      this.micStream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore cleanup errors
    }
    this.micStream = null;
    this.micSource = null;
    this.micProcessor = null;
    this.micMuteSink = null;
    this.micSpeaking = false;
    this.micSilenceFrames = 0;
  }

  public playRemoteVoiceChunk(
    playerId: string,
    pcmBase64: string,
    sampleRate: number,
    wx: number,
    wy: number,
    wz: number,
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    try {
      const bin = atob(pcmBase64);
      const sampleCount = Math.floor(bin.length / 2);
      if (sampleCount <= 0) return;
      const bytes = new Uint8Array(sampleCount * 2);
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const pcm = new Int16Array(bytes.buffer);
      const buf = this.ctx.createBuffer(1, sampleCount, sampleRate);
      const chan = buf.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        chan[i] = pcm[i] / 32768;
      }

      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      // Slight suit comms warmth + spatial 3D HRTF placement
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 1650;
      flt.Q.value = 0.65;

      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 5.0;
      panner.maxDistance = 30;
      panner.rolloffFactor = 1.1;
      panner.positionX.value = wx;
      panner.positionY.value = wy;
      panner.positionZ.value = wz;

      const g = this.ctx.createGain();
      g.gain.value = 1.45;

      src.connect(flt);
      flt.connect(panner);
      panner.connect(g);
      g.connect(this.masterGain);
      if (this.reverbNode) g.connect(this.reverbNode);

      const now = this.ctx.currentTime;
      const prevNext = this.remoteVoiceNextTime.get(playerId) ?? 0;
      const startAt = Math.max(now + 0.025, prevNext);
      const playAt = startAt - now > 0.35 ? now + 0.04 : startAt;
      src.start(playAt);
      this.remoteVoiceNextTime.set(playerId, playAt + buf.duration);
    } catch {
      // Ignore malformed chunk
    }
  }

  public dispose(): void {
    this.stopLiveMic();
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      this.ctx?.close().catch(() => {});
    } catch {
      // ignore
    }
    this.ctx = null;
    this.initialized = false;
  }
}
