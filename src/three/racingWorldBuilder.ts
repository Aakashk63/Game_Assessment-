import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CITY_ROAD_COORDS,
  CITY_ROAD_WIDTH,
  ENDPOINT_POSITION,
  ENDPOINT_TRIGGER_RADIUS,
  GRAPHICS_PRESETS,
  WORLD_HALF_EXTENT,
  type RacingGraphicsPreset,
  type RacingWeatherMode,
} from '../engine/racingEngine';
import { loadGlbCached } from './racingCarMesh';

export interface CityCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  label?: string;
}

export interface OpenWorldEnvironmentController {
  colliders: CityCollider[];
  emitSkidMark: (x: number, z: number, rotY: number) => void;
  update: (
    dt: number,
    cycleElapsedSec: number,
    isRain: boolean,
    focusPos: THREE.Vector3,
    weatherMode?: RacingWeatherMode,
  ) => number;
  dispose: () => void;
}

let cachedDryRoad: { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } | null = null;
let cachedWetRoad: { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } | null = null;

function createRoadTextures(wet: boolean): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null {
  if (typeof document === 'undefined') return null;
  if (wet && cachedWetRoad) return cachedWetRoad;
  if (!wet && cachedDryRoad) return cachedDryRoad;

  const diffuse = document.createElement('canvas');
  diffuse.width = 512;
  diffuse.height = 512;
  const ctx = diffuse.getContext('2d');

  const rough = document.createElement('canvas');
  rough.width = 512;
  rough.height = 512;
  const rCtx = rough.getContext('2d');

  if (!ctx || !rCtx) return null;

  ctx.fillStyle = wet ? '#141922' : '#252a34';
  ctx.fillRect(0, 0, 512, 512);

  rCtx.fillStyle = wet ? '#282828' : '#b8b8b8';
  rCtx.fillRect(0, 0, 512, 512);

  // Subtle asphalt aggregate micro-speckles + tire wear dark bands
  for (const laneCenter of [74, 188, 324, 438]) {
    const grad = ctx.createLinearGradient(laneCenter - 26, 0, laneCenter + 26, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, wet ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.12)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(laneCenter - 26, 0, 52, 512);
  }

  for (let i = 0; i < 6500; i += 1) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const bright = Math.random() > 0.52;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
    rCtx.fillStyle = bright ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
    rCtx.fillRect(x, y, 2, 2);
  }

  // Subtle realistic road tar seams
  ctx.strokeStyle = 'rgba(10, 12, 16, 0.42)';
  ctx.lineWidth = 1.6;
  for (let c = 0; c < 4; c += 1) {
    ctx.beginPath();
    let cx = 40 + c * 115;
    let cy = 0;
    ctx.moveTo(cx, cy);
    while (cy < 512) {
      cy += 48;
      cx += (Math.random() - 0.5) * 18;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  if (wet) {
    // Low-roughness mirror puddle streaks for rain reflections
    for (let p = 0; p < 16; p += 1) {
      const px = Math.random() * 440 + 36;
      const py = Math.random() * 460 + 26;
      const rx = 18 + Math.random() * 34;
      const ry = 28 + Math.random() * 48;
      const rGrad = rCtx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
      rGrad.addColorStop(0, '#080808');
      rGrad.addColorStop(1, 'rgba(40,40,40,0)');
      rCtx.fillStyle = rGrad;
      rCtx.beginPath();
      rCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Double Yellow Center Divider
  ctx.fillStyle = '#eab308';
  ctx.fillRect(248, 0, 5, 512);
  ctx.fillRect(259, 0, 5, 512);

  // Outer Edge White Shoulder Stripes
  ctx.fillStyle = 'rgba(241, 245, 249, 0.84)';
  ctx.fillRect(16, 0, 5, 512);
  ctx.fillRect(491, 0, 5, 512);

  // Dashed Lane Separators
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  for (let y = 0; y < 512; y += 64) {
    ctx.fillRect(132, y + 10, 4, 34);
    ctx.fillRect(376, y + 10, 4, 34);
  }

  const map = new THREE.CanvasTexture(diffuse);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const result = { map, roughnessMap };
  if (wet) cachedWetRoad = result;
  else cachedDryRoad = result;
  return result;
}

function createCrosswalkTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.86)';
  for (let i = 0; i < 8; i += 1) {
    ctx.fillRect(8 + i * 31, 6, 16, 52);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
  grad.addColorStop(1.0, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle sunlit specular hotspot for clearcoat & glass reflections
  const sunRad = ctx.createRadialGradient(180, 96, 4, 180, 96, 86);
  sunRad.addColorStop(0, 'rgba(255, 252, 235, 0.95)');
  sunRad.addColorStop(0.35, 'rgba(253, 224, 175, 0.42)');
  sunRad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sunRad;
  ctx.fillRect(0, 0, 512, 256);

  if (withCityLights) {
    // Crisp urban window reflections across car clearcoat at night
    for (let i = 0; i < 90; i += 1) {
      const bx = Math.random() * 512;
      const by = 122 + Math.random() * 14;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(56, 189, 248, 0.7)' : 'rgba(253, 224, 71, 0.72)';
      ctx.fillRect(bx, by, 3 + Math.random() * 6, 3 + Math.random() * 10);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSignCanvas(text: string, bg: string, fg = '#ffffff'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = fg;
  ctx.font = '900 44px system-ui, sans-serif';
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
  g.addColorStop(0.2, 'rgba(12, 12, 16, 0.72)');
  g.addColorStop(0.8, 'rgba(12, 12, 16, 0.72)');
  g.addColorStop(1, 'rgba(12, 12, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

interface BuildingSlot {
  prefabName: 'Bldg_GlassSkyscraper' | 'Bldg_ResidentialTower' | 'Bldg_CommercialArcade' | 'Bldg_ParkingGarage' | 'Bldg_GasStation';
  x: number;
  z: number;
  rotY: number;
  scaleXZ: number;
  scaleY: number;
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
  const presetKey: RacingGraphicsPreset =
    options.graphicsPreset ?? (options.highQuality === false ? 'low' : 'high');
  const preset = GRAPHICS_PRESETS[presetKey];
  let disposed = false;

  const colliders: CityCollider[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const animatedBuildingGlowMats: THREE.MeshStandardMaterial[] = [];

  // 1. Dynamic Environment Probes (PMREM) + Atmospheric Horizon Fog + Sky Dome
  let pmremGen: THREE.PMREMGenerator | null = null;
  let dayEnvRT: THREE.WebGLRenderTarget | null = null;
  let sunsetEnvRT: THREE.WebGLRenderTarget | null = null;
  let nightEnvRT: THREE.WebGLRenderTarget | null = null;
  let currentEnvRegime: 'day' | 'sunset' | 'night' | null = null;

  const daySkyTex = createSkyEnvironmentTexture('#1d4ed8', '#7dd3fc', '#fef3c7', '#334155', false);
  const sunsetSkyTex = createSkyEnvironmentTexture('#312e81', '#ea580c', '#fde047', '#1e293b', false);
  const nightSkyTex = createSkyEnvironmentTexture('#020617', '#0f172a', '#1e293b', '#090d1a', true);
  if (daySkyTex) disposables.push(daySkyTex);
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

  const skyRadius = Math.max(240, Math.min(480, preset.maxDrawDist * 0.72));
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
  scene.fog = new THREE.FogExp2(0x93c5fd, 0.0014);

  // 2. Sunlight + Fill Hemisphere Lighting
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.92);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
  sunLight.position.set(160, 220, 140);
  sunLight.castShadow = preset.shadows;
  if (preset.shadows) {
    sunLight.shadow.mapSize.width = preset.shadowMapSize;
    sunLight.shadow.mapSize.height = preset.shadowMapSize;
    sunLight.shadow.camera.near = 25;
    sunLight.shadow.camera.far = 700;
    const d = presetKey === 'ultra' ? 210 : 170;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.00045;
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 3. Ground Plane & Coastal Waterfront Bay
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x334139,
    roughness: 0.92,
    metalness: 0.04,
  });
  const groundGeo = new THREE.PlaneGeometry(WORLD_HALF_EXTENT * 2.6, WORLD_HALF_EXTENT * 2.6);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  disposables.push(groundGeo, groundMat);

  const waterMat = preset.clearcoat
    ? new THREE.MeshPhysicalMaterial({
        color: 0x0369a1,
        roughness: 0.10,
        metalness: 0.45,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.5,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x0369a1,
        roughness: 0.16,
        metalness: 0.4,
      });
  const waterGeo = new THREE.PlaneGeometry(1600, 380);
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -0.08, -WORLD_HALF_EXTENT - 140);
  scene.add(water);
  disposables.push(waterGeo, waterMat);

  // 4. PBR Road Network + Curbs + Intersections Zebra Crosswalks
  const dryRoad = createRoadTextures(false);
  const wetRoad = createRoadTextures(true);
  if (dryRoad) {
    dryRoad.map.repeat.set(1, 38);
    dryRoad.roughnessMap.repeat.set(1, 38);
  }
  if (wetRoad) {
    wetRoad.map.repeat.set(1, 38);
    wetRoad.roughnessMap.repeat.set(1, 38);
  }

  const roadMat = new THREE.MeshStandardMaterial({
    map: dryRoad?.map ?? null,
    roughnessMap: dryRoad?.roughnessMap ?? null,
    roughness: 0.82,
    metalness: 0.10,
    envMapIntensity: 1.35,
  });
  disposables.push(roadMat);

  const roadLen = WORLD_HALF_EXTENT * 2;
  const nsGeo = new THREE.PlaneGeometry(CITY_ROAD_WIDTH, roadLen);
  const ewGeo = new THREE.PlaneGeometry(CITY_ROAD_WIDTH, roadLen);
  disposables.push(nsGeo, ewGeo);

  for (const xCoord of CITY_ROAD_COORDS) {
    const roadMesh = new THREE.Mesh(nsGeo, roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(xCoord, 0.032, 0);
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);
  }
  for (const zCoord of CITY_ROAD_COORDS) {
    const roadMesh = new THREE.Mesh(ewGeo, roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.rotation.z = Math.PI / 2;
    roadMesh.position.set(0, 0.026, zCoord);
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);
  }

  // Zebra Crosswalks across intersections (GPU Instanced)
  const cwTex = createCrosswalkTexture();
  if (cwTex) {
    const cwGeo = new THREE.PlaneGeometry(CITY_ROAD_WIDTH * 0.84, 4.2);
    const cwMat = new THREE.MeshStandardMaterial({
      map: cwTex,
      transparent: true,
      roughness: 0.65,
      depthWrite: false,
    });
    const cwMats: THREE.Matrix4[] = [];
    for (const ix of CITY_ROAD_COORDS) {
      for (const iz of CITY_ROAD_COORDS) {
        if (Math.abs(ix) > 300 && Math.abs(iz) > 300) continue;
        for (const dz of [-12.5, 12.5]) {
          cwMats.push(
            new THREE.Matrix4()
              .makeTranslation(ix, 0.042, iz + dz)
              .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)),
          );
        }
        for (const dx of [-12.5, 12.5]) {
          cwMats.push(
            new THREE.Matrix4()
              .makeTranslation(ix + dx, 0.042, iz)
              .multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2))
              .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)),
          );
        }
      }
    }
    const cwInst = new THREE.InstancedMesh(cwGeo, cwMat, cwMats.length);
    cwMats.forEach((m, i) => cwInst.setMatrixAt(i, m));
    cwInst.receiveShadow = true;
    scene.add(cwInst);
    disposables.push(cwTex, cwGeo, cwMat);
  }

  // 5. Tire Drift Skidmarks Ring-Buffer Pool (320 marks, 1 GPU draw call)
  const skidTex = createSkidTexture();
  const MAX_SKIDS = preset.tireEffects ? 320 : 0;
  let skidCursor = 0;
  let skidMesh: THREE.InstancedMesh | null = null;
  if (MAX_SKIDS > 0) {
    const skidGeo = new THREE.PlaneGeometry(0.36, 1.35);
    const skidMat = new THREE.MeshBasicMaterial({
      map: skidTex ?? undefined,
      color: 0x090b10,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDS);
    const hideM = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_SKIDS; i += 1) skidMesh.setMatrixAt(i, hideM);
    skidMesh.instanceMatrix.needsUpdate = true;
    skidMesh.frustumCulled = false;
    scene.add(skidMesh);
    disposables.push(skidGeo, skidMat);
    if (skidTex) disposables.push(skidTex);
  }

  // 6. Deterministic City Block Layout -> Synchronous Sidewalks & Colliders + Blender Architectural Prefabs
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.86, metalness: 0.06 });
  const curbTrimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.72, metalness: 0.1 });
  const parkLotMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.84, metalness: 0.08 });
  const sidewalkGeo = new THREE.BoxGeometry(92, 0.22, 92);
  const curbGeo = new THREE.BoxGeometry(94.4, 0.16, 94.4);
  const parkLotGeo = new THREE.PlaneGeometry(78, 78);
  disposables.push(sidewalkMat, curbTrimMat, parkLotMat, sidewalkGeo, curbGeo, parkLotGeo);

  const buildingSlots: BuildingSlot[] = [];
  const streetlightTransforms: THREE.Matrix4[] = [];
  const palmTransforms: THREE.Matrix4[] = [];
  const oakTransforms: THREE.Matrix4[] = [];
  const parkedCarTransforms: THREE.Matrix4[] = [];
  const trafficLightTransforms: THREE.Matrix4[] = [];

  const centers = [-300, -180, -60, 60, 180, 300];
  const rots = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

  for (let gx = 0; gx < centers.length; gx += 1) {
    for (let gz = 0; gz < centers.length; gz += 1) {
      const bx = centers[gx];
      const bz = centers[gz];
      const nearStart = Math.abs(bx) < 80 && Math.abs(bz - 240) < 80;
      const nearEndpoint = Math.hypot(bx - ENDPOINT_POSITION.x, bz - ENDPOINT_POSITION.z) < 95;

      const sw = new THREE.Mesh(sidewalkGeo, sidewalkMat);
      sw.position.set(bx, 0.11, bz);
      sw.receiveShadow = true;
      const curb = new THREE.Mesh(curbGeo, curbTrimMat);
      curb.position.set(bx, 0.06, bz);
      curb.receiveShadow = true;
      scene.add(curb, sw);

      // Streetlights at opposite curb corners facing inward toward intersections
      streetlightTransforms.push(
        new THREE.Matrix4().makeTranslation(bx - 43.5, 0.22, bz - 43.5).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 4)),
        new THREE.Matrix4().makeTranslation(bx + 43.5, 0.22, bz + 43.5).multiply(new THREE.Matrix4().makeRotationY((Math.PI * 3) / 4)),
      );

      if (nearStart || nearEndpoint) {
        for (const [tx, tz] of [[-36, -36], [36, -36], [-36, 36], [36, 36]]) {
          palmTransforms.push(new THREE.Matrix4().makeTranslation(bx + tx, 0.22, bz + tz));
        }
        continue;
      }

      const seed = Math.abs((gx * 37 + gz * 17) % 12);

      if (seed === 2 || seed === 9) {
        // Gas Station Block (Fuel canopy + pump islands + convenience store)
        buildingSlots.push({
          prefabName: 'Bldg_GasStation',
          x: bx,
          z: bz,
          rotY: rots[(gx + gz) % 4],
          scaleXZ: 1.25,
          scaleY: 1.05,
        });
        // Pump & Store Colliders aligned synchronously
        colliders.push(
          { minX: bx - 12, maxX: bx + 12, minZ: bz - 12, maxZ: bz + 12, label: 'Apex Fuel Plaza' },
        );
        palmTransforms.push(new THREE.Matrix4().makeTranslation(bx - 36, 0.22, bz - 36));
        parkedCarTransforms.push(
          new THREE.Matrix4().makeTranslation(bx - 6, 0.22, bz + 20).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)),
          new THREE.Matrix4().makeTranslation(bx + 8, 0.22, bz + 20).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)),
        );
      } else if (seed === 5) {
        // Multi-Story Open Concrete Parking Garage + Curb Park Plaza
        const lot = new THREE.Mesh(parkLotGeo, parkLotMat);
        lot.rotation.x = -Math.PI / 2;
        lot.position.set(bx, 0.23, bz);
        lot.receiveShadow = true;
        scene.add(lot);
        buildingSlots.push({
          prefabName: 'Bldg_ParkingGarage',
          x: bx,
          z: bz - 6,
          rotY: rots[(gx + 1) % 4],
          scaleXZ: 1.15,
          scaleY: 1.08,
        });
        colliders.push({ minX: bx - 17, maxX: bx + 17, minZ: bz - 20, maxZ: bz + 9, label: 'Parking Garage' });
        for (const cx of [-24, -12, 0, 12, 24]) {
          parkedCarTransforms.push(
            new THREE.Matrix4().makeTranslation(bx + cx, 0.24, bz + 28).multiply(new THREE.Matrix4().makeRotationY(Math.PI)),
          );
        }
        oakTransforms.push(
          new THREE.Matrix4().makeTranslation(bx - 36, 0.22, bz - 36),
          new THREE.Matrix4().makeTranslation(bx + 36, 0.22, bz - 36),
        );
      } else {
        // Multi-Building Metropolitan Urban Block (Mixed Skyscrapers, Condos & Retail Arcades!)
        const subPositions = [
          { dx: -19, dz: -19 },
          { dx: 19, dz: -19 },
          { dx: 0, dz: 19 },
        ];
        const styles: Array<'Bldg_GlassSkyscraper' | 'Bldg_ResidentialTower' | 'Bldg_CommercialArcade'> = [
          'Bldg_GlassSkyscraper',
          'Bldg_ResidentialTower',
          'Bldg_CommercialArcade',
        ];
        const count = seed % 3 === 0 ? 2 : 3;
        for (let t = 0; t < count; t += 1) {
          const sp = subPositions[t];
          const px = bx + sp.dx;
          const pz = bz + sp.dz;
          const styleIdx = (gx * 3 + gz * 5 + t) % styles.length;
          const prefabName = styles[styleIdx];
          const scaleXZ = 0.92 + ((gx + gz + t) % 3) * 0.11;
          const scaleY =
            prefabName === 'Bldg_GlassSkyscraper'
              ? 0.85 + ((gx * 7 + t * 3) % 5) * 0.14
              : prefabName === 'Bldg_ResidentialTower'
                ? 0.88 + ((gz * 5 + t * 2) % 4) * 0.12
                : 0.95 + ((gx + t) % 3) * 0.12;
          buildingSlots.push({
            prefabName,
            x: px,
            z: pz,
            rotY: rots[(gx + gz + t) % 4],
            scaleXZ,
            scaleY,
          });
          const halfF = prefabName === 'Bldg_CommercialArcade' ? 13.5 * scaleXZ : 11.2 * scaleXZ;
          colliders.push({
            minX: px - halfF,
            maxX: px + halfF,
            minZ: pz - halfF,
            maxZ: pz + halfF,
            label: prefabName,
          });
        }
        // Coastal north boulevards get Palms; inner urban streets get Oak Trees & curbside Parked Cars
        if (bz <= -120) {
          palmTransforms.push(
            new THREE.Matrix4().makeTranslation(bx - 37, 0.22, bz + 37),
            new THREE.Matrix4().makeTranslation(bx + 37, 0.22, bz - 37),
          );
        } else {
          oakTransforms.push(new THREE.Matrix4().makeTranslation(bx + 37, 0.22, bz - 37));
        }
        if (seed % 2 === 0) {
          parkedCarTransforms.push(
            new THREE.Matrix4().makeTranslation(bx - 39, 0.22, bz + 12),
          );
        }
      }
    }
  }

  // Intersection Traffic Signal Positions
  for (const [ix, iz] of [
    [0, 120],
    [0, 0],
    [0, -120],
    [120, -120],
    [240, -120],
  ]) {
    trafficLightTransforms.push(
      new THREE.Matrix4().makeTranslation(ix - 13, 0, iz + 13),
    );
  }

  // Dynamic Lights Materials (controlled per nightFactor inside `update`)
  const streetBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfbbf24,
    emissiveIntensity: 0.5,
  });
  const sigRedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
  });
  const sigGreenMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 2.2,
  });
  disposables.push(streetBulbMat, sigRedMat, sigGreenMat);

  // Load Blender Architectural Buildings Pack -> Place Varied City Skyline
  loadGlbCached('/models/buildings_pack.glb')
    ?.then((gltf) => {
      if (disposed) return;
      const protoCache = new Map<string, Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>>();
      const tintPalettes = [0xffffff, 0xe2e8f0, 0xcbd5e1, 0xdbeafe, 0xfef3c7];

      const getPrefabParts = (name: string) => {
        if (protoCache.has(name)) return protoCache.get(name)!;
        const srcMeshes = extractGltfMeshParts(gltf, name);
        if (srcMeshes.length === 0) return [];
        const parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> = [];
        for (const src of srcMeshes) {
          const baseMat = (Array.isArray(src.material) ? src.material[0] : src.material) as THREE.MeshStandardMaterial;
          if (!baseMat) continue;
          const matName = baseMat.name || '';
          const cm = baseMat.clone();
          if (matName.startsWith('Mat_ArchGlass')) {
            cm.roughness = 0.08;
            cm.metalness = 0.72;
            cm.envMapIntensity = 1.65;
          } else if (matName.startsWith('Mat_ArchGlowWin')) {
            cm.emissiveIntensity = 0.35;
            animatedBuildingGlowMats.push(cm);
          }
          disposables.push(cm);
          const geom = src.geometry.clone();
          // Bring mesh geometry cleanly relative to world root (or building local origin)
          const parentGroup = gltf.scene.getObjectByName(name);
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
          parts.push({ geometry: geom, material: cm });
        }
        protoCache.set(name, parts);
        return parts;
      };

      // Group uniform instances per prefab style for crisp draw-call efficiency!
      const groupedByPrefab = new Map<string, BuildingSlot[]>();
      for (const slot of buildingSlots) {
        const arr = groupedByPrefab.get(slot.prefabName) ?? [];
        arr.push(slot);
        groupedByPrefab.set(slot.prefabName, arr);
      }

      for (const [prefabName, slots] of groupedByPrefab.entries()) {
        const parts = getPrefabParts(prefabName);
        if (parts.length === 0 || slots.length === 0) continue;
        for (const part of parts) {
          const inst = new THREE.InstancedMesh(part.geometry, part.material, slots.length);
          inst.castShadow = preset.shadows;
          inst.receiveShadow = true;
          const m = new THREE.Matrix4();
          const rotM = new THREE.Matrix4();
          const sclM = new THREE.Matrix4();
          const col = new THREE.Color();

          slots.forEach((s, i) => {
            m.makeTranslation(s.x, 0.2, s.z);
            rotM.makeRotationY(s.rotY);
            sclM.makeScale(s.scaleXZ, s.scaleY, s.scaleXZ);
            m.multiply(rotM).multiply(sclM);
            inst.setMatrixAt(i, m);
            const isTintable = !part.material.name?.startsWith('Mat_ArchGlow') && !part.material.name?.startsWith('Mat_Fuel');
            col.setHex(isTintable ? tintPalettes[i % tintPalettes.length] : 0xffffff);
            inst.setColorAt(i, col);
          });
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          scene.add(inst);
        }
      }
    })
    .catch(() => {});

  // Load Blender Environment Props Pack (Streetlights, Traffic Signals, Palm Trees, Oak Trees, Parked Cars)
  loadGlbCached('/models/props_pack.glb')
    ?.then((gltf) => {
      if (disposed) return;
      const buildInstancedProp = (
        objName: string,
        matrices: THREE.Matrix4[],
        tintPalette?: number[],
      ) => {
        if (matrices.length === 0) return;
        const srcMeshes = extractGltfMeshParts(gltf, objName);
        if (srcMeshes.length === 0) return;
        const parentGroup = gltf.scene.getObjectByName(objName);

        for (const src of srcMeshes) {
          const baseMat = (Array.isArray(src.material) ? src.material[0] : src.material) as THREE.MeshStandardMaterial;
          if (!baseMat) continue;
          let mat: THREE.Material = baseMat;
          if (baseMat.name === 'Mat_LampBulb') mat = streetBulbMat;
          else if (baseMat.name === 'Mat_SigRed') mat = sigRedMat;
          else if (baseMat.name === 'Mat_SigGreen') mat = sigGreenMat;
          else {
            mat = baseMat.clone();
            disposables.push(mat);
          }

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

          const inst = new THREE.InstancedMesh(geom, mat, matrices.length);
          inst.castShadow = presetKey === 'ultra' || (presetKey === 'high' && objName !== 'Prop_CityTree');
          inst.receiveShadow = true;
          const col = new THREE.Color();
          matrices.forEach((mtx, i) => {
            inst.setMatrixAt(i, mtx);
            if (tintPalette && baseMat.name === 'Mat_ParkedPaint') {
              col.setHex(tintPalette[i % tintPalette.length]);
              inst.setColorAt(i, col);
            } else if (tintPalette) {
              col.setHex(0xffffff);
              inst.setColorAt(i, col);
            }
          });
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          scene.add(inst);
        }
      };

      buildInstancedProp('Prop_Streetlight', streetlightTransforms);
      buildInstancedProp('Prop_TrafficLight', trafficLightTransforms);
      buildInstancedProp('Prop_PalmTree', palmTransforms);
      buildInstancedProp('Prop_CityTree', oakTransforms);
      if (preset.parkedCars) {
        buildInstancedProp('Prop_ParkedCar', parkedCarTransforms, [
          0xe2e8f0, 0x3b82f6, 0xef4444, 0xf59e0b, 0x475569, 0x10b981,
        ]);
      }
    })
    .catch(() => {});

  // 7. World Boundary Guardrails
  const wallLimit = WORLD_HALF_EXTENT + 6;
  colliders.push(
    { minX: -wallLimit - 10, maxX: -wallLimit, minZ: -wallLimit, maxZ: wallLimit, label: 'West Boundary' },
    { minX: wallLimit, maxX: wallLimit + 10, minZ: -wallLimit, maxZ: wallLimit, label: 'East Boundary' },
    { minX: -wallLimit, maxX: wallLimit, minZ: -wallLimit - 10, maxZ: -wallLimit, label: 'North Coastal Wall' },
    { minX: -wallLimit, maxX: wallLimit, minZ: wallLimit, maxZ: wallLimit + 10, label: 'South Boundary' },
  );

  // 8. Grand Finish Plaza Endpoint (X: 240, Z: -280)
  const endpointGroup = new THREE.Group();
  endpointGroup.position.set(ENDPOINT_POSITION.x, 0, ENDPOINT_POSITION.z);
  scene.add(endpointGroup);

  const ringGeo = new THREE.RingGeometry(ENDPOINT_TRIGGER_RADIUS - 1.6, ENDPOINT_TRIGGER_RADIUS, 48);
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

  const archMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.82, roughness: 0.18 });
  const pillarGeo = new THREE.BoxGeometry(1.8, 12, 1.8);
  const pillarL = new THREE.Mesh(pillarGeo, archMat);
  pillarL.position.set(-13, 6, 0);
  const pillarR = pillarL.clone();
  pillarR.position.set(13, 6, 0);
  const bannerTex = createSignCanvas('FINISH PLAZA · APEX GT', '#0c4a6e');
  const crossbarGeo = new THREE.BoxGeometry(28, 3.2, 2.2);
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

  // 9. Atmospheric Rain Particle Streaks
  const rainTex = (() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(186,230,253,0)');
    g.addColorStop(0.5, 'rgba(224,242,254,0.88)');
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
    size: 0.95,
    alphaTest: 0.01,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const rainPoints = new THREE.Points(rainGeo, rainMat);
  rainPoints.visible = false;
  scene.add(rainPoints);
  disposables.push(rainGeo, rainMat);
  if (rainTex) disposables.push(rainTex);

  const daySkyCol = new THREE.Color(0x60a5fa);
  const sunsetSkyCol = new THREE.Color(0xf97316);
  const nightSkyCol = new THREE.Color(0x070b14);
  const rainOvercastCol = new THREE.Color(0x283548);
  const currentSky = new THREE.Color();
  const skidMatTmp = new THREE.Matrix4();
  const skidRotTmp = new THREE.Matrix4();

  return {
    colliders,
    emitSkidMark(x: number, z: number, rotY: number) {
      if (!skidMesh || MAX_SKIDS <= 0) return;
      skidMatTmp.makeTranslation(x, 0.044, z);
      skidRotTmp.makeRotationY(rotY);
      skidMatTmp.multiply(skidRotTmp).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
      skidMesh.setMatrixAt(skidCursor, skidMatTmp);
      skidMesh.instanceMatrix.needsUpdate = true;
      skidCursor = (skidCursor + 1) % MAX_SKIDS;
    },
    update(dt, cycleElapsedSec, isRain, focusPos, weatherMode = 'dynamic') {
      // Smooth 160-sec Day -> Sunset -> Night -> Dawn cycle (clear locks crisp sunny golden afternoon!)
      const effectiveCycle = weatherMode === 'clear' ? 40 : cycleElapsedSec;
      const phaseAngle = ((effectiveCycle % 160) / 160) * Math.PI * 2;
      const sunElevation = Math.sin(phaseAngle);
      const nightFactor =
        weatherMode === 'clear'
          ? 0
          : THREE.MathUtils.clamp((-sunElevation + 0.15) / 1.15, 0, 1);

      let nextRegime: 'day' | 'sunset' | 'night' = 'day';
      if (sunElevation > 0.2) {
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
        currentSky.lerp(rainOvercastCol, 0.58);
      }

      if (nextRegime !== currentEnvRegime) {
        currentEnvRegime = nextRegime;
        const targetTex =
          nextRegime === 'night'
            ? nightSkyTex
            : nextRegime === 'sunset'
              ? sunsetSkyTex
              : daySkyTex;
        if (targetTex && skyMat.map !== targetTex) {
          skyMat.map = targetTex;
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
      skyMat.color.copy(currentSky).lerp(new THREE.Color(0xffffff), 0.75);

      if (scene.background instanceof THREE.Color) {
        scene.background.copy(currentSky);
      }
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(currentSky);
        scene.fog.density = isRain ? 0.0038 : 0.0013 + nightFactor * 0.0009;
      }

      // Dynamic Sunlight Angle & Color Temperature (Warm golden sunset glow!)
      const sunAz = phaseAngle + 0.4;
      sunLight.position.set(
        focusPos.x + Math.cos(sunAz) * 145,
        Math.max(42, Math.sin(phaseAngle) * 185 + 75),
        focusPos.z + Math.sin(sunAz) * 125,
      );
      sunLight.target.position.copy(focusPos);
      sunLight.target.updateMatrixWorld();
      sunLight.color.setHex(nextRegime === 'sunset' ? 0xfdba74 : nextRegime === 'night' ? 0x93c5fd : 0xfffbeb);
      sunLight.intensity = isRain ? 0.95 : Math.max(0.45, 2.25 * (1 - nightFactor * 0.76));
      hemiLight.intensity = Math.max(0.42, 0.95 * (1 - nightFactor * 0.55));

      // Night Streetlamps & Building Interior Window Illumination
      streetBulbMat.emissiveIntensity = 0.25 + nightFactor * 4.2 + (isRain ? 1.2 : 0);
      const winGlow = 0.25 + nightFactor * 1.9 + (nextRegime === 'sunset' ? 0.65 : 0);
      for (const bm of animatedBuildingGlowMats) {
        bm.emissiveIntensity = winGlow;
      }

      // Dynamic Road Reflections (Dry Matte Asphalt <-> Rain Slick Reflective Tarmac)
      if (isRain && wetRoad && roadMat.map !== wetRoad.map) {
        roadMat.map = wetRoad.map;
        roadMat.roughnessMap = wetRoad.roughnessMap;
        roadMat.roughness = 0.16;
        roadMat.metalness = 0.52;
        roadMat.envMapIntensity = 1.75;
        roadMat.needsUpdate = true;
      } else if (!isRain && dryRoad && roadMat.map !== dryRoad.map) {
        roadMat.map = dryRoad.map;
        roadMat.roughnessMap = dryRoad.roughnessMap;
        roadMat.roughness = 0.82;
        roadMat.metalness = 0.10;
        roadMat.envMapIntensity = 1.1;
        roadMat.needsUpdate = true;
      }

      // Cycle Traffic Signal Colors
      const tlCycle = Math.floor(cycleElapsedSec / 8) % 2;
      sigGreenMat.emissiveIntensity = tlCycle === 0 ? 3.2 : 0.2;
      sigRedMat.emissiveIntensity = tlCycle === 0 ? 0.2 : 3.2;

      // Finish Plaza Beacon Crystal Animation
      trophyCrystal.rotation.y += dt * 1.6;
      trophyCrystal.position.y = 6.2 + Math.sin(cycleElapsedSec * 2.4) * 0.45;
      ringMat.opacity = 0.58 + Math.sin(cycleElapsedSec * 3.5) * 0.26;

      // Rain Particles
      rainPoints.visible = isRain;
      if (isRain) {
        rainPoints.position.set(focusPos.x, 0, focusPos.z);
        const rArr = rainGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < rArr.length; i += 3) {
          rArr[i + 1] -= dt * 56;
          if (rArr[i + 1] < 0) rArr[i + 1] = 55;
        }
        rainGeo.attributes.position.needsUpdate = true;
      }

      return nightFactor;
    },
    dispose() {
      disposed = true;
      dayEnvRT?.dispose();
      sunsetEnvRT?.dispose();
      nightEnvRT?.dispose();
      pmremGen?.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
