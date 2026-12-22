// Everything around the players: pitch, goals with live nets, stands with a jumping crowd, LED boards, kitchen props and sky.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { K } from './actor';
import { P } from './palette';
import { FIELD_H, FIELD_W, GOAL_D, GOAL_H, type MapThemeId } from './stadiumView';

const HW = (FIELD_W / 2) * K, HH = (FIELD_H / 2) * K, GW = (GOAL_H / 2) * K, GD = GOAL_D * K, GZ = 106 * K;
const APRON = 175 * K; // the pitch texture carries this much floor around the lines

interface Look { sky: [string, string]; ground: number; stand: number; sun: number; sunPower: number; hemi: [number, number, number]; led: string; ledText: string }
const LOOKS: Record<MapThemeId, Look> = {
  clasica: { sky: ['#1d0f2b', '#7a3f63'], ground: 0x3d2145, stand: 0x5a3560, sun: 0xfff0d2, sunPower: 2.1, hemi: [0xffeedd, 0x8a6470, 1.35], led: '#fec163', ledText: 'COCINA WOK' },
  selva: { sky: ['#0f2a2b', '#5f9a6a'], ground: 0x24452b, stand: 0x3b5a3c, sun: 0xfff3cf, sunPower: 1.9, hemi: [0xf2ffe0, 0x5a7a4a, 1.5], led: '#c2d368', ledText: 'SELVA FRUTAL' },
  despensa: { sky: ['#10223d', '#7fb4d6'], ground: 0x35597c, stand: 0x3f6488, sun: 0xf2faff, sunPower: 2.4, hemi: [0xeaf8ff, 0x6a8cb0, 1.35], led: '#9fd8ff', ledText: 'CÁMARA FRÍA' },
  cyberpunk: { sky: ['#03040c', '#241046'], ground: 0x070a18, stand: 0x141a33, sun: 0xbfd4ff, sunPower: 1.7, hemi: [0x9fc4ff, 0x7a50a8, 2.7], led: '#00f0ff', ledText: 'NEO-OFFICE' },
};

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
export const glowTexture = (() => {
  let t: THREE.CanvasTexture | null = null;
  return () => (t ??= canvasTexture(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  }));
})();

/** Fuses the still meshes of a group into one per material: phones pay for every separate draw. */
function fuse(group: THREE.Object3D): THREE.Group {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert(), by = new Map<THREE.Material, { parts: THREE.BufferGeometry[]; cast: boolean }>();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, g = new THREE.BufferGeometry(), n = src.attributes.position!.count;
    for (const [k, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) {
      const a = src.attributes[k] as THREE.BufferAttribute | undefined, out = new Float32Array(n * size).fill(k === 'color' ? 1 : 0);
      if (a) for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) out[i * size + c] = a.getComponent(i, c);
      g.setAttribute(k, new THREE.BufferAttribute(out, size));
    }
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld));
    const e = by.get(m.material) ?? { parts: [], cast: false };
    e.parts.push(g); e.cast ||= m.castShadow; by.set(m.material, e);
  });
  const out = new THREE.Group();
  for (const [mat, { parts, cast }] of by) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    mesh.castShadow = cast; mesh.receiveShadow = true; out.add(mesh);
  }
  return out;
}

class Goal {
  public readonly group = new THREE.Group();
  private readonly back: THREE.Mesh;
  private readonly rest: Float32Array;
  constructor(private readonly side: 1 | -1, net: THREE.Texture) {
    const post = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.35 });
    const bar = (len: number, r: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', tiltTo?: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), post);
      if (axis === 'x') m.rotation.z = Math.PI / 2; else if (axis === 'z') m.rotation.x = Math.PI / 2;
      if (tiltTo) m.rotation.z += tiltTo;
      m.position.set(x, y, z); m.castShadow = true; this.group.add(m);
    };
    for (const z of [-GW, GW]) { bar(GZ, 0.065, 0, GZ / 2, z, 'y'); bar(GD, 0.035, GD / 2, 0.03, z, 'x'); bar(GD * 0.4, 0.035, GD * 0.2, GZ, z, 'x'); }
    bar(GW * 2 + 0.13, 0.065, 0, GZ, 0, 'z'); bar(GW * 2, 0.035, GD, 0.03, 0, 'z');
    const frame = fuse(this.group);
    this.group.clear();
    this.group.add(frame);
    const mat = (rx: number, ry: number) => { const t = net.clone(); t.repeat.set(rx, ry); return new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xffffff }); };
    // Back sheet slopes from the roof edge down to the ground bar and is the one that bulges
    const g = new THREE.PlaneGeometry(GW * 2, 1, 20, 10), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const v = p.getY(i) + 0.5; p.setXYZ(i, GD * (0.4 + 0.6 * (1 - v) ** 0.8), v * GZ, p.getX(i)); }
    this.back = new THREE.Mesh(g, mat(18, 10));
    this.rest = Float32Array.from(p.array);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(GD * 0.4, GW * 2), mat(3, 18)); roof.rotation.x = -Math.PI / 2; roof.position.set(GD * 0.2, GZ, 0);
    this.group.add(this.back, roof);
    const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(GD, 0), new THREE.Vector2(GD * 0.62, GZ * 0.55), new THREE.Vector2(GD * 0.4, GZ), new THREE.Vector2(0, GZ)]);
    for (const z of [-GW, GW]) { const m = new THREE.Mesh(new THREE.ShapeGeometry(s), mat(3.4, 3.4)); m.position.z = z; this.group.add(m); }
    this.group.position.x = side * HW; this.group.scale.x = side;
  }
  public bulge(amount: number, hitY: number): void {
    const p = this.back.geometry.attributes.position as THREE.BufferAttribute, a = p.array as Float32Array;
    const push = THREE.MathUtils.clamp(amount * K * 1.5, -0.3, 1.1), z0 = hitY * K;
    for (let i = 0; i < p.count; i++) {
      const dz = this.rest[i * 3 + 2]! - z0, dy = this.rest[i * 3 + 1]! - 0.8, free = Math.min(1, this.rest[i * 3 + 1]! * 1.6) * Math.min(1, (GZ - this.rest[i * 3 + 1]!) * 1.6);
      a[i * 3] = this.rest[i * 3]! + push * free * Math.exp(-(dz * dz + dy * dy) / 1.3);
    }
    p.needsUpdate = true;
  }
}

export class Stadium {
  public readonly group = new THREE.Group();
  public readonly sun = new THREE.DirectionalLight(0xffffff, 2.5);
  public readonly goals: [Goal, Goal];
  public ledColor = new THREE.Color();
  /** Hidden from the broadcast camera, which films over it; replays and celebrations show it. */
  private south = new THREE.Group();
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.2);
  private readonly pitch: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly outer: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>;
  private readonly standMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  private readonly led = new THREE.MeshBasicMaterial();
  private readonly props = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly joy = { value: new THREE.Vector2(0, 0) };
  private readonly lamps: THREE.Sprite[] = [];
  private readonly loader = new GLTFLoader();
  private readonly files: Record<string, Promise<THREE.Group>> = {};
  private readonly built: Partial<Record<MapThemeId, THREE.Group>> = {};
  private theme: MapThemeId = 'clasica';
  private goalText = false;

  constructor(private readonly scene: THREE.Scene) {
    this.pitch = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_W * K + APRON * 2, FIELD_H * K + APRON * 2), new THREE.MeshStandardMaterial({ roughness: 0.85 }));
    this.pitch.rotation.x = -Math.PI / 2; this.pitch.receiveShadow = true;
    this.outer = new THREE.Mesh(new THREE.CircleGeometry(90, 48), new THREE.MeshStandardMaterial({ roughness: 1 }));
    this.outer.rotation.x = -Math.PI / 2; this.outer.position.y = -0.03; this.outer.receiveShadow = true;
    const net = canvasTexture(64, 64, (g) => { g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 3.5; g.strokeRect(0, 0, 64, 64); });
    net.wrapS = net.wrapT = THREE.RepeatWrapping;
    this.goals = [new Goal(-1, net), new Goal(1, net)];
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 3;
    this.group.add(this.pitch, this.outer, this.props, this.hemi, this.sun, this.sun.target, ...this.goals.map((g) => g.group));
    this.buildStands();
    scene.add(this.group);
  }

  private buildStands(): void {
    const rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(11);
    // A spectator is one merged body and head; instances carry the shirt colour, vertex colours keep the face
    const parts = [new THREE.CapsuleGeometry(0.2, 0.34, 2, 6), new THREE.SphereGeometry(0.17, 7, 6).translate(0, 0.52, 0)].map((g) => g.toNonIndexed());
    const n0 = parts[0]!.attributes.position!.count, n1 = parts[1]!.attributes.position!.count, fan = new THREE.BufferGeometry();
    for (const k of ['position', 'normal'] as const) fan.setAttribute(k, new THREE.BufferAttribute(Float32Array.from([...parts[0]!.attributes[k]!.array, ...parts[1]!.attributes[k]!.array]), 3));
    fan.setAttribute('face', new THREE.BufferAttribute(Float32Array.from({ length: n0 + n1 }, (_, i) => (i < n0 ? 0 : 1)), 1));
    const fanMat = new THREE.MeshLambertMaterial();
    fanMat.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time; s.uniforms.uJoy = this.joy;
      s.vertexShader = `uniform float uTime; uniform vec2 uJoy; attribute float face; varying float vFace;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        vFace = face; vec3 seat = instanceMatrix[3].xyz; float ph = fract(sin(dot(seat.xz, vec2(12.9, 78.2))) * 437.5) * 6.28;
        float side = (modelMatrix * vec4(seat, 1.0)).x; float joy = max(0.09, side < 0.0 ? uJoy.x : uJoy.y);
        transformed.y += abs(sin(uTime * (2.2 + joy * 6.0) + ph)) * joy * 0.55;`);
      s.fragmentShader = `varying float vFace;\n${s.fragmentShader}`.replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vColor, vec3(.86, .6, .42) * (0.55 + 0.5 * fract(dot(vColor, vec3(31.7, 17.3, 9.1)))), vFace);');
    };
    const home = [P.teal, P.tealDark, P.tealLight, P.creamLight], away = [P.red, P.redDark, P.redLight, 0x25405e], m4 = new THREE.Matrix4(), col = new THREE.Color();
    const ROWS = 9, stand = (len: number, x: number, z: number, ry: number, pal: (u: number) => number[]) => {
      const g = new THREE.Group(), steps = new THREE.Group();
      const seats = Math.floor(len / 0.62), crowd = new THREE.InstancedMesh(fan, fanMat, seats * ROWS);
      let k = 0;
      for (let r = 0; r < ROWS; r++) {
        const h = 0.55 + r * 0.46;
        const step = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.82), this.standMat); step.position.set(0, h / 2, -r * 0.82); steps.add(step);
        for (let i = 0; i < seats; i++) {
          if (rnd() < 0.13) continue;
          const px = -len / 2 + 0.31 + i * 0.62 + (rnd() - 0.5) * 0.14, c = pal(px / len + 0.5);
          crowd.setMatrixAt(k, m4.makeRotationY((rnd() - 0.5) * 0.7).setPosition(px, h + 0.34 + rnd() * 0.08, -r * 0.82));
          crowd.setColorAt(k++, col.set(c[(rnd() * c.length) | 0]!).multiplyScalar(0.6 + rnd() * 0.4));
        }
      }
      crowd.count = k; crowd.frustumCulled = false; g.add(crowd, fuse(steps));
      const board = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.8), this.led); board.position.set(0, 0.42, 0.8); g.add(board);
      const uv = board.geometry.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 12);
      g.position.set(x, 0, z); g.rotation.y = ry;
      return g;
    };
    const half = (u: number) => (u < 0.5 ? home : away), flip = (u: number) => half(1 - u);
    this.group.add(stand(34, 0, -(HH + 3.1), 0, half), stand(17, -(HW + 4.6), 0, Math.PI / 2, () => home), stand(17, HW + 4.6, 0, -Math.PI / 2, () => away));
    this.south.add(stand(34, 0, HH + 3.1, Math.PI, flip)); this.group.add(this.south);
    const masts = new THREE.Group(), white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const x of [-21, 21]) for (const z of [-15, 15]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 11, 8), this.standMat); pole.position.set(x, 5.5, z);
      const lampMesh = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.25), white); lampMesh.position.set(x, 11.2, z); lampMesh.lookAt(0, 0, 0);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5, fog: false }));
      s.position.set(x, 11.2, z); s.scale.setScalar(8); this.lamps.push(s);
      masts.add(pole, lampMesh);
      this.group.add(s);
    }
    this.group.add(fuse(masts));
  }

  private drawLed(goal: boolean): void {
    const L = LOOKS[this.theme];
    this.led.map?.dispose();
    const words = goal ? ['¡GOOOL!', '⚽', '¡GOLAZO!', '⚽'] : [L.ledText, '★', 'STRIKER OFFICE', '★'];
    const map = canvasTexture(1024, 72, (g) => {
      g.fillStyle = goal ? L.led : '#12081a'; g.fillRect(0, 0, 1024, 72);
      g.font = '400 50px "Lilita One", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = goal ? '#2b1430' : L.led;
      [250, 512, 770, 1000].forEach((x, i) => g.fillText(words[i]!, x - (i === 0 ? 40 : 0), 39));
    });
    map.wrapS = THREE.RepeatWrapping;
    this.led.map = map; this.led.needsUpdate = true;
  }

  public setTheme(theme: MapThemeId, pitch: HTMLCanvasElement): void {
    this.theme = theme;
    const L = LOOKS[theme];
    const bg = canvasTexture(4, 256, (g) => { const r = g.createLinearGradient(0, 0, 0, 256); r.addColorStop(0, L.sky[0]); r.addColorStop(0.75, L.sky[1]); r.addColorStop(1, L.sky[1]); g.fillStyle = r; g.fillRect(0, 0, 4, 256); });
    (this.scene.background as THREE.Texture | null)?.dispose?.();
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(new THREE.Color(L.sky[1]).lerp(new THREE.Color(L.ground), 0.4), 38, 95);
    const map = new THREE.CanvasTexture(pitch);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16;
    this.pitch.material.map?.dispose();
    this.pitch.material.map = map;
    this.pitch.material.roughness = theme === 'despensa' ? 0.35 : theme === 'cyberpunk' ? 0.4 : 0.85;
    this.pitch.material.needsUpdate = true;
    this.outer.material.color.set(L.ground);
    this.standMat.color.set(L.stand);
    this.sun.color.set(L.sun); this.sun.intensity = L.sunPower;
    this.hemi.color.set(L.hemi[0]); this.hemi.groundColor.set(L.hemi[1]); this.hemi.intensity = L.hemi[2];
    this.ledColor.set(L.led);
    for (const l of this.lamps) l.material.color.set(theme === 'cyberpunk' ? L.led : L.sun);
    this.goalText = false;
    this.drawLed(false);
    void this.loadProps(theme);
  }

  private file(url: string): Promise<THREE.Group> {
    return (this.files[url] ??= this.loader.loadAsync(url).then((g) => g.scene));
  }

  private async loadProps(theme: MapThemeId): Promise<void> {
    this.props.clear();
    const ready = this.built[theme];
    if (ready) { this.props.add(ready); return; }
    const loose = new THREE.Group();
    if (theme === 'cyberpunk') {
      const neon = [0x00f0ff, 0xff2a85].map((c) => new THREE.MeshStandardMaterial({ color: 0x0b1026, emissive: c, emissiveIntensity: 0.9, roughness: 0.4 }));
      const box = new THREE.BoxGeometry(0.5, 1, 0.5);
      for (let i = 0; i < 12; i++) {
        const m = new THREE.Mesh(box, neon[i % 2]!);
        const a = Math.floor(i / 4), s = i % 2 ? 1 : -1;
        m.position.set(s * (6 + a * 4.1), 0.4 + a * 0.12, i % 4 < 2 ? -(HH + 1.25) : HH + 1.25); m.scale.y = 0.8 + a * 0.24; m.castShadow = true; loose.add(m);
      }
      this.props.add((this.built[theme] = fuse(loose)));
      return;
    }
    const [arena, fruits] = await Promise.all([this.file(`/models/arena-${theme}.glb`), this.file('/models/fruits.glb')]).catch(() => [null, null]);
    if (!arena || !fruits || this.theme !== theme) return;
    const put = (from: THREE.Object3D, name: string, x: number, z: number, size: number, ry = 0) => {
      const src = from.getObjectByName(name); if (!src) return;
      const o = src.clone(true); o.position.set(0, 0, 0); o.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), d = box.getSize(new THREE.Vector3());
      o.position.set(-c.x, -box.min.y, -c.z);
      const w = new THREE.Group(); w.add(o); w.position.set(x, 0, z); w.rotation.y = ry; w.scale.setScalar(size / Math.max(d.x, d.y, d.z));
      w.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true; }); loose.add(w);
    };
    const N = -(HH + 1.35), S = HH + 1.35, E = HW + 2.9, tree = theme === 'clasica' ? 'cobertura-1' : 'arbol-1', tree2 = theme === 'clasica' ? 'cobertura-2' : 'arbol-2';
    for (const s of [-1, 1]) {
      put(arena, tree, s * (HW + 2.2), N - 0.2, 2.6, s); put(arena, tree2, s * (HW + 2.2), S + 0.2, 2.4, -s);
      put(arena, 'bloque-1', s * 9.5, N, 1.1, 0.3); put(arena, 'bloque-2', s * 4.2, N, 1.1, -0.4); put(arena, 'bloque-3', s * 7, S, 1.1, 0.5);
      put(arena, s < 0 ? 'bandera-azul' : 'bandera-rojo', s * E, -(GW + 1.6), 1.9, s < 0 ? Math.PI / 2 : -Math.PI / 2);
      put(fruits, 'sandia', s * 11.6, S, 0.8, 1); put(fruits, 'pina', s * 11.8, N, 1.1, 0.4); put(fruits, 'coco', s * 2, S, 0.6, 2); put(fruits, 'naranja', s * 6.7, N, 0.6);
      put(fruits, 'banana', s * E, GW + 1.6, 0.9, 1.2);
    }
    this.props.add((this.built[theme] = fuse(loose)));
  }

  public update(dt: number, joyful: 'home' | 'away' | null, showSouth: boolean, net: { leftBulge: number; leftHitY: number; rightBulge: number; rightHitY: number }): void {
    this.time.value += dt;
    const k = 1 - Math.exp(-dt * 5), j = this.joy.value;
    j.x += ((joyful === 'home' ? 1 : 0) - j.x) * k; j.y += ((joyful === 'away' ? 1 : 0) - j.y) * k;
    if (Boolean(joyful) !== this.goalText) { this.goalText = Boolean(joyful); this.drawLed(this.goalText); }
    if (this.led.map) this.led.map.offset.x += dt * (joyful ? 0.35 : 0.05);
    this.south.visible = showSouth;
    this.goals[0].bulge(net.leftBulge, net.leftHitY);
    this.goals[1].bulge(net.rightBulge, net.rightHitY);
  }
}
