import * as PIXI from 'pixi.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { hexCss, P } from './palette';

export const KITCHEN_PROP_NAMES = [
  'pot',
  'pot-stew',
  'frying-pan',
  'pan',
  'rollingPin',
  'knife-block',
  'cutting-board',
  'steamer',
  'plate-dinner',
  'shaker-pepper',
  'barrel',
  'bowl-soup',
  'whisk',
  'pineapple',
  'orange',
  'lemon',
  'watermelon',
  'loaf',
  'cheese',
] as const;

export type KitchenPropName = (typeof KITCHEN_PROP_NAMES)[number];
export type KitchenBiomeId = 'clasica' | 'selva' | 'despensa';

interface BiomeLight {
  sky: number;
  ground: number;
  sunColor: number;
  sunIntensity: number;
  rimColor: number;
  rimIntensity: number;
}

/** Exact biome studio lighting ported from `kitchen-war/apps/game/src/render/arena3d.ts`. */
const BIOME_LIGHTS: Record<KitchenBiomeId, BiomeLight> = {
  clasica: {
    sky: 0xfff8ec,
    ground: 0x6f5578,
    sunColor: 0xfff4e0,
    sunIntensity: 2.35,
    rimColor: 0xd6f0ff,
    rimIntensity: 1.05,
  },
  selva: {
    sky: 0xfff9e6,
    ground: 0x4f6846,
    sunColor: 0xfff4d6,
    sunIntensity: 2.45,
    rimColor: 0xbef5d8,
    rimIntensity: 1.1,
  },
  despensa: {
    sky: 0xeaf8ff,
    ground: 0x52759c,
    sunColor: 0xf4fbff,
    sunIntensity: 2.5,
    rimColor: 0x8ce4ff,
    rimIntensity: 1.3,
  },
};

const propTextures = new Map<string, PIXI.Texture>();
const bakedArenaPieces = new Map<string, PIXI.Texture>();
const bakedFruits = new Map<string, PIXI.Texture>();

let assetsPromise: Promise<void> | null = null;
const readyCallbacks: Array<() => void> = [];
let assetsLoaded = false;

export function onKitchenAssetsReady(cb: () => void): void {
  if (assetsLoaded) cb();
  else readyCallbacks.push(cb);
}

export function getKitchenPropTexture(name: KitchenPropName, view: 'iso' | 'top' = 'iso'): PIXI.Texture | null {
  return propTextures.get(`${view}:${name}`) ?? null;
}

export function getBakedArenaPiece(biome: KitchenBiomeId, piece: string): PIXI.Texture | null {
  return bakedArenaPieces.get(`${biome}:${piece}`) ?? null;
}

export function getBakedFruitTexture(fruitName: string): PIXI.Texture | null {
  return bakedFruits.get(fruitName) ?? null;
}

/** Outlines a rendered transparent canvas with kitchen-war's signature `P.ink` (#2b1430) stroke. */
function stampOutlinedCanvas(srcCanvas: HTMLCanvasElement, size: number, outlinePx = 2): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d')!;

  if (outlinePx > 0) {
    const sil = document.createElement('canvas');
    sil.width = size;
    sil.height = size;
    const sctx = sil.getContext('2d')!;
    sctx.drawImage(srcCanvas, 0, 0, size, size);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = hexCss(P.ink);
    sctx.fillRect(0, 0, size, size);

    const offsets = [
      [-outlinePx, 0],
      [outlinePx, 0],
      [0, -outlinePx],
      [0, outlinePx],
      [-outlinePx * 0.7, -outlinePx * 0.7],
      [outlinePx * 0.7, -outlinePx * 0.7],
      [-outlinePx * 0.7, outlinePx * 0.7],
      [outlinePx * 0.7, outlinePx * 0.7],
    ];
    for (const [dx, dy] of offsets) {
      ctx.drawImage(sil, dx!, dy!);
    }
  }

  ctx.drawImage(srcCanvas, 0, 0, size, size);
  return out;
}

function loadGltf(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err),
    );
  });
}

function loadImageTexture(url: string): Promise<PIXI.Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(PIXI.Texture.from(img));
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

/**
 * Loads all 19 kitchen-war PNG props (`iso` & `top`) AND bakes 3D pieces from
 * `arena-clasica.glb`, `arena-selva.glb`, `arena-despensa.glb`, and `fruits.glb`
 * into GPU PixiJS textures using a temporary Three.js studio baker.
 */
export function preloadKitchenWarAssets(): Promise<void> {
  if (assetsPromise) return assetsPromise;

  assetsPromise = (async () => {
    // 1. Load PNG props from kitchen-war (`props/iso/*.png` and `props/top/*.png`)
    await Promise.all(
      KITCHEN_PROP_NAMES.flatMap((name) =>
        (['iso', 'top'] as const).map(async (view) => {
          try {
            const tex = await loadImageTexture(`/props/${view}/${name}.png`);
            propTextures.set(`${view}:${name}`, tex);
          } catch {
            // graceful fallback if missing
          }
        }),
      ),
    );

    // 2. Bake 3D PBR pieces from kitchen-war GLB arena kits & 3D fruits
    const size = 220;
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(size, size);
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const loader = new GLTFLoader();

    const bakeNamedChildren = (
      rootScene: THREE.Group,
      lightCfg: BiomeLight,
      onBaked: (name: string, tex: PIXI.Texture) => void,
    ) => {
      const scene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight(lightCfg.sky, lightCfg.ground, 1.35);
      const sun = new THREE.DirectionalLight(lightCfg.sunColor, lightCfg.sunIntensity);
      sun.position.set(2.8, 8.4, 5.2);
      const rim = new THREE.DirectionalLight(lightCfg.rimColor, lightCfg.rimIntensity);
      rim.position.set(-4.8, 4.2, -3.8);
      scene.add(hemi, sun, rim);

      const pieces = rootScene.children.filter((c) => !!c.name);
      for (const piece of pieces) {
        const clone = piece.clone(true);
        clone.position.set(0, 0, 0);
        clone.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(clone);
        if (box.isEmpty()) continue;
        const center = box.getCenter(new THREE.Vector3());
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const radius = Math.max(0.35, sphere.radius * 1.18);

        clone.position.set(-center.x, -box.min.y, -center.z);
        const pivot = new THREE.Group();
        pivot.add(clone);
        scene.add(pivot);

        // 2.5D top-front isometric-ish stadium camera matching Striker Office 5v5 pitch perspective
        const halfExtent = radius * 1.12;
        const cam = new THREE.OrthographicCamera(-halfExtent, halfExtent, halfExtent * 1.15, -halfExtent * 0.85, 0.1, 40);
        cam.position.set(2.4, 7.2, 6.4);
        cam.lookAt(0, radius * 0.36, 0);

        renderer.render(scene, cam);
        const isDecal = piece.name.startsWith('charco') || piece.name.startsWith('bache') || piece.name.startsWith('raiz');
        const stamped = stampOutlinedCanvas(renderer.domElement, size, isDecal ? 0 : 2.2);
        onBaked(piece.name, PIXI.Texture.from(stamped));

        scene.remove(pivot);
      }
    };

    const biomes: KitchenBiomeId[] = ['clasica', 'selva', 'despensa'];
    for (const biome of biomes) {
      try {
        const gltfRoot = await loadGltf(loader, `/models/arena-${biome}.glb`);
        bakeNamedChildren(gltfRoot, BIOME_LIGHTS[biome], (pieceName, tex) => {
          bakedArenaPieces.set(`${biome}:${pieceName}`, tex);
        });
      } catch (err) {
        console.warn(`Could not bake arena-${biome}.glb:`, err);
      }
    }

    try {
      const fruitsRoot = await loadGltf(loader, '/models/fruits.glb');
      bakeNamedChildren(fruitsRoot, BIOME_LIGHTS.clasica, (fruitName, tex) => {
        bakedFruits.set(fruitName, tex);
      });
    } catch (err) {
      console.warn('Could not bake fruits.glb:', err);
    }

    renderer.dispose();
    assetsLoaded = true;
    for (const cb of readyCallbacks) cb();
    readyCallbacks.length = 0;
  })();

  return assetsPromise;
}
