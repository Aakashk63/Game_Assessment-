import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  CAR_SPECS,
  GRAPHICS_PRESETS,
  WORLD_HALF_EXTENT,
  classifyCollisionImpact,
  computeDriftPhysicsStep,
  computeMultiGearRpm,
  filterInterestedVehicles,
  getRacingSpawnTransform,
  getTokyoDynamicPropSpawns,
  isOnAsphaltRoad,
  isPlayerWithinEndpoint,
  normalizeWeatherMode,
  type RacingCarType,
  type RacingGraphicsPreset,
  type RacingPhase,
  type RacingVehicleTelemetry,
  type RacingWeatherMode,
} from '../engine/racingEngine';
import {
  buildRacingCarRig,
  preloadRacingGlbModels,
  updateCarRigVisuals,
  type RacingCarRig,
} from '../three/racingCarMesh';
import {
  buildOpenWorldCity,
  sampleLondonGroundHeight,
  type CityCollider,
  type LondonPhysicsData,
} from '../three/racingWorldBuilder';
import { racingAudioService } from '../services/racingAudioService';
import {
  AdaptiveGraphicsGovernor,
  detectDeviceAndBenchmark,
  type PerfSnapshot,
} from '../engine/racingPerformance';

export interface TouchControlState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
}

interface OpenWorldRacing3DProps {
  myPlayerId: string;
  myName: string;
  myCarType: RacingCarType;
  myCarColor: string;
  spawnIndex: number;
  phase: RacingPhase;
  cameraMode: number;
  weatherMode: RacingWeatherMode;
  graphicsPreset?: RacingGraphicsPreset;
  autoQuality?: boolean;
  highQuality?: boolean;
  repairProgress: { tire: boolean; engine: boolean; suspension: boolean };
  remoteVehicles: RacingVehicleTelemetry[];
  remoteVehiclesRef?: React.MutableRefObject<RacingVehicleTelemetry[]>;
  touchControlsRef: React.MutableRefObject<TouchControlState>;
  onCycleCamera: () => void;
  onDetectedPreset?: (preset: RacingGraphicsPreset) => void;
  onPerfTick?: (snap: PerfSnapshot) => void;
  onTelemetryTick: (t: {
    posX: number;
    posY: number;
    posZ: number;
    rotY: number;
    velX: number;
    velZ: number;
    yawRate: number;
    speedKmh: number;
    gear: number;
    rpmRatio: number;
    steeringAngle: number;
    isBraking: boolean;
    isDrifting: boolean;
    collisionDamage: number;
    frontDamage: number;
    rearDamage: number;
  }) => void;
  onNearEndpointChange: (near: boolean) => void;
}

interface RemoteRigEntry {
  rig: RacingCarRig;
  colliderBody: CANNON.Body | null;
  simPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  telemetry: RacingVehicleTelemetry;
  velX: number;
  velZ: number;
  lastPacketAtPerf: number;
  lastRotY: number;
  yawRate: number;
}

interface DynamicPropEntry {
  id: number;
  body: CANNON.Body;
  spawnX: number;
  spawnZ: number;
  halfY: number;
}

function resolveCameraCollision(
  carPos: THREE.Vector3,
  desiredEye: THREE.Vector3,
  colliders: CityCollider[],
): THREE.Vector3 {
  const safe = desiredEye.clone();
  safe.y = Math.max(0.42, safe.y);
  const steps = 6;
  for (let s = 1; s <= steps; s += 1) {
    const t = s / steps;
    const px = THREE.MathUtils.lerp(carPos.x, safe.x, t);
    const py = THREE.MathUtils.lerp(carPos.y + 0.9, safe.y, t);
    const pz = THREE.MathUtils.lerp(carPos.z, safe.z, t);
    if (py > 32) continue;
    for (const col of colliders) {
      if (col.height && py > col.height) continue;
      if (px >= col.minX - 0.5 && px <= col.maxX + 0.5 && pz >= col.minZ - 0.5 && pz <= col.maxZ + 0.5) {
        const pullT = Math.max(0.18, (s - 1) / steps);
        safe.set(
          THREE.MathUtils.lerp(carPos.x, safe.x, pullT),
          Math.max(1.2, THREE.MathUtils.lerp(carPos.y + 1.1, safe.y, pullT)),
          THREE.MathUtils.lerp(carPos.z, safe.z, pullT),
        );
        return safe;
      }
    }
  }
  return safe;
}

export const OpenWorldRacing3D: React.FC<OpenWorldRacing3DProps> = ({
  myPlayerId,
  myName,
  myCarType,
  myCarColor,
  spawnIndex,
  phase,
  cameraMode,
  weatherMode,
  graphicsPreset = 'high',
  autoQuality = true,
  highQuality = true,
  repairProgress,
  remoteVehicles,
  remoteVehiclesRef: remoteVehiclesPropRef,
  touchControlsRef,
  onCycleCamera,
  onDetectedPreset,
  onPerfTick,
  onTelemetryTick,
  onNearEndpointChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  const cameraModeRef = useRef(cameraMode);
  const weatherModeRef = useRef(weatherMode);
  const repairRef = useRef(repairProgress);
  const remoteListRef = useRef(remoteVehicles);
  const onCycleCamRef = useRef(onCycleCamera);
  const onTelemetryRef = useRef(onTelemetryTick);
  const onEndpointRef = useRef(onNearEndpointChange);
  const onPerfTickRef = useRef(onPerfTick);
  const onDetectedPresetRef = useRef(onDetectedPreset);

  phaseRef.current = phase;
  cameraModeRef.current = cameraMode;
  weatherModeRef.current = weatherMode;
  repairRef.current = repairProgress;
  remoteListRef.current = remoteVehicles;
  onCycleCamRef.current = onCycleCamera;
  onTelemetryRef.current = onTelemetryTick;
  onEndpointRef.current = onNearEndpointChange;
  onPerfTickRef.current = onPerfTick;
  onDetectedPresetRef.current = onDetectedPreset;

  const requestedPreset: RacingGraphicsPreset =
    graphicsPreset ?? (highQuality ? 'high' : 'low');
  const applyQualityInPlaceRef = useRef<((p: RacingGraphicsPreset, manual: boolean) => void) | null>(null);
  const savedPoseRef = useRef<{
    x: number;
    y: number;
    z: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    preloadRacingGlbModels();

    const spec = CAR_SPECS[myCarType] ?? CAR_SPECS.sports;
    const spawn = getRacingSpawnTransform(spawnIndex);

    // 1. Hardware-Adaptive AAA WebGL Renderer + Launch Micro-Benchmark
    const rawCfg = GRAPHICS_PRESETS[requestedPreset] ?? GRAPHICS_PRESETS.medium;
    const renderer = new THREE.WebGLRenderer({
      antialias: rawCfg.antialias,
      powerPreference: 'high-performance',
    });
    const glCtx = renderer.getContext();
    const deviceCap = detectDeviceAndBenchmark(glCtx);
    const isSoftwareWebGL = deviceCap.isSoftwareWebGL;

    const initialPreset: RacingGraphicsPreset = autoQuality
      ? deviceCap.recommendedPreset
      : isSoftwareWebGL && (requestedPreset === 'high' || requestedPreset === 'ultra')
        ? 'medium'
        : requestedPreset;
    const governor = new AdaptiveGraphicsGovernor(initialPreset, deviceCap.recommendedResolutionScale);
    if (autoQuality) {
      onDetectedPresetRef.current?.(initialPreset);
    }

    let effectivePreset: RacingGraphicsPreset = governor.preset;
    let presetCfg = GRAPHICS_PRESETS[effectivePreset];
    let enableShadows = presetCfg.shadows && !isSoftwareWebGL;

    const applyResolutionAndQuality = (nextPreset: RacingGraphicsPreset, resScale: number) => {
      effectivePreset = nextPreset;
      presetCfg = GRAPHICS_PRESETS[nextPreset];
      enableShadows = presetCfg.shadows && !isSoftwareWebGL;
      const baseDpr = isSoftwareWebGL ? 0.65 : Math.min(window.devicePixelRatio || 1, presetCfg.pixelRatioMax);
      renderer.setPixelRatio(Math.max(0.5, baseDpr * resScale));
      renderer.shadowMap.enabled = enableShadows;
      camera.far = isSoftwareWebGL ? Math.min(360, presetCfg.maxDrawDist) : presetCfg.maxDrawDist;
      camera.updateProjectionMatrix();
      worldEnv.applyQualitySettings(nextPreset, enableShadows);
    };

    renderer.setPixelRatio(
      isSoftwareWebGL
        ? 0.55
        : Math.max(0.5, Math.min(window.devicePixelRatio || 1, presetCfg.pixelRatioMax) * governor.resolutionScale),
    );
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    renderer.shadowMap.enabled = enableShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.tabIndex = 0;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 600),
      0.2,
      isSoftwareWebGL ? Math.min(360, presetCfg.maxDrawDist) : presetCfg.maxDrawDist,
    );

    // 2. Build Open-World London Environment (LOD + Frustum Culling + Instanced Props)
    const worldEnv = buildOpenWorldCity(scene, {
      renderer,
      graphicsPreset: enableShadows ? effectivePreset : (effectivePreset === 'low' ? 'low' : 'medium'),
    });

    applyQualityInPlaceRef.current = (nextPreset: RacingGraphicsPreset, manual: boolean) => {
      if (manual) {
        governor.setManualPreset(nextPreset);
      }
      applyResolutionAndQuality(governor.preset, governor.resolutionScale);
    };

    // 3. Build Detailed Blender Hero Vehicle Rig
    const myRig = buildRacingCarRig(
      myCarType,
      myCarColor,
      undefined,
      effectivePreset !== 'low' && !isSoftwareWebGL,
      presetCfg.clearcoat,
      enableShadows,
    );
    scene.add(myRig.root);

    // 4. CANNON-ES Rigid-Body Physics World + Contact Materials (London Heightfield, Buildings, Props, Suspension & Drift!)
    const physicsWorld = new CANNON.World({
      gravity: new CANNON.Vec3(0, -14.8, 0),
    });
    physicsWorld.broadphase = new CANNON.NaiveBroadphase();
    physicsWorld.allowSleep = true;

    const groundPhysMat = new CANNON.Material('ground');
    const chassisPhysMat = new CANNON.Material('chassis');
    const wallPhysMat = new CANNON.Material('wall');
    const propPhysMat = new CANNON.Material('prop');

    physicsWorld.defaultContactMaterial.friction = 0.28;
    physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(chassisPhysMat, wallPhysMat, { friction: 0.34, restitution: 0.16 }),
    );
    physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(chassisPhysMat, propPhysMat, { friction: 0.22, restitution: 0.32 }),
    );
    physicsWorld.addContactMaterial(
      new CANNON.ContactMaterial(propPhysMat, groundPhysMat, { friction: 0.68, restitution: 0.12 }),
    );

    // Temporary flat ground before London Heightfield JSON finishes streaming (~30ms)
    const fallbackGroundBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: groundPhysMat,
      shape: new CANNON.Box(new CANNON.Vec3(1100, 1, 1100)),
    });
    fallbackGroundBody.position.set(0, -1, 0);
    physicsWorld.addBody(fallbackGroundBody);

    let londonPhysData: LondonPhysicsData | null = null;
    let activeStaticColliders: CANNON.Body[] = [];
    const activeWindowColliders: CityCollider[] = [];
    let lastWindowAnchorX = Number.NaN;
    let lastWindowAnchorZ = Number.NaN;
    let unmounted = false;

    const syncSpatialWindowColliders = (cx: number, cz: number, force = false) => {
      if (!londonPhysData || worldEnv.colliders.length === 0) return;
      if (!force && Math.hypot(cx - lastWindowAnchorX, cz - lastWindowAnchorZ) < 22) return;
      lastWindowAnchorX = cx;
      lastWindowAnchorZ = cz;
      for (const oldBody of activeStaticColliders) {
        physicsWorld.removeBody(oldBody);
      }
      activeStaticColliders = [];
      activeWindowColliders.length = 0;

      const winR = 88;
      for (const col of worldEnv.colliders) {
        if (col.maxX < cx - winR || col.minX > cx + winR || col.maxZ < cz - winR || col.minZ > cz + winR) {
          continue;
        }
        const hx = Math.max(0.5, (col.maxX - col.minX) * 0.5);
        const hz = Math.max(0.5, (col.maxZ - col.minZ) * 0.5);
        const halfH = col.isRiver ? 3.0 : 6.0;
        const baseY = col.baseY ?? 0;
        const b = new CANNON.Body({
          type: CANNON.Body.STATIC,
          material: wallPhysMat,
          shape: new CANNON.Box(new CANNON.Vec3(hx, halfH, hz)),
        });
        b.position.set((col.minX + col.maxX) * 0.5, baseY + halfH - 0.5, (col.minZ + col.maxZ) * 0.5);
        physicsWorld.addBody(b);
        activeStaticColliders.push(b);
        if (!col.isRiver) {
          activeWindowColliders.push(col);
        }
      }
    };

    // Dynamic Movable Rigid-Body Street Objects (Traffic Cones, Barriers, Trash Bins, Street Signs)
    const dynamicProps: DynamicPropEntry[] = [];
    for (const sp of getTokyoDynamicPropSpawns()) {
      const body = new CANNON.Body({
        mass: sp.massKg,
        material: propPhysMat,
        linearDamping: 0.22,
        angularDamping: 0.30,
        allowSleep: true,
        sleepSpeedLimit: 0.25,
        sleepTimeLimit: 0.6,
        shape: new CANNON.Box(new CANNON.Vec3(sp.halfExtents[0], sp.halfExtents[1], sp.halfExtents[2])),
      });
      body.position.set(sp.x, sp.halfExtents[1] + 0.02, sp.z);
      body.quaternion.setFromEuler(0, sp.rotY, 0);
      body.sleep();
      physicsWorld.addBody(body);
      dynamicProps.push({ id: sp.id, body, spawnX: sp.x, spawnZ: sp.z, halfY: sp.halfExtents[1] });
    }

    const [bw, bh, bl] = spec.chassisSize;
    const chassisShape = new CANNON.Box(new CANNON.Vec3(bw * 0.45, bh * 0.44, bl * 0.48));
    const chassisBody = new CANNON.Body({
      mass: spec.massKg,
      material: chassisPhysMat,
      linearDamping: 0.10,
      angularDamping: 0.46,
      allowSleep: false,
    });
    chassisBody.addShape(chassisShape);
    if (savedPoseRef.current) {
      const sp = savedPoseRef.current;
      chassisBody.position.set(sp.x, sp.y, sp.z);
      chassisBody.quaternion.set(sp.qx, sp.qy, sp.qz, sp.qw);
    } else {
      chassisBody.position.set(spawn.x, spec.wheelRadius + spec.suspensionRestLength + 0.14, spawn.z);
      chassisBody.quaternion.setFromEuler(0, spawn.rotY, 0);
    }

    // Real Collision Impact Damage & Audio/Shake State (strictly independent of educational breakdown!)
    let collisionDamage = 0;
    let frontDamage = 0;
    let rearDamage = 0;
    let impactShake = 0;
    let sparkTimer = 0;
    let lastImpactAt = 0;
    let dynamicPropsHitCount = 0;
    let wallHitCount = 0;
    let lastWallImpactVel = 0;

    chassisBody.addEventListener('collide', (ev: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
      const other = ev.body;
      if (other === fallbackGroundBody || other.material === groundPhysMat) return;
      const nowMs = performance.now();
      const impactVel = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impactVel < 1.2) return;

      // Wake dynamic props when bumped lightly or cleanly
      if (other.mass > 0 && other.material === propPhysMat) {
        dynamicPropsHitCount += 1;
        if (nowMs - lastImpactAt > 110 && impactVel > 2.5) {
          lastImpactAt = nowMs;
          racingAudioService.playCollisionImpact(Math.min(0.4, impactVel / 18));
        }
        return;
      }

      // Heavy Structure / Building Impact -> Velocity-scaled Crash Damage, Sparks & Camera Shake
      if (nowMs - lastImpactAt < 140) return;
      const q = new THREE.Quaternion(
        chassisBody.quaternion.x,
        chassisBody.quaternion.y,
        chassisBody.quaternion.z,
        chassisBody.quaternion.w,
      );
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const cn = ev.contact.ni;
      const normalFlip = ev.contact.bi === chassisBody ? 1 : -1;
      const hitDirDot = -(cn.x * normalFlip * fwd.x + cn.z * normalFlip * fwd.z);

      const outcome = classifyCollisionImpact(impactVel, hitDirDot);
      wallHitCount += 1;
      lastWallImpactVel = Number(impactVel.toFixed(2));
      // Prevent crashes from flipping or launching the car into the sky
      chassisBody.angularVelocity.x *= 0.08;
      chassisBody.angularVelocity.z *= 0.08;
      chassisBody.velocity.y = Math.min(chassisBody.velocity.y, 1.8);
      if (outcome.damageAdded > 0) {
        lastImpactAt = nowMs;
        collisionDamage = Math.min(100, collisionDamage + outcome.damageAdded);
        frontDamage = Math.min(1, frontDamage + outcome.frontHit);
        rearDamage = Math.min(1, rearDamage + outcome.rearHit);
        impactShake = Math.max(impactShake, outcome.shakeIntensity * 0.48);
        sparkTimer = Math.max(sparkTimer, outcome.heavyImpact ? 0.34 : 0.18);
        racingAudioService.playCollisionImpact(outcome.shakeIntensity);
      } else if (impactVel > 2.0 && nowMs - lastImpactAt > 200) {
        lastImpactAt = nowMs;
        impactShake = Math.max(impactShake, 0.12);
        racingAudioService.playCollisionImpact(0.22);
      }
    });

    const vehicle = new CANNON.RaycastVehicle({
      chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const wheelOptions = {
      radius: spec.wheelRadius,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      suspensionStiffness: spec.suspensionStiffness,
      suspensionRestLength: Math.max(0.38, spec.suspensionRestLength),
      frictionSlip: spec.frictionSlip,
      dampingRelaxation: 3.1,
      dampingCompression: spec.suspensionDamping,
      maxSuspensionForce: 115000,
      rollInfluence: spec.rollInfluence,
      axleLocal: new CANNON.Vec3(1, 0, 0),
      chassisConnectionPointLocal: new CANNON.Vec3(0, 0, 0),
      maxSuspensionTravel: 0.34,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
    };

    const ax = bw * 0.46;
    const frontZ = -bl * 0.31;
    const rearZ = bl * 0.31;
    const wy = 0.04;

    vehicle.addWheel({ ...wheelOptions, chassisConnectionPointLocal: new CANNON.Vec3(-ax, wy, frontZ) });
    vehicle.addWheel({ ...wheelOptions, chassisConnectionPointLocal: new CANNON.Vec3(ax, wy, frontZ) });
    vehicle.addWheel({ ...wheelOptions, chassisConnectionPointLocal: new CANNON.Vec3(-ax, wy, rearZ) });
    vehicle.addWheel({ ...wheelOptions, chassisConnectionPointLocal: new CANNON.Vec3(ax, wy, rearZ) });
    vehicle.addToWorld(physicsWorld);

    // Swap in London Heightfield + Spatial Window Wall Colliders as soon as london_physics.json resolves
    worldEnv.physicsReadyPromise
      .then((data) => {
        if (unmounted || !data) return;
        londonPhysData = data;
        physicsWorld.removeBody(fallbackGroundBody);
        const hfShape = new CANNON.Heightfield(data.heights, { elementSize: data.hfStep });
        const hfBody = new CANNON.Body({
          type: CANNON.Body.STATIC,
          material: groundPhysMat,
        });
        hfBody.addShape(hfShape);
        hfBody.position.set(data.hfMinX, 0, data.hfMaxZ);
        hfBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
        physicsWorld.addBody(hfBody);

        const spawnG = sampleLondonGroundHeight(data, chassisBody.position.x, chassisBody.position.z);
        if (chassisBody.position.y < spawnG + 0.35) {
          chassisBody.position.y = spawnG + spec.wheelRadius + spec.suspensionRestLength + 0.14;
        }
        for (const dp of dynamicProps) {
          const gy = sampleLondonGroundHeight(data, dp.spawnX, dp.spawnZ);
          dp.body.position.y = gy + dp.halfY + 0.02;
        }
        syncSpatialWindowColliders(chassisBody.position.x, chassisBody.position.z, true);
      })
      .catch(() => {});

    // 5. Keyboard & Pointer Event Listeners
    const keys: Record<string, boolean> = {};
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'KeyC' && !e.repeat) {
        onCycleCamRef.current();
      }
      keys[e.code] = true;
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    const clearKeys = () => {
      for (const k of Object.keys(keys)) keys[k] = false;
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearKeys);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = Math.max(1, container.clientHeight || 600);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // 6. State Trackers for Suspension, Drift Physics, Camera & Multiplayer Dead-Reckoning
    const remoteRigs = new Map<string, RemoteRigEntry>();
    const spawnFwdX = -Math.sin(spawn.rotY);
    const spawnFwdZ = -Math.cos(spawn.rotY);
    const camPosSmooth = new THREE.Vector3(spawn.x - spawnFwdX * 9.5, 4.4, spawn.z - spawnFwdZ * 9.5);
    const camLookSmooth = new THREE.Vector3(spawn.x, 1.3, spawn.z);

    let animId = 0;
    let lastTime = performance.now();
    let lastRenderAt = 0;
    let elapsedCycle = 28;
    let lastTelemetryPush = 0;
    let currentSteer = 0;
    let prevDriftFactor = 0;
    let wasNearEndpoint = false;
    let repairOrbitAngle = 0;
    let lastScreechSoundAt = 0;
    let lastSkidAt = 0;
    let prevForwardSpeedMs = 0;
    let smoothPitch = 0;
    let smoothRoll = 0;
    let prevYaw = spawn.rotY;

    const quatTmp = new THREE.Quaternion();
    const eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
    const posTmp = new THREE.Vector3();
    const forwardVecTmp = new THREE.Vector3();
    const rightVecTmp = new THREE.Vector3();
    const velVecTmp = new THREE.Vector3();
    const upCurTmp = new THREE.Vector3();
    const qCurTmp = new THREE.Quaternion();
    const qUprightTmp = new THREE.Quaternion();
    const yawOnlyTmp = new THREE.Euler(0, 0, 0, 'YXZ');
    const wheelOffsetsTmp: [number, number, number, number] = [0, 0, 0, 0];

    let stuckDurationSec = 0;
    let lastPerfReportAt = 0;
    let lastPhysicsMs = 0;
    let lastJsMs = 0;
    let lastPhysicsAt = 0;
    let lastRenderFrameAt = 0;
    let activeAnimLoops = 1;

    const recoverStuckVehicle = () => {
      const yaw = eulerTmp.y;
      const backX = Math.sin(yaw) * 1.8;
      const backZ = Math.cos(yaw) * 1.8;
      const nx = THREE.MathUtils.clamp(chassisBody.position.x + backX, -WORLD_HALF_EXTENT + 4, WORLD_HALF_EXTENT - 4);
      const nz = THREE.MathUtils.clamp(chassisBody.position.z + backZ, -WORLD_HALF_EXTENT + 4, WORLD_HALF_EXTENT - 4);
      const gy = worldEnv.getGroundHeightAt(nx, nz);
      chassisBody.position.set(nx, gy + spec.wheelRadius + spec.suspensionRestLength + 0.12, nz);
      chassisBody.velocity.set(0, 0, 0);
      chassisBody.angularVelocity.set(0, 0, 0);
      chassisBody.quaternion.setFromEuler(0, yaw, 0);
      stuckDurationSec = 0;
    };

    const animate = (now: number) => {
      const frameStartMs = performance.now();
      try {
        const rawDt = Math.max(0.001, (now - lastTime) / 1000);
        // Cap dt & substeps to maintain real-time speed on low-FPS GPUs without CPU spiral-of-death
        const dt = Math.min(isSoftwareWebGL ? 0.16 : 0.08, rawDt);
        lastTime = now;
        elapsedCycle += dt;

      const curPhase = phaseRef.current;
      const canDrive = curPhase === 'driving' || curPhase === 'final_drive' || curPhase === 'endpoint_approach';
      const isBroken = curPhase === 'breakdown' || curPhase === 'repair';

      const touch = touchControlsRef.current;
      const wantFwd = canDrive && (keys.KeyW || keys.ArrowUp || touch.throttle);
      const wantBack = canDrive && (keys.KeyS || keys.ArrowDown || touch.brake);
      const wantLeft = canDrive && (keys.KeyA || keys.ArrowLeft || touch.left);
      const wantRight = canDrive && (keys.KeyD || keys.ArrowRight || touch.right);
      const wantHandbrake = !canDrive || keys.Space || touch.handbrake;

      quatTmp.set(
        chassisBody.quaternion.x,
        chassisBody.quaternion.y,
        chassisBody.quaternion.z,
        chassisBody.quaternion.w,
      );
      const forwardVec = forwardVecTmp.set(0, 0, -1).applyQuaternion(quatTmp);
      const rightVec = rightVecTmp.set(1, 0, 0).applyQuaternion(quatTmp);
      const velVec = velVecTmp.set(chassisBody.velocity.x, 0, chassisBody.velocity.z);
      const forwardSpeedMs = velVec.dot(forwardVec);
      const lateralSpeedMs = velVec.dot(rightVec);
      const speedKmh = velVec.length() * 3.6;

      const wMode = normalizeWeatherMode(weatherModeRef.current);
      const isRain = wMode === 'rain' || (wMode === 'dynamic' && Math.floor(elapsedCycle / 50) % 2 === 1);
      const onRoad = isOnAsphaltRoad(chassisBody.position.x, chassisBody.position.z);
      const surfaceGrip = (onRoad ? 1.0 : 0.76) * (isRain ? 0.72 : 1.0);

      // Speed-adaptive steering (progressive turn-in with wheel-well clearance lock)
      const effectiveMaxSteer = Math.min(spec.maxSteerRad, 0.48);
      const steerTarget = wantLeft ? effectiveMaxSteer : wantRight ? -effectiveMaxSteer : 0;
      const speedSteerScale = THREE.MathUtils.clamp(1 - speedKmh / (spec.maxSpeedKmh * 1.28), 0.36, 1.0);
      currentSteer = THREE.MathUtils.lerp(currentSteer, steerTarget * speedSteerScale, Math.min(1, dt * 8.4));
      vehicle.setSteeringValue(currentSteer, 0);
      vehicle.setSteeringValue(currentSteer, 1);

      // Physical Slip-Angle Drift Calculation + Traction Control + Braking
      const driftRes = computeDriftPhysicsStep({
        dt,
        speedKmh,
        forwardSpeedMs,
        lateralSpeedMs,
        steerAngleRad: currentSteer,
        wantThrottle: wantFwd,
        wantHandbrake: canDrive && Boolean(wantHandbrake),
        prevDriftFactor,
        yawRate: chassisBody.angularVelocity.y,
      });
      prevDriftFactor = driftRes.nextDriftFactor;

      let engineForce = 0;
      let brakeForce = 0;
      let rearBrake = 0;

      const frontGrip = spec.frictionSlip * surfaceGrip * driftRes.frontGripMultiplier;
      const rearGrip = spec.frictionSlip * surfaceGrip * driftRes.rearGripMultiplier;

      if (!canDrive) {
        chassisBody.velocity.x *= 0.85;
        chassisBody.velocity.z *= 0.85;
        brakeForce = spec.brakeForce * 1.45;
        rearBrake = spec.brakeForce * 1.45;
      } else {
        rearBrake = spec.brakeForce * driftRes.rearBrakeScale;
        if (driftRes.counterSteerAssistTorque !== 0) {
          chassisBody.applyTorque(new CANNON.Vec3(0, driftRes.counterSteerAssistTorque, 0));
        }

        const speedRatio = THREE.MathUtils.clamp(speedKmh / spec.maxSpeedKmh, 0, 1);
        const torqueScale = 1.40 - speedRatio * 0.56;
        if (wantFwd && speedKmh < spec.maxSpeedKmh) {
          engineForce = spec.engineForce * torqueScale * (onRoad ? 1.0 : 0.82) * (isRain ? 0.90 : 1.0);
        } else if (wantBack) {
          if (forwardSpeedMs > 1.5) {
            brakeForce = spec.brakeForce * surfaceGrip;
            rearBrake = Math.max(rearBrake, spec.brakeForce * surfaceGrip);
          } else if (speedKmh < spec.maxSpeedKmh * 0.42) {
            engineForce = -spec.engineForce * 0.56;
          }
        }
      }

      vehicle.wheelInfos[0].frictionSlip = frontGrip;
      vehicle.wheelInfos[1].frictionSlip = frontGrip;
      vehicle.wheelInfos[2].frictionSlip = rearGrip;
      vehicle.wheelInfos[3].frictionSlip = rearGrip;

      vehicle.applyEngineForce(engineForce, 2);
      vehicle.applyEngineForce(engineForce, 3);
      vehicle.setBrake(brakeForce, 0);
      vehicle.setBrake(brakeForce, 1);
      vehicle.setBrake(rearBrake, 2);
      vehicle.setBrake(rearBrake, 3);

      syncSpatialWindowColliders(chassisBody.position.x, chassisBody.position.z, false);

      // Step Rigid-Body Physics World with bounded substep budget
      const physT0 = performance.now();
      physicsWorld.step(1 / 60, dt, isSoftwareWebGL ? 6 : 4);
      lastPhysicsMs = performance.now() - physT0;
      lastPhysicsAt = now;

      // Guard against NaN/Infinity physics corruption after extreme impacts
      if (
        !Number.isFinite(chassisBody.position.x) ||
        !Number.isFinite(chassisBody.position.y) ||
        !Number.isFinite(chassisBody.position.z) ||
        !Number.isFinite(chassisBody.velocity.x) ||
        !Number.isFinite(chassisBody.velocity.z)
      ) {
        chassisBody.position.set(spawn.x, spec.wheelRadius + spec.suspensionRestLength + 0.14, spawn.z);
        chassisBody.velocity.set(0, 0, 0);
        chassisBody.angularVelocity.set(0, 0, 0);
        chassisBody.quaternion.setFromEuler(0, spawn.rotY, 0);
      }

      // Anti-Flip & Self-Righting Stabilization (pre-allocated scratch objects)
      chassisBody.angularVelocity.x = THREE.MathUtils.clamp(chassisBody.angularVelocity.x, -0.35, 0.35);
      chassisBody.angularVelocity.z = THREE.MathUtils.clamp(chassisBody.angularVelocity.z, -0.35, 0.35);
      qCurTmp.set(
        chassisBody.quaternion.x,
        chassisBody.quaternion.y,
        chassisBody.quaternion.z,
        chassisBody.quaternion.w,
      );
      upCurTmp.set(0, 1, 0).applyQuaternion(qCurTmp);
      if (upCurTmp.y < 0.94) {
        yawOnlyTmp.setFromQuaternion(qCurTmp, 'YXZ');
        qUprightTmp.setFromEuler(yawOnlyTmp.set(0, yawOnlyTmp.y, 0, 'YXZ'));
        const blend = upCurTmp.y < 0.80 ? 0.55 : Math.min(1, dt * 12);
        qCurTmp.slerp(qUprightTmp, blend);
        chassisBody.quaternion.set(qCurTmp.x, qCurTmp.y, qCurTmp.z, qCurTmp.w);
        chassisBody.angularVelocity.x *= 0.2;
        chassisBody.angularVelocity.z *= 0.2;
      }

      // Stuck-Vehicle Watchdog + Manual 'R' Recovery
      if (canDrive && keys.KeyR) {
        keys.KeyR = false;
        recoverStuckVehicle();
      } else if (canDrive && wantFwd && speedKmh < 3 && (wallHitCount > 0 || upCurTmp.y < 0.9)) {
        stuckDurationSec += dt;
        if (stuckDurationSec > 2.2) {
          recoverStuckVehicle();
        }
      } else {
        stuckDurationSec = 0;
      }

      // Wake nearby dynamic props before impact proximity + sync awake movable props to Three.js meshes
      let movedProps = 0;
      for (const dp of dynamicProps) {
        const dx = dp.body.position.x - chassisBody.position.x;
        const dz = dp.body.position.z - chassisBody.position.z;
        if (dx * dx + dz * dz < 49 && dp.body.sleepState === CANNON.Body.SLEEPING) {
          dp.body.wakeUp();
        }
        if (Math.hypot(dp.body.position.x - dp.spawnX, dp.body.position.z - dp.spawnZ) > 0.25) {
          movedProps += 1;
        }
        if (dp.body.sleepState !== CANNON.Body.SLEEPING) {
          worldEnv.updateDynamicPropTransform(
            dp.id,
            dp.body.position.x,
            dp.body.position.y,
            dp.body.position.z,
            dp.body.quaternion.x,
            dp.body.quaternion.y,
            dp.body.quaternion.z,
            dp.body.quaternion.w,
          );
        }
      }

      // World Perimeter Safety Bounds Clamp
      chassisBody.position.x = THREE.MathUtils.clamp(chassisBody.position.x, -WORLD_HALF_EXTENT, WORLD_HALF_EXTENT);
      chassisBody.position.z = THREE.MathUtils.clamp(chassisBody.position.z, -WORLD_HALF_EXTENT, WORLD_HALF_EXTENT);
      const minGroundClamp = worldEnv.getGroundHeightAt(chassisBody.position.x, chassisBody.position.z) - 0.5;
      chassisBody.position.y = THREE.MathUtils.clamp(chassisBody.position.y, Math.max(-4.0, minGroundClamp), 32.0);

      // Sync Independent 4-Wheel Suspension Compression/Rebound
      const wheelContactSnapshot = vehicle.wheelInfos.map((wi) => Boolean(wi.isInContact));
      let avgWheelBottomY = 0;
      for (let i = 0; i < 4; i += 1) {
        vehicle.updateWheelTransform(i);
        const wi = vehicle.wheelInfos[i];
        const bottomY = wi.worldTransform.position.y - spec.wheelRadius;
        avgWheelBottomY += bottomY;
        const restRel = wi.suspensionLength - spec.suspensionRestLength;
        wheelOffsetsTmp[i] = THREE.MathUtils.clamp(-restRel * 0.35, -0.11, 0.11);
      }
      avgWheelBottomY *= 0.25;

      const groundY = worldEnv.getGroundHeightAt(chassisBody.position.x, chassisBody.position.z);
      const anyWheelContact = wheelContactSnapshot.some(Boolean);
      const targetRootY = anyWheelContact ? groundY : Math.max(groundY, avgWheelBottomY);
      const offRoadRipple = !onRoad && speedKmh > 12 ? Math.sin(elapsedCycle * 28) * 0.015 : 0;
      const nextRootY =
        myRig.root.position.y === 0
          ? targetRootY
          : THREE.MathUtils.lerp(myRig.root.position.y, targetRootY, Math.min(1, dt * 28));
      myRig.root.position.set(
        chassisBody.position.x,
        nextRootY + offRoadRipple,
        chassisBody.position.z,
      );
      const chassisBounceY = THREE.MathUtils.clamp((avgWheelBottomY - groundY) * 0.16, -0.055, 0.045);
      myRig.root.quaternion.set(
        chassisBody.quaternion.x,
        chassisBody.quaternion.y,
        chassisBody.quaternion.z,
        chassisBody.quaternion.w,
      );
      eulerTmp.setFromQuaternion(myRig.root.quaternion, 'YXZ');
      const yawRate = (eulerTmp.y - prevYaw) / dt;
      prevYaw = eulerTmp.y;

      // Weight Transfer Pitch/Roll
      const accelMs2 = (forwardSpeedMs - prevForwardSpeedMs) / dt;
      prevForwardSpeedMs = forwardSpeedMs;
      const pitchTarget = THREE.MathUtils.clamp(-accelMs2 * 0.0032, -0.052, 0.052);
      const rollTarget = THREE.MathUtils.clamp(lateralSpeedMs * 0.010 - currentSteer * 0.058, -0.092, 0.092);
      smoothPitch = THREE.MathUtils.lerp(smoothPitch, pitchTarget, Math.min(1, dt * 8));
      smoothRoll = THREE.MathUtils.lerp(smoothRoll, rollTarget, Math.min(1, dt * 8));

      // Actual Slip-Triggered Drift Smoke, Skidmarks & Tire Audio
      const isDrifting = driftRes.isDrifting && wheelContactSnapshot[2] && wheelContactSnapshot[3];
      if (isDrifting && presetCfg.tireEffects) {
        if (now - lastScreechSoundAt > 240) {
          racingAudioService.playTireScreech();
          lastScreechSoundAt = now;
        }
        if (now - lastSkidAt > 42) {
          lastSkidAt = now;
          const rOff = new THREE.Vector3(0, 0, bl * 0.31).applyQuaternion(myRig.root.quaternion);
          const sideL = rightVec.clone().multiplyScalar(-ax);
          const sideR = rightVec.clone().multiplyScalar(ax);
          worldEnv.emitSkidMark(myRig.root.position.x + rOff.x + sideL.x, myRig.root.position.z + rOff.z + sideL.z, eulerTmp.y);
          worldEnv.emitSkidMark(myRig.root.position.x + rOff.x + sideR.x, myRig.root.position.z + rOff.z + sideR.z, eulerTmp.y);
        }
      }

      impactShake = Math.max(0, impactShake - dt * 1.45);
      sparkTimer = Math.max(0, sparkTimer - dt);

      racingAudioService.setRainActive(isRain);
      const nightFactor = worldEnv.update(dt, elapsedCycle, isRain, myRig.root.position, wMode, camera);

      updateCarRigVisuals(myRig, dt, {
        speedKmh: forwardSpeedMs < -0.5 ? -speedKmh : speedKmh,
        steeringAngle: currentSteer,
        isBraking: Boolean(wantBack || (canDrive && wantHandbrake)),
        isDamaged: isBroken,
        nightFactor,
        isDrifting,
        isRain,
        frontDamage,
        rearDamage,
        collisionDamage,
        sparkIntensity: sparkTimer,
        pitchRad: smoothPitch,
        rollRad: smoothRoll,
        chassisBounceY,
        wheelOffsetsY: wheelOffsetsTmp,
        wheelBaseRadius: spec.wheelRadius,
        repairProgress: isBroken ? repairRef.current : undefined,
      });

      racingAudioService.updateEngine({
        speedKmh,
        throttle: Boolean(wantFwd),
        braking: Boolean(wantBack || wantHandbrake),
        isDamaged: isBroken,
      });

      const nearEnd = isPlayerWithinEndpoint(myRig.root.position.x, myRig.root.position.z);
      if (nearEnd !== wasNearEndpoint) {
        wasNearEndpoint = nearEnd;
        onEndpointRef.current(nearEnd);
      }

      // 4-Mode AAA Camera Controller with Speed FOV, Drift Side-Lag, Shake & Anti-Clip
      const mode = cameraModeRef.current % 4;
      const targetFov = mode === 2 ? 72 : THREE.MathUtils.clamp(62 + (speedKmh / spec.maxSpeedKmh) * 13, 62, 75);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 6));
        camera.updateProjectionMatrix();
      }
      if (myRig.nameSprite) {
        myRig.nameSprite.visible = mode !== 2 && !isBroken;
      }

      if (isBroken) {
        repairOrbitAngle += dt * 0.45;
        const radius = 5.2;
        const desiredEye = resolveCameraCollision(
          myRig.root.position,
          new THREE.Vector3(
            myRig.root.position.x + Math.sin(repairOrbitAngle) * radius,
            myRig.root.position.y + 2.1,
            myRig.root.position.z + Math.cos(repairOrbitAngle) * radius,
          ),
          worldEnv.colliders.length > 0 && activeWindowColliders.length > 0 ? activeWindowColliders : worldEnv.colliders,
        );
        camPosSmooth.lerp(desiredEye, Math.min(1, dt * 5));
        camLookSmooth.lerp(
          new THREE.Vector3(myRig.root.position.x, myRig.root.position.y + 0.85, myRig.root.position.z),
          Math.min(1, dt * 8),
        );
      } else {
        const fwd = forwardVec;
        const velAlign = velVec.lengthSq() > 16 ? velVec.clone().normalize() : fwd;
        if (mode === 2) {
          const camY = spec.id === 'suv' ? 1.92 : spec.id === 'amg_gt3' ? 1.52 : 1.56;
          const camZ = spec.id === 'amg_gt3' ? -0.54 : -0.34;
          const driverLocal = new THREE.Vector3(-0.44, camY, camZ);
          const eye = driverLocal.applyQuaternion(myRig.root.quaternion).add(myRig.root.position);
          const lookFwd = new THREE.Vector3(-0.44, spec.id === 'suv' ? 1.80 : 1.40, -24)
            .applyQuaternion(myRig.root.quaternion)
            .add(myRig.root.position);
          camPosSmooth.copy(eye);
          camLookSmooth.copy(lookFwd);
        } else if (mode === 3) {
          const sideSweep = Math.sin(elapsedCycle * 0.35) * 5.2;
          const rawEye = myRig.root.position
            .clone()
            .sub(velAlign.clone().multiplyScalar(10.2))
            .add(rightVec.clone().multiplyScalar(sideSweep))
            .add(new THREE.Vector3(0, 2.95, 0));
          const safeEye = resolveCameraCollision(
            myRig.root.position,
            rawEye,
            activeWindowColliders.length > 0 ? activeWindowColliders : worldEnv.colliders,
          );
          camPosSmooth.lerp(safeEye, Math.min(1, dt * 6));
          camLookSmooth.lerp(
            myRig.root.position.clone().add(fwd.clone().multiplyScalar(5.2)).add(new THREE.Vector3(0, 1.35, 0)),
            Math.min(1, dt * 8),
          );
        } else {
          const dist = mode === 1 ? 7.0 : 10.4;
          const height = mode === 1 ? 2.65 : 3.75;
          const followDir = fwd.clone().lerp(velAlign, 0.38).normalize();
          const driftLag = isDrifting ? rightVec.clone().multiplyScalar(THREE.MathUtils.clamp(-lateralSpeedMs * 0.14, -1.2, 1.2)) : new THREE.Vector3();
          const rawEye = myRig.root.position
            .clone()
            .sub(followDir.multiplyScalar(dist))
            .add(driftLag)
            .add(new THREE.Vector3(0, height, 0));
          const safeEye = resolveCameraCollision(
            myRig.root.position,
            rawEye,
            activeWindowColliders.length > 0 ? activeWindowColliders : worldEnv.colliders,
          );
          camPosSmooth.lerp(safeEye, Math.min(1, dt * 9.5));
          camLookSmooth.lerp(
            myRig.root.position.clone().add(fwd.clone().multiplyScalar(5.5)).add(new THREE.Vector3(0, 1.02, 0)),
            Math.min(1, dt * 11),
          );
        }
      }

      if (impactShake > 0.01) {
        camera.position.set(
          camPosSmooth.x + (Math.random() - 0.5) * impactShake,
          camPosSmooth.y + (Math.random() - 0.5) * impactShake * 0.7,
          camPosSmooth.z + (Math.random() - 0.5) * impactShake,
        );
      } else {
        camera.position.copy(camPosSmooth);
      }
      camera.lookAt(camLookSmooth);

      // Synchronized Remote Multiplayer Vehicles (Nearest 18 in 3D for 50-player performance + Smooth 60fps Velocity Integration + Wall/Road Clamp + Physical Car-to-Car Colliders)
      const activeRemoteList = remoteVehiclesPropRef ? remoteVehiclesPropRef.current : remoteListRef.current;
      const interested = filterInterestedVehicles(
        { x: myRig.root.position.x, z: myRig.root.position.z },
        activeRemoteList,
        myPlayerId,
        380,
        18,
      );
      const seenRemote = new Set<string>();
      const perfNow = performance.now();
      for (const rv of interested) {
        seenRemote.add(rv.playerId);
        const remoteSpec = CAR_SPECS[rv.carType] ?? CAR_SPECS.sports;
        let entry = remoteRigs.get(rv.playerId);
        if (!entry) {
          const rig = buildRacingCarRig(
            rv.carType,
            rv.carColor,
            rv.studentName || 'Opponent',
            false,
            presetCfg.clearcoat,
            presetCfg.shadows && !isSoftwareWebGL,
          );
          const initGroundY = worldEnv.getGroundHeightAt(rv.posX, rv.posZ);
          rig.root.position.set(rv.posX, initGroundY, rv.posZ);
          scene.add(rig.root);
          entry = {
            rig,
            colliderBody: null,
            simPos: new THREE.Vector3(rv.posX, initGroundY, rv.posZ),
            targetPos: new THREE.Vector3(rv.posX, initGroundY, rv.posZ),
            targetQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rv.rotY, 0, 'YXZ')),
            telemetry: rv,
            velX: rv.velX ?? 0,
            velZ: rv.velZ ?? 0,
            lastPacketAtPerf: perfNow,
            lastRotY: rv.rotY,
            yawRate: rv.yawRate ?? 0,
          };
          remoteRigs.set(rv.playerId, entry);
        }

        const hasNewPacket =
          rv.updatedAt !== entry.telemetry.updatedAt ||
          rv.posX !== entry.telemetry.posX ||
          rv.posZ !== entry.telemetry.posZ;
        if (hasNewPacket) {
          const dyaw = Math.abs(rv.rotY - entry.lastRotY);
          entry.lastRotY = rv.rotY;
          entry.yawRate = rv.yawRate ?? THREE.MathUtils.lerp(entry.yawRate, dyaw / Math.max(0.016, dt), Math.min(1, dt * 8));
          entry.telemetry = rv;
          entry.velX = rv.velX ?? 0;
          entry.velZ = rv.velZ ?? 0;
          entry.lastPacketAtPerf = perfNow;
          const packetGroundY = worldEnv.getGroundHeightAt(rv.posX, rv.posZ);
          const packetY = rv.posY > packetGroundY + 0.55 ? rv.posY : packetGroundY;
          entry.simPos.set(rv.posX, packetY, rv.posZ);
        }

        // Continuous velocity integration between packets (immune to clock skew; capped at 450ms coast with gentle damping)
        const sincePacketMs = perfNow - entry.lastPacketAtPerf;
        if (sincePacketMs < 450 && (Math.abs(entry.velX) > 0.05 || Math.abs(entry.velZ) > 0.05)) {
          const damp = sincePacketMs > 200 ? 0.96 : 1;
          entry.simPos.x += entry.velX * dt * damp;
          entry.simPos.z += entry.velZ * dt * damp;
        }

        let predX = entry.simPos.x;
        let predZ = entry.simPos.z;
        const pad = remoteSpec.chassisSize[0] * 0.42;
        for (const c of worldEnv.colliders) {
          if (c.isRiver) continue;
          if (predX > c.minX - pad && predX < c.maxX + pad && predZ > c.minZ - pad && predZ < c.maxZ + pad) {
            const dLeft = Math.abs(predX - (c.minX - pad));
            const dRight = Math.abs(c.maxX + pad - predX);
            const dTop = Math.abs(predZ - (c.minZ - pad));
            const dBot = Math.abs(c.maxZ + pad - predZ);
            const m = Math.min(dLeft, dRight, dTop, dBot);
            if (m === dLeft) predX = c.minX - pad;
            else if (m === dRight) predX = c.maxX + pad;
            else if (m === dTop) predZ = c.minZ - pad;
            else predZ = c.maxZ + pad;
          }
        }
        entry.simPos.x = predX;
        entry.simPos.z = predZ;
        const predGroundY = worldEnv.getGroundHeightAt(predX, predZ);
        const targetY = entry.telemetry.posY > predGroundY + 0.55 ? entry.telemetry.posY : predGroundY;
        entry.simPos.y = targetY;
        entry.targetPos.copy(entry.simPos);
        entry.targetQuat.setFromEuler(new THREE.Euler(0, entry.telemetry.rotY, 0, 'YXZ'));

        entry.rig.root.position.lerp(entry.targetPos, Math.min(1, dt * 16));
        entry.rig.root.quaternion.slerp(entry.targetQuat, Math.min(1, dt * 16));

        // Maintain physical Cannon kinematic body when opponent is within 95m so cars collide instead of overlapping
        const distSqToMe =
          (entry.rig.root.position.x - chassisBody.position.x) ** 2 +
          (entry.rig.root.position.z - chassisBody.position.z) ** 2;
        if (distSqToMe < 95 * 95) {
          if (!entry.colliderBody) {
            const [rw, rh, rl] = remoteSpec.chassisSize;
            const rb = new CANNON.Body({
              type: CANNON.Body.KINEMATIC,
              material: wallPhysMat,
              shape: new CANNON.Box(new CANNON.Vec3(rw * 0.44, rh * 0.46, rl * 0.47)),
            });
            physicsWorld.addBody(rb);
            entry.colliderBody = rb;
          }
          entry.colliderBody.position.set(
            entry.rig.root.position.x,
            entry.rig.root.position.y + remoteSpec.chassisSize[1] * 0.52 + remoteSpec.wheelRadius * 0.35,
            entry.rig.root.position.z,
          );
          entry.colliderBody.quaternion.set(
            entry.rig.root.quaternion.x,
            entry.rig.root.quaternion.y,
            entry.rig.root.quaternion.z,
            entry.rig.root.quaternion.w,
          );
        } else if (entry.colliderBody && distSqToMe > 105 * 105) {
          physicsWorld.removeBody(entry.colliderBody);
          entry.colliderBody = null;
        }

        updateCarRigVisuals(entry.rig, dt, {
          speedKmh: rv.speedKmh,
          steeringAngle: rv.steeringAngle,
          isBraking: rv.isBraking,
          isDamaged: rv.isDamaged,
          nightFactor,
          isDrifting: rv.isDrifting ?? (rv.speedKmh > 45 && (Math.abs(rv.steeringAngle) > 0.25 || entry.yawRate > 0.9)),
          isRain,
          frontDamage: rv.frontDamage ?? 0,
          rearDamage: rv.rearDamage ?? 0,
          collisionDamage: rv.collisionDamage ?? 0,
          wheelBaseRadius: remoteSpec.wheelRadius,
        });
      }

      for (const [pid, entry] of remoteRigs.entries()) {
        if (!seenRemote.has(pid)) {
          if (entry.colliderBody) {
            physicsWorld.removeBody(entry.colliderBody);
            entry.colliderBody = null;
          }
          scene.remove(entry.rig.root);
          entry.rig.dispose();
          remoteRigs.delete(pid);
        }
      }

      (window as unknown as Record<string, unknown>).__owrDebug = {
        phase: curPhase,
        canDrive,
        wantFwd,
        wantHandbrake,
        isDrifting,
        driftFactor: Number(driftRes.nextDriftFactor.toFixed(3)),
        slipAngleRad: Number(driftRes.slipAngleRad.toFixed(3)),
        cameraMode: mode,
        graphicsPreset: effectivePreset,
        weatherMode: wMode,
        speedKmh: Math.round(speedKmh),
        inContact: wheelContactSnapshot,
        wheelOffsetsY: wheelOffsetsTmp.map((v) => Number(v.toFixed(3))),
        posX: chassisBody.position.x,
        posZ: chassisBody.position.z,
        posY: chassisBody.position.y,
        yawRad: Number(eulerTmp.y.toFixed(3)),
        collisionDamage: Math.round(collisionDamage),
        frontDamage: Number(frontDamage.toFixed(2)),
        rearDamage: Number(rearDamage.toFixed(2)),
        collidersCount: worldEnv.colliders.length,
        activeCollidersCount: activeStaticColliders.length,
        wallHitCount,
        lastWallImpactVel,
        dynamicPropsCount: dynamicProps.length,
        dynamicPropsMoved: movedProps,
        dynamicPropsHitCount,
        frames: Math.round(elapsedCycle * 60),
      };

      const { gear: gearStr, rpmRatio } = computeMultiGearRpm(
        speedKmh,
        spec.maxSpeedKmh,
        Boolean(wantFwd),
        Boolean(wantBack && forwardSpeedMs <= 0.2),
      );
      if (now - lastTelemetryPush >= 50) {
        lastTelemetryPush = now;
        const gearNum = gearStr === 'R' ? -1 : gearStr === 'N' ? 0 : Number(gearStr);
        onTelemetryRef.current({
          posX: Number(myRig.root.position.x.toFixed(2)),
          posY: Number(myRig.root.position.y.toFixed(2)),
          posZ: Number(myRig.root.position.z.toFixed(2)),
          rotY: Number(eulerTmp.y.toFixed(3)),
          velX: Number(chassisBody.velocity.x.toFixed(2)),
          velZ: Number(chassisBody.velocity.z.toFixed(2)),
          yawRate: Number(yawRate.toFixed(3)),
          speedKmh: Math.round(speedKmh),
          gear: gearNum,
          rpmRatio: Number(rpmRatio.toFixed(2)),
          steeringAngle: Number(currentSteer.toFixed(3)),
          isBraking: Boolean(wantBack || (canDrive && wantHandbrake)),
          isDrifting,
          collisionDamage: Math.round(collisionDamage),
          frontDamage: Number(frontDamage.toFixed(2)),
          rearDamage: Number(rearDamage.toFixed(2)),
        });
      }

      posTmp.copy(myRig.root.position);
      const isModalIdle = curPhase === 'question' || curPhase === 'breakdown' || curPhase === 'completed';
      const minIntervalMs = isModalIdle ? 1500 : isSoftwareWebGL ? 75 : 0;
      const shouldRender =
        (typeof document === 'undefined' || !document.hidden || elapsedCycle < 28.2) &&
        (minIntervalMs === 0 || now - lastRenderAt >= minIntervalMs);
      if (shouldRender) {
        lastRenderAt = now;
        lastRenderFrameAt = now;
        renderer.render(scene, camera);
      }

      lastJsMs = performance.now() - frameStartMs;
      const govRes = governor.recordFrame(rawDt * 1000, now);
      if (govRes.changed) {
        applyResolutionAndQuality(govRes.preset, govRes.resolutionScale);
        onDetectedPresetRef.current?.(govRes.preset);
      }

      const memInfo = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      const memoryMb = memInfo ? Number((memInfo.usedJSHeapSize / (1024 * 1024)).toFixed(1)) : null;

      if (onPerfTickRef.current && now - lastPerfReportAt >= 450) {
        lastPerfReportAt = now;
        onPerfTickRef.current({
          fps: govRes.stats.fps,
          avgFps: govRes.stats.avgFps,
          low1Fps: govRes.stats.low1Fps,
          frameTimeMs: govRes.stats.avgFrameMs,
          physicsMs: Number(lastPhysicsMs.toFixed(2)),
          jsMs: Number(lastJsMs.toFixed(2)),
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          activeObjects: scene.children.length,
          memoryMb,
          preset: effectivePreset,
          resolutionScale: governor.resolutionScale,
        });
      }

      const dbgObj = (window as unknown as Record<string, unknown>).__owrDebug as Record<string, unknown> | undefined;
      if (dbgObj) {
        dbgObj.fps = govRes.stats.fps;
        dbgObj.avgFps = govRes.stats.avgFps;
        dbgObj.low1Fps = govRes.stats.low1Fps;
        dbgObj.frameTimeMs = govRes.stats.avgFrameMs;
        dbgObj.physicsMs = Number(lastPhysicsMs.toFixed(2));
        dbgObj.jsMs = Number(lastJsMs.toFixed(2));
        dbgObj.drawCalls = renderer.info.render.calls;
        dbgObj.triangles = renderer.info.render.triangles;
        dbgObj.resolutionScale = governor.resolutionScale;
        dbgObj.lastRenderFrameAt = Math.round(lastRenderFrameAt);
        dbgObj.lastPhysicsAt = Math.round(lastPhysicsAt);
        dbgObj.activeAnimLoops = activeAnimLoops;
      }
      } catch (loopErr) {
        console.error('[OWR ANIMATION LOOP RECOVERED]', loopErr);
      } finally {
        if (!unmounted) {
          animId = window.requestAnimationFrame(animate);
        }
      }
    };

    const onBeforeUnload = () => {
      try {
        renderer.forceContextLoss();
      } catch {
        // ignore
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    racingAudioService.startEngine();
    animId = window.requestAnimationFrame(animate);

    return () => {
      unmounted = true;
      activeAnimLoops = 0;
      applyQualityInPlaceRef.current = null;
      window.cancelAnimationFrame(animId);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearKeys);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('beforeunload', onBeforeUnload);
      racingAudioService.stopEngine();
      racingAudioService.setRainActive(false);
      myRig.dispose();
      savedPoseRef.current = {
        x: chassisBody.position.x,
        y: chassisBody.position.y,
        z: chassisBody.position.z,
        qx: chassisBody.quaternion.x,
        qy: chassisBody.quaternion.y,
        qz: chassisBody.quaternion.z,
        qw: chassisBody.quaternion.w,
      };
      for (const entry of remoteRigs.values()) {
        if (entry.colliderBody) physicsWorld.removeBody(entry.colliderBody);
        entry.rig.dispose();
      }
      worldEnv.dispose();
      try {
        renderer.dispose();
        renderer.forceContextLoss();
      } catch {
        // ignore
      }
    };
  }, [myPlayerId, myName, myCarType, myCarColor, spawnIndex, touchControlsRef]);

  useEffect(() => {
    if (!autoQuality) {
      applyQualityInPlaceRef.current?.(requestedPreset, true);
    }
  }, [requestedPreset, autoQuality]);

  return <div ref={containerRef} className="w-full h-full relative" data-testid="owr-3d-canvas" />;
};
