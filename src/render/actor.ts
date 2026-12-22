// One footballer of the 3D match: picks and blends motion-captured clips from what the simulation says the player is doing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroKey } from './heroBridge';
import { bakeMotions, boneKey, type ClipData, type Motion } from './clips';
import { P } from './palette';
import { SKILL_MOVES, SKILL_RATE, type ActiveSkill } from '../data/skillMoves';

/** Metres per simulation unit: the 1160-unit pitch becomes a 29 m indoor pitch. */
export const K = 1 / 40;
/** Players and ball against the pitch: below 1 leaves more grass between them. */
export const SIZE = 0.75;

export interface ActorState {
  team: 'home' | 'away';
  role: string;
  rosterRef: { num: number; hero: HeroKey | null; skin?: number; hair?: number };
  kit: [number, number];
  x: number; y: number; vx: number; vy: number;
  facingX: number; facingY: number;
  kickAnim: number; superAnim: number; dribbleTimer: number; skill: ActiveSkill | null; bodyCheckTimer: number;
  slideTimer: number; stunTimer: number; diveAnim: number; diveDir: number;
  squashX: number; squashY: number;
}
export interface ActorScene {
  running: boolean;
  celebrating: 'home' | 'away' | null;
  ball: { x: number; y: number; z: number; vx: number; vy: number; owner: unknown };
  controlled: boolean;
}

type ModelKey = HeroKey | 'footballer';
interface Model { /** metres to the top of the head or hat */ tall: number; scene: THREE.Group; motions: Record<string, Motion> }
const models: Partial<Record<ModelKey, Promise<Model>>> = {};
let clipData: Promise<ClipData> | null = null;
const loader = new GLTFLoader();

function loadModel(key: ModelKey): Promise<Model> {
  clipData ??= Promise.all(['clips', 'skills'].map((f) => fetch(`/models/match/${f}.json`).then((r) => r.json() as Promise<ClipData>)))
    .then(([a, b]) => ({ bones: a!.bones, clips: { ...a!.clips, ...b!.clips } }));
  return (models[key] ??= Promise.all([loader.loadAsync(`/models/match/${key}.glb`), clipData]).then(([gltf, data]) => {
    gltf.scene.updateMatrixWorld(true); // the bones must be in place before measuring
    return {
      tall: new THREE.Box3().setFromObject(gltf.scene, true).max.y,
      scene: gltf.scene,
      motions: bakeMotions(gltf.scene, data),
    };
  }));
}
export const preloadActors = () => Promise.all((['footballer', 'naluffy', 'sakumi', 'zorosuke'] as const).map(loadModel));

// ---- Look ---------------------------------------------------------------
export const outlineRes = { value: new THREE.Vector2(1280, 720) };
export const outlineMaterial = new THREE.MeshBasicMaterial({ color: P.ink, side: THREE.BackSide });
outlineMaterial.onBeforeCompile = (s) => {
  s.uniforms.uRes = outlineRes;
  s.vertexShader = `uniform vec2 uRes;\n${s.vertexShader}`.replace(
    '#include <project_vertex>',
    `#include <project_vertex>
    vec4 inkN = projectionMatrix * vec4(transformedNormal, 0.0);
    gl_Position.xy += normalize(inkN.xy + 1e-5) * 3.0 / uRes * gl_Position.w;
    gl_Position.z += 0.0012 * gl_Position.w;`,
  );
};
const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** The shirt's UVs are a flat front (left half) and back (right half) projection at 2 mm per pixel. */
function shirtTexture(num: number, main: number, trim: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 400;
  const g = c.getContext('2d')!;
  g.fillStyle = css(main); g.fillRect(0, 0, 900, 400);
  g.fillStyle = css(trim); g.globalAlpha = 0.28;
  for (let x = -225; x < 1100; x += 60) g.fillRect(x, 0, 24, 400);
  g.globalAlpha = 1;
  const text = (x: number, y: number, size: number) => {
    g.font = `400 ${size}px "Lilita One", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = size * 0.16; g.strokeStyle = css(P.ink); g.strokeText(String(num), x, y);
    g.fillStyle = css(P.creamLight); g.fillText(String(num), x, y);
  };
  text(675, 185, 165); text(225, 185, 95);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const LOCO = ['idle', 'jog', 'run', 'dribble', 'back', 'left', 'right', 'gkIdle', 'gkLeft', 'gkRight'];
const CHEERS = ['cheerA', 'cheerB', 'cheerC'];
/** Second of each kicking clip at which the boot meets the ball. */
const CONTACT: Record<string, number> = { pass: 0.2, shot: 0.3, strike: 0.33, volley: 0.5 };

export const REC = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap((s) => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((b) => s + b))];
/** Floats one actor needs per recorded frame. */
export const REC_SIZE = REC.length * 4 + 3 + 6;

export class Actor {
  public readonly root = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<string, THREE.AnimationAction> = {};
  private readonly bones: THREE.Object3D[];
  private readonly owned: { dispose(): void }[] = [];
  private readonly cheer: string;
  private readonly gait: number;
  private one: { name: string; t: number; rate: number; end: number } | null = null;
  private phase = Math.random();
  private yaw: number;
  private lean = 0;
  private prev = { kick: 0, slide: 0, stun: 0, dive: 0, celebrating: false, vx: 0, vy: 0 };
  private diveCooldown = 0;
  public readonly outlines: THREE.Object3D[] = [];

  public static async create(p: ActorState, index: number): Promise<Actor> {
    return new Actor(p, index, await loadModel(p.rosterRef.hero ?? 'footballer'));
  }

  private constructor(public readonly p: ActorState, index: number, model: Model) {
    const body = clone(model.scene);
    this.yaw = Math.atan2(p.facingX, p.facingY);
    this.cheer = CHEERS[index % CHEERS.length]!;
    this.tilt.add(body);
    this.root.add(this.tilt);
    const hero = Boolean(p.rosterRef.hero);
    this.gait = (hero ? 1.14 : 0.94) * SIZE;
    this.tilt.scale.setScalar(this.gait);
    this.dress(body, hero);
    const by: Record<string, THREE.Object3D> = {};
    body.traverse((o) => { if ((o as THREE.Bone).isBone) by[boneKey(o.name)] = o; });
    this.bones = REC.map((n) => by[n]!);
    if (!hero) {
      // Big heads, hands and boots: ordinary players belong to the same cartoon as the heroes.
      by.Head!.scale.setScalar(1.55);
      for (const s of ['Left', 'Right']) { by[`${s}Hand`]!.scale.setScalar(1.3); by[`${s}Foot`]!.scale.setScalar(1.2); }
    }
    this.mixer = new THREE.AnimationMixer(body);
    this.motions = model.motions;
    this.tall = model.tall * (hero ? 1 : 1.12); // ordinary heads are enlarged
    for (const [name, m] of Object.entries(model.motions)) if (!m.ball) this.action(name); // skills join when first used
    this.actions[p.role === 'POR' ? 'gkIdle' : 'idle']!.weight = 1;
  }
  private readonly motions: Record<string, Motion>;

  private dress(body: THREE.Object3D, hero: boolean): void {
    const { rosterRef: r, kit } = this.p;
    const meshes: THREE.SkinnedMesh[] = [];
    body.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
    if (!hero) this.fuseKit(meshes);
    for (const m of meshes) {
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      this.owned.push(mat);
      m.material = mat;
      m.frustumCulled = false;
      m.castShadow = true;
      mat.metalness = 0;
      mat.transparent = false;
      mat.depthWrite = true;
      const n = mat.name;
      let outline = true;
      if (hero) mat.roughness = Math.max(mat.roughness, 0.6);
      else if (n === 'kit_shirt') {
        const t = shirtTexture(r.num, kit[0], kit[1]);
        this.owned.push(t);
        mat.map = t; mat.color.set(0xffffff); mat.side = THREE.DoubleSide;
      } else if (n === 'kit_shorts') { mat.color.set(0xffffff); mat.vertexColors = true; mat.side = THREE.DoubleSide; }
      else if (n.startsWith('Human.body')) mat.color.set(r.skin ?? 0xedb98a).multiplyScalar(1.12);
      else if (n.startsWith('Human.short')) { mat.alphaTest = 0.35; mat.side = THREE.DoubleSide; mat.color.set(r.hair ?? P.ink).multiplyScalar(2.2); outline = false; }
      else { mat.alphaTest = 0.4; m.castShadow = false; outline = false; }
      if (!outline) continue;
      const o = new THREE.SkinnedMesh(m.geometry, outlineMaterial);
      o.bind(m.skeleton, m.bindMatrix);
      o.frustumCulled = false;
      m.parent!.add(o);
      this.outlines.push(o);
    }
  }

  /** Shorts, socks and boots become one mesh painted per vertex. */
  private fuseKit(meshes: THREE.SkinnedMesh[]): void {
    const { kit } = this.p, col = new THREE.Color(), paint: Record<string, number> = { kit_shorts: kit[1], kit_socks: kit[0], kit_shoes: P.creamLight };
    const name = (m: THREE.SkinnedMesh) => (m.material as THREE.Material).name;
    const kitParts = meshes.filter((m) => name(m) in paint), keep = kitParts.find((m) => name(m) === 'kit_shorts')!;
    keep.geometry = mergeGeometries(kitParts.map((m) => {
      const g = m.geometry.clone(), n = g.attributes.position!.count;
      col.set(paint[name(m)]!);
      if (m === keep) col.multiplyScalar(0.85);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [col.r, col.g, col.b][i % 3]!), 3));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight', 'color'].includes(k)) g.deleteAttribute(k);
      return g;
    }));
    this.owned.push(keep.geometry);
    for (const m of kitParts) if (m !== keep) { m.removeFromParent(); meshes.splice(meshes.indexOf(m), 1); }
  }

  /** `start` and `end` are seconds inside the clip. */
  private play(name: string, start = 0, rate = 1, end = Infinity): void {
    const dur = this.motions[name]!.clip.duration;
    this.one = { name, t: start, rate, end: Math.min(end, dur - 0.02) };
  }

  public update(dt: number, s: ActorScene): void {
    const { p, prev, one } = this;
    const gk = p.role === 'POR';
    const cheering = s.celebrating !== null;
    const speed = Math.hypot(p.vx, p.vy) * K;
    const holds = s.ball.owner === p;
    this.diveCooldown -= dt;

    // --- One-shot actions, triggered by the edges of the simulation's timers
    if (cheering && !prev.celebrating) {
      if (s.celebrating === p.team) this.one = null;
      else if (!one || one.name !== 'trip') this.play('sad', 0, 0.9);
    } else if (!cheering && prev.celebrating) this.one = null;
    if (p.stunTimer > 0 && prev.stun <= 0) this.play('trip', 0.05, 1.25);
    else if (p.stunTimer > 0 && p.stunTimer < 0.72 && one?.name === 'trip') this.play('getup', 0.1, 1.45);
    else if (p.slideTimer > 0 && prev.slide <= 0) this.play('tackle', 0.05, 1.15);
    else if (p.kickAnim > prev.kick + 0.05) {
      const power = Math.hypot(s.ball.vx, s.ball.vy);
      const name = p.superAnim > 0 && s.ball.z > 24 ? 'volley' : p.superAnim > 0 ? 'strike' : power > 640 && p.kickAnim > 0.35 ? 'shot' : 'pass';
      const at = CONTACT[name]!;
      this.play(name, at - 0.09, 1.1, name === 'volley' ? Infinity : at + 0.42);
    } else if (gk && this.diveCooldown <= 0 && p.stunTimer <= 0 && !cheering) this.readShot(s);
    if (gk && p.diveAnim > prev.dive && !(this.one && /^(dive|catch)/.test(this.one.name))) this.play('catch', 0.15, 1.2);
    // Skills: the simulation's timer says how far along the captured move is
    const skill = p.dribbleTimer > 0 && p.skill;
    if (skill) {
      const name = skill.id + (skill.side > 0 ? 'R' : 'L');
      this.action(name);
      this.one = { name, t: Math.min(this.motions[name]!.clip.duration - 0.001, SKILL_MOVES[skill.id].dur - p.dribbleTimer * SKILL_RATE), rate: 0, end: Infinity };
    } else if (this.one?.rate === 0) this.one = null;
    this.skilled = Boolean(skill);
    Object.assign(prev, { kick: p.kickAnim, slide: p.slideTimer, stun: p.stunTimer, dive: p.diveAnim, celebrating: cheering });

    if (this.one) {
      const o = this.one;
      o.t += dt * o.rate;
      if (o.t >= o.end) {
        o.t = o.end;
        // Lying down and sulking last as long as the simulation says; everything else hands over to running
        if (!(o.name === 'trip' && p.stunTimer > 0) && !(o.name === 'sad' && cheering)) this.one = null;
      }
      if (/^(pass|shot|strike)$/.test(o.name) && p.kickAnim <= 0 && speed > 4 && o.t > CONTACT[o.name]! + 0.16) this.one = null;
      if (o.name === 'tackle' && p.slideTimer <= 0 && o.t < 1) o.rate = 2.2;
    }

    // --- Heading: runners look where they go, everyone else keeps an eye on the ball
    const toBall = Math.atan2(s.ball.x - p.x, s.ball.y - p.y);
    const watch = s.running && !cheering && !holds && !s.controlled && (gk || speed < 3.4) && p.slideTimer <= 0 && !(this.one && CONTACT[this.one.name]);
    let want = cheering && s.celebrating === p.team ? 0 : watch ? toBall : Math.atan2(p.facingX, p.facingY);
    if (gk && watch) { // never turn the back on the pitch
      const out = p.team === 'home' ? Math.PI / 2 : -Math.PI / 2;
      want = out + THREE.MathUtils.clamp(wrap(toBall - out), -0.9, 0.9);
    }
    const locked = this.one && /^(dive|trip|getup|volley)/.test(this.one.name);
    const turn = locked ? 0 : wrap(want - this.yaw);
    if (skill) this.yaw = Math.atan2(p.facingX, p.facingY);
    else this.yaw += turn * (1 - Math.exp(-dt * (s.controlled ? 16 : 10)));

    // --- Locomotion weights from the velocity seen from the body
    const target: Record<string, number> = {};
    if (this.one) target[this.one.name] = 1;
    else if (cheering && s.celebrating === p.team) target[this.cheer] = 1;
    else {
      const local = Math.atan2(p.vx, p.vy) - this.yaw;
      const move = smooth(speed, 0.35, 1.6), f = Math.cos(local), side = Math.sin(local);
      const still = gk ? 'gkIdle' : 'idle';
      target[still] = 1 - move;
      const F = Math.max(0, f) ** 2, B = Math.max(0, -f) ** 2, S = side * side;
      const fast = smooth(speed, 3.4, 5.4);
      if (holds && !gk) target.dribble = move * F * (1 - fast);
      else target.jog = move * F * (1 - fast);
      target.run = move * F * fast;
      target.back = move * B;
      target[gk ? (side > 0 ? 'gkLeft' : 'gkRight') : side > 0 ? 'left' : 'right'] = move * S;
    }
    // Feet keep pace with the ground: each gait plays at speed / its own captured speed
    let stride = 0, sum = 0;
    const quick = 1 - Math.exp(-dt * (this.one ? 24 : 11));
    for (const [n, a] of Object.entries(this.actions)) {
      a.weight += ((target[n] ?? 0) - a.weight) * quick;
      if (a.weight < 0.004) a.weight = 0;
      sum += a.weight;
      if (target[n] && LOCO.includes(n) && !/idle/i.test(n)) stride += target[n]! * Math.min(2.1, Math.max(0.7, speed / (this.motions[n]!.speed * this.gait))) / this.motions[n]!.clip.duration;
    }
    this.phase = (this.phase + stride * dt) % 1;
    for (const [n, a] of Object.entries(this.actions)) {
      if (!a.weight) continue;
      a.weight /= sum || 1;
      const dur = this.motions[n]!.clip.duration;
      if (n === this.one?.name) a.time = this.one.t;
      else if (/idle/i.test(n)) a.time = (a.time + dt) % dur;
      else if (n.startsWith('cheer')) { const c = (performance.now() / 1000 * 1.15 + this.phase) % (2 * dur); a.time = Math.min(dur - 0.01, c < dur ? c : 2 * dur - c); }
      else if (LOCO.includes(n)) a.time = this.phase * dur * 0.999;
    }
    this.mixer.update(0);

    // --- Weight: lean into turns and accelerations, none of it during a captured skill
    const ax = (p.vx - prev.vx) * K / Math.max(dt, 1e-3), ay = (p.vy - prev.vy) * K / Math.max(dt, 1e-3);
    prev.vx = p.vx; prev.vy = p.vy;
    const k = 1 - Math.exp(-dt * 9), sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const sideways = this.one ? 0 : THREE.MathUtils.clamp((ax * cos - ay * sin) * 0.012, -0.3, 0.3);
    const ahead = p.bodyCheckTimer > 0 ? 0.55 : this.one ? 0 : THREE.MathUtils.clamp((ax * sin + ay * cos) * 0.008, -0.2, 0.22);
    this.lean += (-sideways - this.lean) * k;
    this.tilt.rotation.z = this.lean;
    this.tilt.rotation.x += (ahead - this.tilt.rotation.x) * k;
    this.root.position.set(p.x * K, 0, p.y * K);
    this.root.rotation.y = this.yaw;
    const sq = this.gait;
    this.tilt.scale.set(sq * (1 + (p.squashX - 1) * 0.35), sq * (1 + (p.squashY - 1) * 0.35), sq * (1 + (p.squashX - 1) * 0.35));
  }

  private action(name: string): void {
    if (this.actions[name]) return;
    const a = this.mixer.clipAction(this.motions[name]!.clip);
    a.play(); a.weight = 0; a.enabled = true; a.timeScale = 0;
    a.setLoop(THREE.LoopRepeat, Infinity);
    this.actions[name] = a;
  }

  private readonly tall: number;
  /** Doing a captured skill right now. */
  public skilled = false;
  /** Where the captured skill has the ball, in metres; y is the height above its resting place. */
  public skillBall(to: THREE.Vector3): THREE.Vector3 {
    const b = this.motions[this.one!.name]!.ball!, u = Math.min(this.one!.t * 30, b.length / 3 - 1.001), i = Math.floor(u) * 3, f = u % 1;
    let top = 0;
    for (let k = 1; k < b.length; k += 3) top = Math.max(top, b[k]!);
    // Short legs under a big head: a ball meant to clear the head is lifted over this one, and rolls a little wider of the feet
    const lift = top > 0.7 ? Math.max(1, (this.tall + 0.25) / top) : 1, wide = this.p.rosterRef.hero ? 1.25 : 1.05;
    const at = (c: number) => (b[i + c]! + (b[i + 3 + c]! - b[i + c]!) * f) * this.gait * (c === 1 ? lift : wide), sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    return to.set(this.root.position.x + at(0) * cos + at(2) * sin, at(1), this.root.position.z - at(0) * sin + at(2) * cos);
  }

  /** Keepers commit just before the ball arrives, towards the point where it will cross them. */
  private readShot(s: ActorScene): void {
    const { p } = this, b = s.ball;
    if (b.owner || Math.hypot(b.vx, b.vy) < 390 || Math.sign(b.vx) !== Math.sign(p.x)) return;
    const eta = (p.x - b.x) / b.vx;
    if (eta < 0.02 || eta > 0.36) return;
    const off = b.y + b.vy * eta - p.y;
    if (Math.abs(off) > 130) return;
    this.diveCooldown = 1.6;
    if (Math.abs(off) < 24) { this.play('catch', 0.12, 1.25); return; }
    // Facing out of the goal, a keeper's left is the pitch's -y for the home side and +y for the away side
    const left = p.team === 'home' ? off < 0 : off > 0;
    this.play(left ? 'diveLeft' : 'diveRight', 0.12, 1.7);
  }

  public record(to: Float32Array, at: number): void {
    for (const b of this.bones) { b.quaternion.toArray(to, at); at += 4; }
    this.bones[0]!.position.toArray(to, at);
    to[at + 3] = this.root.position.x; to[at + 4] = this.root.position.z; to[at + 5] = this.root.rotation.y;
    to[at + 6] = this.tilt.rotation.x; to[at + 7] = this.tilt.rotation.z; to[at + 8] = 0;
  }

  public replay(a: Float32Array, ia: number, ib: number, f: number): void {
    const mix = (i: number) => a[ia + i]! + (a[ib + i]! - a[ia + i]!) * f;
    let i = 0;
    for (const b of this.bones) { b.quaternion.fromArray(a, ia + i).slerp(tmpQ.fromArray(a, ib + i), f); i += 4; }
    this.bones[0]!.position.set(mix(i), mix(i + 1), mix(i + 2));
    this.root.position.set(mix(i + 3), 0, mix(i + 4));
    this.root.rotation.y = a[ia + i + 5]! + wrap(a[ib + i + 5]! - a[ia + i + 5]!) * f;
    this.tilt.rotation.x = mix(i + 6); this.tilt.rotation.z = mix(i + 7);
  }

  /** Floor point under the hips: captured moves carry the body away from the root. Uses the last drawn pose. */
  public under(to: THREE.Vector3): THREE.Vector3 {
    const h = this.bones[0]!.matrixWorld.elements, r = this.root.matrixWorld.elements, p = this.root.position;
    return to.set(p.x + h[12]! - r[12]!, 0, p.z + h[14]! - r[14]!);
  }

  /** 0..1 through the current stride, for dribble touches. */
  public get step(): number { return this.phase; }
  public get heading(): number { return this.root.rotation.y; }

  public dispose(): void {
    this.root.removeFromParent();
    this.mixer.stopAllAction();
    for (const o of this.owned) o.dispose();
    this.root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.dispose(); });
  }
}

const tmpQ = new THREE.Quaternion();
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
