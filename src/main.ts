import '@fontsource/lilita-one';
import './style.css';
import * as PIXI from 'pixi.js';
import { sound } from './audio/soundEngine';
import {
  getHeroTexture,
  initHeroGLBBridge,
  isHeroReady,
  updateAndRenderGLBHeroes,
  type HeroKey,
  type HeroRenderEntity,
} from './render/heroBridge';
import {
  getBakedFruitTexture,
  getKitchenPropTexture,
  onKitchenAssetsReady,
  preloadKitchenWarAssets,
} from './render/kitchenAssets';
import { P } from './render/palette';
import {
  buildBiomeWeather,
  buildKitchenSkyBackdrop,
  buildPitchTexture,
  FIELD_H,
  FIELD_W,
  GOAL_D,
  GOAL_H,
  HALF_H,
  HALF_W,
  MAP_THEMES,
  populateKitchenApronProps,
  updateAndDrawGoalNets,
  type GoalNetState,
  type HoverDrone,
  type MapThemeId,
  type WeatherParticle,
} from './render/stadiumView';

const MATCH_DURATION = 90;
const MAP_ORDER: MapThemeId[] = ['clasica', 'selva', 'despensa', 'cyberpunk'];

type StatKey = 'vel' | 'tir' | 'pas' | 'fis';
type RoleId = 'POR' | 'DEF' | 'MED' | 'DEL';

interface RosterMember {
  id: number;
  name: string;
  pos: RoleId;
  num: number;
  vel: number;
  tir: number;
  pas: number;
  fis: number;
  stamina: number;
  starter: boolean;
  skin: number;
  hair: number;
  hero: HeroKey | null;
}

interface LeagueTeam {
  id: string;
  name: string;
  color: number;
  accent: number;
  pj: number;
  g: number;
  e: number;
  p: number;
  gf: number;
  gc: number;
  pts: number;
}

interface PlayerVisual {
  root: PIXI.Container;
  shadow: PIXI.Graphics;
  ring: PIXI.Graphics;
  aimArrow: PIXI.Graphics;
  body: PIXI.Container;
  glbSprite: PIXI.Sprite | null;
  heroAura: PIXI.Graphics | null;
  leftFoot: PIXI.Graphics;
  rightFoot: PIXI.Graphics;
  leftArm: PIXI.Graphics;
  rightArm: PIXI.Graphics;
  eyes: PIXI.Graphics;
  dizzyGroup: PIXI.Container;
  shield: PIXI.Graphics;
  ice: PIXI.Graphics;
}

interface MatchPlayer {
  team: 'home' | 'away';
  slotIdx: number;
  rosterRef: RosterMember;
  role: RoleId;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingX: number;
  facingY: number;
  animPhase: number;
  celebratePhase: number;
  stepDustAcc: number;
  squashX: number;
  squashY: number;
  kickAnim: number;
  superAnim: number;
  slideTimer: number;
  slideCooldown: number;
  slideDirX: number;
  slideDirY: number;
  slideTrailAcc: number;
  diveAnim: number;
  diveDir: number;
  stunTimer: number;
  stealCooldown: number;
  vis: PlayerVisual;
}

interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  owner: MatchPlayer | null;
  squash: number;
  squashAngle: number;
  spinAngle: number;
  root: PIXI.Container;
  spinGroup: PIXI.Container;
  ballG: PIXI.Graphics;
  flameAura: PIXI.Graphics;
  shadow: PIXI.Graphics;
  airReticle: PIXI.Graphics;
}

interface FieldItem {
  type: 'coffee' | 'shield' | 'bomb' | 'ice';
  label: string;
  color: number;
  x: number;
  y: number;
  cont: PIXI.Container;
  glow: PIXI.Graphics;
  iconWrap: PIXI.Container;
  life: number;
  bobPhase: number;
}

interface FxParticle {
  g: PIXI.DisplayObject & { x: number; y: number; alpha: number; rotation: number; scale: PIXI.ObservablePoint };
  vx: number;
  vy: number;
  gravity: number;
  spin: number;
  life: number;
  maxLife: number;
  isRing?: boolean;
  ringStartScale?: number;
  ringEndScale?: number;
  isPopup?: boolean;
}

// ==========================================================
// 1. GAME STATE (SQUAD, TRAINING, LEAGUE & KITCHEN-WAR MAP)
// ==========================================================
const state = {
  pe: 150,
  round: 1,
  mapTheme: 'clasica' as MapThemeId,
  roster: [
    { id: 1, name: 'Nico "Muro"', pos: 'POR', num: 1, vel: 68, tir: 58, pas: 70, fis: 82, stamina: 100, starter: true, skin: 0xf1c27d, hair: 0x2b1430, hero: null },
    { id: 2, name: 'Mateo "Tank"', pos: 'DEF', num: 4, vel: 72, tir: 66, pas: 74, fis: 86, stamina: 100, starter: true, skin: 0xd99b66, hair: 0x2b1430, hero: null },
    { id: 3, name: 'Sakumi', pos: 'MED', num: 8, vel: 86, tir: 80, pas: 90, fis: 74, stamina: 100, starter: true, skin: 0xf8d4b4, hair: 0xf472b6, hero: 'sakumi' },
    { id: 4, name: 'Naluffy', pos: 'DEL', num: 10, vel: 90, tir: 92, pas: 84, fis: 80, stamina: 100, starter: true, skin: 0xf1c27d, hair: 0xfacc15, hero: 'naluffy' },
    { id: 5, name: 'Zorosuke', pos: 'MED', num: 9, vel: 88, tir: 89, pas: 82, fis: 86, stamina: 100, starter: true, skin: 0xe6be9a, hair: 0x22c55e, hero: 'zorosuke' },
    { id: 6, name: 'Cami "Pulse"', pos: 'DEL', num: 11, vel: 88, tir: 78, pas: 72, fis: 66, stamina: 100, starter: false, skin: 0xf1c27d, hair: 0x4a2c17, hero: null },
    { id: 7, name: 'Rafa "Titan"', pos: 'DEF', num: 5, vel: 70, tir: 64, pas: 72, fis: 88, stamina: 100, starter: false, skin: 0x8d5524, hair: 0x1e1122, hero: null },
  ] as RosterMember[],
  league: [
    { id: 'home', name: 'DEV STRIKERS', color: P.tealDark, accent: P.tealLight, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 },
    { id: 'qa', name: 'QA UNITED', color: P.red, accent: P.orangeLight, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 },
    { id: 'ux', name: 'UX PIXEL FC', color: P.purple, accent: P.pink, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 },
    { id: 'ops', name: 'DEVOPS CLOUD', color: 0x4d8b55, accent: P.greenLight, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 },
    { id: 'pm', name: 'AGILE SPRINT', color: P.orangeDark, accent: P.creamLight, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 },
    { id: 'data', name: 'DATA TITANS', color: 0xc73846, accent: P.pink, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0 },
  ] as LeagueTeam[],
  currentOpponentIdx: 1,
};

// ==========================================================
// 2. ENGINE STATE
// ==========================================================
let app: PIXI.Application | null = null;
let world: PIXI.Container | null = null;
let skyLayer: PIXI.Container | null = null;
let pitchLayer: PIXI.Container | null = null;
let apronDecorLayer: PIXI.Container | null = null;
let shadowLayer: PIXI.Container | null = null;
let entityLayer: PIXI.Container | null = null;
let fxLayer: PIXI.Container | null = null;
let weatherLayer: PIXI.Container | null = null;
let isPixiReady = false;

let weatherParticles: WeatherParticle[] = [];
let drones: HoverDrone[] = [];
let apronDisplayObjects: PIXI.DisplayObject[] = [];

const goalNets: GoalNetState = {
  leftBulge: 0,
  leftVel: 0,
  leftHitY: 0,
  rightBulge: 0,
  rightVel: 0,
  rightHitY: 0,
  netGraphics: null,
  topOverlayGraphics: null,
};

let camX = 0;
let camY = 0;
let cameraShake = 0;
let cameraZoomPunch = 0;

const game = {
  running: false,
  pausedForGoal: 0,
  lastGoalScoringTeam: 'home' as 'home' | 'away',
  timeLeft: MATCH_DURATION,
  homeScore: 0,
  awayScore: 0,
  superMeter: 0,
  controlledIdx: 3,
  ball: null as BallState | null,
  players: [] as MatchPlayer[],
  items: [] as FieldItem[],
  itemSpawnTimer: 4.5,
  particles: [] as FxParticle[],
  trailTimer: 0,
  freezeAwayTimer: 0,
  homeBuff: { type: null as 'coffee' | 'shield' | null, timer: 0 },
  chargingShot: false,
  chargeValue: 0,
  curveForce: 0,
  thunderBall: false,
  ballOnFire: false,
  ballTrailColor: 0xff6b00,
};

const input = {
  keys: {} as Record<string, boolean>,
  joyX: 0,
  joyY: 0,
  turbo: false,
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ==========================================================
// 3. UI TABS, ROSTER, LIVE BENCH & LEAGUE
// ==========================================================
function updateHeaderStats(): void {
  $('header-pe').textContent = String(state.pe);
  $('team-pe-display').textContent = String(state.pe);
  const myTeam = state.league.find((t) => t.id === 'home');
  $('header-pts').textContent = String(myTeam ? myTeam.pts : 0);
}

function renderRoster(): void {
  const grid = $('roster-grid');
  grid.innerHTML = '';

  state.roster.forEach((p) => {
    const card = document.createElement('div');
    card.className = `rounded-2xl p-4 kw-card space-y-3 ${p.starter ? 'border-[#fec163]' : 'opacity-90 border-[#ffd58b]/40'}`;
    const stats: Array<{ key: StatKey; label: string; color: string }> = [
      { key: 'vel', label: 'VEL', color: 'bg-[#9fd8cb]' },
      { key: 'tir', label: 'TIR', color: 'bg-[#fa9551]' },
      { key: 'pas', label: 'PAS', color: 'bg-[#c2d368]' },
      { key: 'fis', label: 'FIS', color: 'bg-[#fec163]' },
    ];

    const statRows = stats
      .map(
        (s) => `
      <div class="flex items-center gap-2 text-xs">
        <span class="w-8 font-black text-[#ffd58b]/80">${s.label}</span>
        <div class="flex-1 h-2.5 bg-[#1c0c20] rounded-full overflow-hidden border border-[#ffd58b]/40">
          <div class="h-full ${s.color}" style="width:${p[s.key]}%"></div>
        </div>
        <span class="w-7 text-right font-black text-[#ffedc9]">${p[s.key]}</span>
        <button data-train="${p.id}:${s.key}" class="px-2 py-0.5 rounded-lg bg-[#fec163] hover:brightness-105 text-[#2b1430] font-black text-[11px] kw-pill disabled:opacity-35" ${
          state.pe < 20 || p[s.key] >= 99 ? 'disabled' : ''
        }>+2 (20)</button>
      </div>
    `,
      )
      .join('');

    card.innerHTML = `
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="w-8 h-8 rounded-lg bg-[#fec163] text-[#2b1430] kw-pill flex items-center justify-center font-black text-xs">#${p.num}</span>
          <div>
            <div class="font-kitchen text-[#ffedc9] text-base tracking-wide">${p.name} ${p.hero ? '⭐' : ''}</div>
            <div class="text-[11px] font-bold text-[#ffd58b]/75">${p.pos} • ${
              p.starter ? '<span class="text-[#9fd8cb]">Titular</span>' : '<span class="text-[#ff8a7a]">Banca</span>'
            }</div>
          </div>
        </div>
        <button data-swap="${p.id}" class="px-2.5 py-1 rounded-lg bg-[#1c0c20] hover:bg-[#4a2252] border-2 border-[#ffd58b]/60 text-[11px] font-black text-[#ffedc9]">
          ${p.starter ? 'A Banca' : 'A Titular'}
        </button>
      </div>
      <div class="space-y-1.5">${statRows}</div>
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-train]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const attr = btn.getAttribute('data-train');
      if (!attr) return;
      const [idStr, statKey] = attr.split(':') as [string, StatKey];
      const player = state.roster.find((x) => x.id === Number(idStr));
      if (player && state.pe >= 20 && player[statKey] < 99) {
        state.pe -= 20;
        player[statKey] = Math.min(99, player[statKey] + 2);
        sound.playUpgrade();
        updateHeaderStats();
        renderRoster();
        renderLiveBench();
      }
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-swap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleStarter(Number(btn.getAttribute('data-swap')));
    });
  });
}

function toggleStarter(playerId: number): void {
  const target = state.roster.find((p) => p.id === playerId);
  if (!target) return;

  if (target.starter) {
    const sub = state.roster.find((p) => !p.starter);
    if (!sub) return;
    target.starter = false;
    sub.starter = true;
    sub.stamina = Math.min(100, sub.stamina + 25);
    sound.playSub();
  } else {
    const starters = state.roster.filter((p) => p.starter && p.pos !== 'POR');
    starters.sort((a, b) => a.stamina - b.stamina);
    if (starters.length > 0) {
      starters[0]!.starter = false;
      target.starter = true;
      target.stamina = 100;
      sound.playSub();
      showToast(`🔄 CAMBIO: Entra ${target.name}`, 'cyan', 1500);
    }
  }
  syncTeamToPixi();
  renderRoster();
  renderLiveBench();
}

function renderLiveBench(): void {
  const strip = $('live-bench-strip');
  strip.innerHTML = '';
  state.roster.forEach((p) => {
    const btn = document.createElement('button');
    btn.className = `text-left p-2 rounded-xl border-2 transition text-[11px] ${
      p.starter
        ? 'bg-[#1c0c20] border-[#9fd8cb]/70 hover:border-[#fec163]'
        : 'bg-[#3b1c40] border-[#fa9551]/70 hover:bg-[#4a2252]'
    }`;
    const stamColor = p.stamina > 55 ? 'bg-[#9fd8cb]' : p.stamina > 25 ? 'bg-[#fec163]' : 'bg-[#f55653]';
    btn.innerHTML = `
      <div class="flex items-center justify-between font-black">
        <span class="truncate text-[#ffedc9]">#${p.num} ${p.name.split(' ')[0]}</span>
        <span class="${p.starter ? 'text-[#9fd8cb]' : 'text-[#fec163]'}">${p.pos}</span>
      </div>
      <div class="mt-1 h-1.5 w-full bg-black/50 rounded-full overflow-hidden">
        <div class="h-full ${stamColor}" style="width:${Math.round(p.stamina)}%"></div>
      </div>
      <div class="mt-1 text-[10px] ${p.starter ? 'text-[#ffd58b]/75' : 'text-[#fec163] font-black'}">
        ${p.starter ? (p.hero ? '⭐ Héroe • Tocar' : 'En cancha • Tocar') : '↑ Tocar para entrar'}
      </div>
    `;
    btn.addEventListener('click', () => {
      if (!p.starter) {
        toggleStarter(p.id);
      } else if (game.running) {
        const foundIdx = game.players.findIndex((pl) => pl.team === 'home' && pl.rosterRef.id === p.id);
        if (foundIdx >= 0) {
          game.controlledIdx = foundIdx;
          sound.playSwitch();
          updateControlledHUD();
          showToast(`🎮 CONTROLANDO A ${p.name}`, 'cyan', 900);
        }
      }
    });
    strip.appendChild(btn);
  });
}

function renderLeague(): void {
  $('league-round').textContent = String(state.round);
  const tbody = $('league-table-body');
  const sorted = [...state.league].sort((a, b) => b.pts - a.pts || b.gf - b.gc - (a.gf - a.gc) || b.gf - a.gf);
  tbody.innerHTML = sorted
    .map(
      (t, idx) => `
    <tr class="${t.id === 'home' ? 'bg-[#fec163]/15 font-black' : ''}">
      <td class="py-2 px-2 font-black ${idx === 0 ? 'text-[#fec163]' : 'text-[#ffd58b]/70'}">${idx + 1}</td>
      <td class="py-2 px-2 text-[#ffedc9]">${t.name} ${t.id === 'home' ? '<span class="text-[10px] text-[#9fd8cb]">(TÚ)</span>' : ''}</td>
      <td class="py-2 px-2 text-center text-[#ffedc9]/80">${t.pj}</td>
      <td class="py-2 px-2 text-center text-[#c2d368]">${t.g}</td>
      <td class="py-2 px-2 text-center text-[#ffd58b]/70">${t.e}</td>
      <td class="py-2 px-2 text-center text-[#ff8a7a]">${t.p}</td>
      <td class="py-2 px-2 text-center text-[#ffedc9]/85">${t.gf - t.gc}</td>
      <td class="py-2 px-2 text-right font-black text-[#fec163]">${t.pts}</td>
    </tr>
  `,
    )
    .join('');
}

function applyResult(t1: LeagueTeam, t2: LeagueTeam, g1: number, g2: number): void {
  t1.pj++;
  t2.pj++;
  t1.gf += g1;
  t1.gc += g2;
  t2.gf += g2;
  t2.gc += g1;
  if (g1 > g2) {
    t1.g++;
    t1.pts += 3;
    t2.p++;
  } else if (g2 > g1) {
    t2.g++;
    t2.pts += 3;
    t1.p++;
  } else {
    t1.e++;
    t2.e++;
    t1.pts += 1;
    t2.pts += 1;
  }
}

function recordLeagueMatch(homeGoals: number, awayGoals: number): void {
  const home = state.league[0]!;
  const away = state.league[state.currentOpponentIdx]!;
  applyResult(home, away, homeGoals, awayGoals);

  const others = state.league.filter((_, idx) => idx !== 0 && idx !== state.currentOpponentIdx);
  for (let i = 0; i < others.length; i += 2) {
    if (others[i + 1]) {
      applyResult(others[i]!, others[i + 1]!, Math.floor(Math.random() * 5), Math.floor(Math.random() * 5));
    }
  }
  state.round += 1;
  state.currentOpponentIdx = 1 + ((state.round - 1) % (state.league.length - 1));
  renderLeague();
  updateHeaderStats();
}

function switchTab(tabName: string): void {
  sound.playUiClick();
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tab') === tabName);
  });
  ['arena', 'team', 'league'].forEach((id) => {
    $('tab-' + id).classList.toggle('hidden', id !== tabName);
  });
  if (tabName === 'arena') resizePixi();
  if (tabName === 'team') renderRoster();
  if (tabName === 'league') renderLeague();
}

// ==========================================================
// 4. NON-BLOCKING TOP TOAST
// ==========================================================
let toastTimeout: number | null = null;

function showToast(text: string, tone: 'amber' | 'fire' | 'cyan' | 'pink' | 'green' = 'amber', ms = 1400): void {
  const wrap = $('event-toast');
  const el = $('event-toast-text');
  const styles: Record<string, string> = {
    amber: 'border-[#fec163] text-[#fec163]',
    fire: 'border-[#f55653] text-[#fec163] bg-[#3d1218]/95',
    cyan: 'border-[#9fd8cb] text-[#9fd8cb]',
    pink: 'border-[#ff8a7a] text-[#ff8a7a]',
    green: 'border-[#c2d368] text-[#c2d368]',
  };
  el.className = `px-4 py-1.5 rounded-full bg-[#2b1430]/95 backdrop-blur border-2 text-xs sm:text-base font-kitchen tracking-wider whitespace-nowrap uppercase shadow-[0_4px_0_#190a1d] ${
    styles[tone] || styles.amber
  }`;
  el.textContent = text;
  wrap.classList.remove('hidden');
  if (toastTimeout) window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => wrap.classList.add('hidden'), ms);
}

// ==========================================================
// 5. KITCHEN-WAR ARENA & CHARACTER VISUALS
// ==========================================================
function rebuildStadiumPixi(): void {
  if (!app || !skyLayer || !pitchLayer || !apronDecorLayer || !entityLayer || !weatherLayer) return;

  skyLayer.removeChildren();
  pitchLayer.removeChildren();
  apronDecorLayer.removeChildren();
  weatherLayer.removeChildren();
  for (const obj of apronDisplayObjects) {
    if (obj.parent) obj.parent.removeChild(obj);
  }
  apronDisplayObjects = [];
  weatherParticles = [];
  drones = [];

  const theme = state.mapTheme;
  const meta = MAP_THEMES[theme];

  document.body.classList.remove('theme-selva', 'theme-despensa', 'theme-cyberpunk');
  if (theme !== 'clasica') {
    document.body.classList.add(`theme-${theme}`);
  }

  $('hud-map-badge').textContent = meta.badge;
  $('btn-quick-map').textContent = meta.shortBtn;
  ($('map-select') as HTMLSelectElement).value = theme;

  document.querySelectorAll<HTMLButtonElement>('.map-pick-btn').forEach((btn) => {
    const active = btn.getAttribute('data-pick-map') === theme;
    btn.className = active
      ? 'map-pick-btn py-2 px-2 rounded-xl border-2 border-[#fec163] bg-[#fec163]/25 text-[#ffedc9] font-black text-xs transition scale-105'
      : 'map-pick-btn py-2 px-2 rounded-xl border-2 border-[#ffd58b]/30 bg-[#1c0c20]/80 text-[#ffedc9]/80 font-black text-xs transition hover:border-[#fec163]';
  });

  app.renderer.background.color = meta.bgColor;

  // 1. Kitchen-War Floating Sky Clouds & Crumbs Backdrop
  skyLayer.addChild(buildKitchenSkyBackdrop(theme));

  // 2. Tactile Diorama Board & Pitch Tiles
  const pitchSprite = new PIXI.Sprite(buildPitchTexture(theme));
  pitchSprite.anchor.set(0.5);
  pitchLayer.addChild(pitchSprite);

  // 3. Deformable 2.5D Goal Nets & Tactile Goalposts
  const netG = new PIXI.Graphics();
  pitchLayer.addChild(netG);
  goalNets.netGraphics = netG;

  if (goalNets.topOverlayGraphics && goalNets.topOverlayGraphics.parent) {
    goalNets.topOverlayGraphics.parent.removeChild(goalNets.topOverlayGraphics);
  }
  const topGoalG = new PIXI.Graphics();
  topGoalG.zIndex = HALF_H + 50;
  entityLayer.addChild(topGoalG);
  goalNets.topOverlayGraphics = topGoalG;
  updateAndDrawGoalNets(0, theme, goalNets);

  // 4. Real Kitchen-War 3D Baked Arena Landmarks & PNG Kitchenware Props around Apron!
  apronDisplayObjects = populateKitchenApronProps(theme, apronDecorLayer, entityLayer);

  // 5. Ambient Biome Weather (Leaves in Selva, Frost in Cámara Fría, Steam in Cocina, Rain/Drones in Cyber)
  const built = buildBiomeWeather(theme, weatherLayer);
  weatherParticles = built.particles;
  drones = built.drones;
}

/**
 * Builds an articulated 2.5D Kitchen-War stylized player (with thick `P.ink` cartoon outlines,
 * swinging arms, striding cleats, orbiting dizzy stars, directional aim ring, and live 3D GLB hero sprite!).
 */
function createPixiPlayerVisual(
  rosterItem: RosterMember,
  primaryHex: number,
  accentHex: number,
  isHome: boolean,
  isGK: boolean,
): PlayerVisual {
  const root = new PIXI.Container();

  // Soft ink ground shadow
  const shadow = new PIXI.Graphics();
  shadow.beginFill(P.ink, 0.36);
  shadow.drawEllipse(0, 9, 21, 10.5);
  shadow.endFill();
  root.addChild(shadow);

  // Controlled Selection Ring + Directional Aim Arrow
  const ring = new PIXI.Graphics();
  ring.lineStyle(3.5, isHome ? P.orangeLight : P.redLight, 0.96);
  ring.drawEllipse(0, 8, 26, 13.5);
  ring.visible = false;
  root.addChild(ring);

  const aimArrow = new PIXI.Graphics();
  aimArrow.lineStyle(2.2, P.ink, 0.9);
  aimArrow.beginFill(P.orangeLight, 0.95);
  aimArrow.drawPolygon([32, 0, 23, -6, 23, 6]);
  aimArrow.endFill();
  aimArrow.position.set(0, 8);
  aimArrow.visible = false;
  root.addChild(aimArrow);

  const body = new PIXI.Container();
  root.addChild(body);

  // Cleats / Feet with `P.ink` outline
  const makeFoot = () => {
    const f = new PIXI.Graphics();
    f.lineStyle(2.2, P.ink, 0.95);
    f.beginFill(accentHex);
    f.drawRoundedRect(-5.5, -4, 11, 8.5, 4);
    f.endFill();
    return f;
  };
  const leftFoot = makeFoot();
  leftFoot.position.set(-7, 5);
  const rightFoot = makeFoot();
  rightFoot.position.set(7, 5);
  body.addChild(leftFoot, rightFoot);

  // Hero-specific jersey colors
  let jCol = primaryHex;
  let trimCol = accentHex;
  if (rosterItem.hero === 'naluffy') {
    jCol = 0xea580c;
    trimCol = 0xfacc15;
  } else if (rosterItem.hero === 'sakumi') {
    jCol = 0xdb2777;
    trimCol = 0xf9a8d4;
  } else if (rosterItem.hero === 'zorosuke') {
    jCol = 0x15803d;
    trimCol = 0x4ade80;
  }

  // Shorts & Jersey Torso with chunky Kitchen-War `P.ink` stroke
  const torso = new PIXI.Graphics();
  torso.lineStyle(2.4, P.ink, 0.95);
  torso.beginFill(P.ink);
  torso.drawRoundedRect(-12, -10, 24, 12, 4);
  torso.endFill();

  torso.lineStyle(2.5, P.ink, 0.95);
  torso.beginFill(jCol);
  torso.drawRoundedRect(-14, -30, 28, 22, 6.5);
  torso.endFill();

  // Collar trim
  torso.lineStyle(0);
  torso.beginFill(trimCol, 0.9);
  torso.drawRoundedRect(-8, -30, 16, 4, 2);
  torso.endFill();
  body.addChild(torso);

  // Articulated Left & Right Swinging Arms!
  const makeArm = () => {
    const arm = new PIXI.Graphics();
    arm.lineStyle(2.2, P.ink, 0.95);
    arm.beginFill(jCol);
    arm.drawRoundedRect(-3.8, -2, 7.6, 10, 3.5);
    arm.endFill();

    arm.lineStyle(2.2, P.ink, 0.95);
    arm.beginFill(isGK ? P.orangeLight : rosterItem.skin || 0xedb98a);
    arm.drawCircle(0, 10, isGK ? 5.6 : 4.4);
    arm.endFill();
    return arm;
  };
  const leftArm = makeArm();
  leftArm.position.set(-16, -26);
  const rightArm = makeArm();
  rightArm.position.set(16, -26);
  body.addChild(leftArm, rightArm);

  // Jersey Number in Lilita One
  const numTxt = new PIXI.Text(String(rosterItem.num || 10), {
    fontFamily: '"Lilita One", system-ui, sans-serif',
    fontSize: 13,
    fill: P.creamLight,
    stroke: P.ink,
    strokeThickness: 3.5,
  });
  numTxt.anchor.set(0.5);
  numTxt.position.set(0, -19);
  body.addChild(numTxt);

  // Head + Hair (careful to `moveTo` before `arc` in PixiJS v7!)
  const head = new PIXI.Graphics();
  head.lineStyle(2.4, P.ink, 0.95);
  head.beginFill(rosterItem.skin || 0xedb98a);
  head.drawCircle(0, -39, 12.2);
  head.endFill();

  const hairCol = rosterItem.hair || P.ink;
  head.lineStyle(2, P.ink, 0.9);
  head.beginFill(hairCol);
  if (rosterItem.hero === 'naluffy') {
    head.drawPolygon([-12, -41, -15, -51, -6, -47, 0, -56, 6, -47, 15, -51, 12, -41]);
    head.endFill();
    head.lineStyle(1.5, P.ink, 0.9);
    head.beginFill(P.red);
    head.drawRect(-12, -44, 24, 3.5);
    head.endFill();
  } else if (rosterItem.hero === 'sakumi') {
    head.moveTo(-12.5, -40);
    head.arc(0, -40, 12.5, Math.PI, 0);
    head.closePath();
    head.endFill();
    head.beginFill(hairCol);
    head.drawRoundedRect(-13, -42, 6, 12, 3);
    head.drawRoundedRect(7, -42, 6, 12, 3);
    head.endFill();
  } else if (rosterItem.hero === 'zorosuke') {
    head.drawPolygon([-12, -41, -13, -52, -4, -49, 2, -55, 8, -49, 14, -51, 12, -41]);
    head.endFill();
  } else {
    head.moveTo(-12.2, -40);
    head.arc(0, -40, 12.2, Math.PI, 0);
    head.closePath();
    head.endFill();
    if (isHome) {
      head.lineStyle(1.5, P.ink, 0.9);
      head.beginFill(accentHex);
      head.drawRect(-12, -44, 24, 3.2);
      head.endFill();
    }
  }

  // Expressive Eyes with white catchlights
  const eyes = new PIXI.Graphics();
  eyes.beginFill(P.ink);
  eyes.drawCircle(-4.2, -37, 2.0);
  eyes.drawCircle(4.2, -37, 2.0);
  eyes.endFill();
  eyes.beginFill(0xffffff);
  eyes.drawCircle(-4.7, -37.6, 0.8);
  eyes.drawCircle(3.7, -37.6, 0.8);
  eyes.endFill();
  body.addChild(head, eyes);

  // Live 3D GLB Hero Sprite + Pulsing Hero Floor Aura
  let glbSprite: PIXI.Sprite | null = null;
  let heroAura: PIXI.Graphics | null = null;
  if (rosterItem.hero) {
    heroAura = new PIXI.Graphics();
    heroAura.beginFill(trimCol, 0.25);
    heroAura.drawEllipse(0, 8, 25, 12.5);
    heroAura.endFill();
    heroAura.blendMode = PIXI.BLEND_MODES.ADD;
    root.addChildAt(heroAura, 1);

    const tex = getHeroTexture(rosterItem.hero);
    glbSprite = new PIXI.Sprite(tex ?? PIXI.Texture.EMPTY);
    glbSprite.anchor.set(0.5, 0.87);
    glbSprite.width = 124;
    glbSprite.height = 124;
    glbSprite.position.set(0, 12);
    glbSprite.visible = isHeroReady(rosterItem.hero);
    if (glbSprite.visible) body.visible = false;
    root.addChild(glbSprite);

    const tag = new PIXI.Text('★ ' + rosterItem.name.toUpperCase(), {
      fontFamily: '"Lilita One", system-ui, sans-serif',
      fontSize: 11.5,
      fill: trimCol,
      stroke: P.ink,
      strokeThickness: 4,
    });
    tag.anchor.set(0.5);
    tag.position.set(0, -94);
    root.addChild(tag);
  }

  // Orbiting Dizzy Stars when Stunned!
  const dizzyGroup = new PIXI.Container();
  dizzyGroup.position.set(0, -64);
  dizzyGroup.visible = false;
  for (let k = 0; k < 3; k++) {
    const st = new PIXI.Text('★', {
      fontFamily: '"Lilita One", sans-serif',
      fontSize: 13,
      fill: P.orangeLight,
      stroke: P.ink,
      strokeThickness: 3,
    });
    st.anchor.set(0.5);
    dizzyGroup.addChild(st);
  }
  root.addChild(dizzyGroup);

  // Shield Aura
  const shield = new PIXI.Graphics();
  shield.lineStyle(3, P.tealLight, 0.95);
  shield.beginFill(P.tealLight, 0.18);
  shield.drawCircle(0, -24, 31);
  shield.endFill();
  shield.blendMode = PIXI.BLEND_MODES.ADD;
  shield.visible = false;
  root.addChild(shield);

  // Cámara Fría Ice Freeze Block
  const ice = new PIXI.Graphics();
  ice.lineStyle(3, P.ink, 0.9);
  ice.beginFill(0x7dd3fc, 0.45);
  ice.drawRoundedRect(-21, -55, 42, 65, 9);
  ice.endFill();
  ice.lineStyle(2, 0xffffff, 0.75);
  ice.moveTo(-12, -45);
  ice.lineTo(-4, -28);
  ice.moveTo(6, -42);
  ice.lineTo(13, -20);
  ice.visible = false;
  root.addChild(ice);

  entityLayer!.addChild(root);
  return {
    root,
    shadow,
    ring,
    aimArrow,
    body,
    glbSprite,
    heroAura,
    leftFoot,
    rightFoot,
    leftArm,
    rightArm,
    eyes,
    dizzyGroup,
    shield,
    ice,
  };
}

function createPixiBall(): void {
  const shadow = new PIXI.Graphics();
  shadow.beginFill(P.ink, 0.38);
  shadow.drawEllipse(0, 0, 12.5, 6.5);
  shadow.endFill();
  shadowLayer!.addChild(shadow);

  const airReticle = new PIXI.Graphics();
  airReticle.lineStyle(2, P.orangeLight, 0.65);
  airReticle.drawEllipse(0, 0, 15, 7.5);
  airReticle.visible = false;
  shadowLayer!.addChild(airReticle);

  const root = new PIXI.Container();

  const flameAura = new PIXI.Graphics();
  flameAura.beginFill(0xff6b00, 0.58);
  flameAura.drawCircle(0, 0, 23);
  flameAura.beginFill(0xffea00, 0.68);
  flameAura.drawCircle(0, 0, 15);
  flameAura.endFill();
  flameAura.blendMode = PIXI.BLEND_MODES.ADD;
  flameAura.visible = false;
  root.addChild(flameAura);

  // Spin container inside squash-and-stretch root!
  const spinGroup = new PIXI.Container();
  root.addChild(spinGroup);

  const ballG = new PIXI.Graphics();
  ballG.lineStyle(2.6, P.ink, 0.96);
  ballG.beginFill(P.creamLight);
  ballG.drawCircle(0, 0, 11.5);
  ballG.endFill();

  // Warm Kitchen-War pentagon panels (`P.ink` & `P.orangeDark` stitch accents)
  ballG.lineStyle(0);
  ballG.beginFill(P.ink);
  ballG.drawCircle(0, 0, 3.8);
  ballG.drawCircle(6.2, -5, 2.5);
  ballG.drawCircle(-6.2, -4.2, 2.5);
  ballG.drawCircle(5.2, 6.2, 2.5);
  ballG.drawCircle(-5.2, 6.2, 2.5);
  ballG.endFill();

  // Glossy specular highlight
  ballG.beginFill(0xffffff, 0.7);
  ballG.drawCircle(-3.8, -4.2, 2.4);
  ballG.endFill();
  spinGroup.addChild(ballG);

  entityLayer!.addChild(root);

  game.ball = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    owner: null,
    squash: 0,
    squashAngle: 0,
    spinAngle: 0,
    root,
    spinGroup,
    ballG,
    flameAura,
    shadow,
    airReticle,
  };
}

const HOME_SLOTS: Array<{ role: RoleId; x: number; y: number }> = [
  { role: 'POR', x: -505, y: 0 },
  { role: 'DEF', x: -315, y: -135 },
  { role: 'MED', x: -165, y: 145 },
  { role: 'DEL', x: -65, y: 0 },
  { role: 'MED', x: -145, y: -145 },
];

const AWAY_SLOTS: Array<{ role: RoleId; x: number; y: number }> = [
  { role: 'POR', x: 505, y: 0 },
  { role: 'DEF', x: 315, y: 135 },
  { role: 'MED', x: 165, y: -145 },
  { role: 'DEL', x: 65, y: 0 },
  { role: 'MED', x: 145, y: 145 },
];

function createPlayers(): void {
  game.players.forEach((p) => {
    if (p.vis.root.parent) p.vis.root.parent.removeChild(p.vis.root);
  });
  game.players = [];

  const oppTeam = state.league[state.currentOpponentIdx] || state.league[1]!;
  const starters = state.roster.filter((r) => r.starter).slice(0, 5);
  const awaySkins = [0xf1c27d, 0xc68642, 0xedb98a, 0x8d5524, 0xd99b66];

  HOME_SLOTS.forEach((slot, i) => {
    const r = starters[i] || state.roster[i]!;
    const isGK = i === 0;
    const primary = isGK ? P.orange : P.tealDark;
    const accent = isGK ? P.creamLight : P.tealLight;
    const vis = createPixiPlayerVisual(r, primary, accent, true, isGK);
    vis.root.position.set(slot.x, slot.y);
    game.players.push({
      team: 'home',
      slotIdx: i,
      rosterRef: r,
      role: slot.role,
      homeX: slot.x,
      homeY: slot.y,
      x: slot.x,
      y: slot.y,
      vx: 0,
      vy: 0,
      facingX: 1,
      facingY: 0,
      animPhase: Math.random() * 6,
      celebratePhase: Math.random() * 3,
      stepDustAcc: 0,
      squashX: 1,
      squashY: 1,
      kickAnim: 0,
      superAnim: 0,
      slideTimer: 0,
      slideCooldown: 0,
      slideDirX: 1,
      slideDirY: 0,
      slideTrailAcc: 0,
      diveAnim: 0,
      diveDir: 1,
      stunTimer: 0,
      stealCooldown: 0,
      vis,
    });
  });

  AWAY_SLOTS.forEach((slot, i) => {
    const isGK = i === 0;
    const primary = isGK ? P.purpleDark : oppTeam.color;
    const accent = isGK ? P.orangeLight : oppTeam.accent;
    const oppR: RosterMember = {
      id: 100 + i,
      name: `${oppTeam.name.split(' ')[0]} #${i + 1}`,
      pos: slot.role,
      num: i === 0 ? 1 : i * 3 + 2,
      vel: 76,
      tir: 76,
      pas: 75,
      fis: 75,
      stamina: 100,
      starter: true,
      skin: awaySkins[i]!,
      hair: P.ink,
      hero: null,
    };
    const vis = createPixiPlayerVisual(oppR, primary, accent, false, isGK);
    vis.root.position.set(slot.x, slot.y);
    game.players.push({
      team: 'away',
      slotIdx: i,
      rosterRef: oppR,
      role: slot.role,
      homeX: slot.x,
      homeY: slot.y,
      x: slot.x,
      y: slot.y,
      vx: 0,
      vy: 0,
      facingX: -1,
      facingY: 0,
      animPhase: Math.random() * 6,
      celebratePhase: Math.random() * 3,
      stepDustAcc: 0,
      squashX: 1,
      squashY: 1,
      kickAnim: 0,
      superAnim: 0,
      slideTimer: 0,
      slideCooldown: 0,
      slideDirX: -1,
      slideDirY: 0,
      slideTrailAcc: 0,
      diveAnim: 0,
      diveDir: 1,
      stunTimer: 0,
      stealCooldown: 0,
      vis,
    });
  });

  game.controlledIdx = 3;
  updateControlledHUD();
}

function syncTeamToPixi(): void {
  if (!isPixiReady) return;
  createPlayers();
}

function updateControlledHUD(): void {
  game.players.forEach((p, idx) => {
    const isCtrl = p.team === 'home' && idx === game.controlledIdx;
    p.vis.ring.visible = isCtrl;
    p.vis.aimArrow.visible = isCtrl;
  });
  const p = game.players[game.controlledIdx];
  if (!p) return;
  const r = p.rosterRef;
  $('hud-controlled-name').textContent = `${r.name} (${r.pos})`;

  const superPct = Math.round(game.superMeter);
  $('hud-super-bar').style.width = superPct + '%';
  const shootBtn = $('btn-shoot');
  const shootText = $('btn-shoot-text');
  const shootIcon = $('btn-shoot-icon');
  const hasBall = Boolean(game.ball && game.ball.owner === p);

  if (superPct >= 100) {
    const moveName = r.pos === 'DEL' ? '🔥 METEORO' : r.pos === 'MED' ? '🌀 BANANA' : '⚡ PEM';
    $('hud-super-label').textContent = `LISTO: ${moveName}`;
  } else {
    $('hud-super-label').textContent = `SÚPER ${superPct}%`;
  }

  if (!hasBall) {
    shootBtn.classList.remove('super-ready');
    shootBtn.style.background = 'linear-gradient(135deg, #9fd8cb, #6fb3b7)';
    shootBtn.style.color = '#2b1430';
    shootIcon.textContent = '🛝';
    shootText.textContent = 'BARRIDA';
  } else if (superPct >= 100) {
    shootBtn.classList.add('super-ready');
    shootBtn.style.background = '';
    shootBtn.style.color = '';
    shootIcon.textContent = '⚡';
    shootText.textContent = 'SÚPER';
  } else {
    shootBtn.classList.remove('super-ready');
    shootBtn.style.background = '';
    shootBtn.style.color = '';
    shootIcon.textContent = '🔥';
    shootText.textContent = 'TIRO';
  }
}

function setBallFireState(active: boolean, colorHex = 0xff6b00): void {
  game.ballOnFire = active;
  game.ballTrailColor = colorHex;
  if (!game.ball) return;
  game.ball.flameAura.visible = active;
  game.ball.flameAura.tint = colorHex === 0xff6b00 ? 0xffffff : colorHex;
}

function triggerBallSquash(amount: number, angle: number): void {
  if (!game.ball) return;
  game.ball.squash = Math.min(0.45, amount);
  game.ball.squashAngle = angle;
}

function triggerPlayerSquash(p: MatchPlayer, sx: number, sy: number): void {
  p.squashX = sx;
  p.squashY = sy;
}

function resetPositions(): void {
  const b = game.ball;
  if (!b) return;
  b.owner = null;
  b.x = 0;
  b.y = 0;
  b.z = 0;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.squash = 0;
  game.curveForce = 0;
  game.thunderBall = false;
  setBallFireState(false);

  game.players.forEach((p) => {
    p.x = p.homeX;
    p.y = p.homeY;
    p.vx = 0;
    p.vy = 0;
    p.stunTimer = 0;
    p.stealCooldown = 0;
    p.kickAnim = 0;
    p.superAnim = 0;
    p.slideTimer = 0;
    p.slideCooldown = 0;
    p.diveAnim = 0;
    p.squashX = 1;
    p.squashY = 1;
    p.vis.body.rotation = 0;
    p.vis.dizzyGroup.visible = false;
  });
  game.controlledIdx = 3;
  updateControlledHUD();
}

// ==========================================================
// 6. KITCHEN-WAR FIELD ITEMS & RICH PARTICLE / POPUP FX
// ==========================================================
const ITEM_TYPES = [
  { type: 'coffee' as const, label: '☕ ESPRESSO TURBO', prop: 'pot' as const, fruit: null, fallback: '☕', color: P.orangeLight },
  { type: 'shield' as const, label: '🍳 ESCUDO SARTÉN', prop: 'frying-pan' as const, fruit: null, fallback: '🍳', color: P.tealLight },
  { type: 'bomb' as const, label: '🍍 PIÑA BOMBA', prop: 'pineapple' as const, fruit: 'pina', fallback: '🍍', color: P.red },
  { type: 'ice' as const, label: '❄️ HIELO CÁMARA FRÍA', prop: 'lemon' as const, fruit: 'limon', fallback: '❄️', color: 0x7dd3fc },
];

function spawnItem(): void {
  if (!entityLayer || game.items.length >= 2) return;
  const spec = ITEM_TYPES[Math.floor(Math.random() * ITEM_TYPES.length)]!;
  const cont = new PIXI.Container();

  const glow = new PIXI.Graphics();
  glow.beginFill(spec.color, 0.24);
  glow.drawCircle(0, 0, 27);
  glow.lineStyle(3, P.ink, 0.85);
  glow.drawCircle(0, 0, 20);
  glow.lineStyle(2.5, spec.color, 0.95);
  glow.drawCircle(0, 0, 18);
  glow.endFill();

  const iconWrap = new PIXI.Container();
  const tex =
    (spec.fruit ? getBakedFruitTexture(spec.fruit) : null) ||
    getKitchenPropTexture(spec.prop, 'iso');

  if (tex) {
    const sp = new PIXI.Sprite(tex);
    sp.anchor.set(0.5);
    const maxDim = Math.max(tex.width || 48, tex.height || 48);
    sp.scale.set(40 / maxDim);
    iconWrap.addChild(sp);
  } else {
    const txt = new PIXI.Text(spec.fallback, { fontSize: 21 });
    txt.anchor.set(0.5);
    iconWrap.addChild(txt);
  }

  cont.addChild(glow, iconWrap);

  const x = (Math.random() - 0.5) * (FIELD_W - 280);
  const y = (Math.random() - 0.5) * (FIELD_H - 160);
  cont.position.set(x, y);
  entityLayer.addChild(cont);

  sound.playItemSpawn();
  spawnShockwave(x, y, spec.color, 0.4, 1.4);

  game.items.push({
    type: spec.type,
    label: spec.label,
    color: spec.color,
    x,
    y,
    cont,
    glow,
    iconWrap,
    life: 14,
    bobPhase: Math.random() * Math.PI * 2,
  });
}

function triggerItem(item: FieldItem, collector: MatchPlayer): void {
  if (item.cont.parent) item.cont.parent.removeChild(item.cont);
  if (collector.team !== 'home') return;

  sound.playItemPickup(item.type);
  showToast(item.label, 'cyan', 1400);
  spawnBurst(collector.x, collector.y, item.color, 22);
  spawnShockwave(collector.x, collector.y, item.color, 0.45, 2.2);
  spawnFloatingPopup(collector.x, collector.y - 46, item.label, item.color);

  if (item.type === 'coffee') {
    game.homeBuff = { type: 'coffee', timer: 6 };
    state.roster.forEach((r) => {
      if (r.starter) r.stamina = 100;
    });
  } else if (item.type === 'shield') {
    game.homeBuff = { type: 'shield', timer: 6 };
  } else if (item.type === 'bomb') {
    cameraShake = 11;
    spawnShockwave(collector.x, collector.y, P.red, 0.55, 5.5);
    game.players.forEach((p) => {
      if (p.team === 'away' && Math.hypot(p.x - collector.x, p.y - collector.y) < 315) {
        p.stunTimer = 2.4;
        triggerPlayerSquash(p, 1.35, 0.7);
        if (game.ball && game.ball.owner === p) game.ball.owner = null;
      }
    });
  } else if (item.type === 'ice') {
    game.freezeAwayTimer = 3.5;
    if (game.ball?.owner && game.ball.owner.team === 'away') game.ball.owner = null;
  }
}

function spawnBurst(x: number, y: number, colorHex: number, count = 12): void {
  if (!fxLayer) return;
  for (let i = 0; i < count; i++) {
    const g = new PIXI.Graphics();
    g.lineStyle(1.5, P.ink, 0.65);
    g.beginFill(colorHex);
    g.drawCircle(0, 0, 3.2 + Math.random() * 4);
    g.endFill();
    g.position.set(x, y);
    fxLayer.addChild(g);
    const ang = Math.random() * Math.PI * 2;
    const spd = 90 + Math.random() * 240;
    const maxLife = 0.45 + Math.random() * 0.25;
    game.particles.push({
      g,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 45,
      gravity: 220,
      spin: 0,
      life: maxLife,
      maxLife,
    });
  }
}

/** Expanding impact shockwave ring (kicks, bounces, saves, tackles, goals). */
function spawnShockwave(x: number, y: number, colorHex: number, duration = 0.36, endScale = 2.0): void {
  if (!fxLayer) return;
  const g = new PIXI.Graphics();
  g.lineStyle(3.5, colorHex, 0.95);
  g.drawEllipse(0, 0, 26, 15);
  g.position.set(x, y);
  g.scale.set(0.25);
  fxLayer.addChild(g);
  game.particles.push({
    g,
    vx: 0,
    vy: 0,
    gravity: 0,
    spin: 0,
    life: duration,
    maxLife: duration,
    isRing: true,
    ringStartScale: 0.25,
    ringEndScale: endScale,
  });
}

/** Kitchen-War floating world popup (`¡PASE!`, `¡PERFECTO!`, `¡PARADÓN!`, `¡BARRIDA!`, `¡GOLAZO!`). */
function spawnFloatingPopup(x: number, y: number, label: string, colorHex: number): void {
  if (!fxLayer) return;
  const txt = new PIXI.Text(label, {
    fontFamily: '"Lilita One", system-ui, sans-serif',
    fontSize: 18,
    fill: colorHex,
    stroke: P.ink,
    strokeThickness: 5,
  });
  txt.anchor.set(0.5);
  txt.position.set(x, y);
  fxLayer.addChild(txt);
  game.particles.push({
    g: txt,
    vx: (Math.random() - 0.5) * 18,
    vy: -58,
    gravity: 0,
    spin: 0,
    life: 0.85,
    maxLife: 0.85,
    isPopup: true,
  });
}

/** Festive Kitchen-War colorful confetti explosion on GOAL! */
function spawnGoalConfetti(x: number, y: number, dirX: number): void {
  if (!fxLayer) return;
  const palette = [P.orangeLight, P.red, P.tealLight, P.greenLight, P.pink, P.creamLight];
  for (let i = 0; i < 46; i++) {
    const col = palette[i % palette.length]!;
    const g = new PIXI.Graphics();
    g.lineStyle(1.4, P.ink, 0.8);
    g.beginFill(col);
    g.drawRoundedRect(-5, -2.5, 10, 5, 1.5);
    g.endFill();
    g.position.set(x, y + (Math.random() - 0.5) * 140);
    g.rotation = Math.random() * Math.PI * 2;
    fxLayer.addChild(g);

    const spreadAngle = Math.atan2((Math.random() - 0.5) * 1.6, dirX) + (Math.random() - 0.5) * 0.8;
    const spd = 160 + Math.random() * 320;
    const maxLife = 1.1 + Math.random() * 0.6;
    game.particles.push({
      g,
      vx: Math.cos(spreadAngle) * spd,
      vy: Math.sin(spreadAngle) * spd - 140,
      gravity: 310,
      spin: (Math.random() - 0.5) * 11,
      life: maxLife,
      maxLife,
    });
  }
}

/** Subtle footstep dust/flour/leaf/frost puff behind sprinting players! */
function spawnFootstepDust(x: number, y: number, vx: number, vy: number): void {
  if (!fxLayer) return;
  const cols = MAP_THEMES[state.mapTheme].dustColors;
  const col = cols[Math.floor(Math.random() * cols.length)]!;
  const g = new PIXI.Graphics();
  g.beginFill(col, 0.65);
  g.drawCircle(0, 0, 3 + Math.random() * 2.5);
  g.endFill();
  g.position.set(x + (Math.random() - 0.5) * 8, y + 8);
  fxLayer.addChild(g);
  game.particles.push({
    g,
    vx: -vx * 0.14 + (Math.random() - 0.5) * 20,
    vy: -vy * 0.14 - 16,
    gravity: -20,
    spin: 0,
    life: 0.28,
    maxLife: 0.28,
  });
}

function spawnFireOrCurveTrail(): void {
  if (!fxLayer || !game.ball) return;
  const b = game.ball;

  if (game.thunderBall) {
    // Crackling electric PEM zig-zag spark!
    const bolt = new PIXI.Graphics();
    bolt.lineStyle(2.4, 0x00f0ff, 0.95);
    bolt.moveTo(0, 0);
    bolt.lineTo((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
    bolt.lineTo((Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26);
    bolt.position.set(b.x, b.y - b.z);
    bolt.blendMode = PIXI.BLEND_MODES.ADD;
    fxLayer.addChild(bolt);
    game.particles.push({
      g: bolt,
      vx: 0,
      vy: 0,
      gravity: 0,
      spin: 0,
      life: 0.16,
      maxLife: 0.16,
    });
  }

  const palette =
    game.ballTrailColor === 0xff6b00
      ? [0xffea00, 0xff8800, 0xf55653]
      : [game.ballTrailColor, P.creamLight, game.ballTrailColor];

  for (let k = 0; k < 2; k++) {
    const col = palette[Math.floor(Math.random() * palette.length)]!;
    const g = new PIXI.Graphics();
    g.beginFill(col, 0.9);
    g.drawCircle(0, 0, 5 + Math.random() * 5.5);
    g.endFill();
    g.blendMode = PIXI.BLEND_MODES.ADD;
    g.position.set(b.x + (Math.random() - 0.5) * 10, b.y - b.z + (Math.random() - 0.5) * 8);
    fxLayer.addChild(g);
    game.particles.push({
      g,
      vx: -b.vx * 0.1 + (Math.random() - 0.5) * 45,
      vy: -b.vy * 0.1 - 45 - Math.random() * 45,
      gravity: -35,
      spin: 0,
      life: 0.3,
      maxLife: 0.3,
    });
  }
}

// ==========================================================
// 7. PLAYER ACTIONS (PASS / SWITCH / PERFECT FIRE SHOT / SLIDE TACKLE)
// ==========================================================
function doPassOrSwitch(): void {
  if (!game.running || game.pausedForGoal > 0 || !game.ball) return;
  const me = game.players[game.controlledIdx];
  if (!me) return;

  if (game.ball.owner === me) {
    const mates = game.players.filter((p) => p.team === 'home' && p !== me);
    let best = mates[0];
    let bestScore = -999;
    mates.forEach((m) => {
      const dx = m.x - me.x;
      const dy = m.y - me.y;
      const dist = Math.hypot(dx, dy) || 1;
      const dot = (dx / dist) * me.facingX + (dy / dist) * me.facingY;
      const score = dot * 10 - dist * 0.008;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    });

    if (best) {
      const dx = best.x - me.x;
      const dy = best.y - me.y;
      const dist = Math.hypot(dx, dy) || 1;
      const passSpeed = 530 + (me.rosterRef.pas / 100) * 260;

      me.kickAnim = 0.28;
      triggerPlayerSquash(me, 1.24, 0.82);
      game.ball.owner = null;
      me.stealCooldown = 0.35;
      game.ball.vx = (dx / dist) * passSpeed;
      game.ball.vy = (dy / dist) * passSpeed;
      game.ball.vz = 78;
      triggerBallSquash(0.28, Math.atan2(dy, dx));
      spawnShockwave(me.x + me.facingX * 18, me.y + 6, P.tealLight, 0.25, 1.25);

      sound.playPass();
      setBallFireState(false);
      game.superMeter = Math.min(100, game.superMeter + 12);
      game.controlledIdx = game.players.indexOf(best);
      updateControlledHUD();
    }
  } else {
    let bestIdx = game.controlledIdx;
    let minD = Infinity;
    game.players.forEach((p, idx) => {
      if (p.team === 'home' && idx !== game.controlledIdx) {
        const d = Math.hypot(p.x - game.ball!.x, p.y - game.ball!.y);
        if (d < minD) {
          minD = d;
          bestIdx = idx;
        }
      }
    });
    game.controlledIdx = bestIdx;
    sound.playSwitch();
    updateControlledHUD();
  }
}

function startShotCharge(): void {
  if (!game.running || game.pausedForGoal > 0 || !game.ball) return;
  const me = game.players[game.controlledIdx];
  if (!me) return;
  if (game.ball.owner === me) {
    game.chargingShot = true;
    game.chargeValue = 0;
    $('charge-bar-wrap').classList.remove('hidden');
  } else {
    doTackle();
  }
}

function releaseShotCharge(): void {
  if (!game.chargingShot) return;
  game.chargingShot = false;
  sound.stopChargeSound();
  $('charge-bar-wrap').classList.add('hidden');

  const me = game.players[game.controlledIdx];
  if (!me || !game.ball || game.ball.owner !== me) return;

  const isPerfect = game.chargeValue >= 0.72 && game.chargeValue <= 0.92;
  const isSuper = game.superMeter >= 100 && game.chargeValue >= 0.65;
  const powerFactor = isPerfect ? 1.38 : 0.65 + game.chargeValue * 0.65;
  const baseSpeed = (625 + (me.rosterRef.tir / 100) * 340) * powerFactor;

  const gx = HALF_W - me.x;
  const gy = (Math.random() - 0.5) * (isPerfect ? 90 : 145) - me.y;
  const gDist = Math.hypot(gx, gy) || 1;
  let dirX = (gx / gDist) * 0.74 + me.facingX * 0.26;
  let dirY = (gy / gDist) * 0.74 + me.facingY * 0.26;
  const dNorm = Math.hypot(dirX, dirY) || 1;
  dirX /= dNorm;
  dirY /= dNorm;

  me.kickAnim = 0.45;
  triggerPlayerSquash(me, 1.32, 0.76);
  if (isSuper || isPerfect) me.superAnim = 0.74;
  game.ball.owner = null;
  me.stealCooldown = 0.42;
  game.curveForce = 0;
  game.thunderBall = false;

  const shotAngle = Math.atan2(dirY, dirX);
  triggerBallSquash(isSuper || isPerfect ? 0.42 : 0.3, shotAngle);

  if (isSuper) {
    game.superMeter = 0;
    cameraShake = 15;
    cameraZoomPunch = 0.08;
    const pos = me.rosterRef.pos;
    sound.playSuperShot(pos);

    if (pos === 'DEL') {
      showToast('🔥 ¡GOMU-RASEN METEORO!', 'fire', 1150);
      spawnFloatingPopup(me.x, me.y - 54, '¡METEORO! 🔥', P.orangeLight);
      game.ball.vx = dirX * (baseSpeed * 1.25);
      game.ball.vy = dirY * (baseSpeed * 1.25);
      game.ball.vz = 150;
      setBallFireState(true, 0xff6b00);
      spawnBurst(game.ball.x, game.ball.y, 0xff6b00, 26);
      spawnShockwave(game.ball.x, game.ball.y, 0xff6b00, 0.4, 2.4);
    } else if (pos === 'MED') {
      showToast('🌀 ¡TIRO BANANA TORNADO!', 'pink', 1150);
      spawnFloatingPopup(me.x, me.y - 54, '¡TORNADO! 🌀', P.pink);
      game.ball.vx = dirX * (baseSpeed * 1.15);
      game.ball.vy = dirY * (baseSpeed * 1.15);
      game.ball.vz = 180;
      game.curveForce = me.y > 0 ? -640 : 640;
      setBallFireState(true, 0xff2a85);
      spawnBurst(game.ball.x, game.ball.y, 0xff2a85, 26);
      spawnShockwave(game.ball.x, game.ball.y, 0xff2a85, 0.4, 2.4);
    } else {
      showToast('⚡ ¡CAÑONAZO PEM!', 'cyan', 1150);
      spawnFloatingPopup(me.x, me.y - 54, '¡CAÑÓN PEM! ⚡', P.tealLight);
      game.ball.vx = dirX * (baseSpeed * 1.2);
      game.ball.vy = dirY * (baseSpeed * 1.2);
      game.ball.vz = 120;
      game.thunderBall = true;
      setBallFireState(true, 0x00f0ff);
      spawnBurst(game.ball.x, game.ball.y, 0x00f0ff, 26);
      spawnShockwave(game.ball.x, game.ball.y, 0x00f0ff, 0.4, 2.4);
    }
  } else if (isPerfect) {
    cameraShake = 11;
    cameraZoomPunch = 0.055;
    sound.playPerfectShot();
    showToast('🔥 ¡TIRO PERFECTO EN LLAMAS!', 'fire', 1100);
    spawnFloatingPopup(me.x, me.y - 50, '¡PERFECTO! 🔥', P.orangeLight);
    game.ball.vx = dirX * baseSpeed;
    game.ball.vy = dirY * baseSpeed;
    game.ball.vz = 135;
    setBallFireState(true, 0xff6b00);
    spawnBurst(game.ball.x, game.ball.y, 0xff8800, 20);
    spawnShockwave(game.ball.x, game.ball.y, P.orangeLight, 0.35, 1.9);
    game.superMeter = Math.min(100, game.superMeter + 26);
  } else {
    sound.playShot(game.chargeValue);
    game.ball.vx = dirX * baseSpeed;
    game.ball.vy = dirY * baseSpeed;
    game.ball.vz = 85 + game.chargeValue * 90;
    setBallFireState(false);
    spawnShockwave(game.ball.x, game.ball.y, P.creamLight, 0.25, 1.35);
    game.superMeter = Math.min(100, game.superMeter + 16);
  }
  updateControlledHUD();
}

function spawnSlideTrail(x: number, y: number, dirX: number, dirY: number): void {
  if (!fxLayer) return;
  const cols = MAP_THEMES[state.mapTheme].dustColors;
  for (let k = 0; k < 2; k++) {
    const col = cols[Math.floor(Math.random() * cols.length)]!;
    const g = new PIXI.Graphics();
    g.lineStyle(1, P.ink, 0.4);
    g.beginFill(col, 0.88);
    g.drawCircle(0, 0, 3.2 + Math.random() * 3.6);
    g.endFill();
    g.position.set(x + (Math.random() - 0.5) * 14, y + 6 + (Math.random() - 0.5) * 8);
    fxLayer.addChild(g);
    game.particles.push({
      g,
      vx: -dirX * (60 + Math.random() * 90) + (Math.random() - 0.5) * 50,
      vy: -dirY * (60 + Math.random() * 90) - 22 - Math.random() * 35,
      gravity: 110,
      spin: 0,
      life: 0.32,
      maxLife: 0.32,
    });
  }
}

function doTackle(): void {
  const me = game.players[game.controlledIdx];
  if (!me || me.stunTimer > 0 || me.slideTimer > 0 || me.slideCooldown > 0) return;

  let dx = input.joyX;
  let dy = input.joyY;
  if (input.keys['KeyW'] || input.keys['ArrowUp']) dy -= 1;
  if (input.keys['KeyS'] || input.keys['ArrowDown']) dy += 1;
  if (input.keys['KeyA'] || input.keys['ArrowLeft']) dx -= 1;
  if (input.keys['KeyD'] || input.keys['ArrowRight']) dx += 1;
  const mag = Math.hypot(dx, dy);
  if (mag > 0.15) {
    dx /= mag;
    dy /= mag;
  } else {
    dx = me.facingX;
    dy = me.facingY;
  }

  me.facingX = dx;
  me.facingY = dy;
  me.slideDirX = dx;
  me.slideDirY = dy;
  me.slideTimer = 0.38;
  me.slideCooldown = 0.85;
  me.slideTrailAcc = 0;
  triggerPlayerSquash(me, 1.28, 0.76);

  const slideSpeed = 525 + (me.rosterRef.vel / 100) * 110;
  me.vx = dx * slideSpeed;
  me.vy = dy * slideSpeed;
  me.rosterRef.stamina = Math.max(0, me.rosterRef.stamina - 8);

  sound.playSlideTackle();
  spawnSlideTrail(me.x, me.y, dx, dy);
}

// ==========================================================
// 8. PIXIJS INITIALIZATION, MATCH LIFECYCLE & MAIN GAME LOOP
// ==========================================================
function initPixi(): void {
  if (isPixiReady) return;
  const container = $('pixi-container');
  const w = container.clientWidth || 800;
  const h = container.clientHeight || 480;

  app = new PIXI.Application({
    width: w,
    height: h,
    backgroundColor: MAP_THEMES[state.mapTheme].bgColor,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });
  container.innerHTML = '';
  container.appendChild(app.view as HTMLCanvasElement);

  world = new PIXI.Container();
  skyLayer = new PIXI.Container();
  pitchLayer = new PIXI.Container();
  apronDecorLayer = new PIXI.Container();
  shadowLayer = new PIXI.Container();
  entityLayer = new PIXI.Container();
  entityLayer.sortableChildren = true;
  fxLayer = new PIXI.Container();
  weatherLayer = new PIXI.Container();

  world.addChild(skyLayer, pitchLayer, apronDecorLayer, shadowLayer, entityLayer, fxLayer, weatherLayer);
  app.stage.addChild(world);

  // Start loading 3D GLB heroes AND Kitchen-War 3D GLB/PNG props in parallel!
  initHeroGLBBridge((heroKey, tex) => {
    game.players.forEach((p) => {
      if (p.rosterRef.hero === heroKey && p.vis.glbSprite) {
        p.vis.glbSprite.texture = tex;
        p.vis.glbSprite.visible = true;
        p.vis.body.visible = false;
      }
    });
  });

  preloadKitchenWarAssets();
  onKitchenAssetsReady(() => {
    if (isPixiReady) rebuildStadiumPixi();
  });

  rebuildStadiumPixi();
  createPixiBall();
  createPlayers();

  isPixiReady = true;
  resizePixi();

  app.ticker.add(() => {
    const dt = Math.min(0.05, app!.ticker.deltaMS / 1000);
    updateGame(dt);
  });
}

function startMatch(): void {
  sound.unlock();
  initPixi();
  const opp = state.league[state.currentOpponentIdx] || state.league[1]!;
  $('hud-away-name').textContent = opp.name;

  game.homeScore = 0;
  game.awayScore = 0;
  game.timeLeft = MATCH_DURATION;
  game.superMeter = 40;
  game.pausedForGoal = 0;
  game.freezeAwayTimer = 0;
  game.homeBuff = { type: null, timer: 0 };
  game.items.forEach((it) => {
    if (it.cont.parent) it.cont.parent.removeChild(it.cont);
  });
  game.items = [];
  state.roster.forEach((r) => (r.stamina = 100));

  createPlayers();
  resetPositions();
  updateScoreboardHUD();
  renderLiveBench();

  document.body.classList.add('playing-match');
  $('arena-overlay').classList.add('hidden');
  $('sound-popover').classList.add('hidden');
  game.running = true;

  // Lower background music during match so kicks, tackles, saves & goals stand out!
  sound.setScene('match');
  sound.playWhistle('kickoff');

  updateOrientationUI();
  window.setTimeout(resizePixi, 80);
  showToast('🍳 ¡PITAZO INICIAL EN LA ARENA!', 'amber', 1200);
}

function finishMatch(): void {
  game.running = false;
  sound.stopChargeSound();
  sound.setScene('lobby');
  document.body.classList.remove('playing-match');

  const mode = ($('match-mode-select') as HTMLSelectElement).value;
  let peGain = 20;
  let ptsGain = 0;
  let title = '¡FIN DEL PARTIDO!';

  if (game.homeScore > game.awayScore) {
    peGain = 60;
    ptsGain = mode === 'league' ? 3 : 0;
    title = '🏆 ¡VICTORIA SABROSA!';
    sound.playMatchResult('win');
  } else if (game.homeScore === game.awayScore) {
    peGain = 35;
    ptsGain = mode === 'league' ? 1 : 0;
    title = '🤝 ¡EMPATE AL PUNTO!';
    sound.playMatchResult('draw');
  } else {
    title = '😤 ¡REVANCHA EN LA COCINA!';
    sound.playMatchResult('loss');
  }

  state.pe += peGain;
  if (mode === 'league') recordLeagueMatch(game.homeScore, game.awayScore);
  updateHeaderStats();
  updateOrientationUI();

  $('overlay-badge').textContent = mode === 'league' ? 'Resultado de Liga' : 'Amistoso Finalizado';
  $('overlay-title').textContent = title;
  $('overlay-desc').textContent = 'Usa tus PE en "Mi Equipo" para subir VEL, TIR, PAS o FIS antes del próximo partido.';
  $('overlay-stats').classList.remove('hidden');
  $('stat-score').textContent = `${game.homeScore} - ${game.awayScore}`;
  $('stat-pe').textContent = `+${peGain}`;
  $('stat-pts').textContent = mode === 'league' ? `+${ptsGain}` : 'Amistoso';
  $('btn-start-match').textContent = '🔄 JUGAR DE NUEVO';
  $('arena-overlay').classList.remove('hidden');
  window.setTimeout(resizePixi, 80);
}

function updateScoreboardHUD(): void {
  $('hud-home-score').textContent = String(game.homeScore);
  $('hud-away-score').textContent = String(game.awayScore);
  const sec = Math.max(0, Math.ceil(game.timeLeft));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  $('hud-timer').textContent = `${m}:${s}`;
}

let benchRefreshAcc = 0;

function updateAmbientAndFx(dt: number): void {
  const nowSec = performance.now() * 0.001;

  // Ambient biome weather particles
  for (const wp of weatherParticles) {
    wp.g.y += wp.vy * dt;
    wp.g.x += (wp.vx + (wp.swayAmp ? Math.sin(nowSec * 2 + wp.swayPhase) * wp.swayAmp : 0)) * dt;
    if (wp.spin) wp.g.rotation += wp.spin * dt;

    if (wp.vy > 0 && wp.g.y > HALF_H + 140) {
      wp.g.y = -HALF_H - 140;
      wp.g.x = (Math.random() - 0.5) * (FIELD_W + 280);
    } else if (wp.vy < 0 && wp.g.y < -HALF_H - 140) {
      wp.g.y = HALF_H + 140;
      wp.g.x = (Math.random() - 0.5) * (FIELD_W + 240);
    }
  }

  for (const d of drones) {
    d.angle += dt * d.speed;
    d.g.x = Math.cos(d.angle) * d.rx;
    d.g.y = Math.sin(d.angle) * d.ry - 60;
  }

  // Deformable goal nets update
  updateAndDrawGoalNets(dt, state.mapTheme, goalNets);

  // Active VFX particles, shockwaves, confetti & floating popups
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const pt = game.particles[i]!;
    pt.life -= dt;
    const t = Math.max(0, pt.life / pt.maxLife);
    const prog = 1 - t;

    if (pt.isRing) {
      const sc = (pt.ringStartScale ?? 0.25) + ((pt.ringEndScale ?? 2.0) - (pt.ringStartScale ?? 0.25)) * prog;
      pt.g.scale.set(sc);
      pt.g.alpha = t;
    } else if (pt.isPopup) {
      pt.g.x += pt.vx * dt;
      pt.g.y += pt.vy * dt;
      // Elastic pop-in scale then fade-out
      const popScale = prog < 0.18 ? 0.5 + (prog / 0.18) * 0.65 : 1.15 - (prog - 0.18) * 0.2;
      pt.g.scale.set(popScale);
      pt.g.alpha = prog > 0.65 ? Math.max(0, (1 - prog) / 0.35) : 1;
    } else {
      pt.vy += pt.gravity * dt;
      pt.g.x += pt.vx * dt;
      pt.g.y += pt.vy * dt;
      if (pt.spin) pt.g.rotation += pt.spin * dt;
      pt.g.alpha = t;
      if (!pt.spin) pt.g.scale.set(0.45 + 0.75 * t);
    }

    if (pt.life <= 0) {
      if (pt.g.parent) pt.g.parent.removeChild(pt.g);
      game.particles.splice(i, 1);
    }
  }
}

function updateCamera(dt: number): void {
  if (!app || !world) return;
  const vw = app.screen.width;
  const vh = app.screen.height;
  const fitScale = Math.min(vw / (FIELD_W + 185), vh / (FIELD_H + 145));

  cameraZoomPunch = Math.max(0, cameraZoomPunch - dt * 0.22);
  const zoom = Math.max(fitScale * 1.07, fitScale) * (1 + cameraZoomPunch);
  world.scale.set(zoom);

  const targetX = game.ball ? -game.ball.x * 0.25 : 0;
  const targetY = game.ball ? -game.ball.y * 0.17 : 0;
  camX += (targetX - camX) * Math.min(1, dt * 5);
  camY += (targetY - camY) * Math.min(1, dt * 5);

  if (skyLayer) {
    skyLayer.position.set(-camX * 0.25, -camY * 0.25);
  }

  let sx = 0;
  let sy = 0;
  if (cameraShake > 0) {
    cameraShake = Math.max(0, cameraShake - dt * 38);
    sx = (Math.random() - 0.5) * cameraShake;
    sy = (Math.random() - 0.5) * cameraShake;
  }

  world.position.set(vw / 2 + camX * zoom + sx, vh / 2 + camY * zoom + sy);
}

function syncBallVisuals(dt: number): void {
  const b = game.ball;
  if (!b) return;

  b.shadow.position.set(b.x, b.y + 8);
  const sScale = Math.max(0.42, 1 - b.z * 0.0042);
  b.shadow.scale.set(sScale);

  b.airReticle.visible = b.z > 22;
  if (b.airReticle.visible) {
    b.airReticle.position.set(b.x, b.y + 8);
    b.airReticle.scale.set(0.75 + Math.min(0.8, b.z / 140));
  }

  b.root.position.set(b.x, b.y - b.z);
  b.root.zIndex = b.y + 5;

  // 3D-like rolling spin + squash-and-stretch decay!
  const spd = Math.hypot(b.vx, b.vy);
  b.spinAngle += (b.vx * 0.015 + b.vy * 0.009) * dt * 3.2;
  b.spinGroup.rotation = b.spinAngle;

  if (b.squash > 0.005) {
    b.squash = Math.max(0, b.squash - dt * 2.4);
    b.root.rotation = b.squashAngle;
    b.root.scale.set(1 + b.squash, 1 - b.squash * 0.65);
    b.spinGroup.rotation = b.spinAngle - b.squashAngle;
  } else {
    // Subtle velocity stretch on blazing shots
    const velStretch = Math.min(0.18, spd / 5200);
    if (velStretch > 0.03 && !b.owner) {
      const ang = Math.atan2(b.vy, b.vx);
      b.root.rotation = ang;
      b.root.scale.set(1 + velStretch, 1 - velStretch * 0.5);
      b.spinGroup.rotation = b.spinAngle - ang;
    } else {
      b.root.rotation = 0;
      b.root.scale.set(1, 1);
    }
  }

  if (game.ballOnFire) {
    const p = 0.92 + Math.sin(performance.now() * 0.032) * 0.18;
    b.flameAura.scale.set(p);
  }
}

function updatePlayerAnimationsOnly(dt: number): void {
  // Celebrate animation during `pausedForGoal`!
  for (const p of game.players) {
    p.celebratePhase += dt * 11;
    p.squashX += (1 - p.squashX) * Math.min(1, dt * 12);
    p.squashY += (1 - p.squashY) * Math.min(1, dt * 12);

    if (p.team === game.lastGoalScoringTeam) {
      const hop = Math.abs(Math.sin(p.celebratePhase));
      p.vis.body.y = -hop * 14;
      p.vis.leftArm.rotation = 2.5 + Math.sin(p.celebratePhase * 1.5) * 0.35;
      p.vis.rightArm.rotation = -2.5 - Math.sin(p.celebratePhase * 1.5) * 0.35;
      p.vis.shadow.scale.set(1 - hop * 0.25);
    } else {
      p.vis.body.y *= 0.85;
      p.vis.leftArm.rotation *= 0.85;
      p.vis.rightArm.rotation *= 0.85;
    }
  }
}

function syncGLBHeroes(dt: number): void {
  const entities: HeroRenderEntity[] = game.players.map((p) => ({
    heroKey: p.rosterRef.hero,
    facingX: p.facingX,
    facingY: p.facingY,
    vx: p.vx,
    vy: p.vy,
    slideTimer: p.slideTimer,
    superAnim: p.superAnim,
    kickAnim: p.kickAnim,
    stunTimer: p.stunTimer,
    celebratePhase: p.celebratePhase,
    glbSprite: p.vis.glbSprite,
    fallbackBody: p.vis.body,
  }));
  updateAndRenderGLBHeroes(dt, game.running, game.pausedForGoal, entities);
}

function updateGame(dt: number): void {
  updateAmbientAndFx(dt);
  syncGLBHeroes(dt);

  if (!game.running || !game.ball) {
    updateCamera(dt);
    return;
  }

  // Goal celebration pause: ball ripples inside deformable net while scorers jump & confetti rains!
  if (game.pausedForGoal > 0) {
    game.pausedForGoal -= dt;
    updatePlayerAnimationsOnly(dt);

    const b = game.ball;
    b.vz -= 520 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.z < 0) {
      b.z = 0;
      b.vz = -b.vz * 0.4;
    }
    const maxGoalX = HALF_W + GOAL_D - 14;
    if (b.x > maxGoalX) {
      b.x = maxGoalX;
      b.vx *= -0.35;
      goalNets.rightHitY = b.y;
      goalNets.rightVel += 130;
    }
    if (b.x < -maxGoalX) {
      b.x = -maxGoalX;
      b.vx *= -0.35;
      goalNets.leftHitY = b.y;
      goalNets.leftVel += 130;
    }
    b.vx *= 0.94;
    b.vy *= 0.94;
    if (game.ballOnFire) spawnFireOrCurveTrail();
    syncBallVisuals(dt);
    updateCamera(dt);
    if (game.pausedForGoal <= 0) resetPositions();
    return;
  }

  // Match clock & urgent final-20s music tempo boost!
  game.timeLeft -= dt;
  if (game.timeLeft <= 20 && game.timeLeft > 0) {
    sound.setScene('urgent');
  }
  if (game.timeLeft <= 0) {
    game.timeLeft = 0;
    updateScoreboardHUD();
    finishMatch();
    return;
  }
  updateScoreboardHUD();

  // Buff timers
  if (game.homeBuff.timer > 0) {
    game.homeBuff.timer -= dt;
    const label = game.homeBuff.type === 'coffee' ? '☕ Espresso Turbo' : '🍳 Escudo Sartén';
    $('hud-buff-pill').textContent = `${label} (${game.homeBuff.timer.toFixed(1)}s)`;
    if (game.homeBuff.timer <= 0) {
      game.homeBuff.type = null;
      $('hud-buff-pill').textContent = '';
    }
  }
  if (game.freezeAwayTimer > 0) {
    game.freezeAwayTimer -= dt;
    if (game.homeBuff.timer <= 0) {
      $('hud-buff-pill').textContent = `❄️ IA Congelada (${game.freezeAwayTimer.toFixed(1)}s)`;
    }
  } else if (game.homeBuff.timer <= 0) {
    $('hud-buff-pill').textContent = '';
  }

  // Shot Charge Bar + Live Rising Charge Synth
  if (game.chargingShot) {
    game.chargeValue = Math.min(1, game.chargeValue + dt * 1.15);
    $('charge-fill').style.width = Math.round(game.chargeValue * 100) + '%';
    const lbl = $('charge-label');
    const inSweet = game.chargeValue >= 0.72 && game.chargeValue <= 0.92;
    sound.updateChargeSound(game.chargeValue, inSweet);

    if (game.superMeter >= 100 && game.chargeValue >= 0.65) {
      lbl.textContent = '🔥 ¡SÚPER TIRO!';
      lbl.className = 'text-[#ff8a7a] font-black';
    } else if (inSweet) {
      lbl.textContent = '🔥 ¡PERFECTO!';
      lbl.className = 'text-[#fec163] font-black';
    } else {
      lbl.textContent = Math.round(game.chargeValue * 100) + '%';
      lbl.className = 'text-[#ffedc9]';
    }
  }

  // Spawn & animate special Kitchen-War items
  game.itemSpawnTimer -= dt;
  if (game.itemSpawnTimer <= 0) {
    spawnItem();
    game.itemSpawnTimer = 7 + Math.random() * 4;
  }
  for (let i = game.items.length - 1; i >= 0; i--) {
    const it = game.items[i]!;
    it.life -= dt;
    it.bobPhase += dt * 4.5;
    const pulse = 0.92 + Math.sin(it.bobPhase * 1.4) * 0.12;
    it.glow.scale.set(pulse);
    it.iconWrap.y = -4 + Math.sin(it.bobPhase) * 4.5;
    it.cont.zIndex = it.y;

    if (it.life <= 0) {
      if (it.cont.parent) it.cont.parent.removeChild(it.cont);
      game.items.splice(i, 1);
      continue;
    }
    const me = game.players[game.controlledIdx];
    if (me && Math.hypot(me.x - it.x, me.y - it.y) < 42) {
      triggerItem(it, me);
      game.items.splice(i, 1);
    }
  }

  const diff = ($('difficulty-select') as HTMLSelectElement).value;
  const aiSpeedMult = diff === 'easy' ? 0.72 : diff === 'hard' ? 1.04 : 0.88;

  // Update all 10 Players
  game.players.forEach((p, idx) => {
    if (p.stealCooldown > 0) p.stealCooldown -= dt;
    if (p.slideCooldown > 0) p.slideCooldown -= dt;
    p.squashX += (1 - p.squashX) * Math.min(1, dt * 13);
    p.squashY += (1 - p.squashY) * Math.min(1, dt * 13);

    p.vis.shield.visible = p.team === 'home' && game.homeBuff.type === 'shield';
    p.vis.ice.visible = p.team === 'away' && game.freezeAwayTimer > 0;

    // Pulse hero aura & controlled selection ring
    if (p.vis.heroAura) {
      const hp = 0.92 + Math.sin(performance.now() * 0.006 + idx) * 0.1;
      p.vis.heroAura.scale.set(hp);
    }
    if (p.vis.aimArrow.visible) {
      p.vis.aimArrow.rotation = Math.atan2(p.facingY, p.facingX);
    }

    // Orbiting Dizzy Stars while stunned!
    if (p.stunTimer > 0) {
      p.stunTimer -= dt;
      p.vis.dizzyGroup.visible = true;
      const tNow = performance.now() * 0.006;
      p.vis.dizzyGroup.children.forEach((star, k) => {
        const a = tNow + (k * Math.PI * 2) / 3;
        star.position.set(Math.cos(a) * 16, Math.sin(a) * 6);
      });
      p.vis.body.rotation = Math.sin(performance.now() * 0.035) * 0.32;
      return;
    } else {
      p.vis.dizzyGroup.visible = false;
    }

    if (p.team === 'away' && game.freezeAwayTimer > 0) return;

    // Active Slide Tackle (Barrida) physics + continuous steal hitbox
    if (p.slideTimer > 0) {
      p.slideTimer -= dt;
      const decel = Math.pow(0.08, dt);
      p.vx *= decel;
      p.vy *= decel;
      p.x = Math.max(-HALF_W + 20, Math.min(HALF_W - 20, p.x + p.vx * dt));
      p.y = Math.max(-HALF_H + 22, Math.min(HALF_H - 22, p.y + p.vy * dt));

      p.vis.body.rotation = p.slideDirX >= 0 ? -0.78 : 0.78;
      p.vis.body.y = 8;
      p.vis.leftArm.rotation = 0.8;
      p.vis.rightArm.rotation = -0.8;
      p.vis.root.position.set(p.x, p.y);
      p.vis.root.zIndex = p.y;

      p.slideTrailAcc -= dt;
      if (p.slideTrailAcc <= 0) {
        spawnSlideTrail(p.x, p.y, p.slideDirX, p.slideDirY);
        p.slideTrailAcc = 0.035;
      }

      const b = game.ball!;
      const dBall = Math.hypot(p.x - b.x, p.y - b.y);
      if (dBall < 54 && b.z < 55 && b.owner !== p) {
        if (b.owner && b.owner.team !== p.team) {
          const victim = b.owner;
          victim.stunTimer = 1.75;
          victim.stealCooldown = 0.85;
          triggerPlayerSquash(victim, 1.32, 0.72);
          b.owner = p;
          cameraShake = 9;
          sound.playTackleSteal();
          spawnBurst(victim.x, victim.y, P.tealLight, 18);
          spawnShockwave(victim.x, victim.y, P.tealLight, 0.35, 1.8);
          if (p.team === 'home') {
            game.superMeter = Math.min(100, game.superMeter + 18);
            showToast('🛝 ¡BARRIDA LIMPIA!', 'cyan', 1000);
            spawnFloatingPopup(p.x, p.y - 48, '¡BARRIDA! 🛝', P.tealLight);
          }
          updateControlledHUD();
        } else if (!b.owner) {
          b.owner = p;
          game.curveForce = 0;
          game.thunderBall = false;
          setBallFireState(false);
          sound.playPass();
          spawnBurst(b.x, b.y, P.tealLight, 12);
          updateControlledHUD();
        }
      }
      game.players.forEach((rival) => {
        if (rival.team !== p.team && rival.stunTimer <= 0 && Math.hypot(rival.x - p.x, rival.y - p.y) < 52) {
          rival.stunTimer = 1.5;
          triggerPlayerSquash(rival, 1.28, 0.74);
          sound.playTackleSteal();
          spawnBurst(rival.x, rival.y, P.redLight, 10);
        }
      });
      return;
    }

    if (p.diveAnim > 0) {
      p.diveAnim -= dt;
      const prog = Math.sin((p.diveAnim / 0.5) * Math.PI);
      p.vis.body.rotation = p.diveDir * prog * 0.95;
      p.vis.body.y = -prog * 15;
      p.vis.leftArm.rotation = 2.4;
      p.vis.rightArm.rotation = -2.4;
    } else {
      p.vis.body.rotation *= 0.8;
    }

    const baseVel = 200 + (p.rosterRef.vel / 100) * 165;
    const stamFactor = 0.72 + 0.28 * (p.rosterRef.stamina / 100);
    let moveX = 0;
    let moveY = 0;
    let speed = baseVel * stamFactor;
    let isSprinting = false;

    if (p.team === 'home' && idx === game.controlledIdx) {
      if (input.keys['KeyW'] || input.keys['ArrowUp']) moveY -= 1;
      if (input.keys['KeyS'] || input.keys['ArrowDown']) moveY += 1;
      if (input.keys['KeyA'] || input.keys['ArrowLeft']) moveX -= 1;
      if (input.keys['KeyD'] || input.keys['ArrowRight']) moveX += 1;
      moveX += input.joyX;
      moveY += input.joyY;

      const mag = Math.hypot(moveX, moveY);
      if (mag > 1) {
        moveX /= mag;
        moveY /= mag;
      }

      const isTurbo = input.turbo || input.keys['ShiftLeft'] || input.keys['ShiftRight'] || input.keys['KeyL'];
      if (isTurbo && p.rosterRef.stamina > 5 && mag > 0.1) {
        speed *= 1.35;
        isSprinting = true;
        p.rosterRef.stamina = Math.max(0, p.rosterRef.stamina - dt * 14);
      } else {
        p.rosterRef.stamina = Math.min(100, p.rosterRef.stamina + dt * 3.5);
      }
      if (game.homeBuff.type === 'coffee') {
        speed *= 1.45;
        isSprinting = true;
      }
    } else {
      speed *= p.team === 'away' ? aiSpeedMult : 0.92;
      const b = game.ball!;
      let tx = p.homeX;
      let ty = p.homeY;

      if (p.role === 'POR') {
        tx = p.homeX;
        ty = Math.max(-GOAL_H / 2 + 22, Math.min(GOAL_H / 2 - 22, b.y * 0.85));
      } else if (b.owner === p) {
        tx = -HALF_W + 60;
        ty = Math.sin(performance.now() * 0.002 + idx) * 95;
        if (p.x < -170 && Math.random() < dt * 2.0) {
          const gx = -HALF_W - p.x;
          const gy = (Math.random() - 0.5) * 120 - p.y;
          const d = Math.hypot(gx, gy) || 1;
          p.kickAnim = 0.32;
          triggerPlayerSquash(p, 1.24, 0.8);
          b.owner = null;
          p.stealCooldown = 0.5;
          b.vx = (gx / d) * 680;
          b.vy = (gy / d) * 680;
          b.vz = 95;
          triggerBallSquash(0.28, Math.atan2(gy, gx));
          sound.playShot(0.65);
          setBallFireState(false);
        }
      } else {
        const distToBall = Math.hypot(p.x - b.x, p.y - b.y);
        const chase = (p.team === 'away' && distToBall < 340) || (p.team === 'home' && !b.owner && distToBall < 230);
        if (chase) {
          tx = b.x;
          ty = b.y;
        } else {
          const shiftX = Math.max(-210, Math.min(210, b.x * 0.36));
          tx = p.homeX + shiftX;
          ty = p.homeY + b.y * 0.18;
        }
      }

      const dx = tx - p.x;
      const dy = ty - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 14) {
        moveX = dx / d;
        moveY = dy / d;
      }
    }

    p.vx = p.vx * 0.72 + moveX * speed * 0.28;
    p.vy = p.vy * 0.72 + moveY * speed * 0.28;
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    p.x = Math.max(-HALF_W + 20, Math.min(HALF_W - 20, p.x));
    p.y = Math.max(-HALF_H + 22, Math.min(HALF_H - 22, p.y));

    const curSpd = Math.hypot(p.vx, p.vy);
    if (curSpd > 14) {
      p.facingX = p.vx / curSpd;
      p.facingY = p.vy / curSpd;
      p.animPhase += dt * (9.5 + curSpd * 0.036);
      const s = Math.sin(p.animPhase);
      p.vis.leftFoot.y = 5 + s * 6.5;
      p.vis.rightFoot.y = 5 - s * 6.5;
      if (p.diveAnim <= 0) {
        p.vis.leftArm.rotation = -s * 0.65;
        p.vis.rightArm.rotation = s * 0.65;
        p.vis.body.y = -Math.abs(s) * 4.8;
      }
      p.vis.eyes.x = p.facingX * 3.5;
      p.vis.eyes.y = p.facingY * 2.2;

      // Footstep dust puffs!
      p.stepDustAcc -= dt * (isSprinting ? 2.2 : 1.0);
      if (p.stepDustAcc <= 0 && curSpd > 150) {
        spawnFootstepDust(p.x, p.y, p.vx, p.vy);
        p.stepDustAcc = 0.14;
      }
    } else {
      p.vis.leftFoot.y = 5;
      p.vis.rightFoot.y = 5;
      if (p.diveAnim <= 0) {
        p.vis.leftArm.rotation *= 0.82;
        p.vis.rightArm.rotation *= 0.82;
        p.vis.body.y *= 0.8;
      }
    }

    if (p.superAnim > 0) p.superAnim -= dt;
    if (p.kickAnim > 0) {
      p.kickAnim -= dt;
      const k = Math.sin((p.kickAnim / 0.35) * Math.PI);
      p.vis.rightFoot.x = 7 + p.facingX * k * 14;
      p.vis.rightFoot.y = 5 + p.facingY * k * 10;
    } else {
      p.vis.rightFoot.x = 7;
    }

    // Apply squash-and-stretch to 2.5D body AND 3D GLB hero sprite!
    p.vis.body.scale.set(p.squashX, p.squashY);
    if (p.vis.glbSprite) {
      const baseScale = 124 / 240;
      p.vis.glbSprite.scale.set(baseScale * p.squashX, baseScale * p.squashY);
    }

    p.vis.root.position.set(p.x, p.y);
    p.vis.root.zIndex = p.y;

    // Ball Pickup / Goalkeeper Diving Save / Steal
    if (p.stealCooldown <= 0) {
      const b = game.ball!;
      const distBall = Math.hypot(p.x - b.x, p.y - b.y);
      const ballSpd = Math.hypot(b.vx, b.vy);

      if (p.role === 'POR' && !b.owner && ballSpd > 420 && distBall < 55 && b.z < 92) {
        const saveChance = game.ballOnFire ? 0.35 : 0.72;
        if (Math.random() < saveChance) {
          p.diveAnim = 0.52;
          p.diveDir = b.y >= p.y ? 1 : -1;
          p.stealCooldown = 0.55;
          triggerPlayerSquash(p, 1.26, 0.78);
          b.vx = -b.vx * 0.55;
          b.vy = (Math.random() - 0.5) * 350;
          b.vz = 132;
          triggerBallSquash(0.36, 0);
          setBallFireState(false);

          cameraShake = 8;
          sound.playKeeperSave();
          spawnBurst(b.x, b.y, P.orangeLight, 18);
          spawnShockwave(b.x, b.y, P.orangeLight, 0.38, 2.0);
          spawnFloatingPopup(p.x, p.y - 52, '¡PARADÓN! 🧤', P.orangeLight);
          showToast('🧤 ¡PARADÓN DEL ARQUERO!', 'amber', 1100);
          return;
        }
      }

      if (distBall < 36 && b.z < 55) {
        if (!b.owner) {
          b.owner = p;
          game.curveForce = 0;
          game.thunderBall = false;
          setBallFireState(false);
          if (p.team === 'home') {
            game.controlledIdx = idx;
            updateControlledHUD();
          }
        } else if (b.owner.team !== p.team) {
          if (b.owner.team === 'home' && game.homeBuff.type === 'shield') {
            p.stunTimer = 1.8;
            triggerPlayerSquash(p, 1.3, 0.72);
            sound.playShieldBlock();
            spawnBurst(p.x, p.y, P.tealLight, 15);
            spawnShockwave(p.x, p.y, P.tealLight, 0.3, 1.5);
          } else {
            const prev = b.owner;
            prev.stealCooldown = 0.65;
            b.owner = p;
            sound.playPass();
            if (p.team === 'home') {
              game.controlledIdx = idx;
              spawnFloatingPopup(p.x, p.y - 46, '¡ROBO!', P.tealLight);
            }
            updateControlledHUD();
          }
        }
      }
    }
  });

  // Update Ball Physics
  const b = game.ball;
  if (b.owner) {
    const op = b.owner;
    b.x = op.x + op.facingX * 26;
    b.y = op.y + op.facingY * 22;
    b.z = 0;
    b.vx = op.vx;
    b.vy = op.vy;
    b.vz = 0;
  } else {
    if (game.curveForce !== 0) b.vy += game.curveForce * dt;
    if (game.thunderBall) {
      game.players.forEach((p) => {
        if (p.team === 'away' && p.stunTimer <= 0 && Math.hypot(p.x - b.x, p.y - b.y) < 92) {
          p.stunTimer = 1.5;
          triggerPlayerSquash(p, 1.3, 0.72);
          sound.playShieldBlock();
          spawnBurst(p.x, p.y, 0x00f0ff, 12);
        }
      });
    }

    b.vz -= 520 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    if (b.z < 0) {
      b.z = 0;
      const impactVz = Math.abs(b.vz);
      if (impactVz > 55) {
        sound.playBounce(Math.min(1, impactVz / 240));
        triggerBallSquash(Math.min(0.32, impactVz / 600), 0);
        spawnShockwave(b.x, b.y + 6, P.creamLight, 0.22, 0.9);
      }
      b.vz = impactVz > 35 ? -b.vz * 0.55 : 0;
      b.vx *= 0.985;
      b.vy *= 0.985;
    }

    const ballSpd = Math.hypot(b.vx, b.vy);
    if (game.ballOnFire) {
      game.trailTimer -= dt;
      if (game.trailTimer <= 0) {
        spawnFireOrCurveTrail();
        game.trailTimer = 0.022;
      }
      if (ballSpd < 220) setBallFireState(false);
    }

    const wallSpark = MAP_THEMES[state.mapTheme].wallSparkColor;

    // Top / Bottom wall ricochets
    if (b.y < -HALF_H + 12) {
      b.y = -HALF_H + 12;
      b.vy = Math.abs(b.vy) * 0.9;
      triggerBallSquash(0.28, Math.PI / 2);
      sound.playWallHit();
      spawnBurst(b.x, b.y, wallSpark, 7);
    } else if (b.y > HALF_H - 12) {
      b.y = HALF_H - 12;
      b.vy = -Math.abs(b.vy) * 0.9;
      triggerBallSquash(0.28, Math.PI / 2);
      sound.playWallHit();
      spawnBurst(b.x, b.y, wallSpark, 7);
    }

    // Goals or Endline wall ricochets + Deformable Net Impulse!
    const inGoalMouth = Math.abs(b.y) < GOAL_H / 2 - 8 && b.z < 112;
    if (b.x > HALF_W) {
      if (inGoalMouth) {
        game.homeScore++;
        game.lastGoalScoringTeam = 'home';
        game.pausedForGoal = 2.05;
        cameraShake = 16;
        cameraZoomPunch = 0.11;
        goalNets.rightHitY = b.y;
        goalNets.rightVel = 460 + Math.min(340, Math.abs(b.vx) * 0.35);

        sound.playGoal(game.ballOnFire);
        updateScoreboardHUD();
        showToast(game.ballOnFire ? '🔥⚽ ¡GOLAZO EN LLAMAS!' : '⚽ ¡GOLAZO DE TU EQUIPO!', game.ballOnFire ? 'fire' : 'amber', 1850);
        spawnFloatingPopup(HALF_W - 40, b.y - 30, '¡GOLAZO! ⚽', P.orangeLight);
        spawnBurst(b.x, b.y, game.ballOnFire ? 0xff6b00 : P.orangeLight, 34);
        spawnShockwave(b.x, b.y, P.orangeLight, 0.55, 3.2);
        spawnGoalConfetti(HALF_W - 10, b.y, -1);
      } else {
        b.x = HALF_W - 12;
        b.vx = -Math.abs(b.vx) * 0.88;
        triggerBallSquash(0.3, 0);
        sound.playWallHit();
        spawnBurst(b.x, b.y, wallSpark, 7);
      }
    } else if (b.x < -HALF_W) {
      if (inGoalMouth) {
        game.awayScore++;
        game.lastGoalScoringTeam = 'away';
        game.pausedForGoal = 2.05;
        cameraShake = 14;
        cameraZoomPunch = 0.08;
        goalNets.leftHitY = b.y;
        goalNets.leftVel = 440 + Math.min(320, Math.abs(b.vx) * 0.35);

        sound.playConcedeGoal();
        updateScoreboardHUD();
        showToast('😱 ¡GOL DEL RIVAL!', 'pink', 1850);
        spawnFloatingPopup(-HALF_W + 40, b.y - 30, '¡GOL RIVAL!', P.redLight);
        spawnBurst(b.x, b.y, P.red, 30);
        spawnShockwave(b.x, b.y, P.red, 0.5, 2.8);
        spawnGoalConfetti(-HALF_W + 10, b.y, 1);
      } else {
        b.x = -HALF_W + 12;
        b.vx = Math.abs(b.vx) * 0.88;
        triggerBallSquash(0.3, 0);
        sound.playWallHit();
        spawnBurst(b.x, b.y, wallSpark, 7);
      }
    }
  }

  syncBallVisuals(dt);
  updateCamera(dt);

  benchRefreshAcc += dt;
  if (benchRefreshAcc >= 0.8) {
    benchRefreshAcc = 0;
    renderLiveBench();
  }
}

// ==========================================================
// 9. RESIZE, FULLSCREEN, MAP SWITCHER & LIVE SOUND MENU
// ==========================================================
function resizePixi(): void {
  if (!app) return;
  const container = $('pixi-container');
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || 360;
  app.renderer.resize(w, h);
  updateCamera(1);
}

function setMapTheme(theme: MapThemeId): void {
  if (!MAP_THEMES[theme]) return;
  state.mapTheme = theme;
  sound.playUiClick();
  if (isPixiReady) {
    rebuildStadiumPixi();
    showToast(`🏟️ ARENA: ${MAP_THEMES[theme].label.toUpperCase()}`, 'amber', 1300);
  }
}

function updateOrientationUI(): void {
  const isPortrait = window.innerHeight > window.innerWidth;
  const isMobileWidth = Math.min(window.innerWidth, window.innerHeight) <= 768;
  $('portrait-tip').classList.toggle('hidden', !(game.running && isPortrait && isMobileWidth));
}

function initSoundMenuUI(): void {
  const btnMenu = $('btn-sound-menu');
  const popover = $('sound-popover');
  const btnMute = $('btn-mute-toggle');
  const iconEl = $('btn-sound-icon');
  const sliderMusic = $('slider-music-vol') as HTMLInputElement;
  const sliderSfx = $('slider-sfx-vol') as HTMLInputElement;
  const lblMusic = $('lbl-music-vol');
  const lblSfx = $('lbl-sfx-vol');

  const syncAudioUI = () => {
    const prefs = sound.getPrefs();
    const mPct = Math.round(prefs.musicVolume * 100);
    const sPct = Math.round(prefs.sfxVolume * 100);
    sliderMusic.value = String(mPct);
    sliderSfx.value = String(sPct);
    lblMusic.textContent = `${mPct}%`;
    lblSfx.textContent = `${sPct}%`;

    const effectivelyMuted = prefs.muted || (mPct === 0 && sPct === 0);
    iconEl.textContent = effectivelyMuted ? '🔇' : sPct < 40 ? '🔉' : '🔊';
    btnMute.textContent = prefs.muted ? '🔇 Silenciado' : '🔊 Activo';
    btnMute.className = prefs.muted
      ? 'px-2.5 py-1 rounded-lg bg-[#f55653] text-[#ffedc9] font-black text-[11px] kw-pill'
      : 'px-2.5 py-1 rounded-lg bg-[#fec163] text-[#2b1430] font-black text-[11px] kw-pill';
  };

  sound.onChange(syncAudioUI);
  syncAudioUI();

  btnMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.unlock();
    sound.playUiClick();
    popover.classList.toggle('hidden');
  });

  popover.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => popover.classList.add('hidden'));

  btnMute.addEventListener('click', () => {
    sound.unlock();
    const muted = sound.toggleMute();
    if (!muted) sound.playUiClick();
  });

  sliderMusic.addEventListener('input', () => {
    sound.unlock();
    sound.setMusicVolume(Number(sliderMusic.value) / 100);
  });

  sliderSfx.addEventListener('input', () => {
    sound.unlock();
    sound.setSfxVolume(Number(sliderSfx.value) / 100);
  });
  sliderSfx.addEventListener('change', () => {
    sound.playPass();
  });
}

function bindEventsAndBoot(): void {
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab') || 'arena'));
  });

  $('btn-play-next-league').addEventListener('click', () => {
    ($('match-mode-select') as HTMLSelectElement).value = 'league';
    switchTab('arena');
    startMatch();
  });

  window.addEventListener('resize', () => {
    resizePixi();
    updateOrientationUI();
  });
  window.addEventListener('orientationchange', () =>
    window.setTimeout(() => {
      resizePixi();
      updateOrientationUI();
    }, 180),
  );

  const arenaWrapper = $('arena-wrapper');
  const btnFull = $('btn-fullscreen');
  const btnLandscape = $('btn-landscape-mode');

  const updateFullLabel = () => {
    const isFull = Boolean(document.fullscreenElement) || arenaWrapper.classList.contains('pseudo-fullscreen');
    btnFull.textContent = isFull ? '✕ Salir' : '⛶ Full';
    window.setTimeout(() => {
      resizePixi();
      updateOrientationUI();
    }, 120);
  };

  const enterLandscapeFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        const anyWrap = arenaWrapper as HTMLElement & { webkitRequestFullscreen?: () => void };
        if (arenaWrapper.requestFullscreen) await arenaWrapper.requestFullscreen();
        else if (anyWrap.webkitRequestFullscreen) anyWrap.webkitRequestFullscreen();
        else arenaWrapper.classList.add('pseudo-fullscreen');
      }
      const anyOrientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
      if (anyOrientation && anyOrientation.lock) {
        await anyOrientation.lock('landscape');
      }
    } catch {
      arenaWrapper.classList.add('pseudo-fullscreen');
      if (window.innerHeight > window.innerWidth) {
        showToast('📱 Gira tu teléfono en horizontal', 'amber', 1800);
      }
    }
    updateFullLabel();
  };

  const exitFullscreenAndUnlock = () => {
    const anyOrientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
    if (anyOrientation && anyOrientation.unlock) {
      try {
        anyOrientation.unlock();
      } catch {
        // ignore
      }
    }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    arenaWrapper.classList.remove('pseudo-fullscreen');
    updateFullLabel();
  };

  btnLandscape.addEventListener('click', () => {
    const isFull = Boolean(document.fullscreenElement) || arenaWrapper.classList.contains('pseudo-fullscreen');
    if (isFull && window.innerWidth > window.innerHeight) exitFullscreenAndUnlock();
    else enterLandscapeFullscreen();
  });
  $('btn-portrait-tip').addEventListener('click', enterLandscapeFullscreen);
  btnFull.addEventListener('click', () => {
    if (document.fullscreenElement || arenaWrapper.classList.contains('pseudo-fullscreen')) exitFullscreenAndUnlock();
    else enterLandscapeFullscreen();
  });
  document.addEventListener('fullscreenchange', updateFullLabel);
  $('btn-toggle-touch').addEventListener('click', () => {
    sound.playUiClick();
    $('touch-controls-layer').classList.toggle('hidden');
  });

  // Map selectors
  $('map-select').addEventListener('change', (e) => {
    setMapTheme((e.target as HTMLSelectElement).value as MapThemeId);
  });
  document.querySelectorAll<HTMLButtonElement>('.map-pick-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-pick-map') as MapThemeId;
      if (m) setMapTheme(m);
    });
  });
  $('btn-quick-map').addEventListener('click', () => {
    const nextIdx = (MAP_ORDER.indexOf(state.mapTheme) + 1) % MAP_ORDER.length;
    setMapTheme(MAP_ORDER[nextIdx]!);
  });

  // 360° Touch Joystick
  const joyZone = $('joystick-zone');
  const joyKnob = $('joystick-knob');
  let joyPointerId: number | null = null;

  const updateJoystick = (clientX: number, clientY: number) => {
    const rect = joyZone.getBoundingClientRect();
    const maxRadius = rect.width * 0.36;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    input.joyX = dx / maxRadius;
    input.joyY = dy / maxRadius;
  };

  const resetJoystick = () => {
    joyPointerId = null;
    joyKnob.style.transform = 'translate(0px, 0px)';
    input.joyX = 0;
    input.joyY = 0;
  };

  joyZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    joyPointerId = e.pointerId;
    joyZone.setPointerCapture(e.pointerId);
    updateJoystick(e.clientX, e.clientY);
  });
  joyZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    updateJoystick(e.clientX, e.clientY);
  });
  joyZone.addEventListener('pointerup', (e) => {
    if (e.pointerId === joyPointerId) resetJoystick();
  });
  joyZone.addEventListener('pointercancel', (e) => {
    if (e.pointerId === joyPointerId) resetJoystick();
  });

  const btnPass = $('btn-pass');
  const btnShoot = $('btn-shoot');
  const btnTurbo = $('btn-turbo');

  btnPass.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btnPass.classList.add('pressed');
    doPassOrSwitch();
  });
  btnPass.addEventListener('pointerup', () => btnPass.classList.remove('pressed'));
  btnPass.addEventListener('pointercancel', () => btnPass.classList.remove('pressed'));

  btnShoot.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btnShoot.classList.add('pressed');
    startShotCharge();
  });
  btnShoot.addEventListener('pointerup', (e) => {
    e.preventDefault();
    btnShoot.classList.remove('pressed');
    releaseShotCharge();
  });
  btnShoot.addEventListener('pointercancel', () => {
    btnShoot.classList.remove('pressed');
    releaseShotCharge();
  });

  btnTurbo.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btnTurbo.classList.add('pressed');
    input.turbo = true;
  });
  btnTurbo.addEventListener('pointerup', () => {
    btnTurbo.classList.remove('pressed');
    input.turbo = false;
  });
  btnTurbo.addEventListener('pointercancel', () => {
    btnTurbo.classList.remove('pressed');
    input.turbo = false;
  });

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && game.running) {
      e.preventDefault();
    }
    if (e.code === 'KeyM' && !e.repeat) {
      const muted = sound.toggleMute();
      showToast(muted ? '🔇 AUDIO SILENCIADO' : '🔊 AUDIO ACTIVADO', 'amber', 900);
      return;
    }
    if (input.keys[e.code]) return;
    input.keys[e.code] = true;
    if (e.code === 'KeyJ' || e.code === 'KeyX') doPassOrSwitch();
    if (e.code === 'KeyK' || e.code === 'Space') startShotCharge();
  });

  window.addEventListener('keyup', (e) => {
    input.keys[e.code] = false;
    if (e.code === 'KeyK' || e.code === 'Space') releaseShotCharge();
  });

  $('btn-start-match').addEventListener('click', startMatch);
  $('btn-start-landscape').addEventListener('click', async () => {
    await enterLandscapeFullscreen();
    startMatch();
  });

  initSoundMenuUI();
  updateHeaderStats();
  renderRoster();
  renderLeague();
  renderLiveBench();
  initPixi();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindEventsAndBoot);
} else {
  bindEventsAndBoot();
}
