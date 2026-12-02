// Settings of the 3D (WebGL) track render: what each one is, its range and its default. No imports, so the server
// (to validate what the Track Lab saves), the lab (to build its sliders) and the 3D view all read this one list.

/** Scene settings (one value each), then the two fly-over versions. */
export const RENDER_SPEC = [
  { group: 'Camera', key: 'fov', label: 'Field of view', min: 20, max: 110, step: 1, unit: '°' },
  { group: 'Camera', key: 'elevation', label: 'Camera height', min: 5, max: 85, step: 1, unit: '°' },
  { group: 'Camera', key: 'distance', label: 'Distance', min: 0.6, max: 2.5, step: 0.01 },
  { group: 'Camera', key: 'azimuth', label: 'Start angle', min: 0, max: 360, step: 1, unit: '°' },
  { group: 'Animation', key: 'spin', label: 'Spin', min: 0, max: 1, step: 1, toggle: true },
  { group: 'Animation', key: 'turnSeconds', label: 'Seconds per turn', min: 1, max: 30, step: 0.5, unit: 's' },
  { group: 'Key light', key: 'keyAngle', label: 'Angle', min: -180, max: 180, step: 1, unit: '°' },
  { group: 'Key light', key: 'keyHeight', label: 'Height', min: 5, max: 89, step: 1, unit: '°' },
  { group: 'Key light', key: 'key', label: 'Intensity', min: 0, max: 6, step: 0.05 },
  { group: 'Key light', key: 'softness', label: 'Shadow softness', min: 0, max: 12, step: 0.1 },
  { group: 'Fill & rim', key: 'ambient', label: 'Ambient', min: 0, max: 3, step: 0.05 },
  { group: 'Fill & rim', key: 'reflections', label: 'Reflections', min: 0, max: 2, step: 0.05 },
  { group: 'Fill & rim', key: 'rim', label: 'Edge light', min: 0, max: 6, step: 0.05 },
  { group: 'Fill & rim', key: 'rimHeight', label: 'Edge light height', min: 0, max: 60, step: 1, unit: '°' },
  { group: 'Effects', key: 'exposure', label: 'Exposure', min: 0.3, max: 2.5, step: 0.01 },
  { group: 'Effects', key: 'bloom', label: 'Glow strength', min: 0, max: 3, step: 0.01 },
  { group: 'Effects', key: 'bloomRadius', label: 'Glow spread', min: 0, max: 1, step: 0.01 },
  { group: 'Effects', key: 'bloomThreshold', label: 'Glow threshold', min: 0, max: 1, step: 0.01 },
  { group: 'Effects', key: 'floorShadow', label: 'Shadow on the floor', min: 0, max: 1, step: 0.01 },
  { group: 'Effects', key: 'heightScale', label: 'Barrier height ×', min: 1, max: 4, step: 0.1 },
  { group: 'Effects', key: 'seams', label: 'Tile seams', min: 0, max: 1, step: 1, toggle: true },
  { group: 'Effects', key: 'seamStrength', label: 'Seam strength', min: 0, max: 2, step: 0.01 },
  ...flySpec('low', 'Fly low (heat opening)'),
  ...flySpec('high', 'Fly high (results)'),
];

/** Fly-over camera (along the racing line), one set per version. Distances in tiles, so both systems scale. */
function flySpec(p, group) {
  return [
    { group, key: `${p}Height`, label: 'Height', min: 0.2, max: 12, step: 0.05, unit: 'tiles' },
    { group, key: `${p}Speed`, label: 'Speed', min: 0.2, max: 10, step: 0.1, unit: 'tiles/s' },
    { group, key: `${p}Ahead`, label: 'Looks ahead', min: 0.5, max: 10, step: 0.1, unit: 'tiles' },
    { group, key: `${p}Bank`, label: 'Lean in curves', min: 0, max: 30, step: 1, unit: '°' },
    { group, key: `${p}Fov`, label: 'Field of view', min: 20, max: 110, step: 1, unit: '°' },
    { group, key: `${p}Cuts`, label: 'Automatic cuts', min: 0, max: 1, step: 1, toggle: true },
    { group, key: `${p}Shot`, label: 'Shot length', min: 2, max: 15, step: 0.5, unit: 's' },
  ];
}

/** Material settings (part of each module system's set). */
export const MATERIAL_SPEC = [
  { key: 'tileRoughness', label: 'Tile roughness', min: 0, max: 1, step: 0.01 },
  { key: 'grain', label: 'Foam grain', min: 0, max: 80, step: 1 },
  { key: 'flecks', label: 'Foam flecks', min: 0, max: 0.1, step: 0.001 },
  { key: 'barrierRoughness', label: 'Barrier roughness', min: 0, max: 1, step: 0.01 },
  { key: 'gloss', label: 'Barrier gloss', min: 0, max: 1, step: 0.01 },
];
const ALL_SPEC = [...RENDER_SPEC, ...MATERIAL_SPEC];

/**
 * One complete set per module system: each looks its best with its own light, not only its own material.
 * endoTRAX: the look tuned in the Track Lab (2026-11-20). Kyosho 30 starts from the same scene with its own material,
 * to be tuned on its own.
 */
const TUNED_SCENE = {
  fov: 75, elevation: 30, distance: 1.3, azimuth: 35, spin: 1, turnSeconds: 12,
  keyAngle: -35, keyHeight: 55, key: 2.2, softness: 3,
  ambient: 1, reflections: 1, rim: 0.5, rimHeight: 12,
  exposure: 0.42, bloom: 0.34, bloomRadius: 0.08, bloomThreshold: 1, floorShadow: 0.28, heightScale: 2, seams: 1, seamStrength: 0.3,
  lowHeight: 0.8, lowSpeed: 2.5, lowAhead: 3, lowBank: 10, lowFov: 70, lowCuts: 0, lowShot: 4,
  highHeight: 5, highSpeed: 0.8, highAhead: 4, highBank: 3, highFov: 55, highCuts: 0, highShot: 6,
};
export const DEFAULT_RENDER = {
  endotrax: { ...TUNED_SCENE, tileRoughness: 0.48, grain: 26, flecks: 0.015, barrierRoughness: 0.55, gloss: 0.38 },
  kyosho: { ...TUNED_SCENE, tileRoughness: 0.85, grain: 39, flecks: 0.029, barrierRoughness: 0.39, gloss: 0.28 },
  kyosho30: { ...TUNED_SCENE, tileRoughness: 0.85, grain: 39, flecks: 0.029, barrierRoughness: 0.39, gloss: 0.28 },
};
export const SYSTEMS = Object.keys(DEFAULT_RENDER);

const clamp = (v, s, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(s.max, Math.max(s.min, n)) : d; };
const cleanSet = (src, defs) => Object.fromEntries(ALL_SPEC.map((s) => [s.key, clamp(src?.[s.key], s, defs[s.key])]));

/**
 * Any input (from the lab, a file, a request) → { endotrax: {...}, kyosho: {...}, kyosho30: {...} }, complete and valid; unknown keys
 * and systems are dropped. The older single-set format ({ fov, …, materials: { endotrax, kyosho } }) gives its scene
 * to both systems and its materials to each.
 */
export function cleanRender(input) {
  const src = input && typeof input === 'object' ? input : {};
  const older = RENDER_SPEC.some((s) => s.key in src);
  return Object.fromEntries(SYSTEMS.map((sys) => [sys, cleanSet(older ? { ...src, ...src.materials?.[sys] } : src[sys], DEFAULT_RENDER[sys])]));
}
