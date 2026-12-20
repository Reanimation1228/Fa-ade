import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CREW_VOICE_PACKS,
  DEATH_VOICE_CLIPS,
  HorrorAudioEngine,
  SUSPECT_VOICE_CLIPS,
  type CrewVoicePersona,
  type VoiceClipSpec,
} from './audio';
import {
  createBatteryPickupMesh,
  createCrewOrMimicRig,
  createFlashlightViewmodel,
  createMotionTrackerDevice,
  createShipPropMesh,
  type CharacterRig,
  type MotionTrackerDevice,
} from './entities';
import {
  GamepadReader,
  getGamepadGlyphs,
  triggerGamepadRumble,
  type GamepadStyle,
} from './gamepad';
import {
  buildShipMap,
  CELL_SIZE,
  findPathBFS,
  getSectorAt,
  gridToWorld,
  hasLineOfSight,
  isWalkableTile,
  WALL_HEIGHT,
  worldToGrid,
} from './shipMap';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  BODY_SWATCHES,
  EYE_SWATCHES,
  HELMET_SWATCHES,
  type GamePhase,
  type GridCell,
  type HudSnapshot,
  type MpActionPayload,
  type MpEndReason,
  type PlayerEmote,
  type RoomMatchConfig,
  type RoomPlayerInfo,
  type RoomSnapshot,
  type ShipMapData,
  type SuitAppearance,
  type VoiceRecording,
} from './types';

interface RemotePlayerVisual {
  id: string;
  name: string;
  rig: CharacterRig;
  alive: boolean;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  turnVel: number;
  speed: number;
  flashlightOn: boolean;
  trackerUp: boolean;
  emote: PlayerEmote | null;
  emoteTimer: number;
  micActive: boolean;
  speakingTimer: number;
  suit: SuitAppearance;
}

interface ActorEntity {
  id: string;
  isMimic: boolean;
  rescued: boolean;
  revealed: boolean;
  chasing: boolean;
  rig: CharacterRig;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  path: GridCell[];
  repathTimer: number;
  voiceTimer: number;
  footstepTimer: number;
  beckonTimer: number;
  loseSightTimer: number;
  lineIndex: number;
  voicePersona: CrewVoicePersona;
  followSlot: number;
}

interface BatteryEntity {
  id: string;
  mesh: THREE.Group;
  x: number;
  z: number;
  collected: boolean;
}

interface FixtureNode {
  x: number;
  z: number;
  color: number;
  baseIntensity: number;
  flicker: boolean;
  emergency: boolean;
  phase: number;
  speed: number;
  stripMat: THREE.MeshBasicMaterial;
}

const _tmpVec = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();

export class FacadeGameEngine {
  private mount: HTMLDivElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private textures: ProceduralTextureSet;
  private audio: HorrorAudioEngine;
  private map: ShipMapData;

  private flashlight: THREE.SpotLight;
  private flashlightBounce: THREE.PointLight;
  private flashlightTarget: THREE.Object3D;
  private flashlightModel: THREE.Group;
  private flashlightLensMat: THREE.MeshStandardMaterial;
  private tracker: MotionTrackerDevice;
  private cutsceneLight: THREE.PointLight;
  private hemiLight: THREE.HemisphereLight;
  private sceneFog: THREE.FogExp2;
  private dustPoints: THREE.Points | null = null;

  // Lightweight single-pass directional camera motion blur + lens polish
  private postTarget: THREE.WebGLRenderTarget | null = null;
  private postScene: THREE.Scene | null = null;
  private postCamera: THREE.OrthographicCamera | null = null;
  private postMaterial: THREE.ShaderMaterial | null = null;
  private prevCamYaw = 0;
  private prevCamPitch = 0;
  private blurVelX = 0;
  private blurVelY = 0;
  private flashLagX = 0;
  private flashLagY = 0;

  private introCaptainRig: CharacterRig | null = null;
  private introAlienRig: CharacterRig | null = null;
  private introTimer = 0;
  private introPowerDownTriggered = false;
  private introCrawlSoundTriggered = false;
  private introCaption: string | null = null;
  private introSub: string | null = null;
  private introProgress = 0;
  private playerName = 'Captain';
  private godMode = false;
  private allLightsOn = false;

  // Victory cutscene stage (dedicated off-grid airlock bay at z = -240)
  private victoryGroup: THREE.Group | null = null;
  private victoryCrew: CharacterRig[] = [];
  private victoryAlien: CharacterRig | null = null;
  private victoryShotgun: THREE.Group | null = null;
  private victoryPumpForend: THREE.Mesh | null = null;
  private victoryMuzzleLight: THREE.PointLight | null = null;
  private victoryMuzzleFlash: THREE.Mesh | null = null;
  private victoryDoorL: THREE.Mesh | null = null;
  private victoryDoorR: THREE.Mesh | null = null;
  private victoryBreakerLever: THREE.Mesh | null = null;
  private victoryBeaconMat: THREE.MeshBasicMaterial | null = null;
  private victoryStripMats: THREE.MeshBasicMaterial[] = [];
  private victoryBayLight: THREE.PointLight | null = null;
  private victorySpaceLight: THREE.PointLight | null = null;
  private victorySparks: THREE.Points | null = null;
  private victorySparkVel: Float32Array | null = null;
  private victorySmokePuff: THREE.Mesh | null = null;
  private victoryTimer = 0;
  private victoryFlags = {
    poweredUp: false,
    shot1: false,
    pump1: false,
    shot2: false,
    doorOpen: false,
    thrown: false,
    doorClose: false,
  };

  private actors: ActorEntity[] = [];
  private batteries: BatteryEntity[] = [];
  private fixtureNodes: FixtureNode[] = [];
  private pooledLights: THREE.PointLight[] = [];
  private recordings: VoiceRecording[] = [];
  private lastTrackerDraw = 0;
  private lastHudJson = '';
  private playerSuit: SuitAppearance = {
    helmetColor: HELMET_SWATCHES[0],
    bodyColor: BODY_SWATCHES[0],
    eyeColor: EYE_SWATCHES[0],
  };

  private phase: GamePhase = 'title';
  private playerX = 0;
  private playerZ = 0;
  private playerYaw = 0;
  private playerPitch = 0;
  private stamina = 1.0;
  private staminaExhausted = false;
  private currentMoveSpeed = 3.25;
  private baseFov = 62;
  private lookSensitivity = 1.0;
  private bobAmp = 0.008;
  private bobFreq = 1.4;
  private batteryLevel = 1.0;
  private lowBatteryWarned = false;
  private flashlightOn = true;
  private trackerUp = false;
  private trackerRaise = 0; // 0..1 smooth damping
  private trackerSweep = 0;
  private lastPingSweepCycle = 0;
  private headBobPhase = 0;
  private rescuedCount = 0;
  private nextFollowSlot = 0;
  private suspectCooldown = 0;
  private runNumber = 1;
  private revealCount = 0;

  private keys = new Set<string>();
  private pointerLocked = false;
  private dragging = false;
  private lastDragX = 0;
  private lastDragY = 0;

  private activeRevealActor: ActorEntity | null = null;
  private cutsceneTimer = 0;
  private startCutsceneYaw = 0;
  private startCutscenePitch = 0;
  private revealStartActorYaw = 0;
  private chaseGraceTimer = 0;
  private nextFlickerAt = 8;
  private flickerBurstTimer = 0;

  private caption: string | null = null;
  private captionSource: 'crew' | 'mimic' | 'alien' | null = null;
  private captionActorId: string | null = null;
  private captionTimer = 0;
  private rescueFlashText: string | null = null;
  private rescueFlashTimer = 0;
  private showControlsHint = false;
  private controlsHintTimer = 0;
  private hullGroanTimer = 9;
  private chaseIntensity = 0;
  private tearProgress = 0;
  private deathSubtitle = false;
  private deathCause: 'caught' | 'oxygen' = 'caught';
  private deathLineText = '';
  private deathLineError: string | null = null;
  private deathPromptSuggestion = 'Help… over here…';
  private deathLineSpoken = false;
  private activeDeathClip: VoiceClipSpec | null = null;
  private lastDeathClipIndex = -1;
  private previousDeathLines: string[] = [];

  private readonly oxygenTotal = 600; // 10 minutes
  private oxygenRemaining = 600;
  private triggeredO2Milestones = new Set<number>();
  private lastGaspTime = 0;

  // Virtual touch controls state
  private virtualMoveX = 0;
  private virtualMoveY = 0;
  private virtualSprint = false;

  // Console / Gamepad controller state
  private gamepad = new GamepadReader();
  private gamepadConnected = false;
  private gamepadStyle: GamepadStyle | null = null;
  private gamepadMoveX = 0;
  private gamepadMoveY = 0;
  private gamepadSprint = false;

  // Online multiplayer state
  private mpActionHandler: ((action: MpActionPayload) => void) | null = null;
  private mpCommsHandlers: {
    onVoiceChunk?: (data: string, sampleRate: number) => void;
    onMicState?: (active: boolean) => void;
    onEmote?: (emote: PlayerEmote) => void;
  } = {};
  private mpActive = false;
  private mpRoomCode: string | null = null;
  private mpSelfId: string | null = null;
  private mpHostId: string | null = null;
  private mpEndReason: MpEndReason = null;
  private mpTotalPlayers = 1;
  private mpRemotePlayers = new Map<string, RemotePlayerVisual>();
  private mpRemoteLights: THREE.PointLight[] = [];
  private mpMimicAuthority = new Map<number, string>();
  private mpMoveSendTimer = 0;
  private mpMimicSyncTimer = 0;
  private mpNearbyTag: { name: string; x: number; y: number; badge?: string } | null = null;
  private mpLocalAlive = true;
  private mpMicEnabled = false;
  private mpMicSpeaking = false;
  private mpActiveEmote: PlayerEmote | null = null;
  private mpEmoteTimer = 0;
  private chatOpen = false;

  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsedTime = 0;
  private lastHudPush = 0;
  private activeInteract: { kind: 'crew' | 'battery'; target: ActorEntity | BatteryEntity } | null = null;

  constructor(
    mount: HTMLDivElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.mount = mount;
    this.onHudUpdate = onHudUpdate;
    this.audio = new HorrorAudioEngine();
    this.map = buildShipMap();

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    // Cap pixelRatio at 1.5 so high-DPI laptops and phones stay silky smooth
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = false;
    this.renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);

    mount.innerHTML = '';
    mount.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x010102);
    // Much denser darkness fog so hallways disappear just meters ahead
    this.sceneFog = new THREE.FogExp2(0x010102, 0.095);
    this.scene.fog = this.sceneFog;

    // Very faint studio reflection on bare metal
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.09;
    pmrem.dispose();

    // Tighter, claustrophobic horror FOV (default 62 deg, user-configurable)
    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      (mount.clientWidth || window.innerWidth) / Math.max(1, mount.clientHeight || window.innerHeight),
      0.08,
      65,
    );
    this.scene.add(this.camera);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    // Minimal abyssal fill so the ship genuinely feels out of power
    this.hemiLight = new THREE.HemisphereLight(0x131a24, 0x060304, 0.13);
    this.scene.add(this.hemiLight);

    // High-candela physically-lit flashlight — pure light only, no visible cone mesh!
    this.flashlight = new THREE.SpotLight(0xfff1d6, 78.0, 32, Math.PI / 6.2, 0.58, 1.15);
    this.flashlight.position.set(0.22, -0.14, -0.08);
    this.flashlight.castShadow = false;
    this.flashlightBounce = new THREE.PointLight(0xffedd0, 1.6, 5.0, 1.8);
    this.flashlightBounce.position.set(0, -0.05, -0.65);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, -0.04, -10);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlightBounce);
    this.camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    // Physical viewmodel flashlight & handheld motion tracker
    const flashlightVm = createFlashlightViewmodel();
    this.flashlightModel = flashlightVm.group;
    this.flashlightLensMat = flashlightVm.lensMat;
    this.flashlightModel.position.set(0.29, -0.24, -0.44);
    this.camera.add(this.flashlightModel);

    this.tracker = createMotionTrackerDevice();
    this.tracker.group.position.set(-0.34, -0.58, -0.48);
    this.tracker.group.rotation.set(-0.22, 0.32, 0.05);
    this.camera.add(this.tracker.group);

    // Dramatic crimson cutscene light (off during normal play)
    this.cutsceneLight = new THREE.PointLight(0xd92626, 0, 9, 1.5);
    this.scene.add(this.cutsceneLight);

    this.buildShipGeometry();
    this.buildDustParticles();
    this.resetWorldEntities();
    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.initPostProcess();
    this.pushHud(true);
    this.tick();
  }

  private initPostProcess(): void {
    if (this.isSoftwareGl) return;
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    const w = Math.max(1, Math.floor(size.x));
    const h = Math.max(1, Math.floor(size.y));

    const gl = this.renderer.getContext();
    const canHalfFloat =
      Boolean(gl.getExtension('EXT_color_buffer_half_float')) ||
      Boolean(gl.getExtension('EXT_color_buffer_float')) ||
      this.renderer.capabilities.isWebGL2;

    this.postTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.postMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.postTarget.texture },
        uBlurVel: { value: new THREE.Vector2(0, 0) },
        uChroma: { value: 0.0 },
        uExposure: { value: 1.16 },
        uTime: { value: 0.0 },
        uIsHdr: { value: canHalfFloat ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uBlurVel;
        uniform float uChroma;
        uniform float uExposure;
        uniform float uTime;
        uniform float uIsHdr;
        varying vec2 vUv;

        vec3 acesToneMap(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        vec3 sampleScene(vec2 uv) {
          return texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
        }

        void main() {
          float speed = length(uBlurVel);
          vec3 col;

          // Zero-cost crisp path when camera is stationary
          if (speed < 0.00045 && uChroma < 0.0004) {
            col = sampleScene(vUv);
          } else {
            // Subtle edge-weighted directional camera motion blur (7 balanced taps)
            vec2 centerVec = vUv - 0.5;
            float radialWeight = 0.65 + length(centerVec) * 0.85;
            vec2 vel = uBlurVel * radialWeight;

            vec3 acc = vec3(0.0);
            acc += sampleScene(vUv - vel * 0.75) * 0.09;
            acc += sampleScene(vUv - vel * 0.45) * 0.14;
            acc += sampleScene(vUv - vel * 0.2) * 0.18;
            acc += sampleScene(vUv) * 0.18;
            acc += sampleScene(vUv + vel * 0.2) * 0.18;
            acc += sampleScene(vUv + vel * 0.45) * 0.14;
            acc += sampleScene(vUv + vel * 0.75) * 0.09;
            col = acc;

            // Subtle lens chromatic fringe on hard camera whips & chase dread
            float edge = dot(centerVec, centerVec) * 2.2;
            float ca = uChroma * edge;
            if (ca > 0.00015) {
              vec2 caDir = normalize(centerVec + vec2(0.0001));
              float r = sampleScene(vUv + caDir * ca).r;
              float b = sampleScene(vUv - caDir * ca).b;
              col.r = mix(col.r, r, 0.62);
              col.b = mix(col.b, b, 0.62);
            }
          }

          if (uIsHdr > 0.5) {
            col = acesToneMap(col * uExposure);
            col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
          }

          // Ultra-fine organic analog grain to break dark fog banding
          float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0, vec2(12.9898, 78.233))) * 43758.5453);
          col += (n - 0.5) * 0.011;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    this.postScene.add(quad);
  }

  public setVoiceRecordings(list: VoiceRecording[]): void {
    this.recordings = list;
    this.audio.preloadRecordings(list).catch(() => {});
    this.pushHud(true);
  }

  public setPlayerSuit(suit: SuitAppearance): void {
    this.playerSuit = suit;
  }

  public setPlayerName(name: string): void {
    const cleaned = name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 18);
    this.playerName = cleaned || 'Captain';
    this.pushHud(true);
  }

  public setFov(fov: number): void {
    this.baseFov = THREE.MathUtils.clamp(Math.round(fov), 50, 105);
    if (
      this.phase === 'playing' ||
      this.phase === 'chase' ||
      this.phase === 'paused' ||
      this.phase === 'title'
    ) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public setLookSensitivity(mult: number): void {
    this.lookSensitivity = THREE.MathUtils.clamp(mult, 0.25, 2.5);
  }

  private clearIntroRigs(): void {
    if (this.introCaptainRig) {
      this.scene.remove(this.introCaptainRig.root);
      this.introCaptainRig = null;
    }
    if (this.introAlienRig) {
      this.scene.remove(this.introAlienRig.root);
      this.introAlienRig = null;
    }
  }

  private startIntroSequence(): void {
    this.clearIntroRigs();
    this.introTimer = 0;
    this.introPowerDownTriggered = false;
    this.introCrawlSoundTriggered = false;
    this.introProgress = 0;
    this.introCaption = `Capt. ${this.playerName}`;
    this.introSub = 'USV-09 · Main power nominal';

    const hexNum = (hex: string) => parseInt(hex.replace('#', ''), 16);

    // Captain standing at spawn wearing the player's exact chosen suit colors + drawn eyes
    const capRig = createCrewOrMimicRig(this.textures, {
      isMimic: false,
      suitTint: hexNum(this.playerSuit.bodyColor),
      helmetTint: hexNum(this.playerSuit.helmetColor),
      eyeTint: hexNum(this.playerSuit.eyeColor),
      eyeDrawing: this.playerSuit.eyeDrawing,
    });
    capRig.root.position.set(this.playerX, 0, this.playerZ);
    capRig.root.rotation.y = Math.PI; // facing north down the corridor (-Z)
    this.scene.add(capRig.root);
    this.introCaptainRig = capRig;

    // Revealed grotesque alien crawling into the ship from the right shadow corridor
    const alienRig = createCrewOrMimicRig(this.textures, {
      isMimic: true,
      suitTint: 0x3b3532,
      helmetTint: 0x454a50,
      eyeTint: 0xff5a5a,
    });
    alienRig.setRevealFactor(1);
    alienRig.root.position.set(this.playerX + 3.4, -0.36, this.playerZ - 7.8);
    alienRig.root.rotation.y = -Math.PI * 0.55;
    alienRig.alienGroup.rotation.x = 0.85; // hunched low in a crawling posture
    this.scene.add(alienRig.root);
    this.introAlienRig = alienRig;

    // Hide first-person viewmodels & flashlight while camera shows the Captain in 3rd-person
    this.flashlightModel.visible = false;
    this.tracker.group.visible = false;
    this.flashlight.intensity = 0;

    // Start the ship clearly powered ON before the alien cuts the lights
    this.hemiLight.color.setHex(0x8aa0ba);
    this.hemiLight.groundColor.setHex(0x282d35);
    this.hemiLight.intensity = 0.72;
    this.sceneFog.density = 0.028;

    this.phase = 'intro_cutscene';
    this.prevCamYaw = this.camera.rotation.y;
    this.prevCamPitch = this.camera.rotation.x;
    this.blurVelX = 0;
    this.blurVelY = 0;
    this.flashLagX = 0;
    this.flashLagY = 0;
    this.pushHud(true);
  }

  public skipIntro(): void {
    if (this.phase !== 'intro_cutscene') return;
    this.finishIntroToFirstPerson();
  }

  private finishIntroToFirstPerson(): void {
    this.clearIntroRigs();
    this.introCaption = null;
    this.introSub = null;
    this.introProgress = 1;

    // Restore derelict blackout lighting and fog
    this.hemiLight.color.setHex(0x131a24);
    this.hemiLight.groundColor.setHex(0x060304);
    this.hemiLight.intensity = 0.13;
    this.sceneFog.density = 0.095;
    this.cutsceneLight.intensity = 0;

    // Snap camera seamlessly into first-person Captain position
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(this.playerX, 1.66, this.playerZ);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(0, 0, 0);
    this.playerYaw = 0;
    this.playerPitch = 0;
    this.prevCamYaw = 0;
    this.prevCamPitch = 0;
    this.blurVelX = 0;
    this.blurVelY = 0;
    this.flashLagX = 0;
    this.flashLagY = 0;
    this.bobAmp = 0.008;
    this.bobFreq = 1.4;
    this.headBobPhase = 0;
    this.currentMoveSpeed = 3.25;
    this.stamina = 1.0;
    this.staminaExhausted = false;

    this.flashlightModel.visible = true;
    this.flashlightOn = true;
    this.audio.playFlashlightClick(true);

    this.phase = 'playing';
    this.showControlsHint = true;
    this.controlsHintTimer = 7.5;
    this.requestPointerLockSafe();
    this.pushHud(true);
  }

  private clearVictoryStage(): void {
    if (this.victoryGroup) {
      this.victoryGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else if (obj.material) {
            obj.material.dispose();
          }
        }
      });
      this.scene.remove(this.victoryGroup);
      this.victoryGroup = null;
    }
    this.victoryCrew = [];
    this.victoryAlien = null;
    this.victoryShotgun = null;
    this.victoryPumpForend = null;
    this.victoryMuzzleLight = null;
    this.victoryMuzzleFlash = null;
    this.victoryDoorL = null;
    this.victoryDoorR = null;
    this.victoryBreakerLever = null;
    this.victoryBeaconMat = null;
    this.victoryStripMats = [];
    this.victoryBayLight = null;
    this.victorySpaceLight = null;
    this.victorySparks = null;
    this.victorySparkVel = null;
    this.victorySmokePuff = null;
  }

  private startVictoryCutscene(): void {
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.clearIntroRigs();
    this.clearVictoryStage();

    this.audio.unlock();
    this.audio.updateChaseTension(0, this.elapsedTime);
    this.audio.playRescueChord();

    this.flashlightModel.visible = false;
    this.tracker.group.visible = false;
    this.flashlight.intensity = 0;
    this.cutsceneLight.intensity = 0;
    this.caption = null;
    this.rescueFlashText = null;

    this.victoryTimer = 0;
    this.victoryFlags = {
      poweredUp: false,
      shot1: false,
      pump1: false,
      shot2: false,
      doorOpen: false,
      thrown: false,
      doorClose: false,
    };
    this.introProgress = 0;
    this.introCaption = 'Restoring ship power';
    this.introSub = 'USV-09 · Airlock Bay 01';

    const OZ = -240;
    const bay = new THREE.Group();
    bay.position.set(0, 0, OZ);
    this.scene.add(bay);
    this.victoryGroup = bay;

    // Industrial deck floor, ceiling, and bulkhead walls
    const steelWallMat = new THREE.MeshStandardMaterial({
      color: 0x3b444f,
      roughness: 0.62,
      metalness: 0.55,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x2a313a,
      roughness: 0.72,
      metalness: 0.42,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x1b2026,
      roughness: 0.5,
      metalness: 0.72,
    });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), floorMat);
    floor.rotation.x = -Math.PI / 2;
    bay.add(floor);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), trimMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 4.2;
    bay.add(ceiling);

    // Side & rear walls
    const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.4, 14), steelWallMat);
    wallL.position.set(-6.2, 2.2, 0);
    bay.add(wallL);
    const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.4, 14), steelWallMat);
    wallR.position.set(6.2, 2.2, 0);
    bay.add(wallR);
    const wallBack = new THREE.Mesh(new THREE.BoxGeometry(13, 4.4, 0.4), steelWallMat);
    wallBack.position.set(0, 2.2, 6.2);
    bay.add(wallBack);

    // North bulkhead wall framing the Airlock Hatch (opening 3.8m wide x 3.0m tall)
    const nWallL = new THREE.Mesh(new THREE.BoxGeometry(4.6, 4.4, 0.6), steelWallMat);
    nWallL.position.set(-4.2, 2.2, -5.2);
    bay.add(nWallL);
    const nWallR = new THREE.Mesh(new THREE.BoxGeometry(4.6, 4.4, 0.6), steelWallMat);
    nWallR.position.set(4.2, 2.2, -5.2);
    bay.add(nWallR);
    const nWallTop = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.4, 0.6), trimMat);
    nWallTop.position.set(0, 3.7, -5.2);
    bay.add(nWallTop);

    // Hazard stripe frame around airlock
    const hazardMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.48,
      metalness: 0.25,
    });
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.0, 0.72), hazardMat);
    frameL.position.set(-1.95, 1.5, -5.2);
    const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.0, 0.72), hazardMat);
    frameR.position.set(1.95, 1.5, -5.2);
    const frameT = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.18, 0.72), hazardMat);
    frameT.position.set(0, 3.02, -5.2);
    bay.add(frameL, frameR, frameT);

    // Sliding twin airlock doors
    const doorMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.42,
      metalness: 0.72,
    });
    const doorL = new THREE.Mesh(new THREE.BoxGeometry(1.94, 3.0, 0.34), doorMat);
    doorL.position.set(-0.97, 1.5, -5.2);
    const doorR = new THREE.Mesh(new THREE.BoxGeometry(1.94, 3.0, 0.34), doorMat);
    doorR.position.set(0.97, 1.5, -5.2);
    bay.add(doorL, doorR);
    this.victoryDoorL = doorL;
    this.victoryDoorR = doorR;

    // Airlock status beacon strip
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4040 });
    const beaconBar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.14, 0.12), beaconMat);
    beaconBar.position.set(0, 3.3, -4.85);
    bay.add(beaconBar);
    this.victoryBeaconMat = beaconMat;

    // Deep starry space void backdrop beyond the airlock
    const spaceBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 12),
      new THREE.MeshBasicMaterial({ color: 0x02030a }),
    );
    spaceBackdrop.position.set(0, 2.0, -14.5);
    bay.add(spaceBackdrop);

    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 16;
      starPos[i * 3 + 1] = -2 + Math.random() * 9;
      starPos[i * 3 + 2] = -14.2 + Math.random() * 0.6;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xe6f0ff, size: 0.085, sizeAttenuation: true }),
    );
    bay.add(stars);

    // Subtle glowing blue planet rim visible through the open airlock
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(4.2, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0x1e4068 }),
    );
    planet.position.set(3.2, -3.4, -13.6);
    bay.add(planet);

    // Ceiling light strips (start dim red, blaze crisp white when crew flips breaker)
    this.victoryStripMats = [];
    for (const sz of [-2.4, 0.8, 3.6]) {
      const sMat = new THREE.MeshBasicMaterial({ color: 0x4b1515 });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.08, 0.34), sMat);
      strip.position.set(0, 4.14, sz);
      bay.add(strip);
      this.victoryStripMats.push(sMat);
    }

    // Wall Power Breaker Console on the left wall
    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.45, 0.9), trimMat);
    consoleBox.position.set(-5.78, 1.45, -1.6);
    bay.add(consoleBox);
    const panelScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.45, 0.56),
      new THREE.MeshBasicMaterial({ color: 0xd97706 }),
    );
    panelScreen.position.set(-5.55, 1.82, -1.6);
    bay.add(panelScreen);
    const leverMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.4 });
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), leverMat);
    lever.position.set(-5.52, 1.38, -1.6);
    lever.rotation.z = -0.55;
    bay.add(lever);
    this.victoryBreakerLever = lever;

    // Sparks burst near breaker panel
    const sparkCount = 48;
    const spPos = new Float32Array(sparkCount * 3);
    const spVel = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      spPos[i * 3] = -5.45;
      spPos[i * 3 + 1] = 1.5;
      spPos[i * 3 + 2] = -1.6;
      spVel[i * 3] = 1.2 + Math.random() * 2.5;
      spVel[i * 3 + 1] = 0.8 + Math.random() * 2.8;
      spVel[i * 3 + 2] = (Math.random() - 0.5) * 3.0;
    }
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    const sparks = new THREE.Points(
      spGeo,
      new THREE.PointsMaterial({ color: 0xffd27d, size: 0.09, transparent: true, opacity: 0 }),
    );
    bay.add(sparks);
    this.victorySparks = sparks;
    this.victorySparkVel = spVel;

    // Bay lighting (starts dim emergency red, jumps bright white on power-up)
    const bayLight = new THREE.PointLight(0xd93832, 8, 22, 1.2);
    bayLight.position.set(0, 3.6, 0.4);
    bay.add(bayLight);
    this.victoryBayLight = bayLight;

    const spaceLight = new THREE.PointLight(0x88b8ff, 0, 14, 1.3);
    spaceLight.position.set(0, 2.2, -7.2);
    bay.add(spaceLight);
    this.victorySpaceLight = spaceLight;

    // Muzzle flash light & volumetric flash sprite
    const muzLight = new THREE.PointLight(0xffb85c, 0, 16, 1.4);
    muzLight.position.set(0.32, 1.42, -0.35);
    bay.add(muzLight);
    this.victoryMuzzleLight = muzLight;

    const flashMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.9, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe49e, transparent: true, opacity: 0 }),
    );
    flashMesh.rotation.x = -Math.PI / 2;
    flashMesh.position.set(0.28, 1.38, -0.5);
    bay.add(flashMesh);
    this.victoryMuzzleFlash = flashMesh;

    const smokePuff = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0 }),
    );
    smokePuff.position.set(0.28, 1.42, -0.65);
    bay.add(smokePuff);
    this.victorySmokePuff = smokePuff;

    const hexNum = (hex: string) => parseInt(hex.replace('#', ''), 16);

    // 5 surviving crewmates:
    // [0] Engineer at the breaker console
    // [1] Captain (player's suit colors) wielding the pump shotgun
    // [2] & [3] Security crew who rush forward to throw the alien out the airlock
    // [4] Crewmate watching & celebrating once the airlock seals
    const crewPresets = [
      { suit: 0x526e7a, helm: 0x4e5861, eye: 0x7bf0b8 },
      { suit: hexNum(this.playerSuit.bodyColor), helm: hexNum(this.playerSuit.helmetColor), eye: hexNum(this.playerSuit.eyeColor) },
      { suit: 0x56664c, helm: 0x3f594b, eye: 0xffcf70 },
      { suit: 0x8f744c, helm: 0xb5a892, eye: 0xe8f3f8 },
      { suit: 0x7d3e34, helm: 0x6e342d, eye: 0x80caff },
    ];

    this.victoryCrew = crewPresets.map((p, idx) => {
      const rig = createCrewOrMimicRig(this.textures, {
        isMimic: false,
        suitTint: p.suit,
        helmetTint: p.helm,
        eyeTint: p.eye,
        eyeDrawing: idx === 1 ? this.playerSuit.eyeDrawing : undefined,
      });
      bay.add(rig.root);
      return rig;
    });

    this.victoryCrew[0].root.position.set(-4.65, 0, -1.6);
    this.victoryCrew[0].root.rotation.y = -Math.PI / 2;

    this.victoryCrew[1].root.position.set(0.0, 0, 1.35);
    this.victoryCrew[1].root.rotation.y = Math.PI;

    this.victoryCrew[2].root.position.set(-1.55, 0, 2.0);
    this.victoryCrew[2].root.rotation.y = Math.PI;

    this.victoryCrew[3].root.position.set(1.55, 0, 2.0);
    this.victoryCrew[3].root.rotation.y = Math.PI;

    this.victoryCrew[4].root.position.set(2.9, 0, 0.8);
    this.victoryCrew[4].root.rotation.y = Math.PI + 0.45;

    // Detailed 3D pump-action shotgun held by the Captain
    const shotgun = new THREE.Group();
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.32, metalness: 0.85 });
    const gunWood = new THREE.MeshStandardMaterial({ color: 0x5c3721, roughness: 0.68, metalness: 0.08 });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.72, 10), gunMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, 0.56);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.58, 10), gunMetal);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -0.028, 0.48);
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.092, 0.24), gunMetal);
    receiver.position.set(0, 0, 0.14);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.1, 0.28), gunWood);
    stock.position.set(0, -0.035, -0.08);
    stock.rotation.x = 0.12;
    const pumpForend = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.062, 0.19), gunWood);
    pumpForend.position.set(0, -0.032, 0.48);
    shotgun.add(barrel, tube, receiver, stock, pumpForend);
    shotgun.position.set(0.26, 1.36, 0.16);
    this.victoryCrew[1].root.add(shotgun);
    this.victoryShotgun = shotgun;
    this.victoryPumpForend = pumpForend;

    // Revealed alien cornered in front of the airlock doors
    const alien = createCrewOrMimicRig(this.textures, {
      isMimic: true,
      suitTint: 0x3b3532,
      helmetTint: 0x454a50,
      eyeTint: 0xff4a4a,
    });
    alien.setRevealFactor(1);
    alien.root.position.set(0, 0, -3.55);
    alien.root.rotation.y = 0;
    bay.add(alien.root);
    this.victoryAlien = alien;

    this.hemiLight.color.setHex(0x2d181a);
    this.hemiLight.groundColor.setHex(0x0b0506);
    this.hemiLight.intensity = 0.28;
    this.sceneFog.density = 0.042;
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();

    this.phase = 'victory_cutscene';
    this.prevCamYaw = this.camera.rotation.y;
    this.prevCamPitch = this.camera.rotation.x;
    this.blurVelX = 0;
    this.blurVelY = 0;
    this.flashLagX = 0;
    this.flashLagY = 0;
    this.pushHud(true);
  }

  public skipVictoryCutscene(): void {
    if (this.phase !== 'victory_cutscene') return;
    this.finishVictoryToEscaped();
  }

  private finishVictoryToEscaped(): void {
    this.clearVictoryStage();
    this.introCaption = null;
    this.introSub = null;
    this.introProgress = 1;
    this.hemiLight.color.setHex(0x9fb4c9);
    this.hemiLight.groundColor.setHex(0x2d3748);
    this.hemiLight.intensity = 0.65;
    this.sceneFog.density = 0.025;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(this.playerX, 1.66, this.playerZ);
    this.camera.rotation.set(0, 0, 0);
    this.prevCamYaw = 0;
    this.prevCamPitch = 0;
    this.blurVelX = 0;
    this.blurVelY = 0;
    this.phase = 'escaped';
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.pushHud(true);
  }

  private updateVictoryCutscene(dt: number): void {
    const bay = this.victoryGroup;
    const alien = this.victoryAlien;
    const cap = this.victoryCrew[1];
    const eng = this.victoryCrew[0];
    const c2 = this.victoryCrew[2];
    const c3 = this.victoryCrew[3];
    const c4 = this.victoryCrew[4];
    if (!bay || !alien || !cap || !eng || !c2 || !c3 || !c4) {
      this.finishVictoryToEscaped();
      return;
    }

    this.victoryTimer += dt;
    const t = this.victoryTimer;
    const duration = 11.4;
    this.introProgress = THREE.MathUtils.clamp(t / duration, 0, 1);

    const OZ = -240;
    const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
    const easeInOut = (x: number) => {
      const c = Math.min(1, Math.max(0, x));
      return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
    };

    // Animate breaker sparks
    if (this.victorySparks && this.victorySparkVel) {
      const spMat = this.victorySparks.material as THREE.PointsMaterial;
      if (t >= 0.85 && t < 2.2) {
        const u = (t - 0.85) / 1.35;
        spMat.opacity = Math.max(0, 1 - u);
        const attr = this.victorySparks.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          const dtSp = dt * (1 - u * 0.4);
          attr.setXYZ(
            i,
            attr.getX(i) + this.victorySparkVel[i * 3] * dtSp,
            attr.getY(i) + (this.victorySparkVel[i * 3 + 1] - 4.8 * u) * dtSp,
            attr.getZ(i) + this.victorySparkVel[i * 3 + 2] * dtSp,
          );
        }
        attr.needsUpdate = true;
      } else {
        spMat.opacity = 0;
      }
    }

    // Phase 1 (0.0 -> 2.6s): Engineer flips the breaker & ship lights + power come roaring back on
    if (t >= 0.85 && !this.victoryFlags.poweredUp) {
      this.victoryFlags.poweredUp = true;
      this.audio.playPowerUpSequence();
      this.introCaption = 'Main power restored';
      this.introSub = 'Engines spinning back online';
      this.pushHud(true);
    }
    if (t >= 0.85 && this.victoryBreakerLever) {
      this.victoryBreakerLever.rotation.z = THREE.MathUtils.damp(this.victoryBreakerLever.rotation.z, 0.65, 14, dt);
    }
    if (this.victoryBayLight) {
      if (t < 0.85) {
        this.victoryBayLight.color.setHex(0xc92c28);
        this.victoryBayLight.intensity = 6.5 + Math.sin(t * 14) * 1.4;
      } else if (t < 2.15) {
        const u = (t - 0.85) / 1.3;
        const flick = Math.sin(t * 42) > -0.25 ? 1 : 0.3;
        this.victoryBayLight.color.setHex(0xedf4ff);
        this.victoryBayLight.intensity = THREE.MathUtils.lerp(8, 30, easeOut(u)) * flick;
        this.hemiLight.color.setHex(0x9cb2c9);
        this.hemiLight.intensity = THREE.MathUtils.lerp(0.28, 0.88, easeOut(u));
        this.sceneFog.density = THREE.MathUtils.lerp(0.042, 0.015, easeOut(u));
        this.victoryStripMats.forEach((m) => m.color.setHex(flick > 0.5 ? 0xf1f5f9 : 0x334155));
      } else {
        this.victoryBayLight.color.setHex(0xf1f6ff);
        this.victoryBayLight.intensity = 28;
        this.victoryStripMats.forEach((m) => m.color.setHex(0xf8fafc));
      }
    }

    // Engineer lifts right arm to flip breaker then turns to watch the alien
    if (t < 2.0) {
      eng.rightArm.rotation.x = t < 0.85 ? -1.45 + Math.sin(t * 5) * 0.1 : -0.9;
      eng.updateAnimation(this.elapsedTime, 0, false, false, false, false);
    } else {
      const turn = easeOut((t - 2.0) / 0.8);
      eng.root.rotation.y = THREE.MathUtils.lerp(-Math.PI / 2, -Math.PI * 0.72, turn);
      eng.updateAnimation(this.elapsedTime, 0, false, false, false, false);
    }

    // Captain aims the shotgun steadily once the lights come up
    const aimRaise = t < 2.2 ? 0 : easeOut((t - 2.2) / 0.7);
    if (this.victoryShotgun) {
      let recoilZ = 0;
      let recoilX = 0;
      if (t >= 4.75 && t < 5.25) {
        const u = (t - 4.75) / 0.5;
        recoilZ = -Math.sin(u * Math.PI) * 0.18;
        recoilX = -Math.sin(u * Math.PI) * 0.22;
      } else if (t >= 5.95 && t < 6.45) {
        const u = (t - 5.95) / 0.5;
        recoilZ = -Math.sin(u * Math.PI) * 0.2;
        recoilX = -Math.sin(u * Math.PI) * 0.24;
      }
      this.victoryShotgun.position.set(0.26, 1.32 + aimRaise * 0.06, 0.14 + recoilZ);
      this.victoryShotgun.rotation.set(recoilX, 0, 0);
    }
    if (this.victoryPumpForend) {
      let slide = 0;
      if (t >= 5.3 && t < 5.75) {
        slide = -Math.sin(((t - 5.3) / 0.45) * Math.PI) * 0.13;
      }
      this.victoryPumpForend.position.z = 0.48 + slide;
    }

    // Shotgun events
    if (t >= 3.2 && t < 4.75 && this.introCaption !== 'Alien cornered at airlock') {
      this.introCaption = 'Alien cornered at airlock';
      this.introSub = `Capt. ${this.playerName} · Weapons hot`;
      this.pushHud(true);
    }
    if (t >= 4.75 && !this.victoryFlags.shot1) {
      this.victoryFlags.shot1 = true;
      this.audio.playShotgunBlast();
      this.audio.playAlienPainScreech();
      triggerGamepadRumble(0.45, 0.9, 240);
      this.introCaption = 'Clear the deck';
      this.introSub = 'Direct hit';
      this.pushHud(true);
    }
    if (t >= 5.35 && !this.victoryFlags.pump1) {
      this.victoryFlags.pump1 = true;
      this.audio.playShotgunPump();
    }
    if (t >= 5.95 && !this.victoryFlags.shot2) {
      this.victoryFlags.shot2 = true;
      this.audio.playShotgunBlast();
      this.audio.playAlienPainScreech();
      triggerGamepadRumble(0.5, 0.95, 260);
    }

    // Muzzle flash & smoke puff decay
    const flash1 = t >= 4.75 && t < 4.94 ? 1 - (t - 4.75) / 0.19 : 0;
    const flash2 = t >= 5.95 && t < 6.14 ? 1 - (t - 5.95) / 0.19 : 0;
    const flashAmt = Math.max(flash1, flash2);
    if (this.victoryMuzzleLight) {
      this.victoryMuzzleLight.intensity = flashAmt * 42;
      this.victoryMuzzleLight.position.set(-0.26, 1.4, cap.root.position.z - 1.05);
    }
    if (this.victoryMuzzleFlash) {
      (this.victoryMuzzleFlash.material as THREE.MeshBasicMaterial).opacity = flashAmt * 0.95;
      const worldTipZ = cap.root.position.z - 1.05;
      this.victoryMuzzleFlash.position.set(-0.26, 1.38, worldTipZ);
      this.victoryMuzzleFlash.scale.setScalar(0.8 + flashAmt * 0.85);
    }
    if (this.victorySmokePuff) {
      const sMat = this.victorySmokePuff.material as THREE.MeshBasicMaterial;
      const smokeU = t >= 5.95 ? (t - 5.95) / 1.1 : t >= 4.75 ? (t - 4.75) / 0.85 : 2;
      if (smokeU >= 0 && smokeU < 1) {
        sMat.opacity = (1 - smokeU) * 0.45;
        this.victorySmokePuff.position.set(-0.26, 1.4 + smokeU * 0.4, cap.root.position.z - 1.08 - smokeU * 0.5);
        this.victorySmokePuff.scale.setScalar(0.8 + smokeU * 2.1);
      } else {
        sMat.opacity = 0;
      }
    }

    // Captain arms holding the shotgun
    cap.rightArm.rotation.x = THREE.MathUtils.lerp(-0.4, -1.38, aimRaise);
    cap.leftArm.rotation.x = THREE.MathUtils.lerp(-0.4, -1.25, aimRaise);
    cap.leftArm.rotation.z = THREE.MathUtils.lerp(0, -0.35, aimRaise);

    // Phase 3 (6.5 -> 9.4s): Open airlock doors, two crew heave & throw alien into deep space
    if (t >= 6.55 && !this.victoryFlags.doorOpen) {
      this.victoryFlags.doorOpen = true;
      this.audio.playAirlockSequence(true);
      this.introCaption = 'Airlock opening';
      this.introSub = 'Expelling hostile from USV-09';
      this.pushHud(true);
    }
    if (t >= 7.75 && !this.victoryFlags.thrown) {
      this.victoryFlags.thrown = true;
      this.audio.playAlienPainScreech();
      this.introCaption = 'Hostile ejected';
      this.introSub = 'Sealing outer hatch';
      this.pushHud(true);
    }
    if (t >= 9.25 && !this.victoryFlags.doorClose) {
      this.victoryFlags.doorClose = true;
      this.audio.playAirlockSequence(false);
      this.introCaption = 'USV-09 secured';
      this.introSub = 'All five crew accounted for';
      this.pushHud(true);
    }

    // Airlock door slide animation
    let doorOpenAmt = 0;
    if (t >= 6.55 && t < 7.65) {
      doorOpenAmt = easeInOut((t - 6.55) / 1.1);
    } else if (t >= 7.65 && t < 9.25) {
      doorOpenAmt = 1;
    } else if (t >= 9.25 && t < 10.2) {
      doorOpenAmt = 1 - easeInOut((t - 9.25) / 0.95);
    }
    if (this.victoryDoorL && this.victoryDoorR) {
      this.victoryDoorL.position.x = -0.97 - doorOpenAmt * 1.92;
      this.victoryDoorR.position.x = 0.97 + doorOpenAmt * 1.92;
    }
    if (this.victorySpaceLight) {
      this.victorySpaceLight.intensity = doorOpenAmt * 14;
    }
    if (this.victoryBeaconMat) {
      if (t >= 9.5) {
        this.victoryBeaconMat.color.setHex(0x34d399);
      } else if (doorOpenAmt > 0.05) {
        this.victoryBeaconMat.color.setHex(Math.sin(t * 14) > 0 ? 0xf59e0b : 0xef4444);
      } else if (this.victoryFlags.poweredUp) {
        this.victoryBeaconMat.color.setHex(0x38bdf8);
      }
    }

    // Crew #2 & #3 stride up to grab the stunned alien & shove it straight out into space
    if (t < 6.7) {
      c2.updateAnimation(this.elapsedTime, 0, false, false, false, false);
      c3.updateAnimation(this.elapsedTime, 0, false, false, false, false);
    } else if (t < 7.6) {
      const u = easeInOut((t - 6.7) / 0.9);
      c2.root.position.set(THREE.MathUtils.lerp(-1.55, -0.78, u), 0, THREE.MathUtils.lerp(2.0, -3.55, u));
      c3.root.position.set(THREE.MathUtils.lerp(1.55, 0.78, u), 0, THREE.MathUtils.lerp(2.0, -3.55, u));
      c2.updateAnimation(this.elapsedTime, 2.2, false, false, false, false);
      c3.updateAnimation(this.elapsedTime, 2.2, false, false, false, false);
    } else if (t < 8.4) {
      const u = easeOut((t - 7.6) / 0.55);
      c2.root.position.z = THREE.MathUtils.lerp(-3.55, -4.25, u);
      c3.root.position.z = THREE.MathUtils.lerp(-3.55, -4.25, u);
      c2.leftArm.rotation.x = -1.65;
      c2.rightArm.rotation.x = -1.65;
      c3.leftArm.rotation.x = -1.65;
      c3.rightArm.rotation.x = -1.65;
    } else {
      const u = easeOut((t - 8.4) / 0.9);
      c2.root.position.set(THREE.MathUtils.lerp(-0.78, -1.35, u), 0, THREE.MathUtils.lerp(-4.25, -1.8, u));
      c3.root.position.set(THREE.MathUtils.lerp(0.78, 1.35, u), 0, THREE.MathUtils.lerp(-4.25, -1.8, u));
      c2.root.rotation.y = THREE.MathUtils.lerp(Math.PI, 0.25, u);
      c3.root.rotation.y = THREE.MathUtils.lerp(Math.PI, -0.25, u);
      c2.updateAnimation(this.elapsedTime, u < 0.9 ? 1.4 : 0, false, false, false, false);
      c3.updateAnimation(this.elapsedTime, u < 0.9 ? 1.4 : 0, false, false, false, false);
    }
    c4.updateAnimation(this.elapsedTime, 0, false, false, t > 9.4, false);

    // Alien animation: snarling -> blasted backwards -> dragged -> hurled tumbling into deep space
    if (t < 4.75) {
      alien.root.position.set(0, 0, -3.55 + Math.sin(t * 2.4) * 0.08);
      alien.alienGroup.rotation.x = 0.2 + Math.sin(t * 4.5) * 0.08;
      alien.updateAnimation(this.elapsedTime, 0.4, true, true, false, false);
    } else if (t < 5.95) {
      const u = easeOut((t - 4.75) / 0.45);
      alien.root.position.set(0, Math.sin(u * Math.PI) * 0.22, THREE.MathUtils.lerp(-3.55, -4.08, u));
      alien.alienGroup.rotation.x = -0.35 * (1 - u * 0.5);
      alien.root.rotation.z = Math.sin(u * Math.PI) * 0.16;
    } else if (t < 7.6) {
      const u = easeOut((t - 5.95) / 0.5);
      alien.root.position.set(0, Math.sin(u * Math.PI) * 0.25, THREE.MathUtils.lerp(-4.08, -4.35, u));
      alien.alienGroup.rotation.x = -0.58;
      alien.root.rotation.z = 0.18;
    } else if (t < 7.78) {
      alien.root.position.y = 0.25 + (t - 7.6) * 2.2;
      alien.root.position.z = -4.35 - (t - 7.6) * 4.0;
    } else {
      const ft = t - 7.78;
      alien.root.position.set(Math.sin(ft * 1.4) * 0.4, 0.72 + ft * 0.95, -5.05 - ft * 6.8);
      alien.root.rotation.set(ft * 3.1, ft * 2.4, ft * 2.8);
      const shrink = Math.max(0.18, 1 - ft * 0.22);
      alien.root.scale.setScalar(shrink);
    }

    // Dynamic cinematic camera shots + shotgun recoil shake
    let shake = 0;
    if (t >= 4.75 && t < 5.05) shake = (1 - (t - 4.75) / 0.3) * 0.18;
    if (t >= 5.95 && t < 6.28) shake = (1 - (t - 5.95) / 0.33) * 0.22;
    const sx = (Math.random() - 0.5) * shake;
    const sy = (Math.random() - 0.5) * shake;

    if (t < 2.6) {
      const u = easeInOut(t / 2.6);
      this.camera.position.set(
        THREE.MathUtils.lerp(-1.9, -0.7, u) + sx,
        THREE.MathUtils.lerp(1.55, 1.85, u) + sy,
        OZ + THREE.MathUtils.lerp(1.8, 3.6, u),
      );
      this.camera.lookAt(THREE.MathUtils.lerp(-4.9, -0.5, u), 1.48, OZ + THREE.MathUtils.lerp(-1.6, -2.5, u));
    } else if (t < 6.5) {
      const u = easeInOut((t - 2.6) / 3.9);
      this.camera.position.set(
        THREE.MathUtils.lerp(-1.65, -1.08, u) + sx,
        THREE.MathUtils.lerp(1.62, 1.48, u) + sy,
        OZ + THREE.MathUtils.lerp(3.05, 2.55, u),
      );
      this.camera.lookAt(-0.1, 1.36, OZ - 2.5);
    } else if (t < 9.3) {
      const u = easeInOut((t - 6.5) / 2.8);
      this.camera.position.set(
        THREE.MathUtils.lerp(2.75, 0.9, u),
        THREE.MathUtils.lerp(1.95, 1.72, u),
        OZ + THREE.MathUtils.lerp(-0.2, 0.85, u),
      );
      this.camera.lookAt(0, 1.45, OZ - 6.6);
    } else {
      const u = easeOut((t - 9.3) / 2.1);
      this.camera.position.set(
        THREE.MathUtils.lerp(0.9, 0.0, u),
        THREE.MathUtils.lerp(1.72, 2.35, u),
        OZ + THREE.MathUtils.lerp(0.85, 4.4, u),
      );
      this.camera.lookAt(0, 1.45, OZ - 1.2);
    }

    if (t >= duration) {
      this.finishVictoryToEscaped();
    }
  }

  public setMultiplayerHandler(handler: (action: MpActionPayload) => void): void {
    this.mpActionHandler = handler;
  }

  public setMultiplayerCommsHandlers(handlers: {
    onVoiceChunk?: (data: string, sampleRate: number) => void;
    onMicState?: (active: boolean) => void;
    onEmote?: (emote: PlayerEmote) => void;
  }): void {
    this.mpCommsHandlers = handlers;
  }

  public setChatOpen(open: boolean): void {
    if (!this.mpActive) {
      this.chatOpen = false;
      return;
    }
    this.chatOpen = open;
    if (open) {
      this.keys.clear();
      this.dragging = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } else if (this.phase === 'playing' || this.phase === 'chase') {
      this.gamepad.syncEdgeState();
      this.requestPointerLockSafe();
    }
    this.pushHud(true);
  }

  public async toggleLiveMic(): Promise<void> {
    if (!this.mpActive) return;
    if (this.mpMicEnabled) {
      this.audio.stopLiveMic();
      this.mpMicEnabled = false;
      this.mpMicSpeaking = false;
      this.mpCommsHandlers.onMicState?.(false);
      this.pushHud(true);
      return;
    }
    const ok = await this.audio.startLiveMic(
      (pcmBase64, sampleRate) => {
        this.mpCommsHandlers.onVoiceChunk?.(pcmBase64, sampleRate);
      },
      (speaking) => {
        this.mpMicSpeaking = speaking;
        this.mpCommsHandlers.onMicState?.(speaking);
        this.pushHud(true);
      },
    );
    this.mpMicEnabled = ok;
    if (!ok) {
      this.rescueFlashText = 'Mic unavailable';
      this.rescueFlashTimer = 2.0;
    }
    this.pushHud(true);
  }

  public triggerEmote(emote: PlayerEmote): void {
    if (!this.mpActive || !this.mpLocalAlive) return;
    if (this.phase !== 'playing' && this.phase !== 'chase') return;
    this.mpActiveEmote = emote;
    this.mpEmoteTimer = 2.2;
    this.mpCommsHandlers.onEmote?.(emote);
    this.pushHud(true);
  }

  public applyRemotePlayerEmote(playerId: string, emote: PlayerEmote): void {
    const rp = this.mpRemotePlayers.get(playerId);
    if (!rp) return;
    rp.emote = emote;
    rp.emoteTimer = 2.4;
  }

  public applyRemotePlayerMicState(playerId: string, active: boolean): void {
    const rp = this.mpRemotePlayers.get(playerId);
    if (!rp) return;
    rp.micActive = active;
    if (active) rp.speakingTimer = Math.max(rp.speakingTimer, 0.5);
  }

  public applyRemoteVoiceChunk(playerId: string, pcmBase64: string, sampleRate: number): void {
    const rp = this.mpRemotePlayers.get(playerId);
    const wx = rp ? rp.x : this.playerX;
    const wz = rp ? rp.z : this.playerZ;
    if (rp) {
      rp.micActive = true;
      rp.speakingTimer = 0.65;
    }
    this.audio.playRemoteVoiceChunk(playerId, pcmBase64, sampleRate, wx, 1.65, wz);
  }

  private clearRemotePlayers(): void {
    for (const rp of this.mpRemotePlayers.values()) {
      this.scene.remove(rp.rig.root);
    }
    this.mpRemotePlayers.clear();
    this.mpNearbyTag = null;
    for (const pl of this.mpRemoteLights) {
      pl.intensity = 0;
    }
  }

  private ensureRemotePlayer(info: RoomPlayerInfo): RemotePlayerVisual {
    const existing = this.mpRemotePlayers.get(info.id);
    if (existing) {
      existing.name = info.name;
      existing.alive = info.alive;
      existing.targetX = info.x;
      existing.targetZ = info.z;
      existing.targetYaw = info.yaw;
      existing.speed = info.speed;
      existing.flashlightOn = info.flashlightOn;
      existing.trackerUp = Boolean(info.trackerUp);
      existing.micActive = Boolean(info.micActive);
      existing.rig.setHeldTools(true, existing.flashlightOn, existing.trackerUp);
      existing.rig.root.visible = info.alive;
      return existing;
    }

    const hexNum = (hex: string) => parseInt(hex.replace('#', ''), 16);
    const rig = createCrewOrMimicRig(this.textures, {
      isMimic: false,
      suitTint: hexNum(info.suit.bodyColor),
      helmetTint: hexNum(info.suit.helmetColor),
      eyeTint: hexNum(info.suit.eyeColor),
      eyeDrawing: info.suit.eyeDrawing,
      showHeldTools: true,
    });
    const ps = gridToWorld(this.map.playerSpawn.x, this.map.playerSpawn.z);
    const startX = info.x === 0 && info.z === 0 ? ps.x : info.x;
    const startZ = info.x === 0 && info.z === 0 ? ps.z : info.z;
    rig.root.position.set(startX, 0, startZ);
    rig.root.rotation.y = info.yaw;
    rig.setHeldTools(true, info.flashlightOn, Boolean(info.trackerUp));
    rig.root.visible = info.alive;
    this.scene.add(rig.root);

    const visual: RemotePlayerVisual = {
      id: info.id,
      name: info.name,
      rig,
      alive: info.alive,
      x: startX,
      z: startZ,
      yaw: info.yaw,
      targetX: startX,
      targetZ: startZ,
      targetYaw: info.yaw,
      turnVel: 0,
      speed: info.speed,
      flashlightOn: info.flashlightOn,
      trackerUp: Boolean(info.trackerUp),
      emote: null,
      emoteTimer: 0,
      micActive: Boolean(info.micActive),
      speakingTimer: 0,
      suit: info.suit,
    };
    this.mpRemotePlayers.set(info.id, visual);
    return visual;
  }

  public enterMultiplayerMatch(room: RoomSnapshot): void {
    this.audio.unlock();
    this.mpActive = true;
    this.mpRoomCode = room.code;
    this.mpSelfId = room.youId;
    this.mpHostId = room.hostId;
    this.mpEndReason = null;
    this.mpTotalPlayers = room.players.length;
    this.mpLocalAlive = true;
    this.chatOpen = false;
    this.mpActiveEmote = null;
    this.mpEmoteTimer = 0;
    this.mpMimicAuthority.clear();
    this.runNumber = room.runNumber;

    this.resetWorldEntities(room.matchConfig);

    // Offset player spawn slightly so teammates don't stack on top of each other
    const selfIdx = Math.max(0, room.players.findIndex((p) => p.id === room.youId));
    const offsetAngle = (selfIdx / Math.max(1, room.players.length)) * Math.PI * 2;
    const ox = room.players.length > 1 ? Math.cos(offsetAngle) * 0.9 : 0;
    const oz = room.players.length > 1 ? Math.sin(offsetAngle) * 0.9 : 0;
    if (this.canOccupy(this.playerX + ox, this.playerZ + oz)) {
      this.playerX += ox;
      this.playerZ += oz;
    }

    // Apply any already-synced objective state
    for (const cid of room.rescuedIds) {
      const a = this.actors.find((x) => x.id === `crew_${cid}`);
      if (a) {
        a.rescued = true;
        a.followSlot = this.nextFollowSlot++;
        a.path = [];
        a.rig.root.visible = true;
      }
    }
    this.rescuedCount = room.rescuedIds.length;

    for (const bid of room.collectedBatteryIds) {
      const b = this.batteries[bid];
      if (b) {
        b.collected = true;
        b.mesh.visible = false;
      }
    }
    this.oxygenRemaining = room.oxygenRemaining;

    this.clearRemotePlayers();
    for (const p of room.players) {
      if (p.id !== room.youId) {
        this.ensureRemotePlayer(p);
      }
    }

    this.startIntroSequence();
  }

  public applyRemotePlayerJoined(player: RoomPlayerInfo): void {
    if (!this.mpActive || player.id === this.mpSelfId) return;
    this.ensureRemotePlayer(player);
    this.mpTotalPlayers = this.mpRemotePlayers.size + 1;
    this.pushHud(true);
  }

  public applyRemotePlayerLeft(playerId: string, newHostId: string): void {
    this.mpHostId = newHostId;
    const rp = this.mpRemotePlayers.get(playerId);
    if (rp) {
      this.scene.remove(rp.rig.root);
      this.mpRemotePlayers.delete(playerId);
    }
    for (const [mIdx, authId] of this.mpMimicAuthority.entries()) {
      if (authId === playerId) this.mpMimicAuthority.delete(mIdx);
    }
    this.mpTotalPlayers = this.mpRemotePlayers.size + 1;
    this.pushHud(true);
  }

  public applyRemotePlayerMove(
    playerId: string,
    x: number,
    z: number,
    yaw: number,
    speed: number,
    flashlightOn: boolean,
    trackerUp = false,
  ): void {
    const rp = this.mpRemotePlayers.get(playerId);
    if (!rp) return;
    rp.targetX = x;
    rp.targetZ = z;
    rp.targetYaw = yaw;
    rp.speed = speed;
    rp.flashlightOn = flashlightOn;
    rp.trackerUp = trackerUp;
  }

  public applyRemoteCrewRescued(crewIndex: number, rescuedIds: number[], byName: string): void {
    if (!this.mpActive) return;
    const actor = this.actors.find((a) => a.id === `crew_${crewIndex}`);
    if (actor && !actor.rescued) {
      actor.rescued = true;
      actor.followSlot = this.nextFollowSlot++;
      actor.path = [];
      actor.rig.root.visible = true;
      this.audio.playRescueChord();
    }
    this.rescuedCount = rescuedIds.length;
    this.rescueFlashText = `${this.rescuedCount} / ${this.map.crewSpawns.length} · ${byName}`;
    this.rescueFlashTimer = 2.8;
    this.pushHud(true);
  }

  public applyRemoteBatteryPicked(batteryIndex: number, _collectedBatteryIds: number[]): void {
    if (!this.mpActive) return;
    const b = this.batteries[batteryIndex];
    if (b && !b.collected) {
      b.collected = true;
      b.mesh.visible = false;
    }
  }

  public applyRemoteMimicRevealed(mimicIndex: number, chasingPlayerId: string): void {
    if (!this.mpActive) return;
    this.mpMimicAuthority.set(mimicIndex, chasingPlayerId);
    const actor = this.actors.find((a) => a.id === `mimic_${mimicIndex}`);
    if (actor) {
      actor.revealed = true;
      actor.chasing = true;
      actor.rig.setRevealFactor(1);
    }
  }

  public applyRemoteMimicSynced(
    mimicIndex: number,
    x: number,
    z: number,
    yaw: number,
    speed: number,
    chasing: boolean,
    revealed: boolean,
  ): void {
    if (!this.mpActive) return;
    const actor = this.actors.find((a) => a.id === `mimic_${mimicIndex}`);
    if (!actor) return;
    const authId = this.mpMimicAuthority.get(mimicIndex) || this.mpHostId;
    if (authId === this.mpSelfId) return; // I am the authority for this mimic!

    actor.x = THREE.MathUtils.damp(actor.x, x, 10, 0.08);
    actor.z = THREE.MathUtils.damp(actor.z, z, 10, 0.08);
    actor.yaw = yaw;
    actor.speed = speed;
    actor.chasing = chasing;
    actor.revealed = revealed;
    actor.rig.root.position.set(actor.x, 0, actor.z);
    actor.rig.root.rotation.y = actor.yaw;
    actor.rig.setRevealFactor(revealed ? 1 : 0);
    actor.rig.updateAnimation(this.elapsedTime, speed, true, revealed, false, chasing);
  }

  public applyRemotePlayerCaught(playerId: string, name: string): void {
    if (!this.mpActive) return;
    const rp = this.mpRemotePlayers.get(playerId);
    if (rp) {
      rp.alive = false;
      rp.rig.root.visible = false;
    }
    if (playerId !== this.mpSelfId) {
      this.rescueFlashText = `${name} was taken`;
      this.rescueFlashTimer = 3.0;
    }
    this.pushHud(true);
  }

  public applyRemoteOxygenTick(oxygenRemaining: number): void {
    if (!this.mpActive) return;
    this.oxygenRemaining = oxygenRemaining;
  }

  public applyRemoteMatchEnded(endReason: 'escaped' | 'oxygen' | 'all_caught'): void {
    if (!this.mpActive) return;
    this.mpEndReason = endReason;
    this.chatOpen = false;
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (endReason === 'escaped') {
      this.startVictoryCutscene();
      return;
    } else if (endReason === 'oxygen' && this.mpLocalAlive && this.phase !== 'death_cutscene' && this.phase !== 'record_prompt') {
      const nearestMimic = this.actors.find((a) => a.isMimic) || null;
      this.triggerDeathCutscene(nearestMimic, 'oxygen');
    } else {
      this.phase = 'mp_lost';
    }
    this.pushHud(true);
  }

  public finishDeathPrompt(): void {
    if (this.mpActive) {
      if (this.mpEndReason === 'escaped') {
        this.phase = 'escaped';
      } else if (this.mpEndReason === 'oxygen' || this.mpEndReason === 'all_caught') {
        this.phase = 'mp_lost';
      } else {
        this.phase = 'mp_waiting';
      }
      this.pushHud(true);
      return;
    }
    this.startGame(true);
  }

  public leaveMultiplayer(): void {
    this.audio.stopLiveMic();
    this.mpMicEnabled = false;
    this.mpMicSpeaking = false;
    this.mpActiveEmote = null;
    this.mpEmoteTimer = 0;
    this.chatOpen = false;
    this.mpActive = false;
    this.mpRoomCode = null;
    this.mpSelfId = null;
    this.mpHostId = null;
    this.mpEndReason = null;
    this.mpLocalAlive = true;
    this.mpMimicAuthority.clear();
    this.clearRemotePlayers();
    this.returnToMenu();
  }

  private buildShipGeometry(): void {
    const { width, height, tiles, cellSize } = this.map;

    const floorGeo = new THREE.PlaneGeometry(cellSize, cellSize);
    const ceilGeo = new THREE.PlaneGeometry(cellSize, cellSize);
    const wallGeo = new THREE.BoxGeometry(cellSize, WALL_HEIGHT, cellSize);
    const pillarGeo = new THREE.BoxGeometry(cellSize * 0.44, WALL_HEIGHT, cellSize * 0.44);

    const floorMat = new THREE.MeshStandardMaterial({
      map: this.textures.floorColor,
      bumpMap: this.textures.floorBump,
      bumpScale: 0.06,
      roughnessMap: this.textures.floorRough,
      roughness: 0.78,
      metalness: 0.55,
    });

    const ceilMat = new THREE.MeshStandardMaterial({
      map: this.textures.ceilingColor,
      roughness: 0.85,
      metalness: 0.4,
    });

    const wallMat = new THREE.MeshStandardMaterial({
      map: this.textures.wallColor,
      bumpMap: this.textures.wallBump,
      bumpScale: 0.08,
      roughness: 0.62,
      metalness: 0.58,
    });

    const pillarMat = new THREE.MeshStandardMaterial({
      map: this.textures.wallColor,
      color: 0x6f7782,
      bumpMap: this.textures.wallBump,
      bumpScale: 0.07,
      roughness: 0.48,
      metalness: 0.72,
    });

    const floorCoords: { x: number; z: number }[] = [];
    const wallCoords: { x: number; z: number }[] = [];
    const pillarCoords: { x: number; z: number }[] = [];

    for (let gz = 0; gz < height; gz++) {
      for (let gx = 0; gx < width; gx++) {
        const tile = tiles[gz][gx];
        const pos = gridToWorld(gx, gz);
        if (tile === 'floor' || tile === 'door' || tile === 'pillar') {
          floorCoords.push(pos);
        }
        if (tile === 'wall') {
          wallCoords.push(pos);
        }
        if (tile === 'pillar') {
          pillarCoords.push(pos);
        }
      }
    }

    const floors = new THREE.InstancedMesh(floorGeo, floorMat, floorCoords.length);
    floors.receiveShadow = true;
    const ceilings = new THREE.InstancedMesh(ceilGeo, ceilMat, floorCoords.length);
    const qFloor = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const qCeil = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    const scale1 = new THREE.Vector3(1, 1, 1);

    floorCoords.forEach((p, i) => {
      _mat4.compose(_tmpVec.set(p.x, 0, p.z), qFloor, scale1);
      floors.setMatrixAt(i, _mat4);
      _mat4.compose(_tmpVec.set(p.x, WALL_HEIGHT, p.z), qCeil, scale1);
      ceilings.setMatrixAt(i, _mat4);
    });
    floors.computeBoundingSphere();
    ceilings.computeBoundingSphere();
    this.scene.add(floors, ceilings);

    const walls = new THREE.InstancedMesh(wallGeo, wallMat, wallCoords.length);
    walls.castShadow = !this.isSoftwareGl;
    walls.receiveShadow = true;
    const qIdent = new THREE.Quaternion();
    wallCoords.forEach((p, i) => {
      _mat4.compose(_tmpVec.set(p.x, WALL_HEIGHT / 2, p.z), qIdent, scale1);
      walls.setMatrixAt(i, _mat4);
    });
    walls.computeBoundingSphere();
    this.scene.add(walls);

    const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarCoords.length);
    pillars.castShadow = !this.isSoftwareGl;
    pillars.receiveShadow = true;
    pillarCoords.forEach((p, i) => {
      _mat4.compose(_tmpVec.set(p.x, WALL_HEIGHT / 2, p.z), qIdent, scale1);
      pillars.setMatrixAt(i, _mat4);
    });
    pillars.computeBoundingSphere();
    this.scene.add(pillars);

    // Overhead derelict strip fixtures (emissive meshes) + a pool of ONLY 3 real PointLights
    // that follow the 3 closest fixtures to the player — cuts shader cost by >85%!
    const stripGeo = new THREE.BoxGeometry(1.4, 0.08, 0.22);
    for (const lf of this.map.lights) {
      const p = gridToWorld(lf.x, lf.z);
      const stripMat = new THREE.MeshBasicMaterial({ color: lf.color });
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(p.x, WALL_HEIGHT - 0.05, p.z);
      this.scene.add(strip);

      this.fixtureNodes.push({
        x: p.x,
        z: p.z,
        color: lf.color,
        baseIntensity: lf.intensity,
        flicker: lf.flicker,
        emergency: lf.emergency,
        phase: Math.random() * Math.PI * 2,
        speed: 3 + Math.random() * 8,
        stripMat,
      });
    }

    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0x993322, 0, 18, 1.65);
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }

    // Pool of 2 faint flashlight PointLights for the 2 closest alive multiplayer teammates
    for (let i = 0; i < 2; i++) {
      const rl = new THREE.PointLight(0xfff1d6, 0, 14, 1.4);
      this.scene.add(rl);
      this.mpRemoteLights.push(rl);
    }

    // Industrial props
    for (const spec of this.map.props) {
      const p = gridToWorld(spec.x, spec.z);
      const mesh = createShipPropMesh(spec);
      mesh.position.set(p.x, 0, p.z);
      this.scene.add(mesh);
    }
  }

  private buildDustParticles(): void {
    const count = 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const cell = this.map.walkableCells[Math.floor(Math.random() * this.map.walkableCells.length)];
      const p = gridToWorld(cell.x, cell.z);
      positions[i * 3] = p.x + (Math.random() - 0.5) * CELL_SIZE;
      positions[i * 3 + 1] = 0.4 + Math.random() * (WALL_HEIGHT - 0.8);
      positions[i * 3 + 2] = p.z + (Math.random() - 0.5) * CELL_SIZE;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xaab4be,
      size: 0.05,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  private resetWorldEntities(matchConfig?: RoomMatchConfig | null): void {
    for (const a of this.actors) {
      this.scene.remove(a.rig.root);
    }
    for (const b of this.batteries) {
      this.scene.remove(b.mesh);
    }
    this.actors = [];
    this.batteries = [];

    // Player spawn facing north toward the dark central atrium corridor
    const ps = gridToWorld(this.map.playerSpawn.x, this.map.playerSpawn.z);
    this.playerX = ps.x;
    this.playerZ = ps.z;
    this.playerYaw = 0;
    this.playerPitch = 0;
    this.stamina = 1.0;
    this.staminaExhausted = false;
    this.currentMoveSpeed = 3.25;
    this.bobAmp = 0.008;
    this.bobFreq = 1.4;
    this.headBobPhase = 0;
    this.batteryLevel = 1.0;
    this.lowBatteryWarned = false;
    this.flashlightOn = true;
    this.trackerUp = false;
    this.trackerRaise = 0;
    this.rescuedCount = 0;
    this.nextFollowSlot = 0;
    this.suspectCooldown = 0;
    this.activeRevealActor = null;
    this.cutsceneTimer = 0;
    this.chaseIntensity = 0;
    this.tearProgress = 0;
    this.deathSubtitle = false;
    this.deathCause = 'caught';
    this.deathLineText = '';
    this.deathLineError = null;
    this.deathLineSpoken = false;
    this.activeDeathClip = null;
    this.oxygenRemaining = matchConfig?.oxygenTotal ?? this.oxygenTotal;
    this.triggeredO2Milestones.clear();
    this.lastGaspTime = 0;
    this.virtualMoveX = 0;
    this.virtualMoveY = 0;
    this.virtualSprint = false;
    this.cutsceneLight.intensity = 0;
    this.caption = null;
    this.captionTimer = 0;
    this.rescueFlashText = null;
    this.rescueFlashTimer = 0;

    const pick = (arr: string[]) => parseInt(arr[Math.floor(Math.random() * arr.length)].slice(1), 16);
    const hexNum = (hex: string) => parseInt(hex.replace('#', ''), 16);

    // Decide whether the player-colored doppelganger is an ALIEN mimic (80% chance!) or real crew (20%)
    const doppelIsMimic = Math.random() < 0.8;
    const doppelMimicIdx = Math.floor(Math.random() * this.map.mimicSpawns.length);
    const doppelCrewIdx = Math.floor(Math.random() * this.map.crewSpawns.length);

    const personas: CrewVoicePersona[] = ['scaredy', 'miku', 'employee'];

    // 5 Real Crew Members (synced from server matchConfig in multiplayer)
    this.map.crewSpawns.forEach((cell, idx) => {
      const p = gridToWorld(cell.x, cell.z);
      const cfg = matchConfig?.crewConfigs[idx];
      const isDoppel = !cfg && !doppelIsMimic && idx === doppelCrewIdx;
      const rig = createCrewOrMimicRig(this.textures, {
        isMimic: false,
        suitTint: cfg ? cfg.suitTint : isDoppel ? hexNum(this.playerSuit.bodyColor) : pick(BODY_SWATCHES),
        helmetTint: cfg ? cfg.helmetTint : isDoppel ? hexNum(this.playerSuit.helmetColor) : pick(HELMET_SWATCHES),
        eyeTint: cfg ? cfg.eyeTint : isDoppel ? hexNum(this.playerSuit.eyeColor) : pick(EYE_SWATCHES),
        eyeDrawing: cfg ? cfg.eyeDrawing : isDoppel ? this.playerSuit.eyeDrawing : undefined,
      });
      rig.root.position.set(p.x, 0, p.z);
      this.scene.add(rig.root);
      this.actors.push({
        id: `crew_${idx}`,
        isMimic: false,
        rescued: false,
        revealed: false,
        chasing: false,
        rig,
        x: p.x,
        z: p.z,
        yaw: (idx * 1.7) % (Math.PI * 2),
        speed: 0,
        path: [],
        repathTimer: 0.5 + idx * 0.4,
        voiceTimer: 4.5 + idx * 3.8,
        footstepTimer: (idx * 0.13) % 0.5,
        beckonTimer: 0,
        loseSightTimer: 0,
        lineIndex: idx,
        voicePersona: personas[(cfg?.personaIndex ?? idx) % personas.length],
        followSlot: -1,
      });
    });

    // Only 2 Alien Mimics (synced from server matchConfig in multiplayer)
    this.map.mimicSpawns.forEach((cell, idx) => {
      const p = gridToWorld(cell.x, cell.z);
      const cfg = matchConfig?.mimicConfigs[idx];
      const isDoppel = !cfg && doppelIsMimic && idx === doppelMimicIdx;
      const rig = createCrewOrMimicRig(this.textures, {
        isMimic: true,
        suitTint: cfg ? cfg.suitTint : isDoppel ? hexNum(this.playerSuit.bodyColor) : pick(BODY_SWATCHES),
        helmetTint: cfg ? cfg.helmetTint : isDoppel ? hexNum(this.playerSuit.helmetColor) : pick(HELMET_SWATCHES),
        eyeTint: cfg ? cfg.eyeTint : isDoppel ? hexNum(this.playerSuit.eyeColor) : pick(EYE_SWATCHES),
        eyeDrawing: cfg ? cfg.eyeDrawing : isDoppel ? this.playerSuit.eyeDrawing : undefined,
      });
      rig.root.position.set(p.x, 0, p.z);
      this.scene.add(rig.root);
      this.actors.push({
        id: `mimic_${idx}`,
        isMimic: true,
        rescued: false,
        revealed: false,
        chasing: false,
        rig,
        x: p.x,
        z: p.z,
        yaw: (idx * 2.4) % (Math.PI * 2),
        speed: 0,
        path: [],
        repathTimer: 0.8 + idx * 0.5,
        voiceTimer: 5.0 + idx * 4.2,
        footstepTimer: (idx * 0.2) % 0.5,
        beckonTimer: 0,
        loseSightTimer: 0,
        lineIndex: idx,
        voicePersona: personas[(cfg?.personaIndex ?? Math.floor(Math.random() * personas.length)) % personas.length],
        followSlot: -1,
      });
    });

    // Spare battery pickups scattered throughout the dark ship
    this.map.batterySpawns.forEach((cell, idx) => {
      const p = gridToWorld(cell.x, cell.z);
      const mesh = createBatteryPickupMesh();
      mesh.position.set(p.x, 0, p.z);
      this.scene.add(mesh);
      this.batteries.push({
        id: `bat_${idx}`,
        mesh,
        x: p.x,
        z: p.z,
        collected: false,
      });
    });
  }

  public startGame(isNextRun = false): void {
    this.audio.unlock();
    if (isNextRun) {
      this.runNumber += 1;
    }
    this.resetWorldEntities();
    if (!isNextRun) {
      this.startIntroSequence();
      return;
    }
    this.clearIntroRigs();
    this.flashlightModel.visible = true;
    this.hemiLight.color.setHex(0x131a24);
    this.hemiLight.groundColor.setHex(0x060304);
    this.hemiLight.intensity = 0.13;
    this.sceneFog.density = 0.095;
    this.phase = 'playing';
    this.showControlsHint = true;
    this.controlsHintTimer = 7.5;
    this.requestPointerLockSafe();
    this.pushHud(true);
  }

  public resumeGame(): void {
    if (this.phase === 'paused') {
      this.phase = this.activeRevealActor?.chasing ? 'chase' : 'playing';
      this.gamepad.syncEdgeState();
      this.requestPointerLockSafe();
      this.pushHud(true);
    }
  }

  public returnToMenu(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.clearIntroRigs();
    this.clearVictoryStage();
    this.flashlightModel.visible = true;
    this.hemiLight.color.setHex(0x131a24);
    this.hemiLight.groundColor.setHex(0x060304);
    this.hemiLight.intensity = 0.13;
    this.sceneFog.density = 0.095;
    this.introCaption = null;
    this.introSub = null;
    this.audio.updateChaseTension(0, this.elapsedTime);
    this.resetWorldEntities();
    this.prevCamYaw = this.camera.rotation.y;
    this.prevCamPitch = this.camera.rotation.x;
    this.blurVelX = 0;
    this.blurVelY = 0;
    this.flashLagX = 0;
    this.flashLagY = 0;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.phase = 'title';
    this.pushHud(true);
  }

  public toggleGodMode(): void {
    this.godMode = !this.godMode;
    if (this.godMode) {
      this.stamina = 1;
      this.staminaExhausted = false;
      this.batteryLevel = 1;
      if (this.oxygenRemaining < 60) this.oxygenRemaining = this.oxygenTotal;
    }
    this.pushHud(true);
  }

  public toggleAllLights(): void {
    this.audio.unlock();
    this.allLightsOn = !this.allLightsOn;
    if (this.allLightsOn) {
      this.hemiLight.color.setHex(0xb8cbe0);
      this.hemiLight.groundColor.setHex(0x3a434f);
      this.hemiLight.intensity = 0.96;
      this.sceneFog.density = 0.014;
      this.audio.playPowerUpSequence();
    } else if (this.phase !== 'intro_cutscene' && this.phase !== 'victory_cutscene' && this.phase !== 'escaped') {
      this.hemiLight.color.setHex(0x131a24);
      this.hemiLight.groundColor.setHex(0x060304);
      this.hemiLight.intensity = 0.13;
      this.sceneFog.density = 0.095;
      this.audio.playFlashlightClick(false);
    }
    this.pushHud(true);
  }

  public triggerInstantWin(): void {
    this.startVictoryCutscene();
  }

  public playRandomVoiceTest(): void {
    this.audio.unlock();
    const rec = this.recordings.length > 0
      ? this.recordings[Math.floor(Math.random() * this.recordings.length)]
      : null;
    const pack = CREW_VOICE_PACKS.scaredy;
    const clip = pack[Math.floor(Math.random() * pack.length)];
    // Force immediate playback right next to camera
    this.audio.playSpatialVoice(
      this.camera.position.x + 1.2,
      this.camera.position.y,
      this.camera.position.z - 1.5,
      1.8,
      false,
      clip.caption,
      rec,
      clip.url,
    );
    this.showCaption(
      rec ? `Testing: ${rec.label}` : clip.caption,
      'crew',
      3.0,
    );
    this.pushHud(true);
  }

  public toggleMute(): void {
    this.audio.setMuted(!this.audio.isMuted());
    this.pushHud(true);
  }

  public pauseGame(): void {
    if (this.phase === 'playing' || this.phase === 'chase') {
      this.phase = 'paused';
      if (document.pointerLockElement) document.exitPointerLock?.();
      this.pushHud(true);
    }
  }

  public toggleFlashlight(): void {
    this.audio.unlock();
    if (this.phase !== 'playing' && this.phase !== 'chase') return;
    if (this.batteryLevel > 0.01) {
      this.flashlightOn = !this.flashlightOn;
      this.audio.playFlashlightClick(this.flashlightOn);
      this.pushHud(true);
    }
  }

  public toggleTracker(): void {
    this.audio.unlock();
    if (this.phase !== 'playing' && this.phase !== 'chase') return;
    this.trackerUp = !this.trackerUp;
    this.audio.playFlashlightClick(this.trackerUp);
    this.pushHud(true);
  }

  public triggerInteract(): void {
    this.audio.unlock();
    if (this.phase !== 'playing' && this.phase !== 'chase') return;
    this.tryInteract();
  }

  public setVirtualMove(dx: number, dy: number): void {
    this.virtualMoveX = THREE.MathUtils.clamp(dx, -1, 1);
    this.virtualMoveY = THREE.MathUtils.clamp(dy, -1, 1);
  }

  public setVirtualSprint(active: boolean): void {
    this.virtualSprint = active;
  }

  public addLookDelta(dx: number, dy: number): void {
    if (this.phase !== 'playing' && this.phase !== 'chase') return;
    const sens = 0.0048 * this.lookSensitivity;
    this.playerYaw -= dx * sens;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * sens, -1.05, 1.05);
  }

  public requestPointerLockSafe(): void {
    try {
      const canvas = this.renderer.domElement;
      if (canvas && typeof canvas.requestPointerLock === 'function') {
        const res = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch {
      // Fallback drag look remains active
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('gamepadconnected', this.handleGamepadChange);
    window.addEventListener('gamepaddisconnected', this.handleGamepadChange);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleGamepadChange = () => {
    const pad = this.gamepad.pollGameplay();
    this.gamepadConnected = pad.connected;
    this.gamepadStyle = pad.connected ? pad.style : null;
    this.pushHud(true);
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private handleContextRestored = () => {
    this.handleResize();
    this.pushHud(true);
  };

  private handleContextMenu = (e: MouseEvent) => {
    if (this.phase === 'playing' || this.phase === 'chase') {
      e.preventDefault();
    }
  };

  private handleResize = () => {
    const w = this.mount.clientWidth || window.innerWidth;
    const h = Math.max(1, this.mount.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.postTarget) {
      const size = new THREE.Vector2();
      this.renderer.getDrawingBufferSize(size);
      this.postTarget.setSize(Math.max(1, Math.floor(size.x)), Math.max(1, Math.floor(size.y)));
    }
  };

  private handlePointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.pushHud(true);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const code = e.code;

    if (this.chatOpen) {
      if (code === 'Escape') {
        e.preventDefault();
        this.setChatOpen(false);
      }
      return;
    }

    if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      if (this.phase === 'playing' || this.phase === 'chase') e.preventDefault();
    }
    this.keys.add(code);

    if (this.phase === 'intro_cutscene') {
      if (code === 'Space' || code === 'Enter' || code === 'Escape') {
        e.preventDefault();
        this.skipIntro();
      }
      return;
    }

    if (this.phase === 'victory_cutscene') {
      if (code === 'Space' || code === 'Enter' || code === 'Escape') {
        e.preventDefault();
        this.skipVictoryCutscene();
      }
      return;
    }

    if (this.phase === 'playing' || this.phase === 'chase') {
      if (this.mpActive && (code === 'KeyT' || code === 'Enter')) {
        e.preventDefault();
        this.setChatOpen(true);
        return;
      }
      if (this.mpActive && code === 'KeyV') {
        this.toggleLiveMic();
        return;
      }
      if (this.mpActive && code === 'Digit1') {
        this.triggerEmote('wave');
        return;
      }
      if (this.mpActive && code === 'Digit2') {
        this.triggerEmote('point');
        return;
      }
      if (this.mpActive && code === 'Digit3') {
        this.triggerEmote('follow');
        return;
      }
      if (this.mpActive && code === 'Digit4') {
        this.triggerEmote('shush');
        return;
      }

      if (code === 'KeyF') {
        if (this.batteryLevel > 0.01) {
          this.flashlightOn = !this.flashlightOn;
          this.audio.playFlashlightClick(this.flashlightOn);
          this.pushHud(true);
        }
      } else if (code === 'KeyQ' || code === 'Tab' || code === 'KeyM') {
        this.trackerUp = !this.trackerUp;
        this.audio.playFlashlightClick(this.trackerUp);
        this.pushHud(true);
      } else if (code === 'KeyE') {
        this.tryInteract();
      } else if (code === 'Escape') {
        this.phase = 'paused';
        this.pushHud(true);
      }
    } else if (this.phase === 'mp_waiting' && this.mpActive && (code === 'KeyT' || code === 'Enter')) {
      e.preventDefault();
      this.setChatOpen(true);
    } else if (this.phase === 'paused' && code === 'Escape') {
      this.resumeGame();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent) => {
    this.audio.unlock();
    if (this.chatOpen) return;
    if (this.phase !== 'playing' && this.phase !== 'chase') return;

    if (e.button === 2) {
      this.trackerUp = !this.trackerUp;
      this.audio.playFlashlightClick(this.trackerUp);
      this.pushHud(true);
      return;
    }

    if (!this.pointerLocked) {
      this.dragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.requestPointerLockSafe();
    }
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (this.chatOpen) return;
    if (this.phase !== 'playing' && this.phase !== 'chase') return;
    const sens = 0.0022 * this.lookSensitivity;
    if (this.pointerLocked) {
      this.playerYaw -= e.movementX * sens;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - e.movementY * sens, -1.05, 1.05);
    } else if (this.dragging) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.playerYaw -= dx * sens * 1.4;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * sens * 1.4, -1.05, 1.05);
    }
  };

  private handleMouseUp = () => {
    this.dragging = false;
  };

  private canOccupy(nx: number, nz: number, radius = 0.42): boolean {
    const offsets = [
      [radius, radius],
      [-radius, radius],
      [radius, -radius],
      [-radius, -radius],
      [radius, 0],
      [-radius, 0],
      [0, radius],
      [0, -radius],
    ];
    for (const [ox, oz] of offsets) {
      const g = worldToGrid(nx + ox, nz + oz);
      if (!isWalkableTile(this.map.tiles[g.z]?.[g.x])) {
        return false;
      }
    }
    return true;
  }

  private tryInteract(): void {
    if (!this.activeInteract) return;
    if (this.activeInteract.kind === 'battery') {
      const b = this.activeInteract.target as BatteryEntity;
      if (!b.collected) {
        b.collected = true;
        b.mesh.visible = false;
        this.batteryLevel = Math.min(1, this.batteryLevel + 0.58);
        this.lowBatteryWarned = false;
        this.flashlightOn = true;
        this.audio.playPickupChime();
        triggerGamepadRumble(0.2, 0.35, 110);
        this.rescueFlashText = 'Power cell loaded';
        this.rescueFlashTimer = 1.6;
        if (this.mpActive) {
          const bIdx = parseInt(b.id.replace('bat_', ''), 10);
          if (Number.isInteger(bIdx)) this.mpActionHandler?.({ type: 'pickup', batteryIndex: bIdx });
        }
        this.pushHud(true);
      }
    } else if (this.activeInteract.kind === 'crew') {
      const actor = this.activeInteract.target as ActorEntity;
      if (actor.isMimic && !actor.revealed) {
        this.triggerRevealCutscene(actor);
        return;
      }
      if (!actor.rescued && !actor.isMimic) {
        actor.rescued = true;
        actor.followSlot = this.nextFollowSlot++;
        actor.path = [];
        actor.rig.root.visible = true;
        this.rescuedCount += 1;
        this.audio.playRescueChord();
        triggerGamepadRumble(0.25, 0.45, 140);
        this.rescueFlashText = `${this.rescuedCount} / ${this.map.crewSpawns.length}`;
        this.rescueFlashTimer = 2.6;
        this.caption = null;
        if (this.mpActive) {
          const cIdx = parseInt(actor.id.replace('crew_', ''), 10);
          if (Number.isInteger(cIdx)) this.mpActionHandler?.({ type: 'rescue', crewIndex: cIdx });
        } else if (this.rescuedCount >= this.map.crewSpawns.length) {
          this.startVictoryCutscene();
          return;
        }
        this.pushHud(true);
      }
    }
  }

  private triggerRevealCutscene(actor: ActorEntity): void {
    this.phase = 'reveal_cutscene';
    this.activeRevealActor = actor;
    this.cutsceneTimer = 0;
    this.revealCount += 1;
    this.startCutsceneYaw = this.playerYaw;
    this.startCutscenePitch = this.playerPitch;

    // Push the mimic further back along the corridor (if walkable) so it never traps/instant-kills the player!
    const dirX = actor.x - this.playerX;
    const dirZ = actor.z - this.playerZ;
    const d = Math.hypot(dirX, dirZ) || 1;
    const desiredDist = 5.8;
    if (d < desiredDist) {
      const nx = dirX / d;
      const nz = dirZ / d;
      for (const tryDist of [5.8, 4.9, 4.2]) {
        const tx = this.playerX + nx * tryDist;
        const tz = this.playerZ + nz * tryDist;
        if (this.canOccupy(tx, tz, 0.45)) {
          actor.x = tx;
          actor.z = tz;
          actor.rig.root.position.set(tx, 0, tz);
          break;
        }
      }
    }

    // Turn mimic's back to player initially so it slowly turns around to reveal the skin mask!
    const angleAwayFromPlayer = Math.atan2(actor.x - this.playerX, actor.z - this.playerZ);
    actor.yaw = angleAwayFromPlayer;
    this.revealStartActorYaw = actor.yaw;
    this.flashlightOn = true;
    this.trackerUp = false;
    this.caption = null;
    this.audio.playRevealStinger();
    triggerGamepadRumble(0.55, 0.85, 320);
    if (this.mpActive) {
      const mIdx = parseInt(actor.id.replace('mimic_', ''), 10);
      if (Number.isInteger(mIdx)) {
        if (this.mpSelfId) this.mpMimicAuthority.set(mIdx, this.mpSelfId);
        this.mpActionHandler?.({ type: 'mimic_reveal', mimicIndex: mIdx });
      }
    }
    this.pushHud(true);
  }

  private triggerDeathCutscene(actor: ActorEntity | null, cause: 'caught' | 'oxygen' = 'caught'): void {
    if (this.godMode) return;
    this.phase = 'death_cutscene';
    this.deathCause = cause;
    this.activeRevealActor = actor;
    this.cutsceneTimer = 0;
    this.tearProgress = 0;
    this.deathSubtitle = false;
    this.deathLineText = '';
    this.deathLineError = null;
    this.deathLineSpoken = false;
    this.trackerUp = false;
    this.caption = null;
    this.virtualMoveX = 0;
    this.virtualMoveY = 0;
    this.virtualSprint = false;
    if (this.mpActive && this.mpLocalAlive && cause === 'caught') {
      this.mpLocalAlive = false;
      this.mpActionHandler?.({ type: 'caught' });
    }
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.audio.playDeathTearEffects(cause);
    triggerGamepadRumble(0.65, 1.0, 420);
    if (cause === 'caught') {
      let idx = Math.floor(Math.random() * DEATH_VOICE_CLIPS.length);
      if (DEATH_VOICE_CLIPS.length > 1 && idx === this.lastDeathClipIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (DEATH_VOICE_CLIPS.length - 1))) % DEATH_VOICE_CLIPS.length;
      }
      this.lastDeathClipIndex = idx;
      const clip = DEATH_VOICE_CLIPS[idx];
      this.activeDeathClip = clip;
      this.deathLineText = clip.caption;
      this.deathLineError = null;
    } else {
      this.activeDeathClip = null;
      this.fetchGeneratedDeathLine(cause);
    }
    this.pushHud(true);
  }

  private async fetchGeneratedDeathLine(cause: 'caught' | 'oxygen'): Promise<void> {
    const pg = worldToGrid(this.playerX, this.playerZ);
    const sectorName = getSectorAt(this.map, pg.x, pg.z);
    try {
      const res = await fetch('/api/death-line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cause,
          rescuedCount: this.rescuedCount,
          totalCrew: this.map.crewSpawns.length,
          sectorName,
          runNumber: this.runNumber,
          previousLines: this.previousDeathLines.slice(-10),
        }),
      });
      const data = (await res.json()) as {
        line?: string;
        recordPrompt?: string;
        error?: string;
      };
      if (!res.ok || !data.line) {
        this.deathLineError = data.error || 'Could not generate a new death line.';
        this.pushHud(true);
        return;
      }
      this.deathLineText = data.line;
      if (data.recordPrompt) {
        this.deathPromptSuggestion = data.recordPrompt;
      }
      this.previousDeathLines.push(data.line);
      if (this.deathSubtitle && !this.deathLineSpoken) {
        this.deathLineSpoken = true;
        this.audio.speakDeathLine(this.deathLineText);
      }
      this.pushHud(true);
    } catch (err) {
      this.deathLineError = err instanceof Error ? err.message : 'Network error generating death line.';
      this.pushHud(true);
    }
  }

  private showCaption(
    text: string,
    source: 'crew' | 'mimic' | 'alien',
    duration = 3.2,
    actorId: string | null = null,
  ): void {
    this.caption = text;
    this.captionSource = source;
    this.captionActorId = actorId;
    this.captionTimer = duration;
  }

  private updateFlickerLights(t: number): void {
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;

    // Pick 3 nearest fixtures to the camera for the pooled PointLights
    let b0 = -1, d0 = Infinity;
    let b1 = -1, d1 = Infinity;
    let b2 = -1, d2 = Infinity;

    for (let i = 0; i < this.fixtureNodes.length; i++) {
      const n = this.fixtureNodes[i];
      const dx = n.x - camX;
      const dz = n.z - camZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < d0) {
        b2 = b1; d2 = d1;
        b1 = b0; d1 = d0;
        b0 = i; d0 = dSq;
      } else if (dSq < d1) {
        b2 = b1; d2 = d1;
        b1 = i; d1 = dSq;
      } else if (dSq < d2) {
        b2 = i; d2 = dSq;
      }
    }

    // Sync actual overhead ceiling strip meshes to flickering & intro power state
    for (let i = 0; i < this.fixtureNodes.length; i++) {
      const n = this.fixtureNodes[i];
      if (this.phase === 'escaped' || this.allLightsOn) {
        n.stripMat.color.setHex(0xf1f5f9);
      } else if (this.phase === 'intro_cutscene') {
        const it = this.introTimer;
        if (it < 2.65) {
          n.stripMat.color.setHex(0xe8f1fa);
        } else if (it < 4.55) {
          const u = (it - 2.65) / 1.9;
          const blink = Math.sin(it * 48 + n.phase) * Math.sin(it * 19 + i) > 0.08;
          n.stripMat.color.setHex(blink ? (u > 0.45 ? 0xd93832 : 0xcfe2f5) : 0x0b0c10);
        } else {
          n.stripMat.color.setHex(n.emergency ? 0x6e1918 : 0x090b0f);
        }
      } else {
        let on = 1;
        if (n.flicker) {
          const wave = Math.sin(t * n.speed + n.phase) * Math.sin(t * 2.1 + n.phase * 1.7);
          on = wave > 0.62 ? 0.12 : wave < -0.7 ? 0.4 : 1;
        }
        n.stripMat.color.setHex(n.color).multiplyScalar(0.55 * on);
      }
    }

    const best = [b0, b1, b2];
    for (let i = 0; i < this.pooledLights.length; i++) {
      const pl = this.pooledLights[i];
      const idx = best[i];
      if (idx < 0) {
        pl.intensity = 0;
        continue;
      }
      const n = this.fixtureNodes[idx];
      let intensity = n.baseIntensity * 1.45;
      if (n.flicker && this.phase !== 'escaped' && !this.allLightsOn) {
        const wave = Math.sin(t * n.speed + n.phase) * Math.sin(t * 2.1 + n.phase * 1.7);
        const drop = wave > 0.62 ? 0.18 : wave < -0.7 ? 0.45 : 1;
        intensity *= drop * (n.emergency ? 0.9 + Math.sin(t * 1.8) * 0.25 : 1);
      }
      if (this.phase === 'escaped' || this.allLightsOn) {
        pl.color.setHex(0xe8f1fa);
        pl.intensity = this.allLightsOn ? 22.0 : n.baseIntensity * 2.4;
      } else if (this.phase === 'intro_cutscene') {
        const it = this.introTimer;
        if (it < 2.65) {
          // Bright powered-on spaceship corridors before the alien cuts power
          pl.color.setHex(0xd6e4f2);
          pl.intensity = 16.0;
        } else if (it < 4.55) {
          // Violent blackout stutter & crimson spark drop
          const u = (it - 2.65) / 1.9;
          const flicker = Math.sin(it * 54) * Math.sin(it * 21) > 0.12 ? 1 : 0.08;
          pl.color.setHex(u > 0.45 ? 0xd4312c : 0xe4eef7);
          pl.intensity = Math.max(0.4, (1 - u) * 14.0 * flicker);
        } else {
          pl.color.setHex(0x9e2624);
          pl.intensity = 1.45;
        }
      } else {
        pl.color.setHex(n.color);
        pl.intensity = intensity;
      }
      pl.position.set(n.x, WALL_HEIGHT - 0.5, n.z);
    }
  }

  private updateIntroCutscene(dt: number): void {
    this.introTimer += dt;
    const t = this.introTimer;
    const duration = 8.4;
    this.introProgress = THREE.MathUtils.clamp(t / duration, 0, 1);

    const cap = this.introCaptainRig;
    const alien = this.introAlienRig;

    // Beat 1: Alien crawls low into the brightly lit ship corridor (0.0s - 2.65s)
    if (t > 0.35 && !this.introCrawlSoundTriggered) {
      this.introCrawlSoundTriggered = true;
      this.audio.playAlienCrawlNoise();
    }

    if (alien) {
      if (t < 2.65) {
        const u = Math.min(1, t / 2.45);
        const ease = u * u * (3 - 2 * u);
        alien.root.position.set(
          this.playerX + THREE.MathUtils.lerp(3.5, 0.1, ease),
          -0.36 + Math.abs(Math.sin(t * 7.5)) * 0.06,
          this.playerZ - THREE.MathUtils.lerp(8.2, 6.4, ease),
        );
        alien.root.rotation.y = THREE.MathUtils.lerp(-Math.PI * 0.52, -Math.PI * 0.12, ease);
        alien.alienGroup.rotation.x = 0.85;
        alien.root.visible = true;
        alien.updateAnimation(t * 2.1, 2.8, true, true, false, true);
      } else if (t < 3.65) {
        // Alien rears up briefly and strikes the bulkhead power conduit before vanishing
        const u = (t - 2.65) / 1.0;
        alien.root.position.set(
          this.playerX + THREE.MathUtils.lerp(0.1, -3.6, u * u),
          THREE.MathUtils.lerp(-0.22, -0.4, u),
          this.playerZ - 6.4,
        );
        alien.alienGroup.rotation.x = THREE.MathUtils.lerp(0.2, 0.9, u);
        alien.root.rotation.y = -Math.PI * 0.55;
        alien.updateAnimation(t * 3.0, 5.2, true, true, false, true);
      } else {
        alien.root.visible = false;
      }
    }

    // Beat 2: Ship power fails sharply at 2.65s
    if (t >= 2.65 && !this.introPowerDownTriggered) {
      this.introPowerDownTriggered = true;
      this.introCaption = 'Power failure';
      this.introSub = 'Emergency O2 · 10:00';
      this.audio.playPowerDownSequence();
      this.pushHud(true);
    }

    if (t < 2.65) {
      this.hemiLight.intensity = 0.72;
      this.sceneFog.density = 0.028;
      this.cutsceneLight.intensity = 0;
    } else if (t < 4.55) {
      const u = (t - 2.65) / 1.9;
      const spark = Math.sin(t * 58) * Math.sin(t * 29) > 0.35 ? 1 : 0;
      this.hemiLight.intensity = THREE.MathUtils.lerp(0.72, 0.13, u);
      this.hemiLight.color.setHex(u > 0.5 ? 0x131a24 : 0x526478);
      this.sceneFog.density = THREE.MathUtils.lerp(0.028, 0.095, u);
      this.cutsceneLight.position.set(this.playerX + 0.1, 2.35, this.playerZ - 6.4);
      this.cutsceneLight.color.setHex(u < 0.45 ? 0x99d1ff : 0xd92626);
      this.cutsceneLight.intensity = spark * (1 - u * 0.6) * 14;
    } else {
      this.hemiLight.intensity = 0.13;
      this.hemiLight.color.setHex(0x131a24);
      this.sceneFog.density = 0.095;
      // Subtle crimson rim light outlining the Captain's customized helmet & visor eyes
      this.cutsceneLight.position.set(this.playerX + 0.8, 2.05, this.playerZ - 1.5);
      this.cutsceneLight.color.setHex(0xb82424);
      this.cutsceneLight.intensity = t < 6.8 ? 3.2 : THREE.MathUtils.lerp(3.2, 0, (t - 6.8) / 1.2);
    }

    // Captain subtle breathing & uneasy head turn when the lights die
    if (cap) {
      cap.root.position.set(this.playerX, 0, this.playerZ);
      cap.root.rotation.y = Math.PI;
      cap.headPivot.rotation.y = t < 2.8 ? Math.sin(t * 0.8) * 0.05 : Math.sin((t - 2.8) * 1.4) * 0.24;
      cap.headPivot.rotation.x = t > 2.8 && t < 5.5 ? -0.06 : 0;
      cap.updateAnimation(t, 0, false, false, false, false);
      cap.root.visible = t < 7.92;
    }

    if (t >= 4.7 && t < 6.6 && this.introCaption !== `Capt. ${this.playerName}`) {
      this.introCaption = `Capt. ${this.playerName}`;
      this.introSub = 'Find the five real crewmates';
      this.pushHud(true);
    }

    // Camera choreography:
    // 0.0 - 4.7s: 3rd-person over-the-shoulder showing Captain + crawling alien losing power
    // 4.7 - 6.4s: closer side/behind hero shot framing the Captain's customized suit & eyes
    // 6.4 - 8.4s: smooth zoom straight into the Captain's helmet into first-person!
    let camX = this.playerX - 1.65;
    let camY = 1.98;
    let camZ = this.playerZ + 2.85;
    let lookX = this.playerX + 0.1;
    let lookY = 1.38;
    let lookZ = this.playerZ - 5.2;

    if (t < 4.7) {
      const u = t / 4.7;
      camX = THREE.MathUtils.lerp(this.playerX - 1.85, this.playerX - 1.15, u);
      camY = THREE.MathUtils.lerp(2.02, 1.88, u);
      camZ = THREE.MathUtils.lerp(this.playerZ + 3.0, this.playerZ + 2.35, u);
      if (t >= 2.65 && t < 3.45) {
        const shake = Math.sin(t * 62) * 0.045 * (1 - (t - 2.65) / 0.8);
        camX += shake;
        camY += shake * 0.7;
      }
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 58, 3, dt);
    } else if (t < 6.4) {
      const u = (t - 4.7) / 1.7;
      const e = u * u * (3 - 2 * u);
      camX = THREE.MathUtils.lerp(this.playerX - 1.15, this.playerX + 0.55, e);
      camY = THREE.MathUtils.lerp(1.88, 1.74, e);
      camZ = THREE.MathUtils.lerp(this.playerZ + 2.35, this.playerZ + 1.55, e);
      lookX = THREE.MathUtils.lerp(this.playerX + 0.1, this.playerX, e);
      lookY = THREE.MathUtils.lerp(1.38, 1.62, e);
      lookZ = THREE.MathUtils.lerp(this.playerZ - 5.2, this.playerZ - 2.2, e);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 4, dt);
    } else {
      const u = Math.min(1, (t - 6.4) / 1.9);
      const e = u * u * (3 - 2 * u);
      camX = THREE.MathUtils.lerp(this.playerX + 0.55, this.playerX, e);
      camY = THREE.MathUtils.lerp(1.74, 1.66, e);
      camZ = THREE.MathUtils.lerp(this.playerZ + 1.55, this.playerZ, e);
      lookX = this.playerX;
      lookY = THREE.MathUtils.lerp(1.62, 1.66, e);
      lookZ = THREE.MathUtils.lerp(this.playerZ - 2.2, this.playerZ - 10, e);
      this.camera.fov = THREE.MathUtils.lerp(54, this.baseFov, e);
    }

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(lookX, lookY, lookZ);
    this.camera.updateProjectionMatrix();

    if (t >= duration) {
      this.finishIntroToFirstPerson();
    }
  }

  private updateTitleCamera(t: number): void {
    const atrium = gridToWorld(17, 17);
    this.camera.position.set(
      atrium.x + Math.sin(t * 0.16) * 2.6,
      1.78 + Math.sin(t * 0.42) * 0.08,
      atrium.z + 6.4 + Math.cos(t * 0.12) * 1.4,
    );
    this.camera.lookAt(atrium.x, 1.55, atrium.z - 6.0);

    // Stage one eerie swaying silhouette at the far end of the corridor
    const firstMimic = this.actors.find((a) => a.isMimic);
    if (firstMimic) {
      firstMimic.rig.root.position.set(atrium.x + 0.35, 0, atrium.z - 7.8);
      firstMimic.rig.root.rotation.y = Math.PI * 0.96;
      firstMimic.rig.setRevealFactor(0);
      firstMimic.rig.updateAnimation(t, 0, true, false, false, false);
    }
  }

  private updatePlayer(dt: number): void {
    if (this.mpEmoteTimer > 0) {
      this.mpEmoteTimer = Math.max(0, this.mpEmoteTimer - dt);
      if (this.mpEmoteTimer <= 0) this.mpActiveEmote = null;
    }

    // Arrow key fallback rotation (paused while chat input is open)
    if (!this.chatOpen) {
      if (this.keys.has('ArrowLeft')) this.playerYaw += dt * 2.1;
      if (this.keys.has('ArrowRight')) this.playerYaw -= dt * 2.1;
    }

    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);

    let mx = 0;
    let mz = 0;
    if (!this.chatOpen) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) {
        mx += fwdX;
        mz += fwdZ;
      }
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) {
        mx -= fwdX;
        mz -= fwdZ;
      }
      if (this.keys.has('KeyD')) {
        mx += rightX;
        mz += rightZ;
      }
      if (this.keys.has('KeyA')) {
        mx -= rightX;
        mz -= rightZ;
      }

      // Mix virtual mobile joystick & console gamepad left stick input
      const vMag = Math.hypot(this.virtualMoveX, this.virtualMoveY);
      if (vMag > 0.08) {
        mx += fwdX * this.virtualMoveY + rightX * this.virtualMoveX;
        mz += fwdZ * this.virtualMoveY + rightZ * this.virtualMoveX;
      }
      const gMag = Math.hypot(this.gamepadMoveX, this.gamepadMoveY);
      if (gMag > 0.08) {
        mx += fwdX * this.gamepadMoveY + rightX * this.gamepadMoveX;
        mz += fwdZ * this.gamepadMoveY + rightZ * this.gamepadMoveX;
      }
    }

    const vMag = this.chatOpen ? 0 : Math.hypot(this.virtualMoveX, this.virtualMoveY);

    const rawInputMag = Math.hypot(mx, mz);
    const analogScale = Math.min(1, rawInputMag);
    const moving = rawInputMag > 0.01;
    const wantsSprint =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.virtualSprint ||
      this.gamepadSprint ||
      vMag > 0.88;

    // Proper hysteresis so stamina NEVER oscillates on/off every frame when holding Shift
    if (this.staminaExhausted && this.stamina >= 0.35) {
      this.staminaExhausted = false;
    }
    const sprinting = moving && wantsSprint && !this.staminaExhausted && this.stamina > 0.01;

    if (this.godMode) {
      this.stamina = 1;
      this.staminaExhausted = false;
    } else if (sprinting) {
      this.stamina = Math.max(0, this.stamina - dt * 0.14); // ~7s sprint
      if (this.stamina <= 0.01) {
        this.staminaExhausted = true;
      }
    } else {
      this.stamina = Math.min(1, this.stamina + dt * (moving ? 0.16 : 0.28));
    }

    const targetSpeed = moving ? (sprinting ? 6.1 : Math.max(1.25, 3.25 * analogScale)) : 0;
    this.currentMoveSpeed = THREE.MathUtils.damp(this.currentMoveSpeed, targetSpeed, 7.5, dt);

    if (moving) {
      mx /= rawInputMag;
      mz /= rawInputMag;
      const moveSpeed = Math.max(Math.min(2.9, targetSpeed), this.currentMoveSpeed);
      const nx = this.playerX + mx * moveSpeed * dt;
      const nz = this.playerZ + mz * moveSpeed * dt;

      if (this.canOccupy(nx, this.playerZ)) this.playerX = nx;
      if (this.canOccupy(this.playerX, nz)) this.playerZ = nz;

      this.audio.playFootstep(sprinting, this.elapsedTime);
    }

    // Smoothly damp bob frequency and amplitude so the camera never snaps down toward the floor
    const targetBobFreq = moving ? (sprinting ? 11.4 : 7.2) : 1.4;
    const targetBobAmp = moving ? (sprinting ? 0.052 : 0.03 * Math.max(0.45, analogScale)) : 0.008;
    this.bobFreq = THREE.MathUtils.damp(this.bobFreq, targetBobFreq, 7, dt);
    this.bobAmp = THREE.MathUtils.damp(this.bobAmp, targetBobAmp, 8, dt);
    this.headBobPhase = (this.headBobPhase + dt * this.bobFreq) % (Math.PI * 200);

    const bobY = Math.sin(this.headBobPhase) * this.bobAmp;
    const shake = this.chaseIntensity * 0.022 * Math.sin(this.elapsedTime * 34);
    const eyeY = Math.max(1.58, Math.min(1.74, 1.66 + bobY + shake));

    this.camera.position.set(this.playerX, eyeY, this.playerZ);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.playerYaw + shake * 0.35;
    this.camera.rotation.x = this.playerPitch;
    this.camera.rotation.z = moving ? Math.cos(this.headBobPhase * 0.5) * 0.006 : THREE.MathUtils.damp(this.camera.rotation.z, 0, 8, dt);

    // Slight FOV pull during sprint / chase relative to user POV
    const targetFov = sprinting
      ? Math.min(115, this.baseFov + 5)
      : this.phase === 'chase'
        ? Math.min(114, this.baseFov + 4)
        : this.baseFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }

    // Battery drain & realistic filament flicker when low
    if (this.godMode) {
      this.batteryLevel = 1;
      this.lowBatteryWarned = false;
    } else if (this.flashlightOn) {
      this.batteryLevel = Math.max(0, this.batteryLevel - dt * 0.0095); // ~105s per charge
      if (this.batteryLevel <= 0.16 && !this.lowBatteryWarned) {
        this.lowBatteryWarned = true;
        this.rescueFlashText = 'Battery low';
        this.rescueFlashTimer = 2.0;
      }
      if (this.batteryLevel <= 0.001) {
        this.flashlightOn = false;
        this.audio.playFlashlightClick(false);
      }
    }

    // Occasional eerie flashlight flicker even when battery is fine
    this.nextFlickerAt -= dt;
    if (this.nextFlickerAt <= 0 && this.flashlightOn) {
      this.flickerBurstTimer = 0.25 + Math.random() * 0.48;
      this.nextFlickerAt = 6.5 + Math.random() * 9.5;
    }
    let randomFlicker = 1;
    if (this.flickerBurstTimer > 0) {
      this.flickerBurstTimer = Math.max(0, this.flickerBurstTimer - dt);
      const pulse = Math.sin(this.elapsedTime * 58) * Math.sin(this.elapsedTime * 23);
      randomFlicker = pulse > 0.18 ? 0.08 : pulse < -0.35 ? 0.32 : 1;
    }

    const lowFactor = this.batteryLevel < 0.22 ? Math.max(0.2, Math.sin(this.elapsedTime * 22) * Math.sin(this.elapsedTime * 7) > 0.3 ? 0.14 : 1) : 1;
    const chaseFlicker = this.chaseIntensity > 0.65 && Math.sin(this.elapsedTime * 29) > 0.78 ? 0.38 : 1;
    const targetFlash = this.flashlightOn ? (44.0 + this.batteryLevel * 38.0) * lowFactor * chaseFlicker * randomFlicker : 0;
    this.flashlight.intensity = THREE.MathUtils.damp(this.flashlight.intensity, targetFlash, 30, dt);
    this.flashlightBounce.intensity = this.flashlight.intensity * 0.022;
    this.flashlightLensMat.emissiveIntensity = Math.max(0.03, (this.flashlight.intensity / 82) * 2.2);

    // Tactile flashlight & tracker inertial lag when whipping the camera around
    let dYawForLag = this.playerYaw - this.prevCamYaw;
    while (dYawForLag > Math.PI) dYawForLag -= Math.PI * 2;
    while (dYawForLag < -Math.PI) dYawForLag += Math.PI * 2;
    const dPitchForLag = this.playerPitch - this.prevCamPitch;

    this.flashLagX = THREE.MathUtils.damp(this.flashLagX, THREE.MathUtils.clamp(-dYawForLag * 1.4, -0.09, 0.09), 10, dt);
    this.flashLagY = THREE.MathUtils.damp(this.flashLagY, THREE.MathUtils.clamp(dPitchForLag * 1.2, -0.06, 0.06), 10, dt);

    // Subtle flashlight sway + heavy handheld lag
    this.flashlightModel.position.set(
      0.29 + Math.cos(this.headBobPhase * 0.5) * 0.012 + this.flashLagX * 0.45,
      -0.24 + Math.sin(this.headBobPhase) * 0.01 - this.flashLagY * 0.4,
      -0.44,
    );
    this.flashlightModel.rotation.set(
      this.flashLagY * 0.9,
      -this.flashLagX * 1.2,
      Math.cos(this.headBobPhase * 0.5) * 0.015,
    );
    this.flashlightTarget.position.set(
      this.flashLagX * 7.2,
      -0.04 - this.flashLagY * 6.0,
      -10,
    );

    // Handheld Motion Tracker smooth raise/lower with subtle tilt lag
    this.trackerRaise = THREE.MathUtils.damp(this.trackerRaise, this.trackerUp ? 1 : 0, 10, dt);
    this.tracker.group.position.set(
      -0.34 + this.trackerRaise * 0.08 + this.flashLagX * 0.25,
      -0.62 + this.trackerRaise * 0.39 - this.flashLagY * 0.22,
      -0.48 + this.trackerRaise * 0.06,
    );
    this.tracker.group.rotation.set(
      -0.38 + this.trackerRaise * 0.32 + this.flashLagY * 0.45,
      0.34 - this.trackerRaise * 0.1 - this.flashLagX * 0.65,
      0.06,
    );
    this.tracker.group.visible = this.trackerRaise > 0.04;

    if (this.trackerUp) {
      this.trackerSweep += dt * 0.72;
      const contacts: { dx: number; dz: number; intensity: number }[] = [];
      let closestDist = 999;

      const cosY = Math.cos(this.playerYaw);
      const sinY = Math.sin(this.playerYaw);

      for (const a of this.actors) {
        if (a.rescued) continue;
        const wx = a.x - this.playerX;
        const wz = a.z - this.playerZ;
        const d = Math.hypot(wx, wz);
        if (d < closestDist) closestDist = d;
        // Transform into player camera local coordinates (forward = -Z)
        const lx = wx * cosY - wz * sinY;
        const lz = wx * sinY + wz * cosY;
        contacts.push({
          dx: lx,
          dz: lz,
          intensity: a.chasing ? 1 : 0.75,
        });
      }

      // Include live multiplayer teammates on the motion tracker
      if (this.mpActive) {
        for (const rp of this.mpRemotePlayers.values()) {
          if (!rp.alive) continue;
          const wx = rp.x - this.playerX;
          const wz = rp.z - this.playerZ;
          const d = Math.hypot(wx, wz);
          if (d < closestDist) closestDist = d;
          const lx = wx * cosY - wz * sinY;
          const lz = wx * sinY + wz * cosY;
          contacts.push({
            dx: lx,
            dz: lz,
            intensity: 0.9,
          });
        }
      }

      const cycle = Math.floor(this.trackerSweep);
      if (cycle !== this.lastPingSweepCycle) {
        this.lastPingSweepCycle = cycle;
        if (closestDist < 36) {
          this.audio.playTrackerPing(closestDist);
        }
      }

      if (this.elapsedTime - this.lastTrackerDraw >= 0.065) {
        this.lastTrackerDraw = this.elapsedTime;
        this.tracker.updateScreen(
          this.elapsedTime,
          this.trackerSweep,
          contacts,
          this.batteryLevel,
          this.oxygenRemaining,
        );
      }
    }

    // Send throttled player position in multiplayer (~12 Hz)
    if (this.mpActive) {
      this.mpMoveSendTimer -= dt;
      if (this.mpMoveSendTimer <= 0) {
        this.mpMoveSendTimer = 0.08;
        const currentSpeed = moving ? (sprinting ? 6.1 : 3.25) : 0;
        this.mpActionHandler?.({
          type: 'player_move',
          x: Math.round(this.playerX * 100) / 100,
          z: Math.round(this.playerZ * 100) / 100,
          yaw: Math.round(this.playerYaw * 100) / 100,
          speed: currentSpeed,
          flashlightOn: this.flashlightOn,
          trackerUp: this.trackerUp,
        });
      }
    }

    this.audio.updateListener(this.playerX, 1.66, this.playerZ, fwdX, fwdZ);

    // Check closest interactable
    this.activeInteract = null;
    let bestDist = 3.2;

    for (const b of this.batteries) {
      if (b.collected) continue;
      const d = Math.hypot(b.x - this.playerX, b.z - this.playerZ);
      if (d < bestDist && d < 2.6) {
        bestDist = d;
        this.activeInteract = { kind: 'battery', target: b };
      }
    }

    for (const a of this.actors) {
      if (a.rescued || a.chasing) continue;
      const d = Math.hypot(a.x - this.playerX, a.z - this.playerZ);
      if (d < bestDist && d < 3.1 && hasLineOfSight(this.map, this.playerX, this.playerZ, a.x, a.z)) {
        bestDist = d;
        this.activeInteract = { kind: 'crew', target: a };
      }
    }
  }

  private updateActors(dt: number): void {
    let anyChasing = false;
    let nearestChaserDist = 999;

    if (this.suspectCooldown > 0) {
      this.suspectCooldown = Math.max(0, this.suspectCooldown - dt);
    }

    // Find any nearby unrevealed mimic so following crew can nervously warn the player
    let suspectMimic: ActorEntity | null = null;
    let suspectDist = 999;
    for (const a of this.actors) {
      if (!a.isMimic || a.revealed) continue;
      const d = Math.hypot(a.x - this.playerX, a.z - this.playerZ);
      if (d < 11.5 && d < suspectDist) {
        suspectDist = d;
        suspectMimic = a;
      }
    }

    let closestFollower: ActorEntity | null = null;
    let closestFollowerDist = 999;

    for (const actor of this.actors) {
      if (actor.rescued) {
        // Rescued crewmates trail smoothly behind the player in a staggered formation
        const slot = actor.followSlot >= 0 ? actor.followSlot : 0;
        const backDist = 1.9 + slot * 1.15;
        const sideOffset = slot % 2 === 0 ? -0.52 : 0.52;
        const sinY = Math.sin(this.playerYaw);
        const cosY = Math.cos(this.playerYaw);
        // Behind player along +forward negated, offset sideways along player's right vector
        const targetX = this.playerX + sinY * backDist + cosY * sideOffset;
        const targetZ = this.playerZ + cosY * backDist - sinY * sideOffset;

        const tdx = targetX - actor.x;
        const tdz = targetZ - actor.z;
        const tDist = Math.hypot(tdx, tdz);

        const pDist = Math.hypot(this.playerX - actor.x, this.playerZ - actor.z);
        if (pDist < closestFollowerDist) {
          closestFollowerDist = pDist;
          closestFollower = actor;
        }

        let moveTargetX = targetX;
        let moveTargetZ = targetZ;
        actor.repathTimer -= dt;
        const directClear = tDist < 4.2 && hasLineOfSight(this.map, actor.x, actor.z, targetX, targetZ);

        if (!directClear && (actor.repathTimer <= 0 || actor.path.length === 0)) {
          actor.repathTimer = 0.55;
          const startG = worldToGrid(actor.x, actor.z);
          const goalG = worldToGrid(this.playerX, this.playerZ);
          actor.path = findPathBFS(this.map, startG, goalG, 180);
        }

        if (!directClear && actor.path.length > 0) {
          const wp = gridToWorld(actor.path[0].x, actor.path[0].z);
          moveTargetX = wp.x;
          moveTargetZ = wp.z;
          if (Math.hypot(wp.x - actor.x, wp.z - actor.z) < 0.7) {
            actor.path.shift();
          }
        }

        const turnToward = (cur: number, target: number, alpha: number) => {
          let diff = target - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          return cur + diff * alpha;
        };

        const mdx = moveTargetX - actor.x;
        const mdz = moveTargetZ - actor.z;
        const mDist = Math.hypot(mdx, mdz);
        if (tDist > 0.45 && mDist > 0.05) {
          const desiredSpeed = tDist > 5.0 ? 5.8 : tDist > 2.2 ? 4.35 : 3.15;
          actor.speed = THREE.MathUtils.damp(actor.speed, desiredSpeed, 8, dt);
          const nx = actor.x + (mdx / mDist) * actor.speed * dt;
          const nz = actor.z + (mdz / mDist) * actor.speed * dt;
          if (this.canOccupy(nx, actor.z, 0.32)) actor.x = nx;
          if (this.canOccupy(actor.x, nz, 0.32)) actor.z = nz;
          actor.yaw = turnToward(actor.yaw, Math.atan2(mdx, mdz), Math.min(1, dt * 8));

          if (actor.speed > 0.35 && pDist < 12) {
            actor.footstepTimer -= dt;
            if (actor.footstepTimer <= 0) {
              actor.footstepTimer = actor.speed > 4.6 ? 0.36 : 0.54;
              this.audio.playNpcFootstep(actor.x, actor.z, pDist, false);
            }
          }
        } else {
          actor.speed = THREE.MathUtils.damp(actor.speed, 0, 10, dt);
          // When stopped near a suspicious mimic, stare nervously straight at them!
          const lookTargetX = suspectMimic ? suspectMimic.x : this.playerX;
          const lookTargetZ = suspectMimic ? suspectMimic.z : this.playerZ;
          actor.yaw = turnToward(
            actor.yaw,
            Math.atan2(lookTargetX - actor.x, lookTargetZ - actor.z),
            Math.min(1, dt * 4.5),
          );
        }

        actor.rig.root.position.set(actor.x, 0, actor.z);
        actor.rig.root.rotation.y = actor.yaw;
        actor.rig.updateAnimation(this.elapsedTime, actor.speed, false, false, false, false);
        continue;
      }

      const isMimic = actor.isMimic;
      const mIdx = isMimic ? parseInt(actor.id.replace('mimic_', ''), 10) : -1;
      const mimicAuthId = isMimic ? (this.mpMimicAuthority.get(mIdx) || this.mpHostId) : null;
      const remoteControlsMimic = this.mpActive && isMimic && mimicAuthId !== this.mpSelfId;

      const dx = this.playerX - actor.x;
      const dz = this.playerZ - actor.z;
      const dist = Math.hypot(dx, dz);
      const seesPlayer = dist < 24 && hasLineOfSight(this.map, actor.x, actor.z, this.playerX, this.playerZ);

      // In multiplayer, non-authority clients let the authority drive this mimic's position while still checking lethal proximity
      if (remoteControlsMimic) {
        if (actor.chasing) {
          anyChasing = true;
          if (dist < nearestChaserDist) nearestChaserDist = dist;
          if (dist < 1.38 && this.mpLocalAlive && this.phase !== 'death_cutscene') {
            this.triggerDeathCutscene(actor, 'caught');
            return;
          }
        }
        continue;
      }

      // Trigger Mimic Reveal Cutscene when player gets lured within 5.5m (fair escape distance!)
      if (actor.isMimic && !actor.revealed && dist < 5.5 && seesPlayer && this.phase === 'playing') {
        this.triggerRevealCutscene(actor);
        return;
      }

      if (actor.chasing) {
        anyChasing = true;
        if (dist < nearestChaserDist) nearestChaserDist = dist;

        // Brief roar windup right after reveal so the player has a fair chance to turn and run!
        if (this.chaseGraceTimer > 0) {
          this.chaseGraceTimer = Math.max(0, this.chaseGraceTimer - dt);
          actor.yaw = Math.atan2(dx, dz);
          actor.rig.root.rotation.y = actor.yaw;
          actor.rig.updateAnimation(this.elapsedTime, 0, true, true, false, true);
          continue;
        }

        // Player caught -> Death skin-tear cutscene (ignored in God Mode)
        if (dist < 1.38 && !this.godMode) {
          this.triggerDeathCutscene(actor, 'caught');
          return;
        }

        if (seesPlayer) {
          actor.loseSightTimer = 0;
        } else {
          actor.loseSightTimer += dt;
        }

        // Lose chase if player breaks LOS and escapes far into darkness
        if (actor.loseSightTimer > 8.0 && dist > 22) {
          actor.chasing = false;
          actor.loseSightTimer = 0;
          if (!this.actors.some((a) => a.chasing)) {
            this.phase = 'playing';
          }
        }

        // Balanced stalking chase speed: slower than sprint (6.1) and barely faster than walk (3.25)
        const chaseSpeed = 3.45;
        actor.repathTimer -= dt;
        if (actor.repathTimer <= 0) {
          actor.repathTimer = 0.42;
          const sg = worldToGrid(actor.x, actor.z);
          const gg = worldToGrid(this.playerX, this.playerZ);
          actor.path = findPathBFS(this.map, sg, gg, 480);
        }

        if (actor.path.length > 0) {
          const next = gridToWorld(actor.path[0].x, actor.path[0].z);
          const ndx = next.x - actor.x;
          const ndz = next.z - actor.z;
          const nd = Math.hypot(ndx, ndz);
          if (nd < 0.85) {
            actor.path.shift();
          } else {
            actor.x += (ndx / nd) * chaseSpeed * dt;
            actor.z += (ndz / nd) * chaseSpeed * dt;
            const targetYaw = Math.atan2(ndx, ndz);
            actor.yaw = THREE.MathUtils.damp(actor.yaw, targetYaw, 10, dt);
          }
        } else if (seesPlayer) {
          actor.x += (dx / dist) * chaseSpeed * dt;
          actor.z += (dz / dist) * chaseSpeed * dt;
          actor.yaw = Math.atan2(dx, dz);
        }

        actor.speed = chaseSpeed;
        actor.rig.root.position.set(actor.x, 0, actor.z);
        actor.rig.root.rotation.y = actor.yaw;
        actor.rig.updateAnimation(this.elapsedTime, chaseSpeed, true, true, false, true);

        // Heavy spatialized footsteps when chasing alien is nearby
        if (dist < 22) {
          actor.footstepTimer -= dt;
          if (actor.footstepTimer <= 0) {
            actor.footstepTimer = 0.38;
            this.audio.playNpcFootstep(actor.x, actor.z, dist, true);
          }
        }
        continue;
      }

      // Roaming & Voice Luring AI (for both real crew and disguised mimics!)
      actor.repathTimer -= dt;
      if (actor.path.length === 0 && actor.repathTimer <= 0) {
        actor.repathTimer = 3.5 + Math.random() * 5.0;
        const sg = worldToGrid(actor.x, actor.z);
        const targetCell = this.map.walkableCells[Math.floor(Math.random() * this.map.walkableCells.length)];
        actor.path = findPathBFS(this.map, sg, targetCell, 420);
      }

      // Both real crew AND disguised mimics now face you and wave convincingly — much harder to tell apart!
      const beckoning = dist < 12 && seesPlayer;
      if (beckoning && !actor.revealed) {
        actor.speed = 0;
        actor.yaw = Math.atan2(dx, dz);
      } else if (actor.path.length > 0) {
        const roamSpeed = actor.revealed ? 2.6 : 1.7;
        const next = gridToWorld(actor.path[0].x, actor.path[0].z);
        const ndx = next.x - actor.x;
        const ndz = next.z - actor.z;
        const nd = Math.hypot(ndx, ndz);
        if (nd < 0.7) {
          actor.path.shift();
        } else {
          actor.x += (ndx / nd) * roamSpeed * dt;
          actor.z += (ndz / nd) * roamSpeed * dt;
          actor.yaw = Math.atan2(ndx, ndz);
        }
        actor.speed = roamSpeed;
      } else {
        actor.speed = 0;
      }

      // Spatialized footsteps when roaming crew or mimics move near the player!
      if (actor.speed > 0.25 && dist < 21) {
        actor.footstepTimer -= dt;
        if (actor.footstepTimer <= 0) {
          actor.footstepTimer = actor.revealed ? 0.48 : 0.62;
          this.audio.playNpcFootstep(actor.x, actor.z, dist, actor.revealed);
        }
      }

      // Forward dot product: > 0 means ahead of the player, <= 0 means behind the player
      const fwdX = -Math.sin(this.playerYaw);
      const fwdZ = -Math.cos(this.playerYaw);
      const forwardDot = dist > 0.05 ? (-dx * fwdX - dz * fwdZ) / dist : 1;
      const isBehindPlayer = forwardDot <= 0.02;

      // Immediately cut off any active voice if this NPC/mimic ends up behind the player
      if (isBehindPlayer) {
        const wasStopped = this.audio.stopActorVoice(actor.id);
        if (wasStopped && this.captionActorId === actor.id) {
          this.caption = null;
          this.captionActorId = null;
          this.captionTimer = 0;
        }
      }

      // Spatial echoing voice lines — paced realistically & silent when behind you!
      actor.voiceTimer -= dt;
      if (actor.voiceTimer <= 0 && dist < 24 && !isBehindPlayer) {
        const useCustomRec =
          this.recordings.length > 0 && Math.random() < (actor.isMimic ? 0.85 : 0.7);
        const rec = useCustomRec
          ? this.recordings[Math.floor(Math.random() * this.recordings.length)]
          : null;

        const pack = CREW_VOICE_PACKS[actor.voicePersona];
        const clip = pack[actor.lineIndex % pack.length];

        const played = this.audio.playSpatialVoice(
          actor.x,
          1.6,
          actor.z,
          dist,
          actor.isMimic,
          clip.caption,
          rec,
          clip.url,
          actor.id,
        );

        if (played) {
          actor.lineIndex += 1;
          actor.voiceTimer = actor.isMimic ? 12.0 + Math.random() * 9.0 : 14.0 + Math.random() * 11.0;
          if (dist < 20) {
            this.showCaption(
              rec ? '…a familiar voice echoes nearby…' : clip.caption,
              'crew', // Never reveal mimic identity via caption styling!
              3.4,
              actor.id,
            );
          }
        } else {
          // Wait briefly before retrying if another voice recently played
          actor.voiceTimer = 2.6 + Math.random() * 1.8;
        }
      } else if (actor.voiceTimer <= 0 && isBehindPlayer) {
        actor.voiceTimer = 2.0 + Math.random() * 1.5;
      }

      actor.rig.root.position.set(actor.x, 0, actor.z);
      actor.rig.root.rotation.y = actor.yaw;
      actor.rig.updateAnimation(
        this.elapsedTime,
        actor.speed,
        actor.isMimic,
        actor.revealed,
        beckoning,
        false,
      );
    }

    // Following crew member nervously whispers when an unrevealed mimic is ahead of you
    if (suspectMimic && closestFollower && closestFollowerDist < 8.5 && this.suspectCooldown <= 0) {
      const mDx = suspectMimic.x - this.playerX;
      const mDz = suspectMimic.z - this.playerZ;
      const mDist = Math.hypot(mDx, mDz);
      const fwdX = -Math.sin(this.playerYaw);
      const fwdZ = -Math.cos(this.playerYaw);
      const mimicAhead = mDist > 0.05 && (mDx * fwdX + mDz * fwdZ) / mDist > 0.15;
      if (mimicAhead) {
        this.suspectCooldown = 24;
        const clip = SUSPECT_VOICE_CLIPS[closestFollower.voicePersona];
        this.audio.playSuspectWhisper(closestFollower.x, 1.6, closestFollower.z, clip.url);
        this.showCaption(clip.caption, 'crew', 3.6);
      }
    }

    // Broadcast authoritative mimic positions in multiplayer (~8 Hz)
    if (this.mpActive) {
      this.mpMimicSyncTimer -= dt;
      if (this.mpMimicSyncTimer <= 0) {
        this.mpMimicSyncTimer = 0.12;
        for (const actor of this.actors) {
          if (!actor.isMimic) continue;
          const mIdx = parseInt(actor.id.replace('mimic_', ''), 10);
          const authId = this.mpMimicAuthority.get(mIdx) || this.mpHostId;
          if (authId === this.mpSelfId) {
            this.mpActionHandler?.({
              type: 'mimic_sync',
              mimicIndex: mIdx,
              x: Math.round(actor.x * 100) / 100,
              z: Math.round(actor.z * 100) / 100,
              yaw: Math.round(actor.yaw * 100) / 100,
              speed: Math.round(actor.speed * 10) / 10,
              chasing: actor.chasing,
              revealed: actor.revealed,
            });
          }
        }
      }
    }

    const targetTension = anyChasing
      ? Math.max(0.35, Math.min(1, 1 - nearestChaserDist / 26))
      : 0;
    this.chaseIntensity = THREE.MathUtils.damp(this.chaseIntensity, targetTension, 4, dt);
    this.audio.updateChaseTension(this.chaseIntensity, this.elapsedTime);
  }

  private updateRemotePlayers(dt: number): void {
    if (!this.mpActive) {
      this.mpNearbyTag = null;
      return;
    }

    const aliveList: { rp: RemotePlayerVisual; distSq: number }[] = [];
    let bestTag: { name: string; x: number; y: number; dist: number; badge?: string } | null = null;

    for (const rp of this.mpRemotePlayers.values()) {
      rp.rig.root.visible = rp.alive;
      if (!rp.alive) continue;

      if (rp.emoteTimer > 0) {
        rp.emoteTimer = Math.max(0, rp.emoteTimer - dt);
        if (rp.emoteTimer <= 0) rp.emote = null;
      }
      if (rp.speakingTimer > 0) {
        rp.speakingTimer = Math.max(0, rp.speakingTimer - dt);
        if (rp.speakingTimer <= 0 && !rp.micActive) {
          rp.micActive = false;
        }
      }

      rp.x = THREE.MathUtils.damp(rp.x, rp.targetX, 11, dt);
      rp.z = THREE.MathUtils.damp(rp.z, rp.targetZ, 11, dt);
      // Shortest-angle yaw lerp + smoothed angular turn velocity for banking animation
      let dyaw = rp.targetYaw - rp.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      const yawStep = dyaw * Math.min(1, dt * 11);
      rp.yaw += yawStep;
      const instantTurn = dt > 0.002 ? yawStep / dt : 0;
      rp.turnVel = THREE.MathUtils.damp(rp.turnVel, instantTurn, 10, dt);

      rp.rig.root.position.set(rp.x, 0, rp.z);
      rp.rig.root.rotation.y = rp.yaw + Math.PI; // face forward along player yaw (-Z)
      rp.rig.chestLampMat.emissiveIntensity = rp.flashlightOn ? 2.4 : 0.08;
      rp.rig.setHeldTools(true, rp.flashlightOn, rp.trackerUp);
      rp.rig.updateAnimation(this.elapsedTime, rp.speed, false, false, false, false, {
        hasTools: true,
        flashlightOn: rp.flashlightOn,
        trackerUp: rp.trackerUp,
        emote: rp.emote,
        emoteTime: 2.4 - rp.emoteTimer,
        turnVel: rp.turnVel,
      });

      const dx = rp.x - this.playerX;
      const dz = rp.z - this.playerZ;
      const distSq = dx * dx + dz * dz;
      const dist = Math.sqrt(distSq);
      if (rp.flashlightOn) {
        aliveList.push({ rp, distSq });
      }

      // Project subtle teammate name tag + speaking / emote status when close, in LOS, and roughly centered
      if (
        (this.phase === 'playing' || this.phase === 'chase') &&
        dist > 0.6 &&
        dist < 14 &&
        hasLineOfSight(this.map, this.playerX, this.playerZ, rp.x, rp.z)
      ) {
        _tmpVec.set(rp.x, 2.08, rp.z).project(this.camera);
        if (_tmpVec.z > 0 && _tmpVec.z < 1 && Math.abs(_tmpVec.x) < 0.72 && Math.abs(_tmpVec.y) < 0.72) {
          if (!bestTag || dist < bestTag.dist) {
            const badge = rp.speakingTimer > 0
              ? '♪ speaking'
              : rp.emote === 'wave'
                ? 'waving'
                : rp.emote === 'point'
                  ? 'pointing'
                  : rp.emote === 'follow'
                    ? 'over here'
                    : rp.emote === 'shush'
                      ? 'shh'
                      : undefined;
            bestTag = {
              name: rp.name,
              x: (_tmpVec.x * 0.5 + 0.5) * 100,
              y: (-_tmpVec.y * 0.5 + 0.5) * 100,
              dist,
              badge,
            };
          }
        }
      }
    }

    this.mpNearbyTag = bestTag
      ? { name: bestTag.name, x: Math.round(bestTag.x), y: Math.round(bestTag.y), badge: bestTag.badge }
      : null;

    aliveList.sort((a, b) => a.distSq - b.distSq);
    for (let i = 0; i < this.mpRemoteLights.length; i++) {
      const rl = this.mpRemoteLights[i];
      const item = aliveList[i];
      if (!item) {
        rl.intensity = 0;
        continue;
      }
      const { rp } = item;
      rl.position.set(
        rp.x - Math.sin(rp.yaw) * 0.65,
        1.42,
        rp.z - Math.cos(rp.yaw) * 0.65,
      );
      rl.intensity = 10.5;
    }
  }

  private updateSpectateCamera(dt: number): void {
    const alive = Array.from(this.mpRemotePlayers.values()).find((r) => r.alive);
    if (alive) {
      const targetCamX = alive.x + Math.sin(alive.yaw) * 3.1;
      const targetCamZ = alive.z + Math.cos(alive.yaw) * 3.1;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, targetCamX, 4, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 4, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 2.05, 4, dt);
      this.camera.lookAt(alive.x, 1.45, alive.z);
    } else {
      this.updateTitleCamera(this.elapsedTime);
    }
  }

  private updateRevealCutscene(dt: number): void {
    const actor = this.activeRevealActor;
    if (!actor) {
      this.phase = 'playing';
      return;
    }

    this.cutsceneTimer += dt;
    const t = this.cutsceneTimer;
    const duration = 3.1;

    // Lock player camera onto the turning figure's face & push in slightly
    const lookX = actor.x;
    const lookY = t > 1.05 ? 2.08 : 1.62;
    const lookZ = actor.z;
    const targetYaw = Math.atan2(this.playerX - lookX, this.playerZ - lookZ);
    const distToActor = Math.max(0.1, Math.hypot(lookX - this.playerX, lookZ - this.playerZ));
    const targetPitch = Math.atan2(lookY - 1.66, distToActor);

    this.playerYaw = THREE.MathUtils.damp(this.playerYaw, targetYaw, 8, dt);
    this.playerPitch = THREE.MathUtils.damp(this.playerPitch, targetPitch, 8, dt);

    const shake = t > 0.95 ? Math.sin(t * 58) * 0.032 : 0;
    this.camera.position.set(this.playerX + shake, 1.66 + shake * 0.6, this.playerZ);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.playerYaw;
    this.camera.rotation.x = this.playerPitch;

    // Dramatic crimson reveal illumination onto the skin mask
    this.cutsceneLight.position.set(
      (this.playerX + actor.x) * 0.5,
      2.1,
      (this.playerZ + actor.z) * 0.5,
    );
    this.cutsceneLight.color.setHex(t > 1.0 ? 0xff3b2f : 0xffb36b);
    this.cutsceneLight.intensity = t > 0.5 ? 6.5 + Math.sin(t * 36) * 2.5 : 2.0;

    // Zoom lens slightly during the skin-mask reveal
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, t > 0.7 ? 52 : 62, 5, dt);
    this.camera.updateProjectionMatrix();

    // Animate: 0–0.65s head snaps violently; 0.65–1.55s full body turns around & splits open into skin-mask alien!
    if (t < 0.65) {
      actor.rig.headPivot.rotation.y = (t / 0.65) * Math.PI * 0.92;
      actor.rig.headPivot.rotation.z = Math.sin(t * 32) * 0.28;
      actor.rig.setRevealFactor(0);
    } else if (t < 1.55) {
      const u = (t - 0.65) / 0.9;
      actor.yaw = this.revealStartActorYaw + u * Math.PI;
      actor.rig.setRevealFactor(u);
    } else {
      actor.yaw = Math.atan2(this.playerX - actor.x, this.playerZ - actor.z);
      actor.rig.setRevealFactor(1);
      actor.rig.updateAnimation(this.elapsedTime, 0, true, true, false, true);
    }

    actor.rig.root.rotation.y = actor.yaw;

    if (t >= duration) {
      actor.revealed = true;
      actor.chasing = true;
      actor.loseSightTimer = 0;
      this.chaseGraceTimer = 1.25; // Give the player a tense 1.25s head start to turn and sprint!
      this.cutsceneLight.intensity = 0;
      this.phase = 'chase';
      this.chaseIntensity = 0.85;
      this.showCaption('RUN', 'alien', 1.4);
      this.pushHud(true);
    }
  }

  private updateDeathCutscene(dt: number): void {
    const actor = this.activeRevealActor;
    this.cutsceneTimer += dt;
    const t = this.cutsceneTimer;

    if (actor) {
      actor.rig.setRevealFactor(1);
      // Place towering alien inches away from camera
      _tmpDir.set(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
      actor.rig.root.position.set(
        this.playerX + _tmpDir.x * 1.15,
        0,
        this.playerZ + _tmpDir.z * 1.15,
      );
      actor.rig.root.rotation.y = Math.atan2(
        this.playerX - actor.rig.root.position.x,
        this.playerZ - actor.rig.root.position.z,
      );
      actor.rig.updateAnimation(this.elapsedTime * 1.8, 0, true, true, false, true);
    }

    // Strobing harsh red spotlight on the torn crew skin mask
    this.cutsceneLight.position.set(this.playerX, 2.1, this.playerZ);
    this.cutsceneLight.color.setHex(0xef2323);
    this.cutsceneLight.intensity = Math.sin(t * 28) > -0.2 ? 9.5 : 1.2;

    const shake = t < 1.8 ? Math.sin(t * 64) * 0.085 : Math.sin(t * 16) * 0.015;
    this.camera.position.set(this.playerX + shake, 1.88 + shake * 0.8, this.playerZ);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.playerYaw + shake * 0.6;
    this.camera.rotation.x = 0.24; // looking slightly up into its grotesque face!
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 48, 4, dt);
    this.camera.updateProjectionMatrix();

    // Skin tearing / hypoxia fade ramps up
    this.tearProgress = THREE.MathUtils.clamp((t - 0.15) / 1.4, 0, 1);

    if (t > 1.35 && !this.deathSubtitle) {
      this.deathSubtitle = true;
      if (!this.deathLineSpoken) {
        if (this.activeDeathClip) {
          this.deathLineSpoken = true;
          this.audio.playDeathVoiceClip(this.activeDeathClip.url, this.activeDeathClip.caption);
        } else if (this.deathLineText) {
          this.deathLineSpoken = true;
          this.audio.speakDeathLine(this.deathLineText);
        }
      }
      this.pushHud(true);
    }

    const endTime = this.deathCause === 'caught' ? 7.2 : 4.9;
    if (t >= endTime) {
      this.phase = 'record_prompt';
      this.cutsceneLight.intensity = 0;
      this.pushHud(true);
    }
  }

  private pushHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudPush < 110) return;
    this.lastHudPush = now;

    const pg = worldToGrid(this.playerX, this.playerZ);
    const glyphs = getGamepadGlyphs(this.gamepadStyle);
    const interactKeyLabel = this.gamepadConnected ? glyphs.interact : 'E';
    let interactPrompt: string | null = null;
    if (this.phase === 'playing' || this.phase === 'chase') {
      if (this.activeInteract?.kind === 'battery') {
        interactPrompt = `${interactKeyLabel} — Take power cell`;
      } else if (this.activeInteract?.kind === 'crew') {
        interactPrompt = `${interactKeyLabel} — Help crew member`;
      }
    }

    const hasMicSupport =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';

    const aliveCount = (this.mpLocalAlive ? 1 : 0) + Array.from(this.mpRemotePlayers.values()).filter((p) => p.alive).length;
    const snapshot: HudSnapshot = {
      phase: this.phase,
      rescuedCount: this.rescuedCount,
      totalCrew: this.map.crewSpawns.length,
      interactPrompt,
      caption: this.captionTimer > 0 ? this.caption : null,
      captionSource: this.captionSource,
      rescueFlashText: this.rescueFlashTimer > 0 ? this.rescueFlashText : null,
      pointerLocked: this.pointerLocked,
      trackerUp: this.trackerUp,
      flashlightOn: this.flashlightOn,
      batteryLevel: Math.round(this.batteryLevel * 20) / 20,
      staminaLow: this.stamina < 0.25,
      chaseIntensity: Math.round(this.chaseIntensity * 20) / 20,
      tearProgress: Math.round(this.tearProgress * 20) / 20,
      deathSubtitle: this.deathSubtitle,
      deathCause: this.deathCause,
      deathLineText: this.deathLineText,
      deathLineError: this.deathLineError,
      deathPromptSuggestion: this.deathPromptSuggestion,
      oxygenRemaining: Math.ceil(this.oxygenRemaining),
      oxygenTotal: this.oxygenTotal,
      recordedCount: this.recordings.length,
      hasMicSupport,
      sectorName: getSectorAt(this.map, pg.x, pg.z),
      showControlsHint: this.showControlsHint && this.controlsHintTimer > 0,
      muted: this.audio.isMuted(),
      runNumber: this.runNumber,
      revealCount: this.revealCount,
      mpRoomCode: this.mpActive ? this.mpRoomCode : null,
      mpPlayersAlive: this.mpActive ? aliveCount : 1,
      mpPlayersTotal: this.mpActive ? this.mpTotalPlayers : 1,
      mpIsHost: this.mpActive ? this.mpHostId === this.mpSelfId : false,
      mpEndReason: this.mpEndReason,
      mpNearbyTag: this.mpActive ? this.mpNearbyTag : null,
      mpMicEnabled: this.mpMicEnabled,
      mpMicSpeaking: this.mpMicSpeaking,
      mpActiveEmote: this.mpActiveEmote,
      chatOpen: this.chatOpen,
      playerName: this.playerName,
      introCaption:
        this.phase === 'intro_cutscene' || this.phase === 'victory_cutscene'
          ? this.introCaption
          : null,
      introSub:
        this.phase === 'intro_cutscene' || this.phase === 'victory_cutscene'
          ? this.introSub
          : null,
      introProgress:
        this.phase === 'intro_cutscene' || this.phase === 'victory_cutscene'
          ? Math.round(this.introProgress * 40) / 40
          : 0,
      godMode: this.godMode,
      allLightsOn: this.allLightsOn,
      gamepadConnected: this.gamepadConnected,
      gamepadStyle: this.gamepadStyle,
    };

    const json = JSON.stringify(snapshot);
    if (!force && json === this.lastHudJson) return;
    this.lastHudJson = json;
    this.onHudUpdate(snapshot);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsedTime += dt;

    this.updateFlickerLights(this.elapsedTime);

    if (this.captionTimer > 0) this.captionTimer = Math.max(0, this.captionTimer - dt);
    if (this.rescueFlashTimer > 0) this.rescueFlashTimer = Math.max(0, this.rescueFlashTimer - dt);
    if (this.controlsHintTimer > 0) this.controlsHintTimer = Math.max(0, this.controlsHintTimer - dt);

    // 10-minute ship oxygen countdown during active play / chase / reveal (server ticks authoritatively in multiplayer)
    if (this.phase === 'playing' || this.phase === 'chase' || this.phase === 'reveal_cutscene') {
      if (!this.mpActive && !this.godMode) {
        this.oxygenRemaining = Math.max(0, this.oxygenRemaining - dt);
      }
      const sec = Math.ceil(this.oxygenRemaining);
      const milestones: { at: number; label: string; critical: boolean }[] = [
        { at: 300, label: 'O2 · 05:00', critical: false },
        { at: 180, label: 'O2 · 03:00', critical: false },
        { at: 120, label: 'O2 · 02:00', critical: false },
        { at: 60, label: 'O2 · 01:00', critical: true },
        { at: 30, label: 'O2 · 00:30', critical: true },
      ];
      for (const m of milestones) {
        if (sec <= m.at && !this.triggeredO2Milestones.has(m.at)) {
          this.triggeredO2Milestones.add(m.at);
          this.rescueFlashText = m.label;
          this.rescueFlashTimer = 3.2;
          this.audio.playOxygenWarning(m.critical);
        }
      }

      // Subtle hypoxia gasping during final 60 seconds
      if (this.oxygenRemaining <= 60 && this.oxygenRemaining > 0 && !this.godMode) {
        const gaspInterval = this.oxygenRemaining < 20 ? 2.4 : 4.2;
        if (this.elapsedTime - this.lastGaspTime > gaspInterval) {
          this.lastGaspTime = this.elapsedTime;
          this.audio.playSuffocationGasp();
        }
      }

      // Out of oxygen -> suffocation death cutscene with freshly generated line (singleplayer triggers locally)
      if (!this.mpActive && !this.godMode && this.oxygenRemaining <= 0 && this.phase !== 'reveal_cutscene') {
        const nearestMimic = this.actors.find((a) => a.isMimic) || null;
        this.triggerDeathCutscene(nearestMimic, 'oxygen');
      }
    }

    // Occasional distant eerie hull groan
    if (this.phase === 'playing' || this.phase === 'chase') {
      this.hullGroanTimer -= dt;
      if (this.hullGroanTimer <= 0) {
        this.hullGroanTimer = 9 + Math.random() * 14;
        this.audio.playHullGroan();
      }
    }

    // Gentle dust drift & power cell glint rotation
    if (this.dustPoints) {
      this.dustPoints.rotation.y = Math.sin(this.elapsedTime * 0.02) * 0.03;
      this.dustPoints.position.y = Math.sin(this.elapsedTime * 0.35) * 0.06;
    }
    for (let i = 0; i < this.batteries.length; i++) {
      const b = this.batteries[i];
      if (!b.collected) {
        b.mesh.rotation.y = this.elapsedTime * 0.75 + i;
      }
    }

    if (this.mpActive) {
      this.updateRemotePlayers(dt);
    }

    // Console / Gamepad polling during active gameplay & cutscenes
    const pad = this.gamepad.pollGameplay();
    this.gamepadConnected = pad.connected;
    this.gamepadStyle = pad.connected ? pad.style : null;
    if (!pad.connected || this.chatOpen || (this.phase !== 'playing' && this.phase !== 'chase')) {
      this.gamepadMoveX = 0;
      this.gamepadMoveY = 0;
      this.gamepadSprint = false;
    }

    if (pad.connected && !this.chatOpen) {
      if (
        pad.interactPressed ||
        pad.flashlightPressed ||
        pad.trackerPressed ||
        pad.pausePressed ||
        pad.skipPressed
      ) {
        this.audio.unlock();
      }
      if (this.phase === 'intro_cutscene') {
        if (this.introTimer > 0.45 && pad.skipPressed) {
          this.skipIntro();
        }
      } else if (this.phase === 'victory_cutscene') {
        if (this.victoryTimer > 0.45 && pad.skipPressed) {
          this.skipVictoryCutscene();
        }
      } else if (this.phase === 'playing' || this.phase === 'chase') {
        this.gamepadMoveX = pad.moveX;
        this.gamepadMoveY = pad.moveY;
        this.gamepadSprint = pad.sprintHeld;
        if (Math.abs(pad.lookX) > 0.001 || Math.abs(pad.lookY) > 0.001) {
          this.playerYaw -= pad.lookX * 2.55 * this.lookSensitivity * dt;
          this.playerPitch = THREE.MathUtils.clamp(
            this.playerPitch - pad.lookY * 1.9 * this.lookSensitivity * dt,
            -1.05,
            1.05,
          );
        }
        if (pad.interactPressed) this.tryInteract();
        if (pad.flashlightPressed) this.toggleFlashlight();
        if (pad.trackerPressed) this.toggleTracker();
        if (this.mpActive) {
          if (pad.micPressed) this.toggleLiveMic();
          if (pad.chatPressed) this.setChatOpen(true);
          if (pad.emoteUpPressed) this.triggerEmote('wave');
          if (pad.emoteRightPressed) this.triggerEmote('point');
          if (pad.emoteDownPressed) this.triggerEmote('follow');
          if (pad.emoteLeftPressed) this.triggerEmote('shush');
        }
        if (pad.pausePressed) {
          this.pauseGame();
        }
      }
    } else if (pad.connected) {
      this.gamepad.syncEdgeState();
    }

    if (this.phase === 'title') {
      this.updateTitleCamera(this.elapsedTime);
    } else if (this.phase === 'intro_cutscene') {
      this.updateIntroCutscene(dt);
    } else if (this.phase === 'victory_cutscene') {
      this.updateVictoryCutscene(dt);
    } else if (this.phase === 'playing' || this.phase === 'chase') {
      this.updatePlayer(dt);
      this.updateActors(dt);
    } else if (this.phase === 'paused' && this.mpActive) {
      // Keep the shared ship world alive while paused in online co-op
      this.updateActors(dt);
    } else if (this.phase === 'mp_waiting') {
      this.updateSpectateCamera(dt);
      this.updateActors(dt);
    } else if (this.phase === 'reveal_cutscene') {
      this.updateRevealCutscene(dt);
    } else if (this.phase === 'death_cutscene') {
      this.updateDeathCutscene(dt);
    } else if (this.phase === 'escaped' || this.phase === 'mp_lost') {
      this.camera.rotation.y += dt * 0.14;
    }

    // Update GPU directional camera motion blur velocity from actual frame-to-frame camera rotation
    let dyaw = this.camera.rotation.y - this.prevCamYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    let dpitch = this.camera.rotation.x - this.prevCamPitch;
    if (Math.abs(dyaw) > 0.45 || Math.abs(dpitch) > 0.45) {
      dyaw = 0;
      dpitch = 0;
    }
    this.prevCamYaw = this.camera.rotation.y;
    this.prevCamPitch = this.camera.rotation.x;

    // Only apply camera motion blur strongly during active control / cutscenes (crisp on title & menus)
    const blurEnabled =
      this.phase === 'playing' ||
      this.phase === 'chase' ||
      this.phase === 'intro_cutscene' ||
      this.phase === 'victory_cutscene' ||
      this.phase === 'reveal_cutscene' ||
      this.phase === 'death_cutscene';
    const rawVx = blurEnabled ? THREE.MathUtils.clamp(-dyaw * 0.62, -0.042, 0.042) : 0;
    const rawVy = blurEnabled ? THREE.MathUtils.clamp(dpitch * 0.56, -0.036, 0.036) : 0;
    // Fast attack, smooth decay so whip-turns feel velvety and cinematic
    const blurRate = Math.hypot(rawVx, rawVy) > Math.hypot(this.blurVelX, this.blurVelY) ? 22 : 12;
    this.blurVelX = THREE.MathUtils.damp(this.blurVelX, rawVx, blurRate, dt);
    this.blurVelY = THREE.MathUtils.damp(this.blurVelY, rawVy, blurRate, dt);

    if (this.postTarget && this.postScene && this.postCamera && this.postMaterial) {
      const blurMag = Math.hypot(this.blurVelX, this.blurVelY);
      const chroma = blurEnabled
        ? Math.min(0.012, blurMag * 0.16 + this.chaseIntensity * 0.0045 + (this.phase === 'death_cutscene' ? 0.006 : 0))
        : 0;
      this.postMaterial.uniforms.uBlurVel.value.set(this.blurVelX, this.blurVelY);
      this.postMaterial.uniforms.uChroma.value = chroma;
      this.postMaterial.uniforms.uTime.value = this.elapsedTime;

      this.renderer.setRenderTarget(this.postTarget);
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.postScene, this.postCamera);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.pushHud(false);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('gamepadconnected', this.handleGamepadChange);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadChange);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    if (this.postScene) {
      this.postScene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
    }
    this.clearVictoryStage();
    this.postTarget?.dispose();
    this.postMaterial?.dispose();
    this.tracker.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}
