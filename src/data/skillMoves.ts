/** Dribbles brought over from fc-skill-trainer; body and ball motion live in public/models/match/skills.json (tools/bake_skills.js). */
export interface SkillMove {
  label: string;
  /** Seconds as captured. */
  dur: number;
  /** Degrees the run bends: positive to the playing side. */
  exit: number;
  /** Metres per second while the feet work. */
  pace: number;
  /** Captured seconds of each touch of the ball, and the whoosh that goes with them. */
  taps: readonly number[];
  air: 'swish' | 'spin' | 'rise';
}
export const SKILL_MOVES = {
  elastico: { label: 'Elástica', dur: 1, exit: -38, pace: 0.9, air: 'swish', taps: [0.2, 0.33, 0.47] },
  roulette: { label: 'Ruleta', dur: 1.1, exit: 0, pace: 2.2, air: 'spin', taps: [0.13, 0.33, 0.5, 0.67] },
  nutmeg: { label: 'Caño', dur: 0.967, exit: 12, pace: 2.6, air: 'swish', taps: [0.2, 0.53] },
  croqueta: { label: 'Croqueta', dur: 0.8, exit: 0, pace: 2.6, air: 'swish', taps: [0.13, 0.3] },
  stepover: { label: 'Bicicleta', dur: 1, exit: -28, pace: 1.5, air: 'swish', taps: [0.17, 0.67] },
  body_feint: { label: 'Amague', dur: 0.933, exit: -20, pace: 2.1, air: 'swish', taps: [0.17, 0.57] },
  mcgeady: { label: 'McGeady', dur: 1, exit: 90, pace: 1.3, air: 'spin', taps: [0.17, 0.37, 0.8] },
  ron_chop: { label: 'Ronaldo Chop', dur: 0.967, exit: 80, pace: 0.3, air: 'swish', taps: [0.33, 0.77] },
  heel_to_heel: { label: 'Tacón-tacón', dur: 0.9, exit: 0, pace: 2.4, air: 'swish', taps: [0.23, 0.4, 0.53] },
  rainbow: { label: 'Sombrero', dur: 1.167, exit: 0, pace: 2.6, air: 'rise', taps: [0.53, 0.7] },
  drag_back: { label: 'Pisada atrás', dur: 1.033, exit: 180, pace: 1.3, air: 'spin', taps: [0.33, 0.67] },
  ball_hop: { label: 'Salto', dur: 1, exit: 0, pace: 2.6, air: 'rise', taps: [0.17, 0.43] },
} satisfies Record<string, SkillMove>;
export type SkillId = keyof typeof SKILL_MOVES;

/** Matches play the captured skills faster than real life. */
export const SKILL_RATE = 1.5;

export interface ActiveSkill { id: SkillId; side: 1 | -1; /** pitch angle at the start */ from: number; duel: boolean }

/** Heading (pitch angle) and speed (metres per second) `t` captured seconds into a skill. */
export function skillMotion(s: ActiveSkill, t: number): { angle: number; speed: number } {
  const m: SkillMove = SKILL_MOVES[s.id], u = Math.min(1, Math.max(0, (t / m.dur - 0.35) / 0.45));
  return { angle: s.from + s.side * m.exit * Math.PI / 180 * u * u * (3 - 2 * u), speed: (m.pace + (2.5 - m.pace) * Math.exp(-t / 0.12)) * SKILL_RATE };
}
