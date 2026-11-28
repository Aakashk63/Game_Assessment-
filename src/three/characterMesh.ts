import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CHARACTERS, GUIDE_CHARACTER, VICTORY_CHARACTER } from '../data/characters';
import { CharacterAnimationState, CharacterId } from '../types/game';

export interface ArticulatedRig {
  root: THREE.Group;
  hipsGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  visorGlass: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  leftPupil: THREE.Mesh;
  rightPupil: THREE.Mesh;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  cape: THREE.Mesh;
  jetFlameL: THREE.Group;
  jetFlameR: THREE.Group;
  chestCore: THREE.Mesh;
  haloGroup?: THREE.Group;
  castShadow?: boolean;
}

export interface AnimateRigOptions {
  seated?: boolean;
}

function createCarbonWeaveTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#131b2e';
  ctx.fillRect(0, 0, 64, 64);

  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = diag ? '#1e293b' : '#0f172a';
      ctx.fillRect(x, y, 4, 8);
      ctx.fillStyle = diag ? '#273549' : '#172033';
      ctx.fillRect(x + 4, y, 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialGlowTexture(hex: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const col = new THREE.Color(hex);
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const b = Math.round(col.b * 255);

  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, `rgba(255, 255, 255, 0.95)`);
  grad.addColorStop(0.25, `rgba(${r}, ${g}, ${b}, 0.72)`);
  grad.addColorStop(0.6, `rgba(${r}, ${g}, ${b}, 0.2)`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPlasmaFlameCone(accentHex: string): THREE.Group {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.ConeGeometry(0.068, 0.34, 14),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(accentHex),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  outer.rotation.x = Math.PI;
  outer.position.y = -0.17;

  const inner = new THREE.Mesh(
    new THREE.ConeGeometry(0.036, 0.22, 12),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  inner.rotation.x = Math.PI;
  inner.position.y = -0.11;

  g.add(outer, inner);
  return g;
}

function enableShadows(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

export function disposeObject3D(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => materials.add(m));
    } else if (mat) {
      materials.add(mat);
    }
    const sprite = obj as THREE.Sprite;
    if (sprite.material?.map) {
      textures.add(sprite.material.map);
      materials.add(sprite.material);
    }
  });

  materials.forEach((m) => {
    const std = m as THREE.MeshStandardMaterial;
    if (std.map) textures.add(std.map);
    if (std.bumpMap) textures.add(std.bumpMap);
    m.dispose();
  });
  geometries.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
}

export function buildStylizedCharacterRig(
  characterId: CharacterId,
  variant: 'player' | 'guide' | 'victory' = 'player'
): { group: THREE.Group; rig?: ArticulatedRig } {
  const profile = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0];
  const primaryHex =
    variant === 'guide'
      ? GUIDE_CHARACTER.primaryColor
      : variant === 'victory'
      ? VICTORY_CHARACTER.primaryColor
      : profile.primaryColor;
  const secondaryHex =
    variant === 'guide'
      ? GUIDE_CHARACTER.accentColor
      : variant === 'victory'
      ? VICTORY_CHARACTER.accentColor
      : profile.secondaryColor;

  const carbonTex = createCarbonWeaveTexture();
  const glowTex = createRadialGlowTexture(secondaryHex);

  const armorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(primaryHex),
    roughness: 0.24,
    metalness: 0.56,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
  });
  const deepArmorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(primaryHex).multiplyScalar(0.55),
    roughness: 0.3,
    metalness: 0.65,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  });
  const trimMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#cbd5e1'),
    roughness: 0.28,
    metalness: 0.42,
    clearcoat: 0.55,
    clearcoatRoughness: 0.2,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#182235'),
    map: carbonTex ?? undefined,
    bumpMap: carbonTex ?? undefined,
    bumpScale: 0.015,
    roughness: 0.46,
    metalness: 0.32,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#334155'),
    roughness: 0.28,
    metalness: 0.85,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(secondaryHex),
    emissive: new THREE.Color(secondaryHex),
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.3,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#040916'),
    roughness: 0.05,
    metalness: 0.85,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.85,
    iridescenceIOR: 1.4,
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
  });
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f4c49c'),
    roughness: 0.45,
    metalness: 0.04,
    sheen: 0.35,
    sheenColor: new THREE.Color('#ffd9c0'),
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(
      characterId === 'nova' ? '#1e293b' : characterId === 'kael' ? '#312e81' : '#3b2416'
    ),
    roughness: 0.48,
    metalness: 0.22,
  });
  const eyeGlowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    emissive: new THREE.Color(secondaryHex),
    emissiveIntensity: 1.15,
    roughness: 0.15,
  });
  const pupilMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#020617'),
    roughness: 0.08,
  });

  const root = new THREE.Group();

  // Guide Drone (Pip) — sculpted AAA holo-companion with gimbal rings
  if (variant === 'guide') {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 2), armorMat);
    core.position.y = 1.25;
    const shell = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.055, 16, 40),
      trimMat
    );
    shell.position.y = 1.25;
    const gimbal = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.036, 14, 48), accentMat);
    gimbal.rotation.x = Math.PI / 2.25;
    gimbal.position.y = 1.25;

    const wingGeo = new RoundedBoxGeometry(0.24, 0.06, 0.52, 3, 0.02);
    const wingL = new THREE.Mesh(wingGeo, trimMat);
    wingL.position.set(-0.56, 1.24, -0.05);
    wingL.rotation.z = 0.28;
    const wingR = wingL.clone();
    wingR.position.x = 0.56;
    wingR.rotation.z = -0.28;

    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.39, 0.39, 0.18, 24, 1, true, -Math.PI * 0.35, Math.PI * 0.7),
      visorMat
    );
    visor.position.y = 1.26;
    const lEye = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 14), eyeGlowMat);
    lEye.position.set(-0.11, 1.26, 0.34);
    const rEye = lEye.clone();
    rEye.position.x = 0.11;

    root.add(core, shell, gimbal, wingL, wingR, visor, lEye, rEye);
    enableShadows(root);
    return { group: root };
  }

  // Victory Trophy Monument (Aurelia) — championship winged chalice + plasma core
  if (variant === 'victory') {
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.58, 0.22, 32), gunmetalMat);
    plinth.position.y = 0.22;
    const plinthTrim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 12, 36), accentMat);
    plinthTrim.rotation.x = Math.PI / 2;
    plinthTrim.position.y = 0.33;

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.2, 0.56, 24), armorMat);
    stem.position.y = 0.61;

    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.24, 0.76, 32), armorMat);
    cup.position.y = 1.22;
    const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.04, 14, 40), accentMat);
    cupRim.rotation.x = Math.PI / 2;
    cupRim.position.y = 1.6;

    const wingGeo = new RoundedBoxGeometry(0.42, 0.12, 0.18, 3, 0.04);
    const wingL = new THREE.Mesh(wingGeo, trimMat);
    wingL.position.set(-0.62, 1.28, 0);
    wingL.rotation.z = 0.45;
    const wingR = wingL.clone();
    wingR.position.x = 0.62;
    wingR.rotation.z = -0.45;

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), accentMat);
    crystal.position.y = 1.98;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.024, 12, 36), trimMat);
    halo.rotation.x = Math.PI / 3;
    halo.position.y = 1.98;

    root.add(plinth, plinthTrim, stem, cup, cupRim, wingL, wingR, crystal, halo);
    enableShadows(root);
    return { group: root };
  }

  // ============================================================================
  // AAA Hero Rig Hierarchy (Hips -> Torso -> Sculpted Helmet / Arms + Articulated Legs)
  // ============================================================================
  const hipsGroup = new THREE.Group();
  hipsGroup.position.set(0, 1.0, 0);
  root.add(hipsGroup);

  // Pelvis chassis + utility belt + hip tasset armor plates
  const pelvis = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.2, 0.29, 4, 0.07), suitMat);
  pelvis.position.y = -0.02;
  const belt = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.095, 0.32, 4, 0.04), gunmetalMat);
  belt.position.y = 0.05;
  const buckle = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.085, 0.06, 3, 0.02), accentMat);
  buckle.position.set(0, 0.05, 0.155);

  const tassetGeo = new RoundedBoxGeometry(0.08, 0.22, 0.22, 3, 0.03);
  const tassetL = new THREE.Mesh(tassetGeo, deepArmorMat);
  tassetL.position.set(-0.24, -0.04, 0.01);
  tassetL.rotation.z = 0.18;
  const tassetR = tassetL.clone();
  tassetR.position.x = 0.24;
  tassetR.rotation.z = -0.18;

  hipsGroup.add(pelvis, belt, buckle, tassetL, tassetR);

  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.08, 0);
  hipsGroup.add(torsoGroup);

  // Tapered athletic hero torso (V-tapered silhouette)
  const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.28, 20), suitMat);
  abdomen.scale.set(1.06, 1, 0.72);
  abdomen.position.y = 0.14;
  torsoGroup.add(abdomen);

  const upperRib = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.23, 0.42, 24), deepArmorMat);
  upperRib.scale.set(1.08, 1, 0.74);
  upperRib.position.y = 0.43;
  torsoGroup.add(upperRib);

  // Sculpted pectoral chest plates & collar gorget
  const chestPlate = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.34, 0.18, 4, 0.06), armorMat);
  chestPlate.position.set(0, 0.46, 0.17);
  chestPlate.rotation.x = -0.09;
  torsoGroup.add(chestPlate);

  const sternumBezel = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.22, 0.09, 4, 0.03), trimMat);
  sternumBezel.position.set(0, 0.47, 0.24);
  torsoGroup.add(sternumBezel);

  const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), accentMat);
  chestCore.position.set(0, 0.47, 0.295);
  torsoGroup.add(chestCore);

  if (glowTex) {
    const coreGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    coreGlow.scale.set(0.38, 0.38, 1);
    coreGlow.position.set(0, 0.47, 0.31);
    torsoGroup.add(coreGlow);
  }

  // Sculpted high tech gorget collar framing neck
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.26, 0.12, 20, 1, true), trimMat);
  collar.material = trimMat.clone();
  collar.material.side = THREE.DoubleSide;
  collar.position.set(0, 0.65, -0.02);
  torsoGroup.add(collar);

  // Back Jetpack + Sculpted Thruster Bells + Twin Plasma Exhaust Flames
  const jetPackHousing = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.42, 0.2, 4, 0.05), gunmetalMat);
  jetPackHousing.position.set(0, 0.43, -0.22);
  const jetTrim = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.08, 0.06, 3, 0.02), accentMat);
  jetTrim.position.set(0, 0.52, -0.31);
  torsoGroup.add(jetPackHousing, jetTrim);

  // Mini stabilizer winglets on jetpack
  const finGeo = new RoundedBoxGeometry(0.24, 0.04, 0.16, 3, 0.015);
  const finL = new THREE.Mesh(finGeo, armorMat);
  finL.position.set(-0.24, 0.52, -0.24);
  finL.rotation.z = 0.36;
  finL.rotation.y = 0.25;
  const finR = finL.clone();
  finR.position.x = 0.24;
  finR.rotation.z = -0.36;
  finR.rotation.y = -0.25;
  torsoGroup.add(finL, finR);

  const nozzleGeo = new THREE.CylinderGeometry(0.058, 0.086, 0.15, 16);
  const nozzleL = new THREE.Mesh(nozzleGeo, trimMat);
  nozzleL.position.set(-0.11, 0.2, -0.24);
  nozzleL.rotation.x = 0.14;
  const nozzleR = nozzleL.clone();
  nozzleR.position.x = 0.11;
  torsoGroup.add(nozzleL, nozzleR);

  const jetFlameL = buildPlasmaFlameCone(secondaryHex);
  jetFlameL.position.set(-0.11, 0.14, -0.25);
  jetFlameL.rotation.x = 0.14;
  const jetFlameR = buildPlasmaFlameCone(secondaryHex);
  jetFlameR.position.set(0.11, 0.14, -0.25);
  jetFlameR.rotation.x = 0.14;
  torsoGroup.add(jetFlameL, jetFlameR);

  // Sculpted flowing energy cape / scarf anchored behind shoulders
  const capeGeo = new THREE.PlaneGeometry(0.46, 0.84, 6, 12);
  const posAttr = capeGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i); // +0.42 top .. -0.42 bottom
    const vNorm = (0.42 - py) / 0.84; // 0 top -> 1 bottom
    const taper = 0.72 + vNorm * 0.48;
    const waveZ = -Math.sin(vNorm * Math.PI * 0.8) * 0.08 + Math.cos(px * 9) * 0.015 * vNorm;
    posAttr.setXYZ(i, px * taper, py - 0.42, waveZ);
  }
  capeGeo.computeVertexNormals();
  const capeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(profile.capeColor),
    roughness: 0.55,
    metalness: 0.15,
    sheen: 0.6,
    sheenColor: new THREE.Color(secondaryHex),
    side: THREE.DoubleSide,
  });
  const cape = new THREE.Mesh(capeGeo, capeMat);
  cape.position.set(0, 0.62, -0.31);
  cape.rotation.x = 0.16;
  torsoGroup.add(cape);

  // Sculpted Layered Shoulder Pauldrons
  const buildPauldron = (side: -1 | 1) => {
    const pGroup = new THREE.Group();
    pGroup.position.set(side * 0.36, 0.57, 0);
    pGroup.rotation.z = -side * 0.24;
    const outerPlate = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.15, 0.3, 4, 0.05), trimMat);
    const innerPlate = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.11, 0.24, 3, 0.04), armorMat);
    innerPlate.position.set(side * 0.03, 0.04, 0);
    const trimGlow = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.03, 0.26, 2, 0.01), accentMat);
    trimGlow.position.set(side * 0.02, 0.09, 0);
    pGroup.add(outerPlate, innerPlate, trimGlow);
    torsoGroup.add(pGroup);
  };
  buildPauldron(-1);
  buildPauldron(1);

  // ============================================================================
  // Sculpted Hero Head, Contoured Aero Helmet & Panoramic Visor
  // ============================================================================
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.84, 0.01);
  torsoGroup.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.11, 0.16, 16), suitMat);
  neck.position.y = -0.17;
  headGroup.add(neck);

  // Sculpted Jaw & Face Base (tapered behind visor plane to prevent any overlap)
  const jawBase = new THREE.Mesh(new THREE.SphereGeometry(0.24, 28, 24), skinMat);
  jawBase.scale.set(0.88, 1.0, 0.84);
  headGroup.add(jawBase);

  const chin = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.12, 0.15, 4, 0.055), skinMat);
  chin.position.set(0, -0.14, 0.065);
  chin.rotation.x = 0.2;
  headGroup.add(chin);

  // Subtle sculpted nose & refined warm mouth contour
  const nose = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.052, 0.045, 3, 0.015), skinMat);
  nose.position.set(0, -0.03, 0.21);
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0xb45349, roughness: 0.5 });
  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.034, 0.005, 8, 16, Math.PI * 0.65),
    mouthMat
  );
  smile.position.set(0, -0.105, 0.192);
  smile.rotation.z = -Math.PI * 0.825;
  headGroup.add(nose, smile);

  // Contoured Aero Helmet Crown (clears brow cleanly without intersecting visor)
  const helmetCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.275, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.43),
    trimMat
  );
  helmetCrown.position.set(0, 0.075, -0.02);
  helmetCrown.scale.set(0.98, 0.96, 1.0);
  headGroup.add(helmetCrown);

  const helmetBand = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.075, 0.4, 4, 0.032), armorMat);
  helmetBand.position.set(0, 0.135, -0.035);
  headGroup.add(helmetBand);

  const cheekGeo = new RoundedBoxGeometry(0.09, 0.17, 0.24, 3, 0.04);
  const cheekL = new THREE.Mesh(cheekGeo, trimMat);
  cheekL.position.set(-0.22, -0.055, 0.01);
  cheekL.rotation.y = 0.28;
  const cheekR = cheekL.clone();
  cheekR.position.x = 0.22;
  cheekR.rotation.y = -0.28;
  headGroup.add(cheekL, cheekR);

  // Ear comms hubs + glowing ring + slender antenna
  const buildEarPod = (side: -1 | 1) => {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 20), gunmetalMat);
    pod.rotation.z = Math.PI / 2;
    pod.position.set(side * 0.27, 0.01, -0.02);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.013, 10, 24), accentMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(side * 0.303, 0.01, -0.02);
    headGroup.add(pod, ring);
  };
  buildEarPod(-1);
  buildEarPod(1);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.016, 0.22, 10), gunmetalMat);
  antenna.position.set(0.275, 0.18, -0.06);
  antenna.rotation.z = -0.14;
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), accentMat);
  antennaTip.position.set(0.295, 0.29, -0.06);
  headGroup.add(antenna, antennaTip);

  // Character-Specific Crown Geometry
  let haloGroup: THREE.Group | undefined;
  if (characterId === 'nova') {
    const finL = new THREE.Mesh(new RoundedBoxGeometry(0.045, 0.17, 0.3, 3, 0.02), accentMat);
    finL.position.set(-0.075, 0.305, -0.05);
    finL.rotation.set(-0.32, 0, 0.22);
    const finR = finL.clone();
    finR.position.x = 0.075;
    finR.rotation.z = -0.22;
    const crestCenter = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.095, 0.34, 3, 0.02), hairMat);
    crestCenter.position.set(0, 0.295, -0.04);
    crestCenter.rotation.x = -0.18;
    headGroup.add(finL, finR, crestCenter);
  } else if (characterId === 'kael') {
    haloGroup = new THREE.Group();
    haloGroup.position.set(0, 0.38, -0.03);
    const gyroRing = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.022, 12, 36), accentMat);
    gyroRing.rotation.x = Math.PI / 2.2;
    haloGroup.add(gyroRing);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const node = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), trimMat);
      node.position.set(Math.cos(a) * 0.23, 0.035, Math.sin(a) * 0.23);
      haloGroup.add(node);
    }
    headGroup.add(haloGroup);
  } else {
    const wingGeo = new RoundedBoxGeometry(0.045, 0.22, 0.17, 3, 0.015);
    const wL = new THREE.Mesh(wingGeo, accentMat);
    wL.position.set(-0.23, 0.25, -0.02);
    wL.rotation.set(-0.25, -0.2, 0.48);
    const wR = wL.clone();
    wR.position.x = 0.23;
    wR.rotation.set(-0.25, 0.2, -0.48);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), accentMat);
    gem.position.set(0, 0.29, 0.13);
    headGroup.add(wL, wR, gem);
  }

  // Deep Dark Optic Backing + Bright Glowing Eyes + Crystal-Clear Tinted Visor
  const eyeSocketBg = new THREE.Mesh(
    new THREE.CylinderGeometry(0.222, 0.222, 0.115, 28, 1, true, -Math.PI * 0.32, Math.PI * 0.64),
    new THREE.MeshBasicMaterial({ color: 0x040814, side: THREE.DoubleSide })
  );
  eyeSocketBg.position.set(0, 0.032, 0.004);
  headGroup.add(eyeSocketBg);

  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.046, 16, 16), eyeGlowMat);
  leftEye.scale.set(1.12, 1.05, 0.52);
  leftEye.position.set(-0.086, 0.032, 0.214);
  const rightEye = leftEye.clone();
  rightEye.position.x = 0.086;
  headGroup.add(leftEye, rightEye);

  const leftPupil = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 12), pupilMat);
  leftPupil.scale.set(1, 1.15, 0.58);
  leftPupil.position.set(-0.086, 0.032, 0.236);
  const rightPupil = leftPupil.clone();
  rightPupil.position.x = 0.086;
  headGroup.add(leftPupil, rightPupil);

  const browGeo = new RoundedBoxGeometry(0.082, 0.016, 0.025, 2, 0.006);
  const leftBrow = new THREE.Mesh(browGeo, accentMat);
  leftBrow.position.set(-0.086, 0.086, 0.232);
  const rightBrow = leftBrow.clone();
  rightBrow.position.x = 0.086;
  headGroup.add(leftBrow, rightBrow);

  const visorGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.278, 0.272, 0.145, 32, 1, true, -Math.PI * 0.35, Math.PI * 0.7),
    visorMat
  );
  visorGlass.position.set(0, 0.036, 0.014);
  headGroup.add(visorGlass);

  // Curved metallic upper visor brow frame
  const visorRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.275, 0.015, 10, 32, Math.PI * 0.7),
    gunmetalMat
  );
  visorRim.rotation.x = Math.PI / 2;
  visorRim.rotation.z = -Math.PI * 0.85;
  visorRim.position.set(0, 0.11, 0.014);
  headGroup.add(visorRim);

  // ============================================================================
  // Articulated Arms + Sculpted Gauntlets & Thumbed Hands
  // ============================================================================
  const buildArm = (side: -1 | 1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.4, 0.54, 0);

    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.082, 14, 14), gunmetalMat);
    armPivot.add(shoulderJoint);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.26, 14), suitMat);
    upper.position.y = -0.14;
    const bicepPlate = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.14, 0.14, 3, 0.04), deepArmorMat);
    bicepPlate.position.set(side * 0.015, -0.14, 0);
    armPivot.add(upper, bicepPlate);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), gunmetalMat);
    elbowJoint.position.y = -0.28;
    armPivot.add(elbowJoint);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.set(0, -0.28, 0);

    const gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.062, 0.26, 8), armorMat);
    gauntlet.position.y = -0.13;
    const bracerRing = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.013, 8, 20), accentMat);
    bracerRing.rotation.x = Math.PI / 2;
    bracerRing.position.y = -0.19;

    // Articulated armored hand + thumb (replaces primitive sphere hand)
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.28, 0.01);
    const palm = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.1, 0.11, 3, 0.03), trimMat);
    const fingers = new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.07, 0.09, 2, 0.025), gunmetalMat);
    fingers.position.set(0, -0.05, 0.02);
    const thumb = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.06, 0.045, 2, 0.012), trimMat);
    thumb.position.set(-side * 0.05, -0.015, 0.05);
    thumb.rotation.z = side * 0.35;
    handGroup.add(palm, fingers, thumb);

    forearmPivot.add(gauntlet, bracerRing, handGroup);
    armPivot.add(forearmPivot);
    torsoGroup.add(armPivot);
    return { armPivot, forearmPivot };
  };

  const { armPivot: leftArm, forearmPivot: leftForearm } = buildArm(-1);
  const { armPivot: rightArm, forearmPivot: rightForearm } = buildArm(1);

  // ============================================================================
  // Articulated Legs + Knee Guards + Sculpted Mag-Boots
  // ============================================================================
  const buildLeg = (side: -1 | 1) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.145, -0.04, 0);

    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 14), gunmetalMat);
    legPivot.add(hipJoint);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.084, 0.36, 16), suitMat);
    thigh.position.y = -0.2;
    const thighArmor = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.24, 0.16, 3, 0.04), deepArmorMat);
    thighArmor.position.set(side * 0.02, -0.18, 0.02);
    legPivot.add(thigh, thighArmor);

    const kneePad = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.14, 0.14, 3, 0.04), trimMat);
    kneePad.position.set(0, -0.4, 0.055);
    legPivot.add(kneePad);

    const shinPivot = new THREE.Group();
    shinPivot.position.set(0, -0.4, 0);

    const shinGreave = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.068, 0.38, 14), armorMat);
    shinGreave.position.y = -0.2;
    const ankleCollar = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.015, 8, 20), accentMat);
    ankleCollar.rotation.x = Math.PI / 2;
    ankleCollar.position.y = -0.35;

    // Multi-piece futuristic mag-boot
    const bootUpper = new THREE.Mesh(new RoundedBoxGeometry(0.165, 0.125, 0.28, 4, 0.045), trimMat);
    bootUpper.position.set(0, -0.42, 0.055);
    const bootToe = new THREE.Mesh(new RoundedBoxGeometry(0.155, 0.085, 0.12, 3, 0.03), armorMat);
    bootToe.position.set(0, -0.435, 0.155);
    const bootSole = new THREE.Mesh(new RoundedBoxGeometry(0.175, 0.045, 0.32, 3, 0.015), gunmetalMat);
    bootSole.position.set(0, -0.475, 0.065);
    const hoverVent = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.018, 0.18, 2, 0.008), accentMat);
    hoverVent.position.set(0, -0.495, 0.06);

    shinPivot.add(shinGreave, ankleCollar, bootUpper, bootToe, bootSole, hoverVent);
    legPivot.add(shinPivot);
    hipsGroup.add(legPivot);
    return { legPivot, shinPivot };
  };

  const { legPivot: leftLeg, shinPivot: leftShin } = buildLeg(-1);
  const { legPivot: rightLeg, shinPivot: rightShin } = buildLeg(1);

  enableShadows(root);

  return {
    group: root,
    rig: {
      root,
      hipsGroup,
      torsoGroup,
      headGroup,
      visorGlass,
      leftBrow,
      rightBrow,
      leftPupil,
      rightPupil,
      leftEye,
      rightEye,
      leftArm,
      leftForearm,
      rightArm,
      rightForearm,
      leftLeg,
      leftShin,
      rightLeg,
      rightShin,
      cape,
      jetFlameL,
      jetFlameR,
      chestCore,
      haloGroup,
    },
  };
}

export function animateArticulatedRig(
  rig: ArticulatedRig,
  state: CharacterAnimationState,
  t: number,
  lookTarget: { x: number; y: number } = { x: 0, y: 0 },
  prefersReduced = false,
  options: AnimateRigOptions = {}
) {
  // Subtle gyro halo rotation even when mostly still
  if (rig.haloGroup) {
    rig.haloGroup.rotation.y = t * 1.1;
  }

  // Natural eye blink & tracked optics
  const blinkPhase = t % 3.8;
  const blinkScaleY = !prefersReduced && blinkPhase > 3.66 ? 0.12 : 1;
  rig.leftEye.scale.y = blinkScaleY * 1.05;
  rig.rightEye.scale.y = blinkScaleY * 1.05;

  const eyeOffsetX = THREE.MathUtils.clamp(lookTarget.x * 0.022, -0.022, 0.022);
  const eyeOffsetY = THREE.MathUtils.clamp(lookTarget.y * 0.016, -0.016, 0.016);
  rig.leftPupil.position.set(-0.086 + eyeOffsetX, 0.032 + eyeOffsetY, 0.236);
  rig.rightPupil.position.set(0.086 + eyeOffsetX, 0.032 + eyeOffsetY, 0.236);

  rig.chestCore.rotation.y = t * 1.6;
  rig.chestCore.rotation.z = Math.sin(t * 1.2) * 0.15;

  // Reset joint rotations cleanly (negative Z swings left arm outward, positive Z swings right arm outward)
  rig.hipsGroup.position.set(0, 1.0, 0);
  rig.hipsGroup.rotation.set(0, 0, 0);
  rig.torsoGroup.position.set(0, 0.08, 0);
  rig.torsoGroup.rotation.set(0, 0, 0);
  rig.torsoGroup.scale.set(1, 1, 1);
  rig.headGroup.rotation.set(0, 0, 0);
  rig.leftBrow.rotation.z = 0;
  rig.rightBrow.rotation.z = 0;
  rig.leftArm.rotation.set(0, 0, -0.18);
  rig.rightArm.rotation.set(0, 0, 0.18);
  rig.leftForearm.rotation.set(-0.24, 0, -0.06);
  rig.rightForearm.rotation.set(-0.24, 0, 0.06);
  rig.leftLeg.rotation.set(0, 0, -0.04);
  rig.rightLeg.rotation.set(0, 0, 0.04);
  rig.leftShin.rotation.set(0, 0, 0);
  rig.rightShin.rotation.set(0, 0, 0);
  rig.cape.rotation.x = 0.16;

  // Jetpack plasma thruster flicker
  const flamePulse = prefersReduced ? 0.9 : 0.8 + Math.sin(t * 28) * 0.24;
  rig.jetFlameL.scale.set(1, flamePulse, 1);
  rig.jetFlameR.scale.set(1, flamePulse, 1);

  // ============================================================================
  // SEATED CYBER JET COCKPIT POSTURE (for Skybound 3D Energy Race)
  // ============================================================================
  if (options.seated) {
    rig.hipsGroup.position.set(0, 0.72, 0.02);
    rig.torsoGroup.rotation.x = 0.34;
    rig.headGroup.rotation.x = -0.22 - lookTarget.y * 0.12;
    rig.headGroup.rotation.y = lookTarget.x * 0.25;
    rig.leftLeg.rotation.set(-1.18, 0, -0.18);
    rig.rightLeg.rotation.set(-1.18, 0, 0.18);
    rig.leftShin.rotation.set(1.22, 0, 0);
    rig.rightShin.rotation.set(1.22, 0, 0);

    // Hands gripping sleek flight controls forward
    rig.leftArm.rotation.set(-0.98, 0, -0.14);
    rig.rightArm.rotation.set(-0.98, 0, 0.14);
    rig.leftForearm.rotation.set(-0.35, 0, 0);
    rig.rightForearm.rotation.set(-0.35, 0, 0);

    // Cape trailing fast horizontally in slipstream
    rig.cape.rotation.x = prefersReduced ? 1.05 : 1.08 + Math.sin(t * 14) * 0.12;
    rig.jetFlameL.scale.set(0.9, flamePulse * 1.4, 0.9);
    rig.jetFlameR.scale.set(0.9, flamePulse * 1.4, 0.9);

    if (prefersReduced) return;

    if (state === 'thinking') {
      rig.headGroup.rotation.y = 0.32 + Math.sin(t * 2) * 0.1;
      rig.leftBrow.rotation.z = -0.18;
      rig.rightBrow.rotation.z = 0.18;
    } else if (state === 'celebrate' || state === 'victory') {
      rig.torsoGroup.rotation.x = 0.16;
      rig.rightArm.rotation.set(-0.35, 0, 2.45 + Math.sin(t * 9) * 0.2);
      rig.rightForearm.rotation.x = -0.2;
      rig.jetFlameL.scale.set(1.15, flamePulse * 2.2, 1.15);
      rig.jetFlameR.scale.set(1.15, flamePulse * 2.2, 1.15);
    } else if (state === 'incorrect') {
      rig.headGroup.rotation.y = Math.sin(t * 9) * 0.22;
      rig.torsoGroup.rotation.x = 0.44;
    } else {
      // Dynamic aero sway while racing
      rig.torsoGroup.rotation.z = Math.sin(t * 3.6) * 0.045;
      rig.leftBrow.rotation.z = -0.1;
      rig.rightBrow.rotation.z = 0.1;
    }
    return;
  }

  if (prefersReduced) return;

  // ============================================================================
  // FULL HERO INSPECTOR & ARENA ANIMATION STATES
  // ============================================================================
  if (state === 'idle') {
    const breath = Math.sin(t * 2.3);
    rig.hipsGroup.position.y = 1.0 + breath * 0.015;
    rig.torsoGroup.scale.y = 1 + breath * 0.014;
    rig.headGroup.rotation.y = lookTarget.x * 0.38 + Math.sin(t * 0.85) * 0.08;
    rig.headGroup.rotation.x = -lookTarget.y * 0.22;
    rig.leftArm.rotation.set(Math.sin(t * 2.0) * 0.07, 0, -0.22);
    rig.rightArm.rotation.set(-Math.sin(t * 2.0) * 0.07, 0, 0.22);
    rig.leftForearm.rotation.set(-0.28 + breath * 0.04, 0, -0.06);
    rig.rightForearm.rotation.set(-0.28 + breath * 0.04, 0, 0.06);
    rig.cape.rotation.x = 0.18 + Math.sin(t * 2.8) * 0.055;
  } else if (state === 'walking' || state === 'running') {
    const isRun = state === 'running';
    const freq = isRun ? 11.2 : 6.0;
    const amp = isRun ? 0.82 : 0.46;
    const stride = Math.sin(t * freq);
    const bounce = Math.abs(stride);

    rig.hipsGroup.position.y = 0.99 + bounce * (isRun ? 0.095 : 0.04);
    rig.hipsGroup.rotation.y = stride * (isRun ? 0.12 : 0.06);
    rig.torsoGroup.rotation.x = isRun ? 0.24 : 0.09;
    rig.headGroup.rotation.x = isRun ? -0.18 : -0.06;
    rig.leftBrow.rotation.z = isRun ? -0.2 : 0;
    rig.rightBrow.rotation.z = isRun ? 0.2 : 0;

    rig.leftArm.rotation.x = stride * amp;
    rig.rightArm.rotation.x = -stride * amp;
    rig.leftForearm.rotation.x = isRun ? -1.05 : -0.58;
    rig.rightForearm.rotation.x = isRun ? -1.05 : -0.58;

    rig.leftLeg.rotation.x = -stride * amp;
    rig.rightLeg.rotation.x = stride * amp;
    rig.leftShin.rotation.x = Math.max(0.05, stride * (isRun ? 0.95 : 0.55));
    rig.rightShin.rotation.x = Math.max(0.05, -stride * (isRun ? 0.95 : 0.55));

    rig.cape.rotation.x = (isRun ? 0.78 : 0.36) + Math.sin(t * freq * 0.5) * 0.14;
    const fScale = isRun ? 1.85 : 1.1;
    rig.jetFlameL.scale.set(1, flamePulse * fScale, 1);
    rig.jetFlameR.scale.set(1, flamePulse * fScale, 1);
  } else if (state === 'jumping') {
    const hop = Math.abs(Math.sin(t * 5.0));
    rig.hipsGroup.position.y = 1.0 + hop * 0.42;
    rig.torsoGroup.rotation.x = -0.08 * hop;
    rig.leftArm.rotation.set(-0.2, 0, -2.35);
    rig.rightArm.rotation.set(-0.2, 0, 2.35);
    rig.leftForearm.rotation.x = -0.35;
    rig.rightForearm.rotation.x = -0.35;
    rig.leftLeg.rotation.x = -0.45 * hop;
    rig.rightLeg.rotation.x = -0.22 * hop;
    rig.leftShin.rotation.x = 0.85 * hop;
    rig.rightShin.rotation.x = 0.5 * hop;
    rig.cape.rotation.x = 0.55 + hop * 0.35;
    rig.jetFlameL.scale.set(1.2, flamePulse * 2.2, 1.2);
    rig.jetFlameR.scale.set(1.2, flamePulse * 2.2, 1.2);
  } else if (state === 'thinking') {
    rig.headGroup.rotation.y = 0.28 + Math.sin(t * 1.5) * 0.1;
    rig.headGroup.rotation.z = 0.12;
    rig.leftBrow.rotation.z = -0.15;
    rig.rightBrow.rotation.z = 0.22;
    rig.rightArm.rotation.set(-1.12, 0, 0.22);
    rig.rightForearm.rotation.x = -1.28;
    rig.leftArm.rotation.set(-0.18, 0, -0.18);
    rig.leftForearm.rotation.x = -0.48;
  } else if (state === 'celebrate' || state === 'victory') {
    const jump = Math.abs(Math.sin(t * 6.2));
    rig.hipsGroup.position.y = 1.0 + jump * (state === 'victory' ? 0.24 : 0.32);
    rig.leftArm.rotation.set(-0.25, 0, -2.42 - Math.sin(t * 10) * 0.18);
    rig.rightArm.rotation.set(-0.25, 0, 2.42 + Math.sin(t * 10) * 0.18);
    rig.leftForearm.rotation.x = -0.22;
    rig.rightForearm.rotation.x = -0.22;
    rig.leftLeg.rotation.x = Math.sin(t * 6.2) * 0.24;
    rig.rightLeg.rotation.x = -Math.sin(t * 6.2) * 0.24;
    rig.cape.rotation.x = 0.45 + jump * 0.25;
    rig.jetFlameL.scale.set(1.15, flamePulse * 1.9, 1.15);
    rig.jetFlameR.scale.set(1.15, flamePulse * 1.9, 1.15);
    if (state === 'victory') {
      rig.hipsGroup.rotation.y = Math.sin(t * 2.1) * 0.32;
    }
  } else if (state === 'incorrect') {
    rig.headGroup.rotation.y = Math.sin(t * 10) * 0.26;
    rig.leftBrow.rotation.z = 0.18;
    rig.rightBrow.rotation.z = -0.18;
    rig.torsoGroup.rotation.x = 0.16;
    rig.leftArm.rotation.x = 0.22;
    rig.rightArm.rotation.x = 0.22;
    rig.leftForearm.rotation.x = -0.42;
    rig.rightForearm.rotation.x = -0.42;
  }
}
