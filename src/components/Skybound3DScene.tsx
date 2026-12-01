import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  animateArticulatedRig,
  buildStylizedCharacterRig,
  disposeObject3D,
} from '../three/characterMesh';
import { CharacterAnimationState, CharacterId, SatQuestion, SatTeamId } from '../types/game';

interface Skybound3DSceneProps {
  biome: SatQuestion['biome'];
  levelNumber: number;
  totalQuestions?: number;
  blueEnergy: number;
  orangeEnergy: number;
  blueScore?: number;
  orangeScore?: number;
  leadingTeam?: SatTeamId | 'TIE';
  myTeam: SatTeamId;
  myCharacterId: CharacterId;
  blueCharacters?: CharacterId[];
  orangeCharacters?: CharacterId[];
  myAnimationState: CharacterAnimationState;
  blueAnimState: CharacterAnimationState;
  orangeAnimState: CharacterAnimationState;
}

const BIOME_PALETTES: Record<
  SatQuestion['biome'],
  { top: number; mid: number; horizon: number; fog: number; accent: number; rim: number }
> = {
  floating_islands: {
    top: 0x061530,
    mid: 0x0d2b57,
    horizon: 0x1a5f85,
    fog: 0x0e335c,
    accent: 0x22d3ee,
    rim: 0x38bdf8,
  },
  neon_city: {
    top: 0x050514,
    mid: 0x160d38,
    horizon: 0x371663,
    fog: 0x130b2e,
    accent: 0xa855f7,
    rim: 0x22d3ee,
  },
  sky_bridge: {
    top: 0x09102e,
    mid: 0x1f2259,
    horizon: 0x2d4a8a,
    fog: 0x182552,
    accent: 0x38bdf8,
    rim: 0xc084fc,
  },
  championship_arena: {
    top: 0x130926,
    mid: 0x301447,
    horizon: 0x73311a,
    fog: 0x28133d,
    accent: 0xf59e0b,
    rim: 0xfbbf24,
  },
};

function createSkyGradientDome(palette: { top: number; mid: number; horizon: number }): THREE.Mesh {
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(palette.top) },
      uMid: { value: new THREE.Color(palette.mid) },
      uHorizon: { value: new THREE.Color(palette.horizon) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = mix(uHorizon, uMid, smoothstep(-0.18, 0.25, h));
        col = mix(col, uTop, smoothstep(0.22, 0.78, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(95, 32, 24), skyMat);
}

function createTrackChevronTexture(hexColor: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const c = new THREE.Color(hexColor);
  const rgb = `${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}`;

  ctx.fillStyle = '#070f21';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle holographic circuit grid
  ctx.strokeStyle = `rgba(${rgb}, 0.16)`;
  ctx.lineWidth = 2;
  for (let x = 0; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(256, 64);
  ctx.stroke();

  // Glowing forward boost chevrons pointing +X
  for (let cx = 42; cx < 256; cx += 84) {
    ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 18, 28);
    ctx.lineTo(cx + 12, 64);
    ctx.lineTo(cx - 18, 100);
    ctx.stroke();
  }

  // Outer energy rail glow borders
  ctx.fillStyle = `rgba(${rgb}, 0.85)`;
  ctx.fillRect(0, 0, 256, 6);
  ctx.fillRect(0, 122, 256, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWindowTowerTexture(accentHex: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#090f20';
  ctx.fillRect(0, 0, 128, 256);

  for (let y = 10; y < 246; y += 14) {
    for (let x = 10; x < 118; x += 16) {
      const lit = (x * 7 + y * 13) % 5 !== 0;
      ctx.fillStyle = lit ? accentHex : '#131d36';
      ctx.globalAlpha = lit ? 0.85 : 0.6;
      ctx.fillRect(x, y, 9, 7);
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTeamVehicle(team: SatTeamId): {
  group: THREE.Group;
  flameL: THREE.Group;
  flameR: THREE.Group;
  trail: THREE.Mesh;
  intakeRingL: THREE.Mesh;
  intakeRingR: THREE.Mesh;
} {
  const isBlue = team === 'BLUE';
  const hullHex = isBlue ? 0x1d4ed8 : 0xea580c;
  const trimHex = isBlue ? 0x22d3ee : 0xfbbf24;

  const hullMat = new THREE.MeshPhysicalMaterial({
    color: hullHex,
    roughness: 0.22,
    metalness: 0.62,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
  });
  const whiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbd5e1,
    roughness: 0.3,
    metalness: 0.42,
    clearcoat: 0.5,
  });
  const darkCarbonMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.38,
    metalness: 0.75,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimHex,
    emissive: trimHex,
    emissiveIntensity: 0.52,
    roughness: 0.24,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: isBlue ? 0x0ea5e9 : 0xf59e0b,
    roughness: 0.05,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.8,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();

  // Extruded aerodynamic swept delta nose fairing (+X forward)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(1.55, 0);
  hullShape.quadraticCurveTo(0.85, 0.42, -0.35, 0.56);
  hullShape.lineTo(-1.12, 0.42);
  hullShape.lineTo(-1.12, -0.42);
  hullShape.lineTo(-0.35, -0.56);
  hullShape.quadraticCurveTo(0.85, -0.42, 1.55, 0);

  const fuselageGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 4,
  });
  fuselageGeo.rotateX(Math.PI / 2);
  fuselageGeo.translate(0, 0.16, 0);
  const fuselage = new THREE.Mesh(fuselageGeo, hullMat);
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  group.add(fuselage);

  // Upper cowling trim plates
  const upperFairing = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.14, 0.62, 4, 0.05), whiteMat);
  upperFairing.position.set(0.45, 0.24, 0);
  const noseSpike = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.07, 0.16, 3, 0.02), trimMat);
  noseSpike.position.set(1.12, 0.16, 0);
  group.add(upperFairing, noseSpike);

  // Recessed cockpit tub + seat headrest + forward flight yoke
  const seatTub = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.2, 0.52, 3, 0.04), darkCarbonMat);
  seatTub.position.set(-0.22, 0.22, 0);
  const seatBack = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.42, 0.44, 3, 0.04), darkCarbonMat);
  seatBack.position.set(-0.56, 0.42, 0);
  seatBack.rotation.z = 0.22;

  const yokeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.28, 10), darkCarbonMat);
  yokeStem.position.set(0.28, 0.4, 0);
  yokeStem.rotation.z = 0.32;
  const yokeBar = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.06, 0.36, 2, 0.02), trimMat);
  yokeBar.position.set(0.24, 0.52, 0);

  // Curved semi-open tinted holo-canopy windscreen + HUD glass
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.42, 0.72, 24, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
    canopyMat
  );
  canopy.rotation.z = Math.PI / 2;
  canopy.rotation.y = Math.PI / 2;
  canopy.position.set(0.56, 0.38, 0);
  canopy.scale.set(0.85, 1, 0.72);

  const hudGlass = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.18, 0.34, 2, 0.008), trimMat);
  hudGlass.position.set(0.34, 0.62, 0);
  hudGlass.rotation.z = -0.35;

  group.add(seatTub, seatBack, yokeStem, yokeBar, canopy, hudGlass);

  // Swept Delta Hydro-Aero Wings (Extruded beveled airfoils)
  const buildWing = (side: -1 | 1) => {
    const wGroup = new THREE.Group();
    const wGeo = new RoundedBoxGeometry(1.05, 0.075, 0.88, 3, 0.025);
    const wing = new THREE.Mesh(wGeo, hullMat);
    wing.position.set(-0.34, 0.02, side * 0.82);
    wing.rotation.y = side * -0.42;
    wing.rotation.x = side * -0.06;

    const wingEdge = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.04, 0.08, 2, 0.015), trimMat);
    wingEdge.position.set(-0.36, 0.04, side * 1.2);
    wingEdge.rotation.y = side * -0.42;

    const winglet = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.32, 0.06, 3, 0.02), whiteMat);
    winglet.position.set(-0.62, 0.16, side * 1.22);
    winglet.rotation.x = side * 0.25;

    wGroup.add(wing, wingEdge, winglet);
    return wGroup;
  };
  group.add(buildWing(-1), buildWing(1));

  // Twin Sculpted Side Jet Nacelles & Glowing Intake Turbines
  const buildPod = (zPos: number) => {
    const pod = new THREE.Group();
    pod.position.set(-0.58, 0.1, zPos);

    const cowl = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 1.05, 18), darkCarbonMat);
    cowl.rotation.z = Math.PI / 2;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 0.18, 18), whiteMat);
    collar.rotation.z = Math.PI / 2;
    collar.position.x = 0.42;

    const intakeRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.025, 10, 24), trimMat);
    intakeRing.rotation.y = Math.PI / 2;
    intakeRing.position.x = 0.52;

    const exhaustNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.14, 0.22, 16), darkCarbonMat);
    exhaustNozzle.rotation.z = Math.PI / 2;
    exhaustNozzle.position.x = -0.58;

    const flame = new THREE.Group();
    const outerCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.17, 0.95, 14),
      new THREE.MeshBasicMaterial({
        color: trimHex,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    outerCone.rotation.z = Math.PI / 2;
    outerCone.position.x = -0.45;
    const innerCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.085, 0.6, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    innerCone.rotation.z = Math.PI / 2;
    innerCone.position.x = -0.28;
    flame.add(outerCone, innerCone);
    flame.position.x = -0.68;

    pod.add(cowl, collar, intakeRing, exhaustNozzle, flame);
    group.add(pod);
    return { flame, intakeRing };
  };

  const leftPod = buildPod(-0.56);
  const rightPod = buildPod(0.56);

  // Additive Holographic Energy Slipstream Trail
  const trail = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 0.82),
    new THREE.MeshBasicMaterial({
      color: trimHex,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  trail.rotation.x = -Math.PI / 2;
  trail.position.set(-2.5, 0.08, 0);
  group.add(trail);

  return {
    group,
    flameL: leftPod.flame,
    flameR: rightPod.flame,
    trail,
    intakeRingL: leftPod.intakeRing,
    intakeRingR: rightPod.intakeRing,
  };
}

function buildFloatingIsland(scale: number, accentHex: number): THREE.Group {
  const island = new THREE.Group();
  const plateauMat = new THREE.MeshStandardMaterial({
    color: 0x0f766e,
    roughness: 0.45,
    metalness: 0.18,
  });
  const turfMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    roughness: 0.55,
    metalness: 0.08,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.78,
    metalness: 0.22,
  });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.75,
    roughness: 0.2,
  });

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.15, 0.36, 9), turfMat);
  const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 0.88, 0.42, 8), plateauMat);
  tier2.position.y = -0.35;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.9, 7), rockMat);
  spire.rotation.x = Math.PI;
  spire.position.y = -1.42;

  const sideSpire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.1, 6), rockMat);
  sideSpire.rotation.x = Math.PI;
  sideSpire.position.set(0.65, -0.85, 0.3);

  // Glowing crystal shards + subtle energy ring
  const c1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), crystalMat);
  c1.scale.set(0.8, 1.55, 0.8);
  c1.position.set(0, 0.65, 0);

  const c2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), crystalMat);
  c2.scale.set(0.8, 1.4, 0.8);
  c2.position.set(-0.42, 0.42, 0.32);
  c2.rotation.z = 0.28;

  const cascade = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, 2.2),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  cascade.position.set(0.1, -0.8, 1.25);

  island.add(rim, tier2, spire, sideSpire, c1, c2, cascade);
  island.scale.setScalar(scale);
  return island;
}

function buildEnergyGateLandmark(accentHex: number): {
  group: THREE.Group;
  ringOuter: THREE.Mesh;
  ringInner: THREE.Mesh;
  portalCore: THREE.Mesh;
} {
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.25,
    metalness: 0.8,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });

  // Left and Right Monumental Gate Pylons astride the dual highway
  const pillarGeo = new RoundedBoxGeometry(0.75, 5.8, 1.1, 3, 0.08);
  const leftPillar = new THREE.Mesh(pillarGeo, frameMat);
  leftPillar.position.set(0, 2.0, -3.5);
  leftPillar.rotation.x = 0.08;

  const rightPillar = new THREE.Mesh(pillarGeo, frameMat);
  rightPillar.position.set(0, 2.0, 3.5);
  rightPillar.rotation.x = -0.08;

  const lintel = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.55, 7.6, 3, 0.08), frameMat);
  lintel.position.set(0, 4.9, 0);

  const trimL = new THREE.Mesh(new RoundedBoxGeometry(0.8, 4.8, 0.16, 2, 0.03), glowMat);
  trimL.position.set(0, 2.1, -3.5);
  const trimR = trimL.clone();
  trimR.position.z = 3.5;

  const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.1, 14, 48), glowMat);
  ringOuter.rotation.y = Math.PI / 2;
  ringOuter.position.set(0, 1.8, 0);

  const ringInner = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.07, 12, 48), glowMat);
  ringInner.rotation.y = Math.PI / 2;
  ringInner.position.set(0, 1.8, 0);

  const portalCore = new THREE.Mesh(
    new THREE.RingGeometry(2.1, 2.68, 48),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  portalCore.rotation.y = Math.PI / 2;
  portalCore.position.set(0, 1.8, 0);

  group.add(leftPillar, rightPillar, lintel, trimL, trimR, ringOuter, ringInner, portalCore);
  return { group, ringOuter, ringInner, portalCore };
}

function buildSoftCloudCluster(): THREE.Group {
  const cloud = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    roughness: 0.9,
    metalness: 0.02,
    transparent: true,
    opacity: 0.42,
  });
  const sizes = [
    { x: 0, y: 0, z: 0, r: 1.0 },
    { x: 0.85, y: -0.1, z: 0.25, r: 0.72 },
    { x: -0.82, y: -0.15, z: -0.18, r: 0.78 },
    { x: 0.25, y: 0.35, z: -0.2, r: 0.65 },
  ];
  for (const s of sizes) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(s.r, 12, 10), mat);
    puff.scale.set(1.3, 0.68, 0.95);
    puff.position.set(s.x, s.y, s.z);
    cloud.add(puff);
  }
  return cloud;
}

function Fallback2DRaceTrack({
  biome,
  blueEnergy,
  orangeEnergy,
  levelNumber,
  totalQuestions = 10,
}: {
  biome: SatQuestion['biome'];
  blueEnergy: number;
  orangeEnergy: number;
  levelNumber: number;
  totalQuestions?: number;
}) {
  const biomeLabel =
    biome === 'floating_islands'
      ? 'Floating Islands'
      : biome === 'neon_city'
      ? 'Neon Energy City'
      : biome === 'sky_bridge'
      ? 'Sky Bridge World'
      : 'Championship Arena';

  return (
    <div className="w-full h-full flex flex-col justify-between p-6 bg-gradient-to-b from-[#0b132b] via-[#131f42] to-[#0b132b] text-white">
      <div className="flex justify-between items-center text-xs font-black uppercase tracking-widest text-cyan-300">
        <span>Biome: {biomeLabel}</span>
        <span>Stage {levelNumber}/{totalQuestions}</span>
      </div>

      <div className="space-y-6 my-auto">
        <div>
          <div className="flex justify-between text-xs font-black text-cyan-300 mb-1.5">
            <span>TEAM BLUE · CYBER RANGERS</span>
            <span>{blueEnergy}% ENERGY</span>
          </div>
          <div className="h-5 bg-slate-800 rounded-full overflow-hidden border border-cyan-500/40 relative">
            <div
              className="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-700"
              style={{ width: `${Math.max(8, blueEnergy)}%` }}
            />
          </div>
        </div>

        <div>
          <div className="flex justify-between text-xs font-black text-orange-300 mb-1.5">
            <span>TEAM ORANGE · NOVA GUARDIANS</span>
            <span>{orangeEnergy}% ENERGY</span>
          </div>
          <div className="h-5 bg-slate-800 rounded-full overflow-hidden border border-orange-500/40 relative">
            <div
              className="h-full bg-gradient-to-r from-orange-600 to-amber-400 transition-all duration-700"
              style={{ width: `${Math.max(8, orangeEnergy)}%` }}
            />
          </div>
        </div>
      </div>

      <div className="text-[11px] text-slate-400 font-semibold text-center">
        Skybound 2D Track Fallback Mode Active
      </div>
    </div>
  );
}

export function Skybound3DScene({
  biome,
  levelNumber,
  totalQuestions = 10,
  blueEnergy,
  orangeEnergy,
  blueScore,
  orangeScore,
  leadingTeam,
  myTeam,
  myCharacterId,
  blueCharacters,
  orangeCharacters,
  myAnimationState,
  blueAnimState,
  orangeAnimState,
}: Skybound3DSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const blueCharKey = (blueCharacters && blueCharacters.length > 0
    ? blueCharacters
    : [myTeam === 'BLUE' ? myCharacterId : 'nova']
  )
    .slice(0, 2)
    .join(',');
  const orangeCharKey = (orangeCharacters && orangeCharacters.length > 0
    ? orangeCharacters
    : [myTeam === 'ORANGE' ? myCharacterId : 'zuri']
  )
    .slice(0, 2)
    .join(',');

  const stateRef = useRef({
    blueEnergy,
    orangeEnergy,
    blueScore,
    orangeScore,
    leadingTeam,
    blueAnimState,
    orangeAnimState,
    myAnimationState,
    myTeam,
  });
  stateRef.current = {
    blueEnergy,
    orangeEnergy,
    blueScore,
    orangeScore,
    leadingTeam,
    blueAnimState,
    orangeAnimState,
    myAnimationState,
    myTeam,
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(300, host.clientWidth || 720);
    const height = Math.max(220, host.clientHeight || 420);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const palette = BIOME_PALETTES[biome];
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(palette.fog, 0.017);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.85;

    // Sky Dome
    scene.add(createSkyGradientDome(palette));

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 180);
    camera.position.set(-5.8, 3.8, 8.6);
    camera.lookAt(1.6, 0.65, 0);

    // Minimal selective Bloom Post-Processing Pipeline
    let composer: EffectComposer | null = null;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.11, 0.3, 0.96);
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    } catch {
      composer = null;
    }

    // Studio & Sunlight Rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, palette.fog, 0.6);
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(8, 15, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 42;
    sun.shadow.camera.left = -14;
    sun.shadow.camera.right = 14;
    sun.shadow.camera.top = 10;
    sun.shadow.camera.bottom = -10;

    const rim = new THREE.DirectionalLight(palette.rim, 1.45);
    rim.position.set(-10, 6, -8);
    scene.add(hemi, sun, rim);

    // =========================================================================
    // Hard-Light Sci-Fi Race Highway + Animated UV Chevrons + Titanium Rails
    // =========================================================================
    const trackGroup = new THREE.Group();
    const blueChevronTex = createTrackChevronTexture('#22d3ee');
    const orangeChevronTex = createTrackChevronTexture('#f59e0b');

    const highwayDeck = new THREE.Mesh(
      new THREE.BoxGeometry(36, 0.22, 6.2),
      new THREE.MeshStandardMaterial({ color: 0x091122, roughness: 0.45, metalness: 0.72 })
    );
    highwayDeck.position.set(2, -0.58, 0);
    highwayDeck.receiveShadow = true;

    const blueLane = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 2.05),
      new THREE.MeshBasicMaterial({ map: blueChevronTex ?? undefined, transparent: true, opacity: 0.92 })
    );
    blueLane.rotation.x = -Math.PI / 2;
    blueLane.position.set(2, -0.455, -1.55);

    const orangeLane = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 2.05),
      new THREE.MeshBasicMaterial({ map: orangeChevronTex ?? undefined, transparent: true, opacity: 0.92 })
    );
    orangeLane.rotation.x = -Math.PI / 2;
    orangeLane.position.set(2, -0.455, 1.55);

    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.32,
    });
    const centerDivider = new THREE.Mesh(new RoundedBoxGeometry(36, 0.14, 0.14, 2, 0.03), barrierMat);
    centerDivider.position.set(2, -0.42, 0);

    const sideRailL = new THREE.Mesh(new RoundedBoxGeometry(36, 0.18, 0.16, 2, 0.03), barrierMat);
    sideRailL.position.set(2, -0.36, -3.05);
    const sideRailR = sideRailL.clone();
    sideRailR.position.z = 3.05;

    trackGroup.add(highwayDeck, blueLane, orangeLane, centerDivider, sideRailL, sideRailR);
    scene.add(trackGroup);

    // Objective Energy Gate Landmark ahead
    const energyGate = buildEnergyGateLandmark(palette.accent);
    energyGate.group.position.set(9.4, -0.4, 0);
    scene.add(energyGate.group);

    // =========================================================================
    // Multi-Layer Scrolling Biome World Scenery & Clouds
    // =========================================================================
    const sceneryItems: THREE.Object3D[] = [];
    const cloudItems: THREE.Object3D[] = [];
    const windowTex = biome === 'neon_city' ? createWindowTowerTexture('#38bdf8') : null;

    for (let i = 0; i < 14; i++) {
      const xPos = -14 + i * 3.1;
      const side = i % 2 === 0 ? -1 : 1;
      const zDist = 5.4 + (i % 3) * 2.2;
      const zPos = side * zDist;

      if (biome === 'floating_islands') {
        const island = buildFloatingIsland(0.85 + (i % 3) * 0.35, palette.accent);
        island.position.set(xPos, -1.1 + ((i * 1.7) % 3.2), zPos);
        scene.add(island);
        sceneryItems.push(island);
      } else if (biome === 'neon_city') {
        const h = 4.5 + (i % 4) * 1.9;
        const w = 1.3 + (i % 2) * 0.45;
        const towerGroup = new THREE.Group();
        const towerBody = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, w),
          new THREE.MeshStandardMaterial({
            color: 0x0b1224,
            map: windowTex ?? undefined,
            emissive: i % 2 === 0 ? 0x4f46e5 : 0x0891b2,
            emissiveIntensity: 0.35,
            roughness: 0.3,
          })
        );
        const spire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.08, 1.4, 8),
          new THREE.MeshStandardMaterial({
            color: palette.accent,
            emissive: palette.accent,
            emissiveIntensity: 1.5,
          })
        );
        spire.position.y = h / 2 + 0.7;
        towerGroup.add(towerBody, spire);
        towerGroup.position.set(xPos, h / 2 - 3.6, zPos);
        scene.add(towerGroup);
        sceneryItems.push(towerGroup);
      } else if (biome === 'sky_bridge') {
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(4.2, 0.1, 12, 42),
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? 0x38bdf8 : 0xc084fc,
            emissive: i % 2 === 0 ? 0x0284c7 : 0x7c3aed,
            emissiveIntensity: 1.2,
          })
        );
        arch.rotation.y = Math.PI / 2;
        arch.position.set(xPos * 1.2, 0.9, 0);
        scene.add(arch);
        sceneryItems.push(arch);
      } else {
        const pylon = new THREE.Group();
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(4.5, 0.14, 12, 40, Math.PI),
          new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0xd97706,
            emissiveIntensity: 1.35,
          })
        );
        arch.rotation.y = Math.PI / 2;
        pylon.add(arch);
        pylon.position.set(xPos * 1.25, -0.5, 0);
        scene.add(pylon);
        sceneryItems.push(pylon);
      }

      if (i % 2 === 0) {
        const cloud = buildSoftCloudCluster();
        cloud.position.set(xPos * 1.3, -2.5 - (i % 3) * 0.9, side * (8 + (i % 4) * 2.5));
        cloud.scale.setScalar(1.3 + (i % 3) * 0.45);
        scene.add(cloud);
        cloudItems.push(cloud);
      }
    }

    // High-Speed Kinetic Slipstream / Star Particles
    const streakCount = 85;
    const streakPositions = new Float32Array(streakCount * 3);
    for (let i = 0; i < streakCount; i++) {
      streakPositions[i * 3] = -14 + Math.random() * 30;
      streakPositions[i * 3 + 1] = -2 + Math.random() * 9;
      streakPositions[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
    const streaks = new THREE.Points(
      streakGeo,
      new THREE.PointsMaterial({
        color: 0xe0f2fe,
        size: 0.08,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    scene.add(streaks);

    // =========================================================================
    // Two Sculpted Cyber Jets + Seated AAA Pilots Inside Cockpits
    // =========================================================================
    const blueVehicle = buildTeamVehicle('BLUE');
    blueVehicle.group.position.set(-3.0, 0.25, -1.55);
    scene.add(blueVehicle.group);

    const orangeVehicle = buildTeamVehicle('ORANGE');
    orangeVehicle.group.position.set(-3.0, 0.25, 1.55);
    scene.add(orangeVehicle.group);

    const blueList = blueCharKey.split(',').filter(Boolean) as CharacterId[];
    const orangeList = orangeCharKey.split(',').filter(Boolean) as CharacterId[];

    const bluePilots: ReturnType<typeof buildStylizedCharacterRig>[] = [];
    blueList.forEach((charId, idx) => {
      const pilot = buildStylizedCharacterRig(charId, 'player');
      pilot.group.scale.setScalar(idx === 0 ? 0.56 : 0.44);
      pilot.group.rotation.y = Math.PI / 2;
      if (idx === 0) {
        pilot.group.position.set(-0.22, -0.02, 0);
        blueVehicle.group.add(pilot.group);
      } else {
        const wingPod = buildTeamVehicle('BLUE');
        wingPod.group.scale.setScalar(0.76);
        wingPod.group.position.set(-1.15, 0.22, -0.95);
        pilot.group.position.set(-0.22, -0.02, 0);
        wingPod.group.add(pilot.group);
        blueVehicle.group.add(wingPod.group);
      }
      bluePilots.push(pilot);
    });

    const orangePilots: ReturnType<typeof buildStylizedCharacterRig>[] = [];
    orangeList.forEach((charId, idx) => {
      const pilot = buildStylizedCharacterRig(charId, 'player');
      pilot.group.scale.setScalar(idx === 0 ? 0.56 : 0.44);
      pilot.group.rotation.y = Math.PI / 2;
      if (idx === 0) {
        pilot.group.position.set(-0.22, -0.02, 0);
        orangeVehicle.group.add(pilot.group);
      } else {
        const wingPod = buildTeamVehicle('ORANGE');
        wingPod.group.scale.setScalar(0.76);
        wingPod.group.position.set(-1.15, 0.22, 0.95);
        pilot.group.position.set(-0.22, -0.02, 0);
        wingPod.group.add(pilot.group);
        orangeVehicle.group.add(wingPod.group);
      }
      orangePilots.push(pilot);
    });

    // Interactive pointer parallax & turbine click boost
    const pointer = { x: 0, y: 0 };
    let pulseBoost = 0;
    const onPointerMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      }
    };
    const onPointerDown = () => {
      pulseBoost = 1;
    };

    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerdown', onPointerDown);

    let rafId = 0;
    const clock = new THREE.Clock();
    let blueX = -3.0;
    let orangeX = -3.0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;
      const st = stateRef.current;

      // Smoothly race along track (-4.5 .. +6.4) using authoritative leader & score/energy separation
      const hasScores = typeof st.blueScore === 'number' && typeof st.orangeScore === 'number';
      const scoreDiff = hasScores ? st.blueScore! - st.orangeScore! : st.blueEnergy - st.orangeEnergy;
      const resolvedLeader: SatTeamId | 'TIE' =
        st.leadingTeam ?? (scoreDiff > 0 ? 'BLUE' : scoreDiff < 0 ? 'ORANGE' : 'TIE');
      const blueLeading = resolvedLeader === 'BLUE';
      const orangeLeading = resolvedLeader === 'ORANGE';
      const tied = resolvedLeader === 'TIE';

      const leadGap = hasScores
        ? Math.min(3.4, 1.35 + Math.abs(scoreDiff) / 160)
        : Math.min(3.4, 1.35 + Math.abs(st.blueEnergy - st.orangeEnergy) * 0.14);
      const leadOffset = tied ? 0 : blueLeading ? leadGap : -leadGap;
      const targetBlueX = Math.max(-4.5, Math.min(6.4, -1.8 + (st.blueEnergy / 100) * 6.8 + leadOffset));
      const targetOrangeX = Math.max(-4.5, Math.min(6.4, -1.8 + (st.orangeEnergy / 100) * 6.8 - leadOffset));
      blueX += (targetBlueX - blueX) * Math.min(1, dt * 4.5);
      orangeX += (targetOrangeX - orangeX) * Math.min(1, dt * 4.5);

      blueVehicle.group.position.x = blueX;
      orangeVehicle.group.position.x = orangeX;

      if (!prefersReduced) {
        // Hover suspension + banking roll + leader forward lean / trailing resistance
        blueVehicle.group.position.y =
          0.24 + Math.sin(t * (blueLeading ? 4.4 : 3.4)) * (blueLeading ? 0.1 : 0.06);
        orangeVehicle.group.position.y =
          0.24 + Math.sin(t * (orangeLeading ? 4.4 : 3.4) + 1.5) * (orangeLeading ? 0.1 : 0.06);
        blueVehicle.group.rotation.x = Math.sin(t * 2.2) * 0.06;
        orangeVehicle.group.rotation.x = Math.cos(t * 2.2) * 0.06;

        const targetBluePitch = tied ? 0 : blueLeading ? -0.11 : 0.09 + Math.sin(t * 11) * 0.025;
        const targetOrangePitch = tied ? 0 : orangeLeading ? -0.11 : 0.09 + Math.cos(t * 11) * 0.025;
        blueVehicle.group.rotation.z += (targetBluePitch - blueVehicle.group.rotation.z) * Math.min(1, dt * 6);
        orangeVehicle.group.rotation.z += (targetOrangePitch - orangeVehicle.group.rotation.z) * Math.min(1, dt * 6);

        const blueBoosting = st.blueAnimState === 'celebrate' || blueLeading || pulseBoost > 0.1;
        const orangeBoosting = st.orangeAnimState === 'celebrate' || orangeLeading || pulseBoost > 0.1;
        pulseBoost = Math.max(0, pulseBoost - dt * 1.8);

        const bFlame = blueBoosting ? 1.85 : tied ? 1.05 + Math.sin(t * 26) * 0.22 : 0.7 + Math.sin(t * 18) * 0.12;
        const oFlame = orangeBoosting ? 1.85 : tied ? 1.05 + Math.cos(t * 26) * 0.22 : 0.7 + Math.cos(t * 18) * 0.12;
        blueVehicle.flameL.scale.set(bFlame, 1, 1);
        blueVehicle.flameR.scale.set(bFlame, 1, 1);
        orangeVehicle.flameL.scale.set(oFlame, 1, 1);
        orangeVehicle.flameR.scale.set(oFlame, 1, 1);

        blueVehicle.trail.scale.x = 0.75 + (st.blueEnergy / 100) * 1.45;
        orangeVehicle.trail.scale.x = 0.75 + (st.orangeEnergy / 100) * 1.45;

        // Scroll chevron road textures + energy gate vortex
        const speed = 5.5 + (st.blueEnergy + st.orangeEnergy) * 0.055 + pulseBoost * 4;
        if (blueChevronTex) blueChevronTex.offset.x -= dt * (speed * 0.24);
        if (orangeChevronTex) orangeChevronTex.offset.x -= dt * (speed * 0.24);

        energyGate.ringOuter.rotation.z = t * 0.45;
        energyGate.ringInner.rotation.z = -t * 0.85;

        for (const item of sceneryItems) {
          item.position.x -= dt * (speed * 0.72);
          if (item.position.x < -16) {
            item.position.x += 43.4;
          }
          if (biome === 'sky_bridge') {
            item.rotation.z += dt * 0.55;
          }
        }
        for (const cloud of cloudItems) {
          cloud.position.x -= dt * (speed * 0.35);
          if (cloud.position.x < -20) {
            cloud.position.x += 48;
          }
        }

        // Scroll high-speed slipstream streaks
        const sAttr = streakGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < streakCount; i++) {
          let sx = sAttr.getX(i) - dt * speed * 1.65;
          if (sx < -15) sx += 30;
          sAttr.setX(i, sx);
        }
        sAttr.needsUpdate = true;

        // Dynamic pursuit camera tracking lead vehicle gently + pointer parallax
        const leadX = Math.max(blueX, orangeX);
        camera.position.x = -5.4 + leadX * 0.38 + pointer.x * 0.8;
        camera.position.y = 3.7 + pointer.y * 0.45;
        camera.lookAt(leadX * 0.45 + 1.4, 0.55, 0);
      }

      const bPilotAnim: CharacterAnimationState =
        st.myTeam === 'BLUE' && st.myAnimationState !== 'running'
          ? st.myAnimationState
          : blueLeading
          ? st.blueAnimState === 'celebrate'
            ? 'victory'
            : 'celebrate'
          : orangeLeading
          ? 'incorrect'
          : st.blueAnimState;
      const oPilotAnim: CharacterAnimationState =
        st.myTeam === 'ORANGE' && st.myAnimationState !== 'running'
          ? st.myAnimationState
          : orangeLeading
          ? st.orangeAnimState === 'celebrate'
            ? 'victory'
            : 'celebrate'
          : blueLeading
          ? 'incorrect'
          : st.orangeAnimState;

      for (const pilot of bluePilots) {
        if (pilot.rig) {
          animateArticulatedRig(pilot.rig, bPilotAnim, t, pointer, prefersReduced, { seated: true });
        }
      }
      for (const pilot of orangePilots) {
        if (pilot.rig) {
          animateArticulatedRig(pilot.rig, oPilotAnim, t, pointer, prefersReduced, { seated: true });
        }
      }

      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    animate();

    const onResize = () => {
      if (!host) return;
      const w = Math.max(300, host.clientWidth || 720);
      const h = Math.max(220, host.clientHeight || 420);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
    };
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    resizeObserver?.observe(host);
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
      disposeObject3D(scene);
      blueChevronTex?.dispose();
      orangeChevronTex?.dispose();
      windowTex?.dispose();
      envTarget.dispose();
      pmrem.dispose();
      composer?.dispose();
      renderer.dispose();
    };
  }, [biome, levelNumber, blueCharKey, orangeCharKey]);

  if (webglFailed) {
    return (
      <Fallback2DRaceTrack
        biome={biome}
        blueEnergy={blueEnergy}
        orangeEnergy={orangeEnergy}
        levelNumber={levelNumber}
        totalQuestions={totalQuestions}
      />
    );
  }

  return (
    <div
      ref={hostRef}
      className="w-full h-full min-h-[260px] relative cursor-crosshair"
      aria-label="Skybound 3D Team Energy Race World"
    />
  );
}
