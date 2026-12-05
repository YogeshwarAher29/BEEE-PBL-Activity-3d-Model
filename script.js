import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ==========================================
// 1. ELECTROMECHANICAL PHYSICS ENGINE (CO5)
// ==========================================
const sim = {
  Ra: 1.8,
  La: 0.04,
  Ke: 0.048,
  Kt: 0.048,
  J: 0.0018,
  B: 0.0008,
  maxTorque: 0.24,

  omega: 0,
  ia: 0,
  duty: 0.62,
  rotorAngle: 0,

  targetRpm: 1500,
  vSupply: 24.0,
  loadPercent: 30,
  manualDuty: 0.62,
  closedLoop: true,
  lampOn: true,
  soundOn: true,

  integral: 0.5,
  prevError: 0,
  kp: 0.00065,
  ki: 0.0022,
  kd: 0.00004
};

// ==========================================
// 2. WEB AUDIO SYNTHESIZER (MOTOR + LAMP CLICK)
// ==========================================
const audio = {
  ctx: null,
  motorOsc: null,
  subOsc: null,
  motorGain: null,
  filter: null,

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 320;

    this.motorGain = this.ctx.createGain();
    this.motorGain.gain.value = 0.0001;

    // Fundamental rotation hum (sawtooth) + mechanical harmonic (triangle)
    this.motorOsc = this.ctx.createOscillator();
    this.motorOsc.type = 'sawtooth';
    this.motorOsc.frequency.value = 55;

    this.subOsc = this.ctx.createOscillator();
    this.subOsc.type = 'triangle';
    this.subOsc.frequency.value = 110;

    this.motorOsc.connect(this.filter);
    this.subOsc.connect(this.filter);
    this.filter.connect(this.motorGain);
    this.motorGain.connect(this.ctx.destination);

    this.motorOsc.start();
    this.subOsc.start();
  },

  playLampClick(isOn) {
    if (!sim.soundOn) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isOn ? 920 : 540, now);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 1480 : 210, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  },

  updateMotorSound(rpm, loadPct) {
    if (!sim.soundOn || !this.ctx || !this.motorGain) {
      if (this.motorGain && this.ctx) {
        this.motorGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      }
      return;
    }

    const now = this.ctx.currentTime;
    const normSpeed = Math.min(1, rpm / 3000);
    const freq = 38 + normSpeed * 175 + (loadPct / 100) * 28;

    this.motorOsc.frequency.setTargetAtTime(freq, now, 0.06);
    this.subOsc.frequency.setTargetAtTime(freq * 2, now, 0.06);
    this.filter.frequency.setTargetAtTime(180 + normSpeed * 680 + (loadPct / 100) * 350, now, 0.08);

    const targetVol = rpm > 12 ? 0.015 + normSpeed * 0.045 + (loadPct / 100) * 0.025 : 0.0001;
    this.motorGain.gain.setTargetAtTime(targetVol, now, 0.08);
  }
};

// ==========================================
// 3. THREE.JS SCENE, CAMERA & RENDERER
// ==========================================
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070d);
scene.fog = new THREE.FogExp2(0x05070d, 0.024);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 100);
const defaultCamPos = new THREE.Vector3(0, 7.2, 11.4);
const defaultTarget = new THREE.Vector3(0, 0.65, 0.15);
camera.position.copy(defaultCamPos);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(defaultTarget);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 4.2;
controls.maxDistance = 20;

// ==========================================
// 4. REALISTIC PHOTOGRAPHIC TEXTURES & PBR
// ==========================================
function createPhotorealWoodTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#4a2e1b');
  grad.addColorStop(0.5, '#5b3922');
  grad.addColorStop(1, '#432816');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  for (let i = 0; i < 900; i++) {
    const y = Math.random() * 1024;
    const h = 0.8 + Math.random() * 3.5;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(24, 12, 6, 0.22)' : 'rgba(118, 76, 45, 0.14)';
    ctx.fillRect(0, y, 1024, h);
  }
  // Subtle wood knots & plank seams
  ctx.strokeStyle = 'rgba(20, 10, 4, 0.45)';
  ctx.lineWidth = 2;
  [256, 512, 768].forEach((seam) => {
    ctx.beginPath(); ctx.moveTo(0, seam); ctx.lineTo(1024, seam); ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createPhotorealPcbTexture(baseHex, traceHex) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Solder mask grain & copper circuit traces
  ctx.strokeStyle = traceHex;
  ctx.lineWidth = 3;
  for (let i = 48; i < 480; i += 64) {
    ctx.beginPath();
    ctx.moveTo(24, i);
    ctx.lineTo(160, i);
    ctx.lineTo(210, i + 28);
    ctx.lineTo(488, i + 28);
    ctx.stroke();
  }

  // Gold-plated solder pads & mounting holes
  for (let x = 36; x <= 476; x += 64) {
    for (let y = 36; y <= 476; y += 64) {
      ctx.fillStyle = '#eab308';
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  return new THREE.CanvasTexture(c);
}

function createBrushedMetalTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(30,41,59,0.12)';
    ctx.fillRect(0, Math.random() * 512, 512, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createMatGridTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0e2235';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.2)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 500, 500);
  return new THREE.CanvasTexture(c);
}

function createScreenTexture(line1, line2, color = '#38bdf8') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#030812';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = color;
  ctx.font = 'bold 34px monospace';
  ctx.fillText(line1, 18, 54);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '20px monospace';
  ctx.fillText(line2, 18, 96);
  return new THREE.CanvasTexture(c);
}

const woodTex = createPhotorealWoodTexture();
const brushedTex = createBrushedMetalTexture();
const pcbGreenTex = createPhotorealPcbTexture('#065f46', 'rgba(52, 211, 153, 0.35)');
const pcbBlueTex = createPhotorealPcbTexture('#1e3a8a', 'rgba(96, 165, 250, 0.35)');

const matWood = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.62, metalness: 0.05 });
const matSteel = new THREE.MeshStandardMaterial({ map: brushedTex, color: 0xe2e8f0, roughness: 0.24, metalness: 0.88 });
const matDarkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.78 });
const matPcbGreen = new THREE.MeshStandardMaterial({ map: pcbGreenTex, roughness: 0.42, metalness: 0.2 });
const matPcbBlue = new THREE.MeshStandardMaterial({ map: pcbBlueTex, roughness: 0.4, metalness: 0.22 });
const matCopper = new THREE.MeshStandardMaterial({ map: brushedTex, color: 0xd97706, roughness: 0.28, metalness: 0.86 });

// ==========================================
// 5. WORKBENCH & WIDE-COVERAGE HANGING LAMP
// ==========================================
const tableTop = new THREE.Mesh(new THREE.BoxGeometry(15, 0.45, 9), matWood);
tableTop.position.set(0, -0.225, 0);
tableTop.receiveShadow = true;
scene.add(tableTop);

const legGeo = new THREE.BoxGeometry(0.45, 5, 0.45);
[[-6.9, -2.7, -4.0], [6.9, -2.7, -4.0], [-6.9, -2.7, 4.0], [6.9, -2.7, 4.0]].forEach(([x, y, z]) => {
  const leg = new THREE.Mesh(legGeo, matDarkMetal);
  leg.position.set(x, y, z);
  scene.add(leg);
});

const esdMat = new THREE.Mesh(
  new THREE.BoxGeometry(12.2, 0.04, 6.6),
  new THREE.MeshStandardMaterial({ map: createMatGridTexture(), roughness: 0.75 })
);
esdMat.position.set(0, 0.02, 0.1);
esdMat.receiveShadow = true;
scene.add(esdMat);

// Balanced lighting so every component on the table is clearly illuminated
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.55);
scene.add(hemiLight);

const wideFillLight = new THREE.PointLight(0xfff5e4, 28, 28, 1.2);
wideFillLight.position.set(0, 4.8, 0.5);
scene.add(wideFillLight);

// HANGING LAMP FROM NOWHERE ABOVE THE TABLE
const lampGroup = new THREE.Group();
lampGroup.position.set(0, 5.6, 0.1);
scene.add(lampGroup);

const cord = new THREE.Mesh(
  new THREE.CylinderGeometry(0.035, 0.035, 14, 12),
  new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 })
);
cord.position.y = 7.2;
lampGroup.add(cord);

const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.42, 20), matCopper);
socket.position.y = 0.35;
lampGroup.add(socket);

const shadeGeo = new THREE.ConeGeometry(1.45, 0.9, 32, 1, true);
const shadeMat = new THREE.MeshStandardMaterial({
  color: 0x111827,
  roughness: 0.35,
  metalness: 0.82,
  side: THREE.DoubleSide
});
const lampShade = new THREE.Mesh(shadeGeo, shadeMat);
lampShade.castShadow = true;
lampGroup.add(lampShade);

const bulbMat = new THREE.MeshStandardMaterial({
  color: 0xfffbeb,
  emissive: 0xffd166,
  emissiveIntensity: 3.2,
  roughness: 0.1
});
const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 20), bulbMat);
bulbMesh.position.y = -0.18;
lampGroup.add(bulbMesh);

// Wide beam covering ALL components across the entire bench
const benchSpot = new THREE.SpotLight(0xfff3db, 145, 28, Math.PI / 2.15, 0.55, 1.1);
benchSpot.position.set(0, 5.3, 0.1);
benchSpot.target.position.set(0, 0, 0.1);
benchSpot.castShadow = true;
benchSpot.shadow.mapSize.width = 2048;
benchSpot.shadow.mapSize.height = 2048;
benchSpot.shadow.camera.near = 1.5;
benchSpot.shadow.camera.far = 16;
benchSpot.shadow.bias = -0.0005;
scene.add(benchSpot);
scene.add(benchSpot.target);

// ==========================================
// 6. DETAILED 3D COMPONENTS ON BENCH
// ==========================================
const clickableMeshes = [];
const componentRegistry = new Map();

function registerComponent(group, meta) {
  scene.add(group);
  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      clickableMeshes.push(child);
      componentRegistry.set(child.uuid, { group, meta });
    }
  });
}

// --- A. 24V DC BENCH POWER SUPPLY ---
const psuGroup = new THREE.Group();
psuGroup.position.set(-4.1, 0.04, -1.5);
const psuChassis = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.45, 1.75), matDarkMetal);
psuChassis.position.y = 0.725;
psuGroup.add(psuChassis);

const psuFace = new THREE.Mesh(
  new THREE.BoxGeometry(2.2, 1.32, 0.05),
  new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 })
);
psuFace.position.set(0, 0.725, 0.88);
psuGroup.add(psuFace);

const psuScreenTex = createScreenTexture('24.0 V', '4.12 A DC', '#38bdf8');
const psuScreen = new THREE.Mesh(
  new THREE.PlaneGeometry(1.18, 0.58),
  new THREE.MeshBasicMaterial({ map: psuScreenTex })
);
psuScreen.position.set(-0.35, 0.92, 0.91);
psuGroup.add(psuScreen);

// Rotary Voltage/Current Knobs
[-0.65, -0.05].forEach((kx) => {
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 20), matSteel);
  knob.rotation.x = Math.PI / 2;
  knob.position.set(kx, 0.36, 0.94);
  psuGroup.add(knob);
});

const termRed = new THREE.Mesh(
  new THREE.CylinderGeometry(0.11, 0.11, 0.22, 16),
  new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3 })
);
termRed.rotation.x = Math.PI / 2;
termRed.position.set(0.68, 0.42, 0.96);
psuGroup.add(termRed);

const termBlk = new THREE.Mesh(
  new THREE.CylinderGeometry(0.11, 0.11, 0.22, 16),
  new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 })
);
termBlk.rotation.x = Math.PI / 2;
termBlk.position.set(0.34, 0.42, 0.96);
psuGroup.add(termBlk);

registerComponent(psuGroup, {
  id: 'psu',
  shortName: '24V DC Power Supply',
  tag: 'INPUT POWER SOURCE',
  name: '24V Regulated DC Bench Supply',
  spec: '24.0 V DC Bus • Up to 10 A Output',
  desc: 'Supplies regulated DC bus voltage (Vdc) to the MOSFET PWM chopper stage and motor armature.',
  getLive: () => `Bus Output: ${sim.vSupply.toFixed(1)} V | Current: ${sim.ia.toFixed(2)} A`
});

// --- B. PROTECTION MODULE: 5A FUSE + DIODE ---
const protGroup = new THREE.Group();
protGroup.position.set(-3.8, 0.04, 1.25);
const protBoard = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.1, 1.15), matPcbGreen);
protBoard.position.y = 0.05;
protGroup.add(protBoard);

const fuseClip1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.24), matSteel);
fuseClip1.position.set(-0.38, 0.22, -0.15);
const fuseClip2 = fuseClip1.clone();
fuseClip2.position.set(0.38, 0.22, -0.15);
protGroup.add(fuseClip1, fuseClip2);

const fuseGlass = new THREE.Mesh(
  new THREE.CylinderGeometry(0.11, 0.11, 0.72, 16),
  new THREE.MeshPhysicalMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.55, roughness: 0.1 })
);
fuseGlass.rotation.z = Math.PI / 2;
fuseGlass.position.set(0, 0.24, -0.15);
protGroup.add(fuseGlass);

const fuseWire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.68, 8), matCopper);
fuseWire.rotation.z = Math.PI / 2;
fuseWire.position.set(0, 0.24, -0.15);
protGroup.add(fuseWire);

const revDiode = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.45, 14), matDarkMetal);
revDiode.rotation.z = Math.PI / 2;
revDiode.position.set(0, 0.18, 0.28);
protGroup.add(revDiode);

registerComponent(protGroup, {
  id: 'protection',
  shortName: '5A Fuse & Protection Block',
  tag: 'OVERCURRENT & POLARITY SAFETY',
  name: '5A Fast-Blow Fuse & Reverse Diode',
  spec: '5.0 A Glass Cartridge Fuse + Reverse Protection',
  desc: 'Protects MOSFET driver and motor windings from stall overcurrents (>4.8 A) and reverse polarity.',
  getLive: () => sim.ia > 4.8 ? 'ALERT: Near 5A fuse trip threshold!' : `Load Current: ${sim.ia.toFixed(2)} A / 5.00 A`
});

// --- C. MICROCONTROLLER PID & 20kHz PWM CONTROLLER ---
const mcuGroup = new THREE.Group();
mcuGroup.position.set(-0.7, 0.04, -1.65);
const mcuBoard = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.1, 1.5), matPcbBlue);
mcuBoard.position.y = 0.05;
mcuGroup.add(mcuBoard);

const icBody = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.15, 0.72), matDarkMetal);
icBody.position.set(0, 0.17, 0.05);
mcuGroup.add(icBody);

// Header pin rows
for (let p = -0.7; p <= 0.7; p += 0.28) {
  const pin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.06), matCopper);
  pin.position.set(p, 0.14, 0.58);
  mcuGroup.add(pin);
}

const usbPort = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.26, 0.42), matSteel);
usbPort.position.set(-0.95, 0.22, 0);
mcuGroup.add(usbPort);

const pwrLed = new THREE.Mesh(
  new THREE.SphereGeometry(0.055, 12, 12),
  new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 2.5 })
);
pwrLed.position.set(0.78, 0.14, -0.45);
mcuGroup.add(pwrLed);

const pwmLedMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 2.0 });
const pwmLed = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), pwmLedMat);
pwmLed.position.set(0.78, 0.14, -0.2);
mcuGroup.add(pwmLed);

registerComponent(mcuGroup, {
  id: 'mcu',
  shortName: 'PID & 20kHz PWM Controller',
  tag: 'CO5 CLOSED-LOOP CONTROLLER',
  name: 'PID Controller & 20 kHz PWM Generator',
  spec: '20 kHz Carrier (T = 50 µs) • Closed-Loop PID',
  desc: 'Computes speed error e(t) = N_ref − N_actual from IR encoder pulses and modulates PWM duty cycle D.',
  getLive: () => `${sim.closedLoop ? 'Closed-Loop PID' : 'Open-Loop'} • Duty: ${(sim.duty * 100).toFixed(1)}%`
});

// --- D. MOSFET PWM DRIVER + SCHOTTKY FLYBACK DIODE ---
const drvGroup = new THREE.Group();
drvGroup.position.set(-0.7, 0.04, 1.25);
const drvBoard = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.1, 1.35), matPcbGreen);
drvBoard.position.y = 0.05;
drvGroup.add(drvBoard);

const mosfetBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.16), matDarkMetal);
mosfetBody.position.set(-0.35, 0.35, -0.1);
drvGroup.add(mosfetBody);

// Finned Aluminum Heatsink
for (let h = -0.52; h <= -0.18; h += 0.11) {
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.04), matSteel);
  fin.position.set(-0.35, 0.42, h);
  drvGroup.add(fin);
}

const flyDiode = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.52, 16), matDarkMetal);
flyDiode.rotation.z = Math.PI / 2;
flyDiode.position.set(0.38, 0.22, 0.15);
drvGroup.add(flyDiode);

const cathodeBand = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.114, 0.08, 16), matSteel);
cathodeBand.rotation.z = Math.PI / 2;
cathodeBand.position.set(0.54, 0.22, 0.15);
drvGroup.add(cathodeBand);

registerComponent(drvGroup, {
  id: 'mosfet',
  shortName: 'IRLZ44N MOSFET & Flyback Diode',
  tag: 'POWER SWITCHING STAGE',
  name: 'IRLZ44N MOSFET Driver & Flyback Diode',
  spec: 'Logic-Level N-MOSFET + 1N5822 Schottky Diode',
  desc: 'Switches DC power at 20 kHz with low conduction loss while the flyback diode suppresses inductive kickback.',
  getLive: () => `Average Armature Voltage: ${(sim.duty * sim.vSupply).toFixed(2)} V`
});

// --- E. PMDC MOTOR + 8-SLOT ENCODER DISC ---
const motorGroup = new THREE.Group();
motorGroup.position.set(2.65, 0.04, 0.1);

const mountBase = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.16, 1.55), matDarkMetal);
mountBase.position.y = 0.08;
motorGroup.add(mountBase);

const mountCradle = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.85, 1.15), matDarkMetal);
mountCradle.position.y = 0.52;
motorGroup.add(mountCradle);

// Ribbed cylindrical motor housing
const stator = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 1.85, 36), matSteel);
stator.rotation.z = Math.PI / 2;
stator.position.set(-0.15, 0.96, 0);
motorGroup.add(stator);

for (let rx = -0.75; rx <= 0.45; rx += 0.3) {
  const rib = new THREE.Mesh(new THREE.TorusGeometry(0.77, 0.025, 10, 36), matDarkMetal);
  rib.rotation.y = Math.PI / 2;
  rib.position.set(rx, 0.96, 0);
  motorGroup.add(rib);
}

const endBell = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.22, 36), matDarkMetal);
endBell.rotation.z = Math.PI / 2;
endBell.position.set(0.78, 0.96, 0);
motorGroup.add(endBell);

const rotorGroup = new THREE.Group();
rotorGroup.position.set(0.85, 0.96, 0);
motorGroup.add(rotorGroup);

const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.45, 20), matSteel);
shaft.rotation.z = Math.PI / 2;
shaft.position.x = 0.65;
rotorGroup.add(shaft);

const discRim = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.055, 12, 32), matDarkMetal);
discRim.rotation.y = Math.PI / 2;
discRim.position.x = 0.35;
rotorGroup.add(discRim);

for (let i = 0; i < 8; i++) {
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.54, 0.08), matDarkMetal);
  spoke.position.x = 0.35;
  spoke.rotation.x = (i * Math.PI) / 4;
  rotorGroup.add(spoke);
}

const flywheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 28), matCopper);
flywheel.rotation.z = Math.PI / 2;
flywheel.position.x = 1.15;
rotorGroup.add(flywheel);

const stripe = new THREE.Mesh(
  new THREE.BoxGeometry(0.24, 0.38, 0.07),
  new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.75 })
);
stripe.position.set(1.15, 0.18, 0);
rotorGroup.add(stripe);

registerComponent(motorGroup, {
  id: 'motor',
  shortName: 'PMDC Motor & Encoder Disc',
  tag: 'ELECTROMECHANICAL ACTUATOR',
  name: 'PMDC Motor & 8-Slot Encoder Disc',
  spec: 'Ra = 1.8 Ω • Ke = Kt = 0.048 V/(rad/s)',
  desc: 'Permanent-magnet DC motor driving a shaft flywheel. Speed follows N = (V_avg − Ia·Ra) / Ke.',
  getLive: () => {
    const rpm = Math.round((sim.omega * 60) / (2 * Math.PI));
    const eb = (sim.Ke * sim.omega).toFixed(2);
    return `Speed: ${rpm} RPM | Back-EMF (Eb): ${eb} V`;
  }
});

// --- F. OPTICAL IR SENSOR + LM393 CONDITIONER ---
const irGroup = new THREE.Group();
irGroup.position.set(3.0, 0.04, 0.1);

const irStand = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.92, 0.45), matDarkMetal);
irStand.position.set(0, 0.46, 0.78);
irGroup.add(irStand);

const irFork = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.52), matDarkMetal);
irFork.position.set(0, 1.38, 0.44);
irGroup.add(irFork);

const irBeamMat = new THREE.MeshStandardMaterial({
  color: 0x10b981,
  emissive: 0x10b981,
  emissiveIntensity: 3.0
});
const irLed = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), irBeamMat);
irLed.position.set(0, 1.48, 0.66);
irGroup.add(irLed);

const lmBoard = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.75), matPcbBlue);
lmBoard.position.set(0.3, 0.04, 1.35);
irGroup.add(lmBoard);

const lmChip = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.25), matDarkMetal);
lmChip.position.set(0.3, 0.12, 1.35);
irGroup.add(lmChip);

registerComponent(irGroup, {
  id: 'sensor',
  shortName: 'Optical IR Sensor & LM393',
  tag: 'CO5 FEEDBACK SENSOR & CONDITIONING',
  name: 'Optical IR Slot Sensor & LM393 Schmitt Trigger',
  spec: '8 Pulses / Rev • 0V / 5V Digital Output',
  desc: 'Counts 8 optical encoder slots per revolution and conditions pulses via LM393 for closed-loop control.',
  getLive: () => {
    const rpm = (sim.omega * 60) / (2 * Math.PI);
    const hz = ((rpm / 60) * 8).toFixed(1);
    return `Pulse Frequency: ${hz} Hz (${Math.round(rpm)} RPM)`;
  }
});

// ==========================================
// 7. 3D CONNECTING WIRES ON BENCH
// ==========================================
function addBenchWire(points, colorHex, radius = 0.032) {
  const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs);
  const geo = new THREE.TubeGeometry(curve, 36, radius, 10, false);
  const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.42, metalness: 0.15 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  scene.add(mesh);
}

addBenchWire([[-3.42, 0.45, -0.54], [-3.8, 0.12, 0.2], [-4.18, 0.18, 1.05]], 0xef4444);
addBenchWire([[-3.2, 0.16, 1.15], [-2.2, 0.09, 1.25], [-1.55, 0.16, 1.25]], 0xef4444);
addBenchWire([[-3.76, 0.45, -0.54], [-2.6, 0.08, -0.35], [-1.55, 0.14, 1.05]], 0x1e293b);
addBenchWire([[-0.35, 0.15, -0.95], [-0.5, 0.09, -0.1], [-0.95, 0.25, 1.05]], 0x38bdf8, 0.024);
addBenchWire([[0.25, 0.18, 1.15], [1.2, 0.12, 0.65], [1.9, 0.55, 0.22]], 0xf59e0b);
addBenchWire([[0.25, 0.18, 1.35], [1.2, 0.12, 0.85], [1.9, 0.55, -0.05]], 0x334155);
addBenchWire([[2.75, 0.12, 1.65], [1.2, 0.08, 1.85], [-0.15, 0.08, -0.35], [0.05, 0.15, -0.95]], 0x10b981, 0.024);

// ==========================================
// 8. RAYCASTING & MID-AIR FLOATING LABEL
// ==========================================
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };
let selectedEntry = null;
let highlightOutline = null;

const airLabel = document.getElementById('airLabel');
const airLabelTitle = document.getElementById('airLabelTitle');
const airLabelSub = document.getElementById('airLabelSub');

const inspectorCard = document.getElementById('inspectorCard');
const inspTag = document.getElementById('inspTag');
const inspName = document.getElementById('inspName');
const inspSpec = document.getElementById('inspSpec');
const inspDesc = document.getElementById('inspDesc');
const inspLive = document.getElementById('inspLive');

function updateAirLabelPosition() {
  if (!selectedEntry) {
    airLabel.classList.add('hidden');
    return;
  }

  const box = new THREE.Box3().setFromObject(selectedEntry.group);
  const topAnchor = new THREE.Vector3(
    (box.min.x + box.max.x) * 0.5,
    box.max.y + 0.45,
    (box.min.z + box.max.z) * 0.5
  );

  topAnchor.project(camera);
  if (topAnchor.z > 1) {
    airLabel.classList.add('hidden');
    return;
  }

  const sx = (topAnchor.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-topAnchor.y * 0.5 + 0.5) * window.innerHeight;

  airLabel.style.left = `${sx}px`;
  airLabel.style.top = `${sy}px`;
  airLabelTitle.textContent = selectedEntry.meta.shortName;
  airLabelSub.textContent = selectedEntry.meta.getLive();
  airLabel.classList.remove('hidden');
}

function selectComponent(entry) {
  audio.init();
  selectedEntry = entry;
  inspTag.textContent = entry.meta.tag;
  inspName.textContent = entry.meta.name;
  inspSpec.textContent = entry.meta.spec;
  inspDesc.textContent = entry.meta.desc;
  inspLive.textContent = entry.meta.getLive();
  inspectorCard.classList.remove('hidden');

  if (highlightOutline) scene.remove(highlightOutline);
  const box = new THREE.Box3().setFromObject(entry.group);
  box.expandByScalar(0.08);
  highlightOutline = new THREE.Box3Helper(box, 0x38bdf8);
  scene.add(highlightOutline);

  updateAirLabelPosition();
}

document.getElementById('closeInspector').addEventListener('click', () => {
  inspectorCard.classList.add('hidden');
  airLabel.classList.add('hidden');
  selectedEntry = null;
  if (highlightOutline) {
    scene.remove(highlightOutline);
    highlightOutline = null;
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  audio.init();
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (dist > 6) return;

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const hits = raycaster.intersectObjects(clickableMeshes, false);
  if (hits.length > 0) {
    const entry = componentRegistry.get(hits[0].object.uuid);
    if (entry) selectComponent(entry);
  }
});

// ==========================================
// 9. CONTROLS & SIMULATION LOOP
// ==========================================
const btnClosed = document.getElementById('btnClosed');
const btnOpen = document.getElementById('btnOpen');
const targetSlider = document.getElementById('targetSlider');
const loadSlider = document.getElementById('loadSlider');
const pwmSlider = document.getElementById('pwmSlider');
const lblTarget = document.getElementById('lblTarget');
const lblLoad = document.getElementById('lblLoad');
const lblPwm = document.getElementById('lblPwm');

btnClosed.addEventListener('click', () => {
  audio.init();
  sim.closedLoop = true;
  sim.integral = sim.duty;
  btnClosed.classList.add('active');
  btnOpen.classList.remove('active');
  pwmSlider.disabled = true;
});

btnOpen.addEventListener('click', () => {
  audio.init();
  sim.closedLoop = false;
  sim.manualDuty = sim.duty;
  pwmSlider.value = Math.round(sim.manualDuty * 100);
  lblPwm.textContent = pwmSlider.value;
  btnOpen.classList.add('active');
  btnClosed.classList.remove('active');
  pwmSlider.disabled = false;
});

targetSlider.addEventListener('input', (e) => {
  audio.init();
  sim.targetRpm = parseFloat(e.target.value);
  lblTarget.textContent = sim.targetRpm;
});

loadSlider.addEventListener('input', (e) => {
  audio.init();
  sim.loadPercent = parseFloat(e.target.value);
  lblLoad.textContent = sim.loadPercent;
});

pwmSlider.addEventListener('input', (e) => {
  audio.init();
  sim.manualDuty = parseFloat(e.target.value) / 100;
  lblPwm.textContent = e.target.value;
});

document.getElementById('btnSpike').addEventListener('click', () => {
  audio.init();
  sim.loadPercent = 85;
  loadSlider.value = 85;
  lblLoad.textContent = '85';
});

const btnLamp = document.getElementById('btnLamp');
btnLamp.addEventListener('click', () => {
  sim.lampOn = !sim.lampOn;
  benchSpot.intensity = sim.lampOn ? 145 : 6;
  wideFillLight.intensity = sim.lampOn ? 28 : 4;
  hemiLight.intensity = sim.lampOn ? 0.55 : 0.14;
  bulbMat.emissiveIntensity = sim.lampOn ? 3.2 : 0.05;
  btnLamp.textContent = sim.lampOn ? '💡 Lamp: ON' : '💡 Lamp: OFF';
  audio.playLampClick(sim.lampOn);
});

const btnSound = document.getElementById('btnSound');
btnSound.addEventListener('click', () => {
  sim.soundOn = !sim.soundOn;
  btnSound.textContent = sim.soundOn ? '🔊 Audio: ON' : '🔇 Audio: OFF';
  if (sim.soundOn) audio.init();
});

document.getElementById('btnResetCam').addEventListener('click', () => {
  camera.position.copy(defaultCamPos);
  controls.target.copy(defaultTarget);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function stepPhysics(frameDt) {
  const subSteps = 8;
  const dt = frameDt / subSteps;

  for (let i = 0; i < subSteps; i++) {
    const actualRpm = (sim.omega * 60) / (2 * Math.PI);

    if (sim.closedLoop) {
      const error = sim.targetRpm - actualRpm;
      sim.integral = Math.max(-400, Math.min(400, sim.integral + error * dt));
      const deriv = (error - sim.prevError) / dt;
      sim.prevError = error;

      const vNeeded = ((sim.targetRpm * 2 * Math.PI) / 60) * sim.Ke + 1.2;
      const ff = vNeeded / sim.vSupply;
      const u = ff + sim.kp * error + sim.ki * sim.integral + sim.kd * deriv;
      sim.duty = Math.max(0.02, Math.min(0.98, u));
    } else {
      sim.duty = sim.manualDuty;
    }

    const vAvg = sim.duty * sim.vSupply;
    const eb = sim.Ke * sim.omega;
    const dIa = (vAvg - eb - sim.ia * sim.Ra) / sim.La;
    sim.ia = Math.max(0, sim.ia + dIa * dt);

    const torqueMotor = sim.Kt * sim.ia;
    const torqueLoad = (sim.loadPercent / 100) * sim.maxTorque;
    const dOmega = (torqueMotor - torqueLoad - sim.B * sim.omega) / sim.J;
    sim.omega = Math.max(0, sim.omega + dOmega * dt);

    sim.rotorAngle = (sim.rotorAngle + sim.omega * dt) % (Math.PI * 2);
  }
}

const hudRpm = document.getElementById('hudRpm');
const hudDuty = document.getElementById('hudDuty');
const hudIa = document.getElementById('hudIa');
const hudVavg = document.getElementById('hudVavg');

let lastTime = performance.now();
function animate(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  stepPhysics(dt);

  rotorGroup.rotation.x = sim.rotorAngle;

  const slotPulse = Math.abs(Math.sin(sim.rotorAngle * 4)) > 0.8;
  irBeamMat.emissiveIntensity = slotPulse ? 3.5 : 0.4;
  pwmLedMat.emissiveIntensity = 0.5 + sim.duty * 3.0;

  lampGroup.rotation.z = Math.sin(now * 0.0008) * 0.018;

  const rpm = Math.round((sim.omega * 60) / (2 * Math.PI));
  hudRpm.textContent = rpm;
  hudDuty.textContent = (sim.duty * 100).toFixed(1);
  hudIa.textContent = sim.ia.toFixed(2);
  hudVavg.textContent = (sim.duty * sim.vSupply).toFixed(2);

  audio.updateMotorSound(rpm, sim.loadPercent);

  if (selectedEntry) {
    inspLive.textContent = selectedEntry.meta.getLive();
    updateAirLabelPosition();
  }

  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
