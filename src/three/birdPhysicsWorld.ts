import * as CANNON from 'cannon-es';
import type { BuildingBlockSnapshot, SatTeamId } from '../types/game.ts';

export const GRAVITY_Y = -12.0;

export const BLUE_SLINGSHOT_ORIGIN: [number, number, number] = [-10.5, 2.35, 0];
export const ORANGE_SLINGSHOT_ORIGIN: [number, number, number] = [10.5, 2.35, 0];
export const BLUE_FORTRESS_X = -17.0;
export const ORANGE_FORTRESS_X = 17.0;

interface BlockBlueprint {
  suffix: string;
  tier: 1 | 2 | 3 | 4;
  dx: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  mass: number;
  maxHp: number;
}

const FORTRESS_BLUEPRINT: BlockBlueprint[] = [
  // Tier 1: Four heavy base pillars + front wall + 2 inner supply crates (y = 0 .. 1.2)
  { suffix: 'p1', tier: 1, dx: -1.5, y: 0.6, z: -0.68, hx: 0.36, hy: 0.6, hz: 0.42, mass: 8.0, maxHp: 115 },
  { suffix: 'p2', tier: 1, dx: -1.5, y: 0.6, z: 0.68, hx: 0.36, hy: 0.6, hz: 0.42, mass: 8.0, maxHp: 115 },
  { suffix: 'p3', tier: 1, dx: 1.5, y: 0.6, z: -0.68, hx: 0.36, hy: 0.6, hz: 0.42, mass: 8.0, maxHp: 115 },
  { suffix: 'p4', tier: 1, dx: 1.5, y: 0.6, z: 0.68, hx: 0.36, hy: 0.6, hz: 0.42, mass: 8.0, maxHp: 115 },
  { suffix: 'wall', tier: 1, dx: 0.0, y: 0.55, z: 0.0, hx: 0.42, hy: 0.55, hz: 0.9, mass: 6.5, maxHp: 100 },
  { suffix: 'crate1', tier: 1, dx: -0.78, y: 0.34, z: 0.0, hx: 0.3, hy: 0.34, hz: 0.34, mass: 3.2, maxHp: 60 },
  { suffix: 'crate2', tier: 1, dx: 0.78, y: 0.34, z: 0.0, hx: 0.3, hy: 0.34, hz: 0.34, mass: 3.2, maxHp: 60 },

  // Tier 2: Horizontal reinforced lintel beams & central deck (y = 1.2 .. 1.72)
  { suffix: 'bL', tier: 2, dx: -1.5, y: 1.46, z: 0.0, hx: 0.4, hy: 0.26, hz: 1.18, mass: 5.5, maxHp: 95 },
  { suffix: 'bR', tier: 2, dx: 1.5, y: 1.46, z: 0.0, hx: 0.4, hy: 0.26, hz: 1.18, mass: 5.5, maxHp: 95 },
  { suffix: 'deck', tier: 2, dx: 0.0, y: 1.46, z: 0.0, hx: 1.06, hy: 0.26, hz: 1.12, mass: 6.0, maxHp: 100 },

  // Tier 3: Upper battlement towers + mid crates (y = 1.72 .. 2.82)
  { suffix: 't1', tier: 3, dx: -1.2, y: 2.27, z: -0.58, hx: 0.32, hy: 0.55, hz: 0.35, mass: 4.5, maxHp: 85 },
  { suffix: 't2', tier: 3, dx: -1.2, y: 2.27, z: 0.58, hx: 0.32, hy: 0.55, hz: 0.35, mass: 4.5, maxHp: 85 },
  { suffix: 't3', tier: 3, dx: 1.2, y: 2.27, z: -0.58, hx: 0.32, hy: 0.55, hz: 0.35, mass: 4.5, maxHp: 85 },
  { suffix: 't4', tier: 3, dx: 1.2, y: 2.27, z: 0.58, hx: 0.32, hy: 0.55, hz: 0.35, mass: 4.5, maxHp: 85 },
  { suffix: 'midCrateL', tier: 3, dx: -0.38, y: 2.04, z: 0.0, hx: 0.3, hy: 0.32, hz: 0.34, mass: 2.8, maxHp: 55 },
  { suffix: 'midCrateR', tier: 3, dx: 0.38, y: 2.04, z: 0.0, hx: 0.3, hy: 0.32, hz: 0.34, mass: 2.8, maxHp: 55 },

  // Tier 4: Mid-crown bridge, high lookout columns, sky deck & towering core (y = 2.82 .. 5.45)
  { suffix: 'roof', tier: 2, dx: 0.0, y: 3.06, z: 0.0, hx: 1.6, hy: 0.24, hz: 1.0, mass: 5.0, maxHp: 90 },
  { suffix: 'h1', tier: 3, dx: -0.82, y: 3.74, z: 0.0, hx: 0.3, hy: 0.44, hz: 0.56, mass: 4.0, maxHp: 80 },
  { suffix: 'h2', tier: 3, dx: 0.82, y: 3.74, z: 0.0, hx: 0.3, hy: 0.44, hz: 0.56, mass: 4.0, maxHp: 80 },
  { suffix: 'highCrate', tier: 3, dx: 0.0, y: 3.6, z: 0.0, hx: 0.28, hy: 0.3, hz: 0.3, mass: 2.5, maxHp: 50 },
  { suffix: 'skyRoof', tier: 4, dx: 0.0, y: 4.4, z: 0.0, hx: 1.28, hy: 0.22, hz: 0.78, mass: 4.2, maxHp: 85 },
  { suffix: 'core', tier: 4, dx: 0.0, y: 5.04, z: 0.0, hx: 0.44, hy: 0.42, hz: 0.44, mass: 3.5, maxHp: 110 },
];

export function createTeamFortressBlocks(team: SatTeamId): BuildingBlockSnapshot[] {
  const centerX = team === 'BLUE' ? BLUE_FORTRESS_X : ORANGE_FORTRESS_X;
  const mirror = team === 'BLUE' ? 1 : -1;
  return FORTRESS_BLUEPRINT.map((bp) => ({
    id: `${team}_${bp.suffix}`,
    team,
    tier: bp.tier,
    pos: [centerX + bp.dx * mirror, bp.y, bp.z],
    quat: [0, 0, 0, 1],
    halfExtents: [bp.hx, bp.hy, bp.hz],
    hp: bp.maxHp,
    maxHp: bp.maxHp,
    destroyed: false,
  }));
}

export function createInitialFortressBlocks(): BuildingBlockSnapshot[] {
  return [...createTeamFortressBlocks('BLUE'), ...createTeamFortressBlocks('ORANGE')];
}

export function computeTrajectoryPoints(
  origin: [number, number, number],
  velocity: [number, number, number],
  steps = 34,
  stepDt = 0.055
): [number, number, number][] {
  const pts: [number, number, number][] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i * stepDt;
    const x = origin[0] + velocity[0] * t;
    const y = origin[1] + velocity[1] * t + 0.5 * GRAVITY_Y * t * t;
    const z = origin[2] + velocity[2] * t;
    if (y < 0.08) break;
    pts.push([x, y, z]);
  }
  return pts;
}

export interface PhysicsImpactEvent {
  point: [number, number, number];
  intensity: number;
  blockId: string;
  team: SatTeamId;
}

interface InternalBlockRuntime {
  snapshot: BuildingBlockSnapshot;
  body: CANNON.Body;
  initialPos: [number, number, number];
  damagedApplied: number;
}

export class BirdPhysicsSimulation {
  public readonly world: CANNON.World;
  private blockMap = new Map<string, InternalBlockRuntime>();
  private bodyIdToBlockId = new Map<number, string>();
  private blockMaterial: CANNON.Material;
  private birdMaterial: CANNON.Material;
  private groundMaterial: CANNON.Material;
  public activeBirdBody: CANNON.Body | null = null;
  private activeBirdTargetTeam: SatTeamId | null = null;
  private activeBirdHasHit = false;
  private onImpactCallback?: (evt: PhysicsImpactEvent) => void;

  constructor(
    initialBlocks: BuildingBlockSnapshot[],
    onImpact?: (evt: PhysicsImpactEvent) => void
  ) {
    this.onImpactCallback = onImpact;
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, GRAVITY_Y, 0),
    });
    // NaiveBroadphase avoids stale SAPBroadphase AABB caches across multi-shot resets
    this.world.broadphase = new CANNON.NaiveBroadphase();
    this.world.allowSleep = true;

    this.groundMaterial = new CANNON.Material('ground');
    this.blockMaterial = new CANNON.Material('block');
    this.birdMaterial = new CANNON.Material('bird');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.groundMaterial, this.blockMaterial, {
        friction: 0.72,
        restitution: 0.12,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.blockMaterial, this.blockMaterial, {
        friction: 0.68,
        restitution: 0.14,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.birdMaterial, this.blockMaterial, {
        friction: 0.45,
        restitution: 0.34,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.birdMaterial, this.groundMaterial, {
        friction: 0.55,
        restitution: 0.35,
      })
    );

    const groundBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: this.groundMaterial,
    });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);

    this.syncFromSnapshots(initialBlocks);
  }

  public syncFromSnapshots(snapshots: BuildingBlockSnapshot[]) {
    for (const snap of snapshots) {
      const bp = FORTRESS_BLUEPRINT.find((b) => `${snap.team}_${b.suffix}` === snap.id);
      const baseMass = bp?.mass ?? 5;
      const existing = this.blockMap.get(snap.id);
      if (existing) {
        existing.snapshot = { ...snap };
        if (snap.destroyed) {
          existing.body.collisionResponse = false;
          existing.body.collisionFilterMask = 0;
          existing.body.type = CANNON.Body.KINEMATIC;
          existing.body.position.set(snap.pos[0], -15, snap.pos[2]);
          existing.body.velocity.setZero();
          existing.body.angularVelocity.setZero();
          existing.body.aabbNeedsUpdate = true;
          existing.body.updateAABB();
        } else {
          existing.body.type = CANNON.Body.DYNAMIC;
          existing.body.mass = baseMass;
          existing.body.updateMassProperties();
          existing.body.collisionResponse = true;
          existing.body.collisionFilterMask = -1;
          existing.body.position.set(snap.pos[0], snap.pos[1], snap.pos[2]);
          existing.body.quaternion.set(snap.quat[0], snap.quat[1], snap.quat[2], snap.quat[3]);
          existing.body.velocity.setZero();
          existing.body.angularVelocity.setZero();
          existing.body.aabbNeedsUpdate = true;
          existing.body.updateAABB();
          existing.body.wakeUp();
        }
        continue;
      }

      const mass = snap.destroyed ? 0 : baseMass;
      const body = new CANNON.Body({
        mass,
        material: this.blockMaterial,
        shape: new CANNON.Box(
          new CANNON.Vec3(snap.halfExtents[0], snap.halfExtents[1], snap.halfExtents[2])
        ),
        linearDamping: 0.16,
        angularDamping: 0.25,
        sleepSpeedLimit: 0.24,
        sleepTimeLimit: 0.45,
      });
      body.position.set(snap.pos[0], snap.destroyed ? -15 : snap.pos[1], snap.pos[2]);
      body.quaternion.set(snap.quat[0], snap.quat[1], snap.quat[2], snap.quat[3]);
      if (snap.destroyed) {
        body.collisionResponse = false;
      } else {
        body.sleep();
      }

      const runtime: InternalBlockRuntime = {
        snapshot: { ...snap },
        body,
        initialPos: [...snap.pos],
        damagedApplied: 0,
      };

      body.addEventListener(
        'collide',
        (evt: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
          if (runtime.snapshot.destroyed) return;
          const impactSpeed = Math.abs(evt.contact.getImpactVelocityAlongNormal());
          if (impactSpeed < 2.2) return;

          const isBirdHit = this.activeBirdBody && evt.body.id === this.activeBirdBody.id;
          // Ignore friendly-team stray collisions
          if (isBirdHit && this.activeBirdTargetTeam && runtime.snapshot.team !== this.activeBirdTargetTeam) {
            return;
          }

          if (isBirdHit) {
            this.activeBirdHasHit = true;
          }

          const mult = isBirdHit ? 11.5 : 5.2;
          const dmg = Math.min(runtime.snapshot.maxHp, Math.round((impactSpeed - 1.6) * mult));
          if (dmg <= 2) return;

          runtime.snapshot.hp = Math.max(0, runtime.snapshot.hp - dmg);
          runtime.damagedApplied += dmg;
          if (runtime.snapshot.hp <= 0) {
            runtime.snapshot.destroyed = true;
            body.collisionResponse = false;
          }

          const cp = evt.contact.bi.position;
          this.onImpactCallback?.({
            point: [cp.x, cp.y, cp.z],
            intensity: Math.min(1, impactSpeed / 18),
            blockId: runtime.snapshot.id,
            team: runtime.snapshot.team,
          });
        }
      );

      this.world.addBody(body);
      this.blockMap.set(snap.id, runtime);
      this.bodyIdToBlockId.set(body.id, snap.id);
    }
  }

  public spawnBirdProjectile(
    origin: [number, number, number],
    velocity: [number, number, number],
    targetTeam: SatTeamId
  ) {
    this.clearBirdProjectile();
    this.activeBirdTargetTeam = targetTeam;
    this.activeBirdHasHit = false;

    const birdBody = new CANNON.Body({
      mass: 6.5,
      material: this.birdMaterial,
      shape: new CANNON.Sphere(0.66),
      linearDamping: 0.02,
      angularDamping: 0.08,
      collisionResponse: true,
    });
    birdBody.position.set(origin[0], origin[1], origin[2]);
    birdBody.velocity.set(velocity[0], velocity[1], velocity[2]);
    birdBody.aabbNeedsUpdate = true;
    birdBody.updateAABB();
    birdBody.addEventListener('collide', (evt: { contact: CANNON.ContactEquation }) => {
      const impact = Math.abs(evt.contact.getImpactVelocityAlongNormal());
      if (impact > 4.0) {
        this.activeBirdHasHit = true;
      }
    });

    // Wake up all intact target blocks so subsequent shots always register crisp narrowphase contacts
    for (const rt of this.blockMap.values()) {
      if (!rt.snapshot.destroyed && rt.snapshot.team === targetTeam) {
        rt.body.collisionResponse = true;
        rt.body.collisionFilterMask = -1;
        rt.body.aabbNeedsUpdate = true;
        rt.body.updateAABB();
        rt.body.wakeUp();
      }
    }

    this.world.addBody(birdBody);
    this.activeBirdBody = birdBody;
  }

  public clearBirdProjectile() {
    if (this.activeBirdBody) {
      this.world.removeBody(this.activeBirdBody);
      this.activeBirdBody = null;
    }
    this.activeBirdTargetTeam = null;
    this.activeBirdHasHit = false;
  }

  public step(dt: number) {
    // 120Hz substeps prevent high-velocity bird tunneling through thin pillars
    this.world.step(1 / 120, Math.min(dt, 0.05), 8);
    this.applyStructuralCollapseEvaluation();
  }

  private applyStructuralCollapseEvaluation() {
    const up = new CANNON.Vec3(0, 1, 0);
    const localUp = new CANNON.Vec3();

    for (const rt of this.blockMap.values()) {
      const s = rt.snapshot;
      if (s.destroyed) continue;

      s.pos = [rt.body.position.x, rt.body.position.y, rt.body.position.z];
      s.quat = [
        rt.body.quaternion.x,
        rt.body.quaternion.y,
        rt.body.quaternion.z,
        rt.body.quaternion.w,
      ];

      // Check structural tip-over or support loss collapse
      rt.body.quaternion.vmult(up, localUp);
      const dx = Math.abs(s.pos[0] - rt.initialPos[0]);
      const dy = rt.initialPos[1] - s.pos[1];
      const dz = Math.abs(s.pos[2] - rt.initialPos[2]);

      if (localUp.y < 0.5 || dy > 0.95 || dx > 2.6 || dz > 2.2) {
        // Structural collapse damage scales dynamically by instability
        const fallPenalty = localUp.y < 0.4 || dy > 1.35 || dx > 3.2 ? s.maxHp : Math.round(s.maxHp * 0.6);
        const collapsedHp = Math.min(s.hp, s.maxHp - fallPenalty);
        if (collapsedHp < s.hp) {
          s.hp = Math.max(0, collapsedHp);
          if (s.hp <= 0) {
            s.destroyed = true;
          }
        }
      }
    }
  }

  public isShotSettled(elapsedSeconds: number): boolean {
    if (elapsedSeconds < 0.75) return false;
    if (elapsedSeconds >= 4.2) return true;

    const bird = this.activeBirdBody;
    if (bird) {
      const outOfBounds = Math.abs(bird.position.x) > 26 || bird.position.y < 0.25;
      if (!outOfBounds && !this.activeBirdHasHit && elapsedSeconds < 2.8) {
        return false;
      }
      if (bird.velocity.length() > 3.2 && elapsedSeconds < 3.4) {
        return false;
      }
    }

    for (const rt of this.blockMap.values()) {
      if (rt.snapshot.destroyed) continue;
      if (rt.body.sleepState !== CANNON.Body.SLEEPING && rt.body.velocity.length() > 0.75) {
        return false;
      }
    }
    return elapsedSeconds >= 1.35;
  }

  public getSnapshots(): BuildingBlockSnapshot[] {
    return Array.from(this.blockMap.values()).map((rt) => ({
      ...rt.snapshot,
      pos: [...rt.snapshot.pos] as [number, number, number],
      quat: [...rt.snapshot.quat] as [number, number, number, number],
      halfExtents: [...rt.snapshot.halfExtents] as [number, number, number],
    }));
  }

  public getActiveBirdPose(): {
    pos: [number, number, number];
    vel: [number, number, number];
    quat: [number, number, number, number];
  } | null {
    if (!this.activeBirdBody) return null;
    const b = this.activeBirdBody;
    return {
      pos: [b.position.x, b.position.y, b.position.z],
      vel: [b.velocity.x, b.velocity.y, b.velocity.z],
      quat: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w],
    };
  }
}
