import * as THREE from 'three';

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, Math.min(8, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  floorColor: THREE.CanvasTexture;
  floorBump: THREE.CanvasTexture;
  floorRough: THREE.CanvasTexture;
  wallColor: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
  ceilingColor: THREE.CanvasTexture;
  skinMaskColor: THREE.CanvasTexture;
  skinMaskBump: THREE.CanvasTexture;
  chitinColor: THREE.CanvasTexture;
  chitinBump: THREE.CanvasTexture;
  suitColor: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const textures: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    textures.push(t);
    return t;
  };

  // --- Grated Industrial Steel Floor ---
  const [fCol, fCtx] = makeCanvas(512, 512);
  const [fBmp, fbCtx] = makeCanvas(512, 512);
  const [fRgh, frCtx] = makeCanvas(512, 512);

  fCtx.fillStyle = '#111316';
  fCtx.fillRect(0, 0, 512, 512);
  fbCtx.fillStyle = '#404040';
  fbCtx.fillRect(0, 0, 512, 512);
  frCtx.fillStyle = '#9a9a9a';
  frCtx.fillRect(0, 0, 512, 512);

  // Heavy grime, dried oil & rust pools
  for (let i = 0; i < 1100; i++) {
    const x = hash2D(i, 1.3) * 512;
    const y = hash2D(i, 7.9) * 512;
    const r = 8 + hash2D(i, 3.1) * 44;
    const g = fCtx.createRadialGradient(x, y, 0, x, y, r);
    const pick = hash2D(i, 9.2);
    if (pick > 0.72) g.addColorStop(0, 'rgba(66,28,16,0.34)'); // rust/mud
    else if (pick > 0.25) g.addColorStop(0, 'rgba(4,5,7,0.48)'); // black oil grime
    else g.addColorStop(0, 'rgba(48,42,36,0.2)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    fCtx.fillStyle = g;
    fCtx.fillRect(x - r, y - r, r * 2, r * 2);

    const rg = frCtx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, pick > 0.35 ? 'rgba(40,40,40,0.45)' : 'rgba(235,235,235,0.25)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    frCtx.fillStyle = rg;
    frCtx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Occasional smeared dark drag stains
  for (let i = 0; i < 18; i++) {
    const x = hash2D(i, 44.7) * 512;
    const y = hash2D(i, 19.3) * 512;
    const w = 18 + hash2D(i, 6.1) * 52;
    const h = 4 + hash2D(i, 8.9) * 14;
    fCtx.fillStyle = i % 3 === 0 ? 'rgba(54,9,11,0.34)' : 'rgba(10,8,6,0.42)';
    fCtx.save();
    fCtx.translate(x, y);
    fCtx.rotate(hash2D(i, 2.5) * Math.PI);
    fCtx.fillRect(-w / 2, -h / 2, w, h);
    fCtx.restore();
  }

  // Steel panel grid & recessed diamond treads
  const tileStep = 128;
  for (let ty = 0; ty < 512; ty += tileStep) {
    for (let tx = 0; tx < 512; tx += tileStep) {
      fCtx.strokeStyle = '#090b0d';
      fCtx.lineWidth = 6;
      fCtx.strokeRect(tx + 3, ty + 3, tileStep - 6, tileStep - 6);

      fCtx.strokeStyle = '#2d343d';
      fCtx.lineWidth = 1.5;
      fCtx.strokeRect(tx + 9, ty + 9, tileStep - 18, tileStep - 18);

      fbCtx.strokeStyle = '#080808';
      fbCtx.lineWidth = 6;
      fbCtx.strokeRect(tx + 3, ty + 3, tileStep - 6, tileStep - 6);

      // Corner rivets
      const corners = [
        [tx + 14, ty + 14],
        [tx + tileStep - 14, ty + 14],
        [tx + 14, ty + tileStep - 14],
        [tx + tileStep - 14, ty + tileStep - 14],
      ];
      for (const [rx, ry] of corners) {
        fCtx.fillStyle = '#384049';
        fCtx.beginPath();
        fCtx.arc(rx, ry, 3.2, 0, Math.PI * 2);
        fCtx.fill();

        fbCtx.fillStyle = '#d8d8d8';
        fbCtx.beginPath();
        fbCtx.arc(rx, ry, 3.2, 0, Math.PI * 2);
        fbCtx.fill();
      }

      // Grated ridges
      for (let gy = ty + 24; gy < ty + tileStep - 20; gy += 16) {
        for (let gx = tx + 24; gx < tx + tileStep - 20; gx += 22) {
          fCtx.fillStyle = '#111418';
          fCtx.fillRect(gx, gy, 13, 5);
          fbCtx.fillStyle = '#141414';
          fbCtx.fillRect(gx, gy, 13, 5);
          frCtx.fillStyle = '#d8d8d8';
          frCtx.fillRect(gx, gy, 13, 5);
        }
      }
    }
  }

  // Scratches
  fCtx.strokeStyle = 'rgba(130, 145, 160, 0.22)';
  fCtx.lineWidth = 1;
  for (let i = 0; i < 65; i++) {
    const x = hash2D(i, 12.1) * 512;
    const y = hash2D(i, 18.4) * 512;
    const a = hash2D(i, 5.5) * Math.PI * 2;
    const l = 10 + hash2D(i, 2.2) * 42;
    fCtx.beginPath();
    fCtx.moveTo(x, y);
    fCtx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    fCtx.stroke();
  }

  // --- Bulkhead Hull Wall ---
  const [wCol, wCtx] = makeCanvas(512, 512);
  const [wBmp, wbCtx] = makeCanvas(512, 512);

  const wGrad = wCtx.createLinearGradient(0, 0, 0, 512);
  wGrad.addColorStop(0, '#0d1014');
  wGrad.addColorStop(0.55, '#191d22');
  wGrad.addColorStop(0.82, '#131518');
  wGrad.addColorStop(1, '#08090b');
  wCtx.fillStyle = wGrad;
  wCtx.fillRect(0, 0, 512, 512);

  wbCtx.fillStyle = '#707070';
  wbCtx.fillRect(0, 0, 512, 512);

  // Vertical ribbed armor struts
  for (let x = 0; x < 512; x += 128) {
    wCtx.fillStyle = '#15191f';
    wCtx.fillRect(x, 0, 18, 512);
    wCtx.fillStyle = '#333c47';
    wCtx.fillRect(x + 18, 0, 4, 512);
    wCtx.fillStyle = '#0d1014';
    wCtx.fillRect(x + 124, 0, 4, 512);

    wbCtx.fillStyle = '#d4d4d4';
    wbCtx.fillRect(x + 2, 0, 14, 512);
    wbCtx.fillStyle = '#1a1a1a';
    wbCtx.fillRect(x + 124, 0, 4, 512);

    // Bolts along struts
    for (let y = 32; y < 500; y += 64) {
      wCtx.fillStyle = '#404b57';
      wCtx.beginPath();
      wCtx.arc(x + 9, y, 3, 0, Math.PI * 2);
      wCtx.fill();
      wbCtx.fillStyle = '#ffffff';
      wbCtx.beginPath();
      wbCtx.arc(x + 9, y, 3, 0, Math.PI * 2);
      wbCtx.fill();
    }
  }

  // Horizontal reinforcement band & worn hazard stripe near lower third
  wCtx.fillStyle = '#14171c';
  wCtx.fillRect(0, 310, 512, 26);
  wbCtx.fillStyle = '#202020';
  wbCtx.fillRect(0, 310, 512, 26);

  wCtx.save();
  wCtx.beginPath();
  wCtx.rect(0, 392, 512, 22);
  wCtx.clip();
  wCtx.fillStyle = '#6f541f';
  wCtx.fillRect(0, 392, 512, 22);
  wCtx.fillStyle = '#181a1c';
  for (let x = -32; x < 544; x += 36) {
    wCtx.beginPath();
    wCtx.moveTo(x, 392);
    wCtx.lineTo(x + 18, 392);
    wCtx.lineTo(x + 2, 414);
    wCtx.lineTo(x - 16, 414);
    wCtx.closePath();
    wCtx.fill();
  }
  wCtx.restore();

  // Heavy rust, mold & oil drip streaks from ceiling
  for (let i = 0; i < 88; i++) {
    const x = hash2D(i, 41.3) * 512;
    const h = 110 + hash2D(i, 52.8) * 380;
    const st = wCtx.createLinearGradient(0, 0, 0, h);
    const kind = hash2D(i, 19.7);
    if (kind > 0.72) st.addColorStop(0, 'rgba(72,24,14,0.52)');
    else if (kind > 0.56) st.addColorStop(0, 'rgba(46,12,14,0.42)');
    else st.addColorStop(0, 'rgba(4,5,7,0.6)');
    st.addColorStop(1, 'rgba(0,0,0,0)');
    wCtx.fillStyle = st;
    wCtx.fillRect(x, 0, 5 + hash2D(i, 3.8) * 20, h);
  }

  // Dirty bottom floor splash grime
  const bottomDirt = wCtx.createLinearGradient(0, 340, 0, 512);
  bottomDirt.addColorStop(0, 'rgba(0,0,0,0)');
  bottomDirt.addColorStop(0.6, 'rgba(26,18,12,0.45)');
  bottomDirt.addColorStop(1, 'rgba(6,5,4,0.88)');
  wCtx.fillStyle = bottomDirt;
  wCtx.fillRect(0, 340, 512, 172);

  // --- Ceiling Cable & Panel Grid ---
  const [cCol, cCtx] = makeCanvas(512, 512);
  cCtx.fillStyle = '#0e1116';
  cCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 64) {
    cCtx.fillStyle = '#191e26';
    cCtx.fillRect(0, y, 512, 10);
    cCtx.fillStyle = '#07090b';
    cCtx.fillRect(0, y + 10, 512, 4);
  }
  for (let x = 0; x < 512; x += 128) {
    cCtx.fillStyle = '#1f252e';
    cCtx.fillRect(x, 0, 14, 512);
  }
  // Conduit pipes
  cCtx.fillStyle = '#2b241d';
  cCtx.fillRect(0, 160, 512, 8);
  cCtx.fillStyle = '#1c262b';
  cCtx.fillRect(0, 340, 512, 10);

  // --- Grotesque Stitched Human Skin Mask Texture ---
  const [sCol, sCtx] = makeCanvas(512, 512);
  const [sBmp, sbCtx] = makeCanvas(512, 512);

  // Sickly pale-grey flesh base
  sCtx.fillStyle = '#b99c8c';
  sCtx.fillRect(0, 0, 512, 512);
  sbCtx.fillStyle = '#808080';
  sbCtx.fillRect(0, 0, 512, 512);

  // Bruising, veins, pallor
  for (let i = 0; i < 240; i++) {
    const x = hash2D(i, 4.1) * 512;
    const y = hash2D(i, 8.2) * 512;
    const r = 16 + hash2D(i, 2.7) * 54;
    const g = sCtx.createRadialGradient(x, y, 0, x, y, r);
    const kind = i % 3;
    if (kind === 0) g.addColorStop(0, 'rgba(92,62,64,0.22)');
    else if (kind === 1) g.addColorStop(0, 'rgba(130,30,30,0.2)');
    else g.addColorStop(0, 'rgba(210,192,175,0.24)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = g;
    sCtx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Torn dark crimson ragged borders
  const borderGradTop = sCtx.createLinearGradient(0, 0, 0, 90);
  borderGradTop.addColorStop(0, 'rgba(55,6,10,0.95)');
  borderGradTop.addColorStop(0.55, 'rgba(92,14,18,0.55)');
  borderGradTop.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = borderGradTop;
  sCtx.fillRect(0, 0, 512, 95);

  const borderGradBot = sCtx.createLinearGradient(0, 415, 0, 512);
  borderGradBot.addColorStop(0, 'rgba(0,0,0,0)');
  borderGradBot.addColorStop(0.45, 'rgba(92,14,18,0.65)');
  borderGradBot.addColorStop(1, 'rgba(42,4,8,0.98)');
  sCtx.fillStyle = borderGradBot;
  sCtx.fillRect(0, 415, 512, 97);

  // Torn hollow eyeholes stretched slightly askew
  const drawTornHole = (cx: number, cy: number, rx: number, ry: number, tilt: number) => {
    sCtx.save();
    sCtx.translate(cx, cy);
    sCtx.rotate(tilt);
    sCtx.fillStyle = '#3a0609';
    sCtx.beginPath();
    sCtx.ellipse(0, 0, rx + 11, ry + 10, 0, 0, Math.PI * 2);
    sCtx.fill();
    sCtx.fillStyle = '#070203';
    sCtx.beginPath();
    sCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    sCtx.fill();
    sCtx.restore();

    sbCtx.save();
    sbCtx.translate(cx, cy);
    sbCtx.rotate(tilt);
    sbCtx.fillStyle = '#000000';
    sbCtx.beginPath();
    sbCtx.ellipse(0, 0, rx + 4, ry + 4, 0, 0, Math.PI * 2);
    sbCtx.fill();
    sbCtx.restore();
  };

  drawTornHole(175, 198, 42, 28, -0.14);
  drawTornHole(338, 210, 46, 33, 0.2);

  // Ripped stretched mouth slit showing dark blood rim
  sCtx.save();
  sCtx.fillStyle = '#3e060a';
  sCtx.beginPath();
  sCtx.ellipse(256, 344, 114, 48, 0.06, 0, Math.PI * 2);
  sCtx.fill();
  sCtx.fillStyle = '#090103';
  sCtx.beginPath();
  sCtx.ellipse(256, 346, 98, 36, 0.06, 0, Math.PI * 2);
  sCtx.fill();
  sCtx.restore();

  // Staples / coarse sutures pinching the mask edges
  sCtx.strokeStyle = '#1f1212';
  sCtx.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    const sx = 64 + i * 36;
    const jitter = (hash2D(i, 99.1) - 0.5) * 14;
    sCtx.beginPath();
    sCtx.moveTo(sx, 22 + jitter);
    sCtx.lineTo(sx + 6, 54 + jitter);
    sCtx.stroke();
    sbCtx.strokeStyle = '#f0f0f0';
    sbCtx.lineWidth = 4;
    sbCtx.beginPath();
    sbCtx.moveTo(sx, 22 + jitter);
    sbCtx.lineTo(sx + 6, 54 + jitter);
    sbCtx.stroke();
  }

  // Blood drips down cheeks
  sCtx.strokeStyle = 'rgba(72,7,11,0.72)';
  for (let i = 0; i < 14; i++) {
    const bx = 120 + hash2D(i, 15.7) * 280;
    const by = 225 + hash2D(i, 2.3) * 40;
    const bl = 35 + hash2D(i, 18.2) * 135;
    sCtx.lineWidth = 2 + hash2D(i, 6.6) * 5;
    sCtx.beginPath();
    sCtx.moveTo(bx, by);
    sCtx.lineTo(bx + (hash2D(i, 1.1) - 0.5) * 12, by + bl);
    sCtx.stroke();
  }

  // --- Alien Chitin Carapace ---
  const [chCol, chCtx] = makeCanvas(256, 256);
  const [chBmp, chbCtx] = makeCanvas(256, 256);
  chCtx.fillStyle = '#171012';
  chCtx.fillRect(0, 0, 256, 256);
  chbCtx.fillStyle = '#505050';
  chbCtx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 22) {
    chCtx.strokeStyle = '#2d1c20';
    chCtx.lineWidth = 5;
    chCtx.beginPath();
    chCtx.moveTo(0, y);
    chCtx.bezierCurveTo(84, y + 10, 172, y - 10, 256, y);
    chCtx.stroke();

    chbCtx.strokeStyle = '#dcdcdc';
    chbCtx.lineWidth = 5;
    chbCtx.beginPath();
    chbCtx.moveTo(0, y);
    chbCtx.bezierCurveTo(84, y + 10, 172, y - 10, 256, y);
    chbCtx.stroke();
  }

  // --- Crew EVA Suit Fabric ---
  const [suCol, suCtx] = makeCanvas(256, 256);
  suCtx.fillStyle = '#c46a2c';
  suCtx.fillRect(0, 0, 256, 256);
  suCtx.strokeStyle = 'rgba(0,0,0,0.16)';
  suCtx.lineWidth = 2;
  for (let y = 0; y < 256; y += 16) {
    suCtx.beginPath();
    suCtx.moveTo(0, y);
    suCtx.lineTo(256, y);
    suCtx.stroke();
  }
  suCtx.fillStyle = '#8b959e';
  suCtx.fillRect(0, 112, 256, 24);
  suCtx.fillStyle = 'rgba(20,18,16,0.28)';
  for (let i = 0; i < 80; i++) {
    const x = hash2D(i, 71.1) * 256;
    const y = hash2D(i, 22.9) * 256;
    suCtx.fillRect(x, y, 8 + hash2D(i, 4.4) * 18, 6 + hash2D(i, 9.1) * 14);
  }

  const floorColor = track(configureTexture(fCol, true, maxAnisotropy, 1, 1));
  const floorBump = track(configureTexture(fBmp, false, maxAnisotropy, 1, 1));
  const floorRough = track(configureTexture(fRgh, false, maxAnisotropy, 1, 1));
  const wallColor = track(configureTexture(wCol, true, maxAnisotropy, 1, 1));
  const wallBump = track(configureTexture(wBmp, false, maxAnisotropy, 1, 1));
  const ceilingColor = track(configureTexture(cCol, true, maxAnisotropy, 1, 1));
  const skinMaskColor = track(configureTexture(sCol, true, maxAnisotropy, 1, 1));
  const skinMaskBump = track(configureTexture(sBmp, false, maxAnisotropy, 1, 1));
  const chitinColor = track(configureTexture(chCol, true, maxAnisotropy, 1, 1));
  const chitinBump = track(configureTexture(chBmp, false, maxAnisotropy, 1, 1));
  const suitColor = track(configureTexture(suCol, true, maxAnisotropy, 1, 1));

  return {
    floorColor,
    floorBump,
    floorRough,
    wallColor,
    wallBump,
    ceilingColor,
    skinMaskColor,
    skinMaskBump,
    chitinColor,
    chitinBump,
    suitColor,
    dispose: () => {
      textures.forEach((t) => t.dispose());
    },
  };
}
