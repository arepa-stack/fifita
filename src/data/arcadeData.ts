import type { HeroKey } from '../render/heroBridge';
import { P } from '../render/palette';
import type { MapThemeId } from '../render/stadiumView';

export type RoleId = 'POR' | 'DEF' | 'MED' | 'DEL';
export type StatKey = 'vel' | 'tir' | 'pas' | 'fis';
export type ElementId = 'fire' | 'wind' | 'thunder' | 'ice';
export type MatchFormat = '1v1' | '2v2' | '3v3' | '4v4' | '5v5';

export interface ElementMeta {
  id: ElementId;
  label: string;
  icon: string;
  color: number;
  cssColor: string;
  beats: ElementId;
}

export const ELEMENTS: Record<ElementId, ElementMeta> = {
  fire: {
    id: 'fire',
    label: 'Fuego',
    icon: '🔥',
    color: 0xff6b00,
    cssColor: '#ff7b29',
    beats: 'ice',
  },
  ice: {
    id: 'ice',
    label: 'Hielo',
    icon: '❄️',
    color: 0x38bdf8,
    cssColor: '#7dd3fc',
    beats: 'wind',
  },
  wind: {
    id: 'wind',
    label: 'Viento',
    icon: '🌀',
    color: 0xf472b6,
    cssColor: '#f472b6',
    beats: 'thunder',
  },
  thunder: {
    id: 'thunder',
    label: 'Rayo',
    icon: '⚡',
    color: 0x00f0ff,
    cssColor: '#22d3ee',
    beats: 'fire',
  },
};

/** Returns >1 if attacker has elemental advantage (Inazuma Eleven style). */
export function getElementMultiplier(atk: ElementId, def: ElementId): number {
  if (ELEMENTS[atk].beats === def) return 1.28;
  if (ELEMENTS[def].beats === atk) return 0.85;
  return 1.0;
}

import type { SkillId } from './skillMoves';

export interface SuperTechnique {
  id: string;
  name: string;
  category: 'shot' | 'dribble' | 'keeper' | 'mega';
  element: ElementId;
  unlockLevel: number;
  spiritCost: number;
  keeperDamage: number;
  speedMult: number;
  curve: number;
  stunRadius: number;
  splitBalls?: number;
  /** Dribbles: the captured move they perform. */
  skill?: SkillId;
  tagline: string;
}

export const SUPER_TECHNIQUES: Record<string, SuperTechnique> = {
  // SHOT TECHNIQUES (Tsubasa + Inazuma)
  gomu_meteor: {
    id: 'gomu_meteor',
    name: 'Gomu-Rasen Meteoro',
    category: 'shot',
    element: 'fire',
    unlockLevel: 1,
    spiritCost: 30,
    keeperDamage: 52,
    speedMult: 1.28,
    curve: 0,
    stunRadius: 0,
    tagline: 'Cañonazo ígneo directo que calcina el Espíritu del arquero.',
  },
  banana_tornado: {
    id: 'banana_tornado',
    name: 'Tornado Sakura Curvo',
    category: 'shot',
    element: 'wind',
    unlockLevel: 1,
    spiritCost: 28,
    keeperDamage: 44,
    speedMult: 1.18,
    curve: 690,
    stunRadius: 0,
    tagline: 'Efecto envolvente estilo Drive/Banana Shot que esquiva al portero.',
  },
  railgun_pem: {
    id: 'railgun_pem',
    name: 'Cañonazo Tigre PEM',
    category: 'shot',
    element: 'thunder',
    unlockLevel: 1,
    spiritCost: 30,
    keeperDamage: 48,
    speedMult: 1.24,
    curve: 0,
    stunRadius: 96,
    tagline: 'Disparo rectilíneo electrificado que aturde defensas a su paso.',
  },
  blizzard_wolf: {
    id: 'blizzard_wolf',
    name: 'Ventisca Lobo Polar',
    category: 'shot',
    element: 'ice',
    unlockLevel: 2,
    spiritCost: 32,
    keeperDamage: 55,
    speedMult: 1.22,
    curve: 240,
    stunRadius: 70,
    tagline: 'Proyectil bajo cero que congela los reflejos del guardameta.',
  },
  phoenix_drive: {
    id: 'phoenix_drive',
    name: 'Fénix del Almuerzo',
    category: 'shot',
    element: 'fire',
    unlockLevel: 3,
    spiritCost: 35,
    keeperDamage: 64,
    speedMult: 1.34,
    curve: 310,
    stunRadius: 85,
    tagline: 'Ave de fuego legendaria con caída súbita frente al travesaño.',
  },
  oni_slash_shot: {
    id: 'oni_slash_shot',
    name: 'Corte Santoryu Relámpago',
    category: 'shot',
    element: 'thunder',
    unlockLevel: 4,
    spiritCost: 36,
    keeperDamage: 66,
    speedMult: 1.36,
    curve: -420,
    stunRadius: 105,
    tagline: 'Tajo triple supersónico con curva invertida letal.',
  },

  // DRIBBLE / SKILL TECHNIQUES (Tsubasa RONC + Street Power)
  flash_step: {
    id: 'flash_step',
    name: 'Paso Relámpago Street',
    category: 'dribble',
    element: 'thunder',
    unlockLevel: 1,
    spiritCost: 20,
    keeperDamage: 0,
    speedMult: 1.45,
    curve: 0,
    stunRadius: 58,
    skill: 'elastico',
    tagline: 'Elástica callejera con destello eléctrico que rompe cinturas.',
  },
  flame_feint: {
    id: 'flame_feint',
    name: 'Regate Wok Ardiente',
    category: 'dribble',
    element: 'fire',
    unlockLevel: 1,
    spiritCost: 20,
    keeperDamage: 0,
    speedMult: 1.42,
    curve: 0,
    stunRadius: 64,
    skill: 'roulette',
    tagline: 'Giro 360° envuelto en brasas que deja mareado al defensor.',
  },
  gale_nutmeg: {
    id: 'gale_nutmeg',
    name: 'Caño Huracán',
    category: 'dribble',
    element: 'wind',
    unlockLevel: 2,
    spiritCost: 18,
    keeperDamage: 0,
    speedMult: 1.5,
    curve: 0,
    stunRadius: 54,
    skill: 'nutmeg',
    tagline: 'Túnel acrobático a máxima velocidad con impulso de viento.',
  },
  frost_glide: {
    id: 'frost_glide',
    name: 'Deslize Cero Absoluto',
    category: 'dribble',
    element: 'ice',
    unlockLevel: 3,
    spiritCost: 22,
    keeperDamage: 0,
    speedMult: 1.44,
    curve: 0,
    stunRadius: 68,
    skill: 'croqueta',
    tagline: 'Patinaje gélido que congela los tobillos del marcador.',
  },

  volt_stepover: {
    id: 'volt_stepover',
    name: 'Bicicleta Voltio',
    category: 'dribble',
    element: 'thunder',
    unlockLevel: 1,
    spiritCost: 18,
    keeperDamage: 0,
    speedMult: 1.42,
    curve: 0,
    stunRadius: 56,
    skill: 'stepover',
    tagline: 'Pasa el pie sobre el balón y sale por el otro lado.',
  },
  ghost_feint: {
    id: 'ghost_feint',
    name: 'Amague Fantasma',
    category: 'dribble',
    element: 'wind',
    unlockLevel: 1,
    spiritCost: 16,
    keeperDamage: 0,
    speedMult: 1.4,
    curve: 0,
    stunRadius: 54,
    skill: 'body_feint',
    tagline: 'Carga el cuerpo a un lado y desaparece por el otro.',
  },
  zero_drag: {
    id: 'zero_drag',
    name: 'Pisada Bajo Cero',
    category: 'dribble',
    element: 'ice',
    unlockLevel: 1,
    spiritCost: 18,
    keeperDamage: 0,
    speedMult: 1.4,
    curve: 0,
    stunRadius: 60,
    skill: 'drag_back',
    tagline: 'Pisa el balón hacia atrás y sale en sentido contrario.',
  },
  ember_spin: {
    id: 'ember_spin',
    name: 'McGeady Abrasador',
    category: 'dribble',
    element: 'fire',
    unlockLevel: 2,
    spiritCost: 20,
    keeperDamage: 0,
    speedMult: 1.44,
    curve: 0,
    stunRadius: 62,
    skill: 'mcgeady',
    tagline: 'Recorte seco de 90 grados con giro.',
  },
  glacier_chop: {
    id: 'glacier_chop',
    name: 'Recorte Glacial',
    category: 'dribble',
    element: 'ice',
    unlockLevel: 2,
    spiritCost: 20,
    keeperDamage: 0,
    speedMult: 1.44,
    curve: 0,
    stunRadius: 60,
    skill: 'ron_chop',
    tagline: 'Recorte por detrás de la pierna de apoyo.',
  },
  spark_heels: {
    id: 'spark_heels',
    name: 'Tacón Centella',
    category: 'dribble',
    element: 'thunder',
    unlockLevel: 3,
    spiritCost: 20,
    keeperDamage: 0,
    speedMult: 1.5,
    curve: 0,
    stunRadius: 58,
    skill: 'heel_to_heel',
    tagline: 'Dos toques de tacón y arranque explosivo.',
  },
  flame_hop: {
    id: 'flame_hop',
    name: 'Salto de Brasas',
    category: 'dribble',
    element: 'fire',
    unlockLevel: 3,
    spiritCost: 20,
    keeperDamage: 0,
    speedMult: 1.44,
    curve: 0,
    stunRadius: 60,
    skill: 'ball_hop',
    tagline: 'Levanta el balón y salta por encima de la entrada.',
  },
  sky_rainbow: {
    id: 'sky_rainbow',
    name: 'Sombrero Tornado',
    category: 'dribble',
    element: 'wind',
    unlockLevel: 4,
    spiritCost: 24,
    keeperDamage: 0,
    speedMult: 1.46,
    curve: 0,
    stunRadius: 70,
    skill: 'rainbow',
    tagline: 'El balón vuela por encima de la cabeza del rival.',
  },

  // KEEPER SAVE TECHNIQUES (Inazuma Eleven + Tsubasa GK Spirit)
  divine_pan: {
    id: 'divine_pan',
    name: 'Mano Sartén Divina',
    category: 'keeper',
    element: 'fire',
    unlockLevel: 1,
    spiritCost: 28,
    keeperDamage: 0,
    speedMult: 1,
    curve: 0,
    stunRadius: 0,
    tagline: ' Invoca un wok gigante dorado que repele cañonazos en llamas.',
  },
  glacier_wall: {
    id: 'glacier_wall',
    name: 'Muro Cámara Fría',
    category: 'keeper',
    element: 'ice',
    unlockLevel: 2,
    spiritCost: 26,
    keeperDamage: 0,
    speedMult: 1,
    curve: 0,
    stunRadius: 0,
    tagline: 'Levanta un témpano blindado frente a la línea de gol.',
  },
  cyber_matrix_net: {
    id: 'cyber_matrix_net',
    name: 'Escudo Matrix PEM',
    category: 'keeper',
    element: 'thunder',
    unlockLevel: 3,
    spiritCost: 25,
    keeperDamage: 0,
    speedMult: 1,
    curve: 0,
    stunRadius: 0,
    tagline: 'Red holográfica de alto voltaje que absorbe disparos múltiples.',
  },

  // CAPTAIN MEGA-STRIKES (Mario Strikers Charged Multi-Ball!)
  mega_meteor_storm: {
    id: 'mega_meteor_storm',
    name: 'MEGATIRO: Lluvia Gomu-Meteoro',
    category: 'mega',
    element: 'fire',
    unlockLevel: 1,
    spiritCost: 40,
    keeperDamage: 38,
    speedMult: 1.25,
    curve: 0,
    stunRadius: 90,
    splitBalls: 4,
    tagline: 'El Capitán se eleva y divide el balón en 4 meteoritos ardientes.',
  },
  mega_sakura_blossom: {
    id: 'mega_sakura_blossom',
    name: 'MEGATIRO: Tormenta Mil Pétalos',
    category: 'mega',
    element: 'wind',
    unlockLevel: 1,
    spiritCost: 40,
    keeperDamage: 35,
    speedMult: 1.22,
    curve: 340,
    stunRadius: 80,
    splitBalls: 4,
    tagline: 'Divide el esférico en 4 ráfagas curvas que rodean al arquero.',
  },
  mega_asura_thunder: {
    id: 'mega_asura_thunder',
    name: 'MEGATIRO: Asura Relámpago x5',
    category: 'mega',
    element: 'thunder',
    unlockLevel: 2,
    spiritCost: 45,
    keeperDamage: 36,
    speedMult: 1.3,
    curve: 0,
    stunRadius: 100,
    splitBalls: 5,
    tagline: '¡Ráfaga suprema de 5 proyectiles eléctricos consecutivos!',
  },
};

export interface RosterMember {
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
  isCaptain: boolean;
  element: ElementId;
  level: number;
  xp: number;
  shotTechId: string;
  dribbleTechId: string;
  keeperTechId: string;
  megaTechId: string;
  skin: number;
  hair: number;
  hero: HeroKey | null;
}

export interface WorldLeagueTeam {
  id: string;
  name: string;
  flag: string;
  region: string;
  captainName: string;
  captainHero: HeroKey | null;
  element: ElementId;
  homeArena: MapThemeId;
  megaSplitCount: number;
  megaName: string;
  shotName: string;
  keeperTechName: string;
  rating: number;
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

export function xpForNextLevel(level: number): number {
  return 80 + (level - 1) * 55;
}

export const DEFAULT_ROSTER: RosterMember[] = [
  {
    id: 1,
    name: 'Nico "Muro"',
    pos: 'POR',
    num: 1,
    vel: 68,
    tir: 58,
    pas: 72,
    fis: 85,
    stamina: 100,
    starter: true,
    isCaptain: false,
    element: 'fire',
    level: 1,
    xp: 0,
    shotTechId: 'railgun_pem',
    dribbleTechId: 'flash_step',
    keeperTechId: 'divine_pan',
    megaTechId: 'mega_meteor_storm',
    skin: 0xf1c27d,
    hair: 0x2b1430,
    hero: null,
  },
  {
    id: 2,
    name: 'Mateo "Tank"',
    pos: 'DEF',
    num: 4,
    vel: 74,
    tir: 68,
    pas: 75,
    fis: 88,
    stamina: 100,
    starter: true,
    isCaptain: false,
    element: 'thunder',
    level: 1,
    xp: 0,
    shotTechId: 'railgun_pem',
    dribbleTechId: 'flash_step',
    keeperTechId: 'divine_pan',
    megaTechId: 'mega_asura_thunder',
    skin: 0xd99b66,
    hair: 0x2b1430,
    hero: null,
  },
  {
    id: 3,
    name: 'Sakumi',
    pos: 'MED',
    num: 8,
    vel: 87,
    tir: 82,
    pas: 91,
    fis: 76,
    stamina: 100,
    starter: true,
    isCaptain: false,
    element: 'wind',
    level: 1,
    xp: 0,
    shotTechId: 'banana_tornado',
    dribbleTechId: 'gale_nutmeg',
    keeperTechId: 'divine_pan',
    megaTechId: 'mega_sakura_blossom',
    skin: 0xf8d4b4,
    hair: 0xf472b6,
    hero: 'sakumi',
  },
  {
    id: 4,
    name: 'Naluffy',
    pos: 'DEL',
    num: 10,
    vel: 91,
    tir: 93,
    pas: 84,
    fis: 82,
    stamina: 100,
    starter: true,
    isCaptain: true,
    element: 'fire',
    level: 1,
    xp: 0,
    shotTechId: 'gomu_meteor',
    dribbleTechId: 'flame_feint',
    keeperTechId: 'divine_pan',
    megaTechId: 'mega_meteor_storm',
    skin: 0xf1c27d,
    hair: 0xfacc15,
    hero: 'naluffy',
  },
  {
    id: 5,
    name: 'Zorosuke',
    pos: 'MED',
    num: 9,
    vel: 89,
    tir: 90,
    pas: 83,
    fis: 87,
    stamina: 100,
    starter: true,
    isCaptain: false,
    element: 'thunder',
    level: 1,
    xp: 0,
    shotTechId: 'railgun_pem',
    dribbleTechId: 'flash_step',
    keeperTechId: 'cyber_matrix_net',
    megaTechId: 'mega_asura_thunder',
    skin: 0xe6be9a,
    hair: 0x22c55e,
    hero: 'zorosuke',
  },
  {
    id: 6,
    name: 'Cami "Blizzard"',
    pos: 'DEL',
    num: 11,
    vel: 89,
    tir: 81,
    pas: 76,
    fis: 70,
    stamina: 100,
    starter: false,
    isCaptain: false,
    element: 'ice',
    level: 1,
    xp: 0,
    shotTechId: 'blizzard_wolf',
    dribbleTechId: 'frost_glide',
    keeperTechId: 'glacier_wall',
    megaTechId: 'mega_sakura_blossom',
    skin: 0xf1c27d,
    hair: 0x38bdf8,
    hero: null,
  },
  {
    id: 7,
    name: 'Rafa "Volcán"',
    pos: 'DEF',
    num: 5,
    vel: 72,
    tir: 70,
    pas: 74,
    fis: 90,
    stamina: 100,
    starter: false,
    isCaptain: false,
    element: 'fire',
    level: 1,
    xp: 0,
    shotTechId: 'gomu_meteor',
    dribbleTechId: 'flame_feint',
    keeperTechId: 'divine_pan',
    megaTechId: 'mega_meteor_storm',
    skin: 0x8d5524,
    hair: 0x1e1122,
    hero: null,
  },
];

/**
 * 8 Thematic World Fighters / Sega Soccer Slam / Inazuma Squads!
 */
export const DEFAULT_WORLD_LEAGUE: WorldLeagueTeam[] = [
  {
    id: 'home',
    name: 'DEV STRIKERS',
    flag: '🍳',
    region: 'Kitchen HQ',
    captainName: 'Naluffy',
    captainHero: 'naluffy',
    element: 'fire',
    homeArena: 'clasica',
    megaSplitCount: 4,
    megaName: 'Lluvia Gomu-Meteoro',
    shotName: 'Gomu-Rasen Meteoro',
    keeperTechName: 'Mano Sartén Divina',
    rating: 86,
    color: P.tealDark,
    accent: P.tealLight,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
  {
    id: 'nippon',
    name: 'NIPPON TSUBASA XI',
    flag: '🇯🇵',
    region: 'Tokio Anime',
    captainName: 'Ozora Kai',
    captainHero: 'naluffy',
    element: 'wind',
    homeArena: 'clasica',
    megaSplitCount: 4,
    megaName: 'Drive Twin Halcón',
    shotName: 'Tiro con Efecto Drive',
    keeperTechName: 'Puño Wakabayashi',
    rating: 84,
    color: 0x1d4ed8,
    accent: 0x93c5fd,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
  {
    id: 'samba',
    name: 'RIO STREET SAMBA',
    flag: '🇧🇷',
    region: 'Favela Tropical',
    captainName: 'Carlos Santana',
    captainHero: 'sakumi',
    element: 'wind',
    homeArena: 'selva',
    megaSplitCount: 4,
    megaName: 'Carnaval Tornado x4',
    shotName: 'Chilena Amazónica',
    keeperTechName: 'Garra Jaguar',
    rating: 85,
    color: 0x15803d,
    accent: 0xfacc15,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
  {
    id: 'nordic',
    name: 'VALHALLA SUB-ZERO',
    flag: '❄️',
    region: 'Fiordo Ártico',
    captainName: 'Fubuki Erik',
    captainHero: null,
    element: 'ice',
    homeArena: 'despensa',
    megaSplitCount: 3,
    megaName: 'Ventisca Eterna x3',
    shotName: 'Lobo Ventisca',
    keeperTechName: 'Muro Glaciar',
    rating: 82,
    color: 0x0369a1,
    accent: 0xbae6fd,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
  {
    id: 'teuton',
    name: 'KAISER IRON BLITZ',
    flag: '🇩🇪',
    region: 'Múnich Panzer',
    captainName: 'Karl Schneider',
    captainHero: 'zorosuke',
    element: 'fire',
    homeArena: 'clasica',
    megaSplitCount: 4,
    megaName: 'Fire Shot Imperial x4',
    shotName: 'Tiro de Fuego Kaiser',
    keeperTechName: 'Titán de Acero',
    rating: 88,
    color: P.red,
    accent: P.orangeLight,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
  {
    id: 'cyber_neo',
    name: 'NEO-TOKYO VOLTS',
    flag: '⚡',
    region: 'Distrito Cyber',
    captainName: 'Raiden Zero',
    captainHero: 'zorosuke',
    element: 'thunder',
    homeArena: 'cyberpunk',
    megaSplitCount: 5,
    megaName: 'Tormenta Omega PEM x5',
    shotName: 'Cañón Railgun',
    keeperTechName: 'Escudo Matrix PEM',
    rating: 90,
    color: P.purple,
    accent: 0x00f0ff,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
  {
    id: 'celeste',
    name: 'GARRA CHARRÚA',
    flag: '🇺🇾',
    region: 'Río de la Plata',
    captainName: 'Ramon Victorino',
    captainHero: null,
    element: 'thunder',
    homeArena: 'selva',
    megaSplitCount: 3,
    megaName: 'Pantera Negra Relámpago',
    shotName: 'Volea Pantera',
    keeperTechName: 'Muralla Celeste',
    rating: 83,
    color: 0x0284c7,
    accent: 0xfef08a,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
  {
    id: 'inazuma_gods',
    name: 'ZEUS OLYMPUS FC',
    flag: '🏛️',
    region: 'Santuario',
    captainName: 'Aphrodi Sol',
    captainHero: 'sakumi',
    element: 'fire',
    homeArena: 'cyberpunk',
    megaSplitCount: 5,
    megaName: 'Sabiduría Divina x5',
    shotName: 'Ruptura Celestial',
    keeperTechName: 'Mano Celestial X',
    rating: 92,
    color: P.orangeDark,
    accent: P.creamLight,
    pj: 0,
    g: 0,
    e: 0,
    p: 0,
    gf: 0,
    gc: 0,
    pts: 0,
  },
];

const SAVE_KEY = 'striker_office_arcade_rpg_v2';

export interface SavedProgress {
  pe: number;
  round: number;
  currentOpponentIdx: number;
  roster: RosterMember[];
  league: WorldLeagueTeam[];
}

export function loadSavedProgress(): SavedProgress | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedProgress;
    if (!Array.isArray(parsed.roster) || !Array.isArray(parsed.league)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function persistProgress(data: SavedProgress): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}
