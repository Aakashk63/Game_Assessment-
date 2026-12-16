import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  ENDPOINT_POSITION,
  ENDPOINT_TRIGGER_RADIUS,
  GRAPHICS_PRESETS,
  WORLD_HALF_EXTENT,
  getLondonDynamicPropSpawns,
  normalizeWeatherMode,
  registerLondonRoadPoints,
  type RacingGraphicsPreset,
  type RacingWeatherMode,
} from '../engine/racingEngine';
import { loadGlbCached } from './racingCarMesh';

export interface CityCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height?: number;
  baseY?: number;
  isRiver?: boolean;
  label?: string;
}

export interface LondonPhysicsData {
  version: number;
  shift: [number, number];
  hfMinX: number;
  hfMaxZ: number;
  hfStep: number;
  nx: number;
  nz: number;
  heights: number[][];
  colliders: Array<[number, number, number, number, number, number]>;
  roadPts: Array<[number, number]>;
  riverPts: Array<[number, number]>;
}

let physicsDataPromise: Promise<LondonPhysicsData | null> | null = null;
let resolvedPhysicsData: LondonPhysicsData | null = null;

export function getCachedLondonPhysicsData(): LondonPhysicsData | null {
  return resolvedPhysicsData;
}

export function loadLondonPhysicsData(): Promise<LondonPhysicsData | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }
  if (resolvedPhysicsData) return Promise.resolve(resolvedPhysicsData);
  if (!physicsDataPromise) {
    physicsDataPromise = fetch('/models/london_physics.json')
      .then((res) => (res.ok ? (res.json() as Promise<LondonPhysicsData>) : null))
      .then((data) => {
        if (data && Array.isArray(data.heights) && Array.isArray(data.colliders)) {
          resolvedPhysicsData = data;
          if (Array.isArray(data.roadPts)) {
            registerLondonRoadPoints(data.roadPts);
          }
          return data;
        }
        return null;
      })
      .catch(() => null);
  }
  return physicsDataPromise;
}

export function sampleLondonGroundHeight(data: LondonPhysicsData | null, x: number, z: number): number {
  if (!data || !data.heights.length) return 0;
  const fx = THREE.MathUtils.clamp((x - data.hfMinX) / data.hfStep, 0, data.nx - 1.001);
  const fz = THREE.MathUtils.clamp((data.hfMaxZ - z) / data.hfStep, 0, data.nz - 1.001);
  const xi = Math.floor(fx);
  const zi = Math.floor(fz);
  const tx = fx - xi;
  const tz = fz - zi;
  const h00 = data.heights[xi]?.[zi] ?? 0;
  const h10 = data.heights[xi + 1]?.[zi] ?? h00;
  const h01 = data.heights[xi]?.[zi + 1] ?? h00;
  const h11 = data.heights[xi + 1]?.[zi + 1] ?? h00;
  const top = h00 * (1 - tx) + h10 * tx;
  const bot = h01 * (1 - tx) + h11 * tx;
  return top * (1 - tz) + bot * tz;
}

export interface OpenWorldEnvironmentController {
  colliders: CityCollider[];
  dynamicPropVisuals: Map<number, THREE.Object3D>;
  physicsReadyPromise: Promise<LondonPhysicsData | null>;
  getGroundHeightAt: (x: number, z: number) => number;
  emitSkidMark: (x: number, z: number, rotY: number) => void;
  updateDynamicPropTransform: (
    id: number,
    x: number,
    y: number,
    z: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
  ) => void;
  applyQualitySettings: (nextPreset: RacingGraphicsPreset, enableShadows: boolean) => void;
  update: (
    dt: number,
    cycleElapsedSec: number,
    isRain: boolean,
    focusPos: THREE.Vector3,
    weatherMode?: RacingWeatherMode,
    camera?: THREE.Camera,
  ) => number;
  dispose: () => void;
}

function createSkyEnvironmentTexture(
  zenith: string,
  horizon: string,
  sunGlow: string,
  groundBounce: string,
  withCityLights = false,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, zenith);
  grad.addColorStop(0.46, horizon);
  grad.addColorStop(0.52, sunGlow);
  grad.addColorStop(0.56, groundBounce);
  grad.addColorStop(1.0, '#090d14');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  const sunRad = ctx.createRadialGradient(180, 96, 4, 180, 96, 92);
  sunRad.addColorStop(0, 'rgba(255, 252, 235, 0.96)');
  sunRad.addColorStop(0.35, 'rgba(253, 224, 175, 0.44)');
  sunRad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sunRad;
  ctx.fillRect(0, 0, 512, 256);

  if (withCityLights) {
    const cols = ['rgba(251,191,36,0.86)', 'rgba(56,189,248,0.82)', 'rgba(248,250,252,0.78)', 'rgba(244,114,182,0.72)'];
    for (let i = 0; i < 120; i += 1) {
      const bx = (i * 41) % 512;
      const by = 114 + (i % 18);
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(bx, by, 3 + (i % 5), 4 + (i % 11));
    }
  } else if (zenith === '#020617') {
    const hGlow = ctx.createLinearGradient(0, 102, 0, 138);
    hGlow.addColorStop(0, 'rgba(30, 58, 138, 0)');
    hGlow.addColorStop(0.55, 'rgba(251, 191, 36, 0.14)');
    hGlow.addColorStop(1, 'rgba(15, 23, 42, 0.45)');
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, 102, 512, 36);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    for (let s = 0; s < 55; s += 1) {
      ctx.fillRect((s * 73 + 19) % 512, (s * 29 + 7) % 98, 1, 1);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSignCanvas(text: string, bg: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkidTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(12, 12, 16, 0)');
  g.addColorStop(0.2, 'rgba(12, 12, 16, 0.78)');
  g.addColorStop(0.8, 'rgba(12, 12, 16, 0.78)');
  g.addColorStop(1, 'rgba(12, 12, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function extractGltfMeshParts(gltf: GLTF, objName: string): THREE.Mesh[] {
  gltf.scene.updateMatrixWorld(true);
  const node = gltf.scene.getObjectByName(objName);
  if (!node) return [];
  const parts: THREE.Mesh[] = [];
  node.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      parts.push(child as THREE.Mesh);
    }
  });
  return parts;
}

export function buildOpenWorldCity(
  scene: THREE.Scene,
  options: {
    renderer?: THREE.WebGLRenderer;
    graphicsPreset?: RacingGraphicsPreset;
    highQuality?: boolean;
  } = {},
): OpenWorldEnvironmentController {
  let currentPresetKey: RacingGraphicsPreset =
    options.graphicsPreset ?? (options.highQuality === false ? 'low' : 'high');
  let preset = GRAPHICS_PRESETS[currentPresetKey];
  let shadowsEnabled = preset.shadows;
  let disposed = false;

  const colliders: CityCollider[] = [];
  const dynamicPropVisuals = new Map<number, THREE.Object3D>();
  const instancedPropRefs = new Map<number, Array<{ mesh: THREE.InstancedMesh; slot: number }>>();
  const instancedPropMeshes: THREE.InstancedMesh[] = [];
  const cityChunks: Array<{
    mesh: THREE.Mesh;
    box: THREE.Box3;
    isRoadOrWater: boolean;
    canCastShadow: boolean;
  }> = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const clonedMaterialsToDispose: THREE.Material[] = [];
  const roadMaterials: THREE.MeshStandardMaterial[] = [];
  const roadMeshes: THREE.Mesh[] = [];
  const roadRaycaster = new THREE.Raycaster();
  const rayOriginTmp = new THREE.Vector3();
  const rayDownDir = new THREE.Vector3(0, -1, 0);
  const groundHeightCache = new Map<string, number>();
  const roadMatDefaults = new Map<THREE.MeshStandardMaterial, { roughness: number; metalness: number; env: number }>();

  let londonPhysData: LondonPhysicsData | null = resolvedPhysicsData;
  let londonRoot: THREE.Object3D | null = null;
  let wetRoadState = false;

  // 1. Dynamic Environment Probes (PMREM) + Atmospheric Horizon Fog + Sky Dome
  let pmremGen: THREE.PMREMGenerator | null = null;
  let dayEnvRT: THREE.WebGLRenderTarget | null = null;
  let sunsetEnvRT: THREE.WebGLRenderTarget | null = null;
  let nightEnvRT: THREE.WebGLRenderTarget | null = null;
  let currentEnvRegime: 'day' | 'sunset' | 'night' | null = null;

  const daySkyTex = createSkyEnvironmentTexture('#2563eb', '#93c5fd', '#fef3c7', '#334155', false);
  const sunsetDomeTex = createSkyEnvironmentTexture('#312e81', '#ea580c', '#fde047', '#1e293b', false);
  const nightDomeTex = createSkyEnvironmentTexture('#020617', '#0f172a', '#1e1b4b', '#070a14', false);
  const sunsetSkyTex = createSkyEnvironmentTexture('#312e81', '#ea580c', '#fde047', '#1e293b', true);
  const nightSkyTex = createSkyEnvironmentTexture('#020617', '#0f172a', '#1e1b4b', '#070a14', true);
  if (daySkyTex) disposables.push(daySkyTex);
  if (sunsetDomeTex) disposables.push(sunsetDomeTex);
  if (nightDomeTex) disposables.push(nightDomeTex);
  if (sunsetSkyTex) disposables.push(sunsetSkyTex);
  if (nightSkyTex) disposables.push(nightSkyTex);

  if (options.renderer && preset.envReflections) {
    pmremGen = new THREE.PMREMGenerator(options.renderer);
    pmremGen.compileEquirectangularShader();
    if (daySkyTex) {
      dayEnvRT = pmremGen.fromEquirectangular(daySkyTex);
      scene.environment = dayEnvRT.texture;
      currentEnvRegime = 'day';
    }
  }

  const skyRadius = Math.max(320, Math.min(620, preset.maxDrawDist * 0.72));
  const skyGeo = new THREE.SphereGeometry(skyRadius, 32, 18);
  const skyMat = new THREE.MeshBasicMaterial({
    map: daySkyTex ?? undefined,
    color: 0xffffff,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  scene.add(skyDome);
  disposables.push(skyGeo, skyMat);

  scene.background = new THREE.Color(0x60a5fa);
  scene.fog = new THREE.FogExp2(0x93c5fd, 0.00095);

  // 2. Sunlight + London Urban Fill Hemisphere Lighting
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.35);
  sunLight.position.set(-340, 240, -280);
  sunLight.castShadow = preset.shadows;
  if (preset.shadows) {
    sunLight.shadow.mapSize.width = preset.shadowMapSize;
    sunLight.shadow.mapSize.height = preset.shadowMapSize;
    sunLight.shadow.camera.near = 25;
    sunLight.shadow.camera.far = 750;
    const d = currentPresetKey === 'ultra' ? 210 : 165;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.00045;
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Deep below-riverbase safety plate only while GLB streams in (never z-fights with -18m Thames)
  const abyssGeo = new THREE.PlaneGeometry(WORLD_HALF_EXTENT * 2.8, WORLD_HALF_EXTENT * 2.8);
  const abyssMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.95 });
  const abyssPlane = new THREE.Mesh(abyssGeo, abyssMat);
  abyssPlane.rotation.x = -Math.PI / 2;
  abyssPlane.position.y = -24;
  scene.add(abyssPlane);
  disposables.push(abyssGeo, abyssMat);

  // 3. Load Baked London Physics Heightfield + Tight Wall Colliders
  const physicsReadyPromise = loadLondonPhysicsData().then((data) => {
    if (disposed || !data) return null;
    londonPhysData = data;
    for (const [minX, maxX, minZ, maxZ, baseY, riverFlag] of data.colliders) {
      colliders.push({
        minX,
        maxX,
        minZ,
        maxZ,
        baseY,
        height: riverFlag === 1 ? baseY + 6 : baseY + 12,
        isRiver: riverFlag === 1,
        label: riverFlag === 1 ? 'Thames Water Edge' : 'London Structure',
      });
    }
    const wallLimit = WORLD_HALF_EXTENT + 10;
    colliders.push(
      { minX: -wallLimit - 12, maxX: -wallLimit, minZ: -wallLimit, maxZ: wallLimit, baseY: -5, height: 28, label: 'West Boundary' },
      { minX: wallLimit, maxX: wallLimit + 12, minZ: -wallLimit, maxZ: wallLimit, baseY: -5, height: 28, label: 'East Boundary' },
      { minX: -wallLimit, maxX: wallLimit, minZ: -wallLimit - 12, maxZ: -wallLimit, baseY: -5, height: 28, label: 'North Boundary' },
      { minX: -wallLimit, maxX: wallLimit, minZ: wallLimit, maxZ: wallLimit + 12, baseY: -5, height: 28, label: 'South Boundary' },
    );

    // Re-ground dynamic props accurately onto London road/plaza height
    for (const sp of getLondonDynamicPropSpawns()) {
      const gy = sampleLondonGroundHeight(data, sp.x, sp.z);
      const vis = dynamicPropVisuals.get(sp.id);
      if (vis) {
        vis.position.y = gy + sp.halfExtents[1] + 0.02;
      }
      const refs = instancedPropRefs.get(sp.id);
      if (refs && refs.length > 0) {
        const mtx = new THREE.Matrix4().compose(
          new THREE.Vector3(sp.x, gy + sp.halfExtents[1] + 0.02, sp.z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, sp.rotY, 0)),
          new THREE.Vector3(1, 1, 1),
        );
        for (const r of refs) {
          r.mesh.setMatrixAt(r.slot, mtx);
          r.mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
    return data;
  });

  // 4. Mount Optimized Draco Open-World London 3D City (.glb)
  const ROAD_MAT_PREFIXES = ['mat384', 'mat373_1', 'mat373', 'mat35_38'];
  const WATER_MAT_PREFIXES = ['mat7'];
  const WATER_OBJ_NAMES = new Set(['Object_37']);
  const ROAD_OBJ_NAMES = new Set(['Object_94', 'Object_115', 'Object_108', 'Object_79', 'Object_81', 'Object_139', 'Object_96', 'Object_80']);

  const londonLoad = loadGlbCached('/models/london_open_world.glb');
  if (londonLoad) {
    londonLoad
      .then((gltf) => {
        if (disposed) return;
        const root = gltf.scene.clone(true);
        const clonedMatMap = new Map<THREE.Material, THREE.Material>();

        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          const isWaterObj = WATER_OBJ_NAMES.has(mesh.name);
          const isRoadObj = ROAD_OBJ_NAMES.has(mesh.name);
          mesh.receiveShadow = true;
          if (isRoadObj) {
            roadMeshes.push(mesh);
          }

          // Cast shadows cleanly only for vertical structures & landmarks (skipping flat road asphalt/water)
          if (preset.shadows && !isWaterObj && !isRoadObj) {
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            const bb = mesh.geometry.boundingBox;
            if (bb && bb.max.y - bb.min.y > 2.4) {
              mesh.castShadow = true;
            }
          }

          const wrapMaterial = (srcMat: THREE.Material): THREE.Material => {
            const existing = clonedMatMap.get(srcMat);
            if (existing) return existing;

            const stdSrc = srcMat as THREE.MeshStandardMaterial;
            const mName = stdSrc.name || '';
            const isRoadMat = isRoadObj || ROAD_MAT_PREFIXES.some((p) => mName.startsWith(p));
            const isWaterMat = isWaterObj || WATER_MAT_PREFIXES.some((p) => mName === p);

            // Configure static alpha cutout once in-place without cloning 100 shader permutations
            if (stdSrc.isMeshStandardMaterial) {
              if (stdSrc.transparent && stdSrc.opacity >= 0.94 && !isWaterMat) {
                stdSrc.transparent = false;
                stdSrc.alphaTest = 0.36;
                stdSrc.side = THREE.DoubleSide;
              }
              if (isWaterMat) {
                stdSrc.roughness = 0.09;
                stdSrc.metalness = 0.56;
                stdSrc.envMapIntensity = 1.75;
              }
            }

            if (!isRoadMat) {
              clonedMatMap.set(srcMat, srcMat);
              return srcMat;
            }

            const cloned = srcMat.clone();
            clonedMatMap.set(srcMat, cloned);
            clonedMaterialsToDispose.push(cloned);

            if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const std = cloned as THREE.MeshStandardMaterial;
              const defR = Math.max(0.76, std.roughness || 0.85);
              const defM = Math.min(0.14, std.metalness || 0.08);
              std.roughness = defR;
              std.metalness = defM;
              std.envMapIntensity = 0.85;
              std.needsUpdate = true;
              roadMaterials.push(std);
              roadMatDefaults.set(std, { roughness: defR, metalness: defM, env: 0.85 });
            }
            return cloned;
          };

          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map(wrapMaterial);
          } else if (mesh.material) {
            mesh.material = wrapMaterial(mesh.material);
          }
        });

        londonRoot = root;
        root.updateMatrixWorld(true);
        groundHeightCache.clear();
        cityChunks.length = 0;
        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          const box = mesh.geometry.boundingBox
            ? mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
            : new THREE.Box3();
          const isRoadOrWater =
            ROAD_OBJ_NAMES.has(mesh.name) || WATER_OBJ_NAMES.has(mesh.name);
          cityChunks.push({
            mesh,
            box,
            isRoadOrWater,
            canCastShadow: mesh.castShadow,
          });
        });
        scene.add(root);
      })
      .catch(() => {});
  }

  // 5. Tire Drift Skidmarks Instanced Pool (Terrain-Conforming Y)
  const MAX_SKIDS = preset.tireEffects ? 420 : 0;
  const skidTex = MAX_SKIDS > 0 ? createSkidTexture() : null;
  const skidGeo = new THREE.PlaneGeometry(0.46, 1.35);
  const skidMat = new THREE.MeshBasicMaterial({
    map: skidTex ?? undefined,
    color: 0x090b10,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  let skidMesh: THREE.InstancedMesh | null = null;
  let skidCursor = 0;
  if (MAX_SKIDS > 0) {
    skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
    skidMesh.frustumCulled = false;
    const hideMtx = new THREE.Matrix4().makeTranslation(0, -100, 0);
    for (let i = 0; i < MAX_SKIDS; i += 1) {
      skidMesh.setMatrixAt(i, hideMtx);
    }
    skidMesh.instanceMatrix.needsUpdate = true;
    scene.add(skidMesh);
  }
  disposables.push(skidGeo, skidMat);
  if (skidTex) disposables.push(skidTex);

  // 6. Mount Dynamic Physics Street Props (Traffic Cones, Barriers, Trash Bins, Signs) on London West Ave & Bridges
  const dynKindMap: Record<string, string> = {
    traffic_cone: 'Dyn_TrafficCone',
    water_barrier: 'Dyn_WaterBarrier',
    trash_bin: 'Dyn_TrashBin',
    street_sign: 'Dyn_StreetSign',
  };
  loadGlbCached('/models/props_pack.glb')
    ?.then((gltf) => {
      if (disposed) return;
      const dynPrototypes = new Map<string, Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>>();
      for (const objName of Object.values(dynKindMap)) {
        const srcMeshes = extractGltfMeshParts(gltf, objName);
        const parentGroup = gltf.scene.getObjectByName(objName);
        const parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> = [];
        for (const src of srcMeshes) {
          const baseMat = (Array.isArray(src.material) ? src.material[0] : src.material) as THREE.MeshStandardMaterial;
          if (!baseMat) continue;
          const geom = src.geometry.clone();
          if (parentGroup && src !== parentGroup) {
            src.updateMatrixWorld(true);
            parentGroup.updateMatrixWorld(true);
            const relMat = new THREE.Matrix4()
              .copy(parentGroup.matrixWorld)
              .invert()
              .multiply(src.matrixWorld);
            geom.applyMatrix4(relMat);
          }
          disposables.push(geom);
          parts.push({ geometry: geom, material: baseMat });
        }
        dynPrototypes.set(objName, parts);
      }

      const allSpawns = getLondonDynamicPropSpawns();
      const byKind = new Map<string, typeof allSpawns>();
      for (const sp of allSpawns) {
        const arr = byKind.get(sp.kind) || [];
        arr.push(sp);
        byKind.set(sp.kind, arr);
      }

      const propMtx = new THREE.Matrix4();
      const propPos = new THREE.Vector3();
      const propQuat = new THREE.Quaternion();
      const propEuler = new THREE.Euler();
      const propScale = new THREE.Vector3(1, 1, 1);

      for (const [kind, spawns] of byKind.entries()) {
        const objName = dynKindMap[kind];
        const parts = dynPrototypes.get(objName);
        if (!parts || parts.length === 0 || spawns.length === 0) continue;
        for (const p of parts) {
          const imesh = new THREE.InstancedMesh(p.geometry, p.material, spawns.length);
          imesh.castShadow = shadowsEnabled;
          imesh.receiveShadow = true;
          imesh.frustumCulled = false;
          for (let slot = 0; slot < spawns.length; slot += 1) {
            const sp = spawns[slot];
            const gy = sampleLondonGroundHeight(londonPhysData, sp.x, sp.z);
            propPos.set(sp.x, gy + sp.halfExtents[1] + 0.02, sp.z);
            propEuler.set(0, sp.rotY, 0);
            propQuat.setFromEuler(propEuler);
            propMtx.compose(propPos, propQuat, propScale);
            imesh.setMatrixAt(slot, propMtx);
            const list = instancedPropRefs.get(sp.id) || [];
            list.push({ mesh: imesh, slot });
            instancedPropRefs.set(sp.id, list);
          }
          imesh.instanceMatrix.needsUpdate = true;
          scene.add(imesh);
          instancedPropMeshes.push(imesh);
        }
      }
    })
    .catch(() => {});

  // 7. Grand London Finish Plaza Endpoint (Giant Roundabout Entry)
  const endpointGroup = new THREE.Group();
  endpointGroup.position.set(ENDPOINT_POSITION.x, ENDPOINT_POSITION.y, ENDPOINT_POSITION.z);
  scene.add(endpointGroup);

  const ringGeo = new THREE.RingGeometry(ENDPOINT_TRIGGER_RADIUS - 1.8, ENDPOINT_TRIGGER_RADIUS, 48);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x06b6d4,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const finishRing = new THREE.Mesh(ringGeo, ringMat);
  finishRing.rotation.x = -Math.PI / 2;
  finishRing.position.y = 0.08;
  endpointGroup.add(finishRing);

  const archMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.18 });
  const pillarGeo = new THREE.BoxGeometry(1.8, 12, 1.8);
  const pillarL = new THREE.Mesh(pillarGeo, archMat);
  pillarL.position.set(-14, 6, 0);
  const pillarR = pillarL.clone();
  pillarR.position.set(14, 6, 0);
  const bannerTex = createSignCanvas('LONDON FINISH PLAZA · APEX GT', '#0c4a6e');
  const crossbarGeo = new THREE.BoxGeometry(30, 3.2, 2.2);
  const crossbar = new THREE.Mesh(
    crossbarGeo,
    bannerTex ? new THREE.MeshBasicMaterial({ map: bannerTex }) : archMat,
  );
  crossbar.position.set(0, 12.2, 0);
  endpointGroup.add(pillarL, pillarR, crossbar);

  const beaconGeo = new THREE.CylinderGeometry(2.6, 5.4, 150, 16, 1, true);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beaconCylinder = new THREE.Mesh(beaconGeo, beaconMat);
  beaconCylinder.position.y = 75;
  endpointGroup.add(beaconCylinder);

  const trophyGeo = new THREE.OctahedronGeometry(2.6, 0);
  const trophyMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.5,
    metalness: 0.85,
    roughness: 0.15,
  });
  const trophyCrystal = new THREE.Mesh(trophyGeo, trophyMat);
  trophyCrystal.position.set(0, 6.2, 0);
  endpointGroup.add(trophyCrystal);
  disposables.push(ringGeo, ringMat, archMat, pillarGeo, crossbarGeo, beaconGeo, beaconMat, trophyGeo, trophyMat);
  if (bannerTex) disposables.push(bannerTex);

  // 8. Atmospheric Rain Streaks
  const rainTex = (() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(186,230,253,0)');
    g.addColorStop(0.5, 'rgba(224,242,254,0.92)');
    g.addColorStop(1, 'rgba(186,230,253,0)');
    ctx.fillStyle = g;
    ctx.fillRect(6, 4, 4, 56);
    return new THREE.CanvasTexture(c);
  })();
  const rainCount = preset.rainParticles;
  const rainPositions = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i += 1) {
    rainPositions[i * 3] = (Math.random() - 0.5) * 140;
    rainPositions[i * 3 + 1] = Math.random() * 55;
    rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0xdbeafe,
    map: rainTex ?? undefined,
    size: 0.96,
    alphaTest: 0.01,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  });
  const rainPoints = new THREE.Points(rainGeo, rainMat);
  rainPoints.visible = false;
  scene.add(rainPoints);
  disposables.push(rainGeo, rainMat);
  if (rainTex) disposables.push(rainTex);

  const daySkyCol = new THREE.Color(0x60a5fa);
  const sunsetSkyCol = new THREE.Color(0xea580c);
  const nightSkyCol = new THREE.Color(0x070a14);
  const rainOvercastCol = new THREE.Color(0x283548);
  const currentSky = new THREE.Color();
  const whiteColTmp = new THREE.Color(0xffffff);
  const skidMatTmp = new THREE.Matrix4();
  const skidRotTmp = new THREE.Matrix4();
  const skidRotXTmp = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  const dynPosTmp = new THREE.Vector3();
  const dynQuatTmp = new THREE.Quaternion();
  const dynScaleTmp = new THREE.Vector3(1, 1, 1);
  const dynMtxTmp = new THREE.Matrix4();
  const frustumTmp = new THREE.Frustum();
  const projScreenTmp = new THREE.Matrix4();
  const cullBoxTmp = new THREE.Box3();
  const cullClosestTmp = new THREE.Vector3();

  return {
    colliders,
    dynamicPropVisuals,
    physicsReadyPromise,
    updateDynamicPropTransform(id, x, y, z, qx, qy, qz, qw) {
      const refs = instancedPropRefs.get(id);
      if (refs && refs.length > 0) {
        dynPosTmp.set(x, y, z);
        dynQuatTmp.set(qx, qy, qz, qw);
        dynMtxTmp.compose(dynPosTmp, dynQuatTmp, dynScaleTmp);
        for (let i = 0; i < refs.length; i += 1) {
          refs[i].mesh.setMatrixAt(refs[i].slot, dynMtxTmp);
          refs[i].mesh.instanceMatrix.needsUpdate = true;
        }
        return;
      }
      const vis = dynamicPropVisuals.get(id);
      if (vis) {
        vis.position.set(x, y, z);
        vis.quaternion.set(qx, qy, qz, qw);
      }
    },
    applyQualitySettings(nextPreset, enableShadows) {
      currentPresetKey = nextPreset;
      preset = GRAPHICS_PRESETS[nextPreset] ?? GRAPHICS_PRESETS.medium;
      shadowsEnabled = enableShadows;
      sunLight.castShadow = enableShadows;
      if (!preset.envReflections) {
        scene.environment = null;
      } else if (pmremGen) {
        const targetRT =
          currentEnvRegime === 'night'
            ? nightEnvRT
            : currentEnvRegime === 'sunset'
              ? sunsetEnvRT
              : dayEnvRT;
        if (targetRT) scene.environment = targetRT.texture;
      }
      for (let i = 0; i < instancedPropMeshes.length; i += 1) {
        instancedPropMeshes[i].castShadow = enableShadows;
      }
      rainGeo.setDrawRange(0, Math.min(rainCount, preset.rainParticles));
    },
    getGroundHeightAt(x: number, z: number): number {
      if (roadMeshes.length > 0) {
        const key = `${Math.round(x * 2)}_${Math.round(z * 2)}`;
        const cached = groundHeightCache.get(key);
        if (cached !== undefined) return cached;

        rayOriginTmp.set(x, 12, z);
        roadRaycaster.set(rayOriginTmp, rayDownDir);
        roadRaycaster.far = 20;
        const hits = roadRaycaster.intersectObjects(roadMeshes, false);
        const y = hits.length > 0 ? hits[0].point.y : sampleLondonGroundHeight(londonPhysData, x, z);
        if (groundHeightCache.size > 12000) groundHeightCache.clear();
        groundHeightCache.set(key, y);
        return y;
      }
      return sampleLondonGroundHeight(londonPhysData, x, z);
    },
    emitSkidMark(x: number, z: number, rotY: number) {
      if (!skidMesh || MAX_SKIDS <= 0) return;
      const gy = sampleLondonGroundHeight(londonPhysData, x, z);
      skidMatTmp.makeTranslation(x, gy + 0.045, z);
      skidRotTmp.makeRotationY(rotY);
      skidMatTmp.multiply(skidRotTmp).multiply(skidRotXTmp);
      skidMesh.setMatrixAt(skidCursor, skidMatTmp);
      skidMesh.instanceMatrix.needsUpdate = true;
      skidCursor = (skidCursor + 1) % MAX_SKIDS;
    },
    update(dt, cycleElapsedSec, isRain, focusPos, weatherMode = 'dynamic', camera) {
      const normalized = normalizeWeatherMode(weatherMode);
      const effectiveCycle =
        normalized === 'day'
          ? 40
          : normalized === 'sunset'
            ? 88
            : normalized === 'night'
              ? 126
              : normalized === 'rain'
                ? 86
                : cycleElapsedSec;
      const phaseAngle = ((effectiveCycle % 160) / 160) * Math.PI * 2;
      const sunElevation = Math.sin(phaseAngle);
      const nightFactor =
        normalized === 'day'
          ? 0
          : normalized === 'night'
            ? 1.0
            : normalized === 'sunset'
              ? 0.48
              : THREE.MathUtils.clamp((-sunElevation + 0.15) / 1.15, 0, 1);

      let nextRegime: 'day' | 'sunset' | 'night' = 'day';
      if (normalized === 'night') {
        currentSky.copy(nightSkyCol);
        nextRegime = 'night';
      } else if (normalized === 'sunset') {
        currentSky.copy(sunsetSkyCol);
        nextRegime = 'sunset';
      } else if (sunElevation > 0.2) {
        currentSky.copy(daySkyCol);
        nextRegime = 'day';
      } else if (sunElevation > -0.25) {
        const t = (0.2 - sunElevation) / 0.45;
        currentSky
          .copy(daySkyCol)
          .lerp(sunsetSkyCol, Math.min(1, t * 2))
          .lerp(nightSkyCol, Math.max(0, t * 2 - 1));
        nextRegime = t > 0.72 ? 'night' : 'sunset';
      } else {
        currentSky.copy(nightSkyCol);
        nextRegime = 'night';
      }

      if (isRain) {
        currentSky.lerp(rainOvercastCol, 0.56);
      }

      if (nextRegime !== currentEnvRegime) {
        currentEnvRegime = nextRegime;
        const targetDomeTex =
          nextRegime === 'night'
            ? nightDomeTex
            : nextRegime === 'sunset'
              ? sunsetDomeTex
              : daySkyTex;
        if (targetDomeTex && skyMat.map !== targetDomeTex) {
          skyMat.map = targetDomeTex;
          skyMat.needsUpdate = true;
        }
        if (preset.envReflections && pmremGen) {
          if (nextRegime === 'sunset' && !sunsetEnvRT && sunsetSkyTex) {
            sunsetEnvRT = pmremGen.fromEquirectangular(sunsetSkyTex);
          } else if (nextRegime === 'night' && !nightEnvRT && nightSkyTex) {
            nightEnvRT = pmremGen.fromEquirectangular(nightSkyTex);
          }
          const targetRT =
            nextRegime === 'night'
              ? nightEnvRT
              : nextRegime === 'sunset'
                ? sunsetEnvRT
                : dayEnvRT;
          if (targetRT) scene.environment = targetRT.texture;
        }
      }

      skyDome.position.copy(focusPos);
      skyMat.color.copy(currentSky).lerp(whiteColTmp, 0.78);

      if (scene.background instanceof THREE.Color) {
        scene.background.copy(currentSky);
      }
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(currentSky);
        scene.fog.density = isRain ? 0.0028 : 0.00088 + nightFactor * 0.00058;
      }

      const sunAz = phaseAngle + 0.4;
      sunLight.position.set(
        focusPos.x + Math.cos(sunAz) * 145,
        Math.max(42, Math.sin(phaseAngle) * 185 + 75),
        focusPos.z + Math.sin(sunAz) * 125,
      );
      sunLight.target.position.copy(focusPos);
      sunLight.target.updateMatrixWorld();
      sunLight.color.setHex(nextRegime === 'sunset' ? 0xfdba74 : nextRegime === 'night' ? 0x93c5fd : 0xfffbeb);
      sunLight.intensity = isRain ? 0.95 : Math.max(0.45, 2.35 * (1 - nightFactor * 0.72));
      hemiLight.intensity = Math.max(0.55, 1.05 * (1 - nightFactor * 0.42));

      // Rain Wet-Asphalt Reflections (shared across road materials without recompiling static building shaders)
      if (isRain !== wetRoadState) {
        wetRoadState = isRain;
        for (const rm of roadMaterials) {
          const def = roadMatDefaults.get(rm);
          if (isRain) {
            rm.roughness = 0.16;
            rm.metalness = 0.42;
            rm.envMapIntensity = 1.95;
          } else if (def) {
            rm.roughness = def.roughness;
            rm.metalness = def.metalness;
            rm.envMapIntensity = def.env;
          }
          rm.needsUpdate = true;
        }
      }

      // Distance-Based LOD & Box3 Frustum Culling across 146 London City Meshes
      if (cityChunks.length > 0) {
        const lodFarDist =
          currentPresetKey === 'low'
            ? 150
            : currentPresetKey === 'medium'
              ? 260
              : currentPresetKey === 'high'
                ? 460
                : 760;
        const lodFarSq = lodFarDist * lodFarDist;
        const shadowNearSq = 110 * 110;
        let hasFrustum = false;
        if (camera) {
          camera.updateMatrixWorld();
          projScreenTmp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          frustumTmp.setFromProjectionMatrix(projScreenTmp);
          hasFrustum = true;
        }
        for (let i = 0; i < cityChunks.length; i += 1) {
          const ch = cityChunks[i];
          if (ch.isRoadOrWater) {
            ch.mesh.visible = true;
            continue;
          }
          ch.box.clampPoint(focusPos, cullClosestTmp);
          const dx = cullClosestTmp.x - focusPos.x;
          const dz = cullClosestTmp.z - focusPos.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > lodFarSq) {
            ch.mesh.visible = false;
            continue;
          }
          if (hasFrustum) {
            cullBoxTmp.copy(ch.box).expandByScalar(8);
            if (!frustumTmp.intersectsBox(cullBoxTmp)) {
              ch.mesh.visible = false;
              continue;
            }
          }
          ch.mesh.visible = true;
          ch.mesh.castShadow = shadowsEnabled && ch.canCastShadow && d2 <= shadowNearSq;
        }
      }

      const propCullR2 = currentPresetKey === 'low' ? 140 * 140 : 250 * 250;
      for (const grp of dynamicPropVisuals.values()) {
        const dx = grp.position.x - focusPos.x;
        const dz = grp.position.z - focusPos.z;
        grp.visible = dx * dx + dz * dz <= propCullR2;
      }

      trophyCrystal.rotation.y += dt * 1.6;
      trophyCrystal.position.y = 6.2 + Math.sin(cycleElapsedSec * 2.4) * 0.45;
      ringMat.opacity = 0.58 + Math.sin(cycleElapsedSec * 3.5) * 0.26;

      rainPoints.visible = isRain;
      if (isRain) {
        rainPoints.position.set(focusPos.x, 0, focusPos.z);
        const rArr = rainGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < rArr.length; i += 3) {
          rArr[i + 1] -= dt * 58;
          if (rArr[i + 1] < 0) rArr[i + 1] = 55;
        }
        rainGeo.attributes.position.needsUpdate = true;
      }

      return nightFactor;
    },
    dispose() {
      disposed = true;
      if (londonRoot) {
        scene.remove(londonRoot);
        londonRoot = null;
      }
      for (const im of instancedPropMeshes) {
        scene.remove(im);
        im.dispose();
      }
      instancedPropMeshes.length = 0;
      dayEnvRT?.dispose();
      sunsetEnvRT?.dispose();
      nightEnvRT?.dispose();
      pmremGen?.dispose();
      for (const m of clonedMaterialsToDispose) m.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
