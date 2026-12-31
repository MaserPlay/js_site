// Mountain ring, variant B (the default; ?mountains=a and ?mountains=old are the fallbacks): a rocky massif in
// four concentric ranges. Each range is a real 3D surface with a designed crest line (a few dominant, sharp
// summits and many broken lesser peaks with cols between), arêtes running down from the summits, cirques under
// the crest, couloirs and buttresses, and cliff bands stepped into the slope along tilted strata. All four share
// one geometry and one material (one draw call). The per-pixel shader works the rock: fractured blocks with
// cracks, strata, ledges, wet streaks and talus below the cliffs; snow on summits, ledges, couloirs and gentle
// ground, blown off the steep faces; only a little muted scrub at the very foot. Every detail is filtered by the
// pixel's footprint (fwidth), so it stays crisp without shimmering; aerial perspective is thin on the near ranges.
import {takeMountains} from './precompute.mjs';
import {
  createGradientNoise,
  ridgedMultifractal,
  ringNoise as ringSample,
  smoothstep as smooth,
  wrapAngle
} from './terrain-noise.mjs';

// Ranges, near to far. crest: mean crest radius (m) and how far it wanders; front/back: slope widths (m);
// columns around the ring and rows on each slope; base/top: crest height range (world y); jag: lesser-peak
// relief (m) and their spacing along the crest (m); spacing: couloir spacing (m); terrace: how strongly the
// strata step the slope into cliff bands (only where the rows resolve a bed); rough: how much of each finer
// crest octave survives (the share of the octave before it: higher = a more serrated skyline); crag: share of
// the ridged crags (SHAPE_B.crag) cut into the faces. Summits: [angle (atan2(x, z)),
// share of the base..top span, half-width (m)].
export const LAYERS_B = [
  {
    crest: 252,
    wander: 12,
    front: 56,
    back: 34,
    columns: 1280,
    frontRows: 28,
    backRows: 6,
    base: -2,
    top: 44,
    jag: 12,
    peakSpacing: 34,
    spacing: 15,
    terrace: 0.5,
    rough: 0.6,
    crag: 1,
    seed: 1,
    summits: [
      [0.32, 0.75, 55],
      [0.98, 0.95, 70],
      [1.62, 0.7, 55],
      [2.22, 0.8, 60],
      [2.84, 0.95, 70],
      [4.55, 0.85, 60],
      [5.25, 0.95, 70],
      [5.95, 0.75, 55]
    ]
  },
  {
    crest: 335,
    wander: 16,
    front: 68,
    back: 40,
    columns: 1040,
    frontRows: 24,
    backRows: 6,
    base: 6,
    top: 64,
    jag: 15,
    peakSpacing: 42,
    spacing: 19,
    terrace: 0.45,
    rough: 0.56,
    crag: 0.8,
    seed: 2,
    summits: [
      [0.62, 1, 85],
      [1.12, 0.7, 65],
      [1.92, 0.85, 80],
      [2.46, 0.9, 80],
      [3.06, 0.75, 65],
      [4.3, 0.85, 80],
      [5.0, 0.95, 85],
      [5.78, 0.8, 70]
    ]
  },
  {
    crest: 445,
    wander: 20,
    front: 82,
    back: 44,
    columns: 800,
    frontRows: 17,
    backRows: 5,
    base: 16,
    top: 88,
    jag: 17,
    peakSpacing: 55,
    spacing: 24,
    terrace: 0.3,
    rough: 0.5,
    crag: 0.8,
    seed: 3,
    summits: [
      [0.14, 0.9, 110],
      [0.8, 0.75, 90],
      [1.34, 0.95, 110],
      [2.1, 0.85, 100],
      [2.74, 1, 115],
      [4.1, 0.9, 110],
      [4.82, 0.85, 100],
      [5.56, 1, 115]
    ]
  },
  {
    crest: 560,
    wander: 18,
    front: 92,
    back: 30,
    columns: 640,
    frontRows: 14,
    backRows: 4,
    base: 32,
    top: 116,
    jag: 18,
    peakSpacing: 70,
    spacing: 30,
    terrace: 0.12,
    rough: 0.48,
    crag: 0.5,
    seed: 4,
    summits: [
      [0.44, 1, 150],
      [1.02, 0.78, 120],
      [1.66, 0.7, 120],
      [2.36, 0.95, 150],
      [2.98, 0.85, 130],
      [4.42, 1, 150],
      [5.18, 0.85, 130],
      [5.9, 0.95, 140]
    ]
  }
];

// Cross-section and carving. floor: base of every slope (inside the cloud sea); curves: front and back slope
// profiles (above 1 = concave: a steep face under the crest over a talus apron); rowBias packs rows near the
// crest; gully: share of a flank's relief the couloirs cut away; stretch: how fast they wander and fork
// downslope; rugged: share of relief given to ridged buttresses; cirque: share cut into bowls just under the
// crest between the arêtes; areteWidth: half-width (m) of the arête under each summit, widening by areteSpread
// toward the foot; summitCusp: share of a summit's envelope in its sharp cusp (the rest a rounded skirt); crag:
// ridged ribs and crags cut into the faces (wavelength and height in m of the broad one, octaves; the finest
// fades where the grid has fewer than about three rows or columns across it).
export const SHAPE_B = {
  floor: -16,
  seaTop: -4,
  frontCurve: 1.6,
  backCurve: 1.15,
  rowBias: 1.35,
  gully: 0.7,
  stretch: 0.6,
  rugged: 0.08,
  ruggedWavelength: 46,
  cirque: 0.16,
  areteWidth: 9,
  areteSpread: 2,
  summitCusp: 0.68,
  crag: { wavelength: 13, height: 6, octaves: 2 }
};

// Shader band limits: an octave of wavelength L fades out as one pixel's ground footprint grows from
// octave[0] * L to octave[1] * L (well before Nyquist at 0.5 L, so nothing shimmers or speckles); the 1.6 m grain
// by grain[0..1] of its wavelength.
export const BAND_B = { octave: [0.16, 0.36], grain: [0.16, 0.4] };
// Relief shading. bump/crease: strength of the soft and the creased noise normals; fold: sharpness of a crease
// (+ 1.5 fwidth, so it never flips within a pixel); terminator: light = clamp(ndl * a - b), a crisp edge between
// lit and shaded faces; hollowAo/hollowSun: sky and sun taken from gullies and hollows; crackAo: sky taken from
// the cracks between blocks.
export const RELIEF_SHADE_B = {
  bump: 11,
  crease: 13,
  fold: 0.035,
  terminator: [1.2, 0.02],
  hollowAo: [0.36, 0.26],
  hollowSun: 0.4,
  crackAo: 0.35
};
// Aerial perspective is thinned to `near` of the scene fog up to fade[0] metres, full from fade[1] on: the near
// and middle ranges stand out crisp, the far ones still recede.
// Owner, 2026-10-27: the ranges read blurry from the garden; the near and middle ones now keep more of their
// own relief (thinner haze, reaching full only further out).
export const HAZE_B = { near: 0.18, fade: [450, 720] };
// Fractured rock: two jittered 3D lattices of chips, small and tiny (cell: metres across, flat: chip height as a
// share of it, along the bedding; tilt: how far each chip's face turns from the slope, giving planar facets with
// crisp edges). Each lattice fades out as one pixel's footprint grows from fade[0] to fade[1] of the chip height.
// warp: how far (cells per unit of noise) the joints wander; crack: border width (share of a cell), darkened by crackDark and spread (dimmer, not lost) by the footprint.
// Owner, 2026-10-27 (round 3): the rock still read as paint: soft lumps, a crackle of thin cracks, smooth tints.
// The big polygon lattice is gone (BEDS_B and JOINTS_B carry the structure), the small chips crack less, and a
// tiny lattice gives the faces a rough, chipped grain up close.
export const BLOCKS_B = {
  small: { cell: 2.6, flat: 0.55, tilt: 0.36 },
  chip: { cell: 1.0, flat: 0.85, tilt: 0.5 },
  // Owner, round 5: up close the chips laid a mosaic like crazy paving over every face; they fade sooner now and
  // vary less in tone.
  fade: [0.06, 0.15],
  warp: 1.4,
  crack: 0.035,
  crackDark: 0.3
};
// Bedding: beds of jittered thickness (thick: mean metres, jitter: share of it their boundaries wander), tilted
// by STRATA_B.dip and bent by `bend` metres with the 24 m noise. A bed is a ledge from its foot (tilted up by
// ledgeUp) under a riser from `riser` of its height (tilted down by riserDown: the two balance, so the mean light
// stays the slope's own), whose top is the lip of the bed above; the lip (protruding `lip` m, more on hard
// beds) shades the riser under it by the sun's angle to the face. patch: the noise range over which beds come
// and go.
// Owner, round 4: the beds read as regular horizontal stripes and the snow on them as angular blocks. They now
// undulate (bend, plus the mid and detail noise), many beds fade out along the strike, they stand out less, and snow
// thins over a ragged band instead of stopping at a block edge.
export const BEDS_B = {
  thick: 5.5,
  jitter: 0.9,
  bend: 7,
  riser: 0.6,
  ledgeUp: 0.45,
  riserDown: 0.68,
  lip: 0.2,
  patch: [-0.12, 0.22],
  reach: 14,
  faces: [0.18, 0.42]
};
// Joints: two sets of vertical joint planes, turned a little from bed to bed, spaced span[0]..span[1] metres
// (per bed), cut every bed into blocks; width: joint width (m); tilt: how far a block's face nods (along the
// face, up the face).
// Owner, round 5: the joints drew a regular net of dark lines across every face (V shapes where the two sets met on a
// curved slope), and each cell of it carried its own tilt and tint, so shade and snow fell in square tiles. Now the
// second set meets the first at skew[0]..skew[1] radians with its own spacing (ratio), both wander a little (warp:
// cells per unit of the 24 and 9.6 m noise, small, so the lines stay straight like cracks), a line runs `run` cells
// and then breaks off (gap: share of runs missing), and a block's tilt and tint vary smoothly (solid noise over
// about a cell, no cell edge). fade: pixel footprint (share of the spacing) over which the joints go, earlier than
// before, so the far ranges show no cell tiles.
export const JOINTS_B = {
  span: [2.6, 7],
  width: 0.12,
  turn: 0.55,
  tilt: [0.3, 0.5],
  dark: 0.32,
  skew: [1.0, 1.7],
  ratio: 1.3,
  warp: [0.35, 0.2],
  run: 2,
  gap: 0.55,
  fade: [0.05, 0.14]
};
// Dark wet streaks down the faces: width and length (m) of the streak noise and how much darker they are.
export const STREAKS_B = { width: 1.2, length: 26, dark: 0.26 };
// The alpine look of the ranges behind the near one (owner, 2026-10-31, after three photos: a sharp peak with snow in
// the couloirs between dark rock ribs, layered rock with snow on its ledges, a range of snow fields at sunrise; the
// ranges seen from the garden read as soft brown clay). On the ranges behind the near one: darker, greyer rock with
// sharp ribs down the fall line, a lower snow line and a darker snow. On every range: snow on the less steep parts
// of the upper faces (more of them higher up) and in the deeper hollows, a softer terminator so the faces model in
// the front light of the garden view (SHAPE_B, RELIEF_SHADE_B), deeper couloirs and more crags (LAYERS_B).
// ranges: [from, to) (0 near .. 3 far). rib: the rib pattern, solid noise stretched down the fall line (no cells,
// no lattice edge along a world axis): turn (rad) about the vertical, lattice tilt (two angles, rad), warp (m) by
// the 24 and 9.6 m noise, octaves [width (m), length as a share of the width, rib height as a share of the width,
// weight], relief share under snow, groove darkening, sky taken from the gullies between the ribs.
// snow: drop (m) of its line below the summit snow line (with lineDrop on the far ranges' own line), the hollows'
// edge (hollow 0..1 with its softness and frays by the 9.6, 3.8 and 1.6 m noise) and weight, face [slope limit at
// the line, at span m above it, span, softness], the stretched noise that breaks it into runs ([across, along] m,
// level), tone (albedo share: lit snow stays under the highlight roll-off, so it keeps its shading and the warm
// light of a low sun), bump, glow (alpenglow share; the summit snow's 0.35 lifts lit snow past the roll-off to flat
// white at sunset). byRange: snow level of each range, near to far (owner, 2026-10-31: the near range mostly bare
// rock with a few patches on top, the middle ones snowy summits, ledges and couloir runs between clear rock ribs,
// the far one snowier, a high alpine massif); each level step lowers the line by rangeLine (m) and lets snow onto
// faces rangeFace steeper, and scales the hollows' snow. blush: the light rose of the snow a low sun lights (tint,
// amount, from..to y: it fades in above the valleys): a tint, not more light, so the snow stays cream and keeps its
// shading. Bright snow goes through the highlight roll-off and the tone mapping, which keep only part of a tint: the
// tint is set stronger than it reads (measured on the garden view at sunset).
// rock: dark (albedo factor), grey (share of its own grey); light: deep (sky fill taken from bare rock), cool (blue
// share in its shade), alpen [amount, from, to y] (alpenglow on high bare rock).
export const ALPINE_B = {
  on: true,
  ranges: [1, 4],
  rib: {
    turn: 0.7,
    lattice: [0.62, 0.41],
    warp: [9, 4],
    octaves: [
      [10, 4, 0.5, 1],
      [4, 3.5, 0.4, 0.8]
    ],
    snow: 0.8,
    groove: 0.3,
    ao: 0.35
  },
  snow: {
    drop: 22,
    lineDrop: 12,
    hollow: [0.45, 0.06, 0.35, 0.35, 0.45],
    weight: 0.6,
    face: [0.44, 0.6, 50, 0.025],
    runs: [10, 45],
    level: [0.2, 0.4],
    tone: 0.7,
    bump: 3.5,
    glow: 0,
    byRange: [-1, 0, 0.25, 1],
    rangeLine: 12,
    rangeFace: 0.05,
    blush: { tint: [1, 0.72, 0.82], amount: 1, from: 0, to: 40 }
  },
  rock: { dark: 0.72, grey: 0.25 },
  light: { deep: 0.3, cool: 0.3, alpen: [0.5, 40, 110] }
};
// The earlier look (?mountains-look=classic, for comparison and rollback).
export const CLASSIC_B = {
  shape: { gully: 0.45, stretch: 1.25, rugged: 0.16 },
  shade: { bump: 8.5, terminator: [1.9, 0.13] },
  crag: [1, 0.8, 0.4, 0]
};
export const MOUNTAIN_LOOK_B =
  typeof location !== 'undefined' && /[?&]mountains-look=classic(&|$)/.test(location.search)
    ? 'classic'
    : 'alpine';
if (MOUNTAIN_LOOK_B === 'classic') {
  ALPINE_B.on = false;
  Object.assign(SHAPE_B, CLASSIC_B.shape);
  Object.assign(RELIEF_SHADE_B, CLASSIC_B.shade);
  CLASSIC_B.crag.forEach((crag, i) => (LAYERS_B[i].crag = crag));
}
// Snow: the steepness (1 - normal.y of the fractured rock) up to which snow holds, more in winter (frost), on
// ledges and in couloirs, less on wind-scoured spurs; shade: the blue of snow in shade (sky-lit) against its
// bright sun side.
export const SNOW_B = {
  hold: 0.34,
  winter: 0.1,
  ledge: 0.07,
  couloir: 0.15,
  wind: 0.12,
  shade: [0.78, 0.88, 1.14]
};
// Crest band limit: grid samples per lesser-peak cycle below which that octave fades out (from..to).
export const CREST_SAMPLES = [2.2, 3.6];

// Passes toward the low sun and moon (backdrop.mjs: sunset sun and night moon near 3.66; the clock-driven sun
// and moon rise near 2.3): [angle, half-width (rad), depth 0..1]. Every range dips, so the light reaches the sea.
export const GAPS_B = [
  [3.66, 0.3, 1],
  [2.3, 0.1, 0.35]
];

// Seasons: snow line and scrub line (world y) and colours (linear RGB) of the foot scrub and alpine grass.
export const SEASONS_B = {
  spring: { snow: 40, tree: 12, scrub: [0.03, 0.05, 0.026], meadow: [0.075, 0.1, 0.042] },
  summer: { snow: 54, tree: 14, scrub: [0.024, 0.04, 0.024], meadow: [0.08, 0.088, 0.046] },
  autumn: { snow: 46, tree: 12, scrub: [0.06, 0.042, 0.02], meadow: [0.1, 0.076, 0.042] },
  winter: { snow: 24, tree: 10, scrub: [0.032, 0.04, 0.032], meadow: [0.1, 0.1, 0.095] }
};
// Winter (setSnow 1): snow down to the sea, the ledges and cols filled.
export const WINTER_B = { snow: 4, frost: 1 };

// Light strengths. minSunY/minMoonY: lowest light elevation used for shading (a set sun still grazes the
// summits); neutral: share of a high sun's tint removed so midday rock reads grey; shadeLine: world height below
// which a low sun leaves the slopes in the shadow of the ranges, by sun elevation lowSun[0]..lowSun[1]; glow:
// forward-scattered sun in the haze toward it.
export const LIGHT_B = {
  sun: 1.45,
  sky: 0.62,
  bounce: 0.2,
  moon: 0.34,
  nightSky: 0.2,
  minSunY: 0.1,
  minMoonY: 0.35,
  neutral: 0.35,
  shadeLine: 26,
  lowSun: [0.12, 0.4],
  glow: 0.45,
  // Share of the sky fill taken away for a low sun: long cool shadows against the warm lit faces.
  lowFill: 0.45,
  lowBoost: 0.8,
  // A low sun's shade turns toward this cool blue (linear), by this share: warm light against cool shade.
  coolShade: [0.32, 0.42, 0.75],
  coolShare: 0.35
};
// Morning mist (setMist 1): a second, paler mist fills the valleys up to about `rise` metres above the cloud
// sea, thicker in the couloirs, at most `amount` opaque.
export const MIST_B = { rise: 22, amount: 0.45 };
// Ground cover from the terrain itself, measured on the built grid. convexScale: plan (across the slope, near
// and wide offsets in columns) and profile (down the slope) curvature, in metres per metre, to the -1 (hollow,
// gully) .. 1 (spur, crest) convexity the shader reads; cliff: smoothed slope (1 - normal.y) from which a face
// counts as a cliff that sheds scree; screeReach: how far (m) below a cliff its fan runs, widening by
// screeSpread metres per metre.
export const RELIEF_B = {
  planNear: 3,
  planWide: 8,
  convexScale: [0.55, 0.85, 0.9],
  cliff: [0.44, 0.58],
  screeReach: 30,
  screeSpread: 0.35
};
// Cover rules, shared word for word by the shader and the tests (GLSL that also evaluates as JS). Inputs: y
// (world), steep (smoothed slope 0..1), convex (-1 hollow .. 1 spur/crest), gully (couloir 0..1), scree (cliff
// above, 0..1), patchy (slow 0..1), treeLine (the scrub line), edge (small-scale noise, about -0.4..0.4: only
// frays borders), hard (0..1, hardness of the bed: hard beds stand out as cliff bands along the strata). Rock is
// the ground: it takes everything but gentle benches and hollows (alpine grass, up to about 26 m above the scrub
// line), the scree fans below cliffs, and a little patchy scrub at the very foot (never a closed canopy).
export const COVER_B = [
  ['ridge', 'max(convex, 0.0)'],
  ['hollow', 'max(-convex, 0.0)'],
  ['tree', 'treeLine + (patchy - 0.5) * 4.0 + hollow * 5.0 - ridge * 5.0 + edge * 6.0'],
  // Steepness as the cover sees it: spurs read steeper, hollows gentler, the borders frayed.
  ['face', 'steep + ridge * 0.16 - hollow * 0.1 + edge * 0.08'],
  // Cliffs: the steepest faces, sooner on hard beds.
  ['cliff', 'bStep(0.44 - hard * 0.08, 0.025, face)'],
  // Scrub: in patches, on gentle ground at the foot only, and at most 0.75 cover.
  [
    'density',
    '0.75 * (1.0 - smoothstep(tree - 8.0, tree + 2.0, y)) * smoothstep(0.35, 0.65, patchy + edge * 1.2) * (1.0 - smoothstep(0.24, 0.4, face)) * (1.0 - cliff) * (1.0 - smoothstep(0.2, 0.5, scree))'
  ],
  [
    'grass',
    '(1.0 - smoothstep(tree + 6.0, tree + 26.0, y - hollow * 10.0 + ridge * 8.0 + edge * 8.0)) * (1.0 - smoothstep(0.2, 0.34, face))'
  ],
  ['rockCover', 'max(cliff, 1.0 - grass)'],
  ['screeCover', 'smoothstep(0.15, 0.5, scree) * smoothstep(0.08, 0.2, steep) * (1.0 - cliff)']
];
// Strata: bed thickness (m) and dip (world y per metre of x, z) of the hardness beds and of the cliff bands
// stepped into the geometry; riser: share of a bed taken by its cliff (the rest a gentler ledge); warp: how far
// (m) the beds bend over warpLength; patchLength: scale (m) over which the stepping comes and goes.
// Owner, round 5: the stepped beds ran as level contour lines. wobble: a second, finer bend ([wavelength, height] in
// m) of the same beds, so a step meanders over a few rows instead of following one height.
export const STRATA_B = {
  bed: 13,
  dip: [0.21, -0.14],
  riser: 0.4,
  warp: 9,
  warpLength: 55,
  patchLength: 70,
  wobble: [19, 3.2]
};
// Far plane guard: beyond `knee` metres from the camera vertices slide toward it along their own view ray (same
// pixel, nearer depth) and never pass knee + span, inside the camera's far plane (680).
export const FAR_B = { knee: 560, span: 105 };

// Gradient noise (about -1..1), this ring's own table and hash; deterministic.
export const noise2 = createGradientNoise({
  phase: 0.61,
  mix: [0x2c9277b5, 0x1b873593, 0x85ebca6b],
  shift: 13
});
// Ridged noise (0..1): sharp creases, each octave weighted by the one before so detail gathers on the ridges.
const ridged = (x, z, octaves) => ridgedMultifractal(noise2, x, z, octaves, 2.03, 0.5);
const ringNoise = (angle, cycles, seed) => ringSample(noise2, angle, cycles, seed);

function gapFactor(angle) {
  let gap = 1;
  for (const [a, half, depth] of GAPS_B)
    gap *= 1 - depth * (1 - smooth(0.45, 1, Math.abs(wrapAngle(angle - a)) / half));
  return gap;
}

// Crest height (world y) of one range at one angle: a broad undulation with cols, the designed summits (a sharp
// cusp on a skirt: a horn, not a dome), broken lesser peaks from ridged noise along the crest, and the passes.
const RIDGE2_KNOTS=[[0,8,17,31,43],[0.076,5,11,41,24],[0.143,14,23,77,28],[0.191,19,16,47,29],[0.243,13,24,35,48],[0.33,28,13,22,30],[0.39,12,17,16,66],[0.432,8,23,21,109],[0.459,7,22,29,86],[0.514,5,10,20,42],[0.55,3,13,15,24],[0.621,13,57,24,31],[0.68,8,29,16,56],[0.73,4,11,14,38],[0.797,17,18,67,25],[0.859,22,20,40,32],[0.932,7,10,24,21],[0.985,14,13,28,66],[1.026,8,11,22,87],[1.1,4,16,26,49],[1.128,6,33,31,44],[1.137,7,31,32,42],[1.15997,10,44,32,40],[1.181,13,35,28,37],[1.2,12,25,23,29],[1.22522,6,10,17,22],[1.258,4,12,39,33],[1.274,5,13,49,38],[1.28805,6,15,61,42],[1.303,6,18,55,40],[1.31947,5,14,71,39],[1.33518,4,10,83,38],[1.351,4,8,75,37],[1.36659,4,10,76,36],[1.383,4,12,60,35],[1.397,5,16,66,33],[1.412,6,20,43,29],[1.429,7,20,38,28],[1.46,4,13,25,20],[1.488,5,16,17,17],[1.522,9,24,23,35],[1.539,11,24,26,57],[1.554,13,29,27,50],[1.5708,16,23,33,67],[1.59,18,19,33,58],[1.61007,20,17,32,78],[1.63,22,16,36,65],[1.64934,19,16,46,68],[1.685,13,20,34,43],[1.708,8,18,23,36],[1.752,3,11,17,24],[1.819,20,23,46,32],[1.87,19,34,35,42],[1.894,17,49,31,44],[1.908,15,44,30,47],[1.9212,14,53,29,45],[1.949,9,37,21,33],[1.978,5,28,21,24],[2.032,4,18,26,38],[2.102,13,13,80,58],[2.19,17,31,38,57],[2.42,18,36,25,56],[2.46,10,51,33,43],[2.544,6,19,31,36],[2.59,7,10,15,23],[2.661,13,12,46,34],[2.694,10,16,49,45],[2.744,7,16,90,39],[2.813,26,30,39,34],[2.885,9,17,18,19],[2.981,8,23,31,93],[3.059,17,45,24,51],[3.14,10,21,20,31],[3.26,5,12,24,38],[4.007,6,13,27,42],[4.102,10,21,77,46],[4.189,15,17,32,48],[4.255,8,13,23,36],[4.302,7,44,15,28],[4.352,6,23,23,46],[4.423,16,16,24,109],[4.506,23,13,38,59],[4.595,9,19,23,31],[4.68,3,9,13,22],[4.729,6,14,24,28],[4.821,14,24,77,37],[4.86,16,16,49,28],[4.924,4,13,25,19],[4.996,6,57,24,37],[5.049,14,32,17,30],[5.094,7,13,34,25],[5.135,4,11,15,54],[5.183,18,15,18,94],[5.251,29,17,26,43],[5.282,19,20,22,34],[5.304,12,22,21,27],[5.348,5,14,17,24],[5.374,3,10,14,21],[5.418,9,14,24,38],[5.455,7,17,19,48],[5.48,9,19,31,44],[5.498,5,14,42,28],[5.5135,5,13,57,32],[5.53,6,12,50,34],[5.546,7,12,68,37],[5.5606,10,16,83,39],[5.58,12,11,61,26],[5.608,13,13,54,28],[5.635,7,21,31,25],[5.697,4,11,16,21],[5.741,9,21,30,31],[5.78778,13,49,27,41],[5.845,5,22,16,64],[5.89049,10,16,27,102],[5.951,22,12,24,69],[6.038,10,19,31,49],[6.105,6,10,13,20],[6.195,11,22,34,28],[6.283185307179586,8,17,31,43]];
function ridgeWeight2(angle){
  const a=GAPS_B[0], b=GAPS_B[1];
  return smooth(0,1,Math.min((Math.abs(wrapAngle(angle-a[0]))-a[1])/0.12,
    (Math.abs(wrapAngle(angle-b[0]))-b[1])/0.084));
}
function ridgeCol2(angle,seed){
  const delta=seed-3;
  const a=wrapAngle(angle-1.479-delta*.011);
  const b=wrapAngle(angle-5.382-delta*.014);
  const side=Math.min(Math.abs(a)/(a<0 ? .075 : .106),Math.abs(b)/(b<0 ? .118 : .088));
  return 1-smooth(.072,1,side);
}
function ridgeHeight86(layer,angle,h,envelope,jag){
  const v=ridgeWeight2(angle);
  if(v<=0)return h;
  const k=layer.seed,table=RIDGE2_KNOTS;
  const theta=angle-Math.PI*2*Math.floor(angle/(Math.PI*2));
  let lo=0,hi=table.length-1;
  while(hi-lo>1){
    const m=(lo+hi)>>>1;
    if(table[m][0]<=theta)lo=m;else hi=m;
  }
  const l=table[lo],r=table[hi],t=(theta-l[0])/(r[0]-l[0]);
  const tooth=l[k]+(r[k]-l[k])*t;
  const jagged=(jag-.35)*layer.jag*(.66+.58*envelope);
  const relief=tooth+.12*(h-tooth)+jagged;
  // Open two cloud-filled saddles. Keep an uneven silhouette below
  // the fog line; do not punch a transparent hole in the opaque ring.
  const col=ridgeCol2(angle,k);
  const mist=col ? -7+.65*(k-1)+.05*(h-20)+(jag-.35)*5+2.2*Math.sin(64*angle+k*.35) : 0;
  return Math.max(SHAPE_B.floor,h+v*((relief-h)+col*(mist-relief)));
}
function ridgeSamples2(layer){
  if(!ALPINE_B.on)return null;
  const h=new Float64Array(layer.columns);
  for(let i=0;i<h.length;i++)h[i]=crestHeight(layer,(i/h.length)*Math.PI*2);
  return h;
}
function ridgeDip2(angle,seed){
  const rake=.088*Math.sin(5*angle-seed*.8)+.030*Math.sin(11*angle+seed)
    +.012*Math.cos(17*angle-seed)+.045*Math.sin(angle-1.34)**2;
  return (1-ridgeCol2(angle,seed))*Math.max(-.125,Math.min(.125,rake));
}
function ridgeAt2(h,i,offset){
  const n=h.length;
  const p=i+offset*(n/(Math.PI*2));
  const a=Math.floor(p),k=a<0?a+n:a>=n?a-n:a;
  return h[k]+(h[k+1===n?0:k+1]-h[k])*(p-a);
}
function currentRange86(data) {
  return data?.ridgeRevision === 'aretes4f-' + MOUNTAIN_LOOK_B ? data : null;
}
export function crestHeight(layer, angle) {
  const span = layer.top - layer.base,
    cusp = SHAPE_B.summitCusp;
  let envelope = 0.08 + 0.4 * smooth(-0.6, 0.7, ringNoise(angle, 7, layer.seed));
  for (const [a, share, width] of layer.summits) {
    const t = (wrapAngle(angle - a) * layer.crest) / width;
    envelope = Math.max(
      envelope,
      share * (cusp * Math.exp(-Math.abs(t) * 2.1) + (1 - cusp) * Math.exp(-t * t * 0.3))
    );
  }
  const cycles = (layer.crest * Math.PI * 2) / layer.peakSpacing,
    columns = layer.columns || Infinity;
  let jag = 0,
    norm = 0,
    amp = 1;
  for (let o = 0; o < 4; o++) {
    const n = 1 - Math.abs(ringNoise(angle, cycles * 2 ** o, layer.seed * 5 + o)),
      // An octave the grid samples fewer than about three times per cycle only adds aliased spikes (a crunchy,
      // faceted crest): it eases to its mean (about 0.3) instead.
      keep = smooth(CREST_SAMPLES[0], CREST_SAMPLES[1], columns / (cycles * 2 ** o));
    jag += amp * (0.3 + (n * n * n - 0.3) * keep);
    norm += amp;
    amp *= layer.rough;
  }
  jag /= norm;
  let h = layer.base + span * envelope + layer.jag * (jag - 0.35) * (0.6 + envelope);
  if (ALPINE_B.on) h = ridgeHeight86(layer, angle, h, envelope, jag);
  // The wide sunset pass used to flatten every ring to exactly the same floor over 15 degrees.
  // Low, smooth distant mist banks break that ruler-straight silhouette while staying below the sun.
  return SHAPE_B.floor + (h - SHAPE_B.floor) * gapFactor(angle) + passBank(angle);
}

// The same bounded profile anchors the curtain and the ridges throughout the sunset pass.
export function passBank(angle) {
  const [pass, half, depth] = GAPS_B[0];
  const weight = depth * (1 - smooth(0.45, 1, Math.abs(wrapAngle(angle - pass)) / half));
  return weight * (9 + 2.5 * Math.sin(31 * angle + 0.4) + 1.5 * Math.sin(71 * angle - 1));
}

// 0 on a spur crest, up to about 1 down a couloir: |noise| on a circle (closes around the ring) whose radius
// grows downslope, so couloirs run roughly parallel, fork and wander instead of running dead straight.
function couloirs(angle, reach, seed) {
  const x = Math.cos(angle) * reach + seed,
    z = Math.sin(angle) * reach - seed,
    v = Math.abs(noise2(x, z)) + 0.45 * Math.abs(noise2(x * 2.2 + 9.2, z * 2.2 - 4.4));
  return Math.min(1, v * 1.15);
}

// An arête runs down from every designed summit: the couloir field drops to a spur crest along it.
function arete(layer, angle, a) {
  const width = SHAPE_B.areteWidth * (1 + SHAPE_B.areteSpread * a);
  let g = 1;
  for (const [s] of layer.summits) g = Math.min(g, (Math.abs(wrapAngle(angle - s)) * layer.crest) / width);
  return g;
}

// Cliff bands: the height stepped along the tilted strata, each bed a gentler ledge over a steep riser
// (continuous: the riser climbs to the next ledge), blended in by `amount`. The beds warp and the stepping
// comes and goes along the range, so the bands never read as regular contour lines.
// Height (m) the beds are raised by at (x, z): the dip, bent by the 55 m warp and the finer wobble.
export function bedOffset(x, z) {
  const st = STRATA_B;
  return (
    x * st.dip[0] +
    z * st.dip[1] +
    noise2(x / st.warpLength + 3.3, z / st.warpLength) * st.warp +
    noise2(x / st.wobble[0] + 8.1, z / st.wobble[0] - 2.7) * st.wobble[1]
  );
}
export function cliffBands(h, x, z, amount) {
  if (amount <= 0) return h;
  const st = STRATA_B,
    off = bedOffset(x, z),
    t = (h + off) / st.bed,
    bed = Math.floor(t),
    stepped = (bed + smooth(1 - st.riser, 1, t - bed)) * st.bed - off;
  return h + (stepped - h) * amount;
}

// Height and terrain terms of one range at (angle, s): s runs -1 (front foot, toward the garden) .. 0 (crest)
// .. 1 (back foot). Returns [y, cavity (-1 couloir .. 1 spur)].
export function rangeSurface(layer, angle, s, crestY, x, z, step = Infinity, cut2 = 0, shift2 = 0) {
  const sh = SHAPE_B,
    a = Math.abs(s),
    relief = crestY - sh.floor,
    // Flatten only the upper lip, then break into a steeper headwall.
    age2 = cut2 ? a*(1-.47*cut2*(1-smooth(.01,.165,a))) : a,
    profile = (1 - age2) ** (s < 0 ? sh.frontCurve - .31*cut2 : sh.backCurve),
    flank = smooth(0.05, 0.3, a) * (1 - smooth(0.78, 1, a)),
    // Cirques: bowls just under the crest, between the arêtes, with a steep headwall.
    bowl = smooth(0.04, 0.16, a) * (1 - smooth(0.3, 0.6, a)),
    // A slow bend so couloirs curve around buttresses.
    bend = (noise2(x / 90 + layer.seed * 3.1, z / 90) * 14) / layer.crest,
    g = Math.min(
      couloirs(angle + shift2 + bend, layer.crest / layer.spacing + a * (sh.stretch + 1.55*cut2), layer.seed * 31.7),
      arete(layer, angle + shift2 + bend * 0.5, a)
    ),
    knolls = ridged(x / sh.ruggedWavelength + layer.seed, z / sh.ruggedWavelength, 3) - 0.45;
  const smoothY =
    sh.floor +
    relief *
      profile *
      (1 - (sh.gully - .24*cut2) * flank * g - (sh.cirque - .054*cut2) * bowl * g + (sh.rugged + .042*cut2) * knolls * smooth(.04,.2,a));
  const terrace =
    layer.terrace *
    smooth(0.06, 0.2, a) *
    (1 - smooth(0.7, 0.95, a)) *
    (0.35 +
      0.65 * smooth(-0.35, 0.35, noise2(x / STRATA_B.patchLength + 7.1, z / STRATA_B.patchLength - 2.9)));
  // Lift the foot and closure together, retaining relief between the foot and the crest.
  const localFloor = sh.floor + 0.35 * passBank(angle);
  const stepped = cliffBands(smoothY, x, z, terrace) + crags(layer, a, x, z, step);
  return [Math.max(localFloor, stepped + (localFloor - sh.floor) * (1 - profile)), flank * (1 - 2 * g)];
}

// Ridged ribs and crags (sharp-crested, running down the fall line) cut into the face and the shoulders under
// the crest; the finest octave fades with the grid spacing `step` (m), so a rib the grid cannot draw never aliases.
function crags(layer, a, x, z, step) {
  const c = SHAPE_B.crag,
    amount = layer.crag * smooth(0, 0.1, a) * (1 - smooth(0.8, 1, a));
  if (amount <= 0) return 0;
  const fine = smooth(CREST_SAMPLES[0], CREST_SAMPLES[1], c.wavelength / 2.03 / step),
    n = ridgedMultifractal(
      noise2,
      x / c.wavelength + layer.seed * 5.1,
      z / c.wavelength + 2.3,
      c.octaves,
      2.03,
      0.5,
      fine
    );
  // The ridged sum averages about 0.57; a faded finest octave takes about 0.19 of that with it.
  return amount * c.height * (n + (1 - fine) * 0.19 - 0.57);
}

// Builds one range's arrays (positions, normals, terrain = convexity, cavity, patch, steepness; scree) and
// returns its crest heights.
function buildLayer(layer, index, positions, normals, terrain, scree, indices, vertexOffset, indexOffset) {
  const { columns, frontRows, backRows } = layer,
    rows = frontRows + backRows,
    crests = new Float32Array(columns),
    heights2 = ridgeSamples2(layer),
    sh = SHAPE_B;
  for (let i = 0; i < columns; i++) {
    const angle = (i / columns) * Math.PI * 2,
      sin = Math.sin(angle),
      cos = Math.cos(angle),
      crestY = heights2 ? heights2[i] : crestHeight(layer, angle),
      weight2 = heights2 ? ridgeWeight2(angle) : 0,
      dip2 = weight2 ? ridgeDip2(angle,layer.seed) * weight2 : 0,
      crestR = layer.crest + layer.wander * ringNoise(angle, 5, layer.seed + 11);
    let top = -Infinity;
    for (let k = 0; k <= rows; k++) {
      // Rows packed toward the crest on both slopes, so the ridge line stays sharp.
      const u = k < frontRows ? -(1 - k / frontRows) : (k - frontRows) / backRows,
        s = Math.sign(u) * Math.abs(u) ** sh.rowBias,
        r = crestR + s * (s < 0 ? layer.front : layer.back),
        x = sin * r,
        z = cos * r,
        rowStep =
          (s < 0 ? layer.front / frontRows : layer.back / backRows) *
          sh.rowBias *
          Math.abs(s) ** ((sh.rowBias - 1) / sh.rowBias),
        cut2 = s < 0 ? weight2 : 0,
        shift2 = cut2 ? dip2 * (-s) * (1.4 + .6*s) : 0,
        face2 = shift2 ? ridgeAt2(heights2,i,shift2) : crestY,
        [y, cavity] = rangeSurface(
          layer,
          angle,
          s,
          face2,
          x,
          z,
          Math.max(rowStep, (Math.PI * 2 * crestR) / columns), cut2, shift2
        ),
        v = vertexOffset + k * columns + i;
      positions[v * 3] = x;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z;
      terrain[v * 4 + 1] = cavity;
      // Slow patchiness (about 0..1) for scrub, grass and snow lines.
      terrain[v * 4 + 2] = Math.min(1, Math.max(0, 0.5 + 0.55 * noise2(x / 75 + index * 7.7, z / 75)));
      top = Math.max(top, y);
    }
    crests[i] = top;
  }
  layerNormals(positions, normals, vertexOffset, columns, rows, frontRows);
  layerRelief(positions, normals, terrain, scree, vertexOffset, columns, rows, frontRows);
  layerIndex(indices, vertexOffset, indexOffset, columns, rows);
  return crests;
}

// Height of vertex v above the straight line between vertices a and b, per metre of horizontal distance:
// positive on a spur or crest, negative in a gully or hollow.
function bulge(positions, v, a, b) {
  const ax = positions[a * 3],
    az = positions[a * 3 + 2],
    bx = positions[b * 3],
    bz = positions[b * 3 + 2],
    span = Math.hypot(bx - ax, bz - az) || 1,
    t = Math.min(1, Math.max(0, Math.hypot(positions[v * 3] - ax, positions[v * 3 + 2] - az) / span)),
    chord = positions[a * 3 + 1] + t * (positions[b * 3 + 1] - positions[a * 3 + 1]);
  return ((positions[v * 3 + 1] - chord) * 2) / span;
}

// Terrain measures the cover follows, from the built surface: smoothed steepness (terrain.w), convexity
// (terrain.x: plan curvature at two widths plus profile curvature) and scree (cliffs upslope, spreading in fans).
function layerRelief(positions, normals, terrain, scree, vertexOffset, columns, rows, frontRows) {
  const grid = {
    positions,
    terrain,
    columns,
    rows,
    frontRows,
    at: (k, i) => vertexOffset + k * columns + ((i + columns) % columns),
    cliffs: new Float64Array((rows + 1) * columns)
  };
  layerSteepness(grid, normals);
  layerConvexity(grid);
  // Each vertex's cliff share, once: every vertex below it within the scree reach reads it again (round 21: the
  // fans took ~100 ms of the page's load). Kept as doubles, so the fans are the same to the bit.
  const cliffs = grid.cliffs;
  for (let k = 0; k <= rows; k++)
    for (let i = 0; i < columns; i++)
      cliffs[k * columns + i] = smooth(RELIEF_B.cliff[0], RELIEF_B.cliff[1], terrain[grid.at(k, i) * 4 + 3]);
  for (let k = 0; k <= rows; k++)
    for (let i = 0; i < columns; i++) scree[grid.at(k, i)] = screeFan(grid, k, i);
}

// Steepness over a few metres (3 x 3 vertices, centre doubled): single grid facets do not decide the cover.
function layerSteepness({ terrain, columns, rows, at }, normals) {
  for (let k = 0; k <= rows; k++)
    for (let i = 0; i < columns; i++) {
      let sum = 2 * (1 - normals[at(k, i) * 3 + 1]);
      for (let kk = Math.max(0, k - 1); kk <= Math.min(rows, k + 1); kk++)
        for (let d = -1; d <= 1; d++) sum += 1 - normals[at(kk, i + d) * 3 + 1];
      terrain[at(k, i) * 4 + 3] = sum / (2 + 3 * (Math.min(rows, k + 1) - Math.max(0, k - 1) + 1));
    }
}

function layerConvexity({ positions, terrain, columns, rows, at }) {
  const R = RELIEF_B,
    bend = new Float32Array(columns);
  for (let k = 0; k <= rows; k++) {
    const k0 = Math.max(0, k - 1),
      k1 = Math.min(rows, k + 1);
    for (let i = 0; i < columns; i++) {
      const v = at(k, i),
        plan =
          R.convexScale[0] * bulge(positions, v, at(k, i - R.planNear), at(k, i + R.planNear)) +
          R.convexScale[1] * bulge(positions, v, at(k, i - R.planWide), at(k, i + R.planWide)),
        profile = k0 < k && k1 > k ? R.convexScale[2] * bulge(positions, v, at(k0, i), at(k1, i)) : 0;
      bend[i] = Math.max(-1, Math.min(1, (plan + profile) * 1.6));
    }
    // A light blur along the ring: cover lines follow spurs and gullies, not single grid columns.
    for (let i = 0; i < columns; i++)
      terrain[at(k, i) * 4] = (bend[(i + columns - 1) % columns] + 2 * bend[i] + bend[(i + 1) % columns]) / 4;
  }
}

// Scree at one vertex: the strongest cliff up its fall line (rows toward the crest) within screeReach, fading
// with the run and spreading sideways by screeSpread metres per metre, so each cliff sheds a fan.
function screeFan({ positions, cliffs, columns, frontRows, at }, k, i) {
  const R = RELIEF_B,
    dir = k < frontRows ? 1 : -1,
    v = at(k, i),
    perColumn = (Math.PI * 2) / columns;
  let fan = 0;
  for (let j = k + dir; dir > 0 ? j <= frontRows : j >= frontRows; j += dir) {
    const u = at(j, i),
      run = Math.hypot(positions[u * 3] - positions[v * 3], positions[u * 3 + 2] - positions[v * 3 + 2]);
    if (run > R.screeReach) break;
    const width = perColumn * Math.hypot(positions[u * 3], positions[u * 3 + 2]),
      spread = Math.min(6, Math.round((run * R.screeSpread) / width)),
      fade = 1 - run / R.screeReach;
    const row = j * columns;
    for (let d = -spread; d <= spread; d++) {
      const cliff = cliffs[row + ((i + d + columns) % columns)];
      fan = Math.max(fan, cliff * fade * (1 - Math.abs(d) / (spread + 1)));
    }
  }
  return fan;
}

// Rows used for a normal's across-range difference. They never straddle the crest: a crest normal leaning over
// the unseen back slope would draw a dark outline along every silhouette, so the crest takes its front slope's.
function slopeRows(k, frontRows, rows) {
  if (k < frontRows) return [Math.max(0, k - 1), k + 1];
  if (k === frontRows) return [k - 1, k];
  return [Math.max(frontRows, k - 1), Math.min(rows, k + 1)];
}

// Normals from central differences: across the range (toward the back) x along the ring points up.
function layerNormals(positions, normals, vertexOffset, columns, rows, frontRows) {
  for (let k = 0; k <= rows; k++) {
    const [k0, k1] = slopeRows(k, frontRows, rows);
    for (let i = 0; i < columns; i++) {
      const v = vertexOffset + k * columns + i,
        l = vertexOffset + k * columns + ((i + columns - 1) % columns),
        r = vertexOffset + k * columns + ((i + 1) % columns),
        b = vertexOffset + k0 * columns + i,
        f = vertexOffset + k1 * columns + i,
        tx = positions[r * 3] - positions[l * 3],
        ty = positions[r * 3 + 1] - positions[l * 3 + 1],
        tz = positions[r * 3 + 2] - positions[l * 3 + 2],
        rx = positions[f * 3] - positions[b * 3],
        ry = positions[f * 3 + 1] - positions[b * 3 + 1],
        rz = positions[f * 3 + 2] - positions[b * 3 + 2];
      let nx = ry * tz - rz * ty,
        ny = rz * tx - rx * tz,
        nz = rx * ty - ry * tx;
      const length = Math.hypot(nx, ny, nz) || 1;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      normals[v * 3] = nx / length;
      normals[v * 3 + 1] = ny / length;
      normals[v * 3 + 2] = nz / length;
    }
  }
}

// step: columns per quad (2 for the lite ring, rangeIndexLiteB).
function layerIndex(indices, vertexOffset, indexOffset, columns, rows, step = 1) {
  let n = indexOffset;
  for (let k = 0; k < rows; k++)
    for (let i = 0; i < columns; i += step) {
      const a = vertexOffset + k * columns + i,
        b = vertexOffset + k * columns + ((i + step) % columns),
        c = a + columns,
        d = b + columns;
      // Counter-clockwise seen from above: the upper side is the front face.
      indices[n++] = a;
      indices[n++] = c;
      indices[n++] = b;
      indices[n++] = b;
      indices[n++] = c;
      indices[n++] = d;
    }
}

// The medium and low graphics' ring (owner's Realme 11 Pro+, 2026-10-31: the ranges cost a sixth of the frame there):
// every other column of the same grid, on the same vertices and normals, so half the triangles; the crest keeps its
// height at every column it still draws. Every range has an even number of columns.
export function rangeIndexLiteB() {
  let quads = 0;
  for (const l of LAYERS_B) quads += (l.columns / 2) * (l.frontRows + l.backRows);
  const index = new Uint32Array(quads * 6);
  let vertexOffset = 0,
    indexOffset = 0;
  for (const l of LAYERS_B) {
    const rows = l.frontRows + l.backRows;
    layerIndex(index, vertexOffset, indexOffset, l.columns, rows, 2);
    vertexOffset += l.columns * (rows + 1);
    indexOffset += (l.columns / 2) * rows * 6;
  }
  return index;
}

// Summits along each crest: higher than everything within about 40 m along it and well above the sea.
export function findPeaks(crests, layer, minimum = SHAPE_B.seaTop + 12) {
  const columns = crests.length,
    reach = Math.max(2, Math.round(40 / ((layer.crest * Math.PI * 2) / columns))),
    peaks = [];
  for (let i = 0; i < columns; i++) {
    const y = crests[i];
    if (y < minimum) continue;
    let top = true;
    for (let j = -reach; j <= reach && top; j++) {
      const c = crests[(i + j + columns) % columns];
      // Ties go to the leftmost column, so a flat top counts once.
      if (j && (c > y || (c === y && j < 0))) top = false;
    }
    if (top) peaks.push(Math.round(y * 10) / 10);
  }
  return peaks;
}

export function buildRangesB() {
  const started = typeof performance === 'undefined' ? Date.now() : performance.now();
  let vertices = 0,
    quads = 0;
  for (const l of LAYERS_B) {
    vertices += l.columns * (l.frontRows + l.backRows + 1);
    quads += l.columns * (l.frontRows + l.backRows);
  }
  const positions = new Float32Array(vertices * 3),
    normals = new Float32Array(vertices * 3),
    terrain = new Float32Array(vertices * 4),
    scree = new Float32Array(vertices),
    index = new Uint32Array(quads * 6),
    peaks = [];
  let vertexOffset = 0,
    indexOffset = 0;
  LAYERS_B.forEach((layer, i) => {
    const crests = buildLayer(layer, i, positions, normals, terrain, scree, index, vertexOffset, indexOffset);
    peaks.push(...findPeaks(crests, layer));
    vertexOffset += layer.columns * (layer.frontRows + layer.backRows + 1);
    indexOffset += layer.columns * (layer.frontRows + layer.backRows) * 6;
  });
  const ended = typeof performance === 'undefined' ? Date.now() : performance.now();
  return {
    positions,
    normals,
    terrain,
    scree,
    index,
    ridgeRevision: 'aretes4f-' + MOUNTAIN_LOOK_B,
    peaks: peaks.sort((a, b) => b - a),
    triangles: index.length / 3,
    ms: ended - started
  };
}

// A lower-only continuation of the open range boundaries. The original relief is untouched;
// the added wall dissolves before its bottom, so the sky cannot show through a hard floor edge.
export const SKIRT_B = { bottom: -100, fadeOut: -100, fadeStart: -24 };
export function buildRangeSkirtsB(ranges) {
  const columns = LAYERS_B.reduce((sum, layer) => sum + layer.columns, 0);
  const positions = new Float32Array(columns * 4 * 3),
    normals = new Float32Array(columns * 4 * 3),
    terrain = new Float32Array(columns * 4 * 4),
    scree = new Float32Array(columns * 4),
    index = new Uint32Array(columns * 12);
  let original = 0,
    vertex = 0,
    nextIndex = 0;
  for (const layer of LAYERS_B) {
    const rows = layer.frontRows + layer.backRows;
    for (const row of [0, rows]) {
      for (let i = 0; i < layer.columns; i++) {
        const from = original + row * layer.columns + i;
        for (let bottom = 0; bottom < 2; bottom++) {
          const to = vertex + bottom * layer.columns + i;
          positions.set(ranges.positions.subarray(from * 3, from * 3 + 3), to * 3);
          normals.set(ranges.normals.subarray(from * 3, from * 3 + 3), to * 3);
          terrain.set(ranges.terrain.subarray(from * 4, from * 4 + 4), to * 4);
          scree[to] = ranges.scree[from];
          if (bottom) positions[to * 3 + 1] = SKIRT_B.bottom;
        }
        const a = vertex + i,
          b = vertex + ((i + 1) % layer.columns),
          c = a + layer.columns,
          d = b + layer.columns;
        index.set([a, c, b, b, c, d], nextIndex);
        nextIndex += 6;
      }
      vertex += layer.columns * 2;
    }
    original += layer.columns * (rows + 1);
  }
  return { positions, normals, terrain, scree, index, triangles: index.length / 3 };
}

// Below HIDDEN_ROCK_B[0] of the rock reaching the screen through the haze, the valley mist and the floor fog the rock
// is not worked out at all; by [1] it is back in full, so no line shows where it starts. On the overview nearly all
// of the ranges' feet lie under it (Realme 11 Pro+, 2026-11-01), and they held most of the cost of the whole ring.
export const HIDDEN_ROCK_B = [0.03, 0.06];
// The most the three octaves of noise can add up to (0.5 + 0.25 + 0.125, each of amplitude 0.5).
const NOISE_REACH = 0.4375;
const VALLEY_MIST = '1.0 - smoothstep(seaTop - 8.0, seaTop + 9.0 + detail * 18.0 + patchy * 8.0, y)';

const mountainShaders862 = /* @__PURE__ */ (function(){
const VERTEX = /* glsl */ `
attribute vec4 terrain;
attribute float scree;
uniform float farKnee;
uniform float farSpan;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vTerrain;
varying float vScree;
varying float vAlpine;
varying float vRange;

#ifndef ALPINE_FROM
#define ALPINE_FROM 0
#define ALPINE_TO 0
#endif
#ifndef RANGE_1
#define RANGE_1 1000000000
#define RANGE_2 1000000000
#define RANGE_3 1000000000
#endif
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);

  vAlpine = gl_VertexID >= ALPINE_FROM && gl_VertexID < ALPINE_TO ? 1.0 : 0.0;

  vRange = float(gl_VertexID >= RANGE_1) + float(gl_VertexID >= RANGE_2) + float(gl_VertexID >= RANGE_3);
  vWorld = world.xyz;
  vNormal = normal;
  vTerrain = terrain;
  vScree = scree;
  vec3 ray = world.xyz - cameraPosition;
  float d = length(ray);

  float squeeze = d > farKnee ? (farKnee + farSpan * (1.0 - exp((farKnee - d) / farSpan))) / d : 1.0;
  gl_Position = projectionMatrix * (viewMatrix * vec4(cameraPosition + ray * squeeze, 1.0));
}`;

const glslVec = c => `vec3(${c.map(v => v.toFixed(3)).join(', ')})`;
const f2 = v => v.toFixed(3);
const BK = BLOCKS_B,
  BED = BEDS_B,
  JT = JOINTS_B;
// One block lattice: its fade by footprint, crack and facet tilt (GLSL; `name` is big or small).
function blockLattice(name, offset, turn) {
  const b = BK[name],
    c = Math.cos(turn),
    s = Math.sin(turn);
  return `float keep_${name} = 1.0 - smoothstep(${f2(BK.fade[0])}, ${f2(BK.fade[1])},
        pixel / ${f2(b.cell * b.flat)});
    vec3 id_${name} = vec3(0.5);
    float crack_${name} = 0.0, in_${name} = 0.0;
    if (keep_${name} > 0.0) {


      vec3 w = vWorld + vec3(${offset});
      vec3 q = vec3(w.x * ${f2(c)} - w.z * ${f2(s)}, w.y, w.x * ${f2(s)} + w.z *
          ${f2(c)}) / vec3(${f2(b.cell)}, ${f2(b.cell * b.flat)}, ${f2(b.cell)});
      q += vec3(detail + fine, mid * 0.6, mid - detail) * ${f2(BK.warp)};
      float e = bBlocks(q, id_${name});
      float ew = fwidth(e) * 1.5;

      in_${name} = keep_${name} * smoothstep(0.0, ${f2(BK.crack)} + ew, e);

      crack_${name} = keep_${name} * (1.0 - smoothstep(${f2(BK.crack * 0.35)}, ${f2(BK.crack)} + ew, e)) *
          ${f2(BK.crack)} / (${f2(BK.crack)} + ew);
    }`;
}

const AL = ALPINE_B,
  RIB = AL.rib;
// The rib noise's lattice, tilted in the stretched space (column-major mat3).
function ribLattice() {
  const [a, b] = RIB.lattice,
    ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b);
  return `mat3(${[cb, sb, 0, -sb * ca, cb * ca, sa, sb * sa, -cb * sa, ca].map(f2).join(', ')})`;
}
const ribC = f2(Math.cos(RIB.turn)),
  ribS = f2(Math.sin(RIB.turn));
// One octave of ribs: a sharp rib along each zero line of the stretched noise, rounded gullies between (a little
// darker), the height |c| times the rib height. It fades out as the footprint nears its width, so it never aliases.
function ribOctave([width, stretch, relief, weight], o) {
  const W = f2(width),
    L = f2(width * stretch),
    scale = `vec3(${f2(1 / width)}, ${(1 / (width * stretch)).toFixed(4)}, ${f2(1 / width)})`;
  return `{
      float rk = 1.0 - smoothstep(0.16, 0.36, pixel / ${W});
      if (rk > 0.0) {
        vec4 rv = bNoise(lat * vec3(rxz.x / ${W}, vWorld.y / ${L}, rxz.y / ${W}) +
            vec3(${f2(3.1 + o * 7.3)}, ${f2(1.7 + o * 4.9)}, ${f2(8.2 - o * 5.1)}));
        float rc = 2.0 * rv.x - 1.0;

        float rcw = fwidth(rc) * 1.5 + 0.04;
        vec3 rg = 2.0 * clamp(rc / rcw, -1.0, 1.0) * (rv.yzw * lat) * ${scale};
        ribGrad -= rk * ${f2(relief * width)} *
            vec3(rg.x * ${ribC} + rg.z * ${ribS}, rg.y, rg.z * ${ribC} - rg.x * ${ribS});
        ribGully += rk * ${f2(weight)} * smoothstep(0.2, 0.75, abs(rc));
      }
    }`;
}
const FRAGMENT = /* glsl */ `
  uniform vec3 lightDir;
  uniform vec3 lightColor;
  uniform vec3 skyColor;
  uniform vec3 bounceColor;
  uniform vec3 glowColor;
  uniform vec3 glowDir;
  uniform vec3 scrubColor;
  uniform vec3 meadowColor;
  uniform vec3 rockColor;
  uniform vec3 rockWarm;
  uniform highp sampler3D mineral86;
  uniform vec3 snowColor;
  uniform float treeLine;
  uniform float snowLine;
  uniform float frost;
  uniform float alpenglow;
  uniform float seaTop;
  uniform float shadeLine;
  uniform float mist;
  uniform vec3 mistTint;
  uniform vec3 mistSunTint;
  uniform float mistDawn;
  uniform vec3 fogColor;
  uniform float fogDensity;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec4 vTerrain;
  varying float vScree;
  varying float vAlpine;
  varying float vRange;
  // Hash without Sine, David Hoskins (third-party-notices.txt).
  float bHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
${AL.on ? `` : `  // Hash without Sine, David Hoskins (third-party-notices.txt).
  vec3 bHash3(vec3 p) {
    p = fract(p * vec3(0.1031, 0.103, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
`}  // After Inigo Quilez, value noise with analytic derivatives (third-party-notices.txt).

  vec4 bNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
    float a = bHash(i), b = bHash(i + vec3(1.0, 0.0, 0.0)), c = bHash(i + vec3(0.0, 1.0, 0.0));
    float d = bHash(i + vec3(1.0, 1.0, 0.0)), e = bHash(i + vec3(0.0, 0.0, 1.0)),
        g = bHash(i + vec3(1.0, 0.0, 1.0));
    float h = bHash(i + vec3(0.0, 1.0, 1.0)), k = bHash(i + vec3(1.0, 1.0, 1.0));
    float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g;
    float k7 = -a + b + c - d + e - g - h + k;
    return vec4(
    a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x +
        k7 * u.x * u.y * u.z,
    du * vec3(
    k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
    k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
    k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
    )
    );
  }
${AL.on ? `` : `  // Antialiased threshold: 0..1 across edge, at least halfWidth wide and never sharper than about two pixels

  float bStep(float edge, float halfWidth, float x) {
    float w = halfWidth + fwidth(x);
    return smoothstep(edge - w, edge + w, x);
  }



  float bBlocks(vec3 q, out vec3 id) {
    vec3 base = floor(q - 0.5);
    float d1 = 8.0, d2 = 8.0;
    id = vec3(0.5);
    for (int i = 0; i < 2; i++)
    for (int j = 0; j < 2; j++)
    for (int k = 0; k < 2; k++) {
      vec3 c = base + vec3(float(i), float(j), float(k));
      float d = length(q - c - 0.27 - 0.46 * bHash3(c));
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = bHash3(c + vec3(17.3, 5.9, 11.1));
      } else d2 = min(d2, d);
    }
    return 0.5 * (d2 - d1);
  }


  vec3 bBed(float z, float B, float jitter) {
    float k = floor(z / B);
    float b0 = (k + jitter * (bHash(vec3(k, 3.3, 1.7)) - 0.5)) * B;
    float b1 = (k + 1.0 + jitter * (bHash(vec3(k + 1.0, 3.3, 1.7)) - 0.5)) * B;
    if (z < b0) {
      k -= 1.0;
      b1 = b0;
      b0 = (k + jitter * (bHash(vec3(k, 3.3, 1.7)) - 0.5)) * B;
    } else if (z >= b1) {
      k += 1.0;
      b0 = b1;
      b1 = (k + 1.0 + jitter * (bHash(vec3(k + 1.0, 3.3, 1.7)) - 0.5)) * B;
    }
    return vec3(k, (z - b0) / (b1 - b0), b1 - b0);
  }
`}  void main() {
    vec3 n = normalize(vNormal);
    vec3 toEye = cameraPosition - vWorld;
    float dist = length(toEye);
    vec3 eye = toEye / max(dist, 1e-3);
    float convex = vTerrain.x, cavity = vTerrain.y, patchy = vTerrain.z, steep = vTerrain.w;

${AL.on ? `    vec3 dx86 = dFdx(vWorld), dy86 = dFdy(vWorld);
    float pixel = max(length(dx86),length(dy86)) + 1e-4;
    vec3 plane86 = cross(dx86,dy86);
` : `    float pixel = max(length(dFdx(vWorld)), length(dFdy(vWorld))) + 1e-4;
`}    float y = vWorld.y, gully = max(-cavity, 0.0);

    float haze = 1.0 - exp(-fogDensity * fogDensity * dist * dist * 0.9);
    haze *= 1.0 - 0.4 * smoothstep(20.0, 110.0, y);
${AL.on ? `#ifdef LOWER_CLOSURE
    haze *= mix(${HAZE_B.near}, 1.0, smoothstep(${HAZE_B.fade[0].toFixed(1)}, ${HAZE_B.fade[1].toFixed(1)}, dist));
#else
    haze *= 0.16 + 0.091*vRange + 0.135*smoothstep(300.0,620.0,dist);
    haze = min(0.68,haze + (0.022*vRange)*(1.0-smoothstep(5.0,72.0,y)));
#endif
` : `    haze *= mix(${HAZE_B.near}, 1.0, smoothstep(${HAZE_B.fade[0].toFixed(1)}, ${HAZE_B.fade[1].toFixed(1)}, dist));
`}    // The floor fog, higher where the pass opens. All overlapping lower walls share the same per-ray fog at their


    vec2 passView = normalize(-eye.xz + vec2(0.00001, 0.0));
    vec2 passAxis = vec2(sin(${GAPS_B[0][0].toFixed(2)}), cos(${GAPS_B[0][0].toFixed(2)}));
    float passFog = smoothstep(cos(0.67), cos(0.47), dot(passView, passAxis));
    float oldFloor = 1.0 - smoothstep(${SHAPE_B.floor.toFixed(1)}, 0.0, y);
    float raisedFloor = 1.0 - smoothstep(${(SHAPE_B.floor + 5).toFixed(1)}, 5.0, y);
    float floorBlend = mix(oldFloor, raisedFloor, passFog);

    float shownMost = (1.0 - haze) * (1.0 - floorBlend) *
        (1.0 - 0.94 * (1.0 - smoothstep(seaTop - 8.0, seaTop + ${f2(9 - 18 * NOISE_REACH)} + patchy * 8.0, y)));
  #ifdef LOWER_CLOSURE




    float detail = 0.0;
    float valleyMist = ${VALLEY_MIST};
    vec3 color = rockColor * 0.3;
  #else
${AL.on ? `  // Oblique foliation and cross joints: the two rotated solid fields

  const mat3 beds86 = mat3(0.088,-0.066,0.061, -0.055,0.116,0.041, 0.087,0.038,0.093);

  float wisps = smoothstep(0.03,0.06,shownMost);
  vec4 stratum = vec4(0.5,0.0,0.0,0.0);
  if (wisps > 0.0) stratum = bNoise(beds86 * vWorld + vec3(2.4,6.2,3.1));
  float broad = 1.0-smoothstep(1.50,3.95,pixel);
  float fold = (stratum.x-0.5)*broad;
  float detail = wisps*fold*0.56;
  float valleyMist = 1.0-smoothstep(seaTop-8.0,seaTop+9.0+detail*18.0+patchy*8.0,y);
  float shown = (1.0-haze)*(1.0-valleyMist*0.94)*(1.0-floorBlend);
  vec3 plain = rockColor*(skyColor+lightColor*max(dot(n,lightDir),0.0));
  vec3 color = plain;
  if (shown > 0.03) {
    float ridge=max(convex,0.0), spur=max(cavity,0.0);
    float basin=max(-convex,gully);
    float nearFace=1.0-smoothstep(1.75,4.60,pixel);
    const mat3 cuts86=mat3(0.847,0.154,-0.325, -0.181,0.261,0.127, 0.310,-0.120,0.858);
    vec3 seamUv=cuts86*vWorld + vec3(0.42,-0.31,0.26)*stratum.x;
    vec3 sx=(cuts86*dx86)*(1.0/32.0),sy=(cuts86*dy86)*(1.0/32.0);
    vec4 veins86=textureGrad(mineral86,seamUv*(1.0/32.0),sx,sy)-0.5;
    float chip=(veins86.x*0.82+veins86.y*0.38)*nearFace;
    vec3 flakes=veins86.yzw*vec3(0.68,0.53,0.60)*nearFace;
    float grit=veins86.z*nearFace;
    #ifdef RIDGE_ULTRA
      vec4 schist86=textureGrad(mineral86,seamUv.zxy*(1.82/32.0)+vec3(0.17,0.36,0.11),sx.zxy*1.82,sy.zxy*1.82)-0.5;
      grit=grit*0.41+schist86.x*0.90;
      flakes+=schist86.yzw*(nearFace*0.58);
    #endif


    float hinge=fold+0.41*chip+0.13*grit;
    float split=chip-0.21*fold+0.09*grit;
    float cleat=clamp(hinge/(0.014+0.066*pixel),-1.0,1.0);
    float splinter=clamp(split/(0.033+0.142*pixel),-1.0,1.0);
    float crack=1.0-smoothstep(0.008,0.042+0.080*pixel,abs(hinge));
    float seam=crack*broad*smoothstep(-0.17,0.102,chip+0.28*grit-0.08*fold)/(1.0+1.30*pixel);
    float valley=0.62*basin+0.38*gully;
    float slope=clamp(0.81*(1.0-n.y)+0.19*steep,0.0,1.0);
    float bench=1.0-smoothstep(0.10,0.29,steep);
    float wind=spur*(1.0-bench);


    float melt=(1.0-frost)*6.0*max(0.0,n.z);
    float drift=0.30*fold+0.266*chip+0.16*grit+0.14*(0.5-patchy);
    float line=snowLine+melt+(patchy-0.5)*14.0-1.1*vRange
      -9.5*valley-1.6*bench+4.6*wind+8.0*fold+7.5*chip+3.0*grit
      +frost*(8.0-3.5*valley+3.3*wind+10.0*(patchy-0.5));
    float cold=smoothstep(-3.0,30.0,y-line);
    float crown=ridge*smoothstep(21.0,74.0,y);
    float hold=0.143+0.107*frost+0.133*cold+0.194*valley+0.041*bench
       +0.095*crown-0.080*wind+drift;
    float blur=0.026+min(0.119,0.065*pixel);
    float settled=smoothstep(-4.0-pixel,4.5+pixel,y-line)
        *(1.0-smoothstep(hold-blur,hold+blur,slope))
        *(1.0-smoothstep(0.59,0.79,slope));



    float band=22.0+6.0*vRange;
    float winterTop=smoothstep(band-3.0,band+21.0,y+10.0*ridge+19.0*drift+12.0*valley);
    float summerTop=smoothstep(50.0,78.0,y+7.0*valley+4.0*ridge+15.0*drift);
    float rimFrost=mix(0.72*summerTop,winterTop,frost);
    float exposure=0.608-slope+0.205*ridge+0.37*valley-0.168*wind+1.96*drift-0.13*cleat+0.076*splinter;
    float flecks=smoothstep(-0.11-blur,0.17+blur,exposure);
    float powder=rimFrost*(0.032+0.18*crown+(0.93-0.16*crown)*flecks);
    float thaw=smoothstep(44.0,54.0,snowLine);
    float snow=max(settled*(0.80+0.20*cold)*(1.0-thaw*(0.55-0.32*valley)),powder);


#ifdef BED871_LITE
    vec3 cut=(stratum.yzw*beds86)*(5.25*cleat*broad)
       +flakes*(0.84+0.71*abs(splinter));
#else
    const float gainB=1.;
    // Two intersecting joint families, dipping at different angles in
    // successive ranges. Preserve coarse forms and the existing light rig.
    float dryB=gainB*nearFace*smoothstep(.032,.34,slope+.16*ridge);
    vec3 cut=(stratum.yzw*beds86)*(5.25*cleat*broad)
       +flakes*(.84+.71*abs(splinter));
    float shadeB=1.;
    if(dryB>0.){
      // Sheared, filtered cells supply offsets and erosion, not stone colour.
      const mat3 planeB=mat3(.278,.063,-.055, -.051,.161,.072, .034,-.088,.255);
      vec3 slipB=(vRange-1.5)*vec3(.012,-.014,.028);
      vec3 uvB=planeB*vWorld+slipB*y+vec3(.064,.106,.17)*fold;
      vec4 fB=textureGrad(mineral86,uvB*(1./32.)+vec3(.49,.19,.77),
         (planeB*dx86+slipB*dx86.y)*(1./32.),(planeB*dy86+slipB*dy86.y)*(1./32.))-.5;
      // Each layer breaks into irregular plates. Distances are continuous
      // across the wrap. The cutoff grows with the projected footprint.
      // Break up the periodic bedding before the fracture gradient. Coupling
      // a broad fold to both axes produces dipping beds and scattered joints.
      vec3 axisA=vec3(.61,.54,-.68)+(vRange-1.5)*vec3(.038,-.073,.066);
      vec3 axisB=vec3(-.23,1.27,.54)+(vRange-1.5)*vec3(.107,-.061,-.057);
      vec2 abB=vec2(dot(axisA,uvB),dot(axisB,uvB));
      abB+=vec2(.78*fold+.76*fB.x-.31*fB.w,.55*fB.y+.27*fB.w-.83*fold)
           +chip*vec2(.092,.073);
      vec2 distB=fract(abB)-.5;
      vec3 duB=planeB*dx86+slipB*dx86.y;
      vec3 dvB=planeB*dy86+slipB*dy86.y;
      vec2 spansB=abs(vec2(dot(axisA,duB),dot(axisB,duB)))+
                  abs(vec2(dot(axisA,dvB),dot(axisB,dvB)));
      // Smooth edges over the projected footprint (including warped beds)
      // and turn off the joint detail before it aliases.
      vec2 wB=clamp(.49*spansB+.033*pixel,vec2(.012),vec2(.47));
      vec2 bevelB=sqrt(wB*wB+.0054);
      vec2 fissureB=(1.-smoothstep(.10*bevelB,.037+1.18*bevelB,abs(distB)))*(.102/(bevelB+.033));
      vec2 steepB=clamp(distB/bevelB,-1.,1.)*max(vec2(0.),1.-2.*abs(distB));
      vec2 flowB=smoothstep(vec2(-.13,-.13),vec2(.18,.17),fB.zw+vec2(.38,.46)*fB.yx+vec2(.32,-.19)*fold);
      flowB*=1.-smoothstep(.155,.44,wB);
      // Intermittent cleavages end on bedding joints, rather than a
      // regular cross-hatched grid extending across the entire peak.
      flowB.x*=1.-.64*flowB.y*fissureB.y;
      float recessB=dot(fissureB*flowB,vec2(.71,.67));
      vec2 rakeB=steepB*flowB;
      float ledgeB=.62*rakeB.x+.52*rakeB.y;
      float exposedB=dryB*(1.-snow*.79);
      float fractureB=clamp(.45+1.05*fB.z-.71*fB.x,.12,.97);
      snow=clamp(snow+1.22*snow*(1.-snow)*dryB*ledgeB,0.,1.);
      vec3 slipNormalB=vec3(.85,.32,-.76)*rakeB.x+vec3(-.23,.95,.17)*rakeB.y;
      vec3 facetsB=vec3(.74*fB.x,.96*fB.z,-.79*fB.y);
      cut=mix(cut,cut*(.72-.27*fractureB)+slipNormalB*(.63+.51*fractureB)+facetsB,exposedB);
      shadeB+=exposedB*clamp(.084+.55*ledgeB-.63*recessB+.42*(fB.x+fB.w)+.15*chip,-.59,.71);
    }
#endif
    cut-=n*dot(n,cut);
    cut*=inversesqrt(1.0+1.48*dot(cut,cut));
    vec3 facet=plane86*inversesqrt(max(1e-12,dot(plane86,plane86)));
    facet*=sign(dot(n,facet));
    float rock=smoothstep(0.065,0.30,slope+0.12*ridge-0.08*basin);
    float bare=rock*(1.0-snow*(0.84+0.16*snow));
    vec3 nb=normalize(mix(n,facet,0.13+0.35*bare*broad)+cut*(0.249+0.888*bare));
    float shelf86=bare*cold*clamp(4.8*(hold+0.21-slope),0.0,1.0);
    float grade=clamp(0.193+0.385*fold+0.20*spur+0.39*chip,0.0,1.0);
    vec3 stone=mix(rockColor,rockWarm,grade);
    stone*=mix(vec3(0.76,0.87,1.035),vec3(1.21,1.105,0.976),smoothstep(-0.20,0.21,hinge));
#ifdef BED871_LITE
    stone*=max(0.40,0.921+0.26*fold+0.52*chip+0.565*grit+0.09*ridge+0.09*vScree+0.155*cleat+0.11*splinter)
#else
    stone*=max(0.40,0.921+0.26*fold+0.52*chip+0.565*grit*(1.-.21*dryB)+0.09*ridge+0.09*vScree+0.155*cleat+0.11*splinter)
         *shadeB
#endif
         *(1.0-0.594*seam-0.20*valley)*(1.0-0.29*shelf86);
    float shrub=(1.0-smoothstep(treeLine-8.0,treeLine+4.0,y))
        *smoothstep(0.25,0.66,patchy+chip*0.28);
    vec3 ground=mix(meadowColor,scrubColor,shrub)*(0.92+0.3*chip+0.22*grit);
    float high=smoothstep(treeLine+5.0,treeLine+28.0,y-6.0*valley);
    vec3 albedo=mix(ground,stone,max(rock,max(high,0.68*vScree)));
    albedo=mix(albedo,snowColor*(0.82+0.062*cold+0.21*grit+0.148*chip),snow);

    float lit = smoothstep(shadeLine-12.0,shadeLine+12.0,y+cavity*6.0+detail*10.0);
    float lambert = max(0.0,dot(n,lightDir));
    float ndl = max(0.0,dot(nb,lightDir));
    float direct = max(0.249*lambert,0.15*lambert+0.85*ndl);
    direct *= lit * (1.0-0.29*valley-0.26*seam*bare);
    float ao = clamp(0.94-0.35*valley+0.09*ridge-0.22*seam*bare,0.48,1.04);
    vec3 skylight = skyColor * (0.55+0.46*max(0.0,nb.y)) * ao;
    skylight *= mix(vec3(0.84,0.96,1.18),vec3(0.72,0.86,1.22),snow);
    vec3 ambient = skylight + bounceColor*(0.49-0.39*nb.y);
    color = albedo*(lightColor * direct * (1.08+0.11*snow) + ambient);
    float rose = snow*alpenglow*lit*min(1.0,ndl*2.3);
    color *= mix(vec3(1.0),vec3(1.0,0.76,0.85),rose);
    color += alpenglow*direct*bare*albedo*lightColor*smoothstep(36.0,105.0,y)*0.39;
    float rim = 1.0-clamp(dot(nb,eye),0.0,1.0);
    color += glowColor*rim*rim*rim*max(dot(-eye,glowDir),0.0)*(0.077+0.12*snow);
    color = mix(plain,color,smoothstep(0.03,0.06,shown));
  }
` : `    // Three octaves of solid detail (24, 9.6, 3.8 m) for material breakup and the bump.
    vec3 p = vWorld / 24.0;
    float freq = 1.0 / 24.0, amp = 0.5, detail = 0.0, mid = 0.0, broad = 0.0, fine = 0.0;
    vec3 grad = vec3(0.0), crease = vec3(0.0);

    float wisps = smoothstep(${f2(HIDDEN_ROCK_B[0])}, ${f2(HIDDEN_ROCK_B[1])}, shownMost);
    for (int o = 0; o < 3 && wisps > 0.0; o++) {
      float keep = 1.0 - smoothstep(${BAND_B.octave[0]}, ${BAND_B.octave[1]}, pixel * freq);
      if (keep <= 0.0) break;
      vec4 v = bNoise(p);
      detail += amp * keep * (v.x - 0.5);
      grad += amp * keep * v.yzw * freq;


      float fold = clamp((v.x - 0.5) / (${RELIEF_SHADE_B.fold} + fwidth(v.x) * 1.5), -1.0, 1.0);
      crease += amp * keep * fold * v.yzw * freq;
      if (o == 0) broad = keep * (v.x - 0.5);
      if (o == 1) mid = keep * (v.x - 0.5);
      if (o == 2) fine = keep * (v.x - 0.5);
      p = p * 2.5 + vec3(13.7, 5.1, 9.3);
      freq *= 2.5;
      amp *= 0.5;
    }
    detail *= wisps;

    float valleyMist = ${VALLEY_MIST};


    float shown = (1.0 - haze) * (1.0 - valleyMist * 0.94) * (1.0 - floorBlend);
    vec3 plain = rockColor * (skyColor + lightColor * max(dot(n, lightDir), 0.0));
    vec3 color = plain;
    if (shown > ${f2(HIDDEN_ROCK_B[0])}) {

    float grainKeep = 1.0 - smoothstep(${BAND_B.grain[0]}, ${BAND_B.grain[1]}, pixel / 1.6);
    float grain = 0.0;
    vec3 grainGrad = vec3(0.0);
    if (grainKeep > 0.0) {
      vec4 gv = bNoise(vWorld / 1.6 + vec3(3.1, 7.7, 1.3));
      grain = grainKeep * (gv.x - 0.5);
      grainGrad = grainKeep * gv.yzw / 1.6;
    }


    float microKeep = 1.0 - smoothstep(${BAND_B.grain[0]}, ${BAND_B.grain[1]}, pixel / 0.65);
    float micro = 0.0;
    vec3 microGrad = vec3(0.0);
    if (microKeep > 0.0) {
      vec4 mv = bNoise(vWorld / 0.65 + vec3(9.4, 2.2, 6.6));
      micro = microKeep * (mv.x - 0.5);
      microGrad = microKeep * mv.yzw / 0.65;
    }
    float slope = 1.0 - n.y;

    float edge = mid + fine * 1.4;

    float hardBand = (y +
        dot(vWorld.xz, vec2(${STRATA_B.dip[0]}, ${STRATA_B.dip[1]}))) / ${STRATA_B.bed.toFixed(1)};
    float hard = mix(bHash(vec3(floor(hardBand), 4.3, 0.7)), bHash(vec3(floor(hardBand) + 1.0, 4.3, 0.7)),
        smoothstep(0.8, 1.0, fract(hardBand)));
    float spur = max(cavity, 0.0);
    float scree = vScree;
    ${COVER_B.map(([name, expr]) => `  float ${name} = ${expr};`).join('\n')}
    float rock = rockCover * (1.0 - density);
    float rubble = screeCover * (1.0 - density);

    vec3 along = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-5, 0.0, 0.0));
    vec3 upface = cross(n, along);

    vec3 ribGrad = vec3(0.0);
    float ribGully = 0.0;
    ${
      AL.on
        ? `  if (vAlpine > 0.5) {
    mat3 lat = ${ribLattice()};
    vec2 rxz = vec2(vWorld.x * ${ribC} - vWorld.z * ${ribS}, vWorld.x * ${ribS} + vWorld.z * ${ribC});
    rxz += vec2(broad * ${f2(RIB.warp[0])} + mid * ${f2(RIB.warp[1])}, mid * ${f2(RIB.warp[0])} - broad * ${f2(RIB.warp[1])});
${RIB.octaves.map(ribOctave).join('\n')}
  }`
        : ''
    }

${blockLattice('small', '31.7, 11.3, -7.9', -0.95)}
${blockLattice('chip', '-12.3, 4.4, 23.1', 1.7)}



  float zs = y + dot(vWorld.xz, vec2(${STRATA_B.dip[0]}, ${STRATA_B.dip[1]})) + ${f2(BED.bend)} * broad + 3.6 * mid + 2.2 * detail;
  vec3 bed = bBed(zs, ${f2(BED.thick)}, ${f2(BED.jitter)});
  float bedW = min(fwidth(zs) / bed.z, 0.2);
  float faces = smoothstep(${f2(BED.faces[0])}, ${f2(BED.faces[1])}, slope);
  float hardness = bHash(vec3(bed.x, 4.3, 0.7));

  float reachU = dot(vWorld.xz, vec2(0.8, -0.6)) / ${f2(BED.reach)};
  float presence = mix(bHash(vec3(bed.x, floor(reachU), 5.5)), bHash(vec3(bed.x, floor(reachU) + 1.0, 5.5)), smoothstep(0.0, 1.0, fract(reachU)));
  float standOut = (0.3 + 0.7 * smoothstep(0.25, 0.7, hardness)) * mix(0.0, 1.0, smoothstep(0.35, 0.7, presence));
  float layered = (1.0 - smoothstep(0.05, 0.16, pixel / bed.z)) * faces * smoothstep(${f2(BED.patch[0])}, ${f2(BED.patch[1])}, mid + detail);
  float bedTone = bHash(vec3(bed.x, 1.7, 3.1));
  float bedToneUp = bHash(vec3(bed.x + 1.0, 1.7, 3.1));
  float riser = smoothstep(${f2(BED.riser - 0.02)} - bedW, ${f2(BED.riser + 0.02)} + bedW, bed.y) * (1.0 - smoothstep(0.965 - bedW, 1.0, bed.y));
  float ledge = layered * (1.0 - riser);
  vec3 strata = vec3(0.0, 1.0, 0.0) * layered * ((1.0 - riser) * ${f2(BED.ledgeUp)} - riser * ${f2(BED.riserDown)}) * standOut * 0.95;


  vec3 faceOut = normalize(vec3(n.x, 0.0, n.z) + vec3(1e-5, 0.0, 0.0));
  float faceSun = dot(lightDir, faceOut);
  float shadowLen = ${f2(BED.lip)} * (0.5 + hardness) * min(lightDir.y / max(faceSun, 0.12), 2.2);
  float lipShade = layered * standOut * riser * step(0.02, faceSun) * (1.0 - smoothstep(shadowLen, shadowLen + 0.1 + pixel, (1.0 - bed.y) * bed.z)) * smoothstep(0.3, 1.0, shadowLen / pixel);




  float jTurn = ${f2(JT.turn)} + (bedTone - 0.5) * 0.8;
  float jTurn2 = jTurn + ${f2(JT.skew[0])} + ${f2(JT.skew[1] - JT.skew[0])} * bHash(vec3(bed.x, 6.2, 1.1));
  float jSpan = mix(${f2(JT.span[0])}, ${f2(JT.span[1])}, bHash(vec3(bed.x, 8.1, 2.9)));
  vec2 jScale = vec2(jSpan, jSpan * ${f2(JT.ratio)});
  vec2 jc = vec2(dot(vWorld.xz, vec2(cos(jTurn), sin(jTurn))), dot(vWorld.xz, vec2(cos(jTurn2), sin(jTurn2)))) / jScale
    + vec2(hardness, bedTone) * 17.0 + vec2(detail * ${f2(JT.warp[0])} + mid * ${f2(JT.warp[1])}, mid * ${f2(JT.warp[0])} - detail * ${f2(JT.warp[1])});
  vec2 jf = fract(jc);
  vec2 jd = min(jf, 1.0 - jf);
  vec2 jLine = floor(jc + 0.5);
  vec2 jRun = floor(vec2(jc.y, jc.x) / ${f2(JT.run)} + vec2(bHash(vec3(jLine.x, bed.x, 2.2)), bHash(vec3(jLine.y, bed.x, 7.7))));
  vec2 jHere = vec2(bHash(vec3(jLine.x, jRun.x, bed.x + 9.1)), bHash(vec3(jLine.y, jRun.y, bed.x + 4.4)));
  vec2 jdm = (jd + step(jHere, vec2(${f2(JT.gap)}))) * jScale;
  float jE = min(jdm.x, jdm.y);
  float jEw = fwidth(min(jd.x * jScale.x, jd.y * jScale.y)) * 1.5;
  float jKeep = 1.0 - smoothstep(${f2(JT.fade[0])}, ${f2(JT.fade[1])}, pixel / jSpan);
  float joint = jKeep * (1.0 - smoothstep(${f2(JT.width * 0.35)}, ${f2(JT.width)} + jEw, jE)) * ${f2(JT.width)} / (${f2(JT.width)} + jEw);
  float inBlock = jKeep * smoothstep(0.0, ${f2(JT.width)} + jEw, jE);
  vec4 jn = bNoise(vec3(jc * 0.8, bed.x * 3.7 + 1.3));
  vec3 jid = vec3(0.5 + jn.y * 0.25, 0.5 + jn.z * 0.25, jn.x);
  vec3 jTilt = (along * (jid.x - 0.5) * ${f2(2 * JT.tilt[0])} + upface * (jid.y - 0.5) * ${f2(2 * JT.tilt[1])}) * inBlock;
  vec3 tilt = jTilt + ((id_small - 0.5) * ${f2(2 * BK.small.tilt)} * in_small + (id_chip - 0.5) * ${f2(2 * BK.chip.tilt)} * in_chip);
  tilt -= dot(tilt, n) * n;
  float cracks = max(joint, max(crack_small * 0.5, crack_chip * 0.3));


  float line = snowLine - vAlpine * ${f2(AL.snow.lineDrop)} + broad * 18.0 + mid * 6.0 + (patchy - 0.5) * 10.0 - gully * 16.0 + spur * 3.0;
  float above = bStep(line, 0.8, y + grain * 6.0 + fine * 8.0);




  vec3 drift = grad * 4.0;
  float rockSlope = 1.0 - normalize(n - (drift - dot(drift, n) * n)).y;
  float hold = ${SNOW_B.hold} + ${SNOW_B.winter} * frost + ledge * smoothstep(-0.05, 0.1, mid) * ${SNOW_B.ledge} + gully * ${SNOW_B.couloir} - spur * ${SNOW_B.wind} + broad * 0.3 + mid * 0.2 + grain * 0.12;

  float snow = above * (1.0 - bStep(hold + (grain - 0.5) * 0.06, 0.09, rockSlope));
${
  AL.on
    ? `// Alpine snow (ALPINE_B.snow): from drop metres under the line, on the less steep parts of the upper faces


      {
        float aLevel = vRange < 0.5 ? ${f2(AL.snow.byRange[0])} : vRange < 1.5 ? ${f2(AL.snow.byRange[1])} :
            vRange < 2.5 ? ${f2(AL.snow.byRange[2])} : ${f2(AL.snow.byRange[3])};
        float aLine = snowLine - ${f2(AL.snow.drop)} - aLevel * ${f2(AL.snow.rangeLine)} + broad * 16.0 +
            mid * 8.0 + (patchy - 0.5) * 12.0;
        float aFace = 1.0 - bStep(${f2(AL.snow.face[0])} + aLevel * ${f2(AL.snow.rangeFace)} +
            clamp((y - aLine) / ${f2(AL.snow.face[2])}, 0.0, 1.0) * ${f2(AL.snow.face[1] - AL.snow.face[0])} +
            mid * 0.12 + fine * 0.1 + grain * 0.08, ${f2(AL.snow.face[3])}, rockSlope);
        float aHollow = bStep(${f2(AL.snow.hollow[0])}, ${f2(AL.snow.hollow[1])}, hollow + mid *
            ${f2(AL.snow.hollow[2])} + fine * ${f2(AL.snow.hollow[3])} + grain * ${f2(AL.snow.hollow[4])}) *
            ${f2(AL.snow.weight)} * clamp(1.0 + 0.6 * aLevel, 0.3, 1.6);
        float aSnow = max(aFace, aHollow) * bStep(aLine, 3.0, y + fine * 10.0 + grain * 4.0) *
            (1.0 - bStep(0.9, 0.06, slope));

        if (aSnow > 0.0) {
          float aRuns = bNoise(vec3(vWorld.x * ${ribC} - vWorld.z * ${ribS}, vWorld.y *
              ${f2(AL.snow.runs[0] / AL.snow.runs[1])}, vWorld.x * ${ribS} + vWorld.z *
              ${ribC}) / ${f2(AL.snow.runs[0])} + vec3(2.3, 7.1, 4.4)).x + 0.5 * fine;
          snow = max(snow, aSnow * smoothstep(${f2(AL.snow.level[0])}, ${f2(AL.snow.level[1])}, aRuns));
        }
      }`
    : ''
}

  snow *= 1.0 - 0.45 * density;


  float toneB = mix(bedTone, bedToneUp, smoothstep(0.935 - bedW, 1.0, bed.y));

  float bandShow = layered * (0.4 + 0.6 * smoothstep(0.3, 0.7, presence));
  float tone = mix(0.5, toneB, bandShow);
  vec3 stone = mix(rockColor, rockWarm, clamp(0.35 + (toneB - 0.5) * 0.9 * bandShow + mid * 1.4 + detail * 0.8 + (jid.y - 0.5) * 0.3 * jKeep, 0.0, 1.0));
  stone *= 0.78 + 0.38 * tone + 0.35 * grain + 0.3 * micro + 0.16 * (jid.z - 0.5) * jKeep + 0.12 * ((id_small.z - 0.5) * keep_small + (id_chip.z - 0.5) * keep_chip);
  stone *= 1.0 + layered * standOut * ((1.0 - riser) * 0.08 - riser * 0.04);
  stone *= clamp(1.0 + cavity * 0.25, 0.7, 1.25);

  stone = mix(stone, mix(stone, vec3(dot(stone, vec3(0.3333))), ${f2(AL.rock.grey)}) * ${f2(AL.rock.dark)}, vAlpine);

  float streakKeep = 1.0 - smoothstep(${BAND_B.octave[0]}, ${BAND_B.octave[1]}, pixel / ${STREAKS_B.width.toFixed(1)});
  if (streakKeep > 0.0) {
    float s = bNoise(vWorld / vec3(${STREAKS_B.width.toFixed(1)}, ${STREAKS_B.length.toFixed(1)}, ${STREAKS_B.width.toFixed(1)}) + vec3(5.3, 1.1, 8.7)).x;
    stone *= 1.0 - ${STREAKS_B.dark} * streakKeep * faces * smoothstep(0.55, 0.8, s + gully * 0.2);
  }
  stone *= 1.0 - ${JT.dark} * joint - ${BK.crackDark} * max(crack_small * 0.5, crack_chip * 0.3);
  stone *= 1.0 - ${f2(RIB.groove)} * ribGully;

  vec3 talus = rockColor * (1.35 + 0.35 * grain + 0.2 * mid + 0.4 * (id_small.z - 0.5) * keep_small + 0.5 * (id_chip.z - 0.5) * keep_chip);
  vec3 meadow = meadowColor * (0.9 + 0.4 * mid + 0.25 * grain);

  meadow = mix(meadow, snowColor * (0.86 + 0.12 * grain), frost * smoothstep(seaTop + 4.0, seaTop + 16.0, y));

  vec3 scrub = mix(scrubColor * (0.75 + 0.6 * fine + 0.3 * grain), snowColor * 0.5, frost * 0.3);
  vec3 albedo = mix(meadow, scrub, density);
  albedo = mix(albedo, stone, rock);
  albedo = mix(albedo, talus, rubble);
  albedo = mix(albedo, snowColor * (0.93 + 0.12 * grain) * mix(1.0, ${f2(AL.snow.tone)}, vAlpine), snow);


  float bare = rock * (1.0 - snow);
  vec3 bg = grad * mix(${(RELIEF_SHADE_B.bump * 0.7).toFixed(1)}, ${f2(AL.on ? AL.snow.bump : 2)}, snow) + crease * ${(RELIEF_SHADE_B.crease * 0.7).toFixed(1)} * bare + grainGrad * (0.12 + 0.4 * bare + 0.25 * snow) + microGrad * (0.22 * bare + 0.3 * snow) + ribGrad * (bare + ${f2(RIB.snow)} * snow);
  vec3 nb = n - (bg - dot(bg, n) * n) + tilt * max(bare * (1.0 - rubble * 0.5), snow * 0.35) + strata * (bare + snow * 0.5);
  nb = normalize(nb + vec3(0.0, 1e-5, 0.0));


  float turned = 1.0 - dot(nb, n);
  nb = normalize(mix(n, nb, min(1.0, ${f2(1 - Math.cos((40 * Math.PI) / 180))} / max(turned, 1e-4))));





  float ndlFace = dot(n, lightDir);
  float ndl = mix(ndlFace, dot(nb, lightDir), smoothstep(0.05, 0.4, ndlFace));
  float lit = smoothstep(shadeLine - 12.0, shadeLine + 12.0, y + cavity * 6.0 + detail * 10.0);


  float faceSunlit = clamp(ndlFace * ${RELIEF_SHADE_B.terminator[0]} - ${RELIEF_SHADE_B.terminator[1]}, 0.0, 1.0);
  float direct = max(clamp(ndl * ${RELIEF_SHADE_B.terminator[0]} - ${RELIEF_SHADE_B.terminator[1]}, 0.0, 1.0), 0.4 * faceSunlit) * lit;
  float hollowAo = gully * ${RELIEF_SHADE_B.hollowAo[0]} + hollow * ${RELIEF_SHADE_B.hollowAo[1]};
  direct *= 1.0 - ${RELIEF_SHADE_B.hollowSun} * hollowAo;
  direct *= 1.0 - 0.45 * lipShade * bare;
  float occ = clamp(0.86 - hollowAo + spur * 0.1 + detail * 0.35 - cracks * ${RELIEF_SHADE_B.crackAo} * (1.0 - snow) - 0.12 * lipShade * bare, 0.52, 1.05);
  occ = max(occ - ${f2(RIB.ao)} * ribGully * bare, 0.45);
  vec3 sunSide = normalize(vec3(lightDir.x, 0.0, lightDir.z) + vec3(1e-5, 0.0, 0.0));
  float dome = 0.6 + 0.4 * nb.y + 0.22 * dot(nb, sunSide);

  vec3 ambient = skyColor * max(dome, 0.3) * occ * mix(vec3(1.0), ${glslVec(SNOW_B.shade)}, snow) ${AL.on ? `* (1.0 - ${f2(AL.light.deep)} * bare) * mix(vec3(1.0), vec3(0.78, 0.96, 1.42), ${f2(AL.light.cool)} * bare)` : ''} + bounceColor * (0.5 - 0.5 * nb.y);
  color = albedo * (lightColor * direct * (1.0 + 0.1 * snow) + ambient);

  float rim = 1.0 - clamp(dot(nb, eye), 0.0, 1.0);
  rim *= rim * rim;
  color += glowColor * rim * max(dot(-eye, glowDir), 0.0) * (0.25 + 0.3 * snow) * 0.35;

  color += snow * alpenglow * lightColor * max(ndl, 0.0) * lit * mix(0.35, ${f2(AL.snow.glow)}, vAlpine);
${
  AL.on
    ? `// Rose on the sunlit summit snow at a low sun (ALPINE_B.snow.blush): a tint, so the snow stays cream.
      color *= mix(vec3(1.0), ${glslVec(AL.snow.blush.tint)}, snow * smoothstep(0.0, 0.3, alpenglow) *
          smoothstep(0.0, 0.35, ndl) * lit *
          smoothstep(${f2(AL.snow.blush.from)}, ${f2(AL.snow.blush.to)}, y) * ${f2(AL.snow.blush.amount)});
`
    : ''
}${
  AL.on
    ? `  // Alpenglow on high bare rock too (ALPINE_B.light.alpen).
  color += bare * alpenglow * lightColor * albedo * max(ndl, 0.0) * lit * smoothstep(${f2(AL.light.alpen[1])}, ${f2(AL.light.alpen[2])}, y) * ${f2(AL.light.alpen[0])};`
    : ''
}
  color = mix(plain, color, smoothstep(${f2(HIDDEN_ROCK_B[0])}, ${f2(HIDDEN_ROCK_B[1])}, shown));
  }
`}#endif

  float shine = dot(color, vec3(0.2126, 0.7152, 0.0722));
  if (shine > 0.75) color *= (0.75 + 0.25 * (1.0 - exp(-4.0 * (shine - 0.75)))) / shine;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

  float toward = max(dot(-eye, glowDir), 0.0);
  vec3 hazeColor = fogColor + glowColor * toward * toward * toward * 0.5;
#ifdef BED871_LITE
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, haze);
#else
  // Thin the veil above the cloud deck; keep it in the valleys and on
  // distant silhouettes. A shaded joint should still read against the sky.
  float airB=1.-.34*smoothstep(seaTop+5.,seaTop+46.,y)*(1.-smoothstep(.13,.38,haze));
  gl_FragColor.rgb=mix(gl_FragColor.rgb,hazeColor,haze*airB);
#endif

  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * 1.12 + vec3(0.045, 0.035, 0.05), valleyMist * 0.94);

  if (mist > 0.001) {
    float morning = 1.0 - smoothstep(seaTop + 2.0, seaTop + ${MIST_B.rise.toFixed(1)} + detail * 16.0 + patchy * 10.0, y);
    morning *= 0.55 + 0.45 * gully;

    float shelves = 0.55 + 0.45 * sin((y - seaTop) * 0.16 + patchy * 4.0 + detail * 2.0);
    float sunlit = 0.25 + 0.75 * toward * toward;
    vec3 rose = mix(mistTint, vec3(1.0, 0.32, 0.40), 0.25 + 0.25 * mist);
    vec3 valleyColor = mix(fogColor, rose, sunlit * 0.75);

    float mistForward = mistDawn * toward * toward * toward * toward;
    vec3 warmMist = mix(rose, mistSunTint, 0.65);
    warmMist *= min(1.0, 0.76 / max(dot(warmMist, vec3(0.2126, 0.7152, 0.0722)), 0.0001));
    valleyColor = mix(valleyColor, warmMist, 0.6 * mistForward);
    morning *= 1.0 + 0.65 * mistForward;
    valleyColor = linearToOutputTexel(vec4(valleyColor, 1.0)).rgb;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, valleyColor, morning * shelves * mist * ${MIST_B.amount.toFixed(2)});
  }

  vec3 floorFog = mix(fogColor * 1.12 + vec3(0.045, 0.035, 0.05), mistTint,
                      0.18 * mist * (0.25 + 0.75 * toward * toward));
  // floor-dawn:start

  float floorForward = mistDawn * toward * toward * toward * toward;
  vec3 floorSun = mix(mistTint, mistSunTint, 0.65);
  floorSun *= min(1.0, 0.76 / max(dot(floorSun, vec3(0.2126, 0.7152, 0.0722)), 0.0001));
  floorSun = linearToOutputTexel(vec4(floorSun, 1.0)).rgb;
  floorFog = mix(floorFog, floorSun, 0.55 * mist * floorForward);
  // floor-dawn:end
  gl_FragColor.rgb = mix(gl_FragColor.rgb, floorFog, floorBlend);
}`;
return {VERTEX,FRAGMENT};
})();

// The top of every column of every range (x, y, z): the skyline the ranges cut. Built once, from the grid.
export function rangeTops(ranges) {
  const columns = LAYERS_B.reduce((sum, layer) => sum + layer.columns, 0),
    tops = new Float32Array(columns * 3),
    p = ranges.positions;
  let offset = 0,
    t = 0;
  for (const layer of LAYERS_B) {
    const rows = layer.frontRows + layer.backRows;
    for (let i = 0; i < layer.columns; i++, t += 3) {
      let best = offset + i;
      for (let k = 1; k <= rows; k++) {
        const v = offset + k * layer.columns + i;
        if (p[v * 3 + 1] > p[best * 3 + 1]) best = v;
      }
      tops[t] = p[best * 3];
      tops[t + 1] = p[best * 3 + 1];
      tops[t + 2] = p[best * 3 + 2];
    }
    offset += layer.columns * (rows + 1);
  }
  return tops;
}
// The skyline's elevation (radians above the eye's level) toward `direction` from `eye`: the highest top within
// `spread` radians of its bearing. Owner, 2026-10-31: a sun behind a ridge still showed its rays (backdrop.mjs).
export function skylineElevation(tops, eye, direction, spread = 0.04) {
  const bearing = Math.atan2(direction.x, direction.z);
  // The direction is shared by the entire ridge. Reject distant bearings by
  // cross product, leaving the original test for the narrow cone and its edge.
  const sx = Math.sin(bearing), sz = Math.cos(bearing);
  const slope = spread >= 0 && spread < Math.PI / 2 ? Math.tan(spread) : Infinity;
  let best = -Math.PI / 2;
  for (let i = 0; i < tops.length; i += 3) {
    const dx = tops[i] - eye.x,
      dz = tops[i + 2] - eye.z;
    if (slope !== Infinity) {
      const forward = dx * sx + dz * sz;
      if (forward < -1e-8 || Math.abs(dx * sz - dz * sx) > Math.max(0, forward) * slope + 1e-8) continue;
    }
    if (Math.abs(wrapAngle(Math.atan2(dx, dz) - bearing)) > spread) continue;
    best = Math.max(best, Math.atan2(tops[i + 1] - eye.y, Math.hypot(dx, dz)));
  }
  return best;
}

// The ranges never depend on the projects: built once per page and reused by every garden rebuild (sorting and
// filters rebuild the garden; round 4: the rebuild froze the screen for seconds).
let rangesCache = null;
let mountainJob=null;
export function prepareMountainsWorker() {
  if (rangesCache || mountainJob || typeof Worker === 'undefined' || typeof location === 'undefined') return;
  if (/[?&]mountains=(a|old)(&|$)/.test(location.search)) return;
  try {
    if (typeof window !== 'undefined' && window.gardenRanges) {
      mountainJob = window.gardenRanges.then(data => { if (!rangesCache) rangesCache = currentRange86(data); });
      delete window.gardenRanges;
      return;
    }
    const worker=new Worker(new URL('src/mountains-worker.mjs', location.href), {type:'module'});
    mountainJob=new Promise(resolve=>{
      const finish=()=>{worker.terminate();resolve();};
      worker.onmessage=e=>{if(!rangesCache)rangesCache=currentRange86(e.data);finish();};
      worker.onerror=finish;
      setTimeout(()=>{if(!rangesCache)finish();},2500);
    });
  } catch {}
}

// The ring is drawn in sectors, each with its own bounding sphere, so the camera's frustum leaves out the arcs it
// cannot see. Owner, 2026-10-31: the garden ran slow on phones; the ring was one mesh of about 220k triangles, so
// every frame processed all of it although a phone's narrow view (about 23 degrees across) sees one arc.
// sectors: how many; margin (m): added to each bounding sphere, since the far side of the ring slides toward the
// camera in the vertex shader (VERTEX, FAR_B) and the sphere must still hold what is drawn.
export const SECTORS_B = { sectors: 16, margin: 40 };
// The index regrouped by sector (a triangle goes to the sector of its first vertex's angle about the centre),
// with each sector's [start, count] in the new index and its bounding sphere ([x, y, z, radius]).
export function sectorIndex(index, positions, sectors = SECTORS_B.sectors, margin = SECTORS_B.margin) {
  const triangles = index.length / 3,
    of = new Uint8Array(triangles),
    counts = new Array(sectors).fill(0);
  for (let t = 0; t < triangles; t++) {
    const v = index[t * 3] * 3,
      angle = Math.atan2(positions[v + 2], positions[v]) + Math.PI;
    of[t] = Math.min(sectors - 1, Math.floor((angle / (Math.PI * 2)) * sectors));
    counts[of[t]]++;
  }
  const starts = [];
  let at = 0;
  for (const count of counts) {
    starts.push(at);
    at += count * 3;
  }
  const out = new Uint32Array(index.length),
    fill = starts.slice(),
    lo = Array.from({ length: sectors }, () => [Infinity, Infinity, Infinity]),
    hi = Array.from({ length: sectors }, () => [-Infinity, -Infinity, -Infinity]);
  for (let t = 0; t < triangles; t++) {
    const s = of[t];
    for (let j = 0; j < 3; j++) {
      const v = index[t * 3 + j];
      out[fill[s]++] = v;
      for (let a = 0; a < 3; a++) {
        lo[s][a] = Math.min(lo[s][a], positions[v * 3 + a]);
        hi[s][a] = Math.max(hi[s][a], positions[v * 3 + a]);
      }
    }
  }
  const parts = counts.map((count, s) => {
    const center = [0, 1, 2].map(a => (lo[s][a] + hi[s][a]) / 2);
    let radius = 0;
    for (let i = starts[s]; i < starts[s] + count * 3; i++) {
      const v = out[i] * 3;
      radius = Math.max(
        radius,
        Math.hypot(positions[v] - center[0], positions[v + 1] - center[1], positions[v + 2] - center[2])
      );
    }
    return { start: starts[s], count: count * 3, sphere: [...center, radius + margin], lo: lo[s], hi: hi[s] };
  });
  return { index: out, parts: parts.filter(p => p.count > 0) };
}
// The ring's meshes, one per sector, all on the same vertex buffers (uploaded once) and the same material.
// Allocate objects in the original order. During boot the camera cannot see
// them until the world finishes, so the worker may fill their buffers later.
function sectorMeshes(THREE, own, material, name) {
  const group = new THREE.Group();
  group.name = name;
  for (let i = 0; i < SECTORS_B.sectors; i++) {
    const mesh = new THREE.Mesh(own(new THREE.BufferGeometry()), material);
    mesh.userData.dynamic = true;
    mesh.name = name + '-sector';
    group.add(mesh);
  }
  return group;
}
function fillSectors(THREE, group, attributes, sectored) {
  // A sector with no triangles produces no mesh in the normal generator.
  while (group.children.length > sectored.parts.length) group.remove(group.children.at(-1));
  const index = new THREE.BufferAttribute(sectored.index, 1);
  for (let i = 0; i < sectored.parts.length; i++) {
    const part = sectored.parts[i], mesh = group.children[i], geometry = mesh.geometry;
    for (const [key, attribute] of Object.entries(attributes)) geometry.setAttribute(key, attribute);
    geometry.setIndex(index);
    geometry.setDrawRange(part.start, part.count);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...part.sphere.slice(0, 3)), part.sphere[3]);
    mesh.userData.mountainBox = new THREE.Box3(new THREE.Vector3(...part.lo), new THREE.Vector3(...part.hi));
  }
  return { index, parts: sectored.parts };
}
// The first vertex of ranges 1..3 (the alpine snow's level by range).
export function rangeSpans() {
  const at = to =>
    LAYERS_B.slice(0, to).reduce((sum, l) => sum + l.columns * (l.frontRows + l.backRows + 1), 0);
  return { RANGE_1: at(1), RANGE_2: at(2), RANGE_3: at(3) };
}
// The vertex span of ALPINE_B.ranges (buildRangesB lays the ranges out near to far, each columns × rows + 1);
// empty for the classic look, so its rock, snow line and snow tone stay as they were.
export function alpineSpan() {
  if (!ALPINE_B.on) return { ALPINE_FROM: 0, ALPINE_TO: 0 };
  const at = to =>
    LAYERS_B.slice(0, to).reduce((sum, l) => sum + l.columns * (l.frontRows + l.backRows + 1), 0);
  return { ALPINE_FROM: at(ALPINE_B.ranges[0]), ALPINE_TO: at(ALPINE_B.ranges[1]) };
}
function mineralCells86(THREE){
 const side=32,bytes=new Uint8Array(side**3*4);
 let seed=813555;
 for(let i=0;i<bytes.length;i+=4) {
   seed=(Math.imul(seed,1664525)+1013904223)|0;
   let v=seed^(seed>>>16);
   v=Math.imul(v,0x7feb352d)^(v>>>13);
   bytes[i]=v;bytes[i+1]=v>>>8;bytes[i+2]=v>>>16;bytes[i+3]=v>>>24;
 }
 const t=new THREE.Data3DTexture(bytes,side,side,side);
 t.format=THREE.RGBAFormat;
 t.wrapS=t.wrapT=t.wrapR=THREE.RepeatWrapping;
 t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;
 t.needsUpdate=true;return t;
}
export function createMountainsB(THREE, { scene, own, sunSide, finishLater }) {
  let ranges, skirt, full;
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      lightDir: { value: new THREE.Vector3(0, 0.6, -0.8) },
      lightColor: { value: new THREE.Color(1, 1, 1) },
      skyColor: { value: new THREE.Color(0.3, 0.32, 0.4) },
      bounceColor: { value: new THREE.Color(0.1, 0.1, 0.12) },
      glowColor: { value: new THREE.Color(0, 0, 0) },
      glowDir: { value: new THREE.Vector3(0, 0, -1) },
      scrubColor: { value: new THREE.Color() },
      meadowColor: { value: new THREE.Color() },
      rockColor: { value: new THREE.Color(0.1, 0.1, 0.104) },
      rockWarm: { value: new THREE.Color(0.135, 0.114, 0.094) },
      snowColor: { value: new THREE.Color(0.82, 0.85, 0.9) },
      treeLine: { value: 14 },
      snowLine: { value: 54 },
      frost: { value: 0 },
      alpenglow: { value: 0 },
      seaTop: { value: SHAPE_B.seaTop },
      shadeLine: { value: -60 },
      mist: { value: 0 },
      mistTint: { value: new THREE.Color(0xd9b7cf) },
      mistSunTint: { value: new THREE.Color(0xfff2cc) },
      mistDawn: { value: 0 },
      farKnee: { value: FAR_B.knee },
      farSpan: { value: FAR_B.span }
    }
  ]);
  uniforms.mineral86 = {value: own(mineralCells86(THREE))};
  const material = own(
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: mountainShaders862.VERTEX,
      fragmentShader: mountainShaders862.FRAGMENT,
      fog: true,
      defines: { ...alpineSpan(), ...rangeSpans() }
    })
  );
  function beddingDetail871(material,light){
  const d=material.defines;
  if(!!d.BED871_LITE===!!light)return;
  if(light)d.BED871_LITE=1;
  else delete d.BED871_LITE;
  material.needsUpdate=true;
}
  function setUltraRidge86(enabled) {
  if (!ALPINE_B.on || !!material.defines.RIDGE_ULTRA === !!enabled) return;
  if (enabled) material.defines.RIDGE_ULTRA = 1;
  else delete material.defines.RIDGE_ULTRA;
  material.needsUpdate = true;
}
  const attributesOf = source => ({
    position: new THREE.BufferAttribute(source.positions, 3),
    normal: new THREE.BufferAttribute(source.normals, 3),
    terrain: new THREE.BufferAttribute(source.terrain, 4),
    scree: new THREE.BufferAttribute(source.scree, 1)
  });
  const mesh = sectorMeshes(THREE, own, material, 'mountains-b');
  scene.add(mesh);
  let lite = null,
    liteShown = false;
  function setDetail(light) {
    finish();
    if(ALPINE_B.on)beddingDetail871(material,light);
    if (light && !lite) {
      ranges.liteSectored ??= sectorIndex(rangeIndexLiteB(), ranges.positions);
      const parts = ranges.liteSectored.parts;
      // Each sector mesh keeps its place in the ring; a lite ring with other sectors stays unused.
      if (parts.length !== full.parts.length) return;
      lite = { index: new THREE.BufferAttribute(ranges.liteSectored.index, 1), parts };
    }
    liteShown = !!light && !!lite;
    const { index, parts } = liteShown ? lite : full;
    mesh.children.forEach((child, i) => {
      const geometry = child.geometry,
        [x, y, z, r] = parts[i].sphere;
      geometry.setIndex(index);
      geometry.setDrawRange(parts[i].start, parts[i].count);
      geometry.boundingSphere.center.set(x, y, z);
      geometry.boundingSphere.radius = r;
      child.userData.mountainBox.min.fromArray(parts[i].lo);
      child.userData.mountainBox.max.fromArray(parts[i].hi);
    });
  }
  // Only the lower closure is transparent; the mountain remains its original opaque draw.
  const skirtMaterial = own(
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: mountainShaders862.VERTEX,
      fragmentShader: mountainShaders862.FRAGMENT.replace(
        /\n}$/,
        '\n  gl_FragColor.a *= smoothstep(' +
          SKIRT_B.fadeOut.toFixed(1) +
          ', ' +
          SKIRT_B.fadeStart.toFixed(1) +
          ', vWorld.y);\n}'
      ),
      fog: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      defines: { LOWER_CLOSURE: 1 }
    })
  );
  const skirtMesh = sectorMeshes(THREE, own, skirtMaterial, 'mountains-b-lower-closure');
  scene.add(skirtMesh);
  const finish = () => {
    if (full) return;
    ranges = rangesCache ??= currentRange86(takeMountains()) ?? buildRangesB();
    ranges.sectored ??= sectorIndex(ranges.index, ranges.positions);
    full = fillSectors(THREE, mesh, attributesOf(ranges), ranges.sectored);
    skirt = ranges.skirt ??= buildRangeSkirtsB(ranges);
    skirt.sectored ??= sectorIndex(skirt.index, skirt.positions);
    fillSectors(THREE, skirtMesh, attributesOf(skirt), skirt.sectored);
  };
  // Do useful island work while the ranges are in flight. Never wait for a
  // worker on the critical path. The normal generator is always available.
  if (!rangesCache && mountainJob && finishLater) finishLater(finish);
  else finish();

  let season = SEASONS_B.summer,
    snowLevel = 0,
    tops = null;
  const u = uniforms;
  function applySeason() {
    u.scrubColor.value.setRGB(...season.scrub);
    u.meadowColor.value.setRGB(...season.meadow);
    u.treeLine.value = season.tree;
    u.snowLine.value = season.snow + (WINTER_B.snow - season.snow) * snowLevel;
    u.frost.value = WINTER_B.frost * snowLevel;
  }
  applySeason();
  const light = u.lightDir.value,
    neutral = new THREE.Color(),
    coolShade = new THREE.Color().setRGB(...LIGHT_B.coolShade);
  return {
    mesh,
    material,
    setLight({ sunColor, sunStrength = 1, cloudColor, mountainColor, sunPosition }) {
      const L = LIGHT_B,
        day = Math.max(0, Math.min(1, sunStrength)),
        night = 1 - day;
      if (sunPosition) light.set(sunPosition.x, sunPosition.y, sunPosition.z);
      else light.copy(sunSide);
      if (light.lengthSq() < 1e-6) light.set(0, 1, -1);
      light.normalize();
      u.glowDir.value.set(light.x, 0, light.z);
      if (u.glowDir.value.lengthSq() < 1e-6) u.glowDir.value.set(0, 0, -1);
      u.glowDir.value.normalize();
      const low = 1 - Math.max(0, Math.min(1, (light.y - L.lowSun[0]) / (L.lowSun[1] - L.lowSun[0])));
      u.shadeLine.value = -60 + (L.shadeLine + 60) * low * day;
      light.y = Math.max(light.y, L.minSunY + (L.minMoonY - L.minSunY) * night);
      light.normalize();
      const tint = u.lightColor.value.copy(sunColor),
        grey = (tint.r + tint.g + tint.b) / 3;
      tint.lerp(neutral.setRGB(grey, grey, grey), L.neutral * day * (1 - low));
      // A low sun is weaker through more air but its light is what models the ranges: keep it strong.
      tint.multiplyScalar((L.sun * day + L.moon * night) * (1 + L.lowBoost * low * day));
      const fog = scene.fog?.color;
      u.skyColor.value
        .copy(fog || mountainColor)
        // A low sun leaves the shade to the cooler sky away from it: blue shade against the warm lit faces.
        .lerp(mountainColor, 0.5 + 0.3 * low * day)
        .lerp(coolShade, L.coolShare * low * day)
        .multiplyScalar((L.sky * day + L.nightSky * night) * (1 - L.lowFill * low * day));
      u.bounceColor.value.copy(cloudColor).multiplyScalar(L.bounce * (0.3 + 0.7 * day));
      u.glowColor.value.copy(sunColor).multiplyScalar(L.glow * day * (0.4 + 0.6 * low));
      // Alpenglow only for a warm, low sun.
      u.alpenglow.value =
        day *
        Math.max(0, Math.min(1, (sunColor.r - sunColor.b) * 2.5)) *
        (1 - Math.min(1, Math.max(0, light.y - 0.2) * 3));
    },
    // 0 … 1: the morning mist in the valleys.
    setMist(level, tint, dawn = 0, sunTint) {
      u.mistDawn.value = Math.max(0, Math.min(1, dawn || 0));
      if (sunTint) u.mistSunTint.value.copy(sunTint);
      u.mist.value = Math.max(0, Math.min(1, level || 0));
      if (tint) u.mistTint.value.copy(tint);
    },
    setSnow(level) {
      snowLevel = Math.max(0, Math.min(1, level || 0));
      applySeason();
    },
    setSeason(name) {
      season = SEASONS_B[name] || SEASONS_B.summer;
      applySeason();
    },
    skyline(eye, direction) {
      finish();
      tops ??= rangeTops(ranges);
      return skylineElevation(tops, eye, direction);
    },
    // Medium and low graphics: the lite ring (rangeIndexLiteB).
    setDetail,
    setUltra: setUltraRidge86,
    update() {},
    audit: () => ({
      variant: 'b',
      lite: liteShown,
      peaks: ranges.peaks.slice(0, 24),
      triangles: ranges.triangles + skirt.triangles,
      lowerClosureTriangles: skirt.triangles,
      // At most: the frustum leaves out the sectors out of view.
      drawCalls: mesh.children.length + skirtMesh.children.length,
      sectors: mesh.children.length,
      buildMs: Math.round(ranges.ms)
    })
  };
}

// Garden shader notes: original line numbers in this module.
// GLSL 986 The lower closure (buildRangeSkirtsB) shares this shader without the spans: no alpine vertex there.
// GLSL 998 The ranges with the alpine look (ALPINE_B.ranges): buildRangesB lays the ranges out near to far.
// GLSL 1000 Which range (0 near .. 3 far): the same for every vertex of a triangle, so it reaches the pixel exact.
// GLSL 1008 The far side of the ring slides along its view ray to stay inside the far plane (same pixel, nearer depth).
// GLSL 1028 The lattice turned about the vertical (no edges along the world axes), flattened along the bedding and
// GLSL 1029 warped by the 24 to 3.8 m noise, so the joints wander instead of laying a regular masonry grid.
// GLSL 1036 The facet turns only inside the block, easing to the slope over the border, so it never flips in a pixel.
// GLSL 1038 A dark crack, widened by the footprint but dimmed as much: thin cracks stay, they never alias.
// GLSL 1069 A soft sign (never sharper than two pixels): a rib's flanks never flip within one.
// GLSL 1122 3D value noise (x, 0..1) with its gradient (yzw). Solid noise: steep faces get no vertical streaks.
// GLSL 1142 of x, so material borders stay soft at any distance instead of stepping pixel by pixel.
// GLSL 1147 Fractured rock: a jittered lattice of block seeds (one per cell, near its middle, so the eight cells around q
// GLSL 1148 hold the nearest seeds). Returns the distance (lattice units) to the border with the next block; id: the
// GLSL 1149 nearest block's hashes (facet tilt and tone).
// GLSL 1167 The bed around stratigraphic height z (beds of thickness B, each boundary wandering by jitter * B): bed index (x),
// GLSL 1168 the fraction up the bed (y) and its thickness (z).
// GLSL 1190 Ground covered by one pixel (m): each detail fades out before it can shimmer.
// GLSL 1196 The aerial haze: the scene fog, thinner up high (summits stand clear of the hazy bases).
// GLSL 1207 common join, so a wall behind another can no longer paint a different colour along the perfectly level floor.
// GLSL 1208 A view-ray cone keeps the higher blend local to the pass and identical on overlapping walls.
// GLSL 1215 The most of the rock that can reach the screen, at the valley mist's thinnest (all the noise below against it).
// GLSL 1219 The lower closure (SKIRT_B) lies under the floor, where the floor fog at the end covers it whole (floorBlend
// GLSL 1220 1 below the floor, at least 0.8 where the pass lifts it, after the valley mist's 0.94): it skips the rock.
// GLSL 1221 Owner, 2026-10-31: the garden ran slow on phones; this wall, see-through and two-sided over the whole width
// GLSL 1222 of the cloud sea, shaded the full rock for every layer it stacks, about a third of the ranges' cost.
// GLSL 1228 serve both the lithology and the snow mask. No per-pixel loops.
// GLSL 1257 Tapered joints break at the boundary of the next rock slab. Reuse
// GLSL 1258 their analytic slopes for chisel light and the cold, occluded seam.
// GLSL 1269 Frost and the existing season drive the snow line. Rock faces break
// GLSL 1270 through wind-scoured slopes, leeward chutes and peak caps collect ice.
// GLSL 1284 Windblown rime can cling above the angle where thick snow slides off.
// GLSL 1285 A geographic (not view-dependent) cap and the same two fracture fields
// GLSL 1286 break up accumulation on arêtes. Summer retains only high ice flecks.
// GLSL 1296 Project the bump into the tangent plane. Facets blend continuously
// GLSL 1297 with the smooth mesh and fade towards distant, thin triangles.
// GLSL 1319 Retain luminous blue fill in shade and warm, lit cornices at dusk.
// GLSL 1341 Where that is next to nothing the mist's wisps go too, and with them the noise.
// GLSL 1349 Creased (|noise|) gradient flips across each fold. A soft flip (not sign()), never sharper than two
// GLSL 1350 pixels, so a fold never turns the normal over within one (salt-and-pepper speckle).
// GLSL 1361 Valley mist off the cloud sea, in wisps.
// GLSL 1363 The rock only where it reaches the screen (HIDDEN_ROCK_B): under the valley mist and the floor fog, and in the
// GLSL 1364 haze of the far ranges, a plainly lit face stands in for it.
// GLSL 1369 The fourth octave (1.6 m): snow crust and rock grain.
// GLSL 1378 The fifth octave (0.65 m), up close only: rough grain on the block faces, so a facet never reads as a smooth
// GLSL 1379 plate of clay; it fades with the footprint like the grain, so it never shimmers.
// GLSL 1389 Ground cover from the terrain (see COVER_B); the 9.6 and 3.8 m octaves only fray the borders.
// GLSL 1391 Hardness of the tilted beds (each its own, blended over a seam): hard beds hold cliff bands along the strata.
// GLSL 1401 Frame of the face: horizontal along it, and up it.
// GLSL 1404 Alpine ribs (ALPINE_B.rib) on the ranges behind the near one.
// GLSL 1417 Chipped grain (BLOCKS_B): small and tiny facets, each with a crack around it, near the camera only.
// GLSL 1420 Bedding (BEDS_B): beds of jittered thickness, tilted by the dip and bent over the range. A bed is a ledge
// GLSL 1421 (its foot, tilted up) under a riser (tilted down) whose top is the lip of the bed above; the lip shades the
// GLSL 1422 riser under it by the sun's angle to the face. Layering shows on steep faces, where the noise allows.
// GLSL 1428 A bed comes and goes along its strike (value noise of a per-bed hash), and only the hard beds stand out.
// GLSL 1438 The lip's shadow on the riser under it: as long as the lip protrudes times the tangent of the sun's
// GLSL 1439 elevation across the face (a high sun across the face shades most of the riser, a low one almost none).
// GLSL 1444 Joints (JOINTS_B): two sets of vertical joint planes, turned a little from bed to bed, cut every bed into
// GLSL 1445 blocks. A block's face nods (mostly up or down): a stepped, quarried look instead of soft lumps.
// GLSL 1446 Two sets that meet at an angle (not a square net); their lines run a couple of cells and break off, so no line
// GLSL 1447 crosses a face; a block's tilt and tint come from solid noise (no cell edge, no square tile).
// GLSL 1471 Snow (SNOW_B): above a wind-broken line that reaches down the couloirs, wherever the fractured rock is
// GLSL 1472 gentle enough to hold it: block tops, ledges, cols, couloirs; blown off steep faces and scoured spurs.
// GLSL 1475 Half the block tilt: snow drifts over the blocks, so it follows them without drawing each one.
// GLSL 1476 Owner, round 5: snow lay in square tiles (each joint block's own tilt decided it) and in thin lines at every
// GLSL 1477 bed's edge. It drifts over the blocks: the slope it sees is the face's own plus the soft, continuous noise
// GLSL 1478 gradient, with neither the block tilts nor the bed steps, and its line is frayed by the 9.6 m noise.
// GLSL 1482 A soft, wind-ragged edge: snow thins over a band instead of stopping at a block edge.
// GLSL 1487 (more of them higher up) and in the deeper hollows, broken down the fall line into ragged runs. More of it the
// GLSL 1488 farther the range (ALPINE_B.snow.byRange).
// GLSL 1502 The runs' noise only where snow can lie (most of the ranges cannot): no derivative inside the branch.
// GLSL 1512 Scrub keeps a little dark ground through the snow (muted, not black: the snow lies between and on it).
// GLSL 1514 Rock colour: grey and warm brown by bed and by block, ledges paler, risers darker, darker wet streaks down
// GLSL 1515 the faces, dark joints and cracks.
// GLSL 1517 A bed's tone shows only where the bed is present along its strike: bands come and go, they do not run on.
// GLSL 1524 Darker, greyer rock (ALPINE_B.rock): snow and rock read apart even in the flat front light.
// GLSL 1526 Dark wet streaks down the faces (STREAKS_B), filtered by the footprint.
// GLSL 1534 Talus: pale blocks and gravel below the cliffs.
// GLSL 1537 Not down in the valley mist, where white ground under its ragged top read as floating snow flakes.
// GLSL 1539 Scrub: muted dark green in soft patches, frosted grey-green in winter.
// GLSL 1545 Bump: soft under snow, creased and faceted on rock (planar block faces), a little on talus; the beds'
// GLSL 1546 ledges and risers tilt the light on bare rock.
// GLSL 1551 Owner, round 5: facets turned past the vertical by the tilts and the bump fell to near black in a shaded gully
// GLSL 1552 (polygonal black blotches). The relief turns the normal by at most about 40 degrees from the surface's own.
// GLSL 1555 Light: sun (or moon) with a low-sun shadow line and a crisp terminator, sky dome brighter above and toward
// GLSL 1556 the sun, cloud-sea bounce from below; gullies, hollows and cracks see less sky.
// GLSL 1557 Owner, round 5: near the terminator the block and chip tilts and the creased bump flipped facets in and out of
// GLSL 1558 the sun, so shaded gullies broke into black polygons. The sun follows the relief where the face itself is well
// GLSL 1559 lit and fades to the face's own smooth normal toward its shadow line.
// GLSL 1563 A facet turned away by the relief keeps at least 40% of its face's sun (rough rock scatters it): the relief
// GLSL 1564 shades, it never cuts black polygons into a sunlit face.
// GLSL 1574 Snow in shade takes the blue of the sky; on the sun side it is bright.
// GLSL 1577 Backlit crests: a thin rim where the surface turns away from the eye toward the sun.
// GLSL 1581 Alpenglow: sun-facing snow at sunset glows beyond plain diffuse light.
// GLSL 1600 Highlights roll off toward 1 instead of clipping: sunlit snow keeps its grain and stops glowing like gloss.
// GLSL 1606 Aerial perspective: the haze, lit toward the sun by forward scattering.
// GLSL 1610 The valley mist: the feet dissolve instead of ending at a line.
// GLSL 1612 Morning: a paler mist fills the valleys higher up, thicker in the couloirs, ragged at its top.
// GLSL 1616 Ragged low shelves follow existing valley detail; the ridge faces stay cool.
// GLSL 1621 Dawn-only forward scattering preserves the rose base outside the sun sector.
// GLSL 1630 The floor fog. The sky and upper slopes are unchanged; toward is constant along each viewing ray.
// GLSL 1634 Only uniform inputs and the common view ray: overlapping walls share this colour.
