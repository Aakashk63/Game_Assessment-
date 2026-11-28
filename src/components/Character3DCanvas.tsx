import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CHARACTERS, GUIDE_CHARACTER, VICTORY_CHARACTER } from '../data/characters';
import {
  animateArticulatedRig,
  ArticulatedRig,
  buildStylizedCharacterRig,
  disposeObject3D,
} from '../three/characterMesh';
import { CharacterAnimationState, CharacterId } from '../types/game';

interface Character3DCanvasProps {
  characterId: CharacterId;
  variant?: 'player' | 'guide' | 'victory';
  animationState?: CharacterAnimationState;
  interactive?: boolean;
  rotationOffset?: number;
  className?: string;
}

function createReticleTexture(accentHex: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const col = new THREE.Color(accentHex);
  const rgb = `${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(col.b * 255)}`;

  ctx.clearRect(0, 0, 256, 256);

  const radial = ctx.createRadialGradient(128, 128, 14, 128, 128, 122);
  radial.addColorStop(0, `rgba(${rgb}, 0.32)`);
  radial.addColorStop(0.65, `rgba(${rgb}, 0.08)`);
  radial.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = `rgba(${rgb}, 0.85)`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255, 255, 255, 0.45)`;
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const inner = i % 3 === 0 ? 94 : 100;
    ctx.strokeStyle = i % 3 === 0 ? `rgba(${rgb}, 0.9)` : `rgba(148, 163, 184, 0.55)`;
    ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * inner, 128 + Math.sin(a) * inner);
    ctx.lineTo(128 + Math.cos(a) * 106, 128 + Math.sin(a) * 106);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBeamFadeTexture(accentHex: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const col = new THREE.Color(accentHex);
  const rgb = `${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(col.b * 255)}`;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, `rgba(${rgb}, 0)`);
  grad.addColorStop(0.55, `rgba(${rgb}, 0.06)`);
  grad.addColorStop(1, `rgba(${rgb}, 0.24)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function FallbackIllustratedCharacter({
  characterId,
  variant = 'player',
  animationState = 'idle',
}: {
  characterId: CharacterId;
  variant: 'player' | 'guide' | 'victory';
  animationState: CharacterAnimationState;
}) {
  const profile = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0];
  const mainColor =
    variant === 'guide'
      ? GUIDE_CHARACTER.primaryColor
      : variant === 'victory'
      ? VICTORY_CHARACTER.primaryColor
      : profile.primaryColor;
  const secColor =
    variant === 'guide'
      ? GUIDE_CHARACTER.accentColor
      : variant === 'victory'
      ? VICTORY_CHARACTER.accentColor
      : profile.secondaryColor;

  const animClass =
    animationState === 'celebrate' || animationState === 'victory' || animationState === 'jumping'
      ? 'animate-bounce'
      : animationState === 'incorrect'
      ? 'animate-pulse'
      : '';

  return (
    <div className={`w-full h-full flex items-center justify-center ${animClass}`}>
      <svg viewBox="0 0 180 220" className="w-full h-full max-h-[240px] drop-shadow-lg" aria-label={profile.name}>
        <ellipse cx="90" cy="204" rx="48" ry="10" fill="rgba(56,189,248,0.22)" />
        <path d="M54 100 L34 176 L146 176 L126 100 Z" fill={profile.capeColor} opacity="0.92" />
        <path d="M56 86 L124 86 L116 144 L64 144 Z" fill={mainColor} />
        <polygon points="90,94 102,110 90,126 78,110" fill={secColor} />
        <path d="M62 52 Q90 22 118 52 L114 78 Q90 88 66 78 Z" fill="#e2e8f0" />
        <path d="M68 48 Q90 40 112 48 L110 64 Q90 70 70 64 Z" fill="#040916" />
        <circle cx="80" cy="56" r="4" fill={secColor} />
        <circle cx="100" cy="56" r="4" fill={secColor} />
      </svg>
    </div>
  );
}

export function Character3DCanvas({
  characterId,
  variant = 'player',
  animationState = 'idle',
  interactive = false,
  rotationOffset = 0,
  className = '',
}: Character3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const animStateRef = useRef<CharacterAnimationState>(animationState);
  const targetRotationRef = useRef<number>(rotationOffset);
  const lookTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [webglFailed, setWebglFailed] = useState(false);

  animStateRef.current = animationState;

  useEffect(() => {
    targetRotationRef.current = rotationOffset;
  }, [rotationOffset]);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(48, host.clientWidth || 240);
    const height = Math.max(48, host.clientHeight || 240);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const profile = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0];
    const accentHex =
      variant === 'guide'
        ? GUIDE_CHARACTER.accentColor
        : variant === 'victory'
        ? VICTORY_CHARACTER.accentColor
        : profile.secondaryColor;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.92;

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 1.48, 4.95);
    camera.lookAt(0, 1.16, 0);

    // Three-point AAA Studio Lighting with soft cast shadows
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.65);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
    keyLight.position.set(2.8, 5.2, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -2;
    keyLight.shadow.camera.right = 2;
    keyLight.shadow.camera.top = 3;
    keyLight.shadow.camera.bottom = -1;
    keyLight.shadow.bias = -0.0005;

    const rimLight = new THREE.DirectionalLight(new THREE.Color(accentHex), 1.8);
    rimLight.position.set(-3.2, 3.0, -3.2);
    const fillLight = new THREE.PointLight(new THREE.Color(profile.primaryColor), 1.4, 8);
    fillLight.position.set(2.2, 1.4, 2.4);

    scene.add(hemi, keyLight, rimLight, fillLight);

    // Sculpted Holographic Command Pedestal
    const pedestalGroup = new THREE.Group();
    const lowerBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 1.18, 0.09, 48),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.78 })
    );
    lowerBase.position.y = 0.045;
    lowerBase.receiveShadow = true;

    const upperDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 0.98, 0.06, 48),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.25, metalness: 0.65 })
    );
    upperDeck.position.y = 0.1;
    upperDeck.receiveShadow = true;

    const neonRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.02, 14, 64),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentHex),
        emissive: new THREE.Color(accentHex),
        emissiveIntensity: 0.85,
        roughness: 0.24,
      })
    );
    neonRing.rotation.x = Math.PI / 2;
    neonRing.position.y = 0.132;

    const reticleTex = createReticleTexture(accentHex);
    const reticleDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.9, 48),
      new THREE.MeshBasicMaterial({
        map: reticleTex ?? undefined,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    reticleDisc.rotation.x = -Math.PI / 2;
    reticleDisc.position.y = 0.133;

    // Subtle rising volumetric studio energy aura cylinder with soft vertical gradient fade
    const beamTex = createBeamFadeTexture(accentHex);
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTex ?? undefined,
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beamWall = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 0.65, 48, 1, true), beamMat);
    beamWall.position.y = 0.44;

    pedestalGroup.add(lowerBase, upperDeck, neonRing, reticleDisc, beamWall);
    scene.add(pedestalGroup);

    // Floating holographic ambient dust motes around hero
    const particleCount = 26;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2 * 2.3;
      const rad = 0.55 + (i % 5) * 0.12;
      pPositions[i * 3] = Math.cos(angle) * rad;
      pPositions[i * 3 + 1] = 0.25 + ((i * 0.17) % 1.9);
      pPositions[i * 3 + 2] = Math.sin(angle) * rad;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const particles = new THREE.Points(
      particleGeo,
      new THREE.PointsMaterial({
        color: new THREE.Color(accentHex),
        size: 0.036,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    scene.add(particles);

    const built = buildStylizedCharacterRig(characterId, variant);
    built.group.position.y = 0.135;
    scene.add(built.group);
    const rig: ArticulatedRig | undefined = built.rig;

    let isDragging = false;
    let lastX = 0;
    let currentRot = targetRotationRef.current;

    const onPointerDown = (e: PointerEvent) => {
      if (!interactive) return;
      isDragging = true;
      lastX = e.clientX;
    };
    const onPointerMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
        lookTargetRef.current = { x: THREE.MathUtils.clamp(nx, -1, 1), y: THREE.MathUtils.clamp(ny, -1, 1) };
      }
      if (!isDragging || !interactive) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      targetRotationRef.current += dx * 0.015;
    };
    const onPointerUp = () => {
      isDragging = false;
    };

    const canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;
      const state = animStateRef.current;

      // Damped silky rotation smoothing
      currentRot += (targetRotationRef.current - currentRot) * Math.min(1, dt * 10);
      built.group.rotation.y = currentRot;
      built.group.position.y = 0.135;

      if (!prefersReduced) {
        reticleDisc.rotation.z = t * 0.35;
        beamMat.opacity = 0.65 + Math.sin(t * 2.2) * 0.15;
        const attr = particleGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < particleCount; i++) {
          let py = attr.getY(i) + dt * 0.24;
          if (py > 2.25) py = 0.2;
          attr.setY(i, py);
        }
        attr.needsUpdate = true;
      }

      if (rig) {
        animateArticulatedRig(rig, state, t, lookTargetRef.current, prefersReduced);
      } else if (!prefersReduced) {
        built.group.position.y =
          0.135 +
          (state === 'celebrate' || state === 'victory'
            ? Math.abs(Math.sin(t * 6)) * 0.25
            : Math.sin(t * 2.4) * 0.07);
        built.group.rotation.y += Math.sin(t * 0.8) * 0.18;
      }

      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      if (!host) return;
      const w = Math.max(48, host.clientWidth || 240);
      const h = Math.max(48, host.clientHeight || 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(host);
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', handleResize);
      disposeObject3D(scene);
      reticleTex?.dispose();
      beamTex?.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [characterId, variant, interactive]);

  if (webglFailed) {
    return (
      <div className={className}>
        <FallbackIllustratedCharacter
          characterId={characterId}
          variant={variant}
          animationState={animationState}
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`w-full h-full overflow-hidden ${interactive ? 'cursor-grab active:cursor-grabbing' : ''} ${className}`}
      aria-label={`3D Character ${characterId}`}
    />
  );
}
