import * as PIXI from 'pixi.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { hexCss, P } from './palette';

export type HeroKey = 'naluffy' | 'sakumi' | 'zorosuke';
export type HeroAnimState = 'idle' | 'run' | 'kick' | 'super' | 'victory';

interface HeroAnimConfig {
  idle: string;
  run: string;
  kick: string;
  super: string;
  victory: string;
  aura: number;
}

export const GLB_ANIM_MAP: Record<HeroKey, HeroAnimConfig> = {
  naluffy: {
    idle: 'Idle Shinobi (Guardia)',
    run: 'Naruto Run (Sprint)',
    kick: 'Konoha Senpu (360)',
    super: 'Rasengan (Sello+Embiste)',
    victory: 'Gear Second + Victoria',
    aura: 0xfacc15,
  },
  sakumi: {
    idle: 'Guardia Kunoichi',
    run: 'Sprint Shinobi',
    kick: 'Patada Tornado 360',
    super: 'Shannaro! (Impacto Suelo)',
    victory: 'Victoria Kunoichi',
    aura: 0xf472b6,
  },
  zorosuke: {
    idle: 'Guardia Espadachin',
    run: 'Sprint Shinobi',
    kick: 'Tatsumaki (Tornado 360)',
    super: 'Chidori (Carga+Embiste)',
    victory: 'Victoria Uchiha-Zoro',
    aura: 0x4ade80,
  },
};

const GLB_TEX_SIZE = 240;

interface HeroCacheEntry {
  key: HeroKey;
  ready: boolean;
  scene: THREE.Scene | null;
  model: THREE.Group | null;
  mixer: THREE.AnimationMixer | null;
  actions: Record<string, THREE.AnimationAction>;
  cfg: HeroAnimConfig;
  canvas2d: HTMLCanvasElement;
  ctx2d: CanvasRenderingContext2D;
  silCanvas: HTMLCanvasElement;
  silCtx: CanvasRenderingContext2D;
  pixiTex: PIXI.Texture;
  currentState: HeroAnimState;
  currentAction: THREE.AnimationAction | null;
  rotY: number;
  bankZ: number;
}

export interface HeroRenderEntity {
  heroKey: HeroKey | null;
  facingX: number;
  facingY: number;
  vx: number;
  vy: number;
  slideTimer: number;
  superAnim: number;
  kickAnim: number;
  stunTimer: number;
  celebratePhase: number;
  glbSprite: PIXI.Sprite | null;
  fallbackBody: PIXI.Container;
}

let sharedRenderer: THREE.WebGLRenderer | null = null;
let sharedCamera: THREE.PerspectiveCamera | null = null;
const heroCache: Partial<Record<HeroKey, HeroCacheEntry>> = {};

export function getHeroTexture(heroKey: HeroKey): PIXI.Texture | null {
  return heroCache[heroKey]?.pixiTex ?? null;
}

export function isHeroReady(heroKey: HeroKey): boolean {
  return Boolean(heroCache[heroKey]?.ready);
}

export function initHeroGLBBridge(onHeroReady?: (key: HeroKey, tex: PIXI.Texture) => void): void {
  if (sharedRenderer) return;

  sharedRenderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  sharedRenderer.setSize(GLB_TEX_SIZE, GLB_TEX_SIZE);
  sharedRenderer.setPixelRatio(1);
  sharedRenderer.setClearColor(0x000000, 0);
  sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;

  sharedCamera = new THREE.PerspectiveCamera(32, 1, 0.1, 25);
  sharedCamera.position.set(0, 1.55, 4.35);
  sharedCamera.lookAt(0, 0.9, 0);

  const loader = new GLTFLoader();
  (['naluffy', 'sakumi', 'zorosuke'] as HeroKey[]).forEach((key) => {
    loadHeroIntoCache(loader, key, onHeroReady);
  });
}

function loadHeroIntoCache(
  loader: GLTFLoader,
  heroKey: HeroKey,
  onHeroReady?: (key: HeroKey, tex: PIXI.Texture) => void,
): void {
  if (heroCache[heroKey]) return;

  const canvas2d = document.createElement('canvas');
  canvas2d.width = GLB_TEX_SIZE;
  canvas2d.height = GLB_TEX_SIZE;
  const ctx2d = canvas2d.getContext('2d')!;

  const silCanvas = document.createElement('canvas');
  silCanvas.width = GLB_TEX_SIZE;
  silCanvas.height = GLB_TEX_SIZE;
  const silCtx = silCanvas.getContext('2d')!;

  const pixiTex = PIXI.Texture.from(canvas2d);

  const entry: HeroCacheEntry = {
    key: heroKey,
    ready: false,
    scene: null,
    model: null,
    mixer: null,
    actions: {},
    cfg: GLB_ANIM_MAP[heroKey],
    canvas2d,
    ctx2d,
    silCanvas,
    silCtx,
    pixiTex,
    currentState: 'idle',
    currentAction: null,
    rotY: Math.PI / 2,
    bankZ: 0,
  };
  heroCache[heroKey] = entry;

  loader.load(
    `/models/heroes/${heroKey}.glb`,
    (gltf) => {
      const sc = new THREE.Scene();
      // Warm kitchen-war studio lighting + hero aura rim light so 3D heroes blend right into the kitchen arenas!
      sc.add(new THREE.AmbientLight(0xfff6e5, 1.05));
      sc.add(new THREE.HemisphereLight(0xfff4d6, 0x4a2252, 1.0));

      const keyLight = new THREE.DirectionalLight(0xfff8ec, 1.35);
      keyLight.position.set(2.5, 5.2, 4.2);
      sc.add(keyLight);

      const rimLight = new THREE.DirectionalLight(entry.cfg.aura, 0.95);
      rimLight.position.set(-3.2, 2.6, -2.5);
      sc.add(rimLight);

      const model = gltf.scene;
      model.scale.setScalar(1.06);
      model.position.set(0, 0, 0);
      model.rotation.y = Math.PI / 2;

      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const std = m as THREE.MeshStandardMaterial;
            if (typeof std.metalness === 'number') std.metalness = Math.min(std.metalness, 0.2);
            if (typeof std.roughness === 'number') std.roughness = Math.max(std.roughness, 0.48);
            std.needsUpdate = true;
          }
        }
      });
      sc.add(model);

      const mixer = new THREE.AnimationMixer(model);
      const actions: Record<string, THREE.AnimationAction> = {};
      for (const clip of gltf.animations || []) {
        actions[clip.name] = mixer.clipAction(clip);
      }

      const idleAct = actions[entry.cfg.idle] || Object.values(actions)[0] || null;
      if (idleAct) idleAct.play();

      entry.scene = sc;
      entry.model = model;
      entry.mixer = mixer;
      entry.actions = actions;
      entry.currentAction = idleAct;
      entry.ready = true;

      onHeroReady?.(heroKey, entry.pixiTex);
    },
    undefined,
    (err) => {
      console.warn(`Error loading hero GLB ${heroKey}:`, err);
    },
  );
}

function setHeroAnimState(entry: HeroCacheEntry, nextState: HeroAnimState, speedMult = 1.0): void {
  if (!entry.ready) return;
  const clipName = entry.cfg[nextState];
  const nextAction = entry.actions[clipName];
  if (!nextAction) return;

  nextAction.timeScale = speedMult;
  if (entry.currentState === nextState) return;

  const prev = entry.currentAction;
  nextAction.reset();
  if (nextState === 'kick' || nextState === 'super') {
    nextAction.setLoop(THREE.LoopOnce, 1);
    nextAction.clampWhenFinished = false;
  } else {
    nextAction.setLoop(THREE.LoopRepeat, Infinity);
  }
  nextAction.fadeIn(0.11).play();
  if (prev && prev !== nextAction) prev.fadeOut(0.11);
  entry.currentState = nextState;
  entry.currentAction = nextAction;
}

/**
 * Updates Mixamo animations, 3D turn banking, slide-tackle posture, and kitchen-war `P.ink`
 * cartoon outline stamp for every active 3D hero on the pitch!
 */
export function updateAndRenderGLBHeroes(
  dt: number,
  running: boolean,
  pausedForGoal: number,
  entities: HeroRenderEntity[],
): void {
  if (!sharedRenderer || !sharedCamera) return;
  const inkStyle = hexCss(P.ink);

  for (const p of entities) {
    if (!p.heroKey) continue;
    const entry = heroCache[p.heroKey];
    if (!entry || !entry.ready || !entry.model || !entry.mixer || !entry.scene) continue;

    if (p.glbSprite && !p.glbSprite.visible) {
      p.glbSprite.texture = entry.pixiTex;
      p.glbSprite.visible = true;
      p.fallbackBody.visible = false;
    }

    const targetRot = Math.atan2(p.facingX, p.facingY);
    let diff = targetRot - entry.rotY;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    entry.rotY += diff * Math.min(1, dt * 15);
    entry.model.rotation.y = entry.rotY;

    // Subtle dynamic turn-banking + stun wobble
    const targetBank = p.stunTimer > 0 ? Math.sin(performance.now() * 0.035) * 0.28 : Math.max(-0.22, Math.min(0.22, -diff * 0.35));
    entry.bankZ += (targetBank - entry.bankZ) * Math.min(1, dt * 12);
    entry.model.rotation.z = entry.bankZ;

    // Slide-tackle pitch + goal celebration hop
    const targetPitch = p.slideTimer > 0 ? -0.92 : 0;
    const hopY = pausedForGoal > 0 ? Math.abs(Math.sin(p.celebratePhase)) * 0.24 : 0;
    const targetModelY = p.slideTimer > 0 ? -0.26 : hopY;
    entry.model.rotation.x += (targetPitch - entry.model.rotation.x) * Math.min(1, dt * 18);
    entry.model.position.y += (targetModelY - entry.model.position.y) * Math.min(1, dt * 18);

    if (!running) {
      setHeroAnimState(entry, 'idle', 1.0);
    } else if (pausedForGoal > 0) {
      setHeroAnimState(entry, 'victory', 1.2);
    } else if (p.slideTimer > 0) {
      setHeroAnimState(entry, 'kick', 1.3);
    } else if (p.superAnim > 0) {
      setHeroAnimState(entry, 'super', 1.7);
    } else if (p.kickAnim > 0) {
      setHeroAnimState(entry, 'kick', 1.95);
    } else {
      const spd = Math.hypot(p.vx, p.vy);
      if (spd > 18) {
        setHeroAnimState(entry, 'run', Math.max(0.92, Math.min(2.1, spd / 205)));
      } else {
        setHeroAnimState(entry, 'idle', 1.0);
      }
    }

    entry.mixer.update(dt);
    sharedRenderer.render(entry.scene, sharedCamera);

    // Stamp crisp kitchen-war `P.ink` (#2b1430) cartoon outline around the live 3D hero!
    entry.silCtx.globalCompositeOperation = 'source-over';
    entry.silCtx.clearRect(0, 0, GLB_TEX_SIZE, GLB_TEX_SIZE);
    entry.silCtx.drawImage(sharedRenderer.domElement, 0, 0);
    entry.silCtx.globalCompositeOperation = 'source-in';
    entry.silCtx.fillStyle = inkStyle;
    entry.silCtx.fillRect(0, 0, GLB_TEX_SIZE, GLB_TEX_SIZE);

    entry.ctx2d.clearRect(0, 0, GLB_TEX_SIZE, GLB_TEX_SIZE);
    entry.ctx2d.drawImage(entry.silCanvas, -2, 0);
    entry.ctx2d.drawImage(entry.silCanvas, 2, 0);
    entry.ctx2d.drawImage(entry.silCanvas, 0, -2);
    entry.ctx2d.drawImage(entry.silCanvas, 0, 2);
    entry.ctx2d.drawImage(sharedRenderer.domElement, 0, 0);

    entry.pixiTex.baseTexture.update();
  }
}
