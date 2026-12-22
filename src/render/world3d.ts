// The 3D match: owns the WebGL canvas behind PixiJS, films the simulation and replays the goals.
// PixiJS keeps drawing names, bars, popups and sparks on top; `overlay()` moves them to where the 3D camera sees them.
import * as PIXI from 'pixi.js';
import * as THREE from 'three';
import { Actor, K, SIZE, outlineRes, preloadActors, REC_SIZE, smooth, wrap, type ActorState } from './actor';
import { P } from './palette';
import { glowTexture, Stadium } from './stadium3d';
import { FIELD_H, FIELD_W, HALF_H, HALF_W, type MapThemeId } from './stadiumView';

export interface Ball3 { x: number; y: number; z: number; vx: number; vy: number; vz: number; owner: unknown; hiddenForMega: boolean }
export interface Frame {
  running: boolean;
  goal: 'home' | 'away' | null;
  ball: Ball3;
  controlled: number;
  charge: number;
  fire: number | null;
  halo: number | null;
  shake: number;
  punch: number;
  mega: { x: number; y: number; z: number; delay: number; color: number }[];
  items: { x: number; y: number; color: number; bobPhase: number; icon: string }[];
  hazards: readonly { kind: string; x: number; y: number; radius: number; warnTimer: number; activeTimer: number }[];
  net: { leftBulge: number; leftHitY: number; rightBulge: number; rightHitY: number };
}

const R = 0.21 * 0.82; // ball radius, metres
const SKILL_BALL = 0.68;
const FOV = 28, TAN = Math.tan((FOV * Math.PI) / 360);
const REC_HZ = 40, REC_LEN = 132, REC_ACTORS = 10, REC_MEGA = 5,
  /** poses, then ball xyz, shot colour (-1 none), strongest kick pose, and xyz + colour per split ball (-1 absent) */
  REC_ROW = REC_ACTORS * REC_SIZE + 5 + REC_MEGA * 4;
const HW = HALF_W * K, HH = HALF_H * K;

/** Classic 32-panel ball painted per vertex: pentagons, seams and hexagons from the icosahedron's directions. */
function buildBall(): THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshStandardMaterial> {
  const g = new THREE.IcosahedronGeometry(R, 22), p = g.attributes.position!, f = (1 + Math.sqrt(5)) / 2, v = new THREE.Vector3(), c: number[] = [], pent: THREE.Vector3[] = [], hexa: THREE.Vector3[] = [];
  const add = (to: THREE.Vector3[], x: number, y: number, z: number) => to.push(new THREE.Vector3(x, y, z).normalize());
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    add(pent, 0, a, b * f); add(pent, a, b * f, 0); add(pent, b * f, 0, a);
    add(hexa, 0, a / f, b * f); add(hexa, a / f, b * f, 0); add(hexa, b * f, 0, a / f);
    for (const d of [-1, 1]) add(hexa, a, b, d);
  }
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p as THREE.BufferAttribute, i).normalize();
    const a = Math.max(...pent.map((x) => x.dot(v))), h = hexa.map((x) => x.dot(v)).sort((x, y) => y - x);
    const s = a > 0.93 ? 0.035 : h[0]! - h[1]! < 0.03 ? 0.4 : 0.96;
    c.push(s, s, s * 1.03);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: 0x000000 }));
  m.castShadow = true;
  return m;
}

export class World3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(FOV, 2, 0.5, 220);
  private readonly stadium: Stadium;
  private actors: (Actor | null)[] = [];
  private generation = 0;
  private readonly ball = buildBall();
  private readonly ballPos = new THREE.Vector3(0, R, 0);
  private readonly off = new THREE.Vector3();
  private lastOwner: unknown = null;
  private readonly glow: THREE.Sprite;
  private readonly fireLight = new THREE.PointLight(0xffaa55, 0, 9, 1.6);
  private readonly mega: THREE.Group[] = [];
  private readonly discs: THREE.InstancedMesh;
  private readonly ring = new THREE.Group();
  private readonly landing: THREE.Mesh;
  private readonly flash: THREE.Sprite;
  private readonly wave: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private path: THREE.Vector3[] = [];
  private readonly confetti: THREE.InstancedMesh;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; life: number }[] = [];
  private readonly icons = new Map<string, THREE.Sprite>();
  private readonly flames: THREE.Sprite[] = [];
  private readonly fruit: THREE.Mesh;
  private readonly decalRenderer: PIXI.Renderer;
  /** Flat drawings (traps, electric fence) that PixiJS paints and the 3D floor shows. */
  public readonly decals = new PIXI.Container();
  private readonly decalTexture: THREE.CanvasTexture;
  private readonly focus = new THREE.Vector3();
  private dist = 24;
  private elev = 0.5;
  private azim = 0;
  private clock = 0;
  private tick = 0;
  private w = 1;
  private h = 1;
  private hero: Actor | null = null;
  private lastGoal: Frame['goal'] = null;
  private readonly rec = new Float32Array(REC_LEN * REC_ROW);
  private recHead = 0;
  private recCount = 0;
  private recAcc = 0;
  private sinceGoal = 0;
  private replayT = -1;
  private replaySide = 1;
  private replayAngle = 0;
  // Rendering cost adapts to the device: pixel ratio first, then shadows' size and outlines
  private ratio: number;
  private slow = 0;
  private outlines = true;

  constructor(host: HTMLElement) {
    const phone = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.ratio = Math.min(devicePixelRatio || 1, phone ? 1.75 : 2);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.prepend(this.renderer.domElement);
    this.stadium = new Stadium(this.scene);
    const { sun } = this.stadium;
    sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 12, bottom: -12, near: 5, far: 50 });

    const add = <T extends THREE.Object3D>(o: T) => { this.scene.add(o); return o; };
    const basic = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o });
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false /* the floor would slice it */ }));
    add(this.ball); add(this.glow); add(this.fireLight);
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group(), s = this.glow.clone(); s.material = s.material.clone(); s.scale.setScalar(2.2);
      g.add(new THREE.Mesh(new THREE.SphereGeometry(R, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfffbeb })), s); g.visible = false; this.mega.push(add(g));
    }
    // Team discs under everybody (the heroes wear no kit) and the controlled player's ring with its arrow
    const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);
    this.discs = add(new THREE.InstancedMesh(flat(new THREE.RingGeometry(0.4 * SIZE, 0.5 * SIZE, 32)), basic({ opacity: 0.75 }), REC_ACTORS)); this.discs.frustumCulled = false;
    const mat = basic({ color: P.orangeLight, side: THREE.DoubleSide }), arrow = new THREE.Shape([new THREE.Vector2(-0.24, 0.78), new THREE.Vector2(0, 1.14), new THREE.Vector2(0.24, 0.78)]);
    this.ring.add(new THREE.Mesh(flat(new THREE.RingGeometry(0.56, 0.68, 40)), mat), new THREE.Mesh(flat(new THREE.ShapeGeometry(arrow)).rotateY(Math.PI), mat)); add(this.ring);
    this.landing = add(new THREE.Mesh(flat(new THREE.RingGeometry(0.42, 0.56, 32)), basic({ color: 0xfacc15 })));

    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3)); tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(60 * 4), 4));
    tg.setIndex(Array.from({ length: 29 }, (_, i) => [0, 1, 2, 1, 3, 2].map((k) => i * 2 + k)).flat());
    this.trail = add(new THREE.Mesh(tg, basic({ vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }))); this.trail.frustumCulled = false;
    this.confetti = add(new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.09), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 220)); this.confetti.count = 0; this.confetti.frustumCulled = false;
    const cols = [P.orangeLight, P.red, P.tealLight, P.greenLight, P.pink, P.creamLight], col = new THREE.Color();
    for (let i = 0; i < 220; i++) this.confetti.setColorAt(i, col.set(cols[i % cols.length]!));
    for (let i = 0; i < 15; i++) { const s = this.glow.clone(); s.material = s.material.clone(); s.material.depthTest = true; s.visible = false; this.flames.push(add(s)); }
    this.flash = this.glow.clone(); this.flash.material = this.glow.material.clone(); this.flash.visible = false; add(this.flash);
    this.wave = add(new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), basic({ side: THREE.DoubleSide, blending: THREE.AdditiveBlending }))); this.wave.visible = false;
    this.fruit = add(new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 14), new THREE.MeshStandardMaterial({ color: 0x7a4a26, roughness: 0.9 }))); this.fruit.castShadow = true; this.fruit.visible = false;

    this.decalRenderer = new PIXI.Renderer({ width: FIELD_W + 40, height: FIELD_H + 40, backgroundAlpha: 0, antialias: !phone, resolution: phone ? 0.75 : 1 });
    this.decals.position.set(FIELD_W / 2 + 20, FIELD_H / 2 + 20);
    this.decalTexture = new THREE.CanvasTexture(this.decalRenderer.view as HTMLCanvasElement);
    this.decalTexture.colorSpace = THREE.SRGBColorSpace; this.decalTexture.premultiplyAlpha = true; this.decalTexture.generateMipmaps = false; this.decalTexture.minFilter = THREE.LinearFilter;
    const floor = add(new THREE.Mesh(flat(new THREE.PlaneGeometry((FIELD_W + 40) * K, (FIELD_H + 40) * K)), new THREE.MeshBasicMaterial({ map: this.decalTexture, transparent: true, premultipliedAlpha: true, depthWrite: false })));
    floor.position.y = 0.012; floor.renderOrder = -1;
    this.discs.position.y = 0.02; this.ring.position.y = 0.03;

    void preloadActors();
  }

  public setTheme(theme: MapThemeId, pitch: HTMLCanvasElement): void { this.stadium.setTheme(theme, pitch); }

  public setPlayers(players: ActorState[]): void {
    const gen = ++this.generation;
    for (const a of this.actors) a?.dispose();
    this.actors = players.map(() => null);
    this.hero = null; this.recCount = 0; this.replayT = -1;
    players.forEach((p, i) => void Actor.create(p, i).then((a) => {
      if (gen !== this.generation) return a.dispose();
      for (const o of a.outlines) o.visible = this.outlines;
      this.actors[i] = a; this.scene.add(a.root);
      // Compile every material up front: hidden effects would otherwise stutter the first time they appear
      if (this.actors.every(Boolean)) this.renderer.compile(this.scene, this.cam);
    }));
    const col = new THREE.Color();
    players.forEach((p, i) => this.discs.setColorAt(i, col.set(p.team === 'home' ? P.tealLight : P.red)));
    this.discs.count = players.length;
    if (this.discs.instanceColor) this.discs.instanceColor.needsUpdate = true;
  }

  // ---- Goal replay --------------------------------------------------------
  /** Starts the slow-motion replay of the goal just scored; false when there is nothing worth showing. */
  public startReplay(): boolean {
    if (this.recCount < 45 || this.actors.some((a) => !a)) return false;
    this.replayAngle++;
    // The strike is the last time anybody's kick pose began before the ball crossed the line
    const o = REC_ACTORS * REC_SIZE, n = this.recCount, pose = (i: number) => this.rec[this.row(i) + o + 4]!;
    this.goalAt = Math.max(2, n - 2 - REC_HZ / 2);
    this.kickAt = this.goalAt + 3; // tap-ins cross the line in the very next frames
    while (this.kickAt > 1 && pose(this.kickAt) <= pose(this.kickAt - 1) + 0.05) this.kickAt--;
    if (this.kickAt <= 1) this.kickAt = this.goalAt - 1; // nobody kicked it: own goal or rebound
    this.goalAt = Math.max(this.goalAt, this.kickAt + 1);
    this.followScorer(o);
    this.kickPos.fromArray(this.rec, this.row(Math.max(0, this.kickAt - 1)) + o); // still at the foot
    this.kickTint = -1;
    for (let i = this.kickAt; i <= Math.min(this.goalAt, this.kickAt + 6) && this.kickTint < 0; i++) this.kickTint = this.rec[this.row(i) + o + 3]!;
    this.replayT = Math.max(0, this.kickAt - 46);
    this.onReplay('start', 0, false);
    this.replayCut = true; this.netted = false; this.bits = []; this.path = [];
    return true;
  }
  /** After a split barrage the replay's ball is the one that went in: trace it back from the goal, then leave it in the net. */
  private followScorer(o: number): void {
    const slots = (i: number) => Array.from({ length: REC_MEGA }, (_, m) => this.row(i) + o + 5 + m * 4).filter((p) => this.rec[p + 3]! >= 0);
    let last = Math.min(this.recCount - 1, this.goalAt + 4);
    while (last > this.kickAt && !slots(last).length) last--;
    if (last <= this.kickAt) return;
    const now = new THREE.Vector3(this.replaySide * HW, 0.8, 0), p = new THREE.Vector3(), best = new THREE.Vector3();
    for (let i = last; i >= this.kickAt; i--) {
      let d = Infinity;
      for (const q of slots(i)) { p.fromArray(this.rec, q); if (p.distanceTo(now) < d) { d = p.distanceTo(now); best.copy(p); } }
      if (d < Infinity) now.copy(best);
      now.toArray(this.rec, this.row(i) + o);
    }
    p.fromArray(this.rec, this.row(last) + o);
    for (let i = last + 1; i < this.recCount; i++) {
      const t = (i - last) / REC_HZ;
      p.x += (this.replaySide * (HW + 0.9) - p.x) * 0.25; p.y = Math.max(R, p.y - t * 0.8);
      p.toArray(this.rec, this.row(i) + o);
    }
  }
  /** Tells the sound what the replay is showing; `seconds` is how long the ball will fly on screen. */
  public onReplay: (moment: 'start' | 'slow' | 'kick' | 'net', seconds: number, hot: boolean) => void = () => {};
  private goalAt = 0;
  private kickAt = 0;
  private kickTint = -1;
  private replayRate = 1;
  private replayCut = false;
  private netted = false;
  private readonly kickPos = new THREE.Vector3();
  private row(n: number): number { return ((this.recHead - this.recCount + n + REC_LEN * 2) % REC_LEN) * REC_ROW; }
  public get replaying(): boolean { return this.replayT >= 0; }
  public stopReplay(): void { this.replayT = -1; this.recCount = 0; this.off.set(0, 0, 0); this.path = []; this.lastOwner = null; }

  private record(dt: number, s: Frame): void {
    this.recAcc += dt;
    if (this.recAcc < 1 / REC_HZ || this.actors.some((a) => !a)) return;
    this.recAcc %= 1 / REC_HZ;
    const at = this.recHead * REC_ROW;
    this.actors.forEach((a, i) => a!.record(this.rec, at + i * REC_SIZE));
    const o = at + REC_ACTORS * REC_SIZE, balls = s.ball.hiddenForMega ? s.mega.filter((m) => m.delay <= 0) : [];
    // During a split barrage the camera's ball is the one in front
    const lead = [...balls].sort((a, b) => Math.abs(b.x) - Math.abs(a.x))[0];
    if (lead) { this.rec[o] = lead.x * K; this.rec[o + 1] = R + lead.z * K; this.rec[o + 2] = lead.y * K; } else this.ballPos.toArray(this.rec, o);
    this.rec[o + 3] = lead?.color ?? s.fire ?? -1;
    this.rec[o + 4] = Math.max(...this.actors.map((a) => a!.p.kickAnim));
    for (let i = 0; i < REC_MEGA; i++) { const m = balls[i]; this.rec.set(m ? [m.x * K, R + m.z * K, m.y * K, m.color] : [0, 0, 0, -1], o + 5 + i * 4); }
    this.recHead = (this.recHead + 1) % REC_LEN;
    this.recCount = Math.min(REC_LEN, this.recCount + 1);
  }

  private stepReplay(dt: number): void {
    const total = this.recCount - 2;
    // Real speed on the way in, a held breath on contact, slow motion until the net
    const d = this.replayT - this.kickAt, flight = this.goalAt - this.kickAt, glide = THREE.MathUtils.clamp(flight / REC_HZ / 1.5, 0.22, 0.7);
    this.replayRate = d < -10 ? 1 : d < 0 ? 0.5 : d < 1 ? 0.12 : this.replayT < this.goalAt ? glide : 0.5;
    this.replayT += dt * REC_HZ * this.replayRate;
    const now = this.replayT - this.kickAt;
    if (d < -10 && now >= -10) this.onReplay('slow', 0, false);
    if (d < 0 && now >= 0) this.onReplay('kick', (1 / 0.12 + Math.max(0, flight - 1) / glide) / REC_HZ, this.kickTint >= 0);
    if (this.replayT >= total) { this.stopReplay(); return; }
    const i = Math.floor(this.replayT), f = this.replayT - i, a = this.row(i), b = this.row(i + 1);
    this.actors.forEach((x, n) => x!.replay(this.rec, a + n * REC_SIZE, b + n * REC_SIZE, f));
    const o = REC_ACTORS * REC_SIZE, before = this.ballPos.clone();
    this.ballPos.set(...([0, 1, 2].map((c) => this.rec[a + o + c]! + (this.rec[b + o + c]! - this.rec[a + o + c]!) * f) as [number, number, number]));
    this.rollBall(before);
    this.replayMega = false;
    this.mega.forEach((g, n) => {
      const p = a + o + 5 + n * 4, q = b + o + 5 + n * 4, color = this.rec[p + 3]!;
      g.visible = color >= 0; if (!g.visible) return;
      this.replayMega = true;
      const same = this.rec[q + 3]! >= 0 && Math.abs(this.rec[q]! - this.rec[p]!) < 1.5 ? f : 0;
      g.position.set(...([0, 1, 2].map((c) => this.rec[p + c]! + (this.rec[q + c]! - this.rec[p + c]!) * same) as [number, number, number]));
      (g.children[1] as THREE.Sprite).material.color.set(color);
    });
    if (!this.netted && this.replayT >= this.goalAt) { this.netted = true; this.throwConfetti(); this.onReplay('net', 0, false); }
  }
  private replayMega = false;

  /** Flash, shock ring and sparks of the strike; a pure function of the replay's position, so slow motion slows them too. */
  private drawStrike(): void {
    const t = (this.replayT - this.kickAt) / REC_HZ, on = this.replaying && t >= 0 && t < 0.42, hot = this.kickTint >= 0, u = t / 0.42;
    this.flash.visible = this.wave.visible = on;
    if (!on) return;
    const color = hot ? this.kickTint : 0xfff3cf, size = hot ? 1.5 : 1;
    this.flash.position.copy(this.kickPos); this.flash.material.color.set(color);
    this.flash.material.opacity = (1 - u) ** 2; this.flash.scale.setScalar(size * (1.2 + 2.2 * Math.sqrt(u)));
    this.wave.position.copy(this.kickPos); this.wave.material.color.set(color); this.wave.material.opacity = 0.9 * (1 - u) ** 1.5;
    this.wave.lookAt(this.replaySide * HW, 0.9, 0); this.wave.scale.setScalar(size * (0.35 + 1.5 * Math.sqrt(u)));
    this.flames.forEach((sp, i) => {
      const a = i * 2.399, v = 2.2 + (i * 7 % 5) * 0.75;
      sp.visible = true; sp.material.color.set(i % 3 ? color : 0xffffff); sp.material.opacity = 1 - u;
      sp.position.set(this.kickPos.x + (Math.cos(a) * 0.8 + this.replaySide * 0.5) * v * t * 1.6, Math.max(0.05, this.kickPos.y + (1.6 + (i % 4) * 0.7) * t - 5 * t * t), this.kickPos.z + Math.sin(a) * v * t * 1.6);
      sp.scale.setScalar(size * (0.42 - 0.3 * u));
    });
  }

  // ---- Per frame ----------------------------------------------------------
  public update(dt: number, s: Frame): void {
    this.clock += dt;
    this.adapt(dt);
    if (s.goal && !this.lastGoal) this.celebrate(s);
    this.lastGoal = s.goal;
    if (this.replaying) { this.stepReplay(dt); }
    else {
      const scene = { running: s.running, celebrating: s.goal, ball: s.ball };
      this.actors.forEach((a, i) => a?.update(dt, { ...scene, controlled: s.running && i === s.controlled }));
      this.moveBall(dt, s);
      this.sinceGoal = s.goal ? this.sinceGoal + dt : 0;
      if (s.running && this.sinceGoal < 0.5) this.record(dt, s);
    }
    this.drawExtras(dt, s);
    this.film(dt, s);
    this.stadium.update(dt, s.goal ?? (this.replaying ? (this.replaySide > 0 ? 'home' : 'away') : null), this.replaying, s.net);
    this.renderer.render(this.scene, this.cam);
  }

  private celebrate(s: Frame): void {
    this.replaySide = s.goal === 'home' ? 1 : -1;
    const mates = this.actors.filter((a): a is Actor => a !== null && a.p.team === s.goal && a.p.role !== 'POR');
    this.hero = mates.sort((a, b) => Math.hypot(a.p.x - s.ball.x, a.p.y - s.ball.y) - Math.hypot(b.p.x - s.ball.x, b.p.y - s.ball.y))[0] ?? null;
    this.throwConfetti();
  }

  private throwConfetti(): void {
    for (let i = 0; i < 220; i++) {
      const z = i % 2 ? 3.4 : -3.4;
      this.bits.push({
        p: new THREE.Vector3(this.replaySide * (HW + 0.6), 0.3, z), r: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), life: 2.4 + Math.random() * 1.6,
        v: new THREE.Vector3(-this.replaySide * (1 + Math.random() * 6), 6 + Math.random() * 6, (Math.random() - 0.5) * 6 - Math.sign(z) * 1.5),
      });
    }
  }

  private wasSkilled = false;
  private moveBall(dt: number, s: Frame): void {
    const b = s.ball, before = this.ballPos.clone(), want = new THREE.Vector3(b.x * K, R + b.z * K, b.y * K);
    const i = this.actors.findIndex((a) => a?.p === b.owner), a = i >= 0 ? this.actors[i]! : null;
    if (a) {
      const h = a.heading, keeper = a.p.role === 'POR', speed = Math.hypot(a.p.vx, a.p.vy) * K;
      // Two touches per stride: the ball runs ahead and the next step reaches it. Keepers hold it in their hands.
      const ahead = SIZE * (keeper ? 0.42 : 0.5 + 0.2 * smooth(speed, 1, 6) * (1 + Math.sin(a.step * Math.PI * 4)));
      want.set(a.root.position.x + Math.sin(h) * ahead, keeper ? 1.02 * SIZE : R, a.root.position.z + Math.cos(h) * ahead);
      if (a.skilled) a.skillBall(want).y += R * SKILL_BALL;
    }
    // Whenever the ball changes hands, carry the gap over and close it smoothly instead of teleporting
    const skilled = Boolean(a?.skilled);
    // The match ball is oversized; close to the feet it shrinks so boots roll it instead of sinking in
    this.ball.scale.setScalar(this.ball.scale.x + ((skilled ? SKILL_BALL : 1) - this.ball.scale.x) * (1 - Math.exp(-dt * 14)));
    if (b.owner !== this.lastOwner || skilled !== this.wasSkilled) { this.off.copy(this.ballPos).sub(want); if (this.off.length() > 3) this.off.set(0, 0, 0); this.lastOwner = b.owner; this.wasSkilled = skilled; }
    this.off.multiplyScalar(Math.exp(-dt * (a ? 13 : 20)));
    this.ballPos.copy(want).add(this.off);
    this.ballPos.y = Math.max(R * this.ball.scale.x, this.ballPos.y);
    this.rollBall(before);
  }

  private rollBall(before: THREE.Vector3): void {
    const d = this.ballPos.clone().sub(before), len = d.length();
    if (len > 1e-5 && len < 2) this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(d.z, 0, -d.x).normalize(), Math.min(0.9, Math.hypot(d.x, d.z) / R)));
    this.ball.position.copy(this.ballPos);
  }

  private drawExtras(dt: number, s: Frame): void {
    const live = !this.replaying, b = s.ball, m4 = new THREE.Matrix4(), v = new THREE.Vector3();
    this.ball.visible = live ? !b.hiddenForMega : !this.replayMega;
    const struck = !live && this.replayT >= this.kickAt, hot = struck && this.kickTint >= 0 && this.replayT < this.goalAt + 8;
    const fire = live ? s.fire : hot ? this.kickTint : null, tint = live ? s.fire ?? s.halo : fire;
    this.glow.visible = tint !== null && this.ball.visible;
    if (tint !== null) {
      this.glow.position.copy(this.ballPos); this.glow.material.color.set(tint);
      this.glow.scale.setScalar((fire !== null ? 2.6 : 1.3) * (1 + Math.sin(this.clock * 30) * 0.12));
      this.fireLight.color.set(tint);
    }
    this.fireLight.position.copy(this.ballPos).setY(this.ballPos.y + 0.5);
    this.fireLight.intensity = fire !== null ? 9 : 0;

    if (live) this.mega.forEach((g, i) => {
      const m = s.mega[i]; g.visible = Boolean(m && m.delay <= 0); if (!m) return;
      g.position.set(m.x * K, R + m.z * K, m.y * K); (g.children[1] as THREE.Sprite).material.color.set(m.color);
    });

    this.actors.forEach((a, i) => this.discs.setMatrixAt(i, a ? m4.makeTranslation(a.under(v)) : m4.makeScale(0, 0, 0)));
    this.discs.instanceMatrix.needsUpdate = true;
    const me = this.actors[s.controlled];
    this.ring.visible = Boolean(live && s.running && !s.goal && me);
    if (me) { me.under(this.ring.position).y = 0.03; this.ring.rotation.y = Math.atan2(me.p.facingX, me.p.facingY); this.ring.scale.setScalar(SIZE * (1 + s.charge * 0.35 + Math.sin(this.clock * 6) * 0.03)); }

    // Where a lofted ball is going to come down
    const fly = live && s.running && !b.owner && b.z > 22 && !b.hiddenForMega;
    this.landing.visible = fly;
    if (fly) { const t = (b.vz + Math.sqrt(b.vz * b.vz + 1040 * b.z)) / 520; this.landing.position.set((b.x + b.vx * t) * K, 0.03, (b.y + b.vy * t) * K); this.landing.scale.setScalar(1 + Math.sin(this.clock * 16) * 0.15); }

    // Comet tail: a strip that always faces the camera
    const fast = this.path.length ? this.ballPos.distanceTo(this.path[0]!) / Math.max(dt * (live ? 1 : this.replayRate), 1e-3) : 0;
    if (this.path.length && this.ballPos.distanceTo(this.path[0]!) > 3) this.path = [];
    // Slow motion would bunch the points up and shorten the tail: space them by distance there
    if (!live && this.path.length > 1 && this.path[0]!.distanceTo(this.path[1]!) < 0.16) this.path[0]!.copy(this.ballPos);
    else this.path.unshift(this.ballPos.clone());
    if (this.path.length > 30 || (fast < 9 && this.path.length > 2)) this.path.length = Math.max(2, Math.min(30, this.path.length - (fast < 9 ? 3 : 1)));
    const pos = this.trail.geometry.attributes.position as THREE.BufferAttribute, colA = this.trail.geometry.attributes.color as THREE.BufferAttribute, side = new THREE.Vector3(), c = new THREE.Color(fire ?? 0xffffff);
    const n = this.path.length, power = fire !== null ? 1 : live ? 0.38 : 0.6;
    for (let i = 0; i < 30; i++) {
      const p = this.path[Math.min(i, n - 1)]!, q = this.path[Math.min(i + 1, n - 1)]!, t = Math.max(0, 1 - i / Math.max(1, n - 1));
      side.copy(p).sub(q).cross(v.copy(this.cam.position).sub(p)); if (side.lengthSq() > 1e-9) side.normalize();
      const w = R * (fire !== null ? 1.25 : 0.8) * t;
      pos.setXYZ(i * 2, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w); pos.setXYZ(i * 2 + 1, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
      colA.setXYZW(i * 2, c.r, c.g, c.b, t * power); colA.setXYZW(i * 2 + 1, c.r, c.g, c.b, t * power);
    }
    pos.needsUpdate = colA.needsUpdate = true;
    this.trail.visible = (this.ball.visible || !live) && fast > 5;

    const q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    this.bits = this.bits.filter((x) => (x.life -= dt) > 0);
    this.bits.slice(0, 220).forEach((x, i) => {
      x.v.y -= 7 * dt; x.v.multiplyScalar(Math.exp(-dt * 0.9)); if (x.v.y < -1.7) x.v.y = -1.7;
      x.p.addScaledVector(x.v, dt); if (x.p.y < 0.03) { x.p.y = 0.03; x.v.set(0, 0, 0); } else { x.r.x += dt * 7; x.r.y += dt * 4; }
      this.confetti.setMatrixAt(i, m4.compose(x.p, q.setFromEuler(x.r), one));
    });
    this.confetti.count = Math.min(220, this.bits.length); this.confetti.instanceMatrix.needsUpdate = true;

    // Power-ups as floating billboards
    for (const sp of this.icons.values()) sp.visible = false;
    for (const it of live ? s.items : []) {
      let sp = this.icons.get(it.icon);
      if (!sp) { sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.TextureLoader().load(it.icon, (t) => { t.colorSpace = THREE.SRGBColorSpace; }), depthWrite: false })); sp.scale.setScalar(1.25); this.icons.set(it.icon, sp); this.scene.add(sp); }
      sp.visible = true; sp.position.set(it.x * K, 0.95 + Math.sin(it.bobPhase) * 0.12, it.y * K);
    }
    let f = 0; this.fruit.visible = false;
    for (const h of live ? s.hazards : []) {
      if (h.kind === 'burner' && h.warnTimer <= 0) for (let i = 0; i < 5 && f < this.flames.length; i++, f++) {
        const sp = this.flames[f]!, t = (this.clock * 1.7 + i / 5) % 1, a = i * 2.4 + Math.floor(this.clock * 1.7 + i / 5) * 1.9;
        sp.visible = true; sp.material.color.set(t < 0.4 ? 0xffc24a : 0xff5a10); sp.material.opacity = 1 - t;
        sp.position.set((h.x + Math.cos(a) * h.radius * 0.5) * K, 0.2 + t * 1.5, (h.y + Math.sin(a) * h.radius * 0.32) * K); sp.scale.set(1.1 * (1 - t * 0.6), 1.7 * (1 - t * 0.5), 1);
      }
      if (h.kind === 'fruit_drop') { // falls during the last half second of the warning, then bounces away
        const t = h.warnTimer > 0 ? h.warnTimer : 0, up = t > 0 ? t * t * 40 : Math.abs(Math.sin((0.65 - h.activeTimer) * 9)) * 0.9 * (h.activeTimer / 0.65);
        this.fruit.visible = t < 0.6; this.fruit.position.set(h.x * K, 0.6 + up, h.y * K); this.fruit.rotation.x = this.clock * 5;
      }
    }
    for (; f < this.flames.length; f++) this.flames[f]!.visible = false;
    this.drawStrike();

    if (++this.tick % 3 === 0) { this.decalRenderer.render(this.decals); this.decalTexture.needsUpdate = true; }
  }

  private film(dt: number, s: Frame): void {
    const portrait = this.w < this.h, want = new THREE.Vector3(), aspect = this.w / this.h;
    let wide = portrait ? 11.5 : 19.5, elev = portrait ? 0.86 : 0.6, azim = 0, k = 4.5, look = 0.4;
    if (this.replaying) {
      // Two angles take turns: from behind the goal, and low from the touchline
      const g = this.replaySide, at = this.ballPos;
      this.cam.fov = 40;
      if (portrait) { // a tall frame has no room for a shot crossing it, so the ball flies along the view instead
        const kick = this.replayT >= this.kickAt, from = kick ? this.kickPos.clone().lerp(at, 0.6) : at, dir = want.set(g * (HW + 0.5) - from.x, 0, -from.z).normalize().clone(), left = from.z > 0 ? -1 : 1, e = this.replayCut ? 1 : 1 - Math.exp(-dt * 5);
        this.cam.fov = 52;
        if (this.replayAngle % 2) want.set(g * (HW + 2.9), 1.75, at.z * 0.35);
        else want.set(from.x - dir.x * 4.4 - dir.z * left * 1.5, 1.9, THREE.MathUtils.clamp(from.z - dir.z * 4.4 + dir.x * left * 1.5, -HH - 0.8, HH + 0.8));
        this.cam.position.lerp(want, e);
        want.copy(at); if (!(this.replayAngle % 2)) want.addScaledVector(dir, 1.5);
        this.focus.lerp(want, this.replayCut ? 1 : 1 - Math.exp(-dt * 9)); this.replayCut = false;
        this.cam.lookAt(this.focus.x, Math.max(0.8, this.focus.y * 0.6 + 0.4), this.focus.z);
        this.cam.updateProjectionMatrix();
        this.light(this.focus);
        return;
      }
      if (this.replayAngle % 2) this.cam.position.set(g * (HW + 3), 3.7, at.z * 0.3 + 1.6);
      else this.cam.position.set(THREE.MathUtils.lerp(this.focus.x, at.x - g * 4.5, 0.08), 1.5, HH + 1.1);
      this.focus.lerp(at, this.replayCut ? 1 : 1 - Math.exp(-dt * 9)); this.replayCut = false;
      this.cam.lookAt(this.focus.x, Math.max(0.9, this.focus.y * 0.6 + 0.5), this.focus.z);
      this.cam.updateProjectionMatrix();
      this.light(this.focus);
      return;
    }
    if (!s.running) { // slow fly-round behind the menus
      want.set(0, 0, 0); wide = portrait ? 10 : 24; elev = 0.42; azim = Math.sin(this.clock * 0.09) * 0.9; k = 1.6;
    } else if (s.goal && this.hero) {
      want.copy(this.hero.root.position); wide = portrait ? 4.6 : 7.5; elev = 0.24; azim = Math.sin(this.clock * 0.5) * 0.35; k = 4; look = 1;
    } else {
      const me = this.actors[s.controlled]?.root.position, b = s.mega[0] ? { x: s.mega[0].x * K, z: s.mega[0].y * K } : this.ballPos;
      want.set(b.x, 0, b.z); if (me) want.lerp(me, 0.32);
      want.x += THREE.MathUtils.clamp(s.ball.vx * K * 0.1, -1.6, 1.6);
      if (Math.abs(b.x) > HW * 0.62) wide *= 0.9; // closer near the goals
      const lim = wide / 2 - 2.6; want.x = THREE.MathUtils.clamp(want.x, -Math.max(0, HW - lim), Math.max(0, HW - lim)); want.z = THREE.MathUtils.clamp(want.z, -HH * 0.55, HH * 0.42);
    }
    wide *= 1 - s.punch - s.charge * 0.05;
    const e = 1 - Math.exp(-dt * k), dist = Math.max(wide / (2 * TAN * aspect), (portrait ? 0 : 9.6) / (2 * TAN));
    this.focus.lerp(want, e); this.dist += (dist - this.dist) * e; this.elev += (elev - this.elev) * e; this.azim += wrap(azim - this.azim) * e;
    this.cam.fov = FOV; this.cam.aspect = aspect;
    const j = () => (Math.random() - 0.5) * s.shake * 0.018;
    this.cam.position.set(this.focus.x + Math.sin(this.azim) * Math.cos(this.elev) * this.dist + j(), look + Math.sin(this.elev) * this.dist + j(), this.focus.z + Math.cos(this.azim) * Math.cos(this.elev) * this.dist);
    this.cam.lookAt(this.focus.x + j(), look, this.focus.z);
    this.cam.updateProjectionMatrix();
    this.light(this.focus);
  }

  private light(at: THREE.Vector3): void {
    const { sun } = this.stadium, x = Math.round(at.x * 4) / 4, z = Math.round(at.z * 4) / 4; // whole steps keep shadow edges from crawling
    sun.target.position.set(x, 0, z); sun.position.set(x - 7, 19, z + 9);
  }

  public resize(w: number, h: number): void {
    this.w = Math.max(1, w); this.h = Math.max(1, h);
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(this.w, this.h, false);
    this.cam.aspect = this.w / this.h;
    outlineRes.value.set(this.w, this.h);
  }

  /** Two seconds below ~45 fps make it lighter, one step at a time. */
  private adapt(dt: number): void {
    if (document.hidden || dt > 0.049) return;
    this.slow = dt > 0.022 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow < 2) return;
    this.slow = 0;
    if (this.ratio > 1) { this.ratio = Math.max(1, this.ratio - 0.35); this.resize(this.w, this.h); }
    else if (this.outlines) { this.outlines = false; for (const a of this.actors) for (const o of a?.outlines ?? []) o.visible = false; }
    else if (this.renderer.shadowMap.enabled) { this.renderer.shadowMap.enabled = false; this.scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; }); }
    else if (this.ratio > 0.7) { this.ratio = 0.7; this.resize(this.w, this.h); }
  }

  // ---- PixiJS on top ------------------------------------------------------
  private moved: { o: PIXI.DisplayObject; x: number; y: number; sx: number; sy: number }[] = [];
  /** Screen position and pixels per simulation unit of a point on the pitch. */
  public project(x: number, y: number, height = 0): { x: number; y: number; scale: number } {
    const v = new THREE.Vector3(x * K, height, y * K).project(this.cam), d = this.cam.position.distanceTo(new THREE.Vector3(x * K, height, y * K));
    return { x: (v.x + 1) * 0.5 * this.w, y: (1 - v.y) * 0.5 * this.h, scale: (this.h / (2 * Math.tan((this.cam.fov * Math.PI) / 360) * d)) * K };
  }
  /** Puts simulation-space children where the camera sees them for this frame; `restore` undoes it before the next step. */
  public overlay(layers: PIXI.Container[]): void {
    for (const l of layers) for (const o of l.children) {
      this.moved.push({ o, x: o.x, y: o.y, sx: o.scale.x, sy: o.scale.y });
      const p = this.project(o.x, o.y);
      o.position.set(p.x, p.y); o.scale.set(o.scale.x * p.scale, o.scale.y * p.scale);
    }
  }
  public restore(): void {
    for (const m of this.moved) if (!m.o.destroyed) { m.o.position.set(m.x, m.y); m.o.scale.set(m.sx, m.sy); }
    this.moved.length = 0;
  }
  /** For the automated checks. */
  public get stats() { return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures, ratio: this.ratio, outlines: this.outlines }; }
}
