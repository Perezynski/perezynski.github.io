import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const MAX_SPEED_KMH = 32;

// ============================================================================
// 1. Synthesized Mechanical & BLDC Electric Motor Audio (WebAudio API)
// ============================================================================
class StudioAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.motorOsc = null;
    this.motorGain = null;
  }
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    // Continuous subtle BLDC motor hum (modulated by speed)
    this.motorOsc = this.ctx.createOscillator();
    this.motorGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.motorOsc.type = 'triangle';
    this.motorOsc.frequency.value = 65;
    this.motorGain.gain.value = 0.0;
    this.motorOsc.connect(filter);
    filter.connect(this.motorGain);
    this.motorGain.connect(this.ctx.destination);
    this.motorOsc.start();
  }
  playServo(opening = true) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(opening ? 190 : 310, t0);
    osc.frequency.exponentialRampToValueAtTime(opening ? 340 : 155, t0 + 0.19);
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.055, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.22);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.23);
  }
  updateMotor(speedKmh) {
    if (!this.ctx || !this.motorGain) return;
    const active = this.enabled && speedKmh > 0.3;
    const ratio = Math.min(1, speedKmh / MAX_SPEED_KMH);
    const targetGain = active ? Math.min(0.045, ratio * 0.045) : 0.0;
    const targetFreq = 68 + ratio * 210;
    this.motorGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.08);
    this.motorOsc.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);
  }
}
const sfx = new StudioAudio();

// ============================================================================
// 2. Stage Definitions & Articulated Part Registry
// ============================================================================
const STAGES = [
  { id: 'overview', label: 'Visão geral', subs: ['Pneus gordos, banco longo', 'Clique nas peças p/ desmontar'],
    desc: 'Design elétrico urbano com pneus largos, freios a disco e limite de 32 km/h.',
    cam: { pos: [2.75, 1.48, -2.85], tgt: [-0.04, 0.72, 0.0] } },
  { id: 'battery',  label: 'Bateria',     subs: ['Sai por baixo do banco', 'Lítio removível 60V'],
    desc: 'Banco articulado libera a bateria portátil de lítio 60V e revela a controladora interna.',
    cam: { pos: [2.18, 1.70, -2.50], tgt: [-0.14, 0.88, 0.0] } },
  { id: 'hub',      label: 'Motor BLDC',  subs: ['27 bobinas de cobre', '32 ímãs de neodímio'],
    desc: 'Motor direto no cubo traseiro de 1000W com 27 bobinas de cobre e 32 ímãs de neodímio.',
    cam: { pos: [-1.72, 0.78, -1.85], tgt: [-0.62, 0.38, -0.08] } },
  { id: 'light',    label: 'Farol LED',   subs: ['Anel DRL + projetor', 'Piscas cristal integrados'],
    desc: 'Conjunto óptico Full-LED com anel DRL, projetor central e piscas cristal integrados.',
    cam: { pos: [2.42, 1.32, -1.18], tgt: [0.46, 0.96, 0.0] } },
  { id: 'exploded', label: 'Desmontar',   subs: ['Peça por peça', 'Engenharia elétrica 1000W'],
    desc: 'Vista explodida completa: carenagens, bateria, motor, para-lamas e rodas sem interferência.',
    cam: { pos: [3.28, 1.84, -3.38], tgt: [-0.04, 0.82, 0.0] } },
  { id: 'launch',   label: 'Partida',     subs: ['Descanso recolhido', 'Arrancada elétrica 32 km/h'],
    desc: 'Descanso lateral recolhido e aceleração elétrica progressiva limitada a 32 km/h.',
    cam: { pos: [2.45, 1.35, -2.95], tgt: [-0.02, 0.70, 0.0] } },
];

const PART_SPECS = [
  { key: 'seat',       nodeName: 'part_seat',          label: 'Banco Marrom' },
  { key: 'battery',    nodeName: 'battery',            label: 'Bateria 60V' },
  { key: 'fairingL',   nodeName: 'part_fairing_left',  label: 'Carenagem Esq.' },
  { key: 'fairingR',   nodeName: 'part_fairing_right', label: 'Carenagem Dir.' },
  { key: 'controller', nodeName: 'controller',         label: 'Controladora' },
  { key: 'hub',        nodeName: 'hub_cover',          label: 'Hub Motor BLDC' },
  { key: 'light',      nodeName: 'headlight',          label: 'Farol LED' },
  { key: 'fenderF',    nodeName: 'Fender_Front_Clean', label: 'Para-lama Diant.' },
  { key: 'fenderR',    nodeName: 'Fender_Rear_Clean',  label: 'Para-lama Tras.' },
  { key: 'backrest',   nodeName: 'part_backrest',      label: 'Encosto Bicolor' },
  { key: 'wheelF',     nodeName: 'wheel_front',        label: 'Roda Dianteira' },
  { key: 'wheelR',     nodeName: 'wheel_rear',         label: 'Roda Traseira' },
  { key: 'kickstand',  nodeName: 'part_kickstand',     label: 'Descanso Lateral' },
];

// Target open amounts [0..1] and current smoothed values [0..1]
const targetOpen = {};
const curOpen = {};
PART_SPECS.forEach((p) => { targetOpen[p.key] = 0; curOpen[p.key] = 0; });

let activeStage = 'overview';
let targetSpeedKmh = 0;
let curSpeedKmh = 0;
let wheelSpinRad = 0;
let hubDemoSpin = 0;
let autoTourActive = false;
let autoTourTime = 0;

// ============================================================================
// 3. Build UI Pills, Nav & Part Chips
// ============================================================================
const stagePillsEl = document.getElementById('stage-pills');
const leftNavEl = document.getElementById('left-nav');
const partsStripEl = document.getElementById('parts-strip');
const sliderExplode = document.getElementById('slider-explode');
const lblExplode = document.getElementById('lbl-explode');
const sliderSpeed = document.getElementById('slider-speed');
const lblSpeed = document.getElementById('lbl-speed');

STAGES.forEach((st) => {
  if (st.id !== 'launch') {
    const b = document.createElement('button');
    b.className = 'stage-pill' + (st.id === activeStage ? ' active' : '');
    b.dataset.stage = st.id;
    b.innerHTML = `<span class="pill-ico">▶</span>${st.label}`;
    b.onclick = () => { stopAutoTour(); applyStagePreset(st.id, true); };
    stagePillsEl.appendChild(b);
  }
  const n = document.createElement('div');
  n.className = 'nav-item' + (st.id === activeStage ? ' active' : '');
  n.dataset.stage = st.id;
  n.innerHTML = `<div class="nav-title">${st.label}</div><div class="nav-sub">${st.subs.join('<br>')}</div>`;
  n.onclick = () => { stopAutoTour(); applyStagePreset(st.id, true); };
  leftNavEl.appendChild(n);
});

const chipEls = {};
PART_SPECS.forEach((p) => {
  const c = document.createElement('button');
  c.className = 'part-chip';
  c.innerHTML = `<span class="chip-dot"></span>${p.label}`;
  c.onclick = () => { stopAutoTour(); togglePart(p.key); };
  partsStripEl.appendChild(c);
  chipEls[p.key] = c;
});

const btnReset = document.createElement('button');
btnReset.className = 'btn-reset';
btnReset.textContent = 'Montar Tudo';
btnReset.onclick = () => { stopAutoTour(); applyStagePreset('overview', true); };
partsStripEl.appendChild(btnReset);

function syncUI() {
  document.querySelectorAll('.stage-pill').forEach((el) => el.classList.toggle('active', el.dataset.stage === activeStage));
  document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.stage === activeStage));
  PART_SPECS.forEach((p) => chipEls[p.key].classList.toggle('open', targetOpen[p.key] > 0.5));
}

// ============================================================================
// 4. Three.js Studio Setup (AgX + RoomEnvironment + Contact Shadow)
// ============================================================================
const wrap = document.getElementById('canvas-wrap');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
scene.environmentIntensity = 0.26;

const hemiLight = new THREE.HemisphereLight(0xffffff, 0xeef4f0, 1.35);
scene.add(hemiLight);

const camera = new THREE.PerspectiveCamera(40, 1, 0.08, 40);
camera.position.set(2.75, 1.48, -2.85);

function resizeViewport() {
  const { clientWidth: width, clientHeight: height } = wrap;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.zoom = Math.min(1, camera.aspect);
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
resizeViewport();
new ResizeObserver(resizeViewport).observe(wrap);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.target.set(-0.04, 0.72, 0.0);
controls.minDistance = 0.85;
controls.maxDistance = 7.5;
controls.maxPolarAngle = Math.PI * 0.515;

// Balanced 360-deg studio lighting + zero-acne shadow bias
const keyLight = new THREE.DirectionalLight(0xfffcf5, 2.05);
keyLight.position.set(3.0, 4.4, -2.6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 0.5;
keyLight.shadow.camera.far = 12;
const sc = 1.65;
keyLight.shadow.camera.left = -sc; keyLight.shadow.camera.right = sc;
keyLight.shadow.camera.top = sc; keyLight.shadow.camera.bottom = -sc;
keyLight.shadow.bias = -0.00012;
keyLight.shadow.normalBias = 0.022;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xf4fbf7, 1.15);
fillLight.position.set(2.4, 2.4, 2.8);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 1.10);
rimLight.position.set(-2.8, 2.6, -2.0);
scene.add(rimLight);

const backFillLight = new THREE.DirectionalLight(0xf8fafc, 0.85);
backFillLight.position.set(-2.6, 2.2, 2.4);
scene.add(backFillLight);

const shadowFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 10),
  new THREE.ShadowMaterial({ color: 0x0f172a, opacity: 0.18 })
);
shadowFloor.rotation.x = -Math.PI / 2;
shadowFloor.position.y = 0.001;
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

// Smooth camera flight helper
let camAnim = null;
function flyCameraTo(posArr, tgtArr, dur = 0.85) {
  camAnim = {
    t: 0, dur,
    p0: camera.position.clone(),
    p1: new THREE.Vector3(...posArr),
    t0: controls.target.clone(),
    t1: new THREE.Vector3(...tgtArr),
  };
}
controls.addEventListener('start', () => { camAnim = null; stopAutoTour(); });

// ============================================================================
// 5. Factory Fairing Paint System (Drive Colors + PBR Iridescence)
// ============================================================================
const PAINT_PRESETS = {
  branco: {
    label: 'Branco Pérola',
    hex: 0xeceef0,
    metalness: 0.0,
    roughness: 0.22,
    clearcoat: 0.35,
    clearcoatRoughness: 0.14,
    iridescence: 0.0,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [100, 400],
    sheen: 0.0,
    sheenColor: 0x000000,
    sheenRoughness: 0.5,
    envIntensity: 0.28,
  },
  vermelho: {
    label: 'Vermelho',
    hex: 0xc8202a,
    metalness: 0.32,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    iridescence: 0.0,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [100, 400],
    sheen: 0.14,
    sheenColor: 0xef4444,
    sheenRoughness: 0.38,
    envIntensity: 0.52,
  },
  azul: {
    label: 'Azul Furta-cor',
    hex: 0x2a4fb0,
    metalness: 0.45,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    iridescence: 1.0,
    iridescenceIOR: 1.38,
    iridescenceThicknessRange: [260, 540],
    sheen: 0.72,
    sheenColor: 0x8b2cf5,
    sheenRoughness: 0.28,
    envIntensity: 0.64,
  },
  preto: {
    label: 'Preto',
    hex: 0x2a2c31,
    metalness: 0.14,
    roughness: 0.48,
    clearcoat: 0.10,
    clearcoatRoughness: 0.34,
    iridescence: 0.0,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [100, 400],
    sheen: 0.0,
    sheenColor: 0x000000,
    sheenRoughness: 0.5,
    envIntensity: 0.36,
  },
  cinza: {
    label: 'Cinza',
    hex: 0x8d939b,
    metalness: 0.40,
    roughness: 0.22,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    iridescence: 0.0,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [100, 400],
    sheen: 0.0,
    sheenColor: 0x000000,
    sheenRoughness: 0.5,
    envIntensity: 0.50,
  },
};

const PAINT_MAT_MAP = {
  Fender_GlossWhite: null,
  Fairing_WhitePlain: null,
  B3_WhiteGloss: null,
  B2_WhiteGloss: null,
  Fairing_WhiteLeft: 'fairing_left',
  Fairing_WhiteRight: 'fairing_right',
  B2_BackrestLogoWhite: 'backrest',
};

let activeColor = 'branco';
const paintedMatEntries = []; // { mat, texKey, origMap }
const texLoader = new THREE.TextureLoader();
const paintTexCache = new Map();
const colorNameEl = document.getElementById('color-name');
const colorSwatchEls = Array.from(document.querySelectorAll('.color-swatch'));

function getPaintTexture(colorKey, texKey) {
  const cacheKey = `${colorKey}:${texKey}`;
  if (paintTexCache.has(cacheKey)) return paintTexCache.get(cacheKey);
  const path = texKey === 'backrest'
    ? `./textures/backrest_${colorKey}.png?v=x13_cores2`
    : `./textures/fairing_${colorKey}_${texKey === 'fairing_left' ? 'left' : 'right'}.png?v=x13_cores2`;
  const tex = texLoader.load(path, () => {
    paintedMatEntries.forEach((e) => {
      if (e.texKey === texKey) e.mat.needsUpdate = true;
    });
  });
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  paintTexCache.set(cacheKey, tex);
  return tex;
}

function applyPaintColor(colorKey, playSound = false) {
  const preset = PAINT_PRESETS[colorKey];
  if (!preset) return;
  activeColor = colorKey;

  if (colorNameEl) colorNameEl.textContent = preset.label;
  colorSwatchEls.forEach((el) => el.classList.toggle('active', el.dataset.color === colorKey));

  scene.environmentIntensity = preset.envIntensity;

  paintedMatEntries.forEach(({ mat, texKey }) => {
    if (texKey) {
      mat.color.setHex(0xffffff);
      mat.map = getPaintTexture(colorKey, texKey);
    } else {
      mat.color.setHex(preset.hex);
    }
    mat.metalness = preset.metalness;
    mat.roughness = preset.roughness;
    mat.clearcoat = preset.clearcoat;
    mat.clearcoatRoughness = preset.clearcoatRoughness;
    mat.iridescence = preset.iridescence;
    mat.iridescenceIOR = preset.iridescenceIOR;
    mat.iridescenceThicknessRange = [...preset.iridescenceThicknessRange];
    mat.sheen = preset.sheen;
    mat.sheenColor.setHex(preset.sheenColor);
    mat.sheenRoughness = preset.sheenRoughness;
    mat.needsUpdate = true;
  });

  if (playSound) sfx.playServo(true);
}

colorSwatchEls.forEach((el) => {
  el.addEventListener('click', () => {
    applyPaintColor(el.dataset.color, true);
  });
});
window.setX13Color = (c) => applyPaintColor(c, false);

// ============================================================================
// 5b. Load Master GLB & Map Articulated Nodes
// ============================================================================
const nodes = {};
const basePose = {};
let bikeRoot = null;
const meshToPartKey = new Map();

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('./draco/');
dracoLoader.setDecoderConfig({ type: 'wasm' });
const loader = new GLTFLoader();
loader.setDRACOLoader(dracoLoader);
loader.load(
  './x13_master.glb',
  (gltf) => {
    bikeRoot = gltf.scene;
    scene.add(bikeRoot);

    const upgradedMats = new Map();
    const seenPaintedMats = new Set();

    bikeRoot.traverse((o) => {
      if (o.isMesh) {
        const matName = o.material?.name || '';
        const isInnerCap = matName.includes('Frame_SatinBlackCap');
        const isGlassLens = matName === 'Material_28'
          || matName === 'HW_CrystalSmokeLens'
          || matName === 'B2_TailCrystalLens'
          || (o.material && 'transmission' in o.material && o.material.transmission > 0.1);
        // Never let inner liners or transparent glass lenses cast/receive muddy WebGL shadows!
        o.castShadow = !isInnerCap && !isGlassLens;
        o.receiveShadow = !isInnerCap && !isGlassLens;
        if (o.material) {
          if (isGlassLens) {
            let gMat = upgradedMats.get(o.material);
            if (!gMat) {
              const glassOpacity = matName === 'Material_28' ? 0.14
                : (matName === 'HW_CrystalSmokeLens' ? 0.22 : 0.18);
              gMat = new THREE.MeshPhysicalMaterial({
                name: matName,
                color: 0xf4f9ff,
                transparent: true,
                opacity: glassOpacity,
                transmission: 0.0,
                roughness: 0.02,
                metalness: 0.05,
                ior: 1.52,
                reflectivity: 1.0,
                clearcoat: 1.0,
                clearcoatRoughness: 0.02,
                envMapIntensity: 2.4,
                depthWrite: false,
                side: THREE.FrontSide,
              });
              upgradedMats.set(o.material, gMat);
            }
            o.material = gMat;
            o.renderOrder = 10;
          } else if (Object.prototype.hasOwnProperty.call(PAINT_MAT_MAP, matName)) {
            let pMat = upgradedMats.get(o.material);
            if (!pMat) {
              if (o.material.isMeshPhysicalMaterial) {
                pMat = o.material;
              } else {
                pMat = new THREE.MeshPhysicalMaterial({
                  name: matName,
                  color: o.material.color.clone(),
                  map: o.material.map,
                  roughness: o.material.roughness,
                  metalness: o.material.metalness,
                });
              }
              pMat.side = THREE.FrontSide;
              upgradedMats.set(o.material, pMat);
            }
            o.material = pMat;
            if (!seenPaintedMats.has(pMat)) {
              seenPaintedMats.add(pMat);
              paintedMatEntries.push({
                mat: pMat,
                texKey: PAINT_MAT_MAP[matName],
                origMap: pMat.map || null,
              });
            }
          } else {
            o.material.side = THREE.FrontSide;
            if (matName.includes('XBuddy_StudioPBR')) {
              o.material.normalMap = null;
              if ('clearcoat' in o.material) {
                o.material.clearcoat = 0.14;
                o.material.clearcoatRoughness = 0.28;
              }
            }
          }
        }
      }
      if (o.name) nodes[o.name] = o;
    });

    const urlColor = new URLSearchParams(window.location.search).get('color');
    applyPaintColor(PAINT_PRESETS[urlColor] ? urlColor : activeColor, false);

    // Record exact rest pose for every articulated node
    const trackNames = [
      ...PART_SPECS.map((p) => p.nodeName),
      'stator', 'rotor_magnets', 'Node_259', 'Node_157', 'TurnSignal_Front_L', 'TurnSignal_Front_R',
    ];
    trackNames.forEach((nm) => {
      const o = nodes[nm];
      if (o) {
        basePose[nm] = { pos: o.position.clone(), rot: o.rotation.clone() };
      }
    });

    // Map every mesh back to its clickable partKey for instant raycast hit-testing!
    const nodeNameToKey = {};
    PART_SPECS.forEach((p) => { nodeNameToKey[p.nodeName] = p.key; });
    nodeNameToKey['stator'] = 'hub'; // clicking copper stator also toggles hub motor!

    bikeRoot.traverse((o) => {
      if (!o.isMesh) return;
      let cur = o;
      while (cur && cur !== bikeRoot) {
        if (nodeNameToKey[cur.name]) {
          meshToPartKey.set(o, nodeNameToKey[cur.name]);
          break;
        }
        cur = cur.parent;
      }
    });

    document.getElementById('loader').classList.add('hidden');
    syncUI();
  },
  (xhr) => {
    if (xhr.total) {
      const pct = Math.round((xhr.loaded / xhr.total) * 100);
      document.getElementById('loader-txt').textContent = `Carregando Voltix X13 3D (${pct}%)...`;
    }
  },
  (err) => {
    console.error(err);
    document.getElementById('loader-txt').textContent = 'Erro ao carregar modelo 3D.';
  }
);

// ============================================================================
// 6. Click-on-Part & Stage Preset Logic
// ============================================================================
function togglePart(key, forceVal = null) {
  const next = forceVal !== null ? forceVal : (targetOpen[key] > 0.5 ? 0 : 1);
  targetOpen[key] = next;

  // Smart mechanical dependencies:
  // Opening the 60V battery automatically swings the seat open so it doesn't collide!
  if (key === 'battery' && next > 0.5 && targetOpen.seat < 0.5) {
    targetOpen.seat = 1;
  }
  // Closing the seat automatically stows the battery back inside!
  if (key === 'seat' && next < 0.5 && targetOpen.battery > 0.5) {
    targetOpen.battery = 0;
  }
  // Opening the internal controller automatically opens the left fairing panel so you can see it!
  if (key === 'controller' && next > 0.5 && targetOpen.fairingL < 0.5) {
    targetOpen.fairingL = 1;
  }
  // Opening front/rear wheel automatically lifts its fender so the tire never clips through the fender!
  if (key === 'wheelF' && next > 0.5 && targetOpen.fenderF < 0.5) {
    targetOpen.fenderF = 1;
  }
  if (key === 'fenderF' && next < 0.5 && targetOpen.wheelF > 0.5) {
    targetOpen.wheelF = 0;
  }
  if (key === 'wheelR' && next > 0.5 && targetOpen.fenderR < 0.5) {
    targetOpen.fenderR = 1;
  }
  if (key === 'fenderR' && next < 0.5 && targetOpen.wheelR > 0.5) {
    targetOpen.wheelR = 0;
  }

  sfx.playServo(next > 0.5);
  syncUI();
}

function applyStagePreset(stageId, moveCam = true) {
  activeStage = stageId;
  PART_SPECS.forEach((p) => { targetOpen[p.key] = 0; });

  if (stageId === 'overview') {
    targetSpeedKmh = 0;
  } else if (stageId === 'battery') {
    targetOpen.seat = 1;
    targetOpen.fairingL = 0.72;
    targetOpen.fairingR = 0.72;
    targetOpen.battery = 1;
    targetOpen.controller = 0.85;
    targetSpeedKmh = 0;
  } else if (stageId === 'hub') {
    targetOpen.hub = 1;
    targetSpeedKmh = 0;
  } else if (stageId === 'light') {
    targetOpen.light = 1;
    targetSpeedKmh = 0;
  } else if (stageId === 'exploded') {
    PART_SPECS.forEach((p) => {
      if (p.key !== 'kickstand') targetOpen[p.key] = 1;
    });
    targetSpeedKmh = 0;
  } else if (stageId === 'launch') {
    targetOpen.kickstand = 1; // fold kickstand up!
    targetSpeedKmh = MAX_SPEED_KMH;
  }

  sliderSpeed.value = Math.round(targetSpeedKmh);
  lblSpeed.textContent = `${Math.round(targetSpeedKmh)} km/h`;
  const expPct = stageId === 'exploded' ? 100 : 0;
  sliderExplode.value = expPct;
  lblExplode.textContent = `${expPct}%`;

  sfx.playServo(stageId !== 'overview');
  if (moveCam) {
    const st = STAGES.find((s) => s.id === stageId);
    if (st) flyCameraTo(st.cam.pos, st.cam.tgt);
  }
  syncUI();
}

sliderExplode.addEventListener('input', () => {
  stopAutoTour();
  const v = Number(sliderExplode.value) / 100;
  lblExplode.textContent = `${Math.round(v * 100)}%`;
  activeStage = v > 0.15 ? 'exploded' : 'overview';
  PART_SPECS.forEach((p) => {
    if (p.key !== 'kickstand') targetOpen[p.key] = v;
  });
  syncUI();
});

sliderSpeed.addEventListener('input', () => {
  stopAutoTour();
  sfx.init();
  targetSpeedKmh = Math.min(MAX_SPEED_KMH, Math.max(0, Number(sliderSpeed.value)));
  lblSpeed.textContent = `${Math.round(targetSpeedKmh)} km/h`;
  if (targetSpeedKmh > 1) {
    targetOpen.kickstand = 1; // auto-fold kickstand when riding!
    activeStage = 'launch';
  }
  syncUI();
});

// Raycasting for Hover Tooltip & Direct 3D Click!
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const tooltipEl = document.getElementById('part-tooltip');
const ttNameEl = document.getElementById('tt-name');
const ttStateEl = document.getElementById('tt-state');
let hoveredKey = null;
let downXY = null;

function pickPart(clientX, clientY) {
  if (!bikeRoot) return null;
  const bounds = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - bounds.left) / bounds.width) * 2 - 1;
  pointer.y = -((clientY - bounds.top) / bounds.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(bikeRoot.children, true);
  for (const h of hits) {
    const k = meshToPartKey.get(h.object);
    if (k) return k;
  }
  return null;
}

renderer.domElement.addEventListener('pointermove', (e) => {
  const k = pickPart(e.clientX, e.clientY);
  hoveredKey = k;
  wrap.classList.toggle('hovering-part', Boolean(k));
  if (k) {
    const spec = PART_SPECS.find((p) => p.key === k);
    const isOpen = targetOpen[k] > 0.5;
    ttNameEl.textContent = spec ? spec.label : k;
    ttStateEl.textContent = k === 'kickstand'
      ? (isOpen ? 'Clique p/ apoiar descanso' : 'Clique p/ recolher descanso')
      : (isOpen ? 'Clique p/ fechar peça' : 'Clique p/ desmontar peça');
    tooltipEl.style.left = `${e.clientX}px`;
    tooltipEl.style.top = `${e.clientY}px`;
    tooltipEl.style.opacity = '1';
  } else {
    tooltipEl.style.opacity = '0';
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  downXY = [e.clientX, e.clientY];
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downXY) return;
  const dist = Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]);
  downXY = null;
  if (dist > 5) return; // ignore orbit drags!
  const k = pickPart(e.clientX, e.clientY);
  if (k) {
    stopAutoTour();
    togglePart(k);
  }
});

// Auto-Tour mode (live interactive replay of all stages!)
const TOUR_SEQ = [
  { t: 0.0,  id: 'overview' },
  { t: 4.8,  id: 'battery'  },
  { t: 10.0, id: 'hub'      },
  { t: 15.2, id: 'light'    },
  { t: 20.2, id: 'exploded' },
  { t: 25.8, id: 'launch'   },
];
const TOUR_TOTAL = 31.2;

const btnAutoTour = document.getElementById('btn-autotour');
const tourStepEl = document.getElementById('tour-step');
const tourTitleEl = document.getElementById('tour-title');
const tourDescEl = document.getElementById('tour-desc');
const tourProgressBar = document.getElementById('tour-progress-bar');

function updateTourBannerUI(stageId, stageProgress = 0) {
  const idx = Math.max(0, TOUR_SEQ.findIndex((s) => s.id === stageId));
  const st = STAGES.find((s) => s.id === stageId) || STAGES[0];
  tourStepEl.textContent = `AUTO-TOUR · ${idx + 1} / ${TOUR_SEQ.length}`;
  tourTitleEl.textContent = st.label;
  tourDescEl.textContent = st.desc || '';
  tourProgressBar.style.width = `${Math.max(0, Math.min(100, stageProgress * 100)).toFixed(1)}%`;
}

function jumpTourStep(delta) {
  sfx.init();
  if (!autoTourActive) {
    autoTourActive = true;
    document.body.classList.add('autotour-active');
    btnAutoTour.classList.add('active');
    btnAutoTour.textContent = '⏹ Parar Tour';
  }
  const curIdx = Math.max(0, TOUR_SEQ.findIndex((s) => s.id === activeStage));
  const nextIdx = (curIdx + delta + TOUR_SEQ.length) % TOUR_SEQ.length;
  const entry = TOUR_SEQ[nextIdx];
  autoTourTime = entry.t;
  applyStagePreset(entry.id, true);
  updateTourBannerUI(entry.id, 0);
}

function stopAutoTour() {
  if (!autoTourActive) return;
  autoTourActive = false;
  document.body.classList.remove('autotour-active');
  btnAutoTour.classList.remove('active');
  btnAutoTour.textContent = '▶ Auto-Tour';
}

btnAutoTour.onclick = () => {
  sfx.init();
  if (autoTourActive) {
    stopAutoTour();
  } else {
    autoTourActive = true;
    autoTourTime = 0;
    document.body.classList.add('autotour-active');
    btnAutoTour.classList.add('active');
    btnAutoTour.textContent = '⏹ Parar Tour';
    applyStagePreset('overview', true);
    updateTourBannerUI('overview', 0);
  }
};
document.getElementById('tour-stop').onclick = stopAutoTour;
document.getElementById('tour-prev').onclick = () => jumpTourStep(-1);
document.getElementById('tour-next').onclick = () => jumpTourStep(1);

const btnSfx = document.getElementById('btn-sfx');
btnSfx.onclick = () => {
  sfx.init();
  sfx.enabled = !sfx.enabled;
  btnSfx.classList.toggle('active', sfx.enabled);
  btnSfx.textContent = sfx.enabled ? '🔊 Som' : '🔇 Mudo';
  sfx.updateMotor(curSpeedKmh);
};

// ============================================================================
// 7. Dynamic SVG Leader-Line Callout Cards (Safe-Zone & Zero Overlap)
// ============================================================================
const calloutLayer = document.getElementById('callout-layer');
const topbarEl = document.querySelector('.topbar');
const heroHeaderEl = document.querySelector('.hero-header');
const telemetryEl = document.querySelector('.telemetry');
const bottomDockEl = document.querySelector('.bottom-dock');
const tourBannerEl = document.getElementById('tour-banner');
const tmpV = new THREE.Vector3();

function projectToScreen(obj, localOffset) {
  if (!obj) return null;
  tmpV.copy(localOffset);
  obj.localToWorld(tmpV);
  tmpV.project(camera);
  if (tmpV.z > 1) return null;
  return [
    (tmpV.x * 0.5 + 0.5) * window.innerWidth,
    (-tmpV.y * 0.5 + 0.5) * window.innerHeight,
  ];
}

function solveColumnY(items, safeTop, safeBottom, cardH, minGap) {
  if (!items.length) return [];
  items.sort((a, b) => a.ay - b.ay);
  const ys = items.map((it) => Math.max(safeTop, Math.min(safeBottom - cardH, it.ay - cardH / 2)));
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] < ys[i - 1] + cardH + minGap) {
      ys[i] = ys[i - 1] + cardH + minGap;
    }
  }
  const last = ys.length - 1;
  if (ys[last] > safeBottom - cardH) ys[last] = safeBottom - cardH;
  for (let i = last - 1; i >= 0; i--) {
    if (ys[i] > ys[i + 1] - cardH - minGap) {
      ys[i] = ys[i + 1] - cardH - minGap;
    }
  }
  for (let i = 0; i < ys.length; i++) {
    ys[i] = Math.max(safeTop, Math.min(safeBottom - cardH, ys[i]));
  }
  return ys;
}

function renderCallouts() {
  if (!bikeRoot || window.innerWidth <= 980) {
    calloutLayer.innerHTML = '';
    return;
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const leftNavRect = leftNavEl.getBoundingClientRect();
  const telemetryRect = telemetryEl.getBoundingClientRect();
  const headerRect = heroHeaderEl.getBoundingClientRect();
  const topbarRect = topbarEl.getBoundingClientRect();
  const bottomRect = (autoTourActive ? tourBannerEl : bottomDockEl).getBoundingClientRect();

  const safeLeft = leftNavRect.width > 0 ? leftNavRect.right + 16 : 18;
  const safeRight = telemetryRect.width > 0 ? telemetryRect.left - 16 : w - 18;
  const safeTop = Math.max(headerRect.bottom, topbarRect.bottom) + 14;
  const safeBottom = (bottomRect.height > 0 ? bottomRect.top : h - 18) - 14;

  if (safeRight - safeLeft < 480 || safeBottom - safeTop < 180) {
    calloutLayer.innerHTML = '';
    return;
  }

  const rawItems = [];
  if (curOpen.battery > 0.35) {
    rawItems.push({ node: nodes['battery'], off: new THREE.Vector3(0, 0.05, 0), side: 'left', title: 'Bateria 60V', sub: 'Lítio removível' });
  }
  if (curOpen.light > 0.35) {
    rawItems.push({ node: nodes['headlight'], off: new THREE.Vector3(0.04, 0.02, 0), side: 'left', title: 'Farol LED', sub: 'Anel DRL + projetor' });
  }
  if (curOpen.controller > 0.35) {
    rawItems.push({ node: nodes['controller'], off: new THREE.Vector3(0, 0, 0), side: 'right', title: 'Controladora', sub: 'Aletas de alumínio' });
  }
  if (curOpen.hub > 0.35) {
    const hubSide = curOpen.controller > 0.35 || curOpen.fairingL > 0.35 ? 'right' : 'left';
    rawItems.push({ node: nodes['stator'], off: new THREE.Vector3(0, 0.05, -0.02), side: hubSide, title: 'Motor BLDC 1000W', sub: '27 bobinas de cobre' });
    if (curOpen.fairingL < 0.35) {
      rawItems.push({ node: nodes['hub_cover'], off: new THREE.Vector3(0, 0.04, 0), side: 'right', title: 'Tampa Usinada', sub: '8 parafusos Allen' });
    }
  }

  const leftItems = [];
  const rightItems = [];
  rawItems.forEach((it) => {
    const pt = projectToScreen(it.node, it.off);
    if (!pt) return;
    const item = { ...it, ax: pt[0], ay: pt[1] };
    if (it.side === 'left' && leftItems.length < 2) leftItems.push(item);
    else if (it.side === 'right' && rightItems.length < 2) rightItems.push(item);
  });

  const cardW = 166;
  const cardH = 48;
  const minGap = 14;
  let html = '';

  const drawGroup = (items, side) => {
    if (!items.length) return;
    const ys = solveColumnY(items, safeTop, safeBottom, cardH, minGap);
    const cardX = side === 'left' ? safeLeft : safeRight - cardW;
    const edgeX = side === 'left' ? cardX + cardW : cardX;
    const elbowX = edgeX + (side === 'left' ? 18 : -18);

    items.forEach((it, idx) => {
      const cy = ys[idx];
      const midY = cy + cardH / 2;
      const pts = `${it.ax.toFixed(1)},${it.ay.toFixed(1)} ${elbowX.toFixed(1)},${midY.toFixed(1)} ${edgeX.toFixed(1)},${midY.toFixed(1)}`;
      html += `
        <polyline points="${pts}" fill="none" stroke="rgba(255,255,255,0.88)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
        <polyline points="${pts}" fill="none" stroke="#1482f5" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${it.ax.toFixed(1)}" cy="${it.ay.toFixed(1)}" r="4.5" fill="#1482f5" stroke="#fff" stroke-width="2"/>
        <rect x="${cardX.toFixed(1)}" y="${cy.toFixed(1)}" width="${cardW}" height="${cardH}" rx="10"
              fill="rgba(255,255,255,0.96)" stroke="rgba(20,130,245,0.32)" stroke-width="1.2" filter="url(#callout-shadow)"/>
        <rect x="${(cardX + 6).toFixed(1)}" y="${(cy + 9).toFixed(1)}" width="3.5" height="${cardH - 18}" rx="2" fill="#1482f5"/>
        <text x="${(cardX + 16).toFixed(1)}" y="${(cy + 20).toFixed(1)}" text-anchor="start" fill="#0f172a" font-size="12.5" font-weight="800">${it.title}</text>
        <text x="${(cardX + 16).toFixed(1)}" y="${(cy + 36).toFixed(1)}" text-anchor="start" fill="#475569" font-size="11" font-weight="600">${it.sub}</text>
      `;
    });
  };

  drawGroup(leftItems, 'left');
  drawGroup(rightItems, 'right');
  calloutLayer.innerHTML = html;
}

// ============================================================================
// 8. Real-Time Animation Loop (60 FPS Damped Physics)
// ============================================================================
const clock = new THREE.Clock();
const valSpeedEl = document.getElementById('val-speed');
const barSpeedEl = document.getElementById('bar-speed');
const valPowerEl = document.getElementById('val-power');
const barPowerEl = document.getElementById('bar-power');
const valApartEl = document.getElementById('val-apart');
const barApartEl = document.getElementById('bar-apart');

function sm(x) {
  const u = Math.min(1, Math.max(0, x));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

function resetTrackedNodes() {
  for (const [nm, b] of Object.entries(basePose)) {
    const o = nodes[nm];
    if (o) {
      o.position.copy(b.pos);
      o.rotation.copy(b.rot);
    }
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  // Optional Auto-Tour sequencer
  if (autoTourActive) {
    autoTourTime += dt;
    if (autoTourTime >= TOUR_TOTAL) autoTourTime = 0;
    let segIdx = 0;
    for (let i = TOUR_SEQ.length - 1; i >= 0; i--) {
      if (autoTourTime >= TOUR_SEQ[i].t) {
        segIdx = i;
        break;
      }
    }
    const segStart = TOUR_SEQ[segIdx].t;
    const segEnd = segIdx < TOUR_SEQ.length - 1 ? TOUR_SEQ[segIdx + 1].t : TOUR_TOTAL;
    const stageId = TOUR_SEQ[segIdx].id;
    const segProgress = (autoTourTime - segStart) / Math.max(0.1, segEnd - segStart);
    if (activeStage !== stageId) applyStagePreset(stageId, true);
    updateTourBannerUI(stageId, segProgress);
  }

  // Smooth camera flight
  if (camAnim) {
    camAnim.t += dt;
    const k = sm(camAnim.t / camAnim.dur);
    camera.position.lerpVectors(camAnim.p0, camAnim.p1, k);
    controls.target.lerpVectors(camAnim.t0, camAnim.t1, k);
    if (camAnim.t >= camAnim.dur) camAnim = null;
  }
  controls.update();

  if (bikeRoot) {
    // Smoothly damp each part's open amount toward targetOpen
    const rate = 1 - Math.exp(-7.5 * dt);
    let sumOpen = 0;
    let countOpen = 0;
    PART_SPECS.forEach((p) => {
      curOpen[p.key] += (targetOpen[p.key] - curOpen[p.key]) * rate;
      if (p.key !== 'kickstand') {
        sumOpen += curOpen[p.key];
        countOpen++;
      }
    });

    curSpeedKmh += (targetSpeedKmh - curSpeedKmh) * (1 - Math.exp(-4.0 * dt));
    sfx.updateMotor(curSpeedKmh);

    resetTrackedNodes();

    // Apply exact Three.js (Y-up: +X front, +Y up, -Z rider left, +Z rider right) articulations!
    // 1. Brown Seat: swings UP (+Z rotation around rear hinge) + lifts when exploded with wheel/backrest
    if (nodes['part_seat']) {
      const sOpen = curOpen.seat;
      const liftExtra = Math.min(curOpen.seat, (curOpen.wheelF + curOpen.wheelR) * 0.5);
      nodes['part_seat'].rotation.z += THREE.MathUtils.degToRad(56 * sOpen - 22 * liftExtra);
      nodes['part_seat'].position.y += 0.28 * liftExtra;
    }
    // 2. Left & Right Central Fairing halves
    if (nodes['part_fairing_left'])  nodes['part_fairing_left'].position.z  -= 0.25 * curOpen.fairingL;
    if (nodes['part_fairing_right']) nodes['part_fairing_right'].position.z += 0.25 * curOpen.fairingR;

    // 3. 60V Removable Battery & Finned Controller
    if (nodes['battery'])    nodes['battery'].position.y    += 0.43 * curOpen.battery;
    if (nodes['controller']) nodes['controller'].position.z -= 0.22 * curOpen.controller;

    // 4. 1000W BLDC Hub Motor (8-bolt machined cover + 27-coil copper stator)
    if (nodes['hub_cover']) nodes['hub_cover'].position.z -= 0.34 * curOpen.hub;
    if (nodes['stator'])    nodes['stator'].position.z    -= 0.16 * curOpen.hub;

    // 5. LED Headlight
    if (nodes['headlight']) {
      nodes['headlight'].position.x += 0.26 * curOpen.light;
      nodes['headlight'].rotation.y += THREE.MathUtils.degToRad(26 * curOpen.light);
    }

    // 6. Front & Rear Molded White Fenders, Backrest, Front & Rear Wheels (collision-free trajectories!)
    const effFenderF = Math.max(curOpen.fenderF, curOpen.wheelF);
    const effFenderR = Math.max(curOpen.fenderR, curOpen.wheelR);
    if (nodes['Fender_Front_Clean']) {
      nodes['Fender_Front_Clean'].position.x += 0.32 * effFenderF;
      nodes['Fender_Front_Clean'].position.y += 0.20 * effFenderF;
    }
    if (nodes['Fender_Rear_Clean']) {
      nodes['Fender_Rear_Clean'].position.x -= 0.34 * effFenderR;
      nodes['Fender_Rear_Clean'].position.y += 0.20 * effFenderR;
    }
    if (nodes['part_backrest']) {
      nodes['part_backrest'].position.x -= 0.22 * curOpen.backrest;
      nodes['part_backrest'].position.y += 0.14 * curOpen.backrest;
    }
    if (nodes['wheel_front']) nodes['wheel_front'].position.x += 0.34 * curOpen.wheelF;
    if (nodes['wheel_rear'])  nodes['wheel_rear'].position.x  -= 0.34 * curOpen.wheelR;

    // 7. Kickstand: R_z(-92)*R_x(-15) folds leg BACKWARD (-X) & flush along left frame rail!
    if (nodes['part_kickstand']) {
      const kf = curOpen.kickstand;
      nodes['part_kickstand'].rotation.order = 'ZYX';
      nodes['part_kickstand'].rotation.x = THREE.MathUtils.degToRad(-15 * kf);
      nodes['part_kickstand'].rotation.z = THREE.MathUtils.degToRad(-92 * kf);
    }

    // 8. Wheel & BLDC Neodymium Rotor Spin (from speed OR gentle showcase spin when Hub Motor is open!)
    const speedMps = curSpeedKmh / 3.6;
    wheelSpinRad += (speedMps / 0.232) * dt;
    if (curOpen.hub > 0.3 && curSpeedKmh < 1) {
      hubDemoSpin += 1.35 * dt * curOpen.hub;
    }
    const totalSpin = -(wheelSpinRad + hubDemoSpin);
    ['Node_259', 'Node_157', 'rotor_magnets', 'hub_cover'].forEach((nm) => {
      if (nodes[nm]) nodes[nm].rotation.z = totalSpin;
    });

    // Update live telemetry cards
    const spDisp = Math.round(curSpeedKmh);
    const speedRatio = Math.min(1, curSpeedKmh / MAX_SPEED_KMH);
    const pwDisp = curSpeedKmh > 0.5 ? Math.min(98, Math.round(18 + speedRatio * 78)) : (curOpen.hub > 0.3 ? 34 : 18);
    const apDisp = Math.round((sumOpen / Math.max(1, countOpen)) * 100);
    valSpeedEl.textContent = spDisp;
    barSpeedEl.style.width = `${speedRatio * 100}%`;
    valPowerEl.textContent = pwDisp;
    barPowerEl.style.width = `${pwDisp}%`;
    valApartEl.textContent = apDisp;
    barApartEl.style.width = `${apDisp}%`;

    renderCallouts();
  }

  renderer.render(scene, camera);
}
animate();
