import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { PlayerEmote, PropSpec } from './types';

export interface RigPoseOptions {
  hasTools?: boolean;
  flashlightOn?: boolean;
  trackerUp?: boolean;
  emote?: PlayerEmote | null;
  emoteTime?: number;
  turnVel?: number;
  pitch?: number;
}

export interface CharacterRig {
  root: THREE.Group;
  disguiseGroup: THREE.Group;
  alienGroup: THREE.Group;
  headPivot: THREE.Group;
  torsoGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  alienJaw: THREE.Group;
  alienHead: THREE.Group;
  alienLeftArm: THREE.Group;
  alienRightArm: THREE.Group;
  alienLeftLeg: THREE.Group;
  alienRightLeg: THREE.Group;
  skinMaskMesh: THREE.Mesh;
  eyeLeft: THREE.Mesh;
  eyeRight: THREE.Mesh;
  lampLight: THREE.PointLight | null;
  chestLampMat: THREE.MeshStandardMaterial;
  setRevealFactor: (t: number) => void;
  setHeldTools: (show: boolean, flashlightOn: boolean, trackerUp: boolean) => void;
  updateAnimation: (
    time: number,
    speed: number,
    isMimic: boolean,
    revealed: boolean,
    beckoning: boolean,
    chasing: boolean,
    pose?: RigPoseOptions,
  ) => void;
}

let _contactShadowTex: THREE.CanvasTexture | null = null;
function getContactShadowTexture(): THREE.CanvasTexture {
  if (_contactShadowTex) return _contactShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _contactShadowTex = new THREE.CanvasTexture(c);
  return _contactShadowTex;
}

let _consoleScreenTex: THREE.CanvasTexture | null = null;
function getConsoleScreenTexture(): THREE.CanvasTexture {
  if (_consoleScreenTex) return _consoleScreenTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#071319';
  ctx.fillRect(0, 0, 256, 96);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.lineWidth = 1;
  for (let x = 16; x < 256; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 8);
    ctx.lineTo(x, 88);
    ctx.stroke();
  }
  for (let y = 16; y < 96; y += 20) {
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(248, y);
    ctx.stroke();
  }

  // O2 / Hull telemetry trace
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 10; x <= 170; x += 4) {
    const y = 48 + Math.sin(x * 0.14) * 14 * Math.sin(x * 0.03);
    if (x === 10) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Warning status bars on right side
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(184, 18, 56, 8);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(184, 34, 38, 8);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('USV-09 O2 LOW', 12, 82);
  ctx.fillStyle = '#fca5a5';
  ctx.fillText('PWR 04%', 184, 62);

  _consoleScreenTex = new THREE.CanvasTexture(c);
  _consoleScreenTex.colorSpace = THREE.SRGBColorSpace;
  return _consoleScreenTex;
}

export function createCrewOrMimicRig(
  textures: ProceduralTextureSet,
  options: {
    isMimic: boolean;
    suitTint: number;
    helmetTint: number;
    eyeTint: number;
    eyeDrawing?: string;
    showHeldTools?: boolean;
  },
): CharacterRig {
  const root = new THREE.Group();

  // Soft contact shadow grounding feet onto metallic ship decks
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 1.05),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.014;
  root.add(contactShadow);

  // --- Disguised Crew Member Group (grounded at Y = 0) ---
  const disguiseGroup = new THREE.Group();
  root.add(disguiseGroup);

  const suitMat = new THREE.MeshStandardMaterial({
    map: textures.suitColor,
    color: options.suitTint,
    roughness: 0.84,
    metalness: 0.08,
  });

  const harnessMat = new THREE.MeshStandardMaterial({
    color: 0x16191e,
    roughness: 0.56,
    metalness: 0.42,
  });

  const helmetMat = new THREE.MeshStandardMaterial({
    color: options.helmetTint,
    roughness: 0.4,
    metalness: 0.55,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x4b535c,
    roughness: 0.36,
    metalness: 0.8,
  });

  const helmetEyeMat = new THREE.MeshStandardMaterial({
    color: options.eyeTint,
    emissive: options.eyeTint,
    emissiveIntensity: 1.9,
    roughness: 0.18,
  });

  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x121820,
    roughness: 0.14,
    metalness: 0.7,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  });

  const fleshMat = new THREE.MeshStandardMaterial({
    color: 0xb99684,
    roughness: 0.65,
    metalness: 0.02,
  });

  const chestLampMat = new THREE.MeshStandardMaterial({
    color: 0xdbe6f2,
    emissive: 0xdbe6f2,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });

  // Legs pivoted at hip (Y = 0.88)
  const makeLeg = (xOffset: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.88, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.24, 6, 10), suitMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    leg.add(thigh);

    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.14), harnessMat);
    kneePad.position.set(0, -0.4, 0.07);
    leg.add(kneePad);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.085, 0.36, 10), suitMat);
    shin.position.y = -0.58;
    shin.castShadow = true;
    leg.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.28), harnessMat);
    boot.position.set(0, -0.81, 0.05);
    boot.castShadow = true;
    leg.add(boot);

    return leg;
  };

  const leftLeg = makeLeg(-0.14);
  const rightLeg = makeLeg(0.14);
  disguiseGroup.add(leftLeg, rightLeg);

  // Pelvis & Torso
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.88, 0);
  disguiseGroup.add(torsoGroup);

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.24), harnessMat);
  pelvis.position.y = 0.05;
  torsoGroup.add(pelvis);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.56, 12), suitMat);
  chest.scale.set(1.06, 1, 0.78);
  chest.position.y = 0.38;
  chest.castShadow = true;
  torsoGroup.add(chest);

  // Harness straps & collar ring
  const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.34), harnessMat);
  strapL.position.set(-0.13, 0.39, 0);
  torsoGroup.add(strapL);
  const strapR = strapL.clone();
  strapR.position.x = 0.13;
  torsoGroup.add(strapR);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.032, 8, 18), metalMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.67;
  torsoGroup.add(collar);

  // Oxygen Backpack (silhouette read from behind when player approaches!)
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.17), harnessMat);
  pack.position.set(0, 0.42, -0.2);
  pack.castShadow = true;
  torsoGroup.add(pack);

  const tankL = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.38, 10), metalMat);
  tankL.position.set(-0.085, 0.42, -0.28);
  torsoGroup.add(tankL);
  const tankR = tankL.clone();
  tankR.position.x = 0.085;
  torsoGroup.add(tankR);

  // Small backpack status beacon (subtle warm dot so crew reads in darkness!)
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xffe2b0,
    emissive: 0xffb35c,
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  const backBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.035, 0.02), beaconMat);
  backBeacon.position.set(0, 0.58, -0.295);
  torsoGroup.add(backBeacon);

  // Chest flashlight housing
  const chestLightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.06), chestLampMat);
  chestLightMesh.position.set(0.08, 0.51, 0.2);
  torsoGroup.add(chestLightMesh);

  // Rely on emissive chest lamp & back beacon instead of per-actor PointLight for massive FPS boost
  const lampLight: THREE.PointLight | null = null;

  // Arms pivoted at shoulder
  const makeArm = (xOffset: number) => {
    const arm = new THREE.Group();
    arm.position.set(xOffset, 0.6, 0);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), harnessMat);
    arm.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.28, 8), suitMat);
    upper.position.y = -0.15;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.052, 0.28, 8), suitMat);
    forearm.position.set(0, -0.39, 0.03);
    forearm.rotation.x = -0.2;
    arm.add(forearm);

    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.095), harnessMat);
    glove.position.set(0, -0.55, 0.06);
    arm.add(glove);

    return arm;
  };

  const leftArm = makeArm(-0.3);
  const rightArm = makeArm(0.3);
  torsoGroup.add(leftArm, rightArm);

  // --- Held 3D Flashlight (right hand) & Motion Tracker (left hand) for multiplayer players ---
  const heldFlashGroup = new THREE.Group();
  heldFlashGroup.position.set(0, -0.56, 0.085);
  // Orient -Z viewmodel forward axis down along arm -Y (so raising arm rot.x = -1.25 aims straight +Z)
  heldFlashGroup.rotation.x = -Math.PI / 2;

  const hfGripMat = new THREE.MeshStandardMaterial({ color: 0x111316, roughness: 0.85, metalness: 0.2 });
  const hfHeadMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.4, metalness: 0.85 });
  const hfLensMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: 0xffe4b3,
    emissiveIntensity: 2.8,
    roughness: 0.12,
  });

  const hfShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.22, 10), hfGripMat);
  hfShaft.rotation.x = Math.PI / 2;
  heldFlashGroup.add(hfShaft);

  const hfHead = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.028, 0.08, 12), hfHeadMat);
  hfHead.rotation.x = Math.PI / 2;
  hfHead.position.z = -0.125;
  heldFlashGroup.add(hfHead);

  const hfLens = new THREE.Mesh(new THREE.CircleGeometry(0.039, 12), hfLensMat);
  hfLens.position.z = -0.168;
  hfLens.rotation.y = Math.PI;
  heldFlashGroup.add(hfLens);

  rightArm.add(heldFlashGroup);

  const heldTrackerGroup = new THREE.Group();
  heldTrackerGroup.position.set(0.03, -0.57, 0.085);
  // Screen faces +Y locally (back toward wearer's eyes & visible at chest angle when leftArm lifts rot.x = -1.2)
  heldTrackerGroup.rotation.set(-Math.PI / 2, 0.15, 0);

  const htBodyMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.52, metalness: 0.68 });
  const htScreenMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x4ade80,
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });
  const htCasing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.21, 0.036), htBodyMat);
  heldTrackerGroup.add(htCasing);
  const htScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.125, 0.125), htScreenMat);
  htScreen.position.set(0, 0.018, 0.02);
  heldTrackerGroup.add(htScreen);

  leftArm.add(heldTrackerGroup);

  const showToolsInitial = Boolean(options.showHeldTools);
  heldFlashGroup.visible = showToolsInitial;
  heldTrackerGroup.visible = false;

  // Head pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.71, 0);
  torsoGroup.add(headPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.1, 8), fleshMat);
  neck.position.y = 0.04;
  headPivot.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), fleshMat);
  head.scale.set(0.92, 1.08, 0.98);
  head.position.y = 0.17;
  head.castShadow = true;
  headPivot.add(head);

  // Crew helmet shell (customizable color!)
  const helmetShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.175, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.72),
    helmetMat,
  );
  helmetShell.position.set(0, 0.185, -0.02);
  helmetShell.rotation.x = -0.35;
  helmetShell.castShadow = true;
  headPivot.add(helmetShell);

  const visorBand = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.095, 0.12),
    visorMat,
  );
  visorBand.position.set(0, 0.2, 0.105);
  headPivot.add(visorBand);

  // Subtle colored eyes visible inside the dark helmet visor
  const visorEyeGeo = new THREE.SphereGeometry(0.02, 8, 8);
  const visorEyeL = new THREE.Mesh(visorEyeGeo, helmetEyeMat);
  visorEyeL.position.set(-0.055, 0.205, 0.168);
  const visorEyeR = visorEyeL.clone();
  visorEyeR.position.x = 0.055;
  headPivot.add(visorEyeL, visorEyeR);

  // Optional player-drawn visor eyes texture
  if (options.eyeDrawing && typeof document !== 'undefined') {
    const eyeCanvas = document.createElement('canvas');
    eyeCanvas.width = 128;
    eyeCanvas.height = 64;
    const ectx = eyeCanvas.getContext('2d');
    const eyeTex = new THREE.CanvasTexture(eyeCanvas);
    eyeTex.colorSpace = THREE.SRGBColorSpace;
    const drawMat = new THREE.MeshBasicMaterial({
      map: eyeTex,
      transparent: true,
      depthWrite: false,
    });
    const drawPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.088), drawMat);
    drawPlane.position.set(0, 0.2, 0.167);
    headPivot.add(drawPlane);

    const img = new Image();
    img.onload = () => {
      if (!ectx) return;
      ectx.clearRect(0, 0, 128, 64);
      ectx.drawImage(img, 0, 0, 128, 64);
      eyeTex.needsUpdate = true;
    };
    img.src = options.eyeDrawing;
    visorEyeL.visible = false;
    visorEyeR.visible = false;
  }

  // --- Grotesque Alien True Form (Towering predator wearing torn crew skin mask) ---
  const alienGroup = new THREE.Group();
  alienGroup.visible = false;
  root.add(alienGroup);

  const chitinMat = new THREE.MeshStandardMaterial({
    map: textures.chitinColor,
    bumpMap: textures.chitinBump,
    bumpScale: 0.04,
    color: 0x241618,
    roughness: 0.36,
    metalness: 0.28,
  });

  const boneMat = new THREE.MeshStandardMaterial({
    color: 0xa69382,
    roughness: 0.62,
    metalness: 0.04,
  });

  const sinewMat = new THREE.MeshStandardMaterial({
    color: 0x5c1116,
    roughness: 0.24,
    metalness: 0.1,
    emissive: 0x220204,
    emissiveIntensity: 0.55,
  });

  const skinMaskMat = new THREE.MeshStandardMaterial({
    map: textures.skinMaskColor,
    bumpMap: textures.skinMaskBump,
    bumpScale: 0.055,
    color: 0xd0b8aa,
    roughness: 0.52,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: 0xff8c2a,
    emissiveIntensity: 3.4,
    roughness: 0.15,
  });

  // Inverted double-jointed stalking legs
  const makeAlienLeg = (xOffset: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 1.24, 0);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.055, 0.56, 8), chitinMat);
    upper.position.set(0, -0.25, -0.06);
    upper.rotation.x = 0.28;
    leg.add(upper);

    const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.038, 0.52, 8), boneMat);
    mid.position.set(0, -0.68, -0.04);
    mid.rotation.x = -0.38;
    leg.add(mid);

    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.028, 0.44, 8), chitinMat);
    lower.position.set(0, -1.04, 0.04);
    lower.rotation.x = 0.14;
    leg.add(lower);

    const talon = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.24, 6), boneMat);
    talon.rotation.x = Math.PI / 2;
    talon.position.set(0, -1.21, 0.15);
    leg.add(talon);

    return leg;
  };

  const alienLeftLeg = makeAlienLeg(-0.22);
  const alienRightLeg = makeAlienLeg(0.22);
  alienGroup.add(alienLeftLeg, alienRightLeg);

  // Gaunt skeletal torso + rib cage + spinal blades
  const alienSpine = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.96, 10), chitinMat);
  alienSpine.position.set(0, 1.66, -0.04);
  alienSpine.rotation.x = 0.16;
  alienGroup.add(alienSpine);

  for (let i = 0; i < 5; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.21 + i * 0.015, 0.024, 6, 14, Math.PI * 1.4), boneMat);
    rib.position.set(0, 1.45 + i * 0.13, 0.03);
    rib.rotation.x = Math.PI / 2 + 0.15;
    rib.rotation.z = -Math.PI * 0.2;
    alienGroup.add(rib);

    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.26 + i * 0.04, 6), chitinMat);
    dorsal.position.set(0, 1.48 + i * 0.14, -0.22 - i * 0.02);
    dorsal.rotation.x = -Math.PI * 0.35;
    alienGroup.add(dorsal);
  }

  // Raw exposed muscle core inside chest
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), sinewMat);
  core.scale.set(1, 1.6, 0.9);
  core.position.set(0, 1.78, 0.06);
  alienGroup.add(core);

  // Shoulders & horrifying elongated clawed arms
  const makeAlienArm = (xOffset: number, mirror: number) => {
    const arm = new THREE.Group();
    arm.position.set(xOffset, 2.08, 0.02);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), chitinMat);
    arm.add(cap);

    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.38, 6), boneMat);
    spike.position.set(mirror * 0.1, 0.18, -0.05);
    spike.rotation.z = -mirror * 0.48;
    arm.add(spike);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.62, 8), chitinMat);
    upper.position.set(mirror * 0.04, -0.3, 0.02);
    upper.rotation.z = mirror * 0.1;
    arm.add(upper);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.032, 0.68, 8), sinewMat);
    forearm.position.set(mirror * 0.09, -0.82, 0.18);
    forearm.rotation.x = -0.45;
    arm.add(forearm);

    // Three razor-long talons per hand
    for (let c = -1; c <= 1; c++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.34, 5), boneMat);
      claw.position.set(mirror * 0.09 + c * 0.045, -1.16, 0.36);
      claw.rotation.x = 2.4;
      claw.rotation.z = c * 0.18;
      arm.add(claw);
    }

    return arm;
  };

  const alienLeftArm = makeAlienArm(-0.34, -1);
  const alienRightArm = makeAlienArm(0.34, 1);
  alienGroup.add(alienLeftArm, alienRightArm);

  // Towering alien head + unhinged jaw + TORN HUMAN SKIN MASK
  const alienHead = new THREE.Group();
  alienHead.position.set(0, 2.22, 0.1);
  alienGroup.add(alienHead);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), chitinMat);
  cranium.scale.set(0.95, 1.15, 1.48);
  cranium.position.set(0, 0.06, -0.09);
  alienHead.add(cranium);

  // Elongated skull crown
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.54, 10), chitinMat);
  crest.rotation.x = -Math.PI * 0.56;
  crest.position.set(0, 0.15, -0.34);
  alienHead.add(crest);

  // Exposed raw flesh skull face beneath the mask
  const rawFace = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), sinewMat);
  rawFace.scale.set(0.96, 1.18, 0.8);
  rawFace.position.set(0, 0.04, 0.08);
  alienHead.add(rawFace);

  // Glowing hollow predator eyes peering THROUGH the mask holes
  const eyeLeft = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), eyeMat);
  eyeLeft.position.set(-0.085, 0.08, 0.255);
  const eyeRight = eyeLeft.clone();
  eyeRight.position.set(0.09, 0.065, 0.255);
  alienHead.add(eyeLeft, eyeRight);

  // Unhinged mandible jaw + jagged teeth
  const alienJaw = new THREE.Group();
  alienJaw.position.set(0, -0.06, 0.08);
  alienHead.add(alienJaw);

  const mandible = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.26), sinewMat);
  mandible.position.set(0, -0.08, 0.08);
  alienJaw.add(mandible);

  for (let i = -3; i <= 3; i++) {
    const toothTop = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.075, 5), boneMat);
    toothTop.rotation.x = Math.PI;
    toothTop.position.set(i * 0.032, -0.02, 0.21);
    alienHead.add(toothTop);

    const toothBot = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.07, 5), boneMat);
    toothBot.position.set(i * 0.03, -0.01, 0.2);
    alienJaw.add(toothBot);
  }

  // Side mandibles curling outside cheeks
  for (const side of [-1, 1]) {
    const mand = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.28, 6), chitinMat);
    mand.position.set(side * 0.18, -0.06, 0.16);
    mand.rotation.z = side * 0.65;
    mand.rotation.x = 0.85;
    alienJaw.add(mand);
  }

  // THE GROTESQUE TORN HUMAN FACE SKIN MASK stretched & stapled onto the front of the alien skull
  const maskGeo = new THREE.SphereGeometry(0.258, 22, 18, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.16, Math.PI * 0.68);
  const posAttr = maskGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    // Warp mask so it looks hand-torn and unevenly stretched over alien bone
    const warp = Math.sin(vy * 14 + vx * 9) * 0.014;
    const droop = vy < 0 ? Math.abs(vy) * 0.22 : 0;
    posAttr.setXYZ(i, vx * 0.94 + warp, vy * 1.16 - droop, vz + Math.abs(warp) * 0.5);
  }
  maskGeo.computeVertexNormals();
  const skinMaskMesh = new THREE.Mesh(maskGeo, skinMaskMat);
  skinMaskMesh.rotation.y = Math.PI / 2;
  skinMaskMesh.position.set(0, 0.04, 0.065);
  skinMaskMesh.rotation.z = -0.08; // slightly crooked mask!
  alienHead.add(skinMaskMesh);

  // Remnant shredded orange EVA collar hanging off the alien's shoulders
  const shreddedSuit = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 0.26, 10, 1, true), suitMat);
  shreddedSuit.position.set(0, 1.98, -0.02);
  shreddedSuit.material = suitMat.clone();
  (shreddedSuit.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  alienGroup.add(shreddedSuit);

  const setRevealFactor = (t: number) => {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    if (clamped < 0.35) {
      disguiseGroup.visible = true;
      alienGroup.visible = false;
      disguiseGroup.scale.setScalar(1);
    } else if (clamped < 0.62) {
      // Horrific burst transition: disguise twists/shrinks down as towering alien emerges
      const u = (clamped - 0.35) / 0.27;
      disguiseGroup.visible = u < 0.85;
      alienGroup.visible = true;
      disguiseGroup.scale.set(1 + u * 0.16, 1 - u * 0.45, 1 + u * 0.16);
      alienGroup.scale.set(0.76 + u * 0.28, 0.72 + u * 0.32, 0.76 + u * 0.28);
      alienJaw.rotation.x = u * 0.82;
    } else {
      disguiseGroup.visible = false;
      alienGroup.visible = true;
      alienGroup.scale.setScalar(1.04);
      alienJaw.rotation.x = 0.68 + Math.sin(clamped * 24) * 0.14;
    }
  };

  let trackerBlend = 0;

  const setHeldTools = (show: boolean, flashlightOn: boolean, trackerUp: boolean) => {
    heldFlashGroup.visible = show;
    hfLensMat.emissiveIntensity = flashlightOn ? 3.2 : 0.04;
    hfLensMat.color.setHex(flashlightOn ? 0xfff5dc : 0x16191e);
    heldTrackerGroup.visible = show && (trackerUp || trackerBlend > 0.06);
    htScreenMat.emissiveIntensity = trackerUp ? 2.1 : 0.25;
  };

  const updateAnimation = (
    time: number,
    speed: number,
    isMimic: boolean,
    revealed: boolean,
    beckoning: boolean,
    chasing: boolean,
    pose?: RigPoseOptions,
  ) => {
    if (!revealed) {
      const walkAmp = Math.min(1, speed / 2.2);
      const sprintMix = Math.max(0, Math.min(1, (speed - 3.6) / 2.4));
      const stride = time * (5.2 + speed * 1.45);
      const swing = (0.55 + sprintMix * 0.26) * walkAmp;

      leftLeg.rotation.x = Math.sin(stride) * swing;
      rightLeg.rotation.x = -Math.sin(stride) * swing;

      const breath = Math.sin(time * 2.1) * 0.012 * (1 - walkAmp * 0.6);
      const stepBounce = Math.abs(Math.sin(stride)) * (0.042 + sprintMix * 0.032) * walkAmp;

      const emote = pose?.emote ?? null;
      const et = pose?.emoteTime ?? time;
      const hasTools = Boolean(pose?.hasTools);
      const flashOn = Boolean(pose?.flashlightOn);
      const wantTracker = Boolean(pose?.trackerUp);
      trackerBlend += ((wantTracker ? 1 : 0) - trackerBlend) * 0.18;
      if (hasTools) {
        heldTrackerGroup.visible = wantTracker || trackerBlend > 0.06;
      }

      // Base torso locomotion (forward sprint lean + counter twist + turn banking)
      torsoGroup.position.y = 0.88 + breath + stepBounce;
      torsoGroup.rotation.x = walkAmp * (0.05 + sprintMix * 0.16);
      torsoGroup.rotation.y = Math.sin(stride) * (0.07 + sprintMix * 0.05) * walkAmp;
      const turnBank = THREE.MathUtils.clamp(-(pose?.turnVel ?? 0) * 0.045, -0.18, 0.18);

      // Default natural arm swings
      const armSwing = (0.42 + sprintMix * 0.28) * walkAmp;
      let targetLArmX = -0.06 - Math.sin(stride) * armSwing;
      let targetLArmZ = 0.05;
      let targetLArmY = 0;
      let targetRArmX = -0.06 + Math.sin(stride) * armSwing;
      let targetRArmZ = -0.05;

      if (hasTools) {
        // Right arm holds the 3D flashlight naturally (aimed forward when ON, lowered at side when OFF)
        if (flashOn) {
          targetRArmX = -1.24 + Math.sin(stride) * 0.07 * walkAmp + (pose?.pitch ?? 0) * 0.55;
          targetRArmZ = -0.06;
        } else {
          targetRArmX = -0.24 - Math.sin(stride) * 0.22 * walkAmp;
          targetRArmZ = -0.06;
        }

        // Left arm raises the CRT radar smoothly into chest view when trackerUp is true
        if (trackerBlend > 0.03) {
          const raiseX = -1.18 + Math.sin(stride) * 0.05 * walkAmp;
          targetLArmX = THREE.MathUtils.lerp(targetLArmX, raiseX, trackerBlend);
          targetLArmZ = THREE.MathUtils.lerp(targetLArmZ, 0.42, trackerBlend);
          targetLArmY = THREE.MathUtils.lerp(0, -0.22, trackerBlend);
        }
      }

      if (beckoning) {
        targetRArmX = -1.6 + Math.sin(time * 5.2) * 0.32;
        targetRArmZ = -0.35 + Math.cos(time * 4.5) * 0.2;
        targetLArmX = -0.25;
      }

      if (emote === 'wave') {
        targetRArmX = -2.42;
        targetRArmZ = -0.58 + Math.sin(et * 10.5) * 0.48;
      } else if (emote === 'point') {
        targetRArmX = -1.55 + (pose?.pitch ?? 0) * 0.55;
        targetRArmZ = 0.05;
        torsoGroup.rotation.x += 0.1;
      } else if (emote === 'follow') {
        targetRArmX = -1.88 + Math.sin(et * 7.5) * 0.48;
        targetRArmZ = -0.32 + Math.cos(et * 7.5) * 0.2;
      } else if (emote === 'shush') {
        targetLArmX = -1.94;
        targetLArmZ = 0.46;
        targetLArmY = -0.18;
        torsoGroup.position.y -= 0.06;
      }

      leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, targetLArmX, 0.28);
      leftArm.rotation.z = THREE.MathUtils.lerp(leftArm.rotation.z, targetLArmZ, 0.28);
      leftArm.rotation.y = THREE.MathUtils.lerp(leftArm.rotation.y, targetLArmY, 0.28);
      rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, targetRArmX, 0.28);
      rightArm.rotation.z = THREE.MathUtils.lerp(rightArm.rotation.z, targetRArmZ, 0.28);

      // Subtle mimic tell made almost indistinguishable from human idle
      if (isMimic) {
        const rareTwitch = Math.sin(time * 0.55) * Math.sin(time * 7.1);
        headPivot.rotation.z = rareTwitch > 0.94 ? 0.18 : Math.sin(time * 0.85) * 0.05;
        headPivot.rotation.y = Math.sin(time * 0.65) * 0.12;
        headPivot.rotation.x = 0;
        torsoGroup.rotation.z = turnBank;
      } else {
        const idleHeadX = emote === 'shush'
          ? 0.14 + Math.sin(et * 4.5) * 0.06
          : (pose?.pitch ?? 0) * 0.65;
        const idleHeadZ = emote === 'wave' ? -0.12 + Math.sin(et * 5) * 0.05 : Math.sin(time * 0.85) * 0.035;
        const idleHeadY = hasTools
          ? Math.sin(time * 0.9) * 0.06 * (1 - walkAmp * 0.7)
          : Math.sin(time * 0.62) * 0.12;
        headPivot.rotation.z = THREE.MathUtils.lerp(headPivot.rotation.z, idleHeadZ, 0.22);
        headPivot.rotation.y = THREE.MathUtils.lerp(headPivot.rotation.y, idleHeadY, 0.22);
        headPivot.rotation.x = THREE.MathUtils.lerp(headPivot.rotation.x, idleHeadX, 0.22);
        torsoGroup.rotation.z = THREE.MathUtils.lerp(torsoGroup.rotation.z, turnBank, 0.22);
      }
    } else {
      // Grotesque alien stalk/chase animation
      const stride = time * (chasing ? 12.5 : 6.0);
      const amp = chasing ? 0.75 : 0.45;
      alienLeftLeg.rotation.x = Math.sin(stride) * amp;
      alienRightLeg.rotation.x = -Math.sin(stride) * amp;
      alienLeftArm.rotation.x = chasing ? -1.1 + Math.sin(stride * 1.2) * 0.42 : -0.4 + Math.sin(time * 2) * 0.18;
      alienRightArm.rotation.x = chasing ? -1.15 - Math.sin(stride * 1.2) * 0.42 : -0.45 - Math.sin(time * 2) * 0.18;
      alienHead.rotation.z = Math.sin(time * 7.8) * 0.16;
      alienHead.rotation.y = Math.sin(time * 5.2) * 0.12;
      alienJaw.rotation.x = chasing
        ? 0.55 + Math.abs(Math.sin(time * 14)) * 0.45
        : 0.42 + Math.sin(time * 4.5) * 0.14;
      skinMaskMesh.rotation.z = -0.08 + Math.sin(time * 11) * 0.03;
    }
  };

  return {
    root,
    disguiseGroup,
    alienGroup,
    headPivot,
    torsoGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    alienJaw,
    alienHead,
    alienLeftArm,
    alienRightArm,
    alienLeftLeg,
    alienRightLeg,
    skinMaskMesh,
    eyeLeft,
    eyeRight,
    lampLight,
    chestLampMat,
    setRevealFactor,
    setHeldTools,
    updateAnimation,
  };
}

export interface MotionTrackerDevice {
  group: THREE.Group;
  updateScreen: (
    time: number,
    sweepAngle: number,
    contacts: { dx: number; dz: number; intensity: number }[],
    battery: number,
    oxygenRemaining: number,
  ) => void;
  dispose: () => void;
}

export function createMotionTrackerDevice(): MotionTrackerDevice {
  const group = new THREE.Group();

  const casingMat = new THREE.MeshStandardMaterial({
    color: 0x20252b,
    roughness: 0.55,
    metalness: 0.65,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x454e57,
    roughness: 0.35,
    metalness: 0.8,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.31, 0.045), casingMat);
  group.add(body);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.06), trimMat);
  grip.position.set(0, -0.22, -0.01);
  grip.rotation.x = 0.25;
  group.add(grip);

  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.205, 0.016), trimMat);
  bezel.position.set(0, 0.03, 0.025);
  group.add(bezel);

  // Canvas-backed CRT phosphor screen
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const screenTex = new THREE.CanvasTexture(canvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;

  const screenMat = new THREE.MeshBasicMaterial({
    map: screenTex,
  });
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.182, 0.182), screenMat);
  screenMesh.position.set(0, 0.03, 0.034);
  group.add(screenMesh);

  const updateScreen = (
    time: number,
    sweepAngle: number,
    contacts: { dx: number; dz: number; intensity: number }[],
    battery: number,
    oxygenRemaining: number,
  ) => {
    ctx.fillStyle = '#04110b';
    ctx.fillRect(0, 0, 256, 256);

    const cx = 128;
    const cy = 198;
    const maxR = 166;

    // Range arcs (classic forward cone motion tracker)
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.24)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (maxR * i) / 4, -Math.PI * 0.86, -Math.PI * 0.14);
      ctx.stroke();
    }

    // Center & cone lines
    const coneHalf = Math.PI * 0.36;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(-coneHalf) * maxR, cy - Math.cos(-coneHalf) * maxR);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(coneHalf) * maxR, cy - Math.cos(coneHalf) * maxR);
    ctx.stroke();

    // Sweeping phosphor wave + fading persistence wake
    const sweepFrac = ((sweepAngle % 1) + 1) % 1;
    const sweepR = sweepFrac * maxR;
    for (let trail = 1; trail <= 3; trail++) {
      const tr = sweepR - trail * 9;
      if (tr > 4) {
        ctx.strokeStyle = `rgba(74, 222, 128, ${0.22 - trail * 0.06})`;
        ctx.lineWidth = 4 - trail;
        ctx.beginPath();
        ctx.arc(cx, cy, tr, -Math.PI * 0.86, -Math.PI * 0.14);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(134, 239, 172, 0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, sweepR, -Math.PI * 0.86, -Math.PI * 0.14);
    ctx.stroke();

    // Blips for nearby moving contacts (player cannot distinguish crew from mimics!)
    for (const c of contacts) {
      const dist = Math.hypot(c.dx, c.dz);
      if (dist > 34) continue;
      // Forward is -dz in local screen coords
      const px = cx + (c.dx / 34) * maxR;
      const py = cy + (c.dz / 34) * maxR;
      if (px < 10 || px > 246 || py < 10 || py > 236) continue;
      const alpha = Math.max(0.25, Math.min(1, c.intensity));
      const g = ctx.createRadialGradient(px, py, 0, px, py, 14);
      g.addColorStop(0, `rgba(220, 255, 225, ${alpha})`);
      g.addColorStop(0.4, `rgba(74, 222, 128, ${alpha * 0.75})`);
      g.addColorStop(1, 'rgba(74, 222, 128, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, 14, 0, Math.PI * 2);
      ctx.fill();

      // Subtle close-proximity tension ring when contact is < 8m away
      if (dist < 8.5) {
        const ringU = (time * 2.2) % 1;
        ctx.strokeStyle = `rgba(187, 247, 208, ${(1 - ringU) * 0.7})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 5 + ringU * 14, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Player origin marker
    ctx.fillStyle = '#86efac';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx - 5, cy + 4);
    ctx.lineTo(cx + 5, cy + 4);
    ctx.closePath();
    ctx.fill();

    // Diegetic subtle scanlines & battery flicker bar etched at bottom
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < 256; y += 4) {
      ctx.fillRect(0, y, 256, 1.5);
    }

    // Minimal battery bar on the physical device corner
    const bw = Math.round(48 * Math.max(0, Math.min(1, battery)));
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(18, 226, 52, 10);
    ctx.fillStyle = battery < 0.25 ? (Math.sin(time * 12) > 0 ? '#ef4444' : '#7f1d1d') : '#4ade80';
    ctx.fillRect(20, 228, bw, 6);

    if (battery < 0.22 && Math.sin(time * 8) > 0) {
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('LOW CELL', 78, 235);
    }

    // Distance readout etched on physical unit
    ctx.fillStyle = 'rgba(134, 239, 172, 0.8)';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('35M', 202, 236);

    // Diegetic Oxygen Countdown on top-left corner of the physical CRT screen
    const sec = Math.max(0, Math.ceil(oxygenRemaining));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    const isLowO2 = sec <= 180;
    const isCritO2 = sec <= 60;
    ctx.fillStyle = isCritO2
      ? Math.sin(time * 9) > 0
        ? '#f87171'
        : '#991b1b'
      : isLowO2
        ? '#fbbf24'
        : 'rgba(134, 239, 172, 0.86)';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`O2 ${mm}:${ss}`, 18, 28);

    screenTex.needsUpdate = true;
  };

  return {
    group,
    updateScreen,
    dispose: () => {
      screenTex.dispose();
      screenMat.dispose();
    },
  };
}

export interface FlashlightViewmodel {
  group: THREE.Group;
  lensMat: THREE.MeshStandardMaterial;
}

export function createFlashlightViewmodel(): FlashlightViewmodel {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e2228,
    roughness: 0.42,
    metalness: 0.84,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x111316,
    roughness: 0.88,
    metalness: 0.14,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    roughness: 0.3,
    metalness: 0.88,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: 0xffe4b3,
    emissiveIntensity: 2.2,
    roughness: 0.12,
  });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.24, 12), gripMat);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);

  // Power button + machined collar ring
  const switchBtn = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.024), trimMat);
  switchBtn.position.set(0, 0.032, -0.05);
  g.add(switchBtn);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.007, 8, 16), trimMat);
  collar.position.z = -0.175;
  g.add(collar);

  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.03, 0.09, 14), bodyMat);
  head.rotation.x = Math.PI / 2;
  head.position.z = -0.14;
  g.add(head);

  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.042, 14), lensMat);
  lens.position.z = -0.186;
  lens.rotation.y = Math.PI;
  g.add(lens);

  return { group: g, lensMat };
}

export function createBatteryPickupMesh(): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x262b30,
    roughness: 0.4,
    metalness: 0.78,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.9,
    roughness: 0.25,
  });

  const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.34, 12), bodyMat);
  casing.position.y = 0.17;
  g.add(casing);

  const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.096, 0.055, 12), glowMat);
  band1.position.y = 0.23;
  g.add(band1);

  const band2 = band1.clone();
  band2.position.y = 0.11;
  g.add(band2);

  // Subtle emissive halo disc on floor (zero lighting cost vs PointLight)
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.14, 0.32, 16),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.02;
  g.add(halo);

  return g;
}

let _propMats: {
  metalDark: THREE.MeshStandardMaterial;
  metalRust: THREE.MeshStandardMaterial;
  hazardAmber: THREE.MeshStandardMaterial;
  glassCyan: THREE.MeshPhysicalMaterial;
  screenMat: THREE.MeshBasicMaterial;
  podLedMat: THREE.MeshBasicMaterial;
} | null = null;

function getPropMaterials() {
  if (_propMats) return _propMats;
  _propMats = {
    metalDark: new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.48,
      metalness: 0.78,
    }),
    metalRust: new THREE.MeshStandardMaterial({
      color: 0x4b3328,
      roughness: 0.78,
      metalness: 0.32,
    }),
    hazardAmber: new THREE.MeshStandardMaterial({
      color: 0xc98a22,
      roughness: 0.42,
      metalness: 0.25,
    }),
    glassCyan: new THREE.MeshPhysicalMaterial({
      color: 0x2f6475,
      emissive: 0x133845,
      emissiveIntensity: 0.55,
      roughness: 0.16,
      metalness: 0.15,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.74,
    }),
    screenMat: new THREE.MeshBasicMaterial({
      map: getConsoleScreenTexture(),
    }),
    podLedMat: new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
    }),
  };
  return _propMats;
}

export function createShipPropMesh(spec: PropSpec): THREE.Group {
  const g = new THREE.Group();
  const { metalDark, metalRust, hazardAmber, glassCyan, screenMat, podLedMat } = getPropMaterials();

  if (spec.kind === 'crate') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.96, 1.15), metalRust);
    box.position.y = 0.48;
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.14, 1.22), metalDark);
    frame.position.y = 0.9;
    g.add(frame);
    const hazardBar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.07, 1.18), hazardAmber);
    hazardBar.position.y = 0.48;
    g.add(hazardBar);
  } else if (spec.kind === 'console') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.95, 0.75), metalDark);
    base.position.y = 0.475;
    base.castShadow = true;
    g.add(base);
    const slant = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.32, 0.56), metalDark);
    slant.position.set(0, 1.05, -0.06);
    slant.rotation.x = 0.52;
    g.add(slant);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.44), screenMat);
    screen.position.set(0, 1.14, 0.185);
    screen.rotation.x = -0.35;
    g.add(screen);
    const keyDeck = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.06, 0.24), metalRust);
    keyDeck.position.set(0, 0.92, 0.29);
    g.add(keyDeck);
  } else if (spec.kind === 'cryo') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.52, 2.2), metalDark);
    base.position.y = 0.26;
    g.add(base);
    const berth = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.08, 1.85), metalRust);
    berth.position.y = 0.53;
    g.add(berth);
    const dome = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 1.9, 12, 1, false, 0, Math.PI),
      glassCyan,
    );
    dome.rotation.z = Math.PI / 2;
    dome.rotation.y = Math.PI / 2;
    dome.position.y = 0.52;
    g.add(dome);
    for (const rz of [-0.5, 0.0, 0.5]) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(0.47, 0.025, 6, 14, Math.PI),
        metalDark,
      );
      rib.position.set(0, 0.52, rz);
      g.add(rib);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.88, 0.3), metalDark);
    cap.position.set(0, 0.55, -0.98);
    g.add(cap);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.04), podLedMat);
    led.position.set(0, 0.82, -0.82);
    g.add(led);
  } else if (spec.kind === 'table') {
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.95), metalDark);
    top.position.y = 0.84;
    top.castShadow = true;
    g.add(top);
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.82, 0.72), metalDark);
    leg1.position.set(-0.74, 0.41, 0);
    const leg2 = leg1.clone();
    leg2.position.x = 0.74;
    g.add(leg1, leg2);
  } else if (spec.kind === 'barrel') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.96, 12), metalRust);
    b.position.y = 0.48;
    b.castShadow = true;
    g.add(b);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.325, 0.14, 12), hazardAmber);
    band.position.y = 0.58;
    g.add(band);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 6, 16), metalDark);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.94;
    g.add(rim);
  }

  g.rotation.y = spec.rotY;
  return g;
}
