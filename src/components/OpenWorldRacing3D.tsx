import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  CAR_SPECS,
  GRAPHICS_PRESETS,
  WORLD_HALF_EXTENT,
  computeGearFromSpeed,
  filterInterestedVehicles,
  getRacingSpawnTransform,
  isOnAsphaltRoad,
  isPlayerWithinEndpoint,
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
import { buildOpenWorldCity, type CityCollider } from '../three/racingWorldBuilder';
import { racingAudioService } from '../services/racingAudioService';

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
  highQuality?: boolean;
  repairProgress: { tire: boolean; engine: boolean; suspension: boolean };
  remoteVehicles: RacingVehicleTelemetry[];
  touchControlsRef: React.MutableRefObject<TouchControlState>;
  onCycleCamera: () => void;
  onTelemetryTick: (t: {
    posX: number;
    posY: number;
    posZ: number;
    rotY: number;
    speedKmh: number;
    gear: number;
    steeringAngle: number;
    isBraking: boolean;
  }) => void;
  onNearEndpointChange: (near: boolean) => void;
}

interface RemoteRigEntry {
  rig: RacingCarRig;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  telemetry: RacingVehicleTelemetry;
  lastRotY: number;
  yawRate: number;
}

/**
 * Prevents external chase / cinematic cameras from clipping inside city buildings or below ground.
 */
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
    if (py > 26) continue;
    for (const col of colliders) {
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
  highQuality = true,
  repairProgress,
  remoteVehicles,
  touchControlsRef,
  onCycleCamera,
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

  phaseRef.current = phase;
  cameraModeRef.current = cameraMode;
  weatherModeRef.current = weatherMode;
  repairRef.current = repairProgress;
  remoteListRef.current = remoteVehicles;
  onCycleCamRef.current = onCycleCamera;
  onTelemetryRef.current = onTelemetryTick;
  onEndpointRef.current = onNearEndpointChange;

  const requestedPreset: RacingGraphicsPreset =
    graphicsPreset ?? (highQuality ? 'high' : 'low');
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

    // 1. Hardware-Adaptive AAA WebGL Renderer (Filmic ToneMapping + Shadows)
    const rawCfg = GRAPHICS_PRESETS[requestedPreset] ?? GRAPHICS_PRESETS.high;
    const renderer = new THREE.WebGLRenderer({
      antialias: rawCfg.antialias,
      powerPreference: 'high-performance',
    });
    const glCtx = renderer.getContext();
    const dbgExt = glCtx.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbgExt ? String(glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftwareWebGL = /swiftshader|llvmpipe|software|basic render/i.test(rendererStr);

    const effectivePreset: RacingGraphicsPreset =
      isSoftwareWebGL && (requestedPreset === 'high' || requestedPreset === 'ultra')
        ? 'medium'
        : requestedPreset;
    const presetCfg = GRAPHICS_PRESETS[effectivePreset];
    const enableShadows = presetCfg.shadows && !isSoftwareWebGL;

    renderer.setPixelRatio(isSoftwareWebGL ? 0.85 : Math.min(window.devicePixelRatio || 1, presetCfg.pixelRatioMax));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    renderer.shadowMap.enabled = enableShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.tabIndex = 0;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 600),
      0.2,
      presetCfg.maxDrawDist,
    );

    // 2. Build AAA City Environment (Blender Architectural Towers, PBR Asphalt, Dynamic PMREM & Weather)
    const worldEnv = buildOpenWorldCity(scene, {
      renderer,
      graphicsPreset: enableShadows ? effectivePreset : (effectivePreset === 'low' ? 'low' : 'medium'),
    });

    // 3. Build Detailed Blender Player Vehicle Rig (no floating name badge blocking center sightline for local player)
    const myRig = buildRacingCarRig(
      myCarType,
      myCarColor,
      undefined,
      effectivePreset !== 'low' && !isSoftwareWebGL,
      presetCfg.clearcoat,
      enableShadows,
    );
    scene.add(myRig.root);

    // 4. CANNON-ES Heavy RaycastVehicle Physics Simulation
    const physicsWorld = new CANNON.World({
      gravity: new CANNON.Vec3(0, -14.8, 0),
    });
    physicsWorld.broadphase = new CANNON.SAPBroadphase(physicsWorld);
    physicsWorld.defaultContactMaterial.friction = 0.28;

    const groundBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Box(new CANNON.Vec3(650, 1, 650)),
    });
    groundBody.position.set(0, -1, 0);
    physicsWorld.addBody(groundBody);

    // Physical Road Speed Bump Ridges along main boulevards so suspension visibly compresses & rebounds
    const bumpShape = new CANNON.Box(new CANNON.Vec3(11, 0.042, 0.48));
    for (const bz of [-180, -60, 60, 180]) {
      for (const bx of [-120, 0, 120]) {
        const bump = new CANNON.Body({ type: CANNON.Body.STATIC, shape: bumpShape });
        bump.position.set(bx, 0.018, bz);
        physicsWorld.addBody(bump);
      }
    }

    const [bw, bh, bl] = spec.chassisSize;
    const chassisShape = new CANNON.Box(new CANNON.Vec3(bw * 0.45, bh * 0.44, bl * 0.48));
    const chassisBody = new CANNON.Body({
      mass: spec.massKg,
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

    // 6. State Trackers for Suspension, Drift Marks, Weight Transfer & Camera Smoothing
    const remoteRigs = new Map<string, RemoteRigEntry>();
    const camPosSmooth = new THREE.Vector3(spawn.x, 4.4, spawn.z + 9.5);
    const camLookSmooth = new THREE.Vector3(spawn.x, 1.3, spawn.z);

    let animId = 0;
    let lastTime = performance.now();
    let lastRenderAt = 0;
    let elapsedCycle = 28;
    let lastTelemetryPush = 0;
    let currentSteer = 0;
    let wasNearEndpoint = false;
    let repairOrbitAngle = 0;
    let lastScreechSoundAt = 0;
    let lastSkidAt = 0;
    let prevForwardSpeedMs = 0;
    let smoothPitch = 0;
    let smoothRoll = 0;
    let cockpitWasSet = false;

    const eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
    const quatTmp = new THREE.Quaternion();
    const posTmp = new THREE.Vector3();
    const wheelOffsetsTmp: [number, number, number, number] = [0, 0, 0, 0];

    const animate = (now: number) => {
      const rawDt = Math.max(0.001, (now - lastTime) / 1000);
      const dt = Math.min(0.10, rawDt);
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
      const forwardVec = new THREE.Vector3(0, 0, -1).applyQuaternion(quatTmp);
      const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(quatTmp);
      const velVec = new THREE.Vector3(chassisBody.velocity.x, 0, chassisBody.velocity.z);
      const forwardSpeedMs = velVec.dot(forwardVec);
      const lateralSpeedMs = velVec.dot(rightVec);
      const speedKmh = velVec.length() * 3.6;

      const wMode = weatherModeRef.current;
      const isRain = wMode === 'rain' || (wMode === 'dynamic' && Math.floor(elapsedCycle / 50) % 2 === 1);
      const onRoad = isOnAsphaltRoad(chassisBody.position.x, chassisBody.position.z);
      const surfaceGrip = (onRoad ? 1.0 : 0.78) * (isRain ? 0.76 : 1.0);

      // Speed-adaptive realistic steering
      const steerTarget = wantLeft ? spec.maxSteerRad : wantRight ? -spec.maxSteerRad : 0;
      const speedSteerScale = THREE.MathUtils.clamp(1 - speedKmh / (spec.maxSpeedKmh * 1.32), 0.38, 1.0);
      currentSteer = THREE.MathUtils.lerp(currentSteer, steerTarget * speedSteerScale, Math.min(1, dt * 8.0));
      vehicle.setSteeringValue(currentSteer, 0);
      vehicle.setSteeringValue(currentSteer, 1);

      // Torque curve & progressive rear-wheel slip drifting
      let engineForce = 0;
      let brakeForce = 0;
      let rearBrake = 0;

      const frontGrip = spec.frictionSlip * surfaceGrip;
      let rearGrip = spec.frictionSlip * surfaceGrip;
      let isDrifting = false;

      if (!canDrive) {
        chassisBody.velocity.x *= 0.85;
        chassisBody.velocity.z *= 0.85;
        brakeForce = spec.brakeForce * 1.45;
        rearBrake = spec.brakeForce * 1.45;
      } else if (wantHandbrake && speedKmh > 12) {
        // When holding throttle + handbrake, drop rear lateral traction smoothly without stalling momentum
        rearBrake = wantFwd ? spec.brakeForce * 0.24 : spec.brakeForce * 1.25;
        rearGrip = spec.frictionSlip * surfaceGrip * 0.34;
        isDrifting = Math.abs(lateralSpeedMs) > 1.8 || Math.abs(currentSteer) > 0.12;
      } else if (Math.abs(lateralSpeedMs) > 4.6 && speedKmh > 55) {
        // High-speed natural lateral oversteer slip
        rearGrip = spec.frictionSlip * surfaceGrip * 0.62;
        isDrifting = true;
      }

      vehicle.wheelInfos[0].frictionSlip = frontGrip;
      vehicle.wheelInfos[1].frictionSlip = frontGrip;
      vehicle.wheelInfos[2].frictionSlip = rearGrip;
      vehicle.wheelInfos[3].frictionSlip = rearGrip;

      if (canDrive) {
        const speedRatio = THREE.MathUtils.clamp(speedKmh / spec.maxSpeedKmh, 0, 1);
        const torqueScale = 1.38 - speedRatio * 0.58;
        if (wantFwd && speedKmh < spec.maxSpeedKmh) {
          engineForce = spec.engineForce * torqueScale * (onRoad ? 1.0 : 0.82);
        } else if (wantBack) {
          if (forwardSpeedMs > 1.5) {
            brakeForce = spec.brakeForce * surfaceGrip;
            rearBrake = spec.brakeForce * surfaceGrip;
          } else if (speedKmh < spec.maxSpeedKmh * 0.42) {
            engineForce = -spec.engineForce * 0.56;
          }
        }
      }

      vehicle.applyEngineForce(engineForce, 2);
      vehicle.applyEngineForce(engineForce, 3);
      vehicle.setBrake(brakeForce, 0);
      vehicle.setBrake(brakeForce, 1);
      vehicle.setBrake(rearBrake, 2);
      vehicle.setBrake(rearBrake, 3);

      // Step Physics
      physicsWorld.step(1 / 60, dt, 6);

      // Resolve City Collisions cleanly
      const carRadius = Math.max(bw, bl) * 0.44;
      const cx = chassisBody.position.x;
      const cz = chassisBody.position.z;
      for (const col of worldEnv.colliders) {
        const nearestX = Math.max(col.minX, Math.min(col.maxX, cx));
        const nearestZ = Math.max(col.minZ, Math.min(col.maxZ, cz));
        const dx = cx - nearestX;
        const dz = cz - nearestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < carRadius * carRadius) {
          const dist = Math.sqrt(distSq) || 0.001;
          const overlap = carRadius - dist;
          const nx = dx / dist;
          const nz = dz / dist;
          chassisBody.position.x += nx * overlap;
          chassisBody.position.z += nz * overlap;
          chassisBody.velocity.x *= -0.28;
          chassisBody.velocity.z *= -0.28;
        }
      }

      chassisBody.position.x = THREE.MathUtils.clamp(chassisBody.position.x, -WORLD_HALF_EXTENT, WORLD_HALF_EXTENT);
      chassisBody.position.z = THREE.MathUtils.clamp(chassisBody.position.z, -WORLD_HALF_EXTENT, WORLD_HALF_EXTENT);
      chassisBody.position.y = THREE.MathUtils.clamp(chassisBody.position.y, 0.25, 4.0);

      // Sync Independent 4-Wheel Suspension Compression/Rebound from CANNON RaycastVehicle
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

      // Ground off-road micro-roughness vibration for authentic tactile feedback
      const offRoadRipple = !onRoad && speedKmh > 12 ? Math.sin(elapsedCycle * 28) * 0.018 : 0;
      myRig.root.position.set(
        chassisBody.position.x,
        Math.max(0, avgWheelBottomY) + offRoadRipple,
        chassisBody.position.z,
      );
      myRig.root.quaternion.set(
        chassisBody.quaternion.x,
        chassisBody.quaternion.y,
        chassisBody.quaternion.z,
        chassisBody.quaternion.w,
      );
      eulerTmp.setFromQuaternion(myRig.root.quaternion, 'YXZ');

      // Weight Transfer: Pitch on Braking/Accel & Roll on Cornering Lateral G
      const accelMs2 = (forwardSpeedMs - prevForwardSpeedMs) / dt;
      prevForwardSpeedMs = forwardSpeedMs;
      const pitchTarget = THREE.MathUtils.clamp(-accelMs2 * 0.0028, -0.045, 0.045);
      const rollTarget = THREE.MathUtils.clamp(lateralSpeedMs * 0.009 - currentSteer * 0.055, -0.085, 0.085);
      smoothPitch = THREE.MathUtils.lerp(smoothPitch, pitchTarget, Math.min(1, dt * 8));
      smoothRoll = THREE.MathUtils.lerp(smoothRoll, rollTarget, Math.min(1, dt * 8));

      // Audio & Persistent Tire Skidmarks during Drifting
      if (isDrifting && presetCfg.tireEffects) {
        if (now - lastScreechSoundAt > 240) {
          racingAudioService.playTireScreech();
          lastScreechSoundAt = now;
        }
        if (now - lastSkidAt > 45) {
          lastSkidAt = now;
          const rOff = new THREE.Vector3(0, 0, bl * 0.31).applyQuaternion(myRig.root.quaternion);
          const sideL = rightVec.clone().multiplyScalar(-ax);
          const sideR = rightVec.clone().multiplyScalar(ax);
          worldEnv.emitSkidMark(myRig.root.position.x + rOff.x + sideL.x, myRig.root.position.z + rOff.z + sideL.z, eulerTmp.y);
          worldEnv.emitSkidMark(myRig.root.position.x + rOff.x + sideR.x, myRig.root.position.z + rOff.z + sideR.z, eulerTmp.y);
        }
      }

      racingAudioService.setRainActive(isRain);
      const nightFactor = worldEnv.update(dt, elapsedCycle, isRain, myRig.root.position, wMode);

      updateCarRigVisuals(myRig, dt, {
        speedKmh: forwardSpeedMs < -0.5 ? -speedKmh : speedKmh,
        steeringAngle: currentSteer,
        isBraking: Boolean(wantBack || wantHandbrake),
        isDamaged: isBroken,
        nightFactor,
        isDrifting,
        pitchRad: smoothPitch,
        rollRad: smoothRoll,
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

      // 4-Mode AAA Camera Controller with Speed FOV Boost & Wall Anti-Clip
      const mode = cameraModeRef.current % 4;
      const targetFov = mode === 2 ? 72 : THREE.MathUtils.clamp(62 + (speedKmh / spec.maxSpeedKmh) * 12, 62, 74);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 6));
        camera.updateProjectionMatrix();
      }

      // Hide floating local player nameplate inside cockpit view cleanly
      if (myRig.nameSprite) {
        myRig.nameSprite.visible = mode !== 2 && !isBroken;
      }

      if (isBroken) {
        cockpitWasSet = false;
        repairOrbitAngle += dt * 0.45;
        const radius = 5.2;
        const desiredEye = resolveCameraCollision(
          myRig.root.position,
          new THREE.Vector3(
            myRig.root.position.x + Math.sin(repairOrbitAngle) * radius,
            myRig.root.position.y + 2.1,
            myRig.root.position.z + Math.cos(repairOrbitAngle) * radius,
          ),
          worldEnv.colliders,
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
          // Cockpit Driver View (eye seated inside Blender cabin behind rotating steering wheel!)
          const driverLocal = new THREE.Vector3(-0.35, spec.id === 'suv' ? 1.32 : 0.96, 0.14);
          const eye = driverLocal.applyQuaternion(myRig.root.quaternion).add(myRig.root.position);
          const lookFwd = new THREE.Vector3(-0.35, spec.id === 'suv' ? 1.24 : 0.90, -18)
            .applyQuaternion(myRig.root.quaternion)
            .add(myRig.root.position);
          camPosSmooth.copy(eye);
          camLookSmooth.copy(lookFwd);
          cockpitWasSet = true;
        } else if (mode === 3) {
          // Cinematic Dynamic Low Tracking Angle
          const sideSweep = Math.sin(elapsedCycle * 0.35) * 4.5;
          const rawEye = myRig.root.position
            .clone()
            .sub(velAlign.clone().multiplyScalar(7.6))
            .add(rightVec.clone().multiplyScalar(sideSweep))
            .add(new THREE.Vector3(0, 2.2, 0));
          const safeEye = resolveCameraCollision(myRig.root.position, rawEye, worldEnv.colliders);
          if (cockpitWasSet) camPosSmooth.copy(safeEye);
          else camPosSmooth.lerp(safeEye, Math.min(1, dt * 6));
          camLookSmooth.lerp(
            myRig.root.position.clone().add(fwd.clone().multiplyScalar(4.5)).add(new THREE.Vector3(0, 0.95, 0)),
            Math.min(1, dt * 8),
          );
          cockpitWasSet = false;
        } else {
          // 0 = Standard Third-Person Chase | 1 = Close Detail Chase
          const dist = mode === 1 ? 5.2 : 7.8;
          const height = mode === 1 ? 1.95 : 2.85;
          const followDir = fwd.clone().lerp(velAlign, 0.32).normalize();
          const rawEye = myRig.root.position
            .clone()
            .sub(followDir.multiplyScalar(dist))
            .add(new THREE.Vector3(0, height, 0));
          const safeEye = resolveCameraCollision(myRig.root.position, rawEye, worldEnv.colliders);
          if (cockpitWasSet) camPosSmooth.copy(safeEye);
          else camPosSmooth.lerp(safeEye, Math.min(1, dt * 9.5));
          camLookSmooth.lerp(
            myRig.root.position.clone().add(fwd.clone().multiplyScalar(5.5)).add(new THREE.Vector3(0, 1.02, 0)),
            Math.min(1, dt * 11),
          );
          cockpitWasSet = false;
        }
      }

      camera.position.copy(camPosSmooth);
      camera.lookAt(camLookSmooth);

      // Synchronized Remote Multiplayer Vehicles (with smooth interpolation & inferred local effects)
      const interested = filterInterestedVehicles(
        { x: myRig.root.position.x, z: myRig.root.position.z },
        remoteListRef.current,
        myPlayerId,
        460,
      );
      const seenRemote = new Set<string>();
      for (const rv of interested) {
        seenRemote.add(rv.playerId);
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
          rig.root.position.set(rv.posX, rv.posY, rv.posZ);
          scene.add(rig.root);
          entry = {
            rig,
            targetPos: new THREE.Vector3(rv.posX, rv.posY, rv.posZ),
            targetQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rv.rotY, 0, 'YXZ')),
            telemetry: rv,
            lastRotY: rv.rotY,
            yawRate: 0,
          };
          remoteRigs.set(rv.playerId, entry);
        }
        const dyaw = Math.abs(rv.rotY - entry.lastRotY);
        entry.lastRotY = rv.rotY;
        entry.yawRate = THREE.MathUtils.lerp(entry.yawRate, dyaw / Math.max(0.016, dt), Math.min(1, dt * 8));
        entry.telemetry = rv;
        entry.targetPos.set(rv.posX, rv.posY, rv.posZ);
        entry.targetQuat.setFromEuler(new THREE.Euler(0, rv.rotY, 0, 'YXZ'));

        entry.rig.root.position.lerp(entry.targetPos, Math.min(1, dt * 13));
        entry.rig.root.quaternion.slerp(entry.targetQuat, Math.min(1, dt * 13));
        const remoteSpec = CAR_SPECS[rv.carType] ?? CAR_SPECS.sports;
        updateCarRigVisuals(entry.rig, dt, {
          speedKmh: rv.speedKmh,
          steeringAngle: rv.steeringAngle,
          isBraking: rv.isBraking,
          isDamaged: rv.isDamaged,
          nightFactor,
          isDrifting: rv.speedKmh > 45 && (Math.abs(rv.steeringAngle) > 0.25 || entry.yawRate > 0.9),
          wheelBaseRadius: remoteSpec.wheelRadius,
        });
      }

      for (const [pid, entry] of remoteRigs.entries()) {
        if (!seenRemote.has(pid)) {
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
        cameraMode: mode,
        graphicsPreset: effectivePreset,
        speedKmh: Math.round(speedKmh),
        inContact: wheelContactSnapshot,
        wheelOffsetsY: wheelOffsetsTmp.map((v) => Number(v.toFixed(3))),
        posZ: chassisBody.position.z,
        posY: chassisBody.position.y,
        frames: Math.round(elapsedCycle * 60),
      };

      if (now - lastTelemetryPush >= 50) {
        lastTelemetryPush = now;
        const gearStr = computeGearFromSpeed(speedKmh, wantBack && forwardSpeedMs <= 0.2);
        const gearNum = gearStr === 'R' ? -1 : gearStr === 'N' ? 0 : Number(gearStr);
        onTelemetryRef.current({
          posX: Number(myRig.root.position.x.toFixed(2)),
          posY: Number(myRig.root.position.y.toFixed(2)),
          posZ: Number(myRig.root.position.z.toFixed(2)),
          rotY: Number(eulerTmp.y.toFixed(3)),
          speedKmh: Math.round(speedKmh),
          gear: gearNum,
          steeringAngle: Number(currentSteer.toFixed(3)),
          isBraking: Boolean(wantBack || wantHandbrake),
        });
      }

      posTmp.copy(myRig.root.position);
      const isModalIdle = curPhase === 'question' || curPhase === 'completed';
      const minIntervalMs = isModalIdle ? 250 : isSoftwareWebGL ? 65 : 0;
      const shouldRender =
        (typeof document === 'undefined' || !document.hidden || elapsedCycle < 28.2) &&
        (minIntervalMs === 0 || now - lastRenderAt >= minIntervalMs);
      if (shouldRender) {
        lastRenderAt = now;
        renderer.render(scene, camera);
      }
      animId = window.requestAnimationFrame(animate);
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
      for (const entry of remoteRigs.values()) entry.rig.dispose();
      worldEnv.dispose();
      try {
        renderer.dispose();
        renderer.forceContextLoss();
      } catch {
        // ignore
      }
    };
  }, [myPlayerId, myName, myCarType, myCarColor, spawnIndex, requestedPreset, touchControlsRef]);

  // Suppress unused variable warning for wheelRestBase if kept clean
  void 0;

  return <div ref={containerRef} className="w-full h-full relative" data-testid="owr-3d-canvas" />;
};
