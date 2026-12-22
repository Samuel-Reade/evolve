import { bodyLength, findFeet, nearestOn, type Blueprint } from './blueprint.ts';
import { Contacts, keepSteadyPart } from './contacts.ts';
import { clamp } from './dmath.ts';
import { EARTH, type World } from './world.ts';

export const STEPS_PER_SECOND = 240;
export const DT = 1 / STEPS_PER_SECOND;
export const JOINT_RADIUS = 0.06;

const VELOCITY_ITERATIONS = 12;
const POSITION_ITERATIONS = 2;
/** Farthest anything could move in one step (metres): 24 m/s, several times what muscles manage. */
const REACH = 0.1;
/** The same for the length of a muscle: 9.6 m/s. */
const MUSCLE_REACH = 0.04;
const JOINT_MASS = 0.2; // kg
const BONE_DENSITY = 1; // kg per metre, lumped onto the two end joints

/** How far a muscle can shorten or lengthen, as a fraction of its rest length. */
const MUSCLE_RANGE = 0.2;
/** Peak muscle force, in multiples of the creature's own Earth weight. */
const MUSCLE_STRENGTH = 2;
/** Beyond this many muscles they share the strength out, so that drawing more is not a way to fly. */
const FULL_STRENGTH_MUSCLES = 8;
/** Shortening speed (in rest lengths per second) at which a muscle has no force left. */
const MUSCLE_MAX_SPEED = 6;
/** Time constant of the lag between a brain's command and the muscle's response, seconds. */
const MUSCLE_LAG = 0.06;

/**
 * A creature as point masses joined by rigid bones, driven by muscles.
 *
 * Each step: muscles and gravity change velocities; bones, pins, muscle stops and the
 * ground then remove whatever velocity would violate them; positions move; and
 * leftover drift is nudged out without touching velocity. Every constraint
 * impulse drives a relative velocity towards zero rather than past it, so only
 * muscles should add energy. That is checked, not assumed: see audit.ts.
 */
export class Body {
  /** Gravity and friction may change under a moving creature; new ground needs a new body. */
  world: World;
  readonly blueprint: Blueprint;
  readonly feet: number[];
  readonly length: number;
  readonly totalMass: number;

  // Joints
  readonly jointCount: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  readonly mass: Float64Array;
  private readonly invMass: Float64Array;
  /** 1 while the joint pressed on the ground during the last step. */
  readonly touching: Uint8Array;
  /** The same for bones resting on a corner of the ground. */
  readonly boneTouching: Uint8Array;
  private contacts: Contacts;
  private lastContacts: Contacts;
  /** Ground segment last seen under each joint, where the next search begins. */
  private readonly segment: Int32Array;

  // Bones
  private readonly boneA: Int32Array;
  private readonly boneB: Int32Array;
  private readonly boneRest: Float64Array;
  private readonly boneNx: Float64Array;
  private readonly boneNy: Float64Array;
  private readonly boneEffMass: Float64Array;
  private readonly boneImpulse: Float64Array;
  private readonly bonePrev: Float64Array;

  // Pins hold a joint at a fixed share of the way along a bone.
  private readonly pinJoint: Int32Array;
  private readonly pinA: Int32Array;
  private readonly pinB: Int32Array;
  private readonly pinAt: Float64Array;
  private readonly pinEffMass: Float64Array;
  private readonly pinX: Float64Array;
  private readonly pinY: Float64Array;
  private readonly pinPrevX: Float64Array;
  private readonly pinPrevY: Float64Array;

  // Muscles: ends sit at bone midpoints, so each touches four joint slots.
  readonly muscleCount: number;
  private readonly slots: Int32Array;
  readonly muscleRest: Float64Array;
  readonly muscleLen: Float64Array;
  private readonly muscleMin: Float64Array;
  private readonly muscleMax: Float64Array;
  private readonly muscleNx: Float64Array;
  private readonly muscleNy: Float64Array;
  private readonly muscleEffMass: Float64Array;
  private readonly muscleStiffness: Float64Array;
  private readonly muscleDamping: Float64Array;
  private readonly muscleMaxForce: number;
  // Muscles near a stop in this step: which one, which way (1 long, -1 short), and how fast it may close.
  private stopCount = 0;
  private readonly stopMuscle: Int32Array;
  private readonly stopSide: Float64Array;
  private readonly stopSpeed: Float64Array;
  private readonly stopImpulse: Float64Array;
  /** Force each muscle is applying, newtons; positive pushes its ends apart. */
  readonly muscleForce: Float64Array;
  private readonly lenBefore: Float64Array;
  /** What the brain asks for, in [-1, 1]: shorten fully to lengthen fully. */
  readonly command: Float64Array;
  /** What the muscle is actually doing: the command after its lag. */
  readonly activation: Float64Array;

  /** Net mechanical work done by all muscles so far, joules. */
  muscleWork = 0;
  /** Work counting only effort, so holding back and pushing do not cancel. */
  muscleEffort = 0;

  constructor(bp: Blueprint, world: World) {
    this.world = world;
    this.blueprint = bp;
    this.feet = findFeet(bp);
    this.length = bodyLength(bp);

    const n = (this.jointCount = bp.joints.length);
    // Stand the creature on the ground behind the start line: no drop, no overlap, no free energy.
    const front = Math.max(...bp.joints.map((j) => j.x));
    const floor = Math.min(...bp.joints.map((j) => j.y)) - JOINT_RADIUS;
    this.x = Float64Array.from(bp.joints, (j) => j.x - front);
    this.y = Float64Array.from(bp.joints, (j) => j.y - floor);
    this.vx = new Float64Array(n);
    this.vy = new Float64Array(n);
    this.mass = new Float64Array(n).fill(JOINT_MASS);
    this.touching = new Uint8Array(n);
    this.boneTouching = new Uint8Array(bp.bones.length);
    this.contacts = new Contacts(n, bp.bones.length);
    this.lastContacts = new Contacts(n, bp.bones.length);
    this.segment = new Int32Array(n);

    this.boneA = Int32Array.from(bp.bones, (b) => b[0]);
    this.boneB = Int32Array.from(bp.bones, (b) => b[1]);
    this.boneRest = Float64Array.from(bp.bones, ([a, b]) => this.distance(a, b));
    for (let i = 0; i < bp.bones.length; i++) {
      const half = (BONE_DENSITY * this.boneRest[i]!) / 2;
      this.mass[this.boneA[i]!]! += half;
      this.mass[this.boneB[i]!]! += half;
    }
    this.invMass = this.mass.map((m) => 1 / m);
    this.totalMass = this.mass.reduce((a, b) => a + b, 0);
    this.boneNx = new Float64Array(bp.bones.length);
    this.boneNy = new Float64Array(bp.bones.length);
    this.boneEffMass = Float64Array.from(
      bp.bones,
      ([a, b]) => 1 / (this.invMass[a]! + this.invMass[b]!),
    );

    this.boneImpulse = new Float64Array(bp.bones.length);
    this.bonePrev = new Float64Array(bp.bones.length);

    this.pinJoint = Int32Array.from(bp.pins, ([j]) => j);
    this.pinA = Int32Array.from(bp.pins, ([, bone]) => bp.bones[bone]![0]);
    this.pinB = Int32Array.from(bp.pins, ([, bone]) => bp.bones[bone]![1]);
    this.pinAt = Float64Array.from(bp.pins, ([j, bone]) => nearestOn(bp, bone, bp.joints[j]!).at);
    this.pinEffMass = Float64Array.from(bp.pins, ([j, bone], i) => {
      const [a, b] = bp.bones[bone]!;
      const at = this.pinAt[i]!;
      return 1 / (this.invMass[j]! + (1 - at) ** 2 * this.invMass[a]! + at ** 2 * this.invMass[b]!);
    });
    this.pinX = new Float64Array(bp.pins.length);
    this.pinY = new Float64Array(bp.pins.length);
    this.pinPrevX = new Float64Array(bp.pins.length);
    this.pinPrevY = new Float64Array(bp.pins.length);

    const m = (this.muscleCount = bp.muscles.length);
    this.slots = Int32Array.from(bp.muscles.flatMap(([p, q]) => [...bp.bones[p]!, ...bp.bones[q]!]));
    this.muscleRest = new Float64Array(m);
    this.muscleLen = new Float64Array(m);
    this.muscleMin = new Float64Array(m);
    this.muscleMax = new Float64Array(m);
    this.muscleNx = new Float64Array(m);
    this.muscleNy = new Float64Array(m);
    this.muscleEffMass = new Float64Array(m);
    this.muscleStiffness = new Float64Array(m);
    this.muscleDamping = new Float64Array(m);
    this.stopMuscle = new Int32Array(m);
    this.stopSide = new Float64Array(m);
    this.stopSpeed = new Float64Array(m);
    this.stopImpulse = new Float64Array(m);
    this.muscleForce = new Float64Array(m);
    this.lenBefore = new Float64Array(m);
    this.command = new Float64Array(m);
    this.activation = new Float64Array(m);
    this.muscleMaxForce =
      MUSCLE_STRENGTH * Math.min(1, FULL_STRENGTH_MUSCLES / m) * this.totalMass * EARTH.gravity;
    this.measureMuscles();
    for (let i = 0; i < m; i++) this.setUpMuscle(i);
  }

  private setUpMuscle(i: number): void {
    const [p, q] = this.blueprint.muscles[i]!;
    const rest = (this.muscleRest[i] = this.muscleLen[i]!);
    this.muscleMin[i] = rest * (1 - MUSCLE_RANGE);
    this.muscleMax[i] = rest * (1 + MUSCLE_RANGE);
    // Across a shared joint, stop just short of straight so a knee cannot flip inside out.
    const shared = this.jointsOn(q).find((j) => this.jointsOn(p).includes(j));
    if (shared !== undefined) {
      const straight = this.armTo(p, shared) + this.armTo(q, shared);
      this.muscleMax[i] = Math.max(rest, Math.min(this.muscleMax[i]!, 0.98 * straight));
    }

    let inv = 0;
    for (let k = 0; k < 4; k++) inv += this.invMass[this.slots[i * 4 + k]!]! / 4;
    const eff = (this.muscleEffMass[i] = 1 / inv);
    // Stiffness and damping scale with the load and stay inside the explicit stability limit.
    this.muscleStiffness[i] = Math.min(this.muscleMaxForce / (0.25 * rest), (0.1 * eff) / (DT * DT));
    this.muscleDamping[i] = (0.1 * eff) / DT;
  }

  /** Every joint on a bone: its two ends, and any pinned along it. */
  private jointsOn(bone: number): number[] {
    const { bones, pins } = this.blueprint;
    return [...bones[bone]!, ...pins.flatMap(([j, along]) => (along === bone ? [j] : []))];
  }

  /** How far a joint on a bone is from the bone's middle, where muscles are fixed. */
  private armTo(bone: number, joint: number): number {
    const pin = this.blueprint.pins.findIndex(([j, along]) => j === joint && along === bone);
    return this.boneRest[bone]! * (pin < 0 ? 0.5 : Math.abs(this.pinAt[pin]! - 0.5));
  }

  private distance(a: number, b: number): number {
    const dx = this.x[b]! - this.x[a]!;
    const dy = this.y[b]! - this.y[a]!;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private measureMuscles(): void {
    const { x, y, slots } = this;
    for (let i = 0; i < this.muscleCount; i++) {
      const s = i * 4;
      const a = slots[s]!, b = slots[s + 1]!, c = slots[s + 2]!, d = slots[s + 3]!;
      const dx = (x[c]! + x[d]! - x[a]! - x[b]!) / 2;
      const dy = (y[c]! + y[d]! - y[a]! - y[b]!) / 2;
      const len = Math.sqrt(dx * dx + dy * dy);
      this.muscleLen[i] = len;
      const inv = len > 1e-9 ? 1 / len : 0;
      this.muscleNx[i] = dx * inv;
      this.muscleNy[i] = dy * inv;
    }
  }

  /** Rate at which muscle i is lengthening. */
  private muscleRate(i: number): number {
    const { vx, vy, slots } = this;
    const s = i * 4;
    const a = slots[s]!, b = slots[s + 1]!, c = slots[s + 2]!, d = slots[s + 3]!;
    return (
      ((vx[c]! + vx[d]! - vx[a]! - vx[b]!) * this.muscleNx[i]! +
        (vy[c]! + vy[d]! - vy[a]! - vy[b]!) * this.muscleNy[i]!) / 2
    );
  }

  /** Apply an impulse that pushes the two ends of muscle i apart. */
  private pushMuscle(i: number, impulse: number): void {
    const { vx, vy, invMass, slots } = this;
    const px = (this.muscleNx[i]! * impulse) / 2;
    const py = (this.muscleNy[i]! * impulse) / 2;
    for (let k = 0; k < 4; k++) {
      const j = slots[i * 4 + k]!;
      const w = k < 2 ? -invMass[j]! : invMass[j]!;
      vx[j]! += px * w;
      vy[j]! += py * w;
    }
  }

  step(): void {
    this.contractMuscles();
    const { vy, world } = this;
    for (let i = 0; i < this.jointCount; i++) vy[i]! -= world.gravity * DT;
    this.solveVelocities();
    for (let i = 0; i < this.jointCount; i++) {
      this.x[i]! += this.vx[i]! * DT;
      this.y[i]! += this.vy[i]! * DT;
    }
    this.noteTouching();
    this.removeDrift();
    this.countWork();
  }

  private contractMuscles(): void {
    const blend = DT / MUSCLE_LAG;
    for (let i = 0; i < this.muscleCount; i++) {
      this.activation[i]! += (clamp(this.command[i]!, -1, 1) - this.activation[i]!) * blend;
      const rest = this.muscleRest[i]!;
      const target = rest * (1 + MUSCLE_RANGE * this.activation[i]!);
      const rate = this.muscleRate(i);
      let force =
        this.muscleStiffness[i]! * (target - this.muscleLen[i]!) - this.muscleDamping[i]! * rate;
      // The faster a muscle already moves the way it pushes, the less it can add.
      const speed = (force > 0 ? rate : -rate) / (rest * MUSCLE_MAX_SPEED);
      const limit = this.muscleMaxForce * clamp(1 - speed, 0, 1);
      force = clamp(force, -limit, limit);
      this.pushMuscle(i, force * DT);
      this.muscleForce[i] = force;
    }
  }

  /**
   * Work is force times the change in length that really happened, after bones,
   * ground and drift correction have had their say. Anything measured mid-step
   * counts effort those cancel, which hides gains or invents them.
   */
  private countWork(): void {
    this.lenBefore.set(this.muscleLen);
    this.measureMuscles();
    for (let i = 0; i < this.muscleCount; i++) {
      const work = this.muscleForce[i]! * (this.muscleLen[i]! - this.lenBefore[i]!);
      this.muscleWork += work;
      if (work > 0) this.muscleEffort += work;
    }
  }

  private solveVelocities(): void {
    const { x, y, vx, vy, invMass, boneA, boneB, boneNx, boneNy, boneEffMass, boneImpulse } = this;
    const bones = boneA.length;
    const pins = this.pinJoint.length;
    for (let i = 0; i < bones; i++) {
      const a = boneA[i]!, b = boneB[i]!;
      const dx = x[b]! - x[a]!;
      const dy = y[b]! - y[a]!;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy);
      boneNx[i] = dx * inv;
      boneNy[i] = dy * inv;
    }
    this.findContacts();
    this.warmStart();
    this.findStops();

    // By far the busiest loop here: these three take most of the time evolution needs.
    for (let it = 0; it < VELOCITY_ITERATIONS; it++) {
      for (let i = 0; i < bones; i++) {
        const a = boneA[i]!, b = boneB[i]!;
        const nx = boneNx[i]!, ny = boneNy[i]!;
        const p = -((vx[b]! - vx[a]!) * nx + (vy[b]! - vy[a]!) * ny) * boneEffMass[i]!;
        const px = p * nx, py = p * ny;
        const wa = invMass[a]!, wb = invMass[b]!;
        boneImpulse[i]! += p;
        vx[a]! -= px * wa;
        vy[a]! -= py * wa;
        vx[b]! += px * wb;
        vy[b]! += py * wb;
      }
      if (pins > 0) this.solvePins();
      this.solveStops();
      this.solveContacts();
    }
  }

  private findContacts(): void {
    const found = this.lastContacts;
    this.lastContacts = this.contacts;
    this.contacts = found;
    found.clear();
    const { x, y, invMass, mass, segment } = this;
    const { ground } = this.world;
    for (let j = 0; j < this.jointCount; j++) {
      segment[j] = found.touchJoint(ground, j, x[j]!, y[j]!, mass[j]!, JOINT_RADIUS, REACH, segment[j]!);
    }
    for (let i = 0; i < this.boneA.length; i++) {
      const a = this.boneA[i]!, b = this.boneB[i]!;
      found.touchBone(ground, i, a, b, x, y, invMass, JOINT_RADIUS, REACH, segment[a]!);
    }
    found.inherit(this.lastContacts);
  }

  private noteTouching(): void {
    const c = this.contacts;
    this.touching.fill(0);
    this.boneTouching.fill(0);
    for (let i = 0; i < c.count; i++) {
      if (c.normal[i]! <= 0) continue;
      if (c.bone[i]! < 0) this.touching[c.a[i]!] = 1;
      else this.boneTouching[c.bone[i]!] = 1;
    }
  }

  /**
   * Begin from the load the skeleton was already carrying. Without this the solver
   * stops short, and the drift correction below turns the shortfall into a slow
   * creep along the floor: a creature could slide while lying still.
   */
  private warmStart(): void {
    const { vx, vy, invMass, boneA, boneB } = this;
    const c = this.contacts;
    keepSteadyPart(this.boneImpulse, this.bonePrev, boneA.length);
    keepSteadyPart(this.pinX, this.pinPrevX, this.pinX.length);
    keepSteadyPart(this.pinY, this.pinPrevY, this.pinY.length);
    keepSteadyPart(c.normal, c.normalPrev, c.count);
    keepSteadyPart(c.tangent, c.tangentPrev, c.count);
    for (let i = 0; i < boneA.length; i++) {
      const a = boneA[i]!, b = boneB[i]!;
      const px = this.boneImpulse[i]! * this.boneNx[i]!;
      const py = this.boneImpulse[i]! * this.boneNy[i]!;
      vx[a]! -= px * invMass[a]!;
      vy[a]! -= py * invMass[a]!;
      vx[b]! += px * invMass[b]!;
      vy[b]! += py * invMass[b]!;
    }
    for (let i = 0; i < this.pinJoint.length; i++) this.pushPin(i, this.pinX[i]!, this.pinY[i]!);
    for (let i = 0; i < c.count; i++) this.pushContact(i, c.normal[i]!, c.tangent[i]!);
  }

  /** A pinned joint moves exactly as its point of the bone does. */
  private solvePins(): void {
    const { vx, vy, pinJoint, pinA, pinB, pinAt, pinEffMass } = this;
    for (let i = 0; i < pinJoint.length; i++) {
      const j = pinJoint[i]!, a = pinA[i]!, b = pinB[i]!;
      const at = pinAt[i]!;
      const px = ((1 - at) * vx[a]! + at * vx[b]! - vx[j]!) * pinEffMass[i]!;
      const py = ((1 - at) * vy[a]! + at * vy[b]! - vy[j]!) * pinEffMass[i]!;
      this.pinX[i]! += px;
      this.pinY[i]! += py;
      this.pushPin(i, px, py);
    }
  }

  /** Apply an impulse to a pinned joint, and the opposite one to the point of the bone it is pinned to. */
  private pushPin(i: number, px: number, py: number): void {
    const { vx, vy, invMass } = this;
    const j = this.pinJoint[i]!, a = this.pinA[i]!, b = this.pinB[i]!;
    const at = this.pinAt[i]!;
    const wj = invMass[j]!, wa = (1 - at) * invMass[a]!, wb = at * invMass[b]!;
    vx[j]! += px * wj;
    vy[j]! += py * wj;
    vx[a]! -= px * wa;
    vy[a]! -= py * wa;
    vx[b]! -= px * wb;
    vy[b]! -= py * wb;
  }

  /** Hard ends of a muscle's travel. Only those it could reach this step are worth solving. */
  private findStops(): void {
    const { muscleLen, muscleMin, muscleMax, muscleRest, stopMuscle, stopSide, stopSpeed, stopImpulse } = this;
    let n = 0;
    for (let i = 0; i < this.muscleCount; i++) {
      const len = muscleLen[i]!;
      const side = len > muscleRest[i]! ? 1 : -1;
      const room = side > 0 ? muscleMax[i]! - len : len - muscleMin[i]!;
      if (room >= MUSCLE_REACH) continue;
      stopMuscle[n] = i;
      stopSide[n] = side;
      stopSpeed[n] = room > 0 ? room / DT : 0;
      stopImpulse[n++] = 0; // which stop is in play can change, so these start fresh
    }
    this.stopCount = n;
  }

  /** A muscle may arrive at a stop but not pass it. */
  private solveStops(): void {
    const { stopMuscle, stopSide, stopSpeed, stopImpulse, muscleEffMass } = this;
    for (let k = 0; k < this.stopCount; k++) {
      const i = stopMuscle[k]!;
      const side = stopSide[k]!;
      const old = stopImpulse[k]!;
      const next = Math.max(0, old + (side * this.muscleRate(i) - stopSpeed[k]!) * muscleEffMass[i]!);
      if (next === old) continue;
      stopImpulse[k] = next;
      this.pushMuscle(i, side * (old - next));
    }
  }

  /** Ground: no sinking, and friction no greater than mu times the normal impulse. */
  private solveContacts(): void {
    const { vx, vy } = this;
    const { friction } = this.world;
    const { count, a: jointA, b: jointB, nx: normalX, ny: normalY, share, effMass, gap, normal, tangent } = this.contacts;
    for (let i = 0; i < count; i++) {
      const a = jointA[i]!, b = jointB[i]!;
      const nx = normalX[i]!, ny = normalY[i]!;
      const wb = share[i]!, wa = 1 - wb;
      const m = effMass[i]!;
      const allowed = gap[i]! > 0 ? gap[i]! / DT : 0;
      const oldN = normal[i]!;
      const outward = (wa * vx[a]! + wb * vx[b]!) * nx + (wa * vy[a]! + wb * vy[b]!) * ny;
      const nextN = Math.max(0, oldN - (outward + allowed) * m);
      if (nextN === 0 && oldN === 0) continue;
      normal[i] = nextN;
      this.pushContact(i, nextN - oldN, 0);

      const grip = friction * nextN;
      const oldT = tangent[i]!;
      const forward = (wa * vx[a]! + wb * vx[b]!) * ny - (wa * vy[a]! + wb * vy[b]!) * nx;
      const nextT = clamp(oldT - forward * m, -grip, grip);
      tangent[i] = nextT;
      this.pushContact(i, 0, nextT - oldT);
    }
  }

  /** Apply an impulse at contact i: `out` along its normal, `along` to the right of it. */
  private pushContact(i: number, out: number, along: number): void {
    const { vx, vy, invMass, contacts: c } = this;
    const nx = c.nx[i]!, ny = c.ny[i]!;
    const px = out * nx + along * ny;
    const py = out * ny - along * nx;
    const a = c.a[i]!, b = c.b[i]!;
    const share = c.share[i]!;
    const wa = (1 - share) * invMass[a]!;
    vx[a]! += px * wa;
    vy[a]! += py * wa;
    if (share === 0) return;
    const wb = share * invMass[b]!;
    vx[b]! += px * wb;
    vy[b]! += py * wb;
  }

  /** Put bones back to length, pinned joints back in place and everything back above ground. Leaves velocity alone. */
  private removeDrift(): void {
    const { x, y, invMass, boneA, boneB, boneEffMass, boneRest, contacts: c } = this;
    for (let it = 0; it < POSITION_ITERATIONS; it++) {
      for (let i = 0; i < boneA.length; i++) {
        const a = boneA[i]!, b = boneB[i]!;
        const dx = x[b]! - x[a]!;
        const dy = y[b]! - y[a]!;
        const len = Math.sqrt(dx * dx + dy * dy);
        const p = ((len - boneRest[i]!) * boneEffMass[i]!) / len;
        x[a]! += p * dx * invMass[a]!;
        y[a]! += p * dy * invMass[a]!;
        x[b]! -= p * dx * invMass[b]!;
        y[b]! -= p * dy * invMass[b]!;
      }
      for (let i = 0; i < this.pinJoint.length; i++) {
        const j = this.pinJoint[i]!, a = this.pinA[i]!, b = this.pinB[i]!;
        const at = this.pinAt[i]!;
        const px = ((1 - at) * x[a]! + at * x[b]! - x[j]!) * this.pinEffMass[i]!;
        const py = ((1 - at) * y[a]! + at * y[b]! - y[j]!) * this.pinEffMass[i]!;
        x[j]! += px * invMass[j]!;
        y[j]! += py * invMass[j]!;
        x[a]! -= px * (1 - at) * invMass[a]!;
        y[a]! -= py * (1 - at) * invMass[a]!;
        x[b]! -= px * at * invMass[b]!;
        y[b]! -= py * at * invMass[b]!;
      }
      for (let i = 0; i < c.count; i++) {
        const a = c.a[i]!, b = c.b[i]!;
        const nx = c.nx[i]!, ny = c.ny[i]!;
        const wb = c.share[i]!, wa = 1 - wb;
        const depth = c.offset[i]! - (wa * x[a]! + wb * x[b]!) * nx - (wa * y[a]! + wb * y[b]!) * ny;
        if (depth <= 0) continue;
        const p = depth * c.effMass[i]!;
        x[a]! += p * nx * wa * invMass[a]!;
        y[a]! += p * ny * wa * invMass[a]!;
        x[b]! += p * nx * wb * invMass[b]!;
        y[b]! += p * ny * wb * invMass[b]!;
      }
    }
  }

  /** Centre of mass, x. */
  comX(): number {
    let sum = 0;
    for (let i = 0; i < this.jointCount; i++) sum += this.x[i]! * this.mass[i]!;
    return sum / this.totalMass;
  }

  /** Centre of mass, y. */
  comY(): number {
    let sum = 0;
    for (let i = 0; i < this.jointCount; i++) sum += this.y[i]! * this.mass[i]!;
    return sum / this.totalMass;
  }

  /** Kinetic plus gravitational energy, joules. */
  energy(): number {
    let e = 0;
    for (let i = 0; i < this.jointCount; i++) {
      const v2 = this.vx[i]! * this.vx[i]! + this.vy[i]! * this.vy[i]!;
      e += this.mass[i]! * (v2 / 2 + this.world.gravity * this.y[i]!);
    }
    return e;
  }

  /** Worst stretch of a bone or slip of a pin, as a share of the bone: how well the solver holds the skeleton together. */
  boneError(): number {
    let worst = 0;
    for (let i = 0; i < this.boneA.length; i++) {
      const rest = this.boneRest[i]!;
      worst = Math.max(worst, Math.abs(this.distance(this.boneA[i]!, this.boneB[i]!) - rest) / rest);
    }
    for (let i = 0; i < this.pinJoint.length; i++) {
      const j = this.pinJoint[i]!, a = this.pinA[i]!, b = this.pinB[i]!;
      const at = this.pinAt[i]!;
      const dx = (1 - at) * this.x[a]! + at * this.x[b]! - this.x[j]!;
      const dy = (1 - at) * this.y[a]! + at * this.y[b]! - this.y[j]!;
      worst = Math.max(worst, Math.sqrt(dx * dx + dy * dy) / this.distance(a, b));
    }
    return worst;
  }
}
