import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SatTeamId } from '../types/game.ts';

export type BirdAnimState = 'idle' | 'aiming' | 'flying' | 'impact' | 'celebrate';

export interface StylizedBirdRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  tailGroup: THREE.Group;
  upperBeak: THREE.Mesh;
  lowerBeak: THREE.Mesh;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  leftPupil: THREE.Mesh;
  rightPupil: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  crestGroup: THREE.Group;
}

/**
 * Builds an original stylized feathered Sky-Hawk / Aero-Jay bird hero
 * (original design for Bird Strike – SAT Battle; distinct from external IP).
 */
export function buildStylizedBirdRig(team: SatTeamId): StylizedBirdRig {
  const isBlue = team === 'BLUE';
  const primaryColor = isBlue ? 0x2563eb : 0xea580c;
  const secondaryColor = isBlue ? 0x06b6d4 : 0xf59e0b;
  const darkPlumage = isBlue ? 0x1e3a8a : 0x9a3412;

  const featherMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    roughness: 0.34,
    metalness: 0.14,
    sheen: 0.65,
    sheenColor: new THREE.Color(secondaryColor),
  });
  const trimFeatherMat = new THREE.MeshStandardMaterial({
    color: secondaryColor,
    emissive: secondaryColor,
    emissiveIntensity: 0.35,
    roughness: 0.28,
  });
  const wingTipMat = new THREE.MeshStandardMaterial({
    color: darkPlumage,
    roughness: 0.42,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.5,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.28,
    metalness: 0.15,
  });
  const scleraMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.15,
  });
  const irisMat = new THREE.MeshStandardMaterial({
    color: isBlue ? 0x38bdf8 : 0xf97316,
    emissive: isBlue ? 0x0284c7 : 0xc2410c,
    emissiveIntensity: 0.45,
  });
  const pupilMat = new THREE.MeshStandardMaterial({
    color: 0x020617,
    roughness: 0.1,
  });

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Aerodynamic sculpted bird body facing +Z forward
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 20), featherMat);
  torso.scale.set(0.96, 0.92, 1.18);
  bodyGroup.add(torso);

  // Plump ivory feathered chest/belly breastplate
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.37, 20, 16), bellyMat);
  belly.scale.set(0.84, 0.78, 0.92);
  belly.position.set(0, -0.09, 0.14);
  bodyGroup.add(belly);

  // Layered Aero-Goggles / Brow Collar Accent
  const scarf = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.045, 10, 28),
    trimFeatherMat
  );
  scarf.rotation.x = Math.PI / 2.25;
  scarf.position.set(0, -0.1, 0.04);
  bodyGroup.add(scarf);

  // Swept 3-feather crown crest
  const crestGroup = new THREE.Group();
  crestGroup.position.set(0, 0.4, 0.05);
  const crestC = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.24, 0.28, 3, 0.03), trimFeatherMat);
  crestC.position.set(0, 0.08, -0.04);
  crestC.rotation.x = -0.45;
  const crestL = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.18, 0.22, 3, 0.02), featherMat);
  crestL.position.set(-0.09, 0.05, -0.06);
  crestL.rotation.set(-0.48, 0, 0.28);
  const crestR = crestL.clone();
  crestR.position.x = 0.09;
  crestR.rotation.z = -0.28;
  crestGroup.add(crestC, crestL, crestR);
  bodyGroup.add(crestGroup);

  // Expressive Dual Eyes + Iris + Pupils + Brows (facing +Z)
  const buildEye = (side: -1 | 1) => {
    const x = side * 0.17;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 16), scleraMat);
    eye.scale.set(1.0, 1.12, 0.72);
    eye.position.set(x, 0.11, 0.43);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 14), irisMat);
    iris.scale.set(1.0, 1.1, 0.6);
    iris.position.set(x * 0.97, 0.11, 0.48);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 12), pupilMat);
    pupil.scale.set(1.0, 1.1, 0.65);
    pupil.position.set(x * 0.96, 0.11, 0.505);

    const brow = new THREE.Mesh(
      new RoundedBoxGeometry(0.16, 0.045, 0.07, 2, 0.015),
      wingTipMat
    );
    brow.position.set(x, 0.225, 0.45);
    brow.rotation.z = side * 0.22;

    bodyGroup.add(eye, iris, pupil, brow);
    return { eye, pupil, brow };
  };

  const lEye = buildEye(-1);
  const rEye = buildEye(1);

  // Articulated Upper & Lower Curved Beak
  const upperBeak = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.26, 8), beakMat);
  upperBeak.rotation.x = Math.PI / 2 + 0.12;
  upperBeak.position.set(0, 0.015, 0.59);

  const lowerBeak = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.18, 8), beakMat);
  lowerBeak.rotation.x = Math.PI / 2 - 0.15;
  lowerBeak.position.set(0, -0.055, 0.55);
  bodyGroup.add(upperBeak, lowerBeak);

  // Articulated Layered Wings (left/right pivots attached cleanly to torso flanks)
  const buildWing = (side: -1 | 1) => {
    const wPivot = new THREE.Group();
    wPivot.position.set(side * 0.41, 0.06, -0.02);

    const mainBlade = new THREE.Mesh(
      new RoundedBoxGeometry(0.46, 0.08, 0.34, 3, 0.03),
      featherMat
    );
    mainBlade.position.set(side * 0.22, 0, -0.02);
    const tipFeather = new THREE.Mesh(
      new RoundedBoxGeometry(0.28, 0.065, 0.24, 2, 0.02),
      wingTipMat
    );
    tipFeather.position.set(side * 0.42, -0.01, -0.06);
    tipFeather.rotation.y = side * -0.25;
    const stripe = new THREE.Mesh(
      new RoundedBoxGeometry(0.32, 0.045, 0.08, 2, 0.015),
      trimFeatherMat
    );
    stripe.position.set(side * 0.24, 0.03, 0.09);

    wPivot.add(mainBlade, tipFeather, stripe);
    bodyGroup.add(wPivot);
    return wPivot;
  };

  const leftWing = buildWing(-1);
  const rightWing = buildWing(1);

  // Splayed Tail Feather Fan (-Z back)
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, -0.02, -0.5);
  [-0.32, 0, 0.32].forEach((rotY, idx) => {
    const tf = new THREE.Mesh(
      new RoundedBoxGeometry(0.11, 0.05, 0.36, 2, 0.015),
      idx === 1 ? trimFeatherMat : wingTipMat
    );
    tf.rotation.y = rotY;
    tf.position.set(Math.sin(rotY) * 0.14, 0.03, -0.14);
    tailGroup.add(tf);
  });
  bodyGroup.add(tailGroup);

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return {
    root,
    bodyGroup,
    leftWing,
    rightWing,
    tailGroup,
    upperBeak,
    lowerBeak,
    leftEye: lEye.eye,
    rightEye: rEye.eye,
    leftPupil: lEye.pupil,
    rightPupil: rEye.pupil,
    leftBrow: lEye.brow,
    rightBrow: rEye.brow,
    crestGroup,
  };
}

export function animateBirdRig(
  rig: StylizedBirdRig,
  state: BirdAnimState,
  t: number,
  stretchFactor = 0,
  prefersReduced = false
) {
  // Blink cycle every ~3.4s
  const blinkPhase = t % 3.4;
  const blinkY = !prefersReduced && blinkPhase > 3.26 ? 0.15 : 1.12;
  rig.leftEye.scale.y = blinkY;
  rig.rightEye.scale.y = blinkY;

  rig.bodyGroup.position.set(0, 0, 0);
  rig.bodyGroup.rotation.set(0, 0, 0);
  rig.bodyGroup.scale.set(1, 1, 1);
  rig.leftWing.rotation.set(0, 0, -0.2);
  rig.rightWing.rotation.set(0, 0, 0.2);
  rig.tailGroup.rotation.set(0.15, 0, 0);
  rig.lowerBeak.rotation.x = Math.PI / 2 - 0.15;
  rig.leftBrow.rotation.z = -0.22;
  rig.rightBrow.rotation.z = 0.22;
  rig.crestGroup.rotation.x = 0;

  if (state === 'idle' || state === 'celebrate') {
    if (prefersReduced) return;
    const hopFreq = state === 'celebrate' ? 8.5 : 3.2;
    const amp = state === 'celebrate' ? 0.22 : 0.06;
    rig.bodyGroup.position.y = Math.abs(Math.sin(t * hopFreq)) * amp;
    rig.bodyGroup.rotation.z = Math.sin(t * (hopFreq * 0.5)) * 0.08;
    const flap = Math.sin(t * (state === 'celebrate' ? 16 : 6.5)) * 0.42;
    rig.leftWing.rotation.z = -0.35 + flap;
    rig.rightWing.rotation.z = 0.35 - flap;
    rig.tailGroup.rotation.x = 0.15 + Math.sin(t * 5) * 0.15;
    rig.crestGroup.rotation.x = Math.sin(t * 4.5) * 0.12;
    if (state === 'celebrate') {
      rig.lowerBeak.rotation.x = Math.PI / 2 - 0.42;
    }
  } else if (state === 'aiming') {
    // Determined squint + swept wings + squash pull back proportionally to slingshot stretch
    const s = Math.min(1, Math.max(0, stretchFactor));
    rig.bodyGroup.scale.set(1 - s * 0.1, 1 - s * 0.08, 1 + s * 0.18);
    rig.leftWing.rotation.set(0, -0.45 * s, -0.15 + Math.sin(t * 9) * 0.12);
    rig.rightWing.rotation.set(0, 0.45 * s, 0.15 - Math.sin(t * 9) * 0.12);
    rig.leftBrow.rotation.z = -0.45;
    rig.rightBrow.rotation.z = 0.45;
    rig.lowerBeak.rotation.x = Math.PI / 2 - (0.15 + s * 0.25);
  } else if (state === 'flying') {
    const rapidFlap = Math.sin(t * 22) * 0.65;
    rig.leftWing.rotation.set(-0.15, -0.25, rapidFlap);
    rig.rightWing.rotation.set(-0.15, 0.25, -rapidFlap);
    rig.lowerBeak.rotation.x = Math.PI / 2 - 0.45;
    rig.leftBrow.rotation.z = -0.48;
    rig.rightBrow.rotation.z = 0.48;
    rig.tailGroup.rotation.x = -0.1 + Math.sin(t * 18) * 0.2;
  } else if (state === 'impact') {
    rig.bodyGroup.scale.set(1.18, 0.85, 1.15);
    rig.leftWing.rotation.z = -0.95;
    rig.rightWing.rotation.z = 0.95;
    rig.leftEye.scale.set(1.2, 1.25, 0.72);
    rig.rightEye.scale.set(1.2, 1.25, 0.72);
    rig.leftBrow.rotation.z = 0.25;
    rig.rightBrow.rotation.z = -0.25;
  }
}
