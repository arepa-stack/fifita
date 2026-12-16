/**
 * Kitchen-War ("Frutanke") shared color palette & deterministic tile hash helpers.
 * Applied directly to Striker Office 5v5 so arenas, props, characters, and UI share
 * the exact same warm butcher-block, lush rainforest, polar pantry, and ink aesthetic.
 */
export const P = {
  ink: 0x2b1430,

  creamLight: 0xffedc9,
  cream: 0xffd58b,
  creamDark: 0xe6ad60,
  brown: 0xb87642,

  purpleLight: 0xb28cb8,
  purple: 0x895a8f,
  purpleDark: 0x723b74,
  purpleDeep: 0x4a2252,

  tealLight: 0x9fd8cb,
  teal: 0x6fb3b7,
  tealDark: 0x427c80,

  greenLight: 0xc2d368,
  green: 0x90b87c,
  greenDark: 0x5c8b93,

  orangeLight: 0xfec163,
  orange: 0xfa9551,
  orangeDark: 0xe9714c,

  redLight: 0xff8a7a,
  red: 0xf55653,
  redDark: 0xc73846,
  pink: 0xf27d8c,
} as const;

/** Multiply an `0xrrggbb` color by `factor`, clamped per channel. */
export function shade(rgb: number, factor: number): number {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(((rgb >> 16) & 0xff) * factor);
  const g = clamp(((rgb >> 8) & 0xff) * factor);
  const b = clamp((rgb & 0xff) * factor);
  return (r << 16) | (g << 8) | b;
}

/** Convert `0xrrggbb` to CSS `#rrggbb`. */
export function hexCss(rgb: number): string {
  return '#' + rgb.toString(16).padStart(6, '0');
}

/** Convert `0xrrggbb` + alpha to CSS `rgba(...)`. */
export function rgbaCss(rgb: number, alpha: number): string {
  const r = (rgb >> 16) & 0xff;
  const g = (rgb >> 8) & 0xff;
  const b = rgb & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Deterministic `[0, 1)` hash of tile coordinates so procedural grain never flickers. */
export function hash(i: number, j: number, salt = 0): number {
  let n = Math.imul(i + 37, 374761393) + Math.imul(j + 91, 668265263) + Math.imul(salt + 13, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}

/** Seeded PRNG stream for deterministic props, leaves, frost cracks, and clouds. */
export function stream(seed: number): () => number {
  let step = 0;
  return () => hash(step++, seed, seed * 7);
}
