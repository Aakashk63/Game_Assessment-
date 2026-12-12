import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CAR_SPECS, CAR_WORLD_SCALE, type RacingCarType } from '../engine/racingEngine';

export interface RacingCarRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  bodyVisualMount: THREE.Group;
  steeringWheelMesh: THREE.Object3D | null;
  frontBumperMesh: THREE.Object3D | null;
  rearBumperMesh: THREE.Object3D | null;
  hoodMesh: THREE.Object3D | null;
  glassMaterials: Array<THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial>;
  wheelPivots: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  wheelPivotFL: THREE.Group;
  wheelPivotFR: THREE.Group;
  wheelSpinMeshes: THREE.Object3D[];
  brakeMaterials: THREE.MeshStandardMaterial[];
  headlightMaterials: THREE.MeshStandardMaterial[];
  headlightBeams: THREE.SpotLight[];
  smokeParticles: THREE.Points;
  smokePositions: Float32Array;
  smokePhase: number;
  driftSmokeParticles: THREE.Points;
  driftSmokePositions: Float32Array;
  driftSmokePhase: number;
  sprayParticles: THREE.Points;
  sprayPositions: Float32Array;
  sparkParticles: THREE.Points;
  sparkPositions: Float32Array;
  damageBeacons: {
    tire: THREE.Mesh;
    engine: THREE.Mesh;
    suspension: THREE.Mesh;
  };
  nameSprite: THREE.Sprite | null;
  dispose: () => void;
}

const gltfCache = new Map<string, Promise<GLTF>>();
const resolvedGltfCache = new Map<string, GLTF>();
let sharedLoader: GLTFLoader | null = null;
let sharedDracoLoader: DRACOLoader | null = null;

function getLoader(): GLTFLoader | null {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath('/draco/');
    sharedLoader.setDRACOLoader(sharedDracoLoader);
  }
  return sharedLoader;
}

export function loadGlbCached(url: string): Promise<GLTF> | null {
  const loader = getLoader();
  if (!loader) return null;
  const existing = gltfCache.get(url);
  if (existing) return existing;
  const p = new Promise<GLTF>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        resolvedGltfCache.set(url, gltf);
        resolve(gltf);
      },
      undefined,
      reject,
    );
  });
  gltfCache.set(url, p);
  return p;
}

export function preloadRacingGlbModels(): void {
  const urls = [
    '/models/london_open_world.glb',
    '/models/wheel_performance.glb',
    '/models/car_sports.glb',
    '/models/car_supercar.glb',
    '/models/car_sedan.glb',
    '/models/car_muscle.glb',
    '/models/car_suv.glb',
    '/models/car_polycraft.glb',
    '/models/car_amg_gt3.glb',
    '/models/props_pack.glb',
  ];
  for (const url of urls) {
    loadGlbCached(url)?.catch(() => {});
  }
}

let softSmokeTexture: THREE.CanvasTexture | null = null;
function getSoftSmokeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (softSmokeTexture) return softSmokeTexture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.42, 'rgba(255,255,255,0.48)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  softSmokeTexture = new THREE.CanvasTexture(c);
  softSmokeTexture.needsUpdate = true;
  return softSmokeTexture;
}

function createNameTagSprite(studentName: string, carColor: string): THREE.Sprite | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = 'rgba(10, 15, 28, 0.88)';
  ctx.strokeStyle = carColor;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(6, 8, 244, 48, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(studentName.slice(0, 16), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(4.1, 1.02, 1);
  sprite.position.set(0, 3.25, 0);
  return sprite;
}

function buildFallbackWheelMesh(radius: number, width: number): THREE.Group {
  const wheel = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.84, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.9 });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  const rimGeo = new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, width * 1.03, 18);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  wheel.add(tire, rim);
  return wheel;
}

function customizeCarMaterials(
  sceneRoot: THREE.Object3D,
  carType: RacingCarType,
  carColor: string,
  usePhysicalShader: boolean,
  castShadows: boolean,
): {
  brakeMaterials: THREE.MeshStandardMaterial[];
  headlightMaterials: THREE.MeshStandardMaterial[];
  glassMaterials: Array<THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial>;
  steeringWheelMesh: THREE.Object3D | null;
  frontBumperMesh: THREE.Object3D | null;
  rearBumperMesh: THREE.Object3D | null;
  hoodMesh: THREE.Object3D | null;
  clonedMaterials: THREE.Material[];
} {
  const brakeMaterials: THREE.MeshStandardMaterial[] = [];
  const headlightMaterials: THREE.MeshStandardMaterial[] = [];
  const glassMaterials: Array<THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial> = [];
  const clonedMaterials: THREE.Material[] = [];
  let steeringWheelMesh: THREE.Object3D | null = null;
  let frontBumperMesh: THREE.Object3D | null = null;
  let rearBumperMesh: THREE.Object3D | null = null;
  let hoodMesh: THREE.Object3D | null = null;
  const paintColor = new THREE.Color(carColor || CAR_SPECS[carType].defaultColor);

  sceneRoot.traverse((child) => {
    if (child.name === 'Car_Steering_Wheel') steeringWheelMesh = child;
    if (child.name === 'Part_Bumper_Front') frontBumperMesh = child;
    if (child.name === 'Part_Bumper_Rear') rearBumperMesh = child;
    if (child.name === 'Part_Hood') hoodMesh = child;
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;

    mesh.castShadow = castShadows && !child.name.includes('Glass') && !child.name.includes('Dash');
    mesh.receiveShadow = true;

    const srcMat = mesh.material;
    const matList = Array.isArray(srcMat) ? srcMat : [srcMat];
    const nextMats = matList.map((m) => {
      if (!m) return m;
      const matName = m.name || '';
      if (matName.startsWith('Mat_CarPaint')) {
        const nextMat = usePhysicalShader
          ? new THREE.MeshPhysicalMaterial({
              name: matName,
              color: paintColor,
              metalness: 0.62,
              roughness: 0.16,
              clearcoat: 1.0,
              clearcoatRoughness: 0.05,
              envMapIntensity: 1.45,
            })
          : new THREE.MeshStandardMaterial({
              name: matName,
              color: paintColor,
              metalness: 0.58,
              roughness: 0.20,
              envMapIntensity: 1.2,
            });
        clonedMaterials.push(nextMat);
        return nextMat;
      }
      if (matName.startsWith('Mat_Glass')) {
        const gMat = usePhysicalShader
          ? new THREE.MeshPhysicalMaterial({
              name: matName,
              color: 0x0b1524,
              metalness: 0.18,
              roughness: 0.05,
              clearcoat: 1.0,
              clearcoatRoughness: 0.04,
              transparent: true,
              opacity: 0.36,
              envMapIntensity: 1.65,
              depthWrite: false,
            })
          : new THREE.MeshStandardMaterial({
              name: matName,
              color: 0x0b1524,
              metalness: 0.25,
              roughness: 0.10,
              transparent: true,
              opacity: 0.42,
              depthWrite: false,
            });
        glassMaterials.push(gMat);
        clonedMaterials.push(gMat);
        return gMat;
      }
      if (matName.startsWith('Mat_HeadlightLED')) {
        const hl = new THREE.MeshStandardMaterial({
          name: matName,
          color: 0xffffff,
          emissive: 0xe0f2fe,
          emissiveIntensity: 1.6,
          roughness: 0.1,
        });
        headlightMaterials.push(hl);
        clonedMaterials.push(hl);
        return hl;
      }
      if (matName.startsWith('Mat_TaillightLED')) {
        const tl = new THREE.MeshStandardMaterial({
          name: matName,
          color: 0x991b1b,
          emissive: 0xef4444,
          emissiveIntensity: 0.9,
          roughness: 0.14,
        });
        brakeMaterials.push(tl);
        clonedMaterials.push(tl);
        return tl;
      }
      if (matName.startsWith('Mat_CarbonTrim')) {
        const cMat = new THREE.MeshStandardMaterial({
          name: matName,
          color: 0x161920,
          metalness: 0.38,
          roughness: 0.32,
          envMapIntensity: 1.15,
        });
        clonedMaterials.push(cMat);
        return cMat;
      }
      return m;
    });
    mesh.material = Array.isArray(srcMat) ? nextMats : nextMats[0];
  });

  return {
    brakeMaterials,
    headlightMaterials,
    glassMaterials,
    steeringWheelMesh,
    frontBumperMesh,
    rearBumperMesh,
    hoodMesh,
    clonedMaterials,
  };
}

function customizeWheelInstance(
  wheelScene: THREE.Object3D,
  carType: RacingCarType,
  isLeft: boolean,
  castShadows: boolean,
): { spinGroup: THREE.Object3D; materials: THREE.Material[] } {
  const materials: THREE.Material[] = [];
  if (isLeft) {
    wheelScene.rotation.y = Math.PI;
  }

  let spinGroup: THREE.Object3D = wheelScene;
  const spokeHex =
    carType === 'sedan'
      ? 0xb48a5a // Bronze forged wheels (Ref 2)
      : carType === 'supercar'
        ? 0xd4a024 // Gold track wheels (Ref 1)
        : carType === 'muscle'
          ? 0xcbd5e1 // Machined silver
          : 0x1f242d; // Gunmetal stealth spokes (Ref 3)
  const lipHex = carType === 'sports' ? 0xdc2626 : 0xe2e8f0; // Red outer pinstripe lip on White Roadster (Ref 3)

  wheelScene.traverse((child) => {
    if (child.name === 'Wheel_SpinGroup') {
      spinGroup = child;
    }
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mat) return;
    if (mat.name === 'Mat_RimMetal') {
      const m = new THREE.MeshStandardMaterial({
        color: spokeHex,
        metalness: 0.92,
        roughness: 0.18,
        envMapIntensity: 1.4,
      });
      mesh.material = m;
      materials.push(m);
    } else if (mat.name === 'Mat_RimLip') {
      const m = new THREE.MeshStandardMaterial({
        color: lipHex,
        metalness: carType === 'sports' ? 0.65 : 0.96,
        roughness: 0.14,
        envMapIntensity: 1.5,
      });
      mesh.material = m;
      materials.push(m);
    }
  });

  return { spinGroup, materials };
}

function buildImmediateProxyChassis(
  carType: RacingCarType,
  carColor: string,
  usePhysicalShader: boolean,
): {
  group: THREE.Group;
  hlMats: THREE.MeshStandardMaterial[];
  tlMats: THREE.MeshStandardMaterial[];
  cleanup: () => void;
} {
  const spec = CAR_SPECS[carType] ?? CAR_SPECS.sports;
  const [bw, bh, bl] = spec.chassisSize;
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const bodyMat = usePhysicalShader
    ? new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(carColor || spec.defaultColor),
        metalness: 0.62,
        roughness: 0.18,
        clearcoat: 1.0,
      })
    : new THREE.MeshStandardMaterial({
        color: new THREE.Color(carColor || spec.defaultColor),
        metalness: 0.58,
        roughness: 0.22,
      });
  const bodyGeo = new RoundedBoxGeometry(bw * 0.96, bh * 0.78, bl * 0.94, 2, 0.12);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.set(0, spec.wheelRadius + bh * 0.42, 0);
  body.castShadow = true;
  group.add(body);
  disposables.push(bodyMat, bodyGeo);

  const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe0f2fe, emissiveIntensity: 1.4 });
  const tlMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 0.8 });
  const stripGeo = new RoundedBoxGeometry(bw * 0.78, 0.08, 0.08, 1, 0.02);
  const hl = new THREE.Mesh(stripGeo, hlMat);
  hl.position.set(0, spec.wheelRadius + 0.14, -bl * 0.48);
  const tl = new THREE.Mesh(stripGeo, tlMat);
  tl.position.set(0, spec.wheelRadius + 0.24, bl * 0.48);
  group.add(hl, tl);
  disposables.push(hlMat, tlMat, stripGeo);

  return {
    group,
    hlMats: [hlMat],
    tlMats: [tlMat],
    cleanup: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function buildRacingCarRig(
  carType: RacingCarType,
  carColor: string,
  playerName?: string,
  withSpotLights = false,
  usePhysicalShader = true,
  castShadows = true,
): RacingCarRig {
  const spec = CAR_SPECS[carType] ?? CAR_SPECS.sports;
  const [bw, bh, bl] = spec.chassisSize;
  let disposed = false;

  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  const bodyVisualMount = new THREE.Group();
  bodyVisualMount.scale.setScalar(CAR_WORLD_SCALE);
  chassisGroup.add(bodyVisualMount);
  root.add(chassisGroup);

  const ownedMaterials: THREE.Material[] = [];
  const brakeMaterials: THREE.MeshStandardMaterial[] = [];
  const headlightMaterials: THREE.MeshStandardMaterial[] = [];
  const headlightBeams: THREE.SpotLight[] = [];
  let hasCustomWheels = false;

  // Grounded Under-Car Contact Shadow Decal (Eliminates any floating illusion on all presets)
  if (typeof document !== 'undefined') {
    const sc = document.createElement('canvas');
    sc.width = 128;
    sc.height = 256;
    const sctx = sc.getContext('2d');
    if (sctx) {
      const grad = sctx.createRadialGradient(64, 128, 18, 64, 128, 62);
      grad.addColorStop(0, 'rgba(5, 8, 16, 0.68)');
      grad.addColorStop(0.55, 'rgba(5, 8, 16, 0.42)');
      grad.addColorStop(1, 'rgba(5, 8, 16, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 128, 256);
      const sTex = new THREE.CanvasTexture(sc);
      const sGeo = new THREE.PlaneGeometry(bw * 1.14, bl * 1.06);
      const sMat = new THREE.MeshBasicMaterial({
        map: sTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const shadowPlane = new THREE.Mesh(sGeo, sMat);
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = 0.022;
      root.add(shadowPlane);
      ownedMaterials.push(sMat);
    }
  }

  // Temporary immediate proxy while Blender .glb finishes async resolution (0ms if cached)
  const proxy = buildImmediateProxyChassis(carType, carColor, usePhysicalShader);
  bodyVisualMount.add(proxy.group);
  headlightMaterials.push(...proxy.hlMats);
  brakeMaterials.push(...proxy.tlMats);

  let steeringWheelMesh: THREE.Object3D | null = null;
  let frontBumperMesh: THREE.Object3D | null = null;
  let rearBumperMesh: THREE.Object3D | null = null;
  let hoodMesh: THREE.Object3D | null = null;
  const glassMaterials: Array<THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial> = [];
  const rigRef: Partial<RacingCarRig> = {};

  const applyCarGltf = (gltf: GLTF) => {
    if (disposed) return;
    bodyVisualMount.remove(proxy.group);
    proxy.cleanup();
    const cloned = gltf.scene.clone(true);
    // Extract embedded custom wheels (Wheel_FL/FR/RL/RR) before bodyVisualMount attaches the chassis
    const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'] as const;
    const foundWheels = wheelNames.map((n) => cloned.getObjectByName(n));
    if (foundWheels.every(Boolean)) {
      hasCustomWheels = true;
      for (let i = 0; i < 4; i += 1) {
        const w = foundWheels[i]!;
        const pivot = wheelPivots[i];
        w.parent?.remove(w);
        pivot.clear();
        const wx = w.position.x * CAR_WORLD_SCALE;
        const wy = w.position.y * CAR_WORLD_SCALE;
        const wz = w.position.z * CAR_WORLD_SCALE;
        pivot.position.set(wx, wy, wz);
        pivot.userData.baseY = wy;
        w.position.set(0, 0, 0);
        w.scale.multiplyScalar(CAR_WORLD_SCALE);
        w.userData.spinDir = 1;
        w.traverse((child) => {
          const m = child as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = castShadows;
            m.receiveShadow = true;
          }
        });
        pivot.add(w);
        wheelSpinMeshes[i] = w;
      }
    }

    const {
      brakeMaterials: bMats,
      headlightMaterials: hMats,
      glassMaterials: gMats,
      steeringWheelMesh: swMesh,
      frontBumperMesh: fbMesh,
      rearBumperMesh: rbMesh,
      hoodMesh: hdMesh,
      clonedMaterials,
    } = customizeCarMaterials(cloned, carType, carColor, usePhysicalShader, castShadows);
    ownedMaterials.push(...clonedMaterials);
    brakeMaterials.length = 0;
    headlightMaterials.length = 0;
    glassMaterials.length = 0;
    brakeMaterials.push(...bMats);
    headlightMaterials.push(...hMats);
    glassMaterials.push(...gMats);
    steeringWheelMesh = swMesh;
    frontBumperMesh = fbMesh;
    rearBumperMesh = rbMesh;
    hoodMesh = hdMesh;
    rigRef.steeringWheelMesh = swMesh;
    rigRef.frontBumperMesh = fbMesh;
    rigRef.rearBumperMesh = rbMesh;
    rigRef.hoodMesh = hdMesh;
    bodyVisualMount.add(cloned);
  };

  // Real Night / Rain Dual SpotLight Beams
  if (withSpotLights) {
    [-1, 1].forEach((side) => {
      const spot = new THREE.SpotLight(0xf8fafc, 0, 72, Math.PI / 4.4, 0.48, 1.15);
      spot.position.set(side * (bw * 0.34), spec.wheelRadius + 0.36, -bl * 0.45);
      const target = new THREE.Object3D();
      target.position.set(side * (bw * 0.20), 0.1, -bl - 28);
      chassisGroup.add(target);
      spot.target = target;
      chassisGroup.add(spot);
      headlightBeams.push(spot);
    });
  }

  // 4 Independent Suspension Wheels (Mounted cleanly on wheelPivots[0..3])
  const trackHalfX = bw * 0.46;
  const frontZ = -bl * 0.31;
  const rearZ = bl * 0.31;
  const wheelY = spec.wheelRadius;

  const corners: Array<{ x: number; z: number; isLeft: boolean }> = [
    { x: -trackHalfX, z: frontZ, isLeft: true },
    { x: trackHalfX, z: frontZ, isLeft: false },
    { x: -trackHalfX, z: rearZ, isLeft: true },
    { x: trackHalfX, z: rearZ, isLeft: false },
  ];

  const wheelPivots: THREE.Group[] = [];
  const wheelSpinMeshes: THREE.Object3D[] = [];
  const proxyWheels: THREE.Group[] = [];

  for (let i = 0; i < 4; i += 1) {
    const c = corners[i];
    const pivot = new THREE.Group();
    pivot.position.set(c.x, wheelY, c.z);
    const proxyWheel = buildFallbackWheelMesh(spec.wheelRadius, spec.wheelWidth);
    pivot.add(proxyWheel);
    root.add(pivot);
    wheelPivots.push(pivot);
    wheelSpinMeshes.push(proxyWheel);
    proxyWheels.push(proxyWheel);
  }

  // Load or synchronously apply cached car GLTF AFTER wheelPivots & wheelSpinMeshes exist
  const carGlbUrl = `/models/car_${carType}.glb`;
  const cachedCar = resolvedGltfCache.get(carGlbUrl);
  if (cachedCar) {
    applyCarGltf(cachedCar);
  } else {
    loadGlbCached(carGlbUrl)?.then(applyCarGltf).catch(() => {});
  }

  const applyWheelGltf = (gltf: GLTF) => {
    if (disposed || hasCustomWheels) return;
    const scaleY = spec.wheelRadius / 0.36;
    const scaleX = spec.wheelWidth / 0.29;
    for (let i = 0; i < 4; i += 1) {
      if (hasCustomWheels) break;
      const pivot = wheelPivots[i];
      pivot.remove(proxyWheels[i]);
      const inst = gltf.scene.clone(true);
      inst.scale.set(scaleX, scaleY, scaleY);
      const { spinGroup, materials } = customizeWheelInstance(inst, carType, corners[i].isLeft, castShadows);
      ownedMaterials.push(...materials);
      pivot.add(inst);
      wheelSpinMeshes[i] = spinGroup;
    }
  };

  const wheelUrl = '/models/wheel_performance.glb';
  const cachedWheel = resolvedGltfCache.get(wheelUrl);
  if (cachedWheel) {
    applyWheelGltf(cachedWheel);
  } else {
    loadGlbCached(wheelUrl)?.then(applyWheelGltf).catch(() => {});
  }

  // Hood Engine Smoke Particles (Breakdown State)
  const smokeCount = 30;
  const smokePositions = new Float32Array(smokeCount * 3);
  for (let i = 0; i < smokeCount; i += 1) {
    smokePositions[i * 3] = (Math.random() - 0.5) * 0.55;
    smokePositions[i * 3 + 1] = 0.8 + Math.random() * 1.4;
    smokePositions[i * 3 + 2] = -bl * 0.32 + (Math.random() - 0.5) * 0.45;
  }
  const smokeTex = getSoftSmokeTexture();
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePositions, 3));
  const smokeMat = new THREE.PointsMaterial({
    color: 0x475569,
    map: smokeTex ?? undefined,
    size: 0.92,
    alphaTest: 0.01,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const smokeParticles = new THREE.Points(smokeGeo, smokeMat);
  smokeParticles.visible = false;
  root.add(smokeParticles);

  // Rear Tire Drift Smoke Particles (Active during Drift / Slip)
  const driftCount = 24;
  const driftSmokePositions = new Float32Array(driftCount * 3);
  for (let i = 0; i < driftCount; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    driftSmokePositions[i * 3] = side * trackHalfX + (Math.random() - 0.5) * 0.3;
    driftSmokePositions[i * 3 + 1] = 0.15 + Math.random() * 0.55;
    driftSmokePositions[i * 3 + 2] = rearZ + Math.random() * 1.2;
  }
  const driftGeo = new THREE.BufferGeometry();
  driftGeo.setAttribute('position', new THREE.BufferAttribute(driftSmokePositions, 3));
  const driftMat = new THREE.PointsMaterial({
    color: 0xe2e8f0,
    map: smokeTex ?? undefined,
    size: 0.78,
    alphaTest: 0.01,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const driftSmokeParticles = new THREE.Points(driftGeo, driftMat);
  driftSmokeParticles.visible = false;
  root.add(driftSmokeParticles);

  // Rain Tire Water Spray Mist (Behind Rear Wheels during Rain)
  const sprayCount = 22;
  const sprayPositions = new Float32Array(sprayCount * 3);
  for (let i = 0; i < sprayCount; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    sprayPositions[i * 3] = side * trackHalfX;
    sprayPositions[i * 3 + 1] = 0.14 + Math.random() * 0.45;
    sprayPositions[i * 3 + 2] = rearZ + 0.4 + Math.random() * 1.4;
  }
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPositions, 3));
  const sprayMat = new THREE.PointsMaterial({
    color: 0xcbd5e1,
    map: smokeTex ?? undefined,
    size: 0.65,
    alphaTest: 0.01,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const sprayParticles = new THREE.Points(sprayGeo, sprayMat);
  sprayParticles.visible = false;
  root.add(sprayParticles);

  // Collision Metal Impact Sparks
  const sparkCount = 16;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkMat = new THREE.PointsMaterial({
    color: 0xfdba74,
    size: 0.16,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const sparkParticles = new THREE.Points(sparkGeo, sparkMat);
  sparkParticles.visible = false;
  root.add(sparkParticles);

  // 3D Repair Bay Diagnostic Target Rings
  const beaconGeo = new THREE.TorusGeometry(0.16, 0.024, 8, 28);
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xfca5a5,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
    roughness: 0.25,
    metalness: 0.1,
  });
  const createBeacon = (x: number, y: number, z: number, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(beaconGeo, beaconMat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    m.visible = false;
    root.add(m);
    return m;
  };
  const damageBeacons = {
    tire: createBeacon(-trackHalfX - 0.22, spec.wheelRadius, frontZ, 0, Math.PI * 0.5),
    engine: createBeacon(0, spec.wheelRadius + bh * 0.76, -bl * 0.29, Math.PI * 0.5, 0),
    suspension: createBeacon(trackHalfX + 0.22, spec.wheelRadius + 0.12, rearZ, 0, Math.PI * 0.5),
  };

  const nameSprite = playerName ? createNameTagSprite(playerName, carColor || spec.defaultColor) : null;
  if (nameSprite) root.add(nameSprite);

  const finalRig: RacingCarRig = {
    root,
    chassisGroup,
    bodyVisualMount,
    steeringWheelMesh,
    frontBumperMesh,
    rearBumperMesh,
    hoodMesh,
    glassMaterials,
    wheelPivots: wheelPivots as [THREE.Group, THREE.Group, THREE.Group, THREE.Group],
    wheelPivotFL: wheelPivots[0],
    wheelPivotFR: wheelPivots[1],
    wheelSpinMeshes,
    brakeMaterials,
    headlightMaterials,
    headlightBeams,
    smokeParticles,
    smokePositions,
    smokePhase: 0,
    driftSmokeParticles,
    driftSmokePositions,
    driftSmokePhase: 0,
    sprayParticles,
    sprayPositions,
    sparkParticles,
    sparkPositions,
    damageBeacons,
    nameSprite,
    dispose: () => {
      disposed = true;
      proxy.cleanup();
      smokeGeo.dispose();
      smokeMat.dispose();
      driftGeo.dispose();
      driftMat.dispose();
      sprayGeo.dispose();
      sprayMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      beaconGeo.dispose();
      beaconMat.dispose();
      for (const m of ownedMaterials) m.dispose();
    },
  };
  Object.assign(rigRef, finalRig);
  return finalRig;
}

export function updateCarRigVisuals(
  rig: RacingCarRig,
  dt: number,
  params: {
    speedKmh: number;
    steeringAngle: number;
    isBraking: boolean;
    isDamaged: boolean;
    nightFactor: number;
    isDrifting?: boolean;
    isRain?: boolean;
    frontDamage?: number;
    rearDamage?: number;
    collisionDamage?: number;
    sparkIntensity?: number;
    pitchRad?: number;
    rollRad?: number;
    chassisBounceY?: number;
    wheelOffsetsY?: [number, number, number, number];
    wheelBaseRadius?: number;
    repairProgress?: { tire: boolean; engine: boolean; suspension: boolean };
  },
) {
  // 1. Front Wheel Steering + Cockpit Steering Wheel Sync
  rig.wheelPivotFL.rotation.y = params.steeringAngle;
  rig.wheelPivotFR.rotation.y = params.steeringAngle;
  if (rig.steeringWheelMesh) {
    rig.steeringWheelMesh.rotation.z = params.steeringAngle * 2.2;
  }

  // 2. Spin Wheels + Brake Rotors Proportional to Linear Speed
  const r = params.wheelBaseRadius ?? 0.36;
  const speedMetersPerSec = params.speedKmh / 3.6;
  const spinDelta = -(speedMetersPerSec * dt) / r;
  for (let i = 0; i < rig.wheelSpinMeshes.length; i += 1) {
    const w = rig.wheelSpinMeshes[i];
    const dir = (w.userData?.spinDir as number | undefined) ?? (i % 2 === 0 ? -1 : 1);
    w.rotation.x += spinDelta * dir;
  }

  // 3. Keep 4 Tires Planted Flush on Ground Plane (No Road-Tire Air Gap)
  if (params.wheelOffsetsY) {
    for (let i = 0; i < 4; i += 1) {
      const baseY = (rig.wheelPivots[i].userData.baseY as number | undefined) ?? r;
      const targetY = baseY - 0.015 + Math.min(0, params.wheelOffsetsY[i] * 0.25);
      rig.wheelPivots[i].position.y = THREE.MathUtils.lerp(
        rig.wheelPivots[i].position.y,
        targetY,
        Math.min(1, dt * 22),
      );
    }
  }

  // 4. Headlights & Dynamic Brake Lights
  const brakeIntensity = params.isBraking ? 4.2 : 0.75 + params.nightFactor * 0.6;
  for (const mat of rig.brakeMaterials) {
    mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, brakeIntensity, Math.min(1, dt * 15));
  }
  const fDmg = Math.max(0, Math.min(1, params.frontDamage ?? 0));
  const rDmg = Math.max(0, Math.min(1, params.rearDamage ?? 0));
  const totalDmg = Math.max(0, Math.min(1, (params.collisionDamage ?? 0) / 100));

  const hlFlicker = fDmg > 0.65 && Math.sin(performance.now() * 0.025) > 0.2 ? 0.3 : 1.0;
  const hlGlow = (1.2 + params.nightFactor * 3.4) * Math.max(0.35, 1 - fDmg * 0.55) * hlFlicker;
  for (const mat of rig.headlightMaterials) {
    mat.emissiveIntensity = hlGlow;
  }
  for (const beam of rig.headlightBeams) {
    beam.intensity = params.isDamaged ? 0 : params.nightFactor * 54 * Math.max(0.25, 1 - fDmg * 0.65) * hlFlicker;
  }

  // Impact-severity structural bumper, hood & glass scuff deformation (isolated from educational breakdown)
  if (rig.frontBumperMesh) {
    rig.frontBumperMesh.position.set(fDmg * 0.02, -fDmg * 0.02, fDmg * 0.075);
    rig.frontBumperMesh.rotation.set(fDmg * 0.13, 0, fDmg * 0.055);
  }
  if (rig.rearBumperMesh) {
    rig.rearBumperMesh.position.set(-rDmg * 0.02, -rDmg * 0.015, -rDmg * 0.065);
    rig.rearBumperMesh.rotation.set(-rDmg * 0.11, 0, -rDmg * 0.045);
  }
  if (rig.hoodMesh) {
    rig.hoodMesh.position.set(0, fDmg * 0.045, fDmg * 0.02);
    rig.hoodMesh.rotation.set(-fDmg * 0.095, 0, fDmg * 0.028);
  }
  for (const gMat of rig.glassMaterials) {
    gMat.roughness = 0.05 + totalDmg * 0.24;
  }

  // 5. Breakdown Damage & Dynamic Weight-Transfer Chassis Pitch / Roll
  const tireFixed = params.repairProgress?.tire ?? !params.isDamaged;
  const engineFixed = params.repairProgress?.engine ?? !params.isDamaged;
  const suspFixed = params.repairProgress?.suspension ?? !params.isDamaged;

  rig.wheelPivotFL.rotation.z = tireFixed ? 0 : -0.34;
  rig.chassisGroup.position.y = suspFixed
    ? (params.isDamaged ? 0 : (params.chassisBounceY ?? 0) + Math.sin(performance.now() * 0.032) * 0.0022)
    : -0.11;

  const targetRoll = suspFixed ? (params.rollRad ?? -params.steeringAngle * 0.065) : -0.045;
  const targetPitch = suspFixed ? (params.pitchRad ?? 0) : -0.02;
  rig.chassisGroup.rotation.z = THREE.MathUtils.lerp(rig.chassisGroup.rotation.z, targetRoll, Math.min(1, dt * 10));
  rig.chassisGroup.rotation.x = THREE.MathUtils.lerp(rig.chassisGroup.rotation.x, targetPitch, Math.min(1, dt * 10));

  rig.damageBeacons.tire.visible = params.isDamaged && !tireFixed;
  rig.damageBeacons.engine.visible = params.isDamaged && !engineFixed;
  rig.damageBeacons.suspension.visible = params.isDamaged && !suspFixed;
  if (params.isDamaged) {
    const pulse = 1 + Math.sin(performance.now() * 0.007) * 0.16;
    rig.damageBeacons.tire.scale.setScalar(pulse);
    rig.damageBeacons.engine.scale.setScalar(pulse);
    rig.damageBeacons.suspension.scale.setScalar(pulse);
  }

  // 6. Breakdown Hood Smoke
  if (params.isDamaged && !engineFixed) {
    rig.smokeParticles.visible = true;
    rig.smokePhase += dt;
    const pos = rig.smokePositions;
    for (let i = 0; i < pos.length / 3; i += 1) {
      pos[i * 3 + 1] += dt * 1.6;
      pos[i * 3] += Math.sin(rig.smokePhase * 3.2 + i) * dt * 0.28;
      if (pos[i * 3 + 1] > 2.9) {
        pos[i * 3] = (Math.random() - 0.5) * 0.45;
        pos[i * 3 + 1] = 0.8;
      }
    }
    rig.smokeParticles.geometry.attributes.position.needsUpdate = true;
  } else {
    rig.smokeParticles.visible = false;
  }

  // 7. Rear Tire Drift Smoke
  if (params.isDrifting && !params.isDamaged && Math.abs(params.speedKmh) > 16) {
    rig.driftSmokeParticles.visible = true;
    rig.driftSmokePhase += dt;
    const pos = rig.driftSmokePositions;
    for (let i = 0; i < pos.length / 3; i += 1) {
      pos[i * 3 + 1] += dt * 1.55;
      pos[i * 3 + 2] += dt * 2.6;
      if (pos[i * 3 + 1] > 1.32) {
        const side = i % 2 === 0 ? -1 : 1;
        pos[i * 3] = side * 1.15 + (Math.random() - 0.5) * 0.28;
        pos[i * 3 + 1] = 0.14;
        pos[i * 3 + 2] = 1.75 + Math.random() * 0.35;
      }
    }
    rig.driftSmokeParticles.geometry.attributes.position.needsUpdate = true;
  } else {
    rig.driftSmokeParticles.visible = false;
  }

  // 8. Rain Tire Water Spray Mist
  if (params.isRain && !params.isDamaged && Math.abs(params.speedKmh) > 22) {
    rig.sprayParticles.visible = true;
    const sp = rig.sprayPositions;
    for (let i = 0; i < sp.length / 3; i += 1) {
      sp[i * 3 + 1] += dt * 1.2;
      sp[i * 3 + 2] += dt * (3.2 + Math.abs(params.speedKmh) * 0.03);
      if (sp[i * 3 + 1] > 0.95 || sp[i * 3 + 2] > 3.6) {
        const side = i % 2 === 0 ? -1 : 1;
        sp[i * 3] = side * 1.12 + (Math.random() - 0.5) * 0.22;
        sp[i * 3 + 1] = 0.12;
        sp[i * 3 + 2] = 1.82 + Math.random() * 0.3;
      }
    }
    rig.sprayParticles.geometry.attributes.position.needsUpdate = true;
  } else {
    rig.sprayParticles.visible = false;
  }

  // 9. Collision Impact Metallic Sparks
  if ((params.sparkIntensity ?? 0) > 0.04) {
    rig.sparkParticles.visible = true;
    const spk = rig.sparkPositions;
    for (let i = 0; i < spk.length / 3; i += 1) {
      spk[i * 3] = (Math.random() - 0.5) * 1.8;
      spk[i * 3 + 1] = 0.22 + Math.random() * 0.65;
      spk[i * 3 + 2] = (Math.random() - 0.5) * 3.8;
    }
    rig.sparkParticles.geometry.attributes.position.needsUpdate = true;
  } else {
    rig.sparkParticles.visible = false;
  }
}
