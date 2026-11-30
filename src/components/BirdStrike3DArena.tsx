import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  BLUE_FORTRESS_X,
  BLUE_SLINGSHOT_ORIGIN,
  BirdPhysicsSimulation,
  ORANGE_FORTRESS_X,
  ORANGE_SLINGSHOT_ORIGIN,
  computeTrajectoryPoints,
} from '../three/birdPhysicsWorld';
import { animateBirdRig, buildStylizedBirdRig, type StylizedBirdRig } from '../three/birdMesh';
import { disposeObject3D } from '../three/characterMesh';
import { audioService } from '../services/audioService';
import type {
  BirdAmmoToken,
  BirdLaunchEvent,
  BuildingBlockSnapshot,
  SatTeamId,
} from '../types/game';

interface BirdStrike3DArenaProps {
  myTeam: SatTeamId;
  myPlayerId: string;
  phase: 'lobby' | 'playing' | 'attack_phase' | 'finished' | 'abandoned';
  blocks: BuildingBlockSnapshot[];
  launches: BirdLaunchEvent[];
  availableBird: BirdAmmoToken | null;
  cameraViewMode: 'auto' | 'overview' | 'slingshot';
  onLaunchBird: (
    birdId: string,
    origin: [number, number, number],
    velocity: [number, number, number]
  ) => void;
  onResolveLaunch: (launchId: string, updatedBlocks: BuildingBlockSnapshot[]) => void;
}

function createFortressBlockTexture(
  baseHex: string,
  crackLevel: 0 | 1 | 2
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle ashlar masonry block border
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 122, 122);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, 112, 112);

  if (crackLevel >= 1) {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(22, 18);
    ctx.lineTo(54, 48);
    ctx.lineTo(44, 82);
    ctx.lineTo(86, 108);
    ctx.stroke();
  }
  if (crackLevel >= 2) {
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(104, 16);
    ctx.lineTo(68, 56);
    ctx.lineTo(88, 92);
    ctx.lineTo(30, 112);
    ctx.stroke();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
    ctx.fillRect(46, 46, 36, 36);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSlingshotMesh(team: SatTeamId): {
  group: THREE.Group;
  forkLeftTip: THREE.Vector3;
  forkRightTip: THREE.Vector3;
} {
  const isBlue = team === 'BLUE';
  const accentHex = isBlue ? 0x38bdf8 : 0xfbbf24;
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x78350f,
    roughness: 0.72,
    metalness: 0.08,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: isBlue ? 0x1e3a8a : 0x7c2d12,
    roughness: 0.35,
    metalness: 0.65,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });

  const group = new THREE.Group();
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.36, 20), metalMat);
  plinth.position.y = 0.18;
  plinth.receiveShadow = true;

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.35, 14), woodMat);
  stem.position.y = 0.95;
  stem.castShadow = true;

  // Y-Fork angled sideways along Z so band stretches cleanly in X/Y
  const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.05, 12), woodMat);
  armL.position.set(0, 1.92, -0.42);
  armL.rotation.x = -0.38;
  armL.castShadow = true;

  const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.05, 12), woodMat);
  armR.position.set(0, 1.92, 0.42);
  armR.rotation.x = 0.38;
  armR.castShadow = true;

  const capL = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 8, 16), trimMat);
  capL.rotation.y = Math.PI / 2;
  capL.position.set(0, 2.35, -0.58);
  const capR = capL.clone();
  capR.position.z = 0.58;

  group.add(plinth, stem, armL, armR, capL, capR);

  return {
    group,
    forkLeftTip: new THREE.Vector3(0, 2.35, -0.58),
    forkRightTip: new THREE.Vector3(0, 2.35, 0.58),
  };
}

export function BirdStrike3DArena({
  myTeam,
  myPlayerId,
  phase,
  blocks,
  launches,
  availableBird,
  cameraViewMode,
  onLaunchBird,
  onResolveLaunch,
}: BirdStrike3DArenaProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [dragHud, setDragHud] = useState<{ active: boolean; powerPercent: number; angleDeg: number }>({
    active: false,
    powerPercent: 0,
    angleDeg: 0,
  });
  const [flightStatusText, setFlightStatusText] = useState<string | null>(null);

  const propsRef = useRef({
    myTeam,
    myPlayerId,
    phase,
    blocks,
    launches,
    availableBird,
    cameraViewMode,
    onLaunchBird,
    onResolveLaunch,
  });
  propsRef.current = {
    myTeam,
    myPlayerId,
    phase,
    blocks,
    launches,
    availableBird,
    cameraViewMode,
    onLaunchBird,
    onResolveLaunch,
  };

  const replayedLaunchesRef = useRef<Set<string>>(new Set());
  const physicsRef = useRef<BirdPhysicsSimulation | null>(null);
  const lastBlocksStampRef = useRef<string>('');

  // Reset tracked launches if starting a brand new match
  useEffect(() => {
    if (launches.length === 0) {
      replayedLaunchesRef.current.clear();
    }
  }, [launches.length]);

  // Keep physics engine synced whenever authoritative remote block updates arrive
  useEffect(() => {
    const stamp = blocks
      .map((b) => `${b.id}:${b.hp}:${b.destroyed ? 1 : 0}:${Math.round(b.pos[0] * 10)}`)
      .join('|');
    if (stamp !== lastBlocksStampRef.current && physicsRef.current) {
      lastBlocksStampRef.current = stamp;
      physicsRef.current.syncFromSnapshots(blocks);
    }
  }, [blocks]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(300, host.clientWidth || 800);
    const height = Math.max(240, host.clientHeight || 440);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Soft daylight sky dome (low glare, natural clarity)
    const skyGeo = new THREE.SphereGeometry(120, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x0b2545) },
        uMid: { value: new THREE.Color(0x1d4e89) },
        uHorizon: { value: new THREE.Color(0x7ec8e3) },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        varying vec3 vPos;
        void main() {
          float h = normalize(vPos).y;
          vec3 col = mix(uHorizon, uMid, smoothstep(-0.08, 0.28, h));
          col = mix(col, uTop, smoothstep(0.28, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));
    scene.fog = new THREE.FogExp2(0x1d4e89, 0.0085);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    camera.position.set(0, 11.2, 41.5);
    camera.lookAt(0, 2.0, 0);

    // Balanced lighting with crisp shadows
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.85);
    const sun = new THREE.DirectionalLight(0xfffbeb, 1.35);
    sun.position.set(14, 24, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 70;
    sun.shadow.camera.left = -26;
    sun.shadow.camera.right = 26;
    sun.shadow.camera.top = 14;
    sun.shadow.camera.bottom = -12;
    scene.add(hemi, sun);

    // Ground & Wide Valley Battleground Deck
    const turf = new THREE.Mesh(
      new THREE.BoxGeometry(140, 16, 70),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85, metalness: 0.05 })
    );
    turf.position.set(0, -8.0, 0);
    turf.receiveShadow = true;

    const stoneDeck = new THREE.Mesh(
      new THREE.BoxGeometry(52, 0.14, 7.6),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.15 })
    );
    stoneDeck.position.set(0, 0.01, 0);
    stoneDeck.receiveShadow = true;

    // Team Zone pads under fortresses
    const bluePad = new THREE.Mesh(
      new RoundedBoxGeometry(6.4, 0.2, 5.2, 2, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.45 })
    );
    bluePad.position.set(BLUE_FORTRESS_X, 0.0, 0);
    bluePad.receiveShadow = true;

    const orangePad = new THREE.Mesh(
      new RoundedBoxGeometry(6.4, 0.2, 5.2, 2, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.45 })
    );
    orangePad.position.set(ORANGE_FORTRESS_X, 0.0, 0);
    orangePad.receiveShadow = true;

    const divider = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.16, 10),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5 })
    );
    divider.position.set(0, 0.02, 0);

    scene.add(turf, stoneDeck, bluePad, orangePad, divider);

    // Distant stylized background plateaus
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const hill = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 5.4, 7 + Math.abs(i) * 1.4, 7),
        new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.9 })
      );
      hill.position.set(i * 9.5, -2.2, -16 - Math.abs(i) * 2.5);
      scene.add(hill);
    }

    // Twin Slingshots
    const blueSling = buildSlingshotMesh('BLUE');
    blueSling.group.position.set(BLUE_SLINGSHOT_ORIGIN[0], 0, BLUE_SLINGSHOT_ORIGIN[2]);
    const orangeSling = buildSlingshotMesh('ORANGE');
    orangeSling.group.position.set(ORANGE_SLINGSHOT_ORIGIN[0], 0, ORANGE_SLINGSHOT_ORIGIN[2]);
    scene.add(blueSling.group, orangeSling.group);

    // Elastic Rubber Bands for active player's slingshot
    const bandMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.6 });
    const bandGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 8);
    const bandLMesh = new THREE.Mesh(bandGeo, bandMat);
    const bandRMesh = new THREE.Mesh(bandGeo, bandMat);
    bandLMesh.visible = false;
    bandRMesh.visible = false;
    scene.add(bandLMesh, bandRMesh);

    const updateRubberBand = (
      band: THREE.Mesh,
      fromWorld: THREE.Vector3,
      toWorld: THREE.Vector3
    ) => {
      const dist = fromWorld.distanceTo(toWorld);
      if (dist < 0.02) {
        band.visible = false;
        return;
      }
      band.visible = true;
      band.position.copy(fromWorld).add(toWorld).multiplyScalar(0.5);
      band.scale.set(1, dist, 1);
      band.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        toWorld.clone().sub(fromWorld).normalize()
      );
    };

    // Predicted Dotted Trajectory Spheres
    const trajGroup = new THREE.Group();
    const trajDots: THREE.Mesh[] = [];
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.88,
    });
    for (let i = 0; i < 34; i++) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.14 - i * 0.0024, 10, 10), dotMat);
      dot.visible = false;
      trajGroup.add(dot);
      trajDots.push(dot);
    }
    scene.add(trajGroup);

    // Fortress Block Meshes + Damage Textures
    const texBlue0 = createFortressBlockTexture('#2563eb', 0);
    const texBlue1 = createFortressBlockTexture('#1d4ed8', 1);
    const texBlue2 = createFortressBlockTexture('#1e3a8a', 2);
    const texOrange0 = createFortressBlockTexture('#ea580c', 0);
    const texOrange1 = createFortressBlockTexture('#c2410c', 1);
    const texOrange2 = createFortressBlockTexture('#7c2d12', 2);

    const blockMeshMap = new Map<string, THREE.Mesh>();
    const createOrSyncBlockMeshes = (snaps: BuildingBlockSnapshot[]) => {
      for (const s of snaps) {
        let mesh = blockMeshMap.get(s.id);
        if (!mesh) {
          const isCore = s.id.endsWith('_core');
          const isCrate = s.id.includes('Crate') || s.id.includes('crate');
          const geo = new RoundedBoxGeometry(
            s.halfExtents[0] * 2,
            s.halfExtents[1] * 2,
            s.halfExtents[2] * 2,
            2,
            0.04
          );
          const baseTex = s.team === 'BLUE' ? texBlue0 : texOrange0;
          const mat = isCore
            ? new THREE.MeshStandardMaterial({
                color: s.team === 'BLUE' ? 0x38bdf8 : 0xfbbf24,
                emissive: s.team === 'BLUE' ? 0x0284c7 : 0xd97706,
                emissiveIntensity: 0.65,
                roughness: 0.25,
              })
            : isCrate
            ? new THREE.MeshStandardMaterial({
                color: 0xd97706,
                roughness: 0.72,
                metalness: 0.08,
              })
            : new THREE.MeshStandardMaterial({
                map: baseTex ?? undefined,
                roughness: 0.52,
                metalness: 0.18,
              });
          mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          scene.add(mesh);
          blockMeshMap.set(s.id, mesh);
        }

        mesh.visible = !s.destroyed;
        mesh.position.set(s.pos[0], s.pos[1], s.pos[2]);
        mesh.quaternion.set(s.quat[0], s.quat[1], s.quat[2], s.quat[3]);

        if (!s.id.endsWith('_core') && !s.id.includes('Crate') && !s.id.includes('crate')) {
          const ratio = s.hp / Math.max(1, s.maxHp);
          const mat = mesh.material as THREE.MeshStandardMaterial;
          const nextTex =
            s.team === 'BLUE'
              ? ratio < 0.38
                ? texBlue2
                : ratio < 0.75
                ? texBlue1
                : texBlue0
              : ratio < 0.38
              ? texOrange2
              : ratio < 0.75
              ? texOrange1
              : texOrange0;
          if (nextTex && mat.map !== nextTex) {
            mat.map = nextTex;
            mat.needsUpdate = true;
          }
        }
      }
    };

    createOrSyncBlockMeshes(propsRef.current.blocks);

    // Particle burst sparks on building impacts
    interface ParticleBurst {
      mesh: THREE.Mesh;
      vel: THREE.Vector3;
      life: number;
    }
    const bursts: ParticleBurst[] = [];
    const sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);

    const spawnImpactSparks = (pt: [number, number, number], team: SatTeamId, count = 10) => {
      if (bursts.length >= 45) return;
      const capped = Math.min(count, 45 - bursts.length);
      const col = team === 'BLUE' ? 0x38bdf8 : 0xfb923c;
      for (let i = 0; i < capped; i++) {
        const mesh = new THREE.Mesh(
          sparkGeo,
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? col : 0xfef08a })
        );
        mesh.position.set(pt[0], pt[1], pt[2]);
        scene.add(mesh);
        bursts.push({
          mesh,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 9,
            2 + Math.random() * 6,
            (Math.random() - 0.5) * 9
          ),
          life: 0.7 + Math.random() * 0.4,
        });
      }
    };

    // Physics Engine Instance
    let lastImpactSfxTime = 0;
    const physics = new BirdPhysicsSimulation(propsRef.current.blocks, (evt) => {
      spawnImpactSparks(evt.point, evt.team, 8);
      const now = performance.now();
      if (now - lastImpactSfxTime > 90) {
        lastImpactSfxTime = now;
        audioService.playBuildingImpact(evt.intensity);
      }
    });
    physicsRef.current = physics;

    // Bird rigs for idle slingshot display AND active projectile flight
    const aimBirdRig: Record<SatTeamId, StylizedBirdRig> = {
      BLUE: buildStylizedBirdRig('BLUE'),
      ORANGE: buildStylizedBirdRig('ORANGE'),
    };
    aimBirdRig.BLUE.root.rotation.y = Math.PI / 2;
    aimBirdRig.ORANGE.root.rotation.y = -Math.PI / 2;
    aimBirdRig.BLUE.root.visible = false;
    aimBirdRig.ORANGE.root.visible = false;
    scene.add(aimBirdRig.BLUE.root, aimBirdRig.ORANGE.root);

    let activeFlightRig: StylizedBirdRig | null = null;
    let activeLaunch: {
      launch: BirdLaunchEvent;
      elapsed: number;
      impactPlayed: boolean;
    } | null = null;

    // Interactive Mouse & Touch Slingshot Drag State
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const dragHitPoint = new THREE.Vector3();

    let isDraggingSlingshot = false;
    let dragPullVec = new THREE.Vector3(0, 0, 0);
    let lastStretchSfx = 0;

    const getMySlingshotVec = () => {
      const o = propsRef.current.myTeam === 'BLUE' ? BLUE_SLINGSHOT_ORIGIN : ORANGE_SLINGSHOT_ORIGIN;
      return new THREE.Vector3(o[0], o[1], o[2]);
    };

    const computeLaunchVelocityFromPull = (pull: THREE.Vector3): [number, number, number] => {
      const team = propsRef.current.myTeam;
      const forwardSign = team === 'BLUE' ? 1 : -1;
      // Spring-calibrated slingshot vector aiming across the 27.5m arena span
      const inv = pull.clone().multiplyScalar(-1);
      if (inv.x * forwardSign < 0.25) {
        inv.x = forwardSign * Math.max(0.4, Math.abs(inv.x));
      }
      const kHoriz = 7.45;
      const kVert = 6.2;
      const vx = THREE.MathUtils.clamp(inv.x * kHoriz, -25, 25);
      const vy = THREE.MathUtils.clamp(inv.y * kVert + 1.4, 2.0, 15.5);
      const vz = THREE.MathUtils.clamp(inv.z * 3.4, -3.5, 3.5);
      return [vx, vy, vz];
    };

    const updatePointerFromEvent = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      raycaster.setFromCamera(pointerNdc, camera);
      return raycaster.ray.intersectPlane(dragPlane, dragHitPoint) !== null;
    };

    const onPointerDown = (e: PointerEvent) => {
      const pr = propsRef.current;
      if (pr.phase !== 'attack_phase' || !pr.availableBird || activeLaunch) return;
      if (!updatePointerFromEvent(e)) return;

      const origin = getMySlingshotVec();
      const dist = dragHitPoint.distanceTo(origin);
      // Generous grab radius for effortless mouse/touch aiming
      if (dist <= 5.5) {
        isDraggingSlingshot = true;
        try {
          renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // ignore if synthetic pointer
        }
        dragPullVec.set(0, 0, 0);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDraggingSlingshot) return;
      if (!updatePointerFromEvent(e)) return;

      const origin = getMySlingshotVec();
      const forwardSign = propsRef.current.myTeam === 'BLUE' ? 1 : -1;
      const rawOffset = dragHitPoint.clone().sub(origin);

      // Clamp pull vector safely on shooter's back side
      if (rawOffset.x * forwardSign > -0.25) {
        rawOffset.x = -forwardSign * 0.25;
      }
      const maxPull = 3.1;
      if (rawOffset.length() > maxPull) {
        rawOffset.normalize().multiplyScalar(maxPull);
      }
      rawOffset.y = THREE.MathUtils.clamp(rawOffset.y, -1.7, 1.4);
      rawOffset.z = THREE.MathUtils.clamp(rawOffset.z, -1.2, 1.2);
      dragPullVec.copy(rawOffset);

      const powerPct = Math.min(100, Math.round((dragPullVec.length() / maxPull) * 100));
      const vel = computeLaunchVelocityFromPull(dragPullVec);
      const horiz = Math.max(0.01, Math.hypot(vel[0], vel[2]));
      const angleDeg = Math.round((Math.atan2(vel[1], horiz) * 180) / Math.PI);
      setDragHud({ active: true, powerPercent: powerPct, angleDeg });

      const now = performance.now();
      if (now - lastStretchSfx > 140 && powerPct > 15) {
        lastStretchSfx = now;
        audioService.playSlingshotStretch(powerPct / 100);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDraggingSlingshot) return;
      isDraggingSlingshot = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setDragHud({ active: false, powerPercent: 0, angleDeg: 0 });
      trajDots.forEach((d) => {
        d.visible = false;
      });

      const pr = propsRef.current;
      if (!pr.availableBird || dragPullVec.length() < 0.45) {
        dragPullVec.set(0, 0, 0);
        return;
      }

      const originVec = getMySlingshotVec();
      const birdSpawn: [number, number, number] = [
        originVec.x + dragPullVec.x,
        Math.max(0.7, originVec.y + dragPullVec.y),
        originVec.z + dragPullVec.z,
      ];
      const vel = computeLaunchVelocityFromPull(dragPullVec);
      dragPullVec.set(0, 0, 0);

      audioService.playBirdLaunch();
      pr.onLaunchBird(pr.availableBird.id, birdSpawn, vel);
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    let rafId = 0;
    const clock = new THREE.Clock();
    const camTargetPos = new THREE.Vector3(0, 10.5, 29);
    const camTargetLook = new THREE.Vector3(0, 2.2, 0);
    const currentLookAt = new THREE.Vector3(0, 2.2, 0);

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;
      const pr = propsRef.current;

      // Check for newly arrived multiplayer launches to animate & simulate
      if (!activeLaunch) {
        const nextUnreplayed = pr.launches.find(
          (l) => !replayedLaunchesRef.current.has(l.launchId) && !l.resolved
        );
        if (nextUnreplayed) {
          replayedLaunchesRef.current.add(nextUnreplayed.launchId);
          physics.syncFromSnapshots(pr.blocks);
          physics.spawnBirdProjectile(
            nextUnreplayed.origin,
            nextUnreplayed.velocity,
            nextUnreplayed.targetTeam
          );

          if (activeFlightRig) {
            scene.remove(activeFlightRig.root);
            disposeObject3D(activeFlightRig.root);
          }
          activeFlightRig = buildStylizedBirdRig(nextUnreplayed.shooterTeam);
          activeFlightRig.root.scale.setScalar(1.05);
          scene.add(activeFlightRig.root);

          activeLaunch = {
            launch: nextUnreplayed,
            elapsed: 0,
            impactPlayed: false,
          };
          setFlightStatusText(`${nextUnreplayed.shooterName} launched a Bird Strike!`);
        }
      }

      // Step physics if shot is active or blocks recently disturbed
      if (activeLaunch) {
        activeLaunch.elapsed += dt;
        physics.step(dt);
        const snaps = physics.getSnapshots();
        createOrSyncBlockMeshes(snaps);

        const pose = physics.getActiveBirdPose();
        if (pose && activeFlightRig) {
          activeFlightRig.root.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
          const v = new THREE.Vector3(pose.vel[0], pose.vel[1], pose.vel[2]);
          if (v.lengthSq() > 0.25) {
            const lookTarget = activeFlightRig.root.position.clone().add(v);
            activeFlightRig.root.lookAt(lookTarget);
          }
          const nearEnemy =
            activeLaunch.launch.targetTeam === 'BLUE' ? pose.pos[0] < -13 : pose.pos[0] > 13;
          animateBirdRig(
            activeFlightRig,
            nearEnemy && activeLaunch.elapsed > 1.3 ? 'impact' : 'flying',
            t,
            0,
            prefersReduced
          );
        }

        if (physics.isShotSettled(activeLaunch.elapsed)) {
          const finishedLaunch = activeLaunch.launch;
          const finalSnaps = physics.getSnapshots();
          physics.clearBirdProjectile();

          if (activeFlightRig) {
            scene.remove(activeFlightRig.root);
            disposeObject3D(activeFlightRig.root);
            activeFlightRig = null;
          }
          activeLaunch = null;
          setFlightStatusText(null);

          // Authoritative shooter commits resulting building damage & snapshots to multiplayer state
          if (finishedLaunch.shooterId === pr.myPlayerId) {
            const targetBefore = finishedLaunch.targetTeam === 'BLUE' ? pr.blocks.filter((b) => b.team === 'BLUE' && !b.destroyed).length : pr.blocks.filter((b) => b.team === 'ORANGE' && !b.destroyed).length;
            const targetAfter = finalSnaps.filter((b) => b.team === finishedLaunch.targetTeam && !b.destroyed).length;
            if (targetAfter < targetBefore) {
              audioService.playBuildingCollapse();
            }
            pr.onResolveLaunch(finishedLaunch.launchId, finalSnaps);
          }
        }
      } else {
        createOrSyncBlockMeshes(pr.blocks);
      }

      // Slingshot waiting Bird visualization & Trajectory dots
      const showAimBird = pr.phase === 'attack_phase' && Boolean(pr.availableBird) && !activeLaunch;
      const myOrigin = pr.myTeam === 'BLUE' ? BLUE_SLINGSHOT_ORIGIN : ORANGE_SLINGSHOT_ORIGIN;
      const mySling = pr.myTeam === 'BLUE' ? blueSling : orangeSling;

      aimBirdRig.BLUE.root.visible = showAimBird && pr.myTeam === 'BLUE';
      aimBirdRig.ORANGE.root.visible = showAimBird && pr.myTeam === 'ORANGE';

      if (showAimBird) {
        const activeRig = aimBirdRig[pr.myTeam];
        const pullPos = new THREE.Vector3(
          myOrigin[0] + dragPullVec.x,
          Math.max(0.75, myOrigin[1] + dragPullVec.y),
          myOrigin[2] + dragPullVec.z
        );
        activeRig.root.position.copy(pullPos);
        const pullNorm = Math.min(1, dragPullVec.length() / 3.1);
        animateBirdRig(activeRig, isDraggingSlingshot ? 'aiming' : 'idle', t, pullNorm, prefersReduced);

        if (isDraggingSlingshot && dragPullVec.length() > 0.25) {
          const leftForkWorld = mySling.forkLeftTip.clone().add(mySling.group.position);
          const rightForkWorld = mySling.forkRightTip.clone().add(mySling.group.position);
          updateRubberBand(bandLMesh, leftForkWorld, pullPos);
          updateRubberBand(bandRMesh, rightForkWorld, pullPos);

          const vel = computeLaunchVelocityFromPull(dragPullVec);
          const pts = computeTrajectoryPoints([pullPos.x, pullPos.y, pullPos.z], vel);
          for (let i = 0; i < trajDots.length; i++) {
            if (i < pts.length) {
              trajDots[i].visible = true;
              trajDots[i].position.set(pts[i][0], pts[i][1], pts[i][2]);
            } else {
              trajDots[i].visible = false;
            }
          }
        } else {
          bandLMesh.visible = false;
          bandRMesh.visible = false;
          trajDots.forEach((d) => {
            d.visible = false;
          });
        }
      } else {
        bandLMesh.visible = false;
        bandRMesh.visible = false;
        trajDots.forEach((d) => {
          d.visible = false;
        });
      }

      // Impact particle update
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.life -= dt;
        if (b.life <= 0) {
          scene.remove(b.mesh);
          (b.mesh.material as THREE.Material).dispose();
          bursts.splice(i, 1);
        } else {
          b.vel.y -= 12 * dt;
          b.mesh.position.addScaledVector(b.vel, dt);
          b.mesh.rotation.x += dt * 6;
          b.mesh.scale.setScalar(Math.max(0.1, b.life));
        }
      }

      // Dynamic Arena Camera framing (ensures slingshot pullback + rival fortress always fit cleanly)
      if (activeLaunch && activeFlightRig) {
        const bx = activeFlightRig.root.position.x;
        camTargetPos.set(THREE.MathUtils.clamp(bx * 0.45, -8, 8), 8.2, 26);
        camTargetLook.set(THREE.MathUtils.clamp(bx * 0.75, -14, 14), 2.3, 0);
      } else if (
        (pr.cameraViewMode === 'slingshot' || (pr.cameraViewMode === 'auto' && showAimBird)) &&
        pr.phase === 'attack_phase'
      ) {
        const dir = pr.myTeam === 'BLUE' ? 1 : -1;
        camTargetPos.set(dir * 1.5, 7.8, 30.5);
        camTargetLook.set(dir * 1.5, 2.1, 0);
      } else {
        camTargetPos.set(0, 11.2, 41.5);
        camTargetLook.set(0, 2.0, 0);
      }

      camera.position.lerp(camTargetPos, Math.min(1, dt * 4.2));
      currentLookAt.lerp(camTargetLook, Math.min(1, dt * 4.5));
      camera.lookAt(currentLookAt);

      renderer.render(scene, camera);
    };

    animate();

    const onResize = () => {
      if (!host) return;
      const w = Math.max(300, host.clientWidth || 800);
      const h = Math.max(240, host.clientHeight || 440);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    resizeObserver?.observe(host);
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      physics.clearBirdProjectile();
      disposeObject3D(scene);
      [texBlue0, texBlue1, texBlue2, texOrange0, texOrange1, texOrange2].forEach((t) =>
        t?.dispose()
      );
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="w-full h-full min-h-[320px] bg-slate-900 text-white flex flex-col items-center justify-center p-6 gap-3 rounded-2xl">
        <p className="text-sm font-black uppercase text-cyan-300">WebGL Fallback Mode</p>
        <p className="text-xs text-slate-300 text-center max-w-md">
          Team Blue vs Team Orange Siege Arena requires WebGL hardware/software rendering.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full min-h-[320px] select-none touch-none overflow-hidden rounded-2xl">
      <div
        ref={hostRef}
        className={`w-full h-full touch-none ${
          phase === 'attack_phase' && availableBird ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
        aria-label="Bird Strike 3D Siege Arena"
      />

      {/* Contextual Aiming & Flight Status Overlays */}
      {dragHud.active && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-slate-950/85 border border-amber-400/60 text-amber-200 text-xs font-black uppercase tracking-widest shadow-lg pointer-events-none">
          Power {dragHud.powerPercent}% · Angle {dragHud.angleDeg}°
        </div>
      )}

      {!dragHud.active && flightStatusText && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-slate-950/85 border border-cyan-400/50 text-cyan-200 text-xs font-black uppercase tracking-widest shadow-lg pointer-events-none">
          {flightStatusText}
        </div>
      )}

      {!dragHud.active && !flightStatusText && phase === 'attack_phase' && availableBird && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-amber-500/90 text-slate-950 text-[11px] font-black uppercase tracking-wider shadow-lg pointer-events-none animate-pulse">
          Drag Bird Back in Slingshot to Aim & Release to Strike!
        </div>
      )}
    </div>
  );
}
