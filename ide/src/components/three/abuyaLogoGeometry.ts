import * as THREE from "three";

export type AbuyaLogoFinish = "obsidian-teal" | "savanna-gold" | "lolwe-cryo";
export type AbuyaTelemetryStatus = "idle" | "compiling" | "ok" | "error";

export interface FinishPalette {
  id: AbuyaLogoFinish;
  label: string;
  frameColor: number;
  frameEmissive: number;
  trimColor: number;
  coreColor: number;
  coreEmissive: number;
  outerRingColor: number;
  innerRingColor: number;
  conduitColor: number;
  moteBaseColor: number;
  plinthRingColor: number;
  accentHex: string;
}

export const FINISH_PALETTES: Record<AbuyaLogoFinish, FinishPalette> = {
  "obsidian-teal": {
    id: "obsidian-teal",
    label: "Obsidian Teal",
    frameColor: 0x1a2029,
    frameEmissive: 0x041214,
    trimColor: 0x14b8a6,
    coreColor: 0x2dd4bf,
    coreEmissive: 0x14b8a6,
    outerRingColor: 0xd4a853,
    innerRingColor: 0x38bdf8,
    conduitColor: 0x14b8a6,
    moteBaseColor: 0x5eead4,
    plinthRingColor: 0x14b8a6,
    accentHex: "#14B8A6",
  },
  "savanna-gold": {
    id: "savanna-gold",
    label: "Savanna Gold",
    frameColor: 0x1f1a17,
    frameEmissive: 0x180f04,
    trimColor: 0xf59e0b,
    coreColor: 0xfbbf24,
    coreEmissive: 0xf59e0b,
    outerRingColor: 0xfde68a,
    innerRingColor: 0xfb923c,
    conduitColor: 0xeab308,
    moteBaseColor: 0xfcd34d,
    plinthRingColor: 0xf59e0b,
    accentHex: "#F59E0B",
  },
  "lolwe-cryo": {
    id: "lolwe-cryo",
    label: "Lolwe Cryo",
    frameColor: 0x1c2533,
    frameEmissive: 0x061428,
    trimColor: 0x38bdf8,
    coreColor: 0x7dd3fc,
    coreEmissive: 0x0ea5e9,
    outerRingColor: 0xcbd5e1,
    innerRingColor: 0x818cf8,
    conduitColor: 0x38bdf8,
    moteBaseColor: 0xbae6fd,
    plinthRingColor: 0x38bdf8,
    accentHex: "#38BDF8",
  },
};

export interface MoteOrbit {
  radius: number;
  speed: number;
  phase: number;
  tiltX: number;
  tiltZ: number;
  yAmp: number;
  scale: number;
}

export interface AbuyaLogoRig {
  root: THREE.Group;
  frameGroup: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  apexCrown: THREE.Group;
  crossBridge: THREE.Group;
  coreGroup: THREE.Group;
  outerCrystal: THREE.Mesh;
  innerPrism: THREE.Mesh;
  coreLight: THREE.PointLight;
  outerRingGroup: THREE.Group;
  innerRingGroup: THREE.Group;
  conduitGroup: THREE.Group;
  plinthGroup: THREE.Group;
  motesMesh: THREE.InstancedMesh;
  moteOrbits: MoteOrbit[];
  materials: {
    frame: THREE.MeshPhysicalMaterial;
    trim: THREE.MeshPhysicalMaterial;
    outerCrystal: THREE.MeshPhysicalMaterial;
    innerPrism: THREE.MeshStandardMaterial;
    outerRing: THREE.MeshStandardMaterial;
    innerRing: THREE.MeshStandardMaterial;
    conduit: THREE.MeshPhysicalMaterial;
    mote: THREE.MeshStandardMaterial;
    plinthTrim: THREE.MeshStandardMaterial;
  };
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
}

function createBrushedMetalTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#888888";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const shade = 118 + Math.round(Math.sin(y * 0.45) * 18 + ((y * 37) % 19));
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(0, y, 256, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createAstrolabeDialTexture(accentHex: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const cx = 256;
    const cy = 256;

    const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 250);
    grad.addColorStop(0, "#141a22");
    grad.addColorStop(0.55, "#0e1319");
    grad.addColorStop(1, "#080b0f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Concentric calibration rings
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    for (const r of [72, 128, 178, 224]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Accent ring
    ctx.strokeStyle = accentHex;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 202, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // 36 radial degree tick marks
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const major = i % 3 === 0;
      const r0 = major ? 186 : 194;
      const r1 = 212;
      ctx.strokeStyle = major ? accentHex : "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = major ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.72)");
    grad.addColorStop(0.55, "rgba(0, 0, 0, 0.28)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildExtrudedShape(
  points: Array<[number, number]>,
  depth: number,
  bevelThickness = 0.06,
  bevelSize = 0.042,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 16,
  });
  geom.translate(0, 0, -depth / 2);
  geom.computeVertexNormals();
  return geom;
}

export function createAbuyaLogoRig(options: {
  finish: AbuyaLogoFinish;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  showPlinth?: boolean;
}): AbuyaLogoRig {
  const { finish, isSoftwareGl, maxAnisotropy, showPlinth = true } = options;
  const palette = FINISH_PALETTES[finish];
  const geometries: THREE.BufferGeometry[] = [];
  const materialsList: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const brushedTex = createBrushedMetalTexture(maxAnisotropy);
  const dialTex = createAstrolabeDialTexture(palette.accentHex, maxAnisotropy);
  const shadowTex = createContactShadowTexture();
  textures.push(brushedTex, dialTex, shadowTex);

  const frameMat = new THREE.MeshPhysicalMaterial({
    color: palette.frameColor,
    emissive: palette.frameEmissive,
    emissiveIntensity: 0.35,
    metalness: 0.92,
    roughness: 0.2,
    roughnessMap: brushedTex,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
    anisotropy: isSoftwareGl ? 0 : 0.85,
    anisotropyRotation: Math.PI / 4,
  });

  const trimMat = new THREE.MeshPhysicalMaterial({
    color: palette.trimColor,
    emissive: palette.trimColor,
    emissiveIntensity: 0.28,
    metalness: 0.85,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const outerCrystalMat = new THREE.MeshPhysicalMaterial({
    color: palette.coreColor,
    emissive: palette.coreEmissive,
    emissiveIntensity: isSoftwareGl ? 0.38 : 0.22,
    metalness: isSoftwareGl ? 0.2 : 0.04,
    roughness: 0.05,
    transmission: isSoftwareGl ? 0 : 0.92,
    ior: 2.15,
    thickness: 1.4,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: isSoftwareGl ? 0 : 0.85,
    iridescenceIOR: 1.35,
    transparent: isSoftwareGl,
    opacity: isSoftwareGl ? 0.86 : 1.0,
  });

  const innerPrismMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: palette.coreEmissive,
    emissiveIntensity: 2.2,
    metalness: 0.1,
    roughness: 0.15,
  });

  const outerRingMat = new THREE.MeshStandardMaterial({
    color: palette.outerRingColor,
    emissive: palette.outerRingColor,
    emissiveIntensity: 0.14,
    metalness: 0.94,
    roughness: 0.16,
  });

  const innerRingMat = new THREE.MeshStandardMaterial({
    color: palette.innerRingColor,
    emissive: palette.innerRingColor,
    emissiveIntensity: 0.32,
    metalness: 0.88,
    roughness: 0.18,
  });

  const conduitMat = new THREE.MeshPhysicalMaterial({
    color: palette.conduitColor,
    emissive: palette.conduitColor,
    emissiveIntensity: 0.55,
    metalness: 0.72,
    roughness: 0.16,
    clearcoat: 0.9,
  });

  const moteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: palette.moteBaseColor,
    emissiveIntensity: 1.15,
    metalness: 0.35,
    roughness: 0.2,
  });

  const plinthBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0f131a,
    metalness: 0.78,
    roughness: 0.32,
    roughnessMap: brushedTex,
  });

  const plinthDialMat = new THREE.MeshStandardMaterial({
    map: dialTex,
    metalness: 0.45,
    roughness: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const plinthTrimMat = new THREE.MeshStandardMaterial({
    color: palette.plinthRingColor,
    emissive: palette.plinthRingColor,
    emissiveIntensity: 0.35,
    metalness: 0.9,
    roughness: 0.2,
  });

  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });

  materialsList.push(
    frameMat,
    trimMat,
    outerCrystalMat,
    innerPrismMat,
    outerRingMat,
    innerRingMat,
    conduitMat,
    moteMat,
    plinthBodyMat,
    plinthDialMat,
    plinthTrimMat,
    shadowMat,
  );

  const root = new THREE.Group();
  root.name = "AbuyaSovereignLattice";

  // 1. Sculpted Obsidian-Titanium Diamond-A Monolith
  const frameGroup = new THREE.Group();
  const leftWing = new THREE.Group();
  const rightWing = new THREE.Group();
  const apexCrown = new THREE.Group();
  const crossBridge = new THREE.Group();

  // Left pillar wing (swept architectural chevron)
  const leftWingGeom = buildExtrudedShape(
    [
      [-0.96, -0.92],
      [-0.64, -0.92],
      [-0.14, 0.72],
      [-0.36, 0.88],
      [-0.96, -0.56],
    ],
    0.26,
  );
  const leftFinGeom = buildExtrudedShape(
    [
      [-1.08, -0.78],
      [-0.99, -0.78],
      [-0.45, 0.72],
      [-0.54, 0.64],
    ],
    0.1,
    0.025,
    0.02,
  );
  geometries.push(leftWingGeom, leftFinGeom);

  const leftWingMesh = new THREE.Mesh(leftWingGeom, frameMat);
  const leftFinMesh = new THREE.Mesh(leftFinGeom, trimMat);
  leftWingMesh.castShadow = !isSoftwareGl;
  leftWingMesh.receiveShadow = !isSoftwareGl;
  leftWing.add(leftWingMesh, leftFinMesh);

  // Right pillar wing (mirror)
  const rightWingGeom = buildExtrudedShape(
    [
      [0.64, -0.92],
      [0.96, -0.92],
      [0.96, -0.56],
      [0.36, 0.88],
      [0.14, 0.72],
    ],
    0.26,
  );
  const rightFinGeom = buildExtrudedShape(
    [
      [0.99, -0.78],
      [1.08, -0.78],
      [0.54, 0.64],
      [0.45, 0.72],
    ],
    0.1,
    0.025,
    0.02,
  );
  geometries.push(rightWingGeom, rightFinGeom);

  const rightWingMesh = new THREE.Mesh(rightWingGeom, frameMat);
  const rightFinMesh = new THREE.Mesh(rightFinGeom, trimMat);
  rightWingMesh.castShadow = !isSoftwareGl;
  rightWingMesh.receiveShadow = !isSoftwareGl;
  rightWing.add(rightWingMesh, rightFinMesh);

  // Apex Keystone Diamond Crown
  const apexGeom = buildExtrudedShape(
    [
      [0, 1.24],
      [0.34, 0.84],
      [0, 0.56],
      [-0.34, 0.84],
    ],
    0.32,
    0.055,
    0.04,
  );
  const apexCoreGeom = new THREE.OctahedronGeometry(0.14, 0);
  geometries.push(apexGeom, apexCoreGeom);

  const apexMesh = new THREE.Mesh(apexGeom, frameMat);
  const apexJewel = new THREE.Mesh(apexCoreGeom, trimMat);
  apexJewel.position.set(0, 0.86, 0.19);
  apexMesh.castShadow = !isSoftwareGl;
  apexCrown.add(apexMesh, apexJewel);

  // Crossbar Register Bridge (splits symmetrically around the core)
  const leftBarGeom = buildExtrudedShape(
    [
      [-0.64, -0.34],
      [-0.28, -0.34],
      [-0.22, -0.18],
      [-0.58, -0.18],
    ],
    0.22,
    0.03,
    0.02,
  );
  const rightBarGeom = buildExtrudedShape(
    [
      [0.28, -0.34],
      [0.64, -0.34],
      [0.58, -0.18],
      [0.22, -0.18],
    ],
    0.22,
    0.03,
    0.02,
  );
  geometries.push(leftBarGeom, rightBarGeom);
  crossBridge.add(new THREE.Mesh(leftBarGeom, trimMat), new THREE.Mesh(rightBarGeom, trimMat));

  frameGroup.add(leftWing, rightWing, apexCrown, crossBridge);
  root.add(frameGroup);

  // 2. Optical Crystal Quantum Core
  const coreGroup = new THREE.Group();
  coreGroup.position.set(0, 0.08, 0);

  const outerCrystalGeom = new THREE.OctahedronGeometry(0.45, 0);
  outerCrystalGeom.scale(0.84, 1.22, 0.84);
  const innerPrismGeom = new THREE.IcosahedronGeometry(0.2, 0);
  geometries.push(outerCrystalGeom, innerPrismGeom);

  const outerCrystal = new THREE.Mesh(outerCrystalGeom, outerCrystalMat);
  const innerPrism = new THREE.Mesh(innerPrismGeom, innerPrismMat);
  const coreLight = new THREE.PointLight(palette.coreEmissive, 2.2, 4.5, 2);

  coreGroup.add(outerCrystal, innerPrism, coreLight);
  root.add(coreGroup);

  // 3. Dual Precision Astrolabe Gimbal Rings + 12 Instanced Degree Ticks
  const outerRingGroup = new THREE.Group();
  const outerTorusGeom = new THREE.TorusGeometry(1.48, 0.038, 20, 96);
  const tickGeom = new THREE.BoxGeometry(0.035, 0.11, 0.055);
  geometries.push(outerTorusGeom, tickGeom);

  const outerTorusMesh = new THREE.Mesh(outerTorusGeom, outerRingMat);
  outerRingGroup.add(outerTorusMesh);

  const tickCount = 12;
  const ticksInstanced = new THREE.InstancedMesh(tickGeom, trimMat, tickCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < tickCount; i++) {
    const angle = (i / tickCount) * Math.PI * 2;
    dummy.position.set(Math.cos(angle) * 1.48, Math.sin(angle) * 1.48, 0);
    dummy.rotation.set(0, 0, angle + Math.PI / 2);
    dummy.scale.setScalar(i % 3 === 0 ? 1.25 : 0.85);
    dummy.updateMatrix();
    ticksInstanced.setMatrixAt(i, dummy.matrix);
  }
  ticksInstanced.instanceMatrix.needsUpdate = true;
  ticksInstanced.computeBoundingSphere();
  outerRingGroup.add(ticksInstanced);
  outerRingGroup.rotation.set(0.42, -0.28, 0.18);
  root.add(outerRingGroup);

  const innerRingGroup = new THREE.Group();
  const innerTorusGeom = new THREE.TorusGeometry(1.16, 0.026, 18, 84);
  const jewelGeom = new THREE.OctahedronGeometry(0.068, 0);
  geometries.push(innerTorusGeom, jewelGeom);

  innerRingGroup.add(new THREE.Mesh(innerTorusGeom, innerRingMat));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const j = new THREE.Mesh(jewelGeom, outerRingMat);
    j.position.set(Math.cos(a) * 1.16, Math.sin(a) * 1.16, 0);
    innerRingGroup.add(j);
  }
  innerRingGroup.rotation.set(-0.52, 0.38, -0.22);
  root.add(innerRingGroup);

  // 4. Three Helical Compiler Pipeline Conduits (Lex -> MIR -> Native)
  const conduitGroup = new THREE.Group();
  for (let strand = 0; strand < 3; strand++) {
    const phaseOffset = (strand / 3) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      const r = 0.78 + Math.sin(t * 2 + phaseOffset) * 0.16;
      const x = Math.cos(t + phaseOffset) * r;
      const z = Math.sin(t + phaseOffset) * r;
      const y = Math.sin(t * 2) * 0.42 + (strand - 1) * 0.06;
      pts.push(new THREE.Vector3(x, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const tubeGeom = new THREE.TubeGeometry(curve, 84, 0.02, 10, true);
    geometries.push(tubeGeom);
    const tubeMesh = new THREE.Mesh(tubeGeom, conduitMat);
    conduitGroup.add(tubeMesh);
  }
  root.add(conduitGroup);

  // 5. 56 Orbiting Register/Token Motes (InstancedMesh)
  const moteCount = 56;
  const moteGeom = new THREE.OctahedronGeometry(0.032, 0);
  geometries.push(moteGeom);

  const motesMesh = new THREE.InstancedMesh(moteGeom, moteMat, moteCount);
  motesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const moteOrbits: MoteOrbit[] = [];
  const tempColor = new THREE.Color(palette.moteBaseColor);

  for (let i = 0; i < moteCount; i++) {
    const band = i % 3;
    const radius = 0.88 + band * 0.38 + ((i * 17) % 13) * 0.02;
    const speed = (0.45 + (2 - band) * 0.25 + ((i * 7) % 5) * 0.05) * (i % 2 === 0 ? 1 : -1);
    const phase = (i / moteCount) * Math.PI * 2;
    const tiltX = ((i * 19) % 100) / 100 * 1.1 - 0.55;
    const tiltZ = ((i * 31) % 100) / 100 * 1.1 - 0.55;
    const yAmp = 0.18 + ((i * 11) % 7) * 0.04;
    const scale = 0.65 + ((i * 13) % 7) * 0.1;

    moteOrbits.push({ radius, speed, phase, tiltX, tiltZ, yAmp, scale });

    dummy.position.set(Math.cos(phase) * radius, 0, Math.sin(phase) * radius);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    motesMesh.setMatrixAt(i, dummy.matrix);
    motesMesh.setColorAt(i, tempColor);
  }
  motesMesh.instanceMatrix.needsUpdate = true;
  if (motesMesh.instanceColor) motesMesh.instanceColor.needsUpdate = true;
  motesMesh.computeBoundingSphere();
  root.add(motesMesh);

  // 6. Grounded Precision Plinth & Contact Shadow
  const plinthGroup = new THREE.Group();
  plinthGroup.position.set(0, -1.62, 0);

  if (showPlinth) {
    const baseGeom = new THREE.CylinderGeometry(1.56, 1.72, 0.14, 64);
    const dialGeom = new THREE.CylinderGeometry(1.52, 1.52, 0.015, 64);
    const rimGeom = new THREE.TorusGeometry(1.58, 0.022, 16, 72);
    rimGeom.rotateX(Math.PI / 2);
    const shadowGeom = new THREE.PlaneGeometry(4.4, 4.4);
    shadowGeom.rotateX(-Math.PI / 2);
    geometries.push(baseGeom, dialGeom, rimGeom, shadowGeom);

    const baseMesh = new THREE.Mesh(baseGeom, plinthBodyMat);
    baseMesh.receiveShadow = !isSoftwareGl;

    const dialMesh = new THREE.Mesh(dialGeom, plinthDialMat);
    dialMesh.position.y = 0.072;
    dialMesh.receiveShadow = !isSoftwareGl;

    const rimMesh = new THREE.Mesh(rimGeom, plinthTrimMat);
    rimMesh.position.y = 0.072;

    const shadowPlane = new THREE.Mesh(shadowGeom, shadowMat);
    shadowPlane.position.y = -0.075;

    plinthGroup.add(baseMesh, dialMesh, rimMesh, shadowPlane);
  }
  root.add(plinthGroup);

  return {
    root,
    frameGroup,
    leftWing,
    rightWing,
    apexCrown,
    crossBridge,
    coreGroup,
    outerCrystal,
    innerPrism,
    coreLight,
    outerRingGroup,
    innerRingGroup,
    conduitGroup,
    plinthGroup,
    motesMesh,
    moteOrbits,
    materials: {
      frame: frameMat,
      trim: trimMat,
      outerCrystal: outerCrystalMat,
      innerPrism: innerPrismMat,
      outerRing: outerRingMat,
      innerRing: innerRingMat,
      conduit: conduitMat,
      mote: moteMat,
      plinthTrim: plinthTrimMat,
    },
    disposables: {
      geometries,
      materials: materialsList,
      textures,
    },
  };
}
