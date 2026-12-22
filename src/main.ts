import '@fontsource/lilita-one';
import './style.css';
import * as PIXI from 'pixi.js';
import { sound } from './audio/soundEngine';
import {
  DEFAULT_ROSTER,
  DEFAULT_WORLD_LEAGUE,
  ELEMENTS,
  getElementMultiplier,
  loadSavedProgress,
  persistProgress,
  SUPER_TECHNIQUES,
  xpForNextLevel,
  type ElementId,
  type MatchFormat,
  type RoleId,
  type RosterMember,
  type StatKey,
  type SuperTechnique,
  type WorldLeagueTeam,
} from './data/arcadeData';
import {
  getHeroTexture,
  initHeroGLBBridge,
  isHeroReady,
  updateAndRenderGLBHeroes,
  type HeroRenderEntity,
} from './render/heroBridge';
import { SoccerBallView } from './render/ballView';
import {
  getBakedFruitTexture,
  getKitchenPropTexture,
  onKitchenAssetsReady,
  preloadKitchenWarAssets,
} from './render/kitchenAssets';
import { KickFx, type KickTier } from './render/kickFx';
import { SKILL_MOVES, SKILL_RATE, skillMotion, type ActiveSkill, type SkillId } from './data/skillMoves';
import { K, SIZE } from './render/actor';
import { World3D } from './render/world3d';
import { P } from './render/palette';
import { buildSurroundings, updateCrowd, type Fan } from './render/surroundings';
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
import {
  addComboAction,
  createComboState,
  getBallChargeColor,
  getBallChargeMultiplier,
  getStyleRank,
  MegaStrikeManager,
  resetCombo,
  showAnimeCutIn,
  triggerMicroSlowMo,
  updateComboTimers,
} from './systems/arcadeSystems';
import { ArenaHazardSystem } from './systems/arenaHazards';

const MATCH_DURATION = 95;
const MAP_ORDER: MapThemeId[] = ['clasica', 'selva', 'despensa', 'cyberpunk'];

interface PlayerVisual {
  root: PIXI.Container;
  shadow: PIXI.Graphics;
  ring: PIXI.Graphics;
  dribbleRing: PIXI.Graphics;
  aimArrow: PIXI.Graphics;
  spiritBarBg: PIXI.Graphics;
  spiritBarFill: PIXI.Graphics;
  captainTag: PIXI.Text | null;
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
  /** Shirt and trim colours, for the 3D kits. */
  kit: [number, number];
  slotIdx: number;
  rosterRef: RosterMember;
  role: RoleId;
  isCaptain: boolean;
  element: ElementId;
  spirit: number;
  maxSpirit: number;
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
  dribbleTimer: number;
  dribbleCooldown: number;
  /** Captured dribble under way while dribbleTimer runs, and the acceleration that follows it. */
  skill: ActiveSkill | null;
  skillTech: SuperTechnique | null;
  burstTimer: number;
  bodyCheckTimer: number;
  slideTimer: number;
  slideCooldown: number;
  slideDirX: number;
  slideDirY: number;
  slideTrailAcc: number;
  diveAnim: number;
  diveDir: number;
  stunTimer: number;
  stealCooldown: number;
  aiSuperCooldown: number;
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
  lastTouchTeam: 'home' | 'away' | null;
  lastPassTime: number;
  shotDamage: number;
  shotElement: ElementId;
  isSuperShot: boolean;
  hiddenForMega: boolean;
  squash: number;
  squashAngle: number;
  prevVx: number;
  prevVy: number;
  root: PIXI.Container;
  ballView: SoccerBallView;
  chargeHalo: PIXI.Graphics;
  flameAura: PIXI.Graphics;
  shadow: PIXI.Graphics;
  airReticle: PIXI.Graphics;
}

interface FieldItem {
  type: 'coffee' | 'shield' | 'bomb' | 'ice';
  label: string;
  color: number;
  icon: string;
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
// 1. PERSISTENT GAME STATE (RPG, CAPTAINS, TECHNIQUES, WORLD CUP)
// ==========================================================
const saved = loadSavedProgress();

const state = {
  pe: saved?.pe ?? 160,
  round: saved?.round ?? 1,
  mapTheme: 'clasica' as MapThemeId,
  format: '5v5' as MatchFormat,
  roster: (saved?.roster ?? structuredClone(DEFAULT_ROSTER)) as RosterMember[],
  league: (saved?.league ?? structuredClone(DEFAULT_WORLD_LEAGUE)) as WorldLeagueTeam[],
  currentOpponentIdx: saved?.currentOpponentIdx ?? 1,
};

function saveState(): void {
  persistProgress({
    pe: state.pe,
    round: state.round,
    currentOpponentIdx: state.currentOpponentIdx,
    roster: state.roster,
    league: state.league,
  });
}

// ==========================================================
// 2. ENGINE & MODULAR ARCADE SYSTEMS
// ==========================================================
let app: PIXI.Application | null = null;
let world: PIXI.Container | null = null;
let skyLayer: PIXI.Container | null = null;
let pitchLayer: PIXI.Container | null = null;
let pitchSprite: PIXI.Sprite | null = null;
let apronDecorLayer: PIXI.Container | null = null;
let shadowLayer: PIXI.Container | null = null;
let entityLayer: PIXI.Container | null = null;
let fxLayer: PIXI.Container | null = null;
let weatherLayer: PIXI.Container | null = null;
let isPixiReady = false;

let weatherParticles: WeatherParticle[] = [];
let drones: HoverDrone[] = [];
let apronDisplayObjects: PIXI.DisplayObject[] = [];
let fans: Fan[] = [];
let kickFx: KickFx | null = null;

/** The flat 2D view stays available for devices that cannot keep up with the 3D one. */
const VIEW_KEY = 'striker-office-view';
const use3D = localStorage.getItem(VIEW_KEY) !== '2d';
let world3d: World3D | null = null;
let decalLayer: PIXI.Container | null = null;
let simDt = 0;
const phoneLayout = matchMedia('(max-width: 1023px), (max-height: 560px)');
let paused = false;
let replayActive = false;

const hazardSystem = new ArenaHazardSystem();
const megaManager = new MegaStrikeManager();
const comboState = createComboState();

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
  awaySuperMeter: 30,
  controlledIdx: 0,
  ball: null as BallState | null,
  players: [] as MatchPlayer[],
  items: [] as FieldItem[],
  itemSpawnTimer: 5.0,
  particles: [] as FxParticle[],
  freezeAwayTimer: 0,
  homeBuff: { type: null as 'coffee' | 'shield' | null, timer: 0 },
  chargingShot: false,
  chargeValue: 0,
  curveForce: 0,
  stunBallRadius: 0,
  ballOnFire: false,
  ballTrailColor: 0xff6b00,
  matchGoalsScored: 0,
};

const input = {
  keys: {} as Record<string, boolean>,
  joyX: 0,
  joyY: 0,
  turbo: false,
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ==========================================================
// 3. UI TABS, RPG ROSTER, CAPTAIN & WORLD FIGHTERS CUP
// ==========================================================
function updateHeaderStats(): void {
  $('header-pe').textContent = String(state.pe);
  $('team-pe-display').textContent = String(state.pe);
  const myTeam = state.league.find((t) => t.id === 'home');
  $('header-pts').textContent = String(myTeam ? myTeam.pts : 0);
  $('header-format-tag').textContent = `WORLD ${state.format}`;
}

function populateRivalSelect(): void {
  const sel = $('rival-select') as HTMLSelectElement;
  if (!sel) return;
  sel.innerHTML = state.league
    .map((t, idx) =>
      idx === 0
        ? ''
        : `<option value="${idx}" ${idx === state.currentOpponentIdx ? 'selected' : ''}>${t.flag} ${t.name}</option>`,
    )
    .join('');
}

function getActiveOpponent(): WorldLeagueTeam {
  const mode = ($('match-mode-select') as HTMLSelectElement)?.value ?? 'league';
  if (mode === 'friendly') {
    const picked = Number(($('rival-select') as HTMLSelectElement)?.value || state.currentOpponentIdx);
    return state.league[picked] || state.league[1]!;
  }
  return state.league[state.currentOpponentIdx] || state.league[1]!;
}

function renderRoster(): void {
  const grid = $('roster-grid');
  grid.innerHTML = '';

  const shotTechs = Object.values(SUPER_TECHNIQUES).filter((t) => t.category === 'shot');
  const dribTechs = Object.values(SUPER_TECHNIQUES).filter((t) => t.category === 'dribble');
  const keeperTechs = Object.values(SUPER_TECHNIQUES).filter((t) => t.category === 'keeper');
  const megaTechs = Object.values(SUPER_TECHNIQUES).filter((t) => t.category === 'mega');

  state.roster.forEach((p) => {
    const elem = ELEMENTS[p.element];
    const nextXp = xpForNextLevel(p.level);
    const xpPct = Math.min(100, Math.round((p.xp / nextXp) * 100));

    const card = document.createElement('div');
    card.className = `rounded-2xl p-4 kw-card space-y-2.5 ${
      p.isCaptain ? 'border-[#facc15] ring-2 ring-[#facc15]/40' : p.starter ? 'border-[#fec163]' : 'opacity-90 border-[#ffd58b]/40'
    }`;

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
        <div class="flex-1 h-2 bg-[#1c0c20] rounded-full overflow-hidden border border-[#ffd58b]/40">
          <div class="h-full ${s.color}" style="width:${p[s.key]}%"></div>
        </div>
        <span class="w-6 text-right font-black text-[#ffedc9]">${p[s.key]}</span>
        <button data-train="${p.id}:${s.key}" class="px-2 py-0.5 rounded-lg bg-[#fec163] hover:brightness-105 text-[#2b1430] font-black text-[10px] kw-pill disabled:opacity-35" ${
          state.pe < 20 || p[s.key] >= 99 ? 'disabled' : ''
        }>+2 (20)</button>
      </div>
    `,
      )
      .join('');

    const buildTechOptions = (list: typeof shotTechs, currentId: string) =>
      list
        .map((t) => {
          const locked = p.level < t.unlockLevel;
          const eIcon = ELEMENTS[t.element].icon;
          return `<option value="${t.id}" ${t.id === currentId ? 'selected' : ''} ${locked ? 'disabled' : ''}>${eIcon} ${t.name}${t.skill ? ` · ${SKILL_MOVES[t.skill].label}` : ''} ${
            locked ? `(Nv.${t.unlockLevel})` : ''
          }</option>`;
        })
        .join('');

    const specialSlotHtml =
      p.pos === 'POR'
        ? `
        <div>
          <label class="text-[10px] font-black text-[#9fd8cb] uppercase">🧤 Supertécnica de Parada</label>
          <select data-tech="${p.id}:keeperTechId" class="mt-0.5 w-full bg-[#1c0c20] border border-[#9fd8cb]/60 rounded-lg px-2 py-1 text-[11px] font-bold text-[#ffedc9]">
            ${buildTechOptions(keeperTechs, p.keeperTechId)}
          </select>
        </div>`
        : `
        <div>
          <label class="text-[10px] font-black text-[#facc15] uppercase">👑 Megatiro Multibola (si es Capitán)</label>
          <select data-tech="${p.id}:megaTechId" class="mt-0.5 w-full bg-[#1c0c20] border border-[#facc15]/60 rounded-lg px-2 py-1 text-[11px] font-bold text-[#ffedc9]">
            ${buildTechOptions(megaTechs, p.megaTechId)}
          </select>
        </div>`;

    card.innerHTML = `
      <div class="flex items-center justify-between gap-1">
        <div class="flex items-center gap-2">
          <span class="w-8 h-8 rounded-lg bg-[#fec163] text-[#2b1430] kw-pill flex items-center justify-center font-black text-xs">#${p.num}</span>
          <div>
            <div class="font-kitchen text-[#ffedc9] text-base tracking-wide flex items-center gap-1">
              ${p.isCaptain ? '👑' : ''} ${p.name} ${p.hero ? '⭐' : ''}
            </div>
            <div class="text-[11px] font-bold text-[#ffd58b]/80 flex items-center gap-1.5">
              <span>${p.pos}</span> •
              <span>${elem.icon} ${elem.label}</span> •
              <span class="text-[#c2d368]">NV.${p.level}</span>
            </div>
          </div>
        </div>
        <div class="flex flex-col items-end gap-1">
          <button data-swap="${p.id}" class="px-2 py-0.5 rounded-lg bg-[#1c0c20] hover:bg-[#4a2252] border border-[#ffd58b]/60 text-[10px] font-black text-[#ffedc9]">
            ${p.starter ? 'Titular ✓' : 'A Titular'}
          </button>
          ${
            !p.isCaptain && p.pos !== 'POR'
              ? `<button data-captain="${p.id}" class="px-2 py-0.5 rounded-lg bg-[#facc15]/20 hover:bg-[#facc15]/40 border border-[#facc15] text-[10px] font-black text-[#facc15]">👑 Hacer Capitán</button>`
              : p.isCaptain
                ? `<span class="text-[10px] font-black text-[#facc15]">👑 CAPITÁN</span>`
                : ''
          }
        </div>
      </div>

      <!-- RPG XP Bar (Ganbare! Super Strikers / Inazuma) -->
      <div class="bg-[#1c0c20]/90 rounded-lg px-2.5 py-1.5 border border-[#c2d368]/30">
        <div class="flex justify-between text-[10px] font-black text-[#c2d368] mb-0.5">
          <span>EXP NIVEL ${p.level}</span>
          <span>${p.xp} / ${nextXp} XP</span>
        </div>
        <div class="w-full h-1.5 bg-black/60 rounded-full overflow-hidden">
          <div class="h-full bg-gradient-to-r from-[#9fd8cb] to-[#c2d368]" style="width:${xpPct}%"></div>
        </div>
      </div>

      <div class="space-y-1">${statRows}</div>

      <!-- Equippable Super Techniques -->
      <div class="pt-1 border-t border-[#ffd58b]/20 space-y-1.5">
        <div>
          <label class="text-[10px] font-black text-[#fa9551] uppercase">🔥 Supertécnica de Tiro</label>
          <select data-tech="${p.id}:shotTechId" class="mt-0.5 w-full bg-[#1c0c20] border border-[#fa9551]/60 rounded-lg px-2 py-1 text-[11px] font-bold text-[#ffedc9]">
            ${buildTechOptions(shotTechs, p.shotTechId)}
          </select>
        </div>
        <div>
          <label class="text-[10px] font-black text-[#f472b6] uppercase">🌀 Regate / Truco Callejero</label>
          <select data-tech="${p.id}:dribbleTechId" class="mt-0.5 w-full bg-[#1c0c20] border border-[#f472b6]/60 rounded-lg px-2 py-1 text-[11px] font-bold text-[#ffedc9]">
            ${buildTechOptions(dribTechs, p.dribbleTechId)}
          </select>
        </div>
        ${specialSlotHtml}
      </div>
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
        saveState();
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

  grid.querySelectorAll<HTMLButtonElement>('[data-captain]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-captain'));
      state.roster.forEach((r) => {
        r.isCaptain = r.id === id;
        if (r.isCaptain) r.starter = true;
      });
      const cap = state.roster.find((r) => r.isCaptain);
      if (cap) {
        state.league[0]!.captainName = cap.name;
        showToast(`👑 ${cap.name.toUpperCase()} ES EL NUEVO CAPITÁN`, 'amber', 1400);
      }
      sound.playUpgrade();
      saveState();
      syncTeamToPixi();
      renderRoster();
      renderLiveBench();
    });
  });

  grid.querySelectorAll<HTMLSelectElement>('[data-tech]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const attr = sel.getAttribute('data-tech');
      if (!attr) return;
      const [idStr, field] = attr.split(':') as [string, 'shotTechId' | 'dribbleTechId' | 'keeperTechId' | 'megaTechId'];
      const player = state.roster.find((x) => x.id === Number(idStr));
      if (player) {
        player[field] = sel.value;
        sound.playUiClick();
        saveState();
        showToast(`⚡ TÉCNICA EQUIPADA EN ${player.name.toUpperCase()}`, 'cyan', 1100);
      }
    });
  });
}

function toggleStarter(playerId: number): void {
  const target = state.roster.find((p) => p.id === playerId);
  if (!target || target.pos === 'POR') return;

  if (target.starter) {
    const sub = state.roster.find((p) => !p.starter && p.pos !== 'POR');
    if (!sub) return;
    target.starter = false;
    if (target.isCaptain) {
      target.isCaptain = false;
      sub.isCaptain = true;
    }
    sub.starter = true;
    sub.stamina = Math.min(100, sub.stamina + 25);
    sound.playSub();
  } else {
    const starters = state.roster.filter((p) => p.starter && p.pos !== 'POR' && !p.isCaptain);
    starters.sort((a, b) => a.stamina - b.stamina);
    if (starters.length > 0) {
      starters[0]!.starter = false;
      target.starter = true;
      target.stamina = 100;
      sound.playSub();
      showToast(`🔄 CAMBIO: Entra ${target.name}`, 'cyan', 1500);
    }
  }
  saveState();
  syncTeamToPixi();
  renderRoster();
  renderLiveBench();
}

/** Bench tap: the player takes the place of the most tired outfielder on the pitch (or of the lone Captain). */
function enterPitch(playerId: number): void {
  const target = state.roster.find((r) => r.id === playerId);
  if (!target || target.pos === 'POR') return;
  const onPitch = state.roster.filter(
    (r) => r.pos !== 'POR' && game.players.some((mp) => mp.team === 'home' && mp.rosterRef.id === r.id),
  );
  const out = onPitch.filter((r) => !r.isCaptain).sort((a, b) => a.stamina - b.stamina)[0] ?? onPitch[0];
  if (!out) return;

  if (out.isCaptain) {
    out.isCaptain = false;
    target.isCaptain = true;
    state.league[0]!.captainName = target.name;
  }
  out.starter = target.starter;
  target.starter = true;
  target.stamina = 100;
  // Line-ups follow roster order, so trade places to decide who plays in small formats.
  const i = state.roster.indexOf(target);
  const j = state.roster.indexOf(out);
  state.roster[i] = out;
  state.roster[j] = target;

  sound.playSub();
  showToast(`🔄 CAMBIO: Entra ${target.name}`, 'cyan', 1500);
  saveState();
  syncTeamToPixi();
  renderRoster();
  renderLiveBench();
}

function renderLiveBench(): void {
  const strip = $('live-bench-strip');
  strip.innerHTML = '';
  state.roster.forEach((p) => {
    const matchPl = game.players.find((mp) => mp.team === 'home' && mp.rosterRef.id === p.id);
    const inPitch = Boolean(matchPl);
    const spVal = matchPl ? Math.round(matchPl.spirit) : 100;

    const btn = document.createElement('button');
    btn.className = `text-left p-2 rounded-xl border-2 transition text-[11px] ${
      inPitch
        ? 'bg-[#1c0c20] border-[#9fd8cb]/75 hover:border-[#fec163]'
        : 'bg-[#3b1c40] border-[#fa9551]/70 hover:bg-[#4a2252]'
    }`;
    const stamColor = p.stamina > 55 ? 'bg-[#9fd8cb]' : p.stamina > 25 ? 'bg-[#fec163]' : 'bg-[#f55653]';
    const elem = ELEMENTS[p.element];

    btn.innerHTML = `
      <div class="flex items-center justify-between font-black">
        <span class="truncate text-[#ffedc9]">${p.isCaptain ? '👑 ' : ''}${elem.icon} ${p.name.split(' ')[0]}</span>
        <span class="text-[10px] ${inPitch ? 'text-[#c2d368]' : 'text-[#fec163]'}">Nv.${p.level}</span>
      </div>
      <div class="mt-1 h-1.5 w-full bg-black/50 rounded-full overflow-hidden">
        <div class="h-full ${stamColor}" style="width:${Math.round(p.stamina)}%"></div>
      </div>
      <div class="mt-1 flex justify-between text-[10px] ${inPitch ? 'text-[#ffd58b]/80' : 'text-[#fec163] font-black'}">
        <span>${inPitch ? `SP ${spVal}` : '↑ Entrar'}</span>
        <span>${p.pos}</span>
      </div>
    `;
    btn.addEventListener('click', () => {
      if (!inPitch) {
        enterPitch(p.id);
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
    .map((t, idx) => {
      const elem = ELEMENTS[t.element];
      return `
    <tr class="${t.id === 'home' ? 'bg-[#fec163]/15 font-black' : ''}">
      <td class="py-2 px-2 font-black ${idx === 0 ? 'text-[#fec163]' : 'text-[#ffd58b]/70'}">${idx + 1}</td>
      <td class="py-2 px-2 text-[#ffedc9]">
        <span>${t.flag} ${t.name}</span>
        <span class="text-[10px] ml-1">${elem.icon}</span>
        ${t.id === 'home' ? '<span class="text-[10px] text-[#9fd8cb] ml-1">(TÚ)</span>' : ''}
      </td>
      <td class="py-2 px-2 hidden sm:table-cell text-[#ffd58b]/85 text-xs">👑 ${t.captainName}</td>
      <td class="py-2 px-2 text-center text-[#ffedc9]/80">${t.pj}</td>
      <td class="py-2 px-2 text-center text-[#c2d368]">${t.g}</td>
      <td class="py-2 px-2 text-center text-[#ffd58b]/70">${t.e}</td>
      <td class="py-2 px-2 text-center text-[#ff8a7a]">${t.p}</td>
      <td class="py-2 px-2 text-center text-[#ffedc9]/85">${t.gf - t.gc}</td>
      <td class="py-2 px-2 text-right font-black text-[#fec163]">${t.pts}</td>
    </tr>
  `;
    })
    .join('');
}

function applyResult(t1: WorldLeagueTeam, t2: WorldLeagueTeam, g1: number, g2: number): void {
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
  populateRivalSelect();
  saveState();
  renderLeague();
  updateHeaderStats();
}

function grantMatchXp(xpGain: number): number {
  let levelUps = 0;
  state.roster.forEach((r) => {
    const share = r.starter ? xpGain : Math.round(xpGain * 0.45);
    r.xp += share;
    while (r.xp >= xpForNextLevel(r.level) && r.level < 20) {
      r.xp -= xpForNextLevel(r.level);
      r.level += 1;
      r.vel = Math.min(99, r.vel + 2);
      r.tir = Math.min(99, r.tir + 2);
      r.pas = Math.min(99, r.pas + 2);
      r.fis = Math.min(99, r.fis + 2);
      levelUps++;
    }
  });
  if (levelUps > 0) {
    sound.playLevelUp();
  }
  saveState();
  return levelUps;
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
// 5. STADIUM, ELECTRIFIED FENCES, HAZARDS & CHARACTER VISUALS
// ==========================================================
function rebuildStadiumPixi(): void {
  if (!app || !skyLayer || !pitchLayer || !apronDecorLayer || !entityLayer || !weatherLayer || !fxLayer) return;

  hazardSystem.clear();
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
  app.renderer.background.alpha = world3d ? 0 : 1;

  if (world3d && decalLayer) {
    const pitch = buildPitchTexture(theme);
    world3d.setTheme(theme, (pitch.baseTexture.resource as PIXI.CanvasResource).source as HTMLCanvasElement);
    hazardSystem.mount(decalLayer, fxLayer);
    hazardSystem.resetMatch(theme);
    const air = buildBiomeWeather(theme, weatherLayer);
    weatherParticles = air.particles;
    drones = air.drones;
    return;
  }

  skyLayer.addChild(buildKitchenSkyBackdrop(theme));

  // Pitch canvases are large: free the previous arena's before building the next.
  pitchSprite?.destroy({ texture: true, baseTexture: true });
  pitchSprite = new PIXI.Sprite(buildPitchTexture(theme));
  pitchSprite.anchor.set(0.5);
  pitchLayer.addChild(pitchSprite);

  // Mount Electrified Perimeter Fence & Dynamic Biome Arena Traps!
  hazardSystem.mount(pitchLayer, fxLayer);
  hazardSystem.resetMatch(theme);

  const netG = new PIXI.Graphics();
  pitchLayer.addChild(netG);
  goalNets.netGraphics = netG;

  if (goalNets.topOverlayGraphics && goalNets.topOverlayGraphics.parent) {
    goalNets.topOverlayGraphics.parent.removeChild(goalNets.topOverlayGraphics);
  }
  const topGoalG = new PIXI.Graphics();
  topGoalG.zIndex = GOAL_H / 2; // sorts at the near post: players in front of it stay visible
  entityLayer.addChild(topGoalG);
  goalNets.topOverlayGraphics = topGoalG;
  updateAndDrawGoalNets(0, theme, goalNets);

  fans = buildSurroundings(theme, pitchLayer, apronDecorLayer);
  apronDisplayObjects = populateKitchenApronProps(theme, apronDecorLayer, entityLayer);

  const built = buildBiomeWeather(theme, weatherLayer);
  weatherParticles = built.particles;
  drones = built.drones;
}

function createPixiPlayerVisual(
  rosterItem: RosterMember,
  primaryHex: number,
  accentHex: number,
  isHome: boolean,
  isGK: boolean,
  isCaptain: boolean,
): PlayerVisual {
  const root = new PIXI.Container();

  const shadow = new PIXI.Graphics();
  shadow.beginFill(P.ink, 0.36);
  shadow.drawEllipse(0, 9, 21, 10.5);
  shadow.endFill();
  root.addChild(shadow);

  const ring = new PIXI.Graphics();
  ring.lineStyle(3.5, isHome ? P.orangeLight : P.redLight, 0.96);
  ring.drawEllipse(0, 8, 26, 13.5);
  ring.visible = false;
  root.addChild(ring);

  // Dribble Skill Dash Aura Ring
  const dribbleRing = new PIXI.Graphics();
  dribbleRing.lineStyle(4, ELEMENTS[rosterItem.element].color, 0.95);
  dribbleRing.beginFill(ELEMENTS[rosterItem.element].color, 0.22);
  dribbleRing.drawEllipse(0, 6, 32, 17);
  dribbleRing.endFill();
  dribbleRing.blendMode = PIXI.BLEND_MODES.ADD;
  dribbleRing.visible = false;
  root.addChild(dribbleRing);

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

  const torso = new PIXI.Graphics();
  torso.lineStyle(2.4, P.ink, 0.95);
  torso.beginFill(P.ink);
  torso.drawRoundedRect(-12, -10, 24, 12, 4);
  torso.endFill();

  torso.lineStyle(2.5, P.ink, 0.95);
  torso.beginFill(jCol);
  torso.drawRoundedRect(-14, -30, 28, 22, 6.5);
  torso.endFill();

  torso.lineStyle(0);
  torso.beginFill(isCaptain ? 0xfacc15 : trimCol, 0.95);
  torso.drawRoundedRect(-8, -30, 16, 4, 2);
  torso.endFill();
  body.addChild(torso);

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
    if (isHome || isCaptain) {
      head.lineStyle(1.5, P.ink, 0.9);
      head.beginFill(isCaptain ? 0xfacc15 : accentHex);
      head.drawRect(-12, -44, 24, 3.2);
      head.endFill();
    }
  }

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
  }

  // Captain Crown / Hero Tag
  let captainTag: PIXI.Text | null = null;
  if (isCaptain || rosterItem.hero) {
    const label = `${isCaptain ? '👑 ' : '★ '}${rosterItem.name.split(' ')[0]!.toUpperCase()}`;
    captainTag = new PIXI.Text(label, {
      fontFamily: '"Lilita One", system-ui, sans-serif',
      fontSize: 11.5,
      fill: isCaptain ? 0xfacc15 : trimCol,
      stroke: P.ink,
      strokeThickness: 4,
    });
    captainTag.anchor.set(0.5);
    captainTag.position.set(0, rosterItem.hero ? -94 : -66);
    root.addChild(captainTag);
  }

  // In-World Spirit Bar (Always visible on Goalkeepers & controlled player! Captain Tsubasa RONC style)
  const spiritBarBg = new PIXI.Graphics();
  spiritBarBg.beginFill(P.ink, 0.85);
  spiritBarBg.drawRoundedRect(-19, 20, 38, 6, 3);
  spiritBarBg.endFill();
  spiritBarBg.visible = isGK;
  root.addChild(spiritBarBg);

  const spiritBarFill = new PIXI.Graphics();
  spiritBarFill.visible = isGK;
  root.addChild(spiritBarFill);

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

  const shield = new PIXI.Graphics();
  shield.lineStyle(3, P.tealLight, 0.95);
  shield.beginFill(P.tealLight, 0.18);
  shield.drawCircle(0, -24, 31);
  shield.endFill();
  shield.blendMode = PIXI.BLEND_MODES.ADD;
  shield.visible = false;
  root.addChild(shield);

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

  if (world3d) {
    // Three.js draws the footballer and the marks on the floor; names, bars and status effects stay here.
    for (const part of [body, shadow, ring, aimArrow, dribbleRing, heroAura, glbSprite]) if (part) part.renderable = false;
    if (captainTag) captainTag.position.y = -74;
    dizzyGroup.position.y = -58;
    shield.position.y = -10;
    shield.scale.set(SIZE); ice.scale.set(SIZE);
  }

  entityLayer!.addChild(root);
  return {
    root,
    shadow,
    ring,
    dribbleRing,
    aimArrow,
    spiritBarBg,
    spiritBarFill,
    captainTag,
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

function drawPlayerSpiritBar(p: MatchPlayer, show: boolean): void {
  p.vis.spiritBarBg.visible = show;
  p.vis.spiritBarFill.visible = show;
  if (!show) return;
  const ratio = Math.max(0, Math.min(1, p.spirit / p.maxSpirit));
  const col = ratio < 0.22 ? 0xef4444 : ratio < 0.5 ? 0xfacc15 : p.role === 'POR' ? 0x38bdf8 : 0xa3e635;
  p.vis.spiritBarFill.clear();
  p.vis.spiritBarFill.beginFill(col, 0.96);
  p.vis.spiritBarFill.drawRoundedRect(-17.5, 21.2, Math.max(2, 35 * ratio), 3.6, 2);
  p.vis.spiritBarFill.endFill();
}

function createPixiBall(): void {
  const shadow = new PIXI.Graphics();
  shadow.beginFill(P.ink, 0.38);
  shadow.drawEllipse(0, 0, 14, 7.5);
  shadow.endFill();
  shadowLayer!.addChild(shadow);

  // Sega Soccer Slam Aerial Spotlight Reticle!
  const airReticle = new PIXI.Graphics();
  airReticle.beginFill(0xfacc15, 0.22);
  airReticle.drawEllipse(0, 0, 30, 16);
  airReticle.endFill();
  airReticle.lineStyle(3, 0xfacc15, 0.92);
  airReticle.drawEllipse(0, 0, 26, 14);
  airReticle.visible = false;
  shadowLayer!.addChild(airReticle);

  const root = new PIXI.Container();

  // Mario Strikers Charged Ball Charge Halo (Purple -> Pink -> Gold)
  const chargeHalo = new PIXI.Graphics();
  chargeHalo.beginFill(0xffffff, 0.5);
  chargeHalo.drawCircle(0, 0, 19);
  chargeHalo.endFill();
  chargeHalo.blendMode = PIXI.BLEND_MODES.ADD;
  chargeHalo.visible = false;
  root.addChild(chargeHalo);

  const flameAura = new PIXI.Graphics();
  flameAura.beginFill(0xff6b00, 0.58);
  flameAura.drawCircle(0, 0, 23);
  flameAura.beginFill(0xffea00, 0.68);
  flameAura.drawCircle(0, 0, 15);
  flameAura.endFill();
  flameAura.blendMode = PIXI.BLEND_MODES.ADD;
  flameAura.visible = false;
  root.addChild(flameAura);

  const ballView = new SoccerBallView();
  root.addChild(ballView);
  if (world3d) root.renderable = false;

  entityLayer!.addChild(root);

  game.ball = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    owner: null,
    lastTouchTeam: null,
    lastPassTime: 0,
    shotDamage: 16,
    shotElement: 'fire',
    isSuperShot: false,
    hiddenForMega: false,
    squash: 0,
    squashAngle: 0,
    prevVx: 0,
    prevVy: 0,
    root,
    ballView,
    chargeHalo,
    flameAura,
    shadow,
    airReticle,
  };
}

type Slot = { role: RoleId; x: number; y: number };

/** Home formation per format, goalkeeper included. 1v1 is a street duel with open goals. */
const HOME_SLOTS: Record<MatchFormat, Slot[]> = {
  '1v1': [{ role: 'DEL', x: -120, y: 0 }],
  '2v2': [
    { role: 'POR', x: -505, y: 0 },
    { role: 'DEL', x: -100, y: 0 },
  ],
  '3v3': [
    { role: 'POR', x: -505, y: 0 },
    { role: 'MED', x: -185, y: 120 },
    { role: 'DEL', x: -70, y: -40 },
  ],
  '4v4': [
    { role: 'POR', x: -505, y: 0 },
    { role: 'DEF', x: -315, y: -135 },
    { role: 'MED', x: -165, y: 145 },
    { role: 'DEL', x: -65, y: 0 },
  ],
  '5v5': [
    { role: 'POR', x: -505, y: 0 },
    { role: 'DEF', x: -315, y: -135 },
    { role: 'MED', x: -165, y: 145 },
    { role: 'DEL', x: -65, y: 0 },
    { role: 'MED', x: -145, y: -145 },
  ],
};

function createPlayers(): void {
  game.players.forEach((p) => {
    if (p.vis.root.parent) p.vis.root.parent.removeChild(p.vis.root);
  });
  game.players = [];
  // The old owner object is gone; keeping it would leave the ball glued to a ghost.
  if (game.ball) game.ball.owner = null;

  const homeSlots = HOME_SLOTS[state.format];
  // Rivals mirror the home formation through the centre spot.
  const awaySlots = homeSlots.map((s) => ({ ...s, x: -s.x, y: -s.y }));

  const oppTeam = getActiveOpponent();

  // GK first (when the format has one), then the Captain, then the other starters.
  const gk = state.roster.find((r) => r.pos === 'POR') || state.roster[0]!;
  const fieldStarters = state.roster
    .filter((r) => r.starter && r.id !== gk.id)
    .sort((a, b) => Number(b.isCaptain) - Number(a.isCaptain));
  const hasGK = homeSlots[0]!.role === 'POR';
  const homeLineup = (hasGK ? [gk, ...fieldStarters] : fieldStarters).slice(0, homeSlots.length);

  homeSlots.forEach((slot, i) => {
    const r = homeLineup[i] || state.roster[i]!;
    const isGK = slot.role === 'POR';
    const primary = isGK ? P.orange : P.tealDark;
    const accent = isGK ? P.creamLight : P.tealLight;
    const vis = createPixiPlayerVisual(r, primary, accent, true, isGK, r.isCaptain);
    vis.root.position.set(slot.x, slot.y);
    game.players.push({
      team: 'home',
      kit: isGK ? [P.greenLight, P.purpleDeep] : [primary, accent],
      slotIdx: i,
      rosterRef: r,
      role: slot.role,
      isCaptain: r.isCaptain,
      element: r.element,
      spirit: isGK ? 120 : 100,
      maxSpirit: isGK ? 120 : 100,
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
      dribbleTimer: 0,
      dribbleCooldown: 0,
      skill: null,
      skillTech: null,
      burstTimer: 0,
      bodyCheckTimer: 0,
      slideTimer: 0,
      slideCooldown: 0,
      slideDirX: 1,
      slideDirY: 0,
      slideTrailAcc: 0,
      diveAnim: 0,
      diveDir: 1,
      stunTimer: 0,
      stealCooldown: 0,
      aiSuperCooldown: 4,
      vis,
    });
  });

  const awaySkins = [0xf1c27d, 0xc68642, 0xedb98a, 0x8d5524, 0xd99b66];
  const capSlotIdx = awaySlots.findIndex((s) => s.role === 'DEL');

  awaySlots.forEach((slot, i) => {
    const isGK = slot.role === 'POR';
    const isCap = i === capSlotIdx;
    const primary = isGK ? P.purpleDark : oppTeam.color;
    const accent = isGK ? P.orangeLight : oppTeam.accent;
    const baseStat = Math.min(95, oppTeam.rating + (isCap ? 5 : -3));

    const oppR: RosterMember = {
      id: 100 + i,
      name: isCap ? oppTeam.captainName : isGK ? `GK ${oppTeam.name.split(' ')[0]}` : `${oppTeam.name.split(' ')[0]} #${i + 1}`,
      pos: slot.role,
      num: isGK ? 1 : isCap ? 10 : i * 3 + 2,
      vel: baseStat,
      tir: baseStat,
      pas: baseStat - 2,
      fis: baseStat - 1,
      stamina: 100,
      starter: true,
      isCaptain: isCap,
      element: oppTeam.element,
      level: 3,
      xp: 0,
      shotTechId: 'gomu_meteor',
      dribbleTechId: 'flash_step',
      keeperTechId: 'divine_pan',
      megaTechId: 'mega_meteor_storm',
      skin: awaySkins[i % awaySkins.length]!,
      hair: P.ink,
      hero: isCap ? oppTeam.captainHero : null,
    };

    const vis = createPixiPlayerVisual(oppR, primary, accent, false, isGK, isCap);
    vis.root.position.set(slot.x, slot.y);
    game.players.push({
      team: 'away',
      kit: [primary, accent],
      slotIdx: i,
      rosterRef: oppR,
      role: slot.role,
      isCaptain: isCap,
      element: oppTeam.element,
      spirit: isGK ? 120 : 100,
      maxSpirit: isGK ? 120 : 100,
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
      dribbleTimer: 0,
      dribbleCooldown: 0,
      skill: null,
      skillTech: null,
      burstTimer: 0,
      bodyCheckTimer: 0,
      slideTimer: 0,
      slideCooldown: 0,
      slideDirX: -1,
      slideDirY: 0,
      slideTrailAcc: 0,
      diveAnim: 0,
      diveDir: 1,
      stunTimer: 0,
      stealCooldown: 0,
      aiSuperCooldown: 7,
      vis,
    });
  });

  world3d?.setPlayers(game.players);

  // Control Captain or Striker by default
  const capIdx = game.players.findIndex((p) => p.team === 'home' && p.isCaptain);
  game.controlledIdx = capIdx >= 0 ? capIdx : Math.min(2, homeSlots.length - 1);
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
    drawPlayerSpiritBar(p, p.role === 'POR' || isCtrl);
  });

  // Update Goalkeeper Spirit Bars on Scoreboard HUD!
  const homeGK = game.players.find((p) => p.team === 'home' && p.role === 'POR');
  const awayGK = game.players.find((p) => p.team === 'away' && p.role === 'POR');
  if (homeGK) {
    const pct = Math.round((homeGK.spirit / homeGK.maxSpirit) * 100);
    const el = $('hud-home-gk-sp');
    el.style.width = `${pct}%`;
    el.style.backgroundColor = pct < 22 ? '#ef4444' : '#9fd8cb';
  } else {
    $('hud-home-gk-sp').style.width = '0%';
  }
  if (awayGK) {
    const pct = Math.round((awayGK.spirit / awayGK.maxSpirit) * 100);
    const el = $('hud-away-gk-sp');
    el.style.width = `${pct}%`;
    el.style.backgroundColor = pct < 22 ? '#ef4444' : pct < 50 ? '#facc15' : '#ff8a7a';
  } else {
    $('hud-away-gk-sp').style.width = '0%';
  }

  const p = game.players[game.controlledIdx];
  if (!p) return;
  const r = p.rosterRef;
  const elem = ELEMENTS[p.element];
  $('hud-controlled-name').textContent = `${p.isCaptain ? '👑 ' : ''}${elem.icon} ${r.name} (${r.pos})`;
  $('hud-player-sp-bar').style.width = `${Math.round((p.spirit / p.maxSpirit) * 100)}%`;

  const chargeMult = getBallChargeMultiplier(comboState.ballChargeLevel).toFixed(2);
  const rank = getStyleRank(comboState.comboCount);
  $('hud-combo-pill').textContent =
    comboState.comboCount >= 2
      ? `COMBO x${comboState.comboCount} [${rank}] • ⚡x${chargeMult}`
      : `CARGA BALÓN x${chargeMult}`;

  const superPct = Math.round(game.superMeter);
  $('hud-super-bar').style.width = superPct + '%';

  const shootBtn = $('btn-shoot');
  const shootText = $('btn-shoot-text');
  const shootIcon = $('btn-shoot-icon');
  const skillIcon = $('btn-skill-icon');
  const skillText = $('btn-skill-text');

  const hasBall = Boolean(game.ball && game.ball.owner === p);
  const nearSpotlight = Boolean(
    game.ball && !game.ball.owner && game.ball.z > 24 && Math.hypot(p.x - game.ball.x, p.y - game.ball.y) < 88,
  );

  if (superPct >= 100 && p.isCaptain) {
    $('hud-super-label').textContent = '👑 ¡MEGATIRO LISTO!';
  } else if (superPct >= 55) {
    const tech = SUPER_TECHNIQUES[r.shotTechId];
    $('hud-super-label').textContent = `⚡ ${tech ? tech.name.split(' ')[0] : 'SÚPER'} (${superPct}%)`;
  } else {
    $('hud-super-label').textContent = `SÚPER ${superPct}%`;
  }

  // Contextual Skill / Body Check Button
  if (hasBall) {
    skillIcon.textContent = '🌀';
    skillText.textContent = 'REGATE';
  } else {
    skillIcon.textContent = '💥';
    skillText.textContent = 'CHOQUE';
  }

  // Contextual Shoot / Spotlight Volley / Mega / Slide Button
  if (nearSpotlight) {
    shootBtn.classList.add('super-ready');
    shootBtn.style.background = 'linear-gradient(135deg, #facc15, #fa9551)';
    shootBtn.style.color = '#2b1430';
    shootIcon.textContent = '🌟';
    shootText.textContent = 'VOLEA';
  } else if (!hasBall) {
    shootBtn.classList.remove('super-ready');
    shootBtn.style.background = 'linear-gradient(135deg, #9fd8cb, #6fb3b7)';
    shootBtn.style.color = '#2b1430';
    shootIcon.textContent = '🛝';
    shootText.textContent = 'BARRIDA';
  } else if (superPct >= 100 && p.isCaptain) {
    shootBtn.classList.add('super-ready');
    shootBtn.style.background = '';
    shootBtn.style.color = '';
    shootIcon.textContent = '👑';
    shootText.textContent = 'MEGA';
  } else if (superPct >= 55) {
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
  megaManager.clear();
  resetCombo(comboState);

  const b = game.ball;
  if (!b) return;
  b.owner = null;
  b.hiddenForMega = false;
  b.root.visible = true;
  b.shadow.visible = true;
  b.x = 0;
  b.y = 0;
  b.z = 0;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.squash = 0;
  b.shotDamage = 14;
  b.isSuperShot = false;
  game.curveForce = 0;
  game.stunBallRadius = 0;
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
    p.dribbleTimer = 0;
    p.burstTimer = 0;
    p.bodyCheckTimer = 0;
    p.slideTimer = 0;
    p.slideCooldown = 0;
    p.diveAnim = 0;
    p.squashX = 1;
    p.squashY = 1;
    // Partial Spirit recovery on kickoff
    p.spirit = Math.min(p.maxSpirit, p.spirit + 35);
    p.vis.body.rotation = 0;
    p.vis.dizzyGroup.visible = false;
    p.vis.dribbleRing.visible = false;
  });

  const capIdx = game.players.findIndex((p) => p.team === 'home' && p.isCaptain);
  game.controlledIdx = capIdx >= 0 ? capIdx : Math.min(2, game.players.filter((x) => x.team === 'home').length - 1);
  updateControlledHUD();
}

// ==========================================================
// 6. ITEMS & PARTICLE / POPUP FX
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
  if (world3d) cont.renderable = false;
  entityLayer.addChild(cont);

  sound.playItemSpawn();
  spawnShockwave(x, y, spec.color, 0.4, 1.4);

  game.items.push({
    type: spec.type,
    label: spec.label,
    color: spec.color,
    icon: `/props/iso/${spec.prop}.png`,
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
    game.players.forEach((p) => {
      if (p.team === 'home') {
        p.rosterRef.stamina = 100;
        p.spirit = p.maxSpirit;
      }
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
    // Sparks stretched along their flight, so an impact reads as one instead of as loose dots.
    const g = new PIXI.Graphics();
    const len = 9 + Math.random() * 11;
    g.beginFill(i % 3 ? colorHex : 0xffffff);
    g.drawPolygon([-len, 0, len * 0.4, -2.4, len * 0.7, 0, len * 0.4, 2.4]);
    g.endFill();
    g.position.set(x, y);
    fxLayer.addChild(g);
    const ang = Math.random() * Math.PI * 2;
    g.rotation = ang;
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

/** Strike effect where the ball is now, along its current velocity. */
function spawnKick(tier: KickTier, color: number, element: ElementId): void {
  const b = game.ball;
  if (!b) return;
  const dust = state.mapTheme === 'selva' ? [0x3f6b24, 0x6b4a2a, 0x5a8a34] : MAP_THEMES[state.mapTheme].dustColors;
  kickFx?.kick(b.x, b.y - b.z, b.vx, b.vy, tier, color, element, dust);
}

// ==========================================================
// 7. ARCADE & ANIME PLAYER ACTIONS
//    - Ground Pass & Tiki-Taka Ball Charge (Mario Strikers)
//    - Lob Pass & Aerial Spotlight Volley (Sega Soccer Slam)
//    - Real-Time Dribble Duels & Body Check -> Electric Fence (Tsubasa RONC + Street Power + Strikers)
//    - 3-Tier Shots: Charged / Anime Super Cut-In / Captain Multi-Ball Mega-Strike
// ==========================================================
function findBestTeammate(me: MatchPlayer): MatchPlayer | undefined {
  const mates = game.players.filter((p) => p.team === me.team && p !== me);
  let best = mates[0];
  let bestScore = -999;
  mates.forEach((m) => {
    const dx = m.x - me.x;
    const dy = m.y - me.y;
    const dist = Math.hypot(dx, dy) || 1;
    const dot = (dx / dist) * me.facingX + (dy / dist) * me.facingY;
    const forwardBonus = m.team === 'home' ? (m.x - me.x) * 0.008 : (me.x - m.x) * 0.008;
    const score = dot * 10 - dist * 0.007 + forwardBonus;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  });
  return best;
}

/** A rival gives the ball to the best placed team-mate; stays put when there is nobody to give it to. */
function aiPass(from: MatchPlayer, speed: number, lift: number): void {
  const b = game.ball;
  const to = findBestTeammate(from);
  if (!b || !to || to.role === 'POR') return;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy) || 1;
  from.facingX = dx / d;
  from.facingY = dy / d;
  from.kickAnim = 0.3;
  from.stealCooldown = 0.6;
  b.owner = null;
  b.lastTouchTeam = 'away';
  b.vx = (dx / d) * speed;
  b.vy = (dy / d) * speed;
  b.vz = lift;
  b.isSuperShot = false;
  setBallFireState(false);
  triggerBallSquash(0.26, Math.atan2(dy, dx));
  spawnKick(0, 0xffffff, from.element);
  sound.playPass();
}

function switchControlToNearestHome(): void {
  if (!game.ball) return;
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

function doPassOrSwitch(): void {
  if (!game.running || game.pausedForGoal > 0 || !game.ball) return;
  const me = game.players[game.controlledIdx];
  if (!me) return;

  if (game.ball.owner === me) {
    const best = findBestTeammate(me);
    if (best) {
      const dx = best.x - me.x;
      const dy = best.y - me.y;
      const dist = Math.hypot(dx, dy) || 1;

      // Check Tiki-Taka Quick One-Touch Combo!
      const nowSec = performance.now() * 0.001;
      if (nowSec - game.ball.lastPassTime < 2.5) {
        const res = addComboAction(comboState, 50, 1);
        if (res.leveledUpCharge) {
          spawnFloatingPopup(me.x, me.y - 50, `⚡ CARGA x${getBallChargeMultiplier(comboState.ballChargeLevel).toFixed(2)}`, getBallChargeColor(comboState.ballChargeLevel));
        }
      } else if (comboState.ballChargeLevel === 0) {
        addComboAction(comboState, 25, 1);
      }
      game.ball.lastPassTime = nowSec;

      const chargeBoost = getBallChargeMultiplier(comboState.ballChargeLevel);
      const passSpeed = (540 + (me.rosterRef.pas / 100) * 250) * (0.94 + chargeBoost * 0.08);

      me.kickAnim = 0.28;
      triggerPlayerSquash(me, 1.24, 0.82);
      game.ball.owner = null;
      game.ball.lastTouchTeam = 'home';
      me.stealCooldown = 0.35;
      game.ball.vx = (dx / dist) * passSpeed;
      game.ball.vy = (dy / dist) * passSpeed;
      game.ball.vz = 72;
      triggerBallSquash(0.28, Math.atan2(dy, dx));
      spawnKick(0, 0xffffff, me.element);

      sound.playPass();
      setBallFireState(false);
      game.superMeter = Math.min(100, game.superMeter + 11 + comboState.comboCount * 2);
      game.controlledIdx = game.players.indexOf(best);
      updateControlledHUD();
    }
  } else {
    switchControlToNearestHome();
  }
}

/** Q / Centro: Lofted chip pass that sets up Sega Soccer Slam Aerial Spotlight Volleys! */
function doLobPass(): void {
  if (!game.running || game.pausedForGoal > 0 || !game.ball) return;
  const me = game.players[game.controlledIdx];
  if (!me) return;

  if (game.ball.owner === me) {
    const best = findBestTeammate(me);
    if (best) {
      // Aim slightly ahead of the target toward opponent goal!
      const leadX = Math.min(HALF_W - 60, best.x + 85);
      const leadY = best.y;
      const dx = leadX - me.x;
      const dy = leadY - me.y;
      const dist = Math.hypot(dx, dy) || 1;
      const airTime = 0.82;
      const hSpeed = Math.min(620, Math.max(320, dist / airTime));

      addComboAction(comboState, 60, 1);
      game.ball.lastPassTime = performance.now() * 0.001;

      me.kickAnim = 0.34;
      triggerPlayerSquash(me, 1.2, 0.82);
      game.ball.owner = null;
      game.ball.lastTouchTeam = 'home';
      me.stealCooldown = 0.38;
      game.ball.vx = (dx / dist) * hSpeed;
      game.ball.vy = (dy / dist) * hSpeed;
      game.ball.vz = 255; // High arc triggers Spotlight Reticle!
      triggerBallSquash(0.3, Math.atan2(dy, dx));
      spawnKick(0, 0xffffff, me.element);

      sound.playLobPass();
      setBallFireState(false);
      game.superMeter = Math.min(100, game.superMeter + 14);
      game.controlledIdx = game.players.indexOf(best);
      updateControlledHUD();
    }
  } else {
    switchControlToNearestHome();
  }
}

/** Starts a captured dribble. The pitch angle `toward` picks the side; without it the player leaves the nearest rival behind. */
function startSkill(p: MatchPlayer, id: SkillId, toward?: number): void {
  const from = Math.atan2(p.facingY, p.facingX), exit = SKILL_MOVES[id].exit;
  let turn = toward === undefined ? 0 : Math.atan2(Math.sin(toward - from), Math.cos(toward - from));
  if (toward === undefined) {
    const near = game.players
      .filter((o) => o.team !== p.team && Math.hypot(o.x - p.x, o.y - p.y) < 200)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    // Nobody around: turn towards the middle of the pitch
    const dx = near ? near.x - p.x : 0, dy = near ? near.y - p.y : p.y;
    turn = -(p.facingX * dy - p.facingY * dx);
  }
  p.skill = { id, side: (turn >= 0 ? 1 : -1) * (exit < 0 ? -1 : 1) > 0 ? 1 : -1, from, duel: p.team === 'home' };
  p.dribbleTimer = SKILL_MOVES[id].dur / SKILL_RATE;
  sound.from(panOf(p.x), () => sound.playSkill(SKILL_MOVES[id].taps.map((t) => t / SKILL_RATE), SKILL_MOVES[id].air, p.team === 'home' ? 1 : 0.7));
}

/** Halfway through a skill the rivals it was meant for lose their footing. */
function resolveSkillDuel(me: MatchPlayer, tech: SuperTechnique): void {
  const elemColor = ELEMENTS[tech.element].color, move = SKILL_MOVES[tech.skill!].label.toUpperCase();
  // Check immediate Dribble Duel victory against nearby defenders! (Captain Tsubasa RONC!)
  let wonDuel = false;
  game.players.forEach((opp) => {
    if (opp.team === 'away' && opp.role !== 'POR' && opp.stunTimer <= 0) {
      const d = Math.hypot(opp.x - me.x, opp.y - me.y);
      if (d < tech.stunRadius + 24) {
        wonDuel = true;
        opp.stunTimer = 1.85;
        triggerPlayerSquash(opp, 1.35, 0.68);
        spawnBurst(opp.x, opp.y, elemColor, 20);
      }
    }
  });

  if (wonDuel) {
    comboState.totalDuelsWon++;
    addComboAction(comboState, 120, 1);
    triggerMicroSlowMo(comboState, 0.26, 0.28);
    cameraShake = 10;
    cameraZoomPunch = 0.05;
    sound.playDuelWin();
    game.superMeter = Math.min(100, game.superMeter + 22);
    showToast(`🌀 ¡DUELO GANADO: ${tech.name.toUpperCase()}!`, 'cyan', 1250);
    spawnFloatingPopup(me.x, me.y - 54, `¡${move}! ⚡`, elemColor);
  } else {
    addComboAction(comboState, 40, 1);
    spawnFloatingPopup(me.x, me.y - 46, `¡${move}! 🌀`, elemColor);
  }
  updateControlledHUD();
}

/** Dribble picked by where it should come out: ahead a sombrero, sideways a cut, backwards a drag back. */
function flickSkill(x: number, y: number): void {
  const me = game.players[game.controlledIdx];
  if (!me) return;
  const angle = Math.atan2(y, x), off = Math.cos(angle - Math.atan2(me.facingY, me.facingX));
  doSkillOrBodyCheck(off > 0.7 ? 'sky_rainbow' : off < -0.7 ? 'zero_drag' : 'ember_spin', angle);
}

/** E / Regate (with ball) OR Empujón Físico sin árbitro (without ball)! */
function doSkillOrBodyCheck(techId?: string, toward?: number): void {
  if (!game.running || game.pausedForGoal > 0 || !game.ball) return;
  const me = game.players[game.controlledIdx];
  if (!me || me.stunTimer > 0 || me.slideTimer > 0 || me.dribbleCooldown > 0) return;

  const hasBall = game.ball.owner === me;
  if (hasBall) {
    const tech = SUPER_TECHNIQUES[techId ?? me.rosterRef.dribbleTechId] || SUPER_TECHNIQUES['flash_step']!;
    if (me.spirit < tech.spiritCost) {
      showToast('⚠️ ¡ESPÍRITU INSUFICIENTE PARA REGATE!', 'pink', 900);
      return;
    }

    me.spirit = Math.max(0, me.spirit - tech.spiritCost);
    startSkill(me, tech.skill!, toward);
    me.skillTech = tech;
    me.dribbleCooldown = me.dribbleTimer + 0.35;
    me.vis.dribbleRing.visible = true;
    if (!world3d) triggerPlayerSquash(me, 1.3, 0.76);

    const elemColor = ELEMENTS[tech.element].color;
    spawnShockwave(me.x, me.y, elemColor, 0.3, 1.7);

  } else {
    // NO-REFEREE BODY CHECK (Super Mario Strikers / Sega Soccer Slam!)
    me.bodyCheckTimer = 0.28;
    me.dribbleCooldown = 0.68;
    const lungeSpd = 510 + (me.rosterRef.fis / 100) * 130;
    me.vx = me.facingX * lungeSpd;
    me.vy = me.facingY * lungeSpd;
    triggerPlayerSquash(me, 1.3, 0.75);
    sound.playBodyCheck();
    spawnShockwave(me.x + me.facingX * 16, me.y, P.orangeLight, 0.22, 1.25);

    game.players.forEach((opp) => {
      if (opp.team === 'away' && opp.stunTimer <= 0 && Math.hypot(opp.x - me.x, opp.y - me.y) < 58) {
        const pushAngle = Math.atan2(opp.y - me.y, opp.x - me.x);
        opp.vx = Math.cos(pushAngle) * 680;
        opp.vy = Math.sin(pushAngle) * 680;
        opp.x += Math.cos(pushAngle) * 28;
        opp.y += Math.sin(pushAngle) * 28;
        opp.stunTimer = 1.45;
        triggerPlayerSquash(opp, 1.35, 0.7);
        cameraShake = 9;
        if (game.ball && game.ball.owner === opp) {
          game.ball.owner = me;
        }
        checkElectricFenceSlam(opp);
        sound.playTackleSteal();
        spawnBurst(opp.x, opp.y, P.orangeLight, 16);
        spawnFloatingPopup(opp.x, opp.y - 48, '💥 ¡CHOQUE!', P.orangeLight);
        game.superMeter = Math.min(100, game.superMeter + 14);
        updateControlledHUD();
      }
    });
  }
}

function checkElectricFenceSlam(victim: MatchPlayer): void {
  const hitTop = victim.y <= -HALF_H + 46;
  const hitBot = victim.y >= HALF_H - 46;
  const outsideGoalMouth = Math.abs(victim.y) > GOAL_H / 2 + 8;
  const hitLeft = victim.x <= -HALF_W + 46 && outsideGoalMouth;
  const hitRight = victim.x >= HALF_W - 46 && outsideGoalMouth;

  if (hitTop || hitBot || hitLeft || hitRight) {
    victim.stunTimer = 2.35;
    victim.spirit = Math.max(0, victim.spirit - 25);
    const fx = hitLeft ? -HALF_W + 6 : hitRight ? HALF_W - 6 : victim.x;
    const fy = hitTop ? -HALF_H + 6 : hitBot ? HALF_H - 6 : victim.y;
    hazardSystem.recordFenceZap(fx, fy, hitTop || hitBot);
    cameraShake = 14;
    sound.playElectricFence();
    spawnBurst(fx, fy, 0x00f0ff, 26);
    spawnShockwave(fx, fy, 0xfacc15, 0.4, 2.2);
    spawnFloatingPopup(victim.x, victim.y - 54, '⚡ ¡VALLA ELÉCTRICA!', 0x00f0ff);
    showToast('⚡ ¡ESTRELLADO EN LA VALLA ELECTRIFICADA!', 'amber', 1200);
  }
}

/** Sega Soccer Slam Aerial Spotlight Volley execution! */
function executeSpotlightVolley(me: MatchPlayer): boolean {
  const b = game.ball;
  if (!b || b.owner || b.z <= 22) return false;
  if (Math.hypot(me.x - b.x, me.y - b.y) > 92) return false;

  addComboAction(comboState, 160, 1);
  triggerMicroSlowMo(comboState, 0.3, 0.25);
  cameraShake = 14;
  cameraZoomPunch = 0.075;

  const gx = HALF_W - me.x;
  const gy = (Math.random() - 0.5) * 85 - me.y;
  const gDist = Math.hypot(gx, gy) || 1;
  const chargeBoost = getBallChargeMultiplier(comboState.ballChargeLevel);
  const spd = (860 + (me.rosterRef.tir / 100) * 280) * chargeBoost;

  me.kickAnim = 0.5;
  me.superAnim = 0.65;
  me.stealCooldown = 0.45;
  triggerPlayerSquash(me, 1.35, 0.72);

  b.vx = (gx / gDist) * spd;
  b.vy = (gy / gDist) * spd;
  b.vz = 90;
  b.shotDamage = Math.round(46 * chargeBoost);
  b.shotElement = me.element;
  b.isSuperShot = true;

  const col = ELEMENTS[me.element].color;
  setBallFireState(true, col);
  triggerBallSquash(0.42, Math.atan2(b.vy, b.vx));
  sound.playSpotlightVolley();
  spawnKick(1, 0xfacc15, me.element);
  spawnFloatingPopup(me.x, me.y - 56, '¡CHILENA!', 0xfacc15);
  game.superMeter = Math.min(100, game.superMeter + 24);
  updateControlledHUD();
  return true;
}

function startShotCharge(): void {
  if (!game.running || game.pausedForGoal > 0 || !game.ball) return;
  const me = game.players[game.controlledIdx];
  if (!me) return;

  // 1. Check Aerial Spotlight Volley first! (Sega Soccer Slam!)
  if (executeSpotlightVolley(me)) return;

  // 2. Normal / Super / Mega-Strike Charge if owning ball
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

  const inPerfectZone = game.chargeValue >= 0.7 && game.chargeValue <= 0.86;
  const inMegaZone = game.chargeValue >= 0.87;
  const canCaptainMega = me.isCaptain && game.superMeter >= 100 && inMegaZone;
  const canAnimeSuper =
    !canCaptainMega &&
    ((game.superMeter >= 55 && inPerfectZone) || (game.superMeter >= 100 && game.chargeValue >= 0.65));

  const ballChargeMult = getBallChargeMultiplier(comboState.ballChargeLevel);
  const powerFactor = (inPerfectZone || inMegaZone ? 1.35 : 0.68 + game.chargeValue * 0.62) * ballChargeMult;
  const baseSpeed = (625 + (me.rosterRef.tir / 100) * 330) * powerFactor;

  const gx = HALF_W - me.x;
  const gy = (Math.random() - 0.5) * (inPerfectZone ? 85 : 135) - me.y;
  const gDist = Math.hypot(gx, gy) || 1;
  let dirX = (gx / gDist) * 0.76 + me.facingX * 0.24;
  let dirY = (gy / gDist) * 0.76 + me.facingY * 0.24;
  const dNorm = Math.hypot(dirX, dirY) || 1;
  dirX /= dNorm;
  dirY /= dNorm;

  me.kickAnim = 0.48;
  triggerPlayerSquash(me, 1.32, 0.76);
  game.ball.owner = null;
  me.stealCooldown = 0.44;
  game.curveForce = 0;
  game.stunBallRadius = 0;

  // =========================================================================
  // TIER 3: MARIO STRIKERS CHARGED CAPTAIN MULTI-BALL MEGA-STRIKE!
  // =========================================================================
  if (canCaptainMega && entityLayer && shadowLayer) {
    const megaTech = SUPER_TECHNIQUES[me.rosterRef.megaTechId] || SUPER_TECHNIQUES['mega_meteor_storm']!;
    const splitCount = megaTech.splitBalls ?? 4;

    game.superMeter = 0;
    me.spirit = Math.max(0, me.spirit - 25);
    me.superAnim = 0.95;
    cameraShake = 10;
    cameraZoomPunch = 0.05;
    triggerMicroSlowMo(comboState, 0.42, 0.22);

    sound.playAnimeCutIn();
    sound.playMegaStrikeLaunch(splitCount);
    showAnimeCutIn({
      playerName: `👑 ${me.rosterRef.name}`,
      techName: `${megaTech.name} (x${splitCount})`,
      element: megaTech.element,
      badgeText: 'MEGATIRO',
      durationMs: 1400,
    });

    // Hide main ball while split barrage is active!
    game.ball.hiddenForMega = true;
    game.ball.root.visible = false;
    game.ball.shadow.visible = false;
    game.ball.airReticle.visible = false;
    game.ball.vx = 0;
    game.ball.vy = 0;

    megaManager.launchSplitBarrage({
      team: 'home',
      element: megaTech.element,
      originX: me.x + 20,
      originY: me.y,
      count: splitCount,
      baseSpeed: Math.min(1150, baseSpeed * megaTech.speedMult),
      keeperDamage: megaTech.keeperDamage,
      curve: megaTech.curve,
      entityLayer,
      shadowLayer,
    });

    const mCol = ELEMENTS[megaTech.element].color;
    kickFx?.kick(me.x + 20, me.y, 1, 0, 3, mCol, megaTech.element, MAP_THEMES[state.mapTheme].dustColors);
    resetCombo(comboState);
    updateControlledHUD();
    return;
  }

  // =========================================================================
  // TIER 2: CAPTAIN TSUBASA / INAZUMA ANIME SUPER TECHNIQUE SHOT!
  // =========================================================================
  if (canAnimeSuper) {
    const tech = SUPER_TECHNIQUES[me.rosterRef.shotTechId] || SUPER_TECHNIQUES['gomu_meteor']!;
    game.superMeter = Math.max(0, game.superMeter - 55);
    me.spirit = Math.max(0, me.spirit - Math.round(tech.spiritCost * 0.6));
    me.superAnim = 0.8;
    cameraShake = 8;
    cameraZoomPunch = 0.04;
    triggerMicroSlowMo(comboState, 0.32, 0.25);

    const elemCol = ELEMENTS[tech.element].color;
    sound.playAnimeCutIn();
    sound.playSuperShot(me.rosterRef.pos);
    showAnimeCutIn({
      playerName: me.rosterRef.name,
      techName: tech.name,
      element: tech.element,
      badgeText: 'SUPERTÉCNICA',
      durationMs: 1400,
    });

    game.ball.vx = dirX * (baseSpeed * tech.speedMult);
    game.ball.vy = dirY * (baseSpeed * tech.speedMult);
    game.ball.vz = 155;
    game.ball.shotDamage = Math.round(tech.keeperDamage * ballChargeMult);
    game.ball.shotElement = tech.element;
    game.ball.isSuperShot = true;

    if (tech.curve !== 0) {
      game.curveForce = me.y > 0 ? -Math.abs(tech.curve) : Math.abs(tech.curve);
    }
    if (tech.stunRadius > 0) {
      game.stunBallRadius = tech.stunRadius;
    }

    setBallFireState(true, elemCol);
    triggerBallSquash(0.44, Math.atan2(dirY, dirX));
    spawnKick(2, elemCol, tech.element);
    resetCombo(comboState);
    updateControlledHUD();
    return;
  }

  // =========================================================================
  // TIER 1: PERFECT FIRE SHOT OR NORMAL CHARGED SHOT
  // =========================================================================
  const shotAngle = Math.atan2(dirY, dirX);
  triggerBallSquash(inPerfectZone ? 0.38 : 0.28, shotAngle);

  if (inPerfectZone) {
    me.superAnim = 0.65;
    cameraShake = 11;
    cameraZoomPunch = 0.055;
    sound.playPerfectShot();
    spawnFloatingPopup(me.x, me.y - 50, '¡PERFECTO! 🔥', P.orangeLight);
    game.ball.vx = dirX * baseSpeed;
    game.ball.vy = dirY * baseSpeed;
    game.ball.vz = 130;
    game.ball.shotDamage = Math.round(32 * ballChargeMult);
    game.ball.shotElement = me.element;
    game.ball.isSuperShot = false;
    setBallFireState(true, ELEMENTS[me.element].color);
    spawnKick(1, ELEMENTS[me.element].color, me.element);
    game.superMeter = Math.min(100, game.superMeter + 26);
  } else {
    sound.playShot(game.chargeValue);
    game.ball.vx = dirX * baseSpeed;
    game.ball.vy = dirY * baseSpeed;
    game.ball.vz = 85 + game.chargeValue * 85;
    game.ball.shotDamage = Math.round((15 + game.chargeValue * 12) * ballChargeMult);
    game.ball.shotElement = me.element;
    game.ball.isSuperShot = false;
    setBallFireState(comboState.ballChargeLevel >= 3, getBallChargeColor(comboState.ballChargeLevel));
    spawnKick(0, 0xffffff, me.element);
    game.superMeter = Math.min(100, game.superMeter + 16);
  }

  resetCombo(comboState);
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
  me.slideCooldown = 0.82;
  me.slideTrailAcc = 0;
  triggerPlayerSquash(me, 1.28, 0.76);

  const slideSpeed = 535 + (me.rosterRef.vel / 100) * 115;
  me.vx = dx * slideSpeed;
  me.vy = dy * slideSpeed;
  me.rosterRef.stamina = Math.max(0, me.rosterRef.stamina - 7);

  sound.playSlideTackle();
  spawnSlideTrail(me.x, me.y, dx, dy);
}

// ==========================================================
// 8. GOAL SCORING HELPER (USED BY MAIN BALL & MEGA-STRIKE SPLIT BALLS)
// ==========================================================
function registerGoal(scoringTeam: 'home' | 'away', bx: number, by: number, isSplitBall = false): void {
  if (scoringTeam === 'home') {
    game.homeScore++;
    game.matchGoalsScored++;
    goalNets.rightHitY = by;
    goalNets.rightVel = 500;
    sound.playGoal(true);
    spawnFloatingPopup(HALF_W - 45, by - 30, isSplitBall ? '👑 ¡MEGAGOL!' : '¡GOLAZO! ⚽', P.orangeLight);
    spawnBurst(bx, by, 0xff6b00, 32);
    spawnShockwave(bx, by, P.orangeLight, 0.55, 3.2);
    if (!world3d) spawnGoalConfetti(HALF_W - 10, by, -1);
  } else {
    game.awayScore++;
    goalNets.leftHitY = by;
    goalNets.leftVel = 460;
    sound.playConcedeGoal();
    spawnFloatingPopup(-HALF_W + 45, by - 30, '¡GOL RIVAL!', P.redLight);
    spawnBurst(bx, by, P.red, 28);
    spawnShockwave(bx, by, P.red, 0.5, 2.8);
    if (!world3d) spawnGoalConfetti(-HALF_W + 10, by, 1);
  }

  game.lastGoalScoringTeam = scoringTeam;
  cameraShake = 16;
  cameraZoomPunch = 0.11;
  updateScoreboardHUD();

  // If no more split balls remain in flight, enter the goal celebration pause!
  if (!isSplitBall || megaManager.balls.length <= 1) {
    game.pausedForGoal = 2.05;
    showToast(
      scoringTeam === 'home'
        ? isSplitBall
          ? '👑🔥 ¡RÁFAGA MEGATIRO ADENTRO!'
          : '🔥⚽ ¡GOLAZO ESPECTACULAR!'
        : '😱 ¡GOL DE LA SELECCIÓN RIVAL!',
      scoringTeam === 'home' ? 'fire' : 'pink',
      1850,
    );
  }
}

// ==========================================================
// 9. PIXIJS INITIALIZATION, MATCH LIFECYCLE & MAIN LOOP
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
    backgroundAlpha: use3D ? 0 : 1,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });
  container.innerHTML = '';
  container.appendChild(app.view as HTMLCanvasElement);
  if (use3D) {
    world3d = new World3D(container);
    world3d.onReplay = (moment, seconds, hot) => sound.playReplay(moment, seconds, hot);
    decalLayer = world3d.decals;
  }

  world = new PIXI.Container();
  skyLayer = new PIXI.Container();
  pitchLayer = new PIXI.Container();
  apronDecorLayer = new PIXI.Container();
  shadowLayer = new PIXI.Container();
  entityLayer = new PIXI.Container();
  entityLayer.sortableChildren = true;
  fxLayer = new PIXI.Container();
  weatherLayer = new PIXI.Container();

  kickFx = new KickFx();
  world.addChild(skyLayer, pitchLayer, apronDecorLayer, shadowLayer, kickFx.back, entityLayer, kickFx.front, fxLayer, weatherLayer);
  app.stage.addChild(world);
  if (world3d) {
    shadowLayer.renderable = false;
    kickFx.ribbon.renderable = false;
  }

  if (!world3d) initHeroGLBBridge((heroKey, tex) => {
    game.players.forEach((p) => {
      if (p.rosterRef.hero === heroKey && p.vis.glbSprite) {
        p.vis.glbSprite.texture = tex;
        p.vis.glbSprite.visible = true;
        p.vis.body.visible = false;
      }
    });
  });

  if (!world3d) preloadKitchenWarAssets();
  onKitchenAssetsReady(() => {
    if (isPixiReady) rebuildStadiumPixi();
  });

  rebuildStadiumPixi();
  createPixiBall();
  createPlayers();

  isPixiReady = true;
  resizePixi();

  app.ticker.add(() => {
    const rawDt = Math.min(0.05, app!.ticker.deltaMS / 1000);
    world3d?.restore();
    pollGamepad();
    simDt = rawDt;
    if (!paused) updateGame(rawDt);
    if (world3d) syncWorld3D(paused ? 0 : simDt);
    soundscape(rawDt);
  });
}

const heard = { steps: [] as number[], traps: new WeakMap<object, boolean>(), meter: 45, turbo: false, second: 99 };
/** -1..1 across the screen. */
const panOf = (x: number): number => (world3d ? (world3d.project(x, 0).x / app!.screen.width) * 2 - 1 : x / HALF_W) * 0.8;

/** Sounds that follow from the state of the match rather than from one action: crowd, steps, touches, traps, countdown. */
function soundscape(dt: number): void {
  const b = game.ball, theme = state.mapTheme;
  if (!b) return;
  const ball = megaManager.balls[0] ?? b, danger = Math.max(0, Math.abs(ball.x) / HALF_W - 0.45) / 0.55;
  sound.ambience(theme, !game.running ? 0 : paused ? 0.12 : replayActive ? 0.2 : game.pausedForGoal > 0 ? 0.9 : 0.34 + 0.5 * danger + (game.timeLeft < 20 ? 0.12 : 0), dt);
  if (!game.running || paused || replayActive || game.pausedForGoal > 0) return;

  game.players.forEach((p, i) => {
    const step = Math.floor(p.animPhase / Math.PI), mine = i === game.controlledIdx, owns = b.owner === p;
    if (step === heard.steps[i]) return;
    heard.steps[i] = step;
    if (!(mine || owns) || Math.hypot(p.vx, p.vy) < 90 || p.dribbleTimer > 0 || p.slideTimer > 0) return;
    sound.from(panOf(p.x), () => {
      sound.playStep(theme, mine ? 0.5 : 0.3);
      if (owns && step % 2 === 0) sound.playTouch(mine ? 0.9 : 0.6);
    });
  });

  for (const h of hazardSystem.active) {
    const warning = h.warnTimer > 0;
    if (heard.traps.get(h) === warning) continue;
    heard.traps.set(h, warning);
    sound.from(panOf(h.x), () => sound.playHazard(h.kind, warning));
  }

  if (game.superMeter >= 100 && heard.meter < 100) sound.playPowerReady(true);
  else if (game.superMeter >= 55 && heard.meter < 55) sound.playPowerReady(false);
  heard.meter = game.superMeter;
  if (input.turbo && !heard.turbo) sound.playTurbo();
  heard.turbo = input.turbo;
  const second = Math.ceil(game.timeLeft);
  if (second !== heard.second && second <= 10 && second > 0) sound.playCountdown(second);
  heard.second = second;
}

/** The ball came back off the end line: did it hit the frame, or just miss it? */
function soundEndLine(b: { x: number; y: number; z: number }, speed: number): void {
  const wide = Math.abs(b.y) - (GOAL_H / 2 - 8), over = b.z - 114;
  if (wide < 16 && over < 22) sound.from(panOf(b.x), () => sound.playPost());
  else {
    sound.playWallHit();
    if (speed > 380 && wide < 90) sound.crowdReact('ooh', 0.55);
  }
}

/** Hands this frame of the simulation to the 3D view and lines the PixiJS overlay up with its camera. */
function syncWorld3D(dt: number): void {
  const b = game.ball;
  if (!world3d || !b || !entityLayer || !fxLayer || !kickFx || !weatherLayer || !world) return;
  world3d.update(dt, {
    running: game.running,
    goal: game.running && game.pausedForGoal > 0 ? game.lastGoalScoringTeam : null,
    ball: b,
    controlled: game.controlledIdx,
    charge: game.chargingShot ? game.chargeValue : 0,
    fire: game.ballOnFire ? game.ballTrailColor : null,
    halo: comboState.ballChargeLevel > 0 ? getBallChargeColor(comboState.ballChargeLevel) : null,
    shake: cameraShake,
    punch: cameraZoomPunch,
    mega: megaManager.balls,
    items: game.items,
    hazards: hazardSystem.active,
    net: goalNets,
  });
  for (const m of megaManager.balls) m.root.renderable = false;
  // Replays are the camera's moment: no names, bars or sparks over them
  world.visible = !world3d.replaying && game.running;
  world.position.set(0, 0);
  world.scale.set(1);
  world3d.overlay([entityLayer, fxLayer, kickFx.back, kickFx.front]);
  weatherLayer.position.set(app!.screen.width / 2, app!.screen.height / 2);
  weatherLayer.scale.set(Math.max(app!.screen.width / (FIELD_W + 200), app!.screen.height / (FIELD_H + 200)));
  drawRadar();
}

function startMatch(): void {
  sound.unlock();
  initPixi();

  hazardSystem.enabled = (($('hazards-select') as HTMLSelectElement).value || 'on') === 'on';
  updateHeaderStats();

  const opp = getActiveOpponent();
  $('hud-away-name').textContent = `${opp.flag} ${opp.name}`;

  game.homeScore = 0;
  game.awayScore = 0;
  game.matchGoalsScored = 0;
  game.timeLeft = MATCH_DURATION;
  game.superMeter = 45;
  game.awaySuperMeter = 35;
  game.pausedForGoal = 0;
  game.freezeAwayTimer = 0;
  game.homeBuff = { type: null, timer: 0 };
  comboState.totalDuelsWon = 0;
  comboState.totalTrickPoints = 0;

  game.items.forEach((it) => {
    if (it.cont.parent) it.cont.parent.removeChild(it.cont);
  });
  game.items = [];
  state.roster.forEach((r) => (r.stamina = 100));

  hazardSystem.resetMatch(state.mapTheme);
  createPlayers();
  resetPositions();
  updateScoreboardHUD();
  renderLiveBench();

  document.body.classList.remove('match-over');
  document.body.classList.add('playing-match');
  $('arena-overlay').classList.add('hidden');
  $('sound-popover').classList.add('hidden');
  game.running = true;

  sound.setScene('match');
  sound.playWhistle('kickoff');

  updateOrientationUI();
  window.setTimeout(resizePixi, 80);
  showToast(`⚡ ${state.format} SIN ÁRBITRO: DEV STRIKERS vs ${opp.name}`, 'amber', 1500);
}

function finishMatch(): void {
  game.running = false;
  megaManager.clear();
  sound.stopChargeSound();
  sound.setScene('lobby');
  document.body.classList.remove('playing-match');

  const mode = ($('match-mode-select') as HTMLSelectElement).value;
  let peGain = 25 + Math.min(35, Math.floor(comboState.totalTrickPoints / 40));
  let xpGain = 45 + game.matchGoalsScored * 18 + comboState.totalDuelsWon * 14;
  let ptsGain = 0;
  let title = '¡FIN DEL PARTIDO!';

  if (game.homeScore > game.awayScore) {
    peGain += 55;
    xpGain += 45;
    ptsGain = mode === 'league' ? 3 : 0;
    title = '🏆 ¡VICTORIA CAMPEÓN!';
    sound.playMatchResult('win');
  } else if (game.homeScore === game.awayScore) {
    peGain += 25;
    xpGain += 25;
    ptsGain = mode === 'league' ? 1 : 0;
    title = '🤝 ¡EMPATE ÉPICO!';
    sound.playMatchResult('draw');
  } else {
    title = '😤 ¡ENTRENA Y PIDE REVANCHA!';
    sound.playMatchResult('loss');
  }

  state.pe += peGain;
  const levelUps = grantMatchXp(xpGain);
  if (mode === 'league') recordLeagueMatch(game.homeScore, game.awayScore);
  saveState();
  updateHeaderStats();
  updateOrientationUI();

  $('overlay-badge').textContent =
    levelUps > 0
      ? `🎉 ¡${levelUps} JUGADOR(ES) SUBIERON DE NIVEL! NUEVAS TÉCNICAS`
      : mode === 'league'
        ? 'World Fighters Cup'
        : 'Amistoso Finalizado';
  $('overlay-title').textContent = title;
  $('overlay-desc').textContent =
    levelUps > 0
      ? 'Ve a "👑 Equipo & RPG" para equipar tus nuevas Supertécnicas desbloqueadas y subir atributos con PE.'
      : `Ganaste +${xpGain} XP y +${peGain} PE (Duelos ganados: ${comboState.totalDuelsWon}).`;
  $('overlay-stats').classList.remove('hidden');
  $('stat-score').textContent = `${game.homeScore} - ${game.awayScore}`;
  $('stat-pe').textContent = `+${peGain}`;
  $('stat-xp').textContent = `+${xpGain} XP`;
  $('stat-pts').textContent = mode === 'league' ? `+${ptsGain} PTS` : 'Libre';
  $('btn-start-match').textContent = '🔄 JUGAR DE NUEVO';
  $('arena-overlay').scrollTop = 0;
  document.body.classList.add('match-over');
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
  const b = game.ball;
  kickFx?.update(
    dt,
    b && game.running && !b.owner && !b.hiddenForMega
      ? {
          x: b.x,
          y: b.y,
          z: b.z,
          speed: Math.hypot(b.vx, b.vy),
          tier: game.ballOnFire ? (b.isSuperShot ? 2 : 1) : 0,
          color: game.ballTrailColor,
          element: b.shotElement,
          stunRadius: game.stunBallRadius,
        }
      : null,
  );
  updateCrowd(fans, nowSec, game.pausedForGoal > 0 ? game.lastGoalScoringTeam : null);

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

  updateAndDrawGoalNets(dt, state.mapTheme, goalNets);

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

/** Frames slightly north of centre: the far stand faces us, the near one only shows its back. */
const CAMERA_NORTH = 20;

function updateCamera(dt: number): void {
  if (!app || !world) return;
  const vw = app.screen.width;
  const vh = app.screen.height;
  const fitScale = Math.min(vw / (FIELD_W + 270), vh / (FIELD_H + 270));

  cameraZoomPunch = Math.max(0, cameraZoomPunch - dt * 0.22);
  if (world3d) {
    cameraShake = Math.max(0, cameraShake - dt * 38);
    return;
  }
  const zoom = Math.max(fitScale * 1.07, fitScale) * (1 + cameraZoomPunch);
  world.scale.set(zoom);

  const focusBall = megaManager.balls[0] ?? game.ball;
  const targetX = focusBall ? -focusBall.x * 0.25 : 0;
  const targetY = focusBall ? -focusBall.y * 0.17 : 0;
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

  world.position.set(vw / 2 + camX * zoom + sx, vh / 2 + (camY + CAMERA_NORTH) * zoom + sy);
}

function syncBallVisuals(dt: number): void {
  const b = game.ball;
  if (!b || b.hiddenForMega) return;

  b.shadow.position.set(b.x, b.y + 8);
  const sScale = Math.max(0.42, 1 - b.z * 0.0042);
  b.shadow.scale.set(sScale);
  b.shadow.alpha = Math.max(0.35, 1 - b.z / 260);

  // Pulsing Sega Soccer Slam Aerial Spotlight Ring!
  b.airReticle.visible = !b.owner && b.z > 22;
  if (b.airReticle.visible) {
    b.airReticle.position.set(b.x, b.y + 8);
    const pulse = 0.85 + Math.sin(performance.now() * 0.02) * 0.18;
    b.airReticle.scale.set(pulse * (0.8 + Math.min(0.6, b.z / 180)));
  }

  // Mario Strikers Charged Ball Charge Halo!
  b.chargeHalo.visible = comboState.ballChargeLevel > 0 && !game.ballOnFire;
  if (b.chargeHalo.visible) {
    b.chargeHalo.tint = getBallChargeColor(comboState.ballChargeLevel);
    const hp = 0.9 + Math.sin(performance.now() * 0.025) * 0.15;
    b.chargeHalo.scale.set(hp);
  }

  b.root.position.set(b.x, b.y - b.z);
  b.root.zIndex = b.y + 5;

  // Rising / falling counts as on-screen motion too, so lobs visibly climb and drop.
  const airborne = b.z > 3;
  const screenVy = b.vy - (airborne ? b.vz : 0);
  const sideSpin = airborne && !b.owner ? game.curveForce * 0.02 : 0;
  b.ballView.roll(b.vx, screenVy, sideSpin, airborne ? 7 : 22, dt);

  // A sharp change of direction (kick, pass, deflection) flattens the ball against the impact.
  const kick = Math.hypot(b.vx - b.prevVx, b.vy - b.prevVy);
  if (!b.owner && kick > 280 && Math.hypot(b.vx, b.vy) > 200 && b.squash < 0.05) {
    triggerBallSquash(Math.min(0.3, kick / 2600), Math.atan2(b.vy - b.prevVy, b.vx - b.prevVx) + Math.PI / 2);
  }
  b.prevVx = b.vx;
  b.prevVy = b.vy;

  // Higher ball = closer to the camera.
  const lift = 1 + Math.min(0.45, b.z / 330);
  if (b.squash > 0.005) {
    b.squash = Math.max(0, b.squash - dt * 2.4);
    b.root.rotation = b.squashAngle;
    b.root.scale.set(lift * (1 + b.squash), lift * (1 - b.squash * 0.65));
  } else {
    const velStretch = b.owner ? 0 : Math.min(0.16, Math.hypot(b.vx, screenVy) / 5200);
    b.root.rotation = velStretch > 0.03 ? Math.atan2(screenVy, b.vx) : 0;
    b.root.scale.set(lift * (1 + velStretch), lift * (1 - velStretch * 0.5));
  }
  // Deform along the motion without turning the panels or the light.
  b.ballView.rotation = -b.root.rotation;

  if (game.ballOnFire) {
    const p = 0.92 + Math.sin(performance.now() * 0.032) * 0.18;
    b.flameAura.scale.set(p);
  }
}

function updatePlayerAnimationsOnly(dt: number): void {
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
  if (world3d) return;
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

function endReplay(): void {
  if (!replayActive) return;
  replayActive = false;
  world3d?.stopReplay();
  document.body.classList.remove('replaying');
  resetPositions();
  sound.playWhistle('kickoff');
}

function setPaused(on: boolean): void {
  paused = on && game.running;
  $('pause-menu').classList.toggle('hidden', !paused);
  if (paused) {
    input.turbo = false;
    input.keys = {};
    if (game.chargingShot) {
      game.chargingShot = false;
      sound.stopChargeSound();
      $('charge-bar-wrap').classList.add('hidden');
    }
  }
}

/** The 3D camera follows the play, so this shows where everybody else is. */
function drawRadar(): void {
  const c = $<HTMLCanvasElement>('radar');
  const g = c.getContext('2d')!;
  const k = c.width / FIELD_W;
  g.clearRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(255, 237, 201, 0.55)';
  g.lineWidth = 2;
  g.strokeRect(1, 1, c.width - 2, c.height - 2);
  g.beginPath();
  g.moveTo(c.width / 2, 0);
  g.lineTo(c.width / 2, c.height);
  g.stroke();
  const dot = (x: number, y: number, r: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc((x + HALF_W) * k, (y + HALF_H) * k, r, 0, Math.PI * 2);
    g.fill();
  };
  game.players.forEach((p, i) => {
    if (i === game.controlledIdx) dot(p.x, p.y, 8.5, '#fec163');
    dot(p.x, p.y, 6, p.team === 'home' ? '#6fe0cf' : '#f55653');
  });
  if (game.ball) dot(game.ball.x, game.ball.y, 4.5, '#ffffff');
}

/** Rivals only use skills that keep them running at the goal. */
const AI_SKILLS: SkillId[] = ['elastico', 'roulette', 'nutmeg', 'croqueta', 'stepover', 'body_feint', 'rainbow'];

const pad = { x: 0, y: 0, flicked: false, down: [] as boolean[] };
/** Standard mapping: A pass, B shoot, X skill, right stick skill by direction, Y lob, RT/RB sprint, Start pause. */
function pollGamepad(): void {
  const g = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
  if (!g) return;
  const [x = 0, y = 0] = g.axes;
  const live = Math.hypot(x, y) > 0.2;
  // Only touch the shared stick while the pad is moving it (or has just let go), so touch keeps working
  if (live || pad.x || pad.y) {
    input.joyX = pad.x = live ? x : 0;
    input.joyY = pad.y = live ? y : 0;
  }
  const now = g.buttons.map((b) => b.pressed);
  const edge = (i: number) => Boolean(now[i]) !== Boolean(pad.down[i]);
  const press = (i: number) => edge(i) && now[i];
  if (now.some((v, i) => v && !pad.down[i])) endReplay();
  if (press(9)) setPaused(!paused);
  if (!paused) {
    if (press(0)) doPassOrSwitch();
    if (press(3)) doLobPass();
    if (press(2)) doSkillOrBodyCheck();
    const [, , rx = 0, ry = 0] = g.axes, tilt = Math.hypot(rx, ry);
    if (tilt > 0.7 && !pad.flicked) flickSkill(rx, ry);
    pad.flicked = tilt > 0.7 || (pad.flicked && tilt > 0.35);
    if (edge(1)) (now[1] ? startShotCharge : releaseShotCharge)();
    if (edge(5) || edge(7)) input.turbo = Boolean(now[5] || now[7]);
  }
  pad.down = now;
}

function updateGame(rawDt: number): void {
  if (replayActive) {
    if (!world3d?.replaying) endReplay();
    return;
  }
  const dt = updateComboTimers(comboState, rawDt);
  simDt = dt;

  updateAmbientAndFx(dt);
  syncGLBHeroes(dt);

  if (!game.running || !game.ball) {
    updateCamera(rawDt);
    return;
  }

  if (game.pausedForGoal > 0) {
    game.pausedForGoal -= rawDt;
    updatePlayerAnimationsOnly(rawDt);

    const b = game.ball;
    if (!b.hiddenForMega) {
      b.vz -= 520 * rawDt;
      b.x += b.vx * rawDt;
      b.y += b.vy * rawDt;
      b.z += b.vz * rawDt;
      if (b.z < 0) {
        b.z = 0;
        b.vz = -b.vz * 0.4;
      }
      // Side nets hold the ball inside the goal
      const maxGoalY = GOAL_H / 2 - 14;
      if (Math.abs(b.x) > HALF_W && Math.abs(b.y) > maxGoalY) {
        b.y = Math.sign(b.y) * maxGoalY;
        b.vy *= -0.35;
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
      syncBallVisuals(rawDt);
    }
    updateCamera(rawDt);
    if (game.pausedForGoal <= 0) {
      if (world3d?.startReplay()) {
        replayActive = true;
        document.body.classList.add('replaying');
      } else resetPositions();
    }
    return;
  }

  // Match Clock
  game.timeLeft -= rawDt;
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
    game.homeBuff.timer -= rawDt;
    const label = game.homeBuff.type === 'coffee' ? '☕ Espresso Turbo' : '🍳 Escudo Sartén';
    $('hud-buff-pill').textContent = `${label} (${game.homeBuff.timer.toFixed(1)}s)`;
    if (game.homeBuff.timer <= 0) {
      game.homeBuff.type = null;
      $('hud-buff-pill').textContent = '';
    }
  }
  if (game.freezeAwayTimer > 0) {
    game.freezeAwayTimer -= rawDt;
    if (game.homeBuff.timer <= 0) {
      $('hud-buff-pill').textContent = `❄️ IA Congelada (${game.freezeAwayTimer.toFixed(1)}s)`;
    }
  } else if (game.homeBuff.timer <= 0) {
    $('hud-buff-pill').textContent = '';
  }

  // Shot Charge Bar (70%-86% Super/Perfect + 87%-100% Captain Mega-Strike!)
  if (game.chargingShot) {
    game.chargeValue = Math.min(1, game.chargeValue + rawDt * 1.12);
    $('charge-fill').style.width = Math.round(game.chargeValue * 100) + '%';
    const lbl = $('charge-label');
    const me = game.players[game.controlledIdx];
    const inSweet = game.chargeValue >= 0.7 && game.chargeValue <= 0.86;
    const inMega = game.chargeValue >= 0.87;
    sound.updateChargeSound(game.chargeValue, inSweet || inMega);

    if (me?.isCaptain && game.superMeter >= 100 && inMega) {
      lbl.textContent = '👑 ¡MEGATIRO MULTIBOLA!';
      lbl.className = 'text-[#facc15] font-black';
    } else if (game.superMeter >= 55 && inSweet) {
      lbl.textContent = '⚡ ¡SUPERTÉCNICA ANIME!';
      lbl.className = 'text-[#ff8a7a] font-black';
    } else if (inSweet) {
      lbl.textContent = '🔥 ¡PERFECTO!';
      lbl.className = 'text-[#fec163] font-black';
    } else {
      lbl.textContent = Math.round(game.chargeValue * 100) + '%';
      lbl.className = 'text-[#ffedc9]';
    }
  }

  // Arena Hazards & Electrified Fence Update!
  hazardSystem.update(
    dt,
    state.mapTheme,
    game.players.map((p) => ({
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      stunTimer: p.stunTimer,
      hasShield: p.team === 'home' && game.homeBuff.type === 'shield',
      team: p.team,
    })),
    game.ball && !game.ball.hiddenForMega
      ? {
          x: game.ball.x,
          y: game.ball.y,
          z: game.ball.z,
          vx: game.ball.vx,
          vy: game.ball.vy,
          vz: game.ball.vz,
          hasOwner: Boolean(game.ball.owner),
        }
      : null,
    {
      onPlayerZapped: (idx, reason, color) => {
        const pl = game.players[idx];
        if (!pl) return;
        pl.stunTimer = 1.65;
        triggerPlayerSquash(pl, 1.32, 0.7);
        if (game.ball && game.ball.owner === pl) game.ball.owner = null;
        cameraShake = 8;
        sound.playHazardHit();
        spawnBurst(pl.x, pl.y, color, 16);
        spawnFloatingPopup(pl.x, pl.y - 50, reason, color);
      },
      onBallIgnited: (color) => {
        setBallFireState(true, color);
        if (game.ball) game.ball.shotDamage = Math.max(game.ball.shotDamage, 30);
      },
      onShockwave: (x, y, color, scale) => {
        spawnShockwave(x, y, color, 0.38, scale);
      },
    },
  );

  // Update Captain Multi-Ball Mega-Strike Projectiles!
  if (megaManager.balls.length > 0) {
    const targetTeam = megaManager.balls[0]!.team === 'home' ? 'away' : 'home';
    const gk = game.players.find((p) => p.team === targetTeam && p.role === 'POR') ?? null;

    megaManager.update(
      dt,
      gk
        ? {
            x: gk.x,
            y: gk.y,
            spirit: gk.spirit,
            element: gk.element,
            onSave: (bx, by, drain, broken) => {
              gk.spirit = Math.max(0, gk.spirit - drain);
              gk.diveAnim = 0.5;
              gk.diveDir = by >= gk.y ? 1 : -1;
              triggerPlayerSquash(gk, 1.3, 0.74);
              if (broken) {
                gk.stunTimer = 1.5;
                sound.playGuardBreak();
                spawnFloatingPopup(gk.x, gk.y - 56, '💥 ¡GUARDIA ROTA!', 0xef4444);
              } else {
                sound.playKeeperSave();
                spawnBurst(bx, by, P.orangeLight, 16);
                spawnShockwave(bx, by, P.orangeLight, 0.35, 1.9);
                spawnFloatingPopup(gk.x, gk.y - 52, `🧤 -${drain} SP`, P.orangeLight);
              }
              updateControlledHUD();
            },
          }
        : null,
      {
        onTrail: (bx, by, bz, element) => kickFx?.shed(element, bx, by - bz),
        onSplitGoal: (team, bx, by) => registerGoal(team, bx, by, true),
        onWallHit: (bx, by, col) => {
          sound.playWallHit();
          spawnBurst(bx, by, col, 10);
        },
      },
    );

    // If all split balls finished and none scored (all saved/missed), restore main ball!
    if (megaManager.balls.length === 0 && game.pausedForGoal <= 0 && game.ball.hiddenForMega) {
      game.ball.hiddenForMega = false;
      game.ball.root.visible = true;
      game.ball.shadow.visible = true;
      game.ball.x = gk ? gk.x - 45 : 0;
      game.ball.y = gk ? gk.y : 0;
      game.ball.z = 80;
      game.ball.vx = -240;
      game.ball.vy = (Math.random() - 0.5) * 200;
      game.ball.vz = 110;
    }
  }

  // Spawn & animate special items
  game.itemSpawnTimer -= dt;
  if (game.itemSpawnTimer <= 0) {
    spawnItem();
    game.itemSpawnTimer = 7.5 + Math.random() * 4;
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
  const aiSpeedMult = diff === 'easy' ? 0.74 : diff === 'hard' ? 1.05 : 0.9;
  const oppTeam = getActiveOpponent();

  // Update all Players
  game.players.forEach((p, idx) => {
    if (p.stealCooldown > 0) p.stealCooldown -= dt;
    if (p.slideCooldown > 0) p.slideCooldown -= dt;
    if (p.dribbleCooldown > 0) p.dribbleCooldown -= dt;
    if (p.aiSuperCooldown > 0) p.aiSuperCooldown -= dt;

    // Losing the ball, or one's footing, ends the skill
    if (p.dribbleTimer > 0 && (p.stunTimer > 0 || game.ball?.owner !== p)) p.dribbleTimer = 0;
    if (p.burstTimer > 0) p.burstTimer -= dt;
    if (p.dribbleTimer > 0) {
      p.dribbleTimer -= dt;
      if (p.skill) {
        const t = SKILL_MOVES[p.skill.id].dur - Math.max(0, p.dribbleTimer) * SKILL_RATE;
        const { angle, speed } = skillMotion(p.skill, t);
        const dash = (470 + (p.rosterRef.vel / 100) * 140) * ((p.skillTech?.speedMult ?? 1.4) / 1.4);
        const v = p.dribbleTimer > 0 ? speed * SIZE / K : p.team === 'home' ? dash : dash * 0.6;
        p.vx = Math.cos(angle) * v;
        p.vy = Math.sin(angle) * v;
        p.facingX = Math.cos(angle);
        p.facingY = Math.sin(angle);
        if (p.dribbleTimer <= 0) p.burstTimer = 0.2;
        if (p.skill.duel && p.skillTech && t > SKILL_MOVES[p.skill.id].dur * 0.45) {
          p.skill.duel = false;
          resolveSkillDuel(p, p.skillTech);
        }
      }
      p.vis.dribbleRing.visible = true;
      p.vis.dribbleRing.scale.set(0.95 + Math.sin(performance.now() * 0.03) * 0.12);
    } else {
      p.vis.dribbleRing.visible = false;
    }
    if (p.bodyCheckTimer > 0) p.bodyCheckTimer -= dt;

    // Passive Spirit Regeneration!
    const regenRate = p.role === 'POR' ? 4.2 : 6.5;
    p.spirit = Math.min(p.maxSpirit, p.spirit + dt * regenRate);
    drawPlayerSpiritBar(p, p.role === 'POR' || (p.team === 'home' && idx === game.controlledIdx));

    p.squashX += (1 - p.squashX) * Math.min(1, dt * 13);
    p.squashY += (1 - p.squashY) * Math.min(1, dt * 13);

    p.vis.shield.visible = p.team === 'home' && game.homeBuff.type === 'shield';
    p.vis.ice.visible = p.team === 'away' && game.freezeAwayTimer > 0;

    if (p.vis.heroAura) {
      const hp = 0.92 + Math.sin(performance.now() * 0.006 + idx) * 0.1;
      p.vis.heroAura.scale.set(hp);
    }
    if (p.vis.aimArrow.visible) {
      p.vis.aimArrow.rotation = Math.atan2(p.facingY, p.facingX);
    }

    if (p.stunTimer > 0) {
      p.stunTimer -= dt;
      p.vx *= Math.pow(0.05, dt);
      p.vy *= Math.pow(0.05, dt);
      p.x = Math.max(-HALF_W + 18, Math.min(HALF_W - 18, p.x + p.vx * dt));
      p.y = Math.max(-HALF_H + 20, Math.min(HALF_H - 20, p.y + p.vy * dt));
      p.vis.root.position.set(p.x, p.y);
      p.vis.root.zIndex = p.y;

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

    // Active Slide Tackle physics + Real-Time Dribble Duel Counter Check!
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
      if (!b.hiddenForMega) {
        const dBall = Math.hypot(p.x - b.x, p.y - b.y);
        if (dBall < 54 && b.z < 55 && b.owner !== p) {
          if (b.owner && b.owner.team !== p.team) {
            const victim = b.owner;
            // If ball carrier is mid-Skill Dribble -> Carrier wins the Dribble Duel!
            if (victim.dribbleTimer > 0) {
              p.stunTimer = 1.9;
              p.slideTimer = 0;
              triggerPlayerSquash(p, 1.35, 0.7);
              sound.playDuelWin();
              spawnBurst(victim.x, victim.y, ELEMENTS[victim.element].color, 20);
              if (victim.team === 'home') {
                comboState.totalDuelsWon++;
                addComboAction(comboState, 130, 1);
                triggerMicroSlowMo(comboState, 0.25, 0.28);
                showToast('🌀 ¡BARRIDA ESQUIVADA CON REGATE!', 'cyan', 1200);
              }
              return;
            }

            victim.stunTimer = 1.75;
            victim.stealCooldown = 0.85;
            triggerPlayerSquash(victim, 1.32, 0.72);
            b.owner = p;
            checkElectricFenceSlam(victim);
            cameraShake = 9;
            sound.playTackleSteal();
            spawnBurst(victim.x, victim.y, P.tealLight, 18);
            spawnShockwave(victim.x, victim.y, P.tealLight, 0.35, 1.8);
            if (p.team === 'home') {
              game.superMeter = Math.min(100, game.superMeter + 18);
              showToast('🛝 ¡BARRIDA SIN FALTA!', 'cyan', 1000);
              spawnFloatingPopup(p.x, p.y - 48, '¡BARRIDA! 🛝', P.tealLight);
            } else {
              resetCombo(comboState);
            }
            updateControlledHUD();
          } else if (!b.owner) {
            b.owner = p;
            game.curveForce = 0;
            setBallFireState(false);
            sound.playPass();
            spawnBurst(b.x, b.y, P.tealLight, 12);
            updateControlledHUD();
          }
        }
      }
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

    const baseVel = 202 + (p.rosterRef.vel / 100) * 168;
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
        p.rosterRef.stamina = Math.max(0, p.rosterRef.stamina - dt * 13);
      } else {
        p.rosterRef.stamina = Math.min(100, p.rosterRef.stamina + dt * 4.0);
      }
      if (p.dribbleTimer > 0) {
        speed *= 1.32;
        isSprinting = true;
      }
      if (game.homeBuff.type === 'coffee') {
        speed *= 1.45;
        isSprinting = true;
      }
    } else {
      speed *= p.team === 'away' ? aiSpeedMult : 0.93;
      const b = game.ball!;
      let tx = p.homeX;
      let ty = p.homeY;

      // Track first Mega-Strike ball if active, else main ball
      const trackBall = megaManager.balls[0] ?? b;

      if (p.role === 'POR') {
        tx = p.homeX;
        ty = Math.max(-GOAL_H / 2 + 20, Math.min(GOAL_H / 2 - 20, trackBall.y * 0.88));
        if (b.owner === p && p.team === 'away' && Math.random() < dt * 1.1) aiPass(p, 700, 150);
      } else if (b.owner === p) {
        tx = -HALF_W + 65;
        ty = Math.sin(performance.now() * 0.002 + idx) * 105;

        // Rival AI occasional slide-dodge / skill dash
        const me = game.players[game.controlledIdx];
        if (me && diff !== 'easy' && p.x > -HALF_W + 200 && Math.hypot(me.x - p.x, me.y - p.y) < 105 && Math.random() < dt * (diff === 'hard' ? 1.7 : 0.9)) {
          aiPass(p, 640, 72);
        }
        if (me && Math.hypot(me.x - p.x, me.y - p.y) < 82 && p.spirit >= 25 && p.dribbleCooldown <= 0 && Math.random() < dt * 2.2) {
          p.spirit -= 22;
          startSkill(p, AI_SKILLS[Math.floor(Math.random() * AI_SKILLS.length)]!);
          p.dribbleCooldown = 1.6;
        }

        // Rival AI Shot or Captain Super Shot!
        if (b.owner === p && p.x < -155 && Math.random() < dt * 2.2) {
          const gx = -HALF_W - p.x;
          const gy = (Math.random() - 0.5) * 115 - p.y;
          const d = Math.hypot(gx, gy) || 1;
          p.kickAnim = 0.36;
          triggerPlayerSquash(p, 1.26, 0.78);
          b.owner = null;
          p.stealCooldown = 0.5;

          const useEnemySuper = p.isCaptain && p.aiSuperCooldown <= 0 && diff !== 'easy' && Math.random() < 0.45;
          if (useEnemySuper) {
            p.aiSuperCooldown = 12;
            p.superAnim = 0.75;
            const eCol = ELEMENTS[oppTeam.element].color;
            sound.playAnimeCutIn();
            sound.playPerfectShot();
            showAnimeCutIn({
              playerName: `👑 ${oppTeam.captainName}`,
              techName: oppTeam.shotName,
              element: oppTeam.element,
              badgeText: `${oppTeam.flag} SUPERTÉCNICA RIVAL`,
              isEnemy: true,
              durationMs: 1400,
            });
            b.vx = (gx / d) * 860;
            b.vy = (gy / d) * 860;
            b.vz = 135;
            b.shotDamage = 42;
            b.shotElement = oppTeam.element;
            b.isSuperShot = true;
            setBallFireState(true, eCol);
            spawnKick(2, eCol, oppTeam.element);
          } else {
            b.vx = (gx / d) * 690;
            b.vy = (gy / d) * 690;
            b.vz = 95;
            b.shotDamage = 20;
            b.shotElement = p.element;
            b.isSuperShot = false;
            sound.playShot(0.65);
            setBallFireState(false);
            spawnKick(0, 0xffffff, p.element);
          }
          triggerBallSquash(0.3, Math.atan2(gy, gx));
        }
      } else if (!b.hiddenForMega) {
        const distToBall = Math.hypot(p.x - b.x, p.y - b.y);
        // With a single outfield player nobody else can fetch the ball, so range does not matter.
        const alone = state.format === '1v1' || state.format === '2v2';
        const chase =
          (p.team === 'away' && (alone || distToBall < 350)) ||
          (p.team === 'home' && !b.owner && (alone || distToBall < 235));
        if (chase) {
          tx = b.x;
          ty = b.y;
          // Rival AI aggressive slide tackle on hard/normal
          if (
            p.team === 'away' &&
            b.owner?.team === 'home' &&
            distToBall < 88 &&
            p.slideCooldown <= 0 &&
            Math.random() < dt * (diff === 'hard' ? 1.8 : 0.9)
          ) {
            const ang = Math.atan2(b.y - p.y, b.x - p.x);
            p.slideDirX = Math.cos(ang);
            p.slideDirY = Math.sin(ang);
            p.vx = p.slideDirX * 490;
            p.vy = p.slideDirY * 490;
            p.slideTimer = 0.34;
            p.slideCooldown = 1.8;
            sound.playSlideTackle();
          }
        } else {
          const shiftX = Math.max(-215, Math.min(215, b.x * 0.36));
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

    if (p.dribbleTimer <= 0 && p.burstTimer <= 0 && p.bodyCheckTimer <= 0) {
      p.vx = p.vx * 0.72 + moveX * speed * 0.28;
      p.vy = p.vy * 0.72 + moveY * speed * 0.28;
    }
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

    p.vis.body.scale.set(p.squashX, p.squashY);
    if (p.vis.glbSprite) {
      const baseScale = 124 / 240;
      p.vis.glbSprite.scale.set(baseScale * p.squashX, baseScale * p.squashY);
    }

    p.vis.root.position.set(p.x, p.y);
    p.vis.root.zIndex = p.y;

    // Ball Pickup / Tsubasa & Inazuma Goalkeeper Spirit Save vs Guard Break!
    if (p.stealCooldown <= 0 && !game.ball!.hiddenForMega) {
      const b = game.ball!;
      const distBall = Math.hypot(p.x - b.x, p.y - b.y);
      const ballSpd = Math.hypot(b.vx, b.vy);

      if (p.role === 'POR' && !b.owner && ballSpd > 390 && distBall < 58 && b.z < 96) {
        // Only save shots heading toward this keeper's goal
        const headingToMyGoal = (p.team === 'away' && b.vx > 0) || (p.team === 'home' && b.vx < 0);
        if (headingToMyGoal) {
          const elemMult = getElementMultiplier(b.shotElement, p.element);
          const spiritDrain = Math.round(b.shotDamage * elemMult);

          if (p.spirit >= 20 && p.spirit >= spiritDrain * 0.68) {
            p.spirit = Math.max(0, p.spirit - spiritDrain);
            p.diveAnim = 0.54;
            p.diveDir = b.y >= p.y ? 1 : -1;
            p.stealCooldown = 0.55;
            triggerPlayerSquash(p, 1.28, 0.76);

            b.vx = -b.vx * 0.52;
            b.vy = (Math.random() - 0.5) * 340;
            b.vz = 128;
            b.isSuperShot = false;
            triggerBallSquash(0.36, 0);
            setBallFireState(false);

            cameraShake = 9;
            sound.playKeeperSave();

            const saveCol = ELEMENTS[p.element].color;
            spawnBurst(b.x, b.y, saveCol, 22);
            spawnShockwave(b.x, b.y, saveCol, 0.4, 2.1);
            spawnFloatingPopup(p.x, p.y - 54, '🧤 ¡ATAJADA!', saveCol);
            updateControlledHUD();
            return;
          } else {
            // GUARD BREAK! GK Spirit shattered -> Keeper blown back & ball rockets into goal!
            p.spirit = 0;
            p.stunTimer = 1.6;
            p.vx = b.vx * 0.35;
            triggerPlayerSquash(p, 1.4, 0.65);
            sound.playGuardBreak();
            spawnBurst(p.x, p.y, 0xef4444, 24);
            spawnFloatingPopup(p.x, p.y - 56, '💥 ¡ESPÍRITU ROTO!', 0xef4444);
            updateControlledHUD();
            return;
          }
        }
      }

      if (distBall < 36 && b.z < 52) {
        if (!b.owner) {
          b.owner = p;
          b.isSuperShot = false;
          game.curveForce = 0;
          game.stunBallRadius = 0;
          setBallFireState(false);
          if (p.team === 'home') {
            game.controlledIdx = idx;
          } else {
            resetCombo(comboState);
          }
          updateControlledHUD();
        } else if (b.owner.team !== p.team) {
          if (b.owner.dribbleTimer > 0) {
            // Attacker's Skill Dribble beats defender's contact!
            p.stunTimer = 1.5;
            triggerPlayerSquash(p, 1.32, 0.72);
            sound.playDuelWin();
            if (b.owner.team === 'home') {
              comboState.totalDuelsWon++;
              addComboAction(comboState, 110, 1);
              spawnFloatingPopup(b.owner.x, b.owner.y - 50, '🌀 ¡REGATE!', ELEMENTS[b.owner.element].color);
            }
            updateControlledHUD();
          } else if (b.owner.team === 'home' && game.homeBuff.type === 'shield') {
            p.stunTimer = 1.8;
            triggerPlayerSquash(p, 1.3, 0.72);
            sound.playShieldBlock();
            spawnBurst(p.x, p.y, P.tealLight, 15);
            spawnShockwave(p.x, p.y, P.tealLight, 0.3, 1.5);
          } else {
            const prev = b.owner;
            prev.stealCooldown = 0.68;
            b.owner = p;
            sound.playPass();
            if (p.team === 'home') {
              game.controlledIdx = idx;
              spawnFloatingPopup(p.x, p.y - 46, '¡ROBO!', P.tealLight);
            } else {
              resetCombo(comboState);
            }
            updateControlledHUD();
          }
        }
      }
    }
  });

  // Update Main Ball Physics
  const b = game.ball;
  if (!b.hiddenForMega) {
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
      if (game.stunBallRadius > 0) {
        game.players.forEach((p) => {
          if (p.team === 'away' && p.role !== 'POR' && p.stunTimer <= 0 && Math.hypot(p.x - b.x, p.y - b.y) < game.stunBallRadius) {
            p.stunTimer = 1.5;
            triggerPlayerSquash(p, 1.3, 0.72);
            sound.playShieldBlock();
            spawnBurst(p.x, p.y, game.ballTrailColor, 14);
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
        if (ballSpd < 220) {
          setBallFireState(false);
          game.stunBallRadius = 0;
        }
      }

      const wallSpark = MAP_THEMES[state.mapTheme].wallSparkColor;

      // Top / Bottom wall ricochets (Street Power wall-pass combo bonus!)
      if (b.y < -HALF_H + 12) {
        b.y = -HALF_H + 12;
        b.vy = Math.abs(b.vy) * 0.9;
        triggerBallSquash(0.28, Math.PI / 2);
        sound.playWallHit();
        spawnBurst(b.x, b.y, wallSpark, 7);
        if (b.lastTouchTeam === 'home' && ballSpd > 280) {
          addComboAction(comboState, 35, 1);
        }
      } else if (b.y > HALF_H - 12) {
        b.y = HALF_H - 12;
        b.vy = -Math.abs(b.vy) * 0.9;
        triggerBallSquash(0.28, Math.PI / 2);
        sound.playWallHit();
        spawnBurst(b.x, b.y, wallSpark, 7);
        if (b.lastTouchTeam === 'home' && ballSpd > 280) {
          addComboAction(comboState, 35, 1);
        }
      }

      const inGoalMouth = Math.abs(b.y) < GOAL_H / 2 - 8 && b.z < 114;
      if (b.x > HALF_W) {
        if (inGoalMouth) {
          registerGoal('home', b.x, b.y, false);
        } else {
          b.x = HALF_W - 12;
          b.vx = -Math.abs(b.vx) * 0.88;
          triggerBallSquash(0.3, 0);
          soundEndLine(b, ballSpd);
          spawnBurst(b.x, b.y, wallSpark, 7);
        }
      } else if (b.x < -HALF_W) {
        if (inGoalMouth) {
          registerGoal('away', b.x, b.y, false);
        } else {
          b.x = -HALF_W + 12;
          b.vx = Math.abs(b.vx) * 0.88;
          triggerBallSquash(0.3, 0);
          soundEndLine(b, ballSpd);
          spawnBurst(b.x, b.y, wallSpark, 7);
        }
      }
    }
  }

  syncBallVisuals(dt);
  updateCamera(rawDt);

  benchRefreshAcc += rawDt;
  if (benchRefreshAcc >= 0.65) {
    benchRefreshAcc = 0;
    updateControlledHUD();
    renderLiveBench();
  }
}

// ==========================================================
// 10. RESIZE, FULLSCREEN, CONTROLS & SOUND MENU
// ==========================================================
function resizePixi(): void {
  if (!app) return;
  const container = $('pixi-container');
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || 360;
  app.renderer.resize(w, h);
  world3d?.resize(w, h);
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
  $('portrait-tip').classList.toggle('hidden', use3D || !(game.running && isPortrait && isMobileWidth));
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
  document.addEventListener('click', (e) => { if (!game.running && (e.target as Element).closest?.('button')) sound.playUiClick(); });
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

function setFormat(format: MatchFormat): void {
  state.format = format;
  ($('format-select') as HTMLSelectElement).value = format;
  document.querySelectorAll<HTMLButtonElement>('[data-pick-format]').forEach((btn) => {
    const active = btn.getAttribute('data-pick-format') === format;
    btn.setAttribute('aria-pressed', String(active));
    btn.className = `py-2 rounded-xl border-2 font-black text-xs transition ${
      active
        ? 'border-[#fec163] bg-[#fec163]/25 text-[#ffedc9] scale-105'
        : 'border-[#ffd58b]/30 bg-[#1c0c20]/80 text-[#ffedc9]/80 hover:border-[#fec163]'
    }`;
  });
  updateHeaderStats();
  syncTeamToPixi();
  renderLiveBench();
}

function bindEventsAndBoot(): void {
  populateRivalSelect();

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab') || 'arena'));
  });

  $('btn-play-next-league').addEventListener('click', () => {
    ($('match-mode-select') as HTMLSelectElement).value = 'league';
    switchTab('arena');
    startMatch();
  });

  $('format-select').addEventListener('change', (e) => {
    setFormat((e.target as HTMLSelectElement).value as MatchFormat);
    showToast(`⚽ FORMATO ${state.format} ACTIVADO`, 'amber', 1100);
  });

  $('hazards-select').addEventListener('change', (e) => {
    hazardSystem.enabled = (e.target as HTMLSelectElement).value === 'on';
    hazardSystem.resetMatch(state.mapTheme);
    showToast(hazardSystem.enabled ? '⚠️ TRAMPAS DE ESTADIO ACTIVADAS' : '⚡ SOLO VALLA ELECTRIFICADA', 'cyan', 1100);
  });

  $('rival-select').addEventListener('change', () => {
    const opp = getActiveOpponent();
    $('hud-away-name').textContent = `${opp.flag} ${opp.name}`;
    if (!game.running) createPlayers();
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

  // On phones the whole page goes full screen, so the menus stay reachable between matches
  const fullscreenTarget = () => (phoneLayout.matches ? document.documentElement : arenaWrapper);

  const enterLandscapeFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        const anyWrap = fullscreenTarget() as HTMLElement & { webkitRequestFullscreen?: () => void };
        if (anyWrap.requestFullscreen) await anyWrap.requestFullscreen({ navigationUI: 'hide' });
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

  $('map-select').addEventListener('change', (e) => {
    setMapTheme((e.target as HTMLSelectElement).value as MapThemeId);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-pick-format]').forEach((btn) => {
    btn.addEventListener('click', () => setFormat(btn.getAttribute('data-pick-format') as MatchFormat));
  });
  setFormat(state.format);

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
  const btnLob = $('btn-lob');
  const btnSkill = $('btn-skill');
  const btnShoot = $('btn-shoot');
  const btnTurbo = $('btn-turbo');

  btnPass.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btnPass.classList.add('pressed');
    doPassOrSwitch();
  });
  btnPass.addEventListener('pointerup', () => btnPass.classList.remove('pressed'));
  btnPass.addEventListener('pointercancel', () => btnPass.classList.remove('pressed'));

  btnLob.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btnLob.classList.add('pressed');
    doLobPass();
  });
  btnLob.addEventListener('pointerup', () => btnLob.classList.remove('pressed'));
  btnLob.addEventListener('pointercancel', () => btnLob.classList.remove('pressed'));

  // With the ball: tap for the player's own dribble, swipe towards where it should come out
  let swipe: { x: number; y: number } | null = null;
  btnSkill.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btnSkill.classList.add('pressed');
    if (game.ball && game.ball.owner === game.players[game.controlledIdx]) {
      swipe = { x: e.clientX, y: e.clientY };
      btnSkill.setPointerCapture(e.pointerId);
    } else doSkillOrBodyCheck();
  });
  btnSkill.addEventListener('pointermove', (e) => {
    if (!swipe || Math.hypot(e.clientX - swipe.x, e.clientY - swipe.y) < 20) return;
    flickSkill(e.clientX - swipe.x, e.clientY - swipe.y);
    swipe = null;
  });
  btnSkill.addEventListener('pointerup', () => {
    btnSkill.classList.remove('pressed');
    if (swipe) doSkillOrBodyCheck();
    swipe = null;
  });
  btnSkill.addEventListener('pointercancel', () => {
    btnSkill.classList.remove('pressed');
    swipe = null;
  });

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
    if (replayActive && !e.repeat) {
      endReplay();
      return;
    }
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat && game.running) {
      setPaused(!paused);
      return;
    }
    if (paused) return;
    if (e.code === 'KeyM' && !e.repeat) {
      const muted = sound.toggleMute();
      showToast(muted ? '🔇 AUDIO SILENCIADO' : '🔊 AUDIO ACTIVADO', 'amber', 900);
      return;
    }
    if (input.keys[e.code]) return;
    input.keys[e.code] = true;
    if (e.code === 'KeyJ' || e.code === 'KeyX') doPassOrSwitch();
    if (e.code === 'KeyQ' || e.code === 'KeyC') doLobPass();
    if (e.code === 'KeyE' || e.code === 'KeyU') doSkillOrBodyCheck();
    // 1 ahead, 2 left, 3 right, 4 back, as the player sees it
    const flick = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code), who = game.players[game.controlledIdx];
    if (flick >= 0 && who) {
      const a = Math.atan2(who.facingY, who.facingX) + [0, -1, 1, 2][flick]! * (Math.PI / 2);
      flickSkill(Math.cos(a), Math.sin(a));
    }
    if (e.code === 'KeyK' || e.code === 'Space') startShotCharge();
  });

  window.addEventListener('keyup', (e) => {
    input.keys[e.code] = false;
    if (e.code === 'KeyK' || e.code === 'Space') releaseShotCharge();
  });

  $('btn-start-match').addEventListener('click', () => {
    if (phoneLayout.matches && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    startMatch();
  });
  // On phones the match options live in the start card and the bench in the pause menu
  const placeForDevice = () => {
    const phone = phoneLayout.matches;
    if (phone) {
      $('overlay-options').append($('match-top-bar'));
      $('pause-bench').append($('bench-panel'));
    } else {
      $('tab-arena').prepend($('match-top-bar'));
      $('tab-arena').append($('bench-panel'));
    }
    window.setTimeout(resizePixi, 60);
  };
  phoneLayout.addEventListener('change', placeForDevice);
  placeForDevice();
  arenaWrapper.addEventListener('pointerdown', endReplay);
  $('btn-pause').addEventListener('click', () => setPaused(!paused));
  $('btn-resume').addEventListener('click', () => setPaused(false));
  $('btn-quit').addEventListener('click', () => {
    setPaused(false);
    game.timeLeft = 0;
  });
  $('radar').classList.toggle('hidden', !use3D);
  $('btn-view').textContent = use3D ? '🎥 Vista: 3D' : '🗺️ Vista: 2D clásica';
  $('btn-view').addEventListener('click', () => {
    localStorage.setItem(VIEW_KEY, use3D ? '2d' : '3d');
    location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.running) setPaused(true);
  });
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

// Handle for the automated checks; never part of a build
if (import.meta.env.DEV) {
  Object.assign(window, { __so: { game, sound, state, input, finishMatch, resetPositions, get world3d() { return world3d; }, get replaying() { return replayActive; } } });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindEventsAndBoot);
} else {
  bindEventsAndBoot();
}
